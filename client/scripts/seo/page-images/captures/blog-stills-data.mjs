// The sample data the blog stills type and seed. Everything here is invented
// and plainly a sample: a bakery that runs a baking workshop ("מאפיית השקד"),
// its workshop's registration and feedback forms, and a departing employee
// (דנה) asking for her documents. People's names are placeholders that read as
// samples (ישראל ישראלי, פלוני אלמוני), emails are at example.com, phone
// numbers are 050-000000N, and an ID number appears only where a form requires
// one, as zeros (000000000). Hebrew is written as people write it; nothing
// here may say what docs/competitive/positioning-and-claims.md forbids.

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
    docOptions: ['אישור על תקופת ההעסקה והשכר', 'מכתב על הפסקת העבודה', 'תלושי שכר', 'אישור על חל"ת'],
    dana: {
      name: 'דנה ישראלי',
      phone: '050-0000001',
      email: 'dana@example.com',
      docs: ['מכתב על הפסקת העבודה', 'תלושי שכר'],
      note: 'אשמח לקבל את התלושים של מרס עד אוגוסט 2026.',
    },
    others: [
      { name: 'ישראל ישראלי', phone: '050-0000002', email: 'israel@example.com', docs: ['אישור על תקופת ההעסקה והשכר', 'תלושי שכר'], note: '', sent: { daysAgo: 1, time: '10:15' } },
      { name: 'יעל ישראלי', phone: '050-0000003', email: 'yael@example.com', docs: ['אישור על תקופת ההעסקה והשכר', 'מכתב על הפסקת העבודה', 'אישור על חל"ת'], note: 'הייתי בחל"ת במאי וביוני.', sent: { daysAgo: 3, time: '16:40' } },
      { name: 'פלוני אלמוני', phone: '050-0000004', email: 'ploni@example.com', docs: ['מכתב על הפסקת העבודה'], note: '', sent: { daysAgo: 6, time: '09:05' } },
    ],
  },

  // C3. The termination letter template as the bakery's notice of dismissal to
  // an invented cashier who has worked there for more than a year. It is not
  // Dana's letter: the template makes the notice on the day it is given, and
  // its PDF prints the real day and time it was sent, so the notice is given
  // on the day of the capture and the other dates follow from that day
  // (noticeDates in blog-stills.mjs). "סיבת סיום ההעסקה", "מסמכים מצורפים"
  // and the ID numbers stay empty.
  termination: {
    text: {
      'employer-name': 'מאפיית השקד',
      signer: 'פלונית אלמונית, בעלת המאפייה',
      'employee-name': 'ישראלה ישראלי',
      role: 'קופאית',
      'notice-period': 'חודש',
    },
    select: {
      'end-type': 'פיטורים',
      notice: 'ניתנה הודעה מוקדמת לפי חוק',
      'hearing-held': 'כן, התקיים שימוע',
      'severance-entitlement': 'זכאי/ת לפיצויי פיטורים',
    },
    startDate: '2024-06-02',
    startDateLabel: '2.6.2024',
    hearingDaysBefore: 3,
    signer: 'פלונית אלמונית',
  },

  // D. The feature pages' screens: the workshop's registration form,
  // embedded on the bakery's site, saved for later, sent to Google Sheets and
  // billed through Morning. The Google account is a row written into the
  // local database only; no Google or Morning account is connected.
  feature: {
    title: 'הרשמה לסדנת אפייה',
    fields: {
      name: 'שם מלא',
      phone: 'טלפון',
      email: 'אימייל',
      when: 'באיזה מועד תגיעו?',
    },
    whenOptions: ['שלישי 8.12, 18:00', 'חמישי 10.12, 18:00', 'שישי 11.12, 09:00'],
    submitText: 'שליחת ההרשמה',
    googleAccount: 'office@example.com',
    // Morning: a pro-forma invoice (חשבון עסקה, 300) for the registration. A
    // form response is no proof of payment, so the window issues no receipt.
    morning: { documentType: 'חשבון עסקה / פרופורמה (300)' },
  },

  // E. /blog/rental-agreement-guide: a form created from the rental agreement
  // template and set up as the post's "מה מגדירים ובודקים בעותק שלכם" says:
  // the landlord fills it in and signs, and the tenant signs in the signing
  // round, at the address the landlord types in. Nothing is filled in.
  rental: {
    template: 'rental-agreement-form-template',
    // The tenant's email, required, right after the tenant's phone.
    after: 'rental-agreement-tenant-phone',
    email: 'אימייל השוכר',
    landlordSignature: 'חתימת המשכיר',
    // Removed, so nobody signs for the tenant in the form itself.
    tenantSignature: 'rental-agreement-tenant-signature',
    step: 'חתימת השוכר',
  },

  // F. /blog/freelancer-vs-employee-contract: a form created from the freelance
  // service agreement template and left as the template makes it: the client
  // fills it in and signs it in its own (optional) signature field, and the
  // service provider signs in the signing round, at the address the client
  // types in. Nothing is filled in.
  freelance: {
    template: 'freelance-service-agreement-form-template',
    email: 'אימייל נותן השירות',
    clientSignature: 'חתימת הלקוח',
    step: 'חתימת נותן השירות',
  },

  // G. /blog/free-digital-signature and
  // /blog/digital-signature-information-security: the bakery's short form for
  // an employee to confirm the equipment they got. A text block opens it
  // with its title and what is signed, then a required name and a required
  // signature.
  signing: {
    title: 'אישור קבלת ציוד',
    fields: {
      name: 'שם מלא',
      signature: 'חתימה',
    },
    intro: { name: 'על מה חותמים', heading: 'אישור קבלת ציוד', body: 'בחתימה אני מאשר/ת שקיבלתי ממאפיית השקד שתי חולצות עבודה, סינר ותג שם, ושאחזיר אותם ביום העבודה האחרון.' },
    signer: 'ישראל ישראלי',
  },

  // H. /templates/form-501: the bakery's claim for the reserve duty pay of its
  // baker, on a form created from the template as users do and filled in on a
  // phone on the day of the capture. The service ran from 1.9.2026 to
  // 21.9.2026, 21 days, and the six months before it carry the same gross pay,
  // with no bonus. The ID numbers are zeros, the bank is a sample one, and the
  // two attachments are plain PDFs that the scene makes and that say they are
  // samples (form501Attachments): nobody's army confirmation or payslip.
  // "ח.פ. / מספר עוסק" stays empty.
  form501: {
    template: 'form-501',
    text: {
      'employer-name': 'מאפיית השקד',
      'deductions-file': '000000000',
      'employer-phone': '050-0000005',
      'employee-name': 'ישראל ישראלי',
      'employee-id': '000000000',
      'employee-role': 'אופה',
      'service-days': '21',
      'salary-details': 'מרס 2026: 10,000 ש"ח\nאפריל 2026: 10,000 ש"ח\nמאי 2026: 10,000 ש"ח\nיוני 2026: 10,000 ש"ח\nיולי 2026: 10,000 ש"ח\nאוגוסט 2026: 10,000 ש"ח',
      'bank-name': 'בנק לדוגמה',
      'bank-branch': '000',
      'bank-account': '000000',
      signature: 'פלונית אלמונית',
    },
    select: { 'army-confirmation': 'טופס 3010' },
    serviceStart: '2026-09-01',
    serviceEnd: '2026-09-21',
    attachments: [
      { file: 'אישור-שירות-לדוגמה.pdf', heading: 'אישור שירות לדוגמה' },
      { file: 'תלוש-שכר-לדוגמה.pdf', heading: 'תלוש שכר לדוגמה' },
    ],
  },

  // J. /tools/signature-maker: a signature drawn in the tool's pad, made by
  // signatureStrokes from the signer's name in hand 1 (looped cursive). It is
  // drawn, not typed, so the name itself shows nowhere.
  signatureMaker: {
    signer: 'ישראל ישראלי',
    hand: 1,
  },

  // K. The /tools pages' own exports, made in the browser with nobody signed
  // in. workHours: the week the page works through, 8.6 hours (08:00 to 17:06
  // with a 30-minute break) on Sunday to Thursday, Thursday marked as the
  // short day, and 2 hours on Friday. priceQuote: one item of 1,000 before
  // VAT, once with a 10% discount and once for an exempt dealer.
  workHours: {
    employee: 'ישראל ישראלי',
    period: 'שבוע לדוגמה',
    rows: [
      { label: 'יום א׳', start: '08:00', end: '17:06', breakMin: 30, dayType: 'regular' },
      { label: 'יום ב׳', start: '08:00', end: '17:06', breakMin: 30, dayType: 'regular' },
      { label: 'יום ג׳', start: '08:00', end: '17:06', breakMin: 30, dayType: 'regular' },
      { label: 'יום ד׳', start: '08:00', end: '17:06', breakMin: 30, dayType: 'regular' },
      { label: 'יום ה׳', start: '08:00', end: '17:06', breakMin: 30, dayType: 'short' },
      { label: 'יום ו׳', start: '08:00', end: '10:00', breakMin: 0, dayType: 'regular' },
    ],
  },
  priceQuote: {
    business: 'סטודיו לדוגמה',
    customer: 'לקוח לדוגמה',
    item: 'עבודת עיצוב',
    quantity: 1,
    unitPrice: 1000,
    discountPercent: 10,
  },
}
