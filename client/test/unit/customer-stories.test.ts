import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it, vi } from 'vitest'
import sitemap, { getCustomerStoryUrls } from '../../sitemap.js'
import { CUSTOMER_STORIES, getCustomerStory, publishedCustomerStories } from '../../data/customers/index.js'
import { CAPABILITY_ROWS } from '../../data/seo/capability-directory.js'
import { STANDING_APPROVAL } from '../../data/editorial/standing-approval.js'
import {
  CONSENT_SCOPES,
  MAX_DAYS_FROM_APPROVAL_TO_PUBLICATION,
  customerStoryApprovalText,
  customerStoryPath,
  customerStoryProblems,
  customerStoryRef,
} from '../../lib/customers/customer-story.js'
import { normalizeSignupRef } from '../../lib/auth/signup-ref.js'
import { pathIsIndexableMarketingRoute } from '../../lib/seo/indexability-contract.js'

// Customer stories (SEO + GEO plan item #40). A story page exists only for a
// real business that signed the consent form and approved its text in writing
// (docs/customers/README.md).
//
// The stories the businesses approved. EMPTY: no business has approved one,
// so nothing under /customers is a page, in the sitemaps or in llms.txt.
// Publishing adds the slug here, in the same commit as the story file and its
// registry entry, and nowhere else.
const APPROVED_CUSTOMER_STORY_SLUGS: string[] = []

const clientRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const repoRoot = resolve(clientRoot, '..')
const storiesDir = resolve(clientRoot, 'data/customers/stories')
const logosDir = resolve(clientRoot, 'public/img/customers')
const knownCapabilities = new Set(CAPABILITY_ROWS.map((row) => row.id))
const sha256 = (text: string) => createHash('sha256').update(text, 'utf8').digest('hex')
const listFiles = (dir: string) => (existsSync(dir) ? readdirSync(dir).filter((file) => !file.startsWith('.')) : [])

/*
 * TEST FIXTURE: an invented business, used only to exercise the publication
 * rules below. It is never written to data/customers, never registered and
 * never rendered on a public route.
 */
const fixtureStory = () => {
  const story: any = {
    schema: 'formy.customer-story/1',
    slug: 'fixture-business',
    publishedAt: '2027-02-01',
    updatedAt: null,
    customer: {
      name: 'FIXTURE עסק לדוגמה',
      field: 'FIXTURE משרד לדוגמה',
      about: ['FIXTURE: פסקה בדויה שמתארת עסק שלא קיים, לבדיקת הכללים בלבד.'],
      website: 'https://example.com',
      customerSince: '2026-03',
      logo: { src: '/img/customers/fixture-business.webp', width: 240, height: 80, alt: 'FIXTURE לוגו לדוגמה' },
    },
    story: {
      title: 'FIXTURE: איך עסק בדוי עבר לטפסים דיגיטליים',
      description: 'FIXTURE: תיאור בדוי לתוצאות החיפוש, באורך שעומד בכללים, לבדיקה בלבד ולא לפרסום.',
      summary: 'FIXTURE: פתיח בדוי שעונה על השאלה מיד, באורך שעומד בכללים, לבדיקה בלבד.',
      before: ['FIXTURE: פסקה בדויה על איך זה עבד לפני, לבדיקה בלבד.'],
      built: {
        text: ['FIXTURE: פסקה בדויה על מה שנבנה, לבדיקה בלבד ולא לפרסום.'],
        capabilities: ['conditional-logic'],
        templates: [],
      },
      after: ['FIXTURE: פסקה בדויה על מה שהשתנה, לבדיקה בלבד ולא לפרסום.'],
    },
    metrics: [{ label: 'FIXTURE זמן', value: '1', period: 'FIXTURE תקופה', source: 'FIXTURE לפי מדידה בדויה' }],
    quote: { text: 'FIXTURE: ציטוט בדוי לבדיקה.', by: { name: 'FIXTURE שם', role: 'FIXTURE תפקיד' } },
    interview: { on: '2027-01-10', method: 'form' },
    consent: {
      method: 'formy-signed-form',
      grantedBy: { name: 'FIXTURE שם', role: 'FIXTURE תפקיד' },
      grantedOn: '2027-01-10',
      record: 'form:fixture-consent-form/submission:1',
      scope: { name: true, logo: true, quote: true, metrics: true },
      textApprovedOn: '2027-01-20',
      textSha256: '',
    },
    disclosure: { benefit: 'none', relationship: null },
    provenance: { capabilities: ['conditional-logic'], lastVerified: null, author: 'tomer-gal', approvedBy: STANDING_APPROVAL.approval },
  }
  story.consent.textSha256 = sha256(customerStoryApprovalText(story))
  return story
}

describe('customer stories: nothing is published without a business that approved it', () => {
  it('registers exactly the stories the businesses approved, and none today', () => {
    expect(CUSTOMER_STORIES.map((story: any) => story.slug)).toEqual(APPROVED_CUSTOMER_STORY_SLUGS)
    expect(publishedCustomerStories().map((story: any) => story.slug)).toEqual(APPROVED_CUSTOMER_STORY_SLUGS)
  })

  it('commits no story file or logo that is not approved, and never a fixture', () => {
    const files = listFiles(storiesDir)
    for (const file of files) {
      expect(file, 'a story is <slug>.json').toMatch(/^[a-z0-9-]+\.json$/)
      const story = JSON.parse(readFileSync(resolve(storiesDir, file), 'utf8'))
      expect(JSON.stringify(story), `${file} is a fixture`).not.toContain('FIXTURE')
      expect(APPROVED_CUSTOMER_STORY_SLUGS, `${file} is committed but not approved`).toContain(file.replace(/\.json$/, ''))
    }
    expect(files.length).toBe(APPROVED_CUSTOMER_STORY_SLUGS.length)

    const logos = new Set(CUSTOMER_STORIES.map((story: any) => story.customer?.logo?.src).filter(Boolean))
    for (const file of listFiles(logosDir)) {
      expect(logos, `public/img/customers/${file} belongs to no approved story`).toContain(`/img/customers/${file}`)
    }
  })

  it('publishes a story only with its consent, its scopes, the approved text and provenance', () => {
    for (const story of CUSTOMER_STORIES as any[]) {
      expect(customerStoryProblems(story, { knownCapabilities }), story.slug).toEqual([])
      expect(story.provenance.approvedBy, story.slug).toBe(STANDING_APPROVAL.approval)
      // The business approved these exact words: any edit after the approval fails here.
      const text = customerStoryApprovalText(story)
      expect(sha256(text), `${story.slug}: the text changed after the business approved it; send it again for approval`).toBe(story.consent.textSha256)
      expect(JSON.parse(readFileSync(resolve(storiesDir, `${story.slug}.json`), 'utf8')), `${story.slug}: the registry imports its committed file`).toEqual(story)
      if (story.customer.logo) {
        expect(existsSync(resolve(clientRoot, 'public', story.customer.logo.src.slice(1))), `${story.slug}: logo file`).toBe(true)
      }
    }
  })

  it('keeps every unpublished story out of /sitemap.xml, and links only templates that exist', async () => {
    const fetchMock = vi.fn().mockRejectedValue(new Error('sitemap.urls() must not fetch'))
    vi.stubGlobal('fetch', fetchMock)
    let urls: string[] = []
    try {
      urls = (await sitemap.urls()).map((entry: any) => entry.url)
    } finally {
      vi.unstubAllGlobals()
    }
    const approvedPaths = APPROVED_CUSTOMER_STORY_SLUGS.map(customerStoryPath).sort()
    expect(urls.filter((url) => url.startsWith('/customers')).sort()).toEqual(approvedPaths)
    expect(getCustomerStoryUrls().map((entry: any) => entry.url).sort()).toEqual(approvedPaths)
    for (const story of CUSTOMER_STORIES as any[]) {
      for (const template of story.story.built.templates ?? []) {
        expect(urls, `${story.slug} links /templates/${template}, which is not a published template`).toContain(`/templates/${template}`)
      }
    }
  }, 20000)

  it('keeps every unpublished story out of llms.txt and the HTML sitemap', () => {
    const llms = readFileSync(resolve(clientRoot, 'public/llms.txt'), 'utf8')
    for (const [, slug] of llms.matchAll(/formy\.co\.il\/customers\/([a-z0-9-]+)/g)) {
      expect(APPROVED_CUSTOMER_STORY_SLUGS, `llms.txt links /customers/${slug}, which is not published`).toContain(slug)
    }
    const htmlSitemap = readFileSync(resolve(clientRoot, 'pages/sitemap.vue'), 'utf8')
    expect(htmlSitemap).toMatch(/function makeCustomerStoryEntries\(\) \{\s+return publishedCustomerStories\(\)/)
  })

  it('serves a 404 for any slug without a published story', () => {
    expect(getCustomerStory('fixture-business')).toBeNull()
    expect(getCustomerStory('example')).toBeNull()
    const page = readFileSync(resolve(clientRoot, 'pages/customers/[slug].vue'), 'utf8')
    expect(page).toMatch(/const story = getCustomerStory\(slug\)\s+if \(!story\) \{\s+throw createError\(\{ statusCode: 404/)
    // The family is classified as indexable, so a published story needs no
    // contract change; without an approved story there is nothing to index.
    expect(pathIsIndexableMarketingRoute('/customers/example')).toBe(true)
  })

  it('never marks a story up as a review or a rating', () => {
    for (const file of ['pages/customers/[slug].vue', 'lib/customers/customer-story.js', 'data/customers/index.js']) {
      const source = readFileSync(resolve(clientRoot, file), 'utf8')
      expect(source, file).not.toMatch(/'@type': '(?:Review|AggregateRating|Rating)'|aggregateRating|reviewRating|ratingValue/)
    }
  })

  it('credits a signup from a story to the story', () => {
    expect(normalizeSignupRef(customerStoryRef('fixture-business'))).toBe('customers_fixture_business')
  })
})

describe('the publication rules for a story', () => {
  it('accepts a complete story, so the rules do not refuse everything', () => {
    expect(customerStoryProblems(fixtureStory(), { knownCapabilities })).toEqual([])
  })

  it('accepts a story that shows only the business name', () => {
    const story = fixtureStory()
    story.consent.scope = { name: true, logo: false, quote: false, metrics: false }
    story.customer.logo = null
    story.quote = null
    story.metrics = []
    expect(customerStoryProblems(story, { knownCapabilities })).toEqual([])
  })

  it.each([
    ['no consent', (s: any) => { delete s.consent }, 'consent is required'],
    ['consent without the name scope', (s: any) => { s.consent.scope.name = false }, 'consent.scope.name must be true'],
    ['a scope left out', (s: any) => { delete s.consent.scope.metrics }, 'consent.scope.metrics is true or false'],
    ['a logo without the logo scope', (s: any) => { s.consent.scope.logo = false }, 'shown only with consent.scope.logo'],
    ['a quote without the quote scope', (s: any) => { s.consent.scope.quote = false }, 'quote is published only with consent.scope.quote'],
    ['numbers without the metrics scope', (s: any) => { s.consent.scope.metrics = false }, 'metrics are published only with consent.scope.metrics'],
    ['a number without its source', (s: any) => { delete s.metrics[0].source }, 'how the business measured it'],
    ['a quote nobody said', (s: any) => { delete s.quote.by }, "quote.by needs the person's name and role"],
    ['a consent nobody gave', (s: any) => { delete s.consent.grantedBy }, "consent.grantedBy needs the person's name and role"],
    ['consent given another way', (s: any) => { s.consent.method = 'verbal' }, 'consent.method is one of'],
    ['an email as the consent record', (s: any) => { s.consent.record = 'owner@example.com' }, 'consent.record is form:'],
    ['no approved text', (s: any) => { s.consent.textSha256 = '' }, 'consent.textSha256'],
    ['an approval before the consent', (s: any) => { s.consent.textApprovedOn = '2027-01-01' }, 'consent.textApprovedOn comes on or after consent.grantedOn'],
    ['publication before the approval', (s: any) => { s.publishedAt = '2027-01-15' }, 'publishedAt comes on or after consent.textApprovedOn'],
    ['an approval gone stale', (s: any) => { s.publishedAt = '2027-06-01' }, `at most ${MAX_DAYS_FROM_APPROVAL_TO_PUBLICATION} days`],
    ['a paid story', (s: any) => { s.disclosure.benefit = 'discount' }, 'disclosure.benefit must be "none"'],
    ['a connection left blank', (s: any) => { s.disclosure.relationship = '' }, 'disclosure.relationship is null'],
    ['a capability the product does not list', (s: any) => { s.story.built.capabilities = ['whatsapp-reminders'] }, 'is not a /features directory row'],
    ['a contact email riding along', (s: any) => { s.customer.email = 'owner@example.com' }, 'customer.email is not part of the schema'],
    ['a phone number riding along', (s: any) => { s.consent.phone = '0500000000' }, 'consent.phone is not part of the schema'],
    ['a note at the top level', (s: any) => { s.note = 'checked by phone' }, '$.note is not part of the schema'],
    ['a rating', (s: any) => { s.rating = 5 }, '$.rating is not part of the schema'],
    ['a logo outside /img/customers', (s: any) => { s.customer.logo.src = 'https://example.com/logo.png' }, 'src under /img/customers/'],
    ['a title too long for a heading', (s: any) => { s.story.title = `FIXTURE ${'כותרת ארוכה מדי '.repeat(6)}` }, 'at most 70 characters'],
    ['an English story', (s: any) => { s.story.before = ['How the business worked before, in English only.'] }, 'story.before is the problem'],
    ['an updated date before publication', (s: any) => { s.updatedAt = '2027-01-25' }, 'updatedAt is null or a day on or after publishedAt'],
    ['no provenance', (s: any) => { delete s.provenance }, 'provenance needs capabilities'],
  ])('refuses %s', (_label, mutate, problem) => {
    const story = fixtureStory()
    mutate(story)
    expect(customerStoryProblems(story, { knownCapabilities }).join('\n')).toContain(problem)
  })

  it('lists every scope in the text the business approves, and any edit changes its hash', () => {
    const story = fixtureStory()
    const text = customerStoryApprovalText(story)
    expect(text).toContain('ציטוט: "FIXTURE: ציטוט בדוי לבדיקה." (FIXTURE שם, FIXTURE תפקיד)')
    expect(text).toContain('FIXTURE זמן: 1 (FIXTURE תקופה; לפי FIXTURE לפי מדידה בדויה)')
    expect(text).toContain('לוגו: מוצג (FIXTURE לוגו לדוגמה)')
    story.story.after[0] = 'FIXTURE: פסקה בדויה אחרת על מה שהשתנה, לבדיקה בלבד.'
    expect(sha256(customerStoryApprovalText(story))).not.toBe(story.consent.textSha256)
  })
})

describe('the consent and interview form', () => {
  const form = JSON.parse(readFileSync(resolve(repoRoot, 'docs/customers/consent-and-interview-form.json'), 'utf8'))
  const byId = new Map<string, any>(form.properties.map((property: any) => [property.id, property]))
  const allText = JSON.stringify(form)

  it('is a private draft that search engines may not index', () => {
    expect(form.visibility).toBe('draft')
    expect(form.can_be_indexed).toBe(false)
    expect(form.language).toBe('he')
    expect(byId.size, 'ids are unique').toBe(form.properties.length)
    // It is not a public template.
    const templates = readdirSync(resolve(clientRoot, 'data/templates/content'))
    expect(templates.some((file) => readFileSync(resolve(clientRoot, 'data/templates/content', file), 'utf8').includes('cs-allow-name'))).toBe(false)
  })

  it('asks for each permission on its own, none of them forced', () => {
    for (const scope of CONSENT_SCOPES) {
      const field = byId.get(`cs-allow-${scope}`)
      expect(field?.type, scope).toBe('checkbox')
      expect(field.required, `${scope} is optional`).toBe(false)
    }
    expect(byId.get('cs-logo-rights').logic.actions).toEqual(['show-block', 'require-answer'])
  })

  it('records who agreed, that nothing was paid, any connection, and a signature', () => {
    for (const id of ['cs-contact-name', 'cs-contact-role', 'cs-authority', 'cs-no-benefit', 'cs-relationship', 'cs-ack', 'cs-signature']) {
      expect(byId.get(id)?.required, id).toBe(true)
    }
    expect(byId.get('cs-signature').type).toBe('signature')
    expect(byId.get('cs-relationship-details').logic.conditions.children[0].value.value).toBe('כן')
    expect(form.pdf_settings).toMatchObject({ enabled: true, include_signature_certificate: true })
  })

  it('explains approval, revocation and privacy before the signature', () => {
    expect(allText).toContain('privacy@formy.co.il')
    expect(allText).toContain('תוך 14 ימים')
    expect(allText).toContain('CodePal')
    expect(allText).toContain('אין חובה חוקית למסור')
    expect(allText).toContain('https://formy.co.il/privacy-policy')
    expect(form.properties.findIndex((p: any) => p.id === 'cs-terms')).toBeLessThan(form.properties.findIndex((p: any) => p.id === 'cs-signature'))
  })

  it('shows and hides fields only by questions that exist', () => {
    for (const property of form.properties) {
      for (const child of property.logic?.conditions?.children ?? []) {
        expect(byId.has(child.identifier), `${property.id} depends on ${child.identifier}`).toBe(true)
      }
    }
  })
})
