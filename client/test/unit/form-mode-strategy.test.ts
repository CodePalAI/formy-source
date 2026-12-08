import { describe, expect, it } from 'vitest'
import { FormMode, createFormModeStrategy } from '../../lib/forms/FormModeStrategy'

/**
 * Only a mode that really submits validates anything: each page on Next
 * (precognition), and the last page when the server receives the response.
 * The template sample, the test fill and the marketing demo validate nothing
 * by design; a respondent can click through them without being stopped.
 */
describe('form mode validation', () => {
  it.each([
    [FormMode.LIVE, true],
    [FormMode.EDIT, true],
    [FormMode.TEST, false],
    [FormMode.TEMPLATE, false],
    [FormMode.DEMO, false],
    [FormMode.PREVIEW, false],
    [FormMode.PREFILL, false],
    [FormMode.READ_ONLY, false],
  ])('%s validates and submits: %s', (mode, live) => {
    expect(createFormModeStrategy(mode).validation).toEqual({
      validateOnNextPage: live,
      performActualSubmission: live,
    })
  })
})

/**
 * Only the share page's prefill tool leaves signature, file and payment
 * fields for the person the link is sent to: the owner must never be able to
 * sign on their behalf there.
 */
describe('fields left for the recipient', () => {
  it.each([
    [FormMode.LIVE, false],
    [FormMode.EDIT, false],
    [FormMode.TEST, false],
    [FormMode.TEMPLATE, false],
    [FormMode.DEMO, false],
    [FormMode.PREVIEW, false],
    [FormMode.PREFILL, true],
    [FormMode.READ_ONLY, false],
  ])('%s leaves recipient-only fields: %s', (mode, leaves) => {
    expect(createFormModeStrategy(mode).display.leaveRecipientOnlyFields).toBe(leaves)
  })
})
