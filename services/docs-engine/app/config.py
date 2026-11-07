"""Runtime settings, all from the environment (see README "Configuration")."""

import os


def _float(name: str, default: float) -> float:
    raw = os.environ.get(name, "").strip()
    try:
        return float(raw) if raw else default
    except ValueError:
        return default


def _int(name: str, default: int) -> int:
    return int(_float(name, float(default)))


def available_cpus() -> int:
    """CPUs this container may use: the cgroup v2 quota when one is set."""
    try:
        with open("/sys/fs/cgroup/cpu.max", encoding="ascii") as fh:
            quota, period = fh.read().split()[:2]
        if quota != "max":
            return max(1, int(int(quota) / int(period) + 0.5))
    except (OSError, ValueError):
        pass
    try:
        return max(1, len(os.sched_getaffinity(0)))
    except (AttributeError, OSError):
        return max(1, os.cpu_count() or 1)


PORT = _int("PORT", 8080)
HOST = os.environ.get("HOST", "0.0.0.0")
LOG_LEVEL = os.environ.get("DOCS_ENGINE_LOG_LEVEL", "info").lower()

# One document per worker process at a time; workers are separate processes
# because MuPDF must not be driven from several threads of one process.
WORKERS = _int("DOCS_ENGINE_WORKERS", 0) or available_cpus()
JOBS_PER_WORKER = _int("DOCS_ENGINE_JOBS_PER_WORKER", 200)

MAX_INPUT_BYTES = int(_float("DOCS_ENGINE_MAX_INPUT_MB", 25.0) * 1024 * 1024)
# A JSON body carries base64 (4/3 of the file) plus the plan.
MAX_BODY_BYTES = int(MAX_INPUT_BYTES * 4 / 3) + 4 * 1024 * 1024
MAX_PAGES = _int("DOCS_ENGINE_MAX_PAGES", 80)
INLINE_PREVIEW_MAX_BYTES = _int("DOCS_ENGINE_INLINE_PREVIEW_MAX_BYTES", 300 * 1024)

JOB_TIMEOUT_S = _float("DOCS_ENGINE_JOB_TIMEOUT_S", 240.0)
SOFFICE_TIMEOUT_S = _float("DOCS_ENGINE_SOFFICE_TIMEOUT_S", 120.0)
FETCH_TIMEOUT_S = _float("DOCS_ENGINE_FETCH_TIMEOUT_S", 60.0)

# Comma-separated host suffixes accepted for input_url/output_put_url, e.g.
# ".amazonaws.com". Empty means any http(s) host except link-local ones.
ALLOWED_URL_HOSTS = [
    h.strip().lower() for h in os.environ.get("DOCS_ENGINE_ALLOWED_URL_HOSTS", "").split(",") if h.strip()
]

# Optional shared secret. When set, every /v1 call must send it in the
# X-Docs-Engine-Token header.
API_TOKEN = os.environ.get("DOCS_ENGINE_TOKEN", "").strip()

LO_PROFILE_TEMPLATE = os.environ.get("DOCS_ENGINE_LO_PROFILE_TEMPLATE", "").strip()
SOFFICE_BIN = os.environ.get("DOCS_ENGINE_SOFFICE", "soffice")
QPDF_BIN = os.environ.get("DOCS_ENGINE_QPDF", "qpdf")
