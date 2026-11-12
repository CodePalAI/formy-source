export const DATE_PARTS = Object.freeze(['month', 'year', 'day'])
export const DATE_PART_FUNCTIONS = Object.freeze(['MONTH', 'YEAR', 'DAY'])

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,6})?)?(Z|[+-](\d{2}):?(\d{2}))?)?$/

/**
 * Read the calendar the respondent entered, never the browser/server timezone.
 * An invoice dated March 1 at +03:00 is March, even if its UTC instant is February.
 */
export function dateAnswerParts(value) {
  const raw = Array.isArray(value)
    ? value[0]
    : (value && typeof value === 'object' ? value.start_date : value)

  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) return null
    const date = new Date(Math.floor(raw) * 1000)
    const year = date.getUTCFullYear()
    if (!Number.isFinite(year) || year < 1 || year > 9999) return null
    return { year, month: date.getUTCMonth() + 1, day: date.getUTCDate() }
  }
  if (typeof raw !== 'string') return null

  const match = ISO_DATE.exec(raw.trim())
  if (!match) return null
  const [, yearText, monthText, dayText, hour, minute, second, , offsetHour, offsetMinute] = match
  const year = Number(yearText)
  const month = Number(monthText)
  const day = Number(dayText)
  if (year < 1 || month < 1 || month > 12 || day < 1) return null
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
  if (day > days[month - 1]) return null
  if (Number(hour) > 23 || Number(minute) > 59 || Number(second) > 59) return null
  if (Number(offsetHour) > 23 || Number(offsetMinute) > 59) return null
  return { year, month, day }
}

export function datePart(value, part) {
  if (!DATE_PARTS.includes(part)) return null
  return dateAnswerParts(value)?.[part] ?? null
}

export function buildDatePartFormula(fieldId, part = 'month') {
  if (!fieldId || !DATE_PARTS.includes(part)) return ''
  return `${part.toUpperCase()}({${fieldId}})`
}

export function parseDatePartFormula(formula) {
  const match = /^\s*(MONTH|YEAR|DAY)\s*\(\s*\{([a-zA-Z0-9_-]+)\}\s*\)\s*$/i.exec(String(formula || ''))
  return match ? { dateField: match[2], datePart: match[1].toLowerCase() } : null
}

/**
 * Date functions consume the original calendar answer before ordinary arithmetic
 * converts dates to epoch seconds. Other function calls retain numeric semantics.
 */
export function substituteDatePartReferences(formula, values, scalesById) {
  const calls = /\b(MONTH|YEAR|DAY)\s*\(\s*((?:\(\s*)*)\{([a-zA-Z0-9_-]+)\}/gi
  let expression = ''
  let copiedThrough = 0
  for (const match of formula.matchAll(calls)) {
    let end = match.index + match[0].length
    const closeCount = 1 + (match[2].match(/\(/g)?.length || 0)
    let closed = true
    for (let count = 0; count < closeCount; count++) {
      while (/\s/.test(formula[end] || '') && end < formula.length) end++
      if (formula[end] !== ')') {
        closed = false
        break
      }
      end++
    }
    if (!closed) continue
    const result = scalesById[match[3]] === 'instant'
      ? datePart(values[match[3]], match[1].toLowerCase())
      : null
    if (result === null) return null
    expression += `${formula.slice(copiedThrough, match.index)}(${result})`
    copiedThrough = end
  }
  return expression + formula.slice(copiedThrough)
}
