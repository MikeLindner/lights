#pragma once
#include <QAbstractListModel>
#include <QVector>

struct Fixture {
    QString name;      // zigbee friendly_name (topic key)
    QString label;     // user display label
    bool on = false;
    int brightness = 0;    // 0-254 as reported
    int kelvin = 3500;
    double hue = 30.0;
    double sat = 20.0;
    int lqi = 0;
    bool available = false;
    QString colorMode; // "color_temp" | "xy" — reported by the bulb
};

class MqttController;

class FixtureModel : public QAbstractListModel
{
    Q_OBJECT
public:
    enum Role { NameRole = Qt::UserRole+1, LabelRole, OnRole, BrightnessRole,
                KelvinRole, HueRole, SatRole, LqiRole, AvailableRole, ColorModeRole };
    explicit FixtureModel(QObject *parent = nullptr);

    int rowCount(const QModelIndex &p = {}) const override { return p.isValid() ? 0 : m_fx.size(); }
    QVariant data(const QModelIndex &idx, int role) const override;
    bool setData(const QModelIndex &idx, const QVariant &v, int role) override;
    QHash<int,QByteArray> roleNames() const override;

    void setMqtt(MqttController *m) { m_mqtt = m; }

    Q_INVOKABLE void setPower(const QString &name, bool on);
    Q_INVOKABLE void setBrightnessPct(const QString &name, int pct);
    Q_INVOKABLE void setKelvin(const QString &name, int kelvin);
    Q_INVOKABLE void setColorHS(const QString &name, double h, double s);
    Q_INVOKABLE void setLabel(const QString &name, const QString &label);
    Q_INVOKABLE void setSat(const QString &name, double s);
    Q_INVOKABLE void setAllPower(bool on);
    Q_INVOKABLE void setAllBrightnessPct(int pct);
    Q_INVOKABLE void setAllKelvin(int kelvin);
    Q_INVOKABLE void setAllColorHS(double h, double s);
    Q_INVOKABLE void setAllSat(double s);

    QVector<Fixture> snapshot() const { return m_fx; }

public slots:
    void onDeviceList(const QByteArray &json);
    void onDeviceState(const QString &name, const QByteArray &json);
    void onAvailability(const QString &name, bool online);

private:
    int indexOf(const QString &name) const;
    void touchRow(int r, const QList<int> &roles);
    QVector<Fixture> m_fx;
    MqttController *m_mqtt = nullptr;
};
