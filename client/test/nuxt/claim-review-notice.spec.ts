// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, mount } from '@vue/test-utils'
import { ref } from 'vue'
import { translateHe } from '../support/i18n'

enableAutoUnmount(afterEach)

const user = ref<Record<string, unknown> | null>(null)
const acknowledge = vi.fn()

vi.mock('~/composables/query/useAuth', () => ({
  useAuth: () => ({
    user: () => ({ data: user }),
    acknowledgeClaimReview: () => ({ mutate: acknowledge, isPending: ref(false) }),
  }),
}))

const Notice = (await import('~/components/dashboard/ClaimReviewNotice.vue')).default

const global = {
  stubs: {
    UButton: {
      props: ['to', 'loading'],
      emits: ['click'],
      template: '<a :data-to="to ? JSON.stringify(to) : undefined" @click="$emit(\'click\')"><slot /></a>',
    },
    UIcon: true,
  },
}

const mountNotice = () => mount(Notice, { global })

beforeEach(() => {
  vi.stubGlobal('useI18n', () => ({ t: translateHe, locale: ref('he') }))
  user.value = { id: 1, claim_review_pending: true }
  acknowledge.mockReset()
})

afterEach(() => vi.unstubAllGlobals())

describe('claim review notice', () => {
  it.each([
    ['signed out', null],
    ['no claim to review', { id: 1, claim_review_pending: false }],
    ['an older API without the flag', { id: 1 }],
  ])('stays hidden when %s', (_label, value) => {
    user.value = value

    expect(mountNotice().find('[data-testid="claim-review-notice"]').exists()).toBe(false)
  })

  it('shows the approved copy word for word', () => {
    const notice = mountNotice().get('[data-testid="claim-review-notice"]')

    expect(notice.get('h2').text()).toBe('בדקו מי יכול לגשת לחשבון')
    expect(notice.get('p').text()).toBe(
      'החשבון הזה נפתח לפני שכתובת המייל שלו אומתה. ניתקנו את הגישות שלא אומתו, אבל חברי סביבת העבודה, '
        + 'האינטגרציות של הטפסים וחיבורי התשלומים והחשבוניות (Cardcom, מורנינג) נשארו כמו שהם. '
        + 'כדאי לוודא שאתם מכירים את כולם.',
    )
  })

  it('links to the members and payments settings by plain app URLs', () => {
    const wrapper = mountNotice()

    const members = wrapper.get('[data-testid="claim-review-members"]')
    expect(members.text()).toBe('לחברי סביבת העבודה')
    expect(JSON.parse(members.attributes('data-to') as string)).toEqual({
      path: '/home',
      query: { 'workspace-settings': 'members' },
    })

    const payments = wrapper.get('[data-testid="claim-review-payments"]')
    expect(payments.text()).toBe('לתשלומים ולחשבוניות')
    expect(JSON.parse(payments.attributes('data-to') as string)).toEqual({
      path: '/home',
      query: { 'workspace-settings': 'payments' },
    })
  })

  it('clears the review when the owner says it is all theirs', async () => {
    const dismiss = mountNotice().get('[data-testid="claim-review-dismiss"]')
    expect(dismiss.text()).toBe('הכול מוכר לי')

    await dismiss.trigger('click')

    expect(acknowledge).toHaveBeenCalledTimes(1)
  })
})
