// @vitest-environment nuxt
import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import PhoneInput from '../../components/forms/heavy/PhoneInput.vue'

/**
 * This file exists because of a production outage.
 *
 * `useFormInput` returns `ui` as a **computed ref**. Inside `<template>` Vue
 * unwraps it automatically, so every reference there reads `ui.input(...)` and
 * works. A computed added in `<script setup>` gets no such help: `ui.slot` is
 * `undefined` there, and calling it throws
 * `ui.countrySelectWidth is not a function` the first time the component
 * renders.
 *
 * The phone-width fix introduced exactly that line. Lint passed, 8,236 unit
 * tests passed, 18 browser tests passed, the Docker image built, and then
 * every public form containing a phone field returned HTTP 500 — because not
 * one of those checks ever rendered this component. `phone-input-layout` tests
 * the layout *functions* and `test/browser/phone-width.test.ts` measures real
 * CSS, but both build their own markup and never mount the .vue file.
 *
 * So this asserts the least glamorous and most important property there is:
 * the component renders.
 */

const stubs = {
  InputWrapper: { template: '<div><slot /></div>' },
  VSelect: { template: '<div class="v-select-stub" />' },
  CountryFlag: { template: '<span />' },
}

// The component reaches for the global `$t` in its template. `useI18n()` in
// setup resolves fine under the nuxt environment, but the global property is
// only installed by the runtime plugin, which does not run here.
const mocks = { $t: (key: string) => key }

function mountPhone(props: Record<string, unknown> = {}) {
  return mount(PhoneInput, {
    props: { name: 'phone', modelValue: null, ...props },
    global: { stubs, mocks },
  })
}

describe('PhoneInput renders', () => {
  it('mounts without throwing', () => {
    const wrapper = mountPhone()
    expect(wrapper.exists()).toBe(true)
    wrapper.unmount()
  })

  // The specific regression: this computed reads a tv() slot function off the
  // `ui` computed. If the `.value` is dropped again it throws on mount, but
  // pinning the resolved value means a silently-empty class also fails.
  it('resolves the country-select container class to a real string', () => {
    const wrapper = mountPhone()
    const vm = wrapper.vm as unknown as { countrySelectContainerClass: string }

    expect(typeof vm.countrySelectContainerClass).toBe('string')
    expect(vm.countrySelectContainerClass.length).toBeGreaterThan(0)

    wrapper.unmount()
  })

  // Every size variant carries its own countrySelectWidth slot value, so a
  // regression that only reproduces on one of them still fails here.
  it.each(['xs', 'sm', 'md', 'lg'])('mounts at size %s', (size) => {
    const wrapper = mountPhone({ size })
    expect(wrapper.exists()).toBe(true)
    wrapper.unmount()
  })

  // The themes take different grid templates and separator markup, which is
  // the other axis the container class is computed against.
  it.each(['default', 'simple', 'notion', 'minimal', 'transparent'])(
    'mounts with the %s theme',
    (theme) => {
      const wrapper = mountPhone({ theme })
      expect(wrapper.exists()).toBe(true)
      wrapper.unmount()
    },
  )
})

// A respondent's form reset its data and handed the field `undefined`. The
// value watcher only expected `null` and threw `o.startsWith` on a live form.
describe('PhoneInput survives a value that goes missing', () => {
  it.each([undefined, null, ''])('accepts %s after holding a number', async (missing) => {
    const errors: unknown[] = []
    const wrapper = mount(PhoneInput, {
      props: { name: 'phone', modelValue: 'IL+972501234567' },
      global: { stubs, mocks, config: { errorHandler: error => errors.push(error) } },
    })

    await wrapper.setProps({ modelValue: missing })

    expect(errors).toEqual([])
    wrapper.unmount()
  })
})

// The country list hung off the left of the field and read its dial codes
// backwards ("93+"): the list is teleported into the RTL body, outside the
// field's `dir="ltr"` grid.
describe('PhoneInput country list', () => {
  const option = { code: 'AF', name: 'Afghanistan', dial_code: '+93' }
  const VSelect = {
    props: ['popoverAlign'],
    template: '<div class="v-select-stub" :data-align="popoverAlign"><slot name="option" :option="option" /></div>',
    data: () => ({ option }),
  }

  function mountList() {
    return mount(PhoneInput, {
      props: { name: 'phone', modelValue: null },
      global: { stubs: { ...stubs, VSelect }, mocks },
    })
  }

  it('anchors the list to the selector\'s physical left edge', () => {
    const wrapper = mountList()
    expect(wrapper.find('.v-select-stub').attributes('data-align')).toBe('left')
    wrapper.unmount()
  })

  it('keeps the dial code left to right', () => {
    const wrapper = mountList()
    const dial = wrapper.findAll('span').find(span => span.text() === '+93')
    expect(dial?.attributes('dir')).toBe('ltr')
    wrapper.unmount()
  })
})
