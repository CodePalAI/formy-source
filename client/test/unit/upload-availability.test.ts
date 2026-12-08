import { describe, expect, it } from 'vitest'
import { ref } from 'vue'
import { useFieldState } from '../../lib/forms/composables/useFieldState.js'
import { formRefusesUploads, uploadUnavailableFor } from '../../lib/forms/upload-availability.js'

/**
 * A template or the AI can put an upload question on a Free form. Every upload
 * is refused there, so a required upload used to make the form unsendable.
 * `SubmissionAnswerValidator` applies the same rule on the server.
 */
const upload = { id: 'photos', name: 'Photos', type: 'files', required: true }
const uploadLink = { id: 'doc', name: 'Document', type: 'url', file_upload: true, required: true }
const plainLink = { id: 'site', name: 'Website', type: 'url', required: true }

const requiredFor = (field, form) => {
  const { getState } = useFieldState(ref({}), ref({ ...form, properties: [field] }), ref(null))
  return getState(field).required
}

describe('upload availability', () => {
  it('reads only an explicit "no" from the plan', () => {
    expect(formRefusesUploads({ features: { file_upload: false } })).toBe(true)
    expect(formRefusesUploads({ features: { file_upload: true } })).toBe(false)
    // A form not saved yet has no feature map: never guess a paying owner out of uploads.
    expect(formRefusesUploads({})).toBe(false)
    expect(formRefusesUploads({ features: [] })).toBe(false)
    expect(formRefusesUploads({ features: { remove_branding: false } })).toBe(false)
  })

  it('covers file questions and upload-enabled link questions only', () => {
    const free = { features: { file_upload: false } }
    expect(uploadUnavailableFor(upload, free)).toBe(true)
    expect(uploadUnavailableFor(uploadLink, free)).toBe(true)
    expect(uploadUnavailableFor(plainLink, free)).toBe(false)
  })

  it('never requires an upload the plan refuses', () => {
    const free = { features: { file_upload: false } }
    expect(requiredFor(upload, free)).toBe(false)
    expect(requiredFor(uploadLink, free)).toBe(false)
    expect(requiredFor(plainLink, free)).toBe(true)
  })

  it('keeps the upload required when the plan accepts it, or says nothing', () => {
    expect(requiredFor(upload, { features: { file_upload: true } })).toBe(true)
    expect(requiredFor(upload, {})).toBe(true)
  })
})
