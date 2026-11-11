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
