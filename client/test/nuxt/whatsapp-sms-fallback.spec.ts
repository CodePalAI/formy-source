// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, mount } from '@vue/test-utils'
import { ref } from 'vue'
import { translateHe as translate } from '../support/i18n'

enableAutoUnmount(afterEach)

/**
 * The SMS fallback panel on /admin/whatsapp: an operator decides on a paid
 * channel here, so it must say whether it is really sending and what one SMS
 * costs in billed parts.
 */
const WelcomeSmsFallback = (await import('~/components/backoffice/whatsapp/WelcomeSmsFallback.vue')).default

const global = {
  stubs: {
    UBadge: { template: '<span class="badge"><slot /></span>' },
    UButton: {
      emits: ['click'],
      template: '<button data-testid="whatsapp-sms-toggle" @click="$emit(\'click\')"><slot /></button>',
    },
    UIcon: true,
  },
}

const overview = (settings: Record<string, unknown> = {}, sms: Record<string, unknown> = {}) => ({
  settings: { mode: 'live', sms_fallback: true, ...settings },
  readiness: { sms: { enabled: true, ready: true, ...sms } },
  sms_preview: { text: 'שלום דנה, ברוכים הבאים ל-Formy! סרטון הדרכה קצר: https://formy.co.il/videos', parts: 4, characters: 214 },
})

beforeEach(() => {
  vi.stubGlobal('useI18n', () => ({ t: translate, locale: ref('he') }))
})
afterEach(() => vi.unstubAllGlobals())

describe('the SMS fallback panel', () => {
  it('says it is on and sending, with the preview and its billed parts', () => {
    const wrapper = mount(WelcomeSmsFallback, { props: { overview: overview() }, global })

    expect(wrapper.get('[data-testid="whatsapp-sms-badge"]').text()).toBe('פעיל')
    expect(wrapper.find('[data-testid="whatsapp-sms-blocked"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="whatsapp-sms-preview"]').text()).toContain('https://formy.co.il/videos')
    expect(wrapper.text()).toContain('אורך: 4 חלקי SMS, 214 תווים.')
  })

  it('says why an enabled fallback is not sending', () => {
    const notReady = mount(WelcomeSmsFallback, { props: { overview: overview({}, { ready: false }) }, global })
    expect(notReady.get('[data-testid="whatsapp-sms-badge"]').text()).toBe('פעיל, אבל לא יוצא')
    expect(notReady.get('[data-testid="whatsapp-sms-blocked"]').text()).toContain('Micropay לא מוכן לשליחה')

    const welcomeOff = mount(WelcomeSmsFallback, { props: { overview: overview({ mode: 'off' }) }, global })
    expect(welcomeOff.get('[data-testid="whatsapp-sms-blocked"]').text()).toBe('ה-SMS יוצא רק כשהודעת הפתיחה פעילה.')
  })

  it('stays quiet about readiness while it is off, and asks to turn it on', async () => {
    const wrapper = mount(WelcomeSmsFallback, { props: { overview: overview({ sms_fallback: false }, { ready: false }) }, global })

    expect(wrapper.get('[data-testid="whatsapp-sms-badge"]').text()).toBe('כבוי')
    expect(wrapper.find('[data-testid="whatsapp-sms-blocked"]').exists()).toBe(false)
    await wrapper.get('[data-testid="whatsapp-sms-toggle"]').trigger('click')
    expect(wrapper.emitted('toggle')?.[0]).toEqual([true])
  })

  it('asks to turn it off when it is on', async () => {
    const wrapper = mount(WelcomeSmsFallback, { props: { overview: overview() }, global })

    await wrapper.get('[data-testid="whatsapp-sms-toggle"]').trigger('click')
    expect(wrapper.emitted('toggle')?.[0]).toEqual([false])
  })
})
