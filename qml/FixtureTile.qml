import QtQuick
import QtQuick.Controls

// Channel strip — silver pinline, black tolex, engraved nameplate,
// ON toggle, then two vertical console faders: DIM | TEMP.
Item {
    id: root
    property string name: ""
    property string label: ""
    property bool on: false
    property int brightness: 0          // 0-100 pct
    property int kelvin: 3500
    property double hue: 30
    property double sat: 20
    property int lqi: 0
    property bool available: true
    property string colorMode: ""

    implicitWidth: 300
    implicitHeight: 520

    // static reference-dot tables — never depend on live fixture values
    readonly property var tempDots: [
        { frac: 0.191, color: "#ffb46b" },   // incandescent ~2700K
        { frac: 0.468, color: "#cfe3c9" },   // fluorescent   ~4000K
        { frac: 0.809, color: "#cfe0ff" }    // daylight      ~5600K
    ]
    readonly property var hueDots: [
        { frac: 0.02,  color: "#ff2a1a" },   // red      ~0°
        { frac: 0.083, color: "#ff8c1a" },   // orange   ~30°
        { frac: 0.167, color: "#ffe01a" },   // yellow   ~60°
        { frac: 0.333, color: "#35d435" },   // green    ~120°
        { frac: 0.667, color: "#2a6fff" },   // blue     ~240°
        { frac: 0.736, color: "#6a3bd4" },   // indigo   ~265°
        { frac: 0.833, color: "#b02ad4" }    // violet   ~300°
    ]

    // silver pinline outer frame
    Rectangle { anchors.fill: parent; radius: 5; color: "#a8abb0" }
    Rectangle { anchors.fill: parent; anchors.margins: 2; radius: 4; color: "#0a0a0a" }
    Rectangle {
        anchors.fill: parent; anchors.margins: 4; radius: 3
        color: "transparent"; border.width: 1; border.color: "#5c5e63"
    }
    // tolex face
    Rectangle {
        anchors.fill: parent; anchors.margins: 6; radius: 2; color: "#161616"
        Image {
            anchors.fill: parent
            source: "assets/leather.jpg"
            fillMode: Image.Tile
            opacity: 0.55
        }
    }

    Column {
        anchors.fill: parent
        anchors.margins: 14
        spacing: 10

        // nameplate — engraved sans caps
        Item {
            width: parent.width; height: 34
            Text {
                anchors.centerIn: parent
                text: (root.label || root.name).toUpperCase()
                color: "#dcdde0"
                style: Text.Sunken; styleColor: "#000"
                font.pixelSize: 15; font.letterSpacing: 3
                font.weight: Font.DemiBold
                elide: Text.ElideRight
                width: parent.width - 24
                horizontalAlignment: Text.AlignHCenter
            }
            Rectangle {
                anchors.right: parent.right
                anchors.verticalCenter: parent.verticalCenter
                width: 8; height: 8; radius: 4
                color: !root.available ? "#c03a2a" : root.lqi > 100 ? "#3ddc78" : root.lqi > 0 ? "#e8a33d" : "#555"
                border.width: 1; border.color: "#222"
            }
        }

        // power toggle
        ChromeButton {
            anchors.horizontalCenter: parent.horizontalCenter
            width: parent.width; height: 42
            skin: "amp"
            text: root.on ? "ON" : "OFF"
            lit: root.on
            onClicked: fixtures.setPower(root.name, !root.on)
        }

        // fader bank — DIM | TEMP | COLOR | SAT
        // Static model: delegates are created ONCE. Values flow in through
        // live bindings, so a bulb echo updates the cap instead of destroying
        // and recreating the fader you're dragging.
        Row {
            width: parent.width
            height: parent.height - y
            spacing: 4

            Repeater {
                model: 4
                Column {
                    width: (parent.width - 12) / 4
                    height: parent.height
                    spacing: 4

                    readonly property string chanMode: ["dimmer","kelvin","hue","sat"][index]
                    readonly property string chanTag:  ["DIM","TEMP","COLOR","SAT"][index]
                    readonly property string chanUnit: ["%","K","°","%"][index]
                    readonly property var chanDots: index === 1 ? root.tempDots
                                                  : index === 2 ? root.hueDots : []

                    Text {
                        anchors.horizontalCenter: parent.horizontalCenter
                        text: Math.round(fader.value) + parent.chanUnit
                        color: "#e8e9eb"; font.pixelSize: 13
                        font.family: "Consolas"
                    }
                    KelvinSlider {
                        id: fader
                        width: parent.width
                        height: parent.height - 52
                        mode: parent.chanMode
                        modelValue: index === 0 ? root.brightness
                                  : index === 1 ? root.kelvin
                                  : index === 2 ? root.hue : root.sat
                        dots: parent.chanDots
                        // only adopt echoes for the mode the bulb is actually in —
                        // CCT fader ignores hs/xy-mode reports and vice versa
                        followModel: parent.chanMode === "kelvin" ? root.colorMode === "color_temp"
                                   : (parent.chanMode === "hue" || parent.chanMode === "sat")
                                     ? root.colorMode !== "color_temp"
                                   : true
                        property double lastSend: 0
                        onMoved: function(v) {
                            const t = Date.now()
                            if (!pressed || t - lastSend > 120) {
                                lastSend = t
                                const n = Math.round(v)
                                if (parent.chanMode === "dimmer")      fixtures.setBrightnessPct(root.name, n)
                                else if (parent.chanMode === "kelvin") fixtures.setKelvin(root.name, n)
                                else if (parent.chanMode === "hue")    fixtures.setColorHS(root.name, n, root.sat)
                                else                                   fixtures.setSat(root.name, n)
                            }
                        }
                    }
                    // channel tag
                    Text {
                        anchors.horizontalCenter: parent.horizontalCenter
                        text: parent.chanTag
                        color: "#9a9ca2"
                        font.pixelSize: 11; font.letterSpacing: 3
                        style: Text.Sunken; styleColor: "#000"
                    }
                }
            }
        }
    }
}
