// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, mount } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { ref } from 'vue'
import { translateHe as translate } from '../support/i18n'

enableAutoUnmount(afterEach)

const actions = vi.hoisted(() => ({
  resend: vi.fn(),
  openUserSettings: vi.fn(),
}))

const user = ref<Record<string, unknown> | null>({
  id: 1,
  name: 'Hila',
  email: 'hila.dadush222@gmail.com',
  email_verified_at: null,
})
const resending = ref(false)
const canResend = ref(true)
const isRateLimited = ref(false)
const countdownLabel = ref('00:30')

vi.mock('~/composables/query/useAuth', () => ({
  useAuth: () => ({ user: () => ({ data: user }) }),
}))

mockNuxtImport('useEmailVerificationResend', () => () => ({
  resend: actions.resend,
  resending,
  canResend,
  isRateLimited,
  countdownLabel,
}))

mockNuxtImport('useAppModals', () => () => ({
  openUserSettings: actions.openUserSettings,
}))

const Banner = (await import('~/components/dashboard/EmailVerificationBanner.vue')).default

const global = {
  mocks: { $t: translate },
  stubs: {
    UButton: {
      props: ['label', 'loading', 'disabled', 'variant'],
      emits: ['click'],
      template: '<button :data-variant="variant" :disabled="disabled || loading" @click="$emit(\'click\', $event)">{{ label }}<slot /></button>',
    },
    UIcon: true,
  },
}

const mountBanner = () => mount(Banner, { global })
const resendButton = (wrapper: ReturnType<typeof mount>) =>
  wrapper.get('[data-testid="email-verification-banner-resend"]')
const changeButton = (wrapper: ReturnType<typeof mount>) =>
  wrapper.get('[data-testid="email-verification-banner-change-address"]')

beforeEach(() => {
  actions.resend.mockReset()
  actions.openUserSettings.mockReset()
  user.value = {
    id: 1,
    name: 'Hila',
    email: 'hila.dadush222@gmail.com',
    email_verified_at: null,
  }
  resending.value = false
  canResend.value = true
  isRateLimited.value = false
  countdownLabel.value = '00:30'
})

describe('unverified email banner', () => {
  it('shows nothing once the address is verified', () => {
    user.value = { ...user.value, email_verified_at: '2026-01-01T00:00:00Z' }

    expect(mountBanner().find('[data-testid="email-verification-banner"]').exists()).toBe(false)
  })

  it('shows nothing before the user has loaded', () => {
    user.value = null

    expect(mountBanner().find('[data-testid="email-verification-banner"]').exists()).toBe(false)
  })

  it('names the address it keeps mailing', () => {
    // The whole reason somebody stays unverified forever is usually a typo
    // they cannot see. Printing the address is what makes it visible, so this
    // is a contract and not decoration.
    const wrapper = mountBanner()

    expect(wrapper.text()).toContain('hila.dadush222@gmail.com')
  })

  it('isolates the address from the surrounding right-to-left text', () => {
    // An unmarked Latin address inside a Hebrew paragraph is reordered by the
    // bidi algorithm, and a reader checking for a typo is then checking a
    // string the interface invented.
    const address = mountBanner().get('span[dir="ltr"]')

    expect(address.text()).toBe('hila.dadush222@gmail.com')
  })

  it('resends to the address on the account rather than anything retyped', () => {
    resendButton(mountBanner()).trigger('click')

    expect(actions.resend).toHaveBeenCalledWith('hila.dadush222@gmail.com')
  })

  it('says when the next resend is possible instead of failing silently', () => {
    isRateLimited.value = true
    canResend.value = false

    const button = resendButton(mountBanner())

    expect(button.text()).toBe(
      translate('account_verification.resend.rate_limited_countdown', { time: '00:30' }),
    )
    expect((button.element as HTMLButtonElement).disabled).toBe(true)
  })

  it('offers a way out of a mistyped address, not only another resend', () => {
    changeButton(mountBanner()).trigger('click')

    expect(actions.openUserSettings).toHaveBeenCalledWith('account')
  })

  it('keeps the address change subordinate to the resend', () => {
    // Resending is the right answer far more often. If both actions carried
    // the same weight, the rarer and heavier one would read as the expected
    // step, which is how a verified account ends up pointed somewhere new.
    const wrapper = mountBanner()

    expect(resendButton(wrapper).attributes('data-variant')).toBe('soft')
    expect(changeButton(wrapper).attributes('data-variant')).toBe('link')
  })
})
