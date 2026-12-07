#!/usr/bin/env node
// A stand-in for the API, answering as it will once a refresh file's rows are
// written (rows.mjs), so a local build of the site can be captured before the
// release that writes them (docs/seo/images/README.md, "Rendering ahead of a
// template refresh"):
//
//   npm run seo:images:rows-api -- --rows ../api/resources/data/forms/templates/<file>.json
//
// Start the site with NUXT_PUBLIC_API_BASE and NUXT_PRIVATE_API_BASE at the
// address it prints, then render with --rows and the same file.
//
// Every request goes on to the API (--api, production's by default). In the
// answers of /templates and /templates/<slug>, each template whose row the
// migration writes gets the file's columns, served as the API serves them;
// the rest of every answer is the API's own. Only GET, HEAD and OPTIONS pass:
// a capture never writes to the API. A HEAD of those two routes is asked as a
// GET, so its headers describe the rewritten answer; and a redirect to
// another address of the API points at the stand-in instead, so a client
// that follows it stays here.
//
// --rows <file>   the refresh file (required)
// --api <url>     the API to stand in for (default https://formy.co.il/api)
// --port <n>      the port to listen on (default 3489, on 127.0.0.1)
//
// GET /__rows tells what it stands in for: the file, its SHA-256, the class
// of each slug (ROW_CLASSES) and the answers it rewrote.
import { createServer } from 'node:http'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

import { readTemplateContentFiles } from '../../../lib/templates/template-content-files.mjs'
import { PRODUCTION_API, ROW_CLASSES, classifyRows, readRows, templateAnswers, withRowColumns } from './rows.mjs'

export const ROWS_API_PORT = 3489
const READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])
// Not passed on: what belongs to one hop, what the stand-in's own fetch sets,
// and who is asking. The API sees an anonymous visitor, as a crawler is.
const REQUEST_HEADERS_DROPPED = new Set(['host', 'connection', 'keep-alive', 'content-length', 'transfer-encoding', 'accept-encoding', 'origin', 'referer', 'cookie', 'authorization'])
// Not passed back: what belongs to one hop, what fetch already decoded, the
// API's cookies and its CORS answer, which the stand-in gives for the site.
const RESPONSE_HEADERS_DROPPED = new Set(['connection', 'keep-alive', 'transfer-encoding', 'content-encoding', 'content-length', 'set-cookie', 'vary'])
// Not passed back with a rewritten answer: they describe the API's bytes.
const REWRITTEN_HEADERS_DROPPED = new Set(['etag', 'last-modified', 'content-md5'])

const isPlainObject = value => value !== null && typeof value === 'object' && !Array.isArray(value)

/**
 * The stand-in's request handler, for node:http. `rows` and `classes` come
 * from rows.mjs (readRows, classifyRows); `fetch` reaches the API. Its
 * `served` counts the answers it rewrote: per slug for /templates/<slug>,
 * and those of /templates.
 */
export function rowsApiHandler({ rows, classes, api = PRODUCTION_API, fetch: get = globalThis.fetch, file = null, sha256 = null, log = () => {} }) {
  const base = new URL(api)
  const prefix = base.pathname.replace(/\/+$/, '')
  const served = { detail: new Map(), list: 0, refused: 0 }
  const rewritten = (template) => {
    const slug = isPlainObject(template) ? template.slug : null
    return typeof slug === 'string' && classes.get(slug) === 'row' ? withRowColumns(template, rows.get(slug)) : template
  }
  const rewrite = {
    detail: (answer) => {
      const next = rewritten(answer)
      if (next !== answer) served.detail.set(answer.slug, (served.detail.get(answer.slug) || 0) + 1)
      return next
    },
    list: (answer) => {
      const list = Array.isArray(answer) ? answer : isPlainObject(answer) && Array.isArray(answer.data) ? answer.data : null
      if (!list) return answer
      const next = list.map(rewritten)
      if (next.every((template, index) => template === list[index])) return answer
      served.list += 1
      return Array.isArray(answer) ? next : { ...answer, data: next }
    },
  }
  const status = () => ({
    file,
    sha256,
    api: `${base.origin}${prefix}`,
    classes: Object.fromEntries(classes),
    served: { detail: Object.fromEntries(served.detail), list: served.list, refused: served.refused },
  })

  return async (request, response) => {
    const origin = request.headers.origin
    const cors = () => {
      if (!origin) return
      response.setHeader('access-control-allow-origin', origin)
      response.setHeader('access-control-allow-credentials', 'true')
      response.setHeader('vary', 'Origin')
    }
    const send = (code, body, type = 'application/json') => {
      cors()
      response.statusCode = code
      response.setHeader('content-type', type)
      response.end(typeof body === 'string' ? body : JSON.stringify(body))
    }
    try {
      const url = new URL(request.url, 'http://stand-in')
      if (request.method === 'GET' && url.pathname === '/__rows') return send(200, status())
      if (!READ_METHODS.has(request.method)) {
        served.refused += 1
        log(`refused ${request.method} ${url.pathname}: the stand-in only reads`)
        return send(405, { message: 'The rows stand-in only reads: GET, HEAD and OPTIONS.' })
      }
      if (request.method === 'OPTIONS') {
        cors()
        response.statusCode = 204
        response.setHeader('access-control-allow-methods', 'GET, HEAD, OPTIONS')
        response.setHeader('access-control-allow-headers', request.headers['access-control-request-headers'] || '*')
        response.setHeader('access-control-max-age', '600')
        return response.end()
      }
      if (url.pathname !== prefix && !url.pathname.startsWith(`${prefix}/`)) return send(404, { message: `Not under ${prefix}.` })

      const route = url.pathname.slice(prefix.length)
      const kind = route === '/templates' ? 'list' : /^\/templates\/[^/]+$/.test(route) ? 'detail' : null
      const read = request.method === 'GET' || request.method === 'HEAD'
      const headers = new Headers()
      for (const [name, value] of Object.entries(request.headers)) {
        if (!REQUEST_HEADERS_DROPPED.has(name) && value !== undefined) headers.set(name, Array.isArray(value) ? value.join(', ') : value)
      }
      const method = kind && request.method === 'HEAD' ? 'GET' : request.method
      const answer = await get(`${base.origin}${url.pathname}${url.search}`, { method, headers, redirect: 'manual' })
      let body = Buffer.from(await answer.arrayBuffer())
      let changed = false
      if (kind && read && answer.ok && /\bjson\b/.test(answer.headers.get('content-type') || '')) {
        let data
        try {
          data = JSON.parse(body.toString('utf8'))
        } catch (error) {
          log(`error ${request.method} ${request.url}: the API's answer is not JSON: ${error.message}`)
          return send(502, { message: `The rows stand-in could not read the API's answer as JSON: ${error.message}` })
        }
        const next = rewrite[kind](data)
        if (next !== data) {
          body = Buffer.from(JSON.stringify(next))
          changed = true
        }
      }
      // A redirect to another address of the API leads to the stand-in.
      const located = (value) => {
        let target
        try {
          target = new URL(value, `${base.origin}${url.pathname}`)
        } catch {
          return value
        }
        const withinApi = target.origin === base.origin && (target.pathname === prefix || target.pathname.startsWith(`${prefix}/`))
        const own = request.headers.host || `127.0.0.1:${request.socket.localPort}`
        return withinApi ? `http://${own}${target.pathname}${target.search}${target.hash}` : value
      }
      response.statusCode = answer.status
      for (const [name, value] of answer.headers) {
        if (RESPONSE_HEADERS_DROPPED.has(name) || name.startsWith('access-control-') || (changed && REWRITTEN_HEADERS_DROPPED.has(name))) continue
        response.setHeader(name, name === 'location' ? located(value) : value)
      }
      cors()
      // A 204 or 304 answer has no body, and a HEAD answer sends none: its
      // length is measured only when its body was asked for as a GET.
      const bodyless = answer.status === 204 || answer.status === 304
      if (!bodyless && method === 'GET') response.setHeader('content-length', String(body.length))
      response.end(bodyless || request.method === 'HEAD' ? undefined : body)
    } catch (error) {
      log(`error ${request.method} ${request.url}: ${error.message}`)
      if (!response.headersSent) send(502, { message: `The rows stand-in could not reach the API: ${error.message}` })
      else response.destroy(error)
    }
  }
}

export function parseArgs(argv) {
  const args = { rows: null, api: PRODUCTION_API, port: ROWS_API_PORT }
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    const value = () => {
      const next = argv[index + 1]
      if (next === undefined) throw new Error(`${arg} needs a value`)
      index += 1
      return next
    }
    if (arg === '--rows') args.rows = resolve(value())
    else if (arg === '--api') args.api = value().replace(/\/+$/, '')
    else if (arg === '--port') args.port = Number(value())
    else throw new Error(`unknown argument ${arg}`)
  }
  if (!args.rows) throw new Error('--rows <file> is required')
  if (!Number.isInteger(args.port) || args.port < 0 || args.port > 65535) throw new Error('--port needs a port number')
  return args
}

/** Reads the file, classes its slugs against the API and listens. */
export async function startRowsApi(argv = process.argv.slice(2), { log = console.error } = {}) {
  const args = parseArgs(argv)
  const { rows, sha256 } = readRows(args.rows)
  const classes = await classifyRows(rows, { files: readTemplateContentFiles(), answer: templateAnswers(args.api) })
  log(`rows stand-in: ${args.rows} (sha256 ${sha256.slice(0, 12)}), ${rows.size} templates`)
  for (const [slug, kind] of classes) log(`  ${kind.padEnd(8)} ${slug}: ${kind === 'row' ? Object.keys(rows.get(slug)).join(', ') : ROW_CLASSES[kind]}`)
  const server = createServer(rowsApiHandler({ rows, classes, api: args.api, file: args.rows, sha256, log }))
  await new Promise((done, fail) => {
    server.once('error', fail)
    server.listen(args.port, '127.0.0.1', done)
  })
  const { port } = server.address()
  log(`rows stand-in: http://127.0.0.1:${port}${new URL(args.api).pathname.replace(/\/+$/, '')} answers for ${args.api}`)
  return server
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  startRowsApi().catch((error) => {
    console.error(error)
    process.exitCode = 1
  })
}
