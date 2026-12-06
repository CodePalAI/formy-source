// Compress Nitro HTML/text responses using brotli/gzip per the request's
// Accept-Encoding header.
//
// Why this lives here and not in nginx/ALB:
// - Production traffic terminates at AWS ALB, which does NOT compress
//   responses on the way back to the client. Without this plugin the
//   homepage HTML ships uncompressed (~430 KB on /), which dominates
//   TTFB-to-LCP for users far from us-east-1.
// - `nitro.compressPublicAssets` only handles static `_nuxt/*` and
//   `public/*` assets at build time. The dynamic SSR document is a
//   separate code path and needs its own hook.
//
import { promisify } from 'node:util'
import { brotliCompress, constants as zlibConstants, deflate, gzip } from 'node:zlib'
import { canWriteResponseHeaders } from '../utils/responseHeaders.js'

const compressBody = {
  br: promisify(brotliCompress),
  deflate: promisify(deflate),
  gzip: promisify(gzip),
}

// Dynamic SSR compression sits directly on the TTFB path. Node's default
// Brotli quality is excellent for static build artifacts, but far too CPU-heavy
// for per-request HTML. Quality 4 keeps the homepage within a few KB of gzip
// while avoiding the multi-second server stall seen with quality 11.
const COMPRESSION_OPTIONS = {
  br: {
    params: {
      [zlibConstants.BROTLI_PARAM_QUALITY]: 4,
    },
  },
  deflate: { level: 6 },
  gzip: { level: 6 },
}

const SUPPORTED_ENCODINGS = ['br', 'gzip', 'deflate']

// Only compress text-ish payloads. Images/fonts/video are already
// compressed and re-running brotli on them just burns CPU. We match
// content-type prefixes the SSR renderer can plausibly emit.
const COMPRESSIBLE_PREFIXES = [
  'text/',
  'application/json',
  'application/javascript',
  'application/xml',
  'application/rss+xml',
  'application/atom+xml',
  'application/xhtml+xml',
  'application/manifest+json',
  'application/ld+json',
  'image/svg+xml',
]

// Below this size compression headers + dictionary overhead actually
// regress wire size. 1 KB is a conservative cutoff used by nginx/Apache
// defaults.
const MIN_COMPRESS_BYTES = 1024

function isCompressibleContentType(contentType) {
  if (!contentType) return false
  const lower = String(contentType).toLowerCase()
  return COMPRESSIBLE_PREFIXES.some((p) => lower.startsWith(p))
}

// Nuxt renders error pages (anything thrown through `createError`) by
// re-entering the app internally:
//
//   const res = await useNitroApp().localFetch('/__nuxt_error?...', {
//     headers: { ...reqHeaders, 'x-nuxt-error': 'true' },
//   })
//   const html = await res.text()
//   for (const [header, value] of res.headers.entries()) setResponseHeader(event, header, value)
//   return send(event, html)
//
// (nuxt/dist/core/runtime/nitro/handlers/error.js). Because the original
// request headers are forwarded, that inner render sees `Accept-Encoding: br`
// and this plugin hands back a compressed Buffer — which `res.text()` then
// decodes as UTF-8, turning every non-ASCII byte into U+FFFD, while the
// `Content-Encoding: br` header is copied verbatim onto the outer response.
// The browser gets a body that cannot be decompressed and renders a blank
// page (`ERR_CONTENT_DECODING_FAILED`).
//
// So: never compress the internal error render. Error pages are rare and tiny
// relative to the SSR documents this plugin exists for.
function isNuxtErrorRender(event) {
  if (event?.node?.req?.headers?.['x-nuxt-error']) return true
  return String(event?.path || '').startsWith('/__nuxt_error')
}

function bodyByteLength(body) {
  if (body == null) return 0
  if (typeof body === 'string') return Buffer.byteLength(body)
  if (body instanceof Uint8Array || Buffer.isBuffer(body)) return body.byteLength
  return 0
}

function bodyToBuffer(body) {
  if (typeof body === 'string') return Buffer.from(body)
  if (Buffer.isBuffer(body)) return body
  if (body instanceof Uint8Array) return Buffer.from(body)
  return null
}

function findHeaderKey(headers, name) {
  const lowerName = name.toLowerCase()
  return Object.keys(headers).find((key) => key.toLowerCase() === lowerName)
}

function getHeader(headers, name) {
  const key = findHeaderKey(headers, name)
  return key ? headers[key] : undefined
}

function setHeader(headers, name, value) {
  const key = findHeaderKey(headers, name) || name
  headers[key] = value
}

function getResponseHeader(response, event, name) {
  const headers = response?.headers
  const responseValue = headers ? getHeader(headers, name) : undefined
  if (responseValue !== undefined) return responseValue

  return event?.node?.res?.getHeader?.(name)
}

function setResponseHeader(response, event, name, value) {
  if (response?.headers) setHeader(response.headers, name, value)
  // A flushed response (SWR replay, streamed body) rejects header writes with
  // ERR_HTTP_HEADERS_SENT. See `canWriteResponseHeaders`.
  if (canWriteResponseHeaders(event)) event.node.res.setHeader?.(name, value)
}

function appendVary(response, event, value) {
  const existing = getResponseHeader(response, event, 'vary')
  if (!existing) {
    setResponseHeader(response, event, 'vary', value)
    return
  }

  const existingValues = String(existing).split(',').map((item) => item.trim().toLowerCase())
  if (existingValues.includes('*') || existingValues.includes(value.toLowerCase())) return

  setResponseHeader(response, event, 'vary', `${existing}, ${value}`)
}

function parseAcceptEncoding(accept) {
  const accepted = new Map()

  for (const entry of String(accept).toLowerCase().split(',')) {
    const [token, ...params] = entry.trim().split(';')
    if (!token) continue

    const qParam = params.map((param) => param.trim()).find((param) => param.startsWith('q='))
    const q = qParam ? Number(qParam.slice(2)) : 1

    if (Number.isFinite(q) && q > 0) {
      accepted.set(token, q)
    }
  }

  return accepted
}

function preferredCompression(accept) {
  const accepted = parseAcceptEncoding(accept)
  const wildcardQ = accepted.get('*') || 0
  let preferred = null

  for (const encoding of SUPPORTED_ENCODINGS) {
    const q = accepted.get(encoding) || wildcardQ
    if (q <= 0) continue

    if (!preferred || q > preferred.q) {
      preferred = { encoding, q }
    }
  }

  return preferred?.encoding
}

async function compressResponse(response, event) {
  if (isNuxtErrorRender(event)) return

  // Already encoded upstream (e.g. a route handler that returned a
  // pre-compressed buffer)? Leave it alone.
  const existingEncoding = getResponseHeader(response, event, 'content-encoding')
  if (existingEncoding) return

  // Honor the client's Accept-Encoding. If none of our supported algorithms
  // is acceptable, leave the body uncompressed.
  const accept = event?.node?.req?.headers?.['accept-encoding']
  if (!accept) return

  const encoding = preferredCompression(accept)
  if (!encoding) return

  const contentType = getResponseHeader(response, event, 'content-type')
  if (!isCompressibleContentType(contentType)) return

  if (bodyByteLength(response.body) < MIN_COMPRESS_BYTES) return

  const bodyBuffer = bodyToBuffer(response.body)
  if (!bodyBuffer) return

  const compressedBody = await compressBody[encoding](bodyBuffer, COMPRESSION_OPTIONS[encoding])
  if (compressedBody.byteLength >= bodyBuffer.byteLength) return

  response.body = compressedBody
  setResponseHeader(response, event, 'Content-Encoding', encoding)
  setResponseHeader(response, event, 'Content-Length', String(compressedBody.byteLength))
  appendVary(response, event, 'Accept-Encoding')
}

export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('render:response', async (response, { event }) => {
    try {
      // Route-rule SWR wraps the renderer and stores whatever this hook emits.
      // Keep cached route entries uncompressed so one visitor's Accept-Encoding
      // cannot poison the shared cache; `beforeResponse` compresses the final
      // body per request after the cache lookup.
      if (event?.context?.cache) return

      await compressResponse(response, event)
    } catch (err) {
      // Never let a compression failure take down a successful render.
      // The uncompressed body is already in `response`; just log and
      // move on so the client gets the original payload.
      console.error('[ssr-compression] failed to compress response', err)
    }
  })

  nitroApp.hooks.hook('beforeResponse', async (event, response) => {
    try {
      if (!response?.body) return
      // Nitro replays cached (SWR) bodies through this hook after the response
      // has already been flushed. Compressing then is wasted CPU on the TTFB
      // path for bytes nobody will receive.
      if (!canWriteResponseHeaders(event)) return
      await compressResponse(response, event)
    } catch (err) {
      console.error('[ssr-compression] failed to compress response', err)
    }
  })
})
