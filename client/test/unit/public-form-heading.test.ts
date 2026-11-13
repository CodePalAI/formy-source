import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const source = readFileSync(
  fileURLToPath(new URL('../../components/open/forms/OpenCompleteForm.vue', import.meta.url)),
  'utf8',
)

/**
 * A public form used to render nothing at heading level. The title existed in
 * `<title>` and in whatever text block the author happened to write, so a
 * screen-reader user landing on a contract had no top-level heading to orient
 * by and nothing to jump to — the document outline was empty.
 *
 * Asserted against the source because mounting `OpenCompleteForm` needs a live
 * form manager and the whole field-component tree; the guarantee here is
 * structural, and a structural test is what keeps someone from quietly
 * deleting the heading during a layout change.
 */
describe('public form: document outline', () => {
  it('gives the form a top-level heading carrying its title', () => {
    expect(source).toMatch(/<h1[\s\S]{0,220}form\.title/)
  })

  it('keeps that heading out of the way of sighted respondents', () => {
    const heading = source.slice(source.indexOf('<h1'), source.indexOf('</h1>'))
    expect(heading).toContain('sr-only')
  })

  /**
   * The same component renders the editor's live preview, and that page already
   * has its own h1 in the navbar. Two would be a worse outline than one.
   */
  it('does not add a second h1 to the editor preview', () => {
    const heading = source.slice(source.indexOf('<h1'), source.indexOf('</h1>'))
    expect(heading).toContain('isPublicFormPage')
  })
})
