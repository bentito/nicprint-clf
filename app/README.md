# NICPrint Mobile (Android PWA & LAN Server)

An installable, offline-capable mobile web app (PWA) and lightweight Python server for **NICPrint** (`nicprint-clf`), enabling on-device Wi-Fi NIC chipset/manufacturer classification, interactive NRAR curve inspection, 802.11 STF preamble visualization, and remote SDR probe control from an Android phone.

## Features

- **Identify & NRAR Lab:** Pure client-side JavaScript inference (`app/public/inference.js`) implementing exact `StandardScaler`, `LogisticRegression`, LIBSVM OvO + Platt/Wu-Lin-Weng `SVC`, and `RandomForest` across **Base (1m LOS)**, **2-Stage Soft-Vote**, and **Channel-Augmented (LOPO P1–P5)** pipelines. Supports real unseen/testbed/channel captures, `.json`/`.csv` upload offline, `.pkl`/`.pcap` inspection via the Python server, and a touch-drawable curve simulator.
- **Active Probe Controller:** Simulated AntSDR E200 sweep playback (`Fast Stealth` $p=250, s=10$ and `Paper Default` $p=1000, s=5$) plus remote probe host API support (`POST /api/probe`) for an external OpenWiFi / AntSDR rig.
- **PHY Lab:** Interactive IEEE 802.11 20 MHz Short Training Field corruption visualizer ($n \in [0, 160]$), live Schmidl–Cox autocorrelation $M[i]$ plot, vendor/stack sync survival markers, and `.json`/`.cf32` I/Q preamble export.
- **25-NIC Atlas & Benchmarks:** Filterable catalog of all 25 evaluated NICs, $n_{\min}$ bar chart, multi-device NRAR curve comparison, and NDSS benchmark tables/floorplan.

## Setup & Running

1. **Install Python dependencies** (from the repo root):
   ```bash
   python3 -m venv .venv
   source .venv/bin/activate
   pip install -r requirements.txt
   ```

2. **Download the pre-computed NRAR dataset** (`nicprint-proc-data.tar.gz`) into `data/nicprint-proc-data` (or point `DATA_DIR_TOP` at an existing extracted folder):
   ```bash
   mkdir -p data/nicprint-proc-data
   cd data/nicprint-proc-data
   curl -fL -O https://huggingface.co/datasets/carguelloM/nicprint-data/resolve/main/nicprint-proc-data.tar.gz
   tar -xzf nicprint-proc-data.tar.gz
   cd ../..
   ```

3. **Generate the client-side model & dataset bundle** (`app/public/data/nicprint_bundle.json`):
   ```bash
   python3 app/export_web_bundle.py
   ```

4. **Start the PWA & Python API server**:
   ```bash
   python3 app/server.py --port 8765
   ```
   Open the printed LAN URL (e.g., `http://<your-ip>:8765`) in **Chrome on Android**, or connect over USB with `adb reverse tcp:8765 tcp:8765` and open `http://localhost:8765` to install as a standalone offline Android app.

## Building the Standalone Android APK

To build a fully self-contained, offline-capable `.apk` (bundling all 51 models and datasets inside `assets/public/`) using Android SDK Build-Tools:

```bash
./app/build_apk.sh
adb install -r app/NICPrint-Mobile.apk
```

