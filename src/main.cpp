#include <QGuiApplication>
#include <QQmlApplicationEngine>
#include <QQmlContext>
#include <QQuickWindow>
#include <windows.h>
#include <dwmapi.h>
#include <QFile>
#include <QDir>
#include <QMetaEnum>
#include <QSGRendererInterface>
#include "mqttcontroller.h"
#include "fixturemodel.h"
#include "bridgemanager.h"
#include "donglemonitor.h"
#include "scenestore.h"

// route Qt/QML warnings into %TEMP%\lights-diag.txt (GUI subsystem has no console)
static void diagHandler(QtMsgType, const QMessageLogContext &, const QString &msg)
{
    QFile f(QDir::temp().filePath("lights-diag.txt"));
    if (f.open(QIODevice::Append | QIODevice::Text))
        f.write(msg.toUtf8() + '\n');
}

int main(int argc, char *argv[])
{
    qInstallMessageHandler(diagHandler);
    QGuiApplication app(argc, argv);
    app.setApplicationName("StudioLights");
    app.setApplicationDisplayName("Studio Lights");

    // single instance — two copies would fight over MQTT client id and COM9
    HANDLE mutex = CreateMutexW(nullptr, TRUE, L"StudioLightsAppSingleton");
    if (GetLastError() == ERROR_ALREADY_EXISTS) {
        MessageBoxW(nullptr, L"Studio Lights is already running.", L"Studio Lights", MB_ICONINFORMATION);
        return 0;
    }

    FixtureModel fixtures;
    MqttController mqtt;
    fixtures.setMqtt(&mqtt);
    QObject::connect(&mqtt, &MqttController::deviceState,
                     &fixtures, &FixtureModel::onDeviceState);
    QObject::connect(&mqtt, &MqttController::deviceAvailability,
                     &fixtures, &FixtureModel::onAvailability);
    QObject::connect(&mqtt, &MqttController::deviceList,
                     &fixtures, &FixtureModel::onDeviceList);

    BridgeManager bridge;
    DongleMonitor dongle;
    SceneStore scenes(&fixtures, &mqtt);
    app.installNativeEventFilter(&dongle);
    dongle.refresh();

    QQmlApplicationEngine engine;
    engine.rootContext()->setContextProperty("fixtures", &fixtures);
    engine.rootContext()->setContextProperty("mqtt", &mqtt);
    engine.rootContext()->setContextProperty("bridge", &bridge);
    engine.rootContext()->setContextProperty("dongle", &dongle);
    engine.rootContext()->setContextProperty("scenes", &scenes);
    engine.loadFromModule("StudioLights", "Main");
    if (engine.rootObjects().isEmpty())
        return -1;
    // dark title bar
    for (QObject *o : engine.rootObjects()) {
        if (auto *w = qobject_cast<QQuickWindow*>(o)) {
            const BOOL dark = TRUE;
            DwmSetWindowAttribute(reinterpret_cast<HWND>(w->winId()), 20, &dark, sizeof(dark));

            // diagnostics — write render backend to %TEMP%\lights-diag.txt
            QFile f(QDir::temp().filePath("lights-diag.txt"));
            if (f.open(QIODevice::WriteOnly))
                f.write(QByteArray("graphicsApi=") +
                        QByteArray::number(int(w->rendererInterface()->graphicsApi())) + '\n');
        }
    }
    return app.exec();
}
