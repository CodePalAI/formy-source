import { mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h, reactive, ref } from 'vue'
import Control from '../../components/open/forms/components/RememberedFieldControl.vue'
import { useRememberedFields } from '../../lib/forms/composables/useRememberedFields'
import { FormMode } from '../../lib/forms/FormModeStrategy'
import he from '../../i18n/lang/he.json'
import en from '../../i18n/lang/en.json'

const wrappers: VueWrapper[] = []
const field = { id: 'reporter', type: 'text', name: 'Reported by', remember_on_device: true }
let messages: typeof he | typeof en = he
let values: Map<string, string>

beforeEach(() => {
  values = new Map()
  vi.stubGlobal('localStorage', {
    getItem: vi.fn((key: string) => values.get(key) ?? null),
    setItem: vi.fn((key: string, value: string) => { values.set(key, value) }),
    removeItem: vi.fn((key: string) => values.delete(key)),
  })
  vi.stubGlobal('useI18n', () => ({
    t: (key: string, params: Record<string, unknown> = {}) => {
      let result: unknown = messages
      for (const part of key.split('.')) result = result && typeof result === 'object' ? Reflect.get(result, part) : undefined
      return typeof result === 'string' ? result.replace(/\{(\w+)\}/g, (_, name) => String(params[name] ?? '')) : key
    },
  }))
})
afterEach(() => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount())
  vi.unstubAllGlobals()
})

function setup(mode = FormMode.LIVE, configuredField: Record<string, unknown> & { id: string, name: string } = field) {
  const form = reactive({ reporter: '' })
  const wrapper = mount(defineComponent({
    setup() {
      const memory = useRememberedFields(ref({ id: 7, properties: [configuredField] }), form, ref(mode), {
        getState: () => ({ hidden: false, effectiveDisabled: false }),
      })
      memory.load()
      return () => h(Control, { field: configuredField, memory })
    },
  }), { attachTo: document.body })
  wrappers.push(wrapper)
  return { wrapper, form }
}

describe.each([he, en])('respondent memory controls', locale => {
  beforeEach(() => { messages = locale })

  it('explains the scope, accepts explicit save/update, and forgets without clearing the answer', async () => {
    const { wrapper, form } = setup()
    expect(wrapper.get('button').attributes('disabled')).toBeDefined()
    expect(wrapper.text()).toContain('90')
    expect(wrapper.text()).toContain('255')
    form.reporter = 'Dana'
    await wrapper.vm.$nextTick()
    await wrapper.get('button').trigger('click')
    expect(wrapper.text()).toContain(messages.forms.remembered_field.current_saved)
    expect(wrapper.get('[role="status"]').text()).toBe(messages.forms.remembered_field.saved)
    expect(values.size).toBe(1)

    form.reporter = 'Dana Levy'
    await wrapper.vm.$nextTick()
    expect(wrapper.findAll('button')[0].text()).toBe(messages.forms.remembered_field.update)
    await wrapper.findAll('button')[0].trigger('click')
    expect([...values.values()][0]).toContain('Dana Levy')
    await wrapper.get('button').trigger('click')
    expect(values.size).toBe(0)
    expect(form.reporter).toBe('Dana Levy')
    expect(wrapper.get('[role="status"]').text()).toBe(messages.forms.remembered_field.forgotten)
  })

  it('shows a truthful error and keeps the Forget control available when removal fails', async () => {
    const { wrapper, form } = setup()
    form.reporter = 'Dana'
    await wrapper.vm.$nextTick()
    await wrapper.get('button').trigger('click')
    vi.mocked(localStorage.removeItem).mockImplementation(() => { throw new Error('Blocked') })
    await wrapper.get('button').trigger('click')
    expect(wrapper.get('[role="alert"]').text()).toBe(messages.forms.remembered_field.error_unavailable)
    expect(wrapper.find('[role="status"]').exists()).toBe(false)
    expect(values.size).toBe(1)
    expect(wrapper.findAll('button').at(-1)?.text()).toBe(messages.forms.remembered_field.forget)
    expect(wrapper.text()).not.toContain(messages.forms.remembered_field.current_saved)
  })

  it('shows an inert explanatory preview, never someone’s saved name', () => {
    const { wrapper } = setup(FormMode.PREVIEW)
    expect(wrapper.text()).toBe(messages.forms.remembered_field.preview)
    expect(wrapper.find('button').exists()).toBe(false)
    expect(localStorage.getItem).not.toHaveBeenCalled()
  })

  it('explains and enforces a field limit shorter than the browser-memory maximum', async () => {
    const { wrapper, form } = setup(FormMode.LIVE, { ...field, max_char_limit: 10 })
    expect(wrapper.text()).toContain('10')
    expect(wrapper.text()).not.toContain('255')
    form.reporter = '1234567890'
    await wrapper.vm.$nextTick()
    expect(wrapper.get('button').attributes('disabled')).toBeUndefined()
    form.reporter = '12345678901'
    await wrapper.vm.$nextTick()
    expect(wrapper.get('button').attributes('disabled')).toBeDefined()
  })
})

describe.each([he, en])('respondent memory controls for a single-choice field', locale => {
  const choice = {
    id: 'reporter', type: 'select', name: 'מדווח ע"י', remember_on_device: true,
    select: { options: [{ id: 'a', name: 'דנה לוי' }, { id: 'b', name: 'יוסי כהן' }] },
  }
  beforeEach(() => { messages = locale })

  it('speaks about the choice, not a typed value or a character limit', async () => {
    const copy = messages.forms.remembered_field.choice
    const { wrapper, form } = setup(FormMode.LIVE, choice)
    expect(wrapper.get('button').text()).toBe(copy.save)
    expect(wrapper.get('button').attributes('aria-label')).toBe(copy.save_aria.replace('{field}', choice.name))
    expect(wrapper.get('button').attributes('disabled')).toBeDefined()
    expect(wrapper.text()).toContain(copy.help.replace('{days}', '90'))
    expect(wrapper.text()).not.toContain('255')
    expect(wrapper.text()).not.toContain(copy.help_listed_only)

    form.reporter = 'יוסי כהן'
    await wrapper.vm.$nextTick()
    await wrapper.get('button').trigger('click')
    expect(wrapper.text()).toContain(copy.current_saved)
    expect(wrapper.get('[role="status"]').text()).toBe(copy.saved)
    expect([...values.values()][0]).toContain('יוסי כהן')

    form.reporter = 'דנה לוי'
    await wrapper.vm.$nextTick()
    expect(wrapper.findAll('button').map(button => button.text())).toEqual([copy.update, copy.forget])
    await wrapper.findAll('button')[1].trigger('click')
    expect(values.size).toBe(0)
    expect(form.reporter).toBe('דנה לוי')
    expect(wrapper.get('[role="status"]').text()).toBe(copy.forgotten)
  })

  it('says only a listed option can be remembered when the list accepts other answers', async () => {
    const copy = messages.forms.remembered_field.choice
    const { wrapper, form } = setup(FormMode.LIVE, { ...choice, allow_other: true })
    expect(wrapper.get('p[id]').text()).toContain(copy.help_listed_only)
    expect(wrapper.get('button').attributes('aria-describedby')).toBe(wrapper.get('p[id]').attributes('id'))
    form.reporter = 'מישהו אחר'
    await wrapper.vm.$nextTick()
    expect(wrapper.get('button').attributes('disabled')).toBeDefined()
    form.reporter = 'דנה לוי'
    await wrapper.vm.$nextTick()
    expect(wrapper.get('button').attributes('disabled')).toBeUndefined()
  })

  it('shows the choice wording in the editor preview', () => {
    const { wrapper } = setup(FormMode.PREVIEW, choice)
    expect(wrapper.text()).toBe(messages.forms.remembered_field.choice.preview)
  })
})
