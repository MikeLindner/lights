#pragma once
#include <QObject>
#include <QTcpSocket>
#include <QTimer>

// Minimal MQTT 3.1.1 client — CONNECT/SUBSCRIBE/PUBLISH/PING at QoS0,
// sufficient for a localhost broker. No external deps.
class MqttController : public QObject
{
    Q_OBJECT
    Q_PROPERTY(bool connected READ connected NOTIFY connectedChanged)
    Q_PROPERTY(bool bridgeOnline READ bridgeOnline NOTIFY bridgeOnlineChanged)
public:
    explicit MqttController(QObject *parent = nullptr);
    bool connected() const { return m_connected; }
    bool bridgeOnline() const { return m_bridgeOnline; }

    Q_INVOKABLE void publishSet(const QString &device, const QByteArray &json);
    Q_INVOKABLE void reconnect();

signals:
    void connectedChanged();
    void bridgeOnlineChanged();
    void deviceList(const QByteArray &json);
    void deviceState(const QString &name, const QByteArray &json);
    void deviceAvailability(const QString &name, bool online);

private:
    void sendConnect();
    void sendSubscribe(quint16 pid, const QByteArray &topic);
    void sendPublish(const QByteArray &topic, const QByteArray &payload);
    void onReadyRead();
    void handlePacket(quint8 type, const QByteArray &flags_body);
    void dispatch(const QString &topic, const QByteArray &payload);
    void setConnected(bool c);
    static void putVarlen(QByteArray &out, int len);
    static void putStr(QByteArray &out, const QByteArray &s);

    QTcpSocket m_sock;
    QTimer m_retry;
    QTimer m_ping;
    QByteArray m_buf;
    quint16 m_pid = 1;
    bool m_connected = false;
    bool m_bridgeOnline = false;
    int m_retries = 0;
};
