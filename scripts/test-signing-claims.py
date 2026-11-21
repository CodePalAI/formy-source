#!/usr/bin/env python3
"""Regression coverage for the signing-copy guard (no external dependencies)."""

import importlib.util
import tempfile
import unittest
from pathlib import Path


spec = importlib.util.spec_from_file_location(
    "claims", Path(__file__).with_name("check-signing-claims.py"))
claims = importlib.util.module_from_spec(spec)
spec.loader.exec_module(claims)


class SigningClaimsTest(unittest.TestCase):
    def test_affirmative_claims_across_runtime_formats(self):
        for text in (
            '<p>Formy provides a secure electronic signature.</p>',
            "'seal' => 'Formy issues a certified electronic signature',",
            '"title": "פורמי מספקת חתימה אלקטרונית מאובטחת"',
            '"title": "עומדת בדרישות חתימה אלקטרונית מאובטחת"',
            '"description": "eIDAS-compliant signing"',
            '<p>All data is stored in Israel</p>',
            '<p>Our tamper-proof evidence</p>',
            '"title": "A legally binding signature"',
            '"security": "Formy is SOC 2 certified"',
            '"security": "Formy is independently audited"',
            "<p>Formy verifies the signer's identity</p>",
            '"verification": "פורמי מאמתת את זהות החותם"',
            '"feature": "Formy offers protected evidence"',
            '"feature": "פורמי מציעה תיעוד מוגן"',
            '"feature": "Every signature has protected evidence"',
        ):
            with self.subTest(text=text):
                self.assertTrue(list(claims.violations(text)))

    def test_accurate_limitations_and_real_capabilities(self):
        for text in (
            'Formy does not provide a secure electronic signature.',
            'Neither a secure electronic signature nor a certified electronic signature.',
            'Formy אינה מספקת חתימה אלקטרונית מאובטחת.',
            'נדרשת חתימה מאושרת של גורם מאשר.',
            'What is a qualified electronic signature?',
            "{ question: 'האם Formy מספקת חתימה מאושרת?', answer: 'לא.' }",
            'Ordinary electronic signature with a tamper-evident audit trail.',
            'A one-time code verifies access to the inbox.',
            'Formy is not SOC 2 certified.',
            'Formy has not been independently audited.',
            'Formy does not offer protected evidence.',
            'Protected evidence applies only after successful completion.',
        ):
            with self.subTest(text=text):
                self.assertFalse(list(claims.violations(text)))

    def test_unrelated_disclaimer_does_not_hide_claim(self):
        for text in (
            '"title": "Secure electronic signature with Formy", "body": "Not a certified service"',
            'No identity guarantee.\nFormy provides a secure electronic signature.',
            'Not certified. Formy provides a secure electronic signature.',
        ):
            with self.subTest(text=text):
                self.assertTrue(list(claims.violations(text)))

    def test_scans_server_templates_api_copy_and_all_locales(self):
        paths = (
            "api/resources/views/emails/certificate.blade.php",
            "api/app/Http/Resources/EvidenceResource.php",
            "client/i18n/lang/fr.json",
            "client/data/templates/content/example.json",
            "client/components/Consent.vue",
        )
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            for relative in paths:
                path = root / relative
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_text("Formy offers a certified electronic signature.",
                                encoding="utf-8")
            self.assertEqual({str(path) for path, _, _ in claims.scan(root)},
                             set(paths))


if __name__ == "__main__":
    unittest.main()
