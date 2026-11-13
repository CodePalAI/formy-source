import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createFetch } from 'ofetch'
import { QueryClient } from '@tanstack/vue-query'
import { readFileSync } from 'node:fs'
import {
  API_RETRY_STATUS_CODES,
  shouldRetryApiMutation,
  shouldRetryApiQuery,
} from '../../lib/api-retry.js'
import { getOpnRequestsOptions } from '../../composables/useOpnApi.js'

vi.mock('~/lib/utils.js', () => ({
  getDomain: vi.fn(),
  getHost: vi.fn(),
  customDomainUsed: () => false,
}))
vi.mock('~/lib/audit/visitor.js', () => ({
  VISITOR_HEADER: 'X-Formy-Visitor',
  readVisitorId: () => null,
}))
vi.mock('~/lib/sentry/apiFailure.js', () => ({
  isUnreportedGatewayFailure: () => false,
  reportGatewayFailure: vi.fn(),
  willRetryFetch: () => false,
  gatewayRetryDelay: () => 0,
}))

beforeEach(() => {
  vi.stubGlobal('useRuntimeConfig', () => ({ public: { apiBase: 'https://api.example.test' } }))
  vi.stubGlobal('useCurrentActor', () => ({ token: { value: null } }))
  // The fetch layer asks whether this tab refuses the session's token (composables/useRefusedToken.js): it does not here
  vi.stubGlobal('useRefusedToken', () => ({ isRefused: { value: false } }))
})

afterEach(() => vi.unstubAllGlobals())

describe('API rate limit retries', () => {
  it.each([
    { status: 429 },
    { statusCode: 429 },
    { response: { status: 429 } },
    { status: '429' },
  ])('does not retry throttled queries or mutations: %j', (error) => {
    expect(shouldRetryApiQuery(0, error)).toBe(false)
    expect(shouldRetryApiMutation(0, error)).toBe(false)
  })

  it('sends only one request through both ofetch and TanStack Query after a 429', async () => {
    const transport = vi.fn(() => Promise.resolve(new Response('{"message":"Too many attempts"}', {
      status: 429,
      headers: { 'Content-Type': 'application/json', 'Retry-After': '60' },
    })))
    const fetch = createFetch({ fetch: transport })
    const client = new QueryClient({
      defaultOptions: { queries: { retry: shouldRetryApiQuery, retryDelay: 0 } },
    })

    await expect(client.fetchQuery({
      queryKey: ['rate-limit'],
      queryFn: () => fetch('/content/feature-flags', getOpnRequestsOptions('/content/feature-flags', {})),
    })).rejects.toMatchObject({ status: 429 })
    expect(transport).toHaveBeenCalledTimes(1)
    client.clear()
  })

  it('preserves retries for transient failures and explicit no-retry overrides', async () => {
    const transport = vi.fn()
      .mockResolvedValueOnce(new Response('{}', { status: 503 }))
      .mockResolvedValueOnce(new Response('{"ok":true}', {
        headers: { 'Content-Type': 'application/json' },
      }))
    const fetch = createFetch({ fetch: transport })

    await expect(fetch('/test', { retryStatusCodes: API_RETRY_STATUS_CODES })).resolves.toEqual({ ok: true })
    expect(transport).toHaveBeenCalledTimes(2)
    expect(getOpnRequestsOptions('/test', { retry: 0 }).retry).toBe(0)
    expect(API_RETRY_STATUS_CODES).not.toContain(429)
    expect(shouldRetryApiQuery(0, { status: 408 })).toBe(true)
    expect(shouldRetryApiQuery(2, { status: 503 })).toBe(true)
    expect(shouldRetryApiQuery(3, { status: 503 })).toBe(false)
    expect(shouldRetryApiQuery(0, { status: 422 })).toBe(false)
    expect(shouldRetryApiMutation(0, { status: 503 })).toBe(true)
    expect(shouldRetryApiMutation(1, { status: 503 })).toBe(false)
    expect(shouldRetryApiMutation(0, { status: 422 })).toBe(false)
  })

  it('wires the shared policies into the application query client', () => {
    const plugin = readFileSync(new URL('../../plugins/01.vue-query.ts', import.meta.url), 'utf8')
    expect(plugin).toContain('retry: shouldRetryApiQuery')
    expect(plugin).toContain('retry: shouldRetryApiMutation')
  })
})
