// og-card-definitions.js — manifest of branded Open Graph / social-share cards.
//
// Every entry is rendered to a 1200x630 JPG under /public/img/og/<id>.jpg by
// client/scripts/seo/build-og-cards.mjs (run: `npm run seo:og:cards`). The
// source-of-truth is this manifest + the generator; the rendered JPGs are
// committed so the cards ship without a build step and so crawlers (WhatsApp,
// Telegram, Facebook, X, LinkedIn) get a real <og:image> at request time.
//
// WHY per-page cards: a generic site card ("טפסים דיגיטליים בעברית") gives every
// shared link the same preview. In Israel most off-search distribution happens
// over WhatsApp/Telegram, where a specific, on-topic card ("טופס 101 למילוי
// והדפסה") earns far more taps. Cards are scoped to the highest-intent money
// clusters: Israeli government forms and the digital-signature suite.
//
// theme — controls the accent + decorative motif in the generator:
//   'gov'        amber accent + large translucent form-number watermark
//   'signature'  teal accent + a flowing signature-stroke motif
//   'brand'      neutral brand accent, no motif
// headline — array of pre-wrapped RTL lines (SVG <text> does not wrap). Keep to
//   1-2 short lines so the headline stays large and legible at feed thumbnail
//   size. eyebrow — an optional short category chip. sub — one supporting
//   line. footer — optional; replaces the default footer line.
// watermark — optional big decorative string (gov form number); 'gov' only.

import { publishedReports } from '../reports/index.js'
import { reportOgCard } from '../../lib/reports/signing-report.js'

export const OG_CARD_DIR = '/img/og'

export const OG_CARDS = [
  // ---- Israeli government forms (theme: gov) -----------------------------
  {
    id: 'gov-forms',
    theme: 'gov',
    eyebrow: 'טפסים ממשלתיים',
    headline: ['מאגר הטפסים', 'הממשלתיים של ישראל'],
    sub: 'רשות המסים · ביטוח לאומי · gov.il — מילוי דיגיטלי, חתימה ו-PDF',
  },
  {
    id: 'form-101',
    theme: 'gov',
    eyebrow: 'טופס 101',
    headline: ['טופס 101 למילוי', 'והדפסה · 2026'],
    sub: 'כרטיס עובד דיגיטלי · מילוי מהנייד · הורדת PDF',
    watermark: '101',
  },
  {
    id: 'form-116',
    theme: 'gov',
    eyebrow: 'טופס 116 · תיאום מס',
    headline: ['טופס 116 —', 'בקשה לתיאום מס'],
    sub: 'תיאום מס 2026 · הורדת PDF רשמי · מסמכים לפני הגשה',
    watermark: '116',
  },
  {
    id: 'form-119',
    theme: 'gov',
    eyebrow: 'טופס 119',
    headline: ['טופס 119 — נקודות', 'זיכוי על תואר'],
    sub: 'נקודות זיכוי על לימודים · PDF רשמי · מילוי מקוון',
    watermark: '119',
  },
  {
    id: 'form-1345',
    theme: 'gov',
    eyebrow: 'טופס 1345',
    headline: ['טופס 1345 — דיווח', 'על חוות דעת'],
    sub: 'סעיף 131ד · למייצגים ולרואי חשבון · מילוי והורדה',
    watermark: '1345',
  },
  {
    id: 'form-1346',
    theme: 'gov',
    eyebrow: 'טופס 1346',
    headline: ['טופס 1346 — עמדה', 'חייבת בדיווח'],
    sub: 'סעיף 131ה · רשימת עמדות · מילוי והורדת PDF',
    watermark: '1346',
  },
  {
    id: 'form-250',
    theme: 'gov',
    eyebrow: 'טופס בל/250',
    headline: ['טופס 250 —', 'נפגע עבודה'],
    sub: 'בקשה למתן טיפול רפואי · גרסה דיגיטלית להורדה',
    watermark: '250',
  },
  {
    id: 'form-5329',
    theme: 'gov',
    eyebrow: 'טופס 5329',
    headline: ['טופס 5329 —', 'מילוי והדפסה'],
    sub: 'בקשת פרטים על הכנסות ונכסים · גרסה דיגיטלית',
    watermark: '5329',
  },
  {
    id: 'firearms-license',
    theme: 'gov',
    eyebrow: 'רישיון כלי ירייה',
    headline: ['בקשה לרישיון', 'כלי ירייה פרטי'],
    sub: 'תנאי סף · מסמכים נדרשים · הצהרת בריאות',
  },

  // ---- Digital-signature suite (theme: signature) -----------------------
  {
    id: 'digital-signature',
    theme: 'signature',
    eyebrow: 'חתימה דיגיטלית',
    headline: ['חתימה דיגיטלית', 'בתוך הטופס'],
    sub: 'טפסים בעברית · חתימה מהנייד · הפקת PDF מההגשה',
  },
  {
    id: 'send-for-signature',
    theme: 'signature',
    eyebrow: 'שליחה לחתימה',
    headline: ['שליחת מסמך', 'לחתימה מרחוק'],
    sub: 'טופס ללקוח · חתימה מהנייד · הפקת PDF מההגשה',
  },
  {
    id: 'signature-maker',
    theme: 'signature',
    eyebrow: 'כלי חתימה חינמי',
    headline: ['מחולל חתימה', 'דיגיטלית'],
    sub: 'ציירו או הקלידו · הורדת PNG שקוף · חינם, בלי הרשמה',
  },
  {
    id: 'signature-verification',
    theme: 'signature',
    eyebrow: 'כלי חינמי',
    headline: ['בדיקת חתימה', 'דיגיטלית'],
    sub: 'זיהוי ראשוני בלבד · בדפדפן · בלי העלאה ובלי הרשמה',
  },
  {
    id: 'stamp-maker',
    theme: 'signature',
    eyebrow: 'כלי חינמי',
    headline: ['מחולל חותמת', 'דיגיטלית'],
    sub: 'חותמת חברה ורו״ח · עיצוב אונליין · הורדה חינם',
  },

  // ---- Integration guides (theme: brand) ---------------------------------
  // Shared by partners and in monday.com communities, where the link preview
  // is the first thing a reader sees. Name only: no monday.com logo. No
  // eyebrow chip, and a footer without the "no code" slogan the positioning
  // rules retire.
  {
    id: 'monday-integration',
    theme: 'brand',
    headline: ['חיבור טופס', 'ל-monday.com'],
    sub: 'פריט חדש לכל תגובה · קישור ל-PDF החתום · תרחיש Make מוכן',
    footer: 'טפסים דיגיטליים וחתימה אלקטרונית',
  },

  // ---- Document Studio (theme: brand) ------------------------------------
  // The owner page and its guide. Shared in organisations' own channels,
  // where the preview has to say what the page is about without a slogan.
  {
    id: 'document-studio',
    theme: 'brand',
    headline: ['סטודיו מסמכים', 'שינוי אחד בכל הטפסים'],
    sub: 'PDF ו-Word · מתווה ותצוגה מקדימה · ציון לכל קובץ',
    footer: 'פיילוט לארגונים, בתיאום מראש',
  },
  {
    id: 'document-library-guide',
    theme: 'brand',
    headline: ['שם, טלפון ולוגו', 'במאות טפסים'],
    sub: 'מדריך לעדכון גורף של טפסי PDF ו-Word בעברית',
    footer: 'מדריך מעשי לארגונים',
  },

  // ---- Original data reports (theme: signature) --------------------------
  // One card per published report (data/reports/index.js), headlined by the
  // report's representative finding (lib/reports/signing-report.js). None
  // exists until a report is published; the publishing commit renders it.
  ...publishedReports().map(reportOgCard),
]

export const OG_CARD_IDS = OG_CARDS.map((card) => card.id)

/** Every branded card is rendered at the Open Graph standard 1200x630. */
export const OG_CARD_WIDTH = 1200
export const OG_CARD_HEIGHT = 630
