#pragma once
#include <QObject>
#include <QAbstractNativeEventFilter>
#include <QString>

class DongleMonitor : public QObject, public QAbstractNativeEventFilter
{
    Q_OBJECT
    Q_PROPERTY(bool present READ present NOTIFY changed)
    Q_PROPERTY(QString portName READ portName NOTIFY changed)
public:
    explicit DongleMonitor(QObject *parent = nullptr);
    bool present() const { return m_present; }
    QString portName() const { return m_port; }

    Q_INVOKABLE void refresh();
    bool nativeEventFilter(const QByteArray &type, void *msg, qintptr *result) override;

signals:
    void changed();

private:
    bool scan(QString *portOut);
    bool m_present = false;
    QString m_port;
};
