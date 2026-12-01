#!/usr/bin/env python3
"""Export NICPrint pre-trained scikit-learn models and processed NRAR datasets
into a compact JSON bundle for offline client-side inference in the Android PWA.
"""

import json
import os
import pickle
import sys
from pathlib import Path

import numpy as np

REPO_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = Path(os.environ.get("DATA_DIR_TOP", str(REPO_DIR / "data" / "nicprint-proc-data"))).expanduser()
OUT_PATH = Path(__file__).resolve().parent / "public" / "data" / "nicprint_bundle.json"

sys.path.insert(0, str(REPO_DIR / "src"))
os.environ.setdefault("DATA_DIR_TOP", str(DATA_DIR))

import ana_funcs as af
from data_processing import build_dataset, build_dataset_by_manufacturer, load_device_caps

N_VALUES = list(range(5, 161, 5))

MFR_FULL_NAMES = {
    "BCM": "Broadcom",
    "RTL": "Realtek",
    "MTK": "MediaTek",
    "Intel": "Intel",
    "QCM": "Qualcomm",
}

TESTBED_SPECS = [
    # Broadcom
    ("BRCM4345C0", "BCM4345C0", "RPi 4", "BCM", "Wi-Fi 5", "all_pi_bcm/pi_bcm_{i}_acks.pkl"),
    ("BCM4331", "BCM4331", "MacBook Pro 2012", "BCM", "Wi-Fi 4", "all_mac_bcm/mac_bcm_{i}_acks.pkl"),
    ("BCM4356", "BCM4356", "Motorola Nexus 6", "BCM", "Wi-Fi 5", "all_nexus_bcm/nexus_bcm_{i}_acks.pkl"),
    ("BCM4360", "BCM4360", "MacBook Pro 2013", "BCM", "Wi-Fi 5", "all_mac2015_bcm/mac2015_bcm_{i}_acks.pkl"),
    ("BCM4364", "BCM4364", "MacBook Pro 2019", "BCM", "Wi-Fi 5", "all_mac2019_bcm/mac2019_bcm_{i}_acks.pkl"),
    # Realtek
    ("RTL8821AU", "RTL8821AU", "TP-Link AC600", "RTL", "Wi-Fi 5", "all_tpac_real/tpac_real_{i}_acks.pkl"),
    ("RTL8812AU", "RTL8812AU", "Linksys WUSB6300", "RTL", "Wi-Fi 5", "all_linksys_real/linksys_real_{i}_acks.pkl"),
    ("RTL8852CE", "RTL8852CE", "Fenvi PCIe Board", "RTL", "Wi-Fi 6", "all_rtl8852_rtl/rtl8852_rtl_{i}_acks.pkl"),
    ("RTL8822CE", "RTL8822CE", "Fenvi PCIe Board", "RTL", "Wi-Fi 5", "all_rtl8822_rtl/rtl8822_rtl_{i}_acks.pkl"),
    ("RTL8814AU", "RTL8814AU", "AWUS1900", "RTL", "Wi-Fi 5", "all_awus19/awus19_media_{i}_acks.pkl"),
    # MediaTek
    ("MT7612U", "MT7612U", "AWUS036ACM", "MTK", "Wi-Fi 5", "all_awusacm_media/awusacm_media_{i}_acks.pkl"),
    ("MT6765", "MT6765", "Motorola G Power", "MTK", "Wi-Fi 5", "all_moto_media/moto_media_{i}_acks.pkl"),
    ("MT7961", "MT7961", "AWUS036AXML", "MTK", "Wi-Fi 6", "all_awusxml_media/awusxml_media_{i}_acks.pkl"),
    ("MT7925", "MT7925", "MT7925 (PCIe)", "MTK", "Wi-Fi 7", "all_mt7925_media/mt7925_media_{i}_acks.pkl"),
    ("MT7921", "MT7921", "MT7921 (PCIe)", "MTK", "Wi-Fi 6", "all_mt7921_media/mt7921_media_{i}_acks.pkl"),
    # Intel
    ("AC9560", "AC9560", "Asus ROG", "Intel", "Wi-Fi 5", "all_rog_intel/rog_intel_{i}_acks.pkl"),
    ("AX201", "AX201", "Lenovo Yoga i7", "Intel", "Wi-Fi 6", "all_yoga_intel/yoga_intel_{i}_acks.pkl"),
    ("AC8265", "AC8265", "Dell Latitude", "Intel", "Wi-Fi 5", "all_latitude_intel/latitude_intel_{i}_acks.pkl"),
    ("AX210", "AX210", "Intel AX210 (M.2)", "Intel", "Wi-Fi 6", "all_ax210_intel/ax210_intel_{i}_acks.pkl"),
    ("AC3160", "AC3160", "Intel AC3160 (M.2)", "Intel", "Wi-Fi 5", "all_ac3160_intel/ac3160_intel_{i}_acks.pkl"),
    # Qualcomm
    ("QCA9377", "QCA9377", "QCA9377 (M.2)", "QCM", "Wi-Fi 5", "all_qca9377_qcm/qca9377_qca_{i}_acks.pkl"),
    ("QCA6174", "QCA6174", "QCA6174 (M.2)", "QCM", "Wi-Fi 5", "all_qca6174_qcm/qca6174_qcm_{i}_acks.pkl"),
    ("QCA9984", "QCA9984", "Netgear Orbi", "QCM", "Wi-Fi 5", "all_qca9984/qca9984_{i}_acks.pkl"),
    ("WCN7850", "WCN7850", "QCNCM865 (PCIe)", "QCM", "Wi-Fi 7", "all_qcawifi7/qcawifi7_qcm_{i}_acks.pkl"),
    ("IPQ4019", "IPQ4019", "Netgear Orbi (Ch 64)", "QCM", "Wi-Fi 5", "all_ipq4019/ipq4019_qcm_{i}_acks.pkl"),
]

UNSEEN_SPECS = [
    ("BCM4360", "iMac 2014", "BCM", "Host Platform", "all_imac_bcm/imac_bcm_{i}_acks.pkl"),
    ("RTL8821AU", "BrosTrend AC650", "RTL", "Host Platform", "all_brostrend_rtl/brostrend_rtl_{i}_acks.pkl"),
    ("MT7961", "AWUS036AXML (Unit 2)", "MTK", "Physical Instance", "all_awusacm_diff_media/acm_diff_media_{i}_acks.pkl"),
    ("AC8265", "Dell Latitude (Unit 2)", "Intel", "Physical Instance", "all_latitude_scnd/latitude_scnd_intel_{i}_acks.pkl"),
    ("QCA9377", "QCA9377 M.2 (Unit 2)", "QCM", "Physical Instance", "all_qca_scnd/qca_scnd_{i}_acks.pkl"),
]

POSITION_META = {
    "Position 1": {
        "short": "P1",
        "title": "Behind Wall (NLOS) - 3m",
        "condition": "NLOS",
        "distanceM": 3,
        "notes": "Sheetrock wall between AntSDR injector and target device.",
        "devices": [
            ("MT6765", "Motorola G Power", "MTK", "all_moto_pos1/moto_pos1_{i}_acks.pkl"),
            ("AC9560", "Asus ROG", "Intel", "all_rog_pos1/rog_pos1_{i}_acks.pkl"),
            ("RTL8821AU", "BrosTrend AC650", "RTL", "all_brostrend_pos1/brostrend_pos1_{i}_acks.pkl"),
            ("BCM4331", "MacBook Pro 2012", "BCM", "all_mac_pos1/mac_pos1_{i}_acks.pkl"),
        ],
    },
    "Position 2": {
        "short": "P2",
        "title": "Aluminum Box (NLOS) - 5m",
        "condition": "NLOS (Shielded)",
        "distanceM": 5,
        "notes": "Plastic box wrapped in 6 layers of aluminum foil (worst-case RF shielding).",
        "devices": [
            ("AC9560", "Asus ROG", "Intel", "all_rog_pos2/rog_pos2_{i}_acks.pkl"),
            ("BCM4331", "MacBook Pro 2012", "BCM", "all_mac_pos2/mac2_pos_{i}_acks.pkl"),
            ("RTL8821AU", "BrosTrend AC650", "RTL", "all_brostrend_pos2/brostrend_pos2_{i}_acks.pkl"),
            ("MT6765", "Motorola G Power", "MTK", "all_moto_pos2/moto_pos2_{i}_acks.pkl"),
        ],
    },
    "Position 3": {
        "short": "P3",
        "title": "Line of Sight - 5m",
        "condition": "LOS",
        "distanceM": 5,
        "notes": "Moderate unobstructed indoor distance.",
        "devices": [
            ("AC9560", "Asus ROG", "Intel", "all_rog_pos3/rog_pos3_{i}_acks.pkl"),
            ("BCM4331", "MacBook Pro 2012", "BCM", "all_mac_pos3/mac_pos3_{i}_acks.pkl"),
            ("RTL8821AU", "BrosTrend AC650", "RTL", "all_brostrend_pos3/brostrend_pos3_{i}_acks.pkl"),
            ("MT6765", "Motorola G Power", "MTK", "all_moto_pos3/moto_pos3_{i}_acks.pkl"),
        ],
    },
    "Position 4": {
        "short": "P4",
        "title": "Cardboard Box (NLOS) - 8m",
        "condition": "NLOS",
        "distanceM": 8,
        "notes": "Non-shielded enclosure at extended range.",
        "devices": [
            ("AC9560", "Asus ROG", "Intel", "all_rog_pos4/rog_pos4_{i}_acks.pkl"),
            ("BCM4331", "MacBook Pro 2012", "BCM", "all_mac_pos4/mac_pos4_{i}_acks.pkl"),
            ("RTL8821AU", "BrosTrend AC650", "RTL", "all_brostrend_pos4/brsotrend_pos4_{i}_acks.pkl"),
            ("MT6765", "Motorola G Power", "MTK", "all_moto_pos4/moto_pos4_{i}_acks.pkl"),
        ],
    },
    "Position 5": {
        "short": "P5",
        "title": "Line of Sight - 1m (+5 Weeks)",
        "condition": "LOS (Temporal Control)",
        "distanceM": 1,
        "notes": "Replicates training geometry >1 month later to measure drift.",
        "devices": [
            ("AC9560", "Asus ROG", "Intel", "all_rog_pos5/rog_pos5_{i}_acks.pkl"),
            ("BCM4331", "MacBook Pro 2012", "BCM", "all_mac_pos5/mac_pos5_{i}_acks.pkl"),
            ("RTL8821AU", "BrosTrend AC650", "RTL", "all_brostrend_pos5/brostrend_pos5_{i}_acks.pkl"),
            ("MT6765", "Motorola G Power", "MTK", "all_moto_pos5/moto_pos5_{i}_acks.pkl"),
        ],
    },
}


def round_list(arr, decimals=6):
    return [round(float(x), decimals) for x in arr]


def export_model(pkl_path: Path, max_rf_trees=None):
    with open(pkl_path, "rb") as f:
        saved = pickle.load(f)
    pipe = saved["model"]
    label_map = saved["label_map"]
    clf = pipe.named_steps["clf"] if hasattr(pipe, "named_steps") else pipe
    labels = [label_map[int(c)] for c in clf.classes_]

    if "scaler" in getattr(pipe, "named_steps", {}):
        scaler = pipe.named_steps["scaler"]
        mean = round_list(scaler.mean_, 8)
        scale = round_list(scaler.scale_, 8)
    else:
        mean = None
        scale = None

    clf_type = type(clf).__name__
    if clf_type == "LogisticRegression":
        return {
            "type": "lr",
            "labels": labels,
            "mean": mean,
            "scale": scale,
            "coef": [round_list(row, 8) for row in clf.coef_],
            "intercept": round_list(clf.intercept_, 8),
        }
    if clf_type == "SVC":
        return {
            "type": "svm",
            "labels": labels,
            "mean": mean,
            "scale": scale,
            "kernel": clf.kernel,
            "gamma": float(clf._gamma),
            "sv": [round_list(row, 8) for row in clf.support_vectors_],
            "dualCoef": [round_list(row, 8) for row in clf.dual_coef_],
            "intercept": round_list(clf._intercept_, 8),
            "nSupport": [int(x) for x in clf.n_support_],
            "probA": round_list(clf.probA_, 8),
            "probB": round_list(clf.probB_, 8),
        }
    if clf_type == "RandomForestClassifier":
        ests = clf.estimators_[:max_rf_trees] if max_rf_trees else clf.estimators_
        trees = []
        for est in ests:
            t = est.tree_
            internal_map = {}
            idx = 0
            for nid in range(t.node_count):
                if t.children_left[nid] != -1:
                    internal_map[nid] = idx
                    idx += 1
            nodes = []
            for nid in range(t.node_count):
                if t.children_left[nid] != -1:
                    l = int(t.children_left[nid])
                    r = int(t.children_right[nid])
                    lv = (
                        internal_map[l]
                        if t.children_left[l] != -1
                        else -(int(t.value[l, 0].argmax()) + 1)
                    )
                    rv = (
                        internal_map[r]
                        if t.children_left[r] != -1
                        else -(int(t.value[r, 0].argmax()) + 1)
                    )
                    nodes.extend([int(t.feature[nid]), round(float(t.threshold[nid]), 6), lv, rv])
            if not nodes:
                trees.append([-(int(t.value[0, 0].argmax()) + 1)])
            else:
                trees.append(nodes)
        return {
            "type": "rf",
            "labels": labels,
            "totalTrees": len(clf.estimators_),
            "exportedTrees": len(trees),
            "trees": trees,
        }
    raise ValueError(f"Unsupported classifier type: {clf_type}")


def compute_n_min(vec):
    for n_val, v in zip(N_VALUES, vec):
        if v < 0.95:
            return n_val
    return None


def main():
    models_root = REPO_DIR / "models"

    print("Exporting models...")
    models_out = {
        "base": {
            "chip": {
                "rf": export_model(models_root / "base" / "randomforest_chip_model.pkl"),
                "svm": export_model(models_root / "base" / "svm_chip_model.pkl"),
                "lr": export_model(models_root / "base" / "logisticregression_chip_model.pkl"),
            },
            "mfr": {
                "rf": export_model(models_root / "base" / "randomforest_manufacturer_model.pkl"),
                "svm": export_model(models_root / "base" / "svm_manufacturer_model.pkl"),
                "lr": export_model(models_root / "base" / "logisticregression_manufacturer_model.pkl"),
            },
        },
        "vote_spc": {},
        "chn_aug": {},
    }

    for mfr_tag in ["bcm", "rtl", "mtk", "intel", "qcm"]:
        models_out["vote_spc"][mfr_tag] = {
            "rf": export_model(models_root / "vote_spc" / f"randomforest_{mfr_tag}_device_model.pkl"),
            "svm": export_model(models_root / "vote_spc" / f"svm_{mfr_tag}_device_model.pkl"),
            "lr": export_model(models_root / "vote_spc" / f"logisticregression_{mfr_tag}_device_model.pkl"),
        }

    for pos_idx in range(1, 6):
        models_out["chn_aug"][f"pos{pos_idx}"] = {
            "chip": {
                "rf": export_model(models_root / "chn_aug" / f"randomforest_lopo_position_{pos_idx}_chip.pkl", max_rf_trees=150),
                "svm": export_model(models_root / "chn_aug" / f"svm_lopo_position_{pos_idx}_chip.pkl"),
                "lr": export_model(models_root / "chn_aug" / f"logisticregression_lopo_position_{pos_idx}_chip.pkl"),
            },
            "mfr": {
                "rf": export_model(models_root / "chn_aug" / f"randomforest_lopo_position_{pos_idx}_manufacturer.pkl", max_rf_trees=150),
                "svm": export_model(models_root / "chn_aug" / f"svm_lopo_position_{pos_idx}_manufacturer.pkl"),
                "lr": export_model(models_root / "chn_aug" / f"logisticregression_lopo_position_{pos_idx}_manufacturer.pkl"),
            },
        }

    print("Loading 25-device testbed dataset...")
    af.use_profile("SCAL")
    testbed_out = []
    for chip_key, display_chip, device_name, mfr, standard, pattern in TESTBED_SPECS:
        caps = load_device_caps(device_name, pattern, 100)
        X, _, _, _, _ = build_dataset({chip_key: caps}, mcs_index=0)
        mean_vec = np.mean(X, axis=0)
        p10_vec = np.percentile(X, 10, axis=0)
        p90_vec = np.percentile(X, 90, axis=0)
        sample_indices = [0, 25, 50, 75, 99]
        testbed_out.append({
            "id": chip_key,
            "chip": display_chip,
            "modelLabel": chip_key,
            "device": device_name,
            "mfr": mfr,
            "mfrFull": MFR_FULL_NAMES[mfr],
            "standard": standard,
            "nMin": compute_n_min(mean_vec),
            "meanProfile": round_list(mean_vec, 4),
            "p10Profile": round_list(p10_vec, 4),
            "p90Profile": round_list(p90_vec, 4),
            "sampleRuns": [[idx, round_list(X[idx], 4)] for idx in sample_indices],
        })

    print("Loading unseen cross-device dataset...")
    af.use_profile("UNSEEN")
    unseen_out = []
    for chip_key, device_name, mfr, diff_kind, pattern in UNSEEN_SPECS:
        caps = load_device_caps(device_name, pattern, 30)
        X, _, _, _, _ = build_dataset({chip_key: caps}, mcs_index=0)
        mean_vec = np.mean(X, axis=0)
        unseen_out.append({
            "id": f"unseen_{chip_key}_{diff_kind.lower().replace(' ', '_')}",
            "chip": chip_key,
            "device": device_name,
            "mfr": mfr,
            "mfrFull": MFR_FULL_NAMES[mfr],
            "difference": diff_kind,
            "nMin": compute_n_min(mean_vec),
            "meanProfile": round_list(mean_vec, 4),
            "runs": [round_list(row, 4) for row in X],
        })

    print("Loading multi-position (diff_pos) dataset...")
    af.use_profile("DIFFPOS")
    diff_pos_out = []
    for pos_name, meta in POSITION_META.items():
        pos_devices = []
        for chip_key, device_name, mfr, pattern in meta["devices"]:
            caps = load_device_caps(f"{device_name} {meta['short']}", pattern, 30)
            X, _, _, _, _ = build_dataset({chip_key: caps}, mcs_index=0)
            mean_vec = np.mean(X, axis=0)
            pos_devices.append({
                "chip": chip_key,
                "device": device_name,
                "mfr": mfr,
                "mfrFull": MFR_FULL_NAMES[mfr],
                "nMin": compute_n_min(mean_vec),
                "meanProfile": round_list(mean_vec, 4),
                "runs": [round_list(row, 4) for row in X],
            })
        diff_pos_out.append({
            "position": pos_name,
            "short": meta["short"],
            "title": meta["title"],
            "condition": meta["condition"],
            "distanceM": meta["distanceM"],
            "notes": meta["notes"],
            "devices": pos_devices,
        })

    bundle = {
        "meta": {
            "nValues": N_VALUES,
            "mfrFullNames": MFR_FULL_NAMES,
            "mfrOrder": ["BCM", "RTL", "MTK", "Intel", "QCM"],
            "paperBenchmarks": {
                "e1a_unseen": {
                    "chip": {"RF": 0.92, "SVM": 0.99, "LR": 0.97},
                    "mfr": {"RF": 0.89, "SVM": 1.00, "LR": 0.95},
                },
                "e1b_diffPosBase": {
                    "P1": {"chip": [0.97, 0.93, 0.86], "mfr": [0.84, 0.93, 0.73]},
                    "P2": {"chip": [0.48, 0.73, 0.73], "mfr": [0.55, 0.94, 0.52]},
                    "P3": {"chip": [0.73, 0.95, 0.96], "mfr": [0.75, 0.93, 0.83]},
                    "P4": {"chip": [0.75, 0.70, 0.52], "mfr": [0.98, 0.93, 0.87]},
                    "P5": {"chip": [1.00, 0.98, 0.75], "mfr": [1.00, 0.98, 0.73]},
                },
                "e1c_twoStageVote": {
                    "P1": {"top1": [0.93, 0.91, 0.78], "top2": [0.93, 0.92, 0.91]},
                    "P2": {"top1": [0.47, 0.61, 0.73], "top2": [0.79, 0.78, 0.79]},
                    "P3": {"top1": [0.94, 0.93, 0.92], "top2": [0.94, 0.93, 0.93]},
                    "P4": {"top1": [0.84, 0.89, 0.74], "top2": [0.93, 0.93, 0.93]},
                    "P5": {"top1": [0.98, 0.98, 0.79], "top2": [0.98, 0.98, 0.98]},
                },
                "e1d_channelAug": {
                    "P1": {"chip": [1.00, 0.98, 0.99], "mfr": [1.00, 0.99, 0.98]},
                    "P2": {"chip": [0.73, 0.87, 0.90], "mfr": [0.95, 0.99, 0.89]},
                    "P3": {"chip": [1.00, 0.99, 0.97], "mfr": [1.00, 0.99, 0.98]},
                    "P4": {"chip": [0.97, 0.77, 0.75], "mfr": [1.00, 0.99, 0.95]},
                    "P5": {"chip": [1.00, 1.00, 0.99], "mfr": [1.00, 1.00, 1.00]},
                },
                "ablationNote": "SVM maintains >95% accuracy with p >= 250 frames/step and step size s <= 10 (~4,000 frames, ~4s total).",
            },
        },
        "models": models_out,
        "datasets": {
            "testbed": testbed_out,
            "unseen": unseen_out,
            "diffPos": diff_pos_out,
        },
    }

    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    with open(OUT_PATH, "w") as f:
        json.dump(bundle, f, separators=(",", ":"))
    size_mb = OUT_PATH.stat().st_size / (1024 * 1024)
    print(f"Wrote {OUT_PATH} ({size_mb:.2f} MB)")


if __name__ == "__main__":
    main()
