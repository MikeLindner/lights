#include "fixturemodel.h"
#include "mqttcontroller.h"
#include <QJsonDocument>
#include <QJsonObject>
#include <QJsonArray>
#include <QSettings>
#include <QtMath>

FixtureModel::FixtureModel(QObject *parent) : QAbstractListModel(parent) {}

QHash<int,QByteArray> FixtureModel::roleNames() const
{
    return {{NameRole,"name"},{LabelRole,"label"},{OnRole,"on"},
            {BrightnessRole,"brightness"},{KelvinRole,"kelvin"},{HueRole,"hue"},
            {SatRole,"sat"},{LqiRole,"lqi"},{AvailableRole,"available"},
            {ColorModeRole,"colorMode"}};
}

QVariant FixtureModel::data(const QModelIndex &idx, int role) const
{
    if (!idx.isValid() || idx.row() >= m_fx.size()) return {};
    const Fixture &f = m_fx.at(idx.row());
    switch (role) {
    case NameRole: return f.name;
    case LabelRole: return f.label.isEmpty() ? f.name : f.label;
    case OnRole: return f.on;
    case BrightnessRole: return qRound(f.brightness / 2.54);
    case KelvinRole: return f.kelvin;
    case HueRole: return f.hue;
    case SatRole: return f.sat;
    case LqiRole: return f.lqi;
    case AvailableRole: return f.available;
    case ColorModeRole: return f.colorMode;
    }
    return {};
}

bool FixtureModel::setData(const QModelIndex &idx, const QVariant &v, int role)
{
    if (!idx.isValid() || idx.row() >= m_fx.size()) return false;
    Fixture &f = m_fx[idx.row()];
    if (role == LabelRole) {
        f.label = v.toString();
        QSettings s;
        s.setValue("labels/" + f.name, f.label);
        emit dataChanged(idx, idx, {LabelRole});
        return true;
    }
    return false;
}

int FixtureModel::indexOf(const QString &name) const
{
    for (int i = 0; i < m_fx.size(); ++i)
        if (m_fx[i].name == name) return i;
    return -1;
}

void FixtureModel::touchRow(int r, const QList<int> &roles)
{
    emit dataChanged(index(r), index(r), roles);
}

void FixtureModel::onDeviceList(const QByteArray &json)
{
    auto doc = QJsonDocument::fromJson(json);
    if (!doc.isArray()) return;
    QSettings s;
    for (const auto &v : doc.array()) {
        const QJsonObject d = v.toObject();
        const QString type = d.value("type").toString();
        if (type != QLatin1String("Router") && type != QLatin1String("EndDevice")) continue;
        const auto def = d.value("definition").toObject();
        bool isLight = false;
        for (const auto &e : def.value("exposes").toArray()) {
            const QJsonObject eo = e.toObject();
            if (eo.value("type").toString() == QLatin1String("light")) { isLight = true; break; }
        }
        if (!isLight) continue;
        const QString name = d.value("friendly_name").toString();
        if (name.isEmpty() || indexOf(name) >= 0) continue;
        Fixture f;
        f.name = name;
        f.label = s.value("labels/" + name).toString();
        beginInsertRows({}, m_fx.size(), m_fx.size());
        m_fx.append(f);
        endInsertRows();
    }
}

void FixtureModel::onDeviceState(const QString &name, const QByteArray &json)
{
    int r = indexOf(name);
    if (r < 0) return;
    auto doc = QJsonDocument::fromJson(json);
    if (!doc.isObject()) return;
    const QJsonObject o = doc.object();
    Fixture &f = m_fx[r];
    QList<int> roles;
    if (o.contains("state")) {
        bool on = o.value("state").toString() == QLatin1String("ON");
        if (on != f.on) { f.on = on; roles << OnRole; }
    }
    if (o.contains("brightness")) {
        int b = o.value("brightness").toInt();
        if (b != f.brightness) { f.brightness = b; roles << BrightnessRole; }
    }
    if (o.contains("color_temp")) {
        int mired = o.value("color_temp").toInt();
        int k = mired > 0 ? qRound(1000000.0 / mired) : f.kelvin;
        if (k != f.kelvin) { f.kelvin = k; roles << KelvinRole; }
    }
    if (o.contains("color")) {
        const QJsonObject c = o.value("color").toObject();
        if (c.contains("hue")) { f.hue = c.value("hue").toDouble(); roles << HueRole; }
        if (c.contains("saturation")) { f.sat = c.value("saturation").toDouble(); roles << SatRole; }
    }
    if (o.contains("color_mode")) {
        QString cm = o.value("color_mode").toString();
        if (cm != f.colorMode) { f.colorMode = cm; roles << ColorModeRole; }
    }
    if (o.contains("linkquality")) {
        f.lqi = o.value("linkquality").toInt(); roles << LqiRole;
    }
    if (!roles.isEmpty()) touchRow(r, roles);
}

void FixtureModel::onAvailability(const QString &name, bool online)
{
    int r = indexOf(name);
    if (r < 0) return;
    if (m_fx[r].available != online) { m_fx[r].available = online; touchRow(r, {AvailableRole}); }
}

void FixtureModel::setPower(const QString &name, bool on)
{
    if (m_mqtt) m_mqtt->publishSet(name, on ? "{\"state\":\"ON\",\"transition\":0.5}"
                                           : "{\"state\":\"OFF\",\"transition\":0.5}");
}
void FixtureModel::setBrightnessPct(const QString &name, int pct)
{
    // transition overlaps the ~120ms publish cadence so the bulb glides
    // between targets instead of stepping — feels live on the fader
    if (m_mqtt) m_mqtt->publishSet(name, "{\"brightness\":" + QByteArray::number(qRound(qBound(0,pct,100)*2.54)) +
                                         ",\"transition\":0.25}");
}
void FixtureModel::setKelvin(const QString &name, int kelvin)
{
    if (m_mqtt) m_mqtt->publishSet(name, "{\"color_temp\":" + QByteArray::number(qRound(1000000.0/qBound(1800,kelvin,6536))) +
                                         ",\"transition\":0.25}");
}
void FixtureModel::setColorHS(const QString &name, double h, double s)
{
    if (m_mqtt) m_mqtt->publishSet(name, "{\"color\":{\"h\":" + QByteArray::number(qRound(h)) +
                                             ",\"s\":" + QByteArray::number(qRound(s)) +
                                             "},\"transition\":0.25}");
}
void FixtureModel::setLabel(const QString &name, const QString &label)
{
    int r = indexOf(name);
    if (r < 0) return;
    m_fx[r].label = label;
    QSettings s; s.setValue("labels/" + name, label);
    touchRow(r, {LabelRole});
}
void FixtureModel::setSat(const QString &name, double s)
{
    if (m_mqtt) m_mqtt->publishSet(name, "{\"color\":{\"s\":" + QByteArray::number(qRound(s)) +
                                             "},\"transition\":0.25}");
}
void FixtureModel::setAllPower(bool on)           { for (auto &f : m_fx) setPower(f.name, on); }
void FixtureModel::setAllBrightnessPct(int pct)   { for (auto &f : m_fx) setBrightnessPct(f.name, pct); }
void FixtureModel::setAllKelvin(int kelvin)       { for (auto &f : m_fx) setKelvin(f.name, kelvin); }
void FixtureModel::setAllColorHS(double h, double s) { for (auto &f : m_fx) setColorHS(f.name, h, s); }
void FixtureModel::setAllSat(double s)            { for (auto &f : m_fx) setSat(f.name, s); }
