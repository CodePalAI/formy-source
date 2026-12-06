import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import { defineComponent } from 'vue'
import FormBlockLogicEditor from '../../components/open/forms/components/form-logic-components/FormBlockLogicEditor.vue'

/**
 * "Appears only when X, and is required once it does" is the most common thing
 * anyone wants from form logic, and the editor read as refusing it.
 *
 * The actions offered depend on the field's own state: while a field is visible
 * the pair is hide/require, and those two contradict — so picking the second
 * silently replaced the first, with no explanation. Set the field hidden and
 * the pair becomes show/require, which combine happily. Nothing said so.
 */
const FlatSelectInput = defineComponent({
  props: ['modelValue', 'options', 'multiple'],
  emits: ['update:modelValue'],
  template: '<div />',
})

const stubs = {
  FlatSelectInput,
  'flat-select-input': FlatSelectInput,
  UIcon: { template: '<i />' },
  UButton: { template: '<button><slot /></button>' },
  UTooltip: { template: '<div><slot /></div>' },
  UModal: { template: '<div />' },
  USelectMenu: { template: '<div />' },
  UPopover: { template: '<div><slot /></div>' },
  VTransition: { template: '<div><slot /></div>' },
  ProTag: { template: '<span />' },
}

function mountEditor(field: Record<string, unknown>) {
  return mount(FormBlockLogicEditor, {
    props: {
      field: { id: 'a', name: 'שדה', type: 'text', ...field },
      form: { properties: [{ id: 'a', name: 'שדה', type: 'text' }] },
    },
    global: {
      stubs,
      mocks: { $t: (key: string) => key },
    },
  })
}

const hintText = (wrapper: ReturnType<typeof mountEditor>) => wrapper.text()

describe('logic actions for a visible field', () => {
  it('offers hide and require, which cannot both apply', () => {
    const wrapper = mountEditor({})
    const values = (wrapper.vm as any).actionOptions.map((o: any) => o.value)

    expect(values).toContain('hide-block')
    expect(values).toContain('require-answer')
  })

  it('says why it replaced the action rather than swapping in silence', async () => {
    const wrapper = mountEditor({})
    const vm = wrapper.vm as any

    expect(hintText(wrapper)).not.toContain('editor.logic.actions_conflict')

    vm.logic.actions = ['hide-block', 'require-answer']
    vm.onActionInput()
    await wrapper.vm.$nextTick()

    // The swap itself is correct; doing it without a word is what read as the
    // editor refusing what the author asked for.
    expect(vm.logic.actions).toEqual(['require-answer'])
    expect(hintText(wrapper)).toContain('editor.logic.actions_conflict')
  })

  it('stops explaining once the author has moved on', async () => {
    const wrapper = mountEditor({})
    const vm = wrapper.vm as any

    vm.logic.actions = ['require-answer', 'hide-block']
    vm.onActionInput()
    await wrapper.vm.$nextTick()
    expect(hintText(wrapper)).toContain('editor.logic.actions_conflict')

    vm.logic.actions = ['hide-block']
    vm.onActionInput()
    await wrapper.vm.$nextTick()

    expect(hintText(wrapper)).not.toContain('editor.logic.actions_conflict')
  })
})

describe('logic actions for a hidden field', () => {
  /**
   * The way through, and the reason the hint points at the field state rather
   * than at the actions: these two do combine.
   *
   * `set-value` sits alongside them in every field state. It changes what is
   * *in* the field rather than whether the field is seen, which is exactly why
   * a hidden field keeps it — tagging a submission without asking the
   * respondent anything is the common reason to hide one.
   */
  it('offers show and require, which do combine, alongside setting a value', () => {
    const wrapper = mountEditor({ hidden: true })
    const values = (wrapper.vm as any).actionOptions.map((o: any) => o.value)

    expect(values).toEqual(['show-block', 'require-answer', 'set-value'])
  })

  it('keeps both when they are chosen together', async () => {
    const wrapper = mountEditor({ hidden: true })
    const vm = wrapper.vm as any

    vm.logic.actions = ['show-block', 'require-answer']
    vm.onActionInput()
    await wrapper.vm.$nextTick()

    expect(vm.logic.actions).toEqual(['show-block', 'require-answer'])
    expect(hintText(wrapper)).not.toContain('editor.logic.actions_conflict')
  })

  it('does not carry the explanation to the next field', async () => {
    const wrapper = mountEditor({})
    const vm = wrapper.vm as any

    vm.logic.actions = ['hide-block', 'require-answer']
    vm.onActionInput()
    await wrapper.vm.$nextTick()
    expect(hintText(wrapper)).toContain('editor.logic.actions_conflict')

    // The collision belonged to the field that caused it.
    await wrapper.setProps({ field: { id: 'b', name: 'שדה אחר', type: 'text' } })

    expect(hintText(wrapper)).not.toContain('editor.logic.actions_conflict')
  })

  /**
   * The path the hint itself describes, walked end to end. It used to survive
   * all of it and end up explaining a swap on the finished, correct rule.
   */
  it('stops explaining once the author has done what it asked', async () => {
    const wrapper = mountEditor({})
    const vm = wrapper.vm as any

    vm.logic.actions = ['hide-block', 'require-answer']
    vm.onActionInput()
    await wrapper.vm.$nextTick()
    expect(hintText(wrapper)).toContain('editor.logic.actions_conflict')

    // "Set the field state to hidden" — which is what `cleanConditions` runs for.
    await wrapper.setProps({ field: { ...wrapper.props().field, hidden: true } })
    vm.cleanConditions()
    await wrapper.vm.$nextTick()

    expect(hintText(wrapper)).not.toContain('editor.logic.actions_conflict')

    // And now the pairing the hint was pointing at, which must stay quiet.
    vm.logic.actions = ['require-answer', 'show-block']
    vm.onActionInput()
    await wrapper.vm.$nextTick()

    expect(vm.logic.actions).toEqual(['require-answer', 'show-block'])
    expect(hintText(wrapper)).not.toContain('editor.logic.actions_conflict')
  })

  it('does not explain a swap that never happened', async () => {
    const wrapper = mountEditor({})
    const vm = wrapper.vm as any

    vm.logic.actions = ['hide-block', 'require-answer']
    vm.onActionInput()
    await wrapper.vm.$nextTick()

    // A second action that collides with nothing.
    vm.logic.actions = ['require-answer', 'disable-block']
    vm.onActionInput()
    await wrapper.vm.$nextTick()

    expect(hintText(wrapper)).not.toContain('editor.logic.actions_conflict')
  })

  /**
   * Reported by a customer who set it up correctly and then noticed the hole:
   * "make required" can be chosen on its own. `shouldBeHidden()` only reveals a
   * hidden field for `show-block`, and the validator drops the requirement for
   * anything hidden — so on its own it is a switch that reads as set and
   * affects nothing anywhere.
   */
  it('will not let require be chosen without show', () => {
    const wrapper = mountEditor({ hidden: true })

    expect((wrapper.vm as any).unavailableActions).toEqual(['require-answer'])
  })

  it('opens it up as soon as show is chosen', async () => {
    const wrapper = mountEditor({ hidden: true })

    // Driven the way the editor drives it — the select emits and the template's
    // `v-model` assigns. Writing `vm.logic.actions` directly does not go through
    // that setter, so the computed would not see it and the test would be
    // measuring the harness rather than the component.
    wrapper.findComponent(FlatSelectInput).vm.$emit('update:modelValue', ['show-block'])
    await wrapper.vm.$nextTick()

    expect((wrapper.vm as any).unavailableActions).toEqual([])
  })

  it('leaves a rule saved that way selectable, so it can be undone', async () => {
    const wrapper = mountEditor({ hidden: true, logic: { conditions: null, actions: ['require-answer'] } })
    const vm = wrapper.vm as any
    await wrapper.vm.$nextTick()

    // Disabling an option disables unchoosing it too, which would strand a
    // form saved before the rule existed.
    expect(vm.unavailableActions).toEqual([])
    expect(vm.requireWithoutShow).toBe(true)
    expect(hintText(wrapper)).toContain('editor.logic.require_without_show')
  })

  it('says nothing once the pair is complete', async () => {
    const wrapper = mountEditor({
      hidden: true,
      logic: { conditions: null, actions: ['show-block', 'require-answer'] },
    })
    await wrapper.vm.$nextTick()

    expect((wrapper.vm as any).requireWithoutShow).toBe(false)
    expect(hintText(wrapper)).not.toContain('editor.logic.require_without_show')
  })

  it('has no opinion about a visible field', () => {
    const wrapper = mountEditor({})

    expect((wrapper.vm as any).unavailableActions).toEqual([])
    expect((wrapper.vm as any).requireWithoutShow).toBe(false)
  })

  /**
   * The same shape one field-state along, and worse than the reported one: a
   * locked field *is* shown, so the validator applies the requirement — and the
   * respondent cannot type into it. Prefilled through the link it is fine,
   * which is what a locked field is for, so this warns rather than forbids.
   */
  it('warns when a locked field is required with no way to fill it', async () => {
    const wrapper = mountEditor({
      disabled: true,
      logic: { conditions: null, actions: ['require-answer'] },
    })
    await wrapper.vm.$nextTick()

    expect((wrapper.vm as any).requireOnLockedField).toBe(true)
    expect(hintText(wrapper)).toContain('editor.logic.require_on_locked')
  })

  it('says nothing once the field is unlocked alongside it', async () => {
    const wrapper = mountEditor({
      disabled: true,
      logic: { conditions: null, actions: ['enable-block', 'require-answer'] },
    })
    await wrapper.vm.$nextTick()

    expect((wrapper.vm as any).requireOnLockedField).toBe(false)
    expect(hintText(wrapper)).not.toContain('editor.logic.require_on_locked')
  })

  it('has no opinion about requiring an ordinary field', async () => {
    const wrapper = mountEditor({ logic: { conditions: null, actions: ['require-answer'] } })
    await wrapper.vm.$nextTick()

    expect((wrapper.vm as any).requireOnLockedField).toBe(false)
    expect((wrapper.vm as any).requireWithoutShow).toBe(false)
  })
})
