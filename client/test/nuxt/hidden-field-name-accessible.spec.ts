// @vitest-environment nuxt
import { describe, expect, it, vi, beforeEach } from 'vitest'
import { ref } from 'vue'
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query'
import { accessibleName } from '../support/accessible-name'

/**
 * "Hide the field name" is a setting about drawing, not about the question
 * existing. `BlockRenderer` used to satisfy it by passing `label: null`, which
 * also removed the field's accessible name: a screen reader reached an
 * unlabelled edit box, and on a select — whose trigger is a `<button>`, which a
 * `<label for>` cannot name — an unnamed button with nothing to go on.
 *
 * Found by axe on a live university consent form, on the field
 * "לומד/ת במחלקה:" (critical, `button-name`).
 */
const i18nStub = () => ({ t: (key: string) => key, locale: ref('he'), locales: ref(['he']) })
vi.mock('vue-i18n', async (importOriginal) => ({
  ...(await importOriginal<typeof import('vue-i18n')>()),
  useI18n: () => i18nStub(),
}))
vi.stubGlobal('useI18n', i18nStub)

const mocks = { $t: (key: string) => key }
const plugins = [[VueQueryPlugin, { queryClient: new QueryClient({ defaultOptions: { queries: { retry: false } } }) }]]

beforeEach(() => {
  setActivePinia(createPinia())
  Element.prototype.scrollIntoView = vi.fn()
})

const mountInput = async (path: string, props: Record<string, unknown>) => {
  const mod = await import(/* @vite-ignore */ path)
  return mount(mod.default as never, {
    props: { name: 'field', modelValue: null, ...props },
    global: {
      mocks,
      plugins,
      stubs: {
        Loader: { template: '<span />' },
        // VSelect puts its trigger in the popover's #anchor slot, which the
        // real component does not render without a floating-ui environment.
        UPopover: { template: '<div><slot name="anchor" /><slot /></div>' },
      },
    },
  })
}

describe('a field whose name is hidden keeps its accessible name', () => {
  it('renders the label, marked sr-only, rather than omitting it', async () => {
    const wrapper = await mountInput('../../components/forms/core/TextInput.vue', {
      label: 'לומד/ת במחלקה',
      hideFieldName: true,
    })

    const label = wrapper.find('label')
    expect(label.exists()).toBe(true)
    expect(label.text()).toContain('לומד/ת במחלקה')
    expect(label.classes()).toContain('sr-only')
    // `for` is what turns a visually hidden label into the input's name.
    expect(label.attributes('for')).toBe(wrapper.find('input').attributes('id'))

    wrapper.unmount()
  })

  it('leaves a visible label visible', async () => {
    const wrapper = await mountInput('../../components/forms/core/TextInput.vue', {
      label: 'לומד/ת במחלקה',
      hideFieldName: false,
    })

    const label = wrapper.find('label')
    expect(label.exists()).toBe(true)
    expect(label.classes()).not.toContain('sr-only')

    wrapper.unmount()
  })

  it.each([
    ['CheckboxInput', '../../components/forms/core/CheckboxInput.vue'],
    ['ToggleSwitchInput', '../../components/forms/core/ToggleSwitchInput.vue'],
  ])('%s hides its own label the same way', async (_name, path) => {
    const wrapper = await mountInput(path, { label: 'אני מאשר/ת', hideFieldName: true })

    const labels = wrapper.findAll('label').filter(l => l.text().includes('אני מאשר/ת'))
    expect(labels.length).toBeGreaterThan(0)
    for (const label of labels) expect(label.classes()).toContain('sr-only')

    wrapper.unmount()
  })

  it('names the select trigger button, which no <label for> can name', async () => {
    const wrapper = await mountInput('../../components/forms/core/SelectInput.vue', {
      label: 'לומד/ת במחלקה',
      hideFieldName: true,
      options: [{ id: 'a', name: 'הנדסה' }],
      placeholder: '',
    })

    const trigger = wrapper.find('button[aria-haspopup="listbox"]')
    expect(trigger.exists()).toBe(true)
    // Asserted as the name a screen reader resolves, not as one attribute: the
    // trigger points at the sr-only label rather than repeating it, so that the
    // question survives once an option is chosen and the button's own text
    // becomes the answer.
    expect(accessibleName(wrapper, 'button[aria-haspopup="listbox"]')).toBe('לומד/ת במחלקה')

    wrapper.unmount()
  })
})
