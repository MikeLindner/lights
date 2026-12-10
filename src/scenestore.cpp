#include "scenestore.h"
#include "fixturemodel.h"
#include "mqttcontroller.h"
#include <QStandardPaths>
#include <QDir>
#include <QFile>
#include <QJsonDocument>
#include <QJsonArray>

SceneStore::SceneStore(FixtureModel *fx, MqttController *mqtt, QObject *parent)
    : QObject(parent), m_fx(fx), m_mqtt(mqtt) { load(); }

QString SceneStore::path() const
{
    QString d = QStandardPaths::writableLocation(QStandardPaths::AppDataLocation);
    QDir().mkpath(d);
    return d + "/scenes.json";
}

void SceneStore::save(const QString &name)
{
    if (name.trimmed().isEmpty()) return;
    QJsonObject scene;
    for (const auto &f : m_fx->snapshot()) {
        scene.insert(f.name, QJsonObject{
            {"state", f.on ? "ON" : "OFF"},
            {"brightness", f.brightness},
            {"color_temp", f.kelvin > 0 ? int(1000000.0/f.kelvin) : 370},
            {"hue", f.hue}, {"sat", f.sat}
        });
    }
    m_scenes.insert(name.trimmed(), scene);
    persist();
    emit namesChanged();
}

void SceneStore::recall(const QString &name)
{
    auto it = m_scenes.constFind(name);
    if (it == m_scenes.constEnd()) return;
    const QJsonObject scene = it.value();
    for (auto k = scene.constBegin(); k != scene.constEnd(); ++k) {
        const QJsonObject s = k.value().toObject();
        QJsonObject payload;
        payload["state"] = s.value("state").toString("ON");
        payload["brightness"] = s.value("brightness").toInt();
        payload["color_temp"] = s.value("color_temp").toInt(370);
        payload["color"] = QJsonObject{{"h", s.value("hue").toDouble()},
                                       {"s", s.value("sat").toDouble()}};
        m_mqtt->publishSet(k.key(), QJsonDocument(payload).toJson(QJsonDocument::Compact));
    }
}

void SceneStore::remove(const QString &name)
{
    m_scenes.remove(name);
    m_locked.remove(name);
    persist();
    emit namesChanged();
}

void SceneStore::setLocked(const QString &name, bool locked)
{
    if (locked) m_locked.insert(name); else m_locked.remove(name);
    persist();
    emit namesChanged();
}

void SceneStore::persist()
{
    QJsonObject sceneObj;
    for (auto it = m_scenes.constBegin(); it != m_scenes.constEnd(); ++it)
        sceneObj.insert(it.key(), it.value());
    QJsonArray lockArr;
    for (const auto &n : m_locked) lockArr.append(n);
    QJsonObject root;
    root["scenes"] = sceneObj;
    root["locked"] = lockArr;
    QFile f(path());
    if (f.open(QIODevice::WriteOnly))
        f.write(QJsonDocument(root).toJson(QJsonDocument::Indented));
}

void SceneStore::load()
{
    QFile f(path());
    if (!f.open(QIODevice::ReadOnly)) return;
    const QJsonObject root = QJsonDocument::fromJson(f.readAll()).object();
    // legacy format: root was the scene map itself
    const QJsonObject sceneObj = root.contains("scenes") ? root["scenes"].toObject() : root;
    for (auto it = sceneObj.constBegin(); it != sceneObj.constEnd(); ++it)
        m_scenes.insert(it.key(), it.value().toObject());
    for (const auto &v : root.value("locked").toArray())
        m_locked.insert(v.toString());
}
