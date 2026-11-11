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

export const isCompleteOtpCode = (value, length = 6) => new RegExp(`^\\d{${length}}$`).test(String(value ?? ''))
