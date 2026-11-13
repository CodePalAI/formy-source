// Declarative capture scenes for the template showcase videos.
//
// A worker describes one template's capture as data, in a file outside the
// repository:
//
//   export default {
//     template: 'car-sale-agreement-form-template',
//     seed: { submissions: 5, plan: 'lite', answers: { 'יצרן ודגם הרכב': 'מאזדה 3' } },
//     segments: [
//       { kind: 'desktop', label: 'הטופס', steps: [{ openForm: {} }, { say: 'what' }, { tour: [...] }] },
//       { kind: 'phone', steps: [{ openForm: {} }, { say: 'fill' }, { fill: { 'שם מלא — הקונה': 'עמיר לוי' } }, { sign: { field: 'חתימת הקונה' } }, { submit: {} }] },
//       { kind: 'desktop', steps: [{ openResponses: {} }, { say: 'get' }, { openSubmission: { row: 0 } }] },
//     ],
//   }
//
// and `record.mjs --raw --scenes <file> --out <dir>` seeds a demo copy of the
// template (seed.mjs) and records it with the same Segment helpers as the ten
// how-to scenes, so the settle-before-measure, clamp-and-flag and calm-pacing
// rules hold for every step. Each step is an object with exactly one key; the
// steps are listed in STEPS below and in README.md ("Declarative scenes").

import { unionBox, wait } from './recorder.mjs'
import { openPdfViewer, PDF_AT, pdfGroups, pdfInfo, pdfLayout, pickPdfPage, prescrollPdf, presentPdf, validPdfPage, walkPdf } from './pdf-view.mjs'

// ---------------------------------------------------------------------------
// Fields

export const LAYOUT_TYPES = new Set(['nf-text', 'nf-page-break', 'nf-divider', 'nf-image', 'nf-code', 'nf-video', 'submit'])

// Labels as a worker types them: no bidi marks, one kind of dash, single spaces.
export function normalizeLabel(text) {
  return String(text ?? '')
    .replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '')
    .replace(/[\u2010-\u2015\u2212-]/g, '-')
    .replace(/["\u05f4\u201c\u201d]/g, '"')
    .replace(/['\u05f3\u2018\u2019]/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
}

// A field by property id, id suffix (`seller-name`), exact label, or a label
// fragment that matches one field only.
export function resolveField(properties, ref) {
  const fields = (properties || []).filter((p) => !LAYOUT_TYPES.has(p.type))
  if (ref && typeof ref === 'object') ref = ref.field ?? ref.id ?? ref.label
  const wanted = String(ref ?? '')
  if (!wanted) throw new Error('a field reference is empty')
  const byId = fields.find((p) => p.id === wanted) || fields.find((p) => p.id.endsWith(`-${wanted}`))
  if (byId) return byId
  const label = normalizeLabel(wanted)
  const exact = fields.filter((p) => normalizeLabel(p.name) === label)
  if (exact.length === 1) return exact[0]
  const partial = fields.filter((p) => normalizeLabel(p.name).includes(label))
  if (partial.length === 1) return partial[0]
  const known = fields.map((p) => `"${p.name}"`).join(', ')
  if (exact.length > 1 || partial.length > 1) {
    throw new Error(`field "${wanted}" matches ${exact.length || partial.length} fields; use more of the label or the property id. Fields: ${known}`)
  }
  throw new Error(`no field "${wanted}". Fields: ${known}`)
}

const stripHtml = (html) => String(html ?? '').replace(/<[^>]*>/g, ' ')

// A layout block (a text block, an image, a divider) by property id, its
// name in the editor ('פרטי האירוע'), or, for a text block, its own text.
export function resolveBlock(properties, ref) {
  const blocks = (properties || []).filter((p) => LAYOUT_TYPES.has(p.type) && p.type !== 'submit')
  if (ref && typeof ref === 'object') ref = ref.block ?? ref.id ?? ref.label
  const wanted = String(ref ?? '')
  if (!wanted) throw new Error('a block reference is empty')
  const byId = blocks.find((p) => p.id === wanted)
  if (byId) return byId
  const label = normalizeLabel(wanted)
  const exact = blocks.filter((p) => normalizeLabel(p.name) === label)
  if (exact.length === 1) return exact[0]
  const partial = exact.length ? [] : blocks.filter((p) => normalizeLabel(p.name).includes(label))
  if (partial.length === 1) return partial[0]
  const text = exact.length || partial.length ? [] : blocks.filter((p) => p.type === 'nf-text' && normalizeLabel(stripHtml(p.content)).includes(label))
  if (text.length === 1) return text[0]
  const known = blocks.map((p) => `"${p.name}" (${p.type})`).join(', ')
  const many = exact.length || partial.length || text.length
  if (many > 1) throw new Error(`block "${wanted}" matches ${many} blocks; use more of the name or the property id. Blocks: ${known}`)
  throw new Error(`no block "${wanted}". Blocks: ${known || '(none)'}`)
}

// A field or, failing that, a block: for references that may be either.
export function resolveProperty(properties, ref) {
  try {
    return resolveField(properties, ref)
  } catch (error) {
    try {
      return resolveBlock(properties, ref)
    } catch {
      throw error
    }
  }
}

// ---------------------------------------------------------------------------
// The seed, in one shape whatever the scenes file wrote

export const DEFAULT_SUBMISSIONS = 4

// `seed.rows`, or `seed.submissions` / `seed.answers` written as lists, are
// explicit responses: each gets exactly its answers plus `autofill` ('required'
// by default: required fields the row leaves out get demo answers; 'all';
// 'none'). Responses past the explicit ones are all demo answers. A number
// `seed.submissions` is the total count; without one, the explicit rows.
export function normalizeSeed(seed = {}) {
  const rows = ['rows', 'submissions', 'answers'].flatMap((key) => (Array.isArray(seed[key]) ? seed[key] : []))
  const count = Number.isInteger(seed.submissions) ? seed.submissions
    : Number.isInteger(seed.count) ? seed.count
      : rows.length || DEFAULT_SUBMISSIONS
  return {
    ...seed,
    rows,
    answers: seed.answers && !Array.isArray(seed.answers) ? seed.answers : {},
    files: seed.files || {},
    count,
    autofill: seed.autofill || 'required',
    customise: seed.customise || seed.customize || null,
  }
}

// Form settings a scene may set on the demo form (`seed.settings`); objects
// (pdf_settings) are merged into the form's own.
export const FORM_SETTINGS = new Set([
  'pdf_settings', 'submitted_text', 'submit_button_text', 're_fillable', 're_fill_button_text',
  'editable_submissions', 'editable_submissions_button_text', 'confetti_on_submission',
  'show_progress_bar', 'success_cta_text', 'success_cta_url',
])

export const PDF_SOURCES = { 'thank-you': 'thank-you', 'thank-you-download': 'thank-you', owner: 'owner' }

// Where a showPdf step takes the PDF from: as written, else the owner's side
// after openSubmission and the thank-you page otherwise.
export function pdfSource(arg, before = []) {
  const raw = typeof arg === 'string' ? arg : arg?.source
  if (raw !== undefined) return PDF_SOURCES[raw] || null
  return before.includes('openSubmission') ? 'owner' : 'thank-you'
}

// `seed.settings`, plus what the steps need: the thank-you page offers the
// response PDF only when the form says so.
export function formSettings(def) {
  const settings = { ...(def?.seed?.settings || {}) }
  const thankYouPdf = (def?.segments || []).some((segment) => (segment.steps || []).some((step, i) => {
    const [name] = stepName(step)
    return name === 'showPdf' && pdfSource(step[name], segment.steps.slice(0, i).map((x) => stepName(x)[0])) === 'thank-you'
  }))
  if (thankYouPdf) settings.pdf_settings = { ...(settings.pdf_settings || {}), enabled: true, show_on_thank_you: true }
  return settings
}

// ---------------------------------------------------------------------------
// The plan the demo workspace runs on
//
// A capture shows the template on the lowest public plan that enables
// everything its scenes show: no viewer sees a feature their plan lacks, and
// no plan badge reads "ללא הגבלה" (Unlimited, the all-features tier a stack
// without pricing gives every workspace). Captures therefore run with pricing
// on, on a plan derived from the form and the steps (requiredPlan).

export const PUBLIC_PLANS = ['free', 'lite', 'basic', 'pro']
export const PLAN_LABELS = { free: 'חינמי', lite: 'לייט', basic: 'בייסיק', pro: 'פרו', enterprise: 'ללא הגבלה' }

// The lowest public plan with each feature, as api/config/plans.php has it
// (a unit test keeps the two the same).
export const FEATURE_PLANS = {
  ai_generation: 'free', signing_flows: 'free', identity_verification: 'free', evidence_chain: 'free', contacts: 'free', response_summary: 'free',
  secret_input: 'lite', file_upload: 'lite', seo_meta: 'lite', redirect_url: 'lite', database_fields_update: 'lite', email_appearance: 'lite',
  email_advanced_recipients: 'lite', generated_ids: 'lite', remove_branding: 'lite', bulk_send: 'lite', phone_delivery: 'lite',
  partial_submissions: 'basic', ip_tracking: 'basic', protected_questionnaire: 'basic', editable_submissions: 'basic',
  pro_integrations: 'basic', morning_integration: 'basic', drive_folder_routing: 'basic', repeatable_groups: 'basic',
  team_invites: 'basic', analytics: 'basic',
  custom_code: 'pro', custom_css: 'pro', custom_smtp: 'pro',
}

// Signed documents a month on each plan (plans.php signed_submissions_limit).
export const SIGNED_LIMITS = { free: 5, lite: 25, basic: 150, pro: 500 }
// From this share of the allowance the owner's responses page shows an amber
// quota warning (SignedQuotaIndicator.vue); a capture stays under it.
export const QUOTA_CALM = 0.8

const planRank = (plan) => PUBLIC_PLANS.indexOf(plan)
const higherPlan = (a, b) => (planRank(a) >= planRank(b) ? a : b)

// The most signed documents a plan holds before the warning.
export const calmSigned = (plan) => Math.ceil(SIGNED_LIMITS[plan] * QUOTA_CALM) - 1

// Settings a scene sets (seed.settings) that only a paid plan keeps.
const SETTING_FEATURES = { editable_submissions: 'editable_submissions', redirect_url: 'redirect_url' }

const explicitCount = (seed) => seed.submissions !== undefined || seed.count !== undefined || seed.rows !== undefined || Array.isArray(seed.answers)

// The lowest public plan the scenes need, and why: a file field (or option
// images) needs file uploads, a repeatable group needs Basic, the steps and
// seed.settings / seed.features add theirs. A form with a signature also
// spends signed documents (the seeded responses and every submit); the plan
// keeps them under the warning. When the seed count is the default, it is
// lowered to fit the plan the features need instead (`seedCount`).
// `floor` is a plan the scenes ask for (seed.plan); the result is never lower.
export function requiredPlan(def, properties = [], { floor } = {}) {
  const reasons = []
  const need = (feature, why) => {
    const plan = FEATURE_PLANS[feature]
    if (plan && plan !== 'free') reasons.push({ feature, plan, why })
  }
  const seed = def?.seed || {}
  const segments = def?.segments || []
  const steps = segments.flatMap((segment) => (segment.steps || []).map((step) => stepName(step)[0]))
  const owner = segments.some((segment) => Array.isArray(segment.steps) && segmentRole(segment) === 'owner')
  for (const p of properties || []) {
    if (p.type === 'files' || (p.type === 'url' && p.file_upload)) need('file_upload', `"${p.name}" takes files`)
    const options = p[p.type]?.options
    if ((p.option_display_mode && p.option_display_mode !== 'text_only') || (Array.isArray(options) && options.some((o) => o?.image))) need('file_upload', `"${p.name}" shows option images`)
    if (p.secret_input) need('secret_input', `"${p.name}" is a secret input`)
    if (p.type === 'repeater') need('repeatable_groups', `"${p.name}" is a repeatable group`)
    if (owner && (p.generates_uuid || p.generates_auto_increment_id)) need('generated_ids', `"${p.name}" generates ids`)
  }
  if (steps.includes('upload')) need('file_upload', 'an upload step')
  for (const [key, feature] of Object.entries(SETTING_FEATURES)) if (seed.settings?.[key]) need(feature, `seed.settings.${key}`)
  for (const feature of [seed.features || []].flat()) need(feature, `seed.features: ${feature}`)
  let featurePlan = reasons.reduce((plan, reason) => higherPlan(plan, reason.plan), 'free')
  if (floor && planRank(floor) > planRank(featurePlan)) featurePlan = floor
  const signs = (properties || []).some((p) => p.type === 'signature')
  const live = signs ? steps.filter((name) => name === 'submit').length : 0
  let seeded = signs ? normalizeSeed(seed).count : 0
  let seedCount
  if (signs && !explicitCount(seed) && seeded + live > calmSigned(featurePlan)) {
    seedCount = Math.max(0, calmSigned(featurePlan) - live)
    seeded = seedCount
  }
  let plan = featurePlan
  while (signs && seeded + live > calmSigned(plan) && planRank(plan) < PUBLIC_PLANS.length - 1) plan = PUBLIC_PLANS[planRank(plan) + 1]
  if (plan !== featurePlan) {
    reasons.push({ feature: 'signed_submissions_limit', plan, why: `${seeded + live} signed documents (${seeded} seeded, ${live} sent) stay under ${Math.round(QUOTA_CALM * 100)}% of ${SIGNED_LIMITS[plan]} a month` })
  }
  return {
    plan,
    label: PLAN_LABELS[plan],
    reasons,
    signed: signs ? { seeded, live, limit: SIGNED_LIMITS[plan] } : null,
    ...(seedCount === undefined ? {} : { seedCount }),
  }
}

// One line per reason, for --check and errors.
export const planReasons = (info) => (info.reasons.length ? info.reasons.map((r) => `${r.why} → ${r.plan}`).join('; ') : 'nothing the scenes show needs a paid plan')

// The scenes' edits to the created form (`seed.customise`), applied to a copy
// of its properties; `ops` is what seed-demo.php applies to the saved form.
//   blocks: { <text block>: '<html>' }   help: { <field>: '<text>' }
//   fields: { <field>: { required, placeholder, ... } }   remove: [<field or block>]
export function customiseForm(properties, customise) {
  if (!customise) return { properties, ops: [] }
  const next = (properties || []).map((p) => ({ ...p }))
  const ops = []
  for (const [ref, html] of Object.entries(customise.blocks || {})) {
    const block = resolveBlock(next, ref)
    if (block.type !== 'nf-text') throw new Error(`customise.blocks: "${block.name}" is a ${block.type} block; only text blocks take new text`)
    block.content = String(html)
    ops.push({ id: block.id, set: { content: block.content } })
  }
  for (const [ref, text] of Object.entries(customise.help || {})) {
    const field = resolveField(next, ref)
    field.help = String(text)
    ops.push({ id: field.id, set: { help: field.help } })
  }
  for (const [ref, patch] of Object.entries(customise.fields || {})) {
    const field = resolveProperty(next, ref)
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw new Error(`customise.fields: "${ref}" takes an object of settings`)
    const set = Object.fromEntries(Object.entries(patch).filter(([key]) => key !== 'id' && key !== 'type'))
    Object.assign(field, set)
    ops.push({ id: field.id, set })
  }
  const removed = new Set()
  for (const ref of [customise.remove || []].flat()) {
    const target = resolveProperty(next, ref)
    removed.add(target.id)
    ops.push({ id: target.id, remove: true })
  }
  const kept = next.filter((p) => !removed.has(p.id))
  for (const id of removed) {
    const user = kept.find((p) => JSON.stringify(p.logic ?? null).includes(id))
    if (user) throw new Error(`customise.remove: "${next.find((p) => p.id === id).name}" is used by the logic of "${user.name}"`)
  }
  return { properties: kept, ops }
}

// A value in the shape the form stores, from the way a worker writes it:
// 'today' for a date, a local phone number, a yes/no.
export function storedValue(property, value) {
  if (value === null || value === undefined || value === 'auto') return value
  switch (property.type) {
    case 'date':
      if (value === 'today') return property.with_time ? `${isoDate(0)}T09:00` : isoDate(0)
      return value
    case 'phone_number':
      return phoneValue(value)
    case 'number':
    case 'rating':
    case 'scale':
    case 'slider':
      return typeof value === 'string' && /^-?\d+(\.\d+)?$/.test(value.trim()) ? Number(value) : value
    default:
      return value
  }
}

// Phone answers as the phone field sends them, country code + dial code +
// number (PhoneInput): 'IL+972521234567', for prefill and typing. The API
// stores them without the country code ('+972521234567', PhoneInputValue),
// and so does seed-demo.php.
export function phoneValue(value) {
  const text = String(value).trim()
  if (/^[A-Z]{2}\+\d+$/.test(text)) return text
  const digits = text.replace(/\D/g, '')
  if (text.startsWith('+')) return digits.startsWith('972') ? `IL+${digits}` : `+${digits}`
  if (digits.startsWith('972')) return `IL+${digits}`
  if (digits.startsWith('0')) return `IL+972${digits.slice(1)}`
  return text
}

// ---------------------------------------------------------------------------
// Realistic Hebrew demo answers. Invented people and businesses only: never
// real customer data. Addresses use reserved example domains for email.

export const DEMO_PEOPLE = [
  { first: 'יעל', last: 'לוי', handle: 'yael.levi', city: 'רמת גן', street: 'ביאליק 14' },
  { first: 'אבי', last: 'מזרחי', handle: 'avi.mizrahi', city: 'חיפה', street: 'מוריה 52' },
  { first: 'מיכל', last: 'כהן', handle: 'michal.cohen', city: 'תל אביב', street: 'דיזנגוף 120' },
  { first: 'דניאל', last: 'פרץ', handle: 'daniel.peretz', city: 'באר שבע', street: 'רגר 33' },
  { first: 'הילה', last: 'ביטון', handle: 'hila.biton', city: 'ירושלים', street: 'עמק רפאים 8' },
  { first: 'עומר', last: 'אברהם', handle: 'omer.avraham', city: 'ראשון לציון', street: 'רוטשילד 41' },
  { first: 'שירה', last: 'פרידמן', handle: 'shira.friedman', city: 'כפר סבא', street: 'ויצמן 77' },
  { first: 'רון', last: 'אזולאי', handle: 'ron.azulay', city: 'אשדוד', street: 'הרצל 19' },
  { first: 'תמר', last: 'שפירא', handle: 'tamar.shapira', city: 'מודיעין', street: 'עמק דותן 6' },
  { first: 'איתי', last: 'דהן', handle: 'itay.dahan', city: 'נתניה', street: 'סמילנסקי 24' },
]

const BUSINESSES = ['סטודיו לוי עיצוב', 'מזרחי שיפוצים', 'כהן ושות׳ ייעוץ מס', 'פרץ הסעות', 'ביטון אירועים', 'אברהם מערכות מיזוג', 'פרידמן קליניקה', 'אזולאי מוסך']
const NOTES = [
  'הכול תקין, תודה על השירות המהיר.',
  'אשמח לתיאום טלפוני לפני ההגעה.',
  'מבקש לקבל עותק חתום במייל.',
  'נא לעדכן אם יש שינוי במועד.',
  'הפרטים נבדקו ואושרו.',
]

const pad = (n, len = 2) => String(n).padStart(len, '0')

// A valid Israeli ID number (check digit included), different per row.
export function demoIdNumber(row) {
  const base = String(31234567 + row * 1048573).padStart(8, '0').slice(-8)
  let sum = 0
  for (let i = 0; i < 8; i++) {
    let d = Number(base[i]) * (i % 2 ? 2 : 1)
    if (d > 9) d -= 9
    sum += d
  }
  return `${base}${(10 - (sum % 10)) % 10}`
}

export function demoPhone(row) {
  const prefix = ['052', '054', '050', '053', '058'][row % 5]
  return `${prefix}-55${row % 10}-${pad((row * 37 + 12) % 100)}${pad((row * 53 + 41) % 100)}`
}

function isoDate(daysAgo = 0) {
  const d = new Date()
  d.setDate(d.getDate() - daysAgo)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

const money = (n) => n.toLocaleString('en-US')

// [label pattern, value for row] — first match wins, so specific before general.
const TEXT_RULES = [
  [/ת\.?\s?ז|תעודת זהות|מספר זהות|ת"ז/, (r) => demoIdNumber(r)],
  [/דוא"ל|אימייל|מייל|e-?mail/i, (r, p) => `${p.handle}@example.com`],
  [/טלפון|נייד|פלאפון|סלולרי/, (r) => demoPhone(r)],
  [/שם (ה)?(חברה|עסק|ארגון|מעסיק|ספק|מוסד)|^(חברה|עסק|ארגון|מעסיק)/, (r) => BUSINESSES[r % BUSINESSES.length]],
  [/שם פרטי/, (r, p) => p.first],
  [/שם (ה)?משפחה/, (r, p) => p.last],
  [/שם/, (r, p) => `${p.first} ${p.last}`],
  [/מיקוד/, (r) => String(5250000 + r * 1311)],
  [/כתובת|רחוב/, (r, p) => `${p.street}, ${p.city}`],
  [/עיר|יישוב|ישוב/, (r, p) => p.city],
  [/יצרן|דגם|רכב/, (r) => ['מאזדה 3', 'טויוטה קורולה', 'יונדאי i30', 'קיה פיקנטו', 'סקודה אוקטביה'][r % 5]],
  [/רישוי|לוחית/, (r) => `${pad(12 + r)}-${345 + r * 7}-${pad(60 + r)}`],
  [/שלדה|vin/i, (r) => `TMBJG7NE${pad(r, 9)}`],
  [/קילומטר|ק"מ|מד אוץ/, (r) => money(68000 + r * 9500)],
  [/שנת|שנה/, (r) => String(2016 + (r % 7))],
  [/מחיר|סכום|₪|עלות|מקדמה|יתרה|שכר|תשלום/, (r) => money(4800 + r * 1250)],
  [/יד|בעלים/, (r) => String(1 + (r % 3))],
  [/תפקיד/, (r) => ['מנהלת משרד', 'רכז פרויקטים', 'מנהלת חשבונות', 'טכנאי שירות'][r % 4]],
  [/בנק/, (r) => ['בנק הפועלים', 'בנק לאומי', 'בנק דיסקונט', 'בנק מזרחי טפחות'][r % 4]],
  [/סניף/, (r) => String(600 + r * 13)],
  [/חשבון/, (r) => String(123456 + r * 7919)],
  [/גיל/, (r) => String(29 + r * 3)],
  [/מספר (ה)?(משתתפים|אורחים|ילדים|נוסעים|יחידות)|כמות/, (r) => String(1 + (r % 4))],
  [/אתר|קישור|url/i, () => 'https://example.com'],
  [/הערות|תיאור|פירוט|הסבר|סיבה|בקשה|פרטים נוספים|סעיפים/, (r) => NOTES[r % NOTES.length]],
]

// The party a field belongs to in a two-party form ("שם מלא — המוכר",
// "חתימת הקונה"), so the seller and the buyer of one response are different
// people.
const PARTY = /(?:^|[\s—–-])(ה?(?:מוכר|מוכרת|קונה|משכיר|משכירה|שוכר|שוכרת|מעסיק|מעסיקה|עובד|עובדת|לקוח|לקוחה|ספק|הורה|מטופל|מטופלת|ערב|ערבה|שותף|שותפה|מזמין|מזמינה|קבלן|דייר|דיירת|מנהל|מנהלת|נותן השירות|מקבל השירות|בן הזוג|בת הזוג|בעל הנכס|בעלת הנכס))(?=$|[\s,.)])/

export function partyOf(label) {
  const match = normalizeLabel(label).match(PARTY)
  return match ? match[1].replace(/^ה/, '') : ''
}

// Parties in the order the form first mentions them; the first one is party 0.
export function partiesOf(properties) {
  return [...new Set((properties || []).map((p) => partyOf(p.name)).filter(Boolean))]
}

export function partyIndex(properties, property) {
  return Math.max(0, partiesOf(properties).indexOf(partyOf(property.name)))
}

// The value one demo respondent (`row`) gives a field, in the shape the API
// stores. `null` leaves the field empty; `generic: true` marks a guess the
// worker should replace with `seed.answers`. `party` (partyIndex) shifts to
// another invented person for the other side of a two-party form.
export function answerFor(property, row = 0, party = 0) {
  row += party * 3
  const person = DEMO_PEOPLE[row % DEMO_PEOPLE.length]
  const label = normalizeLabel(property.name)
  const options = (property[property.type]?.options || []).map((o) => o.name).filter(Boolean)
  switch (property.type) {
    case 'email':
      return { value: `${person.handle}@example.com` }
    case 'phone_number':
      return { value: phoneValue(demoPhone(row)) }
    case 'date':
      return { value: property.with_time ? `${isoDate(row * 2 + 1)}T${pad(9 + (row % 8))}:30` : isoDate(row * 2 + 1) }
    case 'select':
      return options.length ? { value: options[row % options.length] } : { value: null }
    case 'multi_select':
      return options.length ? { value: [options[row % options.length]] } : { value: null }
    case 'checkbox':
      return { value: true }
    case 'rating':
      return { value: 5 - (row % 2) }
    case 'scale':
    case 'slider':
      return { value: Math.round(((property.scale_max ?? property.slider_max ?? 10) + (property.scale_min ?? property.slider_min ?? 0)) * 0.7) }
    case 'url':
      return { value: 'https://example.com' }
    case 'number': {
      if (property.is_rating) return { value: Math.min(property.rating_max_value || 5, 5 - (row % 2)) }
      const rule = TEXT_RULES.find(([pattern]) => pattern.test(label))
      if (rule) return { value: Number(String(rule[1](row, person)).replace(/[^\d.]/g, '')) || row + 1 }
      return { value: 1 + (row % 4), generic: true }
    }
    case 'signature':
    case 'files':
      return { value: null, media: property.type }
    case 'text':
    case 'textarea':
    case 'multi_lines':
    case 'rich_text': {
      const rule = TEXT_RULES.find(([pattern]) => pattern.test(label))
      if (rule) return { value: rule[1](row, person) }
      if (property.multi_lines || property.type !== 'text') return { value: NOTES[row % NOTES.length], generic: true }
      return { value: property.required ? 'בהתאם לסיכום' : null, generic: Boolean(property.required) }
    }
    default:
      return { value: null }
  }
}

// ---------------------------------------------------------------------------
// Targets

// A target is a Playwright selector string, or one of
// { field } { block } { testid } { role, name } { label } { text } { placeholder } { css },
// optionally with { within: <target>, nth, exact }.
export function locate(page, spec, ctx) {
  if (spec == null) throw new Error('missing target')
  if (typeof spec === 'string') return page.locator(spec).first()
  const root = spec.within ? locate(page, spec.within, ctx) : page
  let locator
  if (spec.field !== undefined) locator = fieldBlock(root, ctx, spec.field)
  else if (spec.block !== undefined) locator = root.getByTestId(`open-form-field-${resolveBlock(requireForm(ctx, 'block').properties, spec.block).id}`)
  else if (spec.testid) locator = root.getByTestId(spec.testid)
  else if (spec.role) locator = root.getByRole(spec.role, spec.name === undefined ? {} : { name: spec.name, exact: spec.exact ?? false })
  else if (spec.label) locator = root.getByLabel(spec.label, { exact: spec.exact ?? false })
  else if (spec.text) locator = root.getByText(spec.text, { exact: spec.exact ?? false })
  else if (spec.placeholder) locator = root.getByPlaceholder(spec.placeholder, { exact: spec.exact ?? false })
  else if (spec.css) locator = root.locator(spec.css)
  else throw new Error(`unknown target ${JSON.stringify(spec)}`)
  return spec.nth === undefined ? locator.first() : locator.nth(spec.nth)
}

// The owner's PDF export of the open response: a signed link to the file.
// Returns the link and the end of the cut that hides the server's work. One
// response's export opens on PDF: the format is clicked only when it did not.
export async function ownerPdfLink(s) {
  const detail = s.page.getByTestId('submission-detail-dialog')
  await s.click(detail.getByTestId('submission-export-trigger'), { after: 600 })
  const modal = s.page.getByTestId('submission-export-modal')
  const radio = modal.getByRole('radio', { name: /PDF/ })
  if (!(await radio.isChecked({ timeout: 5000 }).catch(() => false))) {
    console.warn('  ! the export did not open on PDF: clicking it')
    await s.click(radio, { after: 350 })
  }
  const pdf = s.page.waitForResponse((r) => r.request().method() === 'GET' && /\/submissions\/\d+\/pdf/.test(r.url().split('?')[0]), { timeout: PDF_REQUEST_MS })
  // The PDF is rendered on the server; the edit cuts the wait.
  const rendered = await s.click(modal.getByTestId('submission-export-submit'), { after: 0, cut: 'pdf' })
  const response = await pdf
  // A 5xx is the stack's (ftv capture records the attempt again), anything else the setup's.
  if (!response.ok()) throw new Error(`PDF export failed (HTTP ${response.status()}): ${response.status() >= 500 ? 'the local stack did not render it' : 'is PDF rendering on in the local stack? (README.md, "Recording")'}`)
  const link = await response.json().catch(() => null)
  if (!link?.url) throw new Error('PDF export failed: the export answered without a link: is PDF rendering on in the local stack? (README.md, "Recording")')
  const result = modal.getByTestId('submission-export-result')
  await result.waitFor({ state: 'visible', timeout: 30000 }).then(() => s.still(result)).catch(() => {})
  return { url: link.url, rendered }
}

// A PDF request may take this long: the render's own limit (FORMY_PDF_TIMEOUT,
// 90 s on the capture stack) and room for a loaded machine.
export const PDF_REQUEST_MS = 150000

// How long a submission may take to be confirmed: past the capture API's 180 s
// PHP time limit, so a response stored with its PDF in the request (a form that
// offers the PDF on its thank-you page) answers or fails first, at any load.
export const SUBMIT_MS = 185000

// Whether a response is the form's submission (not a precognitive validation).
export const isSubmission = (response) => response.request().method() === 'POST'
  && /\/forms\/[^/?#]+\/answer(?:[?#]|$)/.test(response.url())
  && !response.request().headers().precognition

// The file behind a signed PDF link, polled until it is there: while a queue
// is still storing the response the endpoint answers 404, and a file not yet
// rendered is rendered on that request. A 5xx or a request that times out is
// the stack starving under load (form-116: PHP's time limit killed the render),
// asked again `retries` times after `backoff` ms. Returns the file and what it
// took (`ms` from the first request, `polls`, the HTTP `statuses` seen).
export async function pollPdf(page, url, { timeout = 90000, interval = 700, request = PDF_REQUEST_MS, retries = 2, backoff = [3000, 8000] } = {}) {
  const started = Date.now()
  const statuses = []
  let failed = 0
  const fail = (what) => new Error(`the PDF did not download (${what} over ${Math.round((Date.now() - started) / 1000)} s): ${statuses.some((x) => x === 'timed out' || x >= 500) ? 'the local stack did not render it' : 'is PDF rendering on in the local stack? (README.md, "Recording")'}`)
  for (;;) {
    let response
    try {
      response = await page.request.get(url, { timeout: request })
    } catch (error) {
      if (!/timeout|timed out|ECONNRESET|ECONNREFUSED|socket hang up/i.test(error.message)) throw error
      statuses.push('timed out')
      if (failed >= retries) throw fail(`HTTP ${statuses.join(', ')}`)
      await wait(backoff[failed++] ?? backoff.at(-1))
      continue
    }
    statuses.push(response.status())
    if (response.ok() && /pdf/i.test(response.headers()['content-type'] || '')) {
      const body = await response.body()
      return { body, ms: Date.now() - started, polls: statuses.length, statuses }
    }
    if (response.status() >= 500 && failed < retries) {
      await wait(backoff[failed++] ?? backoff.at(-1))
      continue
    }
    if (response.status() !== 404 || Date.now() - started > timeout) throw fail(`HTTP ${statuses.join(', ')}`)
    await wait(interval)
  }
}

// What segments.json keeps of a poll: how long the file took to be ready.
export const readiness = ({ ms, polls, statuses }) => ({
  ms,
  polls,
  ...(statuses.some((status) => status !== 200) ? { statuses: [...new Set(statuses)] } : {}),
})

export const THANK_YOU_NO_PDF = 'the thank-you page has no PDF download button. The product shows it only when the answer to the submit carries pdf_url: pdf_settings.enabled and show_on_thank_you (the seed sets both for showPdf), PDF rendering on in the stack, and a response stored while the respondent waits (today: protected signing, a document template, or editable or partial submissions; a standard form is stored by a queued job and gets no link). Show the owner\'s PDF instead: { showPdf: { source: \'owner\' } } after openSubmission'

// Which fields the PDF view points at: the signatures unless the step says.
export function pdfFocusFields(properties, focus) {
  if (focus === false || focus === null) return []
  if (focus === undefined || focus === 'signatures') return (properties || []).filter((p) => p.type === 'signature')
  return [focus].flat().map((ref) => resolveField(properties, ref))
}

async function showPdf(s, arg, ctx) {
  const { mkdirSync, writeFileSync } = await import('node:fs')
  const { join } = await import('node:path')
  const form = requireForm(ctx, 'showPdf')
  const source = PDF_SOURCES[arg.source] || 'thank-you'
  const at = Number.isFinite(arg.at) ? arg.at : PDF_AT
  const images = arg.focus === 'images'
  ctx.shared.pdfCount = (ctx.shared.pdfCount || 0) + 1
  const name = `pdf-${ctx.shared.pdfCount}.pdf`
  const file = join(ctx.outDir, name)
  const workDir = join(ctx.outDir, 'work', `pdf-${ctx.shared.pdfCount}`)
  mkdirSync(workDir, { recursive: true })
  let button = null
  let url
  let prepared
  if (source === 'owner') {
    const link = await ownerPdfLink(s)
    url = link.url
    prepared = link.rendered
  } else {
    button = s.page.getByTestId('form-pdf-download-button').first()
    await button.waitFor({ state: 'visible', timeout: 20000 }).catch(() => {
      throw new Error(THANK_YOU_NO_PDF)
    })
    url = await button.getAttribute('href')
    // Nothing is tapped before the file is ready: the thank-you page holds
    // still while the link is polled and the viewer is built, and the edit
    // cuts that wait. pdfReady in segments.json keeps how long it was.
    prepared = s.cut('pdf')
  }
  const polled = await pollPdf(s.page, url)
  writeFileSync(file, polled.body)
  const properties = form.properties || []
  const shown = await presentPdf(s, {
    file,
    workDir,
    title: arg.title,
    fields: images ? [] : pdfFocusFields(properties, arg.focus),
    images,
    uploads: properties.filter((p) => p.type === 'files'),
    signatures: properties.filter((p) => p.type === 'signature'),
  })
  // open: 'focus' — the viewer is already scrolled to the first focus when it
  // opens; on the owner's side it opens inside the cut, so the edit cuts from
  // the export straight to the document on its focus.
  const onFocus = arg.open === 'focus' && shown.targets.length > 0
  if (arg.open === 'focus' && !onFocus) console.warn("  ! open: 'focus' found nothing to open on: the PDF opens at the top")
  if (onFocus) await prescrollPdf(s.page, (await pdfGroups(s.page, shown.targets))[0], at)
  const openedInCut = onFocus && !button
  if (openedInCut) {
    await openPdfViewer(s)
    await s.still(s.page.locator('#__rec_pdf'))
  }
  prepared()
  s.mark('pdfReady', { source, ...readiness(polled) })
  if (button) {
    // A beat on the thank-you page, then the real tap; where the link would
    // leave the page, the viewer opens instead.
    await s.pause(ms(arg.dwell, 700))
    await button.evaluate((a) => a.addEventListener('click', (event) => event.preventDefault(), { once: true }))
    await s.click(button, { after: 120 })
  }
  s.mark('pdfView', {
    source,
    file: name,
    title: shown.info.title || null,
    pages: shown.info.pages,
    focus: [...shown.found.filter((f) => f.at).map((f) => f.property.name), ...(shown.attached ? ['images'] : [])],
    ...(shown.targets.length ? { focusPages: [...new Set(shown.targets.map((t) => t.page))] } : {}),
    ...(shown.attached ? { images: shown.attached.count } : {}),
    ...(onFocus ? { open: 'focus' } : {}),
    ...(shown.missing.length ? { missing: shown.missing } : {}),
  })
  await walkPdf(s, {
    targets: shown.targets,
    label: arg.label || null,
    top: ms(arg.top, onFocus ? 1000 : 1200),
    hold: ms(arg.hold, 2600),
    open: !openedInCut,
    at,
  })
}

function requireForm(ctx, step) {
  if (!ctx.form) throw new Error(`${step} needs the seeded demo form; run without --no-seed or pass --seed-file`)
  return ctx.form
}

// The field's whole block (label, help text and input), as the respondent sees it.
function fieldBlock(root, ctx, ref) {
  const property = resolveField(requireForm(ctx, 'field').properties, ref)
  return root.getByTestId(`open-form-field-${property.id}`).first()
}

const inputOf = (page, property) => page.locator(`[id="${property.id}"]`).first()

// ---------------------------------------------------------------------------
// Public form helpers

// Multi-page forms: the field may be on a later page.
async function revealField(s, ctx, property) {
  const block = s.page.getByTestId(`open-form-field-${property.id}`).first()
  for (let page = 0; page < 12; page++) {
    if (await block.isVisible().catch(() => false)) return block
    const next = s.page.getByRole('button', { name: ctx.nextText || 'הבא', exact: true })
    if (!await next.isVisible().catch(() => false)) break
    await s.click(next, { after: 900 })
    await s.settle(400)
  }
  await block.waitFor({ state: 'visible', timeout: 8000 }).catch(() => {
    throw new Error(`field "${property.name}" is not on screen (hidden by logic, or on a page this scene never reaches)`)
  })
  return block
}

// The rows a group of field blocks fills (viewport px): from the top of the
// first to the bottom of the last, as wide as the form's fields on screen, so
// a half-width field's box is its whole row.
export function rowsOf(blocks, fields = []) {
  const group = unionBox(blocks)
  if (!group) return null
  const laid = fields.filter((f) => f.width > 0 && f.height > 0)
  const x = Math.min(group.x, ...laid.map((f) => f.x))
  const right = Math.max(group.x + group.width, ...laid.map((f) => f.x + f.width))
  return { x, y: group.y, width: right - x, height: group.height }
}

// A tour stop of several fields: scrolled into view as a group (not at all when
// it is in view already, or the stop says scroll: false or align: 'none'), then
// their whole rows highlighted as one box.
async function tourRows(s, ctx, stop) {
  const blocks = []
  for (const ref of [stop.fields].flat()) blocks.push(await revealField(s, ctx, resolveField(ctx.form.properties, ref)))
  if (tourScrolls(stop)) await s.scrollToAll(blocks, ms(stop.scroll, TOUR_SCROLL_MS), { block: stop.align || 'center' })
  const boxes = (await Promise.all(blocks.map((block) => s.settledBox(block, { timeout: 1500 })))).filter(Boolean)
  const fields = await s.page.locator('[data-testid^="open-form-field-"]').evaluateAll((elements) => elements.map((element) => {
    const rect = element.getBoundingClientRect()
    return { x: rect.x, y: rect.y, width: rect.width, height: rect.height }
  }))
  await s.focusBox(rowsOf(boxes, fields), { label: stop.label, kind: 'tour' })
}

function displayValue(property, value) {
  if (property.type === 'phone_number') return String(value).replace(/^([A-Z]{2})?\+972/, '0').replace(/\D/g, '')
  if (typeof value === 'number') return String(value)
  return String(value)
}

async function chooseOption(s, property, names) {
  const field = inputOf(s.page, property)
  const list = Array.isArray(names) ? names : [names]
  if (['radiogroup', 'group'].includes(await field.getAttribute('role').catch(() => null)) || property.without_dropdown) {
    for (const name of list) await s.click(field.getByText(name, { exact: true }).first(), { after: 400 })
    return
  }
  await s.click(field, { after: 500 })
  for (const name of list) await s.click(s.page.getByRole('option', { name, exact: true }).first(), { after: 400 })
  if (list.length > 1 || property.type === 'multi_select') {
    await s.page.keyboard.press('Escape')
    await wait(300)
  }
}

async function pickDate(s, property, value) {
  await s.click(inputOf(s.page, property), { after: 500 })
  const day = !value || value === 'today' ? s.page.locator('.vc-day.is-today .vc-day-content').first()
    : s.page.locator(`.vc-day.id-${String(value).slice(0, 10)} .vc-day-content`).first()
  for (let i = 0; i < 24 && !await day.isVisible().catch(() => false); i++) {
    const forward = value && value !== 'today' && String(value).slice(0, 10) > isoDate(0)
    await s.click(s.page.locator(forward ? '.vc-next' : '.vc-prev').first(), { after: 250 })
  }
  await s.click(day, { after: 300 })
  await s.page.keyboard.press('Escape')
  await wait(300)
}

async function signField(s, property, { consent = true, signer } = {}) {
  const wrapper = inputOf(s.page, property)
  const box = wrapper.locator('input[type="checkbox"]')
  if (consent !== false && await box.count() && !await box.first().isChecked().catch(() => false)) await s.click(box.first(), { after: 700 })
  const pad = wrapper.locator('canvas').first()
  await pad.waitFor({ state: 'visible', timeout: 8000 }).catch(() => {
    throw new Error(`the signature pad of "${property.name}" did not open (a consent or identity gate is still closed)`)
  })
  await s.sign(pad, { signer })
}

// A tap or click on a point, logged like Segment.click: in raw mode no ripple
// in the page (the edit draws it) and a tap logged at the touch itself.
async function tapAt(s, x, y) {
  await s.beforeAction()
  const at = { x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 }
  if (s.touch) {
    if (s.raw) {
      await wait(260)
      s.log({ type: 'tap', ...at })
    } else {
      s.log({ type: 'tap', ...at })
      await s.ripple(x, y)
      await wait(260)
    }
    await s.page.touchscreen.tap(x, y)
  } else {
    await s.movePointer(x, y)
    s.log({ type: 'click', ...at })
    if (!s.raw) await s.ripple(x, y)
    await s.page.mouse.click(x, y)
  }
  s.afterAction()
}

// Attaching files as a respondent does: tap the drop zone, pick the files in
// the system chooser, watch them upload, and end on the list of attachments.
// `oneByOne` taps again for each file, on the zone's empty edge so the tap
// never lands on a file already attached.
async function uploadFiles(s, ctx, property, files, { oneByOne = false, label } = {}) {
  const zone = inputOf(s.page, property)
  await zone.waitFor({ state: 'visible', timeout: 10000 })
  if (await zone.getAttribute('data-upload-unavailable') !== null) {
    throw new Error(`file uploads are unavailable on the demo workspace's plan (shown: ${(await zone.innerText()).slice(0, 120)}); the derived plan should be Lite or above: run record.mjs --check and see its plan line`)
  }
  const paths = (Array.isArray(files) ? files : [files]).filter(Boolean).map((f) => ctx.resolvePath(f))
  if (!paths.length) throw new Error('upload needs at least one file')
  if (paths.length > 1 && property.multiple === false) throw new Error(`"${property.name}" takes one file; got ${paths.length}`)
  const chips = zone.locator('div[title]')
  const batches = oneByOne ? paths.map((p) => [p]) : [paths]
  for (const batch of batches) {
    const before = await chips.count()
    const chooser = s.page.waitForEvent('filechooser', { timeout: 10000 })
    if (before === 0) {
      await s.click(zone, { after: 200 })
    } else {
      const { box } = await s.center(zone)
      await tapAt(s, box.x + box.width / 2, box.y + box.height - 6)
    }
    const picker = await chooser
    s.log({ type: 'upload', box: s.vbox(await zone.boundingBox()), files: batch.map((f) => f.split('/').pop()) })
    // The zone shows its own uploading state, then one tile per file; the
    // edit cuts the wait.
    const uploaded = s.cut('upload')
    await picker.setFiles(batch)
    await chips.nth(before + batch.length - 1).waitFor({ state: 'visible', timeout: 60000 })
    await zone.locator('[role="status"]').waitFor({ state: 'detached', timeout: 60000 }).catch(() => {})
    await s.still(chips.nth(before + batch.length - 1))
    uploaded()
    await s.settle(500)
    s.afterAction()
  }
  await s.focus(zone, { label: label || (paths.length > 1 ? `${paths.length} קבצים צורפו` : 'הקובץ צורף'), kind: 'money' })
  await s.pause(1400)
}

async function rate(s, property, value) {
  const stars = inputOf(s.page, property).locator('[role="radio"]')
  await s.click(stars.nth(Math.max(0, Number(value) - 1)), { after: 500 })
}

// ---------------------------------------------------------------------------
// The owner's responses page

async function responsesReady(s, view) {
  const rows = view === 'table' ? s.page.locator('.submissions-grid tbody tr') : s.page.getByTestId('submission-overview-row')
  await rows.first().waitFor({ state: 'visible', timeout: 30000 })
  await s.settle(300)
}

// The overview (cards) or the table, switched on screen when needed.
async function showView(s, view) {
  const toggle = s.page.getByTestId(`submissions-view-${view}`)
  if (!await toggle.isVisible().catch(() => false)) return
  if (await toggle.getAttribute('aria-pressed') === 'true') return
  await s.click(toggle, { after: 900 })
  await responsesReady(s, view)
}

// A column of the responses table: its header and the newest rows below it,
// scrolled into view sideways when needed.
async function focusColumn(s, ctx, ref, { label, kind = 'highlight', rows = 6, ms: hold } = {}) {
  const property = resolveField(requireForm(ctx, 'focus').properties, ref)
  await showView(s, 'table')
  const found = await s.page.evaluate((name) => {
    const norm = (text) => String(text ?? '')
      .replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '')
      .replace(/[\u2010-\u2015\u2212-]/g, '-')
      .replace(/["\u05f4\u201c\u201d]/g, '"')
      .replace(/['\u05f3\u2018\u2019]/g, "'")
      .replace(/\s+/g, ' ')
      .trim()
    const header = [...document.querySelectorAll('.submissions-grid thead th')].find((cell) => norm(cell.textContent).includes(name))
    header?.setAttribute('data-rec-column', '1')
    return Boolean(header)
  }, normalizeLabel(property.name))
  if (!found) throw new Error(`no column "${property.name}" in the responses table (is it hidden?)`)
  const header = s.page.locator('[data-rec-column="1"]').first()
  const inView = await header.evaluate((cell) => {
    const rect = cell.getBoundingClientRect()
    const grid = (cell.closest('.submissions-grid') || cell.closest('table')).getBoundingClientRect()
    return rect.left >= grid.left && rect.right <= grid.right
  })
  if (!inView) {
    // The table glides sideways to the column (frame by frame in a raw recording).
    await s.beforeAction()
    const event = s.log({ type: 'scroll', auto: true })
    event.glide = await s.glide(header, { ms: 900, block: 'nearest', inline: 'center' })
    event.end = Math.round(s.now() * 1000) / 1000
    s.afterAction()
  }
  await s.settledBox(header)
  const box = await header.evaluate((cell, rows) => {
    const table = cell.closest('table')
    const grid = (cell.closest('.submissions-grid') || table).getBoundingClientRect()
    const top = Math.max(grid.top, 0)
    const bottom = Math.min(grid.bottom, window.innerHeight)
    const rects = [cell.getBoundingClientRect()]
    for (const row of [...(table.tBodies[0]?.rows || [])].slice(0, rows)) {
      const td = row.cells[cell.cellIndex]
      if (td) rects.push(td.getBoundingClientRect())
    }
    const visible = rects.filter((r) => r.width > 0 && r.bottom > top && r.top < bottom)
    if (!visible.length) return null
    const x0 = Math.min(...visible.map((r) => r.left))
    const x1 = Math.max(...visible.map((r) => r.right))
    const y0 = Math.max(top, Math.min(...visible.map((r) => r.top)))
    const y1 = Math.min(bottom, Math.max(...visible.map((r) => r.bottom)))
    return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 }
  }, rows)
  await header.evaluate((cell) => cell.removeAttribute('data-rec-column')).catch(() => {})
  await s.focusBox(box, { label: label || property.name, kind })
  if (hold !== undefined) await s.pause(ms(hold, 0))
}

const EXPORT_FORMATS = { xlsx: /XLSX/, csv: /CSV/ }

// The whole table exported: open the export, pick the format, export, and
// end on the ready file (the wait is cut in the edit).
async function exportResponses(s, { format = 'xlsx', label, hold } = {}) {
  // The export sits in the toolbar both views share: the view on screen stays
  // unless it has no export (then the other view is shown first).
  const trigger = s.page.getByTestId('submissions-table').getByTestId('submission-export-trigger').first()
  if (!await trigger.waitFor({ state: 'visible', timeout: 4000 }).then(() => true, () => false)) {
    for (const view of ['table', 'overview']) {
      await showView(s, view).catch(() => {})
      if (await trigger.isVisible().catch(() => false)) break
    }
  }
  await s.click(trigger, { after: 900 })
  const modal = s.page.getByTestId('submission-export-modal')
  await modal.waitFor({ state: 'visible', timeout: 15000 })
  await s.settle(300)
  const option = modal.getByTestId('submission-export-format').getByRole('radio', { name: EXPORT_FORMATS[format] })
  if (await option.getAttribute('aria-checked') !== 'true' && !await option.isChecked().catch(() => false)) await s.click(option, { after: 600 })
  const exported = await s.click(modal.getByTestId('submission-export-submit'), { after: 0, cut: 'export' })
  const result = modal.getByTestId('submission-export-result')
  await result.or(modal.getByTestId('submission-export-error')).first().waitFor({ state: 'visible', timeout: 120000 })
  if (await modal.getByTestId('submission-export-error').isVisible().catch(() => false)) {
    throw new Error(`the export failed: ${(await modal.getByTestId('submission-export-error').innerText()).slice(0, 200)}`)
  }
  await s.still(result)
  exported()
  await s.settle(400)
  await s.focus(result, { label: label || (format === 'xlsx' ? 'קובץ Excel מוכן' : 'הקובץ מוכן'), kind: 'money' })
  await s.pause(ms(hold, 1800))
}

// One field as a respondent fills it, by its type.
export async function fillField(s, ctx, property, value) {
  await revealField(s, ctx, property)
  const v = value === 'auto' || value === undefined
    ? answerFor(property, ctx.respondentRow ?? 0, partyIndex(ctx.form.properties, property)).value
    : value
  switch (property.type) {
    case 'select':
    case 'multi_select':
      return chooseOption(s, property, v)
    case 'date':
      return pickDate(s, property, v)
    case 'checkbox':
      if (v === false) return
      return s.click(inputOf(s.page, property), { after: 500 })
    case 'signature':
      return signField(s, property)
    case 'files':
      return uploadFiles(s, ctx, property, v)
    case 'rating':
      return rate(s, property, v)
    case 'number':
      if (property.is_rating) return rate(s, property, v)
      return s.type(s.page.locator(`[name="${property.id}"], [id="${property.id}"]`).first(), displayValue(property, v), { clear: true })
    default:
      return s.type(s.page.locator(`[name="${property.id}"], [id="${property.id}"]`).first(), displayValue(property, v), { clear: true })
  }
}

function fillEntries(arg) {
  if (Array.isArray(arg)) return arg.map((entry) => (typeof entry === 'string' ? [entry, 'auto'] : [entry.field, entry.value ?? 'auto']))
  return Object.entries(arg || {})
}

// ---------------------------------------------------------------------------
// Steps. `nav` steps may run before the screencast starts (the clip opens on a
// settled page); `owner` steps need the signed-in demo account.

const ms = (value, fallback) => (value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value)) ? Number(value) : fallback)
// A tour stop's scroll and dwell (ms): the edit may play a tour up to 1.8x faster, and a label
// must stay readable (>= 1.2 s) on its own field until the next scroll starts.
// A stop with scroll: false or align: 'none' rings what is on screen, the page still.
export const TOUR_ALIGN = ['center', 'start', 'end', 'none']
const tourScrolls = (stop) => stop.scroll !== false && stop.align !== 'none'
export const TOUR_SCROLL_MS = 400
export const TOUR_DWELL_MS = 2200
const argObject = (arg) => (arg && typeof arg === 'object' && !Array.isArray(arg) ? arg : {})

// A focus argument: a target, or { target, label, kind }, or a target object
// with label/kind beside it ({ text: '…', label: '…' }). A lone { label } is a
// target found by its label.
function focusArg(arg) {
  if (!arg || typeof arg !== 'object' || Array.isArray(arg)) return { target: arg }
  if ('target' in arg) return arg
  const { label, kind, scroll, ms: hold, ...target } = arg
  if (!Object.keys(target).length) return { target: arg }
  return { target, label, kind, scroll, ms: hold }
}

// URL prefill: the query the public form reads as-is (useFormInitialization).
export function prefillQuery(properties, prefill) {
  const query = new URLSearchParams()
  for (const [ref, raw] of Object.entries(prefill || {})) {
    const property = resolveField(properties, ref)
    const value = storedValue(property, raw)
    if (value === null || value === undefined || value === 'auto') continue
    if (property.type === 'checkbox') {
      if (value) query.set(property.id, 'true')
    } else if (Array.isArray(value)) {
      for (const item of value) query.append(`${property.id}[]`, String(item))
    } else {
      query.set(property.id, typeof value === 'object' ? JSON.stringify(value) : String(value))
    }
  }
  return query
}

export const STEPS = {
  // -- markers and timing
  say: {
    doc: "say: '<line id>' — where a narration line of script.json starts (also { id, text }).",
    run: (s, arg) => {
      const id = typeof arg === 'object' ? arg.id : String(arg)
      s.say(typeof arg === 'object' && arg.text ? arg.text : id, { id })
    },
  },
  chapter: { doc: "chapter: '<title>' — a chapter mark.", run: (s, arg) => s.chapter(String(arg)) },
  quiet: { doc: 'quiet: true — ends the current line early.', run: (s) => s.quiet() },
  wait: { doc: 'wait: <ms> — hold the screen.', run: (s, arg) => s.pause(ms(arg, 800)) },
  settle: { doc: 'settle: <ms> — wait for the network to go idle, then <ms>.', run: (s, arg) => s.settle(ms(arg, 600)) },

  // -- navigation
  goto: {
    doc: "goto: '/path' | url | { url, settle } — open a page of the local stack.",
    nav: true,
    run: (s, arg, ctx) => {
      const { url, settle } = typeof arg === 'string' ? { url: arg } : arg
      return s.goto(ctx.abs(url), { settle: ms(settle, 900) })
    },
  },
  openForm: {
    doc: "openForm: { prefill: { <field>: value }, scrollTo: <field or block> } — the demo form as a respondent sees it. prefill fills fields through the link ('today' for a date, a local phone number); scrollTo opens the page there.",
    nav: true,
    run: async (s, arg, ctx) => {
      const form = requireForm(ctx, 'openForm')
      const { prefill, scrollTo, settle } = argObject(arg)
      const query = prefillQuery(form.properties, prefill)
      await s.goto(`${ctx.base}/forms/${form.slug}${query.size ? `?${query}` : ''}`, { settle: ms(settle, 1200) })
      await s.page.locator('[data-testid^="open-form-field-"]').first().waitFor({ state: 'visible', timeout: 20000 })
      // a form that focuses its first field as it loads would show a focus ring (and a caret) on it
      await s.blurActive()
      if (scrollTo === undefined) return
      const block = await revealField(s, ctx, resolveProperty(form.properties, scrollTo))
      if (ctx.preparing) {
        // Before the clip starts: jump, so the first frame is already there.
        await block.evaluate((element) => element.scrollIntoView({ block: 'center' }))
        await s.settle(400)
      } else {
        await s.scrollTo(block, 1100, { block: 'center' })
      }
    },
  },
  openTemplatePage: {
    doc: 'openTemplatePage: { preview: true } — the public template page; preview scrolls to the live preview.',
    nav: true,
    run: async (s, arg, ctx) => {
      await s.goto(`${ctx.base}/templates/${ctx.template}`, { settle: 1200 })
      if (argObject(arg).preview) {
        const preview = s.page.getByTestId('template-preview-clip')
        await s.scrollTo(preview, 1100, { block: 'center' })
        await s.focus(preview, { label: 'תצוגה מקדימה', kind: 'highlight' })
      }
    },
  },
  openEditor: {
    doc: 'openEditor: {} — the demo form in the editor (owner).',
    nav: true,
    owner: true,
    run: async (s, arg, ctx) => {
      await s.goto(`${ctx.base}/forms/${requireForm(ctx, 'openEditor').slug}/edit`, { settle: 1500 })
      await s.page.getByTestId('save-form-button').waitFor({ state: 'visible', timeout: 30000 })
    },
  },
  editorGlance: {
    doc: 'editorGlance: { ms: 2500, label } — a short look at the form in the editor (owner, at most 2–3 s).',
    nav: true,
    owner: true,
    run: async (s, arg, ctx) => {
      if (!s.page.url().includes('/edit')) await STEPS.openEditor.run(s, {}, ctx)
      const preview = s.page.locator('[data-testid="form-editor-preview"], .form-editor-preview').first()
      await s.focus(preview, { label: argObject(arg).label || 'הטופס בעורך', kind: 'highlight' })
      await s.pause(ms(argObject(arg).ms, 2500))
    },
  },
  openResponses: {
    doc: "openResponses: { view: 'overview' | 'table' } — the demo form's responses (owner): the overview cards, or the table for columns.",
    nav: true,
    owner: true,
    run: async (s, arg, ctx) => {
      const form = requireForm(ctx, 'openResponses')
      const { view } = argObject(arg)
      if (view) {
        // The page keeps its view per form in localStorage (useTableColumnPreferences).
        await s.page.addInitScript(({ key, view }) => {
          try {
            const prefs = JSON.parse(localStorage.getItem(key) || 'null') || { columns: {}, globalSizing: {} }
            localStorage.setItem(key, JSON.stringify({ ...prefs, viewMode: view }))
          } catch {
            // storage unavailable: the default view stays
          }
        }, { key: `table-prefs-${form.id}`, view })
      }
      await s.goto(`${ctx.base}/forms/${form.slug}/show/submissions`, { settle: 2000 })
      await responsesReady(s, view === 'table' ? 'table' : 'overview')
    },
  },
  openShare: {
    doc: 'openShare: {} — the share page with the form link (owner).',
    nav: true,
    owner: true,
    run: (s, arg, ctx) => s.goto(`${ctx.base}/forms/${requireForm(ctx, 'openShare').slug}/show/share`, { settle: 1500 }),
  },
  openIntegrations: {
    doc: 'openIntegrations: {} — the integrations page, e.g. for the email notification (owner).',
    nav: true,
    owner: true,
    run: (s, arg, ctx) => s.goto(`${ctx.base}/forms/${requireForm(ctx, 'openIntegrations').slug}/show/integrations`, { settle: 1500 }),
  },

  // -- low-level actions
  click: {
    doc: "click: <target> | { target, after, force, label, until } — click or tap. The video names the control in a tap label: its own name by default, label: '…' to say it better, label: false for none. until: <target> when the press starts a wait (a save, a spinner, a new page): the edit cuts from the press to the moment <target> shows and is still.",
    run: async (s, arg, ctx) => {
      const { target, after, force, label, until } = arg && typeof arg === 'object' && 'target' in arg ? arg : { target: arg }
      const control = locate(s.page, target, ctx)
      if (until === undefined) return s.click(control, { after: ms(after, 700), force: Boolean(force), label })
      const shown = await s.click(control, { after: 0, force: Boolean(force), label, cut: 'click' })
      const next = locate(s.page, until, ctx)
      await next.waitFor({ state: 'visible', timeout: 60000 })
      await s.still(next)
      shown()
      await s.settle(400)
      await s.pause(ms(after, 700))
    },
  },
  hover: { doc: 'hover: <target> — move the pointer onto it (desktop).', run: (s, arg, ctx) => s.hover(locate(s.page, arg, ctx)) },
  type: {
    doc: 'type: { target, text, clear } — click and type. A target that does not take text itself (a field block, a phone field\'s wrapper) is typed into at the input inside it: a phone\'s number box, else the first visible input.',
    run: (s, arg, ctx) => s.type(locate(s.page, arg.target, ctx), String(arg.text), { clear: Boolean(arg.clear) }),
  },
  press: {
    doc: "press: 'Enter' | { key, after } — a key into whatever has focus.",
    run: (s, arg) => (typeof arg === 'string' ? s.press(arg) : s.press(arg.key, { after: ms(arg.after, 0) })),
  },
  scroll: {
    doc: 'scroll: <px> | <target> | { by, ms } | { to: <target>, block, ms } — smooth scroll.',
    run: (s, arg, ctx) => {
      if (typeof arg === 'number') return s.scrollBy(arg)
      if (arg && typeof arg === 'object' && 'by' in arg) return s.scrollBy(Number(arg.by), ms(arg.ms, 900))
      const { to, block, ms: duration } = arg && typeof arg === 'object' && 'to' in arg ? arg : { to: arg }
      return s.scrollTo(locate(s.page, to, ctx), ms(duration, 1000), { block: block || 'center' })
    },
  },
  focus: {
    doc: "focus: <target> | { target, label, kind } | { text: '…' } | { column: <field> } — tell the camera what the narration is about. No pointer move; an off-screen target is scrolled into view; a column focuses that column of the responses table (switching to the table view). With a label the video draws a labelled box; with neither label nor kind the camera only moves (ftv build warns: say kind: 'camera' when that is the intent).",
    run: async (s, arg, ctx) => {
      if (arg && typeof arg === 'object' && arg.column !== undefined) return focusColumn(s, ctx, arg.column, arg)
      const { target, label, kind, scroll, ms: hold } = focusArg(arg)
      const locator = locate(s.page, target, ctx)
      if (scroll !== false) await s.center(locator).catch(() => {})
      await s.focus(locator, { label, kind })
      if (hold !== undefined) await s.pause(ms(hold, 0))
    },
  },
  highlight: {
    doc: 'highlight: { field | target, label, ms } — a highlighted stop on screen, scrolled into view.',
    run: async (s, arg, ctx) => {
      const target = arg.field !== undefined ? { field: arg.field } : arg.target
      const locator = locate(s.page, target, ctx)
      await s.center(locator)
      await s.focus(locator, { label: arg.label, kind: 'highlight' })
      await s.pause(ms(arg.ms, 1600))
    },
  },
  shot: {
    doc: "shot: 'thumb' — the thumbnail frame (full device pixels).",
    run: async (s, arg, ctx) => {
      ctx.shared.thumbnailShot = await s.shot()
      ctx.shared.thumbnailPortrait = s.kind === 'phone'
    },
  },
  run: {
    doc: 'run: async (s, ctx) => {} — an escape hatch for one-off flows; s is the recorder Segment.',
    run: (s, fn, ctx) => fn(s, ctx),
  },

  // -- the public form
  tour: {
    doc: "tour: [{ field | fields | block | target, label, ms, scroll, align }] — a calm tour of what is inside: scroll to each stop and highlight it (block: a text block by its name, e.g. 'פרטי האירוע'; fields: a list of fields shown as one stop, their whole rows in one box). Each scroll is one eased glide over its time. Dwell-heavy by default: the scroll takes 400 ms (scroll) and each stop is held 2200 ms (ms), so a stop still reads ≥ 1.2 s in an edit that plays the tour up to 1.8× faster. align: center (default), start, end, or none; scroll: false (or align: 'none') rings the stop where it is, the page still, and a fields stop already in view is not scrolled either.",
    run: async (s, stops, ctx) => {
      // A guided look needs no pointer on the content, and no focus ring on a field.
      await s.hidePointer()
      await s.blurActive()
      for (const stop of stops) {
        if (stop.fields !== undefined) {
          await tourRows(s, ctx, stop)
          await s.pause(ms(stop.ms, TOUR_DWELL_MS))
          continue
        }
        const target = stop.field !== undefined ? { field: stop.field } : stop.block !== undefined ? { block: stop.block } : stop.target
        const locator = locate(s.page, target, ctx)
        if (stop.field !== undefined) await revealField(s, ctx, resolveField(ctx.form.properties, stop.field))
        else if (stop.block !== undefined) await revealField(s, ctx, resolveBlock(ctx.form.properties, stop.block))
        if (tourScrolls(stop)) await s.scrollTo(locator, ms(stop.scroll, TOUR_SCROLL_MS), { block: stop.align || 'center' })
        await s.focus(locator, { label: stop.label, kind: 'tour' })
        await s.pause(ms(stop.ms, TOUR_DWELL_MS))
      }
    },
  },
  fill: {
    doc: "fill: { <field>: value | 'auto' } or [<field>, { field, value }] — fill fields in order, by type.",
    run: async (s, arg, ctx) => {
      for (const [ref, value] of fillEntries(arg)) await fillField(s, ctx, resolveField(ctx.form.properties, ref), value)
    },
  },
  choose: {
    doc: 'choose: { field, option } — pick an option (radio buttons or a dropdown; an array for multi-select).',
    run: async (s, arg, ctx) => {
      const property = resolveField(ctx.form.properties, arg.field)
      await revealField(s, ctx, property)
      await chooseOption(s, property, arg.option)
    },
  },
  pickDate: {
    doc: "pickDate: { field, date: 'today' | 'YYYY-MM-DD' } — through the date picker.",
    run: async (s, arg, ctx) => {
      const property = resolveField(ctx.form.properties, arg.field)
      await revealField(s, ctx, property)
      await pickDate(s, property, arg.date || 'today')
    },
  },
  check: {
    doc: "check: '<field>' | { field } — tick a checkbox field.",
    run: async (s, arg, ctx) => {
      const property = resolveField(ctx.form.properties, arg?.field ?? arg)
      await revealField(s, ctx, property)
      await s.click(inputOf(s.page, property), { after: 500 })
    },
  },
  sign: {
    doc: "sign: '<field>' | { field, label, consent, signer } — the consent box when there is one (consent: false leaves it), then a handwritten signature (finger on the phone). signer names who signs, for the edit. Each signature of a recording is drawn in its own hand, varied by the signer's name.",
    money: true,
    run: async (s, arg, ctx) => {
      const { field, label, consent, signer } = arg && typeof arg === 'object' ? arg : { field: arg }
      const property = resolveField(ctx.form.properties, field)
      await revealField(s, ctx, property)
      await s.focus(inputOf(s.page, property), { label: label || property.name, kind: 'money' })
      if (signer) s.mark('signer', { name: String(signer), field: property.id })
      await signField(s, property, { consent, signer })
    },
  },
  handover: {
    doc: 'handover: { ms } — the phone changes hands (a two-party form): a marker the edit shows as the phone card sliding to the other side; holds briefly.',
    run: async (s, arg) => {
      s.mark('handover')
      await s.pause(ms(argObject(arg).ms, 700))
    },
  },
  upload: {
    doc: 'upload: { field, files: [...], oneByOne, label } — tap the drop zone, attach files (paths relative to the scenes file), end on the attached list.',
    money: true,
    run: async (s, arg, ctx) => {
      const property = resolveField(ctx.form.properties, arg.field)
      await revealField(s, ctx, property)
      await uploadFiles(s, ctx, property, arg.files ?? arg.file, { oneByOne: Boolean(arg.oneByOne), label: arg.label })
    },
  },
  rate: {
    doc: 'rate: { field, value } — a star rating.',
    run: async (s, arg, ctx) => {
      const property = resolveField(ctx.form.properties, arg.field)
      await revealField(s, ctx, property)
      await rate(s, property, arg.value ?? 5)
    },
  },
  pay: {
    doc: 'pay: { field | target, label } — highlight the payment block (a local stack takes no real payment).',
    money: true,
    run: (s, arg, ctx) => STEPS.highlight.run(s, { ms: 2200, ...arg }, ctx),
  },
  next: {
    doc: 'next: {} — the next page of a multi-page form.',
    run: (s, arg, ctx) => s.click(s.page.getByRole('button', { name: ctx.nextText || 'הבא', exact: true }), { after: 900 }),
  },
  submit: {
    doc: 'submit: { hold } — send, wait for the confirmation screen, hold it.',
    run: async (s, arg, ctx) => {
      const form = requireForm(ctx, 'submit')
      const name = form.submit_button_text || 'שליחה'
      // The submission's HTTP status names a stack failure (a 5xx, or no answer
      // in time: a loaded machine), which ftv capture records again; a form
      // that refused the answers is the scene's.
      let status = null
      const answered = s.page.waitForResponse(isSubmission, { timeout: SUBMIT_MS })
        .then((response) => { status = response.status() }, () => {})
      // From the press straight to the settled confirmation: the request, the
      // button's spinner and the page's fade in are a wait the edit cuts.
      const sent = await s.click(s.page.getByRole('button', { name, exact: true }).last(), { after: 0, cut: 'submit' })
      const success = s.page.locator('.form-success-page').first()
      const shown = success.waitFor({ state: 'visible', timeout: SUBMIT_MS }).then(() => true, () => false)
      // A refusal fails at once, once the page has had 3 s to show why.
      const refused = answered.then(() => (status >= 400 ? new Promise((resolve) => setTimeout(() => resolve(false), 3000)) : shown))
      if (!(await Promise.race([shown, refused]))) {
        const errors = (await s.page.locator('.has-error, [role="alert"]').allInnerTexts().catch(() => [])).map((t) => t.trim()).filter(Boolean)
        const http = status ? `HTTP ${status}` : `no answer in ${SUBMIT_MS / 1000} s: timed out`
        throw new Error(`the form was not accepted (${http})${errors.length ? `: ${errors.join(' | ').slice(0, 300)}` : ''}`)
      }
      await s.still(success)
      sent()
      await s.settle(400)
      await s.pause(ms(argObject(arg).hold, 2200))
    },
  },

  // -- the owner's side
  openSubmission: {
    doc: 'openSubmission: { row, focus: [<field>...], label } — open one response (row 0 is the newest) and point at answers: files, a signature, any field.',
    owner: true,
    run: async (s, arg, ctx) => {
      const { row = 0, focus, label } = argObject(arg)
      await showView(s, 'overview')
      const rowLocator = s.page.getByTestId('submission-overview-row').nth(row)
      await s.hover(rowLocator)
      await s.click(rowLocator.getByTestId('submission-view-button'), { after: 1600 })
      const detail = s.page.getByTestId('submission-detail-dialog')
      await detail.waitFor({ state: 'visible', timeout: 20000 })
      await s.settle(400)
      for (const ref of [focus].flat().filter((x) => x !== undefined && x !== null)) {
        const property = resolveField(ctx.form.properties, ref)
        const answer = detail.getByTestId('submission-answers').locator(':scope > div')
          .filter({ has: s.page.locator('dt').filter({ hasText: normalizeLabel(property.name).slice(0, 60) }) }).first()
        await s.scrollTo(answer, 1100, { block: 'center' })
        await s.focus(answer, { label: label || property.name, kind: 'highlight' })
        await s.pause(1600)
      }
      await s.pause(800)
    },
  },
  openPdf: {
    doc: "openPdf: { page: 'auto' | 'first' | 'last' | <n>, seconds, hold } — download the open response as PDF; every page is kept (pdf-page-<n>.png) and one becomes a still after this segment: by default ('auto') the page with the signatures, else page 1 (showPdf shows the whole PDF on screen instead).",
    owner: true,
    run: async (s, arg, ctx) => {
      const options = argObject(arg)
      const { url, rendered } = await ownerPdfLink(s)
      ctx.shared.pdf = `${ctx.outDir}/response.pdf`
      const { writeFileSync } = await import('node:fs')
      const polled = await pollPdf(s.page, url)
      writeFileSync(ctx.shared.pdf, polled.body)
      const info = pdfInfo(ctx.shared.pdf)
      const auto = options.page === undefined || options.page === 'auto'
      ctx.shared.pdfPage = pickPdfPage(options.page, {
        pages: info.pages,
        layout: auto ? pdfLayout(ctx.shared.pdf) : [],
        properties: ctx.form?.properties || [],
      })
      rendered()
      s.mark('pdfReady', { source: 'owner', ...readiness(polled) })
      // Where the PDF page (a still after this segment) takes over in the edit.
      s.mark('pdf', { file: `pdf-page-${ctx.shared.pdfPage}.png`, page: ctx.shared.pdfPage, pages: info.pages })
      await s.pause(ms(options.hold, 1600))
    },
  },
  showPdf: {
    doc: "showPdf: { source: 'thank-you' | 'owner', focus: 'signatures' | 'images' | [<field>...] | false, open: 'top' | 'focus', at, label, top, hold, dwell } — the response's real PDF, the file the product generated for it: from the thank-you page's download button (after submit; the seed turns the PDF settings on, and the product offers the button only for responses it stores while the respondent waits) or the owner's PDF export (after openSubmission). The link is polled until the file is ready, then tapped after a beat (dwell ms); the wait is cut in the edit and its length kept as pdfReady in segments.json. Every page is shown the way a phone shows a downloaded PDF; it holds on page 1 (top ms), scrolls calmly to the focus fields (default: the signatures, wherever they are; 'images': the pictures attached to the upload field, as one box, never a signature), settles and holds a money focus on them (hold ms). open: 'focus' opens it already on the first focus (the owner's viewer opens inside the cut), with a shorter rest (top, default 1000 ms) before the ring; at (0.15–0.85, default 0.46) is where the focus's centre sits in the view.",
    money: true,
    run: (s, arg, ctx) => showPdf(s, argObject(arg), ctx),
  },
  exportResponses: {
    doc: "exportResponses: { format: 'xlsx' | 'csv', label, hold } — export every response (owner): open the export, pick the format, export, and end on the ready file; the wait is cut in the edit.",
    owner: true,
    money: true,
    run: (s, arg) => exportResponses(s, argObject(arg)),
  },
}

const MARKERS = new Set(['say', 'chapter', 'quiet', 'wait', 'settle', 'handover'])

// ---------------------------------------------------------------------------
// Validation and compilation

const stepName = (step) => (step && typeof step === 'object' && !Array.isArray(step) ? Object.keys(step) : [])

export function validateScenes(def) {
  const errors = []
  const warnings = []
  if (!def || typeof def !== 'object') return { errors: ['the scenes file has no default export object'], warnings }
  if (!def.template || !/^[a-z0-9][a-z0-9-]*$/.test(def.template)) errors.push('template: the template slug is required')
  if (!Array.isArray(def.segments) || !def.segments.length) errors.push('segments: at least one segment is required')
  const seed = def.seed || {}
  const isMap = (value) => value && typeof value === 'object' && !Array.isArray(value)
  const isRows = (value) => Array.isArray(value) && value.every(isMap)
  if (!isMap(seed)) errors.push('seed: an object')
  if (seed.plan !== undefined && seed.plan !== 'auto' && !PUBLIC_PLANS.includes(seed.plan)) {
    errors.push(seed.plan === 'enterprise'
      ? "seed.plan: 'enterprise' (ללא הגבלה) is the internal all-features tier, never shown in a video; leave seed.plan out and the lowest public plan that shows the scenes is used"
      : `seed.plan: ${JSON.stringify(seed.plan)} is not a public plan (${PUBLIC_PLANS.join(', ')}, or 'auto', the default)`)
  }
  if (seed.features !== undefined) {
    for (const feature of [seed.features].flat()) if (!(feature in FEATURE_PLANS)) errors.push(`seed.features: ${JSON.stringify(feature)} is no feature of a public plan (${Object.keys(FEATURE_PLANS).join(', ')})`)
  }
  if (seed.submissions !== undefined && !(Number.isInteger(seed.submissions) && seed.submissions >= 0) && !isRows(seed.submissions)) errors.push('seed.submissions: a count (0–25) or a list of responses keyed by field')
  if (seed.answers !== undefined && !isMap(seed.answers) && !isRows(seed.answers)) errors.push('seed.answers: an object keyed by field (every response) or a list of responses')
  if (seed.rows !== undefined && !isRows(seed.rows)) errors.push('seed.rows: a list of responses keyed by field')
  if (seed.files !== undefined && !isMap(seed.files)) errors.push('seed.files: an object keyed by file field')
  if (seed.autofill !== undefined && !['required', 'all', 'none'].includes(seed.autofill)) errors.push("seed.autofill: 'required' (default), 'all' or 'none'")
  if (seed.owner !== undefined && !(isMap(seed.owner) && ['name', 'workspace'].every((k) => seed.owner[k] === undefined || typeof seed.owner[k] === 'string'))) errors.push('seed.owner: { name, workspace } (strings)')
  if (seed.title !== undefined && seed.title !== null && typeof seed.title !== 'string') errors.push('seed.title: the form title, a string')
  if (seed.settings !== undefined) {
    if (!isMap(seed.settings)) errors.push('seed.settings: an object of form settings')
    else for (const key of Object.keys(seed.settings)) if (!FORM_SETTINGS.has(key)) errors.push(`seed.settings.${key}: not a setting the seed sets (${[...FORM_SETTINGS].join(', ')})`)
    if (isMap(seed.settings) && seed.settings.pdf_settings !== undefined && !isMap(seed.settings.pdf_settings)) errors.push('seed.settings.pdf_settings: an object')
  }
  const customise = seed.customise ?? seed.customize
  if (customise !== undefined && customise !== null) {
    if (!isMap(customise)) errors.push('seed.customise: { blocks, help, fields, remove }')
    else {
      for (const key of Object.keys(customise)) if (!['blocks', 'help', 'fields', 'remove'].includes(key)) errors.push(`seed.customise.${key}: unknown (blocks, help, fields, remove)`)
      for (const key of ['blocks', 'help', 'fields']) if (customise[key] !== undefined && !isMap(customise[key])) errors.push(`seed.customise.${key}: an object keyed by ${key === 'blocks' ? 'block' : 'field'}`)
      if (customise.remove !== undefined && ![customise.remove].flat().every((ref) => typeof ref === 'string')) errors.push('seed.customise.remove: a list of field or block names')
    }
  }
  if (isMap(seed)) {
    const normalized = normalizeSeed(seed)
    if (normalized.count > 25 || normalized.rows.length > 25) errors.push(`seed: at most 25 earlier responses (got ${Math.max(normalized.count, normalized.rows.length)})`)
  }
  const says = []
  let thumbs = 0
  for (const [i, segment] of (def.segments || []).entries()) {
    const where = `segments[${i}]`
    if (!['desktop', 'phone'].includes(segment.kind)) errors.push(`${where}.kind must be desktop or phone`)
    if (segment.as && !['owner', 'visitor'].includes(segment.as)) errors.push(`${where}.as must be owner or visitor`)
    if (segment.label !== undefined && segment.label !== null && typeof segment.label !== 'string'
      && !(isMap(segment.label) && typeof segment.label.title === 'string' && ['string', 'undefined'].includes(typeof segment.label.note))) {
      errors.push(`${where}.label: a string or { title, note }`)
    }
    if (!Array.isArray(segment.steps) || !segment.steps.length) {
      errors.push(`${where}.steps: at least one step`)
      continue
    }
    let actions = 0
    for (const [j, step] of segment.steps.entries()) {
      const keys = stepName(step)
      const at = `${where}.steps[${j}]`
      if (keys.length !== 1) {
        errors.push(`${at}: a step is an object with exactly one key, got ${JSON.stringify(step)?.slice(0, 80)}`)
        continue
      }
      const [name] = keys
      if (!STEPS[name]) {
        errors.push(`${at}: unknown step "${name}". Steps: ${Object.keys(STEPS).join(', ')}`)
        continue
      }
      const arg = step[name]
      if (name === 'say') says.push(typeof arg === 'object' ? arg.id : String(arg))
      if (name === 'shot') thumbs++
      if (!MARKERS.has(name)) actions++
      if (['tour'].includes(name) && !Array.isArray(arg)) errors.push(`${at}: tour takes a list of stops`)
      if (name === 'tour' && Array.isArray(arg)) {
        for (const stop of arg) {
          if (!isMap(stop) || (stop.field === undefined && stop.fields === undefined && stop.block === undefined && stop.target === undefined)) errors.push(`${at}: every tour stop needs field, fields, block or target`)
          else if (stop.fields !== undefined && !(Array.isArray(stop.fields) && stop.fields.length)) errors.push(`${at}: a tour stop's fields is a list of fields`)
          if (isMap(stop) && stop.align !== undefined && !TOUR_ALIGN.includes(stop.align)) errors.push(`${at}: a tour stop's align is ${TOUR_ALIGN.join(', ')}`)
          if (isMap(stop) && stop.scroll !== undefined && stop.scroll !== false && !(Number.isFinite(stop.scroll) && stop.scroll >= 0)) errors.push(`${at}: a tour stop's scroll is its glide in ms, or false for none`)
        }
        if (!arg.length) warnings.push(`${at}: the tour has no stops yet`)
      }
      if (name === 'openResponses' && arg?.view !== undefined && !['overview', 'table'].includes(arg.view)) errors.push(`${at}: view is 'overview' or 'table'`)
      if (name === 'exportResponses' && arg?.format !== undefined && !EXPORT_FORMATS[arg.format]) errors.push(`${at}: format is ${Object.keys(EXPORT_FORMATS).join(' or ')}`)
      if (name === 'openForm' && arg?.prefill !== undefined && !isMap(arg.prefill)) errors.push(`${at}: prefill is an object keyed by field`)
      if (name === 'sign' && arg?.consent !== undefined && typeof arg.consent !== 'boolean') errors.push(`${at}: consent is true or false`)
      if (['sign', 'check'].includes(name) && !(typeof arg === 'string' || arg?.field !== undefined)) errors.push(`${at}: ${name} needs a field ('<label>' or { field })`)
      if (['choose', 'pickDate', 'upload', 'rate'].includes(name) && !(arg && arg.field !== undefined)) errors.push(`${at}: ${name} needs { field }`)
      if (name === 'upload' && !(arg?.files || arg?.file)) errors.push(`${at}: upload needs { files: [...] }`)
      if (name === 'type' && !(arg && arg.target !== undefined && arg.text !== undefined)) errors.push(`${at}: type needs { target, text }`)
      if (name === 'click' && isMap(arg) && 'target' in arg && arg.until !== undefined && !(typeof arg.until === 'string' || isMap(arg.until))) errors.push(`${at}: until is a target ('<selector>' or { text }, { testid }, …)`)
      if (name === 'run' && typeof arg !== 'function') errors.push(`${at}: run takes a function`)
      if (name === 'fill' && !Array.isArray(arg) && (!arg || typeof arg !== 'object')) errors.push(`${at}: fill takes { field: value } or a list`)
      if (name === 'fill' && fillEntries(arg).length === 0) warnings.push(`${at}: fill has no fields yet`)
      if (name === 'editorGlance' && ms(arg?.ms, 2500) > 3000) warnings.push(`${at}: the editor beat is at most 2–3 s (BIBLE)`)
      if (name === 'showPdf') {
        const before = segment.steps.slice(0, j).map((x) => stepName(x)[0])
        const source = pdfSource(arg, before)
        if (arg !== undefined && arg !== null && typeof arg !== 'string' && !isMap(arg)) errors.push(`${at}: showPdf takes { source, focus, open, at, label, top, hold, dwell }`)
        if (!source) errors.push(`${at}: source is 'thank-you' (the thank-you page's download, after submit) or 'owner' (the owner's PDF export, after openSubmission)`)
        if (source === 'thank-you' && !before.includes('submit')) errors.push(`${at}: showPdf from the thank-you page comes after submit in the same segment`)
        if (source === 'owner' && !before.includes('openSubmission')) errors.push(`${at}: showPdf from the owner's side comes after openSubmission in the same segment`)
        const focus = isMap(arg) ? arg.focus : undefined
        if (focus !== undefined && focus !== false && focus !== null && typeof focus !== 'string' && !(Array.isArray(focus) && focus.every((f) => typeof f === 'string'))) errors.push(`${at}: focus is 'signatures', 'images', a field, a list of fields or false`)
        if (Array.isArray(focus) && focus.some((f) => f === 'images' || f === 'signatures')) errors.push(`${at}: focus '${focus.find((f) => f === 'images' || f === 'signatures')}' stands alone, not in a list of fields`)
        if (isMap(arg) && arg.open !== undefined && !['top', 'focus'].includes(arg.open)) errors.push(`${at}: open is 'top' (page 1, then a calm scroll to the focus) or 'focus' (open on it)`)
        if (isMap(arg) && arg.at !== undefined && !(typeof arg.at === 'number' && arg.at >= 0.15 && arg.at <= 0.85)) errors.push(`${at}: at is where the focus's centre sits in the view, 0.15–0.85 (default 0.46)`)
        if (isMap(arg) && arg.open === 'focus' && (focus === false || focus === null)) warnings.push(`${at}: open: 'focus' with focus: false has nothing to open on: it opens at the top`)
        for (const key of ['top', 'hold', 'dwell']) {
          if (isMap(arg) && arg[key] !== undefined && !(typeof arg[key] === 'number' && arg[key] >= 0)) errors.push(`${at}: ${key} is milliseconds`)
        }
        if (isMap(arg) && arg.dwell > 2500) warnings.push(`${at}: a dwell over 2.5 s is dead air before the tap`)
      }
      if (name === 'openPdf' && isMap(arg) && !validPdfPage(arg.page)) errors.push(`${at}: page is 'auto', 'first', 'last' or a page number`)
    }
    if (!actions) warnings.push(`${where}: no action, only markers`)
  }
  const dupes = says.filter((id, i) => says.indexOf(id) !== i)
  if (dupes.length) errors.push(`say: duplicate line ids ${[...new Set(dupes)].join(', ')}`)
  if (thumbs > 1) warnings.push('shot: more than one thumbnail shot; the last one wins')
  return { errors, warnings, says }
}

// Field references, options, values and files checked against the form's
// fields: the template's (the demo form is a copy of it, with the same field
// ids) or, after seeding, the created form's. `seed.customise` is applied
// first, so the steps are checked against the form the video shows.
export function checkScenes(def, templateProperties, { resolvePath = (p) => p, exists = () => true, customised = false } = {}) {
  const errors = []
  const warnings = []
  const seed = normalizeSeed(def.seed || {})
  let properties = templateProperties
  if (seed.customise && !customised) {
    try {
      properties = customiseForm(templateProperties, seed.customise).properties
    } catch (error) {
      errors.push(`seed.customise: ${error.message}`)
    }
  }
  const field = (where, ref) => {
    try {
      return resolveField(properties, ref)
    } catch (error) {
      errors.push(`${where}: ${error.message}`)
      return null
    }
  }
  const block = (where, ref) => {
    try {
      return resolveBlock(properties, ref)
    } catch (error) {
      errors.push(`${where}: ${error.message}`)
      return null
    }
  }
  const anyProperty = (where, ref) => {
    try {
      return resolveProperty(properties, ref)
    } catch (error) {
      errors.push(`${where}: ${error.message}`)
      return null
    }
  }
  const target = (where, spec) => {
    if (!spec || typeof spec !== 'object') return
    if (spec.field !== undefined) field(where, spec.field)
    if (spec.block !== undefined) block(where, spec.block)
    if (spec.within) target(where, spec.within)
  }
  const optionNames = (property) => (property[property.type]?.options || []).map((o) => o.name)
  const option = (where, property, value) => {
    if (!property || !['select', 'multi_select'].includes(property.type) || value === 'auto' || value === undefined || value === null) return
    const names = optionNames(property)
    for (const v of [value].flat(2)) if (!names.includes(v)) errors.push(`${where}: "${v}" is not an option of "${property.name}" (${names.join(' / ')})`)
  }
  // A value as stored: options, dates, phone numbers, numbers.
  const value = (where, property, raw) => {
    if (!property || raw === undefined || raw === null || raw === 'auto') return
    option(where, property, raw)
    const stored = storedValue(property, raw)
    if (property.type === 'date' && !/^\d{4}-\d{2}-\d{2}/.test(String(stored))) errors.push(`${where}: "${property.name}" takes 'today' or YYYY-MM-DD, got ${JSON.stringify(raw)}`)
    if (property.type === 'phone_number' && !/^([A-Z]{2})?\+\d{8,15}$/.test(String(stored))) errors.push(`${where}: "${property.name}" takes a phone number like 0521234567, got ${JSON.stringify(raw)}`)
    if (property.type === 'number' && typeof stored !== 'number') errors.push(`${where}: "${property.name}" is a number field, got ${JSON.stringify(raw)}`)
    if (property.type === 'files' && typeof raw !== 'string' && !Array.isArray(raw)) errors.push(`${where}: "${property.name}" takes file paths`)
  }
  const file = (where, path) => {
    if (typeof path !== 'string') return errors.push(`${where}: a file is a path, got ${JSON.stringify(path)}`)
    if (!exists(resolvePath(path))) errors.push(`${where}: no file ${path} (looked for ${resolvePath(path)})`)
  }
  const answers = (where, map) => {
    for (const [ref, raw] of Object.entries(map || {})) {
      if (ref.startsWith('_')) continue
      const property = field(where, ref)
      if (property?.type === 'files') {
        if (raw !== 'auto' && raw !== null && raw !== false) for (const f of [raw].flat(2)) file(where, f)
      } else if (property?.type === 'signature') {
        if (![true, false, null, 'auto'].includes(raw)) errors.push(`${where}: "${property.name}" takes true (a demo signature) or null`)
      } else if (property) {
        for (const v of Array.isArray(raw) && property.type !== 'multi_select' ? raw : [raw]) value(where, property, v)
      }
    }
  }
  answers('seed.answers', seed.answers)
  for (const [i, row] of seed.rows.entries()) answers(`seed rows[${i}]`, row)
  for (const [ref, files] of Object.entries(seed.files || {})) {
    const property = field('seed.files', ref)
    if (property && property.type !== 'files') errors.push(`seed.files: "${property.name}" is a ${property.type} field, not a file upload`)
    for (const f of [files].flat(2)) file('seed.files', f)
  }
  if (seed.rows.length && seed.count < seed.rows.length) warnings.push(`seed: ${seed.rows.length} responses are listed but submissions is ${seed.count}; only the first ${seed.count} are seeded`)
  let money = 0
  for (const [i, segment] of (def.segments || []).entries()) {
    for (const [j, step] of (segment.steps || []).entries()) {
      const [name] = stepName(step)
      const arg = step[name]
      const at = `segments[${i}].steps[${j}] ${name}`
      if (STEPS[name]?.money) money++
      switch (name) {
        case 'fill':
          for (const [ref, raw] of fillEntries(arg)) {
            const property = field(at, ref)
            if (property?.type === 'files') {
              if (raw !== 'auto') for (const f of [raw].flat()) file(at, f)
            } else value(at, property, raw)
          }
          break
        case 'choose':
          option(at, field(at, arg?.field), arg?.option)
          break
        case 'pickDate': {
          const property = field(at, arg?.field)
          if (property && property.type !== 'date') errors.push(`${at}: "${property.name}" is a ${property.type} field, not a date`)
          if (arg?.date && arg.date !== 'today') value(at, property, arg.date)
          break
        }
        case 'rate':
          field(at, arg?.field)
          break
        case 'check': {
          const property = field(at, arg?.field ?? arg)
          if (property && property.type !== 'checkbox') errors.push(`${at}: "${property.name}" is a ${property.type} field, not a checkbox`)
          break
        }
        case 'sign': {
          const property = field(at, arg?.field ?? arg)
          if (property && property.type !== 'signature') errors.push(`${at}: "${property.name}" is a ${property.type} field, not a signature`)
          break
        }
        case 'upload': {
          const property = field(at, arg?.field)
          if (property && property.type !== 'files') errors.push(`${at}: "${property.name}" is a ${property.type} field, not a file upload`)
          for (const f of [arg?.files ?? arg?.file].flat()) file(at, f)
          break
        }
        case 'tour':
          for (const stop of Array.isArray(arg) ? arg : []) {
            if (Array.isArray(stop?.fields)) for (const ref of stop.fields) field(at, ref)
            else if (stop?.field !== undefined) field(at, stop.field)
            else if (stop?.block !== undefined) block(at, stop.block)
            else target(at, stop?.target)
          }
          break
        case 'highlight':
        case 'pay':
          if (arg?.field !== undefined) field(at, arg.field)
          else target(at, arg?.target)
          break
        case 'openForm':
          for (const [ref, raw] of Object.entries(arg?.prefill || {})) {
            const property = field(at, ref)
            if (property && ['signature', 'files'].includes(property.type)) errors.push(`${at}: "${property.name}" cannot be prefilled through the link`)
            else value(at, property, raw)
          }
          if (arg?.scrollTo !== undefined) anyProperty(at, arg.scrollTo)
          break
        case 'openSubmission':
          for (const ref of [arg?.focus].flat().filter((x) => x !== undefined && x !== null)) field(at, ref)
          break
        case 'showPdf': {
          const focus = arg && typeof arg === 'object' ? arg.focus : undefined
          if (focus === undefined || focus === 'signatures') {
            if (!(properties || []).some((p) => p.type === 'signature')) warnings.push(`${at}: the form has no signature field, so the PDF view points at nothing; give focus: [<field>] or focus: false`)
          } else if (focus === 'images') {
            if (!(properties || []).some((p) => p.type === 'files')) warnings.push(`${at}: the form has no file upload field, so focus: 'images' rings the first large picture in the PDF, if any`)
          } else if (focus !== false && focus !== null) {
            for (const ref of [focus].flat()) field(at, ref)
          }
          break
        }
        case 'focus':
          if (arg && typeof arg === 'object' && arg.column !== undefined) field(at, arg.column)
          else target(at, focusArg(arg).target)
          break
        case 'click':
        case 'hover':
        case 'scroll':
          target(at, arg && typeof arg === 'object' ? (arg.target ?? arg.to ?? arg) : null)
          break
        case 'type':
          target(at, arg?.target)
          break
      }
    }
  }
  if (!money) warnings.push('no money moment (sign, upload, pay, showPdf or exportResponses) in any segment')
  if (!(def.segments || []).some((segment) => segment.kind === 'phone')) warnings.push('no phone segment: the respondent side is usually shown on the phone')
  const plan = scenePlan(def, properties, { errors, warnings })
  return { errors, warnings, properties, plan }
}

// The plan a capture runs on: seed.plan when the scenes name one (never
// below what they show), else the lowest that shows them.
export function scenePlan(def, properties, { errors = [], warnings = [], override } = {}) {
  const asked = override ?? def?.seed?.plan
  const needed = requiredPlan(def, properties)
  if (asked === undefined || asked === null || asked === 'auto') return { ...needed, source: 'derived' }
  if (!PUBLIC_PLANS.includes(asked)) return { ...needed, source: 'derived' }
  if (planRank(asked) < planRank(needed.plan)) {
    errors.push(`plan: ${override ? '--plan' : 'seed.plan'} '${asked}' is below what the scenes show (${needed.plan}): ${planReasons(needed)}`)
    return { ...needed, source: 'derived' }
  }
  if (planRank(asked) > planRank(needed.plan)) {
    warnings.push(`plan: ${override ? '--plan' : 'seed.plan'} '${asked}' is above the lowest plan that shows the scenes (${needed.plan}); the owner's screens will say ${PLAN_LABELS[asked]}`)
  }
  return { ...requiredPlan(def, properties, { floor: asked }), source: override ? '--plan' : 'seed.plan' }
}

// The segment runs as the signed-in owner when it shows the owner's side.
export function segmentRole(segment) {
  if (segment.as) return segment.as
  return segment.steps.some((step) => STEPS[stepName(step)[0]]?.owner) ? 'owner' : 'visitor'
}

// Splits a segment into what runs before the screencast (the first navigation,
// so the clip opens on a settled page) and what the viewer sees.
export function splitSegment(segment) {
  const steps = segment.steps.map((step, i) => {
    const [name] = stepName(step)
    if (name === 'showPdf') {
      const arg = step[name]
      return { name, arg: { ...(arg && typeof arg === 'object' ? arg : {}), source: pdfSource(arg, segment.steps.slice(0, i).map((x) => stepName(x)[0])) } }
    }
    return { name, arg: step[name] }
  })
  const first = steps.findIndex((step) => !MARKERS.has(step.name))
  const opener = first >= 0 && STEPS[steps[first].name].nav && steps[first].arg?.prepare !== false ? first : -1
  return {
    prepare: opener >= 0 ? [steps[opener]] : [],
    body: steps.filter((_, i) => i !== opener),
  }
}

// A scene object in the shape record.mjs records (see scenes.mjs).
export function compileScenes(def, { resolvePath = (p) => p } = {}) {
  const { errors } = validateScenes(def)
  if (errors.length) throw new Error(`scenes file is invalid:\n  ${errors.join('\n  ')}`)
  const hasThumb = def.segments.some((segment) => segment.steps.some((step) => stepName(step)[0] === 'shot'))
  return {
    slug: def.template,
    title: def.title || def.template,
    declarative: true,
    parts: (env, shared) => def.segments.flatMap((segment) => {
      const ctx = {
        ...env,
        template: def.template,
        form: env.form,
        shared,
        resolvePath,
        abs: (url) => (/^https?:/.test(url) ? url : `${env.base}${url.startsWith('/') ? '' : '/'}${url}`),
        nextText: env.form?.properties?.find((p) => p.type === 'nf-page-break')?.next_btn_text,
        respondentRow: env.respondentRow ?? 0,
      }
      const { prepare, body } = splitSegment(segment)
      const runAll = async (s, steps) => {
        for (const step of steps) {
          try {
            await STEPS[step.name].run(s, step.arg, ctx)
          } catch (error) {
            error.message = `${step.name}: ${error.message}`
            throw error
          }
          // Without an explicit thumbnail, the money moment is the thumbnail.
          if (!hasThumb && STEPS[step.name].money && !shared.thumbnailShot) {
            shared.thumbnailShot = await s.shot()
            shared.thumbnailPortrait = s.kind === 'phone'
          }
        }
      }
      const part = {
        kind: segment.kind,
        label: segment.label || null,
        prepare: prepare.length
          ? async (s) => {
            ctx.preparing = true
            try {
              await runAll(s, prepare)
            } finally {
              ctx.preparing = false
            }
          }
          : undefined,
        body: (s) => runAll(s, body),
      }
      if (segmentRole(segment) === 'visitor') part.storageState = null
      const parts = [part]
      const pdf = segment.steps.find((step) => stepName(step)[0] === 'openPdf')
      if (pdf) {
        parts.push({
          kind: 'card',
          seconds: ms(pdf.openPdf?.seconds, 4),
          chapter: pdf.openPdf?.chapter || null,
          cues: [],
          html: async ({ renderPdfPage }) => renderPdfPage(shared.pdf, { page: shared.pdfPage }),
        })
      }
      return parts
    }),
  }
}

export function stepReference() {
  return Object.values(STEPS).map((step) => `- ${step.doc}${step.owner ? ' (owner)' : ''}`).join('\n')
}
