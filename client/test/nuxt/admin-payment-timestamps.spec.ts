// @vitest-environment nuxt
import { describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import LookupPayments from '~/components/backoffice/lookup/LookupPayments.vue'
import UserPayments from '~/components/pages/admin/UserPayments.vue'

const { getPayments } = vi.hoisted(() => ({ getPayments: vi.fn() }))
vi.mock('~/api/admin', () => ({ adminApi: { billing: { getPayments } } }))
mockNuxtImport('useAlert', () => () => ({ error: vi.fn(), success: vi.fn(), confirm: vi.fn() }))
mockNuxtImport('useForm', () => () => ({ busy: false, patch: vi.fn() }))

const stubs = {
  BackofficeLookupPanel: { template: '<div><slot /></div>' },
  AdminCard: { template: '<div><slot /></div>' },
  UBadge: { template: '<span><slot /></span>' },
  UModal: { template: '<div />' },
  UTable: {
    props: ['data'],
    template: '<div><div v-for="payment in data" :key="payment.id"><slot name="creation_date-cell" :row="{ original: payment }" /></div></div>',
  },
}

describe('moderator payment timestamps', () => {
  it.each([
    ['2026-07-18T07:35:17.000000Z', '2026-07-18 10:35'],
    ['2026-07-18 07:35:17', '2026-07-18 10:35'],
    ['2026-01-18T07:35:17.000000Z', '2026-01-18 09:35'],
  ])('shows %s in the same reporting zone in both payment views', async (creationDate, expected) => {
    getPayments.mockResolvedValue({
      payments: [{ id: 'txn_test', creation_date: creationDate, status: 'paid', amount_paid: '100', currency: 'ILS' }],
    })
    const global = { stubs, mocks: { $t: (key: string) => key } }
    const lookup = mount(LookupPayments, { props: { userId: 1 }, global })
    const table = mount(UserPayments, { props: { user: { id: 1, paddle_id: 'customer_test' } }, global })
    await flushPromises()
    for (const wrapper of [lookup, table]) {
      expect(wrapper.text()).toContain(expected)
      expect(wrapper.text()).not.toContain(creationDate)
      wrapper.unmount()
    }
  })
})
