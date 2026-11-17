import { normalizeIndexHost } from '../../lib/seo/indexability-contract.js'

export function getDomain(url) {
  const host = normalizeIndexHost(url)
  return host.includes(':') ? `[${host}]` : host
}