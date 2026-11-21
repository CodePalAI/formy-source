import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  DESKTOP_DESCRIPTION_BUDGET,
  MOBILE_DESCRIPTION_FRONTLOAD_WINDOW,
  MOBILE_TITLE_FRONTLOAD_WINDOW,
  auditDescription,
  auditMobileDescription,
  auditTitle,
  auditTitleKeywordFrontload,
  isKeywordFrontLoaded,
} from '../../lib/seo/serp-appearance.js'
import { solutionPages } from '../../data/seo/solution-pages.js'
import heMessages from '../../i18n/lang/he.json'
import { ownTemplateContentHe } from '../support/template-content.js'

/**
 * Mobile-first snippet contract (Row 87).
 *
 * GSC Devices on this property shows mobile CTR running ~2x desktop, and the
 * high-intent money queries (טופס 101 להדפסה, חתימה דיגיטלית, יצירת טופס חכם)
 * are overwhelmingly mobile. On a phone the title link is narrower and the
 * searcher decides on the first glance, so the lever fully in our control is
 * FRONT-LOADING the primary keyword: keep it inside the opening window so
 * truncation only ever clips the tail and the query-matching keyword is always
 * visible.
 *
 * Two halves, both source-read so a regression fails CI deterministically:
 *   1. the pure audit functions (the contract), and
 *   2. the live top money pages actually obeying it (title keyword <=40 chars,
 *      description hook <=120 chars, description <=160 desktop budget), plus
 *      48px tap-target CTAs above the fold.
 */

const read = (relativePath: string) => readFileSync(resolve(__dirname, relativePath), 'utf8')

describe('mobile title keyword front-load audit', () => {
  it('passes a title whose keyword leads', () => {
    expect(
      auditTitleKeywordFrontload('טופס 101 להדפסה 2026 - PDF רשמי להורדה חינם', 'טופס 101 להדפסה'),
    ).toEqual([])
  })

  it('flags a title whose keyword is pushed past the 40-char window', () => {
    const buried = 'בונים אונליין בחינם בלי קוד ובלי התקנה את טופס 101 להדפסה'
    const problems = auditTitleKeywordFrontload(buried, 'טופס 101 להדפסה')
    expect(problems).toHaveLength(1)
    expect(problems[0]).toContain('not front-loaded')
    expect(problems[0]).toContain(`first ${MOBILE_TITLE_FRONTLOAD_WINDOW}`)
  })

  it('flags an empty title and a missing keyword distinctly', () => {
    expect(auditTitleKeywordFrontload('', 'x')).toEqual(['empty title'])
    expect(auditTitleKeywordFrontload('כותרת כלשהי', '')).toEqual([
      'no keyword supplied to the front-load audit',
    ])
  })

  it('tolerates bidi marks and incidental whitespace when matching', () => {
    expect(isKeywordFrontLoaded('\u200fחתימה  דיגיטלית\u200e בעברית', 'חתימה דיגיטלית', 40)).toBe(true)
  })
})

describe('mobile description front-load audit', () => {
  it('passes when the keyword/hook is within the first 120 chars', () => {
    expect(
      auditMobileDescription('חתימה דיגיטלית בעברית: שולחים קישור והלקוח חותם מהנייד.', 'חתימה דיגיטלית'),
    ).toEqual([])
  })

  it('flags when the keyword only appears after the mobile fold', () => {
    const late = `${'דבר אחר '.repeat(20)}חתימה דיגיטלית`
    const problems = auditMobileDescription(late, 'חתימה דיגיטלית')
    expect(problems).toHaveLength(1)
    expect(problems[0]).toContain(`first ${MOBILE_DESCRIPTION_FRONTLOAD_WINDOW}`)
  })

  it('flags an empty description', () => {
    expect(auditMobileDescription('', 'x')).toEqual(['empty description'])
  })
})

// ── Live top money pages (GSC 28d, by impressions) ──────────────────────────
// Extract the rendered meta straight from the source so the guard tracks the
// real page, not a copy that can drift.
const extractVueMeta = (src: string) => {
  const title = src.match(/const seoTitle = computed\(\(\) => `([\s\S]*?)`\)/)
  const description = src.match(/const seoDescription = computed\(\(\) => `([\s\S]*?)`\)/)
  const resolveAppName = (m: RegExpMatchArray | null) =>
    m ? m[1].replace(/\$\{appName\.value\}/g, 'Formy') : ''
  return { title: resolveAppName(title), description: resolveAppName(description) }
}

const solutionBySlug = (slug: string) => {
  const page = (solutionPages as any[]).find((p) => p.slug === slug)
  return { title: page?.metaTitle ?? '', description: page?.metaDescription ?? '' }
}

const dsFeature = extractVueMeta(read('../../pages/features/digital-signature.vue'))
const aiFeature = extractVueMeta(read('../../pages/features/ai-form-builder.vue'))
const form101 = {
  title: ownTemplateContentHe['form-101'].seo_title ?? '',
  description: ownTemplateContentHe['form-101'].seo_description ?? '',
}

const MONEY_PAGES = [
  {
    id: '/pricing',
    title: `${heMessages.pricing.seo_title} | Formy`,
    description: heMessages.pricing.seo_description,
    titleKeyword: 'מחירים',
    descKeyword: 'מסמכים חתומים',
  },
  { id: '/features/digital-signature', ...dsFeature, titleKeyword: 'חתימה דיגיטלית', descKeyword: 'חתימה דיגיטלית' },
  { id: '/features/ai-form-builder', ...aiFeature, titleKeyword: 'יצירת טופס חכם', descKeyword: 'יצירת טופס חכם' },
  { id: '/templates/form-101', ...form101, titleKeyword: 'טופס 101 להדפסה', descKeyword: 'טופס 101 להדפסה' },
  { id: '/solutions/digital-forms', ...solutionBySlug('digital-forms'), titleKeyword: 'טפסים דיגיטליים', descKeyword: 'טופס דיגיטלי' },
]

describe('top money pages — mobile-first snippet contract', () => {
  it('successfully extracted a non-empty title + description for every money page', () => {
    for (const page of MONEY_PAGES) {
      expect(page.title, `${page.id} title`).toBeTruthy()
      expect(page.description, `${page.id} description`).toBeTruthy()
    }
  })

  it('front-loads the primary keyword in the first 40 chars of the title', () => {
    const broken: string[] = []
    for (const page of MONEY_PAGES) {
      const problems = auditTitleKeywordFrontload(page.title, page.titleKeyword)
      if (problems.length) broken.push(`${page.id}: ${problems.join('; ')} ("${page.title}")`)
    }
    expect(broken).toEqual([])
  })

  it('front-loads the value hook in the first 120 chars of the description', () => {
    const broken: string[] = []
    for (const page of MONEY_PAGES) {
      const problems = auditMobileDescription(page.description, page.descKeyword)
      if (problems.length) broken.push(`${page.id}: ${problems.join('; ')}`)
    }
    expect(broken).toEqual([])
  })

  it('keeps every money-page description within the desktop budget (no truncated hook)', () => {
    const broken: string[] = []
    for (const page of MONEY_PAGES) {
      const problems = auditDescription(page.description)
      if (problems.length) broken.push(`${page.id}: ${problems.join('; ')}`)
    }
    expect(broken).toEqual([])
  })

  it('keeps every money-page title structurally clean (Hebrew-led, brand terminal)', () => {
    const broken: string[] = []
    for (const page of MONEY_PAGES) {
      const problems = auditTitle(page.title)
      if (problems.length) broken.push(`${page.id}: ${problems.join('; ')}`)
    }
    expect(broken).toEqual([])
  })

  it('exercises a real, non-trivial money-page population', () => {
    expect(MONEY_PAGES.length).toBeGreaterThanOrEqual(5)
    expect(DESKTOP_DESCRIPTION_BUDGET).toBe(160)
  })
})

describe('/features/digital-signature — form-signature capability metadata', () => {
  it('leads with the commercial online-signature intent without promising a signed original PDF', () => {
    expect(dsFeature.title).toContain('חתימה דיגיטלית')
    // Commercial head-term owner (docs/seo/growth-2026-10/owner-map-signature.md).
    expect(dsFeature.title).toContain('חתימה דיגיטלית אונליין')
    // The 2026-11-05 helpful content verdict: the document queries ("חתימה דיגיטלית על מסמכים",
    // "חתימת מסמכים דיגיטלית") ask to sign a document, so the title names documents and forms.
    expect(dsFeature.title).toContain('על מסמכים וטפסים')
    expect(dsFeature.description).toContain('טופס חתימה דיגיטלי')
    expect(dsFeature.description).toContain('PDF מההגשה')
    // A concrete allowance rather than a 'free to start' slogan (positioning-and-claims.md).
    expect(dsFeature.description).toContain('ב-Free: 5 מסמכים חתומים בחודש')
    expect(dsFeature.description).not.toContain('מתחילים בחינם')
    for (const copy of [dsFeature.title, dsFeature.description]) {
      expect(copy).not.toContain('חוזה אונליין')
      expect(copy).not.toContain('PDF חתום')
      expect(copy).not.toContain('החתמת מסמכים מרחוק')
    }
  })
})

describe('top money pages — tap-friendly CTAs (>=48px) above the fold', () => {
  const templateSlugPage = read('../../pages/templates/[slug].vue')
  const digitalSignaturePage = read('../../pages/features/digital-signature.vue')
  const aiFormBuilderPage = read('../../pages/features/ai-form-builder.vue')

  it('sizes the template gov hero CTAs (form-101 etc.) to a 48px tap target', () => {
    const heroCtas = templateSlugPage.match(/class="w-full justify-center sm:w-auto min-h-12"/g) || []
    expect(heroCtas.length).toBeGreaterThanOrEqual(2)
  })

  it('sizes the template preview-card CTAs to a 48px tap target', () => {
    // 2 gov hero + 4 preview-card block buttons all carry the 48px floor.
    const tapped = templateSlugPage.match(/min-h-12/g) || []
    expect(tapped.length).toBeGreaterThanOrEqual(6)
  })

  it('keeps the feature hero CTAs at the 48px tap-target standard', () => {
    expect(digitalSignaturePage).toContain('min-h-12')
    expect(aiFormBuilderPage).toContain('min-h-12')
  })
})

describe('feature surface — no meta description overflows the desktop budget', () => {
  // Every feature page renders its own curated seoDescription. A description
  // over 160 chars is truncated by Google mid-sentence, dropping the value hook
  // that earns the click — the exact leak Row 87 found on 4 feature pages
  // (digital-signature 168, send-for-signature 185, qr-code-forms 165,
  // hebrew-rtl-forms 162). This guard keeps the whole feature surface inside the
  // budget so a future copy edit can't silently reintroduce it.
  const featuresDir = resolve(__dirname, '../../pages/features')
  const featurePages = readdirSync(featuresDir).filter((file) => file.endsWith('.vue') && file !== 'index.vue')

  const descriptions = featurePages
    .map((file) => ({ file, ...extractVueMeta(readFileSync(resolve(featuresDir, file), 'utf8')) }))
    .filter((entry) => entry.description)

  it('audits a meaningful population of feature pages', () => {
    expect(descriptions.length).toBeGreaterThan(20)
  })

  it('keeps every feature seoDescription within the desktop budget', () => {
    const broken: string[] = []
    for (const entry of descriptions) {
      const problems = auditDescription(entry.description)
      if (problems.length) broken.push(`${entry.file}: ${problems.join('; ')}`)
    }
    expect(broken).toEqual([])
  })
})

// The hub pages the live scan of 20 Nov 2026 found over the budget: /developers 166, /integrations 164 (its generated
// description is checked in integrations-directory.test.ts) and /templates 163. The nightly sitemap smoke caps every
// page it reads.
describe('hub pages — descriptions within the desktop budget', () => {
  const developers = read('../../pages/developers/index.vue')
    .match(/const seoDescription = '((?:[^'\\]|\\.)*)'/)?.[1].replace(/\\'/g, "'") ?? ''
  const templates = read('../../pages/templates/index.vue')
    .match(/description: \(\) => catalogUnavailable\.value \? '[^']*' : '([^']*)'/)?.[1] ?? ''

  it.each([['/developers', developers], ['/templates', templates]])('keeps %s within 160 characters', (page, description) => {
    expect(description, page).toBeTruthy()
    expect(auditDescription(description), page).toEqual([])
  })
})
