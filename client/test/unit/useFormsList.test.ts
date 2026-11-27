import { describe, it, expect } from 'vitest'
import { ref } from 'vue'
import {
  buildFormsListQueryKey,
  normalizeFormsListSearch,
  normalizeFormsListSort,
  normalizeFormsListStatus,
  keepWorkspaceFormsData,
} from '../../composables/query/forms/useFormsList.helpers.js'

/**
 * Phase 4 — `/home` data wiring.
 *
 * These tests lock down the pure surface of `useFormsList` that powers the
 * new Hebrew OpnForm-parity dashboard: the query-key shape (so TanStack
 * Query correctly invalidates per-workspace/per-filter variants) and the
 * input normalizers (so junk values coming from URL state or user input
 * never slip into the outbound `/open/workspaces/{id}/forms` query string).
 *
 * The infinite-query wiring itself is covered by the component spec under
 * `client/test/nuxt/home-page.spec.ts`.
 */
describe('useFormsList — query-key + normalizers (Phase 4)', () => {
  describe('workspace isolation while changing filters', () => {
    const data = { pages: [{ data: [{ id: 1 }] }] }
    const previousQueryKey = ['forms', 'list', 'ws-1', { search: '' }]

    it('keeps the visible page while filters change in the same workspace', () => {
      expect(keepWorkspaceFormsData(data, previousQueryKey, ref('ws-1'))).toBe(data)
    })

    it('never carries forms, counts, or folders into another workspace', () => {
      expect(keepWorkspaceFormsData(data, previousQueryKey, 'ws-2')).toBeUndefined()
    })

    it('drops stale data when the workspace or previous query is missing', () => {
      expect(keepWorkspaceFormsData(data, previousQueryKey, null)).toBeUndefined()
      expect(keepWorkspaceFormsData(data, undefined, 'ws-1')).toBeUndefined()
    })
  })

  describe('normalizeFormsListStatus', () => {
    it('passes through valid status tabs', () => {
      expect(normalizeFormsListStatus('all')).toBe('all')
      expect(normalizeFormsListStatus('public')).toBe('public')
      expect(normalizeFormsListStatus('draft')).toBe('draft')
    })

    it('clamps unknown values to "all"', () => {
      expect(normalizeFormsListStatus('bogus')).toBe('all')
      expect(normalizeFormsListStatus('closed')).toBe('all')
      expect(normalizeFormsListStatus('')).toBe('all')
    })

    it('defaults to "all" for null/undefined', () => {
      expect(normalizeFormsListStatus(null)).toBe('all')
      expect(normalizeFormsListStatus(undefined)).toBe('all')
    })

    it('unwraps refs', () => {
      expect(normalizeFormsListStatus(ref('public'))).toBe('public')
      expect(normalizeFormsListStatus(ref('nonsense'))).toBe('all')
      expect(normalizeFormsListStatus(ref(null))).toBe('all')
    })
  })

  describe('normalizeFormsListSort', () => {
    it('passes through valid sort modes', () => {
      expect(normalizeFormsListSort('recent')).toBe('recent')
      expect(normalizeFormsListSort('created')).toBe('created')
      expect(normalizeFormsListSort('submissions')).toBe('submissions')
    })

    it('clamps unknown values to "recent"', () => {
      expect(normalizeFormsListSort('bogus')).toBe('recent')
      expect(normalizeFormsListSort('')).toBe('recent')
    })

    it('defaults to "recent" for null/undefined and unwraps refs', () => {
      expect(normalizeFormsListSort(null)).toBe('recent')
      expect(normalizeFormsListSort(undefined)).toBe('recent')
      expect(normalizeFormsListSort(ref('submissions'))).toBe('submissions')
      expect(normalizeFormsListSort(ref('nope'))).toBe('recent')
    })
  })

  describe('normalizeFormsListSearch', () => {
    it('trims whitespace', () => {
      expect(normalizeFormsListSearch('  invoice  ')).toBe('invoice')
      expect(normalizeFormsListSearch('\t\nfoo\n')).toBe('foo')
    })

    it('returns empty string for null/undefined', () => {
      expect(normalizeFormsListSearch(null)).toBe('')
      expect(normalizeFormsListSearch(undefined)).toBe('')
    })

    it('coerces non-string values to string then trims', () => {
      expect(normalizeFormsListSearch(42)).toBe('42')
      expect(normalizeFormsListSearch(0)).toBe('0')
    })

    it('unwraps refs', () => {
      const search = ref('  hebrew search  ')
      expect(normalizeFormsListSearch(search)).toBe('hebrew search')
      search.value = ''
      expect(normalizeFormsListSearch(search)).toBe('')
    })

    it('preserves Hebrew / RTL characters exactly', () => {
      // No normalization of Unicode code points — the backend handles it.
      expect(normalizeFormsListSearch('הזמנה לאירוע')).toBe('הזמנה לאירוע')
    })
  })

  describe('buildFormsListQueryKey', () => {
    it('produces the canonical 4-element shape with default filters', () => {
      expect(buildFormsListQueryKey('ws-1', '', 'all')).toEqual([
        'forms',
        'list',
        'ws-1',
        { search: '', status: 'all', sort: 'recent' },
      ])
    })

    it('includes normalized search + status in the filter tail', () => {
      expect(buildFormsListQueryKey('ws-1', '  הזמנה  ', 'draft')).toEqual([
        'forms',
        'list',
        'ws-1',
        { search: 'הזמנה', status: 'draft', sort: 'recent' },
      ])
    })

    it('includes the normalized sort mode in the filter tail', () => {
      expect(buildFormsListQueryKey('ws-1', '', 'all', 'submissions')[3]).toEqual({
        search: '',
        status: 'all',
        sort: 'submissions',
      })
      // Unknown sort clamps to recent.
      expect(buildFormsListQueryKey('ws-1', '', 'all', 'bogus')[3].sort).toBe('recent')
    })

    it('clamps unknown status values inside the key so cache lookups stay deterministic', () => {
      const key = buildFormsListQueryKey('ws-1', '', 'nonsense')
      expect(key[3].status).toBe('all')
    })

    it('produces distinct keys per workspace', () => {
      const k1 = buildFormsListQueryKey('ws-1', '', 'all')
      const k2 = buildFormsListQueryKey('ws-2', '', 'all')
      expect(k1[2]).toBe('ws-1')
      expect(k2[2]).toBe('ws-2')
    })

    it('produces distinct keys per filter variant on the same workspace', () => {
      const k1 = buildFormsListQueryKey('ws-1', '', 'all')
      const k2 = buildFormsListQueryKey('ws-1', '', 'public')
      const k3 = buildFormsListQueryKey('ws-1', 'foo', 'public')
      const k4 = buildFormsListQueryKey('ws-1', '', 'all', 'submissions')
      expect(k1[3]).not.toEqual(k2[3])
      expect(k2[3]).not.toEqual(k3[3])
      expect(k1[3]).not.toEqual(k4[3])
    })

    it('accepts a workspaceId ref and unwraps it', () => {
      const wsId = ref('ws-ref')
      expect(buildFormsListQueryKey(wsId, '', 'all')[2]).toBe('ws-ref')
    })

    it('falls back to null for a missing workspaceId so `enabled: !!id` can gate the query', () => {
      expect(buildFormsListQueryKey(null, '', 'all')[2]).toBe(null)
      expect(buildFormsListQueryKey(undefined, '', 'all')[2]).toBe(null)
      expect(buildFormsListQueryKey(ref(null), '', 'all')[2]).toBe(null)
    })
  })
})
