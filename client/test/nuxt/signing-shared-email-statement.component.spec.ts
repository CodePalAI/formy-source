// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import SigningPage from '../../pages/signing/[token].vue'
import hebrew from '../../i18n/lang/he.json'

/**
 * A signer whose link reached a mailbox other signers of the same document
 * also read.
 *
 * The link proves the mailbox was reached, not which of the people behind it
 * opened it, so each of them types their name and confirms they are signing
 * themselves. That is a statement, not a check: a name that differs from the
 * one the document was addressed to is recorded, never refused.
 */
const api = vi.hoisted(() => ({ show: vi.fn(), requestCode: vi.fn(), confirmCode: vi.fn(), submit: vi.fn() }))
vi.mock('~/api/signing', () => ({ signingApi: api }))
vi.mock('~/composables/useJourneyPageContext', () => ({ useJourneyPageContext: () => {} }))
mockNuxtImport('useRoute', () => () => ({ params: { token: 'aaaaaaaa.bbbbbbbb' } }))
mockNuxtImport('useOpnSeoMeta', () => () => {})
mockNuxtImport('onBeforeRouteLeave', () => () => {})

// Real Hebrew where it exists, so the card is asserted in the words signers
// read; anything else on the page falls back to its key.
const translate = (key: string, params: Record<string, unknown> = {}) => {
  const value = key.split('.').reduce<unknown>((node, part) =>
    node && typeof node === 'object' ? Reflect.get(node, part) : undefined, hebrew)
  if (typeof value !== 'string') return key
  return value.replace(/\{(\w+)\}/g, (_, name) => String(params[name] ?? `{${name}}`))
}
vi.stubGlobal('useI18n', () => ({ t: translate, locale: { value: 'he' }, setLocale: vi.fn() }))
vi.mock('vue-i18n', async original => ({
  ...await original<typeof import('vue-i18n')>(),
  useI18n: () => ({ t: translate, locale: { value: 'he' }, setLocale: vi.fn() }),
}))

const wrappers: ReturnType<typeof mount>[] = []
const sharedParticipant = {
  action: 'approve',
  locale: 'he',
  name: 'דנה כהן',
  requires_identity_verification: false,
  shared_email: true,
  identity_statement_required: true,
}
const showing = (participant: Record<string, unknown>) => ({
  state: 'actionable',
  participant,
  document: { form_title: 'הסכם שכירות', fields: [], answers: {} },
})

function render() {
  const wrapper = mount(SigningPage, {
    global: {
      mocks: { $t: translate },
      stubs: {
        Loader: true,
        VueSignaturePad: { template: '<div />', methods: { saveSignature: () => ({ isEmpty: true }), resizeCanvas: vi.fn() } },
        SigningDocumentFields: true,
        DocumentTemplatePreview: true,
        SigningNotice: { props: ['state'], template: '<div data-notice>{{ state }}</div>' },
        UFormField: { props: ['label'], template: '<div><span data-field-label>{{ label }}</span><slot /></div>' },
        UButton: { props: ['loading', 'block'], template: '<button><slot /></button>' },
        UInput: {
          props: ['modelValue', 'ui'],
          emits: ['update:modelValue'],
          template: '<input :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)">',
        },
        UTextarea: {
          props: ['modelValue'],
          emits: ['update:modelValue'],
          template: '<textarea data-comment :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)" />',
        },
        UCheckbox: {
          props: ['modelValue', 'label'],
          emits: ['update:modelValue'],
          template: '<label><input type="checkbox" :checked="modelValue" @change="$emit(\'update:modelValue\', $event.target.checked)"><span>{{ label }}</span></label>',
        },
        UIcon: true,
      },
    },
  })
  wrappers.push(wrapper)
  return wrapper
}

const fillStatement = async (wrapper: ReturnType<typeof mount>, name: string, declared = true) => {
  await wrapper.get('[data-testid="signing-statement-name"]').setValue(name)
  await wrapper.get('[data-testid="signing-statement-declared"] input').setValue(declared)
}

beforeEach(() => {
  useState('cookie-consent-height', () => 0).value = 0
  Object.values(api).forEach(mock => mock.mockReset())
  api.submit.mockResolvedValue({ flow_completed: false })
})
afterEach(() => wrappers.splice(0).forEach(wrapper => wrapper.unmount()))

describe('the signer name confirmation', () => {
  it('is not shown to a signer whose address nobody else on the document uses', async () => {
    api.show.mockResolvedValue(showing({ action: 'approve', locale: 'he', requires_identity_verification: false }))
    const wrapper = render()
    await flushPromises()
    expect(wrapper.find('[data-testid="signing-identity-statement"]').exists()).toBe(false)

    wrapper.vm.decide('approved')
    await flushPromises()
    expect(api.submit).toHaveBeenCalledTimes(1)
    expect(api.submit.mock.calls[0][1]).not.toHaveProperty('typed_name')
    expect(api.submit.mock.calls[0][1]).not.toHaveProperty('declared')
  })

  it('asks a signer who shares the mailbox for their name, in the agreed words', async () => {
    api.show.mockResolvedValue(showing(sharedParticipant))
    const wrapper = render()
    await flushPromises()
    const card = wrapper.get('[data-testid="signing-identity-statement"]')
    expect(card.get('h2').text()).toBe('אישור שם החותם')
    expect(card.attributes('aria-labelledby')).toBe(card.get('h2').attributes('id'))
    expect(card.text()).toContain('המסמך נשלח לכמה חותמים שמשתמשים באותה כתובת מייל. כדי לתעד מי חותם, הקלידו את שמכם המלא.')
    expect(card.text()).toContain('אני מאשר/ת שאני האדם ששמו הוקלד ושאני חותם/ת בעצמי')

    const expected = card.get('[data-testid="signing-statement-expected"]')
    expect(expected.text()).toContain('המסמך מיועד ל:')
    expect(expected.get('bdi').text()).toBe('דנה כהן')
  })

  it('leaves out the addressee line when the step has no name for the signer', async () => {
    api.show.mockResolvedValue(showing({ ...sharedParticipant, name: null }))
    const wrapper = render()
    await flushPromises()
    expect(wrapper.find('[data-testid="signing-identity-statement"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="signing-statement-expected"]').exists()).toBe(false)
  })

  it.each([
    ['no name', '', true],
    ['a name without the confirmation', 'דנה כהן', false],
    ['only spaces', '    ', true],
  ])('refuses a decision with %s, before anything is sent', async (_, name, declared) => {
    api.show.mockResolvedValue(showing(sharedParticipant))
    const wrapper = render()
    await flushPromises()
    await fillStatement(wrapper, name, declared)

    wrapper.vm.decide('approved')
    await flushPromises()
    expect(api.submit).not.toHaveBeenCalled()
    expect(wrapper.get('[role="alert"]').text()).toBe('כדי להמשיך, הקלידו את שמכם המלא וסמנו את האישור.')
  })

  it('refuses a one-letter name', async () => {
    api.show.mockResolvedValue(showing(sharedParticipant))
    const wrapper = render()
    await flushPromises()
    await fillStatement(wrapper, 'ד')

    wrapper.vm.decide('approved')
    await flushPromises()
    expect(api.submit).not.toHaveBeenCalled()
    expect(wrapper.get('[role="alert"]').text()).toBe('השם צריך להכיל בין 2 ל-191 תווים.')
  })

  it('sends the typed name, tidied, with the confirmation', async () => {
    api.show.mockResolvedValue(showing(sharedParticipant))
    const wrapper = render()
    await flushPromises()
    await fillStatement(wrapper, '  יוסי    כהן  ')

    wrapper.vm.decide('approved')
    await flushPromises()
    expect(api.submit).toHaveBeenCalledTimes(1)
    expect(api.submit.mock.calls[0][0]).toBe('aaaaaaaa.bbbbbbbb')
    expect(api.submit.mock.calls[0][1]).toMatchObject({ decision: 'approved', typed_name: 'יוסי כהן', declared: true })
  })

  // Who declined matters as much as who signed when several people read the
  // same mailbox, so a refusal carries the statement too.
  it('asks for the statement before a decline as well', async () => {
    api.show.mockResolvedValue(showing(sharedParticipant))
    const wrapper = render()
    await flushPromises()
    await wrapper.get('[data-comment]').setValue('הסכום לא נכון')

    wrapper.vm.decide('declined')
    await flushPromises()
    expect(api.submit).not.toHaveBeenCalled()

    await fillStatement(wrapper, 'דנה כהן')
    wrapper.vm.decide('declined')
    await flushPromises()
    expect(api.submit.mock.calls[0][1]).toMatchObject({ decision: 'declined', typed_name: 'דנה כהן', declared: true })
  })
})

describe('the code for a signer who shares the mailbox', () => {
  it('says the code goes to their phone when it does', async () => {
    api.show.mockResolvedValue(showing({ ...sharedParticipant, requires_identity_verification: true, code_by_phone: true }))
    api.requestCode.mockResolvedValue({ channel: 'sms', phone_hint: '••12', shared_mailbox: false })
    const wrapper = render()
    await flushPromises()
    expect(wrapper.text()).toContain('לפני החתימה נשלח קוד חד-פעמי ב-SMS לטלפון שלכם.')

    wrapper.vm.requestCode()
    await flushPromises()
    expect(wrapper.text()).toContain('שלחנו קוד ב-SMS למספר שמסתיים ב-••12. הזינו אותו כאן.')
    expect(wrapper.find('[data-testid="signing-verify-shared-mailbox"]').exists()).toBe(false)
  })

  it('says plainly that a code mailed to a shared mailbox does not show who is signing', async () => {
    api.show.mockResolvedValue(showing({ ...sharedParticipant, requires_identity_verification: true }))
    api.requestCode.mockResolvedValue({ channel: 'email', email_hint: 'f***@example.test', shared_mailbox: true })
    const wrapper = render()
    await flushPromises()
    expect(wrapper.text()).toContain('לפני החתימה נשלח קוד חד-פעמי לאותו ערוץ שבו קיבלתם את המסמך.')

    wrapper.vm.requestCode()
    await flushPromises()
    expect(wrapper.get('[data-testid="signing-verify-shared-mailbox"]').text())
      .toBe('הקוד מאמת גישה לתיבת מייל משותפת, לא מי חותם. השם שתקלידו הוא הצהרה שלכם, ולא אימות זהות.')
  })

  it('calls a confirmed code a confirmed code, not a verified identity', async () => {
    api.show.mockResolvedValue(showing({ ...sharedParticipant, requires_identity_verification: true }))
    api.confirmCode.mockResolvedValue({ verified: true })
    const wrapper = render()
    await flushPromises()
    await wrapper.get('input[autocomplete="one-time-code"]').setValue('123456')

    wrapper.vm.confirmCode()
    await flushPromises()
    expect(wrapper.text()).toContain('הקוד אומת')
    expect(wrapper.text()).not.toContain('הזהות אומתה')
  })
})
