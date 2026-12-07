/**
 * @fileoverview The real screenshots in the help articles
 * (data/help/articles/*.js name them by key: `figure` on a step or a section,
 * `checkFigures` under "how to check").
 *
 * Two kinds:
 *   - captured for the help center (SEO + GEO plan item #31) on 2026-10-17,
 *     from a local run of the seo-geo-integration trunk (098e6854b) with
 *     production's upstream switches and an invented Hebrew form, "פנייה
 *     לשירות הלקוחות של המאפייה של נועה". The browser sent nothing to Google
 *     before the consent prompt was answered. Files named help-*-he;
 *   - reused from the pages that captured them, same file and same bytes, with
 *     the alt text of their source (`source` says where; test/unit/
 *     help-center.test.ts compares the two) and a caption written for the step.
 *
 * Every file is WebP with a JPEG fallback, at the width and height declared
 * here, without camera or editor metadata (the same test reads both). /img/**
 * is served as immutable, so new bytes need a new file name. `display` sizes
 * it on the page (components/pages/help/HelpFigure.vue): `phone` at phone
 * width, `narrow` (a tall dialog) at half the column, `wide` across it.
 */

const NOTE = 'צילום מסך מהמוצר, עם נתונים בדויים.'
const LOCAL_NOTE = 'צילום מסך מהמוצר בהרצה מקומית, עם נתונים בדויים.'

/** The day the help center's own captures were taken. */
export const HELP_SCREENSHOTS_CAPTURED_AT = '2026-10-17'

const shot = (name, { width, height, display, capturedAt, alt, caption, source = null }) => Object.freeze({
  webp: `/img/product/${name}.webp`,
  jpg: `/img/product/${name}.jpg`,
  width,
  height,
  display,
  capturedAt,
  alt,
  caption,
  source,
})

export const HELP_SCREENSHOTS = Object.freeze({
  // --------------------------------------------- captured for the help center
  // Batch fill: the tab's first run, from a local run of the batch fill branch
  // on 2026-10-18, cropped to the tab bar and the intro.
  batchFillIntro: shot('help-batch-fill-intro-he', {
    width: 432,
    height: 540,
    display: 'narrow',
    capturedAt: '2026-10-18',
    alt: 'הלשונית "מילוי מרוכז" בעמוד של טופס ב-Formy, מסומנת בין "תגובות" ל"סיכום", כשעוד אין לטופס רשימה. בראש: "תגובה לכל שורה ברשימה, בלי לשלוח קישורים" והסבר קצר, ומתחת שלושה צעדים ממוספרים: "מדביקים את הרשימה", "מסמנים מי בסבב הזה" ו"בודקים ויוצרים".',
    caption: `בפעם הראשונה הלשונית "מילוי מרוכז" מסבירה בשלושה צעדים איך עובדים איתה. ${LOCAL_NOTE}`,
  }),
  // Bulk send with several signers per document: from a local run of the
  // bulk-send multi-signer branch on 2026-10-23, with an invented building
  // ("הסכמת בעלי הדירות לשיפוץ הלובי") and example.com addresses. Cropped to
  // the grouping control of the recipients step and to the row check of the
  // last step.
  bulkSendGrouping: shot('help-bulk-send-grouping-he', {
    width: 1344,
    height: 479,
    display: 'wide',
    capturedAt: '2026-10-23',
    alt: 'החלק "כמה חותמים במסמך אחד" בשליחה מרוכזת ב-Formy, אחרי שהודבקה רשימה של בעלי דירות. מתחת להסבר כתוב "הטופס מוגדר לעד 3 חותמים במסמך.", וברשימה "קיבוץ שורות לפי עמודה" נבחרה העמודה "דירה". מתחת: "4 מסמכים • 8 חותמים", ובתיבה "המסמכים הראשונים, לפי סדר החתימה": במסמך 1 דנה לוי ואחריה יואב כהן, במסמך 2 רונית אברהם ואחריה אבי אברהם, ובמסמך 3 מיכל גבאי.',
    caption: `בוחרים עמודה, ושורות עם אותו ערך בה הופכות למסמך אחד. סדר השורות הוא סדר החתימה. ${LOCAL_NOTE}`,
  }),
  bulkSendRowCheck: shot('help-bulk-send-row-check-he', {
    width: 1344,
    height: 1089,
    display: 'wide',
    capturedAt: '2026-10-23',
    alt: 'החלק "בדיקת שורות" בשלב "בדיקה ושליחה" של שליחה מרוכזת ב-Formy: "4 מסמכים • 8 חותמים", הכפתורים "מעבר לבעיה הראשונה" ו"הורדת השורות לתיקון", והמסננים "מוכנים לשליחה" (2), "עם הערות" (1) ו"לא יישלחו" (1). דירה 1, משורות 2 ו-3, מוכנה לשליחה: דנה לוי חותמת ראשונה, יואב כהן שני, והשלב השלישי מסומן "דולג — לא הוזנה כתובת לחותם". דירה 2 מסומנת "עם הערות", כי רונית אברהם ואבי אברהם משתמשים באותו מייל. דירה 3, משורה 6, לא תישלח, כי "כתובת המייל לא תקינה". דירה 4 מוכנה עם שלושה חותמים.',
    caption: `בדיקת השורות מראה מה יקרה לכל מסמך לפני שמשהו יוצא: שניים מוכנים, אחד יישלח עם הערה, ואחד לא יישלח. ${LOCAL_NOTE}`,
  }),
  // The organization brand: from a local run of the brand and letterhead
  // branch on 2026-11-10, with the help center's invented bakery and a logo
  // drawn for it, set and saved through the real "מיתוג" tab. Cropped to the
  // workspace settings dialog, at the top of the tab and at the letterhead.
  brandWorkspace: shot('help-workspace-brand-he', {
    width: 1344,
    height: 1076,
    display: 'wide',
    capturedAt: '2026-11-10',
    alt: 'הלשונית "מיתוג" בהגדרות סביבת העבודה ב-Formy, בחלק "מיתוג הארגון". ב"לוגו" מופיע הלוגו העגול והחום של המאפייה, עם "החלפת הלוגו" ו"הסרת הלוגו". ב"צבע מודגש" הקוד 8A4B24, וב"גופן" נבחר "פרנק ריהל" מתוך רשת של גופנים, שכל אחד מהם כותב "שלום". בצד, תחת "תצוגה מקדימה", נבחר "דף הטופס": "טופס הצטרפות לדוגמה" על רקע בהיר, עם הלוגו וכפתור "שליחה" חום.',
    caption: `המיתוג של המאפייה: לוגו, צבע וגופן שמגדירים פעם אחת, והתצוגה המקדימה מראה טופס לדוגמה איתם. ${LOCAL_NOTE}`,
  }),
  brandLetterhead: shot('help-letterhead-he', {
    width: 1344,
    height: 756,
    display: 'wide',
    capturedAt: '2026-11-10',
    alt: 'החלק "נייר מכתבים ל-PDF" בלשונית "מיתוג" של סביבת העבודה ב-Formy, ובו נבחר "כותרת ותחתית". "לוגו בראש העמוד" מופעל, ב"שם הארגון" כתוב "המאפייה של נועה", ב"שורת פרטי קשר" כתוב "הזמנות: noa@example.com", "קו בצבע המודגש מתחת לכותרת" מופעל, וב"יישור" נבחר יישור לימין. בצד נבחרו "קובץ ה-PDF" ו"עמוד ראשון": הטופס לדוגמה כעמוד PDF, עם הלוגו ושם המאפייה בראש העמוד, קו חום מתחתם ושורת פרטי הקשר בתחתית, ומתחתיו הכפתור "פתיחה בתצוגה הגדולה".',
    caption: `נייר מכתבים מורכב מהלוגו, השם ושורת פרטי הקשר. התצוגה המקדימה מצוירת במנוע ה-PDF עצמו. ${LOCAL_NOTE}`,
  }),
  logicEditor: shot('help-logic-editor-he', {
    width: 1440,
    height: 900,
    display: 'wide',
    capturedAt: HELP_SCREENSHOTS_CAPTURED_AT,
    alt: 'עורך הטפסים של Formy עם הטופס "פנייה לשירות הלקוחות של המאפייה של נועה". ברשימת השדות נבחר השדה "מספר הזמנה", שמסומן "מוסתר". בחלונית ההגדרות שלו, החלק "לוגיקה מתקדמת" מסומן "מוגדר": תחת "כשהתנאים הבאים מתקיימים" התנאי "סוג הפנייה שווה ל־תלונה", ותחת "אז", ב"מה לעשות בשדה הזה", מסומנים "הצגת שדה" ו"הפיכת השדה לחובה", ו"מילוי ערך אוטומטי" לא מסומן. בתצוגה המקדימה של הטופס השדה המוסתר לא מופיע.',
    caption: `כלל על השדה "מספר הזמנה": הוא מוסתר כברירת מחדל, ומופיע כחובה רק כשבשאלה "סוג הפנייה" נבחר "תלונה". ${NOTE}`,
  }),
  logicOverview: shot('help-logic-overview-he', {
    width: 1152,
    height: 848,
    display: 'wide',
    capturedAt: HELP_SCREENSHOTS_CAPTURED_AT,
    alt: 'החלון "בדיקת הלוגיקה בטופס" בעורך של Formy. ב"מילוי לדוגמה" נבחרה התשובה "תלונה" לשאלה "סוג הפנייה". מתחת, תחת "כלל אחד בטופס", הכלל של השדה "מספר הזמנה" עם "הצגת שדה" ו"הפיכת השדה לחובה", והשורה "כאשר סוג הפנייה שווה ל־תלונה", מסומן "מופעל עכשיו".',
    caption: `"בדיקת לוגיקה": כל הכללים בטופס במקום אחד. בוחרים תשובה לדוגמה ורואים איזה כלל מופעל, בלי לשלוח תגובה. ${NOTE}`,
  }),
  analyticsSettings: shot('help-analytics-settings-he', {
    width: 1200,
    height: 553,
    display: 'wide',
    capturedAt: HELP_SCREENSHOTS_CAPTURED_AT,
    alt: 'הלשונית "אנליטיקה" בהגדרות של טופס ב-Formy, עם הכפתור "עזרה" ליד הכותרת. בחלק "מערכת אנליטיקה" נבחר "Google Analytics (גוגל אנליטיקס)" מבין שלוש האפשרויות, וליד הכותרת המצב "מחובר". בשדה "מזהה מדידה" כתוב מזהה לדוגמה שמתחיל ב-G-, ומתחתיו "את מזהה המדידה תמצאו ב-Google Analytics."',
    caption: `הלשונית "אנליטיקה": בוחרים כלי ומדביקים את המזהה, והמצב משתנה ל"מחובר". המזהה בצילום הוא דוגמה. ${NOTE}`,
  }),
  trackingConsentPhone: shot('help-tracking-consent-phone-he', {
    width: 585,
    height: 1266,
    display: 'phone',
    capturedAt: HELP_SCREENSHOTS_CAPTURED_AT,
    alt: 'טופס בעברית בטלפון, ובתחתית המסך החלונית "הבחירה שלכם לגבי מדידה בטופס הזה": בעל הטופס משתמש ב־Google Analytics כדי למדוד ביקורים ושליחות, הכלי שייך לבעל הטופס ולא ל-Formy, ואפשר למלא ולשלוח את הטופס גם בלי זה. מתחת הכפתורים "בלי מדידה" ו"אישור מדידה".',
    caption: `מה רואה מי שפותח את הטופס בקישור, כשמחובר לו כלי מדידה. עד שלוחצים "אישור מדידה" הכלי לא נטען. ${LOCAL_NOTE}`,
  }),
  embedSection: shot('help-embed-section-he', {
    width: 1200,
    height: 265,
    display: 'wide',
    capturedAt: HELP_SCREENSHOTS_CAPTURED_AT,
    alt: 'החלק "הטמעת הטופס" בלשונית השיתוף של Formy: ההסבר "אפשר להטמיע את הטופס באתר שלכם על ידי העתקת קוד ה-HTML הבא.", שדה שמציג את תחילת הקוד, שמתחיל ב-iframe, והכפתורים "העתקת הקוד" ו"הטמעה כ-פופאפ".',
    caption: `החלק "הטמעת הטופס" בלשונית "שיתוף". הצילום מהרצה מקומית, ולכן הכתובת בקוד שייכת למחשב המקומי. ${NOTE}`,
  }),
  embedPopupOptions: shot('help-embed-popup-options-he', {
    width: 724,
    height: 700,
    display: 'narrow',
    capturedAt: HELP_SCREENSHOTS_CAPTURED_AT,
    alt: 'החלק "התאמה אישית" בחלון של הטמעה כפופאפ: "צבע רקע המעגל" בכחול, השדה "אימוג\'י" עם בועת דיבור, "מיקום" עם האפשרויות "למטה מימין", שמסומנת, ו"למטה משמאל", והשדה "רוחב מרבי לטופס (פיקסל)" עם הערך 500.',
    caption: `האפשרויות של החלון הקופץ: צבע הכפתור העגול, האימוג'י שעליו, הפינה שבה הוא מופיע והרוחב המרבי של הטופס. ${NOTE}`,
  }),
  runningNumberPanel: shot('help-running-number-panel-he', {
    width: 1440,
    height: 900,
    display: 'wide',
    capturedAt: '2026-10-19',
    alt: 'עורך הטפסים של Formy עם הטופס "קבלות ועד בית (בדיקה)". ברשימת השדות נבחר השדה "מספר קבלה", שמסומן "מוסתר". בחלונית ההגדרות של השדה המתג "מספר רץ אוטומטי" פועל, ומתחתיו "הגדרות המספור": השורה "התגובה הבאה תקבל 2027-0057", השדות "המספר הבא", "קידומת (לא חובה)" ו"מינימום ספרות", המשפט "המספר מודפס ב-PDF של כל תגובה, אף שהשדה מוסתר בטופס" והקישור "התחלת סדרה חדשה".',
    caption: `מספר קבלה שממשיך סדרה קיימת: הקידומת 2027- והריפוד לארבע ספרות יוצרים את התצוגה המקדימה של התגובה הבאה. ${LOCAL_NOTE}`,
  }),
  // A client list pasted from a sheet: from a local run of the client list
  // branch on 2026-12-06 with the option rows editor production uses, after
  // pasting seven invented rows of name, phone and address (one name twice).
  // Cropped to the field's options and the notice under them.
  clientListPaste: shot('help-client-list-paste-he', {
    width: 602,
    height: 938,
    display: 'narrow',
    capturedAt: '2026-12-06',
    alt: 'רשימת האפשרויות של שדה בחירה מרשימה אחרי הדבקה מגיליון: שש שורות, "יוסי לוי שיפוצים", "מאפיית נועה", "ועד הבית הזית 7", "גן הילדים השקד", "דוד כהן, אילת" ו"סטודיו אורן". מתחתיהן ההודעה "נוספו 6 אפשרויות מהרשימה שהדבקתם. הדבקתם טבלה, ולכן מכל שורה נשמרה רק עמודה אחת. שם אחד הופיע פעמיים ונשמר פעם אחת. אפשרויות הדוגמה שהיו בשדה הוסרו." ולידה הבחירה "העמודה שנשמרה" על עמודה 1.',
    caption: `הדבקה של שלוש עמודות, שם, טלפון וכתובת: נשארו רק השמות, והשם שהופיע פעמיים נשמר פעם אחת. ${LOCAL_NOTE}`,
  }),
  summaryBreakdown: shot('help-summary-breakdown-he', {
    width: 1440,
    height: 1100,
    display: 'wide',
    capturedAt: '2026-10-19',
    alt: 'בלשונית "סיכום" של הטופס "קבלות ועד בית (בדיקה)" ב-Formy, הכרטיס "סכום" מציג "סה״כ" 7,602.00, ומתחתיו בשורה אחת "ממוצע" 475.13, "מינימום" 75.25, "מקסימום" 1,200.50 ו"תגובות" 16. בשדה "פילוח לפי" נבחר "סוג תשלום", ומתחתיו טבלה עם השורות "דמי ועד" (3,850.00, 11 תגובות, 51%), "תיקון מעלית" (3,601.50, 3 תגובות, 47%) ו"שונות" (150.50, 2 תגובות, 2%), ושורת "סה״כ" 7,602.00.',
    caption: `כרטיס מספרי בסיכום עם פילוח לפי "סוג תשלום": הסכום הכולל נשאר אותו סכום, והטבלה מחלקת אותו לקבוצות. ${LOCAL_NOTE}`,
  }),
  // A local run of the signature-and-stamp branch: an invented company stamp,
  // photographed on plain paper and cleaned on the device, with a signature
  // drawn over it, on a 390×844 phone.
  stampSheet: shot('help-signature-stamp-sheet-he', {
    width: 585,
    height: 1266,
    display: 'phone',
    capturedAt: '2026-11-11',
    alt: 'המסך המלא של השדה "חתימה וחותמת של החברה" בטלפון, עם הכפתור "סגירה". למעלה השלבים "חותמת" ו"חתימה", שניהם מסומנים כגמורים, ומתחתם "אפשר להוסיף עוד קווים, לבטל את האחרון או לנקות ולחתום מחדש.". על הדף הלבן חותמת מלבנית כחולה של חברה בדויה, עם השם, ח.פ. וכתובת, וחתימה בדיו שחורה שעוברת עליה ויוצאת מגבולותיה. מתחת לדף "אפשר לסובב את הטלפון לרוחב כדי לקבל יותר מקום.", הכפתורים "ביטול פעולה", "ניקוי" ו"העלאת תמונה של החתימה", ולמטה הכפתור "סיום".',
    caption: `החותמת כבר במקומה, והחתימה עוברת מעליה. "סיום" מחזיר לטופס, והשדה שומר את שתיהן יחד. ${LOCAL_NOTE}`,
  }),

  // ------------------------------------- reused from the pages that captured them
  calcEditor: shot('calculated-fields-editor-he', {
    width: 1440,
    height: 900,
    display: 'wide',
    capturedAt: '2026-10-16',
    source: 'data/seo/calculated-fields.js#editor',
    alt: 'עורך הטפסים של Formy עם הטופס ״הזמנת מארזי שי לחג״. בחלונית ההגדרות של השדה המחושב ״סכום לפני מע״מ״: ״מה מחשבים״ מוגדר ל״מכפלת השדות״ עם השדות ״כמות מארזים״ ו״מחיר למארז לפני מע״מ (₪)״, ומתחתם ״הוספת שדה לחישוב״, ״אפשרויות מתקדמות״, ״משפט עוטף (לא חובה)״ ו״אופן ההצגה בטופס״. בתצוגה המקדימה: 3 מארזים ב-120, סכום לפני מע״מ 360, מע״מ 64.8 והשורה ״סה״כ לתשלום: 424.8 ₪״.',
    caption: `שדה מחושב עם "מכפלת השדות": שני שדות מספר נבחרים לחישוב, והתוצאה מתעדכנת בתצוגה המקדימה. בצילום טופס אחר מזה שבמדריך, עם אותם שלבים. ${NOTE}`,
  }),
  calcRespondent: shot('calculated-fields-respondent-he', {
    width: 780,
    height: 1200,
    display: 'phone',
    capturedAt: '2026-10-16',
    source: 'data/seo/calculated-fields.js#respondent',
    alt: 'טופס הזמנה בטלפון, אחרי שהמשיב הקליד 3 בשדה ״כמות מארזים״ ו-120 בשדה ״מחיר למארז לפני מע״מ (₪)״: מתחת לשדות מוצגים סכום לפני מע״מ 360, מע״מ 18% בסך 64.8 והשורה ״סה״כ לתשלום: 424.8 ₪״, ומתחתם הכפתור ״שליחה״.',
    caption: `כך המשיב רואה את התוצאה בטלפון: היא מתעדכנת תוך כדי הקלדה, והטקסט סביבה בא מהמשפט העוטף. ${NOTE}`,
  }),
  itemsEditor: shot('repeatable-items-editor-he', {
    width: 1600,
    height: 944,
    display: 'wide',
    capturedAt: '2026-10-16',
    source: 'data/seo/repeatable-items.js#editor',
    alt: 'עורך הטפסים של Formy עם הטופס ״הרשמה קבוצתית לסדנה״. בחלונית ההגדרות של רשימת הפריטים ״משתתפים״: שלושה שדות בכל פריט (שם מלא, דוא"ל וארוחה), הכפתור ״הוספת שדה״, הכיתוב ״הוספת משתתף״ והשם ״משתתף״ לכל פריט, מינימום 1 ומקסימום 10 פריטים, והאפשרות ״הצגת סיכום של הפריטים״. בתצוגה המקדימה: משתתף 1 והכפתור ״הוספת משתתף״.',
    caption: `רשימת הפריטים "משתתפים" בעורך: השדות בכל פריט, הכיתוב על הכפתור, השם של כל פריט, והמינימום והמקסימום. ${NOTE}`,
  }),
  itemsRespondent: shot('repeatable-items-respondent-he', {
    width: 640,
    height: 1231,
    display: 'phone',
    capturedAt: '2026-10-16',
    source: 'data/seo/repeatable-items.js#respondent',
    alt: 'טופס הרשמה בטלפון: אחרי שם הארגון ואיש הקשר, ברשימה ״משתתפים״ מוצג משתתף 2 עם שם מלא, דוא"ל ובחירת ארוחה, והמשתתף הבא נראה בקצה. מעל הפריטים הכפתורים ״לפריט הקודם״ ו״לפריט הבא״, ומתחתם הכפתורים ״הוספת משתתף״ ו״שליחת ההרשמה״.',
    caption: `הרשימה בטלפון: הפריטים מוצגים זה לצד זה, ועוברים ביניהם בגלילה או בכפתורים. ${NOTE}`,
  }),
  exportDialog: shot('repeatable-items-export-rows-he', {
    width: 960,
    height: 1393,
    display: 'narrow',
    capturedAt: '2026-10-16',
    source: 'data/seo/responses-and-exports.js#exportDialog',
    alt: 'החלון ״ייצוא תגובות״ ב-Formy. ב״סוג הקובץ״ ארבע אפשרויות, ונבחר ״גיליון Excel · XLSX״; מתחתיו ״טבלת CSV״, ״קובץ JSON״ ו״מסמכי PDF · קובץ ZIP״. ב״שדות לייצוא״ נבחר ״כל שדות התשובה הפעילים״, ומתחתיו ״רק השדות שמוצגים בטבלה״ ו״בחירת שדות״. ב״מבנה השורות״ נבחרה שורה לכל פריט ברשימת המשתתפים במקום ״שורה אחת לכל תגובה״. בתחתית ״ייצוא תגובה אחת״ ו״סגירה״.',
    caption: `החלון "ייצוא תגובות": סוג הקובץ, השדות, ובטופס עם רשימת פריטים גם מבנה השורות. הכפתור בתחתית אומר כמה תגובות ייכללו. ${NOTE}`,
  }),
  responsesTable: shot('responses-and-exports-table-he', {
    width: 1200,
    height: 1395,
    display: 'narrow',
    capturedAt: '2026-10-17',
    source: 'data/seo/responses-and-exports.js#table',
    alt: 'לשונית ״תגובות״ של טופס הרשמה לכנס ב-Formy, בתצוגת ״סקירה״. מעל הרשימה המעבר ל״טבלת נתונים״, שדה ״חיפוש...״ והכפתורים ״שדות״ ו״ייצוא״. 12 תגובות מוצגות מהחדשה לישנה. בכל שורה שם מלא ומתחתיו תאריך ושעה, אימייל, ״טלפון נייד״ עם הקידומת הבינלאומית של ישראל, ובעמודת ״פעולות״ צפייה, ״ייצוא״ ותפריט נוסף.',
    caption: `לשונית "תגובות": הכפתור "ייצוא" נמצא מעל הרשימה, ליד החיפוש. ${LOCAL_NOTE}`,
  }),
  // The hero of /features/save-and-resume (data/seo/feature-captures.json).
  saveForLaterSettings: shot('feature-save-and-resume-settings-he', {
    width: 1200,
    height: 843,
    display: 'wide',
    capturedAt: '2026-11-13',
    source: 'data/seo/feature-hero-screenshots.js#/features/save-and-resume',
    alt: 'הלשונית "שליחה ותגובות" בהגדרות של טופס ב-Formy. בחלק "כפתורים וטיוטות" השדה "טקסט כפתור שליחה" עם הטקסט "שליחת ההרשמה", ושני מתגים פועלים: "שמירה אוטומטית של תגובת הטופס", עם ההסבר "שומר את ההתקדמות בדפדפן של המשיב, כדי שיוכל להמשיך מאוחר יותר מאותו מכשיר.", ו"שמירה והמשך אחר כך", שבהסבר שלו כתוב "משיבים יכולים לשמור את מה שמילאו ולקבל במייל קישור להמשך, מכל מכשיר, למשך 30 יום.". מתחת החלק "יעד התגובה", ובו נבחר "יצירת רשומה חדשה".',
    caption: `בלשונית "שליחה ותגובות", בחלק "כפתורים וטיוטות": המתג "שמירה והמשך אחר כך" נמצא מתחת לשמירה האוטומטית, והוא פועל מראש. ${NOTE}`,
  }),
  prefillEditor: shot('prefilled-links-editor-he', {
    width: 1600,
    height: 777,
    display: 'wide',
    capturedAt: '2026-10-16',
    source: 'data/seo/prefilled-links.js#editor',
    alt: 'עורך הטפסים של Formy עם הטופס ״אישור חבילה ופרטי לקוח״. ברשימת השדות ״מספר לקוח״ מסומן ״מוסתר״, ובתצוגה המקדימה השדות ״חבילה״ ו״מחיר חודשי (₪)״ אפורים ונעולים, והשדה המוסתר לא מוצג.',
    caption: `בעורך: שדה "מושבת" מוצג אפור ונעול, ושדה "מוסתר" מסומן ברשימת השדות ולא מופיע בטופס. ${LOCAL_NOTE}`,
  }),
  prefillShare: shot('prefilled-links-share-he', {
    width: 840,
    height: 1045,
    display: 'narrow',
    capturedAt: '2026-10-16',
    source: 'data/seo/prefilled-links.js#share',
    alt: 'החלון ״מילוי מראש לטופס דרך ה-URL״ בלשונית השיתוף של Formy: בשדה ״חבילה״ מסומנת ״חבילה 2״, בשדה ״מחיר חודשי (₪)״ כתוב 13000, הטלפון ו״תאריך התחלה מבוקש״ ריקים, ובשדה ״מספר לקוח (שדה מוסתר)״ כתוב C-1042. מתחת הכפתור ״יצירת URL עם מילוי מראש״, ובחלק ״כתובת מילוי מראש״ הקישור שנוצר והכפתור ״העתקת כתובת״.',
    caption: `החלון שבו יוצרים את הקישור: ממלאים רק את הערכים של הלקוח הזה, יוצרים את הכתובת ומעתיקים. ${LOCAL_NOTE}`,
  }),
  prefillPhone: shot('prefilled-links-phone-he', {
    width: 640,
    height: 999,
    display: 'phone',
    capturedAt: '2026-10-16',
    source: 'data/seo/prefilled-links.js#phone',
    alt: 'הטופס כפי שנפתח בטלפון מהקישור הממולא: בשדה הראשון כתוב ״דנה כהן״ ואפשר לערוך אותו, ב״חבילה״ מסומנת ״חבילה 2״ והאפשרויות אפורות ונעולות, ב״מחיר חודשי (₪)״ כתוב 13000 בשדה אפור ונעול, ״טלפון״ ו״תאריך התחלה מבוקש״ ריקים, ובסוף הכפתור ״שליחה״.',
    caption: `כך הלקוחה פותחת את הקישור: השם כבר כתוב, החבילה והמחיר נעולים, ואת השאר היא ממלאת. ${LOCAL_NOTE}`,
  }),
  accessSettings: shot('form-access-controls-settings-he', {
    width: 1200,
    height: 1260,
    display: 'narrow',
    capturedAt: '2026-10-17',
    source: 'data/seo/form-access-controls.js#settings',
    alt: 'הלשונית ״אבטחה וגישה״ בהגדרות של טופס ב-Formy. בחלק ״גישה לטופס״ השדה ״סיסמת טופס״ מלא בסיסמה Studio2026, וליד הכותרת ״מוגן בסיסמה״. בחלק ״זמינות ומכסות״ נקבעו ״תאריך סגירה״ 12/12/2026 18:00, ו״מגבלת מספר תגובות״ 25, וליד הכותרת התאריך שבו הטופס ייסגר. מתחת לכל אחת מהן ההודעה שלה: ב״טקסט טופס סגור״ שההרשמה נסגרה, וב״טקסט בהגעה למגבלה״ שכל המקומות נתפסו.',
    caption: `הלשונית "אבטחה וגישה" עם שלוש ההגבלות: סיסמה, תאריך ושעת סגירה ומספר תגובות מרבי, כל אחת עם ההודעה שלה. ${LOCAL_NOTE}`,
  }),
  accessPassword: shot('form-access-controls-password-he', {
    width: 640,
    height: 525,
    display: 'phone',
    capturedAt: '2026-10-17',
    source: 'data/seo/form-access-controls.js#password',
    alt: 'הטופס כפי שנפתח בטלפון למי שעוד לא הקליד את הסיסמה: השדה ״סיסמה״, מתחתיו ההסבר ״הטופס הזה מוגן בסיסמה.״ והכפתור ״שליחה״, בלי אף שאלה של הטופס.',
    caption: `מה רואה מי שפותח את הקישור לפני שהקליד את הסיסמה: אף שאלה של הטופס לא מוצגת. ${LOCAL_NOTE}`,
  }),
  accessClosed: shot('form-access-controls-closed-he', {
    width: 640,
    height: 427,
    display: 'phone',
    capturedAt: '2026-10-17',
    source: 'data/seo/form-access-controls.js#closed',
    alt: 'אותו טופס בטלפון אחרי שנסגר: במקום השאלות מופיעה, ליד סמל של מנעול, ההודעה ״ההרשמה לאירוע נסגרה. אם כבר נרשמתם, אין צורך להירשם שוב: ההרשמה שלכם שמורה.״',
    caption: `טופס שנסגר: במקום השאלות מוצג הטקסט שכתבתם ב"טקסט טופס סגור". ${LOCAL_NOTE}`,
  }),
  roundSettings: shot('signing-round-settings-he', {
    width: 1200,
    height: 631,
    display: 'wide',
    capturedAt: '2026-10-16',
    source: 'data/seo/signature-screenshots.js#roundSettings',
    alt: 'הקטע "סבב חתימות" בהגדרות טופס ב-Formy: המתג "הפעלת סבב חתימות" פועל, עם ההסבר "לאחר שליחת הטופס, הוא יישלח לגורמים שהגדרתם — אחד אחרי השני."; המתג "יידוע משיב הטופס על סבב החתימות" פועל; "הפעלת הסבב רק בתנאים מסוימים" כבוי; ובשורה "סדר הסבב": משיב הטופס, אישור מנהלת התפעול, חתימת נציגת העסק ועותק להנהלת החשבונות.',
    caption: `סבב שהוגדר ונשמר: "סדר הסבב" מתחיל במשיב הטופס, ואחריו אישור, חתימה ועותק, לפי הסדר. ${NOTE}`,
  }),
  roundTimeline: shot('signing-round-timeline-he', {
    width: 1248,
    height: 674,
    display: 'wide',
    capturedAt: '2026-10-16',
    source: 'data/seo/signature-screenshots.js#roundTimeline',
    alt: 'ציר "סבב החתימות" בחלון תגובה ב-Formy, בסטטוס "ממתין לחתימה", עם הכפתורים "הורדת כל הגרסאות", "שליחת תזכורת" ו"ביטול הסבב". משיב הטופס הושלם ב-16.10.2026, 18:43; ל"אישור מנהלת התפעול" (michal.ops@example.com) הבקשה נשלחה באותה דקה, עם הקישור "החלפת נמען"; ל"חתימת נציגת העסק" עדיין לא נשלחה בקשה; ול"עותק להנהלת החשבונות" יישלח עותק כשהמסמך יגיע לשלב הזה.',
    caption: `"סבב החתימות" בתוך התגובה: מי סיים, למי נשלחה בקשה, ומשם שולחים תזכורת, מחליפים נמען או מבטלים. ${NOTE}`,
  }),
  completionCertificate: shot('signature-completion-certificate-he', {
    width: 1000,
    height: 1412,
    display: 'narrow',
    capturedAt: '2026-10-16',
    source: 'data/seo/signature-screenshots.js#completionCertificate',
    alt: 'עמוד "תעודת השלמת חתימה אלקטרונית" מתוך ה-PDF של מסמך חתום לדוגמה, "הסכם שירות שנתי ללקוח עסקי": מזהה תגובה, מועד החתימה ומועד הקבלה, כתובת IP, דפדפן ומכשיר, הסכמה לחתימה אלקטרונית, טביעת אצבע (SHA256) של נתוני התגובה שנחתמו, סבב החתימות והאישורים עם מאשרת אחת וחותמת אחת, השורה "שרשרת האישורים אומתה", יומן ביקורת החתימה עם 5 פעולות מתועדות, הערה שהתעודה אינה חתימה מאושרת וקישור לבדיקה.',
    caption: `התעודה בסוף ה-PDF החתום: המזהה שמדביקים בבדיקה, והקישור לבדיקה בתחתית. כתובת ה-IP, הדפדפן והקישור שבצילום שייכים למחשב המקומי. ${LOCAL_NOTE}`,
  }),
  recordCheck: shot('signature-record-check-pdf-match-he', {
    width: 880,
    height: 1146,
    display: 'narrow',
    capturedAt: '2026-11-14',
    source: 'data/seo/signature-screenshots.js#recordCheck',
    alt: 'תוצאת "בדיקת רשומת חתימה ב-Formy" לאישור קבלת ציוד לדוגמה, אחרי שבחרו את קובץ ה-PDF שלו להשוואה: הכותרת "גיבובי התוכן ויומן הפעולות תואמים", ובטבלה גיבוב התוכן השמור, אימות רשומת הראיות, שלמות קובץ ה-PDF השמור והתאמת הקובץ שנבחר לארכיון מסומנים "אומת", יומן ביקורת החתימה "אומת · 5 פעולות", רשומת אימות כתובת מייל "לא קיים", הסכמה לחתימה "תועדה" ומצב החותם שדווח "לא נרשם חותם; לא בוצע אימות עצמאי", ומתחת הערה שהבדיקות אינן קובעות זהות או תוקף משפטי.',
    caption: `תוצאה של בדיקה שעברה, עם קובץ PDF שנבחר להשוואה: הכותרת, ומתחתיה כל בדיקה עם המצב שלה. "לא קיים" אומר שלא נשמר תיעוד כזה, לא שמשהו נכשל. המסמך שנבדק כאן שונה מזה שבתעודה שלמעלה. ${NOTE}`,
  }),
  originalPdfEditor: shot('original-pdf-editor-he', {
    width: 960,
    height: 1505,
    display: 'narrow',
    capturedAt: '2026-10-16',
    source: 'data/seo/signature-screenshots.js#pdfEditor',
    alt: 'החלון "PDF מקורי ומיקומי שדות" בעורך של Formy: הודעה שהחתימות כאן הן חתימות אלקטרוניות רגילות, תיבה מסומנת שמאשרת שקובץ ה-PDF יהיה גלוי למי שמורשה לפתוח את הטופס, הקובץ service-agreement-demo.pdf עם ההסבר "PDF בלבד · עד 10 MiB ועד 30 עמודים", העמוד הראשון של הסכם מתן שירותים לדוגמה עם השדות "שם הלקוח או הלקוחה" ו"אימייל" ממוקמים ליד שורות הפרטים, ולצדו רשימה של ארבעה מיקומי שדות בעמודים 1 ו-2 וההודעה "מיקומי השדות נשמרו."',
    caption: `שדות הטופס ממוקמים על העמודים של ה-PDF המקורי, ונשמרים עם "שמירת מיקומי השדות". ${NOTE}`,
  }),
  smsFixed: shot('sms-settings-fixed-he-900', {
    width: 900,
    height: 1120,
    display: 'narrow',
    capturedAt: '2026-10-17',
    source: 'pages/features/sms-notifications.vue#fixed',
    alt: 'חלון ההגדרות של התראת SMS במצב "מספרים קבועים של בעל הטופס או הצוות": השדה "מספרי טלפון ניידים" לעד 10 מספרים, מונה הקרדיטים, תיבת האישור שהנמענים הסכימו, ותוכן ה-SMS עם כפתור "הוספת שדה"',
    caption: `התראת SMS למספרים קבועים: המספרים, האישור שהנמענים הסכימו, ותוכן ההודעה. המספר בשדה הוא הדוגמה שמופיעה במוצר. ${NOTE}`,
  }),
  smsRespondent: shot('sms-settings-respondent-he-900', {
    width: 900,
    height: 1120,
    display: 'narrow',
    capturedAt: '2026-10-16',
    source: 'pages/features/sms-notifications.vue#hero',
    alt: 'חלון ההגדרות של התראת SMS ב-Formy: הנמענים הם "משיב הטופס, לפי שדה טלפון", שדה הטלפון הוא "טלפון", תיבת ההסכמה מכילה את הנוסח המאושר, ותוכן ה-SMS הוא "פורמי: התקבלה תגובה חדשה לטופס." עם כפתור "הוספת שדה"',
    caption: `התראת SMS למי שמילא את הטופס: שדה הטלפון ותיבת ההסכמה נבחרים מתוך שדות הטופס. ${NOTE}`,
  }),
  smsNotSent: shot('sms-events-not-sent-he-900', {
    width: 900,
    height: 325,
    display: 'wide',
    capturedAt: '2026-10-17',
    source: 'pages/features/sms-notifications.vue#notSent',
    alt: 'רשימת "אירועים קודמים" של התראת SMS: אירוע "לא נשלח" עם הסיבה "אין הסכמה תקפה ל-SMS עבור הנמען או התגובה הזו. לא נשלחה הודעה."',
    caption: `תגובת בדיקה שנשלחה בלי לסמן את תיבת ההסכמה: ב"אירועים קודמים" רשום "לא נשלח" והסיבה. ${NOTE}`,
  }),
  driveSettings: shot('google-drive-folder-settings-he', {
    width: 1200,
    height: 1329,
    display: 'narrow',
    capturedAt: '2026-10-17',
    source: 'data/seo/google-drive-integration.js#settings',
    alt: 'חלון ההגדרות של חיבור Google Drive בטופס ב-Formy. תחת ״חשבון Google המחובר״ מופיע office@example.com עם סימן אישור. ב״תיקיית השורש״ כתוב מסמכי לקוחות, ומתחת ההסבר: Formy לא מבקשת גישה לשאר הקבצים שלכם, ולכן אי אפשר לבחור תיקייה קיימת. ב״תיקיות משנה לפי שדות הטופס״ שני שדות מהטופס, שם הלקוח ושנת המס, עם קו נטוי ביניהם, ומתחת השורה ״לדוגמה:״ מסמכי לקוחות, [שם הלקוח], 2025. בתחתית ״הגדרת לוגיקה״ והכפתור ״שמירה״.',
    caption: `חיבור Drive עם תיקייה לכל לקוח ובתוכה תיקייה לכל שנת מס. השורה "לדוגמה:" מראה איך ייראו התיקיות. ${LOCAL_NOTE}`,
  }),
  aiConnectGuide: shot('ai-assistants-connect-guide-he', {
    width: 1200,
    height: 1565,
    display: 'narrow',
    capturedAt: '2026-10-17',
    source: 'data/seo/ai-assistants.js#guide',
    alt: 'הדף ״חיבורי ה-AI שלכם״ בהגדרות של Formy, לפני החיבור הראשון: חמישה עוזרים לבחירה, Claude, ChatGPT, Cursor, VS Code ו-Claude Code, ו-Claude מסומן. מתחת, שישה שלבים לחיבור Formy ל-Claude, עם הכתובת https://formy.co.il/mcp וכפתור העתקה, וההודעה ״מחכים לחיבור. הדף יתעדכן לבד ברגע שתאשרו גישה.״',
    caption: `דף החיבורים ב-Formy: בוחרים עוזר ומקבלים את השלבים שלו ואת הכתובת להעתקה. הדף מתעדכן כשהחיבור מאושר. ${NOTE}`,
  }),
  aiConsentChoice: shot('ai-assistants-consent-choice-he', {
    width: 900,
    height: 1470,
    display: 'narrow',
    capturedAt: '2026-10-17',
    source: 'data/seo/ai-assistants.js#consent',
    alt: 'המסך ״חיבור יישום ל-Formy״ אחרי ״בדיקת בקשת החיבור״: היישום ״עוזר AI לדוגמה״ מבקש גישה לחשבון Formy של ״נועה כהן״. תחת ״מה עוזר AI לדוגמה יוכל לראות״ מסומנת האפשרות ״את הטפסים בלבד״, שמות הטפסים, השאלות והשדות בלי התגובות, ולצדה ״את הטפסים ואת התגובות״. תחת ״באילו טפסים״, בסביבת העבודה ״סטודיו לסדנאות״, נבחר ״רק הטפסים שאסמן״ ומסומן רק הטופס ״משוב על הסדנה״ מתוך שניים. מתחת כתוב ״עוזר AI לדוגמה יוכל לקרוא את השאלות והשדות של הטפסים שסימנתם, בלי התגובות.״ ו״הוא לא יוכל לשנות, לפרסם, למחוק או לשלוח דבר.״, ואחריהם ״הגדרות מתקדמות״ סגור, הכפתורים ״אישור החיבור״ ו״דחיית החיבור״, ו״פרטים טכניים על הבקשה״ סגור.',
    caption: `הבחירה בחלון האישור: את הטפסים בלבד, טופס אחד מסומן, והמשפט שמסכם מה העוזר יוכל לקרוא. "עוזר AI לדוגמה" הוא יישום הדגמה; כשמחברים את Claude או את ChatGPT מופיע כאן השם שלהם. ${NOTE}`,
  }),
  aiConsentScope: shot('ai-assistants-consent-scope-he', {
    width: 900,
    height: 1461,
    display: 'narrow',
    capturedAt: '2026-10-17',
    source: 'data/seo/ai-assistants.js#scope',
    alt: 'ההגדרות המתקדמות במסך האישור של Formy, הגישה לסביבת העבודה ״סטודיו לסדנאות״: בקבוצה ״קריאה וחשיפת מידע״ מסומנות רק ״קריאת הגשות של משיבים״ ו״קריאת מידע רגיש בגבולות שנבחרו״, עם אזהרה שההרשאות האלה עשויות לחשוף נתוני משיבים. בגבולות הטפסים נבחר ״רק הטפסים שאבחר״ והטופס ״משוב על הסדנה״, ובשדות ״רק השדות שאבחר״ עם ״שביעות רצון״ ו״מה היה הכי מועיל?״ בלבד.',
    caption: `ההגדרות המתקדמות: שתי ההרשאות שנדרשות לקריאת תשובות, טופס אחד ושני שדות שלו בלבד. ${NOTE}`,
  }),
  aiConnection: shot('ai-assistants-connection-he', {
    width: 1200,
    height: 792,
    display: 'wide',
    capturedAt: '2026-10-17',
    source: 'data/seo/ai-assistants.js#connection',
    alt: 'חיבור פעיל בדף ״חיבורי ה-AI שלכם״: היישום ״עוזר AI לדוגמה״ במצב ״מחובר״, עם מועד מתן ההסכמה, ״שימוש אחרון: טרם נעשה שימוש״, תוקף ההסכמה וגרסת ההסכמה, הקישור ״הצגת הגישה המדויקת״ והכפתורים ״צמצום הגישה״ ו״ניתוק״.',
    caption: `חיבור פעיל בדף החיבורים: מתי אושר, מתי נעשה בו שימוש ועד מתי הוא בתוקף, עם צמצום וניתוק. ${NOTE}`,
  }),
})

/** The shot a key names, or null. */
export const helpScreenshot = (key) => HELP_SCREENSHOTS[key] ?? null
