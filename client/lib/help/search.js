/**
 * @fileoverview The search box on /help: matches what a reader types against
 * each entry's title, summary, category and search terms, in the browser.
 * Nothing is sent anywhere, and the hub's full list stays in the page's HTML
 * whatever is typed.
 *
 * Hebrew attaches one-letter prefixes to words (ה, ו, ב, כ, ל, מ, ש: "לאקסל",
 * "בטופס", "והסיסמה"), so a typed word also matches without them. Final
 * letters, niqqud, geresh and gershayim are folded, and Latin is lowercased.
 */

const NIQQUD = /[\u0591-\u05C7]/g
const FINAL_LETTERS = Object.freeze({ ך: 'כ', ם: 'מ', ן: 'נ', ף: 'פ', ץ: 'צ' })
const PREFIX_LETTERS = 'הובכלמש'

export function normalizeHelpText(value) {
  return String(value ?? '')
    .toLowerCase()
    .replace(NIQQUD, '')
    .replace(/[ךםןףץ]/g, (letter) => FINAL_LETTERS[letter])
    .replace(/["'`״׳]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

/** The ways a typed word can appear: as typed, and without up to two Hebrew prefix letters. */
export function helpWordForms(word) {
  const forms = [word]
  let rest = word
  for (let i = 0; i < 2; i += 1) {
    if (rest.length > 3 && PREFIX_LETTERS.includes(rest[0])) {
      rest = rest.slice(1)
      forms.push(rest)
    }
  }
  return forms
}

const FIELD_WEIGHTS = Object.freeze({ title: 4, terms: 3, category: 2, summary: 1 })

/**
 * The entries that match every typed word, best first. An entry is
 * `{ title, summary, category, terms }` plus anything else, returned as is.
 * A blank query returns no results: the page then shows its full list.
 */
export function searchHelpEntries(entries, query) {
  const words = normalizeHelpText(query).split(' ').filter((word) => word.length > 1)
  if (!words.length) return []
  const scored = []
  entries.forEach((entry, order) => {
    const fields = {
      title: normalizeHelpText(entry.title),
      terms: normalizeHelpText((entry.terms || []).join(' ')),
      category: normalizeHelpText(entry.category),
      summary: normalizeHelpText(entry.summary),
    }
    let score = 0
    for (const word of words) {
      const forms = helpWordForms(word)
      let best = 0
      for (const [field, text] of Object.entries(fields)) {
        if (forms.some((form) => text.includes(form))) best = Math.max(best, FIELD_WEIGHTS[field])
      }
      if (!best) return
      score += best
    }
    scored.push({ entry, score, order })
  })
  return scored
    .sort((a, b) => b.score - a.score || a.order - b.order)
    .map(({ entry }) => entry)
}
