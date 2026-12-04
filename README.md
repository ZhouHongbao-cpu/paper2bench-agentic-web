# Paper2Bench — Open Agentic Scientific Reproducibility Workbench

[![Open Agentic Web](https://img.shields.io/badge/Open%20Agentic%20Web-MVP%20Spec%200.3-3b82f6)](https://github.com/cognizant-ai-labs/agentic-web)
[![Compliance Score](https://img.shields.io/badge/Spec%200.3%20Audit-100%2F100%20Grade%20A%2B-10b981)](tools/agentic-site-auditor/README.md)
[![Node Tests](https://img.shields.io/badge/Node.js%20Tests-30%2F30%20PASS-22c55e)](#verification--test-results)
[![Playwright E2E](https://img.shields.io/badge/Playwright%20E2E-100%25%20PASS%20(0%20Errors)-22c55e)](#verification--test-results)
[![Zero Build](https://img.shields.io/badge/Static%20Bundle-Zero%20CDN%20%C2%B7%20Zero%20Backend-8b5cf6)](#repository-structure)
[![License](https://img.shields.io/badge/License-Apache--2.0-blue)](LICENSE)

> **Turn passive machine learning papers into falsifiable, browser-native scientific verification benchmarks — powered by a 2-Agent Neuro SAN network, cross-site Open Agentic Web peer federation (`ReproRegistry`), deterministic Float64 simulations, and cryptographic SHA-256 audit certificates.**

Built for the **Open Agentic Web Challenge**, Paper2Bench pairs a zero-backend static research workbench with an independent companion peer Open Agentic Website (**ReproRegistry**) and an open-source, zero-dependency compliance auditing CLI (**[`agentic-site-auditor`](tools/agentic-site-auditor/README.md)**) for the entire Open Agentic Web community.

---

## Live Public Demo URLs

| Site | Live Public URL | Network URL (for Peer Federation) | Spec 0.3 Audit |
| :--- | :--- | :--- | :---: |
| **Paper2Bench Workbench** (Primary) | https://zhouhongbao-cpu.github.io/paper2bench-agentic-web/ | `https://zhouhongbao-cpu.github.io/paper2bench-agentic-web/paper2bench` | **100/100 (A+)** |
| **ReproRegistry** (Companion Peer Site) | https://zhouhongbao-cpu.github.io/paper2bench-agentic-web/registry/ | `https://zhouhongbao-cpu.github.io/paper2bench-agentic-web/registry/repro_registry` | **100/100 (A+)** |

> **For Calling Agent Websites:** Other Open Agentic Websites can link to `https://zhouhongbao-cpu.github.io/paper2bench-agentic-web/paper2bench` and run it inside their own visitor's browser on that visitor's API key. Calling sites receive **no page-local write or irreversible site tools** — only the public read-only catalog and search actions explicitly shared via `bridge/bridge-actions.js` (`get_workbench_state`, `search_paper_sections`). For interactive hyperparameter mutations, benchmark runs, or SHA-256 certificate signing, calling assistants direct visitors to the Paper2Bench page. Because `paper2bench` calls its partner site `ReproRegistry`, a calling site's visitor will also see a consent card if `paper2bench` requests `ReproRegistry` during a federated call.

---

## Visual Tour (Real 1440×900 Chromium Captures)

<table>
  <tr>
    <td width="50%">
      <img src="docs/screenshots/01_workbench_overview.png" alt="Paper2Bench 3-Column Deep Space Workbench Overview" />
      <p align="center"><b>1. Deep Space Workbench Overview</b> — 3 canonical ML papers, Unicode formulas, local TF-IDF RAG, interactive SVG graph, 5-axis Red-Team Radar, and live Float64 simulation.</p>
    </td>
    <td width="50%">
      <img src="docs/screenshots/02_moe_repro_pass.png" alt="Flash-MoE Baseline ALL PASS 5/5 with HiDPI Dual Canvas Charts" />
      <p align="center"><b>2. Flash-MoE Baseline Verification (ALL PASS 5/5)</b> — Balanced 8-expert routing distribution, load CV 0.112, 0.0% dropped tokens, and bidirectional SVG-to-section laser tracing.</p>
    </td>
  </tr>
  <tr>
    <td width="50%">
      <img src="docs/screenshots/03_moe_ablation_fail.png" alt="Flash-MoE Ablation aux_loss_weight=0.0 FAIL 3/5 Breached Routing Collapse" />
      <p align="center"><b>3. One-Click Falsification Ablation (FAIL · 3/5 Breached)</b> — Ablating <code>aux_loss_weight = 0.0</code> triggers real routing collapse as Expert E3 spikes past the capacity threshold.</p>
    </td>
    <td width="50%">
      <img src="docs/screenshots/04_gqa_rope_repro.png" alt="GQA + RoPE Causal Attention Heatmap and KV-Cache Verification" />
      <p align="center"><b>4. Multi-Paper Numerical Engine (GQA + RoPE)</b> — Live 16×16 strict lower-triangular causal attention heatmap, RoPE orthogonality error (~1e-16), and 128K KV-Cache compression curve.</p>
    </td>
  </tr>
  <tr>
    <td width="50%">
      <img src="docs/screenshots/05_agentic_runtime_byok.png" alt="Embedded Official Open Agentic Web Runtime and BYOK Settings" />
      <p align="center"><b>5. Official Open Agentic Web Runtime &amp; BYOK Panel</b> — Unmodified browser runtime with Otari/OpenRouter/OpenAI/Anthropic/Google BYOK, CRUSE cards, and transparent privacy notice.</p>
    </td>
    <td width="50%">
      <img src="docs/screenshots/06_peer_registry_site.png" alt="Independent Companion Peer Site ReproRegistry" />
      <p align="center"><b>6. Companion Peer Site — ReproRegistry</b> — Standalone Open Agentic Website publishing historical reproducibility rates, fragility traps, and cross-site read bridge actions.</p>
    </td>
  </tr>
</table>

---

## System Architecture

```mermaid
flowchart LR
    subgraph Browser["Visitor Browser (100% Static · Zero Backend · Zero Third-Party Scripts)"]
        subgraph WB["Paper2Bench Workbench (Primary Site)"]
            UI["Deep Space 3-Column UI<br/>(index.html · styles.css · script.js)"]
            SIM["Deterministic Float64 Sim Engine<br/>(sim_engine.js · papers_data.js)<br/>Flash-MoE · GQA+RoPE · LoRA · TF-IDF RAG · SHA-256"]
            ACT["7 Website Actions<br/>(site-actions.js · site.js · chat-follow.js)"]
            UI <--> SIM
            ACT <--> UI
        end

        subgraph NS["2-Agent Neuro SAN Runtime (Unmodified runtime/)"]
            FM["paper2bench_assistant<br/>(Front Agent · 4,437 chars)"]
            SP["logic_critic_specialist<br/>(Red-Team Critic · 2,115 chars)"]
            BYOK["BYOK LLM Router<br/>(Otari · OpenRouter · OpenAI · Anthropic · Gemini)"]
            FM -- "Plain Delegation (request)" --> SP
            FM <--> ACT
            FM <--> BYOK
            SP <--> BYOK
        end

        subgraph PEER["Companion Peer Site: ReproRegistry (/registry/)"]
            CONSENT["Consent Card Gate<br/>(<= 140-char preview · closed allowed_peers)"]
            BRIDGE["Hidden Frame Action Bridge<br/>(registry/bridge/action-bridge.html)"]
            REGNET["repro_registry_assistant<br/>(3,163 chars · Read Bridge: get_registry_baselines)"]
            FM -- "Peer Tool Call" --> CONSENT
            CONSENT -- "Visitor Allows" --> REGNET
            REGNET <--> BRIDGE
        end
    end

    subgraph ECO["Open-Source Ecosystem & Optional Local Power Tools"]
        AUD["agentic-site-auditor CLI<br/>(tools/agentic-site-auditor/auditor.mjs)<br/>12-Check MVP Spec 0.3 · Zero Deps · 100/100"]
        PY["Optional Local Python AST Sandbox<br/>(companion-python-sandbox/)<br/>FastAPI · NumPy · Matplotlib · PyMuPDF"]
    end

    AUD -. "Audits --dir or Live HTTPS URL" .-> WB
    AUD -. "Audits Peer Compliance" .-> PEER
    PY -. "Optional Local Deep Execution" .-> WB
```

---

## 2-Agent Neuro SAN Network & Safety Boundaries

### Agent Topology (`paper2bench.hocon` → `paper2bench.network.json`)

- **Protocol & Runtime**: Unmodified official Open Agentic Web browser runtime (`runtime/`), compiled via `build_network.mjs` with **0 errors, 0 warnings**.
- **Design Discipline**: Plain delegation (`request` parameter), **no AAOSA**, **no `demo_mode`**, CRUSE generative UI enabled (`cruse.version = 1`), default model `alibaba/qwen3.8-flash` via `https://api.otari.ai/api/v1`.
- **Measured Prompt & Tool Budget**:
  - `paper2bench_assistant` (Front Agent): **4,437** expanded instruction chars (`< 5,000` budget)
  - `logic_critic_specialist` (Red-Team Methodology Reviewer): **2,115** expanded instruction chars (`< 5,000` budget)
  - Total per-call payload sent by Front Agent: **6,486 prompt chars + 6,744 tool chars = 13,230 chars** (well under the `16,000`-char `CALL_BUDGET`)

### 7 Registered `website_*` Actions & Effect Classification (`site-actions.js`)

| Tool Name | Effect | Scope / Bridge | Visitor Confirmation & Safety Guardrails |
| :--- | :---: | :---: | :--- |
| `website_get_workbench_state` | `read` | Local + Public Bridge (`*`) | Pure read-only snapshot of catalog, formulas, hyperparams, `version`, `latestRun`, certificates, and page facts. |
| `website_search_paper_sections` | `read` | Local + Public Bridge (`*`) | Pure read-only browser N-gram TF-IDF cosine retrieval across paper sections and Unicode formulas. |
| `website_select_paper` | `write` | `local-only` | Runs immediately **only when the visitor asks**; switches active paper, resets defaults, bumps `version`. |
| `website_highlight_section` | `write` | `local-only` | Runs immediately **only when the visitor asks**; highlights section card and linked SVG nodes without stealing focus. |
| `website_set_hyperparameters` | `write` | `local-only` | Runs immediately **only when the visitor asks**; validates all ranges before mutating state; rejects invalid bounds atomically. |
| `website_run_benchmark` | `write` | `local-only` | Runs immediately **only when the visitor asks**; executes real deterministic Float64 simulation, updates HiDPI Canvas and 5 assertions. |
| `website_publish_audit_certificate` | `irreversible` | `local-only` | **Mandatory human confirmation dialog** (`site.js` `DIALOGS`). Pre-validates via `App.page.checkAuditCertificate` — missing run, blank reviewer, or stale `expectedVersion` is refused **before** any dialog opens. Approving mints an immutable SHA-256 certificate identical to the inline page form. |

### Companion Peer Site Actions (`registry/site-actions.js`)

| Tool Name | Effect | Scope / Bridge | Purpose |
| :--- | :---: | :---: | :--- |
| `website_get_registry_baselines` | `read` | Local + Public Bridge (`*`) | Returns historical ML reproducibility rates, verified safe defaults, and 6 blacklisted fragility traps. |
| `website_filter_registry` | `write` | `local-only` | Filters visible registry tables by architecture, severity, or keyword (only when the visitor asks). |
| `website_submit_fragility_report` | `irreversible` | `local-only` | Logs an immutable SHA-256 fragility incident report after visitor confirmation & `expectedVersion` check. |

---

## Linked Site (`ReproRegistry`)

Paper2Bench federates with its companion Open Agentic Website **ReproRegistry** to cross-check live experimental findings against historical reproducibility rates and known fragility traps:

- **Partner Network URL**: `https://zhouhongbao-cpu.github.io/paper2bench-agentic-web/registry/repro_registry`
- **Closed Peer Policy**: `agent-manifest.json` enforces `"peer_policy": { "mode": "closed" }` with `"allowed_peers": ["https://zhouhongbao-cpu.github.io"]` and declares `"ReproRegistry"` in `link_labels`.
- **Consent Card**: Before any network contact, the browser shows a consent card displaying the partner label (`ReproRegistry`), the partner's host, and the **first 140 characters** of the request. Selecting **Always allow** skips the consent card for every partner on that host until the page is reloaded.
- **Request Privacy Rules**: The assistant is instructed to send only a concise research query (< 140 characters, e.g., target architecture and parameters) and **never include personal names, emails, phone numbers, or booking codes**. Because the browser runtime does not filter outgoing request text automatically, always inspect the request preview on the consent card before clicking Allow.
- **In-Browser Execution & Token Cost**: After approval, `ReproRegistry`'s network runs **in your own browser on your chosen LLM router and API key** (your key is never sent to `ReproRegistry`). It receives **only** the read-only action its own bridge explicitly shares (`get_registry_baselines` in `registry/bridge/bridge-actions.js`) and no page-local tools from Paper2Bench. Note that the consent card's token estimate counts only the request text; a complete federated partner turn typically uses more tokens (~2,500 tokens).

### Serving Both Linked Sites Locally (Cross-Origin Cookie Isolation)

On `127.0.0.1` and `localhost`, the browser runtime persists saved BYOK settings in a 180-day host cookie (`runtime/byok.js`), which is shared across ports on the same hostname. **Always serve two linked sites on different hostnames** (`127.0.0.1` vs `localhost`) so one site never receives the other site's key cookie:

```bash
# Terminal 1 — Serve Primary Site (Paper2Bench) as 127.0.0.1:8080
node <AGENTIC_WEB_SKILL_DIR>/scripts/serve_site.mjs . --port 8080 --open-as 127.0.0.1

# Terminal 2 — Serve Companion Peer Site (ReproRegistry) as localhost:8081
node <AGENTIC_WEB_SKILL_DIR>/scripts/serve_site.mjs ./registry --port 8081 --open-as localhost
```

> Both servers bind strictly to `127.0.0.1` (loopback only); `--open-as` changes only the printed hostname. When testing local peer linking, update the partner URL in `paper2bench.hocon` to `http://localhost:8081/repro_registry` and add `"http://localhost:8081"` to `allowed_peers`, rebuild with `build_network.mjs`, and restore the production `https://` URL before deploying.

---

## BYOK Privacy Disclosure & Safe Key Cleanup

- **Where Your Data Goes**: **Your messages and page data go to your chosen LLM provider** configured in **⚙ AI model settings** (Otari, OpenRouter, OpenAI, Anthropic, Google AI Studio, or any CORS-enabled OpenAI-compatible router). Paper2Bench runs all numerical simulations, vector search, and SHA-256 hashing locally in your browser without a backend server, and transmits chat prompts and tool results only to the LLM provider you select.
- **No Hardcoded Secrets & Zero Third-Party Scripts**: Static bundles contain zero API keys (verified by `OAW-11`) and load zero external CDN scripts (verified by `OAW-12`).
- **Trying Your Own API Key Safely**:
  1. For local testing, use a key with a low spending cap (or OAuth PKCE via **Connect with Otari** / **Connect with OpenRouter**).
  2. When finished testing, open **⚙ AI model settings → Advanced settings (optional) → Delete setup**, and then **close the browser tab**.

---

## Open-Source Community Tool: `agentic-site-auditor` CLI

To give back to the entire **Open Agentic Web** developer ecosystem, we built and open-sourced **[`tools/agentic-site-auditor/auditor.mjs`](tools/agentic-site-auditor/README.md)** under Apache-2.0:

- **Zero External Dependencies**: Runs out-of-the-box on **Node.js 22+** with zero `npm install`.
- **Dual Mode**: Audits any local static directory (`--dir <path>`) or live public HTTPS/HTTP site (`https://...` root or network URL).
- **12 Automated MVP Spec 0.3 Checks (0–100 Score)**:
  1. `OAW-01` Manifest Presence & Core Schema (`static`, BYOK router, actions, `peer_policy`)
  2. `OAW-02` Network JSON Integrity, Grounding Hygiene (zero `demo_mode`, zero `<...>`/`TODO`, reachability)
  3. `OAW-03` Grounding & Partner Protocol Rules (`website_*` alignment, `link_labels`, `{partner_rules}`)
  4. `OAW-04` Discovery Artifacts (`links.json`, `agent-mcp.json`, `.well-known/<proto>*.json`)
  5. `OAW-05` Browser Runtime Completeness (all 10 core `runtime/` modules)
  6. `OAW-06` Cross-Site Action Bridge Readiness (`bridge/` + wildcard `callerOrigins: ["*"]` write guard)
  7. `OAW-07` Public CORS (`Access-Control-Allow-Origin: *`), Open Bridge Framing & `sandbox-worker.js` CSP
  8. `OAW-08` Agent Instruction Length Budget (`< 5,000` chars)
  9. `OAW-09` Total Per-Call `CALL_BUDGET` (`< 16,000` chars)
  10. `OAW-10` Closed `peer_policy` & `allowed_peers` Coverage
  11. `OAW-11` Zero Hardcoded Secret / API Key Leak Guard (9 high-confidence credential patterns)
  12. `OAW-12` HTML Mount (`#agent-app` + 4 slots), Zero Third-Party Scripts & BYOK Privacy Notice
- **CI/CD Ready**: Supports colorized terminal table, `--json`, `--markdown`, `--out <file>`, and `--strict`.

```bash
# Audit primary site locally (100/100 Grade A+)
node tools/agentic-site-auditor/auditor.mjs --dir .

# Audit companion peer site locally (100/100 Grade A+)
node tools/agentic-site-auditor/auditor.mjs --dir registry

# Audit live deployed public URL with real cross-site CORS & framing checks
node tools/agentic-site-auditor/auditor.mjs https://zhouhongbao-cpu.github.io/paper2bench-agentic-web/

# Run auditor self-test suite (8/8 PASS)
node --test tools/agentic-site-auditor/auditor.test.mjs
```

See **[tools/agentic-site-auditor/README.md](tools/agentic-site-auditor/README.md)** for full CLI flags, programmatic API, and GitHub Actions workflow examples.

---

## Optional Local Companion: Python AST Research Sandbox

While the primary Paper2Bench website runs **100% statically in any browser**, researchers who also want native PDF extraction (`pymupdf`/`pypdf`/`pdfplumber`) and custom NumPy/Matplotlib script execution inside a local AST-whitelisted Python sandbox can run the self-contained companion package in [`companion-python-sandbox/`](companion-python-sandbox/README.md) without affecting static hosting:

```bash
cd companion-python-sandbox
pip install -r requirements.txt
python one_click_launch.py --no-browser
```

---

## Verification & Test Results

All official Open Agentic Web checks, Node.js runtime integration tests, community compliance audits, and real headless Chromium Playwright E2E checks pass with **zero errors and zero warnings**:

| Suite | Command | Verified Result |
| :--- | :--- | :--- |
| **Official Network Build Check (Primary)** | `node <SKILL_DIR>/scripts/build_network.mjs paper2bench.hocon --manifest agent-manifest.json --check` | ✅ **0 Error, 0 Warning** (`paper2bench_assistant`: 4,437 chars; `logic_critic_specialist`: 2,115 chars) |
| **Official Network Build Check (Peer)** | `node <SKILL_DIR>/scripts/build_network.mjs registry/repro_registry.hocon --manifest registry/agent-manifest.json --check` | ✅ **0 Error, 0 Warning** (`repro_registry_assistant`: 3,163 chars) |
| **Official Cross-Site Partner Check** | `node <SKILL_DIR>/scripts/check_partner.mjs <url>` (both sites) | ✅ **EXIT 0 · 0 Error, 0 Warning** (CORS `*`, open bridge framing, valid manifests) |
| **Primary Site Node.js Runtime Tests** | `node --test "tests/*.test.mjs"` | ✅ **11/11 PASS** (`CALL_BUDGET = 13,230 / 16,000 chars`) |
| **Peer Site Node.js Runtime Tests** | `node --test "registry/tests/*.test.mjs"` | ✅ **11/11 PASS** (`CALL_BUDGET = 8,807 / 16,000 chars`) |
| **Community Auditor Self-Test Suite** | `node --test "tools/agentic-site-auditor/auditor.test.mjs"` | ✅ **8/8 PASS** (dir audit, live HTTP CORS audit, secret/violation traps, CLI flags) |
| **Community Auditor — Primary Site** | `node tools/agentic-site-auditor/auditor.mjs --dir .` | ✅ **100/100 (Grade A+ · 12 PASS / 0 WARN / 0 FAIL)** |
| **Community Auditor — Peer Site** | `node tools/agentic-site-auditor/auditor.mjs --dir registry` | ✅ **100/100 (Grade A+ · 12 PASS / 0 WARN / 0 FAIL)** |
| **Playwright Real Chromium E2E** | `python tests/e2e_playwright.py` (via official `serve_site.mjs`) | ✅ **100% PASS** (0 Console Errors, 0 Page Errors, 0 4xx/5xx, 0 CJK, 0 Overflow, 6/6 screenshots verified) |

### Running Local Verification From Repository Root

```bash
# 1. Run all 30 Node.js unit & runtime integration tests
node --test "tests/*.test.mjs"
node --test "registry/tests/*.test.mjs"
node --test "tools/agentic-site-auditor/auditor.test.mjs"

# 2. Run zero-dependency MVP Spec 0.3 compliance audits
node tools/agentic-site-auditor/auditor.mjs --dir . --strict
node tools/agentic-site-auditor/auditor.mjs --dir registry --strict

# 3. Serve locally with official CORS & sandbox-worker CSP headers
node <AGENTIC_WEB_SKILL_DIR>/scripts/serve_site.mjs . --port 8080

# 4. Run full headless Chromium Playwright E2E suite (optional, requires playwright)
python tests/e2e_playwright.py
```

---

## Repository Structure

```text
paper2bench-agentic-web/
├── index.html                        # Primary Paper2Bench 3-column workbench + #assistant mount
├── styles.css                        # Deep Space Lab dark theme + official assistant/CRUSE styles
├── papers_data.js                    # 3 canonical ML papers (Flash-MoE, GQA+RoPE, LoRA) & Unicode formulas
├── sim_engine.js                     # Browser-native Float64 numerical simulator, TF-IDF RAG, pure-JS SHA-256
├── script.js                         # Workbench controller exporting App.page (Node DOM stand-in safe)
├── site.js                           # Boots official runtime + irreversible certificate review dialog
├── chat-follow.js                    # Smooth chat scroll & focus helper
├── site-actions.js                   # Registers 7 website_* actions (read / write / irreversible)
├── paper2bench.hocon                 # Source of truth for 2-agent Neuro SAN network
├── paper2bench.network.json          # Compiled network JSON (generated by build_network.mjs)
├── agent-manifest.json               # Static deployment manifest, BYOK router, closed peer_policy
├── links.json                        # Link bindings registry
├── agent-mcp.json                    # Generated discovery metadata (nsdeploy-agent-mcp/v1)
├── _headers                          # Static host CORS (*) & sandbox-worker.js CSP rules (root + /registry/)
├── .well-known/
│   ├── nsdeploy.json                 # Generated linking discovery file
│   └── nsdeploy-agent.json           # Generated agent-mcp discovery file
├── bridge/
│   ├── action-bridge.html            # Generated cross-site hidden-frame bridge page
│   ├── agent-manifest.json           # Generated bridge manifest
│   └── bridge-actions.js             # Public read-only actions shared with callerOrigins: ["*"]
├── runtime/                          # Unmodified official Open Agentic Web browser runtime
├── registry/                         # Independent companion peer site: ReproRegistry
│   ├── index.html, styles.css, script.js
│   ├── site.js, chat-follow.js, site-actions.js
│   ├── repro_registry.hocon, repro_registry.network.json
│   ├── agent-manifest.json, links.json, agent-mcp.json
│   ├── .well-known/, bridge/, runtime/, tests/
├── tools/
│   └── agentic-site-auditor/         # Open-source zero-dependency MVP Spec 0.3 Compliance CLI
│       ├── auditor.mjs
│       ├── auditor.test.mjs
│       └── README.md
├── companion-python-sandbox/         # Optional self-contained local Python AST sandbox & PDF parser
│   ├── backend/, one_click_launch.py, requirements.txt, .env.example, README.md
├── tests/
│   ├── agentified.test.mjs           # 11 official-style Node.js runtime & scripted-model tests
│   └── e2e_playwright.py             # Real Chromium dual-site E2E & screenshot verification suite
├── docs/screenshots/                 # 6 verified 1440×900 real browser captures (01~06)
├── submission/                       # Devpost submission copy & demo recording scripts
├── LICENSE                           # Apache License 2.0 (Hongbao Zhou, 2026)
└── .gitignore
```

---

## License

Licensed under the **Apache License, Version 2.0** — see [LICENSE](LICENSE).
Copyright © 2026 **Hongbao Zhou**.
