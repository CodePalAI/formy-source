import { describe, expect, it } from 'vitest'
import vectors from '../fixtures/workspace-brand-vectors.json'
import {
  applyWorkspaceBrand,
  brandOptOut,
  brandPropertySource,
  followWorkspaceBrand,
  noteBrandChoice,
  normalizeWorkspaceBrand,
  startOnWorkspaceBrand,
} from '../../lib/forms/workspace-brand.js'
import { normalizePageBackground } from '../../lib/forms/page-background.js'
import { normalizeLetterhead } from '../../lib/forms/letterhead.js'

/**
 * The editor previews a form through this resolver, and the API resolves the
 * same brand for respondents and for the PDF. Both read one fixture
 * (`api/tests/Unit/Forms/FormBrandParityTest.php` is the other half), so what
 * an author sees while editing is what is served and printed.
 */

type Named = { name: string, input: unknown, expected: unknown }
type ApplyCase = {
  name: string
  form: Record<string, any>
  brand: Record<string, any> | null
  letterhead_allowed: boolean
  expected: Record<string, unknown>
}

describe('brand normalizers (shared with the API)', () => {
  it.each(vectors.normalize_page_background as Named[])('page background: $name', ({ input, expected }) => {
    expect(normalizePageBackground(input)).toEqual(expected)
  })

  it.each(vectors.normalize_letterhead as Named[])('letterhead: $name', ({ input, expected }) => {
    expect(normalizeLetterhead(input)).toEqual(expected)
  })

  it.each(vectors.normalize_brand as Named[])('brand: $name', ({ input, expected }) => {
    expect(normalizeWorkspaceBrand(input)).toEqual(expected)
  })
})

describe('applyWorkspaceBrand (shared with the API)', () => {
  it.each(vectors.apply as ApplyCase[])('$name', ({ form, brand, letterhead_allowed, expected }) => {
    const before = JSON.stringify(form)
    const out = applyWorkspaceBrand(form, brand, { letterheadAllowed: letterhead_allowed })

    expect({
      color: out.color ?? null,
      font_family: out.font_family ?? null,
      logo_picture: out.logo_picture ?? null,
      page_background: out.settings?.page_background ?? null,
      letterhead: out.pdf_settings?.letterhead ?? null,
    }).toEqual(expected)
    // The editor's draft is never written to.
    expect(JSON.stringify(form)).toBe(before)
  })

  it('returns the same object when there is nothing to apply', () => {
    const form = { color: '#ff0000', settings: {}, pdf_settings: {} }
    expect(applyWorkspaceBrand(form, null)).toBe(form)
  })

  it('keeps other pdf settings when it removes a letterhead', () => {
    const form = { pdf_settings: { enabled: true, letterhead: { mode: 'composed', name: 'x' } } }
    expect(applyWorkspaceBrand(form, null, { letterheadAllowed: false }).pdf_settings).toEqual({ enabled: true })
  })
})

describe('a form choosing for or against the brand', () => {
  const brand = { color: '#0f766e', font_family: 'Heebo', logo_picture: 'https://cdn.example.test/logo.png' }

  it('reports where each value comes from', () => {
    const form: Record<string, any> = { color: '#3B82F6', font_family: 'Assistant', logo_picture: null, settings: {} }
    expect(brandPropertySource(form, brand, 'color')).toBe('workspace')
    expect(brandPropertySource(form, brand, 'font_family')).toBe('form')
    expect(brandPropertySource(form, brand, 'page_background')).toBe('default')
    expect(brandPropertySource(form, null, 'color')).toBe('default')
  })

  it('opts out when the author picks Formy\'s default over the brand', () => {
    const form: Record<string, any> = { color: '#3B82F6', settings: {} }
    noteBrandChoice(form, brand, 'color')
    expect(brandOptOut(form)).toEqual(['color'])
    expect(brandPropertySource(form, brand, 'color')).toBe('form')
    expect(applyWorkspaceBrand(form, brand).color).toBe('#3B82F6')
  })

  it('needs no opt-out for a value of its own', () => {
    const form: Record<string, any> = { color: '#ff0000', settings: { brand_opt_out: ['color'] } }
    noteBrandChoice(form, brand, 'color')
    expect(brandOptOut(form)).toEqual([])
    expect(form.settings.brand_opt_out).toBeUndefined()
  })

  it('goes back to the brand', () => {
    const form: Record<string, any> = {
      color: '#ff0000',
      font_family: 'Assistant',
      logo_picture: 'https://cdn.example.test/own.png',
      settings: { brand_opt_out: ['logo'], page_background: { type: 'color', color: '#000000' } },
      pdf_settings: { enabled: true, letterhead: { mode: 'composed', name: 'Own' } },
    }
    for (const property of ['color', 'font_family', 'logo', 'page_background', 'letterhead']) {
      followWorkspaceBrand(form, property)
    }
    expect(form).toEqual({
      color: '#3B82F6',
      font_family: null,
      logo_picture: null,
      settings: {},
      pdf_settings: { enabled: true },
    })
  })

  it('starts a new form on every property the brand sets, and only those', () => {
    const form: Record<string, any> = {
      color: '#22c55e',
      font_family: 'Assistant',
      logo_picture: 'https://cdn.example.test/template.png',
      settings: { brand_opt_out: ['color'] },
    }
    startOnWorkspaceBrand(form, { color: '#0f766e', font_family: 'Heebo' })
    expect(form.color).toBe('#3B82F6')
    expect(form.font_family).toBeNull()
    expect(form.logo_picture).toBe('https://cdn.example.test/template.png')
    expect(brandOptOut(form)).toEqual([])
  })

  it('leaves a new form alone when there is no brand', () => {
    const form = { color: '#22c55e' }
    startOnWorkspaceBrand(form, null)
    expect(form).toEqual({ color: '#22c55e' })
  })
})
