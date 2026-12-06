// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { createHash, webcrypto } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { DOCUMENT_DISCLOSURE_VERSION } from '../../lib/forms/composables/useSignatureCeremony.js'
import SigningPage from '../../pages/signing/[token].vue'

const api = vi.hoisted(() => ({ show: vi.fn(), requestCode: vi.fn(), confirmCode: vi.fn(), submit: vi.fn() }))
vi.mock('~/api/signing', () => ({ signingApi: api }))
vi.mock('~/composables/useJourneyPageContext', () => ({ useJourneyPageContext: () => {} }))
mockNuxtImport('useRoute', () => () => ({ params: { token: 'dGVzdA.bGluaw' } }))
mockNuxtImport('useOpnSeoMeta', () => () => {})
mockNuxtImport('onBeforeRouteLeave', () => () => {})
vi.stubGlobal('useI18n', () => ({
  t: (key: string) => key,
  locale: { value: 'en' },
  setLocale: vi.fn(),
}))
vi.mock('vue-i18n', async original => ({
  ...await original<typeof import('vue-i18n')>(),
  useI18n: () => ({ t: (key: string) => key, locale: { value: 'en' }, setLocale: vi.fn() }),
}))

const wrappers: ReturnType<typeof mount>[] = []
const actionable = {
  state: 'actionable',
  participant: { action: 'approve', locale: 'en', requires_identity_verification: false },
  document: { form_title: 'A document', fields: [], answers: {} },
}

function render() {
  const wrapper = mount(SigningPage, {
    global: {
      mocks: { $t: (key: string) => key },
      stubs: {
        Loader: true,
        VueSignaturePad: { template: '<div />', methods: { saveSignature: () => ({ isEmpty: true }), resizeCanvas: vi.fn() } },
        SigningDocumentFields: true,
        DocumentTemplatePreview: {
          props: ['template'],
          emits: ['ready', 'error'],
          template: `<div data-source-preview>
            <button data-source-ready @click="$emit('ready', { revisionHash: template.revision_hash, sha256: template.sha256, page: 1 })">Review ready</button>
            <button data-source-error @click="$emit('error', 'hash_mismatch')">Source failed</button>
          </div>`,
        },
        SigningNotice: { props: ['state'], template: '<div data-notice>{{ state }}</div>' },
        UFormField: { template: '<div><slot /></div>' },
        UButton: { props: ['loading', 'block'], template: '<button><slot /></button>' },
        UInput: {
          props: ['modelValue', 'ui'],
          emits: ['update:modelValue'],
          template: '<input :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)">',
        },
        UTextarea: { template: '<textarea />' },
        UCheckbox: true,
        UIcon: true,
      },
    },
  })
  wrappers.push(wrapper)
  return wrapper
}

beforeEach(() => {
  useState('cookie-consent-height', () => 0).value = 0
  Object.values(api).forEach(mock => mock.mockReset())
  api.show.mockResolvedValue(actionable)
})
afterEach(() => wrappers.splice(0).forEach(wrapper => wrapper.unmount()))

describe('signing recovery and mutually exclusive actions', () => {
  it('leaves the room for an open cookie sheet to the page, not a second padding of its own', async () => {
    useState('cookie-consent-height').value = 280
    const wrapper = render()
    await flushPromises()
    // html[data-cookie-sheet] (css/app.css) pads the end of the page and its
    // scroll padding while the sheet shows; a padding here would double it.
    expect(wrapper.attributes('style') ?? '').not.toContain('padding-bottom')
    expect(wrapper.attributes('style') ?? '').not.toContain('--signing-consent-height')
    const source = readFileSync(resolve(__dirname, '../../pages/signing/[token].vue'), 'utf8')
    expect(source).toMatch(/\.signing-actions :deep\(button\) \{\s*scroll-margin-bottom: 1rem;\s*\}/)
    expect(source).not.toContain('cookie-consent-height')
  })

  it.each([new TypeError('offline'), { response: { status: 503 } }, {}])('retries loading without calling a temporarily unavailable link invalid: %j', async failure => {
    api.show.mockRejectedValueOnce(failure)
    const wrapper = render()
    await flushPromises()
    expect(wrapper.get('[role="alert"]').text()).toContain('signing.load_error')
    expect(wrapper.find('[data-notice]').exists()).toBe(false)
    await wrapper.get('button').trigger('click')
    await flushPromises()
    expect(api.show).toHaveBeenCalledTimes(2)
    expect(wrapper.text()).toContain('A document')
    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
  })

  it('preserves a definitive expired-link response rather than encouraging retry', async () => {
    api.show.mockRejectedValueOnce({ response: { status: 410 }, data: { state: 'expired' } })
    const wrapper = render()
    await flushPromises()
    expect(wrapper.get('[data-notice]').text()).toBe('expired')
    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
  })

  it('blocks resend and decisions while confirming the code', async () => {
    api.show.mockResolvedValueOnce({
      ...actionable,
      participant: { ...actionable.participant, requires_identity_verification: true },
    })
    const wrapper = render()
    await flushPromises()
    await wrapper.get('input').setValue('123456')
    let finish!: (value: object) => void
    api.confirmCode.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
    wrapper.vm.confirmCode()
    wrapper.vm.requestCode()
    wrapper.vm.confirmCode()
    wrapper.vm.decide('approved')
    expect(api.confirmCode).toHaveBeenCalledTimes(1)
    expect(api.requestCode).not.toHaveBeenCalled()
    expect(api.submit).not.toHaveBeenCalled()
    finish({ verified: true })
    await flushPromises()
    expect(wrapper.text()).toContain('signing.verify.done')
  })

  it('sends a decision only once even before the disabled button rerenders', async () => {
    const wrapper = render()
    await flushPromises()
    let finish!: (value: object) => void
    api.submit.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
    wrapper.vm.decide('approved')
    wrapper.vm.decide('approved')
    expect(api.submit).toHaveBeenCalledTimes(1)
    finish({ flow_completed: true })
    await flushPromises()
    expect(wrapper.get('[data-notice]').text()).toBe('flow_completed')
  })

  it('returns to code entry if the server reports that verification is no longer recorded', async () => {
    const participant = { ...actionable.participant, requires_identity_verification: true, identity_verified: true }
    api.show.mockResolvedValueOnce({ ...actionable, participant })
    const wrapper = render()
    await flushPromises()
    expect(wrapper.text()).toContain('signing.verify.done')
    api.submit.mockRejectedValueOnce({ data: { state: 'actionable', participant: { ...participant, identity_verified: false } } })
    wrapper.vm.decide('approved')
    await flushPromises()
    expect(wrapper.find('input').exists()).toBe(true)
    expect(wrapper.text()).not.toContain('signing.verify.done')
  })

  it('stops showing an actionable document when a code request discovers a revoked link', async () => {
    api.show.mockResolvedValueOnce({
      ...actionable,
      participant: { ...actionable.participant, requires_identity_verification: true },
    })
    const wrapper = render()
    await flushPromises()
    api.requestCode.mockRejectedValueOnce({ data: { state: 'invalid', participant: null } })
    wrapper.vm.requestCode()
    await flushPromises()
    expect(wrapper.get('[data-notice]').text()).toBe('invalid')
    expect(wrapper.text()).not.toContain('A document')
    expect(wrapper.find('input').exists()).toBe(false)
  })

  it('does not report verification from a malformed confirmation response', async () => {
    api.show.mockResolvedValueOnce({
      ...actionable,
      participant: { ...actionable.participant, requires_identity_verification: true },
    })
    const wrapper = render()
    await flushPromises()
    await wrapper.get('input').setValue('123456')
    api.confirmCode.mockResolvedValueOnce({ verified: false })
    wrapper.vm.confirmCode()
    await flushPromises()
    expect(wrapper.text()).not.toContain('signing.verify.done')
    expect(wrapper.get('[role="alert"]').text()).toBe('signing.generic_error')
  })

  it('does not report a recorded decision from an empty acknowledgement', async () => {
    const wrapper = render()
    await flushPromises()
    api.submit.mockResolvedValueOnce({})
    wrapper.vm.decide('approved')
    await flushPromises()
    expect(wrapper.find('[data-notice]').exists()).toBe(false)
    expect(wrapper.get('[role="alert"]').text()).toBe('signing.generic_error')
  })

  it('requires the signing-round original PDF before approving and sends its reviewed hash', async () => {
    const documentTemplate = { revision_hash: 'a'.repeat(64), sha256: 'b'.repeat(64) }
    api.show.mockResolvedValueOnce({ ...actionable, document: { ...actionable.document, document_template: documentTemplate } })
    const wrapper = render()
    await flushPromises()
    wrapper.vm.decide('approved')
    expect(api.submit).not.toHaveBeenCalled()
    await wrapper.vm.$nextTick()
    expect(wrapper.text()).toContain('document_template.review_required')
    await wrapper.get('[data-source-ready]').trigger('click')
    api.submit.mockResolvedValueOnce({ flow_completed: true })
    wrapper.vm.decide('approved')
    await flushPromises()
    expect(api.submit).toHaveBeenCalledWith('dGVzdA.bGluaw', expect.objectContaining({ document_template_hash: documentTemplate.revision_hash }))
  })

  it('blocks approval again after a source error while allowing a reasoned request for changes', async () => {
    api.show.mockResolvedValueOnce({
      ...actionable,
      document: { ...actionable.document, document_template: { revision_hash: 'a'.repeat(64), sha256: 'b'.repeat(64) } },
    })
    const wrapper = render()
    await flushPromises()
    await wrapper.get('[data-source-ready]').trigger('click')
    await wrapper.get('[data-source-error]').trigger('click')
    wrapper.vm.decide('approved')
    expect(api.submit).not.toHaveBeenCalled()
    wrapper.vm.comment = 'Please send an accessible original.'
    api.submit.mockResolvedValueOnce({ flow_completed: false })
    wrapper.vm.decide('changes_requested')
    await flushPromises()
    expect(api.submit).toHaveBeenCalledWith('dGVzdA.bGluaw', {
      decision: 'changes_requested', comment: 'Please send an accessible original.', signature: null,
    })
  })

  it('sends the hash and PDF version of both displayed participant disclosure paragraphs', async () => {
    const originalCrypto = globalThis.crypto
    vi.stubGlobal('crypto', webcrypto)
    const documentTemplate = { revision_hash: 'a'.repeat(64), sha256: 'b'.repeat(64) }
    api.show.mockResolvedValueOnce({
      ...actionable,
      participant: { ...actionable.participant, action: 'sign' },
      document: { ...actionable.document, document_template: documentTemplate },
    })
    try {
      const wrapper = render()
      await flushPromises()
      await wrapper.get('[data-source-ready]').trigger('click')
      const paragraphs = wrapper.findAll('p').map(paragraph => paragraph.text()).filter(text =>
        ['forms.signatureInput.consentDisclosure', 'document_template.consent_disclosure'].includes(text))
      expect(paragraphs).toEqual(['forms.signatureInput.consentDisclosure', 'document_template.consent_disclosure'])
      const hash = createHash('sha256').update(paragraphs.join('\n')).digest('hex')
      wrapper.vm.typedName = 'Synthetic participant'
      wrapper.vm.consentAccepted = true
      api.submit.mockResolvedValueOnce({ flow_completed: true })
      wrapper.vm.decide('approved')
      await vi.waitFor(() => expect(api.submit).toHaveBeenCalledWith('dGVzdA.bGluaw', expect.objectContaining({
        document_template_hash: documentTemplate.revision_hash,
        consent: expect.objectContaining({
          accepted: true,
          disclosure_hash: hash,
          disclosure_version: DOCUMENT_DISCLOSURE_VERSION,
          agreement_locale: 'en',
        }),
      })))
    } finally {
      vi.stubGlobal('crypto', originalCrypto)
    }
  })

  it('keeps a snapshot PDF available to completed and copy recipients even without ordinary fields', async () => {
    api.show.mockResolvedValueOnce({
      ...actionable,
      state: 'already_completed',
      document: { ...actionable.document, document_template: { revision_hash: 'a'.repeat(64), sha256: 'b'.repeat(64) } },
    })
    const wrapper = render()
    await flushPromises()
    expect(wrapper.find('[data-source-preview]').exists()).toBe(true)
  })
})
