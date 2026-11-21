/**
 * @fileoverview Real screenshots of Formy's signing flow, shared by the three
 * signature owner pages (SEO + GEO plan item #25): /features/digital-signature,
 * /features/send-for-signature and /blog/how-to-sign-a-pdf.
 *
 * Captured on 2026-10-16 from two short local runs of Formy (the
 * seo-geo-integration trunk, with the production PDF pipeline switched on) on
 * an invented business, "העסק של נועה", and invented people, documents and
 * addresses. Nothing here is customer data. The certificate comes from that
 * local run, so its IP address, browser and verification link belong to the
 * local machine, as its caption says.
 *
 * The record check was captured again on 2026-11-14 by the image pipeline's
 * signing scene (verify-desktop in
 * client/scripts/seo/page-images/captures/blog-stills.mjs) on a local stack:
 * an invented bakery's sample equipment receipt, checked with the PDF
 * downloaded from the same response. Neither date constant below is its
 * date; client/data/help/screenshots.js and data/seo/feature-captures.json
 * keep it.
 *
 * Three later shots, at the end of the list, were captured on 2026-11-05 from
 * a local run of the helpful content program's branch, on the same invented
 * business: where an original PDF is attached (/features/digital-signature),
 * the recipients step of a bulk send (/features/send-for-signature) and the
 * "send again" setting a shared signing kiosk needs
 * (/blog/digital-signature-business-use-cases).
 *
 * Metadata is stripped from every file. /img/** is served as immutable, so new
 * bytes need new file names. Each shot is WebP with a JPEG fallback, at the
 * width and height declared here (client/test/unit/signature-screenshots.test.ts
 * checks both).
 */

export const SIGNATURE_SCREENSHOTS_CAPTURED_AT = '2026-10-16'
export const SIGNATURE_SCREENSHOTS_LATER_CAPTURED_AT = '2026-11-05'

const NOTE = 'צילום מסך מהמוצר, עם נתונים בדויים.'

const shot = (name, width, height, alt, caption) => Object.freeze({
  webp: `/img/product/${name}.webp`,
  jpg: `/img/product/${name}.jpg`,
  width,
  height,
  alt,
  caption,
})

export const SIGNATURE_SCREENSHOTS = Object.freeze({
  // The /features/digital-signature hero (SEO + GEO plan item #6, which
  // replaced the generic editor shot every feature page shared): a published
  // form as the customer fills it in a desktop browser, 1200×900 at 2x.
  formSigned: shot(
    'signature-form-signed-he',
    1200,
    900,
    'טופס לאישור ביצוע עבודה ב-Formy, כפי שהלקוח רואה אותו בדפדפן: בשדה "סכום לתשלום (אופציונלי)" הסכום 850, בשאלה "האם העבודה בוצעה לשביעות רצונכם?" נבחר "כן, לשביעות רצוני המלאה", ב"הערות נוספות" כתוב "התקנת מזגן בסלון והחלפת פילטרים", ובשדה החובה "חתימת הלקוח לאישור ביצוע העבודה" חתימה שצוירה במסגרת, עם הקישורים "העלאת קובץ במקום" ו"ניקוי" והכפתור "אישור וסיום".',
    `כך הלקוח חותם בטופס: מצייר את החתימה בתוך המסגרת בעכבר או באצבע ושולח. הקישור "העלאת קובץ במקום" מופיע רק בטפסים שהמסלול שלהם כולל העלאת קבצים, מ-Lite; ב-Free חותמים בציור. ${NOTE}`,
  ),
  certificateSetting: shot(
    'signature-certificate-setting-he',
    1200,
    328,
    'חלון ההגדרות של טופס ב-Formy, בלשונית "שליחה ותגובות": המתג "צירוף תעודת השלמת חתימה אלקטרונית" פועל, ותחתיו ההסבר "מופעל כברירת מחדל בטפסים חדשים. שומר PDF עם ראיות החתימה הזמינות גם כשמסירת PDF כבויה. אינו מפעיל צירופים ואינו מוכיח תוקף משפטי.". מתחתיו המתג "יצירת PDF לכל תגובה" כבוי.',
    `בהגדרות הטופס, בלשונית "שליחה ותגובות": תעודת ההשלמה מופעלת כברירת מחדל בטפסים חדשים, גם כשיצירת PDF לכל תגובה כבויה. ${NOTE}`,
  ),
  completionCertificate: shot(
    'signature-completion-certificate-he',
    1000,
    1412,
    'עמוד "תעודת השלמת חתימה אלקטרונית" מתוך ה-PDF של מסמך חתום לדוגמה, "הסכם שירות שנתי ללקוח עסקי": מזהה תגובה, מועד החתימה ומועד הקבלה, כתובת IP, דפדפן ומכשיר, הסכמה לחתימה אלקטרונית, טביעת אצבע (SHA256) של נתוני התגובה שנחתמו, סבב החתימות והאישורים עם מאשרת אחת וחותמת אחת, השורה "שרשרת האישורים אומתה", יומן ביקורת החתימה עם 5 פעולות מתועדות, הערה שהתעודה אינה חתימה מאושרת וקישור לבדיקה.',
    'תעודת ההשלמה בסוף ה-PDF של מסמך חתום. הצילום מהרצה מקומית של המוצר עם נתונים בדויים, ולכן כתובת ה-IP, הדפדפן והקישור לבדיקה שייכים למחשב המקומי.',
  ),
  recordCheck: shot(
    'signature-record-check-pdf-match-he',
    880,
    1146,
    'תוצאת "בדיקת רשומת חתימה ב-Formy" לאישור קבלת ציוד לדוגמה, אחרי שבחרו את קובץ ה-PDF שלו להשוואה: הכותרת "גיבובי התוכן ויומן הפעולות תואמים", ובטבלה גיבוב התוכן השמור, אימות רשומת הראיות, שלמות קובץ ה-PDF השמור והתאמת הקובץ שנבחר לארכיון מסומנים "אומת", יומן ביקורת החתימה "אומת · 5 פעולות", רשומת אימות כתובת מייל "לא קיים", הסכמה לחתימה "תועדה" ומצב החותם שדווח "לא נרשם חותם; לא בוצע אימות עצמאי", ומתחת הערה שהבדיקות אינן קובעות זהות או תוקף משפטי.',
    `בדיקת הרשומה שנפתחת מהכפתור "בדיקת חתימה" בתגובה, עם קובץ ה-PDF של אותה תגובה: מה נבדק, ומה מסומן "לא קיים" או "לא בוצע אימות עצמאי". ${NOTE}`,
  ),
  roundSettings: shot(
    'signing-round-settings-he',
    1200,
    631,
    'הקטע "סבב חתימות" בהגדרות טופס ב-Formy: המתג "הפעלת סבב חתימות" פועל, עם ההסבר "לאחר שליחת הטופס, הוא יישלח לגורמים שהגדרתם — אחד אחרי השני."; המתג "יידוע משיב הטופס על סבב החתימות" פועל; "הפעלת הסבב רק בתנאים מסוימים" כבוי; ובשורה "סדר הסבב": משיב הטופס, אישור מנהלת התפעול, חתימת נציגת העסק ועותק להנהלת החשבונות.',
    `סבב חתימות בשלושה שלבים, לפי הסדר שהוגדר: אישור, חתימה ועותק. ${NOTE}`,
  ),
  roundTimeline: shot(
    'signing-round-timeline-he',
    1248,
    674,
    'ציר "סבב החתימות" בחלון תגובה ב-Formy, בסטטוס "ממתין לחתימה", עם הכפתורים "הורדת כל הגרסאות", "שליחת תזכורת" ו"ביטול הסבב". משיב הטופס הושלם ב-16.10.2026, 18:43; ל"אישור מנהלת התפעול" (michal.ops@example.com) הבקשה נשלחה באותה דקה, עם הקישור "החלפת נמען"; ל"חתימת נציגת העסק" עדיין לא נשלחה בקשה; ול"עותק להנהלת החשבונות" יישלח עותק כשהמסמך יגיע לשלב הזה.',
    `המעקב אחרי הסבב בתוך התגובה: מי השלים, למי נשלחה בקשה, ומה אפשר לעשות משם. ${NOTE}`,
  ),
  signerPhone: shot(
    'signing-signer-phone-he',
    780,
    1688,
    'עמוד החתימה של משתתפת בסבב, בטלפון: חתימה שצוירה במסגרת והכפתור "נקה"; ההסבר "החתימה שלך נחתמת אלקטרונית. בעת החתימה נתעד את מועד החתימה, כתובת ה-IP והדפדפן שלך, וטביעת אצבע קריפטוגרפית של מה שאישרת, כדי שניתן יהיה לזהות שינוי שייעשה ברשומה לאחר מכן. זוהי חתימה אלקטרונית רגילה."; תיבת הסימון המסומנת "עיינתי במה שמוצג למעלה, ואני מסכים/ה לחתום עליו באופן אלקטרוני, בכוונה שחתימה זו תחייב אותי."; השדה "לחלופין, הקלידו את שמכם המלא" ושדה "הערה (רשות)".',
    `מה רואה מי שמקבל קישור אישי בסבב: חתימה באצבע או שם מוקלד, והסכמה מפורשת לפני האישור. ${NOTE}`,
  ),
  pdfEditor: shot(
    'original-pdf-editor-he',
    960,
    1505,
    'החלון "PDF מקורי ומיקומי שדות" בעורך של Formy: הודעה שהחתימות כאן הן חתימות אלקטרוניות רגילות, תיבה מסומנת שמאשרת שקובץ ה-PDF יהיה גלוי למי שמורשה לפתוח את הטופס, הקובץ service-agreement-demo.pdf עם ההסבר "PDF בלבד · עד 10 MiB ועד 30 עמודים", העמוד הראשון של הסכם מתן שירותים לדוגמה עם השדות "שם הלקוח או הלקוחה" ו"אימייל" ממוקמים ליד שורות הפרטים, ולצדו רשימה של ארבעה מיקומי שדות בעמודים 1 ו-2 וההודעה "מיקומי השדות נשמרו."',
    'מיקום שדות הטופס על ה-PDF המקורי: בוחרים שדה, מוסיפים מיקום בעמוד ושומרים. צילום מסך מהמוצר, עם הסכם ונתונים בדויים.',
  ),
  pdfRespondentPhone: shot(
    'original-pdf-respondent-phone-he',
    780,
    1688,
    'טופס על גבי PDF מקורי בטלפון: הכותרת "המסמך המקורי" והקישור "הורדת ה-PDF המקורי", העמוד הראשון של הסכם מתן שירותים לדוגמה, הניווט "הקודם", "עמוד 1 מתוך 2" ו"הבא", הקישור "קריאת הטקסט בעמוד", ומתחתם שדות החובה "שם הלקוח או הלקוחה", "אימייל" ו"תאריך החתימה".',
    'כך החותמת רואה את המסמך בטלפון: העמודים המקוריים מעל שדות הטופס, עם ניווט בין העמודים והורדת המקור. צילום מסך מהמוצר, עם הסכם ונתונים בדויים.',
  ),
  // Captured on SIGNATURE_SCREENSHOTS_LATER_CAPTURED_AT.
  pdfAttach: shot(
    'original-pdf-attach-section-he',
    1200,
    305,
    'הקטע "טופס על גבי PDF מקורי" בהגדרות טופס ב-Formy, עם ההסבר "מאפשרים למשיבים לעיין ב-PDF המקורי וממקמים את התגובות והחתימות האלקטרוניות הרגילות על העמודים שלו." והכפתור "צירוף PDF מקורי".',
    `כאן מתחילים: בהגדרות הטופס, בלשונית "שליחה ותגובות", הכפתור "צירוף PDF מקורי" פותח את החלון שבו מצרפים את הקובץ וממקמים עליו את השדות. ${NOTE}`,
  ),
  bulkRecipients: shot(
    'signing-bulk-send-recipients-he',
    1200,
    946,
    'שלב "למי שולחים?" בשליחה מרוכזת ב-Formy: הלשונית "הדבקה או קובץ" פתוחה, עם אזור לגרירת קובץ CSV והכפתורים "בחירת קובץ" ו"הורדת קובץ לדוגמה"; בתיבה "הדבקת רשימת נמענים" ארבע שורות של שם, אימייל וטלפון; מתחתיה "4 נמענים תקינים", ובתיבה "נבחרו למשלוח" השורה "4 נמענים מהרשימה".',
    `שלב הנמענים: מקבוצות, מאנשי הקשר, או מרשימה שמדביקים או מקובץ CSV, ומתחת לרשימה מוצג מספר הנמענים התקינים. השלב זהה בשליחה לחתימה ובשליחה למילוי; הצילום נלקח בשליחה למילוי. ${NOTE}`,
  ),
  reFillableSetting: shot(
    'signing-re-fillable-setting-he',
    1200,
    562,
    'חלון ההגדרות של טופס ב-Formy, בלשונית "שליחה ותגובות": "טקסט עמוד הצלחה" עם הטקסט "מעולה, התגובה שלכם נשמרה. תודה שהקדשתם מזמנכם.", השדה "כפתור פעולה (אופציונלי)" ריק, המתג "טופס לשליחה חוזרת" פועל עם ההסבר "מוסיף אחרי השליחה כפתור למילוי נוסף. גם כשההגדרה כבויה, אפשר לפתוח את הקישור שוב ולשלוח תגובה נוספת.", ומתחתיו השדה "טקסט כפתור שליחה נוספת" עם הערך "שליחת תגובה נוספת".',
    `ההגדרה שמכינה טופס לעמדה משותפת: כשהמתג "טופס לשליחה חוזרת" פועל, עמוד התודה מציג כפתור למילוי נוסף, ואת הטקסט שלו קובעים בשדה שמתחתיו. ${NOTE}`,
  ),
})
