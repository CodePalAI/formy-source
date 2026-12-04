/**
 * @fileoverview The real product screenshots the workflow guides show, each
 * next to the stage it illustrates (components/pages/guides/GuideFigure.vue).
 *
 * No new captures: every file is one another plan item captured from a local
 * run of Formy with invented demo data, and already ships with its capability
 * page. `source` names the module and key that page reads it from; the file,
 * its size and its alt text are copied from there, and
 * test/unit/workflow-guides.test.ts fails if any of them drifts, so the alt
 * text keeps describing the actual image. The caption is the guide's own: it
 * says what the image shows in the guide's context, and that the data is
 * invented. /img/** is served as immutable, so a new capture needs a new file
 * name in its own module first.
 */

const shot = (entry) => Object.freeze(entry)

export const GUIDE_FIGURES = Object.freeze({
  prefillPhone: shot({
    source: 'data/seo/prefilled-links.js SCREENSHOTS.phone',
    webp: '/img/product/prefilled-links-phone-he.webp',
    jpg: '/img/product/prefilled-links-phone-he.jpg',
    width: 640,
    height: 999,
    display: 'phone',
    alt: 'הטופס כפי שנפתח בטלפון מהקישור הממולא: בשדה הראשון כתוב ״דנה כהן״ ואפשר לערוך אותו, ב״חבילה״ מסומנת ״חבילה 2״ והאפשרויות אפורות ונעולות, ב״מחיר חודשי (₪)״ כתוב 13000 בשדה אפור ונעול, ״טלפון״ ו״תאריך התחלה מבוקש״ ריקים, ובסוף הכפתור ״שליחה״.',
    caption: 'כך נראה קישור אישי עם מילוי מראש בטלפון: מה שמילאתם מראש כבר כתוב, שדה נעול מוצג באפור ואי אפשר לשנות אותו, ואת השאר ממלאים. בצילום טופס לדוגמה. צילום מסך מהמוצר בהרצה מקומית, עם נתונים בדויים.',
  }),
  prefillShare: shot({
    source: 'data/seo/prefilled-links.js SCREENSHOTS.share',
    webp: '/img/product/prefilled-links-share-he.webp',
    jpg: '/img/product/prefilled-links-share-he.jpg',
    width: 840,
    height: 1045,
    display: 'narrow',
    alt: 'החלון ״מילוי מראש לטופס דרך ה-URL״ בלשונית השיתוף של Formy: בשדה ״חבילה״ מסומנת ״חבילה 2״, בשדה ״מחיר חודשי (₪)״ כתוב 13000, הטלפון ו״תאריך התחלה מבוקש״ ריקים, ובשדה ״מספר לקוח (שדה מוסתר)״ כתוב C-1042. מתחת הכפתור ״יצירת URL עם מילוי מראש״, ובחלק ״כתובת מילוי מראש״ הקישור שנוצר והכפתור ״העתקת כתובת״.',
    caption: 'החלון שבו יוצרים קישור אישי: ממלאים רק את מה שצריך להגיע מלא, גם בשדה נעול ובשדה מוסתר, ומעתיקים את הכתובת. צילום מסך מהמוצר בהרצה מקומית, עם נתונים בדויים.',
  }),
  roundSettings: shot({
    source: 'data/seo/signature-screenshots.js SIGNATURE_SCREENSHOTS.roundSettings',
    webp: '/img/product/signing-round-settings-he.webp',
    jpg: '/img/product/signing-round-settings-he.jpg',
    width: 1200,
    height: 631,
    alt: 'הקטע "סבב חתימות" בהגדרות טופס ב-Formy: המתג "הפעלת סבב חתימות" פועל, עם ההסבר "לאחר שליחת הטופס, הוא יישלח לגורמים שהגדרתם — אחד אחרי השני."; המתג "יידוע משיב הטופס על סבב החתימות" פועל; "הפעלת הסבב רק בתנאים מסוימים" כבוי; ובשורה "סדר הסבב": משיב הטופס, אישור מנהלת התפעול, חתימת נציגת העסק ועותק להנהלת החשבונות.',
    caption: 'סבב החתימות בהגדרות הטופס: הסבב מופעל, ובשורה ״סדר הסבב״ השלבים שמקבלים את המסמך אחד אחרי השני, אחרי משיב הטופס. בצילום סבב לדוגמה עם אישור, חתימה ועותק. צילום מסך מהמוצר, עם נתונים בדויים.',
  }),
  roundTimeline: shot({
    source: 'data/seo/signature-screenshots.js SIGNATURE_SCREENSHOTS.roundTimeline',
    webp: '/img/product/signing-round-timeline-he.webp',
    jpg: '/img/product/signing-round-timeline-he.jpg',
    width: 1248,
    height: 674,
    alt: 'ציר "סבב החתימות" בחלון תגובה ב-Formy, בסטטוס "ממתין לחתימה", עם הכפתורים "הורדת כל הגרסאות", "שליחת תזכורת" ו"ביטול הסבב". משיב הטופס הושלם ב-16.10.2026, 18:43; ל"אישור מנהלת התפעול" (michal.ops@example.com) הבקשה נשלחה באותה דקה, עם הקישור "החלפת נמען"; ל"חתימת נציגת העסק" עדיין לא נשלחה בקשה; ול"עותק להנהלת החשבונות" יישלח עותק כשהמסמך יגיע לשלב הזה.',
    caption: 'המעקב אחרי הסבב בתוך התגובה: מי השלים, למי נשלחה בקשה ומי עוד מחכה, עם הכפתורים להורדת הגרסאות, לתזכורת ולביטול. צילום מסך מהמוצר, עם נתונים בדויים.',
  }),
  signerPhone: shot({
    source: 'data/seo/signature-screenshots.js SIGNATURE_SCREENSHOTS.signerPhone',
    webp: '/img/product/signing-signer-phone-he.webp',
    jpg: '/img/product/signing-signer-phone-he.jpg',
    width: 780,
    height: 1688,
    display: 'phone',
    alt: 'עמוד החתימה של משתתפת בסבב, בטלפון: חתימה שצוירה במסגרת והכפתור "נקה"; ההסבר "החתימה שלך נחתמת אלקטרונית. בעת החתימה נתעד את מועד החתימה, כתובת ה-IP והדפדפן שלך, וטביעת אצבע קריפטוגרפית של מה שאישרת, כדי שניתן יהיה לזהות שינוי שייעשה ברשומה לאחר מכן. זוהי חתימה אלקטרונית רגילה."; תיבת הסימון המסומנת "עיינתי במה שמוצג למעלה, ואני מסכים/ה לחתום עליו באופן אלקטרוני, בכוונה שחתימה זו תחייב אותי."; השדה "לחלופין, הקלידו את שמכם המלא" ושדה "הערה (רשות)".',
    caption: 'עמוד החתימה של מי שמקבל קישור אישי בסבב, בטלפון: חתימה באצבע או שם מוקלד, והסכמה מפורשת לפני האישור. צילום מסך מהמוצר, עם נתונים בדויים.',
  }),
  formSigned: shot({
    source: 'data/seo/signature-screenshots.js SIGNATURE_SCREENSHOTS.formSigned',
    webp: '/img/product/signature-form-signed-he.webp',
    jpg: '/img/product/signature-form-signed-he.jpg',
    width: 1200,
    height: 900,
    alt: 'טופס לאישור ביצוע עבודה ב-Formy, כפי שהלקוח רואה אותו בדפדפן: בשדה "סכום לתשלום (אופציונלי)" הסכום 850, בשאלה "האם העבודה בוצעה לשביעות רצונכם?" נבחר "כן, לשביעות רצוני המלאה", ב"הערות נוספות" כתוב "התקנת מזגן בסלון והחלפת פילטרים", ובשדה החובה "חתימת הלקוח לאישור ביצוע העבודה" חתימה שצוירה במסגרת, עם הקישורים "העלאת קובץ במקום" ו"ניקוי" והכפתור "אישור וסיום".',
    caption: 'חתימה בתוך הטופס עצמו, בטופס אישור ביצוע עבודה לדוגמה: הסכום, שביעות הרצון, ההערות והחתימה שהלקוח צייר לפני שלחץ ״אישור וסיום״. צילום מסך מהמוצר, עם נתונים בדויים.',
  }),
  pdfEditor: shot({
    source: 'data/seo/signature-screenshots.js SIGNATURE_SCREENSHOTS.pdfEditor',
    webp: '/img/product/original-pdf-editor-he.webp',
    jpg: '/img/product/original-pdf-editor-he.jpg',
    width: 960,
    height: 1505,
    display: 'narrow',
    alt: 'החלון "PDF מקורי ומיקומי שדות" בעורך של Formy: הודעה שהחתימות כאן הן חתימות אלקטרוניות רגילות, תיבה מסומנת שמאשרת שקובץ ה-PDF יהיה גלוי למי שמורשה לפתוח את הטופס, הקובץ service-agreement-demo.pdf עם ההסבר "PDF בלבד · עד 10 MiB ועד 30 עמודים", העמוד הראשון של הסכם מתן שירותים לדוגמה עם השדות "שם הלקוח או הלקוחה" ו"אימייל" ממוקמים ליד שורות הפרטים, ולצדו רשימה של ארבעה מיקומי שדות בעמודים 1 ו-2 וההודעה "מיקומי השדות נשמרו."',
    caption: 'מיקום שדות על PDF מקורי בעורך: בוחרים שדה מהטופס, מוסיפים לו מקום בעמוד ושומרים. צילום מסך מהמוצר, עם הסכם ונתונים בדויים.',
  }),
  pdfPhone: shot({
    source: 'data/seo/signature-screenshots.js SIGNATURE_SCREENSHOTS.pdfRespondentPhone',
    webp: '/img/product/original-pdf-respondent-phone-he.webp',
    jpg: '/img/product/original-pdf-respondent-phone-he.jpg',
    width: 780,
    height: 1688,
    display: 'phone',
    alt: 'טופס על גבי PDF מקורי בטלפון: הכותרת "המסמך המקורי" והקישור "הורדת ה-PDF המקורי", העמוד הראשון של הסכם מתן שירותים לדוגמה, הניווט "הקודם", "עמוד 1 מתוך 2" ו"הבא", הקישור "קריאת הטקסט בעמוד", ומתחתם שדות החובה "שם הלקוח או הלקוחה", "אימייל" ו"תאריך החתימה".',
    caption: 'כך מי שחותם רואה PDF מקורי בטלפון: העמודים עצמם מעל השדות שהוא ממלא, עם ניווט בין העמודים והורדה של הקובץ המקורי. בצילום הסכם שירות לדוגמה. צילום מסך מהמוצר, עם הסכם ונתונים בדויים.',
  }),
  driveSettings: shot({
    source: 'data/seo/google-drive-integration.js SCREENSHOTS.settings',
    webp: '/img/product/google-drive-folder-settings-he.webp',
    jpg: '/img/product/google-drive-folder-settings-he.jpg',
    width: 1200,
    height: 1329,
    display: 'narrow',
    alt: 'חלון ההגדרות של חיבור Google Drive בטופס ב-Formy. תחת ״חשבון Google המחובר״ מופיע office@example.com עם סימן אישור. ב״תיקיית השורש״ כתוב מסמכי לקוחות, ומתחת ההסבר: Formy לא מבקשת גישה לשאר הקבצים שלכם, ולכן אי אפשר לבחור תיקייה קיימת. ב״תיקיות משנה לפי שדות הטופס״ שני שדות מהטופס, שם הלקוח ושנת המס, עם קו נטוי ביניהם, ומתחת השורה ״לדוגמה:״ מסמכי לקוחות, [שם הלקוח], 2025. בתחתית ״הגדרת לוגיקה״ והכפתור ״שמירה״.',
    caption: 'חיבור Google Drive בטופס: החשבון, תיקיית השורש שבה Formy שומרת את הקבצים, ותיקיות משנה לפי שדות מהטופס. בצילום, תיקייה לכל לקוח ובתוכה תיקייה לשנה. צילום מסך מהמוצר בהרצה מקומית, עם נתונים בדויים.',
  }),
  quoteRound: shot({
    source: 'data/seo/quote-acceptance.js SCREENSHOTS.round',
    webp: '/img/product/quote-acceptance-round-he.webp',
    jpg: '/img/product/quote-acceptance-round-he.jpg',
    width: 1484,
    height: 846,
    alt: 'שלב הלקוח בסבב החתימות של טופס הצעת מחיר, בהגדרות הטופס ב-Formy. בשורה ״סדר הסבב״: ״משיב הטופס״ ואחריו ״הלקוח״. בשלב 1, ״שם השלב״ הוא ״הלקוח״ ו״מה נדרש מהם״ הוא ״חתימה״, עם ההסבר שהשלב הזה הופך את התגובה למסמך חתום שנספר במכסה פעם אחת, גם אם יש כמה חותמים. ב״מי הנמען״ נבחר ״לפי תשובה בטופס״ ולא ״כתובת קבועה״, וב״שדה המייל״ נבחר ״מייל״.',
    caption: 'שלב הלקוח בסבב החתימות של טופס הצעת מחיר: השלב ״הלקוח״ עם חתימה, והנמען לפי שדה המייל שבהצעה. צילום מסך מהמוצר, עם נתונים בדויים.',
  }),
  quoteCustomerPhone: shot({
    source: 'data/seo/quote-acceptance.js SCREENSHOTS.customer',
    webp: '/img/product/quote-acceptance-customer-phone-he.webp',
    jpg: '/img/product/quote-acceptance-customer-phone-he.jpg',
    width: 780,
    height: 1668,
    display: 'phone',
    alt: 'עמוד החתימה של הלקוח בטלפון, עם הצעת מחיר לדוגמה לצביעת משרד: ״נושא ההצעה״ ו״מה כלול בהצעה״, ״המחיר (₪)״ 9500, ״שיעור המע״מ״ 18%, ״סכום המע״מ (₪)״ 1710 ו״סה״כ לתשלום (₪)״ 11210, ״תנאי תשלום״, ״ההצעה בתוקף עד״ 15.11.2026, התנאים הנוספים והודעת הפרטיות. בתחתית מתחיל הקטע ״החתימה שלכם״.',
    caption: 'כך הלקוח רואה את הצעת המחיר בטלפון: כל שדה שמולא, כולל המע״מ והסכום שהטופס חישב, לקריאה בלבד, ומתחת החתימה וכפתורי ההחלטה. צילום מסך מהמוצר, עם נתונים בדויים.',
  }),
  calcRespondent: shot({
    source: 'data/help/screenshots.js HELP_SCREENSHOTS.calcRespondent',
    webp: '/img/product/calculated-fields-respondent-he.webp',
    jpg: '/img/product/calculated-fields-respondent-he.jpg',
    width: 780,
    height: 1200,
    display: 'phone',
    alt: 'טופס הזמנה בטלפון, אחרי שהמשיב הקליד 3 בשדה ״כמות מארזים״ ו-120 בשדה ״מחיר למארז לפני מע״מ (₪)״: מתחת לשדות מוצגים סכום לפני מע״מ 360, מע״מ 18% בסך 64.8 והשורה ״סה״כ לתשלום: 424.8 ₪״, ומתחתם הכפתור ״שליחה״.',
    caption: 'שדה מחושב בטופס: הסכום לפני מע״מ, המע״מ והסכום לתשלום מתעדכנים בזמן ההקלדה. בצילום טופס הזמנה לדוגמה. צילום מסך מהמוצר, עם נתונים בדויים.',
  }),
  integrationsCatalog: shot({
    source: 'data/integrations/directory.js INTEGRATION_SCREENSHOTS.catalog',
    webp: '/img/product/integrations-catalog-he.webp',
    jpg: '/img/product/integrations-catalog-he.jpg',
    width: 1000,
    height: 1193,
    display: 'narrow',
    alt: 'החלון ״הוספת אינטגרציה״ ב-Formy, עם שדה ״חיפוש אינטגרציה״ והחיבורים לפי קבוצות: ״התראות״ (התראת אימייל, התראת SMS, התראת Slack, התראת Discord, התראת Telegram), ״אוטומציה״ (התראת Webhook ו-Make), ״מסדי נתונים״ (Google Sheets ו-Google Drive) ו״הנהלת חשבונות״ (מורנינג (חשבונית ירוקה)). בתחתית: ״לא מצאתם את מה שחיפשתם?״ והכפתור ״בקשת אינטגרציה״.',
    caption: 'החלון ״הוספת אינטגרציה״: מורנינג (חשבונית ירוקה) נמצאת בקבוצה ״הנהלת חשבונות״, לצד ההתראות, האוטומציות ו-Google Drive. צילום מסך מהמוצר, עם נתונים בדויים.',
  }),
  barcodeEditor: shot({
    source: 'data/seo/barcode-scanner-field.js SCREENSHOTS.editor',
    webp: '/img/product/barcode-scanner-field-editor-he.webp',
    jpg: '/img/product/barcode-scanner-field-editor-he.jpg',
    width: 1200,
    height: 944,
    alt: 'עורך הטפסים של Formy: בצד, הגדרות השדה ״סריקת ברקוד המוצר״, ובהן הרשימה ״מפענחים״ פתוחה: ״קוד QR״, ״EAN-13 (מספר פריט אירופי)״ ו״EAN-8 (מספר פריט אירופי)״ מסומנים ב-V, ומתחתם ״UPC-A (קוד פריט אוניברסלי)״, ״UPC-E (קוד פריט אוניברסלי)״, ״קוד 128״ ו״קוד 39״. במרכז, התצוגה המקדימה של ״טופס קליטת מלאי״ עם השדה והכפתור ״פתיחת מצלמה״.',
    caption: 'שדה ״קורא ברקוד״ בעורך: ברשימה ״מפענחים״ מסמנים אילו סוגי קודים השדה יקרא. בצילום טופס קליטת מלאי לדוגמה. צילום מסך מהמוצר בהרצה מקומית, עם נתונים בדויים.',
  }),
  barcodeScanning: shot({
    source: 'data/seo/barcode-scanner-field.js SCREENSHOTS.scanning',
    webp: '/img/product/barcode-scanner-field-scanning-he.webp',
    jpg: '/img/product/barcode-scanner-field-scanning-he.jpg',
    width: 640,
    height: 656,
    display: 'phone',
    alt: 'אותו שדה בזמן הסריקה: תמונת המצלמה בתוך השדה, ובה תווית עם ברקוד שעוד לא בפוקוס, מסגרת של ארבע פינות לכיוון, וכפתורים למעבר בין המצלמות ולסגירת המצלמה.',
    caption: 'המצלמה פתוחה בתוך השדה בזמן הסריקה. צילום מסך מהמוצר בהרצה מקומית, עם מצלמה מדומה של הדפדפן שהציגה ברקוד שנוצר במחשב.',
  }),
  barcodeScanned: shot({
    source: 'data/seo/barcode-scanner-field.js SCREENSHOTS.scanned',
    webp: '/img/product/barcode-scanner-field-scanned-he.webp',
    jpg: '/img/product/barcode-scanner-field-scanned-he.jpg',
    width: 640,
    height: 656,
    display: 'phone',
    alt: 'אחרי הסריקה: בשדה ״סריקת ברקוד המוצר״ כתוב הקוד 7290000012346, וליד הקוד X למחיקה. מתחת לשדה מתחיל השדה ״שם המוצר״.',
    caption: 'אחרי הסריקה הקוד כתוב בשדה, וליד הקוד כפתור למחיקה ולסריקה מחדש. צילום מסך מהמוצר בהרצה מקומית, עם מצלמה מדומה של הדפדפן שהציגה ברקוד שנוצר במחשב.',
  }),
  barcodeDenied: shot({
    source: 'data/seo/barcode-scanner-field.js SCREENSHOTS.denied',
    webp: '/img/product/barcode-scanner-field-denied-he.webp',
    jpg: '/img/product/barcode-scanner-field-denied-he.jpg',
    width: 640,
    height: 656,
    display: 'phone',
    alt: 'השדה בטלפון אחרי שהגישה למצלמה נחסמה: הכותרת ״אישור גישה למצלמה״, ההסבר ״כדי לצלם, צריך לאשר גישה למצלמה. פתחו את הגדרות הדפדפן ואפשרו הרשאה לעמוד הזה.״, והכפתורים ״נסו שוב״ ו״הבנתי״.',
    caption: 'מה רואה מי שלא אישר גישה למצלמה. שדה הסריקה וצילום מתוך שדה קובץ משתמשים באותה מצלמה של הדפדפן, ולכן ההודעה זהה בשניהם. צילום מסך מהמוצר בהרצה מקומית, עם נתונים בדויים.',
  }),
  barcodeResponses: shot({
    source: 'data/seo/barcode-scanner-field.js SCREENSHOTS.responses',
    webp: '/img/product/barcode-scanner-field-responses-he.webp',
    jpg: '/img/product/barcode-scanner-field-responses-he.jpg',
    width: 1200,
    height: 611,
    alt: 'טבלת התגובות של ״טופס קליטת מלאי״ עם ארבע תגובות. בעמודה ״סריקת ברקוד המוצר״ הקודים 7290000056784, ‏72901236, ‏7290000056784 ו-7290000012346, ולידם שם המוצר, הכמות שהתקבלה ומצב הפריט.',
    caption: 'טבלת התגובות עם עמודה לקוד שנסרק, שורה לכל שליחה. בצילום טופס קליטת מלאי לדוגמה. צילום מסך מהמוצר בהרצה מקומית, עם נתונים בדויים.',
  }),
  logicEditor: shot({
    source: 'data/help/screenshots.js HELP_SCREENSHOTS.logicEditor',
    webp: '/img/product/help-logic-editor-he.webp',
    jpg: '/img/product/help-logic-editor-he.jpg',
    width: 1440,
    height: 900,
    alt: 'עורך הטפסים של Formy עם הטופס "פנייה לשירות הלקוחות של המאפייה של נועה". ברשימת השדות נבחר השדה "מספר הזמנה", שמסומן "מוסתר". בחלונית ההגדרות שלו, החלק "לוגיקה מתקדמת" מסומן "מוגדר": תחת "כשהתנאים הבאים מתקיימים" התנאי "סוג הפנייה שווה ל־תלונה", ותחת "אז", ב"מה לעשות בשדה הזה", מסומנים "הצגת שדה" ו"הפיכת השדה לחובה", ו"מילוי ערך אוטומטי" לא מסומן. בתצוגה המקדימה של הטופס השדה המוסתר לא מופיע.',
    caption: 'כלל לוגיקה על שדה מוסתר: הוא מופיע כחובה רק כשבשאלה אחרת נבחרה תשובה מסוימת. בצילום טופס פנייה לדוגמה; בדוח ביקורת התנאי הוא סעיף ששווה ללא תקין. צילום מסך מהמוצר, עם נתונים בדויים.',
  }),
  smsFixed: shot({
    source: 'data/help/screenshots.js HELP_SCREENSHOTS.smsFixed',
    webp: '/img/product/sms-settings-fixed-he-900.webp',
    jpg: '/img/product/sms-settings-fixed-he-900.jpg',
    width: 900,
    height: 1120,
    display: 'narrow',
    alt: 'חלון ההגדרות של התראת SMS במצב "מספרים קבועים של בעל הטופס או הצוות": השדה "מספרי טלפון ניידים" לעד 10 מספרים, מונה הקרדיטים, תיבת האישור שהנמענים הסכימו, ותוכן ה-SMS עם כפתור "הוספת שדה"',
    caption: 'התראת SMS למספרים קבועים: עד 10 מספרים, אישור שהנמענים הסכימו, ותוכן ההודעה. בהמשך אותו חלון מגדירים מתי ההתראה תרוץ. צילום מסך מהמוצר, עם נתונים בדויים.',
  }),
})

/** The figure for a key, or null. */
export function guideFigure(key) {
  return typeof key === 'string' && Object.prototype.hasOwnProperty.call(GUIDE_FIGURES, key) ? GUIDE_FIGURES[key] : null
}
