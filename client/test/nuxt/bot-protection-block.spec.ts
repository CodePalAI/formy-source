// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { computed, ref } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import AddFormBlock from '~/components/open/forms/components/form-components/AddFormBlock.vue'
import FormFieldsEditor from '~/components/open/forms/components/FormFieldsEditor.vue'
import { useWorkingFormStore } from '~/stores/working_form'
import { BOT_PROTECTION_TYPE } from '~/lib/forms/bot-protection'
import { translateWith } from '../support/i18n'

/**
 * Bot protection used to be reachable only as a toggle inside a settings tab.
 * Hovering it in the preview offered nothing, so an owner who did not want it —
 * and the generator turned it on for most forms — had no way to find out where
 * it lived. These cover the panes it now appears in, and the store action both
 * of them call.
 */

const workspace = ref({ id: 1, plan_tier: 'free', features: {} })
const wrappers: ReturnType<typeof mount>[] = []
const openSettings = vi.fn()
const alert = { success: vi.fn(), error: vi.fn() }

mockNuxtImport('useAlert', () => () => alert)
// AddFormBlock reaches the store through Nuxt's auto-import, which this
// environment does not resolve. The real composable stands in for it, so both
// panes and the assertions below share one store.
;(globalThis as unknown as Record<string, unknown>).useWorkingFormStore = useWorkingFormStore

vi.mock('~/composables/query/useCurrentWorkspace', () => ({
  useCurrentWorkspace: () => ({ current: workspace }),
}))
vi.mock('~/composables/useFeatureFlag', () => ({
  useFeatureFlag: (_key: string, fallback = false) => fallback,
  useFeatureFlagRef: (key: string, fallback = false) => computed(
    () => (key === 'repeatable_groups' ? true : fallback),
  ),
}))
vi.mock('~/composables/usePlanLimitUpgrade', () => ({
  openPlanLimitUpgrade: vi.fn(),
}))
vi.mock('~/composables/useAmplitude', () => ({
  useAmplitude: () => ({ logEvent: vi.fn() }),
}))

let store: ReturnType<typeof useWorkingFormStore>

const translate = (key: string, named?: Record<string, unknown>) => translateWith('he', key, named)

const sharedStubs = {
  Icon: true,
  BlockTypeIcon: true,
  UButton: { template: '<button><slot /></button>' },
  UBadge: { template: '<span><slot /></span>' },
  UTooltip: {
    props: ['text', 'disabled'],
    template: '<div :data-tooltip="disabled ? \'\' : text"><slot /></div>',
  },
  UInput: {
    props: ['modelValue'],
    emits: ['update:modelValue'],
    template: '<div><input :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)"><slot name="trailing" /></div>',
  },
  AiFieldGenerator: true,
  EditableTag: true,
  VueDraggable: { name: 'VueDraggable', props: ['clone'], template: '<div><slot /></div>' },
}

function mountPalette() {
  const wrapper = mount(AddFormBlock, {
    global: { mocks: { $t: translate }, stubs: sharedStubs },
  })
  wrappers.push(wrapper)
  return wrapper
}

function mountFieldsList() {
  const wrapper = mount(FormFieldsEditor, {
    global: {
      mocks: { $t: translate },
      provide: { 'formy:editor:openSettings': openSettings },
      stubs: sharedStubs,
    },
  })
  wrappers.push(wrapper)
  return wrapper
}

const paletteRow = (wrapper: ReturnType<typeof mount>) =>
  wrapper.find('[data-testid="palette-bot-protection"]')

beforeEach(() => {
  setActivePinia(createPinia())
  store = useWorkingFormStore()
  store.content = { properties: [], presentation_style: 'classic', use_captcha: false }
  alert.success.mockClear()
  openSettings.mockClear()
  vi.spyOn(store, 'addBlock').mockImplementation(() => {})
  vi.spyOn(store, 'closeAddFieldSidebar').mockImplementation(() => {})
  vi.spyOn(store, 'setBotProtection')
})

afterEach(() => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount())
  vi.restoreAllMocks()
})

describe('the palette entry', () => {
  it('offers bot protection in its own group', () => {
    const wrapper = mountPalette()

    expect(paletteRow(wrapper).exists()).toBe(true)
    expect(wrapper.text()).toContain(translate('editor.field_panel.security_fields'))
  })

  it('turns protection on and hands the preview back', async () => {
    const wrapper = mountPalette()

    await paletteRow(wrapper).trigger('click')

    expect(store.setBotProtection).toHaveBeenCalledWith(true)
    expect(store.closeAddFieldSidebar).toHaveBeenCalled()
  })

  // It never goes through addBlock: `bot_protection` is not in
  // blocks_types.json, so the plan gate would read `.name` off undefined, and
  // the fields-per-form limit does not apply to a form setting.
  it('never reaches the block pipeline', async () => {
    const wrapper = mountPalette()

    await paletteRow(wrapper).trigger('click')

    expect(store.addBlock).not.toHaveBeenCalled()
  })

  it('goes inert, with a reason, once it is on the form', async () => {
    store.content.use_captcha = true
    const wrapper = mountPalette()

    const row = paletteRow(wrapper)
    expect(row.attributes('aria-disabled')).toBe('true')
    expect(row.text()).toContain(translate('editor.bot_protection.added_short'))
    expect(row.element.parentElement?.getAttribute('data-tooltip'))
      .toBe(translate('editor.bot_protection.already_added'))

    await row.trigger('click')
    expect(store.setBotProtection).not.toHaveBeenCalled()
  })

  // `disabled` would be the obvious spelling and the wrong one: a disabled
  // button takes no pointer events, so the tooltip explaining why it is
  // unavailable could never open, and it leaves the tab order entirely.
  it('stays hoverable and reachable while inert', () => {
    store.content.use_captcha = true
    const wrapper = mountPalette()

    expect(paletteRow(wrapper).attributes('disabled')).toBeUndefined()
  })

  it('is findable by the words an owner types', async () => {
    const wrapper = mountPalette()

    await wrapper.find('input').setValue('ספאם')

    expect(paletteRow(wrapper).exists()).toBe(true)
  })

  // One row under a heading, so an empty version of this group is three lines
  // of chrome around nothing.
  it('takes its heading with it when a search excludes it', async () => {
    const wrapper = mountPalette()

    await wrapper.find('input').setValue('חתימה')

    expect(paletteRow(wrapper).exists()).toBe(false)
    expect(wrapper.text()).not.toContain(translate('editor.field_panel.security_fields'))
  })
})

describe('the row in the fields list', () => {
  it('is absent until protection is on', () => {
    store.content.properties = [{ id: 'a', type: 'text', name: 'שם' }]

    expect(mountFieldsList().find('[data-testid="bot-protection-row"]').exists()).toBe(false)
  })

  it('says why it has no drag grip', () => {
    store.content.properties = [{ id: 'a', type: 'text', name: 'שם' }]
    store.content.use_captcha = true

    const row = mountFieldsList().find('[data-testid="bot-protection-row"]')

    expect(row.exists()).toBe(true)
    expect(row.text()).toContain(translate('editor.bot_protection.always_last'))
    expect(row.find('.field-drag-handle').exists()).toBe(false)
    // The action buttons are opacity-0 until the row is hovered, which only
    // works from inside an `ff-row`.
    expect(row.classes()).toContain('ff-row')
  })

  it('removes protection from the row', async () => {
    store.content.properties = [{ id: 'a', type: 'text', name: 'שם' }]
    store.content.use_captcha = true

    const wrapper = mountFieldsList()
    await wrapper.find('[data-testid="bot-protection-row-remove"]').trigger('click')

    expect(store.setBotProtection).toHaveBeenCalledWith(false)
  })

  // A form can lose its last field while protection stays on. The "add your
  // first field" empty state would hide the one block still on the form.
  it('keeps showing protection when every field is gone', () => {
    store.content.properties = []
    store.content.use_captcha = true

    const wrapper = mountFieldsList()

    expect(wrapper.find('[data-testid="bot-protection-row"]').exists()).toBe(true)
    expect(wrapper.text()).not.toContain(translate('editor.form_field.empty_title'))
  })

  // It is not a question, so it is not one of the "N שדות" the footer counts.
  it('is not counted as a field', () => {
    store.content.properties = [{ id: 'a', type: 'text', name: 'שם' }]
    store.content.use_captcha = true

    expect(mountFieldsList().text()).toContain(translate('editor.form_field.count_one'))
  })

  it('opens the security tab from the row', async () => {
    store.content.properties = [{ id: 'a', type: 'text', name: 'שם' }]
    store.content.use_captcha = true

    const wrapper = mountFieldsList()
    await wrapper.find('[data-testid="bot-protection-row-settings"]').trigger('click')

    expect(openSettings).toHaveBeenCalledWith('security')
  })
})

describe('the block type', () => {
  // blocks_types.json lists what may appear in `properties`; ~20 consumers
  // assume every key in it is a real block.
  it('is not a block type', async () => {
    const blocksTypes = (await import('~/data/blocks_types.json')).default
    expect(Object.keys(blocksTypes)).not.toContain(BOT_PROTECTION_TYPE)
  })
})

describe('the store action', () => {
  it('backfills a provider so the settings picker is never blank', () => {
    store.setBotProtection(true)

    expect(store.content.use_captcha).toBe(true)
    expect(store.content.captcha_provider).toBe('recaptcha')
  })

  it('keeps a provider the author already chose', () => {
    store.content.captcha_provider = 'hcaptcha'
    store.setBotProtection(false)
    store.setBotProtection(true)

    expect(store.content.captcha_provider).toBe('hcaptcha')
  })

  // Toggling to the value it already has would otherwise burn a history step
  // and, on removal, raise a toast for a removal that never happened.
  it('does nothing when the value is unchanged', () => {
    expect(store.setBotProtection(false)).toBe(false)
    expect(alert.success).not.toHaveBeenCalled()
  })

  it('offers an undo when protection is removed', () => {
    store.setBotProtection(true)
    alert.success.mockClear()

    store.setBotProtection(false)

    expect(store.content.use_captcha).toBe(false)
    expect(alert.success).toHaveBeenCalledOnce()
    const [body, , options] = alert.success.mock.calls[0]
    expect(body).toContain('Ctrl + Z')
    expect(options.title).toBe('ההגנה מפני בוטים הוסרה')
    expect(options.actions[0].label).toBe('בטל')
  })

  // Adding is visible in the preview on its own; a toast for it would be noise.
  it('stays quiet when protection is added', () => {
    store.setBotProtection(true)

    expect(alert.success).not.toHaveBeenCalled()
  })

  // A counter, not a flag: remove-then-re-add has to move the preview twice.
  it('asks the preview to scroll to it on every add', () => {
    const before = store.botProtectionRevealNonce

    store.setBotProtection(true)
    store.setBotProtection(false)
    store.setBotProtection(true)

    expect(store.botProtectionRevealNonce).toBe(before + 2)
  })

  it('survives being called before a form is loaded', () => {
    store.content = null

    expect(() => store.setBotProtection(true)).not.toThrow()
  })
})
