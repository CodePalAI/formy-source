import { readFileSync, readdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { STATIC_MARKETING_SITEMAP_ENTRIES } from '../../lib/seo/indexability-contract.js'

// Guard for the /tools/* structured-data contract (SEO action-plan row 60).
//
// Every standalone tool page must emit a consistent JSON-LD stack so the pages
// stay eligible for the Software App rich result and for AEO/GEO answer engines
// (Perplexity, ChatGPT Search, Google AI Overviews) that parse this markup:
//   - WebApplication (#app)  — name + offers.price 0 ILS + applicationCategory
//                              + operatingSystem  → Software App rich result
//   - HowTo (#howto)         — usage steps for answer-engine / voice extraction
//                              (the tax credit calculator marks up the claim
//                              steps its page shows instead)
//   - FAQPage (#faq)         — Q&A linked to the global #website entity
//   - WebPage (#webpage)     — wired into the @id graph, mainEntity → #app
// plus exactly one <h1> and a canonical via useOpnSeoMeta. Enumerated straight
// from the directory so any NEW tool page is automatically held to the contract.

const clientRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const toolsDir = resolve(clientRoot, 'pages/tools')
const readToolPage = (fileName: string) => readFileSync(resolve(toolsDir, fileName), 'utf8')

const toolPageFiles = readdirSync(toolsDir)
  .filter((fileName) => fileName.endsWith('.vue') && fileName !== 'index.vue')
  .sort()

// Google's supported applicationCategory values for the Software App rich
// result. An unsupported/typo value silently disqualifies the rich result.
// https://developers.google.com/search/docs/appearance/structured-data/software-app
const VALID_APPLICATION_CATEGORIES = new Set([
  'GameApplication',
  'SocialNetworkingApplication',
  'TravelApplication',
  'ShoppingApplication',
  'SportsApplication',
  'LifestyleApplication',
  'BusinessApplication',
  'DesignApplication',
  'DeveloperApplication',
  'DriverApplication',
  'EducationalApplication',
  'HealthApplication',
  'FinanceApplication',
  'SecurityApplication',
  'BrowserApplication',
  'CommunicationApplication',
  'DesktopEnhancementApplication',
  'EntertainmentApplication',
  'MultimediaApplication',
  'HomeApplication',
  'UtilitiesApplication',
  'ReferenceApplication',
])

const hasType = (src: string, type: string) =>
  new RegExp(`['"]@type['"]\\s*:\\s*['"]${type}['"]`).test(src)

const countH1 = (src: string) => (src.match(/<h1\b/g) || []).length

// A HowTo whose steps are a procedure outside the tool (claiming tax credit
// points through form 101 and the employer) has no honest duration, so it
// leaves totalTime out. Its steps must be the ones the page shows.
const HOWTO_WITHOUT_TOTAL_TIME = new Set(['tax-credit-points-calculator.vue'])

describe('tools structured-data contract', () => {
  it('discovers the standalone /tools pages from the directory', () => {
    // A glob/dir regression would silently stop guarding the family — fail loud.
    expect(toolPageFiles.length).toBeGreaterThan(0)
  })

  describe.each(toolPageFiles)('pages/tools/%s', (fileName) => {
    const src = readToolPage(fileName)

    it('declares exactly one source <h1>', () => {
      expect(countH1(src), `${fileName} must define exactly one <h1>`).toBe(1)
    })

    it('emits a canonical via useOpnSeoMeta', () => {
      expect(src, `${fileName} must call useOpnSeoMeta`).toContain('useOpnSeoMeta({')
    })

    it('emits a Software-App-eligible WebApplication node', () => {
      expect(hasType(src, 'WebApplication'), `${fileName} missing WebApplication`).toBe(true)
      expect(src, `${fileName} WebApplication needs a #app @id anchor`).toContain('#app')

      // operatingSystem is required by Google for the Software App rich result.
      expect(src, `${fileName} WebApplication needs operatingSystem`).toMatch(/operatingSystem\s*:/)

      // applicationCategory must be one of Google's supported app types.
      const categoryMatch = src.match(/applicationCategory\s*:\s*['"]([^'"]+)['"]/)
      expect(categoryMatch, `${fileName} WebApplication needs an applicationCategory`).not.toBeNull()
      expect(
        VALID_APPLICATION_CATEGORIES.has(categoryMatch![1]),
        `${fileName} applicationCategory "${categoryMatch?.[1]}" is not a Google-supported app type`,
      ).toBe(true)

      // A free offer (price 0 ILS) satisfies Google's "offers OR rating" rule
      // without fabricating an aggregateRating.
      expect(src, `${fileName} WebApplication needs price '0'`).toMatch(/\bprice\s*:\s*['"]0['"]/)
      expect(src, `${fileName} WebApplication needs priceCurrency 'ILS'`).toMatch(/priceCurrency\s*:\s*['"]ILS['"]/)

      // Linked to the global Organization entity + descriptive props.
      expect(src, `${fileName} WebApplication should link provider to #organization`).toContain('#organization')
      expect(src, `${fileName} WebApplication needs a featureList`).toMatch(/featureList\s*:/)
      expect(src, `${fileName} WebApplication needs browserRequirements`).toMatch(/browserRequirements\s*:/)
    })

    it('emits a HowTo node with usage steps', () => {
      expect(hasType(src, 'HowTo'), `${fileName} missing HowTo`).toBe(true)
      expect(src, `${fileName} HowTo needs a #howto @id anchor`).toContain('#howto')
      if (HOWTO_WITHOUT_TOTAL_TIME.has(fileName)) {
        expect(src, `${fileName} HowTo should mark up the steps the page shows`).toMatch(/step:\s*claimSteps\.map\(/)
      } else {
        expect(src, `${fileName} HowTo needs totalTime`).toMatch(/totalTime\s*:/)
      }
      expect(src, `${fileName} HowTo needs steps`).toMatch(/\bstep\s*:/)
    })

    it('emits a FAQPage node linked to the global WebSite', () => {
      expect(hasType(src, 'FAQPage'), `${fileName} missing FAQPage`).toBe(true)
      expect(src, `${fileName} FAQPage needs a #faq @id anchor`).toContain('#faq')
      expect(src, `${fileName} FAQPage should reference #website via isPartOf`).toContain('#website')
      expect(src, `${fileName} FAQPage needs mainEntity questions`).toMatch(/mainEntity\s*:/)
    })

    it('emits a WebPage node wired into the @id graph', () => {
      expect(hasType(src, 'WebPage'), `${fileName} missing WebPage`).toBe(true)
      expect(src, `${fileName} WebPage needs a #webpage @id anchor`).toContain('#webpage')
      // WebPage.mainEntity points at the WebApplication (#app).
      expect(src, `${fileName} WebPage.mainEntity should reference #app`).toMatch(/mainEntity\s*:\s*\{[\s\S]{0,80}#app/)
      // Freshness + topical signals expected on every tool page.
      expect(src, `${fileName} WebPage needs datePublished`).toMatch(/datePublished\s*:/)
      expect(src, `${fileName} WebPage needs dateModified`).toMatch(/dateModified\s*:/)
      expect(src, `${fileName} WebPage needs an about[] topic array`).toMatch(/\babout\s*:\s*\[/)
      expect(src, `${fileName} WebPage should declare inLanguage he-IL`).toMatch(/inLanguage\s*:\s*['"]he-IL['"]/)
    })
  })

  it('keeps the /tools hub a CollectionPage with an ItemList of the tools', () => {
    const src = readToolPage('index.vue')
    expect(countH1(src), 'tools hub must define exactly one <h1>').toBe(1)
    expect(src, 'tools hub must call useOpnSeoMeta').toContain('useOpnSeoMeta({')
    expect(hasType(src, 'CollectionPage'), 'tools hub missing CollectionPage').toBe(true)
    expect(hasType(src, 'ItemList'), 'tools hub missing ItemList').toBe(true)
    expect(hasType(src, 'FAQPage'), 'tools hub missing FAQPage').toBe(true)
    expect(src, 'tools hub ItemList needs itemListElement').toMatch(/itemListElement\s*:/)
  })

  it('keeps every sitemapped /tools URL backed by a real tool page', () => {
    const sitemapToolPaths = STATIC_MARKETING_SITEMAP_ENTRIES
      .map((entry: { url: string }) => entry.url)
      .filter((url: string) => url === '/tools' || url.startsWith('/tools/'))

    for (const url of sitemapToolPaths) {
      const fileName = url === '/tools' ? 'index.vue' : `${url.slice('/tools/'.length)}.vue`
      const exists = fileName === 'index.vue' || toolPageFiles.includes(fileName)
      expect(exists, `${url} should map to pages/tools/${fileName}`).toBe(true)
    }
  })

  it('keeps the /tools hub linking to every standalone tool page (SEO row 68)', () => {
    // The hub is the tool cluster's internal-linking spine: it is the only page
    // that links the whole family, and its catalog is a hand-maintained array.
    // /tools/firearms-documents-checklist was dropped from that array and went
    // live orphaned from the hub while being the highest-impression page in the
    // cluster (2,764 impressions, avg position 58.9, 2026-07-01..2026-07-28,
    // GSC sc-domain:formy.co.il) with a single Google-known referring URL.
    // Sitemap coverage did NOT catch it, so guard the HTML link graph too.
    const hubSrc = readToolPage('index.vue')

    for (const fileName of toolPageFiles) {
      const path = `/tools/${fileName.replace(/\.vue$/, '')}`
      expect(
        hubSrc.includes(`'${path}'`) || hubSrc.includes(`"${path}"`),
        `pages/tools/index.vue must link ${path} — a tool missing from the hub catalog ships orphaned from the only page that links the cluster`,
      ).toBe(true)
    }
  })

  it('never lists a standalone tool as a guide-embedded calculator on the hub', () => {
    // The hub's "calculators inside our guides" section is for calculators with
    // NO standalone page. Listing a tool in both sections told readers (and the
    // FAQPage markup) that a shipped tool was still guide-only.
    const hubSrc = readToolPage('index.vue')
    const embeddedBlock = hubSrc.match(/const embeddedTools\s*=\s*\[[\s\S]*?\n\]/)

    expect(embeddedBlock, 'tools hub should declare an embeddedTools array').not.toBeNull()
    expect(embeddedBlock![0], 'embeddedTools must not point at a standalone /tools page').not.toMatch(/to:\s*['"]\/tools\//)
  })
})
