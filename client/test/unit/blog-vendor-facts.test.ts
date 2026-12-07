import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { blogPosts } from '../../data/seo/blog-posts.js'
import {
  BLOG_VENDOR_FACTS,
  BLOG_VENDOR_NAMES,
  VENDOR_FACT_MAX_AGE_DAYS,
  VENDOR_NAME_REASONS,
} from '../support/blog-vendor-facts.js'

// The coordinator's ruling of 18 Nov 2026, 18:35 (lane H, H1b): on the day a
// comparison post ships, every fact it renders about another product was read
// no more than 90 days before the post's updatedAt, and the post shows that
// day. Checked against the post data alone, with no clock: the date step at
// release moves updatedAt, and a read that falls past 90 days then fails here
// instead of shipping. It also replaces the 17:47 check that every vendor row
// of the signature software table shows its read date.

type Segment = string | { text?: string }
type Unit = { path: string, text: string, scope: string[] }

// The comparison posts, and /blog/free-digital-signature, whose free plans table compares vendors (the
// coordinator's ruling of 18 Nov 2026, 21:08). /blog/digital-signature-hidden-costs merged into the pricing post on
// 21 Nov 2026 (lane H, H3) and left the list with its entry.
const COMPARISON_POSTS = [
  'digital-signature-software-israel',
  'digital-signature-pricing-israel',
  'make-vs-zapier-vs-n8n',
  'free-digital-signature',
  // Lane H, H1c: two posts that name other products' tools, held to the same rule.
  'bulk-update-pdf-word-forms',
  'digital-signature-software-comparison',
]

// Data that never reaches the reader as text.
const NOT_RENDERED = new Set(['slug', 'to', 'ref', 'heroImage', 'provenance', 'publishedAt', 'updatedAt', 'author', 'readingMinutes', 'icon', 'totalTime', 'listType'])
const MONTHS = ['ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני', 'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר']
const ENGLISH_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

const segmentText = (value: Segment | Segment[]): string => {
  if (typeof value === 'string') return value
  if (Array.isArray(value)) return value.map(part => (typeof part === 'string' ? part : (part?.text ?? ''))).join('')
  return ''
}
const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const mentions = (text: string, name: string) =>
  [...text.matchAll(new RegExp(`(?<![A-Za-z0-9])${escape(name)}(?![A-Za-z0-9])`, 'g'))].map(match => match.index as number)
const vendorsIn = (text: string) => BLOG_VENDOR_NAMES.filter(name => mentions(text, name).length > 0)
const hebrewDate = (iso: string) => {
  const [year, month, day] = iso.split('-').map(Number)
  return `${day} ב${MONTHS[month - 1]} ${year}`
}
const utcDay = (iso: string) => {
  const [year, month, day] = iso.split('-').map(Number)
  return Date.UTC(year, month - 1, day)
}
const daysBetween = (from: string, to: string) => (utcDay(to) - utcDay(from)) / 86_400_000
const englishDate = (iso: string) => {
  const [year, month, day] = iso.split('-').map(Number)
  return `${ENGLISH_MONTHS[month - 1]} ${day}, ${year}`
}
const HEBREW_DATE = new RegExp(`(\\d{1,2}) ב(${MONTHS.join('|')}) (20\\d\\d)`, 'g')
const isoDate = (day: string, month: string, year: string) =>
  `${year}-${String(MONTHS.indexOf(month) + 1).padStart(2, '0')}-${day.padStart(2, '0')}`

// One unit per string the reader sees: a paragraph or list item with its links
// joined, a table row with its cells joined by " | ". A section whose heading,
// or a table whose headers, name a product puts every string under it in that
// product's scope.
function renderedUnits (post: Record<string, unknown>): Unit[] {
  const units: Unit[] = []
  const walk = (value: unknown, path: string, key: string, scope: string[]) => {
    if (value == null) return
    if (typeof value === 'string') {
      units.push({ path, text: value, scope })
      return
    }
    if (Array.isArray(value)) {
      if (key === 'paragraphs' || key === 'list') {
        value.forEach((item, index) => units.push({ path: `${path}[${index}]`, text: segmentText(item), scope }))
        return
      }
      if (key === 'rows') {
        value.forEach((row, index) => units.push({ path: `${path}[${index}]`, text: row.map(segmentText).join(' | '), scope }))
        return
      }
      if (key === 'headers') {
        units.push({ path, text: value.map(segmentText).join(' | '), scope })
        return
      }
      value.forEach((item, index) => walk(item, `${path}[${index}]`, key, scope))
      return
    }
    if (typeof value === 'object') {
      const record = value as Record<string, unknown>
      let inner = scope
      if (typeof record.heading === 'string') inner = [...inner, ...vendorsIn(record.heading)]
      if (Array.isArray(record.headers) && Array.isArray(record.rows)) inner = [...inner, ...vendorsIn(record.headers.map(segmentText).join(' | '))]
      for (const [childKey, child] of Object.entries(record)) {
        if (!NOT_RENDERED.has(childKey)) walk(child, path ? `${path}.${childKey}` : childKey, childKey, inner)
      }
    }
  }
  walk(post, '', '', [])
  return units
}

const repoRoot = resolve(__dirname, '../../..')

const postFor = (slug: string) => {
  const post = blogPosts.find(item => item.slug === slug)
  if (!post) throw new Error(`No blog post ${slug}`)
  return post
}

describe('vendor facts in the comparison posts', () => {
  it('registers exactly the comparison posts', () => {
    expect(Object.keys(BLOG_VENDOR_FACTS).sort()).toEqual([...COMPARISON_POSTS].sort())
  })

  describe.each(COMPARISON_POSTS)('%s', (slug) => {
    const post = postFor(slug)
    const registry = BLOG_VENDOR_FACTS[slug]
    const units = renderedUnits(post)
    const rendered = units.map(unit => unit.text).join('\n')
    const entries = [...registry.facts, ...registry.names]

    it('quotes every mention of another product from its own entry', () => {
      const uncovered: string[] = []
      for (const unit of units) {
        for (const vendor of new Set([...vendorsIn(unit.text), ...unit.scope])) {
          const spans: Array<[number, number]> = []
          for (const entry of entries.filter(item => item.vendor === vendor)) {
            for (let at = unit.text.indexOf(entry.quote); at !== -1; at = unit.text.indexOf(entry.quote, at + 1)) {
              spans.push([at, at + entry.quote.length])
            }
          }
          const found = mentions(unit.text, vendor)
          if (found.length === 0 && spans.length === 0) uncovered.push(`${unit.path}: under ${vendor}, no ${vendor} entry: ${unit.text}`)
          for (const at of found) {
            if (!spans.some(([start, end]) => start <= at && at < end)) uncovered.push(`${unit.path}: ${vendor} outside every entry: ${unit.text}`)
          }
        }
      }
      expect(uncovered).toEqual([])
    })

    it('keeps no entry the post no longer renders', () => {
      const stale = entries.filter(entry => !units.some(unit =>
        unit.text.includes(entry.quote) && (mentions(unit.text, entry.vendor).length > 0 || unit.scope.includes(entry.vendor))))
      expect(stale.map(entry => `${entry.vendor}: ${entry.quote}`)).toEqual([])
    })

    // The read each fact rests on (the coordinator's rulings of 18 Nov 2026, 20:11 and 20:13): a record line
    // that says what the quote says, on the day the post shows. A reviewer checks the words; this checks that
    // the record is named, its lines exist, and the record is dated the fact's readOn, on its first cited line
    // or in the nearest heading above it (a row's own date column, or a section such as "verified on the live
    // pages, 2026-10-10" or "Primary sources checked September 5, 2026").
    it('names the record of every fact, by path and line, dated the day the fact was read', () => {
      for (const fact of registry.facts) {
        const match = /^([^:]+):(\d+(?:,\d+)*)$/.exec(fact.record ?? '')
        expect(match, `${fact.vendor}: ${fact.quote}`).toBeTruthy()
        const path = resolve(repoRoot, match![1])
        expect(existsSync(path), fact.record).toBe(true)
        const lines = readFileSync(path, 'utf8').split('\n')
        const cited = match![2].split(',').map(Number)
        for (const line of cited) {
          expect(line, fact.record).toBeGreaterThanOrEqual(1)
          expect(line, fact.record).toBeLessThanOrEqual(lines.length)
        }
        const heading = lines.slice(0, cited[0] - 1).reverse().find(text => text.startsWith('#')) ?? ''
        const dated = [lines[cited[0] - 1], heading].some(text => text.includes(fact.readOn) || text.includes(englishDate(fact.readOn)))
        expect(dated, `${fact.record} is not dated ${fact.readOn}: ${fact.quote}`).toBe(true)
      }
    })

    it('names a product without a fact only for a listed reason', () => {
      expect(registry.names.filter(entry => !VENDOR_NAME_REASONS.includes(entry.reason))).toEqual([])
    })

    it(`renders only facts read within ${VENDOR_FACT_MAX_AGE_DAYS} days before updatedAt, and shows each read date`, () => {
      expect(post.updatedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/)
      for (const fact of registry.facts) {
        expect(fact.readOn, `${fact.vendor}: ${fact.quote}`).toMatch(/^\d{4}-\d{2}-\d{2}$/)
        const age = daysBetween(fact.readOn, post.updatedAt)
        expect(age, `${fact.vendor} read ${fact.readOn}, after updatedAt ${post.updatedAt}`).toBeGreaterThanOrEqual(0)
        expect(age, `${fact.vendor} read ${fact.readOn}, ${age} days before updatedAt ${post.updatedAt}: ${fact.quote}`)
          .toBeLessThanOrEqual(VENDOR_FACT_MAX_AGE_DAYS)
        expect(rendered, `${fact.vendor}: the post never shows ${hebrewDate(fact.readOn)}`).toContain(hebrewDate(fact.readOn))
      }
    })

    // A sentence about another product can carry a date of its own, besides the read day in the registry:
    // every date in a string that names a product, or sits under a product's heading, is held to the same 90 days.
    it(`shows no date older than ${VENDOR_FACT_MAX_AGE_DAYS} days before updatedAt beside another product`, () => {
      const outside: string[] = []
      for (const unit of units) {
        if (vendorsIn(unit.text).length === 0 && unit.scope.length === 0) continue
        for (const match of unit.text.matchAll(HEBREW_DATE)) {
          const age = daysBetween(isoDate(match[1], match[2], match[3]), post.updatedAt)
          if (age < 0 || age > VENDOR_FACT_MAX_AGE_DAYS) outside.push(`${unit.path}: ${match[0]} (${age} days before updatedAt)`)
        }
      }
      expect(outside).toEqual([])
    })

    it('shows each vendor row of a dated table with the day its facts were read', () => {
      for (const section of post.sections ?? []) {
        const table = section.table
        if (!table || !table.headers.includes('נבדק')) continue
        const column = table.headers.indexOf('נבדק')
        for (const row of table.rows) {
          if (segmentText(row[0]) === 'Formy') continue
          const unit = row.map(segmentText).join(' | ')
          const fact = registry.facts.find(item => unit.includes(item.quote) && mentions(unit, item.vendor).length > 0)
          expect(fact, `no fact entry for the row ${unit}`).toBeTruthy()
          expect(segmentText(row[column]), unit).toBe(hebrewDate(fact!.readOn))
        }
      }
    })
  })
})
