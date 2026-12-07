import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pdfDateAnswer } from '../../lib/forms/pdf/dateAnswer.js'
import { formatTimeOnlyValue } from '../../lib/forms/time-only.js'

/**
 * Date answers reach the PDF in four shapes. Before this helper existed, only
 * the first was handled and everything else printed as three blank boxes —
 * hours-only answers vanished entirely, as did range end dates.
 */
describe('pdfDateAnswer', () => {
  it('splits an ISO date into D / M / Y boxes', () => {
    expect(pdfDateAnswer('2026-08-06')).toEqual({ parts: ['06', '08', '2026'], text: '' })
  })

  it('splits a D/M/Y date into boxes', () => {
    expect(pdfDateAnswer('6/8/2026')).toEqual({ parts: ['06', '08', '2026'], text: '' })
  })

  it('ignores the zeroed clock a plain date field still stores', () => {
    // v-calendar's date mode zeroes the time but the answer is still a full
    // ISO timestamp, so sniffing the string would print a spurious "00:00".
    expect(pdfDateAnswer('2026-08-06T00:00:00+03:00')).toEqual({
      parts: ['06', '08', '2026'],
      text: '',
    })
    expect(pdfDateAnswer('2026-08-06T09:30:00+03:00')).toEqual({
      parts: ['06', '08', '2026'],
      text: '',
    })
  })

  it('keeps the clock time alongside the boxes when the field asked for one', () => {
    expect(pdfDateAnswer('2026-08-06T00:05:00', { withTime: true })).toEqual({
      parts: ['06', '08', '2026'],
      text: '00:05',
    })
  })

  it('renders an hours-only answer as text instead of blank boxes', () => {
    const field = { timeOnly: true, timeFormat: '24' }
    expect(pdfDateAnswer('14:30', field)).toEqual({ parts: null, text: '14:30' })
    expect(pdfDateAnswer('9:05', field)).toEqual({ parts: null, text: '09:05' })
  })

  it('honours the 12-hour setting for hours-only answers', () => {
    // Stored as bare 24h; every other surface renders the meridiem form.
    expect(pdfDateAnswer('14:30', { timeOnly: true, timeFormat: '12' })).toEqual({
      parts: null,
      text: formatTimeOnlyValue('14:30', '12'),
    })
  })

  it('renders an unparseable hours-only value blank, like every other surface', () => {
    // Reachable only by switching `time_only` on after the field already had
    // timestamped submissions. The dashboard, the API and the range branch all
    // render '' here; the PDF must not be the one place that dumps raw data.
    const field = { timeOnly: true, timeFormat: '24' }
    expect(pdfDateAnswer('2026-08-06T09:00:00+03:00', field)).toEqual({ parts: null, text: '' })
    expect(pdfDateAnswer(['2026-08-06T09:00:00+03:00', '2026-08-06T17:00:00+03:00'], field))
      .toEqual({ parts: ['', '', ''], text: '' })
  })

  it('renders both endpoints of a range', () => {
    expect(pdfDateAnswer(['2026-08-06', '2026-08-10'])).toEqual({
      parts: null,
      text: '06/08/2026 - 10/08/2026',
    })
  })

  it('keeps endpoint times in a with_time range', () => {
    expect(pdfDateAnswer(
      ['2026-08-06T09:30:00', '2026-08-10T17:45:00'],
      { withTime: true },
    )).toEqual({ parts: null, text: '06/08/2026 09:30 - 10/08/2026 17:45' })
  })

  it('renders both endpoints of an hours-only range', () => {
    expect(pdfDateAnswer(['09:00', '17:00'], { timeOnly: true, timeFormat: '24' })).toEqual({
      parts: null,
      text: '09:00 - 17:00',
    })
  })

  it('falls back to boxes for a one-sided range', () => {
    expect(pdfDateAnswer(['2026-08-06', null])).toEqual({ parts: ['06', '08', '2026'], text: '' })
  })

  it('draws blank boxes for an unanswered field', () => {
    for (const empty of [null, undefined, '', '   ', []]) {
      expect(pdfDateAnswer(empty)).toEqual({ parts: ['', '', ''], text: '' })
    }
  })
})

/**
 * The on-screen renderer and the string builder must produce identical PDFs.
 * They used to hold hand-synced copies of the same regexes, which is exactly
 * how the hours-only bug ended up in both. Pin the single source of truth.
 */
describe('both PDF pipelines share one date parser', () => {
  const CLIENT_ROOT = resolve(__dirname, '../..')
  const sources = [
    'lib/forms/pdf/buildPdfHtml.js',
    'components/open/forms/components/form-components/PdfDocumentRenderer.vue',
  ]

  it.each(sources)('%s imports pdfDateAnswer and keeps no local copy', (file) => {
    const source = readFileSync(resolve(CLIENT_ROOT, file), 'utf8')
    expect(source).toContain('pdfDateAnswer')
    expect(source).not.toMatch(/\(\\d\{4\}\)\[-\/\.\]/)
  })
})
