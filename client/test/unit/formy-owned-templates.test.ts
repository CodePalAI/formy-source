import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, sep } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { FORMY_REPLACED_KINDS, formyOwnedRecord, isFormyOwned } from '../../lib/templates/formy-owned.js'
import { localizeTemplateCards } from '../../lib/templates/template-card-index.js'
import {
  localTemplateRecords,
  ownedTemplatePageOverrideProblems,
  ownTemplateHeContent,
  readTemplateContentFiles,
  readTemplateCover,
  readTemplateCoverFiles,
  templateContentFileError,
} from '../../lib/templates/template-content-files.mjs'
import { coverImageUrl, isTemplateCover, TEMPLATE_COVER_FALLBACK_IMAGE_URL } from '../../lib/templates/template-cover.js'
import { localizeTemplate, projectTemplateCard } from '../../lib/templates/template-localization.js'
import {
  buildTemplateCardIndex,
  buildTemplateSearchText,
  TEMPLATE_CARD_INDEX_ID,
  templateCatalogVitePlugin,
} from '../../scripts/templates/template-catalog-vite-plugin.mjs'

// An owned template's file holds its whole Hebrew-native definition
// (data/templates/README.md, "Owned templates"). The API serves the same file,
// so these rules are a contract with it, not just with the app.

const SLUG = 'staff-shift-swap-request-form-template'

const ownedFileFor = (slug: string, file: Record<string, any> = {}, template: Record<string, any> = {}): any => ({
  schema: 1,
  origin: 'formy',
  replaced: 'upstream_proxy',
  revamped_at: '2026-10-15',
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
  ...file,
})

const mutated = (change: (file: any) => void) => {
  const file = ownedFileFor(SLUG)
  change(file)
  return file
}

const coverOf = (slug: string, version: string) => ({ schema: 1, slug, version })

describe('an owned content file', () => {
  it.each(FORMY_REPLACED_KINDS)('is valid with the minimal template, replacing %s', (replaced) => {
    expect(templateContentFileError(ownedFileFor(SLUG, { replaced }), SLUG)).toBeNull()
  })

  it('is valid with every optional key', () => {
    const file = ownedFileFor(SLUG, { local_order: 3 }, {
      id: `fallback-${SLUG}`,
      h1: 'בקשה להחלפת משמרת',
      seo_title: 'טופס בקשה להחלפת משמרת | Formy',
      seo_description: 'טופס מקוון לבקשת החלפת משמרת.',
      seo_keywords: ['החלפת משמרת', 'טופס משמרות'],
      fill_cta_label: 'מלאו עכשיו',
      fill_cta_url: '/forms/create?template=staff-shift-swap-request-form-template',
      download_label: 'הורדה',
      download_url: '/files/shift-swap.pdf',
      taxonomy: { types: ['request_forms'], industries: ['hr_forms'] },
      publicly_listed: false,
      creator_id: null,
      from_prod: false,
    })
    expect(templateContentFileError(file, SLUG)).toBeNull()
  })

  it('names the replaced kinds the API mirrors', () => {
    expect(FORMY_REPLACED_KINDS).toEqual(['upstream_proxy', 'formy_db', 'local_only'])
  })

  const upstreamName = ['Opn', 'Form'].join('')
  const rejected: Array<[string, (file: any) => void, RegExp]> = [
    ['another origin', (file) => { file.origin = 'formy_original' }, /"origin" must be "formy"/],
    ['an he overlay beside the template', (file) => { file.he = { name: 'שם' } }, /has no "he"/],
    ['a fallback record beside the template', (file) => { file.fallback = { slug: SLUG } }, /has no "fallback"/],
    ['an unknown top-level key', (file) => { file.notes = 'x' }, /unknown keys: notes/],
    ['a replaced kind outside the list', (file) => { file.replaced = 'upstream' }, /"replaced" must be one of: upstream_proxy, formy_db, local_only/],
    ['no replaced kind', (file) => { delete file.replaced }, /"replaced" must be one of/],
    ['a date that does not exist', (file) => { file.revamped_at = '2026-02-30' }, /"revamped_at" must be a date/],
    ['a fractional local_order', (file) => { file.local_order = 1.5 }, /"local_order" must be an integer/],
    ['an image_url', (file) => { file.template.image_url = 'https://example.com/a.jpg' }, new RegExp(`sets image_url: an owned template's image comes from covers/${SLUG}\\.json alone`)],
    ['a cover_image_url', (file) => { file.template.cover_image_url = '/img/a.jpg' }, /sets cover_image_url: an owned template's image comes from covers\//],
    ['both image keys', (file) => { file.template.image_url = '/a.jpg'; file.template.cover_image_url = '/b.jpg' }, /sets image_url and cover_image_url/],
    ['a provenance, which readers derive', (file) => { file.template.provenance = { origin: 'formy' } }, /does not carry: provenance/],
    ['a misspelt key', (file) => { file.template.seo_titel = 'כותרת' }, /does not carry: seo_titel/],
    ['an upstream id', (file) => { file.template.upstream_id = 5 }, /does not carry: upstream_id/],
    ['another slug', (file) => { file.template.slug = 'form-116' }, new RegExp(`"template.slug" must be "${SLUG}"`)],
    ['a database id', (file) => { file.template.id = 42 }, new RegExp(`"template.id" must be absent or "fallback-${SLUG}"`)],
    ['a creator', (file) => { file.template.creator_id = 7 }, /"template.creator_id" must be null or absent/],
    ['from_prod', (file) => { file.template.from_prod = true }, /"template.from_prod" must be false or absent/],
    ['publicly_listed as text', (file) => { file.template.publicly_listed = 'yes' }, /"template.publicly_listed" must be true or false/],
    ['a blank name', (file) => { file.template.name = ' ' }, /"template.name" must be a non-empty string/],
    ['no description', (file) => { delete file.template.description }, /"template.description" must be a non-empty string/],
    ['an empty h1', (file) => { file.template.h1 = '' }, /"template.h1" must be a non-empty string when present/],
    ['types as text', (file) => { file.template.types = 'request_forms' }, /"template.types" must be a list of strings/],
    ['no related templates', (file) => { delete file.template.related_templates }, /"template.related_templates" must be a list of strings/],
    ['a keyword that is not text', (file) => { file.template.seo_keywords = ['משמרת', 3] }, /"template.seo_keywords" must be a list of strings/],
    ['a taxonomy with another axis', (file) => { file.template.taxonomy = { types: ['a'], audiences: ['b'] } }, /"template.taxonomy" must be/],
    ['a question with another key', (file) => { file.template.questions[0].source = 'x' }, /"template.questions\[0\]" must be/],
    ['a question without an answer', (file) => { delete file.template.questions[0].answer }, /"template.questions\[0\]" must be/],
    ['no questions', (file) => { delete file.template.questions }, /"template.questions" must be a list/],
    ['an English form', (file) => { file.template.structure.language = 'en' }, /"template.structure.language" must be "he"/],
    ['a left-to-right form', (file) => { file.template.structure.layout_rtl = false }, /"template.structure.layout_rtl" must be true/],
    ['a form without fields', (file) => { file.template.structure.properties = [] }, /"template.structure.properties" must be a non-empty list/],
    ['a repeated field id', (file) => { file.template.structure.properties[1].id = 'name' }, /"template.structure.properties\[1\].id" repeats "name"/],
    ['a field without a type', (file) => { delete file.template.structure.properties[0].type }, /"template.structure.properties\[0\].type" must be a non-empty string/],
    ['the upstream name in the description', (file) => { file.template.description += `<p>${upstreamName}</p>` }, /"template.description" mentions/],
    ['the upstream name in a field', (file) => { file.template.structure.properties[0].help = `${upstreamName.toLowerCase()}.com` }, /"template.structure.properties\[0\].help" mentions/],
    ['the upstream name in an answer', (file) => { file.template.questions[0].answer = upstreamName.toUpperCase() }, /"template.questions\[0\].answer" mentions/],
    ['an upstream id deep in the form', (file) => { file.template.structure.properties[0].source_template_id = 9 }, /"template.structure.properties\[0\].source_template_id" refers to an upstream record/],
    ['an upstream-named key deep in the form', (file) => { file.template.structure[`${upstreamName.toLowerCase()}_version`] = '1' }, /refers to an upstream record/],
  ]

  it.each(rejected)('is rejected with %s', (_, change, error) => {
    expect(templateContentFileError(mutated(change), SLUG)).toMatch(error)
  })
})

describe('a local template file', () => {
  const localFileFor = (slug: string, fallback: Record<string, any> = {}): any => ({
    schema: 1,
    he: {},
    fallback: { ...ownedFileFor(slug).template, id: `fallback-${slug}`, image_url: '/img/templates/local.png', ...fallback },
    local_order: 4,
  })

  it('is valid with a plain fallback record', () => {
    expect(templateContentFileError(localFileFor(SLUG), SLUG)).toBeNull()
  })

  // The app tests the record (isFormyOwned), the API the file's top-level
  // "origin": a fallback that says it is owned would be owned on the page alone.
  const ownedClaims: Array<[string, Record<string, any>, RegExp]> = [
    ['a provenance', { provenance: { origin: 'formy', replaced: 'local_only', revamped_at: '2026-10-15' } }, /"fallback" carries provenance, which only an owned file states/],
    ['an origin', { origin: 'formy' }, /"fallback" carries origin, which only an owned file states/],
    ['both', { origin: 'formy', provenance: { origin: 'formy' } }, /"fallback" carries provenance and origin/],
    ['a provenance from elsewhere', { provenance: { origin: 'upstream' } }, /"fallback" carries provenance/],
    ['an origin from elsewhere', { origin: 'upstream' }, /"fallback" carries origin/],
  ]

  it.each(ownedClaims)('is rejected when its fallback carries %s, pointing to the owned shape', (_, fallback, error) => {
    const problem = templateContentFileError(localFileFor(SLUG, fallback), SLUG)
    expect(problem).toMatch(error)
    expect(problem).toContain('{ "schema": 1, "origin": "formy", "replaced", "revamped_at", "template" }')
  })

  it('leaves the owned shape the error points to valid, and owned as a file and as a record', () => {
    const owned = ownedFileFor(SLUG, { replaced: 'local_only' })
    expect(templateContentFileError(owned, SLUG)).toBeNull()
    expect(isFormyOwned(owned)).toBe(true)
    expect(isFormyOwned(formyOwnedRecord(owned))).toBe(true)
  })
})

describe('a template cover', () => {
  // The fixture CONTRACT.md §4 shares with the API's mirror of coverImageUrl.
  const slug = 'business-event-registration-form-template'
  const cover = coverOf(slug, 'a1b2c3d4')

  it('gives the template its 1280 JPG', () => {
    expect(isTemplateCover(cover, slug)).toBe(true)
    expect(coverImageUrl(slug, cover))
      .toBe('https://assets.formy.co.il/media/templates/business-event-registration-form-template-cover.a1b2c3d4.jpg')
  })

  it('resolves like every template media file, so the base stays configuration', () => {
    expect(coverImageUrl(slug, cover, { baseUrl: 'https://media.example/t' }))
      .toBe('https://media.example/t/business-event-registration-form-template-cover.a1b2c3d4.jpg')
    expect(coverImageUrl(slug, cover, { baseUrl: '' }))
      .toBe('/video/templates/business-event-registration-form-template-cover.a1b2c3d4.jpg')
  })

  it.each([
    ['no cover', null],
    ['another template\'s cover', coverOf('form-116', 'a1b2c3d4')],
    ['another schema', { ...cover, schema: 2 }],
    ['an upper-case version', { ...cover, version: 'A1B2C3D4' }],
    ['a short version', { ...cover, version: 'a1b2c3d' }],
    ['a numeric version', { ...cover, version: 12345678 }],
  ])('leaves the neutral preview for %s', (_, candidate) => {
    expect(isTemplateCover(candidate, slug)).toBe(false)
    expect(coverImageUrl(slug, candidate)).toBe(TEMPLATE_COVER_FALLBACK_IMAGE_URL)
  })
})

describe('the owned record', () => {
  it('is the template with the id, listing, image and provenance readers derive', () => {
    const file = ownedFileFor(SLUG, { local_order: 4 })
    const before = structuredClone(file)

    expect(formyOwnedRecord(file)).toEqual({
      ...file.template,
      id: `fallback-${SLUG}`,
      publicly_listed: true,
      image_url: TEMPLATE_COVER_FALLBACK_IMAGE_URL,
      provenance: { origin: 'formy', replaced: 'upstream_proxy', revamped_at: '2026-10-15' },
    })
    expect(formyOwnedRecord(file, coverOf(SLUG, '0123abcd')).image_url)
      .toBe(`https://assets.formy.co.il/media/templates/${SLUG}-cover.0123abcd.jpg`)
    expect(formyOwnedRecord(ownedFileFor(SLUG, {}, { publicly_listed: false })).publicly_listed).toBe(false)
    expect(file).toEqual(before)
  })

  it('is recognized as owned as a file, a record and a card-index entry', () => {
    const file = ownedFileFor(SLUG)
    const [card] = buildTemplateCardIndex(new Map([[SLUG, file]]), { covers: new Map() }).local

    expect([file, formyOwnedRecord(file), card].map(isFormyOwned)).toEqual([true, true, true])
  })

  it.each([
    ['a legacy file', { schema: 1, he: { name: 'שם' } }],
    ['a legacy local record', { slug: 'x', name: 'x', structure: {} }],
    ['an API record', { id: 7, slug: 'x', creator_id: null, from_prod: true }],
    ['a retired origin', { origin: 'formy_original' }],
    ['another provenance', { provenance: { origin: 'upstream' } }],
    ['null', null],
    ['undefined', undefined],
  ])('is not confused with %s', (_, value) => {
    expect(isFormyOwned(value)).toBe(false)
  })
})

describe('owned files among the others', () => {
  const legacyHe = { schema: 1, he: { name: 'עברית', short_description: 'תקציר', description: '<p>תיאור</p>' } }
  const legacyLocal = {
    schema: 1,
    he: { name: 'מקומית' },
    fallback: { slug: 'b-local', name: 'Local', short_description: 'A local one', description: '<p>own</p>', structure: { properties: [] } },
    local_order: 2,
  }
  // In reverse slug order, so the order the readers give is their own.
  const files = new Map<string, any>([
    ['e-owned', ownedFileFor('e-owned', { replaced: 'formy_db' })],
    ['d-owned', ownedFileFor('d-owned', { replaced: 'local_only' })],
    ['c-owned', ownedFileFor('c-owned', { local_order: 1 })],
    ['b-local', legacyLocal],
    ['a-legacy', legacyHe],
  ])
  const covers = new Map([['c-owned', coverOf('c-owned', 'abcdef01')]])
  const coverUrl = 'https://assets.formy.co.il/media/templates/c-owned-cover.abcdef01.jpg'

  it('lists owned templates as local ones, numbered first and then by slug', () => {
    const records = localTemplateRecords(files, { covers })

    expect(records.map((record: any) => record.slug)).toEqual(['c-owned', 'b-local', 'd-owned', 'e-owned'])
    expect(records[0]).toEqual(formyOwnedRecord(files.get('c-owned'), covers.get('c-owned')))
    expect(records[1]).toBe(legacyLocal.fallback)
    expect(records.map((record: any) => record.image_url)).toEqual([coverUrl, undefined, TEMPLATE_COVER_FALLBACK_IMAGE_URL, TEMPLATE_COVER_FALLBACK_IMAGE_URL])
  })

  it('counts an owned record as its own Hebrew content', () => {
    const he = ownTemplateHeContent(files, { covers })

    expect(Object.keys(he).sort()).toEqual(['a-legacy', 'b-local', 'c-owned', 'd-owned', 'e-owned'])
    expect(he['a-legacy']).toBe(legacyHe.he)
    expect(he['c-owned']).toEqual(formyOwnedRecord(files.get('c-owned'), covers.get('c-owned')))
  })

  it('gives an owned template\'s card its cover, and its search its description', () => {
    const index = buildTemplateCardIndex(files, { covers })
    const searchText = buildTemplateSearchText(files, { covers })
    const { template } = files.get('c-owned')

    expect(index.he['c-owned']).toEqual({ name: template.name, short_description: template.short_description, image_url: coverUrl })
    expect(index.local.map((card: any) => [card.slug, isFormyOwned(card)]))
      .toEqual([['c-owned', true], ['b-local', false], ['d-owned', true], ['e-owned', true]])
    expect(searchText.he['c-owned']).toBe(template.description)
    expect(searchText.inherit['c-owned']).toBe(template.description)
  })

  it('renders an owned template\'s card as its page would, from any list', () => {
    const built = buildTemplateCardIndex(files, { covers })
    const index = { he: built.he, ownHe: built.he, local: built.local }
    const he = ownTemplateHeContent(files, { covers })
    const record = formyOwnedRecord(files.get('c-owned'), covers.get('c-owned'))
    const apiSummary = { id: 7, slug: 'c-owned', name: 'English', short_description: 'English', image_url: 'https://api.example/a.png', is_new: true }
    const mismatches = [apiSummary, { slug: 'c-owned' }, record].filter((base) => {
      const [card] = localizeTemplateCards([base], index)
      return !isDeepStrictEqual(card, projectTemplateCard(localizeTemplate(base, he['c-owned'])))
    })

    expect(mismatches).toEqual([])
    const [fromApi] = localizeTemplateCards([apiSummary], index)
    expect(fromApi).toMatchObject({ name: record.name, short_description: record.short_description, image_url: coverUrl })
  })
})

describe('owned files on disk', () => {
  let root: string
  const dirOf = (name: string) => join(root, name)
  const write = (dir: string, slug: string, value: unknown) =>
    writeFileSync(join(dirOf(dir), `${slug}.json`), typeof value === 'string' ? value : JSON.stringify(value, null, 2))

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'formy-owned-'))
    for (const name of ['content', 'covers', 'pages']) mkdirSync(dirOf(name))
  })
  afterEach(() => rmSync(root, { recursive: true, force: true }))

  it('reads a valid owned file, and names an invalid one', () => {
    write('content', SLUG, ownedFileFor(SLUG))
    expect(isFormyOwned(readTemplateContentFiles({ dir: dirOf('content') }).get(SLUG))).toBe(true)

    write('content', SLUG, ownedFileFor(SLUG, {}, { image_url: '/a.jpg' }))
    expect(() => readTemplateContentFiles({ dir: dirOf('content') })).toThrow(`data/templates/content/${SLUG}.json: "template" sets image_url`)
  })

  it('reads a cover, null without one, and names a malformed one', () => {
    expect(readTemplateCover(SLUG, { dir: dirOf('covers') })).toBeNull()
    write('covers', SLUG, coverOf(SLUG, '0123abcd'))
    expect(readTemplateCover(SLUG, { dir: dirOf('covers') })).toEqual(coverOf(SLUG, '0123abcd'))
    expect(readTemplateCoverFiles({ dir: dirOf('covers') })).toEqual(new Map([[SLUG, coverOf(SLUG, '0123abcd')]]))
    expect(readTemplateCoverFiles({ dir: dirOf('no-such-dir') })).toEqual(new Map())

    write('covers', 'broken', '{"schema": 1,')
    expect(() => readTemplateCoverFiles({ dir: dirOf('covers') })).toThrow('data/templates/covers/broken.json')
  })

  it('builds the card index from the covers beside the content', () => {
    write('content', SLUG, ownedFileFor(SLUG))
    write('covers', SLUG, coverOf(SLUG, '0123abcd'))
    const plugin = templateCatalogVitePlugin({ dir: `${dirOf('content')}${sep}` })
    const code = plugin.load(plugin.resolveId(TEMPLATE_CARD_INDEX_ID) as string) as string
    const index = JSON.parse(JSON.parse(code.slice('export default JSON.parse('.length, -')\n'.length)))

    expect(index.he[SLUG].image_url).toBe(`https://assets.formy.co.il/media/templates/${SLUG}-cover.0123abcd.jpg`)
    expect(index.local[0].provenance).toEqual({ origin: 'formy', replaced: 'upstream_proxy', revamped_at: '2026-10-15' })
  })

  it('needs content of its own for a slug that borrows an owned template\'s', () => {
    const [alias, source] = ['borrowing-form-template', 'owned-source-form-template']
    const aliases = { [alias]: source }
    write('content', source, ownedFileFor(source))
    expect(() => readTemplateContentFiles({ dir: dirOf('content'), aliases })).toThrow(`give ${alias} a file of its own`)

    write('content', alias, { schema: 1, he: { name: 'שם' } })
    expect(readTemplateContentFiles({ dir: dirOf('content'), aliases }).size).toBe(2)

    write('content', alias, ownedFileFor(alias))
    expect(readTemplateContentFiles({ dir: dirOf('content'), aliases }).size).toBe(2)
  })

  it('keeps template fields out of an owned template\'s page override', () => {
    write('content', SLUG, ownedFileFor(SLUG))
    write('content', 'legacy-template', { schema: 1, he: { name: 'שם' } })
    write('pages', SLUG, { seo_title: 'כותרת', description: '<p>גוף</p>', official_source: { name: 'מקור' } })
    write('pages', 'legacy-template', { seo_title: 'כותרת' })
    const files = readTemplateContentFiles({ dir: dirOf('content') })

    expect(ownedTemplatePageOverrideProblems(files, { dir: dirOf('pages') })).toEqual([
      `data/templates/pages/${SLUG}.json: seo_title is a template field, and this template is owned: this lives in content/${SLUG}.json → template`,
      `data/templates/pages/${SLUG}.json: description is a template field, and this template is owned: this lives in content/${SLUG}.json → template`,
    ])
  })
})

describe('the repository\'s owned templates', () => {
  it('keep template fields out of their page overrides', () => {
    expect(ownedTemplatePageOverrideProblems(readTemplateContentFiles())).toEqual([])
  })
})
