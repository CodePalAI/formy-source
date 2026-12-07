// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import PlanOfferPage from '~/pages/pro-offer/[token].vue'

const { confettiPlay, fetchOffer } = vi.hoisted(() => ({
  confettiPlay: vi.fn(),
  fetchOffer: vi.fn(),
}))

// A token of the shape the API mints (Str::random(48)); the page asks about no other.
const OFFER_TOKEN = 'gIfToFfEr0'.repeat(4) + 'gIfToFfE'
mockNuxtImport('useRoute', () => () => ({ params: { token: OFFER_TOKEN } }))
mockNuxtImport('useConfetti', () => () => ({ play: confettiPlay }))
mockNuxtImport('opnFetch', () => fetchOffer)
mockNuxtImport('useOpnSeoMeta', () => () => {})

enableAutoUnmount(afterEach)

const pendingOffer = {
  status: 'pending',
  plan_name: 'Basic',
  duration_label: '30 days',
}
const acceptedOffer = {
  ...pendingOffer,
  status: 'accepted',
  access_ends_at: '2026-12-25T00:00:00+00:00',
}

async function mountOfferPage() {
  const wrapper = mount(PlanOfferPage, {
    global: {
      mocks: { $t: (key: string) => key },
      stubs: {
        Loader: true,
        LandingIcon: true,
        SiteFooter: true,
        UButton: {
          props: ['to', 'label'],
          emits: ['click'],
          template: '<button :data-to="to" @click="$emit(\'click\')">{{ label }}</button>',
        },
      },
    },
  })
  await flushPromises()
  return wrapper
}

beforeEach(() => {
  confettiPlay.mockReset()
  fetchOffer.mockReset()
  fetchOffer.mockResolvedValue({ offer: pendingOffer })
})

describe('plan offer page', () => {
  it('celebrates acceptance and links home without a replay flag', async () => {
    const wrapper = await mountOfferPage()
    expect(confettiPlay).not.toHaveBeenCalled()

    fetchOffer.mockResolvedValueOnce({ offer: acceptedOffer })
    await wrapper.get('[data-testid="plan-offer-accept"]').trigger('click')
    await flushPromises()

    expect(fetchOffer).toHaveBeenLastCalledWith(`/pro-offers/${OFFER_TOKEN}/accept`, { method: 'POST' })
    expect(confettiPlay).toHaveBeenCalledExactlyOnceWith(4000)
    expect(wrapper.get('[data-testid="plan-offer-go-home"]').attributes('data-to')).toBe('/home')
  })

  it('does not replay confetti when revisiting an accepted offer', async () => {
    fetchOffer.mockResolvedValue({ offer: acceptedOffer })

    const wrapper = await mountOfferPage()

    expect(wrapper.find('[data-testid="plan-offer-accepted"]').exists()).toBe(true)
    expect(wrapper.get('[data-testid="plan-offer-go-home"]').attributes('data-to')).toBe('/home')
    expect(confettiPlay).not.toHaveBeenCalled()
  })
})
