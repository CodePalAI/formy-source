import { describe, it, expect } from 'vitest'
import { ref } from 'vue'
import {
  TRASHED_FORMS_QUERY_ROOT,
  TRASHED_FORMS_SORTS,
  buildTrashedFormsParams,
  buildTrashedFormsQueryKey,
} from '../../composables/query/forms/useTrashedForms.helpers.js'

/**
 * Phase 5d — pure contract of the trashed-forms query surface.
 *
 * Locks down:
 *   - The canonical query-key root so `invalidateQueries({ queryKey: root })`
 *     catches every active (workspaceId) variant.
 *   - Workspace-scoped key shape (so switching workspaces doesn't leak
 *     trashed entries).
 *   - Page normalization in the outbound params builder.
 */
describe('useTrashedForms helpers (Phase 5d)', () => {
  describe('TRASHED_FORMS_QUERY_ROOT', () => {
    it('is the canonical ["forms", "trashed"] prefix', () => {
      expect(TRASHED_FORMS_QUERY_ROOT).toEqual(['forms', 'trashed'])
    })

    it('is the strict prefix of every concrete key', () => {
      const key = buildTrashedFormsQueryKey('ws-1')
      expect(key.slice(0, 2)).toEqual(TRASHED_FORMS_QUERY_ROOT)
    })
  })

  describe('buildTrashedFormsQueryKey', () => {
    it('produces a workspace-scoped key with a default filters segment', () => {
      expect(buildTrashedFormsQueryKey('ws-1')).toEqual([
        'forms',
        'trashed',
        'ws-1',
        { search: '', sort: 'recent' },
      ])
    })

    it('normalizes missing workspace to null (stable cache)', () => {
      expect(buildTrashedFormsQueryKey(null)).toEqual(['forms', 'trashed', null, { search: '', sort: 'recent' }])
      expect(buildTrashedFormsQueryKey(undefined)).toEqual(['forms', 'trashed', null, { search: '', sort: 'recent' }])
    })

    it('folds search + sort into the key so filters refetch', () => {
      expect(buildTrashedFormsQueryKey('ws-1', { search: 'חשבונית', sort: 'name' })).toEqual([
        'forms',
        'trashed',
        'ws-1',
        { search: 'חשבונית', sort: 'name' },
      ])
    })

    it('unwraps refs', () => {
      const ws = ref('ws-42')
      expect(buildTrashedFormsQueryKey(ws)).toEqual(['forms', 'trashed', 'ws-42', { search: '', sort: 'recent' }])
      ws.value = null
      expect(buildTrashedFormsQueryKey(ws)).toEqual(['forms', 'trashed', null, { search: '', sort: 'recent' }])
    })

    it('distinguishes keys across workspaces and filters', () => {
      expect(buildTrashedFormsQueryKey('ws-1')).not.toEqual(buildTrashedFormsQueryKey('ws-2'))
      expect(buildTrashedFormsQueryKey('ws-1', { search: 'a' })).not.toEqual(
        buildTrashedFormsQueryKey('ws-1', { search: 'b' }),
      )
    })
  })

  describe('buildTrashedFormsParams', () => {
    it('defaults to page 1', () => {
      expect(buildTrashedFormsParams()).toEqual({ page: 1 })
      expect(buildTrashedFormsParams({})).toEqual({ page: 1 })
    })

    it('passes through valid page numbers', () => {
      expect(buildTrashedFormsParams({ page: 2 })).toEqual({ page: 2 })
      expect(buildTrashedFormsParams({ page: 25 })).toEqual({ page: 25 })
    })

    it('clamps zero / negative / non-numeric pages to 1', () => {
      expect(buildTrashedFormsParams({ page: 0 })).toEqual({ page: 1 })
      expect(buildTrashedFormsParams({ page: -3 })).toEqual({ page: 1 })
      expect(buildTrashedFormsParams({ page: 'junk' })).toEqual({ page: 1 })
      expect(buildTrashedFormsParams({ page: null })).toEqual({ page: 1 })
    })

    it('includes a trimmed search term and omits it when blank', () => {
      expect(buildTrashedFormsParams({ search: '  חשבונית  ' })).toEqual({ page: 1, search: 'חשבונית' })
      expect(buildTrashedFormsParams({ search: '   ' })).toEqual({ page: 1 })
      expect(buildTrashedFormsParams({ search: '' })).toEqual({ page: 1 })
    })

    it('includes non-default whitelisted sorts only', () => {
      expect(buildTrashedFormsParams({ sort: 'name' })).toEqual({ page: 1, sort: 'name' })
      expect(buildTrashedFormsParams({ sort: 'oldest' })).toEqual({ page: 1, sort: 'oldest' })
      // Default sort is omitted to keep the URL clean.
      expect(buildTrashedFormsParams({ sort: 'recent' })).toEqual({ page: 1 })
      // Unknown sort tokens are dropped.
      expect(buildTrashedFormsParams({ sort: 'bogus' })).toEqual({ page: 1 })
    })
  })

  describe('TRASHED_FORMS_SORTS', () => {
    it('whitelists exactly recent / oldest / name', () => {
      expect(TRASHED_FORMS_SORTS).toEqual(['recent', 'oldest', 'name'])
    })
  })
})
