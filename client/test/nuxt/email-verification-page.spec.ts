// @vitest-environment nuxt
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import VerifyEmailPage from '~/pages/email/verify/[user].vue'

/**
 * This page's only job is to replay the emailed verification link back at the
 * API. Every query parameter on that link is covered by the signature, so the
 * page has to forward the query *verbatim* — a hand-picked allow-list silently
 * invalidates the signature the moment the API signs something new.
 *
 * That is not hypothetical. When the API started binding the link to the
 * address it was mailed to (a `hash` parameter), this page kept forwarding only
 * `attempt`/`expires`/`signature`. Every verification link died — first on the
 * signature check, then on the hash comparison — and users piled up unverified
 * with nothing anyone could act on, because the link looked perfectly valid in
 * the inbox.
 */

const mocks = vi.hoisted(() => ({
  open: vi.fn(),
  verify: vi.fn(),
  resend: vi.fn(),
}))

vi.mock('~/api/auth', () => ({
  authApi: {
    emailVerification: {
      open: mocks.open,
      verify: mocks.verify,
      resend: mocks.resend,
    },
  },
}))

// `mockNuxtImport` factories are evaluated in a scope that cannot see this
// file's `vi.hoisted` bindings, so the mutable route has to live somewhere both
// sides can reach at call time.
mockNuxtImport('useRoute', () => () => globalThis.__verifyPageRoute)
mockNuxtImport('useOpnSeoMeta', () => () => {})
mockNuxtImport('useAlert', () => () => ({ success: () => {}, error: () => {} }))
mockNuxtImport('useAuth', () => () => ({
  invalidateUser: () => {},
  user: () => ({ data: { value: null }, refetch: () => {} }),
}))

const SIGNED_QUERY = {
  expires: '1786000000',
  hash: 'da39a3ee5e6b4b0d3255bfef95601890afd80709',
  signature: 'b7c9f0e1a2d3c4b5a69788f1e4a9b9f2e2d3c4b5a69788f1e4a9b9f2e2d3c4b5',
}

/**
 * The page keys its `useAsyncData` call on the attempt id, and those keys are
 * shared across mounts inside one Nuxt app — reusing an id makes a later mount
 * replay an earlier test's handler. Each case gets its own.
 */
function signedQuery(attempt: string, extra: Record<string, string> = {}) {
  return { attempt, ...SIGNED_QUERY, ...extra }
}

function mountVerifyPage(query: Record<string, string>) {
  globalThis.__verifyPageRoute = { params: { user: '115' }, query }

  return mountSuspended(VerifyEmailPage, {
    global: {
      mocks: { $t: (key: string) => key },
      stubs: { SiteFooter: true, UIcon: true, UInput: true, UButton: true },
    },
  })
}

describe('email verification page', () => {
  beforeEach(() => {
    mocks.open.mockReset().mockResolvedValue(undefined)
    mocks.verify.mockReset().mockResolvedValue({ status: 'verified' })
    mocks.resend.mockReset().mockResolvedValue(undefined)
  })

  it('forwards every signed query parameter to the verify endpoint', async () => {
    const query = signedQuery('attempt-verify')
    await mountVerifyPage(query)

    expect(mocks.verify).toHaveBeenCalledTimes(1)
    expect(mocks.verify).toHaveBeenCalledWith('115', expect.objectContaining(query))
  })

  it('forwards every signed query parameter when recording the page open', async () => {
    const query = signedQuery('attempt-open')
    await mountVerifyPage(query)

    expect(mocks.open).toHaveBeenCalledWith('115', expect.objectContaining(query))
  })

  it('forwards signed parameters it has never heard of', async () => {
    const query = signedQuery('attempt-future', { some_future_binding: 'xyz' })
    await mountVerifyPage(query)

    expect(mocks.verify).toHaveBeenCalledWith('115', expect.objectContaining(query))
  })

  it('does not call the endpoint when the link carries no signature', async () => {
    await mountVerifyPage({ attempt: 'attempt-unsigned', expires: SIGNED_QUERY.expires })

    expect(mocks.verify).not.toHaveBeenCalled()
    expect(mocks.open).not.toHaveBeenCalled()
  })
})
