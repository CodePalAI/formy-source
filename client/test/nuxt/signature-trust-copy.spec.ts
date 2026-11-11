import { describe, expect, it, vi } from 'vitest'
import { computed, defineComponent, h, type PropType } from 'vue'
import { renderToString } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { createHead, renderSSRHead } from '@unhead/vue/server'
import SignaturePage from '../../pages/features/digital-signature.vue'

const route = vi.hoisted(() => ({
  path: '/features/digital-signature',
  params: { slug: 'digital-signature' },
}))

mockNuxtImport('useCurrentActor', () => () => ({
  isAuthenticated: computed(() => false),
  isLocalActorMode: computed(() => false),
}))
mockNuxtImport('useFeatureFlag', () => () => false)
mockNuxtImport('useRuntimeConfig', () => () => ({
  public: { appUrl: 'https://formy.co.il', appName: 'Formy', seo: { defaultLocale: 'he_IL' } },
}))
mockNuxtImport('useRoute', () => () => route)
mockNuxtImport('useHead', async () => (await import('@unhead/vue')).useHead)
mockNuxtImport('useSeoMeta', async () => (await import('@unhead/vue')).useSeoMeta)
vi.mock('~/composables/useSubdomainRedirect', () => ({
  useSubdomainRedirect: () => ({ shouldRedirect: () => false }),
}))

type LinkTarget = string | { name?: string; path?: string }
const LinkStub = defineComponent({
  props: { to: { type: [String, Object] as PropType<LinkTarget>, default: '' } },
  setup: (props, { slots }) => () => h('a', {
    href: typeof props.to === 'string' ? props.to : props.to.path || `/${props.to.name || ''}`,
  }, slots.default?.()),
})

interface Schema {
  '@type': string
  '@id'?: string
  totalTime?: string
  mainEntity?: { name: string; acceptedAnswer: { text: string } }[]
  itemListElement?: { name: string; description?: string; url?: string }[]
}

async function renderTrustPage() {
  route.path = '/features/digital-signature'
  const head = createHead()
  const html = await renderToString(SignaturePage, {
    global: { stubs: { NuxtLink: LinkStub, UIcon: true }, plugins: [head] },
  })
  const { headTags } = await renderSSRHead(head)
  const body = new DOMParser().parseFromString(html, 'text/html')
  const metadata = new DOMParser().parseFromString(`<html><head>${headTags}</head></html>`, 'text/html')
  const schemas: Schema[] = [...metadata.querySelectorAll('script[type="application/ld+json"]')]
    .map(script => JSON.parse(script.textContent || '{}'))
  return { body, metadata, schemas, allContent: `${body.body.textContent} ${headTags}` }
}

describe('signature trust copy matches the available evidence', () => {
  it('explains legal and identity limits rather than promising an outcome', async () => {
    const { body } = await renderTrustPage()
    const legal = body.querySelector('#legal')?.textContent
    expect(legal).toContain('אינה גורם מאשר')
    expect(legal).toContain('אינה מבטיחה קבילות')
    expect(legal).not.toContain('המידע המשפטי בעמוד זה נבדק')
    expect(body.body.textContent).toContain('גישה לתיבת האימייל')
    expect(body.body.textContent).toContain('לא זהות אזרחית')
    expect(body.body.textContent).toContain('לא חותמת זמן מאומתת של צד שלישי')
  })

  it('states the PDF certificate default and distinguishes the stored check from PKI', async () => {
    const { body } = await renderTrustPage()
    const content = body.body.textContent || ''
    expect(content).toContain('כברירת מחדל בטפסים חדשים')
    expect(content).toContain('אינה תעודה דיגיטלית מגורם מאשר')
    // /verify compares a chosen PDF's SHA-256 with the archived rendition; a match is a byte match, not PKI validation.
    expect(content).toContain('היא אינה אימות קריפטוגרפי של חתימה, של תעודה או של ביטול תעודה')
    expect(content).toContain('בדיקת עקביות של רשומות Formy, לא אימות עצמאי של חותם')
    expect(content).toContain('אינה תלויה בהפעלת עמודת ה-IP')
    expect(content).toContain('כתובת IP ודפדפן נשמרים עם כל חתימה, אבל אינם מזהים אדם')
    // Tamper-evident, never tamper-proof.
    expect(content).toContain('השרשרת חושפת מחיקה, שינוי או החלפת סדר של פעולה; היא לא מונעת שינוי')
    expect(content).not.toMatch(/tamper-proof|בלתי ניתן לשינוי|חסין שינויים/)
  })

  it('states the signed-retention exemption and does not promise erasure of every copy', async () => {
    const { body } = await renderTrustPage()
    const security = body.querySelector('#security')?.textContent || ''
    expect(security).toContain('אינה מוחקת הגשות חתומות')
    expect(security).toContain('מחיקה ידנית')
    expect(security).toContain('עותקים')
    expect(security).toContain('ספקי משנה')
    expect(security).toContain('אישור לעמידה')
  })

  it('distinguishes form PDFs from the local PNG-overlay utility', async () => {
    const { body, schemas, allContent } = await renderTrustPage()
    const question = 'אפשר להשתמש ב-Formy כדי לחתום על PDF קיים?'
    const faq = schemas.find(schema => schema['@type'] === 'FAQPage')?.mainEntity
      ?.find(item => item.name === question)?.acceptedAnswer.text

    expect(faq).toContain('PDF חדש מההגשה')
    expect(faq).toContain('כלי ה-PDF המקומי')
    expect(faq).toContain('מוסיף תמונת PNG לקובץ קיים בדפדפן')
    expect(faq).toContain('עותק מעודכן')
    expect(faq).toContain('אינו מאמת זהות, תעודה או חתימה קריפטוגרפית')
    expect(faq).toContain('אין הבטחה לשימור תוקפה של חתימה קריפטוגרפית קיימת')
    expect(body.body.textContent).toContain(faq)
    expect(allContent).not.toMatch(/Formy אינה עורכת(?: או מחתימה)? (?:את ה-PDF המקורי|(?:קובץ )?PDF קיים)/)
    expect(allContent).not.toContain('היא אינה מחתימה את קובץ ה-PDF המקורי')
    expect(faq).toContain('"טופס על גבי PDF מקורי"')
    expect(faq).toContain('קובץ מוצפן, קובץ שכבר נחתם דיגיטלית או PDF עם שדות טופס אינטראקטיביים נדחים')
    expect(body.querySelector('a[href="/blog/how-to-sign-a-pdf"]')?.parentElement?.textContent)
      .toContain('טופס על גבי PDF מקורי')
    expect(body.querySelector('a[href="/blog/how-to-sign-a-pdf#pdf-signer"]')).not.toBeNull()
    expect(body.querySelector('#fit')?.textContent).toContain('מוסיף תמונת PNG ל-PDF קיים בדפדפן')
  })

  it('presents Form 101 as an official PDF and guide, not online tax intake', async () => {
    const { body, schemas } = await renderTrustPage()
    const link = body.querySelector('#templates a[href="/templates/form-101"]')
    const description = link?.closest('li')?.querySelector('p')?.textContent
    const item = schemas.find(schema => schema['@id']?.endsWith('#signature-templates'))
      ?.itemListElement?.find(entry => entry.url === 'https://formy.co.il/templates/form-101')

    expect(link?.textContent?.trim()).toBe('טופס 101: PDF רשמי ומדריך')
    expect(description).toContain('קובץ PDF רשמי להורדה ומדריך למילוי')
    expect(description).toContain('לא תבנית לאיסוף פרטי מס מקוון ב-Formy')
    expect(item?.name).toBe(link?.textContent?.trim())
    expect(item?.description).toBe(description)
  })

  it('keeps visible copy and generated schema honest', async () => {
    const { body, metadata, schemas, allContent } = await renderTrustPage()
    const unsupportedPromises = [
      'קביל לפי חוק חתימה אלקטרונית',
      'תאימות לחוק הגנת הפרטיות ו-GDPR',
      'Formy עומדת בעקרונות',
      'תיעוד מלא',
      'חסינת שינוי',
      'אינה ניתנת לעריכה לאחר השמירה',
      'מספיקה לרוב ההתקשרויות',
      'חשבונית מס בשקלים',
      'ללא שימוש מסחרי',
      'גיבויים יומיים',
      'TLS 1.3',
      'AES-256',
    ]
    for (const promise of unsupportedPromises) {
      expect(allContent, promise).not.toContain(promise)
    }
    expect(body.querySelector('[dir="rtl"]')).not.toBeNull()
    expect(metadata.querySelectorAll('link[rel="canonical"]')).toHaveLength(1)
    expect(schemas.find(schema => schema['@type'] === 'HowTo')?.totalTime).toBeUndefined()
    const faqs = schemas.find(schema => schema['@type'] === 'FAQPage')?.mainEntity || []
    expect(faqs.length).toBeGreaterThan(0)
    for (const faq of faqs) {
      expect(body.body.textContent).toContain(faq.name)
      expect(body.body.textContent).toContain(faq.acceptedAnswer.text)
    }
    expect(body.querySelector('a[href="/features/send-for-signature"]')).not.toBeNull()
    expect(body.querySelector('a[href="/blog/how-to-sign-a-pdf"]')).not.toBeNull()
  })

  it('qualifies the repeated-collection workflow it took over from /solutions/digital-signature', async () => {
    // The solution page merged into #use-cases on 2026-11-05 and answers 301 to this page.
    const { body } = await renderTrustPage()
    const useCases = body.querySelector('#use-cases')?.textContent || ''
    expect(useCases).toContain('לקוחות, מעובדים או מספקים')
    expect(useCases).toContain('קישור ציבורי אינו רשימת נמענים')
    expect(body.body.textContent).toContain('בטופס ציבורי שאינו דורש התחברות')
    expect(body.body.textContent).toContain('כברירת מחדל בטפסים חדשים')
    expect(body.body.textContent).toContain('לא זהות אזרחית')
    expect(body.body.textContent).not.toContain('פחות נטישה')
    expect(body.body.textContent).not.toContain('דקות ספורות')
  })
})
