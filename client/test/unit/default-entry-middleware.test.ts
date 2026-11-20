import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * The marker resolver: the one place that answers "where should this account
 * start?" for callers that cannot answer it themselves.
 *
 * Two properties matter more than the routing itself. The marker must never
 * survive a navigation — it is a question, and a question left in the URL bar
 * becomes a shareable link, a back-button trap, and a redirect loop. And it
 * must only be answerable on the dashboard, or `?entry=default` pasted onto any
 * URL becomes a way to make the app navigate on a stranger's behalf.
 */
const navigateTo = vi.fn((destination, options) => ({ destination, options }))
const getQueryData = vi.fn()
const actor = { isAuthenticated: { value: true }, isLocalActorMode: { value: false } }

vi.mock('@tanstack/vue-query', () => ({ useQueryClient: () => ({ getQueryData }) }))
vi.stubGlobal('defineNuxtRouteMiddleware', (handler: unknown) => handler)
vi.stubGlobal('navigateTo', navigateTo)
vi.stubGlobal('useCurrentActor', () => actor)

type Route = { name?: string, path?: string, query?: Record<string, unknown>, hash?: string }

const { default: defaultEntry } = await import('../../middleware/03.default-entry.global.js') as {
  default: (to: Route) => { destination: unknown, options: unknown } | undefined
}

const MARKED = { name: 'home', path: '/home', query: { entry: 'default' }, hash: '' }

const visit = (to: Route) => defaultEntry({ name: 'home', path: '/home', query: {}, hash: '', ...to })

beforeEach(() => {
  vi.clearAllMocks()
  actor.isAuthenticated.value = true
  actor.isLocalActorMode.value = false
  getQueryData.mockReturnValue({ has_forms: false })
})

describe('default entry marker', () => {
  it('takes an account with no forms straight to creation', () => {
    expect(visit(MARKED)).toEqual({
      destination: { name: 'forms-create' },
      options: { replace: true },
    })
  })

  it('leaves an account with forms on the dashboard, marker removed', () => {
    getQueryData.mockReturnValue({ has_forms: true })

    expect(visit(MARKED)).toEqual({
      destination: { path: '/home', query: {}, hash: '' },
      options: { replace: true },
    })
  })

  it.each([
    ['the user query has not resolved', undefined],
    ['the flag is missing from the record', { id: 1 }],
    ['the flag is not a boolean', { has_forms: 'no' }],
  ])('prefers the dashboard when %s', (_case, cached) => {
    getQueryData.mockReturnValue(cached)

    expect(visit(MARKED).destination).toEqual({ path: '/home', query: {}, hash: '' })
  })

  it('ignores routes it has no business redirecting, but still strips the marker', () => {
    const result = visit({ name: 'forms-show', path: '/forms/abc', query: { entry: 'default', tab: 'stats' } })

    expect(result).toEqual({
      destination: { path: '/forms/abc', query: { tab: 'stats' }, hash: '' },
      options: { replace: true },
    })
    expect(getQueryData).not.toHaveBeenCalled()
  })

  it('leaves an unauthenticated arrival for the auth guard, minus the marker', () => {
    actor.isAuthenticated.value = false

    expect(visit(MARKED).destination).toEqual({ path: '/home', query: {}, hash: '' })
    expect(getQueryData).not.toHaveBeenCalled()
  })

  it('answers for a local actor, who is signed in without a session cookie', () => {
    actor.isAuthenticated.value = false
    actor.isLocalActorMode.value = true

    expect(visit(MARKED).destination).toEqual({ name: 'forms-create' })
  })

  it.each([
    ['no marker at all', {}],
    ['a different value', { entry: 'welcome' }],
    ['an array of values', { entry: ['default'] }],
  ])('does nothing for %s', (_case, query) => {
    expect(visit({ query })).toBeUndefined()
    expect(navigateTo).not.toHaveBeenCalled()
  })

  it('preserves the rest of the URL it strips the marker from', () => {
    getQueryData.mockReturnValue({ has_forms: true })
    const result = visit({ ...MARKED, query: { entry: 'default', ref: 'email' }, hash: '#forms' })

    expect(result.destination).toEqual({ path: '/home', query: { ref: 'email' }, hash: '#forms' })
  })

  it('never leaves the marker on any destination it produces', () => {
    const cases: Array<[Route, unknown]> = [
      [MARKED, { has_forms: false }],
      [MARKED, { has_forms: true }],
      [MARKED, undefined],
      [{ name: 'templates-slug', path: '/templates/x', query: { entry: 'default' } }, { has_forms: true }],
    ]

    for (const [to, cached] of cases) {
      getQueryData.mockReturnValue(cached)
      const { destination } = visit(to)
      expect((destination as { query?: Record<string, unknown> }).query ?? {}).not.toHaveProperty('entry')
    }
  })
})
