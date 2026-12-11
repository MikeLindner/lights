# Studio Lights

A Hasselblad V-series themed lighting console — Qt6/QML on Windows (MSVC 2022),
plus a self-contained **web console** (`web/`) that brings the same UI to the
studio iMac (Mountain Lion, via Arctic Fox) — see "iMac / web console" below.
Controls IKEA KAJPLATS (and other) Zigbee bulbs through Zigbee2MQTT via a
Sonoff ZBDongle-E. Leather + satin-chrome UI, per-fixture DIM / TEMP / COLOR /
SAT faders, scenes, and bridge lifecycle management.

## Architecture

```
QML UI (qml/) ──► FixtureModel ──► MqttController (hand-rolled MQTT, src/)
                                        │
                                   Mosquitto :1883
                                        │
                                   Zigbee2MQTT ──► Sonoff ZBDongle-E (COM9)
                                        │
                                   KAJPLATS bulbs, Bilresa button
```

- `src/mqttcontroller.*` — minimal MQTT 3.1.1 client over QTcpSocket (no QtMqtt dependency)
- `src/bridgemanager.*` — spawns/stops zigbee2mqtt under a Windows Job Object so the tree dies with the app
- `src/donglemonitor.*` — WM_DEVICECHANGE watch for the dongle on COM9
- `src/fixturemodel.*` — fixture list built from `zigbee2mqtt/bridge/devices`; per-name `label` override via QSettings
- `src/scenestore.*` — named scenes (QSettings), lockable

## iMac / web console

The 2011 studio iMac is frozen on Mountain Lion for Leaf Capture, so the
console was ported to a static web page that any old browser can run:

- `web/mqttws.js` — the same hand-rolled MQTT 3.1.1 client, over WebSocket
- `web/app.js` — fixture model, faders, scenes (localStorage), all ES5
- `imac/serve.py` — zero-dep shim: serves `web/` on :8090 and proxies
  `ws://…:9001` → `tcp://<broker>:1883`. Runs on stock Python 2.7 (10.8)
  or any Python 3.
- `imac/Studio Lights.command` — double-click launcher
- `imac/Studio Lights.app` — optional PyObjC WebKit wrapper
- `imac/broker.txt` — `host:port` of the machine running mosquitto

Because Node.js can't run on 10.8, zigbee2mqtt + mosquitto run in a headless
Debian VM on the iMac (VirtualBox 5.0.40 — the last build for 10.8 hosts),
with the dongle passed through on USB. Full setup: `docs/imac-vm.md`.

Test rigs: `tests/fakebridge.py` (fake z2m/mosquitto), `tests/wstest.py`
(end-to-end WS→MQTT wire test), `tests/jstest.js` (JXA codec test).

## Z2M bridge configuration

Runtime config lives in `C:\Users\mikel\zigbee2mqtt\data\configuration.yaml`
(NOT in this repo — it's machine state). Current contents, network key
redacted — copy the real value from the live file when migrating:

```yaml
version: 5
homeassistant:
  enabled: false
mqtt:
  server: mqtt://localhost:1883
serial:
  port: COM9            # Windows. Linux: /dev/ttyUSB0, macOS: /dev/tty.usbserial-*
  adapter: ezsp         # Sonoff ZBDongle-E = Silicon Labs EmberZNet
frontend:
  enabled: true
  port: 8080
advanced:
  network_key: <see live configuration.yaml>   # 16-byte key — required to keep
  pan_id: 5711                                 # the network without re-pairing
  ext_pan_id: <see live configuration.yaml>
devices:
  '0x00f401ccffbf71db': { friendly_name: box_one }
  '0x00f401ccffbfa2ff': { friendly_name: box_two }
  '0x00f401ccff89291b': { friendly_name: flood_one }
  '0x0068709eff5d82c6': { friendly_name: flood_two }
  '0x6cd8fb00000adf3b': { friendly_name: bilresa }
groups:
  '21658': { friendly_name: bilresa_lights }
```

### Migrating the network to another host (e.g. the iMac port)

To keep bulbs paired, carry over: `configuration.yaml` (network_key, pan_id,
ext_pan_id) and `coordinator_backup.json` (restore via Z2M to flash the dongle,
or pair fresh). `database.db` holds the rest of device state. Z2M is plain
Node.js — runs on Linux/macOS; only the `serial.port` changes.

To rename devices later: publish `{"from":"old","to":"new"}` to
`zigbee2mqtt/bridge/request/device/rename`. The app picks names up from
`zigbee2mqtt/bridge/devices`.

## Build & run (Windows)

```powershell
cmake -B build -G "Visual Studio 17 2022" -DCMAKE_PREFIX_PATH=C:/Qt/6.9.3/msvc2022_64
cmake --build build --config Release
windeployqt --qmldir qml deploy/ && cp build/Release/lights.exe deploy/
```

Prereqs: MSVC Build Tools 2022, Qt 6.9.3 msvc2022_64 (`C:\Qt`),
Mosquitto (`C:\Program Files\mosquitto`), Zigbee2MQTT (`C:\Users\mikel\zigbee2mqtt`).

Diagnostics: Qt warnings append to `%TEMP%\lights-diag.txt`.
`tools/shot.ps1` is a DPI-aware window screenshot harness (it must set
PER_MONITOR_AWARE_V2 — otherwise it captures a cropped rect on 125% displays).
