#!/usr/bin/env python3
"""Fake mosquitto + zigbee2mqtt for testing the web console.

Minimal MQTT 3.1.1 broker on :1883 — handles CONNECT/SUBSCRIBE/PUBLISH/PING at
QoS0 (mirroring the real app's wire usage), replays a canned bridge/devices +
state set like z2m's retained messages, and echoes <dev>/set writes back as
device state publishes (so the console feels live).

    python3 tools/fakebridge.py [port]
"""

import json
import socket
import struct
import sys
import threading

DEVICES = [
    {"friendly_name": "coordinator", "type": "Coordinator",
     "ieee_address": "0x0000000000000000"},
    {"friendly_name": "box_one", "type": "Router",
     "ieee_address": "0x00f401ccffbf71db",
     "definition": {"exposes": [{"type": "light", "features": []}]}},
    {"friendly_name": "box_two", "type": "Router",
     "ieee_address": "0x00f401ccffbfa2ff",
     "definition": {"exposes": [{"type": "light", "features": []}]}},
    {"friendly_name": "flood_one", "type": "Router",
     "ieee_address": "0x00f401ccff89291b",
     "definition": {"exposes": [{"type": "light", "features": []}]}},
    {"friendly_name": "bilresa", "type": "EndDevice",
     "ieee_address": "0x6cd8fb00000adf3b",
     "definition": {"exposes": [{"type": "action"}]}},
]

STATE = {
    "box_one":   {"state": "ON",  "brightness": 180, "color_temp": 370,
                  "color_mode": "color_temp", "linkquality": 142},
    "box_two":   {"state": "OFF", "brightness": 80,  "color_temp": 300,
                  "color_mode": "color_temp", "linkquality": 98},
    "flood_one": {"state": "ON",  "brightness": 254, "color_temp": 250,
                  "color": {"hue": 30, "saturation": 20},
                  "color_mode": "xy", "linkquality": 210},
}


def recv_exact(conn, n):
    buf = b""
    while len(buf) < n:
        chunk = conn.recv(n - len(buf))
        if not chunk:
            raise IOError("eof")
        buf += chunk
    return buf


def read_packet(conn):
    hdr = recv_exact(conn, 1)[0]
    rl = 0
    mult = 1
    while True:
        b = recv_exact(conn, 1)[0]
        rl += (b & 0x7F) * mult
        mult *= 128
        if not (b & 0x80):
            break
    return hdr, recv_exact(conn, rl) if rl else b""


def put_varlen(n):
    out = bytearray()
    while True:
        b = n % 128
        n //= 128
        if n:
            b |= 0x80
        out.append(b)
        if not n:
            return bytes(out)


def put_str(s):
    b = s.encode("utf-8") if isinstance(s, str) else s
    return struct.pack(">H", len(b)) + b


def publish(topic, payload):
    body = put_str(topic) + (payload.encode("utf-8") if isinstance(payload, str)
                             else payload)
    return b"\x30" + put_varlen(len(body)) + body


def handle(conn):
    subs = []
    try:
        while True:
            hdr, body = read_packet(conn)
            ptype = hdr >> 4
            if ptype == 1:                      # CONNECT
                conn.sendall(b"\x20\x02\x00\x00")
                # replay retained-ish state like z2m does on subscribe
                for t, p in [
                    ("zigbee2mqtt/bridge/state",
                     json.dumps({"state": "online"})),
                    ("zigbee2mqtt/bridge/devices", json.dumps(DEVICES)),
                ]:
                    conn.sendall(publish(t, p))
                for name, st in STATE.items():
                    conn.sendall(publish("zigbee2mqtt/" + name, json.dumps(st)))
                    conn.sendall(publish(
                        "zigbee2mqtt/" + name + "/availability",
                        json.dumps({"state": "online"})))
            elif ptype == 8:                    # SUBSCRIBE
                pid = body[:2]
                conn.sendall(b"\x90\x03" + pid + b"\x00")
            elif ptype == 3:                    # PUBLISH
                tlen = struct.unpack(">H", body[:2])[0]
                topic = body[2:2 + tlen].decode("utf-8")
                payload = body[2 + tlen:].decode("utf-8", "replace")
                if topic.endswith("/set") and topic.startswith("zigbee2mqtt/"):
                    dev = topic[len("zigbee2mqtt/"):-len("/set")]
                    try:
                        req = json.loads(payload)
                    except ValueError:
                        continue
                    st = STATE.setdefault(dev, {})
                    st.update({k: v for k, v in req.items() if k != "transition"})
                    if "color" in req and isinstance(req["color"], dict):
                        c = st.setdefault("color", {})
                        if "h" in req["color"]:
                            c["hue"] = req["color"]["h"]
                        if "s" in req["color"]:
                            c["saturation"] = req["color"]["s"]
                        st["color_mode"] = "xy"
                    if "color_temp" in req:
                        st["color_mode"] = "color_temp"
                    conn.sendall(publish("zigbee2mqtt/" + dev, json.dumps(st)))
            elif ptype == 12:                   # PINGREQ
                conn.sendall(b"\xD0\x00")
            elif ptype == 14:                   # DISCONNECT
                break
    except (IOError, OSError):
        pass
    finally:
        conn.close()


def main():
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 1883
    srv = socket.socket()
    srv.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    srv.bind(("0.0.0.0", port))
    srv.listen(8)
    print("[fakebridge] listening on :%d" % port)
    while True:
        conn, _ = srv.accept()
        t = threading.Thread(target=handle, args=(conn,))
        t.daemon = True
        t.start()


if __name__ == "__main__":
    main()
