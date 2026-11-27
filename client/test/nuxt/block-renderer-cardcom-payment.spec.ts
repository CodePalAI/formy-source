// @vitest-environment nuxt
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { computed, nextTick, reactive, ref } from 'vue'
import BlockRenderer from '~/components/open/forms/BlockRenderer.vue'
import { translateWith } from '../support/i18n'

/**
 * A Cardcom payment block on a public form, rendered by the same
 * BlockRenderer that renders every other question.
 *
 * This renderer is on every public form, so a runtime error in its new branch
 * (or in the summary it lazy-loads) would take down forms with no payment at
 * all. The block has nothing to answer: it renders what is owed, read live
 * from the answers, and never an input.
 */

const translate = (key: string, named?: Record<string, unknown>) => translateWith('he', key, named)
const wrappers: ReturnType<typeof mount>[] = []

vi.mock('vue-i18n', async importOriginal => ({
  ...await importOriginal<typeof import('vue-i18n')>(),
  useI18n: () => ({ t: translate, locale: { __v_isRef: true, value: 'he' } }),
}))
vi.stubGlobal('useI18n', () => ({ t: translate, locale: { __v_isRef: true, value: 'he' } }))
// Nuxt auto-imports this into the component; a bare mount has none.
vi.stubGlobal('useWorkingFormStore', () => ({ openSettingsForField: () => {} }))

const nameQuestion = { id: 'full_name', name: 'שם מלא', type: 'text' }
const trackQuestion = {
  id: 'track',
  name: 'מסלול',
  type: 'select',
  select: { options: [{ id: 'o-basic', name: 'בסיסי' }, { id: 'o-full', name: 'מורחב' }] },
}

function paymentBlock(overrides: Record<string, unknown> = {}) {
  return {
    id: 'pay',
    name: 'תשלום',
    type: 'payment',
    provider: 'cardcom',
    amount_source: 'fixed',
    amount: '180',
    amount_field_id: null,
    option_prices: {},
    max_installments: 1,
    product_name: '',
    document: { mode: 'none' },
    prefill: {},
    ...overrides,
  }
}

function mountBlock(block: Record<string, unknown>, {
  properties = [nameQuestion, block],
  answers = {},
  adminPreview = false,
}: { properties?: Record<string, unknown>[], answers?: Record<string, unknown>, adminPreview?: boolean } = {}) {
  const form = reactive({ ...answers })
  const formManager = {
    form,
    config: ref({ properties, border_radius: 'small', language: 'he' }),
    displayData: computed(() => form),
    darkMode: ref(false),
    strategy: ref({ admin: { showAdminControls: adminPreview } }),
  }
  const wrapper = mount(BlockRenderer, {
    props: { block, formManager },
    global: {
      mocks: { $t: translate },
      stubs: {
        Icon: true,
        UIcon: true,
        USkeleton: true,
        TextInput: { props: ['name'], template: '<input class="text-input-stub" :name="name">' },
        SelectInput: { props: ['name'], template: '<div class="select-input-stub" :data-name="name" />' },
      },
    },
  })
  wrappers.push(wrapper)
  return { wrapper, form }
}

// The summary is lazy-loaded, so only a form with a payment block downloads
// it. Waiting for that load is what tells "renders nothing" from "not loaded
// yet".
async function summaryLoaded(wrapper: ReturnType<typeof mount>) {
  await vi.waitFor(() => {
    expect(wrapper.findComponent({ name: 'CardcomPaymentSummary' }).exists()).toBe(true)
  })
  await flushPromises()
  return wrapper
}

beforeAll(async () => {
  await import('~/components/open/forms/payments/CardcomPaymentSummary.vue')
})

afterEach(() => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount())
})

describe('BlockRenderer with a Cardcom payment block', () => {
  it('still renders the ordinary question next to it', async () => {
    const block = paymentBlock()
    const { wrapper } = mountBlock(nameQuestion, { properties: [nameQuestion, block] })
    await flushPromises()

    expect(wrapper.find('input.text-input-stub').exists()).toBe(true)
    expect(wrapper.find('.nf-payment').exists()).toBe(false)
  })

  it('renders a fixed price as a summary, with nothing to type into', async () => {
    const block = paymentBlock({ max_installments: 3, product_name: 'סדנת יוגה – מחזור סתיו' })
    const { wrapper } = mountBlock(block)
    await summaryLoaded(wrapper)

    const summary = wrapper.get('.nf-payment')
    expect(summary.attributes('id')).toBe('pay')
    expect(summary.get('[role="status"]').text()).toContain('₪180')
    expect(summary.get('bdi[dir="ltr"]').text()).toBe('₪180')
    expect(summary.text()).toContain('סדנת יוגה – מחזור סתיו')
    expect(summary.text()).toContain('אפשר לחלק עד 3 תשלומים')
    expect(summary.text()).toContain('התשלום מתבצע בדף המאובטח של קארדקום, אחרי השליחה')
    expect(wrapper.find('input, textarea, select').exists()).toBe(false)
  })

  it('waits for the choice a price depends on, then follows it', async () => {
    const block = paymentBlock({
      amount_source: 'option_prices',
      amount: null,
      amount_field_id: 'track',
      option_prices: { 'o-basic': '100', 'o-full': '250' },
    })
    const { wrapper, form } = mountBlock(block, { properties: [trackQuestion, block] })
    await summaryLoaded(wrapper)

    expect(wrapper.get('.nf-payment [role="status"]').text()).toContain('הסכום יחושב לפי הבחירות שלך')

    form.track = 'מורחב'
    await nextTick()

    expect(wrapper.get('.nf-payment bdi[dir="ltr"]').text()).toBe('₪250')
  })

  it('shows the owner where the amount will appear before it is set', async () => {
    const block = paymentBlock({ amount: null })
    const preview = mountBlock(block, { adminPreview: true })
    await summaryLoaded(preview.wrapper)

    expect(preview.wrapper.get('.nf-payment [role="status"]').text())
      .toContain('הסכום יופיע כאן אחרי שתגדירו אותו בהגדרות השדה')

    // A respondent never sees a half-configured block.
    const live = mountBlock(paymentBlock({ amount: null }))
    await summaryLoaded(live.wrapper)
    expect(live.wrapper.find('.nf-payment').exists()).toBe(false)
  })

  it('renders nothing while logic hides it', async () => {
    const block = paymentBlock({ hidden: true })
    const { wrapper } = mountBlock(block)
    await summaryLoaded(wrapper)

    expect(wrapper.find('.nf-payment').exists()).toBe(false)
  })

  it('names the summary after the block, or "לתשלום" when its name is hidden', async () => {
    const named = mountBlock(paymentBlock({ name: 'דמי השתתפות' }))
    await summaryLoaded(named.wrapper)
    expect(named.wrapper.get('.nf-payment [role="status"]').text()).toContain('דמי השתתפות')

    const hidden = mountBlock(paymentBlock({ hide_field_name: true }))
    await summaryLoaded(hidden.wrapper)
    expect(hidden.wrapper.get('.nf-payment [role="status"]').text()).toContain('לתשלום')
  })
})
