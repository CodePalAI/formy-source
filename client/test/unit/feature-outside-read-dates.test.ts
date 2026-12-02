import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

// Lane H, batch H1c (the coordinator's rulings of 18 Nov 2026, 21:08 DQ2, and of 20 Nov 2026, 06:30): on a page H1c
// edits, a fact about another product stays only if a dated record states it, the page shows that date, the date is
// 10 October 2026 or later, and the date is in the page's data as an ISO date. Three .vue feature pages showed their
// read date as text only; each now holds it in a constant and renders it in a <time>. Checked against the page's own
// lastUpdatedIso, with no clock, so the date step at release fails here once a read passes 90 days.

const repoRoot = resolve(__dirname, '../../..')
const read = (path: string) => readFileSync(resolve(repoRoot, path), 'utf8')
const MONTHS = ['ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני', 'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר']
const hebrewDate = (iso: string) => {
  const [year, month, day] = iso.split('-').map(Number)
  return `${day} ב${MONTHS[month - 1]} ${year}`
}
const utcDay = (iso: string) => {
  const [year, month, day] = iso.split('-').map(Number)
  return Date.UTC(year, month - 1, day)
}
const daysBetween = (from: string, to: string) => (utcDay(to) - utcDay(from)) / 86_400_000

const PAGES = [
  {
    page: 'client/pages/features/sms-notifications.vue',
    constant: 'competitorsReadOn',
    readOn: '2026-10-16',
    record: 'docs/seo/briefs/features/sms-notifications.md',
    // The claims ledger's rows 39 (Google Forms) and 40 (Jotform), found by their words, not by line numbers.
    recordQuotes: ['| 39 | Google Forms: התראות על תגובות במייל, בלי SMS', '| 40 | Jotform: SMS לטלפון שלכם אחרי אימות, בתבניות קבועות'],
  },
  {
    page: 'client/pages/features/conditional-logic.vue',
    constant: 'googleBranchingReadOn',
    readOn: '2026-10-15',
    record: 'docs/seo/decision-log/2026-11-20-compare-h1c-out-of-lane-facts.md',
    // The decision log transcribes commit 9c74222c1's message word for word.
    recordQuotes: ['https://support.google.com/docs/answer/141062?hl=en (checked 2026-10-15)'],
  },
  {
    page: 'client/pages/features/ai-form-builder.vue',
    constant: 'vendorsReadOn',
    readOn: '2026-10-17',
    record: 'docs/seo/briefs/compare/_batch-2026-10-17-refresh.md',
    recordQuotes: [
      '| Frondy "מציעה עוזר AI וחיבור MCP" |',
      "| SimpleSign's AI detection of signature places |",
      '| No form-from-description on easy2sign, iForms, iSign, PowerDoc home and price pages |',
      '| Tofsy app: "בקרוב גם AI לבנייה" |',
    ],
  },
]

describe('outside facts on H1c feature pages show their read date, held as an ISO date', () => {
  it.each(PAGES)('$page', ({ page, constant, readOn, record, recordQuotes }) => {
    const source = read(page)
    expect(source).toContain(`const ${constant} = '${readOn}'`)
    // The page renders the date in a <time> bound to the constant, written out in Hebrew.
    const time = new RegExp(`<time :datetime="${constant}">([^<]+)</time>`).exec(source)
    expect(time, `${page}: no <time :datetime="${constant}">`).toBeTruthy()
    const label = time![1].trim()
    const shown = label.startsWith('{{') ? new RegExp(`const ${label.replace(/[{}\s]/g, '')} = '([^']+)'`).exec(source)?.[1] : label
    expect(shown).toBe(hebrewDate(readOn))
    // On or after 10 October 2026, and within 90 days of the page's update date.
    expect(daysBetween('2026-10-10', readOn)).toBeGreaterThanOrEqual(0)
    const updated = /const lastUpdatedIso = '(\d{4}-\d{2}-\d{2})'/.exec(source)?.[1]
    expect(updated, `${page}: no lastUpdatedIso`).toBeTruthy()
    expect(daysBetween(readOn, updated!)).toBeGreaterThanOrEqual(0)
    expect(daysBetween(readOn, updated!), `${page}: read ${readOn}, more than 90 days before ${updated}`).toBeLessThanOrEqual(90)
    // The record exists, and every cited row is there and dated the read day on its own line.
    expect(existsSync(resolve(repoRoot, record)), record).toBe(true)
    const lines = read(record).split('\n')
    for (const quote of recordQuotes) {
      const cited = lines.filter(text => text.includes(quote))
      expect(cited.length, `${record}: no line states ${quote}`).toBe(1)
      expect(cited[0], `${record}: "${quote}" is not dated ${readOn}`).toContain(readOn)
    }
  })
})
