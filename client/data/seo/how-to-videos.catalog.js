// Editorial metadata for the Hebrew how-to videos. Kept free of the generated
// timeline so Node scripts (scripts/how-to-videos/publish.mjs) can read it
// without a bundler; data/seo/how-to-videos.js joins the two for the site.
// Guardrails are in data/seo/how-to-videos.js.

import { STANDING_APPROVAL } from '../editorial/standing-approval.js'

// `youtubeId` is the public upload of the same cut on the @formyil channel.
// `topic` groups the hub page: signature jobs first, then building and running forms.
// `featured` marks the start-here video, which the hub shows above the topics
// rather than inside its own: keep it first here, so the hub's order, its
// ItemList and its og:image stay the catalog's order.
// `screenOnly` marks a cut with no generated opening or closing scene, only
// cards and the recording: its disclosure names the synthetic voice and
// nothing else (videoAiDisclosure, lib/seo/ai-media.js).
// `details` is what the watch page adds to the clip: the question a viewer
// asks next, answered with facts checked against the code and the live plan
// matrix on the date the text names. Each answer belongs to its own clip; a
// sentence that would read the same under another clip does not go here.
// A paragraph's `{link}` marks where its `link` sits in the sentence. Claims
// ledger: docs/seo/briefs/videos/_batch-2026-11-02-own-text.md.
// `posterAlt` describes the poster, the frame a watch page shares as its
// og:image, for people who cannot see it. It names the recording `version`
// whose poster it describes: a new recording brings a new poster, and until
// someone describes that one the page falls back to the title and
// `npm run seo:images:check` warns (docs/seo/images/README.md).
export const HOW_TO_VIDEO_TOPICS = [
  { id: 'signatures', title: 'טפסים וחוזים עם חתימה' },
  { id: 'forms', title: 'בנייה, שיתוף ותשובות' },
]

export const howToVideoCatalog = [
  {
    slug: 'create-form-with-ai',
    provenance: { capabilities: ['ai-form-generation', 'ai-approval', 'ai-form-lifecycle', 'conditional-logic', 'publish-form', 'share-link', 'ai-chat-upload-document', 'ai-block-lock'], lastVerified: '2026-10-18', author: 'tomer-gal', approvedBy: STANDING_APPROVAL.approval },
    youtubeId: 'i3ITpsVvO7Q',
    topic: 'forms',
    featured: true,
    screenOnly: true,
    // Published after the first ten (data/seo/how-to-videos.js).
    uploadDate: '2026-10-18',
    title: 'איך יוצרים טופס עם AI ב-Formy, ומשנים אותו בשיחה',
    posterAlt: { version: 'f258f83a', text: 'הכותרת "טופס ראשון עם AI ומשנים אותו בשיחה" לצד חלון "שיחה עם הטופס", עם בקשה לטופס הרשמה לסדנת קרמיקה ובקשה להוסיף לו שאלה' },
    description: 'בוחרים יצירה עם AI וכותבים במשפט אחד מה הטופס צריך לאסוף, וה-AI בונה אותו. בשיחה עם עוזר ה-AI מוסיפים שאלה עם תנאי ומפרסמים באישור שלכם, והנרשמים ממלאים מהנייד.',
    tags: ['יצירת טופס עם AI', 'טופס עם בינה מלאכותית', 'עוזר AI לטפסים', 'טופס הרשמה', 'לוגיקה מותנית', 'Formy'],
    details: {
      heading: 'כמה בקשות AI יש בחודש, ומה נחשב בקשה?',
      paragraphs: [
        { text: 'נכון ל-2 בנובמבר 2026, במסלול החינמי יש 10 בקשות AI בחודש, בלייט 100, בבייסיק 400 ובפרו 1,500, ובמסלול ללא הגבלה אין תקרה חודשית. כל בקשה נספרת: יצירת טופס מתיאור, הוספת שדה עם AI וכל הודעה לעוזר. המכסה מתחדשת בתחילת כל חודש, ובקשה שנכשלה לא נספרת.' },
        { text: 'יש לכם כבר טופס בצילום, בסריקה, ב-PDF או ב-Word? גוררים את הקובץ לשיחה עם העוזר, או מצרפים אותו ב"צירוף קבצים", וה-AI קורא אותו יחד עם ההודעה ובונה ממנו את הטופס. מה כדאי לבדוק בטיוטה לפני שמפרסמים מוסבר ב{link}.', link: { to: '/help/pdf-to-online-form', label: 'מדריך להעברת טופס PDF לטופס מקוון' } },
        { text: 'יש בטופס חלק שאסור לשנות, כמו תנאי שירות או הצהרת חתימה? בהגדרות של הבלוק מפעילים "נעילה מפני שינויי AI". העוזר ימשיך להוסיף בלוקים סביבו, אבל לא ישנה, לא יזיז ולא ימחק אותו.' },
      ],
    },
    related: [
      { to: '/features/ai-form-builder', label: 'יצירת טופס עם AI' },
      { to: '/features/ai-form-assistant', label: 'עוזר AI לעריכת טפסים' },
      { to: '/help/ai-assistant-edit-form', label: 'מדריך: עריכת טופס בשיחה עם עוזר ה-AI' },
    ],
  },
  {
    slug: 'form-with-signature-from-template',
    provenance: { capabilities: ['templates', 'signature-field', 'publish-form', 'file-upload', 'signature-verification'], lastVerified: null, author: 'tomer-gal', approvedBy: STANDING_APPROVAL.approval },
    youtubeId: 'krM33hrvzHM',
    topic: 'signatures',
    screenOnly: true,
    title: 'איך יוצרים טופס דיגיטלי עם חתימה מתבנית',
    posterAlt: { version: '95b7eeb8', text: 'הכותרת "טופס עם חתימה" לצד טופס בעורך, עם שדה "חתימת הלקוח לאישור ביצוע העבודה" וכפתור "אישור וסיום"' },
    description: 'בוחרים תבנית של אישור ביצוע עבודה, בודקים את שדה החתימה של הלקוח ומפרסמים. כך נוצר טופס עם חתימה דיגיטלית בעברית, מוכן לשליחה ללקוח.',
    tags: ['טופס עם חתימה', 'טופס דיגיטלי', 'יצירת טופס מקוון עם חתימה', 'חתימה דיגיטלית', 'אישור ביצוע עבודה', 'Formy'],
    details: {
      heading: 'איך הלקוח חותם, ומה נשמר עם החתימה?',
      paragraphs: [
        { text: 'לפני החתימה הלקוח מסמן שהוא מסכים לחתום באופן אלקטרוני, ורק אז נפתחת המסגרת לחתימה באצבע או בעכבר. מלייט ומעלה הוא יכול גם להעלות תמונה של החתימה במקום לחתום על המסך.' },
        { text: 'עם כל תגובה חתומה נשמרים זמן השרת, כתובת ה-IP, פרטי הדפדפן וטביעת SHA-256 של התשובות, גם בטופס שלא שומר כתובות IP של ממלאים. בעזרת הרשומה הזו אפשר לבדוק בכל רגע שהתשובות לא השתנו מאז החתימה, כמו שמוסבר ב{link}.', link: { to: '/help/check-signed-document', label: 'מדריך לבדיקת מסמך שנחתם ב-Formy' } },
      ],
    },
    related: [
      { to: '/templates/work-completion-confirmation-form-template', label: 'תבנית אישור ביצוע עבודה' },
      { to: '/features/digital-signature', label: 'חתימה דיגיטלית בטפסים' },
    ],
  },
  {
    slug: 'send-form-for-signature-whatsapp',
    provenance: { capabilities: ['share-link', 'signature-field', 'send-for-signature', 'url-prefill', 'read-only-prefill', 'ai-prefill-link', 'bulk-send', 'signing-flow'], lastVerified: null, author: 'tomer-gal', approvedBy: STANDING_APPROVAL.approval },
    youtubeId: 'FOSP5K75dKQ',
    topic: 'signatures',
    screenOnly: true,
    title: 'איך שולחים טופס לחתימה בוואטסאפ',
    posterAlt: { version: 'd661bd00', text: 'הכותרת "חתימה בוואטסאפ" לצד טופס בטלפון, עם חתימת הלקוח לאישור ביצוע העבודה וכפתור "אישור וסיום"' },
    description: 'משתפים את הקישור לטופס מתוך עמוד השיתוף, שולחים אותו ללקוח בוואטסאפ שלכם, והלקוח ממלא וחותם באצבע מהטלפון.',
    tags: ['שליחת מסמך לחתימה', 'חתימה בוואטסאפ', 'חתימה מרחוק', 'חתימה דיגיטלית בטלפון', 'Formy'],
    details: {
      heading: 'איך שולחים לכל לקוח קישור שהפרטים שלו כבר בתוכו?',
      paragraphs: [
        { text: 'בלשונית "שיתוף" של הטופס לוחצים "מילוי מראש ב-URL", ממלאים רק את מה שהלקוח לא צריך להקליד, כמו פרטי העבודה, ולוחצים "יצירת URL עם מילוי מראש". את הכתובת שנוצרה מדביקים בהודעה בוואטסאפ: הכפתור "שיתוף בוואטסאפ" פותח הודעה עם הקישור הרגיל של הטופס, בלי הפרטים.' },
        { text: 'כדי שהלקוח לא יערוך בטופס את פרטי העבודה, בוחרים בעורך את מצב השדה "מושבת". הנעילה היא בטופס ולא בקישור: הערכים כתובים בכתובת, ומי שמקבל אותה יכול לשנות אותם. לסכום או לפרט שאסור לשנות בשום מצב, ממלאים את הטופס בעצמכם ושולחים אותו ללקוח בסבב חתימות, שבו הערכים נשמרים עם המסמך.' },
        { text: 'קישור כזה אפשר להכין גם בשיחה עם עוזר ה-AI, ובמנוי בתשלום, מלייט ומעלה, גם בשליחה מרוכזת, שבה כל לקוח ברשימה מקבל קישור אישי עם הפרטים שלו. כל הדרכים מוסברות ב{link}.', link: { to: '/help/personal-prefilled-link', label: 'מדריך לקישור אישי עם מילוי מראש' } },
      ],
    },
    related: [
      { to: '/features/send-for-signature', label: 'שליחת מסמך לחתימה מרחוק' },
      { to: '/templates/work-completion-confirmation-form-template', label: 'תבנית אישור ביצוע עבודה' },
    ],
  },
  {
    slug: 'signing-round-rental-agreement',
    provenance: { capabilities: ['signing-flow', 'signature-field', 'templates', 'signing-reminders-and-returns'], lastVerified: null, author: 'tomer-gal', approvedBy: STANDING_APPROVAL.approval },
    youtubeId: 'G00riawWek4',
    topic: 'signatures',
    screenOnly: true,
    title: 'חוזה שכירות דיגיטלי: המשכיר והשוכר חותמים מרחוק',
    posterAlt: { version: 'fa181ccc', text: 'הכותרת "חוזה שכירות דיגיטלי" לצד שלב החתימה בטלפון: המשכיר כבר חתם, והשוכר מוסיף את חתימתו' },
    description: 'מגדירים סבב חתימות בטופס חוזה שכירות: המשכיר ממלא וחותם, השוכר מקבל קישור במייל וחותם מהטלפון, והסבב מסתיים כששני הצדדים חתמו.',
    tags: ['חוזה שכירות דיגיטלי', 'סבב חתימות', 'חתימה על חוזה שכירות', 'חתימה מרחוק', 'Formy'],
    details: {
      heading: 'כמה חותמים אפשר להוסיף, ומה קורה אם השוכר לא חותם?',
      paragraphs: [
        { text: 'כשהשוכר משתנה מחוזה לחוזה, בוחרים בשלב, תחת "מי הנמען", באפשרות "לפי תשובה בטופס", וב"שדה המייל" מסמנים את שדה האימייל של השוכר. כך כל חוזה יוצא לשוכר שהמשכיר רשם בו. "כתובת קבועה" מתאימה למי שחותם על כל החוזים, למשל מנהל הנכס.' },
        { text: 'נכון ל-2 בנובמבר 2026, אפשר להוסיף לסבב עד 3 משתתפים מלבד ממלא הטופס במסלול החינמי, עד 5 בלייט ועד 10 בבייסיק. בפרו ובמסלול ללא הגבלה המסלול לא מגביל את מספרם, אבל סבב אחד נשמר עם 20 משתתפים לכל היותר.' },
        { text: 'מי שעוד לא חתם מקבל תזכורת אוטומטית 72 שעות אחרי ההזמנה, ושוב כל 72 שעות, עד 3 תזכורות. אפשר גם ללחוץ "שליחת תזכורת" ב"סבב החתימות" שבפרטי התגובה. כל קישור שנשלח לחותם תקף 14 יום, אלא אם קבעתם אחרת ב"פקיעת תוקף אחרי (שעות)", בהגדרות המתקדמות של השלב.' },
        { text: 'שימו לב שלסבב יש כפתור שמירה משלו, "שמירת הסבב": שמירת הטופס לא שומרת אותו. מי חותם, מי מאשר ומי רק מקבל עותק, ובאיזה סדר, מוסבר ב{link}.', link: { to: '/help/signing-round-signer-order', label: 'מדריך להגדרת סבב חתימות' } },
      ],
    },
    related: [
      { to: '/templates/rental-agreement-form-template', label: 'תבנית חוזה שכירות' },
      { to: '/features/approval-workflow', label: 'סבבי אישור וחתימה' },
    ],
  },
  {
    slug: 'digital-health-declaration',
    provenance: { capabilities: ['templates', 'signature-field', 'publish-form', 'signed-documents-meter', 'form-password', 'submission-retention'], lastVerified: null, author: 'tomer-gal', approvedBy: STANDING_APPROVAL.approval },
    youtubeId: 'A_-LhYfrcps',
    topic: 'signatures',
    screenOnly: true,
    title: 'הצהרת בריאות דיגיטלית לחוג או לקייטנה',
    posterAlt: { version: '83d5c050', text: 'הכותרת "הצהרת בריאות דיגיטלית" לצד הצהרה בטלפון, עם תיבת אישור מסומנת, שם, תאריך וחתימה' },
    description: 'פותחים את תבנית הצהרת הבריאות, מוסיפים שדה חתימה של ההורה ומפרסמים. ההורה ממלא את ההצהרה וחותם מהטלפון.',
    tags: ['הצהרת בריאות דיגיטלית', 'הצהרת בריאות לקייטנה', 'הצהרת בריאות לחוג', 'טופס דיגיטלי להצהרת בריאות', 'Formy'],
    details: {
      heading: 'כמה הורים יכולים לחתום, ואיך שומרים על המידע הרפואי?',
      paragraphs: [
        { text: 'כל הצהרה שהורה חותם עליה נספרת כמסמך חתום אחד. נכון ל-2 בנובמבר 2026, במסלול החינמי אפשר לאסוף 5 מסמכים חתומים בכל חודש קלנדרי. בלייט 25, בבייסיק 150 ובפרו 500, שמתחדשים בכל חודש חיוב ובמנוי שנתי נצברים לכל השנה, ובמסלול ללא הגבלה אין מכסה. הצהרה בלי חתימה ובלי סבב חתימות לא נספרת בכלל.' },
        { text: 'הצהרת בריאות אוספת מידע רפואי על ילדים. מבייסיק ומעלה אפשר להפעיל בהגדרות הטופס, בלשונית "פרטיות", את "שאלון מוגן": כתובת ה-IP של ההורה לא נאספת, תגובות חלקיות לא נשמרות, וההתראות מודיעות שהגיעה הצהרה בלי התוכן שלה ובלי PDF. בטופס עם חתימה, ראיות החתימה (כתובת IP ודפדפן) עדיין נשמרות.' },
        { text: 'כדי להפעיל שאלון מוגן מחליטים מה יקרה למידע בסוף: מחיקה אוטומטית אחרי תקופה שקובעים, או שם האחראי על המידע והסיבה לשמירה. מחיקה אוטומטית לא מוחקת הצהרות חתומות. עוד על שמירה ומחיקה של תגובות ב{link}.', link: { to: '/features/privacy-compliance', label: 'עמוד הפרטיות בטפסים' } },
      ],
    },
    related: [
      { to: '/templates/health-declaration-form-template', label: 'תבנית הצהרת בריאות' },
      { to: '/features/digital-signature', label: 'חתימה דיגיטלית בטפסים' },
    ],
  },
  {
    slug: 'registration-form-from-scratch',
    provenance: { capabilities: ['field-types', 'publish-form', 'close-form', 'unlimited-responses'], lastVerified: null, author: 'tomer-gal', approvedBy: STANDING_APPROVAL.approval },
    youtubeId: 'SXrJUGl2I7Q',
    topic: 'forms',
    screenOnly: true,
    title: 'איך יוצרים טופס הרשמה דיגיטלי מאפס',
    posterAlt: { version: '4e0dbbe1', text: 'הכותרת "טופס הרשמה מאפס" לצד טופס עם השדות שם מלא, טלפון, אימייל ו"כמה משתתפים?"' },
    description: 'מתחילים מטופס ריק, נותנים לו שם, מוסיפים שדות של שם, טלפון, אימייל ומספר משתתפים, בודקים בתצוגת נייד ומפרסמים.',
    tags: ['איך יוצרים טופס דיגיטלי', 'טופס הרשמה', 'יצירת טופס מקוון', 'בניית טופס', 'Formy'],
    details: {
      heading: 'יש הגבלה על מספר השאלות או ההרשמות, ואיך סוגרים את ההרשמה?',
      paragraphs: [
        { text: 'נכון ל-2 בנובמבר 2026, במסלול החינמי טופס מפורסם יכול לכלול עד 30 שאלות. בלוקים של טקסט, תמונה, מפריד ומעבר עמוד לא נספרים, וטיוטה אפשר לשמור בכל אורך. מלייט ומעלה אין הגבלה על מספר השאלות, ובאף מסלול אין מכסה על מספר הטפסים או ההרשמות.' },
        { text: 'כדי לפרסם צריך כתובת מייל מאומתת. אפשר לבנות טפסים מיד אחרי ההרשמה ל-Formy, אבל עד שתאשרו את המייל, הטופס יישאר טיוטה.' },
        { text: 'כשהמקומות נגמרים, הטופס יכול להיסגר לבד: בהגדרות, בלשונית "אבטחה וגישה", תחת "זמינות ומכסות", קובעים "מגבלת מספר תגובות" או "תאריך סגירה". המגבלה סופרת הרשמות שנשלחו, לא את מספר המשתתפים שכל נרשם כתב. מה רואה מי שמגיע אחרי הסגירה, ולמה טופס עלול להיסגר מוקדם מהצפוי, מוסבר ב{link}.', link: { to: '/help/form-password-and-closing-date', label: 'מדריך לסגירת טופס בתאריך או אחרי מספר תגובות' } },
      ],
    },
    related: [
      { to: '/blog/how-to-create-a-form', label: 'מדריך: איך יוצרים טופס דיגיטלי' },
      { to: '/features/form-templates', label: 'תבניות טפסים' },
    ],
  },
  {
    slug: 'publish-and-share-form',
    provenance: { capabilities: ['publish-form', 'share-link', 'qr-code', 'embed-form'], lastVerified: null, author: 'tomer-gal', approvedBy: STANDING_APPROVAL.approval },
    youtubeId: 'YKLdJlb4W4c',
    topic: 'forms',
    screenOnly: true,
    title: 'איך משתפים טופס: קישור, קוד QR והטמעה באתר',
    posterAlt: { version: 'c5c043fe', text: 'הכותרת "קישור, QR והטמעה" לצד חלון "שיתוף הטופס", עם הקישור לטופס וקוד QR לסריקה' },
    description: 'אחרי שמפרסמים טופס: מעתיקים את הקישור הקבוע, פותחים קוד QR לשלט או לפלייר, ומעתיקים קוד הטמעה לאתר.',
    tags: ['שיתוף טופס', 'קוד QR לטופס', 'הטמעת טופס באתר', 'קישור לטופס', 'Formy'],
    details: {
      heading: 'מה כדאי לדעת לפני שמדפיסים קוד QR או מטמיעים באתר?',
      paragraphs: [
        { text: 'הכפתור "קוד QR" פותח חלון עם הקוד והכפתור "העתקת התמונה". התמונה, בשחור-לבן, מועתקת ללוח, ומשם מדביקים אותה בקובץ של השלט או הפלייר. אין הורדה כקובץ, אין לוגו בתוך הקוד ואין ספירה של סריקות.' },
        { text: 'הכפתור "חידוש הקישור" מחליף את כתובת הטופס, ואי אפשר לבטל את הפעולה. הקישור הישן, קוד QR שכבר הודפס וקוד הטמעה שכבר הודבק באתר יפסיקו לפתוח את הטופס, ולכן אחרי חידוש מדפיסים קוד חדש ומעדכנים את האתר.' },
        { text: 'הטמעה באתר זמינה בכל המסלולים, בכל אתר שמאפשר להדביק קוד HTML. הטמעה כחלון קופץ ("הטמעה כ-פופאפ") לא זמינה לטופס בסגנון "ממוקד", שמציג שאלה אחת בכל מסך. איפה מדביקים את הקוד ומה עושים כשהטופס לא מופיע מוסבר ב{link}.', link: { to: '/help/embed-form-on-website', label: 'מדריך להטמעת טופס באתר' } },
      ],
    },
    related: [
      { to: '/features/qr-code-forms', label: 'טפסים עם קוד QR' },
      { to: '/features/embed-forms', label: 'הטמעת טופס באתר' },
    ],
  },
  {
    slug: 'view-responses-download-pdf',
    provenance: { capabilities: ['responses-view', 'response-pdf', 'signature-field', 'responses-export', 'signing-certificate-and-evidence'], lastVerified: null, author: 'tomer-gal', approvedBy: STANDING_APPROVAL.approval },
    youtubeId: 'JXNx38XgbmY',
    topic: 'forms',
    screenOnly: true,
    title: 'איך רואים תשובות לטופס ומורידים PDF חתום',
    posterAlt: { version: '62b7a720', text: 'הכותרת "תשובות ו-PDF חתום" לצד חלון "ייצוא התגובה", שבו נבחר מסמך PDF מתוך כמה סוגי קבצים' },
    description: 'בלשונית התשובות רואים מי מילא את הטופס, פותחים תשובה עם החתימה ומורידים אותה כקובץ PDF בעברית.',
    tags: ['תשובות לטופס', 'PDF חתום', 'הורדת PDF', 'ייצוא תשובות', 'Formy'],
    details: {
      heading: 'אפשר להוריד את כל קובצי ה-PDF בבת אחת?',
      paragraphs: [
        { text: 'בלשונית "תגובות" לוחצים "ייצוא" ובוחרים "מסמכי PDF · קובץ ZIP". מקבלים קובץ ZIP עם PDF נפרד לכל תגובה, ולא PDF אחד מאוחד. הקובץ נבנה ברקע, עם פס התקדמות על המסך.' },
        { text: 'כדי שה-PDF ייווצר לבד עם כל תגובה: בעורך, ב"הגדרות", בלשונית "שליחה ותגובות", מפעילים בקטע "קובץ PDF של תגובות" את "יצירת PDF לכל תגובה". שם אפשר להוסיף גם "כפתור הורדה בעמוד התודה", כדי שמי שמילא יוריד עותק לעצמו.' },
        { text: 'ב-PDF של תגובה חתומה מצורפת "תעודת השלמת חתימה אלקטרונית", שמופעלת כברירת מחדל בטפסים חדשים, עם ראיות החתימה: זמן, כתובת IP, דפדפן ומכשיר, ההסכמה לחתימה וטביעת אצבע של הנתונים. אפשר לכבות אותה באותו קטע, והראיות נשארות שמורות בתגובה עצמה.' },
        { text: 'צריכים את כל התשובות בטבלה אחת? ב{link} מוסבר איך מייצאים לאקסל ופותחים נכון עברית, טלפונים ושעות.', link: { to: '/help/export-responses-to-excel', label: 'מדריך לייצוא תשובות לאקסל' } },
      ],
    },
    related: [
      { to: '/features/responses-and-exports', label: 'ניהול התגובות וייצוא לאקסל' },
      { to: '/features/pdf-export', label: 'הפקת PDF מתשובות' },
      { to: '/features/form-analytics', label: 'ניתוח תשובות' },
    ],
  },
  {
    slug: 'conditional-logic-show-hide-field',
    provenance: { capabilities: ['conditional-logic', 'templates'], lastVerified: null, author: 'tomer-gal', approvedBy: STANDING_APPROVAL.approval },
    youtubeId: 'yt5ZERnlkl0',
    topic: 'forms',
    screenOnly: true,
    title: 'לוגיקה מותנית בטופס: שאלה שמופיעה רק כשצריך',
    posterAlt: { version: 'abc662eb', text: 'הכותרת "לוגיקה מותנית" לצד עורך הטופס, עם תנאי שתלוי בתשובה לשאלה "האם לבקש שיחה פרטית עם המארגנים?"' },
    description: 'מוסיפים תנאי לשדה בהצהרת בריאות: השאלה על שעות נוחות לשיחה מוסתרת ממי שלא ביקש שיחה, ובודקים את זה בתצוגה המקדימה.',
    tags: ['לוגיקה מותנית', 'הסתרת שדה בטופס', 'טופס חכם', 'תנאים בטופס', 'Formy'],
    details: {
      heading: 'איך בודקים את כל התנאים, ומה קורה לתשובה של שאלה שהוסתרה?',
      paragraphs: [
        { text: 'לוגיקה מותנית כלולה בכל המסלולים, כולל החינמי. ברגע שיש בטופס כלל, בסרגל העליון של העורך מופיע הכפתור "בדיקת לוגיקה": כל הכללים במקום אחד, ו"מילוי לדוגמה" שבו עונים כמו ממלאים ורואים מיד אילו כללים מופעלים.' },
        { text: 'מי שענה על שאלה ואחר כך שינה תשובה קודמת כך שהשאלה הוסתרה, התשובה שלו לשאלה הזו לא נשמרת: היא לא מופיעה בתגובות, לא נספרת בחישובים ולא מודפסת ב-PDF. הכללים נבדקים שוב בשרת כשהטופס נשלח.' },
        { text: 'שאלה שצריכה להיות חובה רק כשהיא מופיעה מגדירים במצב "מוסתר", ובאותו כלל שמציג אותה מוסיפים גם "הפיכת השדה לחובה". עוד דוגמאות, כולל דילוג לעמוד אחר, ב{link}.', link: { to: '/help/add-conditional-logic', label: 'מדריך להוספת לוגיקה מותנית' } },
      ],
    },
    related: [
      { to: '/features/conditional-logic', label: 'לוגיקה מותנית בטפסים' },
      { to: '/templates/health-declaration-form-template', label: 'תבנית הצהרת בריאות' },
    ],
  },
  {
    slug: 'accessible-form-keyboard-check',
    provenance: { capabilities: ['accessibility-baseline', 'themes-and-branding'], lastVerified: null, author: 'tomer-gal', approvedBy: STANDING_APPROVAL.approval },
    youtubeId: 'FHQjCHHWegI',
    topic: 'forms',
    screenOnly: true,
    title: 'בדיקת נגישות לטופס לפני שמפרסמים',
    posterAlt: { version: '3546811f', text: 'הכותרת "בדיקת נגישות" לצד טופס אישור ביצוע עבודה, ששדות החובה שלא מולאו בו מסומנים באדום עם הודעת שגיאה' },
    description: 'שלוש בדיקות מהירות לפני פרסום: מעבר על הטופס עם מקלדת בלבד, קריאת הודעות השגיאה, וצפייה בטופס בטלפון.',
    tags: ['נגישות טפסים', 'טופס נגיש', 'בדיקת נגישות', 'ניווט במקלדת', 'Formy'],
    details: {
      heading: 'מה Formy עושה בעצמה, ומה נשאר לכם לבדוק?',
      paragraphs: [
        { text: 'בטופס בסגנון "קלאסי", שליחה עם שדות חסרים מעבירה את המיקוד לשדה הראשון שצריך לתקן. השדה מסומן כשגוי ומקושר להודעת השגיאה שלו, וקוראי מסך מקבלים הודעה כמו "2 שדות דורשים תיקון. הועברת לשדה הראשון."' },
        { text: 'אם הטקסט קטן מדי בטלפון, בלשונית "עיצוב" של העורך, בקבוצה "טקסט", בוחרים ב"גודל הטקסט" אחד מארבעה גדלים, מ"קטן" עד "גדול מאוד". כל הטקסט בטופס משתנה יחד: כותרות, שאלות והסברים.' },
        { text: 'מה ש-Formy בונה בעצמה, כמו תוויות לשדות, הודעות שגיאה בטקסט, ניווט במקלדת ומצבי מיקוד, הוא בסיס ולא אישור עמידה בתקן. התוויות וההסברים שכתבתם והצבעים שבחרתם הם חלק מהטופס, ולכן בודקים את הטופס הסופי, כמו בסרטון.' },
      ],
    },
    related: [
      { to: '/features/accessibility', label: 'נגישות בטפסים' },
      { to: '/accessibility-statement', label: 'הצהרת הנגישות של Formy' },
    ],
  },
  {
    slug: 'email-notification-new-response',
    provenance: { capabilities: ['email-notifications', 'response-pdf'], lastVerified: null, author: 'tomer-gal', approvedBy: STANDING_APPROVAL.approval },
    youtubeId: 'LhJ9P8RQsDI',
    topic: 'forms',
    screenOnly: true,
    title: 'איך מקבלים מייל על כל טופס שמולא',
    posterAlt: { version: '7b5c5534', text: 'הכותרת "מייל על כל טופס שמולא" לצד חלון "התראת אימייל", עם כתובת הנמען, שם השולח, הנושא ותוכן ההודעה' },
    description: 'בלשונית האינטגרציות מוסיפים התראת אימייל: הכתובת שלכם כבר מופיעה, הנושא והתוכן מוכנים מראש, ושומרים.',
    tags: ['התראה במייל', 'מייל על טופס חדש', 'התראות טופס', 'אינטגרציות', 'Formy'],
    details: {
      heading: 'אפשר לשלוח את ההתראה לעוד אנשים, או עותק למי שמילא?',
      paragraphs: [
        { text: 'במסלול החינמי ההתראה נשלחת רק לכתובת המייל שלכם. מלייט ומעלה אפשר לרשום ב"שליחה אל" כמה נמענים, כל אחד בשורה נפרדת או מופרדים בפסיקים, ולשלב כתובות קבועות עם שדות אימייל מהטופס.' },
        { text: 'כדי שמי שמילא יקבל עותק, בוחרים בעורך את שדה האימייל, ובהגדרות שלו, תחת "שליחת עותק מהטופס", לוחצים "הפעלת שליחת עותק". אחרי השליחה מגיע לכתובת שהוזנה בשדה עותק PDF של התגובה, כולל חתימות אם יש. גם זה מלייט ומעלה.' },
        { text: 'את ה-PDF אפשר לצרף גם להתראה שמגיעה אליכם, בכל המסלולים: בהגדרות הטופס, בלשונית "שליחה ותגובות", מפעילים "יצירת PDF לכל תגובה" ואז "צרפו את ה-PDF להתראות האימייל".' },
      ],
    },
    related: [
      { to: '/features/email-notifications', label: 'התראות במייל' },
      { to: '/features/responses-and-exports', label: 'כל התגובות בטבלה אחת וייצוא לאקסל' },
      { to: '/integrations', label: 'אינטגרציות' },
    ],
  },
]
