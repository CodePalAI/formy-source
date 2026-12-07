// @vitest-environment nuxt
//
// The title line of each response in the responses page's list view
// (SubmissionOverview). The clamped block keeps the list's direction, so every
// title lines up under the response header whatever language it is in; only
// the title itself is isolated, as the date cell isolates a date. With
// `dir="auto"` on the block, an email or an English name turned the whole
// block left-to-right and sat flush left in a Hebrew list.

import { afterEach, describe, expect, it } from 'vitest'
import { enableAutoUnmount, mount } from '@vue/test-utils'

;(globalThis as unknown as Record<string, unknown>).useI18n = () => ({
  t: (key: string) => key,
  locale: { value: 'he' },
})

// @ts-expect-error Vue SFC imports do not carry TypeScript declarations here.
import SubmissionOverview from '../../components/open/tables/SubmissionOverview.vue'

enableAutoUnmount(afterEach)
afterEach(() => {
  document.body.innerHTML = ''
})

function mountInRtlPage(name: string) {
  const page = document.createElement('div')
  page.setAttribute('dir', 'rtl')
  document.body.appendChild(page)
  const wrapper = mount(SubmissionOverview, {
    props: {
      form: { id: 42, slug: 'contact' },
      columns: [{ id: 'name', name: 'שם', header: 'שם', type: 'text' }],
      data: [{ id: 7, name, created_at: '2026-10-15T09:30:00Z' }],
    },
    global: {
      stubs: { RecordOperations: true, OpenSigningStatus: true, OpenSubmissionStatus: true, UCheckbox: true },
      mocks: { $t: (key: string) => key },
    },
    attachTo: page,
  })
  return { page, wrapper }
}

describe('response list title in an RTL page', () => {
  it.each([
    ['an email', 'dana@example.com'],
    ['an English name', 'Dana Levi'],
    ['a Hebrew name', 'דנה לוי'],
  ])('isolates %s without turning its line left-to-right', (_label, name) => {
    const { page, wrapper } = mountInRtlPage(name)

    const button = wrapper.get('[data-testid="submission-summary-button"]')
    const clamp = button.get('.line-clamp-2')
    expect(clamp.attributes('dir')).toBeUndefined()
    expect(clamp.element.closest('[dir]')).toBe(page)

    const title = clamp.get('span')
    expect(title.attributes('dir')).toBe('auto')
    expect(title.text()).toBe(name)
  })
})
