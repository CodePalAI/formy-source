import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { runInNewContext } from 'node:vm'
import { transformSync } from 'esbuild'
import { describe, expect, it, vi } from 'vitest'

type Middleware = (to: { path: string }) => Promise<unknown>

/**
 * `~/`-aliased imports, resolved the way the bundler would.
 *
 * The middleware is compiled and run in a bare VM precisely so that a
 * server-side pass over it can be observed with nothing mocked away. That only
 * works if its own imports load, and Node's `require` knows nothing about the
 * Nuxt alias — so the alias is resolved here and the target compiled the same
 * way the middleware is. Kept to leaf modules on purpose: anything the SSR path
 * pulls in should be small enough to load without a runtime behind it.
 */
function requireAliased(specifier: string) {
  if (!specifier.startsWith('~/')) {
    return createRequire(import.meta.url)(specifier)
  }

  const target = new URL(`../../${specifier.slice(2)}.js`, import.meta.url)
  const { code } = transformSync(readFileSync(target, 'utf8'), { format: 'cjs' })
  const module = { exports: {} }
  runInNewContext(code, { module, exports: module.exports, require: requireAliased })

  return module.exports
}

describe('root redirect server boundary', () => {
  it.each(['/', '/compare'])('preserves only the existing subdomain redirect during SSR of %s', async (path) => {
    const source = readFileSync(new URL('../../middleware/root-redirect.js', import.meta.url), 'utf8')
    const { code } = transformSync(source, {
      format: 'cjs',
      define: { 'import.meta.client': 'false', 'import.meta.server': 'true' },
    })
    const performRedirect = vi.fn().mockResolvedValue(undefined)
    const useCurrentActor = vi.fn()
    const useNuxtApp = vi.fn()
    const navigateTo = vi.fn()
    const module = { exports: {} as { default: Middleware } }
    runInNewContext(code, {
      module, exports: module.exports, require: requireAliased,
      defineNuxtRouteMiddleware: (handler: Middleware) => handler,
      useSubdomainRedirect: () => ({ performRedirect }),
      useCurrentActor, useNuxtApp, navigateTo,
    })
    await expect(module.exports.default({ path })).resolves.toBeUndefined()
    expect(performRedirect).toHaveBeenCalledExactlyOnceWith({ skipIfIframe: false })
    expect(useCurrentActor).not.toHaveBeenCalled()
    expect(useNuxtApp).not.toHaveBeenCalled()
    expect(navigateTo).not.toHaveBeenCalled()
  })
})
