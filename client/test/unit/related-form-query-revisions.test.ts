import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import { useFormVersions } from '~/composables/query/forms/useFormVersions'
import { usePdfTemplates } from '~/composables/query/forms/usePdfTemplates'

const api = vi.hoisted(() => ({ versions: vi.fn(), templates: vi.fn(), invalidate: vi.fn() }))
vi.mock('@tanstack/vue-query', () => ({
  useQuery: options => options,
  useQueryClient: () => ({ invalidateQueries: api.invalidate }),
}))
vi.mock('~/api/forms', () => ({
  formsApi: { versions: api.versions, pdfTemplates: { list: api.templates } },
}))
beforeEach(() => vi.clearAllMocks())

describe.each([
  { name: 'versions', composable: useFormVersions, request: api.versions },
  { name: 'pdf-templates', composable: usePdfTemplates, request: api.templates },
])('coherent $name query identity', ({ name, composable, request }) => {
  it('keys the current workspace/form but sends an old refetch to its own captured target', async () => {
    const workspaceId = ref(7)
    const formId = ref(43)
    const query = composable().list(() => workspaceId.value, formId)
    const oldKey = query.queryKey.value
    expect(oldKey).toEqual(['forms', 43, name, 7])
    workspaceId.value = 8
    formId.value = 44
    expect(query.queryKey.value).toEqual(['forms', 44, name, 8])
    await query.queryFn({ queryKey: oldKey })
    expect(request).toHaveBeenCalledExactlyOnceWith(7, 43)
  })

  it('invalidates every workspace variant of the saved form, not the currently displayed one', () => {
    composable().invalidate(43)
    expect(api.invalidate).toHaveBeenCalledExactlyOnceWith({ queryKey: ['forms', 43, name] })
  })
})
