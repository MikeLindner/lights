#pragma once
#include <QObject>
#include <QStringList>
#include <QSet>
#include <QJsonObject>

class FixtureModel;
class MqttController;

class SceneStore : public QObject
{
    Q_OBJECT
    Q_PROPERTY(QStringList names READ names NOTIFY namesChanged)
public:
    SceneStore(FixtureModel *fx, MqttController *mqtt, QObject *parent = nullptr);
    QStringList names() const { return m_scenes.keys(); }

    Q_INVOKABLE void save(const QString &name);
    Q_INVOKABLE void recall(const QString &name);
    Q_INVOKABLE void remove(const QString &name);
    Q_INVOKABLE void setLocked(const QString &name, bool locked);
    Q_INVOKABLE bool isLocked(const QString &name) const { return m_locked.contains(name); }

signals:
    void namesChanged();

private:
    QString path() const;
    void persist();
    void load();
    FixtureModel *m_fx;
    MqttController *m_mqtt;
    QMap<QString,QJsonObject> m_scenes;
    QSet<QString> m_locked;
};
