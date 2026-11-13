import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

/**
 * Moving between the pages of a multi-page form used to be completely silent
 * and completely disorienting for anyone not looking at the screen: the fields
 * were swapped out, focus fell back to `<body>`, and the next Tab restarted
 * from the top of the document.
 *
 * The fix is a visually hidden heading that names the page and takes focus on
 * every change. It has a handful of structural requirements that are easy to
 * undo by accident and impossible to notice by looking at the form, so they are
 * pinned here.
 */
const read = (relative: string) =>
  readFileSync(fileURLToPath(new URL(relative, import.meta.url)), 'utf8')

const source = read('../../components/open/forms/OpenForm.vue')
const he = JSON.parse(read('../../i18n/lang/he.json'))
const en = JSON.parse(read('../../i18n/lang/en.json'))

const template = source.slice(0, source.indexOf('<script'))
const heading = template.slice(
  template.indexOf('<h2'),
  template.indexOf('</h2>') + '</h2>'.length,
)

describe('multi-page form page announcement', () => {
  it('announces the page in both languages, with both numbers', () => {
    for (const [name, bundle] of [['he', he], ['en', en]] as const) {
      const message = bundle.forms?.page_announcement
      expect(message, `forms.page_announcement missing from ${name}.json`).toBeTypeOf('string')
      // Without both placeholders the respondent is told "page of" -- the
      // string still renders, so nothing fails except the person listening.
      expect(message, `${name} is missing {current}`).toContain('{current}')
      expect(message, `${name} is missing {total}`).toContain('{total}')
    }
  })

  it('speaks Hebrew on a Hebrew form', () => {
    expect(he.forms.page_announcement).toMatch(/[\u0590-\u05FF]/)
  })

  it('renders the heading only when there is more than one page', () => {
    // A single-page form has no page changes to report, and an unconditional
    // heading would put an empty "page 1 of 1" in front of every respondent.
    expect(heading).toContain('v-if="pageCount > 1"')
  })

  it('keeps the heading focusable but out of the tab order', () => {
    // Without tabindex a heading cannot be focused at all, so `.focus()` is a
    // silent no-op and the announcement never happens.
    expect(heading).toContain('tabindex="-1"')
    // A positive value, or none, would put it in everyone's Tab path.
    expect(heading).not.toMatch(/tabindex="(?!-1)/)
  })

  it('hides the heading from the page while keeping it available to a reader', () => {
    expect(heading).toMatch(/class="[^"]*\bsr-only\b/)
  })

  it('keeps the heading outside the page transition', () => {
    // The fields fade out and in, so during a change neither page is in the
    // document and there is nothing to focus. The heading has to outlive that
    // window or the announcement lands on a detached node.
    const transitionAt = template.indexOf('<transition')
    const headingAt = template.indexOf('<h2')
    expect(transitionAt).toBeGreaterThan(-1)
    expect(headingAt).toBeGreaterThan(-1)
    expect(headingAt).toBeLessThan(transitionAt)
  })

  it('takes the respondent to the rejected answer when a page is refused', () => {
    // A refused page change must not announce a new page -- nothing moved --
    // and must not scroll to the top, which hides the field to correct.
    const handler = source.slice(
      source.indexOf('const handleNextClick'),
      source.indexOf('const handleNextClick') + 600,
    )
    expect(handler).toContain('focusFirstInvalidField()')
    expect(handler).toContain('announcePageChange()')
    const refusedBranch = handler.slice(handler.indexOf('return'))
    expect(refusedBranch).toContain('focusFirstInvalidField')
    expect(refusedBranch).not.toContain('scrollToTopOnPageChange')
  })

  it('announces a move backwards too', () => {
    const handler = source.slice(
      source.indexOf('const handlePreviousClick'),
      source.indexOf('const handleNextClick'),
    )
    expect(handler).toContain('announcePageChange()')
  })

  it('stays silent inside the editor preview', () => {
    // The preview re-renders constantly while the author types; stealing focus
    // there would drag the cursor out of the field being edited.
    const announcer = source.slice(
      source.indexOf('const announcePageChange'),
      source.indexOf('const handlePreviousClick'),
    )
    expect(announcer).toContain('isTemplateMode')
  })
})
