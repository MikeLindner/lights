/* Studio Lights — web console logic (ES5; Arctic Fox on the iMac).
   Ports FixtureModel / SceneStore / the QML interactions onto the DOM.
   Talks MQTT over WebSocket via mqttws.js → serve.py proxy → mosquitto. */

(function () {
    "use strict";

    // ---------- helpers ----------
    function $(id) { return document.getElementById(id); }
    function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
    function el(tag, cls, parent) {
        var e = document.createElement(tag);
        if (cls) e.className = cls;
        if (parent) parent.appendChild(e);
        return e;
    }

    var logList = $("logList");
    function log(msg) {
        var d = el("div", null, logList);
        d.appendChild(document.createTextNode(msg));
        while (logList.childNodes.length > 600) logList.removeChild(logList.firstChild);
        logList.scrollTop = logList.scrollHeight;
    }

    // ---------- fixture model (port of fixturemodel.cpp) ----------
    var fixtures = [];   // {name,label,on,brightness(0-254),kelvin,hue,sat,lqi,available,colorMode,ui}
    var labels = {};
    try { labels = JSON.parse(localStorage.getItem("studiolights.labels") || "{}"); }
    catch (e) { labels = {}; }

    function indexOfFx(name) {
        for (var i = 0; i < fixtures.length; ++i)
            if (fixtures[i].name === name) return i;
        return -1;
    }

    function onDeviceList(json) {
        var arr;
        try { arr = JSON.parse(json); } catch (e) { return; }
        if (!arr || !arr.length) return;
        for (var i = 0; i < arr.length; ++i) {
            var d = arr[i];
            if (d.type !== "Router" && d.type !== "EndDevice") continue;
            var isLight = false;
            var ex = d.definition && d.definition.exposes;
            if (ex) for (var j = 0; j < ex.length; ++j)
                if (ex[j].type === "light") { isLight = true; break; }
            if (!isLight) continue;
            var name = d.friendly_name;
            if (!name || indexOfFx(name) >= 0) continue;
            var f = {
                name: name, label: labels[name] || "",
                on: false, brightness: 0, kelvin: 3500, hue: 30, sat: 20,
                lqi: 0, available: false, colorMode: ""
            };
            fixtures.push(f);
            buildTile(f);
            log("fixture + " + name);
        }
        layoutTiles();
    }

    function onDeviceState(name, json) {
        var r = indexOfFx(name);
        if (r < 0) return;
        var o;
        try { o = JSON.parse(json); } catch (e) { return; }
        var f = fixtures[r];
        if (o.state !== undefined)
            f.on = String(o.state).toUpperCase() === "ON";
        if (o.brightness !== undefined)
            f.brightness = o.brightness | 0;
        if (o.color_temp !== undefined) {
            var mired = o.color_temp | 0;
            if (mired > 0) f.kelvin = Math.round(1000000.0 / mired);
        }
        if (o.color) {
            if (o.color.hue !== undefined) f.hue = +o.color.hue;
            if (o.color.saturation !== undefined) f.sat = +o.color.saturation;
            if (o.color.h !== undefined) f.hue = +o.color.h;
            if (o.color.s !== undefined) f.sat = +o.color.s;
        }
        if (o.color_mode !== undefined) f.colorMode = o.color_mode;
        if (o.linkquality !== undefined) f.lqi = o.linkquality | 0;
        updateTile(f);
    }

    function onAvailability(name, online) {
        var r = indexOfFx(name);
        if (r < 0) return;
        fixtures[r].available = online;
        updateTile(fixtures[r]);
    }

    // ---------- publish helpers (payload strings mirror fixturemodel.cpp) ----------
    function setPower(name, on) {
        mqtt.publishSet(name, on ? '{"state":"ON","transition":0.5}'
                                 : '{"state":"OFF","transition":0.5}');
    }
    function setBrightnessPct(name, pct) {
        mqtt.publishSet(name, '{"brightness":' + Math.round(clamp(pct, 0, 100) * 2.54) +
                              ',"transition":0.25}');
    }
    function setKelvin(name, kelvin) {
        mqtt.publishSet(name, '{"color_temp":' + Math.round(1000000.0 / clamp(kelvin, 1800, 6536)) +
                              ',"transition":0.25}');
    }
    function setColorHS(name, h, s) {
        mqtt.publishSet(name, '{"color":{"h":' + Math.round(h) + ',"s":' + Math.round(s) +
                              '},"transition":0.25}');
    }
    function setSat(name, s) {
        mqtt.publishSet(name, '{"color":{"s":' + Math.round(s) + '},"transition":0.25}');
    }

    // ---------- fader widget (port of KelvinSlider.qml) ----------
    function makeFader(parent, mode, dots) {
        var from = mode === "kelvin" ? 1800 : 0;
        var to   = mode === "kelvin" ? 6500 : (mode === "hue" ? 360 : 100);
        var root = el("div", "fader", parent);
        var f = {
            mode: mode, from: from, to: to, value: from,
            pressed: false, followModel: true,
            onMoved: null, root: root
        };

        var tickEls = [], i, t;
        for (i = 0; i < 11; ++i) {
            t = el("div", "tick", root);
            t.style.width = (11 - i * 0.6) + "px";
            tickEls.push(t);
        }
        var dotEls = [];
        for (i = 0; i < dots.length; ++i) {
            var d = el("div", "refdot", root);
            d.style.background = dots[i].color;
            dotEls.push({ el: d, frac: dots[i].frac });
        }
        var groove = el("div", "groove", root);
        var cap = el("div", "cap", root);

        function frac() { return to > from ? (f.value - from) / (to - from) : 0; }
        function cy(fr) { return 11 + (root.offsetHeight - 22) * (1.0 - fr); }

        f.layout = function () {
            var h = root.offsetHeight;
            for (var k = 0; k < 11; ++k)
                tickEls[k].style.top = (11 + (h - 23) * (k / 10.0)) + "px";
            for (k = 0; k < dotEls.length; ++k)
                dotEls[k].el.style.top = (cy(dotEls[k].frac) - 4) + "px";
            cap.style.top = (cy(frac()) - 11) + "px";
            // refdots sit just right of the groove
            var gx = groove.offsetLeft + groove.offsetWidth + 9;
            for (k = 0; k < dotEls.length; ++k) dotEls[k].el.style.left = gx + "px";
        };

        function setFromY(py) {
            var h = root.offsetHeight;
            var fr = clamp(1.0 - (py - 11) / (h - 22), 0, 1);
            var v = from + fr * (to - from);
            if (v !== f.value) {
                f.value = v;
                f.layout();
                if (f.onMoved) f.onMoved(v, f.pressed);
            }
        }

        function yFromEvent(e) {
            var rect = root.getBoundingClientRect();
            var y = e.clientY !== undefined ? e.clientY
                  : (e.touches && e.touches.length ? e.touches[0].clientY
                  : (e.changedTouches && e.changedTouches.length ? e.changedTouches[0].clientY : 0));
            return y - (rect.top + (window.pageYOffset || 0));
        }

        function down(e) {
            f.pressed = true;
            setFromY(yFromEvent(e));
            if (e.preventDefault) e.preventDefault();
        }
        function move(e) { if (f.pressed) setFromY(yFromEvent(e)); }
        function up(e) {
            if (!f.pressed) return;
            f.pressed = false;
            if (e) setFromY(yFromEvent(e));          // final position
            if (f.onMoved) f.onMoved(f.value, false); // release always sends
        }

        if (root.addEventListener) {
            root.addEventListener("mousedown", down, false);
            root.addEventListener("touchstart", down, false);
            document.addEventListener("mousemove", move, false);
            document.addEventListener("mouseup", up, false);
            root.addEventListener("touchmove", move, false);
            root.addEventListener("touchend", up, false);
        } else { // ancient fallback
            root.attachEvent("onmousedown", down);
            document.attachEvent("onmousemove", move);
            document.attachEvent("onmouseup", up);
        }

        f.setModelValue = function (v) {
            if (!f.pressed && f.followModel) {
                f.value = v;
                f.layout();
            }
        };
        return f;
    }

    // ---------- fixture tile DOM ----------
    var tileRow = $("tileRow");
    var tempDots = [
        { frac: 0.191, color: "#ffb46b" },
        { frac: 0.468, color: "#cfe3c9" },
        { frac: 0.809, color: "#cfe0ff" }
    ];
    var hueDots = [
        { frac: 0.02,  color: "#ff2a1a" }, { frac: 0.083, color: "#ff8c1a" },
        { frac: 0.167, color: "#ffe01a" }, { frac: 0.333, color: "#35d435" },
        { frac: 0.667, color: "#2a6fff" }, { frac: 0.736, color: "#6a3bd4" },
        { frac: 0.833, color: "#b02ad4" }
    ];
    var CHANS = [
        { mode: "dimmer", tag: "DIM",   unit: "%" },
        { mode: "kelvin", tag: "TEMP",  unit: "K" },
        { mode: "hue",    tag: "COLOR", unit: "\u00B0" },
        { mode: "sat",    tag: "SAT",   unit: "%" }
    ];

    function buildTile(f) {
        var tile = el("div", "tile", tileRow);
        el("div", "tile-hairline", tile);
        el("div", "tile-face", tile);
        el("div", "tile-veil", tile);
        var inner = el("div", "tile-inner", tile);

        var np = el("div", "nameplate", inner);
        var npText = el("span", "np-text", np);
        npText.appendChild(document.createTextNode(""));
        var npDot = el("div", "np-dot", np);

        var power = el("div", "chrome amp power-btn", inner);
        power.appendChild(document.createTextNode("OFF"));
        power.onclick = function () { setPower(f.name, !f.on); };

        var bank = el("div", "fader-bank", inner);
        var ui = { npText: npText, npDot: npDot, power: power, faders: [], vals: [] };

        for (var c = 0; c < 4; ++c) (function (c) {
            var ch = CHANS[c];
            var col = el("div", "fader-col", bank);
            var val = el("div", "fader-val", col);
            val.appendChild(document.createTextNode("0"));
            var dots = ch.mode === "kelvin" ? tempDots : ch.mode === "hue" ? hueDots : [];
            var lastSend = 0;
            var fd = makeFader(col, ch.mode, dots);
            fd.onMoved = function (v, pressed) {
                val.firstChild.nodeValue = Math.round(v) + ch.unit;
                var t = Date.now();
                if (!pressed || t - lastSend > 120) {
                    lastSend = t;
                    var n = Math.round(v);
                    if (ch.mode === "dimmer")      setBrightnessPct(f.name, n);
                    else if (ch.mode === "kelvin") setKelvin(f.name, n);
                    else if (ch.mode === "hue")    setColorHS(f.name, n, f.sat);
                    else                           setSat(f.name, n);
                }
            };
            var tag = el("div", "fader-tag", col);
            tag.appendChild(document.createTextNode(ch.tag));
            ui.faders.push(fd);
            ui.vals.push({ el: val, unit: ch.unit });
        })(c);

        f.ui = ui;
        updateTile(f);
    }

    function updateTile(f) {
        var ui = f.ui;
        if (!ui) return;
        ui.npText.firstChild.nodeValue = (f.label || f.name).toUpperCase();
        ui.npDot.className = "np-dot " +
            (!f.available ? "dead" : f.lqi > 100 ? "good" : f.lqi > 0 ? "mid" : "");
        ui.power.firstChild.nodeValue = f.on ? "ON" : "OFF";
        ui.power.className = "chrome amp power-btn" + (f.on ? " lit" : "");

        var vals = [
            Math.round(f.brightness / 2.54), f.kelvin,
            Math.round(f.hue), Math.round(f.sat)
        ];
        for (var c = 0; c < 4; ++c) {
            var ch = CHANS[c];
            var fd = ui.faders[c];
            // followModel: kelvin only in color_temp mode; hue/sat only when not
            fd.followModel = ch.mode === "kelvin" ? f.colorMode === "color_temp"
                           : (ch.mode === "hue" || ch.mode === "sat")
                             ? f.colorMode !== "color_temp" : true;
            fd.setModelValue(vals[c]);
            ui.vals[c].el.firstChild.nodeValue = vals[c] + ch.unit;
        }
    }

    // pinline frame hugging the tile cluster (port of the 3-rect stack)
    function layoutTiles() {
        var a = $("tileFrameA"), b = $("tileFrameB"), c = $("tileFrameC");
        var tiles = tileRow.childNodes;
        var show = tiles.length > 0;
        a.style.display = b.style.display = c.style.display = show ? "block" : "none";
        if (show) {
            var first = tiles[0], last = tiles[tiles.length - 1];
            var w = (last.offsetLeft - first.offsetLeft) + last.offsetWidth;
            var h = last.offsetHeight;
            // frames sit inside stripBox coords: tiles are at tileRow offset 20
            var bx = first.offsetLeft + tileRow.offsetLeft - 6,
                by = first.offsetTop + tileRow.offsetTop - 6,
                bw = w + 12, bh = h + 12;
            a.style.left = bx + "px"; a.style.top = by + "px";
            a.style.width = bw + "px"; a.style.height = bh + "px";
            b.style.left = (bx + 2) + "px"; b.style.top = (by + 2) + "px";
            b.style.width = (bw - 4) + "px"; b.style.height = (bh - 4) + "px";
            c.style.left = (bx + 4) + "px"; c.style.top = (by + 4) + "px";
            c.style.width = (bw - 8) + "px"; c.style.height = (bh - 8) + "px";
        }
        $("emptyState").style.display = fixtures.length === 0 ? "block" : "none";
        $("lamp-bulbs").className = "lamp" + (fixtures.length > 0 ? " lit" : "");
        for (var i = 0; i < fixtures.length; ++i) {
            var fs = fixtures[i].ui ? fixtures[i].ui.faders : [];
            for (var k = 0; k < fs.length; ++k) fs[k].layout();
        }
    }

    window.onresize = layoutTiles;

    // ---------- scene store (localStorage port of scenestore.cpp) ----------
    var SCENES_KEY = "studiolights.scenes";
    var scenes = {}, locked = {};
    function loadScenes() {
        try {
            var root = JSON.parse(localStorage.getItem(SCENES_KEY) || "{}");
            var s = root.scenes || root;   // legacy: root was the scene map
            for (var k in s) if (s.hasOwnProperty(k)) scenes[k] = s[k];
            var lk = root.locked || [];
            for (var i = 0; i < lk.length; ++i) locked[lk[i]] = true;
        } catch (e) {}
    }
    function persistScenes() {
        var lk = [];
        for (var k in locked) if (locked[k]) lk.push(k);
        try {
            localStorage.setItem(SCENES_KEY,
                JSON.stringify({ scenes: scenes, locked: lk }));
        } catch (e) { log("scene save failed: " + e); }
    }
    function sceneNames() {
        var out = [];
        for (var k in scenes) if (scenes.hasOwnProperty(k)) out.push(k);
        out.sort();
        return out;
    }
    function saveScene(name) {
        name = (name || "").replace(/^\s+|\s+$/g, "");
        if (!name) return;
        var scene = {};
        for (var i = 0; i < fixtures.length; ++i) {
            var f = fixtures[i];
            scene[f.name] = {
                state: f.on ? "ON" : "OFF",
                brightness: f.brightness,
                color_temp: f.kelvin > 0 ? Math.round(1000000.0 / f.kelvin) : 370,
                hue: f.hue, sat: f.sat
            };
        }
        scenes[name] = scene;
        persistScenes();
        renderScenes();
        log("scene saved: " + name);
    }
    function recallScene(name) {
        var scene = scenes[name];
        if (!scene) return;
        for (var dev in scene) {
            if (!scene.hasOwnProperty(dev)) continue;
            var s = scene[dev];
            var payload = {
                state: s.state || "ON",
                brightness: s.brightness,
                color_temp: s.color_temp || 370,
                color: { h: s.hue, s: s.sat }
            };
            mqtt.publishSet(dev, JSON.stringify(payload));
        }
        log("scene recalled: " + name);
    }
    function removeScene(name) {
        delete scenes[name];
        delete locked[name];
        persistScenes();
        renderScenes();
        log("scene deleted: " + name);
    }

    var sceneButtons = $("sceneButtons");
    var menuScene = "";
    function renderScenes() {
        while (sceneButtons.firstChild) sceneButtons.removeChild(sceneButtons.firstChild);
        var names = sceneNames();
        for (var i = 0; i < names.length; ++i) (function (n) {
            var b = el("div", "chrome amp scene-btn" + (locked[n] ? " locked" : ""),
                       sceneButtons);
            b.appendChild(document.createTextNode(n.toUpperCase()));
            var badge = el("div", "lock-badge", b);
            el("div", "shackle", badge);
            el("div", "body", badge);
            b.onclick = function () { recallScene(n); };
            b.oncontextmenu = function (e) {
                menuScene = n;
                showSceneMenu(e);
                return false;
            };
        })(names[i]);
    }

    // ---------- header: lamps + link button ----------
    var mqtt = null;
    function setLamps() {
        var conn = mqtt && mqtt.connected;
        var br = mqtt && mqtt.bridgeOnline;
        $("lamp-link").className = "lamp" + (conn ? " lit" : "");
        $("lamp-bridge").className = "lamp" + (br ? " lit" : "");
        $("linkBtn").className = "chrome round" +
            (conn && br ? " allok" : "");
        $("linkDot").style.background = conn ? "#3ddc78" : "#8a2820";
        $("linkLabel").firstChild.nodeValue = conn ? "LINK" : "LINK";
        layoutTiles();   // refreshes BULBS lamp + empty state
    }

    $("linkBtn").onclick = function () {
        if (!mqtt) return;
        if (mqtt.connected) { mqtt.disconnect(); }
        else { mqtt.enabled = true; mqtt.retries = 0; mqtt.connect(); }
    };

    // ---------- empty state text ----------
    function refreshEmpty() {
        $("emptyText").firstChild.nodeValue =
            (mqtt && mqtt.connected) ? "Waiting for devices…"
                                     : "Backend offline — press LINK";
    }

    // ---------- log drawer ----------
    $("logTab").onclick = function () {
        $("logDrawer").className = $("logDrawer").className === "open" ? "" : "open";
    };

    // ---------- save scene dialog ----------
    var shade = $("modalShade");
    function openDialog(id) { shade.style.display = "block"; $(id).style.display = "block"; }
    function closeDialogs() {
        shade.style.display = "none";
        $("saveDialog").style.display = "none";
        $("confirmDialog").style.display = "none";
    }
    $("saveBtn").onclick = function () { $("sceneName").value = ""; openDialog("saveDialog"); };
    $("saveOk").onclick = function () {
        saveScene($("sceneName").value); closeDialogs();
    };
    $("saveCancel").onclick = closeDialogs;
    shade.onclick = closeDialogs;

    // ---------- scene context menu + confirm ----------
    var menu = $("sceneMenu");
    function showSceneMenu(e) {
        $("menuLock").firstChild.nodeValue = locked[menuScene] ? "UNLOCK" : "LOCK";
        menu.style.display = "block";
        var x = e.clientX || (e.pageX - (window.pageXOffset || 0));
        var y = e.clientY || (e.pageY - (window.pageYOffset || 0));
        menu.style.left = x + "px";
        menu.style.top = y + "px";
    }
    function hideMenu() { menu.style.display = "none"; }
    document.onclick = function (e) {
        if (!e) e = window.event;
        if (menu.style.display === "block") hideMenu();
    };
    $("menuLock").onclick = function () {
        locked[menuScene] = !locked[menuScene];
        if (!locked[menuScene]) delete locked[menuScene];
        persistScenes(); renderScenes(); hideMenu();
    };
    $("menuDelete").onclick = function () {
        hideMenu();
        if (locked[menuScene]) {
            $("confirmMsg").firstChild.nodeValue =
                "Scene '" + menuScene.toUpperCase() + "' is locked. Delete it anyway?";
            openDialog("confirmDialog");
        } else removeScene(menuScene);
    };
    $("confirmDelete").onclick = function () { removeScene(menuScene); closeDialogs(); };
    $("confirmKeep").onclick = closeDialogs;
    $("confirmMsg").appendChild(document.createTextNode(""));

    // ---------- boot ----------
    var wsUrl = "ws://" + location.hostname + ":9001";
    mqtt = new MqttWS(wsUrl);
    mqtt.onLog = log;
    mqtt.onConnectedChanged = function () { setLamps(); refreshEmpty(); };
    mqtt.onBridgeOnlineChanged = function () { setLamps(); };
    mqtt.onDeviceList = onDeviceList;
    mqtt.onDeviceState = onDeviceState;
    mqtt.onAvailability = onAvailability;

    loadScenes();
    renderScenes();
    layoutTiles();
    refreshEmpty();
    log("console up — " + wsUrl);
})();
