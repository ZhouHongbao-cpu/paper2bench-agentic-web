/**
 * Paper2Bench Open Agentic Workbench Controller (Single-Instance App.page).
 *
 * All manual UI buttons/forms and Open Agentic Web site-actions.js / site.js share
 * the exact same App.page methods, enforcing one source of truth for validation,
 * version tracking, and irreversible SHA-256 audit certificate issuance.
 *
 * Strictly compatible with both real browsers and Node.js DOM stand-in test harnesses
 * (uses only #id queries and direct tag queries; guards browser-only Canvas/SVG APIs).
 */

import { PAPERS_DATA, buildCustomPaper } from "./papers_data.js";
import {
  runSimulation,
  renderSimulationChart,
  searchSectionsEngine,
  sha256HexSync,
} from "./sim_engine.js";

const SVG_NS = "http://www.w3.org/2000/svg";

const KIND_STYLES = {
  input: { stroke: "#38bdf8", fillTop: "#0e2a45", fillBot: "#0a192f", badge: "IN/OUT" },
  router: { stroke: "#22d3ee", fillTop: "#0b3142", fillBot: "#091c2b", badge: "CORE" },
  loss: { stroke: "#f59e0b", fillTop: "#3b260b", fillBot: "#1c150c", badge: "LOSS" },
  expert: { stroke: "#a855f7", fillTop: "#2c1646", fillBot: "#151029", badge: "POOL" },
  risk: { stroke: "#f43f5e", fillTop: "#441224", fillBot: "#1d0f1a", badge: "RISK" },
};

function deepCopy(val) {
  return val === undefined ? undefined : JSON.parse(JSON.stringify(val));
}

function setClassFlag(el, cls, active) {
  if (!el) return;
  if (el.classList && typeof el.classList.toggle === "function") {
    el.classList.toggle(cls, Boolean(active));
    return;
  }
  const parts = String(el.className || "")
    .split(/\s+/)
    .filter(Boolean);
  const idx = parts.indexOf(cls);
  if (active && idx === -1) parts.push(cls);
  if (!active && idx !== -1) parts.splice(idx, 1);
  el.className = parts.join(" ");
}

function setValiditySafe(el, message) {
  if (el && typeof el.setCustomValidity === "function") {
    el.setCustomValidity(message);
  }
}

function createSvgEl(tag, attrs = {}) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v !== undefined && v !== null) {
      el.setAttribute(k, String(v));
    }
  }
  return el;
}

export class App {
  /**
   * Page-only facts read dynamically from DOM elements, exposed via getState()
   * and bridge/bridge-actions.js (never duplicated into agent prompts).
   */
  static FACTS = {
    peerRegistry: "peer-registry-link",
    runtimeNote: "workbench-fact-runtime",
    limitations: "workbench-fact-limits",
    privacyPolicy: "assistant-privacy-note",
  };

  /**
   * Shared single page instance. Initialized only when the main workbench DOM is present.
   */
  static page = null;

  /**
   * Optional fixed clock for deterministic Node tests (e.g. "2026-12-04T15:00:00Z").
   */
  static fixedNow = null;

  static now() {
    return App.fixedNow === null ? new Date() : new Date(App.fixedNow);
  }

  static today() {
    const now = App.now();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, "0");
    const day = String(now.getDate()).padStart(2, "0");
    const today = `${year}-${month}-${day}`;
    const todayLabel = new Intl.DateTimeFormat("en-US", {
      weekday: "long",
      month: "short",
      day: "numeric",
      year: "numeric",
    }).format(now);
    return { today, todayLabel, iso: now.toISOString() };
  }

  static refusal(reason, field) {
    return { ok: false, reason, field };
  }

  static plain(text) {
    return String(text || "").replace(/\s+/g, " ").trim();
  }

  static el(tag, text, className) {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = String(text);
    if (className) node.className = className;
    return node;
  }

  /**
   * Pure read-only public catalog summary for cross-site action bridge.
   */
  static publicCatalog() {
    return PAPERS_DATA.map((p) => ({
      id: p.id,
      shortLabel: p.shortLabel,
      title: p.title,
      authors: p.authors,
      venue: p.venue,
      year: p.year,
      domainTags: deepCopy(p.domainTags),
      abstract: p.abstract,
      sectionsCount: p.sections.length,
      paramsSpec: deepCopy(p.paramsSpec),
      presets: deepCopy(p.presets),
      criticSummary: {
        overall_score: p.critic.overall_score,
        risk_level: p.critic.risk_level,
        verdict: p.critic.verdict,
      },
    }));
  }

  /**
   * Pure read-only local N-gram TF-IDF cosine search over the public paper catalog.
   */
  static searchCatalog(paperId, query, topK = 3) {
    const targetId = paperId || "all";
    const validIds = new Set(PAPERS_DATA.map((p) => p.id));
    if (targetId !== "all" && !validIds.has(targetId)) {
      return App.refusal(`Unknown paperId "${targetId}".`, "paperId");
    }
    if (typeof query !== "string" || !query.trim()) {
      return App.refusal("Please provide a non-empty search query.", "query");
    }
    const cleanQuery = query.trim();
    if (cleanQuery.length > 160) {
      return App.refusal("Search query must be 160 characters or fewer.", "query");
    }
    if (!Number.isInteger(topK) || topK < 1 || topK > 10) {
      return App.refusal("topK must be an integer between 1 and 10.", "topK");
    }
    const hits = searchSectionsEngine(PAPERS_DATA, targetId, cleanQuery, topK);
    return {
      ok: true,
      paperId: targetId,
      query: cleanQuery,
      hits,
    };
  }

  /**
   * Read page-only facts and resolved link hrefs from any document (live page or bridge DOMParser).
   */
  static factsIn(doc) {
    const facts = {};
    if (!doc || typeof doc.querySelector !== "function") {
      return facts;
    }
    for (const [topic, id] of Object.entries(App.FACTS)) {
      const element = doc.querySelector(`#${id}`);
      facts[topic] = App.extractFact(element);
    }
    return facts;
  }

  static extractFact(element) {
    if (!element) {
      return { text: "", links: [] };
    }
    const links = [];
    const seen = new Set();
    const pushLink = (linkEl) => {
      if (!linkEl) return;
      const href = linkEl.href || (typeof linkEl.getAttribute === "function" ? linkEl.getAttribute("href") : "") || "";
      if (!href || seen.has(href)) return;
      seen.add(href);
      links.push({
        text: App.plain(linkEl.textContent),
        href: String(href),
      });
    };

    const tag = String(element.tagName || "").toUpperCase();
    if (tag === "A" || element.href) {
      pushLink(element);
    }
    if (typeof element.querySelectorAll === "function") {
      for (const anchor of element.querySelectorAll("a")) {
        pushLink(anchor);
      }
    }
    return {
      text: App.plain(element.textContent),
      links,
    };
  }

  static defaultParamsFor(paper) {
    const defaults = {};
    for (const [key, spec] of Object.entries(paper.paramsSpec || {})) {
      defaults[key] = spec.default;
    }
    return defaults;
  }

  static formatParamsSummary(paper, params) {
    const parts = [];
    for (const [key, spec] of Object.entries(paper.paramsSpec || {})) {
      const val = params[key];
      const shown = spec.type === "boolean" ? (val ? "ON" : "OFF") : String(val);
      parts.push(`${key}=${shown}`);
    }
    return parts.join(", ");
  }

  constructor() {
    this.papers = deepCopy(PAPERS_DATA);
    this.customCount = 0;
    this.selectedPaperId = this.papers[0].id;
    this.selectedSectionId = this.papers[0].sections[0].section_id;
    this.hyperparams = App.defaultParamsFor(this.papers[0]);
    this.latestRun = null;
    this.certificates = [];
    this.version = 0;
    this.runSeq = 0;
    this.certSeq = 0;
    this.diagramZoom = 1;
    this._toastTimer = null;

    // Direct DOM references stored by #id (100% compatible with Node DOM stand-in)
    this.paperSwitcherEl = document.querySelector("#paper-switcher");
    this.paperSectionCountEl = document.querySelector("#paper-section-count");
    this.paperVenueEl = document.querySelector("#paper-venue");
    this.paperYearEl = document.querySelector("#paper-year");
    this.paperTitleEl = document.querySelector("#paper-title");
    this.paperAuthorsEl = document.querySelector("#paper-authors");
    this.paperAbstractEl = document.querySelector("#paper-abstract");
    this.paperDomainTagsEl = document.querySelector("#paper-domain-tags");
    this.ragFormEl = document.querySelector("#rag-search-form");
    this.ragInputEl = document.querySelector("#rag-search-input");
    this.ragQuickChipsEl = document.querySelector("#rag-quick-chips");
    this.ragHitsEl = document.querySelector("#rag-hits-container");
    this.claimsListEl = document.querySelector("#claims-list");
    this.sectionsListEl = document.querySelector("#paper-sections-list");

    this.stateVersionBadgeEl = document.querySelector("#state-version-badge");
    this.diagramTitleEl = document.querySelector("#diagram-title");
    this.diagramSubtitleEl = document.querySelector("#diagram-subtitle");
    this.diagramLegendEl = document.querySelector("#diagram-legend");
    this.diagramViewportEl = document.querySelector("#diagram-viewport");
    this.diagramStageEl = document.querySelector("#diagram-stage");
    this.diagramTooltipEl = document.querySelector("#diagram-tooltip");
    this.criticVerdictEl = document.querySelector("#critic-verdict");
    this.criticOverallScoreEl = document.querySelector("#critic-overall-score");
    this.criticRiskLevelEl = document.querySelector("#critic-risk-level");
    this.radarStageEl = document.querySelector("#radar-stage");
    this.vulnListEl = document.querySelector("#vuln-list");

    this.presetChipsEl = document.querySelector("#preset-chips");
    this.hyperparamControlsEl = document.querySelector("#hyperparam-controls");
    this.hyperparamFormulaBarEl = document.querySelector("#hyperparam-formula-bar");
    this.execBannerEl = document.querySelector("#exec-status-banner");
    this.execIconEl = document.querySelector("#exec-verdict-icon");
    this.execTitleEl = document.querySelector("#exec-verdict-title");
    this.execSubEl = document.querySelector("#exec-verdict-sub");
    this.execDurationEl = document.querySelector("#exec-duration");
    this.kpiGridEl = document.querySelector("#kpi-grid");
    this.simCanvasEl = document.querySelector("#sim-canvas");
    this.testsMatrixEl = document.querySelector("#tests-matrix");
    this.terminalOutputEl = document.querySelector("#terminal-output");
    this.terminalExitTagEl = document.querySelector("#terminal-exit-tag");

    this.certSignFormEl = document.querySelector("#cert-sign-form");
    this.certReviewerEl = document.querySelector("#cert-reviewer-name");
    this.certNoteEl = document.querySelector("#cert-note");
    this.certErrorEl = document.querySelector("#cert-error-msg");
    this.certCountBadgeEl = document.querySelector("#cert-count-badge");
    this.certEmptyEl = document.querySelector("#cert-empty");
    this.certListEl = document.querySelector("#cert-list");

    // Modals & action buttons
    this.chartLightboxDialogEl = document.querySelector("#chart-lightbox-dialog");
    this.lightboxTitleEl = document.querySelector("#lightbox-title");
    this.lightboxImageEl = document.querySelector("#lightbox-image");
    this.uploadDialogEl = document.querySelector("#upload-paper-dialog");
    this.modalDropzoneEl = document.querySelector("#modal-dropzone");
    this.paperFileInputEl = document.querySelector("#paper-file-input");
    this.pastePaperFormEl = document.querySelector("#paste-paper-form");
    this.pastePaperTitleEl = document.querySelector("#paste-paper-title");
    this.pastePaperContentEl = document.querySelector("#paste-paper-content");
    this.uploadFeedbackEl = document.querySelector("#upload-feedback");

    this.manualCertDialogEl = document.querySelector("#manual-cert-dialog");
    this.certModalPreviewEl = document.querySelector("#cert-modal-preview");
    this.modalCertFormEl = document.querySelector("#modal-cert-form");
    this.modalCertReviewerEl = document.querySelector("#modal-cert-reviewer");
    this.modalCertNoteEl = document.querySelector("#modal-cert-note");
    this.modalCertErrorEl = document.querySelector("#modal-cert-error");
    this.toastRegionEl = document.querySelector("#toast-region");

    // Track dynamic element references in Maps so we never call complex CSS selectors
    this.paperChipEls = new Map();
    this.sectionCardEls = new Map();
    this.svgNodeEls = new Map();
    this.presetChipEls = new Map();
    this.paramInputs = new Map();
  }

  start() {
    this._bindStaticControls();
    this._renderAll();
    // Run baseline simulation automatically on boot so the first viewport is immediately alive
    this.runBenchmark({ paperId: this.selectedPaperId });
  }

  _findPaper(paperId) {
    return this.papers.find((p) => p.id === paperId) || null;
  }

  _currentPaper() {
    return this._findPaper(this.selectedPaperId) || this.papers[0];
  }

  /**
   * List all available paper IDs for site-actions schema enums.
   */
  catalogIds() {
    return this.papers.map((p) => p.id);
  }

  /**
   * Plain JSON snapshot of the entire workbench state (always fresh copies).
   */
  getState() {
    const { today, todayLabel } = App.today();
    const paper = this._currentPaper();
    return {
      today,
      todayLabel,
      version: this.version,
      selectedPaperId: paper.id,
      selectedSectionId: this.selectedSectionId,
      papersCatalog: this.papers.map((p) => ({
        id: p.id,
        shortLabel: p.shortLabel,
        title: p.title,
        authors: p.authors,
        venue: p.venue,
        year: p.year,
        domainTags: deepCopy(p.domainTags),
        paramsSpec: deepCopy(p.paramsSpec),
        presets: deepCopy(p.presets),
        sectionsCount: p.sections.length,
      })),
      currentPaper: {
        id: paper.id,
        title: paper.title,
        authors: paper.authors,
        venue: paper.venue,
        year: paper.year,
        abstract: paper.abstract,
        domainTags: deepCopy(paper.domainTags),
        sections: deepCopy(paper.sections),
        critic: {
          overall_score: paper.critic.overall_score,
          risk_level: paper.critic.risk_level,
          verdict: paper.critic.verdict,
          dimensions: deepCopy(paper.critic.dimensions),
        },
        vulnerabilities: deepCopy(paper.critic.vulnerabilities),
        paramsSpec: deepCopy(paper.paramsSpec),
        presets: deepCopy(paper.presets),
      },
      hyperparams: deepCopy(this.hyperparams),
      latestRun: this.latestRun ? deepCopy(this.latestRun) : null,
      certificates: deepCopy(this.certificates),
      pageFacts: App.factsIn(document),
    };
  }

  /**
   * Pure read-only local vector search across paper sections. Changes nothing on the page.
   */
  searchSections({ paperId, query, topK = 3 } = {}) {
    const targetId = paperId || this.selectedPaperId;
    if (targetId !== "all" && !this._findPaper(targetId)) {
      return App.refusal(`Unknown paperId "${targetId}".`, "paperId");
    }
    if (typeof query !== "string" || !query.trim()) {
      return App.refusal("Please provide a non-empty search query.", "query");
    }
    const cleanQuery = query.trim();
    if (cleanQuery.length > 160) {
      return App.refusal("Search query must be 160 characters or fewer.", "query");
    }
    if (!Number.isInteger(topK) || topK < 1 || topK > 10) {
      return App.refusal("topK must be an integer between 1 and 10.", "topK");
    }
    const hits = searchSectionsEngine(this.papers, targetId, cleanQuery, topK);
    return {
      ok: true,
      paperId: targetId,
      query: cleanQuery,
      hits,
    };
  }

  /**
   * Switch active paper, reset to its baseline hyperparameters, invalidate previous run,
   * increment version, and re-render. Never moves focus or resets forms.
   */
  selectPaper({ paperId } = {}) {
    const paper = this._findPaper(paperId);
    if (!paper) {
      return App.refusal(`Unknown paperId "${paperId}".`, "paperId");
    }
    this.selectedPaperId = paper.id;
    this.selectedSectionId = paper.sections[0]?.section_id || "";
    this.hyperparams = App.defaultParamsFor(paper);
    this.latestRun = null;
    this.version += 1;
    this._clearCertErrors();
    this._clearToast();
    this._renderAll();
    this._renderStaleRunBanner("Paper switched · Run Minimal Repro to verify baseline.");
    return {
      ok: true,
      version: this.version,
      selectedPaperId: paper.id,
      title: paper.title,
      hyperparams: deepCopy(this.hyperparams),
    };
  }

  /**
   * Highlight a section card and its linked SVG architecture node(s). Never moves focus.
   */
  highlightSection({ sectionId, riskTone = false } = {}) {
    const paper = this._currentPaper();
    const sec = (paper.sections || []).find((s) => s.section_id === sectionId);
    if (!sec) {
      return App.refusal(`Section "${sectionId}" does not exist in paper "${paper.id}".`, "sectionId");
    }
    this.selectedSectionId = sec.section_id;
    for (const [sid, card] of this.sectionCardEls.entries()) {
      const isMatch = sid === sec.section_id;
      setClassFlag(card, "is-linked-active", isMatch && !riskTone);
      setClassFlag(card, "is-linked-risk", isMatch && riskTone);
    }
    for (const [, entry] of this.svgNodeEls.entries()) {
      setClassFlag(entry.el, "is-selected", entry.sectionId === sec.section_id);
    }
    return {
      ok: true,
      paperId: paper.id,
      sectionId: sec.section_id,
      title: sec.title,
    };
  }

  /**
   * Validate all supplied hyperparameters before mutating any state.
   */
  _validateParams(paper, params) {
    if (!params || typeof params !== "object" || Array.isArray(params)) {
      return App.refusal("Provide a params object with at least one hyperparameter.", "params");
    }
    const keys = Object.keys(params);
    if (keys.length === 0) {
      return App.refusal("Provide at least one hyperparameter to update.", "params");
    }
    const specMap = paper.paramsSpec || {};
    const validated = {};
    for (const key of keys) {
      if (!Object.hasOwn(specMap, key)) {
        return App.refusal(`Unknown hyperparameter "${key}" for paper "${paper.id}".`, key);
      }
      const spec = specMap[key];
      const val = params[key];
      if (spec.type === "boolean") {
        if (typeof val !== "boolean") {
          return App.refusal(`${spec.label} must be true or false.`, key);
        }
        validated[key] = val;
      } else if (spec.type === "integer") {
        if (typeof val !== "number" || !Number.isInteger(val) || val < spec.min || val > spec.max) {
          return App.refusal(`${spec.label} must be an integer between ${spec.min} and ${spec.max}.`, key);
        }
        validated[key] = val;
      } else {
        if (typeof val !== "number" || !Number.isFinite(val) || val < spec.min || val > spec.max) {
          return App.refusal(`${spec.label} must be a number between ${spec.min} and ${spec.max}.`, key);
        }
        validated[key] = val;
      }
    }
    return { ok: true, validated };
  }

  /**
   * Update hyperparameters for the current (or specified) paper.
   * Refuses any out-of-range or unknown parameter without changing state.
   */
  setHyperparameters({ paperId, params } = {}) {
    const targetPaper = paperId ? this._findPaper(paperId) : this._currentPaper();
    if (!targetPaper) {
      return App.refusal(`Unknown paperId "${paperId}".`, "paperId");
    }
    const check = this._validateParams(targetPaper, params);
    if (!check.ok) {
      return check;
    }

    const switching = targetPaper.id !== this.selectedPaperId;
    if (switching) {
      this.selectedPaperId = targetPaper.id;
      this.selectedSectionId = targetPaper.sections[0]?.section_id || "";
      this.hyperparams = App.defaultParamsFor(targetPaper);
    }
    this.hyperparams = { ...this.hyperparams, ...check.validated };
    this.latestRun = null;
    this.version += 1;
    this._clearCertErrors();

    if (switching) {
      this._renderAll();
    } else {
      this._renderHyperparams();
      this._renderPresets();
      this._updateVersionBadge();
    }
    this._renderStaleRunBanner("Hyperparameters updated · Run Minimal Repro to recompute assertions.");

    return {
      ok: true,
      version: this.version,
      paperId: targetPaper.id,
      hyperparams: deepCopy(this.hyperparams),
    };
  }

  /**
   * Execute real browser-native numerical simulation for the active (or specified) paper.
   */
  runBenchmark({ paperId } = {}) {
    const targetPaper = paperId ? this._findPaper(paperId) : this._currentPaper();
    if (!targetPaper) {
      return App.refusal(`Unknown paperId "${paperId}".`, "paperId");
    }
    const switching = targetPaper.id !== this.selectedPaperId;
    if (switching) {
      this.selectedPaperId = targetPaper.id;
      this.selectedSectionId = targetPaper.sections[0]?.section_id || "";
      this.hyperparams = App.defaultParamsFor(targetPaper);
    }

    const sim = runSimulation(targetPaper, this.hyperparams);
    this.runSeq += 1;
    const runId = `RUN-${targetPaper.id.toUpperCase().slice(0, 6)}-${String(this.runSeq).padStart(3, "0")}`;
    this.latestRun = {
      runId,
      paperId: targetPaper.id,
      paperTitle: targetPaper.title,
      passed: sim.passed,
      passedCount: sim.passedCount,
      failedCount: sim.failedCount,
      totalTests: sim.totalTests,
      verdict: sim.verdict,
      durationMs: sim.durationMs,
      hyperparams: deepCopy(this.hyperparams),
      kpis: deepCopy(sim.kpis),
      metrics: deepCopy(sim.metrics),
      tests: deepCopy(sim.tests),
      chartData: sim.chartData,
      stdout: sim.stdout,
    };

    this.version += 1;
    this._clearCertErrors();
    if (switching) {
      this._renderAll();
    } else {
      this._updateVersionBadge();
      this._renderPresets();
    }
    this._renderRunResult(this.latestRun);

    return {
      ok: true,
      version: this.version,
      runId: this.latestRun.runId,
      paperId: this.latestRun.paperId,
      passed: this.latestRun.passed,
      passedCount: this.latestRun.passedCount,
      failedCount: this.latestRun.failedCount,
      totalTests: this.latestRun.totalTests,
      metrics: deepCopy(this.latestRun.metrics),
      tests: deepCopy(this.latestRun.tests),
      verdict: this.latestRun.verdict,
    };
  }

  /**
   * Read-only validation check for the irreversible SHA-256 audit certificate operation.
   * Called by both site.js reviewDetails() (before opening the dialog) and publishAuditCertificate().
   */
  checkAuditCertificate({ reviewerName, note = "", expectedVersion } = {}) {
    if (!this.latestRun) {
      return App.refusal(
        "No benchmark run matches the current hyperparameters. Run the benchmark first before signing an audit certificate.",
        "latestRun"
      );
    }
    if (!Number.isInteger(expectedVersion) || expectedVersion !== this.version) {
      return App.refusal(
        "The workbench state has changed since it was read. Read the latest state and verify the run before signing.",
        "expectedVersion"
      );
    }
    if (typeof reviewerName !== "string") {
      return App.refusal("Please enter a reviewer name between 1 and 80 characters.", "reviewerName");
    }
    const cleanName = reviewerName.trim();
    if (cleanName.length < 1 || cleanName.length > 80) {
      return App.refusal("Please enter a reviewer name between 1 and 80 characters.", "reviewerName");
    }
    if (note !== undefined && note !== null && typeof note !== "string") {
      return App.refusal("Audit note must be plain text of 240 characters or fewer.", "note");
    }
    const cleanNote = String(note || "").trim();
    if (cleanNote.length > 240) {
      return App.refusal("Audit note must be 240 characters or fewer.", "note");
    }

    const paper = this._findPaper(this.latestRun.paperId) || this._currentPaper();
    const { today } = App.today();
    const payloadString = JSON.stringify({
      paperId: this.latestRun.paperId,
      runId: this.latestRun.runId,
      verdict: this.latestRun.verdict,
      passedCount: this.latestRun.passedCount,
      totalTests: this.latestRun.totalTests,
      hyperparams: this.latestRun.hyperparams,
      metrics: this.latestRun.metrics,
      reviewerName: cleanName,
      note: cleanNote,
      today,
    });
    const digestPreview = sha256HexSync(payloadString);
    const hyperparamsSummary = App.formatParamsSummary(paper, this.latestRun.hyperparams);

    return {
      ok: true,
      reviewerName: cleanName,
      note: cleanNote,
      paperId: this.latestRun.paperId,
      paperTitle: paper.title,
      runId: this.latestRun.runId,
      verdict: this.latestRun.verdict,
      passedCount: this.latestRun.passedCount,
      totalTests: this.latestRun.totalTests,
      hyperparamsSummary,
      digestPreview,
      summary: `${paper.shortLabel} (${this.latestRun.verdict}) signed by ${cleanName}`,
      expectedVersion: this.version,
    };
  }

  /**
   * Irreversible operation: issue and append an immutable SHA-256 audit certificate.
   * Calls checkAuditCertificate() first; never moves focus or resets the form.
   */
  publishAuditCertificate({ reviewerName, note = "", expectedVersion } = {}) {
    const check = this.checkAuditCertificate({ reviewerName, note, expectedVersion });
    if (!check.ok) {
      return check;
    }

    const { today, todayLabel, iso } = App.today();
    this.certSeq += 1;
    const certificate = {
      certificateId: `P2B-CERT-${String(this.certSeq).padStart(4, "0")}`,
      sha256: check.digestPreview,
      issuedAt: iso,
      today,
      todayLabel,
      paperId: this.latestRun.paperId,
      paperTitle: check.paperTitle,
      runId: this.latestRun.runId,
      passed: this.latestRun.passed,
      verdict: this.latestRun.verdict,
      passedCount: this.latestRun.passedCount,
      totalTests: this.latestRun.totalTests,
      hyperparams: deepCopy(this.latestRun.hyperparams),
      hyperparamsSummary: check.hyperparamsSummary,
      metrics: deepCopy(this.latestRun.metrics),
      reviewerName: check.reviewerName,
      note: check.note,
    };

    this.certificates.unshift(certificate);
    this.version += 1;
    this._clearCertErrors();
    this._updateVersionBadge();
    this._renderCertificates();

    return {
      ok: true,
      version: this.version,
      certificate: deepCopy(certificate),
    };
  }

  /* ==========================================================================
     Static Event Binding & UI Helpers (Handlers Only — Keep Focus/Reset Here)
     ========================================================================== */
  _bindStaticControls() {
    // Wire initial 3 built-in paper chips by exact #id
    for (const p of this.papers) {
      const btn = document.querySelector(`#paper-chip-${p.id}`);
      if (btn) {
        this.paperChipEls.set(p.id, btn);
        btn.addEventListener("click", () => {
          this.selectPaper({ paperId: p.id });
          this.runBenchmark({ paperId: p.id });
        });
      }
    }

    // Local Vector Search form
    if (this.ragFormEl) {
      this.ragFormEl.addEventListener("submit", (evt) => {
        evt.preventDefault();
        this._runUiVectorSearch(this.ragInputEl?.value || "");
      });
    }

    // Diagram Zoom Controls
    document.querySelector("#btn-zoom-in")?.addEventListener("click", () => this._setDiagramZoom(this.diagramZoom + 0.15));
    document.querySelector("#btn-zoom-out")?.addEventListener("click", () => this._setDiagramZoom(this.diagramZoom - 0.15));
    document.querySelector("#btn-zoom-reset")?.addEventListener("click", () => this._setDiagramZoom(1));

    // Repro Lab Primary Buttons
    document.querySelector("#btn-run-repro")?.addEventListener("click", () => {
      const res = this.runBenchmark({ paperId: this.selectedPaperId });
      if (res.ok) {
        this._toast(res.verdict, res.passed ? "ok" : "warn");
      }
    });

    document.querySelector("#btn-reset-params")?.addEventListener("click", () => {
      const paper = this._currentPaper();
      this.setHyperparameters({ paperId: paper.id, params: App.defaultParamsFor(paper) });
      this.runBenchmark({ paperId: paper.id });
      this._toast("Reset to baseline hyperparameters and re-verified.", "ok");
    });

    // Expand Chart Lightbox
    const openLightbox = () => this._openChartLightbox();
    document.querySelector("#btn-expand-chart")?.addEventListener("click", openLightbox);
    this.simCanvasEl?.addEventListener("click", openLightbox);
    document.querySelector("#btn-close-lightbox")?.addEventListener("click", () => {
      this.chartLightboxDialogEl?.close?.();
    });

    // Open Agentic Chat Button (scrolls smoothly to #assistant and clears any stale toast)
    document.querySelector("#btn-open-chat")?.addEventListener("click", () => {
      this._clearToast();
      const assistantSec = document.querySelector("#assistant");
      if (assistantSec && typeof assistantSec.scrollIntoView === "function") {
        assistantSec.scrollIntoView({ behavior: "smooth", block: "start" });
      }
      const chatInput = document.querySelector("#ns-input");
      if (chatInput && typeof chatInput.focus === "function") {
        chatInput.focus();
      }
    });

    // Inline SHA-256 Certificate Form
    if (this.certSignFormEl) {
      this.certSignFormEl.addEventListener("input", (evt) => {
        setValiditySafe(evt.target, "");
        this._clearCertErrors();
      });
      this.certSignFormEl.addEventListener("submit", (evt) => {
        evt.preventDefault();
        const res = this.publishAuditCertificate({
          reviewerName: this.certReviewerEl?.value || "",
          note: this.certNoteEl?.value || "",
          expectedVersion: this.version,
        });
        if (!res.ok) {
          if (this.certErrorEl) this.certErrorEl.textContent = res.reason;
          if (res.field === "reviewerName") {
            setValiditySafe(this.certReviewerEl, res.reason);
            this.certSignFormEl.reportValidity?.();
          } else if (res.field === "note") {
            setValiditySafe(this.certNoteEl, res.reason);
            this.certSignFormEl.reportValidity?.();
          }
          return;
        }
        this.certSignFormEl.reset?.();
        this._toast(`Issued ${res.certificate.certificateId} (${res.certificate.sha256.slice(0, 12)}…)`, "ok");
      });
    }

    // Manual Confirmation Modal for "🔏 Sign Audit Certificate" Button
    document.querySelector("#btn-open-cert-modal")?.addEventListener("click", () => this._openManualCertModal());
    document.querySelector("#btn-close-cert-modal")?.addEventListener("click", () => this.manualCertDialogEl?.close?.());
    document.querySelector("#btn-decline-cert-modal")?.addEventListener("click", () => this.manualCertDialogEl?.close?.());
    if (this.modalCertFormEl) {
      this.modalCertFormEl.addEventListener("submit", (evt) => {
        evt.preventDefault();
        const res = this.publishAuditCertificate({
          reviewerName: this.modalCertReviewerEl?.value || "",
          note: this.modalCertNoteEl?.value || "",
          expectedVersion: this.version,
        });
        if (!res.ok) {
          if (this.modalCertErrorEl) {
            this.modalCertErrorEl.textContent = res.reason;
            this.modalCertErrorEl.hidden = false;
          }
          return;
        }
        this.modalCertFormEl.reset?.();
        if (this.modalCertErrorEl) this.modalCertErrorEl.hidden = true;
        this.manualCertDialogEl?.close?.();
        this._toast(`Signed ${res.certificate.certificateId} (SHA-256 recorded)`, "ok");
      });
    }

    // Custom Paper Upload / Paste Modal
    document.querySelector("#btn-open-upload")?.addEventListener("click", () => {
      if (this.uploadFeedbackEl) this.uploadFeedbackEl.hidden = true;
      this.uploadDialogEl?.showModal?.();
    });
    document.querySelector("#btn-close-upload")?.addEventListener("click", () => this.uploadDialogEl?.close?.());
    document.querySelector("#btn-cancel-upload")?.addEventListener("click", () => this.uploadDialogEl?.close?.());
    document.querySelector("#btn-pick-file")?.addEventListener("click", () => this.paperFileInputEl?.click?.());

    if (this.paperFileInputEl) {
      this.paperFileInputEl.addEventListener("change", () => {
        const file = this.paperFileInputEl.files?.[0];
        if (file) this._ingestUploadedFile(file);
      });
    }
    if (this.modalDropzoneEl) {
      this.modalDropzoneEl.addEventListener("dragover", (evt) => {
        evt.preventDefault();
        setClassFlag(this.modalDropzoneEl, "is-dragover", true);
      });
      this.modalDropzoneEl.addEventListener("dragleave", () => {
        setClassFlag(this.modalDropzoneEl, "is-dragover", false);
      });
      this.modalDropzoneEl.addEventListener("drop", (evt) => {
        evt.preventDefault();
        setClassFlag(this.modalDropzoneEl, "is-dragover", false);
        const file = evt.dataTransfer?.files?.[0];
        if (file) this._ingestUploadedFile(file);
      });
    }
    if (this.pastePaperFormEl) {
      this.pastePaperFormEl.addEventListener("submit", (evt) => {
        evt.preventDefault();
        const title = this.pastePaperTitleEl?.value || "";
        const content = this.pastePaperContentEl?.value || "";
        this._loadCustomPaperText(title, content);
      });
    }
  }

  _ingestUploadedFile(file) {
    if (typeof file.text === "function") {
      file.text().then((txt) => {
        const title = file.name.replace(/\.(md|txt)$/i, "");
        this._loadCustomPaperText(title, txt);
      });
    }
  }

  _loadCustomPaperText(title, content) {
    const clean = String(content || "").trim();
    if (clean.length < 24) {
      if (this.uploadFeedbackEl) {
        this.uploadFeedbackEl.textContent = "Please paste or upload at least 24 characters of paper content.";
        this.uploadFeedbackEl.hidden = false;
      }
      return;
    }
    this.customCount += 1;
    const customPaper = buildCustomPaper(title, clean, this.customCount);
    this.papers.push(customPaper);

    // Add a switcher pill for the custom paper
    if (this.paperSwitcherEl) {
      const btn = App.el("button", undefined, "paper-chip");
      btn.type = "button";
      btn.id = `paper-chip-${customPaper.id}`;
      btn.setAttribute("data-paper-id", customPaper.id);
      btn.append(App.el("span", customPaper.icon, "chip-icon"), App.el("span", customPaper.shortLabel));
      btn.addEventListener("click", () => {
        this.selectPaper({ paperId: customPaper.id });
        this.runBenchmark({ paperId: customPaper.id });
      });
      this.paperSwitcherEl.append(btn);
      this.paperChipEls.set(customPaper.id, btn);
    }

    this.pastePaperFormEl?.reset?.();
    if (this.uploadFeedbackEl) this.uploadFeedbackEl.hidden = true;
    this.uploadDialogEl?.close?.();

    this.selectPaper({ paperId: customPaper.id });
    this.runBenchmark({ paperId: customPaper.id });
    this._toast(`Loaded custom paper: ${customPaper.title.slice(0, 42)}`, "ok");
  }

  _openManualCertModal() {
    if (!this.latestRun) {
      this._toast("Run Minimal Repro first before signing an audit certificate.", "warn");
      return;
    }
    const paper = this._currentPaper();
    const preview = this.checkAuditCertificate({
      reviewerName: this.modalCertReviewerEl?.value?.trim() || "Reviewer Preview",
      note: this.modalCertNoteEl?.value?.trim() || "",
      expectedVersion: this.version,
    });
    if (this.certModalPreviewEl && preview.ok) {
      this.certModalPreviewEl.replaceChildren();
      const rows = [
        ["Paper", paper.title],
        ["Run ID", preview.runId],
        ["Verdict", preview.verdict],
        ["Hyperparameters", preview.hyperparamsSummary],
        ["State Version", `v${preview.expectedVersion}`],
      ];
      for (const [label, val] of rows) {
        this.certModalPreviewEl.append(App.el("dt", label), App.el("dd", val));
      }
    }
    if (this.modalCertErrorEl) this.modalCertErrorEl.hidden = true;
    this.manualCertDialogEl?.showModal?.();
  }

  _openChartLightbox() {
    if (!this.simCanvasEl || typeof this.simCanvasEl.toDataURL !== "function") return;
    if (this.lightboxImageEl) {
      this.lightboxImageEl.src = this.simCanvasEl.toDataURL("image/png");
    }
    if (this.lightboxTitleEl) {
      const p = this._currentPaper();
      this.lightboxTitleEl.textContent = `${p.shortLabel} — Live Browser Numerical Simulation (${this.latestRun?.verdict || ""})`;
    }
    this.chartLightboxDialogEl?.showModal?.();
  }

  _runUiVectorSearch(query) {
    const res = this.searchSections({ paperId: this.selectedPaperId, query, topK: 3 });
    if (!this.ragHitsEl) return;
    if (!res.ok) {
      this.ragHitsEl.replaceChildren();
      this.ragHitsEl.hidden = true;
      return;
    }
    this.ragHitsEl.replaceChildren();
    if (!res.hits.length) {
      this.ragHitsEl.append(App.el("div", "No matching sections found.", "rag-hit-snippet"));
      this.ragHitsEl.hidden = false;
      return;
    }
    for (const hit of res.hits) {
      const btn = App.el("button", undefined, "rag-hit-item");
      btn.type = "button";
      const top = App.el("div", undefined, "rag-hit-top");
      top.append(App.el("span", hit.title, "rag-hit-title"), App.el("span", `cos ${hit.score.toFixed(2)}`, "rag-hit-score"));
      btn.append(top, App.el("div", hit.snippet, "rag-hit-snippet"));
      btn.addEventListener("click", () => {
        this.highlightSection({ sectionId: hit.section_id });
        this._scrollSectionIntoView(hit.section_id);
      });
      this.ragHitsEl.append(btn);
    }
    this.ragHitsEl.hidden = false;
  }

  _scrollSectionIntoView(sectionId) {
    const card = this.sectionCardEls.get(sectionId);
    if (card && typeof card.scrollIntoView === "function") {
      card.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }

  _setDiagramZoom(nextZoom) {
    this.diagramZoom = Math.max(0.8, Math.min(1.4, Number(nextZoom) || 1));
    if (this.diagramStageEl && this.diagramStageEl.style) {
      this.diagramStageEl.style.transform = `scale(${this.diagramZoom.toFixed(2)})`;
    }
    const resetBtn = document.querySelector("#btn-zoom-reset");
    if (resetBtn) {
      resetBtn.textContent = `${Math.round(this.diagramZoom * 100)}%`;
    }
  }

  _clearCertErrors() {
    if (this.certErrorEl) this.certErrorEl.textContent = "";
    setValiditySafe(this.certReviewerEl, "");
    setValiditySafe(this.certNoteEl, "");
  }

  _clearToast() {
    if (this._toastTimer && typeof clearTimeout === "function") {
      clearTimeout(this._toastTimer);
      this._toastTimer = null;
    }
    if (this.toastRegionEl && typeof this.toastRegionEl.replaceChildren === "function") {
      this.toastRegionEl.replaceChildren();
    }
  }

  _toast(message, tone = "ok") {
    if (!this.toastRegionEl || typeof setTimeout !== "function") return;
    this._clearToast();
    const item = App.el("div", message, `toast-item is-${tone}`);
    this.toastRegionEl.append(item);
    this._toastTimer = setTimeout(() => {
      item.remove?.();
      this._toastTimer = null;
    }, 2000);
  }

  /* ==========================================================================
     Full DOM Rendering Pipelines (Zero Complex Selectors)
     ========================================================================== */
  _renderAll() {
    this._updatePaperChips();
    this._updateVersionBadge();
    this._renderLeftPanel();
    this._renderDiagram();
    this._renderCritic();
    this._renderPresets();
    this._renderHyperparams();
    this._renderCertificates();
    this.highlightSection({ sectionId: this.selectedSectionId });
  }

  _updatePaperChips() {
    for (const [pid, btn] of this.paperChipEls.entries()) {
      setClassFlag(btn, "is-active", pid === this.selectedPaperId);
    }
  }

  _updateVersionBadge() {
    if (this.stateVersionBadgeEl) {
      this.stateVersionBadgeEl.textContent = `State v${this.version}`;
    }
  }

  _renderLeftPanel() {
    const paper = this._currentPaper();
    if (this.paperSectionCountEl) {
      this.paperSectionCountEl.textContent = `${paper.sections.length} Sections`;
    }
    if (this.paperVenueEl) this.paperVenueEl.textContent = paper.venue;
    if (this.paperYearEl) this.paperYearEl.textContent = String(paper.year);
    if (this.paperTitleEl) this.paperTitleEl.textContent = paper.title;
    if (this.paperAuthorsEl) this.paperAuthorsEl.textContent = paper.authors;
    if (this.paperAbstractEl) this.paperAbstractEl.textContent = paper.abstract;

    if (this.paperDomainTagsEl) {
      this.paperDomainTagsEl.replaceChildren();
      for (const tag of paper.domainTags || []) {
        this.paperDomainTagsEl.append(App.el("span", tag, "domain-tag"));
      }
    }

    if (this.ragQuickChipsEl) {
      this.ragQuickChipsEl.replaceChildren();
      for (const q of paper.quickQueries || []) {
        const chip = App.el("button", q, "rag-quick-chip");
        chip.type = "button";
        chip.addEventListener("click", () => {
          if (this.ragInputEl) this.ragInputEl.value = q;
          this._runUiVectorSearch(q);
        });
        this.ragQuickChipsEl.append(chip);
      }
    }
    if (this.ragHitsEl) {
      this.ragHitsEl.replaceChildren();
      this.ragHitsEl.hidden = true;
    }

    if (this.claimsListEl) {
      this.claimsListEl.replaceChildren();
      for (const claim of paper.claims || []) {
        const li = App.el("li");
        const btn = App.el("button", undefined, "claim-btn");
        btn.type = "button";
        btn.append(App.el("span", "▸", "claim-dot"), App.el("span", claim.text));
        btn.addEventListener("click", () => {
          this.highlightSection({ sectionId: claim.section_id });
          this._scrollSectionIntoView(claim.section_id);
        });
        li.append(btn);
        this.claimsListEl.append(li);
      }
    }

    this.sectionCardEls.clear();
    if (this.sectionsListEl) {
      this.sectionsListEl.replaceChildren();
      for (const sec of paper.sections || []) {
        const card = App.el("article", undefined, "section-card");
        card.id = `section-card-${sec.section_id}`;
        const head = App.el("div", undefined, "section-head");
        head.append(App.el("h3", sec.title, "section-title"), App.el("span", sec.section_id, "section-id-pill"));
        card.append(head);
        if (sec.takeaway) {
          card.append(App.el("p", sec.takeaway, "section-takeaway"));
        }
        if (sec.formulas && sec.formulas.length) {
          const flist = App.el("div", undefined, "formula-list");
          for (const f of sec.formulas) {
            flist.append(App.el("div", f, "formula-card"));
          }
          card.append(flist);
        }
        card.append(App.el("p", sec.content, "section-body"));
        if (sec.tags && sec.tags.length) {
          const trow = App.el("div", undefined, "section-tags");
          for (const t of sec.tags) {
            trow.append(App.el("span", t, "sec-tag"));
          }
          card.append(trow);
        }
        card.addEventListener("click", () => {
          this.highlightSection({ sectionId: sec.section_id });
        });
        this.sectionsListEl.append(card);
        this.sectionCardEls.set(sec.section_id, card);
      }
    }
  }

  _renderDiagram() {
    const paper = this._currentPaper();
    const diagram = paper.diagram;
    this.svgNodeEls.clear();
    if (this.diagramTitleEl) this.diagramTitleEl.textContent = diagram.title;
    if (this.diagramSubtitleEl) this.diagramSubtitleEl.textContent = diagram.subtitle;

    if (this.diagramLegendEl) {
      this.diagramLegendEl.replaceChildren();
      for (const item of diagram.svg_spec?.legend || []) {
        const span = App.el("span", undefined, "legend-item");
        const swatch = App.el("span", undefined, "legend-swatch");
        if (swatch.style) swatch.style.background = item.color;
        span.append(swatch, App.el("span", item.label));
        this.diagramLegendEl.append(span);
      }
    }

    if (!this.diagramStageEl) return;
    if (typeof document.createElementNS !== "function") {
      this.diagramStageEl.textContent = diagram.title;
      return;
    }

    const viewBox = diagram.svg_spec?.viewBox || "0 0 820 278";
    const svg = createSvgEl("svg", {
      class: "diagram-svg",
      viewBox,
      role: "group",
      "aria-label": diagram.title,
    });

    const defs = createSvgEl("defs");
    const gridPat = createSvgEl("pattern", { id: "labDotGrid", width: 22, height: 22, patternUnits: "userSpaceOnUse" });
    gridPat.appendChild(createSvgEl("circle", { cx: 2, cy: 2, r: 0.9, fill: "rgba(56,189,248,0.16)" }));
    defs.appendChild(gridPat);

    const glow = createSvgEl("filter", { id: "neonGlowStrong", x: "-25%", y: "-25%", width: "150%", height: "150%" });
    glow.appendChild(
      createSvgEl("feDropShadow", { dx: 0, dy: 0, stdDeviation: 4.5, "flood-color": "#22d3ee", "flood-opacity": "0.68" })
    );
    defs.appendChild(glow);

    for (const [kind, st] of Object.entries(KIND_STYLES)) {
      const lg = createSvgEl("linearGradient", { id: `nodeGrad_${kind}`, x1: "0%", y1: "0%", x2: "0%", y2: "100%" });
      lg.appendChild(createSvgEl("stop", { offset: "0%", "stop-color": st.fillTop }));
      lg.appendChild(createSvgEl("stop", { offset: "100%", "stop-color": st.fillBot }));
      defs.appendChild(lg);
    }

    const addMarker = (id, color) => {
      const m = createSvgEl("marker", {
        id,
        viewBox: "0 0 10 10",
        refX: 8.5,
        refY: 5,
        markerWidth: 6.5,
        markerHeight: 6.5,
        orient: "auto-start-reverse",
      });
      m.appendChild(createSvgEl("path", { d: "M 0 1.2 L 9 5 L 0 8.8 z", fill: color }));
      defs.appendChild(m);
    };
    addMarker("arrowCyan", "#38bdf8");
    addMarker("arrowAmber", "#f59e0b");
    addMarker("arrowRose", "#f43f5e");
    addMarker("arrowEmerald", "#34d399");
    svg.appendChild(defs);

    const vb = viewBox.split(/\s+/).map(Number);
    svg.appendChild(createSvgEl("rect", { x: 0, y: 0, width: vb[2] || 820, height: vb[3] || 278, fill: "url(#labDotGrid)" }));

    const nodeMap = new Map(diagram.nodes.map((n) => [n.id, n]));
    const edges = diagram.edges || [];
    const edgePairSet = new Set(edges.map((e) => `${e.source}->${e.target}`));

    const edgesLayer = createSvgEl("g");
    for (const edge of edges) {
      const src = nodeMap.get(edge.source);
      const dst = nodeMap.get(edge.target);
      if (!src || !dst) continue;
      const isRev = edgePairSet.has(`${edge.target}->${edge.source}`);
      const geom = this._edgeGeometry(src, dst, isRev);
      const isDashed = edge.style === "dashed";
      let color = "#38bdf8";
      let marker = "arrowCyan";
      if ((src.kind === "risk" || dst.kind === "risk") && isDashed) {
        color = "#f43f5e";
        marker = "arrowRose";
      } else if (src.kind === "loss" || dst.kind === "loss") {
        color = "#f59e0b";
        marker = "arrowAmber";
      } else if (dst.kind === "input") {
        color = "#34d399";
        marker = "arrowEmerald";
      }

      const eg = createSvgEl("g");
      eg.appendChild(
        createSvgEl("path", {
          d: geom.d,
          class: "arch-edge-path",
          stroke: color,
          "stroke-width": 2,
          "stroke-opacity": isDashed ? 0.78 : 0.88,
          "stroke-dasharray": isDashed ? "6 4" : "none",
          "marker-end": `url(#${marker})`,
        })
      );
      eg.appendChild(
        createSvgEl("path", {
          d: geom.d,
          class: "arch-edge-flow",
          stroke: "#ffffff",
          "stroke-width": 1.4,
          "stroke-opacity": 0.42,
        })
      );
      if (edge.label) {
        const pillW = Math.max(44, edge.label.length * 7.6 + 14);
        eg.appendChild(
          createSvgEl("rect", {
            x: geom.labelX - pillW / 2,
            y: geom.labelY - 9,
            width: pillW,
            height: 18,
            rx: 5,
            fill: "rgba(7, 11, 20, 0.94)",
            stroke: color,
            "stroke-opacity": 0.5,
            "stroke-width": 1,
          })
        );
        const lbl = createSvgEl("text", {
          x: geom.labelX,
          y: geom.labelY + 3.5,
          "text-anchor": "middle",
          fill: "#e2e8f0",
          "font-size": 10,
          "font-weight": 700,
        });
        lbl.textContent = edge.label;
        eg.appendChild(lbl);
      }
      edgesLayer.appendChild(eg);
    }
    svg.appendChild(edgesLayer);

    const nodesLayer = createSvgEl("g");
    for (const node of diagram.nodes) {
      const style = KIND_STYLES[node.kind] || KIND_STYLES.router;
      const ng = createSvgEl("g", {
        class: "arch-node",
        tabindex: "0",
        role: "button",
        "data-node-id": node.id,
        "aria-label": `${node.label}: click to trace section ${node.linked_section_id}`,
      });
      ng.appendChild(
        createSvgEl("rect", {
          class: "node-box",
          x: node.x,
          y: node.y,
          width: node.width,
          height: node.height,
          rx: 10,
          fill: `url(#nodeGrad_${node.kind in KIND_STYLES ? node.kind : "router"})`,
          stroke: style.stroke,
          "stroke-width": 1.6,
        })
      );
      ng.appendChild(
        createSvgEl("rect", {
          x: node.x + 10,
          y: node.y + 1,
          width: Math.max(24, node.width - 20),
          height: 3,
          rx: 2,
          fill: style.stroke,
        })
      );

      const badgeW = style.badge.length * 6.2 + 10;
      ng.appendChild(
        createSvgEl("rect", {
          x: node.x + 8,
          y: node.y + 8,
          width: badgeW,
          height: 15,
          rx: 4,
          fill: "rgba(7, 11, 20, 0.72)",
          stroke: style.stroke,
          "stroke-opacity": 0.65,
          "stroke-width": 0.9,
        })
      );
      const badgeTxt = createSvgEl("text", {
        x: node.x + 8 + badgeW / 2,
        y: node.y + 18.5,
        "text-anchor": "middle",
        fill: style.stroke,
        "font-size": 8.8,
        "font-weight": 800,
      });
      badgeTxt.textContent = style.badge;
      ng.appendChild(badgeTxt);

      const traceTxt = createSvgEl("text", {
        x: node.x + node.width - 8,
        y: node.y + 18.5,
        "text-anchor": "end",
        fill: "rgba(203,213,225,0.78)",
        "font-size": 9,
        "font-weight": 700,
      });
      traceTxt.textContent = "↗ Trace";
      ng.appendChild(traceTxt);

      const titleTxt = createSvgEl("text", {
        x: node.x + node.width / 2,
        y: node.y + 42,
        "text-anchor": "middle",
        fill: "#ffffff",
        "font-size": 12.2,
        "font-weight": 800,
      });
      titleTxt.textContent = node.label;
      ng.appendChild(titleTxt);

      const subTxt = createSvgEl("text", {
        x: node.x + node.width / 2,
        y: node.y + 60,
        "text-anchor": "middle",
        fill: "#bae6fd",
        "font-size": 10.6,
        "font-weight": 600,
      });
      subTxt.textContent = node.sublabel || "";
      ng.appendChild(subTxt);

      const activate = () => {
        this.highlightSection({ sectionId: node.linked_section_id });
        this._scrollSectionIntoView(node.linked_section_id);
      };
      ng.addEventListener("click", activate);
      ng.addEventListener("keydown", (evt) => {
        if (evt.key === "Enter" || evt.key === " ") {
          evt.preventDefault();
          activate();
        }
      });
      ng.addEventListener("mouseenter", (evt) => this._showDiagramTooltip(node, evt));
      ng.addEventListener("mousemove", (evt) => this._positionDiagramTooltip(evt));
      ng.addEventListener("mouseleave", () => {
        if (this.diagramTooltipEl) this.diagramTooltipEl.hidden = true;
      });

      nodesLayer.appendChild(ng);
      this.svgNodeEls.set(node.id, { el: ng, sectionId: node.linked_section_id });
    }
    svg.appendChild(nodesLayer);
    this.diagramStageEl.replaceChildren(svg);
  }

  _edgeGeometry(src, dst, isRev) {
    const scx = src.x + src.width / 2;
    const scy = src.y + src.height / 2;
    const dcx = dst.x + dst.width / 2;
    const dcy = dst.y + dst.height / 2;

    if (Math.abs(scx - dcx) < 40) {
      const goingDown = dcy > scy;
      const offset = isRev ? (goingDown ? -32 : 32) : 0;
      const x1 = scx + offset;
      const y1 = goingDown ? src.y + src.height : src.y;
      const x2 = dcx + offset;
      const y2 = goingDown ? dst.y : dst.y + dst.height;
      const ctrlX = x1 + (isRev ? (goingDown ? -20 : 20) : 0);
      const midY = (y1 + y2) / 2;
      return {
        d: `M ${x1} ${y1} Q ${ctrlX} ${midY} ${x2} ${y2}`,
        labelX: (x1 + ctrlX) / 2,
        labelY: midY,
      };
    }

    const goingRight = dcx >= scx;
    const x1 = goingRight ? src.x + src.width : src.x;
    const y1 = scy;
    const x2 = goingRight ? dst.x : dst.x + dst.width;
    const y2 = dcy;
    const ctrl = Math.max(30, Math.abs(x2 - x1) * 0.44);
    const cx1 = goingRight ? x1 + ctrl : x1 - ctrl;
    const cx2 = goingRight ? x2 - ctrl : x2 + ctrl;
    return {
      d: `M ${x1} ${y1} C ${cx1} ${y1}, ${cx2} ${y2}, ${x2} ${y2}`,
      labelX: (x1 + x2) / 2,
      labelY: (y1 + y2) / 2 - (Math.abs(y2 - y1) < 12 ? 12 : 0),
    };
  }

  _showDiagramTooltip(node, evt) {
    if (!this.diagramTooltipEl) return;
    this.diagramTooltipEl.replaceChildren(
      App.el("div", node.label, "svg-tooltip-title"),
      App.el("div", node.tooltip || node.sublabel || ""),
      App.el("div", `↗ Click to jump to ${node.linked_section_id}`, "svg-tooltip-link")
    );
    this.diagramTooltipEl.hidden = false;
    this._positionDiagramTooltip(evt);
  }

  _positionDiagramTooltip(evt) {
    if (!this.diagramTooltipEl || this.diagramTooltipEl.hidden || !this.diagramViewportEl) return;
    if (typeof this.diagramViewportEl.getBoundingClientRect !== "function") return;
    const rect = this.diagramViewportEl.getBoundingClientRect();
    const relX = evt.clientX - rect.left;
    const relY = evt.clientY - rect.top;
    const left = relX + 240 > rect.width ? Math.max(8, relX - 235) : relX + 12;
    const top = relY + 80 > rect.height ? Math.max(8, relY - 76) : relY + 10;
    this.diagramTooltipEl.style.left = `${left}px`;
    this.diagramTooltipEl.style.top = `${top}px`;
  }

  _renderCritic() {
    const paper = this._currentPaper();
    const critic = paper.critic;
    if (this.criticVerdictEl) this.criticVerdictEl.textContent = critic.verdict;
    if (this.criticOverallScoreEl) this.criticOverallScoreEl.textContent = String(critic.overall_score);
    if (this.criticRiskLevelEl) {
      this.criticRiskLevelEl.textContent = critic.risk_level;
      setClassFlag(this.criticRiskLevelEl, "is-high", critic.risk_level === "HIGH");
      setClassFlag(this.criticRiskLevelEl, "is-low", critic.risk_level === "LOW");
    }

    // 5-Axis SVG Radar
    if (this.radarStageEl) {
      if (typeof document.createElementNS !== "function") {
        this.radarStageEl.textContent = `5-Axis Radar Score: ${critic.overall_score}/100`;
      } else {
        const dims = critic.dimensions || [];
        const cx = 190;
        const cy = 112;
        const radius = 70;
        const count = dims.length || 5;
        const svg = createSvgEl("svg", {
          class: "radar-svg",
          viewBox: "0 0 380 222",
          role: "img",
          "aria-label": `5-axis red-team logic radar scoring ${critic.overall_score} out of 100`,
        });

        const defs = createSvgEl("defs");
        const grad = createSvgEl("linearGradient", { id: "radarFillGrad", x1: "0%", y1: "0%", x2: "100%", y2: "100%" });
        grad.appendChild(createSvgEl("stop", { offset: "0%", "stop-color": "#38bdf8", "stop-opacity": "0.45" }));
        grad.appendChild(createSvgEl("stop", { offset: "55%", "stop-color": "#a855f7", "stop-opacity": "0.36" }));
        grad.appendChild(createSvgEl("stop", { offset: "100%", "stop-color": "#f43f5e", "stop-opacity": "0.42" }));
        defs.appendChild(grad);
        svg.appendChild(defs);

        const pt = (i, r) => {
          const ang = -Math.PI / 2 + (i * 2 * Math.PI) / count;
          return [cx + Math.cos(ang) * radius * r, cy + Math.sin(ang) * radius * r];
        };

        for (const lvl of [0.2, 0.4, 0.6, 0.8, 1.0]) {
          svg.appendChild(
            createSvgEl("polygon", {
              points: Array.from({ length: count }, (_, i) => pt(i, lvl).join(",")).join(" "),
              fill: lvl === 1 ? "rgba(15,23,42,0.48)" : "none",
              stroke: lvl === 1 ? "rgba(56,189,248,0.38)" : "rgba(148,163,184,0.18)",
              "stroke-width": lvl === 1 ? 1.3 : 1,
            })
          );
        }

        for (let i = 0; i < count; i++) {
          const [px, py] = pt(i, 1.0);
          svg.appendChild(createSvgEl("line", { x1: cx, y1: cy, x2: px, y2: py, stroke: "rgba(148,163,184,0.22)", "stroke-width": 1 }));
        }

        const coords = dims.map((d, i) => pt(i, Math.max(0.1, Math.min(1, d.score / (d.max_score || 100)))));
        svg.appendChild(
          createSvgEl("polygon", {
            points: coords.map((p) => p.join(",")).join(" "),
            fill: "url(#radarFillGrad)",
            stroke: "#38bdf8",
            "stroke-width": 2.2,
            "stroke-linejoin": "round",
          })
        );

        dims.forEach((d, i) => {
          const [dx, dy] = coords[i];
          const isWeak = d.score < 60;
          svg.appendChild(
            createSvgEl("circle", {
              cx: dx,
              cy: dy,
              r: 4,
              fill: isWeak ? "#f43f5e" : "#22d3ee",
              stroke: "#070b14",
              "stroke-width": 1.5,
            })
          );

          const [lx, ly] = pt(i, 1.28);
          const anchor = Math.abs(lx - cx) < 12 ? "middle" : lx > cx ? "start" : "end";
          const lbl = createSvgEl("text", {
            x: lx,
            y: ly + (ly < cy ? -3 : 6),
            "text-anchor": anchor,
            fill: isWeak ? "#fda4af" : "#e2e8f0",
            "font-size": 11,
            "font-weight": 700,
          });
          lbl.textContent = `${d.name} ${d.score}`;
          svg.appendChild(lbl);
        });

        this.radarStageEl.replaceChildren(svg);
      }
    }

    // Collapsible Vulnerability Accordion
    if (this.vulnListEl) {
      this.vulnListEl.replaceChildren();
      (critic.vulnerabilities || []).forEach((v, idx) => {
        const details = App.el("details", undefined, `vuln-card sev-${v.severity.toLowerCase()}`);
        if (idx === 0) details.open = true;

        const summary = App.el("summary", undefined, "vuln-summary");
        summary.append(
          App.el("span", v.severity, `sev-badge ${v.severity}`),
          App.el("span", v.title, "vuln-title-text"),
          App.el("span", "▾", "vuln-chevron")
        );

        const body = App.el("div", undefined, "vuln-body");
        const pEv = App.el("p", undefined, "vuln-field");
        pEv.append(App.el("strong", "Evidence: "), document.createTextNode(v.evidence));
        const pMech = App.el("p", undefined, "vuln-field");
        pMech.append(App.el("strong", "Failure Mode: "), document.createTextNode(v.mechanism));

        const actions = App.el("div", undefined, "vuln-actions");
        const btnLoc = App.el("button", `↗ Locate ${v.linked_section_id}`, "btn-vuln-locate");
        btnLoc.type = "button";
        btnLoc.addEventListener("click", () => {
          this.highlightSection({ sectionId: v.linked_section_id, riskTone: true });
          this._scrollSectionIntoView(v.linked_section_id);
        });

        const btnAtk = App.el("button", `💥 ${v.falsify_label || "Falsify Claim"}`, "btn-vuln-attack");
        btnAtk.type = "button";
        btnAtk.addEventListener("click", () => {
          this.setHyperparameters({ paperId: paper.id, params: v.falsify_params });
          const runRes = this.runBenchmark({ paperId: paper.id });
          this.highlightSection({ sectionId: v.linked_section_id, riskTone: true });
          if (runRes.ok) {
            this._toast(runRes.verdict, runRes.passed ? "ok" : "warn");
          }
        });

        actions.append(btnLoc, btnAtk);
        body.append(pEv, pMech, actions);
        details.append(summary, body);
        this.vulnListEl.append(details);
      });
    }
  }

  _renderPresets() {
    const paper = this._currentPaper();
    this.presetChipEls.clear();
    if (!this.presetChipsEl) return;
    this.presetChipsEl.replaceChildren();

    for (const preset of paper.presets || []) {
      const btn = App.el("button", preset.label, `preset-chip is-${preset.kind}-preset`);
      btn.type = "button";
      btn.id = `preset-btn-${preset.id}`;
      const isMatch = Object.entries(preset.params).every(([k, v]) => this.hyperparams[k] === v);
      setClassFlag(btn, "is-active", isMatch);

      btn.addEventListener("click", () => {
        this.setHyperparameters({ paperId: paper.id, params: preset.params });
        const runRes = this.runBenchmark({ paperId: paper.id });
        if (runRes.ok) {
          this._toast(`${preset.label} → ${runRes.verdict}`, runRes.passed ? "ok" : "warn");
        }
      });
      this.presetChipsEl.append(btn);
      this.presetChipEls.set(preset.id, btn);
    }
  }

  _renderHyperparams() {
    const paper = this._currentPaper();
    this.paramInputs.clear();
    if (this.hyperparamControlsEl) {
      this.hyperparamControlsEl.replaceChildren();

      for (const [key, spec] of Object.entries(paper.paramsSpec || {})) {
        const card = App.el("div", undefined, "param-card");
        const val = this.hyperparams[key];

        if (spec.type === "boolean") {
          const row = App.el("div", undefined, "param-toggle-row");
          const labelSpan = App.el("span", spec.label, "param-label");
          const toggleLabel = App.el("label", undefined, `param-toggle-label${val ? "" : " is-off"}`);
          const chk = document.createElement("input");
          chk.type = "checkbox";
          chk.id = `param-input-${key}`;
          chk.checked = Boolean(val);
          const statusTxt = App.el("span", val ? "ENABLED" : "DISABLED");

          chk.addEventListener("change", () => {
            this.setHyperparameters({ paperId: paper.id, params: { [key]: Boolean(chk.checked) } });
          });

          toggleLabel.append(chk, statusTxt);
          row.append(labelSpan, toggleLabel);
          card.append(row);
          this.paramInputs.set(key, chk);
        } else {
          const top = App.el("div", undefined, "param-top");
          top.append(App.el("label", spec.label, "param-label"));
          const numInput = document.createElement("input");
          numInput.type = "number";
          numInput.id = `param-input-${key}`;
          numInput.className = "param-num-input";
          numInput.min = String(spec.min);
          numInput.max = String(spec.max);
          numInput.step = String(spec.step);
          numInput.value = String(val);

          const slider = document.createElement("input");
          slider.type = "range";
          slider.id = `param-slider-${key}`;
          slider.className = "param-slider";
          slider.min = String(spec.min);
          slider.max = String(spec.max);
          slider.step = String(spec.step);
          slider.value = String(val);
          slider.setAttribute("aria-label", spec.label);

          const applyNumeric = (raw) => {
            const parsed = spec.type === "integer" ? parseInt(raw, 10) : parseFloat(raw);
            if (!Number.isFinite(parsed)) return;
            const res = this.setHyperparameters({ paperId: paper.id, params: { [key]: parsed } });
            if (!res.ok) {
              this._toast(res.reason, "warn");
              numInput.value = String(this.hyperparams[key]);
              slider.value = String(this.hyperparams[key]);
            }
          };

          slider.addEventListener("input", () => {
            numInput.value = slider.value;
          });
          slider.addEventListener("change", () => applyNumeric(slider.value));
          numInput.addEventListener("change", () => applyNumeric(numInput.value));

          top.append(numInput);
          card.append(top, slider);
          this.paramInputs.set(key, numInput);
        }

        this.hyperparamControlsEl.append(card);
      }
    }

    if (this.hyperparamFormulaBarEl) {
      this.hyperparamFormulaBarEl.textContent = `Active Config: ${App.formatParamsSummary(paper, this.hyperparams)}`;
    }
  }

  _renderStaleRunBanner(subtitle) {
    if (this.execBannerEl) {
      this.execBannerEl.className = "exec-status-banner is-stale";
    }
    if (this.execIconEl) this.execIconEl.textContent = "⏳";
    if (this.execTitleEl) this.execTitleEl.textContent = "Config Changed · Re-Run Required";
    if (this.execSubEl) this.execSubEl.textContent = subtitle;
    if (this.execDurationEl) this.execDurationEl.textContent = "-- ms";
  }

  _renderRunResult(run) {
    if (this.execBannerEl) {
      this.execBannerEl.className = `exec-status-banner ${run.passed ? "is-pass" : "is-fail"}`;
    }
    if (this.execIconEl) this.execIconEl.textContent = run.passed ? "✅" : "🚨";
    if (this.execTitleEl) this.execTitleEl.textContent = run.verdict;
    if (this.execSubEl) {
      this.execSubEl.textContent = `${run.runId} · ${App.formatParamsSummary(this._currentPaper(), run.hyperparams)}`;
    }
    if (this.execDurationEl) this.execDurationEl.textContent = `${run.durationMs} ms`;

    if (this.kpiGridEl) {
      this.kpiGridEl.replaceChildren();
      for (const kpi of run.kpis || []) {
        const card = App.el("div", undefined, `kpi-card is-${kpi.tone}`);
        card.append(App.el("span", kpi.label, "kpi-label"), App.el("strong", kpi.value, "kpi-value"));
        this.kpiGridEl.append(card);
      }
    }

    // HiDPI Dual Canvas Plot
    renderSimulationChart(this.simCanvasEl, run);

    // 5-Assertion Matrix
    if (this.testsMatrixEl) {
      this.testsMatrixEl.replaceChildren();
      for (const t of run.tests || []) {
        const card = App.el("div", undefined, `test-badge-card${t.passed ? "" : " is-fail"}`);
        const top = App.el("div", undefined, "test-badge-top");
        top.append(
          App.el("span", t.passed ? "PASS" : "FAIL", `test-pill ${t.passed ? "PASS" : "FAIL"}`),
          App.el("span", t.name, "test-name")
        );
        card.append(top, App.el("div", `${t.actual}  (${t.threshold})`, "test-vals"));
        this.testsMatrixEl.append(card);
      }
    }

    if (this.terminalOutputEl) {
      this.terminalOutputEl.textContent = run.stdout;
    }
    if (this.terminalExitTagEl) {
      this.terminalExitTagEl.textContent = run.passed ? "EXIT 0 · PASS" : "EXIT 1 · FAIL";
    }
  }

  _renderCertificates() {
    if (this.certCountBadgeEl) {
      this.certCountBadgeEl.textContent = `${this.certificates.length} Signed`;
    }
    if (this.certEmptyEl) {
      this.certEmptyEl.hidden = this.certificates.length > 0;
    }
    if (!this.certListEl) return;
    this.certListEl.replaceChildren();

    for (const cert of this.certificates) {
      const li = App.el("li", undefined, `cert-item${cert.passed ? "" : " is-fail-cert"}`);
      const top = App.el("div", undefined, "cert-item-top");
      top.append(App.el("span", `${cert.certificateId} · ${cert.verdict}`));

      const dlBtn = App.el("button", "⬇ JSON", "btn-download-cert");
      dlBtn.type = "button";
      dlBtn.addEventListener("click", () => this._downloadCertJson(cert));
      top.append(dlBtn);

      const meta = App.el(
        "div",
        `Reviewer: ${cert.reviewerName} · ${cert.today}${cert.note ? ` · "${cert.note}"` : ""}`,
        "cert-meta"
      );
      const hash = App.el("div", `SHA-256: ${cert.sha256}`, "cert-hash");

      li.append(top, meta, hash);
      this.certListEl.append(li);
    }
  }

  _downloadCertJson(cert) {
    if (typeof Blob === "undefined" || typeof URL === "undefined" || typeof URL.createObjectURL !== "function") {
      return;
    }
    const blob = new Blob([JSON.stringify(cert, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${cert.certificateId.toLowerCase()}-${cert.paperId}.json`;
    document.body.append(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }
}

// Start only on the main workbench page. bridge/bridge-actions.js imports this module
// for App.publicCatalog(), App.searchCatalog() and App.factsIn() in a frame without page DOM.
if (typeof document !== "undefined" && document.querySelector("#paper-sections-list")) {
  App.page = new App();
  App.page.start();
}
