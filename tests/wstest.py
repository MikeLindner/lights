#!/usr/bin/env python3
"""End-to-end test: MQTT 3.1.1 over the serve.py WebSocket proxy.

Does what app.js+mqttws.js will do: WS handshake -> CONNECT -> CONNACK ->
SUBSCRIBE -> receives retained publishes -> PUBLISH a /set -> reads the echo.
A single WS frame may carry several MQTT packets (TCP coalescing).
"""

import base64
import os
import socket
import struct
import sys
import time


def ws_connect(port=9001):
    s = socket.create_connection(("localhost", port), 5)
    key = base64.b64encode(os.urandom(16)).decode()
    req = ("GET / HTTP/1.1\r\nHost: localhost:%d\r\n"
           "Upgrade: websocket\r\nConnection: Upgrade\r\n"
           "Sec-WebSocket-Key: %s\r\nSec-WebSocket-Version: 13\r\n\r\n"
           % (port, key))
    s.sendall(req.encode())
    resp = b""
    while b"\r\n\r\n" not in resp:
        resp += s.recv(2048)
    assert b"101" in resp.split(b"\r\n")[0], resp
    return s


def ws_send(s, payload):
    mask = os.urandom(4)
    ln = len(payload)
    hdr = bytearray([0x82])  # FIN + binary
    if ln < 126:
        hdr.append(0x80 | ln)
    else:
        hdr += bytes([0x80 | 126]) + struct.pack(">H", ln)
    masked = bytes(b ^ mask[i % 4] for i, b in enumerate(payload))
    s.sendall(bytes(hdr) + mask + masked)


def ws_recv(s):
    hdr = s.recv(2)
    b0, b1 = hdr[0], hdr[1]
    ln = b1 & 0x7F
    if ln == 126:
        ln = struct.unpack(">H", s.recv(2))[0]
    elif ln == 127:
        ln = struct.unpack(">Q", s.recv(8))[0]
    data = b""
    while len(data) < ln:
        data += s.recv(ln - len(data))
    return b0 & 0x0F, data


def put_str(s):
    b = s.encode()
    return struct.pack(">H", len(b)) + b


def mqtt_packets(buf):
    """Yield (type, body) for each MQTT packet in a blob — one WS frame may
    carry several packets when the broker's writes coalesce."""
    i = 0
    while i < len(buf):
        hdr = buf[i]; i += 1
        rl = 0; mult = 1
        while True:
            b = buf[i]; i += 1
            rl += (b & 0x7F) * mult; mult *= 128
            if not (b & 0x80):
                break
        yield hdr >> 4, buf[i:i + rl]
        i += rl


def topic_of(body):
    tlen = (body[0] << 8) | body[1]
    return body[2:2 + tlen].decode(), body[2 + tlen:].decode()


def main():
    s = ws_connect()
    print("handshake ok")

    # CONNECT + SUBSCRIBE up front, then read whatever comes back
    body = put_str("MQTT") + b"\x04\x02\x00\x3c" + put_str("wstest-1")
    ws_send(s, bytes([0x10, len(body)]) + body)
    body = b"\x00\x01" + put_str("zigbee2mqtt/#") + b"\x00"
    ws_send(s, bytes([0x82, len(body)]) + body)

    got_connack = got_suback = False
    got_topics = {}
    deadline = time.time() + 4
    s.settimeout(2)
    while time.time() < deadline:
        try:
            op, data = ws_recv(s)
        except socket.timeout:
            break
        assert op == 2, "expected binary ws frame, got op %d" % op
        for ptype, body in mqtt_packets(data):
            if ptype == 2:
                got_connack = body[1] == 0
            elif ptype == 9:
                got_suback = True
            elif ptype == 3:
                t, p = topic_of(body)
                got_topics[t] = p
    assert got_connack, "no CONNACK"
    print("connack ok")
    assert got_suback, "no SUBACK"
    print("suback ok")
    print("retained topics:", sorted(got_topics))
    assert "zigbee2mqtt/bridge/devices" in got_topics
    assert "zigbee2mqtt/box_one" in got_topics

    # PUBLISH a /set and read the echo
    body = put_str("zigbee2mqtt/box_one/set") + b'{"state":"OFF","transition":0.5}'
    ws_send(s, bytes([0x30, len(body)]) + body)
    deadline = time.time() + 4
    while time.time() < deadline:
        op, data = ws_recv(s)
        for ptype, pbody in mqtt_packets(data):
            if ptype != 3:
                continue
            topic, payload = topic_of(pbody)
            if topic == "zigbee2mqtt/box_one":
                print("echo:", payload)
                assert '"OFF"' in payload
                print("ALL OK")
                return
    raise AssertionError("no echo from broker")


if __name__ == "__main__":
    main()
