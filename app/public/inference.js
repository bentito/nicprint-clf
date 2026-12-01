// Pure client-side inference engine for NICPrint pre-trained models
// Implements exact StandardScaler, LogisticRegression, LIBSVM OvO + Platt/Wu-Lin-Weng SVC,
// and packed DecisionTree RandomForest inference in IEEE-754 JS.

(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.NICPrintInference = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const CLF_KEYS = ['svm', 'rf', 'lr'];
  const CLF_NAMES = { svm: 'SVM', rf: 'Random Forest', lr: 'Logistic Regression' };

  function standardize(x, mean, scale) {
    if (!mean || !scale) return x;
    const out = new Float64Array(x.length);
    for (let i = 0; i < x.length; i++) {
      const s = scale[i] === 0 ? 1.0 : scale[i];
      out[i] = (x[i] - mean[i]) / s;
    }
    return out;
  }

  function sortProbs(labels, probArr) {
    const items = new Array(labels.length);
    for (let i = 0; i < labels.length; i++) {
      items[i] = { label: labels[i], prob: probArr[i] };
    }
    items.sort((a, b) => b.prob - a.prob);
    return items;
  }

  function predictLR(model, x) {
    const xs = standardize(x, model.mean, model.scale);
    const k = model.labels.length;
    const logits = new Float64Array(k);
    let maxLogit = -Infinity;
    for (let c = 0; c < k; c++) {
      const row = model.coef[c];
      let sum = model.intercept[c];
      for (let i = 0; i < xs.length; i++) {
        sum += row[i] * xs[i];
      }
      logits[c] = sum;
      if (sum > maxLogit) maxLogit = sum;
    }
    const probs = new Float64Array(k);
    let sumExp = 0;
    for (let c = 0; c < k; c++) {
      const e = Math.exp(logits[c] - maxLogit);
      probs[c] = e;
      sumExp += e;
    }
    for (let c = 0; c < k; c++) {
      probs[c] /= sumExp;
    }
    const ranked = sortProbs(model.labels, probs);
    return {
      label: ranked[0].label,
      probMap: Object.fromEntries(model.labels.map((lbl, idx) => [lbl, probs[idx]])),
      ranked,
    };
  }

  function multiclassProbability(k, r) {
    const Q = Array.from({ length: k }, () => new Float64Array(k));
    const Qp = new Float64Array(k);
    const P = new Float64Array(k);
    const eps = 0.005 / k;
    for (let t = 0; t < k; t++) {
      P[t] = 1.0 / k;
      Q[t][t] = 0.0;
      for (let j = 0; j < t; j++) {
        Q[t][t] += r[j][t] * r[j][t];
        Q[t][j] = Q[j][t];
      }
      for (let j = t + 1; j < k; j++) {
        Q[t][t] += r[j][t] * r[j][t];
        Q[t][j] = -r[j][t] * r[t][j];
      }
    }
    const maxIter = Math.max(100, k);
    for (let iter = 0; iter < maxIter; iter++) {
      let pQp = 0.0;
      for (let t = 0; t < k; t++) {
        let s = 0.0;
        const qt = Q[t];
        for (let j = 0; j < k; j++) s += qt[j] * P[j];
        Qp[t] = s;
        pQp += P[t] * s;
      }
      let maxError = 0.0;
      for (let t = 0; t < k; t++) {
        const err = Math.abs(Qp[t] - pQp);
        if (err > maxError) maxError = err;
      }
      if (maxError < eps) break;
      for (let t = 0; t < k; t++) {
        const diff = (-Qp[t] + pQp) / Q[t][t];
        P[t] += diff;
        pQp = (pQp + diff * (diff * Q[t][t] + 2.0 * Qp[t])) / (1.0 + diff) / (1.0 + diff);
        const qt = Q[t];
        for (let j = 0; j < k; j++) {
          Qp[j] = (Qp[j] + diff * qt[j]) / (1.0 + diff);
          P[j] /= 1.0 + diff;
        }
      }
    }
    return P;
  }

  function predictSVM(model, x) {
    const xs = standardize(x, model.mean, model.scale);
    const sv = model.sv;
    const nSv = sv.length;
    const kval = new Float64Array(nSv);
    const isRbf = model.kernel === 'rbf';
    const gamma = model.gamma;
    const dim = xs.length;

    for (let s = 0; s < nSv; s++) {
      const svRow = sv[s];
      if (isRbf) {
        let sq = 0.0;
        for (let d = 0; d < dim; d++) {
          const diff = svRow[d] - xs[d];
          sq += diff * diff;
        }
        kval[s] = Math.exp(-gamma * sq);
      } else {
        let dot = 0.0;
        for (let d = 0; d < dim; d++) dot += svRow[d] * xs[d];
        kval[s] = dot;
      }
    }

    const k = model.labels.length;
    const starts = new Int32Array(k);
    for (let i = 1; i < k; i++) {
      starts[i] = starts[i - 1] + model.nSupport[i - 1];
    }

    const votes = new Int32Array(k);
    const r = Array.from({ length: k }, () => new Float64Array(k));
    const minProb = 1e-7;
    let p = 0;

    for (let i = 0; i < k; i++) {
      const si = starts[i];
      const ei = si + model.nSupport[i];
      const coefI = model.dualCoef[i];
      for (let j = i + 1; j < k; j++) {
        const sj = starts[j];
        const ej = sj + model.nSupport[j];
        const coefJMinus1 = model.dualCoef[j - 1];
        let sum = model.intercept[p];
        for (let idx = si; idx < ei; idx++) sum += coefJMinus1[idx] * kval[idx];
        for (let idx = sj; idx < ej; idx++) sum += coefI[idx] * kval[idx];

        if (sum > 0) votes[i]++;
        else votes[j]++;

        const fApB = sum * model.probA[p] + model.probB[p];
        let val = fApB >= 0 ? Math.exp(-fApB) / (1.0 + Math.exp(-fApB)) : 1.0 / (1.0 + Math.exp(fApB));
        if (val < minProb) val = minProb;
        else if (val > 1.0 - minProb) val = 1.0 - minProb;
        r[i][j] = val;
        r[j][i] = 1.0 - val;
        p++;
      }
    }

    const probs = multiclassProbability(k, r);
    let voteBest = 0;
    for (let i = 1; i < k; i++) {
      if (votes[i] > votes[voteBest]) voteBest = i;
    }
    const ranked = sortProbs(model.labels, probs);
    return {
      label: model.labels[voteBest],
      probLabel: ranked[0].label,
      probMap: Object.fromEntries(model.labels.map((lbl, idx) => [lbl, probs[idx]])),
      ranked,
    };
  }

  function predictRF(model, x) {
    const k = model.labels.length;
    const counts = new Float64Array(k);
    const trees = model.trees;
    const nTrees = trees.length;

    for (let t = 0; t < nTrees; t++) {
      const nodes = trees[t];
      if (nodes.length === 1) {
        counts[-nodes[0] - 1] += 1;
        continue;
      }
      let idx = 0;
      while (true) {
        const base = idx * 4;
        const feat = nodes[base];
        const thresh = nodes[base + 1];
        const next = x[feat] <= thresh ? nodes[base + 2] : nodes[base + 3];
        if (next < 0) {
          counts[-next - 1] += 1;
          break;
        }
        idx = next;
      }
    }

    const probs = new Float64Array(k);
    for (let i = 0; i < k; i++) probs[i] = counts[i] / nTrees;
    const ranked = sortProbs(model.labels, probs);
    return {
      label: ranked[0].label,
      probMap: Object.fromEntries(model.labels.map((lbl, idx) => [lbl, probs[idx]])),
      ranked,
    };
  }

  function predictOne(model, x) {
    if (model.type === 'lr') return predictLR(model, x);
    if (model.type === 'svm') return predictSVM(model, x);
    if (model.type === 'rf') return predictRF(model, x);
    throw new Error('Unknown model type: ' + model.type);
  }

  function softVote(predsByClf) {
    const keys = Object.keys(predsByClf);
    const labels = Object.keys(predsByClf[keys[0]].probMap);
    const sumMap = {};
    for (const lbl of labels) sumMap[lbl] = 0;
    for (const k of keys) {
      const pm = predsByClf[k].probMap;
      for (const lbl of labels) sumMap[lbl] += pm[lbl] || 0;
    }
    const ranked = labels
      .map((lbl) => ({ label: lbl, prob: sumMap[lbl] / keys.length }))
      .sort((a, b) => b.prob - a.prob);
    return {
      label: ranked[0].label,
      probMap: Object.fromEntries(ranked.map((r) => [r.label, r.prob])),
      ranked,
    };
  }

  function runPipeline(bundle, x, mode = 'base', chnPos = 'pos1') {
    const baseModels = bundle.models.base;

    if (mode === 'two_stage') {
      const mfr = {};
      for (const k of CLF_KEYS) mfr[k] = predictOne(baseModels.mfr[k], x);
      const mfrVote = softVote(mfr);
      const routedMfr = mfrVote.label;
      const spcGroup = bundle.models.vote_spc[routedMfr.toLowerCase()];
      const chip = {};
      for (const k of CLF_KEYS) chip[k] = predictOne(spcGroup[k], x);
      const chipEnsemble = softVote(chip);
      return {
        mode,
        routedMfr,
        mfr,
        mfrEnsemble: mfrVote,
        chip,
        chipEnsemble,
      };
    }

    const group = mode === 'chn_aug' ? bundle.models.chn_aug[chnPos] : baseModels;
    const mfr = {};
    const chip = {};
    for (const k of CLF_KEYS) {
      mfr[k] = predictOne(group.mfr[k], x);
      chip[k] = predictOne(group.chip[k], x);
    }
    return {
      mode,
      chnPos: mode === 'chn_aug' ? chnPos : null,
      mfr,
      mfrEnsemble: softVote(mfr),
      chip,
      chipEnsemble: softVote(chip),
    };
  }

  function computeNMin(vec, nValues) {
    for (let i = 0; i < vec.length; i++) {
      if (vec[i] < 0.95) return nValues ? nValues[i] : (i + 1) * 5;
    }
    return null;
  }

  return {
    CLF_KEYS,
    CLF_NAMES,
    predictLR,
    predictSVM,
    predictRF,
    predictOne,
    softVote,
    runPipeline,
    computeNMin,
  };
});
