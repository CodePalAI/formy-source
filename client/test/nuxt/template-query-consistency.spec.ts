// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { defineComponent, ref } from 'vue'
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query'

const api = vi.hoisted(() => ({
  list: vi.fn(),
  get: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  delete: vi.fn(),
}))
vi.mock('~/api/templates', () => ({ templatesApi: api }))
vi.mock('~/lib/templates/template-field-fallbacks.js', () => ({
  getTemplateFieldFallback: () => null,
}))
vi.mock('~/lib/templates/template-content-registry.js', () => ({
  loadTemplateContent: () => Promise.resolve(null),
}))
vi.mock('~/lib/templates/template-card-index.js', async (importOriginal) => ({
  ...await importOriginal<typeof import('~/lib/templates/template-card-index.js')>(),
  loadTemplateCardIndex: () => Promise.resolve({ he: {}, ownHe: {}, local: [] }),
}))

import { useTemplates } from '~/composables/query/useTemplates'

type Template = {
  id: number
  creator_id: number | null
  name: string
  slug: string
  publicly_listed: boolean
  structure: { properties: Array<{ id: string; type: string; name: string }> }
}

const privateKey = ['templates', 'list', { onlymy: true }]
const summaryKey = ['templates', 'list', { summary: true }]
const allKey = ['templates', 'list', {}]
const wrappers: ReturnType<typeof mount>[] = []
const clients: QueryClient[] = []
let serverRows: Template[] = []

function template(id = 42, overrides: Partial<Template> = {}): Template {
  return {
    id,
    creator_id: 7,
    name: `Template ${id}`,
    slug: `template-${id}`,
    publicly_listed: false,
    structure: { properties: [{ id: 'name', type: 'text', name: 'Your name' }] },
    ...overrides,
  }
}

function success(data: Template) {
  return { type: 'success', message: 'Template saved', template_id: data.id, data: { ...data } }
}

function mountQueries() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { retry: false } },
  })
  const slug = ref('template-42')
  const Harness = defineComponent({
    setup() {
      const queries = useTemplates()
      return {
        queries,
        mine: queries.list({ params: { onlymy: true } }),
        summary: queries.list({ params: { summary: true } }),
        all: queries.list(),
        detail: queries.detail(slug, {
          transform: value => value ? { ...value, transformed: true } : null,
        }),
        unrelatedDetail: queries.detail('template-99'),
        create: queries.create(),
        update: queries.update(),
        remove: queries.remove(),
      }
    },
    template: '<div />',
  })
  const wrapper = mount(Harness, {
    global: { plugins: [[VueQueryPlugin, { queryClient: client }]] },
  })
  wrappers.push(wrapper)
  clients.push(client)
  return {
    client,
    slug,
    queries: wrapper.vm.queries,
    mine: wrapper.vm.mine,
    summary: wrapper.vm.summary,
    all: wrapper.vm.all,
    detail: wrapper.vm.detail,
    unrelatedDetail: wrapper.vm.unrelatedDetail,
    create: wrapper.vm.create,
    update: wrapper.vm.update,
    remove: wrapper.vm.remove,
  }
}

async function ready(harness: ReturnType<typeof mountQueries>) {
  await vi.waitFor(() => {
    expect(harness.mine.isSuccess.value).toBe(true)
    expect(harness.summary.isSuccess.value).toBe(true)
    expect(harness.all.isSuccess.value).toBe(true)
    expect(harness.detail.isSuccess.value).toBe(true)
    expect(harness.unrelatedDetail.isSuccess.value).toBe(true)
  })
}

beforeEach(() => {
  serverRows = [template(), template(99, { creator_id: null, publicly_listed: true })]
  api.list.mockReset().mockImplementation(async (params: { onlymy?: boolean }) =>
    serverRows.filter(row => !params.onlymy || row.creator_id === 7).map(row => ({ ...row })),
  )
  api.get.mockReset().mockImplementation(async (slug: string) => {
    const row = serverRows.find(row => row.slug === slug)
    if (!row) throw { statusCode: 404 }
    return { ...row }
  })
  api.create.mockReset().mockImplementation(async (data: Template) => {
    serverRows.unshift({ ...data })
    return success(data)
  })
  api.update.mockReset().mockImplementation(async (id: number, data: Partial<Template>) => {
    const row = serverRows.find(row => row.id === id)
    if (!row) throw new Error(`Unknown template fixture: ${id}`)
    Object.assign(row, data)
    return success(row)
  })
  api.delete.mockReset().mockImplementation(async (id: number) => {
    serverRows = serverRows.filter(row => row.id !== id)
    return { type: 'success' }
  })
})

afterEach(() => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount())
  clients.splice(0).forEach(client => client.clear())
})

describe('template query consistency', () => {
  it('unwraps created templates and refreshes every actual list key', async () => {
    const harness = mountQueries()
    await ready(harness)
    const created = template(43)
    await harness.create.mutateAsync(created)

    expect(harness.client.getQueryData(['templates', created.id])).toEqual(created)
    expect(harness.client.getQueryData(['templates', 'slug', created.slug])).toEqual(created)
    for (const key of [privateKey, summaryKey, allKey]) {
      expect(harness.client.getQueryData(key)).toEqual(expect.arrayContaining([created]))
    }
    expect(harness.client.getQueryData(['templates', 'list'])).toBeUndefined()
    expect(harness.client.getQueryData(['templates', undefined])).toBeUndefined()
  })

  it('refreshes edited details through their transform without refetching another template', async () => {
    const harness = mountQueries()
    await ready(harness)
    api.get.mockClear()
    await harness.update.mutateAsync({ id: 42, data: { name: 'Updated by the author' } })

    expect(harness.detail.data.value).toMatchObject({
      id: 42, name: 'Updated by the author', transformed: true,
    })
    expect(harness.client.getQueryData(['templates', 42])).toMatchObject({
      id: 42, name: 'Updated by the author',
    })
    for (const key of [privateKey, summaryKey, allKey]) {
      expect(harness.client.getQueryData(key)).toEqual(expect.arrayContaining([
        expect.objectContaining({ id: 42, name: 'Updated by the author' }),
      ]))
    }
    expect(api.get).toHaveBeenCalledWith('template-42', {})
    expect(api.get).not.toHaveBeenCalledWith('template-99', {})
  })

  it('clears a renamed slug and supplies the new slug without reusing the old record', async () => {
    const harness = mountQueries()
    await ready(harness)
    await harness.update.mutateAsync({ id: 42, data: { slug: 'renamed-template' } })

    expect(harness.client.getQueryData(['templates', 'slug', 'template-42'])).toBeNull()
    expect(harness.detail.error.value).toEqual({ statusCode: 404 })
    expect(harness.client.getQueryData(['templates', 'slug', 'renamed-template'])).toMatchObject({
      id: 42, slug: 'renamed-template',
    })
    harness.slug.value = 'renamed-template'
    await vi.waitFor(() => expect(harness.detail.data.value).toMatchObject({ id: 42, slug: 'renamed-template' }))
  })

  it('prevents a delayed pre-rename response from restoring the retired slug', async () => {
    const harness = mountQueries()
    await ready(harness)
    let finishRead!: (value: Template) => void
    api.get.mockImplementationOnce(() => new Promise<Template>((resolve) => {
      finishRead = resolve
    }))
    const oldRead = harness.detail.refetch()
    await vi.waitFor(() => expect(harness.detail.isFetching.value).toBe(true))

    await harness.update.mutateAsync({ id: 42, data: { slug: 'renamed-template' } })
    finishRead(template())
    await oldRead

    expect(harness.client.getQueryData(['templates', 'slug', 'template-42'])).toBeNull()
    expect(harness.detail.data.value).toBeNull()
    expect(harness.detail.error.value).toEqual({ statusCode: 404 })
    expect(harness.unrelatedDetail.data.value).toMatchObject({ id: 99 })
  })

  it('removes deleted slug caches even when the ID cache was never populated', async () => {
    const harness = mountQueries()
    await ready(harness)
    harness.client.removeQueries({ queryKey: ['templates', 42], exact: true })
    await harness.remove.mutateAsync(42)

    expect(harness.client.getQueryData(['templates', 42])).toBeUndefined()
    expect(harness.client.getQueryData(['templates', 'slug', 'template-42'])).toBeUndefined()
    expect(harness.mine.data.value).toEqual([])
    expect(harness.summary.data.value).toEqual([template(99, { creator_id: null, publicly_listed: true })])
    expect(harness.all.data.value).toEqual(harness.summary.data.value)
    expect(harness.unrelatedDetail.data.value).toMatchObject({ id: 99 })
  })

  it('scopes explicit template invalidation rather than invalidating unrelated application data', async () => {
    const harness = mountQueries()
    await ready(harness)
    const contactsKey = ['contacts', 7]
    harness.client.setQueryData(contactsKey, [{ id: 1 }])

    await harness.queries.invalidateList()
    expect(harness.client.getQueryState(contactsKey)?.isInvalidated).toBe(false)
    await harness.queries.invalidateDetail(42)
    expect(harness.client.getQueryState(contactsKey)?.isInvalidated).toBe(false)
    await harness.queries.invalidateAll()
    expect(harness.client.getQueryState(contactsKey)?.isInvalidated).toBe(false)
  })

  it('leaves cached templates intact when the server refuses an update', async () => {
    const harness = mountQueries()
    await ready(harness)
    const error = { status: 422, data: { errors: { slug: ['Already in use'] } } }
    api.update.mockRejectedValueOnce(error)

    await expect(harness.update.mutateAsync({ id: 42, data: { slug: 'taken' } })).rejects.toEqual(error)
    expect(harness.detail.data.value).toMatchObject({ id: 42, slug: 'template-42' })
    expect(harness.mine.data.value).toEqual([template()])
  })
})
