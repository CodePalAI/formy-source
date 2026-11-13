// Share cards of the blog pages (scripts/seo/page-images/families/cards.mjs),
// and the figures inside a post's text, under `figures`
// (families/blog-figures.mjs). Each entry names the page's real subject;
// docs/seo/images/README.md, "Cards of the other pages" and "Figures inside
// blog posts", has the rules.
export default {
  '/blog': {
    kicker: 'הבלוג של Formy',
    headline: 'מדריכים לטפסים ולחתימה דיגיטלית',
    sub: 'סקרים, טפסי ממשלה כמו טופס 101, הצהרות בריאות והרשמה לאירועים',
  },
  '/blog/anonymous-survey-guide': {
    kicker: 'סקרים',
    headline: 'סקר אנונימי שאנשים עונים עליו בכנות',
    sub: 'אילו שדות מזהים להשמיט ואיך לנסח את ההבטחה לאנונימיות',
  },
  '/blog/appointment-booking-form-guide': {
    kicker: 'זימון תורים',
    headline: 'טופס קביעת תור דיגיטלי',
    visual: { phone: '/templates/appointment-request-form-template' },
  },
  '/blog/approved-vs-regular-digital-signature': {
    kicker: 'חוק חתימה אלקטרונית',
    headline: 'סוגי החתימה בחוק ומתי צריך כל אחת',
    sub: 'ההגדרות בסעיף 1 לחוק, מה כל סוג מוכיח לפי סעיף 3, ומי הגורמים המאשרים',
  },
  '/blog/benefits-of-digital-forms': {
    kicker: 'טפסים דיגיטליים',
    headline: 'מה באמת משתנה כשעוזבים את הנייר',
    sub: 'פחות טעויות, אוטומציה, ארכוב, ומתי טופס נייר עדיין עדיף',
  },
  '/blog/bulk-update-pdf-word-forms': {
    kicker: 'טפסים להדפסה',
    headline: 'עדכון שם, טלפון או לוגו במאות טפסים',
    sub: 'מיפוי הספרייה, מלכודות העברית בקובצי PDF, גרסאות וחזרה אחורה',
  },
  '/blog/contact-form-guide': {
    kicker: 'טפסים לאתר',
    headline: 'טופס יצירת קשר לאתר שמביא פניות',
    visual: { phone: '/templates/customer-support-and-inquiry-form-template' },
  },
  '/blog/customer-satisfaction-survey-guide': {
    kicker: 'סקרים',
    headline: 'איך מודדים שביעות רצון לקוחות',
    visual: { phone: '/templates/customer-feedback-and-survey-form-template' },
  },
  '/blog/digital-form-systems-comparison': {
    kicker: 'השוואת מערכות',
    headline: 'איך בוחרים מערכת טפסים דיגיטליים',
    sub: 'עשרה קריטריונים, טבלת ניקוד ומה שחשוב במיוחד בישראל',
  },
  '/blog/digital-signature-benefits': {
    kicker: 'חתימה דיגיטלית',
    headline: 'מה משתנה כשמפסיקים להחתים על נייר',
    sub: 'חיסכון בזמן ובעלויות, פחות מסמכים אבודים, והשוואה מול נייר',
  },
  '/blog/digital-signature-business-use-cases': {
    kicker: 'חתימה דיגיטלית בעסק',
    headline: 'אילו מסמכים להעביר בכל מחלקה וענף',
    visual: {
      shot: '/img/product/signing-round-settings-he.jpg',
      alt: 'הגדרות סבב החתימות: אישור מנהלת התפעול, חתימת נציגת העסק ועותק להנהלת החשבונות',
      crop: [180, 30, 1000, 601],
    },
  },
  '/blog/digital-signature-complete-guide': {
    kicker: 'חתימה דיגיטלית',
    headline: 'איך חותמים על מסמך ומה קובע החוק',
    visual: {
      shot: '/img/product/signature-record-check-he.jpg',
      alt: 'תוצאת הבדיקה של רשומת חתימה להסכם שירות: גיבובי התוכן ויומן הפעולות תואמים',
    },
  },
  '/blog/digital-signature-for-lawyers': {
    kicker: 'חתימה דיגיטלית',
    headline: 'עורכי דין: בדיקת התאמה לפני החתמת לקוחות',
    visual: {
      shot: '/img/product/signature-certificate-setting-he.jpg',
      alt: 'הגדרות השליחה והתגובות, עם המתג הפעיל לצירוף תעודת השלמת חתימה אלקטרונית',
      crop: [420, 12, 510, 300],
    },
  },
  '/blog/digital-signature-hidden-costs': {
    kicker: 'חתימה דיגיטלית',
    headline: 'העלויות הנסתרות במערכות חתימה',
    sub: 'תבניות, אנשי קשר, משתמשים, תוספות, מע״מ ותנאי החיוב',
  },
  '/blog/digital-signature-information-security': {
    kicker: 'אבטחת מידע',
    headline: 'מה צריך להגן עליו בתהליך חתימה',
    sub: 'הצפנה, שלמות המסמך, שובל ביקורת, פישינג, ומה לשאול שירות חתימה',
  },
  '/blog/digital-signature-pricing-israel': {
    kicker: 'תמחור',
    headline: 'כמה עולה חתימה דיגיטלית בישראל',
    sub: 'ארבעה תרחישי שימוש, עם יחידת הספירה ותקופת החיוב של כל מחיר',
  },
  '/blog/digital-signature-software-comparison': {
    kicker: 'חתימה דיגיטלית',
    headline: 'תוכנה לחתימה: מותקנת, תעודה או טופס?',
    visual: {
      shot: '/img/product/signature-form-signed-he.jpg',
      alt: 'שדה חתימת הלקוח לאישור ביצוע העבודה, עם חתימה שצוירה בו וכפתור אישור וסיום',
      crop: [170, 442, 860, 458],
    },
  },
  '/blog/digital-signature-software-israel': {
    kicker: 'חתימה דיגיטלית',
    headline: 'השוואת מערכות חתימה בישראל',
    sub: 'שבעה קריטריונים שנקבעו מראש, ומתי ספק אחר מתאים לכם יותר',
  },
  '/blog/digital-stamp-guide': {
    kicker: 'חתימה דיגיטלית',
    headline: 'חותמת דיגיטלית לעסק, ובמה היא שונה מחתימה',
    sub: 'יוצרים תמונת חותמת PNG בדפדפן, ומוסיפים אותה למסמך Word או PDF',
  },
  '/blog/employee-satisfaction-survey-guide': {
    kicker: 'סקרים',
    headline: 'סקר שביעות רצון עובדים: eNPS ומעורבות',
    sub: 'איך מחשבים eNPS, שאלות לדוגמה ואיך שומרים על אנונימיות',
  },
  '/blog/event-registration-form-guide': {
    kicker: 'טפסי הרשמה',
    headline: 'טופס הרשמה לאירוע ואישור הגעה',
    visual: { phone: '/templates/business-event-registration-form-template' },
  },
  '/blog/form-100-explained': {
    kicker: 'טפסים ממשלתיים',
    headline: 'טופס 100: דיווח השכר החודשי לביטוח הלאומי',
    sub: 'מה הוא כולל, הקשר לדמי לידה, ובמה הוא שונה מטופסי 1514 ו-106',
  },
  '/blog/form-101-explained': {
    kicker: 'טפסים ממשלתיים',
    headline: 'טופס 101: כרטיס העובד ובקשת ההקלות במס',
    sub: 'מי ממלא אותו ומתי, ומה שווה נקודת זיכוי ב-2026: 242 ₪ לחודש',
  },
  '/blog/form-106-explained': {
    kicker: 'טפסים ממשלתיים',
    headline: 'טופס 106: מה כתוב בו ואיך מוציאים אותו',
    sub: 'האישור השנתי על משכורת וניכוי מס, שהמעסיק מוסר עד 31 במרץ',
  },
  '/blog/form-116-explained': {
    kicker: 'טפסים ממשלתיים',
    headline: 'טופס 116: איך עושים תיאום מס',
    visual: { phone: '/templates/form-116' },
    figures: [
      {
        id: 'form-116-phone',
        section: 'הקשר לטופס 101 ואיך Formy עוזר',
        phone: '/templates/form-116',
        alt: 'התבנית "איסוף מקורות הכנסה לתיאום מס" בטלפון: הכותרת, הסבר קצר והשדות שם פרטי, שם משפחה, מספר זהות, אימייל, טלפון נייד, סיבת תיאום המס ופירוט מקורות ההכנסה',
        caption: 'התבנית של Formy לאיסוף מקורות הכנסה לתיאום מס, כפי שהיא נראית בטלפון. היא אינה טופס 116 הרשמי של רשות המסים, ובעמוד התבנית אפשר ליצור ממנה טופס משלכם.',
        link: { to: '/templates/form-116', label: 'לעמוד התבנית של טופס 116' },
        quotes: [
          'Formy אינה שירות ממשלתי ואינה עורכת תיאום מס',
          'בעמוד טופס 116 יש תבנית בעברית שבה לקוח או עובד ממלאים מהטלפון את מקורות ההכנסה וההקלות שהם מבקשים ומצרפים תלושים',
        ],
      },
    ],
  },
  '/blog/form-119-explained': {
    kicker: 'טפסים ממשלתיים',
    headline: 'טופס 119: נקודות זיכוי על לימודים',
    visual: { phone: '/templates/form-119' },
    figures: [
      {
        id: 'form-119-phone',
        section: 'טופס 119, טופס 101 ותבנית Formy',
        phone: '/templates/form-119',
        alt: 'התבנית "בקשת נקודות זיכוי על לימודים" בטלפון: הכותרת, הסבר קצר והשדות שם פרטי, שם משפחה, מספר זהות, אימייל, טלפון נייד, סוג התואר או ההסמכה, שם המוסד ותחום הלימודים',
        caption: 'התבנית של Formy לבקשת נקודות זיכוי על לימודים, כפי שהיא נראית בטלפון. היא אינה טופס 119 הרשמי של רשות המסים, ובעמוד התבנית אפשר ליצור ממנה טופס משלכם.',
        link: { to: '/templates/form-119', label: 'לעמוד התבנית של טופס 119' },
        quotes: [
          'Formy אינה שירות ממשלתי ואינה מגישה בקשות לרשות המסים',
          'בעמוד טופס 119 יש תבנית בעברית שבה עובד ממלא מהטלפון את פרטי הלימודים ומצרף את אישור הזכאות',
        ],
      },
    ],
  },
  '/blog/form-1500-explained': {
    kicker: 'טפסים ממשלתיים',
    headline: 'טופס 1500: איך מגישים תביעה לדמי אבטלה',
    sub: 'בטופס המקוון, בטופס המשולב עם הרישום לשירות התעסוקה או בטופס ידני',
  },
  '/blog/form-1514-explained': {
    kicker: 'טפסים ממשלתיים',
    headline: 'טופס 1514: אישור המעסיק לדמי אבטלה',
    sub: 'המעסיק ממלא וחותם על תקופת ההעסקה והשכר, והעובד מצרף אותו לתביעה',
  },
  '/blog/form-161-explained': {
    kicker: 'טפסים ממשלתיים',
    headline: 'טופס 161: הודעה על פרישה וטיפול בפיצויים',
    sub: 'מה השתנה בטופס החדש מ-2024, ואיך בוחרים בין משיכה, רצף פיצויים ורצף קצבה',
  },
  '/blog/free-digital-signature': {
    kicker: 'חתימה דיגיטלית',
    headline: 'יוצרים חתימה, חותמים על PDF ואוספים חתימות',
    visual: {
      shot: '/img/tools/signature-maker-desktop-he.jpg',
      alt: 'מחולל החתימה: חתימה שצוירה על רקע שקוף, בחירת צבע ועובי וכפתורי הורדה כ-PNG',
      crop: [145, 222, 1040, 550],
    },
  },
  '/blog/freelancer-vs-employee-contract': {
    kicker: 'העסקת פרילנסרים',
    headline: 'הסכם עבודה עם חשבונית: עצמאי מול שכיר',
    visual: { phone: '/templates/freelance-service-agreement-form-template' },
  },
  '/blog/google-forms-rtl-guide': {
    kicker: 'Google Forms',
    headline: 'עברית ו-RTL: הבעיות ומה אפשר לעקוף',
    sub: 'שינוי שפת החשבון מיישר את הטופס רק במסך העריכה שלכם, לא אצל הנמענים',
  },
  '/blog/health-declaration-form': {
    kicker: 'טפסים דיגיטליים',
    headline: 'טופס הצהרת בריאות דיגיטלי',
    visual: {
      phones: [
        '/templates/gym-health-declaration-form-template',
        '/templates/health-declaration-form-template',
      ],
    },
  },
  '/blog/how-to-build-a-survey': {
    kicker: 'סקרים',
    headline: 'איך בונים סקר שאנשים באמת ממלאים',
    sub: 'מתחילים מהמטרה, בוחרים סוגי שאלות ושומרים על אורך שלא גורם לנטישה',
  },
  '/blog/how-to-create-a-form': {
    kicker: 'בניית טפסים',
    headline: 'איך יוצרים טופס דיגיטלי מאפס',
    visual: {
      shot: '/img/product/form-editor-he.jpg',
      alt: 'עורך הטפסים: רשימת השדות של טופס הצטרפות ללקוח חדש ותצוגה מקדימה שלו',
      crop: [780, 0, 774, 590],
    },
    figures: [
      {
        id: 'add-field-panel',
        section: 'בחירת השדות הנכונים',
        capture: 'create-add-field',
        crop: { x: 2, y: 50, width: 309, height: 616 },
        alt: 'חלונית הוספת שדה בעורך של Formy: תיבת חיפוש, ומתחת לכותרת "שדות קלט" סוגי השדות הזנת טקסט, טקסט עשיר, תאריך ושעה, כתובת אינטרנט, טלפון, אימייל, תיבת סימון, בחירה, כפתור בחירה, בחירה מרובה ומטריצה',
        caption: 'צילום מסך של חלונית הוספת השדות בעורך של Formy, מ-12.11.2026, בטופס הרשמה לדוגמה. סוג השדה שבוחרים כאן קובע איזה מידע יגיע אליכם.',
        quotes: ['סוג השדה קובע איזה מידע תקבלו ובאיזו איכות', 'שדות נפוצים ומתי להשתמש בהם'],
      },
      {
        id: 'conditional-logic',
        section: 'לוגיקה מותנית: טופס שמתאים את עצמו לממלא',
        capture: 'create-logic',
        crop: { x: 2, y: 209, width: 309, height: 514 },
        alt: 'הגדרת לוגיקה מתקדמת לשדה בעורך של Formy: כשהתשובה לשאלה "יש לכם רגישות למזון?" שווה ל"כן", מסומנת הפעולה "הצגת שדה"',
        caption: 'צילום מסך של הגדרת לוגיקה מותנית בעורך של Formy, מ-12.11.2026, בטופס הרשמה לדוגמה. השדה שבו מפרטים את הרגישות מוסתר, ויופיע רק למי שסימן "כן" בשאלה על רגישות למזון.',
        quotes: ['הטופס מציג רק את מה שרלוונטי לתשובות שכבר ניתנו'],
      },
    ],
  },
  '/blog/how-to-sign-a-pdf': {
    kicker: 'חתימה דיגיטלית',
    headline: 'איך חותמים על PDF במחשב ובטלפון',
    visual: {
      shot: '/img/product/original-pdf-respondent-phone-he.jpg',
      alt: 'המסמך המקורי בטלפון: הסכם מתן שירותים לדוגמה וקישור להורדת ה-PDF המקורי',
    },
  },
  '/blog/how-to-sign-in-word': {
    kicker: 'חתימה דיגיטלית',
    headline: 'ארבע דרכים לחתום על מסמך Word',
    sub: 'תמונה סרוקה, ציור, שורת חתימה וחתימה עם תעודה, ומתי עדיף טופס',
  },
  '/blog/lead-form-guide': {
    kicker: 'לידים',
    headline: 'טופס לידים: איך בונים טופס שממיר',
    visual: { phone: '/templates/sales-lead-capture-form-template' },
  },
  '/blog/make-vs-zapier-vs-n8n': {
    kicker: 'אוטומציות',
    headline: 'Make מול Zapier מול n8n: מה לחבר לטופס',
    sub: 'אותם נתוני שדות מ-Formy, והבדלים בבנייה, בתמחור ובתחזוקה',
    figures: [
      {
        id: 'webhook-flow',
        section: 'שלוש הפלטפורמות מקבלות את אותם נתוני שדות',
        diagram: 'webhook-flow',
        alt: 'תרשים זרימה: כשמתקבלת תגובה חדשה לטופס, Formy שולחת בקשת HTTP אחת עם נתוני השדות לכתובת Webhook שנוצרת ב-Make, ב-Zapier או ב-n8n, ומשם התשובה עוברת ליעד: CRM, גיליון, הודעה בצוות או מערכת חשבונות',
        caption: 'תרשים של הזרימה שהפרק הזה מתאר. שלוש הפלטפורמות מקבלות מ-Formy את אותם נתוני שדות, וההבדל ביניהן הוא במה שאפשר לעשות עם הנתונים אחרי שהם מגיעים.',
        quotes: [
          'ותפקידה להעביר את התשובה הלאה — ל-CRM, לגיליון, להודעה בצוות או למערכת חשבונות',
          'מ-Formy כולן מקבלות את אותם נתוני שדות, מסודרים לפי מזהה השדה, בבקשת HTTP לכתובת Webhook',
          'Formy שולחת בקשת HTTP אחת לכתובת שאתם מספקים, בכל פעם שמתקבלת תגובה חדשה לטופס',
          'הכתובת נוצרת אצל הפלטפורמה',
          'הבחירה בין הפלטפורמות אינה משנה אילו נתונים תקבלו. היא משנה רק מה תוכלו לעשות איתם אחר כך',
        ],
      },
    ],
  },
  '/blog/mobile-digital-signature': {
    kicker: 'חתימה דיגיטלית',
    headline: 'איך חותמים על מסמך מהטלפון',
    visual: {
      shot: '/img/product/signing-signer-phone-he.jpg',
      alt: 'עמוד חתימה בטלפון, עם חתימה שצוירה במסגרת והסבר על מה שנשמר בעת החתימה',
    },
  },
  '/blog/online-payment-form-guide': {
    kicker: 'תשלומים',
    headline: 'טופס תשלום: מה בודקים לפני גבייה',
    visual: {
      shot: '/img/product/feature-payment-forms-he.jpg',
      alt: 'הודעת תודה אחרי הרשמה, עם קישור לתשלום מקדמה לדוגמה של 100 ₪ בעמוד התשלום של העסק',
      crop: [80, 25, 1040, 550],
    },
  },
  '/blog/online-registration-form-guide': {
    kicker: 'הרשמה',
    headline: 'טופס הרשמה לקורס, לסדנה או לחוג',
    visual: { phone: '/templates/teacher-professional-development-workshop-registration-form-template' },
  },
  '/blog/open-ended-survey-questions': {
    kicker: 'סקרים',
    headline: 'שאלות פתוחות בסקר ואיך מנתחים תשובות',
    sub: 'מתי עדיפה שאלה פתוחה, איך מנסחים אותה, ודוגמאות לפי סוג הסקר',
    figures: [
      {
        id: 'question-settings',
        section: 'כמה שאלות פתוחות לשלב ואיפה למקם אותן בסקר',
        capture: 'survey-editor',
        crop: { x: 0, y: 50, width: 314, height: 328 },
        alt: 'הגדרות השאלה הפתוחה בעורך של Formy: שדה מסוג הזנת טקסט ששמו מתחיל במילים "מה היה הדבר שהכי עזר לך בסדנה", ותחת "מצב השדה" לא מסומנת אף אחת מהאפשרויות "חובה", "מוסתר" ו"מושבת"',
        caption: 'צילום מסך של הגדרות השאלה הפתוחה בעורך של Formy, מ-13.11.2026, בסקר לדוגמה. האפשרות "חובה" לא מסומנת, כך שמי שממלא את הסקר יכול לדלג על השאלה.',
        quotes: ['השאירו אותן כרשות — בלי חובת מענה ובלי אורך מינימלי'],
      },
      {
        id: 'export-dialog',
        section: 'איך מנתחים תשובות לשאלות פתוחות',
        capture: 'survey-export',
        crop: { x: 590, y: 34, width: 336, height: 490 },
        alt: 'חלון ייצוא התגובות ב-Formy: תחת "תגובות לייצוא" מסומן "כל התגובות", ותחת "סוג הקובץ" מסומנת "טבלת CSV", לצד גיליון Excel, קובץ JSON ומסמכי PDF בקובץ ZIP',
        caption: 'צילום מסך של חלון הייצוא ב-Formy, מ-13.11.2026, בסקר לדוגמה. בוחרים בו את כל התגובות ואת טבלת CSV, ומקבלים טבלה אחת שאפשר לקודד בה את התשובות.',
        quotes: ['מייצאים את כל התשובות הפתוחות לטבלה אחת (CSV)'],
      },
      {
        id: 'answer-on-phone',
        section: 'שאלות פתוחות בעברית וב-RTL — מה שחשוב לבדוק',
        capture: 'survey-phone',
        crop: { x: 30, y: 43, width: 330, height: 399 },
        alt: 'הסקר "משוב על סדנת האפייה" בטלפון: דירוג של חמישה כוכבים, האפשרות "הקליעה והעיצוב" מסומנת, ובשדה הפתוח תשובה שמסתיימת במילים "הייתי משנה רק את השעה, קצת מאוחר לי"',
        caption: 'צילום מסך של סקר ב-Formy, כפי שהוא נראה בטלפון, מ-13.11.2026, עם תשובה לדוגמה. השאלות, האפשרויות והטקסט שמקלידים בשדה הפתוח מיושרים לימין.',
        quotes: ['בונה הסקרים של Formy מיישר את שדות הטקסט, השאלות והכפתורים לימין כברירת מחדל', 'וההקלדה מהנייד — שם ממלאים את רוב הסקרים — חייבת להיות נוחה'],
      },
      {
        id: 'responses-table',
        section: 'שאלות פתוחות בעברית וב-RTL — מה שחשוב לבדוק',
        capture: 'survey-responses',
        crop: { x: 638, y: 312, width: 329, height: 452 },
        alt: 'טבלת התגובות לסקר ב-Formy: חמש תשובות לשאלה הפתוחה, כל אחת בשורה משלה ומתחתיה מועד השליחה, למשל "ההסבר על סוגי הקמח עשה לי סדר. הייתי מקטין את הקבוצה, היה צפוף."',
        caption: 'צילום מסך של טבלת התגובות ב-Formy, מ-13.11.2026, עם תשובות ומועדים לדוגמה. כל התשובות לשאלה הפתוחה נאספות כאן, מוכנות לייצוא ולקיבוץ לנושאים.',
        quotes: ['כל תשובה נאספת בדשבורד אחד עם מועד השליחה, מוכנה לייצוא ולקיבוץ לנושאים'],
      },
    ],
  },
  '/blog/rental-agreement-guide': {
    kicker: 'שכירות',
    headline: 'נספח הארכת חוזה שכירות: מה חייב להופיע',
    visual: { phone: '/templates/rental-extension-addendum-form-template' },
  },
  '/blog/rental-guarantor-guide': {
    kicker: 'שכירות',
    headline: 'כתב ערבות לשכירות: מה בודקים לפני שחותמים',
    sub: 'נוסח ב-Word וב-PDF, מחולל שממלא את הפרטים, ומה קובע חוק הערבות',
  },
  '/blog/rsvp-form-guide': {
    kicker: 'אירועים',
    headline: 'טופס אישור הגעה לאירוע',
    visual: { phone: '/templates/graduation-rsvp-guest-registration-template' },
  },
  '/blog/switch-to-formy': {
    kicker: 'חתימה דיגיטלית',
    headline: 'איך עוברים ממערכת חתימות אחרת',
    sub: 'קודם מוציאים את הארכיון ואחר כך בונים מחדש, והכול בתוך שלושה שבועות',
  },
}
