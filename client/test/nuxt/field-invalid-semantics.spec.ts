// @vitest-environment nuxt
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount } from '@vue/test-utils'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { nextTick, ref } from 'vue'
import { translateHe } from '../support/i18n'
import { announcesRequired } from '../support/accessible-name'
import Errors from '~/composables/lib/vForm/Errors'

import ColorInput from '~/components/forms/core/ColorInput.vue'
import TextAreaInput from '~/components/forms/core/TextAreaInput.vue'
import ScaleInput from '~/components/forms/core/ScaleInput.vue'
import RatingInput from '~/components/forms/heavy/RatingInput.vue'
import OptionSelectorInput from '~/components/forms/core/OptionSelectorInput.vue'
import ToggleSwitchInput from '~/components/forms/core/ToggleSwitchInput.vue'
import SliderInput from '~/components/forms/core/SliderInput.vue'
import PhoneInput from '~/components/forms/heavy/PhoneInput.vue'
import MatrixInput from '~/components/forms/heavy/MatrixInput.vue'
import FileInput from '~/components/forms/heavy/FileInput.vue'
import VSelect from '~/components/forms/core/components/VSelect.vue'
import DateInput from '~/components/forms/heavy/DateInput.vue'
import FocusedSelectorInput from '~/components/forms/core/FocusedSelectorInput.vue'

/**
 * A field that renders a red message but never sets `aria-invalid` tells a
 * sighted respondent it is wrong and tells a screen reader nothing. Two of
 * roughly twenty field types set it; the rest were silent.
 *
 * `useFormInput` now computes `ariaInvalid` centrally, so each field only has
 * to bind it to the element that actually carries the control's semantics —
 * the native input for text-like fields, and the `role="radiogroup"` /
 * `listbox` / `switch` container for grouped ones, because that is the element
 * assistive tech reports the state of.
 */

const fieldError = 'שדה חובה'

beforeEach(() => {
  vi.stubGlobal('useI18n', () => ({ t: translateHe, locale: ref('he') }))
})

/**
 * The real `Errors` class, not a hand-rolled stub: `HasError` calls `any()`,
 * `has()` and `get()` on it, and a partial fake silently diverges from the
 * behaviour under test.
 */
const newForm = () => ({ errors: new Errors() })

/** Where each field type is expected to carry the invalid state. */
const cases: Array<{ name: string, component: unknown, target: string, props?: Record<string, unknown> }> = [
  { name: 'ColorInput', component: ColorInput, target: 'input[type="color"]' },
  { name: 'TextAreaInput', component: TextAreaInput, target: 'textarea' },
  { name: 'ScaleInput', component: ScaleInput, target: '[role="radiogroup"]' },
  { name: 'RatingInput', component: RatingInput, target: '[role="radiogroup"]' },
  {
    name: 'OptionSelectorInput',
    component: OptionSelectorInput,
    target: '[role="listbox"]',
    props: { options: [{ name: 'א', value: 'a' }, { name: 'ב', value: 'b' }] },
  },
  // Nuxt UI's USwitch (which renders the `role="switch"` button in the app)
  // does not resolve under the test environment, so match the element the
  // attributes are bound to by its id instead.
  { name: 'ToggleSwitchInput', component: ToggleSwitchInput, target: '#field_a' },
  { name: 'SliderInput', component: SliderInput, target: 'input[type="range"]' },
  { name: 'PhoneInput', component: PhoneInput, target: 'input[type="text"]' },
  // Each matrix row is its own radiogroup, and the error applies to the field,
  // so every row has to carry it — not just the first.
  {
    name: 'MatrixInput',
    component: MatrixInput,
    target: '[role="radiogroup"]',
    props: { rows: ['שורה א', 'שורה ב'], columns: ['כן', 'לא'] },
  },
  { name: 'FileInput', component: FileInput, target: '[role="button"]' },
  // Opens a popup from a <button>, which a <label for> cannot name and the
  // wrapper's error text does not otherwise reach.
  { name: 'DateInput', component: DateInput, target: 'button[aria-haspopup]' },
  // The whole one-question-at-a-time layout answers through this, so a silent
  // listbox here is a silent listbox for every select on a focused form.
  {
    name: 'FocusedSelectorInput',
    component: FocusedSelectorInput,
    target: '[role="listbox"]',
    props: { options: [{ name: 'א', value: 'a' }, { name: 'ב', value: 'b' }] },
  },
]

/**
 * Mount clean, then push the error in — which is the real sequence, because
 * validation errors arrive from a submit on a form that is already on screen.
 *
 * It also matters for correctness of the test itself: fields that normalise
 * their model on mount (the matrix builds its row map) write through
 * `compVal`, and that setter clears the field's error. Seeding the error
 * before mount would have it wiped before a single assertion ran.
 */
const mountField = (entry: typeof cases[number]) => mount(entry.component as never, {
  props: {
    name: 'field_a',
    label: 'שדה',
    form: newForm(),
    ...(entry.props ?? {}),
  },
  global: {
    stubs: { InputHelp: true, Icon: true },
    mocks: { $t: translateHe },
  },
})

const mountWithError = async (entry: typeof cases[number]) => {
  const wrapper = mountField(entry)
  ;(wrapper.props('form') as { errors: Errors }).errors.set('field_a', fieldError)
  await nextTick()
  return wrapper
}

describe.each(cases)('$name error semantics', (entry) => {
  it('marks the control invalid when the field has an error', async () => {
    const target = (await mountWithError(entry)).find(entry.target)

    expect(target.exists()).toBe(true)
    expect(target.attributes('aria-invalid')).toBe('true')
  })

  it('points at the message describing what is wrong', async () => {
    const target = (await mountWithError(entry)).find(entry.target)

    expect(target.attributes('aria-describedby')).toContain('field_a')
  })

  it('claims nothing when the field is valid', () => {
    const target = mountField(entry).find(entry.target)

    expect(target.exists()).toBe(true)
    expect(target.attributes('aria-invalid')).toBeUndefined()
  })
})

/**
 * The dropdown is the one field whose control is a `<button>` owned by a
 * separate component, so it is covered directly: `SelectInput` hands down the
 * description ids, and `VSelect` turns its own `hasError` into the state on the
 * trigger. The shared table above cannot reach it because `v-select` does not
 * resolve under the test environment.
 */
describe('VSelect trigger error semantics', () => {
  const mountSelect = (props: Record<string, unknown>) => mount(VSelect as never, {
    props: { data: [{ name: 'א', value: 'a' }], optionKey: 'value', emitKey: 'value', ...props },
    global: {
      stubs: {
        Icon: true,
        Loader: true,
        // The trigger lives in the popover's anchor slot, and the real popover
        // does not resolve here, so render the slot directly.
        UPopover: { template: '<div><slot name="anchor" /></div>' },
      },
      mocks: { $t: translateHe },
    },
  })

  it('marks the trigger invalid when the field has an error', () => {
    const trigger = mountSelect({ hasError: true }).get('button[aria-haspopup="listbox"]')

    expect(trigger.attributes('aria-invalid')).toBe('true')
  })

  it('points the trigger at the description it is given', () => {
    const trigger = mountSelect({ hasError: true, describedBy: 'field_a-error' })
      .get('button[aria-haspopup="listbox"]')

    expect(trigger.attributes('aria-describedby')).toBe('field_a-error')
  })

  it('claims nothing when the field is valid', () => {
    const trigger = mountSelect({}).get('button[aria-haspopup="listbox"]')

    expect(trigger.attributes('aria-invalid')).toBeUndefined()
    expect(trigger.attributes('aria-describedby')).toBeUndefined()
  })

  it('is actually handed the ids by SelectInput', () => {
    // The wiring is only useful end to end if the field passes them down.
    const source = readFileSync(
      resolve(process.cwd(), 'components/forms/core/SelectInput.vue'),
      'utf8',
    )

    expect(source).toContain(':described-by="ariaDescribedBy"')
  })
})

/**
 * The focused layout answers a select through a `role="listbox"` the
 * respondent drives with single letters, so that element has to carry
 * everything the native control would have: whether an answer is compulsory,
 * whether the one given was rejected, and which options belong to it.
 *
 * Measured on a real focused form before this was wired: the listbox reported
 * only its name, so a required question sounded optional and a rejected one
 * sounded fine.
 */
describe('FocusedSelectorInput listbox semantics', () => {
  const mountFocused = (props: Record<string, unknown> = {}) => mount(FocusedSelectorInput as never, {
    props: {
      name: 'field_a',
      label: 'שדה',
      form: newForm(),
      options: [{ name: 'א', value: 'a' }, { name: 'ב', value: 'b' }],
      ...props,
    },
    global: {
      stubs: { InputHelp: true, Icon: true },
      mocks: { $t: translateHe },
    },
  })

  it('says a compulsory question is compulsory', () => {
    expect(mountFocused({ required: true }).find('[role="listbox"]').attributes('aria-required')).toBe('true')
  })

  it('does not claim an optional question is compulsory', () => {
    expect(mountFocused().find('[role="listbox"]').attributes('aria-required')).toBeUndefined()
  })

  /**
   * An element with no role between the listbox and its options breaks the
   * ownership ARIA requires, and a screen reader stops saying which choice
   * this is out of how many. The wrapper only carries layout classes, so it
   * is marked presentational rather than removed.
   */
  it('keeps every option owned by the listbox', () => {
    const listbox = mountFocused().find('[role="listbox"]')
    const options = listbox.findAll('[role="option"]')

    expect(options.length).toBe(2)
    options.forEach((option) => {
      const parent = option.element.parentElement as HTMLElement
      expect(parent === listbox.element || parent.getAttribute('role') === 'presentation').toBe(true)
    })
  })

  /**
   * Without an id the label's `for` dangles, and the helper that carries a
   * respondent back to a rejected answer cannot find the question text to
   * scroll to -- it lands them on the options with the question off-screen.
   */
  it('can be found by the label that names it', () => {
    expect(mountFocused().find('[role="listbox"]').attributes('id')).toBe('field_a')
  })
})

/**
 * A question that is not a text box never said it was a question.
 *
 * `InputWrapper` renders `<label for="{field}">` above every field, and the
 * required marker beside it is `aria-hidden` on purpose -- read aloud, an
 * asterisk is the word "asterisk". Native inputs carry `required` and are fine.
 * Everything that is a button or a group had neither: the `for` pointed at an
 * element that did not exist, and each control named itself instead of the
 * question -- "choose a date", "rating: 0 of 5", "choose a file or drag it
 * here".
 *
 * On a contract with a start date and an end date, both announced as "choose a
 * date". Both were required. Neither said so.
 */
const WIDGET_CASES = cases.filter(entry => [
  'ScaleInput', 'RatingInput', 'MatrixInput', 'FileInput', 'DateInput',
].includes(entry.name))

const mountRequired = (entry: typeof cases[number]) => mount(entry.component as never, {
  props: {
    name: 'field_a',
    label: 'תאריך תחילת ההתקשרות',
    required: true,
    form: newForm(),
    ...(entry.props ?? {}),
  },
  global: {
    stubs: { InputHelp: true, Icon: true },
    mocks: { $t: translateHe },
  },
})

describe.each(WIDGET_CASES)('$name announces the question it is asking', (entry) => {
  const requiredWord = translateHe('forms.required_announcement')

  it('says it is required', () => {
    expect(announcesRequired(mountRequired(entry), entry.target, requiredWord)).toBe(true)
  })

  it('says nothing about being required when it is not', () => {
    expect(announcesRequired(mountField(entry), entry.target, requiredWord)).toBe(false)
  })

  it('names the question before describing the control', () => {
    const label = mountRequired(entry).find(entry.target).attributes('aria-label')

    expect(label).toContain('תאריך תחילת ההתקשרות')
    // The control's own wording has to survive -- without it a screen reader
    // announces the question and nothing about what kind of answer it takes.
    expect(label?.length).toBeGreaterThan('תאריך תחילת ההתקשרות'.length + 1)
  })

  it('gives the label something to point at', () => {
    const wrapper = mountRequired(entry)
    const labelFor = wrapper.find('label[for]').attributes('for')

    expect(labelFor).toBe('field_a')
    expect(wrapper.find(`#${labelFor}`).exists()).toBe(true)
  })
})

/**
 * The dropdown names itself from its own contents, so once a respondent picks
 * an option the control announces the answer and loses the question: "חברה,
 * button". Pointing `aria-labelledby` at the label and then at the button is
 * the ARIA pattern for a select-only combobox, and gives back both.
 */
describe('VSelect names the question and the answer', () => {
  const mountSelect = (props: Record<string, unknown>) => mount(VSelect as never, {
    props: { data: [{ name: 'א', value: 'a' }], optionKey: 'value', emitKey: 'value', ...props },
    global: {
      stubs: {
        Icon: true,
        Loader: true,
        UPopover: { template: '<div><slot name="anchor" /></div>' },
      },
      mocks: { $t: translateHe },
    },
  })

  it('points at the label and at itself', () => {
    const trigger = mountSelect({ inputId: 'field_a', labelId: 'field_a-label' })
      .get('button[aria-haspopup="listbox"]')

    expect(trigger.attributes('id')).toBe('field_a')
    expect(trigger.attributes('aria-labelledby')).toBe('field_a-label field_a')
    // aria-labelledby wins over aria-label, so leaving both would be dead
    // markup that reads as though the fallback still applied.
    expect(trigger.attributes('aria-label')).toBeUndefined()
  })

  it('says it is required', () => {
    const wrapper = mountSelect({ inputId: 'field_a', labelId: 'field_a-label', ariaRequired: 'true' })

    // A plain button cannot carry `aria-required`, so the word joins the name.
    expect(announcesRequired(wrapper, 'button[aria-haspopup="listbox"]', translateHe('forms.required_announcement')))
      .toBe(true)
    expect(wrapper.get('button[aria-haspopup="listbox"]').attributes('aria-required')).toBeUndefined()
  })

  it('leaves every other dropdown in the product exactly as it was', () => {
    // VSelect is used across owner-side settings where no InputLabel renders an
    // id to point at; a dangling aria-labelledby there would leave the control
    // with no name at all.
    const trigger = mountSelect({ placeholder: 'בחר' }).get('button[aria-haspopup="listbox"]')

    expect(trigger.attributes('aria-labelledby')).toBeUndefined()
    expect(trigger.attributes('id')).toBeUndefined()
  })
})
