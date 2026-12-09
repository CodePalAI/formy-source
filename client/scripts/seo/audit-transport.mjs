import { normalizeOrigin } from '../../lib/seo/indexability-contract.js'

export function createAuditFetch({ expectedOrigin, fetchOrigin = expectedOrigin, requestHost = '', delayMs = 0 }) {
  const canonical = normalizeOrigin(expectedOrigin)
  const transport = normalizeOrigin(fetchOrigin)
  if (!canonical || !transport) throw new TypeError('SEO audit origins must be absolute HTTP(S) origins')
  const interval = Number(delayMs)
  if (!Number.isFinite(interval) || interval < 0) throw new TypeError('SEO audit request delay must be a nonnegative number')
  let nextRequestAt = 0

  return async (input, init = {}) => {
    const source = new URL(String(input))
    if (![canonical, transport].includes(source.origin) || source.username || source.password) {
      throw new Error(`SEO audit refused a URL outside its configured origins: ${source.origin}`)
    }
    const method = String(init.method || 'GET').toUpperCase()
    if (!['GET', 'HEAD'].includes(method)) throw new Error(`SEO audit refused a non-read-only method: ${method}`)

    const target = new URL(transport)
    target.pathname = source.pathname
    target.search = source.search
    const headers = new Headers(init.headers)
    if (requestHost) {
      headers.set('Host', requestHost)
      headers.set('X-Forwarded-Host', requestHost)
      headers.set('X-Forwarded-Proto', new URL(canonical).protocol.slice(0, -1))
    }
    if (interval) {
      const wait = Math.max(0, nextRequestAt - Date.now())
      nextRequestAt = Date.now() + wait + interval
      if (wait) await new Promise(resolve => setTimeout(resolve, wait))
    }
    return globalThis.fetch(target.href, { ...init, method, headers, redirect: 'manual' })
  }
}
