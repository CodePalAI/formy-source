// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent } from 'vue'
import { mount } from '@vue/test-utils'
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query'
import { refDebounced } from '@vueuse/core'

const api = vi.hoisted(() => ({
  list: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
  removeMany: vi.fn(),
}))

vi.mock('~/api/forms', () => ({
  formsApi: {
    submissions: {
      list: api.list,
      update: api.update,
      delete: api.remove,
      deleteMulti: api.removeMany,
    },
  },
}))

import { useFormSubmissions } from '~/composables/query/forms/useFormSubmissions'
import { ownerSubmissionVersion } from '~/lib/forms/submission-revision.js'

type RecordData = { id: number; name: string }
type Submission = {
  id: number; form_id: number; form_revision: number; submission_revision: number; etag: string
  data: RecordData; is_signed?: boolean
}
type ListParams = { page: number; per_page: number; search?: string }

let serverRows: Submission[] = []
const wrappers: ReturnType<typeof mount>[] = []
const clients: QueryClient[] = []
const makeRows = (count: number) => Array.from({ length: count }, (_, index) => ({
  id: index + 1, form_id: 42, form_revision: 1, submission_revision: 1,
  etag: `"submission-42-${index + 1}-v1"`,
  data: { id: index + 1, name: `Keep response ${index + 1}` },
}))
const versionOf = (id: number) => ownerSubmissionVersion(42, serverRows.find(row => row.id === id))
const selectionOf = (ids: number[]) => ({
  formId: 42, formRevision: 1, submissionIds: ids,
  revisions: Object.fromEntries(ids.map(id => [id, versionOf(id).revision])),
})

function responsePage({ page, per_page: perPage, search = '' }: ListParams) {
  const matching = serverRows.filter(row => row.data.name.includes(search))
  return {
    data: matching.slice((page - 1) * perPage, page * perPage)
      .map(row => ({ ...row, data: { ...row.data }, is_signed: row.is_signed === true })),
    meta: {
      current_page: page,
      last_page: Math.max(1, Math.ceil(matching.length / perPage)),
      per_page: perPage,
      total: matching.length,
    },
  }
}

function mountQueries() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { retry: false } },
  })
  const Harness = defineComponent({
    setup() {
      const queries = useFormSubmissions()
      return {
        list: queries.paginatedList(42),
        update: queries.updateSubmission(),
        remove: queries.deleteSubmission(),
        removeMany: queries.deleteMultiSubmissions(),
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
    list: wrapper.vm.list,
    update: wrapper.vm.update,
    remove: wrapper.vm.remove,
    removeMany: wrapper.vm.removeMany,
  }
}

beforeEach(() => {
  vi.stubGlobal('refDebounced', refDebounced)
  serverRows = makeRows(3)
  api.list.mockReset().mockImplementation(async (_formId: number, options: { query: ListParams }) =>
    responsePage(options.query),
  )
  api.update.mockReset().mockImplementation(async (_formId: number, id: number, changes: Partial<RecordData>) => {
    const row = serverRows.find(record => record.data.id === id)
    if (!row) throw new Error(`Unknown fixture response: ${id}`)
    row.data = { ...row.data, name: changes.name ?? row.data.name }
    row.submission_revision++
    row.etag = `"submission-42-${id}-v${row.submission_revision}"`
    return { type: 'success', data: { ...row, data: { ...row.data } } }
  })
  api.remove.mockReset().mockImplementation(async (_formId: number, id: number) => {
    serverRows = serverRows.filter(record => record.data.id !== id)
    return { type: 'success', form_revision: 1, deleted_submission_ids: [id] }
  })
  api.removeMany.mockReset().mockImplementation(async (_formId: number, body: { submissionIds: number[] }) => {
    serverRows = serverRows.filter(record => !body.submissionIds.includes(record.data.id))
    return { type: 'success', form_revision: 1, deleted_submission_ids: body.submissionIds }
  })
})

afterEach(() => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount())
  clients.splice(0).forEach(client => client.clear())
  vi.unstubAllGlobals()
})

describe('response mutations and list metadata', () => {
  it('preserves the signed state on flattened dashboard rows', async () => {
    serverRows[0].is_signed = true
    const { list } = mountQueries()

    await expect.poll(() => list.submissions.value.length).toBe(3)
    expect(list.submissions.value[0].is_signed).toBe(true)
    expect(list.submissions.value[1].is_signed).toBe(false)
  })

  it.each(['edit', 'delete', 'bulk delete', 'refresh'])('refreshes related form data after %s without disturbing other forms or workspaces', async (action) => {
    const { client, list, update, remove, removeMany } = mountQueries()
    await expect.poll(() => list.pagination.value?.total).toBe(3)
    const form = { id: 42, slug: 'response-form', workspace_id: 7, submissions_count: 3 }
    const related: Array<{ key: unknown[]; value: unknown }> = [
      { key: ['forms', 42], value: form },
      { key: ['forms', 'private', 'slug', form.slug], value: form },
      { key: ['forms', 'private', 42], value: form },
      { key: ['forms', 'public', 'slug', form.slug], value: { id: 42, workspace_id: 7 } },
      { key: ['forms', 42, 'summary', null, null, 'completed'], value: { total_submissions: 3 } },
      { key: ['forms', 42, 'summary', '2026-01-01', '2026-12-31', 'all'], value: { total_submissions: 3 } },
      { key: ['forms', 42, 'stats', '2026-01-01', '2026-12-31'], value: { submissions: 3 } },
      { key: ['forms', 42, 'stats-details'], value: { submissions: 3 } },
      { key: ['forms', 'list', 7, { sort: 'submissions' }], value: { pages: [{ data: [form], stats: { submissions: 3 } }] } },
      { key: ['forms', 'list', 7, { search: 'No visible match' }], value: { pages: [{ data: [], stats: { submissions: 3 } }] } },
      { key: ['forms', 'dashboard', '', 'all'], value: { pages: [{ data: [form] }] } },
    ]
    const unrelated = [
      ['forms', 'private', 'slug', 'another-form'],
      ['forms', 84, 'summary', null, null, 'completed'],
      ['forms', 84, 'stats-details'],
      ['forms', 42, 'integrations'],
      ['forms', 'list', 8, { sort: 'submissions' }],
      ['forms', 'dashboard', 'Another form', 'all'],
      ['templates', 'list'],
    ]
    for (const entry of related) client.setQueryData(entry.key, entry.value)
    for (const key of unrelated) client.setQueryData(key, { id: 84, workspace_id: 8 })

    if (action === 'edit') {
      await update.mutateAsync({ formId: 42, submissionId: 1, version: versionOf(1), data: { name: 'Updated answer' } })
    } else if (action === 'delete') {
      await remove.mutateAsync({ formId: 42, submissionId: 1, version: versionOf(1) })
    } else if (action === 'bulk delete') {
      await removeMany.mutateAsync(selectionOf([1, 2]))
    } else {
      const result = await list.refetch()
      expect(result.data?.meta.total).toBe(3)
    }

    for (const { key } of related) {
      expect(client.getQueryState(key)?.isInvalidated, JSON.stringify(key)).toBe(true)
    }
    for (const key of unrelated) {
      expect(client.getQueryState(key)?.isInvalidated, JSON.stringify(key)).toBe(false)
    }
  })

  it('refreshes the total after a single deletion without invalidating another form', async () => {
    const { client, list, remove } = mountQueries()
    const otherKey = ['forms', 84, 'submissions', 'paginated', 1]
    const otherRows = { data: [{ data: { id: 99, name: 'Other form' } }], meta: { total: 1 } }
    client.setQueryData(otherKey, otherRows)
    await expect.poll(() => list.pagination.value?.total).toBe(3)

    await remove.mutateAsync({ formId: 42, submissionId: 1, version: versionOf(1) })

    await expect.poll(() => list.pagination.value?.total).toBe(2)
    expect(list.submissions.value.map(row => row.id)).toEqual([2, 3])
    expect(client.getQueryData(otherKey)).toEqual(otherRows)
    expect(client.getQueryState(otherKey)?.isInvalidated).toBe(false)
  })

  it('refreshes totals and the empty page after deleting several responses', async () => {
    const { list, removeMany } = mountQueries()
    await expect.poll(() => list.pagination.value?.total).toBe(3)

    await removeMany.mutateAsync(selectionOf([1, 2, 3]))

    await expect.poll(() => list.pagination.value?.total).toBe(0)
    expect(list.submissions.value).toEqual([])
    expect(list.pagination.value.last_page).toBe(1)
  })

  it('removes an edited response from a search it no longer matches', async () => {
    const { list, update } = mountQueries()
    await expect.poll(() => list.pagination.value?.total).toBe(3)
    list.setSearch('Keep response 1')
    await expect.poll(() => list.pagination.value?.total, { timeout: 2_000 }).toBe(1)

    await update.mutateAsync({ formId: 42, submissionId: 1, version: versionOf(1), data: { name: 'Moved out of this search' } })

    await expect.poll(() => list.pagination.value?.total).toBe(0)
    expect(list.submissions.value).toEqual([])
  })

  it.each(['delete', 'edit'])('returns to an existing page after the last result leaves by %s', async (action) => {
    serverRows = makeRows(101)
    const { list, remove, update } = mountQueries()
    await expect.poll(() => list.pagination.value?.total).toBe(101)
    list.setSearch('Keep')
    await expect.poll(() => api.list.mock.calls.at(-1)?.[1].query.search, { timeout: 2_000 }).toBe('Keep')
    list.setPage(2)
    await expect.poll(() => list.submissions.value.map(row => row.id)).toEqual([101])

    if (action === 'delete') {
      await remove.mutateAsync({ formId: 42, submissionId: 101, version: versionOf(101) })
    } else {
      await update.mutateAsync({ formId: 42, submissionId: 101, version: versionOf(101), data: { name: 'Moved out of this search' } })
    }

    await expect.poll(() => list.page.value).toBe(1)
    await expect.poll(() => list.submissions.value.length).toBe(100)
    expect(list.pagination.value.total).toBe(100)
    expect(list.search.value).toBe('Keep')
  })

  it('waits for error recovery before using pagination metadata to move the page', async () => {
    serverRows = makeRows(101)
    const { list, remove } = mountQueries()
    await expect.poll(() => list.pagination.value?.total).toBe(101)
    list.setPage(2)
    await expect.poll(() => list.submissions.value.map(row => row.id)).toEqual([101])
    api.list.mockRejectedValueOnce(new Error('Temporary list outage'))

    await remove.mutateAsync({ formId: 42, submissionId: 101, version: versionOf(101) })

    await expect.poll(() => list.isError.value).toBe(true)
    expect(list.page.value).toBe(2)
    await list.refetch()
    await expect.poll(() => list.page.value).toBe(1)
    await expect.poll(() => list.submissions.value.length).toBe(100)
  })

  it('does not clamp a pending request using a previous page placeholder', async () => {
    serverRows = makeRows(101)
    const { list } = mountQueries()
    await expect.poll(() => list.pagination.value?.last_page).toBe(2)
    let release!: (value: ReturnType<typeof responsePage>) => void
    const pending = new Promise<ReturnType<typeof responsePage>>(resolve => { release = resolve })
    api.list.mockImplementationOnce(() => pending)
    list.setPage(3)
    await expect.poll(() => list.isPlaceholderData.value).toBe(true)
    expect(list.page.value).toBe(3)

    serverRows = makeRows(201)
    release(responsePage({ page: 3, per_page: 100 }))
    await expect.poll(() => list.isPlaceholderData.value).toBe(false)
    expect(list.page.value).toBe(3)
    expect(list.submissions.value.map(row => row.id)).toEqual([201])
  })

  it('does not send a write without a frozen matching version', async () => {
    const { update, remove } = mountQueries()
    await expect(update.mutateAsync({ formId: 42, submissionId: 1, data: { name: 'Unreviewed' } })).rejects.toThrow()
    await expect(remove.mutateAsync({ formId: 84, submissionId: 1, version: versionOf(1) })).rejects.toThrow()
    expect(api.update).not.toHaveBeenCalled()
    expect(api.remove).not.toHaveBeenCalled()
  })

  it('treats success without its exact target and version as unconfirmed', async () => {
    const { client, list, update } = mountQueries()
    await expect.poll(() => list.submissions.value.length).toBe(3)
    const key = ['forms', 42, 'submissions', 'paginated', 1]
    const before = client.getQueryData(key)
    api.update.mockResolvedValueOnce({ type: 'success', data: { ...serverRows[1] } })
    await expect(update.mutateAsync({
      formId: 42, submissionId: 1, version: versionOf(1), data: { name: 'Not acknowledged' },
    })).rejects.toMatchObject({ code: 'submission_save_unconfirmed' })
    expect(client.getQueryData(key)).toEqual(before)
  })
})
