# Devpost Submission Copy — Open Agentic Web Challenge

> **Ready-to-paste Devpost form copy** for the Open Agentic Web Challenge ($10,000 Hackathon).  
> Every technical claim, numerical metric, URL, and automated test count below is directly verified against the live repository (`paper2bench-agentic-web`).

---

## 1. Basic Submission Metadata

- **Project Title**: `Paper2Bench — Browser-Native Open Agentic Workbench for Falsifiable ML Paper Audits`
- **Tagline (112 chars)**: `Turn ML papers into falsifiable browser benchmarks with cross-site peer agents and an open Spec 0.3 CLI auditor.`
- **Built With**: `Open Agentic Web`, `Neuro SAN`, `JavaScript (ES Modules)`, `HTML5 Canvas`, `SVG`, `Web Crypto API`, `Node.js`, `GitHub Pages`, `Playwright`, `Mozilla Otari`, `Python`
- **License**: `Apache-2.0`

### Public Links & Live URLs
- **Try It Out (Live Primary Open Agentic Website)**: `https://zhouhongbao-cpu.github.io/paper2bench-agentic-web/`
- **Primary Agent Manifest**: `https://zhouhongbao-cpu.github.io/paper2bench-agentic-web/agent-manifest.json`
- **Primary Agent Network URL**: `https://zhouhongbao-cpu.github.io/paper2bench-agentic-web/paper2bench`
- **Companion Peer Open Agentic Website (`ReproRegistry`)**: `https://zhouhongbao-cpu.github.io/paper2bench-agentic-web/registry/`
- **Companion Peer Network URL**: `https://zhouhongbao-cpu.github.io/paper2bench-agentic-web/registry/repro_registry`
- **GitHub Repository**: `https://github.com/zhouhongbao-cpu/paper2bench-agentic-web`
- **Open-Source Community Tool (`agentic-site-auditor.mjs`)**: `https://github.com/zhouhongbao-cpu/paper2bench-agentic-web/tree/main/tools/agentic-site-auditor`
- **Demo Video (101.3s / 1m41s, 1080p H.264, 100% Real Browser Recording, No AI TTS/Avatar)**: `[UPLOAD submission/paper2bench_demo_105s.mp4 (18.31 MB, 1920x1080, 30fps) TO YOUTUBE AND PASTE URL HERE]`

---

## 2. Project Story (Copy-Paste Ready for Devpost Markdown Editor)

### Inspiration
Machine learning research faces a quiet reproducibility crisis. Top-venue papers present polished ablation tables inside static PDFs, yet critical assumptions—like an auxiliary load-balancing loss in Mixture-of-Experts routing, strict causal masking in Grouped-Query Attention, or sufficient adapter rank in LoRA—can collapse catastrophically under tiny hyperparameter shifts.

At the same time, today's web agents are still forced to scrape brittle DOMs or rely on centralized backend wrappers just to interact with technical tools. We asked a simple question: **What if any ML paper could become a zero-backend, live, falsifiable browser benchmark—and expose structured, verifiable, cross-site Open Agentic Web actions so both humans and autonomous agents can audit and falsify claims in seconds?**

### What it does
**Paper2Bench** is a dual-site **Open Agentic Web (MVP Spec 0.3)** ecosystem plus an open-source community compliance tool, all running natively on static hosting with zero external CDN dependencies:

1. **Browser-Native Falsifiable Scientific Workbench (`Paper2Bench`)**
   - **Three Built-In Flagship Papers + Custom Paper Ingestion**: Instant switching across **Flash-MoE** (*Sparse Top-2 Gating MoE with Differentiable Load-Balancing*), **GQA + RoPE** (*Grouped-Query Causal Attention with Online Flash Tiling*), and **LoRA Rank** (*Low-Rank Adaptation Spectral Stability*), plus live local `.md`/`.txt` paper parsing.
   - **Bidirectional Traceability & Red-Team Radar**: Clicking any node in the interactive SVG architecture diagram laser-highlights its mathematical evidence section on the left; a 5-axis Red-Team Logic Radar surfaces methodological vulnerabilities alongside pure-JS N-gram TF-IDF cosine local vector search.
   - **100% Real Client-Side Numerical Falsification**: Clicking **`▶ Run Minimal Repro`** executes real Float64 numerical simulations in browser JavaScript and renders HiDPI dual Canvas plots with 5 quantitative assertions (`ALL PASS (5/5) · Verified` — Flash-MoE `Load CV = 0.112`, `Peak E3 Share = 15.6%`, `Token Drop = 0.0%`, `Routing Entropy = 0.997`). Clicking **`💥 Ablate Aux Loss (0.0)`** immediately falsifies the routing assumption (`FAIL (3/5 Breached) · Hypothesis Falsified` — `Load CV = 1.688`, `Peak E3 Share = 50.0%`, `Token Drop = 66.8%`), turning 8 balanced emerald experts into scarlet collapse spikes breaching the capacity ceiling. The same instant verification and falsification works for **GQA + RoPE** (`Future Leakage = 0.00`, `128K KV Mem = 4.0 GB`, `Flash Error = 2.22e-16`, `RoPE Drift = 8.88e-16`) and **LoRA Rank** (`ALL PASS (5/5)` → spectral collapse at `r = 1`).
   - **Cryptographic Irreversible Audit Certificates**: Both humans and the embedded agent can invoke **`🔏 Sign Audit Certificate`** (`website_publish_audit_certificate`), guarded by an explicit confirmation modal and optimistic concurrency (`expectedVersion`), minting a deterministic SHA-256 audit certificate into the on-page ledger.

2. **Spec-Compliant Multi-Agent Runtime & Bidirectional Cross-Site Peer Linking (`ReproRegistry`)**
   - **Unmodified Official Runtime & Tight 2-Agent Neuro SAN Network**: Ships the unmodified Open Agentic Web browser runtime (`runtime/`) with a 2-agent plain-delegation network (`paper2bench_assistant` delegating deep vulnerability audits to `logic_critic_specialist`, zero AAOSA, zero `demo_mode`, and strictly disciplined instruction & `CALL_BUDGET` footprint).
   - **7 Structured Site Actions with Explicit Safety Tiers**: `get_workbench_state` (`read`), `search_paper_sections` (`read`), `select_paper` (`write`), `highlight_section` (`write`), `set_hyperparameters` (`write`), `run_benchmark` (`write`), and `publish_audit_certificate` (`irreversible` with review modal & refusal path).
   - **BYOK Privacy Transparency & Cross-Site Peer Linking**: Clearly discloses that chat messages and page data go only to the visitor's chosen BYOK LLM provider (defaulting to Mozilla Otari router `https://api.otari.ai/api/v1` with `alibaba/qwen3.8-flash`). Links bidirectionally to our independent companion Open Agentic Website, **`ReproRegistry`** (`/registry/`), which maintains historical top-venue reproducibility rates and known fragile hyperparameter blacklists. Cross-site calls enforce a `closed` peer policy (`allowed_peers`), trigger an explicit visitor **Peer Consent Card**, and expose safe public read-only capabilities over open bridges (`callerOrigins: ["*"]`) so *any* third-party Open Agentic Website can query Paper2Bench's catalog or ReproRegistry's fragility baselines.

3. **Open-Source Community Tool: `agentic-site-auditor.mjs`**
   - Built for every developer participating in the Open Agentic Web ecosystem, `tools/agentic-site-auditor/auditor.mjs` is a **zero-dependency Node.js 22+ CLI** that audits any local directory (`--dir`) or live HTTPS Open Agentic Website URL across **12 MVP Spec 0.3 compliance checks**: manifest completeness, network JSON hygiene (no `demo_mode` or unexpanded placeholders), `.well-known` discovery, runtime & bridge integrity, live CORS / iframe header checks, instruction length (`< 5,000` chars) & `CALL_BUDGET` (`< 16,000` chars) guardrails, and security/API-key leak hygiene. It outputs a **0–100 compliance score**, colorized terminal tables, and `--json` / `--markdown` CI reports.

### How we built it
- **Unified `App.page` Architecture**: All interactive workbench mutations—paper selection, section laser-highlighting, hyperparameter updates, numerical benchmark runs, and SHA-256 audit certificate issuance—live inside a single exported `App.page` facade (`script.js`). Both human UI clicks and `site-actions.js` call the exact same validated methods, ensuring zero state drift.
- **Deterministic Browser Math & Dual-Environment Compatibility**: `sim_engine.js` implements real MoE Top-2 routing load balancing, RoPE orthogonality & causal attention matrix computation, LoRA singular spectrum analysis, local TF-IDF cosine search, and deterministic SHA-256 hashing (using Web Crypto with a pure-JS synchronous fallback) so the entire workbench runs identically in Chromium and in Node.js DOM stand-in test harnesses.
- **Official Spec 0.3 Compilation & Independent Peer Site**: Both `paper2bench.hocon` and `registry/repro_registry.hocon` are compiled with the official `build_network.mjs` toolchain to generate `.network.json`, `agent-mcp.json`, `.well-known/*`, and `bridge/` artifacts, verified with `--check` (**0 errors, 0 warnings**).
- **Optional Local Companion Sandbox**: For teams wanting deep Python execution beyond static GitHub Pages, `companion-python-sandbox/` cleanly packages an optional local AST-guarded Python execution backend without interfering with static deployment.
- **End-to-End Verification Pipeline**: Automated coverage spans official-style Node.js runtime/action/bridge tests (`node --test`), `agentic-site-auditor` self-tests, and headless Chromium Playwright E2E tests verifying zero console errors, zero page errors, visual integrity at 1440×900, and real falsification state transitions.

### Challenges we ran into
- **Respecting `CALL_BUDGET` Without Losing Scientific Depth**: Combining a 2-agent Neuro SAN prompt, partner linking rules, and 7 JSON action schemas initially pushed token/character overhead near the 16,000-character budget. We tightened schemas with strict `additionalProperties: false`, separated read-only state snapshots from concise action descriptions, and validated budgets automatically in CI tests.
- **Dual Compatibility Between Real HiDPI Canvas and Minimal Node DOM Stand-Ins**: Official Open Agentic Web tests drive `site-actions.js` against a lightweight DOM stand-in lacking `canvas.getContext("2d")` or `window.matchMedia`. Structuring rendering with defensive guards allowed 100% of numerical simulations, certificate hashing, and state mutations to pass seamlessly in both Node.js and real Chromium.
- **Race-Safe Irreversible Actions**: To prevent an agent from signing an audit certificate against stale benchmark numbers after a user tweaks a hyperparameter, we enforced an explicit `expectedVersion` optimistic lock checked during both pre-modal review (`checkAuditCertificate`) and commit (`publishAuditCertificate`), returning structured refusals without ever opening a broken confirmation dialog.
- **Zero-Scroll 1440×900 Scientific Ergonomics**: Fitting paper outlines, interactive SVG diagrams, a 5-axis radar, hyperparameter ablation pills, live status banners, 4 KPI cards, HiDPI dual Canvas charts, assertion matrices, and the audit ledger on a single 1440×900 viewport—while also keeping the dark-themed embedded `#agent-app` runtime readable with high contrast—required disciplined CSS grid engineering and pixel-by-pixel Playwright visual inspection.

### Accomplishments that we're proud of
- **Two Live, Mutually Compliant Open Agentic Websites**: Both `Paper2Bench` (`CALL_BUDGET = 13,230 chars`, Front Agent `4,437` chars, Specialist `2,115` chars) and `ReproRegistry` (`CALL_BUDGET = 8,807 chars`, Front Agent `3,163` chars) deploy statically on GitHub Pages, pass `build_network.mjs --check` and `check_partner.mjs` with **0 errors and 0 warnings**, and score **100/100 (Grade A+, 12/12 PASS)** on `agentic-site-auditor.mjs`.
- **Instant, Authentic Scientific Falsification**: One click turns a verified `ALL PASS (5/5)` Flash-MoE simulation (`Load CV = 0.112`, `0.0%` token drop) into a `FAIL (3/5 Breached)` expert-collapse demonstration (`Load CV = 1.688`, `66.8%` token drop) backed by real Float64 math and live HiDPI Canvas rendering—no canned images, no fake backends.
- **Reproducible, Zero-Error Quality Bar**: **31/31 automated tests PASS** (`11/11` primary Open Agentic Web protocol & runtime tests + `11/11` companion `ReproRegistry` protocol tests + `8/8` `agentic-site-auditor` unit tests + `1/1` full dual-site Playwright Chromium E2E test over official `serve_site.mjs`) with **0 Console Errors, 0 Page Errors, and 0 Failed HTTP Requests**.
- **Giving Back to the Community**: `agentic-site-auditor.mjs` turns the subtle checklist of MVP Spec 0.3 into an instant 1-command audit any Open Agentic Web builder can run locally or in CI.

### What we learned
- **Structured Actions Beat DOM Scraping**: Exposing clean `read` / `write` / `irreversible` site actions with strict schemas and `expectedVersion` checks makes browser agents dramatically more reliable, auditable, and trustworthy than click-and-scrape automation.
- **Static Hosting Is Enough for Rich Agentic Apps**: Pairing static ES modules and Canvas numerical computation with client-side Neuro SAN + BYOK LLM routing removes server operational burden while giving users full transparency over where their data travels.
- **Cross-Site Bridges Unlock Composable Science**: Splitting the workbench (`Paper2Bench`) from the independent historical baseline authority (`ReproRegistry`) demonstrated how specialized Open Agentic Websites can collaborate safely via Consent Cards and open read-only bridges.

### What's next
- **Community Fragility Graph**: Turn `ReproRegistry` into an open, PR-curated registry of reproducible failure modes across arXiv ML papers.
- **WebGPU & Pyodide Acceleration**: Enable larger matrix ablations and custom PyTorch/NumPy snippets directly inside the browser sandbox while keeping static hosting.
- **GitHub Action for `agentic-site-auditor`**: Publish a drop-in CI action so every Open Agentic Website repository automatically validates Spec 0.3 compliance, CORS headers, and `CALL_BUDGET` on every pull request.
- **Richer CRUSE Scientific Widgets**: Add interactive ablation sliders and side-by-side diff cards directly inside the `#agent-app` chat transcript.

---

## 3. Alignment with Judging Criteria (4 × 25%)

| Judging Dimension (25% each) | Concrete Evidence in Paper2Bench |
|---|---|
| **Technological Implementation (25%)** | Strict Open Agentic Web MVP Spec 0.3 compliance (`build_network.mjs --check` 0 errors/0 warnings); unmodified official `runtime/`; 2-agent plain-delegation Neuro SAN network (no AAOSA, no `demo_mode`, tight `<16k` CALL_BUDGET); 7 schema-validated `website_*` actions with `read`/`write`/`irreversible` separation & `expectedVersion` optimistic locking; real browser numerical engine (MoE, GQA+RoPE, LoRA) + SHA-256 certificates; full Node.js + Playwright test suites with 0 console/page errors. |
| **Design & User Experience (25%)** | Deep Space Lab dark research aesthetic at 1440×900 zero-scroll; interactive SVG architecture diagrams with bidirectional laser section tracing; 5-axis Red-Team Logic Radar; unmistakable green (`ALL PASS 5/5`) → red (`FAIL 3/5 Breached`) falsification contrast on HiDPI Canvas; high-contrast dark-themed `#agent-app`, BYOK settings, CRUSE rich cards, explicit confirmation modals, and transparent privacy disclosure. |
| **Potential Impact (25%)** | Tackles ML reproducibility head-on with zero-install browser falsification; demonstrates true cross-site Open Agentic Web federation (`Paper2Bench` ↔ `ReproRegistry`) with open `callerOrigins: ["*"]` read-only bridges; ships **`agentic-site-auditor.mjs`**, a zero-dependency open-source CLI tool that audits any Open Agentic Website (local dir or live HTTPS URL) across 12 Spec 0.3 checks with 0–100 scoring and JSON/Markdown output. |
| **Creativity & Innovation (25%)** | First browser-native **Agentic Scientific Falsification Workbench** combining real-time client-side numerical ablation, adversarial `logic_critic_specialist` review, cryptographic SHA-256 irreversible audit certificates, and an independent peer fragility registry. |

---

## 4. Judge 60-Second Live Walkthrough (No API Key Required to Test Core Workbench)

1. Open `https://zhouhongbao-cpu.github.io/paper2bench-agentic-web/`.
2. Click any node in the center **Flash-MoE Architecture SVG** to see bidirectional laser traceability highlight the corresponding equation in the left panel; try a local vector search (e.g., `collapse` or `auxiliary`).
3. Click **`▶ Run Minimal Repro`** → observe real browser computation produce **`ALL PASS (5/5)`** and 8 balanced green expert bars on the HiDPI Canvas.
4. Click **`💥 Ablate Aux Loss (0.0)`** → observe instant scientific falsification: **`FAIL (3/5 Breached)`** and Expert E3 spiking scarlet above the capacity ceiling.
5. Switch to **`⚡ GQA+RoPE`** or **`⚡ LoRA Rank`** and re-run; click **`🔏 Sign Audit Certificate`** to inspect the irreversible confirmation modal and SHA-256 ledger entry.
6. Click **`🤖 Open Agentic Chat`** to inspect the official `#agent-app` runtime, BYOK `⚙ AI model settings` (Mozilla Otari router ready), and click **`🔗 Peer: ReproRegistry`** to explore the companion peer Open Agentic Website.
7. Optional CLI check: clone the repo and run `node tools/agentic-site-auditor/auditor.mjs --dir .` to see a live **100/100** Spec 0.3 compliance audit.

---

## 5. Feedback for Mozilla Otari & the Open Agentic Web Spec Team

We loved building on Open Agentic Web MVP Spec 0.3 and the Mozilla Otari BYOK router. Here is concise, hands-on engineering feedback from implementing a dual-site scientific workbench:

1. **What worked exceptionally well**:
   - **Static-first deployment + BYOK (`https://api.otari.ai/api/v1`)** made it effortless to ship two fully functional agentic sites on GitHub Pages with clear, honest visitor privacy guarantees.
   - **Explicit `read` / `write` / `irreversible` action tiers** combined with `reviewDetails` / `expectedVersion` checks gave us a crystal-clear, testable safety contract for irreversible certificate signing.
   - **`build_network.mjs --check`** caught schema and budget issues early and made static bundle hygiene deterministic.
2. **Concrete opportunities for future spec iterations**:
   - **Built-in Deployment & CORS/Bridge Preflight Auditing**: Static hosts vary widely in CORS and `X-Frame-Options` defaults, which silently breaks cross-site `bridge/action-bridge.html` calls. This exact pain point inspired us to build and open-source **`agentic-site-auditor.mjs`**—incorporating a live URL CORS/CSP/budget linter into the official CLI would save every site author hours.
   - **First-Class Dark-Mode Design Tokens for `#agent-app`**: Providing an official dark-surface token preset alongside `templates/assistant.css` would help developer/scientific tools maintain WCAG contrast on CRUSE widgets, dialogs, and Consent Cards without hand-tuning overrides.
   - **Capability Discovery Metadata for Open Bridges**: Allowing `bridge/agent-manifest.json` to optionally declare domain tags and example read-only queries would make cross-site agent discovery across third-party peers even smoother.
