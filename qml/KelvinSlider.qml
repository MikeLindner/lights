import QtQuick

// Vertical console fader — plain recessed groove, engraved ticks, silver cap.
// Drag is driven by a DragHandler (raw pointer events, not synthesized mouse)
// with zero threshold and take-over grab permissions: touch or mouse, it owns
// the pointer the instant you touch the strip.
// modelValue is the "outside world" value; it is adopted only when the fader
// isn't being touched AND followModel is true.
Item {
    id: root
    property real from: mode === "kelvin" ? 1800 : 0
    property real to:   mode === "kelvin" ? 6500 : (mode === "hue" ? 360 : 100)
    property string mode: "dimmer"     // used only for range presets
    property real modelValue: from
    property real value: from
    property var dots: []          // [{frac: 0..1 (0=bottom), color: "#.."}]
    property bool followModel: true
    property bool enabled: true
    property alias pressed: drag.active
    signal moved(real v)

    onModelValueChanged: if (!drag.active && followModel) value = modelValue

    implicitWidth: 64
    implicitHeight: 220

    function frac() { return to > from ? (value - from) / (to - from) : 0 }
    // handle-center travel: 11px from the top edge to 11px from the bottom
    function cy(f) { return 11 + (root.height - 22) * (1.0 - f) }
    function setFromY(py) {
        const f = Math.max(0, Math.min(1, 1.0 - (py - 11) / (root.height - 22)))
        const v = root.from + f * (root.to - root.from)
        if (v !== root.value) { root.value = v; root.moved(v) }
    }

    // engraved tick marks — short at the bottom, long at the top
    Repeater {
        model: 11
        Rectangle {
            x: 4; height: 1
            width: 11 - index * 0.6           // index 0 = top → longest
            y: 11 + (root.height - 23) * (index / 10.0)
            color: "#43454a"
        }
    }

    // reference dots beside the track (e.g. spectral hues, CCT landmarks)
    Repeater {
        model: root.dots
        Rectangle {
            width: 8; height: 8; radius: 4
            color: modelData.color
            border.width: 1; border.color: "#1c1c1c"
            x: groove.x + groove.width + 9
            y: cy(modelData.frac) - 4
        }
    }

    // plain recessed groove
    Rectangle {
        id: groove
        anchors.horizontalCenter: parent.horizontalCenter
        y: 11; height: root.height - 22
        width: 12; radius: 6
        color: "#0a0a0a"
        border.width: 1; border.color: "#26282c"
        Rectangle {
            anchors.fill: parent; anchors.margins: 1; radius: 5
            color: "transparent"
            border.width: 1; border.color: "#1c1d20"
        }
    }

    // fader cap — silver console cap with black index line
    Rectangle {
        id: cap
        width: 46; height: 22; radius: 4
        x: groove.x + groove.width / 2 - width / 2
        y: cy(root.frac()) - height / 2
        gradient: Gradient {
            GradientStop { position: 0.0; color: "#e6e7ea" }
            GradientStop { position: 0.5; color: "#b9bbc0" }
            GradientStop { position: 1.0; color: "#6e7076" }
        }
        border.width: 1; border.color: "#181818"
        Rectangle {
            anchors.horizontalCenter: parent.horizontalCenter
            anchors.verticalCenter: parent.verticalCenter
            width: parent.width - 6; height: 2
            color: "#1c1c1c"
        }
    }

    // The actual grabber — raw pointer events, takes over from anything,
    // activates immediately (no drag threshold), maps absolute finger/mouse
    // position to value so both tap-positioning and cap-dragging work.
    DragHandler {
        id: drag
        target: null
        enabled: root.enabled
        dragThreshold: 0
        acceptedDevices: PointerDevice.AllDevices
        acceptedButtons: Qt.LeftButton
        grabPermissions: PointerHandler.CanTakeOverFromAnything
        onActiveChanged: if (active) apply()
        onCentroidChanged: if (active) apply()
        function apply() {
            const p = root.mapFromItem(null, centroid.scenePosition)
            root.setFromY(p.y)
        }
    }
}
