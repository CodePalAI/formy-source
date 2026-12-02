// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query'
import { defineComponent, h } from 'vue'

enableAutoUnmount(afterEach)

/**
 * The staff dry run of the enterprise console, as tests: a write that fails
 * leaves the screen honest, the new-customer form survives a failed draft,
 * activation records the PO, a done hours entry keeps its actual time, every
 * modal form submits on Enter, a refetch never wipes unsaved edits, a
 * cancelled contract reads as cancelled rather than as a live term, and every
 * radio group in the console has a name and a ring that shows on the dark card.
 */

const api = vi.hoisted(() => ({
  createCustomer: vi.fn(),
  createContract: vi.fn(),
  updateCustomer: vi.fn(),
  updateContract: vi.fn(),
  activateContract: vi.fn(),
  renewContract: vi.fn(),
  activity: vi.fn(),
  hours: vi.fn(),
  responses: vi.fn(),
  addHours: vi.fn(),
  updateHours: vi.fn(),
  notes: vi.fn(),
  addContact: vi.fn(),
  addGrant: vi.fn(),
}))
vi.mock('~/api/backoffice', () => ({ backofficeApi: { enterprise: api } }))

const alerts = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn(), confirm: vi.fn() }))
vi.mock('~/composables/useAlert', () => ({ useAlert: () => alerts }))

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }))
mockNuxtImport('useRouter', () => () => router)
mockNuxtImport('useRoute', () => () => ({ params: { slug: 'qa-test', section: 'contract' }, query: {}, path: '/admin/enterprise/qa-test/contract' }))

import { useBackofficeEnterpriseMutations } from '~/composables/query/useBackofficeEnterprise.js'
import NewCustomerPage from '~/pages/admin/enterprise/new.vue'
import EnterpriseContractPanel from '~/components/backoffice/enterprise/EnterpriseContractPanel.vue'
import EnterpriseOverview from '~/components/backoffice/enterprise/EnterpriseOverview.vue'
import EnterpriseHoursPanel from '~/components/backoffice/enterprise/EnterpriseHoursPanel.vue'
import EnterpriseResponsesPanel from '~/components/backoffice/enterprise/EnterpriseResponsesPanel.vue'
import EnterpriseNotesPanel from '~/components/backoffice/enterprise/EnterpriseNotesPanel.vue'
import EnterpriseGrantModal from '~/components/backoffice/enterprise/EnterpriseGrantModal.vue'
import EnterpriseEntitlementsPanel from '~/components/backoffice/enterprise/EnterpriseEntitlementsPanel.vue'

const stubs = {
  UIcon: true,
  USkeleton: true,
  EnterpriseDocuments: true,
  EnterpriseNoContract: true,
  NuxtLink: { props: ['to'], template: '<a :href="to"><slot /></a>' },
  UCard: { template: '<section><slot name="header" /><slot /><slot name="footer" /></section>' },
  UBadge: { template: '<span v-bind="$attrs"><slot /></span>' },
  UButton: {
    props: ['label', 'disabled', 'loading', 'to'],
    emits: ['click'],
    template: '<button type="button" v-bind="$attrs" :data-to="to" :disabled="disabled" @click="$emit(\'click\')">{{ label }}<slot /></button>',
  },
  UAlert: {
    props: ['title', 'description', 'color'],
    template: '<div role="alert" v-bind="$attrs" :data-color="color"><p class="alert-title">{{ title }}</p><p v-if="description" class="alert-description">{{ description }}</p><slot name="actions" /></div>',
  },
  UModal: {
    props: ['open', 'title', 'description'],
    emits: ['update:open'],
    template: '<div v-if="open" data-testid="modal"><slot name="body" /><slot name="footer" /></div>',
  },
  UFormField: {
    props: ['label', 'error', 'description', 'required'],
    template: '<label><span class="field-label">{{ label }}</span><slot /><span v-if="error" class="field-error">{{ error }}</span></label>',
  },
  UInput: {
    props: ['modelValue', 'disabled'],
    emits: ['update:modelValue'],
    template: '<input v-bind="$attrs" :disabled="disabled" :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)">',
  },
  UInputNumber: {
    props: ['modelValue', 'min', 'max'],
    emits: ['update:modelValue'],
    template: '<input type="number" v-bind="$attrs" :value="modelValue" @input="$emit(\'update:modelValue\', Number($event.target.value))">',
  },
  UTextarea: {
    props: ['modelValue'],
    emits: ['update:modelValue'],
    template: '<textarea v-bind="$attrs" :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)" />',
  },
  UCheckbox: {
    props: ['modelValue', 'label', 'description'],
    emits: ['update:modelValue'],
    template: '<input type="checkbox" v-bind="$attrs" :checked="modelValue" @change="$emit(\'update:modelValue\', $event.target.checked)">',
  },
  USwitch: {
    props: ['modelValue', 'label', 'description'],
    emits: ['update:modelValue'],
    template: '<input type="checkbox" role="switch" v-bind="$attrs" :checked="modelValue" @change="$emit(\'update:modelValue\', $event.target.checked)">',
  },
  URadioGroup: { props: ['modelValue', 'items', 'ui'], template: '<div v-bind="$attrs" :data-ui-base="ui && ui.base" />' },
  USelect: {
    props: ['modelValue', 'items', 'disabled', 'placeholder'],
    emits: ['update:modelValue'],
    template: `<select v-bind="$attrs" :disabled="disabled" :value="modelValue === undefined ? '' : String(modelValue)"
      @change="$emit('update:modelValue', (items || []).find((item) => String(item.value) === $event.target.value)?.value)">
      <option value="">{{ placeholder }}</option>
      <option v-for="item in items" :key="item.value" :value="String(item.value)">{{ item.label }}</option>
    </select>`,
  },
}

let client: QueryClient

function mountWith(component: unknown, props: Record<string, unknown> = {}, attachTo?: HTMLElement) {
  return mount(component as never, {
    attachTo,
    props,
    global: { plugins: [[VueQueryPlugin, { queryClient: client }]], stubs },
  })
}

/** A $fetch-style rejection: the status on the error, the body under `data`. */
function httpError(status: number, message = 'הפעולה נכשלה') {
  return Object.assign(new Error(`[POST] ${status}`), { status, statusCode: status, data: { message } })
}

/**
 * axe's definition-list rule: a <dl> holds either dt/dd groups or divs, and each div holds
 * exactly one group, one or more dt then one or more dd. Anything else inside it, such as a
 * <p> for a tile's hint, is announced outside the term it belongs to.
 */
function expectWellFormedDefinitionLists(wrapper: ReturnType<typeof mountWith>) {
  const lists = wrapper.findAll('dl').map((node) => node.element)
  expect(lists.length).toBeGreaterThan(0)
  const tags = (element: Element) => Array.from(element.children)
    .map((child) => child.tagName)
    .filter((tag) => tag !== 'SCRIPT' && tag !== 'TEMPLATE')
    .map((tag) => `${tag} `)
    .join('')
  for (const list of lists) {
    if (Array.from(list.children).some((child) => child.tagName === 'DIV')) {
      expect(tags(list), list.outerHTML).toMatch(/^(?:DIV )+$/)
      for (const group of Array.from(list.children).filter((child) => child.tagName === 'DIV')) {
        expect(tags(group), group.outerHTML).toMatch(/^(?:DT )+(?:DD )+$/)
      }
    } else {
      expect(tags(list), list.outerHTML).toMatch(/^(?:(?:DT )+(?:DD )+)*$/)
    }
  }
}

const CUSTOMER = {
  id: 3,
  slug: 'qa-test',
  name: 'לקוח בדיקה',
  legal_name: null,
  status: 'active',
  tax_id: null,
  billing_email: 'billing@example.test',
  billing_address: null,
  contacts: [],
  contracts: [],
  current_contract: null,
}

beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  for (const mock of [...Object.values(api), ...Object.values(alerts), router.push, router.replace]) mock.mockReset()
  router.push.mockResolvedValue(undefined)
  api.notes.mockResolvedValue({ data: [] })
})

describe('a failed write leaves the console honest', () => {
  function mutations() {
    let captured: ReturnType<typeof useBackofficeEnterpriseMutations> | null = null
    mountWith(defineComponent({
      setup() {
        captured = useBackofficeEnterpriseMutations()
        return () => h('div')
      },
    }))
    return captured as unknown as ReturnType<typeof useBackofficeEnterpriseMutations>
  }

  it.each([
    ['a validation error', httpError(422)],
    ['a refusal', httpError(403)],
    ['a conflict', httpError(409)],
    ['a step-up the operator cancelled', { i18nKey: 'admin.backoffice.enterprise.errors.step_up_cancelled' }],
  ])('keeps what is on screen after %s, so the operator can correct and resend', async (_label, error) => {
    const { createCustomer } = mutations()
    const invalidate = vi.spyOn(client, 'invalidateQueries')
    api.createCustomer.mockRejectedValue(error)

    await expect(createCustomer.mutateAsync({ name: 'לקוח', slug: 'qa-test' })).rejects.toBe(error)
    expect(invalidate).not.toHaveBeenCalled()
  })

  it.each([
    ['a server error', httpError(500)],
    ['an error answered upstream', { response: { status: 503 } }],
    ['a dropped connection', new Error('Failed to fetch')],
  ])('refetches after %s, which may have applied the write before failing', async (_label, error) => {
    const { createCustomer } = mutations()
    const invalidate = vi.spyOn(client, 'invalidateQueries')
    api.createCustomer.mockRejectedValue(error)

    await expect(createCustomer.mutateAsync({ name: 'לקוח', slug: 'qa-test' })).rejects.toBe(error)
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['backoffice', 'enterprise'] })
  })

  it('refetches the console after a write lands', async () => {
    const { createCustomer } = mutations()
    const invalidate = vi.spyOn(client, 'invalidateQueries')
    api.createCustomer.mockResolvedValue({ data: { slug: 'qa-test' } })

    await createCustomer.mutateAsync({ name: 'לקוח', slug: 'qa-test' })
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['backoffice', 'enterprise'] })
  })
})

describe('new customer: a failed draft contract', () => {
  async function fillAndSubmit(wrapper: ReturnType<typeof mountWith>) {
    await wrapper.get('[data-testid="enterprise-new-name"]').setValue('  לקוח בדיקה  ')
    await wrapper.get('[data-testid="enterprise-new-slug"]').setValue('qa-test')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
  }

  it('keeps the customer it created, links to it, and offers to retry only the draft', async () => {
    api.createCustomer.mockResolvedValue({ data: { slug: 'qa-test' } })
    api.createContract.mockRejectedValueOnce(httpError(500, 'יצירת הטיוטה נכשלה'))
    const wrapper = mountWith(NewCustomerPage)
    await flushPromises()

    await fillAndSubmit(wrapper)

    expect(api.createCustomer).toHaveBeenCalledTimes(1)
    expect(api.createCustomer).toHaveBeenCalledWith(expect.objectContaining({ name: 'לקוח בדיקה', slug: 'qa-test' }))
    const error = wrapper.get('[data-testid="enterprise-new-error"]')
    expect(error.get('.alert-title').text()).toBe('admin.backoffice.enterprise.create.contract_failed')
    expect(error.get('.alert-description').text()).toBe('יצירת הטיוטה נכשלה')
    expect(wrapper.get('[data-testid="enterprise-new-open-customer"]').attributes('data-to')).toBe('/admin/enterprise/qa-test')
    expect(wrapper.get('[data-testid="enterprise-new-name"]').attributes('disabled')).toBeDefined()
    expect(wrapper.get('[data-testid="enterprise-new-slug"]').attributes('disabled')).toBeDefined()
    expect(wrapper.get('[data-testid="enterprise-new-submit"]').text()).toBe('admin.backoffice.enterprise.create.retry_contract')
    expect(router.push).not.toHaveBeenCalled()

    api.createContract.mockResolvedValueOnce({ data: { id: 9 } })
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(api.createCustomer).toHaveBeenCalledTimes(1)
    expect(api.createContract).toHaveBeenCalledTimes(2)
    expect(api.createContract).toHaveBeenLastCalledWith('qa-test', { quote_number: null, price_agorot: 840000 })
    expect(alerts.success).toHaveBeenCalledWith('admin.backoffice.enterprise.create.created')
    expect(router.push).toHaveBeenCalledWith('/admin/enterprise/qa-test/contract')
  })

  it('says why a customer was refused, and leaves the form editable', async () => {
    api.createCustomer.mockRejectedValue(httpError(422, 'הכתובת qa-test כבר בשימוש'))
    const wrapper = mountWith(NewCustomerPage)
    await flushPromises()

    await fillAndSubmit(wrapper)

    expect(api.createContract).not.toHaveBeenCalled()
    const error = wrapper.get('[data-testid="enterprise-new-error"]')
    expect(error.get('.alert-title').text()).toBe('הכתובת qa-test כבר בשימוש')
    expect(error.find('.alert-description').exists()).toBe(false)
    expect(wrapper.find('[data-testid="enterprise-new-open-customer"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="enterprise-new-name"]').attributes('disabled')).toBeUndefined()
    expect(wrapper.get('[data-testid="enterprise-new-submit"]').text()).toBe('admin.backoffice.enterprise.create.submit')
  })
})

describe('activating a contract on a PO', () => {
  const DRAFT = {
    id: 9,
    status: 'draft',
    phase: 'draft',
    revision: 1,
    quote_number: 'Q-2026-17',
    po_number: 'PO-1',
    payment_terms: 'net+30',
    price_agorot: 1000000,
    vat_bp: 1800,
    total_agorot: 1180000,
    starts_at: null,
    ends_at: null,
    features: {},
  }

  async function openActivation() {
    const wrapper = mountWith(EnterpriseContractPanel, { customer: CUSTOMER, contract: DRAFT, stepUpRequired: false })
    await flushPromises()
    await wrapper.get('[data-testid="enterprise-contract-activate"]').trigger('click')
    await flushPromises()
    return wrapper
  }

  it('prefills the PO from the draft and records it, trimmed, with the activation', async () => {
    api.activateContract.mockResolvedValue({ data: { ...DRAFT, status: 'active' } })
    const wrapper = await openActivation()

    const po = wrapper.get('[data-testid="enterprise-activate-po"]')
    expect((po.element as HTMLInputElement).value).toBe('PO-1')
    expect(po.attributes('maxlength')).toBe('64')

    await po.setValue(' 4500123 ')
    await wrapper.get('[data-testid="enterprise-activate-confirm"]').trigger('click')
    await flushPromises()

    expect(api.activateContract).toHaveBeenCalledWith(9, {
      starts_at: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
      po_number: '4500123',
      target: 'contract:9',
    })
    expect(alerts.success).toHaveBeenCalledWith('admin.backoffice.enterprise.contract.activated')
    expect(wrapper.find('[data-testid="enterprise-activate-po"]').exists()).toBe(false)
  })

  it('leaves a cleared PO out of the request rather than blanking it', async () => {
    api.activateContract.mockResolvedValue({ data: { ...DRAFT, status: 'active' } })
    const wrapper = await openActivation()

    await wrapper.get('[data-testid="enterprise-activate-po"]').setValue('   ')
    await wrapper.get('[data-testid="enterprise-activate-confirm"]').trigger('click')
    await flushPromises()

    expect(api.activateContract).toHaveBeenCalledTimes(1)
    expect(api.activateContract.mock.calls[0][1]).not.toHaveProperty('po_number')
  })

  it('keeps the dialog open with the reason when activation is refused', async () => {
    api.activateContract.mockRejectedValue(httpError(409, 'ללקוח כבר יש חוזה פעיל'))
    const wrapper = await openActivation()

    await wrapper.get('[data-testid="enterprise-activate-confirm"]').trigger('click')
    await flushPromises()

    expect(wrapper.find('[data-testid="enterprise-activate-po"]').exists()).toBe(true)
    expect(wrapper.text()).toContain('ללקוח כבר יש חוזה פעיל')
    expect(alerts.success).not.toHaveBeenCalled()
  })
})

describe('guided renewal allowances', () => {
  function legacy(quotas: Record<string, unknown> = { ai_units: 5000, messages: 0, hours: 20 }) {
    return { id: 9, status: 'active', phase: 'active', readiness_version: null, price_agorot: 840000, quotas }
  }

  async function openRenewal(contract = legacy(), contracts: Record<string, unknown>[] = [], attachTo?: HTMLElement) {
    const wrapper = mountWith(EnterpriseContractPanel, {
      customer: { ...CUSTOMER, current_contract: { id: 9 }, contracts },
      contract,
      stepUpRequired: false,
    }, attachTo)
    await wrapper.get('[data-testid="enterprise-contract-renew"]').trigger('click')
    await flushPromises()
    return wrapper
  }

  it('asks only for the missing allowance, never guesses it, and submits a new draft', async () => {
    api.renewContract.mockResolvedValue({ data: { id: 10 } })
    const contract = legacy()
    const wrapper = await openRenewal(contract)
    expect(api.renewContract).not.toHaveBeenCalled()
    const input = wrapper.get('[data-testid="enterprise-renewal-support_hours"]')
    expect((input.element as HTMLInputElement).value).toBe('')
    expect(wrapper.find('[data-testid="enterprise-renewal-ai_units"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="enterprise-renewal-confirm"]').attributes('disabled')).toBeDefined()
    expect(wrapper.get('[data-testid="enterprise-renewal-confirm"]').attributes('form')).toBe('enterprise-renewal-form')
    await input.setValue('12')
    await wrapper.get('[data-testid="enterprise-renewal-form"]').trigger('submit')
    await flushPromises()
    expect(api.renewContract).toHaveBeenCalledWith(9, { quotas: { support_hours: 12 } })
    expect(router.push).toHaveBeenCalledWith({ query: { contract: '10' } })
    expect(wrapper.find('[data-testid="enterprise-renewal-form"]').exists()).toBe(false)
    expect(contract.quotas).toEqual({ ai_units: 5000, messages: 0, hours: 20 })
  })

  it('shows invalid-value messages through the real button path and submits valid explicit zero', async () => {
    api.renewContract.mockResolvedValue({ data: { id: 10 } })
    const wrapper = await openRenewal(legacy({ ai_units: null, messages: null, hours: null }), [], document.body)
    const button = wrapper.get('[data-testid="enterprise-renewal-confirm"]').element as HTMLButtonElement
    const input = wrapper.get('[data-testid="enterprise-renewal-ai_units"]')
    expect(button.form).toBe(wrapper.get('[data-testid="enterprise-renewal-form"]').element)
    for (const [key, value] of Object.entries({ messages: '0', hours: '20', support_hours: '12' })) {
      await wrapper.get(`[data-testid="enterprise-renewal-${key}"]`).setValue(value)
    }
    for (const invalid of ['', '-1', '1.5', '100000001']) {
      await input.setValue(invalid)
      button.click()
      await flushPromises()
      expect(button.disabled).toBe(true)
      expect(api.renewContract).not.toHaveBeenCalled()
      if (invalid !== '') {
        expect(input.element.closest('label')?.querySelector('.field-error')?.textContent)
          .toBe('admin.backoffice.enterprise.contract.renewal_quota_invalid')
      }
    }
    for (const [key, value] of Object.entries({ ai_units: '100000000', messages: '0', hours: '20', support_hours: '12' })) {
      await wrapper.get(`[data-testid="enterprise-renewal-${key}"]`).setValue(value)
    }
    expect(button.disabled).toBe(false)
    expect(input.element.closest('label')?.querySelector('.field-error')).toBeNull()
    button.click()
    await flushPromises()
    expect(api.renewContract).toHaveBeenCalledWith(9, {
      quotas: { ai_units: 100000000, messages: 0, hours: 20, support_hours: 12 },
    })
  })

  it('keeps entered values and names every server-reported missing allowance in the toast', async () => {
    const failure = Object.assign(new Error('422'), {
      status: 422,
      data: {
        message: 'חסרות מכסות',
        errors: { 'quotas.ai_units': ['מכסת AI חסרה'], 'quotas.support_hours': ['מכסת תמיכה חסרה'] },
      },
    })
    api.renewContract.mockRejectedValueOnce(failure).mockResolvedValueOnce({ data: { id: 10 } })
    const wrapper = await openRenewal()
    await wrapper.get('[data-testid="enterprise-renewal-support_hours"]').setValue('12')
    await wrapper.get('[data-testid="enterprise-renewal-form"]').trigger('submit')
    await flushPromises()
    expect(alerts.error).toHaveBeenCalledWith('מכסת AI חסרה · מכסת תמיכה חסרה')
    expect(wrapper.get('[data-testid="enterprise-renewal-error"]').text()).toContain('מכסת תמיכה חסרה')
    expect((wrapper.get('[data-testid="enterprise-renewal-support_hours"]').element as HTMLInputElement).value).toBe('12')
    expect((wrapper.get('[data-testid="enterprise-renewal-ai_units"]').element as HTMLInputElement).value).toBe('')
    await wrapper.get('[data-testid="enterprise-renewal-ai_units"]').setValue('5000')
    await wrapper.get('[data-testid="enterprise-renewal-form"]').trigger('submit')
    await flushPromises()
    expect(api.renewContract).toHaveBeenLastCalledWith(9, { quotas: { ai_units: 5000, support_hours: 12 } })
  })

  it('keeps the existing shortcut when all bounded allowances are present, including zero', async () => {
    api.renewContract.mockResolvedValue({ data: { id: 10 } })
    const wrapper = await openRenewal(legacy({ ai_units: 5000, messages: 0, hours: 20, support_hours: 0 }))
    expect(wrapper.find('[data-testid="enterprise-renewal-form"]').exists()).toBe(false)
    expect(api.renewContract).toHaveBeenCalledWith(9, undefined)
  })

  it('opens an existing renewal without trying to overwrite it with new allowances', async () => {
    api.renewContract.mockResolvedValue({ data: { id: 10 } })
    const wrapper = await openRenewal(legacy(), [{ id: 10, renewed_from_id: 9, status: 'draft' }])
    expect(wrapper.find('[data-testid="enterprise-renewal-form"]').exists()).toBe(false)
    expect(api.renewContract).toHaveBeenCalledWith(9, undefined)
    expect(router.push).toHaveBeenCalledWith({ query: { contract: '10' } })
  })

  it('closes the quota dialog rather than applying its values to another contract', async () => {
    const wrapper = await openRenewal()
    await wrapper.get('[data-testid="enterprise-renewal-support_hours"]').setValue('12')
    await wrapper.setProps({ contract: { ...legacy(), id: 11 } })
    expect(wrapper.find('[data-testid="enterprise-renewal-form"]').exists()).toBe(false)
    expect(api.renewContract).not.toHaveBeenCalled()
  })
})

describe('hours bank: a done entry keeps its actual time', () => {
  const CONTRACT = { id: 9, status: 'active', hour_rate_agorot: 35000 }
  const entry = (id: number, status: string, actual: number | null) => ({
    id,
    status,
    title: `בקשה ${id}`,
    description: null,
    category: 'feature',
    deduct_from: 'bank',
    deductible: true,
    estimate_hours: 2,
    actual_hours: actual,
    workspace: null,
    link: null,
    approved_by_name: null,
  })

  async function mountHours(summaryOverrides: Record<string, unknown> = {}) {
    api.hours.mockResolvedValue({
      data: [entry(5, 'done', 2), entry(6, 'in_progress', 1), entry(7, 'estimate', null)],
      summary: { bank_hours: 20, used_hours: 2, remaining_hours: 18, committed_hours: 3, free_hours: 0, overage_hours: 0, overage_agorot: 0, ...summaryOverrides },
      hour_rate_agorot: 35000,
    })
    api.updateHours.mockResolvedValue({ data: {} })
    const wrapper = mountWith(EnterpriseHoursPanel, { customer: CUSTOMER, contract: CONTRACT, stepUpRequired: false })
    await flushPromises()
    return wrapper
  }

  it('will not save a done entry without its actual hours', async () => {
    const wrapper = await mountHours()
    await wrapper.get('[data-testid="enterprise-hours-5-edit"]').trigger('click')
    await flushPromises()

    const actual = wrapper.get('[data-testid="enterprise-hours-edit-actual"]')
    expect((actual.element as HTMLInputElement).value).toBe('2')
    await actual.setValue('')

    expect(wrapper.get('[data-testid="enterprise-hours-save"]').attributes('disabled')).toBeDefined()
    expect(wrapper.text()).toContain('admin.backoffice.enterprise.hours.actual_required')
    await wrapper.get('[data-testid="enterprise-hours-form"]').trigger('submit')
    await flushPromises()
    expect(api.updateHours).not.toHaveBeenCalled()

    await actual.setValue('1.5')
    expect(wrapper.get('[data-testid="enterprise-hours-save"]').attributes('disabled')).toBeUndefined()
    await wrapper.get('[data-testid="enterprise-hours-form"]').trigger('submit')
    await flushPromises()
    expect(api.updateHours).toHaveBeenCalledWith(5, expect.objectContaining({ actual_hours: 1.5 }))
  })

  it('retains work already in progress and leaves actual hours out of an estimate', async () => {
    const wrapper = await mountHours()
    await wrapper.get('[data-testid="enterprise-hours-6-edit"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-testid="enterprise-hours-edit-actual"]').setValue('')

    expect(wrapper.get('[data-testid="enterprise-hours-save"]').attributes('disabled')).toBeDefined()
    await wrapper.get('[data-testid="enterprise-hours-form"]').trigger('submit')
    await flushPromises()
    expect(api.updateHours).not.toHaveBeenCalled()

    await wrapper.get('[data-testid="enterprise-hours-7-edit"]').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-testid="enterprise-hours-edit-actual"]').exists()).toBe(false)
    await wrapper.get('[data-testid="enterprise-hours-form"]').trigger('submit')
    await flushPromises()
    expect(api.updateHours.mock.calls.at(-1)?.[0]).toBe(7)
    expect(api.updateHours.mock.calls.at(-1)?.[1]).not.toHaveProperty('actual_hours')
  })

  it('keeps its summary tiles to dt/dd groups (axe definition-list)', async () => {
    expectWellFormedDefinitionLists(await mountHours())
  })

  it('shows committed overage as its own hour count without changing accounting', async () => {
    const wrapper = await mountHours({ overage_committed_hours: 3.5 })
    const tile = wrapper.get('[data-testid="enterprise-hours-overage-committed"]')
    expect(tile.get('dt').text()).toBe('admin.backoffice.enterprise.hours.summary.overage_committed')
    expect(tile.get('dd').text()).toBe('3.5')
    expect(api.updateHours).not.toHaveBeenCalled()
  })

  it('does not turn an older payload without committed overage into a reported zero', async () => {
    const wrapper = await mountHours()
    expect(wrapper.get('[data-testid="enterprise-hours-overage-committed"] dd').text()).toBe('—')
  })
})

describe('a response threshold that is not watched', () => {
  it('shows neutral response volumes rather than a quota percentage or a zero threshold', async () => {
    api.responses.mockResolvedValue({
      threshold: null,
      data: { months: [{ month: '2026-01', count: 5 }, { month: '2026-02', count: 10 }], workspaces: [], forms: [] },
    })
    const wrapper = mountWith(EnterpriseResponsesPanel, {
      customer: CUSTOMER, contract: { id: 9, quotas: { responses_per_month: 10000 } },
    })
    await flushPromises()
    expect(wrapper.text()).toContain('admin.backoffice.enterprise.responses.no_threshold')
    expect(wrapper.text()).not.toContain('0%')
    const first = wrapper.get('[data-testid="enterprise-responses-2026-01"] .h-full')
    expect(first.attributes('style')).toContain('width: 50%')
    expect(first.classes()).toContain('bg-primary-500')
    expect(wrapper.findAll('.bg-red-500, .bg-amber-500')).toHaveLength(0)
  })

  it('shows the raw response count without a threshold or percentage on the overview', async () => {
    api.activity.mockResolvedValue({ data: [] })
    const wrapper = mountWith(EnterpriseOverview, {
      customer: { ...CUSTOMER, responses_month: 10, responses_threshold: null },
      contract: { id: 9, status: 'active', phase: 'active' },
    })
    await flushPromises()
    const kpi = wrapper.get('[data-testid="enterprise-kpi-responses"]')
    expect(kpi.get('dd').text()).toBe('10')
    expect(kpi.text()).not.toContain('%')
    expect(kpi.get('dd').classes()).not.toContain('text-red-700')
  })
})

describe('every dialog form submits on Enter', () => {
  function expectSubmitsForm(wrapper: ReturnType<typeof mountWith>, formId: string, buttonTestId: string) {
    const form = wrapper.get(`form#${formId}`)
    const button = wrapper.get(`[data-testid="${buttonTestId}"]`)
    expect(form.exists()).toBe(true)
    expect(button.attributes('type')).toBe('submit')
    expect(button.attributes('form')).toBe(formId)
    return form
  }

  it('adds an hours entry from its form', async () => {
    api.hours.mockResolvedValue({ data: [], summary: {}, hour_rate_agorot: 35000 })
    api.addHours.mockResolvedValue({ data: { id: 1 } })
    const wrapper = mountWith(EnterpriseHoursPanel, { customer: CUSTOMER, contract: { id: 9, status: 'active' }, stepUpRequired: false })
    await flushPromises()
    await wrapper.get('[data-testid="enterprise-hours-new"]').trigger('click')
    await flushPromises()

    const form = expectSubmitsForm(wrapper, 'enterprise-hours-form', 'enterprise-hours-save')
    await form.find('input').setValue('ייצוא רשימה')
    await form.trigger('submit')
    await flushPromises()

    expect(api.addHours).toHaveBeenCalledWith(9, expect.objectContaining({ title: 'ייצוא רשימה', category: 'feature' }))
  })

  it('sells a pack from the grant form', async () => {
    api.addGrant.mockResolvedValue({ data: { id: 1 } })
    const wrapper = mountWith(EnterpriseGrantModal, {
      open: true,
      contract: { id: 9, ai_pack_units: 1000, ai_pack_price_agorot: 100000 },
      stepUpRequired: false,
    })
    await flushPromises()

    const form = expectSubmitsForm(wrapper, 'enterprise-grant-form', 'enterprise-grant-submit')
    await form.trigger('submit')
    await flushPromises()

    expect(api.addGrant).toHaveBeenCalledWith(9, { metric: 'ai_units', kind: 'pack', packs: 1, target: 'contract:9' })
    expect(alerts.success).toHaveBeenCalledWith('admin.backoffice.enterprise.grants.pack_added')
  })

  it('adds a contact from the contact form', async () => {
    api.addContact.mockResolvedValue({ data: { id: 1 } })
    const wrapper = mountWith(EnterpriseNotesPanel, { customer: CUSTOMER, contract: null, stepUpRequired: false })
    await flushPromises()
    await wrapper.get('[data-testid="enterprise-contact-new"]').trigger('click')
    await flushPromises()

    const form = expectSubmitsForm(wrapper, 'enterprise-contact-form', 'enterprise-contact-save')
    await form.find('input').setValue('דנה כהן')
    await form.trigger('submit')
    await flushPromises()

    expect(api.addContact).toHaveBeenCalledWith('qa-test', expect.objectContaining({ name: 'דנה כהן', email: null }))
  })
})

/**
 * A URadioGroup's form-field label targets its root div, which a <label for> cannot name, so
 * each group carries an aria-label. Nuxt UI's unchecked ring is about 1.7:1 on the console's
 * neutral-900 card; the admin-dark ring keeps the control's edge at 3:1 or more (WCAG 1.4.11).
 */
describe('radio groups in the console are named and visible', () => {
  it('names the overage policy after its visible field label', async () => {
    const wrapper = mountWith(EnterpriseEntitlementsPanel, {
      customer: CUSTOMER,
      contract: { id: 9, status: 'active', tier: 'enterprise', ai_overage_policy: 'pause', quotas: {}, features: {}, ai_weights: {} },
      stepUpRequired: false,
    })
    await flushPromises()

    const group = wrapper.get('[data-testid="enterprise-overage-policy"]')
    const fieldLabel = group.element.closest('label')?.querySelector('.field-label')?.textContent?.trim()
    expect(fieldLabel).toBe('admin.backoffice.enterprise.fields.overage_policy')
    expect(group.attributes('aria-label')).toBe(fieldLabel)
    expect(group.attributes('data-ui-base')).toContain('admin-dark:ring-neutral-500')
  })

  it('names the grant kind choice', async () => {
    const wrapper = mountWith(EnterpriseGrantModal, {
      open: true,
      contract: { id: 9, ai_pack_units: 1000, ai_pack_price_agorot: 100000 },
      stepUpRequired: false,
    })
    await flushPromises()

    const group = wrapper.get('[data-testid="enterprise-grant-kind"]')
    expect(group.attributes('aria-label')).toBe('admin.backoffice.enterprise.grants.kind_label')
    expect(group.attributes('data-ui-base')).toContain('admin-dark:ring-neutral-500')
  })
})

describe('customer details survive a refetch', () => {
  it('keeps an unsaved edit when the customer refetches unchanged, and takes only what the server changed', async () => {
    const wrapper = mountWith(EnterpriseNotesPanel, { customer: CUSTOMER, contract: null, stepUpRequired: false })
    await flushPromises()

    const name = wrapper.get('[data-testid="enterprise-detail-name"]')
    await name.setValue('לקוח בדיקה בע״מ')

    await wrapper.setProps({ customer: { ...CUSTOMER, contacts: [{ id: 1, name: 'דנה כהן' }] } })
    await flushPromises()
    expect((name.element as HTMLInputElement).value).toBe('לקוח בדיקה בע״מ')

    await wrapper.setProps({ customer: { ...CUSTOMER, billing_email: 'ap@example.test' } })
    await flushPromises()
    expect((name.element as HTMLInputElement).value).toBe('לקוח בדיקה בע״מ')
    expect((wrapper.get('[data-testid="enterprise-detail-billing-email"]').element as HTMLInputElement).value).toBe('ap@example.test')

    api.updateCustomer.mockResolvedValue({ data: {} })
    await wrapper.get('[data-testid="enterprise-customer-details"]').trigger('submit')
    await flushPromises()
    expect(api.updateCustomer).toHaveBeenCalledWith('qa-test', { name: 'לקוח בדיקה בע״מ' })
  })
})

describe('a cancelled contract', () => {
  const CANCELLED = {
    id: 9,
    status: 'cancelled',
    phase: 'closed',
    revision: 4,
    quote_number: 'Q-2026-17',
    po_number: 'PO-1',
    invoice_number: null,
    payment_terms: 'net+30',
    price_agorot: 1000000,
    vat_bp: 1800,
    total_agorot: 1180000,
    starts_at: '2026-10-01T00:00:00+00:00',
    ends_at: '2027-10-01T00:00:00+00:00',
    grace_ends_at: '2027-10-15T00:00:00+00:00',
    export_ends_at: '2027-11-14T00:00:00+00:00',
    cancelled_at: '2026-10-23T09:30:00+00:00',
    days_left: 343,
    renewal_due: false,
    pool_open: false,
    auto_renew: false,
    renewal_notice_days: 60,
    grace_days: 14,
    export_days: 30,
    features: {},
  }
  /** The same contract while it ran, for the contrast. */
  const LIVE = { ...CANCELLED, status: 'active', phase: 'active', cancelled_at: null, pool_open: true }
  const TERM_FIELDS = ['starts-at', 'ends-at', 'renewal-days', 'grace-days', 'export-days', 'auto-renew']

  function customerWith(currentId: number) {
    return {
      ...CUSTOMER,
      current_contract: { id: currentId, status: currentId === 9 ? 'cancelled' : 'active', phase: currentId === 9 ? 'closed' : 'active' },
      summary: null,
      hours_summary: null,
      recent_alerts: [],
      recent_ledger: [],
      responses_month: 0,
      responses_threshold: null,
      workspaces_count: 1,
      revenue_agorot: 0,
      margin_agorot: null,
    }
  }

  function fieldInput(wrapper: ReturnType<typeof mountWith>, label: string) {
    const field = wrapper.findAll('label').find((node) => node.find('.field-label').exists() && node.get('.field-label').text() === label)
    if (!field) throw new Error(`no field labelled ${label}`)
    return field.get('input')
  }

  beforeEach(() => {
    api.activity.mockResolvedValue({ data: [] })
  })

  it('reads as cancelled, locks its term and offers a new contract in its place', async () => {
    const wrapper = mountWith(EnterpriseContractPanel, { customer: customerWith(9), contract: CANCELLED, stepUpRequired: false })
    await flushPromises()

    expect(wrapper.get('[data-testid="enterprise-contract-state"]').text()).toBe('admin.backoffice.enterprise.phase.cancelled')
    expect(wrapper.get('[data-testid="enterprise-contract-after-term"]').text()).toBe('admin.backoffice.enterprise.contract.cancelled_line')
    for (const field of TERM_FIELDS) {
      expect(wrapper.get(`[data-testid="enterprise-billing-${field}"]`).attributes('disabled'), field).toBeDefined()
    }
    expect(wrapper.find('[data-testid="enterprise-billing-term-locked"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="enterprise-contract-cancel"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="enterprise-contract-renew"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="enterprise-contract-activate"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="enterprise-contract-create-card"]').text()).toContain('admin.backoffice.enterprise.contract.create_after_cancel')
  })

  it('leaves the term of a live contract editable and offers no new contract', async () => {
    const wrapper = mountWith(EnterpriseContractPanel, { customer: customerWith(9), contract: LIVE, stepUpRequired: false })
    await flushPromises()

    expect(wrapper.get('[data-testid="enterprise-contract-state"]').text()).toBe('admin.backoffice.enterprise.phase.active')
    for (const field of TERM_FIELDS) {
      expect(wrapper.get(`[data-testid="enterprise-billing-${field}"]`).attributes('disabled'), field).toBeUndefined()
    }
    expect(wrapper.find('[data-testid="enterprise-billing-term-locked"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="enterprise-contract-create-card"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="enterprise-contract-cancel"]').exists()).toBe(true)
  })

  it('still records its billing, sending only the field that changed', async () => {
    api.updateContract.mockResolvedValue({ data: { ...CANCELLED, invoice_number: 'INV-7', revision: 5 } })
    const wrapper = mountWith(EnterpriseContractPanel, { customer: customerWith(9), contract: CANCELLED, stepUpRequired: false })
    await flushPromises()

    await fieldInput(wrapper, 'admin.backoffice.enterprise.fields.invoice_number').setValue('INV-7')
    await wrapper.get('[data-testid="enterprise-billing-form"]').trigger('submit')
    await flushPromises()

    expect(api.updateContract).toHaveBeenCalledTimes(1)
    expect(api.updateContract).toHaveBeenCalledWith(9, { invoice_number: 'INV-7' })
    expect(alerts.success).toHaveBeenCalledWith('admin.backoffice.enterprise.contract.saved')
    expect(alerts.error).not.toHaveBeenCalled()
  })

  it('lets the payment terms run in the script they are written in, and keeps the reference numbers left to right', async () => {
    const wrapper = mountWith(EnterpriseContractPanel, { customer: customerWith(9), contract: LIVE, stepUpRequired: false })
    await flushPromises()

    // "שוטף+30" reads right to left and "net 30" left to right; a PO or invoice number is always LTR.
    expect(fieldInput(wrapper, 'admin.backoffice.enterprise.fields.payment_terms').attributes('dir')).toBe('auto')
    expect(fieldInput(wrapper, 'admin.backoffice.enterprise.fields.po_number').attributes('dir')).toBe('ltr')
    expect(fieldInput(wrapper, 'admin.backoffice.enterprise.fields.invoice_number').attributes('dir')).toBe('ltr')
  })

  it('offers no new contract from a past one, once another contract is current', async () => {
    const wrapper = mountWith(EnterpriseContractPanel, { customer: customerWith(12), contract: CANCELLED, stepUpRequired: false })
    await flushPromises()

    expect(wrapper.get('[data-testid="enterprise-contract-state"]').text()).toBe('admin.backoffice.enterprise.phase.cancelled')
    expect(wrapper.find('[data-testid="enterprise-contract-create-card"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="enterprise-billing-term-locked"]').exists()).toBe(true)
  })

  it('stops the day count on the overview and says why the pools are closed', async () => {
    const wrapper = mountWith(EnterpriseOverview, { customer: customerWith(9), contract: CANCELLED, stepUpRequired: false })
    await flushPromises()

    const days = wrapper.get('[data-testid="enterprise-kpi-days_left"]')
    expect(days.get('dd').text()).toBe('—')
    expect(days.text()).toContain('admin.backoffice.enterprise.overview.state_cancelled')
    expect(wrapper.get('[data-testid="enterprise-overview-pool-closed"]').text()).toBe('admin.backoffice.enterprise.history.pool_closed_current')
    expect(wrapper.find('[data-testid="enterprise-quick-pack"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="enterprise-ai-pause"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="enterprise-quick-evaluate"]').exists()).toBe(false)
  })

  it('counts the days left of a live term on the overview', async () => {
    const wrapper = mountWith(EnterpriseOverview, { customer: customerWith(9), contract: LIVE, stepUpRequired: false })
    await flushPromises()

    const days = wrapper.get('[data-testid="enterprise-kpi-days_left"]')
    expect(days.get('dd').text()).toBe('343')
    expect(days.text()).not.toContain('state_cancelled')
    expect(wrapper.find('[data-testid="enterprise-overview-pool-closed"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="enterprise-ai-pause"]').exists()).toBe(true)
  })

  it('keeps every definition list to dt/dd groups, the cancelled reason included (axe definition-list)', async () => {
    const overview = mountWith(EnterpriseOverview, { customer: customerWith(9), contract: CANCELLED, stepUpRequired: false })
    await flushPromises()

    const days = overview.get('[data-testid="enterprise-kpi-days_left"]')
    expect(days.findAll('dd').map((node) => node.text())).toEqual(['—', 'admin.backoffice.enterprise.overview.state_cancelled'])
    expectWellFormedDefinitionLists(overview)

    for (const [component, contract] of [[EnterpriseOverview, LIVE], [EnterpriseContractPanel, CANCELLED], [EnterpriseContractPanel, LIVE]] as const) {
      const wrapper = mountWith(component, { customer: customerWith(9), contract, stepUpRequired: false })
      await flushPromises()
      expectWellFormedDefinitionLists(wrapper)
    }
  })
})
