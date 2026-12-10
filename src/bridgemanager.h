#pragma once
#include <QObject>
#include <QProcess>
#include <QStringListModel>
#include <QTimer>
#include <windows.h>

class BridgeManager : public QObject
{
    Q_OBJECT
    Q_PROPERTY(bool running READ running NOTIFY runningChanged)
    Q_PROPERTY(QString statusText READ statusText NOTIFY statusTextChanged)
    Q_PROPERTY(QStringListModel* log READ log CONSTANT)
public:
    explicit BridgeManager(QObject *parent = nullptr);
    ~BridgeManager() override;
    bool running() const { return m_running; }
    QString statusText() const;
    QStringListModel *log() { return &m_log; }

    Q_INVOKABLE void start();
    Q_INVOKABLE void stop();
    Q_INVOKABLE void toggle() { m_running ? stop() : start(); }

signals:
    void runningChanged();
    void statusTextChanged();
    void started();

private:
    void appendLog(const QString &line);
    void cleanup();
    QProcess *m_proc = nullptr;
    HANDLE m_job = nullptr;
    QStringListModel m_log;
    QTimer m_ping;
    bool m_running = false;
    QString m_status = "stopped";
};
