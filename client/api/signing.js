import { apiService } from './base'
import { formPathSegment, rejectingThrows } from '~/lib/forms/form-path-segment.js'
import { participantTokenSegment } from '~/lib/signing/participant-token.js'

/**
 * Endpoints reached from an email link by someone who has no account and has
 * never heard of us. Nothing here is authenticated; the token in the path is
 * the whole credential.
 */
export const signingApi = rejectingThrows({
  show: (token, options) => apiService.get(`/signing/${participantTokenSegment(token)}`, options),
  submit: (token, data) => apiService.post(`/signing/${participantTokenSegment(token)}/submit`, data),

  /**
   * Identity step-up, for steps the owner configured to demand one. No email
   * is sent in the request: the server uses the address already on the
   * participant row, so a caller cannot redirect the proof to themselves.
   */
  requestCode: (token) => apiService.post(`/signing/${participantTokenSegment(token)}/verify/request`),
  confirmCode: (token, code) => apiService.post(`/signing/${participantTokenSegment(token)}/verify/confirm`, { code }),

  /**
   * The owner's chain configuration. Replaced as a whole rather than patched
   * row by row: half a saved chain routes to the first manager and stops,
   * which is indistinguishable from a manager who has not replied.
   */
  /**
   * Owner controls over a chain already in flight. Without these the
   * dashboard is only a window: the owner watches a document sit with a
   * manager who has left the company and can do nothing about it.
   */
  flow: {
    remind: (formId, submissionId, data) =>
      apiService.post(`/open/forms/${formPathSegment(formId)}/signing-flow/${formPathSegment(submissionId)}/remind`, data, { retry: 0 }),
    cancel: (formId, submissionId, data) =>
      apiService.post(`/open/forms/${formPathSegment(formId)}/signing-flow/${formPathSegment(submissionId)}/cancel`, data, { retry: 0 }),
    resume: (formId, submissionId, data) =>
      apiService.post(`/open/forms/${formPathSegment(formId)}/signing-flow/${formPathSegment(submissionId)}/resume`, data, { retry: 0 }),
    reassign: (formId, submissionId, participantId, data) =>
      apiService.post(
        `/open/forms/${formPathSegment(formId)}/signing-flow/${formPathSegment(submissionId)}/participants/${formPathSegment(participantId)}/reassign`,
        data,
        { retry: 0 },
      ),
    /**
     * Every version of the document, as one zip: the response as submitted,
     * then the same document again after each person signed or approved it.
     * The final state alone is the version least useful in a dispute.
     */
    archive: (formId, submissionId) =>
      apiService.get(`/open/forms/${formPathSegment(formId)}/signing-flow/${formPathSegment(submissionId)}/archive`, {
        responseType: 'blob',
      }),
  },

  steps: {
    get: (formId, options) => apiService.get(`/open/forms/${formPathSegment(formId)}/signing-steps`, options),
    update: (formId, data) => apiService.put(`/open/forms/${formPathSegment(formId)}/signing-steps`, data, { retry: 0 }),
  },
})
