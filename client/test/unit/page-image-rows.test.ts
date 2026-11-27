import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { type AddressInfo, connect } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { templatesApi } from '../../api/templates.js'
import { fetchTemplateDetail } from '../../composables/query/useTemplates.js'
import { templateContentInputs, templateRenderHash } from '../../lib/seo/template-page-images.js'
import { isFormyOwned } from '../../lib/templates/formy-owned.js'
import { readTemplateContentFiles, templateContentEntry } from '../../lib/templates/template-content-files.mjs'
import { resolveTemplateDetail, templatePageTransform } from '../../lib/templates/template-detail.js'
import { checkRowsCapture, parseArgs as parseRenderArgs, rowsForecast } from '../../scripts/seo/page-images/render.mjs'
import { ROWS_API_PORT, parseArgs as parseRowsApiArgs, rowsApiHandler } from '../../scripts/seo/page-images/rows-api.mjs'
import {
  PRODUCTION_API,
  ROW_CLASSES,
  ROW_COLUMNS,
  classifyRows,
  forecastTemplateForms,
  parseRows,
  readRows,
  rowClass,
  servedColumn,
  servedJson,
  templateAnswers,
  withRowColumns,
} from '../../scripts/seo/page-images/rows.mjs'

/**
 * A template page's images can be drawn before the release whose migration
 * writes its row (docs/seo/images/README.md, "Rendering ahead of a template
 * refresh"): the rows stand-in answers as the API will once the refresh
 * file's rows are written, and the render's forecast says which pages would
 * hide their images. What the API will serve, as read in
 * api/app/Console/Commands/Formy/ApplyTemplateContentCommand.php and
 * api/app/Models/Template.php: the command writes the columns raw, past
 * the model's Purify setters; Postgres keeps structure and questions as
 * jsonb, and the model's array cast decodes them to PHP arrays, so an empty
 * object is served as [] and an object keyed "0" to "n-1" as a list; every
 * other field stays as the API served it. Every slug, row and answer here is
 * a fixture, and nothing leaves the machine.
 */

vi.mock('../../api/templates.js', () => ({
  templatesApi: { get: vi.fn(), list: vi.fn() },
}))

const ROW_SLUG = 'synthetic-rows-template'
const USER_SLUG = 'synthetic-rows-user-template'
const UPSTREAM_SLUG = 'synthetic-rows-upstream-template'
const API = 'https://api.example.test/api'
const SITE = 'http://localhost:3488'
const STAMP = '2026-10-16T09:00:00.000000Z'

const columns = () => ({
  name: 'בקשה לדוגמה',
  short_description: null,
  description: '<p>תיאור לדוגמה עם <a href="https://example.test">קישור</a></p><script>alert(1)</script>',
  questions: [{ question: 'שאלה לדוגמה?', answer: '<p>תשובה <img src="x" onerror="alert(1)"></p>' }],
  structure: {
    title: 'טופס לדוגמה',
    settings: {},
    properties: [
      { id: 'a', type: 'text', name: 'שם לדוגמה', help: '<b>עזרה</b>', logic: {} },
      { id: 'b', type: 'select', name: 'בחירה לדוגמה', select: { options: { 1: { id: 'שתיים', name: 'שתיים' }, 0: { id: 'אחת', name: 'אחת' } } } },
    ],
  },
})

// The row as the API answers for it today, before the migration.
const detail = (slug = ROW_SLUG, extra = {}) => ({
  id: 41,
  slug,
  name: 'An English template',
  short_description: 'An English summary',
  description: '<p>An English description</p>',
  image_url: 'https://example.test/image.webp',
  cover_image_url: null,
  publicly_listed: true,
  types: ['request'],
  industries: [],
  related_templates: [],
  questions: [],
  structure: { title: 'An English title', properties: [{ id: 'a', type: 'text', name: 'Name' }] },
  creator_id: null,
  share_url: `https://formy.co.il/templates/${slug}`,
  created_at: STAMP,
  updated_at: STAMP,
  is_new: false,
  ...extra,
})

const summary = (slug = ROW_SLUG) => {
  const { id, name, short_description, image_url, cover_image_url, publicly_listed, types, industries, related_templates, created_at, updated_at, is_new } = detail(slug)
  return { id, name, slug, short_description, image_url, cover_image_url, publicly_listed, industries, types, related_templates, created_at, updated_at, is_new }
}

const refreshFile = (templates: unknown) => JSON.stringify({ description: 'a fixture', source_commit: 'abc1234', templates })

describe('the refresh file', () => {
  it('reads as the command reads it: each slug with the columns written for it, in file order', () => {
    const rows = parseRows(refreshFile([
      { slug: ROW_SLUG, columns: columns() },
      { slug: USER_SLUG, columns: { name: 'שם אחר' } },
    ]))
    expect([...rows.keys()]).toStrictEqual([ROW_SLUG, USER_SLUG])
    expect(rows.get(ROW_SLUG)).toStrictEqual(columns())
    expect(ROW_COLUMNS).toStrictEqual(['name', 'short_description', 'description', 'questions', 'structure'])
  })

  it('takes a name of up to 255 characters, counted as PHP\'s mb_strlen counts them, and trims as PHP does', () => {
    const named = (name: string) => () => parseRows(refreshFile([{ slug: ROW_SLUG, columns: { name } }]))
    expect(named('א'.repeat(255))).not.toThrow()
    expect(named('𝒜'.repeat(255))).not.toThrow()
    expect(named('א'.repeat(256))).toThrow(/invalid value for name/)
    expect(named(' \t\n\r\0\v')).toThrow(/invalid value for name/)
    // PHP's trim() leaves a no-break space, so the command writes it.
    expect(named('\u00A0')).not.toThrow()
  })

  it.each([
    ['text that is not JSON', '{"templates": [', /the rows file: /],
    ['no templates list', JSON.stringify({ templates: {} }), /expected an object with a "templates" list/],
    ['a list at the top', JSON.stringify([]), /expected an object with a "templates" list/],
    ['an entry with no slug', refreshFile([{ columns: { name: 'שם' } }]), /entry 0 needs a slug and a columns object/],
    ['an empty slug', refreshFile([{ slug: '', columns: { name: 'שם' } }]), /entry 0 needs a slug/],
    ['columns as a list', refreshFile([{ slug: ROW_SLUG, columns: [] }]), /entry 0 needs a slug and a columns object/],
    ['a slug twice', refreshFile([{ slug: ROW_SLUG, columns: { name: 'שם' } }, { slug: ROW_SLUG, columns: { name: 'שם' } }]), /appears more than once/],
    ['no columns', refreshFile([{ slug: ROW_SLUG, columns: {} }]), /non-empty subset/],
    ['a column the command does not write', refreshFile([{ slug: ROW_SLUG, columns: { name: 'שם', image_url: 'x' } }]), /non-empty subset/],
    ['a short description that is a number', refreshFile([{ slug: ROW_SLUG, columns: { short_description: 3 } }]), /invalid value for short_description/],
    ['no description', refreshFile([{ slug: ROW_SLUG, columns: { description: null } }]), /invalid value for description/],
    ['questions as an object', refreshFile([{ slug: ROW_SLUG, columns: { questions: {} } }]), /invalid value for questions/],
    ['a structure with no properties list', refreshFile([{ slug: ROW_SLUG, columns: { structure: { properties: {} } } }]), /invalid value for structure/],
    ['a structure that is a list', refreshFile([{ slug: ROW_SLUG, columns: { structure: [] } }]), /invalid value for structure/],
    // What PHP's json_decode refuses in the whole file, as PHP 8.3 does.
    ['more than 511 levels of objects and lists', `{"templates":[],"x":${'['.repeat(511)}${']'.repeat(511)}}`, /json_decode refuses more than 511 levels/],
    ['an unpaired surrogate in a text', refreshFile([{ slug: ROW_SLUG, columns: { name: '\uD800שם' } }]), /json_decode refuses an unpaired UTF-16 surrogate/],
    ['an unpaired surrogate in a key', refreshFile([{ slug: ROW_SLUG, columns: { structure: { properties: [], ['\uDC00']: 1 } } }]), /json_decode refuses an unpaired UTF-16 surrogate/],
    ['a key that begins with U+0000', refreshFile([{ slug: ROW_SLUG, columns: { structure: { properties: [], ['\u0000k']: 1 } } }]), /json_decode refuses a key that begins with U\+0000/],
    // What the migration cannot write: Postgres keeps no U+0000, and a JSON
    // column is encoded again, which refuses INF.
    ['U+0000 inside a name', refreshFile([{ slug: ROW_SLUG, columns: { name: 'שם\u0000אחר' } }]), /cannot write name: it holds U\+0000/],
    ['U+0000 in a description', refreshFile([{ slug: ROW_SLUG, columns: { description: '<p>\u0000</p>' } }]), /cannot write description: it holds U\+0000/],
    ['U+0000 inside a key of the structure', refreshFile([{ slug: ROW_SLUG, columns: { structure: { properties: [{ ['k\u0000']: 1 }] } } }]), /cannot write structure: it holds U\+0000/],
    ['a number too large for a double', refreshFile([{ slug: ROW_SLUG, columns: { structure: { properties: [], width: 7 } } }]).replace('"width":7', '"width":1e999'), /cannot write structure: it holds a number too large/],
  ])('is refused, as the command refuses it, with %s', (_, text, message) => {
    expect(() => parseRows(text)).toThrow(message)
  })

  it('is read where PHP reads it, and holds what the migration never writes', () => {
    expect(parseRows(`{"templates":[],"x":${'['.repeat(510)}${']'.repeat(510)}}`).size).toBe(0)
    expect(parseRows(refreshFile([{ slug: ROW_SLUG, columns: { name: 'טופס 😀' } }])).get(ROW_SLUG)).toStrictEqual({ name: 'טופס 😀' })
    expect(parseRows('{"description":"a\\u0000b","big":1e999,"templates":[]}').size).toBe(0)
  })

  it('is refused when its bytes are not UTF-8, or begin with a byte order mark, as PHP refuses them', () => {
    const dir = mkdtempSync(join(tmpdir(), 'page-image-rows-'))
    try {
      const file = join(dir, 'content-refresh.json')
      const [before, after] = refreshFile([{ slug: ROW_SLUG, columns: { name: 'NAME' } }]).split('NAME')
      writeFileSync(file, Buffer.concat([Buffer.from(before), Buffer.from([0xC3, 0x28]), Buffer.from(after)]))
      expect(() => readRows(file)).toThrow(`${file}: not UTF-8`)
      writeFileSync(file, Buffer.concat([Buffer.from([0xEF, 0xBB, 0xBF]), Buffer.from(refreshFile([{ slug: ROW_SLUG, columns: { name: 'שם' } }]))]))
      expect(() => readRows(file)).toThrow(`${file}: Unexpected token '\uFEFF'`)
      writeFileSync(file, refreshFile([{ slug: ROW_SLUG, columns: { name: 'שם' } }]))
      expect(readRows(file).rows.get(ROW_SLUG)).toStrictEqual({ name: 'שם' })
    }
    finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('is read with the SHA-256 of its bytes', () => {
    const dir = mkdtempSync(join(tmpdir(), 'page-image-rows-'))
    try {
      const file = join(dir, 'content-refresh.json')
      writeFileSync(file, refreshFile([{ slug: ROW_SLUG, columns: { name: 'שם' } }]))
      const { rows, sha256 } = readRows(file)
      expect(rows.get(ROW_SLUG)).toStrictEqual({ name: 'שם' })
      expect(sha256).toBe(createHash('sha256').update(readFileSync(file)).digest('hex'))
      writeFileSync(file, refreshFile([{ slug: ROW_SLUG, columns: { name: 'שם אחר' } }]))
      expect(readRows(file).sha256).not.toBe(sha256)
    }
    finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('a written column, as the API serves it', () => {
  it('serves an empty object as an empty list, at any depth', () => {
    expect(servedJson({})).toStrictEqual([])
    expect(servedJson({ settings: {}, properties: [{ logic: {} }, {}] })).toStrictEqual({ settings: [], properties: [{ logic: [] }, []] })
  })

  it('serves an object keyed "0" to "n-1" as a list, and any other object as an object', () => {
    expect(servedJson({ 1: 'b', 0: 'a' })).toStrictEqual(['a', 'b'])
    expect(servedJson({ 0: 'a', 2: 'c' })).toStrictEqual({ 0: 'a', 2: 'c' })
    expect(servedJson({ '00': 'a' })).toStrictEqual({ '00': 'a' })
    expect(servedJson({ 0: 'a', x: 'b' })).toStrictEqual({ 0: 'a', x: 'b' })
  })

  it('keeps jsonb\'s order of keys: shorter first, then by bytes', () => {
    expect(Object.keys(servedJson({ name: 1, id: 2, type: 3, ab: 4, b: 5, a: 6 }))).toStrictEqual(['a', 'b', 'ab', 'id', 'name', 'type'])
  })

  it('passes text, numbers, booleans and null through', () => {
    for (const value of ['<p>טקסט</p>', 0, 2.5, true, false, null]) expect(servedJson(value)).toBe(value)
    expect(servedJson([1, 'a', null])).toStrictEqual([1, 'a', null])
  })

  it('writes the text columns raw: the command bypasses Purify', () => {
    const { description, questions } = columns()
    expect(servedColumn('description', description)).toBe(description)
    expect(servedColumn('name', 'בקשה <b>לדוגמה</b>')).toBe('בקשה <b>לדוגמה</b>')
    expect(servedColumn('short_description', null)).toBeNull()
    expect(servedColumn('questions', questions)).toStrictEqual(questions)
  })
})

describe('an answer once the row is written', () => {
  it('carries the file\'s columns as served, and every other field as the API answered', () => {
    const before = detail()
    const after = withRowColumns(before, columns())
    expect(after.description).toBe(columns().description)
    expect(after.questions).toStrictEqual(columns().questions)
    expect(after.name).toBe('בקשה לדוגמה')
    expect(after.short_description).toBeNull()
    expect(after.structure).toStrictEqual({
      title: 'טופס לדוגמה',
      settings: [],
      properties: [
        { id: 'a', type: 'text', name: 'שם לדוגמה', help: '<b>עזרה</b>', logic: [] },
        { id: 'b', type: 'select', name: 'בחירה לדוגמה', select: { options: [{ id: 'אחת', name: 'אחת' }, { id: 'שתיים', name: 'שתיים' }] } },
      ],
    })
    const untouched = (answer: Record<string, unknown>) => Object.fromEntries(Object.entries(answer).filter(([key]) => !ROW_COLUMNS.includes(key)))
    expect(untouched(after)).toStrictEqual(untouched(before))
    expect(before).toStrictEqual(detail())
  })

  it('adds no column the answer does not carry: a summary gets its name and short description only', () => {
    const after = withRowColumns(summary(), columns())
    expect(after).toStrictEqual({ ...summary(), name: 'בקשה לדוגמה', short_description: null })
    expect(withRowColumns(null, columns())).toBeNull()
  })
})

describe('what the migration does to the template served for a slug', () => {
  it.each([
    ['row', detail(), {}],
    ['owned', detail(), { owned: true }],
    ['missing', null, {}],
    ['missing', detail('another-template'), {}],
    ['upstream', (({ share_url: _, ...rest }) => rest)(detail()), {}],
    ['user', detail(ROW_SLUG, { creator_id: 7 }), {}],
    ['edited', detail(ROW_SLUG, { updated_at: '2026-11-02T10:00:00.000000Z' }), {}],
  ])('is %s', (kind, answer, options) => {
    expect(rowClass(ROW_SLUG, answer, options)).toBe(kind)
    expect(ROW_CLASSES).toHaveProperty(kind)
  })

  it('reads the API once per slug, a 404 as no template, and fails on any other error', async () => {
    const get = vi.fn(async (url: string) => {
      if (url.endsWith('/templates/gone')) return new Response('{}', { status: 404 })
      if (url.endsWith('/templates/broken')) return new Response('{}', { status: 500 })
      return Response.json(detail(decodeURIComponent(url.split('/').pop() as string)))
    })
    const answer = templateAnswers(API, { fetch: get })
    expect(await answer(ROW_SLUG)).toStrictEqual(detail())
    expect(await answer(ROW_SLUG)).toStrictEqual(detail())
    expect(await answer('gone')).toBeNull()
    await expect(answer('broken')).rejects.toThrow(/HTTP 500/)
    expect(get).toHaveBeenCalledTimes(3)
    expect(get.mock.calls[0][0]).toBe(`${API}/templates/${ROW_SLUG}`)
    expect(get.mock.calls[0][1]).toMatchObject({ headers: { accept: 'application/json' } })
    expect(PRODUCTION_API).toBe('https://formy.co.il/api')
  })
})

type UpstreamAnswer = { status?: number, body?: string, headers?: Record<string, string> }

const upstreamResponse = ({ status = 200, body = '', headers = {} }: UpstreamAnswer) => ({
  status,
  ok: status >= 200 && status < 300,
  headers: new Headers(headers),
  arrayBuffer: async () => new TextEncoder().encode(body).buffer,
})

const json = (value: unknown, headers: Record<string, string> = {}): UpstreamAnswer => ({
  body: JSON.stringify(value),
  headers: { 'content-type': 'application/json', 'etag': 'W/"api"', 'set-cookie': 'session=api', 'access-control-allow-origin': 'https://formy.co.il', 'vary': 'Accept-Encoding', 'cache-control': 'no-cache, private', ...headers },
})

// One request's answer as the bytes on the socket, which fetch never shows
// for HEAD: the status line, the headers by lower-case name, and every byte
// after them, which a HEAD, 204 or 304 answer must not have.
const onTheWire = (base: string, method: string, path: string, headers: Record<string, string> = {}) => new Promise<{ status: string, headers: Record<string, string>, rest: string }>((done, fail) => {
  const { hostname, port } = new URL(base)
  const socket = connect(Number(port), hostname)
  const chunks: Buffer[] = []
  socket.on('data', chunk => chunks.push(chunk))
  socket.on('error', fail)
  socket.on('end', () => {
    const text = Buffer.concat(chunks).toString('latin1')
    const split = text.indexOf('\r\n\r\n')
    const [status, ...lines] = text.slice(0, split).split('\r\n')
    done({
      status,
      headers: Object.fromEntries(lines.map(line => [line.slice(0, line.indexOf(':')).toLowerCase(), line.slice(line.indexOf(':') + 1).trim()])),
      rest: text.slice(split + 4),
    })
  })
  const request = [`${method} ${path} HTTP/1.1`, `Host: ${hostname}:${port}`, 'Connection: close', ...Object.entries(headers).map(([name, value]) => `${name}: ${value}`)]
  // Not end(): a half-closed socket aborts the request it carries.
  socket.write(`${request.join('\r\n')}\r\n\r\n`)
})

describe('the rows stand-in', () => {
  const servers: Server[] = []
  let calls: { url: string, init: RequestInit }[] = []
  let routes: Record<string, () => UpstreamAnswer | Promise<UpstreamAnswer>> = {}
  const log = vi.fn()

  const get = vi.fn(async (url: string, init: RequestInit) => {
    calls.push({ url, init })
    const { pathname, search } = new URL(url)
    const route = routes[`${pathname}${search}`] ?? routes[pathname]
    return upstreamResponse(route ? await route() : { status: 404, body: '{"message":"Not found"}', headers: { 'content-type': 'application/json' } })
  })

  const standIn = async () => {
    const rows = new Map([[ROW_SLUG, columns()], [USER_SLUG, columns()], [UPSTREAM_SLUG, columns()]])
    const classes = new Map([[ROW_SLUG, 'row'], [USER_SLUG, 'user'], [UPSTREAM_SLUG, 'upstream']])
    const server = createServer(rowsApiHandler({ rows, classes, api: API, fetch: get, file: '/fixtures/content-refresh.json', sha256: 'f'.repeat(64), log }))
    await new Promise<void>(done => server.listen(0, '127.0.0.1', done))
    servers.push(server)
    return `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  }

  beforeEach(() => {
    calls = []
    get.mockClear()
    log.mockClear()
    routes = {
      [`/api/templates/${ROW_SLUG}`]: () => json(detail()),
      [`/api/templates/${USER_SLUG}`]: () => json(detail(USER_SLUG, { creator_id: 7 })),
      [`/api/templates/${UPSTREAM_SLUG}`]: () => json((({ share_url: _, ...rest }) => rest)(detail(UPSTREAM_SLUG))),
      '/api/templates': () => json([detail(), detail(USER_SLUG, { creator_id: 7 })]),
      '/api/templates?summary=1': () => json([summary(), summary(USER_SLUG)]),
      '/api/templates?page=2': () => json({ data: [detail()], meta: { current_page: 2 } }),
      '/api/forms/public-form': () => ({ body: '<p>not JSON</p>', headers: { 'content-type': 'text/html; charset=utf-8', 'etag': '"page"' } }),
      '/api/moved': () => ({ status: 302, headers: { location: 'https://formy.co.il/api/elsewhere' } }),
      '/api/moved-within': () => ({ status: 301, headers: { location: `${API}/templates/${ROW_SLUG}?from=moved#top` } }),
      '/api/moved-relative': () => ({ status: 307, headers: { location: '/api/templates' } }),
      '/api/moved-out': () => ({ status: 302, headers: { location: '/login' } }),
    }
  })

  afterEach(async () => {
    await Promise.all(servers.splice(0).map(server => new Promise((done) => {
      server.closeAllConnections()
      server.close(done)
    })))
  })

  it('serves a written row\'s detail with the file\'s columns, raw and as jsonb gives them back', async () => {
    const base = await standIn()
    const response = await fetch(`${base}/api/templates/${ROW_SLUG}`, { headers: { origin: SITE } })
    const body = await response.text()
    expect(response.status).toBe(200)
    expect(JSON.parse(body)).toStrictEqual(withRowColumns(detail(), columns()))
    expect(JSON.parse(body).description).toBe(columns().description)
    expect(JSON.parse(body).structure.settings).toStrictEqual([])
    expect(response.headers.get('content-length')).toBe(String(Buffer.byteLength(body)))
    expect(response.headers.get('etag')).toBeNull()
    expect(response.headers.get('set-cookie')).toBeNull()
    expect(response.headers.get('cache-control')).toBe('no-cache, private')
    expect(response.headers.get('access-control-allow-origin')).toBe(SITE)
    expect(response.headers.get('access-control-allow-credentials')).toBe('true')
  })

  it('serves a list whose row agrees with its detail, whether the list is full, a summary or a page', async () => {
    const base = await standIn()
    const one = await (await fetch(`${base}/api/templates/${ROW_SLUG}`)).json()
    const [full, user] = await (await fetch(`${base}/api/templates`)).json()
    expect(full).toStrictEqual(one)
    expect(user).toStrictEqual(detail(USER_SLUG, { creator_id: 7 }))
    const [brief] = await (await fetch(`${base}/api/templates?summary=1`)).json()
    expect(brief).toStrictEqual({ ...summary(), name: one.name, short_description: one.short_description })
    expect(brief).not.toHaveProperty('structure')
    const page = await (await fetch(`${base}/api/templates?page=2`)).json()
    expect(page).toStrictEqual({ data: [one], meta: { current_page: 2 } })
    const status = await (await fetch(`${base}/__rows`)).json()
    expect(status).toStrictEqual({
      file: '/fixtures/content-refresh.json',
      sha256: 'f'.repeat(64),
      api: API,
      classes: { [ROW_SLUG]: 'row', [USER_SLUG]: 'user', [UPSTREAM_SLUG]: 'upstream' },
      served: { detail: { [ROW_SLUG]: 1 }, list: 3, refused: 0 },
    })
  })

  it('passes every other template, path and answer through unchanged', async () => {
    const base = await standIn()
    for (const slug of [USER_SLUG, UPSTREAM_SLUG]) {
      const response = await fetch(`${base}/api/templates/${slug}`)
      expect(await response.text()).toBe((await routes[`/api/templates/${slug}`]()).body)
      expect(response.headers.get('etag')).toBe('W/"api"')
    }
    const page = await fetch(`${base}/api/forms/public-form`)
    expect(await page.text()).toBe('<p>not JSON</p>')
    expect(page.headers.get('content-type')).toBe('text/html; charset=utf-8')
    expect(page.headers.get('etag')).toBe('"page"')
    const gone = await fetch(`${base}/api/templates/no-such-template`)
    expect(gone.status).toBe(404)
    expect(await gone.json()).toStrictEqual({ message: 'Not found' })
    const moved = await fetch(`${base}/api/moved`, { redirect: 'manual' })
    expect(moved.status).toBe(302)
    expect(moved.headers.get('location')).toBe('https://formy.co.il/api/elsewhere')
    expect(calls.every(({ init }) => init.redirect === 'manual')).toBe(true)
  })

  it('asks the API as an anonymous visitor, with the query string', async () => {
    const base = await standIn()
    await fetch(`${base}/api/templates?summary=1`, { headers: { 'origin': SITE, 'referer': `${SITE}/templates`, 'cookie': 'token=secret', 'authorization': 'Bearer secret', 'accept': 'application/json', 'x-app-version': 'abc1234' } })
    expect(calls).toHaveLength(1)
    expect(calls[0].url).toBe('https://api.example.test/api/templates?summary=1')
    const sent = calls[0].init.headers as Headers
    for (const name of ['origin', 'referer', 'cookie', 'authorization', 'host']) expect(sent.has(name), name).toBe(false)
    expect(sent.get('accept')).toBe('application/json')
    expect(sent.get('x-app-version')).toBe('abc1234')
  })

  it('only reads: a write never reaches the API', async () => {
    const base = await standIn()
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
      const response = await fetch(`${base}/api/templates/${ROW_SLUG}`, { method, body: method === 'DELETE' ? undefined : '{}', headers: { origin: SITE } })
      expect(response.status, method).toBe(405)
      expect(response.headers.get('access-control-allow-origin')).toBe(SITE)
    }
    expect(get).not.toHaveBeenCalled()
    expect((await (await fetch(`${base}/__rows`)).json()).served.refused).toBe(4)
  })

  it('answers a preflight itself, for the site\'s origin', async () => {
    const base = await standIn()
    const response = await fetch(`${base}/api/templates/${ROW_SLUG}`, { method: 'OPTIONS', headers: { 'origin': SITE, 'access-control-request-method': 'GET', 'access-control-request-headers': 'x-app-version' } })
    expect(response.status).toBe(204)
    expect(response.headers.get('access-control-allow-origin')).toBe(SITE)
    expect(response.headers.get('access-control-allow-credentials')).toBe('true')
    expect(response.headers.get('access-control-allow-methods')).toBe('GET, HEAD, OPTIONS')
    expect(response.headers.get('access-control-allow-headers')).toBe('x-app-version')
    expect(get).not.toHaveBeenCalled()
  })

  it('answers HEAD of a template with the headers of its rewritten GET, and sends no body', async () => {
    const base = await standIn()
    const body = await (await fetch(`${base}/api/templates/${ROW_SLUG}`)).text()
    const head = await onTheWire(base, 'HEAD', `/api/templates/${ROW_SLUG}`, { origin: SITE })
    expect(head.status).toBe('HTTP/1.1 200 OK')
    expect(head.headers['content-length']).toBe(String(Buffer.byteLength(body)))
    expect(head.headers).not.toHaveProperty('etag')
    expect(head.headers['access-control-allow-origin']).toBe(SITE)
    expect(head.rest).toBe('')
    expect(calls.map(({ init }) => init.method)).toStrictEqual(['GET', 'GET'])
    expect((await (await fetch(`${base}/__rows`)).json()).served.detail).toStrictEqual({ [ROW_SLUG]: 2 })
  })

  it('passes HEAD of any other path on as HEAD, with no length and no body; a preflight has neither', async () => {
    const base = await standIn()
    const head = await onTheWire(base, 'HEAD', '/api/forms/public-form')
    expect(head.status).toBe('HTTP/1.1 200 OK')
    expect(head.headers).not.toHaveProperty('content-length')
    expect(head.headers).not.toHaveProperty('transfer-encoding')
    expect(head.headers.etag).toBe('"page"')
    expect(head.rest).toBe('')
    expect(calls.map(({ init }) => init.method)).toStrictEqual(['HEAD'])
    const preflight = await onTheWire(base, 'OPTIONS', `/api/templates/${ROW_SLUG}`, { 'origin': SITE, 'access-control-request-method': 'GET' })
    expect(preflight.status).toBe('HTTP/1.1 204 No Content')
    expect(preflight.headers).not.toHaveProperty('content-length')
    expect(preflight.rest).toBe('')
  })

  it('keeps a redirect to another address of the API on the stand-in, and leaves any other as it is', async () => {
    const base = await standIn()
    const location = async (path: string) => (await fetch(`${base}${path}`, { redirect: 'manual' })).headers.get('location')
    expect(await location('/api/moved-within')).toBe(`${base}/api/templates/${ROW_SLUG}?from=moved#top`)
    expect(await location('/api/moved-relative')).toBe(`${base}/api/templates`)
    expect(await location('/api/moved-out')).toBe('/login')
    expect(await location('/api/moved')).toBe('https://formy.co.il/api/elsewhere')
  })

  it('answers outside the API with 404, an unreachable API with 502, and an answer it cannot read with 502', async () => {
    const base = await standIn()
    const outside = await fetch(`${base}/elsewhere`)
    expect(outside.status).toBe(404)
    expect(get).not.toHaveBeenCalled()
    routes[`/api/templates/${ROW_SLUG}`] = () => {
      throw new Error('connect ECONNREFUSED')
    }
    const down = await fetch(`${base}/api/templates/${ROW_SLUG}`)
    expect(down.status).toBe(502)
    expect((await down.json()).message).toMatch(/could not reach the API: connect ECONNREFUSED/)
    routes[`/api/templates/${ROW_SLUG}`] = () => ({ body: '{"slug": ', headers: { 'content-type': 'application/json' } })
    const unread = await fetch(`${base}/api/templates/${ROW_SLUG}`)
    expect(unread.status).toBe(502)
    expect((await unread.json()).message).toMatch(/could not read the API's answer as JSON/)
  })
})

describe('the forecast of each template\'s form', () => {
  const files = readTemplateContentFiles()
  const slugs = [...files.keys()]
  const owned = new Set(slugs.filter(slug => isFormyOwned(templateContentEntry(files, slug)?.fallback)))

  // A row as a refresh might write it: Hebrew fields under the ids its
  // content names, and an empty settings object, which jsonb serves as [].
  const rowFor = (slug: string) => {
    const entry: any = templateContentEntry(files, slug)
    const named = entry?.he?.structure?.properties || entry?.fallback?.structure?.properties || []
    return {
      name: 'תבנית לדוגמה',
      structure: {
        title: 'טופס לדוגמה',
        settings: {},
        properties: named.slice(0, 9).map((field: any, index: number) => ({
          id: field?.id ?? `field_${index}`,
          type: index % 2 ? 'email' : 'text',
          name: `שדה לדוגמה ${index + 1}`,
          required: index === 0,
        })),
      },
    }
  }
  // The API's answers today, of each kind the migration meets.
  const KINDS = ['row', 'user', 'edited', 'upstream', 'row'] as const
  const kindOf = (slug: string) => KINDS[slugs.indexOf(slug) % KINDS.length]
  const answerFor = (slug: string) => {
    const kind = kindOf(slug)
    const answer: Record<string, unknown> = detail(slug, {
      structure: { title: 'טופס היום', properties: [{ id: 'today', type: 'text', name: 'שדה של היום' }] },
      creator_id: kind === 'user' ? 7 : null,
      updated_at: kind === 'edited' ? '2026-11-02T10:00:00.000000Z' : STAMP,
    })
    if (kind === 'upstream') delete answer.share_url
    return answer
  }
  const rows = new Map(slugs.map(slug => [slug, rowFor(slug)]))

  const pageTemplate = async (slug: string, answer: unknown): Promise<any> => {
    vi.mocked(templatesApi.get).mockImplementation(() => Promise.resolve(JSON.parse(JSON.stringify(answer))))
    return await fetchTemplateDetail(slug, { transform: templatePageTransform }).catch(() => null)
  }
  const pageHash = async (slug: string, answer: unknown) => templateRenderHash((await pageTemplate(slug, answer))?.structure) ?? null

  beforeEach(() => {
    vi.mocked(templatesApi.get).mockReset()
  })

  it('is the form each page renders once the rows are written, and leaves alone what the migration leaves alone', async () => {
    const answer = vi.fn(async (slug: string) => answerFor(slug))
    const classes = await classifyRows(rows, { files, answer })
    for (const slug of slugs) expect(classes.get(slug), slug).toBe(owned.has(slug) ? 'owned' : kindOf(slug))
    const forecast = await forecastTemplateForms(slugs, { rows, classes, files, answer })
    expect(answer.mock.calls.map(([slug]) => slug).filter(slug => owned.has(slug))).toStrictEqual([])

    let changed = 0
    for (const slug of slugs) {
      const row = classes.get(slug) === 'row'
      const served = row ? withRowColumns(answerFor(slug), rows.get(slug)) : answerFor(slug)
      expect(forecast.get(slug), slug).toStrictEqual({ hash: await pageHash(slug, served), row })
      if (forecast.get(slug).hash !== await pageHash(slug, answerFor(slug))) {
        expect(row, slug).toBe(true)
        changed++
      }
    }
    expect(slugs.length).toBeGreaterThan(100)
    expect(owned.size).toBeGreaterThan(0)
    expect(changed).toBeGreaterThan(30)
  })

  it('counts on jsonb serving the empty settings object as []: the raw row would give another form', async () => {
    const answer = async (slug: string) => answerFor(slug)
    const rowSlugs = slugs.filter(slug => !owned.has(slug) && kindOf(slug) === 'row')
    const classes = new Map(rowSlugs.map(slug => [slug, 'row']))
    const forecast = await forecastTemplateForms(rowSlugs, { rows, classes, files, answer })
    let differs = 0
    for (const slug of rowSlugs) {
      const raw = resolveTemplateDetail(slug, { ...answerFor(slug), ...rows.get(slug) }, templateContentEntry(files, slug), { transform: templatePageTransform })
      const hash = templateRenderHash(raw?.structure) ?? null
      if (hash !== null && hash !== forecast.get(slug).hash) differs++
    }
    expect(differs).toBeGreaterThan(10)
  })

  it('counts an answer for another template as none, as the page does', async () => {
    const slug = slugs.find(each => !owned.has(each) && kindOf(each) === 'row') as string
    const answer = async () => ({ ...detail('another-template') })
    const forecast = await forecastTemplateForms([slug], { rows, classes: new Map([[slug, 'row']]), files, answer })
    expect(forecast.get(slug)).toStrictEqual({ hash: await pageHash(slug, detail('another-template')), row: true })
  })

  it('names no page from its row: the name comes from the content file, which inputs.content hashes', async () => {
    const written = 'שם שהשורה כותבת'
    let named = 0
    for (const slug of slugs) {
      const template = await pageTemplate(slug, withRowColumns(detail(slug), { name: written }))
      if (!template?.name) continue
      const file: any = files.get(slug)
      expect(template.name, slug).not.toBe(written)
      expect(template.name, slug).toBe(file.he?.name ?? file.template?.name ?? file.fallback?.name)
      named++
    }
    expect(named).toBeGreaterThan(100)
    const official = slugs.find(slug => !owned.has(slug) && (files.get(slug) as any)?.he?.name) as string
    const file: any = files.get(official)
    expect(templateContentInputs({ ...file, he: { ...file.he, name: `${file.he.name} אחר` } })).not.toBe(templateContentInputs(file))
  })

  it('forecasts every template page the run may draw, with images or none yet, and lists those that would hide them', async () => {
    const candidates = slugs.filter(slug => !owned.has(slug) && kindOf(slug) === 'row')
    const changing: string[] = []
    for (const slug of candidates) {
      if (changing.length === 4) break
      if (await pageHash(slug, withRowColumns(answerFor(slug), rows.get(slug))) !== await pageHash(slug, answerFor(slug))) changing.push(slug)
    }
    const [changes, keeps, waiting, fresh] = changing
    const [excluded, missing, outside] = candidates.filter(slug => !changing.includes(slug))
    const dir = mkdtempSync(join(tmpdir(), 'page-image-rows-'))
    try {
      const file = join(dir, 'content-refresh.json')
      writeFileSync(file, refreshFile([
        { slug: changes, columns: rows.get(changes) },
        { slug: keeps, columns: { name: 'שם חדש לדוגמה' } },
        { slug: fresh, columns: rows.get(fresh) },
        { slug: excluded, columns: rows.get(excluded) },
      ]))
      const page = (slug: string, extra = {}) => ({ path: `/templates/${slug}`, kind: 'template', slug, family: 'templates', ...extra })
      const pages = [page(changes), page(keeps), page(waiting), page(fresh), page(excluded, { excluded: 'not drawn' }), page(missing, { missing: true }), page(outside), { path: '/features/custom-domain', kind: 'card', family: 'features' }]
      const today = { [changes]: await pageHash(changes, answerFor(changes)), [keeps]: await pageHash(keeps, answerFor(keeps)) }
      const records = new Map<string, unknown>([
        [`/templates/${changes}`, { inputs: { page: today[changes] } }],
        [`/templates/${keeps}`, { inputs: { page: today[keeps] } }],
        [`/templates/${waiting}`, { pending: { reason: 'a fixture' }, inputs: { page: 'drawn-before' } }],
        [`/templates/${excluded}`, { inputs: { page: 'drawn-before' } }],
      ])
      const only = new Set([changes, keeps, waiting, fresh, excluded, missing].map(slug => `/templates/${slug}`).concat('/features/custom-domain'))
      const answer = vi.fn(async (slug: string) => answerFor(slug))
      const lines: string[] = []
      const forecast = await rowsForecast(pages, records, { rows: file, api: API, family: null, only }, (line: string) => lines.push(line), { files, answer })

      expect([...forecast.keys()].sort()).toStrictEqual([changes, keeps, waiting, fresh].sort())
      expect(forecast.get(changes)).toStrictEqual({ hash: await pageHash(changes, withRowColumns(answerFor(changes), rows.get(changes))), row: true })
      expect(forecast.get(keeps)).toStrictEqual({ hash: today[keeps], row: true })
      expect(forecast.get(waiting)).toStrictEqual({ hash: await pageHash(waiting, answerFor(waiting)), row: false })
      expect(forecast.get(fresh)).toStrictEqual({ hash: await pageHash(fresh, withRowColumns(answerFor(fresh), rows.get(fresh))), row: true })
      expect(new Set(answer.mock.calls.map(([slug]) => slug))).toStrictEqual(new Set([changes, keeps, waiting, fresh, excluded]))

      const listed = lines.filter(line => /^ {2}(?:hides|waits|new) /.test(line))
      expect(lines).toContain('page images: once the rows are written, 1 of 3 template pages hides its images until they are drawn again; 1 waits for a render already, and 1 has no images yet')
      expect(listed).toStrictEqual([
        `  hides  /templates/${changes}: drawn from the form ${today[changes]}, will render ${forecast.get(changes).hash} (its row)`,
        `  waits  /templates/${waiting}: its images wait for a render already`,
        `  new    /templates/${fresh}: no images yet; they will show the form ${forecast.get(fresh).hash}`,
      ])
      expect(() => checkRowsCapture(page(fresh), forecast.get(fresh).hash, forecast)).not.toThrow()
    }
    finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('fails a capture that shows another form than its forecast, or whose page the forecast lacks', () => {
    const page = (slug: string) => ({ path: `/templates/${slug}`, slug })
    const forecast = new Map([['from-row', { hash: 'aaaaaaaaaaaa', row: true }], ['from-api', { hash: 'bbbbbbbbbbbb', row: false }]])
    expect(() => checkRowsCapture(page('from-row'), 'cccccccccccc', null)).not.toThrow()
    expect(() => checkRowsCapture(page('from-row'), 'aaaaaaaaaaaa', forecast)).not.toThrow()
    expect(() => checkRowsCapture(page('from-row'), 'cccccccccccc', forecast)).toThrow('the site shows the form cccccccccccc, and its row in --rows gives aaaaaaaaaaaa: start the site with its API bases on the rows stand-in')
    expect(() => checkRowsCapture(page('from-api'), 'cccccccccccc', forecast)).toThrow('the site shows the form cccccccccccc, and the API with this checkout\'s content file gives bbbbbbbbbbbb')
    expect(() => checkRowsCapture(page('unlisted'), 'aaaaaaaaaaaa', forecast)).toThrow('/templates/unlisted: the --rows forecast has no form for this page')
  })
})

describe('the commands', () => {
  it('starts the stand-in on a refresh file, on 127.0.0.1:3489 against production by default', () => {
    expect(parseRowsApiArgs(['--rows', 'rows.json'])).toStrictEqual({ rows: join(process.cwd(), 'rows.json'), api: PRODUCTION_API, port: ROWS_API_PORT })
    expect(ROWS_API_PORT).toBe(3489)
    expect(parseRowsApiArgs(['--rows', 'rows.json', '--api', 'http://localhost:8000/api/', '--port', '0'])).toMatchObject({ api: 'http://localhost:8000/api', port: 0 })
    expect(() => parseRowsApiArgs([])).toThrow(/--rows <file> is required/)
    expect(() => parseRowsApiArgs(['--rows', 'rows.json', '--port', 'x'])).toThrow(/port number/)
    expect(() => parseRowsApiArgs(['--rows'])).toThrow(/needs a value/)
  })

  it('renders with --rows only from a named build of this checkout, unless it only lists (--dry-run)', () => {
    expect(parseRenderArgs([])).toMatchObject({ rows: null, api: PRODUCTION_API })
    expect(parseRenderArgs(['--rows', 'rows.json', '--dry-run'])).toMatchObject({ rows: join(process.cwd(), 'rows.json'), dryRun: true })
    expect(() => parseRenderArgs(['--rows', 'rows.json'])).toThrow(/--site-version/)
    expect(parseRenderArgs(['--rows', 'rows.json', '--site-version', 'abc1234', '--api', 'http://localhost:8000/api/'])).toMatchObject({ siteVersion: 'abc1234', api: 'http://localhost:8000/api' })
  })
})
