// @vitest-environment nuxt
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import AnnualReportCreateModal from '../../components/annual-report/AnnualReportCreateModal.vue'

vi.mock('~/lib/forms/document-template', () => ({
  loadDocumentPdfJs: () => Promise.resolve({
    getDocument: () => ({ promise: Promise.resolve({ numPages: 12 }) }),
  }),
}))

function render(overrides = {}) {
  const submitRequest = vi.fn().mockResolvedValue({ request: { id: 'r1' } })
  const wrapper = mount(AnnualReportCreateModal, {
    props: {
      modelValue: true,
      limits: { max_bytes: 1024 * 1024, max_pages: 100 },
      smsAvailable: false,
      statements: {
        version: 'annual-report-attestation-v1',
        identification: { in_person: 'זיהוי פיזי', prior_acquaintance: 'היכרות מוקדמת' },
        contact_ownership: 'אני מאשר קשר',
        sms_consent: 'אישור SMS',
      },
      submitRequest,
      ...overrides,
    },
    global: {
      stubs: {
        UModal: { props: ['open'], template: '<div><slot name="content" /></div>' },
        UFormField: { props: ['label', 'help', 'error'], template: '<label><span>{{ label }}</span><slot /><span>{{ error }}</span></label>' },
        UInput: { props: ['modelValue'], emits: ['update:modelValue'], template: '<input :value="modelValue" @input="$emit(`update:modelValue`, $event.target.value)" />' },
        USelect: { props: ['modelValue'], emits: ['update:modelValue'], template: '<select :value="modelValue" @change="$emit(`update:modelValue`, $event.target.value)"><option value="bottom-right">right</option></select>' },
        URadioGroup: { props: ['modelValue', 'items'], emits: ['update:modelValue'], template: '<div><label v-for="item in items" :key="item.value"><input type="radio" :value="item.value" :checked="modelValue === item.value" @change="$emit(`update:modelValue`, item.value)">{{ item.label }}</label></div>' },
        UCheckbox: { props: ['modelValue', 'label'], emits: ['update:modelValue'], template: '<label><input type="checkbox" :checked="modelValue" @change="$emit(`update:modelValue`, $event.target.checked)">{{ label }}</label>' },
        UButton: { template: '<button><slot /></button>' },
      },
    },
  })
  return { wrapper, submitRequest }
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('AnnualReportCreateModal', () => {
  it('hides the SMS option when SMS is unavailable', () => {
    const { wrapper } = render({ smsAvailable: false })
    expect(wrapper.text()).not.toContain('SMS')
  })

  it('refuses an oversized PDF on the client', async () => {
    const { wrapper } = render({ limits: { max_bytes: 10, max_pages: 100 } })
    const file = new File(['x'.repeat(20)], 'report.pdf', { type: 'application/pdf' })
    Object.defineProperty(file, 'arrayBuffer', { value: () => Promise.resolve(new ArrayBuffer(20)) })
    Object.defineProperty(wrapper.find('input[type="file"]').element, 'files', { value: [file] })
    await wrapper.find('input[type="file"]').trigger('change')
    expect(wrapper.text()).toContain('הקובץ גדול')
  })

  it('sends multipart data with attestation version and verbatim statements', async () => {
    const { wrapper, submitRequest } = render()
    const file = new File(['pdf'], 'report.pdf', { type: 'application/pdf' })
    Object.defineProperty(file, 'arrayBuffer', { value: () => Promise.resolve(new ArrayBuffer(3)) })
    Object.defineProperty(wrapper.find('input[type="file"]').element, 'files', { value: [file] })
    await wrapper.find('input[type="file"]').trigger('change')
    await flushPromises()
    wrapper.vm.form.client_name = 'ישראל'
    wrapper.vm.form.client_email = 'client@example.test'
    wrapper.vm.form.attestation_contact_ownership = true
    await wrapper.find('form').trigger('submit.prevent')
    await flushPromises()
    const body = submitRequest.mock.calls[0][0] as FormData
    expect(body.get('source_pdf')).toBe(file)
    expect(body.get('attestation_version')).toBe('annual-report-attestation-v1')
    expect(wrapper.text()).toContain('אני מאשר קשר')
    expect(wrapper.text()).toContain('זיהוי פיזי')
  })
})
