#!/usr/bin/env python3
"""Check affirmative claims/v1 violations, preserving explicit limitations."""

import re
import sys
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
TARGETS = ("client/pages", "client/components", "client/composables",
           "client/data", "client/i18n/lang", "client/lib",
           "api/app", "api/resources", "api/lang")
EXTENSIONS = {".js", ".ts", ".vue", ".json", ".php", ".html", ".md", ".mdx"}
TIER = (
    r"(?:(?:secure|certified|qualified|advanced) electronic signature|"
    r"חתימה (?:אלקטרונית )?(?:מאובטחת|מאושרת|מוסמכת))"
)
CLAIMS = re.compile(
    rf"(?:Formy|פורמי|\bwe\b).{{0,70}}"
    rf"(?:provides?|offers?|delivers?|issues?|מספקת|מציעה|מנפיקה).{{0,30}}{TIER}|"
    rf"{TIER}.{{0,20}}(?:with Formy|by Formy|ב-Formy|של פורמי)|"
    rf"עומד(?:ת|ים)? בדרישות {TIER}|"
    r"eIDAS[- ]compliant|תואמ[תים]* eIDAS|תואם eIDAS|"
    r"guaranteed (?:admissib\w*|legally binding)|"
    r"legally binding (?:signature|document)s?|"
    r"tamper[- ]proof|קביל(?:ה)? בכל בית משפט|"
    r"קבילות מובטחת|תוקף משפטי מלא|"
    r"(?:SOC[- ]?2|ISO[- ]?27001)[- ]certified|"
    r"certified (?:to |under )?(?:SOC[- ]?2|ISO[- ]?27001)|"
    r"(?:Formy|פורמי).{0,30}(?:independently audited|"
    r"מאמתת את זהות|verifies (?:the )?signer.s identity)|"
    r"כל המידע נשמר בישראל|all data (?:is )?stored in Israel",
    re.IGNORECASE,
)
UNAVAILABLE_PROTECTED = re.compile(
    r"(?:Formy|פורמי).{0,40}(?:provides?|offers?|מספקת|מציעה).{0,30}"
    r"(?:protected evidence|תיעוד מוגן)|"
    r"(?:כל חתימה|כל הגשה|every signature|every submission).{0,40}"
    r"(?:HSM|תיעוד מוגן|protected evidence)",
    re.IGNORECASE,
)
# Scope the exception to the same sentence/string: an unrelated disclaimer on
# a neighbouring line must not authorize an affirmative promise.
BOUNDARY = re.compile(
    r"\b(?:not|no|never|neither|without|unavailable|unsupported|"
    r"requires?|requiring|unlike|rather than)\b|"
    r"לא |אינ[הוםן]? |אין |ללא |אינה |אינו |אינן |אינם |"
    r"נדרשת |נדרשות |דורש[תים]* |מצריכ[הים]* |"
    r"מהי |מה ההבדל|לעומת |ההבדל בין|"
    r"(?:secure|certified|qualified|advanced) electronic signature\?",
    re.IGNORECASE,
)


def violations(text):
    """Return (line, excerpt) pairs, excluding negative/explanatory statements."""
    for number, line in enumerate(text.splitlines(), 1):
        # JSON strings often share a line; inspect each string
        # independently so a negative FAQ answer cannot excuse its title.
        fragments = re.split(r'["\n]|(?<=[.!?;])\s+', line)
        for fragment in fragments:
            match = CLAIMS.search(fragment) or UNAVAILABLE_PROTECTED.search(fragment)
            if not match:
                continue
            # Questions about a missing tier are not an offer of that tier.
            if re.match(r"[^.!;]*\?", fragment[match.end():]):
                continue
            if not BOUNDARY.search(fragment):
                yield number, fragment.strip()


def scan(root=ROOT):
    for target in TARGETS:
        for path in sorted((root / target).rglob("*")):
            if not path.is_file() or path.suffix not in EXTENSIONS:
                continue
            for line, excerpt in violations(path.read_text(encoding="utf-8")):
                yield path.relative_to(root), line, excerpt


def main():
    failed = False
    for path, line, excerpt in scan():
        failed = True
        print(f"{path}:{line}: unsupported signing claim: {excerpt}")
    if failed:
        print("Use ops/signing-service/claims.md: ordinary signatures only; "
              "state limitations explicitly in the same statement.")
    return int(failed)


if __name__ == "__main__":
    sys.exit(main())
