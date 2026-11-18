import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h } from 'vue'
import { mount, type VueWrapper } from '@vue/test-utils'
import { FormMode } from '../../lib/forms/FormModeStrategy'
import { useFormManager } from '../../lib/forms/composables/useFormManager'
import { readRememberedFields, saveRememberedField } from '../../lib/forms/remembered-fields'

const mocks = vi.hoisted(() => ({ submit: vi.fn() }))
vi.mock('~/composables/components/stripe/useStripeElements', () => ({
  createStripeElements: () => ({}),
}))
vi.mock('~/lib/forms/composables/useFormSubmission', () => ({
  useFormSubmission: () => ({ submit: mocks.submit }),
}))
vi.mock('~/lib/forms/composables/useFormValidation', () => ({
  useFormValidation: () => ({ filterValidatableFields: () => [], onValidationFailure: vi.fn() }),
}))
vi.mock('~/lib/forms/composables/useFormTimer', () => ({
  useFormTimer: () => ({ start: vi.fn(), stop: vi.fn(), reset: vi.fn(), getCompletionTime: () => 12 }),
}))

const field = { id: 'reporter', type: 'text', name: 'Reported by', remember_on_device: true }
const config = { id: 7, definition_revision: 1, slug: 'remember-report', properties: [field] }
const wrappers: VueWrapper[] = []
let values: Map<string, string>
beforeEach(() => {
  values = new Map()
  vi.stubGlobal('useI18n', () => ({ t: (key: string) => key }))
  vi.stubGlobal('localStorage', {
    getItem: vi.fn((key: string) => values.get(key) ?? null),
    setItem: vi.fn((key: string, value: string) => { values.set(key, value) }),
    removeItem: vi.fn((key: string) => values.delete(key)),
  })
  mocks.submit.mockReset().mockResolvedValue({ submission_id: 'synthetic' })
  vi.spyOn(window, 'postMessage').mockImplementation(() => {})
})
afterEach(() => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount())
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function setup(presentationStyle: string) {
  let manager: ReturnType<typeof useFormManager> | undefined
  wrappers.push(mount(defineComponent({
    setup() {
      manager = useFormManager({ ...config, presentation_style: presentationStyle }, FormMode.LIVE)
      return () => h('div')
    },
  })))
  if (!manager) throw new Error('Manager not initialized')
  return manager
}

describe.each(['classic', 'focused'])('remembered values in the %s form lifecycle', presentation => {
  it('restores on restart, never auto-saves during submit, and respects forgetting', async () => {
    saveRememberedField(config, field, 'Dana')
    const manager = setup(presentation)
    await manager.initialize({ skipPendingSubmission: true, skipUrlParams: true })
    expect(manager.form.reporter).toBe('Dana')
    manager.form.reporter = 'Guest'
    await manager.submit()
    expect(mocks.submit).toHaveBeenCalledOnce()
    expect(readRememberedFields(config).entries.reporter.value).toBe('Dana')
    await manager.restart({ skipUrlParams: true })
    expect(manager.form.data()).toEqual({ reporter: 'Dana' })
    manager.rememberedFields.forget(field)
    expect(manager.form.reporter).toBe('Dana')
    await manager.restart({ skipUrlParams: true })
    expect(manager.form.reporter).toBeUndefined()
    expect(values.size).toBe(0)
  })
})

describe.each(['classic', 'focused'])('a remembered single choice in the %s form lifecycle', presentation => {
  const choice = {
    id: 'reporter', type: 'select', name: 'מדווח ע"י', remember_on_device: true, prefill: 'יוסי כהן',
    select: { options: [{ id: 'a', name: 'דנה לוי' }, { id: 'b', name: 'יוסי כהן' }] },
  }
  const choiceConfig = { ...config, properties: [choice] }

  function setupChoice(formConfig: typeof choiceConfig) {
    let manager: ReturnType<typeof useFormManager> | undefined
    wrappers.push(mount(defineComponent({
      setup() {
        manager = useFormManager({ ...formConfig, presentation_style: presentation }, FormMode.LIVE)
        return () => h('div')
      },
    })))
    if (!manager) throw new Error('Manager not initialized')
    return manager
  }

  it('preselects the saved option over the owner default and falls back once forgotten', async () => {
    saveRememberedField(choiceConfig, choice, 'דנה לוי')
    const manager = setupChoice(choiceConfig)
    await manager.initialize({ skipPendingSubmission: true, skipUrlParams: true })
    expect(manager.form.reporter).toBe('דנה לוי')
    expect(manager.rememberedFields.stateFor(choice)).toMatchObject({ saved: true, unchanged: true })
    manager.rememberedFields.forget(choice)
    await manager.restart({ skipUrlParams: true })
    expect(manager.form.reporter).toBe('יוסי כהן')
  })

  it('does not preselect an option that has since been renamed', async () => {
    saveRememberedField(choiceConfig, choice, 'דנה לוי')
    const renamed = { ...choiceConfig, properties: [{ ...choice, select: { options: [
      { id: 'a', name: 'דנה לוי-כהן' }, { id: 'b', name: 'יוסי כהן' },
    ] } }] }
    const manager = setupChoice(renamed)
    await manager.initialize({ skipPendingSubmission: true, skipUrlParams: true })
    expect(manager.form.reporter).toBe('יוסי כהן')
    expect(values.size).toBe(0)
  })
})
