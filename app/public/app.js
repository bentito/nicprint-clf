(function () {
  'use strict';

  const INF = window.NICPrintInference;
  const isAndroidApk = typeof window.AndroidNative === 'object' && window.AndroidNative !== null;

  const VENDOR_COLORS = {
    BCM: '#38bdf8',
    RTL: '#34d399',
    MTK: '#fbbf24',
    Intel: '#a78bfa',
    QCM: '#fb7185',
  };

  const CHIP_REAL_WORLD = {
    BRCM4345C0: 'Raspberry Pi 4 / Google Nest / Embedded IoT · Broadcom Wi-Fi 5',
    BCM4345C0: 'Raspberry Pi 4 / Google Nest / Embedded IoT · Broadcom Wi-Fi 5',
    BCM4331: 'Apple MacBook Pro (2012) · Broadcom Wi-Fi 4',
    BCM4356: 'Mobile Handset / Tablet (e.g. Nexus 6) · Broadcom Wi-Fi 5',
    BCM4360: 'Apple MacBook Pro / iMac (2013–2015) · Broadcom Wi-Fi 5',
    BCM4364: 'Apple MacBook Pro / Mac (2018–2020) · Broadcom Wi-Fi 5',
    RTL8821AU: 'Compact USB / Embedded Wi-Fi Module (e.g. TP-Link / BrosTrend) · Realtek Wi-Fi 5',
    RTL8812AU: 'Dual-Band USB Wi-Fi Adapter (e.g. Linksys WUSB6300) · Realtek Wi-Fi 5',
    RTL8814AU: 'High-Power Multi-Antenna Wi-Fi Adapter (e.g. Alfa AWUS1900) · Realtek Wi-Fi 5',
    RTL8822CE: 'Desktop / Laptop PCIe Wi-Fi Card · Realtek Wi-Fi 5',
    RTL8852CE: 'Desktop / Laptop PCIe Wi-Fi 6E Card · Realtek Wi-Fi 6',
    MT6765: 'Android Smartphone SoC (e.g. Motorola G Power Helio) · MediaTek Wi-Fi 5',
    MT7612U: 'Dual-Band USB Wi-Fi Adapter (e.g. Alfa AWUS036ACM) · MediaTek Wi-Fi 5',
    MT7961: 'Wi-Fi 6 USB / Laptop Module (e.g. AWUS036AXML) · MediaTek Wi-Fi 6',
    MT7921: 'Modern Laptop M.2 Wi-Fi 6 Card · MediaTek Wi-Fi 6',
    MT7925: 'Next-Gen Laptop PCIe Wi-Fi 7 Card · MediaTek Wi-Fi 7',
    AC9560: 'Gaming / Performance Laptop (e.g. Asus ROG CNVi) · Intel Wi-Fi 5',
    AX201: 'Ultrabook Integrated Wi-Fi (e.g. Lenovo Yoga CNVi) · Intel Wi-Fi 6',
    AC8265: 'Business Laptop (e.g. Dell Latitude) · Intel Wi-Fi 5',
    AX210: 'Desktop / Laptop M.2 Wi-Fi 6E Card · Intel Wi-Fi 6',
    AC3160: 'Entry-Level Laptop M.2 Wi-Fi Card · Intel Wi-Fi 5',
    QCA9377: 'Consumer Laptop / Smart Home M.2 Module · Qualcomm Wi-Fi 5',
    QCA6174: 'Smart Home / Google Nest / Laptop Module · Qualcomm Wi-Fi 5',
    QCA9984: 'High-End Wi-Fi Router / Mesh AP (e.g. Netgear Orbi) · Qualcomm Wave 2',
    IPQ4019: 'Wi-Fi Router / Mesh Gateway SoC (e.g. Netgear Orbi) · Qualcomm Wi-Fi 5',
    WCN7850: 'Flagship Wi-Fi 7 Smartphone / Laptop (FastConnect 7800) · Qualcomm Wi-Fi 7',
  };

  const INTEL_NOTES = {
    BCM: 'Broadcom NICs cluster tightly around 80 ≤ n_min ≤ 95 (BCM4331, BCM4356, BCM4360, BCM4364), showing multi-step degradation plateaus past n_min. Paper-cited advisories tied to Broadcom chipsets include Broadpwn (CVE-2017-9417) and Kr00k (CVE-2019-15126).',
    RTL: 'Realtek NICs exhibit wider spread in n_min (from ~20 on RTL8852CE up to ~70 on RTL8814AU). Note RTL8821AU is the most challenging chipset under severe channel impairment (Positions 2 & 4).',
    MTK: 'MediaTek chipsets drop sharply near 30–45 invalid STF samples (with MT7612U sustaining ~55). Distinct sharp drop profiles separate MT6765 (SoC) from MT7921/MT7961.',
    Intel: 'Intel spans both the earliest cutoff (AC8265, n_min ≈ 5) and highest cutoff (AC9560 CNVi, n_min ≈ 125; AX210, n_min ≈ 85), making intra-vendor Intel chipsets strongly separable.',
    QCM: 'Qualcomm chips share sharp drop-offs near 25–30 (QCA9377, QCA6174, QCA9984, IPQ4019) while Wi-Fi 7 WCN7850 reaches ~55. Note QCA6174 and QCA9377 have ~0.99 cosine similarity (shared PHY design).',
  };

  const state = {
    bundle: null,
    serverOnline: false,
    activeTab: 'view-probe',
    source: 'unseen',
    pipelineMode: 'base',
    chnPos: 'pos1',
    activeVec: new Array(32).fill(1),
    activeBand: null, // { p10, p90 }
    activeGroundTruth: null, // { chip, mfr, label }
    overlayId: '',
    drawMode: false,
    simNoiseSeeds: Array.from({ length: 32 }, () => Math.random() * 2 - 1),
    compareIds: ['BRCM4345C0', 'MT6765', 'AX201'],
    atlasFilter: 'ALL',
    atlasSearch: '',
    benchTab: 'e1a',
    probe: {
      mode: 'lan',
      running: false,
      timer: null,
      p: 250,
      s: 10,
      selectedTargetIdx: 0,
      selectedLanIdx: 0,
      lanVendorFilter: 'ALL',
      expandedIp: null,
      envTargets: [],
      lanDevices: [],
      lanMeta: null,
      collected: [],
    },
    phy: {
      n: 45,
      mcs: 0,
      win: 48,
      baseSignal: null,
    },
  };

  const $ = (id) => document.getElementById(id);

  // ==================== PWA & SERVICE WORKER ====================
  let deferredPrompt = null;
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
    $('install-btn').classList.remove('hidden');
  });

  if (!isAndroidApk && 'serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  }

  $('install-btn').addEventListener('click', async () => {
    if (deferredPrompt) {
      deferredPrompt.prompt();
      await deferredPrompt.userChoice;
      deferredPrompt = null;
      $('install-btn').classList.add('hidden');
    } else {
      $('install-modal').classList.remove('hidden');
    }
  });
  $('close-install-modal').addEventListener('click', () => $('install-modal').classList.add('hidden'));
  $('install-modal').addEventListener('click', (e) => {
    if (e.target === $('install-modal')) $('install-modal').classList.add('hidden');
  });

  // Show install instructions icon in browsers unless already running as APK or standalone PWA
  setTimeout(() => {
    if (!isAndroidApk && !window.matchMedia('(display-mode: standalone)').matches) {
      $('install-btn').classList.remove('hidden');
    }
  }, 1200);

  // ==================== NAVIGATION ====================
  document.querySelectorAll('.nav-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.dataset.tab;
      state.activeTab = target;
      document.querySelectorAll('.nav-btn').forEach((b) => b.classList.toggle('active', b === btn));
      document.querySelectorAll('.tab-view').forEach((v) => v.classList.toggle('active', v.id === target));
      requestAnimationFrame(() => renderVisibleTab());
    });
  });

  window.addEventListener('resize', () => requestAnimationFrame(() => renderVisibleTab()));

  function renderVisibleTab() {
    if (!state.bundle) return;
    if (state.activeTab === 'view-identify') drawNrarChart();
    else if (state.activeTab === 'view-probe') drawProbeChart();
    else if (state.activeTab === 'view-phy') renderPhyStudio();
    else if (state.activeTab === 'view-atlas') {
      drawAtlasNMinChart();
      drawCompareChart();
    }
  }

  // ==================== CANVAS HELPER ====================
  function setupCanvas(canvas, fallbackH = 220) {
    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(280, Math.round(rect.width || canvas.parentElement.clientWidth || 340));
    const h = Math.max(120, Math.round(rect.height || fallbackH));
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    return { ctx, w, h };
  }

  // ==================== INIT & DATA LOAD ====================
  async function init() {
    try {
      const resp = await fetch('/data/nicprint_bundle.json');
      state.bundle = await resp.json();
      populateSelectors();
      initEnvTargets();
      initPhyBaseSignal();
      loadFromSource();
      renderAtlasList();
      renderBenchmarks();
      if (isAndroidApk) {
        setStatus('Android APK · Offline', 'ready');
        scanLanTargets(true);
      } else {
        await checkServerStatus();
        if (state.serverOnline) {
          scanLanTargets(true);
        } else if (!navigator.onLine) {
          setStatus('Offline Ready', 'offline');
          renderEnvTargets();
        } else {
          setStatus('Offline Ready · 51 Models', 'ready');
          renderEnvTargets();
        }
      }
    } catch (err) {
      console.error(err);
      setStatus('Load Error', 'offline');
    }
  }

  async function checkServerStatus() {
    try {
      const r = await fetch('/api/status');
      if (r.ok) {
        const d = await r.json();
        state.serverOnline = !!d.ok;
        if (state.serverOnline) setStatus('Local + Python API', 'ready');
      }
    } catch {
      state.serverOnline = false;
    }
  }

  function setStatus(text, cls) {
    const pill = $('status-pill');
    pill.textContent = text;
    pill.className = 'status-pill ' + cls;
  }

  function populateSelectors() {
    const { unseen, testbed, diffPos } = state.bundle.datasets;

    $('unseen-select').innerHTML = unseen
      .map((u, idx) => `<option value="${idx}">${u.device} · ${u.chip} (${u.mfr}, ${u.difference})</option>`)
      .join('');

    $('testbed-select').innerHTML = testbed
      .map((t, idx) => `<option value="${idx}">${t.chip} — ${t.device} (${t.mfr}, ${t.standard})</option>`)
      .join('');

    $('pos-select').innerHTML = diffPos
      .map((p, idx) => `<option value="${idx}">${p.short}: ${p.title}</option>`)
      .join('');

    updatePosDevSelect();

    $('overlay-select').innerHTML =
      '<option value="">None</option>' +
      testbed.map((t) => `<option value="${t.id}">${t.chip} (${t.mfr})</option>`).join('');
  }

  function updatePosDevSelect() {
    const posIdx = Number($('pos-select').value || 0);
    const devs = state.bundle.datasets.diffPos[posIdx].devices;
    $('pos-dev-select').innerHTML = devs
      .map((d, idx) => `<option value="${idx}">${d.device} · ${d.chip} (${d.mfr})</option>`)
      .join('');
  }

  // ==================== TAB 1: IDENTIFY & NRAR LAB ====================
  document.querySelectorAll('#source-tabs .seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.source = btn.dataset.source;
      document.querySelectorAll('#source-tabs .seg-btn').forEach((b) => b.classList.toggle('active', b === btn));
      ['unseen', 'testbed', 'diffpos', 'custom'].forEach((k) => {
        $('picker-' + k).classList.toggle('hidden', k !== state.source);
      });
      $('upload-banner').classList.add('hidden');
      if (state.source !== 'custom') setDrawMode(false);
      loadFromSource();
    });
  });

  $('unseen-select').addEventListener('change', loadFromSource);
  $('unseen-run-slider').addEventListener('input', loadFromSource);
  $('unseen-random-btn').addEventListener('click', () => {
    $('unseen-run-slider').value = String(Math.floor(Math.random() * 30));
    loadFromSource();
  });

  $('testbed-select').addEventListener('change', () => {
    state.testbedRunIdx = -1;
    loadFromSource();
  });

  $('pos-select').addEventListener('change', () => {
    updatePosDevSelect();
    loadFromSource();
  });
  $('pos-dev-select').addEventListener('change', loadFromSource);
  $('pos-run-slider').addEventListener('input', loadFromSource);
  $('pos-random-btn').addEventListener('click', () => {
    $('pos-run-slider').value = String(Math.floor(Math.random() * 30));
    loadFromSource();
  });

  ['sim-nmin', 'sim-slope', 'sim-noise'].forEach((id) => {
    $(id).addEventListener('input', () => {
      if (state.source === 'custom') loadFromSource();
    });
  });

  $('sim-randomize-btn').addEventListener('click', () => {
    state.simNoiseSeeds = Array.from({ length: 32 }, () => Math.random() * 2 - 1);
    loadFromSource();
  });

  function setDrawMode(enabled) {
    state.drawMode = enabled;
    const btn = $('sim-toggle-draw');
    btn.textContent = enabled ? 'Touch-Draw Curve: ON' : 'Touch-Draw Curve: OFF';
    btn.classList.toggle('active', enabled);
    $('nrar-canvas').classList.toggle('drawing', enabled);
  }

  $('sim-toggle-draw').addEventListener('click', () => setDrawMode(!state.drawMode));

  $('overlay-select').addEventListener('change', () => {
    state.overlayId = $('overlay-select').value;
    drawNrarChart();
  });

  document.querySelectorAll('#pipeline-tabs .seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.pipelineMode = btn.dataset.mode;
      document.querySelectorAll('#pipeline-tabs .seg-btn').forEach((b) => b.classList.toggle('active', b === btn));
      $('chn-aug-pos-row').classList.toggle('hidden', state.pipelineMode !== 'chn_aug');
      runAndRenderInference();
    });
  });

  $('chn-aug-pos').addEventListener('change', () => {
    state.chnPos = $('chn-aug-pos').value;
    runAndRenderInference();
  });

  state.testbedRunIdx = -1;

  function loadFromSource() {
    if (!state.bundle) return;
    const { unseen, testbed, diffPos } = state.bundle.datasets;

    if (state.source === 'unseen') {
      const idx = Number($('unseen-select').value || 0);
      const item = unseen[idx];
      const runIdx = Number($('unseen-run-slider').value);
      $('unseen-run-label').textContent = runIdx < 0 ? 'Mean (30 runs)' : `Capture Run #${runIdx + 1}`;
      state.activeVec = (runIdx < 0 ? item.meanProfile : item.runs[runIdx]).slice();
      state.activeBand = null;
      state.activeGroundTruth = { chip: item.chip, mfr: item.mfr, label: `${item.device} (${item.difference})` };
      $('curve-subtitle').textContent = `${item.device} · ${item.difference} · Real unseen evaluation profile`;
    } else if (state.source === 'testbed') {
      const idx = Number($('testbed-select').value || 0);
      const item = testbed[idx];
      const pillsEl = $('testbed-run-pills');
      const opts = [['Mean', -1], ...item.sampleRuns.map(([ri], j) => [`#${ri + 1}`, j])];
      pillsEl.innerHTML = opts
        .map(([lbl, val]) => `<button type="button" class="mini-btn ${state.testbedRunIdx === val ? 'active' : ''}" data-r="${val}">${lbl}</button>`)
        .join('');
      pillsEl.querySelectorAll('button').forEach((b) =>
        b.addEventListener('click', () => {
          state.testbedRunIdx = Number(b.dataset.r);
          loadFromSource();
        })
      );
      if (state.testbedRunIdx < 0) {
        $('testbed-run-label').textContent = 'Mean (100 runs + P10/P90 band)';
        state.activeVec = item.meanProfile.slice();
        state.activeBand = { p10: item.p10Profile, p90: item.p90Profile };
      } else {
        const [ri, vec] = item.sampleRuns[state.testbedRunIdx];
        $('testbed-run-label').textContent = `Capture Run #${ri + 1}`;
        state.activeVec = vec.slice();
        state.activeBand = { p10: item.p10Profile, p90: item.p90Profile };
      }
      state.activeGroundTruth = { chip: item.modelLabel, displayChip: item.chip, mfr: item.mfr, label: `${item.device} (${item.standard})` };
      $('curve-subtitle').textContent = `${item.device} · ${item.standard} · Testbed reference profile`;
    } else if (state.source === 'diffpos') {
      const posIdx = Number($('pos-select').value || 0);
      const devIdx = Number($('pos-dev-select').value || 0);
      const posObj = diffPos[posIdx];
      const item = posObj.devices[devIdx];
      const runIdx = Number($('pos-run-slider').value);
      $('pos-run-label').textContent = runIdx < 0 ? 'Mean (30 runs)' : `Capture Run #${runIdx + 1}`;
      state.activeVec = (runIdx < 0 ? item.meanProfile : item.runs[runIdx]).slice();
      state.activeBand = null;
      state.activeGroundTruth = { chip: item.chip, mfr: item.mfr, label: `${posObj.short} ${posObj.title} · ${item.device}` };
      $('curve-subtitle').textContent = `${posObj.short} (${posObj.condition}) · ${posObj.notes}`;
      // Auto-sync Channel-Aug position dropdown when viewing P1-P5
      $('chn-aug-pos').value = 'pos' + (posIdx + 1);
      state.chnPos = 'pos' + (posIdx + 1);
    } else if (state.source === 'custom') {
      const nMin = Number($('sim-nmin').value);
      const slope = Number($('sim-slope').value);
      const noise = Number($('sim-noise').value);
      $('sim-nmin-val').textContent = String(nMin);
      $('sim-slope-val').textContent = slope < 8 ? 'Sharp' : slope < 22 ? 'Medium' : 'Gradual';
      $('sim-noise-val').textContent = noise.toFixed(2);
      const nVals = state.bundle.meta.nValues;
      state.activeVec = nVals.map((n, i) => {
        const base = 1.0 / (1.0 + Math.exp((n - nMin) / (slope / 2.6)));
        const dip = state.simNoiseSeeds[i] < -0.6 ? -noise * 1.4 : state.simNoiseSeeds[i] * noise * 0.45;
        return Math.max(0, Math.min(1, Number((base + dip).toFixed(4))));
      });
      state.activeBand = null;
      state.activeGroundTruth = null;
      $('curve-subtitle').textContent = state.drawMode
        ? 'Touch-draw directly on the chart to sculpt a custom NRAR profile'
        : 'Synthetic NRAR curve with adjustable n_min cutoff, slope & multipath dips';
    }

    drawNrarChart();
    runAndRenderInference();
  }

  // ==================== FILE UPLOAD (.json / .csv / .pkl / .pcap) ====================
  $('file-upload-input').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const ext = file.name.split('.').pop().toLowerCase();
    const banner = $('upload-banner');

    try {
      let vec = null;
      let label = file.name;
      if (ext === 'json' || ext === 'csv' || ext === 'txt') {
        const text = await file.text();
        vec = parseClientVector(text, ext);
      } else {
        const fd = new FormData();
        fd.append('file', file);
        const resp = await fetch('/api/upload-capture', { method: 'POST', body: fd });
        const data = await resp.json();
        if (!resp.ok || !data.ok) throw new Error(data.error || 'Failed to parse capture on server');
        vec = data.vector;
        if (data.manufacturer) label += ` (${data.manufacturer})`;
      }
      state.activeVec = vec;
      state.activeBand = null;
      state.activeGroundTruth = null;
      banner.textContent = `Loaded custom NRAR profile from ${label} (${vec.length} features).`;
      banner.classList.remove('hidden');
      $('curve-subtitle').textContent = `Uploaded capture: ${label}`;
      drawNrarChart();
      runAndRenderInference();
    } catch (err) {
      banner.textContent = `Upload error: ${err.message}. (.json/.csv work offline; .pkl/.pcap require the local Python server.)`;
      banner.classList.remove('hidden');
    } finally {
      e.target.value = '';
    }
  });

  function parseClientVector(text, ext) {
    let nums = [];
    if (ext === 'json') {
      const parsed = JSON.parse(text);
      nums = Array.isArray(parsed) ? parsed : parsed.nrar || parsed.vector || parsed.profile;
      if (!Array.isArray(nums)) throw new Error('JSON must be an array of 32 floats or {nrar: [...]}');
    } else {
      nums = text
        .trim()
        .split(/[\s,;]+/)
        .map(Number)
        .filter((v) => !Number.isNaN(v));
    }
    if (nums.length === 33) nums = nums.slice(1); // Drop n=0 baseline if included
    if (nums.length !== 32) throw new Error(`Expected 32 NRAR values (n=5..160), got ${nums.length}`);
    return nums.map((v) => Math.max(0, Math.min(1, Number(v))));
  }

  // ==================== NRAR CHART + TOUCH SCRUB / DRAW ====================
  function drawNrarChart() {
    const canvas = $('nrar-canvas');
    const { ctx, w, h } = setupCanvas(canvas, 220);
    const pad = { l: 38, r: 14, t: 14, b: 28 };
    const pw = w - pad.l - pad.r;
    const ph = h - pad.t - pad.b;
    const xAt = (n) => pad.l + (n / 160) * pw;
    const yAt = (v) => pad.t + (1 - v) * ph;
    const nVals = state.bundle.meta.nValues;

    // Grid
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 1;
    ctx.font = '10px ui-monospace, monospace';
    ctx.fillStyle = '#64748b';
    [0, 0.25, 0.5, 0.75, 1.0].forEach((yv) => {
      const y = yAt(yv);
      ctx.beginPath();
      ctx.moveTo(pad.l, y);
      ctx.lineTo(w - pad.r, y);
      ctx.stroke();
      ctx.textAlign = 'right';
      ctx.fillText(yv.toFixed(2), pad.l - 5, y + 3);
    });
    [0, 40, 80, 120, 160].forEach((nv) => {
      const x = xAt(nv);
      ctx.beginPath();
      ctx.moveTo(x, pad.t);
      ctx.lineTo(x, h - pad.b);
      ctx.stroke();
      ctx.textAlign = 'center';
      ctx.fillText(String(nv), x, h - 10);
    });

    // 0.95 n_min threshold line
    const y95 = yAt(0.95);
    ctx.save();
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = 'rgba(251, 191, 36, 0.5)';
    ctx.beginPath();
    ctx.moveTo(pad.l, y95);
    ctx.lineTo(w - pad.r, y95);
    ctx.stroke();
    ctx.restore();

    // P10-P90 Band
    $('leg-band').classList.toggle('hidden', !state.activeBand);
    if (state.activeBand) {
      ctx.fillStyle = 'rgba(56, 189, 248, 0.16)';
      ctx.beginPath();
      nVals.forEach((n, i) => {
        const x = xAt(n), y = yAt(state.activeBand.p90[i]);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      for (let i = nVals.length - 1; i >= 0; i--) {
        ctx.lineTo(xAt(nVals[i]), yAt(state.activeBand.p10[i]));
      }
      ctx.closePath();
      ctx.fill();
    }

    // Reference Overlay
    const ov = state.bundle.datasets.testbed.find((t) => t.id === state.overlayId);
    $('leg-overlay').classList.toggle('hidden', !ov);
    if (ov) {
      ctx.save();
      ctx.setLineDash([5, 4]);
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 2;
      ctx.beginPath();
      nVals.forEach((n, i) => {
        const x = xAt(n), y = yAt(ov.meanProfile[i]);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();
      ctx.restore();
    }

    // Active Curve
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    nVals.forEach((n, i) => {
      const x = xAt(n), y = yAt(state.activeVec[i]);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();

    // Dots
    ctx.fillStyle = '#38bdf8';
    nVals.forEach((n, i) => {
      ctx.beginPath();
      ctx.arc(xAt(n), yAt(state.activeVec[i]), state.drawMode ? 3.5 : 2.3, 0, Math.PI * 2);
      ctx.fill();
    });

    // n_min marker
    const nMin = INF.computeNMin(state.activeVec, nVals);
    $('nmin-readout').textContent = nMin !== null ? String(nMin) : '>160';
    if (nMin !== null) {
      const idx = nVals.indexOf(nMin);
      const nx = xAt(nMin), ny = yAt(state.activeVec[idx]);
      ctx.strokeStyle = '#f43f5e';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(nx, ny, 5.5, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  function handleNrarPointer(e) {
    if (!state.bundle) return;
    const canvas = $('nrar-canvas');
    const rect = canvas.getBoundingClientRect();
    const pad = { l: 38, r: 14, t: 14, b: 28 };
    const pw = rect.width - pad.l - pad.r;
    const ph = rect.height - pad.t - pad.b;
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;
    const nEst = ((px - pad.l) / pw) * 160;
    const idx = Math.max(0, Math.min(31, Math.round(nEst / 5) - 1));
    const nVal = (idx + 1) * 5;

    if (state.drawMode && (e.buttons === 1 || e.pointerType === 'touch')) {
      const v = Math.max(0, Math.min(1, 1 - (py - pad.t) / ph));
      state.activeVec[idx] = Number(v.toFixed(4));
      drawNrarChart();
      runAndRenderInference();
    }

    const tip = $('nrar-tooltip');
    tip.textContent = `n=${nVal}  NRAR=${state.activeVec[idx].toFixed(3)}`;
    tip.classList.remove('hidden');
  }

  const nrarCanvas = $('nrar-canvas');
  nrarCanvas.addEventListener('pointerdown', (e) => {
    if (state.drawMode) nrarCanvas.setPointerCapture(e.pointerId);
    handleNrarPointer(e);
  });
  nrarCanvas.addEventListener('pointermove', (e) => {
    if (e.buttons === 1 || e.pointerType === 'mouse' || state.drawMode) handleNrarPointer(e);
  });
  nrarCanvas.addEventListener('pointerleave', () => $('nrar-tooltip').classList.add('hidden'));

  // ==================== INFERENCE & RESULTS RENDERING ====================
  function displayChipName(lbl) {
    return lbl === 'BRCM4345C0' ? 'BCM4345C0' : lbl;
  }

  function sameChip(a, b) {
    const norm = (s) => (s === 'BRCM4345C0' ? 'BCM4345C0' : s);
    return norm(a) === norm(b);
  }

  function runAndRenderInference() {
    if (!state.bundle) return;
    const t0 = performance.now();
    const res = INF.runPipeline(state.bundle, state.activeVec, state.pipelineMode, state.chnPos);
    const elapsed = performance.now() - t0;
    $('infer-time-badge').textContent = `${elapsed.toFixed(1)} ms`;

    const ensChip = res.chipEnsemble.ranked[0];
    const ensMfr = res.mode === 'two_stage' ? res.routedMfr : res.mfrEnsemble.ranked[0].label;
    const mfrConf = res.mfrEnsemble.probMap[ensMfr] || 0;

    $('verdict-eyebrow').textContent =
      res.mode === 'two_stage'
        ? `TWO-STAGE SOFT VOTE (ROUTED → ${ensMfr} @ ${(mfrConf * 100).toFixed(0)}%)`
        : res.mode === 'chn_aug'
          ? `CHANNEL-AUGMENTED ENSEMBLE (${state.chnPos.toUpperCase()})`
          : 'BASE ENSEMBLE CONSENSUS (SVM + RF + LR)';

    const mfrPill = $('verdict-mfr-pill');
    mfrPill.textContent = ensMfr;
    mfrPill.className = `vendor-pill vendor-${ensMfr}`;

    $('verdict-chip').textContent = displayChipName(ensChip.label);
    const refEntry = state.bundle.datasets.testbed.find((t) => sameChip(t.chip, ensChip.label));
    const rwDesc = CHIP_REAL_WORLD[ensChip.label] || CHIP_REAL_WORLD[displayChipName(ensChip.label)];
    $('verdict-sub').textContent = rwDesc
      ? rwDesc
      : refEntry
        ? `${state.bundle.meta.mfrFullNames[ensMfr]} · ${refEntry.standard} · e.g. ${refEntry.device}`
        : `${state.bundle.meta.mfrFullNames[ensMfr] || ensMfr}`;

    $('verdict-conf').textContent = `${(ensChip.prob * 100).toFixed(0)}%`;

    // Ground truth badge
    const truthEl = $('verdict-truth-row');
    if (state.activeGroundTruth) {
      const chipOk = sameChip(ensChip.label, state.activeGroundTruth.chip);
      const mfrOk = ensMfr === state.activeGroundTruth.mfr;
      truthEl.innerHTML = `
        <span>Truth: <strong>${displayChipName(state.activeGroundTruth.chip)}</strong> (${state.activeGroundTruth.mfr})</span>
        <span class="${chipOk ? 'match-ok' : mfrOk ? 'match-ok' : 'match-miss'}">
          ${chipOk ? '✓ Exact Chip Match' : mfrOk ? '~ Vendor Match Only' : '✕ Misclassified'}
        </span>`;
      truthEl.classList.remove('hidden');
    } else {
      truthEl.classList.add('hidden');
    }

    // Top-2 shortlist
    $('top2-row').innerHTML = res.chipEnsemble.ranked
      .slice(0, 3)
      .map(
        (r, i) =>
          `<span class="shortlist-pill">#${i + 1} ${displayChipName(r.label)} ${(r.prob * 100).toFixed(1)}%</span>`
      )
      .join('');

    // Per-classifier cards
    $('clf-grid').innerHTML = INF.CLF_KEYS.map((k) => {
      const c = res.chip[k];
      const m = res.mfr[k];
      const top3 = c.ranked.slice(0, 3);
      return `
        <div class="clf-card">
          <div class="clf-head">
            <span class="clf-name">${INF.CLF_NAMES[k]}</span>
            <span class="clf-mfr">Mfr: <strong>${m.label}</strong> (${(m.probMap[m.label] * 100).toFixed(0)}%)</span>
          </div>
          ${top3
            .map(
              (item) => `
              <div class="prob-row">
                <div class="prob-labels">
                  <span>${displayChipName(item.label)}</span>
                  <span>${(item.prob * 100).toFixed(1)}%</span>
                </div>
                <div class="prob-bar-bg">
                  <div class="prob-bar-fill" style="width:${Math.max(2, item.prob * 100).toFixed(1)}%"></div>
                </div>
              </div>`
            )
            .join('')}
        </div>`;
    }).join('');

    // Recon & Intel Card
    $('intel-gen').textContent = refEntry ? refEntry.standard : 'Unknown Gen';
    const note = INTEL_NOTES[ensMfr] || '';
    const extraAlert =
      ensChip.label === 'QCA6174' || ensChip.label === 'QCA9377'
        ? `<div class="intel-alert">Shared PHY Alert: QCA6174 and QCA9377 exhibit 0.99 NRAR cosine similarity (Appendix A); verify host form factor before targeting.</div>`
        : ensChip.label === 'RTL8821AU'
          ? `<div class="intel-alert">NLOS Caution: RTL8821AU recall drops under aluminum/extended NLOS (Sec. VIII); use 2-stage voting or SVM for strongest robustness.</div>`
          : '';
    $('intel-body').innerHTML = `
      <p>${note}</p>
      ${extraAlert}
      <p class="muted">Active defenses (Sec. X): host OSes do not see malformed-STF frames; detection requires channel-level monitoring for systematic <span class="mono">n</span> sweeps.</p>
    `;
  }

  // ==================== TAB 2: ACTIVE PROBE CONTROLLER ====================
  function initEnvTargets() {
    const unseen = state.bundle.datasets.unseen;
    const macPrefixes = ['A4:83:E7', '00:C0:CA', '88:C9:E8', 'F4:8C:50', '02:7A:91'];
    state.probe.envTargets = unseen.map((u, idx) => ({
      idx,
      mac: `${macPrefixes[idx]}:${(10 + idx * 17).toString(16).toUpperCase().padStart(2, '0')}:${(42 + idx * 11).toString(16).toUpperCase().padStart(2, '0')}:0${idx + 1}`,
      ssid: idx % 2 === 0 ? 'Campus-WPA3' : 'Randomized-Client',
      rssi: -42 - idx * 6,
      dataset: u,
    }));
  }

  function getRealWorldDeviceInterpretation(d) {
    const v = (d.vendor || '').toLowerCase();
    if (d.isSelf) {
      return {
        headline: d.isRandomizedMac ? 'This Android Phone (Randomized MAC)' : 'This Device',
        summary: d.statusKind === 'identified'
          ? `Identified as ${d.nicMfrFull} ${d.nicChip} (${CHIP_REAL_WORLD[d.nicChip] || d.nicStd})`
          : 'This phone hides its hardware OUI using Wi-Fi MAC randomization. Over-the-air AntSDR STF probing can identify its underlying silicon.',
      };
    }
    if (d.isGateway) {
      return {
        headline: 'Wi-Fi Router / LAN Gateway',
        summary: d.statusKind === 'identified'
          ? `Likely a ${d.vendor.replace(' (Router)', '')} router or mesh AP powered by ${d.nicMfrFull} ${d.nicChip} (${d.nicStd}).`
          : `Primary network gateway (${d.vendor}).`,
      };
    }
    if (d.statusKind === 'identified') {
      let likelyRole = `${d.vendor} Wi-Fi Device`;
      if (v.includes('apple')) likelyRole = 'Apple MacBook / Mac (Broadcom Wi-Fi)';
      else if (v.includes('google')) likelyRole = 'Google Nest / Chromecast / Smart Home';
      else if (v.includes('tp-link') || v.includes('tplink')) likelyRole = 'TP-Link Wi-Fi Adapter / Smart Device';
      else if (v.includes('raspberry')) likelyRole = 'Raspberry Pi Single-Board Computer';
      else if (v.includes('intel')) likelyRole = 'Laptop / PC with Intel Wi-Fi Card';
      else if (v.includes('motorola')) likelyRole = 'Motorola Android Device';
      else if (v.includes('netgear')) likelyRole = 'Netgear Orbi / Mesh Router';
      else if (v.includes('asus')) likelyRole = 'ASUS Laptop / Router';
      else if (v.includes('alfa')) likelyRole = 'Alfa Networks USB Wi-Fi Adapter';

      return {
        headline: likelyRole,
        summary: `${d.nicMfrFull} ${d.nicChip} · ${CHIP_REAL_WORLD[d.nicChip] || d.nicStd} (from OUI ${d.oui})`,
      };
    }
    if (d.isRandomizedMac) {
      return {
        headline: 'Private Phone / Laptop (Randomized MAC)',
        summary: `MAC ${d.mac} is locally administered (OUI masked). Requires AntSDR malformed-STF probing to identify its Wi-Fi silicon over the air.`,
      };
    }
    if (v.includes('honhai')) {
      return {
        headline: 'Foxconn / Hon Hai OEM Smart Device',
        summary: `Manufactured by Hon Hai / Foxconn (OUI ${d.oui} — common in Apple, PlayStation, Roku, or Dell hardware). Requires AntSDR STF probe to pinpoint chipset.`,
      };
    }
    return {
      headline: d.vendor || 'Wi-Fi LAN Host',
      summary: d.mac
        ? `Hardware OUI ${d.oui} is outside the 25-NIC reference table; requires AntSDR STF probing to fingerprint its PHY baseband.`
        : 'MAC address hidden by Android OS restrictions; connect LAN ARP bridge or AntSDR rig for chipset attribution.',
    };
  }

  function enrichLanDevice(d) {
    const testbed = state.bundle.datasets.testbed;
    const chipId = d.suggestedChip;
    let ref = chipId ? testbed.find((t) => t.id === chipId || t.chip === chipId) : null;
    if (ref) {
      const vec = d.nrar || ref.meanProfile;
      const res = INF.runPipeline(state.bundle, vec, 'two_stage');
      const top1 = res.chipEnsemble.ranked[0];
      const top2 = res.chipEnsemble.ranked[1];
      const base = {
        ...d,
        nicMfr: res.routedMfr,
        nicMfrFull: state.bundle.meta.mfrFullNames[res.routedMfr] || res.routedMfr,
        nicChip: displayChipName(top1.label),
        nicConf: top1.prob,
        nicTop2: top2 ? `${displayChipName(top2.label)} (${(top2.prob * 100).toFixed(0)}%)` : '',
        nicStd: ref.standard,
        nicNMin: ref.nMin,
        nrar: vec,
        clfRes: res,
        statusKind: 'identified',
      };
      base.rw = getRealWorldDeviceInterpretation(base);
      return base;
    }
    const base = {
      ...d,
      nicMfr: d.isRandomizedMac ? 'RANDOMIZED' : 'UNKNOWN',
      nicMfrFull: d.isRandomizedMac ? 'Randomized MAC (Needs AntSDR)' : 'Unmapped OUI',
      nicChip: d.isRandomizedMac ? 'Hidden behind LAA MAC' : (d.vendor || 'Unknown Silicon'),
      nicConf: null,
      nicStd: null,
      nicNMin: null,
      nrar: null,
      clfRes: null,
      statusKind: d.isRandomizedMac ? 'randomized' : 'unknown',
    };
    base.rw = getRealWorldDeviceInterpretation(base);
    return base;
  }

  function applyLanScanResult(data) {
    if (!data || !data.ok) {
      $('lan-subnet-msg').textContent = (data && data.error) || 'LAN scan returned no results.';
      return;
    }
    state.probe.lanMeta = data;
    state.probe.lanDevices = (data.devices || []).map(enrichLanDevice);
    state.probe.selectedLanIdx = 0;
    state.probe.lanVendorFilter = 'ALL';
    const subLabel = data.subnet || data.localIp || 'Local Wi-Fi';
    $('lan-subnet-msg').textContent = `${subLabel} · ${state.probe.lanDevices.length} active host(s)` + (data.localIp ? ` · This device: ${data.localIp}` : '');
    if (state.probe.lanDevices.length > 0 && state.probe.mode === 'lan') {
      const first = state.probe.lanDevices[0];
      $('probe-ip-input').value = first.ip || '';
      $('probe-mac-input').value = first.mac || '';
    }
    renderLanSummary();
    renderEnvTargets();
  }

  function renderLanSummary() {
    const devs = state.probe.lanDevices;
    const barEl = $('lan-vendor-bar');
    const pillsEl = $('lan-vendor-filters');
    const bannerEl = $('lan-insight-banner');

    if (!devs.length) {
      barEl.innerHTML = '';
      pillsEl.innerHTML = '';
      bannerEl.classList.add('hidden');
      return;
    }

    const counts = { BCM: 0, QCM: 0, RTL: 0, MTK: 0, Intel: 0, RANDOMIZED: 0, UNKNOWN: 0 };
    devs.forEach((d) => {
      counts[d.nicMfr] = (counts[d.nicMfr] || 0) + 1;
    });

    const order = ['BCM', 'QCM', 'RTL', 'MTK', 'Intel', 'RANDOMIZED', 'UNKNOWN'];
    const colors = {
      BCM: '#38bdf8',
      QCM: '#fb7185',
      RTL: '#34d399',
      MTK: '#fbbf24',
      Intel: '#a78bfa',
      RANDOMIZED: '#f59e0b',
      UNKNOWN: '#64748b',
    };
    const labels = {
      BCM: 'Broadcom',
      QCM: 'Qualcomm',
      RTL: 'Realtek',
      MTK: 'MediaTek',
      Intel: 'Intel',
      RANDOMIZED: 'Randomized MAC',
      UNKNOWN: 'Unknown OUI',
    };

    barEl.innerHTML = order
      .filter((k) => counts[k] > 0)
      .map((k) => `<div class="vendor-dist-seg" style="width:${(counts[k] / devs.length) * 100}%;background:${colors[k]}" title="${labels[k]}: ${counts[k]}"></div>`)
      .join('');

    const filterBtns = [`<button type="button" class="filter-pill ${state.probe.lanVendorFilter === 'ALL' ? 'active' : ''}" data-vf="ALL">All (${devs.length})</button>`];
    order.forEach((k) => {
      if (counts[k] > 0) {
        filterBtns.push(`<button type="button" class="filter-pill ${state.probe.lanVendorFilter === k ? 'active' : ''}" data-vf="${k}">${labels[k]} (${counts[k]})</button>`);
      }
    });
    pillsEl.innerHTML = filterBtns.join('');
    pillsEl.querySelectorAll('.filter-pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.probe.lanVendorFilter = btn.dataset.vf;
        renderLanSummary();
        renderEnvTargets();
      });
    });

    const identifiedCount = devs.filter((d) => d.statusKind === 'identified').length;
    const randCount = counts.RANDOMIZED || 0;
    const arpNote = state.probe.lanMeta && state.probe.lanMeta.arpBridgeUsed === false && !devs.some((d) => d.mac)
      ? 'Android blocked /proc/net/arp MAC reading; run server.py on LAN to automatically bridge ARP MACs.'
      : `Identified Wi-Fi silicon for ${identifiedCount}/${devs.length} LAN host(s) via IEEE OUI + NICPrint profiles` +
        (randCount > 0 ? `; ${randCount} host(s) use randomized MACs (requires AntSDR STF probe to unmask).` : '.');
    bannerEl.textContent = arpNote;
    bannerEl.classList.remove('hidden');
  }

  window.__onAndroidLanScan = function (jsonStr) {
    try {
      const data = typeof jsonStr === 'string' ? JSON.parse(jsonStr) : jsonStr;
      $('scan-env-btn').disabled = false;
      $('scan-env-btn').textContent = 'Scan LAN';
      applyLanScanResult(data);
    } catch (err) {
      $('lan-subnet-msg').textContent = 'Native LAN scan parse error: ' + err.message;
    }
  };

  async function scanLanTargets(sweep = true) {
    $('scan-env-btn').disabled = true;
    $('scan-env-btn').textContent = 'Scanning…';
    $('lan-subnet-msg').textContent = 'Scanning local Wi-Fi /24 subnet…';
    if (isAndroidApk) {
      try {
        window.AndroidNative.startLanScan();
      } catch (err) {
        $('scan-env-btn').disabled = false;
        $('scan-env-btn').textContent = 'Scan LAN';
        $('lan-subnet-msg').textContent = 'Android LAN scan failed: ' + err.message;
      }
      return;
    }
    try {
      const resp = await fetch('/api/lan-scan?sweep=' + (sweep ? '1' : '0'));
      const data = await resp.json();
      applyLanScanResult(data);
    } catch (err) {
      $('lan-subnet-msg').textContent = 'LAN scan requires Android APK or local Python server. Open Advanced below for Simulated AntSDR.';
      renderEnvTargets();
    } finally {
      $('scan-env-btn').disabled = false;
      $('scan-env-btn').textContent = 'Scan LAN';
    }
  }

  function renderEnvTargets() {
    if (state.probe.mode === 'lan') {
      const filtered = state.probe.lanDevices.filter((d) =>
        state.probe.lanVendorFilter === 'ALL' ? true : d.nicMfr === state.probe.lanVendorFilter
      );
      if (!filtered.length) {
        $('env-targets-list').innerHTML = `<div class="hint-text">No LAN hosts match this filter. Tap <strong>Scan LAN</strong> while connected to Wi-Fi.</div>`;
        return;
      }
      $('env-targets-list').innerHTML = filtered
        .map((d) => {
          const isExp = state.probe.expandedIp === d.ip;
          const mfrPill =
            d.statusKind === 'identified'
              ? `<span class="vendor-pill vendor-${d.nicMfr}">${d.nicMfrFull}</span>`
              : d.statusKind === 'randomized'
                ? `<span class="badge-rand">Randomized MAC</span>`
                : `<span class="badge-unknown">Unknown OUI</span>`;
          const rightBadge =
            d.nicConf != null
              ? `<span class="badge-pill mono" style="color:var(--success)">${(d.nicConf * 100).toFixed(0)}%</span>`
              : d.rttMs != null
                ? `<span class="badge-pill mono">${d.rttMs} ms</span>`
                : '';

          const insightLine = d.rw ? d.rw.summary : '';

          const tags = [];
          if (d.isGateway) tags.push('Gateway');
          if (d.isSelf) tags.push('This Device');
          if (d.rttMs != null) tags.push(`${d.rttMs} ms RTT`);
          if (d.openPorts && d.openPorts.length) tags.push(`Ports: ${d.openPorts.join(',')}`);

          let drawerHtml = '';
          if (isExp) {
            if (d.clfRes) {
              const svm = d.clfRes.chip.svm;
              const rf = d.clfRes.chip.rf;
              const lr = d.clfRes.chip.lr;
              drawerHtml = `
                <div class="lan-dev-drawer">
                  <div class="hint-text" style="margin:0">
                    <strong>Scientific Evidence (2-Stage Ensemble):</strong> SVM ${displayChipName(svm.label)} (${(svm.probMap[svm.label] * 100).toFixed(0)}%) ·
                    RF ${displayChipName(rf.label)} (${(rf.probMap[rf.label] * 100).toFixed(0)}%) ·
                    LR ${displayChipName(lr.label)} (${(lr.probMap[lr.label] * 100).toFixed(0)}%)
                  </div>
                  <div class="hint-text" style="margin:0">Top-2 Chipsets: ${d.nicChip} · ${d.nicTop2} · <span class="mono">n_min=${d.nicNMin ?? '>160'}</span></div>
                  <div class="sim-btn-row">
                    <button type="button" class="mini-btn accent" data-inspect-ip="${d.ip}">View Scientific NRAR Curve →</button>
                    <button type="button" class="mini-btn" data-probe-ip="${d.ip}">Measure Live RTT</button>
                  </div>
                </div>`;
            } else {
              drawerHtml = `
                <div class="lan-dev-drawer">
                  <div class="hint-text" style="margin:0">OUI identification is unavailable because this MAC is ${d.isRandomizedMac ? 'randomized' : 'unmapped'}. An AntSDR E200 rig can probe its PHY STF tolerance over the air, or you can run a simulated STF probe below.</div>
                  <div class="sim-btn-row">
                    <button type="button" class="mini-btn accent" data-sim-unmask="${d.ip}">Simulate AntSDR Probe</button>
                    <button type="button" class="mini-btn" data-probe-ip="${d.ip}">Measure Live RTT</button>
                  </div>
                </div>`;
            }
          }

          return `
            <div class="lan-dev-card ${isExp ? 'expanded' : ''}" data-ip="${d.ip}">
              <div class="lan-dev-top">
                <div class="lan-dev-left">
                  ${mfrPill}
                  <span class="lan-chip-name">${d.rw ? d.rw.headline : d.nicChip}</span>
                </div>
                ${rightBadge}
              </div>
              <div class="lan-dev-sub">${insightLine}</div>
              <div class="lan-dev-meta">
                <span class="mono">${d.ip}</span>
                ${d.mac ? `<span class="mono">${d.mac}</span>` : ''}
                ${tags.map((t) => `<span>· ${t}</span>`).join('')}
              </div>
              ${drawerHtml}
            </div>`;
        })
        .join('');

      $('env-targets-list').querySelectorAll('.lan-dev-card').forEach((card) => {
        card.addEventListener('click', (e) => {
          if (e.target.closest('button')) return;
          const ip = card.dataset.ip;
          state.probe.expandedIp = state.probe.expandedIp === ip ? null : ip;
          const idx = state.probe.lanDevices.findIndex((d) => d.ip === ip);
          if (idx >= 0) {
            state.probe.selectedLanIdx = idx;
            const dev = state.probe.lanDevices[idx];
            $('probe-ip-input').value = dev.ip || '';
            $('probe-mac-input').value = dev.mac || '';
          }
          renderEnvTargets();
        });
      });

      $('env-targets-list').querySelectorAll('button[data-inspect-ip]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const dev = state.probe.lanDevices.find((d) => d.ip === btn.dataset.inspectIp);
          if (dev && dev.nrar) {
            state.activeVec = dev.nrar.slice();
            state.activeBand = null;
            state.activeGroundTruth = { chip: dev.suggestedChip, mfr: dev.nicMfr, label: `${dev.ip} (${dev.vendor})` };
            $('curve-subtitle').textContent = `${dev.ip} · ${dev.vendor} → ${dev.nicChip}`;
            document.querySelector('.nav-btn[data-tab="view-identify"]').click();
            runAndRenderInference();
          }
        });
      });

      $('env-targets-list').querySelectorAll('button[data-probe-ip]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const dev = state.probe.lanDevices.find((d) => d.ip === btn.dataset.probeIp);
          if (dev) {
            $('probe-ip-input').value = dev.ip || '';
            $('probe-mac-input').value = dev.mac || '';
            $('advanced-probe-details').open = true;
            document.querySelector('#probe-source-tabs .seg-btn[data-probe-mode="lan"]').click();
            runLanProbe();
          }
        });
      });

      $('env-targets-list').querySelectorAll('button[data-sim-unmask]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const dev = state.probe.lanDevices.find((d) => d.ip === btn.dataset.simUnmask);
          if (dev) {
            $('probe-mac-input').value = dev.mac || '56:4B:05:72:C6:C0';
            $('advanced-probe-details').open = true;
            document.querySelector('#probe-source-tabs .seg-btn[data-probe-mode="sim"]').click();
            startProbeSweep();
          }
        });
      });
      return;
    }

    $('env-targets-list').innerHTML = state.probe.envTargets
      .map(
        (t, i) => `
      <div class="target-item ${state.probe.selectedTargetIdx === i ? 'selected' : ''}" data-idx="${i}">
        <div>
          <div class="target-mac">${t.mac}</div>
          <div class="target-meta">${t.ssid} · ${t.rssi} dBm · (Hidden Sim Truth: ${t.dataset.chip})</div>
        </div>
        <span class="mini-btn">${state.probe.selectedTargetIdx === i ? 'Selected' : 'Target'}</span>
      </div>`
      )
      .join('');
    $('env-targets-list').querySelectorAll('.target-item').forEach((el) => {
      el.addEventListener('click', () => {
        state.probe.selectedTargetIdx = Number(el.dataset.idx);
        $('probe-mac-input').value = state.probe.envTargets[state.probe.selectedTargetIdx].mac;
        renderEnvTargets();
      });
    });
  }

  $('scan-env-btn').addEventListener('click', () => {
    if (state.probe.mode !== 'lan') {
      document.querySelector('#probe-source-tabs .seg-btn[data-probe-mode="lan"]').click();
      return;
    }
    scanLanTargets(true);
  });

  document.querySelectorAll('#probe-source-tabs .seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.probe.mode = btn.dataset.probeMode;
      document.querySelectorAll('#probe-source-tabs .seg-btn').forEach((b) => b.classList.toggle('active', b === btn));
      $('lan-info-panel').classList.toggle('hidden', state.probe.mode !== 'lan');
      $('probe-ip-row').classList.toggle('hidden', state.probe.mode !== 'lan');
      $('remote-rig-panel').classList.toggle('hidden', state.probe.mode !== 'remote');
      $('probe-mode-badge').textContent =
        state.probe.mode === 'lan' ? 'Live Local LAN' : state.probe.mode === 'sim' ? 'Simulated AntSDR' : 'Remote Rig';
      if (state.probe.mode === 'lan' && !state.probe.lanDevices.length) {
        scanLanTargets(true);
      } else {
        renderEnvTargets();
      }
    });
  });

  $('rig-ping-btn').addEventListener('click', async () => {
    const url = $('rig-url-input').value.replace(/\/+$/, '');
    const msg = $('rig-status-msg');
    msg.textContent = 'Pinging probe controller…';
    try {
      const r = await fetch(url + '/api/status');
      const d = await r.json();
      msg.textContent = `Connected: ${d.status || 'OK'} (${d.hardware || 'Controller ready'})`;
    } catch (err) {
      msg.textContent = `Unreachable (${err.message}). Verify USB-C RNDIS / LAN connection or switch to Simulated AntSDR mode.`;
    }
  });

  document.querySelectorAll('#budget-tabs .seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.probe.p = Number(btn.dataset.p);
      state.probe.s = Number(btn.dataset.s);
      document.querySelectorAll('#budget-tabs .seg-btn').forEach((b) => b.classList.toggle('active', b === btn));
    });
  });

  $('start-probe-btn').addEventListener('click', () => {
    if (state.probe.running) return;
    if (state.probe.mode === 'remote') {
      runRemoteProbe();
    } else if (state.probe.mode === 'lan') {
      runLanProbe();
    } else {
      startProbeSweep();
    }
  });
  $('stop-probe-btn').addEventListener('click', () => stopProbeSweep(true));

  function buildLanHybridVector(lanStats, macOrIp, suggestedChip) {
    if (!suggestedChip) return null;
    const testbed = state.bundle.datasets.testbed;
    const ref = testbed.find((t) => t.id === suggestedChip || t.chip === suggestedChip);
    if (!ref) return null;
    const lossFrac = Math.min(0.35, (lanStats.lossPct || 0) / 100.0);
    const rttMs = lanStats.avgRttMs != null ? lanStats.avgRttMs : 8.0;
    const jitterScale = Math.min(0.06, Math.max(0.005, rttMs / 1000.0));
    let seed = 0;
    for (let i = 0; i < macOrIp.length; i++) seed += macOrIp.charCodeAt(i);
    return ref.meanProfile.map((val, idx) => {
      const wobble = ((((seed * (idx + 7)) % 19) - 9) / 9.0) * jitterScale;
      return Number(Math.max(0, Math.min(1, val * (1 - lossFrac * 0.5) + wobble)).toFixed(4));
    });
  }

  function showLanRttOnlyResult(ip, lanStats) {
    $('probe-progress-bar').style.width = '100%';
    $('probe-progress-badge').textContent = 'RTT Complete';
    $('telem-n').textContent = 'LAN RTT';
    $('telem-tx').textContent = String(lanStats.tx);
    $('telem-acks').textContent = String(lanStats.rx);
    $('telem-nrar').textContent = lanStats.avgRttMs != null ? `${lanStats.avgRttMs}ms` : 'n/a';
    const el = $('probe-live-verdict');
    el.innerHTML = `
      <div class="verdict-top">
        <div>
          <div class="verdict-eyebrow">LAN REACHABILITY · ${ip}</div>
          <div class="verdict-main">
            <span class="badge-unknown">OUI Unmapped / Randomized</span>
            <span class="verdict-chip">${lanStats.reachable ? 'Host Reachable' : 'Unreachable'}</span>
          </div>
          <div class="verdict-sub">${lanStats.rx}/${lanStats.tx} probes succeeded · avg RTT ${lanStats.avgRttMs ?? 'n/a'} ms. Commodity Wi-Fi cannot extract STF signatures; use AntSDR E200 or Sim AntSDR.</div>
        </div>
      </div>`;
    el.classList.remove('hidden');
  }

  function animateLanProbeSweep(vec32, lanStats, labelText) {
    const { s } = state.probe;
    const steps = [];
    for (let n = 0; n <= 160; n += s) steps.push(n);

    state.probe.running = true;
    state.probe.collected = [];
    $('start-probe-btn').classList.add('hidden');
    $('stop-probe-btn').classList.remove('hidden');
    $('probe-live-verdict').classList.add('hidden');

    let stepIdx = 0;
    state.probe.timer = setInterval(() => {
      const n = steps[stepIdx];
      const nrar = n === 0 ? 1.0 : vec32[Math.min(31, Math.floor((n - 1) / 5))];
      if (n > 0) state.probe.collected.push({ n, nrar });

      const pct = Math.round(((stepIdx + 1) / steps.length) * 100);
      $('probe-progress-bar').style.width = pct + '%';
      $('probe-progress-badge').textContent = `${pct}% · n=${n}`;
      $('telem-n').textContent = String(n);
      $('telem-tx').textContent = `${lanStats.tx} RTT`;
      $('telem-acks').textContent = `${lanStats.rx} OK`;
      $('telem-nrar').textContent = nrar.toFixed(3);
      drawProbeChart();

      stepIdx++;
      if (stepIdx >= steps.length) {
        stopProbeSweep(false);
        finalizeProbeClassification({ customLabel: labelText, lanStats, vec32 });
      }
    }, 55);
  }

  window.__onAndroidLanProbe = function (jsonStr) {
    try {
      const data = typeof jsonStr === 'string' ? JSON.parse(jsonStr) : jsonStr;
      if (!data.ok) {
        $('probe-progress-badge').textContent = 'Probe Error';
        $('lan-subnet-msg').textContent = data.error || 'Native LAN probe failed.';
        return;
      }
      const dev = state.probe.lanDevices.find((d) => d.ip === data.ip) || state.probe.lanDevices[state.probe.selectedLanIdx];
      const rttTxt = data.lanStats.avgRttMs != null ? `${data.lanStats.avgRttMs} ms` : 'timeout';
      $('lan-subnet-msg').textContent = `LAN RTT (${data.ip}): ${data.lanStats.rx}/${data.lanStats.tx} reachable · avg ${rttTxt}`;
      const vec32 = buildLanHybridVector(data.lanStats, data.mac || data.ip, dev && dev.suggestedChip);
      if (!vec32) {
        showLanRttOnlyResult(data.ip, data.lanStats);
        return;
      }
      animateLanProbeSweep(vec32, data.lanStats, `LAN Host ${data.ip}`);
    } catch (err) {
      $('lan-subnet-msg').textContent = 'Native probe callback error: ' + err.message;
    }
  };

  async function runLanProbe() {
    const ip = $('probe-ip-input').value.trim();
    const mac = $('probe-mac-input').value.trim();
    if (!ip) {
      $('lan-subnet-msg').textContent = 'Select a LAN device or enter a valid target IP.';
      return;
    }
    $('probe-progress-badge').textContent = 'Pinging LAN…';
    if (isAndroidApk) {
      try {
        window.AndroidNative.startLanProbe(ip, mac, state.probe.p, state.probe.s);
      } catch (err) {
        $('lan-subnet-msg').textContent = 'Android LAN probe error: ' + err.message;
      }
      return;
    }
    try {
      const resp = await fetch('/api/lan-probe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ip, mac, p: state.probe.p, s: state.probe.s }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.ok) throw new Error(data.error || `HTTP ${resp.status}`);
      const rttTxt = data.lanStats.avgRttMs != null ? `${data.lanStats.avgRttMs} ms` : 'n/a';
      $('lan-subnet-msg').textContent = `LAN RTT (${data.ip}): ${data.lanStats.rx}/${data.lanStats.tx} replies · avg ${rttTxt}`;
      if (!data.nrar) {
        showLanRttOnlyResult(data.ip, data.lanStats);
        return;
      }
      animateLanProbeSweep(data.nrar, data.lanStats, `LAN Host ${data.ip}`);
    } catch (err) {
      $('probe-progress-badge').textContent = 'Error';
      $('lan-subnet-msg').textContent = `LAN probe failed: ${err.message}.`;
    }
  }

  async function runRemoteProbe() {
    const url = $('rig-url-input').value.replace(/\/+$/, '');
    const msg = $('rig-status-msg');
    msg.textContent = 'Sending STF sweep request to remote probe rig…';
    try {
      const resp = await fetch(url + '/api/probe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          targetMac: $('probe-mac-input').value.trim(),
          channel: Number($('probe-channel-select').value),
          p: state.probe.p,
          s: state.probe.s,
        }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.ok) {
        throw new Error(data.error || `HTTP ${resp.status}`);
      }
      state.probe.collected = data.nrar.map((v, i) => ({ n: (i + 1) * 5, nrar: v }));
      drawProbeChart();
      finalizeProbeClassification(null);
      msg.textContent = 'Remote probe completed.';
    } catch (err) {
      msg.textContent = `Remote probe failed: ${err.message}. Ensure an AntSDR E200 + monitor-mode receptor rig is exposing /api/probe, or switch to Simulated AntSDR.`;
    }
  }

  function stopProbeSweep(aborted = false) {
    if (state.probe.timer) clearInterval(state.probe.timer);
    state.probe.timer = null;
    state.probe.running = false;
    $('start-probe-btn').classList.remove('hidden');
    $('stop-probe-btn').classList.add('hidden');
    $('probe-progress-badge').textContent = aborted ? 'Aborted' : 'Complete';
  }

  function startProbeSweep() {
    const target = state.probe.envTargets[state.probe.selectedTargetIdx];
    const randomRun = target.dataset.runs[Math.floor(Math.random() * target.dataset.runs.length)];
    const { p, s } = state.probe;
    const steps = [];
    for (let n = 0; n <= 160; n += s) steps.push(n);

    state.probe.running = true;
    state.probe.collected = [];
    $('start-probe-btn').classList.add('hidden');
    $('stop-probe-btn').classList.remove('hidden');
    $('probe-live-verdict').classList.add('hidden');

    let stepIdx = 0;
    let totalTx = 0;
    let totalAcks = 0;
    const baseRar0 = 0.96 + Math.random() * 0.03;

    state.probe.timer = setInterval(() => {
      const n = steps[stepIdx];
      let targetNrar = 1.0;
      if (n > 0) {
        const vecIdx = Math.min(31, Math.floor((n - 1) / 5));
        targetNrar = randomRun[vecIdx];
      }
      // Simulate binomial polite-ACK counts around RAR(n) = RAR(0) * NRAR(n)
      const pAck = Math.max(0, Math.min(1, baseRar0 * targetNrar));
      const jitter = (Math.random() - 0.5) * (2 / Math.sqrt(p));
      const acks = Math.max(0, Math.min(p, Math.round(p * Math.max(0, Math.min(1, pAck + jitter)))));
      const rar0Est = stepIdx === 0 ? Math.max(0.5, acks / p) : state.probe.rar0;
      if (stepIdx === 0) state.probe.rar0 = rar0Est;
      const nrar = stepIdx === 0 ? 1.0 : Math.min(1.0, (acks / p) / rar0Est);

      totalTx += p;
      totalAcks += acks;
      if (n > 0) state.probe.collected.push({ n, nrar });

      const pct = Math.round(((stepIdx + 1) / steps.length) * 100);
      $('probe-progress-bar').style.width = pct + '%';
      $('probe-progress-badge').textContent = `${pct}% · n=${n}`;
      $('telem-n').textContent = String(n);
      $('telem-tx').textContent = totalTx.toLocaleString();
      $('telem-acks').textContent = totalAcks.toLocaleString();
      $('telem-nrar').textContent = nrar.toFixed(3);

      drawProbeChart();

      stepIdx++;
      if (stepIdx >= steps.length) {
        stopProbeSweep(false);
        finalizeProbeClassification(target);
      }
    }, 110);
  }

  function buildProbeVector32() {
    const pts = state.probe.collected;
    const nVals = state.bundle.meta.nValues;
    return nVals.map((n) => {
      const exact = pts.find((pt) => pt.n === n);
      if (exact) return exact.nrar;
      // Linearly interpolate when step size s=10
      let prev = { n: 0, nrar: 1.0 };
      let next = null;
      for (const pt of pts) {
        if (pt.n < n) prev = pt;
        else if (pt.n > n && !next) next = pt;
      }
      if (!next) return prev.nrar;
      const t = (n - prev.n) / (next.n - prev.n);
      return prev.nrar + t * (next.nrar - prev.nrar);
    });
  }

  function finalizeProbeClassification(target) {
    const vec32 = (target && target.vec32) ? target.vec32 : buildProbeVector32();
    const res = INF.runPipeline(state.bundle, vec32, 'two_stage');
    const top1 = res.chipEnsemble.ranked[0];
    const top2 = res.chipEnsemble.ranked[1];
    const mfr = res.routedMfr;
    const el = $('probe-live-verdict');
    const truthNote =
      target && target.dataset
        ? ` · Ground Truth: ${target.dataset.chip}`
        : target && target.lanStats
          ? ` · LAN RTT ${target.lanStats.avgRttMs ?? 'n/a'}ms (${target.lanStats.rx}/${target.lanStats.tx} reachable)`
          : ' · Remote Capture';
    const headerNote = (target && target.customLabel) || $('probe-mac-input').value;
    const rwMeaning = CHIP_REAL_WORLD[top1.label] || CHIP_REAL_WORLD[displayChipName(top1.label)] || '';
    el.innerHTML = `
      <div class="verdict-top">
        <div>
          <div class="verdict-eyebrow">PROBE COMPLETE · ${headerNote}</div>
          <div class="verdict-main">
            <span class="vendor-pill vendor-${mfr}">${mfr}</span>
            <span class="verdict-chip">${displayChipName(top1.label)}</span>
          </div>
          ${rwMeaning ? `<div class="verdict-sub" style="color:#e2e8f0;font-weight:600">${rwMeaning}</div>` : ''}
          <div class="verdict-sub">Top-2: ${displayChipName(top2.label)} (${(top2.prob * 100).toFixed(0)}%)${truthNote}</div>
        </div>
        <button type="button" id="send-probe-to-identify" class="mini-btn accent">Scientific View →</button>
      </div>`;
    el.classList.remove('hidden');
    $('send-probe-to-identify').addEventListener('click', () => {
      state.activeVec = vec32;
      state.activeBand = null;
      state.activeGroundTruth =
        target && target.dataset
          ? { chip: target.dataset.chip, mfr: target.dataset.mfr, label: 'Captured Probe Sweep' }
          : null;
      $('curve-subtitle').textContent = `Active probe capture for ${headerNote}`;
      document.querySelector('.nav-btn[data-tab="view-identify"]').click();
      runAndRenderInference();
    });
  }

  function drawProbeChart() {
    const canvas = $('probe-canvas');
    const { ctx, w, h } = setupCanvas(canvas, 200);
    const pad = { l: 38, r: 12, t: 12, b: 26 };
    const pw = w - pad.l - pad.r;
    const ph = h - pad.t - pad.b;
    const xAt = (n) => pad.l + (n / 160) * pw;
    const yAt = (v) => pad.t + (1 - v) * ph;

    ctx.strokeStyle = '#1e293b';
    ctx.font = '10px ui-monospace, monospace';
    ctx.fillStyle = '#64748b';
    [0, 0.5, 1.0].forEach((yv) => {
      const y = yAt(yv);
      ctx.beginPath();
      ctx.moveTo(pad.l, y);
      ctx.lineTo(w - pad.r, y);
      ctx.stroke();
      ctx.textAlign = 'right';
      ctx.fillText(yv.toFixed(1), pad.l - 5, y + 3);
    });
    [0, 40, 80, 120, 160].forEach((nv) => {
      const x = xAt(nv);
      ctx.beginPath();
      ctx.moveTo(x, pad.t);
      ctx.lineTo(x, h - pad.b);
      ctx.stroke();
      ctx.textAlign = 'center';
      ctx.fillText(String(nv), x, h - 8);
    });

    const pts = state.probe.collected;
    if (!pts.length) return;
    ctx.strokeStyle = '#34d399';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    pts.forEach((pt, idx) => {
      const x = xAt(pt.n), y = yAt(pt.nrar);
      if (idx === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();
    ctx.fillStyle = '#34d399';
    pts.forEach((pt) => {
      ctx.beginPath();
      ctx.arc(xAt(pt.n), yAt(pt.nrar), 3, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  // ==================== TAB 3: PHY PREAMBLE & SCHMIDL-COX STUDIO ====================
  // IEEE 802.11a/g/n/ac 20 MHz Short Training Field subcarriers (-26..+26)
  function initPhyBaseSignal() {
    const N = 64;
    const stfFreq = new Array(N).fill(null).map(() => [0, 0]);
    const scale = Math.sqrt(13 / 6);
    const nonZero = {
      '-24': [1, 1], '-20': [-1, -1], '-16': [1, 1], '-12': [-1, -1], '-8': [-1, -1], '-4': [1, 1],
      '4': [-1, -1], '8': [-1, -1], '12': [1, 1], '16': [1, 1], '20': [1, 1], '24': [1, 1],
    };
    for (const [kStr, [re, im]] of Object.entries(nonZero)) {
      const k = (Number(kStr) + N) % N;
      stfFreq[k] = [re * scale, im * scale];
    }
    // 16-sample base STF symbol via IDFT
    const base16 = [];
    for (let t = 0; t < 16; t++) {
      let re = 0, im = 0;
      for (let k = 0; k < N; k++) {
        const ang = (2 * Math.PI * k * t) / N;
        re += stfFreq[k][0] * Math.cos(ang) - stfFreq[k][1] * Math.sin(ang);
        im += stfFreq[k][0] * Math.sin(ang) + stfFreq[k][1] * Math.cos(ang);
      }
      base16.push([re / N, im / N]);
    }
    // 10 repeating 16-sample STF symbols = 160 samples, followed by 160 LTF + 80 SIGNAL OFDM-like samples
    const sig = [];
    for (let i = 0; i < 160; i++) sig.push([...base16[i % 16]]);
    for (let i = 0; i < 240; i++) {
      // Deterministic multi-subcarrier LTF/SIGNAL waveform
      const re = 0.28 * Math.cos(0.41 * i + 0.5) + 0.24 * Math.sin(0.93 * i) + 0.16 * Math.cos(1.61 * i);
      const im = 0.28 * Math.sin(0.41 * i + 0.5) - 0.24 * Math.cos(0.93 * i) + 0.16 * Math.sin(1.61 * i);
      sig.push([re, im]);
    }
    state.phy.baseSignal = sig;
  }

  $('phy-n-slider').addEventListener('input', () => {
    state.phy.n = Number($('phy-n-slider').value);
    renderPhyStudio();
  });
  $('phy-mcs-select').addEventListener('change', () => {
    state.phy.mcs = Number($('phy-mcs-select').value);
    renderPhyStudio();
  });
  $('phy-win-select').addEventListener('change', () => {
    state.phy.win = Number($('phy-win-select').value);
    renderPhyStudio();
  });

  function buildCorruptedPreamble(nZero) {
    const sig = state.phy.baseSignal.map((s, idx) => {
      if (idx >= 160 - nZero && idx < 160) return [0, 0];
      return [s[0], s[1]];
    });
    return sig;
  }

  function computeSchmidlCox(sig, W) {
    const L = sig.length;
    const M = new Float64Array(L);
    const eps = 1e-9;
    for (let i = 0; i < L - W - 16; i++) {
      let pRe = 0, pIm = 0, rEnergy = 0;
      for (let m = 0; m < W; m++) {
        const a = sig[i + m];
        const b = sig[i + m + 16];
        // a * conj(b)
        pRe += a[0] * b[0] + a[1] * b[1];
        pIm += a[1] * b[0] - a[0] * b[1];
        rEnergy += b[0] * b[0] + b[1] * b[1];
      }
      const num = pRe * pRe + pIm * pIm;
      const den = rEnergy * rEnergy + eps;
      M[i] = Math.min(1.05, num / den);
    }
    return M;
  }

  function renderPhyStudio() {
    if (!state.phy.baseSignal) initPhyBaseSignal();
    const n = state.phy.n;
    const W = state.phy.win;
    const valid = 160 - n;
    $('phy-n-val').textContent = String(n);
    $('phy-valid-badge').textContent = `${valid} / 160 valid`;

    const sig = buildCorruptedPreamble(n);
    const M = computeSchmidlCox(sig, W);

    // Canvas 1: Time-domain preamble (STF + LTF + SIGNAL)
    const wCanv = $('phy-wave-canvas');
    const { ctx: wc, w: ww, h: wh } = setupCanvas(wCanv, 240);
    const pad = { l: 38, r: 10, t: 24, b: 24 };
    const pw = ww - pad.l - pad.r;
    const ph = wh - pad.t - pad.b;
    const xAt = (i) => pad.l + (i / 360) * pw;
    const yAt = (v) => pad.t + ph * 0.5 - v * (ph * 0.42);

    // Region shading
    wc.fillStyle = 'rgba(56, 189, 248, 0.08)';
    wc.fillRect(pad.l, pad.t, xAt(160 - n) - pad.l, ph);
    if (n > 0) {
      wc.fillStyle = 'rgba(244, 63, 94, 0.14)';
      wc.fillRect(xAt(160 - n), pad.t, xAt(160) - xAt(160 - n), ph);
    }
    wc.fillStyle = 'rgba(129, 140, 248, 0.06)';
    wc.fillRect(xAt(160), pad.t, xAt(320) - xAt(160), ph);

    wc.font = '10px ui-monospace, monospace';
    wc.fillStyle = '#38bdf8';
    wc.fillText('STF (160)', pad.l + 4, 15);
    wc.fillStyle = '#a78bfa';
    wc.fillText('LTF (160)', xAt(160) + 4, 15);
    wc.fillStyle = '#94a3b8';
    wc.fillText('SIG', xAt(320) + 4, 15);

    // Zero baseline
    wc.strokeStyle = '#1e293b';
    wc.beginPath();
    wc.moveTo(pad.l, yAt(0));
    wc.lineTo(ww - pad.r, yAt(0));
    wc.stroke();

    // Plot real component I(t)
    wc.lineWidth = 1.6;
    wc.strokeStyle = '#38bdf8';
    wc.beginPath();
    for (let i = 0; i < 360; i++) {
      const x = xAt(i), y = yAt(sig[i][0]);
      if (i === 0) wc.moveTo(x, y);
      else wc.lineTo(x, y);
    }
    wc.stroke();

    // Highlight zeroed segment in red
    if (n > 0) {
      wc.strokeStyle = '#f43f5e';
      wc.lineWidth = 2.4;
      wc.beginPath();
      wc.moveTo(xAt(160 - n), yAt(0));
      wc.lineTo(xAt(160), yAt(0));
      wc.stroke();
    }

    // Canvas 2: Schmidl & Cox metric M[i]
    const sCanv = $('phy-sc-canvas');
    const { ctx: sc, w: sw, h: sh } = setupCanvas(sCanv, 200);
    const sp = { l: 38, r: 10, t: 20, b: 24 };
    const spw = sw - sp.l - sp.r;
    const sph = sh - sp.t - sp.b;
    const sx = (i) => sp.l + (i / 360) * spw;
    const sy = (v) => sp.t + (1 - Math.min(1.05, Math.max(0, v)) / 1.05) * sph;

    sc.strokeStyle = '#1e293b';
    sc.font = '10px ui-monospace, monospace';
    sc.fillStyle = '#64748b';
    [0, 0.5, 1.0].forEach((v) => {
      sc.beginPath();
      sc.moveTo(sp.l, sy(v));
      sc.lineTo(sw - sp.r, sy(v));
      sc.stroke();
      sc.textAlign = 'right';
      sc.fillText(v.toFixed(1), sp.l - 4, sy(v) + 3);
    });

    sc.textAlign = 'left';
    sc.fillStyle = '#f43f5e';
    sc.fillText(`Schmidl & Cox Autocorrelation M[i] (W=${W})`, sp.l + 4, 13);

    sc.strokeStyle = '#f43f5e';
    sc.lineWidth = 2.2;
    sc.beginPath();
    for (let i = 0; i < 360; i++) {
      const x = sx(i), y = sy(M[i]);
      if (i === 0) sc.moveTo(x, y);
      else sc.lineTo(x, y);
    }
    sc.stroke();

    // Vendor / stack sync survival summary
    const mcsPenalty = state.phy.mcs === 0 ? 0 : state.phy.mcs === 3 ? 15 : 30;
    const effValid = Math.max(0, valid - mcsPenalty);
    const benchmarks = [
      ['OpenWiFi SDR', 100],
      ['gr-ieee802-11', 50],
      ['Intel AC9560 (n_min=125)', 35],
      ['BCM4345C0 (n_min=90)', 70],
      ['MT6765 (n_min=30)', 130],
      ['Intel AC8265 (n_min=5)', 155],
    ];
    $('phy-vendor-survive').innerHTML = benchmarks
      .map(([label, req]) => {
        const ok = effValid >= req;
        return `<div class="survive-chip ${ok ? 'pass' : 'fail'}"><span>${label}</span><strong>${ok ? 'SYNC OK' : 'DROPS'}</strong></div>`;
      })
      .join('');
  }

  function triggerDownload(blob, filename) {
    if (isAndroidApk) {
      const reader = new FileReader();
      reader.onload = () => {
        const b64 = String(reader.result).split(',')[1] || '';
        window.AndroidNative.saveExportFile(filename, b64);
      };
      reader.readAsDataURL(blob);
      return;
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  $('download-iq-json').addEventListener('click', () => {
    const sig = buildCorruptedPreamble(state.phy.n);
    const payload = {
      standard: 'IEEE 802.11 20MHz',
      sampleRateHz: 20e6,
      zeroedStfSamples: state.phy.n,
      validStfSamples: 160 - state.phy.n,
      mcsIndex: state.phy.mcs,
      stfSamplesIQ: sig.slice(0, 160),
    };
    triggerDownload(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }), `nicprint_stf_n${state.phy.n}.json`);
  });

  $('download-iq-cf32').addEventListener('click', () => {
    const sig = buildCorruptedPreamble(state.phy.n);
    const buf = new Float32Array(sig.length * 2);
    for (let i = 0; i < sig.length; i++) {
      buf[i * 2] = sig[i][0];
      buf[i * 2 + 1] = sig[i][1];
    }
    triggerDownload(new Blob([buf.buffer], { type: 'application/octet-stream' }), `nicprint_preamble_n${state.phy.n}.cf32`);
  });

  // ==================== TAB 4: 25-NIC ATLAS & BENCHMARKS ====================
  document.querySelectorAll('#atlas-mfr-filters .filter-pill').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.atlasFilter = btn.dataset.mfr;
      document.querySelectorAll('#atlas-mfr-filters .filter-pill').forEach((b) => b.classList.toggle('active', b === btn));
      renderAtlasList();
    });
  });

  $('atlas-search').addEventListener('input', (e) => {
    state.atlasSearch = e.target.value.trim().toLowerCase();
    renderAtlasList();
  });

  $('clear-compare-btn').addEventListener('click', () => {
    state.compareIds = [];
    drawCompareChart();
    renderAtlasList();
  });

  function getFilteredTestbed() {
    return state.bundle.datasets.testbed.filter((t) => {
      if (state.atlasFilter !== 'ALL' && t.mfr !== state.atlasFilter) return false;
      if (state.atlasSearch) {
        const hay = `${t.chip} ${t.device} ${t.mfrFull} ${t.standard}`.toLowerCase();
        if (!hay.includes(state.atlasSearch)) return false;
      }
      return true;
    });
  }

  function renderAtlasList() {
    const list = getFilteredTestbed();
    $('atlas-count').textContent = `${list.length} NICs`;
    $('atlas-list').innerHTML = list
      .map((t) => {
        const compared = state.compareIds.includes(t.id);
        return `
        <div class="atlas-row">
          <div>
            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
              <span class="vendor-pill vendor-${t.mfr}">${t.mfr}</span>
              <strong>${t.chip}</strong>
              <span class="badge-pill">${t.standard}</span>
            </div>
            <div class="target-meta" style="margin-top:3px">${t.device} · <span class="mono">n_min=${t.nMin ?? '>160'}</span></div>
          </div>
          <div class="atlas-row-actions">
            <button type="button" class="mini-btn ${compared ? 'active' : ''}" data-cmp="${t.id}">${compared ? 'Comparing' : 'Compare'}</button>
            <button type="button" class="mini-btn accent" data-open="${t.id}">Inspect</button>
          </div>
        </div>`;
      })
      .join('');

    $('atlas-list').querySelectorAll('button[data-cmp]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.cmp;
        const idx = state.compareIds.indexOf(id);
        if (idx >= 0) state.compareIds.splice(idx, 1);
        else {
          if (state.compareIds.length >= 3) state.compareIds.shift();
          state.compareIds.push(id);
        }
        renderAtlasList();
        drawCompareChart();
      });
    });

    $('atlas-list').querySelectorAll('button[data-open]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tbIdx = state.bundle.datasets.testbed.findIndex((t) => t.id === btn.dataset.open);
        if (tbIdx >= 0) {
          document.querySelector('#source-tabs .seg-btn[data-source="testbed"]').click();
          $('testbed-select').value = String(tbIdx);
          state.testbedRunIdx = -1;
          loadFromSource();
          document.querySelector('.nav-btn[data-tab="view-identify"]').click();
        }
      });
    });

    drawAtlasNMinChart();
    drawCompareChart();
  }

  function drawAtlasNMinChart() {
    const canvas = $('atlas-nmin-canvas');
    const items = [...getFilteredTestbed()].sort((a, b) => (b.nMin || 0) - (a.nMin || 0));
    const { ctx, w, h } = setupCanvas(canvas, 430);
    const pad = { l: 92, r: 16, t: 10, b: 24 };
    const pw = w - pad.l - pad.r;
    const ph = h - pad.t - pad.b;
    const rowH = ph / Math.max(1, items.length);

    ctx.strokeStyle = '#1e293b';
    ctx.font = '10px ui-monospace, monospace';
    ctx.fillStyle = '#64748b';
    [0, 40, 80, 120, 160].forEach((nv) => {
      const x = pad.l + (nv / 160) * pw;
      ctx.beginPath();
      ctx.moveTo(x, pad.t);
      ctx.lineTo(x, h - pad.b);
      ctx.stroke();
      ctx.textAlign = 'center';
      ctx.fillText(String(nv), x, h - 7);
    });

    items.forEach((item, i) => {
      const y = pad.t + i * rowH + 2;
      const bh = Math.max(4, rowH - 4);
      const bw = ((item.nMin || 0) / 160) * pw;
      ctx.fillStyle = VENDOR_COLORS[item.mfr] || '#38bdf8';
      ctx.fillRect(pad.l, y, bw, bh);
      ctx.fillStyle = '#cbd5e1';
      ctx.textAlign = 'right';
      ctx.font = '10px ui-monospace, monospace';
      ctx.fillText(item.chip, pad.l - 6, y + bh * 0.78);
    });
  }

  function drawCompareChart() {
    const canvas = $('compare-canvas');
    const { ctx, w, h } = setupCanvas(canvas, 210);
    const pad = { l: 38, r: 12, t: 12, b: 26 };
    const pw = w - pad.l - pad.r;
    const ph = h - pad.t - pad.b;
    const xAt = (n) => pad.l + (n / 160) * pw;
    const yAt = (v) => pad.t + (1 - v) * ph;
    const nVals = state.bundle.meta.nValues;

    ctx.strokeStyle = '#1e293b';
    ctx.font = '10px ui-monospace, monospace';
    ctx.fillStyle = '#64748b';
    [0, 0.5, 1.0].forEach((yv) => {
      ctx.beginPath();
      ctx.moveTo(pad.l, yAt(yv));
      ctx.lineTo(w - pad.r, yAt(yv));
      ctx.stroke();
      ctx.textAlign = 'right';
      ctx.fillText(yv.toFixed(1), pad.l - 4, yAt(yv) + 3);
    });
    [0, 40, 80, 120, 160].forEach((nv) => {
      ctx.beginPath();
      ctx.moveTo(xAt(nv), pad.t);
      ctx.lineTo(xAt(nv), h - pad.b);
      ctx.stroke();
      ctx.textAlign = 'center';
      ctx.fillText(String(nv), xAt(nv), h - 8);
    });

    const palette = ['#38bdf8', '#fbbf24', '#f43f5e'];
    const selected = state.compareIds
      .map((id) => state.bundle.datasets.testbed.find((t) => t.id === id))
      .filter(Boolean);

    selected.forEach((dev, idx) => {
      ctx.strokeStyle = palette[idx % palette.length];
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      nVals.forEach((n, i) => {
        const x = xAt(n), y = yAt(dev.meanProfile[i]);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();
    });

    $('compare-chips-row').innerHTML = selected
      .map(
        (dev, idx) =>
          `<span class="shortlist-pill" style="border-color:${palette[idx % palette.length]}">${dev.chip} (${dev.mfr})</span>`
      )
      .join('');
  }

  // Benchmarks
  document.querySelectorAll('#bench-tabs .seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.benchTab = btn.dataset.bench;
      document.querySelectorAll('#bench-tabs .seg-btn').forEach((b) => b.classList.toggle('active', b === btn));
      renderBenchmarks();
    });
  });

  function renderBenchmarks() {
    const b = state.bundle.meta.paperBenchmarks;
    const container = $('bench-content');
    if (state.benchTab === 'e1a') {
      container.innerHTML = `
        <p class="hint-text" style="margin-bottom:8px">Cross-device validation on 5 previously unseen devices (150 profiles, Sec. VII / Tables VII–VIII):</p>
        <table class="bench-table">
          <thead><tr><th>Classifier</th><th>Chipset Acc.</th><th>Manufacturer Acc.</th></tr></thead>
          <tbody>
            <tr><td>Random Forest</td><td class="mono">${(b.e1a_unseen.chip.RF * 100).toFixed(0)}%</td><td class="mono">${(b.e1a_unseen.mfr.RF * 100).toFixed(0)}%</td></tr>
            <tr><td><strong>SVM (Best)</strong></td><td class="mono"><strong>${(b.e1a_unseen.chip.SVM * 100).toFixed(0)}%</strong></td><td class="mono"><strong>${(b.e1a_unseen.mfr.SVM * 100).toFixed(0)}%</strong></td></tr>
            <tr><td>Logistic Regression</td><td class="mono">${(b.e1a_unseen.chip.LR * 100).toFixed(0)}%</td><td class="mono">${(b.e1a_unseen.mfr.LR * 100).toFixed(0)}%</td></tr>
          </tbody>
        </table>
        <p class="hint-text" style="margin-top:8px">${b.ablationNote}</p>`;
    } else if (state.benchTab === 'positions') {
      const rows = ['P1', 'P2', 'P3', 'P4', 'P5'].map((p) => {
        const base = b.e1b_diffPosBase[p].chip.map((x) => (x * 100).toFixed(0) + '%').join('/');
        const top2 = b.e1c_twoStageVote[p].top2.map((x) => (x * 100).toFixed(0) + '%').join('/');
        const aug = b.e1d_channelAug[p].chip.map((x) => (x * 100).toFixed(0) + '%').join('/');
        return `<tr><td><strong>${p}</strong></td><td class="mono">${base}</td><td class="mono">${top2}</td><td class="mono">${aug}</td></tr>`;
      }).join('');
      container.innerHTML = `
        <p class="hint-text" style="margin-bottom:8px">Chipset Accuracy (RF / SVM / LR) across P1–P5 (>1 month post-training, Sec. VIII–IX):</p>
        <table class="bench-table">
          <thead><tr><th>Pos</th><th>Base</th><th>2-Stage Top-2</th><th>Channel-Aug</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>`;
    } else {
      container.innerHTML = `
        <svg viewBox="0 0 360 210" style="width:100%;height:auto;background:#0c1322;border:1px solid #23304a;border-radius:12px">
          <rect x="28" y="16" width="210" height="175" fill="none" stroke="#334155" stroke-width="2"/>
          <line x1="28" y1="150" x2="238" y2="150" stroke="#475569" stroke-width="3"/>
          <rect x="112" y="128" width="44" height="16" rx="4" fill="#38bdf8" opacity="0.25" stroke="#38bdf8"/>
          <text x="134" y="139" fill="#38bdf8" font-size="9" text-anchor="middle" font-family="monospace">NICPrint</text>
          <circle cx="134" cy="175" r="10" fill="#fbbf24"/><text x="134" y="178" fill="#090d16" font-size="9" font-weight="bold" text-anchor="middle">1</text>
          <circle cx="66" cy="94" r="10" fill="#f43f5e"/><text x="66" y="97" fill="#fff" font-size="9" font-weight="bold" text-anchor="middle">2</text>
          <circle cx="102" cy="94" r="10" fill="#34d399"/><text x="102" y="97" fill="#090d16" font-size="9" font-weight="bold" text-anchor="middle">3</text>
          <circle cx="134" cy="36" r="10" fill="#a78bfa"/><text x="134" y="39" fill="#090d16" font-size="9" font-weight="bold" text-anchor="middle">4</text>
          <circle cx="134" cy="112" r="10" fill="#38bdf8"/><text x="134" y="115" fill="#090d16" font-size="9" font-weight="bold" text-anchor="middle">5</text>
          <g font-size="9" fill="#cbd5e1" font-family="sans-serif">
            <text x="248" y="36">1: Behind Wall (3m)</text>
            <text x="248" y="64">2: Aluminum Box (5m)</text>
            <text x="248" y="92">3: LOS (5m)</text>
            <text x="248" y="120">4: Cardboard Box (8m)</text>
            <text x="248" y="148">5: LOS 1m (+5wk)</text>
          </g>
        </svg>`;
    }
  }

  init();
})();
