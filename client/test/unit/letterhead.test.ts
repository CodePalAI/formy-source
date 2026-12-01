import { describe, expect, it } from 'vitest'
import {
  COMPOSED_FOOTER_MARGIN_MM,
  COMPOSED_HEADER_MARGIN_MM,
  PDF_PAGE_PADDING_MM,
  detectLetterheadMargins,
  letterheadContentRatio,
  letterheadText,
  pdfLetterhead,
  pdfPageSurfaceStyle,
} from '../../lib/forms/letterhead.js'
import { cssUrl } from '../../lib/forms/page-background.js'

const artwork = { mode: 'artwork', image: 'https://cdn.example.test/paper.png', margin_top: 44, margin_bottom: 30, margin_side: 20 }

describe('pdfLetterhead', () => {
  it('prints artwork with its margins', () => {
    expect(pdfLetterhead({ pdf_settings: { letterhead: artwork } })).toEqual({
      mode: 'artwork',
      image: 'https://cdn.example.test/paper.png',
      marginTop: 44,
      marginBottom: 30,
      marginSide: 20,
    })
  })

  it('makes room only for the parts a composed letterhead has', () => {
    const headerOnly = pdfLetterhead({ pdf_settings: { letterhead: { mode: 'composed', name: 'Example' } } })
    expect(headerOnly).toMatchObject({ hasHeader: true, hasFooter: false, marginTop: COMPOSED_HEADER_MARGIN_MM, marginBottom: PDF_PAGE_PADDING_MM })

    const footerOnly = pdfLetterhead({ pdf_settings: { letterhead: { mode: 'composed', logo: false, contact: 'office@example.test' } } })
    expect(footerOnly).toMatchObject({ hasHeader: false, hasFooter: true, marginTop: PDF_PAGE_PADDING_MM, marginBottom: COMPOSED_FOOTER_MARGIN_MM })
  })

  it('uses the form logo only when the letterhead asks for it and there is one', () => {
    const form = { pdf_settings: { letterhead: { mode: 'composed' } } }
    expect(pdfLetterhead(form)).toBeNull()
    expect(pdfLetterhead(form, { logo: 'https://cdn.example.test/logo.png' })).toMatchObject({ logo: 'https://cdn.example.test/logo.png', hasHeader: true })

    const noLogo = { pdf_settings: { letterhead: { mode: 'composed', logo: false, name: 'Example' } } }
    expect(pdfLetterhead(noLogo, { logo: 'https://cdn.example.test/logo.png' })).toMatchObject({ logo: '', name: 'Example' })
  })

  it('prints nothing for a missing or broken letterhead', () => {
    expect(pdfLetterhead({})).toBeNull()
    expect(pdfLetterhead({ pdf_settings: { letterhead: { mode: 'artwork', image: 'javascript:alert(1)' } } })).toBeNull()
    expect(pdfLetterhead(null)).toBeNull()
  })
})

describe('letterheadText', () => {
  it('keeps a mixed Hebrew and Latin line intact', () => {
    expect(letterheadText('  טל׳ 03-0000000 ·  office@example.test ', 240)).toBe('טל׳ 03-0000000 · office@example.test')
  })
})

describe('letterheadContentRatio', () => {
  it('is the share of a plain page the content keeps', () => {
    expect(letterheadContentRatio(null)).toBe(1)
    const ratio = letterheadContentRatio(pdfLetterhead({ pdf_settings: { letterhead: artwork } }))
    expect(ratio).toBeCloseTo((297 - 44 - 30) / (297 - 36), 5)
  })

  it('never lets a letterhead squeeze a page to nothing', () => {
    expect(letterheadContentRatio({ marginTop: 90, marginBottom: 90 })).toBeCloseTo((297 - 180) / 261, 5)
    expect(letterheadContentRatio({ marginTop: 150, marginBottom: 150 })).toBe(0.4)
  })
})

describe('pdfPageSurfaceStyle', () => {
  it('sets the margins and the full-sheet artwork', () => {
    const style = pdfPageSurfaceStyle(pdfLetterhead({ pdf_settings: { letterhead: artwork } }), null, cssUrl)
    expect(style).toContain('--pdf-page-padding-top:44mm')
    expect(style).toContain('--pdf-page-padding-bottom:30mm')
    expect(style).toContain('--pdf-page-padding-inline:20mm')
    expect(style).toContain('background-image:url("https://cdn.example.test/paper.png")')
    expect(style).toContain('background-size:210mm 297mm')
  })

  it('lets the letterhead be the paper when there is one', () => {
    const paper = { color: '#f0f4f8', image: null }
    const composed = pdfLetterhead({ pdf_settings: { letterhead: { mode: 'composed', name: 'Example' } } })
    expect(pdfPageSurfaceStyle(composed, paper, cssUrl)).not.toContain('background')
    expect(pdfPageSurfaceStyle(null, paper, cssUrl)).toBe('background-color:#f0f4f8')
    expect(pdfPageSurfaceStyle(null, null, cssUrl)).toBe('')
  })

  it('cannot be broken out of by a quote in the URL', () => {
    const style = pdfPageSurfaceStyle({ mode: 'artwork', image: 'https://cdn.example.test/a".png', marginTop: 20, marginBottom: 20, marginSide: 18 }, null, cssUrl)
    expect(style).toContain('url("https://cdn.example.test/a\\".png")')
  })
})

/** A 1px-per-millimetre A4 sheet to draw synthetic letterheads on. */
function sheet(paper: [number, number, number] = [255, 255, 255]) {
  const width = 210
  const height = 297
  const data = new Uint8ClampedArray(width * height * 4)
  for (let i = 0; i < data.length; i += 4) {
    data[i] = paper[0]
    data[i + 1] = paper[1]
    data[i + 2] = paper[2]
    data[i + 3] = 255
  }
  const fill = (x0: number, y0: number, x1: number, y1: number, rgb: [number, number, number]) => {
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const i = (y * width + x) * 4
        data[i] = rgb[0]
        data[i + 1] = rgb[1]
        data[i + 2] = rgb[2]
      }
    }
  }
  return { imageData: { data, width, height }, fill }
}

describe('detectLetterheadMargins', () => {
  it('finds the header and footer and keeps clear of them', () => {
    const { imageData, fill } = sheet()
    fill(20, 8, 120, 22, [15, 60, 120]) // logo and name
    fill(20, 26, 190, 27, [15, 60, 120]) // a rule under them
    fill(20, 282, 190, 288, [90, 90, 90]) // contact line

    const result = detectLetterheadMargins(imageData)
    expect(result.bands.top).toBe(27)
    expect(result.bands.bottom).toBe(15)
    expect(result.margin_top).toBe(27 + 6)
    expect(result.margin_bottom).toBe(15 + 6)
    expect(result.margin_side).toBe(PDF_PAGE_PADDING_MM)
  })

  it('does not take a seal in the middle of the sheet for a band', () => {
    const { imageData, fill } = sheet()
    fill(70, 100, 140, 200, [180, 30, 30])
    expect(detectLetterheadMargins(imageData).bands).toEqual({ top: 0, bottom: 0, left: 0, right: 0 })
  })

  it('does not stretch the header down to a watermark', () => {
    const { imageData, fill } = sheet()
    fill(20, 10, 190, 30, [15, 60, 120])
    fill(60, 120, 150, 170, [200, 200, 200]) // a faint seal in the middle

    const result = detectLetterheadMargins(imageData)
    expect(result.bands.top).toBe(30)
    expect(result.margin_top).toBe(36)
  })

  it('reads a tinted paper as paper', () => {
    const { imageData, fill } = sheet([250, 244, 228])
    fill(30, 12, 180, 24, [120, 40, 40])

    const result = detectLetterheadMargins(imageData)
    expect(result.bands.top).toBe(24)
    expect(result.bands.bottom).toBe(0)
    expect(result.margin_bottom).toBe(PDF_PAGE_PADDING_MM)
  })

  it('finds a side band running down the page', () => {
    const { imageData, fill } = sheet()
    fill(0, 0, 210, 20, [15, 60, 120])
    fill(196, 20, 210, 297, [15, 60, 120])

    const result = detectLetterheadMargins(imageData)
    expect(result.bands.right).toBe(14)
    expect(result.bands.top).toBe(20)
    expect(result.bands.bottom).toBe(0)
    expect(result.margin_side).toBe(14 + 6)
  })

  it('keeps a rule standing clear of the footer text inside the footer', () => {
    const { imageData, fill } = sheet()
    fill(0, 0, 210, 38, [15, 76, 129]) // a full-bleed header
    fill(0, 274, 210, 276, [242, 183, 5]) // a rule across the sheet
    fill(60, 284, 150, 289, [15, 76, 129]) // contact line, 8mm below the rule

    const result = detectLetterheadMargins(imageData)
    expect(result.bands.bottom).toBe(297 - 274)
    expect(result.margin_bottom).toBe(297 - 274 + 6)
    // A line across the sheet is not a band down either side of it.
    expect(result.bands.left).toBe(0)
    expect(result.bands.right).toBe(0)
    expect(result.margin_side).toBe(PDF_PAGE_PADDING_MM)
  })

  it('falls back to safe margins without pixels', () => {
    expect(detectLetterheadMargins(null)).toMatchObject({ margin_top: 40, margin_bottom: 30, margin_side: 18 })
  })

  it('reads a blank sheet as no letterhead at all', () => {
    const { imageData } = sheet()
    expect(detectLetterheadMargins(imageData)).toMatchObject({
      margin_top: PDF_PAGE_PADDING_MM,
      margin_bottom: PDF_PAGE_PADDING_MM,
      margin_side: PDF_PAGE_PADDING_MM,
    })
  })
})
