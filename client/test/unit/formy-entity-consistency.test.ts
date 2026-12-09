import { readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { ADVA_BAR, TOMER_GAL, authorPersonJsonLd, personJsonLd } from '../../data/authors.js'
import {
  FORMY_BRIDGE_NAME,
  FORMY_BY_OPERATOR_EN,
  FORMY_DESCRIPTION_EN,
  FORMY_DESCRIPTION_HE,
  FORMY_DISAMBIGUATING_DESCRIPTION_EN,
  FORMY_FOUNDING_DATE,
  FORMY_HEBREW_NAME,
  FORMY_KNOWS_ABOUT_EN,
  FORMY_NAME,
  FORMY_OPERATOR_NAME,
  FORMY_OPERATOR_STATEMENT_EN,
  FORMY_OPERATOR_URL,
} from '../../data/formy-entity.js'
import { SOCIAL_PROFILE_URLS } from '../../data/social-profiles.js'
import { FALLBACK_PLAN_MATRIX, normalizeMatrix } from '../../lib/billing/plan-matrix'
import { buildFactsSoftwareApplication } from '../../lib/seo/formy-facts.js'
import {
  buildFormySoftwareApplicationCore,
  buildGlobalJsonLdGraph,
  formySoftwareApplicationId,
  parseOrganizationSameAs,
} from '../../lib/seo/global-jsonld.js'
import { findDanglingIdReferences } from '../../lib/seo/serp-appearance.js'

/**
 * SEO + GEO plan item #41: Formy is one entity with one name, one one-line
 * description and one set of facts wherever it is described (data/formy-entity.js,
 * docs/seo/entity-facts.md). A second wording on one surface reads to a search
 * engine or an AI assistant as a second, different Formy.
 */

const clientRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const repoRoot = resolve(clientRoot, '..')
const read = (path: string) => readFileSync(resolve(clientRoot, path), 'utf8')
const flat = (text: string) => text.replace(/\s+/g, ' ')
const ORIGIN = 'https://formy.co.il'
const importsFromEntity = (source: string, name: string) =>
  new RegExp(`import \\{[^}]*\\b${name}\\b[^}]*\\} from '~/data/formy-entity\\.js'`).test(source)

const runtimeSameAs = () => {
  // runtimeConfig.js falls back to the shared list when no environment overrides it.
  expect(read('runtimeConfig.js')).toMatch(/NUXT_PUBLIC_SEO_ORG_SAME_AS \|\| SOCIAL_PROFILE_URLS\.join\(','\)/)
  return parseOrganizationSameAs(SOCIAL_PROFILE_URLS.join(','))
}

const graph = buildGlobalJsonLdGraph({ origin: ORIGIN, organizationSameAs: runtimeSameAs() })!
const nodeById = (id: string) => graph['@graph'].find((node: any) => node['@id'] === id)
const org = nodeById(`${ORIGIN}/#organization`)
const site = nodeById(`${ORIGIN}/#website`)

describe('one name and one description', () => {
  it('names the entity Formy, with פורמי as its Hebrew name and CodePal as its operator', () => {
    expect([FORMY_NAME, FORMY_HEBREW_NAME, FORMY_BRIDGE_NAME, FORMY_OPERATOR_NAME]).toEqual(['Formy', 'פורמי', 'Formy (פורמי)', 'CodePal'])
    expect(org).toMatchObject({ name: 'Formy', alternateName: 'פורמי', legalName: 'CodePal.AI', description: FORMY_DESCRIPTION_HE })
    expect(site).toMatchObject({ name: 'Formy', alternateName: 'פורמי' })
  })

  it('keeps the one-line description a single sentence that names the brand first', () => {
    for (const sentence of [FORMY_DESCRIPTION_HE, FORMY_DESCRIPTION_EN]) {
      expect(sentence.startsWith('Formy ')).toBe(true)
      expect(sentence.endsWith('.')).toBe(true)
      expect(sentence.slice(0, -1)).not.toContain('.')
      expect(sentence.length).toBeLessThanOrEqual(170)
    }
    // No competitor names, no slogans (positioning-and-claims.md §4).
    expect(`${FORMY_DESCRIPTION_HE} ${FORMY_DESCRIPTION_EN}`).not.toMatch(/Google|Typeform|Jotform|בחינם|free|ללא קוד|no.code/i)
  })

  it('uses the same sentence as the default meta and Open Graph description', () => {
    expect(JSON.parse(read('i18n/lang/he.json')).app.seo.description).toBe(FORMY_DESCRIPTION_HE)
    expect(JSON.parse(read('i18n/lang/en.json')).app.seo.description).toBe(FORMY_DESCRIPTION_EN)
  })

  it('uses it in the web app manifest', () => {
    const manifest = JSON.parse(read('public/site.webmanifest'))
    expect(manifest).toMatchObject({ name: FORMY_NAME, short_name: FORMY_NAME, description: FORMY_DESCRIPTION_HE })
  })

  it('shows it in the site footer on every page, so the Organization description is visible', () => {
    const footer = read('components/global/SiteFooter.vue')
    expect(importsFromEntity(footer, 'FORMY_DESCRIPTION_HE')).toBe(true)
    expect(footer).toContain('{{ formyDescription }}')
  })

  it('opens /about with it, and the author page describes Formy in the same words', () => {
    const about = read('pages/about.vue')
    expect(importsFromEntity(about, 'FORMY_DESCRIPTION_HE')).toBe(true)
    expect(about).toMatch(/\{\{ formyDescription \}\} כאן מרוכזות העובדות/)
    const predicate = FORMY_DESCRIPTION_HE.replace(/^Formy היא /, '').replace(/\.$/, '')
    expect(flat(read('pages/authors/tomer-gal.vue'))).toContain(`שותף מייסד ו-CTO של ${FORMY_BRIDGE_NAME}, ${predicate}.`)
  })

  // GEO audit of 2026-11-26 (E2): in English "formy" is also an npm form library and other products.
  it('tells this Formy apart from the others of the same name, on the Organization and on the product', () => {
    expect(FORMY_DISAMBIGUATING_DESCRIPTION_EN).toMatch(/^Formy \(formy\.co\.il\) is an Israeli, Hebrew-first online form builder/)
    expect(FORMY_DISAMBIGUATING_DESCRIPTION_EN).toContain('not the open-source JavaScript form library named formy on npm')
    expect(FORMY_DISAMBIGUATING_DESCRIPTION_EN).not.toBe(FORMY_DESCRIPTION_EN)
    expect(org.disambiguatingDescription).toBe(FORMY_DISAMBIGUATING_DESCRIPTION_EN)
    expect(nodeById(formySoftwareApplicationId(ORIGIN)).disambiguatingDescription).toBe(FORMY_DISAMBIGUATING_DESCRIPTION_EN)
    expect(org.knowsAbout).toEqual([...FORMY_KNOWS_ABOUT_EN])
    expect(org.knowsAbout.length).toBeGreaterThan(0)
  })

  it('leads llms.txt with the English sentence under the bridged name', () => {
    const llms = read('public/llms.txt')
    expect(llms.startsWith(`# ${FORMY_BRIDGE_NAME}\n\n> ${FORMY_DESCRIPTION_EN} `)).toBe(true)
    expect(llms).toContain(`- Describe Formy with the first sentence of this file: ${FORMY_DESCRIPTION_EN.replace(/^Formy is /, '').replace(/\.$/, '')}, operated by CodePal at https://formy.co.il.`)
  })
})

describe('the operator, CodePal, at its own site', () => {
  // Meta rejected the WhatsApp display names "Formy" and "Formy by CodePal"
  // (2026-10-20): the business it verified is CodePal, at codepal.ai, and the
  // name has to be visibly tied to it. So the Organization node, every page's
  // footer (/about's included) and llms.txt say so, in English, with that link,
  // and /about's company section says it in Hebrew with its one followed link
  // (docs/seo/entity-facts.md). The rendered footer and /about are checked in
  // test/nuxt/site-footer-operator.spec.ts and formy-facts.test.ts.
  it('is one URL and one English line', () => {
    expect([FORMY_OPERATOR_URL, FORMY_BY_OPERATOR_EN, FORMY_OPERATOR_STATEMENT_EN]).toEqual([
      'https://codepal.ai/',
      'Formy by CodePal',
      'Formy is a product of CodePal.',
    ])
  })

  it('is the Organization\'s parentOrganization, an inline node with no @id to dangle', () => {
    expect(org.parentOrganization).toEqual({ '@type': 'Organization', name: FORMY_OPERATOR_NAME, url: FORMY_OPERATOR_URL })
    expect(findDanglingIdReferences(graph)).toEqual([])
  })

  it('is linked from the site footer and /about by the same constant', () => {
    const footer = read('components/global/SiteFooter.vue')
    expect(importsFromEntity(footer, 'FORMY_OPERATOR_URL')).toBe(true)
    expect(footer).toContain(':href="FORMY_OPERATOR_URL"')
    const about = read('pages/about.vue')
    expect(importsFromEntity(about, 'FORMY_OPERATOR_URL')).toBe(true)
    expect(about).toContain(':href="operatorUrl"')
  })

  it('is named with its site where llms.txt describes the operator', () => {
    const statement = FORMY_OPERATOR_STATEMENT_EN.replace(/\.$/, '')
    expect(read('public/llms.txt')).toContain(`- Operator: ${FORMY_BY_OPERATOR_EN} (${FORMY_OPERATOR_URL}). ${statement}, an Israeli VAT-registered business (עוסק מורשה).`)
  })
})

describe('the profiles and the people the Organization names', () => {
  it('declares exactly the official profiles that were checked, and the footer links the same list', () => {
    // Checked 2026-10-17 (docs/seo/entity-facts.md). Add a profile here only
    // after it exists, answers 200 and names Formy. LinkedIn is the showcase
    // page's canonical vanity address; its numeric one hits a login wall.
    expect(org.sameAs).toEqual([
      'https://www.facebook.com/formy.co.il/',
      'https://www.instagram.com/formy.co.il/',
      'https://www.youtube.com/@formyil',
      'https://www.linkedin.com/showcase/formyil/',
    ])
    expect(org.sameAs).toEqual(SOCIAL_PROFILE_URLS)
  })

  it('is not overridden in production, so formy.co.il serves the checked list', () => {
    const terraform = readdirSync(join(repoRoot, 'infra/terraform'))
      .filter((file) => file.endsWith('.tf'))
      .map((file) => readFileSync(join(repoRoot, 'infra/terraform', file), 'utf8'))
      .join('\n')
    const deploy = readFileSync(join(repoRoot, '.github/workflows/deploy-prod.yml'), 'utf8')
    expect(`${terraform}\n${deploy}`).not.toContain('NUXT_PUBLIC_SEO_ORG_SAME_AS')
  })

  it('names Tomer Gal as an employee with the same Person node as his bylines and author page', () => {
    const person = authorPersonJsonLd(TOMER_GAL, ORIGIN)
    expect(org.employee).toEqual([person])
    expect(person).toMatchObject({
      '@type': 'Person',
      '@id': `${ORIGIN}/authors/tomer-gal#person`,
      name: 'תומר גל',
      alternateName: 'Tomer Gal',
      jobTitle: 'Co-founder and CTO',
      url: `${ORIGIN}/authors/tomer-gal`,
      worksFor: { '@id': `${ORIGIN}/#organization` },
      sameAs: ['https://www.linkedin.com/in/tomergal'],
    })
    // This graph is on every page, and most show no photo of him: only a byline
    // avatar or the author page adds `image`, to its own node with this `@id`.
    expect(person).not.toHaveProperty('image')
    expect(statSync(resolve(clientRoot, `public${TOMER_GAL.photo.jpg}`)).isFile()).toBe(true)
    expect(findDanglingIdReferences(graph)).toEqual([])
  })

  it('names the founders and the founding month that /about states, each person declared once', () => {
    // Tomer Gal supplied and approved these facts on 2026-11-04
    // (docs/seo/entity-facts.md); /about shows both founders and "אפריל 2026".
    const tomer = authorPersonJsonLd(TOMER_GAL, ORIGIN)
    const adva = personJsonLd(ADVA_BAR, ORIGIN)
    expect(org.founder).toEqual([{ '@id': tomer['@id'] }, adva])
    expect(adva).toEqual({
      '@type': 'Person',
      '@id': `${ORIGIN}/about#adva-bar`,
      name: 'אדוה בר',
      alternateName: 'Adva Bar',
      jobTitle: 'Co-founder and CEO',
      worksFor: { '@id': `${ORIGIN}/#organization` },
      sameAs: ['https://www.linkedin.com/in/adva-bar/'],
    })
    expect(org.foundingDate).toBe(FORMY_FOUNDING_DATE)
    expect(FORMY_FOUNDING_DATE).toBe('2026-04')
    const about = read('pages/about.vue')
    expect(about).toContain(':id="adva.anchor"')
    // Each founder's card links the LinkedIn profile their Person node lists in `sameAs`.
    expect(about).toContain(':href="tomer.linkedin"')
    expect(about).toContain(':href="adva.linkedin"')
    expect(tomer.sameAs).toEqual([TOMER_GAL.linkedin])
    expect(about).toContain('<time :datetime="foundingDate">{{ foundingDisplay }}</time>')
    expect(findDanglingIdReferences(graph)).toEqual([])
  })

  it('keeps Formy\'s staff off a customer\'s public form, which carries the same Organization', () => {
    expect(read('app.vue')).toContain('employees: isPublicFormPage.value ? [] : undefined,')
    expect(read('app.vue')).toContain('founders: isPublicFormPage.value ? [] : undefined,')
    const formPageGraph = buildGlobalJsonLdGraph({ origin: ORIGIN, organizationSameAs: SOCIAL_PROFILE_URLS, employees: [], founders: [] })!
    expect(formPageGraph['@graph'][0]).not.toHaveProperty('employee')
    expect(formPageGraph['@graph'][0]).not.toHaveProperty('founder')
    expect(findDanglingIdReferences(formPageGraph)).toEqual([])
    expect(buildGlobalJsonLdGraph({ origin: ORIGIN, employees: undefined })!['@graph'][0].employee).toHaveLength(1)
  })
})

describe('one SoftwareApplication for the product', () => {
  const core = buildFormySoftwareApplicationCore({ origin: ORIGIN })

  it('shares one @id, name, Hebrew name and description between the home page and /about', () => {
    expect(core).toMatchObject({
      '@id': formySoftwareApplicationId(ORIGIN),
      name: FORMY_NAME,
      alternateName: FORMY_HEBREW_NAME,
      description: FORMY_DESCRIPTION_HE,
      url: `${ORIGIN}/`,
      provider: { '@id': `${ORIGIN}/#organization` },
    })
    expect(core['@id']).toBe(`${ORIGIN}/#software-application`)

    const tierName = (key: string) => key
    const facts = buildFactsSoftwareApplication({ origin: ORIGIN, appName: FORMY_NAME, tiers: normalizeMatrix(FALLBACK_PLAN_MATRIX), tierName })
    const { offers, ...factsCore } = facts
    expect(factsCore).toEqual(core)
    expect(offers.length).toBeGreaterThan(1)

    const home = read('pages/index.vue')
    expect(home).toContain('...buildFormySoftwareApplicationCore({ origin: seoOrigin.value, appName: appName.value })')
  })
})

describe('no speakable markup', () => {
  // DoD E4: `speakable` is a US-English news beta; Formy's pages are Hebrew.
  const sources: string[] = []
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir)) {
      const path = join(dir, entry)
      if (statSync(path).isDirectory()) walk(path)
      else if (/\.(vue|js|mjs|ts)$/.test(entry)) sources.push(path)
    }
  }
  for (const dir of ['pages', 'components', 'layouts', 'composables', 'lib', 'data']) walk(resolve(clientRoot, dir))

  it('scans the page sources', () => {
    expect(sources.length).toBeGreaterThan(300)
  })

  it('emits no speakable property or SpeakableSpecification node anywhere', () => {
    const offenders = sources
      .filter((path) => /\bspeakable\s*:|['"]speakable['"]\s*:|SpeakableSpecification/.test(readFileSync(path, 'utf8')))
      .map((path) => path.slice(clientRoot.length + 1))
    expect(offenders).toEqual([])
  })
})

describe('the operator\'s registration details (Consumer Protection Law §14ג(א)(1))', () => {
  it('discloses one name, number and address on /about, in the JSON-LD and in llms.txt', async () => {
    const { FORMY_OPERATOR_DISCLOSURE_HE } = await import('../../data/formy-entity.js')
    expect(FORMY_OPERATOR_DISCLOSURE_HE).toBe('CodePal.AI (קודפאל), עוסק מורשה מס׳ 205666134, חושן 10, נס ציונה, מיקוד 7403766')
    const about = read('pages/about.vue')
    expect(about).toContain('data-testid="about-operator-disclosure"')
    expect(about).toContain('const operatorDisclosure = FORMY_OPERATOR_DISCLOSURE_HE')
    expect(org).toMatchObject({ legalName: 'CodePal.AI', vatID: '205666134', address: { postalCode: '7403766', addressLocality: 'Ness Ziona' } })
    expect(read('public/llms.txt')).toContain('Registered as CodePal.AI (קודפאל), business number 205666134, Hoshen 10, Ness Ziona 7403766')
  })
})
