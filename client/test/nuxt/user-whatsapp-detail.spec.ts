// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, mount } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { ref } from 'vue'
import he from '../../i18n/lang/he.json'
import { translateHe as translate } from '../support/i18n'

enableAutoUnmount(afterEach)

/**
 * The users console's detail panel for an account's mobile number and its
 * WhatsApp standing: support reads it while someone is on the line, so every
 * state must read as words, not codes.
 */
const calls = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }))
mockNuxtImport('useAlert', () => () => calls)

const exists = (key: string) => typeof key.split('.').reduce<unknown>(
  (node, part) => (node as Record<string, unknown> | undefined)?.[part], he,
) === 'string'

const UserWhatsappDetail = (await import('~/components/backoffice/whatsapp/UserWhatsappDetail.vue')).default

const global = {
  stubs: {
    UBadge: { template: '<span class="badge"><slot /></span>' },
    UButton: {
      props: ['ariaLabel'],
      emits: ['click'],
      template: '<button :aria-label="ariaLabel" @click="$emit(\'click\', $event)"><slot /></button>',
    },
  },
}

const account = (overrides: Record<string, unknown> = {}) => ({
  id: 7,
  phone: '+972522345678',
  phone_display: '052-234-5678',
  phone_added_at: '2026-10-11T09:00:00Z',
  phone_source: 'phone_step',
  signup_intent: 'template',
  signup_template_slug: 'rental-agreement-form-template',
  whatsapp: {
    consent: {
      active: true, notice_version: 'welcome_v1', source: 'phone_step',
      granted_at: '2026-10-11T09:00:00Z', revoked_at: null, revoked_reason: null,
    },
    opted_out: false,
    opted_out_at: null,
    welcome: {
      id: 3, status: 'sent', skip_reason: null, error_code: null, intent: 'template',
      due_at: '2026-10-11T09:01:00Z', sent_at: '2026-10-11T09:01:05Z', delivery_status: 'read',
    },
  },
  ...overrides,
})

beforeEach(() => {
  vi.stubGlobal('useI18n', () => ({ t: translate, te: exists, locale: ref('he') }))
  calls.success.mockReset()
  calls.error.mockReset()
})
afterEach(() => vi.unstubAllGlobals())

describe('user WhatsApp detail', () => {
  it('links the number to WhatsApp and says when and where it was given', () => {
    const wrapper = mount(UserWhatsappDetail, { props: { user: account() }, global })
    const link = wrapper.get('[data-testid="user-detail-phone"]')

    expect(link.attributes('href')).toBe('https://wa.me/972522345678')
    expect(link.text()).toBe('052-234-5678')
    expect(wrapper.text()).toContain('בשלב הטלפון')
    expect(wrapper.text()).toContain('תבנית')
    expect(wrapper.text()).toContain('rental-agreement-form-template')
  })

  it('reads the consent, the opt-out and the welcome as words', () => {
    const wrapper = mount(UserWhatsappDetail, { props: { user: account() }, global })

    expect(wrapper.get('[data-testid="user-detail-whatsapp-consent"]').text()).toContain('welcome_v1')
    expect(wrapper.get('[data-testid="user-detail-whatsapp-consent"]').text()).toContain('שלב הטלפון')
    expect(wrapper.get('[data-testid="user-detail-whatsapp-opt-out"]').text()).toBe('לא ביקשו להפסיק')
    expect(wrapper.get('[data-testid="user-detail-whatsapp-welcome"]').text()).toContain('נקראה')
  })

  it('shows a withdrawn permission, an opt-out and a skipped welcome', () => {
    const user = account({
      whatsapp: {
        consent: {
          active: false, notice_version: 'welcome_v1', source: 'register',
          granted_at: '2026-10-01T09:00:00Z', revoked_at: '2026-10-05T09:00:00Z', revoked_reason: 'phone_changed',
        },
        opted_out: true,
        opted_out_at: '2026-10-06T09:00:00Z',
        welcome: { id: 3, status: 'skipped', skip_reason: 'opted_out', due_at: '2026-10-06T09:01:00Z', sent_at: null, delivery_status: null },
      },
    })
    const wrapper = mount(UserWhatsappDetail, { props: { user }, global })

    expect(wrapper.get('[data-testid="user-detail-whatsapp-consent"]').text()).toContain('בוטל: המספר השתנה')
    expect(wrapper.get('[data-testid="user-detail-whatsapp-opt-out"]').text()).toContain('השיבו "הסר"')
    expect(wrapper.get('[data-testid="user-detail-whatsapp-welcome"]').text()).toContain('דולגה')
    expect(wrapper.get('[data-testid="user-detail-whatsapp-welcome"]').text()).toContain('השיבו "הסר"')
  })

  it('shows the SMS a number without WhatsApp was sent instead, and the permission that allowed it', () => {
    const user = account({
      whatsapp: {
        consent: {
          active: true, notice_version: 'welcome_v2', source: 'register', sms: true,
          granted_at: '2026-10-11T09:00:00Z', revoked_at: null, revoked_reason: null,
        },
        opted_out: false,
        opted_out_at: null,
        welcome: {
          id: 3, status: 'failed', skip_reason: 'not_on_whatsapp', error_code: '131026', intent: 'general',
          due_at: '2026-10-11T09:01:00Z', sent_at: null, delivery_status: 'failed',
          sms_status: 'sent', sms_reason: null, sms_sent_at: '2026-10-11T09:01:30Z',
        },
      },
    })
    const wrapper = mount(UserWhatsappDetail, { props: { user }, global })

    expect(wrapper.get('[data-testid="user-detail-whatsapp-consent-sms"]').text()).toBe('כולל SMS כשאין וואטסאפ')
    expect(wrapper.get('[data-testid="user-detail-whatsapp-welcome"]').text()).toContain('למספר אין וואטסאפ')
    expect(wrapper.get('[data-testid="user-detail-whatsapp-sms"]').text()).toContain('נשלח ב-SMS')
  })

  it('shows an account without a number or WhatsApp history plainly', () => {
    const wrapper = mount(UserWhatsappDetail, {
      props: { user: account({ phone: null, phone_display: null, phone_added_at: null, signup_intent: null, whatsapp: null }) },
      global,
    })

    expect(wrapper.text()).toContain('לא נמסר')
    expect(wrapper.find('[data-testid="user-detail-whatsapp-consent"]').exists()).toBe(false)
  })

  it('copies the number in E.164', async () => {
    const writeText = vi.fn(() => Promise.resolve())
    vi.stubGlobal('navigator', { clipboard: { writeText } })
    const wrapper = mount(UserWhatsappDetail, { props: { user: account() }, global })

    await wrapper.get('button[aria-label="העתקת המספר"]').trigger('click')
    await Promise.resolve()

    expect(writeText).toHaveBeenCalledWith('+972522345678')
    expect(calls.success).toHaveBeenCalledWith('המספר הועתק.')
  })
})
