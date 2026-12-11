# Studio Lights on the 2011 iMac (Mountain Lion 10.8)

The iMac stays on 10.8 for Leaf Capture, so the modern bits run inside a small
headless Linux VM *on the iMac itself*. The Sonoff ZBDongle-E stays plugged
into the iMac — VirtualBox hands the USB device straight to the guest.

```
Arctic Fox (10.8) ──► http://localhost:8090 ──► serve.py (py2.7, native 10.8)
                      ws://localhost:9001 ──────┤  WS → TCP proxy
                                                ▼
                              Linux guest :1883 (mosquitto)
                                                ▲
                              zigbee2mqtt ──► /dev/ttyUSB0
                                                ▲
                              Sonoff-E dongle via USB passthrough
```

## 1. Install VirtualBox on the iMac

**VirtualBox 5.0.40** is the last release that runs on a 10.8 host:

- `https://www.virtualbox.org/wiki/Download_Old_Builds_5_0`
  → `VirtualBox-5.0.40-115130-OSX.dmg`
- Matching extension pack: `Oracle_VM_VirtualBox_Extension_Pack-5.0.40.vbox-extpack`
  (only needed if USB 2.0/3.0 passthrough misbehaves; the dongle is full-speed
  and usually works without it)

> Do **not** install the Silicon Labs VCP driver on the iMac — the guest needs
> to claim the raw USB device. If it's already installed, the VM capture still
> works in most cases, but unplug/replug the dongle after starting the VM.

## 2. Create the VM

- Type: Linux / Debian (64-bit)
- RAM: 1536 MB (2048 if the iMac has ≥8 GB)
- Disk: 12 GB VDI
- Network: **Bridged** (guest gets its own LAN IP — note it for `broker.txt`)
- USB filter: add one for the dongle — **VID 0x10C4, PID 0xEA60**
  (Settings → Ports → USB → +). Tick it, leave fields otherwise blank.

Install **Debian 12** netinst, no desktop, ssh server optional. Give the guest
a static/DHCP-reserved LAN IP if the router allows it.

## 3. Inside the guest — bridge stack

```sh
sudo apt update
sudo apt install -y mosquitto git curl

# mosquitto: accept LAN connections (serve.py on the iMac proxies to it)
sudo tee /etc/mosquitto/conf.d/studiolights.conf <<'EOF'
listener 1883
allow_anonymous true
EOF
sudo systemctl restart mosquitto

# Node.js 20 (z2m 2.x needs ≥18; Debian 12's nodejs is 18, or use NodeSource)
sudo apt install -y nodejs npm
sudo npm install -g pnpm

# zigbee2mqtt
sudo git clone --depth 1 https://github.com/Koenkk/zigbee2mqtt.git /opt/zigbee2mqtt
cd /opt/zigbee2mqtt && sudo pnpm install --frozen-lockfile
```

`/opt/zigbee2mqtt/data/configuration.yaml`:

```yaml
version: 4
homeassistant:
  enabled: false
mqtt:
  server: mqtt://localhost:1883
serial:
  port: /dev/ttyUSB0      # the dongle via passthrough
  adapter: ember          # z2m 2.x: EZSP-based Sonoff-E uses "ember"
frontend:
  enabled: false
advanced:
  network_key: <from live Windows configuration.yaml>
  pan_id: 5711
  ext_pan_id: <from live Windows configuration.yaml>
```

Copy `network_key`, `pan_id`, `ext_pan_id` (and optionally restore
`coordinator_backup.json` via `zigbee2mqtt/bridge/request/options`) from the
Windows box to keep the existing network — otherwise just re-pair the bulbs.

systemd unit `/etc/systemd/system/zigbee2mqtt.service`:

```ini
[Unit]
Description=zigbee2mqtt
After=network.target mosquitto.service

[Service]
Type=simple
ExecStart=/usr/bin/npm start
WorkingDirectory=/opt/zigbee2mqtt
Restart=always
User=root

[Install]
WantedBy=multi-user.target
```

```sh
sudo systemctl enable --now zigbee2mqtt
```

## 4. The console on the 10.8 side

Getting this repo onto the iMac: **don't use git on 10.8** — its OpenSSL only
does TLS 1.0 and GitHub refuses the handshake. Either download
`https://github.com/mikelindner/lights/archive/refs/heads/main.zip` in Arctic
Fox, or copy the folder over from another machine (USB stick / AFP).

Then:

```sh
cd lights/imac
echo "192.168.x.y:1883" > broker.txt   # the VM's LAN address
```

Double-click **`Studio Lights.command`** — starts `serve.py` (system Python
2.7, nothing to install) and opens `http://localhost:8090`. In Arctic Fox the
console connects through the WS proxy to the guest's mosquitto.

`Studio Lights.app` is an optional PyObjC wrapper (system WebKit window +
auto-starts the shim); if it misbehaves on 10.8 the `.command` + browser is
the reliable path.

## 5. Autostart (optional)

- Guest: `sudo systemctl enable zigbee2mqtt mosquitto` — already done above.
- iMac: a launchd agent can boot the VM headless at login:

```xml
<!-- ~/Library/LaunchAgents/au.mikes.lightsvm.plist -->
<plist version="1.0"><dict>
  <key>Label</key><string>au.mikes.lightsvm</string>
  <key>ProgramArguments</key>
  <array><string>/usr/bin/VBoxHeadless</string>
         <string>--startvm</string><string>z2m</string></array>
  <key>RunAtLoad</key><true/>
</dict></plist>
```

(`VBoxHeadless` lives in `/Applications/VirtualBox.app/Contents/MacOS/` on
VBox 5 — point the plist at the real path, e.g.
`/Applications/VirtualBox.app/Contents/MacOS/VBoxHeadless`.)

## Layout in this repo

```
web/     static console — index.html, console.css, app.js, mqttws.js
imac/    serve.py (shim), Studio Lights.command, Studio Lights.app, broker.txt
tests/   fakebridge.py (test broker), wstest.py (wire test), jstest.js (codec test)
```
