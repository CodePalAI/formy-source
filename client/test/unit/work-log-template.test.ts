import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { PDFDocument } from 'pdf-lib'
import { localizeTemplateForLocale, getTemplatePageFallback, ownTemplateContentHe } from '../support/template-content.js'
import { useTemplates } from '../../composables/query/useTemplates.js'
import { templatesApi } from '../../api/templates.js'
import { buildTemplateSitemapEntries } from '../../lib/templates/template-sitemap-entries.js'
import { FALLBACK_PLAN_MATRIX } from '../../lib/billing/plan-matrix.js'

vi.mock('@tanstack/vue-query', () => ({
  useQueryClient: () => ({ setQueryData: vi.fn() }),
  useQuery: (options: unknown) => options,
  useMutation: (options: unknown) => options,
}))
vi.mock('../../api/templates.js', () => ({ templatesApi: { get: vi.fn() } }))

const slug = 'work-log-form-template'
const base = getTemplatePageFallback(slug)
const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')
const expectedIds = ['header', 'date', 'worker-name', 'site-client', 'start-time', 'end-time', 'tasks', 'materials', 'issues', 'photos', 'signature'].map(id => `work-log-${id}`)

describe('work-log printable and daily reporting contract', () => {
  it.each(['original', 'absent', 'reordered'])('retains all semantic identities through the actual detail transform: %s', async (variant) => {
    const properties = variant === 'absent' ? [] : structuredClone(base.structure.properties)
    if (variant === 'reordered') properties.reverse()
    const source = { ...structuredClone(base), structure: { ...base.structure, properties } }
    const before = structuredClone(source)
    vi.mocked(templatesApi.get).mockResolvedValue(source)
    const result = await useTemplates().detail(slug, { transform: template => localizeTemplateForLocale(template, 'he') }).queryFn()
    expect(result.structure.properties.map(field => field.id)).toEqual(expectedIds)
    expect(result.structure.properties.map(field => field.type)).toEqual(base.structure.properties.map(field => field.type))
    expect(result.structure.properties.filter(field => field.required).map(field => field.id)).toEqual([
      'work-log-date', 'work-log-worker-name', 'work-log-site-client', 'work-log-tasks',
    ])
    expect(result.structure.layout_rtl).toBe(true)
    expect(result.structure.properties.every(field => field.hidden === false)).toBe(true)
    expect(localizeTemplateForLocale(result, 'he')).toEqual(result)
    expect(source).toEqual(before)
  })

  it('uses the final template content file, not obsolete base-layer promises', () => {
    const result = localizeTemplateForLocale(base, 'he')
    expect(result.download_url).toBe('/files/work-log-blank.pdf')
    expect(result.fill_cta_url).toBeNull()
    expect(result.fill_cta_label).toContain('דיגיטלי')
    expect(result.description).toContain('ללא הרשמה')
    // The text fields are this template's choice, not a limit of Formy: the
    // page says so and points to the calculated field that does the sum.
    expect(result.description).toContain('בתבנית הזו שדות השעות והחומרים הם טקסט')
    expect(result.description).toContain('<a href="/features/calculated-fields">שדה מחושב</a>')
    expect(result.description).toContain('אין מצב אופליין')
    expect(result.description).toContain('חתימת עובד אינה אישור לקוח')
    expect(result.description).toContain('אין הבטחה שתמונות מצורפות יוטמעו')
    expect(JSON.stringify(result)).not.toMatch(/סיכום שעות וחומרים לפי לקוח אוטומטית|עם השדות, השעות, התמונות והחתימה|מחתים את הלקוח/)
    // The guide was merged into this page and redirects here.
    expect(result.description).not.toContain('/blog/work-log-guide')
    for (const link of ['/solutions/field-service-forms', '/tools/work-hours-calculator', '/templates/work-completion-confirmation-form-template', '/pricing']) {
      expect(result.description).toContain(link)
    }
    expect(result.description).not.toMatch(/<h1\b/)
    expect(result.structure.properties[0].content).not.toMatch(/<h1\b/)
    const entries = buildTemplateSitemapEntries({ templateContent: ownTemplateContentHe })
    expect(entries).toContainEqual({ url: `/templates/${slug}`, label: result.name })
  })

  it('keeps uploads and signatures optional and separately gated', () => {
    const fields = ownTemplateContentHe[slug].structure.properties
    expect(fields.find(field => field.id === 'work-log-photos')).toMatchObject({ type: 'files', required: false })
    expect(fields.find(field => field.id === 'work-log-signature')).toMatchObject({ type: 'signature', required: false })
    expect(FALLBACK_PLAN_MATRIX.tiers.free.features.file_upload).toBe(false)
    expect(FALLBACK_PLAN_MATRIX.tiers.lite.features.file_upload).toBe(true)
    expect(FALLBACK_PLAN_MATRIX.tiers.free.limits.signed_submissions_limit).toBe(5)
    expect(fields.find(field => field.id === 'work-log-signature').help).toContain('עובד אינו חותם בשם הלקוח')
  })

  it('ships an actual one-page A4 PDF with a locally embedded Hebrew font source', async () => {
    const bytes = readFileSync(new URL('../../public/files/work-log-blank.pdf', import.meta.url))
    const pdf = await PDFDocument.load(bytes)
    expect(pdf.getPageCount()).toBe(1)
    expect(pdf.getPage(0).getWidth()).toBeCloseTo(595, -1)
    expect(pdf.getPage(0).getHeight()).toBeCloseTo(842, -1)
    const html = read('../../data/seo/work-log-blank.html')
    expect(html).toContain('lang="he" dir="rtl"')
    expect(html).toContain('Heebo-VariableFont_wght.woff2')
    expect(html).toContain('דף ריק למילוי ידני')
    expect(html).toContain('חתימת עובד אינה אישור לקוח')
    expect(html).not.toMatch(/<script|<form|https?:\/\//)
  })
})
