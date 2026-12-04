"""受限本地 Python 沙箱执行器（AST 静态审计 + 隔离 `-I` 子进程）。

严格对齐 `docs/api_contract.md` 第 3.5 节契约：
1. 第一道防线 — AST 静态安全审计（白名单导入、禁止危险内置与双下划线属性逃逸）
2. 第二道防线 — 独立子进程 `subprocess.run([sys.executable, "-I", ...])` 隔离执行，
   运行时二次拦截 `__import__`、强制 `MPLBACKEND=Agg`、复用持久化字体缓存实现 ~1.2s 极速出图、
   自动捕获所有 Matplotlib Figure 转为 `data:image/png;base64,...`
3. 兼容解析 `[PASS]/[FAIL]` 断言行、`METRIC: key=value` 与 `__PAPER2BENCH_RESULT__=<json>` 汇总行
"""

from __future__ import annotations

import ast
import json
import os
import re
import subprocess
import sys
import tempfile
import time
from typing import Any, Dict, List, Tuple


MAX_CODE_BYTES = 50_000
MAX_STDOUT_CHARS = 28_000
MAX_STDERR_CHARS = 12_000
MAX_CHARTS = 4

# 进程级复用 Matplotlib 字体缓存目录，避免每次子进程重新扫描系统字体耗时 3s+
_SHARED_MPL_CACHE_DIR = os.path.join(tempfile.gettempdir(), "paper2bench_mpl_cache")
os.makedirs(_SHARED_MPL_CACHE_DIR, exist_ok=True)

ALLOWED_MODULES = {
    "math",
    "cmath",
    "random",
    "statistics",
    "time",
    "json",
    "io",
    "base64",
    "collections",
    "itertools",
    "functools",
    "typing",
    "dataclasses",
    "numpy",
    "matplotlib",
    "matplotlib.pyplot",
    "matplotlib.gridspec",
    "matplotlib.patches",
    "matplotlib.colors",
}

ALLOWED_IMPORTS_PUBLIC = [
    "math",
    "cmath",
    "random",
    "statistics",
    "json",
    "time",
    "io",
    "base64",
    "collections",
    "itertools",
    "functools",
    "dataclasses",
    "typing",
    "numpy",
    "matplotlib",
    "matplotlib.pyplot",
    "matplotlib.gridspec",
]

FORBIDDEN_CALLS = {
    "open",
    "eval",
    "exec",
    "compile",
    "__import__",
    "globals",
    "locals",
    "vars",
    "dir",
    "getattr",
    "setattr",
    "delattr",
    "hasattr",
    "breakpoint",
    "input",
    "memoryview",
    "help",
    "exit",
    "quit",
    "type",
    "object",
}

FORBIDDEN_MODULES_EXPLICIT = {
    "os",
    "sys",
    "subprocess",
    "socket",
    "shutil",
    "pathlib",
    "requests",
    "httpx",
    "urllib",
    "http",
    "ftplib",
    "smtplib",
    "telnetlib",
    "importlib",
    "ctypes",
    "builtins",
    "pickle",
    "marshal",
    "shelve",
    "multiprocessing",
    "threading",
    "signal",
    "resource",
    "glob",
    "tempfile",
    "inspect",
    "gc",
    "code",
    "pty",
    "fcntl",
    "winreg",
    "msvcrt",
    "webbrowser",
}

PASS_FAIL_RE = re.compile(r"^\s*\[(PASS|FAIL)\]\s+([^\(|:\n]+?)(?:\s*\(([^)]*)\))?(?:\s*[|:]\s*(.*))?$")
METRIC_RE = re.compile(r"^\s*METRIC:\s*([A-Za-z0-9_\-\.]+)\s*=\s*(.+?)\s*$")
RESULT_PREFIX = "__PAPER2BENCH_RESULT__="


def _is_module_allowed(mod_name: str) -> bool:
    if not mod_name:
        return False
    if mod_name in ALLOWED_MODULES:
        return True
    root = mod_name.split(".")[0]
    if root in FORBIDDEN_MODULES_EXPLICIT:
        return False
    if root == "numpy":
        return mod_name in {"numpy", "numpy.linalg", "numpy.random", "numpy.fft"}
    if root == "matplotlib":
        return mod_name in ALLOWED_MODULES
    return False


def audit_code_ast(code: str) -> Dict[str, Any]:
    """对提交的 Python 代码执行 AST 静态安全审计。"""
    blocked_reasons: List[str] = []
    imports_detected: List[str] = []

    def _make_audit(passed: bool, ast_nodes: int) -> Dict[str, Any]:
        return {
            "passed": passed,
            "ast_checked": True,
            "blocked_reasons": blocked_reasons,
            "violations": blocked_reasons,  # 兼容别名
            "allowed_imports": list(ALLOWED_IMPORTS_PUBLIC),
            "imports_detected": imports_detected,
            "sandbox_mode": "ast_whitelist_isolated_subprocess",
            "ast_nodes": ast_nodes,
        }

    if not code or not code.strip():
        blocked_reasons.append("提交的代码为空，无法执行。")
        return _make_audit(False, 0)

    if len(code.encode("utf-8", errors="ignore")) > MAX_CODE_BYTES:
        blocked_reasons.append(f"代码体积超出安全限制（最大 {MAX_CODE_BYTES} 字节）。")
        return _make_audit(False, 0)

    try:
        tree = ast.parse(code)
    except SyntaxError as exc:
        blocked_reasons.append(f"Python 语法错误 (第 {exc.lineno} 行): {exc.msg}")
        return _make_audit(False, 0)

    node_count = 0
    for node in ast.walk(tree):
        node_count += 1

        if isinstance(node, ast.Import):
            for alias in node.names:
                mod = alias.name
                if mod not in imports_detected:
                    imports_detected.append(mod)
                if not _is_module_allowed(mod):
                    blocked_reasons.append(f"禁止导入危险/非白名单模块: {mod} (第 {node.lineno} 行)")

        elif isinstance(node, ast.ImportFrom):
            mod = node.module or ""
            if node.level and node.level > 0:
                blocked_reasons.append(f"禁止相对导入 (第 {node.lineno} 行)")
                continue
            if mod not in imports_detected:
                imports_detected.append(mod)
            if not _is_module_allowed(mod):
                blocked_reasons.append(f"禁止导入危险/非白名单模块: {mod} (第 {node.lineno} 行)")
            for alias in node.names:
                if alias.name.startswith("__"):
                    blocked_reasons.append(f"禁止导入双下划线内部符号: {alias.name} (第 {node.lineno} 行)")

        elif isinstance(node, ast.Call):
            if isinstance(node.func, ast.Name) and node.func.id in FORBIDDEN_CALLS:
                blocked_reasons.append(f"禁止调用危险内置函数: {node.func.id} (第 {node.lineno} 行)")
            elif isinstance(node.func, ast.Attribute) and node.func.attr in {
                "system",
                "popen",
                "Popen",
                "spawn",
                "fork",
                "remove",
                "unlink",
                "rmdir",
                "tofile",
                "fromfile",
                "savefig",
                "imsave",
            }:
                blocked_reasons.append(f"禁止调用危险文件/系统方法: .{node.func.attr}() (第 {node.lineno} 行)")

        elif isinstance(node, ast.Attribute):
            if node.attr.startswith("__"):
                blocked_reasons.append(f"禁止访问双下划线内部属性: .{node.attr} (第 {node.lineno} 行)")

        elif isinstance(node, ast.Name):
            if node.id.startswith("__") and node.id not in {"__name__"}:
                blocked_reasons.append(f"禁止访问内部保留标识符: {node.id} (第 {node.lineno} 行)")

    return _make_audit(len(blocked_reasons) == 0, node_count)


def _parse_stdout_structured(stdout: str) -> Tuple[str, List[Dict[str, Any]], Dict[str, Any]]:
    """解析 [PASS]/[FAIL]、METRIC 与 __PAPER2BENCH_RESULT__ 汇总行，返回 (clean_stdout, tests, metrics)。"""
    cleaned_lines: List[str] = []
    parsed_tests: List[Dict[str, Any]] = []
    parsed_metrics: Dict[str, Any] = {}
    json_tests: Optional[List[Dict[str, Any]]] = None
    json_metrics: Optional[Dict[str, Any]] = None

    for line in stdout.splitlines():
        if line.strip().startswith(RESULT_PREFIX):
            raw_json = line.strip()[len(RESULT_PREFIX):]
            try:
                payload = json.loads(raw_json)
                if isinstance(payload, dict):
                    if isinstance(payload.get("metrics"), dict):
                        json_metrics = payload["metrics"]
                    if isinstance(payload.get("tests"), list):
                        json_tests = payload["tests"]
                continue
            except json.JSONDecodeError:
                pass

        cleaned_lines.append(line)

        m_test = PASS_FAIL_RE.match(line)
        if m_test:
            status_tag = m_test.group(1)
            name = m_test.group(2).strip()
            paren_info = (m_test.group(3) or "").strip()
            detail = (m_test.group(4) or "").strip()
            actual = paren_info
            expected = ""
            if " vs " in paren_info:
                parts = paren_info.split(" vs ", 1)
                actual, expected = parts[0].strip(), parts[1].strip()
            parsed_tests.append(
                {
                    "name": name,
                    "passed": status_tag == "PASS",
                    "actual": actual or ("PASS" if status_tag == "PASS" else "FAIL"),
                    "expected": expected or "PASS",
                    "detail": detail or paren_info or name,
                }
            )
            continue

        m_metric = METRIC_RE.match(line)
        if m_metric:
            key = m_metric.group(1).strip()
            val_str = m_metric.group(2).strip()
            try:
                if val_str.isdigit() or (val_str.startswith("-") and val_str[1:].isdigit()):
                    parsed_metrics[key] = int(val_str)
                else:
                    parsed_metrics[key] = float(val_str)
            except ValueError:
                parsed_metrics[key] = val_str

    final_metrics = dict(parsed_metrics)
    if json_metrics:
        final_metrics.update(json_metrics)

    final_tests = parsed_tests
    if json_tests:
        normalized: List[Dict[str, Any]] = []
        for item in json_tests:
            if not isinstance(item, dict):
                continue
            normalized.append(
                {
                    "name": str(item.get("name", "unnamed_test")),
                    "passed": bool(item.get("passed", False)),
                    "actual": str(item.get("actual", "")),
                    "expected": str(item.get("expected", "")),
                    "detail": str(item.get("detail", "")),
                }
            )
        if normalized:
            final_tests = normalized

    return "\n".join(cleaned_lines), final_tests, final_metrics


_SANDBOX_WRAPPER_TEMPLATE = r'''
import base64
import builtins as _py_builtins
import io
import json
import sys
import traceback

RESULT_PATH = sys.argv[1]
CODE_PATH = sys.argv[2]

ALLOWED_ROOT_MODULES = {
    "math", "cmath", "random", "statistics", "time", "json", "io", "base64",
    "collections", "itertools", "functools", "typing", "dataclasses",
    "numpy", "matplotlib",
}

def _safe_import(name, globals=None, locals=None, fromlist=(), level=0):
    if level != 0:
        raise ImportError("Relative imports are disabled in Paper2Bench sandbox")
    root = name.split(".", 1)[0]
    if root not in ALLOWED_ROOT_MODULES:
        raise ImportError(f"Module '{name}' is blocked by Paper2Bench sandbox policy")
    return _py_builtins.__import__(name, globals, locals, fromlist, level)

SAFE_BUILTIN_NAMES = (
    "abs", "all", "any", "ascii", "bin", "bool", "bytearray", "bytes",
    "callable", "chr", "complex", "dict", "divmod", "enumerate", "filter",
    "float", "format", "frozenset", "hash", "hex", "int", "isinstance",
    "issubclass", "iter", "len", "list", "map", "max", "min", "next",
    "oct", "ord", "pow", "print", "range", "repr", "reversed", "round",
    "set", "slice", "sorted", "str", "sum", "tuple", "zip",
    "Exception", "ValueError", "TypeError", "RuntimeError", "AssertionError",
    "IndexError", "KeyError", "ZeroDivisionError", "StopIteration",
    "True", "False", "None",
)

safe_builtins = {name: getattr(_py_builtins, name) for name in SAFE_BUILTIN_NAMES if hasattr(_py_builtins, name)}
safe_builtins["__import__"] = _safe_import

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt

plt.rcParams.update({
    "figure.facecolor": "#070b14",
    "axes.facecolor": "#0d1322",
    "axes.edgecolor": "#1e293b",
    "axes.labelcolor": "#cbd5e1",
    "xtick.color": "#cbd5e1",
    "ytick.color": "#cbd5e1",
    "text.color": "#f8fafc",
    "grid.color": "#1e293b",
    "legend.facecolor": "#070b14",
    "legend.edgecolor": "#334155",
})
plt.show = lambda *args, **kwargs: None

with open(CODE_PATH, "r", encoding="utf-8") as f:
    user_code = f.read()

stdout_buf = io.StringIO()
stderr_buf = io.StringIO()
orig_stdout, orig_stderr = sys.stdout, sys.stderr
sys.stdout, sys.stderr = stdout_buf, stderr_buf

exit_code = 0
charts = []

try:
    safe_globals = {
        "__builtins__": safe_builtins,
        "__name__": "__main__",
    }
    compiled = compile(user_code, "<paper2bench_sandbox>", "exec")
    exec(compiled, safe_globals, safe_globals)

    for fig_num in plt.get_fignums()[:4]:
        fig = plt.figure(fig_num)
        buf = io.BytesIO()
        fig.savefig(
            buf,
            format="png",
            dpi=130,
            bbox_inches="tight",
            facecolor=fig.get_facecolor(),
        )
        b64 = base64.b64encode(buf.getvalue()).decode("ascii")
        charts.append(f"data:image/png;base64,{b64}")
        buf.close()
    plt.close("all")
except Exception:
    exit_code = 1
    traceback.print_exc(file=stderr_buf)
finally:
    sys.stdout, sys.stderr = orig_stdout, orig_stderr

payload = {
    "exit_code": exit_code,
    "stdout": stdout_buf.getvalue(),
    "stderr": stderr_buf.getvalue(),
    "charts_base64": charts,
}

with open(RESULT_PATH, "w", encoding="utf-8") as out_f:
    json.dump(payload, out_f, ensure_ascii=False)
'''


def execute_python_sandbox(
    code: str,
    timeout_sec: float = 12.0,
) -> Dict[str, Any]:
    """在 AST 静态审计 + 隔离 `-I` 子进程中安全执行 Python 复现代码。"""
    t0 = time.perf_counter()
    timeout_sec = max(1.0, min(float(timeout_sec or 12.0), 20.0))

    audit = audit_code_ast(code)
    if not audit["passed"]:
        duration_ms = int((time.perf_counter() - t0) * 1000)
        violation_text = "Sandbox Security Violation: " + "；".join(audit["blocked_reasons"])
        return {
            "ok": False,
            "exit_code": -1,
            "stdout": "",
            "stderr": violation_text,
            "duration_ms": duration_ms,
            "metrics": {},
            "tests": [],
            "charts_base64": [],
            "security_audit": audit,
        }

    with tempfile.TemporaryDirectory(prefix="p2b_sandbox_") as tmp_dir:
        wrapper_path = os.path.join(tmp_dir, "runner.py")
        code_path = os.path.join(tmp_dir, "experiment.py")
        result_path = os.path.join(tmp_dir, "result.json")

        with open(wrapper_path, "w", encoding="utf-8") as wf:
            wf.write(_SANDBOX_WRAPPER_TEMPLATE)
        with open(code_path, "w", encoding="utf-8") as cf:
            cf.write(code)

        env = os.environ.copy()
        env["MPLBACKEND"] = "Agg"
        env["PYTHONIOENCODING"] = "utf-8"
        # 复用进程级持久化字体缓存目录，将单次沙箱执行加速至 ~1.0-1.5s
        env["MPLCONFIGDIR"] = _SHARED_MPL_CACHE_DIR

        try:
            proc = subprocess.run(
                [sys.executable, "-I", wrapper_path, result_path, code_path],
                cwd=tmp_dir,
                env=env,
                capture_output=True,
                text=True,
                timeout=timeout_sec,
            )
        except subprocess.TimeoutExpired:
            duration_ms = int((time.perf_counter() - t0) * 1000)
            return {
                "ok": False,
                "exit_code": -1,
                "stdout": "",
                "stderr": f"Sandbox Timeout Violation: 代码执行超过 {timeout_sec:.1f}s 上限已被强制终止（SIGKILL）。",
                "duration_ms": duration_ms,
                "metrics": {},
                "tests": [],
                "charts_base64": [],
                "security_audit": audit,
            }

        duration_ms = int((time.perf_counter() - t0) * 1000)

        if os.path.exists(result_path):
            with open(result_path, "r", encoding="utf-8") as rf:
                res = json.load(rf)
            exit_code = int(res.get("exit_code", proc.returncode))
            raw_stdout = (res.get("stdout") or "")[:MAX_STDOUT_CHARS]
            stderr = (res.get("stderr") or "")[:MAX_STDERR_CHARS]
            charts = (res.get("charts_base64") or [])[:MAX_CHARTS]
        else:
            exit_code = proc.returncode if proc.returncode != 0 else 1
            raw_stdout = (proc.stdout or "")[:MAX_STDOUT_CHARS]
            stderr = (proc.stderr or "沙箱子进程未返回有效结果。")[:MAX_STDERR_CHARS]
            charts = []

    clean_stdout, tests, metrics = _parse_stdout_structured(raw_stdout)
    all_tests_passed = all(t["passed"] for t in tests) if tests else True
    ok = (exit_code == 0) and all_tests_passed and bool(audit["passed"])

    return {
        "ok": ok,
        "exit_code": exit_code,
        "stdout": clean_stdout,
        "stderr": stderr,
        "duration_ms": duration_ms,
        "metrics": metrics,
        "tests": tests,
        "charts_base64": charts,
        "security_audit": audit,
    }
