// @vitest-environment nuxt
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import AnnualReportPage from '../../pages/annual-report/[token].vue'

const signer = vi.hoisted(() => ({
  state: vi.fn(),
  sendCode: vi.fn(),
  verify: vi.fn(),
  document: vi.fn(),
  confirmRead: vi.fn(),
  sign: vi.fn(),
  signedPdfStatus: vi.fn(),
  signedPdf: vi.fn(),
}))
vi.mock('~/api/annualReports', () => ({ annualReportsApi: { signer } }))
mockNuxtImport('useRoute', () => () => ({ params: { token: 'A'.repeat(48) } }))
mockNuxtImport('useOpnSeoMeta', () => () => {})
vi.stubGlobal('useI18n', () => ({ t: (key: string) => key, locale: { value: 'he' } }))
vi.mock('vue-i18n', async original => ({
  ...await original<typeof import('vue-i18n')>(),
  useI18n: () => ({ t: (key: string) => key, locale: { value: 'he' } }),
}))

const state = {
  state: 'awaiting_verification',
  sender: { name: 'דנה', office: 'משרד' },
  tax_year: 2025,
  identity: { methods: ['otp'], channel: 'email', destination_hint: 'c***@example.test' },
}
const documentPayload = {
  form_title: 'דוח שנתי',
  client_name: 'ישראל',
  document_template: {
    version: 1,
    source_id: '11111111-1111-4111-8111-111111111111',
    source_form_id: 1,
    sha256: 'b'.repeat(64),
    file_name: 'report.pdf',
    byte_length: 10,
    pages: [{ width: 300, height: 400 }],
    zones: [],
    revision_hash: 'a'.repeat(64),
  },
  fields: [],
  signature_field_id: 'sig',
  read_confirmation: { version: 'v1', text: 'קראתי', sha256: 'c'.repeat(64), confirmed: false },
}

function render() {
  return mount(AnnualReportPage, {
    global: {
      mocks: { $t: (key: string) => key },
      stubs: {
        UButton: { props: ['disabled'], template: '<button :disabled="disabled"><slot /></button>' },
        UInput: { props: ['modelValue'], emits: ['update:modelValue'], template: '<input :value="modelValue" @input="$emit(`update:modelValue`, $event.target.value)" />' },
        UFormField: { template: '<label><slot /></label>' },
        UCheckbox: { props: ['modelValue', 'disabled', 'label'], emits: ['update:modelValue'], template: '<label><input type="checkbox" :disabled="disabled" :checked="modelValue" @change="$emit(`update:modelValue`, $event.target.checked)">{{ label }}</label>' },
        VueSignaturePad: { template: '<div />', methods: { saveSignature: () => ({ isEmpty: false, data: 'data:image/png;base64,AAAA' }), clearSignature: vi.fn() } },
        DocumentTemplatePreview: {
          props: ['template'],
          emits: ['ready'],
          template: '<button data-ready @click="$emit(`ready`, { revisionHash: template.revision_hash, sha256: template.sha256 })">ready</button>',
        },
      },
    },
  })
}

beforeEach(() => {
  // jsdom cannot follow a download link; the click is what the page owes.
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
  Object.values(signer).forEach(mock => mock.mockReset())
  sessionStorage.clear()
  signer.state.mockResolvedValue(state)
  signer.verify.mockResolvedValue({ access_token: 'access-1', state: 'verified' })
  signer.document.mockResolvedValue(documentPayload)
  signer.confirmRead.mockResolvedValue({ confirmed_at: '2026-01-01T00:00:00Z' })
  signer.sign.mockResolvedValue({ state: 'signed', reference: 'REF-1' })
  signer.signedPdfStatus.mockResolvedValue({ ready: true })
  signer.signedPdf.mockResolvedValue(new Blob(['pdf'], { type: 'application/pdf' }))
})

describe('annual report signer page', () => {
  it('does not request the document before verification', async () => {
    render()
    await flushPromises()
    expect(signer.state).toHaveBeenCalled()
    expect(signer.document).not.toHaveBeenCalled()
  })

  it('stores the access token and loads the document after verification', async () => {
    const wrapper = render()
    await flushPromises()
    wrapper.vm.code = '123456'
    await wrapper.vm.verify()
    await flushPromises()
    expect(sessionStorage.getItem(`annual-report:${'A'.repeat(48)}:access`)).toBe('access-1')
    expect(signer.document).toHaveBeenCalledWith('A'.repeat(48), 'access-1')
  })

  it('requires viewer readiness before read confirmation and sends the sign payload', async () => {
    const wrapper = render()
    await flushPromises()
    wrapper.vm.code = '123456'
    await wrapper.vm.verify()
    await flushPromises()
    expect(wrapper.vm.documentReady).toBe(false)
    await wrapper.get('[data-ready]').trigger('click')
    await flushPromises()
    await wrapper.vm.confirmRead(true)
    await flushPromises()
    wrapper.vm.consentAccepted = true
    await wrapper.vm.sign()
    await flushPromises()
    expect(signer.confirmRead).toHaveBeenCalledWith('A'.repeat(48), 'access-1', {
      version: 'v1',
      sha256: 'c'.repeat(64),
      document_sha256: 'b'.repeat(64),
    })
    expect(signer.sign.mock.calls[0][2]).toMatchObject({
      signature: 'data:image/png;base64,AAAA',
      document_template_hash: 'a'.repeat(64),
      consent: { accepted: true, agreement_locale: 'he' },
    })
  })

  it('never asks for the document, the source or the fields before a code is entered', async () => {
    const wrapper = render()
    await flushPromises()
    expect(wrapper.text()).not.toContain('report.pdf')
    expect(wrapper.find('[data-ready]').exists()).toBe(false)
    await wrapper.vm.verify()
    await flushPromises()
    expect(signer.verify).not.toHaveBeenCalled()
    expect(signer.document).not.toHaveBeenCalled()
  })

  it('sends the code only when asked, to the address the server names', async () => {
    signer.sendCode.mockResolvedValue({ channel: 'email', destination_hint: 'c***@example.test', expires_in: 600 })
    const wrapper = render()
    await flushPromises()
    expect(signer.sendCode).not.toHaveBeenCalled()
    await wrapper.vm.sendCode()
    await flushPromises()
    expect(signer.sendCode).toHaveBeenCalledWith('A'.repeat(48))
    expect(wrapper.text()).toContain('c***@example.test')
  })

  it('keeps the signature closed until reading is confirmed', async () => {
    const wrapper = render()
    await flushPromises()
    wrapper.vm.code = '123456'
    await wrapper.vm.verify()
    await flushPromises()
    wrapper.vm.consentAccepted = true
    await wrapper.vm.sign()
    await flushPromises()
    expect(signer.sign).not.toHaveBeenCalled()
    expect(wrapper.vm.canSign).toBe(false)
  })

  it('shows the representative-side notice when the report changed after sending', async () => {
    signer.document.mockRejectedValueOnce({ status: 409, data: { state: 'document_changed' } })
    const wrapper = render()
    await flushPromises()
    wrapper.vm.code = '123456'
    await wrapper.vm.verify()
    await flushPromises()
    expect(wrapper.get('[data-testid="annual-report-notice"]').text()).toContain('הדוח שונה אחרי שנשלח')
  })

  it('offers a retry when signing is switched off', async () => {
    signer.state.mockRejectedValueOnce({ status: 503, data: { state: 'unavailable' } })
    const wrapper = render()
    await flushPromises()
    expect(wrapper.get('[data-testid="annual-report-notice"]').text()).toContain('החתימה אינה זמינה כרגע')
  })

  it('returns to the code step when the session expired while signing', async () => {
    signer.sign.mockRejectedValueOnce({ status: 401, data: { state: 'verification_required' } })
    const wrapper = render()
    await flushPromises()
    wrapper.vm.code = '123456'
    await wrapper.vm.verify()
    await flushPromises()
    await wrapper.get('[data-ready]').trigger('click')
    await wrapper.vm.confirmRead(true)
    await flushPromises()
    wrapper.vm.consentAccepted = true
    await wrapper.vm.sign()
    await flushPromises()
    expect(wrapper.vm.step).toBe('verify')
    expect(sessionStorage.getItem(`annual-report:${'A'.repeat(48)}:access`)).toBeNull()
  })

  it('downloads the signed copy with the access header once it is ready', async () => {
    const createObjectURL = vi.fn(() => 'blob:signed')
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() }))
    const wrapper = render()
    await flushPromises()
    wrapper.vm.code = '123456'
    await wrapper.vm.verify()
    await flushPromises()
    await wrapper.get('[data-ready]').trigger('click')
    await wrapper.vm.confirmRead(true)
    await flushPromises()
    wrapper.vm.consentAccepted = true
    await wrapper.vm.sign()
    await flushPromises()
    expect(wrapper.vm.step).toBe('signed')
    expect(signer.signedPdfStatus).toHaveBeenCalledWith('A'.repeat(48), 'access-1')
    await wrapper.vm.downloadSignedPdf()
    await flushPromises()
    expect(signer.signedPdf).toHaveBeenCalledWith('A'.repeat(48), 'access-1')
    expect(createObjectURL).toHaveBeenCalled()
  })

  it('drops an expired access token on a 401 document response', async () => {
    sessionStorage.setItem(`annual-report:${'A'.repeat(48)}:access`, 'stale')
    signer.state.mockResolvedValueOnce({ ...state, state: 'verified', identity: { ...state.identity, verified: true } })
    signer.document.mockRejectedValueOnce({ status: 401, data: { state: 'verification_required' } })
    render()
    await flushPromises()
    expect(sessionStorage.getItem(`annual-report:${'A'.repeat(48)}:access`)).toBeNull()
  })
})
