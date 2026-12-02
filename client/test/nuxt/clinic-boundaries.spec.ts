// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount, type VueWrapper } from '@vue/test-utils'
import { nextTick, ref, unref } from 'vue'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { getSolutionPage } from '~/data/seo/solution-pages'
import { localizeTemplateForLocale } from '../support/template-content.js'

const state = vi.hoisted(() => ({
  seo: vi.fn(),
  head: vi.fn(),
  user: { value: null as null | { id: number } },
  origin: { value: 'compare_jotform' },
  route: { params: { slug: 'forms-for-clinics' } },
}))

mockNuxtImport('useRoute', () => () => state.route)
mockNuxtImport('useRuntimeConfig', () => () => ({
  public: { appName: 'Formy', appUrl: 'https://formy.test' },
}))
mockNuxtImport('useOpnSeoMeta', () => state.seo)
mockNuxtImport('useHead', () => state.head)
mockNuxtImport('useAuth', () => () => ({ user: () => ({ data: state.user }) }))
mockNuxtImport('useInternalNavigationRef', () => () => state.origin)
mockNuxtImport('useCurrentActor', () => () => ({
  isAuthenticated: ref(false), isLocalActorMode: ref(false),
}))
mockNuxtImport('useFeatureFlag', () => (_key: string, fallback: boolean) => fallback)

import SolutionPage from '~/pages/solutions/[slug].vue'
import SolutionsIndex from '~/pages/solutions/index.vue'
import TemplatePageFooter from '~/components/pages/templates/TemplatePageFooter.vue'

const medicalSlug = 'medical-history-questionnaire-template'
const wrappers: VueWrapper[] = []
const global = {
  stubs: {
    NuxtLink: {
      props: ['to'],
      template: '<a :data-to="JSON.stringify(to)"><slot /></a>',
    },
    LandingContact: {
      props: ['primaryCta', 'ctaWithRef'],
      template: '<a data-contact :data-to="JSON.stringify(ctaWithRef(\'home_contact_cta\'))">{{ primaryCta.label }}</a>',
    },
    SiteFooter: true,
    LandingIcon: true,
  },
}

function track(wrapper: VueWrapper) {
  wrappers.push(wrapper)
  return wrapper
}

function linkTargets(wrapper: VueWrapper) {
  return wrapper.findAll('a[data-to]').map(link => ({
    text: link.text(),
    to: JSON.parse(link.attributes('data-to')),
  }))
}

function medicalExample() {
  return localizeTemplateForLocale({
    slug: medicalSlug,
    seo_title: 'שאלון מוכן לאיסוף רפואי',
    seo_description: 'איסוף רפואי ללא בדיקה',
    structure: { properties: [] },
  }, 'he')
}

beforeEach(() => {
  vi.clearAllMocks()
  state.user.value = null
  state.origin.value = 'compare_jotform'
})

afterEach(() => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount())
})

describe('clinic marketing boundaries', () => {
  it('shows the clinical approval gate before the account CTA and distinguishes sensitive appointments', () => {
    const wrapper = track(mount(SolutionPage, { global }))
    const hero = wrapper.get('section')

    expect(wrapper.attributes('dir')).toBe('rtl')
    expect(hero.get('h1').text()).toContain('בדיקת התאמה')
    expect(hero.text()).toContain('אינו אישור להתאמתו לשימוש קליני')
    expect(hero.text()).toContain('בנתונים פיקטיביים בלבד')
    expect(wrapper.text()).toContain('גם שם וטלפון בבקשת תור עשויים לחשוף קשר לטיפול')
    expect(wrapper.text()).toContain('נדרשת בדיקה ואישור מקצועיים לפני שימוש קליני')
    expect(wrapper.text()).not.toContain('ארכיון דיגיטלי מסודר לפי מטופל')
    expect(wrapper.text()).not.toContain('זה מה שמאפשר להראות בדיעבד שהמטופל אכן חתם')
  })

  it('keeps metadata, canonical and FAQ schema aligned with the visible clinic copy', () => {
    const wrapper = track(mount(SolutionPage, { global }))
    const page = getSolutionPage('forms-for-clinics')!
    const seo = state.seo.mock.calls[0][0]
    const head = state.head.mock.calls[0][0]
    const schema = (key: string) => JSON.parse(unref(
      head.script.find((entry: { key: string }) => entry.key === key).innerHTML,
    ))

    expect(seo.title).toBe(page.metaTitle)
    expect(seo.description).toBe(page.metaDescription)
    expect(seo.description).toContain('אישור מקצועיים')
    // Out of the index but still linked from /solutions (NOINDEXED_MARKETING_PAGES).
    expect(seo.robots).toBe('noindex, follow')
    expect(unref(head.link[0].href)).toBe('https://formy.test/solutions/forms-for-clinics')
    expect(schema('solution-webpage-jsonld')).toMatchObject({
      headline: wrapper.get('h1').text(), description: seo.description,
    })
    expect(schema('solution-faq-jsonld').mainEntity).toEqual(
      wrapper.findAll('details').map(faq => ({
        '@type': 'Question',
        name: faq.get('summary').text(),
        acceptedAnswer: { '@type': 'Answer', text: faq.get('p').text() },
      })),
    )
  })

  it('explains free unsigned use, workspace-wide access and actual retention and evidence limits', () => {
    const wrapper = track(mount(SolutionPage, { global }))
    const text = wrapper.text()

    for (const boundary of [
      'במסלול Free הטפסים והתגובות ללא חתימה אינם מוגבלים בכמות',
      'אל תוסיפו חתימה רק כדי לקבל פנייה',
      'גם חבר בקריאה בלבד יכול לצפות ולייצא',
      'ללא תקופת שמירה מוגדרת אין מחיקה אוטומטית',
      'הגשות עם ראיות חתימה',
      'מחיקה ידנית בידי משתמש מורשה עדיין אפשרית',
      'אינה הבטחה לארכיון רפואי',
      'מצורפת כברירת מחדל בטפסים חדשים',
      'קוד אימייל בודק גישה לתיבה ולא זהות אזרחית',
      'הגדרת IP באנליטיקה נפרדת מהקשר החתימה',
    ]) {
      expect(text).toContain(boundary)
    }
  })

  it('preserves account and template destinations while labeling the medical example honestly', () => {
    const wrapper = track(mount(SolutionPage, { global }))
    const links = linkTargets(wrapper)

    expect(links).toContainEqual({
      text: 'פתיחת חשבון בחינם',
      to: { name: 'register', query: { ref: 'solution_forms-for-clinics' } },
    })
    expect(links).toContainEqual({
      text: 'פתיחת חשבון בחינם',
      to: { name: 'register', query: { ref: 'solution_forms-for-clinics_bottom' } },
    })
    expect(links).toContainEqual({
      text: 'עיון במאגר התבניות',
      to: { name: 'templates', state: { ref: 'solution_forms-for-clinics' } },
    })
    expect(links).toContainEqual({
      text: 'שאלון היסטוריה רפואית — דוגמה לעיון, לא אישור לשימוש קליני',
      to: `/templates/${medicalSlug}`,
    })
    expect(links.map(link => link.to)).not.toContain('/templates/prescription-refill-request-form-template')
    expect(links.map(link => link.to)).not.toContain('/features/privacy-compliance')
  })

  it('supplies qualified bottom copy for the shared renderer integration', () => {
    const page = getSolutionPage('forms-for-clinics')!

    expect(page.bottomDescription).toContain('בנתונים פיקטיביים בלבד')
    expect(page.bottomDescription).toContain('ללא בדיקת התאמת השירות ואישור מקצועיים מראש')
    expect(page.bottomDescription).toContain('אין צורך להוסיף חתימה לפנייה שאינה דורשת אותה')
  })

  it('keeps the clinic discovery card consistent with the destination', () => {
    const wrapper = track(mount(SolutionsIndex, { global }))
    const card = linkTargets(wrapper).find(link => link.to === '/solutions/forms-for-clinics')

    expect(card?.text).toContain('תבנית אינה אישור להתאמה קלינית')
    expect(card?.text).not.toContain('עם תיעוד מסודר לכל מטופל')
  })
})

describe('medical-history example boundaries', () => {
  it('retains medical identity and overrides stale inherited SEO with review-only guidance', () => {
    const template = medicalExample()!
    const document = new DOMParser().parseFromString(template.description, 'text/html')

    expect(template.name).toBe('תבנית לשאלון היסטוריה רפואית')
    expect(template.short_description).toContain('בנתונים פיקטיביים בלבד')
    expect(document.body.textContent).toContain('היא אינה טופס לפנייה מנהלית')
    expect(document.body.textContent).toContain('אין להזין מידע של מטופלים אמיתיים')
    expect(document.body.textContent).not.toContain('לשפר בטיחות')
    expect(template.seo_title).toContain('תבנית לעיון ובדיקת התאמה')
    expect(template.seo_description).toContain('לא אישור לשימוש קליני')
    expect(template.seo_description).toContain('בנתונים פיקטיביים בלבד')
    expect(document.querySelector('a')?.getAttribute('href')).toBe('/solutions/forms-for-clinics')
  })

  it('keeps the medical field preview separate from the unapproved clinical-use guidance', () => {
    const template = medicalExample()!
    const fieldNames = template.structure.properties.map((field: { name: string }) => field.name)

    expect(template.structure.title).toBe('שאלון היסטוריה רפואית')
    expect(fieldNames).toContain('תאריך לידה')
    expect(fieldNames).toContain('כתובת מגורים')
    expect(template.structure.submit_button_text).toBe('שליחת השאלון')
    expect(template.short_description).toContain('תבנית לדוגמה עם שדות רפואיים')
    expect(template.description).toContain('גם אם השדות עצמם מבקשים פרטים רפואיים')
    expect(template.questions[0].answer).toContain('לא שאלון רפואי מאושר')
  })

  it('replaces the localized acquisition FAQs with suitability and free-use boundaries', () => {
    const template = medicalExample()!

    expect(template.questions).toHaveLength(5)
    expect(template.questions[0].question).toBe('האם התבנית מוכנה לאיסוף מידע ממטופלים?')
    expect(template.questions[0].answer).toContain('לא שאלון רפואי מאושר')
    expect(template.questions.map((faq: { answer: string }) => faq.answer).join(' ')).toContain(
      'תשלום אינו אישור רפואי, משפטי או פרטיות',
    )
  })

  it.each([false, true].flatMap(authenticated =>
    ['compare_jotform', 'solution_forms-for-clinics', ''].map(origin => ({ authenticated, origin })),
  ))('preserves medical footer auth/ref normalization for $authenticated / $origin', async ({ authenticated, origin }) => {
    state.user.value = authenticated ? { id: 48 } : null
    state.origin.value = origin
    const wrapper = track(mount(TemplatePageFooter, {
      props: { templateSlug: medicalSlug, templateName: 'תבנית לשאלון היסטוריה רפואית' }, global,
    }))
    await nextTick()
    const acceptedRef = origin === 'compare_jotform' ? origin : null
    const destination = {
      // Signed out, a template opens in the guest editor; the account comes at publish.
      name: authenticated ? 'forms-create' : 'forms-create-guest',
      // Without an accepted internal ref the template page names itself.
      query: { template: medicalSlug, ref: acceptedRef || 'templates_detail' },
    }

    expect(wrapper.text()).toContain('לא אישור לשימוש קליני')
    expect(wrapper.text()).toContain('התבנית כוללת שדות רפואיים')
    expect(wrapper.text()).toContain('בנתונים פיקטיביים בלבד')
    expect(linkTargets(wrapper)).toContainEqual({
      text: 'המשך לשכפול התבנית לצורך בדיקה', to: destination,
    })
    expect(JSON.parse(wrapper.get('[data-contact]').attributes('data-to'))).toEqual({
      ...destination,
      query: { ...destination.query, ref: acceptedRef || 'home_contact_cta' },
    })
    expect(wrapper.text()).not.toContain('פרסמו טופס שמרגיש מדויק למותג שלכם')
  })

  it.each(['form-101', 'employment-agreement-form-template', 'price-quote-form-template', ''])(
    'does not replace other footer copy or destinations for %s',
    (slug) => {
      const wrapper = track(mount(TemplatePageFooter, { props: { templateSlug: slug }, global }))
      const expectedLabel = slug === 'form-101'
        ? 'למעסיקים: קליטה בנפרד מטופס 101'
        : slug ? 'שכפול התבנית והתחלה' : 'פתיחת חשבון והתחלה'

      expect(wrapper.text()).not.toContain('לא אישור לשימוש קליני')
      expect(linkTargets(wrapper)).toContainEqual({
        text: expectedLabel,
        to: slug === 'form-101' ? '/templates/industries/human_resources_forms' : {
          name: slug ? 'forms-create-guest' : 'register',
          query: { ...(slug ? { template: slug } : {}), ref: 'compare_jotform' },
        },
      })
    },
  )
})
