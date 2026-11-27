// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { reactive } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { createI18n } from 'vue-i18n'
import he from '../../i18n/lang/he.json'
import en from '../../i18n/lang/en.json'

enableAutoUnmount(afterEach)

const api = vi.hoisted(() => ({ get: vi.fn(), preview: vi.fn(), update: vi.fn() }))
const gate = vi.hoisted(() => ({ allowed: true }))

vi.mock('~/api/forms', () => ({ formsApi: { autoNumber: api } }))
vi.mock('~/composables/query/useCurrentWorkspace', () => ({
  useCurrentWorkspace: () => ({ current: { value: { id: 1 } } }),
}))
vi.mock('~/composables/usePlanFeatureGate', async () => {
  const { ref } = await import('vue')
  return { usePlanFeatureGate: () => ({ isAllowed: ref(gate.allowed), requestUpgrade: vi.fn() }) }
})

// @ts-expect-error SFC imports do not carry TypeScript declarations.
import AutoNumberOptions from '~/components/open/forms/fields/components/AutoNumberOptions.vue'
import { useWorkingFormStore } from '~/stores/working_form'

const copy = he.editor.field_options.auto_number

function receiptField(overrides: Record<string, unknown> = {}) {
  return reactive({
    id: 'receipt', type: 'text', name: 'מספר קבלה', hidden: true,
    generates_auto_increment_id: true, auto_increment_prefix: '2027-', auto_increment_min_digits: 4,
    ...overrides,
  })
}

function liveState(overrides: Record<string, unknown> = {}) {
  return {
    available: true, next: 44, shared: false, definition_revision: 3, etag: '"form-9-v3"',
    fields: [{ id: 'receipt', name: 'מספר קבלה', prefix: '2027-', min_digits: 4, next_value: '2027-0044' }],
    ...overrides,
  }
}

function mountPanel(field: Record<string, unknown>, form: Record<string, unknown>, options: { attachTo?: Element } = {}) {
  const i18n = createI18n({ legacy: false, locale: 'he', messages: { he, en } })
  vi.stubGlobal('useI18n', () => i18n.global)
  return mount(AutoNumberOptions, {
    ...options,
    props: { field, form },
    global: {
      plugins: [i18n],
      stubs: {
        Icon: true,
        UIcon: true,
        USkeleton: true,
        ProTag: { template: '<span data-testid="pro-tag" />' },
        UButton: {
          inheritAttrs: false,
          props: ['label', 'disabled', 'loading'],
          emits: ['click'],
          template: '<button :data-testid="$attrs[\'data-testid\']" :disabled="disabled || loading" @click="$emit(\'click\')"><slot />{{ label }}</button>',
        },
      },
    },
  })
}

const input = (wrapper: ReturnType<typeof mountPanel>, name: string) => wrapper.get(`input[name="${name}"]`)

beforeEach(() => {
  setActivePinia(createPinia())
  gate.allowed = true
  api.get.mockReset()
  api.preview.mockReset()
  api.update.mockReset()
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('running-number panel', () => {
  it('previews a new form\'s first number and keeps its settings for the first save', async () => {
    const field = receiptField()
    const form = reactive({ properties: [field] })
    const wrapper = mountPanel(field, form)
    await flushPromises()

    expect(wrapper.get('[data-testid="auto-number-preview"]').text()).toContain(copy.preview_first)
    expect(wrapper.get('[data-testid="auto-number-preview-value"]').text()).toBe('2027-0001')
    expect(wrapper.text()).toContain(copy.unsaved_form)

    await input(wrapper, 'next').setValue('1044')
    await input(wrapper, 'prefix').setValue('R-')

    expect(useWorkingFormStore().pendingAutoNumberNext).toBe(1044)
    expect(field.auto_increment_prefix).toBe('R-')
    expect(wrapper.get('[data-testid="auto-number-preview-value"]').text()).toBe('R-1044')
    expect(api.get).not.toHaveBeenCalled()
    expect(wrapper.find('[data-testid="auto-number-save"]').exists()).toBe(false)
  })

  it('shows a saved form\'s next number and names the fields that share the counter', async () => {
    api.get.mockResolvedValue(liveState({ shared: true }))
    const field = receiptField()
    const other = receiptField({ id: 'reference', name: 'אסמכתא', auto_increment_prefix: 'R-' })
    const form = reactive({ id: 9, definition_revision: 3, properties: [field, other] })
    const wrapper = mountPanel(field, form)
    await flushPromises()

    expect(api.get).toHaveBeenCalledWith(9)
    expect(wrapper.get('[data-testid="auto-number-preview"]').text()).toContain(copy.preview_next)
    expect(wrapper.get('[data-testid="auto-number-preview-value"]').text()).toBe('2027-0044')
    expect(wrapper.get('[data-testid="auto-number-shared"]').text()).toContain('״אסמכתא״')
    expect((input(wrapper, 'next').element as HTMLInputElement).value).toBe('44')
    expect(wrapper.get('[data-testid="auto-number-new-series"]').exists()).toBe(true)
  })

  it('refuses a number a response already holds and offers the next free one', async () => {
    vi.useFakeTimers()
    api.get.mockResolvedValue(liveState())
    api.preview.mockResolvedValue({
      next: 2, conflict: { field_id: 'receipt', value: '2027-0002' },
      next_free: 45, next_free_values: [{ id: 'receipt', value: '2027-0045' }],
      fields: [{ id: 'receipt', value: '2027-0002' }],
    })
    const field = receiptField()
    const wrapper = mountPanel(field, reactive({ id: 9, definition_revision: 3, properties: [field] }))
    await flushPromises()

    await input(wrapper, 'next').setValue('2')
    await vi.advanceTimersByTimeAsync(400)
    await flushPromises()

    expect(api.preview).toHaveBeenCalledWith(9, { next: 2 })
    // The taken value is the next number's error, tied to the input for screen readers,
    // and the outcome line shows it as taken rather than promising it.
    const next = input(wrapper, 'next')
    expect(next.attributes('aria-invalid')).toBe('true')
    const errorId = next.attributes('aria-describedby')!.split(' ').find(id => id.endsWith('-error'))!
    expect(wrapper.get(`#${errorId}`).text()).toContain('2027-0002')
    expect(wrapper.get('[data-testid="auto-number-preview"]').text()).toContain(copy.preview_taken)
    expect(wrapper.get('[data-testid="auto-number-preview-value"]').classes()).toContain('line-through')
    expect(wrapper.get('[data-testid="auto-number-use-next-free"]').text()).toContain('2027-0045')
    expect(wrapper.get('[data-testid="auto-number-save"]').attributes('disabled')).toBeDefined()

    api.preview.mockResolvedValue({ next: 45, conflict: null, next_free: 45, next_free_values: [], fields: [{ id: 'receipt', value: '2027-0045' }] })
    await wrapper.get('[data-testid="auto-number-use-next-free"]').trigger('click')
    expect((input(wrapper, 'next').element as HTMLInputElement).value).toBe('45')
    await vi.advanceTimersByTimeAsync(400)
    await flushPromises()
    expect(wrapper.find('[data-testid="auto-number-conflict"]').exists()).toBe(false)
    expect(input(wrapper, 'next').attributes('aria-invalid')).toBeUndefined()
  })

  it('applies a new series in one request and keeps the editor\'s other edits unsaved', async () => {
    vi.useFakeTimers()
    api.get.mockResolvedValue(liveState())
    api.preview.mockResolvedValue({ next: 1, conflict: null, next_free: 1, next_free_values: [], fields: [{ id: 'receipt', value: '2028-0001' }] })
    api.update.mockResolvedValue({
      numbering: liveState({ next: 1, definition_revision: 4, fields: [{ id: 'receipt', name: 'מספר קבלה', prefix: '2028-', min_digits: 4, next_value: '2028-0001' }] }),
      form: { id: 9, definition_revision: 4, etag: '"form-9-v4"' },
    })
    const field = receiptField()
    const pendingEdit = reactive({ id: 'payer', type: 'text', name: 'שם המשלם (טיוטה)' })
    const form = reactive({ id: 9, definition_revision: 3, etag: '"form-9-v3"', busy: false, properties: [field, pendingEdit] })
    const wrapper = mountPanel(field, form)
    await flushPromises()

    await wrapper.get('[data-testid="auto-number-new-series"]').trigger('click')
    await input(wrapper, 'prefix').setValue('2028-')
    await vi.advanceTimersByTimeAsync(400)
    await flushPromises()
    expect(wrapper.get('[data-testid="auto-number-preview"]').text()).toContain(copy.preview_after_save)

    await wrapper.get('[data-testid="auto-number-save"]').trigger('click')
    await flushPromises()

    expect(api.update).toHaveBeenCalledTimes(1)
    expect(api.update).toHaveBeenCalledWith(9, {
      expected_revision: 3,
      next: 1,
      fields: [{ id: 'receipt', prefix: '2028-', min_digits: 4 }],
    })
    expect(form.definition_revision).toBe(4)
    expect(form.etag).toBe('"form-9-v4"')
    expect(form.busy).toBe(false)
    expect(field.auto_increment_prefix).toBe('2028-')
    expect(pendingEdit.name).toBe('שם המשלם (טיוטה)')
    expect(wrapper.get('[data-testid="auto-number-saved"]').text()).toContain('2028-0001')
  })

  it('names a number a response took while the owner was typing', async () => {
    vi.useFakeTimers()
    api.get.mockResolvedValue(liveState())
    api.preview.mockResolvedValue({ next: 46, conflict: null, next_free: 46, next_free_values: [], fields: [{ id: 'receipt', value: '2027-0046' }] })
    api.update.mockRejectedValue({
      status: 422,
      data: {
        code: 'auto_number_taken', conflict: { field_id: 'receipt', value: '2027-0046' },
        next_free: 47, next_free_values: [{ id: 'receipt', value: '2027-0047' }],
      },
    })
    const field = receiptField()
    const wrapper = mountPanel(field, reactive({ id: 9, definition_revision: 3, busy: false, properties: [field] }))
    await flushPromises()

    await input(wrapper, 'next').setValue('46')
    await vi.advanceTimersByTimeAsync(400)
    await flushPromises()
    await wrapper.get('[data-testid="auto-number-save"]').trigger('click')
    await flushPromises()

    expect(input(wrapper, 'next').attributes('aria-invalid')).toBe('true')
    expect(wrapper.get('[data-testid="auto-number-preview-value"]').text()).toBe('2027-0046')
    expect(wrapper.get('[data-testid="auto-number-use-next-free"]').text()).toContain('2027-0047')
  })

  it('says the number prints on the PDF, and undoes "web form only" in one tap', async () => {
    const field = receiptField()
    const wrapper = mountPanel(field, reactive({ properties: [field] }))
    await flushPromises()

    expect(wrapper.get('[data-testid="auto-number-pdf-note"]').text()).toContain(copy.pdf_prints)
    expect(wrapper.find('[data-testid="auto-number-print-on-pdf"]').exists()).toBe(false)

    field.pdf_display_mode = 'web_only'
    await flushPromises()
    expect(wrapper.get('[data-testid="auto-number-pdf-note"]').text()).toContain(copy.pdf_web_only)

    await wrapper.get('[data-testid="auto-number-print-on-pdf"]').trigger('click')
    await flushPromises()
    expect(Object.hasOwn(field, 'pdf_display_mode')).toBe(false)
    expect(wrapper.get('[data-testid="auto-number-pdf-note"]').text()).toContain(copy.pdf_prints)
  })

  it('promises no number when the numbering could not be read', async () => {
    api.get.mockRejectedValue(new Error('offline'))
    const field = receiptField()
    const wrapper = mountPanel(field, reactive({ id: 9, definition_revision: 3, properties: [field] }))
    await flushPromises()

    expect(wrapper.get('[data-testid="auto-number-load-error"]').text()).toContain(copy.load_error)
    expect(wrapper.get('[data-testid="auto-number-preview-value"]').text()).toBe('–')
    expect(wrapper.text()).not.toContain(copy.unsaved_form)
  })

  it('says numbering starts once a saved form that just switched it on is saved', async () => {
    api.get.mockResolvedValue(liveState({ fields: [] }))
    const field = receiptField()
    const wrapper = mountPanel(field, reactive({ id: 9, definition_revision: 3, properties: [field] }))
    await flushPromises()

    expect(wrapper.get('[data-testid="auto-number-awaiting-save"]').text()).toBe(copy.activates_on_save)
    expect(input(wrapper, 'next').attributes('disabled')).toBeDefined()
    expect(wrapper.text()).not.toContain(copy.unsaved_form)
  })

  it('opens the inputs by itself once the autosave that switched numbering on lands', async () => {
    // The owner switched numbering on in a saved form: until the editor's
    // autosave reaches the server the field is not numbered there yet.
    api.get.mockResolvedValueOnce(liveState({ fields: [] }))
    const field = receiptField()
    const form = reactive({ id: 9, definition_revision: 3, properties: [field] })
    const wrapper = mountPanel(field, form)
    await flushPromises()
    expect(wrapper.find('[data-testid="auto-number-awaiting-save"]').exists()).toBe(true)
    expect(input(wrapper, 'next').attributes('disabled')).toBeDefined()

    // The autosave lands: FormEditor writes the new revision onto the same form
    // (requestForm.update), and nothing re-opens the panel or reloads the page.
    api.get.mockResolvedValueOnce(liveState({ definition_revision: 4 }))
    form.definition_revision = 4
    await flushPromises()

    expect(api.get).toHaveBeenCalledTimes(2)
    expect(wrapper.find('[data-testid="auto-number-awaiting-save"]').exists()).toBe(false)
    expect(input(wrapper, 'next').attributes('disabled')).toBeUndefined()
    expect((input(wrapper, 'next').element as HTMLInputElement).value).toBe('44')
    expect(wrapper.get('[data-testid="auto-number-preview-value"]').text()).toBe('2027-0044')
  })

  it('keeps saying the form changed after the recheck a stale save starts', async () => {
    vi.useFakeTimers()
    api.get.mockResolvedValue(liveState())
    api.preview.mockResolvedValue({ next: 50, conflict: null, next_free: 50, next_free_values: [], fields: [{ id: 'receipt', value: '2027-0050' }] })
    api.update.mockRejectedValue({ status: 412, data: { code: 'form_revision_invalid' } })
    const field = receiptField()
    const wrapper = mountPanel(field, reactive({ id: 9, definition_revision: 3, busy: false, properties: [field] }))
    await flushPromises()

    await input(wrapper, 'next').setValue('50')
    await vi.advanceTimersByTimeAsync(400)
    await flushPromises()
    await wrapper.get('[data-testid="auto-number-save"]').trigger('click')
    await flushPromises()
    await vi.advanceTimersByTimeAsync(400)
    await flushPromises()

    expect(wrapper.text()).toContain(copy.form_changed)
  })

  it('keeps the keyboard where the value changed after the one-tap fix', async () => {
    vi.useFakeTimers()
    api.get.mockResolvedValue(liveState())
    api.preview.mockResolvedValue({
      next: 2, conflict: { field_id: 'receipt', value: '2027-0002' },
      next_free: 45, next_free_values: [{ id: 'receipt', value: '2027-0045' }],
      fields: [{ id: 'receipt', value: '2027-0002' }],
    })
    const field = receiptField()
    const attached = mountPanel(field, reactive({ id: 9, definition_revision: 3, properties: [field] }), { attachTo: document.body })
    await flushPromises()

    await input(attached, 'next').setValue('2')
    await vi.advanceTimersByTimeAsync(400)
    await flushPromises()
    await attached.get('[data-testid="auto-number-use-next-free"]').trigger('click')
    await flushPromises()

    expect(document.activeElement?.id).toBe('auto-number-receipt-next')
  })

  it('says so when the plan does not include running numbers', async () => {
    gate.allowed = false
    const field = receiptField()
    const wrapper = mountPanel(field, reactive({ properties: [field] }))
    await flushPromises()

    expect(wrapper.get('[data-testid="auto-number-locked"]').text()).toContain(copy.plan_locked)
    expect(wrapper.find('input[name="next"]').exists()).toBe(false)
  })
})
