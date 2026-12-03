#!/usr/bin/env bash
#
# CI guard: every "<step> (retry)" step in the production deploy must be a
# byte-for-byte re-run of the step it retries.
#
# `.github/workflows/deploy-prod.yml` wraps each image build in one bounded
# retry, because a transient ECR push timeout used to fail the entire
# production deploy. GitHub Actions has no step-level retry and does not
# support YAML anchors in workflows, so the retry is a literal copy of the
# primary step.
#
# That copy is the hazard this guard exists for: if someone edits a build-arg,
# a tag or a cache scope on the primary and forgets the retry, the pipeline
# still goes green — and on the day a push flakes, production silently ships an
# image built from different inputs. Drift here is worse than the flake it
# protects against, so it has to be mechanically enforced.
#
# Exits 0 if every retry matches its primary, non-zero otherwise.

set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

WORKFLOW=".github/workflows/deploy-prod.yml"

if [ ! -f "$WORKFLOW" ]; then
  echo "check-deploy-retries: FAIL — $WORKFLOW not found." >&2
  exit 1
fi

python3 - "$WORKFLOW" <<'PY'
import re
import sys

path = sys.argv[1]
lines = open(path, encoding="utf-8").read().splitlines()

STEP_RE = re.compile(r"^(\s*)- name: (.+)$")

# Collect every step as (name, indent, body_lines). A step runs from its
# `- name:` line until the next list item at the same indent or any dedent.
steps = []
for i, line in enumerate(lines):
    m = STEP_RE.match(line)
    if not m:
        continue
    indent, name = m.group(1), m.group(2).strip()
    body = []
    for nxt in lines[i + 1:]:
        if not nxt.strip():
            body.append(nxt)
            continue
        lead = len(nxt) - len(nxt.lstrip())
        if lead < len(indent) or (lead == len(indent) and nxt.lstrip().startswith("- ")):
            break
        body.append(nxt)
    steps.append((name, body))

by_name = {}
for name, body in steps:
    by_name.setdefault(name, []).append(body)


def normalise(body):
    """Strip everything a retry is *expected* to differ in.

    `id:` exists only on the primary (the retry keys its `if:` off it),
    `continue-on-error:` marks the primary as non-fatal, and `if:` gates the
    retry. Comments and blank lines carry no build semantics. What remains is
    the part that must match: `uses:` and the whole `with:` block.
    """
    out = []
    for raw in body:
        stripped = raw.strip()
        if not stripped or stripped.startswith("#"):
            continue
        if re.match(r"^(id|continue-on-error|if):", stripped):
            continue
        out.append(raw.rstrip())
    return out


failures = []
retries = [name for name, _ in steps if name.endswith("(retry)")]

if not retries:
    print("check-deploy-retries: FAIL — no '(retry)' steps found; the deploy "
          "retry hardening appears to have been removed.", file=sys.stderr)
    sys.exit(1)

for retry_name in retries:
    primary_name = retry_name[: -len(" (retry)")].strip()
    if primary_name not in by_name:
        failures.append(
            f"{retry_name}: no primary step named '{primary_name}'"
        )
        continue
    if len(by_name[retry_name]) != 1 or len(by_name[primary_name]) != 1:
        failures.append(f"{retry_name}: step names must be unique in {path}")
        continue

    primary = normalise(by_name[primary_name][0])
    retry = normalise(by_name[retry_name][0])
    if primary != retry:
        diff = []
        for line in primary:
            if line not in retry:
                diff.append(f"      only in primary: {line.strip()}")
        for line in retry:
            if line not in primary:
                diff.append(f"      only in retry:   {line.strip()}")
        failures.append(
            f"{retry_name}: drifted from '{primary_name}'\n" + "\n".join(diff)
        )

if failures:
    print("check-deploy-retries: FAIL — retry steps must be identical to the "
          "step they retry.", file=sys.stderr)
    for f in failures:
        print(f"  - {f}", file=sys.stderr)
    print(
        "\nA retry that differs from its primary means a flaked deploy ships a "
        "differently-built image.\nCopy the primary step's `uses:` and `with:` "
        "blocks verbatim into the retry.",
        file=sys.stderr,
    )
    sys.exit(1)

print(f"check-deploy-retries: OK — {len(retries)} retry step(s) match their primary.")
PY
