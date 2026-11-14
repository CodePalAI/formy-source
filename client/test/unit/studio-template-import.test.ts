import { describe, expect, it } from 'vitest'
import { PRESETS, builderFields } from '~/lib/studio/quickTemplate'
import {
  BAND_GAP,
  BAND_MIN,
  HEADER_MAX,
  bandInUse,
  candidatesIn,
  cropBands,
  describedChanges,
  describedOutcome,
  describedPatch,
  importFileProblem,
  importKind,
  initialBands,
  moveEdge,
  moveOuterEdge,
  normalizeAnalysis,
  normalizeCrop,
  prefixAfterCut,
  prefixAfterKeep,
  numbersKeptInBand,
  removedKinds,
  sourcePrefix,
  wholeBand,
} from '~/lib/studio/templateImport'

const file = (name: string, size = 1000, type = '') => ({ name, size, type })

describe('headers from an existing file: the sources taken', () => {
  it('knows a PDF, a Word file and an image, by name or by type', () => {
    expect(importKind(file('טופס.pdf'))).toBe('pdf')
    expect(importKind(file('scan', 10, 'application/pdf'))).toBe('pdf')
    expect(importKind(file('תבנית.DOCX'))).toBe('word')
    expect(importKind(file('old.doc'))).toBe('word')
    expect(importKind(file('לוגו.jpeg'))).toBe('image')
    expect(importKind(file('x', 10, 'image/png'))).toBe('image')
    expect(importKind(file('notes.txt'))).toBeNull()
  })

  it('names why a file cannot be a source', () => {
    expect(importFileProblem(null)).toBe('problem_none')
    expect(importFileProblem(file('a.txt'))).toBe('problem_type')
    expect(importFileProblem(file('a.pdf', 0))).toBe('problem_empty')
    expect(importFileProblem(file('a.pdf', 16 * 1024 * 1024))).toBe('problem_size')
    expect(importFileProblem(file('a.pdf', 15 * 1024 * 1024))).toBeNull()
  })
})

describe('headers from an existing file: the analysis', () => {
  it('reads bands as fractions, and converts points with the page size', () => {
    const read = normalizeAnalysis({ source_id: 7, name: 'טופס 100.pdf', kind: 'pdf', page: 2, page_count: 3, page_url: 'p.png', width: 1240, height: 1754, header: { y0: 0, y1: 0.12, confidence: 0.9 }, footer: { y0: 0.93, y1: 1 } })
    expect(read).toMatchObject({ sourceId: '7', name: 'טופס 100.pdf', kind: 'pdf', page: 2, pageCount: 3, pageUrl: 'p.png', width: 1240, height: 1754 })
    expect(read.header).toEqual({ y0: 0, y1: 0.12, confidence: 0.9 })
    expect(read.footer).toEqual({ y0: 0.93, y1: 1, confidence: null })

    const points = normalizeAnalysis({ source_id: 'a', page_url: 'p.png', page_size_pt: { width: 595, height: 842 }, header: { y0: 0, y1: 84.2 }, footer: null })
    expect(points.header?.y1).toBeCloseTo(0.1, 5)
    expect(points.width).toBe(595)
    expect(points.footer).toBeNull()
  })

  it('takes a band thinner than the least as not found', () => {
    expect(normalizeAnalysis({ header: { y0: 0, y1: BAND_MIN / 2 } }).header).toBeNull()
  })

  it('shows one whole band for a strip, both bands for a page-shaped image', () => {
    expect(wholeBand(normalizeAnalysis({ kind: 'image', banner: true, header: { y0: 0, y1: 1 } }))).toBe(true)
    expect(wholeBand(normalizeAnalysis({ kind: 'image', banner: false, header: { y0: 0, y1: 0.12 }, footer: { y0: 0.9, y1: 1 } }))).toBe(false)
    // An engine that does not say: a whole-image header and no footer is a strip
    expect(wholeBand(normalizeAnalysis({ kind: 'image', header: { y0: 0, y1: 1 } }))).toBe(true)
    expect(wholeBand(normalizeAnalysis({ kind: 'pdf', header: { y0: 0, y1: 1 } }))).toBe(false)
  })
})

describe('headers from an existing file: the bands', () => {
  const analysis = normalizeAnalysis({ source_id: 's', page_url: 'p', header: { y0: 0, y1: 0.12 }, footer: null })

  it('starts with what was found in use, and what was not folded against its edge', () => {
    const bands = initialBands(analysis)
    expect(bands.header).toMatchObject({ use: true, y0: 0, y1: 0.12, found: true })
    expect(bands.footer).toMatchObject({ use: false, y0: 1, y1: 1, found: false })
    expect(bandInUse(bands, 'header')).toBe(true)
    expect(bandInUse(bands, 'footer')).toBe(false)
  })

  it('keeps an inner edge in its half and clear of the other band', () => {
    let bands = initialBands(analysis)
    bands = moveEdge(bands, 'header', 0.9)
    expect(bands.header.y1).toBe(HEADER_MAX)
    bands = moveEdge(initialBands(normalizeAnalysis({ header: { y0: 0, y1: 0.3 }, footer: { y0: 0.5, y1: 1 } })), 'header', 0.55)
    expect(bands.header.y1).toBeCloseTo(0.5 - BAND_GAP, 5)
  })

  it('puts a folded band to use once it is dragged open, and leaves a later "off" alone', () => {
    let bands = moveEdge(initialBands(analysis), 'footer', 0.9)
    expect(bands.footer).toMatchObject({ use: true, y0: 0.9, opened: true })
    bands = { ...bands, footer: { ...bands.footer, use: false } }
    bands = moveEdge(bands, 'footer', 0.88)
    expect(bands.footer.use).toBe(false)
  })

  it('moves an outer edge in, never past the least band, rounding never folding it', () => {
    const bands = initialBands(normalizeAnalysis({ header: { y0: 0, y1: 0.12 }, footer: { y0: 0.928, y1: 1 } }))
    expect(moveOuterEdge(bands, 'footer', 0.97).footer.y1).toBe(0.97)
    expect(moveOuterEdge(bands, 'header', 0.03).header.y0).toBe(0.03)
    // At the limit (the arrow keys' End, a drag past it) the band stays at the least, still in use
    const header = moveOuterEdge(bands, 'header', 0.5)
    expect(header.header.y1 - header.header.y0).toBeGreaterThanOrEqual(BAND_MIN - 1e-9)
    expect(bandInUse(header, 'header')).toBe(true)
    const footer = moveOuterEdge(bands, 'footer', 0)
    expect(footer.footer.y1 - footer.footer.y0).toBeGreaterThanOrEqual(BAND_MIN - 1e-9)
    expect(bandInUse(footer, 'footer')).toBe(true)
    // Every limit on a fine grid keeps its band marked
    for (let y1 = 0.03; y1 <= 0.6; y1 += 0.0007) {
      const grid = { header: { use: true, y0: 0, y1: Math.round(y1 * 10000) / 10000, found: true }, footer: { use: false, y0: 1, y1: 1, found: false }, imageRole: 'header' }
      expect(bandInUse(moveOuterEdge(grid, 'header', 1), 'header')).toBe(true)
    }
  })

  it('asks the crop for the bands in use, and a strip whole as the header or the footer', () => {
    const bands = initialBands(analysis)
    expect(cropBands(analysis, bands)).toEqual({ header: { y0: 0, y1: 0.12 }, footer: null })
    const strip = normalizeAnalysis({ kind: 'image', banner: true, header: { y0: 0, y1: 1 } })
    expect(cropBands(strip, initialBands(strip))).toEqual({ header: { y0: 0, y1: 1 }, footer: null })
    expect(cropBands(strip, { ...initialBands(strip), imageRole: 'footer' })).toEqual({ header: null, footer: { y0: 0, y1: 1 } })
  })

  it('reads the crop, nested or flat, and what was removed from each band', () => {
    expect(normalizeCrop({ header: { asset_id: 4, url: 'h.png', removed: [{ kind: 'form_code', box: {} }, { kind: 'page_number' }, { kind: 'form_code' }, { kind: 'logo' }] }, footer: null }))
      .toMatchObject({ header: { assetId: '4', url: 'h.png', removed: ['form_code', 'page_number'] }, footer: null })
    expect(normalizeCrop({ footer_image_asset_id: 'f', footer_image_url: 'f.png' }))
      .toEqual({ header: null, footer: { assetId: 'f', url: 'f.png', removed: [], removedItems: [] } })
    expect(removedKinds(['version_date', 'page_number'])).toEqual(['page_number', 'version_date'])
    expect(removedKinds(['title', 'form_code', 'page_number'])).toEqual(['page_number', 'form_code', 'title'])
    expect(normalizeCrop({ header: { asset_id: 1, url: 'u', removed: [{ kind: 'title', text: 'בקשה להעלאה בדרגה' }] } }).header?.removed).toEqual(['title'])
  })

  it('turns off only the template numbers a kept band already prints', () => {
    const on = { page_numbers: true, form_number: true }
    expect(numbersKeptInBand(['page_number', 'form_code'], on)).toEqual({ pageNumbers: true, formNumber: true })
    expect(numbersKeptInBand(['version_date'], on)).toEqual({ pageNumbers: false, formNumber: true })
    expect(numbersKeptInBand(['title'], on)).toEqual({ pageNumbers: false, formNumber: false })
    // Already off: nothing to turn off, nothing to say
    expect(numbersKeptInBand(['page_number', 'form_code'], { page_numbers: false, form_number: false })).toEqual({ pageNumbers: false, formNumber: false })
  })
})

describe('a template described in words', () => {
  const fields = { org_name_he: 'ישן', lines: ['שורה', ''], footer_he: '', accent: '#374151', font: 'arial', page_numbers: true }

  it('keeps only what the builder can take and what changes, never a logo or an image', () => {
    const patch = describedPatch({
      fields: {
        org_name_he: '  המשרד לשירותי הציבור  ',
        lines: ['טלפון 02-0000000', '', 'אגף', 'עוד', 'ועוד'],
        footer_he: 'פנו אלינו',
        accent: '#123456',
        font: 'times',
        page_numbers: true,
        logo_asset_id: 'x',
        header_image_asset_id: 'y',
        numbering: 'roman',
      },
    }, fields)
    expect(patch).toEqual({
      org_name_he: 'המשרד לשירותי הציבור',
      lines: ['טלפון 02-0000000', 'אגף', 'עוד'],
      footer_he: 'פנו אלינו',
      font: 'times',
    })
  })

  it('names what changed in the page order', () => {
    expect(describedChanges({ footer_he: 'x', org_name_he: 'y', lines: ['a'], accent: '#1d4ed8', font: 'times' }))
      .toEqual([{ key: 'org' }, { key: 'lines', count: 1 }, { key: 'look' }, { key: 'footer_text' }])
    expect(describedChanges({ lines: [] })).toEqual([{ key: 'lines_none', count: 0 }])
  })
})

describe('a description that names a style', () => {
  it('applies the style first and the fields after it, all of it put back by one undo', () => {
    const fields = builderFields(null)
    const outcome = describedOutcome({ preset: 'modern', fields: { org_name_he: 'המשרד', accent: null } }, fields)
    expect(outcome.preset).toBe('modern')
    // The style's look, and a field of the patch over it (no colour)
    expect(outcome.applied).toMatchObject({ preset: 'modern', header_layout: PRESETS.modern.header_layout, org_name_he: 'המשרד', accent: null })
    expect(outcome.changes).toEqual([{ key: 'preset', preset: 'modern' }, { key: 'org' }, { key: 'look' }])
  })

  it('names no style when the one asked for is the one in use, and ignores an unknown one', () => {
    const fields = builderFields(null)
    expect(describedOutcome({ preset: 'formal', fields: { footer_he: 'x' } }, fields).changes).toEqual([{ key: 'footer_text' }])
    expect(describedOutcome({ preset: 'baroque', fields: {} }, fields)).toEqual({ preset: null, applied: {}, changes: [] })
  })
})

describe('what will be taken out, said before the cut', () => {
  const analysis = normalizeAnalysis({
    source_id: 's',
    page_url: 'p',
    header: { y0: 0, y1: 0.13 },
    footer: { y0: 0.93, y1: 1 },
    removal_candidates: [
      { kind: 'page_number', text: 'עמוד 1 מתוך 1', page_box: { x: 0.1, y: 0.05, w: 0.1, h: 0.01 } },
      { kind: 'form_code', text: 'בל/972', page_box: { x: 0.8, y: 0.975, w: 0.1, h: 0.01 } },
      { kind: 'title', text: 'בקשה', page_box: { x: 0.4, y: 0.2, w: 0.2, h: 0.02 } },
      { kind: 'logo', page_box: { x: 0, y: 0, w: 1, h: 1 } },
    ],
  })

  it('names what sits inside each band as it is marked now', () => {
    const bands = initialBands(analysis)
    expect(candidatesIn(analysis, bands, 'header')).toEqual(['page_number'])
    expect(candidatesIn(analysis, bands, 'footer')).toEqual(['form_code'])
  })

  it('follows the edges: a band drawn lower takes in the title, a band left out names nothing', () => {
    const deeper = moveEdge(initialBands(analysis), 'header', 0.25)
    expect(candidatesIn(analysis, deeper, 'header')).toEqual(['page_number', 'title'])
    const off = { ...initialBands(analysis), footer: { ...initialBands(analysis).footer, use: false } }
    expect(candidatesIn(analysis, off, 'footer')).toEqual([])
  })
})

describe('a description never writes the look into a text field', () => {
  it('drops a name or a line made of words about the style, and leaves the lines alone when all were', () => {
    const fields = { org_name_he: 'ישן', lines: ['טלפון'], footer_he: '' }
    expect(describedPatch({ fields: { org_name_he: 'בסגנון מודרני ובלי צבע', footer_he: 'פנו אלינו' } }, fields)).toEqual({ footer_he: 'פנו אלינו' })
    expect(describedPatch({ fields: { lines: ['בסגנון מודרני'] } }, fields)).toEqual({})
    expect(describedPatch({ fields: { lines: ['אגף הפניות', 'בגופן טיימס'] } }, fields)).toEqual({ lines: ['אגף הפניות'] })
  })
})

describe('the form-number prefix taken out with its code', () => {
  const code = [{ kind: 'form_code', text: 'בל / ______ ( 10.2026 )' }]

  it('reads the organisation\'s own prefix off the code, or none', () => {
    expect(sourcePrefix(code)).toBe('בל/')
    expect(sourcePrefix([{ kind: 'form_code', text: 'BL/972 (04.2026)' }])).toBe('BL/')
    expect(sourcePrefix([{ kind: 'form_code', text: 'טופס/ 100' }])).toBe('טופס/')
    expect(sourcePrefix([{ kind: 'form_code', text: '______ (10.2026)' }])).toBe('')
    expect(sourcePrefix([{ kind: 'page_number', text: 'עמוד 1 מתוך 1' }])).toBe('')
  })

  it('fills it in only where the template has none', () => {
    expect(prefixAfterCut('', code)).toBe('בל/')
    expect(prefixAfterCut('  ', code)).toBe('בל/')
    expect(prefixAfterCut('טפ/', code)).toBeNull()
    expect(prefixAfterCut('', [])).toBeNull()
  })

  it('puts the prefix back as it was on «השארה כמו בקובץ», unless the person has changed it since', () => {
    expect(prefixAfterKeep('בל/', { before: '', value: 'בל/' })).toBe('')
    expect(prefixAfterKeep('אחר/', { before: '', value: 'בל/' })).toBeNull()
    expect(prefixAfterKeep('בל/', null)).toBeNull()
  })
})
