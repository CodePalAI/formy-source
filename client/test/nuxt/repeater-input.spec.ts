import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { computed, nextTick, reactive, ref } from 'vue'
import { get, set } from 'lodash-es'
import RepeaterInput from '../../components/forms/heavy/RepeaterInput.vue'
import Errors from '~/composables/lib/vForm/Errors'
import he from '~/i18n/lang/he.json'

/**
 * Translated with the real shipped Hebrew rather than echoed keys.
 *
 * The default stub in `test/nuxt/setup.ts` returns the key, which is enough
 * to keep a component from crashing but would let this suite pass with the
 * copy missing entirely — and copy is most of what a respondent judges this
 * field by.
 */
const translate = (key: string, params: Record<string, unknown> = {}) => {
  const message = key.split('.').reduce<any>((node, part) => node?.[part], he)
  if (typeof message !== 'string') return key
  return message.replace(/\{(\w+)\}/g, (_, name) => String(params[name] ?? ''))
}

beforeEach(() => {
  vi.stubGlobal('useI18n', () => ({ t: translate, locale: ref('he') }))
})

afterEach(() => {
  vi.unstubAllGlobals()
})

/**
 * The respondent-facing half of a repeatable group.
 *
 * The customer request behind this was concrete: one ₪300 invoice split
 * across three budget lines, filled once. What that costs the respondent —
 * how many clicks, whether focus follows them, whether a mis-click loses a
 * typed line — is what these tests hold still.
 */
describe('RepeaterInput', () => {
  const budgetGroup = (overrides = {}) => ({
    id: 'allocations',
    name: 'סעיפים תקציביים',
    type: 'repeater',
    min_entries: 1,
    max_entries: 5,
    total_field: 'amount',
    total_must_equal: 'invoice_total',
    total_label: 'סך ההקצאות',
    repeater: {
      fields: [
        {
          id: 'category',
          name: 'סעיף תקציבי',
          type: 'select',
          required: true,
          select: { options: [{ name: 'א' }, { name: 'ב' }, { name: 'ג' }] },
        },
        { id: 'amount', name: 'סכום', type: 'number', required: true },
      ],
    },
    ...overrides,
  })

  const createWrapper = ({ field = budgetGroup(), form = null, ...props } = {}) => {
    const formObject = reactive(form ?? { allocations: null, errors: new Errors() })

    const wrapper = mount(RepeaterInput, {
      props: {
        name: 'allocations',
        label: field.name,
        field,
        form: formObject,
        ...props,
      },
      global: {
        stubs: {
          InputWrapper: {
            template: '<div><slot name="label" /><slot /><slot name="help" /><slot name="error" /></div>',
          },
          UIcon: true,
          SelectInput: {
            props: ['name', 'form', 'label', 'options', 'required', 'clearable'],
            template: '<div class="stub-select" :data-name="name"><input :name="name" :required="required"></div>',
          },
          TextInput: {
            props: ['name', 'form', 'label', 'required', 'disabled'],
            setup(props) {
              return { value: computed({ get: () => get(props.form, props.name), set: value => set(props.form, props.name, value) }) }
            },
            template: '<div class="stub-text" :data-name="name"><input :name="name" v-model="value" :required="required" :disabled="disabled"></div>',
          },
        },
      },
    })

    return { wrapper, formObject }
  }

  /**
   * The owner asked for the second budget line to appear beside the first,
   * not under it. Stacked, three allocations read as six unrelated questions.
   */
  it('lays entries out side by side and keeps each one bounded', () => {
    const { wrapper } = createWrapper()

    const list = wrapper.find('[role="group"] > div')
    expect(list.classes().join(' ')).toContain('flex-row')
    expect(list.classes().join(' ')).toContain('flex-nowrap')
    expect(list.classes().join(' ')).toContain('overflow-x-auto')
    expect(list.classes().join(' ')).toContain('max-w-full')
  })

  it('opens on the minimum number of entries so the group is never an empty area with a button under it', () => {
    const { wrapper, formObject } = createWrapper()

    expect(formObject.allocations).toHaveLength(1)
    // Every child key present from the start, so an untouched entry has the
    // same shape the server validates.
    expect(formObject.allocations[0]).toEqual({ category: null, amount: null })
    expect(wrapper.findAll('[data-repeater-cell]')).toHaveLength(2)
  })

  it('opens on more entries when the owner requires more', () => {
    const { formObject } = createWrapper({ field: budgetGroup({ min_entries: 3 }) })

    expect(formObject.allocations).toHaveLength(3)
  })

  it('adds an entry and moves focus into it', async () => {
    const { wrapper, formObject } = createWrapper()
    // jsdom only focuses elements attached to the document.
    document.body.appendChild(wrapper.element)

    await wrapper.find('button[type="button"]').trigger('click')
    await nextTick()

    expect(formObject.allocations).toHaveLength(2)
    expect(document.activeElement?.getAttribute('name')).toBe('allocations.1.category')
  })

  it('binds every cell to the path the server reports errors at', () => {
    const { wrapper } = createWrapper({
      form: {
        allocations: [{ category: 'א', amount: 100 }, { category: 'ב', amount: 200 }],
        errors: new Errors(),
      },
    })

    const names = wrapper.findAll('[data-repeater-cell] input').map(input => input.attributes('name'))
    expect(names).toEqual([
      'allocations.0.category',
      'allocations.0.amount',
      'allocations.1.category',
      'allocations.1.amount',
    ])
  })

  const categoryCondition = {
    version: 1,
    conditions: {
      operatorIdentifier: 'and',
      children: [{
        identifier: 'category',
        value: {
          operator: 'equals', value: 'א',
          property_meta: { id: 'category', type: 'select', scope: 'item', repeater_id: 'allocations' },
        },
      }],
    },
  }

  it('shows a required child per item and restores its temporary answer without stale errors', async () => {
    const field = budgetGroup()
    field.repeater.fields.push({
      id: 'subcategory', name: 'תת סעיף', type: 'text', required: true, show_when: categoryCondition,
    })
    const errors = new Errors()
    errors.set({ 'allocations.0.subcategory': ['נדרש תת סעיף'] })
    const { wrapper, formObject } = createWrapper({
      field,
      form: {
        allocations: [
          { category: 'א', amount: 100, subcategory: 'תשובה ראשונה' },
          { category: 'ב', amount: 200, subcategory: 'תשובה שנייה' },
        ],
        errors,
      },
    })

    expect(wrapper.find('[data-repeater-cell="0-subcategory"] input').attributes('required')).toBeDefined()
    expect(wrapper.find('[data-repeater-cell="1-subcategory"]').exists()).toBe(false)
    formObject.allocations[0].category = 'ב'
    await nextTick()
    expect(wrapper.find('[data-repeater-cell="0-subcategory"]').exists()).toBe(false)
    expect(errors.has('allocations.0.subcategory')).toBe(false)
    expect(formObject.allocations[0].subcategory).toBe('תשובה ראשונה')

    formObject.allocations[0].category = 'א'
    await nextTick()
    expect(wrapper.get('[data-repeater-cell="0-subcategory"] input').element.value).toBe('תשובה ראשונה')
    expect(wrapper.find('[data-repeater-cell="1-subcategory"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('does not reinterpret saved answers through present-day conditions in read-only mode', () => {
    const field = budgetGroup()
    field.repeater.fields.push({
      id: 'subcategory', name: 'תת סעיף', type: 'text', show_when: categoryCondition,
    })
    const { wrapper } = createWrapper({
      field,
      readOnly: true,
      form: { allocations: [{ category: 'ב', amount: 100, subcategory: 'תשובה היסטורית' }], errors: new Errors() },
    })
    expect(wrapper.get('[data-repeater-cell="0-subcategory"] input').element.value).toBe('תשובה היסטורית')
    wrapper.unmount()
  })

  it('does not wait for a computed total field that does not apply to an item', () => {
    const field = budgetGroup({ total_field: 'conditional_total' })
    field.repeater.fields.push({
      id: 'conditional_total', name: 'סכום מותנה', type: 'computed',
      formula: '{amount}', show_when: categoryCondition,
    })
    const { wrapper } = createWrapper({
      field,
      expectedTotal: 100,
      form: {
        allocations: [{ category: 'א', amount: 100 }, { category: 'ב', amount: 200 }],
        errors: new Errors(),
      },
    })
    expect(wrapper.text()).toContain('חולקו 100.00 מתוך 100.00.')
    expect(wrapper.find('[data-repeater-computed="1-conditional_total"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('marks only the entry the server rejected', async () => {
    const errors = new Errors()
    errors.set({ 'allocations.1.amount': ['נדרש סכום'] })

    const { wrapper } = createWrapper({
      form: {
        allocations: [{ category: 'א', amount: 100 }, { category: 'ב', amount: null }],
        errors,
      },
    })
    await nextTick()

    const entries = wrapper.findAll('[role="group"][aria-label]')
    expect(entries).toHaveLength(2)
    expect(entries[0].classes().join(' ')).not.toContain('border-red-500')
    expect(entries[1].classes().join(' ')).toContain('border-red-500')
  })

  it('stops offering to add past the owner\'s cap and says why', async () => {
    const { wrapper, formObject } = createWrapper({
      field: budgetGroup({ max_entries: 2 }),
      form: {
        allocations: [{ category: 'א', amount: 1 }, { category: 'ב', amount: 2 }],
        errors: new Errors(),
      },
    })
    await nextTick()

    const addButton = wrapper.findAll('button[type="button"]').at(-1)
    expect(addButton?.attributes('disabled')).toBeDefined()
    expect(wrapper.text()).toContain('2')
    expect(formObject.allocations).toHaveLength(2)
  })

  /**
   * The cap is the platform ceiling as well as the owner's: a group with a
   * nonsensical `max_entries` must not be allowed to grow without bound.
   */
  it('clamps an out-of-range cap rather than trusting it', async () => {
    const { wrapper } = createWrapper({ field: budgetGroup({ max_entries: 100000 }) })
    await nextTick()

    const addButton = wrapper.findAll('button[type="button"]').at(-1)
    expect(addButton?.attributes('disabled')).toBeUndefined()
  })

  it('does not offer to remove the only entry a required group can have', () => {
    const { wrapper } = createWrapper()

    // Only the add button; nothing that would leave the group empty.
    expect(wrapper.findAll('button[type="button"]')).toHaveLength(1)
  })

  it('clears an optional final answer, including archived data, and can undo at the row limit', async () => {
    const original = { category: null, amount: null, retired_amount: 0, __formy_entry_index: 0 }
    const { wrapper, formObject } = createWrapper({
      required: false,
      field: budgetGroup({
        max_entries: 1,
        repeater: { ...budgetGroup().repeater, removed_fields: [{ id: 'retired_amount', type: 'number' }] },
      }),
      form: { allocations: [original], errors: new Errors() },
    })
    await wrapper.get('button[aria-label]').trigger('click')
    expect(formObject.allocations).toEqual([{ category: null, amount: null }])
    const undo = wrapper.findAll('button').find(button => button.text() === he.forms.repeaterInput.undo)
    expect(undo).toBeDefined()
    await undo!.trigger('click')
    expect(formObject.allocations).toEqual([original])
    expect(formObject.allocations).toHaveLength(1)
    wrapper.unmount()
  })

  it('does not clear a filled final answer from a required group', () => {
    const { wrapper } = createWrapper({
      required: true,
      field: budgetGroup({ max_entries: 1 }),
      form: { allocations: [{ category: 'A', amount: 100 }], errors: new Errors() },
    })
    expect(wrapper.find('button[aria-label]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('does not let undo overwrite a new answer typed after clearing the last item', async () => {
    const { wrapper, formObject } = createWrapper({
      field: budgetGroup({ max_entries: 1 }),
      form: { allocations: [{ category: 'A', amount: 100 }], errors: new Errors() },
    })
    await wrapper.get('button[aria-label]').trigger('click')
    await wrapper.get('[name="allocations.0.amount"]').setValue('250')
    expect(formObject.allocations[0].amount).toBe('250')
    expect(wrapper.findAll('button').some(button => button.text() === he.forms.repeaterInput.undo)).toBe(false)
    wrapper.unmount()
  })

  it('removes an entry and offers the typed data back', async () => {
    const { wrapper, formObject } = createWrapper({
      form: {
        allocations: [{ category: 'א', amount: 100 }, { category: 'ב', amount: 200 }],
        errors: new Errors(),
      },
    })
    await nextTick()

    const removeButtons = wrapper.findAll('button[type="button"]').slice(0, 2)
    await removeButtons[0].trigger('click')

    expect(formObject.allocations).toEqual([{ category: 'ב', amount: 200 }])

    const undo = wrapper.findAll('button[type="button"]').find(b => b.text().includes('ביטול'))
    expect(undo).toBeDefined()

    await undo.trigger('click')
    expect(formObject.allocations).toEqual([
      { category: 'א', amount: 100 },
      { category: 'ב', amount: 200 },
    ])
  })

  /**
   * Undoing the removal of a row the respondent never filled restores nothing
   * and leaves a button on screen that does nothing useful.
   */
  it('does not offer undo after removing an untouched entry', async () => {
    const { wrapper } = createWrapper({
      form: {
        allocations: [{ category: 'א', amount: 100 }, { category: null, amount: null }],
        errors: new Errors(),
      },
    })
    await nextTick()

    await wrapper.findAll('button[type="button"]')[1].trigger('click')

    expect(wrapper.findAll('button[type="button"]').some(b => b.text().includes('ביטול'))).toBe(false)
  })

  it('announces adds and removes to a screen reader', async () => {
    const { wrapper } = createWrapper()
    document.body.appendChild(wrapper.element)

    const live = wrapper.find('[aria-live="polite"]')
    expect(live.exists()).toBe(true)
    expect(live.classes()).toContain('sr-only')

    await wrapper.find('button[type="button"]').trigger('click')
    await nextTick()

    expect(wrapper.find('[aria-live="polite"]').text()).toContain('2')
  })

  it('labels the group and each entry for assistive technology', async () => {
    const { wrapper } = createWrapper({
      form: {
        allocations: [{ category: 'א', amount: 1 }, { category: 'ב', amount: 2 }],
        errors: new Errors(),
      },
      required: true,
    })
    await nextTick()

    const group = wrapper.find('#allocations')
    expect(group.attributes('role')).toBe('group')
    expect(group.attributes('aria-labelledby')).toBe('allocations-label')
    // `aria-required` is invalid on a `group`, so the state lives on the entry
    // that must be filled. The second entry is genuinely optional.
    expect(group.attributes('aria-required')).toBeUndefined()

    const labels = wrapper.findAll('[role="group"][aria-label]').map(el => el.attributes('aria-label'))
    expect(labels).toEqual(['פריט 1, שדה חובה', 'פריט 2'])
  })

  it('asks for nothing when the group is optional', async () => {
    const { wrapper } = createWrapper({ required: false })
    await nextTick()

    const labels = wrapper.findAll('[role="group"][aria-label]').map(el => el.attributes('aria-label'))
    expect(labels).toEqual(['פריט 1'])
  })

  it('uses the owner\'s own words for the button and the entries', async () => {
    const { wrapper } = createWrapper({
      field: budgetGroup({ add_label: 'הוספת סעיף תקציבי', entry_label: 'סעיף' }),
    })
    await nextTick()

    expect(wrapper.text()).toContain('הוספת סעיף תקציבי')
    expect(wrapper.find('[role="group"][aria-label]').attributes('aria-label')).toBe('סעיף 1')
  })

  it('counts what is left to allocate instead of naming a total', async () => {
    const { wrapper } = createWrapper({
      form: {
        allocations: [{ category: 'א', amount: 100 }, { category: 'ב', amount: 100 }],
        errors: new Errors(),
      },
      expectedTotal: 300,
    })
    await nextTick()

    expect(wrapper.text()).toContain('חולקו 200.00 מתוך 300.00.')
    expect(wrapper.text()).toContain('נשארו 100.00 לחלוקה.')
    // Partway through is not a mistake, so nothing is coloured yet.
    expect(wrapper.find('.text-amber-600').exists()).toBe(false)
  })

  it('shows a running total against the invoice it must match', async () => {
    const { wrapper } = createWrapper({
      form: {
        allocations: [{ category: 'א', amount: 100 }, { category: 'ב', amount: 200 }],
        errors: new Errors(),
      },
      expectedTotal: 300,
    })
    await nextTick()

    expect(wrapper.text()).toContain('חולקו 300.00 מתוך 300.00.')
    // Nothing left, so no nudge either way.
    expect(wrapper.text()).not.toContain('לחלוקה')
    expect(wrapper.find('.text-amber-600').exists()).toBe(false)
  })

  it('never renders a leftover of zero from floating point noise', async () => {
    const { wrapper } = createWrapper({
      form: {
        allocations: [
          { category: 'א', amount: 100.1 },
          { category: 'ב', amount: 100.1 },
          { category: 'ג', amount: 99.8 },
        ],
        errors: new Errors(),
      },
      expectedTotal: 300,
    })
    await nextTick()

    expect(wrapper.text()).not.toContain('0.00 לחלוקה')
    expect(wrapper.text()).not.toContain('חולק 0.00')
  })

  it('says how much was over-allocated without painting the group as failed', async () => {
    const { wrapper } = createWrapper({
      form: {
        allocations: [{ category: 'א', amount: 200 }, { category: 'ב', amount: 150 }],
        errors: new Errors(),
      },
      expectedTotal: 300,
    })
    await nextTick()

    expect(wrapper.text()).toContain('חולקו 350.00 מתוך 300.00.')
    expect(wrapper.text()).toContain('חולק 50.00 יותר מהסכום.')
    expect(wrapper.find('.text-amber-600').exists()).toBe(true)
    // Amber, not the red reserved for a refusal that already happened.
    expect(wrapper.find('.text-red-600').exists()).toBe(false)
  })

  it('points the group at its own progress line', async () => {
    const { wrapper } = createWrapper({
      form: { allocations: [{ category: 'א', amount: 100 }], errors: new Errors() },
      expectedTotal: 300,
    })
    await nextTick()

    const describedBy = wrapper.find('#allocations').attributes('aria-describedby') ?? ''
    expect(describedBy.split(/\s+/)).toContain('allocations-total')
    expect(wrapper.find('[id="allocations-total"]').exists()).toBe(true)
  })

  /**
   * Every amount here has passed through binary floating point, so 100.10 +
   * 100.10 + 99.80 sums to 300.00000000000006. A hint reading "300.00 should
   * be 300.00" is worse than no hint at all.
   */
  it('does not flag a total that only differs below the displayed precision', async () => {
    const { wrapper } = createWrapper({
      form: {
        allocations: [
          { category: 'א', amount: 100.1 },
          { category: 'ב', amount: 100.1 },
          { category: 'ג', amount: 99.8 },
        ],
        errors: new Errors(),
      },
      expectedTotal: 300,
    })
    await nextTick()

    expect(wrapper.text()).toContain('300.00')
    expect(wrapper.find('.text-red-600').exists()).toBe(false)
  })

  /**
   * The mirror of the case above, and the one that costs the respondent
   * something. Rounding the difference to the column's own precision hides a
   * real 0.002 shortfall behind "0.00", so the form says the invoice is fully
   * allocated and the server then refuses the submission over it. The server
   * compares exact decimals; so must this.
   */
  it('reports a shortfall too small to show at the column precision', async () => {
    const { wrapper } = createWrapper({
      form: {
        allocations: [
          { category: 'א', amount: '100.004' },
          { category: 'ב', amount: '100.004' },
          { category: 'ג', amount: '99.99' },
        ],
        errors: new Errors(),
      },
      expectedTotal: 300,
    })
    await nextTick()

    expect(wrapper.text()).toContain('0.002')
    expect(wrapper.text()).not.toContain('0.00 לחלוקה')
  })

  it('reports an excess too small to show at the column precision', async () => {
    const { wrapper } = createWrapper({
      form: {
        allocations: [
          { category: 'א', amount: '100.001' },
          { category: 'ב', amount: '100' },
          { category: 'ג', amount: '100' },
        ],
        errors: new Errors(),
      },
      expectedTotal: 300,
    })
    await nextTick()

    expect(wrapper.text()).toContain('0.001')
    expect(wrapper.find('.text-amber-600').exists()).toBe(true)
  })

  it('stays quiet about the total while the group is still untouched', async () => {
    const { wrapper } = createWrapper({ expectedTotal: 300 })
    await nextTick()

    expect(wrapper.find('.text-red-600').exists()).toBe(false)
  })

  it('shows no total when the owner did not ask for one', async () => {
    const { wrapper } = createWrapper({
      field: budgetGroup({ total_field: null, total_must_equal: null, total_label: null }),
    })
    await nextTick()

    expect(wrapper.text()).not.toContain('סך ההקצאות')
  })

  it('locks every control when the field is disabled', async () => {
    const { wrapper } = createWrapper({
      disabled: true,
      form: {
        allocations: [{ category: 'א', amount: 1 }, { category: 'ב', amount: 2 }],
        errors: new Errors(),
      },
    })
    await nextTick()

    const buttons = wrapper.findAll('button[type="button"]')
    expect(buttons.length).toBeGreaterThan(0)
    buttons.forEach(button => expect(button.attributes('disabled')).toBeDefined())
  })

  /**
   * Removing an entry from the middle must not leave the input the respondent
   * was typing in showing the next entry's value. Keys are positional-free,
   * so the surviving entries keep the DOM nodes they already had.
   */
  it('keeps entry identity stable when one is removed from the middle', async () => {
    const { wrapper } = createWrapper({
      form: {
        allocations: [
          { category: 'א', amount: 1 },
          { category: 'ב', amount: 2 },
          { category: 'ג', amount: 3 },
        ],
        errors: new Errors(),
      },
    })
    await nextTick()

    const before = wrapper.findAll('[data-repeater-cell="2-category"]')[0].element
    await wrapper.findAll('button[type="button"]')[1].trigger('click')
    await nextTick()

    const after = wrapper.findAll('[data-repeater-cell="1-category"]')[0].element
    expect(after).toBe(before)
  })

  /**
   * Two groups on one page carry the same `data-repeater-cell` values, so a
   * document-wide lookup after "add" would move focus into whichever one comes
   * first in the DOM -- from the respondent's side, a button that jumps them
   * to a different question.
   */
  it('keeps focus inside the group that was added to when a page has two', async () => {
    const first = createWrapper()
    const second = createWrapper({
      field: budgetGroup({ id: 'expenses' }),
      form: { allocations: null, errors: new Errors() },
    })
    document.body.appendChild(first.wrapper.element)
    document.body.appendChild(second.wrapper.element)

    await second.wrapper.find('button[type="button"]').trigger('click')
    await nextTick()

    expect(second.wrapper.element.contains(document.activeElement)).toBe(true)
    expect(first.formObject.allocations).toHaveLength(1)
  })

  /**
   * Used standalone -- `v-model` and no surrounding form -- the children have
   * no object to write into. Without a local shim the group would render
   * correctly while collecting nothing.
   */
  it('collects answers when used with v-model and no form object', async () => {
    const wrapper = mount(RepeaterInput, {
      props: {
        name: 'allocations',
        label: 'סעיפים תקציביים',
        field: budgetGroup(),
        modelValue: null,
      },
      global: {
        stubs: {
          InputWrapper: { template: '<div><slot name="label" /><slot /></div>' },
          UIcon: true,
          SelectInput: { props: ['name', 'form'], template: '<div class="stub-select" :data-name="name" />' },
          TextInput: { props: ['name', 'form'], template: '<div class="stub-text" :data-name="name" />' },
        },
      },
    })
    await nextTick()

    const child = wrapper.findComponent('.stub-text')
    expect(child.props('form')).not.toBeNull()

    // What a child input does when the respondent types into it.
    child.props('form').allocations[0].amount = 100
    await nextTick()

    const emitted = wrapper.emitted('update:modelValue')
    expect(emitted?.at(-1)?.[0]).toEqual([{ category: null, amount: 100 }])
  })

  it('renders each child with the component its type calls for', async () => {
    const { wrapper } = createWrapper()
    await nextTick()

    expect(wrapper.find('[data-repeater-cell="0-category"]').classes()).toContain('stub-select')
    expect(wrapper.find('[data-repeater-cell="0-amount"]').classes()).toContain('stub-text')
  })

  it('survives a group whose children were all removed by the owner', async () => {
    const warn = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { wrapper } = createWrapper({
      field: budgetGroup({ repeater: { fields: [] }, total_field: null }),
    })
    await nextTick()

    expect(wrapper.findAll('[data-repeater-cell]')).toHaveLength(0)
    expect(wrapper.find('[role="group"]').exists()).toBe(true)
    warn.mockRestore()
  })

  it('recomputes visible and hidden child values without submitting readouts', async () => {
    const field = budgetGroup({
      total_field: 'report',
      total_must_equal: null,
      repeater: { fields: [
        { id: 'amount', name: 'סכום', type: 'number', required: true },
        { id: 'report', name: 'סכום לדוח', type: 'computed', hidden: true, formula: '-{amount}' },
        { id: 'visible', name: 'סכום נוסף', type: 'computed', formula: '-{report} * {factor}' },
      ] },
    })
    const { wrapper, formObject } = createWrapper({
      field,
      form: { allocations: [{ amount: 100 }], errors: new Errors() },
      formProperties: [field, { id: 'factor', type: 'number' }],
      referenceValues: { factor: 2 },
    })
    expect(wrapper.findAll('output')).toHaveLength(1)
    expect(wrapper.find('output').text()).toBe('200')
    expect(wrapper.find('[data-repeater-computed="0-report"]').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('סכום לדוח')

    await wrapper.find('[data-repeater-cell="0-amount"] input').setValue('25')
    expect(wrapper.find('output').text()).toBe('50')
    expect(wrapper.find('[id="allocations-total"]').text()).toContain('25.00')
    expect(formObject.allocations[0]).toEqual({ amount: '25' })
  })

  it('does not require untouched optional entries and lets an optional required choice be cleared', async () => {
    const { wrapper } = createWrapper({ required: false })
    expect(wrapper.findAll('input[required]')).toHaveLength(0)
    expect(wrapper.findComponent('.stub-select').props('clearable')).toBe(true)
    await wrapper.find('[data-repeater-cell="0-amount"] input').setValue('10')
    expect(wrapper.findAll('input[required]')).toHaveLength(2)
  })

  it('lets a later answered row satisfy a required list without requiring a leading blank row', () => {
    const { wrapper } = createWrapper({
      required: true,
      form: {
        allocations: [{ category: null, amount: null }, { category: 'A', amount: 100 }],
        errors: new Errors(),
      },
    })
    expect(wrapper.find('[name="allocations.0.amount"]').attributes('required')).toBeUndefined()
    expect(wrapper.find('[name="allocations.1.amount"]').attributes('required')).toBeDefined()
    wrapper.unmount()
  })

  it('requires only the missing minimum rows once an optional list is started', async () => {
    const { wrapper, formObject } = createWrapper({
      required: false,
      field: budgetGroup({ min_entries: 3 }),
      form: {
        allocations: [{ category: null, amount: null }, { category: null, amount: null }, { category: null, amount: null }, { category: 'A', amount: 100 }],
        errors: new Errors(),
      },
    })
    const requiredAmounts = () => wrapper.findAll('input[required][name$=".amount"]').map(input => input.attributes('name'))
    expect(requiredAmounts()).toEqual(['allocations.0.amount', 'allocations.1.amount', 'allocations.3.amount'])
    formObject.allocations[0] = { category: 'B', amount: 10 }
    formObject.allocations[2] = { category: 'C', amount: 20 }
    await nextTick()
    expect(requiredAmounts()).toEqual(['allocations.0.amount', 'allocations.2.amount', 'allocations.3.amount'])
    wrapper.unmount()
  })

  it('does not present an incomplete computed total as a balanced allocation', async () => {
    const field = budgetGroup({
      total_field: 'computed',
      repeater: { fields: [
        { id: 'amount', type: 'number' },
        { id: 'computed', type: 'computed', hidden: true, formula: '{gone}' },
      ] },
    })
    const { wrapper } = createWrapper({
      field, expectedTotal: 0,
      form: { allocations: [{ amount: 10, computed: 0 }], errors: new Errors() },
    })
    expect(wrapper.find('[id="allocations-total"]').text()).toContain(translate('forms.repeaterInput.pending_calculation'))
    expect(wrapper.text()).not.toContain('חולקו 0.00')
  })

  it('makes overflow keyboard accessible without intercepting editing keys', async () => {
    const { wrapper } = createWrapper()
    const list = wrapper.find('[role="region"]')
    ;(list.element as HTMLElement).style.direction = 'rtl'
    const scrollBy = vi.fn()
    const scrollTo = vi.fn()
    Object.defineProperties(list.element, {
      scrollWidth: { configurable: true, value: 1200 },
      clientWidth: { configurable: true, value: 450 },
      scrollBy: { configurable: true, value: scrollBy },
      scrollTo: { configurable: true, value: scrollTo },
    })
    await wrapper.findAll('button').at(-1)!.trigger('click')
    await nextTick()
    expect(list.attributes('tabindex')).toBe('0')
    expect(list.attributes('aria-describedby')).toBeTruthy()
    await list.trigger('keydown', { key: 'ArrowRight' })
    expect(scrollBy).toHaveBeenCalledWith({ left: 360 })
    scrollBy.mockClear()
    await wrapper.find('input').trigger('keydown', { key: 'ArrowRight' })
    expect(scrollBy).not.toHaveBeenCalled()
    await list.trigger('keydown', { key: 'End' })
    expect(scrollTo).toHaveBeenCalledWith({ left: -1200 })
  })

  it('focuses a labeled entry after inactive-only add, remove and undo', async () => {
    const mode = { id: 'mode', type: 'select', select: { options: [{ name: 'כן' }, { name: 'לא' }] } }
    const field = budgetGroup({
      total_field: null,
      repeater: { fields: [{
        id: 'detail', name: 'פרטים', type: 'text',
        show_when: { version: 1, conditions: { operatorIdentifier: 'and', children: [{
          identifier: 'mode',
          value: { operator: 'equals', value: 'כן', property_meta: { id: 'mode', type: 'select', scope: 'form' } },
        }] } },
      }] },
    })
    const { wrapper, formObject } = createWrapper({
      field,
      form: { allocations: [{ detail: 'תשובה זמנית לשחזור' }], errors: new Errors() },
      formProperties: [mode, field],
      referenceValues: { mode: 'לא' },
    })
    document.body.appendChild(wrapper.element)
    const list = wrapper.get('[role="region"]')
    try {
      expect(wrapper.findAll('[data-repeater-cell]')).toHaveLength(0)
      await wrapper.findAll('button').find(button => button.text() === translate('forms.repeaterInput.add'))!.trigger('click')
      await nextTick()
      expect(list.element.children).toHaveLength(2)
      expect(document.activeElement).toBe(list.element.children[1])

      await wrapper.findAll('button').find(button => button.attributes('aria-label') === translate(
        'forms.repeaterInput.remove_aria', { entry: 'פריט 1' },
      ))!.trigger('click')
      await nextTick()
      expect(document.activeElement).toBe(list.element.children[0])
      await wrapper.findAll('button').find(button => button.text() === translate('forms.repeaterInput.undo'))!.trigger('click')
      await nextTick()
      expect(document.activeElement).toBe(list.element.children[0])
      expect(list.element.children[0].getAttribute('aria-label')).toBeTruthy()
      expect(list.element.children[0].getAttribute('tabindex')).toBe('-1')
      expect(formObject.allocations[0].detail).toBe('תשובה זמנית לשחזור')
    } finally {
      wrapper.unmount()
    }
  })

  it.each(['rtl', 'ltr'])('offers bounded item navigation without changing answers in %s', async (direction) => {
    const answers = [{ category: 'א', amount: 10 }, { category: 'ב', amount: 20 }, { category: 'ג', amount: 30 }]
    const originalAnswers = structuredClone(answers)
    const { wrapper, formObject } = createWrapper({
      form: { allocations: answers, errors: new Errors() },
    })
    const list = wrapper.find('[role="region"]')
    const element = list.element as HTMLElement
    element.style.direction = direction
    element.style.padding = '0'
    let offset = 0
    const scrollBy = vi.fn(({ left }) => {
      offset = direction === 'rtl' ? Math.max(-320, Math.min(0, offset + left)) : Math.min(320, Math.max(0, offset + left))
    })
    Object.defineProperties(element, {
      scrollWidth: { configurable: true, value: 620 },
      clientWidth: { configurable: true, value: 300 },
      scrollBy: { configurable: true, value: scrollBy },
    })
    vi.spyOn(element, 'getBoundingClientRect').mockImplementation(() => new DOMRect(0, 100, 300, 250))
    Array.from(element.children).forEach((entry, index) => {
      vi.spyOn(entry, 'getBoundingClientRect').mockImplementation(() => new DOMRect(
        (direction === 'rtl' ? 100 - index * 210 : index * 210) - offset, 100, 200, 250,
      ))
    })
    await list.trigger('scroll')

    const previous = wrapper.findAll('button').find(button => button.text() === translate('forms.repeaterInput.previous_item'))!
    const next = wrapper.findAll('button').find(button => button.text() === translate('forms.repeaterInput.next_item'))!
    expect(previous.attributes('aria-disabled')).toBe('true')
    expect(next.attributes('aria-controls')).toBe(list.attributes('id'))
    expect(next.attributes('aria-disabled')).toBe('false')
    await next.trigger('click')
    expect(scrollBy).toHaveBeenLastCalledWith({ left: direction === 'rtl' ? -210 : 210, behavior: 'auto' })
    expect(previous.attributes('aria-disabled')).toBe('false')
    await next.trigger('click')
    expect(next.attributes('aria-disabled')).toBe('true')
    scrollBy.mockClear()
    await next.trigger('click')
    expect(scrollBy).not.toHaveBeenCalled()
    await previous.trigger('click')
    expect(scrollBy).toHaveBeenLastCalledWith({ left: direction === 'rtl' ? 110 : -110, behavior: 'auto' })
    expect(next.attributes('aria-disabled')).toBe('false')
    expect(formObject.allocations).toEqual(originalAnswers)
    wrapper.unmount()
  })

  it('clears shifted nested errors after removal but leaves other questions alone', async () => {
    const errors = new Errors()
    errors.set({ 'allocations.1.amount': ['שגיאה'], elsewhere: ['נדרש'] })
    const { wrapper, formObject } = createWrapper({
      form: { allocations: [{ amount: 10 }, { amount: 20 }], errors },
    })
    await wrapper.findAll('button')[0].trigger('click')
    expect(formObject.errors.has('allocations.1.amount')).toBe(false)
    expect(formObject.errors.has('elsewhere')).toBe(true)
  })

  it('shows stored hidden and archived calculations to owners without recomputing historical answers', () => {
    const field = budgetGroup({
      total_field: null,
      repeater: {
        fields: [
          { id: 'amount', name: 'סכום', type: 'number' },
          { id: 'report', name: 'סכום לדוח', type: 'computed', formula: '-{amount} * 2', hidden: true },
        ],
        removed_fields: [{ id: 'old_report', name: 'סכום קודם', type: 'computed', hidden: true }],
      },
    })
    const { wrapper, formObject } = createWrapper({
      field, readOnly: true, showHiddenFields: true,
      form: { allocations: [{ amount: 100, report: -100, old_report: -75 }], errors: new Errors() },
    })
    expect(wrapper.findAll('output').map(output => output.text())).toEqual(['-100', '-75'])
    expect(wrapper.findAll('button').every(button => button.attributes('disabled') !== undefined)).toBe(true)
    expect(formObject.allocations).toEqual([{ amount: 100, report: -100, old_report: -75 }])
  })
})
