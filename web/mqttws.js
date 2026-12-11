// Minimal MQTT 3.1.1 client over a WebSocket->TCP bridge.
// Direct port of src/mqttcontroller.cpp: CONNECT/SUBSCRIBE/PUBLISH/PING at
// QoS0, plus the z2m topic dispatch. ES5 only (Arctic Fox / Chrome 49 era).

var MqttWS = (function () {
    "use strict";

    // --- UTF-8 helpers (no TextEncoder/TextDecoder on old engines) ---
    function utf8encode(s) {
        var out = [], i, c;
        for (i = 0; i < s.length; ++i) {
            c = s.charCodeAt(i);
            if (c < 0x80) {
                out.push(c);
            } else if (c < 0x800) {
                out.push(0xC0 | (c >> 6), 0x80 | (c & 0x3F));
            } else if (c >= 0xD800 && c <= 0xDBFF && i + 1 < s.length) {
                // surrogate pair
                var c2 = s.charCodeAt(++i);
                var cp = 0x10000 + ((c - 0xD800) << 10) + (c2 - 0xDC00);
                out.push(0xF0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3F),
                         0x80 | ((cp >> 6) & 0x3F), 0x80 | (cp & 0x3F));
            } else {
                out.push(0xE0 | (c >> 12), 0x80 | ((c >> 6) & 0x3F),
                         0x80 | (c & 0x3F));
            }
        }
        return out;
    }

    function utf8decode(bytes) {
        var s = "", i = 0, c, c2, c3, c4;
        while (i < bytes.length) {
            c = bytes[i++];
            if (c < 0x80) {
                s += String.fromCharCode(c);
            } else if (c < 0xE0) {
                c2 = bytes[i++];
                s += String.fromCharCode(((c & 0x1F) << 6) | (c2 & 0x3F));
            } else if (c < 0xF0) {
                c2 = bytes[i++]; c3 = bytes[i++];
                s += String.fromCharCode(((c & 0x0F) << 12) |
                                         ((c2 & 0x3F) << 6) | (c3 & 0x3F));
            } else {
                c2 = bytes[i++]; c3 = bytes[i++]; c4 = bytes[i++];
                var cp = ((c & 0x07) << 18) | ((c2 & 0x3F) << 12) |
                         ((c3 & 0x3F) << 6) | (c4 & 0x3F);
                cp -= 0x10000;
                s += String.fromCharCode(0xD800 + (cp >> 10),
                                         0xDC00 + (cp & 0x3FF));
            }
        }
        return s;
    }

    // --- packet encoding helpers (mirrors the C++ versions) ---
    function putVarlen(out, len) {
        do {
            var b = len % 128;
            len = Math.floor(len / 128);
            if (len > 0) b |= 0x80;
            out.push(b);
        } while (len > 0);
    }

    function putStr(out, s) {
        var bytes = typeof s === "string" ? utf8encode(s) : s;
        out.push((bytes.length >> 8) & 0xFF, bytes.length & 0xFF);
        for (var i = 0; i < bytes.length; ++i) out.push(bytes[i]);
    }

    function MqttWS(url) {
        this.url = url;
        this.ws = null;
        this.buf = [];              // pending incoming bytes
        this.pid = 1;
        this.connected = false;
        this.bridgeOnline = false;
        this.retries = 0;
        this.pingTimer = null;
        this.retryTimer = null;
        this.enabled = true;

        // callbacks — assign after construction
        this.onConnectedChanged = null;   // function(bool)
        this.onBridgeOnlineChanged = null; // function(bool)
        this.onDeviceList = null;          // function(jsonString)
        this.onDeviceState = null;         // function(name, jsonString)
        this.onAvailability = null;        // function(name, bool)
        this.onLog = null;                 // function(text)

        this.connect();
    }

    MqttWS.prototype.log = function (msg) {
        if (this.onLog) this.onLog(msg);
    };

    MqttWS.prototype.setConnected = function (c) {
        if (c === this.connected) return;
        this.connected = c;
        if (!c && this.bridgeOnline) {
            this.bridgeOnline = false;
            if (this.onBridgeOnlineChanged) this.onBridgeOnlineChanged(false);
        }
        if (this.onConnectedChanged) this.onConnectedChanged(c);
    };

    MqttWS.prototype.scheduleRetry = function () {
        var self = this;
        if (!this.enabled || this.retryTimer) return;
        var delay = Math.min(2000 << this.retries, 10000);
        this.retries = Math.min(this.retries + 1, 4);
        this.retryTimer = setTimeout(function () {
            self.retryTimer = null;
            self.connect();
        }, delay);
    };

    MqttWS.prototype.connect = function () {
        var self = this;
        if (!this.enabled) return;
        if (this.ws && (this.ws.readyState === 0 || this.ws.readyState === 1))
            return;
        this.buf = [];
        this.log("connecting " + this.url);
        try {
            this.ws = new WebSocket(this.url);
        } catch (e) {
            this.log("websocket error: " + e);
            this.scheduleRetry();
            return;
        }
        this.ws.binaryType = "arraybuffer";
        this.ws.onopen = function () { self.sendConnect(); };
        this.ws.onmessage = function (ev) {
            var bytes = new Uint8Array(ev.data);
            for (var i = 0; i < bytes.length; ++i) self.buf.push(bytes[i]);
            self.pump();
        };
        this.ws.onclose = function () {
            self.setConnected(false);
            self.stopPing();
            self.scheduleRetry();
        };
        this.ws.onerror = function () {
            // onclose follows onerror — retry handled there
        };
    };

    MqttWS.prototype.disconnect = function () {
        this.enabled = false;
        if (this.retryTimer) { clearTimeout(this.retryTimer); this.retryTimer = null; }
        this.stopPing();
        if (this.ws) { try { this.ws.close(); } catch (e) {} }
        this.setConnected(false);
    };

    MqttWS.prototype.stopPing = function () {
        if (this.pingTimer) { clearInterval(this.pingTimer); this.pingTimer = null; }
    };

    MqttWS.prototype.sendBytes = function (arr) {
        if (!this.ws || this.ws.readyState !== 1) return;
        this.ws.send(new Uint8Array(arr));
    };

    MqttWS.prototype.sendConnect = function () {
        var body = [];
        putStr(body, "MQTT");           // protocol name
        body.push(0x04);                // level 3.1.1
        body.push(0x02);                // clean session
        body.push(0x00, 0x3C);          // keepalive 60s
        putStr(body, "studiolights-web-" +
               String(Math.floor(Math.random() * 0x7fffffff)));

        var pkt = [0x10];
        putVarlen(pkt, body.length);
        pkt = pkt.concat(body);
        this.sendBytes(pkt);
    };

    MqttWS.prototype.sendSubscribe = function (pid, topic) {
        var body = [];
        body.push((pid >> 8) & 0xFF, pid & 0xFF);
        putStr(body, topic);
        body.push(0x00);                // QoS0
        var pkt = [0x82];
        putVarlen(pkt, body.length);
        this.sendBytes(pkt.concat(body));
    };

    MqttWS.prototype.sendPublish = function (topic, payload) {
        var body = [];
        putStr(body, topic);
        var pb = utf8encode(payload);
        for (var i = 0; i < pb.length; ++i) body.push(pb[i]);
        var pkt = [0x30];
        putVarlen(pkt, body.length);
        this.sendBytes(pkt.concat(body));
    };

    MqttWS.prototype.publishSet = function (device, json) {
        if (!this.connected) return;
        this.sendPublish("zigbee2mqtt/" + device + "/set", json);
    };

    // feed decoded packets out of this.buf — mirrors onReadyRead
    MqttWS.prototype.pump = function () {
        while (this.buf.length >= 2) {
            var rl = 0, mult = 1, i = 1;
            while (true) {
                if (i >= this.buf.length) return;       // incomplete header
                var b = this.buf[i];
                rl += (b & 0x7F) * mult;
                mult *= 128; ++i;
                if (!(b & 0x80)) break;
                if (i > 4) { this.buf = []; return; }   // malformed
            }
            if (this.buf.length < i + rl) return;        // incomplete body
            var hdr = this.buf[0];
            var body = this.buf.slice(i, i + rl);
            this.buf = this.buf.slice(i + rl);
            this.handlePacket(hdr, body);
        }
    };

    MqttWS.prototype.handlePacket = function (hdr, body) {
        var self = this;
        var type = hdr >> 4;
        if (type === 2) {                       // CONNACK
            if (body.length >= 2 && body[1] === 0) {
                this.retries = 0;
                this.sendSubscribe(this.pid++, "zigbee2mqtt/+");
                this.sendSubscribe(this.pid++, "zigbee2mqtt/+/availability");
                this.sendSubscribe(this.pid++, "zigbee2mqtt/bridge/state");
                this.sendSubscribe(this.pid++, "zigbee2mqtt/bridge/devices");
                this.setConnected(true);
                this.log("connected");
                this.stopPing();
                this.pingTimer = setInterval(function () {
                    if (self.connected) self.sendBytes([0xC0, 0x00]);
                }, 30000);
            } else {
                this.log("connack refused rc=" + (body[1] || "?"));
            }
        } else if (type === 3) {                // PUBLISH
            if (body.length < 2) return;
            var tlen = (body[0] << 8) | body[1];
            if (body.length < 2 + tlen) return;
            var topic = utf8decode(body.slice(2, 2 + tlen));
            // QoS0 only: no packet id to skip
            this.dispatch(topic, body.slice(2 + tlen));
        }
    };

    MqttWS.prototype.dispatch = function (topic, payload) {
        var prefix = "zigbee2mqtt/";
        if (topic.indexOf(prefix) !== 0) return;
        var rest = topic.substring(prefix.length);
        var text = utf8decode(payload);

        if (rest === "bridge/state") {
            var online = false;
            try {
                online = JSON.parse(text).state === "online";
            } catch (e) { /* payload can be plain "online"/"offline" on old z2m */
                online = text === "online" || text === '"online"';
            }
            if (online !== this.bridgeOnline) {
                this.bridgeOnline = online;
                if (this.onBridgeOnlineChanged) this.onBridgeOnlineChanged(online);
                this.log("bridge " + (online ? "online" : "offline"));
            }
            return;
        }
        if (rest === "bridge/devices") {
            if (this.onDeviceList) this.onDeviceList(text);
            return;
        }
        if (rest.indexOf("bridge/") === 0) return;
        if (rest.slice(-13) === "/availability") {
            var name = rest.substring(0, rest.length - 13);
            var on = false;
            try { on = JSON.parse(text).state === "online"; }
            catch (e) { on = text === "online"; }
            if (this.onAvailability) this.onAvailability(name, on);
            return;
        }
        if (rest.indexOf("/") !== -1) return;   // /set, /get, etc.
        if (this.onDeviceState) this.onDeviceState(rest, text);
    };

    return MqttWS;
})();
