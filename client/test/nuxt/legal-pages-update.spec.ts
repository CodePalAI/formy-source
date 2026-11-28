import { describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import PrivacyPolicy from '~/pages/privacy-policy.vue'
import TermsConditions from '~/pages/terms-conditions.vue'
import { LEGAL_UPDATE_2026_10, TERMS_CARD_IDENTIFICATION_2026_10 } from '~/data/legal/legal-update-2026-10.js'

mockNuxtImport('useOpnSeoMeta', () => vi.fn())
mockNuxtImport('useHead', () => vi.fn())
mockNuxtImport('useCookieConsent', () => () => ({ openPreferences: vi.fn() }))

const stubs = {
  NuxtLink: { props: ['to'], template: '<a :href="typeof to === \'string\' ? to : \'#\'"><slot /></a>' },
  LandingIcon: true,
}

describe('legal pages carry the October 2026 update', () => {
  it('privacy policy: shows the summary and dates part B', () => {
    const wrapper = mount(PrivacyPolicy, { global: { stubs } })
    const summary = wrapper.get('#update-summary')
    expect(summary.text()).toContain(`בתוקף מ-${LEGAL_UPDATE_2026_10.publishedHe}`)
    expect(summary.text()).toContain(`ייכנס לתוקף ב-${LEGAL_UPDATE_2026_10.effectiveHe}`)
    expect(wrapper.get('header').text()).toContain('עודכן לאחרונה: 28 בנובמבר 2026')
    expect(wrapper.get('[data-testid="phone-optional-note"]').text()).toContain('שינוי שייכנס לתוקף ב-12 בדצמבר 2026')
    expect(wrapper.get('#aggregate-statistics').text()).toContain(
      `סעיף זה ייכנס לתוקף ב-${LEGAL_UPDATE_2026_10.effectiveHe}`,
    )
    expect(wrapper.get('#ai-assistants h2').text()).toBe('14. חיבור עוזרי AI לחשבון (MCP)')
  })

  it('terms: shows the summary and dates the statistics authorisation', () => {
    const wrapper = mount(TermsConditions, { global: { stubs } })
    expect(wrapper.get('#update-summary').text()).toContain(`ייכנס לתוקף ב-${LEGAL_UPDATE_2026_10.effectiveHe}`)
    expect(wrapper.get('#privacy-roles').text()).toContain(
      `נתונים סטטיסטיים מצטברים (בתוקף מ-${LEGAL_UPDATE_2026_10.effectiveHe})`,
    )
    expect(wrapper.get('#acceptable-use').text()).toContain('השירות אינו מציע כיום גבייה של תשלום בתוך הטופס')
    expect(wrapper.get('#acceptable-use').text()).toContain('למעט 4 הספרות האחרונות של הכרטיס וסוג הכרטיס')
    expect(wrapper.get('header').text()).toContain(`עודכן לאחרונה: ${TERMS_CARD_IDENTIFICATION_2026_10.publishedHe}`)
  })
})
