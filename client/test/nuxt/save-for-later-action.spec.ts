// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { computed, reactive, ref, shallowRef } from 'vue'
import SaveForLaterAction from '~/components/open/forms/save-for-later/SaveForLaterAction.vue'

/**
 * "שמירה והמשך אחר כך" as the respondent meets it: a quiet action that asks
 * where to email the link, says where it went, and never loses the answers
 * when the server refuses. The form manager is a stand-in; saving itself is
 * covered by the API's SaveForLaterTest and the composable's own spec.
 */

enableAutoUnmount(afterEach)

const properties = [
  { id: 'name', name: 'Name', type: 'text' },
  { id: 'email', name: 'Email', type: 'email' },
  { id: 'sig', name: 'Signature', type: 'signature' },
]

function manager({ mode = 'live', answers = { name: 'Dana', email: 'dana@example.com' }, offers = true, pages = 2 } = {}) {
  const data = ref<Record<string, unknown>>(answers)
  return {
    data,
    formManager: {
      config: ref({
        slug: 'intake', color: '#2563eb', properties, offers_save_for_later: offers,
        save_for_later: true, workspace: { features: { partial_submissions: true } },
      }),
      mode: ref(mode),
      form: { data: () => data.value },
      // A shallow ref, as in the form manager: a deep one would unwrap pageCount.
      structure: shallowRef({ pageCount: ref(pages) }),
      state: reactive({ isSubmitted: false }),
      saveForLater: {
        lastSaved: shallowRef<null | Record<string, unknown>>(null),
        behind: ref(false),
        panelOpen: ref(false),
        save: vi.fn(),
        revoke: vi.fn(),
      },
    },
  }
}

type Manager = ReturnType<typeof manager>['formManager']

function mountAction(formManager: Manager, { allowed = true } = {}) {
  return mountSuspended(SaveForLaterAction, {
    attachTo: document.body,
    props: { formManager },
    global: {
      provide: { 'formy:save-for-later': computed(() => allowed) },
      stubs: {
        Icon: { props: ['name'], template: '<i :data-icon="name" />' },
        // Stand-in for vue-i18n's <i18n-t>: keeps the key visible and renders the named slots.
        'i18n-t': { props: ['keypath', 'tag'], template: '<span :data-keypath="keypath"><slot name="email" /> <slot name="date" /></span>' },
        UButton: {
          name: 'UButton',
          inheritAttrs: false,
          emits: ['click'],
          template: '<button type="button" v-bind="$attrs" @click="$emit(\'click\', $event)">{{ $attrs.label }}<slot /></button>',
        },
      },
    },
  })
}

const reducedMotion = () => ({
  matches: true, media: '(prefers-reduced-motion: reduce)', onchange: null,
  addListener: vi.fn(), removeListener: vi.fn(), addEventListener: vi.fn(), removeEventListener: vi.fn(), dispatchEvent: vi.fn(),
})

describe('the save and continue later action', () => {
  beforeEach(() => {
    // Keys echoed as in the shared stub, plus what they are given, so a spec
    // can tell which number or date reached the copy.
    vi.stubGlobal('useI18n', () => ({
      locale: ref('he'),
      t: (key: string, ...args: unknown[]) => [key, ...args.map(arg => (typeof arg === 'object' ? JSON.stringify(arg) : String(arg)))].join(' '),
    }))
    vi.stubGlobal('matchMedia', vi.fn(reducedMotion))
    window.matchMedia = vi.fn(reducedMotion) as unknown as typeof window.matchMedia
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('is there from the first step, and a save with nothing in it says so', async () => {
    const { formManager } = manager({ answers: {} })
    const wrapper = await mountAction(formManager)
    await wrapper.find('[data-testid="save-for-later-trigger"]').trigger('click')
    await flushPromises()
    await wrapper.find('input[name="save_for_later_email"]').setValue('dana@example.com')
    await wrapper.find('[data-testid="save-for-later-send"]').trigger('click')
    await flushPromises()
    expect(formManager.saveForLater.save).not.toHaveBeenCalled()
    expect(wrapper.find('[data-testid="save-for-later-error"]').text()).toContain('forms.save_for_later.errors.empty')
  })

  it('tells the page while it is open, so the page holds its own save notice', async () => {
    const { formManager } = manager()
    const wrapper = await mountAction(formManager)
    const trigger = wrapper.find('[data-testid="save-for-later-trigger"]')
    await trigger.trigger('click')
    await flushPromises()
    expect(formManager.saveForLater.panelOpen.value).toBe(true)
    await trigger.trigger('click')
    await flushPromises()
    expect(formManager.saveForLater.panelOpen.value).toBe(false)
  })

  it('marks a link that is out, and says when its draft fell behind', async () => {
    const { formManager } = manager()
    const wrapper = await mountAction(formManager)
    expect(wrapper.find('[data-testid="save-for-later-trigger"] i').attributes('data-icon')).toBe('i-heroicons-bookmark')
    formManager.saveForLater.lastSaved.value = {
      email: 'dana@example.com', mailed: false, expires_at: '2026-12-10T10:00:00Z', saved_at: '2026-11-10T10:00:00Z',
    }
    await flushPromises()
    expect(wrapper.find('[data-testid="save-for-later-trigger"] i').attributes('data-icon')).toBe('i-heroicons-bookmark-solid')
    expect(wrapper.find('[data-testid="save-for-later-saved-line"]').text()).toContain('forms.save_for_later.saved_line ')
    formManager.saveForLater.behind.value = true
    await flushPromises()
    expect(wrapper.find('[data-testid="save-for-later-saved-line"]').text()).toContain('forms.save_for_later.saved_line_behind')
  })

  it('never shows on a copy that already knows its response', async () => {
    const { formManager } = manager()
    const wrapper = await mountAction(formManager, { allowed: false })
    expect(wrapper.find('[data-testid="save-for-later"]').exists()).toBe(false)
  })

  it('never shows on a short single-page form', async () => {
    const { formManager } = manager({ pages: 1 })
    const wrapper = await mountAction(formManager)
    expect(wrapper.find('[data-testid="save-for-later"]').exists()).toBe(false)
  })

  it('asks for the address the form already has, then says where the link went', async () => {
    const { formManager } = manager()
    formManager.saveForLater.save.mockImplementation(async () => {
      formManager.saveForLater.lastSaved.value = {
        email: 'dana@example.com', mailed: true, sent_at: '2026-11-10T10:00:00Z',
        expires_at: '2026-12-10T10:00:00Z', saved_at: '2026-11-10T10:00:00Z',
      }
      return formManager.saveForLater.lastSaved.value
    })
    const wrapper = await mountAction(formManager)
    const trigger = wrapper.find('[data-testid="save-for-later-trigger"]')
    expect(trigger.attributes('aria-expanded')).toBe('false')
    await trigger.trigger('click')
    await flushPromises()
    expect(trigger.attributes('aria-expanded')).toBe('true')
    const input = wrapper.find('input[name="save_for_later_email"]')
    expect((input.element as HTMLInputElement).value).toBe('dana@example.com')
    expect(wrapper.find('[data-testid="save-for-later-note-signature"]').exists()).toBe(true)

    await wrapper.find('[data-testid="save-for-later-send"]').trigger('click')
    await flushPromises()
    expect(formManager.saveForLater.save).toHaveBeenCalledWith(expect.objectContaining({ email: 'dana@example.com' }))
    expect(wrapper.find('[data-testid="save-for-later-panel"]').attributes('data-phase')).toBe('sent')
    expect(wrapper.find('[data-testid="save-for-later-sent-email"]').text()).toBe('dana@example.com')
    expect(wrapper.text()).toContain('2026')
  })

  it('refuses an address that is not one, without saving', async () => {
    const { formManager } = manager({ answers: { name: 'Dana' } })
    const wrapper = await mountAction(formManager)
    await wrapper.find('[data-testid="save-for-later-trigger"]').trigger('click')
    await flushPromises()
    await wrapper.find('input[name="save_for_later_email"]').setValue('dana-at-example')
    await wrapper.find('[data-testid="save-for-later-send"]').trigger('click')
    await flushPromises()
    expect(formManager.saveForLater.save).not.toHaveBeenCalled()
    expect(wrapper.find('input[name="save_for_later_email"]').attributes('aria-invalid')).toBe('true')
  })

  it('says how long to wait when too many links were sent, and keeps the panel open', async () => {
    const { formManager } = manager()
    formManager.saveForLater.save.mockRejectedValue({ status: 429, data: { retry_after: 600 } })
    const wrapper = await mountAction(formManager)
    await wrapper.find('[data-testid="save-for-later-trigger"]').trigger('click')
    await flushPromises()
    await wrapper.find('[data-testid="save-for-later-send"]').trigger('click')
    await flushPromises()
    const error = wrapper.find('[data-testid="save-for-later-error"]')
    expect(error.exists()).toBe(true)
    expect(error.attributes('role')).toBe('alert')
    expect(error.text()).toContain('10')
    // A wait, not a fault.
    expect(error.classes()).toContain('bg-amber-50/80')
    expect(wrapper.find('[data-testid="save-for-later-panel"]').attributes('data-phase')).toBe('compose')
  })

  it('explains a refusal from the server and then withdraws the action', async () => {
    const { formManager } = manager()
    formManager.saveForLater.save.mockRejectedValue({ status: 403, data: { code: 'save_for_later_unavailable' } })
    const wrapper = await mountAction(formManager)
    await wrapper.find('[data-testid="save-for-later-trigger"]').trigger('click')
    await flushPromises()
    await wrapper.find('[data-testid="save-for-later-send"]').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-testid="save-for-later-error"]').exists()).toBe(true)
    await wrapper.find('[data-testid="save-for-later-trigger"]').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-testid="save-for-later"]').exists()).toBe(false)
  })

  it('shows the owner the same panel in a preview, without sending anything', async () => {
    const { formManager } = manager({ mode: 'preview' })
    const wrapper = await mountAction(formManager)
    await wrapper.find('[data-testid="save-for-later-trigger"]').trigger('click')
    await flushPromises()
    await wrapper.find('[data-testid="save-for-later-send"]').trigger('click')
    await flushPromises()
    expect(formManager.saveForLater.save).not.toHaveBeenCalled()
    expect(wrapper.find('[data-testid="save-for-later-panel"]').attributes('data-phase')).toBe('preview')
  })

  it('cancels a link sent to the wrong address and asks again', async () => {
    const { formManager } = manager()
    formManager.saveForLater.save.mockImplementation(async () => {
      formManager.saveForLater.lastSaved.value = {
        email: 'dana@example.com', mailed: true, expires_at: '2026-12-10T10:00:00Z', saved_at: '2026-11-10T10:00:00Z',
      }
      return formManager.saveForLater.lastSaved.value
    })
    formManager.saveForLater.revoke.mockImplementation(async () => {
      formManager.saveForLater.lastSaved.value = null
      return true
    })
    const wrapper = await mountAction(formManager)
    await wrapper.find('[data-testid="save-for-later-trigger"]').trigger('click')
    await flushPromises()
    await wrapper.find('[data-testid="save-for-later-send"]').trigger('click')
    await flushPromises()
    await wrapper.find('[data-testid="save-for-later-not-mine"]').trigger('click')
    await flushPromises()
    expect(formManager.saveForLater.revoke).toHaveBeenCalledTimes(1)
    expect(wrapper.find('[data-testid="save-for-later-panel"]').attributes('data-phase')).toBe('compose')
    expect((wrapper.find('input[name="save_for_later_email"]').element as HTMLInputElement).value).toBe('')
  })

  it('closes on Escape and gives focus back to the action', async () => {
    const { formManager } = manager()
    const wrapper = await mountAction(formManager)
    const trigger = wrapper.find('[data-testid="save-for-later-trigger"]')
    await trigger.trigger('click')
    await flushPromises()
    await wrapper.find('[data-testid="save-for-later"]').trigger('keydown', { key: 'Escape' })
    await flushPromises()
    expect(trigger.attributes('aria-expanded')).toBe('false')
    expect(document.activeElement).toBe(trigger.element)
  })
})
