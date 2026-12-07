// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { ref } from 'vue'
import { translateHe as translate } from '../support/i18n'

enableAutoUnmount(afterEach)

/**
 * The mobile number on the account settings page: when it shows, the notice
 * it is saved under (which decides whether a WhatsApp welcome may be sent),
 * and how the server's answers reach the person.
 */
const actions = vi.hoisted(() => ({
  savePhone: vi.fn(),
  invalidateUser: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
  confirm: vi.fn(),
}))
const user = ref<Record<string, unknown> | null>(null)
const flags = ref<Record<string, unknown>>({})

vi.mock('~/composables/query/useAuth', () => ({
  useAuth: () => ({ user: () => ({ data: user }), invalidateUser: actions.invalidateUser }),
}))
vi.mock('~/api/auth', () => ({ authApi: { user: { savePhone: actions.savePhone } } }))
vi.mock('~/composables/useAlert', () => ({ useAlert: () => actions }))
vi.mock('~/composables/useFeatureFlag', async () => {
  const { computed } = await import('vue')
  const read = (name: string, fallback: unknown) => (name in flags.value ? flags.value[name] : fallback)

  return {
    useFeatureFlag: (name: string, fallback: unknown = null) => read(name, fallback),
    useFeatureFlagRef: (name: string, fallback: unknown = null) => computed(() => read(name, fallback)),
  }
})

const AccountPhone = (await import('~/components/users/settings/AccountPhone.vue')).default

const global = {
  stubs: {
    UButton: {
      props: ['loading', 'disabled'],
      emits: ['click'],
      template: '<button :disabled="disabled || loading" @click="$emit(\'click\', $event)"><slot /></button>',
    },
  },
}
const mountPhone = () => mount(AccountPhone, { global })
const field = (wrapper: ReturnType<typeof mount>) => wrapper.get('input[name="phone"]')
const button = (wrapper: ReturnType<typeof mount>, text: string) =>
  wrapper.findAll('button').find((candidate) => candidate.text() === text)

const preview = { first_name: 'דנה', topic: 'יוצרים טופס עם AI ומשנים אותו בשיחה', poster_url: null }
const welcomeNotice = 'נשלח לכם לוואטסאפ סרטון הדרכה קצר מ-Formy. בלי ספאם, ואפשר להפסיק בכל רגע בתשובה "הסר".'
const welcomeSmsNotice = 'נשלח לכם לוואטסאפ סרטון הדרכה קצר מ-Formy (או ב-SMS, אם אין לכם וואטסאפ). בלי ספאם, ואפשר להפסיק בכל רגע בתשובה "הסר".'
const contactNotice = 'נשתמש במספר כדי לזהות אתכם כשתפנו לתמיכה, ואם יהיה צורך, כדי ליצור איתכם קשר לגבי החשבון. בלי ספאם.'

beforeEach(() => {
  vi.stubGlobal('useI18n', () => ({ t: translate, locale: ref('he') }))
  for (const action of Object.values(actions)) action.mockReset()
  actions.confirm.mockImplementation((_message: string, accept: () => void) => accept())
  flags.value = { 'auth.registration_phone': 'required', 'auth.whatsapp_welcome': true }
  user.value = { id: 1, name: 'דנה כהן', phone: null, phone_display: null, whatsapp_welcome_preview: preview }
  actions.savePhone.mockImplementation((phone: string | null) => Promise.resolve({
    ...user.value,
    phone: phone ? '+972522345678' : null,
    phone_display: phone ? '052-234-5678' : null,
  }))
})
afterEach(() => vi.unstubAllGlobals())

describe('account phone settings', () => {
  it('stays hidden while sign-up does not ask for a number and the account has none', () => {
    flags.value = { 'auth.registration_phone': 'off', 'auth.whatsapp_welcome': false }

    expect(mountPhone().find('input[name="phone"]').exists()).toBe(false)
  })

  it('gives a first number under the welcome notice while the welcome is live', async () => {
    const wrapper = mountPhone()
    expect(wrapper.text()).toContain(welcomeNotice)
    expect(field(wrapper).attributes()).toMatchObject({
      type: 'tel', inputmode: 'tel', autocomplete: 'tel', dir: 'ltr', enterkeyhint: 'done',
    })

    await field(wrapper).setValue('052-234-5678')
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(actions.savePhone).toHaveBeenCalledWith('+972522345678', 'welcome_v1')
    expect(actions.invalidateUser).toHaveBeenCalledOnce()
    expect(actions.success).toHaveBeenCalledWith('המספר נשמר.')
    expect((field(wrapper).element as HTMLInputElement).value).toBe('052-234-5678')
  })

  it('gives a first number under the notice that names SMS while the fallback is on', async () => {
    flags.value = { 'auth.registration_phone': 'required', 'auth.whatsapp_welcome': true, 'auth.welcome_sms_fallback': true }
    const wrapper = mountPhone()
    expect(wrapper.text()).toContain(welcomeSmsNotice)

    await field(wrapper).setValue('052-234-5678')
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(actions.savePhone).toHaveBeenCalledWith('+972522345678', 'welcome_v2')
  })

  it('changes an existing number under the contact notice, since it earns no second welcome', async () => {
    user.value = { ...user.value, phone: '+972522345678', phone_display: '052-234-5678' }
    const wrapper = mountPhone()
    expect(wrapper.text()).toContain(contactNotice)

    await field(wrapper).setValue('053-234-5678')
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(actions.savePhone).toHaveBeenCalledWith('+972532345678', 'contact_v1')
  })

  it('uses the contact notice when no welcome would be sent', () => {
    user.value = { ...user.value, whatsapp_welcome_preview: null }

    expect(mountPhone().text()).toContain(contactNotice)
  })

  it('shows the server\'s own message on the field', async () => {
    actions.savePhone.mockRejectedValue({
      status: 422,
      data: { errors: { phone: ['זה נראה כמו מספר קווי. כדי לקבל את הסרטון בוואטסאפ צריך מספר נייד.'] } },
    })
    const wrapper = mountPhone()

    await field(wrapper).setValue('02-123-4567')
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(wrapper.get('[role="alert"]').text()).toBe('זה נראה כמו מספר קווי. כדי לקבל את הסרטון בוואטסאפ צריך מספר נייד.')
    expect(field(wrapper).attributes('aria-invalid')).toBe('true')
    expect(actions.success).not.toHaveBeenCalled()
  })

  it('names a malformed number on the field without sending it', async () => {
    const wrapper = mountPhone()

    await field(wrapper).setValue('12')
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(actions.savePhone).not.toHaveBeenCalled()
    expect(wrapper.get('[role="alert"]').text()).toBe('המספר לא נראה תקין. נסו בפורמט 050-123-4567.')
  })

  it('says to wait when the number was tried too often', async () => {
    actions.savePhone.mockRejectedValue({ status: 429, data: { message: 'Too Many Attempts.' } })
    const wrapper = mountPhone()

    await field(wrapper).setValue('052-234-5678')
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(wrapper.get('[role="alert"]').text()).toBe('יותר מדי ניסיונות. נסו שוב בעוד דקה.')
  })

  it('cannot remove the number while sign-up requires one', () => {
    user.value = { ...user.value, phone: '+972522345678', phone_display: '052-234-5678' }
    const wrapper = mountPhone()

    expect(button(wrapper, 'הסרת המספר')).toBeUndefined()
    expect(wrapper.text()).toContain('לחשבון צריך מספר נייד, אז אפשר להחליף אותו אבל לא להסיר.')
  })

  it('removes the number after confirming when sign-up does not require one', async () => {
    flags.value = { 'auth.registration_phone': 'optional', 'auth.whatsapp_welcome': true }
    user.value = { ...user.value, phone: '+972522345678', phone_display: '052-234-5678' }
    const wrapper = mountPhone()

    await button(wrapper, 'הסרת המספר')!.trigger('click')
    await flushPromises()

    expect(actions.confirm).toHaveBeenCalledWith('להסיר את המספר מהחשבון?', expect.any(Function))
    expect(actions.savePhone).toHaveBeenCalledWith(null, 'contact_v1')
    expect(actions.success).toHaveBeenCalledWith('המספר הוסר.')
  })
})
