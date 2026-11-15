/**
 * @fileoverview /features/repeatable-items: item lists in a form
 * ("רשימת פריטים") and one Google Sheets row per item.
 *
 * Capability manifest ids `repeatable-group` and `item-rows`
 * (client/data/capabilities.js). Plan gate: the plan feature
 * `repeatable_groups`, Basic and above (api/config/plans.php). Limits:
 * api/app/Service/Forms/RepeaterSchema.php.
 *
 * Every number, plan, price and interface label the page states lives in this
 * file, and test/unit/repeatable-items-page.test.ts pins each one to what it
 * describes: the limits to RepeaterSchema, the plan to the plan matrix, every
 * quoted label to client/i18n/lang/he.json. When the product changes, that
 * test fails before the page says something untrue.
 *
 * Brief and claims ledger: docs/seo/briefs/features/repeatable-items.md.
 * Author: Tomer Gal (CTO). Approval: approved by Tomer Gal (CTO) — standing
 * approval, 2026-10-16.
 */

import { FALLBACK_PLAN_MATRIX } from '../../lib/billing/plan-matrix.js'

export const REPEATABLE_ITEMS_PATH = '/features/repeatable-items'

/** The page's manifest ids (page provenance). */
export const REPEATABLE_ITEMS_CAPABILITIES = Object.freeze(['repeatable-group', 'item-rows'])

/**
 * First published (the day the page went live), and the day every fact below was last
 * checked against production. The page's dateModified is the later of the two, so it
 * never precedes publication.
 */
export const REPEATABLE_ITEMS_PUBLISHED_AT = '2026-10-17'
export const REPEATABLE_ITEMS_VERIFIED_AT = '2026-10-16'
export const REPEATABLE_ITEMS_VERIFIED_LABEL = '16 באוקטובר 2026'
export const REPEATABLE_ITEMS_MODIFIED_AT = REPEATABLE_ITEMS_VERIFIED_AT > REPEATABLE_ITEMS_PUBLISHED_AT ? REPEATABLE_ITEMS_VERIFIED_AT : REPEATABLE_ITEMS_PUBLISHED_AT

/**
 * The plan feature that gates adding an item list. A list already saved on a
 * form stays saveable after a downgrade (FormDefinitionValidator gates only
 * newly introduced lists).
 */
export const ITEM_LIST_PLAN_FEATURE = 'repeatable_groups'

/** RepeaterSchema's limits, as the page states them. */
export const ITEM_LIST_LIMITS = Object.freeze({
  fieldsPerItem: 10, // MAX_CHILD_FIELDS
  itemsCeiling: 100, // ENTRIES_CEILING
  defaultMaxItems: 20, // DEFAULT_MAX_ENTRIES
  cellsPerResponse: 1000, // MAX_CELLS_PER_SUBMISSION
  bytesPerResponse: 1048576, // MAX_BYTES_PER_SUBMISSION, shown as 1MB
})

/**
 * Interface labels the page quotes, keyed by their i18n path. The page writes
 * them through this map so a label is spelled one way, and the test compares
 * each with he.json.
 */
export const UI_LABELS = Object.freeze({
  'forms.repeaterInput.add': 'הוספת פריט',
  'forms.repeaterInput.entry': 'פריט',
  'forms.repeaterInput.next_item': 'לפריט הבא',
  'forms.repeaterInput.previous_item': 'לפריט הקודם',
  'forms.repeaterInput.undo': 'ביטול המחיקה',
  'editor.field_options.repeater.starter_prompt': 'מה מופיע בכל פריט?',
  'editor.field_options.repeater.starter.category_amount': 'סעיף וסכום',
  'editor.field_options.repeater.starter.participants': 'משתתפים',
  'editor.field_options.repeater.starter.blank': 'רשימה ריקה',
  'editor.field_options.repeater.fields_title': 'שדות בכל פריט',
  'editor.field_options.repeater.add_field': 'הוספת שדה',
  'editor.field_options.repeater.child_required': 'שדה חובה',
  'editor.field_options.repeater.child_hidden': 'הסתרה מהמשיבים',
  'editor.field_options.repeater.limits_title': 'כמה פריטים אפשר להוסיף',
  'editor.field_options.repeater.add_label': 'כיתוב כפתור ההוספה',
  'editor.field_options.repeater.entry_label': 'שם לכל פריט',
  'editor.field_options.repeater.totals_enabled': 'הצגת סיכום של הפריטים',
  'editor.field_options.repeater.total_must_equal': 'הסכום חייב להתאים לשדה אחר',
  'editor.field_options.repeater.condition_title': 'הצגה לפי תשובה',
  'editor.field_options.repeater.condition_scope_item': 'באותו פריט',
  'editor.field_options.repeater.condition_scope_form': 'בשאר הטופס',
  'editor.field_options.repeater.condition_save': 'שמירת התנאי',
  'editor.field_options.repeater.move_action': 'העברה לרשימת פריטים',
  'integrations.google_sheets.row_mode_label': 'מה תהיה כל תגובה בגיליון?',
  'integrations.google_sheets.row_mode_submission': 'שורה אחת לכל תגובה',
  'integrations.google_sheets.row_mode_items': 'שורה לכל פריט ברשימה',
  'integrations.google_sheets.row_group_label': 'לפי איזו רשימה לפצל את השורות?',
  'integrations.google_sheets.item_header_qualified': 'שם הרשימה ושם השדה',
  'integrations.google_sheets.item_header_field': 'שם השדה בלבד',
  'integrations.google_sheets.technical_columns_label': 'הצגת מזהה תגובה ומספר פריט',
  'editor.export.rows_summary': 'מבנה השורות',
  'forms.show.nav.integrations': 'אינטגרציות',
  'forms.show.nav.submissions': 'תגובות',
  'editor.export.button': 'ייצוא',
  'editor.export.title': 'ייצוא תגובות',
  'editor.export.action_one': 'ייצוא תגובה אחת',
  'editor.export.close': 'סגירה',
  'plan_limits.plan_labels.basic': 'בייסיק',
  'editor.presentation.classic_label': 'קלאסי',
  'editor.presentation.focused_label': 'ממוקד',
  'plan_limits.scenarios.repeatable_groups.title': 'רשימת פריטים זמינה מבייסיק',
  'editor.preview.pdf.repeater_total': 'סה״כ',
})

const L = (key) => {
  const label = UI_LABELS[key]
  if (!label) throw new Error(`Unknown interface label ${key}`)
  return `״${label}״`
}

/** The block's own name, from client/data/blocks_types.json (`repeater.title`). */
export const BLOCK_TITLE = 'רשימת פריטים'
const BLOCK = `״${BLOCK_TITLE}״`

/**
 * Real screenshots of the product, captured on 2026-10-16 from a local run of
 * Formy (the seo-geo-integration trunk build) with invented demo data: a group
 * registration form whose list, ״משתתפים״, holds a name, an email and a meal
 * choice. Metadata is stripped. /img/** is cached as immutable, so new bytes
 * need new file names. The editor shot is the page's hero and its
 * primaryImageOfPage.
 */
export const SCREENSHOTS_CAPTURED_AT = '2026-10-16'
export const DEMO_FORM = Object.freeze({ title: 'הרשמה קבוצתית לסדנה', addLabel: 'הוספת משתתף', submit: 'שליחת ההרשמה' })

const SCREENSHOT_NOTE = 'צילום מסך מהמוצר, עם נתונים בדויים.'

export const SCREENSHOTS = Object.freeze({
  editor: Object.freeze({
    webp: '/img/product/repeatable-items-editor-he.webp',
    jpg: '/img/product/repeatable-items-editor-he.jpg',
    width: 1600,
    height: 944,
    alt: `עורך הטפסים של Formy עם הטופס ״${DEMO_FORM.title}״. בחלונית ההגדרות של רשימת הפריטים ״משתתפים״: שלושה שדות בכל פריט (שם מלא, דוא"ל וארוחה), הכפתור ״הוספת שדה״, הכיתוב ״${DEMO_FORM.addLabel}״ והשם ״משתתף״ לכל פריט, מינימום 1 ומקסימום 10 פריטים, והאפשרות ״הצגת סיכום של הפריטים״. בתצוגה המקדימה: משתתף 1 והכפתור ״${DEMO_FORM.addLabel}״.`,
    caption: `ההגדרות של רשימת פריטים בעורך: מה יש בכל פריט, איך קוראים לכפתור ולכל פריט, וכמה פריטים אפשר להוסיף. ${SCREENSHOT_NOTE}`,
  }),
  respondent: Object.freeze({
    webp: '/img/product/repeatable-items-respondent-he.webp',
    jpg: '/img/product/repeatable-items-respondent-he.jpg',
    width: 640,
    height: 1231,
    alt: `טופס הרשמה בטלפון: אחרי שם הארגון ואיש הקשר, ברשימה ״משתתפים״ מוצג משתתף 2 עם שם מלא, דוא"ל ובחירת ארוחה, והמשתתף הבא נראה בקצה. מעל הפריטים הכפתורים ״לפריט הקודם״ ו״לפריט הבא״, ומתחתם הכפתורים ״${DEMO_FORM.addLabel}״ ו״${DEMO_FORM.submit}״.`,
    caption: `כך המשיב רואה את הרשימה בטלפון: הפריטים זה לצד זה, ועוברים ביניהם בגלילה או בכפתורים. ${SCREENSHOT_NOTE}`,
  }),
  exportRows: Object.freeze({
    webp: '/img/product/repeatable-items-export-rows-he.webp',
    jpg: '/img/product/repeatable-items-export-rows-he.jpg',
    width: 960,
    height: 1393,
    alt: 'חלון ״ייצוא תגובות״ ב-Formy: סוג הקובץ גיליון Excel · XLSX, כל שדות התשובה הפעילים, ותחת ״מבנה השורות״ נבחרה שורה לכל פריט ברשימה ״משתתפים״, עם ההסבר שתגובה אחת מתפצלת לשורה לכל פריט שמולא. בתחתית הכפתורים ״ייצוא תגובה אחת״ ו״סגירה״.',
    caption: `בייצוא ל-Excel או ל-CSV בוחרים בכל הורדה אם כל תגובה תהיה שורה אחת, או שכל פריט יקבל שורה משלו. ${SCREENSHOT_NOTE}`,
  }),
})

/**
 * The column headers an item-row Google Sheets connection writes before the
 * answers (api/resources/lang/he/messages.php, integrations.google_sheets).
 */
export const SHEETS_LEADING_HEADERS = Object.freeze(['חותמת זמן', 'מזהה תגובה', 'מספר פריט'])

/** RepeaterSchema::ALLOWED_CHILD_TYPES with their labels in the editor, in its order. */
export const ITEM_FIELD_TYPES = Object.freeze([
  { type: 'text', label: 'טקסט' },
  { type: 'number', label: 'מספר' },
  { type: 'select', label: 'בחירה מרשימה' },
  { type: 'date', label: 'תאריך' },
  { type: 'email', label: 'דוא"ל' },
  { type: 'phone_number', label: 'טלפון' },
  { type: 'checkbox', label: 'תיבת סימון' },
  { type: 'url', label: 'קישור' },
  { type: 'computed', label: 'ערך מחושב' },
])

const typeList = () => {
  const labels = ITEM_FIELD_TYPES.map((field) => field.label)
  return `${labels.slice(0, -1).join(', ')} או ${labels[labels.length - 1]}`
}

const number = (value) => new Intl.NumberFormat('he-IL').format(value)
const { fieldsPerItem, itemsCeiling, defaultMaxItems, cellsPerResponse } = ITEM_LIST_LIMITS

const TIER_NAMES = Object.freeze({ free: 'Free', lite: 'Lite', basic: 'Basic', pro: 'Pro', enterprise: 'Unlimited (ללא הגבלה)' })

/** Tiers whose plan includes item lists, in tier order: Basic, Pro, Unlimited. */
export const ITEM_LIST_TIERS = Object.freeze(
  FALLBACK_PLAN_MATRIX.tier_order.filter((tier) => FALLBACK_PLAN_MATRIX.tiers[tier].features[ITEM_LIST_PLAN_FEATURE]),
)

const priceText = (tier) => {
  const { monthly, yearly } = FALLBACK_PLAN_MATRIX.tiers[tier].price
  if (monthly === null || monthly === undefined) return 'לפי הצעת מחיר'
  if (monthly === 0) return '₪0'
  return `₪${number(monthly)} לחודש, או ₪${number(yearly)} לחודש בחיוב שנתי`
}

/** One row per plan, read from the plan matrix the pricing page renders. */
export const PLAN_ROWS = Object.freeze(FALLBACK_PLAN_MATRIX.tier_order.map((tier) => {
  const included = FALLBACK_PLAN_MATRIX.tiers[tier].features[ITEM_LIST_PLAN_FEATURE] === true
  return {
    tier,
    name: TIER_NAMES[tier],
    included,
    availability: included
      ? 'כלולה'
      : `לא כלולה. הבלוק מופיע בעורך עם התג ${L('plan_limits.plan_labels.basic')}`,
    price: priceText(tier),
  }
}))

const includedNames = ITEM_LIST_TIERS.map((tier) => TIER_NAMES[tier])

/** "Basic, Pro ו-Unlimited (ללא הגבלה)", from the plan matrix. */
export const ITEM_LIST_PLANS_PHRASE = `${includedNames.slice(0, -1).join(',\u200f ')} ו-${includedNames[includedNames.length - 1]}`
const includedPhrase = ITEM_LIST_PLANS_PHRASE

export const PAGE = Object.freeze({
  title: 'טופס עם רשימת פריטים ושורה לכל פריט ב-Google Sheets',
  description: `ב-Formy המשיב מוסיף לטופס כמה פריטים, משתתפים או הוצאות במילוי אחד, וכל פריט יכול להגיע ל-Google Sheets בשורה משלו. מ-Basic, עד ${fieldsPerItem} שדות בפריט ו-${itemsCeiling} פריטים.`,
  eyebrow: 'יכולות Formy · בניית טפסים',
  heading: 'רשימת פריטים בטופס: כמה פריטים, משתתפים או הוצאות במילוי אחד',
  breadcrumb: 'רשימת פריטים בטופס',
  answer: `רשימת פריטים היא שדה בטופס של Formy שבו המשיב לוחץ ${L('forms.repeaterInput.add')} ומוסיף כמה פריטים שהוא צריך: מוצרים בהזמנה, משתתפים ברישום קבוצתי, בני משפחה או הוצאות בבקשת החזר. כל הפריטים נשלחים בתגובה אחת, ובחיבור ל-Google Sheets אפשר לבחור שכל פריט ייכתב בשורה משלו, לצד שאר פרטי התגובה.`,
  statement: `נכון ל-${REPEATABLE_ITEMS_VERIFIED_LABEL}, Formy (פורמי) תומכת ברשימת פריטים במסלולי ${includedPhrase}: עד ${fieldsPerItem} שדות בכל פריט ועד ${itemsCeiling} פריטים במילוי אחד. במסלולי Free ו-Lite הבלוק מופיע בעורך עם התג ${L('plan_limits.plan_labels.basic')}, ואי אפשר להוסיף אותו לטופס.`,
})

/** The short facts beside the opening answer. */
export const QUICK_FACTS = Object.freeze([
  { term: 'מסלול', detail: includedPhrase },
  { term: 'שדות בכל פריט', detail: `עד ${fieldsPerItem}` },
  { term: 'פריטים במילוי אחד', detail: `עד ${itemsCeiling}; ברירת המחדל ${defaultMaxItems}` },
  { term: 'ב-Google Sheets', detail: 'שורה אחת לכל תגובה, או שורה לכל פריט. בוחרים ביצירת החיבור' },
  { term: 'בייצוא', detail: 'Excel ו-CSV: שורה לכל פריט, לבחירה בכל הורדה' },
  { term: 'לא בתוך פריט', detail: 'העלאת קובץ, חתימה ורשימה נוספת' },
])

export const SECTION_NAV = Object.freeze([
  { id: 'what', label: 'מה זה' },
  { id: 'howto', label: 'איך מגדירים' },
  { id: 'sheets', label: 'שורה לכל פריט' },
  { id: 'outputs', label: 'איפה הפריטים מופיעים' },
  { id: 'limits', label: 'מגבלות ומסלולים' },
  { id: 'examples', label: 'דוגמאות' },
  { id: 'not', label: 'מה זה לא עושה' },
  { id: 'compare', label: 'בכלים אחרים' },
  { id: 'faq', label: 'שאלות נפוצות' },
])

export const WHAT_PARAGRAPHS = Object.freeze([
  'בלי רשימת פריטים יש שתי דרכים לאסוף כמה פריטים: למלא את אותו טופס כמה פעמים, או לבנות מראש שדות קבועים כמו ״אורח 1״, ״אורח 2״ ו״אורח 3״. הדרך הראשונה משכפלת את כל שאר הפרטים ויוצרת כמה תגובות שקשה לקשר ביניהן. השנייה עוצרת את המשיב במספר שקבעתם, ומשאירה עמודות ריקות בגיליון.',
  `ברשימת פריטים קובעים פעם אחת מה יש בכל פריט, למשל שם מלא ודוא"ל, והמשיב מוסיף פריטים לפי הצורך, עד המקסימום שהגדרתם. הוא ממלא את הטופס פעם אחת, מעלה קובץ אחד אם צריך, ושולח תגובה אחת שמכילה את כל הפריטים. בכלים אחרים זה נקרא לפעמים שורות חוזרות, קבוצה חוזרת או Repeater.`,
  `הפריטים מוצגים זה לצד זה. בטופס צר גוללים ביניהם לרוחב או עוברים בכפתורים ${L('forms.repeaterInput.next_item')} ו${L('forms.repeaterInput.previous_item')}. פריט שנמחק בטעות אפשר להחזיר ב${L('forms.repeaterInput.undo')}.`,
])

/**
 * The worked example: one response with three participants, and the rows an
 * item-row connection writes for it. Invented data, shown as data, not as a
 * picture of the interface.
 */
export const EXAMPLE_RESPONSE = Object.freeze({
  shared: [
    { label: 'הארגון', value: 'סטודיו לדוגמה' },
    { label: 'איש קשר', value: 'נועה לוי' },
  ],
  listName: 'משתתפים',
  childLabels: ['שם מלא', 'דוא"ל'],
  items: [
    ['דני כהן', 'dani@example.com'],
    ['מאיה לוי', 'maya@example.com'],
    ['יוסי מזרחי', 'yossi@example.com'],
  ],
  timestamp: '2026-10-16 10:42',
  responseRef: 'R-1042',
})

export const EXAMPLE_SHEET = Object.freeze({
  headers: [
    ...SHEETS_LEADING_HEADERS,
    ...EXAMPLE_RESPONSE.shared.map((field) => field.label),
    ...EXAMPLE_RESPONSE.childLabels.map((label) => `${EXAMPLE_RESPONSE.listName}: ${label}`),
  ],
  rows: EXAMPLE_RESPONSE.items.map((item, index) => [
    EXAMPLE_RESPONSE.timestamp,
    EXAMPLE_RESPONSE.responseRef,
    String(index + 1),
    ...EXAMPLE_RESPONSE.shared.map((field) => field.value),
    ...item,
  ]),
  caption: `כך נכתבת התגובה בחיבור ${L('integrations.google_sheets.row_mode_items')}, עם כותרות ברירת המחדל: שם הרשימה ושם השדה. הארגון ואיש הקשר חוזרים בכל שורה, ו״מזהה תגובה״ מקשר בין השורות של אותה תגובה. בחיבור ${L('integrations.google_sheets.row_mode_submission')} אותה תגובה היא שורה אחת, וכל המשתתפים בתא אחד, משתתף בכל שורה בתוך התא.`,
})

/** The setup procedure: the visible <ol> and the HowTo structured data. */
export const SETUP_STEPS = Object.freeze([
  {
    name: 'מוסיפים את הבלוק',
    text: `בעורך הטופס, ברשימת הבלוקים, בוחרים ${BLOCK}. במסלולי Free ו-Lite הבלוק מסומן ${L('plan_limits.plan_labels.basic')}, ובחירה בו פותחת את ${L('plan_limits.scenarios.repeatable_groups.title')} במקום להוסיף שדה.`,
  },
  {
    name: 'בוחרים נקודת התחלה',
    text: `תחת ${L('editor.field_options.repeater.starter_prompt')} בוחרים ${L('editor.field_options.repeater.starter.category_amount')} (בחירה מרשימה וסכום), ${L('editor.field_options.repeater.starter.participants')} (שם מלא ודוא"ל) או ${L('editor.field_options.repeater.starter.blank')}. כל שדה שנוסף אפשר לשנות או למחוק.`,
  },
  {
    name: 'מגדירים את השדות בכל פריט',
    text: `תחת ${L('editor.field_options.repeater.fields_title')} לוחצים ${L('editor.field_options.repeater.add_field')}, עד ${fieldsPerItem} שדות בפריט: ${typeList()}. לכל שדה אפשר לסמן ${L('editor.field_options.repeater.child_required')} או ${L('editor.field_options.repeater.child_hidden')}.`,
  },
  {
    name: 'קובעים כמה פריטים',
    text: `ב${L('editor.field_options.repeater.limits_title')} מגדירים מינימום ומקסימום. המקסימום יכול להגיע ל-${itemsCeiling} פריטים במילוי אחד, וברירת המחדל היא ${defaultMaxItems}.`,
  },
  {
    name: 'נותנים שמות שהמשיב יבין',
    text: `ב${L('editor.field_options.repeater.add_label')} וב${L('editor.field_options.repeater.entry_label')} כותבים את מה שהמשיב יקרא, למשל ״הוספת משתתף״ ו״משתתף״ במקום ${L('forms.repeaterInput.add')} ו${L('forms.repeaterInput.entry')}.`,
  },
  {
    name: 'מוסיפים סיכום (רשות)',
    text: `${L('editor.field_options.repeater.totals_enabled')} מציג למשיב סכום מתעדכן של שדה מספר או ערך מחושב בפריטים. ${L('editor.field_options.repeater.total_must_equal')} חוסם את השליחה עד שסכום הפריטים שווה לשדה מספר אחר בטופס, למשל סכום החשבונית.`,
  },
  {
    name: 'מציגים שדה לפי תשובה (רשות)',
    text: `בשדה שבתוך הפריט בוחרים ${L('editor.field_options.repeater.condition_title')}, בוחרים שדה ${L('editor.field_options.repeater.condition_scope_item')} או ${L('editor.field_options.repeater.condition_scope_form')} ואת התשובה שתציג אותו, ולוחצים ${L('editor.field_options.repeater.condition_save')}. התנאי נבדק בנפרד בכל פריט.`,
  },
  {
    name: 'מחברים לגיליון או מייצאים',
    text: `אחרי הפרסום, בלשונית ${L('forms.show.nav.integrations')} של הטופס יוצרים חיבור ל-Google Sheets ובוחרים ב${L('integrations.google_sheets.row_mode_label')} את ${L('integrations.google_sheets.row_mode_items')}. בייצוא תגובות ל-Excel או ל-CSV בוחרים תחת ${L('editor.export.rows_summary')} שורה לכל פריט.`,
  },
])

export const SETUP_NOTES = Object.freeze([
  `שדה שכבר קיים בטופס אפשר להעביר לתוך הרשימה: בהגדרות השדה בוחרים ${L('editor.field_options.repeater.move_action')}. תגובות שהתקבלו לפני ההעברה שומרות את הערך במקומו המקורי.`,
  `הבלוק זמין בשני סגנונות הטופס: ${L('editor.presentation.classic_label')} ו${L('editor.presentation.focused_label')}, שבו מוצגת שאלה אחת בכל שלב.`,
])

export const SHEETS_INTRO = `כברירת מחדל, חיבור ל-Google Sheets כותב שורה אחת לכל תגובה. כשבטופס יש רשימת פריטים, החיבור של Formy ל-Google Sheets מציע גם ${L('integrations.google_sheets.row_mode_items')}: תגובה עם שלושה פריטים מתווספת כשלוש שורות, וכל שורה כוללת גם את שאר השדות בטופס. כך מסננים, ממיינים ובונים טבלת ציר לפי הפריטים. הפיצול לשורות נעשה בחיבור המובנה עצמו, בלי תרחיש ב-Make או סקריפט בגיליון שיפרקו את הרשימה.`

export const SHEETS_POINTS = Object.freeze([
  {
    title: 'בוחרים פעם אחת, ביצירת החיבור',
    text: `${L('integrations.google_sheets.row_mode_label')} נקבע כשיוצרים את החיבור, ואחר כך מוצג תחת ${L('editor.export.rows_summary')} בלי אפשרות לשנות. שינוי היה משאיר באותו גיליון שורות בשני מבנים. רוצים מבנה אחר? יוצרים חיבור נוסף, שכותב ללשונית חדשה, ומשהים את הקודם.`,
  },
  {
    title: 'לשונית חדשה בשם הטופס',
    text: 'חיבור של שורה לכל פריט כותב ללשונית נפרדת בשם הטופס, בקובץ חדש או בגיליון קיים ש-Formy יצרה או שבחרתם בבורר הקבצים של Google (Formy מחזיקה רק בהרשאת drive.file). הלשוניות והנתונים שכבר בקובץ לא משתנים.',
  },
  {
    title: 'כותרות ועמודות מעקב',
    text: `העמודות הראשונות הן ${SHEETS_LEADING_HEADERS.map((header) => `״${header}״`).join(', ').replace(/, ([^,]*)$/, ' ו$1')}. בכותרות של עמודות הרשימה ברירת המחדל היא ${L('integrations.google_sheets.item_header_qualified')}, למשל ״משתתפים: שם מלא״, ואפשר לבחור ${L('integrations.google_sheets.item_header_field')}. את מזהה התגובה ומספר הפריט אפשר להסתיר במתג ${L('integrations.google_sheets.technical_columns_label')}; הם מוסתרים בגיליון ולא נמחקים.`,
  },
  {
    title: 'מספרים נכתבים כמספרים',
    text: 'תשובה לשדה מספר נכתבת כתא מספרי כשהיא מספר פשוט, כך שאפשר לסכם עמודת סכום או כמות. מספר שמתחיל באפס, טלפון וטקסט נשארים טקסט, כדי שאפס בהתחלה לא ייעלם.',
  },
  {
    title: 'מסכמים רק עמודות מהרשימה',
    text: 'הפרטים המשותפים חוזרים בכל שורה. סכום של עמודה כזו, למשל סכום החשבונית, יוצא מנופח פי מספר הפריטים. מסכמים את עמודות הרשימה עצמה.',
  },
  {
    title: 'קובץ אחד לכל תגובה',
    text: 'קובץ שהועלה שייך לתגובה כולה. הוא לא מועלה שוב לכל שורה, וכל שורה מקבלת את הקישור אליו. כדי שהקבצים יועתקו ל-Google Drive צריך חיבור Drive נפרד.',
  },
  {
    title: 'נכתב פעם אחת, כשהתגובה נשלחת',
    text: `השורות נכתבות כשהתגובה נשלחת לראשונה. עריכה של התגובה אחר כך לא משנה שורות שכבר בגיליון, ו-Formy לא מוחקת שורה שנכתבה. צריך את המצב העדכני? ייצוא לאקסל מלשונית ${L('forms.show.nav.submissions')} משקף תמיד את מה ששמור עכשיו.`,
  },
  {
    title: 'רשימה אחת לכל חיבור',
    text: `בטופס עם כמה רשימות, החיבור מפצל לפי הרשימה שבוחרים ב${L('integrations.google_sheets.row_group_label')}. שאר הרשימות נכתבות בתא אחד בכל שורה. תגובה שבה רשימה שאינה חובה נשארה ריקה עדיין נכתבת, כשורה אחת עם תאי פריט ריקים.`,
  },
])

/** Where the items appear after a submission. */
export const OUTPUT_ROWS = Object.freeze([
  {
    surface: 'טבלת התגובות',
    how: 'בתא של הרשימה מופיע מספר הפריטים, ולצדו הסכום אם הפעלתם סיכום. כשפותחים תגובה, כל פריט מוצג בנפרד עם שמות השדות.',
  },
  {
    surface: 'PDF של תגובה',
    how: `הרשימה מודפסת כטבלה: עמודה לכל שדה, שורה לכל פריט, ושורת ${L('editor.preview.pdf.repeater_total')} כשהסיכום מופעל. רשימה ארוכה ממשיכה בעמוד הבא.`,
  },
  {
    surface: 'התראות במייל, ב-Slack, ב-Discord וב-Telegram',
    how: 'כל פריט מופיע בשורה משלו, בצורה ״שם השדה: ערך״.',
  },
  {
    surface: 'ייצוא Excel ו-CSV',
    how: `בחלון ${L('editor.export.button')}, תחת ${L('editor.export.rows_summary')}, בוחרים בכל הורדה ${L('integrations.google_sheets.row_mode_submission')} או שורה לכל פריט ברשימה מסוימת. ייצוא JSON,\u200f PDF ו-ZIP נשאר רשומה אחת לכל תגובה.`,
  },
  {
    surface: 'Webhook ו-Make',
    how: 'הרשימה נשלחת כמערך של פריטים, ולצדה שמות השדות וסוגיהם, כך שתרחיש יכול לעבור על הפריטים אחד-אחד.',
  },
  {
    surface: 'סבב חתימות ואישורים',
    how: 'מי שמאשר או חותם אחרי המשיב רואה את הפריטים כפי שמולאו, עם שמות השדות שהיו בטופס ברגע השליחה.',
  },
])

export const LIMIT_ROWS = Object.freeze([
  { limit: 'שדות בכל פריט', value: `עד ${fieldsPerItem}` },
  { limit: 'פריטים במילוי אחד', value: `עד ${itemsCeiling}. אתם קובעים מינימום ומקסימום; ברירת המחדל ${defaultMaxItems}` },
  {
    limit: 'תאים חוזרים בתגובה אחת',
    value: `עד ${number(cellsPerResponse)} בכל הרשימות יחד (פריטים כפול שדות בפריט), למשל ${itemsCeiling} פריטים של ${fieldsPerItem} שדות`,
  },
  { limit: 'נפח התשובות ברשימות', value: 'עד 1MB בתגובה אחת' },
  { limit: 'רשימות בטופס אחד', value: 'אין מגבלה נפרדת; תקרת התאים משותפת לכולן' },
  { limit: 'שדות בטופס', value: 'ללא הגבלה ב-Basic ומעלה' },
])

export const DOWNGRADE_NOTE = 'רשימה שכבר שמורה בטופס נשארת בו גם אחרי מעבר למסלול נמוך יותר: הטופס ממשיך לקבל תגובות, ואפשר להמשיך לערוך אותו. רק הוספה של רשימה חדשה דורשת Basic ומעלה.'

/** Worked cases. Each is a setup someone can copy in the editor. */
export const EXAMPLES = Object.freeze([
  {
    id: 'order-lines',
    title: 'הזמנת רכש עם כמה פריטים',
    who: 'צוות רכש או בעל עסק שמזמינים מספק כמה פריטים בהזמנה אחת.',
    item: 'פריט (טקסט או בחירה מרשימה), כמות (מספר), מחיר ליחידה (מספר) וסכום לשורה (ערך מחושב: כמות כפול מחיר).',
    setup: `${L('editor.field_options.repeater.totals_enabled')} על הסכום לשורה מציג את סך ההזמנה בזמן המילוי.`,
    result: 'בגיליון: שורה לכל פריט, עם מספר ההזמנה והספק בכל שורה, כך שאפשר לסכם כמויות לפי פריט.',
  },
  {
    id: 'group-registration',
    title: 'רישום קבוצתי של משתתפים',
    who: 'מארגני סדנאות, כנסים וימי עיון שמקבלים הרשמה של כמה עובדים מאותו ארגון.',
    item: `שם מלא ודוא"ל (מנקודת ההתחלה ${L('editor.field_options.repeater.starter.participants')}), ובחירה מרשימה למושב או לארוחה.`,
    setup: `קובעים מקסימום לפי גודל קבוצה סביר, וב${L('editor.field_options.repeater.entry_label')} כותבים ״משתתף״. פרטי הארגון ואיש הקשר נשארים מחוץ לרשימה.`,
    result: 'בגיליון: רשימת נוכחות שנבנית מעצמה, שורה לכל משתתף, עם שם הארגון ואיש הקשר בכל שורה.',
  },
  {
    id: 'family-members',
    title: 'כמה בני משפחה בטופס אחד',
    who: 'חוגים, קייטנות ומועדונים שרושמים כמה ילדים או בני משפחה באותה פנייה.',
    item: 'שם, תאריך לידה, חוג או קבוצה (בחירה מרשימה) והערות.',
    setup: 'פרטי ההורה, תנאי ההרשמה והחתימה נמצאים מחוץ לרשימה, פעם אחת לכל הטופס. אם כל אחד צריך לחתום בנפרד, שולחים לכל אחד טופס משלו.',
    result: 'בגיליון: שורה לכל ילד או בן משפחה, עם פרטי ההורה בכל שורה.',
  },
  {
    id: 'budget-lines',
    title: 'חשבונית אחת שמתחלקת לכמה סעיפים',
    who: 'עמותות, רשויות וצוותי כספים שמשייכים הוצאה אחת לכמה סעיפי תקציב.',
    item: `סעיף תקציבי (בחירה מרשימה) וסכום, מנקודת ההתחלה ${L('editor.field_options.repeater.starter.category_amount')}.`,
    setup: `את החשבונית מעלים פעם אחת, בשדה קובץ מחוץ לרשימה. ${L('editor.field_options.repeater.total_must_equal')} מול סכום החשבונית חוסם שליחה של חלוקה שגויה, למשל ₪100 + ₪100 + ₪50 מול חשבונית של ₪300.`,
    result: 'בגיליון: שורה לכל סעיף, עם הספק, מספר החשבונית והקישור לקובץ בכל שורה.',
  },
])

/**
 * Templates whose job is a list but which ship fixed fields today. No template
 * in the gallery includes an item list (checked against the live catalogue on
 * the verification date), so the page says so rather than implying otherwise.
 */
export const TEMPLATE_CANDIDATES = Object.freeze([
  {
    to: '/templates/purchase-order-form-template',
    label: 'טופס הזמנת רכש',
    change: 'כוללת שורת פריט אחת. רשימה של פריט, כמות ומחיר מאפשרת הזמנה של כמה פריטים.',
  },
  {
    to: '/templates/expense-reimbursement-form-template',
    label: 'טופס החזר הוצאות',
    change: 'מיועדת להוצאה אחת. רשימה של הוצאות מרכזת כמה הוצאות בבקשה אחת; את הקבלות מעלים בשדה הקבצים שמחוץ לרשימה.',
  },
  {
    to: '/templates/graduation-rsvp-guest-registration-template',
    label: 'אישור הגעה ורישום אורחים לטקס סיום',
    change: 'כוללת שדות קבועים לחמישה אורחים. רשימה של אורחים מקבלת כל מספר עד המקסימום שתקבעו.',
  },
  {
    to: '/templates/event-equipment-rental-form-template',
    label: 'טופס השכרת ציוד לאירועים',
    change: 'כוללת פריט אחד ושדה טקסט לפריטים נוספים. ברשימה כל פריט מקבל קטגוריה, כמות ומצב משלו.',
  },
])

export const TEMPLATES_INTRO = `נכון ל-${REPEATABLE_ITEMS_VERIFIED_LABEL}, אף תבנית בגלריה של Formy עוד לא כוללת רשימת פריטים מובנית. בתבניות האלה היא השינוי הטבעי: מעתיקים את התבנית, מוחקים את השדות הקבועים ומוסיפים רשימה, ב-Basic ומעלה.`

export const NOT_SUPPORTED = Object.freeze([
  'אין העלאת קובץ או חתימה בתוך פריט. אלה מופיעים פעם אחת בטופס, מחוץ לרשימה, כדי שיהיה ברור על מה חלה כל חתימה. גבייה בתוך הטופס אינה זמינה כעת.',
  'אין רשימה בתוך רשימה.',
  'חישוב בתוך פריט קורא רק את אותו פריט ואת שדות הטופס. שדה מחושב ברמת הטופס לא בוחר פריט מסוים; לסכום של כל הפריטים משתמשים בסיכום של הרשימה.',
  'תנאי הצגה בתוך פריט לא קורא פריט אחר או רשימה אחרת, ואין תנאים לאפשרויות בודדות ברשימה נפתחת שבתוך פריט.',
  'אי אפשר לשנות את מבנה השורות של חיבור Google Sheets קיים, ושורות שכבר נכתבו לא מתעדכנות כשעורכים את התגובה. שינויים שעושים בגיליון לא חוזרים ל-Formy.',
  'חיבור חדש לא כותב לאחור תגובות שהתקבלו לפניו. לנתונים קודמים משתמשים בייצוא.',
  'עוזר ה-AI בעורך יכול להוסיף רשימה חדשה, אבל לא משנה את השדות של רשימה קיימת. את זה עושים בעורך.',
  'הסתרה מהמשיבים קובעת מה מוצג, לא מה סודי: נוסחה של שדה מוסתר והנתונים שהיא משתמשת בהם גלויים למי שבודק את הדף בדפדפן.',
  'במסלולי Free ו-Lite אי אפשר להוסיף רשימת פריטים.',
])

/**
 * How other form builders handle a list inside one response, from each
 * vendor's own documentation as read on the verification date.
 */
export const COMPARISON_READ_AT = REPEATABLE_ITEMS_VERIFIED_AT
export const COMPARISON_ROWS = Object.freeze([
  {
    tool: 'Google Forms',
    addRows: 'לא. ברשימת סוגי השאלות אין שאלה שהמשיב מוסיף לה פריטים. בשאלות רשת את השורות והעמודות קובע יוצר הטופס.',
    sheetRows: 'לא רלוונטי: כל תגובה נכתבת כשורה אחת.',
    sources: [
      { label: 'עזרה של Google: סוגי השאלות בטופס', url: 'https://support.google.com/docs/answer/7322334?hl=iw' },
    ],
  },
  {
    tool: 'Jotform',
    addRows: 'כן, בווידג׳ט Configurable List. אפשר גם בלי תקרת שורות.',
    sheetRows: 'לפי תשובת התמיכה של Jotform מאוגוסט 2024, בחיבור ל-Google Sheets כל הרשימה נכנסת לתא אחד בשורה אחת, ופיצול לשורות לא היה אפשרי.',
    sources: [
      { label: 'Jotform: הגדרת Configurable List', url: 'https://www.jotform.com/help/282-how-to-set-up-the-configurable-list-widget/' },
      { label: 'Jotform: תשובת התמיכה על Google Sheets', url: 'https://www.jotform.com/answers/17420481-google-sheet-integration-registering-multiple-individuals-and-transferring-data-in-multiple-lines' },
    ],
  },
  {
    tool: 'Cognito Forms',
    addRows: 'כן, ב-Repeating Section או בשדה Table.',
    sheetRows: 'כן, דרך Zapier או Make, בפעולה Create Multiple Spreadsheet Rows.',
    sources: [
      { label: 'Cognito Forms: סנכרון ל-Google Sheets', url: 'https://www.cognitoforms.com/support/814/how-to-guides/send-form-data-to-google-sheets-automatically' },
    ],
  },
  {
    tool: 'WPForms',
    addRows: 'כן, בשדה Repeater.',
    sheetRows: 'לא. לפי התיעוד, כל נתוני ה-Repeater נכנסים לעמודה אחת.',
    sources: [
      { label: 'WPForms: Repeater עם Google Sheets', url: 'https://wpforms.com/docs/using-the-repeater-field-with-google-sheets-addon/' },
    ],
  },
  {
    tool: 'WS Form',
    addRows: 'כן, ב-Repeatable Sections.',
    sheetRows: 'כן, בהגדרה Repeater to Rows: שורה לכל שורת רשימה, ושאר השדות משוכפלים בכל שורה.',
    sources: [
      { label: 'WS Form: אינטגרציית Google Sheets', url: 'https://wsform.com/knowledgebase/google-sheets/' },
    ],
  },
  {
    tool: 'Formy',
    addRows: `כן, ב${BLOCK} (Basic ומעלה), עד ${itemsCeiling} פריטים.`,
    sheetRows: `כן, בחיבור המובנה: ${L('integrations.google_sheets.row_mode_items')}.`,
    sources: [],
  },
])

export const COMPARISON_NOTE = 'המידע על כלים אחרים מבוסס על התיעוד שלהם כפי שנקרא ב-16 באוקטובר 2026, לא על בדיקה שלנו בכל מסלול. מוצרים משתנים, אז בדקו את המצב העדכני לפני שמחליטים. יכולת הפיצול לשורות אינה ייחודית ל-Formy: גם WS Form ו-Cognito Forms מציעים אותה.'

export const FAQ_ITEMS = Object.freeze([
  {
    question: 'מה זה רשימת פריטים בטופס?',
    answer: `רשימת פריטים היא שדה שבו המשיב מוסיף כמה פריטים באותו מילוי, כל אחד עם אותם שדות, למשל שם ודוא"ל לכל משתתף. ב-Formy (Basic ומעלה) הבלוק נקרא ${BLOCK}, המשיב לוחץ ${L('forms.repeaterInput.add')} לכל פריט, וכל הפריטים נשמרים בתגובה אחת.`,
  },
  {
    question: 'באיזה מסלול יש רשימת פריטים ב-Formy?',
    answer: `במסלולי ${includedPhrase}, נכון ל-${REPEATABLE_ITEMS_VERIFIED_LABEL}. Basic עולה ${priceText('basic')}. ב-Free וב-Lite הבלוק מופיע בעורך עם התג ${L('plan_limits.plan_labels.basic')}, ובחירה בו מציעה לשדרג. רשימה שכבר שמורה בטופס נשארת בו גם אחרי מעבר למסלול נמוך יותר.`,
  },
  {
    question: 'כמה פריטים ושדות אפשר להוסיף?',
    answer: `ב-Basic ומעלה: עד ${fieldsPerItem} שדות בכל פריט ועד ${itemsCeiling} פריטים במילוי אחד. ברירת המחדל היא ${defaultMaxItems} פריטים, ואתם קובעים מינימום ומקסימום. בתגובה אחת יכולים להיות עד ${number(cellsPerResponse)} תאים חוזרים בכל הרשימות יחד, כמו ${itemsCeiling} פריטים של ${fieldsPerItem} שדות.`,
  },
  {
    question: 'האם כל פריט יכול להיכנס לשורה נפרדת ב-Google Sheets?',
    answer: `כן, בטופס עם רשימת פריטים (Basic ומעלה). ביצירת חיבור חדש ל-Google Sheets בוחרים ${L('integrations.google_sheets.row_mode_items')}, ותגובה עם שלושה פריטים מתווספת כשלוש שורות, כל אחת עם שאר פרטי התגובה. את המבנה בוחרים ביצירת החיבור, ואי אפשר לשנות אותו אחר כך.`,
  },
  {
    question: 'אפשר לשנות אחר כך את מבנה השורות בגיליון?',
    answer: `לא בחיבור קיים. ${L('editor.export.rows_summary')} נקבע ביצירת החיבור, כדי שלא יהיו באותו גיליון שורות בשני מבנים. כדי לעבור יוצרים חיבור נוסף, שכותב ללשונית חדשה. בייצוא ל-Excel או ל-CSV בוחרים שורה לכל פריט מחדש בכל הורדה.`,
  },
  {
    question: 'אפשר לסכם את הפריטים או לבדוק שהם מתאימים לסכום?',
    answer: `${L('editor.field_options.repeater.totals_enabled')} מציג סכום מתעדכן של שדה מספר בפריטים. ${L('editor.field_options.repeater.total_must_equal')} חוסם את השליחה עד שהסכום שווה לשדה מספר אחר בטופס. בתוך כל פריט אפשר להוסיף ערך מחושב, כמו כמות כפול מחיר. רשימת פריטים זמינה מ-Basic.`,
  },
  {
    question: 'אפשר להעלות קובץ או לחתום בתוך כל פריט?',
    answer: 'לא. העלאת קובץ וחתימה לא נתמכות בתוך פריט. מוסיפים אותן פעם אחת בטופס, מחוץ לרשימה (העלאת קובץ מ-Lite), והן חלות על התגובה כולה. אם כל אחד צריך לחתום בנפרד, שולחים לכל אחד טופס משלו. גבייה בתוך הטופס אינה זמינה כעת.',
  },
  {
    question: 'איך הפריטים מופיעים ב-PDF ובמייל?',
    answer: `ב-PDF של תגובה הרשימה מודפסת כטבלה, עמודה לכל שדה ושורה לכל פריט, עם שורת ${L('editor.preview.pdf.repeater_total')} כשהסיכום מופעל. בהתראה במייל וב-Slack (Basic ומעלה) כל פריט מופיע בשורה משלו, עם שמות השדות.`,
  },
  {
    question: 'מה ההבדל בין רשימת פריטים לשאלת רשת ב-Google Forms?',
    answer: 'בשאלת רשת יוצר הטופס קובע מראש את השורות, והמשיב רק בוחר תשובה בכל שורה. ברשימת פריטים (Basic ומעלה) המשיב מוסיף פריטים בעצמו ומקליד בהם ערכים, עד המקסימום שקבעתם. בדף העזרה של Google על סוגי השאלות אין שאלה שהמשיב מוסיף לה פריטים.',
  },
  {
    question: 'אפשר לרשום כמה משתתפים בטופס הרשמה אחד?',
    answer: `כן, ב-Basic ומעלה. רשימה מנקודת ההתחלה ${L('editor.field_options.repeater.starter.participants')} כוללת שם מלא ודוא"ל לכל משתתף, ואפשר להוסיף שדות. פרטי הארגון ואיש הקשר נשארים מחוץ לרשימה, ובגיליון כל משתתף מקבל שורה עם פרטי הארגון.`,
  },
  {
    question: 'עוזר ה-AI יכול לבנות טופס עם רשימת פריטים?',
    answer: 'כן, ב-Basic ומעלה: ביצירת טופס עם AI או בצ׳אט בעורך מבקשים רשימה ומתארים מה יש בכל פריט. את השדות של רשימה שכבר קיימת בטופס משנים בעורך; הצ׳אט לא משנה אותם.',
  },
  {
    question: 'מה קורה לתגובות שהתקבלו לפני שהוספתי רשימה?',
    answer: 'הן לא משתנות. חיבור חדש של שורה לכל פריט לא שולח מחדש תגובות שכבר התקבלו, ושדה שהעברתם לתוך רשימה נשאר בתגובות הישנות במקומו המקורי. לנתונים קודמים משתמשים בייצוא.',
  },
])

export const RELATED_LINKS = Object.freeze([
  { to: '/features/google-sheets-integration', label: 'חיבור טפסים ל-Google Sheets' },
  { to: '/integrations/how-to-integrate-google-sheets-with-your-form', label: 'מדריך החיבור ל-Google Sheets צעד אחר צעד' },
  { to: '/features/pdf-export', label: 'PDF לכל תגובה' },
  { to: '/features/conditional-logic', label: 'לוגיקה מותנית בטופס' },
  { to: '/features/calculated-fields', label: 'שדה מחושב: סכום, מע״מ וציון' },
  { to: '/features/file-upload', label: 'העלאת קבצים בטופס' },
  { to: '/features/webhooks', label: 'Webhook לטופס' },
  { to: '/solutions/registration-form-builder', label: 'טופס הרשמה דיגיטלי' },
  { to: '/solutions/event-registration', label: 'הרשמה לאירועים' },
  { to: '/pricing', label: 'מחירים ומה כלול בכל מסלול' },
  { to: '/features', label: 'כל היכולות של Formy' },
])
