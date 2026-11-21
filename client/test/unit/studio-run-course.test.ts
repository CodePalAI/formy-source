import { beforeEach, describe, expect, it, vi } from 'vitest'

const items = vi.hoisted(() => vi.fn())

vi.mock('~/api/studio', () => ({ studioApi: { runs: { items } } }))

const { readRunItemsWhole } = await import('~/composables/studio/useStudioRun')

function item(id: string) {
  return {
    id,
    status: 'yellow',
    grade: 'yellow',
    document: { id: `doc-${id}`, title: `טופס ${id}` },
    pages: [{ page: 1, before_url: 'before.png', after_url: 'after.png', boxes: [] }],
  }
}

function page(number: number, lastPage: number, total: number, ids: string[]) {
  return { data: ids.map(item), meta: { current_page: number, last_page: lastPage, per_page: 100, total } }
}

/**
 * The review course is numbered across every document to check in its
 * filter, so it reads the filter whole rather than the page in view.
 */
describe('the review course reads its filter whole', () => {
  beforeEach(() => {
    items.mockReset()
  })

  it('reads every page of the filter, with the filter', async () => {
    items.mockImplementation((_ws: number, _run: string, params: { page: number }) => {
      const count = params.page === 3 ? 30 : 100
      return Promise.resolve(page(params.page, 3, 230, Array.from({ length: count }, (_, index) => `${params.page}-${index}`)))
    })

    const list = await readRunItemsWhole(7, 'run-1', { grade: 'yellow', reason: 'legal_review' })

    expect(list).toHaveLength(230)
    expect(items).toHaveBeenCalledTimes(3)
    expect(items.mock.calls.map(call => call[2])).toEqual([
      { grade: 'yellow', reason: 'legal_review', page: 1, per_page: 100 },
      { grade: 'yellow', reason: 'legal_review', page: 2, per_page: 100 },
      { grade: 'yellow', reason: 'legal_review', page: 3, per_page: 100 },
    ])
    expect(list[0]).toMatchObject({ id: '1-0', document: { title: 'טופס 1-0' } })
    expect(list[0].pages).toHaveLength(1)
  })

  it('stops at a whole run\'s 2,000 documents', async () => {
    items.mockImplementation((_ws: number, _run: string, params: { page: number }) =>
      Promise.resolve(page(params.page, 25, 2500, Array.from({ length: 100 }, (_, index) => `${params.page}-${index}`))))

    const list = await readRunItemsWhole(7, 'run-1', { grade: 'yellow' })

    expect(items).toHaveBeenCalledTimes(20)
    expect(list).toHaveLength(2000)
  })

  it('reads an empty filter as no documents', async () => {
    items.mockResolvedValue(page(1, 1, 0, []))
    await expect(readRunItemsWhole(7, 'run-1', { grade: 'yellow' })).resolves.toEqual([])
  })
})
