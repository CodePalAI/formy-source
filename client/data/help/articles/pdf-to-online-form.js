/**
 * /help/pdf-to-online-form: turning a PDF, Word file or a photo of a paper
 * form into an online Formy form, and the alternative of keeping the original
 * PDF and signing on it.
 *
 * Sources: CreateMethodStep.vue (the "יש לי טופס קיים" option opens a file
 * picker; validateAiDocument: 15MB and the readable types) and
 * pages/forms/create/index.vue (the file is handed to the AI composer),
 * CreateFormAiComposer.vue (consumePendingDocuments: the file uploads and the
 * form is built as soon as the upload settles, with no step in between) and
 * he.json forms.create.* (labels, modes, failures not counted), api/config/plans.php (ai_generations_per_month,
 * ai_attachments_per_request, fields_per_form), client/data/seo/ai-form-assistant.js
 * LIMITS (15MB a file, 40MB a message, 40 pages a request), and the manifest
 * entry document-signing-pdf (10 MiB, 30 pages, 200 placements; encrypted,
 * signed and interactive PDFs refused; PDF switch on in production).
 * Checked 2026-10-17; the steps corrected the same day by SEO #35, which
 * found the start screen's title and the automatic build after the upload.
 */

import { planRows } from '../../../lib/help/plans.js'

export default {
  intro: [
    'ב-Formy מעבירים טופס קיים לטופס מקוון בהעלאת הקובץ: PDF, Word, Excel, מצגת או צילום של טופס נייר. ה-AI קורא את המסמך, מזהה את השדות ובונה טיוטה בעברית, ואתם בודקים, מתקנים ומפרסמים.',
    'זה זמין בכל המסלולים וצורך בקשת AI אחת מהמכסה החודשית. כשחייבים לשמור על המסמך המקורי כמו שהוא, אפשר במקום זה להחתים על ה-PDF עצמו.',
  ],
  before: [
    'קובץ קריא: עד 15MB, ועד 40 עמודים שה-AI קורא בבקשה אחת. צילום צריך להיות חד ומלא; כתב יד, סריקה מטושטשת או טבלה צפופה מורידים את הדיוק.',
    'אפשר לצרף PDF,‏ Word,‏ Excel,‏ PowerPoint,‏ OpenDocument,‏ CSV, קובצי טקסט ותמונות. קובצי Excel ו-PowerPoint בפורמט הישן (‎.xls‏, ‎.ppt‏) לא נקראים; שמרו אותם כקובץ חדש או כ-PDF.',
    'ב-Free טופס מפורסם יכול לכלול עד 30 שאלות. טיוטה יכולה להיות ארוכה יותר.',
  ],
  steps: [
    {
      title: 'מתחילים טופס חדש',
      text: 'במסך הטפסים לוחצים [[dashboard.forms.create_cta]]. במסך [[forms.create.wizard.method_title]] בוחרים [[forms.create.wizard.document_label]] ובוחרים את הקובץ במחשב או בטלפון.',
    },
    {
      title: 'ה-AI בונה טיוטה',
      text: 'הקובץ עולה, וכשההעלאה מסתיימת Formy מתחילה לבנות את הטופס לבד, בלי שלב נוסף. מסמך ארוך לוקח יותר זמן. בסוף נפתחת טיוטה בעורך.',
      note: 'רוצים לתת הוראות לפני הבנייה, למשל "בלי שדות של המשרד, ועם חתימה של הלקוח בסוף"? במסך [[forms.create.wizard.method_title]] בוחרים במקום זה [[forms.create.base.ai_generator]]. בתיבה [[forms.create.ai.composer.title]] כותבים את ההוראות, מצרפים את הקובץ עם [[forms.create.ai.composer.document_shortcut]] או מצלמים עם [[forms.create.ai.document.capture]], ולוחצים [[forms.create.ai.generate]].',
    },
    {
      title: 'מאשרים את ההחלטות של ה-AI, אם יש',
      text: 'ההגדרה [[forms.create.ai.mode.label]] במסך היצירה קובעת מה קורה כשמשהו לא ברור. בברירת המחדל, [[forms.create.ai.mode.interactive_label]], הטופס נבנה, ואחר כך מוצגות לכם ההחלטות שה-AI קיבל, כדי שתאשרו או תשנו אותן. [[forms.create.ai.mode.automatic_label]] משלים לבד את מה שחסר, בלי לשאול. הדפדפן זוכר את הבחירה, גם כשבונים מ[[forms.create.wizard.document_label]].',
    },
    {
      title: 'בודקים מול המקור',
      text: 'עוברים על כל שדה מול המסמך המקורי: שמות, שדות חובה, אפשרויות בחירה וסדר. מוסיפים מה שחסר, כמו שדה [[block.signature]] בסוף, ומוחקים שדות שמיועדים רק למשרד.',
      note: 'כדי לשנות הרבה בבת אחת, אפשר לבקש מ[[editor.ai_chat.button]] בעורך, למשל "תהפכו את כל שדות הטלפון לחובה". ראו [איך משתמשים בעוזר ה-AI](/help/ai-assistant-edit-form).',
    },
    {
      title: 'מפרסמים',
      text: 'לוחצים [[editor.save.publish_form]]. הטופס מקבל קישור לשיתוף, ואפשר [לשלוח אותו עם פרטים ממולאים](/help/personal-prefilled-link) או [להטמיע אותו באתר](/help/embed-form-on-website).',
    },
  ],
  check: [
    'מלאו את הטופס בעצמכם לפני ששולחים אותו, ובדקו את ה-PDF של התגובה: הוא נוצר מהתשובות, בעיצוב של Formy, ולא בעיצוב של המסמך המקורי.',
    'אם המסמך ארוך, בדקו שכל העמודים נכנסו. כשחלק לא נקרא, Formy אומרת כמה עמודים נקראו מתוך כמה, ולא ממציאה שאלות לחלקים שחסרים.',
  ],
  sections: [
    {
      title: 'כשצריך לשמור את ה-PDF המקורי',
      figure: 'originalPdfEditor',
      paragraphs: [
        'יש מסמכים שחייבים להיחתם כמו שהם, למשל טופס רשמי או חוזה שנוסח מראש. במקום להמיר, בונים טופס עם השדות שצריך למלא ומניחים אותם על ה-PDF המקורי:',
      ],
      list: [
        'שומרים את הטופס, לוחצים [[editor.settings_button]] ועוברים ללשונית [[editor.settings_modal.submission]], לחלק [[document_template.settings_title]].',
        'לוחצים [[document_template.add_document]], מסמנים את תיבת האישור [[document_template.visibility_consent]], לוחצים [[document_template.choose_source]] ובוחרים את הקובץ.',
        'לכל שדה בוחרים [[document_template.choose_field]], לוחצים [[document_template.add_placement]] ומזיזים אותו למקום הנכון בעמוד. בסוף לוחצים [[document_template.save_placements]].',
      ],
      notes: [
        'ה-PDF המקורי: עד 10 MiB ועד 30 עמודים, ועד 200 מיקומים של שדות. קובץ מוצפן, קובץ שכבר נחתם דיגיטלית ו-PDF עם שדות טופס אינטראקטיביים לא מתקבלים. הטופס עובר לסגנון [[editor.presentation.classic_label]].',
      ],
    },
  ],
  problems: [
    {
      problem: 'מופיע [[forms.create.wizard.document_unsupported]]',
      fix: 'סוג הקובץ לא נתמך, למשל ‎.xls‏ או ‎.ppt‏ ישנים. שמרו אותו כ-PDF ונסו שוב.',
    },
    {
      problem: 'מופיע [[forms.create.wizard.document_too_large]]',
      fix: 'קובץ אחד מוגבל ל-15MB. שמרו אותו באיכות נמוכה יותר, או פצלו את המסמך.',
    },
    {
      problem: 'מופיע [[ai_quota.exhausted_title]]',
      fix: 'השתמשתם בכל בקשות ה-AI של החודש במסלול. אפשר לבחור [[forms.create.base.blank_form]] ולבנות ידנית, לחכות לחודש הבא, או לעבור למסלול עם יותר בקשות.',
    },
    {
      problem: 'מופיע [[forms.create.ai.generic_error]]',
      fix: 'הניסיון לא נספר במכסת ה-AI. נסו שוב, ואם זה חוזר, שמרו את הקובץ כ-PDF או צלמו אותו שוב באור טוב.',
    },
    {
      problem: 'מופיע שנקראו רק חלק מהעמודים שצירפתם',
      fix: 'מתחת לזה כתוב: [[forms.create.ai.import_report.subtitle]] אפשר גם לפצל מסמך ארוך מ-40 עמודים לכמה קבצים.',
    },
    {
      problem: 'הטופס יצא עם יותר שדות ממה שהמסלול מאפשר לפרסם',
      fix: 'ב-Free אפשר לפרסם עד 30 שאלות. מחקו שדות שלא צריך למלא באינטרנט, פצלו לשני טפסים, או עברו ל-Lite, שבו אין הגבלה על מספר השאלות.',
    },
  ],
  limits: {
    caption: 'המרה של מסמך לטופס לפי מסלול, לפי טבלת המסלולים של Formy',
    headers: ['מסלול', 'בקשות AI בחודש', 'קבצים בבקשה', 'שאלות בטופס מפורסם'],
    rows: planRows([
      (tier) => (tier.limits.ai_generations_per_month === null ? 'ללא מכסה חודשית' : String(tier.limits.ai_generations_per_month).replace(/\B(?=(\d{3})+(?!\d))/g, ',')),
      (tier) => String(tier.limits.ai_attachments_per_request),
      (tier) => (tier.limits.fields_per_form === null ? 'ללא הגבלה' : `עד ${tier.limits.fields_per_form}`),
    ]),
  },
  limitNotes: [
    'בכל המסלולים: עד 15MB לקובץ, עד 40MB לכל הקבצים בבקשה, ועד 40 עמודים שנקראים בבקשה אחת. ה-AI כותב את הטופס בעברית.',
  ],
  cannot: [
    'לשמור את העיצוב של המסמך המקורי בטופס המקוון. לזה יש את החתימה על ה-PDF המקורי.',
    'לערוך את ה-PDF עצמו. Formy היא לא עורך PDF.',
    'להבטיח שכל שדה זוהה נכון. הטיוטה היא נקודת התחלה, ותמיד בודקים אותה מול המקור.',
  ],
  related: [
    { to: '/help/ai-assistant-edit-form', label: 'איך משתמשים בעוזר ה-AI כדי לערוך טופס' },
    { to: '/help/signing-round-signer-order', label: 'איך מגדירים סבב חתימות עם סדר חותמים' },
    { to: '/help/add-calculated-field', label: 'איך מוסיפים שדה מחושב לטופס' },
  ],
}
