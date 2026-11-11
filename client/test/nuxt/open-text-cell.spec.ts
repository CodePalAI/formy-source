// @vitest-environment nuxt
//
// A respondent's text answer in the answer drawer (and the submissions table
// and cards, which share the cell). The block keeps the surrounding direction
// so every answer lines up the same way; only the value resolves its own.
// With `dir="auto"` on the block, a digits-only answer turned the block
// left-to-right, so in a Hebrew drawer the year "2026" sat at the far left
// while every other answer was right-aligned (form-119, "שנת הזכאות").

import { afterEach, describe, expect, it } from 'vitest'
import { enableAutoUnmount, mount } from '@vue/test-utils'

// @ts-expect-error Vue SFC imports do not carry TypeScript declarations here.
import OpenText from '../../components/open/tables/components/OpenText.vue'

enableAutoUnmount(afterEach)
afterEach(() => {
  document.body.innerHTML = ''
})

function mountInRtlAnswer(value: unknown) {
  const answer = document.createElement('dd')
  answer.setAttribute('dir', 'rtl')
  document.body.appendChild(answer)
  const wrapper = mount(OpenText, {
    props: { value },
    attrs: { class: 'border-neutral-100' },
    attachTo: answer,
  })
  return { answer, wrapper }
}

describe('text answer in an RTL drawer', () => {
  it.each([
    ['a year', 2026, '2026'],
    ['an ID number', '000000133', '000000133'],
    ['a phone number', '+972 50-000-0000', '+972 50-000-0000'],
    ['an email address', 'elena@example.com', 'elena@example.com'],
  ])('isolates %s without turning the answer left-to-right', (_, value, text) => {
    const { answer, wrapper } = mountInRtlAnswer(value)

    expect(wrapper.attributes('dir')).toBeUndefined()
    expect(wrapper.element.closest('[dir]')).toBe(answer)
    expect(wrapper.classes()).toContain('border-neutral-100')
    expect(wrapper.attributes('title')).toBe(text)

    const isolate = wrapper.get('span')
    expect(isolate.attributes('dir')).toBe('auto')
    expect(isolate.text()).toBe(text)
  })

  it('isolates Hebrew prose the same way', () => {
    const { wrapper } = mountInRtlAnswer('בוגרת תואר ראשון בחינוך')

    expect(wrapper.attributes('dir')).toBeUndefined()
    expect(wrapper.get('span').attributes('dir')).toBe('auto')
    expect(wrapper.text()).toBe('בוגרת תואר ראשון בחינוך')
  })

  it('renders an empty answer with an empty title', () => {
    const { wrapper } = mountInRtlAnswer(null)

    expect(wrapper.attributes('title')).toBe('')
    expect(wrapper.text()).toBe('')
  })
})
