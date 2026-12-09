import { readFileSync, readdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { blogPosts } from '../../data/seo/blog-posts.js'

// Guard for the HowTo structured-data contract (SEO action-plan row 85).
//
// Procedural "how to fill / sign / apply" queries are a large slice of Formy's
// Hebrew demand ('איך למלא טופס 101', 'איך לחתום על PDF', 'איך מגישים בקשה
// לרישיון נשק', 'איך מגישים אבטלה'). Google retired the HowTo rich result in
// 2023, so the durable win is two-fold and must stay CONSISTENT across every
// surface that carries a how-to:
//   1. a VISIBLE numbered step list  → eligible for the step / list featured
//      snippet (and Google's policy that HowTo markup mirror visible content);
//   2. HowTo JSON-LD                  → parsed by AEO/GEO answer engines
//      (Perplexity, ChatGPT Search, Google AI Overviews, Gemini, voice).
//
// Surfaces under contract:
//   - Blog guides    — data/seo/blog-posts.js `howTo` + pages/blog/[slug].vue
//                      renders a visible #howto / #howto-step-N <ol>.
//   - Procedural feature pages — pages/features/*.vue, one HowTo (#howto) each;
//                      descriptive capability guides keep factual WebPage/FAQ markup.
//   - Template pages — pages/templates/[slug].vue, per-slug HowTo computeds
//                      aggregated into `activeHowTo` and rendered as ONE
//                      visible #howto section (so the steps are user-visible,
//                      not JSON-LD only).

const clientRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const read = (relativePath: string) => readFileSync(resolve(clientRoot, relativePath), 'utf8')

// schema.org ISO-8601 duration as used by these guides (hours and/or minutes).
const ISO_DURATION = /^PT(?:\d+H)?(?:\d+M)?$/

// Conceptual "what is X" explainer posts intentionally WITHOUT `howTo`. Their
// procedural sibling guide owns the HowTo, so forcing one here would be schema
// spam and would cannibalise the sibling. Documented so a future agent does not
// "fix" them blindly.
const INTENTIONAL_BLOG_HOWTO_EXCLUSIONS = new Set([
  'form-101-explained',
  'form-116-explained',
])

// These pages explain capability and receiver-dependent workflow boundaries,
// not a guaranteed setup recipe. Their mounted tests require matching visible FAQs.
// index.vue is the capability directory: a list of what the product does, with
// no procedure to mark up (test/unit/capability-directory.test.ts).
const INTENTIONAL_FEATURE_HOWTO_EXCLUSIONS = new Set([
  'hebrew-rtl-forms.vue',
  'index.vue',
  'zapier-make-integration.vue',
])

describe('HowTo contract — blog guides (data)', () => {
  const postsWithHowTo = blogPosts.filter((post) => post.howTo)

  it('keeps a substantial library of how-to guides', () => {
    // 39 since 2026-11-12: the form 501 post, which had a howTo, merged into
    // /templates/form-501, a template page without one
    // (docs/seo/decision-log/2026-11-12-official-forms-btl.md). 38 since
    // 2026-11-18: the form systems comparison, which had one, answers 301 to
    // /compare (docs/seo/decision-log/2026-11-18-compare-h1b-switching-pages.md).
    // 24 since 2026-11-26: fourteen posts with one merged into other pages or
    // retired (docs/seo/decision-log/2026-11-26-k-lane-merges-executed.md).
    expect(postsWithHowTo.length).toBeGreaterThanOrEqual(24)
  })

  it.each(postsWithHowTo.map((post) => [post.slug, post] as const))(
    'blog howTo "%s" has a valid, snippet-ready shape',
    (_slug, post) => {
      const howTo = post.howTo
      expect(typeof howTo.name).toBe('string')
      expect(howTo.name.trim().length).toBeGreaterThan(0)

      expect(Array.isArray(howTo.steps)).toBe(true)
      // A single-step "how-to" is not a procedure; require a real sequence.
      expect(howTo.steps.length).toBeGreaterThanOrEqual(2)

      for (const step of howTo.steps) {
        expect(typeof step.name).toBe('string')
        expect(step.name.trim().length).toBeGreaterThan(0)
        expect(typeof step.text).toBe('string')
        expect(step.text.trim().length).toBeGreaterThan(0)
      }

      if (howTo.totalTime != null) {
        expect(howTo.totalTime).toMatch(ISO_DURATION)
      }
    },
  )

  it('intentional explainer exclusions stay documented and excluded', () => {
    for (const slug of INTENTIONAL_BLOG_HOWTO_EXCLUSIONS) {
      const post = blogPosts.find((entry) => entry.slug === slug)
      expect(post, `expected explainer post "${slug}" to exist`).toBeTruthy()
      expect(post?.howTo, `explainer "${slug}" must stay howTo-free`).toBeFalsy()
    }
  })
})

describe('HowTo contract — blog template renders visible steps', () => {
  const blogTemplate = read('pages/blog/[slug].vue')

  it('renders a visible #howto section with numbered step anchors', () => {
    expect(blogTemplate).toMatch(/id="howto"/)
    expect(blogTemplate).toContain('howto-step-')
    expect(blogTemplate).toMatch(/post\.howTo\?\.steps\?\.length/)
  })

  it('emits exactly one HowTo JSON-LD block (no duplicate @id)', () => {
    expect((blogTemplate.match(/blog-post-howto-jsonld/g) || []).length).toBe(1)
  })
})

describe('HowTo contract — feature pages', () => {
  const featuresDir = resolve(clientRoot, 'pages/features')
  const featureFiles = readdirSync(featuresDir)
    .filter((fileName) => fileName.endsWith('.vue'))
    .sort()

  it('enumerates the feature pages', () => {
    expect(featureFiles.length).toBeGreaterThanOrEqual(10)
  })

  it.each(featureFiles.filter(fileName => !INTENTIONAL_FEATURE_HOWTO_EXCLUSIONS.has(fileName)))(
    'procedural feature page %s emits one HowTo anchored at #howto',
    (fileName) => {
      const src = readFileSync(resolve(featuresDir, fileName), 'utf8')
      // 'HowTo' with a closing quote does not match 'HowToStep'/'HowToTool'.
      const howToCount = (src.match(/['"]@type['"]\s*:\s*['"]HowTo['"]/g) || []).length
      expect(howToCount).toBe(1)
      expect(src).toMatch(/#howto/)
    },
  )

  it.each([...INTENTIONAL_FEATURE_HOWTO_EXCLUSIONS])(
    'descriptive feature page %s keeps factual page and FAQ schemas without a procedure claim',
    (fileName) => {
      const src = readFileSync(resolve(featuresDir, fileName), 'utf8')
      expect(src).not.toMatch(/['"]@type['"]\s*:\s*['"]HowTo['"]/)
      for (const type of ['WebPage', 'FAQPage']) {
        expect(src.match(new RegExp(`['"]@type['"]\\s*:\\s*['"]${type}['"]`, 'g'))).toHaveLength(1)
      }
    },
  )
})

describe('HowTo contract — template pages', () => {
  const templateSource = read('pages/templates/[slug].vue')

  const declaredHowTos = [
    ...templateSource.matchAll(/const ([a-zA-Z0-9]+HowToJsonLd) = computed/g),
  ].map((match) => match[1])

  // The per-slug list is baseActiveHowTo's; activeHowTo puts the page file's
  // howto on top of it, and the visible #howto steps render from activeHowTo.
  const activeStart = templateSource.indexOf('const baseActiveHowTo = computed')
  const activeEnd = activeStart === -1 ? -1 : templateSource.indexOf('].map((howToRef)', activeStart)
  const activeHowToBlock =
    activeStart !== -1 && activeEnd !== -1 ? templateSource.slice(activeStart, activeEnd) : ''
  const referencedHowTos = new Set(
    [...activeHowToBlock.matchAll(/([a-zA-Z0-9]+HowToJsonLd)/g)].map((match) => match[1]),
  )
  const shownStart = templateSource.indexOf('const activeHowTo = computed')
  const shownHowToSource =
    shownStart === -1 ? '' : templateSource.slice(shownStart, templateSource.indexOf('\n\n', shownStart))

  it('declares many per-slug HowTo computeds', () => {
    // 34 since 2026-11-26, when the US-only templates and their HowTos retired.
    expect(declaredHowTos.length).toBeGreaterThanOrEqual(34)
  })

  it('aggregates EVERY per-slug HowTo into activeHowTo (so its steps render visibly)', () => {
    // Root-cause guard: a NEW template HowTo computed that is never added to the
    // activeHowTo aggregator would emit JSON-LD with no matching visible steps —
    // exactly the inconsistency this row fixed. Fail loudly if that drifts.
    const missing = declaredHowTos.filter((name) => !referencedHowTos.has(name))
    expect(missing).toEqual([])
    expect(shownHowToSource).toContain('baseActiveHowTo.value')
  })

  it('renders exactly one visible #howto section sourced from activeHowTo', () => {
    expect((templateSource.match(/id="howto"/g) || []).length).toBe(1)
    expect(templateSource).toContain('howto-step-')
    expect(templateSource).toMatch(/v-for="\(howToStep, howToIndex\) in activeHowTo\.step"/)
  })
})
