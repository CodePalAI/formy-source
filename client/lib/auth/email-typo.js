/**
 * One-tap fix for a mistyped email domain ("התכוונתם ל-...?").
 *
 * A typo in the domain is the one sign-up mistake that is invisible at the
 * time and fatal afterwards: the verification mail never arrives and the
 * account is unreachable. The list is the providers Israeli small businesses
 * actually use. Every entry is a real, distinct mail domain, so a valid
 * address on any of them (walla.com and walla.co.il are both Walla) is never
 * "corrected" into another.
 */
export const COMMON_EMAIL_DOMAINS = [
  'gmail.com',
  'walla.co.il',
  'walla.com',
  'hotmail.com',
  'hotmail.co.il',
  'outlook.com',
  'outlook.co.il',
  'live.com',
  'yahoo.com',
  'icloud.com',
  'me.com',
  '012.net.il',
  'bezeqint.net',
  'netvision.net.il',
]

// Real domains close to the list above that must never be "corrected" into
// it: 013.net.il, for one, is a single edit from 012.net.il.
const OTHER_REAL_DOMAINS = [
  '013.net',
  '013.net.il',
  'zahav.net.il',
  'smile.net.il',
  'barak.net.il',
  'inter.net.il',
  'msn.com',
  'aol.com',
  'gmx.com',
  'mail.com',
  'ymail.com',
  'proton.me',
  'protonmail.com',
  'googlemail.com',
  // Sign in with Apple's "Hide My Email" relay: a real address, never a typo.
  'privaterelay.appleid.com',
]

// Well-known slips that are farther than the edit distance allows, or that
// are themselves real domains nobody means (gmail.co.il is not Gmail).
const KNOWN_SLIPS = {
  'gmail.co.il': 'gmail.com',
  'gmail.co': 'gmail.com',
  'gmail.il': 'gmail.com',
  'gmai.com': 'gmail.com',
  'gmail.comm': 'gmail.com',
  'g.mail.com': 'gmail.com',
  'googlemail.co.il': 'gmail.com',
  'wala.co.il': 'walla.co.il',
  'walla.co': 'walla.co.il',
  'walla.il': 'walla.co.il',
  'wallla.co.il': 'walla.co.il',
  'hotmail.co': 'hotmail.com',
  'hotmail.il': 'hotmail.co.il',
  'outlook.co': 'outlook.com',
  'icloud.co': 'icloud.com',
  'bezeqint.co.il': 'bezeqint.net',
  'bezeqint.net.il': 'bezeqint.net',
  'bezek.net': 'bezeqint.net',
  'netvision.co.il': 'netvision.net.il',
  'netvision.net': 'netvision.net.il',
  '012.net': '012.net.il',
  '012.co.il': '012.net.il',
}

/** Optimal string alignment distance: Levenshtein plus adjacent swaps. */
export function editDistance(a, b) {
  const rows = a.length + 1
  const cols = b.length + 1
  const d = Array.from({ length: rows }, (_, i) => {
    const row = new Array(cols).fill(0)
    row[0] = i
    return row
  })
  for (let j = 0; j < cols; j++) d[0][j] = j

  for (let i = 1; i < rows; i++) {
    for (let j = 1; j < cols; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost)
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1)
      }
    }
  }

  return d[a.length][b.length]
}

/**
 * @param {string} email what the visitor typed
 * @returns {string|null} the corrected address, or null when nothing to suggest
 */
export function suggestEmailCorrection(email) {
  if (typeof email !== 'string') return null
  const value = email.trim()
  const at = value.lastIndexOf('@')
  if (at < 1 || at === value.length - 1) return null

  const local = value.slice(0, at)
  const domain = value.slice(at + 1).toLowerCase()
  if (!/^[a-z0-9.-]+$/.test(domain)) return null
  if (COMMON_EMAIL_DOMAINS.includes(domain) || OTHER_REAL_DOMAINS.includes(domain)) return null

  const known = KNOWN_SLIPS[domain]
  if (known) return `${local}@${known}`

  // A dropped dot ("gmailcom", "wallacoil") is a frequent phone typo.
  const undotted = domain.replace(/\./g, '')
  const dotless = COMMON_EMAIL_DOMAINS.find(candidate => candidate.replace(/\./g, '') === undotted)
  if (dotless) return `${local}@${dotless}`

  // Very short domains are too ambiguous to guess at.
  if (domain.length < 6) return null

  let best = null
  let bestDistance = Infinity
  for (const candidate of COMMON_EMAIL_DOMAINS) {
    const distance = editDistance(domain, candidate)
    if (distance < bestDistance) {
      best = candidate
      bestDistance = distance
    }
  }

  // Short domains tolerate one slip, longer ones two. Anything farther is
  // probably a real business domain and is left alone.
  const allowed = domain.length <= 9 ? 1 : 2
  return best && bestDistance > 0 && bestDistance <= allowed ? `${local}@${best}` : null
}
