/**
 * How a cell's value reads on screen. The stored value is what the form will
 * store (a number, an ISO date, `IL+972…` for a phone); the owner reads it the
 * way they typed it.
 */
const HEBREW = /[\u0590-\u05FF]/u

/**
 * @param {object} field
 * @param {any} value
 * @param {{ locale?: string, t?: Function }} options
 */
export function displayValue(field, value, { locale = 'he', t = key => key } = {}) {
  if (value === null || value === undefined || value === '') return ''
  if (Array.isArray(value)) return value.join(', ')

  switch (field?.type) {
    case 'number':
    case 'rating':
    case 'scale':
    case 'slider':
      return typeof value === 'number'
        ? new Intl.NumberFormat(locale === 'he' ? 'he-IL' : 'en-US', { maximumFractionDigits: 2 }).format(value)
        : String(value)
    case 'checkbox':
      return value === true || value === 'true' ? t('batch_fill.values.yes') : t('batch_fill.values.no')
    case 'date':
      return formatDate(String(value))
    case 'phone_number':
      return formatPhone(String(value))
    default:
      return String(value)
  }
}

function formatDate(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/.exec(value)
  if (!match) return value
  const [, year, month, day, hour, minute] = match
  const date = `${Number(day)}.${Number(month)}.${year}`
  return hour ? `${date} ${hour}:${minute}` : date
}

/** `IL+972501234567` reads as 050-1234567; any other country stays international. */
function formatPhone(value) {
  const international = value.replace(/^[A-Z]{2}(?=\+)/, '')
  const israeli = /^\+972(\d{8,9})$/.exec(international)
  if (!israeli) return international
  const local = `0${israeli[1]}`
  return local.length === 10 ? `${local.slice(0, 3)}-${local.slice(3)}` : `${local.slice(0, 2)}-${local.slice(2)}`
}

/**
 * Whether a value is a measurement or an address rather than words: it is
 * set left-to-right and isolated, so "1,450", "050-1234567" or an email never
 * reorders inside a Hebrew row. Decided from the value, not the column: a
 * Hebrew note in a number column stays a phrase.
 */
export function isMeasurement(field, value) {
  const text = Array.isArray(value) ? value.join(', ') : String(value ?? '')
  if (text === '' || HEBREW.test(text)) return false
  return ['number', 'rating', 'scale', 'slider', 'date', 'email', 'phone_number', 'url'].includes(field?.type)
    || /\d/.test(text)
}

/** Numeric fields align on the end and keep their digits in columns. */
export function isNumeric(field) {
  return ['number', 'rating', 'scale', 'slider'].includes(field?.type)
}
