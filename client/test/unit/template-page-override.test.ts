import { describe, expect, it } from 'vitest'
import {
  TEMPLATE_FIELD_OVERRIDES,
  applyTemplatePageOverride,
  isGovernmentUrl,
  mergeCitations,
  officialSourceIsBasedOn,
  officialSourceUrlRemap,
  remapJsonLdStrings,
  resolveOfficialSource,
  templateSourceCitations,
} from '~/lib/templates/template-page-override.js'
import {
  israelToday,
  readTemplatePageOverride,
  unsafeHtmlProblems,
  validateTemplatePageOverride,
} from '~/lib/templates/template-page-validation.js'
import { FIXTURE_PAGE_SLUG, templatePageOverrideFixture } from '../fixtures/template-page-files'

// The per-template page override (client/data/templates/README.md): merged
// last over every localized source of one page, field by field.

const TODAY = '2026-10-13'
const errorsOf = (data: unknown, options: Record<string, unknown> = {}) =>
  validateTemplatePageOverride(data, { slug: FIXTURE_PAGE_SLUG, today: TODAY, ...options }).errors
const withField = (field: string, value: unknown) => ({ schema: 1, slug: FIXTURE_PAGE_SLUG, [field]: value })

describe('page override file shape', () => {
  it('accepts every field of the contract', () => {
    expect(errorsOf(templatePageOverrideFixture())).toEqual([])
  })

  it('makes every field optional, the slug and schema included', () => {
    expect(errorsOf({})).toEqual([])
    expect(validateTemplatePageOverride({}, { slug: FIXTURE_PAGE_SLUG, today: TODAY }).warnings).toEqual([
      'schema is missing; write "schema": 1',
    ])
    expect(readTemplatePageOverride({ h1: 'כותרת' }, { slug: FIXTURE_PAGE_SLUG })).toEqual({
      h1: 'כותרת',
      schema: 1,
      slug: FIXTURE_PAGE_SLUG,
    })
    expect(errorsOf({}, { slug: undefined })).toEqual(['slug is required when the file name is unknown'])
  })

  it('refuses a misspelt field instead of silently changing nothing', () => {
    expect(errorsOf({ ...withField('h1', 'כותרת'), seoTitle: 'כותרת' })).toEqual([
      'unknown field "seoTitle" (a misspelt field would silently change nothing)',
    ])
    expect(readTemplatePageOverride({ seoTitle: 'x' }, { slug: FIXTURE_PAGE_SLUG })).toBeNull()
  })

  it('refuses a file named after another template', () => {
    expect(errorsOf(templatePageOverrideFixture('another-template'))).toContain(
      `slug "another-template" does not match the file name "${FIXTURE_PAGE_SLUG}.json"`,
    )
  })

  it('holds the SERP title and description to the site\'s budgets', () => {
    expect(errorsOf(withField('seo_title', 'א'.repeat(80)))[0]).toMatch(/^seo_title renders as \d+ characters/)
    expect(errorsOf(withField('seo_description', 'קצר מדי.'))[0]).toBe('seo_description is 8 characters; it must be 120-155')
    expect(errorsOf(withField('seo_title', '<b>כותרת</b> עם תגית'))).toContain('seo_title must be plain text, without HTML')
  })

  it('keeps plain-text fields plain, and the intro short', () => {
    expect(errorsOf(withField('h1', '<em>כותרת</em>'))).toEqual(['h1 must be plain text, without HTML'])
    expect(errorsOf(withField('intro', 'א'.repeat(321)))).toEqual(['intro is 321 characters; the limit is 320'])
    expect(errorsOf(withField('short_description', '  '))).toEqual(['short_description must be non-empty text'])
    expect(errorsOf(withField('download_label', 'הורדה'))).toEqual([])
  })

  it('lets only safe HTML into the page body and the answers', () => {
    expect(errorsOf(withField('description', '<h2 id="a">כותרת</h2><p>טקסט</p>'))).toEqual([])
    expect(errorsOf(withField('description', '<script>alert(1)</script>'))[0]).toMatch(/^description contains an element that is not allowed/)
    expect(errorsOf(withField('description', '<p onclick="x()">טקסט</p>'))).toEqual(['description contains an inline event handler'])
    expect(errorsOf(withField('description', '<a href="javascript:alert(1)">x</a>'))).toEqual(['description contains a script or data URL'])
    expect(errorsOf(withField('description', '<h1>שנייה</h1>'))).toEqual(['description contains an <h1>; the page owns the only one, start at <h2>'])
    expect(validateTemplatePageOverride(withField('description', '<h2>בלי מזהה</h2>'), { slug: FIXTURE_PAGE_SLUG, today: TODAY }).warnings)
      .toEqual(['description has 1 <h2>/<h3> without an id; the page links to sections by id'])
    expect(errorsOf(withField('questions', [{ question: 'ש?', answer: '<iframe src="https://x"></iframe>' }]))[0])
      .toMatch(/^questions\[0\]\.answer contains an element that is not allowed/)
    expect(unsafeHtmlProblems('<h1>x</h1>', { allowH1: true })).toEqual([])
  })

  it('checks the visible FAQ', () => {
    expect(errorsOf(withField('questions', []))).toEqual(['questions must be a non-empty array'])
    expect(errorsOf(withField('questions', [{ question: 'ש?', answer: 'ת.' }, { question: 'ש?', answer: 'ת2.' }])))
      .toEqual(['questions[1] repeats a question'])
    expect(errorsOf(withField('questions', [{ question: 'ש?', answer: 'ת.', id: 1 }]))).toEqual(['questions[0] has an unknown field "id"'])
    expect(errorsOf(withField('questions', [{ question: 'ש?' }]))).toEqual(['questions[0].answer is required'])
  })

  it('checks the sources', () => {
    expect(errorsOf(withField('sources', [{ title: 'מקור', url: 'http://www.gov.il/x' }]))).toEqual(['sources[0].url must be an https:// URL'])
    expect(errorsOf(withField('sources', [{ title: 'א', url: 'https://a.example/x' }, { title: 'ב', url: 'https://a.example/x' }])))
      .toEqual(['sources[1].url is listed twice'])
    expect(errorsOf(withField('sources', [{ title: 'מקור', url: 'https://a.example/x', accessed: '20/10/2026' }])))
      .toEqual(['sources[0].accessed must be a real YYYY-MM-DD date'])
    expect(errorsOf(withField('sources', [{ title: 'מקור', url: 'https://a.example/x', link: 'x' }])))
      .toEqual(['sources[0] has an unknown field "link"'])
  })

  it('checks related templates, keywords and the download', () => {
    expect(errorsOf(withField('related_templates', [FIXTURE_PAGE_SLUG]))).toEqual(['related_templates[0] is the page itself'])
    expect(errorsOf(withField('related_templates', ['a-template', 'a-template']))).toEqual(['related_templates[1] is listed twice'])
    expect(errorsOf(withField('related_templates', ['Not A Slug']))).toEqual(['related_templates[0] must be a template slug'])
    expect(validateTemplatePageOverride(withField('related_templates', ['unknown-template']), {
      slug: FIXTURE_PAGE_SLUG, today: TODAY, knownSlugs: new Set(['known-template']),
    }).warnings).toEqual(['related_templates[0] "unknown-template" is not in the local catalog; check that it exists'])
    expect(errorsOf(withField('keywords', ['אחד, שניים']))).toEqual(['keywords[0] must be one plain phrase without commas'])
    expect(errorsOf(withField('keywords', ['אחד', 'אחד']))).toEqual(['keywords[1] is listed twice'])
    expect(errorsOf(withField('download_url', '/files/forms/synthetic.pdf'))).toEqual([])
    expect(errorsOf(withField('download_url', 'http://www.gov.il/x.pdf'))).toEqual(['download_url must be an https:// URL or a /files/... path on this site'])
  })

  it('dates a review no later than today in Israel', () => {
    expect(errorsOf(withField('last_reviewed', TODAY))).toEqual([])
    expect(errorsOf(withField('last_reviewed', '2026-10-14'))).toEqual(['last_reviewed 2026-10-14 is in the future'])
    expect(errorsOf(withField('last_reviewed', '2026-13-01'))).toEqual(['last_reviewed must be a real YYYY-MM-DD date'])
    // 23:30 UTC on 13 October is already 14 October in Israel.
    expect(israelToday(new Date('2026-10-13T23:30:00Z'))).toBe('2026-10-14')
    expect(israelToday(new Date('2026-10-13T12:00:00Z'))).toBe('2026-10-13')
  })

  it('checks the official source', () => {
    expect(errorsOf(withField('official_source', {}))).toEqual(['official_source must be an object with url, name, publisher and/or date_modified'])
    expect(errorsOf(withField('official_source', { url: 'http://www.gov.il/x' }))).toEqual(['official_source.url must be an https:// URL'])
    expect(errorsOf(withField('official_source', { date_modified: '9.8.2026' }))).toEqual(['official_source.date_modified must be a real YYYY-MM-DD date'])
    expect(errorsOf(withField('official_source', { owner: 'x' }))).toEqual(['official_source has an unknown field "owner"'])
  })

  it('checks the online service', () => {
    expect(errorsOf(withField('online_service', { url: 'https://www.gov.il/he/service/x', label: 'לשירות המקוון' }))).toEqual([])
    expect(errorsOf(withField('online_service', 'https://www.gov.il/he/service/x'))).toEqual(['online_service must be an object with url and label'])
    expect(errorsOf(withField('online_service', { url: 'https://example.com/x', label: 'לשירות' }))).toEqual(['online_service.url must be an https:// URL on gov.il'])
    expect(errorsOf(withField('online_service', { url: 'http://www.gov.il/x', label: 'לשירות' }))).toEqual(['online_service.url must be an https:// URL on gov.il'])
    expect(errorsOf(withField('online_service', { url: 'https://secapp.taxes.gov.il/x', label: '<b>לשירות</b>' }))).toEqual(['online_service.label must be plain text'])
    expect(errorsOf(withField('online_service', { url: 'https://www.gov.il/x', label: 'א'.repeat(41) }))).toEqual(['online_service.label is 41 characters; the limit is 40'])
    expect(errorsOf(withField('online_service', { url: 'https://www.gov.il/x', label: 'לשירות', note: 'x' }))).toEqual(['online_service has an unknown field "note"'])
  })
})

describe('applying a page override', () => {
  const template = {
    slug: FIXTURE_PAGE_SLUG,
    name: 'שם מהקטלוג',
    seo_title: 'כותרת מהקטלוג',
    short_description: 'תיאור מהקטלוג',
    questions: [{ question: 'שאלה מהקטלוג?', answer: 'תשובה.' }],
    related_templates: ['catalog-related'],
  }

  it('replaces only the fields the file contains', () => {
    const merged = applyTemplatePageOverride(template, { slug: FIXTURE_PAGE_SLUG, h1: 'כותרת מהקובץ', questions: [] })
    expect(merged).toEqual({ ...template, h1: 'כותרת מהקובץ', questions: [] })
    expect(template.short_description).toBe('תיאור מהקטלוג')
  })

  it('returns the same object when there is nothing to apply', () => {
    expect(applyTemplatePageOverride(template, null)).toBe(template)
    expect(applyTemplatePageOverride(template, { slug: FIXTURE_PAGE_SLUG, intro: 'פתיח', keywords: ['א'] })).toBe(template)
    // A file of another template never touches this one.
    expect(applyTemplatePageOverride(template, { slug: 'another-template', h1: 'x' })).toBe(template)
  })

  it('merges every localized template field the contract names', () => {
    const override = Object.fromEntries(TEMPLATE_FIELD_OVERRIDES.map(field => [field, `override ${field}`]))
    const merged = applyTemplatePageOverride(template, { slug: FIXTURE_PAGE_SLUG, ...override })
    for (const field of TEMPLATE_FIELD_OVERRIDES) expect(merged[field], field).toBe(`override ${field}`)
    expect(merged.name).toBe('שם מהקטלוג')
  })
})

describe('sources and the official source in structured data', () => {
  it('cites each visible source, with its publisher', () => {
    expect(templateSourceCitations(templatePageOverrideFixture().sources)).toEqual([
      {
        '@type': 'WebPage',
        name: 'מקור סינתטי ראשון',
        url: 'https://www.gov.il/he/departments/synthetic-guide',
        publisher: { '@type': 'GovernmentOrganization', name: 'רשות סינתטית' },
      },
      { '@type': 'DigitalDocument', name: 'מקור סינתטי שני', url: 'https://www.btl.gov.il/synthetic.pdf' },
    ])
    expect(templateSourceCitations(undefined)).toEqual([])
    expect(isGovernmentUrl('https://www.gov.il/x')).toBe(true)
    expect(isGovernmentUrl('https://gov.il.example.com/x')).toBe(false)
  })

  it('lists each cited URL once, the page\'s own sources first', () => {
    const first = [{ '@type': 'WebPage', url: 'https://a.example/1' }]
    const existing = [{ '@type': 'WebPage', url: 'https://a.example/1', name: 'dup' }, 'https://a.example/2']
    expect(mergeCitations(first, existing)).toEqual([first[0], 'https://a.example/2'])
    expect(mergeCitations([], { url: 'https://a.example/3' })).toEqual([{ url: 'https://a.example/3' }])
  })

  it('puts the file\'s official source over the registry entry, field by field', () => {
    const registry = { authority: 'רשות המסים', officialUrl: 'https://www.gov.il/old', pdfUrl: 'https://www.gov.il/old.pdf' }
    const override = templatePageOverrideFixture()
    const source = resolveOfficialSource(registry, override.official_source)
    expect(source).toMatchObject({
      authority: 'רשות סינתטית',
      officialUrl: 'https://www.gov.il/he/service/synthetic-form',
      name: 'טופס סינתטי',
      dateModified: '2026-08-09',
      pdfUrl: 'https://www.gov.il/old.pdf',
    })
    expect(resolveOfficialSource(registry, null)).toBe(registry)
    expect(officialSourceIsBasedOn(source)).toEqual({
      '@type': 'WebPage',
      name: 'טופס סינתטי',
      url: 'https://www.gov.il/he/service/synthetic-form',
      publisher: { '@type': 'GovernmentOrganization', name: 'רשות סינתטית' },
      dateModified: '2026-08-09',
    })
    expect(officialSourceIsBasedOn(null)).toBeNull()

    const remap = officialSourceUrlRemap(registry, override)
    expect(remap).toEqual({
      'https://www.gov.il/old': 'https://www.gov.il/he/service/synthetic-form',
      'https://www.gov.il/old.pdf': 'https://www.gov.il/BlobFolder/synthetic.pdf',
    })
    expect(officialSourceUrlRemap(registry, {})).toBeNull()
    expect(remapJsonLdStrings({ a: ['https://www.gov.il/old', 'see https://www.gov.il/old'], b: 1 }, remap)).toEqual({
      a: ['https://www.gov.il/he/service/synthetic-form', 'see https://www.gov.il/old'],
      b: 1,
    })
  })
})

describe('an owned template\'s page override', () => {
  const lives = (field: string) =>
    `${field} is a template field, and this template is owned: this lives in content/${FIXTURE_PAGE_SLUG}.json → template`
  const fixture = templatePageOverrideFixture() as Record<string, unknown>

  it('rejects seo_title, and says where it lives', () => {
    const page = withField('seo_title', fixture.seo_title)
    expect(errorsOf(page, { owned: true })).toEqual([lives('seo_title')])
    expect(errorsOf(page)).toEqual([])
  })

  it('rejects every template field, with one error naming it', () => {
    expect(TEMPLATE_FIELD_OVERRIDES.filter(field => fixture[field] === undefined)).toEqual([])
    for (const field of TEMPLATE_FIELD_OVERRIDES) {
      expect(errorsOf(withField(field, fixture[field]), { owned: true }), field).toEqual([lives(field)])
      expect(errorsOf(withField(field, fixture[field])), field).toEqual([])
    }
    const owned = errorsOf(fixture, { owned: true }).filter((error: string) => error.includes('this template is owned'))
    expect(owned).toEqual(TEMPLATE_FIELD_OVERRIDES.map(lives))
  })

  it('names the slug the file declares when the caller gives none', () => {
    const { errors } = validateTemplatePageOverride(withField('h1', fixture.h1), { today: TODAY, owned: true })
    expect(errors).toContain(lives('h1'))
  })
})
