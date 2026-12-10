#include "bridgemanager.h"
#include <QProcessEnvironment>
#include <QRegularExpression>
#include <QDir>

static const QString kZ2mDir = QStringLiteral("C:/Users/mikel/zigbee2mqtt");
static const QRegularExpression kAnsi(QStringLiteral("\x1b\\[[0-9;]*m"));

BridgeManager::BridgeManager(QObject *parent) : QObject(parent)
{
    m_ping.setInterval(2000);
    m_ping.setSingleShot(true);
}

BridgeManager::~BridgeManager() { stop(); }

QString BridgeManager::statusText() const
{
    if (m_running) return m_status;
    return "stopped";
}

void BridgeManager::appendLog(const QString &line)
{
    const QStringList rows = m_log.stringList();
    if (rows.size() > 600) m_log.removeRows(0, rows.size() - 600);
    int r = m_log.rowCount();
    m_log.insertRow(r);
    m_log.setData(m_log.index(r), line);
}

void BridgeManager::start()
{
    if (m_proc) return;
    appendLog("--- starting zigbee2mqtt ---");
    m_status = "starting";
    emit statusTextChanged();

    m_proc = new QProcess(this);
    m_proc->setWorkingDirectory(kZ2mDir);
    m_proc->setProgram(QStringLiteral("cmd.exe"));
    m_proc->setArguments({"/c", "pnpm", "start"});
    m_proc->setProcessChannelMode(QProcess::MergedChannels);

    QProcessEnvironment env = QProcessEnvironment::systemEnvironment();
    const QString npmDir = qEnvironmentVariable("APPDATA") + "\\npm";
    if (!env.value("PATH").contains(npmDir, Qt::CaseInsensitive))
        env.insert("PATH", env.value("PATH") + ";" + npmDir);
    m_proc->setProcessEnvironment(env);

    connect(m_proc, &QProcess::readyRead, this, [this]{
        const QString out = QString::fromLocal8Bit(m_proc->readAll());
        for (const QString &l : out.split('\n')) {
            QString s = l; s.remove(kAnsi);
            if (!s.trimmed().isEmpty()) appendLog(s.trimmed());
            if (s.contains("Zigbee2MQTT started")) { m_status = "online"; emit statusTextChanged(); }
        }
    });
    connect(m_proc, &QProcess::started, this, [this]{
        m_running = true;
        m_status = "starting";
        emit runningChanged(); emit statusTextChanged(); emit started();
        // Wrap in a job object so the whole tree (cmd -> pnpm -> node) dies together
        if (!m_job) {
            m_job = CreateJobObjectW(nullptr, nullptr);
            JOBOBJECT_EXTENDED_LIMIT_INFORMATION info{};
            info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
            SetInformationJobObject(m_job, JobObjectExtendedLimitInformation, &info, sizeof(info));
        }
        HANDLE hp = OpenProcess(PROCESS_ALL_ACCESS, FALSE, m_proc->processId());
        if (hp) { AssignProcessToJobObject(m_job, hp); CloseHandle(hp); }
    });
    connect(m_proc, &QProcess::finished, this, [this](int code, QProcess::ExitStatus){
        appendLog(QStringLiteral("--- zigbee2mqtt exited (%1) ---").arg(code));
        cleanup();
    });
    connect(m_proc, &QProcess::errorOccurred, this, [this](QProcess::ProcessError e){
        appendLog(QStringLiteral("--- process error %1 ---").arg(e));
        cleanup();
    });

    m_proc->start();
}

void BridgeManager::stop()
{
    if (!m_proc) return;
    appendLog("--- stopping zigbee2mqtt ---");
    m_status = "stopping";
    emit statusTextChanged();
    if (m_job) TerminateJobObject(m_job, 1);
    m_proc->kill();
    m_proc->waitForFinished(5000);
    cleanup();
}

void BridgeManager::cleanup()
{
    if (m_job) { CloseHandle(m_job); m_job = nullptr; }
    if (m_proc) { m_proc->deleteLater(); m_proc = nullptr; }
    if (m_running) { m_running = false; emit runningChanged(); }
    m_status = "stopped";
    emit statusTextChanged();
}
