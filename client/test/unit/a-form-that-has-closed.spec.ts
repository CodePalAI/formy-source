import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const read = (path) => readFileSync(resolve(root, path), 'utf8')

/**
 * A form that has closed has to say so.
 *
 * `closed_text` is only seeded with a sentence by the editor's initForm
 * defaults. Every other way a form comes into being -- the AI assistant, the
 * public API, an import, a seed -- leaves it empty, and the closed-state alert
 * rendered that empty string straight into a v-html. Measured on a real closed
 * form at 360x740: a heading, a lock icon in an empty box, and the footer. No
 * sentence anywhere on the page. A respondent cannot tell a closed form from a
 * broken one.
 *
 * The sibling state -- submission cap reached -- never had this problem,
 * because its column carries a database default. The two closed states did not
 * behave alike, and only the silent one was reachable by date.
 */
describe('a form that has closed', () => {
  const source = read('components/open/forms/OpenCompleteForm.vue')

  it('never renders the authored text straight into the alert', () => {
    expect(source).not.toMatch(/v-html="normalizeThemeableColors\(form\.closed_text\)"/)
  })

  it('renders a computed message that can fall back', () => {
    expect(source).toMatch(/v-html="closedMessage"/)
    expect(source).toMatch(/const closedMessage = computed\(/)
  })

  it('falls back to a translated sentence rather than a hardcoded one', () => {
    const block = source.slice(source.indexOf('const closedMessage'))
    expect(block.slice(0, 700)).toMatch(/t\('forms\.closed_default'\)/)
  })

  /**
   * The editor stores rich text, so "empty" arrives as markup a browser paints
   * as nothing: <p></p>, <p><br></p>, or a non-breaking space. A truthiness
   * check passes all three and puts the respondent back in front of a blank
   * box, which is the bug this test exists to stop coming back.
   */
  it('treats visually blank markup as empty, not as a message', () => {
    const block = source.slice(source.indexOf('const closedMessage'))
    const body = block.slice(0, 700)

    expect(body).toMatch(/replace\(\/<\[\^>\]\*>\/g, ''\)/)
    expect(body).toMatch(/&nbsp;/)
    expect(body).toMatch(/\.trim\(\)\.length > 0/)
  })

  it('still prefers what the owner actually wrote', () => {
    const block = source.slice(source.indexOf('const closedMessage'))
    expect(block.slice(0, 700)).toMatch(/hasWords \? normalizeThemeableColors\(authored\)/)
  })

  it.each([
    ['he', 'i18n/lang/he.json'],
    ['en', 'i18n/lang/en.json'],
  ])('has a %s sentence for a respondent to read', (_lang, path) => {
    const messages = JSON.parse(read(path))

    expect(messages.forms.closed_default).toBeTruthy()
    expect(messages.forms.closed_default.trim().length).toBeGreaterThan(10)
  })

  /**
   * The Hebrew has to read as a sentence to a respondent, not as a key or a
   * transliteration. Cheap proxy: it is Hebrew, and it ends like a sentence.
   */
  it('reads as a Hebrew sentence', () => {
    const hebrew = JSON.parse(read('i18n/lang/he.json')).forms.closed_default

    expect(hebrew).toMatch(/[\u0590-\u05FF]/)
    expect(hebrew).not.toMatch(/[A-Za-z]{3}/)
    expect(hebrew.trim()).toMatch(/\.$/)
  })
})
