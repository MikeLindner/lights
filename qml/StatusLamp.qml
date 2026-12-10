import QtQuick

// Small chrome-bezel indicator lamp + engraved caption.
Column {
    id: root
    property string label: ""
    property color lampColor: "#3ddc78"
    property bool on: false
    spacing: 4
    width: 64

    Rectangle {
        anchors.horizontalCenter: parent.horizontalCenter
        width: 22; height: 22; radius: 11
        gradient: Gradient {
            GradientStop { position: 0.0; color: "#e9e9e9" }
            GradientStop { position: 1.0; color: "#777" }
        }
        Rectangle {
            anchors.centerIn: parent
            width: 14; height: 14; radius: 7
            color: root.on ? root.lampColor : "#2a2a2a"
            border.width: 1; border.color: "#111"
            // glow halo
            Rectangle {
                anchors.centerIn: parent
                width: 26; height: 26; radius: 13
                color: "transparent"
                border.width: 0
                visible: root.on
                Rectangle {
                    anchors.fill: parent; radius: 13
                    color: root.lampColor; opacity: 0.22
                }
            }
        }
    }
    Text {
        anchors.horizontalCenter: parent.horizontalCenter
        text: root.label
        color: "#9a9a9a"
        style: Text.Sunken; styleColor: "#000"
        font.pixelSize: 10; font.letterSpacing: 1.5
    }
}
