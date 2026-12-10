#include "donglemonitor.h"
#include <windows.h>
#include <setupapi.h>
#include <initguid.h>
#include <devguid.h>
#include <QRegularExpression>

DongleMonitor::DongleMonitor(QObject *parent) : QObject(parent) {}

bool DongleMonitor::nativeEventFilter(const QByteArray &type, void *msg, qintptr *)
{
    if (type == "windows_generic_MSG" || type == "windows_dispatcher_MSG") {
        MSG *m = static_cast<MSG*>(msg);
        if (m->message == WM_DEVICECHANGE)
            refresh();
    }
    return false;
}

bool DongleMonitor::scan(QString *portOut)
{
    HDEVINFO h = SetupDiGetClassDevsW(&GUID_DEVCLASS_PORTS, nullptr, nullptr, DIGCF_PRESENT);
    if (h == INVALID_HANDLE_VALUE) return false;
    SP_DEVINFO_DATA data{};
    data.cbSize = sizeof(data);
    bool found = false;
    for (DWORD i = 0; SetupDiEnumDeviceInfo(h, i, &data); ++i) {
        wchar_t hwid[512] = {};
        DWORD need = 0;
        if (!SetupDiGetDeviceRegistryPropertyW(h, &data, SPDRP_HARDWAREID, nullptr,
                                             reinterpret_cast<PBYTE>(hwid), sizeof(hwid), &need))
            continue;
        const QString id = QString::fromWCharArray(hwid);
        if (!id.contains(QStringLiteral("VID_10C4"), Qt::CaseInsensitive) ||
            !id.contains(QStringLiteral("PID_EA60"), Qt::CaseInsensitive))
            continue;
        wchar_t name[256] = {};
        QString port;
        if (SetupDiGetDeviceRegistryPropertyW(h, &data, SPDRP_FRIENDLYNAME, nullptr,
                                            reinterpret_cast<PBYTE>(name), sizeof(name), &need)) {
            const QString fn = QString::fromWCharArray(name);
            static const QRegularExpression re(QStringLiteral("\\((COM\\d+)\\)"));
            auto m = re.match(fn);
            if (m.hasMatch()) port = m.captured(1);
        }
        if (portOut) *portOut = port;
        found = true;
        break;
    }
    SetupDiDestroyDeviceInfoList(h);
    return found;
}

void DongleMonitor::refresh()
{
    QString port;
    bool p = scan(&port);
    if (p != m_present || port != m_port) {
        m_present = p;
        m_port = port;
        emit changed();
    }
}
