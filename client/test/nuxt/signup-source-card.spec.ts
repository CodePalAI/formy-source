// @vitest-environment nuxt
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { ref } from 'vue'
import en from '~/i18n/lang/en.json'

/**
 * The card that asks "how did you hear about us".
 *
 * The original bug was a column written by nobody, so the risk worth guarding
 * is the same one in a new shape: the card silently failing to appear for the
 * people it exists to ask, or appearing for people it should leave alone.
 *
 * `/welcome` alone does not reach everyone — `resolvePostAuthDestination`
 * routes paid-intent users to checkout and invited users straight to the
 * dashboard — so the `banner` variant is the safety net, and its guards
 * (already answered, dismissed, account too old, age unknown) are what keep it
 * from becoming nagware.
 */

const userRef = ref<Record<string, unknown> | null>(null)
const recordSignupSource = vi.fn()
const logEvent = vi.fn()

const t = (key: string) => {
  const message = key.split('.').reduce<unknown>(
    (node, part) => (node && typeof node === 'object' ? (node as Record<string, unknown>)[part] : undefined),
    en,
  )

  return typeof message === 'string' ? message : key
}

vi.mock('~/api/auth', () => ({
  authApi: { user: { recordSignupSource: (...args: unknown[]) => recordSignupSource(...args) } },
}))

vi.mock('~/composables/query/useAuth', () => ({
  useAuth: () => ({ user: () => ({ data: userRef }) }),
}))

vi.mock('~/composables/useAmplitude', () => ({
  useAmplitude: () => ({ logEvent }),
}))

;(globalThis as unknown as Record<string, unknown>).useAmplitude = () => ({ logEvent })
;(globalThis as unknown as Record<string, unknown>).useAuth = () => ({ user: () => ({ data: userRef }) })
;(globalThis as unknown as Record<string, unknown>).useI18n = () => ({ t, locale: ref('en') })

// @ts-expect-error — Vue SFC import has no TS types in this harness.
import SignupSourceCard from '../../components/onboarding/SignupSourceCard.vue'

function daysAgo(days: number): string {
  return new Date(Date.now() - days * 86400000).toISOString()
}

function mountCard(variant: 'page' | 'banner' = 'page') {
  return mount(SignupSourceCard, {
    props: { variant },
    global: {
      mocks: { $t: t },
      stubs: {
        UIcon: { template: '<span class="u-icon-stub" />' },
        UButton: {
          props: ['label', 'loading', 'disabled'],
          template: '<button class="u-button-stub" :disabled="disabled" @click="$emit(\'click\')">{{ label }}</button>',
        },
      },
    },
    attachTo: document.body,
  })
}

beforeEach(() => {
  recordSignupSource.mockReset().mockResolvedValue({})
  logEvent.mockReset()
  userRef.value = { id: 'u-1', created_at: daysAgo(1), signup_source_recorded: false }
})

afterEach(() => {
  vi.useRealTimers()
})

describe('asking the question', () => {
  it('stays hidden from staff impersonating the account', async () => {
    vi.stubGlobal('useAuthStore', () => ({ isImpersonating: true }))
    try {
      const wrapper = mountCard()
      expect(wrapper.find('[data-testid="signup-source-friend"]').exists()).toBe(false)
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('offers every allowlisted option, so no answer is unreachable', async () => {
    const wrapper = mountCard()

    // Mirrors the API allowlist; the exact list is pinned in
    // test/unit/signup-source-wiring.test.ts.
    expect(wrapper.findAll('[data-testid^="signup-source-"]').length).toBeGreaterThanOrEqual(11)
    expect(wrapper.find('[data-testid="signup-source-friend"]').exists()).toBe(true)
  })

  it('submits a one-tap answer without asking for anything else', async () => {
    const wrapper = mountCard()

    await wrapper.find('[data-testid="signup-source-friend"]').trigger('click')
    await flushPromises()

    expect(recordSignupSource).toHaveBeenCalledWith('friend', null)
    expect(logEvent).toHaveBeenCalledWith('signup_source_recorded', { source: 'friend', placement: 'page' })
  })

  /**
   * The card used to vanish on submit, which reads as a glitch — the user taps
   * and a block of the page disappears under their finger.
   */
  it('acknowledges the answer instead of vanishing under the tap', async () => {
    const wrapper = mountCard()

    await wrapper.find('[data-testid="signup-source-friend"]').trigger('click')
    await flushPromises()

    const thanks = wrapper.find('[data-testid="signup-source-thanks"]')
    expect(thanks.exists()).toBe(true)
    expect(thanks.attributes('role')).toBe('status')
    expect(wrapper.find('[data-testid="signup-source-friend"]').exists()).toBe(false)
  })

  it('retires itself once the thank-you has been read', async () => {
    vi.useFakeTimers()
    const wrapper = mountCard('banner')

    await wrapper.find('[data-testid="signup-source-friend"]').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-testid="signup-source-thanks"]').exists()).toBe(true)

    vi.advanceTimersByTime(4000)
    await flushPromises()

    expect(wrapper.find('[data-testid="signup-source-card"]').exists()).toBe(false)
  })
})

describe('the "other" escape hatch', () => {
  it('reveals the note field and moves focus into it, so "other" is not two taps', async () => {
    const wrapper = mountCard()

    await wrapper.find('[data-testid="signup-source-other"]').trigger('click')
    await flushPromises()

    const input = wrapper.find('[data-testid="signup-source-other-note"]')
    expect(input.exists()).toBe(true)
    expect(recordSignupSource).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(input.element)
  })

  it('announces the revealed field to screen readers', async () => {
    const wrapper = mountCard()
    const chip = wrapper.find('[data-testid="signup-source-other"]')

    expect(chip.attributes('aria-expanded')).toBe('false')

    await chip.trigger('click')

    expect(chip.attributes('aria-expanded')).toBe('true')

    // The chip controls the whole revealed region, not just the input, so the
    // referenced element has to be the one that actually contains it.
    const controls = chip.attributes('aria-controls')
    const region = wrapper.find(`#${controls}`)

    expect(region.exists()).toBe(true)
    expect(region.find('[data-testid="signup-source-other-note"]').exists()).toBe(true)
  })

  /** Two cards in one app tree must not produce duplicate ids. */
  it('scopes its ids per instance', () => {
    const wrapper = mount(
      { components: { SignupSourceCard }, template: '<div><SignupSourceCard /><SignupSourceCard /></div>' },
      {
        global: {
          mocks: { $t: t },
          stubs: {
            UIcon: { template: '<span class="u-icon-stub" />' },
            UButton: { props: ['label'], template: '<button class="u-button-stub" />' },
          },
        },
      },
    )

    const ids = wrapper
      .findAll('[data-testid="signup-source-other"]')
      .map((chip) => chip.attributes('aria-controls'))

    expect(ids).toHaveLength(2)
    expect(new Set(ids).size).toBe(2)
  })

  it('sends the typed note along with the answer', async () => {
    const wrapper = mountCard()

    await wrapper.find('[data-testid="signup-source-other"]').trigger('click')
    await wrapper.find('[data-testid="signup-source-other-note"]').setValue('  heard it on a podcast  ')
    await wrapper.find('[data-testid="signup-source-other-submit"]').trigger('click')
    await flushPromises()

    expect(recordSignupSource).toHaveBeenCalledWith('other', 'heard it on a podcast')
  })

  it('treats a whitespace-only note as no note rather than storing "other:   "', async () => {
    const wrapper = mountCard()

    await wrapper.find('[data-testid="signup-source-other"]').trigger('click')
    await wrapper.find('[data-testid="signup-source-other-note"]').setValue('   ')
    await wrapper.find('[data-testid="signup-source-other-submit"]').trigger('click')
    await flushPromises()

    expect(recordSignupSource).toHaveBeenCalledWith('other', null)
  })

  it('submits on Enter, because a one-field form invites it', async () => {
    const wrapper = mountCard()

    await wrapper.find('[data-testid="signup-source-other"]').trigger('click')
    await wrapper.find('[data-testid="signup-source-other-note"]').setValue('podcast')
    await wrapper.find('[data-testid="signup-source-other-note"]').trigger('keyup.enter')
    await flushPromises()

    expect(recordSignupSource).toHaveBeenCalledWith('other', 'podcast')
  })
})

describe('when it stays quiet', () => {
  it('never asks an account that already answered', () => {
    userRef.value = { id: 'u-1', created_at: daysAgo(1), signup_source_recorded: true }

    expect(mountCard().find('[data-testid="signup-source-card"]').exists()).toBe(false)
  })

  it('waits for the user before rendering anything', () => {
    userRef.value = null

    expect(mountCard().find('[data-testid="signup-source-card"]').exists()).toBe(false)
  })

  /**
   * Analytics must never be a reason to interrupt someone. A failed write just
   * stops asking for this session; the other placement can try again later.
   */
  it('fails silently rather than alarming the user', async () => {
    recordSignupSource.mockRejectedValue(new Error('network'))
    const wrapper = mountCard()

    await wrapper.find('[data-testid="signup-source-friend"]').trigger('click')
    await flushPromises()

    expect(wrapper.find('[data-testid="signup-source-card"]').exists()).toBe(false)
  })

  it('does not fire a second write while one is in flight', async () => {
    const wrapper = mountCard()

    await wrapper.find('[data-testid="signup-source-other"]').trigger('click')
    await wrapper.find('[data-testid="signup-source-other-note"]').setValue('podcast')
    wrapper.find('[data-testid="signup-source-other-submit"]').trigger('click')
    wrapper.find('[data-testid="signup-source-other-submit"]').trigger('click')
    await flushPromises()

    expect(recordSignupSource).toHaveBeenCalledTimes(1)
  })
})

describe('the dashboard placement', () => {
  it('can be dismissed, and only there', async () => {
    expect(mountCard('page').find('[data-testid="signup-source-dismiss"]').exists()).toBe(false)

    const wrapper = mountCard('banner')
    expect(wrapper.find('[data-testid="signup-source-dismiss"]').exists()).toBe(true)

    await wrapper.find('[data-testid="signup-source-dismiss"]').trigger('click')

    expect(wrapper.find('[data-testid="signup-source-card"]').exists()).toBe(false)
    expect(logEvent).toHaveBeenCalledWith('signup_source_dismissed', { placement: 'banner' })
  })

  it('asks a recent sign-up', () => {
    userRef.value = { id: 'u-1', created_at: daysAgo(3), signup_source_recorded: false }

    expect(mountCard('banner').find('[data-testid="signup-source-card"]').exists()).toBe(true)
  })

  it('leaves a long-standing account alone', () => {
    userRef.value = { id: 'u-1', created_at: daysAgo(400), signup_source_recorded: false }

    expect(mountCard('banner').find('[data-testid="signup-source-card"]').exists()).toBe(false)
  })

  /** Unprovable freshness is treated as stale — the quieter failure. */
  it.each([undefined, null, 'not-a-date'])('stays quiet when created_at is %s', (createdAt) => {
    userRef.value = { id: 'u-1', created_at: createdAt, signup_source_recorded: false }

    expect(mountCard('banner').find('[data-testid="signup-source-card"]').exists()).toBe(false)
  })

  /** /welcome is visited once, so it has no age gate to satisfy. */
  it('still asks on /welcome regardless of account age', () => {
    userRef.value = { id: 'u-1', created_at: daysAgo(400), signup_source_recorded: false }

    expect(mountCard('page').find('[data-testid="signup-source-card"]').exists()).toBe(true)
  })
})
