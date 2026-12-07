import { describe, expect, it, vi } from 'vitest'
import { defineComponent, h, type PropType } from 'vue'
import { renderToString } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { createHead, renderSSRHead } from '@unhead/vue/server'
import BlogPage from '../../pages/blog/[slug].vue'
import { getBlogPost } from '../../data/seo/blog-posts.js'
import { SIGNATURE_SCREENSHOTS } from '../../data/seo/signature-screenshots.js'
import keywordMap from '../../data/seo/keyword-map.json'

mockNuxtImport('useRoute', () => () => ({
  path: '/blog/digital-signature-software-comparison',
  params: { slug: 'digital-signature-software-comparison' },
}))
mockNuxtImport('useRuntimeConfig', () => () => ({
  public: { appUrl: 'https://formy.co.il', appName: 'Formy', seo: { defaultLocale: 'he_IL' } },
}))
mockNuxtImport('useHead', async () => (await import('@unhead/vue')).useHead)
mockNuxtImport('useSeoMeta', async () => (await import('@unhead/vue')).useSeoMeta)
vi.mock('~/composables/useSubdomainRedirect', () => ({
  useSubdomainRedirect: () => ({ shouldRedirect: () => false }),
}))

type LinkTarget = string | { name?: string, path?: string, query?: Record<string, string> }
const LinkStub = defineComponent({
  props: { to: { type: [String, Object] as PropType<LinkTarget>, default: '' } },
  setup: (props, { slots }) => () => {
    const target = props.to
    const path = typeof target === 'string' ? target : target.path || `/${target.name || ''}`
    const query = typeof target === 'object' && target.query ? `?${new URLSearchParams(target.query)}` : ''
    return h('a', { href: path + query }, slots.default?.())
  },
})

const post = getBlogPost('digital-signature-software-comparison')!
const officialUrl = 'https://www.gov.il/he/pages/digital_signature'
const signVerifyUrl = 'https://www.gov.il/he/pages/solving_install_problems'
const lawUrl = 'https://www.nevo.co.il/law_html/law00/72042.htm'

async function renderArticle() {
  const head = createHead()
  const html = await renderToString(BlogPage, {
    global: { stubs: { NuxtLink: LinkStub }, plugins: [head] },
  })
  const { headTags } = await renderSSRHead(head)
  return new DOMParser().parseFromString(
    `<html><head>${headTags}</head><body>${html}</body></html>`, 'text/html',
  )
}

// The helpful content verdict of 2026-11-04 (docs/seo/decision-log/2026-11-05-helpful-content-signature-cluster.md):
// a decision guide between installed software, a certificate and a form, with the government's own
// smart-card procedure in the opening, one "איך השווינו" section, one dated capture of the Formy route,
// one disclaimer near the top, and no Sign & Verify download pitch. Where the reader asks for Sign & Verify,
// the post sends them to the gov.il page that carries its manual (read through the gov.il content API on
// 2026-11-05, updated 20.04.2023), never to an installer.
describe('signing software intent', () => {
  it('opens with the official procedure and says where support is, before the evaluator callout', async () => {
    const document = await renderArticle()
    const sources = document.querySelector('section[aria-labelledby="official-sources-heading"]')!
    const officialLink = sources.querySelector(`a[href="${officialUrl}"]`)!
    const callout = document.querySelector('a[href="/compare"]')!

    expect(document.querySelector('[dir="rtl"]')).not.toBeNull()
    expect(officialLink.getAttribute('rel')).toContain('noopener')
    expect(officialLink.hasAttribute('download')).toBe(false)
    expect(sources.textContent).toContain('מערך הדיגיטל הלאומי')
    expect(sources.textContent).toContain('נבדק ב-05.11.2026')
    expect(sources.textContent).toContain('פונים לגורם שהנפיק אותו')
    expect(sources.textContent).toContain('העמוד אינו מזכיר את Sign & Verify בשמה')
    expect(sources.querySelector(`a[href="${signVerifyUrl}"]`)).not.toBeNull()
    expect(sources.textContent).toContain('מוקד מענה ממשלתי מרכזי · עודכן ב-20.04.2023 · נבדק ב-05.11.2026')
    expect(document.body.textContent!.indexOf(sources.textContent!))
      .toBeLessThan(document.body.textContent!.indexOf(post.commercialCallout.title))
    expect(callout.textContent).toContain('ההשוואות נכתבות בידי ספק')
    expect(document.querySelector('a[href$=".exe"], a[href$=".msi"], a[href$=".dmg"]')).toBeNull()
  })

  it('says once, near the top, what Formy is not', () => {
    expect(post.intro).toContain('Formy בונה טפסים כאלה; היא אינה מפיצה תוכנת חתימה, אינה מנפיקה תעודות ואינה נותנת תמיכה בשם ספק אחר.')
    const copy = JSON.stringify(post)
    for (const repeated of ['אינה ספקית Sign & Verify', 'אינה שירות ממשלתי', 'אינה מפיצה מתקינים', 'אינה מוקד התמיכה']) {
      expect(copy, repeated).not.toContain(repeated)
    }
  })

  it('keeps the signature levels, the certificate requirement and platform support distinct', async () => {
    const document = await renderArticle()
    const text = document.body.textContent!

    expect(document.querySelector(`article a[href="${lawUrl}"]`)).not.toBeNull()
    expect(text).toContain('נבו, נוסח עדכני ליום 30.09.2026, נבדק ב-05.11.2026')
    expect(text).toContain('חתימה מאושרת היא חתימה מאובטחת שיש לה גם תעודה מגורם מאשר')
    expect(text).toContain('גם בטפסים הממשלתיים חותמים מהדפדפן')
    expect(text).toContain('קובץ התקנה מסוג exe, כלומר ל-Windows')
    expect(text).toContain('Formy אינה גורם מאשר')
    expect(text).toContain('אל תחליפו הנחיה כזו בטופס')
    expect(text).toContain('אל תשלחו קוד PIN, מפתח פרטי')
  })

  it('shows the Formy route in one dated capture and describes its record accurately', async () => {
    const document = await renderArticle()
    const text = document.body.textContent!
    const figures = post.sections.flatMap((section: { figures?: Array<Record<string, unknown>> }) => section.figures || [])

    expect(figures).toHaveLength(1)
    expect(figures[0]).toMatchObject({
      webp: SIGNATURE_SCREENSHOTS.formSigned.webp,
      jpg: SIGNATURE_SCREENSHOTS.formSigned.jpg,
      width: SIGNATURE_SCREENSHOTS.formSigned.width,
      height: SIGNATURE_SCREENSHOTS.formSigned.height,
      alt: SIGNATURE_SCREENSHOTS.formSigned.alt,
    })
    expect(figures[0].caption).toContain('16.10.2026')
    expect(figures[0].caption).toContain('נתונים בדויים')
    expect(document.querySelector(`img[src$="${SIGNATURE_SCREENSHOTS.formSigned.jpg}"]`)).not.toBeNull()

    expect(text).toContain('תאריך ושעת השליחה')
    expect(text).toContain('מופעלת כברירת מחדל בטפסים חדשים')
    expect(text).toContain('גישה לתיבת הדואר או לטלפון, לא זהות')
    expect(text).toContain('עד 5 מסמכים חתומים בחודש קלנדרי')
    expect(text).toContain('טפסים ותגובות ללא חתימה אינם מוגבלים')
    expect(text).toContain('הקובץ לא עוזב את הדפדפן')
    expect(JSON.stringify(post)).not.toContain('חותמת זמן')
  })

  it('gathers the dated public-page checks into one methods section', async () => {
    const document = await renderArticle()
    const text = document.body.textContent!

    expect(post.sections.filter((section: { heading: string }) => section.heading === 'איך השווינו')).toHaveLength(1)
    expect(text).toContain('לא בדקנו אף מוצר אחר בחשבון')
    // 2026-11-20 (lane H, H1c): Fillout is verdict 1, and no dated record states the Jotform Sign and Adobe
    // sentences (verdict 2, the coordinator's DQ2 of 18 Nov 21:08), so the post names no other product's facts.
    for (const host of ['jotform.com', 'fillout.com', 'adobe.com']) {
      expect(document.querySelector(`a[href*="${host}"]`), host).toBeNull()
    }
    expect(text).not.toMatch(/נקרא ב-05\.(?:09|11)\.2026/)
    expect(text).toContain('את ההנחיות הרשמיות תיארנו לפי עמודי gov.il')
    expect(text).toContain('אין כאן דירוג ואין מחירים')
    expect(JSON.stringify(post)).not.toMatch(/₪|PT20M/)
  })

  it('preserves existing owners, free exits and registration attribution', async () => {
    const document = await renderArticle()

    for (const href of [
      '/compare',
      '/features/send-for-signature',
      '/features/digital-signature',
      '/blog/free-digital-signature',
      '/blog/how-to-sign-a-pdf',
      '/tools/signature-maker',
      '/tools/signature-verification',
      '/blog/digital-signature-for-lawyers',
      '/blog/approved-vs-regular-digital-signature',
      '/blog/digital-signature-complete-guide',
      '/blog/digital-signature-software-israel',
      '/pricing',
      '/register?ref=blog_digital_signature_software_comparison',
    ]) {
      expect(document.querySelector(`a[href="${href}"]`), href).not.toBeNull()
    }
    expect(post.commercialCallout.to).toBe('/compare')
    expect(post.cta.ref).toBe('blog_digital_signature_software_comparison')
    expect(post.publishedAt).toBe('2026-06-10')
  })

  it('renders consistent metadata and FAQs with the same canonical and no timed HowTo', async () => {
    const document = await renderArticle()
    const meta = (name: string) => document.querySelector(
      `meta[name="${name}"], meta[property="${name}"]`,
    )?.getAttribute('content')
    const schemas = [...document.querySelectorAll('script[type="application/ld+json"]')]
      .map(script => JSON.parse(script.textContent || '{}'))
    const article = schemas.find(schema => schema['@type'] === 'BlogPosting')
    const faq = schemas.find(schema => schema['@type'] === 'FAQPage')
    const visibleFaqs = [...document.querySelectorAll('details')].map(details => ({
      '@type': 'Question',
      name: details.querySelector('summary')?.textContent?.trim(),
      acceptedAnswer: { '@type': 'Answer', text: details.querySelector('p')?.textContent?.trim() },
    }))

    expect(document.title).toBe(post.metaTitle)
    expect(document.querySelector('h1')?.textContent?.trim()).toBe(post.title)
    expect(meta('description')).toBe(post.metaDescription)
    expect(meta('og:title')).toBe(document.title)
    expect(meta('twitter:title')).toBe(document.title)
    expect(meta('og:description')).toBe(post.metaDescription)
    expect(document.querySelectorAll('link[rel="canonical"]')).toHaveLength(1)
    expect(document.querySelector('link[rel="canonical"]')?.getAttribute('href'))
      .toBe('https://formy.co.il/blog/digital-signature-software-comparison')
    expect(meta('robots') || '').not.toMatch(/noindex|none/)
    expect(article.headline).toBe(post.title)
    expect(article.description).toBe(post.metaDescription)
    expect(article.dateModified).toBe('2026-11-20')
    expect(faq.mainEntity).toEqual(visibleFaqs)
    expect(schemas.some(schema => schema['@type'] === 'HowTo')).toBe(false)
    expect(document.querySelector('#howto')).toBeNull()
  })

  it('sends a reader who asks for Sign & Verify to the gov.il page that carries its manual', async () => {
    const document = await renderArticle()
    const faq = post.faqs.find((item: { question: string }) => item.question.includes('Sign & Verify'))

    expect(document.querySelector(`article a[href="${signVerifyUrl}"]`)).not.toBeNull()
    expect(faq.answer).toContain('בעמוד "פתרון תקלות בהתקנה" של מוקד המענה הממשלתי המרכזי ב-gov.il (עודכן ב-20.04.2023)')
    expect(faq.answer).toContain('Formy אינה מפיצה את התוכנה ואינה נותנת לה תמיכה')
    expect(faq.answer).not.toContain('חתימה דיגיטלית" של מערך הדיגיטל הלאומי')
    expect(JSON.stringify(post)).not.toMatch(/SignVerifySetup|forms\.gov\.il\/download/)
  })

  it('no longer chases Sign & Verify download queries it cannot serve', () => {
    expect(post.metaTitle).not.toMatch(/הורדה|Sign/i)
    expect(post.title).not.toMatch(/הורדה/)
    expect(post.metaDescription).not.toMatch(/הורדה|Sign & Verify/)
    expect(post.keywords.join(' ')).not.toMatch(/sign (?:&|and) verify/i)
    const owned = keywordMap.clusters
      .flatMap((cluster: { keywords: Array<{ keyword: string, target: string }> }) => cluster.keywords)
      .filter(row => row.target === '/blog/digital-signature-software-comparison')
      .map(row => row.keyword)
    expect(owned).toContain('תוכנה לחתימה דיגיטלית')
    expect(owned.filter(keyword => /sign (?:&|and) verify/i.test(keyword) && /הורד/.test(keyword))).toEqual([])
    expect(owned).not.toContain('sign & verify')
  })

  it('does not retain unsupported claims on less-visible article surfaces', () => {
    const copy = JSON.stringify(post)
    for (const claim of [
      'תוכנת שולחן עבודה של חברת קומסיין',
      'ההורדה עצמה לרוב ללא תשלום',
      'לרוב אינן מתאימות ל-Mac',
      'חתימה אונליין בטופס מספיקה',
      'מתאימה לרוב המסמכים היומיומיים',
      'PDF עם חותמת זמן ותיעוד לכל הגשה',
      'סביבת Windows עם רכיבי מערכת ודרייברים',
      'harhayeda.gov.il',
      'PT20M',
    ]) {
      expect(copy, claim).not.toContain(claim)
    }
    expect(post.howTo).toBeUndefined()
  })
})
