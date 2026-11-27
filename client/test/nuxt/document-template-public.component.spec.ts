// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { ref } from 'vue'
import { FormMode } from '../../lib/forms/FormModeStrategy'

enableAutoUnmount(afterEach)
const mocks = vi.hoisted(() => ({ submit: vi.fn() }))
const renderer = vi.hoisted(() => ({
  props: ['formManager', 'submissionError'],
  emits: ['submit', 'document-ready', 'document-error'],
  template: `<div>
    <button data-submit @click="$emit('submit')">Submit</button>
    <button data-ready @click="$emit('document-ready', { revisionHash: formManager.config.value.document_template?.revision_hash, sha256: formManager.config.value.document_template?.sha256, page: 1 })">Ready</button>
    <button data-source-error @click="$emit('document-error', 'hash_mismatch')">Failed</button>
    <p v-if="submissionError" data-submission-error>{{ submissionError }}</p>
  </div>`,
}))
vi.mock('~/lib/forms/composables/useFormManager', () => ({
  useFormManager: (config: object) => ({
    config: { value: config },
    state: { isProcessing: false },
    strategy: ref({ display: {}, admin: {} }),
    structure: ref(null),
    initialize: vi.fn().mockResolvedValue(undefined),
    updateConfig: vi.fn(),
    form: { data: () => ({ name: 'A respondent' }) },
    submittedAnswers: () => ({ name: 'A respondent' }),
    submit: mocks.submit,
  }),
}))
vi.mock('~/components/open/forms/OpenForm.vue', () => ({ default: { ...renderer, name: 'OpenForm' } }))
vi.mock('~/components/open/forms/OpenFormFocused.vue', () => ({ default: { ...renderer, name: 'OpenFormFocused' } }))
vi.mock('~/composables/useAlert', () => ({
  useAlert: () => ({ formValidationError: vi.fn(), remove: vi.fn() }),
}))
vi.mock('vue-i18n', async original => ({
  ...await original<typeof import('vue-i18n')>(),
  useI18n: () => ({ t: (key: string) => key, locale: ref('en') }),
}))
mockNuxtImport('useRoute', () => () => ({ name: 'forms-slug', path: '/forms/pdf', fullPath: '/forms/pdf', query: {} }))
mockNuxtImport('useFeatureFlag', () => () => false)
mockNuxtImport('useAuth', () => () => ({ user: () => ({ data: { value: null } }) }))
mockNuxtImport('useIsAuthenticated', () => () => ({ isAuthenticated: { value: false } }))
import OpenCompleteForm from '../../components/open/forms/OpenCompleteForm.vue'

function form(withDocument = true) {
  return {
    id: 12, slug: 'pdf', title: 'PDF backed', properties: [], presentation_style: 'focused',
    document_template: withDocument ? { revision_hash: 'a'.repeat(64), sha256: 'b'.repeat(64) } : null,
  }
}
function render(withDocument = true, mode = FormMode.LIVE) {
  return mountSuspended(OpenCompleteForm, {
    props: { form: form(withDocument), mode },
    global: { stubs: { VTransition: { template: '<div><slot /></div>' }, FirstSubmissionModal: true, UAlert: true } },
  })
}
beforeEach(() => {
  vi.stubGlobal('useWorkingFormStore', () => ({ setStructureService: () => {} }))
  mocks.submit.mockReset().mockResolvedValue({ submission_id: 'saved' })
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
})
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals() })

describe('live document review submission gate', () => {
  it('uses classic presentation and refuses an unread or failed original', async () => {
    const wrapper = await render()
    expect(wrapper.findComponent({ name: 'OpenForm' }).exists()).toBe(true)
    await wrapper.get('[data-submit]').trigger('click')
    expect(mocks.submit).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('document_template.review_required')
    await wrapper.get('[data-ready]').trigger('click')
    await wrapper.get('[data-source-error]').trigger('click')
    await wrapper.get('[data-submit]').trigger('click')
    expect(mocks.submit).not.toHaveBeenCalled()
  })

  it('forwards the verified hash and recorded document-review context', async () => {
    const wrapper = await render()
    await wrapper.get('[data-ready]').trigger('click')
    await wrapper.get('[data-submit]').trigger('click')
    await flushPromises()
    expect(mocks.submit).toHaveBeenCalledWith(expect.objectContaining({
      documentTemplateHash: 'a'.repeat(64),
      signatureAuditTrail: expect.arrayContaining([
        expect.objectContaining({ type: 'document_loaded', meta: { document_template_hash: 'a'.repeat(64), page: 1 } }),
      ]),
    }))
  })

  it('invalidates readiness when the server descriptor revision changes', async () => {
    const wrapper = await render()
    await wrapper.get('[data-ready]').trigger('click')
    await wrapper.setProps({ form: { ...form(), document_template: { revision_hash: 'c'.repeat(64), sha256: 'b'.repeat(64) } } })
    await wrapper.get('[data-submit]').trigger('click')
    expect(mocks.submit).not.toHaveBeenCalled()
  })

  it('does not add a document gate to ordinary forms or no-network preview mode', async () => {
    const ordinary = await render(false)
    expect(ordinary.findComponent({ name: 'OpenFormFocused' }).exists()).toBe(true)
    await ordinary.get('[data-submit]').trigger('click')
    await flushPromises()
    expect(mocks.submit).toHaveBeenCalledOnce()
    mocks.submit.mockClear()
    const preview = await render(true, FormMode.TEST)
    await preview.get('[data-submit]').trigger('click')
    await flushPromises()
    expect(mocks.submit).toHaveBeenCalledOnce()
  })
})
