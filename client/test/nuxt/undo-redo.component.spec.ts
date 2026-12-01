// @vitest-environment nuxt
import { describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { ref } from 'vue'

/**
 * Mount contract for the editor undo/redo control.
 *
 * `UndoRedo.vue` used to carry an `editor` prop whose `"view"` branch called
 * `useWorkingViewStore()` -- a store that exists in neither this tree nor
 * upstream OpnForm, so setting the prop was a guaranteed ReferenceError. The
 * only call site (`FormEditorNavbar.vue`) renders `<UndoRedo />` with no prop,
 * so the branch was unreachable and was removed rather than left armed.
 *
 * Nothing mounted this component in the test suite, so a regression here would
 * have surfaced only in the browser. These tests pin the behaviour that
 * actually matters: it mounts, renders both icon-only controls with accessible
 * names, disables them per canUndo/canRedo, and dispatches to the store.
 */

const { undo, redo, clearHistory, canUndo, canRedo } = vi.hoisted(() => ({
  undo: vi.fn(),
  redo: vi.fn(),
  clearHistory: vi.fn(),
  canUndo: { value: true },
  canRedo: { value: false },
}))

function i18nStub() {
  return { locale: { __v_isRef: true, value: 'he' }, t: (key: string) => key }
}

vi.mock('vue-i18n', async (importOriginal) => ({
  ...await importOriginal<typeof import('vue-i18n')>(),
  useI18n: () => i18nStub(),
}))

// `useI18n` is auto-imported in the app but the i18n module is disabled under
// VITEST (see nuxt.config.ts), so components resolve it off the global scope.
vi.stubGlobal('useI18n', i18nStub)
vi.stubGlobal('useWorkingFormStore', () => ({
  undo,
  redo,
  clearHistory,
  canUndo: canUndo.value,
  canRedo: canRedo.value,
}))
vi.stubGlobal('storeToRefs', (store: Record<string, unknown>) => ({
  canUndo: ref(store.canUndo),
  canRedo: ref(store.canRedo),
}))
vi.stubGlobal('defineShortcuts', () => {})

const stubs = {
  UTooltip: { template: '<div><slot /></div>' },
  UButton: {
    props: ['disabled', 'ariaLabel', 'icon'],
    template:
      '<button :disabled="disabled || undefined" :aria-label="ariaLabel" @click="$emit(\'click\')" />',
  },
}

async function mountUndoRedo() {
  const UndoRedo = (await import('~/components/open/editors/UndoRedo.vue')).default
  return mount(UndoRedo, { global: { stubs } })
}

describe('UndoRedo mounts and drives the working-form store', () => {
  it('renders both controls without the removed editor prop', async () => {
    const wrapper = await mountUndoRedo()

    const buttons = wrapper.findAll('button')
    expect(buttons).toHaveLength(2)
    // Icon-only controls: each must still expose an accessible name.
    for (const button of buttons) {
      expect(button.attributes('aria-label')).toBeTruthy()
    }
  })

  it('reflects canUndo / canRedo on the disabled state', async () => {
    const wrapper = await mountUndoRedo()
    const [undoButton, redoButton] = wrapper.findAll('button')

    expect(undoButton.attributes('disabled')).toBeUndefined()
    expect(redoButton.attributes('disabled')).toBeDefined()
  })

  it('dispatches undo to the store, clears history on mount, and honours the disabled redo', async () => {
    undo.mockClear()
    redo.mockClear()
    clearHistory.mockClear()

    const wrapper = await mountUndoRedo()
    expect(clearHistory).toHaveBeenCalled()

    const [undoButton, redoButton] = wrapper.findAll('button')
    await undoButton.trigger('click')
    expect(undo).toHaveBeenCalled()

    // canRedo is false, so the control is disabled and must not dispatch.
    await redoButton.trigger('click')
    expect(redo).not.toHaveBeenCalled()
  })
})
