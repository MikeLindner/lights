// JXA (JavaScriptCore) test of mqttws.js packet codec — no browser needed.
// Run: osascript -l JavaScript tools/jstest.js   (from repo root)

var sent = [];
function WebSocket(url) { this.url = url; this.readyState = 1; sent = []; }
WebSocket.prototype.send = function (d) { sent.push(Array.prototype.slice.call(d)); };
WebSocket.prototype.close = function () { this.readyState = 3; };

var setTimeout_ = (typeof setTimeout !== "undefined") ? setTimeout : null;
// jsc has no timers — stub them
var setTimeout = function () { return 0; };
var clearTimeout = function () {};
var setInterval = function () { return 0; };
var clearInterval = function () {};

function fail(msg) { throw "FAIL: " + msg; }
function assertEq(a, b, msg) { if (a !== b) fail(msg + " — got " + JSON.stringify(a)); }

// --- load mqttws.js ---
var fs = $.NSFileManager.defaultManager;
var path = $.NSProcessInfo.processInfo.environment.objectForKey("PWD").js + "/web/mqttws.js";
eval(ObjC.unwrap($.NSString.stringWithContentsOfFileEncodingError(path, 4, null)));

var m = new MqttWS("ws://localhost:9001");

// CONNECT packet
m.sendConnect();
var p = sent[sent.length - 1];
assertEq(p[0], 0x10, "CONNECT type");
assertEq(p[2], 0, "proto len hi"); assertEq(p[3], 4, "proto len lo");
assertEq(String.fromCharCode(p[4], p[5], p[6], p[7]), "MQTT", "proto name");
assertEq(p[8], 4, "level"); assertEq(p[9], 2, "flags");
assertEq(p[10], 0); assertEq(p[11], 60, "keepalive");
// remaining length must equal actual body length
assertEq(p[1], p.length - 2, "CONNECT remaining length");

// SUBSCRIBE packet
m.sendSubscribe(7, "zigbee2mqtt/+");
p = sent[sent.length - 1];
assertEq(p[0], 0x82, "SUBSCRIBE type");
assertEq(p[2], 0); assertEq(p[3], 7, "packet id");
var tlen = (p[4] << 8) | p[5];
assertEq(tlen, 13, "topic len");
assertEq(p[6 + tlen], 0, "qos");
assertEq(p[1], p.length - 2, "SUBSCRIBE remaining length");

// PUBLISH packet via publishSet
m.connected = true;
m.publishSet("box_one", '{"state":"ON"}');
p = sent[sent.length - 1];
assertEq(p[0], 0x30, "PUBLISH type");
tlen = (p[2] << 8) | p[3];
assertEq(tlen, "zigbee2mqtt/box_one/set".length, "publish topic len");

// inbound: feed a PUBLISH for zigbee2mqtt/box_one into the buffer
var got = null;
m.onDeviceState = function (n, j) { got = { n: n, j: j }; };
var payload = '{"state":"ON","brightness":200}';
var t = "zigbee2mqtt/box_one";
var body = [0, t.length].concat(
    t.split("").map(function (c) { return c.charCodeAt(0); }),
    payload.split("").map(function (c) { return c.charCodeAt(0); }));
m.buf = [0x30, body.length].concat(body);
m.pump();
assertEq(got && got.n, "box_one", "dispatch name");
assertEq(got && got.j, payload, "dispatch payload");

// bridge/state dispatch
var br = null;
m.onBridgeOnlineChanged = function (b) { br = b; };
payload = '{"state":"online"}';
t = "zigbee2mqtt/bridge/state";
body = [0, t.length].concat(
    t.split("").map(function (c) { return c.charCodeAt(0); }),
    payload.split("").map(function (c) { return c.charCodeAt(0); }));
m.buf = [0x30, body.length].concat(body);
m.pump();
assertEq(br, true, "bridge online");

// non-ASCII utf8 roundtrip through publish (degree sign, CJK)
m.publishSet("x", '{"t":"25\u00B0C \u706F"}');
p = sent[sent.length - 1];
var rl = 0, mult = 1, i = 1;
while (true) { var b = p[i]; rl += (b & 0x7F) * mult; mult *= 128; ++i; if (!(b & 0x80)) break; }
assertEq(rl, p.length - i, "utf8 publish remaining length");

"ALL JS OK";
