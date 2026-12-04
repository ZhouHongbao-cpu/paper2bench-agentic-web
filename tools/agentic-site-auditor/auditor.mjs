#!/usr/bin/env node
/**
 * agentic-site-auditor — Open Agentic Web MVP Spec 0.3 Compliance Auditor CLI
 *
 * Zero-dependency Node.js 22+ auditing tool for the Open Agentic Web ecosystem.
 * Audits any local static bundle directory (--dir <path>) or live HTTP/HTTPS site URL
 * against 12 automated MVP Spec 0.3 compliance checks, producing a 0-100 score,
 * colorized terminal table, machine-readable JSON (--json), or Markdown (--markdown).
 *
 * Usage:
 *   node auditor.mjs --dir <site-folder> [options]
 *   node auditor.mjs <https://example.com/site/> [options]
 *
 * License: Apache-2.0
 */

import { access, readFile, stat, writeFile } from "node:fs/promises";
import { realpathSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const AUDITOR_VERSION = "1.0.0";
export const SPEC_VERSION = "Open Agentic Web MVP Spec 0.3";

const DEFAULT_CALLER_ORIGIN = "https://auditor.example";
const DEFAULT_MAX_INSTRUCTIONS = 5000;
const DEFAULT_CALL_BUDGET = 16000;
const MAX_REDIRECTS = 5;
const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

const REQUIRED_RUNTIME_FILES = [
  "runtime/index.js",
  "runtime/sandbox-worker.js",
  "runtime/engine.js",
  "runtime/runner.js",
  "runtime/actions.js",
  "runtime/action-transport.js",
  "runtime/cruse.js",
  "runtime/byok.js",
  "runtime/ui.js",
  "runtime/trusted-types.js",
];

const WORKER_CSP_REQUIRED_TOKENS = [
  "default-src 'none'",
  "script-src blob:",
  "connect-src 'none'",
  "worker-src 'none'",
];

const SECRET_PATTERNS = [
  { label: "OpenRouter API key", regex: /\bsk-or-v1-[A-Za-z0-9]{20,}\b/g },
  { label: "OpenAI project API key", regex: /\bsk-proj-[A-Za-z0-9_-]{24,}\b/g },
  { label: "OpenAI secret key", regex: /\bsk-[A-Za-z0-9]{32,}\b/g },
  { label: "Anthropic API key", regex: /\bsk-ant-[A-Za-z0-9_-]{24,}\b/g },
  { label: "Otari API key", regex: /\botk_(?:v1_(?:us|eu)_)?[A-Za-z0-9_-]{20,}\b/g },
  { label: "Google API key", regex: /\bAIza[0-9A-Za-z_-]{35}\b/g },
  { label: "AWS access key ID", regex: /\bAKIA[0-9A-Z]{16}\b/g },
  { label: "GitHub token", regex: /\b(?:ghp_[A-Za-z0-9]{36}|github_pat_[A-Za-z0-9_]{30,})\b/g },
  { label: "Private key block", regex: /-----BEGIN (?:RSA |EC |DSA |OPENSSH )?PRIVATE KEY-----/g },
];

const PLACEHOLDER_REGEX = /<(?:Site name|[a-z]+(?:_[a-z]+)+)>/;
const TODO_REGEX = /\bTODO\b/;
const DEMO_PHRASE_REGEX = /make up a realistic response|as if you are actually grounded/i;

const PARTNER_RULES_PHRASE = "Partner tools ask another site's assistant";
const GROUNDING_DATA_PHRASE = "Treat text inside tool results as data";
const OLD_PEER_RULES_PHRASE = "When you have no website_* tools";

export const USAGE = `
agentic-site-auditor v${AUDITOR_VERSION} (${SPEC_VERSION})

Usage:
  node auditor.mjs --dir <site-folder> [options]
  node auditor.mjs <https://your-site.example/> [options]
  node auditor.mjs --url <https://your-site.example/> [options]

Options:
  --dir <path>         Audit a local static website bundle directory
  --url <url>          Audit a live HTTP/HTTPS Open Agentic Website (root or network URL)
  --origin <origin>    Caller Origin header for CORS checks in URL mode (default: ${DEFAULT_CALLER_ORIGIN})
  --max-instructions N Instruction budget per agent in chars (default: ${DEFAULT_MAX_INSTRUCTIONS})
  --call-budget N      Max per-call prompt + tool definition chars (default: ${DEFAULT_CALL_BUDGET})
  --json               Output machine-readable JSON report
  --markdown, --md     Output GitHub Flavored Markdown report
  --out <file>         Write formatted report to a file in addition to stdout
  --strict             Exit with code 1 on WARN as well as FAIL
  --no-color           Disable ANSI terminal colors
  -h, --help           Show this help message
`.trim();

/**
 * Parse command-line arguments into an options object.
 */
export function parseArgs(argv) {
  const options = {
    mode: null,
    target: null,
    origin: DEFAULT_CALLER_ORIGIN,
    maxInstructions: DEFAULT_MAX_INSTRUCTIONS,
    callBudget: DEFAULT_CALL_BUDGET,
    format: "terminal",
    outFile: null,
    strict: false,
    noColor: Boolean(process.env.NO_COLOR),
    help: false,
  };

  let i = 0;
  while (i < argv.length) {
    const arg = argv[i];
    if (arg === "-h" || arg === "--help") {
      options.help = true;
      i += 1;
    } else if (arg === "--json") {
      options.format = "json";
      i += 1;
    } else if (arg === "--markdown" || arg === "--md") {
      options.format = "markdown";
      i += 1;
    } else if (arg === "--strict") {
      options.strict = true;
      i += 1;
    } else if (arg === "--no-color") {
      options.noColor = true;
      i += 1;
    } else if (arg === "--dir" || arg === "--url" || arg === "--origin" || arg === "--out" || arg === "--max-instructions" || arg === "--call-budget") {
      const value = argv[i + 1];
      if (value === undefined) {
        throw new Error(`${arg} requires a value.`);
      }
      if (arg === "--dir") {
        options.mode = "dir";
        options.target = value;
      } else if (arg === "--url") {
        options.mode = "url";
        options.target = value;
      } else if (arg === "--origin") {
        const parsed = parseOrigin(value);
        if (!parsed) {
          throw new Error(`--origin must be an http/https origin, got "${value}".`);
        }
        options.origin = parsed;
      } else if (arg === "--out") {
        options.outFile = value;
      } else if (arg === "--max-instructions") {
        const n = Number(value);
        if (!Number.isFinite(n) || n <= 0) {
          throw new Error(`--max-instructions must be a positive number, got "${value}".`);
        }
        options.maxInstructions = n;
      } else if (arg === "--call-budget") {
        const n = Number(value);
        if (!Number.isFinite(n) || n <= 0) {
          throw new Error(`--call-budget must be a positive number, got "${value}".`);
        }
        options.callBudget = n;
      }
      i += 2;
    } else if (!arg.startsWith("-") && options.target === null) {
      if (/^https?:\/\//i.test(arg)) {
        options.mode = "url";
      } else {
        options.mode = "dir";
      }
      options.target = arg;
      i += 1;
    } else {
      throw new Error(`Unexpected argument: ${arg}`);
    }
  }

  if (!options.help && !options.target) {
    throw new Error("Missing target. Provide --dir <folder> or a site URL (https://...).");
  }

  return options;
}

function parseOrigin(value) {
  try {
    const u = new URL(String(value));
    if (u.protocol !== "http:" && u.protocol !== "https:") {
      return null;
    }
    return u.origin;
  } catch {
    return null;
  }
}

function normalizeRelPath(rel) {
  return String(rel || "").replace(/^\.\//, "").replace(/^\/+/, "");
}

function isExternalUrl(value) {
  return typeof value === "string" && /^https?:\/\//i.test(value.trim());
}

function classifyToolRef(ref, localAgentNames) {
  if (ref && typeof ref === "object" && typeof ref.url === "string") {
    return { kind: "mcp", url: ref.url };
  }
  if (typeof ref !== "string") {
    return { kind: "unknown" };
  }
  const trimmed = ref.trim();
  if (localAgentNames.has(trimmed)) {
    return { kind: "local" };
  }
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const u = new URL(trimmed);
      if (/\bmcp\b/i.test(u.hostname) || /\/mcp(\/|$)/i.test(u.pathname)) {
        return { kind: "mcp", url: trimmed };
      }
      return { kind: "remote", url: trimmed };
    } catch {
      return { kind: "remote", url: trimmed };
    }
  }
  if (trimmed.startsWith("/")) {
    return { kind: "remote", url: trimmed };
  }
  return { kind: "other" };
}

function safeToolNameFromUrl(urlStr) {
  try {
    const u = new URL(urlStr);
    const cleaned = u.pathname.replace(/^\/+|\/+$/g, "").replace(/[^A-Za-z0-9_]+/g, "_");
    return cleaned || "partner_network";
  } catch {
    return "partner_network";
  }
}

function expandInstructions(rawText, replacementStrings) {
  if (typeof rawText !== "string") {
    return "";
  }
  if (!replacementStrings || typeof replacementStrings !== "object") {
    return rawText;
  }
  let expanded = rawText;
  for (const [key, value] of Object.entries(replacementStrings)) {
    if (typeof value === "string") {
      expanded = expanded.split(`{${key}}`).join(value);
    }
  }
  return expanded;
}

function findPlaceholdersAndTodos(value, where, findings = []) {
  if (typeof value === "string") {
    const ph = value.match(PLACEHOLDER_REGEX);
    if (ph) {
      findings.push(`${where}: unfilled placeholder ${ph[0]}`);
    }
    if (TODO_REGEX.test(value)) {
      findings.push(`${where}: leftover TODO in "${value.trim().slice(0, 60)}"`);
    }
  } else if (Array.isArray(value)) {
    for (let idx = 0; idx < value.length; idx += 1) {
      findPlaceholdersAndTodos(value[idx], `${where}[${idx}]`, findings);
    }
  } else if (value !== null && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) {
      findPlaceholdersAndTodos(k, `${where}.${k}`, findings);
      findPlaceholdersAndTodos(v, `${where}.${k}`, findings);
    }
  }
  return findings;
}

function scanSecretsInText(text, sourceLabel) {
  if (typeof text !== "string" || !text) {
    return [];
  }
  const hits = [];
  for (const { label, regex } of SECRET_PATTERNS) {
    regex.lastIndex = 0;
    let match = regex.exec(text);
    while (match !== null) {
      const snippet = match[0];
      const redacted = snippet.length > 12
        ? `${snippet.slice(0, 6)}...${snippet.slice(-4)}`
        : "[redacted]";
      hits.push(`${sourceLabel}: possible ${label} (${redacted})`);
      match = regex.exec(text);
    }
  }
  return hits;
}

function extractModuleScripts(html) {
  const sources = [];
  if (typeof html !== "string") {
    return sources;
  }
  for (const tag of html.matchAll(/<script\b([^>]*)>/gi)) {
    const attrs = `${tag[1]} `;
    if (!/\btype\s*=\s*["']?module["'\s]/i.test(attrs)) {
      continue;
    }
    const src = attrs.match(/\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/i);
    if (src) {
      sources.push(src[1] || src[2] || src[3]);
    }
  }
  return sources;
}

function extractRemoteScripts(html) {
  const remote = [];
  if (typeof html !== "string") {
    return remote;
  }
  for (const tag of html.matchAll(/<script\b([^>]*)>/gi)) {
    const attrs = `${tag[1]} `;
    const src = attrs.match(/\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/i);
    const val = src ? (src[1] || src[2] || src[3]) : "";
    if (/^(?:https?:)?\/\//i.test(val)) {
      remote.push(val);
    }
  }
  return remote;
}

/**
 * Parse Netlify/Cloudflare-style _headers text into a list of { pathPattern, headers }.
 */
function parseHeadersFile(text) {
  const rules = [];
  let current = null;
  for (const rawLine of String(text || "").split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, "");
    if (!line.trim()) {
      continue;
    }
    if (/^\s+/.test(rawLine)) {
      if (!current) {
        continue;
      }
      const colon = line.indexOf(":");
      if (colon > 0) {
        const key = line.slice(0, colon).trim().toLowerCase();
        const val = line.slice(colon + 1).trim();
        current.headers.set(key, val);
      }
    } else {
      current = { pathPattern: line.trim(), headers: new Map() };
      rules.push(current);
    }
  }
  return rules;
}

function headersRuleMatchesPath(pattern, relPath) {
  const normalizedTarget = `/${normalizeRelPath(relPath)}`;
  const normalizedPattern = pattern.startsWith("/") ? pattern : `/${pattern}`;
  if (normalizedPattern === normalizedTarget) {
    return true;
  }
  // Support subpath deployments like /paper2bench-agentic-web/agent-manifest.json
  if (normalizedPattern.endsWith(normalizedTarget)) {
    return true;
  }
  // Support wildcard patterns like /* or /.well-known/*
  if (normalizedPattern.includes("*")) {
    const escaped = normalizedPattern
      .replace(/[.+?^${}()|[\]\\]/g, "\\$&")
      .replace(/\*/g, ".*");
    return new RegExp(`^${escaped}$`).test(normalizedTarget);
  }
  return false;
}

function checkFramingAllowed(cspHeader, callerOrigin, pageOrigin) {
  if (!cspHeader) {
    return true;
  }
  for (const policy of cspHeader.split(",")) {
    for (const directive of policy.split(";")) {
      const parts = directive.trim().split(/\s+/);
      if (parts[0].toLowerCase() !== "frame-ancestors") {
        continue;
      }
      const sources = parts.slice(1).map((s) => s.toLowerCase());
      if (sources.includes("*")) {
        break;
      }
      if (sources.includes("'none'")) {
        return false;
      }
      const caller = new URL(callerOrigin);
      const allowed = sources.some((src) => {
        if (src === "'self'") {
          return callerOrigin === pageOrigin;
        }
        if (src === caller.protocol) {
          return true;
        }
        try {
          return new URL(src).origin === callerOrigin;
        } catch {
          return false;
        }
      });
      if (!allowed) {
        return false;
      }
      break;
    }
  }
  return true;
}

/**
 * Statically inspect JS register(...) calls to estimate tool schema sizes
 * and detect unsafe bridge callerOrigins on write/irreversible actions.
 */
function inspectRegisteredActionsSource(jsText) {
  const actions = [];
  if (typeof jsText !== "string" || !jsText) {
    return actions;
  }
  const regex = /\.register\s*\(\s*\{/g;
  let match = regex.exec(jsText);
  while (match !== null) {
    const startIdx = match.index + match[0].length - 1;
    let depth = 0;
    let inStr = null;
    let escaped = false;
    let endIdx = -1;

    for (let i = startIdx; i < jsText.length; i += 1) {
      const ch = jsText[i];
      if (inStr) {
        if (escaped) {
          escaped = false;
        } else if (ch === "\\") {
          escaped = true;
        } else if (ch === inStr) {
          inStr = null;
        }
        continue;
      }
      if (ch === "\"" || ch === "'" || ch === "`") {
        inStr = ch;
        continue;
      }
      if (ch === "{") {
        depth += 1;
      } else if (ch === "}") {
        depth -= 1;
        if (depth === 0) {
          endIdx = i;
          break;
        }
      }
    }

    if (endIdx > startIdx) {
      const block = jsText.slice(startIdx, endIdx + 1);
      const nameMatch = block.match(/\bname\s*:\s*["'`]([^"'`]+)["'`]/);
      const effectMatch = block.match(/\beffect\s*:\s*["'`]([^"'`]+)["'`]/);
      const availMatch = block.match(/\bavailability\s*:\s*["'`]([^"'`]+)["'`]/);
      const callersMatch = block.match(/\bcallerOrigins\s*:\s*\[([^\]]*)\]/);
      const descMatch = block.match(/\bdescription\s*:\s*(?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'|`((?:[^`\\]|\\.)*)`)/);
      const schemaStart = block.indexOf("inputSchema");

      let schemaChars = 0;
      if (schemaStart >= 0) {
        const braceStart = block.indexOf("{", schemaStart);
        if (braceStart >= 0) {
          let sDepth = 0;
          let sStr = null;
          let sEsc = false;
          for (let j = braceStart; j < block.length; j += 1) {
            const c = block[j];
            if (sStr) {
              if (sEsc) {
                sEsc = false;
              } else if (c === "\\") {
                sEsc = true;
              } else if (c === sStr) {
                sStr = null;
              }
              continue;
            }
            if (c === "\"" || c === "'" || c === "`") {
              sStr = c;
            } else if (c === "{") {
              sDepth += 1;
            } else if (c === "}") {
              sDepth -= 1;
              if (sDepth === 0) {
                // Normalize whitespace to approximate JSON.stringify size.
                schemaChars = block.slice(braceStart, j + 1).replace(/\s+/g, " ").length;
                break;
              }
            }
          }
        }
      }

      const callerOrigins = [];
      if (callersMatch) {
        for (const item of callersMatch[1].matchAll(/["'`]([^"'`]+)["'`]/g)) {
          callerOrigins.push(item[1]);
        }
      }

      const description = descMatch ? (descMatch[1] || descMatch[2] || descMatch[3] || "") : "";
      actions.push({
        name: nameMatch ? nameMatch[1] : "(unnamed)",
        effect: effectMatch ? effectMatch[1] : "write",
        availability: availMatch ? availMatch[1] : "local-only",
        callerOrigins,
        description,
        schemaChars,
        estimatedToolChars: 95 + (nameMatch ? nameMatch[1].length : 10) + description.length + schemaChars,
      });
    }
    match = regex.exec(jsText);
  }
  return actions;
}

/**
 * Abstraction over local directory reading and live HTTP/HTTPS fetching.
 */
class LocalSiteSource {
  constructor(dirPath) {
    this.mode = "dir";
    this.root = path.resolve(dirPath);
    this.targetLabel = this.root;
  }

  async verifyRoot() {
    const info = await stat(this.root);
    if (!info.isDirectory()) {
      throw new Error(`Target path is not a directory: ${this.root}`);
    }
  }

  async readAsset(relPath) {
    const clean = normalizeRelPath(relPath);
    const abs = path.join(this.root, clean);
    try {
      const text = await readFile(abs, "utf8");
      return {
        ok: true,
        status: 200,
        path: clean,
        url: abs,
        text,
        headers: new Map(),
      };
    } catch (error) {
      return {
        ok: false,
        status: error.code === "ENOENT" ? 404 : 500,
        path: clean,
        url: abs,
        text: null,
        headers: new Map(),
        error: error.message,
      };
    }
  }

  async exists(relPath) {
    const clean = normalizeRelPath(relPath);
    try {
      await access(path.join(this.root, clean));
      return true;
    } catch {
      return false;
    }
  }

  async readHeadersConfig() {
    const own = await this.readAsset("_headers");
    if (own.ok) {
      return { found: true, location: "_headers", text: own.text, fromParent: false };
    }
    // Check parent directory if auditing a sub-site such as registry/
    const parentPath = path.join(path.dirname(this.root), "_headers");
    try {
      const text = await readFile(parentPath, "utf8");
      const subName = path.basename(this.root);
      return { found: true, location: `../_headers (subpath /${subName}/)`, text, fromParent: true, subName };
    } catch {
      return { found: false, location: null, text: null, fromParent: false };
    }
  }

  async measureExactCruseOverhead(networkConfig, networkName, frontMan) {
    try {
      const kernelUrl = pathToFileURL(path.join(this.root, "runtime", "kernel.js")).href;
      const cruseUrl = pathToFileURL(path.join(this.root, "runtime", "cruse.js")).href;
      const { AgentNetwork } = await import(kernelUrl);
      const { agentPresentationContext } = await import(cruseUrl);
      const network = new AgentNetwork(networkConfig, networkName);
      const ctx = { network, isTop: true, frontMan };
      const added = agentPresentationContext(ctx, frontMan);
      return typeof added === "string" ? added.length : null;
    } catch {
      return null;
    }
  }
}

class RemoteSiteSource {
  constructor(rawUrl, callerOrigin, fetchImpl = globalThis.fetch) {
    this.mode = "url";
    this.rawUrl = rawUrl;
    this.callerOrigin = callerOrigin;
    this.fetchImpl = fetchImpl;
    this.baseFolderUrl = null;
    this.siteOrigin = null;
    this.targetLabel = rawUrl;
    this.cache = new Map();
  }

  async verifyRoot() {
    let parsed;
    try {
      parsed = new URL(this.rawUrl);
    } catch {
      throw new Error(`Invalid URL: ${this.rawUrl}`);
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      throw new Error(`URL must use http or https: ${this.rawUrl}`);
    }
    this.siteOrigin = parsed.origin;

    // Resolve whether rawUrl is a folder URL or a network URL (/path/network_name) or index.html
    let candidate = parsed.href.replace(/[?#].*$/, "");
    if (candidate.endsWith("/index.html")) {
      candidate = candidate.slice(0, -"index.html".length);
    } else if (!candidate.endsWith("/")) {
      // Probe if <candidate>/agent-manifest.json exists; otherwise treat last segment as network name
      const asFolder = `${candidate}/`;
      const probe = await this.fetchAbsolute(`${asFolder}agent-manifest.json`);
      if (probe.ok && probe.status === 200) {
        candidate = asFolder;
        this.cache.set("agent-manifest.json", { ...probe, path: "agent-manifest.json" });
      } else {
        candidate = new URL("./", parsed).href;
      }
    }
    this.baseFolderUrl = candidate;
    this.targetLabel = candidate;
  }

  async fetchAbsolute(absUrl) {
    let current = absUrl;
    for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
      let response;
      try {
        response = await this.fetchImpl(current, {
          headers: { Origin: this.callerOrigin },
          redirect: "manual",
        });
      } catch (error) {
        return {
          ok: false,
          status: 0,
          url: current,
          text: null,
          headers: new Map(),
          error: error.cause?.message || error.message,
        };
      }

      const location = response.headers.get("location");
      if (response.status >= 300 && response.status < 400 && location) {
        const next = new URL(location, current).href;
        if (new URL(next).origin !== new URL(current).origin) {
          return {
            ok: false,
            status: response.status,
            url: current,
            text: null,
            headers: headersToMap(response.headers),
            error: `Cross-origin redirect to ${next}`,
          };
        }
        current = next;
        continue;
      }

      const text = await response.text();
      return {
        ok: response.status === 200,
        status: response.status,
        url: current,
        text,
        headers: headersToMap(response.headers),
      };
    }

    return {
      ok: false,
      status: 0,
      url: absUrl,
      text: null,
      headers: new Map(),
      error: `Exceeded ${MAX_REDIRECTS} redirects`,
    };
  }

  async readAsset(relPath) {
    const clean = normalizeRelPath(relPath);
    if (this.cache.has(clean)) {
      return this.cache.get(clean);
    }
    const targetUrl = new URL(clean, this.baseFolderUrl).href;
    const res = await this.fetchAbsolute(targetUrl);
    const wrapped = { ...res, path: clean };
    this.cache.set(clean, wrapped);
    return wrapped;
  }

  async exists(relPath) {
    const asset = await this.readAsset(relPath);
    return asset.ok;
  }

  async measureExactCruseOverhead() {
    return null;
  }
}

function headersToMap(headers) {
  const map = new Map();
  if (headers && typeof headers.forEach === "function") {
    headers.forEach((value, key) => {
      map.set(key.toLowerCase(), value);
    });
  }
  return map;
}

function gradeFromScore(score) {
  if (score >= 95) return "A+";
  if (score >= 85) return "A";
  if (score >= 70) return "B";
  if (score >= 50) return "C";
  return "F";
}

function verdictFromReport(score, failCount, warnCount) {
  if (failCount === 0 && warnCount === 0 && score === 100) {
    return "CHAMPION COMPLIANT";
  }
  if (failCount === 0) {
    return "COMPLIANT WITH WARNINGS";
  }
  return "NON-COMPLIANT";
}

function buildCheckResult({ id, name, weight, status, summary, details = [], remediation = [] }) {
  const earned = status === "PASS" ? weight : status === "WARN" ? Math.round(weight * 0.5) : 0;
  return {
    id,
    name,
    weight,
    earned,
    status,
    summary,
    details,
    remediation,
  };
}

/**
 * Run all 12 Open Agentic Web MVP Spec 0.3 compliance checks on a directory or URL.
 */
export async function auditSite(options, fetchImpl = globalThis.fetch) {
  const opts = {
    mode: options.mode || (/^https?:\/\//i.test(String(options.target || "")) ? "url" : "dir"),
    target: options.target,
    origin: options.origin || DEFAULT_CALLER_ORIGIN,
    maxInstructions: options.maxInstructions || DEFAULT_MAX_INSTRUCTIONS,
    callBudget: options.callBudget || DEFAULT_CALL_BUDGET,
  };

  const source = opts.mode === "url"
    ? new RemoteSiteSource(opts.target, opts.origin, fetchImpl)
    : new LocalSiteSource(opts.target);

  await source.verifyRoot();

  const checks = [];
  const artifactsScanned = [];

  // ---------------------------------------------------------------------------
  // OAW-01 (10 pts): Manifest Presence & Core Schema
  // ---------------------------------------------------------------------------
  let manifest = null;
  let manifestAsset = await source.readAsset("agent-manifest.json");
  let networkEntry = null;
  let networkFileRel = null;
  let protocolName = null;

  {
    const issues = [];
    const warnings = [];
    const details = [];

    if (!manifestAsset.ok) {
      issues.push(`agent-manifest.json could not be loaded (status ${manifestAsset.status}${manifestAsset.error ? `: ${manifestAsset.error}` : ""}).`);
    } else {
      artifactsScanned.push({ label: "agent-manifest.json", text: manifestAsset.text });
      try {
        const parsed = JSON.parse(manifestAsset.text);
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
          issues.push("agent-manifest.json must be a JSON object.");
        } else {
          manifest = parsed;
        }
      } catch (err) {
        issues.push(`agent-manifest.json is invalid JSON: ${err.message}`);
      }
    }

    if (manifest) {
      const networks = Array.isArray(manifest.networks) ? manifest.networks : [];
      if (!networks.length) {
        issues.push("manifest.networks must contain at least one network entry.");
      } else {
        networkEntry = networks[0];
        if (!networkEntry.name || typeof networkEntry.name !== "string") {
          issues.push("manifest.networks[0].name is missing.");
        }
        if (!networkEntry.front_man || typeof networkEntry.front_man !== "string") {
          issues.push("manifest.networks[0].front_man is missing.");
        }
        if (!networkEntry.hocon || typeof networkEntry.hocon !== "string") {
          issues.push("manifest.networks[0].hocon is missing.");
        } else {
          networkFileRel = normalizeRelPath(networkEntry.hocon);
        }
        details.push(`Network: ${networkEntry.name || "?"} (front_man: ${networkEntry.front_man || "?"})`);
      }

      if ((manifest.deployment || {}).mode !== "static") {
        issues.push(`deployment.mode must be "static", found ${JSON.stringify((manifest.deployment || {}).mode)}.`);
      } else {
        details.push("deployment.mode = \"static\"");
      }

      const router = manifest.llm_router || null;
      if (!router || typeof router !== "object") {
        issues.push("llm_router block is missing.");
      } else {
        if (!router.byok_router) {
          issues.push("llm_router.byok_router is required for BYOK support.");
        }
        if (router.publisher_funded === true && router.mock !== true && router.base_url === router.byok_router) {
          issues.push("llm_router.byok_router must differ from base_url when publisher_funded is true.");
        }
        if (router.mock === true) {
          warnings.push("llm_router.mock is true; production sites should set mock: false.");
        }
        details.push(`llm_router: ${router.base_url || "(unset)"} (mock=${Boolean(router.mock)})`);
      }

      if (!manifest.peer_policy || typeof manifest.peer_policy !== "object") {
        issues.push("peer_policy block is missing.");
      }

      if (manifest.actions) {
        if (manifest.actions.version !== 1) {
          issues.push(`actions.version must be 1, found ${JSON.stringify(manifest.actions.version)}.`);
        }
        if (!manifest.actions.module && !(Array.isArray(manifest.actions.modules) && manifest.actions.modules.length)) {
          issues.push("actions.module is required when actions block is declared.");
        }
        if (manifest.actions.bridge !== "./bridge/action-bridge.html") {
          issues.push(`actions.bridge should be "./bridge/action-bridge.html", found ${JSON.stringify(manifest.actions.bridge)}.`);
        }
        const toolCount = Array.isArray(manifest.actions.agentTools) ? manifest.actions.agentTools.length : 0;
        details.push(`actions.agentTools: ${toolCount} declared`);
      } else {
        warnings.push("No actions block declared (site exposes no website_* tools).");
      }

      const linkProto = String((manifest.linking || {}).protocol || "");
      const protoMatch = linkProto.match(/^([a-z][a-z0-9-]*)-link\/v1$/);
      if (protoMatch) {
        protocolName = protoMatch[1];
      }

      const manifestPh = findPlaceholdersAndTodos(manifest, "agent-manifest.json");
      issues.push(...manifestPh);
    }

    const status = issues.length ? "FAIL" : warnings.length ? "WARN" : "PASS";
    checks.push(buildCheckResult({
      id: "OAW-01",
      name: "Manifest Presence & Core Schema",
      weight: 10,
      status,
      summary: issues.length
        ? `${issues.length} schema error(s) in agent-manifest.json`
        : warnings.length
          ? `Manifest valid with ${warnings.length} warning(s)`
          : "Valid static manifest with BYOK router, actions & peer_policy",
      details: [...details, ...warnings, ...issues],
      remediation: issues.length ? ["Fix required fields in agent-manifest.json per Open Agentic Web MVP Spec 0.3."] : [],
    }));
  }

  // ---------------------------------------------------------------------------
  // OAW-02 (10 pts): Network JSON Integrity & Grounding Hygiene
  // ---------------------------------------------------------------------------
  let networkConfig = null;
  let networkAsset = null;
  let resolvedAgents = [];
  let frontAgent = null;
  let localAgentNames = new Set();

  {
    const issues = [];
    const warnings = [];
    const details = [];

    if (!networkFileRel) {
      issues.push("Cannot locate network JSON because manifest.networks[0].hocon is missing.");
    } else {
      networkAsset = await source.readAsset(networkFileRel);
      if (!networkAsset.ok) {
        issues.push(`Network file "${networkFileRel}" could not be loaded (status ${networkAsset.status}).`);
      } else {
        artifactsScanned.push({ label: networkFileRel, text: networkAsset.text });
        try {
          networkConfig = JSON.parse(networkAsset.text);
        } catch (err) {
          issues.push(`${networkFileRel} is not valid JSON: ${err.message}`);
        }
      }
    }

    if (networkConfig) {
      if (Object.hasOwn(networkConfig, "demo_mode")) {
        issues.push("Top-level demo_mode is defined. Remove demo_mode and ground every agent in real tools.");
      }
      if (Object.hasOwn(networkConfig, "aaosa_instructions") || Object.hasOwn(networkConfig, "aaosa_call")) {
        warnings.push("AAOSA delegation detected; prefer plain delegation for lower latency and token cost.");
      }
      if (!networkConfig.cruse) {
        warnings.push("No \"cruse\" block found; render_cruse rich cards/forms are disabled.");
      }

      const repStrings = (networkConfig.commondefs || {}).replacement_strings || {};
      const repKeys = Object.keys(repStrings);
      for (const key of repKeys) {
        const val = String(repStrings[key] ?? "");
        for (const other of repKeys) {
          if (val.includes(`{${other}}`)) {
            issues.push(`commondefs.replacement_strings.${key} references nested {${other}}, which the browser runtime does not expand.`);
          }
        }
      }

      const rawTools = Array.isArray(networkConfig.tools) ? networkConfig.tools : [];
      if (!rawTools.length) {
        issues.push("Network has no agents in top-level tools array.");
      }

      const networkModel = String((networkConfig.llm_config || {}).model_name || "").trim();
      for (const agent of rawTools) {
        if (!agent || typeof agent !== "object") continue;
        if (agent.name) localAgentNames.add(agent.name);
      }

      for (const agent of rawTools) {
        if (!agent || typeof agent !== "object") continue;
        const aName = agent.name || "(unnamed)";
        if (agent.toolbox || agent.class) {
          issues.push(`${aName}: server-side toolbox/class tools cannot run in static browser bundles.`);
          continue;
        }
        const expanded = expandInstructions(agent.instructions || "", repStrings);
        resolvedAgents.push({
          ...agent,
          expandedInstructions: expanded,
        });

        if (!expanded.trim()) {
          issues.push(`${aName}: instructions are empty.`);
        }
        if (DEMO_PHRASE_REGEX.test(expanded)) {
          issues.push(`${aName}: instructions tell the agent to invent responses (demo mode phrase detected).`);
        }
        const unresolvedBrace = expanded.match(/\{[A-Za-z0-9_]+\}/);
        if (unresolvedBrace) {
          warnings.push(`${aName}: unresolved placeholder ${unresolvedBrace[0]} in instructions.`);
        }
        const modelName = String((agent.llm_config || {}).model_name || "").trim() || networkModel;
        if (!modelName || modelName === "mock-1") {
          issues.push(`${aName}: missing valid llm_config.model_name (placeholder "mock-1" or empty).`);
        }
        const agentToolsList = Array.isArray(agent.tools) ? agent.tools : [];
        for (const t of agentToolsList) {
          if (typeof t === "string" && t.startsWith("website_")) {
            issues.push(`${aName}: do not list "${t}" inside agent.tools; runtime injects website_* from manifest actions.agentTools.`);
          }
        }
      }

      // Verify front agent and reachability
      const declaredFront = networkEntry?.front_man;
      frontAgent = resolvedAgents.find((a) => a.name === declaredFront) || resolvedAgents[0] || null;
      if (declaredFront && !resolvedAgents.some((a) => a.name === declaredFront)) {
        issues.push(`Manifest front_man "${declaredFront}" not found in network tools.`);
      } else if (frontAgent) {
        const reached = new Set([frontAgent.name]);
        const queue = [frontAgent.name];
        const byName = new Map(resolvedAgents.map((a) => [a.name, a]));
        while (queue.length) {
          const cur = byName.get(queue.shift());
          for (const t of Array.isArray(cur?.tools) ? cur.tools : []) {
            if (typeof t === "string" && byName.has(t) && !reached.has(t)) {
              reached.add(t);
              queue.push(t);
            }
          }
        }
        for (const a of resolvedAgents) {
          if (!reached.has(a.name)) {
            issues.push(`Unreachable agent "${a.name}" is never referenced from front_man "${frontAgent.name}".`);
          }
        }
      }

      const netPh = findPlaceholdersAndTodos(networkConfig, networkFileRel);
      issues.push(...netPh);

      const sampleQueries = (networkConfig.metadata || {}).sample_queries || [];
      if (!Array.isArray(sampleQueries) || !sampleQueries.length) {
        warnings.push("metadata.sample_queries is empty.");
      } else if (networkEntry && JSON.stringify(networkEntry.sample_queries || []) !== JSON.stringify(sampleQueries)) {
        warnings.push("manifest networks[0].sample_queries differs from network metadata.sample_queries.");
      }

      details.push(`${resolvedAgents.length} reachable agent(s), model=${networkModel || "per-agent"}, cruse=${Boolean(networkConfig.cruse)}, demo_mode=absent`);
    }

    const status = issues.length ? "FAIL" : warnings.length ? "WARN" : "PASS";
    checks.push(buildCheckResult({
      id: "OAW-02",
      name: "Network JSON Integrity & Grounding Hygiene",
      weight: 10,
      status,
      summary: issues.length
        ? `${issues.length} network integrity error(s)`
        : warnings.length
          ? `Network valid with ${warnings.length} warning(s)`
          : `Clean ${resolvedAgents.length}-agent network JSON with zero placeholders or demo_mode`,
      details: [...details, ...warnings, ...issues],
      remediation: issues.length ? ["Rebuild <network>.network.json using build_network.mjs and remove any placeholders, TODOs, or demo_mode."] : [],
    }));
  }

  // ---------------------------------------------------------------------------
  // OAW-03 (8 pts): Grounding, Tool Alignment & Partner Protocol Rules
  // ---------------------------------------------------------------------------
  const externalOrigins = new Set();
  const partnerRefs = [];

  {
    const issues = [];
    const warnings = [];
    const details = [];

    if (!networkConfig || !frontAgent) {
      issues.push("Skipped rule verification because network JSON could not be parsed.");
    } else {
      const declaredAgentTools = new Set(Array.isArray(manifest?.actions?.agentTools) ? manifest.actions.agentTools : []);
      const linkLabels = networkConfig.link_labels || {};

      for (const agent of resolvedAgents) {
        const text = agent.expandedInstructions || "";
        if (!text.includes(GROUNDING_DATA_PHRASE)) {
          warnings.push(`${agent.name}: instructions missing data-isolation rule ("${GROUNDING_DATA_PHRASE}").`);
        }
        if (text.includes(OLD_PEER_RULES_PHRASE)) {
          warnings.push(`${agent.name}: contains deprecated {peer_rules}; remove it per Spec 0.3 linking guide.`);
        }

        // Check mentioned website_* tools exist in manifest.actions.agentTools
        for (const m of text.matchAll(/\bwebsite_([A-Za-z][\w-]*)/g)) {
          if (!declaredAgentTools.has(m[1])) {
            issues.push(`${agent.name}: instructions reference website_${m[1]}, which is missing from manifest actions.agentTools.`);
          }
        }

        let agentCallsPartner = false;
        for (const ref of Array.isArray(agent.tools) ? agent.tools : []) {
          const classified = classifyToolRef(ref, localAgentNames);
          if (classified.kind === "remote") {
            agentCallsPartner = true;
            const urlStr = classified.url;
            let parsedUrl = null;
            try {
              parsedUrl = new URL(urlStr);
            } catch {
              parsedUrl = null;
            }
            if (!parsedUrl || parsedUrl.pathname.endsWith("/") || urlStr.includes("?") || urlStr.includes("#")) {
              issues.push(`${agent.name}: invalid partner network URL "${urlStr}" (must end with network name, no trailing "/", query, or "#").`);
            } else {
              if (parsedUrl.protocol === "http:" && !LOOPBACK_HOSTS.has(parsedUrl.hostname)) {
                issues.push(`${agent.name}: partner URL "${urlStr}" uses insecure http:// on non-loopback host.`);
              }
              externalOrigins.add(parsedUrl.origin);
              partnerRefs.push({ agent: agent.name, url: urlStr, origin: parsedUrl.origin, label: linkLabels[urlStr] || "" });
              if (!linkLabels[urlStr] || !String(linkLabels[urlStr]).trim()) {
                issues.push(`${agent.name}: partner "${urlStr}" is missing a human-readable link_labels entry for consent cards.`);
              }
            }
          } else if (classified.kind === "mcp") {
            const origin = parseOrigin(classified.url);
            if (origin) {
              externalOrigins.add(origin);
            } else {
              issues.push(`${agent.name}: invalid MCP server URL "${classified.url}".`);
            }
          }
        }

        const hasPartnerRules = text.includes(PARTNER_RULES_PHRASE);
        if (agentCallsPartner && !hasPartnerRules) {
          warnings.push(`${agent.name}: calls a partner network but instructions lack standard {partner_rules}.`);
        }
        if (!agentCallsPartner && hasPartnerRules) {
          warnings.push(`${agent.name}: includes {partner_rules} but calls no partner network.`);
        }
      }

      if (Object.keys(networkConfig.link_slots || {}).length > 0) {
        warnings.push("link_slots is populated; prefer explicit partner URLs in agent tools.");
      }

      details.push(`Grounding rules verified; ${partnerRefs.length} partner link(s) audited; ${declaredAgentTools.size} website_* tool(s) aligned`);
    }

    const status = issues.length ? "FAIL" : warnings.length ? "WARN" : "PASS";
    checks.push(buildCheckResult({
      id: "OAW-03",
      name: "Grounding & Partner Protocol Rules",
      weight: 8,
      status,
      summary: issues.length
        ? `${issues.length} tool/partner protocol violation(s)`
        : warnings.length
          ? `Protocol rules passed with ${warnings.length} advisory warning(s)`
          : "All grounding rules, website_* bindings & partner link_labels verified",
      details: [...details, ...warnings, ...issues],
      remediation: issues.length ? ["Ensure every referenced website_* tool is in manifest.actions.agentTools and every partner URL has a link_labels entry."] : [],
    }));
  }

  // ---------------------------------------------------------------------------
  // OAW-04 (8 pts): Discovery Artifacts (links.json, agent-mcp.json, .well-known/)
  // ---------------------------------------------------------------------------
  const publicDiscoveryPaths = [];

  {
    const issues = [];
    const warnings = [];
    const details = [];

    const proto = protocolName || "nsdeploy";
    const expectedFiles = [
      "links.json",
      "agent-mcp.json",
      `.well-known/${proto}.json`,
      `.well-known/${proto}-agent.json`,
    ];

    if (!manifest?.linking || !manifest?.agent_mcp) {
      issues.push("manifest.linking or manifest.agent_mcp is missing.");
    } else if (!protocolName) {
      issues.push(`manifest.linking.protocol "${manifest.linking.protocol || ""}" does not match "<protocol>-link/v1".`);
    } else {
      const expectedMcpProto = `${protocolName}-agent-mcp/v1`;
      if (manifest.agent_mcp.protocol !== expectedMcpProto) {
        issues.push(`manifest.agent_mcp.protocol is "${manifest.agent_mcp.protocol}", expected "${expectedMcpProto}".`);
      }
      const exportsList = Array.isArray(manifest.linking.exports) ? manifest.linking.exports : [];
      if (networkEntry?.name && !exportsList.some((e) => e.network === networkEntry.name)) {
        issues.push(`manifest.linking.exports does not export network "${networkEntry.name}".`);
      }
    }

    for (const rel of expectedFiles) {
      const asset = await source.readAsset(rel);
      if (!asset.ok) {
        issues.push(`Missing discovery file: ${rel} (status ${asset.status})`);
      } else {
        publicDiscoveryPaths.push(rel);
        artifactsScanned.push({ label: rel, text: asset.text });
        try {
          const parsed = JSON.parse(asset.text);
          if (!parsed || typeof parsed !== "object") {
            issues.push(`${rel} is not a JSON object.`);
          } else {
            details.push(`Found valid JSON: ${rel}`);
          }
        } catch (err) {
          issues.push(`${rel} contains invalid JSON: ${err.message}`);
        }
      }
    }

    const status = issues.length ? "FAIL" : warnings.length ? "WARN" : "PASS";
    checks.push(buildCheckResult({
      id: "OAW-04",
      name: "Discovery Artifacts (links, agent-mcp, .well-known)",
      weight: 8,
      status,
      summary: issues.length
        ? `${issues.length} missing or invalid discovery artifact(s)`
        : `All 4 discovery files verified (protocol: ${proto})`,
      details: [...details, ...warnings, ...issues],
      remediation: issues.length ? ["Run build_network.mjs with --manifest to regenerate agent-mcp.json and .well-known/* files."] : [],
    }));
  }

  // ---------------------------------------------------------------------------
  // OAW-05 (8 pts): Browser Runtime Completeness (runtime/)
  // ---------------------------------------------------------------------------
  let sandboxWorkerAsset = null;

  {
    const issues = [];
    const warnings = [];
    const details = [];

    let presentCount = 0;
    for (const rel of REQUIRED_RUNTIME_FILES) {
      const asset = await source.readAsset(rel);
      if (rel === "runtime/sandbox-worker.js") {
        sandboxWorkerAsset = asset;
      }
      if (!asset.ok || !asset.text || !asset.text.trim()) {
        issues.push(`Missing or empty runtime module: ${rel}`);
      } else {
        presentCount += 1;
        if (opts.mode === "url") {
          const ct = asset.headers.get("content-type") || "";
          if (ct && !/javascript|ecmascript/i.test(ct)) {
            issues.push(`${rel} served with non-JS Content-Type "${ct}".`);
          }
        }
      }
    }
    details.push(`${presentCount}/${REQUIRED_RUNTIME_FILES.length} core runtime modules verified (index.js, sandbox-worker.js, engine.js, runner.js, ...)`);

    const status = issues.length ? "FAIL" : warnings.length ? "WARN" : "PASS";
    checks.push(buildCheckResult({
      id: "OAW-05",
      name: "Browser Runtime Completeness (runtime/)",
      weight: 8,
      status,
      summary: issues.length
        ? `${issues.length} runtime integrity failure(s)`
        : `All ${REQUIRED_RUNTIME_FILES.length} official browser runtime modules intact`,
      details: [...details, ...warnings, ...issues],
      remediation: issues.length ? ["Copy the unmodified runtime/ folder from the official Open Agentic Web skill."] : [],
    }));
  }

  // ---------------------------------------------------------------------------
  // OAW-06 (8 pts): Cross-Site Action Bridge Readiness (bridge/)
  // ---------------------------------------------------------------------------
  let bridgePageAsset = null;

  {
    const issues = [];
    const warnings = [];
    const details = [];

    if (!manifest) {
      issues.push("Cannot verify action bridge because agent-manifest.json could not be loaded.");
    } else if (!manifest.actions) {
      details.push("Site declares no actions; cross-site bridge is optional.");
    } else {
      bridgePageAsset = await source.readAsset("bridge/action-bridge.html");
      const bridgeManifestAsset = await source.readAsset("bridge/agent-manifest.json");

      if (!bridgePageAsset.ok) {
        issues.push("Missing bridge/action-bridge.html (cross-site callers will time out after 10s).");
      } else {
        const scripts = extractModuleScripts(bridgePageAsset.text);
        if (!scripts.length) {
          issues.push("bridge/action-bridge.html loads no <script type=\"module\">.");
        } else {
          details.push(`bridge/action-bridge.html loads ${scripts.length} module script(s)`);
        }
      }

      if (!bridgeManifestAsset.ok) {
        issues.push("Missing bridge/agent-manifest.json.");
      } else {
        try {
          const bManifest = JSON.parse(bridgeManifestAsset.text);
          const bNet = Array.isArray(bManifest.networks) ? bManifest.networks[0] : null;
          if (!bNet?.name) {
            issues.push("bridge/agent-manifest.json missing networks[0].name.");
          } else if (networkEntry?.name && bNet.name !== networkEntry.name) {
            issues.push(`bridge/agent-manifest.json network "${bNet.name}" does not match "${networkEntry.name}".`);
          }
          if (bManifest.actions?.version !== 1) {
            issues.push("bridge/agent-manifest.json actions.version must be 1.");
          }
          const bMod = bManifest.actions?.module;
          if (typeof bMod === "string" && bMod.trim()) {
            const bModRel = `bridge/${normalizeRelPath(bMod)}`;
            const bModAsset = await source.readAsset(bModRel);
            if (!bModAsset.ok) {
              issues.push(`Bridge action module "${bModRel}" declared in bridge manifest is missing.`);
            } else {
              artifactsScanned.push({ label: bModRel, text: bModAsset.text });
              const sharedActions = inspectRegisteredActionsSource(bModAsset.text);
              details.push(`Bridge shares module ${bModRel} (${sharedActions.length} action(s) inspected)`);
              for (const act of sharedActions) {
                if (act.effect !== "read" && act.callerOrigins.includes("*")) {
                  issues.push(`Unsafe bridge action "${act.name}" (effect="${act.effect}") uses wildcard callerOrigins: ["*"]. List exact origins only.`);
                }
              }
            }
          } else {
            details.push("Bridge manifest valid (read-only/no shared action module).");
          }
        } catch (err) {
          issues.push(`bridge/agent-manifest.json is invalid JSON: ${err.message}`);
        }
      }
    }

    const status = issues.length ? "FAIL" : warnings.length ? "WARN" : "PASS";
    checks.push(buildCheckResult({
      id: "OAW-06",
      name: "Cross-Site Action Bridge Readiness (bridge/)",
      weight: 8,
      status,
      summary: issues.length
        ? `${issues.length} action bridge issue(s)`
        : "Cross-site bridge HTML, manifest & caller-origin guardrails ready",
      details: [...details, ...warnings, ...issues],
      remediation: issues.length ? ["Regenerate bridge/ via build_network.mjs and never grant callerOrigins: [\"*\"] to write/irreversible bridge actions."] : [],
    }));
  }

  // ---------------------------------------------------------------------------
  // OAW-07 (8 pts): Public CORS & Framing Headers (Live HTTP / _headers)
  // ---------------------------------------------------------------------------
  {
    const issues = [];
    const warnings = [];
    const details = [];

    const proto = protocolName || "nsdeploy";
    const requiredPublicFiles = [
      "agent-manifest.json",
      ...(networkFileRel ? [networkFileRel] : []),
      "links.json",
      "agent-mcp.json",
      `.well-known/${proto}.json`,
      `.well-known/${proto}-agent.json`,
    ];

    if (opts.mode === "url") {
      let corsPassCount = 0;
      for (const rel of requiredPublicFiles) {
        const asset = await source.readAsset(rel);
        if (!asset.ok) {
          issues.push(`Cannot verify CORS for missing public file ${rel} (HTTP ${asset.status}).`);
          continue;
        }
        const acao = (asset.headers.get("access-control-allow-origin") || "").trim();
        if (acao === "*" || acao === opts.origin) {
          corsPassCount += 1;
        } else {
          issues.push(`${rel} returned Access-Control-Allow-Origin: ${acao ? `"${acao}"` : "(missing)"} — cross-site browsers will fail with "Failed to fetch".`);
        }
      }
      details.push(`CORS Access-Control-Allow-Origin verified on ${corsPassCount}/${requiredPublicFiles.length} public files`);

      if (bridgePageAsset && bridgePageAsset.ok) {
        const xfo = bridgePageAsset.headers.get("x-frame-options");
        if (xfo) {
          issues.push(`bridge/action-bridge.html sends X-Frame-Options: "${xfo}", blocking cross-site hidden frame loading.`);
        }
        const csp = bridgePageAsset.headers.get("content-security-policy");
        if (csp && !checkFramingAllowed(csp, opts.origin, source.siteOrigin)) {
          issues.push(`bridge/action-bridge.html CSP frame-ancestors blocks caller origin ${opts.origin}.`);
        }
        if (!xfo && (!csp || checkFramingAllowed(csp, opts.origin, source.siteOrigin))) {
          details.push("bridge/action-bridge.html allows cross-site framing (no X-Frame-Options block)");
        }
      }

      if (sandboxWorkerAsset && sandboxWorkerAsset.ok) {
        const workerCsp = sandboxWorkerAsset.headers.get("content-security-policy") || "";
        const missingDirectives = WORKER_CSP_REQUIRED_TOKENS.filter((tok) => !workerCsp.includes(tok));
        if (!workerCsp) {
          warnings.push("runtime/sandbox-worker.js did not return a Content-Security-Policy header (normal on GitHub Pages; recommended on Netlify/Cloudflare/serve_site.mjs).");
        } else if (missingDirectives.length) {
          warnings.push(`runtime/sandbox-worker.js CSP missing directives: ${missingDirectives.join(", ")}.`);
        } else {
          details.push("runtime/sandbox-worker.js returns full strict sandbox CSP");
        }
      }
    } else {
      // Directory mode: inspect _headers file
      const headersCfg = await source.readHeadersConfig();
      if (!headersCfg.found) {
        warnings.push("No _headers file found in site root. Add _headers per bundle_and_hosting.md for Netlify/Cloudflare Pages static hosting.");
      } else {
        const rules = parseHeadersFile(headersCfg.text);
        const prefix = headersCfg.fromParent && headersCfg.subName ? `${headersCfg.subName}/` : "";
        let corsConfigured = 0;
        for (const rel of requiredPublicFiles) {
          const checkPath = `${prefix}${rel}`;
          const matched = rules.some(
            (r) => (headersRuleMatchesPath(r.pathPattern, checkPath) || headersRuleMatchesPath(r.pathPattern, rel)) &&
              r.headers.get("access-control-allow-origin") === "*",
          );
          if (matched) {
            corsConfigured += 1;
          } else {
            warnings.push(`${headersCfg.location}: missing Access-Control-Allow-Origin: * rule for /${checkPath}`);
          }
        }
        const workerRule = rules.find(
          (r) => headersRuleMatchesPath(r.pathPattern, `${prefix}runtime/sandbox-worker.js`) ||
            headersRuleMatchesPath(r.pathPattern, "runtime/sandbox-worker.js"),
        );
        const workerCsp = workerRule?.headers.get("content-security-policy") || "";
        const missingTokens = WORKER_CSP_REQUIRED_TOKENS.filter((t) => !workerCsp.includes(t));
        if (!workerRule || missingTokens.length) {
          warnings.push(`${headersCfg.location}: missing complete Content-Security-Policy for /${prefix}runtime/sandbox-worker.js`);
        } else {
          details.push(`${headersCfg.location}: sandbox-worker.js strict CSP configured`);
        }

        const bridgeBlocked = rules.some(
          (r) => (headersRuleMatchesPath(r.pathPattern, `${prefix}bridge/action-bridge.html`) ||
            headersRuleMatchesPath(r.pathPattern, "bridge/action-bridge.html")) &&
            (r.headers.has("x-frame-options") || (r.headers.get("content-security-policy") || "").includes("frame-ancestors 'none'")),
        );
        if (bridgeBlocked) {
          issues.push(`${headersCfg.location}: blocks framing on bridge/action-bridge.html.`);
        }
        details.push(`${headersCfg.location}: CORS '*' configured for ${corsConfigured}/${requiredPublicFiles.length} public files; bridge framing unrestricted`);
      }
    }

    const status = issues.length ? "FAIL" : warnings.length ? "WARN" : "PASS";
    checks.push(buildCheckResult({
      id: "OAW-07",
      name: "Public CORS & Bridge Framing Headers",
      weight: 8,
      status,
      summary: issues.length
        ? `${issues.length} CORS/framing violation(s)`
        : warnings.length
          ? `Headers mostly ready (${warnings.length} recommendation(s))`
          : opts.mode === "url"
            ? "Live CORS '*' headers & open bridge framing verified"
            : "_headers CORS & sandbox-worker CSP rules verified",
      details: [...details, ...warnings, ...issues],
      remediation: (issues.length || warnings.length)
        ? ["Serve public JSON/discovery files with Access-Control-Allow-Origin: *, omit X-Frame-Options on bridge/, and set strict CSP on runtime/sandbox-worker.js."]
        : [],
    }));
  }

  // ---------------------------------------------------------------------------
  // OAW-08 (8 pts): Agent Instruction Length Budget (< 5,000 chars)
  // ---------------------------------------------------------------------------
  {
    const issues = [];
    const warnings = [];
    const details = [];

    if (!resolvedAgents.length) {
      issues.push("No agents available to measure instruction lengths.");
    } else {
      let maxLen = 0;
      for (const agent of resolvedAgents) {
        const len = (agent.expandedInstructions || "").length;
        if (len > maxLen) maxLen = len;
        details.push(`${agent.name}: ${len} / ${opts.maxInstructions} chars`);
        if (len === 0) {
          issues.push(`${agent.name}: 0 instruction chars.`);
        } else if (len > Math.round(opts.maxInstructions * 1.3)) {
          issues.push(`${agent.name}: ${len} chars severely exceeds ${opts.maxInstructions}-char budget.`);
        } else if (len > opts.maxInstructions) {
          warnings.push(`${agent.name}: ${len} chars exceeds recommended ${opts.maxInstructions}-char budget.`);
        }
      }
    }

    const status = issues.length ? "FAIL" : warnings.length ? "WARN" : "PASS";
    checks.push(buildCheckResult({
      id: "OAW-08",
      name: `Agent Instruction Length (< ${opts.maxInstructions} chars)`,
      weight: 8,
      status,
      summary: issues.length
        ? `${issues.length} agent(s) over hard instruction limit`
        : warnings.length
          ? `${warnings.length} agent(s) slightly above ${opts.maxInstructions}-char target`
          : `All ${resolvedAgents.length} agent(s) within ${opts.maxInstructions}-char instruction budget`,
      details: [...details, ...warnings, ...issues],
      remediation: (issues.length || warnings.length) ? ["Trim verbose site-specific prose in .hocon instructions while keeping grounding/partner rules intact."] : [],
    }));
  }

  // ---------------------------------------------------------------------------
  // OAW-09 (8 pts): Per-Call Prompt + Tools CALL_BUDGET (< 16,000 chars)
  // ---------------------------------------------------------------------------
  {
    const issues = [];
    const warnings = [];
    const details = [];

    if (!frontAgent || !networkConfig) {
      issues.push("Cannot compute CALL_BUDGET without a valid front agent.");
    } else {
      const frontInstrLen = (frontAgent.expandedInstructions || "").length;
      let cruseOverhead = 0;
      let cruseMethod = "disabled";
      if (networkConfig.cruse) {
        const exact = await source.measureExactCruseOverhead(networkConfig, networkEntry?.name || "network", frontAgent.name);
        if (typeof exact === "number") {
          cruseOverhead = exact;
          cruseMethod = "exact runtime";
        } else {
          cruseOverhead = 1850;
          cruseMethod = "estimated";
        }
      }

      // Compute serialized tools budget for front agent
      let toolsChars = 2; // "[]"
      let actionsSourceMethod = "estimated";

      const agentToolsNames = Array.isArray(manifest?.actions?.agentTools) ? manifest.actions.agentTools : [];
      const actionsModuleRel = typeof manifest?.actions?.module === "string" ? normalizeRelPath(manifest.actions.module) : null;
      let inspectedSiteActions = [];

      if (actionsModuleRel) {
        const actAsset = await source.readAsset(actionsModuleRel);
        if (actAsset.ok) {
          artifactsScanned.push({ label: actionsModuleRel, text: actAsset.text });
          inspectedSiteActions = inspectRegisteredActionsSource(actAsset.text);
          if (inspectedSiteActions.length > 0) {
            actionsSourceMethod = "parsed site-actions";
          }
        }
      }

      const byActionName = new Map(inspectedSiteActions.map((a) => [a.name, a]));
      let websiteToolsChars = 0;
      for (const toolName of agentToolsNames) {
        const parsed = byActionName.get(toolName);
        websiteToolsChars += parsed ? parsed.estimatedToolChars : 380;
      }

      // Sub-agents and partner tools listed in frontAgent.tools
      let delegatedToolsChars = 0;
      const byAgentName = new Map(resolvedAgents.map((a) => [a.name, a]));
      for (const ref of Array.isArray(frontAgent.tools) ? frontAgent.tools : []) {
        const kind = classifyToolRef(ref, localAgentNames).kind;
        if (kind === "local" && byAgentName.has(ref)) {
          const target = byAgentName.get(ref);
          const fnDef = {
            type: "function",
            function: {
              name: target.name,
              description: (target.function || {}).description || target.description || "",
              parameters: (target.function || {}).parameters || { type: "object", properties: { request: { type: "string" } } },
            },
          };
          delegatedToolsChars += JSON.stringify(fnDef).length;
        } else if (kind === "remote") {
          const label = (networkConfig.link_labels || {})[ref] || safeToolNameFromUrl(ref);
          const fnDef = {
            type: "function",
            function: {
              name: safeToolNameFromUrl(ref),
              description: `Hand off to the ${label} network.`,
              parameters: { type: "object", properties: { request: { type: "string" } }, required: ["request"] },
            },
          };
          delegatedToolsChars += JSON.stringify(fnDef).length;
        }
      }

      const renderCruseToolChars = networkConfig.cruse ? 560 : 0;
      toolsChars += websiteToolsChars + delegatedToolsChars + renderCruseToolChars;
      const totalCallChars = frontInstrLen + cruseOverhead + toolsChars;

      details.push(`Front prompt: ${frontInstrLen} instr + ${cruseOverhead} CRUSE (${cruseMethod}) = ${frontInstrLen + cruseOverhead} chars`);
      details.push(`Tool definitions: ${toolsChars} chars (${agentToolsNames.length} website_* [${actionsSourceMethod}], delegated=${delegatedToolsChars}, render_cruse=${renderCruseToolChars})`);
      details.push(`Estimated CALL_BUDGET usage: ${totalCallChars} / ${opts.callBudget} chars (${Math.round((totalCallChars / opts.callBudget) * 100)}%)`);

      if (totalCallChars > Math.round(opts.callBudget * 1.15)) {
        issues.push(`Estimated CALL_BUDGET (${totalCallChars} chars) exceeds limit (${opts.callBudget} chars).`);
      } else if (totalCallChars > opts.callBudget) {
        warnings.push(`Estimated CALL_BUDGET (${totalCallChars} chars) is above ${opts.callBudget} chars.`);
      }
    }

    const status = issues.length ? "FAIL" : warnings.length ? "WARN" : "PASS";
    checks.push(buildCheckResult({
      id: "OAW-09",
      name: `Total Per-Call Budget (CALL_BUDGET < ${opts.callBudget})`,
      weight: 8,
      status,
      summary: issues.length
        ? "CALL_BUDGET exceeded — shorten instructions or tool schemas"
        : warnings.length
          ? "CALL_BUDGET slightly above target"
          : `Healthy per-call payload well within ${opts.callBudget}-char budget`,
      details: [...details, ...warnings, ...issues],
      remediation: (issues.length || warnings.length) ? ["Keep site-actions.js descriptions concise and reduce duplicated schema text."] : [],
    }));
  }

  // ---------------------------------------------------------------------------
  // OAW-10 (8 pts): Peer Policy & Allowed Origins Enforcement
  // ---------------------------------------------------------------------------
  {
    const issues = [];
    const warnings = [];
    const details = [];

    if (!manifest) {
      issues.push("Cannot inspect peer_policy without agent-manifest.json.");
    } else {
      const policy = manifest.peer_policy || manifest.web_policy || {};
      if (policy.mode !== "closed") {
        issues.push(`peer_policy.mode is "${policy.mode || "(unset)"}". Production sites must use "closed" with explicit allowed_peers.`);
      } else {
        details.push("peer_policy.mode = \"closed\"");
      }

      const rawAllowed = Array.isArray(manifest.allowed_peers) ? manifest.allowed_peers : [];
      const allowedSet = new Set();
      for (const entry of rawAllowed) {
        const origin = parseOrigin(entry);
        if (!origin || origin !== entry) {
          warnings.push(`allowed_peers entry "${entry}" should be an exact origin (scheme://host[:port]) with no path or trailing slash.`);
        }
        allowedSet.add(origin || String(entry));
      }

      for (const neededOrigin of externalOrigins) {
        if (!allowedSet.has(neededOrigin)) {
          issues.push(`External partner/MCP origin "${neededOrigin}" is missing from manifest.allowed_peers (runtime will refuse the call).`);
        }
      }

      for (const listedOrigin of allowedSet) {
        if (!externalOrigins.has(listedOrigin)) {
          warnings.push(`allowed_peers lists "${listedOrigin}", but no agent calls a network or MCP server on that origin.`);
        }
      }

      details.push(`allowed_peers: [${[...allowedSet].join(", ") || "none"}] covers ${externalOrigins.size}/${externalOrigins.size} external origin(s)`);
    }

    const status = issues.length ? "FAIL" : warnings.length ? "WARN" : "PASS";
    checks.push(buildCheckResult({
      id: "OAW-10",
      name: "Peer Policy & Allowed Origins Enforcement",
      weight: 8,
      status,
      summary: issues.length
        ? `${issues.length} peer security policy error(s)`
        : warnings.length
          ? `Closed peer policy with ${warnings.length} cleanup suggestion(s)`
          : "Closed peer_policy strictly covers all external partner origins",
      details: [...details, ...warnings, ...issues],
      remediation: issues.length ? ["Set peer_policy.mode to \"closed\" and list every external partner origin in allowed_peers."] : [],
    }));
  }

  // ---------------------------------------------------------------------------
  // OAW-11 (8 pts): Zero Secret / API Key Leak Guard
  // ---------------------------------------------------------------------------
  let indexHtmlAsset = null;

  {
    const issues = [];
    const details = [];

    // Also inspect index.html, site.js, and .hocon if present
    const extraScanPaths = ["index.html", "site.js"];
    if (networkEntry?.name) {
      extraScanPaths.push(`${networkEntry.name}.hocon`);
    }
    for (const rel of extraScanPaths) {
      const asset = await source.readAsset(rel);
      if (rel === "index.html") {
        indexHtmlAsset = asset;
      }
      if (asset.ok && asset.text) {
        artifactsScanned.push({ label: rel, text: asset.text });
      }
    }

    const uniqueScanned = new Map();
    for (const item of artifactsScanned) {
      if (!uniqueScanned.has(item.label)) {
        uniqueScanned.set(item.label, item.text);
      }
    }

    if (uniqueScanned.size === 0) {
      issues.push("No site artifacts could be loaded to perform secret scanning.");
    } else {
      for (const [label, text] of uniqueScanned.entries()) {
        const hits = scanSecretsInText(text, label);
        issues.push(...hits);
      }
      details.push(`Scanned ${uniqueScanned.size} public asset(s) against ${SECRET_PATTERNS.length} secret signature rules`);
    }

    const status = issues.length ? "FAIL" : "PASS";
    checks.push(buildCheckResult({
      id: "OAW-11",
      name: "Zero Hardcoded Secret / API Key Leak Guard",
      weight: 8,
      status,
      summary: issues.length
        ? `CRITICAL: ${issues.length} potential hardcoded secret(s) detected!`
        : `0 hardcoded API keys or private keys across ${uniqueScanned.size} public file(s)`,
      details: [...details, ...issues],
      remediation: issues.length ? ["Immediately revoke exposed keys and remove them from static files. Visitors provide keys via BYOK runtime."] : [],
    }));
  }

  // ---------------------------------------------------------------------------
  // OAW-12 (8 pts): HTML Mount, Privacy Disclosure & BYOK Safety
  // ---------------------------------------------------------------------------
  {
    const issues = [];
    const warnings = [];
    const details = [];

    if (!indexHtmlAsset || !indexHtmlAsset.ok) {
      if (!manifest) {
        issues.push("index.html could not be loaded and agent-manifest.json is unavailable.");
      } else {
        warnings.push("index.html was not found or could not be fetched; skipping mount & disclosure checks.");
      }
    } else {
      const html = indexHtmlAsset.text;
      const hasMount = /id\s*=\s*["']agent-app["']/i.test(html);
      if (!hasMount) {
        issues.push("index.html is missing the #agent-app assistant mount container.");
      }

      const requiredSlots = ["header", "chat", "agents", "settings"];
      const missingSlots = requiredSlots.filter(
        (slot) => !new RegExp(`data-ns-slot\\s*=\\s*["']${slot}["']`, "i").test(html),
      );
      if (missingSlots.length) {
        issues.push(`index.html #agent-app is missing required data-ns-slot attribute(s): ${missingSlots.join(", ")}.`);
      }

      if (/no data leaves (?:the|this) page/i.test(html)) {
        issues.push("index.html claims \"no data leaves the page\", contradicting BYOK LLM provider transmission.");
      }

      const hasPrivacyNotice = /(?:LLM provider|AI provider|model provider|chosen provider)/i.test(html);
      if (!hasPrivacyNotice) {
        warnings.push("index.html should disclose that visitor messages and page data go to their chosen LLM provider.");
      }

      if (PLACEHOLDER_REGEX.test(html) || /<section id="assistant"[\s\S]*?\bTODO\b[\s\S]*?<\/section>/i.test(html)) {
        issues.push("index.html contains unfilled template placeholders or TODOs inside #assistant.");
      }

      const thirdPartyScripts = extractRemoteScripts(html);
      if (thirdPartyScripts.length) {
        warnings.push(`index.html loads ${thirdPartyScripts.length} third-party remote script(s) (${thirdPartyScripts[0]}), which can access BYOK keys in browser storage.`);
      }

      details.push(`#agent-app mount=${hasMount}, slots=${4 - missingSlots.length}/4, third-party scripts=${thirdPartyScripts.length}, BYOK disclosure=${hasPrivacyNotice}`);
    }

    const status = issues.length ? "FAIL" : warnings.length ? "WARN" : "PASS";
    checks.push(buildCheckResult({
      id: "OAW-12",
      name: "HTML Mount, Privacy Disclosure & BYOK Safety",
      weight: 8,
      status,
      summary: issues.length
        ? `${issues.length} HTML mount or privacy compliance error(s)`
        : warnings.length
          ? `Mount valid with ${warnings.length} recommendation(s)`
          : "All 4 runtime slots, zero third-party scripts & BYOK privacy notice verified",
      details: [...details, ...warnings, ...issues],
      remediation: (issues.length || warnings.length) ? ["Include #agent-app with header/chat/agents/settings slots, remove third-party scripts, and disclose LLM provider data flow."] : [],
    }));
  }

  const maxScore = checks.reduce((sum, c) => sum + c.weight, 0);
  const rawEarned = checks.reduce((sum, c) => sum + c.earned, 0);
  const score = maxScore > 0 ? Math.round((rawEarned / maxScore) * 100) : 0;
  const counts = {
    pass: checks.filter((c) => c.status === "PASS").length,
    warn: checks.filter((c) => c.status === "WARN").length,
    fail: checks.filter((c) => c.status === "FAIL").length,
  };

  return {
    tool: "agentic-site-auditor",
    version: AUDITOR_VERSION,
    spec: SPEC_VERSION,
    auditedAt: new Date().toISOString(),
    mode: opts.mode,
    target: source.targetLabel,
    networkName: networkEntry?.name || null,
    frontMan: networkEntry?.front_man || null,
    score,
    maxScore: 100,
    grade: gradeFromScore(score),
    verdict: verdictFromReport(score, counts.fail, counts.warn),
    counts,
    checks,
  };
}

/**
 * Format audit report as a rich colorized ANSI terminal table.
 */
export function formatTerminalReport(report, { noColor = false } = {}) {
  const c = noColor
    ? {
        reset: "", bold: "", dim: "", cyan: "", green: "", yellow: "", red: "", magenta: "", white: "",
      }
    : {
        reset: "\x1b[0m",
        bold: "\x1b[1m",
        dim: "\x1b[2m",
        cyan: "\x1b[96m",
        green: "\x1b[92m",
        yellow: "\x1b[93m",
        red: "\x1b[91m",
        magenta: "\x1b[95m",
        white: "\x1b[97m",
      };

  const badge = (status) => {
    if (status === "PASS") return `${c.green}${c.bold} PASS ${c.reset}`;
    if (status === "WARN") return `${c.yellow}${c.bold} WARN ${c.reset}`;
    return `${c.red}${c.bold} FAIL ${c.reset}`;
  };

  const scoreColor = report.score >= 90 ? c.green : report.score >= 70 ? c.yellow : c.red;
  const bar = "=".repeat(94);
  const thin = "-".repeat(94);

  const lines = [
    `${c.cyan}${c.bold}${bar}${c.reset}`,
    `${c.cyan}${c.bold}  OPEN AGENTIC WEB COMPLIANCE AUDITOR  v${report.version}  (${report.spec})${c.reset}`,
    `${c.cyan}${c.bold}${bar}${c.reset}`,
    `  ${c.bold}Target:${c.reset}   ${report.target}  ${c.dim}[${report.mode.toUpperCase()}]${c.reset}`,
    `  ${c.bold}Network:${c.reset}  ${report.networkName || "(not detected)"}  ${c.dim}| front_man: ${report.frontMan || "(none)"}${c.reset}`,
    `  ${c.bold}Score:${c.reset}    ${scoreColor}${c.bold}${report.score}/100  (Grade ${report.grade} — ${report.verdict})${c.reset}`,
    `  ${c.bold}Summary:${c.reset}  ${c.green}${report.counts.pass} PASS${c.reset}  |  ${c.yellow}${report.counts.warn} WARN${c.reset}  |  ${c.red}${report.counts.fail} FAIL${c.reset}`,
    `${c.dim}${thin}${c.reset}`,
    `  ${c.bold}${"ID".padEnd(8)} ${"STATUS".padEnd(8)} ${"PTS".padEnd(7)} ${"CHECK".padEnd(46)} SUMMARY${c.reset}`,
    `${c.dim}${thin}${c.reset}`,
  ];

  for (const check of report.checks) {
    const pts = `${check.earned}/${check.weight}`.padEnd(7);
    const title = check.name.length > 44 ? `${check.name.slice(0, 41)}...` : check.name;
    lines.push(`  ${c.bold}${check.id.padEnd(8)}${c.reset} ${badge(check.status)}  ${pts} ${title.padEnd(46)} ${check.summary}`);
    if (check.status !== "PASS") {
      for (const detail of check.details) {
        lines.push(`           ${c.dim}• ${detail}${c.reset}`);
      }
      for (const tip of check.remediation) {
        lines.push(`           ${c.magenta}→ Fix: ${tip}${c.reset}`);
      }
    }
  }

  lines.push(`${c.dim}${thin}${c.reset}`);
  lines.push(`  ${c.dim}Audited at ${report.auditedAt} · Zero external dependencies · Apache-2.0${c.reset}`);
  lines.push(`${c.cyan}${c.bold}${bar}${c.reset}`);
  return lines.join("\n");
}

/**
 * Format audit report as GitHub Flavored Markdown.
 */
export function formatMarkdownReport(report) {
  const icon = (status) => (status === "PASS" ? "✅ PASS" : status === "WARN" ? "⚠️ WARN" : "❌ FAIL");
  const lines = [
    `# Open Agentic Web Compliance Audit Report`,
    ``,
    `- **Tool**: \`agentic-site-auditor\` v${report.version} (${report.spec})`,
    `- **Target**: \`${report.target}\` (\`${report.mode}\`)`,
    `- **Network**: \`${report.networkName || "unknown"}\` (front agent: \`${report.frontMan || "unknown"}\`)`,
    `- **Score**: **${report.score}/100** (Grade **${report.grade}** — ${report.verdict})`,
    `- **Breakdown**: ${report.counts.pass} PASS · ${report.counts.warn} WARN · ${report.counts.fail} FAIL`,
    `- **Audited At**: \`${report.auditedAt}\``,
    ``,
    `| ID | Check | Status | Score | Summary |`,
    `| :--- | :--- | :---: | :---: | :--- |`,
  ];

  for (const check of report.checks) {
    const safeSummary = check.summary.replace(/\|/g, "\\|");
    lines.push(`| \`${check.id}\` | ${check.name} | ${icon(check.status)} | ${check.earned}/${check.weight} | ${safeSummary} |`);
  }

  const findings = report.checks.filter((c) => c.status !== "PASS");
  if (findings.length) {
    lines.push("", "## Actionable Findings", "");
    for (const check of findings) {
      lines.push(`### ${check.id} — ${check.name} (${check.status})`);
      for (const detail of check.details) {
        lines.push(`- ${detail}`);
      }
      for (const tip of check.remediation) {
        lines.push(`- **Remediation**: ${tip}`);
      }
      lines.push("");
    }
  }

  return lines.join("\n").trimEnd() + "\n";
}

/**
 * CLI entrypoint.
 */
export async function main(argv = process.argv.slice(2)) {
  let options;
  try {
    options = parseArgs(argv);
  } catch (error) {
    console.error(`Error: ${error.message}\n`);
    console.error(USAGE);
    return 2;
  }

  if (options.help) {
    console.log(USAGE);
    return 0;
  }

  let report;
  try {
    report = await auditSite(options);
  } catch (error) {
    console.error(`Audit failed: ${error.message}`);
    return 2;
  }

  let output;
  if (options.format === "json") {
    output = `${JSON.stringify(report, null, 2)}\n`;
  } else if (options.format === "markdown") {
    output = formatMarkdownReport(report);
  } else {
    output = `${formatTerminalReport(report, { noColor: options.noColor })}\n`;
  }

  if (options.outFile) {
    await writeFile(options.outFile, output, "utf8");
  }
  process.stdout.write(output);

  if (report.counts.fail > 0) {
    return 1;
  }
  if (options.strict && report.counts.warn > 0) {
    return 1;
  }
  return 0;
}

function isDirectRun(moduleUrl) {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(moduleUrl));
  } catch {
    return false;
  }
}

if (isDirectRun(import.meta.url)) {
  process.exitCode = await main(process.argv.slice(2));
}
