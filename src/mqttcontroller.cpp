#include "mqttcontroller.h"
#include <QCoreApplication>
#include <QJsonDocument>
#include <QJsonObject>

static const QString kPrefix = QStringLiteral("zigbee2mqtt/");

MqttController::MqttController(QObject *parent) : QObject(parent)
{
    connect(&m_sock, &QTcpSocket::connected, this, &MqttController::sendConnect);
    connect(&m_sock, &QTcpSocket::readyRead, this, &MqttController::onReadyRead);
    connect(&m_sock, &QTcpSocket::disconnected, this, [this]{
        setConnected(false);
        m_retry.start(2000);
    });
    connect(&m_sock, &QTcpSocket::errorOccurred, this, [this](QAbstractSocket::SocketError){
        setConnected(false);
        m_retry.start(qMin(2000 << m_retries, 10000));
        m_retries = qMin(m_retries + 1, 4);
    });

    m_retry.setSingleShot(true);
    connect(&m_retry, &QTimer::timeout, this, &MqttController::reconnect);
    m_ping.setInterval(30000);
    connect(&m_ping, &QTimer::timeout, this, [this]{
        if (m_connected) m_sock.write("\xC0\x00", 2);
    });

    reconnect();
}

void MqttController::setConnected(bool c)
{
    if (c == m_connected) return;
    m_connected = c;
    if (!c && m_bridgeOnline) { m_bridgeOnline = false; emit bridgeOnlineChanged(); }
    emit connectedChanged();
}

void MqttController::reconnect()
{
    if (m_sock.state() == QAbstractSocket::ConnectedState ||
        m_sock.state() == QAbstractSocket::ConnectingState) return;
    m_buf.clear();
    m_sock.connectToHost(QStringLiteral("localhost"), 1883);
}

// --- packet encoding helpers ---
void MqttController::putVarlen(QByteArray &out, int len)
{
    do {
        quint8 b = len % 128;
        len /= 128;
        if (len > 0) b |= 0x80;
        out.append(char(b));
    } while (len > 0);
}

void MqttController::putStr(QByteArray &out, const QByteArray &s)
{
    out.append(char(s.size() >> 8));
    out.append(char(s.size() & 0xFF));
    out.append(s);
}

void MqttController::sendConnect()
{
    QByteArray body;
    putStr(body, "MQTT");            // protocol name
    body.append(char(0x04));         // level 3.1.1
    body.append(char(0x02));         // clean session
    body.append(char(0x00)); body.append(char(0x3C)); // keepalive 60s
    putStr(body, "studiolights-" + QByteArray::number(QCoreApplication::applicationPid()));

    QByteArray pkt;
    pkt.append(char(0x10));
    putVarlen(pkt, body.size());
    pkt.append(body);
    m_sock.write(pkt);
}

void MqttController::sendSubscribe(quint16 pid, const QByteArray &topic)
{
    QByteArray body;
    body.append(char(pid >> 8)); body.append(char(pid & 0xFF));
    putStr(body, topic);
    body.append(char(0x00)); // QoS0
    QByteArray pkt;
    pkt.append(char(0x82));
    putVarlen(pkt, body.size());
    pkt.append(body);
    m_sock.write(pkt);
}

void MqttController::sendPublish(const QByteArray &topic, const QByteArray &payload)
{
    QByteArray body;
    putStr(body, topic);
    body.append(payload);
    QByteArray pkt;
    pkt.append(char(0x30));
    putVarlen(pkt, body.size());
    pkt.append(body);
    m_sock.write(pkt);
}

void MqttController::publishSet(const QString &device, const QByteArray &json)
{
    if (!m_connected) return;
    sendPublish((kPrefix + device + "/set").toUtf8(), json);
}

void MqttController::onReadyRead()
{
    m_buf.append(m_sock.readAll());
    while (m_buf.size() >= 2) {
        // decode remaining-length varint
        int rl = 0, mult = 1, i = 1;
        while (true) {
            if (i >= m_buf.size()) return;          // incomplete header
            quint8 b = quint8(m_buf[i]);
            rl += (b & 0x7F) * mult;
            mult *= 128; ++i;
            if (!(b & 0x80)) break;
            if (i > 4) { m_buf.clear(); return; }   // malformed
        }
        if (m_buf.size() < i + rl) return;           // incomplete body
        const quint8 hdr = quint8(m_buf[0]);
        handlePacket(hdr, m_buf.mid(i, rl));
        m_buf.remove(0, i + rl);
    }
}

void MqttController::handlePacket(quint8 hdr, const QByteArray &body)
{
    const quint8 type = hdr >> 4;
    if (type == 2) {            // CONNACK
        if (body.size() >= 2 && quint8(body[1]) == 0) {
            m_retries = 0;
            sendSubscribe(m_pid++, "zigbee2mqtt/+");
            sendSubscribe(m_pid++, "zigbee2mqtt/+/availability");
            sendSubscribe(m_pid++, "zigbee2mqtt/bridge/state");
            sendSubscribe(m_pid++, "zigbee2mqtt/bridge/devices");
            setConnected(true);
            m_ping.start();
        }
    } else if (type == 3) {     // PUBLISH
        if (body.size() < 2) return;
        int tlen = (quint8(body[0]) << 8) | quint8(body[1]);
        if (body.size() < 2 + tlen) return;
        const QString topic = QString::fromUtf8(body.mid(2, tlen));
        // QoS0 only: no packet id to skip
        dispatch(topic, body.mid(2 + tlen));
    }
}

void MqttController::dispatch(const QString &topic, const QByteArray &payload)
{
    if (!topic.startsWith(kPrefix)) return;
    const QString rest = topic.mid(kPrefix.size());

    if (rest == QLatin1String("bridge/state")) {
        const bool online = QJsonDocument::fromJson(payload).object()
                                .value("state").toString() == QLatin1String("online");
        if (online != m_bridgeOnline) { m_bridgeOnline = online; emit bridgeOnlineChanged(); }
        return;
    }
    if (rest == QLatin1String("bridge/devices")) { emit deviceList(payload); return; }
    if (rest.startsWith(QLatin1String("bridge/"))) return;
    if (rest.endsWith(QLatin1String("/availability"))) {
        const QString name = rest.left(rest.size() - 13);
        const bool on = QJsonDocument::fromJson(payload).object()
                            .value("state").toString() == QLatin1String("online");
        emit deviceAvailability(name, on);
        return;
    }
    if (rest.contains(QLatin1Char('/'))) return;   // /set, /get, etc.
    emit deviceState(rest, payload);
}
