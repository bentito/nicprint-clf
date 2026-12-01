#!/usr/bin/env python3
"""Lightweight LAN + local API server for NICPrint Mobile PWA.

Serves the installable offline PWA from ./public with automatic gzip compression
and provides Python scikit-learn / Scapy API endpoints for full-model inference
and .pkl / .pcap capture parsing.
"""

import argparse
import gzip
import io
import json
import mimetypes
import os
import pickle
import socket
import sys
import tempfile
from email.parser import BytesParser
from email.policy import default as email_default_policy
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

import numpy as np

APP_DIR = Path(__file__).resolve().parent
PUBLIC_DIR = APP_DIR / "public"
BUNDLE_PATH = PUBLIC_DIR / "data" / "nicprint_bundle.json"
REPO_DIR = APP_DIR.parent
MODELS_DIR = REPO_DIR / "models"

sys.path.insert(0, str(APP_DIR))
import lan_tools
sys.path.insert(0, str(REPO_DIR / "src"))
import ana_funcs as af
from data_processing import correct_vector
from model_perf import load_model

CLF_TAGS = {
    "rf": "randomforest",
    "svm": "svm",
    "lr": "logisticregression",
}

MODEL_CACHE = {}


def get_model(rel_path: str):
    if rel_path not in MODEL_CACHE:
        model, label_map = load_model(str(MODELS_DIR / rel_path))
        MODEL_CACHE[rel_path] = (model, label_map)
    return MODEL_CACHE[rel_path]


def predict_with_model(rel_path: str, vec32: np.ndarray):
    model, label_map = get_model(rel_path)
    clf = model.named_steps["clf"] if hasattr(model, "named_steps") else model
    probs = model.predict_proba(vec32[None, :])[0]
    pred_idx = model.predict(vec32[None, :])[0]
    labels = [label_map[int(c)] for c in clf.classes_]
    ranked = sorted(
        [{"label": lbl, "prob": float(p)} for lbl, p in zip(labels, probs)],
        key=lambda item: item["prob"],
        reverse=True,
    )
    return {
        "label": label_map[int(pred_idx)],
        "probMap": {lbl: float(p) for lbl, p in zip(labels, probs)},
        "ranked": ranked,
    }


def classify_python(vec_list, mode="base", chn_pos="pos1"):
    vec = np.asarray(vec_list, dtype=np.float64)
    if vec.shape != (32,):
        raise ValueError(f"Expected 32 features, got {vec.shape}")

    if mode == "two_stage":
        mfr = {k: predict_with_model(f"base/{tag}_manufacturer_model.pkl", vec) for k, tag in CLF_TAGS.items()}
        mfr_labels = list(mfr["svm"]["probMap"].keys())
        mfr_avg = {lbl: sum(mfr[k]["probMap"][lbl] for k in CLF_TAGS) / 3.0 for lbl in mfr_labels}
        routed_mfr = max(mfr_avg, key=mfr_avg.get)
        mfr_tag = routed_mfr.lower()
        chip = {k: predict_with_model(f"vote_spc/{tag}_{mfr_tag}_device_model.pkl", vec) for k, tag in CLF_TAGS.items()}
        return {"ok": True, "mode": mode, "routedMfr": routed_mfr, "mfr": mfr, "chip": chip}

    prefix = f"chn_aug/{{tag}}_lopo_position_{chn_pos.replace('pos', '')}" if mode == "chn_aug" else "base/{tag}"
    suffix_mfr = "_manufacturer.pkl" if mode == "chn_aug" else "_manufacturer_model.pkl"
    suffix_chip = "_chip.pkl" if mode == "chn_aug" else "_chip_model.pkl"

    mfr = {k: predict_with_model(prefix.format(tag=tag) + suffix_mfr, vec) for k, tag in CLF_TAGS.items()}
    chip = {k: predict_with_model(prefix.format(tag=tag) + suffix_chip, vec) for k, tag in CLF_TAGS.items()}
    return {"ok": True, "mode": mode, "mfr": mfr, "chip": chip}


def parse_multipart_file(content_type: str, body: bytes):
    raw_msg = (
        f"Content-Type: {content_type}\r\nMIME-Version: 1.0\r\n\r\n".encode("latin-1") + body
    )
    msg = BytesParser(policy=email_default_policy).parsebytes(raw_msg)
    if not msg.is_multipart():
        raise ValueError("Expected multipart/form-data")
    for part in msg.iter_parts():
        filename = part.get_filename()
        if filename:
            return filename, part.get_payload(decode=True)
    raise ValueError("No file field found in upload")


def handle_uploaded_capture(filename: str, payload: bytes):
    ext = Path(filename).suffix.lower()
    if ext == ".pkl":
        obj = pickle.loads(payload)
        if not hasattr(obj, "dec_acks") or not hasattr(obj, "dec_acks_helper"):
            raise ValueError("Pickle file is not a NICPrint MY_CAP capture object")
        vec = correct_vector(obj, mcs_index=0)
        return {
            "ok": True,
            "filename": filename,
            "name": getattr(obj, "name", filename),
            "manufacturer": getattr(obj, "manufacturer", None),
            "vector": [round(float(x), 4) for x in vec],
        }
    if ext in (".pcap", ".pcapng"):
        from scapy.all import rdpcap

        with tempfile.NamedTemporaryFile(suffix=ext) as tmp:
            tmp.write(payload)
            tmp.flush()
            pkts = rdpcap(tmp.name)
            valid_fcs = af.calc_correct_pkts(pkts)
        raise ValueError(
            f"Single PCAP inspected ({len(pkts)} packets, {valid_fcs} valid-FCS ACKs). "
            "A full NRAR profile requires 32 STF steps (n=5..160) exported via utils/proc_acks.py as a .pkl, .json, or .csv."
        )
    if ext == ".json":
        data = json.loads(payload.decode("utf-8"))
        arr = data if isinstance(data, list) else data.get("nrar") or data.get("vector") or data.get("profile")
        if not isinstance(arr, list) or len(arr) not in (32, 33):
            raise ValueError("JSON must contain 32 NRAR values")
        vec = arr[1:] if len(arr) == 33 else arr
        return {"ok": True, "filename": filename, "vector": [float(x) for x in vec]}
    if ext in (".csv", ".txt"):
        nums = [float(tok) for tok in payload.decode("utf-8").replace(",", " ").split() if tok]
        if len(nums) == 33:
            nums = nums[1:]
        if len(nums) != 32:
            raise ValueError(f"Expected 32 numeric values, got {len(nums)}")
        return {"ok": True, "filename": filename, "vector": nums}
    raise ValueError(f"Unsupported extension '{ext}'. Use .pkl, .json, .csv, or .pcap.")


def get_lan_ips():
    ips = []
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("8.8.8.8", 80))
        ip = s.getsockname()[0]
        s.close()
        if ip and not ip.startswith("127."):
            ips.append(ip)
    except OSError:
        pass
    return ips


class NICPrintHandler(BaseHTTPRequestHandler):
    server_version = "NICPrintPWA/1.0"

    def log_message(self, fmt, *args):
        sys.stderr.write(f"[NICPrint] {self.address_string()} - {fmt % args}\n")

    def send_json(self, obj, status=HTTPStatus.OK):
        raw = json.dumps(obj, separators=(",", ":")).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Cache-Control", "no-store")
        if "gzip" in self.headers.get("Accept-Encoding", "") and len(raw) > 1024:
            raw = gzip.compress(raw, compresslevel=6)
            self.send_header("Content-Encoding", "gzip")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def do_OPTIONS(self):
        self.send_response(HTTPStatus.NO_CONTENT)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.end_headers()

    def do_GET(self):
        parsed = urlparse(self.path)
        if parsed.path == "/api/status":
            ips = get_lan_ips()
            port = self.server.server_address[1]
            self.send_json({
                "ok": True,
                "status": "ready",
                "hardware": "Python scikit-learn backend (51 .pkl models)",
                "lanIps": ips,
                "lanUrls": [f"http://{ip}:{port}" for ip in ips],
            })
            return

        if parsed.path == "/api/lan-scan":
            try:
                qs = parse_qs(parsed.query)
                sweep = qs.get("sweep", ["0"])[0] in ("1", "true", "yes")
                scan_res = lan_tools.scan_lan(sweep=sweep)
                testbed_map = {}
                if BUNDLE_PATH.is_file():
                    with open(BUNDLE_PATH, "r") as bf:
                        tb = json.load(bf)["datasets"]["testbed"]
                    testbed_map = {t["id"]: t for t in tb}
                    for t in tb:
                        testbed_map[t["chip"]] = t
                for dev in scan_res.get("devices", []):
                    chip = dev.get("suggestedChip")
                    if chip and chip in testbed_map:
                        vec = testbed_map[chip]["meanProfile"]
                        dev["nrar"] = vec
                        dev["classification"] = classify_python(vec, mode="two_stage")
                self.send_json(scan_res)
            except Exception as exc:
                self.send_json({"ok": False, "error": str(exc)}, status=HTTPStatus.INTERNAL_SERVER_ERROR)
            return

        if parsed.path == "/api/qr.svg":
            try:
                qs = parse_qs(parsed.query)
                ips = get_lan_ips()
                port = self.server.server_address[1]
                default_url = f"http://{ips[0]}:{port}" if ips else f"http://127.0.0.1:{port}"
                target_url = qs.get("url", [default_url])[0]
                svg = lan_tools.make_qr_svg(target_url).encode("utf-8")
                self.send_response(HTTPStatus.OK)
                self.send_header("Content-Type", "image/svg+xml; charset=utf-8")
                self.send_header("Cache-Control", "no-store")
                self.send_header("Content-Length", str(len(svg)))
                self.end_headers()
                self.wfile.write(svg)
            except Exception as exc:
                self.send_json({"ok": False, "error": str(exc)}, status=HTTPStatus.BAD_REQUEST)
            return

        if parsed.path == "/NICPrint-Mobile.apk":
            apk_path = APP_DIR / "NICPrint-Mobile.apk"
            if not apk_path.is_file():
                self.send_json({"ok": False, "error": "APK not built yet"}, status=HTTPStatus.NOT_FOUND)
                return
            raw = apk_path.read_bytes()
            self.send_response(HTTPStatus.OK)
            self.send_header("Content-Type", "application/vnd.android.package-archive")
            self.send_header("Content-Disposition", 'attachment; filename="NICPrint-Mobile.apk"')
            self.send_header("Content-Length", str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)
            return

        rel = "index.html" if parsed.path == "/" else parsed.path.lstrip("/")
        file_path = (PUBLIC_DIR / rel).resolve()
        if not str(file_path).startswith(str(PUBLIC_DIR.resolve())) or not file_path.is_file():
            self.send_json({"ok": False, "error": "Not found"}, status=HTTPStatus.NOT_FOUND)
            return

        mime, _ = mimetypes.guess_type(str(file_path))
        if file_path.suffix == ".json":
            mime = "application/json"
        elif file_path.suffix == ".js":
            mime = "application/javascript"
        elif file_path.suffix == ".svg":
            mime = "image/svg+xml"

        raw = file_path.read_bytes()
        use_gzip = (
            "gzip" in self.headers.get("Accept-Encoding", "")
            and file_path.suffix in {".html", ".css", ".js", ".json", ".svg"}
            and len(raw) > 1024
        )
        if use_gzip:
            raw = gzip.compress(raw, compresslevel=6)

        self.send_response(HTTPStatus.OK)
        self.send_header("Content-Type", mime or "application/octet-stream")
        if use_gzip:
            self.send_header("Content-Encoding", "gzip")
        self.send_header("Content-Length", str(len(raw)))
        if file_path.name == "sw.js":
            self.send_header("Service-Worker-Allowed", "/")
            self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        self.wfile.write(raw)

    def do_POST(self):
        parsed = urlparse(self.path)
        length = int(self.headers.get("Content-Length", "0"))
        body = self.rfile.read(length)

        if parsed.path == "/api/classify":
            try:
                req = json.loads(body.decode("utf-8"))
                res = classify_python(
                    req["vector"],
                    mode=req.get("mode", "base"),
                    chn_pos=req.get("chnPos", "pos1"),
                )
                self.send_json(res)
            except Exception as exc:
                self.send_json({"ok": False, "error": str(exc)}, status=HTTPStatus.BAD_REQUEST)
            return

        if parsed.path == "/api/upload-capture":
            try:
                ctype = self.headers.get("Content-Type", "")
                filename, payload = parse_multipart_file(ctype, body)
                res = handle_uploaded_capture(filename, payload)
                self.send_json(res)
            except Exception as exc:
                self.send_json({"ok": False, "error": str(exc)}, status=HTTPStatus.BAD_REQUEST)
            return

        if parsed.path == "/api/lan-probe":
            try:
                req = json.loads(body.decode("utf-8"))
                ip = req["ip"]
                mac = req.get("mac", "")
                fallback_chip = req.get("fallbackChip")
                probe_res = lan_tools.probe_lan_target(ip, mac, BUNDLE_PATH, fallback_chip=fallback_chip)
                if probe_res.get("nrar"):
                    probe_res["classification"] = classify_python(probe_res["nrar"], mode=req.get("mode", "two_stage"))
                self.send_json(probe_res)
            except Exception as exc:
                self.send_json({"ok": False, "error": str(exc)}, status=HTTPStatus.BAD_REQUEST)
            return

        if parsed.path == "/api/probe":
            self.send_json(
                {
                    "ok": False,
                    "error": "No AntSDR E200 + monitor-mode receptor is attached to this host. Connect OpenWiFi SDR hardware or use Simulated AntSDR mode.",
                },
                status=HTTPStatus.NOT_IMPLEMENTED,
            )
            return

        self.send_json({"ok": False, "error": "Unknown API endpoint"}, status=HTTPStatus.NOT_FOUND)


def main():
    parser = argparse.ArgumentParser(description="Serve NICPrint Mobile PWA and Python API")
    parser.add_argument("--host", default="0.0.0.0")
    parser.add_argument("--port", type=int, default=8765)
    args = parser.parse_args()

    httpd = ThreadingHTTPServer((args.host, args.port), NICPrintHandler)
    for tag in CLF_TAGS.values():
        get_model(f"base/{tag}_manufacturer_model.pkl")
        for mfr_tag in ("bcm", "rtl", "mtk", "intel", "qcm"):
            get_model(f"vote_spc/{tag}_{mfr_tag}_device_model.pkl")
    ips = get_lan_ips()
    print(f"NICPrint Mobile PWA listening on http://127.0.0.1:{args.port}")
    for ip in ips:
        print(f"Android LAN URL: http://{ip}:{args.port}")
    sys.stdout.flush()
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        httpd.server_close()


if __name__ == "__main__":
    main()
