import { describe, expect, it, vi } from 'vitest'
import {
  DOCUMENT_STORED_MAX_BYTES, DOCUMENT_STORED_MAX_PAGES, createDocumentZone, documentAnswerText, documentFields,
  fetchVerifiedDocument, safeDocumentSignature, validDocumentZone,
} from '../../lib/forms/document-template'
import { documentFixture } from '../utils/document-template'
import en from '../../i18n/lang/en.json'
import he from '../../i18n/lang/he.json'

describe('Hebrew document-signing copy', () => {
  it('translates every document control and error without losing interpolation values', () => {
    expect(Object.keys(he.document_template).sort()).toEqual(Object.keys(en.document_template).sort())
    for (const [key, english] of Object.entries(en.document_template)) {
      const hebrew = he.document_template[key as keyof typeof he.document_template]
      expect(hebrew, key).toMatch(/[\u0590-\u05ff]/)
      expect(hebrew.match(/\{[^}]+\}/g)?.sort() || [], key)
        .toEqual(english.match(/\{[^}]+\}/g)?.sort() || [])
    }
  })
})

describe('immutable PDF source verification', () => {
  it('returns only the exact expected source bytes and never sends credentials', async () => {
    const { bytes, template } = await documentFixture()
    const fetcher = vi.fn().mockResolvedValue(new Response(bytes))
    expect(await fetchVerifiedDocument(template, { fetcher })).toEqual(bytes)
    expect(fetcher).toHaveBeenCalledWith(template.source_url, expect.objectContaining({
      credentials: 'omit', referrerPolicy: 'no-referrer',
    }))
  })

  it('rejects changed bytes even when the byte count is unchanged', async () => {
    const { bytes, template } = await documentFixture()
    const changed = bytes.slice()
    changed[changed.length - 1] ^= 1
    await expect(fetchVerifiedDocument(template, {
      fetcher: vi.fn().mockResolvedValue(new Response(changed)),
    })).rejects.toMatchObject({ code: 'hash_mismatch' })
  })

  it('rejects truncated bytes and failed source downloads', async () => {
    const { bytes, template } = await documentFixture()
    await expect(fetchVerifiedDocument(template, {
      fetcher: vi.fn().mockResolvedValue(new Response(bytes.slice(0, -1))),
    })).rejects.toMatchObject({ code: 'hash_mismatch' })
    await expect(fetchVerifiedDocument(template, {
      fetcher: vi.fn().mockResolvedValue(new Response('expired', { status: 403 })),
    })).rejects.toMatchObject({ code: 'load_failed' })
  })

  it('refuses invalid descriptors and non-HTTP source URLs before fetching', async () => {
    const { template } = await documentFixture()
    const fetcher = vi.fn()
    for (const changes of [
      { source_url: 'javascript:alert(1)' },
      { byte_length: DOCUMENT_STORED_MAX_BYTES + 1 },
      { pages: Array.from({ length: DOCUMENT_STORED_MAX_PAGES + 1 }, () => ({ width: 612, height: 792 })) },
      { revision_hash: null },
    ]) {
      await expect(fetchVerifiedDocument({ ...template, ...changes }, { fetcher })).rejects.toBeTruthy()
    }
    expect(fetcher).not.toHaveBeenCalled()
  })

  it('reads an annual report up to 100 pages and 25 MiB, the stored ceiling', async () => {
    const { template, bytes } = await documentFixture()
    const longReport = {
      ...template,
      pages: Array.from({ length: DOCUMENT_STORED_MAX_PAGES }, () => template.pages[0]),
    }
    const fetcher = vi.fn().mockResolvedValue(new Response(bytes))
    await expect(fetchVerifiedDocument(longReport, { fetcher })).resolves.toBeInstanceOf(Uint8Array)
    expect(fetcher).toHaveBeenCalledOnce()
    expect(DOCUMENT_STORED_MAX_BYTES).toBe(25 * 1024 * 1024)
  })

  it('caps streamed responses even without a Content-Length header', async () => {
    const { template } = await documentFixture()
    const cancel = vi.fn().mockResolvedValue(undefined)
    const reader = {
      read: vi.fn().mockResolvedValue({ done: false, value: new Uint8Array(DOCUMENT_STORED_MAX_BYTES + 1) }),
      releaseLock: vi.fn(),
      cancel,
    }
    await expect(fetchVerifiedDocument(template, {
      fetcher: vi.fn().mockResolvedValue({ ok: true, headers: new Headers(), body: { getReader: () => reader } }),
    })).rejects.toMatchObject({ code: 'too_large' })
    expect(cancel).toHaveBeenCalledOnce()
    expect(reader.releaseLock).toHaveBeenCalledOnce()
  })
})

describe('document field placements', () => {
  const field = { id: 'signature', name: 'Signature', type: 'signature' }

  it('offers only supported top-level fields, not repeater children or file uploads', () => {
    expect(documentFields([
      field,
      { id: 'files', type: 'files' },
      { id: 'group', type: 'repeater', children: [{ id: 'name', type: 'text' }] },
      { id: 'hidden', type: 'text', hidden: true },
      { id: 'web-only', type: 'text', web_only: true },
      { id: 'name', type: 'text' },
    ]).map(field => field.id)).toEqual(['signature', 'name'])
  })

  it('keeps new placements inside the page and permits repeated fields with unique IDs', async () => {
    const { template } = await documentFixture()
    const first = createDocumentZone(field, 2, { x: 1, y: 1 })
    const second = createDocumentZone(field, 2)
    expect(first.id).not.toBe(second.id)
    expect(first.x + first.width).toBeLessThanOrEqual(1)
    expect(first.y + first.height).toBeLessThanOrEqual(1)
    expect(validDocumentZone(first, template, [field])).toBe(true)
    expect(validDocumentZone({ ...first, width: 0 }, template, [field])).toBe(false)
    expect(validDocumentZone({ ...first, font_size: 50 }, template, [field])).toBe(false)
    expect(validDocumentZone(first, template, [])).toBe(false)
  })

  it('does not render URLs or SVG as signature images', () => {
    expect(safeDocumentSignature('https://outside.example.test/signature.png')).toBeNull()
    expect(safeDocumentSignature('data:image/svg+xml;base64,PHN2Zz4=')).toBeNull()
    expect(safeDocumentSignature('file.pdf')).toBeNull()
    expect(safeDocumentSignature('data:image/png;base64,aGVsbG8=')).toBeNull()
    const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+XspQAAAAASUVORK5CYII='
    expect(safeDocumentSignature(png)).toBe(png)
  })

  it('formats values without HTML and keeps zero and unchecked answers meaningful', () => {
    expect(documentAnswerText(0, { type: 'number' })).toBe('0')
    expect(documentAnswerText(false, { type: 'checkbox' })).toBe('')
    expect(documentAnswerText(true, { type: 'checkbox' })).toBe('✓')
    expect(documentAnswerText(['one', 'two'], { type: 'multi_select' })).toBe('one, two')
    expect(documentAnswerText('IL+972501234567', { type: 'phone_number' })).toBe('+972501234567')
    expect(documentAnswerText('<script>danger</script>', { type: 'text' })).toBe('<script>danger</script>')
    expect(documentAnswerText(false, { type: 'signature' })).toBe('')
    expect(documentAnswerText('https://outside.example.test/signature.png', { type: 'signature' })).toBe('')
  })
})
