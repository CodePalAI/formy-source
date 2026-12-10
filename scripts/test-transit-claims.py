#!/usr/bin/env python3
"""Regression coverage for the transit-claim guard (no external dependencies).

The fixtures are the 37 wording rows of FORMY-TLS-CLAIM-SCOPE (content ruling
e9211d91, 29 Nov 2026), deduplicated: each old fragment must be flagged on
its own, and each fragment that replaced it must pass.
"""

import importlib.util
import tempfile
import unittest
from pathlib import Path


spec = importlib.util.spec_from_file_location(
    "transit", Path(__file__).with_name("check-transit-claims.py"))
transit = importlib.util.module_from_spec(spec)
spec.loader.exec_module(transit)


OLD = (
    "Encryption covers transit and storage only. We hold the keys.",
    "TLS והצפנה במנוחה",
    "Traffic is encrypted with TLS 1.2 or above",
    "Traffic is encrypted with TLS 1.2 or later",
    "Traffic is encrypted with TLS and data is encrypted at rest;",
    "encrypted in transit (TLS 1.2 or later) and at rest;",
    "encrypted in transit and at rest",
    "encrypted in transit and at rest,",
    "אחסון והצפנה במעבר ובמנוחה",
    "ההצפנה היא בהעברה ובאחסון בלבד. המפתחות אצלנו.",
    "הנתונים מוצפנים במעבר ובמנוחה,",
    "הנתונים נשלחים מוצפנים לשרתי Formy",
    "הצפנה בהעברה ובאחסון",
    "הצפנה בתעבורה ובאחסון",
    "הצפנת תעבורה ב-TLS 1.2 ומעלה",
    "הצפנת תעבורה ב-TLS,",
    "הצפנת תקשורת ב-TLS 1.2 ומעלה",
    "התעבורה מוצפנת ב-TLS 1.2 ומעלה",
    "התעבורה מוצפנת ב-TLS 1.2 ומעלה,",
    "התקשורת מוצפנת ב-TLS 1.2 ומעלה,",
    "כל התעבורה מוצפנת (TLS 1.2 ומעלה)",
    "מוצפנות בהעברה ובאחסון.",
    "מוצפנים בהעברה ובאחסון (",
    "מוצפנים בהעברה ובאחסון,",
    "מוצפנים בהעברה ובאחסון.",
    "עם TLS 1.2 ומעלה במעבר והצפנה במנוחה",
    "עם TLS במעבר,",
    "עם הצפנה בהעברה ובאחסון.",
    "עם הצפנה בהעברה ובאחסון;",
    "עם הצפנה במעבר (TLS 1.2 ומעלה) ובמנוחה",
)

NEW = (
    "Encryption covers only storage and the connection between the browser and Formy. We hold the keys.",
    "TLS בין הדפדפן ל-Formy והצפנה במנוחה",
    "Traffic between the browser and Formy is encrypted with TLS 1.2 or above",
    "Traffic between the browser and Formy is encrypted with TLS 1.2 or later",
    "Traffic between the browser and Formy is encrypted with TLS, and data is encrypted at rest;",
    "Traffic between your browser and Formy is encrypted with TLS 1.2 or later",
    "encrypted at rest, and traffic between the browser and Formy is encrypted",
    "encrypted at rest, sent from the browser to Formy over an encrypted connection,",
    "encrypted at rest, with TLS 1.2 or later between the browser and Formy;",
    "אחסון והצפנה",
    "ההצפנה חלה רק על האחסון ועל החיבור בין הדפדפן ל-Formy. המפתחות אצלנו.",
    "הנתונים מוצפנים באחסון ובדרך מהדפדפן ל-Formy,",
    "הנתונים נשלחים מהדפדפן ל-Formy בחיבור מוצפן",
    "הצפנה באחסון ובחיבור בין הדפדפן ל-Formy",
    "הצפנה באחסון ובחיבור מהדפדפן",
    "הצפנת התעבורה בין הדפדפן ל-Formy ב-TLS 1.2 ומעלה",
    "הצפנת התעבורה בין הדפדפן ל-Formy ב-TLS,",
    "הצפנת התקשורת בין הדפדפן ל-Formy ב-TLS 1.2 ומעלה",
    "התעבורה בין הדפדפן ל-Formy מוצפנת (TLS 1.2 ומעלה)",
    "התעבורה בין הדפדפן ל-Formy מוצפנת ב-TLS 1.2 ומעלה",
    "התעבורה בין הדפדפן ל-Formy מוצפנת ב-TLS 1.2 ומעלה,",
    "התקשורת בין הדפדפן ל-Formy מוצפנת ב-TLS 1.2 ומעלה,",
    "מוצפנות באחסון, והתעבורה בין הדפדפן ל-Formy מוצפנת.",
    "מוצפנים באחסון, והתעבורה בין הדפדפן ל-Formy מוצפנת (",
    "מוצפנים באחסון, והתעבורה בין הדפדפן ל-Formy מוצפנת.",
    "מוצפנים באחסון, עוברים מהדפדפן ל-Formy בחיבור מוצפן,",
    "עם TLS בין הדפדפן ל-Formy,",
    "עם הצפנה באחסון ובחיבור בין הדפדפן ל-Formy.",
    "עם הצפנה באחסון ובחיבור בין הדפדפן ל-Formy;",
    "עם הצפנה במנוחה, והתעבורה בין הדפדפן ל-Formy מוצפנת ב-TLS 1.2 ומעלה",
)


def write(root, relative, text):
    path = root / relative
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")


class TransitClaimsTest(unittest.TestCase):
    def test_old_unscoped_wording_is_flagged(self):
        for text in OLD:
            with self.subTest(text=text):
                self.assertTrue(list(transit.matches(text)))

    def test_scoped_replacements_pass(self):
        for text in NEW:
            with self.subTest(text=text):
                self.assertFalse(list(transit.matches(text)))

    def test_other_wordings(self):
        for text in (
            "All traffic is encrypted.",
            "Formy covers transit and storage.",
            "התקשורת מוצפנת תמיד.",
            "הצפנת התעבורה והאחסון",
            "הנתונים נשלחים מוצפנים לשרת.",
        ):
            with self.subTest(text=text):
                self.assertTrue(list(transit.matches(text)))
        for text in (
            "הצפנת התעבורה בין הדפדפן ל-Formy",
            "TLS between the browser and Formy, and encryption at rest",
            "transit_encryption_enabled = false",
        ):
            with self.subTest(text=text):
                self.assertFalse(list(transit.matches(text)))

    def test_overlapping_patterns_count_once(self):
        self.assertEqual(len(list(transit.matches("הצפנה במעבר"))), 1)

    def test_scope_and_allowlist_counts(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            write(root, "client/pages/a.vue", "<p>encrypted in transit</p>")
            write(root, "docs/security/b.md", "Data is encrypted in transit.")
            write(root, "client/test/unit/c.test.ts", "encrypted in transit")
            write(root, "client/node_modules/x/d.js", "encrypted in transit")
            write(root, "docs/compliance/e.md", "encrypted in transit")
            write(root, "client/data/f.js", "הצפנה במעבר, הצפנה במעבר")
            allow = (("client/data/f.js", "הצפנה במעבר", 2),)
            issues = transit.problems(root, allow)
            self.assertEqual(len(issues), 2, issues)
            self.assertTrue(any(i.startswith("client/pages/a.vue:1:") for i in issues))
            self.assertTrue(any(i.startswith("docs/security/b.md:1:") for i in issues))

            write(root, "client/data/f.js", "הצפנה במעבר")
            issues = transit.problems(root, allow)
            self.assertTrue(any("expected 2 time(s), found 1" in i for i in issues), issues)


if __name__ == "__main__":
    unittest.main()
