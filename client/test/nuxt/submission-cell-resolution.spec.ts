// @vitest-environment nuxt
import { describe, expect, it } from 'vitest'
import {
  columnCarriesUploads,
  extraCellProps,
  resolveSubmissionFieldComponent,
  submissionFieldComponents,
} from '../../components/open/tables/submissionFieldComponents'

/**
 * A `url` field with `file_upload` collects a file, not a link. Its answer is
 * the same list of stored names a `files` answer holds, and the API delivers it
 * as `{ file_url, file_name }`. Routed to the plain url cell it became an
 * `<a href>` pointing at a bare file name — a link to nowhere, over the only
 * copy of a respondent's upload the form owner could reach.
 */
describe('submission cell resolution', () => {
  it('renders a url column that collects files with the file cell', () => {
    const column = { id: 'invoice', type: 'url', file_upload: true }

    expect(columnCarriesUploads(column)).toBe(true)
    expect(resolveSubmissionFieldComponent(column)).toBe(submissionFieldComponents.files)
  })

  it('leaves a plain url column on the url cell', () => {
    const column = { id: 'homepage', type: 'url' }

    expect(columnCarriesUploads(column)).toBe(false)
    expect(resolveSubmissionFieldComponent(column)).toBe(submissionFieldComponents.url)
  })

  it('keeps files and signature columns on the file cell', () => {
    expect(resolveSubmissionFieldComponent({ type: 'files' })).toBe(submissionFieldComponents.files)
    expect(resolveSubmissionFieldComponent({ type: 'signature' })).toBe(submissionFieldComponents.signature)
  })

  it('falls back to the text cell for an unknown type', () => {
    expect(resolveSubmissionFieldComponent({ type: 'not_a_type' })).toBe(submissionFieldComponents.text)
    expect(resolveSubmissionFieldComponent(undefined)).toBe(submissionFieldComponents.text)
  })

  it('gives a url upload column the props the preview modal needs', () => {
    const form = { id: 1 }
    const submission = { id: 2 }

    // Without these the preview cannot re-mint an expired signed URL.
    expect(extraCellProps({ type: 'url', file_upload: true }, submission, form))
      .toEqual({ form, submission })
    expect(extraCellProps({ type: 'url' }, submission, form)).toEqual({})
  })
})
