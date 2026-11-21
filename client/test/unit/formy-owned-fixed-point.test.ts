import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fetchTemplateDetail, prepareTemplateCatalog } from '../../composables/query/useTemplates.js'
import { templatesApi } from '../../api/templates.js'
import { formyOwnedRecord, isFormyOwned } from '../../lib/templates/formy-owned.js'
import { localizeTemplateCards } from '../../lib/templates/template-card-index.js'
import {
  localTemplateRecords,
  ownTemplateHeContent,
  readTemplateContentFiles,
  readTemplateCoverFiles,
  templateContentFileError,
} from '../../lib/templates/template-content-files.mjs'
import { localizeTemplate, localizeTemplateCard, projectTemplateCard } from '../../lib/templates/template-localization.js'
import { templateSearchDescription } from '../../lib/templates/template-search-text.js'
import { buildTemplateCardIndex, buildTemplateSearchText } from '../../scripts/templates/template-catalog-vite-plugin.mjs'

// The fixed point of a Formy-owned template (data/templates/README.md, "Owned
// templates"). Its file is the template, already Hebrew, so every path that
// renders it hands back the record the file derives, and rendering that again
// changes nothing: its page, the form "use this template" creates, its card in
// any list and its search text. Every owned file in the repository runs these
// checks beside the synthetic ones below, so each owned file added later is
// held to them by name.

const synthetic = vi.hoisted(() => new Map<string, unknown>())

vi.mock('../../api/templates.js', () => ({
  templatesApi: { get: vi.fn(), list: vi.fn() },
}))
// The app's registry for the repository's files. A synthetic file gets the
// answer the registry gives an owned file (template-content-registry.js).
vi.mock('../../lib/templates/template-content-registry.js', async (importOriginal) => {
  const registry: any = await importOriginal()
  return {
    ...registry,
    loadTemplateContent: (slug: string) => (
      synthetic.has(slug) ? Promise.resolve(synthetic.get(slug)) : registry.loadTemplateContent(slug)
    ),
  }
})

const STRUCTURE_BASE = { language: 'he', layout_rtl: true }

// Only what an owned file must hold.
const minimalFile = {
  schema: 1,
  origin: 'formy',
  replaced: 'upstream_proxy',
  revamped_at: '2026-10-15',
  template: {
    slug: 'fixed-point-minimal-form-template',
    name: 'טופס מינימלי',
    short_description: 'רק מה שקובץ בבעלות Formy חייב להכיל.',
    description: '<p>טופס עם שדה אחד בלבד.</p>',
    types: [],
    industries: [],
    related_templates: [],
    questions: [],
    structure: { ...STRUCTURE_BASE, properties: [{ id: 'full_name', type: 'text', name: 'שם מלא' }] },
  },
}

// Every optional key, and a form with options, help, logic and a signature.
const fullFile = {
  schema: 1,
  origin: 'formy',
  replaced: 'local_only',
  revamped_at: '2026-10-14',
  local_order: 7,
  template: {
    slug: 'fixed-point-full-form-template',
    id: 'fallback-fixed-point-full-form-template',
    creator_id: null,
    from_prod: false,
    publicly_listed: true,
    name: 'בקשה להחלפת משמרת',
    h1: 'טופס בקשה להחלפת משמרת',
    short_description: 'העובד מבקש להחליף משמרת, והמנהל מאשר או דוחה.',
    description: '<h2 id="about">על הטופס</h2><p>העובד ממלא את הפרטים, והמנהל הישיר מאשר.</p>',
    seo_title: 'טופס בקשה להחלפת משמרת | Formy',
    seo_description: 'טופס מקוון שבו עובד מבקש להחליף משמרת עם עמית.',
    seo_keywords: ['החלפת משמרת', 'טופס עובדים'],
    fill_cta_label: 'למילוי הטופס',
    fill_cta_url: '/forms/create?template=fixed-point-full-form-template',
    download_label: 'להורדת הטופס',
    download_url: '/downloads/fixed-point-full-form-template.pdf',
    types: ['request_forms'],
    industries: ['hr_forms'],
    related_templates: ['form-101'],
    taxonomy: { types: ['request_forms'], industries: ['hr_forms'] },
    questions: [
      { question: 'מי מאשר את ההחלפה?', answer: 'המנהל הישיר של שני העובדים.' },
      { question: 'אפשר לבטל בקשה?', answer: 'כן, עד שהמנהל מאשר אותה.' },
    ],
    structure: {
      ...STRUCTURE_BASE,
      submit_button_text: 'שליחת הבקשה',
      submitted_text: '<p>הבקשה נשלחה למנהל.</p>',
      properties: [
        { id: 'intro', type: 'nf-text', content: '<p>מלאו את פרטי המשמרת.</p>' },
        { id: 'full_name', type: 'text', name: 'שם מלא', required: true, placeholder: 'ישראל ישראלי', help: 'כפי שמופיע בתלוש השכר' },
        {
          id: 'department',
          type: 'select',
          name: 'מחלקה',
          select: { options: [{ id: 'הנהלה', name: 'הנהלה' }, { id: 'תפעול', name: 'תפעול' }] },
        },
        {
          id: 'days',
          type: 'multi_select',
          name: 'ימים מועדפים',
          multi_select: { options: [{ id: 'ראשון', name: 'ראשון' }, { id: 'שני', name: 'שני' }] },
        },
        { id: 'shift_date', type: 'date', name: 'תאריך המשמרת', required: true },
        {
          id: 'reason',
          type: 'text',
          name: 'סיבת הבקשה',
          multi_lines: true,
          hidden: true,
          logic: {
            conditions: {
              operatorIdentifier: 'and',
              children: [{
                identifier: 'department',
                value: { operator: 'equals', property_meta: { id: 'department', type: 'select' }, value: 'תפעול' },
              }],
            },
            actions: ['show-block'],
          },
        },
        { id: 'signature', type: 'signature', name: 'חתימת העובד', required: true },
      ],
    },
  },
}

// Unlisted, and once a row of Formy's own templates table.
const unlistedFile = {
  ...minimalFile,
  replaced: 'formy_db',
  revamped_at: '2026-10-13',
  template: {
    ...minimalFile.template,
    slug: 'fixed-point-unlisted-form-template',
    name: 'טופס שאינו ברשימות',
    publicly_listed: false,
  },
}

const SYNTHETIC_FILES = [minimalFile, fullFile, unlistedFile]

interface OwnedCase {
  label: string
  slug: string
  file: any
  cover: unknown
  record: any
  he: any
  index: any
  search: any
}

// Each owned file among `files`, with what the readers derive from all of them.
function ownedCases(files: Map<string, any>, covers: Map<string, unknown>, from: string): OwnedCase[] {
  const records = new Map(localTemplateRecords(files, { covers }).map((record: any) => [record.slug, record]))
  const he = ownTemplateHeContent(files, { covers })
  const index = buildTemplateCardIndex(files, { covers })
  const search = buildTemplateSearchText(files, { covers })
  return [...files]
    .filter(([, file]) => isFormyOwned(file))
    .map(([slug, file]) => ({
      label: `${slug} (${from})`,
      slug,
      file,
      cover: covers.get(slug) ?? null,
      record: records.get(slug),
      he: he[slug],
      index,
      search,
    }))
}

const repositoryFiles = readTemplateContentFiles()
const repositoryOwned = ownedCases(repositoryFiles, readTemplateCoverFiles(), 'repository')
const syntheticOwned = SYNTHETIC_FILES.flatMap(file => ownedCases(new Map([[file.template.slug, file]]), new Map(), 'synthetic'))

for (const file of SYNTHETIC_FILES) {
  synthetic.set(file.template.slug, { he: null, fallback: formyOwnedRecord(file, null) })
}

// What the API might still answer for an owned slug: the upstream record it
// proxied, or an older row.
const staleRecord = (slug: string) => ({
  id: 9123,
  slug,
  name: 'Stale name',
  short_description: 'A stale description',
  description: '<p>A stale description</p>',
  creator_id: null,
  from_prod: true,
  is_new: true,
  publicly_listed: true,
  questions: [{ question: 'Stale?', answer: 'Stale.' }],
  structure: { properties: [{ id: 'stale', type: 'text', name: 'Stale field' }] },
})

const API_ANSWERS: Record<string, (slug: string) => Promise<unknown>> = {
  'an older record': slug => Promise.resolve(staleRecord(slug)),
  'an outage': () => Promise.reject({ statusCode: 503 }),
  'a 404': () => Promise.reject({ statusCode: 404 }),
}

// The transforms the app hands detail(): the template page
// (pages/templates/[slug].vue) and "use this template"
// (pages/forms/create/index.vue and guest.vue).
const pageTransform = (template: any, { localize }: any) => (template?.publicly_listed === false ? template : localize(template))
const createTransform = (template: any, { localize }: any) => localize(template)

beforeEach(() => {
  vi.mocked(templatesApi.get).mockReset()
})

it('holds every owned file in the repository, and the synthetic ones, to the fixed point', () => {
  expect(repositoryOwned.map(owned => owned.slug))
    .toEqual([...repositoryFiles].filter(([, file]) => isFormyOwned(file)).map(([slug]) => slug))
  expect(syntheticOwned.map(owned => owned.slug)).toEqual(SYNTHETIC_FILES.map(file => file.template.slug))
  for (const { slug } of syntheticOwned) expect(repositoryFiles.has(slug)).toBe(false)
})

describe.each([...repositoryOwned, ...syntheticOwned])('$label', ({ slug, file, cover, record, he, index, search }) => {
  it('is a valid owned file', () => {
    expect(templateContentFileError(file, slug)).toBeNull()
  })

  it('derives one record: the reader\'s, the app\'s and its own Hebrew content', () => {
    expect(isFormyOwned(record)).toBe(true)
    expect(record).toStrictEqual(formyOwnedRecord(file, cover))
    expect(he).toStrictEqual(record)
  })

  it('localizes to itself, however often', () => {
    const before = structuredClone(record)
    const once = localizeTemplate(record, he)

    expect(once).toBe(record)
    expect(localizeTemplate(once, he)).toBe(record)
    expect(localizeTemplate(record, undefined)).toBe(record)
    expect(record).toStrictEqual(before)
  })

  it.each(Object.entries(API_ANSWERS))('renders its page from its file, whatever the API answers: %s', async (_, answer) => {
    vi.mocked(templatesApi.get).mockImplementation((requested: string) => answer(requested))

    expect(await fetchTemplateDetail(slug, { transform: pageTransform })).toStrictEqual(record)
  })

  it('creates its form from its file: "use this template" copies its own structure', async () => {
    vi.mocked(templatesApi.get).mockResolvedValue(staleRecord(slug))

    const created = await fetchTemplateDetail(slug, { transform: createTransform })

    expect(created).toStrictEqual(record)
    expect(created.structure).toStrictEqual(file.template.structure)
  })

  it('renders its card from its file in any list, and that card localizes to itself', () => {
    const own = index.local.find((card: any) => card.slug === slug)
    const card = { ...projectTemplateCard(record), local_only: true }

    expect(isFormyOwned(own)).toBe(true)
    for (const api of [[staleRecord(slug)], []]) {
      expect(localizeTemplateCards(prepareTemplateCatalog(api, {}, [own]), index)).toStrictEqual([card])
    }
    expect(prepareTemplateCatalog([staleRecord(slug)], { public_only: true }, [own]))
      .toHaveLength(record.publicly_listed === false ? 0 : 1)
    expect(localizeTemplateCard(projectTemplateCard(record), index.he[slug])).toStrictEqual(projectTemplateCard(record))
  })

  it('is searched by its own description', () => {
    expect(templateSearchDescription({ slug, local_only: true }, search)).toBe(record.description)
  })
})
