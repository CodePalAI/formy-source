import { describe, expect, it } from 'vitest'
import {
  batchEntries,
  chunk,
  entriesFromDrop,
  entriesFromFileList,
  fileExtension,
  folderOf,
  isSystemFile,
  screenEntries,
  STUDIO_MAX_FILE_BYTES,
  STUDIO_UPLOAD_BATCH,
  STUDIO_UPLOAD_MAX_BATCH_BYTES,
  validateStudioFile,
} from '~/lib/studio/upload'
import { clusterBoxes, focusRegion, LINE_PAD, outlineRegion, regionStyles } from '~/lib/studio/crop'
import { displayFilename, isolate, requestText } from '~/lib/studio/format'

function file(name: string, size = 1024, webkitRelativePath = '') {
  return { name, size, webkitRelativePath }
}

describe('studio file names in a right-to-left line', () => {
  it('keeps a Hebrew name’s number and extension together, in order', () => {
    expect(displayFilename('טופס-972.pdf')).toBe('טופס-972\u200E.pdf')
    expect(displayFilename('אבטלה/הצהרה.docx')).toBe('אבטלה/הצהרה\u200E.docx')
  })

  it('isolates a value set inside a sentence, so a star code keeps its order', () => {
    expect(isolate('*6050')).toBe('\u2068*6050\u2069')
    expect(isolate('')).toBe('')
    expect(isolate(3)).toBe(3)
  })

  it('keeps a star code in front of its digits in a request', () => {
    expect(requestText('החליפו את 08-1234567 ב-*6050')).toBe('החליפו את 08-1234567 ב-\u200E*6050')
    expect(requestText('ב-\u200E*6050')).toBe('ב-\u200E*6050')
    expect(requestText('*6050')).toBe('\u200E*6050')
    expect(requestText('2 * 3')).toBe('2 * 3')
  })

  it('leaves a name with no right-to-left letters, or no extension, as it is', () => {
    expect(displayFilename('t972.pdf')).toBe('t972.pdf')
    expect(displayFilename('טופס ללא סיומת')).toBe('טופס ללא סיומת')
    expect(displayFilename(null)).toBe('')
  })
})

describe('studio upload screening', () => {
  it('accepts PDF and Word files only, by extension', () => {
    expect(validateStudioFile(file('t972.pdf'))).toBeNull()
    expect(validateStudioFile(file('T8003.DOCX'))).toBeNull()
    expect(validateStudioFile(file('old.doc'))).toBeNull()
    expect(validateStudioFile(file('scan.jpg'))).toBe('type')
    expect(validateStudioFile(file('noext'))).toBe('type')
  })

  it('refuses empty and oversized files before uploading them', () => {
    expect(validateStudioFile(file('a.pdf', 0))).toBe('empty')
    expect(validateStudioFile(file('a.pdf', STUDIO_MAX_FILE_BYTES + 1))).toBe('size')
  })

  it('recognises operating-system debris', () => {
    expect(isSystemFile('.DS_Store')).toBe(true)
    expect(isSystemFile('תיקייה/~$טופס.docx')).toBe(true)
    expect(isSystemFile('Thumbs.db')).toBe(true)
    expect(isSystemFile('t972.pdf')).toBe(false)
  })

  it('keeps the folder a file came from', () => {
    expect(folderOf('ארכיון/אבטלה/t100.pdf')).toBe('ארכיון/אבטלה')
    expect(folderOf('/ארכיון/t100.pdf')).toBe('ארכיון')
    expect(folderOf('t100.pdf')).toBe('')
    expect(fileExtension('a.b.PDF')).toBe('pdf')
  })

  it('reads a folder picker’s relative paths', () => {
    expect(entriesFromFileList([file('t1.pdf', 10, 'טפסים/כללי/t1.pdf')])[0].path).toBe('טפסים/כללי')
  })

  it('batches by the API’s per-request cap', () => {
    const batches = chunk(Array.from({ length: 45 }, (_, index) => index))
    expect(STUDIO_UPLOAD_BATCH).toBe(20)
    expect(batches.map(batch => batch.length)).toEqual([20, 20, 5])
  })

  it('closes a batch at 20 files or before it passes the byte cap', () => {
    const mb = 1024 * 1024
    const small = Array.from({ length: 25 }, (_, index) => ({ file: file(`s${index}.pdf`, mb) }))
    expect(batchEntries(small).map(batch => batch.length)).toEqual([20, 5])

    // Six 24 MB scans: three fit under 95 MiB, the fourth starts a new request.
    const large = Array.from({ length: 6 }, (_, index) => ({ file: file(`l${index}.pdf`, 24 * mb) }))
    const batches = batchEntries(large)
    expect(batches.map(batch => batch.length)).toEqual([3, 3])
    batches.forEach((batch) => {
      const bytes = batch.reduce((total, entry) => total + entry.file.size, 0)
      expect(bytes).toBeLessThanOrEqual(STUDIO_UPLOAD_MAX_BATCH_BYTES)
    })
    expect(STUDIO_UPLOAD_MAX_BATCH_BYTES).toBeLessThan(100 * 1000 * 1000)
  })

  it('sorts a drop into uploads, named refusals and skipped system files', () => {
    const result = screenEntries([
      { file: file('t972.pdf'), path: 'א' },
      { file: file('.DS_Store'), path: 'א' },
      { file: file('notes.txt'), path: 'ב' },
      { file: file('empty.docx', 0), path: '' },
    ])

    expect(result.accepted.map(entry => entry.file.name)).toEqual(['t972.pdf'])
    expect(result.rejected).toEqual([
      { name: 'notes.txt', path: 'ב', reason: 'type' },
      { name: 'empty.docx', path: '', reason: 'empty' },
    ])
    expect(result.skipped).toBe(1)
    expect(result.overflow).toBe(0)
  })

  it('walks a dropped folder, reading every batch of entries', async () => {
    const leaf = (name: string, fullPath: string) => ({
      isFile: true,
      isDirectory: false,
      fullPath,
      file: (resolve: (value: unknown) => void) => resolve(file(name)),
    })
    // `readEntries` hands back a bounded batch per call; a folder bigger than
    // one batch is only fully read by calling it until it returns nothing.
    const batches = [[leaf('a.pdf', '/ארכיון/a.pdf')], [leaf('b.pdf', '/ארכיון/b.pdf')], []]
    const directory = {
      isFile: false,
      isDirectory: true,
      createReader: () => ({ readEntries: (resolve: (value: unknown[]) => void) => resolve(batches.shift() ?? []) }),
    }
    const dataTransfer = { items: [{ kind: 'file', webkitGetAsEntry: () => directory }], files: [] }

    const entries = await entriesFromDrop(dataTransfer)

    expect(entries.map((entry: { file: { name: string }, path: string }) => [entry.file.name, entry.path])).toEqual([
      ['a.pdf', 'ארכיון'],
      ['b.pdf', 'ארכיון'],
    ])
  })

  it('falls back to the plain file list without the entries API', async () => {
    const entries = await entriesFromDrop({ items: [{ kind: 'file' }], files: [file('x.pdf')] })
    expect(entries).toHaveLength(1)
  })
})

describe('studio preview crop', () => {
  it('groups boxes that sit on neighbouring lines', () => {
    const header = [{ x: 0.5, y: 0.03, w: 0.3, h: 0.03 }, { x: 0.82, y: 0.02, w: 0.08, h: 0.06 }]
    const footer = [{ x: 0.4, y: 0.92, w: 0.5, h: 0.02 }]
    expect(clusterBoxes([...footer, ...header])).toEqual([[header[1], header[0]], footer])
  })

  it('frames the first change with context and never leaves the page', () => {
    const region = focusRegion([{ x: 0.85, y: 0.01, w: 0.1, h: 0.03 }])
    expect(region.x + region.w).toBeLessThanOrEqual(1 + 1e-9)
    expect(region.y).toBeGreaterThanOrEqual(0)
    expect(region.w).toBeCloseTo(0.5)
    expect(region.h).toBeGreaterThanOrEqual(0.07 - 1e-9)
  })

  it('shows the top of the page when nothing is highlighted', () => {
    expect(focusRegion([])).toEqual({ x: 0, y: 0, w: 1, h: 0.3 })
  })

  it('places the full page so only the region shows', () => {
    const styles = regionStyles({ x: 0.5, y: 0.1, w: 0.5, h: 0.2 }, 1.4)
    expect(styles.image).toMatchObject({ width: '200%', left: '-100%', top: '-50%' })
    expect(styles.frame.aspectRatio).toBe(`0.5 / ${0.2 * 1.4}`)
  })

  it('marks a change a hair wider than its box, no taller, and never off the page', () => {
    // No taller: grown upwards it would cross the line above, and read as that line struck through.
    const inside = outlineRegion({ x: 0.2, y: 0.5, w: 0.3, h: 0.02 })
    expect(inside.x).toBeCloseTo(0.196)
    expect(inside.y).toBeCloseTo(0.5)
    expect(inside.w).toBeCloseTo(0.308)
    expect(inside.h).toBeCloseTo(0.02)

    const corner = outlineRegion({ x: 0, y: 0.99, w: 0.5, h: 0.01 })
    expect(corner.x).toBe(0)
    expect(corner.w).toBeCloseTo(0.504)
    expect(corner.y + corner.h).toBeCloseTo(1)
  })

  it('sits a change\'s mark on its own line: the engine\'s padding trimmed off top and bottom', () => {
    // A real line's box from the engine: its glyphs plus 3 pt above and below.
    const line = { x: 0.12, y: 0.35133, w: 0.15, h: 0.02869 }
    const mark = outlineRegion(line, undefined, { inset: LINE_PAD })
    expect(mark.y).toBeCloseTo(line.y + LINE_PAD)
    expect(mark.y + mark.h).toBeCloseTo(line.y + line.h - LINE_PAD)
    // A thin box keeps most of itself: at most a fifth is trimmed from each side.
    const thin = outlineRegion({ x: 0.1, y: 0.5, w: 0.2, h: 0.01 }, undefined, { inset: LINE_PAD })
    expect(thin.h).toBeCloseTo(0.006)
  })
})
