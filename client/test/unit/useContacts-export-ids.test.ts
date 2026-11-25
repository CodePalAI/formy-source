import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import { withQuery } from 'ufo'

const mocks = vi.hoisted(() => ({
  apiExport: vi.fn(() => Promise.resolve('csv')),
}))

vi.mock('@tanstack/vue-query', () => ({
  useQueryClient: () => ({ invalidateQueries: vi.fn(), setQueryData: vi.fn() }),
  useQuery: () => ({ data: ref(null), isPending: ref(false), isFetching: ref(false) }),
  useMutation: (options: Record<string, unknown>) => ({ ...options, mutate: vi.fn(), mutateAsync: vi.fn() }),
}))

vi.mock('~/api/contacts', () => ({
  contactsApi: {
    list: vi.fn(),
    get: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
    bulk: vi.fn(),
    import: vi.fn(),
    export: mocks.apiExport,
  },
  bulkSendApi: {
    groups: vi.fn(),
    createGroup: vi.fn(),
    updateGroup: vi.fn(),
    deleteGroup: vi.fn(),
  },
}))

import { useContacts } from '../../composables/query/useContacts.js'

describe('useContacts export id serialisation', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  // The bug this pins: ufo turns `{ ids: [3, 7, 9] }` into `ids=3&ids=7&ids=9`,
  // and PHP's parse_str keeps only the last repeat. Ticking three rows and
  // pressing Export downloaded a file containing the third contact, with a
  // success toast and no way to tell from the UI. The bracketed key is the one
  // shape both ends read the same way, so the assertion is on the built URL
  // rather than on our own argument object.
  it('sends ticked rows in a form PHP reads back as a list', () => {
    const { exportCsv } = useContacts(ref(4), {})

    exportCsv([3, 7, 9])

    const query = mocks.apiExport.mock.calls[0][1]
    const url = withQuery('/contacts/export', query)

    expect(url).toContain('ids%5B%5D=3')
    expect(url).toContain('ids%5B%5D=7')
    expect(url).toContain('ids%5B%5D=9')
    expect(url).not.toMatch(/[?&]ids=/)
  })

  it('omits the key entirely when nothing is ticked', () => {
    const { exportCsv } = useContacts(ref(4), { search: ref('cohen') })

    exportCsv()

    const query = mocks.apiExport.mock.calls[0][1]
    const url = withQuery('/contacts/export', query)

    expect(url).not.toContain('ids')
    expect(url).toContain('search=cohen')
  })
})
