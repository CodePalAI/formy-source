// @vitest-environment nuxt
import { describe, expect, it, vi, beforeEach } from 'vitest'
import { ref } from 'vue'
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query'
import { translateHe } from '../support/i18n'
import { announcesRequired } from '../support/accessible-name'

/**
 * `InputWrapper` renders `<label for="{field}">` above every field, without
 * knowing whether anything downstream actually carries that id. Nine field
 * types did not, so the label pointed at nothing: a screen reader announced the
 * control with no question attached, and `focusFirstInvalidField` — which
 * prefers `label[for]` as its scroll anchor — had nothing to scroll to.
 *
 * That is not a bug you can find by reading one component, because the defect
 * is the gap between two files. So this walks the type map in `BlockRenderer`
 * and asserts the join holds for every type a respondent can be shown.
 */
const i18nStub = () => ({ t: translateHe, locale: ref('he'), locales: ref(['he']) })
vi.mock('vue-i18n', async (importOriginal) => ({
  ...(await importOriginal<typeof import('vue-i18n')>()),
  useI18n: () => i18nStub(),
}))
vi.stubGlobal('useI18n', i18nStub)

beforeEach(() => {
  setActivePinia(createPinia())
  Element.prototype.scrollIntoView = vi.fn()
})

/**
 * Every component `BlockRenderer` can select, with whatever extra props it
 * needs to render its control. Keep this in step with the map there: a new
 * field type that never reaches this list is a new field type nobody checked.
 */
const FIELDS: Array<{ name: string, path: string, props?: Record<string, unknown> }> = [
  { name: 'TextInput', path: '../../components/forms/core/TextInput.vue' },
  { name: 'TextAreaInput', path: '../../components/forms/core/TextAreaInput.vue' },
  { name: 'CheckboxInput', path: '../../components/forms/core/CheckboxInput.vue' },
  { name: 'ToggleSwitchInput', path: '../../components/forms/core/ToggleSwitchInput.vue' },
  { name: 'SliderInput', path: '../../components/forms/core/SliderInput.vue' },
  { name: 'ColorInput', path: '../../components/forms/core/ColorInput.vue' },
  { name: 'ScaleInput', path: '../../components/forms/core/ScaleInput.vue' },
  { name: 'RatingInput', path: '../../components/forms/heavy/RatingInput.vue' },
  { name: 'DateInput', path: '../../components/forms/heavy/DateInput.vue' },
  { name: 'FileInput', path: '../../components/forms/heavy/FileInput.vue' },
  { name: 'BarcodeInput', path: '../../components/forms/heavy/BarcodeInput.vue' },
  { name: 'PhoneInput', path: '../../components/forms/heavy/PhoneInput.vue' },
  { name: 'SignatureInput', path: '../../components/forms/heavy/SignatureInput.vue' },
  {
    name: 'MatrixInput',
    path: '../../components/forms/heavy/MatrixInput.vue',
    props: { rows: ['שורה א'], columns: ['כן', 'לא'] },
  },
  {
    name: 'SelectInput',
    path: '../../components/forms/core/SelectInput.vue',
    props: { options: [{ id: 'a', name: 'הנדסה' }] },
  },
  {
    name: 'FlatSelectInput',
    path: '../../components/forms/core/FlatSelectInput.vue',
    props: { options: [{ id: 'a', name: 'הנדסה' }] },
  },
  {
    // A different shape, not a variation: `multiple` turns the radiogroup into
    // a plain `group`, which cannot carry `aria-required`, and no individual
    // checkbox is required on its own. Mounting only the single-choice form
    // let a silent required checkbox group ship once already.
    name: 'FlatSelectInput (multiple)',
    path: '../../components/forms/core/FlatSelectInput.vue',
    props: { options: [{ id: 'a', name: 'הנדסה' }], multiple: true },
  },
  {
    name: 'FocusedSelectorInput',
    path: '../../components/forms/core/FocusedSelectorInput.vue',
    props: { options: [{ name: 'הנדסה', value: 'a' }] },
  },
  {
    name: 'OptionSelectorInput',
    path: '../../components/forms/core/OptionSelectorInput.vue',
    props: { options: [{ name: 'הנדסה', value: 'a' }] },
  },
  { name: 'FocusedToggleInput', path: '../../components/forms/core/FocusedToggleInput.vue' },
  {
    // A group of groups. `aria-required` is invalid on its container, so a
    // required repeater has to announce the state on the entries that must be
    // filled instead.
    name: 'RepeaterInput',
    path: '../../components/forms/heavy/RepeaterInput.vue',
    props: {
      field: {
        id: 'field_a',
        name: 'חלוקה תקציבית',
        type: 'repeater',
        min_entries: 1,
        max_entries: 5,
        repeater: {
          fields: [
            { id: 'amount', name: 'סכום', type: 'number' },
          ],
        },
      },
    },
  },
]

/**
 * Not reachable from here, and why. Left explicit rather than silently absent,
 * because "this list does not mention it" and "we decided it cannot be checked"
 * look identical from the outside.
 *
 * - PaymentInput mounts a Stripe element from a network-loaded SDK; the id
 *   would land on a container it does not own.
 * - CodeInput and RichTextAreaInput are `.client`-suffixed editors whose
 *   third-party bundles do not resolve under the test environment.
 * - MaskInput wraps TextInput, which is covered above.
 */
const UNREACHABLE = ['PaymentInput', 'CodeInput', 'RichTextAreaInput', 'MaskInput']

const mountField = async (entry: typeof FIELDS[number]) => {
  const mod = await import(/* @vite-ignore */ entry.path)
  return mount(mod.default as never, {
    props: {
      name: 'field_a',
      label: 'לומד/ת במחלקה',
      required: true,
      modelValue: null,
      ...(entry.props ?? {}),
    },
    global: {
      mocks: { $t: translateHe },
      plugins: [[VueQueryPlugin, { queryClient: new QueryClient({ defaultOptions: { queries: { retry: false } } }) }]],
      stubs: {
        Loader: { template: '<span />' },
        InputHelp: true,
        Icon: true,
        UPopover: { template: '<div><slot name="anchor" /><slot /></div>' },
        // Draws to a canvas on mount, and happy-dom has no 2D context. The
        // markup under test is the field's own wrapper, not the pad.
        VueSignaturePad: { template: '<div class="signature-pad" />' },
      },
    },
  })
}

describe.each(FIELDS)('$name gives its label something to point at', (entry) => {
  it('renders an element carrying the id the label references', async () => {
    const wrapper = await mountField(entry)

    const label = wrapper.find('label[for]')
    expect(label.exists()).toBe(true)

    const target = label.attributes('for')
    expect(target).toBe('field_a')
    expect(wrapper.find(`[id="${target}"]`).exists()).toBe(true)

    wrapper.unmount()
  })

  it('announces that an answer is required', async () => {
    const wrapper = await mountField(entry)

    // Asserted as the outcome rather than one attribute: `aria-required` is
    // invalid on a group or a button, so those fields carry the word in their
    // name instead, and both are correct.
    expect(announcesRequired(wrapper, '[id="field_a"]', translateHe('forms.required_announcement'))).toBe(true)

    wrapper.unmount()
  })
})

describe('the field list keeps pace with the renderer', () => {
  it('covers every component BlockRenderer can select', async () => {
    const { readFileSync } = await import('node:fs')
    const { resolve } = await import('node:path')
    const source = readFileSync(
      resolve(__dirname, '../../components/open/forms/BlockRenderer.vue'),
      'utf8',
    )

    // Every `componentName = 'X'` and every `type: 'X'` entry in the map.
    const referenced = new Set(
      [...source.matchAll(/componentName = '([A-Za-z]+Input)'/g)].map(m => m[1])
        .concat([...source.matchAll(/:\s*'([A-Za-z]+Input)'/g)].map(m => m[1])),
    )

    const covered = new Set([...FIELDS.map(f => f.name.replace(/ \(.*\)$/, '')), ...UNREACHABLE])
    const missing = [...referenced].filter(name => !covered.has(name))

    expect(missing).toEqual([])
  })
})

/**
 * `aria-required` is only defined on widget roles. axe rejects it outright on
 * `role="group"`, on `role="button"` and on a plain `<button>`, which means a
 * well-meant binding there is not a harmless extra -- it is a violation, and
 * screen readers are free to ignore it. This list was established by running
 * axe over a synthetic document containing every combination we ship, not from
 * reading the spec.
 */
const ROLES_THAT_REJECT_REQUIRED = ['group', 'button', 'presentation', 'none', 'img', 'link']

describe.each(FIELDS)('$name only claims ARIA it is allowed to', (entry) => {
  it('never puts aria-required on a role that forbids it', async () => {
    const wrapper = await mountField(entry)

    const offenders = wrapper.findAll('[aria-required]')
      .map((el) => {
        const role = el.attributes('role')
          ?? (el.element.tagName === 'BUTTON' ? 'button' : '')
        return { role, html: el.html().slice(0, 80) }
      })
      .filter(({ role }) => ROLES_THAT_REJECT_REQUIRED.includes(role))

    expect(offenders).toEqual([])

    wrapper.unmount()
  })
})

