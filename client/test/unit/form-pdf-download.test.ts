// @vitest-environment jsdom
/*
| Formy — blank-form PDF download.
|
| A customer clicked "הורדת PDF" and got the browser's print dialog instead of
| a file. The composable now renders server-side and hands the browser a real
| attachment, falling back to print only when the server pipeline can't answer.
|
| What matters here, and why:
|   - the fallback is *always* reached, whatever the server does, because the
|     print path renders the identical document and a dead button is the worst
|     possible outcome;
|   - the top-level page is never navigated, because an anchor pointed at a
|     failing endpoint would replace the form editor with a JSON error page;
|   - a preview holding the author's sample answers never goes to the server,
|     because those answers only exist in this browser and would come back
|     blank.
*/

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const pdfLink = vi.fn()
const exportForm = vi.fn()

vi.mock('~/api/forms', () => ({ formsApi: { pdfLink: (...args) => pdfLink(...args) } }))
vi.mock('~/composables/usePdfExport', () => ({
  usePdfExport: () => ({ exportForm: (...args) => exportForm(...args) }),
}))

const { useFormPdfDownload, filenameFromDisposition, safePdfFilename } = await import(
  '../../composables/useFormPdfDownload.js'
)

const PDF_BYTES = new Uint8Array([0x25, 0x50, 0x44, 0x46])

function pdfResponse({
  disposition,
  size = PDF_BYTES.length,
  ok = true,
  status = 200,
  contentLength = null,
  onBodyRead,
} = {}) {
  return {
    ok,
    status,
    blob: async () => {
      onBodyRead?.()

      return { size, type: 'application/pdf' }
    },
    headers: {
      get: (name) => {
        const key = name.toLowerCase()
        if (key === 'content-disposition') return disposition
        if (key === 'content-length') return contentLength

        return null
      },
    },
  }
}

let clickedLinks
let revoked

beforeEach(() => {
  pdfLink.mockReset()
  exportForm.mockReset()
  clickedLinks = []
  revoked = []

  // The fallback path logs on purpose; keep the suite output readable.
  vi.spyOn(console, 'warn').mockImplementation(() => {})

  vi.stubGlobal('fetch', vi.fn())
  vi.stubGlobal('URL', {
    createObjectURL: vi.fn(() => 'blob:formy/1'),
    revokeObjectURL: vi.fn((url) => revoked.push(url)),
  })

  // Capture every anchor the composable clicks without letting jsdom try to
  // navigate to a blob URL it cannot resolve.
  const realCreate = document.createElement.bind(document)
  vi.spyOn(document, 'createElement').mockImplementation((tag) => {
    const el = realCreate(tag)
    if (tag === 'a') {
      el.click = () => clickedLinks.push({ href: el.href, download: el.download })
    }

    return el
  })

  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const form = { id: 257, title: 'הסכם רשות לאכסון', properties: [] }

describe('useFormPdfDownload — server path', () => {
  it('downloads a real file and never opens the print dialog', async () => {
    pdfLink.mockResolvedValue({ url: 'https://api.test/open/forms/257/pdf?signature=abc' })
    globalThis.fetch.mockResolvedValue(pdfResponse())

    const onDelivered = vi.fn()
    const mode = await useFormPdfDownload().download(form, { onDelivered })

    expect(mode).toBe('download')
    expect(onDelivered).toHaveBeenCalledWith('download')
    expect(exportForm).not.toHaveBeenCalled()
    expect(clickedLinks).toHaveLength(1)
  })

  it('fetches the signed url without credentials', async () => {
    pdfLink.mockResolvedValue({ url: 'https://api.test/pdf?signature=abc' })
    globalThis.fetch.mockResolvedValue(pdfResponse())

    await useFormPdfDownload().download(form)

    expect(globalThis.fetch).toHaveBeenCalledWith('https://api.test/pdf?signature=abc', {
      credentials: 'omit',
    })
  })

  it('points the anchor at a blob, not at the API, so a failure cannot navigate the editor away', async () => {
    pdfLink.mockResolvedValue({ url: 'https://api.test/pdf?signature=abc' })
    globalThis.fetch.mockResolvedValue(pdfResponse())

    await useFormPdfDownload().download(form)

    expect(clickedLinks[0].href).toContain('blob:')
    expect(clickedLinks[0].href).not.toContain('api.test')
  })

  it('prefers the filename the server chose', async () => {
    pdfLink.mockResolvedValue({ url: 'https://api.test/pdf?signature=abc' })
    globalThis.fetch.mockResolvedValue(
      pdfResponse({ disposition: `attachment; filename="download"; filename*=utf-8''${encodeURIComponent('הסכם.pdf')}` }),
    )

    await useFormPdfDownload().download(form)

    expect(clickedLinks[0].download).toBe('הסכם.pdf')
  })

  it('falls back to the form title when the header is not exposed', async () => {
    pdfLink.mockResolvedValue({ url: 'https://api.test/pdf?signature=abc' })
    globalThis.fetch.mockResolvedValue(pdfResponse({ disposition: null }))

    await useFormPdfDownload().download(form)

    expect(clickedLinks[0].download).toBe('הסכם רשות לאכסון.pdf')
  })

  it('releases the object url after the click, not during it', async () => {
    pdfLink.mockResolvedValue({ url: 'https://api.test/pdf?signature=abc' })
    globalThis.fetch.mockResolvedValue(pdfResponse())

    await useFormPdfDownload().download(form)

    expect(revoked).toEqual([])
    vi.runAllTimers()
    expect(revoked).toEqual(['blob:formy/1'])
  })
})

describe('useFormPdfDownload — falling back to print', () => {
  const expectPrinted = async (setup) => {
    setup()
    const onDelivered = vi.fn()
    const mode = await useFormPdfDownload().download(form, { onDelivered })

    expect(mode).toBe('print')
    expect(exportForm).toHaveBeenCalledTimes(1)
    expect(onDelivered).toHaveBeenCalledWith('print')
    expect(clickedLinks).toHaveLength(0)
  }

  it('prints when the link endpoint rejects (feature disabled)', async () => {
    await expectPrinted(() => pdfLink.mockRejectedValue(new Error('404')))
  })

  it('prints when the link endpoint answers without a url', async () => {
    await expectPrinted(() => pdfLink.mockResolvedValue({}))
  })

  it('prints when the render endpoint 502s (no Chromium)', async () => {
    await expectPrinted(() => {
      pdfLink.mockResolvedValue({ url: 'https://api.test/pdf?signature=abc' })
      globalThis.fetch.mockResolvedValue(pdfResponse({ ok: false, status: 502 }))
    })
  })

  it('prints when the signature has expired', async () => {
    await expectPrinted(() => {
      pdfLink.mockResolvedValue({ url: 'https://api.test/pdf?signature=abc' })
      globalThis.fetch.mockResolvedValue(pdfResponse({ ok: false, status: 403 }))
    })
  })

  it('prints when the network drops mid-download', async () => {
    await expectPrinted(() => {
      pdfLink.mockResolvedValue({ url: 'https://api.test/pdf?signature=abc' })
      globalThis.fetch.mockRejectedValue(new TypeError('Failed to fetch'))
    })
  })

  it('prints rather than saving an empty file', async () => {
    await expectPrinted(() => {
      pdfLink.mockResolvedValue({ url: 'https://api.test/pdf?signature=abc' })
      globalThis.fetch.mockResolvedValue(pdfResponse({ size: 0 }))
    })
  })

  it('prints rather than buffering an implausibly large response', async () => {
    await expectPrinted(() => {
      pdfLink.mockResolvedValue({ url: 'https://api.test/pdf?signature=abc' })
      globalThis.fetch.mockResolvedValue(pdfResponse({ size: 41 * 1024 * 1024 }))
    })
  })

  it('refuses an oversized response without reading its body at all', async () => {
    // A cap checked after `blob()` has resolved has already done the thing it
    // exists to prevent. When the server declares the size up front, the body
    // is never touched.
    const onBodyRead = vi.fn()

    await expectPrinted(() => {
      pdfLink.mockResolvedValue({ url: 'https://api.test/pdf?signature=abc' })
      globalThis.fetch.mockResolvedValue(pdfResponse({
        contentLength: String(41 * 1024 * 1024),
        onBodyRead,
      }))
    })

    expect(onBodyRead).not.toHaveBeenCalled()
  })

  it('still downloads when the server declares a plausible size', async () => {
    pdfLink.mockResolvedValue({ url: 'https://api.test/pdf?signature=abc' })
    globalThis.fetch.mockResolvedValue(pdfResponse({ contentLength: String(PDF_BYTES.length) }))

    expect(await useFormPdfDownload().download(form)).toBe('download')
  })

  it('still downloads when the server declares no size at all', async () => {
    // Chunked transfer omits `content-length`; the blob check below it is what
    // covers that case, so an absent header must not be read as zero.
    pdfLink.mockResolvedValue({ url: 'https://api.test/pdf?signature=abc' })
    globalThis.fetch.mockResolvedValue(pdfResponse({ contentLength: null }))

    expect(await useFormPdfDownload().download(form)).toBe('download')
  })

  it('never asks the server for a copy that includes browser-only sample answers', async () => {
    const onDelivered = vi.fn()
    const mode = await useFormPdfDownload().download(form, { serverRenderable: false, onDelivered })

    expect(mode).toBe('print')
    expect(pdfLink).not.toHaveBeenCalled()
    expect(exportForm).toHaveBeenCalledTimes(1)
    expect(onDelivered).toHaveBeenCalledWith('print')
  })

  it('prints for a form that has not been saved yet', async () => {
    const mode = await useFormPdfDownload().download({ title: 'טיוטה', properties: [] })

    expect(mode).toBe('print')
    expect(pdfLink).not.toHaveBeenCalled()
    expect(exportForm).toHaveBeenCalledTimes(1)
  })

  it('lets a print failure surface instead of swallowing it', async () => {
    pdfLink.mockRejectedValue(new Error('404'))
    exportForm.mockImplementation(() => {
      throw new Error('iframe blocked')
    })

    await expect(useFormPdfDownload().download(form)).rejects.toThrow('iframe blocked')
  })

  it('does nothing without a form', async () => {
    expect(await useFormPdfDownload().download(null)).toBe('print')
    expect(exportForm).not.toHaveBeenCalled()
    expect(pdfLink).not.toHaveBeenCalled()
  })

  it('passes the caller export options straight through to the print pipeline', async () => {
    pdfLink.mockRejectedValue(new Error('404'))

    await useFormPdfDownload().download(form, { exportOptions: { isRtl: true, withFill: false } })

    expect(exportForm).toHaveBeenCalledWith(form, { isRtl: true, withFill: false })
  })
})

describe('filenameFromDisposition', () => {
  it('prefers the UTF-8 parameter over the ASCII fallback', () => {
    const header = `attachment; filename="download"; filename*=utf-8''${encodeURIComponent('טופס.pdf')}`
    expect(filenameFromDisposition(header)).toBe('טופס.pdf')
  })

  it('accepts an upper-case charset token', () => {
    const header = `attachment; filename*=UTF-8''${encodeURIComponent('טופס.pdf')}`
    expect(filenameFromDisposition(header)).toBe('טופס.pdf')
  })

  it('reads a quoted ASCII filename', () => {
    expect(filenameFromDisposition('attachment; filename="report 2026.pdf"')).toBe('report 2026.pdf')
  })

  it('reads an unquoted ASCII filename', () => {
    expect(filenameFromDisposition('attachment; filename=report.pdf')).toBe('report.pdf')
  })

  it('falls back to the ASCII parameter when the encoding is malformed', () => {
    expect(filenameFromDisposition(`attachment; filename="ok.pdf"; filename*=utf-8''%E0%A4%A`)).toBe('ok.pdf')
  })

  it('returns empty for a missing or unparseable header', () => {
    expect(filenameFromDisposition(null)).toBe('')
    expect(filenameFromDisposition('')).toBe('')
    expect(filenameFromDisposition('attachment')).toBe('')
  })
})

describe('safePdfFilename', () => {
  it('keeps a Hebrew title intact', () => {
    expect(safePdfFilename('הסכם רשות לאכסון')).toBe('הסכם רשות לאכסון.pdf')
  })

  it('strips path separators so a title cannot steer the download target', () => {
    const name = safePdfFilename('../../etc/passwd')
    expect(name).not.toContain('/')
    expect(name).not.toContain('\\')
  })

  it('collapses the whitespace left behind by stripping', () => {
    expect(safePdfFilename('a///b')).toBe('a b.pdf')
  })

  it('caps the length so no filesystem rejects it', () => {
    expect(safePdfFilename('x'.repeat(300)).length).toBe(84)
  })

  it('falls back when the title is empty or unusable', () => {
    expect(safePdfFilename('', 'form-257')).toBe('form-257.pdf')
    expect(safePdfFilename('///', 'form-257')).toBe('form-257.pdf')
    expect(safePdfFilename(null, 'form-257')).toBe('form-257.pdf')
  })
})
