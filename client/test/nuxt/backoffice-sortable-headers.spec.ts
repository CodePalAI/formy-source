import { describe, it, expect, vi } from 'vitest'
import { ref } from 'vue'
import { withSortableHeaders } from '../../lib/backoffice/columns.js'

/**
 * `UTable` passes `columns.value` into `useVueTable` once, at setup, so a header
 * that is resolved eagerly freezes on the sort that happened to be active during
 * first paint — the indicator stops updating and `onSort` gets pinned to the
 * first step of the cycle, which makes the sort a dead end. `withSortableHeaders`
 * therefore hands `UTable` a *render function* that reads the live sort key when
 * it is invoked. These tests exercise that by calling the header repeatedly.
 */
describe('withSortableHeaders', () => {
  const columns = [
    { id: 'name', header: 'Name', sort: { asc: 'name_asc', desc: 'name_desc' } },
    { id: 'plan', header: 'Plan' },
  ]

  function propsOf(column: any) {
    return column.header().props
  }

  it('leaves columns without sort metadata untouched', () => {
    const result = withSortableHeaders(columns, { current: null, onSort: () => {} })

    expect(result[1]).toBe(columns[1])
    expect(result[1].header).toBe('Plan')
  })

  it('re-reads the sort key on every render rather than once', () => {
    const current = ref<string | null>(null)
    const [name] = withSortableHeaders(columns, { current: () => current.value, onSort: () => {} })

    expect(propsOf(name)).toMatchObject({ direction: null, nextDirection: 'asc' })

    current.value = 'name_asc'
    expect(propsOf(name)).toMatchObject({ direction: 'asc', nextDirection: 'desc' })

    current.value = 'name_desc'
    expect(propsOf(name)).toMatchObject({ direction: 'desc', nextDirection: null })
  })

  it('advances the cycle instead of dead-ending on the first step', () => {
    const current = ref<string | null>(null)
    const onSort = vi.fn((key: string | null) => {
      current.value = key
    })
    const [name] = withSortableHeaders(columns, { current: () => current.value, onSort })

    propsOf(name).onSort()
    expect(onSort).toHaveBeenLastCalledWith('name_asc')

    propsOf(name).onSort()
    expect(onSort).toHaveBeenLastCalledWith('name_desc')

    propsOf(name).onSort()
    expect(onSort).toHaveBeenLastCalledWith(null)
    expect(current.value).toBeNull()
  })

  it('still accepts a plain value for `current`', () => {
    const [name] = withSortableHeaders(columns, { current: 'name_desc', onSort: () => {} })

    expect(propsOf(name)).toMatchObject({ direction: 'desc', nextDirection: null })
  })

  it('keeps the original header text as the button label', () => {
    const [name] = withSortableHeaders(columns, { current: null, onSort: () => {} })

    expect(propsOf(name).label).toBe('Name')
  })
})
