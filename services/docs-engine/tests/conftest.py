import base64
import os
import shutil
from pathlib import Path

import pytest

os.environ.setdefault("DOCS_ENGINE_INLINE_JOBS", "1")

FIXTURES = Path(__file__).parent / "fixtures"
CORPUS = Path(os.environ.get(
    "DOCS_ENGINE_CORPUS",
    "/Users/tomergal/.copilot/session-state/2193d997-f1b0-4812-8de4-85f20388eef0/files/btl/corpus/files",
))

needs_soffice = pytest.mark.skipif(shutil.which("soffice") is None, reason="LibreOffice not installed")


def fixture_bytes(name: str) -> bytes:
    return (FIXTURES / name).read_bytes()


def b64(data: bytes) -> str:
    return base64.b64encode(data).decode("ascii")


def corpus_file(basename_suffix: str) -> Path | None:
    if not CORPUS.is_dir():
        return None
    for p in CORPUS.iterdir():
        if p.name.endswith("__" + basename_suffix):
            return p
    return None


@pytest.fixture(scope="session")
def client():
    from fastapi.testclient import TestClient

    from app.main import app

    with TestClient(app) as c:
        yield c
