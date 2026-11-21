// Q&A shown on the curated Hebrew /integrations/* article bodies.
//
// WHY THIS FILE EXISTS
// Each integration article renders its FAQ as hand-written <dl>/<dt>/<dd> markup
// inside its own body component (components/pages/integrations/*IntegrationBody.vue),
// so there was no array for pages/integrations/[slug].vue to build FAQPage JSON-LD
// from. The result: every curated integration page showed a visible FAQ that no
// search engine or answer engine could read.
//
// Every integration article is a Hebrew body bundled with the app, so every one
// of them is listed here.
//
// Google requires that every answer in FAQPage JSON-LD is visible on the page.
// The strings below are a verbatim, tag-stripped copy of the rendered markup, and
// test/unit/integration-faq-schema-contract.test.ts fails the build if any question
// or answer here stops matching the component it claims to describe. Edit the
// component and this file together, never one alone.
export const INTEGRATION_FAQ_SOURCE_COMPONENTS = {
 'how-to-add-a-payment-field-and-start-accepting-payments-with-stripe': 'StripePaymentIntegrationBody.vue',
 'how-to-enable-discord-notifications-for-your-form': 'DiscordIntegrationBody.vue',
 'how-to-integrate-google-sheets-with-your-form': 'GoogleSheetsIntegrationBody.vue',
 'how-to-enable-slack-notifications-on-your-form': 'SlackIntegrationBody.vue',
 'how-to-receive-form-submissions-in-telegram': 'TelegramIntegrationBody.vue',
 'how-to-trigger-a-webhook-on-a-new-form-submission': 'WebhookIntegrationBody.vue',
 'how-to-connect-your-form-with-zapier': 'ZapierIntegrationBody.vue',
 'how-to-connect-your-form-with-make': 'MakeIntegrationBody.vue',
 'how-to-send-an-email-submission-confirmation-to-form-respondents': 'EmailConfirmationIntegrationBody.vue',
 'how-to-connect-your-form-with-monday': 'MondayIntegrationBody.vue',
}

export const integrationFaqs = {
 'how-to-add-a-payment-field-and-start-accepting-payments-with-stripe': [
  {
   question: 'האם אפשר לקבל תשלומים בכמה מטבעות?',
   answer: 'כרגע אין גבייה בתוך הטופס, ולכן אין בו גם בחירת מטבע. את הלקוח שולחים לעמוד התשלום של העסק, בקישור בהודעת התודה בכל המסלולים או בהפניה אוטומטית מ-Lite, והמטבע נקבע שם.',
  },
  {
   question: 'איך אדע שהתשלומים מאובטחים?',
   answer: 'כרגע אין גבייה בתוך הטופס: את התשלום מבצעים בעמוד התשלום של העסק. אין לבקש פרטי כרטיס בשדות הטופס, ו-Formy דוחה תשובה בשדה טקסט שיש בה מספר כרטיס אשראי. אם תופעל גבייה בתוך הטופס, הכרטיס יוזן ב-Stripe Elements, וגם אז העסק לא פטור מחובות PCI.',
  },
  {
   question: 'האם אפשר להציע תשלומים מבוססי מנוי?',
   answer: 'לא בחיבור המתואר כאן. גבייה בתוך הטופס אינה זמינה כרגע, וגם אם תופעל, שדה התשלום מיועד לתשלום חד-פעמי ולא למנוי Stripe. מנוי Formy הוא חיוב נפרד עבור השימוש במערכת.',
  },
  {
   question: 'האם אישור Stripe הוא מסמך מס ישראלי?',
   answer: 'לא בהכרח, ו-Formy עצמה לא מפיקה קבלות. מ-Basic יש ב-Formy חיבור לחשבונית ירוקה (Morning) שמפיק חשבונית מס, אחרי שמחברים חשבון Morning. אישור הגשה ומסמך מס הם נפרדים ודורשים הגדרה ובדיקה משלהם.',
  },
 ],
 'how-to-enable-discord-notifications-for-your-form': [
  {
   question: 'האם אפשר לכלול את תשובות הטופס בהודעת Discord?',
   answer: 'כן, בחבילות Basic ומעלה. אפשר להשתמש בשדות דינמיים כדי להציג בתוך ההודעה את התשובות שנשלחו בטופס.',
  },
  {
   question: 'האם התראות Discord זמינות בחבילה החינמית?',
   answer: 'לא. התראות Discord זמינות בחבילות Basic ומעלה.',
  },
  {
   question: 'האם אפשר לקבוע מתי ההתראות יישלחו?',
   answer: 'בהחלט, בחבילות Basic ומעלה. אפשר להגדיר לוגיקה מותנית כך שהודעות Discord יישלחו רק כאשר מתקיימים תנאים מסוימים.',
  },
 ],
 'how-to-integrate-google-sheets-with-your-form': [
  {
   question: 'האם אפשר לחבר כמה טפסים לאותו גיליון Google Sheets?',
   answer: 'כן. כשמחברים טופס נוסף ל-Google Sheets אפשר לבחור גיליון ש-Formy כבר יצרה או גיליון קיים שבחרתם במפורש בבורר Google תחת הרשאת drive.file. מומלצת לשונית נפרדת לכל טופס. בשיתוף לשונית, שדה יכול לאמץ עמודה בעלת אותו שם; שינוי שם השדה בהמשך עשוי לשנות את הכותרת המשותפת גם עבור הטופס האחר. אין הבטחה שכל שינוי רק מוסיף עמודה.',
  },
  {
   question: 'מה קורה אם מעדכנים את הגיליון ב-Google Sheets?',
   answer: 'שינויים שתבצעו בגיליון לא ישנו את התגובות שכבר נשמרו ב-Formy. עם זאת, מחיקה או שינוי של מבנה הגיליון עלולים להשפיע על המשך שליחת הנתונים מהטופס.',
  },
  {
   question: 'האם אפשר לבחור גיליון ספציפי לתגובות מהטופס?',
   answer: 'כן. במהלך ההגדרה בוחרים בין גיליון חדש ש-Formy תיצור עבור הטופס לבין גיליון קיים — ואז גם את הלשונית בתוכו. הרשימה כוללת גיליונות ש-Formy יצרה וגיליונות שבחרתם במפורש בבורר הקבצים של Google. Formy לא מבקשת גישה לשאר הקבצים ב-Google Drive שלכם, ולכן קובץ שלא נוצר על ידי Formy ולא נבחר בבורר אינו מוצע.',
  },
 ],
 'how-to-enable-slack-notifications-on-your-form': [
  {
   question: 'האם אפשר להתאים אישית את תוכן הודעת ה-Slack?',
   answer: 'בהחלט, במסלולי Basic ומעלה. אפשר לכתוב הודעה משלכם ולשבץ בתוכה תשובות מהטופס באמצעות @mentions או משתנים חכמים שמשקפים את שדות הטופס.',
  },
  {
   question: 'האם התראות Slack זמינות בכל המסלולים?',
   answer: 'התראות Slack זמינות במסלולי Basic ומעלה.',
  },
  {
   question: 'האם אפשר לקבוע מתי בדיוק תישלח הודעת Slack?',
   answer: 'כן, במסלולי Basic ומעלה. אפשר להגדיר לוגיקה מותנית כך שההודעות יישלחו רק כשמופיעות תשובות או ערכים ספציפיים בטופס.',
  },
 ],
 'how-to-receive-form-submissions-in-telegram': [
  {
   question: 'האם אפשר להתאים אישית את הודעת ההתראה ב-Telegram?',
   answer: 'כן, ממסלול Basic ומעלה. אפשר להגדיר הודעה מותאמת אישית ולשלב בה פרטי תגובה, תשובות מהטופס או נתונים דינמיים אחרים.',
  },
  {
   question: 'איך מנהלים כמה חשבונות Telegram לטפסים שונים?',
   answer: 'ממסלול Basic ומעלה אפשר לחבר חשבונות Telegram שונים ולבחור לכל טופס את החשבון המתאים לו. פשוט חוזרים על שלבי החיבור עבור כל חשבון או טופס שצריך התראות נפרדות.',
  },
 ],
 'how-to-trigger-a-webhook-on-a-new-form-submission': [
  {
   question: 'איזה מידע נשלח דרך Webhook?',
   answer: 'Formy שולחת מטען נתונים בפורמט JSON עם פרטי התגובה, כולל שדות הטופס והערכים שהמשיב מילא.',
  },
  {
   question: 'אפשר להגביל מתי ה-Webhook יופעל?',
   answer: 'כן. אפשר להוסיף תנאים כך שה-Webhook יישלח רק לפי ערכים מסוימים בשדות הטופס או לפי תרחיש עסקי שהגדרתם.',
  },
  {
   question: 'אפשר להשתמש ב-Webhooks במסלול החינמי?',
   answer: 'כן. אינטגרציית Webhook זמינה בכל המסלולים, כולל Free.',
  },
 ],
 'how-to-connect-your-form-with-zapier': [
  {
   question: 'האם אפשר לשלוח תגובות מ-Formy ל-Google Sheets דרך Zapier?',
   answer: 'כן: מוסיפים ל-Zap, אחרי Catch Hook, פעולה של Google Sheets וממפים כל עמודה לערך מתוך data. נדרשות הרשאות לגיליון ובדיקה שהערכים נשמרו בשורה הנכונה; קבלת נתונים ב-Zapier אינה הוכחה שנוספה שורה תקינה. ל-Formy יש גם חיבור ישיר ל-Google Sheets, בלי Zapier.',
  },
  {
   question: 'איך מחברים את Formy לחשבון Zapier?',
   answer: 'אין חשבון Formy שמחברים ל-Zapier, כי ל-Formy אין אפליקציה בקטלוג של Zapier. ה-Zap מקבל את התגובות בכתובת Catch Hook של Webhooks by Zapier, ואותה מדביקים באינטגרציית Webhook של הטופס ב-Formy. אינטגרציית Webhook זמינה בכל המסלולים של Formy, כולל Free, ואת הזמינות של Webhooks by Zapier במסלול שלכם בודקים בחשבון Zapier.',
  },
  {
   question: 'האם אפשר להפעיל כמה פעולות מאותה תגובה לטופס?',
   answer: 'אם אפשר להוסיף ל-Zap כמה פעולות אחרי הטריגר, ועד כמה, בודקים במסלול Zapier שלכם. כשיש ב-Zap כמה פעולות, בדקו כל פעולה והרשאותיה בנפרד: אישור HTTP 200 מ-Zapier אינו הוכחה שכל הפעולות הושלמו, וחלקן עשויות להצליח ואחרות להיכשל. בדקו תוצאה חלקית לפני חזרה על התהליך.',
  },
 ],
 'how-to-connect-your-form-with-make': [
  {
   question: 'האם חיבור ל-Make זמין במסלול החינמי של Formy?',
   answer: 'כן. כרטיס Make זמין כבר במסלול Free של Formy, והשליחה מהטופס אינה מוגבלת למסלול בתשלום. את העלות בצד של Make בודקים במסלול שלכם שם.',
  },
  {
   question: 'האם צריך להתקין אפליקציית Formy ב-Make?',
   answer: 'לא. החיבור הרגיל נעשה עם מודול Custom webhook, בלי התקנה ובלי טוקן של Formy. אפליקציה ייעודית נחוצה רק אם רוצים ש-Make תנהל את החיבור בעצמה, והיא אינה מופיעה כרגע בספריית האפליקציות הציבורית.',
  },
  {
   question: 'האם אפשר לחבר את Formy ל-Claude או למודל שפה אחר?',
   answer: 'כן, בשתי דרכים. כדי שכל תגובה חדשה תעבור אוטומטית למודל שפה, בונים תרחיש ב-Make שמקבל את התגובה מהטופס ומעביר אותה למודל השפה שבחרתם, לסיכום, סיווג או ניסוח תשובה; את המודולים הזמינים לכך בודקים ב-Make. כדי לשאול את Claude או את ChatGPT על הטפסים והתגובות כשצריך, מחברים אותם ישירות לשרת ה-MCP של Formy, בלי Make.‏ Formy לא שולחת תגובות למודל שפה מעצמה: ב-Make התרחיש שלכם שולח אותן, ובחיבור הישיר העוזר קורא רק את מה שאישרתם. הבחירה, ההרשאות והעלות של המודל הן בחשבון שלכם.',
  },
  {
   question: 'מה קורה אם התרחיש ב-Make כבוי או נכשל?',
   answer: 'התגובה נשמרת ב-Formy בכל מקרה, כך שאין אובדן של הפנייה עצמה. שליחה מוצלחת מ-Formy אינה מעידה שהתהליך ב-Make הסתיים. מה Make עושה עם תגובה שמגיעה כשהתרחיש כבוי, בודקים ב-Make עצמה; כשהתרחיש נכשל, בדקו את היסטוריית ההרצות שם ואת הרשומה במערכת היעד.',
  },
 ],
 'how-to-send-an-email-submission-confirmation-to-form-respondents': [
  {
   question: 'האם אפשר לשלוח אישור למשיבים במסלול Free?',
   answer: 'לא. במסלול Free התראות האימייל נשלחות רק לכתובת האימייל שלכם. שליחה לכתובת שהמשיב הזין בטופס זמינה במסלול Lite ומעלה.',
  },
  {
   question: 'מה המשיב יקבל במייל?',
   answer: 'את הנושא והתוכן שהגדרתם (השליחה למשיב זמינה במסלול Lite ומעלה). כשמפעילים את השליחה מהגדרות שדה האימייל, המייל כולל כברירת מחדל גם את פרטי התגובה ועותק PDF שלה. בהתראת אימייל מלשונית האינטגרציות, פרטי התגובה נכללים כשהאפשרות "כלול נתוני טופס" פעילה.',
  },
  {
   question: 'אפשר לשלוח את האישור רק בחלק מהמקרים?',
   answer: 'כן. בהגדרת הלוגיקה של התראת האימייל אפשר לקבוע שהמייל יישלח רק כשהתשובות עומדות בתנאים שבחרתם. שליחת המייל למשיב זמינה במסלול Lite ומעלה.',
  },
  {
   question: 'מאיזו כתובת נשלח המייל?',
   answer: 'מכתובת המערכת של Formy, עם שם השולח שהגדרתם. תשובה של המשיב תגיע לכתובת שהגדרתם ב"מענה אל", ואם לא הגדרתם כתובת, לכתובת האימייל שלכם. כדי לשלוח מהדומיין שלכם צריך SMTP מותאם, שזמין במסלול Pro.',
  },
 ],
 'how-to-connect-your-form-with-monday': [
  {
   question: 'האם ל-Formy יש אינטגרציה עם monday.com?',
   answer: 'כן, דרך Make. כל תגובה לטופס ב-Formy יוצרת פריט בלוח monday.com שבחרתם, ואפשר להוסיף לפריט קישור ל-PDF החתום. אין ל-Formy אפליקציה בחנות האפליקציות של monday.com, והחיבור לא דורש להתקין דבר.',
  },
  {
   question: 'איך מעבירים טפסים ל-monday.com (מאנדיי) בלי להעתיק ידנית?',
   answer: 'מחברים את הטופס ב-Formy לתרחיש ב-Make שיוצר פריט ב-monday.com בכל תגובה. בעמוד הזה יש קובץ תרחיש מוכן לייבוא, כך שנשאר להדביק כתובת אחת ב-Formy, לחבר את monday.com ולבחור אילו עמודות למלא.',
  },
  {
   question: 'אפשר לקבל ב-monday.com את הטופס החתום?',
   answer: 'כן. כשמפעילים בטופס את צירוף ה-PDF לאוטומציות, כל תגובה מגיעה עם קישור ל-PDF, ואפשר לשים אותו בעמודת קישור. הקישור תקף 7 ימים, ולכן מי שרוצה את המסמך עצמו בפריט מעתיק אותו לעמודת Files.',
  },
  {
   question: 'צריך להתקין אפליקציה ב-monday.com או ב-Make?',
   answer: 'לא. התרחיש המוכן בנוי מהמודולים Custom webhook ו-monday.com, ובצד של Formy משתמשים בכרטיס Make שבלשונית האינטגרציות. ל-monday.com מתחברים מתוך Make עם טוקן API אישי.',
  },
  {
   question: 'כמה עולה החיבור?',
   answer: 'כרטיס Make זמין גם במסלול Free של Formy, ותגובות רגילות לטופס אינן מוגבלות בכל המסלולים. את העלות בצד של Make ושל monday.com בודקים במסלול שלכם בכל אחת מהן. מסמכים שנשלחים לחתימה נספרים לפי המסלול שלכם ב-Formy.',
  },
  {
   question: 'WorkForms של monday.com או Formy: מה מתאים לי?',
   answer: 'אם מספיק לכם טופס פנייה פשוט, בדקו בחשבון monday.com שלכם מה WorkForms מציע, לפני שמוסיפים כלי נוסף. Formy מתאימה כשצריך חתימה בתוך הטופס, PDF חתום עם תיעוד, סבב חתימות של כמה אנשים או תבניות מוכנות בעברית, והיא מעבירה את התוצאה ל-monday.com דרך Make.',
  },
  {
   question: 'מה קורה אם Make או monday.com לא זמינים?',
   answer: 'התגובה נשמרת ב-Formy בכל מקרה. אם השליחה ל-Make נכשלת, Formy מסמנת שגיאה בהיסטוריית החיבור ושולחת אימייל לבעלי הטופס, אבל לא שולחת שוב לבד. אם Make קיבלה את התגובה אבל פריט לא נוצר, בדקו בהיסטוריית ההרצות ב-Make אם המודול של monday.com נכשל.',
  },
  {
   question: 'האם החתימה ב-Formy היא חתימה אלקטרונית מאושרת?',
   answer: 'לא. Formy מספקת חתימה אלקטרונית עם תיעוד של תהליך החתימה, ואינה גורם מאשר. מסמך שמחייב חתימה אלקטרונית מאושרת צריך גורם מאשר רשום.',
  },
 ],
}

export const getIntegrationFaqs = (slug) => {
  if (!slug) return []
  const items = integrationFaqs[String(slug).toLowerCase()]
  return Array.isArray(items) ? items : []
}

export default integrationFaqs
