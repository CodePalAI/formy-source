import { toValue } from 'vue'
import { repeaterSubmissionOverrides } from '../repeater-submission.js'
import { confirmPublicSubmission, publicSubmissionPayload, SubmissionVersionError } from '../submission-revision.js'

/**
 * @fileoverview Composable for handling the final form submission process.
 */
export function useFormSubmission(formConfig, form, attribution = null) {

  /**
   * Prepares additional metadata for the submission payload.
   * Focuses only on metadata fields, not the form data itself.
   * @param {Object} options - Options containing completionTime, captchaToken, etc.
   * @returns {Object} Metadata to be included in the submission request.
   */
  const _prepareMetadata = (options = {}) => {
    const metadata = {}

    // Add completion time if provided
    if (options.completionTime !== undefined) {
      metadata.completion_time = options.completionTime
    }
    
    // Add captcha token if provided
    if (options.captchaToken) {
      metadata.captcha_token = options.captchaToken
    }
    
    // Add submission hash if provided (for partial submissions)
    if (options.submissionHash) {
      metadata.submission_hash = options.submissionHash
    }
    
    // Add submission ID if provided (for editable submissions)
    if (options.submissionId) {
      metadata.submission_id = options.submissionId
    }

    // Campaign attribution. Omitted entirely when empty so an organic
    // submission does not carry an empty object through validation.
    const trackingParameters = toValue(attribution)
    if (trackingParameters && Object.keys(trackingParameters).length > 0) {
      metadata.tracking_parameters = trackingParameters
    }

    // Secure electronic-signature evidence produced in the signer's browser:
    // the intent-to-sign consent record and the signing-journey audit trail.
    // The server validates/sanitises/hash-chains these and only persists them
    // for signed submissions, so it is safe to always forward what we have.
    if (options.signatureConsent) {
      metadata.signature_consent = options.signatureConsent
    }
    if (Array.isArray(options.signatureAuditTrail) && options.signatureAuditTrail.length > 0) {
      metadata.signature_audit_trail = options.signatureAuditTrail
    }
    if (options.signatureIdentity) {
      metadata.signature_identity = options.signatureIdentity
    }
    // A signature signed over a company stamp: its layers, beside the answer.
    if (options.signatureStamps && typeof options.signatureStamps === 'object'
      && Object.keys(options.signatureStamps).length > 0) {
      metadata.signature_stamps = options.signatureStamps
    }
    if (options.documentTemplateHash) {
      metadata.document_template_hash = options.documentTemplateHash
    }

    // Which seat in a bulk fill batch this response settles. Not an answer —
    // it never reaches the stored data — but it is what lets the batch stop
    // chasing someone who has already replied.
    if (options.bulkInviteToken) {
      metadata.bulk_invite_token = options.bulkInviteToken
    }
    // Which personal fill link this response answers (Formy for Fireberry and
    // the external API). Like the invite, never stored as an answer; the
    // server uses it to keep the sender's known and locked values.
    if (options.fillLinkToken) {
      metadata.fill_link_token = options.fillLinkToken
    }
    if (options.evidence) {
      metadata.evidence = options.evidence
    }

    return metadata
  }

  /**
   * Performs the form submission.
   * @param {Object} options - Submission options.
   * @param {Object} options.formModeStrategy - The strategy object.
   * @param {Number} [options.completionTime] - Form completion time in seconds.
   * @param {String} [options.captchaToken] - Captcha verification token.
   * @param {String} [options.submissionHash] - UUID identifier for partial submissions.
   * @param {String} [options.submissionId] - UUID identifier for editable submissions.
   * @returns {Promise<Object>} The response data from the submission endpoint.
   * @throws {Error} If submission fails.
   */
  const submit = async (options = {}) => {
    const target = toValue(form)
    const original = target.originalData
    const identity = [formConfig.value.id, formConfig.value.definition_revision, formConfig.value.slug]
    const isCurrent = () => (options.isCurrentInvocation?.() ?? true)
      && target === toValue(form) && original === target.originalData
      && identity.every((value, index) => value === [
        formConfig.value.id, formConfig.value.definition_revision, formConfig.value.slug,
      ][index])
    // Get the form slug from config
    const formSlug = formConfig.value.slug
    // Get the URL for form submission
    const url = `/forms/${formSlug}/answer`
    const metadata = _prepareMetadata(options)

    // Check if we should actually perform the submission based on mode strategy
    const formModeStrategy = options.formModeStrategy
    const shouldSubmit = formModeStrategy?.validation?.performActualSubmission !== false
    
    let response
    
    if (shouldSubmit) {
      const base = options.submissionVersion
      const data = publicSubmissionPayload(base, {
        ...repeaterSubmissionOverrides(toValue(formConfig), toValue(form).data()),
        ...metadata,
      })
      if (base.formId !== formConfig.value.id || base.formRevision !== formConfig.value.definition_revision
        || options.submissionId && options.submissionId !== base.submissionHash
        || options.submissionHash && options.submissionHash !== base.submissionHash) {
        throw new SubmissionVersionError('submission_version_conflict')
      }
      const documentTemplate = toValue(formConfig).document_template
      if (documentTemplate && (!options.documentTemplateHash || options.documentTemplateHash !== documentTemplate.revision_hash)) {
        // Not `expected`: the respondent is asked to review again, but a hash
        // that never matches would turn every signer away, so it is reported.
        throw Object.assign(new Error('The document must be reviewed again'), { code: 'document_template_changed' })
      }
      response = await toValue(form).post(url, { 
        data,
        retry: 0,
        shouldApplyResult: (result, error) => {
          if (!isCurrent()) return false
          if (error === null) confirmPublicSubmission(result, base)
          return true
        },
        ...(base.etag ? { headers: { 'If-Match': base.etag } } : {}),
      })
    } else {
      // Return a mock successful response when in preview/test mode
      response = {
        success: true,
        data: {
          message: 'Form preview submission (no actual submission performed)',
          mock: true
        }
      }
    }

    if (!isCurrent()) throw new SubmissionVersionError('submission_version_conflict')
    if (shouldSubmit) confirmPublicSubmission(response, options.submissionVersion)

    // Optionally reset form after successful submission based on strategy
    if (formModeStrategy?.submission?.resetAfterSubmit) {
      toValue(form).reset()
    }
    
    return response
  }

  // Expose the main submission function
  return {
    submit,
  }
}
