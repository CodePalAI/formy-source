// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, mount } from '@vue/test-utils'
import { ref } from 'vue'
import { translateHe } from '../support/i18n'

enableAutoUnmount(afterEach)

const user = ref<Record<string, unknown> | null>(null)

vi.mock('~/composables/query/useAuth', () => ({
  useAuth: () => ({ user: () => ({ data: user }) }),
}))

const Banner = (await import('~/components/dashboard/PastDueBanner.vue')).default

const global = {
  stubs: {
    UButton: {
      props: ['to', 'target', 'rel'],
      template: '<a :data-to="JSON.stringify(to)" :target="target" :rel="rel"><slot /></a>',
    },
    UIcon: true,
  },
}

const mountBanner = () => mount(Banner, { global })

beforeEach(() => {
  vi.stubGlobal('useI18n', () => ({ t: translateHe, locale: ref('he') }))
  user.value = { id: 1, has_past_due_subscription: true }
})

afterEach(() => vi.unstubAllGlobals())

describe('past-due banner', () => {
  it.each([
    ['signed out', null],
    ['paying normally', { id: 1, has_past_due_subscription: false }],
    ['an older API without the flag', { id: 1 }],
  ])('stays hidden when %s', (_label, value) => {
    user.value = value

    expect(mountBanner().find('[data-testid="past-due-banner"]').exists()).toBe(false)
  })

  it('says the plan still works and links straight to the payment-method update', () => {
    const wrapper = mountBanner()
    const banner = wrapper.get('[data-testid="past-due-banner"]')

    expect(banner.text()).toContain('התשלום האחרון על המנוי לא עבר')
    expect(banner.text()).toContain('המסלול שלכם ממשיך לפעול בינתיים')

    const link = wrapper.get('[data-testid="past-due-banner-update"]')
    expect(JSON.parse(link.attributes('data-to') as string)).toEqual({
      name: 'redirect-billing-portal',
      query: { intent: 'payment_method' },
    })
    expect(link.attributes('target')).toBe('_blank')
    expect(link.attributes('rel')).toContain('noopener')
  })

  it('is a labelled region whose button warns screen-reader users about the new tab', () => {
    const wrapper = mountBanner()
    const banner = wrapper.get('[data-testid="past-due-banner"]')
    const heading = wrapper.get('h2')

    expect(banner.attributes('aria-labelledby')).toBe(heading.attributes('id'))
    // Present on load: a live region would re-announce it on every visit.
    expect(banner.attributes('role')).toBeUndefined()
    expect(wrapper.get('[data-testid="past-due-banner-update"] .sr-only').text()).toBe('(נפתח בלשונית חדשה)')
  })
})
