import { beforeEach, describe, expect, it, vi } from 'vitest'
import { prepareTemplateCatalog, useTemplates } from '../../composables/query/useTemplates.js'
import { templatesApi } from '../../api/templates.js'
import { formyOwnedRecord, isFormyOwned } from '../../lib/templates/formy-owned.js'
import { localizeTemplateCards } from '../../lib/templates/template-card-index.js'
import { templateContentFileError } from '../../lib/templates/template-content-files.mjs'
import { getTemplateFieldFallback } from '../../lib/templates/template-field-fallbacks.js'
import { localizeTemplate, localizeTemplateCard, projectTemplateCard } from '../../lib/templates/template-localization.js'
import { SITEMAP_LASTMOD_FLOOR } from '../../lib/seo/video-sitemap.js'
import { israelMidnightIso } from '../../lib/video/media-time.js'
import { buildTemplateCardIndex } from '../../scripts/templates/template-catalog-vite-plugin.mjs'
import { buildLocalTemplateDetailSitemapEntry } from '../../sitemap.js'

// A Formy-owned template is its content file (data/templates/README.md, "Owned
// templates"). The API serves the same file, but the site never lets the API's
// answer stand in for it: not on its page, not in a list, not in /sitemap.

const registry = vi.hoisted(() => ({ contents: new Map<string, unknown>() }))

vi.mock('@tanstack/vue-query', () => ({
  useQueryClient: () => ({ setQueryData: vi.fn() }),
  useQuery: (options: any) => options,
  useMutation: (options: any) => options,
}))
vi.mock('../../api/templates.js', () => ({
  templatesApi: { get: vi.fn(), list: vi.fn() },
}))
vi.mock('../../lib/templates/template-content-registry.js', () => ({
  loadTemplateContent: (slug: string) => Promise.resolve(registry.contents.get(slug) ?? null),
}))

const SLUG = 'staff-shift-swap-request-form-template'

const ownedFileFor = (slug: string, template: Record<string, any> = {}): any => ({
  schema: 1,
  origin: 'formy',
  replaced: 'upstream_proxy',
  revamped_at: '2026-10-14',
  template: {
    slug,
    name: 'בקשה להחלפת משמרת',
    short_description: 'טופס קצר שבו עובד מבקש להחליף משמרת עם עמית.',
    description: '<h2 id="about">על הטופס</h2><p>העובד ממלא, המנהל מאשר.</p>',
    types: ['request_forms'],
    industries: ['hr_forms'],
    related_templates: ['form-116'],
    questions: [{ question: 'מי מאשר את ההחלפה?', answer: 'המנהל הישיר.' }],
    structure: {
      language: 'he',
      layout_rtl: true,
      properties: [
        { id: 'name', type: 'text', name: 'שם מלא' },
        { id: 'shift', type: 'date', name: 'תאריך המשמרת' },
      ],
    },
    ...template,
  },
})

// What the API proxied for the slug before Formy owned it.
const upstreamRecord = (slug: string) => ({
  id: 9123,
  slug,
  name: 'Shift swap request',
  short_description: 'An English description',
  image_url: 'https://example.test/upstream.png',
  creator_id: null,
  is_new: true,
  structure: { properties: [{ id: 'name', type: 'text', name: 'Full name' }] },
})

// The registry's answer for an owned file: its record, with no `he` beside it.
const registerOwned = (file: any) => {
  registry.contents.set(file.template.slug, { he: null, fallback: formyOwnedRecord(file, null) })
  return formyOwnedRecord(file, null)
}

const pageTransform = (template: any, { localize }: any) => (template?.publicly_listed === false ? template : localize(template))

beforeEach(() => {
  vi.resetAllMocks()
  registry.contents.clear()
})

describe('an owned template on its page', () => {
  it('is a valid owned file in these tests', () => {
    expect(templateContentFileError(ownedFileFor(SLUG), SLUG)).toBeNull()
  })

  it('is its file, whatever the API answers', async () => {
    const record = registerOwned(ownedFileFor(SLUG))
    vi.mocked(templatesApi.get).mockResolvedValue(upstreamRecord(SLUG))

    const result = await useTemplates().detail(SLUG, { transform: pageTransform }).queryFn()

    expect(result).toEqual(record)
    expect(result.id).toBe(`fallback-${SLUG}`)
    expect(isFormyOwned(result)).toBe(true)
  })

  it('is its file through an API outage or a 404', async () => {
    const record = registerOwned(ownedFileFor(SLUG))

    vi.mocked(templatesApi.get).mockRejectedValue({ statusCode: 503 })
    expect(await useTemplates().detail(SLUG, { transform: pageTransform }).queryFn()).toEqual(record)

    vi.mocked(templatesApi.get).mockRejectedValue({ statusCode: 404 })
    expect(await useTemplates().detail(SLUG, { transform: pageTransform }).queryFn()).toEqual(record)
  })

  it('is not filled in from the per-field fallbacks of the record it replaced', async () => {
    const slug = 'purchase-order-form-template'
    expect(getTemplateFieldFallback(slug)?.catalog_metadata?.types).toBeTruthy()
    const record = registerOwned(ownedFileFor(slug, { types: ['business_forms'], related_templates: [] }))
    vi.mocked(templatesApi.get).mockResolvedValue(upstreamRecord(slug))

    const result = await useTemplates().detail(slug, { transform: pageTransform }).queryFn()

    expect(result.types).toEqual(['business_forms'])
    expect(result.related_templates).toEqual([])
    expect(result).toEqual(record)
  })

  it('localizes to itself, with no Hebrew overlay beside it', () => {
    const record = formyOwnedRecord(ownedFileFor(SLUG), null)

    expect(localizeTemplate(record, undefined)).toBe(record)
    expect(localizeTemplateCard(record, undefined)).toEqual(projectTemplateCard(record))
  })
})

describe('an owned template in a list', () => {
  const files = new Map<string, any>([
    [SLUG, ownedFileFor(SLUG)],
    ['b-local', {
      schema: 1,
      he: { name: 'מקומית', short_description: 'מקומית' },
      fallback: { slug: 'b-local', name: 'Local', short_description: 'Local', structure: { properties: [] } },
      local_order: 1,
    }],
  ])
  const index = buildTemplateCardIndex(files, { covers: new Map() })
  const ownedCard = index.local.find((card: any) => card.slug === SLUG)
  const api = [
    { id: 1, slug: 'a-api', name: 'א', short_description: 'א', creator_id: null },
    upstreamRecord(SLUG),
    { id: 3, slug: 'c-api', name: 'ג', short_description: 'ג', creator_id: null },
  ]

  it('takes the place the API gives the slug, as its file has it', () => {
    const catalog = prepareTemplateCatalog(api, {}, index.local)

    expect(catalog.map((template: any) => template.slug)).toEqual(['a-api', SLUG, 'c-api', 'b-local'])
    expect(catalog[1]).toBe(ownedCard)
    expect(JSON.stringify(catalog)).not.toContain('Shift swap request')
  })

  it('renders its card from its file, as a local card', () => {
    const cards = localizeTemplateCards(prepareTemplateCatalog(api, {}, index.local), {
      ...index,
      he: { ...index.he, 'a-api': { name: 'א' }, 'c-api': { name: 'ג' } },
    })
    const card = cards.find((entry: any) => entry.slug === SLUG)

    expect(card).toEqual({ ...projectTemplateCard(formyOwnedRecord(files.get(SLUG), null)), local_only: true })
    expect(card.id).toBe(`fallback-${SLUG}`)
  })

  it('is listed from its file when the API does not list it', () => {
    const catalog = prepareTemplateCatalog([api[0]], {}, index.local)

    expect(index.local.map((card: any) => card.slug)).toContain(SLUG)
    expect(catalog.map((template: any) => template.slug))
      .toEqual(['a-api', ...index.local.map((card: any) => card.slug)])
    expect(catalog.find((template: any) => template.slug === SLUG)).toBe(ownedCard)
  })

  it('leaves public lists when its file unlists it, wherever the API puts it', () => {
    const unlisted = new Map(files).set(SLUG, ownedFileFor(SLUG, { publicly_listed: false }))
    const { local } = buildTemplateCardIndex(unlisted, { covers: new Map() })

    expect(prepareTemplateCatalog(api, { public_only: true }, local).map((template: any) => template.slug))
      .toEqual(['a-api', 'c-api', 'b-local'])
  })

  it('stays out of the caller\'s own templates', () => {
    const own = [{ id: 5, slug: SLUG, name: 'שלי', creator_id: 7 }]

    expect(prepareTemplateCatalog(own, { onlymy: true }, index.local)).toEqual(own)
  })
})

describe('an owned template in /sitemap', () => {
  const noFiles = { videos: new Map(), overrides: new Map() }

  it('is dated no earlier than its revamp, and keeps that date over the API source', () => {
    const entry = buildLocalTemplateDetailSitemapEntry(SLUG, { ...noFiles, owned: ownedFileFor(SLUG) })
    const revamp = new Date(israelMidnightIso('2026-10-14')).toISOString()
    const fromGit = buildLocalTemplateDetailSitemapEntry(SLUG, noFiles).lastmod

    expect(entry.url).toBe(`/templates/${SLUG}`)
    expect(entry.lastmod).toBe([revamp, fromGit].filter(Boolean).sort().at(-1))
    expect(entry[SITEMAP_LASTMOD_FLOOR]).toBe(entry.lastmod)
  })

  it('leaves a template that is not owned as it was', () => {
    const entry = buildLocalTemplateDetailSitemapEntry(SLUG, { ...noFiles, owned: { schema: 1, he: { name: 'עברית' } } })

    expect(entry).toEqual(buildLocalTemplateDetailSitemapEntry(SLUG, noFiles))
    // Its own date is its floor whenever it has one, owned or not.
    expect(entry[SITEMAP_LASTMOD_FLOOR]).toBe(entry.lastmod || undefined)
  })
})
