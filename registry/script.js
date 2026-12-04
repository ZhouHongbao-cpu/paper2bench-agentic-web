// ReproRegistry — Independent ML Reproducibility & Fragility Registry.
// Exports RegistryApp (with static RegistryApp.page) so page UI controls, site-actions.js,
// site.js and bridge/bridge-actions.js share one authoritative dataset and validation rules.

const BASELINES = [
  {
    paperId: "flash_moe_router",
    title: "Sparse Top-2 Gating MoE with Differentiable Load-Balancing Auxiliary Loss",
    venue: "NeurIPS / ICLR Sparse Routing Track",
    historicalReproRatePct: 74.2,
    verifiedAttempts: 31,
    totalAttempts: 42,
    recommendedSafeParams: {
      aux_loss_weight: 0.02,
      capacity_factor: 1.25,
      num_experts: 8,
      top_k: 2,
    },
    verifiedMetricTargets: {
      loadBalanceCV: "< 0.15",
      tokenDropRatePct: "< 2.0%",
      routerEntropyRatio: ">= 0.90",
      maxExpertSharePct: "< 20%",
    },
    dominantFailureCause: "Setting aux_loss_weight=0.0 triggers winner-take-all expert routing collapse (E3 saturation > 65% and CV > 1.8).",
    communityBaselines: [
      {
        lab: "ETH Zurich Systems ML Group",
        date: "2026-08-19",
        verdict: "PASS",
        summary: "CV=0.072, Drop=0.0%, Entropy=0.985 at aux_loss_weight=0.02, capacity_factor=1.25",
      },
      {
        lab: "Toronto Sparse Scaling Lab",
        date: "2026-09-11",
        verdict: "FAIL (Ablation)",
        summary: "aux_loss_weight=0.0 collapsed 71% tokens onto one expert; drop rate jumped to 31.4%",
      },
    ],
  },
  {
    paperId: "grouped_query_flash_attn",
    title: "Grouped-Query Causal Attention with RoPE & Online Flash Tiling",
    venue: "EMNLP / ICML Efficient Attention Track",
    historicalReproRatePct: 81.6,
    verifiedAttempts: 40,
    totalAttempts: 49,
    recommendedSafeParams: {
      num_kv_heads: 2,
      enable_causal_mask: true,
      seq_len: 64,
      block_size: 16,
    },
    verifiedMetricTargets: {
      ropeNormDrift: "< 1e-12",
      futureTokenLeakage: "< 1e-12",
      onlineTilingMaxError: "< 1e-6",
      kvCacheSavingsPct: ">= 75% (4:1 Q:KV)",
    },
    dominantFailureCause: "Misaligned diagonal tile masking or disabling enable_causal_mask causes silent future-token leakage (> 0.15).",
    communityBaselines: [
      {
        lab: "Berkeley Long-Context Collective",
        date: "2026-09-03",
        verdict: "PASS",
        summary: "RoPE norm drift 2.2e-16, future leakage 0.0, tiling error 4.1e-16 (num_kv_heads=2)",
      },
      {
        lab: "Kyoto Inference Audit Team",
        date: "2026-10-02",
        verdict: "FAIL (Ablation)",
        summary: "Disabling block causal mask leaked future logits (delta=0.284) despite normal training loss",
      },
    ],
  },
  {
    paperId: "lora_rank_collapse",
    title: "Low-Rank Adaptation (LoRA) Spectral Stability & Rank Collapse",
    venue: "ICLR / ICML Parameter-Efficient Fine-Tuning Track",
    historicalReproRatePct: 73.5,
    verifiedAttempts: 25,
    totalAttempts: 34,
    recommendedSafeParams: {
      rank_r: 8,
      lora_alpha: 16,
      lr_ratio_b_to_a: 4.0,
      init_scale: 0.02,
    },
    verifiedMetricTargets: {
      spectralEnergyRetentionPct: ">= 85%",
      effectiveRank: ">= 4.5",
      gradAlignmentScore: ">= 0.80",
      valLossDelta: "<= 0.05 vs full fine-tune",
    },
    dominantFailureCause: "rank_r=1 forces rank-1 spectral collapse (< 45% energy); lr_ratio_b_to_a <= 0.25 starves B-matrix feature learning.",
    communityBaselines: [
      {
        lab: "Stanford Spectral Adaptation Lab",
        date: "2026-08-27",
        verdict: "PASS",
        summary: "r=8, alpha=16, lr_ratio=4.0 retained 93.4% spectral energy with effective rank 6.42",
      },
      {
        lab: "Munich PEFT Repro Audit",
        date: "2026-10-14",
        verdict: "FAIL (Ablation)",
        summary: "r=1 collapsed effective rank to 1.00 (38.2% spectral energy) and degraded validation loss",
      },
    ],
  },
];

const FRAGILITY_TRAPS = [
  {
    trapId: "trap_moe_zero_aux",
    paperId: "flash_moe_router",
    severity: "critical",
    parameter: "aux_loss_weight",
    triggerCondition: "aux_loss_weight == 0.0",
    failureSignature: "Routing collapse: >65% of tokens concentrate onto a single hot expert (e.g. E3), load CV spikes above 1.8, and token drop rate breaches 25%.",
    safeBound: "Keep aux_loss_weight in [0.01, 0.05] (recommended: 0.02).",
  },
  {
    trapId: "trap_moe_tight_capacity",
    paperId: "flash_moe_router",
    severity: "high",
    parameter: "capacity_factor",
    triggerCondition: "capacity_factor < 0.85",
    failureSignature: "Hard buffer truncation drops >15% of routed tokens even under near-uniform gate probabilities, stalling convergence.",
    safeBound: "Keep capacity_factor >= 1.10 (recommended: 1.25).",
  },
  {
    trapId: "trap_gqa_no_causal_mask",
    paperId: "grouped_query_flash_attn",
    severity: "critical",
    parameter: "enable_causal_mask",
    triggerCondition: "enable_causal_mask == false",
    failureSignature: "Autoregressive future-token leakage: perturbation at position t+k alters output at position t (delta > 0.15), invalidating perplexity.",
    safeBound: "Always enforce enable_causal_mask = true inside every tiled diagonal block.",
  },
  {
    trapId: "trap_gqa_mqa_compression",
    paperId: "grouped_query_flash_attn",
    severity: "moderate",
    parameter: "num_kv_heads",
    triggerCondition: "num_kv_heads == 1 (extreme MQA 8:1 compression)",
    failureSignature: "Maximizes KV-Cache memory savings (87.5%) but increases attention head interference on multi-hop retrieval tasks.",
    safeBound: "Use num_kv_heads = 2 or 4 when quality parity is prioritized over peak memory savings.",
  },
  {
    trapId: "trap_lora_rank_one",
    paperId: "lora_rank_collapse",
    severity: "critical",
    parameter: "rank_r",
    triggerCondition: "rank_r <= 1",
    failureSignature: "Severe spectral rank collapse: effective rank collapses to 1.0, retained singular energy falls below 45%, and validation loss regresses sharply.",
    safeBound: "Keep rank_r >= 4 (recommended: 8 or 16).",
  },
  {
    trapId: "trap_lora_zero_alpha_starvation",
    paperId: "lora_rank_collapse",
    severity: "high",
    parameter: "lora_alpha / lr_ratio_b_to_a",
    triggerCondition: "lora_alpha == 0 or lr_ratio_b_to_a <= 0.25",
    failureSignature: "Adapter update vanishes (alpha=0) or B-matrix receives insufficient step size relative to A-matrix (LoRA+ asymmetry violation).",
    safeBound: "Set lora_alpha >= rank_r (e.g. 16) and lr_ratio_b_to_a in [2.0, 8.0].",
  },
];

const SEVERITY_VALUES = ["all", "critical", "high", "moderate"];

/**
 * Pure synchronous SHA-256 implementation so deterministic incident digests work in
 * both browsers and Node.js DOM stand-in tests without async race conditions.
 *
 * :param message: Input string to hash.
 * :return: Lowercase 64-char hexadecimal SHA-256 digest.
 */
function sha256Hex(message) {
  const bytes = new TextEncoder().encode(String(message));
  const K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ];
  const H = [
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ];
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  const W = new Uint32Array(64);
  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i += 1) {
      W[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i += 1) {
      const s0 = ((W[i - 15] >>> 7) | (W[i - 15] << 25)) ^ ((W[i - 15] >>> 18) | (W[i - 15] << 14)) ^ (W[i - 15] >>> 3);
      const s1 = ((W[i - 2] >>> 17) | (W[i - 2] << 15)) ^ ((W[i - 2] >>> 19) | (W[i - 2] << 13)) ^ (W[i - 2] >>> 10);
      W[i] = (W[i - 16] + s0 + W[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i += 1) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K[i] + W[i]) >>> 0;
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
    H[0] = (H[0] + a) >>> 0;
    H[1] = (H[1] + b) >>> 0;
    H[2] = (H[2] + c) >>> 0;
    H[3] = (H[3] + d) >>> 0;
    H[4] = (H[4] + e) >>> 0;
    H[5] = (H[5] + f) >>> 0;
    H[6] = (H[6] + g) >>> 0;
    H[7] = (H[7] + h) >>> 0;
  }
  return H.map((v) => v.toString(16).padStart(8, "0")).join("");
}

function deepCopy(value) {
  return JSON.parse(JSON.stringify(value));
}

function formatToday(now = new Date()) {
  const iso = now.toISOString().slice(0, 10);
  const label = new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(now);
  return { iso, label };
}

class RegistryPage {
  constructor(doc) {
    this.doc = doc;
    this.version = 1;
    this.filter = {
      paperId: "all",
      severity: "all",
      query: "",
    };
    this.submittedReports = [];
    this.bindEvents();
    this.render();
  }

  paperIds() {
    return BASELINES.map((b) => b.paperId);
  }

  bindEvents() {
    if (!this.doc) {
      return;
    }
    const applyBtn = this.doc.getElementById("apply-filter-btn");
    const resetBtn = this.doc.getElementById("reset-filter-btn");
    const paperSelect = this.doc.getElementById("filter-paper");
    const severitySelect = this.doc.getElementById("filter-severity");
    const queryInput = this.doc.getElementById("filter-query");
    const form = this.doc.getElementById("fragility-report-form");

    const applyFromControls = () => {
      this.filterRegistry({
        paperId: paperSelect.value || "all",
        severity: severitySelect.value || "all",
        query: queryInput.value || "",
      });
    };

    applyBtn.addEventListener("click", applyFromControls);
    paperSelect.addEventListener("change", applyFromControls);
    severitySelect.addEventListener("change", applyFromControls);
    resetBtn.addEventListener("click", () => {
      this.filterRegistry({ paperId: "all", severity: "all", query: "" });
    });

    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const paperField = this.doc.getElementById("report-paper-id");
      const triggerField = this.doc.getElementById("report-trigger");
      const summaryField = this.doc.getElementById("report-summary");
      const reporterField = this.doc.getElementById("report-reporter");
      const result = this.submitFragilityReport({
        paperId: paperField.value || "flash_moe_router",
        triggerCondition: triggerField.value || "",
        failureSummary: summaryField.value || "",
        reporterName: reporterField.value || "",
        expectedVersion: this.version,
      });
      if (!result.ok) {
        const errorBox = this.doc.getElementById("report-error");
        errorBox.textContent = result.reason;
        errorBox.hidden = false;
        const fieldMap = {
          paperId: paperField,
          triggerCondition: triggerField,
          failureSummary: summaryField,
          reporterName: reporterField,
        };
        const badField = fieldMap[result.field];
        if (badField) {
          badField.setCustomValidity(result.reason);
          badField.focus();
        }
        return;
      }
      paperField.setCustomValidity("");
      triggerField.setCustomValidity("");
      summaryField.setCustomValidity("");
      reporterField.setCustomValidity("");
      triggerField.value = "";
      summaryField.value = "";
      reporterField.value = "";
    });
  }

  getBaselines(args = {}) {
    const paperId = args.paperId === undefined || args.paperId === null || args.paperId === ""
      ? "all"
      : String(args.paperId).trim();
    if (paperId !== "all" && !this.paperIds().includes(paperId)) {
      return {
        ok: false,
        field: "paperId",
        reason: `Unknown paperId "${paperId}". Valid values: all, ${this.paperIds().join(", ")}.`,
      };
    }
    const baseData = RegistryApp.publicBaselines({ paperId });
    const today = formatToday();
    return {
      ok: true,
      today: today.iso,
      todayLabel: today.label,
      version: this.version,
      activeFilter: { ...this.filter },
      summary: baseData.summary,
      baselines: baseData.baselines,
      fragilityTraps: baseData.fragilityTraps,
      submittedReports: deepCopy(this.submittedReports),
      pageFacts: RegistryApp.factsIn(this.doc),
    };
  }

  filterRegistry(args = {}) {
    const paperId = args.paperId === undefined || args.paperId === null || args.paperId === ""
      ? this.filter.paperId
      : String(args.paperId).trim();
    const severity = args.severity === undefined || args.severity === null || args.severity === ""
      ? this.filter.severity
      : String(args.severity).trim().toLowerCase();
    const query = args.query === undefined || args.query === null
      ? this.filter.query
      : String(args.query).trim();

    if (paperId !== "all" && !this.paperIds().includes(paperId)) {
      return {
        ok: false,
        field: "paperId",
        reason: `Unknown paperId "${paperId}". Choose "all" or one of: ${this.paperIds().join(", ")}.`,
      };
    }
    if (!SEVERITY_VALUES.includes(severity)) {
      return {
        ok: false,
        field: "severity",
        reason: `Invalid severity "${severity}". Valid options: ${SEVERITY_VALUES.join(", ")}.`,
      };
    }
    if (query.length > 100) {
      return {
        ok: false,
        field: "query",
        reason: "Search query must be 100 characters or fewer.",
      };
    }

    this.filter = { paperId, severity, query };
    this.version += 1;
    this.render();
    const visible = this.matchingRecords();
    return {
      ok: true,
      version: this.version,
      activeFilter: { ...this.filter },
      matchedBaselines: visible.baselines.length,
      matchedTraps: visible.traps.length,
    };
  }

  checkFragilityReport(args = {}) {
    const paperId = String(args.paperId ?? "").trim();
    const triggerCondition = String(args.triggerCondition ?? "").trim();
    const failureSummary = String(args.failureSummary ?? "").trim();
    const reporterName = String(args.reporterName ?? "").trim();
    const expectedVersion = args.expectedVersion;

    if (!this.paperIds().includes(paperId)) {
      return {
        ok: false,
        field: "paperId",
        reason: `Select a tracked architecture (${this.paperIds().join(", ")}).`,
      };
    }
    if (triggerCondition.length < 3 || triggerCondition.length > 120) {
      return {
        ok: false,
        field: "triggerCondition",
        reason: "Trigger hyperparameter condition must be between 3 and 120 characters.",
      };
    }
    if (failureSummary.length < 10 || failureSummary.length > 280) {
      return {
        ok: false,
        field: "failureSummary",
        reason: "Observed failure mode summary must be between 10 and 280 characters.",
      };
    }
    if (reporterName.length < 2 || reporterName.length > 80) {
      return {
        ok: false,
        field: "reporterName",
        reason: "Reporter name must be between 2 and 80 characters.",
      };
    }
    if (typeof expectedVersion !== "number" || !Number.isInteger(expectedVersion) || expectedVersion !== this.version) {
      return {
        ok: false,
        field: "expectedVersion",
        reason: `Registry state version mismatch (expected v${this.version}, got v${expectedVersion}). Refresh the registry state and try again.`,
      };
    }
    const baseline = BASELINES.find((b) => b.paperId === paperId);
    const payload = `${paperId}|${triggerCondition}|${failureSummary}|${reporterName}|v${this.version}`;
    const digestPreview = sha256Hex(payload).slice(0, 16);
    return {
      ok: true,
      paperId,
      paperTitle: baseline.title,
      triggerCondition,
      failureSummary,
      reporterName,
      expectedVersion,
      digestPreview,
    };
  }

  submitFragilityReport(args = {}) {
    const check = this.checkFragilityReport(args);
    if (!check.ok) {
      return check;
    }
    const today = formatToday();
    const fullDigest = sha256Hex(
      `${check.paperId}|${check.triggerCondition}|${check.failureSummary}|${check.reporterName}|${today.iso}|${this.submittedReports.length + 1}`
    );
    const report = {
      incidentId: `RR-${fullDigest.slice(0, 10).toUpperCase()}`,
      paperId: check.paperId,
      paperTitle: check.paperTitle,
      triggerCondition: check.triggerCondition,
      failureSummary: check.failureSummary,
      reporterName: check.reporterName,
      loggedDate: today.iso,
      sha256: fullDigest,
    };
    this.submittedReports.unshift(report);
    this.version += 1;
    // Clear any earlier form refusal without moving focus.
    if (this.doc) {
      const errorBox = this.doc.getElementById("report-error");
      errorBox.textContent = "";
      errorBox.hidden = true;
    }
    this.render();
    return {
      ok: true,
      version: this.version,
      report: deepCopy(report),
    };
  }

  matchingRecords() {
    const q = this.filter.query.toLowerCase();
    const baselines = BASELINES.filter((item) => {
      if (this.filter.paperId !== "all" && item.paperId !== this.filter.paperId) {
        return false;
      }
      if (!q) {
        return true;
      }
      const haystack = JSON.stringify(item).toLowerCase();
      return haystack.includes(q);
    });

    const traps = FRAGILITY_TRAPS.filter((trap) => {
      if (this.filter.paperId !== "all" && trap.paperId !== this.filter.paperId) {
        return false;
      }
      if (this.filter.severity !== "all" && trap.severity !== this.filter.severity) {
        return false;
      }
      if (!q) {
        return true;
      }
      const haystack = JSON.stringify(trap).toLowerCase();
      return haystack.includes(q);
    });

    return { baselines, traps };
  }

  render() {
    if (!this.doc) {
      return;
    }
    const { baselines, traps } = this.matchingRecords();

    const paperSelect = this.doc.getElementById("filter-paper");
    const severitySelect = this.doc.getElementById("filter-severity");
    const queryInput = this.doc.getElementById("filter-query");
    paperSelect.value = this.filter.paperId;
    severitySelect.value = this.filter.severity;
    queryInput.value = this.filter.query;

    const kpiReports = this.doc.getElementById("kpi-reports");
    kpiReports.textContent = String(this.submittedReports.length);

    const versionBadge = this.doc.getElementById("state-version-badge");
    versionBadge.textContent = `v${this.version}`;

    const filterStatus = this.doc.getElementById("filter-status");
    const querySuffix = this.filter.query ? ` matching "${this.filter.query}"` : "";
    filterStatus.textContent = `Showing ${baselines.length} architecture baseline(s) and ${traps.length} fragility trap(s)${querySuffix}.`;

    const baselinesHost = this.doc.getElementById("baselines-list");
    const baselineNodes = [];
    if (!baselines.length) {
      const empty = this.doc.createElement("p");
      empty.className = "empty-state";
      empty.textContent = "No benchmark architectures match the current filter.";
      baselineNodes.push(empty);
    } else {
      for (const item of baselines) {
        const card = this.doc.createElement("article");
        card.className = "baseline-card";
        const top = this.doc.createElement("div");
        top.className = "baseline-top";
        const titleWrap = this.doc.createElement("div");
        const title = this.doc.createElement("h3");
        title.className = "baseline-title";
        title.textContent = item.title;
        const venue = this.doc.createElement("div");
        venue.className = "baseline-venue";
        venue.textContent = `${item.paperId} · ${item.venue}`;
        titleWrap.append(title, venue);

        const rate = this.doc.createElement("span");
        rate.className = "repro-badge";
        rate.textContent = `${item.historicalReproRatePct}% Repro (${item.verifiedAttempts}/${item.totalAttempts})`;
        top.append(titleWrap, rate);

        const metaGrid = this.doc.createElement("div");
        metaGrid.className = "baseline-meta-grid";
        const safeLine = this.doc.createElement("div");
        safeLine.className = "baseline-meta-col";
        const safeStrong = this.doc.createElement("strong");
        safeStrong.className = "meta-col-label";
        safeStrong.textContent = "Verified Safe Defaults";
        const paramChips = this.doc.createElement("div");
        paramChips.className = "param-chip-list";
        for (const [paramKey, paramVal] of Object.entries(item.recommendedSafeParams)) {
          const chip = this.doc.createElement("span");
          chip.className = "param-chip";
          chip.textContent = `${paramKey} = ${paramVal}`;
          paramChips.append(chip);
        }
        safeLine.append(safeStrong, paramChips);

        const failLine = this.doc.createElement("div");
        failLine.className = "baseline-meta-col";
        const failStrong = this.doc.createElement("strong");
        failStrong.className = "meta-col-label";
        failStrong.textContent = "Primary Failure Mode";
        const failText = this.doc.createElement("div");
        failText.className = "meta-col-text";
        failText.textContent = item.dominantFailureCause;
        failLine.append(failStrong, failText);
        metaGrid.append(safeLine, failLine);

        const runsWrap = this.doc.createElement("div");
        runsWrap.className = "community-runs";
        for (const run of item.communityBaselines) {
          const row = this.doc.createElement("div");
          row.className = "community-run-item";
          const left = this.doc.createElement("span");
          left.textContent = `${run.lab} (${run.date}): ${run.summary}`;
          const right = this.doc.createElement("span");
          right.className = run.verdict.startsWith("PASS") ? "run-pass" : "run-fail";
          right.textContent = run.verdict;
          row.append(left, right);
          runsWrap.append(row);
        }

        card.append(top, metaGrid, runsWrap);
        baselineNodes.push(card);
      }
    }
    baselinesHost.replaceChildren(...baselineNodes);

    const trapsHost = this.doc.getElementById("traps-list");
    const trapNodes = [];
    if (!traps.length) {
      const empty = this.doc.createElement("p");
      empty.className = "empty-state";
      empty.textContent = "No blacklisted fragility traps match the current filter.";
      trapNodes.push(empty);
    } else {
      for (const trap of traps) {
        const card = this.doc.createElement("article");
        card.className = `trap-card sev-${trap.severity}`;
        const head = this.doc.createElement("div");
        head.className = "trap-head";
        const idSpan = this.doc.createElement("span");
        idSpan.className = "trap-id";
        idSpan.textContent = `${trap.trapId} · ${trap.paperId}`;
        const sevSpan = this.doc.createElement("span");
        sevSpan.className = `sev-pill sev-${trap.severity}`;
        sevSpan.textContent = trap.severity;
        head.append(idSpan, sevSpan);

        const trig = this.doc.createElement("div");
        trig.className = "trap-trigger";
        trig.textContent = `Trigger: ${trap.triggerCondition}`;

        const desc = this.doc.createElement("p");
        desc.className = "trap-desc";
        desc.textContent = trap.failureSignature;

        const safe = this.doc.createElement("p");
        safe.className = "trap-safe";
        safe.textContent = `Safe Regime: ${trap.safeBound}`;

        card.append(head, trig, desc, safe);
        trapNodes.push(card);
      }
    }
    trapsHost.replaceChildren(...trapNodes);

    const ledgerHost = this.doc.getElementById("submitted-reports-list");
    const ledgerNodes = [];
    if (!this.submittedReports.length) {
      const empty = this.doc.createElement("p");
      empty.className = "empty-state";
      empty.textContent = "No custom fragility incidents logged in this session yet.";
      ledgerNodes.push(empty);
    } else {
      for (const rep of this.submittedReports) {
        const item = this.doc.createElement("article");
        item.className = "ledger-item";
        const head = this.doc.createElement("div");
        head.className = "ledger-item-head";
        const idStrong = this.doc.createElement("strong");
        idStrong.textContent = `${rep.incidentId} · ${rep.paperId}`;
        const dateSpan = this.doc.createElement("span");
        dateSpan.textContent = rep.loggedDate;
        head.append(idStrong, dateSpan);

        const trig = this.doc.createElement("div");
        trig.textContent = `Trigger: ${rep.triggerCondition}`;
        const sum = this.doc.createElement("div");
        sum.textContent = rep.failureSummary;
        const hash = this.doc.createElement("div");
        hash.className = "ledger-hash";
        hash.textContent = `Reporter: ${rep.reporterName} · SHA-256: ${rep.sha256.slice(0, 24)}…`;

        item.append(head, trig, sum, hash);
        ledgerNodes.push(item);
      }
    }
    ledgerHost.replaceChildren(...ledgerNodes);
  }
}

export class RegistryApp {
  static paperIds() {
    return BASELINES.map((b) => b.paperId);
  }

  /**
   * Pure public dataset reader used both by the live page and by bridge/bridge-actions.js
   * in a hidden cross-origin frame where no page state exists.
   *
   * :param args: Optional { paperId } filter ("all" or a tracked paperId).
   * :return: Public reproducibility baselines and fragility traps.
   */
  static publicBaselines(args = {}) {
    const paperId = args.paperId === undefined || args.paperId === null || args.paperId === ""
      ? "all"
      : String(args.paperId).trim();
    const filteredBaselines = paperId === "all"
      ? BASELINES
      : BASELINES.filter((b) => b.paperId === paperId);
    const filteredTraps = paperId === "all"
      ? FRAGILITY_TRAPS
      : FRAGILITY_TRAPS.filter((t) => t.paperId === paperId);

    const verifiedTotal = BASELINES.reduce((acc, item) => acc + item.verifiedAttempts, 0);
    const attemptsTotal = BASELINES.reduce((acc, item) => acc + item.totalAttempts, 0);
    return {
      summary: {
        trackedArchitectures: BASELINES.length,
        meanReproRatePct: Number(((verifiedTotal / attemptsTotal) * 100).toFixed(1)),
        totalVerifiedRuns: verifiedTotal,
        totalReportedRuns: attemptsTotal,
        totalFragilityTraps: FRAGILITY_TRAPS.length,
      },
      baselines: deepCopy(filteredBaselines),
      fragilityTraps: deepCopy(filteredTraps),
    };
  }

  /**
   * Read page-only facts and resolved links from a live or DOMParser-parsed document.
   *
   * :param doc: A document object exposing getElementById or querySelector.
   * :return: Plain JSON facts object.
   */
  static factsIn(doc) {
    if (!doc) {
      return {
        registryUrl: "https://zhouhongbao-cpu.github.io/paper2bench-agentic-web/registry/",
        workbenchUrl: "https://zhouhongbao-cpu.github.io/paper2bench-agentic-web/",
      };
    }
    const readText = (id) => {
      try {
        return doc.getElementById(id)?.textContent?.trim() || "";
      } catch {
        return "";
      }
    };
    let workbenchUrl = "https://zhouhongbao-cpu.github.io/paper2bench-agentic-web/";
    try {
      const link = doc.getElementById("paper2bench-link");
      if (link) {
        const rawHref = typeof link.href === "string" && link.href
          ? link.href
          : link.getAttribute?.("href") || "";
        if (rawHref) {
          workbenchUrl = new URL(rawHref, doc.baseURI || doc.URL || workbenchUrl).href;
        }
      }
    } catch {
      // Keep canonical fallback URL.
    }
    return {
      registryName: "ReproRegistry",
      registryUrl: doc.URL || "https://zhouhongbao-cpu.github.io/paper2bench-agentic-web/registry/",
      workbenchUrl,
      scopeNote: readText("registry-scope-note"),
      blacklistPolicy: readText("blacklist-policy-note"),
      ledgerPolicy: readText("ledger-policy-note"),
      limitations: readText("registry-limitations-note"),
    };
  }
}

// Instantiate the singleton page object only when a document exists (browser or Node DOM stand-in).
// When imported from bridge/bridge-actions.js inside the hidden bridge frame (which has no
// ReproRegistry page elements), skip mounting RegistryPage.
if (typeof document !== "undefined") {
  let hasRegistryPage = false;
  try {
    hasRegistryPage = Boolean(document.getElementById("baselines-list"));
  } catch {
    hasRegistryPage = false;
  }
  if (hasRegistryPage) {
    RegistryApp.page = new RegistryPage(document);
  }
}
