/**
 * The hire's digital sub-forms (spec §5): which fields show, which must be
 * answered, and the shape the answers are sent in.
 *
 * A field is `{ id, name, type, required?, help?, placeholder?, visible_when? }`
 * with one of the supported types below. A type the portal does not render is
 * dropped (signatures and file inputs; the step has its own) or shown as text.
 *
 * Answers are keyed by field id: strings for text, number, date (YYYY-MM-DD),
 * email and phone; the chosen option's name for a select (an array of names
 * when it takes several); a boolean for a declaration checkbox; an array of
 * `{ childId: value }` rows for a repeater. A hidden field is never required
 * and its answer is never sent.
 *
 * Errors are codes ('required', 'email', 'phone', 'number', 'date',
 * 'min_entries', 'max_entries', 'confirm', 'signature') keyed by field id, or
 * `fieldId.rowIndex.childId` inside a repeater; the UI words them.
 */

export const FIELD_TYPES = ['text', 'number', 'date', 'email', 'phone_number', 'select', 'checkbox', 'nf-text', 'repeater']
const DROPPED_TYPES = ['signature', 'files', 'file', 'nf-image', 'nf-video', 'nf-divider', 'nf-page-break', 'nf-code']
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/
const DAY = /^(\d{4})-(\d{2})-(\d{2})$/

function asText(value) {
  if (value === null || value === undefined) return ''
  return String(value)
}

function normalizeOptions(options) {
  if (!Array.isArray(options)) return []
  return options
    .map((option) => {
      if (option && typeof option === 'object') {
        const name = asText(option.name ?? option.label ?? option.id).trim()
        return name ? { id: asText(option.id ?? name), name } : null
      }
      const name = asText(option).trim()
      return name ? { id: name, name } : null
    })
    .filter(Boolean)
}

function normalizeField(field, { nested = false } = {}) {
  if (!field || typeof field !== 'object' || field.hidden) return null
  const id = asText(field.id).trim()
  if (!id) return null
  let type = asText(field.type).trim() || 'text'
  if (DROPPED_TYPES.includes(type)) return null
  if (nested && (type === 'repeater' || type.startsWith('nf-'))) return null
  if (!FIELD_TYPES.includes(type)) {
    if (type.startsWith('nf-')) return null
    type = 'text'
  }

  const base = {
    id,
    type,
    name: asText(field.name).trim(),
    required: Boolean(field.required) && type !== 'nf-text',
    help: asText(field.help).trim() || null,
    placeholder: asText(field.placeholder).trim() || null,
    visible_when: field.visible_when && typeof field.visible_when === 'object' && field.visible_when.field
      ? { field: asText(field.visible_when.field), equals: field.visible_when.equals }
      : null,
  }

  if (type === 'text') base.multi_lines = Boolean(field.multi_lines)
  if (type === 'select') {
    const options = normalizeOptions(field.select?.options ?? field.options)
    if (!options.length) return null
    base.options = options
    base.multiple = Boolean(field.multiple ?? field.select?.multiple)
  }
  if (type === 'nf-text') base.content = asText(field.content)
  if (type === 'repeater') {
    const config = field.repeater ?? {}
    const children = (config.fields ?? field.fields ?? [])
      .map(child => normalizeField(child, { nested: true }))
      .filter(Boolean)
    if (!children.length) return null
    const min = Number.parseInt(config.min_entries, 10)
    const max = Number.parseInt(config.max_entries, 10)
    base.fields = children
    base.min_entries = Number.isFinite(min) && min > 0 ? min : 0
    base.max_entries = Number.isFinite(max) && max > 0 ? Math.max(max, base.min_entries || 1) : null
    base.add_label = asText(config.add_label).trim() || null
    base.item_label = asText(config.item_label).trim() || null
  }
  return base
}

/** The fields the portal can render, in order, with defaults filled in. */
export function normalizeFields(fields) {
  if (!Array.isArray(fields)) return []
  const seen = new Set()
  return fields
    .map(field => normalizeField(field))
    .filter((field) => {
      if (!field || seen.has(field.id)) return false
      seen.add(field.id)
      return true
    })
}

function looseEquals(answer, expected) {
  if (Array.isArray(answer)) return answer.some(entry => looseEquals(entry, expected))
  if (Array.isArray(expected)) return expected.some(entry => looseEquals(answer, entry))
  if (typeof expected === 'boolean' || typeof answer === 'boolean') {
    const truthy = value => value === true || value === 'true' || value === 1 || value === '1'
    return truthy(answer) === truthy(expected)
  }
  if (answer === null || answer === undefined) return expected === null || expected === undefined || expected === ''
  return asText(answer).trim() === asText(expected).trim()
}

/**
 * Whether `field` shows, given the answers so far. A field that depends on a
 * hidden field is hidden too, so a chain of conditions collapses together.
 */
export function isFieldVisible(field, answers = {}, byId = null, trail = new Set()) {
  const rule = field?.visible_when
  if (!rule) return true
  if (trail.has(field.id)) return false
  const index = byId ?? null
  const controller = index ? index.get(rule.field) : null
  if (controller) {
    const next = new Set(trail)
    next.add(field.id)
    if (!isFieldVisible(controller, answers, index, next)) return false
  }
  return looseEquals(answers?.[rule.field], rule.equals)
}

function indexFields(fields) {
  return new Map((fields ?? []).map(field => [field.id, field]))
}

/** The fields that show right now. */
export function visibleFields(fields, answers = {}) {
  const byId = indexFields(fields)
  return (fields ?? []).filter(field => isFieldVisible(field, answers, byId))
}

export function isEmptyAnswer(value) {
  if (value === null || value === undefined) return true
  if (typeof value === 'string') return value.trim() === ''
  if (Array.isArray(value)) return value.length === 0
  return false
}

/** Digits of a phone as people type it; Israeli and international numbers alike. */
export function isPhone(value) {
  const text = asText(value).trim()
  if (!/^\+?[\d\s\-().]+$/.test(text)) return false
  const digits = text.replace(/\D/g, '')
  return digits.length >= 9 && digits.length <= 15
}

export function isDay(value) {
  const match = asText(value).match(DAY)
  if (!match) return false
  const [, y, m, d] = match.map(Number)
  const date = new Date(Date.UTC(y, m - 1, d))
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d
}

export function isNumber(value) {
  const text = asText(value).trim().replace(',', '.')
  return text !== '' && Number.isFinite(Number(text))
}

/** The first problem with one answer, as a code, or null. */
export function validateField(field, value) {
  if (!field || field.type === 'nf-text') return null
  if (field.type === 'checkbox') {
    return field.required && value !== true ? 'required' : null
  }
  if (field.type === 'repeater') {
    const rows = Array.isArray(value) ? value : []
    const min = Math.max(field.min_entries || 0, field.required ? 1 : 0)
    if (rows.length < min) return rows.length === 0 && field.required ? 'required' : 'min_entries'
    if (field.max_entries && rows.length > field.max_entries) return 'max_entries'
    return null
  }
  if (isEmptyAnswer(value)) return field.required ? 'required' : null
  if (field.type === 'email' && !EMAIL.test(asText(value).trim())) return 'email'
  if (field.type === 'phone_number' && !isPhone(value)) return 'phone'
  if (field.type === 'number' && !isNumber(value)) return 'number'
  if (field.type === 'date' && !isDay(value)) return 'date'
  return null
}

/**
 * Every problem in a set of answers: `{ fieldId: code }` and, inside a
 * repeater, `{ 'fieldId.row.childId': code }`. Hidden fields are skipped.
 */
export function validateAnswers(fields, answers = {}) {
  const errors = {}
  for (const field of visibleFields(fields, answers)) {
    const value = answers?.[field.id]
    const code = validateField(field, value)
    if (code) errors[field.id] = code
    if (field.type === 'repeater' && Array.isArray(value)) {
      value.forEach((row, rowIndex) => {
        for (const child of visibleFields(field.fields, row ?? {})) {
          const childCode = validateField(child, row?.[child.id])
          if (childCode) errors[`${field.id}.${rowIndex}.${child.id}`] = childCode
        }
      })
    }
  }
  return errors
}

function shapeValue(field, value) {
  switch (field.type) {
    case 'checkbox':
      return value === true || value === 'true' || value === 1 || value === '1'
    case 'select': {
      const names = field.options.map(option => option.name)
      const pick = (entry) => {
        const text = asText(entry).trim()
        if (names.includes(text)) return text
        const byId = field.options.find(option => option.id === text)
        return byId ? byId.name : null
      }
      if (field.multiple) {
        const list = (Array.isArray(value) ? value : (isEmptyAnswer(value) ? [] : [value])).map(pick).filter(Boolean)
        return Array.from(new Set(list))
      }
      return isEmptyAnswer(value) ? null : pick(Array.isArray(value) ? value[0] : value)
    }
    case 'number': {
      const text = asText(value).trim().replace(',', '.')
      return text === '' ? null : text
    }
    case 'repeater': {
      const rows = Array.isArray(value) ? value : []
      return rows.map(row => shapeRow(field.fields, row ?? {}))
    }
    default: {
      const text = asText(value)
      const trimmed = field.multi_lines ? text.replace(/\s+$/, '').replace(/^\s*\n/, '') : text.trim()
      return trimmed === '' ? null : trimmed
    }
  }
}

function shapeRow(fields, row) {
  const shaped = {}
  for (const field of visibleFields(fields, row)) {
    if (field.type === 'nf-text') continue
    shaped[field.id] = shapeValue(field, row[field.id])
  }
  return shaped
}

/**
 * The answers to send: visible input fields only, trimmed and typed; hidden
 * fields' answers are dropped even when the hire had filled them earlier.
 */
export function shapeAnswers(fields, answers = {}) {
  return shapeRow(fields ?? [], answers ?? {})
}

function initialValue(field, value) {
  if (field.type === 'checkbox') return value === true || value === 'true' || value === 1 || value === '1'
  if (field.type === 'repeater') {
    const rows = Array.isArray(value) ? value : []
    const filled = rows.map(row => initialRow(field.fields, row ?? {}))
    while (filled.length < (field.min_entries || 0)) filled.push(initialRow(field.fields, {}))
    return filled
  }
  if (field.type === 'select') {
    if (field.multiple) return Array.isArray(value) ? value.map(asText) : (isEmptyAnswer(value) ? [] : [asText(value)])
    return isEmptyAnswer(value) ? null : asText(Array.isArray(value) ? value[0] : value)
  }
  return isEmptyAnswer(value) ? '' : asText(value)
}

function initialRow(fields, source) {
  const row = {}
  for (const field of fields) {
    if (field.type === 'nf-text') continue
    row[field.id] = initialValue(field, source?.[field.id])
  }
  return row
}

/** A new, empty repeater row. */
export function emptyRow(repeater) {
  return initialRow(repeater?.fields ?? [], {})
}

/**
 * The form's starting answers from a saved draft or a submitted item's data.
 * Both may be the answers themselves or `{ answers }`.
 */
export function initialAnswers(fields, ...sources) {
  const source = sources.find(entry => entry && typeof entry === 'object') ?? {}
  const answers = source.answers && typeof source.answers === 'object' && !Array.isArray(source.answers)
    ? source.answers
    : source
  return initialRow(fields ?? [], answers)
}

/** The DOM id of a field's control, from a step prefix and an error key ("kids.0.name"). */
export function fieldDomId(prefix, key) {
  return `${prefix}-${key}`.replace(/[^A-Za-z0-9_-]/g, '_')
}

/** A server 422 key ("answers.phone", "answers.kids.0.name") as an error key. */
export function serverErrorKey(key) {
  return asText(key).replace(/^answers\./, '')
}

/** Every key in `errors`, in the order the fields appear on screen. */
export function orderedErrorKeys(fields, errors) {
  const keys = Object.keys(errors ?? {})
  const position = (key) => {
    const [id, row, child] = key.split('.')
    const index = (fields ?? []).findIndex(field => field.id === id)
    const childIndex = child ? (fields[index]?.fields ?? []).findIndex(field => field.id === child) : -1
    return [index < 0 ? Number.MAX_SAFE_INTEGER : index, Number(row ?? -1), childIndex]
  }
  return keys.sort((a, b) => {
    const pa = position(a)
    const pb = position(b)
    return pa[0] - pb[0] || pa[1] - pb[1] || pa[2] - pb[2]
  })
}

/**
 * What a step asks of the hire before sending: a declaration to tick and/or a
 * drawn signature. `signatureMode` is the station's ('none' | 'confirm' | 'draw').
 */
export function signOffNeeds(signatureMode, consentText) {
  return {
    confirm: signatureMode === 'confirm' || Boolean(asText(consentText).trim()),
    signature: signatureMode === 'draw',
  }
}

export function validateSignOff(needs, { confirmed = false, signature = null } = {}) {
  const errors = {}
  if (needs?.confirm && confirmed !== true) errors.confirmed = 'confirm'
  if (needs?.signature && !(typeof signature === 'string' && signature.startsWith('data:image/png'))) {
    errors.signature = 'signature'
  }
  return errors
}

/** The sign-off part of a submit body, only with what the step asked for. */
export function signOffBody(needs, { confirmed = false, signature = null } = {}) {
  const body = {}
  if (needs?.confirm) body.confirmed = confirmed === true
  if (needs?.signature && signature) body.signature = signature
  return body
}

const ALLOWED_TAGS = ['p', 'strong', 'em', 'ul', 'ol', 'li', 'br']
const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }

function escapeText(text) {
  // Keep entities the server already wrote (&nbsp;, &amp;) and escape the rest.
  return text.replace(/&(?!(?:[a-z]+|#\d+|#x[0-9a-f]+);)|[<>"']/gi, char => ESCAPES[char])
}

/**
 * A static text block's HTML, reduced to paragraphs, emphasis and lists with
 * no attributes. The server sanitises it already (spec §5); this is the
 * second fence, so no link, style or handler can reach the hire's page.
 */
export function sanitizeStaticHtml(html) {
  const source = asText(html)
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style|iframe|object|embed|template|noscript|svg|math|textarea|select|title)\b[\s\S]*?<\/\1\s*>/gi, '')
  const tag = /<\s*(\/)?\s*([a-z][a-z0-9]*)\b[^>]*?(\/)?\s*>/gi
  let out = ''
  let last = 0
  const open = []
  let match
  while ((match = tag.exec(source)) !== null) {
    out += escapeText(source.slice(last, match.index))
    last = tag.lastIndex
    const closing = Boolean(match[1])
    let name = match[2].toLowerCase()
    if (name === 'b') name = 'strong'
    if (name === 'i') name = 'em'
    if (name === 'div') name = 'p'
    if (!ALLOWED_TAGS.includes(name)) continue
    if (name === 'br') {
      out += '<br>'
      continue
    }
    if (closing) {
      const at = open.lastIndexOf(name)
      if (at === -1) continue
      while (open.length > at) out += `</${open.pop()}>`
    } else {
      open.push(name)
      out += `<${name}>`
    }
  }
  out += escapeText(source.slice(last))
  while (open.length) out += `</${open.pop()}>`
  return out
}
