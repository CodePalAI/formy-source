import { afterEach, describe, expect, it, vi } from 'vitest'
import { computed, reactive, ref } from 'vue'
import { watchSentryUser } from '../../lib/sentry/userContext.js'

const stops: Array<() => void> = []
afterEach(() => { stops.splice(0).forEach(stop => stop()) })

function tokenFor(id: number, extra = {}) {
  return `header.${Buffer.from(JSON.stringify({ sub: id, ...extra })).toString('base64url')}.signature`
}

const VISIT = { id: 'anon:0b6a1e1c-27a4-4f0e-9d1b-5c3f2a7e8d90' }

function harness({ anonymous = true } = {}) {
  const token = ref<string | null>(null)
  const user = ref<{ id: number; email?: string; name?: string } | null>(null)
  const local = ref(false)
  const auth = reactive({ isImpersonating: false })
  const setUser = vi.fn()
  const anonymousUser = vi.fn(() => VISIT)
  stops.push(watchSentryUser({
    actor: { token, user, isAuthenticated: computed(() => Boolean(token.value)), isLocalActorMode: local },
    auth,
    setUser,
    ...(anonymous ? { anonymousUser } : {}),
  }))
  return { token, user, local, auth, setUser, anonymousUser }
}

describe('diagnostic user context', () => {
  it('starts as an anonymous visit and identifies a hydrated account before the next event', () => {
    const state = harness()
    expect(state.setUser).toHaveBeenLastCalledWith(VISIT)
    // A token whose user is still loading is neither the visit nor the account.
    state.token.value = tokenFor(226)
    expect(state.setUser).toHaveBeenLastCalledWith(null)
    state.user.value = { id: 226, email: 'synthetic@example.test', name: 'Synthetic' }

    expect(state.setUser.mock.calls).toEqual([[VISIT], [null], [{ id: '226' }]])
  })

  it('handles registration caching the user before setting the token', () => {
    const state = harness()
    state.user.value = { id: 227 }
    expect(state.setUser).toHaveBeenLastCalledWith(VISIT)
    state.token.value = tokenFor(227)
    expect(state.setUser).toHaveBeenLastCalledWith({ id: '227' })
  })

  it('keeps the account id for a signed-in owner and never asks for a visit id', () => {
    const state = harness()
    state.anonymousUser.mockClear()
    state.token.value = tokenFor(226)
    state.user.value = { id: 226 }

    expect(state.setUser).toHaveBeenLastCalledWith({ id: '226' })
    expect(state.anonymousUser).not.toHaveBeenCalled()
  })

  it('goes back to the visit id on sign-out and to the account on sign-in again', () => {
    const state = harness()
    state.token.value = tokenFor(226)
    state.user.value = { id: 226 }
    state.token.value = null
    expect(state.setUser).toHaveBeenLastCalledWith(VISIT)
    state.token.value = tokenFor(226)
    expect(state.setUser).toHaveBeenLastCalledWith({ id: '226' })
  })

  it('sets no user for a visitor where no visit id is available', () => {
    const state = harness({ anonymous: false })
    expect(state.setUser.mock.calls).toEqual([[null]])
  })

  it('clears identity synchronously on logout or missing user data', () => {
    const state = harness()
    state.token.value = tokenFor(226)
    state.user.value = { id: 226 }
    state.user.value = null
    expect(state.setUser).toHaveBeenLastCalledWith(null)
    state.user.value = { id: 226 }
    state.token.value = null
    expect(state.setUser).toHaveBeenLastCalledWith(VISIT)
  })

  it('never attributes an account switch to stale cached user data', () => {
    const state = harness()
    state.token.value = tokenFor(226)
    state.user.value = { id: 226 }
    state.token.value = tokenFor(227)
    expect(state.setUser).toHaveBeenLastCalledWith(null)
    state.user.value = { id: 227 }
    expect(state.setUser).toHaveBeenLastCalledWith({ id: '227' })
  })

  it('does not attribute impersonation or local fixtures to a customer or a visit', () => {
    const state = harness()
    state.token.value = tokenFor(226)
    state.user.value = { id: 226 }
    state.auth.isImpersonating = true
    expect(state.setUser).toHaveBeenLastCalledWith(null)
    state.auth.isImpersonating = false
    state.local.value = true
    expect(state.setUser).toHaveBeenLastCalledWith(null)
    state.token.value = null
    expect(state.setUser).toHaveBeenLastCalledWith(null)
  })

  it.each([
    'invalid',
    tokenFor(226, { impersonating: true }),
    tokenFor(226, { admin_impersonating: true }),
    tokenFor(227),
  ])('rejects an inconsistent identity boundary', token => {
    const state = harness()
    state.user.value = { id: 226 }
    state.token.value = token
    expect(state.setUser.mock.calls).toEqual([[VISIT], [null]])
  })
})
