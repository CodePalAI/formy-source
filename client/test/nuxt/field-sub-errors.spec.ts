/**
 * Server-side validation on a repeated answer comes back one error per item:
 * `{fieldId}.0`, `{fieldId}.1`, and so on. `AnswerFormRequest` produces these
 * for every file in a multi-file question, every option in a multi-select, and
 * both ends of a date range — so this is an ordinary respondent path, not an
 * edge case.
 *
 * Two things were wrong with how they rendered.
 *
 * The list was built by interpolating `Array.map(...)` straight into a template
 * literal, which stringifies the array and therefore puts a literal comma
 * between every `</li>` and the next `<li>`. Two rejected files showed the
 * respondent a comma sitting in the middle of a bulleted list.
 *
 * And each message had the raw key replaced with the hardcoded English word
 * "item" — dropped mid-sentence into a Hebrew, right-to-left error message on
 * a form whose default locale is Hebrew. It also threw away the one piece of
 * information the key carried: two errors both reading "item" do not tell you
 * which of your four files to go and fix.
 *
 * These assert against the real `Errors` class and the real he.json/en.json
 * strings, because a stub of either would have hidden the bugs rather than
 * caught them.
 */
import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import HasError from '~/components/forms/core/validation/HasError.vue'
import Errors from '~/composables/lib/vForm/Errors'
import { translateHe, translateEn } from '../support/i18n'

const FIELD = '6f1c2b7a-0d3e-4f5a-9b8c-1d2e3f4a5b6c'

function mountWith(
  errors: Record<string, string>,
  translate = translateHe,
  fieldId = FIELD,
) {
  const form = { errors: new Errors() }
  Object.entries(errors).forEach(([key, message]) => form.errors.set(key, message))
  return mount(HasError, {
    props: { form, fieldId, fieldName: 'מסמכים' },
    global: { mocks: { $t: translate } },
  })
}

describe('per-item validation errors on a repeated answer', () => {
  it('does not put a comma between bullet points', () => {
    const html = mountWith({
      [FIELD]: 'הערך של מסמכים אינו תקין.',
      [`${FIELD}.0`]: `הערך של ${FIELD}.0 חייב להיות קובץ מסוג: pdf.`,
      [`${FIELD}.1`]: `הערך של ${FIELD}.1 חייב להיות קובץ מסוג: pdf.`,
    }).html()

    // html() pretty-prints, so collapse the whitespace it inserts between tags.
    expect(html.replace(/>\s+</g, '><')).toContain('</li><li>')
    expect(html).not.toContain('</li>,')
  })

  it('renders one bullet per failing item', () => {
    const wrapper = mountWith({
      [FIELD]: 'שגיאה',
      [`${FIELD}.0`]: `שגיאה ב-${FIELD}.0`,
      [`${FIELD}.1`]: `שגיאה ב-${FIELD}.1`,
      [`${FIELD}.2`]: `שגיאה ב-${FIELD}.2`,
    })

    expect(wrapper.findAll('li')).toHaveLength(3)
  })

  it('numbers each item from one so the respondent knows which file failed', () => {
    const items = mountWith({
      [FIELD]: 'שגיאה',
      [`${FIELD}.0`]: `הערך של ${FIELD}.0 חייב להיות קובץ מסוג: pdf.`,
      [`${FIELD}.2`]: `הערך של ${FIELD}.2 חייב להיות קובץ מסוג: pdf.`,
    }).findAll('li').map(li => li.text())

    expect(items[0]).toContain('פריט 1')
    expect(items[1]).toContain('פריט 3')
  })

  it('leaves no raw field id anywhere in the rendered message', () => {
    const html = mountWith({
      [FIELD]: 'שגיאה',
      [`${FIELD}.0`]: `הערך של ${FIELD}.0 חייב להיות קובץ מסוג: pdf.`,
    }).html()

    expect(html).not.toContain(FIELD)
  })

  it('keeps a Hebrew message entirely in Hebrew', () => {
    const text = mountWith({
      [FIELD]: 'שגיאה',
      [`${FIELD}.0`]: `הערך של ${FIELD}.0 חייב להיות קובץ מסוג: pdf.`,
    }).find('li').text()

    // "pdf" is the file extension the server named; nothing else may be Latin.
    expect(text.replace(/pdf|[\s\d.:,]/g, '')).not.toMatch(/[A-Za-z]/)
  })

  it('says "item 2" in English for an English respondent', () => {
    const text = mountWith(
      { [FIELD]: 'Error', [`${FIELD}.1`]: `The ${FIELD}.1 must be a file of type: pdf.` },
      translateEn,
    ).find('li').text()

    expect(text).toContain('item 2')
  })

  it('resolves the placeholder rather than printing braces at the respondent', () => {
    const html = mountWith({
      [FIELD]: 'שגיאה',
      [`${FIELD}.0`]: `הערך של ${FIELD}.0 אינו תקין.`,
    }).html()

    expect(html).not.toMatch(/[{}]/)
  })

  it('falls back to an unnumbered label when the key has no index', () => {
    const text = mountWith({
      [FIELD]: 'שגיאה',
      [`${FIELD}.start`]: `הערך של ${FIELD}.start אינו תקין.`,
    }).find('li').text()

    expect(text).toContain('פריט')
    expect(text).not.toMatch(/\d/)
  })

  it('announces the whole thing, since it appears after the respondent submits', () => {
    const root = mountWith({
      [FIELD]: 'שגיאה',
      [`${FIELD}.0`]: `הערך של ${FIELD}.0 אינו תקין.`,
    }).find('[role="alert"]')

    expect(root.exists()).toBe(true)
    expect(root.attributes('aria-live')).toBe('polite')
  })

  it('still escapes HTML in a server message', () => {
    const html = mountWith({
      [FIELD]: 'שגיאה',
      [`${FIELD}.0`]: `<img src=x onerror=alert(1)> ${FIELD}.0`,
    }).html()

    expect(html).not.toContain('<img')
    expect(html).toContain('&lt;img')
  })

  it('shows only the base error when there are no per-item errors', () => {
    const wrapper = mountWith({ [FIELD]: 'שדה זה נדרש.' })

    expect(wrapper.findAll('li')).toHaveLength(0)
    expect(wrapper.text()).toContain('שדה זה נדרש.')
  })

  it('summarises when every error is a per-item one', () => {
    const wrapper = mountWith({
      [`${FIELD}.0`]: `הערך של ${FIELD}.0 אינו תקין.`,
    })

    expect(wrapper.text()).toContain(translateHe('forms.multiple_field_errors'))
    expect(wrapper.findAll('li')).toHaveLength(1)
  })

  /**
   * Found on a live signing form. Its fields were named `sig` (the signature)
   * and `signer` (the signatory's name). Matching sub-errors on the bare
   * prefix meant the signature pad displayed "the signatory name field is
   * required" underneath itself, as a bullet, while `signer` showed the same
   * error again in its own place. Formy generates uuid field ids, which cannot
   * prefix one another, but an imported or API-created form can carry any id
   * at all.
   */
  describe('a field id that is a prefix of another field id', () => {
    it('does not adopt the other field\'s error', () => {
      const wrapper = mountWith(
        {
          sig: 'השדה חתימה דיגיטלית הוא שדה חובה.',
          signer: 'השדה שם מורשה החתימה הוא שדה חובה.',
        },
        translateHe,
        'sig',
      )

      expect(wrapper.text()).toContain('חתימה דיגיטלית')
      expect(wrapper.text()).not.toContain('שם מורשה החתימה')
      expect(wrapper.findAll('li')).toHaveLength(0)
    })

    it('does not invent an error for a field that has none', () => {
      const wrapper = mountWith(
        { signer: 'השדה שם מורשה החתימה הוא שדה חובה.' },
        translateHe,
        'sig',
      )

      expect(wrapper.find('.has-error').exists()).toBe(false)
    })

    it('still shows its own per-item errors', () => {
      const wrapper = mountWith(
        {
          signer: 'השדה שם מורשה החתימה הוא שדה חובה.',
          'sig.0': 'הערך של sig.0 אינו תקין.',
        },
        translateHe,
        'sig',
      )

      expect(wrapper.findAll('li')).toHaveLength(1)
      expect(wrapper.text()).not.toContain('שם מורשה החתימה')
    })
  })
})
