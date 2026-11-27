// @vitest-environment nuxt
import { describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import UserAcquisitionDetail from '../../components/backoffice/UserAcquisitionDetail.vue'

/**
 * The acquisition panel is the only place an operator sees a user's first
 * touch at full fidelity. Every value the API resource emits and for which a
 * label exists must actually reach the panel — an orphan label means the data
 * is captured, exported to CSV, and invisible in the UI it belongs to.
 *
 * `captured_at` is the one that matters most beyond the campaign fields:
 * against the account's `created_at` it is the time-to-signup.
 */

function i18nStub() {
  return {
    locale: { __v_isRef: true, value: 'he' },
    t: (key: string) => key,
  }
}

vi.mock('vue-i18n', async (importOriginal) => ({
  ...await importOriginal<typeof import('vue-i18n')>(),
  useI18n: () => i18nStub(),
}))

vi.stubGlobal('useI18n', i18nStub)

const user = {
  signup_source: 'google',
  acquisition: {
    channel: 'paid_search',
    source: 'google',
    medium: 'cpc',
    campaign: 'summer-sale',
    captured_at: '2026-08-03T07:15:00Z',
  },
}

describe('UserAcquisitionDetail', () => {
  it('renders the first-touch capture time', () => {
    const wrapper = mount(UserAcquisitionDetail, {
      props: { user },
      global: { stubs: { UTooltip: true, UButton: true, NuxtLink: true } },
    })

    const text = wrapper.text()

    expect(text).toContain('admin.backoffice.users.detail_captured_at')
    // Formatted through the shared backoffice helper, which pins the zone to
    // Asia/Jerusalem so the rendered value is identical on a UTC CI runner.
    expect(text).toMatch(/10:15/)
  })

  it('shows every acquisition label the CSV export knows about', () => {
    const wrapper = mount(UserAcquisitionDetail, {
      props: {
        user: {
          signup_source: 'google',
          acquisition: {
            channel: 'paid_search',
            source: 'google',
            medium: 'cpc',
            campaign: 'summer-sale',
            content: 'hero-a',
            search_term: 'טפסים',
            landing_page: 'https://formy.co.il/pricing?utm_source=google',
            referrer: 'https://www.google.com/search',
            referrer_domain: 'google.com',
            gclid: 'abc123',
            fbclid: 'def456',
            screen: '1920x1080',
            language: 'he-IL',
            captured_at: '2026-08-03T07:15:00Z',
          },
        },
      },
      global: { stubs: { UTooltip: true, UButton: true, NuxtLink: true } },
    })

    const text = wrapper.text()

    for (const key of [
      'detail_source',
      'detail_medium',
      'detail_campaign',
      'detail_content',
      'detail_search_term',
      'detail_landing',
      'detail_referrer',
      'detail_gclid',
      'detail_fbclid',
      'detail_screen',
      'detail_language',
      'detail_signup_source',
      'detail_captured_at',
    ]) {
      expect(text, `missing ${key}`).toContain(`admin.backoffice.users.${key}`)
    }
  })

  /**
   * Reports read an older assistant signup as `ai_assistant` without rewriting
   * what was stored. The panel says both, and only when they differ.
   */
  it('names the label stored at signup only when reports read the account differently', () => {
    const mountWith = (acquisition: Record<string, unknown>) => mount(UserAcquisitionDetail, {
      props: { user: { acquisition } },
      global: { stubs: { UTooltip: true, UButton: true, NuxtLink: true } },
    })

    const relabelled = mountWith({ channel: 'ai_assistant', recorded_channel: 'social', source: 'chatgpt.com' })
    expect(relabelled.find('[data-testid="acquisition-recorded-channel"]').text())
      .toContain('admin.backoffice.channels.social')

    for (const acquisition of [
      { channel: 'ai_assistant', recorded_channel: 'ai_assistant', source: 'chatgpt.com' },
      { channel: 'organic', recorded_channel: 'organic' },
      { channel: 'organic' },
    ]) {
      expect(mountWith(acquisition).find('[data-testid="acquisition-recorded-channel"]').exists()).toBe(false)
    }
  })
})
