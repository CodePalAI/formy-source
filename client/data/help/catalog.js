/**
 * @fileoverview The help center at /help (SEO + GEO plan item #31): one entry
 * per article, in the order the hub lists them within each section.
 *
 * Role split, binding for every article (docs/seo/intent-registry-2026-10.md):
 * a help article answers one task inside Formy, step by step, in the
 * product's own labels; /features/* explains what a capability is and who it
 * suits; /blog/* covers topics that are not about operating Formy; the
 * /integrations/how-to-* guides own their own setup queries and are linked
 * from the hub rather than repeated here.
 *
 * An entry holds what the hub, the search, the sitemap and the head of the
 * article need. The article's body is its own module,
 * data/help/articles/<slug>.js, loaded only by the article page. The XML
 * sitemap dates /help/<slug> by the newer of this entry's text and that file's
 * history (client/scripts/generate-sitemap-lastmod.mjs).
 *
 * `provenance` (the line after `slug`) is the page-provenance record
 * (docs/seo/page-brief-and-definition-of-done.md, "Page provenance"): the
 * capability ids the article's claims depend on, including ones it says are
 * unavailable, and the day its claims were checked against production. It is
 * left out of the text the entry is dated by, so re-checking an article never
 * moves its lastmod. `updatedAt` is the visible "עודכן" date: change it only
 * when the article's content changes.
 *
 * `byline: false` marks an article Tomer Gal has not OKed under his name (his
 * rule of 2026-12-01, docs/seo/decision-log/2026-11-27-authorship-narrow.md):
 * it shows no byline, carries the impersonal note and names the Organization
 * as its author. The key goes once he OKs the article. `provenance.author`
 * stays the bookkeeping record it is on every other page.
 *
 * Content is written with AI assistance and authored and approved for
 * publication by Tomer Gal (CTO) under his standing approval of 2026-10-16
 * (docs/seo/decision-log/2026-10-16-tomer-authorship-standing-approval.md).
 * Briefs and claims ledgers: docs/seo/briefs/help/_batch-2026-10-17.md and docs/seo/briefs/help/_batch-2026-10-18.md, and one brief per later article (for example docs/seo/briefs/help/save-and-continue-later.md).
 */

import { STANDING_APPROVAL } from '../editorial/standing-approval.js'

export const HELP_CENTER_PATH = '/help'

/** First published, and the day the hub's own text was last checked against production. */
export const HELP_CENTER_PUBLISHED_AT = '2026-10-17'
export const HELP_CENTER_VERIFIED_AT = '2026-10-18'

/** The catalog entry for a slug, or null. */
export function getHelpArticle(slug) {
  return typeof slug === 'string' ? helpArticles.find((article) => article.slug === slug) ?? null : null
}

export function helpArticlePath(slug) {
  return `${HELP_CENTER_PATH}/${slug}`
}

/** Every capability the hub's article list depends on, for the hub's own provenance record. */
export function helpCenterCapabilities() {
  return [...new Set(helpArticles.flatMap((article) => article.provenance.capabilities))]
}

// The entries come last: the sitemap's lastmod generator dates each article
// by the text from its `slug` to the next one, so nothing may follow them.
export const helpArticles = Object.freeze([
  {
    slug: 'add-calculated-field',
    provenance: { capabilities: ['calculated-fields', 'repeatable-group', 'ai-form-generation'], lastVerified: '2026-10-17', author: 'tomer-gal', approvedBy: STANDING_APPROVAL.approval },
    category: 'build',
    title: 'איך מוסיפים שדה מחושב לטופס',
    metaTitle: 'הוספת שדה מחושב לטופס: נוסחה, מע״מ ואזהרות | Formy',
    metaDescription: 'מוסיפים ב-Formy שדה מחושב: פעולה ושדות, נוסחה עם ROUND ומע״מ 18%, משפט עוטף, ומה עושים כשמופיעה אזהרה. בכל המסלולים, עד 50 בטופס; ב-Free בתוך מגבלת 30 השאלות.',
    summary: 'מחיר כפול כמות ועוד מע״מ, צעד אחר צעד, ומה כל אזהרה בעורך אומרת.',
    terms: ['שדה מחושב', 'נוסחה', 'חישוב', 'מע״מ', 'מעמ', 'סכום', 'סה״כ', 'ROUND', 'formula'],
    publishedAt: '2026-10-17',
    updatedAt: '2026-11-15',
    feature: { to: '/features/calculated-fields', label: 'שדות מחושבים בטופס' },
  },
  {
    slug: 'continue-receipt-numbering',
    provenance: { capabilities: ['running-numbers', 'responses-view', 'responses-export'], lastVerified: '2026-10-19', author: 'tomer-gal', approvedBy: STANDING_APPROVAL.approval },
    category: 'build',
    title: 'איך ממשיכים מספור מפנקס קבלות קיים',
    metaTitle: 'מספור קבלות קיים: מספר רץ אוטומטי | Formy',
    metaDescription: 'ממשיכים ב-Formy מספור מפנקס קבלות קיים: מפעילים מספר רץ אוטומטי, קובעים את המספר הבא, קידומת וריפוד באפסים, ומתחילים סדרה חדשה. ממסלול Lite.',
    summary: 'מספר רץ לטופס קבלות: המספר הבא, קידומת שנתית, אפסים, סדרה חדשה ומה קורה בשכפול. ממסלול Lite.',
    terms: ['מספר רץ', 'מספור קבלות', 'פנקס קבלות', 'מספר קבלה', 'קידומת', 'המספר הבא', 'אפסים', 'סדרה חדשה'],
    publishedAt: '2026-10-18',
    updatedAt: '2026-11-15',
    feature: { to: '/features/responses-and-exports', label: 'תשובות, סיכום וייצוא' },
  },
  {
    slug: 'choose-client-from-list',
    provenance: { capabilities: ['field-types', 'running-numbers', 'responses-view'], lastVerified: '2026-12-06', author: 'tomer-gal', approvedBy: STANDING_APPROVAL.approval },
    category: 'build',
    title: 'איך מוסיפים לטופס רשימת לקוחות לבחירה',
    metaTitle: 'רשימת לקוחות לבחירה בטופס: הדבקה מאקסל | Formy',
    metaDescription: 'מוסיפים ב-Formy שדה בחירה עם רשימת הלקוחות שלכם: מדביקים אותה מאקסל או מ-Google Sheets, הממלא מחפש לפי שם, ואת הרשימה מעדכנים בכל זמן.',
    summary: 'שדה בחירה עם רשימת לקוחות שמדביקים מאקסל: עמודה אחת מכל שורה, חיפוש בזמן המילוי ועדכון הרשימה בהמשך.',
    terms: ['רשימת לקוחות', 'בחירה מרשימה', 'רשימה נפתחת', 'הדבקה מאקסל', 'אפשרויות בחירה', 'אישור ביצוע', 'בחירת לקוח', 'dropdown'],
    publishedAt: '2026-12-06',
    updatedAt: '2026-12-06',
    feature: { to: '/features/responses-and-exports', label: 'תשובות, סיכום וייצוא' },
  },
  {
    slug: 'add-item-rows',
    provenance: { capabilities: ['repeatable-group', 'item-rows', 'calculated-fields', 'google-sheets', 'responses-export'], lastVerified: '2026-10-17', author: 'tomer-gal', approvedBy: STANDING_APPROVAL.approval },
    category: 'build',
    title: 'איך מוסיפים לטופס רשימת פריטים',
    metaTitle: 'רשימת פריטים בטופס: משתתפים, מוצרים ושורות | Formy',
    metaDescription: 'מוסיפים ב-Formy רשימת פריטים שהממלא מרחיב בעצמו: משתתפים, מוצרים או סעיפי הוצאה, עם סיכום ושורה לכל פריט ב-Google Sheets. ממסלול Basic.',
    summary: 'שדה שהממלא מוסיף לו משתתפים, מוצרים או סעיפים בעצמו, עם סיכום ושורה לכל פריט בגיליון. ממסלול Basic.',
    terms: ['שורות פריטים', 'רשימת פריטים', 'הוספת פריט', 'משתתפים', 'רישום קבוצתי', 'שורה חוזרת', 'שדה חוזר', 'repeater'],
    publishedAt: '2026-10-17',
    updatedAt: '2026-10-17',
    feature: { to: '/features/repeatable-items', label: 'רשימת פריטים בטופס' },
  },
  {
    slug: 'add-conditional-logic',
    provenance: { capabilities: ['conditional-logic', 'signing-flow'], lastVerified: '2026-10-17', author: 'tomer-gal', approvedBy: STANDING_APPROVAL.approval },
    category: 'build',
    title: 'איך מוסיפים לוגיקה מותנית לטופס',
    metaTitle: 'לוגיקה מותנית: שאלה שמופיעה רק כשצריך | Formy',
    metaDescription: 'מגדירים ב-Formy שאלה שמופיעה, הופכת לחובה או מתמלאת לפי תשובה קודמת, ודילוג בין עמודים. בכל המסלולים. איך בודקים את הכללים ומה כל אזהרה אומרת.',
    summary: 'שאלת המשך שמופיעה רק לפי תשובה, חובה רק כשהיא מוצגת, ודילוג בין עמודים, עם בדיקה של כל הכללים.',
    terms: ['לוגיקה', 'לוגיקה מותנית', 'תנאי', 'הצגה והסתרה', 'שאלה תלויה', 'דילוג לעמוד', 'branching', 'skip logic'],
    publishedAt: '2026-10-17',
    updatedAt: '2026-10-17',
    feature: { to: '/features/conditional-logic', label: 'לוגיקה מותנית בטפסים' },
    video: 'conditional-logic-show-hide-field',
  },
  {
    slug: 'pdf-to-online-form',
    provenance: { capabilities: ['ai-chat-upload-document', 'ai-form-generation', 'document-signing-pdf', 'publish-form'], lastVerified: '2026-10-17', author: 'tomer-gal', approvedBy: STANDING_APPROVAL.approval },
    category: 'build',
    title: 'איך מעבירים טופס PDF לטופס מקוון',
    metaTitle: 'טופס PDF לטופס מקוון: העלאה, בדיקה ופרסום | Formy',
    metaDescription: 'מעלים ל-Formy טופס PDF, מסמך Word או צילום, וה-AI בונה ממנו טופס מקוון בעברית לבדיקה ולפרסום. בכל המסלולים, לפי מכסת ה-AI. וגם: חתימה על ה-PDF המקורי.',
    summary: 'מעלים PDF, Word או צילום ומקבלים טיוטה לעריכה, או מחתימים על ה-PDF המקורי כמו שהוא.',
    terms: ['PDF', 'פי די אף', 'טופס נייר', 'סריקה', 'צילום טופס', 'Word', 'וורד', 'המרה', 'דיגיטציה', 'טופס קיים'],
    publishedAt: '2026-10-17',
    updatedAt: '2026-11-15',
    feature: { to: '/features/paper-form-to-digital', label: 'הפיכת טופס נייר לדיגיטלי' },
  },
  {
    slug: 'ai-assistant-edit-form',
    provenance: { capabilities: ['ai-block-lock', 'ai-tag-fields', 'ai-chat-upload-document', 'ai-approval', 'ai-prefill-link', 'ai-signing-round', 'ai-connect-integration', 'ai-form-lifecycle', 'version-history'], lastVerified: '2026-10-17', author: 'tomer-gal', approvedBy: STANDING_APPROVAL.approval },
    category: 'build',
    title: 'איך משתמשים בעוזר ה-AI כדי לערוך טופס',
    metaTitle: 'עוזר ה-AI בעורך: איך משנים טופס בשיחה | Formy',
    metaDescription: 'משנים טופס קיים ב-Formy בשיחה עם עוזר ה-AI: בקשות, צירוף מסמכים, אישורים, ביטול ונעילת בלוקים. בכל המסלולים, לפי מכסת בקשות ה-AI החודשית.',
    summary: 'כותבים מה לשנות, מצרפים מסמך, מאשרים פעולות רגישות, מבטלים, ונועלים חלקים שאסור לגעת בהם.',
    terms: ['AI', 'בינה מלאכותית', 'עוזר AI', 'צ׳אט', 'עריכה בשיחה', 'נעילת בלוק', 'ביטול שינוי', 'ChatGPT'],
    publishedAt: '2026-10-17',
    updatedAt: '2026-11-15',
    feature: { to: '/features/ai-form-assistant', label: 'עוזר AI לעריכת טפסים' },
    video: 'create-form-with-ai',
  },
  {
    slug: 'set-up-brand-and-letterhead',
    provenance: { capabilities: ['workspace-brand', 'pdf-letterhead', 'page-background', 'form-fonts', 'response-pdf', 'team-members'], lastVerified: '2026-11-10', author: 'tomer-gal', approvedBy: STANDING_APPROVAL.approval },
    category: 'build',
    title: 'איך מגדירים מיתוג ונייר מכתבים לכל הטפסים',
    metaTitle: 'מיתוג ונייר מכתבים ל-PDF לכל הטפסים | Formy',
    metaDescription: 'מגדירים ב-Formy פעם אחת לוגו, צבע, גופן, רקע ונייר מכתבים ל-PDF, וכל טופס בסביבת העבודה משתמש בהם. טופס יכול לבחור אחרת ולחזור למיתוג. ממסלול Lite.',
    summary: 'לוגו, צבע, גופן, רקע ונייר מכתבים פעם אחת לכל הטפסים, ומה עושים כשטופס אחד צריך משהו אחר. ממסלול Lite.',
    terms: ['מיתוג', 'מיתוג ארגוני', 'נייר מכתבים', 'לוגו', 'גופן', 'פונט', 'גופן עם תגים', 'רקע', 'צבע', 'PDF', 'כותרת ותחתית', 'letterhead', 'branding', 'serif'],
    publishedAt: '2026-11-10',
    updatedAt: '2026-11-15',
    feature: { to: '/features/white-label', label: 'מיתוג ועיצוב טפסים' },
  },
  {
    slug: 'personal-prefilled-link',
    provenance: { capabilities: ['url-prefill', 'read-only-prefill', 'field-id', 'per-recipient-values', 'ai-prefill-link', 'bulk-send', 'share-link'], lastVerified: '2026-10-17', author: 'tomer-gal', approvedBy: STANDING_APPROVAL.approval },
    category: 'share',
    title: 'איך שולחים קישור אישי עם מילוי מראש',
    metaTitle: 'קישור אישי עם מילוי מראש: יצירה ושליחה | Formy',
    metaDescription: 'יוצרים ב-Formy קישור לטופס עם פרטים שכבר ממולאים לכל לקוח, נועלים ערכים שאסור לשנות ושולחים. בכל המסלולים; שליחה מרוכזת עם ערך אישי מ-Lite.',
    summary: 'קישור לטופס עם שם, חבילה או מספר לקוח שכבר ממולאים, ואיך נועלים ערך כדי שלא ישנו אותו.',
    terms: ['מילוי מראש', 'קישור אישי', 'prefill', 'פרמטרים בקישור', 'שדה מוסתר', 'שדה נעול', 'מזהה שדה', 'URL'],
    publishedAt: '2026-10-17',
    updatedAt: '2026-11-15',
    feature: { to: '/features/prefilled-links', label: 'קישורים עם מילוי מראש' },
  },
  {
    slug: 'embed-form-on-website',
    provenance: { capabilities: ['embed-form', 'share-link', 'tracking-consent', 'submission-attribution', 'barcode-scanner'], lastVerified: '2026-10-17', author: 'tomer-gal', approvedBy: STANDING_APPROVAL.approval },
    category: 'share',
    title: 'איך מטמיעים טופס באתר',
    metaTitle: 'הטמעת טופס באתר: קוד הטמעה, חלון קופץ ובעיות | Formy',
    metaDescription: 'מטמיעים טופס של Formy בכל אתר: מעתיקים את הקוד מלשונית השיתוף, מדביקים ברכיב HTML ובודקים. אפשר גם חלון קופץ. בכל המסלולים, כולל Free.',
    summary: 'קוד אחד מלשונית השיתוף, גובה שמתאים את עצמו, חלון קופץ, ומה עושים כשהטופס לא מופיע.',
    terms: ['הטמעה', 'הטמעת טופס', 'iframe', 'embed', 'קוד הטמעה', 'פופאפ', 'חלון קופץ', 'WordPress', 'וורדפרס', 'Wix', 'וויקס'],
    publishedAt: '2026-10-17',
    updatedAt: '2026-10-17',
    feature: { to: '/features/embed-forms', label: 'הטמעת טופס באתר' },
    video: 'publish-and-share-form',
  },
  {
    slug: 'form-password-and-closing-date',
    provenance: { capabilities: ['form-password', 'close-form', 'publish-form'], lastVerified: '2026-10-17', author: 'tomer-gal', approvedBy: STANDING_APPROVAL.approval },
    category: 'share',
    title: 'איך מגדירים לטופס סיסמה ותאריך סגירה',
    metaTitle: 'סיסמה ותאריך סגירה לטופס: הגדרה ובדיקה | Formy',
    metaDescription: 'מגדירים ב-Formy סיסמה לטופס, תאריך ושעת סגירה ומגבלת תגובות, וסוגרים ידנית. בכל המסלולים. מה הממלא רואה, ולמה טופס נסגר מוקדם מהצפוי.',
    summary: 'סיסמה אחת לכולם, סגירה בתאריך ובשעה או אחרי מספר תגובות, וסגירה ופתיחה ידנית.',
    terms: ['סיסמה לטופס', 'טופס מוגן', 'תאריך סגירה', 'סגירת טופס', 'מגבלת תגובות', 'הגבלת נרשמים', 'טופס סגור', 'פתיחה מחדש'],
    publishedAt: '2026-10-17',
    updatedAt: '2026-10-17',
    feature: { to: '/features/form-access-controls', label: 'סיסמה, תאריך סגירה ומגבלת תגובות' },
  },
  {
    slug: 'signing-round-signer-order',
    provenance: { capabilities: ['signing-flow', 'signing-reminders-and-returns', 'signing-otp', 'signing-delivery-channels', 'signed-documents-meter', 'signing-certificate-and-evidence', 'whatsapp-sending'], lastVerified: '2026-11-10', author: 'tomer-gal', approvedBy: STANDING_APPROVAL.approval },
    category: 'signatures',
    title: 'איך מגדירים סבב חתימות עם סדר חותמים',
    metaTitle: 'סבב חתימות עם סדר חותמים: הגדרה שלב אחר שלב | Formy',
    metaDescription: 'מגדירים ב-Formy סבב חתימות שעובר מאדם לאדם לפי הסדר: שלבים, נמענים, ערוץ שליחה, תזכורות ותוקף. בכל המסלולים; ב-Free עד 3 שלבים ו-5 מסמכים חתומים בחודש.',
    summary: 'מי חותם, מי מאשר ומי מקבל עותק, באיזה סדר, ומה עושים כשמישהו לא חותם.',
    terms: ['סבב חתימות', 'סדר חותמים', 'כמה חותמים', 'חותם נוסף', 'אישור מנהל', 'תזכורת לחותם', 'החזרה לתיקון', 'signing order'],
    publishedAt: '2026-10-17',
    updatedAt: '2026-11-15',
    feature: { to: '/features/send-for-signature', label: 'שליחת מסמך לחתימה מרחוק' },
    video: 'signing-round-rental-agreement',
  },
  {
    slug: 'bulk-send-several-signers-per-document',
    provenance: { capabilities: ['bulk-send', 'signing-flow', 'signing-otp', 'signing-delivery-channels', 'signed-documents-meter', 'signing-certificate-and-evidence', 'per-recipient-values'], lastVerified: '2026-10-23', author: 'tomer-gal', approvedBy: STANDING_APPROVAL.approval },
    category: 'signatures',
    title: 'איך שולחים בשליחה מרוכזת מסמך אחד לכמה חותמים',
    metaTitle: 'שליחה מרוכזת לחתימה: כמה חותמים בכל מסמך | Formy',
    metaDescription: 'שולחים ב-Formy מרשימה אחת מסמך לכל דירה, עסקה או תלמיד, עם כמה חותמים לפי סדר השורות. בודקים מה יישלח ומה לא, ומסמך נספר פעם אחת. ממסלול Lite, לא בימי הניסיון.',
    summary: 'מקבצים שורות ברשימה לפי עמודה כמו דירה או תיק, בודקים מה יישלח ומה לא, וכל מסמך נספר פעם אחת במכסה. ממסלול Lite, לא בימי הניסיון.',
    terms: ['שליחה מרוכזת', 'כמה חותמים במסמך', 'קיבוץ שורות', 'בדיקת שורות', 'שלב רשות', 'מייל משותף', 'בעלי דירה', 'ועד בית', 'שני הורים', 'CSV', 'bulk send'],
    publishedAt: '2026-10-23',
    updatedAt: '2026-11-15',
    feature: { to: '/features/send-for-signature', label: 'שליחת מסמך לחתימה מרחוק' },
  },
  {
    slug: 'check-signed-document',
    provenance: { capabilities: ['signature-verification', 'signing-certificate-and-evidence', 'signature-field'], lastVerified: '2026-11-05', author: 'tomer-gal', approvedBy: STANDING_APPROVAL.approval },
    category: 'signatures',
    title: 'איך בודקים מסמך שנחתם ב-Formy',
    metaTitle: 'בדיקת מסמך שנחתם ב-Formy: מזהה, קישור ותוצאה | Formy',
    metaDescription: 'בודקים מסמך חתום מול הרשומה ש-Formy שמרה: מהכפתור בדיקת חתימה בתגובה, או עם המזהה שבתעודת החתימה. מה כל תוצאה אומרת, ומה הבדיקה לא מוכיחה.',
    summary: 'מהכפתור בתגובה או מהמזהה שבתעודה: מה נבדק, מה כל תוצאה אומרת, ומה הבדיקה לא מוכיחה.',
    terms: ['אימות חתימה', 'בדיקת חתימה', 'מזהה חתימה', 'תעודת השלמה', 'מסמך חתום', 'PDF חתום', 'verify'],
    publishedAt: '2026-10-17',
    updatedAt: '2026-11-05',
    feature: { to: '/features/digital-signature', label: 'חתימה דיגיטלית בטפסים' },
  },
  {
    slug: 'add-signature-and-stamp',
    provenance: { capabilities: ['signature-stamp', 'signature-field', 'signing-flow', 'signing-certificate-and-evidence', 'signature-verification'], lastVerified: '2026-11-10', author: 'tomer-gal', approvedBy: STANDING_APPROVAL.approval },
    category: 'signatures',
    title: 'איך מוסיפים לטופס חתימה וחותמת',
    metaTitle: 'חתימה וחותמת בטופס: החותם חותם מעל החותמת | Formy',
    metaDescription: 'מוסיפים ב-Formy שדה שבו החותם מוסיף את חותמת החברה וחותם מעליה: צילום של החותמת, קובץ או חותמת שיוצרים בטופס. ב-PDF שתיהן בתיבה אחת. ממסלול Lite.',
    summary: 'שדה שבו החותם מוסיף את חותמת החברה, ממקם אותה וחותם מעליה, גם בסבב חתימות. ממסלול Lite.',
    terms: ['חותמת', 'חותמת חברה', 'חתימה וחותמת', 'חותמת גומי', 'חותמת עסק', 'חתימה על חותמת', 'צילום חותמת', 'stamp'],
    publishedAt: '2026-11-10',
    updatedAt: '2026-11-10',
    feature: { to: '/features/digital-signature', label: 'חתימה דיגיטלית בטפסים' },
  },
  {
    slug: 'export-responses-to-excel',
    provenance: { capabilities: ['responses-view', 'responses-export', 'response-pdf', 'google-sheets'], lastVerified: '2026-10-17', author: 'tomer-gal', approvedBy: STANDING_APPROVAL.approval },
    category: 'responses',
    title: 'איך מייצאים תשובות לאקסל',
    metaTitle: 'ייצוא תשובות לאקסל: שלב אחר שלב ופתרון בעיות | Formy',
    metaDescription: 'מייצאים ב-Formy את תשובות הטופס לקובץ Excel או CSV, ופותחים אותו נכון: עברית, טלפונים ושעות ב-UTC. בכל המסלולים; מעל 1,000 תגובות הקובץ מוכן ברקע.',
    summary: 'קובץ Excel מימין לשמאל מלשונית התגובות, ומה עושים עם עברית ב-CSV, טלפונים ושעות UTC.',
    terms: ['אקסל', 'Excel', 'CSV', 'XLSX', 'ייצוא', 'הורדת תשובות', 'גיליון', 'ג׳יבריש', 'UTF-8'],
    publishedAt: '2026-10-17',
    updatedAt: '2026-11-15',
    feature: { to: '/features/responses-and-exports', label: 'תשובות, סיכום וייצוא' },
    video: 'view-responses-download-pdf',
  },
  {
    slug: 'summary-totals-and-breakdown',
    provenance: { capabilities: ['summary-totals', 'calculated-fields', 'responses-export', 'save-and-continue'], lastVerified: '2026-11-10', author: 'tomer-gal', approvedBy: STANDING_APPROVAL.approval },
    category: 'responses',
    title: 'איך רואים סכום ופילוח בסיכום',
    metaTitle: 'סכום ופילוח בסיכום הטופס | Formy',
    metaDescription: 'פותחים ב-Formy את לשונית הסיכום, רואים סכום, ממוצע, מינימום ומקסימום לשדות מספריים ומחושבים, ומפלחים לפי דירה, סוג תשלום או חודש.',
    summary: 'סכומי שדות מספריים ומחושבים, פילוח לפי דירה, סוג תשלום או חודש, ומתי עדיף לייצא.',
    terms: ['סיכום', 'סה״כ', 'סכום', 'פילוח', 'סוג תשלום', 'מספר דירה', 'חודש התגובה', 'שדה מחושב', 'תגובות'],
    publishedAt: '2026-10-18',
    updatedAt: '2026-11-10',
    feature: { to: '/features/responses-and-exports', label: 'תשובות, סיכום וייצוא' },
  },
  {
    slug: 'save-and-continue-later',
    provenance: { capabilities: ['save-and-continue', 'respondent-autosave', 'partial-submissions', 'editable-submissions', 'responses-view', 'responses-export', 'summary-totals'], lastVerified: '2026-11-10', author: 'tomer-gal', approvedBy: STANDING_APPROVAL.approval },
    category: 'responses',
    title: 'איך מאפשרים למשיבים לשמור ולהמשיך אחר כך',
    metaTitle: 'שמירה והמשך אחר כך: קישור להמשך המילוי במייל | Formy',
    metaDescription: 'משיבים בטופס ארוך שומרים באמצע ומקבלים במייל קישור שממשיך מכל מכשיר, עם מה שמילאו ובאותו שלב. ממסלול Basic, מופעל כברירת מחדל, והטיוטות מופיעות בתגובות.',
    summary: 'קישור במייל שממשיך את המילוי מכל מכשיר: מה המשיב רואה, מה נשמר ומה לא, ואיפה רואים את הטיוטות בתגובות. ממסלול Basic.',
    terms: ['שמירה והמשך אחר כך', 'המשך מילוי', 'טיוטה', 'קישור להמשך', 'טופס ארוך', 'מכשיר אחר', 'שמירה באמצע', 'בתהליך', 'save and continue'],
    publishedAt: '2026-11-10',
    updatedAt: '2026-11-15',
    feature: { to: '/features/save-and-resume', label: 'שמירה והמשך מילוי' },
  },
  {
    slug: 'batch-fill-from-a-list',
    provenance: { capabilities: ['batch-fill', 'responses-view', 'response-pdf', 'bulk-send', 'contacts'], lastVerified: '2026-10-19', author: 'tomer-gal', approvedBy: STANDING_APPROVAL.approval },
    category: 'responses',
    title: 'איך יוצרים תגובה לכל שורה ברשימה במילוי מרוכז',
    metaTitle: 'מילוי מרוכז: תגובה וקבלה לכל שורה ברשימה | Formy',
    metaDescription: 'שומרים ב-Formy רשימה קבועה, כמו דירות בבניין, מסמנים שורות ומקבלים תגובה עם מספר רץ ו-PDF לכל אחת, בלי לשלוח קישור. ממסלול Lite, לא בימי הניסיון.',
    summary: 'רשימה קבועה שמדביקים פעם אחת מאקסל, ובכל חודש מסמנים מי שילם ומקבלים קבלה ממוספרת לכל אחד. ממסלול Lite, לא בימי הניסיון.',
    terms: ['מילוי מרוכז', 'רשימה', 'קבלות', 'קבלה חודשית', 'ועד בית', 'דמי ועד', 'דיירים', 'ייבוא תגובות', 'הדבקה מאקסל', 'מי לא שילם'],
    publishedAt: '2026-10-19',
    updatedAt: '2026-10-19',
    feature: { to: '/features/responses-and-exports', label: 'תשובות, סיכום וייצוא' },
  },
  {
    slug: 'turn-on-sms-notifications',
    provenance: { capabilities: ['sms-notifications', 'signing-delivery-channels', 'whatsapp-sending'], lastVerified: '2026-10-17', author: 'tomer-gal', approvedBy: STANDING_APPROVAL.approval },
    category: 'responses',
    title: 'איך מפעילים התראת SMS על תגובה חדשה',
    metaTitle: 'התראת SMS על תגובה חדשה: הגדרה ובדיקה | Formy',
    metaDescription: 'מפעילים ב-Formy התראת SMS כשמתקבלת תגובה: למספרים קבועים או לממלא שהסכים, עם תשובות מהטופס בהודעה. מ-Lite, לא בימי הניסיון.',
    summary: 'הודעה לנייד שלכם או של הממלא על כל תגובה מלאה, ההסכמה שנדרשת, ומה כל שורה בהיסטוריה אומרת. ממסלול Lite, לא בימי הניסיון.',
    terms: ['SMS', 'סמס', 'הודעה לנייד', 'התראה', 'הודעת טקסט', 'נוטיפיקציה', 'וואטסאפ'],
    publishedAt: '2026-10-17',
    updatedAt: '2026-10-17',
    feature: { to: '/features/sms-notifications', label: 'התראות SMS על טפסים' },
  },
  {
    slug: 'add-meta-pixel-or-ga4',
    provenance: { capabilities: ['tracking-consent', 'form-analytics', 'embed-form', 'submission-attribution', 'custom-domain'], lastVerified: '2026-10-17', author: 'tomer-gal', approvedBy: STANDING_APPROVAL.approval },
    category: 'responses',
    title: 'איך מוסיפים פיקסל של מטא או Google Analytics לטופס',
    metaTitle: 'פיקסל של מטא או GA4 בטופס: חיבור ובדיקה | Formy',
    metaDescription: 'מחברים לטופס ב-Formy פיקסל של מטא או Google Analytics 4, ובודקים שהאירועים מגיעים. מ-Basic ובימי הניסיון; נטען רק אחרי אישור הממלא.',
    summary: 'מדביקים מזהה בלשונית האנליטיקה, בודקים ב-Events Manager או ב-DebugView, ומבינים למה הכלי לא מדווח. ממסלול Basic ובימי הניסיון.',
    terms: ['פיקסל', 'פייסבוק', 'מטא', 'Meta Pixel', 'GA4', 'גוגל אנליטיקס', 'Google Analytics', 'GTM', 'Tag Manager', 'המרות'],
    publishedAt: '2026-10-17',
    updatedAt: '2026-11-20',
    feature: { to: '/features/conversion-tracking', label: 'מעקב המרות בטופס' },
  },
  {
    slug: 'connect-google-drive',
    provenance: { capabilities: ['google-drive', 'google-sheets', 'responses-export', 'partial-submissions'], lastVerified: '2026-10-17', author: 'tomer-gal', approvedBy: STANDING_APPROVAL.approval },
    category: 'connect',
    title: 'איך מחברים טופס ל-Google Drive',
    metaTitle: 'חיבור טופס ל-Google Drive: הגדרה ובדיקה | Formy',
    metaDescription: 'כך מחברים טופס ב-Formy ל-Google Drive: חשבון, תיקייה ראשית, תיקיות משנה לפי תשובות, ובדיקה שהקבצים הגיעו. מ-Lite; תיקיות משנה מ-Basic.',
    summary: 'קבצים וחתימות מהטופס נשמרים בתיקייה ב-Drive שלכם: החיבור, התיקיות, הבדיקה ומה עושים כשקובץ לא הגיע. ממסלול Lite; תיקיות משנה ממסלול Basic.',
    terms: ['גוגל דרייב', 'Google Drive', 'דרייב', 'העלאת קבצים', 'תיקייה לכל לקוח', 'שמירת קבצים', 'קבצים'],
    publishedAt: '2026-10-17',
    updatedAt: '2026-10-17',
    feature: { to: '/features/google-drive-integration', label: 'שמירת קבצים מטופס ב-Google Drive' },
  },
  {
    slug: 'connect-chatgpt-or-claude',
    provenance: { capabilities: ['connect-ai-assistants', 'api-tokens'], lastVerified: '2026-11-12', author: 'tomer-gal', approvedBy: STANDING_APPROVAL.approval },
    category: 'connect',
    title: 'איך מחברים את ChatGPT או Claude ל-Formy',
    metaTitle: 'חיבור ChatGPT או Claude ל-Formy דרך MCP: מדריך | Formy',
    metaDescription: 'מחברים את Claude או ChatGPT לחשבון Formy דרך MCP: הכתובת, האישור ב-Formy, בחירת טפסים ושדות, הרשאה לטיוטות וניתוק. בכל מסלולי Formy.',
    summary: 'הכתובת שמוסיפים בעוזר, האישור ב-Formy, איך מגבילים לטפסים ולשדות, איך נותנים לעוזר ליצור ולערוך טיוטות, ואיך מנתקים.',
    terms: ['ChatGPT', 'Claude', 'MCP', 'קלוד', 'צ׳אט GPT', 'עוזר AI', 'connector', 'מחבר', 'Cursor'],
    publishedAt: '2026-10-17',
    updatedAt: '2026-11-12',
    feature: { to: '/features/ai-assistants', label: 'חיבור עוזרי AI ל-Formy' },
  },
])
