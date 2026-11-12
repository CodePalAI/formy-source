/**
 * @fileoverview The free signature tools: /tools/signature-maker draws or
 * types a signature image in the browser and downloads it as a PNG, and
 * /tools/signature-verification looks for signature markers in a file the
 * reader already has (components/tools/SignatureVerifier.vue).
 *
 * /tools/signature-maker says what the image is and isn't under the
 * Electronic Signature Law, and what Formy's own signing adds, so it depends
 * on the /features directory rows `signature-field`, `document-signing-pdf`,
 * `signing-otp` and `signing-certificate-and-evidence`
 * (data/seo/capability-directory.js) and on `templates` (the hand-off to a
 * work-completion template). The day any of them changes, the page is
 * re-checked.
 *
 * Production, on the verification date (Chromium 145, https://formy.co.il,
 * each screen once with every cookie accepted and once with none): a desktop
 * screen with a mouse and a phone-sized screen by touch. Both PNG downloads,
 * the three typed styles, the two files over a PDF signature line, and every
 * request the page sent while drawing, typing and downloading. The method,
 * the results and what was not tested are in
 * docs/seo/decision-log/2026-11-05-helpful-content-signature-tools.md.
 *
 * The law, read on the verification date, is in ELECTRONIC_SIGNATURE_LAW_SOURCES;
 * the YMYL registry (./ymyl-sources.js) lists the same sources for the page.
 *
 * /tools/signature-verification, on its verification date (Chromium 145,
 * https://formy.co.il): five test files on a desktop screen and a phone-sized
 * screen, each with every cookie accepted and with none, and every request the
 * page sent; then the record check on /verify with a PDF attached. The page
 * depends on `signature-verification` and `signing-certificate-and-evidence`.
 * The gov.il pages it cites are GOV_IL_SIGNED_PDF_SOURCE and
 * SIGN_AND_VERIFY_SOURCE; the decision log above has the method and results.
 *
 * Author: Tomer Gal. Approval: approved by Tomer Gal (CTO) — standing
 * approval, 2026-10-16.
 */

export const SIGNATURE_MAKER_PATH = '/tools/signature-maker'

export const SIGNATURE_MAKER_VERIFIED_AT = '2026-11-05'

/** The capabilities whose state the page's claims depend on (page provenance). */
export const SIGNATURE_MAKER_CAPABILITIES = Object.freeze([
  'signature-field',
  'document-signing-pdf',
  'signing-otp',
  'signing-certificate-and-evidence',
  'templates',
])

/** The law the signature tools quote, with the edition and the day it was read. */
export const ELECTRONIC_SIGNATURE_LAW_SOURCES = Object.freeze([
  Object.freeze({
    url: 'https://www.nevo.co.il/law_html/law00/72042.htm',
    title: 'חוק חתימה אלקטרונית, התשס"א-2001, בנבו',
    note: 'הנוסח המשולב, "נוסח עדכני נכון ליום 30-09-2026": ההגדרות בסעיף 1, סעיפים 2, 3 ו-3א והתוספת הראשונה. קראנו ב-5 בנובמבר 2026.',
  }),
  Object.freeze({
    url: 'https://fs.knesset.gov.il/20/law/20_lsr_491449.pdf',
    title: 'חוק חתימה אלקטרונית (תיקון מס\' 3), התשע"ח-2018, באתר הכנסת (PDF)',
    note: 'ספר החוקים 2696, 28.2.2018, עמ\' 212: התיקון שקבע את סעיף 2, את סעיף 3א ואת התוספת הראשונה בנוסחם היום. קראנו ב-5 בנובמבר 2026.',
  }),
])

export const SIGNATURE_VERIFICATION_PATH = '/tools/signature-verification'

export const SIGNATURE_VERIFICATION_VERIFIED_AT = '2026-11-05'

/** The capabilities whose state the verification page's claims depend on (page provenance). */
export const SIGNATURE_VERIFICATION_CAPABILITIES = Object.freeze([
  'signature-verification',
  'signing-certificate-and-evidence',
])

/** gov.il on verifying a PDF signed in a government online form, read on the verification date. */
export const GOV_IL_SIGNED_PDF_SOURCE = Object.freeze({
  url: 'https://www.gov.il/he/pages/digital_signature',
  title: '"חתימה דיגיטלית", מערך הדיגיטל הלאומי, באתר gov.il',
  note: 'נהלים והנחיות, פורסם 14.08.2016. קראנו ב-5 בנובמבר 2026.',
})

/** The gov.il page that carries the Sign&Verify manual, read on the verification date. */
export const SIGN_AND_VERIFY_SOURCE = Object.freeze({
  url: 'https://www.gov.il/he/pages/solving_install_problems',
  title: '"פתרון תקלות בהתקנה", מוקד מענה ממשלתי מרכזי, באתר gov.il',
  note: 'עודכן 20.04.2023. בקבצים המצורפים לדף: "מדריך לחתימה על קבצים בתוכנת החתימה Sign and Verify", לגרסה 4.0. קראנו ב-5 בנובמבר 2026.',
})

/** The law's definitions (s. 1) alone, for an answer that uses only them. */
export const ELECTRONIC_SIGNATURE_LAW_DEFINITIONS_SOURCE = Object.freeze({
  ...ELECTRONIC_SIGNATURE_LAW_SOURCES[0],
  note: 'הנוסח המשולב, "נוסח עדכני נכון ליום 30-09-2026": ההגדרות בסעיף 1. קראנו ב-5 בנובמבר 2026.',
})
