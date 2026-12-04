# Paper2Bench Companion Python AST Sandbox (Optional Local Engine)

> **Note:** The primary **Paper2Bench Open Agentic Website** at the repository root is **100% static and browser-native** — it requires no backend server, no Python runtime, and no build step to run on GitHub Pages or any static host.

This folder archives the optional **local Python AST-sandboxed research execution engine** for power users and ML researchers who want to go beyond in-browser numerical experiments and run:

- **AST-Whitelisted Python Sandbox (`backend/executor.py`)**: Executes custom NumPy / Matplotlib scientific reproduction scripts with strict import/AST safety checks and timeout isolation.
- **Native PDF Paper Parser (`backend/parser.py`)**: Extracts structured sections and equations from full-length academic PDFs via `pymupdf` / `pypdf` / `pdfplumber`.
- **Hybrid Local Vector RAG (`backend/providers/local_vector.py`)**: Pure-NumPy dense + lexical hybrid retrieval across arbitrary paper corpora.
- **FastAPI + SSE Multi-Agent Pipeline (`backend/app.py`, `backend/pipeline.py`)**: Optional local REST/SSE server supporting OpenAI-compatible, DashScope, and ModelScope endpoints.

## Independent Local Launch

This package is fully self-contained and never interferes with root static hosting.

```bash
cd companion-python-sandbox
pip install -r requirements.txt
cp .env.example .env   # Optional: leave blank for zero-key offline/fallback mode
python one_click_launch.py --no-browser
```

To run a quick health verification without starting a long-lived daemon:

```bash
python one_click_launch.py --check-only --no-browser
```

Default local endpoint: `http://127.0.0.1:8765/api/health` (OpenAPI docs at `/docs`).
