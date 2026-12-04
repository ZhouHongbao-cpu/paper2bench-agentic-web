# `agentic-site-auditor` — Open Agentic Web MVP Spec 0.3 Compliance CLI

[![Node.js](https://img.shields.io/badge/Node.js-22%2B-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![Dependencies](https://img.shields.io/badge/dependencies-0-brightgreen)](#)
[![Spec](https://img.shields.io/badge/Open%20Agentic%20Web-MVP%20Spec%200.3-58a6ff)](#)
[![License](https://img.shields.io/badge/License-Apache--2.0-blue)](../../LICENSE)

A **zero-dependency Node.js 22+ CLI and programmatic library** built for the **Open Agentic Web** developer community. Point it at any local static bundle (`--dir <path>`) or any live public website (`https://...`) to run **12 automated MVP Spec 0.3 compliance, security, budget, and cross-site federation checks**, returning a **0–100 score**, colorized terminal table, CI-friendly JSON, or GitHub Flavored Markdown report.

---

## Why We Built This for the Community

Publishing an Open Agentic Website requires coordinating multiple static artifacts (`agent-manifest.json`, `<network>.network.json`, `links.json`, `agent-mcp.json`, `.well-known/*`, `runtime/`, `bridge/`, and static CORS/CSP headers). A single missing CORS header, an overlooked `demo_mode` flag, a wildcard `callerOrigins: ["*"]` on a write bridge action, or an oversized prompt exceeding the 16,000-character `CALL_BUDGET` can silently break cross-site agent federation or inflate visitors' BYOK token costs.

`agentic-site-auditor` gives every publisher, hackathon team, and CI pipeline a single command to verify production readiness before shipping.

---

## Quick Start (Zero Install, Zero Dependencies)

Requires **Node.js 22+** (uses only built-in `node:fs/promises`, `node:path`, `node:url`, and native `fetch`).

```bash
# 1. Audit a local static bundle directory
node tools/agentic-site-auditor/auditor.mjs --dir .

# 2. Audit a live deployed Open Agentic Website (root URL or network URL)
node tools/agentic-site-auditor/auditor.mjs https://zhouhongbao-cpu.github.io/paper2bench-agentic-web/

# 3. Audit a live site while simulating a specific cross-site caller origin
node tools/agentic-site-auditor/auditor.mjs https://zhouhongbao-cpu.github.io/paper2bench-agentic-web/registry/ --origin https://caller.example

# 4. Export machine-readable JSON (ideal for GitHub Actions CI)
node tools/agentic-site-auditor/auditor.mjs --dir . --json --out audit-report.json

# 5. Export a GitHub Flavored Markdown table for PR comments or READMEs
node tools/agentic-site-auditor/auditor.mjs --dir . --markdown --out AUDIT_REPORT.md

# 6. Enforce zero warnings in strict CI mode
node tools/agentic-site-auditor/auditor.mjs --dir . --strict
```

---

## The 12 Automated MVP Spec 0.3 Checks (100 Points Total)

| ID | Check | Weight | What It Verifies |
| :--- | :--- | :---: | :--- |
| `OAW-01` | **Manifest Presence & Core Schema** | 10 | `agent-manifest.json` exists, valid JSON, `networks[0]` (`name`, `front_man`, `hocon`), `deployment.mode === "static"`, `llm_router.byok_router`, `actions` (`version: 1`, `bridge`), `peer_policy`, zero placeholders/TODOs. |
| `OAW-02` | **Network JSON Integrity & Grounding Hygiene** | 10 | `<network>.network.json` parses cleanly, no `demo_mode`, no fabricated-response prompt phrases, valid `llm_config.model_name` (not `"mock-1"`), no server-only `toolbox`/`class` tools, all sub-agents reachable from `front_man`, zero `<...>` or `TODO` leftovers. |
| `OAW-03` | **Grounding & Partner Protocol Rules** | 8 | Data-isolation grounding rule present, deprecated `{peer_rules}` absent, every referenced `website_*` tool declared in `manifest.actions.agentTools`, partner URLs valid HTTPS (except loopback) with `link_labels` & `{partner_rules}`. |
| `OAW-04` | **Discovery Artifacts** | 8 | `links.json`, `agent-mcp.json`, `.well-known/<protocol>.json`, and `.well-known/<protocol>-agent.json` exist, parse as valid JSON, and align with `linking.protocol` & `agent_mcp.protocol`. |
| `OAW-05` | **Browser Runtime Completeness** | 8 | All 10 core browser runtime modules (`runtime/index.js`, `sandbox-worker.js`, `engine.js`, `runner.js`, `actions.js`, `action-transport.js`, `cruse.js`, `byok.js`, `ui.js`, `trusted-types.js`) intact and served with JS MIME types in URL mode. |
| `OAW-06` | **Cross-Site Action Bridge Readiness** | 8 | `bridge/action-bridge.html` loads ES module script(s), `bridge/agent-manifest.json` matches network & `actions.version === 1`; statically inspects `bridge/bridge-actions.js` and **FAILS** if any `write`/`irreversible` bridge action uses wildcard `callerOrigins: ["*"]`. |
| `OAW-07` | **Public CORS & Bridge Framing Headers** | 8 | **URL mode**: sends cross-site `Origin` header and verifies `Access-Control-Allow-Origin: *` on all public JSON/discovery files, verifies no `X-Frame-Options` or restrictive `frame-ancestors` blocks `bridge/action-bridge.html`, and checks `sandbox-worker.js` CSP. **Dir mode**: parses `_headers` for matching CORS & CSP rules. |
| `OAW-08` | **Agent Instruction Length Budget** | 8 | Expands `commondefs.replacement_strings` and verifies every agent's instructions stay within the `< 5,000` character budget (configurable via `--max-instructions`). |
| `OAW-09` | **Per-Call `CALL_BUDGET` Health** | 8 | Measures total front-agent system prompt + CRUSE runtime context (exact via `runtime/cruse.js` when local) + serialized `website_*` / delegated / partner tool definitions against the `16,000` character budget (`--call-budget`). |
| `OAW-10` | **Peer Policy & Allowed Origins** | 8 | Enforces `peer_policy.mode === "closed"`, confirms `allowed_peers` covers every external partner network & MCP server origin, and flags non-origin entries or unused peers. |
| `OAW-11` | **Zero Hardcoded Secret / API Key Leak Guard** | 8 | Scans public site assets (`agent-manifest.json`, `<network>.network.json`, `.hocon`, `links.json`, `site.js`, `site-actions.js`, `bridge-actions.js`, `index.html`) against 9 high-confidence credential patterns (OpenAI, OpenRouter, Otari, Anthropic, Google AI Studio, AWS, GitHub PATs, private key blocks). |
| `OAW-12` | **HTML Mount, Privacy Disclosure & BYOK Safety** | 8 | Verifies `#agent-app` and all 4 official slots (`header`, `chat`, `agents`, `settings`), rejects misleading `"no data leaves the page"` claims, checks BYOK LLM provider disclosure, and flags third-party remote `<script>` tags. |

### Scoring & Exit Codes

| Status | Points Earned | Meaning |
| :---: | :---: | :--- |
| `PASS` | 100% of weight | Fully compliant |
| `WARN` | 50% of weight | Usable, with recommended hardening |
| `FAIL` | 0% of weight | Spec or security violation |

- **Exit `0`**: No `FAIL` checks (and no `WARN` checks when `--strict` is set).
- **Exit `1`**: One or more `FAIL` checks (or `WARN` under `--strict`).
- **Exit `2`**: CLI usage error or unreachable target.

---

## Programmatic API

Import `auditSite` directly in custom test suites or build pipelines:

```js
import { auditSite, formatMarkdownReport } from "./tools/agentic-site-auditor/auditor.mjs";

const report = await auditSite({
  mode: "dir",
  target: "./my-agentic-site",
});

console.log(`Score: ${report.score}/100 (${report.grade} — ${report.verdict})`);
if (report.counts.fail > 0) {
  console.error(formatMarkdownReport(report));
  process.exit(1);
}
```

---

## GitHub Actions CI Example

Drop this step into any Open Agentic Website repository to gate pull requests automatically:

```yaml
name: Open Agentic Web Compliance
on: [push, pull_request]

jobs:
  audit:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: "22"
      - name: Run MVP Spec 0.3 Compliance Audit
        run: node tools/agentic-site-auditor/auditor.mjs --dir . --strict
```

---

## Running the Self-Test Suite

`auditor.test.mjs` verifies local directory auditing, live ephemeral HTTP server URL auditing, CORS/framing header failures, `demo_mode`/placeholder detection, secret leak detection, `CALL_BUDGET` overflow, and CLI exit codes:

```bash
node --test tools/agentic-site-auditor/auditor.test.mjs
```

---

## License

Apache License 2.0 — see [LICENSE](../../LICENSE). Created by **Hongbao Zhou** for the **Open Agentic Web Challenge**.
