import { describe, expect, it } from 'vitest'
import cases from '../fixtures/audit-authoring-routes.json'
import {
  AUTHORING_ROUTES, authoringFormId, authoringPath, authoringPayload,
  authoringQueryKey, isFormAuthoringRoute, isFormUrl, isIgnoredView,
} from '../../lib/audit/routes.js'

describe('audit route contract shared with the API', () => {
  it.each(cases)('$name at $path', ({ path, name, canonical }) => {
    expect(authoringPath(path, name)).toBe(canonical)
    expect(isIgnoredView(path, name)).toBe(canonical === null)
  })

  it('covers every current authoring name without automatically admitting children', () => {
    expect(cases.filter(item => item.canonical).map(item => item.name).sort()).toEqual(Object.keys(AUTHORING_ROUTES).sort())
    for (const name of [undefined, null, 'forms-createsomething', 'forms-slug-edited', 'forms-slug-show-new']) {
      expect(isFormAuthoringRoute(name)).toBe(false)
    }
    expect(isIgnoredView('/', 'forms-slug')).toBe(true)
    expect(isIgnoredView('/forms/unknown', undefined)).toBe(true)
    expect(isIgnoredView('/home', 'home')).toBe(false)
    expect(isIgnoredView('/templates', 'templates')).toBe(false)
  })

  it.each([
    '/forms/private?answer=secret', 'https://example.test/forms/private/edit',
    '/%66orms/private', '/elsewhere/../forms/private', '//example.test/forms/private', 'http://[',
    '/elsewhere/%2e%2e/forms/private', '/forms\\private',
  ])('suppresses form or malformed referrer %s', (url) => {
    expect(isFormUrl(url)).toBe(true)
  })

  it('leaves ordinary acquisition referrers alone', () => {
    expect(isFormUrl('https://www.google.com/search?q=form')).toBe(false)
    expect(isFormUrl('/templates')).toBe(false)
    expect(isFormUrl(null)).toBe(false)
  })
})

describe('successful private-load adapter', () => {
  const route = { params: { slug: 'synthetic-form' } }
  const success = { status: 'success', fetchStatus: 'idle', data: { id: 42, slug: 'synthetic-form' } }

  it('uses only matching successful private data, not editable form contents', () => {
    expect(authoringQueryKey('synthetic-form')).toEqual(['forms', 'private', 'slug', 'synthetic-form'])
    expect(authoringFormId(route, success)).toBe(42)
    expect(authoringFormId(route, { ...success, data: { ...success.data, title: 'PRIVATE', properties: ['ANSWER'] } })).toBe(42)
  })

  it.each([
    undefined,
    { ...success, status: 'pending' },
    { ...success, status: 'error' },
    { ...success, fetchStatus: 'fetching' },
    { ...success, fetchStatus: 'paused' },
    { ...success, isInvalidated: true },
    { ...success, data: { id: 42, slug: 'previous-form' } },
    { ...success, data: { id: -1, slug: 'synthetic-form' } },
    { ...success, data: { id: '42', slug: 'synthetic-form' } },
  ])('does not count cold, stale, failed or mismatched data', (state) => {
    expect(authoringFormId(route, state)).toBeNull()
  })

  it('builds only canonical route metadata and a transient numeric authorization ID', () => {
    expect(authoringPayload('/forms/synthetic-form/edit', 'forms-slug-edit', 42)).toEqual({
      url: '/forms/[form]/edit', path: '/forms/[form]/edit', targetId: 42,
      properties: { route: 'forms-slug-edit', phase: 'enter', audit_contract: 'authoring-v1' },
    })
    expect(authoringPayload('/forms/synthetic-form/edit', 'forms-slug-edit', null)).toBeNull()
    expect(authoringPayload('/forms/create/guest', 'forms-create-guest', null)?.targetId).toBeNull()
  })
})
