import assert from 'node:assert/strict'
import { lstat } from 'node:fs/promises'
import { basename, join } from 'node:path'
import test from 'node:test'
import { startOwnedBackend } from './backend.mjs'
import { currentTotp, privateJson, privateRequest, privateStep, requireLive, scanPrivateFiles } from './support.mjs'

test('backend-only launcher runs real password/MFA and removes its owned runtime without a frontend', {
  skip: process.env.FORMY_MCP_LIVE_E2E !== '1',
}, async () => {
  let backend
  await privateStep('backend-only-qualification-failed', async () => {
    try {
      backend = await startOwnedBackend({
        qualifiedWiringSha: process.env.MCP_LIVE_WIRING_SHA, actorNames: ['native', 'other'], cataloguePageSize: 2,
      })
      const actor = backend.actors.native
      const featureFlags = await privateRequest(backend.origin, '/api/content/feature-flags', { ca: backend.ca })
      requireLive(featureFlags.status === 200 && featureFlags.headers['x-formy-mcp-live-run'] === basename(backend.runtimePath), 'real-feature-flags-unavailable')
      requireLive(backend.metadata.catalogue_page_size === 2, 'catalogue-page-size-mismatch')
      const headers = { Accept: 'application/json', 'Content-Type': 'application/json', 'User-Agent': 'Formy owned native qualification' }
      const login = await privateRequest(backend.origin, '/api/login', {
        ca: backend.ca, method: 'POST', headers,
        body: JSON.stringify({ email: actor.email, password: actor.password, remember: false }),
      })
      const pending = privateJson(login.bytes)
      requireLive(login.status === 422 && pending.requires_2fa === true
        && typeof pending.pending_auth_token === 'string', 'real-mfa-challenge-missing')
      const code = currentTotp(actor.totp)
      const verified = await privateRequest(backend.origin, '/api/auth/two-factor/verify', {
        ca: backend.ca, method: 'POST', headers,
        body: JSON.stringify({ pending_auth_token: pending.pending_auth_token, code }),
      })
      const signedIn = privateJson(verified.bytes)
      requireLive(verified.status === 200 && typeof signedIn.token === 'string', 'real-mfa-verification-failed')
      requireLive((await privateRequest(backend.origin, '/login', { ca: backend.ca })).status === 503, 'unexpected-frontend-service')
      await backend.scanPrivateFiles()
      await scanPrivateFiles(join(backend.runtimePath, 'storage'), [pending.pending_auth_token, signedIn.token, JSON.stringify(code)])
    } finally {
      await backend?.close()
    }
    assert.equal(await lstat(backend.runtimePath).then(() => false, error => error.code === 'ENOENT'), true)
    await backend.close()
  })
})
