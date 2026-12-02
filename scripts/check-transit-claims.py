#!/usr/bin/env python3
"""Fail on unscoped "encrypted in transit" claims (FORMY-TLS-CLAIM-SCOPE).

TLS ends at the load balancer (infra/terraform/alb.tf, listener "https").
Behind it the ALB sends plain HTTP to the tasks, Redis runs without transit
encryption and Postgres connects with sslmode 'prefer'. So published copy may
say the data is encrypted between the browser and Formy, not "in transit"
without a limit. docs/security/information-security-policy.md section 5 has
the details.

The allowlist goes by file, matched text and exact count, not line numbers:
a changed count fails the run, so a new match cannot hide behind an old one.
"""

import re
import sys
from fnmatch import fnmatch
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]

INCLUDE = ("client/**", "docs/features/**", "docs/security/**", "docs/seo/briefs/**")
EXCLUDE = ("client/test/**",)
EXTENSIONS = {".cjs", ".html", ".js", ".json", ".md", ".mdx", ".mjs", ".ts", ".txt", ".vue"}
SKIP_DIRS = {"node_modules", ".nuxt", ".output", ".git", "dist", "coverage"}

HEBREW = (
    r"בהעברה\s+ובאחסון",
    r"(?:במעבר|בהעברה)\s+ובמנוחה",
    r"TLS[^\n]{0,20}במעבר",
    r"הצפנה\s+במעבר",
    r"(?:התעבורה|התקשורת)\s+מוצפנת",
    r"הצפנת\s+ה?(?:תעבורה|תקשורת)(?!\s+בין\s+הדפדפן)",
    r"TLS\s+והצפנה\s+במנוחה",
    r"הצפנה\s+בתעבורה",
    r"נשלחים\s+מוצפנים",
)
ENGLISH = (
    r"\bin\s+transit\b",
    r"\bcovers\s+transit\b",
    r"\btraffic\s+is\s+encrypted\b",
)
PATTERNS = [re.compile(p) for p in HEBREW] + [re.compile(p, re.IGNORECASE) for p in ENGLISH]

ALLOW = (
    # A general explainer of the term, with its English gloss.
    ("client/data/seo/blog-posts.js", "הצפנה במעבר", 5),
    ("client/data/seo/blog-posts.js", "in transit", 1),
    # True of the public listener; section 5 then describes what is behind it.
    ("docs/security/information-security-policy.md", "In transit", 1),
)

HINT = ("Scope the claim to the browser-to-Formy hop, e.g. \"בין הדפדפן ל-Formy\" / "
        "\"between the browser and Formy\". See docs/security/information-security-policy.md section 5.")


def in_scope(relative):
    return (any(fnmatch(relative, pattern) for pattern in INCLUDE)
            and not any(fnmatch(relative, pattern) for pattern in EXCLUDE)
            and Path(relative).suffix in EXTENSIONS)


def matches(text):
    """Yield (line, matched text) for every pattern hit; overlapping hits of different patterns count once."""
    for number, line in enumerate(text.splitlines(), 1):
        spans = []
        for pattern in PATTERNS:
            for match in pattern.finditer(line):
                if any(match.start() < end and start < match.end() for start, end in spans):
                    continue
                spans.append((match.start(), match.end()))
                yield number, match.group(0)


def files(root):
    for top in sorted({pattern.split("/", 1)[0] for pattern in INCLUDE}):
        base = root / top
        if not base.is_dir():
            continue
        stack = [base]
        while stack:
            directory = stack.pop()
            for path in sorted(directory.iterdir()):
                if path.is_dir():
                    if path.name not in SKIP_DIRS:
                        stack.append(path)
                    continue
                relative = path.relative_to(root).as_posix()
                if in_scope(relative):
                    yield relative, path


def problems(root=ROOT, allow=ALLOW):
    """Return a list of human-readable problems; empty means clean."""
    found = {}
    for relative, path in files(root):
        for line, text in matches(path.read_text(encoding="utf-8")):
            found.setdefault(relative, []).append((line, text))

    allowed = {(file, text): count for file, text, count in allow}
    issues = []
    for relative in sorted(found):
        for line, text in found[relative]:
            if (relative, text) not in allowed:
                issues.append(f"{relative}:{line}: unscoped transit-encryption claim: {text}")
    for (file, text), count in sorted(allowed.items()):
        actual = sum(1 for _, hit in found.get(file, []) if hit == text)
        if actual != count:
            issues.append(f"{file}: allowlisted \"{text}\" expected {count} time(s), found {actual}; "
                          "update ALLOW in scripts/check-transit-claims.py only if the new text is scoped")
    return issues


def main():
    issues = problems()
    for issue in issues:
        print(issue)
    if issues:
        print(HINT)
    return int(bool(issues))


if __name__ == "__main__":
    sys.exit(main())
