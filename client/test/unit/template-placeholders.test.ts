import { describe, expect, it } from 'vitest'
import { findTemplatePlaceholder, placeholderExample, PLACEHOLDER_EXAMPLE_MAX } from '../../lib/forms/template-placeholders.js'

// A template's [...] blanks are what the author fills in before sending; the
// share page's ready step stops calling a draft ready while one is left.
const field = (extra: Record<string, unknown>) => ({ id: 'f', type: 'text', name: 'שם מלא', hidden: false, ...extra })

describe('findTemplatePlaceholder', () => {
  it('finds a blank in the title first', () => {
    expect(findTemplatePlaceholder({
      title: 'הצעת מחיר מ[שם העסק]',
      properties: [field({ help: '[טלפון]' })],
    })).toBe('[שם העסק]')
  })

  it.each([
    ['name', 'ועד הבית [רחוב, מספר בית ועיר]', '[רחוב, מספר בית ועיר]'],
    ['help', '<p>קראו את המסמך: <b>[הדביקו כאן קישור]</b></p>', '[הדביקו כאן קישור]'],
    ['content', '<p>[שם&nbsp;המרפאה] שומרת על פרטיותכם</p>', '[שם המרפאה]'],
    ['prefill', '[שם העסק], [כתובת]', '[שם העסק]'],
    ['placeholder', '[מייל או טלפון]', '[מייל או טלפון]'],
  ])('finds a blank in a visible field\'s %s', (key, value, expected) => {
    expect(findTemplatePlaceholder({ title: 'טופס', properties: [field({ name: 'שדה', [key]: value })] })).toBe(expected)
  })

  it('ignores a hidden field', () => {
    expect(findTemplatePlaceholder({
      title: 'טופס',
      properties: [field({ hidden: true, prefill: '[שם העסק]' }), field({ name: 'שם' })],
    })).toBeNull()
  })

  it('finds a blank left only in the thank-you text, and the title or a field still comes first', () => {
    const thanks = '<p>נרשמתם, תודה! התקשרו ל[שם המרפאה] בטלפון [מספר טלפון]</p>'
    expect(findTemplatePlaceholder({ title: 'רישום מטופלים', properties: [field({})], submitted_text: thanks })).toBe('[שם המרפאה]')
    expect(findTemplatePlaceholder({ title: 'רישום ל[שם האירוע]', submitted_text: thanks })).toBe('[שם האירוע]')
    expect(findTemplatePlaceholder({ title: 'טופס', properties: [field({ help: '[טלפון]' })], submitted_text: thanks })).toBe('[טלפון]')
  })

  it.each([
    ['closed_text', '<p>ההרשמה ל[שם החוג] נסגרה</p>', '[שם החוג]'],
    ['max_submissions_reached_text', '<p>נגמרו המקומות ב[שם הסדנה]</p>', '[שם הסדנה]'],
  ])('finds a blank left in %s, after the thank-you text', (key, value, expected) => {
    expect(findTemplatePlaceholder({ title: 'טופס', submitted_text: '<p>תודה!</p>', [key]: value })).toBe(expected)
    expect(findTemplatePlaceholder({ title: 'טופס', submitted_text: '[תודה מ]', [key]: value })).toBe('[תודה מ]')
  })

  it('reads a long value full of "<" quickly, and only its start', () => {
    const started = performance.now()
    expect(findTemplatePlaceholder({ title: '<'.repeat(100_000), submitted_text: `${'<'.repeat(100_000)}[x]` })).toBeNull()
    expect(performance.now() - started).toBeLessThan(1000)
    expect(findTemplatePlaceholder({ title: `${'א'.repeat(6000)}[שם העסק]` })).toBeNull()
  })

  it('returns null when nothing is left to fill in', () => {
    expect(findTemplatePlaceholder({ title: 'הסכם מכר רכב', properties: [field({ prefill: 42, help: null })] })).toBeNull()
    expect(findTemplatePlaceholder({ title: 'טופס' })).toBeNull()
    expect(findTemplatePlaceholder(null)).toBeNull()
  })

  it('reads the innermost blank when brackets nest, and skips empty or unclosed ones', () => {
    expect(findTemplatePlaceholder({ title: 'א [ב [שם העסק] ג] ד' })).toBe('[שם העסק]')
    expect(findTemplatePlaceholder({ title: 'רשימה [] ו[ פתוח' })).toBeNull()
  })

  it('does not treat a blank split across lines, or longer than a label, as one', () => {
    expect(findTemplatePlaceholder({ title: '[שורה\nשנייה]' })).toBeNull()
    expect(findTemplatePlaceholder({ title: `[${'א'.repeat(61)}]` })).toBeNull()
  })
})

describe('placeholderExample', () => {
  it('quotes a short blank as it is', () => {
    expect(placeholderExample('[שם העסק]')).toBe('[שם העסק]')
  })

  it('cuts a long blank short to fit a phone, keeping its brackets', () => {
    const long = `[${'השאירו רק את הימים שבהם המסגרת פועלת '.repeat(2).trim()}]`
    const example = placeholderExample(long)
    expect(example.length).toBeLessThanOrEqual(PLACEHOLDER_EXAMPLE_MAX)
    expect(example.startsWith('[השאירו רק את הימים')).toBe(true)
    expect(example.endsWith('...]')).toBe(true)
  })

  it('returns an empty string for no blank', () => {
    expect(placeholderExample(null)).toBe('')
  })
})
