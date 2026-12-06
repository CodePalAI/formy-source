import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useTemplates } from '../../composables/query/useTemplates.js'
import { templatesApi } from '../../api/templates.js'
import { legacyExample } from '../support/template-ownership.js'

vi.mock('@tanstack/vue-query', () => ({
  useQueryClient: () => ({ setQueryData: vi.fn() }),
  useQuery: (options: any) => options,
  useMutation: (options: any) => options,
}))
vi.mock('../../api/templates.js', () => ({
  templatesApi: { get: vi.fn(), list: vi.fn() },
}))

beforeEach(() => vi.resetAllMocks())

// A template with a local record (its content file's `fallback`), which
// detail() repairs an API record from or falls back on. An owned template's
// page is its own file whatever the API answers, so these cases need one that
// is not owned.
const LOCAL = legacyExample('form-501', file => file.fallback?.structure?.properties?.length > 0)

describe('template query SEO contract', () => {
  it.runIf(LOCAL)('retains an API publication decision while repairing an empty preview', async () => {
    vi.mocked(templatesApi.get).mockResolvedValue({
      id: 500,
      slug: LOCAL,
      publicly_listed: false,
      structure: { properties: [] },
    })

    const result = await useTemplates().detail(LOCAL).queryFn()
    expect(result.publicly_listed).toBe(false)
    expect(result.id).toBe(500)
    expect(result.structure.properties.length).toBeGreaterThan(0)
  })

  it.runIf(LOCAL)('keeps the explicitly published local catalog available through upstream outages', async () => {
    vi.mocked(templatesApi.get).mockRejectedValue({ statusCode: 503 })
    const result = await useTemplates().detail(LOCAL).queryFn()
    expect(result.slug).toBe(LOCAL)
    expect(result.structure.properties.length).toBeGreaterThan(0)
  })

  it.runIf(LOCAL)('retains local-only pages when the API has not imported them', async () => {
    vi.mocked(templatesApi.get).mockRejectedValue({ statusCode: 404 })
    expect((await useTemplates().detail(LOCAL).queryFn()).slug).toBe(LOCAL)
  })

  it('keeps an authorized newly generated draft unlisted without requiring a local fallback', async () => {
    const draft = {
      id: 501,
      slug: 'new-generated-review-draft',
      publicly_listed: false,
      structure: { properties: [{ id: 'name', type: 'text', name: 'Name' }] },
    }
    vi.mocked(templatesApi.get).mockResolvedValue(draft)
    expect(await useTemplates().detail(draft.slug).queryFn()).toEqual(draft)
  })

  it.runIf(LOCAL).each([401, 403, 410])('does not turn a permanent %s refusal into a public fallback', async (statusCode) => {
    const error = { statusCode }
    vi.mocked(templatesApi.get).mockRejectedValue(error)
    await expect(useTemplates().detail(LOCAL).queryFn()).rejects.toBe(error)
  })

  it.each([404, 503])('preserves a non-local template’s %s error for the SSR response', async (statusCode) => {
    const error = { statusCode }
    vi.mocked(templatesApi.get).mockRejectedValue(error)
    await expect(useTemplates().detail('not-in-local-catalog').queryFn()).rejects.toBe(error)
  })

  it.each([null, undefined, '', {}, [], { slug: 'wrong-slug' }, 'upstream error'])(
    'does not accept malformed detail data as a successful page: %j',
    async (payload) => {
      vi.mocked(templatesApi.get).mockResolvedValue(payload)
      await expect(useTemplates().detail('not-in-local-catalog').queryFn()).rejects.toThrow('Invalid template detail response')
    },
  )

  it.each([{}, null, [{ name: 'missing slug' }]])('rejects malformed catalog data: %j', async (payload) => {
    vi.mocked(templatesApi.list).mockResolvedValue(payload)
    await expect(useTemplates().list().queryFn()).rejects.toThrow('Invalid template catalog response')
  })

  it('keeps query retry settings separate from HTTP options', async () => {
    vi.mocked(templatesApi.get).mockResolvedValue({ slug: 'example-template' })
    const retry = vi.fn()
    await useTemplates().detail('example-template', { retry, requestOptions: { retry: false } }).queryFn()
    expect(templatesApi.get).toHaveBeenCalledWith('example-template', { retry: false })
  })

  it.runIf(LOCAL)('keeps private records out of public lists without replacing them with a local card', async () => {
    vi.mocked(templatesApi.list).mockResolvedValue([
      { slug: LOCAL, publicly_listed: false },
      { slug: 'published-template', publicly_listed: true },
    ])
    const result = await useTemplates().list({ params: { public_only: true } }).queryFn()
    expect(result.some((template: any) => template.slug === LOCAL)).toBe(false)
    expect(result.some((template: any) => template.slug === 'published-template')).toBe(true)
  })

})
