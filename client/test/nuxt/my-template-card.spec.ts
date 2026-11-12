// @vitest-environment nuxt
import { afterEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, shallowMount } from '@vue/test-utils'
import { createI18n } from 'vue-i18n'
import he from '../../i18n/lang/he.json'
import en from '../../i18n/lang/en.json'

enableAutoUnmount(afterEach)
vi.mock('~/composables/useAlert', () => ({
  useAlert: () => ({ success: vi.fn(), error: vi.fn() }),
}))

// @ts-expect-error SFC imports do not carry TypeScript declarations.
import MyTemplateCard from '~/components/pages/templates/MyTemplateCard.vue'

function mountCard(locale: 'he' | 'en', count: number) {
  const i18n = createI18n({ legacy: false, locale, messages: { he, en } })
  vi.stubGlobal('useI18n', () => i18n.global)
  return shallowMount(MyTemplateCard, {
    props: {
      template: {
        id: 42,
        slug: 'my-template',
        name: 'Example template',
        structure: {
          properties: [
            { id: 'heading', type: 'nf-text' },
            ...Array.from({ length: count }, (_, index) => ({ id: `field-${index}`, type: 'text' })),
          ],
        },
      },
    },
    global: {
      plugins: [i18n],
      stubs: {
        UIcon: { template: '<i />' },
        NuxtLink: { props: ['to'], template: '<a><slot /></a>' },
        UDropdownMenu: { template: '<div><slot /></div>' },
        UButton: { props: ['label'], template: '<button>{{ label }}<slot /></button>' },
      },
    },
  })
}

afterEach(() => vi.unstubAllGlobals())

describe('personal-template field counts', () => {
  it.each([
    ['he', 1, 'שדה אחד'],
    ['he', 2, '2 שדות'],
    ['en', 1, '1 field'],
    ['en', 2, '2 fields'],
  ] as const)('uses the correct %s form for %i fields', (locale, count, text) => {
    const wrapper = mountCard(locale, count)
    expect(wrapper.text()).toContain(text)
    if (count === 1) expect(wrapper.text()).not.toContain(locale === 'he' ? '1 שדות' : '1 fields')
  })

  it('does not count presentation blocks as response fields', () => {
    const wrapper = mountCard('he', 0)
    expect(wrapper.text()).not.toMatch(/שדה|שדות/)
  })
})
