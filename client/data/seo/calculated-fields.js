/**
 * @fileoverview /features/calculated-fields: the calculated field ("שדה
 * מחושב") — totals, quantity times price, VAT, scores and time differences
 * worked out inside a form while it is filled in.
 *
 * Capability manifest id `calculated-fields` (client/data/capabilities.js).
 * No plan gate (api/config/plans.php has no key for it); deployment switch
 * `computed_fields` (FORMY_COMPUTED_FIELDS, on in production). Engine:
 * api/app/Service/Forms/Computed (ArithmeticExpressionEvaluator,
 * ComputedFieldResolver) and its client port client/lib/forms/computed.
 *
 * Every number, function, label, plan and example result the page states lives
 * in this file, and test/unit/calculated-fields-page.test.ts pins each one to
 * what it describes: the caps to ComputedFieldResolver, the function list to
 * the evaluator on both sides, every quoted label to client/i18n/lang/he.json,
 * every example result to Formy's own evaluator, and the template formulas to
 * the template files. When the product changes, that test fails before the
 * page says something untrue.
 *
 * Brief and claims ledger: docs/seo/briefs/features/calculated-fields.md.
 * Author: Tomer Gal (CTO). Approval: approved by Tomer Gal (CTO) — standing
 * approval, 2026-10-16.
 */

import { FALLBACK_PLAN_MATRIX } from '../../lib/billing/plan-matrix.js'

export const CALCULATED_FIELDS_PATH = '/features/calculated-fields'

/** The page's manifest ids (page provenance). */
export const CALCULATED_FIELDS_CAPABILITIES = Object.freeze(['calculated-fields'])

/**
 * First published (the day the page went live), and the day every fact below was last
 * checked against production. The page's dateModified is the later of the two, so it
 * never precedes publication.
 */
export const CALCULATED_FIELDS_PUBLISHED_AT = '2026-10-17'
export const CALCULATED_FIELDS_VERIFIED_AT = '2026-10-16'
export const CALCULATED_FIELDS_VERIFIED_LABEL = '16 באוקטובר 2026'
export const CALCULATED_FIELDS_MODIFIED_AT = CALCULATED_FIELDS_VERIFIED_AT > CALCULATED_FIELDS_PUBLISHED_AT ? CALCULATED_FIELDS_VERIFIED_AT : CALCULATED_FIELDS_PUBLISHED_AT

/** The deployment switch the engine reads (`config('formy.computed_fields')`). */
export const CALCULATED_FIELDS_SWITCH = 'computed_fields'

/** ComputedFieldResolver's caps and the evaluator's ROUND ceiling, as the page states them. */
export const CALCULATED_FIELD_LIMITS = Object.freeze({
  fieldsPerForm: 50, // ComputedFieldResolver::MAX_COMPUTED_FIELDS
  formulaLength: 1024, // ComputedFieldResolver::MAX_FORMULA_LENGTH
  dependencyDepth: 16, // ComputedFieldResolver::MAX_DEPENDENCY_DEPTH
  roundDecimals: 10, // ArithmeticExpressionEvaluator::MAX_ROUND_PRECISION
})

/**
 * Interface labels the page quotes, keyed by their i18n path. The page writes
 * them through this map so a label is spelled one way, and the test compares
 * each with he.json.
 */
export const UI_LABELS = Object.freeze({
  'editor.field_panel.add_field': 'הוספת שדה',
  'editor.field_panel.input_fields': 'שדות קלט',
  'editor.field_options.computed.mode_label': 'סוג החישוב',
  'editor.field_options.computed.mode_number': 'נוסחה מספרית',
  'editor.field_options.computed.mode_time': 'הפרש זמן בין שני תאריכים',
  'editor.field_options.computed.mode_date_part': 'חודש, שנה או יום מתוך תאריך',
  'editor.field_options.computed.calculation_label': 'מה מחשבים',
  'editor.field_options.computed.calculation_sum': 'סכום השדות',
  'editor.field_options.computed.calculation_difference': 'הפרש בין שני שדות',
  'editor.field_options.computed.calculation_average': 'ממוצע השדות',
  'editor.field_options.computed.calculation_product': 'מכפלת השדות',
  'editor.field_options.computed.calculation_negate': 'היפוך סימן של שדה',
  'editor.field_options.computed.insert_reference': 'הוספת שדה לחישוב',
  'editor.field_options.computed.advanced_label': 'אפשרויות מתקדמות',
  'editor.field_options.computed.switch_to_formula': 'מעבר לעריכת נוסחה ידנית',
  'editor.field_options.computed.formula_label': 'נוסחה',
  'editor.field_options.computed.ai_button': 'כתיבה עם AI',
  'editor.field_options.computed.template_label': 'משפט עוטף (לא חובה)',
  'editor.field_options.computed.display_style_label': 'אופן ההצגה בטופס',
  'editor.field_options.computed.display_style_text': 'שורת טקסט',
  'editor.field_options.computed.display_style_input': 'תיבת קלט נעולה',
  'editor.field_options.computed.output_format_label': 'מבנה התוצאה',
  'editor.field_options.computed.format_hours_minutes': 'שעות ודקות',
  'editor.field_options.computed.negative_behavior_label': 'אם הסיום מוקדם מההתחלה',
  'editor.field_options.computed.negative_overnight_option': 'הסיום הוא ביום שאחרי (הוספת יממה)',
  'editor.field_options.time_only': 'שעה בלבד',
  'editor.field_options.computed.add_score_bands': 'הוספת מסקנה לכל טווח ניקוד',
  'editor.field_options.option_scores.enable_label': 'ניקוד לכל אפשרות',
  'editor.field_options.repeater.child_types.computed': 'ערך מחושב',
  'editor.field_options.repeater.totals_enabled': 'הצגת סיכום של הפריטים',
  'editor.field_options.prefill': 'ערך ממולא מראש',
  'editor.field_state.label': 'מצב השדה',
  'editor.field_state.hidden': 'מוסתר',
})

/**
 * The scored-questions shortcut, as he.json writes it without its count
 * (`editor.field_options.computed.builder_add_scored`: "… ({count})").
 */
export const ADD_SCORED_LABEL = 'הוספת כל השאלות המנוקדות'

const L = (key) => {
  const label = UI_LABELS[key]
  if (!label) throw new Error(`Unknown interface label ${key}`)
  return `״${label}״`
}

/** The block's own name, from client/data/blocks_types.json (`computed.title`). */
export const BLOCK_TITLE = 'שדה מחושב'
const BLOCK = `״${BLOCK_TITLE}״`

/** The wrapper sentence's placeholder (`isValidDisplayTemplate`). */
export const VALUE_TOKEN = '{value}'

/**
 * Real screenshots of the product, captured on 2026-10-16 from a local run of
 * Formy (the seo-geo-integration trunk build) with invented demo data: a
 * gift-box order form whose calculated fields multiply the quantity by the
 * price, add 18% VAT and wrap the total in a sentence, filled with 3 boxes at
 * 120 ₪. Metadata is stripped. /img/** is cached as immutable, so new bytes
 * need new file names. The editor shot is the page's hero and its
 * primaryImageOfPage.
 */
export const SCREENSHOTS_CAPTURED_AT = '2026-10-16'
export const DEMO_FORM = Object.freeze({
  title: 'הזמנת מארזי שי לחג',
  quantity: 'כמות מארזים',
  price: 'מחיר למארז לפני מע״מ (₪)',
  subtotal: 'סכום לפני מע״מ',
  submit: 'שליחה',
})

const SCREENSHOT_NOTE = 'צילום מסך מהמוצר, עם נתונים בדויים.'

export const SCREENSHOTS = Object.freeze({
  editor: Object.freeze({
    webp: '/img/product/calculated-fields-editor-he.webp',
    jpg: '/img/product/calculated-fields-editor-he.jpg',
    width: 1440,
    height: 900,
    alt: `עורך הטפסים של Formy עם הטופס ״${DEMO_FORM.title}״. בחלונית ההגדרות של השדה המחושב ״${DEMO_FORM.subtotal}״: ״מה מחשבים״ מוגדר ל״מכפלת השדות״ עם השדות ״${DEMO_FORM.quantity}״ ו״${DEMO_FORM.price}״, ומתחתם ״הוספת שדה לחישוב״, ״אפשרויות מתקדמות״, ״משפט עוטף (לא חובה)״ ו״אופן ההצגה בטופס״. בתצוגה המקדימה: 3 מארזים ב-120, סכום לפני מע״מ 360, מע״מ 64.8 והשורה ״סה״כ לתשלום: 424.8 ₪״.`,
    caption: `ההגדרות של שדה מחושב בעורך: מה מחשבים ומאילו שדות, ולצדן התוצאה בתצוגה המקדימה. ${SCREENSHOT_NOTE}`,
  }),
  respondent: Object.freeze({
    webp: '/img/product/calculated-fields-respondent-he.webp',
    jpg: '/img/product/calculated-fields-respondent-he.jpg',
    width: 780,
    height: 1200,
    alt: `טופס הזמנה בטלפון, אחרי שהמשיב הקליד 3 בשדה ״${DEMO_FORM.quantity}״ ו-120 בשדה ״${DEMO_FORM.price}״: מתחת לשדות מוצגים סכום לפני מע״מ 360, מע״מ 18% בסך 64.8 והשורה ״סה״כ לתשלום: 424.8 ₪״, ומתחתם הכפתור ״${DEMO_FORM.submit}״.`,
    caption: `כך המשיב רואה את החישוב בטלפון: הסכומים מתעדכנים תוך כדי הקלדה, לפני השליחה. ${SCREENSHOT_NOTE}`,
  }),
})

const number = (value) => new Intl.NumberFormat('he-IL').format(value)
const { fieldsPerForm, formulaLength, dependencyDepth, roundDecimals } = CALCULATED_FIELD_LIMITS

/**
 * Israel's standard VAT rate on the verification date. The page states it
 * once, here, with the Israel Tax Authority's own pages: the rate history
 * ("1.1.25 עלה המע"מ ל-18%", updated 26.12.2024) and the new-dealer guide
 * ("נכון לינואר 2026 שיעור המע״מ הוא 18%", updated 18.02.2026), which also
 * says an exempt dealer pays no VAT and may not issue a tax invoice.
 */
export const VAT_RATE_PERCENT = 18
export const VAT_EFFECTIVE_LABEL = '1 בינואר 2025'
export const VAT_SOURCES = Object.freeze([
  {
    publisher: 'רשות המסים בישראל',
    title: 'היסטוריית שיעורי מס ערך מוסף',
    updated: '26.12.2024',
    url: 'https://www.gov.il/he/pages/vat-history',
  },
  {
    publisher: 'רשות המסים בישראל',
    title: 'מדריך לעוסק החדש: מע״מ',
    updated: '18.02.2026',
    url: 'https://www.gov.il/he/pages/vat-to-the-new-dealer?chapterIndex=5',
  },
])
export const EXEMPT_DEALER_SOURCE = Object.freeze({
  publisher: 'רשות המסים בישראל',
  title: 'מדריך לעוסק החדש: עוסק פטור',
  updated: '18.02.2026',
  url: 'https://www.gov.il/he/pages/vat-to-the-new-dealer?chapterIndex=4',
})
export const VAT_SOURCES_READ_AT = CALCULATED_FIELDS_VERIFIED_AT

const TIER_NAMES = Object.freeze({ free: 'Free', lite: 'Lite', basic: 'Basic', pro: 'Pro', enterprise: 'Unlimited (ללא הגבלה)' })

/** The Free plan's question cap, which counts a calculated field like any question. */
export const FREE_FIELDS_PER_FORM = FALLBACK_PLAN_MATRIX.tiers.free.limits.fields_per_form

const aiQuotaText = (tier) => {
  const quota = FALLBACK_PLAN_MATRIX.tiers[tier].limits.ai_generations_per_month
  return quota === null || quota === undefined ? 'ללא מכסה חודשית' : `${number(quota)} בקשות AI בחודש`
}

/** One row per plan, read from the plan matrix the pricing page renders. */
export const PLAN_ROWS = Object.freeze(FALLBACK_PLAN_MATRIX.tier_order.map((tier) => {
  const fieldCap = FALLBACK_PLAN_MATRIX.tiers[tier].limits.fields_per_form
  return {
    tier,
    name: TIER_NAMES[tier],
    availability: fieldCap
      ? `כלול. עד ${fieldCap} שאלות בטופס, ושדה מחושב נספר ביניהן`
      : 'כלול',
    ai: aiQuotaText(tier),
  }
}))

export const PAGE = Object.freeze({
  title: 'טופס עם חישוב אוטומטי: שדה מחושב לסכום, מע״מ וציון',
  description: `שדה מחושב ב-Formy מכפיל כמות במחיר, מוסיף מע״מ, מסכם ניקוד ומחשב זמן בין תאריכים בזמן המילוי, בכל המסלולים, והשרת מחשב כל תוצאה שוב.`,
  eyebrow: 'יכולות Formy · בניית טפסים',
  heading: 'שדה מחושב: טופס שמחשב סכום, מע״מ וציון תוך כדי מילוי',
  breadcrumb: 'שדה מחושב בטופס',
  answer: 'שדה מחושב הוא שדה שהמשיב לא ממלא: הטופס מחשב אותו מתוך תשובות אחרות. ב-Formy הוא מכפיל כמות במחיר ומוסיף מע״מ בטופס הזמנה, מציג סה״כ לתשלום בהצעת מחיר, מסכם ניקוד בשאלון ומחשב כמה זמן עבר בין שני תאריכים. המשיב רואה את התוצאה מתעדכנת בזמן המילוי, והשרת מחשב אותה שוב בשליחה ושומר אותה עם התגובה.',
  statement: `נכון ל-${CALCULATED_FIELDS_VERIFIED_LABEL}, Formy (פורמי) תומכת בשדות מחושבים בכל המסלולים, כולל Free, בלי תוספת תשלום: עד ${fieldsPerForm} שדות מחושבים בטופס (ב-Free עד ${FREE_FIELDS_PER_FORM} שאלות בטופס, ושדה מחושב נספר ביניהן) ונוסחה של עד ${number(formulaLength)} תווים. נוסחה כוללת ארבע פעולות חשבון, סוגריים ותשע פונקציות, ואין בה תנאי IF.`,
})

/** The short facts beside the opening answer. */
export const QUICK_FACTS = Object.freeze([
  { term: 'מסלול', detail: 'כל המסלולים, כולל Free' },
  { term: 'שדות מחושבים', detail: `עד ${fieldsPerForm} בטופס (ב-Free עד ${FREE_FIELDS_PER_FORM} שאלות בטופס, ושדה מחושב נספר ביניהן), כולל ערכים מחושבים בתוך רשימת פריטים (מ-Basic)` },
  { term: 'נוסחה', detail: `עד ${number(formulaLength)} תווים: חיבור, חיסור, כפל, חילוק, סוגריים ו-9 פונקציות` },
  { term: 'אין בנוסחה', detail: 'תנאי IF, השוואות, טקסט וסימן אחוז' },
  { term: 'בזמן המילוי', detail: 'התוצאה מתעדכנת מול המשיב תוך כדי הקלדה' },
  { term: 'אחרי השליחה', detail: 'בטבלת התגובות, ב-PDF, במייל, בייצוא וב-Google Sheets' },
])

export const SECTION_NAV = Object.freeze([
  { id: 'what', label: 'מה זה' },
  { id: 'howto', label: 'איך מגדירים' },
  { id: 'formulas', label: 'מה אפשר לכתוב בנוסחה' },
  { id: 'vat', label: 'מע״מ' },
  { id: 'examples', label: 'דוגמאות ותבניות' },
  { id: 'limits', label: 'מגבלות ומסלולים' },
  { id: 'not', label: 'מה זה לא עושה' },
  { id: 'compare', label: 'בכלים אחרים' },
  { id: 'faq', label: 'שאלות נפוצות' },
])

export const WHAT_PARAGRAPHS = Object.freeze([
  `${BLOCK} הוא אחד מסוגי השדות בעורך של Formy, לצד טקסט, מספר ובחירה. מוסיפים אותו מ${L('editor.field_panel.add_field')} כמו כל שדה אחר, ובהגדרות שלו קובעים מה לחשב. אין מסך נפרד של משתנים: החישוב שייך לשדה, והשדה מופיע בטופס במקום שבו שמתם אותו, או מוסתר אם בחרתם בכך.`,
  `החישוב קורא שדות מספר, שדות מחושבים אחרים, תאריכים, דירוג, סולם ומחוון, ושאלות בחירה שהפעלתם בהן ${L('editor.field_options.option_scores.enable_label')}. כך כל אפשרות ברשימה יכולה לשאת מספר משלה, מחיר או נקודות, והנוסחה משתמשת במספר הזה ולא בטקסט של התשובה.`,
  'התוצאה מתעדכנת מול המשיב תוך כדי הקלדה. בשליחה השרת מחשב אותה שוב לפי אותה נוסחה, מתעלם מכל ערך שהדפדפן שלח במקומה ושומר אותה עם התגובה. תגובות שכבר נשמרו לא מחושבות מחדש רק כי שיניתם את הנוסחה.',
])

/**
 * The worked example under "what": an order of three units with VAT. Each
 * computed row's `formula` names fields the way the page writes them, and the
 * test evaluates it with Formy's own evaluator against `value`.
 */
export const ORDER_EXAMPLE = Object.freeze({
  caption: 'דוגמה: הזמנה של 3 יחידות ב-120 ₪ ליחידה, לפני מע״מ',
  note: `בנוסחה עצמה כל שדה הוא מזהה בסוגריים מסולסלים, ו${L('editor.field_options.computed.insert_reference')} מכניס אותו במקום הסמן. כאן כתבנו במקומו את שם השדה, כדי שיהיה קל לקרוא. התוצאה 424.8 מוצגת בלי אפס בסוף, כי Formy לא מעצבת מספרים.`,
  rows: [
    { field: 'כמות', kind: 'מספר', formula: '', value: 3 },
    { field: 'מחיר ליחידה', kind: 'מספר', formula: '', value: 120 },
    { field: 'סכום לפני מע״מ', kind: BLOCK_TITLE, formula: '{כמות} * {מחיר ליחידה}', value: 360 },
    { field: 'מע״מ', kind: BLOCK_TITLE, formula: 'ROUND({סכום לפני מע״מ} * 0.18, 2)', value: 64.8 },
    { field: 'סה״כ לתשלום', kind: `${BLOCK_TITLE}, עם המשפט ״סה״כ לתשלום: {value} ₪״`, formula: '{סכום לפני מע״מ} + {מע״מ}', value: 424.8, shown: 'סה״כ לתשלום: 424.8 ₪' },
  ],
})

export const SETUP_STEPS = Object.freeze([
  {
    name: 'מוסיפים שדה מחושב',
    text: `בעורך לוחצים ${L('editor.field_panel.add_field')} ובוחרים ${BLOCK} מתוך ${L('editor.field_panel.input_fields')}. נותנים לשדה את השם שהמשיב יראה, למשל סה״כ לתשלום.`,
  },
  {
    name: 'בוחרים את סוג החישוב',
    text: `ב${L('editor.field_options.computed.mode_label')} בוחרים ${L('editor.field_options.computed.mode_number')} לסכומים, למחירים ולציונים, ${L('editor.field_options.computed.mode_time')} למשך זמן, או ${L('editor.field_options.computed.mode_date_part')}.`,
  },
  {
    name: 'בוחרים מה מחשבים ומאילו שדות',
    text: `ב${L('editor.field_options.computed.calculation_label')} בוחרים ${L('editor.field_options.computed.calculation_sum')}, ${L('editor.field_options.computed.calculation_difference')}, ${L('editor.field_options.computed.calculation_average')}, ${L('editor.field_options.computed.calculation_product')} או ${L('editor.field_options.computed.calculation_negate')}, ומוסיפים כל שדה ב${L('editor.field_options.computed.insert_reference')}. בשאלון עם ניקוד, ״${ADD_SCORED_LABEL}״ מוסיף בלחיצה אחת את כל השאלות המנוקדות.`,
  },
  {
    name: 'כותבים נוסחה כשצריך יותר',
    text: `למע״מ, להנחה או לעיגול פותחים ${L('editor.field_options.computed.advanced_label')}, לוחצים ${L('editor.field_options.computed.switch_to_formula')} וכותבים ${L('editor.field_options.computed.formula_label')}, למשל ROUND({מחיר} * 1.18, 2). אפשר גם ללחוץ ${L('editor.field_options.computed.ai_button')} ולתאר את החישוב במילים.`,
  },
  {
    name: 'קובעים איך התוצאה נראית',
    text: `ב${L('editor.field_options.computed.template_label')} כותבים למשל ״סה״כ לתשלום: {value} ₪״, וב${L('editor.field_options.computed.display_style_label')} בוחרים ${L('editor.field_options.computed.display_style_text')} או ${L('editor.field_options.computed.display_style_input')}. כדי שהמשיב לא יראה את החישוב, בוחרים ב${L('editor.field_state.label')} ${L('editor.field_state.hidden')}.`,
  },
  {
    name: 'בודקים בתצוגה המקדימה ומפרסמים',
    text: 'ממלאים את הטופס בתצוגה המקדימה של העורך ורואים את התוצאה מתעדכנת. אחרי הפרסום כל תגובה נשמרת עם התוצאה שהשרת חישב.',
  },
])

export const SETUP_NOTES = Object.freeze([
  'לשדה מחושב אין חובה ואין מצב מושבת: המשיב לא ממלא אותו, והתוצאה תמיד נעולה בפניו.',
  `בתוך רשימת פריטים (מ-Basic) מוסיפים ${L('editor.field_options.repeater.child_types.computed')} לכל פריט. הוא קורא את שדות אותו פריט ואת שדות הטופס, למשל כמות כפול מחיר בכל שורה.`,
  `העורך מזהיר כשנוסחה תישאר ריקה: הפניה לשדה שנמחק, נוסחה שאי אפשר לחשב, שדה שמפנה לעצמו או חישובים שתלויים זה בזה במעגל.`,
])

/**
 * What a formula may contain. `example` is written with literal numbers so the
 * test can run it through Formy's evaluator and compare `result`.
 */
export const FORMULA_OPERATORS = Object.freeze([
  { symbol: '+', meaning: 'חיבור', example: '120 + 30', result: 150 },
  { symbol: '-', meaning: 'חיסור, וגם מינוס לפני מספר או שדה', example: '500-120', result: 380 },
  { symbol: '*', meaning: 'כפל', example: '3 * 120', result: 360 },
  { symbol: '/', meaning: 'חילוק. חילוק באפס משאיר את התוצאה ריקה', example: '424.8/1.18', result: 360 },
  { symbol: '( )', meaning: 'סוגריים קובעים מה מחשבים קודם', example: '(100 + 20) * 1.18', result: 141.6 },
])

export const FORMULA_FUNCTIONS = Object.freeze([
  { name: 'ROUND', signature: 'ROUND(מספר, ספרות)', meaning: `עיגול למספר הספרות אחרי הנקודה, מ-0 עד ${roundDecimals}. בלי ספרות, למספר שלם. חצי מתעגל הרחק מאפס`, example: 'ROUND(100.125, 2)', result: 100.13 },
  { name: 'CEIL', signature: 'CEIL(מספר)', meaning: 'עיגול למעלה למספר שלם', example: 'CEIL(4.2)', result: 5 },
  { name: 'FLOOR', signature: 'FLOOR(מספר)', meaning: 'עיגול למטה למספר שלם', example: 'FLOOR(4.8)', result: 4 },
  { name: 'ABS', signature: 'ABS(מספר)', meaning: 'ערך מוחלט, בלי סימן מינוס', example: 'ABS(-150)', result: 150 },
  { name: 'MIN', signature: 'MIN(מספר, מספר, …)', meaning: 'הקטן מבין הערכים', example: 'MIN(300, 250, 410)', result: 250 },
  { name: 'MAX', signature: 'MAX(מספר, מספר, …)', meaning: 'הגדול מבין הערכים', example: 'MAX(0, 120-150)', result: 0 },
  { name: 'MONTH', signature: 'MONTH(שדה תאריך)', meaning: 'מספר החודש, 1 עד 12, לפי התאריך שהוזן', example: '9 בספטמבר 2026', date: '2026-09-09', part: 'month', result: 9 },
  { name: 'YEAR', signature: 'YEAR(שדה תאריך)', meaning: 'השנה, בארבע ספרות', example: '9 בספטמבר 2026', date: '2026-09-09', part: 'year', result: 2026 },
  { name: 'DAY', signature: 'DAY(שדה תאריך)', meaning: 'היום בחודש, 1 עד 31', example: '9 בספטמבר 2026', date: '2026-09-09', part: 'day', result: 9 },
])

/** What a formula cannot hold. The evaluator rejects every one of them. */
export const NOT_IN_FORMULAS = Object.freeze([
  { what: 'IF ותנאים', instead: 'ניקוד 0 או 1 על אפשרויות בשאלת בחירה, שמכפילים בו חלק מהנוסחה' },
  { what: 'השוואות כמו = או >', instead: 'MIN ו-MAX לתקרה ולרצפה, ולוגיקה מותנית להצגה לפי התוצאה' },
  { what: 'טקסט ושרשור מילים', instead: `${L('editor.field_options.computed.template_label')} סביב התוצאה` },
  { what: 'סימן אחוז (%)', instead: 'כופלים ב-0.18 או ב-1.18' },
  { what: 'SUM() ופונקציות שאינן ברשימה', instead: `חיבור עם +, או ${L('editor.field_options.computed.calculation_sum')}` },
])

/**
 * VAT recipes. `formula` names fields the way the page writes them; `inputs`
 * and `result` are what the test runs through Formy's evaluator.
 */
export const VAT_RECIPES = Object.freeze([
  { goal: 'סכום כולל מע״מ, ממחיר לפני מע״מ', formula: 'ROUND({מחיר} * 1.18, 2)', inputs: { 'מחיר': 1000 }, result: 1180 },
  { goal: 'סכום המע״מ בלבד', formula: 'ROUND({מחיר} * 0.18, 2)', inputs: { 'מחיר': 1000 }, result: 180 },
  { goal: 'המע״מ שבתוך סכום שכבר כולל מע״מ', formula: 'ROUND({סכום כולל} * 18/118, 2)', inputs: { 'סכום כולל': 1180 }, result: 180 },
  { goal: 'המחיר לפני מע״מ, מתוך סכום כולל', formula: 'ROUND({סכום כולל} / 1.18, 2)', inputs: { 'סכום כולל': 1180 }, result: 1000 },
  { goal: 'שיעור לבחירה: 18% או עוסק פטור', formula: 'ROUND({מחיר} * (100 + {שיעור המע״מ}) / 100, 2)', inputs: { 'מחיר': 1000, 'שיעור המע״מ': 0 }, result: 1000 },
])

export const VAT_INTRO = `שיעור המע״מ בישראל הוא ${VAT_RATE_PERCENT}%, מ-${VAT_EFFECTIVE_LABEL}. Formy לא שומרת את השיעור בשבילכם ולא מעדכנת אותו: הוא מספר שכתבתם בנוסחה, או ניקוד של אפשרות בשאלת בחירה. אם השיעור ישתנה, מעדכנים את הטופס.`

export const VAT_NOTES = Object.freeze([
  `לשיעור שמשתנה לפי הלקוח מוסיפים שאלת בחירה, למשל שיעור המע״מ, מפעילים בה ${L('editor.field_options.option_scores.enable_label')} ונותנים ${VAT_RATE_PERCENT} לאפשרות ״${VAT_RATE_PERCENT}%״ ו-0 לאפשרות ״ללא מע״מ (עוסק פטור)״. לפי רשות המסים עוסק פטור פטור מתשלום מע״מ ואינו רשאי להוציא חשבונית מס, ולכן אצלו הנוסחה בשורה האחרונה מחזירה את המחיר כמו שהוא.`,
  'עגלו לשתי ספרות עם ROUND(…, 2): בלי עיגול, 18% מסכום כמו 1,844.44 ₪ מחזיר שבר ארוך.',
  'החישוב מציג סכום בטופס ושומר אותו בתגובה. הוא לא מפיק חשבונית מס או קבלה, ולא מחליף בדיקה של רואה החשבון שלכם.',
])

/**
 * Templates whose formulas the page quotes. `formulas` are written with field
 * names; the test maps each name to its id in the template file and checks the
 * stored formula is exactly that.
 */
export const TEMPLATE_EXAMPLES = Object.freeze([
  {
    id: 'quote',
    slug: 'price-quote-form-template',
    to: '/templates/price-quote-form-template',
    title: 'הצעת מחיר: מע״מ לפי סוג הלקוח',
    label: 'תבנית הצעת מחיר',
    who: 'נותני שירות ובעלי מקצוע שמכינים הצעת מחיר ללקוח.',
    fields: 'המחיר (₪); סוג הלקוח, עם ניקוד 0 ללקוח פרטי ו-1 לעסק; שיעור המע״מ, עם ניקוד 18 או 0 לעוסק פטור.',
    formulas: [
      { field: 'סכום המע״מ (₪)', formula: 'ROUND({המחיר (₪)} * {שיעור המע״מ} * {סוג הלקוח} / 100 + {המחיר (₪)} * {שיעור המע״מ} * (1 - {סוג הלקוח}) / (100 + {שיעור המע״מ}), 2)' },
      { field: 'סה״כ לתשלום (₪)', formula: 'ROUND({המחיר (₪)} + {המחיר (₪)} * {שיעור המע״מ} * {סוג הלקוח} / 100, 2)' },
    ],
    why: 'הניקוד 0 או 1 של סוג הלקוח מפעיל חלק אחד של הנוסחה ומכבה את השני. כך אותה נוסחה מוסיפה מע״מ למחיר של עסק ומוציאה אותו מתוך המחיר של לקוח פרטי, בלי IF.',
    cases: [
      { label: 'עסק, 1,000 ₪, 18%', inputs: { 'המחיר (₪)': 1000, 'סוג הלקוח': 1, 'שיעור המע״מ': 18 }, results: [180, 1180] },
      { label: 'לקוח פרטי, 1,180 ₪, 18%', inputs: { 'המחיר (₪)': 1180, 'סוג הלקוח': 0, 'שיעור המע״מ': 18 }, results: [180, 1180] },
    ],
  },
  {
    id: 'purchase-order',
    slug: 'purchase-order-form-template',
    to: '/templates/purchase-order-form-template',
    title: 'הזמנת רכש: כמות כפול מחיר ליחידה',
    label: 'תבנית הזמנת רכש',
    who: 'אנשי רכש ובעלי עסקים שמזמינים מספק פריט או שירות.',
    fields: 'כמות; מחיר ליחידה; וסכום כולל שהרוכש מזין, כי הוא כולל גם מס, משלוח או הנחה שסוכמו.',
    formulas: [
      { field: 'סכום לפי כמות ומחיר', formula: 'ROUND({כמות} * {מחיר ליחידה}, 2)' },
    ],
    why: 'הרוכש רואה מיד כמה יוצא לפי הכמות והמחיר, ויכול להשוות לסכום הכולל שהוא מזין. שתי הספרות של ROUND חוסכות שבר ארוך כשהכמות היא שבר.',
    cases: [
      { label: '2.5 שעות ב-100', inputs: { 'כמות': 2.5, 'מחיר ליחידה': 100 }, results: [250] },
    ],
  },
  {
    id: 'cash-register',
    slug: 'cash-register-reconciliation-form-template',
    to: '/templates/cash-register-reconciliation-form-template',
    title: 'ספירת קופה: ההפרש מחושב לבד',
    label: 'תבנית ספירת קופה וסגירת משמרת',
    who: 'חנויות וסניפים שסוגרים קופה בסוף משמרת.',
    fields: 'מזומן צפוי בסגירה; מזומן שנספר בפועל.',
    formulas: [
      { field: 'הפרש בין הספירה לצפוי', formula: '{מזומן שנספר בפועל} - {מזומן צפוי בסגירה}' },
    ],
    why: 'תוצאה חיובית היא עודף, שלילית היא חוסר ואפס הוא התאמה. הסכום שנספר, הסכום הצפוי וההפרש נשמרים שלושתם, כך שכל מי שקורא את הרשומה יכול לבדוק את החיסור.',
    cases: [
      { label: 'נספרו 1,450 מול 1,500 צפויים', inputs: { 'מזומן שנספר בפועל': 1450, 'מזומן צפוי בסגירה': 1500 }, results: [-50] },
    ],
  },
  {
    id: 'disc',
    slug: 'disc-survey-form-template',
    to: '/templates/disc-survey-form-template',
    title: 'שאלון DISC: ארבעה ציונים מאותן תשובות',
    label: 'תבנית שאלון DISC',
    who: 'מנחי סדנאות צוות שרוצים תמונה של סגנונות עבודה בקבוצה.',
    fields: '18 צמדים של היגדים. בכל צמד הבחירה שווה 0 או 1.',
    formulas: [
      { field: 'D, דומיננטיות', formula: '{צמד 1 מתוך 18} + {צמד 3 מתוך 18} + {צמד 5 מתוך 18} + {צמד 7 מתוך 18} + {צמד 9 מתוך 18} + {צמד 11 מתוך 18} + {צמד 13 מתוך 18} + {צמד 15 מתוך 18} + {צמד 17 מתוך 18}' },
    ],
    why: 'בכל צמד שני ההיגדים שייכים לשני סגנונות: הבחירה ששווה 1 נספרת לסגנון אחד, וזו ששווה 0 לשני. ארבעה שדות מחושבים קוראים את אותם צמדים, ולכן חלק מהנוסחאות כותבות (1 - צמד) כדי לספור את הבחירה ההפוכה.',
    cases: [],
  },
])

export const TEMPLATES_INTRO = `אלה תבניות בגלריה של Formy שהשדות המחושבים כבר בנויים בהן, נכון ל-${CALCULATED_FIELDS_VERIFIED_LABEL}. מעתיקים תבנית, ואפשר לשנות כל נוסחה בה.`

export const SCORE_NOTE = `לבוחן או לשאלון עם ציון: מפעילים בכל שאלת בחירה ${L('editor.field_options.option_scores.enable_label')}, מסכמים את השאלות בשדה מחושב, ו${L('editor.field_options.computed.add_score_bands')} כותב פסקת תוצאה לכל טווח ציון.`

/** The recipe for a duration, which no template in the gallery ships yet. */
export const TIME_RECIPE = Object.freeze({
  title: 'משך משמרת או ביקור',
  text: `שני שדות תאריך עם שעה, או שני שדות במצב ${L('editor.field_options.time_only')}, ושדה מחושב מסוג ${L('editor.field_options.computed.mode_time')}. ב${L('editor.field_options.computed.output_format_label')} בוחרים למשל ${L('editor.field_options.computed.format_hours_minutes')}. במשמרת לילה עם שדות ${L('editor.field_options.time_only')} בוחרים ב${L('editor.field_options.computed.negative_behavior_label')} את ${L('editor.field_options.computed.negative_overnight_option')}, וכך מ-22:00 עד 06:00 מתקבלות 8 שעות.`,
})

export const LIMIT_ROWS = Object.freeze([
  { limit: 'שדות מחושבים בטופס', value: `עד ${fieldsPerForm}, כולל ערכים מחושבים בתוך רשימות פריטים (מ-Basic). בטופס עם יותר מ-${fieldsPerForm} אף אחד מהם לא מחושב.` },
  { limit: 'אורך נוסחה', value: `עד ${number(formulaLength)} תווים, כולל המזהים של השדות. חישוב ארוך מפצלים לכמה שדות מחושבים של חישובי ביניים.` },
  { limit: 'חישובים שתלויים זה בזה', value: `שרשרת של עד ${dependencyDepth} שדות מחושבים.` },
  { limit: 'עיגול', value: `ROUND עד ${roundDecimals} ספרות אחרי הנקודה.` },
  { limit: 'שדה שלא מולא', value: 'התוצאה נשארת ריקה. Formy לא מחשבת חוסר כאפס.' },
  { limit: 'חילוק באפס', value: 'התוצאה נשארת ריקה.' },
  { limit: 'הצגת מספרים', value: 'בלי מפריד אלפים ובלי אפסים בסוף: 1234.5 ולא 1,234.50. טקסט סביב התוצאה מוסיפים במשפט העוטף.' },
  { limit: `מסלול Free`, value: `עד ${FREE_FIELDS_PER_FORM} שאלות בטופס, ושדה מחושב נספר ביניהן.` },
])

export const AI_NOTE = `${L('editor.field_options.computed.ai_button')} נספרת ממכסת בקשות ה-AI החודשית של המסלול, כמו כל פעולת AI ב-Formy.`

export const NOT_SUPPORTED = Object.freeze([
  'אין IF, השוואות או טקסט בנוסחה. לתנאי פשוט נותנים לאפשרויות בשאלת בחירה ניקוד 0 ו-1 ומכפילים בו; טקסט שתלוי בתוצאה מציגים בלוגיקה מותנית.',
  'אין חישוב על פני כמה תגובות. סכום של כל ההזמנות או ממוצע של כל המשיבים מחשבים בייצוא או ב-Google Sheets.',
  `שדה מחושב לא קורא רשימת פריטים כולה. בכל פריט אפשר להוסיף ${L('editor.field_options.repeater.child_types.computed')}, ואת הסכום של כל הפריטים מציגה הרשימה עצמה ב${L('editor.field_options.repeater.totals_enabled')}. רשימת פריטים זמינה מ-Basic.`,
  'שיעור המע״מ ושאר המספרים בנוסחה לא מתעדכנים לבד. אתם כתבתם אותם, ואתם מעדכנים אותם.',
  `הטופס לא גובה את הסכום. נכון ל-${CALCULATED_FIELDS_VERIFIED_LABEL} אין ב-Formy תשלום בתוך הטופס, והסכום המחושב נשמר בתגובה כנתון.`,
  'שדה מחושב לא מפיק חשבונית מס או קבלה.',
  'הסתרה מהמשיבים קובעת מה מוצג, לא מה סודי: הנוסחה והניקוד של האפשרויות נשלחים לדפדפן עם הטופס.',
  'המשיב לא יכול לשנות את התוצאה. אם החישוב שגוי, מתקנים את הנוסחה.',
])

/**
 * How other form builders calculate inside a form, from each vendor's own
 * documentation as read on the verification date.
 */
export const COMPARISON_READ_AT = CALCULATED_FIELDS_VERIFIED_AT
export const COMPARISON_ROWS = Object.freeze([
  {
    tool: 'Google Forms',
    host: 'support.google.com',
    calculation: 'בדפי העזרה של Google Forms לא מתועד שדה מחושב, וברשימת סוגי השאלות אין כזה. החשבון המתועד הוא נקודות בבוחן. את התשובות אפשר לשמור בגיליון Google Sheets מקושר ולחשב שם בנוסחאות, אחרי השליחה.',
    conditions: '—',
    plan: '—',
    sources: [
      { label: 'Google: סוגי השאלות בטופס', url: 'https://support.google.com/docs/answer/7322334?hl=iw' },
      { label: 'Google: יצירת בוחן ומתן ציון', url: 'https://support.google.com/docs/answer/7032287?hl=iw' },
      { label: 'Google: איפה שומרים את התשובות', url: 'https://support.google.com/docs/answer/2917686?hl=iw' },
    ],
  },
  {
    tool: 'Microsoft Forms',
    host: 'support.microsoft.com',
    calculation: 'בדפי העזרה מתועדים נקודות בבוחן וייצוא התוצאות ל-Excel לניתוח. לא מצאנו בהם שדה מחושב.',
    conditions: '—',
    plan: '—',
    sources: [
      { label: 'Microsoft: יצירת בוחן', url: 'https://support.microsoft.com/he-il/forms/create-a-quiz-with-microsoft-forms' },
      { label: 'Microsoft: בדיקת התוצאות ושיתופן', url: 'https://support.microsoft.com/en-us/forms/check-and-share-your-form-results' },
    ],
  },
  {
    tool: 'Jotform',
    host: 'jotform.com',
    calculation: 'כן, בווידג׳ט Form Calculation: חיבור, חיסור, כפל, חילוק, סוגריים, ופונקציות כמו round, min ו-max, עם 0 עד 10 ספרות אחרי הנקודה.',
    conditions: 'כן, בלוגיקה מותנית מסוג Update/Calculate Field.',
    plan: 'לפי Jotform הווידג׳ט חינמי, והמסלול החינמי כולל ווידג׳טים.',
    sources: [
      { label: 'Jotform: הווידג׳ט Form Calculation', url: 'https://www.jotform.com/help/259-how-to-perform-form-calculation-using-a-widget/' },
      { label: 'Jotform: חישוב בלוגיקה מותנית', url: 'https://www.jotform.com/help/268-how-to-insert-text-or-calculation-into-a-field-using-conditional-logic/' },
      { label: 'Jotform: מחירים', url: 'https://www.jotform.com/pricing/' },
    ],
  },
  {
    tool: 'Tally',
    host: 'tally.so',
    calculation: 'כן, Calculated fields: חיבור, חיסור, כפל, חילוק וסוגריים, בפעולת Calculate של הלוגיקה. לפי Tally חישוב על שדות תאריך עדיין לא זמין.',
    conditions: 'כן, דרך הלוגיקה המותנית.',
    plan: 'לפי Tally חינמי לכל המשתמשים.',
    sources: [
      { label: 'Tally: Calculated fields', url: 'https://tally.so/help/form-calculator' },
    ],
  },
  {
    tool: 'Typeform',
    host: 'typeform.com',
    calculation: 'כן, במשתני score ו-price ובמשתנים משלכם, שמחברים, מחסרים, מכפילים או מחלקים לפי כללים, עד שתי ספרות אחרי הנקודה.',
    conditions: 'כן, לכל כלל יש תנאי.',
    plan: 'בטבלת המחירים החישובים מסומנים מ-Basic ומעלה; אין בה עמודה למסלול חינמי.',
    sources: [
      { label: 'Typeform: חישוב ניקוד ומחיר', url: 'https://help.typeform.com/hc/en-us/articles/360054424131-Add-a-price-or-score-calculation-to-your-form' },
      { label: 'Typeform: מחירים', url: 'https://www.typeform.com/pricing' },
    ],
  },
  {
    tool: 'Fillout',
    host: 'fillout.com',
    calculation: 'כן, חישובים ומשתנים שנבנים מכללים, לא מנוסחה אחת, עם 0 עד 4 ספרות אחרי הנקודה ובלי סימן מטבע או מפריד אלפים.',
    conditions: 'כן, לכל כלל יש תנאי.',
    plan: 'לפי Fillout כלול במסלול החינמי.',
    sources: [
      { label: 'Fillout: Calculations', url: 'https://www.fillout.com/help/calculations' },
      { label: 'Fillout: מחירים', url: 'https://www.fillout.com/pricing' },
    ],
  },
  {
    tool: 'Cognito Forms',
    host: 'cognitoforms.com',
    calculation: 'כן, נוסחאות שמתחילות ב-=, עם השוואות, Min,‏ Max,‏ Round ועיצוב כמטבע.',
    conditions: 'כן, if … then … else.',
    plan: 'עמוד המחירים לא מפרט באיזה מסלול.',
    sources: [
      { label: 'Cognito Forms: Calculations', url: 'https://www.cognitoforms.com/support/2/calculations' },
    ],
  },
  {
    tool: 'Formy',
    host: 'formy.co.il',
    calculation: `כן, ${BLOCK}: חיבור, חיסור, כפל, חילוק, סוגריים ותשע פונקציות, עד ${fieldsPerForm} בטופס (ב-Free עד ${FREE_FIELDS_PER_FORM} שאלות בטופס, ושדה מחושב נספר ביניהן). התוצאה מתעדכנת בזמן המילוי, והשרת מחשב אותה שוב בשליחה.`,
    conditions: 'אין IF. תנאי פשוט בונים מניקוד 0 או 1 על אפשרויות, וטקסט לפי התוצאה מציגים בלוגיקה מותנית.',
    plan: 'כל המסלולים, כולל Free.',
    sources: [],
  },
])

export const COMPARISON_NOTE = 'המידע על כלים אחרים מבוסס על התיעוד שלהם כפי שנקרא ב-16 באוקטובר 2026, לא על בדיקה שלנו בכל מסלול. מוצרים משתנים, אז בדקו את המצב העדכני לפני שמחליטים. כמה מהם מאפשרים תנאים בחישוב, ש-Formy לא מאפשרת.'

export const FAQ_ITEMS = Object.freeze([
  {
    question: 'מה זה שדה מחושב בטופס?',
    answer: `שדה מחושב הוא שדה שהטופס ממלא בעצמו מתוך תשובות אחרות, למשל כמות כפול מחיר או סכום של נקודות. ב-Formy מוסיפים ${BLOCK} מ${L('editor.field_panel.add_field')} כמו כל שדה, המשיב רואה את התוצאה בזמן המילוי, והשרת מחשב אותה שוב ושומר אותה עם התגובה.`,
  },
  {
    question: 'באיזה מסלול יש שדות מחושבים ב-Formy?',
    answer: `בכל המסלולים, כולל Free, נכון ל-${CALCULATED_FIELDS_VERIFIED_LABEL}. אין עליהם תוספת תשלום, ובכל טופס אפשר עד ${fieldsPerForm} שדות מחושבים. ב-Free טופס כולל עד ${FREE_FIELDS_PER_FORM} שאלות, ושדה מחושב נספר ביניהן.`,
  },
  {
    question: 'איך מוסיפים לסכום מע״מ של 18% בטופס?',
    answer: `כותבים בנוסחה \u2066ROUND({מחיר} * 1.18, 2)\u2069 לסכום כולל מע״מ, או \u2066ROUND({מחיר} * 0.18, 2)\u2069 לסכום המע״מ בלבד. ${VAT_RATE_PERCENT}% הוא שיעור המע״מ בישראל מ-${VAT_EFFECTIVE_LABEL}, לפי רשות המסים. Formy לא מעדכנת את השיעור לבד, ולכן אם הוא ישתנה מעדכנים את הנוסחה.`,
  },
  {
    question: 'איך מוציאים מע״מ מסכום שכבר כולל מע״מ?',
    answer: 'מכפילים ב-18 ומחלקים ב-118: \u2066ROUND({סכום כולל} * 18/118, 2)\u2069 הוא סכום המע״מ, ו-\u2066ROUND({סכום כולל} / 1.18, 2)\u2069 הוא המחיר לפני מע״מ. מ-1,180 ₪ מתקבלים 180 ₪ מע״מ ו-1,000 ₪ לפני מע״מ.',
  },
  {
    question: 'המשיב רואה את התוצאה לפני שהוא שולח?',
    answer: `כן, אם השדה מוצג: התוצאה מתעדכנת תוך כדי הקלדה, כשורת טקסט, בתיבת קלט נעולה או בתוך משפט כמו ״סה״כ לתשלום: 424.8 ₪״. אפשר גם להסתיר את השדה. בשליחה השרת מחשב שוב ושומר את התוצאה שלו.`,
  },
  {
    question: 'אפשר לעגל תוצאה, למשל לשקל שלם או לחצי?',
    answer: 'כן. \u2066ROUND({סכום}, 2)\u2069 מעגל לאגורות ו-\u2066ROUND({סכום})\u2069 לשקל שלם. CEIL מעגל תמיד למעלה ו-FLOOR תמיד למטה. לעיגול לחצי מכפילים ב-2, מעגלים ומחלקים: \u2066ROUND({שעות} * 2) / 2\u2069 הופך 3.3 ל-3.5.',
  },
  {
    question: 'יש ב-Formy פונקציית IF או תנאים בנוסחה?',
    answer: 'לא. הנוסחה מקבלת חיבור, חיסור, כפל, חילוק, סוגריים ותשע פונקציות: ABS, CEIL, FLOOR, ROUND, MIN, MAX, MONTH, YEAR ו-DAY. לתנאי פשוט נותנים לאפשרויות בשאלת בחירה ניקוד 0 ו-1 ומכפילים בו; לתקרה או לרצפה משתמשים ב-MIN וב-MAX.',
  },
  {
    question: 'איפה מגדירים משתנים מחושבים?',
    answer: `אין ב-Formy מסך נפרד של משתנים. כל חישוב הוא ${BLOCK} בטופס, וכדי שלא יוצג למשיב בוחרים ב${L('editor.field_state.label')} ${L('editor.field_state.hidden')}. שדה מחושב יכול להשתמש בתוצאה של שדה מחושב אחר, עד שרשרת של ${dependencyDepth}.`,
  },
  {
    question: 'איך שדה מחושב עובד עם לוגיקה מותנית?',
    answer: `בתנאי של לוגיקה בוחרים שדה מחושב כמו כל שדה, למשל כדי להציג שאלה כשהסה״כ עובר סכום מסוים, או פסקת תוצאה לכל טווח ציון. לשאלה שנכנסת לחישוב ומוצגת רק לפי תנאי, כדאי לבחור ב${L('editor.field_state.label')} את ${L('editor.field_state.hidden')} ולתת לה ${L('editor.field_options.prefill')} 0. כך, כשהיא לא מוצגת, החישוב קורא 0. שאלה שתנאי מסתיר נספרת כשאלה שלא מולאה, גם עם ${L('editor.field_options.prefill')}, והתוצאה נשארת ריקה.`,
  },
  {
    question: 'התוצאה מגיעה ל-Google Sheets, ל-PDF ולמייל?',
    answer: 'כן. התוצאה נשמרת עם התגובה ומופיעה בטבלת התגובות, ב-PDF של התגובה, במייל ההתראה, בייצוא ל-Excel ול-CSV ובחיבור ל-Google Sheets. ב-PDF ובמייל היא מוצגת עם המשפט העוטף שכתבתם; בייצוא ל-Excel תוצאה בלי משפט נשמרת כמספר.',
  },
  {
    question: 'למה השדה המחושב נשאר ריק?',
    answer: `בדרך כלל כי שדה שהנוסחה קוראת עוד לא מולא: Formy לא מחשבת חוסר כאפס. סיבות נוספות: חילוק באפס, הפניה לשדה שנמחק, נוסחה שאי אפשר לחשב, חישובים שתלויים זה בזה במעגל, או יותר מ-${fieldsPerForm} שדות מחושבים בטופס.`,
  },
  {
    question: 'אפשר לחשב סכום של רשימת פריטים?',
    answer: `כן, בתוך הרשימה: ${L('editor.field_options.repeater.child_types.computed')} בכל פריט מחשב למשל כמות כפול מחיר לאותו פריט, ו${L('editor.field_options.repeater.totals_enabled')} מציג את הסכום של כל הפריטים. שדה מחושב מחוץ לרשימה לא קורא אותה. רשימת פריטים זמינה מ-Basic.`,
  },
  {
    question: 'עוזר ה-AI יכול לכתוב את הנוסחה?',
    answer: `כן. ב${L('editor.field_options.computed.advanced_label')} לוחצים ${L('editor.field_options.computed.ai_button')} ומתארים במילים, למשל כמות כפול מחיר ועוד 18% מע״מ, והעוזר כותב נוסחה מהשדות שבטופס. חישוב שדורש תנאים או טקסט הוא לא כותב. כל בקשה נספרת ממכסת בקשות ה-AI החודשית של המסלול.`,
  },
  {
    question: 'אפשר לחשב סכום אוטומטית בגוגל פורמס?',
    answer: `נכון ל-${CALCULATED_FIELDS_VERIFIED_LABEL}, בדפי העזרה של Google Forms לא מתועד שדה מחושב, והחשבון המתועד שם הוא נקודות בבוחן. את התשובות אפשר לשמור בגיליון Google Sheets מקושר ולחשב שם בנוסחאות, אחרי השליחה. ב-Formy החישוב קורה בתוך הטופס, מול המשיב, ונשמר עם התגובה.`,
  },
  {
    question: 'אם אשנה את הנוסחה, התגובות הקודמות ישתנו?',
    answer: 'לא. כל תגובה נשמרת עם התוצאה שחושבה כשנשלחה, ולכן נוסחה חדשה חלה רק מכאן והלאה. תגובה שעורכים אחרי השינוי מחושבת מחדש לפי הנוסחה העדכנית.',
  },
])

export const RELATED_LINKS = Object.freeze([
  { to: '/features/quiz-builder', label: 'בוחן ושאלון עם ניקוד' },
  { to: '/features/conditional-logic', label: 'לוגיקה מותנית בטופס' },
  { to: '/features/repeatable-items', label: 'רשימת פריטים בטופס' },
  { to: '/features/google-sheets-integration', label: 'חיבור טפסים ל-Google Sheets' },
  { to: '/features/pdf-export', label: 'PDF לכל תגובה' },
  { to: '/tools/price-quote-generator', label: 'מחולל הצעת מחיר' },
  { to: '/compare/fillout', label: 'Formy מול Fillout: חתימה, סבב ומחיר' },
  { to: '/pricing', label: 'מחירים ומה כלול בכל מסלול' },
  { to: '/features', label: 'כל היכולות של Formy' },
])
