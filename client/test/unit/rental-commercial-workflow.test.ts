import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { getTemplatePageFallback } from '../support/template-content.js'
import { getBlogPost } from '../../data/seo/blog-posts.js'
import { getSolutionPage } from '../../data/seo/solution-pages.js'
import { getYmylPage } from '../../data/seo/ymyl-sources.js'

const guide = getBlogPost('rental-agreement-guide')
const solution = getSolutionPage('real-estate-forms')
const template = getTemplatePageFallback('rental-agreement-form-template')
const howToText = guide.howTo.steps.map(step => step.text).join(' ')

describe('rental guide commercial workflow boundaries', () => {
  it('preserves the free download intent and existing author handoff', () => {
    expect(guide.interactiveTool).toBe('rental-extension-appendix')
    expect(guide.metaTitle).toContain('Word ו-PDF להורדה')
    expect(guide.metaDescription).toContain('בחינם ובלי הרשמה')
    expect(guide.intro).toContain('הכול רץ בדפדפן שלכם')
    expect(guide.author).toBe('tomer-gal')
    expect(guide.cta.ref).toBe('blog_rental_agreement_guide')
    expect(guide.commercialCallout.text).toContain('בלי הרשמה')
  })

  it('sends landlords to the landlord hub without promising a ready document bundle', () => {
    expect(guide.commercialCallout.to).toBe('/templates/industries/real_estate_forms')
    expect(guide.commercialCallout.text).toContain('לא חבילת מסמכים מוכנה')
    expect(guide.commercialCallout.text).not.toContain('מרכז את כולם בתהליך חתימה אחד')
    expect(solution.workflow.title).toBe('איך מתחילים במשרד תיווך')
    expect(solution.sections.some(section => section.title === 'המסמכים שמשרד תיווך מחתים עליהם')).toBe(true)
    for (const link of solution.relatedFeatureLinks) {
      expect(link.to).toMatch(/^\/features\/[a-z-]+$/)
      expect(existsSync(fileURLToPath(new URL(`../../pages${link.to}.vue`, import.meta.url)))).toBe(true)
    }
  })

  it('keeps the brokerage page to the documents an office collects, and sends landlords to the rental guide', () => {
    // A broker may not draft legal documents for the deal (Brokers Law s. 12), so the
    // brokerage page neither hosts a landlord workflow nor links the lease template.
    expect(solution.sections.some(section => section.title.includes('שכירות'))).toBe(false)
    expect(solution.templateLinks.map(link => link.to)).not.toContain('/templates/rental-agreement-form-template')
    expect(solution.guideLinks.map(link => link.to)).toEqual(['/guides/apartment-rental'])
    const boundary = solution.sections.find(section => section.title === 'מה Formy לא מחליף בעסקת נדל״ן')
    expect(boundary.body).toContain('סעיף 12')
    expect(boundary.bullets.join(' ')).toContain('לא חוזה, לא זיכרון דברים ולא הצעה לרכישה')
    const registry = getYmylPage('/solutions/real-estate-forms')
    expect(registry.status).toBe('checked')
    const linked = solution.sections.flatMap(section => (section.sources || []).map(source => source.url))
    expect(new Set(linked)).toEqual(new Set(registry.sources.map(source => source.url)))
  })

  it('distinguishes a legitimate landlord signature from the tenant personal-link action', () => {
    expect(howToText).toContain('חתימת המשכיר אינה אישור של השוכר')
    expect(howToText).toContain('שדה האימייל')
    expect(howToText).toContain('פעולת חתימה')
    expect(howToText).toMatch(/קישור ה?אישי/)
    expect(howToText).toMatch(/מנהל נכס.*אינו חותם במקום/)
    expect(howToText).toContain('שני שדות חתימה רגילים אינם')
    expect(guide.howTo.description).toContain('אינה מגיעה עם סבב חתימות מוגדר מראש')
    expect(guide.howTo).not.toHaveProperty('totalTime')
    expect(guide.howTo).not.toHaveProperty('estimatedCost')
  })

  it('states the certificate default and requires checking two fresh tenancy records', () => {
    expect(howToText).toContain('מופעלת כברירת מחדל בטפסים חדשים')
    expect(howToText).toContain('לאחר השלמת הסבב')
    expect(howToText).toContain('מזהה שכירות')
    expect(howToText).toContain('מילוי חדש ונקי')
    const configuration = guide.sections.find(section => section.heading.startsWith('עבודה חוזרת:'))
    expect(configuration.paragraphs.join(' ')).toContain('כל החתימות נאספות בהמשך דורש בדיקה נפרדת')
    expect(howToText).toContain('אין כאן חידוש או תזכורת אוטומטיים')
  })

  it('keeps occasional and unsigned work free without changing the public template', () => {
    const pricing = guide.faqs.find(faq => faq.question.includes('מחייבת מסלול בתשלום'))
    expect(pricing.answer).toContain('5 מסמכים חתומים בחודש קלנדרי')
    expect(pricing.answer).toContain('תגובות ללא חתימה ללא הגבלה')
    expect(pricing.answer).toContain('מסמך אחד נספר פעם אחת')
    expect(pricing.answer).toContain('מאשר או נמען עותק')
    const signatures = template.structure.properties.filter(field => field.type === 'signature')
    expect(signatures.map(field => field.id)).toEqual([
      'rental-agreement-landlord-signature',
      'rental-agreement-tenant-signature',
    ])
    expect(signatures.every(field => field.required === false)).toBe(true)
    expect(template.structure.signing_flow_enabled).not.toBe(true)
  })
})
