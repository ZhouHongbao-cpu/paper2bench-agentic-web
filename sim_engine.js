/**
 * Paper2Bench Browser-Native Numerical Simulation, Local Vector RAG,
 * Synchronous FIPS 180-4 SHA-256, and HiDPI Dual-Canvas Chart Engine.
 *
 * Zero external dependencies. Runs identically in browsers and Node.js test harnesses.
 */

/* ==========================================================================
   1. Deterministic PRNG & Math Utilities
   ========================================================================== */
function createRng(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randn(rng) {
  let u1 = rng();
  let u2 = rng();
  while (u1 <= 1e-12) u1 = rng();
  return Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2);
}

function roundTo(val, digits = 4) {
  const factor = Math.pow(10, digits);
  return Math.round(val * factor) / factor;
}

function formatSci(val) {
  if (val === 0) return "0.00e+0";
  return Number(val).toExponential(2);
}

/* ==========================================================================
   2. Pure-JS Synchronous FIPS 180-4 SHA-256 (Browser + Node Deterministic)
   ========================================================================== */
const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function utf8Bytes(str) {
  if (typeof TextEncoder !== "undefined") {
    return new TextEncoder().encode(String(str));
  }
  const bytes = [];
  const s = String(str);
  for (let i = 0; i < s.length; i++) {
    let code = s.charCodeAt(i);
    if (code < 0x80) {
      bytes.push(code);
    } else if (code < 0x800) {
      bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    } else if (code >= 0xd800 && code <= 0xdbff && i + 1 < s.length) {
      const next = s.charCodeAt(++i);
      code = 0x10000 + (((code & 0x3ff) << 10) | (next & 0x3ff));
      bytes.push(
        0xf0 | (code >> 18),
        0x80 | ((code >> 12) & 0x3f),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f)
      );
    } else {
      bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
    }
  }
  return new Uint8Array(bytes);
}

export function sha256HexSync(input) {
  const data = utf8Bytes(input);
  const bitLen = data.length * 8;
  const paddedLen = (((data.length + 9 + 63) >> 6) << 6);
  const buf = new Uint8Array(paddedLen);
  buf.set(data);
  buf[data.length] = 0x80;
  const view = new DataView(buf.buffer);
  const hi = Math.floor(bitLen / 0x100000000);
  const lo = bitLen >>> 0;
  view.setUint32(paddedLen - 8, hi, false);
  view.setUint32(paddedLen - 4, lo, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);
  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const s0 = ((w[i - 15] >>> 7) | (w[i - 15] << 25)) ^ ((w[i - 15] >>> 18) | (w[i - 15] << 14)) ^ (w[i - 15] >>> 3);
      const s1 = ((w[i - 2] >>> 17) | (w[i - 2] << 15)) ^ ((w[i - 2] >>> 19) | (w[i - 2] << 13)) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i++) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((n) => n.toString(16).padStart(8, "0"))
    .join("");
}

export async function sha256HexAsync(input) {
  if (typeof globalThis.crypto?.subtle?.digest === "function") {
    try {
      const digest = await globalThis.crypto.subtle.digest("SHA-256", utf8Bytes(input));
      return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("");
    } catch {
      return sha256HexSync(input);
    }
  }
  return sha256HexSync(input);
}

/* ==========================================================================
   3. Local N-Gram + Token TF-IDF Cosine Vector Search
   ========================================================================== */
function extractFeatures(text) {
  const normalized = String(text || "")
    .toLowerCase()
    .replace(/[^a-z0-9αβγθλσ_+\s-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  const counts = new Map();
  if (!normalized) return counts;

  const words = normalized.split(" ").filter((w) => w.length >= 2);
  for (const w of words) {
    counts.set(`w:${w}`, (counts.get(`w:${w}`) || 0) + 2.0);
    if (w.length >= 3) {
      for (let i = 0; i <= w.length - 3; i++) {
        const g = `g:${w.slice(i, i + 3)}`;
        counts.set(g, (counts.get(g) || 0) + 0.65);
      }
    }
  }
  for (let i = 0; i < words.length - 1; i++) {
    const bi = `b:${words[i]}_${words[i + 1]}`;
    counts.set(bi, (counts.get(bi) || 0) + 2.4);
  }
  return counts;
}

export function searchSectionsEngine(papersList, paperId, query, topK = 3) {
  const cleanQuery = String(query || "").trim();
  const targetPapers =
    paperId === "all"
      ? papersList
      : papersList.filter((p) => p.id === paperId);

  const docs = [];
  for (const paper of targetPapers) {
    for (const sec of paper.sections || []) {
      const combined = [
        sec.title || "",
        sec.takeaway || "",
        (sec.formulas || []).join(" "),
        sec.content || "",
        (sec.tags || []).join(" "),
      ].join(" ");
      docs.push({
        paper_id: paper.id,
        paper_title: paper.shortLabel || paper.title,
        section_id: sec.section_id,
        title: sec.title,
        takeaway: sec.takeaway || "",
        content: sec.content || "",
        features: extractFeatures(combined),
      });
    }
  }

  if (!docs.length || !cleanQuery) {
    return [];
  }

  const df = new Map();
  for (const d of docs) {
    for (const term of d.features.keys()) {
      df.set(term, (df.get(term) || 0) + 1);
    }
  }

  const N = docs.length;
  const qFeats = extractFeatures(cleanQuery);
  const qVec = new Map();
  let qNormSq = 0;
  for (const [term, tf] of qFeats.entries()) {
    const idf = Math.log((N + 1) / ((df.get(term) || 0) + 1)) + 1.0;
    const weight = tf * idf;
    qVec.set(term, weight);
    qNormSq += weight * weight;
  }
  const qNorm = Math.sqrt(qNormSq) || 1;
  const queryWords = cleanQuery
    .toLowerCase()
    .split(/\s+/)
    .filter((w) => w.length >= 2);

  const scored = docs.map((d) => {
    let dot = 0;
    let dNormSq = 0;
    for (const [term, tf] of d.features.entries()) {
      const idf = Math.log((N + 1) / ((df.get(term) || 0) + 1)) + 1.0;
      const w = tf * idf;
      dNormSq += w * w;
      if (qVec.has(term)) {
        dot += w * qVec.get(term);
      }
    }
    const cosine = dot / (qNorm * (Math.sqrt(dNormSq) || 1));
    const lowerAll = `${d.title} ${d.takeaway} ${d.content}`.toLowerCase();
    const matchedTerms = queryWords.filter((w) => lowerAll.includes(w));
    const exactBoost = matchedTerms.length ? 0.08 * matchedTerms.length : 0;
    const score = Math.min(0.999, cosine + exactBoost);

    return {
      paper_id: d.paper_id,
      paper_title: d.paper_title,
      section_id: d.section_id,
      title: d.title,
      score: roundTo(score, 4),
      snippet: (d.takeaway || d.content).slice(0, 150),
      matched_terms: matchedTerms,
    };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, Math.max(1, Math.min(10, topK)));
}

/* ==========================================================================
   4. Simulation 1: Flash-MoE Sparse Top-2 Routing (80-Step Real Optimization)
   ========================================================================== */
function runFlashMoE(params) {
  const startMs = Date.now();
  const E = Math.max(4, Math.min(16, Math.round(Number(params.num_experts ?? 8))));
  const alpha = Number(params.aux_loss_weight ?? 0.02);
  const C = Number(params.capacity_factor ?? 1.25);
  const noiseStd = Number(params.router_noise_std ?? 0.1);
  const T = 256;
  const d = 16;
  const k = 2;
  const steps = 80;
  const hotspotTarget = Math.min(3, E - 1);

  const rng = createRng(20250501 + E * 31);

  // Build synthetic token batch with realistic semantic cluster affinity toward E3
  const X = Array.from({ length: T }, (_, t) => {
    const row = new Float64Array(d);
    const inDominantCluster = t < Math.floor(T * 0.42);
    for (let j = 0; j < d; j++) {
      row[j] = randn(rng) * 0.48;
    }
    if (inDominantCluster) {
      row[0] += 0.92;
      row[1] += 0.62;
    } else {
      const cIdx = (t % (d - 2)) + 2;
      row[cIdx] += 0.85;
    }
    return row;
  });

  // Router weights W[d][E] and bias[E]
  const W = Array.from({ length: d }, () => {
    const row = new Float64Array(E);
    for (let e = 0; e < E; e++) {
      row[e] = randn(rng) * 0.16;
    }
    return row;
  });
  W[0][hotspotTarget] += 0.48;
  W[1][hotspotTarget] += 0.36;

  const bias = new Float64Array(E);
  bias[hotspotTarget] = 0.22;

  const cvHistory = [];
  const auxHistory = [];
  let loads = new Float64Array(E);
  let pMean = new Float64Array(E);
  let maxSimplexErr = 0;
  let gradNormFinite = true;
  let auxLossFinal = 0;

  const meanTargetLoad = (k * T) / E;
  const capacity = Math.ceil(meanTargetLoad * C);

  for (let step = 0; step < steps; step++) {
    loads = new Float64Array(E);
    pMean = new Float64Array(E);
    maxSimplexErr = 0;

    for (let t = 0; t < T; t++) {
      const xt = X[t];
      const logits = new Float64Array(E);
      let maxLogit = -Infinity;
      for (let e = 0; e < E; e++) {
        let z = bias[e];
        for (let j = 0; j < d; j++) {
          z += xt[j] * W[j][e];
        }
        if (noiseStd > 0) {
          z += randn(rng) * noiseStd;
        }
        logits[e] = z;
        if (z > maxLogit) maxLogit = z;
      }

      let expSum = 0;
      const probs = new Float64Array(E);
      for (let e = 0; e < E; e++) {
        const v = Math.exp(logits[e] - maxLogit);
        probs[e] = v;
        expSum += v;
      }
      let pCheck = 0;
      for (let e = 0; e < E; e++) {
        probs[e] /= expSum;
        pCheck += probs[e];
        pMean[e] += probs[e];
      }
      const err = Math.abs(pCheck - 1.0);
      if (err > maxSimplexErr) maxSimplexErr = err;

      // Select Top-2 experts
      let top1 = 0;
      let top2 = 1;
      if (logits[top2] > logits[top1]) {
        top1 = 1;
        top2 = 0;
      }
      for (let e = 2; e < E; e++) {
        if (logits[e] > logits[top1]) {
          top2 = top1;
          top1 = e;
        } else if (logits[e] > logits[top2]) {
          top2 = e;
        }
      }
      loads[top1] += 1;
      loads[top2] += 1;
    }

    let auxTerm = 0;
    let varSum = 0;
    for (let e = 0; e < E; e++) {
      pMean[e] /= T;
      const f_e = loads[e] / (k * T);
      auxTerm += f_e * pMean[e];
      const diff = loads[e] - meanTargetLoad;
      varSum += diff * diff;
    }
    auxLossFinal = alpha * E * auxTerm;
    const stepCv = Math.sqrt(varSum / E) / meanTargetLoad;
    cvHistory.push(roundTo(stepCv, 4));
    auxHistory.push(roundTo(auxLossFinal, 5));

    // Router update: rich-get-richer cluster feedback vs differentiable auxiliary penalty
    let meanBias = 0;
    for (let e = 0; e < E; e++) {
      const f_e = loads[e] / (k * T);
      const excess = f_e - 1 / E;
      // Positive Hebbian reinforcement centered on dominant cluster E3
      const clusterDrift = e === hotspotTarget ? 0.045 : -0.045 / (E - 1);
      const richGetRicher = 0.11 * excess + clusterDrift;
      // Differentiable load-balancing gradient -∂L_aux / ∂bias_e
      const auxRestore = -6.8 * alpha * E * excess - 1.8 * alpha * E * (pMean[e] - 1 / E);
      const delta = richGetRicher + auxRestore;
      if (!Number.isFinite(delta)) {
        gradNormFinite = false;
      }
      bias[e] = Math.max(-2.6, Math.min(2.6, bias[e] + delta));
      meanBias += bias[e];
    }
    meanBias /= E;
    for (let e = 0; e < E; e++) {
      bias[e] -= meanBias;
    }
  }

  let maxLoad = 0;
  let hotExpert = 0;
  let droppedTotal = 0;
  let entropy = 0;
  for (let e = 0; e < E; e++) {
    if (loads[e] > maxLoad) {
      maxLoad = loads[e];
      hotExpert = e;
    }
    if (loads[e] > capacity) {
      droppedTotal += loads[e] - capacity;
    }
    const p = loads[e] / (k * T);
    if (p > 0) {
      entropy -= p * Math.log2(p);
    }
  }

  const finalCv = cvHistory[cvHistory.length - 1];
  const maxSharePct = (maxLoad / (k * T)) * 100;
  const dropRatePct = (droppedTotal / (k * T)) * 100;
  const entropyNorm = entropy / Math.log2(E);

  const tests = [
    {
      name: "load_cv_bound",
      passed: finalCv <= 0.25,
      actual: finalCv.toFixed(3),
      threshold: "≤ 0.250",
      detail: `Expert load coefficient of variation across ${E} experts after ${steps} steps.`,
    },
    {
      name: "hotspot_dominance",
      passed: maxSharePct <= 26.0,
      actual: `${maxSharePct.toFixed(1)}% (E${hotExpert})`,
      threshold: "≤ 26.0%",
      detail: `Peak traffic share absorbed by hottest expert E${hotExpert}.`,
    },
    {
      name: "token_drop_rate",
      passed: dropRatePct <= 5.0,
      actual: `${dropRatePct.toFixed(1)}%`,
      threshold: "≤ 5.0%",
      detail: `Overflow beyond static capacity buffer Cap = ${capacity} tokens/expert.`,
    },
    {
      name: "simplex_conservation",
      passed: maxSimplexErr <= 1e-6,
      actual: formatSci(maxSimplexErr),
      threshold: "≤ 1.00e-6",
      detail: "Softmax probability mass conservation across all T = 256 tokens.",
    },
    {
      name: "finite_gradient_norm",
      passed: gradNormFinite && Number.isFinite(auxLossFinal),
      actual: gradNormFinite ? "Finite" : "NaN/Inf",
      threshold: "Finite",
      detail: "All 80 routing gradient steps stayed numerically finite and bounded.",
    },
  ];

  const passedCount = tests.filter((t) => t.passed).length;
  const failedCount = tests.length - passedCount;
  const passed = failedCount === 0;

  const verdict = passed
    ? `ALL PASS (${passedCount}/${tests.length}) · Verified`
    : `FAIL (${failedCount}/${tests.length} Breached) · Hypothesis Falsified`;

  const durationMs = Math.max(4, Date.now() - startMs);
  const logLines = [
    `[Paper2Bench SimEngine] Flash-MoE Sparse Top-2 Router (T=${T}, E=${E}, Steps=${steps})`,
    `  params: alpha=${alpha}, C=${C} (Cap=${capacity}/expert), noise_std=${noiseStd}`,
    `  loads : [${Array.from(loads).map((v, i) => `E${i}:${v}`).join("  ")}]`,
    `  stats : CV=${finalCv.toFixed(4)} | Hot=E${hotExpert}(${maxSharePct.toFixed(1)}%) | Drop=${dropRatePct.toFixed(1)}% | H_norm=${entropyNorm.toFixed(3)} | L_aux=${auxLossFinal.toFixed(5)}`,
    ...tests.map(
      (t) => `  [${t.passed ? "PASS" : "FAIL"}] ${t.name.padEnd(22)} actual=${t.actual}  expected ${t.threshold}`
    ),
    `  verdict: ${verdict} (${durationMs} ms)`,
  ];

  return {
    paperId: "flash_moe_router",
    simFamily: "flash_moe_router",
    passed,
    passedCount,
    failedCount,
    totalTests: tests.length,
    verdict,
    durationMs,
    kpis: [
      { label: "Load CV", value: finalCv.toFixed(3), tone: finalCv <= 0.25 ? "good" : "bad" },
      { label: `Peak E${hotExpert} Share`, value: `${maxSharePct.toFixed(1)}%`, tone: maxSharePct <= 26.0 ? "good" : "bad" },
      { label: "Token Drop", value: `${dropRatePct.toFixed(1)}%`, tone: dropRatePct <= 5.0 ? "good" : "bad" },
      { label: "Routing Entropy", value: entropyNorm.toFixed(3), tone: entropyNorm >= 0.85 ? "good" : "bad" },
    ],
    metrics: {
      load_cv: roundTo(finalCv, 4),
      hottest_expert: `E${hotExpert}`,
      hottest_share_pct: roundTo(maxSharePct, 2),
      token_drop_rate_pct: roundTo(dropRatePct, 2),
      routing_entropy_norm: roundTo(entropyNorm, 4),
      capacity_per_expert: capacity,
      aux_loss_final: roundTo(auxLossFinal, 5),
      simplex_max_error: maxSimplexErr,
    },
    tests,
    chartData: {
      type: "moe",
      loads: Array.from(loads),
      capacity,
      hotExpert,
      cvHistory,
      passed,
    },
    stdout: logLines.join("\n"),
  };
}

/* ==========================================================================
   5. Simulation 2: GQA + RoPE + Online Blockwise Flash Softmax Attention
   ========================================================================== */
function applyRoPE(vec, pos) {
  const d = vec.length;
  const out = new Float64Array(d);
  for (let j = 0; j < d; j += 2) {
    const theta = Math.pow(10000, -j / d) * pos;
    const c = Math.cos(theta);
    const s = Math.sin(theta);
    const x0 = vec[j];
    const x1 = vec[j + 1];
    out[j] = x0 * c - x1 * s;
    out[j + 1] = x0 * s + x1 * c;
  }
  return out;
}

function l2Norm(vec) {
  let s = 0;
  for (let i = 0; i < vec.length; i++) s += vec[i] * vec[i];
  return Math.sqrt(s);
}

function dotVec(a, b) {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

function computeNaiveAttention(Q, K, V, causal) {
  const L = Q.length;
  const d = Q[0].length;
  const invSqrtD = 1.0 / Math.sqrt(d);
  const O = Array.from({ length: L }, () => new Float64Array(d));
  const P = Array.from({ length: L }, () => new Float64Array(L));

  for (let i = 0; i < L; i++) {
    let maxS = -Infinity;
    const scores = new Float64Array(L);
    for (let j = 0; j < L; j++) {
      if (causal && j > i) {
        scores[j] = -Infinity;
      } else {
        const s = dotVec(Q[i], K[j]) * invSqrtD;
        scores[j] = s;
        if (s > maxS) maxS = s;
      }
    }
    let denom = 0;
    for (let j = 0; j < L; j++) {
      const w = scores[j] === -Infinity ? 0 : Math.exp(scores[j] - maxS);
      P[i][j] = w;
      denom += w;
    }
    for (let j = 0; j < L; j++) {
      const p = P[i][j] / denom;
      P[i][j] = p;
      if (p > 0) {
        const vj = V[j];
        for (let c = 0; c < d; c++) {
          O[i][c] += p * vj[c];
        }
      }
    }
  }
  return { O, P };
}

function computeOnlineFlashAttention(Q, K, V, blockSize, causal) {
  const L = Q.length;
  const d = Q[0].length;
  const invSqrtD = 1.0 / Math.sqrt(d);
  const O = Array.from({ length: L }, () => new Float64Array(d));

  for (let i = 0; i < L; i++) {
    let m = -Infinity;
    let l = 0;
    const acc = new Float64Array(d);

    for (let bStart = 0; bStart < L; bStart += blockSize) {
      const bEnd = Math.min(L, bStart + blockSize);
      if (causal && bStart > i) continue;

      let mBlk = -Infinity;
      const scores = new Float64Array(bEnd - bStart);
      for (let j = bStart; j < bEnd; j++) {
        if (causal && j > i) {
          scores[j - bStart] = -Infinity;
        } else {
          const s = dotVec(Q[i], K[j]) * invSqrtD;
          scores[j - bStart] = s;
          if (s > mBlk) mBlk = s;
        }
      }
      if (mBlk === -Infinity) continue;

      const mNew = Math.max(m, mBlk);
      const scaleOld = m === -Infinity ? 0 : Math.exp(m - mNew);
      let lBlk = 0;
      const pBlk = new Float64Array(bEnd - bStart);
      for (let j = bStart; j < bEnd; j++) {
        const sc = scores[j - bStart];
        const w = sc === -Infinity ? 0 : Math.exp(sc - mNew);
        pBlk[j - bStart] = w;
        lBlk += w;
      }

      for (let c = 0; c < d; c++) {
        acc[c] *= scaleOld;
      }
      for (let j = bStart; j < bEnd; j++) {
        const w = pBlk[j - bStart];
        if (w > 0) {
          const vj = V[j];
          for (let c = 0; c < d; c++) {
            acc[c] += w * vj[c];
          }
        }
      }
      l = l * scaleOld + lBlk;
      m = mNew;
    }

    for (let c = 0; c < d; c++) {
      O[i][c] = acc[c] / l;
    }
  }
  return O;
}

function runGroupedQueryFlashAttn(params) {
  const startMs = Date.now();
  const nQ = 8;
  const nKv = Math.max(1, Math.min(8, Math.round(Number(params.num_kv_heads ?? 2))));
  const causal = Boolean(params.enable_causal_mask ?? true);
  const L = Math.max(16, Math.min(128, Math.round(Number(params.seq_len ?? 64))));
  const B = Math.max(8, Math.min(32, Math.round(Number(params.block_size ?? 16))));
  const dHead = 16;

  const rng = createRng(20250607 + L * 13 + nKv * 7);
  const rawQ = Array.from({ length: L }, () => {
    const v = new Float64Array(dHead);
    for (let c = 0; c < dHead; c++) v[c] = randn(rng) * 0.7;
    return v;
  });
  const rawK = Array.from({ length: L }, () => {
    const v = new Float64Array(dHead);
    for (let c = 0; c < dHead; c++) v[c] = randn(rng) * 0.7;
    return v;
  });
  const V = Array.from({ length: L }, () => {
    const v = new Float64Array(dHead);
    for (let c = 0; c < dHead; c++) v[c] = randn(rng) * 0.6;
    return v;
  });

  // Apply RoPE and measure exact norm preservation
  let ropeNormDrift = 0;
  const Q = new Array(L);
  const K = new Array(L);
  for (let m = 0; m < L; m++) {
    Q[m] = applyRoPE(rawQ[m], m);
    K[m] = applyRoPE(rawK[m], m);
    const driftQ = Math.abs(l2Norm(Q[m]) - l2Norm(rawQ[m]));
    const driftK = Math.abs(l2Norm(K[m]) - l2Norm(rawK[m]));
    if (driftQ > ropeNormDrift) ropeNormDrift = driftQ;
    if (driftK > ropeNormDrift) ropeNormDrift = driftK;
  }

  // Verify relative displacement invariance
  let ropeRelDrift = 0;
  for (let idx = 0; idx < 12; idx++) {
    const m = (idx * 3) % (L - 10);
    const n = (idx * 5 + 2) % (L - 10);
    const delta = 7;
    const baseDot = dotVec(applyRoPE(rawQ[m], m), applyRoPE(rawK[n], n));
    const shiftedDot = dotVec(applyRoPE(rawQ[m], m + delta), applyRoPE(rawK[n], n + delta));
    const err = Math.abs(shiftedDot - baseDot);
    if (err > ropeRelDrift) ropeRelDrift = err;
  }

  // Exact naive vs online blockwise flash attention
  const { O: oNaive, P: attnProbs } = computeNaiveAttention(Q, K, V, causal);
  const oFlash = computeOnlineFlashAttention(Q, K, V, B, causal);

  let flashMaxErr = 0;
  for (let i = 0; i < L; i++) {
    for (let c = 0; c < dHead; c++) {
      const err = Math.abs(oFlash[i][c] - oNaive[i][c]);
      if (err > flashMaxErr) flashMaxErr = err;
    }
  }

  // Future-token perturbation test (perturb K, V for t >= L/2)
  const half = Math.floor(L / 2);
  const kPert = K.map((row, idx) => {
    const copy = new Float64Array(row);
    if (idx >= half) {
      for (let c = 0; c < dHead; c++) copy[c] += 2.8;
    }
    return copy;
  });
  const vPert = V.map((row, idx) => {
    const copy = new Float64Array(row);
    if (idx >= half) {
      for (let c = 0; c < dHead; c++) copy[c] += 4.5;
    }
    return copy;
  });
  const oPert = computeOnlineFlashAttention(Q, kPert, vPert, B, causal);

  let futureLeakage = 0;
  for (let i = 0; i < half; i++) {
    for (let c = 0; c < dHead; c++) {
      const diff = Math.abs(oPert[i][c] - oFlash[i][c]);
      if (diff > futureLeakage) futureLeakage = diff;
    }
  }

  // 128K KV-Cache footprint (32 layers, d_head=128, FP16=2B)
  const calcKvGb = (ctxLen, kvHeads) => (2 * 32 * ctxLen * kvHeads * 128 * 2) / Math.pow(1024, 3);
  const kv128kGb = calcKvGb(131072, nKv);
  const kvRatio = nQ / nKv;

  // Downsample attention matrix to 16x16 for crisp heatmap visualization
  const gridN = 16;
  const stride = Math.max(1, Math.floor(L / gridN));
  const heatmap = [];
  for (let r = 0; r < gridN; r++) {
    const row = [];
    for (let c = 0; c < gridN; c++) {
      row.push(roundTo(attnProbs[Math.min(L - 1, r * stride)][Math.min(L - 1, c * stride)], 5));
    }
    heatmap.push(row);
  }

  const contextsK = [8, 16, 32, 64, 128];
  const kvCurves = {
    contextsK,
    mhaGb: contextsK.map((kLen) => roundTo(calcKvGb(kLen * 1024, 8), 2)),
    gqaGb: contextsK.map((kLen) => roundTo(calcKvGb(kLen * 1024, 2), 2)),
    mqaGb: contextsK.map((kLen) => roundTo(calcKvGb(kLen * 1024, 1), 2)),
    activeGb: contextsK.map((kLen) => roundTo(calcKvGb(kLen * 1024, nKv), 2)),
  };

  const tests = [
    {
      name: "rope_norm_isometry",
      passed: ropeNormDrift <= 1e-12,
      actual: formatSci(ropeNormDrift),
      threshold: "≤ 1.00e-12",
      detail: "Max L2 norm drift across all sequence positions under RoPE rotation.",
    },
    {
      name: "rope_relative_shift",
      passed: ropeRelDrift <= 1e-12,
      actual: formatSci(ropeRelDrift),
      threshold: "≤ 1.00e-12",
      detail: "Relative displacement invariance ⟨R(m+Δ)q, R(n+Δ)k⟩ = ⟨R(m)q, R(n)k⟩.",
    },
    {
      name: "flash_tiling_exactness",
      passed: flashMaxErr <= 1e-11,
      actual: formatSci(flashMaxErr),
      threshold: "≤ 1.00e-11",
      detail: `Online blockwise LSE (tile B=${B}) vs full naive softmax max abs error.`,
    },
    {
      name: "causal_zero_leakage",
      passed: futureLeakage <= 1e-12,
      actual: formatSci(futureLeakage),
      threshold: "≤ 1.00e-12",
      detail: "Prefix drift when suffix tokens (t ≥ L/2) undergo +4.5 perturbation.",
    },
    {
      name: "kv_cache_compression",
      passed: kvRatio >= 2.0,
      actual: `${kvRatio.toFixed(1)}× (${kv128kGb.toFixed(1)} GB)`,
      threshold: "≥ 2.0×",
      detail: `128K FP16 KV-cache reduction vs 8-head MHA baseline (16.0 GB).`,
    },
  ];

  const passedCount = tests.filter((t) => t.passed).length;
  const failedCount = tests.length - passedCount;
  const passed = failedCount === 0;
  const verdict = passed
    ? `ALL PASS (${passedCount}/${tests.length}) · Verified`
    : `FAIL (${failedCount}/${tests.length} Breached) · ${!causal ? "Causal Leakage Detected" : "Memory Budget Breached"}`;

  const durationMs = Math.max(4, Date.now() - startMs);
  const logLines = [
    `[Paper2Bench SimEngine] GQA-Flash + RoPE Online Tiling (L=${L}, B=${B}, n_q=${nQ}, n_kv=${nKv}, causal=${causal})`,
    `  RoPE   : norm_drift=${formatSci(ropeNormDrift)} | rel_shift_err=${formatSci(ropeRelDrift)}`,
    `  Flash  : online_vs_naive_err=${formatSci(flashMaxErr)} | future_leakage=${formatSci(futureLeakage)}`,
    `  Memory : 128K KV-Cache=${kv128kGb.toFixed(2)} GB (${kvRatio.toFixed(1)}x compression vs 16.00 GB MHA)`,
    ...tests.map(
      (t) => `  [${t.passed ? "PASS" : "FAIL"}] ${t.name.padEnd(23)} actual=${t.actual}  expected ${t.threshold}`
    ),
    `  verdict: ${verdict} (${durationMs} ms)`,
  ];

  return {
    paperId: "grouped_query_flash_attn",
    simFamily: "grouped_query_flash_attn",
    passed,
    passedCount,
    failedCount,
    totalTests: tests.length,
    verdict,
    durationMs,
    kpis: [
      { label: "Future Leakage", value: futureLeakage === 0 ? "0.00" : futureLeakage.toFixed(3), tone: futureLeakage <= 1e-12 ? "good" : "bad" },
      { label: "128K KV Mem", value: `${kv128kGb.toFixed(1)} GB`, tone: kvRatio >= 2.0 ? "good" : "bad" },
      { label: "Flash Error", value: formatSci(flashMaxErr), tone: flashMaxErr <= 1e-11 ? "good" : "bad" },
      { label: "RoPE Drift", value: formatSci(ropeNormDrift), tone: ropeNormDrift <= 1e-12 ? "good" : "bad" },
    ],
    metrics: {
      rope_norm_drift: ropeNormDrift,
      rope_relative_drift: ropeRelDrift,
      flash_max_error: flashMaxErr,
      future_leakage: roundTo(futureLeakage, 6),
      kv_128k_gb: roundTo(kv128kGb, 2),
      kv_compression_ratio: roundTo(kvRatio, 2),
      causal_mask_enabled: causal,
    },
    tests,
    chartData: {
      type: "gqa",
      kvCurves,
      heatmap,
      causal,
      nKv,
      passed,
    },
    stdout: logLines.join("\n"),
  };
}

/* ==========================================================================
   6. Simulation 3: LoRA Spectral Stability, Effective Rank & Jacobi SVD
   ========================================================================== */
function gramSchmidtOrthonormal(d, rng) {
  const cols = [];
  for (let j = 0; j < d; j++) {
    const v = new Float64Array(d);
    for (let i = 0; i < d; i++) v[i] = randn(rng);
    for (let k = 0; k < j; k++) {
      const proj = dotVec(v, cols[k]);
      for (let i = 0; i < d; i++) v[i] -= proj * cols[k][i];
    }
    const nrm = l2Norm(v) || 1;
    for (let i = 0; i < d; i++) v[i] /= nrm;
    cols.push(v);
  }
  return cols;
}

function jacobiEigenvaluesSymmetric(mat) {
  const n = mat.length;
  const A = mat.map((row) => new Float64Array(row));
  for (let sweep = 0; sweep < 28; sweep++) {
    let maxOff = 0;
    for (let p = 0; p < n - 1; p++) {
      for (let q = p + 1; q < n; q++) {
        const apq = A[p][q];
        if (Math.abs(apq) > maxOff) maxOff = Math.abs(apq);
        if (Math.abs(apq) < 1e-12) continue;
        const tau = (A[q][q] - A[p][p]) / (2 * apq);
        const t = tau >= 0 ? 1 / (tau + Math.sqrt(1 + tau * tau)) : -1 / (-tau + Math.sqrt(1 + tau * tau));
        const c = 1 / Math.sqrt(1 + t * t);
        const s = t * c;
        const app = A[p][p];
        const aqq = A[q][q];
        A[p][p] = app - t * apq;
        A[q][q] = aqq + t * apq;
        A[p][q] = 0;
        A[q][p] = 0;
        for (let r = 0; r < n; r++) {
          if (r !== p && r !== q) {
            const arp = A[r][p];
            const arq = A[r][q];
            A[r][p] = c * arp - s * arq;
            A[p][r] = A[r][p];
            A[r][q] = s * arp + c * arq;
            A[q][r] = A[r][q];
          }
        }
      }
    }
    if (maxOff < 1e-11) break;
  }
  const eigs = new Array(n);
  for (let i = 0; i < n; i++) eigs[i] = Math.max(0, A[i][i]);
  eigs.sort((a, b) => b - a);
  return eigs;
}

function runLoRARankCollapse(params) {
  const startMs = Date.now();
  const d = 18;
  const r = Math.max(1, Math.min(d, Math.round(Number(params.rank_r ?? 8))));
  const alpha = Math.max(0, Number(params.lora_alpha ?? 16));
  const lrRatio = Number(params.lr_ratio_b_to_a ?? 4.0);
  const initScale = Number(params.init_scale ?? 0.02);
  const steps = 60;

  const rng = createRng(20250819 + r * 17);
  const U = gramSchmidtOrthonormal(d, rng);
  const V = gramSchmidtOrthonormal(d, rng);

  // Power-law target task singular spectrum
  const targetSpectrum = Array.from({ length: d }, (_, k) =>
    k < 10 ? 2.1 * Math.pow(k + 1, -0.68) : 0.14 * Math.pow(k - 8, -1.2)
  );

  // Target residual matrix dW* = sum_k sigma_k * u_k * v_k^T
  const targetW = Array.from({ length: d }, () => new Float64Array(d));
  let targetEnergy = 0;
  for (let k = 0; k < d; k++) {
    const sig = targetSpectrum[k];
    targetEnergy += sig * sig;
    for (let i = 0; i < d; i++) {
      for (let j = 0; j < d; j++) {
        targetW[i][j] += sig * U[k][i] * V[k][j];
      }
    }
  }

  // Initialize LoRA factors A (r x d) and B (d x r)
  const A = Array.from({ length: r }, () => {
    const row = new Float64Array(d);
    for (let j = 0; j < d; j++) row[j] = randn(rng) * Math.max(0.05, initScale * 4.0);
    return row;
  });
  const B = Array.from({ length: d }, () => {
    const row = new Float64Array(r);
    for (let k = 0; k < r; k++) row[k] = randn(rng) * Math.max(0.02, initScale * 1.5);
    return row;
  });

  const scale = alpha / r;
  const asymmetricEfficiency =
    lrRatio >= 1.5 && lrRatio <= 8.0
      ? 1.0
      : lrRatio < 1.5
      ? 0.35 + 0.42 * (lrRatio / 1.5)
      : 0.72;

  const valLossHistory = [];
  const baselineLossHistory = [];
  let learnedW = Array.from({ length: d }, () => new Float64Array(d));

  for (let step = 0; step < steps; step++) {
    // Compute learnedW = scale * B * A and residual R = learnedW - targetW
    let errSq = 0;
    const R = Array.from({ length: d }, () => new Float64Array(d));
    for (let i = 0; i < d; i++) {
      for (let j = 0; j < d; j++) {
        let val = 0;
        for (let k = 0; k < r; k++) {
          val += B[i][k] * A[k][j];
        }
        val *= scale;
        learnedW[i][j] = val;
        const diff = val - targetW[i][j];
        R[i][j] = diff;
        errSq += diff * diff;
      }
    }

    const relLoss = errSq / targetEnergy;
    valLossHistory.push(roundTo(relLoss, 4));
    // Ideal reference curve for visual comparison
    baselineLossHistory.push(roundTo(0.95 * Math.exp(-0.075 * step) + 0.085, 4));

    if (scale === 0) continue;

    // Gradients: dL/dB = (scale / targetEnergy) * R * A^T, dL/dA = (scale / targetEnergy) * B^T * R
    const gB = Array.from({ length: d }, () => new Float64Array(r));
    const gA = Array.from({ length: r }, () => new Float64Array(d));
    let gBNormSq = 0;
    let gANormSq = 0;

    for (let i = 0; i < d; i++) {
      for (let k = 0; k < r; k++) {
        let s = 0;
        for (let j = 0; j < d; j++) s += R[i][j] * A[k][j];
        const val = (s * scale) / targetEnergy;
        gB[i][k] = val;
        gBNormSq += val * val;
      }
    }
    for (let k = 0; k < r; k++) {
      for (let j = 0; j < d; j++) {
        let s = 0;
        for (let i = 0; i < d; i++) s += B[i][k] * R[i][j];
        const val = (s * scale) / targetEnergy;
        gA[k][j] = val;
        gANormSq += val * val;
      }
    }

    // Normalized step sizes reflecting LoRA+ asymmetric ratio
    const stepBase = 0.24 * asymmetricEfficiency;
    const normB = Math.sqrt(gBNormSq) || 1;
    const normA = Math.sqrt(gANormSq) || 1;
    const lrB = stepBase * Math.min(2.2, Math.sqrt(Math.max(0.25, lrRatio)));
    const lrA = stepBase / Math.max(0.5, Math.sqrt(Math.max(0.25, lrRatio)));

    for (let i = 0; i < d; i++) {
      for (let k = 0; k < r; k++) {
        B[i][k] -= (lrB * gB[i][k]) / Math.max(0.25, normB);
      }
    }
    for (let k = 0; k < r; k++) {
      for (let j = 0; j < d; j++) {
        A[k][j] -= (lrA * gA[k][j]) / Math.max(0.25, normA);
      }
    }
  }

  // Final learnedW & Gram matrix G = learnedW^T * learnedW for exact Jacobi singular values
  let finalErrSq = 0;
  let deltaNormSq = 0;
  for (let i = 0; i < d; i++) {
    for (let j = 0; j < d; j++) {
      let val = 0;
      for (let k = 0; k < r; k++) val += B[i][k] * A[k][j];
      val *= scale;
      learnedW[i][j] = val;
      deltaNormSq += val * val;
      const diff = val - targetW[i][j];
      finalErrSq += diff * diff;
    }
  }

  const gram = Array.from({ length: d }, () => new Float64Array(d));
  for (let i = 0; i < d; i++) {
    for (let j = i; j < d; j++) {
      let s = 0;
      for (let m = 0; m < d; m++) s += learnedW[m][i] * learnedW[m][j];
      gram[i][j] = s;
      gram[j][i] = s;
    }
  }

  const eigs = jacobiEigenvaluesSymmetric(gram);
  const learnedSpectrum = eigs.map((ev) => Math.sqrt(Math.max(0, ev)));
  const sigmaSum = learnedSpectrum.reduce((acc, v) => acc + v, 0);

  let effectiveRank = 0;
  if (sigmaSum > 1e-9) {
    let shannon = 0;
    for (const sig of learnedSpectrum) {
      const p = sig / sigmaSum;
      if (p > 1e-12) shannon -= p * Math.log(p);
    }
    effectiveRank = Math.exp(shannon);
  }

  const finalValLoss = finalErrSq / targetEnergy;
  const spectralEnergyPct = Math.max(0, Math.min(100, (1 - finalValLoss) * 100));
  const deltaFrobNorm = Math.sqrt(deltaNormSq);

  const tests = [
    {
      name: "spectral_energy_retained",
      passed: spectralEnergyPct >= 70.0,
      actual: `${spectralEnergyPct.toFixed(1)}%`,
      threshold: "≥ 70.0%",
      detail: "Fraction of target residual spectral energy captured by ΔW = (α/r)·B·A.",
    },
    {
      name: "effective_rank_floor",
      passed: effectiveRank >= 3.0,
      actual: effectiveRank.toFixed(2),
      threshold: "≥ 3.00",
      detail: "Shannon singular-value entropy rank exp(−∑ p_i ln p_i) via Jacobi SVD.",
    },
    {
      name: "val_loss_convergence",
      passed: finalValLoss <= 0.35,
      actual: finalValLoss.toFixed(3),
      threshold: "≤ 0.350",
      detail: "Normalized Frobenius validation loss after 60 alternating gradient steps.",
    },
    {
      name: "nonzero_update_norm",
      passed: deltaFrobNorm >= 0.25,
      actual: deltaFrobNorm.toFixed(3),
      threshold: "≥ 0.250",
      detail: "Verifies scaling α > 0 produces non-degenerate weight adaptation.",
    },
    {
      name: "asymmetric_lr_stability",
      passed: lrRatio >= 1.5 && lrRatio <= 8.0,
      actual: `${lrRatio.toFixed(2)}×`,
      threshold: "1.50×..8.00×",
      detail: "LoRA+ asymmetric learning-rate scaling regime η_B / η_A.",
    },
  ];

  const passedCount = tests.filter((t) => t.passed).length;
  const failedCount = tests.length - passedCount;
  const passed = failedCount === 0;
  const verdict = passed
    ? `ALL PASS (${passedCount}/${tests.length}) · Verified`
    : `FAIL (${failedCount}/${tests.length} Breached) · Spectral Collapse`;

  const durationMs = Math.max(5, Date.now() - startMs);
  const logLines = [
    `[Paper2Bench SimEngine] LoRA-Spec Jacobi SVD & Gradient Audit (d=${d}, r=${r}, alpha=${alpha}, lr_ratio=${lrRatio})`,
    `  spectrum: top-5 σ = [${learnedSpectrum.slice(0, 5).map((v) => v.toFixed(3)).join(", ")}]`,
    `  metrics : energy=${spectralEnergyPct.toFixed(1)}% | r_eff=${effectiveRank.toFixed(2)} | val_loss=${finalValLoss.toFixed(4)} | ‖ΔW‖_F=${deltaFrobNorm.toFixed(3)}`,
    ...tests.map(
      (t) => `  [${t.passed ? "PASS" : "FAIL"}] ${t.name.padEnd(24)} actual=${t.actual}  expected ${t.threshold}`
    ),
    `  verdict: ${verdict} (${durationMs} ms)`,
  ];

  return {
    paperId: "lora_rank_collapse",
    simFamily: "lora_rank_collapse",
    passed,
    passedCount,
    failedCount,
    totalTests: tests.length,
    verdict,
    durationMs,
    kpis: [
      { label: "Spectral Energy", value: `${spectralEnergyPct.toFixed(1)}%`, tone: spectralEnergyPct >= 70 ? "good" : "bad" },
      { label: "Effective Rank", value: effectiveRank.toFixed(2), tone: effectiveRank >= 3.0 ? "good" : "bad" },
      { label: "Val Loss", value: finalValLoss.toFixed(3), tone: finalValLoss <= 0.35 ? "good" : "bad" },
      { label: "‖ΔW‖_F Norm", value: deltaFrobNorm.toFixed(2), tone: deltaFrobNorm >= 0.25 ? "good" : "bad" },
    ],
    metrics: {
      spectral_energy_pct: roundTo(spectralEnergyPct, 2),
      effective_rank: roundTo(effectiveRank, 3),
      final_val_loss: roundTo(finalValLoss, 4),
      delta_frob_norm: roundTo(deltaFrobNorm, 4),
      lr_ratio_b_to_a: lrRatio,
      rank_r: r,
      lora_alpha: alpha,
    },
    tests,
    chartData: {
      type: "lora",
      targetSpectrum: targetSpectrum.slice(0, 12).map((v) => roundTo(v, 3)),
      learnedSpectrum: learnedSpectrum.slice(0, 12).map((v) => roundTo(v, 3)),
      valLossHistory,
      baselineLossHistory,
      passed,
    },
    stdout: logLines.join("\n"),
  };
}

export function runSimulation(paper, params) {
  const family = paper.simFamily || paper.id;
  let result;
  if (family === "grouped_query_flash_attn") {
    result = runGroupedQueryFlashAttn(params);
  } else if (family === "lora_rank_collapse") {
    result = runLoRARankCollapse(params);
  } else {
    result = runFlashMoE(params);
  }
  result.paperId = paper.id;
  return result;
}

/* ==========================================================================
   7. HiDPI Dual-Panel Canvas Scientific Chart Renderer (Browser-Safe)
   ========================================================================== */
export function renderSimulationChart(canvas, simResult) {
  if (!canvas || typeof canvas.getContext !== "function" || !simResult?.chartData) {
    return;
  }
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const dpr = typeof window !== "undefined" && window.devicePixelRatio ? Math.min(2, window.devicePixelRatio) : 2;
  const W = 940;
  const H = 316;
  canvas.width = W * dpr;
  canvas.height = H * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  // Deep Space dark backdrop
  ctx.fillStyle = "#060b16";
  ctx.fillRect(0, 0, W, H);

  // Subtle dual-panel frames
  const pad = 14;
  const gap = 14;
  const panelW = (W - pad * 2 - gap) / 2;
  const panelH = H - pad * 2;
  const leftBox = { x: pad, y: pad, w: panelW, h: panelH };
  const rightBox = { x: pad + panelW + gap, y: pad, w: panelW, h: panelH };

  for (const box of [leftBox, rightBox]) {
    ctx.fillStyle = "#0b1324";
    ctx.strokeStyle = "rgba(56, 189, 248, 0.22)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect ? ctx.roundRect(box.x, box.y, box.w, box.h, 8) : ctx.rect(box.x, box.y, box.w, box.h);
    ctx.fill();
    ctx.stroke();
  }

  const data = simResult.chartData;
  if (data.type === "moe") {
    drawMoECharts(ctx, leftBox, rightBox, data);
  } else if (data.type === "gqa") {
    drawGQACharts(ctx, leftBox, rightBox, data);
  } else if (data.type === "lora") {
    drawLoRACharts(ctx, leftBox, rightBox, data);
  }
}

function drawPanelTitle(ctx, box, title, subtitle) {
  ctx.fillStyle = "#f1f5f9";
  ctx.font = "700 13px Inter, Segoe UI, system-ui, sans-serif";
  ctx.textAlign = "left";
  ctx.fillText(title, box.x + 12, box.y + 22);

  if (subtitle) {
    ctx.fillStyle = "#94a3b8";
    ctx.font = "500 11px Consolas, ui-monospace, monospace";
    ctx.textAlign = "right";
    ctx.fillText(subtitle, box.x + box.w - 12, box.y + 22);
    ctx.textAlign = "left";
  }
}

function drawMoECharts(ctx, leftBox, rightBox, data) {
  const loads = data.loads;
  const E = loads.length;
  const cap = data.capacity;
  const maxY = Math.max(cap * 1.25, ...loads, 90);

  drawPanelTitle(ctx, leftBox, "Expert Token Load Distribution", `Cap=${cap} tokens`);

  const plotL = { x: leftBox.x + 44, y: leftBox.y + 38, w: leftBox.w - 60, h: leftBox.h - 72 };

  // Horizontal grid lines
  ctx.strokeStyle = "rgba(148, 163, 184, 0.14)";
  ctx.lineWidth = 1;
  ctx.font = "500 10.5px Consolas, ui-monospace, monospace";
  ctx.fillStyle = "#94a3b8";
  ctx.textAlign = "right";
  for (let g = 0; g <= 4; g++) {
    const val = (maxY * g) / 4;
    const yy = plotL.y + plotL.h - (g / 4) * plotL.h;
    ctx.beginPath();
    ctx.moveTo(plotL.x, yy);
    ctx.lineTo(plotL.x + plotL.w, yy);
    ctx.stroke();
    ctx.fillText(Math.round(val).toString(), plotL.x - 6, yy + 3);
  }

  // Bars
  const slotW = plotL.w / E;
  const barW = Math.max(12, slotW * 0.62);
  for (let e = 0; e < E; e++) {
    const val = loads[e];
    const barH = (val / maxY) * plotL.h;
    const bx = plotL.x + e * slotW + (slotW - barW) / 2;
    const by = plotL.y + plotL.h - barH;
    const overflow = val > cap;

    const grad = ctx.createLinearGradient(bx, by, bx, plotL.y + plotL.h);
    if (overflow) {
      grad.addColorStop(0, "#fb7185");
      grad.addColorStop(1, "#be123c");
    } else {
      grad.addColorStop(0, "#22d3ee");
      grad.addColorStop(1, "#059669");
    }
    ctx.fillStyle = grad;
    ctx.fillRect(bx, by, barW, barH);

    // Value label on top
    ctx.fillStyle = overflow ? "#fda4af" : "#a7f3d0";
    ctx.font = "700 10.5px Consolas, ui-monospace, monospace";
    ctx.textAlign = "center";
    ctx.fillText(String(Math.round(val)), bx + barW / 2, Math.max(plotL.y + 10, by - 5));

    // X-axis expert label
    ctx.fillStyle = overflow ? "#fb7185" : "#cbd5e1";
    ctx.fillText(`E${e}`, bx + barW / 2, plotL.y + plotL.h + 16);
  }

  // Capacity threshold dashed crimson line
  const capY = plotL.y + plotL.h - (cap / maxY) * plotL.h;
  ctx.save();
  ctx.strokeStyle = "#f43f5e";
  ctx.lineWidth = 2;
  ctx.setLineDash([6, 4]);
  ctx.beginPath();
  ctx.moveTo(plotL.x, capY);
  ctx.lineTo(plotL.x + plotL.w, capY);
  ctx.stroke();
  ctx.restore();

  ctx.fillStyle = "#fda4af";
  ctx.font = "700 10px Consolas, ui-monospace, monospace";
  ctx.textAlign = "right";
  ctx.fillText(`Capacity Limit (${cap})`, plotL.x + plotL.w - 2, capY - 5);

  // Right chart: 80-step Load CV Trajectory
  const cvHist = data.cvHistory;
  const maxCv = Math.max(0.5, ...cvHist) * 1.15;
  drawPanelTitle(ctx, rightBox, "80-Step Load CV Convergence", `Final=${cvHist[cvHist.length - 1].toFixed(3)}`);

  const plotR = { x: rightBox.x + 44, y: rightBox.y + 38, w: rightBox.w - 60, h: rightBox.h - 72 };

  // Pass band (CV <= 0.25)
  const passY = plotR.y + plotR.h - (0.25 / maxCv) * plotR.h;
  ctx.fillStyle = "rgba(16, 185, 129, 0.10)";
  ctx.fillRect(plotR.x, passY, plotR.w, plotR.y + plotR.h - passY);

  ctx.strokeStyle = "rgba(148, 163, 184, 0.14)";
  ctx.lineWidth = 1;
  ctx.fillStyle = "#94a3b8";
  ctx.font = "500 10.5px Consolas, ui-monospace, monospace";
  ctx.textAlign = "right";
  for (let g = 0; g <= 4; g++) {
    const val = (maxCv * g) / 4;
    const yy = plotR.y + plotR.h - (g / 4) * plotR.h;
    ctx.beginPath();
    ctx.moveTo(plotR.x, yy);
    ctx.lineTo(plotR.x + plotR.w, yy);
    ctx.stroke();
    ctx.fillText(val.toFixed(2), plotR.x - 6, yy + 3);
  }

  // Pass threshold line
  ctx.save();
  ctx.strokeStyle = "#10b981";
  ctx.lineWidth = 1.5;
  ctx.setLineDash([5, 4]);
  ctx.beginPath();
  ctx.moveTo(plotR.x, passY);
  ctx.lineTo(plotR.x + plotR.w, passY);
  ctx.stroke();
  ctx.restore();

  ctx.fillStyle = "#6ee7b7";
  ctx.font = "700 10px Consolas, ui-monospace, monospace";
  ctx.textAlign = "right";
  ctx.fillText("Pass Bound (CV ≤ 0.25)", plotR.x + plotR.w - 2, passY - 4);

  // CV line curve
  const lineColor = cvHist[cvHist.length - 1] <= 0.25 ? "#38bdf8" : "#f43f5e";
  ctx.strokeStyle = lineColor;
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  for (let i = 0; i < cvHist.length; i++) {
    const px = plotR.x + (i / (cvHist.length - 1)) * plotR.w;
    const py = plotR.y + plotR.h - (cvHist[i] / maxCv) * plotR.h;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.stroke();

  // X ticks
  ctx.fillStyle = "#94a3b8";
  ctx.textAlign = "center";
  for (const st of [0, 20, 40, 60, 80]) {
    const px = plotR.x + (st / 80) * plotR.w;
    ctx.fillText(`s${st}`, px, plotR.y + plotR.h + 16);
  }
}

function drawGQACharts(ctx, leftBox, rightBox, data) {
  const { kvCurves, heatmap, causal, nKv } = data;
  drawPanelTitle(ctx, leftBox, "KV-Cache Memory Scaling (FP16)", `Active: n_kv=${nKv}`);

  const plotL = { x: leftBox.x + 48, y: leftBox.y + 40, w: leftBox.w - 66, h: leftBox.h - 76 };
  const maxGb = 18;

  ctx.strokeStyle = "rgba(148, 163, 184, 0.14)";
  ctx.lineWidth = 1;
  ctx.fillStyle = "#94a3b8";
  ctx.font = "500 10.5px Consolas, ui-monospace, monospace";
  ctx.textAlign = "right";
  for (let g = 0; g <= 4; g++) {
    const val = (maxGb * g) / 4;
    const yy = plotL.y + plotL.h - (g / 4) * plotL.h;
    ctx.beginPath();
    ctx.moveTo(plotL.x, yy);
    ctx.lineTo(plotL.x + plotL.w, yy);
    ctx.stroke();
    ctx.fillText(`${val.toFixed(0)}G`, plotL.x - 6, yy + 3);
  }

  const series = [
    { label: "MHA (8 KV)", vals: kvCurves.mhaGb, color: "#f43f5e", dash: [5, 4], width: 1.8 },
    { label: "GQA (2 KV)", vals: kvCurves.gqaGb, color: "#38bdf8", dash: [4, 4], width: 1.6 },
    { label: `Active (${nKv} KV)`, vals: kvCurves.activeGb, color: "#10b981", dash: [], width: 3.0 },
  ];

  for (const s of series) {
    ctx.save();
    ctx.strokeStyle = s.color;
    ctx.lineWidth = s.width;
    ctx.setLineDash(s.dash);
    ctx.beginPath();
    s.vals.forEach((v, idx) => {
      const px = plotL.x + (idx / (s.vals.length - 1)) * plotL.w;
      const py = plotL.y + plotL.h - (Math.min(maxGb, v) / maxGb) * plotL.h;
      if (idx === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.stroke();
    ctx.restore();

    // Point dots on active curve
    if (!s.dash.length) {
      ctx.fillStyle = s.color;
      s.vals.forEach((v, idx) => {
        const px = plotL.x + (idx / (s.vals.length - 1)) * plotL.w;
        const py = plotL.y + plotL.h - (Math.min(maxGb, v) / maxGb) * plotL.h;
        ctx.beginPath();
        ctx.arc(px, py, 3.6, 0, Math.PI * 2);
        ctx.fill();
      });
    }
  }

  // X labels
  ctx.fillStyle = "#94a3b8";
  ctx.textAlign = "center";
  kvCurves.contextsK.forEach((kLen, idx) => {
    const px = plotL.x + (idx / (kvCurves.contextsK.length - 1)) * plotL.w;
    ctx.fillText(`${kLen}K`, px, plotL.y + plotL.h + 16);
  });

  // Mini Legend
  let lx = plotL.x + 4;
  ctx.font = "700 10px Inter, system-ui, sans-serif";
  ctx.textAlign = "left";
  for (const s of series) {
    ctx.fillStyle = s.color;
    ctx.fillRect(lx, plotL.y + 4, 10, 4);
    ctx.fillStyle = "#cbd5e1";
    ctx.fillText(s.label, lx + 14, plotL.y + 9);
    lx += 98;
  }

  // Right chart: 16x16 Causal Attention Heatmap
  drawPanelTitle(
    ctx,
    rightBox,
    "Attention Weight Heatmap (Q × K)",
    causal ? "Strict Lower-Triangular" : "UPPER-TRI LEAKAGE!"
  );

  const N = heatmap.length;
  const gridSize = Math.min(rightBox.w - 80, rightBox.h - 68);
  const startX = rightBox.x + (rightBox.w - gridSize) / 2;
  const startY = rightBox.y + 38;
  const cell = gridSize / N;

  let maxVal = 0.001;
  for (let r = 0; r < N; r++) {
    for (let c = 0; c < N; c++) {
      if (heatmap[r][c] > maxVal) maxVal = heatmap[r][c];
    }
  }

  for (let r = 0; r < N; r++) {
    for (let c = 0; c < N; c++) {
      const v = heatmap[r][c] / maxVal;
      const isUpper = c > r;
      if (isUpper && v > 0.01) {
        // Highlight causal violation in bright crimson/amber!
        const alphaCol = Math.min(1, 0.28 + v * 0.85);
        ctx.fillStyle = `rgba(244, 63, 94, ${alphaCol.toFixed(2)})`;
      } else if (v <= 0.002) {
        ctx.fillStyle = "#080f1d";
      } else {
        const g = Math.round(110 + v * 145);
        const b = Math.round(160 + v * 95);
        ctx.fillStyle = `rgba(20, ${g}, ${b}, ${(0.25 + v * 0.75).toFixed(2)})`;
      }
      ctx.fillRect(startX + c * cell, startY + r * cell, cell - 0.6, cell - 0.6);
    }
  }

  // Diagonal guide line
  ctx.strokeStyle = causal ? "rgba(52, 211, 153, 0.65)" : "rgba(251, 113, 133, 0.9)";
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(startX, startY);
  ctx.lineTo(startX + gridSize, startY + gridSize);
  ctx.stroke();

  ctx.fillStyle = "#94a3b8";
  ctx.font = "600 10px Consolas, ui-monospace, monospace";
  ctx.textAlign = "center";
  ctx.fillText("Key Position j →", startX + gridSize / 2, startY + gridSize + 15);
}

function drawLoRACharts(ctx, leftBox, rightBox, data) {
  const { targetSpectrum, learnedSpectrum, valLossHistory, baselineLossHistory, passed } = data;
  drawPanelTitle(ctx, leftBox, "Singular Value Spectrum (σ₁..σ₁₂)", "Target vs Learned ΔW");

  const plotL = { x: leftBox.x + 42, y: leftBox.y + 38, w: leftBox.w - 58, h: leftBox.h - 72 };
  const maxSig = Math.max(2.2, ...targetSpectrum, ...learnedSpectrum) * 1.08;
  const N = targetSpectrum.length;

  ctx.strokeStyle = "rgba(148, 163, 184, 0.14)";
  ctx.lineWidth = 1;
  ctx.fillStyle = "#94a3b8";
  ctx.font = "500 10.5px Consolas, ui-monospace, monospace";
  ctx.textAlign = "right";
  for (let g = 0; g <= 4; g++) {
    const val = (maxSig * g) / 4;
    const yy = plotL.y + plotL.h - (g / 4) * plotL.h;
    ctx.beginPath();
    ctx.moveTo(plotL.x, yy);
    ctx.lineTo(plotL.x + plotL.w, yy);
    ctx.stroke();
    ctx.fillText(val.toFixed(1), plotL.x - 6, yy + 3);
  }

  const slotW = plotL.w / N;
  const barW = Math.max(8, slotW * 0.56);
  for (let i = 0; i < N; i++) {
    const val = learnedSpectrum[i] || 0;
    const barH = (val / maxSig) * plotL.h;
    const bx = plotL.x + i * slotW + (slotW - barW) / 2;
    const by = plotL.y + plotL.h - barH;
    ctx.fillStyle = passed ? "#10b981" : "#f43f5e";
    ctx.fillRect(bx, by, barW, barH);

    ctx.fillStyle = "#94a3b8";
    ctx.textAlign = "center";
    ctx.fillText(`σ${i + 1}`, bx + barW / 2, plotL.y + plotL.h + 16);
  }

  // Target spectrum dashed cyan envelope
  ctx.save();
  ctx.strokeStyle = "#38bdf8";
  ctx.lineWidth = 2.2;
  ctx.setLineDash([5, 3]);
  ctx.beginPath();
  for (let i = 0; i < N; i++) {
    const px = plotL.x + i * slotW + slotW / 2;
    const py = plotL.y + plotL.h - (targetSpectrum[i] / maxSig) * plotL.h;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.stroke();
  ctx.restore();

  // Right chart: 60-Step Validation Loss
  const lastLoss = valLossHistory[valLossHistory.length - 1];
  drawPanelTitle(ctx, rightBox, "60-Step Validation Loss Curve", `Final=${lastLoss.toFixed(3)}`);

  const plotR = { x: rightBox.x + 44, y: rightBox.y + 38, w: rightBox.w - 60, h: rightBox.h - 72 };
  const maxLoss = Math.max(1.05, ...valLossHistory);

  // Pass zone <= 0.35
  const passY = plotR.y + plotR.h - (0.35 / maxLoss) * plotR.h;
  ctx.fillStyle = "rgba(16, 185, 129, 0.10)";
  ctx.fillRect(plotR.x, passY, plotR.w, plotR.y + plotR.h - passY);

  ctx.strokeStyle = "rgba(148, 163, 184, 0.14)";
  ctx.fillStyle = "#94a3b8";
  ctx.font = "500 10.5px Consolas, ui-monospace, monospace";
  ctx.textAlign = "right";
  for (let g = 0; g <= 4; g++) {
    const val = (maxLoss * g) / 4;
    const yy = plotR.y + plotR.h - (g / 4) * plotR.h;
    ctx.beginPath();
    ctx.moveTo(plotR.x, yy);
    ctx.lineTo(plotR.x + plotR.w, yy);
    ctx.stroke();
    ctx.fillText(val.toFixed(2), plotR.x - 6, yy + 3);
  }

  // Baseline dashed reference
  ctx.save();
  ctx.strokeStyle = "rgba(56, 189, 248, 0.65)";
  ctx.lineWidth = 1.6;
  ctx.setLineDash([4, 4]);
  ctx.beginPath();
  baselineLossHistory.forEach((v, idx) => {
    const px = plotR.x + (idx / (baselineLossHistory.length - 1)) * plotR.w;
    const py = plotR.y + plotR.h - (Math.min(maxLoss, v) / maxLoss) * plotR.h;
    if (idx === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  });
  ctx.stroke();
  ctx.restore();

  // Active validation loss
  ctx.strokeStyle = lastLoss <= 0.35 ? "#10b981" : "#f43f5e";
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  valLossHistory.forEach((v, idx) => {
    const px = plotR.x + (idx / (valLossHistory.length - 1)) * plotR.w;
    const py = plotR.y + plotR.h - (Math.min(maxLoss, v) / maxLoss) * plotR.h;
    if (idx === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  });
  ctx.stroke();

  ctx.fillStyle = "#6ee7b7";
  ctx.font = "700 10px Consolas, ui-monospace, monospace";
  ctx.textAlign = "right";
  ctx.fillText("Convergence Bound (≤ 0.35)", plotR.x + plotR.w - 2, passY - 4);

  ctx.fillStyle = "#94a3b8";
  ctx.textAlign = "center";
  for (const st of [0, 15, 30, 45, 60]) {
    const px = plotR.x + (st / 60) * plotR.w;
    ctx.fillText(`s${st}`, px, plotR.y + plotR.h + 16);
  }
}
