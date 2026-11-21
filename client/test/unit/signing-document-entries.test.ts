import { describe, expect, it } from 'vitest'
import { buildDocumentEntries, toPlainText } from '../../lib/signing/documentEntries.js'

/**
 * The page uses this to decide whether to draw the document panel at all, and
 * the panel uses it to draw the contents. They have to agree: a receipt that
 * decided it had a document and then rendered an empty bordered box reads as
 * a page that failed to load.
 */
const deps = { t: (key: string) => key, locale: 'he' }

describe('buildDocumentEntries', () => {
  it('reports nothing to show when every question is unrenderable', () => {
    const entries = buildDocumentEntries(
      [
        { id: 'sig', label: 'חתימה', type: 'signature', signed: false },
        { id: 'files', label: 'צרופות', type: 'files', files: [] },
        { id: 'note', label: 'הערה', type: 'text', value: '' },
      ],
      null,
      deps,
    )

    expect(entries).toEqual([])
  })

  it('keeps a question that has an answer alongside ones that do not', () => {
    const entries = buildDocumentEntries(
      [
        { id: 'sig', label: 'חתימה', type: 'signature', signed: false },
        { id: 'name', label: 'שם', type: 'text', value: 'דנה' },
      ],
      null,
      deps,
    )

    expect(entries).toHaveLength(1)
    expect(entries[0]).toMatchObject({ label: 'שם', kind: 'text', value: 'דנה' })
  })

  it('formats a date-only answer without inventing a midnight timestamp', () => {
    const [entry] = buildDocumentEntries(
      [{ id: 'd', label: 'תאריך', type: 'date', value: '2026-08-12' }],
      null,
      { t: deps.t, locale: 'en-GB' },
    )

    expect(entry.value).toBe('12/08/2026')
  })

  it('keeps the calendar day the respondent picked, whatever timezone reads it', () => {
    // Dates are stored as a bare `Y-m-d`, which `new Date()` reads as UTC
    // midnight. Rendered in a viewer's own timezone that shows a signer in
    // New York the day before the one on the document they are signing.
    const original = process.env.TZ

    try {
      for (const zone of ['America/New_York', 'Asia/Jerusalem', 'Pacific/Auckland']) {
        process.env.TZ = zone

        const [entry] = buildDocumentEntries(
          [{ id: 'd', label: 'תאריך', type: 'date', value: '2026-08-12' }],
          null,
          { t: deps.t, locale: 'en-GB' },
        )

        expect(entry.value, `date shifted in ${zone}`).toContain('12/08/2026')
      }
    } finally {
      process.env.TZ = original
    }
  })

  it('shows a date-and-time answer as the wall clock that was chosen', () => {
    const [entry] = buildDocumentEntries(
      [{ id: 'd', label: 'מועד', type: 'date', value: '2026-08-12 14:30' }],
      null,
      { t: deps.t, locale: 'en-GB' },
    )

    expect(entry.value).toContain('12/08/2026')
    expect(entry.value).toContain('14:30')
  })

  it('leaves a sentence that merely starts with a date untouched', () => {
    const [entry] = buildDocumentEntries(
      [{ id: 'd', label: 'הערה', type: 'text', value: '2026-08-12 הוא המועד האחרון' }],
      null,
      deps,
    )

    expect(entry.value).toBe('2026-08-12 הוא המועד האחרון')
  })

  it('reads a date range as both ends of it', () => {
    const [entry] = buildDocumentEntries(
      [{ id: 'd', label: 'תקופה', type: 'date', value: ['2026-08-12', '2026-08-14'] }],
      null,
      deps,
    )

    expect(entry.value).toContain('2026')
    expect(entry.value).toContain(', ')
  })

  it('gives every entry a stable key even when a field has no id', () => {
    const entries = buildDocumentEntries(
      [
        { label: 'א', type: 'text', value: '1' },
        { label: 'ב', type: 'text', value: '2' },
      ],
      null,
      deps,
    )

    expect(new Set(entries.map((entry) => entry.key)).size).toBe(2)
  })

  it('does not treat a malformed field as a crash', () => {
    expect(() => buildDocumentEntries([null, undefined, {}], null, deps)).not.toThrow()
    expect(buildDocumentEntries([null, undefined, {}], null, deps)).toEqual([])
  })
})

describe('toPlainText', () => {
  it('unwraps markup instead of printing it', () => {
    expect(toPlainText('<p>שלום</p><p>עולם</p>')).toBe('שלום\nעולם')
  })

  it('decodes entities without re-creating markup', () => {
    // `&amp;lt;` must not decode twice into a real tag.
    expect(toPlainText('<p>a &amp;lt;b&amp;gt; c</p>')).toBe('a &lt;b&gt; c')
  })

  it('returns nothing for a value that is not text', () => {
    expect(toPlainText(null)).toBe('')
    expect(toPlainText(42)).toBe('')
  })
})
