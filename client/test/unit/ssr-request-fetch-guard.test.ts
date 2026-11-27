import { readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

const clientRoot = resolve(__dirname, '../..')
const middlewareDir = resolve(clientRoot, 'middleware')

/**
 * Route middleware that asks our own Nitro API a question about *the current
 * visitor* has one way to get it wrong, and it is invisible in every cheap
 * test.
 *
 * Middleware runs during SSR on a hard navigation. A bare `$fetch` there opens
 * a fresh request that carries none of the caller's headers, so an endpoint
 * that reads the auth cookie sees an anonymous visitor and answers accordingly.
 * The page still renders, nothing throws, and the wrong answer looks exactly
 * like a correct one — a checkout handoff once silently left a signed-in
 * visitor on the wrong flow, and only a production build plus a
 * cookie-carrying curl showed it.
 *
 * `useRequestFetch()` forwards the incoming request's headers on the server and
 * behaves like `$fetch` in the browser, so it is correct in both passes.
 */
describe('route middleware', () => {
  const files = readdirSync(middlewareDir).filter(file => /\.(js|ts)$/.test(file))

  it('exists to be checked', () => {
    expect(files.length).toBeGreaterThan(0)
  })

  it.each(files)('%s never calls $fetch directly, which would drop request headers during SSR', (file) => {
    // Allow the string in comments explaining exactly that, never as a call.
    const withoutComments = readFileSync(resolve(middlewareDir, file), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/.*$/gm, '')

    expect(withoutComments, `${file} should resolve its fetch through useRequestFetch()`)
      .not.toMatch(/\$fetch\s*\(/)
  })
})
