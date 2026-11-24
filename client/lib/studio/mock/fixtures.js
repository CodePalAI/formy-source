import { pageSvg } from './pages.js'

/**
 * A real library's shape: 33 folders, a few large and a long tail of small
 * ones, so the map is designed against the library it will meet.
 */
export const FOLDERS = [
  'זקנה ושאירים',
  'נכות כללית',
  'נפגעי עבודה',
  'אבטלה',
  'אמהות',
  'הבטחת הכנסה',
  'סיעוד',
  'ילדים',
  'מעסיקים',
  'גבייה ודמי ביטוח',
  'ניידות',
  'ילד נכה',
  'מזונות',
  'משאבי אנוש (טפסים שבשימוש פנימי)',
  'עצמאים',
  'שיקום מקצועי',
  'דמי לידה',
  'מילואים',
  'ביטוח בריאות',
  'תושבי חוץ',
  'נפגעי פעולות איבה',
  'מענק לימודים',
  'פשיטת רגל ופירוק',
  'מתנדבים',
  'השלמת הכנסה',
  'נפגעי פוליו',
  'נפגעי גזזת',
  'גרסאות נגישות (טקסט נגיש)',
  'חסידי אומות העולם',
  'דמי פגיעה',
  'שאירים',
  'כללי',
  'טפסים בערבית',
]

const FOLDER_WEIGHTS = FOLDERS.slice(0, -1).map((_, index) => 1 / (index + 1.6))
const FOLDER_WEIGHT_TOTAL = FOLDER_WEIGHTS.reduce((sum, weight) => sum + weight, 0)

/** One folder for a Hebrew form, the large ones more often (one draw, like pick). */
function pickFolder(random) {
  let point = random() * FOLDER_WEIGHT_TOTAL
  for (let index = 0; index < FOLDER_WEIGHTS.length; index += 1) {
    point -= FOLDER_WEIGHTS[index]
    if (point <= 0) return FOLDERS[index]
  }
  return FOLDERS[FOLDER_WEIGHTS.length - 1]
}

export const OLD_NAME_VARIANTS = {
  'המוסד': 'הביטוח הלאומי',
  'למוסד': 'לביטוח הלאומי',
  'מהמוסד': 'מהביטוח הלאומי',
  'במוסד': 'בביטוח הלאומי',
  'מוסד': 'הביטוח הלאומי',
  'שהמוסד': 'שהביטוח הלאומי',
  'המוסד לביטוח הלאומי': 'הביטוח הלאומי',
  'למוסד ביטוח לאומי': 'לביטוח הלאומי',
}

const HEBREW_TITLES = [
  'תביעה לדמי לידה',
  'בקשה לקצבת זקנה',
  'הודעה על פגיעה בעבודה',
  'תביעה לדמי אבטלה',
  'בקשה להחזר דמי ביטוח',
  'הצהרת תושבות',
  'תביעה לגמלת סיעוד',
  'בקשה לקצבת נכות כללית',
  'טופס ויתור על סודיות רפואית',
  'הוראה לחיוב חשבון בנק',
  'בקשה לדמי מילואים',
  'דין וחשבון רפואי',
  'תביעה לקצבת ילדים',
  'בקשה למענק אשפוז',
  'תביעה לדמי פגיעה',
  'בקשה להכרה כנפגע עבודה',
  'דוח מעסיק על עובד',
  'בקשה לשינוי פרטי חשבון בנק',
  'תביעה לקצבת שאירים',
  'בקשה למענק לימודים',
  'תביעה להבטחת הכנסה',
  'בקשה לפטור מתשלום דמי ביטוח',
  'תביעה לקצבת שירותים מיוחדים',
  'בקשה לקביעת דרגת נכות',
  'אישור תקופות ביטוח ועבודה',
  'הצהרה על הכנסות',
  'בקשה לתשלום הפרשי קצבה',
  'תביעה לקצבת ניידות',
  'בקשה לקבלת מידע רפואי',
  'טופס פרטי תובע',
  'בקשה להיוון קצבה',
  'הצהרת סטודנט',
  'בקשה לתיאום דמי ביטוח',
  'דוח עובד עצמאי',
  'בקשה למקדמה על חשבון גמלה',
  'תביעה לתשלום דמי מחלה',
  'אישור מעסיק על שכר',
  'תביעה לגמלת שמירת היריון',
  'בקשה לסיוע בשכר דירה',
  'תביעה לקצבת תלויים',
  'בקשה להחזר הוצאות נסיעה',
  'טופס הצהרה על מגורים',
  'בקשה לפתיחת תיק מעסיק',
  'דיווח על עובד במשק בית',
  'בקשה לביטול חוב',
  'בקשה לפריסת חוב דמי ביטוח',
  'תביעה למענק פטירה',
  'בקשה להכרה בילד נכה',
  'דוח רפואי לנפגע עבודה',
  'בקשה להארכת תקופת זכאות',
  'תביעה לדמי תאונה',
  'בקשה לקבלת אישור זכאות',
  'הצהרה על ידועים בציבור',
  'בקשה לשיקום מקצועי',
  'תביעה לקצבת נכות מעבודה',
  'טופס עדכון פרטים אישיים',
  'בקשה לבדיקת חוב',
  'תביעה לתשלום מענק חד פעמי',
  'בקשה לרישום כתובת למשלוח דואר',
  'טופס הצהרת אפוטרופוס',
  'בקשה להחזר תשלום ביתר',
  'תביעה לדמי קבורה',
]

const ARABIC_TITLES = [
  'طلب مخصصات شيخوخة',
  'مطالبة ببدل ولادة',
  'طلب مخصصات إعاقة عامة',
  'بلاغ عن إصابة عمل',
  'طلب إعادة رسوم التأمين',
  'تصريح إقامة',
  'مطالبة بمخصصات تمريض',
  'تفويض بالسرية الطبية',
  'أمر خصم من حساب البنك',
  'طلب بدل خدمة احتياط',
]

const PRODUCERS = [
  'Microsoft® Word 2013',
  'Microsoft® Word 2016',
  'Acrobat Distiller 10.0',
  'Bullzip PDF Printer',
  'LibreOffice 7.5',
]

export function mulberry32(seed) {
  let value = seed >>> 0
  return function next() {
    value += 0x6d2b79f5
    let mixed = value
    mixed = Math.imul(mixed ^ (mixed >>> 15), mixed | 1)
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61)
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296
  }
}

export function hashString(text) {
  let hash = 2166136261
  const value = String(text ?? '')
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return hash >>> 0
}

export function pick(list, random) {
  return list[Math.floor(random() * list.length)]
}

function pad(number, size = 2) {
  return String(number).padStart(size, '0')
}

function isoFromOffset(days, hour = 10) {
  // Relative to now, so a demo library never shows a change "in 3 hours".
  const date = new Date(Date.now() - days * 86400000)
  date.setUTCHours(Math.min(hour, date.getUTCHours()), 0, 0, 0)
  return date.toISOString()
}

function codeForIndex(index, random) {
  const fixed = ['972', '8003', '100', '20']
  if (index < fixed.length) return fixed[index]
  const length = 2 + Math.floor(random() * 4)
  const min = 10 ** (length - 1)
  const max = (10 ** length) - 1
  return String(min + Math.floor(random() * (max - min)))
}

function titleFor(index, language, random) {
  if (index === 0) return 'בקשה לפטור מתשלום דמי ביטוח'
  if (index === 1) return 'דין וחשבון רפואי לנפגע עבודה'
  if (index === 2) return 'תביעה לדמי אבטלה'
  if (index === 3) return 'תביעה לדמי לידה'
  if (language === 'ar') return pick(ARABIC_TITLES, random)
  const base = pick(HEBREW_TITLES, random)
  const suffixes = ['', '', '', 'מקוצר', 'מורחב', 'לעובד עצמאי', 'לשכיר', 'למעסיק']
  const suffix = pick(suffixes, random)
  return suffix ? `${base} — ${suffix}` : base
}

function formatFor(random) {
  const value = random()
  if (value < 0.7) return 'pdf'
  if (value < 0.9) return 'docx'
  return 'doc'
}

function languageFor(index) {
  if (index % 10 === 0) return 'ar'
  if (index % 97 === 0) return 'mixed'
  return 'he'
}

function oldNameHealth(language, random) {
  if (language === 'ar' || random() > 0.9) return { total: 0, variants: {} }
  const variants = {}
  let total = 0
  Object.keys(OLD_NAME_VARIANTS).forEach((variant, index) => {
    const threshold = index < 2 ? 0.65 : 0.18
    if (random() < threshold) {
      const count = 1 + Math.floor(random() * (index < 2 ? 6 : 2))
      variants[variant] = count
      total += count
    }
  })
  if (total === 0) {
    variants['המוסד'] = 1
    total = 1
  }
  return { total, variants }
}

function healthFor({ format, tagged, versionYear, language, random }) {
  const oldName = oldNameHealth(language, random)
  const fax = random() < 0.25
  const whatsapp = random() < 0.06
  return {
    old_name: oldName,
    old_logo: random() < 0.79,
    fax,
    whatsapp,
    untagged: format === 'pdf' && tagged === false,
    outdated_year: versionYear < 2024,
    cross_line_hits: oldName.total > 0 && random() < 0.09 ? 1 + Math.floor(random() * 2) : 0,
    has_gender_note: random() < 0.38,
  }
}

function formFilename(code, format) {
  return `t${code}.${format}`
}

function makeDocument(index, workspaceId) {
  const random = mulberry32(hashString(`${workspaceId}:doc:${index}`))
  const language = languageFor(index)
  const format = formatFor(random)
  const code = codeForIndex(index, random)
  const title = titleFor(index, language, random)
  const year = 2009 + Math.floor(random() * 18)
  const month = 1 + Math.floor(random() * 12)
  const versionLabel = `${pad(month)}.${year}`
  const tagged = format === 'pdf' ? random() < 0.7 : null
  const pageCount = 1 + Math.floor(random() * 10)
  const createdDays = 1 + Math.floor(random() * 620)
  const updatedDays = Math.max(0, createdDays - Math.floor(random() * 90))
  const id = `doc-${workspaceId}-${pad(index + 1, 4)}`
  const versionId = `ver-${id}-1`
  const doc = {
    id,
    title,
    original_filename: formFilename(code, format),
    folder: language === 'ar' ? 'טפסים בערבית' : pickFolder(random),
    format,
    language,
    form_code: code,
    version_label: versionLabel,
    page_count: pageCount,
    page_size: random() < 0.86 ? 'A4' : 'Letter',
    producer: pick(PRODUCERS, random),
    tagged,
    status: 'ready',
    error: null,
    health: null,
    thumbnail_url: null,
    current_version: { id: versionId, number: 1, created_at: isoFromOffset(createdDays) },
    paired_document_id: null,
    updated_at: isoFromOffset(updatedDays, 12),
    created_at: isoFromOffset(createdDays),
  }
  doc.health = healthFor({ format, tagged, versionYear: year, language, random })
  return doc
}

function pairDocuments(documents) {
  const seen = new Map()
  documents.forEach((doc) => {
    const existing = seen.get(doc.form_code)
    if (existing && existing.format !== doc.format && !existing.paired_document_id && !doc.paired_document_id) {
      existing.paired_document_id = doc.id
      doc.paired_document_id = existing.id
    } else if (!existing) {
      seen.set(doc.form_code, doc)
    }
  })
}

export function createFixtureDocuments(workspaceId) {
  const docs = Array.from({ length: 580 }, (_, index) => makeDocument(index, workspaceId))
  pairDocuments(docs)
  return docs
}

export function thumbnailFor(doc) {
  if (!doc.thumbnail_url) {
    doc.thumbnail_url = pageSvg({
      title: doc.title,
      code: doc.form_code,
      version: doc.version_label,
      oldName: Boolean(doc.health?.old_name?.total),
      oldLogo: doc.health?.old_logo === true,
      whatsapp: doc.health?.whatsapp === true,
      seed: doc.id,
      lang: doc.language,
    })
  }
  return doc.thumbnail_url
}

export function serializeDocument(doc, { thumbnail = true } = {}) {
  if (thumbnail) thumbnailFor(doc)
  return {
    ...doc,
    health: { ...doc.health, old_name: { ...doc.health?.old_name, variants: { ...doc.health?.old_name?.variants } } },
    current_version: { ...doc.current_version },
  }
}

export function libraryStats(documents) {
  const stats = {
    total: documents.length,
    old_name: 0,
    old_logo: 0,
    fax_no_whatsapp: 0,
    untagged: 0,
    outdated_year: 0,
    tagged: 0,
    inspecting: 0,
  }

  documents.forEach((doc) => {
    if ((doc.health?.old_name?.total ?? 0) > 0) stats.old_name += 1
    if (doc.health?.old_logo === true) stats.old_logo += 1
    if (doc.health?.fax === true && doc.health?.whatsapp !== true) stats.fax_no_whatsapp += 1
    if (doc.format === 'pdf' && doc.tagged === false) stats.untagged += 1
    if (doc.health?.outdated_year === true) stats.outdated_year += 1
    if (doc.format === 'pdf' && doc.tagged === true) stats.tagged += 1
    if (doc.status === 'inspecting') stats.inspecting += 1
  })

  return stats
}

export function foldersFor(documents) {
  return [...new Set(documents.map(doc => doc.folder).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'he'))
}

export function cleanHealth() {
  return {
    old_name: { total: 0, variants: {} },
    old_logo: false,
    fax: false,
    whatsapp: true,
    untagged: false,
    outdated_year: false,
    cross_line_hits: 0,
    has_gender_note: false,
  }
}

export function randomUploadHealth(seed, format) {
  const random = mulberry32(hashString(seed))
  const tagged = format === 'pdf' ? random() < 0.7 : null
  return {
    tagged,
    health: healthFor({ format, tagged, versionYear: 2023 + Math.floor(random() * 4), language: 'he', random }),
  }
}
