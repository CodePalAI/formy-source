/*
 * What happens to one card field when an answer comes back:
 *  - filled: the card had nothing; the answer is written;
 *  - same: the card already says this;
 *  - conflict: the card says something else; never overwritten without a person.
 *
 * The same rules as api/app/Service/Fireberry/Returns/DiffEngine.php, pinned by
 * test-vectors/diff.json, which both test suites read.
 */
export type DiffAction = 'filled' | 'same' | 'conflict'

export function decide(fbType: string, old: unknown, next: unknown): DiffAction {
  const before = normalize(fbType, old)
  if (before === '') return 'filled'
  return before === normalize(fbType, next) ? 'same' : 'conflict'
}

export function normalize(fbType: string, value: unknown): string {
  if (value === null || value === undefined || typeof value === 'object') return ''
  const text = String(value).replace(/\s+/gu, ' ').trim()
  if (text === '') return ''

  switch (fbType) {
    case 'telephone':
      return phoneDigits(text)
    case 'emailAddress':
      return text.toLowerCase()
    case 'number': {
      const plain = text.replace(/,/g, '')
      return /^-?\d+(\.\d+)?$/.test(plain) ? trimNumber(Number(plain)) : text
    }
    case 'date':
    case 'dateTime':
      return text.slice(0, 10)
    default:
      return text
  }
}

function phoneDigits(text: string): string {
  let digits = text.replace(/\D/g, '')
  if (digits.startsWith('972')) digits = `0${digits.slice(3)}`
  return digits
}

function trimNumber(value: number): string {
  return value.toFixed(4).replace(/0+$/, '').replace(/\.$/, '')
}
