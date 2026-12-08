import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import VerifyPage from '../../pages/verify.vue'
import en from '../../i18n/lang/en.json'
import he from '../../i18n/lang/he.json'

const api = vi.hoisted(() => ({ fetch: vi.fn() }))
vi.mock('~/composables/useOpnApi', () => ({ opnFetch: api.fetch }))
mockNuxtImport('useOpnSeoMeta', () => () => {})
mockNuxtImport('useRoute', () => () => ({ query: {} }))

function translate(key: string, params: Record<string, unknown> = {}) {
  let value: unknown = en
  for (const part of key.split('.')) {
    value = value && typeof value === 'object' ? Reflect.get(value, part) : undefined
  }
  return typeof value === 'string'
    ? value.replace(/\{(\w+)\}/g, (_, name: string) => String(params[name] ?? `{${name}}`))
    : key
}

vi.mock('vue-i18n', async (importOriginal) => ({
  ...await importOriginal<typeof import('vue-i18n')>(),
  useI18n: () => ({ t: translate, locale: { value: 'en' } }),
}))

const wrappers: ReturnType<typeof mount>[] = []
const reference = '00000000-0000-4000-8000-000000000019'

function renderPage() {
  const wrapper = mount(VerifyPage, {
    global: {
      mocks: { $t: translate },
      stubs: {
        SiteFooter: true,
        UIcon: { props: ['name'], template: '<i :data-icon="name" />' },
        UInput: {
          props: ['modelValue', 'size'],
          emits: ['update:modelValue'],
          template: '<input :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)">',
        },
        UButton: { template: '<button><slot /></button>' },
        UAlert: { props: ['title', 'description'], template: '<div role="alert">{{ title }} {{ description }}</div>' },
      },
    },
  })
  wrappers.push(wrapper)
  return wrapper
}

async function submit(wrapper: ReturnType<typeof mount>) {
  await wrapper.get('form input').setValue(reference)
  await wrapper.get('form').trigger('submit')
  await flushPromises()
}

function intactRecord() {
  return {
    found: true,
    is_signed: true,
    valid: true,
    reference,
    checks: { document_integrity: 'verified', audit_trail: 'verified' },
    consent: { present: true },
    identity: { present: true, email: 's***@example.test' },
    seal: { status: 'unsealed' },
    audit_event_count: 2,
    signed_at: '2026-09-05T09:00:00Z',
  }
}

beforeEach(() => {
  api.fetch.mockReset()
})

afterEach(() => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount())
  vi.unstubAllGlobals()
})

describe('Formy reference evidence presentation', () => {
  it('limits success to the stored content and audit checks and preserves reference transport', async () => {
    api.fetch.mockResolvedValue({ verification: intactRecord() })
    const wrapper = renderPage()
    await submit(wrapper)

    expect(wrapper.text()).toContain('Stored content and audit hashes match')
    expect(wrapper.text()).not.toContain('Signature is valid')
    expect(wrapper.text()).toContain('Recorded verified email')
    expect(wrapper.text()).toContain('Recorded signing time')
    expect(api.fetch).toHaveBeenCalledWith('/signature/verify', {
      method: 'POST', body: { reference },
    })
  })

  it('reports a matching hash with absent audit evidence as partial, not fully verified', async () => {
    const record = intactRecord()
    record.checks.audit_trail = 'absent'
    record.consent.present = false
    record.identity.present = false
    api.fetch.mockResolvedValue({ verification: record })
    const wrapper = renderPage()
    await submit(wrapper)

    expect(wrapper.text()).toContain('Stored content matches; audit evidence is missing')
    expect(wrapper.text()).not.toContain('Stored content and audit hashes match')
    const rows = wrapper.findAll('dl > div')
    expect(rows.find(row => row.text().includes('Signing consent'))?.text()).toContain('Not present')
    expect(rows.find(row => row.text().includes('Recorded verified email'))?.text()).toContain('Not present')
    expect(wrapper.find('.border-amber-200').exists()).toBe(true)
  })

  it.each(['document_integrity', 'audit_trail', 'pdf_integrity', 'evidence_authentication', 'signing_chain'])('never lets contradictory valid=true hide a failed %s check', async (check) => {
    const record = intactRecord()
    Reflect.set(record.checks, check, 'failed')
    api.fetch.mockResolvedValue({ verification: record })
    const wrapper = renderPage()
    await submit(wrapper)

    expect(wrapper.text()).toContain('Verification failed')
    expect(wrapper.text()).not.toContain('Stored content and audit hashes match')
    expect(wrapper.find('.border-red-200').exists()).toBe(true)
  })

  it.each([undefined, 'unavailable'])('keeps a matching hash partial when audit state is %s', async auditState => {
    api.fetch.mockResolvedValue({
      verification: { ...intactRecord(), checks: { document_integrity: 'verified', audit_trail: auditState } },
    })
    const wrapper = renderPage()
    await submit(wrapper)
    expect(wrapper.text()).toContain('Stored content matches; audit evidence is missing')
    expect(wrapper.find('.border-emerald-200').exists()).toBe(false)
  })

  it('retains an explicit backend failure even when the available check rows match', async () => {
    api.fetch.mockResolvedValue({ verification: { ...intactRecord(), valid: false } })
    const wrapper = renderPage()
    await submit(wrapper)
    expect(wrapper.text()).toContain('Verification failed')
    expect(wrapper.text()).not.toContain('Stored content and audit hashes match')
  })

  it.each([
    { found: true, is_signed: false, valid: false, checks: { document_integrity: 'unavailable', audit_trail: 'absent' } },
    { found: true, is_signed: true, valid: false, checks: { document_integrity: 'unavailable', audit_trail: 'absent' } },
    { found: true, is_signed: true, valid: 'true', checks: { document_integrity: 'verified', audit_trail: 'verified' } },
    { found: true, is_signed: true, valid: true },
    { found: true, is_signed: true, valid: true, checks: { document_integrity: 'future', audit_trail: 'future' } },
  ])('does not turn missing, unsigned or malformed evidence into success: %j', async record => {
    api.fetch.mockResolvedValue({ verification: { reference, ...record } })
    const wrapper = renderPage()
    await submit(wrapper)

    expect(wrapper.text()).toContain('Verification unavailable')
    expect(wrapper.text()).not.toContain('Stored content and audit hashes match')
    expect(wrapper.find('.border-emerald-200').exists()).toBe(false)
  })

  it.each([
    ['sealed', 'Reported sealed; not independently verified'],
    ['unsealed', 'No seal recorded; not independently verified'],
    ['unexpected', 'Unknown; not independently verified'],
  ])('shows the %s seal status as a neutral report, never a verified check', async (status, expected) => {
    const record = intactRecord()
    record.seal.status = status
    api.fetch.mockResolvedValue({ verification: record })
    const wrapper = renderPage()
    await submit(wrapper)

    const row = wrapper.findAll('dl > div').find(row => row.text().includes('Reported seal status'))
    expect(row?.text()).toContain(expected)
    expect(row?.find('.text-emerald-600').exists()).toBe(false)
    expect(row?.find('[data-icon="i-heroicons-check-circle"]').exists()).toBe(false)
  })

  it('keeps not-found and transport errors distinct from record results', async () => {
    api.fetch.mockRejectedValueOnce({ response: { status: 404 }, data: { found: false } })
    const wrapper = renderPage()
    await submit(wrapper)
    expect(wrapper.get('[role="alert"]').text()).toContain('Signature not found')
    expect(wrapper.find('dl').exists()).toBe(false)

    api.fetch.mockRejectedValueOnce({ response: { status: 503 } })
    await submit(wrapper)
    expect(wrapper.get('[role="alert"]').text()).toContain("We couldn't complete the verification")
    expect(wrapper.find('dl').exists()).toBe(false)
  })

  it.each([{}, { verification: null }, { verification: [] }, { verification: 'valid' }])('surfaces a malformed successful response: %j', async response => {
    api.fetch.mockResolvedValue(response)
    const wrapper = renderPage()
    await submit(wrapper)
    expect(wrapper.get('[role="alert"]').text()).toContain("We couldn't complete the verification")
    expect(wrapper.find('dl').exists()).toBe(false)
  })

  it('hashes a PDF locally and sends only the checksum with the reference', async () => {
    const digest = vi.fn().mockResolvedValue(new Uint8Array(32).fill(0x12).buffer)
    vi.stubGlobal('crypto', { subtle: { digest } })
    api.fetch.mockResolvedValue({
      verification: { ...intactRecord(), pdf_artifact: { status: 'verified', matches_supplied_pdf: true, pdf_sha256: '12'.repeat(32) } },
    })
    const wrapper = renderPage()
    await wrapper.vm.$nextTick()
    const input = wrapper.get('input[type="file"]')
    const bytes = new TextEncoder().encode('%PDF-1.4 private document').buffer
    Object.defineProperty(input.element, 'files', {
      configurable: true,
      value: [{ name: 'private.pdf', size: bytes.byteLength, arrayBuffer: () => Promise.resolve(bytes) }],
    })
    await input.trigger('change')
    await flushPromises()
    await submit(wrapper)

    expect(digest).toHaveBeenCalledWith('SHA-256', bytes)
    expect(api.fetch).toHaveBeenCalledWith('/signature/verify', {
      method: 'POST', body: { reference, pdf_sha256: '12'.repeat(32) },
    })
    expect(wrapper.text()).toContain('Selected PDF matches archive')
  })

  it('rejects an oversized file before reading it or calling the API', async () => {
    const read = vi.fn()
    const wrapper = renderPage()
    await wrapper.vm.$nextTick()
    const input = wrapper.get('input[type="file"]')
    Object.defineProperty(input.element, 'files', {
      configurable: true,
      value: [{ name: 'huge.pdf', size: 50 * 1024 * 1024 + 1, arrayBuffer: read }],
    })
    await input.trigger('change')
    await flushPromises()
    expect(read).not.toHaveBeenCalled()
    expect(api.fetch).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('Choose a readable PDF up to 50 MB')
  })

  it.each([null, false, 'true', 1])('does not report success for an unverified selected file (%s)', async (match) => {
    vi.stubGlobal('crypto', { subtle: { digest: vi.fn().mockResolvedValue(new Uint8Array(32).buffer) } })
    api.fetch.mockResolvedValue({
      verification: { ...intactRecord(), pdf_artifact: { matches_supplied_pdf: match } },
    })
    const wrapper = renderPage()
    await wrapper.vm.$nextTick()
    const input = wrapper.get('input[type="file"]')
    const bytes = new TextEncoder().encode('%PDF-1.4 content').buffer
    Object.defineProperty(input.element, 'files', {
      configurable: true,
      value: [{ name: 'copy.pdf', size: bytes.byteLength, arrayBuffer: () => Promise.resolve(bytes) }],
    })
    await input.trigger('change')
    await flushPromises()
    await submit(wrapper)
    expect(wrapper.find('.border-emerald-200').exists()).toBe(false)
    expect(wrapper.text()).toContain(match === false ? 'The selected PDF does not match the archive' : 'Verification unavailable')
  })

  it('labels the reference and clears stale results when it changes', async () => {
    api.fetch.mockResolvedValue({ verification: intactRecord() })
    const wrapper = renderPage()
    await submit(wrapper)
    expect(wrapper.get('label[for="verification-reference"]').text()).toBe('Signature reference')
    await wrapper.get('#verification-reference').setValue('not-a-reference')
    expect(wrapper.find('dl').exists()).toBe(false)
    await wrapper.get('form').trigger('submit')
    expect(api.fetch).toHaveBeenCalledTimes(1)
    expect(wrapper.text()).toContain(translate('verify.referenceError'))
    expect(wrapper.get('#verification-reference').attributes('aria-invalid')).toBe('true')
  })

  it('does not turn a failed PDF selection into a record-only success until explicitly removed', async () => {
    api.fetch.mockRejectedValueOnce({ response: { status: 404 } })
    const wrapper = renderPage()
    await submit(wrapper)
    const input = wrapper.get('input[type="file"]')
    Object.defineProperty(input.element, 'files', { configurable: true, value: [{ name: 'bad.pdf', size: 0 }] })
    await input.trigger('change')
    expect(wrapper.text()).not.toContain('Signature not found')
    expect(wrapper.text()).toContain(translate('verify.pdfFileError'))
    await wrapper.get('form').trigger('submit')
    expect(api.fetch).toHaveBeenCalledTimes(1)
    const remove = wrapper.findAll('button').find(button => button.text() === translate('verify.removePdf'))
    await remove!.trigger('click')
    api.fetch.mockResolvedValueOnce({ verification: intactRecord() })
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(api.fetch).toHaveBeenLastCalledWith('/signature/verify', { method: 'POST', body: { reference } })
    expect(wrapper.text()).toContain('Stored content and audit hashes match')
  })

  it('ignores an old file read after a replacement selection', async () => {
    vi.stubGlobal('crypto', { subtle: { digest: vi.fn().mockResolvedValue(new Uint8Array(32).buffer) } })
    let finishRead!: (value: ArrayBuffer) => void
    const read = new Promise<ArrayBuffer>(resolve => { finishRead = resolve })
    const wrapper = renderPage()
    await wrapper.vm.$nextTick()
    const input = wrapper.get('input[type="file"]')
    Object.defineProperty(input.element, 'files', { configurable: true, value: [{ name: 'old.pdf', size: 20, arrayBuffer: () => read }] })
    await input.trigger('change')
    Object.defineProperty(input.element, 'files', { configurable: true, value: [{ name: 'invalid.pdf', size: 0 }] })
    await input.trigger('change')
    finishRead(new TextEncoder().encode('%PDF-1.4').buffer)
    await flushPromises()
    await submit(wrapper)
    expect(wrapper.text()).toContain(translate('verify.pdfFileError'))
    expect(wrapper.text()).not.toContain(translate('verify.pdfReady'))
    expect(api.fetch).not.toHaveBeenCalled()
  })

  it('explains rate limiting and tolerates an invalid stored timestamp', async () => {
    api.fetch.mockRejectedValueOnce({ response: { status: 429 } })
    const wrapper = renderPage()
    await submit(wrapper)
    expect(wrapper.text()).toContain(translate('verify.rateLimited'))
    api.fetch.mockResolvedValueOnce({ verification: { ...intactRecord(), signed_at: 'invalid date' } })
    await submit(wrapper)
    const row = wrapper.findAll('dl > div').find(row => row.text().includes('Recorded signing time'))
    expect(row?.text()).toContain('Unavailable')
  })

  it('shows the participant chain for a routed-only signature without inventing respondent audit events', async () => {
    const record = intactRecord()
    record.checks.audit_trail = 'absent'
    Reflect.set(record.checks, 'signing_chain', 'verified')
    api.fetch.mockResolvedValue({ verification: record })
    const wrapper = renderPage()
    await submit(wrapper)
    const row = wrapper.findAll('dl > div').find(row => row.text().includes(translate('verify.fields.signingChain')))
    expect(row?.text()).toContain(translate('verify.state.verified'))
    expect(wrapper.find('.border-emerald-200').exists()).toBe(true)
  })

  it.each(['legacy_pdf_capture', 'legacy_reconstruction'])('discloses the historical source limitation for %s', async (provenance) => {
    api.fetch.mockResolvedValue({ verification: { ...intactRecord(), pdf_artifact: { provenance } } })
    const wrapper = renderPage()
    await submit(wrapper)
    expect(wrapper.text()).toContain(translate('verify.legacyPdfNote'))
  })
})

describe('reference wording and privacy contract', () => {
  it('preserves noindex and automatic certificate-reference lookup without adding analytics', () => {
    const source = readFileSync(resolve(__dirname, '../../pages/verify.vue'), 'utf8')
    expect(source).toContain("robots: 'noindex, nofollow'")
    expect(source).toContain("typeof route.query.ref === 'string'")
    expect(source).toContain('if (reference.value.trim()) verify()')
    expect(source).not.toMatch(/posthog|trackEvent|localStorage|sessionStorage/)
  })

  it('ships the same precise result and status leaves in Hebrew and English', () => {
    expect(Object.keys(he.verify.verdict).sort()).toEqual(Object.keys(en.verify.verdict).sort())
    expect(Object.keys(he.verify.state).sort()).toEqual(Object.keys(en.verify.state).sort())
    expect(en.verify.legalNote).toContain('do not independently verify a seal')
    expect(he.verify.legalNote).toContain('אינן מאמתות באופן עצמאי חותם')
    expect(en.editor.preview.pdf.certificate.legal_note).toContain('not a certified electronic signature')
    expect(he.editor.preview.pdf.certificate.legal_note).toContain('אינה חתימה אלקטרונית מאושרת')
  })
})
