import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  PAGE_BACKGROUND_GRADIENTS,
  PAGE_BACKGROUND_SWATCHES,
  PDF_PAPER_MIN_LUMINANCE,
  PDF_PAPER_TINT,
  averageColor,
  contrastRatio,
  cssUrl,
  mixHex,
  normalizePageBackground,
  pageBackgroundDarkVeil,
  pageBackgroundImageAttrs,
  pageBackgroundLayerStyle,
  pageBackgroundLegibility,
  pageBackgroundNoticeSurface,
  pageBackgroundOverlayColor,
  pageBackgroundTone,
  pdfPaperFromBackground,
  relativeLuminance,
  toFiniteNumber,
} from '../../lib/forms/page-background.js'

const photo = {
  type: 'image',
  image: 'https://cdn.example.test/bg.jpg',
  image_small: 'https://cdn.example.test/bg-small.jpg',
  color: '#2f3e46',
  focal_point: { x: 30, y: 70 },
  brightness: -20,
  overlay: 30,
}

describe('the curated backgrounds', () => {
  it('are all valid backgrounds', () => {
    for (const color of PAGE_BACKGROUND_SWATCHES) {
      expect(normalizePageBackground({ type: 'color', color })).not.toBeNull()
    }
    for (const { from, to, angle } of PAGE_BACKGROUND_GRADIENTS) {
      expect(normalizePageBackground({ type: 'gradient', from, to, angle })).not.toBeNull()
    }
  })

  it('say which way text should lean', () => {
    expect(pageBackgroundTone({ type: 'color', color: '#F5F5F4' })).toBe('light')
    expect(pageBackgroundTone({ type: 'color', color: '#1E3A8A' })).toBe('dark')
    const ocean = PAGE_BACKGROUND_GRADIENTS.find(g => g.id === 'ocean')!
    expect(pageBackgroundTone({ type: 'gradient', ...ocean })).toBe('dark')
  })
})

describe('pageBackgroundLegibility', () => {
  it('flags a background the white card would vanish into', () => {
    expect(pageBackgroundLegibility({ type: 'color', color: '#ffffff' })!.cardBlends).toBe(true)
    expect(pageBackgroundLegibility({ type: 'color', color: '#1E293B' })!.cardBlends).toBe(false)
  })

  it('reads a photo through its brightness and overlay', () => {
    const plain = pageBackgroundLegibility({ ...photo, color: '#d0d0d0', brightness: 0, overlay: 0 })!
    const veiled = pageBackgroundLegibility({ ...photo, color: '#d0d0d0', brightness: 0, overlay: 70 })!
    expect(plain.tone).toBe('light')
    expect(veiled.tone).toBe('dark')
    expect(veiled.cardContrast).toBeGreaterThan(plain.cardContrast)
  })

  it('judges dark mode against the dark card, under the dark veil', () => {
    const legibility = pageBackgroundLegibility({ type: 'color', color: '#FEF3C7' }, { dark: true })!
    expect(legibility.tone).toBe('dark')
    expect(legibility.cardContrast).toBeGreaterThan(1)
  })
})

describe('pageBackgroundDarkVeil', () => {
  it('brings a pastel page down to a dark page, not a flat grey', () => {
    const background = { type: 'gradient', from: '#FDF2E9', to: '#E8F0FE', angle: 160 }
    const veil = pageBackgroundDarkVeil(background)
    expect(veil).toBeGreaterThan(0.8)
    expect(veil).toBeLessThanOrEqual(0.9)
    // The card stays the lighter surface, the way it is on Formy's own dark page.
    expect(contrastRatio(mixHex('#F3F1F4', '#000000', veil), '#2e2e2e')).toBeGreaterThan(1.12)
    expect(pageBackgroundLegibility(background, { dark: true })!.cardBlends).toBe(false)
  })

  it('leaves a page that is already dark alone', () => {
    expect(pageBackgroundDarkVeil({ type: 'color', color: '#0F172A' })).toBe(0)
    const ocean = PAGE_BACKGROUND_GRADIENTS.find(g => g.id === 'ocean')!
    expect(pageBackgroundDarkVeil({ type: 'gradient', ...ocean })).toBe(0)
  })

  it('dims a photo less than a flat colour of the same brightness', () => {
    const flat = pageBackgroundDarkVeil({ type: 'color', color: '#d0d0d0' })
    const picture = pageBackgroundDarkVeil({ ...photo, color: '#d0d0d0', brightness: 0, overlay: 0 })
    expect(picture).toBeGreaterThan(0)
    expect(picture).toBeLessThan(flat)
  })

  it('is nothing without a background', () => {
    expect(pageBackgroundDarkVeil(null)).toBe(0)
  })

  it('has nothing to say without a background', () => {
    expect(pageBackgroundLegibility(null)).toBeNull()
  })
})

describe('rendering a background', () => {
  it('paints a gradient over its own midpoint colour', () => {
    expect(pageBackgroundLayerStyle({ type: 'gradient', from: '#000000', to: '#ffffff', angle: 90 })).toEqual({
      backgroundColor: '#808080',
      backgroundImage: 'linear-gradient(90deg, #000000, #ffffff)',
    })
  })

  it('paints a photo\'s average colour until the photo arrives', () => {
    expect(pageBackgroundLayerStyle(photo)).toEqual({ backgroundColor: '#2f3e46' })
  })

  it('offers both renditions of an uploaded photo', () => {
    expect(pageBackgroundImageAttrs(photo)).toEqual({
      src: 'https://cdn.example.test/bg-small.jpg',
      srcset: 'https://cdn.example.test/bg-small.jpg 1080w, https://cdn.example.test/bg.jpg 2560w',
      sizes: '(max-width: 768px) 60vw, 100vw',
      style: { objectPosition: '30% 70%', filter: 'brightness(0.8)' },
    })
    const single = pageBackgroundImageAttrs({ type: 'image', image: 'https://cdn.example.test/bg.jpg' })!
    expect(single.src).toBe('https://cdn.example.test/bg.jpg')
    expect(single).not.toHaveProperty('srcset')
    expect(pageBackgroundImageAttrs({ type: 'color', color: '#ffffff' })).toBeNull()
  })

  it('veils a photo only when asked to', () => {
    expect(pageBackgroundOverlayColor(photo)).toBe('rgba(0, 0, 0, 0.30)')
    expect(pageBackgroundOverlayColor({ ...photo, overlay: 0 })).toBeNull()
  })

  it('quotes a URL for CSS', () => {
    expect(cssUrl('https://cdn.example.test/a\\b".png')).toBe('url("https://cdn.example.test/a\\\\b\\".png")')
  })
})

describe('pdfPaperFromBackground', () => {
  it('prints a colour as a light tint of itself', () => {
    const paper = pdfPaperFromBackground({ type: 'color', color: '#1E3A8A' })!
    expect(paper.image).toBeNull()
    // Black text stays comfortably readable on the tint.
    expect(contrastRatio(paper.color, '#000000')).toBeGreaterThan(14)
  })

  it('prints a gradient as a tinted gradient', () => {
    const paper = pdfPaperFromBackground({ type: 'gradient', from: '#0F172A', to: '#1E3A8A', angle: 160 })!
    expect(paper.image).toMatch(/^linear-gradient\(160deg, #[0-9a-f]{6}, #[0-9a-f]{6}\)$/)
  })

  it('prints a pale page as it looks, and a mid tone as light as legibility allows', () => {
    expect(pdfPaperFromBackground({ type: 'color', color: '#FEF3C7' })!.color).toBe('#fef3c7')
    expect(pdfPaperFromBackground({ type: 'gradient', from: '#E0F2FE', to: '#FEF3C7', angle: 135 })!.image)
      .toBe('linear-gradient(135deg, #e0f2fe, #fef3c7)')
    const sky = pdfPaperFromBackground({ type: 'color', color: '#93C5FD' })!.color
    expect(relativeLuminance(sky)).toBeGreaterThanOrEqual(PDF_PAPER_MIN_LUMINANCE - 0.01)
    expect(relativeLuminance(sky)).toBeLessThan(relativeLuminance(mixHex('#ffffff', '#93C5FD', PDF_PAPER_TINT)))
    // A deep colour never prints lighter than its 14% tint, so it still reads as a colour.
    expect(pdfPaperFromBackground({ type: 'color', color: '#1E3A8A' })!.color).toBe(mixHex('#ffffff', '#1E3A8A', PDF_PAPER_TINT))
  })

  it('never prints a photo, only a tint of its average colour', () => {
    const paper = pdfPaperFromBackground(photo)!
    expect(paper.image).toBeNull()
    expect(paper.color).toMatch(/^#[0-9a-f]{6}$/)
    expect(contrastRatio(paper.color, '#000000')).toBeGreaterThan(14)
    expect(pdfPaperFromBackground(null)).toBeNull()
  })
})

describe('averageColor', () => {
  it('averages opaque pixels and reads transparency as white paper', () => {
    const data = new Uint8ClampedArray([
      0, 0, 0, 255,
      255, 255, 255, 255,
      0, 0, 0, 0,
    ])
    expect(averageColor({ data })).toBe('#808080')
    expect(averageColor({ data: new Uint8ClampedArray(0) })).toBe('#d4d4d4')
  })
})

describe('toFiniteNumber', () => {
  it('reads numbers and plain decimal strings only', () => {
    expect(toFiniteNumber(4, 0)).toBe(4)
    expect(toFiniteNumber(' 4.5 ', 0)).toBe(4.5)
    expect(toFiniteNumber('1e2', 0)).toBe(100)
    expect(toFiniteNumber('0x10', 7)).toBe(7)
    expect(toFiniteNumber([], 7)).toBe(7)
    expect(toFiniteNumber(' ', 7)).toBe(7)
    expect(toFiniteNumber(true, 7)).toBe(7)
    expect(toFiniteNumber(Number.NaN, 7)).toBe(7)
    expect(toFiniteNumber('1e999', 7)).toBe(7)
  })
})

describe('pageBackgroundNoticeSurface', () => {
  it('leaves the notices as they are on Formy\'s own page', () => {
    expect(pageBackgroundNoticeSurface(null)).toBe('')
    expect(pageBackgroundNoticeSurface({ type: 'color', color: 'not a colour' })).toBe('')
  })

  it('puts them on the card\'s surface over a painted page, in both modes', () => {
    const surface = pageBackgroundNoticeSurface({ type: 'color', color: '#1E293B' })
    expect(surface).toContain('bg-white/95')
    expect(surface).toContain('dark:bg-notion-dark-light/95')
    expect(surface).toContain('ring-neutral-950/5')
    expect(pageBackgroundNoticeSurface(photo)).toContain('bg-white/95')
  })

  it('firms up the edge on a nearly white page, as the card does', () => {
    expect(pageBackgroundNoticeSurface({ type: 'color', color: '#ffffff' })).toContain('ring-neutral-950/15')
  })

  it('treats a focused form\'s cover photo as its background', () => {
    expect(pageBackgroundNoticeSurface(null, { cover: true })).toContain('bg-white/95')
  })

  it('is what both renderers put under their notices', () => {
    for (const file of ['OpenForm.vue', 'OpenFormFocused.vue']) {
      const source = readFileSync(resolve(__dirname, '../../components/open/forms', file), 'utf8')
      expect(source).toContain('pageBackgroundNoticeSurface(')
      expect(source).toMatch(/:class="noticesSurfaceClass"[\s\S]{0,120}<slot name="notices" \/>/)
    }
  })
})
