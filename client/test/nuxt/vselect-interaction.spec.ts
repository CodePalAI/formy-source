// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { h, ref } from 'vue'
import { mount } from '@vue/test-utils'
import VSelect from '~/components/forms/core/components/VSelect.vue'

vi.mock('~/composables/useAppDirection', () => ({
  useAppDirection: () => ({ direction: ref('ltr') }),
}))

const OPTIONS = [
  { name: 'Alpha', value: 'alpha' },
  { name: 'Beta', value: 'beta' },
  { name: 'Gamma', value: 'gamma' },
]
const mounted: (() => void)[] = []

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(500)
})

afterEach(() => {
  mounted.splice(0).forEach(dispose => dispose())
  vi.restoreAllMocks()
})

function mountSelect(props: Record<string, unknown> = {}) {
  const host = document.createElement('div')
  document.body.append(host)
  const wrapper = mount(VSelect, {
    attachTo: host,
    props: {
      data: OPTIONS, optionKey: 'value', emitKey: 'value',
      placeholder: 'Choose', clearable: true, searchDebounceMs: 0, ...props,
    },
    slots: {
      selected: ({ option }: { option: unknown }) => h('span', String(option ?? '')),
      option: ({ option }: { option: { name: string } }) => h('span', option.name),
    },
    global: {
      mocks: { $t: (key: string) => key },
      stubs: {
        UPopover: {
          props: ['open'],
          template: '<div><slot name="anchor" /><slot v-if="open" name="content" /></div>',
        },
        Icon: { template: '<span aria-hidden="true" />' },
      },
    },
  })
  mounted.push(() => {
    wrapper.unmount()
    host.remove()
  })
  return wrapper
}

describe('VSelect disabled state and selection', () => {
  it('still selects and clears an enabled single choice', async () => {
    const wrapper = mountSelect()
    await wrapper.get('button[aria-haspopup]').trigger('click')
    await wrapper.get('[role="option"]').trigger('click')
    expect(wrapper.emitted('update:modelValue')).toEqual([['alpha']])
    await wrapper.setProps({ modelValue: 'alpha' })
    await wrapper.get('button:not([aria-haspopup])').trigger('click')
    expect(wrapper.emitted('update:modelValue')).toEqual([['alpha'], [null]])
  })

  it('exposes the disabled trigger as a native disabled control', () => {
    const wrapper = mountSelect({ disabled: true })
    expect(wrapper.get('button[aria-haspopup]').element).toHaveProperty('disabled', true)
  })

  it('resumes normal selection after being enabled again', async () => {
    const wrapper = mountSelect({ disabled: true })
    await wrapper.setProps({ disabled: false })
    await wrapper.get('button[aria-haspopup]').trigger('click')
    await wrapper.get('[role="option"]').trigger('click')
    expect(wrapper.emitted('update:modelValue')).toEqual([['alpha']])
  })

  it.each([false, true])('closes an open dropdown and refuses late selection when disabled (multiple=%s)', async multiple => {
    const wrapper = mountSelect({ multiple, modelValue: multiple ? [] : null })
    await wrapper.get('button[aria-haspopup]').trigger('click')
    expect(wrapper.find('[role="listbox"]').exists()).toBe(true)
    const choose = wrapper.vm.select
    await wrapper.setProps({ disabled: true })
    choose(OPTIONS[1])
    expect.soft(wrapper.emitted('update:modelValue')).toBeUndefined()
    expect.soft(wrapper.find('[role="listbox"]').exists()).toBe(false)
    expect(wrapper.get('button[aria-haspopup]').element).toHaveProperty('disabled', true)
  })

  it('refuses late option creation after becoming disabled', async () => {
    const wrapper = mountSelect({ allowCreation: true })
    await wrapper.get('button[aria-haspopup]').trigger('click')
    const create = wrapper.vm.createOption
    await wrapper.setProps({ disabled: true })
    create('Delta')
    expect.soft(wrapper.emitted('update-options')).toBeUndefined()
    expect(wrapper.emitted('update:modelValue')).toBeUndefined()
  })

  it('refuses a stale clear callback after becoming disabled', async () => {
    const wrapper = mountSelect({ modelValue: 'alpha' })
    const clear = wrapper.vm.clear
    await wrapper.setProps({ disabled: true })
    clear()
    expect(wrapper.emitted('update:modelValue')).toBeUndefined()
  })

  it('announces capped choices as disabled without disabling the selected choice', async () => {
    const wrapper = mountSelect({ multiple: true, modelValue: ['alpha'], maxSelection: 1 })
    await wrapper.get('button[aria-haspopup]').trigger('click')
    const options = wrapper.findAll('[role="option"]')
    expect.soft(options[1].attributes('aria-disabled')).toBe('true')
    expect(options[0].attributes('aria-disabled')).not.toBe('true')
    await options[1].trigger('click')
    expect(wrapper.emitted('update:modelValue')).toBeUndefined()
    await options[0].trigger('click')
    expect(wrapper.emitted('update:modelValue')).toEqual([[[]]])
  })

  it('refuses to add a custom option past the multiple-choice limit', async () => {
    const wrapper = mountSelect({ multiple: true, modelValue: ['alpha'], maxSelection: 1, allowCreation: true })
    await wrapper.get('button[aria-haspopup]').trigger('click')
    await wrapper.get('input').setValue('Delta')
    await wrapper.get('[id$="-create-option"]').trigger('click')
    expect.soft(wrapper.emitted('update-options')).toBeUndefined()
    expect(wrapper.emitted('update:modelValue')).toBeUndefined()
  })

  it('still creates a custom option when the selection has room', async () => {
    const wrapper = mountSelect({ multiple: true, modelValue: [], maxSelection: 1, allowCreation: true })
    await wrapper.get('button[aria-haspopup]').trigger('click')
    await wrapper.get('input').setValue('Delta')
    await wrapper.get('[id$="-create-option"]').trigger('click')
    expect(wrapper.emitted('update-options')).toEqual([[{ id: 'Delta', name: 'Delta', value: 'Delta' }]])
    expect(wrapper.emitted('update:modelValue')).toEqual([[['Delta']]])
  })

  it.each(['constructor', 'toString', '__proto__'])('allows the ordinary option value %s', async value => {
    const wrapper = mountSelect({ data: [{ name: value, value }] })
    await wrapper.get('button[aria-haspopup]').trigger('click')
    await wrapper.get('[role="option"]').trigger('click')
    expect(wrapper.emitted('update:modelValue')).toEqual([[value]])
  })

  it.each([0, false])('recognizes %s as a selected, clearable value', async value => {
    const wrapper = mountSelect({ data: [{ name: String(value), value }], modelValue: value })
    expect.soft(wrapper.find('button:not([aria-haspopup])').exists()).toBe(true)
    await wrapper.get('button[aria-haspopup]').trigger('click')
    expect(wrapper.get('[role="option"]').attributes('aria-selected')).toBe('true')
  })
})

describe('VSelect clear actions and keyboard search', () => {
  it('gives the selected-value clear button an action name and a non-submit type', () => {
    const wrapper = mountSelect({ modelValue: 'alpha' })
    const clear = wrapper.get('button:not([aria-haspopup])')
    expect.soft(clear.attributes('aria-label')).toBe('forms.select.clear_selection')
    expect(clear.attributes('type')).toBe('button')
  })

  it('returns focus to the trigger after clearing a choice', async () => {
    const wrapper = mountSelect({ modelValue: 'alpha' })
    const clear = wrapper.get('button:not([aria-haspopup])')
    clear.element.focus()
    await clear.trigger('click')
    expect(document.activeElement).toBe(wrapper.get('button[aria-haspopup]').element)
  })

  it('returns focus to the trigger after a keyboard choice', async () => {
    const wrapper = mountSelect({ searchable: true })
    await wrapper.get('button[aria-haspopup]').trigger('click')
    const input = wrapper.get('input')
    await input.trigger('keydown', { key: 'ArrowDown' })
    await input.trigger('keydown', { key: 'Enter' })
    expect(wrapper.emitted('update:modelValue')).toEqual([['alpha']])
    expect(document.activeElement).toBe(wrapper.get('button[aria-haspopup]').element)
  })

  it.each(['pointer', 'keyboard'])('reopens all choices after a searched single selection by %s', async (interaction) => {
    const wrapper = mountSelect({ searchable: true })
    const trigger = wrapper.get('button[aria-haspopup]')
    await trigger.trigger('click')
    const input = wrapper.get('input[type="text"]')
    await input.setValue('Al')
    await vi.waitFor(() => expect(wrapper.findAll('[role="option"]').map(option => option.text())).toEqual(['Alpha']))

    if (interaction === 'keyboard') {
      await input.trigger('keydown', { key: 'ArrowDown' })
      await input.trigger('keydown', { key: 'Enter' })
    } else {
      await wrapper.get('[role="option"]').trigger('click')
    }
    expect(wrapper.emitted('update:modelValue')).toEqual([['alpha']])
    expect(document.activeElement).toBe(trigger.element)
    await wrapper.setProps({ modelValue: 'alpha' })
    await trigger.trigger('click')

    expect(wrapper.get<HTMLInputElement>('input[type="text"]').element.value).toBe('')
    await vi.waitFor(() => expect(wrapper.findAll('[role="option"]').map(option => option.text())).toEqual(['Alpha', 'Beta', 'Gamma']))
  })

  it('clears a search with the first Escape and closes only on the second', async () => {
    const wrapper = mountSelect({ searchable: true })
    await wrapper.get('button[aria-haspopup]').trigger('click')
    const input = wrapper.get('input[type="text"]')
    expect(document.activeElement).toBe(input.element)
    await input.setValue('Al')
    await input.trigger('keydown', { key: 'Escape' })
    expect.soft(wrapper.vm.searchTerm).toBe('')
    expect(wrapper.find('[role="listbox"]').exists()).toBe(true)
    await input.trigger('keydown', { key: 'Escape' })
    expect(wrapper.find('[role="listbox"]').exists()).toBe(false)
  })

  it('handles multi-select search Enter exactly once', async () => {
    const wrapper = mountSelect({ searchable: true, multiple: true, modelValue: [] })
    await wrapper.get('button[aria-haspopup]').trigger('click')
    const input = wrapper.get('input[type="text"]')
    expect(document.activeElement).toBe(input.element)
    await input.trigger('keydown', { key: 'ArrowDown' })
    await input.trigger('keydown', { key: 'Enter' })
    expect(wrapper.emitted('update:modelValue')).toEqual([[['alpha']]])
  })

  it('does not reuse a prior highlight while a new query is debouncing', async () => {
    const wrapper = mountSelect({
      searchable: true, multiple: true, modelValue: ['alpha'],
      allowCreation: true, maxSelection: 1, searchDebounceMs: 60_000,
    })
    await wrapper.get('button[aria-haspopup]').trigger('click')
    await wrapper.get('[role="option"]').trigger('mouseenter')
    const input = wrapper.get('input')
    await input.setValue('Brand new choice')
    expect(wrapper.vm.debouncedTerm).toBe('')
    await input.trigger('keydown', { key: 'Enter' })
    expect.soft(wrapper.emitted('update-options')).toBeUndefined()
    expect(wrapper.emitted('update:modelValue')).toBeUndefined()
  })

  it('closes an empty dropdown with Escape and restores trigger focus', async () => {
    const wrapper = mountSelect({ data: [] })
    await wrapper.get('button[aria-haspopup]').trigger('click')
    await wrapper.get('[role="listbox"]').trigger('keydown', { key: 'Escape' })
    expect(wrapper.find('[role="listbox"]').exists()).toBe(false)
    expect(document.activeElement).toBe(wrapper.get('button[aria-haspopup]').element)
  })

  it('handles Escape from search-clear even when no options match', async () => {
    const wrapper = mountSelect({ searchable: true })
    await wrapper.get('button[aria-haspopup]').trigger('click')
    await wrapper.get('input').setValue('zzzzzzzz')
    await vi.waitFor(() => expect(wrapper.findAll('[role="option"]')).toHaveLength(0))
    const clear = wrapper.get('[role="listbox"] button')
    clear.element.focus()
    await clear.trigger('keydown', { key: 'Escape' })
    expect(wrapper.find('[role="listbox"]').exists()).toBe(false)
    expect(document.activeElement).toBe(wrapper.get('button[aria-haspopup]').element)
  })

  it('provides a named native search-clear button that keeps search focus', async () => {
    const wrapper = mountSelect({ searchable: true })
    await wrapper.get('button[aria-haspopup]').trigger('click')
    const input = wrapper.get('input[type="text"]')
    await input.setValue('Al')
    const clear = wrapper.get('[role="listbox"]').find('button, [role="button"]')
    expect.soft(clear.element.tagName).toBe('BUTTON')
    expect.soft(clear.attributes('aria-label')).toBe('forms.select.clear_search')
    await clear.trigger('click')
    expect.soft(wrapper.vm.searchTerm).toBe('')
    expect.soft(wrapper.find('[role="listbox"]').exists()).toBe(true)
    expect(document.activeElement).toBe(input.element)
  })
})

const optionNames = (wrapper: ReturnType<typeof mountSelect>) =>
  wrapper.findAll('[role="option"]:not([id$="-create-option"])').map(option => option.text())

// What the search box points at, read the way assistive technology reads it.
function activeText(wrapper: ReturnType<typeof mountSelect>) {
  const id = wrapper.get('input').attributes('aria-activedescendant')
  return id ? document.getElementById(id)?.textContent?.trim() ?? null : null
}

async function openAndType(wrapper: ReturnType<typeof mountSelect>, text: string) {
  await wrapper.get('button[aria-haspopup]').trigger('click')
  const input = wrapper.get('input')
  await input.setValue(text)
  return input
}

describe('VSelect Enter after typing', () => {
  it('selects the visible match without arrow keys, closes and returns focus', async () => {
    const wrapper = mountSelect({ searchable: true })
    const input = await openAndType(wrapper, 'Al')
    await vi.waitFor(() => expect(activeText(wrapper)).toBe('Alpha'))
    await input.trigger('keydown', { key: 'Enter' })
    expect(wrapper.emitted('update:modelValue')).toEqual([['alpha']])
    expect(wrapper.find('[role="listbox"]').exists()).toBe(false)
    expect(document.activeElement).toBe(wrapper.get('button[aria-haspopup]').element)
  })

  it('does nothing when nothing matches, and keeps the list open', async () => {
    const wrapper = mountSelect({ searchable: true })
    const input = await openAndType(wrapper, 'zzzzzzzz')
    await vi.waitFor(() => expect(optionNames(wrapper)).toEqual([]))
    await input.trigger('keydown', { key: 'Enter' })
    expect(wrapper.emitted('update:modelValue')).toBeUndefined()
    expect(wrapper.find('[role="listbox"]').exists()).toBe(true)
  })

  it('preselects nothing when the dropdown opens with an empty search', async () => {
    const wrapper = mountSelect({ searchable: true })
    await wrapper.get('button[aria-haspopup]').trigger('click')
    expect(wrapper.get('input').attributes('aria-activedescendant')).toBeUndefined()
    expect(wrapper.get('[role="listbox"]').attributes('aria-activedescendant')).toBeUndefined()
    await wrapper.get('input').trigger('keydown', { key: 'Enter' })
    expect(wrapper.emitted('update:modelValue')).toBeUndefined()
    expect(wrapper.find('[role="listbox"]').exists()).toBe(true)
  })

  it('highlights the best typo-tolerant match where new answers are not allowed', async () => {
    const wrapper = mountSelect({ searchable: true })
    const input = await openAndType(wrapper, 'Alpga')
    await vi.waitFor(() => expect(activeText(wrapper)).toBe('Alpha'))
    await input.trigger('keydown', { key: 'Enter' })
    expect(wrapper.emitted('update:modelValue')).toEqual([['alpha']])
  })

  it('ranks an option starting with the search above one containing it', async () => {
    const wrapper = mountSelect({
      searchable: true,
      data: [{ name: 'Omega', value: 'omega' }, { name: 'Gamma', value: 'gamma' }],
    })
    await openAndType(wrapper, 'ga')
    await vi.waitFor(() => expect(optionNames(wrapper)).toEqual(['Gamma', 'Omega']))
    expect(activeText(wrapper)).toBe('Gamma')
  })

  it('selects the match for everything typed even while the search is still debouncing', async () => {
    const wrapper = mountSelect({ searchable: true, searchDebounceMs: 60_000 })
    const input = await openAndType(wrapper, 'Al')
    expect(wrapper.vm.debouncedTerm).toBe('')
    await input.trigger('keydown', { key: 'Enter' })
    expect(wrapper.emitted('update:modelValue')).toEqual([['alpha']])
  })

  it('keeps the current answer when Enter lands on it', async () => {
    const wrapper = mountSelect({ searchable: true, modelValue: 'alpha' })
    const input = await openAndType(wrapper, 'Al')
    await input.trigger('keydown', { key: 'Enter' })
    expect(wrapper.emitted('update:modelValue')).toBeUndefined()
    expect(wrapper.find('[role="listbox"]').exists()).toBe(false)
    expect(document.activeElement).toBe(wrapper.get('button[aria-haspopup]').element)
  })

  it('keeps the current answer on Enter in a list without a search box', async () => {
    const wrapper = mountSelect({ modelValue: 'alpha' })
    await wrapper.get('button[aria-haspopup]').trigger('click')
    const listbox = wrapper.get('[role="listbox"]')
    await listbox.trigger('keydown', { key: 'ArrowDown' })
    await listbox.trigger('keydown', { key: 'Enter' })
    expect(wrapper.emitted('update:modelValue')).toBeUndefined()
    expect(wrapper.find('[role="listbox"]').exists()).toBe(false)
  })

  it('adds the match once in a multiple choice and stays open', async () => {
    const wrapper = mountSelect({ searchable: true, multiple: true, modelValue: [] })
    const input = await openAndType(wrapper, 'Al')
    await input.trigger('keydown', { key: 'Enter' })
    expect(wrapper.emitted('update:modelValue')).toEqual([[['alpha']]])
    expect(wrapper.find('[role="listbox"]').exists()).toBe(true)
  })

  it('skips options the selection limit has disabled', async () => {
    const wrapper = mountSelect({ searchable: true, multiple: true, modelValue: ['beta'], maxSelection: 1 })
    await openAndType(wrapper, 'a')
    await vi.waitFor(() => expect(activeText(wrapper)).toBe('Beta'))
    expect(optionNames(wrapper)[0]).toBe('Alpha')
    expect(wrapper.get('[role="option"]').attributes('aria-disabled')).toBe('true')
  })

  it('leaves Enter to an input method that is composing', async () => {
    const wrapper = mountSelect({ searchable: true })
    const input = await openAndType(wrapper, 'Al')
    await input.trigger('keydown', { key: 'Enter', isComposing: true })
    expect(wrapper.emitted('update:modelValue')).toBeUndefined()
    expect(wrapper.find('[role="listbox"]').exists()).toBe(true)
  })

  it('finds Hebrew options whatever the quote marks', async () => {
    const years = ['תשפ"ו', 'תשפ"ה', 'תשפ"ז'].map(name => ({ name, value: name }))
    const wrapper = mountSelect({ searchable: true, data: [...years, { name: 'ע"י', value: 'by' }] })
    const input = await openAndType(wrapper, 'עי')
    await vi.waitFor(() => expect(optionNames(wrapper)).toContain('ע"י'))
    await input.setValue('תשפז')
    await input.trigger('keydown', { key: 'Enter' })
    expect(wrapper.emitted('update:modelValue')).toEqual([['תשפ"ז']])
  })

  it('points the search box and the list at the highlighted row', async () => {
    const wrapper = mountSelect({ allowCreation: true })
    const input = await openAndType(wrapper, 'Al')
    const listbox = wrapper.get('[role="listbox"]')
    expect(input.attributes('aria-controls')).toBe(listbox.attributes('id'))
    expect(input.attributes('aria-autocomplete')).toBe('list')
    await vi.waitFor(() => expect(activeText(wrapper)).toBe('Alpha'))
    expect(input.attributes('aria-activedescendant')).toBe(wrapper.vm.optionId(0))
    expect(listbox.attributes('aria-activedescendant')).toBe(wrapper.vm.optionId(0))
    await input.trigger('keydown', { key: 'ArrowDown' })
    await input.trigger('keydown', { key: 'ArrowDown' })
    const create = wrapper.get('[id$="-create-option"]')
    expect(input.attributes('aria-activedescendant')).toBe(create.attributes('id'))
    expect(listbox.attributes('aria-activedescendant')).toBe(create.attributes('id'))
    expect(create.classes()).toContain('bg-gray-100')
  })
})

describe('VSelect Enter where respondents may add answers', () => {
  it('selects the option that starts with what was typed instead of adding it', async () => {
    const wrapper = mountSelect({ allowCreation: true })
    const input = await openAndType(wrapper, 'Al')
    await vi.waitFor(() => expect(optionNames(wrapper)).toEqual(['Alpha']))
    expect(wrapper.find('[id$="-create-option"]').exists()).toBe(true)
    await input.trigger('keydown', { key: 'Enter' })
    expect.soft(wrapper.emitted('update-options')).toBeUndefined()
    expect(wrapper.emitted('update:modelValue')).toEqual([['alpha']])
  })

  it('adds a genuinely new answer', async () => {
    const wrapper = mountSelect({ allowCreation: true })
    const input = await openAndType(wrapper, 'Delta')
    await vi.waitFor(() => expect(activeText(wrapper)).toBe('forms.select.create Delta'))
    await input.trigger('keydown', { key: 'Enter' })
    expect(wrapper.emitted('update-options')).toEqual([[{ id: 'Delta', name: 'Delta', value: 'Delta' }]])
    expect(wrapper.emitted('update:modelValue')).toEqual([['Delta']])
  })

  it('adds the typed answer when the list only holds typo-tolerant guesses', async () => {
    const wrapper = mountSelect({ allowCreation: true })
    const input = await openAndType(wrapper, 'Alpga')
    await vi.waitFor(() => expect(optionNames(wrapper)).toEqual(['Alpha']))
    expect(activeText(wrapper)).toBe('forms.select.create Alpga')
    await input.trigger('keydown', { key: 'Enter' })
    expect(wrapper.emitted('update-options')).toEqual([[{ id: 'Alpga', name: 'Alpga', value: 'Alpga' }]])
    expect(wrapper.emitted('update:modelValue')).toEqual([['Alpga']])
  })

  it('offers no create row for an existing option typed in other case, and selects it', async () => {
    const wrapper = mountSelect({ allowCreation: true })
    const input = await openAndType(wrapper, 'ALPHA ')
    expect(wrapper.find('[id$="-create-option"]').exists()).toBe(false)
    await input.trigger('keydown', { key: 'Enter' })
    expect.soft(wrapper.emitted('update-options')).toBeUndefined()
    expect(wrapper.emitted('update:modelValue')).toEqual([['alpha']])
  })

  it('selects an existing Hebrew option typed without its gershayim', async () => {
    const years = ['תשפ"ו', 'תשפ"ה', 'תשפ"ז'].map(name => ({ name, value: name }))
    const wrapper = mountSelect({ allowCreation: true, data: years })
    const input = await openAndType(wrapper, 'תשפז')
    expect(wrapper.find('[id$="-create-option"]').exists()).toBe(false)
    await input.trigger('keydown', { key: 'Enter' })
    expect.soft(wrapper.emitted('update-options')).toBeUndefined()
    expect(wrapper.emitted('update:modelValue')).toEqual([['תשפ"ז']])
  })

  it('reaches the create row past the last option, wraps from it, and creates from it', async () => {
    const wrapper = mountSelect({ allowCreation: true })
    const input = await openAndType(wrapper, 'Al')
    await vi.waitFor(() => expect(activeText(wrapper)).toBe('Alpha'))
    await input.trigger('keydown', { key: 'ArrowDown' })
    expect(activeText(wrapper)).toBe('Alpha')
    await input.trigger('keydown', { key: 'ArrowDown' })
    expect(activeText(wrapper)).toBe('forms.select.create Al')
    await input.trigger('keydown', { key: 'ArrowDown' })
    expect(activeText(wrapper)).toBe('Alpha')
    await input.trigger('keydown', { key: 'ArrowUp' })
    expect(activeText(wrapper)).toBe('forms.select.create Al')
    await input.trigger('keydown', { key: 'Enter' })
    expect(wrapper.emitted('update-options')).toEqual([[{ id: 'Al', name: 'Al', value: 'Al' }]])
    expect(wrapper.emitted('update:modelValue')).toEqual([['Al']])
  })

  it('highlights the create row under the pointer', async () => {
    const wrapper = mountSelect({ allowCreation: true })
    await openAndType(wrapper, 'Al')
    const create = wrapper.get('[id$="-create-option"]')
    await create.trigger('mouseenter')
    expect(activeText(wrapper)).toBe('forms.select.create Al')
    expect(create.classes()).toContain('bg-gray-100')
  })

  it('creates the answer trimmed, with inner spaces collapsed', async () => {
    const wrapper = mountSelect({ allowCreation: true })
    const input = await openAndType(wrapper, '  Brand   new  ')
    expect(wrapper.get('[id$="-create-option"]').text()).toBe('forms.select.create Brand new')
    await input.trigger('keydown', { key: 'Enter' })
    expect(wrapper.emitted('update-options')).toEqual([[{ id: 'Brand new', name: 'Brand new', value: 'Brand new' }]])
    expect(wrapper.emitted('update:modelValue')).toEqual([['Brand new']])
  })

  it('offers nothing to create for a search of only spaces', async () => {
    const wrapper = mountSelect({ allowCreation: true })
    const input = await openAndType(wrapper, '   ')
    expect(wrapper.find('[id$="-create-option"]').exists()).toBe(false)
    await input.trigger('keydown', { key: 'Enter' })
    expect.soft(wrapper.emitted('update-options')).toBeUndefined()
    expect(wrapper.emitted('update:modelValue')).toBeUndefined()
  })

  it('never creates a duplicate, whichever path asks for one', async () => {
    const wrapper = mountSelect({ allowCreation: true })
    await wrapper.get('button[aria-haspopup]').trigger('click')
    wrapper.vm.createOption(' alpha ')
    expect.soft(wrapper.emitted('update-options')).toBeUndefined()
    expect(wrapper.emitted('update:modelValue')).toEqual([['alpha']])

    const multiple = mountSelect({ allowCreation: true, multiple: true, modelValue: ['alpha'] })
    await multiple.get('button[aria-haspopup]').trigger('click')
    multiple.vm.createOption('Alpha')
    expect.soft(multiple.emitted('update-options')).toBeUndefined()
    expect(multiple.emitted('update:modelValue')).toBeUndefined()
  })

  it('keeps an answer that is not on the list when it is typed again', async () => {
    const wrapper = mountSelect({ allowCreation: true, modelValue: 'Delta' })
    const input = await openAndType(wrapper, ' Delta ')
    await input.trigger('keydown', { key: 'Enter' })
    expect.soft(wrapper.emitted('update-options')).toBeUndefined()
    expect(wrapper.emitted('update:modelValue')).toBeUndefined()
    expect(wrapper.find('[role="listbox"]').exists()).toBe(false)
  })

  it('targets nothing when the limit disables both the options and the create row', async () => {
    const wrapper = mountSelect({ allowCreation: true, multiple: true, modelValue: ['beta'], maxSelection: 1 })
    const input = await openAndType(wrapper, 'Brand new')
    await input.trigger('keydown', { key: 'Enter' })
    expect(activeText(wrapper)).toBeNull()
    await input.trigger('keydown', { key: 'ArrowDown' })
    expect(activeText(wrapper)).toBeNull()
    expect.soft(wrapper.emitted('update-options')).toBeUndefined()
    expect(wrapper.emitted('update:modelValue')).toBeUndefined()
  })
})

describe('VSelect arrow keys after an automatic highlight', () => {
  const ALPS = [
    { name: 'Alpha', value: 'alpha' },
    { name: 'Alpine', value: 'alpine' },
    { name: 'Beta', value: 'beta' },
  ]

  it('still picks the only match on "type, ArrowDown, Enter" where new answers are allowed', async () => {
    const wrapper = mountSelect({ allowCreation: true })
    const input = await openAndType(wrapper, 'Al')
    await vi.waitFor(() => expect(activeText(wrapper)).toBe('Alpha'))
    await input.trigger('keydown', { key: 'ArrowDown' })
    expect(activeText(wrapper)).toBe('Alpha')
    await input.trigger('keydown', { key: 'Enter' })
    expect.soft(wrapper.emitted('update-options')).toBeUndefined()
    expect(wrapper.emitted('update:modelValue')).toEqual([['alpha']])
  })

  it('counts arrow presses from the top of the list, as before the automatic highlight', async () => {
    const wrapper = mountSelect({ searchable: true, data: ALPS })
    const input = await openAndType(wrapper, 'Alp')
    await vi.waitFor(() => expect(activeText(wrapper)).toBe('Alpha'))
    await input.trigger('keydown', { key: 'ArrowDown' })
    await input.trigger('keydown', { key: 'ArrowDown' })
    expect(activeText(wrapper)).toBe('Alpine')
    await input.trigger('keydown', { key: 'Enter' })
    expect(wrapper.emitted('update:modelValue')).toEqual([['alpine']])
  })

  it('applies the same rule to a press made before the search has caught up', async () => {
    const wrapper = mountSelect({ searchable: true, data: ALPS, searchDebounceMs: 60_000 })
    const input = await openAndType(wrapper, 'Alp')
    await input.trigger('keydown', { key: 'ArrowDown' })
    expect(activeText(wrapper)).toBe('Alpha')
    await input.trigger('keydown', { key: 'Enter' })
    expect(wrapper.emitted('update:modelValue')).toEqual([['alpha']])
  })

  it('starts the first ArrowUp from the last row', async () => {
    const wrapper = mountSelect({ allowCreation: true, data: ALPS })
    const input = await openAndType(wrapper, 'Alp')
    await vi.waitFor(() => expect(activeText(wrapper)).toBe('Alpha'))
    await input.trigger('keydown', { key: 'ArrowUp' })
    expect(activeText(wrapper)).toBe('forms.select.create Alp')
  })

  it('moves from the first option when the automatic target is the create row', async () => {
    const wrapper = mountSelect({ allowCreation: true })
    const input = await openAndType(wrapper, 'Alpga')
    await vi.waitFor(() => expect(activeText(wrapper)).toBe('forms.select.create Alpga'))
    await input.trigger('keydown', { key: 'ArrowDown' })
    expect(activeText(wrapper)).toBe('Alpha')
  })

  it('moves on from a row the pointer highlighted', async () => {
    const wrapper = mountSelect({ allowCreation: true, data: ALPS })
    const input = await openAndType(wrapper, 'Alp')
    await vi.waitFor(() => expect(activeText(wrapper)).toBe('Alpha'))
    await wrapper.findAll('[role="option"]')[0].trigger('mouseenter')
    await input.trigger('keydown', { key: 'ArrowDown' })
    expect(activeText(wrapper)).toBe('Alpine')
    await wrapper.get('[id$="-create-option"]').trigger('mouseenter')
    await input.trigger('keydown', { key: 'ArrowUp' })
    expect(activeText(wrapper)).toBe('Alpine')
  })

  it('treats a highlight the respondent moved as theirs until the search changes', async () => {
    const wrapper = mountSelect({ searchable: true, data: ALPS })
    const input = await openAndType(wrapper, 'Alp')
    await vi.waitFor(() => expect(activeText(wrapper)).toBe('Alpha'))
    await input.trigger('keydown', { key: 'ArrowDown' })
    await input.trigger('keydown', { key: 'ArrowDown' })
    expect(activeText(wrapper)).toBe('Alpine')
    await input.setValue('Alpi')
    await vi.waitFor(() => expect(optionNames(wrapper)).toEqual(['Alpine', 'Alpha']))
    expect(activeText(wrapper)).toBe('Alpine')
    await input.trigger('keydown', { key: 'ArrowDown' })
    expect(activeText(wrapper)).toBe('Alpine')
  })
})

describe('VSelect list name and search box colours', () => {
  it('names the open list after the question label when there is one', async () => {
    const wrapper = mountSelect({ searchable: true, inputId: 'q', labelId: 'q-label', label: 'Question' })
    await wrapper.get('button[aria-haspopup]').trigger('click')
    const listbox = wrapper.get('[role="listbox"]')
    expect(listbox.attributes('aria-labelledby')).toBe('q-label')
    expect(listbox.attributes('aria-label')).toBeUndefined()
  })

  it('falls back to the label text, then the placeholder', async () => {
    const labelled = mountSelect({ label: 'Question' })
    await labelled.get('button[aria-haspopup]').trigger('click')
    expect(labelled.get('[role="listbox"]').attributes('aria-label')).toBe('Question')
    expect(labelled.get('[role="listbox"]').attributes('aria-labelledby')).toBeUndefined()

    const placeholderOnly = mountSelect()
    await placeholderOnly.get('button[aria-haspopup]').trigger('click')
    expect(placeholderOnly.get('[role="listbox"]').attributes('aria-label')).toBe('Choose')
  })

  it('lets the search box take its container colour, so dark forms can read what is typed', async () => {
    // The app's base input style paints every text box white; in a dark form
    // that hid the white text typed here.
    const wrapper = mountSelect({ searchable: true })
    await wrapper.get('button[aria-haspopup]').trigger('click')
    expect(wrapper.get('input').classes()).toContain('bg-transparent')
  })
})
