// The public OpenAPI spec (Tomer Gal, 2026-10-24): server/assets/api-reference/
// openapi.yaml, built from docs/api-reference/openapi.yaml by
// scripts/build-public-openapi.mjs, sent byte for byte. It lives in server
// assets rather than public/ because a new top-level public folder costs every
// deploy two more CloudFront wildcard invalidations, past the 15 allowed in
// progress (test/unit/how-to-videos.test.ts).
//
// Like the changelog feed, it is a file for API clients and tools on the
// marketing site, not a page: an ETag of its own bytes, an hour of public
// caching, noindex, and nothing on a customer's form domain.
import { createHash } from 'node:crypto'
import { appendResponseHeader, createError, getRequestHeader, handleCacheHeaders, setHeader } from 'h3'

const OPENAPI_ASSET = 'api-reference/openapi.yaml'

let file = null

async function load() {
  if (file) return file
  // A Buffer from the filesystem in development, the file's text where a
  // production build inlines it.
  const raw = await useStorage('assets:server').getItemRaw(OPENAPI_ASSET)
  if (raw === null || raw === undefined) return null
  const body = typeof raw === 'string' ? raw : Buffer.from(raw).toString('utf8')
  file = { body, etag: `W/"${createHash('sha256').update(body).digest('hex').slice(0, 32)}"` }
  return file
}

export default defineEventHandler(async (event) => {
  if (getRequestHeader(event, 'user-custom-domain')) {
    throw createError({ statusCode: 404, statusMessage: 'Not Found' })
  }

  const spec = await load()
  if (!spec) {
    throw createError({ statusCode: 404, statusMessage: 'Not Found' })
  }

  setHeader(event, 'Content-Type', 'text/yaml; charset=utf-8')
  setHeader(event, 'X-Robots-Tag', 'noindex')
  // API viewers and editors on other sites (Swagger Editor, Redocly, Postman's
  // web app) fetch the spec from the browser.
  setHeader(event, 'Access-Control-Allow-Origin', '*')
  appendResponseHeader(event, 'Vary', 'User-Custom-Domain')
  if (handleCacheHeaders(event, { etag: spec.etag, maxAge: 3600 })) {
    return null
  }
  return spec.body
})
