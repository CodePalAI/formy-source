import { describe, it, expect } from 'vitest'
import { normalizeThemeableColors } from '../../lib/forms/normalizeThemeableColors.js'

/**
 * normalizeThemeableColors — strips neutral (black/gray/white) inline `color`
 * styles from author rich text so the text follows the form theme (readable in
 * both light and dark mode), while preserving intentional chromatic colors.
 */

describe('normalizeThemeableColors', () => {
  it('returns falsy/plain input unchanged', () => {
    expect(normalizeThemeableColors(null)).toBe(null)
    expect(normalizeThemeableColors(undefined)).toBe(undefined)
    expect(normalizeThemeableColors('')).toBe('')
    expect(normalizeThemeableColors('<p>no styles here</p>')).toBe('<p>no styles here</p>')
  })

  it('strips a lone rgb(0,0,0) black color and drops the empty style attribute', () => {
    const out = normalizeThemeableColors('<span style="color:rgb(0,0,0);">hi</span>')
    expect(out).toBe('<span>hi</span>')
  })

  it('strips black in rgb(0, 0, 0) form (spaces after commas)', () => {
    const out = normalizeThemeableColors('<span style="color: rgb(0, 0, 0)">hi</span>')
    expect(out).toBe('<span>hi</span>')
  })

  it('strips hex black (#000 and #000000) and named black/white', () => {
    expect(normalizeThemeableColors('<span style="color:#000">x</span>')).toBe('<span>x</span>')
    expect(normalizeThemeableColors('<span style="color:#000000">x</span>')).toBe('<span>x</span>')
    expect(normalizeThemeableColors('<span style="color:black">x</span>')).toBe('<span>x</span>')
    expect(normalizeThemeableColors('<span style="color:white">x</span>')).toBe('<span>x</span>')
  })

  it('strips dark and light grays (near-grayscale)', () => {
    expect(normalizeThemeableColors('<span style="color:#333333">x</span>')).toBe('<span>x</span>')
    expect(normalizeThemeableColors('<span style="color:rgb(51, 51, 51)">x</span>')).toBe('<span>x</span>')
    expect(normalizeThemeableColors('<span style="color:#1a1a1c">x</span>')).toBe('<span>x</span>')
  })

  it('preserves chromatic colors (intentional emphasis)', () => {
    const red = '<span style="color:rgb(220, 38, 38)">alert</span>'
    expect(normalizeThemeableColors(red)).toBe(red)
    const brand = '<span style="color:#1e4fd0">link</span>'
    expect(normalizeThemeableColors(brand)).toBe(brand)
  })

  it('removes only the color declaration, keeping other style properties', () => {
    const out = normalizeThemeableColors(
      '<span style="color:rgb(0,0,0); font-weight:bold; text-align:center">x</span>',
    )
    expect(out).toBe('<span style="font-weight:bold; text-align:center">x</span>')
  })

  it('does not touch background-color', () => {
    const html = '<span style="background-color:#000000">x</span>'
    expect(normalizeThemeableColors(html)).toBe(html)
  })

  it('leaves unparseable color values intact', () => {
    const html = '<span style="color:var(--brand)">x</span>'
    expect(normalizeThemeableColors(html)).toBe(html)
  })

  it('handles multiple styled elements in one string', () => {
    const out = normalizeThemeableColors(
      '<p><span style="color:rgb(0,0,0);">a</span><span style="color:#e11d48">b</span></p>',
    )
    expect(out).toBe('<p><span>a</span><span style="color:#e11d48">b</span></p>')
  })
})
