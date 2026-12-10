cmake_minimum_required(VERSION 3.21)
project(StudioLights VERSION 1.0 LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

find_package(Qt6 6.5 REQUIRED COMPONENTS Quick Network)
qt_standard_project_setup(REQUIRES 6.5)

qt_add_executable(lights
    src/main.cpp
    assets/app.rc
    src/mqttcontroller.h src/mqttcontroller.cpp
    src/fixturemodel.h src/fixturemodel.cpp
    src/bridgemanager.h src/bridgemanager.cpp
    src/donglemonitor.h src/donglemonitor.cpp
    src/scenestore.h src/scenestore.cpp
)

qt_add_qml_module(lights
    URI StudioLights
    VERSION 1.0
    QML_FILES
        qml/Main.qml
        qml/FixtureTile.qml
        qml/ChromeButton.qml
        qml/KelvinSlider.qml
        qml/StatusLamp.qml
    RESOURCES
        qml/assets/leather.jpg
        qml/assets/brushed.png
)

# Windows GUI subsystem — no console window on launch.
# Qt6::EntryPointPrivate supplies WinMain that forwards to main().
set_target_properties(lights PROPERTIES WIN32_EXECUTABLE TRUE)

target_link_libraries(lights PRIVATE Qt6::Quick Qt6::Network Qt6::EntryPointPrivate Setupapi dwmapi)
