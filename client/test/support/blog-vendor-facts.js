// Every other product that Formy's comparison posts and /blog/free-digital-signature
// name, and for each fact about such a product the day we read it. Test data:
// nothing renders it, and it lives under test/ so the content scans that read
// data/ don't count its quotes of the posts twice.
//
// The rule (lane H, H1b; the coordinator's ruling of 18 Nov 2026, 18:35): on
// the day a post ships, every vendor fact it renders was read no more than
// VENDOR_FACT_MAX_AGE_DAYS before the post's `updatedAt`, and the post shows
// that day. test/unit/blog-vendor-facts.test.ts checks it against the post data
// alone, with no clock, so a later `updatedAt` (the date step at release) fails
// the check instead of shipping a fact past its 90 days. Remove the fact, or
// read it again under docs/competitive/hosts.md and date the new read.
//
// `facts`: a fact about another product, with `readOn` (YYYY-MM-DD), a `quote`
// that appears word for word in one rendered string of the post, and the
// `record` (path:line) of the read that says what the quote says on that day:
// docs/competitive/landscape-israel.md section 0 for 10 October,
// docs/seo/briefs/compare/_batch-2026-10-17-refresh.md for 17 October,
// docs/competitive/make-2026-10-15.md for Make's one fact of 15 October. (The
// pricing post's 5 September facts left on 20 Nov 2026, lane H's H1c, before
// their 90 days ran out on 4 December.) A fact
// whose record does not say it, on the date the post shows, leaves the post (the
// coordinator's rulings of 18 Nov 2026, 20:11 and 20:13, and 21:08 for Make).
// `names`: the product is named without a fact about it, for one `reason`:
//   not-covered        named only to say the post does not cover it
//   formy-link         the label of a link to Formy's own page about it
//   formy-integration  Formy's own card or connection, named after the platform
//   formy-app-status   the state of Formy's own app in the platform's catalogue
//                      (docs/marketplaces/make.md)
//   step-name          a trigger, step or node name, nominative only, in a how-to
//                      step, in the paragraph that says where the address is made,
//                      or in the table row that names the module (the host-verdict
//                      ruling of 18 Nov 2026, 12:22, item 7)
// Every mention of a product in a rendered string has to sit inside a quote of
// its own entry, and so does every string of a section or table whose heading
// names a product.

export const VENDOR_FACT_MAX_AGE_DAYS = 90

export const VENDOR_NAME_REASONS = ['not-covered', 'formy-link', 'formy-integration', 'formy-app-status', 'step-name']

// Products the check looks for. Hebrew "טופסי" is left out on purpose: it is
// also the plural construct of "טופס" ("טופסי הצטרפות").
export const BLOG_VENDOR_NAMES = [
  'Tofsy', 'easy2sign', 'PowerDoc', 'SignFlow', 'IsraeliSign', 'קומסיין', 'Comsign', 'ComSign', 'WeSign',
  'Adobe', 'Acrobat', 'SimpleSign', 'Frondy', 'Google Forms', 'Jotform', 'Tally', 'Gravity Forms', 'WordPress',
  'Make', 'Integromat', 'Zapier', 'n8n', 'DocuSign', 'Wix', 'Typeform', 'SurveyMonkey', 'Microsoft', 'Fillout',
  'EasyDo', 'iForms', 'iSign', '2SIGN', 'PandaDoc', 'Zoho', 'Kutools', 'A-PDF', 'PyMuPDF', 'Foxit', 'Aspose',
]

export const BLOG_VENDOR_FACTS = {
  // Lane H, H1c (the coordinator's ruling of 20 Nov 2026, 08:58, item 1): the bulk-update guide's tool table, read
  // in the vendors' own documentation on 16 October 2026 (rows G6-G15 of docs/seo/decision-log/2026-10-16-document-studio-seo-geo.md).
  // The Microsoft Learn sentences left (the coordinator's ruling of 20 Nov 2026, 08:46); Infix and Apryse left
  // (provisional verdict 1, docs/competitive/hosts-h1c-2026-11-20.md).
  'bulk-update-pdf-word-forms': {
    facts: [
      { vendor: 'Acrobat', readOn: '2026-10-16', quote: 'חיפוש בקובצי PDF ב-Acrobat', record: 'docs/seo/decision-log/2026-10-16-document-studio-seo-geo.md:376' },
      { vendor: 'Adobe', readOn: '2026-10-16', quote: 'Adobe', record: 'docs/seo/decision-log/2026-10-16-document-studio-seo-geo.md:376' },
      { vendor: 'Acrobat', readOn: '2026-10-16', quote: 'עריכת טקסט בקובצי PDF ב-Acrobat', record: 'docs/seo/decision-log/2026-10-16-document-studio-seo-geo.md:377' },
      { vendor: 'Adobe', readOn: '2026-10-16', quote: 'Adobe Acrobat | לפי Adobe, סרגל החיפוש מחליף טקסט בקובץ הפתוח, מופע אחר מופע. בחיפוש בכמה קבצים אין אפשרות להחליף. | עריכת טקסט דורשת שהגופן יהיה מותקן; כשהגופן רק מוטמע בקובץ, אפשר לשנות רק צבע וגודל. כותרת, תחתית או סימן מים אפשר להוסיף לכמה קבצים, אבל זו תוספת, לא החלפה של טקסט קיים.', record: 'docs/seo/decision-log/2026-10-16-document-studio-seo-geo.md:376,377,379' },
      { vendor: 'Acrobat', readOn: '2026-10-16', quote: 'Adobe Acrobat | לפי Adobe, סרגל החיפוש מחליף טקסט בקובץ הפתוח, מופע אחר מופע. בחיפוש בכמה קבצים אין אפשרות להחליף. | עריכת טקסט דורשת שהגופן יהיה מותקן; כשהגופן רק מוטמע בקובץ, אפשר לשנות רק צבע וגודל. כותרת, תחתית או סימן מים אפשר להוסיף לכמה קבצים, אבל זו תוספת, לא החלפה של טקסט קיים.', record: 'docs/seo/decision-log/2026-10-16-document-studio-seo-geo.md:376,377,379' },
      { vendor: 'Kutools', readOn: '2026-10-16', quote: 'למשל Batch Replace של Kutools for Word: לפי היצרן, כמה כללי החלפה על כמה מסמכים בבת אחת, גם בכותרות, בתחתיות ובתיבות טקסט.', record: 'docs/seo/decision-log/2026-10-16-document-studio-seo-geo.md:381' },
      { vendor: 'A-PDF', readOn: '2026-10-16', quote: 'עורך PDF שולחני | למשל A-PDF Text Replace, שמחליף טקסט בקובצי PDF רבים ב-Windows. | בעמוד המוצר של A-PDF Text Replace אין התייחסות לעברית, לכתיבה מימין לשמאל או לגופנים חלקיים.', record: 'docs/seo/decision-log/2026-10-16-document-studio-seo-geo.md:383' },
      { vendor: 'PyMuPDF', readOn: '2026-10-16', quote: 'ספריית PyMuPDF, וגם ערכות פיתוח כמו של Foxit ושל Aspose, מאפשרות לכתוב החלפה אוטומטית.', record: 'docs/seo/decision-log/2026-10-16-document-studio-seo-geo.md:384,385' },
      { vendor: 'Foxit', readOn: '2026-10-16', quote: 'ספריית PyMuPDF, וגם ערכות פיתוח כמו של Foxit ושל Aspose, מאפשרות לכתוב החלפה אוטומטית.', record: 'docs/seo/decision-log/2026-10-16-document-studio-seo-geo.md:385' },
      { vendor: 'Aspose', readOn: '2026-10-16', quote: 'ספריית PyMuPDF, וגם ערכות פיתוח כמו של Foxit ושל Aspose, מאפשרות לכתוב החלפה אוטומטית.', record: 'docs/seo/decision-log/2026-10-16-document-studio-seo-geo.md:385' },
      { vendor: 'PyMuPDF', readOn: '2026-10-16', quote: 'לפי התיעוד של PyMuPDF, כתיבה מימין לשמאל לא מיישרת את הטקסט, וטקסט שנכתב במקום טקסט שנמחק תומך רק בגופני הבסיס של PDF ובגופני CJK.', record: 'docs/seo/decision-log/2026-10-16-document-studio-seo-geo.md:384' },
    ],
    names: [],
  },
  // Lane H, H1c (the coordinator's ruling of 18 Nov 2026, 21:08): the software comparison renders no other product's
  // fact after H1c; registered so that one cannot return without its record.
  'digital-signature-software-comparison': {
    facts: [],
    names: [],
  },
  'digital-signature-software-israel': {
    facts: [
      { vendor: 'Tofsy', readOn: '2026-10-10', quote: 'את הנתונים על Tofsy ו-PowerDoc קראנו בעמודים הפומביים שלהם ב-10 באוקטובר 2026', record: 'docs/competitive/landscape-israel.md:28' },
      { vendor: 'PowerDoc', readOn: '2026-10-10', quote: 'את הנתונים על Tofsy ו-PowerDoc קראנו בעמודים הפומביים שלהם ב-10 באוקטובר 2026', record: 'docs/competitive/landscape-israel.md:30' },
      { vendor: 'SignFlow', readOn: '2026-10-17', quote: 'ועל SignFlow ב-17 באוקטובר 2026', record: 'docs/seo/briefs/compare/_batch-2026-10-17-refresh.md:143' },
      { vendor: 'Tofsy', readOn: '2026-10-10', quote: 'הטבלה מסכמת את מה שקראנו בעמודים הפומביים של Tofsy ו-PowerDoc ב-10 באוקטובר 2026', record: 'docs/competitive/landscape-israel.md:28' },
      { vendor: 'PowerDoc', readOn: '2026-10-10', quote: 'הטבלה מסכמת את מה שקראנו בעמודים הפומביים של Tofsy ו-PowerDoc ב-10 באוקטובר 2026', record: 'docs/competitive/landscape-israel.md:30' },
      { vendor: 'SignFlow', readOn: '2026-10-17', quote: 'ושל SignFlow ב-17 באוקטובר 2026', record: 'docs/seo/briefs/compare/_batch-2026-10-17-refresh.md:143' },
      { vendor: 'Tofsy', readOn: '2026-10-10', quote: 'Tofsy | טפסים חתומים בחודש (באפליקציה) | API במסלול Basic ו-Webhook במסלול Pro | 10 באוקטובר 2026', record: 'docs/competitive/landscape-israel.md:28' },
      { vendor: 'SignFlow', readOn: '2026-10-17', quote: 'SignFlow | קרדיטים בדולרים | קרדיטים תקפים 365 יום; בעמוד התמחור כתוב "ללא הגבלה על מספר החותמים"', record: 'docs/seo/briefs/compare/_batch-2026-10-17-refresh.md:143,145' },
      { vendor: 'PowerDoc', readOn: '2026-10-10', quote: 'PowerDoc | שליחות בחודש או בשנה | שליחה בוואטסאפ כהרחבה | 10 באוקטובר 2026', record: 'docs/competitive/landscape-israel.md:30' },
    ],
    names: [
      { vendor: 'IsraeliSign', reason: 'not-covered', quote: 'יש גם מערכות שאינן בטבלה, כמו IsraeliSign' },
      { vendor: 'SimpleSign', reason: 'not-covered', quote: 'SimpleSign ו-Frondy' },
      { vendor: 'Frondy', reason: 'not-covered', quote: 'SimpleSign ו-Frondy' },
      { vendor: 'easy2sign', reason: 'not-covered', quote: 'גם easy2sign וקומסיין אינן בה, כי בדקנו אותן עבור העמוד הזה לפני יותר מ-90 יום' },
      { vendor: 'קומסיין', reason: 'not-covered', quote: 'גם easy2sign וקומסיין אינן בה, כי בדקנו אותן עבור העמוד הזה לפני יותר מ-90 יום' },
    ],
  },
  'digital-signature-pricing-israel': {
    facts: [
      { vendor: 'easy2sign', readOn: '2026-10-10', quote: 'easy2sign מפרסם מחירים ללא מע״מ', record: 'docs/competitive/landscape-israel.md:24,31' },
      { vendor: 'Tofsy', readOn: '2026-10-10', quote: 'בסיס המע״מ והמחיר הסופי בקופה של Tofsy לא אומתו בבדיקה הזאת', record: 'docs/competitive/landscape-israel.md:28' },
      { vendor: 'easy2sign', readOn: '2026-10-10', quote: 'מחירון easy2sign מתאר מסמכים לחודש', record: 'docs/competitive/landscape-israel.md:31' },
      { vendor: 'Tofsy', readOn: '2026-10-10', quote: 'חבילות Tofsy מתארות טפסים חתומים בחודש', record: 'docs/competitive/landscape-israel.md:28' },
      { vendor: 'Tofsy', readOn: '2026-10-10', quote: 'עמוד המסלולים באתר Tofsy עדיין מציג הצעה אחרת', record: 'docs/competitive/landscape-israel.md:29' },
      { vendor: 'PowerDoc', readOn: '2026-10-10', quote: 'מחירון PowerDoc סופר שליחות, ונכון ל-10 באוקטובר 2026 מציע גם חיוב חודשי לצד החבילה השנתית', record: 'docs/competitive/landscape-israel.md:30' },
      { vendor: 'PowerDoc', readOn: '2026-10-10', quote: 'היתרה מתאפסת בסוף כל תקופה, והמחירים אינם כוללים מע״מ (האתר של PowerDoc)', record: 'docs/competitive/landscape-israel.md:24,30' },
      { vendor: 'easy2sign', readOn: '2026-10-10', quote: 'easy2sign | ₪29 לחודש | 25 מסמכים לחודש', record: 'docs/competitive/landscape-israel.md:24,31' },
      { vendor: 'easy2sign', readOn: '2026-10-10', quote: 'easy2sign | ₪49 לחודש | 100 מסמכים לחודש', record: 'docs/competitive/landscape-israel.md:24,31' },
      { vendor: 'easy2sign', readOn: '2026-10-10', quote: 'easy2sign | ₪125 לחודש | 250 מסמכים לחודש', record: 'docs/competitive/landscape-israel.md:24,31' },
      { vendor: 'Tofsy', readOn: '2026-10-10', quote: 'Tofsy Lite | ₪39.90 לחודש או ₪418.80 לשנה', record: 'docs/competitive/landscape-israel.md:28' },
      { vendor: 'Tofsy', readOn: '2026-10-10', quote: 'Tofsy Basic | ₪69.90 לחודש או ₪718.80 לשנה', record: 'docs/competitive/landscape-israel.md:28' },
      { vendor: 'Tofsy', readOn: '2026-10-10', quote: 'Tofsy Pro | ₪114.90 לחודש או ₪1,198.80 לשנה', record: 'docs/competitive/landscape-israel.md:28' },
      { vendor: 'PowerDoc', readOn: '2026-10-10', quote: 'PowerDoc | ₪35 לחודש או ₪350 לשנה', record: 'docs/competitive/landscape-israel.md:24,30' },
      { vendor: 'PowerDoc', readOn: '2026-10-10', quote: 'PowerDoc | ₪57 לחודש או ₪564 לשנה', record: 'docs/competitive/landscape-israel.md:24,30' },
      { vendor: 'PowerDoc', readOn: '2026-10-10', quote: 'PowerDoc | ₪99 לחודש או ₪1,068 לשנה', record: 'docs/competitive/landscape-israel.md:24,30' },
      // Facts outside the vendor section (the opening section, the closing section, the answers) show no date of
      // their own; the intro's 10 October read dates them.
      { vendor: 'Tofsy', readOn: '2026-10-10', quote: 'Tofsy מפרסם אינטגרציות במסלולים הגבוהים', record: 'docs/competitive/landscape-israel.md:28' },
      { vendor: 'easy2sign', readOn: '2026-10-10', quote: 'easy2sign ו-PowerDoc מפרסמים מחירים ללא מע״מ', record: 'docs/competitive/landscape-israel.md:24,31' },
      { vendor: 'PowerDoc', readOn: '2026-10-10', quote: 'easy2sign ו-PowerDoc מפרסמים מחירים ללא מע״מ', record: 'docs/competitive/landscape-israel.md:24,30' },
      { vendor: 'Tofsy', readOn: '2026-10-10', quote: 'בסיס המס והמחיר הסופי בקופה של Tofsy לא אומתו', record: 'docs/competitive/landscape-israel.md:28' },
    ],
    names: [
      { vendor: 'Tofsy', reason: 'formy-link', quote: 'להשוואה ממוקדת אפשר לקרוא על Tofsy ו-easy2sign' },
      { vendor: 'easy2sign', reason: 'formy-link', quote: 'להשוואה ממוקדת אפשר לקרוא על Tofsy ו-easy2sign' },
    ],
  },
  'digital-signature-hidden-costs': {
    facts: [
      { vendor: 'PowerDoc', readOn: '2026-10-10', quote: 'את המספרים של PowerDoc קראנו בעמודי התמחור הפומביים שלהם ב-10 באוקטובר 2026', record: 'docs/competitive/landscape-israel.md:30' },
      { vendor: 'SignFlow', readOn: '2026-10-17', quote: 'ואת אלה של SignFlow ב-17 באוקטובר 2026', record: 'docs/seo/briefs/compare/_batch-2026-10-17-refresh.md:143,145' },
      { vendor: 'PowerDoc', readOn: '2026-10-10', quote: 'PowerDoc כוללים 10 תבניות בכל מסלול', record: 'docs/competitive/landscape-israel.md:30' },
      { vendor: 'PowerDoc', readOn: '2026-10-10', quote: 'אצל PowerDoc משתמש נוסף עולה 319 ₪ לשנה או 29 ₪ לחודש', record: 'docs/competitive/landscape-israel.md:30' },
      { vendor: 'PowerDoc', readOn: '2026-10-10', quote: 'PowerDoc מוכרים קרדיטים לשליחה בוואטסאפ בנפרד מהמסלול', record: 'docs/competitive/landscape-israel.md:30' },
      { vendor: 'SignFlow', readOn: '2026-10-17', quote: 'בעמוד התמחור של SignFlow, כפי שנבדק ב-17 באוקטובר 2026, מופיעה שורה שלמה של תוספות מעבר לקרדיטים', record: 'docs/seo/briefs/compare/_batch-2026-10-17-refresh.md:143,145' },
      { vendor: 'PowerDoc', readOn: '2026-10-10', quote: 'PowerDoc, למשל, מפרסמים מחירים לפני מע״מ', record: 'docs/competitive/landscape-israel.md:24,30' },
      { vendor: 'PowerDoc', readOn: '2026-10-10', quote: 'PowerDoc מציינים במפורש שיתרת השליחות מתאפסת בסוף כל תקופה', record: 'docs/competitive/landscape-israel.md:30' },
      { vendor: 'PowerDoc', readOn: '2026-10-10', quote: 'PowerDoc מציינים שהיתרה מתאפסת בסוף כל תקופה', record: 'docs/competitive/landscape-israel.md:30' },
    ],
    names: [],
  },
  // The coordinator's ruling of 18 Nov 2026, 21:08: the post moves to the ship day, so it joins the rule. Its
  // free plans table shows 17 October 2026, and each cell is what the record of that read states.
  'free-digital-signature': {
    facts: [
      { vendor: 'SimpleSign', readOn: '2026-10-17', quote: 'SimpleSign נותנים עשר שליחות בכל חודש, כלומר עד 120 בשנה', record: 'docs/seo/briefs/compare/_batch-2026-10-17-refresh.md:151' },
      { vendor: 'PowerDoc', readOn: '2026-10-17', quote: 'PowerDoc נותנים עשר שליחות, שהן עשר ותו לא', record: 'docs/seo/briefs/compare/_batch-2026-10-17-refresh.md:120' },
      { vendor: 'SimpleSign', readOn: '2026-10-17', quote: 'SimpleSign | 10 שליחות בחודש | מתחדש חודשית | מסמך אחד', record: 'docs/seo/briefs/compare/_batch-2026-10-17-refresh.md:151' },
      { vendor: 'Tofsy', readOn: '2026-10-17', quote: 'Tofsy | באפליקציה: 5 טפסים חתומים; בעמוד המסלולים: 100 שליחות בשנה | בעמוד המסלולים שנתי | 30 מגה אחסון; המקורות סותרים, ולכן כדאי לאמת מולם', record: 'docs/seo/briefs/compare/_batch-2026-10-17-refresh.md:129,130,131' },
      { vendor: 'PowerDoc', readOn: '2026-10-17', quote: 'PowerDoc | 10 שליחות | חד-פעמי | —', record: 'docs/seo/briefs/compare/_batch-2026-10-17-refresh.md:120' },
      { vendor: 'SignFlow', readOn: '2026-10-17', quote: 'SignFlow | בעמוד התמחור: 3 קרדיטים; בשאלות הנפוצות: עד 5 מסמכים בחודש | בעמוד התמחור חד-פעמי, בשאלות הנפוצות חודשי | המקורות סותרים, ולכן כדאי לאמת מולם; המחירון נקוב בדולרים, וקרדיטים תקפים 365 יום', record: 'docs/seo/briefs/compare/_batch-2026-10-17-refresh.md:144,143' },
      { vendor: 'SimpleSign', readOn: '2026-10-17', quote: 'SimpleSign נותנים עשר שליחות בכל חודש, עם מסמך אחד', record: 'docs/seo/briefs/compare/_batch-2026-10-17-refresh.md:151' },
      { vendor: 'SimpleSign', readOn: '2026-10-17', quote: 'SimpleSign נותנים 10 שליחות בחודש, לעומת 5 מסמכים חתומים בחודש ב-Formy (נבדק ב-17 באוקטובר 2026)', record: 'docs/seo/briefs/compare/_batch-2026-10-17-refresh.md:151' },
      { vendor: 'SimpleSign', readOn: '2026-10-17', quote: 'המסלול החינמי המתחדש הגדול בטבלה הוא של SimpleSign: עשר שליחות בחודש, עם מסמך אחד', record: 'docs/seo/briefs/compare/_batch-2026-10-17-refresh.md:151' },
      { vendor: 'Tofsy', readOn: '2026-10-17', quote: 'ב-Tofsy המקורות סותרים — האפליקציה מציגה 5 טפסים חתומים, ועמוד המסלולים מאה שליחות בשנה', record: 'docs/seo/briefs/compare/_batch-2026-10-17-refresh.md:129,130' },
    ],
    names: [],
  },
  'make-vs-zapier-vs-n8n': {
    // The coordinator's ruling of 18 Nov 2026, 21:08: Make is held to the same record bar. Its one fact on
    // record is the credits fact (commit b457e205e, help.make.com/credits, transcribed in docs/competitive/make-2026-10-15.md).
    facts: [
      { vendor: 'Make', readOn: '2026-10-15', quote: 'Make: תמחור לפי קרדיטים', record: 'docs/competitive/make-2026-10-15.md:9' },
      { vendor: 'Make', readOn: '2026-10-15', quote: 'את הנתונים על Make בפרק הזה קראנו באתר של Make ב-15 באוקטובר 2026', record: 'docs/competitive/make-2026-10-15.md:9' },
      { vendor: 'Make', readOn: '2026-10-15', quote: 'התמחור נמדד בקרדיטים, שהחליפו את המונח "פעולות"', record: 'docs/competitive/make-2026-10-15.md:9' },
      { vendor: 'Make', readOn: '2026-10-15', quote: 'Make בחיבור טפסים, בקצרה (התמחור לפי האתר של Make, כפי שנקרא ב-15 באוקטובר 2026)', record: 'docs/competitive/make-2026-10-15.md:9' },
      { vendor: 'Make', readOn: '2026-10-15', quote: 'מה בודקים | Make', record: 'docs/competitive/make-2026-10-15.md:9' },
      { vendor: 'Make', readOn: '2026-10-15', quote: 'בסיס החיוב | קרדיטים — כל מודול שרץ נספר', record: 'docs/competitive/make-2026-10-15.md:9' },
      { vendor: 'Make', readOn: '2026-10-15', quote: 'Make סופרת קרדיט לכל מודול שרץ באפליקציות שאינן AI, כך שתהליך עם יותר מודולים עולה יותר מתהליך קצר באותו מספר תגובות (לפי האתר של Make ב-15 באוקטובר 2026)', record: 'docs/competitive/make-2026-10-15.md:9' },
      { vendor: 'Make', readOn: '2026-10-15', quote: 'Make, למשל, סופרת קרדיט לכל מודול שרץ באפליקציות שאינן AI, כך שתהליך עם יותר מודולים צורך יותר (לפי האתר של Make ב-15 באוקטובר 2026)', record: 'docs/competitive/make-2026-10-15.md:9' },
    ],
    names: [
      { vendor: 'Make', reason: 'formy-integration', quote: 'איך עובד החיבור ל-Make' },
      { vendor: 'Make', reason: 'formy-integration', quote: 'איך מחברים אותו ל-Make או לפלטפורמה אחרת' },
      { vendor: 'Make', reason: 'formy-link', quote: 'למדריך ייעודי ל-Make יש עמוד נפרד' },
      { vendor: 'Zapier', reason: 'step-name', quote: 'צעד Webhooks by Zapier ב-Zapier' },
      { vendor: 'n8n', reason: 'step-name', quote: 'צומת Webhook ב-n8n' },
      { vendor: 'Make', reason: 'formy-integration', quote: 'בחרו בכרטיס Make' },
      { vendor: 'Zapier', reason: 'step-name', quote: 'צעד Webhooks ב-Zapier' },
      { vendor: 'Make', reason: 'formy-integration', quote: 'בכרטיס Make, או בכרטיס התראת Webhook עבור Zapier ו-n8n' },
      { vendor: 'Zapier', reason: 'formy-integration', quote: 'בכרטיס Make, או בכרטיס התראת Webhook עבור Zapier ו-n8n' },
      { vendor: 'n8n', reason: 'formy-integration', quote: 'בכרטיס Make, או בכרטיס התראת Webhook עבור Zapier ו-n8n' },
      { vendor: 'Make', reason: 'formy-integration', quote: 'כרטיס Make שולח בלעדיו' },
      { vendor: 'Make', reason: 'formy-integration', quote: 'ב-Formy כרטיס Make נערך בתוך המוצר' },
      { vendor: 'Make', reason: 'formy-app-status', quote: 'אפליקציית Formy ל-Make אינה מופיעה כרגע בספריית האפליקציות הציבורית של Make ובחיפוש האפליקציות בתוך Make' },
      { vendor: 'Make', reason: 'formy-integration', quote: 'כרטיס Make שולח בלי חתימה' },
      { vendor: 'Make', reason: 'formy-app-status', quote: 'האם יש אפליקציית Formy מוכנה בתוך Make?' },
      { vendor: 'Make', reason: 'formy-app-status', quote: 'לא בספריית האפליקציות הציבורית של Make' },
      { vendor: 'Make', reason: 'formy-integration', quote: 'ומדביקים אותה בטופס, בכרטיס Make' },
      { vendor: 'Make', reason: 'formy-integration', quote: 'כרטיס Make ב-Formy נערך בתוך המוצר עצמו' },
      { vendor: 'Make', reason: 'formy-app-status', quote: 'ולא על מודול שפורסם בספריית האפליקציות של Make' },
      { vendor: 'Make', reason: 'formy-link', quote: 'מדריך מלא: חיבור טופס ל-Make שלב אחר שלב' },
      // The module the reader adds in Make, which Formy's own card takes (MakeIntegration.vue).
      { vendor: 'Make', reason: 'step-name', quote: 'מודול Custom webhook ב-Make' },
      { vendor: 'Make', reason: 'step-name', quote: 'איך מקבלים את התגובה מ-Formy | מודול Custom webhook' },
      { vendor: 'Make', reason: 'step-name', quote: 'יוצרים כתובת ב-Make' },
      { vendor: 'Make', reason: 'formy-integration', quote: 'כרטיס Make ששולח כל תגובה לתהליך ב-Make' },
    ],
  },
}
