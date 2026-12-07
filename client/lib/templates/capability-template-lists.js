/**
 * @fileoverview The lists of templates on the capability pages (SEO + GEO plan
 * item #10): what each list is called and how one template's line reads.
 *
 * The templates themselves come from the capability index
 * (template-capability-index.js), derived from each template's own form. This
 * module only words them: a heading, an opening that says what the reader
 * will find in every template of the list, and the fields that carry the
 * capability, named as they are in the form.
 */

/** The most templates a capability page lists. */
export const CAPABILITY_TEMPLATES_LIMIT = 9

/**
 * How many templates the index keeps per capability, best first: twice the
 * list, so a page that already presents some of them still lists nine.
 */
export const CAPABILITY_INDEX_DEPTH = CAPABILITY_TEMPLATES_LIMIT * 2

const fieldsLine = (one, many) => (evidence) => {
  const fields = Array.isArray(evidence?.fields) ? evidence.fields : []
  if (!fields.length) return null
  const more = Number(evidence.more) > 0 ? ` ועוד ${evidence.more}` : ''
  return { label: fields.length + (Number(evidence.more) || 0) > 1 ? many : one, text: `${fields.join(', ')}${more}` }
}

// The setting names of PDF delivery, as the form's PDF settings show them
// (editor.form_settings.pdf.* in i18n/lang/he.json). No line for
// `include_in_drive_upload`: no code uploads the PDF to Drive, so it is not a
// PDF delivery channel (template-capability-chips.js leaves it out too).
const PDF_TOGGLE_LABELS = Object.freeze({
  show_on_thank_you: 'כפתור הורדה בעמוד התודה',
  attach_to_owner_email: 'צירוף ה-PDF להתראות האימייל',
  attach_to_respondent_email: 'צירוף ה-PDF להתראות האימייל',
  append_to_chat: 'צירוף להתראות הצ׳אט',
})

/**
 * Per capability: `title` (the list's H2), `intro` (what every listed template
 * has; `{plan}` becomes the capability's plan, as "לייט ומעלה"), and
 * `evidence(evidence)` → `{ label, text }` for one template, or null.
 */
export const CAPABILITY_TEMPLATE_LISTS = Object.freeze({
  'signature-field': {
    title: 'תבניות שהחתימה כבר בנויה בהן',
    intro: 'בכל אחת מהתבניות האלה יש שדה חתימה בתוך הטופס, ומי שממלא חותם בו לפני השליחה. ליד כל תבנית כתובים שדות החתימה שבה, בשמות שיש להם בטופס.',
    evidence: fieldsLine('שדה החתימה', 'שדות החתימה'),
  },
  'calculated-fields': {
    title: 'תבניות שהחישוב כבר בנוי בהן',
    intro: 'בכל אחת מהתבניות האלה יש שדה מחושב, שמחשב את התוצאה בזמן המילוי. ליד כל תבנית כתובים השדות המחושבים שבה.',
    evidence: fieldsLine('השדה המחושב', 'השדות המחושבים'),
  },
  'repeatable-group': {
    title: 'תבניות עם רשימת פריטים',
    intro: 'בכל אחת מהתבניות האלה יש רשימת פריטים, ומי שממלא מוסיף בה כמה פריטים באותה תגובה. רשימת פריטים זמינה במסלולי {plan}.',
    evidence: fieldsLine('רשימת הפריטים', 'רשימות הפריטים'),
  },
  'conditional-logic': {
    title: 'תבניות שהלוגיקה המותנית כבר בנויה בהן',
    intro: 'בכל אחת מהתבניות האלה יש שאלות עם תנאי: התשובה לשאלה קודמת קובעת אם הן יוצגו ואם חובה לענות עליהן. ליד כל תבנית כתובות השאלות שיש להן תנאי.',
    evidence: fieldsLine('שאלה עם תנאי', 'שאלות עם תנאי'),
  },
  'option-scores': {
    title: 'תבניות עם ניקוד לכל אפשרות',
    intro: 'בכל אחת מהתבניות האלה יש שאלות בחירה שלכל אפשרות בהן יש ניקוד. ליד כל תבנית כתובות השאלות עם הניקוד.',
    evidence: fieldsLine('שאלה עם ניקוד', 'שאלות עם ניקוד'),
  },
  'file-upload': {
    title: 'תבניות שכבר מבקשות קבצים',
    intro: 'בכל אחת מהתבניות האלה יש שדה להעלאת קבצים בתוך הטופס. העלאת קבצים זמינה במסלולי {plan}. ליד כל תבנית כתוב שם השדה, כפי שהוא בטופס.',
    evidence: fieldsLine('שדה הקבצים', 'שדות הקבצים'),
  },
  'form-styles-and-pages': {
    title: 'תבניות שכבר מחולקות לעמודים',
    intro: 'הטפסים בתבניות האלה מחולקים לכמה עמודים, ומי שממלא עובר ביניהם קדימה ואחורה. ליד כל תבנית כתוב כמה עמודים יש בה.',
    evidence: (evidence) => (Number(evidence?.pages) > 1 ? { label: 'עמודים בטופס', text: String(evidence.pages) } : null),
  },
  'response-pdf': {
    title: 'תבניות שמגיעות עם הגדרות PDF',
    intro: 'בכל אחת מהתבניות האלה ההגדרה "יצירת PDF לכל תגובה" כבר פועלת, יחד עם הערוץ שכתוב לידה. גם בטופס בלי ההגדרה אפשר להוריד PDF של כל תגובה מטבלת התגובות.',
    evidence: (evidence) => {
      const labels = [...new Set((evidence?.pdf || []).map((toggle) => PDF_TOGGLE_LABELS[toggle]).filter(Boolean))]
      return labels.length ? { label: 'מה מוגדר', text: labels.join(', ') } : null
    },
  },
  'bot-protection': {
    title: 'תבניות שההגנה מבוטים כבר פועלת בהן',
    intro: 'בכל אחת מהתבניות האלה בדיקת reCAPTCHA כבר מופעלת: מי שממלא מסמן "אני לא רובוט" לפני השליחה, ו-Formy בודקת את האימות בשרת.',
    evidence: () => null,
  },
  'barcode-scanner': {
    title: 'תבניות שהסריקה כבר בנויה בהן',
    intro: 'בכל אחת מהתבניות האלה יש שדה שקורא ברקוד או קוד QR במצלמה של הטלפון. ליד כל תבנית כתובים שדות הסריקה שבה, בשמות שיש להם בטופס.',
    evidence: fieldsLine('שדה הסריקה', 'שדות הסריקה'),
  },
  'read-only-prefill': {
    title: 'תבניות עם שדה ממולא ונעול',
    intro: 'בכל אחת מהתבניות האלה יש שדה שמגיע עם ערך ובמצב "מושבת": מי שממלא רואה את הערך ולא יכול לשנות אותו. ליד כל תבנית כתובים השדות הנעולים, בשמות שיש להם בטופס.',
    evidence: fieldsLine('השדה הנעול', 'השדות הנעולים'),
  },
})

/**
 * The templates a capability page renders, in order: the index's list for the
 * capability, without the slugs the page already presents (`exclude`), cut to
 * the page's `limit` and never past CAPABILITY_TEMPLATES_LIMIT.
 * CapabilityTemplates.vue renders exactly this; the lastmod snapshots of the
 * lists (data/seo/capability-lists/) are computed with it too.
 */
export function capabilityTemplatesListed(index, capability, { exclude = [], limit = CAPABILITY_TEMPLATES_LIMIT } = {}) {
  return (Array.isArray(index?.[capability]) ? index[capability] : [])
    .filter((template) => !exclude.includes(template.slug))
    .slice(0, Math.min(limit, CAPABILITY_TEMPLATES_LIMIT))
}

/** The `{ label, text }` line of one listed template, or null. */
export function capabilityTemplateEvidence(capability, evidence) {
  return CAPABILITY_TEMPLATE_LISTS[capability]?.evidence(evidence) || null
}

/** The list's opening, with its `{plan}` filled in. */
export function capabilityTemplateIntro(capability, { plan = '' } = {}) {
  const intro = CAPABILITY_TEMPLATE_LISTS[capability]?.intro || ''
  return plan ? intro.replaceAll('{plan}', plan) : intro.replace(/\s*[^.]*\{plan\}[^.]*\./g, '')
}
