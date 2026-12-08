import { readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { describe, expect, it } from 'vitest'
import { TEMPLATE_CONTENT_DIR } from '../../lib/templates/template-content-files.mjs'
import { loadTemplateCardIndex, localizeTemplateCards } from '../../lib/templates/template-card-index.js'
import { localizeTemplate, projectTemplateCard } from '../../lib/templates/template-localization.js'
import { loadTemplateSearchText, templateSearchDescription } from '../../lib/templates/template-search-text.js'
import { buildTemplateCardIndex, templateCatalogVitePlugin } from '../../scripts/templates/template-catalog-vite-plugin.mjs'
import { getLocalTemplates, ownTemplateContentHe, templateContentHe } from '../support/template-content.js'

// A list renders cards from the card index, which carries only the card fields
// of each template's Hebrew content; the template's own page renders it from
// its whole content file. Both must show the same name, summary and image.

const localRecords = new Map(getLocalTemplates().map((record: any) => [record.slug, record]))

// What a card is localized over: an API summary with English copy (the gallery
// list carries no descriptions), a bare one, and a local template's record.
const apiSummary = (slug: string) => ({
  id: 7,
  slug,
  name: 'English name',
  short_description: 'An English summary',
  image_url: 'https://api.example/image.png',
  cover_image_url: 'https://api.example/cover.png',
  types: ['contact_forms'],
  industries: ['business_forms'],
  is_new: true,
  publicly_listed: true,
})
const bases = (slug: string) => [apiSummary(slug), { slug }, ...(localRecords.has(slug) ? [localRecords.get(slug)] : [])]

describe('template card index', () => {
  it('holds a card entry for exactly the templates with Hebrew content', async () => {
    const index = await loadTemplateCardIndex()
    expect(Object.keys(index.ownHe).sort()).toEqual(Object.keys(ownTemplateContentHe).sort())
    expect(Object.keys(index.he).sort()).toEqual(Object.keys(templateContentHe).sort())
  })

  it('localizes every template to the card its whole content file gives', async () => {
    const index = await loadTemplateCardIndex()
    const mismatches = Object.keys(templateContentHe).flatMap(slug => bases(slug).flatMap((base, position) => {
      const [card] = localizeTemplateCards([base], index)
      const page = projectTemplateCard(localizeTemplate(base, templateContentHe[slug]))
      return isDeepStrictEqual(card, page) ? [] : [`${slug} (base ${position})`]
    }))

    expect(mismatches).toEqual([])
  })

  it('lists the local templates in gallery order, as their records localize', async () => {
    const index = await loadTemplateCardIndex()
    const expected = getLocalTemplates()
      .map((record: any) => projectTemplateCard(localizeTemplate(record, templateContentHe[record.slug])))
      .filter(Boolean)
      .map((card: any) => ({ ...card, local_only: true }))

    expect(localizeTemplateCards(index.local, index)).toEqual(expected)
  })

  it('drops a template without Hebrew content, as its page does', async () => {
    const index = await loadTemplateCardIndex()
    expect(localizeTemplateCards([apiSummary('no-such-template')], index)).toEqual([])
  })

  // Whether a local card is localized at all is decided from its record, so
  // the card keeps those fields while the rest of the record stays out.
  it('keeps what a local card is judged by, and none of the rest of its record', () => {
    const provenance = { origin: 'formy', replaced: 'local_only', revamped_at: '2026-10-14' }
    const record = {
      slug: 'owned-template',
      name: 'תבנית',
      short_description: 'תקציר',
      publicly_listed: true,
      creator_id: null,
      from_prod: false,
      provenance,
      description: '<p>גוף</p>',
      structure: { properties: [{ id: 'a', type: 'text', name: 'שם' }] },
    }
    const files = new Map([['owned-template', { schema: 1, fallback: record, local_order: 0 }]])

    const [card] = buildTemplateCardIndex(files).local
    expect(card).toEqual({
      slug: 'owned-template',
      name: 'תבנית',
      short_description: 'תקציר',
      publicly_listed: true,
      creator_id: null,
      from_prod: false,
      provenance,
    })
  })
})

describe('template search text', () => {
  it('matches each card against the description the localized template has', async () => {
    const [index, searchText] = await Promise.all([loadTemplateCardIndex(), loadTemplateSearchText()])
    const mismatches: string[] = []
    for (const slug of Object.keys(templateContentHe)) {
      const [card] = localizeTemplateCards([{ slug }], index)
      if (templateSearchDescription(card, searchText) !== localizeTemplate({ slug }, templateContentHe[slug]).description) {
        mismatches.push(slug)
      }
    }
    for (const card of localizeTemplateCards(index.local, index)) {
      const record = localRecords.get(card.slug)
      if (templateSearchDescription(card, searchText) !== localizeTemplate(record, templateContentHe[card.slug]).description) {
        mismatches.push(`${card.slug} (local)`)
      }
    }

    expect(mismatches).toEqual([])
  })
})

// Nuxt's build cache hands the Vue build to the isolated Nitro phase in a
// ustar archive, whose names stop at 100 bytes, so no chunk may carry a slug.
describe('per-template chunk names', () => {
  const templatesDir = dirname(TEMPLATE_CONTENT_DIR)
  const namer = (chunkFileNames: unknown) =>
    templateCatalogVitePlugin().outputOptions({ chunkFileNames }).chunkFileNames
  const longSlug = 'teacher-professional-development-workshop-registration-form-template'

  it('names the chunk of a template\'s own file without its slug', () => {
    const name = namer('_nuxt/[name]-[hash].js')
    expect(name({ facadeModuleId: join(templatesDir, 'content', `${longSlug}.json`) })).toBe('_nuxt/template-content-[hash].js')
    expect(name({ facadeModuleId: join(templatesDir, 'covers', `${longSlug}.json`) })).toBe('_nuxt/template-cover-[hash].js')
    expect(name({ facadeModuleId: join(templatesDir, 'videos', `${longSlug}.json`) })).toBe('_nuxt/template-video-[hash].js')
    expect(name({ facadeModuleId: join(templatesDir, 'pages', `${longSlug}.json`) })).toBe('_nuxt/template-page-[hash].js')
  })

  it('leaves every other chunk, and a pattern without a name, as configured', () => {
    const name = namer('_nuxt/[name]-[hash].js')
    expect(name({ facadeModuleId: join(templatesDir, 'field-fallbacks.json') })).toBe('_nuxt/[name]-[hash].js')
    expect(name({ facadeModuleId: join(templatesDir, 'content', 'nested', 'a.json') })).toBe('_nuxt/[name]-[hash].js')
    expect(name({ facadeModuleId: join(templatesDir, 'content', `${longSlug}.js`) })).toBe('_nuxt/[name]-[hash].js')
    expect(name({ facadeModuleId: null })).toBe('_nuxt/[name]-[hash].js')
    expect(namer('_nuxt/[hash].js')({ facadeModuleId: join(templatesDir, 'content', `${longSlug}.json`) })).toBe('_nuxt/[hash].js')
    const fromFunction = namer((chunk: { name: string }) => `chunks/${chunk.name}.[hash].mjs`)
    expect(fromFunction({ name: longSlug, facadeModuleId: join(templatesDir, 'content', `${longSlug}.json`) })).toBe('chunks/template-content.[hash].mjs')
    expect(fromFunction({ name: 'entry', facadeModuleId: '/app/entry.js' })).toBe('chunks/entry.[hash].mjs')
  })

  it('keeps the longest server path of every template file within a ustar name', () => {
    const name = namer('_nuxt/[name]-[hash].js')
    const tooLong = readdirSync(TEMPLATE_CONTENT_DIR)
      .map(file => `dist/server/${name({ facadeModuleId: join(TEMPLATE_CONTENT_DIR, file) }).replace('[hash]', 'CQrr_KIo')}.map.json`)
      .filter(path => path.length > 100)
    expect(tooLong).toEqual([])
  })
})
