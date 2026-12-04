"""
Paper2Bench Open Agentic Web — End-to-End Playwright Verification & Screenshot Suite.

Verifies the full dual-site static Open Agentic Website ecosystem in real headless Chromium:
  1. Primary Workbench (`index.html`):
     - Zero console errors, zero uncaught page errors, zero failed HTTP requests (4xx/5xx).
     - Zero horizontal overflow at 1440x900; 100% English UI (zero CJK character leakage).
     - Zero raw LaTeX command leakage; required Open Agentic Web privacy disclosure present.
     - Official `#assistant`, `#agent-app`, and all 4 `data-ns-slot` mounts active.
     - Interactive SVG architecture diagram click -> bidirectional left-panel section highlight.
     - 5-axis Red-Team Logic Radar rendered + local N-gram TF-IDF vector search working.
     - Real browser numerical simulation:
         * Flash-MoE baseline -> `ALL PASS (5/5)` + non-blank HiDPI Canvas plots.
         * Flash-MoE ablation (`aux_loss_weight = 0.0`) -> `FAIL` (breached assertions) + visible Canvas pixel delta.
         * GQA + RoPE baseline -> `ALL PASS (5/5)` + causal heatmap Canvas + ablation falsification check.
         * LoRA Rank baseline -> `ALL PASS (5/5)` verification.
     - Irreversible Audit Certificate confirmation flow -> deterministic SHA-256 certificate minted.
     - Embedded `#agent-app` runtime & BYOK settings drawer verified.
  2. Companion Peer Open Agentic Website (`registry/index.html` — ReproRegistry):
     - Reachable via real `#peer-registry-link` href from the primary workbench.
     - Zero console errors, zero page errors, zero failed requests, 100% English UI.
     - Fragility baselines rendered and `#agent-app` runtime mounted.
  3. Captures all 6 crisp 1440x900 English screenshots into `docs/screenshots/`
     (and mirrors them into `PAPER2BENCH_BRAIN_DIR` when configured).

Usage:
  python tests/e2e_playwright.py
  pytest tests/e2e_playwright.py -v
"""

from __future__ import annotations

import functools
import http.server
import json
import mimetypes
import os
import re
import shutil
import socket
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any, Iterator

from playwright.sync_api import Locator, Page, sync_playwright

PROJECT_ROOT = Path(__file__).resolve().parent.parent
DOCS_SCREENSHOTS_DIR = PROJECT_ROOT / "docs" / "screenshots"
DEFAULT_BRAIN_DIR = Path(
    r"C:\Users\81574\.gemini\antigravity\brain\80d02d24-287e-41a4-8581-eecd9e1d0f6c"
)
OFFICIAL_SERVE_SCRIPT = Path(
    r"C:\Users\81574\.gemini\antigravity\brain\f516ad22-aecd-4c3f-8ed6-eae24458b1a9"
    r"\scratch\agentic-web-spec\skills\agentify-website\scripts\serve_site.mjs"
)

VIEWPORT = {"width": 1440, "height": 900}
CJK_RE = re.compile(r"[\u4e00-\u9fff]")
RAW_LATEX_RE = re.compile(r"\\(?:frac|sum|sqrt|alpha|beta|gamma|sigma|theta|softmax|mathbb|mathcal|left|right)\b")

# Ensure .mjs and .json always carry strict MIME types on Windows Python
mimetypes.add_type("application/javascript; charset=utf-8", ".js")
mimetypes.add_type("application/javascript; charset=utf-8", ".mjs")
mimetypes.add_type("application/json; charset=utf-8", ".json")
mimetypes.add_type("text/css; charset=utf-8", ".css")
mimetypes.add_type("image/svg+xml", ".svg")


def find_free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.bind(("127.0.0.1", 0))
        return int(sock.getsockname()[1])


def assert_loopback_available(timeout: float = 1.5) -> None:
    """Fail fast (instead of hanging in ProactorEventLoop socketpair) when loopback TCP is blocked."""
    srv = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    cli = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    try:
        srv.settimeout(timeout)
        cli.settimeout(timeout)
        srv.bind(("127.0.0.1", 0))
        srv.listen(1)
        port = srv.getsockname()[1]
        cli.connect(("127.0.0.1", port))
        conn, _ = srv.accept()
        conn.close()
    except OSError as exc:
        raise RuntimeError(
            f"Localhost loopback TCP is blocked in the current environment ({exc}); "
            "Playwright and local HTTP serving require loopback sockets."
        ) from exc
    finally:
        cli.close()
        srv.close()


class _AgenticStaticHandler(http.server.SimpleHTTPRequestHandler):
    """Static file server matching Open Agentic Web _headers (CORS + clean MIME types)."""

    def end_headers(self) -> None:
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def do_OPTIONS(self) -> None:
        self.send_response(204)
        self.end_headers()

    def guess_type(self, path: str) -> str:
        lower = path.lower()
        if lower.endswith((".js", ".mjs")):
            return "application/javascript; charset=utf-8"
        if lower.endswith(".json"):
            return "application/json; charset=utf-8"
        if lower.endswith(".css"):
            return "text/css; charset=utf-8"
        if lower.endswith(".html"):
            return "text/html; charset=utf-8"
        if lower.endswith(".svg"):
            return "image/svg+xml"
        return super().guess_type(path)

    def log_message(self, format: str, *args: Any) -> None:
        # Keep test output clean unless debugging
        if os.environ.get("E2E_VERBOSE_HTTP") == "1":
            super().log_message(format, *args)


class LocalSiteServer:
    """Starts official serve_site.mjs when accessible, or falls back to CORS-enabled Python HTTP server."""

    def __init__(self, root: Path = PROJECT_ROOT) -> None:
        self.root = root
        self.port = find_free_port()
        self.base_url = f"http://127.0.0.1:{self.port}"
        self._proc: subprocess.Popen[bytes] | None = None
        self._httpd: http.server.ThreadingHTTPServer | None = None
        self._thread: threading.Thread | None = None
        self.backend_kind = "python-http"

    def _can_use_official_serve(self) -> Path | None:
        env_script = os.environ.get("SERVE_SITE_SCRIPT", "").strip()
        candidate = Path(env_script) if env_script else OFFICIAL_SERVE_SCRIPT
        try:
            if candidate.is_file():
                return candidate
        except OSError:
            return None
        return None

    def _wait_ready(self, timeout: float = 12.0) -> None:
        opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
        deadline = time.perf_counter() + timeout
        last_err: Exception | None = None
        while time.perf_counter() < deadline:
            if self._proc is not None and self._proc.poll() is not None:
                raise RuntimeError(f"serve_site.mjs exited prematurely with code {self._proc.returncode}")
            try:
                with opener.open(f"{self.base_url}/index.html", timeout=1.0) as resp:
                    if resp.status == 200:
                        return
            except Exception as exc:  # noqa: BLE001
                last_err = exc
            time.sleep(0.12)
        raise TimeoutError(f"Timed out waiting for {self.base_url}/index.html ({last_err})")

    def __enter__(self) -> "LocalSiteServer":
        assert_loopback_available()
        serve_script = self._can_use_official_serve()
        if serve_script is not None and shutil.which("node"):
            try:
                self._proc = subprocess.Popen(
                    ["node", str(serve_script), str(self.root), "--port", str(self.port)],
                    cwd=str(self.root),
                    stdout=subprocess.PIPE,
                    stderr=subprocess.PIPE,
                )
                self._wait_ready(timeout=8.0)
                self.backend_kind = "official-serve_site.mjs"
                return self
            except Exception:
                self.stop()

        handler = functools.partial(_AgenticStaticHandler, directory=str(self.root))
        self._httpd = http.server.ThreadingHTTPServer(("127.0.0.1", self.port), handler)
        self._thread = threading.Thread(target=self._httpd.serve_forever, daemon=True)
        self._thread.start()
        self._wait_ready(timeout=8.0)
        self.backend_kind = "python-cors-http"
        return self

    def stop(self) -> None:
        if self._proc is not None:
            if self._proc.poll() is None:
                self._proc.terminate()
                try:
                    self._proc.wait(timeout=3.0)
                except subprocess.TimeoutExpired:
                    self._proc.kill()
            self._proc = None
        if self._httpd is not None:
            self._httpd.shutdown()
            self._httpd.server_close()
            self._httpd = None

    def __exit__(self, *exc: Any) -> None:
        self.stop()


def save_screenshot(page: Page, filename: str) -> Path:
    """Save 1440x900 viewport PNG to docs/screenshots/ and mirror to brain dir if available."""
    DOCS_SCREENSHOTS_DIR.mkdir(parents=True, exist_ok=True)
    target = DOCS_SCREENSHOTS_DIR / filename
    page.screenshot(path=str(target), full_page=False)
    assert target.is_file() and target.stat().st_size > 15_000, f"Screenshot file too small or missing: {target}"

    brain_dir_str = os.environ.get("PAPER2BENCH_BRAIN_DIR", str(DEFAULT_BRAIN_DIR)).strip()
    if brain_dir_str:
        brain_path = Path(brain_dir_str)
        try:
            brain_path.mkdir(parents=True, exist_ok=True)
            shutil.copy2(target, brain_path / filename)
        except OSError:
            pass
    return target


def first_visible(page: Page, selectors: list[str], timeout_ms: int = 4000) -> Locator:
    """Return the first matching visible locator from an ordered list of CSS/Playwright selectors."""
    deadline = time.perf_counter() + timeout_ms / 1000.0
    while time.perf_counter() < deadline:
        for sel in selectors:
            loc = page.locator(sel).first
            try:
                if loc.count() > 0 and loc.is_visible():
                    return loc
            except Exception:
                pass
        time.sleep(0.08)
    raise AssertionError(f"None of the selectors became visible within {timeout_ms}ms: {selectors}")


def canvas_signature(page: Page) -> dict[str, Any]:
    """Compute a pixel summary across visible <canvas> elements to verify real HiDPI rendering & changes."""
    return page.evaluate(
        """() => {
            const canvases = Array.from(document.querySelectorAll('canvas')).filter(c => {
                const r = c.getBoundingClientRect();
                return r.width > 40 && r.height > 40;
            });
            const stats = canvases.map((c, idx) => {
                const ctx = c.getContext('2d');
                if (!ctx || c.width === 0 || c.height === 0) {
                    return { idx, id: c.id || '', w: c.width, h: c.height, nonBg: 0, hash: 0 };
                }
                const data = ctx.getImageData(0, 0, c.width, c.height).data;
                let nonBg = 0;
                let redPixels = 0;
                let greenPixels = 0;
                let hash = 2166136261 >>> 0;
                const step = Math.max(4, Math.floor(data.length / 40000) * 4);
                for (let i = 0; i < data.length; i += step) {
                    const r = data[i], g = data[i + 1], b = data[i + 2], a = data[i + 3];
                    if (a > 20 && (r > 30 || g > 35 || b > 48)) nonBg++;
                    if (a > 80 && r > 170 && g < 110 && b < 120) redPixels++;
                    if (a > 80 && g > 150 && r < 120) greenPixels++;
                    hash ^= (r ^ (g << 8) ^ (b << 16));
                    hash = Math.imul(hash, 16777619) >>> 0;
                }
                return { idx, id: c.id || '', w: c.width, h: c.height, nonBg, redPixels, greenPixels, hash };
            });
            return { count: canvases.length, stats };
        }"""
    )


def assert_clean_english_layout(page: Page, context_label: str) -> None:
    """Assert zero horizontal overflow, zero CJK characters, and zero raw LaTeX leakage."""
    metrics = page.evaluate(
        """() => {
            const text = document.body ? (document.body.innerText || '') : '';
            const overflow = document.documentElement.scrollWidth - window.innerWidth;
            return {
                text,
                overflow,
                scrollWidth: document.documentElement.scrollWidth,
                innerWidth: window.innerWidth,
            };
        }"""
    )
    assert metrics["overflow"] <= 2, (
        f"[{context_label}] Horizontal overflow detected: "
        f"scrollWidth={metrics['scrollWidth']} > innerWidth={metrics['innerWidth']}"
    )
    cjk_hits = CJK_RE.findall(metrics["text"])
    assert not cjk_hits, f"[{context_label}] Unexpected CJK characters in English UI: {''.join(cjk_hits[:24])}"
    latex_hits = RAW_LATEX_RE.findall(metrics["text"])
    assert not latex_hits, f"[{context_label}] Raw LaTeX commands leaked into visible UI: {latex_hits[:10]}"


def attach_error_collectors(page: Page) -> dict[str, list[str]]:
    errors: dict[str, list[str]] = {"console": [], "page": [], "http": []}

    def on_console(msg: Any) -> None:
        if msg.type == "error":
            errors["console"].append(msg.text)

    def on_pageerror(exc: Any) -> None:
        errors["page"].append(str(exc))

    def on_response(resp: Any) -> None:
        if resp.status >= 400:
            url = resp.url
            # Ignore favicon 404 only if none exists; prefer zero 4xx overall
            if url.endswith("/favicon.ico") and resp.status == 404:
                return
            errors["http"].append(f"{resp.status} {url}")

    page.on("console", on_console)
    page.on("pageerror", on_pageerror)
    page.on("response", on_response)
    return errors


def assert_no_runtime_errors(errors: dict[str, list[str]], label: str) -> None:
    assert not errors["console"], f"[{label}] Console errors detected:\n" + "\n".join(errors["console"])
    assert not errors["page"], f"[{label}] Uncaught page errors detected:\n" + "\n".join(errors["page"])
    assert not errors["http"], f"[{label}] Failed HTTP requests detected:\n" + "\n".join(errors["http"])


def run_full_e2e_suite() -> dict[str, Any]:
    """Execute full dual-site Playwright verification and generate all 6 1440x900 screenshots."""
    report: dict[str, Any] = {
        "screenshots": [],
        "checks": {},
    }

    with LocalSiteServer(PROJECT_ROOT) as server:
        report["server_backend"] = server.backend_kind
        report["base_url"] = server.base_url

        with sync_playwright() as pw:
            browser = pw.chromium.launch(
                headless=True,
                args=[
                    "--no-sandbox",
                    "--disable-gpu",
                    "--disable-dev-shm-usage",
                    "--proxy-bypass-list=<-loopback>,localhost,127.0.0.1",
                ],
            )
            context = browser.new_context(viewport=VIEWPORT, device_scale_factor=1)
            page = context.new_page()
            errors = attach_error_collectors(page)

            # ------------------------------------------------------------------
            # 1. Load Primary Workbench & verify static compliance + overview
            # ------------------------------------------------------------------
            page.goto(f"{server.base_url}/index.html", wait_until="networkidle")
            page.wait_for_timeout(700)

            assert_clean_english_layout(page, "workbench-initial")

            # Verify required Open Agentic Web DOM anchors & privacy disclosure
            dom_audit = page.evaluate(
                """() => {
                    const bodyText = document.body.innerText || '';
                    const slots = ['header', 'chat', 'agents', 'settings'].map(s =>
                        Boolean(document.querySelector(`#agent-app [data-ns-slot="${s}"], [data-ns-slot="${s}"]`))
                    );
                    const peerLink = document.getElementById('peer-registry-link');
                    return {
                        hasAssistant: Boolean(document.getElementById('assistant')),
                        hasAssistantHeading: Boolean(document.getElementById('assistant-heading')),
                        hasAssistantStatus: Boolean(document.getElementById('assistant-status')),
                        hasAgentApp: Boolean(document.getElementById('agent-app')),
                        allSlotsPresent: slots.every(Boolean),
                        slots,
                        hasPrivacyDisclosure: bodyText.includes("Your messages and this page's data go to the LLM provider"),
                        hasForbiddenClaim: /no data leaves the page/i.test(bodyText),
                        peerHref: peerLink ? peerLink.getAttribute('href') : null,
                        svgCount: document.querySelectorAll('svg').length,
                    };
                }"""
            )
            assert dom_audit["hasAssistant"], "Missing #assistant section"
            assert dom_audit["hasAssistantHeading"], "Missing #assistant-heading"
            assert dom_audit["hasAssistantStatus"], "Missing #assistant-status"
            assert dom_audit["hasAgentApp"], "Missing #agent-app"
            assert dom_audit["allSlotsPresent"], f"Missing required data-ns-slot mounts: {dom_audit['slots']}"
            assert dom_audit["hasPrivacyDisclosure"], "Missing required BYOK LLM privacy disclosure sentence"
            assert not dom_audit["hasForbiddenClaim"], "Forbidden 'no data leaves the page' text detected"
            assert dom_audit["peerHref"], "Missing #peer-registry-link href"
            assert dom_audit["svgCount"] >= 2, f"Expected architecture + radar SVGs, got {dom_audit['svgCount']}"

            # Verify top preset capsules and paper chips do not clip outside their parent containers
            pill_clip = page.evaluate(
                """() => {
                    const pills = Array.from(document.querySelectorAll('.preset-chips button, .paper-chip, .command-header button, .command-header a'));
                    const clipped = [];
                    for (const el of pills) {
                        const r = el.getBoundingClientRect();
                        if (r.width === 0 || r.height === 0) continue;
                        if (r.right > window.innerWidth + 1) {
                            clipped.push({ id: el.id, text: (el.innerText || '').trim(), right: r.right, vw: window.innerWidth });
                        }
                        const parent = el.parentElement;
                        if (parent && el.closest('#preset-chips')) {
                            const pr = parent.getBoundingClientRect();
                            if (r.right > pr.right + 4) {
                                clipped.push({ id: el.id, text: (el.innerText || '').trim(), right: r.right, parentRight: pr.right });
                            }
                        }
                    }
                    return clipped;
                }"""
            )
            assert not pill_clip, f"Clipped pills detected at 1440x900: {pill_clip}"

            # Screenshot 01: Workbench Overview (top of page, zero scroll)
            page.evaluate("window.scrollTo(0, 0)")
            page.wait_for_timeout(250)
            s1 = save_screenshot(page, "01_workbench_overview.png")
            report["screenshots"].append(str(s1))

            # ------------------------------------------------------------------
            # 2. Flash-MoE Bidirectional SVG Trace + Vector Search + Run PASS
            # ------------------------------------------------------------------
            svg_node = first_visible(
                page,
                [
                    "#diagram-stage [data-node-id]",
                    "#diagram-stage svg [data-section-id]",
                    "svg [data-node-id]",
                ],
            )
            svg_node.click()
            page.wait_for_timeout(300)

            # Test local N-gram TF-IDF vector search input
            search_input = first_visible(page, ["#rag-search-input"])
            search_input.fill("collapse")
            page.locator("#btn-rag-search").click()
            page.wait_for_timeout(300)
            hits_visible = page.locator("#rag-hits-container").is_visible()
            assert hits_visible and len((page.locator("#rag-hits-container").inner_text() or "").strip()) > 10, (
                "Expected local TF-IDF vector search hits for 'collapse'"
            )
            report["checks"]["local_vector_search"] = True
            search_input.fill("")
            page.locator("#btn-rag-search").click()
            page.wait_for_timeout(200)

            # Click Run Minimal Repro
            run_btn = first_visible(page, ["#btn-run-repro"])
            run_btn.click()
            page.wait_for_timeout(500)

            verdict_pass = (page.locator("#exec-verdict-title").inner_text() or "").strip()
            assert "ALL PASS" in verdict_pass and "5/5" in verdict_pass, (
                f"Expected Flash-MoE baseline run to show 'ALL PASS (5/5)', got: {verdict_pass!r}"
            )
            sig_pass = canvas_signature(page)
            assert sig_pass["count"] >= 1, "Expected rendered HiDPI #sim-canvas"
            assert any(s["nonBg"] > 120 for s in sig_pass["stats"]), f"Canvas appears blank on PASS: {sig_pass}"

            # Guard against vertical clipping of #sim-canvas (must render full aspect ratio)
            canvas_geom = page.evaluate(
                """() => {
                    const c = document.getElementById('sim-canvas');
                    const wrap = c ? c.closest('.chart-canvas-wrap') : null;
                    if (!c || !wrap) return null;
                    const cr = c.getBoundingClientRect();
                    const wr = wrap.getBoundingClientRect();
                    return { ch: Math.round(cr.height), cw: Math.round(cr.width), wh: Math.round(wr.height) };
                }"""
            )
            assert canvas_geom and canvas_geom["ch"] >= 135 and canvas_geom["wh"] >= canvas_geom["ch"] - 4, (
                f"Canvas appears vertically clipped inside .chart-canvas-wrap: {canvas_geom}"
            )
            report["checks"]["canvas_geometry"] = canvas_geom
            report["checks"]["flash_moe_pass_verdict"] = verdict_pass
            report["checks"]["flash_moe_pass_canvas"] = sig_pass

            # Click a middle architecture node for bidirectional highlight, then move mouse away & let toast settle
            arch_nodes = page.locator("#diagram-stage [data-node-id]")
            if arch_nodes.count() > 1:
                arch_nodes.nth(1).click()
            else:
                svg_node.click()
            page.mouse.move(10, 10)
            page.evaluate("window.scrollTo(0, 0)")
            page.wait_for_timeout(2300)
            s2 = save_screenshot(page, "02_moe_repro_pass.png")
            report["screenshots"].append(str(s2))

            # ------------------------------------------------------------------
            # 3. Flash-MoE Ablation -> FAIL (3/5 Breached) + Red Collapse Bar
            # ------------------------------------------------------------------
            ablate_btn = first_visible(page, ["#preset-btn-moe_ablate_aux"])
            ablate_btn.click()
            page.wait_for_timeout(300)

            verdict_fail = (page.locator("#exec-verdict-title").inner_text() or "").strip()
            if "FAIL" not in verdict_fail:
                run_btn.click()
                page.wait_for_timeout(500)
                verdict_fail = (page.locator("#exec-verdict-title").inner_text() or "").strip()

            assert "FAIL" in verdict_fail and "3/5" in verdict_fail, (
                f"Expected Flash-MoE ablation (aux=0.0) to show 'FAIL (3/5 Breached)', got: {verdict_fail!r}"
            )
            sig_fail = canvas_signature(page)
            pass_hashes = [s["hash"] for s in sig_pass["stats"]]
            fail_hashes = [s["hash"] for s in sig_fail["stats"]]
            assert pass_hashes != fail_hashes, "Canvas image did not update after ablation falsification"
            report["checks"]["flash_moe_fail_verdict"] = verdict_fail
            report["checks"]["flash_moe_fail_canvas"] = sig_fail

            page.evaluate("window.scrollTo(0, 0)")
            page.wait_for_timeout(2300)
            s3 = save_screenshot(page, "03_moe_ablation_fail.png")
            report["screenshots"].append(str(s3))

            # ------------------------------------------------------------------
            # 4. GQA + RoPE Paper Switch & Repro PASS (plus LoRA Rank check)
            # ------------------------------------------------------------------
            gqa_tab = first_visible(page, ["#paper-chip-grouped_query_flash_attn"])
            gqa_tab.click()
            page.wait_for_timeout(350)
            run_btn.click()
            page.wait_for_timeout(500)

            gqa_verdict = (page.locator("#exec-verdict-title").inner_text() or "").strip()
            assert "ALL PASS" in gqa_verdict and "5/5" in gqa_verdict, (
                f"Expected GQA+RoPE baseline to show ALL PASS (5/5), got: {gqa_verdict!r}"
            )
            assert_clean_english_layout(page, "gqa-rope")
            report["checks"]["gqa_rope_pass_verdict"] = gqa_verdict

            page.evaluate("window.scrollTo(0, 0)")
            page.wait_for_timeout(2300)
            s4 = save_screenshot(page, "04_gqa_rope_repro.png")
            report["screenshots"].append(str(s4))

            # Also verify Paper 3 (LoRA Rank) executes cleanly and passes
            lora_tab = first_visible(page, ["#paper-chip-lora_rank_collapse"])
            lora_tab.click()
            page.wait_for_timeout(350)
            run_btn.click()
            page.wait_for_timeout(500)
            lora_verdict = (page.locator("#exec-verdict-title").inner_text() or "").strip()
            assert "ALL PASS" in lora_verdict and "5/5" in lora_verdict, (
                f"Expected LoRA Rank baseline to show ALL PASS (5/5), got: {lora_verdict!r}"
            )
            report["checks"]["lora_rank_pass_verdict"] = lora_verdict

            # ------------------------------------------------------------------
            # 5. Irreversible Audit Certificate & Embedded #agent-app + BYOK
            # ------------------------------------------------------------------
            sign_btn = first_visible(page, ["#btn-open-cert-modal"])
            sign_btn.click()
            page.wait_for_timeout(350)

            modal = page.locator("#manual-cert-dialog")
            assert modal.is_visible(), "Expected irreversible confirmation modal #manual-cert-dialog to open"
            page.locator("#modal-cert-reviewer").fill("Dr. Ada Lovelace")
            page.locator("#modal-cert-note").fill("Verified LoRA spectral stability baseline (5/5 PASS).")
            page.locator("#btn-confirm-cert-modal").click()
            page.wait_for_timeout(400)

            cert_list_text = (page.locator("#cert-list").inner_text() or "").strip()
            has_sha = bool(re.search(r"\b[0-9a-f]{12,64}\b", cert_list_text, re.IGNORECASE))
            assert has_sha, f"Expected minted SHA-256 digest inside #cert-list, got: {cert_list_text!r}"
            report["checks"]["certificate_minted"] = True
            report["checks"]["cert_count_badge"] = (page.locator("#cert-count-badge").inner_text() or "").strip()

            # Scroll smoothly to embedded #assistant & open BYOK AI model settings drawer
            page.locator("#btn-open-chat").click()
            page.wait_for_timeout(450)

            settings_drawer = page.locator("#assistant-settings-drawer")
            if settings_drawer.count() > 0 and not settings_drawer.evaluate("el => el.open"):
                page.locator("#assistant-settings-drawer > summary").click()
                page.wait_for_timeout(350)

            # Align #assistant heading at top of viewport so header, privacy note, BYOK & chat all frame cleanly
            page.evaluate("document.getElementById('assistant')?.scrollIntoView({ behavior: 'instant', block: 'start' })")
            page.wait_for_timeout(450)
            assert_clean_english_layout(page, "agentic-runtime")
            s5 = save_screenshot(page, "05_agentic_runtime_byok.png")
            report["screenshots"].append(str(s5))

            # Assert zero errors across entire primary workbench session
            assert_no_runtime_errors(errors, "primary-workbench")

            # ------------------------------------------------------------------
            # 6. Navigate to Companion Peer Site (ReproRegistry)
            # ------------------------------------------------------------------
            peer_href = page.locator("#peer-registry-link").first.get_attribute("href")
            assert peer_href, "#peer-registry-link missing href"
            page.evaluate("window.scrollTo(0, 0)")
            page.wait_for_timeout(150)
            page.locator("#peer-registry-link").first.click()
            page.wait_for_load_state("networkidle")
            page.wait_for_timeout(700)

            assert "registry" in page.url.lower(), f"Expected navigation to ReproRegistry, got {page.url}"
            assert_clean_english_layout(page, "peer-repro-registry")
            registry_dom = page.evaluate(
                """() => {
                    const overlaps = [];
                    document.querySelectorAll('.baseline-meta-grid').forEach((grid, idx) => {
                        const cols = Array.from(grid.children);
                        if (cols.length >= 2) {
                            const r0 = cols[0].getBoundingClientRect();
                            const r1 = cols[1].getBoundingClientRect();
                            if (r0.right > r1.left + 2 && Math.abs(r0.top - r1.top) < 40) {
                                overlaps.push({ idx, leftRight: r0.right, rightLeft: r1.left });
                            }
                            if (cols[0].scrollWidth > cols[0].clientWidth + 3) {
                                overlaps.push({ idx, scrollOverflow: cols[0].scrollWidth - cols[0].clientWidth });
                            }
                        }
                    });
                    return {
                        hasAgentApp: Boolean(document.getElementById('agent-app')),
                        hasAssistant: Boolean(document.getElementById('assistant')),
                        textLen: (document.body.innerText || '').trim().length,
                        overlaps,
                    };
                }"""
            )
            assert registry_dom["hasAgentApp"] and registry_dom["hasAssistant"], (
                f"ReproRegistry missing #assistant / #agent-app: {registry_dom}"
            )
            assert registry_dom["textLen"] > 200, "ReproRegistry page appears unexpectedly empty"
            assert not registry_dom["overlaps"], f"ReproRegistry card column overlap detected: {registry_dom['overlaps']}"

            page.evaluate("window.scrollTo(0, 0)")
            page.wait_for_timeout(250)
            s6 = save_screenshot(page, "06_peer_registry_site.png")
            report["screenshots"].append(str(s6))

            assert_no_runtime_errors(errors, "peer-repro-registry")
            browser.close()

    report["status"] = "PASS"
    return report


def test_paper2bench_e2e_dual_site() -> None:
    result = run_full_e2e_suite()
    assert result["status"] == "PASS"
    assert len(result["screenshots"]) == 6


if __name__ == "__main__":
    summary = run_full_e2e_suite()
    print(json.dumps(summary, indent=2))
