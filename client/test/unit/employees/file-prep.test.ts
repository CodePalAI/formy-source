import { describe, expect, it } from 'vitest'
import {
  fileKind,
  fitWithin,
  joinTextItems,
  joinUrl,
  jpegName,
  pdfRenderScale,
  prepareFile,
  toFormData,
} from '~/lib/employees/file-prep.js'

describe('fileKind', () => {
  it('reads the mime type first and falls back to the extension', () => {
    expect(fileKind({ type: 'application/pdf', name: 'x' })).toBe('pdf')
    expect(fileKind({ type: '', name: 'Contract.PDF' })).toBe('pdf')
    expect(fileKind({ type: 'image/jpeg', name: 'a.jpg' })).toBe('image')
    expect(fileKind({ type: '', name: 'IMG_0001.HEIC' })).toBe('image')
    expect(fileKind({ type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', name: 'a' })).toBe('doc')
    expect(fileKind({ type: '', name: 'old.doc' })).toBe('doc')
  })

  it('refuses what the server will not take', () => {
    expect(fileKind({ type: 'application/zip', name: 'a.zip' })).toBeNull()
    expect(fileKind({ type: '', name: 'noext' })).toBeNull()
    expect(fileKind(null)).toBeNull()
  })
})

describe('fitWithin', () => {
  it('shrinks the long edge to the limit and keeps the ratio', () => {
    expect(fitWithin(4000, 3000, 2000)).toEqual({ width: 2000, height: 1500 })
    expect(fitWithin(3000, 4000, 2000)).toEqual({ width: 1500, height: 2000 })
  })

  it('never enlarges a small image', () => {
    expect(fitWithin(800, 600, 2000)).toEqual({ width: 800, height: 600 })
  })

  it('survives nonsense sizes', () => {
    expect(fitWithin(0, 0, 2000)).toEqual({ width: 1, height: 1 })
  })
})

describe('pdfRenderScale', () => {
  it('draws an A4 page at about 1600px on its long edge', () => {
    const scale = pdfRenderScale(595.28, 841.89)
    expect(Math.round(841.89 * scale)).toBe(1600)
  })

  it('caps the scale for a tiny page and handles a missing size', () => {
    expect(pdfRenderScale(100, 50)).toBe(4)
    expect(pdfRenderScale(0, 0)).toBe(1)
  })
})

describe('joinTextItems', () => {
  it('joins pdf.js items with spaces and keeps line ends', () => {
    const items = [
      { str: 'שם', hasEOL: false },
      { str: 'העובד:', hasEOL: false },
      { str: 'דנה  כהן', hasEOL: true },
      { str: '', hasEOL: true },
      { str: '', hasEOL: true },
      { str: 'ת.ז. 123', hasEOL: false },
    ]
    expect(joinTextItems(items)).toBe('שם העובד: דנה כהן\n\nת.ז. 123')
  })

  it('skips marked-content items and caps the length', () => {
    expect(joinTextItems([{ type: 'beginMarkedContent' }, { str: 'abc' }])).toBe('abc')
    expect(joinTextItems([{ str: 'x'.repeat(50) }], 10)).toHaveLength(10)
    expect(joinTextItems(null)).toBe('')
  })
})

describe('jpegName and joinUrl', () => {
  it('renames a photo to .jpg', () => {
    expect(jpegName('IMG_1.HEIC')).toBe('IMG_1.jpg')
    expect(jpegName('')).toBe('photo.jpg')
  })

  it('joins an API base and a path with one slash', () => {
    expect(joinUrl('/api/', '/employee-portal/abc/bundle')).toBe('/api/employee-portal/abc/bundle')
    expect(joinUrl('https://api.example', 'x')).toBe('https://api.example/x')
    expect(joinUrl('', '/x')).toBe('/x')
  })
})

describe('toFormData', () => {
  it('lays out the file, each page and the extras as the API reads them', () => {
    const file = new File(['%PDF'], 'contract.pdf', { type: 'application/pdf' })
    const pages = [
      { blob: new Blob(['a'], { type: 'image/jpeg' }), text: 'page one', width: 1131, height: 1600 },
      { blob: new Blob(['b'], { type: 'image/jpeg' }), text: '', width: 1131, height: 1600 },
    ]
    const form = toFormData({ file, kind: 'pdf', pages }, { item_id: 'i-1', part_key: 'front', combined: true, skip: null })

    expect((form.get('file') as File).name).toBe('contract.pdf')
    expect(form.get('pages[0][image]')).toBeInstanceOf(Blob)
    expect(form.get('pages[0][text]')).toBe('page one')
    expect(form.get('pages[1][text]')).toBe('')
    expect(form.get('pages[1][width]')).toBe('1131')
    expect(form.get('pages[1][height]')).toBe('1600')
    expect(form.get('item_id')).toBe('i-1')
    expect(form.get('part_key')).toBe('front')
    expect(form.get('combined')).toBe('1')
    expect(form.has('skip')).toBe(false)
    expect(form.has('pages[2][image]')).toBe(false)
  })

  it('sends a Word document with no pages', () => {
    const file = new File(['x'], 'a.docx')
    const form = toFormData({ file, kind: 'doc', pages: [] })
    expect(form.has('file')).toBe(true)
    expect(Array.from(form.keys())).toEqual(['file'])
  })
})

describe('prepareFile', () => {
  it('rejects a type the server will not take, and a file over the size limit', async () => {
    await expect(prepareFile(new File(['x'], 'a.zip', { type: 'application/zip' }))).rejects.toMatchObject({ code: 'unsupported' })
    await expect(prepareFile(new File(['xx'], 'a.pdf', { type: 'application/pdf' }), { maxBytes: 1 })).rejects.toMatchObject({ code: 'too_large' })
  })

  it('keeps a Word document as it is', async () => {
    const file = new File(['x'], 'form.docx')
    await expect(prepareFile(file)).resolves.toMatchObject({ file, kind: 'doc', pages: [] })
  })
})
