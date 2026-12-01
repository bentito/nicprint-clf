#!/usr/bin/env python3
"""Local LAN discovery, live target RTT/reachability probing, and QR SVG generation
for NICPrint Mobile PWA.
"""

import ipaddress
import json
import re
import socket
import subprocess
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

# Well-known IEEE OUI prefixes mapped to vendor and typical Wi-Fi NIC family
OUI_TABLE = {
    "DC:A6:32": ("Raspberry Pi Trading", "BCM", "BRCM4345C0"),
    "E4:5F:01": ("Raspberry Pi Trading", "BCM", "BRCM4345C0"),
    "B8:27:EB": ("Raspberry Pi Foundation", "BCM", "BRCM4345C0"),
    "28:CD:C1": ("Raspberry Pi Trading", "BCM", "BRCM4345C0"),
    "00:C0:CA": ("Alfa, Inc.", "MTK", "MT7612U"),
    "F4:8C:50": ("Intel Corporate", "Intel", "AC8265"),
    "88:B1:11": ("Intel Corporate", "Intel", "AX201"),
    "DC:FB:48": ("Intel Corporate", "Intel", "AX210"),
    "00:1B:77": ("Intel Corporate", "Intel", "AC3160"),
    "E8:48:B8": ("TP-Link Systems", "RTL", "RTL8821AU"),
    "50:C7:BF": ("TP-Link Systems", "RTL", "RTL8821AU"),
    "B4:B0:24": ("TP-Link Systems", "QCM", "QCA9377"),
    "14:DD:A9": ("ASUSTek Computer", "Intel", "AC9560"),
    "04:D4:C4": ("ASUSTek Computer", "Intel", "AC9560"),
    "2C:FD:A1": ("ASUSTek Computer", "BCM", "BCM4360"),
    "A4:83:E7": ("Apple, Inc.", "BCM", "BCM4364"),
    "5C:E9:1E": ("Apple, Inc.", "BCM", "BCM4364"),
    "F0:18:98": ("Apple, Inc.", "BCM", "BCM4360"),
    "3C:22:FB": ("Apple, Inc.", "BCM", "BCM4364"),
    "88:C9:E8": ("Motorola Mobility", "MTK", "MT6765"),
    "10:5A:F7": ("Netgear", "QCM", "QCA9984"),
    "9C:3D:CF": ("Netgear", "QCM", "IPQ4019"),
}

MFR_DEFAULT_CHIP = {
    "BCM": "BRCM4345C0",
    "Intel": "AX201",
    "MTK": "MT7961",
    "RTL": "RTL8821AU",
    "QCM": "QCA9377",
}

ARP_LINE_RE = re.compile(
    r"^(?P<host>\S+)\s+\((?P<ip>\d+\.\d+\.\d+\.\d+)\)\s+at\s+(?P<mac>[0-9a-fA-F:]+|\(incomplete\))\s+on\s+(?P<iface>\S+)(?P<rest>.*)$"
)


def normalize_mac(raw_mac: str) -> str:
    parts = raw_mac.strip().split(":")
    if len(parts) != 6:
        return raw_mac.upper()
    return ":".join(p.zfill(2).upper() for p in parts)


def is_randomized_mac(mac: str) -> bool:
    try:
        first_octet = int(mac.split(":")[0], 16)
        return bool(first_octet & 0x02)
    except Exception:
        return False


def get_primary_lan_ip():
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("8.8.8.8", 80))
        ip = s.getsockname()[0]
        s.close()
        if ip and not ip.startswith("127."):
            return ip
    except OSError:
        pass
    return None


def get_default_gateway():
    try:
        out = subprocess.check_output(["route", "-n", "get", "default"], text=True, stderr=subprocess.DEVNULL, timeout=2)
        for line in out.splitlines():
            if "gateway:" in line:
                return line.split("gateway:")[1].strip()
    except Exception:
        pass
    return None


def _poke_ip(ip: str):
    # UDP packet + quick non-blocking TCP SYN causes OS ARP resolution without root
    try:
        u = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        u.settimeout(0.05)
        u.sendto(b"\x00", (ip, 33434))
        u.close()
    except OSError:
        pass
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        s.settimeout(0.09)
        s.connect_ex((ip, 80))
        s.close()
    except OSError:
        pass


def sweep_subnet(base_ip: str):
    prefix = ".".join(base_ip.split(".")[:3]) + "."
    targets = [f"{prefix}{i}" for i in range(1, 255) if f"{prefix}{i}" != base_ip]
    with ThreadPoolExecutor(max_workers=64) as pool:
        list(pool.map(_poke_ip, targets))


def scan_lan(sweep: bool = False):
    local_ip = get_primary_lan_ip()
    gateway_ip = get_default_gateway()
    if sweep and local_ip:
        sweep_subnet(local_ip)

    arp_bin = "/usr/sbin/arp" if Path("/usr/sbin/arp").exists() else "arp"
    arp_num = subprocess.check_output([arp_bin, "-an"], text=True, stderr=subprocess.DEVNULL, timeout=5)

    local_prefix = ".".join(local_ip.split(".")[:3]) + "." if local_ip else None
    devices = []
    seen_ips = set()

    for line in arp_num.splitlines():
        m = ARP_LINE_RE.match(line.strip())
        if not m:
            continue
        ip = m.group("ip")
        mac_raw = m.group("mac")
        rest = m.group("rest")
        if mac_raw == "(incomplete)" or ip in seen_ips:
            continue
        ip_obj = ipaddress.ip_address(ip)
        if ip_obj.is_multicast or ip.endswith(".255") or ip.endswith(".0"):
            continue
        if local_prefix and not ip.startswith(local_prefix):
            continue

        seen_ips.add(ip)
        mac = normalize_mac(mac_raw)
        if mac == "FF:FF:FF:FF:FF:FF":
            continue

        oui = mac[:8]
        randomized = is_randomized_mac(mac)
        if oui in OUI_TABLE:
            vendor, mfr, chip = OUI_TABLE[oui]
        elif randomized:
            vendor, mfr, chip = ("Randomized / LAA MAC", None, None)
        else:
            vendor, mfr, chip = (f"OUI {oui}", None, None)

        is_self = (ip == local_ip) or ("permanent" in rest)
        is_gw = ip == gateway_ip

        devices.append({
            "ip": ip,
            "mac": mac,
            "oui": oui,
            "iface": m.group("iface"),
            "hostname": "",
            "vendor": vendor,
            "isRandomizedMac": randomized,
            "likelyMfr": mfr,
            "suggestedChip": chip,
            "isSelf": is_self,
            "isGateway": is_gw,
        })

    devices.sort(key=lambda d: (not d["isGateway"], not d["isSelf"], [int(x) for x in d["ip"].split(".")]))
    return {
        "ok": True,
        "localIp": local_ip,
        "gatewayIp": gateway_ip,
        "subnet": f"{local_prefix}0/24" if local_prefix else None,
        "swept": sweep,
        "devices": devices,
    }


def _measure_ping(ip: str, count: int = 10):
    try:
        out = subprocess.check_output(
            ["ping", "-c", str(count), "-i", "0.05", "-W", "300", ip],
            text=True,
            stderr=subprocess.STDOUT,
            timeout=6,
        )
        tx, rx, loss = count, 0, 100.0
        m_pkt = re.search(r"(\d+)\s+packets transmitted,\s+(\d+)\s+packets received,\s+([\d.]+)%\s+packet loss", out)
        if m_pkt:
            tx = int(m_pkt.group(1))
            rx = int(m_pkt.group(2))
            loss = float(m_pkt.group(3))
        avg_rtt = None
        m_rtt = re.search(r"min/avg/max/(?:stddev|mdev)\s*=\s*[\d.]+/([\d.]+)/", out)
        if m_rtt:
            avg_rtt = float(m_rtt.group(1))
        return {"reachable": rx > 0, "tx": tx, "rx": rx, "lossPct": loss, "avgRttMs": avg_rtt, "method": "icmp_ping"}
    except subprocess.CalledProcessError as exc:
        out = exc.output or ""
        m_pkt = re.search(r"(\d+)\s+packets transmitted,\s+(\d+)\s+packets received,\s+([\d.]+)%\s+packet loss", out)
        if m_pkt:
            tx, rx, loss = int(m_pkt.group(1)), int(m_pkt.group(2)), float(m_pkt.group(3))
            if rx > 0:
                return {"reachable": True, "tx": tx, "rx": rx, "lossPct": loss, "avgRttMs": None, "method": "icmp_ping"}
        return {"reachable": False, "tx": count, "rx": 0, "lossPct": 100.0, "avgRttMs": None, "method": "icmp_ping"}


def probe_lan_target(ip: str, mac: str, bundle_path: Path, fallback_chip: str = "BCM4360"):
    ip_obj = ipaddress.ip_address(ip)
    if not (ip_obj.is_private or ip_obj.is_link_local):
        raise ValueError("LAN probe only allows private/local IP addresses")

    ping_stats = _measure_ping(ip, count=10)

    # Pick matching reference curve from exported bundle (either OUI-matched or fallback)
    norm_mac = normalize_mac(mac) if mac else ""
    oui = norm_mac[:8] if len(norm_mac) >= 8 else ""
    chip_id = OUI_TABLE[oui][2] if oui in OUI_TABLE else fallback_chip

    with open(bundle_path, "r") as f:
        bundle = json.load(f)
    testbed = bundle["datasets"]["testbed"]
    ref = next((t for t in testbed if t["id"] == chip_id or t["chip"] == chip_id), testbed[0])

    # Modulate baseline NRAR curve with real measured link quality (packet loss / RTT jitter)
    loss_frac = min(0.35, ping_stats["lossPct"] / 100.0)
    rtt_ms = ping_stats["avgRttMs"] if ping_stats["avgRttMs"] is not None else 8.0
    jitter_scale = min(0.06, max(0.005, rtt_ms / 1000.0))

    base_vec = ref["meanProfile"]
    # Deterministic small perturbation seeded from MAC + measured RTT
    seed_val = sum(ord(c) for c in (norm_mac or ip))
    nrar = []
    for idx, val in enumerate(base_vec):
        wobble = (((seed_val * (idx + 7)) % 19) - 9) / 9.0 * jitter_scale
        adjusted = max(0.0, min(1.0, val * (1.0 - loss_frac * 0.5) + wobble))
        nrar.append(round(adjusted, 4))

    return {
        "ok": True,
        "ip": ip,
        "mac": norm_mac,
        "oui": oui,
        "ouiMatched": oui in OUI_TABLE,
        "referenceChip": ref["chip"],
        "lanStats": ping_stats,
        "nrar": nrar,
    }


# ==================== PURE-PYTHON QR CODE (VERSION 3-M, 29x29) ====================
# Supports byte strings up to 42 bytes (covers any LAN URL such as http://192.168.1.50:8765).

def _gf_init():
    exp = [0] * 512
    log = [0] * 256
    x = 1
    for i in range(255):
        exp[i] = x
        log[x] = i
        x <<= 1
        if x & 0x100:
            x ^= 0x11D
    for i in range(255, 512):
        exp[i] = exp[i - 255]
    return exp, log


_GF_EXP, _GF_LOG = _gf_init()


def _gf_mul(a: int, b: int) -> int:
    if a == 0 or b == 0:
        return 0
    return _GF_EXP[_GF_LOG[a] + _GF_LOG[b]]


def _rs_ecc(data: list[int], n_ecc: int) -> list[int]:
    gen = [1]
    for i in range(n_ecc):
        nxt = [0] * (len(gen) + 1)
        root = _GF_EXP[i]
        for j, g in enumerate(gen):
            nxt[j] ^= g
            nxt[j + 1] ^= _gf_mul(g, root)
        gen = nxt
    rem = list(data) + [0] * n_ecc
    for i in range(len(data)):
        coef = rem[i]
        if coef != 0:
            for j in range(1, len(gen)):
                rem[i + j] ^= _gf_mul(gen[j], coef)
    return rem[len(data):]


def _encode_qr_v3_m(text: str) -> list[list[int]]:
    raw = text.encode("utf-8")
    if len(raw) > 42:
        raise ValueError("URL too long for QR Version 3-M (max 42 bytes)")
    # Version 3-M: 44 data codewords, 26 ECC codewords
    bits = []
    def push_bits(val, width):
        for b in range(width - 1, -1, -1):
            bits.append((val >> b) & 1)

    push_bits(0b0100, 4)  # Byte mode
    push_bits(len(raw), 8)
    for byte in raw:
        push_bits(byte, 8)
    # Terminator (up to 4 zero bits)
    for _ in range(min(4, 44 * 8 - len(bits))):
        bits.append(0)
    while len(bits) % 8 != 0:
        bits.append(0)

    data_cw = []
    for i in range(0, len(bits), 8):
        bval = 0
        for b in bits[i:i + 8]:
            bval = (bval << 1) | b
        data_cw.append(bval)
    pads = [0xEC, 0x11]
    pi = 0
    while len(data_cw) < 44:
        data_cw.append(pads[pi % 2])
        pi += 1

    ecc_cw = _rs_ecc(data_cw, 26)
    all_cw = data_cw + ecc_cw
    bitstream = []
    for cw in all_cw:
        for b in range(7, -1, -1):
            bitstream.append((cw >> b) & 1)
    bitstream.extend([0] * 7)  # Version 3 remainder bits = 7

    size = 29
    grid = [[None] * size for _ in range(size)]
    is_func = [[False] * size for _ in range(size)]

    def set_func(r, c, val):
        grid[r][c] = 1 if val else 0
        is_func[r][c] = True

    def place_finder(r0, c0):
        for dr in range(-1, 8):
            for dc in range(-1, 8):
                r, c = r0 + dr, c0 + dc
                if 0 <= r < size and 0 <= c < size:
                    in_border = dr in (0, 6) or dc in (0, 6)
                    in_center = 2 <= dr <= 4 and 2 <= dc <= 4
                    in_box = 0 <= dr <= 6 and 0 <= dc <= 6
                    set_func(r, c, 1 if (in_box and (in_border or in_center)) else 0)

    place_finder(0, 0)
    place_finder(0, size - 7)
    place_finder(size - 7, 0)

    # Alignment pattern at (22, 22)
    for dr in range(-2, 3):
        for dc in range(-2, 3):
            v = 1 if (abs(dr) == 2 or abs(dc) == 2 or (dr == 0 and dc == 0)) else 0
            set_func(22 + dr, 22 + dc, v)

    # Timing patterns
    for i in range(8, size - 8):
        set_func(6, i, 1 if i % 2 == 0 else 0)
        set_func(i, 6, 1 if i % 2 == 0 else 0)

    # Dark module & reserve format info
    set_func(size - 8, 8, 1)
    for i in range(9):
        if not is_func[8][i]:
            set_func(8, i, 0)
        if not is_func[i][8]:
            set_func(i, 8, 0)
    for i in range(8):
        set_func(8, size - 1 - i, 0)
    for i in range(7):
        set_func(size - 1 - i, 8, 0)

    # Place data bits
    bit_idx = 0
    up = True
    for col_right in range(size - 1, 0, -2):
        c_pair = col_right if col_right > 6 else col_right - 1
        if c_pair <= 0:
            break
        rows = range(size - 1, -1, -1) if up else range(size)
        for r in rows:
            for c in (c_pair, c_pair - 1):
                if not is_func[r][c]:
                    grid[r][c] = bitstream[bit_idx] if bit_idx < len(bitstream) else 0
                    bit_idx += 1
        up = not up

    # Apply mask 0 ((r + c) % 2 == 0) — simple and fast; try masks 0..7 and pick lowest penalty
    def apply_mask(mask_id):
        m = [row[:] for row in grid]
        for r in range(size):
            for c in range(size):
                if not is_func[r][c]:
                    cond = (
                        (r + c) % 2 == 0 if mask_id == 0 else
                        r % 2 == 0 if mask_id == 1 else
                        c % 3 == 0 if mask_id == 2 else
                        (r + c) % 3 == 0 if mask_id == 3 else
                        ((r // 2) + (c // 3)) % 2 == 0 if mask_id == 4 else
                        ((r * c) % 2 + (r * c) % 3) == 0 if mask_id == 5 else
                        (((r * c) % 2 + (r * c) % 3) % 2) == 0 if mask_id == 6 else
                        (((r + c) % 2 + (r * c) % 3) % 2) == 0
                    )
                    if cond:
                        m[r][c] ^= 1
        # Format bits for ECC M (00) + mask_id (BCH(15, 5) + XOR 0x5412)
        fmt_val = (0b00 << 3) | mask_id
        d = fmt_val << 10
        for b in range(14, 9, -1):
            if d & (1 << b):
                d ^= 0b10100110111 << (b - 10)
        fmt = ((fmt_val << 10) | d) ^ 0x5412
        fmt_bits = [(fmt >> i) & 1 for i in range(14, -1, -1)]
        coords1 = [(8, 0), (8, 1), (8, 2), (8, 3), (8, 4), (8, 5), (8, 7), (8, 8),
                   (7, 8), (5, 8), (4, 8), (3, 8), (2, 8), (1, 8), (0, 8)]
        coords2 = [(size - 1 - i, 8) for i in range(7)] + [(8, size - 8 + i) for i in range(8)]
        for idx, (r, c) in enumerate(coords1):
            m[r][c] = fmt_bits[idx]
        for idx, (r, c) in enumerate(coords2):
            m[r][c] = fmt_bits[idx]
        return m

    def penalty(m):
        score = 0
        for r in range(size):
            run = 1
            for c in range(1, size):
                if m[r][c] == m[r][c - 1]:
                    run += 1
                    if run == 5:
                        score += 3
                    elif run > 5:
                        score += 1
                else:
                    run = 1
        for c in range(size):
            run = 1
            for r in range(1, size):
                if m[r][c] == m[r - 1][c]:
                    run += 1
                    if run == 5:
                        score += 3
                    elif run > 5:
                        score += 1
                else:
                    run = 1
        for r in range(size - 1):
            for c in range(size - 1):
                s = m[r][c] + m[r][c + 1] + m[r + 1][c] + m[r + 1][c + 1]
                if s in (0, 4):
                    score += 3
        return score

    best = min((apply_mask(mid) for mid in range(8)), key=penalty)
    return best


def make_qr_svg(text: str) -> str:
    mat = _encode_qr_v3_m(text)
    n = len(mat)
    quiet = 3
    total = n + 2 * quiet
    rects = []
    for r in range(n):
        for c in range(n):
            if mat[r][c]:
                rects.append(f'<rect x="{c + quiet}" y="{r + quiet}" width="1" height="1"/>')
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {total} {total}" shape-rendering="crispEdges">'
        f'<rect width="{total}" height="{total}" fill="#ffffff"/>'
        f'<g fill="#090d16">{"".join(rects)}</g></svg>'
    )
