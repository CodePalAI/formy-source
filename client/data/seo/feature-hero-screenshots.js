/**
 * @fileoverview The hero of each /features/* page that used to share one
 * generic editor shot (/img/product/form-editor-he.jpg): a real screenshot of
 * that page's own capability (SEO + GEO plan item #34, after #06 and #25).
 *
 * Two kinds, like the help center's screenshots (data/help/screenshots.js):
 *   - captured for these heroes on 2026-10-17, from local runs of Formy on the
 *     seo-geo-integration trunk, Chromium in Hebrew at 2x, under the SEO stack
 *     token, with an invented business, "המאפייה של נועה", and invented people,
 *     answers and addresses. No third-party account was connected. Files
 *     named feature-*-he. The ones taken on 2026-11-13 and later come from
 *     the scenes of scripts/seo/page-images/captures/blog-stills.mjs, on a
 *     form for an invented baking workshop; captures/feature-masters.mjs made
 *     them, and data/seo/feature-captures.json records each one (its still,
 *     run and bytes), which seo:images:check holds the files to. The Google
 *     account there is a row in the local database, office@example.com:
 *     nothing signed in to Google;
 *   - reused from the page that captured them: the same file and bytes, with
 *     the alt text of their source (`source` says where;
 *     test/unit/feature-hero-screenshots.test.ts compares the two) and a
 *     caption written for this page.
 *
 * Every hero is a landscape WebP with a JPEG fallback, at the width and height
 * declared here, without camera or editor metadata (the same test reads the
 * files). It is the page's LCP image, loaded eagerly, so it stays small.
 * /img/** is served as immutable, so new bytes need a new file name.
 *
 * FEATURE_HERO_SKIPPED lists the pages that keep the shared shot, and why.
 */

/** The day the first heroes captured for this module were taken; a later capture gives its own capturedAt. */
export const FEATURE_HERO_SCREENSHOTS_CAPTURED_AT = '2026-10-17'

const NOTE = 'צילום מסך מהמוצר, עם נתונים בדויים.'

const shot = (name, { width, height, capturedAt = FEATURE_HERO_SCREENSHOTS_CAPTURED_AT, alt, caption, source = null }) => Object.freeze({
  webp: `/img/product/${name}.webp`,
  jpg: `/img/product/${name}.jpg`,
  width,
  height,
  capturedAt,
  alt,
  caption,
  source,
})

export const FEATURE_HERO_SCREENSHOTS = Object.freeze({
  // ------------------------------------------------- captured for these heroes
  '/features/multi-step-forms': shot('feature-multi-step-forms-he', {
    width: 1200,
    height: 767,
    alt: 'העמוד השני מתוך שלושה בטופס קליטה לעבודה ב-Formy, כפי שהעובד רואה אותו בדפדפן: בראש המסך פס התקדמות שמולא בחלקו, הכותרת "שכר ופנסיה" וההסבר "השכר יועבר לחשבון הבנק שתפרטו כאן", שדות החובה "שם הבנק", "מספר הסניף" ו"מספר החשבון", השאלה "יש לכם קרן פנסיה שתרצו שנפקיד אליה?" עם שלוש אפשרויות, השדה "שם הקרן", ובתחתית הכפתורים "הקודם" ו"הבא".',
    caption: `העמוד השני מתוך שלושה בטופס קליטה לעבודה: פס ההתקדמות בראש המסך מראה כמה משדות החובה כבר מולאו, ו"הקודם" מחזיר לעמוד הראשון. ${NOTE}`,
  }),
  '/features/quiz-builder': shot('feature-quiz-builder-he', {
    width: 1200,
    height: 900,
    alt: 'בוחן בטיחות במטבח ב-Formy, כפי שהעובד רואה אותו בדפדפן אחרי שענה: בשאלה "מה עושים כשנשפך שמן על הרצפה?" נבחר "מנגבים מיד ומציבים שלט ״רצפה רטובה״", בשאלה "באיזו טמפרטורה שומרים מוצרי חלב במקרר?" נבחר "עד 4 מעלות", ובשאלה "מה עושים לפני שנוגעים בבצק?" נבחר "שוטפים ידיים במים וסבון". מתחת לשאלות השדה "הציון שלך" מראה 3 מתוך 3, ואחריו הפסקה "כל הכבוד, עברת את הבוחן. נתראה במשמרת הראשונה." והכפתור "שליחת הבוחן".',
    caption: `כל תשובה שווה את הנקודות שקבעתם, שדה מחושב מסכם אותן תוך כדי מענה, והפסקה שמתאימה לציון מופיעה מתחת. ${NOTE}`,
  }),
  '/features/accessibility': shot('feature-accessibility-he', {
    width: 1200,
    height: 737,
    alt: 'טופס בקשה לתור ב-Formy אחרי לחיצה על כפתור השליחה כשהשדות ריקים: השדה הראשון שחסר, "שם מלא", מסומן במסגרת מודגשת כי המיקוד עבר אליו, וכל ארבעת שדות החובה מסומנים באדום עם הודעת שגיאה בטקסט מתחתיהם: "השדה שם מלא הוא שדה חובה.", "השדה טלפון נייד הוא שדה חובה.", "השדה תאריך מועדף הוא שדה חובה." ו"השדה שעה מועדפת הוא שדה חובה.".',
    caption: `כששולחים טופס עם שדות חובה ריקים, המיקוד עובר לשדה הראשון שחסר, וליד כל שדה מופיעה הודעת שגיאה בטקסט, לא רק בצבע. ${NOTE}`,
  }),
  '/features/file-upload': shot('feature-file-upload-he', {
    width: 1200,
    height: 946,
    alt: 'טופס "מסמכים לדוח השנתי" ב-Formy, כפי שהלקוח רואה אותו בדפדפן: השדות "שם מלא" ו"אימייל" מלאים, ובשדה החובה "טופס 106 ואישורים שנתיים" שני קבצים שצורפו, קובץ PDF ותמונה עם תצוגה מקדימה, כל אחד עם שם הקובץ וסמל פח להסרה. מתחת לשדה ההסבר "PDF או תמונה, עד 10MB לקובץ", השדה "הערות לרואה החשבון" והכפתור "שליחת המסמכים".',
    caption: `הלקוח מצרף כמה קבצים לאותו שדה, רואה את השם של כל קובץ ויכול להסיר אותו לפני השליחה. העלאת קבצים זמינה מ-Lite. ${NOTE}`,
  }),
  '/features/appointment-booking': shot('feature-appointment-booking-he', {
    width: 1200,
    height: 889,
    alt: 'טופס "בקשה לתור לטעימות" ב-Formy, כפי שהלקוח רואה אותו בדפדפן, עם ההסבר "בחרו מועד מועדף ונחזור אליכם לאשר אותו. התור נקבע רק אחרי אישור בטלפון.": השדות "שם מלא" ו"טלפון נייד" מלאים, בשדה "תאריך מועדף" פתוח לוח שנה של אוקטובר 2026, בשאלה "שעה מועדפת" נבחר "אחר הצהריים (15:00 עד 18:00)" מתוך שלושה טווחי שעות, ובשדה "כמה תגיעו?" כתוב 2.',
    caption: `טופס בקשה לתור: הלקוח בוחר תאריך ושעה מועדפים, והבקשה מגיעה אליכם. Formy לא קובעת את התור ביומן, ואת המועד מאשרים מול הלקוח. ${NOTE}`,
  }),
  '/features/payment-forms': shot('feature-payment-forms-he', {
    width: 1200,
    height: 690,
    alt: 'עמוד התודה של טופס הרשמה לסדנה ב-Formy, אחרי השליחה: "ההרשמה התקבלה, תודה!", ומתחת "המקום נשמר אחרי תשלום מקדמה של 100 ₪ בעמוד התשלום של המאפייה של נועה:" עם הקישור "למעבר לתשלום המקדמה", והמשפט "אם לא תשלמו בתוך 48 שעות, המקום יתפנה לנרשם הבא.". מתחת לקו מפריד ההודעה של Formy "צריכים לאסוף פרטים או חתימות בעצמכם?" והקישור "צרו טופס משלכם".',
    caption: `כשאין גבייה בתוך הטופס, הודעת התודה יכולה לקשר לעמוד התשלום של העסק עצמו, בכל המסלולים, ומ-Lite אפשר להפנות אליו אוטומטית. עמוד התשלום והסכום בצילום בדויים. ${NOTE}`,
  }),
  '/features/form-analytics': shot('feature-form-analytics-he', {
    width: 1200,
    height: 873,
    alt: 'הלשונית "אנליטיקה" של טופס ב-Formy: ארבעה כרטיסים, "צפיות" 452, "תגובות" 83, "אחוזי השלמה" 18.36% ו"משך ממוצע" דקה ו-49 שניות, ומתחתם הגרף "צפיות והיסטוריית תגובות" לחודש שמסתיים ב-17/10/2026, עם קו כחול של "צפיות בטופס" וקו ירוק של "תגובות לטופס" לכל יום. מעל הכרטיסים הכפתורים "היסטוריית גרסאות" ו"תבנית PDF".',
    caption: `כמה צפו בטופס, כמה שלחו, אחוז ההשלמה וזמן המילוי הממוצע, וגרף יומי של צפיות ותגובות. הפילוח לפי מקור, מכשיר ודפדפן מופיע באותה לשונית, מתחת לגרף. ${NOTE}`,
  }),
  '/features/qr-code-forms': shot('feature-qr-code-forms-he', {
    width: 1200,
    height: 609,
    alt: 'החלק "שיתוף הטופס" בעמוד השיתוף של טופס ב-Formy: הקישור הקבוע לטופס, הכפתורים "שיתוף בוואטסאפ", שיתוף וקוד QR, ומעליהם פתוח החלון "קוד QR" עם ההסבר "סרקו את קוד ה-QR כדי לפתוח את הטופס.", קוד QR בשחור-לבן והכפתור "העתקת התמונה".',
    caption: `בעמוד השיתוף של כל טופס שפורסם יש קוד QR שמוביל לטופס, ומעתיקים אותו כתמונה לשלט או לפלייר. הצילום מהרצה מקומית, ולכן הקישור והקוד מובילים לכתובת של המחשב המקומי. ${NOTE}`,
  }),
  '/features/email-notifications': shot('feature-email-notifications-he', {
    width: 1200,
    height: 843,
    alt: 'החלון "התראת אימייל" בטופס ב-Formy: המתג "מופעל" פועל, ומתחתיו "אפשר להשתמש ב-SMTP מותאם כדי לשלוח מיילים מהדומיין שלכם.". בשדה "שליחה אל" הכתובת e2e@example.test והכפתור "הוספת שדה אימייל", ומתחת "נמענים שהוגדרו: כתובת קבועה אחת". בשדה "שם השולח" כתוב Formy, ובשדה החובה "נושא" כתוב: עותק התגובה שנשלחה בטופס "השארת פרטים להזמנת עוגה".',
    caption: `התראת אימייל על כל תגובה, עם הנמענים, שם השולח והנושא. בחינמי ההתראה נשלחת לכתובת בעל החשבון בלבד; כמה נמענים ושדה אימייל מהטופס זמינים מ-Lite, ושרת SMTP משלכם מ-Pro. ${NOTE}`,
  }),
  '/features/anti-spam-captcha': shot('feature-anti-spam-captcha-he', {
    width: 1200,
    height: 961,
    alt: 'הלשונית "אבטחה וגישה" בהגדרות של טופס ב-Formy. בתחתית, בחלק "אבטחה" שמסומן "הגנה פעילה", המתג "הגנה מפני בוטים" פועל, עם ההסבר "מגן על הטופס מפני ספאם וניצול לרעה בעזרת אימות CAPTCHA.", ותחת "בחרו ספק CAPTCHA" נבחר reCAPTCHA. מעליו החלקים "גישה לטופס", עם השדה "סיסמת טופס" והמצב "פתוח לכולם", ו"זמינות ומכסות", עם "תאריך סגירה" ו"מגבלת מספר תגובות" והמצב "פתוח ללא הגבלה".',
    caption: `מפעילים "הגנה מפני בוטים" בלשונית "אבטחה וגישה" של הטופס, והמשיב מסמן "אני לא רובוט" לפני השליחה. ${NOTE}`,
  }),
  '/features/privacy-compliance': shot('feature-privacy-compliance-he', {
    width: 1200,
    height: 816,
    alt: 'הלשונית "שליחה ותגובות" בהגדרות של טופס ב-Formy. למעלה המתג "איסוף כתובות IP" כבוי, עם ההסבר "שמרו כתובות IP של משיבים בשביל אנליטיקה, מניעת הונאות ותובנות גאוגרפיות.", ומתחתיו "מטרת המסמך" והמתג "אימות אימייל החותם (קוד חד-פעמי)" כבוי. בחלק "שמירת תגובות", שמסומן "נמחק אחרי 6 חודשים", המתג "מחיקה אוטומטית של תגובות ישנות" פועל, עם "מחיקה אחרי" 6 ו"יחידת זמן" חודשים, הכפתור "חצי שנה" מסומן, והאזהרה "מחיקה בלתי הפיכה".',
    caption: `שתי הגדרות פרטיות באותו טופס: בלי איסוף כתובות IP, ותגובות שנמחקות לבד חצי שנה אחרי העדכון האחרון שלהן. תגובות חתומות לא נמחקות אוטומטית. ${NOTE}`,
  }),
  '/features/form-branding': shot('feature-form-branding-he', {
    width: 1200,
    height: 930,
    alt: 'לוח "עיצוב" בעורך של Formy, ולצדו התצוגה המקדימה של הטופס "סדנת אפייה לילדים". בחלק "מראה בסיסי" נבחרו סגנון הטופס "קלאסי", ערכת הנושא "ברירת מחדל", "צבע מודגש" חום ומצב הצבע "בהיר". בחלק "טקסט" גודל הטקסט "רגיל" והגופן "היבו", ומתחת לגופנים ההסבר "הגופן ישמש גם בקובץ ה-PDF של הטופס.". בתצוגה המקדימה השדות מעוגלים, והכפתור "להרשמה" בצבע החום שנבחר.',
    caption: `צבע, גופן עברי, גודל טקסט וסגנון נקבעים בלוח "עיצוב" של העורך, והתצוגה המקדימה מראה את הטופס כפי שהמשיב יראה אותו. ${NOTE}`,
  }),
  '/features/white-label': shot('feature-white-label-he', {
    width: 1200,
    height: 962,
    alt: 'לוח "עיצוב" בעורך של Formy, גלול עד החלק "מיתוג": תחת "לוגו" ו"תמונת כריכה" הכפתורים "העלאת תמונה", ומתחתם המתג "הסתרת מיתוג Formy" פועל. מעליו בחירת הגופן, שבה מסומן "היבו", וגודל הטקסט "רגיל". לצד הלוח התצוגה המקדימה של הטופס "סדנת אפייה לילדים", בצבע החום שנבחר ועם הכפתור "להרשמה".',
    caption: `המתג "הסתרת מיתוג Formy" בחלק "מיתוג" של לוח העיצוב מסיר את הקרדיט השיווקי של Formy מהטופס. הזכאות מתחילה ב-Lite, וקישורי הפרטיות והדיווח נשארים. ${NOTE}`,
  }),
  '/features/pdf-export': shot('feature-pdf-export-he', {
    width: 1200,
    height: 785,
    alt: 'תצוגת PDF בעורך של Formy, כשהמתג שמעל התצוגה עומד על "PDF" ולא על "אינטרנט", עם הכפתור "הורדת PDF". בעמוד: התווית "טופס", מזהה הטופס והתאריך 17.10.2026, הכותרת "הרשמה לסדנת אפייה לילדים", פסקת הפתיחה, ושדות הטופס מימין לשמאל כשורות למילוי: "שם ההורה", "שם הילד או הילדה", "גיל", "טלפון נייד", "מועד הסדנה" עם שתי אפשרויות, ו"רגישויות למזון".',
    caption: `המתג "PDF" בעורך מראה איך הטופס נראה כמסמך, מימין לשמאל, עם מזהה ותאריך. ה-PDF של כל תגובה נבנה מאותו מבנה, עם התשובות שנשלחו. ${NOTE}`,
  }),
  '/features/form-templates': shot('feature-form-templates-he', {
    width: 1200,
    height: 1016,
    alt: 'עורך הטפסים של Formy מיד אחרי יצירת טופס מהתבנית "טופס קליטה לעבודה", עם התג "טיוטה". בצד ימין רשימת השדות שהתבנית כבר בנתה, בהם "שם פרטי", "שם משפחה", "טלפון נייד", "התפקיד שסוכם איתכם", "מלאו לכם 18?", "אישור רפואי לעובדים מתחת לגיל 18", מעבר עמוד, "שכר ופנסיה", "שם הבנק" ו"מספר החשבון". בתצוגה המקדימה "עמוד 1 מתוך 3", הכותרת "קליטה לעבודה ב[שם העסק]" ופסקת פתיחה עם מקומות להשלמה בסוגריים מרובעים.',
    caption: `בוחרים תבנית, ונוצר ממנה טופס חדש בעורך, כטיוטה: השדות, מעברי העמוד וההסברים כבר שם. מה שבסוגריים מרובעים, כמו שם העסק, משלימים לפני הפרסום. צילום מסך מהמוצר, בסביבת עבודה לדוגמה עם נתונים בדויים.`,
  }),
  '/features/team-collaboration': shot('feature-team-collaboration-he', {
    width: 1200,
    height: 628,
    alt: 'החלון "חברים" בהגדרות סביבת העבודה ב-Formy: הכותרת "חברי סביבת העבודה", ההסבר "נהלו את חברי סביבת העבודה ואת התפקידים שלהם.", הכפתור "הזמנת חבר", וטבלה של שלושה חברים עם שם, אימייל ותפקיד: נועה כהן, "מנהל"; דני לוי, "חבר"; ומיכל רוזן, "קריאה בלבד". ליד שני החברים האחרונים כפתורי עריכה ומחיקה.',
    caption: `שלושת התפקידים בסביבת עבודה אחת: מנהל, חבר וקריאה בלבד. הזמנת חברי צוות במייל זמינה מ-Basic. ${NOTE}`,
  }),
  '/features/unlimited-responses': shot('feature-unlimited-responses-he', {
    width: 1200,
    height: 776,
    alt: 'הלשונית "תגובות" של הטופס "הרשמה לסדנת אפייה לילדים" ב-Formy: מתחת לשם הטופס 452 צפיות ו-83 תגובות, הלשוניות "תגובות", "סיכום", "אינטגרציות", "אנליטיקה" ו"שיתוף", והטבלה "83 תגובות" עם העמודות "שם ההורה", "שם הילד או הילדה", "גיל" ו"פעולות". בכל שורה שם ההורה ומועד השליחה.',
    caption: `כל התגובות לטופס נשמרות בלשונית "תגובות", בלי תקרה על תגובות שאינן חתומות, בכל מסלול. מסמכים חתומים נספרים בנפרד, במכסת המסמכים של המסלול. ${NOTE}`,
  }),
  '/features/slack-integration': shot('feature-slack-integration-he', {
    width: 1200,
    height: 964,
    alt: 'החלון "התראת Slack" בטופס ב-Formy: המתג "מופעל" פועל, שדה החובה "כתובת Webhook של Slack" ריק, וההסבר "קבלו הודעת Slack בכל פעם שנשלחת תגובה לטופס. פתחו מדריך כדי ללמוד איך ליצור כתובת Webhook ל-Slack.". תחת "פעולות להודעת Slack" השדה "הודעת התראה" עם הטקסט "שליחה חדשה לטופס", והמתגים "כלול נתוני טופס" (פועל), "כלול שדות מוסתרים" (כבוי) ו"קישור \'פתיחת טופס\'" (פועל).',
    caption: `מדביקים את כתובת ה-Incoming Webhook שיצרתם ב-Slack, וקובעים מה ייכנס להודעה: הנוסח, נתוני הטופס והקישורים. ${NOTE}`,
  }),
  '/features/crm-integration': shot('feature-webhooks-he', {
    width: 1200,
    height: 894,
    alt: 'החלון "התראת Webhook" בטופס ב-Formy: המתג "מופעל" פועל, ובשדה החובה "כתובת ה-Webhook" כתובת לדוגמה, https://crm.example.com/hooks/formy/new-lead, עם ההסבר "כל תגובה נשלחת לכתובת הזאת כבקשת POST עם JSON. אם השרת לא זמין, ננסה שוב אוטומטית במשך 24 שעות.". מתחת החלקים הסגורים "הגדרות מתקדמות" ("הגדירו סוד חתימה וכותרות HTTP מותאמות") ו"הגדרת לוגיקה" ("כרגע האינטגרציה רצה על כל תגובה"), והכפתורים "שמירה" ו"סגירה".',
    caption: `כך מעבירים פנייה ל-CRM: מדביקים את הכתובת שה-CRM או כלי האוטומציה נותנים, וכל תגובה נשלחת אליה כ-JSON. המיפוי לשדות ה-CRM נעשה בצד המקבל. ${NOTE}`,
  }),
  '/features/zapier-make-integration': shot('feature-make-integration-he', {
    width: 1200,
    height: 978,
    alt: 'החלון "Make" בטופס ב-Formy: המתג "מופעל" פועל, המשפט "כל תגובה חדשה לטופס תישלח לתרחיש שלכם ב-Make, ומשם להמשך התהליך.", שדה החובה "כתובת ה-Webhook מ-Make" עם כתובת לדוגמה שמתחילה ב-https://hook.eu2.make.com, וההסבר "הכתובת שמודול Custom webhook מציג ב-Make. היא מתחילה ב-https://hook". מתחת, תחת "איך משיגים את הכתובת?", ארבעה שלבים, ובסוף החלק "הגדרת לוגיקה" עם "כרגע האינטגרציה רצה על כל תגובה".',
    caption: `החיבור ל-Make: מדביקים את כתובת ה-Webhook מהתרחיש, וכל תגובה חדשה נשלחת אליו. ל-Zapier ול-n8n מחברים דרך "התראת Webhook". הכתובת בצילום היא דוגמה. ${NOTE}`,
  }),
  '/features/notion-integration': shot('feature-make-integration-he', {
    width: 1200,
    height: 978,
    alt: 'החלון "Make" בטופס ב-Formy: המתג "מופעל" פועל, המשפט "כל תגובה חדשה לטופס תישלח לתרחיש שלכם ב-Make, ומשם להמשך התהליך.", שדה החובה "כתובת ה-Webhook מ-Make" עם כתובת לדוגמה שמתחילה ב-https://hook.eu2.make.com, וההסבר "הכתובת שמודול Custom webhook מציג ב-Make. היא מתחילה ב-https://hook". מתחת, תחת "איך משיגים את הכתובת?", ארבעה שלבים, ובסוף החלק "הגדרת לוגיקה" עם "כרגע האינטגרציה רצה על כל תגובה".',
    caption: `אין ב-Formy מחבר מובנה ל-Notion: התגובות יוצאות לתרחיש ב-Make דרך החלון הזה, והתרחיש מבצע את הפעולה מול ה-Database ב-Notion. הכתובת בצילום היא דוגמה. ${NOTE}`,
  }),
  '/features/monday-integration': shot('feature-make-integration-he', {
    width: 1200,
    height: 978,
    alt: 'החלון "Make" בטופס ב-Formy: המתג "מופעל" פועל, המשפט "כל תגובה חדשה לטופס תישלח לתרחיש שלכם ב-Make, ומשם להמשך התהליך.", שדה החובה "כתובת ה-Webhook מ-Make" עם כתובת לדוגמה שמתחילה ב-https://hook.eu2.make.com, וההסבר "הכתובת שמודול Custom webhook מציג ב-Make. היא מתחילה ב-https://hook". מתחת, תחת "איך משיגים את הכתובת?", ארבעה שלבים, ובסוף החלק "הגדרת לוגיקה" עם "כרגע האינטגרציה רצה על כל תגובה".',
    caption: `אין ב-Formy מחבר מובנה ל-monday.com: התגובות יוצאות לתרחיש ב-Make דרך החלון הזה, והתרחיש מבצע את הפעולה מול הלוח. הכתובת בצילום היא דוגמה. ${NOTE}`,
  }),
  // Taken by the feature-capture scenes on 2026-11-14 (data/seo/feature-captures.json).
  '/features/embed-forms': shot('feature-embed-forms-code-he', {
    width: 1200,
    height: 750,
    capturedAt: '2026-11-14',
    alt: 'הלשונית "שיתוף" של טופס ב-Formy, בחלק "עוד אפשרויות": שלוש אפשרויות סגורות, "ממלאים רשומה עסקית בעצמכם?", "גישה מהירה מהטלפון" ו"קישורים אישיים ומילוי מראש", ומתחתן "הטמעת הטופס באתר" פתוחה, עם ההסבר "קוד HTML שמציג את הטופס בתוך דף באתר שלכם, או כחלון קופץ.". בשדה הקוד מופיעה תחילת קוד ה-iframe עם כתובת הטופס ב-formy.co.il, ולידו הכפתור "העתקת הקוד". מתחת הכפתור "הטמעה כ-פופאפ".',
    caption: `בלשונית "שיתוף" של הטופס פותחים את "הטמעת הטופס באתר", מעתיקים את הקוד ומדביקים אותו בעמוד באתר. לכפתור צף לוחצים על "הטמעה כ-פופאפ", ושם מעתיקים קוד אחר. ${NOTE}`,
  }),
  '/features/google-sheets-integration': shot('feature-google-sheets-integration-he', {
    width: 1200,
    height: 964,
    capturedAt: '2026-11-13',
    alt: 'החלון "Google Sheets" בטופס ב-Formy: המתג "מופעל" פועל, עם ההסבר "שמירת התגובות ב-Google Sheets, בשורה לכל תגובה או לכל פריט.". תחת "חשבון Google המחובר" מופיע החשבון לדוגמה office@example.com, שנבחר אוטומטית כי הוא היחיד. בשאלה "לאן יגיעו התגובות?" נבחר "יצירת קובץ Google Sheets חדש", ולא "שימוש בקובץ Google Sheets קיים". בתחתית הסיכום: בשמירה ייווצר קובץ בשם הטופס, "הרשמה לסדנת אפייה", ותגובות שכבר התקבלו לא יועברו.',
    caption: `בוחרים חשבון Google ולאן יגיעו התגובות: קובץ חדש בשם הטופס, או לשונית חדשה בקובץ קיים. מהשמירה והלאה כל תגובה חדשה נשמרת בגיליון, ותגובות שכבר התקבלו לא מועברות. החשבון בצילום הוא דוגמה. ${NOTE}`,
  }),
  '/features/save-and-resume': shot('feature-save-and-resume-settings-he', {
    width: 1200,
    height: 843,
    capturedAt: '2026-11-13',
    alt: 'הלשונית "שליחה ותגובות" בהגדרות של טופס ב-Formy. בחלק "כפתורים וטיוטות" השדה "טקסט כפתור שליחה" עם הטקסט "שליחת ההרשמה", ושני מתגים פועלים: "שמירה אוטומטית של תגובת הטופס", עם ההסבר "שומר את ההתקדמות בדפדפן של המשיב, כדי שיוכל להמשיך מאוחר יותר מאותו מכשיר.", ו"שמירה והמשך אחר כך", שבהסבר שלו כתוב "משיבים יכולים לשמור את מה שמילאו ולקבל במייל קישור להמשך, מכל מכשיר, למשך 30 יום.". מתחת החלק "יעד התגובה", ובו נבחר "יצירת רשומה חדשה".',
    caption: `השמירה האוטומטית שומרת את התשובות בדפדפן של המשיב, כדי שיחזור אליהן מאותו מכשיר. "שמירה והמשך אחר כך", מבייסיק ובטופס ארוך, שולחת לו במייל קישור שפותח את הטופס מכל מכשיר. ${NOTE}`,
  }),

  // ------------------------------------- reused from the pages that captured them
  '/features/conditional-logic': shot('help-logic-editor-he', {
    width: 1440,
    height: 900,
    capturedAt: '2026-10-17',
    source: 'data/help/screenshots.js#logicEditor',
    alt: 'עורך הטפסים של Formy עם הטופס "פנייה לשירות הלקוחות של המאפייה של נועה". ברשימת השדות נבחר השדה "מספר הזמנה", שמסומן "מוסתר". בחלונית ההגדרות שלו, החלק "לוגיקה מתקדמת" מסומן "מוגדר": תחת "כשהתנאים הבאים מתקיימים" התנאי "סוג הפנייה שווה ל־תלונה", ותחת "אז", ב"מה לעשות בשדה הזה", מסומנים "הצגת שדה" ו"הפיכת השדה לחובה", ו"מילוי ערך אוטומטי" לא מסומן. בתצוגה המקדימה של הטופס השדה המוסתר לא מופיע.',
    caption: `תנאי על שדה אחד: "מספר הזמנה" מוסתר, ומופיע כשדה חובה רק כשבשאלה "סוג הפנייה" נבחר "תלונה". ${NOTE}`,
  }),
})

/**
 * /features/webhooks keeps its payload sample as the hero. The same Webhook
 * window that heads /features/crm-integration illustrates its signing section
 * and is its primaryImageOfPage, in place of the social card.
 */
export const WEBHOOKS_SETTINGS_SCREENSHOT = Object.freeze({
  ...FEATURE_HERO_SCREENSHOTS['/features/crm-integration'],
  caption: `החלון "התראת Webhook" בטופס: מדביקים את כתובת ה-Endpoint שלכם, ובחלק "הגדרות מתקדמות" קובעים סוד חתימה וכותרות HTTP. הכתובת בצילום היא דוגמה. ${NOTE}`,
})

/**
 * Feature pages that keep the shared editor shot, and why a real hero of their
 * own can't be shown truthfully yet.
 *
 * /features/paper-form-to-digital left this list with SEO #35 (2026-10-17): it
 * now opens text-first and shows #25's real original-PDF captures in its
 * signature section. A capture of an AI import itself still needs a stack with
 * its own AI key, like /features/ai-form-builder.
 */
export const FEATURE_HERO_SKIPPED = Object.freeze({
  '/features/ai-form-builder': 'The capability is AI generation. A stack without an AI key shows "יצירה עם AI אינה זמינה כרגע" on the create screen, and customer accounts are never used for captures. Capture it on a local stack that has its own key.',
  '/features/custom-domain': 'custom_domains is off in production (/api/content/feature-flags, read 2026-10-17). A capture of the domain settings would show a switched-off feature as available.',
})
