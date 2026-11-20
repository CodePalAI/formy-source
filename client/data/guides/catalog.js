/**
 * @fileoverview The workflow guides at /guides (SEO + GEO plan item #29): one
 * entry per guide, in the order the hub lists them.
 *
 * A workflow guide follows one business process from start to finish across
 * several of Formy's capabilities: which forms, in which order, who acts at
 * each step, what is saved where, what it costs on each plan and what the
 * process does not do. Role split, binding for every guide
 * (docs/seo/briefs/guides/_batch-2026-10-17.md):
 *   - /features/* explains one capability and who it suits; a guide links it
 *     at the stage that uses it and never repeats its page;
 *   - /help/* is one task in the product, step by step; a guide links the
 *     article at the stage where the reader needs it;
 *   - /solutions/* is a business type's overview; /blog/* covers topics that
 *     are not about operating Formy (law, sample wording, free downloads);
 *     a guide links them and does not compete for their queries.
 *
 * An entry holds what the hub, the sitemap and the head of the guide need. The
 * guide's body is its own module, data/guides/bodies/<slug>.js, loaded only by
 * the guide page. The XML sitemap dates /guides/<slug> by the newer of this
 * entry's text and that file's history (client/scripts/generate-sitemap-lastmod.mjs).
 *
 * `provenance` (the line after `slug`) is the page-provenance record
 * (docs/seo/page-brief-and-definition-of-done.md, "Page provenance"): the
 * capability ids the guide's claims depend on, including the ones it says are
 * unavailable (`payment-field`), and the day its claims were checked against
 * production. It is left out of the text the entry is dated by, so re-checking
 * a guide never moves its lastmod. `updatedAt` is the visible "עודכן" date:
 * change it only when the guide's content changes.
 *
 * Content is written with AI assistance and authored and approved for
 * publication by Tomer Gal (CTO) under his standing approval of 2026-10-16
 * (docs/seo/decision-log/2026-10-16-tomer-authorship-standing-approval.md).
 */

import { STANDING_APPROVAL } from '../editorial/standing-approval.js'

export const GUIDES_PATH = '/guides'
export const GUIDES_HUB_NAME = 'מדריכי תהליך'

/** First published, and the day the hub's own text was last checked against production. */
export const GUIDES_PUBLISHED_AT = '2026-10-17'
export const GUIDES_VERIFIED_AT = '2026-10-17'

/**
 * One more sentence for each guide's provenance note: every screenshot is a
 * real capture of the product, reused from the capability page that took it.
 */
export const GUIDES_SCREENSHOT_NOTE = 'צילומי המסך בעמוד צולמו מהמוצר עם נתונים בדויים.'

/** The entry for a slug, or null. */
export function getGuide(slug) {
  return typeof slug === 'string' ? guides.find((guide) => guide.slug === slug) ?? null : null
}

export function guidePath(slug) {
  return `${GUIDES_PATH}/${slug}`
}

/** The guide's signup ref, `guides_<slug>` with the slug's hyphens as underscores. */
export function guideRef(slug) {
  return `guides_${slug.replaceAll('-', '_')}`
}

/** Every capability the hub's guide list depends on, for the hub's own provenance record. */
export function guidesCapabilities() {
  return [...new Set(guides.flatMap((guide) => guide.provenance.capabilities))]
}

// The entries come last: the sitemap's lastmod generator dates each guide by
// the text from its `slug` to the next one, so nothing may follow them.
export const guides = Object.freeze([
  {
    slug: 'employee-onboarding',
    provenance: { capabilities: ['templates', 'url-prefill', 'read-only-prefill', 'bulk-send', 'per-recipient-values', 'contacts', 'signing-flow', 'signing-reminders-and-returns', 'signing-otp', 'signing-delivery-channels', 'signature-field', 'signed-documents-meter', 'signing-certificate-and-evidence', 'document-signing-pdf', 'response-pdf', 'email-notifications', 'file-upload', 'google-drive', 'responses-export', 'submission-retention', 'data-storage-and-access', 'team-members'], lastVerified: '2026-10-17', author: 'tomer-gal', approvedBy: STANDING_APPROVAL.approval },
    breadcrumb: 'קליטת עובד חדש',
    eyebrow: 'מדריך תהליך · משאבי אנוש',
    title: 'קליטת עובד חדש מרחוק: פרטים, הסכם עבודה חתום ומסמכים, מקצה לקצה',
    metaTitle: 'קליטת עובד חדש מרחוק: פרטים, הסכם חתום ומסמכים | Formy',
    metaDescription: 'קליטת עובד חדש מרחוק: טופס פרטים לשכר, הסכם עבודה שהעובד חותם בקישור אישי ומסמכים ב-Drive, בתיקייה לכל עובד (מ-Basic). מה ב-Free, מה מ-Lite ולמה טופס 101 נפרד.',
    summary: 'טופס פרטים, הסכם עבודה חתום ומסמכים (מ-Lite) לכל עובד חדש: מה שולחים, באיזה סדר, מה נשמר איפה, ומה זה עולה בכל מסלול.',
    reader: 'מעסיקים, מנהלי משרד וצוותי משאבי אנוש',
    primaryFigure: 'prefillPhone',
    publishedAt: '2026-10-17',
    updatedAt: '2026-11-15',
    cta: {
      template: 'employee-onboarding-form-template',
      label: 'יצירת טופס מתבנית קליטת העובד',
      anonymous: 'פותחים חשבון חינמי ומתחילים מתבנית קליטת העובד. טופס הפרטים לא דורש חתימה, ולכן הוא חינמי ללא הגבלה.',
      signedIn: 'פותחים טופס חדש מתבנית קליטת העובד וממשיכים מהשלב הראשון במדריך.',
    },
  },
  {
    slug: 'apartment-rental',
    provenance: { capabilities: ['templates', 'url-prefill', 'read-only-prefill', 'document-signing-pdf', 'signing-flow', 'signing-reminders-and-returns', 'signing-otp', 'signature-field', 'signed-documents-meter', 'signing-certificate-and-evidence', 'response-pdf', 'file-upload', 'google-drive', 'responses-view', 'share-link'], lastVerified: '2026-10-17', author: 'tomer-gal', approvedBy: STANDING_APPROVAL.approval },
    breadcrumb: 'השכרת דירה',
    eyebrow: 'מדריך תהליך · שכירות ונדל״ן',
    title: 'השכרת דירה בחתימה דיגיטלית: חוזה, ערבים, פרוטוקול מסירה והארכה',
    metaTitle: 'השכרת דירה בחתימה דיגיטלית: חוזה, ערבים ומסירה | Formy',
    metaDescription: 'השכרת דירה בחתימה דיגיטלית: השוכר חותם על החוזה מרחוק, כל ערב בקישור משלו לפי הסדר, פרוטוקול מסירה עם תמונות (מ-Lite) ונספח הארכה. מה כלול ב-Free ומה בתשלום.',
    summary: 'חוזה, כתב ערבות, פרוטוקול מסירה ונספח הארכה: מי חותם על מה, באיזה סדר, מה החותם רואה ומה זה עולה.',
    reader: 'משכירים פרטיים ומנהלי נכסים',
    primaryFigure: 'pdfPhone',
    publishedAt: '2026-10-17',
    updatedAt: '2026-11-15',
    cta: {
      template: 'rental-agreement-form-template',
      label: 'יצירת טופס מתבנית חוזה השכירות',
      anonymous: 'פותחים חשבון חינמי ומתחילים מתבנית חוזה השכירות, או מעלים את חוזה ה-PDF שלכם. ב-Free יש 5 מסמכים חתומים בכל חודש.',
      signedIn: 'פותחים טופס חדש מתבנית חוזה השכירות וממשיכים מהשלב הראשון במדריך.',
    },
  },
  {
    slug: 'quote-to-invoice',
    provenance: { capabilities: ['quote-acceptance', 'templates', 'calculated-fields', 'url-prefill', 'signing-flow', 'signing-reminders-and-returns', 'signature-field', 'signed-documents-meter', 'signing-certificate-and-evidence', 'response-pdf', 'email-notifications', 'file-upload', 'home-screen-shortcut', 'morning-invoices', 'payment-field'], lastVerified: '2026-10-17', author: 'tomer-gal', approvedBy: STANDING_APPROVAL.approval },
    breadcrumb: 'מהצעת מחיר לחשבונית',
    eyebrow: 'מדריך תהליך · עסקי שירות',
    title: 'מהצעת מחיר לחשבונית: אישור הלקוח, אישור ביצוע וחשבונית מס ב-Morning',
    metaTitle: 'מהצעת מחיר לחשבונית: אישור לקוח וחשבונית מס | Formy',
    metaDescription: 'מהצעת מחיר לחשבונית: הלקוח מאשר בקישור, חותם בסיום העבודה, וחשבונית המס יוצאת ב-Morning (מ-Basic של Formy) מאישור הביצוע. מה אוטומטי, מה ידני ולמה אין גבייה.',
    summary: 'הצעה שהלקוח מאשר או חותם עליה, אישור ביצוע חתום בסיום העבודה וחשבונית מס ב-Morning (מ-Basic של Formy): מה קורה אוטומטית, מה ידני, ומה Formy לא עושה.',
    reader: 'בעלי מקצוע, קבלנים, סטודיו ונותני שירות',
    primaryFigure: 'quoteCustomerPhone',
    publishedAt: '2026-10-17',
    updatedAt: '2026-11-15',
    cta: {
      template: 'price-quote-form-template',
      label: 'יצירת טופס מתבנית הצעת המחיר',
      anonymous: 'פותחים חשבון חינמי ומתחילים מתבנית הצעת המחיר, שכבר מחשבת מע״מ וסכום לתשלום. אישור לקוח לא נספר במכסה בשום מסלול.',
      signedIn: 'פותחים טופס חדש מתבנית הצעת המחיר וממשיכים מהשלב הראשון במדריך.',
    },
  },
  {
    slug: 'field-inspection',
    provenance: { capabilities: ['barcode-scanner', 'conditional-logic', 'file-upload', 'signature-field', 'signed-documents-meter', 'signing-certificate-and-evidence', 'response-pdf', 'email-notifications', 'google-drive', 'google-sheets', 'sms-notifications', 'home-screen-shortcut', 'url-prefill', 'respondent-autosave', 'remember-on-device', 'responses-view'], lastVerified: '2026-10-17', author: 'tomer-gal', approvedBy: STANDING_APPROVAL.approval },
    breadcrumb: 'דוח ביקורת בשטח',
    eyebrow: 'מדריך תהליך · שטח ותחזוקה',
    title: 'דוח ביקורת בשטח מהטלפון: ברקוד, צ׳קליסט, תמונות וחתימה ל-PDF',
    metaTitle: 'דוח ביקורת בשטח מהטלפון: ברקוד, תמונות ו-PDF | Formy',
    metaDescription: 'דוח ביקורת בשטח מהטלפון: הבודק סורק את ברקוד הציוד, מסמן תקין או לא, מצלם וחותם, והלקוח מקבל PDF במייל (התמונות והמייל מ-Lite). מה בכל מסלול ואיפה הן נשמרות.',
    summary: 'סריקת הברקוד של הציוד, צ׳קליסט עם המשך רק לליקוי, תמונות, חתימה ו-PDF ללקוח, עם התראה למשרד כשמשהו לא תקין. התמונות, המייל ללקוח וההתראה מ-Lite.',
    reader: 'חברות תחזוקה, מנהלי מתקנים ובודקים בשטח',
    primaryFigure: 'barcodeScanned',
    publishedAt: '2026-10-17',
    updatedAt: '2026-11-15',
    cta: {
      template: 'equipment-maintenance-service-log-form-template',
      label: 'יצירת טופס מתבנית יומן הטיפולים בציוד',
      anonymous: 'פותחים חשבון חינמי ומתחילים מתבנית יומן הטיפולים בציוד. קורא הברקוד והלוגיקה המותנית זמינים בכל המסלולים.',
      signedIn: 'פותחים טופס חדש מתבנית יומן הטיפולים בציוד וממשיכים מהשלב הראשון במדריך.',
    },
  },
])
