// Share cards of the blog pages (scripts/seo/page-images/families/cards.mjs).
// Each entry names the page's real subject; docs/seo/images/README.md,
// "Cards of the other pages", has the rules.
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
  },
  '/blog/form-119-explained': {
    kicker: 'טפסים ממשלתיים',
    headline: 'טופס 119: נקודות זיכוי על לימודים',
    visual: { phone: '/templates/form-119' },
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
  '/blog/form-501-explained': {
    kicker: 'טפסים ממשלתיים',
    headline: 'טופס 501: החזר תגמולי מילואים למעסיק',
    visual: { phone: '/templates/form-501' },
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
