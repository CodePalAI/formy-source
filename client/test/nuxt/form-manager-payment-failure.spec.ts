// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, mount } from '@vue/test-utils'
import { defineComponent, h, reactive } from 'vue'
import { FormMode } from '../../lib/forms/FormModeStrategy'
import { useFormManager } from '../../lib/forms/composables/useFormManager'
import { publicSubmitFailureReason } from '../../lib/forms/reportPublicSubmitFailure.js'

enableAutoUnmount(afterEach)

const paymentMocks = vi.hoisted(() => ({
  processPayment: vi.fn(),
  submit: vi.fn(),
}))

vi.mock('~/composables/components/stripe/useStripeElements', () => ({
  createStripeElements: () => ({}),
}))
vi.mock('~/lib/forms/composables/useFormPayment', () => ({
  useFormPayment: () => ({ processPayment: paymentMocks.processPayment }),
}))
vi.mock('~/lib/forms/composables/useFormSubmission', () => ({
  useFormSubmission: () => ({ submit: paymentMocks.submit }),
}))

beforeEach(() => {
  vi.stubGlobal('useI18n', () => ({ t: (key: string) => key }))
  paymentMocks.processPayment.mockReset()
  paymentMocks.submit.mockReset().mockResolvedValue({ submission_id: 'saved' })
})
afterEach(() => vi.unstubAllGlobals())

async function mountManager() {
  const config = reactive({
    id: 7,
    workspace_id: 1,
    slug: 'paid-form',
    presentation_style: 'classic',
    properties: [
      { id: 'name', type: 'text', name: 'Name' },
      { id: 'pay', type: 'payment', name: 'Payment', required: true, amount: 100, currency: 'ils' },
    ],
  })
  let manager: ReturnType<typeof useFormManager> | undefined
  mount(defineComponent({
    setup() {
      manager = useFormManager(config, FormMode.PREVIEW)
      return () => h('div')
    },
  }))
  if (!manager) throw new Error('The form manager did not initialize')
  await manager.initialize({ eagerStructure: true })
  return manager
}

/**
 * Only a payment failure the respondent can fix may stay out of telemetry.
 * Marking every one of them expected hid a Stripe integration that never
 * loaded, which fails for every respondent in exactly the same way.
 */
describe('payment failures on the final submit', () => {
  it.each([
    ['stripe:card_error', true],
    ['stripe:validation_error', true],
    ['stripe:authentication_failure', true],
    ['card_details_required', true],
    ['card_name_required', true],
    ['card_email_required', true],
    ['not_ready', false],
    ['create_failed', false],
    ['confirm_failed', false],
    ['stripe:api_error', false],
    ['stripe:invalid_request_error', false],
    ['generic_error', false],
  ])('classifies %s (respondent can fix it: %s)', async (reason, expected) => {
    paymentMocks.processPayment.mockResolvedValue({ success: false, error: 'Payment failed', reason })
    const manager = await mountManager()

    const error = await manager.submit().catch((thrown: unknown) => thrown) as Error & Record<string, unknown>

    expect(error).toMatchObject({ code: 'payment_failed', reason, expected })
    expect(publicSubmitFailureReason(error)).toBe(expected ? null : `payment:${reason}`)
    expect(paymentMocks.submit).not.toHaveBeenCalled()
    expect(manager.state.isProcessing).toBe(false)
  })

  it('reports a failure that arrives without a reason rather than dropping it', async () => {
    paymentMocks.processPayment.mockResolvedValue({ success: false, error: 'Payment failed' })
    const manager = await mountManager()

    const error = await manager.submit().catch((thrown: unknown) => thrown)

    expect(publicSubmitFailureReason(error)).toBe('payment:unknown')
  })
})
