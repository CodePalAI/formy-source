// @vitest-environment jsdom
import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import { ref, defineComponent, h } from 'vue'

import { resolveIsRtl } from '../../composables/useAppDirection.js'

// Inline replica of the production layout pattern. We deliberately avoid
// importing the real layout to keep this test free of Nuxt/i18n harness
// wiring; the contract under test is "the resolver feeds the dir attribute".
const LayoutShape = defineComponent({
  props: {
    locale: { type: String, default: 'he' },
    fallback: { type: String, default: 'ltr' },
  },
  setup(props) {
    const direction = ref(resolveIsRtl(props.locale, props.fallback) ? 'rtl' : 'ltr')
    return () =>
      h('div', { class: 'layout-root', dir: direction.value }, [h('main', { class: 'page' })])
  },
})

describe('locale-aware DOM direction', () => {
  it('renders dir="rtl" for the production he locale', () => {
    const wrapper = mount(LayoutShape, { props: { locale: 'he', fallback: 'ltr' } })
    expect(wrapper.attributes('dir')).toBe('rtl')
  })

  it('renders dir="ltr" for LTR locales', () => {
    for (const locale of ['en', 'fr', 'de', 'pt-BR']) {
      const wrapper = mount(LayoutShape, { props: { locale, fallback: 'ltr' } })
      expect(wrapper.attributes('dir'), `${locale} should be LTR`).toBe('ltr')
    }
  })

  it('uses the fallback direction when the locale is empty', () => {
    const wrapper = mount(LayoutShape, { props: { locale: '', fallback: 'rtl' } })
    expect(wrapper.attributes('dir')).toBe('rtl')
  })
})
