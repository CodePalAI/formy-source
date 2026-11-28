// One-time codes are numbers, and numbers read left to right even in Hebrew.
// Authenticator apps and mail clients format them in groups ("482 913",
// "482-913"), and phones with an Arabic keyboard produce Arabic-Indic digits,
// so the field keeps only the digits, converted to ASCII, in typed order.
const DIGIT_RANGES = [
  [0x30, 0x39],
  [0x660, 0x669],
  [0x6f0, 0x6f9],
  [0xff10, 0xff19],
]

export const normalizeOtpCode = (raw, length = 6) => {
  let digits = ''
  for (const char of String(raw ?? '')) {
    const code = char.codePointAt(0)
    const range = DIGIT_RANGES.find(([from, to]) => code >= from && code <= to)
    if (range) digits += String(code - range[0])
    if (digits.length === length) break
  }
  return digits
}

// Whitespace and the invisible direction marks a right-to-left page adds when
// a code is copied out of it.
const OUTER_NOISE = /^[\s\u200b-\u200f\u202a-\u202e\u2060\u2066-\u2069\ufeff]+|[\s\u200b-\u200f\u202a-\u202e\u2060\u2066-\u2069\ufeff]+$/gu
const DIGIT = '[0-9\u0660-\u0669\u06f0-\u06f9\uff10-\uff19]'

// A code read from the clipboard without the user asking: the clipboard has to
// hold that code and nothing else, whole or split in two halves by one space or
// dash, so a copied date, amount, phone or order number is never sent.
export const clipboardOtpCode = (raw, length = 6) => {
  const text = String(raw ?? '').replace(OUTER_NOISE, '')
  const half = length % 2 === 0 ? length / 2 : 0
  const pattern = half
    ? new RegExp(`^${DIGIT}{${half}}[ \u00a0-]?${DIGIT}{${half}}$`, 'u')
    : new RegExp(`^${DIGIT}{${length}}$`, 'u')
  return pattern.test(text) ? normalizeOtpCode(text, length) : ''
}

export const isCompleteOtpCode = (value, length = 6) => new RegExp(`^\\d{${length}}$`).test(String(value ?? ''))
