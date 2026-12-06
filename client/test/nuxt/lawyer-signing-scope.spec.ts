import { describe, expect, it, vi } from 'vitest'
import { defineComponent, h, type PropType } from 'vue'
import { renderToString } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { createHead, renderSSRHead } from '@unhead/vue/server'
import BlogPage from '../../pages/blog/[slug].vue'
import { getBlogPost } from '../../data/seo/blog-posts.js'

mockNuxtImport('useRoute', () => () => ({
  path: '/blog/digital-signature-for-lawyers',
  params: { slug: 'digital-signature-for-lawyers' },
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

const post = getBlogPost('digital-signature-for-lawyers')!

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

describe('lawyer signing scope', () => {
  it('qualifies certificate, identity and court intent before the commercial handoff', async () => {
    const document = await renderArticle()
    const header = document.querySelector('article header')!
    const callout = document.querySelector('a[href="/features/digital-signature"]')!

    expect(document.querySelector('[dir="rtl"]')).not.toBeNull()
    expect(header.querySelector('h1')?.textContent?.trim()).toBe(post.title)
    expect(header.textContent).toContain('אינה גורם מאשר')
    expect(header.textContent).toContain('אינה מאמתת זהות אזרחית')
    expect(header.textContent).toContain('אינה שירות להגשה לנט המשפט')
    expect(document.body.textContent!.indexOf(post.intro))
      .toBeLessThan(document.body.textContent!.indexOf(post.commercialCallout.title))
    expect(callout.textContent).toContain('אפשר להתחיל בלי חתימה')
    expect(callout.textContent).toContain('אם בדיקה מקצועית קבעה')
  })

  it('explains the actual PDF, evidence and retention boundaries without legal classification', async () => {
    const document = await renderArticle()
    const text = document.body.textContent!

    expect(text).toContain('PDF חדש מההגשה')
    expect(text).toContain('מופעל כברירת מחדל בטפסים חדשים')
    expect(text).toContain('אינו תעודה דיגיטלית של גורם מאשר')
    expect(text).toContain('בדיקת עקביות של נתונים שמורים')
    expect(text).toContain('גישה לתיבת הדואר ולא זהות אזרחית')
    expect(text).toContain('מחיקה ידנית מורשית עדיין אפשרית')
    expect(text).toContain('אינה חלה על הגשות חתומות או בעלות תיעוד חתימה')
    expect(text).toContain('המדריך אינו קובע זאת במקומכם')
  })

  it('keeps low-sensitivity intake unsigned first and asks for actual independent completion', async () => {
    const document = await renderArticle()
    const text = document.body.textContent!

    expect(text).toContain('נתונים בדויים')
    expect(text).toContain('אין צורך להוסיף חתימה')
    expect(text).toContain('בשני ניסיונות עצמאיים')
    expect(text).toContain('פרטי הניסיון הראשון אינם עוברים לשני')
    expect(text).toContain('בטופס ציבורי שאינו דורש התחברות')
    expect(text).toContain('חתימת בעל הטופס או עצם יצירת PDF אינן הוכחה')
    expect(text).toContain('פותחים את הקובץ שהתקבל')
    expect(text).toContain('תשובות ללא חתימה אינן מוגבלות במסלול החינמי')
  })

  it('preserves the existing query-owner, free-tool, software and registration exits', async () => {
    const document = await renderArticle()

    for (const href of [
      '/features/digital-signature',
      '/features/send-for-signature',
      '/tools/signature-maker',
      '/blog/digital-signature-software-comparison',
      '/blog/approved-vs-regular-digital-signature',
      '/register?ref=blog_digital_signature_for_lawyers',
    ]) {
      expect(document.querySelector(`a[href="${href}"]`), href).not.toBeNull()
    }
    expect(post.commercialCallout.to).toBe('/features/digital-signature')
    expect(post.cta.ref).toBe('blog_digital_signature_for_lawyers')
  })

  it('renders matching metadata and FAQ schema without the unsupported legal-document HowTo', async () => {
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
    expect(meta('description')).toBe(post.metaDescription)
    expect(meta('og:title')).toBe(document.title)
    expect(meta('twitter:title')).toBe(document.title)
    expect(meta('og:description')).toBe(post.metaDescription)
    expect(document.querySelectorAll('link[rel="canonical"]')).toHaveLength(1)
    expect(document.querySelector('link[rel="canonical"]')?.getAttribute('href'))
      .toBe('https://formy.co.il/blog/digital-signature-for-lawyers')
    expect(meta('robots') || '').not.toMatch(/noindex|none/)
    expect(article.headline).toBe(post.title)
    expect(article.description).toBe(post.metaDescription)
    expect(article.dateModified).toBe('2026-11-05')
    expect(faq.mainEntity).toEqual(visibleFaqs)
    expect(schemas.some(schema => schema['@type'] === 'HowTo')).toBe(false)
    expect(document.querySelector('#howto')).toBeNull()
  })

  it('does not reintroduce categorical suitability, identity or timing claims anywhere in the leaf', () => {
    const copy = JSON.stringify(post)
    for (const claim of [
      'חתימה אונליין בטופס מספיקה',
      'מתאימים היטב: הסכמי שכר טרחה',
      'PDF עם זהות החותם וחותמת זמן לכל הגשה',
      'מחייבת חתימה אלקטרונית מאושרת באמצעות כרטיס חכם',
      'מימים לדקות',
      'פחות מדקה',
      'עלות לחתימה בודדת שואפת לאפס',
      'שיעור ההשלמה עולה',
    ]) {
      expect(copy, claim).not.toContain(claim)
    }
    expect(post.howTo).toBeUndefined()
  })

  it('renders dated, bounded primary sources rather than a legal approval badge', async () => {
    const document = await renderArticle()
    const sources = document.querySelector('section[aria-labelledby="official-sources-heading"]')!

    expect(sources.textContent).toContain('05.11.2026')
    expect(sources.textContent).toContain('אינו אישור ל-Formy')
    for (const href of [
      'https://harhayeda.gov.il/success-stories/digital-signature/',
      'https://helpx.adobe.com/acrobat/desktop/e-sign-documents/manage-digital-signatures/validate-digital-sign.html',
    ]) {
      const link = sources.querySelector(`a[href="${href}"]`)
      expect(link).not.toBeNull()
      expect(link?.getAttribute('rel')).toContain('noopener')
    }
  })
})
