// @vitest-environment nuxt
import { afterEach, describe, expect, it } from 'vitest'
import { defineComponent, h, nextTick, ref } from 'vue'
import { mount } from '@vue/test-utils'
import EditableTag from '~/components/app/EditableTag.vue'

const wrappers: ReturnType<typeof mount>[] = []

function mountName() {
  const name = ref('Full name')
  const wrapper = mount(defineComponent({
    setup: () => () => h(EditableTag, {
      modelValue: name.value,
      ariaLabel: 'Rename field',
      'onUpdate:modelValue': (value: string) => { name.value = value },
    }),
  }), { attachTo: document.body })
  wrappers.push(wrapper)
  return { wrapper, name }
}

afterEach(() => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount())
})

describe('inline field rename', () => {
  it('allows spaces in the input instead of treating them as wrapper activation', async () => {
    const { wrapper } = mountName()
    await wrapper.get('[role="button"]').trigger('click')
    const input = wrapper.get('input')
    const space = new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true })
    input.element.dispatchEvent(space)

    expect(space.defaultPrevented).toBe(false)
    expect(wrapper.find('input').exists()).toBe(true)
  })

  it('reverts to the name at edit start on Escape even after live model updates', async () => {
    const { wrapper, name } = mountName()
    await wrapper.get('[role="button"]').trigger('click')
    await wrapper.get('input').setValue('Company name')
    expect(name.value).toBe('Company name')

    await wrapper.get('input').trigger('keydown', { key: 'Escape' })
    await nextTick()

    expect(name.value).toBe('Full name')
    expect(wrapper.find('input').exists()).toBe(false)
    expect(document.activeElement).toBe(wrapper.get('[role="button"]').element)
  })

  it('commits on Enter without submitting and returns focus to the rename control', async () => {
    const { wrapper, name } = mountName()
    await wrapper.get('[role="button"]').trigger('keydown', { key: 'Enter' })
    await wrapper.get('input').setValue('Company name')
    const enter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
    wrapper.get('input').element.dispatchEvent(enter)
    await nextTick()

    expect(enter.defaultPrevented).toBe(true)
    expect(name.value).toBe('Company name')
    expect(wrapper.find('input').exists()).toBe(false)
    expect(document.activeElement).toBe(wrapper.get('[role="button"]').element)
  })

  it('leaves IME confirmation keys to the input method', async () => {
    const { wrapper } = mountName()
    await wrapper.get('[role="button"]').trigger('click')
    const enter = new KeyboardEvent('keydown', {
      key: 'Enter',
      bubbles: true,
      cancelable: true,
      isComposing: true,
    })
    wrapper.get('input').element.dispatchEvent(enter)
    await nextTick()

    expect(enter.defaultPrevented).toBe(false)
    expect(wrapper.find('input').exists()).toBe(true)
  })

  it('uses the last committed name as the next edit cancellation baseline', async () => {
    const { wrapper, name } = mountName()
    await wrapper.get('[role="button"]').trigger('click')
    await wrapper.get('input').setValue('Company name')
    await wrapper.get('input').trigger('blur')

    await wrapper.get('[role="button"]').trigger('keydown', { key: ' ' })
    await wrapper.get('input').setValue('Different name')
    await wrapper.get('input').trigger('keydown', { key: 'Escape' })

    expect(name.value).toBe('Company name')
    expect(wrapper.find('input').exists()).toBe(false)
  })
})
