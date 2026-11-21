import { describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import { useFormSubmission } from '../../lib/forms/composables/useFormSubmission'
import { useSignatureCeremony } from '../../lib/forms/composables/useSignatureCeremony'
import { newPublicSubmissionVersion } from '../../lib/forms/submission-revision'

const revision = 'a'.repeat(64)
const strategy = { validation: { performActualSubmission: true }, submission: {} }

/**
 * A first response carries no hash yet, so the server acknowledges it without
 * a revision envelope. `confirmPublicSubmission` accepts exactly this shape.
 */
const accepted = { type: 'success', processing_status: 'accepted', form_revision: 1 }

/** What `publicSubmissionPayload` adds beside the answers on a first response. */
const versioned = (answers: object) => ({
  ...answers,
  submission_id: null,
  submission_hash: null,
  expected_form_revision: 1,
  expected_submission_revision: null,
})

function submission(documentTemplate: object | null = { revision_hash: revision }) {
  const form = { post: vi.fn().mockResolvedValue(accepted), data: () => ({ name: 'A respondent' }) }
  const config = ref({
    id: 12, definition_revision: 1, slug: 'pdf-backed', properties: [], document_template: documentTemplate,
  })
  const submissionVersion = newPublicSubmissionVersion(config.value)
  return { form, config, submissionVersion, ...useFormSubmission(config, form) }
}

describe('document revision in live form submissions', () => {
  it('carries the exact reviewed revision beside signature evidence, not as an answer', async () => {
    const { form, submit, submissionVersion } = submission()
    const consent = { accepted: true }
    await submit({ formModeStrategy: strategy, submissionVersion, documentTemplateHash: revision, signatureConsent: consent })
    expect(form.post).toHaveBeenCalledWith('/forms/pdf-backed/answer', expect.objectContaining({
      data: versioned({ document_template_hash: revision, signature_consent: consent }),
    }))
  })

  it.each([null, 'b'.repeat(64)])('blocks missing or stale review evidence: %s', async hash => {
    const { form, submit, submissionVersion } = submission()
    await expect(submit({ formModeStrategy: strategy, submissionVersion, documentTemplateHash: hash }))
      .rejects.toMatchObject({ code: 'document_template_changed' })
    expect(form.post).not.toHaveBeenCalled()
  })

  it('does not silently replace the reviewed hash with a newer form hash', async () => {
    const { form, config, submit, submissionVersion } = submission()
    config.value.document_template = { revision_hash: 'b'.repeat(64) }
    await expect(submit({ formModeStrategy: strategy, submissionVersion, documentTemplateHash: revision })).rejects.toBeTruthy()
    expect(form.post).not.toHaveBeenCalled()
  })

  it('leaves ordinary forms and no-network previews unchanged', async () => {
    const ordinary = submission(null)
    await ordinary.submit({ formModeStrategy: strategy, submissionVersion: ordinary.submissionVersion })
    expect(ordinary.form.post).toHaveBeenCalledWith('/forms/pdf-backed/answer', expect.objectContaining({
      data: versioned({}),
    }))
    const preview = submission()
    const response = await preview.submit({ formModeStrategy: { validation: { performActualSubmission: false } } })
    expect(response.data.mock).toBe(true)
    expect(preview.form.post).not.toHaveBeenCalled()
  })

  it('records observed document review separately from identity verification', () => {
    const ceremony = useSignatureCeremony()
    ceremony.record('document_loaded', { document_template_hash: revision, page: 2 })
    expect(ceremony.getAuditEvents()[0]).toMatchObject({
      type: 'document_loaded', meta: { document_template_hash: revision, page: 2 },
    })
    expect(ceremony.hasIdentity.value).toBe(false)
    expect(ceremony.hasConsent.value).toBe(false)
  })
})
