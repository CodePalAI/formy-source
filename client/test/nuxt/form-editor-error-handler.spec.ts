// @vitest-environment nuxt
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { defineComponent, h, reactive, ref } from 'vue'
import { storeToRefs } from 'pinia'

import FormEditorErrorHandler from '~/components/open/forms/components/FormEditorErrorHandler.vue'

/**
 * Contract for the form editor crash screen.
 *
 * Two bugs this suite exists for:
 *  1. The boundary swallowed the error (`onErrorCaptured` returns false), so a
 *     form editor crash never reached Sentry — only the browser console.
 *  2. "דיווח על התקלה" only spoke to Crisp, which Formy does not configure, so
 *     the button silently did nothing.
 */

const sentry = vi.hoisted(() => ({
  captureException: vi.fn(() => 'event-id-123'),
  showReportDialog: vi.fn(),
  lastEventId: vi.fn(() => undefined),
  dsn: { value: 'https://public@sentry.example/1' as string | null },
  scope: { setTag: vi.fn(), setContext: vi.fn() },
}))

vi.mock('@sentry/core', () => ({
  captureException: sentry.captureException,
  withScope: (callback: (scope: unknown) => unknown) => callback(sentry.scope),
  getClient: () => ({ getDsn: () => sentry.dsn.value }),
  lastEventId: sentry.lastEventId,
}))

vi.mock('@sentry/vue', () => ({
  showReportDialog: sentry.showReportDialog,
}))

const crisp = vi.hoisted(() => ({
  enableChatbot: vi.fn(),
  pauseChatBot: vi.fn(),
  pushEvent: vi.fn(),
  openAndShowChat: vi.fn(),
  showMessage: vi.fn(),
}))
const support = vi.hoisted(() => ({ open: vi.fn() }))

const stores = vi.hoisted(() => ({
  crispEnabled: { value: false },
  undo: vi.fn(),
}))

mockNuxtImport('useCrisp', () => () => crisp)
mockNuxtImport('useSupport', () => () => support)

const Boom = defineComponent({
  setup() {
    throw new Error('editor exploded')
  },
  render: () => h('div'),
})

const UButtonStub = defineComponent({
  props: { icon: { type: String, default: '' } },
  emits: ['click'],
  setup: (_props, { slots, emit }) => () =>
    h('button', { onClick: (event: Event) => emit('click', event) }, slots.default?.()),
})

function mountCrashed() {
  return mount(FormEditorErrorHandler, {
    slots: { default: () => h(Boom) },
    global: { stubs: { UButton: UButtonStub } },
  })
}

describe('FormEditorErrorHandler', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    // Pinia stores are resolved off the global scope in this environment (see
    // test/nuxt/setup.ts), so stub them the same way.
    ;(globalThis as any).storeToRefs = storeToRefs
    ;(globalThis as any).useAppStore = () => reactive({
      get crispEnabled() {
        return stores.crispEnabled.value
      },
    })
    ;(globalThis as any).useWorkingFormStore = () => ({
      content: ref({ slug: 'my-form', id: 7, workspace_id: 3 }),
      undo: stores.undo,
    })
    ;(globalThis as any).useAuthStore = () => ({
      user: { name: 'דנה', email: 'dana@example.test' },
    })
    sentry.captureException.mockReturnValue('event-id-123')
    sentry.lastEventId.mockReturnValue(undefined)
    sentry.dsn.value = 'https://public@sentry.example/1'
    stores.crispEnabled.value = false
  })

  it('reports the caught crash to Sentry with editor context', async () => {
    const wrapper = mountCrashed()
    await flushPromises()

    expect(wrapper.text()).toContain('אופס! משהו השתבש.')
    expect(sentry.captureException).toHaveBeenCalledTimes(1)
    expect(sentry.captureException.mock.calls[0][0]).toBeInstanceOf(Error)
    expect(sentry.scope.setTag).toHaveBeenCalledWith('error_boundary', 'form-editor')
    expect(sentry.scope.setContext).toHaveBeenCalledWith(
      'error_boundary',
      expect.objectContaining({ boundary: 'form-editor', form_slug: 'my-form', form_id: 7 }),
    )
  })

  it('opens the Sentry report dialog for the captured event', async () => {
    const wrapper = mountCrashed()
    await flushPromises()

    await wrapper.findAll('button')[1].trigger('click')

    expect(sentry.showReportDialog).toHaveBeenCalledTimes(1)
    expect(sentry.showReportDialog.mock.calls[0][0]).toMatchObject({
      eventId: 'event-id-123',
      user: { email: 'dana@example.test' },
    })
  })

  it('falls back to an editable contact draft when Sentry has no DSN', async () => {
    sentry.dsn.value = null

    const wrapper = mountCrashed()
    await flushPromises()
    await wrapper.findAll('button')[1].trigger('click')

    expect(sentry.showReportDialog).not.toHaveBeenCalled()
    expect(support.open).toHaveBeenCalledTimes(1)
    expect(support.open).toHaveBeenCalledWith({
      message: expect.stringContaining('event-id-123'),
    })
  })

  it('prefers Crisp when a workspace is configured', async () => {
    stores.crispEnabled.value = true

    const wrapper = mountCrashed()
    await flushPromises()
    await wrapper.findAll('button')[1].trigger('click')

    expect(crisp.openAndShowChat).toHaveBeenCalledTimes(1)
    expect(sentry.showReportDialog).not.toHaveBeenCalled()
  })

  it('undoes the last change and clears the error on "חזרה צעד אחד"', async () => {
    const wrapper = mountCrashed()
    await flushPromises()

    await wrapper.findAll('button')[0].trigger('click')
    await flushPromises()

    expect(stores.undo).toHaveBeenCalledTimes(1)
  })
})
