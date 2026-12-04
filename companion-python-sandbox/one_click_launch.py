#!/usr/bin/env python3
"""
Paper2Bench 48h 黑客松极简一键启动器（零依赖开箱即用 · 防翻车加固版）。

功能：
1. 自动检测核心 Python 依赖并给出清晰修复提示；
2. 自动寻找可用本地端口（默认 8765，若占用则顺延探测）；
3. 后台拉起 FastAPI + 前端静态托管服务（单端口零跨域，无论父目录或项目内调用均一致）；
4. 强制绕过 Windows 系统代理 / HTTP_PROXY 轮询 `/api/health` 确认服务健康就绪；
5. 捕获子进程滚动日志：提前退出或超时时自动打印后端尾部日志与探活诊断，绝不黑盒超时；
6. 打印彩色状态横幅、双模式（LIVE / DEMO_FALLBACK）与主办方引擎说明；
7. 自动打开系统默认浏览器（支持 `--no-browser`、`--port`、`--check-only` 参数供测试与 CI 使用）。
"""

from __future__ import annotations

import argparse
from collections import deque
import importlib.util
import json
import os
import signal
import socket
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request
import webbrowser
from pathlib import Path
from typing import Any

PROJECT_ROOT = Path(__file__).resolve().parent
DEFAULT_HOST = "127.0.0.1"
DEFAULT_PORT = 8765
DEFAULT_HEALTH_TIMEOUT = 25.0
REQUIRED_PACKAGES = [
    ("fastapi", "fastapi"),
    ("uvicorn", "uvicorn"),
    ("pydantic", "pydantic"),
    ("httpx", "httpx"),
    ("numpy", "numpy"),
    ("matplotlib", "matplotlib"),
    ("multipart", "python-multipart"),
]
OPTIONAL_PDF_PACKAGES = [
    ("pymupdf", "pymupdf"),
    ("pypdf", "pypdf"),
    ("pdfplumber", "pdfplumber"),
]

# 强制绕过 Windows 系统代理及 HTTP_PROXY / HTTPS_PROXY，绝不劫持 127.0.0.1 本地探活
_NO_PROXY_OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}))


class Ansi:
    """终端 ANSI 配色（Windows 10/11 终端与主流 Shell 均支持）。"""

    RESET = "\033[0m"
    BOLD = "\033[1m"
    DIM = "\033[2m"
    CYAN = "\033[96m"
    GREEN = "\033[92m"
    MAGENTA = "\033[95m"
    YELLOW = "\033[93m"
    RED = "\033[91m"


class _ProcessLogTailer:
    """后台守护线程持续吸收子进程合并日志，避免 PIPE 阻塞并在异常时输出尾部诊断日志。"""

    def __init__(self, stream: Any, max_lines: int = 80) -> None:
        self._stream = stream
        self._lines: deque[str] = deque(maxlen=max_lines)
        self._lock = threading.Lock()
        self._forward_to_console = False
        self._thread = threading.Thread(target=self._run, name="p2b-log-tailer", daemon=True)
        self._thread.start()

    def _run(self) -> None:
        if self._stream is None:
            return
        try:
            for raw_line in iter(self._stream.readline, b""):
                if not raw_line:
                    break
                text = raw_line.decode("utf-8", errors="replace").rstrip("\r\n")
                with self._lock:
                    self._lines.append(text)
                    should_forward = self._forward_to_console
                if should_forward:
                    print(text, flush=True)
        except Exception:
            pass

    def enable_console_forwarding(self) -> None:
        with self._lock:
            self._forward_to_console = True

    def tail(self, limit: int = 40) -> list[str]:
        with self._lock:
            return list(self._lines)[-limit:]

    def join_briefly(self, timeout: float = 0.5) -> None:
        self._thread.join(timeout=timeout)


def _enable_windows_ansi() -> None:
    """尝试在 Windows PowerShell/CMD 启用 VT100 彩色输出。"""
    if os.name != "nt":
        return
    try:
        import ctypes

        kernel32 = ctypes.windll.kernel32
        handle = kernel32.GetStdHandle(-11)  # STD_OUTPUT_HANDLE
        mode = ctypes.c_uint32()
        if kernel32.GetConsoleMode(handle, ctypes.byref(mode)):
            kernel32.SetConsoleMode(handle, mode.value | 0x0004)
    except Exception:
        pass


def check_dependencies() -> tuple[list[str], list[str]]:
    """检查必选依赖与可选 PDF 解析依赖，返回 (missing_required, available_pdf_libs)。"""
    missing_required: list[str] = []
    for import_name, pip_name in REQUIRED_PACKAGES:
        if importlib.util.find_spec(import_name) is None:
            missing_required.append(pip_name)

    available_pdf: list[str] = []
    for import_name, pip_name in OPTIONAL_PDF_PACKAGES:
        if importlib.util.find_spec(import_name) is not None:
            available_pdf.append(pip_name)

    return missing_required, available_pdf


def is_port_available(host: str, port: int) -> bool:
    """检测指定 host:port 是否可绑定。"""
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        try:
            sock.bind((host, port))
            return True
        except OSError:
            return False


def find_available_port(host: str, preferred_port: int, max_tries: int = 30) -> int:
    """优先使用 preferred_port，若被占用则依次向上寻找空闲端口。"""
    for offset in range(max_tries):
        candidate = preferred_port + offset
        if candidate > 65535:
            break
        if is_port_available(host, candidate):
            return candidate
    raise RuntimeError(
        f"无法在 {preferred_port}..{preferred_port + max_tries - 1} 范围内找到可用端口"
    )


def fetch_health(base_url: str, timeout: float = 1.0) -> tuple[dict[str, Any] | None, str | None]:
    """绕过系统代理请求 `/api/health`，返回 (health_json_or_none, error_reason_or_none)。"""
    url = f"{base_url.rstrip('/')}/api/health"
    req = urllib.request.Request(url, method="GET", headers={"Connection": "close"})
    try:
        with _NO_PROXY_OPENER.open(req, timeout=timeout) as resp:
            if resp.status == 200:
                payload = json.loads(resp.read().decode("utf-8"))
                if isinstance(payload, dict) and payload.get("status") == "ok":
                    return payload, None
                return None, f"HTTP 200 但 status 非 ok: {payload!r}"
            return None, f"HTTP {resp.status}"
    except (urllib.error.URLError, TimeoutError, json.JSONDecodeError, OSError) as exc:
        return None, f"{type(exc).__name__}: {exc}"


def _format_failure_diagnostics(
    summary: str,
    tailer: _ProcessLogTailer | None,
    last_probe_error: str | None = None,
) -> str:
    """拼接后端子进程尾部日志与最后一次探活错误，彻底杜绝黑盒超时。"""
    parts = [summary]
    if last_probe_error:
        parts.append(f"  最近一次探活反馈: {last_probe_error}")
    if tailer is not None:
        tailer.join_briefly(timeout=0.35)
        logs = tailer.tail(limit=40)
        if logs:
            parts.append("  --- 后端子进程尾部日志 ---")
            parts.extend(f"  | {line}" for line in logs)
        else:
            parts.append("  （后端子进程尚未产生任何 stdout/stderr 输出，可能正处于冷启动或被安全软件/沙箱阻塞）")
    return "\n".join(parts)


def wait_for_health(
    base_url: str,
    proc: subprocess.Popen[bytes],
    tailer: _ProcessLogTailer | None = None,
    timeout_sec: float = DEFAULT_HEALTH_TIMEOUT,
    poll_interval: float = 0.12,
) -> tuple[dict[str, Any], float]:
    """轮询 `/api/health` 直到就绪，返回 (health_json, elapsed_sec)。"""
    start = time.perf_counter()
    deadline = start + timeout_sec
    last_error: str | None = None
    while time.perf_counter() < deadline:
        if proc.poll() is not None:
            raise RuntimeError(
                _format_failure_diagnostics(
                    f"后端进程提前退出（exit_code={proc.returncode}）。",
                    tailer,
                    last_error,
                )
            )
        health, err = fetch_health(base_url, timeout=0.8)
        if health is not None:
            return health, time.perf_counter() - start
        if err:
            last_error = err
        time.sleep(poll_interval)
    raise TimeoutError(
        _format_failure_diagnostics(
            f"等待 {base_url}/api/health 就绪超时（>{timeout_sec:.1f}s）。",
            tailer,
            last_error,
        )
    )


def _load_dotenv_if_present(env: dict[str, str]) -> None:
    """轻量加载项目根目录 `.env`（不覆盖系统已显式设置的环境变量）。"""
    dotenv_path = PROJECT_ROOT / ".env"
    if not dotenv_path.is_file():
        return
    try:
        for raw_line in dotenv_path.read_text(encoding="utf-8").splitlines():
            line = raw_line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, value = line.split("=", 1)
            key = key.strip()
            value = value.strip().strip('"').strip("'")
            if key and key not in env and value:
                env[key] = value
    except OSError:
        pass


def _append_no_proxy_localhost(env: dict[str, str]) -> None:
    """确保子进程及本地工具不对 127.0.0.1 / localhost 走代理。"""
    for key in ("NO_PROXY", "no_proxy"):
        existing = env.get(key, "")
        items = [x.strip() for x in existing.split(",") if x.strip()]
        for local_host in ("127.0.0.1", "localhost"):
            if local_host not in items:
                items.append(local_host)
        env[key] = ",".join(items)


def print_banner(
    url: str,
    health: dict[str, Any],
    boot_elapsed: float,
    pdf_libs: list[str],
    no_browser: bool,
) -> None:
    """打印黑客松现场一目了然的彩色启动状态横幅与双模式说明。"""
    default_mode = str(health.get("default_mode", "DEMO_FALLBACK")).upper()
    live_available = bool(health.get("live_available", default_mode == "LIVE"))
    providers = health.get("providers") or []

    mode_badge = (
        f"{Ansi.GREEN}{Ansi.BOLD}● LIVE 云端实时推理就绪{Ansi.RESET}"
        if live_available
        else f"{Ansi.MAGENTA}{Ansi.BOLD}● OFFLINE 高保真离线缓存模式（断网零翻车）{Ansi.RESET}"
    )

    line = f"{Ansi.CYAN}{'=' * 74}{Ansi.RESET}"
    print()
    print(line)
    print(
        f"  {Ansi.CYAN}{Ansi.BOLD}🚀 Paper2Bench 科研 Agent 工作台 — 已极速启动{Ansi.RESET}"
        f"  {Ansi.DIM}(就绪耗时 {boot_elapsed:.2f}s){Ansi.RESET}"
    )
    print(line)
    print(f"  {Ansi.BOLD}工作台地址 :{Ansi.RESET} {Ansi.GREEN}{Ansi.BOLD}{url}{Ansi.RESET}")
    print(f"  {Ansi.BOLD}API 文档   :{Ansi.RESET} {url}/docs")
    print(f"  {Ansi.BOLD}当前模式   :{Ansi.RESET} {mode_badge}")
    print(
        f"  {Ansi.BOLD}PDF 解析栈 :{Ansi.RESET} "
        + (", ".join(pdf_libs) if pdf_libs else "仅支持 Markdown / TXT（未检测到 PDF 库）")
    )
    print(f"  {Ansi.BOLD}主办方引擎 :{Ansi.RESET}")
    if providers:
        for p in providers:
            pid = p.get("id", "unknown")
            label = p.get("label") or p.get("name") or pid
            model_name = p.get("model_name") or p.get("model") or "-"
            configured = bool(p.get("configured", False))
            status_txt = (
                f"{Ansi.GREEN}LIVE READY{Ansi.RESET}"
                if configured
                else f"{Ansi.YELLOW}STANDBY (DEMO_FALLBACK){Ansi.RESET}"
            )
            print(f"    • {label} ({pid}) | 模型: {model_name} | 状态: {status_txt}")
    else:
        print("    • 阿里云百炼 Qwen / 魔搭 ModelScope / OpenAI 兼容接口")

    print(f"{Ansi.CYAN}{'-' * 74}{Ansi.RESET}")
    print(f"  {Ansi.BOLD}双模式零翻车说明：{Ansi.RESET}")
    print("    1) 🟢 LIVE 模式    ：配置 DASHSCOPE_API_KEY / MODELSCOPE_API_KEY / OPENAI_API_KEY")
    print("                         后实时调用大模型流式解构；断网或超时自动降级。")
    print("    2) 🟣 OFFLINE 模式 ：无需外网与 Key，高保真 4-Agent 流式回放 + 本地向量检索")
    print("                         + 本地受限 Python 沙箱 100% 真实运行代码并生成图表！")
    print(f"{Ansi.CYAN}{'-' * 74}{Ansi.RESET}")
    if no_browser:
        print(f"  {Ansi.DIM}已启用 --no-browser，跳过自动弹窗；按 Ctrl+C 优雅停止服务。{Ansi.RESET}")
    else:
        print(f"  {Ansi.DIM}正在为您打开默认浏览器……按 Ctrl+C 优雅停止服务。{Ansi.RESET}")
    print(line)
    print(flush=True)


def build_arg_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Paper2Bench 48h 黑客松极简一键启动器"
    )
    parser.add_argument(
        "--host",
        default=DEFAULT_HOST,
        help=f"监听主机地址（默认 {DEFAULT_HOST}）",
    )
    parser.add_argument(
        "--port",
        type=int,
        default=DEFAULT_PORT,
        help=f"首选监听端口，被占用时自动顺延（默认 {DEFAULT_PORT}）",
    )
    parser.add_argument(
        "--strict-port",
        action="store_true",
        help="强制使用 --port 指定端口，若被占用则直接报错退出",
    )
    parser.add_argument(
        "--no-browser",
        action="store_true",
        help="不自动弹出系统浏览器（适合自动化测试、CI 与无头环境）",
    )
    parser.add_argument(
        "--health-timeout",
        type=float,
        default=DEFAULT_HEALTH_TIMEOUT,
        help=f"等待 /api/health 就绪的最长秒数（默认 {DEFAULT_HEALTH_TIMEOUT:.1f}）",
    )
    parser.add_argument(
        "--check-only",
        action="store_true",
        help="启动并验证 /api/health 就绪后立即优雅退出（适合快速自检）",
    )
    parser.add_argument(
        "--log-level",
        default="warning",
        choices=["critical", "error", "warning", "info", "debug"],
        help="Uvicorn 日志级别（默认 warning，保持现场终端整洁）",
    )
    return parser


def terminate_process(proc: subprocess.Popen[bytes]) -> None:
    """优雅终止后端 uvicorn 子进程。"""
    if proc.poll() is not None:
        return
    try:
        proc.terminate()
        proc.wait(timeout=4.0)
    except subprocess.TimeoutExpired:
        proc.kill()
        proc.wait(timeout=2.0)
    except Exception:
        pass


def main(argv: list[str] | None = None) -> int:
    _enable_windows_ansi()
    args = build_arg_parser().parse_args(argv)

    # 1. 依赖检测
    missing_required, pdf_libs = check_dependencies()
    if missing_required:
        print(
            f"{Ansi.RED}[Paper2Bench] 缺少必要依赖: {', '.join(missing_required)}{Ansi.RESET}",
            file=sys.stderr,
        )
        print(
            f"请先执行: {sys.executable} -m pip install {' '.join(missing_required)}",
            file=sys.stderr,
        )
        return 1

    # 2. 检查后端入口文件（无论从父目录还是项目内调用均精确定位 PROJECT_ROOT）
    backend_app_file = PROJECT_ROOT / "backend" / "app.py"
    if not backend_app_file.is_file():
        print(
            f"{Ansi.RED}[Paper2Bench] 未找到后端主入口: {backend_app_file}{Ansi.RESET}",
            file=sys.stderr,
        )
        return 1

    # 3. 寻找可用端口
    bind_host = args.host
    probe_host = "127.0.0.1" if bind_host in {"0.0.0.0", "::", ""} else bind_host
    if args.strict_port:
        if not is_port_available(bind_host, args.port):
            print(
                f"{Ansi.RED}[Paper2Bench] 端口 {bind_host}:{args.port} 已被占用。{Ansi.RESET}",
                file=sys.stderr,
            )
            return 1
        port = args.port
    else:
        try:
            port = find_available_port(bind_host, args.port)
        except RuntimeError as exc:
            print(f"{Ansi.RED}[Paper2Bench] {exc}{Ansi.RESET}", file=sys.stderr)
            return 1
        if port != args.port:
            print(
                f"{Ansi.YELLOW}[Paper2Bench] 端口 {args.port} 已被占用，自动切换至空闲端口 {port}。{Ansi.RESET}"
            )

    base_url = f"http://{probe_host}:{port}"

    # 4. 构造运行环境并启动 Uvicorn（捕获合并输出防止黑盒超时）
    env = os.environ.copy()
    _load_dotenv_if_present(env)
    _append_no_proxy_localhost(env)
    env["PYTHONUTF8"] = "1"
    env["PYTHONUNBUFFERED"] = "1"
    env.setdefault("MPLBACKEND", "Agg")
    existing_pythonpath = env.get("PYTHONPATH", "")
    env["PYTHONPATH"] = (
        f"{PROJECT_ROOT}{os.pathsep}{existing_pythonpath}"
        if existing_pythonpath
        else str(PROJECT_ROOT)
    )

    cmd = [
        sys.executable,
        "-m",
        "uvicorn",
        "backend.app:app",
        "--host",
        bind_host,
        "--port",
        str(port),
        "--log-level",
        args.log_level,
    ]

    proc = subprocess.Popen(
        cmd,
        cwd=str(PROJECT_ROOT),
        env=env,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
    )
    tailer = _ProcessLogTailer(proc.stdout)

    def _handle_signal(_signum: int, _frame: Any) -> None:
        terminate_process(proc)
        raise SystemExit(0)

    for sig_name in ("SIGINT", "SIGTERM"):
        sig = getattr(signal, sig_name, None)
        if sig is not None:
            try:
                signal.signal(sig, _handle_signal)
            except Exception:
                pass

    try:
        health, boot_elapsed = wait_for_health(
            base_url=base_url,
            proc=proc,
            tailer=tailer,
            timeout_sec=args.health_timeout,
        )
        print_banner(
            url=base_url,
            health=health,
            boot_elapsed=boot_elapsed,
            pdf_libs=pdf_libs,
            no_browser=args.no_browser,
        )

        if args.check_only:
            print(f"{Ansi.GREEN}[Paper2Bench] --check-only 健康检查通过，正在关闭测试进程。{Ansi.RESET}")
            terminate_process(proc)
            return 0

        tailer.enable_console_forwarding()

        if not args.no_browser:
            try:
                webbrowser.open(base_url, new=2)
            except Exception as exc:
                print(
                    f"{Ansi.YELLOW}[Paper2Bench] 自动打开浏览器失败（请手动访问 {base_url}）：{exc}{Ansi.RESET}"
                )

        # 持续前台守护，直至收到 Ctrl+C 或子进程退出
        return proc.wait()
    except KeyboardInterrupt:
        print(f"\n{Ansi.YELLOW}[Paper2Bench] 收到停止信号，正在优雅关闭服务…{Ansi.RESET}")
        return 0
    except Exception as exc:
        print(f"{Ansi.RED}[Paper2Bench] 启动失败: {exc}{Ansi.RESET}", file=sys.stderr)
        return 1
    finally:
        terminate_process(proc)


if __name__ == "__main__":
    raise SystemExit(main())
