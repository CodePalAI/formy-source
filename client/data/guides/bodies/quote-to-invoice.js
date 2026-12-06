/**
 * /guides/quote-to-invoice: a service job from the price quote to the tax
 * invoice: the customer approves or signs the quote by link, signs a work
 * completion confirmation at the end of the job, and Morning issues the tax
 * invoice from that confirmation.
 *
 * Sources, checked 2026-10-17 against production version 22b720cfb
 * (/api/content/feature-flags: integrations.morning true, payments.enabled
 * false) and the code:
 * - the quote side: client/data/seo/quote-acceptance.js and the manifest entry
 *   quote-acceptance (approval never counts, a signature counts once, the
 *   customer sees the saved quote read-only, the written validity date does
 *   not close the link); price-quote-form-template.json (computed VAT and
 *   total, required customer email, wording in locked multi-line fields);
 * - Morning: api/app/Listeners/Forms/IssueMorningDocuments.php (issues on
 *   FormSubmitted, never after a signing round), config/morning.php
 *   (document types 10, 300 and 305), the manifest entry morning-invoices,
 *   docs/morning-integration-admin-guide-he.md (no receipts, one income line,
 *   a document Formy cannot edit or delete), MorningIntegration.vue and
 *   components/morning/MorningConnectFlow.vue (the approval-email connection flow),
 *   MorningAllocation.php and MorningIssuanceHistory.vue (the allocation
 *   number Morning reports); plan feature morning_integration, Formy Basic and up;
 * - the completion side: work-completion-confirmation-form-template (the
 *   customer's required signature, the amount as an optional text field, no
 *   email field); a submitted response with a signature counts once;
 * - payments are switched off on formy.co.il (capability directory row
 *   no-payments); redirect after submission is Lite and up.
 * Official and vendor sources (read 2026-10-17): the VAT Law on Nevo, text
 * current to 13-07-2026, s.38(א1) (input VAT on a tax invoice above ₪5,000
 * before VAT needs an allocation number); Sefer HaChukim 3384 of 27.3.2025
 * (₪10,000 until 31.5.2026); the Contracts (General Part) Law, 1973, ss.1 and
 * 11 (gazette PDF); Morning's help center on Quote Plus, follow-up documents
 * and the Tax Authority connection.
 * Re-read on 2026-11-06 for the YMYL registry (client/data/seo/ymyl-sources.js
 * and docs/seo/decision-log/2026-11-06-helpful-content-quotes-invoices-and-suppliers.md):
 * the VAT Law on Nevo (the same text, current to 13-07-2026); Sefer HaChukim
 * 3384, whose s.17 amends s.38 of the 2023 Economic Efficiency Law (it is the
 * 2025 budget law, not a law named for the VAT Law, so its label was
 * corrected); the Contracts Law as published, whose ss.1, 2 and 11 read the
 * same in Nevo's consolidated text of 07-01-2026; Morning's help center on
 * Quote Plus and the Tax Authority connection, and its price list. No claim
 * changed. The product claims keep their check of 2026-10-17.
 * Brief and claims ledger: docs/seo/briefs/guides/_batch-2026-10-17.md.
 * Updated on 2026-10-19: Morning's production partner code was deployed on
 * 2026-10-18 and MORNING_PARTNER_CUSTOMERS_ENABLED=true from 2026-10-19, so
 * customers can connect by approval email from Morning. Morning price-list details read on 2026-10-18.
 * Updated on 2026-11-07 (docs/seo/decision-log/2026-11-07-helpful-content-a8-follow-ups.md):
 * Morning's own pages, read that day, back what the guide says Morning does
 * (a deal invoice asks for payment and Morning recommends a tax invoice-receipt
 * once it's paid; an issued document doesn't change and a tax invoice is
 * cancelled with a credit invoice; a follow-up of the same amount closes its
 * source). They're listed under `productSources`, apart from the official
 * sources. The documents Formy issues are no longer said to count toward
 * Morning's monthly allowance: no page of Morning's says so for API documents.
 * The Contracts Law's ss.8 and 9 (the acceptance period, acceptance after
 * expiry) and the Electronic Signature Law's s.1 (approved signature) join the
 * sources.
 */

import { HELP_PLAN_NAMES, formatCount, includedCell, planRows } from '../../../lib/help/plans.js'

const signed = (tier, key) => {
  const limit = tier.limits.signed_submissions_limit
  if (limit === null) return 'ללא הגבלה'
  return key === 'free' ? `${formatCount(limit)} בחודש קלנדרי` : `${formatCount(limit)} בחודש`
}
const morning = (tier) => (tier.features.morning_integration === true ? 'כלול' : 'לא כלול')
const price = (tier) => {
  const { monthly, yearly } = tier.price
  if (monthly === null || monthly === undefined) return 'לפי הצעת מחיר'
  if (monthly === 0) return '₪0'
  return `₪${formatCount(monthly)} לחודש, או ₪${formatCount(yearly)} לחודש בחיוב שנתי`
}

export default {
  answer: [
    'ב-Formy הדרך מהצעת מחיר לחשבונית עוברת בשני טפסים. העסק ממלא הצעת מחיר שמחשבת מע״מ, והלקוח מאשר או חותם עליה בקישור אישי. בסוף העבודה הלקוח חותם על אישור ביצוע בטלפון של בעל המקצוע, ומהאישור הזה מפיקים חשבונית מס ב-Morning (חשבונית ירוקה). ב-Formy מחברים חשבון Morning קיים ממסלול Basic של Formy, ואז החיבור מפיק אותה אוטומטית מאישור הביצוע.',
    'Morning מפיקה את המסמך ברגע שהטופס שאליו היא מחוברת נשלח, ולא מחכה לחתימה בסבב חתימות. לכן מחברים אותה לאישור הביצוע, שהלקוח חותם עליו לפני השליחה, ולא להצעת המחיר. Formy לא גובה תשלום, כי רכיב התשלום בטופס כבוי ב-formy.co.il, ולא מפיקה קבלות.',
  ],
  facts: [
    { term: 'הלקוח', detail: 'מאשר את ההצעה בקישור, וחותם על אישור הביצוע בסיום. בלי חשבון ובלי אפליקציה.' },
    { term: 'החשבונית', detail: 'ב-Morning, מאישור הביצוע. החיבור האוטומטי כלול ממסלול Basic של Formy, אחרי שמנהל סביבת העבודה מחבר חשבון Morning קיים באישור מייל מ-Morning.' },
    { term: 'עלות ב-Free', detail: 'אישור הצעה לא נספר. אישור ביצוע חתום הוא אחד מ-5 המסמכים בחודש.' },
    { term: 'מ-Lite', detail: 'תמונות מהעבודה, עותק PDF ללקוח והפניה לעמוד תשלום אחרי השליחה.' },
    { term: 'לא כלול', detail: 'גבייה בטופס, קבלות, ועריכה או ביטול של חשבונית שהופקה.' },
  ],
  chain: {
    title: 'התהליך במבט אחד',
    intro: 'שני טפסים, ואחריהם Morning. הטבלה מראה מה קורה בכל שלב, ומה קורה אוטומטית ומה לא:',
    table: {
      caption: 'מהצעת מחיר לחשבונית ב-Formy: מי פועל, מה קורה ובאיזה מסלול',
      headers: ['שלב', 'מי פועל', 'מה קורה ב-Formy', 'מסלול'],
      rows: [
        ['הצעת המחיר', 'העסק', 'ממלא את טופס ההצעה. המע״מ והסכום לתשלום מחושבים בזמן ההקלדה', 'כל המסלולים'],
        ['החלטת הלקוח', 'הלקוח', 'מקבל מייל עם קישור אישי, רואה את ההצעה לקריאה בלבד, ומאשר, חותם, מחזיר לתיקון או דוחה', 'כל המסלולים. אישור לא נספר, חתימה נספרת פעם אחת'],
        ['ביצוע העבודה', 'העסק', 'מחוץ ל-Formy. Formy לא מנהלת לוח זמנים או משימות', 'לא רלוונטי'],
        ['אישור ביצוע', 'הלקוח, בטלפון של בעל המקצוע', 'קורא את תיאור העבודה והסכום, בוחר אם העבודה בוצעה לשביעות רצונו, וחותם', 'כל המסלולים. מסמך חתום אחד'],
        ['חשבונית מס', 'Morning', 'מפיקה חשבונית מס ממה שנשלח באישור הביצוע, לפי ההגדרות שקבעתם', `${HELP_PLAN_NAMES.basic} ומעלה של Formy`],
        ['תשלום וקבלה', 'הלקוח והעסק', 'מחוץ ל-Formy: בעמוד התשלום שלכם, ובמערכת החשבונות', 'לא רלוונטי'],
      ],
    },
    figure: 'quoteCustomerPhone',
  },
  before: {
    title: 'לפני שמתחילים: שלוש עובדות שמשנות את הסדר',
    paragraphs: [
      `שלוש עובדות קובעות איך בונים את התהליך. הראשונה היא של Formy: חיבור Morning (מ-${HELP_PLAN_NAMES.basic} של Formy) רץ כשנשלחת תגובה בטופס שהוא מחובר אליו, ולא כשהלקוח מסיים לחתום בסבב. השתיים האחרות הן של הדין: מתי חשבונית צריכה מספר הקצאה, ומתי הצעה שהלקוח אישר נעשית חוזה.`,
    ],
    list: [
      'חיבור Morning לא ממתין לסבב חתימות ולא בודק שהתקבל תשלום. אם מחברים אותו לטופס הצעת המחיר, המסמך יוצא כבר כשהעסק שומר את ההצעה, לפני שהלקוח החליט. לכן החשבונית יוצאת מאישור הביצוע, שהלקוח חותם עליו בתוך הטופס לפני השליחה.',
      'מספר הקצאה: מאז 1 ביוני 2026, עסק שקונה מכם יכול לנכות מע״מ תשומות מחשבונית מס שסכומה לפני מע״מ עולה על 5,000 ₪ רק אם יש בה מספר הקצאה מרשות המסים. Morning מבקשת את המספר אוטומטית, אחרי שמחברים אותה לחשבון שלכם ברשות המסים, ו-Formy מציגה אותו בהיסטוריית ההפקות כש-Morning מדווחת עליו.',
      'חוק החוזים: חוזה נכרת בדרך של הצעה וקיבול, והצעה צריכה להיות מסוימת ולהעיד על גמירת דעת. קיבול שיש בו תוספת, הגבלה או שינוי נחשב להצעה חדשה. לכן כדאי שבהצעה יהיו כל התנאים, ותאריך תוקף. אם ההצעה חשובה במיוחד, בדקו את הנוסח עם עורך דין.',
    ],
  },
  stagesTitle: 'שלב אחר שלב',
  stages: [
    {
      id: 'quote',
      title: 'מכינים את טופס הצעת המחיר',
      summary: 'תבנית הצעת המחיר כבר מחשבת את המע״מ ואת הסכום לתשלום לפי סוג הלקוח, ושדה המייל של הלקוח בה הוא חובה. ממלאים טופס אחד לכל הצעה.',
      steps: [
        'פותחים את [תבנית הצעת המחיר](/templates/price-quote-form-template) ומשתמשים בה. ממלאים בה פעם אחת את פרטי העסק ואת התנאים הקבועים.',
        `למספור אוטומטי של ההצעות (מ-${HELP_PLAN_NAMES.lite}) מפעילים בשדה מספר ההצעה [[editor.field_options.generates_auto_increment_id]]. השדה יוסתר ויתמלא במספר עולה בכל הצעה.`,
        `צריכים כמה שורות בהצעה, כמו מוצרים או שלבי עבודה? [[block.repeater]] עם [[block.computed]] לסיכום זמינים ממסלול ${HELP_PLAN_NAMES.basic} של Formy.`,
        'כל תנאי שהלקוח צריך לראות כותבים בשדה, לא בבלוק טקסט: הלקוח רואה בעמוד ההחלטה את השדות שמולאו. בתבנית, התנאים הנוספים והפסקה על השימוש בפרטים כבר כתובים בשדות.',
      ],
      figures: ['calcRespondent'],
      help: '/help/add-calculated-field',
    },
    {
      id: 'decision',
      title: 'הלקוח מאשר או חותם על ההצעה בקישור אישי',
      summary: 'סבב חתימות שולח כל הצעה שנשמרה למייל של הלקוח. בשלב הלקוח בוחרים אם הוא מאשר בלבד, וזה לא נספר במכסה, או חותם, וזה נספר כמסמך חתום אחד.',
      steps: [
        'בהגדרות הטופס, בלשונית [[editor.settings_modal.submission]], בקטע [[editor.signing.title]], מפעילים [[editor.signing.enable]] ולוחצים [[editor.signing.add_step]].',
        'קוראים לשלב הלקוח, ב[[editor.signing.step_action]] בוחרים [[editor.signing.action_approve]] או [[editor.signing.action_sign]], וב[[editor.signing.recipient_source]] בוחרים [[editor.signing.mode_from_field]] ואת שדה המייל של הלקוח. שומרים ב[[editor.signing.save]].',
        'ממלאים הצעה ולוחצים על כפתור השמירה של הטופס. הלקוח מקבל מייל עם קישור, רואה את כל מה שמולא, כולל המע״מ והסכום, ולא יכול לשנות סכומים.',
        'הלקוח לוחץ [[signing.cta_approve]], או חותם ולוחץ [[signing.cta_sign]]. הוא יכול גם לבקש [[signing.cta_changes]] או ללחוץ [[signing.cta_decline]].',
      ],
      notes: [
        'תאריך התוקף שכתוב בהצעה לא סוגר את הקישור. הקישור תקף 14 ימים כברירת מחדל, ואפשר לשנות את זה בשלב, ב[[editor.signing.expiry_hours]]. מי שלא החליט מקבל תזכורת אוטומטית כל 72 שעות, עד שלוש.',
        'כשהלקוח מבקש [[signing.cta_changes]], השלב לא הושלם: ההצעה חוזרת אליכם, מתקנים ושולחים מחדש.',
      ],
      figures: ['quoteRound'],
      help: '/help/signing-round-signer-order',
    },
    {
      id: 'completion',
      title: 'בסיום העבודה, הלקוח חותם על אישור ביצוע',
      summary: 'תבנית אישור הביצוע בנויה לטלפון של בעל המקצוע: תיאור העבודה, הסכום, שאלה אם העבודה בוצעה לשביעות רצון הלקוח, ושדה חובה לחתימת הלקוח. שולחים לעצמכם קישור לכל עבודה, עם הפרטים שלה כבר בפנים.',
      steps: [
        'פותחים את [תבנית אישור ביצוע העבודה](/templates/work-completion-confirmation-form-template) ומשתמשים בה.',
        'מוסיפים שדה [[block.email]] למייל הלקוח ומסמנים אותו [[editor.field_state.required]]. Morning מזהה את הלקוח לפי המייל.',
        'את שדה הסכום בתבנית, שהוא שדה טקסט, מחליפים בשדה [[block.number]], כדי ש-Morning תוכל לקרוא אותו כסכום.',
        'לכל עבודה יוצרים ב[[forms.share.url_prefill.cta]] קישור שבו שם הלקוח, המייל, תיאור העבודה והסכום כבר כתובים ונעולים ([[editor.field_state.disabled]]).',
        'בסיום העבודה פותחים את הקישור בטלפון ונותנים ללקוח לקרוא ולחתום. אם צריך, מצרפים תמונות מהעבודה בשדה [[block.files]] (מ-' + HELP_PLAN_NAMES.lite + ').',
      ],
      notes: [
        'כל אישור ביצוע חתום נספר כמסמך חתום אחד. אם בשלב ההחלטה על ההצעה בחרתם [[editor.signing.action_approve]], עבודה שלמה היא מסמך חתום אחד בלבד.',
        'הלקוח יכול לקבל PDF של האישור עם החתימה שלו: [[editor.field_panel.submission_copy.title]] בשדה המייל שלו שולחת לו עותק אחרי השליחה (מ-' + HELP_PLAN_NAMES.lite + ').',
      ],
      figures: ['formSigned'],
      help: '/help/personal-prefilled-link',
    },
    {
      id: 'invoice',
      title: `חשבונית מס ב-Morning מאישור הביצוע (מ-${HELP_PLAN_NAMES.basic} של Formy)`,
      summary: 'מחברים את טופס אישור הביצוע ל-Morning ובוחרים חשבונית מס. מאותו רגע כל אישור ביצוע שנשלח ועומד בתנאים שקבעתם מפיק חשבונית אמיתית ב-Morning, עם פרטי הלקוח והסכום מהטופס.',
      steps: [
        'בלשונית [[forms.show.nav.integrations]] לוחצים [[forms.integrations.add_button]] ובוחרים [[ui:integrations.morning]], בקבוצה [[ui:integrations.accounting]].',
        'בחלק [[ui:morning.connection]] בוחרים חשבון Morning. אם עוד אין חיבור, מנהל סביבת העבודה מזין את המייל שאיתו נכנסים ל-Morning, מאשר את המייל מ-Morning, ואז בוחר את החשבון בטופס. בלי חשבון Morning מחובר אי אפשר לשמור את החיבור בטופס, ולכן שום מסמך לא מופק.',
        'ב[[ui:morning.document_type]] בוחרים [[ui:morning.type_tax_invoice]]. אם מבקשים מהלקוח לשלם לפני שמפיקים חשבונית מס, Morning ממליצה לעבוד עם [[ui:morning.type_deal]], ולהפיק ב-Morning חשבונית מס-קבלה כשהתשלום מתקבל. את טיפול המע״מ קובעים לפי רואה החשבון.',
        'ממפים את מייל הלקוח ואת שמו, ואת שורת ההכנסה: התיאור מתיאור העבודה, כמות 1, והמחיר משדה הסכום.',
        'ב[[integrations.logic.title]] אפשר להגביל את החיבור, למשל רק כשהלקוח ענה שהעבודה בוצעה לשביעות רצונו.',
        'בודקים ב[[ui:morning.preview]] מול תגובה לדוגמה, ורק אז מפעילים. ההפעלה מציגה את האזהרה [[ui:morning.activation_warning]].',
      ],
      notes: [
        'Formy לא יכולה לערוך או למחוק מסמך שהופק ב-Morning, וגם ב-Morning מסמך שהופק לא משתנה: חשבונית מס שגויה מבטלים בחשבונית זיכוי, ומפיקים חדשה במקומה. מחליטים על כך עם רואה החשבון.',
        'החיבור מפיק שורת הכנסה אחת. קבלות וחשבוניות מס-קבלה לא נתמכות, כי Formy לא יודעת מהטופס שהכסף התקבל. את הקבלה מפיקים ב-Morning, מתוך החשבונית.',
        '[[ui:morning.send_email]] כבוי כברירת מחדל. כשמפעילים אותו, Morning שולחת את המסמך ללקוח.',
      ],
      figures: ['integrationsCatalog'],
    },
    {
      id: 'payment',
      title: 'תשלום: מחוץ לטופס',
      summary: `Formy לא גובה תשלום, ורכיב התשלום בטופס כבוי ב-formy.co.il. ממסלול ${HELP_PLAN_NAMES.lite} אפשר להפנות את הלקוח, מיד אחרי שהוא חותם על אישור הביצוע, לעמוד התשלום של העסק.`,
      steps: [
        `בהגדרות הטופס, בלשונית [[editor.settings_modal.submission]], בוחרים [[editor.form_settings.submission.redirect]] וכותבים ב[[editor.form_settings.submission.redirect_url]] את הקישור לעמוד התשלום שלכם (מ-${HELP_PLAN_NAMES.lite}).`,
        'כשהתשלום מתקבל, מפיקים קבלה ב-Morning או במערכת החשבונות שלכם. ב-Morning, מסמך המשך בסכום זהה סוגר אוטומטית את המסמך שממנו הופק.',
      ],
    },
  ],
  where: {
    title: 'מה נשמר איפה',
    intro: `כל שלב משאיר רשומה במקום אחר. כך זה נראה כשאישור הביצוע מחובר ל-Morning (מ-${HELP_PLAN_NAMES.basic} של Formy):`,
    table: {
      caption: 'איפה נשמר כל מסמך בתהליך מהצעת מחיר לחשבונית',
      headers: ['מה', 'ב-Formy', 'אצל הלקוח', 'ב-Morning'],
      rows: [
        ['הצעת המחיר והחלטת הלקוח', 'בתגובה של טופס ההצעה, עם [[signing.timeline.title]] ו-PDF שבסופו ההחלטה', 'הקישור שקיבל, והמייל שהסבב הושלם כשחתם או אישר', 'לא, אלא אם חיברתם את Morning גם לטופס ההצעה'],
        ['אישור הביצוע החתום', 'בתגובה של טופס האישור, עם PDF ותעודת השלמה', `PDF במייל, אם הפעלתם [[editor.field_panel.submission_copy.title]] (מ-${HELP_PLAN_NAMES.lite})`, 'לא'],
        ['תמונות מהעבודה', 'בתגובה, ובייצוא [[editor.export.formats.attachments_zip]]', 'בתוך ה-PDF', 'לא'],
        ['חשבונית המס', 'בהיסטוריית ההפקות של החיבור: מצב ההפקה, קישור למסמך ומספר ההקצאה כש-Morning מדווחת עליו', `במייל מ-Morning, אם הפעלתם [[ui:morning.send_email]]`, 'כן, כמסמך חשבונאי'],
        ['התשלום והקבלה', 'לא', 'בעמוד התשלום שלכם', 'אם מפיקים בה את הקבלה'],
      ],
    },
  },
  plans: {
    title: 'מסלולים ועלות: כמה עבודות בחודש',
    intro: `אישור של הצעה לא נספר במכסה בשום מסלול. מה שנספר הוא מסמך חתום: אישור ביצוע חתום, והצעה אם בחרתם שהלקוח חותם עליה. כשהלקוח מאשר את ההצעה וחותם רק על אישור הביצוע, ב-${HELP_PLAN_NAMES.free} אפשר עד 5 עבודות בחודש. החיבור ל-Morning, שיפיק את החשבונית, כלול ממסלול ${HELP_PLAN_NAMES.basic} של Formy.`,
    table: {
      caption: 'מהצעת מחיר לחשבונית לפי מסלול, לפי טבלת המסלולים של Formy',
      headers: ['מסלול', 'מסמכים חתומים', 'חשבונית ב-Morning', 'עותק PDF ללקוח', 'תמונות', 'מחיר'],
      rows: planRows([
        signed,
        morning,
        includedCell('email_advanced_recipients'),
        includedCell('file_upload'),
        price,
      ]),
    },
    notes: [
      'החיבור דורש חשבון Morning קיים במסלול בתשלום, והמחיר של Morning נפרד מהמחיר של Formy. חיבור דרך Formy עובד גם במסלול Basic של Morning, ו-Morning ממליצה על Best. כל מסמך ש-Formy מפיקה נוצר בחשבון ה-Morning שלכם, ומחירון Morning קובע כמה מסמכים כל מסלול מאפשר להפיק בחודש. לפי עמוד המחירים של Morning (נקרא ב-6 בנובמבר 2026), Basic כולל עד 20 מסמכים בחודש קלנדרי בחיוב שנתי בלבד; Best מסומן שם ״המומלץ ביותר״ וכולל עד 50 מסמכים בחודש; בשניהם מסמך נוסף עולה ₪1 לפני מע״מ.',
      `תקופת הניסיון של 14 יום היא במסלול ${HELP_PLAN_NAMES.basic} של Formy. החיבור ל-Morning כלול בו, אבל עדיין צריך חשבון Morning קיים במסלול בתשלום.`,
    ],
  },
  cannotTitle: 'מה התהליך הזה לא עושה',
  cannot: [
    'לא מפיק חשבונית כשהלקוח חותם על ההצעה. חיבור Morning רץ רק כשנשלחת תגובה בטופס שהוא מחובר אליו.',
    'לא גובה תשלום בטופס. רכיב התשלום כבוי ב-formy.co.il.',
    'לא מפיק קבלות או חשבוניות מס-קבלה, ולא מאמת שהתקבל תשלום.',
    'לא עורך, מבטל או מזכה חשבונית שהופקה ב-Morning.',
    'לא מפיק כמה שורות הכנסה בחשבונית אחת. החיבור תומך בשורה אחת.',
    'לא מנהל לוח זמנים, משימות או מלאי לעבודה עצמה.',
    'לא מבקש בעצמו מספר הקצאה מרשות המסים. את זה עושה Morning, כשהיא מחוברת לרשות המסים.',
    'לא מספק חתימה אלקטרונית מאושרת, כלומר חתימה מאובטחת שגורם מאשר הנפיק לה תעודה אלקטרונית מאושרת. החתימה ב-Formy היא חתימה אלקטרונית רגילה, עם תיעוד ראיות. [ההבדל בין סוגי החתימה](/blog/approved-vs-regular-digital-signature).',
  ],
  templatesIntro: 'כל תבנית נפתחת בתצוגה מקדימה, ואפשר להעתיק אותה לחשבון ולשנות בה כל שדה. מה שכתוב ליד כל תבנית נבדק מול הטופס שלה.',
  templates: [
    { slug: 'price-quote-form-template', title: 'הצעת מחיר', role: 'פרטי העסק והלקוח, סוג הלקוח, מחיר, מע״מ וסכום לתשלום שמחושבים לבד, תוקף ההצעה ותנאים. בלי חתימה ובלי סבב: את שלב הלקוח מוסיפים.' },
    { slug: 'work-completion-confirmation-form-template', title: 'אישור ביצוע עבודה', role: 'תיאור העבודה, סכום לתשלום כשדה טקסט, שביעות רצון ושדה חובה לחתימת הלקוח. אין בה שדה מייל.' },
    { slug: 'service-work-order-form-template', title: 'הזמנת עבודה לצוות השירות', role: 'טופס פנימי לצוות: היקף העבודה, כתובת, דחיפות, שיוך ומוכנות, קבצים וחתימת מנפיק ההזמנה.' },
    { slug: 'product-inquiry-and-quote-request-form-template', title: 'בירור מוצר ובקשת הצעת מחיר', role: 'הצד של הלקוח: מה הוא מחפש, כמויות ותקציב, לפני שמכינים לו הצעה.' },
  ],
  faq: [
    {
      question: 'Formy מפיקה חשבונית כשהלקוח מאשר את הצעת המחיר?',
      answer: 'לא. חיבור Morning מפיק מסמך כשנשלחת תגובה בטופס שהוא מחובר אליו, ולא מחכה להחלטת הלקוח בסבב חתימות. לכן מחברים את Morning לאישור הביצוע, שהלקוח חותם עליו בתוך הטופס, והחשבונית יוצאת כשהאישור נשלח. אחרי שחיברתם חשבון Morning (החיבור כלול ממסלול Basic של Formy), המסמך מופק אוטומטית לפי ההגדרות.',
    },
    {
      question: 'אפשר לחבר את Morning ישר לטופס הצעת המחיר?',
      answer: 'כן, ממסלול Basic של Formy, אבל אז המסמך ייצא כבר כשהעסק שומר את ההצעה, לפני שהלקוח החליט. לכן בטופס ההצעה בוחרים במסמך מסוג הצעת מחיר, שהוא לא חשבונית מס.',
    },
    {
      question: 'החיבור ל-Morning זמין לכל מי שמשלם על Formy?',
      answer: 'החיבור כלול ממסלול Basic של Formy. כדי להשתמש בו צריך גם חשבון Morning קיים במסלול בתשלום: מנהל סביבת העבודה מזין את המייל שאיתו נכנסים ל-Morning, מאשר את המייל מ-Morning, ואז אפשר לבחור את החשבון בכרטיס מורנינג בטופס.',
    },
    {
      question: 'מה עם מספר הקצאה בחשבונית?',
      answer: 'מאז 1 ביוני 2026, עסק שקונה מכם יכול לנכות מע״מ מחשבונית מס שסכומה לפני מע״מ עולה על 5,000 ₪ רק אם יש בה מספר הקצאה. Morning מבקשת אותו אוטומטית אחרי שמחברים אותה לרשות המסים, ו-Formy מציגה את המספר בהיסטוריית ההפקות של חיבור Morning (ממסלול Basic של Formy) כש-Morning מדווחת עליו. ההרשאה ברשות המסים תקפה ל-3 חודשים, ואז צריך לחדש אותה.',
    },
    {
      question: 'הלקוח יכול לשלם בתוך הטופס?',
      answer: 'לא. רכיב התשלום בטופס כבוי ב-formy.co.il. ממסלול Lite אפשר להפנות את הלקוח לעמוד התשלום שלכם מיד אחרי שהוא שולח את אישור הביצוע.',
    },
    {
      question: 'הצעת מחיר שהלקוח אישר מחייבת?',
      answer: 'לפי חוק החוזים, חוזה נכרת בדרך של הצעה וקיבול, וקיבול עם שינוי, או קיבול אחרי שההצעה פקעה, נחשב להצעה חדשה. אפשר לקבל הצעה רק בתוך התקופה שנקבעה בה, ואם לא נקבעה תקופה, תוך זמן סביר. הצעה מסוימת שהלקוח אישר בתוך התקופה הזאת יכולה להיות חוזה, אבל זה תלוי בנוסח ובנסיבות. Formy שומרת את ההחלטה עם התאריך והשעה, ולא נותנת חוות דעת משפטית.',
    },
    {
      question: 'מה ההבדל בין אישור לחתימה של הלקוח על ההצעה?',
      answer: 'שתיהן החלטה של הלקוח בקישור האישי שלו. אישור לא נספר במכסת המסמכים החתומים בשום מסלול. חתימה נספרת כמסמך חתום אחד להצעה, גם כשחותמים עליה כמה אנשים.',
    },
    {
      question: 'הלקוח רוצה לשנות משהו בהצעה. מה עושים?',
      answer: 'אם השלב מאפשר, הלקוח לוחץ "החזרה לתיקון" וכותב הערה. ההצעה חוזרת אליכם, ואת התיקון שולחים מחדש מחלון סבב החתימות של התגובה.',
    },
    {
      question: 'Formy יכולה להפיק קבלה?',
      answer: 'לא. החיבור ל-Morning, ממסלול Basic של Formy, מפיק הצעת מחיר, חשבון עסקה או חשבונית מס, ולא קבלה או חשבונית מס-קבלה, כי Formy לא יודעת מהטופס שהכסף התקבל. את הקבלה מפיקים ב-Morning, מתוך החשבונית.',
    },
    {
      question: 'הופקה חשבונית שגויה. אפשר לבטל אותה מ-Formy?',
      answer: 'לא. Formy לא יכולה לערוך או למחוק מסמך שהופק ב-Morning. ב-Morning חשבונית מס מבטלים בחשבונית זיכוי, ומחליטים על כך עם רואה החשבון.',
    },
    {
      question: 'מתי עדיף להשתמש בהצעת מחיר פלוס של Morning?',
      answer: 'כשכל ההצעות כבר נעשות ב-Morning ואתם רוצים שהלקוח יאשר ויחתום שם. לפי מרכז העזרה של Morning, השירות עולה 20 ₪ לחודש לפני מע״מ, במסלול Basic ומעלה שלה. Formy מתאימה כשההצעה היא טופס בעברית עם חישוב, כשצריך שלבים לפני הלקוח או אחריו, או כשאישור ביצוע חתום בשטח הוא הבסיס לחשבונית.',
    },
  ],
  sources: [
    { label: 'חוק מס ערך מוסף, התשל"ו-1975, סעיף 38(א1)', url: 'https://www.nevo.co.il/law_html/law00/72813.htm', note: 'נוסח החוק בנבו, עדכני ל-13 ביולי 2026: מספר הקצאה בחשבונית מס מעל 5,000 ₪ לפני מע״מ. נקרא ב-6 בנובמבר 2026' },
    { label: 'חוק להשגת יעדי התקציב וליישום המדיניות הכלכלית לשנת התקציב 2025 (תיקוני חקיקה), התשפ"ה-2025, סעיפים 17 ו-18', url: 'https://fs.knesset.gov.il/25/law/25_lsr_6133485.pdf', note: 'ספר החוקים 3384, 27 במרץ 2025: בחשבוניות מ-1 בינואר 2026 הסף היה 10,000 ₪ עד 31 במאי 2026, ומ-1 ביוני 2026 הוא 5,000 ₪. נקרא ב-6 בנובמבר 2026' },
    { label: 'חוק החוזים (חלק כללי), התשל"ג-1973', url: 'https://fs.knesset.gov.il/7/law/7_lsr_208381.pdf', note: 'רשומות, נוסח החוק כפי שפורסם: סעיפים 1, 2, 8, 9 ו-11, שנוסחם לא השתנה מאז. נקרא ב-7 בנובמבר 2026' },
    { label: 'חוק חתימה אלקטרונית, התשס"א-2001, סעיף 1', url: 'https://main.knesset.gov.il/Activity/Legislation/Laws/Pages/LawPrimary.aspx?lawitemid=2000673', note: 'מאגר החקיקה של הכנסת, פרסום אחרון ברשומות 31 במרץ 2026: ההגדרות בסעיף 1. הנוסח המשולב נקרא ב-7 בנובמבר 2026 בוויקיטקסט, עם תיקונים עד ס״ח תשפ״ו 364' },
  ],
  productSources: {
    title: 'התיעוד של Morning',
    intro: 'מה ש-Morning עושה במסמכים שלה, ומה עולים המסלולים שלה, לקוח מהדפים של Morning עצמה. אלה דפי מוצר, לא מקורות רשמיים.',
    items: [
      { label: 'פירוט סוגי המסמכים', url: 'https://www.greeninvoice.co.il/help-center/all-documents-types/', note: 'מרכז העזרה: חשבון עסקה הוא מסמך לא חשבונאי שבו מבקשים מהלקוח תשלום, ו-Morning ממליצה להפיק חשבונית מס-קבלה כשהתשלום מתקבל. נקרא ב-7 בנובמבר 2026' },
      { label: 'עליי לשנות פרטים במסמך שהפקתי, מה עושים?', url: 'https://www.greeninvoice.co.il/help-center/change-invoice/', note: 'מרכז העזרה: מסמך שהופק לא משתנה, ומסמך שנפלה בו טעות מבטלים ומפיקים חדש במקומו. נקרא ב-7 בנובמבר 2026' },
      { label: 'ביטול חשבונית מס', url: 'https://www.greeninvoice.co.il/help-center/tax-invoice-cancel/', note: 'מרכז העזרה: חשבונית מס מזכים בחשבונית זיכוי. נקרא ב-7 בנובמבר 2026' },
      { label: 'הפקת מסמך מתוך מסמך אחר', url: 'https://www.greeninvoice.co.il/help-center/follow-up-invoice/', note: 'מרכז העזרה: קבלה מפיקים מתוך חשבונית מס, ומסמך המשך בסכום זהה סוגר אוטומטית את המסמך שממנו הופק. נקרא ב-7 בנובמבר 2026' },
      { label: 'חיבור לרשות המסים ומספרי הקצאה', url: 'https://www.greeninvoice.co.il/help-center/tax-auth-comp/', note: 'מרכז העזרה. נקרא ב-6 בנובמבר 2026' },
      { label: 'יצירת הצעת מחיר פלוס', url: 'https://www.greeninvoice.co.il/help-center/proposals-plus/', note: 'מרכז העזרה. נקרא ב-6 בנובמבר 2026' },
      { label: 'מחירון', url: 'https://www.greeninvoice.co.il/pricing/', note: 'Basic: עד 20 מסמכים בחודש קלנדרי בחיוב שנתי בלבד; Best מסומן ״המומלץ ביותר״ ועד 50 מסמכים בחודש; ₪1 למסמך נוסף. נקרא ב-6 בנובמבר 2026' },
    ],
  },
  related: [
    { to: '/features/quote-acceptance', label: 'אישור הצעת מחיר בחתימה דיגיטלית' },
    { to: '/features/morning-integration', label: 'חיבור טופס למורנינג (חשבונית ירוקה)' },
    { to: '/features/calculated-fields', label: 'חישוב מע״מ וסכומים בטופס' },
    { to: '/features/prefilled-links', label: 'קישור אישי עם פרטים ממולאים מראש' },
    { to: '/integrations', label: 'כל החיבורים של Formy, כולל Morning' },
    { to: '/solutions/field-service-forms', label: 'טפסים לבעלי מקצוע ושירות בשטח' },
    { to: '/solutions/agency-forms', label: 'טפסים לסוכנויות ולפרילנסרים' },
    { to: '/guides/field-inspection', label: 'מדריך תהליך: דוח ביקורת בשטח מהטלפון' },
  ],
}
