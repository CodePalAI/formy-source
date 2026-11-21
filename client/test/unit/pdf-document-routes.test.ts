import { Buffer } from 'node:buffer'
import { createHmac } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { PassThrough } from 'node:stream'
import { createApp, defineEventHandler, toWebHandler } from 'h3'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { PDFDocument } from 'pdf-lib'
import inspect from '../../server/routes/__pdf/document/inspect.post.js'
import compose from '../../server/routes/__pdf/document/compose.post.js'
import render from '../../server/routes/__pdf/render.post'
import { readPdfDocumentBody } from '../../server/utils/pdfDocumentRequest.js'
import { DOCUMENT_PDF_STORED_MAX_BYTES } from '../../lib/forms/pdf/documentTemplate.js'
import { documentTemplate, documentZone, overlayPdf, sourcePdf } from '../utils/pdf-document-fixtures'

const SECRET = 'internal-pdf-tests-not-a-real-secret'
const app = createApp({ debug: false })
app.use('/__pdf/document/inspect', inspect)
app.use('/__pdf/document/compose', compose)
app.use('/__pdf/render', render)
app.use('/bounded-body', defineEventHandler(event => readPdfDocumentBody(event, 64)))
const request = toWebHandler(app)
let source: string
let overlay: string

function token(overrides = {}) {
  const iat = Math.floor(Date.now() / 1000)
  const payload = Buffer.from(JSON.stringify({
    form_id: 42, submission_id: null, kind: 'preview', iat, exp: iat + 300, ...overrides,
  }))
  return `${payload.toString('base64url')}.${createHmac('sha256', SECRET).update(payload).digest('base64url')}`
}

function post(path: string, body: unknown, headers = {}) {
  return request(new Request(`http://pdf.internal${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  }))
}

beforeAll(async () => {
  source = Buffer.from(await sourcePdf([90])).toString('base64')
  overlay = Buffer.from(await overlayPdf([{ width: 400, height: 300 }])).toString('base64')
})

// Nitro serves the bundled PDF fonts (public/fonts/pdf) as the
// `assets:pdf-fonts` server assets; read the same files from disk here.
const PDF_FONT_DIR = new URL('../../public/fonts/pdf/', import.meta.url)
function pdfFontAssets(base: string) {
  expect(base).toBe('assets:pdf-fonts')
  return { getItemRaw: (file: string) => readFile(new URL(file, PDF_FONT_DIR)).catch(() => null) }
}

beforeEach(() => {
  vi.stubGlobal('useRuntimeConfig', () => ({ formyPdfSigningSecret: SECRET, public: { appUrl: 'https://formy.test' } }))
  vi.stubGlobal('useStorage', pdfFontAssets)
})

afterEach(() => vi.unstubAllGlobals())

describe('internal document inspect route', () => {
  it('returns authoritative display pages, not PDF bytes or client-controlled dimensions', async () => {
    const response = await post('/__pdf/document/inspect', { token: token(), form_id: 42, source_pdf: source })
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(await response.json()).toEqual({ pages: [{ width: 400, height: 300 }] })
  })

  it.each([
    [{ form_id: 99 }, 403],
    [{ form_id: '42' }, 400],
    [{ form_id: null }, 400],
    [{ token: '' }, 401],
    [{ token: 'not.a.valid.token' }, 403],
  ])('rejects missing or mismatching identities before parsing source bytes (%j)', async (overrides, status) => {
    const response = await post('/__pdf/document/inspect', {
      token: token(), form_id: 42, source_pdf: 'not PDF base64', ...overrides,
    })
    expect(response.status).toBe(status)
  })

  it('rejects expired, wrong-purpose and ambiguous-preview tokens', async () => {
    for (const claims of [
      { exp: 1 },
      { kind: 'submission', submission_id: 9 },
      { kind: 'preview', submission_id: 9 },
    ]) {
      const response = await post('/__pdf/document/inspect', { token: token(claims), form_id: 42, source_pdf: source })
      expect(response.status).toBe(403)
    }
  })

  it('returns explicit, safe JSON errors for invalid encoding and invalid PDFs', async () => {
    const encoding = await post('/__pdf/document/inspect', { token: token(), form_id: 42, source_pdf: 'AB==' })
    expect(encoding.status).toBe(400)
    expect((await encoding.json()).data.code).toBe('PDF_DOCUMENT_BASE64_INVALID')
    const malformed = await post('/__pdf/document/inspect', {
      token: token(), form_id: 42, source_pdf: Buffer.from('private document fragment').toString('base64'),
    })
    expect(malformed.status).toBe(422)
    const body = await malformed.text()
    expect(body).toContain('PDF_DOCUMENT_INVALID')
    expect(body).not.toContain('private document fragment')
  })

  it('rejects oversized requests before reading their body', async () => {
    const response = await post('/__pdf/document/inspect', {}, {
      'content-length': String(Math.ceil(DOCUMENT_PDF_STORED_MAX_BYTES / 3) * 4 + 65537),
    })
    expect(response.status).toBe(413)
  })

  it('keeps ordinary inspect at thirty pages unless larger limits are requested', async () => {
    const thirtyOne = Buffer.from(await sourcePdf(Array(31).fill(0))).toString('base64')
    const ordinary = await post('/__pdf/document/inspect', { token: token(), form_id: 42, source_pdf: thirtyOne })
    expect(ordinary.status).toBe(422)
    expect((await ordinary.json()).data.code).toBe('PDF_DOCUMENT_PAGE_LIMIT')

    const annual = await post('/__pdf/document/inspect', {
      token: token(), form_id: 42, source_pdf: thirtyOne, max_pages: 100, max_bytes: DOCUMENT_PDF_STORED_MAX_BYTES,
    })
    expect(annual.status).toBe(200)
    expect((await annual.json()).pages).toHaveLength(31)
  })

  it('rejects a missing runtime secret', async () => {
    vi.stubGlobal('useRuntimeConfig', () => ({ public: {} }))
    const response = await post('/__pdf/document/inspect', { token: token(), form_id: 42, source_pdf: source })
    expect(response.status).toBe(500)
  })
})

describe('internal document compose route', () => {
  it.each([null, 9])('returns raw PDF bytes using the exact preview/submission purpose (%s)', async submissionId => {
    const response = await post('/__pdf/document/compose', {
      token: token({ kind: submissionId === null ? 'preview' : 'submission', submission_id: submissionId }),
      form_id: 42, submission_id: submissionId, source_pdf: source, overlay_pdf: overlay,
    })
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('application/pdf')
    expect(response.headers.get('cache-control')).toBe('no-store')
    const bytes = new Uint8Array(await response.arrayBuffer())
    expect(Buffer.from(bytes).subarray(0, 5).toString()).toBe('%PDF-')
    expect((await PDFDocument.load(bytes)).getPageCount()).toBe(1)
  })

  it.each([
    [{ form_id: 99 }, {}, 403],
    [{ submission_id: 9 }, {}, 403],
    [{ submission_id: 10 }, { kind: 'submission', submission_id: 9 }, 403],
    [{ submission_id: '9' }, { kind: 'submission', submission_id: 9 }, 400],
    [{ submission_id: null }, { kind: 'submission', submission_id: 9 }, 403],
  ])('rejects a mismatching compose identity (%j)', async (body, claims, status) => {
    const response = await post('/__pdf/document/compose', {
      token: token(claims), form_id: 42, submission_id: null, source_pdf: source, overlay_pdf: overlay, ...body,
    })
    expect(response.status).toBe(status)
  })

  it('requires explicit null for preview submission_id', async () => {
    const response = await post('/__pdf/document/compose', {
      token: token(), form_id: 42, source_pdf: source, overlay_pdf: overlay,
    })
    expect(response.status).toBe(400)
  })

  it('does not return a successful partial PDF for a wrong-size overlay', async () => {
    const mismatch = Buffer.from(await overlayPdf([{ width: 300, height: 400 }])).toString('base64')
    const response = await post('/__pdf/document/compose', {
      token: token(), form_id: 42, submission_id: null, source_pdf: source, overlay_pdf: mismatch,
    })
    expect(response.status).toBe(422)
    expect((await response.json()).data.code).toBe('PDF_DOCUMENT_PAGE_MISMATCH')
  })
})

describe('document overlay HTML route', () => {
  function form() {
    return {
      id: 42, title: 'מסמך לבדיקה', properties: [{ id: 'answer', type: 'text', name: 'שם' }],
      document_template: documentTemplate({ zones: [documentZone()] }),
    }
  }

  it('returns only the mapped page overlay for a preview', async () => {
    const response = await post('/__pdf/render', { token: token(), form: form(), submission: null, is_rtl: true })
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8')
    const html = await response.text()
    expect(html).toContain('data-pdf-document-overlay')
    expect(html).toContain('size:300pt 400pt;margin:0;')
    expect(html).not.toContain('<section class="pdf-page"')
  })

  it('uses the submission data and the exact submission identity', async () => {
    const response = await post('/__pdf/render', {
      token: token({ kind: 'submission', submission_id: 9 }), form: form(),
      submission: { id: 9, data: { answer: 'שלום עולם' } }, is_rtl: true,
    })
    expect(response.status).toBe(200)
    const html = await response.text()
    expect(html).toContain('שלום עולם')
    expect(html).toContain("src:url(data:font/woff2;base64,")
    expect(html).not.toMatch(/fonts\.(googleapis|gstatic)\.com/)
  })

  it.each([{}, { id: '42' }, { id: 99 }])('does not accept an absent/coerced/mismatching form identity (%j)', async identity => {
    const response = await post('/__pdf/render', { token: token(), form: { ...form(), id: undefined, ...identity }, submission: null })
    expect([400, 403]).toContain(response.status)
  })

  it('rejects preview-token submission rendering and missing submission IDs', async () => {
    const preview = await post('/__pdf/render', { token: token(), form: form(), submission: { id: 9, data: { answer: 'private' } } })
    expect(preview.status).toBe(403)
    const missingId = await post('/__pdf/render', {
      token: token({ kind: 'submission', submission_id: 9 }), form: form(), submission: { data: { answer: 'private' } },
    })
    expect(missingId.status).toBe(400)
  })

  it('returns 422 for stale or incompatible document mappings', async () => {
    const response = await post('/__pdf/render', {
      token: token(), form: { ...form(), properties: [{ id: 'answer', type: 'files' }] }, submission: null,
    })
    expect(response.status).toBe(422)
    expect((await response.json()).data.code).toBe('PDF_DOCUMENT_MAPPING_INVALID')
  })
})

describe('bounded JSON request reader', () => {
  it.each(['[]', 'null', '{not json'])('rejects malformed or non-object JSON (%s)', async body => {
    const response = await request(new Request('http://pdf.internal/bounded-body', { method: 'POST', body }))
    expect(response.status).toBe(400)
  })

  it('stops a streamed body even without Content-Length', async () => {
    const cancel = vi.fn()
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('x'.repeat(65)))
      },
      cancel,
    })
    const response = await request(new Request('http://pdf.internal/bounded-body', {
      method: 'POST', body: stream, duplex: 'half',
    } as RequestInit))
    expect(response.status).toBe(413)
    expect(cancel).toHaveBeenCalled()
  })

  it('also bounds native Node chunked streams before retaining excessive bytes', async () => {
    const req = Object.assign(new PassThrough(), { headers: {}, method: 'POST' })
    const pending = readPdfDocumentBody({ node: { req } }, 64)
    req.write(Buffer.alloc(40))
    req.write(Buffer.alloc(40))
    req.end()
    await expect(pending).rejects.toMatchObject({ statusCode: 413 })
  })

  it('does not accept compressed requests', async () => {
    const response = await post('/bounded-body', {}, { 'content-encoding': 'gzip' })
    expect(response.status).toBe(415)
  })

  it('does not expose stream failure messages', async () => {
    const stream = new ReadableStream({
      start(controller) { controller.error(new Error('private body fragment')) },
    })
    const response = await request(new Request('http://pdf.internal/bounded-body', {
      method: 'POST', body: stream, duplex: 'half',
    } as RequestInit))
    expect(response.status).toBe(400)
    expect(await response.text()).not.toContain('private body fragment')
  })
})
