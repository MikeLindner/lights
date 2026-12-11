#!/usr/bin/env python
"""Studio Lights — iMac shim.

Serves the web console (../web) over HTTP and proxies WebSocket<->TCP so the
page can reach the MQTT broker. No dependencies beyond the stdlib; runs on the
system Python 2.7 shipped with Mountain Lion or on any Python 3.

    python serve.py [broker]           # broker = host[:port], default localhost:1883
    python serve.py --http 8090 --ws 9001
    echo "192.168.1.40:1883" > broker.txt   # alternative to the arg

Typical: run inside the bridge VM (broker=localhost), or directly on the iMac
with broker.txt pointing at the VM's address.
"""

from __future__ import print_function
import argparse
import base64
import hashlib
import os
import socket
import struct
import sys
import threading

try:                                        # Python 3.7+
    from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
except ImportError:
    try:                                    # Python 3.6 and older 3.x
        from http.server import SimpleHTTPRequestHandler
        from socketserver import ThreadingTCPServer
    except ImportError:                     # Python 2.7 (Mountain Lion)
        from SocketServer import ThreadingTCPServer
        from SimpleHTTPServer import SimpleHTTPRequestHandler

    class ThreadingHTTPServer(ThreadingTCPServer):
        daemon_threads = True
        allow_reuse_address = True

WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"
HERE = os.path.dirname(os.path.abspath(__file__))
WEB_DIR = os.path.normpath(os.path.join(HERE, "..", "web"))

OP_CONT, OP_TEXT, OP_BIN, OP_CLOSE, OP_PING, OP_PONG = 0, 1, 2, 8, 9, 10


def log(msg):
    print("[serve] %s" % msg)
    sys.stdout.flush()


def recv_exact(sock, n):
    buf = b""
    while len(buf) < n:
        chunk = sock.recv(n - len(buf))
        if not chunk:
            raise IOError("eof")
        buf += chunk
    return buf


def read_ws_message(conn):
    """Read one complete (possibly fragmented) WS message.

    Returns (opcode, payload-bytes) or None on close/error."""
    payload = b""
    opcode = None
    while True:
        hdr = recv_exact(conn, 2)
        b = bytearray(hdr)
        fin = b[0] & 0x80
        op = b[0] & 0x0F
        masked = b[1] & 0x80
        ln = b[1] & 0x7F
        if ln == 126:
            ln = struct.unpack(">H", recv_exact(conn, 2))[0]
        elif ln == 127:
            ln = struct.unpack(">Q", recv_exact(conn, 8))[0]
        mask = recv_exact(conn, 4) if masked else None
        data = recv_exact(conn, ln) if ln else b""
        if mask:
            d = bytearray(data)
            m = bytearray(mask)
            for i in range(len(d)):
                d[i] ^= m[i & 3]
            data = bytes(d)
        if op == OP_CLOSE:
            return None
        if op == OP_PING:
            ws_send(conn, OP_PONG, data)
            continue
        if op == OP_PONG:
            continue
        if opcode is None:
            opcode = op
        payload += data
        if fin:
            return (opcode, payload)


def ws_send(conn, opcode, payload):
    ln = len(payload)
    hdr = bytearray([0x80 | opcode])
    if ln < 126:
        hdr.append(ln)
    elif ln < 65536:
        hdr.append(126)
        hdr += struct.pack(">H", ln)
    else:
        hdr.append(127)
        hdr += struct.pack(">Q", ln)
    conn.sendall(bytes(hdr) + payload)


def read_http_headers(conn):
    buf = b""
    while b"\r\n\r\n" not in buf:
        chunk = conn.recv(2048)
        if not chunk:
            raise IOError("eof during handshake")
        buf += chunk
        if len(buf) > 16384:
            raise IOError("oversized handshake")
    return buf.decode("latin-1")


def ws_handshake(conn):
    req = read_http_headers(conn)
    key = None
    for line in req.split("\r\n")[1:]:
        if line.lower().startswith("sec-websocket-key:"):
            key = line.split(":", 1)[1].strip()
    if not key:
        raise IOError("not a websocket request")
    accept = base64.b64encode(
        hashlib.sha1((key + WS_GUID).encode("ascii")).digest()).decode("ascii")
    conn.sendall(("HTTP/1.1 101 Switching Protocols\r\n"
                  "Upgrade: websocket\r\n"
                  "Connection: Upgrade\r\n"
                  "Sec-WebSocket-Accept: %s\r\n\r\n" % accept).encode("ascii"))


def proxy_conn(ws_conn, broker_host, broker_port):
    """One WS client <-> one TCP connection to the MQTT broker."""
    try:
        ws_handshake(ws_conn)
    except Exception as e:
        log("handshake failed: %s" % e)
        ws_conn.close()
        return
    try:
        tcp = socket.create_connection((broker_host, broker_port), 10)
    except Exception as e:
        log("broker %s:%d unreachable: %s" % (broker_host, broker_port, e))
        try:
            ws_send(ws_conn, OP_CLOSE, b"")
        except Exception:
            pass
        ws_conn.close()
        return
    tcp.settimeout(None)
    log("ws client linked to %s:%d" % (broker_host, broker_port))

    def ws_to_tcp():
        try:
            while True:
                msg = read_ws_message(ws_conn)
                if msg is None:
                    break
                tcp.sendall(msg[1])
        except Exception:
            pass
        finally:
            try:
                tcp.shutdown(socket.SHUT_RDWR)
            except Exception:
                pass

    def tcp_to_ws():
        try:
            while True:
                data = tcp.recv(65536)
                if not data:
                    break
                ws_send(ws_conn, OP_BIN, data)
        except Exception:
            pass
        finally:
            try:
                ws_send(ws_conn, OP_CLOSE, b"")
            except Exception:
                pass

    t1 = threading.Thread(target=ws_to_tcp)
    t2 = threading.Thread(target=tcp_to_ws)
    t1.daemon = t2.daemon = True
    t1.start()
    t2.start()
    t1.join()
    t2.join()
    try:
        tcp.close()
    except Exception:
        pass
    try:
        ws_conn.close()
    except Exception:
        pass
    log("ws client unlinked")


def ws_listener(port, broker_host, broker_port):
    srv = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    srv.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    srv.bind(("0.0.0.0", port))
    srv.listen(16)
    log("ws proxy listening on :%d -> mqtt %s:%d" % (port, broker_host, broker_port))
    while True:
        conn, _ = srv.accept()
        t = threading.Thread(target=proxy_conn,
                             args=(conn, broker_host, broker_port))
        t.daemon = True
        t.start()


def read_broker_file():
    try:
        with open(os.path.join(HERE, "broker.txt")) as f:
            return f.read().strip() or None
    except IOError:
        return None


def main():
    ap = argparse.ArgumentParser(description="Studio Lights iMac shim")
    ap.add_argument("broker", nargs="?", default=None,
                    help="mqtt broker host[:port] (default: broker.txt or localhost:1883)")
    ap.add_argument("--http", type=int, default=8090, help="web console port")
    ap.add_argument("--ws", type=int, default=9001, help="websocket proxy port")
    ap.add_argument("--dir", default=WEB_DIR, help="directory to serve")
    args = ap.parse_args()

    broker = args.broker or read_broker_file() or "localhost:1883"
    if ":" in broker:
        broker_host, _, p = broker.partition(":")
        broker_port = int(p)
    else:
        broker_host, broker_port = broker, 1883

    t = threading.Thread(target=ws_listener,
                         args=(args.ws, broker_host, broker_port))
    t.daemon = True
    t.start()

    os.chdir(args.dir)
    http = ThreadingHTTPServer(("0.0.0.0", args.http), SimpleHTTPRequestHandler)
    log("serving %s on http://0.0.0.0:%d" % (args.dir, args.http))
    try:
        http.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
