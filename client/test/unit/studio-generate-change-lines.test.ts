import { describe, expect, it, vi } from 'vitest'
import { createI18n } from 'vue-i18n'
import en from '../../i18n/lang/en.json'
import he from '../../i18n/lang/he.json'
import { quotedNames, specChanges, wholeItems } from '~/lib/studio/generate'

/**
 * «מה השתנה» names the fields a follow-up added or removed the way it names
 * everything else there, in quotes, and its tail says what it counts:
 * «נוספו לסעיף 1 (פרטי המבקש) השדות "בנק", "סניף" ועוד שדה אחד».
 */

const FSI = '\u2068'
const PDI = '\u2069'
const visible = (text: string) => text.replace(/[\u2068\u2069]/g, '')

const i18n = createI18n({ legacy: false, locale: 'he', fallbackLocale: 'he', warnHtmlMessage: false, messages: { he, en } })
const t = (key: string, params: Record<string, unknown> = {}, plural?: number) => (plural === undefined
  ? i18n.global.t(key, params)
  : i18n.global.t(key, params, plural))
const moreFields = (count: number) => t('studio.generate.change_more_fields', { count }, count)

describe('the fields named in «מה השתנה»', () => {
  it('quotes one name', () => {
    expect(visible(quotedNames(['בנק'], moreFields))).toBe('"בנק"')
  })

  it('quotes two names and adds no tail', () => {
    const more = vi.fn()
    expect(visible(quotedNames(['בנק', 'סניף'], more))).toBe('"בנק", "סניף"')
    expect(more).not.toHaveBeenCalled()
  })

  it('names the first two and counts the rest as fields', () => {
    expect(visible(quotedNames(['בנק', 'סניף', 'מספר חשבון'], moreFields))).toBe('"בנק", "סניף" ועוד שדה אחד')
    expect(visible(quotedNames(['בנק', 'סניף', 'מספר חשבון', 'שם בעל החשבון', 'סוג חשבון'], moreFields))).toBe('"בנק", "סניף" ועוד 3 שדות')
  })

  it('isolates each name inside its quotes, so a Latin or numbered one keeps its place', () => {
    expect(quotedNames(['IBAN', 'טלפון 2'], moreFields)).toBe(`"${FSI}IBAN${PDI}", "${FSI}טלפון 2${PDI}"`)
  })

  it('leaves out empty names, and counts only the ones it has', () => {
    const more = vi.fn((count: number) => `+${count}`)
    expect(visible(quotedNames(['', '  בנק ', null, 'סניף', undefined, 'מספר חשבון'] as unknown as string[], more))).toBe('"בנק", "סניף" +1')
    expect(more).toHaveBeenCalledWith(1)
    expect(quotedNames(undefined as unknown as string[], more)).toBe('')
  })

  it('reads as one sentence in Hebrew and in English', () => {
    const changes = specChanges(
      { title: 'בקשה', sections: [{ n: 1, title: 'פרטי המבקש', rows: [[{ type: 'text', label: 'שם משפחה' }]] }] },
      { title: 'בקשה', sections: [{ n: 1, title: 'פרטי המבקש', rows: [[{ type: 'text', label: 'שם משפחה' }], [{ type: 'text', label: 'בנק' }, { type: 'text', label: 'סניף' }, { type: 'text', label: 'מספר חשבון' }]] }] },
    )
    const [section] = changes!.updated
    const sentence = (locale: 'he' | 'en') => {
      i18n.global.locale.value = locale
      const section1 = t('studio.generate.change_section_number_title', { n: section.n, title: section.title })
      const fields = quotedNames(section.addedFields, moreFields)
      return visible(t('studio.generate.change_fields_added', { section: section1, fields, count: section.addedFields.length }, section.addedFields.length))
    }

    expect(sentence('he')).toBe('נוספו לסעיף 1 (פרטי המבקש) השדות "בנק", "סניף" ועוד שדה אחד')
    expect(sentence('en')).toBe('Added the fields "בנק", "סניף" and one more field to section 1 (פרטי המבקש)')
    i18n.global.locale.value = 'he'
  })
})

describe('the examples before the first message', () => {
  it('offers those that show whole in the log, from the first, and always one', () => {
    // A laptop's narrow column: the log ends at 334, the fourth card would be cut
    expect(wholeItems([150, 246, 320, 404], 334)).toBe(3)
    expect(wholeItems([150, 246, 320, 330], 334)).toBe(4)
    // Never a later card before an earlier one that does not fit
    expect(wholeItems([150, 400, 200], 334)).toBe(1)
    // Not even the first fits: it is still offered
    expect(wholeItems([500, 600], 334)).toBe(1)
    expect(wholeItems([], 334)).toBe(1)
    // A rounding sliver is not a cut
    expect(wholeItems([334.4], 334)).toBe(1)
    expect(wholeItems([150, 334.4], 334)).toBe(2)
  })
})
