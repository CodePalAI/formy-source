// @vitest-environment nuxt
import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import VSelect from '~/components/forms/core/components/VSelect.vue'

const OPTIONS = [
  { name: 'תל אביב', value: 'tlv' },
  { name: 'ירושלים', value: 'jlm' },
  { name: 'חיפה', value: 'hfa' },
]

function mountSelect(props: Record<string, unknown> = {}) {
  return mount(VSelect, {
    props: { data: OPTIONS, optionKey: 'value', emitKey: 'value', ...props },
    global: { stubs: { Teleport: true } },
  })
}

describe('VSelect id scoping', () => {
  it('gives two selects on one page different option ids', () => {
    // Forms here routinely ask for city and region on the same page. With a
    // global `option-0`, the second select's aria-activedescendant resolved to
    // the first one's option and the screen reader read out the wrong answer.
    const a = mountSelect()
    const b = mountSelect()

    const idsA = [0, 1, 2].map((i) => a.vm.optionId(i))
    const idsB = [0, 1, 2].map((i) => b.vm.optionId(i))

    expect(new Set([...idsA, ...idsB]).size).toBe(6)
  })

  it('prefers the caller-supplied inputId so ids stay stable across renders', () => {
    const wrapper = mountSelect({ inputId: 'city_field' })
    expect(wrapper.vm.optionId(2)).toBe('city_field-option-2')
    expect(wrapper.vm.listboxId).toBe('city_field-listbox')
  })

  it('falls back to a per-instance id when none is supplied', () => {
    const wrapper = mountSelect()
    expect(wrapper.vm.scopeId).toMatch(/^vselect-\d+$/)
  })

  it('keeps the same id across re-renders of one instance', async () => {
    const wrapper = mountSelect()
    const before = wrapper.vm.optionId(1)
    await wrapper.setProps({ data: [...OPTIONS, { name: 'אילת', value: 'eth' }] })
    expect(wrapper.vm.optionId(1)).toBe(before)
  })

  it('derives the listbox id from the same scope as the options', () => {
    const wrapper = mountSelect()
    expect(wrapper.vm.listboxId).toBe(`${wrapper.vm.scopeId}-listbox`)
    expect(wrapper.vm.optionId(0).startsWith(wrapper.vm.scopeId)).toBe(true)
  })

  it('gives two selects different listbox ids too', () => {
    expect(mountSelect().vm.listboxId).not.toBe(mountSelect().vm.listboxId)
  })

})

describe('VSelect source contract', () => {
  const source = new TextDecoder().decode(
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    require('node:fs').readFileSync(
      require('node:path').resolve(
        __dirname,
        '../../components/forms/core/components/VSelect.vue',
      ),
    ),
  )

  it('has no unscoped option id left anywhere', () => {
    expect(source).not.toContain('`option-${')
  })

  it('gives the create-option row an id so it can be the active descendant', () => {
    expect(source).toContain('`${scopeId}-create-option`')
  })

  it('points aria-controls at the listbox only while it exists', () => {
    expect(source).toContain(':aria-controls="isOpen ? listboxId : undefined"')
  })
})
