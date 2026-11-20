import { beforeEach, describe, expect, it, vi } from 'vitest'
import { templatesApi } from '../../api/templates.js'
import { fetchTemplateDetail } from '../../composables/query/useTemplates.js'
import { TEMPLATE_IMAGE_FIELDS, templateRenderHash } from '../../lib/seo/template-page-images.js'
import { TEMPLATE_CONTENT_ALIASES } from '../../lib/templates/template-content-aliases.js'
import { readTemplateContentFiles, templateContentEntry } from '../../lib/templates/template-content-files.mjs'
import { loadTemplateContent } from '../../lib/templates/template-content-registry.js'
import { resolveTemplateDetail, templatePageTransform } from '../../lib/templates/template-detail.js'
import { templateThumbForm, templateThumbFormHash } from '../../lib/templates/template-thumb-forms.js'

/**
 * A template card shows its page's phone figure only while the page would
 * show it (lib/templates/template-thumb-forms.js): the server builds the
 * page's form from what the build keeps of the content file and the API's
 * record, and its hash of the form's first screen must equal the page's for
 * each kind of API answer.
 */

vi.mock('../../api/templates.js', () => ({
  templatesApi: { get: vi.fn(), list: vi.fn() },
}))

const files = readTemplateContentFiles()
const slugs = [...files.keys()]

// What the server reads: the build hands it the forms as JSON.
const thumbForm = (slug: string) => JSON.parse(JSON.stringify(templateThumbForm(slug, templateContentEntry(files, slug))))

const pageHash = async (slug: string, answer: () => Promise<unknown>) => {
  vi.mocked(templatesApi.get).mockImplementation(() => answer())
  const template: any = await fetchTemplateDetail(slug, { transform: templatePageTransform }).catch(() => null)
  return templateRenderHash(template?.structure)
}

// A record as the API might hold it: other copy, other settings, fields of
// other types, under the ids the Hebrew content names.
function apiRecord(slug: string, { reverse = false, author = false } = {}) {
  const entry: any = templateContentEntry(files, slug)
  const named = entry?.he?.structure?.properties || entry?.fallback?.structure?.properties || []
  const properties = named.map((field: any, index: number) => ({
    id: field?.id ?? `field_${index}`,
    type: index % 3 === 0 ? 'text' : field?.type ?? 'email',
    name: `Field ${index + 1}`,
    required: index % 2 === 0,
    help: 'Some help',
  }))
  return {
    slug,
    name: 'An English template',
    creator_id: author ? 7 : null,
    from_prod: !author,
    publicly_listed: true,
    structure: {
      title: 'An English title',
      description: '<p>An English description</p>',
      submit_button_text: 'Submit',
      color: '#123456',
      theme: 'notion',
      properties: reverse ? properties.reverse() : properties,
    },
  }
}

const ANSWERS: Record<string, (slug: string) => () => Promise<unknown>> = {
  'no record': () => () => Promise.reject({ statusCode: 404 }),
  'its local record': slug => () => Promise.resolve(templateContentEntry(files, slug)?.fallback ?? apiRecord(slug)),
  'another record': slug => () => Promise.resolve(apiRecord(slug)),
  'another record, its fields in another order': slug => () => Promise.resolve(apiRecord(slug, { reverse: true })),
  'an author\'s own record': slug => () => Promise.resolve(apiRecord(slug, { author: true })),
  'a record of another template': slug => () => Promise.resolve({ ...apiRecord(slug), slug: 'another-template' }),
  'something other than a record': slug => () => Promise.resolve([apiRecord(slug)]),
}

beforeEach(() => {
  vi.mocked(templatesApi.get).mockReset()
})

describe('the content file, as the server gets it', () => {
  it('is what the app\'s registry loads for every template, alias and unknown slug', async () => {
    const asked = [...slugs, ...Object.keys(TEMPLATE_CONTENT_ALIASES), 'no-such-template-anywhere']
    expect(slugs.length).toBeGreaterThan(100)
    for (const slug of asked) {
      expect(templateContentEntry(files, slug), slug).toStrictEqual(await loadTemplateContent(slug))
    }
  })
})

describe.each(Object.entries(ANSWERS))('every template\'s form, when the API answers %s', (_, answer) => {
  it('is the form its page renders', async () => {
    let compared = 0
    for (const slug of slugs) {
      const respond = answer(slug)
      const page = await pageHash(slug, respond)
      const record = await respond().catch(() => null)
      expect(templateThumbFormHash(slug, record, thumbForm(slug)), slug).toBe(page)
      if (page) compared++
    }
    expect(compared).toBeGreaterThan(50)
  })
})

describe('a template whose API record has no fields', () => {
  it('has no thumbnail when its page fills in the local record\'s fields, which the build does not keep', async () => {
    const empty = (slug: string) => ({ ...apiRecord(slug), structure: { properties: [] } })
    let standIns = 0
    for (const slug of slugs) {
      const form = thumbForm(slug)
      if (Object.hasOwn(form, 'fixed')) continue
      const hash = templateThumbFormHash(slug, empty(slug), form)
      if (form.standIn) {
        standIns++
        expect(hash, slug).toBeNull()
      } else {
        expect(hash, slug).toBe(await pageHash(slug, () => Promise.resolve(empty(slug))))
      }
    }
    expect(standIns).toBeGreaterThan(0)
  })
})

describe('the Hebrew content the build keeps', () => {
  const SLUG = 'synthetic-thumb-form-template'
  // Hebrew content names a field's copy; its type and the rest come from the record.
  const field = (id: string | null, name: string) => (id ? { id, name } : { name })
  const record = {
    slug: SLUG,
    creator_id: null,
    from_prod: true,
    structure: {
      color: '#64748b',
      title: 'English title',
      properties: Array.from({ length: 14 }, (__, index) => ({ id: `f${index}`, type: index % 2 ? 'email' : 'phone_number', name: `Field ${index}` })),
    },
  }
  const pageOf = (he: object) => templateRenderHash(resolveTemplateDetail(SLUG, record, { he, fallback: null }, { transform: templatePageTransform })?.structure)
  const formOf = (he: object) => templateThumbForm(SLUG, { he, fallback: null })

  it('is the first screen\'s settings and fields, empty ones in their places, and gives the page\'s form', () => {
    const properties = [
      field('f1', 'שם'),
      null,
      field(null, 'בלי מזהה'),
      ...Array.from({ length: 6 }, (__, index) => field(`f${index + 3}`, `שדה ${index}`)),
      field('f12', 'מעבר למסך הראשון'),
      field('f13', 'עוד אחד'),
    ]
    const he = { name: 'תבנית', structure: { title: 'כותרת', color: null, hide_title: false, layout_notes: 'not a setting', properties } }
    const form = formOf(he)
    expect(form.he).toEqual({ structure: { title: 'כותרת', color: null, hide_title: false, properties: properties.slice(0, TEMPLATE_IMAGE_FIELDS + 1) } })
    expect(templateThumbFormHash(SLUG, record, form)).toBe(pageOf(he))
  })

  it('tells apart an edit of a field\'s id alone', () => {
    const he = { structure: { properties: [field('f0', 'טלפון'), field('f1', 'דוא"ל')] } }
    const swapped = { structure: { properties: [field('f1', 'טלפון'), field('f0', 'דוא"ל')] } }
    const before = templateThumbFormHash(SLUG, record, formOf(he))
    const after = templateThumbFormHash(SLUG, record, formOf(swapped))
    expect(after).not.toBe(before)
    expect(before).toBe(pageOf(he))
    expect(after).toBe(pageOf(swapped))
  })

  it('is empty without a structure, and none without Hebrew content, as the page has no form then', () => {
    expect(formOf({ name: 'רק שם' }).he).toEqual({})
    expect(templateThumbForm(SLUG, { he: null, fallback: null })).toEqual({ he: null, base: null, standIn: false, noRecord: null })
    expect(templateThumbFormHash(SLUG, record, templateThumbForm(SLUG, null))).toBeNull()
  })

  it('keeps only what the local record says of how the page treats the template', () => {
    const fallback = { ...record, name: 'Name', description: 'Long text', publicly_listed: true, structure: record.structure }
    const form = templateThumbForm(SLUG, { he: { structure: { properties: [] } }, fallback })
    expect(form.base).toEqual({ slug: SLUG, creator_id: null, from_prod: true, publicly_listed: true })
    expect(form.standIn).toBe(true)
  })
})
