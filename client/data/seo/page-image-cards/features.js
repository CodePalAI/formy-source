// Share cards of the features pages (scripts/seo/page-images/families/cards.mjs).
// Each entry names the page's real subject; docs/seo/images/README.md,
// "Cards of the other pages", has the rules.
export default {
  '/features': {
    kicker: 'היכולות של Formy',
    headline: 'מה אפשר לעשות ב-Formy, ובאיזה מסלול',
    sub: 'בנייה, חתימה, שליחה, תגובות, חיבורים, ניהול ו-AI, ומה עוד לא קיים',
  },
  '/features/accessibility': {
    kicker: 'נגישות',
    headline: 'נגישות בטפסים: מה מובנה ומה בודקים',
    visual: {
      shot: '/img/product/feature-accessibility-he.jpg',
      alt: 'טופס בקשה לתור, עם הודעת שגיאה בטקסט מתחת לכל שדה חובה שנשאר ריק',
      crop: [340, 0, 860, 737],
    },
  },
  '/features/ai-assistants': {
    kicker: 'עוזרי AI',
    headline: 'חיבור ChatGPT ו-Claude לטפסים ולתגובות',
    visual: {
      shot: '/img/product/ai-assistants-consent-choice-he.jpg',
      alt: 'מסך אישור החיבור, שבו בוחרים מה עוזר ה-AI יוכל לראות ובאילו טפסים',
    },
  },
  '/features/ai-form-assistant': {
    kicker: 'עריכה עם AI',
    headline: 'משנים טופס קיים בצ׳אט עם עוזר AI',
    sub: 'פרסום, סבב חתימות וחיבורים חלים רק אחרי שאתם מאשרים',
  },
  '/features/ai-form-builder': {
    kicker: 'בנייה עם AI',
    headline: 'יוצרים טופס מתיאור קצר עם AI',
    sub: 'מתארים מה צריך לאסוף, ומקבלים טיוטה של טופס לעריכה ולפרסום',
  },
  '/features/anti-spam-captcha': {
    kicker: 'הגנה מספאם',
    headline: 'עוצרים בוטים לפני שההגשה נשמרת',
    visual: {
      shot: '/img/product/feature-anti-spam-captcha-he.jpg',
      alt: 'הגדרות האבטחה של טופס, עם הגנה מפני בוטים פועלת ו-reCAPTCHA כספק',
      crop: [415, 650, 505, 280],
    },
  },
  '/features/appointment-booking': {
    kicker: 'קביעת תור',
    headline: 'טופס בקשה לתור, עם תאריך ושעה מועדפים',
    visual: {
      shot: '/img/product/feature-appointment-booking-he.jpg',
      alt: 'טופס בקשה לתור, עם לוח שנה פתוח לבחירת תאריך ובחירת שעה מועדפת',
      crop: [290, 0, 890, 800],
    },
  },
  '/features/approval-workflow': {
    kicker: 'סבבי אישור',
    headline: 'תהליך אישור מסמכים, מהבקשה להחלטה',
    visual: {
      shot: '/img/product/signing-round-timeline-he.jpg',
      alt: 'ציר סבב החתימות: אישור מנהלת התפעול, חתימת נציגת העסק ועותק להנהלת החשבונות',
      crop: [470, 0, 778, 674],
    },
  },
  '/features/barcode-scanner-field': {
    kicker: 'שדה קורא ברקוד',
    headline: 'סריקת ברקוד ו-QR במצלמת הטלפון',
    visual: {
      shot: '/img/product/barcode-scanner-field-scanning-he.jpg',
      alt: 'שדה סריקת ברקוד בטופס קליטת מלאי, עם תמונת המצלמה בתוך השדה',
    },
  },
  '/features/calculated-fields': {
    kicker: 'שדה מחושב',
    headline: 'טופס שמחשב סכום, מע״מ וציון',
    visual: {
      shot: '/img/product/calculated-fields-respondent-he.jpg',
      alt: 'טופס הזמנת מארזים שמחשב סכום לפני מע״מ, מע״מ 18% וסה״כ לתשלום',
    },
  },
  '/features/conditional-logic': {
    kicker: 'לוגיקה מותנית',
    headline: 'מציגים ומסתירים שדות לפי התשובות',
    visual: {
      shot: '/img/product/help-logic-editor-he.jpg',
      alt: 'הגדרת לוגיקה לשדה: כשסוג הפנייה שווה לתלונה, השדה מוצג והופך לחובה',
      crop: [10, 320, 510, 492],
    },
  },
  '/features/conversion-tracking': {
    kicker: 'מעקב המרות',
    headline: 'קוד המעקב נטען רק אחרי שהממלא מאשר',
    visual: {
      shot: '/img/product/help-analytics-settings-he.jpg',
      alt: 'בחירת כלי המדידה של הטופס, עם Google Analytics נבחר ומזהה המדידה שלו',
      crop: [420, 100, 500, 440],
    },
  },
  '/features/crm-integration': {
    kicker: 'חיבור ל-CRM',
    headline: 'מעבירים פניות ל-CRM דרך Make או Webhook',
    visual: {
      shot: '/img/product/feature-webhooks-he.jpg',
      alt: 'הגדרת Webhook שמעביר כל תגובה לכתובת ב-CRM, עם ניסיונות חוזרים במשך 24 שעות',
      crop: [60, 160, 1086, 572],
    },
  },
  '/features/custom-domain': {
    kicker: 'כתובת הטופס',
    headline: 'דומיין מותאם לטפסים: זמינות ותנאי חיבור',
    sub: 'חיבור דומיין מותאם אינו זמין כעת; הטופס משותף בקישור הרגיל',
    noun: 'עמוד מידע של Formy',
  },
  '/features/digital-signature': {
    kicker: 'חתימה דיגיטלית',
    headline: 'הלקוח חותם מהנייד על טופס או על PDF',
    visual: {
      shot: '/img/product/signature-form-signed-he.jpg',
      alt: 'שדה חתימת הלקוח בטופס אישור ביצוע עבודה, עם חתימה מצוירת וכפתור אישור וסיום',
      crop: [170, 445, 860, 455],
    },
  },
  '/features/document-studio': {
    kicker: 'סטודיו מסמכים',
    headline: 'שינוי אחד בכל טפסי ההדפסה של הארגון',
    sub: 'לקובצי PDF ו-Word, עם תצוגה מקדימה וציון לכל קובץ. פיילוט לארגונים',
  },
  '/features/email-notifications': {
    kicker: 'התראות במייל',
    headline: 'התראה במייל על כל תגובה חדשה',
    visual: {
      shot: '/img/product/feature-email-notifications-he.jpg',
      alt: 'הגדרת התראת אימייל פעילה, עם כתובת נמען אחת בשדה שליחה אל',
      crop: [480, 15, 680, 385],
    },
  },
  '/features/embed-forms': {
    kicker: 'הטמעה באתר',
    headline: 'מטמיעים טופס באתר בהדבקת קוד',
    visual: {
      shot: '/img/product/help-embed-popup-options-he.jpg',
      alt: 'אפשרויות ההטמעה כחלון קופץ: צבע המעגל, אימוג׳י, מיקום בפינה ורוחב הטופס',
    },
  },
  '/features/file-upload': {
    kicker: 'העלאת קבצים',
    headline: 'מצרפים PDF ותמונות בתוך הטופס',
    visual: {
      shot: '/img/product/feature-file-upload-he.jpg',
      alt: 'טופס מסמכים לדוח השנתי, עם שני קבצים שהועלו לשדה טופס 106 ואישורים שנתיים',
      crop: [94, 0, 1014, 652],
    },
  },
  '/features/form-access-controls': {
    kicker: 'גישה לטופס',
    headline: 'נועלים טופס בסיסמה וסוגרים אותו בתאריך',
    visual: {
      shot: '/img/product/form-access-controls-password-he.jpg',
      alt: 'טופס נעול שמבקש סיסמה, עם ההודעה שהטופס מוגן בסיסמה',
      crop: [20, 30, 600, 380],
    },
  },
  '/features/form-analytics': {
    kicker: 'אנליטיקה לטפסים',
    headline: 'כמה צפו, כמה שלחו ומאיפה הגיעו',
    visual: {
      shot: '/img/product/feature-form-analytics-he.jpg',
      alt: 'סיכום האנליטיקה של טופס לדוגמה: צפיות, תגובות ושיעור השלמה, מעל גרף הצפיות',
      crop: [380, 50, 815, 430],
    },
  },
  '/features/form-branding': {
    kicker: 'מיתוג טפסים',
    headline: 'טופס בצבעים ובגופן של המותג שלכם',
    visual: {
      shot: '/img/product/feature-form-branding-he.jpg',
      alt: 'הגדרות העיצוב של טופס: צבע מודגש, גודל טקסט וגופן, לצד כפתור בצבע שנבחר',
      crop: [300, 325, 900, 555],
    },
  },
  '/features/form-templates': {
    kicker: 'תבניות טפסים',
    headline: 'מתחילים מטופס מוכן, בלי לבנות מאפס',
    visual: {
      shot: '/img/product/feature-form-templates-he.jpg',
      alt: 'טופס קליטה לעבודה מתבנית, פתוח בעורך כטיוטה, בעמוד 1 מתוך 3',
      crop: [28, 0, 806, 680],
    },
  },
  '/features/google-drive-integration': {
    kicker: 'חיבור ל-Google Drive',
    headline: 'כל קובץ מהטופס נשמר בתיקייה של הלקוח',
    visual: {
      shot: '/img/product/google-drive-sheets-links-he.jpg',
      alt: 'חיבור Google Drive עם תיקיית שורש מסמכי לקוחות ומיון לפי שם הלקוח ושנת המס',
      crop: [280, 85, 720, 380],
    },
  },
  '/features/google-sheets-integration': {
    kicker: 'חיבור ל-Google Sheets',
    headline: 'תשובות הטופס נכנסות כשורות ל-Google Sheets',
    visual: {
      shot: '/img/product/feature-google-sheets-integration-he.jpg',
      alt: 'חיבור Google Sheets בטופס: החשבון לדוגמה מחובר, ונבחר "יצירת קובץ Google Sheets חדש"',
      crop: [340, 290, 830, 471],
    },
  },
  '/features/hebrew-rtl-forms': {
    kicker: 'עברית ו-RTL',
    headline: 'בדיקת טופס בעברית ו-RTL, מהעורך עד התשובה',
    visual: { phone: '/templates/client-inquiry-service-request-form-template' },
  },
  '/features/monday-integration': {
    kicker: 'חיבור ל-monday.com',
    headline: 'חיבור טופס ל-monday.com דרך מערכת מתווכת',
    sub: 'אין מחבר monday מובנה: Webhook או Make, ומיפוי שדות לעמודות בלוח',
  },
  '/features/morning-integration': {
    kicker: 'חיבור למורנינג',
    headline: 'מסמך במורנינג מכל תגובה שעומדת בתנאים',
    visual: {
      shot: '/img/product/feature-morning-integration-he.jpg',
      alt: 'חלון ההגדרות של מורנינג ב-Formy, שבו בוחרים את סוג המסמך ואת הגדרת המע״מ',
      crop: [374, 24, 806, 425],
    },
  },
  '/features/multi-step-forms': {
    kicker: 'טפסים מרובי עמודים',
    headline: 'טופס בכמה עמודים, עם פס התקדמות',
    visual: {
      shot: '/img/product/feature-multi-step-forms-he.jpg',
      alt: 'עמוד שכר ופנסיה בטופס רב-שלבי, עם פס התקדמות למעלה וכפתורי הקודם והבא',
      crop: [100, 0, 1000, 745],
    },
  },
  '/features/notion-integration': {
    kicker: 'חיבור ל-Notion',
    headline: 'חיבור טופס ל-Notion דרך Webhook או Make',
    sub: 'אין מחבר Notion מובנה: המערכת המקבלת יוצרת את הרשומה, ובודקים אותה שם',
  },
  '/features/paper-form-to-digital': {
    kicker: 'המרת טפסים',
    headline: 'הופכים טופס נייר, PDF או Word לטופס דיגיטלי',
    sub: 'מעלים את הקובץ, ה-AI בונה טיוטה, ואתם בודקים ומפרסמים',
  },
  '/features/payment-forms': {
    kicker: 'תשלומים',
    headline: 'טופס תשלום: זמינות, זכאות ומגבלות',
    visual: {
      shot: '/img/product/feature-payment-forms-he.jpg',
      alt: 'עמוד תודה אחרי הרשמה, עם קישור לתשלום מקדמה בעמוד התשלום של העסק',
      crop: [100, 30, 1000, 527],
    },
  },
  '/features/pdf-export': {
    kicker: 'ייצוא ל-PDF',
    headline: 'כל הגשה הופכת ל-PDF מסודר, מוכן לשליחה',
    visual: {
      shot: '/img/product/feature-pdf-export-he.jpg',
      alt: 'תצוגת PDF של טופס הרשמה לסדנת אפייה לילדים, עם מזהה ושדות למילוי',
      crop: [330, 0, 860, 500],
    },
  },
  '/features/prefilled-links': {
    kicker: 'קישור ממולא מראש',
    headline: 'קישור אישי שנפתח עם הפרטים של הלקוח',
    visual: {
      shot: '/img/product/prefilled-links-phone-he.jpg',
      alt: 'טופס שנפתח עם שם הלקוח, חבילה נבחרת ומחיר חודשי שכבר מולאו, וחלקם נעולים',
    },
  },
  '/features/privacy-compliance': {
    kicker: 'פרטיות ושמירת מידע',
    headline: 'מה נשמר, איפה, ואיך מוחקים תגובות',
    visual: {
      shot: '/img/product/feature-privacy-compliance-he.jpg',
      alt: 'מחיקה אוטומטית של תגובות אחרי חצי שנה, עם אזהרה שהמחיקה בלתי הפיכה',
      crop: [240, 352, 670, 458],
    },
  },
  '/features/qr-code-forms': {
    kicker: 'קוד QR לטופס',
    headline: 'הלקוח סורק QR בטלפון וממלא את הטופס',
    visual: {
      shot: '/img/product/feature-qr-code-forms-he.jpg',
      alt: 'חלון קוד ה-QR של הטופס, עם הקוד לסריקה וכפתור להעתקת התמונה',
      crop: [611, 240, 500, 369],
    },
  },
  '/features/quiz-builder': {
    kicker: 'בוחן וטריוויה',
    headline: 'בוחן עם ניקוד אוטומטי ותוצאה לכל ממלא',
    visual: {
      shot: '/img/product/feature-quiz-builder-he.jpg',
      alt: 'סוף של בוחן: ציון 3 מתוך 3 והודעת הצלחה מעל כפתור שליחת הבוחן',
      crop: [440, 470, 700, 420],
    },
  },
  '/features/quote-acceptance': {
    kicker: 'אישור הצעת מחיר',
    headline: 'הלקוח מאשר את הצעת המחיר בקישור אישי',
    visual: {
      shot: '/img/product/quote-acceptance-customer-phone-he.jpg',
      alt: 'הצעת המחיר שהלקוח רואה: צביעת משרדים, מחיר, מע״מ 18% וסה״כ לתשלום',
    },
  },
  '/features/repeatable-items': {
    kicker: 'רשימת פריטים',
    headline: 'כמה פריטים, משתתפים או הוצאות במילוי אחד',
    visual: {
      shot: '/img/product/repeatable-items-respondent-he.jpg',
      alt: 'טופס הרשמה עם כמה משתתפים: כרטיס לכל משתתף, עם שם מלא, דוא״ל וארוחה',
    },
  },
  '/features/responses-and-exports': {
    kicker: 'תגובות וייצוא',
    headline: 'כל התגובות בטבלה, עם ייצוא לאקסל ול-PDF',
    visual: {
      shot: '/img/product/responses-and-exports-table-he.jpg',
      alt: 'טבלת התגובות של טופס הרשמה לכנס, עם 12 תגובות לדוגמה: שם, מועד שליחה ואימייל בכל שורה',
      crop: [490, 50, 690, 610],
    },
  },
  '/features/save-and-resume': {
    kicker: 'שמירת טיוטה',
    headline: 'סוגרים את הדף, חוזרים, והתשובות עדיין שם',
    visual: {
      shot: '/img/product/feature-save-and-resume-settings-he.jpg',
      alt: 'הגדרות הטופס, שבהן המתגים "שמירה אוטומטית של תגובת הטופס" ו"שמירה והמשך אחר כך" פועלים',
      crop: [100, 94, 1048, 569],
    },
  },
  '/features/send-for-signature': {
    kicker: 'שליחה לחתימה',
    headline: 'שולחים מסמך לחתימה, לחותם אחד או לכמה',
    visual: {
      shot: '/img/product/signing-round-settings-he.jpg',
      alt: 'הגדרות סבב חתימות פעיל, עם סדר הסבב מהמשיב ועד עותק להנהלת החשבונות',
      crop: [220, 20, 960, 611],
    },
  },
  '/features/slack-integration': {
    kicker: 'חיבור ל-Slack',
    headline: 'הודעה בערוץ Slack על כל הגשת טופס',
    visual: {
      shot: '/img/product/feature-slack-integration-he.jpg',
      alt: 'הגדרת התראת Slack פעילה: כתובת Webhook של Slack והודעת התראה על שליחה חדשה לטופס',
      crop: [55, 150, 1100, 580],
    },
  },
  '/features/sms-notifications': {
    kicker: 'התראות SMS',
    headline: 'הודעה לנייד על כל תגובה חדשה',
    visual: {
      shot: '/img/product/sms-settings-fixed-he-900.jpg',
      alt: 'הגדרת התראת SMS פעילה, לעד 10 מספרי נייד קבועים של בעל הטופס או הצוות',
      crop: [30, 15, 840, 541],
    },
  },
  '/features/team-collaboration': {
    kicker: 'עבודת צוות',
    headline: 'סביבת עבודה משותפת, עם שלושה תפקידים',
    visual: {
      shot: '/img/product/feature-team-collaboration-he.jpg',
      alt: 'חברי סביבת העבודה: שלושה אנשים בתפקידים מנהל, חבר וקריאה בלבד',
      crop: [330, 108, 855, 452],
    },
  },
  '/features/unlimited-responses': {
    kicker: 'כמות התגובות',
    headline: 'אין הגבלה על תגובות בלי חתימה, בכל מסלול',
    visual: {
      shot: '/img/product/feature-unlimited-responses-he.jpg',
      alt: 'טבלת התגובות של טופס הרשמה לסדנת אפייה לילדים',
      crop: [440, 50, 760, 533],
    },
  },
  '/features/webhooks': {
    kicker: 'חיבור ב-Webhook',
    headline: 'כל תגובה נשלחת כ-JSON למערכת שלכם',
    visual: {
      shot: '/img/product/feature-webhooks-he.jpg',
      alt: 'הגדרת Webhook לטופס: כתובת היעד, ושליחת כל תגובה ב-POST עם JSON',
      crop: [60, 25, 1086, 572],
    },
  },
  '/features/white-label': {
    kicker: 'White Label לטפסים',
    headline: 'מסירים את המיתוג של Formy, ממסלול Lite',
    visual: {
      shot: '/img/product/feature-white-label-he.jpg',
      alt: 'הגדרות המיתוג בעורך: העלאת לוגו ותמונת כריכה, והסתרת מיתוג Formy פועלת',
      crop: [300, 474, 900, 488],
    },
  },
  '/features/zapier-make-integration': {
    kicker: 'אוטומציות',
    headline: 'מה נתמך בחיבור ל-Zapier, Make ו-n8n',
    visual: {
      shot: '/img/product/feature-make-integration-he.jpg',
      // Below the address field: its example address looks like a real token.
      alt: 'חלון החיבור ל-Make: ארבעה שלבים להשגת כתובת ה-Webhook מהתרחיש',
      crop: [315, 490, 840, 462],
    },
  },
}
