// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { ref } from 'vue'
import BulkAddNoticeModal from '~/components/pages/home/BulkAddNoticeModal.vue'
import BulkReplaceTextModal from '~/components/pages/home/BulkReplaceTextModal.vue'
import { translateWith } from '../support/i18n'

enableAutoUnmount(afterEach)

const locale = ref<'he' | 'en'>('he')
const preview = vi.fn()
const run = vi.fn()
const t = (key: string) => translateWith(locale.value, key)

vi.mock('@tanstack/vue-query', () => ({
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
}))
vi.mock('~/composables/useAppDirection', () => ({
  useAppDirection: () => ({ direction: ref('rtl') }),
}))
vi.mock('~/composables/query/forms/useBulkFormJobs', () => {
  const runner = () => ({
    state: ref('idle'), job: ref(null), error: ref(null), progress: ref(0),
    run, reset: vi.fn(), preview,
  })
  return { useBulkNotice: runner, useBulkTextReplace: runner }
})

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubGlobal('useI18n', () => ({ t, locale }))
})
afterEach(() => vi.unstubAllGlobals())

describe.each([
  { kind: 'notice', component: BulkAddNoticeModal, input: 'content' },
  { kind: 'replace', component: BulkReplaceTextModal, input: 'search' },
])('bulk $kind preview errors', ({ kind, component, input }) => {
  it.each([
    { language: 'he' as const, cause: { data: { message: 'Server Error' } }, message: null },
    { language: 'he' as const, cause: { data: { message: 'אין הרשאה' } }, message: 'אין הרשאה' },
    { language: 'en' as const, cause: { data: { message: 'Preview unavailable' } }, message: 'Preview unavailable' },
    { language: 'en' as const, cause: new Error('[POST] /bulk: 500 Internal Server Error'), message: null },
  ])('keeps failures readable in $language: $message', async ({ language, cause, message }) => {
    locale.value = language
    preview.mockRejectedValue(cause)
    const inputStub = {
      props: ['modelValue'],
      emits: ['update:modelValue'],
      template: '<input :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)" />',
    }
    const wrapper = mount(component, {
      props: { modelValue: true, workspaceId: 7, ids: [1] },
      global: {
        mocks: { $t: t },
        stubs: {
          UModal: { template: '<div><slot name="body" /><slot name="footer" /></div>' },
          UFormField: { template: '<div><slot /></div>' },
          UButton: { props: ['disabled'], template: '<button :disabled="disabled"><slot /></button>' },
          UInput: inputStub,
          UTextarea: inputStub,
          UProgress: true,
          URadioGroup: true,
          UCheckbox: true,
          BulkUndoButton: true,
        },
      },
    })

    await wrapper.get(`[data-testid="bulk-${kind}-${input}"]`).setValue('Notice')
    await wrapper.get(`[data-testid="bulk-${kind}-preview-button"]`).trigger('click')
    await flushPromises()

    expect(preview).toHaveBeenCalledOnce()
    expect(wrapper.get(`[data-testid="bulk-${kind}-preview-error"]`).text()).toBe(message || t(`dashboard.${kind}.error`))
    expect(wrapper.get(`[data-testid="bulk-${kind}-apply"]`).attributes('disabled')).toBeDefined()
    expect(run).not.toHaveBeenCalled()
  })
})
