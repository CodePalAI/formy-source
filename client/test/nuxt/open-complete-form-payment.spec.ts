// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { computed, reactive, ref } from 'vue'

/**
 * The public form hands a response that owes a payment to the payment step,
 * and only finishes it (the embedder's "submitted", the celebration, the
 * form's ending) once the server has verified the payment. The payment step
 * itself is covered in payment-status-panel.spec.ts; here it is a stand-in.
 */

enableAutoUnmount(afterEach)

const mocks = vi.hoisted(() => {
  const stub = (name: string, props: string[], template: string, emits: string[] = []) => ({ name, props, emits, template })
  return {
    submit: vi.fn(),
    restart: vi.fn(),
    completePaidSubmission: vi.fn(),
    renderer: {
      props: ['formManager', 'submissionError', 'submissionErrorAction'],
      emits: ['submit'],
      // OpenForm's order: what was sent wins over the alerts, and the
      // notices sit above an unsent form only.
      template: `<div>
        <slot v-if="$slots.notices && !formManager.state.isSubmitted" name="notices" />
        <div v-if="formManager.state.isSubmitted" data-testid="after-submit"><slot name="after-submit" /></div>
        <div v-else-if="$slots.alerts" data-testid="alerts"><slot name="alerts" /></div>
        <button v-else data-testid="send" @click="$emit('submit')">Send</button>
      </div>`,
    },
    panel: stub(
      'PaymentStatusPanel',
      ['form', 'slug', 'token', 'entry', 'payment', 'hint', 'newTab', 'framed'],
      '<div data-testid="payment-panel" :data-entry="entry" :data-token="token" :data-amount="payment?.amount_minor" />',
      ['paid', 'view', 'state'],
    ),
    banner: stub('PaymentResumeBanner', ['slug'], '<div data-testid="resume-banner" :data-slug="slug" />', ['resume']),
    redirect: stub('PaymentRedirectNotice', ['form', 'url', 'seconds'], '<div data-testid="payment-redirect" :data-url="url" />'),
    previewNote: stub('PaymentPreviewNote', ['amountMinor'], '<div data-testid="preview-note" :data-amount="amountMinor" />'),
    ribbon: stub('PaymentTestRibbon', [], '<div data-testid="test-ribbon" />'),
  }
})

const state = reactive({ isProcessing: false, isSubmitted: false })
const strategy = ref({ display: {}, admin: {}, validation: { performActualSubmission: true } })
const answers = { plan: 'בסיסי' }

const SLUG = 'ceramics'
// Repetitive on purpose: the public source archive's gitleaks scan reads a
// realistic-looking token assigned to TOKEN as a leaked key and blocks the deploy.
const TOKEN = 'pay_1111111111111111'
const RESUME_KEY = `formy:payment-resume:${SLUG}`

const paymentBlock = { id: 'pay', type: 'payment', provider: 'cardcom', amount_source: 'fixed', amount: '180' }

const form = {
  id: 1,
  slug: SLUG,
  title: 'סדנת קרמיקה',
  properties: [{ id: 'plan', type: 'text' }, paymentBlock],
  presentation_style: 'classic',
  payment_state: { test_mode: false },
}

vi.mock('~/lib/forms/composables/useFormManager', () => ({
  useFormManager: () => ({
    state,
    strategy,
    structure: ref(null),
    initialize: vi.fn().mockResolvedValue(undefined),
    updateConfig: vi.fn().mockResolvedValue(undefined),
    form: { data: () => answers },
    submittedAnswers: () => answers,
    config: ref({ id: 1, definition_revision: 'revision-1', properties: form.properties }),
    pendingSubmission: { versionIssue: ref(null) },
    canReviewAsNewResponse: computed(() => false),
    submit: mocks.submit,
    restart: mocks.restart,
    reviewAsNewResponse: vi.fn(),
    completePaidSubmission: mocks.completePaidSubmission,
  }),
}))

vi.mock('~/composables/useAlert', () => ({
  useAlert: () => ({ formValidationError: vi.fn(() => ({ id: 'x' })), remove: vi.fn(), confirm: vi.fn(), error: vi.fn() }),
}))

vi.mock('vue-i18n', async importOriginal => ({
  ...await importOriginal<typeof import('vue-i18n')>(),
  useI18n: () => ({ t: (key: string) => key, locale: ref('he') }),
}))

vi.mock('~/components/open/forms/OpenForm.vue', () => ({ default: { ...mocks.renderer, name: 'OpenForm' } }))
vi.mock('~/components/open/forms/OpenFormFocused.vue', () => ({ default: { ...mocks.renderer, name: 'OpenFormFocused' } }))
vi.mock('~/components/open/forms/payments/PaymentStatusPanel.vue', () => ({ default: mocks.panel }))
vi.mock('~/components/open/forms/payments/PaymentResumeBanner.vue', () => ({ default: mocks.banner }))
vi.mock('~/components/open/forms/payments/PaymentRedirectNotice.vue', () => ({ default: mocks.redirect }))
vi.mock('~/components/open/forms/payments/PaymentPreviewNote.vue', () => ({ default: mocks.previewNote }))
vi.mock('~/components/open/forms/payments/PaymentTestRibbon.vue', () => ({ default: mocks.ribbon }))

mockNuxtImport('useRoute', () => () => ({
  name: 'forms-slug',
  path: `/forms/${SLUG}`,
  fullPath: `/forms/${SLUG}`,
  query: {},
}))
mockNuxtImport('useFeatureFlag', () => () => false)
mockNuxtImport('useAuth', () => () => ({ user: () => ({ data: { value: null } }) }))

// @ts-expect-error SFC imports do not carry TypeScript declarations.
import OpenCompleteForm from '~/components/open/forms/OpenCompleteForm.vue'

const SuccessPage = {
  name: 'FormSuccessPage',
  props: ['form', 'endingText', 'submittedPdfUrl', 'autofocus', 'showIcon', 'submittedData', 'submissionId', 'offerNewResponse'],
  template: '<div data-testid="success-page" :data-ending="endingText" :data-autofocus="String(autofocus)" />',
}

const UButton = {
  name: 'UButton',
  inheritAttrs: false,
  emits: ['click'],
  template: '<button type="button" v-bind="$attrs" @click="$emit(\'click\', $event)"><slot /></button>',
}

const owed = {
  required: true,
  status: 'awaiting_payment',
  token: TOKEN,
  amount_minor: 18000,
  currency: 'ILS',
  max_installments: 3,
  product_name: 'סדנת קרמיקה',
  test_mode: false,
  resume_expires_at: '2099-10-27T12:00:00Z',
}

const paidView = {
  status: 'paid',
  can_pay: false,
  amount_minor: 18000,
  paid: { installments: 1, transaction_id: '987654' },
  ending: { submitted_text: '<p>תודה, נתראה בסדנה!</p>', redirect: false },
}

function mountForm(props: Record<string, unknown> = {}) {
  return mountSuspended(OpenCompleteForm, {
    attachTo: document.body,
    props: { form, ...props },
    global: {
      stubs: {
        VTransition: { template: '<div><slot /></div>' },
        FirstSubmissionModal: true,
        FormSuccessPage: SuccessPage,
        FormCleanings: true,
        FormMadeWithInvite: true,
        EvidenceCopyPanel: true,
        UAlert: true,
        UButton,
      },
    },
  })
}

type Wrapper = Awaited<ReturnType<typeof mountForm>>

function answerSubmit(result: Record<string, unknown>) {
  mocks.submit.mockImplementation(async () => {
    state.isSubmitted = true
    return result
  })
}

async function send(wrapper: Wrapper) {
  await wrapper.get('[data-testid="send"]').trigger('click')
  await flushPromises()
}

async function paymentPaid(wrapper: Wrapper, payload: Record<string, unknown>) {
  wrapper.findComponent({ name: 'PaymentStatusPanel' }).vm.$emit('paid', payload)
  await flushPromises()
}

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  vi.stubGlobal('useWorkingFormStore', () => ({ setStructureService: () => {} }))
  state.isProcessing = false
  state.isSubmitted = false
  strategy.value = { display: {}, admin: {}, validation: { performActualSubmission: true } }
  mocks.submit.mockReset()
  mocks.restart.mockReset().mockImplementation(async () => {
    state.isSubmitted = false
  })
  mocks.completePaidSubmission.mockReset()
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('a response that owes a payment', () => {
  it('goes on to the payment step, and its ending waits for the payment', async () => {
    answerSubmit({ submission_id: 'resp-1', submitted_text: '<p>תודה</p>', payment: owed })

    const wrapper = await mountForm()
    await send(wrapper)

    const panel = wrapper.get('[data-testid="payment-panel"]')
    expect(panel.attributes('data-entry')).toBe('submit')
    expect(panel.attributes('data-token')).toBe(TOKEN)
    expect(panel.attributes('data-amount')).toBe('18000')
    expect(wrapper.find('[data-testid="success-page"]').exists()).toBe(false)
    expect(wrapper.emitted('submitted')).toBeUndefined()
    expect(mocks.completePaidSubmission).not.toHaveBeenCalled()
    expect(wrapper.find('[data-testid="test-ribbon"]').exists()).toBe(false)
  })

  it('is finished once its payment is verified, and only then', async () => {
    answerSubmit({ submission_id: 'resp-1', payment: owed })

    const wrapper = await mountForm()
    await send(wrapper)
    await paymentPaid(wrapper, { view: paidView, fresh: true })

    expect(mocks.completePaidSubmission).toHaveBeenCalledExactlyOnceWith(paidView.ending)
    expect(wrapper.emitted('submitted')).toEqual([[true]])
    const ending = wrapper.get('[data-testid="success-page"]')
    expect(ending.attributes('data-ending')).toBe('<p>תודה, נתראה בסדנה!</p>')
    // The receipt above it keeps the focus.
    expect(ending.attributes('data-autofocus')).toBe('false')
    expect(wrapper.find('[data-testid="payment-panel"]').exists()).toBe(true)
  })

  it('is not finished a second time when a restored page finds it paid', async () => {
    answerSubmit({ submission_id: 'resp-1', payment: owed })

    const wrapper = await mountForm()
    await send(wrapper)
    await paymentPaid(wrapper, { view: paidView, fresh: false })

    expect(mocks.completePaidSubmission).not.toHaveBeenCalled()
    expect(wrapper.emitted('submitted')).toBeUndefined()
    expect(wrapper.find('[data-testid="success-page"]').exists()).toBe(true)
  })

  it('takes the payer to the form’s own address only after the receipt', async () => {
    answerSubmit({ submission_id: 'resp-1', payment: owed })

    const wrapper = await mountForm()
    await send(wrapper)
    await paymentPaid(wrapper, {
      view: { ...paidView, ending: { redirect: true, redirect_url: 'https://example.co.il/thanks' } },
      fresh: true,
    })

    expect(wrapper.get('[data-testid="payment-redirect"]').attributes('data-url')).toBe('https://example.co.il/thanks')
    expect(wrapper.find('[data-testid="success-page"]').exists()).toBe(false)
  })

  it('never redirects to an address that is not a web address', async () => {
    answerSubmit({ submission_id: 'resp-1', payment: owed })

    const wrapper = await mountForm()
    await send(wrapper)
    await paymentPaid(wrapper, {
      view: { ...paidView, ending: { redirect: true, redirect_url: 'javascript:alert(1)', submitted_text: '<p>תודה</p>' } },
      fresh: true,
    })

    expect(wrapper.find('[data-testid="payment-redirect"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="success-page"]').exists()).toBe(true)
  })

  it('warns that no card is charged when the payment goes to a test terminal', async () => {
    answerSubmit({ submission_id: 'resp-1', payment: { ...owed, test_mode: true } })

    const wrapper = await mountForm()
    expect(wrapper.find('[data-testid="test-ribbon"]').exists()).toBe(false)
    await send(wrapper)

    expect(wrapper.find('[data-testid="test-ribbon"]').exists()).toBe(true)
  })
})

describe('a response that owes nothing', () => {
  it('finishes on submit, as before', async () => {
    answerSubmit({ submission_id: 'resp-2', submitted_text: '<p>תודה</p>' })

    const wrapper = await mountForm()
    await send(wrapper)

    expect(wrapper.find('[data-testid="payment-panel"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="success-page"]').attributes('data-ending')).toBe('<p>תודה</p>')
    expect(wrapper.emitted('submitted')).toEqual([[true]])
    expect(wrapper.find('[data-testid="preview-note"]').exists()).toBe(false)
  })

  it('in a preview, says what the published form would charge', async () => {
    strategy.value = { display: {}, admin: {}, validation: { performActualSubmission: false } }
    answerSubmit({ submission_id: null })

    const wrapper = await mountForm()
    await send(wrapper)

    expect(wrapper.get('[data-testid="preview-note"]').attributes('data-amount')).toBe('18000')
    expect(wrapper.find('[data-testid="success-page"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="payment-panel"]').exists()).toBe(false)
  })
})

describe('a payment left unfinished on this device', () => {
  function leaveUnpaid() {
    localStorage.setItem(RESUME_KEY, JSON.stringify({ token: TOKEN, amountMinor: 18000, expiresAt: '2099-10-27T12:00:00Z' }))
  }

  const awaitingView = { status: 'awaiting_payment', can_pay: true, amount_minor: 18000 }

  it('is offered above the form', async () => {
    leaveUnpaid()

    const wrapper = await mountForm()
    await flushPromises()

    expect(wrapper.get('[data-testid="resume-banner"]').attributes('data-slug')).toBe(SLUG)
    expect(wrapper.find('[data-testid="send"]').exists()).toBe(true)
  })

  it('is not offered on a form with nothing left unfinished', async () => {
    const wrapper = await mountForm()
    await flushPromises()

    expect(wrapper.find('[data-testid="resume-banner"]').exists()).toBe(false)
  })

  it('is picked up in place, and counted once paid without sending again', async () => {
    leaveUnpaid()

    const wrapper = await mountForm()
    await flushPromises()
    wrapper.findComponent({ name: 'PaymentResumeBanner' }).vm.$emit('resume', { token: TOKEN, view: awaitingView })
    await flushPromises()

    const panel = wrapper.get('[data-testid="payment-panel"]')
    expect(panel.attributes('data-entry')).toBe('resume')
    expect(panel.attributes('data-token')).toBe(TOKEN)
    expect(wrapper.find('[data-testid="resume-banner"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="send"]').exists()).toBe(false)

    await paymentPaid(wrapper, { view: paidView, fresh: true })

    expect(mocks.submit).not.toHaveBeenCalled()
    // The response was finished where it was sent; only the conversion is
    // counted here.
    expect(mocks.completePaidSubmission).not.toHaveBeenCalled()
    expect(wrapper.emitted('submitted')).toEqual([[true]])
    expect(wrapper.get('[data-testid="success-page"]').attributes('data-ending')).toBe('<p>תודה, נתראה בסדנה!</p>')
  })

  it('can be left for the form', async () => {
    leaveUnpaid()

    const wrapper = await mountForm()
    await flushPromises()
    wrapper.findComponent({ name: 'PaymentResumeBanner' }).vm.$emit('resume', { token: TOKEN, view: awaitingView })
    await flushPromises()
    await wrapper.get('[data-testid="payment-resume-back"]').trigger('click')
    await flushPromises()

    expect(wrapper.find('[data-testid="payment-panel"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="send"]').exists()).toBe(true)
    // Still unpaid, so still offered.
    expect(wrapper.find('[data-testid="resume-banner"]').exists()).toBe(true)
  })

  it('is not offered in a preview', async () => {
    leaveUnpaid()

    const wrapper = await mountForm({ mode: 'test' })
    await flushPromises()

    expect(wrapper.find('[data-testid="resume-banner"]').exists()).toBe(false)
  })
})

describe('a form whose payments go to a test terminal', () => {
  it('says so before anything is filled in', async () => {
    const wrapper = await mountForm({ form: { ...form, payment_state: { test_mode: true } } })

    expect(wrapper.find('[data-testid="test-ribbon"]').exists()).toBe(true)
  })
})
