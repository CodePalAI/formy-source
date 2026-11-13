// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount, type VueWrapper } from '@vue/test-utils'
import { defineComponent, h } from 'vue'
import { cloneDeep as lodashCloneDeep } from 'lodash'
import { FormMode } from '../../lib/forms/FormModeStrategy'
import { useFormManager } from '../../lib/forms/composables/useFormManager'
import parity from '../fixtures/logic-hidden-parity.json'

const mocks = vi.hoisted(() => ({
  submit: vi.fn(),
  validationFailure: vi.fn(),
}))

vi.mock('~/composables/components/stripe/useStripeElements', () => ({
  createStripeElements: () => ({}),
}))
vi.mock('~/lib/forms/composables/useFormSubmission', () => ({
  useFormSubmission: () => ({ submit: mocks.submit }),
}))
vi.mock('~/lib/forms/composables/useFormValidation', () => ({
  useFormValidation: () => ({
    filterValidatableFields: () => [],
    onValidationFailure: mocks.validationFailure,
  }),
}))
vi.mock('~/lib/forms/composables/useFormTimer', () => ({
  useFormTimer: () => ({
    start: vi.fn(),
    stop: vi.fn(),
    reset: vi.fn(),
    getCompletionTime: () => 12,
  }),
}))

const PARENT_ORIGIN = 'https://embedder.example.test'
const parentPost = vi.fn()
const wrappers: VueWrapper[] = []
let parentDescriptor: PropertyDescriptor | undefined
let originalUrl: string
let localPost: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  vi.stubGlobal('useI18n', () => ({ t: (key: string) => key }))
  mocks.submit.mockReset().mockResolvedValue({ submission_id: 'saved' })
  mocks.validationFailure.mockReset()
  parentPost.mockReset()
  originalUrl = window.location.href
  window.history.replaceState({}, '', `/forms/clone-contract?_sdkParentOrigin=${encodeURIComponent(PARENT_ORIGIN)}`)
  parentDescriptor = Object.getOwnPropertyDescriptor(window, 'parent')
  Object.defineProperty(window, 'parent', {
    configurable: true,
    value: { postMessage: parentPost, location: { origin: PARENT_ORIGIN } },
  })
  localPost = vi.spyOn(window, 'postMessage').mockImplementation(() => {})
})

afterEach(() => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount())
  if (parentDescriptor) Object.defineProperty(window, 'parent', parentDescriptor)
  window.history.replaceState({}, '', originalUrl)
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function mountManager(answers: Record<string, unknown>, properties: Record<string, unknown>[] = [], mode = FormMode.PREVIEW) {
  let manager: ReturnType<typeof useFormManager> | undefined
  wrappers.push(mount(defineComponent({
    setup() {
      manager = useFormManager({
        id: 42,
        slug: 'clone-contract',
        properties,
      }, mode)
      return () => h('div')
    },
  })))
  if (!manager) throw new Error('The form manager did not initialize')
  const initializedManager = manager
  return manager.initialize({ eagerStructure: true, skipUrlParams: true, skipPendingSubmission: true })
    .then(() => {
      initializedManager.form.resetAndFill(answers)
      return initializedManager
    })
}

describe('form manager submission message snapshots', () => {
  it('posts an isolated snapshot to the parent and current window without changing form data', async () => {
    const answers = {
      name: 'דנה',
      count: 0,
      enabled: false,
      empty: null,
      rows: [{ address: { city: 'חיפה' }, choices: ['One', 'Two'] }],
      appointment: new Date('2026-09-15T06:00:00.000Z'),
    }
    const manager = await mountManager(answers)
    const data = manager.form.data()
    const expected = lodashCloneDeep({
      type: 'form-submitted',
      form: { slug: 'clone-contract', id: 42, redirect_target_url: null },
      submission_data: data,
      completion_time: 12,
    })

    await expect(manager.submit()).resolves.toEqual({ submission_id: 'saved' })

    expect(mocks.submit).toHaveBeenCalledTimes(1)
    expect(mocks.submit).toHaveBeenCalledWith({
      formModeStrategy: manager.strategy.value,
      completionTime: 12,
      submissionHash: null,
      isCurrentInvocation: expect.any(Function),
    })
    expect(parentPost).toHaveBeenCalledExactlyOnceWith(expected, PARENT_ORIGIN)
    expect(localPost).toHaveBeenCalledExactlyOnceWith(expected, window.location.origin)
    expect(mocks.validationFailure).not.toHaveBeenCalled()
    const payload = parentPost.mock.calls[0][0]
    expect(localPost.mock.calls[0][0]).toBe(payload)
    expect(payload.submission_data).not.toBe(data)
    expect(payload.submission_data.rows).not.toBe(data.rows)
    expect(payload.submission_data.rows[0]).not.toBe(data.rows[0])
    expect(payload.submission_data.rows[0].choices).not.toBe(data.rows[0].choices)
    expect(payload.submission_data.appointment).not.toBe(data.appointment)
    expect(manager.form.data()).toEqual(answers)
    expect(manager.form.originalData).toEqual(answers)

    payload.submission_data.rows[0].address.city = 'תל אביב'
    payload.submission_data.rows[0].choices.push('Three')
    payload.submission_data.appointment.setUTCFullYear(2030)
    expect(manager.form.data()).toEqual(answers)
    expect(manager.form.originalData).toEqual(answers)
    expect(answers.rows[0].address.city).toBe('חיפה')
    expect(answers.appointment.toISOString()).toBe('2026-09-15T06:00:00.000Z')

    manager.form.name = 'Updated draft'
    expect(payload.submission_data.name).toBe('דנה')
  })

  it('preserves shared and cyclic answers inside the posted copy', async () => {
    const shared: { label: string; self?: unknown } = { label: 'Shared answer' }
    shared.self = shared
    const rows: unknown[] = [shared]
    rows.push(rows)
    const manager = await mountManager({ first: shared, second: shared, rows })

    await manager.submit()

    const payload = parentPost.mock.calls[0][0]
    const copy = payload.submission_data
    expect(copy).toEqual(lodashCloneDeep(manager.form.data()))
    expect(copy.first).not.toBe(manager.form.first)
    expect(copy.first).not.toBe(shared)
    expect(copy.first).toBe(copy.second)
    expect(copy.first.self).toBe(copy.first)
    expect(copy.rows[0]).toBe(copy.first)
    expect(copy.rows[1]).toBe(copy.rows)
    expect(copy.rows).not.toBe(manager.form.rows)
    expect(localPost.mock.calls[0][0]).toBe(payload)

    copy.first.label = 'Changed copy'
    expect(manager.form.first.label).toBe('Shared answer')
    expect(manager.form.originalData.first.label).toBe('Shared answer')
    expect(shared.label).toBe('Shared answer')
  })

  it('keeps upload bytes attached while isolating posted metadata from the draft', async () => {
    const file = new File(['receipt bytes'], 'receipt.txt', { type: 'text/plain' })
    const blob = new Blob(['preview bytes'], { type: 'text/plain' })
    const metadata = { name: file.name, fileKey: 'test-only-receipt', size: file.size, file }
    const manager = await mountManager({ uploads: [metadata], attachment: file, preview: blob })

    await manager.submit()

    const payload = parentPost.mock.calls[0][0]
    expect(payload.submission_data).toEqual(lodashCloneDeep(manager.form.data()))
    expect(payload.submission_data.uploads).not.toBe(manager.form.uploads)
    expect(payload.submission_data.uploads[0]).not.toBe(manager.form.uploads[0])
    expect(payload.submission_data.uploads[0].file).toBe(file)
    expect(payload.submission_data.attachment).toBe(file)
    expect(payload.submission_data.preview).toBe(blob)
    expect(localPost.mock.calls[0][0]).toBe(payload)

    payload.submission_data.uploads[0].name = 'renamed.txt'
    expect(manager.form.uploads[0].name).toBe('receipt.txt')
    expect(manager.form.originalData.uploads[0].name).toBe('receipt.txt')
    expect(metadata.name).toBe('receipt.txt')
  })

  it('posts the response without the answers the respondent\'s choices hid', async () => {
    const carIs = (value: string) => ({
      operatorIdentifier: 'and',
      children: [{ identifier: 'car', value: { operator: 'equals', property_meta: { id: 'car', type: 'select' }, value } }],
    })
    const manager = await mountManager({ car: 'לא', plate: '12-345-67', model: 'Mazda 3', utm: 'newsletter' }, [
      { id: 'car', name: 'רכב', type: 'select', hidden: false, select: { options: [{ id: 'car-yes', name: 'כן' }, { id: 'car-no', name: 'לא' }] } },
      { id: 'plate', name: 'מספר רישוי', type: 'text', hidden: true, logic: { conditions: carIs('כן'), actions: ['show-block'] } },
      { id: 'model', name: 'דגם', type: 'text', hidden: false, logic: { conditions: carIs('לא'), actions: ['hide-block'] } },
      { id: 'utm', name: 'מקור', type: 'text', hidden: true },
    ])

    await manager.submit()

    const posted = parentPost.mock.calls[0][0].submission_data
    expect(posted).toMatchObject({ car: 'לא', utm: 'newsletter' })
    expect(posted).not.toHaveProperty('plate')
    expect(posted).not.toHaveProperty('model')
    // The request is whole: the server evaluates the rules on what the
    // respondent saw, then drops the same answers.
    expect(manager.form.data()).toMatchObject({ plate: '12-345-67', model: 'Mazda 3' })
  })

  it('shows and posts only what the respondent\'s route kept, totals included', async () => {
    const [, , dropped] = parity.counted.cases
    const manager = await mountManager(dropped.answers, parity.counted.properties)

    // The quantity the respondent hid counts for nothing in the total they
    // see, and the smaller total skips the gift page...
    expect(manager.computedValues.value).toEqual(dropped.computed)

    await manager.submit()

    // ...so neither reaches the copy the embedding page receives.
    const posted = parentPost.mock.calls[0][0].submission_data
    expect(posted).toMatchObject(dropped.stored)
    expect(posted).not.toHaveProperty('qty')
    expect(posted).not.toHaveProperty('gift')
    expect(manager.form.data()).toMatchObject({ qty: 3, gift: 'ספל' })
  })

  it('counts every answer while the owner edits a response', async () => {
    const [, , dropped] = parity.counted.cases
    const manager = await mountManager(dropped.answers, parity.counted.properties, FormMode.EDIT)

    expect(manager.computedValues.value).toEqual({ total: 80 })
    expect(manager.submittedAnswers()).toMatchObject({ qty: 3, gift: 'ספל' })
  })

  it('does not post a success payload when submission fails', async () => {
    mocks.submit.mockRejectedValueOnce(new Error('Submission failed'))
    const manager = await mountManager({ name: 'דנה' })

    await expect(manager.submit()).rejects.toThrow('Submission failed')

    expect(parentPost).not.toHaveBeenCalled()
    expect(localPost).not.toHaveBeenCalled()
    expect(manager.form.name).toBe('דנה')
    expect(manager.state.isSubmitted).toBe(false)
    expect(manager.state.isSubmitting).toBe(false)
  })
})
