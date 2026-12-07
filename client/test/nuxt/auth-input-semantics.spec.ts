import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { ref } from 'vue'
import TextInput from '~/components/forms/core/TextInput.vue'
import AuthPasswordInput from '~/components/pages/auth/components/AuthPasswordInput.vue'
import PasswordStrengthIndicator from '~/components/pages/auth/PasswordStrengthIndicator.vue'
import InputWrapper from '~/components/forms/core/components/InputWrapper.vue'
import InputHelp from '~/components/forms/core/components/InputHelp.vue'
import InputLabel from '~/components/forms/core/components/InputLabel.vue'
import HasError from '~/components/forms/core/validation/HasError.vue'
import VCheckbox from '~/components/forms/core/components/VCheckbox.vue'

const mountGlobals = {
  components: {
    InputWrapper,
    InputHelp,
    InputLabel,
    HasError,
  },
  stubs: {
    VTransition: { template: '<div><slot /></div>' },
    BlockMediaLayout: true,
    Icon: true,
    UIcon: true,
  },
}

function createForm(field: string, errorMessage: string | null = null) {
  return {
    [field]: '',
    errors: {
      has: vi.fn((name: string) => name === field && Boolean(errorMessage)),
      any: vi.fn(() => Boolean(errorMessage)),
      all: vi.fn(() => errorMessage ? { [field]: errorMessage } : {}),
      get: vi.fn((name: string) => name === field ? errorMessage : null),
      clear: vi.fn(),
    },
  }
}

describe('auth input semantics', () => {
  beforeEach(() => {
    vi.stubGlobal('useI18n', () => ({
      locale: ref('he'),
      t: (key: string) => ({
        'auth.password.show': 'הצגת סיסמה',
        'auth.password.hide': 'הסתרת סיסמה',
        'auth.register.password_strength': 'חוזק הסיסמה',
        'auth.register.password_rules.length': 'לפחות 8 תווים',
        'auth.register.password_rules.letter': 'אות באנגלית',
        'auth.register.password_rules.number': 'ספרה',
        'auth.register.password_rules.special': 'תו מיוחד',
        'auth.register.password_strength_levels.very_weak': 'חלשה מאוד',
        'auth.register.password_strength_levels.weak': 'חלשה',
        'auth.register.password_strength_levels.fair': 'בינונית',
        'auth.register.password_strength_levels.good': 'טובה',
        'auth.register.password_strength_levels.strong': 'חזקה',
      })[key] || key,
    }))
    vi.stubGlobal('useRuntimeConfig', () => ({
      public: { defaultDirection: 'rtl' },
    }))
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('exposes email purpose and associates help and validation text', () => {
    const form = createForm('email', 'כתובת האימייל אינה תקינה.')
    const wrapper = mount(TextInput, {
      props: {
        name: 'email',
        form,
        label: 'אימייל',
        help: 'הכתובת שמשמשת את החשבון.',
        nativeType: 'email',
        autocomplete: 'username',
        inputmode: 'email',
        autocapitalize: 'none',
        spellcheck: false,
        dir: 'ltr',
      },
      global: mountGlobals,
    })

    const input = wrapper.get('input')
    expect(input.attributes()).toMatchObject({
      type: 'email',
      autocomplete: 'username',
      inputmode: 'email',
      autocapitalize: 'none',
      spellcheck: 'false',
      dir: 'ltr',
      'aria-invalid': 'true',
      'aria-describedby': 'email-help email-error',
    })
    expect(wrapper.get('#email-help').text()).toContain('הכתובת שמשמשת את החשבון.')
    expect(wrapper.get('#email-error').attributes()).toMatchObject({
      role: 'alert',
      'aria-live': 'polite',
    })
  })

  it('toggles password visibility without submitting the form', async () => {
    const form = createForm('password')
    const wrapper = mount(AuthPasswordInput, {
      attrs: {
        name: 'password',
        form,
        label: 'סיסמה',
        autocomplete: 'current-password',
      },
      global: mountGlobals,
    })

    const input = wrapper.get('input')
    const toggle = wrapper.get('button')
    expect(input.attributes('type')).toBe('password')
    expect(input.attributes('autocomplete')).toBe('current-password')
    expect(toggle.attributes()).toMatchObject({
      type: 'button',
      'aria-pressed': 'false',
    })

    await toggle.trigger('click')

    expect(wrapper.get('input').attributes('type')).toBe('text')
    expect(wrapper.get('button').attributes('aria-pressed')).toBe('true')
  })

  it('reports a fully valid password as strong and complete', () => {
    const wrapper = mount(PasswordStrengthIndicator, {
      props: { password: 'Abcd@1234' },
      global: {
        stubs: { UIcon: true },
      },
    })

    const progress = wrapper.get('[role="progressbar"]')
    expect(progress.attributes('aria-valuenow')).toBe('100')
    expect(wrapper.text()).toContain('חזקה')
    expect(wrapper.findAll('li')).toHaveLength(4)
  })

  it('exposes required checkbox semantics to the browser', () => {
    const wrapper = mount(VCheckbox, {
      props: {
        name: 'agree_terms',
        required: true,
      },
    })

    expect(wrapper.get('input').attributes()).toMatchObject({
      name: 'agree_terms',
      required: '',
      type: 'checkbox',
    })
  })
})
describe('auth phone field', () => {
  beforeEach(() => {
    vi.stubGlobal('useI18n', () => ({
      locale: ref('he'),
      t: (key: string) => key,
    }))
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('is a mobile-friendly, left-to-right telephone field tied to its notice', async () => {
    const { default: AuthPhoneField } = await import('~/components/pages/auth/components/AuthPhoneField.vue')
    const wrapper = mount(AuthPhoneField, {
      props: { required: true, notice: 'נשתמש במספר כדי לזהות אתכם.', id: 'phone' },
    })

    const input = wrapper.get('input')
    expect(input.attributes()).toMatchObject({
      type: 'tel',
      inputmode: 'tel',
      autocomplete: 'tel',
      dir: 'ltr',
      enterkeyhint: 'done',
      name: 'phone',
      required: '',
      'aria-describedby': 'phone-notice',
    })
    expect(wrapper.get('label').attributes('for')).toBe('phone')
    expect(wrapper.get('#phone-notice').text()).toBe('נשתמש במספר כדי לזהות אתכם.')
  })

  it('formats as typed, emits E.164, and checks the format on blur only', async () => {
    const { default: AuthPhoneField } = await import('~/components/pages/auth/components/AuthPhoneField.vue')
    const wrapper = mount(AuthPhoneField, { props: { required: true, id: 'phone' } })
    const input = wrapper.get('input')

    await input.setValue('0547182290')
    expect((input.element as HTMLInputElement).value).toBe('054-718-2290')
    expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual(['+972547182290'])
    expect(wrapper.find('[role="alert"]').exists()).toBe(false)

    await input.setValue('12345')
    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
    await input.trigger('blur')
    expect(wrapper.get('[role="alert"]').text()).toBe('auth.phone.errors.invalid')
    expect(input.attributes('aria-invalid')).toBe('true')
    expect(input.attributes('aria-describedby')).toBe('phone-error')
  })

  it('asks for a number on submit only when it is required', async () => {
    const { default: AuthPhoneField } = await import('~/components/pages/auth/components/AuthPhoneField.vue')
    const required = mount(AuthPhoneField, { props: { required: true, id: 'phone' } })
    const optional = mount(AuthPhoneField, { props: { required: false, id: 'phone2' } })

    expect((required.vm as unknown as { validate: () => boolean }).validate()).toBe(false)
    await required.vm.$nextTick()
    expect(required.get('[role="alert"]').text()).toBe('auth.phone.errors.required')
    expect((optional.vm as unknown as { validate: () => boolean }).validate()).toBe(true)
    expect(optional.text()).toContain('auth.phone.optional')
  })

  it('shows the server\'s own reason from the form errors', async () => {
    const { default: AuthPhoneField } = await import('~/components/pages/auth/components/AuthPhoneField.vue')
    const form = createForm('phone', 'זה נראה כמו מספר קווי.')
    const wrapper = mount(AuthPhoneField, { props: { form, id: 'phone' } })

    expect(wrapper.get('[role="alert"]').text()).toBe('זה נראה כמו מספר קווי.')
  })
})
