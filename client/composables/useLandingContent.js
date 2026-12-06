/**
 * useLandingContent — single source of truth for the v2.1 cinematic homepage.
 *
 * Each section is anchored to a real Formy capability, mapped to a real
 * destination, and stays free of fabricated business evidence (no fake
 * customer logos, no synthetic testimonials). Copy is Hebrew-first.
 *
 * Consumed by `pages/index.vue` and the `components/landing/*` components.
 *
 * Plan pricing deliberately does not live here. It is derived from the live
 * plan matrix by `usePricingTiers()` / `lib/billing/plan-marketing.js` and
 * rendered by `<PricingTiers>`, so the homepage, the pricing page and the
 * in-app upgrade modal cannot describe the same plan differently.
 */
export function useLandingContent() {
  // The hero's "how it reaches people, and where answers land" row. Every
  // item is a channel the product ships today: the share panel opens a
  // WhatsApp or email share of the form link (the owner sends it, not Formy),
  // every form has a QR code and an embed snippet, the email notification can
  // attach the submission PDF, and Google Sheets is a native integration. No
  // SMS or automated WhatsApp sending: those are not provisioned.
  const heroChannels = {
    send: [
      { key: 'whatsapp', icon: 'chat', label: 'קישור בוואטסאפ' },
      { key: 'email', icon: 'mail', label: 'מייל' },
      { key: 'qr', icon: 'qr', label: 'קוד QR' },
      { key: 'embed', icon: 'code', label: 'הטמעה באתר' },
    ],
    receive: [
      { key: 'pdf', icon: 'note', label: 'PDF במייל' },
      { key: 'sheets', icon: 'table', label: 'Google Sheets' },
    ],
  }

  // The capability strip under the hero. Real, shipped capabilities only.
  // `feature` names the plans.php boolean that gates one, so the strip can
  // name the lowest plan that has it from the live matrix instead of
  // hard-coding a tier. `cloudOnly` items hide on a closed self-hosted
  // instance: hosted AI allowances are a Formy Cloud service, and the homepage
  // already keeps the signing workflow pitch off self-hosted installs.
  const capabilityChips = [
    { key: 'ai', icon: 'sparkles', label: 'בונים טופס מתיאור במילים, עם AI', feature: 'ai_generation', cloudOnly: true, to: '/features/ai-form-builder' },
    { key: 'logic', icon: 'branch', label: 'שאלות שמופיעות לפי התשובה' },
    { key: 'calculations', icon: 'calculator', label: 'חישובים וסכומים אוטומטיים' },
    { key: 'validation', icon: 'validate', label: 'בדיקת תקינות לכל שדה' },
    { key: 'signing', icon: 'pen', label: 'סבב חתימות של כמה חותמים', feature: 'signing_flows', cloudOnly: true },
    { key: 'pdf', icon: 'note', label: 'PDF מסודר לכל הגשה' },
    { key: 'bulk', icon: 'send', label: 'שליחה לרשימת נמענים', feature: 'bulk_send' },
    { key: 'api', icon: 'webhook', label: 'Webhooks ו-API למפתחים' },
  ]

  // Pinned Scene A: a real field-assembly story, four progressive states.
  const buildPhases = [
    {
      key: 'drag',
      title: 'גוררים שדה',
      desc2: 'בנאי גרירה ויזואלי ליצירת טפסים דיגיטליים עם תצוגה חיה ושמירה אוטומטית לכל שינוי — בלי לטעון מחדש, בלי לאבד הקשר.',
      desc: 'מחולל טפסים בגרירה ויזואלית, עם תצוגה מקדימה למחשב, מובייל ו-PDF.',
      indicator: '',
    },
    {
      key: 'required',
      title: 'מגדירים כללים',
      desc: 'בדיקת תקינות לכל שדה: פורמט, הגבלת תווים, התניות, ביטויים רגולריים, חובה/לא חובה, ועוד.',
      indicator: '',
    },
    {
      key: 'logic',
      title: 'מוסיפים לוגיקה',
      desc: 'כללי הצגה, הסתרה ודילוג בין שדות, בדיקות תקינות מותאמות, ועוד.',
      indicator: '',
    },
    {
      key: 'preview',
      title: 'סיימנו — הטופס מוכן',
      desc: 'פרסמו טופס מקוון וזהו - סיימתם! הטופס נגיש מהנייד ותוכלו לשתף אותו דרך קישור, PDF, QR ועוד.',
      indicator: '',
    },
  ]

  // Capability proof modules — neutral, non-deceptive (per trust gate).
  const capabilities = [
    { key: 'signature', icon: 'pen', title: 'חתימה ותיעוד בטופס', desc: 'שדה חתימה וסבב משתתפים לפי ההגדרות והמסלול. קוד אימייל מאמת גישה לתיבה, לא זהות אזרחית; התיעוד אינו מבטיח תוקף משפטי.' },
    { key: 'logic', icon: 'branch', title: 'לוגיקה מותנית עמוקה', desc: 'הסתעפויות, חישובים ומסכי סיום דינמיים.' },
    { key: 'analytics', icon: 'chart', title: 'אנליטיקה לטופס', desc: 'ממסלול בייסיק: צפיות ותגובות לפי יום, שיעור השלמה, זמן השלמה ממוצע ופילוח לפי מקור, מכשיר, מדינה, דפדפן ומערכת הפעלה.' },
    { key: 'permissions', icon: 'shield', title: 'גישה לצוות', desc: 'בדקו אילו חברי צוות יכולים לצפות, לערוך ולייצא במסגרת המסלול וההרשאות שהגדרתם.' },
    { key: 'enterprise-readiness', icon: 'building', title: 'בדיקת התאמה לארגון', desc: 'דרישות אבטחה, הסכמי שירות ורכש דורשות בדיקה נפרדת לפני שימוש. אין כאן הבטחה ל-SSO זמין.' },
  ]

  // Landing FAQ — Hebrew Q&As that double as on-page conversion content
  // and as schema.org/FAQPage source material rendered into JSON-LD by
  // pages/index.vue. Per Google's structured-data policy the answers MUST
  // be visible on the page (not hidden in JSON-LD only), which is why
  // LandingFaq.vue renders them as a <details>/<summary> accordion. Keep
  // entries short, Hebrew-first, and grounded in real product behaviour
  // (no fabricated certifications or guarantees).
  const faq = [
    {
      // Brand-entity definition — doubles as the FAQPage answer Google + AI
      // engines (AI Overviews, ChatGPT, Perplexity) cite for "מה זה Formy",
      // and reinforces the brand name in BOTH writing systems on the home page
      // (a corroborating site-name source per Google's site-name guidance).
      key: 'what-is-formy',
      question: 'מה זה Formy (פורמי)?',
      answer: 'Formy (פורמי) היא פלטפורמה ישראלית לטפסים דיגיטליים עם חתימה דיגיטלית, בעברית מלאה ו-RTL — הלקוח ממלא וחותם מהנייד, ואתם מקבלים את ההגשה, PDF לתיעוד ואוטומציות. זו חלופה מקומית ל-Google Forms ול-Typeform לעסקים, עמותות ומוסדות בישראל, ואפשר להתחיל בחינם בלי כרטיס אשראי.',
    },
    {
      // Who is behind the service (helpful content WHO rows). Facts match
      // /about#team: founders, start date and operator.
      key: 'who',
      question: 'מי עומד מאחורי Formy?',
      answer: 'את Formy הקימו תומר גל ואדוה בר באפריל 2026, והיא נבנית היום בידי צוות קטן. השירות מופעל על ידי CodePal, עוסק מורשה בישראל. בעמוד האודות מרוכזות העובדות על השירות: מי מפעיל אותו, כמה הוא עולה, איפה נשמר המידע ואיך יוצרים קשר.',
      link: { to: '/about', label: 'אודות Formy' },
    },
    {
      key: 'free',
      question: 'האם אפשר להשתמש ב-Formy בחינם?',
      answer: 'כן. במסלול החינמי אפשר לבנות טפסים ולאסוף תגובות ללא חתימה ללא הגבלת כמות, בכפוף למגבלת השדות במסלול. אפשר גם לאסוף חתימות עד למכסה החודשית ולייצא הגשות ל-PDF. לא נדרש כרטיס אשראי ואין הגבלת זמן למסלול החינמי. להשוואת המכסות, היכולות וזמינותן בכל מסלול, בדקו את עמוד המחירים.',
    },
    {
      key: 'signature',
      question: 'האם החתימה הדיגיטלית קבילה משפטית בישראל?',
      answer: 'אפשר לאסוף חתימה בטופס ולשמור את התיעוד שנאסף בתהליך. קוד אימייל, אם הופעל, מאמת גישה לתיבה ולא זהות אזרחית. התיעוד אינו מבטיח קבילות משפטית או עמידה בדרישה של גוף מקבל; לפני שימוש במסמך משפטי, רפואי או לצורכי מס יש לבדוק את דרישות המסמך עם גורם מוסמך.',
      link: { to: '/blog/approved-vs-regular-digital-signature', label: 'ההבדל בין חתימה אלקטרונית רגילה למאושרת' },
    },
    {
      key: 'integrations',
      question: 'איך מקבלים תגובות לאימייל, Slack או Google Sheets?',
      answer: 'דרך לשונית האינטגרציות במסך ניהול הטופס: בוחרים יעד כמו אימייל, Google Sheets, Webhook או Slack (ממסלול בייסיק) ומגדירים את החיבור. לחיבור ל-Notion ולכלים נוספים אפשר להשתמש ב-Zapier, Make או בשותפי אוטומציה אחרים.',
    },
    {
      key: 'embed',
      question: 'האם אפשר לשלב טופס באתר Wix, WordPress או Shopify?',
      answer: 'כן. כל טופס מקבל קישור ציבורי, קוד embed (iframe או סקריפט) וקוד QR. הטמעה באתרי Wix, WordPress, Shopify, Webflow או כל אתר HTML היא העתקה והדבקה. הטופס נטען בתוך מסגרת iframe עם העיצוב שהגדרתם לו ב-Formy, לא עם העיצוב של האתר המארח, וקוד ההטמעה המלא מתאים את גובה המסגרת לטופס (ב-Wix קובעים את הגובה בעורך).',
      link: { to: '/features/embed-forms', label: 'איך מטמיעים טופס באתר' },
    },
    {
      key: 'security',
      question: 'איפה נשמר המידע ואיך הוא מאובטח?',
      answer: 'התשובות והקבצים נשמרים בענן Amazon Web Services, באזור us-east-1 בארצות הברית; אין כרגע אפשרות לבחור אחסון בישראל או באיחוד האירופי. התעבורה בין הדפדפן ל-Formy מוצפנת ב-TLS 1.2 ומעלה, והמידע מוצפן גם באחסון. אין כאן אישור לתקן אבטחה מסוים, ולפני איסוף מידע רגיש כדאי לבדוק שהתצורה מתאימה לדרישות הארגון. מחיקה אוטומטית דורשת הפעלה לטופס ואינה חלה על הגשות חתומות או על הגשות אחרות המוחרגות ממנה. משתמש מורשה יכול למחוק ידנית; עותקים שהורדו או נשלחו דורשים טיפול נפרד.',
      link: { to: '/security-policy', label: 'מדיניות האבטחה' },
    },
    // {
    //   key: 'payments',
    //   question: 'האם אפשר לחבר סליקה (Stripe / Paddle / iCount)?',
    //   answer: 'כן. שדה התשלום בטופס מתחבר ישירות ל-Stripe ו-Paddle, ו-Webhook ייעודי מאפשר חיבור ל-iCount, GreenInvoice או כל ספק סליקה ישראלי אחר. החיוב מתבצע בזמן שליחת הטופס, וקבלה נשלחת אוטומטית ללקוח באימייל.',
    // },
  ]

  return {
    heroChannels,
    capabilityChips,
    buildPhases,
    capabilities,
    faq,
  }
}
