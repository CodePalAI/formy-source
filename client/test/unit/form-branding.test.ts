import { describe, expect, it } from 'vitest'

import {
  COVER_HEIGHT_PX,
  LOGO_SIZE_PX,
  PDF_COVER_HEIGHT_MM,
  PDF_LOGO_HEIGHT_MM,
  brightnessFilter,
  coverHeightClass,
  coverImageStyle,
  coverMediaImage,
  coverOverlayColor,
  logoAlignClass,
  logoSizeClass,
  normalizeCoverSettings,
  normalizeFocalPoint,
  normalizeLogoSettings,
  pdfCoverFrameStyle,
  pdfCoverOverlayColor,
  pdfLogoStyle,
  styleObjectToString,
} from '~/lib/forms/branding.js'

describe('branding normalization', () => {
  it('treats a missing settings object as the defaults', () => {
    // Every form saved before these controls existed has `cover_settings: null`,
    // and it has to keep rendering exactly as it did.
    expect(normalizeCoverSettings(undefined)).toEqual(normalizeCoverSettings({}))
    expect(normalizeCoverSettings(null)).toEqual({
      focal_point: { x: 50, y: 50 },
      brightness: 0,
      height: 'medium',
      zoom: 100,
      overlay: 0,
    })
    expect(normalizeLogoSettings(undefined)).toEqual({ size: 'medium', align: 'center' })
  })

  it('keeps the pre-settings geometry as the default', () => {
    // These three values are the literals the templates used to hardcode.
    expect(coverHeightClass(null)).toBe('h-56')
    expect(logoSizeClass(null)).toBe('h-20')
    expect(logoAlignClass(null)).toBe('mx-auto')
    expect(COVER_HEIGHT_PX.medium).toBe(224)
    expect(LOGO_SIZE_PX.medium).toBe(80)
    expect(PDF_COVER_HEIGHT_MM.medium).toBe(34)
    expect(PDF_LOGO_HEIGHT_MM.medium).toBe(20)
  })

  it('rejects values outside the allowed set instead of passing them through', () => {
    // A hand-edited API payload must not be able to inject an arbitrary class.
    expect(normalizeCoverSettings({ height: 'h-96' }).height).toBe('medium')
    expect(normalizeLogoSettings({ size: 'huge', align: 'justify' })).toEqual({
      size: 'medium',
      align: 'center',
    })
  })

  it('clamps and rounds numeric settings', () => {
    expect(normalizeFocalPoint({ x: -20, y: 480 })).toEqual({ x: 0, y: 100 })
    expect(normalizeFocalPoint({ x: 'oops', y: null })).toEqual({ x: 50, y: 50 })
    expect(normalizeCoverSettings({ zoom: 9000 }).zoom).toBe(300)
    expect(normalizeCoverSettings({ zoom: 40 }).zoom).toBe(100)
    expect(normalizeCoverSettings({ overlay: 40.6 }).overlay).toBe(41)
    expect(normalizeCoverSettings({ brightness: -500 }).brightness).toBe(-100)
  })

  it('accepts numeric strings, which is what a range input hands back', () => {
    expect(normalizeCoverSettings({ zoom: '150', overlay: '25' })).toMatchObject({
      zoom: 150,
      overlay: 25,
    })
  })
})

describe('cover image style', () => {
  it('positions by focal point and emits no transform at 1x', () => {
    // A zoom of exactly 100 must leave `transform` off entirely: an identity
    // `scale(1)` still creates a containing block and a rasterization layer.
    const style = coverImageStyle({ focal_point: { x: 20, y: 80 }, zoom: 100 })
    expect(style.objectPosition).toBe('20% 80%')
    expect(style.transform).toBeUndefined()
    expect(style.transformOrigin).toBeUndefined()
  })

  it('anchors zoom at the focal point, not the centre', () => {
    // Anchored at the centre, zooming would slide the subject the author just
    // chose back toward the middle of the frame.
    const style = coverImageStyle({ focal_point: { x: 10, y: 90 }, zoom: 180 })
    expect(style.transform).toBe('scale(1.8)')
    expect(style.transformOrigin).toBe('10% 90%')
  })

  it('pairs a brightness lift with a contrast cut, and dims without one', () => {
    expect(brightnessFilter(0)).toBe('brightness(1)')
    expect(brightnessFilter(50)).toBe('contrast(0.5) brightness(1.5)')
    expect(brightnessFilter(-50)).toBe('brightness(0.5)')
  })

  it('returns no overlay colour at zero so the tint node can be skipped', () => {
    expect(coverOverlayColor(0)).toBeNull()
    expect(coverOverlayColor(undefined)).toBeNull()
    expect(coverOverlayColor(40)).toBe('rgba(0, 0, 0, 0.400)')
  })

  it('builds the media image a form hands to BlockMediaLayout', () => {
    expect(
      coverMediaImage({
        cover_picture: 'https://example.test/cover.png',
        cover_settings: { focal_point: { x: 12, y: 34 }, zoom: 140, overlay: 20, brightness: -10 },
      }),
    ).toEqual({
      url: 'https://example.test/cover.png',
      focal_point: { x: 12, y: 34 },
      brightness: -10,
      zoom: 140,
      overlay: 20,
    })
  })
})

describe('logo alignment', () => {
  it('uses logical margins so RTL needs no second code path', () => {
    // `ms-*`/`me-*` resolve against the form direction; `ml-*`/`mr-*` would
    // put a Hebrew form's "start" logo on the wrong side.
    expect(logoAlignClass({ align: 'start' }, 'narrow')).toBe('ms-5 me-auto')
    expect(logoAlignClass({ align: 'end' }, 'narrow')).toBe('ms-auto me-5')
    expect(logoAlignClass({ align: 'start' }, 'wide')).toBe('ms-10 me-auto')
    expect(logoAlignClass({ align: 'end' }, 'wide')).toBe('ms-auto me-10')
  })

  it('falls back to the narrow gutter for an unknown layout', () => {
    expect(logoAlignClass({ align: 'start' }, 'nonsense' as never)).toBe('ms-5 me-auto')
  })
})

describe('pdf branding', () => {
  it('prints a fixed cover frame sized by the chosen height', () => {
    expect(pdfCoverFrameStyle({ height: 'short' })).toEqual({ height: '24mm' })
    expect(pdfCoverFrameStyle(null)).toEqual({ height: '34mm' })
    expect(pdfCoverFrameStyle({ height: 'tall' })).toEqual({ height: '46mm' })
  })

  it('places the printed logo with align-self, which follows the page direction', () => {
    // `.pdf-page__brand` is a centred column flex, so an auto margin cannot
    // move the logo; the cross-axis alignment is what does.
    expect(pdfLogoStyle({ size: 'small', align: 'start' })).toEqual({
      maxHeight: '14mm',
      alignSelf: 'flex-start',
    })
    expect(pdfLogoStyle(null)).toEqual({ maxHeight: '20mm', alignSelf: 'center' })
  })

  it('carries the tint onto paper', () => {
    expect(pdfCoverOverlayColor({ overlay: 50 })).toBe('rgba(0, 0, 0, 0.500)')
    expect(pdfCoverOverlayColor(null)).toBeNull()
  })

  it('serializes style objects for the string renderer', () => {
    expect(styleObjectToString({ objectPosition: '10% 20%', transformOrigin: '1% 2%' }))
      .toBe('object-position:10% 20%;transform-origin:1% 2%')
    expect(styleObjectToString({ height: '34mm', transform: undefined })).toBe('height:34mm')
    expect(styleObjectToString(null)).toBe('')
  })
})
