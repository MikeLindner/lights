import QtQuick
import QtQuick.Controls
import QtQuick.Layouts

ApplicationWindow {
    id: win
    visible: true
    visibility: Window.Maximized      // open filling the work area — nothing clipped
    width: 1400; height: 860
    minimumWidth: 900; minimumHeight: 640
    title: "Studio Lights"
    color: "#101010"

    // ---- black tolex background ----
    Image {
        anchors.fill: parent
        source: "assets/leather.jpg"
        fillMode: Image.Tile
        opacity: 0.6
    }
    Rectangle { anchors.fill: parent; color: "#000"; opacity: 0.2 }

    // ================= DECK LAYOUT — header / strips / footer =================
    // Explicit y/height — no positioner, no anchors between siblings.
    Item {
        id: deck
        anchors.fill: parent

    // ================= HEADER — black leather, chrome trim =================
    Rectangle {
        id: headerBar
        y: 0
        width: deck.width
        height: 96
        color: "#161616"
        Image { anchors.fill: parent; source: "assets/leather.jpg"; fillMode: Image.Tile; opacity: 0.5 }

        // lamps + START — literal x/y, no anchors, no positioners
        StatusLamp {
            x: parent.width - 348; y: 28; width: 64; height: 40
            label: "DONGLE"; lampColor: "#e8a33d"; on: dongle.present
        }
        StatusLamp {
            x: parent.width - 260; y: 28; width: 64; height: 40
            label: "MQTT"; lampColor: "#3ddc78"; on: mqtt.connected
        }
        StatusLamp {
            x: parent.width - 172; y: 28; width: 64; height: 40
            label: "BRIDGE"; lampColor: "#5fb4ff"; on: mqtt.bridgeOnline
        }
        ChromeButton {
            x: parent.width - 92; y: 6
            round: true; width: 72; height: 72
            lit: bridge.running
            allOk: dongle.present && mqtt.connected && mqtt.bridgeOnline
            onClicked: bridge.toggle()
            Rectangle {
                anchors.centerIn: parent
                width: 28; height: 28; radius: 14
                color: (dongle.present && mqtt.connected && mqtt.bridgeOnline) ? "#3ddc78" : "#8a2820"
                border.width: 2; border.color: "#000"
            }
        }
        Text {
            x: parent.width - 92; y: 80; width: 72
            horizontalAlignment: Text.AlignHCenter
            text: bridge.running ? "STOP" : "START"
            color: "#b9bbc0"; style: Text.Sunken; styleColor: "#000"
            font.pixelSize: 10; font.letterSpacing: 3; font.bold: true
        }
    }

    // ================= CHANNEL STRIPS =================
    Rectangle {
        // rounded chrome-edged box around the strips — V-series body trim,
        // replaces the old horizontal pinlines
        x: 12
        y: 104
        width: deck.width - 24
        height: deck.height - 96 - 108 - 16
        radius: 8
        clip: true
        color: "#131313"
        border.width: 1
        border.color: "#a8abb0"

        // hugging pinline trim around the tile cluster — same stack as the
        // boxes' own frame: 2px silver, dark gap, inner hairline
        Rectangle {
            x: row.x + row.childrenRect.x - 6
            y: row.y + row.childrenRect.y - 6
            width: row.childrenRect.width + 12
            height: row.childrenRect.height + 12
            radius: 5
            visible: row.childrenRect.width > 0
            color: "#a8abb0"
        }
        Rectangle {
            x: row.x + row.childrenRect.x - 4
            y: row.y + row.childrenRect.y - 4
            width: row.childrenRect.width + 8
            height: row.childrenRect.height + 8
            radius: 4
            color: "#0a0a0a"
            visible: row.childrenRect.width > 0
        }
        Rectangle {
            x: row.x + row.childrenRect.x - 2
            y: row.y + row.childrenRect.y - 2
            width: row.childrenRect.width + 4
            height: row.childrenRect.height + 4
            radius: 3
            color: "transparent"
            border.width: 1; border.color: "#5c5e63"
            visible: row.childrenRect.width > 0
        }

        Row {
            id: row
            anchors.fill: parent
            anchors.margins: 20
            spacing: 18

            Repeater {
                id: fixtureRepeater
                model: fixtures
                FixtureTile {
                    height: row.height
                    name: model.name
                    label: model.label
                    on: model.on
                    brightness: model.brightness
                    kelvin: model.kelvin
                    hue: model.hue
                    sat: model.sat
                    lqi: model.lqi
                    available: model.available
                    colorMode: model.colorMode
                }
            }
        }

        // empty-state overlay
        Column {
            anchors.centerIn: parent
            spacing: 14
            visible: fixtureRepeater.count === 0
            Text {
                anchors.horizontalCenter: parent.horizontalCenter
                text: bridge.running ? "Waiting for devices…" : "Backend stopped — press RUN"
                color: "#b9bbc0"; style: Text.Sunken; styleColor: "#000"
                font.pixelSize: 18; font.letterSpacing: 3
            }
            Text {
                anchors.horizontalCenter: parent.horizontalCenter
                visible: !dongle.present
                text: "DONGLE NOT DETECTED"
                color: "#e8a33d"; font.pixelSize: 14; font.letterSpacing: 2
            }
        }
    }

    // ================= FOOTER — scenes, log, signature =================
    Rectangle {
        id: footerBar
        y: deck.height - 108
        width: deck.width
        height: 108
        color: "#141414"
        Image { anchors.fill: parent; source: "assets/leather.jpg"; fillMode: Image.Tile; opacity: 0.55 }

        Row {
            anchors.left: parent.left
            anchors.leftMargin: 20
            anchors.verticalCenter: parent.verticalCenter
            spacing: 12

            Text {
                anchors.verticalCenter: parent.verticalCenter
                text: "SCENES"; color: "#9a9ca2"; style: Text.Sunken; styleColor: "#000"
                font.pixelSize: 12; font.letterSpacing: 2
            }
            Repeater {
                model: scenes.names
                Item {
                    width: 118; height: 46
                    ChromeButton {
                        anchors.fill: parent
                        skin: "amp"; text: modelData.toUpperCase()
                        onClicked: scenes.recall(modelData)
                        onRightClicked: { sceneMenu.scene = modelData; sceneMenu.popup() }
                    }
                    // padlock badge on locked scenes
                    Item {
                        visible: scenes.isLocked(modelData)
                        anchors.top: parent.top; anchors.topMargin: 4
                        anchors.right: parent.right; anchors.rightMargin: 6
                        width: 10; height: 12
                        Rectangle { // shackle
                            anchors.horizontalCenter: parent.horizontalCenter
                            width: 8; height: 6; radius: 4
                            color: "transparent"; border.width: 1.5; border.color: "#e8a33d"
                        }
                        Rectangle { // body
                            anchors.bottom: parent.bottom
                            width: 10; height: 7; radius: 1
                            color: "#e8a33d"
                        }
                    }
                }
            }
            ChromeButton {
                skin: "amp"; width: 92; height: 46; text: "SAVE +"
                onClicked: saveDialog.open()
            }
        }

        // signature — bottom right, wide-tracked caps like the Hasselblad wordmark
        Column {
            anchors.right: parent.right
            anchors.rightMargin: 22
            anchors.verticalCenter: parent.verticalCenter
            spacing: 3
            Text {
                anchors.right: parent.right
                text: "MICHAEL LINDNER"
                color: "#dcdde0"
                font.pixelSize: 16
                font.letterSpacing: 6
                font.weight: Font.DemiBold
            }
            Text {
                anchors.right: parent.right
                text: "MIKES.AU"
                color: "#8f9094"
                font.pixelSize: 11
                font.letterSpacing: 5
            }
        }
    }

    }  // end deck

    // inset chrome frame — double edge just inside the window
    Rectangle {
        z: 60
        anchors.fill: parent
        anchors.margins: 8
        color: "transparent"
        radius: 8
        border.width: 1.5
        border.color: "#a8abb0"
    }
    Rectangle {
        z: 60
        anchors.fill: parent
        anchors.margins: 11
        color: "transparent"
        radius: 6
        border.width: 1
        border.color: "#5c5e63"
    }

    // ================= LOG pull-tab — right edge, sideways =================
    Rectangle {
        anchors.right: parent.right
        anchors.rightMargin: 18   // sits inside the chrome frame, like a V-series side latch
        anchors.bottom: parent.bottom
        anchors.bottomMargin: 140
        width: 22; height: 96
        radius: 4
        color: tabMa.containsMouse ? "#2e2e2e" : "#1e1e1e"
        border.width: 1; border.color: "#5c5e63"
        Text {
            anchors.centerIn: parent
            rotation: 90
            text: "LOG"
            color: "#9a9ca2"; font.pixelSize: 11; font.letterSpacing: 3
        }
        MouseArea {
            id: tabMa
            anchors.fill: parent
            hoverEnabled: true
            onClicked: logDrawer.open()
        }
    }

    // ================= LOG DRAWER =================
    Drawer {
        id: logDrawer
        edge: Qt.RightEdge
        width: 460; height: win.height
        background: Rectangle { color: "#141414" }
        contentItem: Column {
            anchors.fill: parent; anchors.margins: 12; spacing: 8
            Text { text: "ZIGBEE2MQTT LOG"; color: "#9a9ca2"; font.pixelSize: 12; font.letterSpacing: 3 }
            ListView {
                width: parent.width; height: parent.height - 30
                clip: true
                model: bridge.log
                delegate: Text {
                    width: ListView.view.width
                    text: model.display
                    color: "#8fe08f"
                    font.family: "Consolas"; font.pixelSize: 11
                    wrapMode: Text.Wrap
                }
                onCountChanged: positionViewAtEnd()
            }
        }
    }

    // ================= SAVE SCENE DIALOG =================
    Dialog {
        id: saveDialog
        modal: true
        anchors.centerIn: parent
        width: 380
        background: Rectangle {
            radius: 8; color: "#141414"; border.width: 2; border.color: "#a8abb0"
        }
        contentItem: Column {
            spacing: 14
            Text { text: "SAVE SCENE"; color: "#dcdde0"; font.pixelSize: 14; font.letterSpacing: 3 }
            TextField {
                id: sceneName
                width: parent.width
                placeholderText: "Scene name — e.g. KEY LIGHT"
                color: "#eee"
                font.pixelSize: 15
                background: Rectangle { radius: 6; color: "#0c0c0c"; border.width: 1; border.color: "#5c5e63" }
            }
            Row {
                spacing: 10; anchors.horizontalCenter: parent.horizontalCenter
                ChromeButton {
                    skin: "amp"; text: "SAVE"; width: 120
                    onClicked: { scenes.save(sceneName.text); sceneName.text = ""; saveDialog.close() }
                }
                ChromeButton {
                    skin: "amp"; text: "CANCEL"; width: 120
                    onClicked: saveDialog.close()
                }
            }
        }
    }

    // ================= SCENE CONTEXT MENU =================
    Menu {
        id: sceneMenu
        property string scene: ""
        background: Rectangle {
            implicitWidth: 160
            color: "#1c1c1c"; border.width: 1; border.color: "#5c5e63"; radius: 6
        }
        delegate: MenuItem {
            contentItem: Text {
                text: parent.text; color: "#dcdde0"
                font.pixelSize: 13; font.letterSpacing: 1.5
                leftPadding: 14
            }
            background: Rectangle { color: parent.highlighted ? "#333436" : "transparent"; radius: 4 }
        }
        MenuItem {
            text: scenes.isLocked(sceneMenu.scene) ? "UNLOCK" : "LOCK"
            onTriggered: scenes.setLocked(sceneMenu.scene, !scenes.isLocked(sceneMenu.scene))
        }
        MenuItem {
            text: "DELETE"
            onTriggered: {
                if (scenes.isLocked(sceneMenu.scene)) confirmDelete.open()
                else scenes.remove(sceneMenu.scene)
            }
        }
    }

    // ================= ARE YOU SURE (locked scene delete) =================
    Dialog {
        id: confirmDelete
        modal: true
        anchors.centerIn: parent
        width: 400
        background: Rectangle {
            radius: 8; color: "#141414"; border.width: 2; border.color: "#c03a2a"
        }
        contentItem: Column {
            spacing: 16
            Text {
                text: "ARE YOU SURE?"
                color: "#e8a33d"; font.pixelSize: 16; font.letterSpacing: 4; font.bold: true
                anchors.horizontalCenter: parent.horizontalCenter
            }
            Text {
                width: parent.width
                wrapMode: Text.Wrap
                horizontalAlignment: Text.AlignHCenter
                text: "Scene '" + sceneMenu.scene.toUpperCase() + "' is locked.\nDelete it anyway?"
                color: "#dcdde0"; font.pixelSize: 13
            }
            Row {
                spacing: 10; anchors.horizontalCenter: parent.horizontalCenter
                ChromeButton {
                    skin: "amp"; text: "DELETE"; width: 130
                    onClicked: { scenes.remove(sceneMenu.scene); confirmDelete.close() }
                }
                ChromeButton {
                    skin: "amp"; text: "KEEP"; width: 130
                    onClicked: confirmDelete.close()
                }
            }
        }
    }
}
