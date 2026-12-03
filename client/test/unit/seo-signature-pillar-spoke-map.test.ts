import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

import { getBlogPost } from '../../data/seo/blog-posts.js'
import keywordMap from '../../data/seo/keyword-map.json'
import { LEGACY_MARKETING_REDIRECTS } from '../../lib/seo/internal-ref.js'

// Digital-signature pillar-spoke internal-link map (SEO plan 2026-06-28, row 16).
//
// These guards enforce editorial ownership and useful navigation, not Google
// rankings or a diagnosis of cannibalization. Shared vocabulary alone does not
// establish that distinct form, sending, mobile and free-tool jobs should merge.
//
// Pillar = the capability feature page (head-term owner). The educational
// content pillar is intentionally distinct (documented in keyword-map.json):
//   /blog/digital-signature-complete-guide = educational content pillar
// /solutions/digital-signature, the remote/collect workflow, merged into the
// pillar's #use-cases on 2026-11-05 and answers 301 there.
const PILLAR = '/features/digital-signature'
const HEAD_TERMS = ['חתימה דיגיטלית', 'חתימה אלקטרונית']

// Each named spoke: a representative head-of-intent keyword and its single
// canonical owner URL. `kind` selects how the up-link to the pillar is verified.
const SPOKES: { intent: string; keyword: string; owner: string; kind: 'blog' | 'page' }[] = [
  { intent: 'free', keyword: 'חתימה דיגיטלית חינם', owner: '/blog/free-digital-signature', kind: 'blog' },
  { intent: 'mobile', keyword: 'חתימה דיגיטלית בנייד', owner: '/blog/mobile-digital-signature', kind: 'blog' },
  { intent: 'pdf', keyword: 'חתימה על PDF', owner: '/blog/how-to-sign-a-pdf', kind: 'blog' },
  { intent: 'word', keyword: 'חתימה בוורד', owner: '/blog/how-to-sign-in-word', kind: 'blog' },
  { intent: 'lawyers', keyword: 'חתימה דיגיטלית לעורכי דין', owner: '/blog/digital-signature-for-lawyers', kind: 'blog' },
  { intent: 'stamp', keyword: 'יצירת חותמת דיגיטלית', owner: '/blog/digital-stamp-guide', kind: 'blog' },
  { intent: 'verify', keyword: 'בדיקת חתימה דיגיטלית', owner: '/tools/signature-verification', kind: 'page' },
  { intent: 'sending', keyword: 'שליחת מסמך לחתימה', owner: '/features/send-for-signature', kind: 'page' },
]

const targetsByKeyword = new Map<string, Set<string>>()
for (const cluster of keywordMap.clusters) {
  for (const entry of cluster.keywords ?? []) {
    const keyword = entry.keyword.trim()
    if (!targetsByKeyword.has(keyword)) targetsByKeyword.set(keyword, new Set())
    targetsByKeyword.get(keyword)!.add(entry.target)
  }
}

const readSrc = (relative: string): string => readFileSync(new URL(relative, import.meta.url), 'utf8')
const featureSrc = readSrc('../../pages/features/digital-signature.vue')
const stampToolSrc = readSrc('../../components/tools/StampMaker.vue')
const verificationSrc = readSrc('../../pages/tools/signature-verification.vue')
const senderSrc = readSrc('../../pages/features/send-for-signature.vue')

describe('digital-signature pillar-spoke map', () => {
  it('declares the feature page as the cluster pillar (primaryTarget)', () => {
    const cluster = keywordMap.clusters.find((c) => c.id === 'digital-signature')
    expect(cluster, 'digital-signature cluster must exist').toBeDefined()
    expect(cluster!.primaryTarget).toBe(PILLAR)
    // The map must be documented inline so future editors keep the single-owner rule.
    expect((cluster!.note ?? '').length).toBeGreaterThan(200)
  })

  it('points every head term at the pillar (and nowhere else)', () => {
    for (const term of HEAD_TERMS) {
      const targets = targetsByKeyword.get(term)
      expect(targets, `head term "${term}" missing from keyword map`).toBeDefined()
      expect([...(targets ?? [])]).toEqual([PILLAR])
    }
  })

  it('assigns each spoke sub-intent to exactly one editorial owner', () => {
    const offenders: string[] = []
    for (const spoke of SPOKES) {
      const targets = targetsByKeyword.get(spoke.keyword)
      if (!targets) {
        offenders.push(`${spoke.intent}: representative keyword "${spoke.keyword}" missing`)
        continue
      }
      const list = [...targets]
      if (list.length !== 1 || list[0] !== spoke.owner) {
        offenders.push(`${spoke.intent}: "${spoke.keyword}" -> ${list.join(' | ')} (expected ${spoke.owner})`)
      }
    }
    expect(offenders, `spoke ownership drift:\n${offenders.join('\n')}`).toEqual([])
  })

  it('keeps every spoke owner distinct from the pillar (well-formed hub-and-spoke)', () => {
    for (const spoke of SPOKES) {
      expect(spoke.owner, `${spoke.intent} spoke must not collapse into the pillar`).not.toBe(PILLAR)
    }
    const owners = SPOKES.map((s) => s.owner)
    expect(new Set(owners).size, 'each named spoke must have its own owner page').toBe(owners.length)
  })

  it('links the pillar DOWN to every spoke owner', () => {
    const missing = SPOKES.filter((spoke) => !featureSrc.includes(spoke.owner)).map((s) => `${s.intent} (${s.owner})`)
    expect(missing, `pillar /features/digital-signature is missing down-links to:\n${missing.join('\n')}`).toEqual([])
  })

  it('links every spoke UP to the pillar', () => {
    const missing: string[] = []
    for (const spoke of SPOKES) {
      let linksUp = false
      if (spoke.kind === 'blog') {
        const slug = spoke.owner.replace('/blog/', '')
        const post = getBlogPost(slug)
        linksUp = Boolean(post) && (post.relatedLinks ?? []).some((link: { to?: string }) => link.to === PILLAR)
      } else if (spoke.owner === '/tools/signature-verification') {
        linksUp = verificationSrc.includes(PILLAR)
      } else if (spoke.owner === '/features/send-for-signature') {
        linksUp = senderSrc.includes(PILLAR)
      }
      if (!linksUp) missing.push(`${spoke.intent} (${spoke.owner})`)
    }
    expect(missing, `these spokes do not link up to the pillar:\n${missing.join('\n')}`).toEqual([])
  })

  it('keeps singular and plural sending separate from repeat collection and procurement', () => {
    for (const keyword of ['שליחת מסמך לחתימה', 'שליחת מסמכים לחתימה']) {
      expect([...(targetsByKeyword.get(keyword) ?? [])]).toEqual(['/features/send-for-signature'])
    }
    // Repeat collection is the pillar's #use-cases since /solutions/digital-signature merged into it.
    for (const keyword of ['איסוף חתימות אונליין', 'חתימה דיגיטלית מרחוק']) {
      expect([...(targetsByKeyword.get(keyword) ?? [])]).toEqual([PILLAR])
    }
    expect(featureSrc).toContain('id="use-cases"')
    expect(featureSrc).toContain('<a href="#use-cases"')
    expect([...(targetsByKeyword.get('מערכת חתימה דיגיטלית') ?? [])]).toEqual(['/blog/digital-signature-software-israel'])
    expect(featureSrc).toContain('/blog/digital-signature-software-israel')
    expect(featureSrc).toContain('/features/send-for-signature')
  })

  it('preserves helpful mobile/free/PDF content and its existing commercial handoff', () => {
    const mobile = getBlogPost('mobile-digital-signature')
    expect(mobile.metaTitle).toContain('חתימה דיגיטלית בנייד')
    expect(JSON.stringify(mobile.sections)).toContain('אנדרואיד')
    expect(JSON.stringify(mobile.sections)).toContain('אייפון')
    expect(mobile.commercialCallout.to).toBe(PILLAR)
    for (const slug of ['free-digital-signature', 'how-to-sign-a-pdf']) {
      expect(getBlogPost(slug)).toBeTruthy()
      expect(featureSrc).toContain(`/blog/${slug}`)
    }
    expect(featureSrc).toContain('/tools/signature-maker')
  })

  it('uses the real company-stamp controls for its free PNG demonstration', () => {
    const stamp = getBlogPost('digital-stamp-guide')
    const steps = stamp.howTo.steps.map(step => step.text).join(' ')
    for (const label of ['חברה בע״מ', 'טקסט עליון', 'טקסט מרכזי', 'טקסט תחתון', 'הורדה כ-PNG שקוף']) {
      expect(stampToolSrc, label).toContain(label)
      expect(steps, label).toContain(label)
    }
    expect(stamp.interactiveTool).toBe('stamp-maker')
    expect(stamp.howTo.estimatedCost).toBe('0')
    expect(steps).toContain('אין צורך בהרשמה')
    expect(steps).toContain('אינם מועברים לטופס אחר')

    const faq = stamp.faqs.find(item => item.question === 'איך יוצרים חותמת דיגיטלית לעסק?')
    expect(faq?.answer).toContain('תמונה בלבד')
    expect(faq?.answer).toContain('ללא העלאת לוגו')
  })

  it('links the stamp-versus-signing explanation to the existing sending guide without replacing its CTA', () => {
    const stamp = getBlogPost('digital-stamp-guide')
    const comparison = stamp.sections.find(section => section.heading.startsWith('חותמת מול חתימה'))
    expect(comparison?.paragraphs).toContainEqual(expect.arrayContaining([
      { text: 'שליחת טופס לחתימת לקוח', to: '/features/send-for-signature' },
    ]))
    expect(JSON.stringify(comparison)).toContain('אינה מעבירה את תמונת החותמת או את פרטיה לטופס')
    // The generator comes first (helpful content verdict, 2026-11-05): no callout above it, and
    // the next step for a stamp on a PDF is the PDF guide rather than a service-request upsell.
    expect(stamp.commercialCallout).toBeUndefined()
    expect(JSON.stringify(stamp.sections)).toContain('"to":"/blog/how-to-sign-a-pdf"')
    expect(stamp.cta.ref).toBe('blog_digital_stamp_guide')
  })

  it('distinguishes a completed form submission from an image download in the visible signing walkthrough', () => {
    const workflow = featureSrc.match(/const workflowSteps = \[([\s\S]*?)\n\]/)?.[1] ?? ''
    expect(workflow).toContain('פרסמו את הטופס ושתפו קישור')
    expect(workflow).toContain('במסך "הטפסים שלי" בדקו את ההגשה')
    expect(workflow).toContain('אינן הגשה חתומה')
    expect(featureSrc).toContain('קובץ גרפי, לא בקשת חתימה מלקוח')
    expect(featureSrc).toContain('v-for="(step, index) in workflowSteps"')
    expect(featureSrc).toContain('step: workflowSteps.map(')
  })

  it('preserves the completed signature and PDF redirect destinations', () => {
    expect(LEGACY_MARKETING_REDIRECTS['/blog/how-to-digitally-sign-pdf-document']).toBe('/blog/how-to-sign-a-pdf')
    expect(LEGACY_MARKETING_REDIRECTS['/blog/digital-signature-on-document']).toBe('/blog/digital-signature-complete-guide')
    expect(LEGACY_MARKETING_REDIRECTS['/solutions/digital-signature-for-business']).toBe(PILLAR)
    // The stamp maker merged into the guide that embeds the same generator (helpful content audit, 2026-11-05).
    expect(LEGACY_MARKETING_REDIRECTS['/tools/stamp-maker']).toBe('/blog/digital-stamp-guide')
    // The recurring-collection solution merged into the pillar's #use-cases (helpful content audit, 2026-11-05).
    expect(LEGACY_MARKETING_REDIRECTS['/solutions/digital-signature']).toBe(PILLAR)
    expect(featureSrc).not.toContain('/solutions/digital-signature')
    for (const path of [PILLAR, '/blog/mobile-digital-signature', '/features/send-for-signature', '/blog/digital-stamp-guide']) {
      expect(LEGACY_MARKETING_REDIRECTS).not.toHaveProperty(path)
    }
  })
})
