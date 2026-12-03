import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const post = vi.fn(() => Promise.resolve({ url: 'https://accounts.google.com/o/oauth2/auth' }))

vi.mock('../../api/base', () => ({
  apiService: {
    post: (...args: unknown[]) => post(...args),
    get: vi.fn(),
    delete: vi.fn(),
  },
}))

/**
 * `POST /oauth/connect/{provider}` rejects a body without `intent`, and the
 * owner only ever sees the validation message ("יש לבחור כוונת התחברות") in a
 * popup — which is what a user reported after trying to attach Google Sheets.
 * The parameter was dropped from the client once already, so it is pinned here.
 */
describe('oauth connect intent', () => {
  beforeEach(() => {
    post.mockClear()
  })

  it('connects an account with the integration intent by default', async () => {
    const { oauthApi } = await import('../../api/oauth.js')

    await oauthApi.connect('google', { autoClose: true })

    expect(post).toHaveBeenCalledWith('/oauth/connect/google', {
      intent: 'integration',
      autoClose: true,
    }, { credentials: 'include' })
  })

  it('lets a caller ask for a different intent', async () => {
    const { oauthApi } = await import('../../api/oauth.js')

    await oauthApi.connect('google', { intent: 'forms_import' })

    expect(post).toHaveBeenCalledWith('/oauth/connect/google', { intent: 'forms_import' }, { credentials: 'include' })
  })

  it('signs in with the auth intent, which a caller cannot override', async () => {
    const { oauthApi } = await import('../../api/oauth.js')

    await oauthApi.redirect('google', { intent: 'integration', intention: '/forms' })

    expect(post).toHaveBeenCalledWith('/oauth/connect/google', {
      intent: 'auth',
      intention: '/forms',
    }, { credentials: 'include' })
  })

  // Connect sets the cookie that binds the flow to this browser, and the
  // callback is refused without it (api: OAuthBrowserBinding). Split-origin
  // development sends cookies only when the request asks for them.
  it('sends the browser-binding cookie on both callbacks', async () => {
    const { oauthApi } = await import('../../api/oauth.js')
    const { authApi } = await import('../../api/auth.js')

    await oauthApi.callback('google', { code: 'c', state: 's' })
    await authApi.oauth.callback('apple', { code: 'c', state: 's' })

    expect(post).toHaveBeenCalledWith('/oauth/google/callback', { code: 'c', state: 's' }, { credentials: 'include' })
    expect(post).toHaveBeenCalledWith('/oauth/apple/callback', { code: 'c', state: 's' }, { credentials: 'include' })
  })

  it('forwards extra connect options from the composable to the request body', () => {
    // The Google Forms import screens call `connect(..., { intent: 'forms_import' })`
    // for the narrower `forms.body.readonly` scope. A four-parameter signature
    // swallows that argument and asks Google for the wrong permission instead.
    const source = readFileSync(
      resolve(__dirname, '../../composables/query/useOAuth.js'),
      'utf8'
    )

    expect(source).toMatch(
      /const connect = \(service, redirect = false, newtab = false, autoClose = false, additionalData = \{\}\)/
    )
    expect(source).toMatch(/\.\.\.additionalData/)
  })
})
