// @vitest-environment nuxt
import { afterEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { ref } from 'vue'
import CashCowAfterPurchaseTab from '~/components/cashcow/CashCowAfterPurchaseTab.vue'
import CashCowActivityTab from '~/components/cashcow/CashCowActivityTab.vue'

enableAutoUnmount(afterEach)

const stubs = {
  UButton: {
    props: ['disabled', 'loading', 'type', 'to'],
    emits: ['click'],
    template: '<a v-if="to" :href="to"><slot /></a><button v-else :type="type || \'button\'" :disabled="disabled || loading" @click="$emit(\'click\', $event)"><slot /></button>',
  },
  UIcon: true,
  USkeleton: { template: '<div data-skeleton />' },
  UBadge: { template: '<span data-badge><slot /></span>' },
  UInput: {
    props: ['modelValue', 'id', 'size', 'icon', 'placeholder'],
    emits: ['update:modelValue'],
    template: '<input :id="id" :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)" />',
  },
  USwitch: {
    props: ['modelValue', 'label', 'disabled'],
    emits: ['update:modelValue'],
    template: '<label><input type="checkbox" role="switch" :checked="modelValue" :disabled="disabled" @change="$emit(\'update:modelValue\', $event.target.checked)" />{{ label }}</label>',
  },
  SegmentedControl: {
    props: ['modelValue', 'options'],
    emits: ['update:modelValue'],
    template: '<div data-segmented><button v-for="option in options" :key="option.value" type="button" :aria-pressed="option.value === modelValue" @click="$emit(\'update:modelValue\', option.value)">{{ option.label }}</button></div>',
  },
}

function button(wrapper: ReturnType<typeof mount>, text: string) {
  return wrapper.findAll('button').find((candidate) => candidate.text().trim().startsWith(text))
}

const FORMS = [
  { id: 21, title: 'הצהרת בריאות', visibility: 'public', is_closed: false, edit_url: '#' },
  { id: 22, title: 'הסכם שירות', visibility: 'draft', is_closed: false, edit_url: '#' },
]

const FIELDS = {
  fields: [
    { id: 'name', name: 'שם מלא', type: 'text', hidden: false, prefillable: true },
    { id: 'mail', name: 'אימייל', type: 'email', hidden: false, prefillable: true },
    { id: 'phone', name: 'טלפון', type: 'phone_number', hidden: false, prefillable: true },
    { id: 'order', name: 'מספר הזמנה', type: 'text', hidden: true, prefillable: true },
    { id: 'sig', name: 'חתימה', type: 'signature', hidden: false, prefillable: false },
  ],
  has_signature: true,
}

const ORDER_KEYS = [
  { key: 'customer_full_name', label: 'שם מלא' },
  { key: 'customer_email', label: 'אימייל' },
  { key: 'customer_phone', label: 'טלפון' },
  { key: 'order_id', label: 'מספר הזמנה' },
]

const STATUSES = [
  { code: 4, label: 'שולם' },
  { code: 6, label: 'נשלח' },
]

function rule(overrides: Record<string, unknown> = {}) {
  return {
    id: 7,
    form_id: 21,
    form: { id: 21, title: 'הצהרת בריאות', slug: 'health' },
    mode: 'fill',
    status: 'active',
    pause_reason: null,
    pause_message: null,
    statuses: [4],
    product_filter: null,
    field_map: { customer_email: 'mail' },
    send_sms: false,
    delay_minutes: 0,
    last_30_days: { sent: 12, attention: 0 },
    ...overrides,
  }
}

function app({ automations = [] as any[], plan = { after_purchase: true, phone_delivery: true }, attestation = null as any } = {}) {
  const api = {
    get: vi.fn((path: string) => {
      if (path === '/automations') {
        return Promise.resolve({ automations, plan, sms_attestation: attestation, order_keys: ORDER_KEYS, statuses: STATUSES })
      }
      if (path === '/forms') return Promise.resolve({ forms: FORMS, create_url: 'https://formy.co.il/forms/create' })
      if (path.startsWith('/forms/')) return Promise.resolve(FIELDS)
      if (path === '/orders/recent') {
        return Promise.resolve({
          available: true,
          orders: [{
            id: 90231,
            customer_first_name: 'דנה',
            products: [{ id: 5101, name: 'סדנת קרמיקה' }],
            values: { customer_full_name: 'דנה כהן', customer_email: 'dana@example.test', customer_phone: '052-234-5678', order_id: '90231' },
          }],
        })
      }
      if (path === '/catalog/products') return Promise.resolve({ available: false, products: [] })
      return Promise.resolve({})
    }),
    post: vi.fn((path: string, body: any) => {
      if (path === '/sms-attestation') return Promise.resolve({ sms_attestation: { at: '2026-10-16T09:00:00Z' } })
      if (path.endsWith('/test')) return Promise.resolve({ sent_to: 'noa@example.test', sent: true })
      return Promise.resolve({ automation: rule({ id: 8, ...body, form: { id: body.form_id, title: 'הצהרת בריאות' } }) })
    }),
    put: vi.fn((_path: string, body: any) => Promise.resolve({ automation: rule({ ...automations[0], status: body.status || 'active', pause_reason: null, pause_message: null }) })),
    delete: vi.fn(() => Promise.resolve({ archived: true })),
  }
  return {
    api,
    store: ref({ name: 'הסדנה של נועה', url: 'https://www.noa.example' }),
    connection: ref({ linked_by: 'נועה' }),
    fail: vi.fn(),
  }
}

describe('after purchase', () => {
  it('waits until the tab is shown before asking for anything', async () => {
    const instance = app()
    const wrapper = mount(CashCowAfterPurchaseTab, { props: { app: instance, active: false }, global: { stubs } })
    await flushPromises()
    expect(instance.api.get).not.toHaveBeenCalled()

    await wrapper.setProps({ active: true })
    await flushPromises()
    expect(instance.api.get).toHaveBeenCalledWith('/automations')
  })

  it('shows what the feature does and where to upgrade on a plan without it', async () => {
    const wrapper = mount(CashCowAfterPurchaseTab, {
      props: { app: app({ plan: { after_purchase: false, phone_delivery: false } }) },
      global: { stubs },
    })
    await flushPromises()

    expect(wrapper.text()).toContain('בחבילת לייט ומעלה')
    const upgrade = wrapper.find('a[href*="/pricing"]')
    expect(upgrade.exists()).toBe(true)
    expect(upgrade.attributes('href')).toContain('utm_source=cashcow')
    expect(button(wrapper, 'הגדרת שליחה ראשונה')).toBeUndefined()
  })

  it('sets up a first rule with the order details already matched to the form', async () => {
    const instance = app()
    const wrapper = mount(CashCowAfterPurchaseTab, { props: { app: instance }, global: { stubs } })
    await flushPromises()

    expect(wrapper.text()).toContain('עוד לא נשלח שום דבר אחרי רכישה')
    await button(wrapper, 'הגדרת שליחה ראשונה')!.trigger('click')
    await flushPromises()

    await wrapper.find('form').trigger('submit')
    expect(wrapper.find('[role="alert"]').text()).toContain('בחרו טופס.')
    expect(instance.api.post).not.toHaveBeenCalled()

    await wrapper.findAll('input[type="radio"]').find((input) => input.attributes('value') === '21')!.setValue(true)
    await flushPromises()

    // The editor guessed the mapping from the field names and types, and shows the latest order beside it.
    const selects = wrapper.findAll('select')
    expect(selects.map((select) => (select.element as HTMLSelectElement).value)).toEqual(['customer_full_name', 'customer_email', 'customer_phone', 'order_id'])
    expect(wrapper.text()).toContain('dana@example.test')
    expect(wrapper.text()).toContain('שדה מוסתר בטופס')
    // A detail already used by one field is not offered to another.
    const emailOption = selects[0].findAll('option').find((option) => option.attributes('value') === 'customer_email')!
    expect(emailOption.attributes('disabled')).toBeDefined()

    // The preview speaks as the store, with the customer's own order number.
    expect(wrapper.text()).toContain('הסדנה של נועה — השלמת ההזמנה שלכם: הצהרת בריאות')
    expect(wrapper.find('aside bdi[dir="ltr"]').text()).toBe('90231')

    await wrapper.find('form').trigger('submit')
    await flushPromises()

    expect(instance.api.post).toHaveBeenCalledWith('/automations', expect.objectContaining({
      form_id: 21,
      mode: 'fill',
      statuses: [4],
      product_filter: null,
      send_sms: false,
      delay_minutes: 0,
      field_map: { customer_full_name: 'name', customer_email: 'mail', customer_phone: 'phone', order_id: 'order' },
    }))
    expect(wrapper.text()).toContain('השליחה פעילה ותתחיל מההזמנה הבאה')
  })

  it('texts the invitation only once the merchant vouches for consent', async () => {
    const instance = app()
    const wrapper = mount(CashCowAfterPurchaseTab, { props: { app: instance }, global: { stubs } })
    await flushPromises()
    await button(wrapper, 'הגדרת שליחה ראשונה')!.trigger('click')
    await wrapper.findAll('input[type="radio"]').find((input) => input.attributes('value') === '21')!.setValue(true)
    await flushPromises()

    const sms = wrapper.findAll('label').find((label) => label.text().includes('גם ב-SMS'))!
    await sms.find('input').setValue(true)
    expect(wrapper.text()).toContain('הלקוחות שלנו הסכימו לקבל מאיתנו הודעות SMS')
    expect(wrapper.text()).toContain('וב-SMS:')

    await wrapper.find('form').trigger('submit')
    expect(wrapper.find('[role="alert"]').text()).toContain('אשרו שהלקוחות הסכימו')
    expect(instance.api.post).not.toHaveBeenCalled()

    const consent = wrapper.findAll('label').find((label) => label.text().includes('הלקוחות שלנו הסכימו'))!
    await consent.find('input').setValue(true)
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    expect(instance.api.post.mock.calls.map((call) => call[0])).toEqual(['/sms-attestation', '/automations'])
    expect(instance.api.post).toHaveBeenCalledWith('/sms-attestation', { accepted: true })
    expect(instance.api.post).toHaveBeenLastCalledWith('/automations', expect.objectContaining({ send_sms: true }))
  })

  it('asks before adding a signing step to a document, then adds it', async () => {
    const instance = app()
    instance.api.post.mockImplementationOnce(() => Promise.reject({ status: 422, data: { code: 'cashcow.sign_needs_step', message: 'x' } }))
    const wrapper = mount(CashCowAfterPurchaseTab, { props: { app: instance }, global: { stubs } })
    await flushPromises()
    await button(wrapper, 'הגדרת שליחה ראשונה')!.trigger('click')
    await flushPromises()

    await wrapper.findAll('label').find((option) => option.text().includes('לחתום על מסמך'))!.find('input[type="radio"]').setValue(true)
    // A draft can be signed: only the customer it is addressed to ever opens it.
    const draft = wrapper.findAll('input[type="radio"]').find((input) => input.attributes('value') === '22')!
    expect(draft.attributes('disabled')).toBeUndefined()
    await draft.setValue(true)
    await flushPromises()
    expect(wrapper.findAll('label').some((label) => label.text().includes('גם ב-SMS'))).toBe(false)

    await wrapper.find('form').trigger('submit')
    await flushPromises()
    expect(wrapper.text()).toContain('נוסיף למסמך שלב חתימה ללקוח')

    await button(wrapper, 'הוספת שלב חתימה ושמירה')!.trigger('click')
    await flushPromises()
    expect(instance.api.post).toHaveBeenLastCalledWith('/automations', expect.objectContaining({ form_id: 22, mode: 'sign', add_recipient_step: true }))
  })

  it('explains a pause in plain words and switches back on in one click', async () => {
    const paused = rule({ status: 'paused', pause_reason: 'form_unavailable', pause_message: 'השליחה הושהתה כי הטופס כבר לא מפורסם.' })
    const instance = app({ automations: [paused] })
    const wrapper = mount(CashCowAfterPurchaseTab, { props: { app: instance }, global: { stubs } })
    await flushPromises()

    expect(wrapper.text()).toContain('השליחה הושהתה כי הטופס כבר לא מפורסם.')
    expect(wrapper.text()).toContain('נשלח ללקוח למילוי, מיד, במייל · כל הזמנה במצב שולם')
    await button(wrapper, 'הפעלה מחדש')!.trigger('click')
    await flushPromises()

    expect(instance.api.put).toHaveBeenCalledWith('/automations/7', { status: 'active' })
    expect(wrapper.text()).not.toContain('השליחה הושהתה כי הטופס')
  })

  it('sends a changed document back through review rather than straight on', async () => {
    const instance = app({ automations: [rule({ status: 'paused', mode: 'sign', pause_reason: 'form_changed', pause_message: 'המסמך השתנה.' })] })
    const wrapper = mount(CashCowAfterPurchaseTab, { props: { app: instance }, global: { stubs } })
    await flushPromises()

    expect(wrapper.find('[role="switch"]').attributes('disabled')).toBeDefined()
    await button(wrapper, 'בדיקה והפעלה')!.trigger('click')
    await flushPromises()

    expect(instance.api.put).not.toHaveBeenCalled()
    expect(wrapper.find('h2').text()).toBe('עריכת השליחה')
  })

  it('sends a sample to the merchant and says where it went', async () => {
    const instance = app({ automations: [rule({ last_30_days: { sent: 3, attention: 2 } })] })
    const wrapper = mount(CashCowAfterPurchaseTab, { props: { app: instance }, global: { stubs } })
    await flushPromises()

    await button(wrapper, 'שליחת דוגמה אליי')!.trigger('click')
    await flushPromises()
    expect(instance.api.post).toHaveBeenCalledWith('/automations/7/test', {})
    expect(wrapper.find('bdi[dir="ltr"]').text()).toBe('noa@example.test')

    await button(wrapper, '2 הזמנות דורשות טיפול')!.trigger('click')
    expect(wrapper.emitted('navigate')![0]).toEqual([{ tab: 'activity', filter: 'attention' }])
  })
})

describe('activity', () => {
  function activityApp(items: any[], extra: Record<string, unknown> = {}) {
    return {
      api: {
        get: vi.fn((_path: string, _options?: any) => Promise.resolve({ items, page: 1, has_more: false, counts: { attention: 1 }, ...extra })),
        post: vi.fn(() => Promise.resolve({ item: { ...items[0], status: 'queued', reason: null, reason_message: null, can_retry: false } })),
      },
      fail: vi.fn(),
    }
  }

  const failed = {
    id: 31,
    status: 'failed',
    reason: 'quota',
    reason_message: 'הגעתם למכסת המסמכים החתומים החודשית.',
    can_retry: true,
    mode: 'sign',
    order: { number: '90231', customer_name: 'דנה כהן', total: 189, ordered_at: '2026-10-16T09:00:00Z' },
    form: { title: 'הסכם שירות', slug: 'agreement' },
    steps: { received_at: '2026-10-16T09:01:00Z', sent_at: null, opened_at: null, completed_at: null, completed_on_store: false },
    responses_url: 'https://formy.co.il/forms/agreement/show/submissions',
  }

  const signed = {
    ...failed,
    id: 32,
    status: 'sent',
    reason: null,
    reason_message: null,
    can_retry: false,
    order: { number: '90219', customer_name: 'מיכל אברהם', total: 119.8, ordered_at: '2026-10-15T09:00:00Z' },
    steps: { received_at: '2026-10-15T09:01:00Z', sent_at: '2026-10-15T09:02:00Z', opened_at: '2026-10-15T10:00:00Z', completed_at: '2026-10-15T10:05:00Z', completed_on_store: false },
  }

  it('lists each order with its trail, isolating numbers from the Hebrew around them', async () => {
    const instance = activityApp([failed, signed])
    const wrapper = mount(CashCowActivityTab, { props: { app: instance }, global: { stubs } })
    await flushPromises()

    expect(instance.api.get).toHaveBeenCalledWith('/activity', { query: { filter: 'all', page: 1 } })
    const rows = wrapper.findAll('ol[aria-label="הזמנות ומה נשלח בעקבותיהן"] > li')
    expect(rows).toHaveLength(2)
    expect(rows[0].find('bdi[dir="ltr"]').text()).toBe('#90231')
    expect(rows[0].text()).toContain('דורש טיפול')
    expect(rows[0].text()).toContain('הגעתם למכסת המסמכים החתומים החודשית.')
    expect(rows[1].text()).toContain('נחתם')
    expect(rows[1].find('a').attributes('href')).toBe('https://formy.co.il/forms/agreement/show/submissions')
    expect(wrapper.text()).toContain('דורשים טיפול (1)')
  })

  it('filters with plain radio buttons that never truncate', async () => {
    const instance = activityApp([failed])
    const wrapper = mount(CashCowActivityTab, { props: { app: instance }, global: { stubs } })
    await flushPromises()

    expect(wrapper.find('fieldset legend').text()).toBe('אילו הזמנות להציג')
    const attention = wrapper.findAll('input[type="radio"]').find((input) => input.attributes('value') === 'attention')!
    await attention.setValue(true)
    await flushPromises()

    expect(instance.api.get).toHaveBeenLastCalledWith('/activity', { query: { filter: 'attention', page: 1 } })
  })

  it('sends a failed order again from where it stopped', async () => {
    const instance = activityApp([failed])
    const wrapper = mount(CashCowActivityTab, { props: { app: instance }, global: { stubs } })
    await flushPromises()

    await button(wrapper, 'לשלוח שוב')!.trigger('click')
    await flushPromises()

    expect(instance.api.post).toHaveBeenCalledWith('/activity/31/retry', {})
    expect(wrapper.text()).toContain('ממתין לשליחה')
    expect(button(wrapper, 'לשלוח שוב')).toBeUndefined()
  })

  it('opens on what needs attention when another tab asks it to', async () => {
    const instance = activityApp([])
    const wrapper = mount(CashCowActivityTab, { props: { app: instance, active: false }, global: { stubs } })
    await flushPromises()
    expect(instance.api.get).not.toHaveBeenCalled()

    await wrapper.setProps({ request: { filter: 'attention', at: 1 }, active: true })
    await flushPromises()

    expect(instance.api.get).toHaveBeenCalledWith('/activity', { query: { filter: 'attention', page: 1 } })
    expect(wrapper.text()).toContain('הכול תקין')
  })
})
