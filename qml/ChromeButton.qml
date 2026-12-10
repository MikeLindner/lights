import QtQuick

// Push button. skin "chrome" = brushed metal face; skin "amp" = gold-framed
// black Marshall face. round + chrome = shutter-release mode.
Item {
    id: root
    property string text: ""
    property string skin: "chrome"
    property bool lit: false
    property bool round: false
    property bool allOk: false         // round skin: top LED goes green when true
    property color accent: "#e8a33d"
    signal clicked()
    signal rightClicked()

    implicitWidth: round ? 88 : 130
    implicitHeight: round ? 88 : 56

    // outer frame
    Rectangle {
        anchors.fill: parent
        radius: root.round ? width/2 : 8
        gradient: Gradient {
            GradientStop { position: 0.0; color: root.skin === "amp" ? "#e2e3e6" : (ma.pressed ? "#7a7a7a" : "#e9e9e9") }
            GradientStop { position: 0.45; color: root.skin === "amp" ? "#b4b6ba" : (ma.pressed ? "#6a6a6a" : "#b9b9b9") }
            GradientStop { position: 0.55; color: root.skin === "amp" ? "#8f9196" : (ma.pressed ? "#585858" : "#8f8f8f") }
            GradientStop { position: 1.0; color: root.skin === "amp" ? "#5c5e63" : (ma.pressed ? "#4e4e4e" : "#6d6d6d") }
        }
        border.width: 1
        border.color: "#1c1c1c"
    }
    // inner face — black for amp, inset for round
    Rectangle {
        anchors.fill: parent
        anchors.margins: root.round ? 7 : (root.skin === "amp" ? 3 : 4)
        radius: root.round ? width/2 : 6
        color: (root.round || root.skin === "amp") ? (ma.pressed ? "#050505" : "#111111") : "transparent"
        border.width: 1
        border.color: root.skin === "amp" ? "#2e3033" : (root.round ? "#3a3a3a" : "#f2f2f2")
        opacity: root.round || root.skin === "amp" ? 1.0 : 0.6
    }
    Rectangle {
        visible: root.round
        width: 8; height: 8; radius: 4
        color: root.allOk ? "#3ddc78" : "#c03a2a"
        anchors.horizontalCenter: parent.horizontalCenter
        anchors.top: parent.top; anchors.topMargin: 14
    }

    Text {
        anchors.centerIn: parent
        text: root.text
        color: root.lit ? "#ffd98f" : (root.skin === "amp" ? "#dcdde0" : (root.round ? "#d9d9d9" : "#3b3b3b"))
        style: Text.Sunken
        styleColor: root.skin === "amp" || root.round ? "#000000" : "#ffffff"
        font.pixelSize: root.round ? 15 : 15
        font.letterSpacing: 2
        font.bold: root.lit
    }

    MouseArea {
        id: ma
        anchors.fill: parent
        acceptedButtons: Qt.LeftButton | Qt.RightButton
        onClicked: function(m) {
            if (m.button === Qt.RightButton) root.rightClicked()
            else root.clicked()
        }
    }
}
