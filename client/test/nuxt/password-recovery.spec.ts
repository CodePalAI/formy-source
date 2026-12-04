import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { reactive } from 'vue'
import PasswordResetRequestForm from '~/components/pages/auth/components/PasswordResetRequestForm.vue'

const translations = {
  'auth.forgot_password.title_sent': 'בדקו את האימייל',
  'auth.forgot_password.generic_sent': 'אם קיים חשבון עם הכתובת שהזנתם, קישור לאיפוס הסיסמה יישלח אליו בדקות הקרובות.',
  'auth.forgot_password.resend': 'שליחה חוזרת',
  'auth.forgot_password.resend_in': 'אפשר לשלוח שוב בעוד {seconds} שניות',
  'auth.forgot_password.send_failed': 'לא הצלחנו לשלוח כרגע את הקישור.',
  'auth.forgot_password.email_label': 'אימייל',
  'auth.forgot_password.email_placeholder': 'כתובת האימייל שלכם',
  'auth.forgot_password.submit': 'איפוס סיסמה',
  'auth.forgot_password.back_to_login': 'חזרה להתחברות',
}

function mountRecovery(postImplementation: () => Promise<unknown>) {
  const post = vi.fn(postImplementation)
  vi.stubGlobal('useForm', (initial) => reactive({
    ...initial,
    busy: false,
    post,
  }))

  const wrapper = mount(PasswordResetRequestForm, {
    props: { initialEmail: 'user@example.co.il' },
    global: {
      stubs: {
        VForm: {
          template: '<form @submit="$emit(\'submit\', $event)"><slot /></form>',
          emits: ['submit'],
        },
        TextInput: {
          template: '<input :name="name" :value="form[name]" />',
          props: ['name', 'form'],
        },
        UButton: {
          template: '<button :disabled="disabled" @click="$emit(\'click\')">{{ label }}</button>',
          props: ['label', 'disabled', 'loading'],
          emits: ['click'],
        },
        UAlert: true,
        UIcon: true,
        NuxtLink: { template: '<a><slot /></a>' },
      },
    },
  })

  const mountedForm = wrapper.vm.form
  mountedForm.email = 'user@example.co.il'
  mountedForm.busy = false
  mountedForm.post = post

  return { wrapper, post }
}

describe('password recovery request', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.stubGlobal('useI18n', () => ({
      t: (key, params = {}) => (translations[key] || key)
        .replace('{seconds}', String(params.seconds ?? '')),
    }))
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('shows the generic sent state after a successful request', async () => {
    const { wrapper, post } = mountRecovery(() => Promise.resolve({ status: 'sent' }))

    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(post).toHaveBeenCalledWith('/password/email')
    expect(wrapper.text()).toContain(translations['auth.forgot_password.generic_sent'])
    expect(wrapper.text()).not.toContain('user@example.co.il')
    wrapper.unmount()
  })

  it('shows the same generic sent state when the account does not exist', async () => {
    const { wrapper } = mountRecovery(() => Promise.reject({
      data: { email: 'No account was found.' },
    }))

    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(wrapper.text()).toContain(translations['auth.forgot_password.generic_sent'])
    expect(wrapper.text()).not.toContain('לא הצלחנו לשלוח')
    wrapper.unmount()
  })

  it('disables resend during the cooldown and enables it after 30 seconds', async () => {
    const { wrapper } = mountRecovery(() => Promise.resolve({ status: 'sent' }))

    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(wrapper.get('button').attributes('disabled')).toBeDefined()
    expect(wrapper.get('button').text()).toContain('30')

    vi.advanceTimersByTime(30_000)
    await wrapper.vm.$nextTick()

    expect(wrapper.get('button').attributes('disabled')).toBeUndefined()
    wrapper.unmount()
  })
})