import { afterEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'

/**
 * Staff impersonating an account must leave no trace the account holder could
 * meet: their identity is never handed to the support chat (whose unread
 * messages are emailed to the address it holds) or to product analytics.
 */
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

async function load(impersonating: boolean) {
  vi.resetModules()
  const crisp = vi.fn()
  const amplitude = vi.fn()
  vi.stubGlobal('ref', ref)
  vi.stubGlobal('useAuthStore', () => ({ isImpersonating: impersonating }))
  vi.stubGlobal('useCrisp', () => ({ setUser: crisp }))
  vi.stubGlobal('useAmplitude', () => ({ setUser: amplitude, logEvent: vi.fn() }))
  const { initServiceClients } = await import('../../composables/useAuthFlow')
  return { initServiceClients, crisp, amplitude }
}

describe('vendor identity during impersonation', () => {
  it('keeps the account holder\'s identity out of Crisp and Amplitude', async () => {
    const { initServiceClients, crisp, amplitude } = await load(true)

    initServiceClients({ id: 5, email: 'holder@example.test', name: 'Holder' })

    expect(crisp).not.toHaveBeenCalled()
    expect(amplitude).not.toHaveBeenCalled()
  })

  it('still identifies a person signed in as themselves', async () => {
    const { initServiceClients, crisp, amplitude } = await load(false)
    const user = { id: 5, email: 'holder@example.test', name: 'Holder' }

    initServiceClients(user)

    expect(crisp).toHaveBeenCalledWith(user)
    expect(amplitude).toHaveBeenCalledWith(user)
  })
})
