// The sample data the blog stills type and seed. Everything here is invented
// and plainly a sample: a bakery that runs a baking workshop ("מאפיית השקד"),
// its workshop's registration and feedback forms, and a departing employee
// (דנה) asking for her documents. People's names are placeholders that read as
// samples (ישראל ישראלי, פלוני אלמוני), emails are at example.com, phone
// numbers are 050-000000N, and there are no ID numbers. Hebrew is written as
// people write it; nothing here may say what
// docs/competitive/positioning-and-claims.md forbids.

export const SAMPLE = {
  workspace: 'מאפיית השקד',

  // A. /blog/how-to-create-a-form
  create: {
    title: 'הרשמה לסדנת אפייה',
    fields: {
      name: 'שם מלא',
      phone: 'טלפון',
      email: 'אימייל',
      when: 'באיזה מועד תגיעו?',
      allergy: 'יש לכם רגישות למזון?',
      details: 'פרטו את הרגישות',
    },
    whenOptions: ['שלישי 8.12, 18:00', 'חמישי 10.12, 18:00', 'שישי 11.12, 09:00'],
  },

  // B. /blog/open-ended-survey-questions
  survey: {
    title: 'משוב על סדנת האפייה',
    intro: { name: 'פתיח', heading: 'משוב על סדנת האפייה', body: 'שלוש שאלות קצרות. תודה שבאתם!' },
    fields: {
      rating: 'בסך הכול, איך הייתה הסדנה?',
      choice: 'איזה חלק בסדנה אהבת הכי הרבה?',
      open: 'מה היה הדבר שהכי עזר לך בסדנה, ומה היית משנה?',
    },
    choiceOptions: ['הלישה והתפיחה', 'הקליעה והעיצוב', 'האפייה והטעימות'],
    phoneAnswer: {
      rating: 5,
      choice: 'הקליעה והעיצוב',
      open: 'הכי עזר לי לנסות כל שלב בעצמי, עם הדרכה צמודה. הייתי משנה רק את השעה, קצת מאוחר לי.',
    },
    responses: [
      { rating: 5, choice: 'הלישה והתפיחה', open: 'ההסבר על סוגי הקמח עשה לי סדר. הייתי מקטין את הקבוצה, היה צפוף.', sent: { daysAgo: 1, time: '21:25' } },
      { rating: 4, choice: 'האפייה והטעימות', open: 'שקיבלנו דף מתכונים לקחת הביתה. הייתי מוסיף עוד זמן לעיצוב.', sent: { daysAgo: 1, time: '12:40' } },
      { rating: 5, choice: 'הקליעה והעיצוב', open: 'המנחה עבר בין העמדות ותיקן לכל אחד את הקליעה. לא הייתי משנה כלום.', sent: { daysAgo: 2, time: '22:10' } },
      { rating: 4, choice: 'הלישה והתפיחה', open: 'לראות את הבצק בכל שלב של התפיחה. הייתי מנמיך את המוזיקה.', sent: { daysAgo: 2, time: '20:35' } },
      { rating: 3, choice: 'האפייה והטעימות', open: 'העבודה בזוגות עזרה לי. הייתי שמחה לקבל מראש רשימה של מה להביא.', sent: { daysAgo: 2, time: '19:50' } },
    ],
  },

  // C. /blog/form-1514-explained and /blog/form-1500-explained
  request: {
    title: 'בקשת מסמכים לעובד שסיים לעבוד',
    intro: { name: 'פתיח', heading: 'בקשת מסמכים ממאפיית השקד', body: 'סמנו אילו מסמכים אתם צריכים, ונשלח אותם למייל שכתבתם.' },
    fields: {
      name: 'שם מלא',
      phone: 'טלפון',
      email: 'אימייל',
      docs: 'אילו מסמכים תרצו לקבל?',
      note: 'הערות נוספות',
    },
    docOptions: ['אישור העסקה', 'מכתב על הפסקת העבודה', 'אישור על חל"ת', 'תלושי שכר'],
    dana: {
      name: 'דנה ישראלי',
      phone: '050-0000001',
      email: 'dana@example.com',
      docs: ['מכתב על הפסקת העבודה', 'תלושי שכר'],
      note: 'אשמח לקבל את התלושים של שלושת החודשים האחרונים.',
    },
    others: [
      { name: 'ישראל ישראלי', phone: '050-0000002', email: 'israel@example.com', docs: ['אישור העסקה', 'תלושי שכר'], note: '', sent: { daysAgo: 1, time: '10:15' } },
      { name: 'יעל ישראלי', phone: '050-0000003', email: 'yael@example.com', docs: ['אישור העסקה', 'מכתב על הפסקת העבודה', 'אישור על חל"ת'], note: 'הייתי בחל"ת במאי וביוני.', sent: { daysAgo: 3, time: '16:40' } },
      { name: 'פלוני אלמוני', phone: '050-0000004', email: 'ploni@example.com', docs: ['מכתב על הפסקת העבודה'], note: '', sent: { daysAgo: 6, time: '09:05' } },
    ],
  },

  // C3. The termination letter template, signed by the sample employer.
  termination: {
    text: {
      'employer-name': 'מאפיית השקד',
      signer: 'פלונית אלמונית, בעלת המאפייה',
      'employee-name': 'דנה ישראלי',
      role: 'אופה',
      'notice-period': '30 ימים',
      attachments: 'אישור העסקה, תלושי שכר',
    },
    select: {
      'end-type': 'פיטורים',
      notice: 'ניתנה הודעה מוקדמת לפי חוק',
      'hearing-held': 'כן, התקיים שימוע',
      'severance-entitlement': 'זכאי/ת לפיצויי פיטורים',
    },
    endDate: '2026-08-31',
    endDateLabel: '31.8.2026',
    letterDate: 'the day of the capture',
    signer: 'פלונית אלמונית',
  },
}
