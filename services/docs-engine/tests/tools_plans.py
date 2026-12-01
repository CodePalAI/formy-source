"""The corpus plans of tools/run_corpus.py, for tests."""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "tools"))
from run_corpus import DEMO_PLAN, PLANS, STANDARD_PLAN  # noqa: E402,F401
