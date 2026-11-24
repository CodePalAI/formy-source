// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount, type VueWrapper } from '@vue/test-utils'
import { nextTick, ref } from 'vue'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { getSolutionPage } from '~/data/seo/solution-pages.js'
import { localizeTemplateForLocale } from '../support/template-content.js'
import { isOwnedTemplateSlug } from '../support/template-ownership.js'

const state = vi.hoisted(() => ({
  slug: 'hr-forms-and-recruitment',
  user: { value: null as null | { id: number } },
  navigationRef: 'compare_jotform',
}))

mockNuxtImport('useRoute', () => () => ({ params: { slug: state.slug }, query: {} }))
mockNuxtImport('useRuntimeConfig', () => () => ({
  public: { appName: 'Formy', appUrl: 'https://formy.co.il' },
}))
mockNuxtImport('useOpnSeoMeta', () => () => {})
mockNuxtImport('useHead', () => () => {})
mockNuxtImport('useAuth', () => () => ({ user: () => ({ data: state.user }) }))
mockNuxtImport('useInternalNavigationRef', () => () => ref(state.navigationRef))

import SolutionPage from '~/pages/solutions/[slug].vue'
import TemplatePageFooter from '~/components/pages/templates/TemplatePageFooter.vue'

const global = {
  stubs: {
    NuxtLink: { props: ['to'], template: '<a :data-to="JSON.stringify(to)"><slot /></a>' },
    LandingContact: {
      props: ['ctaWithRef'],
      template: '<a data-contact :data-to="JSON.stringify(ctaWithRef(\'home_contact_cta\'))" />',
    },
    SiteFooter: true,
    LandingIcon: true,
  },
}
const wrappers: VueWrapper[] = []
const hrTemplates = [
  'employee-onboarding-form-template',
  'employment-agreement-form-template',
  'employment-confirmation-letter-template',
  'work-log-form-template',
]

function footer(templateSlug: string) {
  const wrapper = mount(TemplatePageFooter, { props: { templateSlug }, global })
  wrappers.push(wrapper)
  return wrapper
}

function employerLink(wrapper: VueWrapper) {
  return wrapper.findAll('a').find(link => link.text().includes('התחילו מטופס קליטה ללא חתימה'))
}

beforeEach(() => {
  state.slug = 'hr-forms-and-recruitment'
  state.user.value = null
  state.navigationRef = 'compare_jotform'
})

afterEach(() => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount())
})

describe('HR solution and contextual template links', () => {
  it('renders the actual Hebrew solution with separate intake, roles and privacy limits', () => {
    const wrapper = mount(SolutionPage, { global })
    wrappers.push(wrapper)
    const page = getSolutionPage(state.slug)!
    expect(wrapper.attributes('dir')).toBe('rtl')
    expect(wrapper.get('h1').text()).toBe(page.title)
    expect(wrapper.text()).toContain('איסוף פרטים אינו מחייב חתימה')
    expect(wrapper.text()).toContain('תיבת אישור; היא אינה חתימה אלקטרונית')
    expect(wrapper.text()).toContain('חברות בסביבת עבודה אינה הרשאה מצומצמת')
    expect(wrapper.text()).toContain('אינה מערכת מאושרת לניהול טופס 101 אלקטרוני')
    expect(wrapper.findAll('ol li')).toHaveLength(4)
    for (const slug of hrTemplates) {
      expect(wrapper.findAll('a[data-to]').some(link =>
        JSON.parse(link.attributes('data-to')) === `/templates/${slug}`,
      )).toBe(true)
    }
    expect(wrapper.findAll('details').map(detail => detail.get('summary').text()))
      .toEqual(page.faqs.map(faq => faq.question))
    expect(wrapper.text()).not.toContain('SHRM')
  })

  describe('onboarding copy through the actual Hebrew localizer', () => {
    // This is a prose-only input, not a complete API template or a runtime form fixture.
    const localized = localizeTemplateForLocale({
      slug: 'employee-onboarding-form-template',
      seo_title: 'English upstream title',
      seo_description: 'English upstream description',
      description: '<p>English upstream body</p>',
    }, 'he')
    // The first three cases pin the legacy override, which applies only while
    // the template is not owned; an owned page renders its own file's record
    // whatever the API row holds, and the owned cases pin that record.
    const legacy = !isOwnedTemplateSlug('employee-onboarding-form-template')

    it.runIf(legacy)('uses the final override for metadata and standalone free intake', () => {
      expect(localized.name).toBe('תבנית לטופס קליטת עובד/ת חדש/ה')
      expect(localized.short_description).toContain('ללא דרישת חתימה')
      expect(localized.seo_title).toContain('איסוף פרטים ללא חתימה')
      expect(localized.seo_description).toContain('ללא חתימה ב-Free')
      expect(localized.description).not.toContain('English upstream body')
      expect(localized.description).toContain('ב-Free הטפסים וההגשות ללא חתימה אינם מוגבלים במספר')
    })

    it.runIf(legacy)('renders nine intact content anchors and the separate employer and official-download routes', () => {
      const document = new DOMParser().parseFromString(localized.description, 'text/html')
      expect(document.querySelectorAll('h2[id]')).toHaveLength(9)
      expect(document.querySelector('#onboarding-bundle')?.textContent).toBe('מסמכי קליטה נפרדים לפי הצורך')
      expect(document.querySelectorAll('#onboarding-checklist + ol > li')).toHaveLength(4)
      expect(document.querySelector('a[href="/templates/form-101"]')?.textContent).toContain('להורדה בחינם')
      for (const path of [
        '/solutions/hr-forms-and-recruitment',
        '/templates/hr-policy-acknowledgment-form-template',
        '/templates/employment-agreement-form-template',
        '/templates/employment-confirmation-letter-template',
        '/templates/work-log-form-template',
        '/pricing',
      ]) {
        expect(document.querySelector(`a[href="${path}"]`)).not.toBeNull()
      }
      expect(document.body.textContent).toContain('חברות בסביבת עבודה אינה הרשאה מצומצמת')
      expect(document.body.textContent).toContain('תיעוד IP בחתימה אינו זכאות למעקב IP באנליטיקה')
    })

    it.runIf(legacy)('keeps localized FAQ answers consistent with the actual workflow and plan boundaries', () => {
      const answers = localized.questions.map((item: { answer: string }) => item.answer).join(' ')
      expect(answers).toContain('איסוף פרטי עובד אינו מחייב חתימה')
      expect(answers).toContain('Basic כולל 3 חברי צוות ו-Pro כולל 10')
      expect(answers).toContain('זמינות מ-Lite')
      expect(answers).toContain('אינה מערכת מאושרת לניהול טופס 101 אלקטרוני')
      expect(answers).toContain('תיבת האישור בתבנית אישור המדיניות אינה חתימה אלקטרונית')
      expect(answers).toContain('שני עובדים פיקטיביים')
      expect(answers).not.toContain('כל מסמכי הפתיחה נשמרים יחד')
    })

    it.runIf(!legacy)('renders the owned record over the API row, free and unsigned', () => {
      expect(localized.name).toBe('תבנית לטופס קליטת עובד חדש')
      expect(localized.seo_title).toContain('בחינם')
      expect(localized.seo_title).not.toContain('English')
      expect(localized.seo_description).toContain('מספר זהות וכתובת נשארים בטופס 101')
      expect(localized.description).not.toContain('English upstream body')
      expect(localized.description).toContain('אין בה חתימה')
    })

    it.runIf(!legacy)('renders ten owned anchors and the separate employer and official-download routes', () => {
      const document = new DOMParser().parseFromString(localized.description, 'text/html')
      expect(document.querySelectorAll('h2[id]')).toHaveLength(10)
      expect(document.querySelector('#new-hire-process')?.textContent).toBe('קליטת עובד חדש: השלבים ומה נכנס לערכת הקליטה')
      expect(document.querySelectorAll('#new-hire-process + p + ol > li')).toHaveLength(4)
      expect(Array.from(document.querySelectorAll('a[href="/templates/form-101"]'))
        .some(link => link.textContent?.includes('טופס 101 להורדה'))).toBe(true)
      for (const path of [
        '/solutions/hr-forms-and-recruitment',
        '/templates/hr-policy-acknowledgment-form-template',
        '/templates/employment-agreement-form-template',
        '/templates/employment-confirmation-letter-template',
        '/templates/work-log-form-template',
        '/pricing',
      ]) {
        expect(document.querySelector(`a[href="${path}"]`)).not.toBeNull()
      }
      expect(document.body.textContent).toContain('את התשובות רואה מי שיש לו גישה לתגובות של הטופס בסביבת העבודה שלכם')
      expect(document.querySelector('#new-hire-limits + ul')?.textContent).toContain('אין בה חתימה')
    })

    it.runIf(!legacy)('keeps the owned FAQ on the actual workflow and plan boundaries', () => {
      const answers = localized.questions.map((item: { answer: string }) => item.answer).join(' ')
      expect(answers).toContain('כל מה שבתבנית עובד במסלול החינמי')
      expect(answers).toContain('שליחת עותק של התשובות למייל של העובד דורשת מסלול לייט ומעלה')
      expect(answers).toContain('"שאלון מוגן" זמין ממסלול בייסיק')
      expect(answers).toContain('Formy אינה מערכת מאושרת למילוי ממוחשב של טופס 101')
      expect(answers).toContain('כל מילוי נשמר כתגובה נפרדת')
      expect(answers).not.toContain('כל מסמכי הפתיחה נשמרים יחד')
    })
  })

  it.runIf(isOwnedTemplateSlug(hrTemplates[0]))('gives the owned onboarding footer no package; its own copy links the employer route', () => {
    // [slug].vue hands an owned template's footer an empty legacy slug.
    const wrapper = mount(TemplatePageFooter, { props: { templateSlug: hrTemplates[0], legacySlug: '' }, global })
    wrappers.push(wrapper)
    expect(employerLink(wrapper)).toBeUndefined()
    expect(JSON.parse(wrapper.get('[data-contact]').attributes('data-to')).query.template).toBe(hrTemplates[0])
    expect(localizeTemplateForLocale({ slug: hrTemplates[0] }, 'he').description)
      .toContain('href="/solutions/hr-forms-and-recruitment"')
  })

  it.each(hrTemplates)('adds only an optional employer link to %s', (slug) => {
    const wrapper = footer(slug)
    const contextualLink = employerLink(wrapper)
    expect(contextualLink).toBeDefined()
    expect(JSON.parse(contextualLink!.attributes('data-to'))).toBe('/solutions/hr-forms-and-recruitment')
    expect(wrapper.findAll('a[data-to]').some(link =>
      JSON.parse(link.attributes('data-to')) === '/templates/form-101',
    )).toBe(true)
    expect(wrapper.findAll('a[data-to]').some(link =>
      JSON.parse(link.attributes('data-to')) === '/pricing',
    )).toBe(true)
  })

  it.each([false, true])('preserves every HR template/ref CTA when authenticated=%s', async (authenticated) => {
    state.user.value = authenticated ? { id: 42 } : null
    for (const slug of hrTemplates) {
      const wrapper = footer(slug)
      await nextTick()
      const expected = {
        name: authenticated ? 'forms-create' : 'register',
        query: { template: slug, ref: 'compare_jotform' },
      }
      expect(JSON.parse(wrapper.get('[data-contact]').attributes('data-to'))).toEqual(expected)
      expect(wrapper.findAll('a[data-to]').some(link =>
        JSON.stringify(JSON.parse(link.attributes('data-to'))) === JSON.stringify(expected),
      )).toBe(true)
    }
  })

  it('does not broaden the auth reference allowlist for an HR solution reference', () => {
    state.navigationRef = 'solution_hr-forms-and-recruitment'
    const wrapper = footer(hrTemplates[0])
    expect(JSON.parse(wrapper.get('[data-contact]').attributes('data-to'))).toEqual({
      name: 'register',
      query: { template: hrTemplates[0], ref: 'home_contact_cta' },
    })
    expect(wrapper.findAll('a[data-to]').some(link => {
      const target = JSON.parse(link.attributes('data-to'))
      return target?.name === 'register' && target.query?.template === hrTemplates[0] && target.query?.ref === 'templates_detail'
    })).toBe(true)
  })

  it.each(['', 'form-101', 'price-quote-form-template', 'performance-evaluation-form-template'])(
    'does not add employer context to unrelated or separately owned template %s',
    (slug) => {
      expect(employerLink(footer(slug))).toBeUndefined()
    },
  )

  it('responds to template changes without retaining the previous HR context', async () => {
    const wrapper = footer(hrTemplates[0])
    expect(employerLink(wrapper)).toBeDefined()
    await wrapper.setProps({ templateSlug: 'price-quote-form-template' })
    expect(employerLink(wrapper)).toBeUndefined()
    expect(JSON.parse(wrapper.get('[data-contact]').attributes('data-to')).query.template)
      .toBe('price-quote-form-template')
  })
})
