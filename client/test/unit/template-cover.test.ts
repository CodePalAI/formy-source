import { describe, expect, it } from 'vitest'
import {
  applyTemplateCover,
  coverImageUrl,
  isTemplateCover,
  isTemplateCoverVersion,
  TEMPLATE_COVER_FALLBACK_IMAGE_URL,
  TEMPLATE_COVER_HERO_SIZES,
  TEMPLATE_COVER_IMAGE_SIZE,
  TEMPLATE_COVER_KEYS,
  TEMPLATE_COVER_VARIANTS,
  templateCoverBasenames,
  templateCoverOgImage,
  templateCoverPicture,
} from '~/lib/templates/template-cover.js'
import { templateCoverVersion } from '~/lib/templates/template-cover-index.js'
import { DEFAULT_TEMPLATE_MEDIA_BASE_URL, isTemplateMediaBasename } from '~/lib/templates/template-media.js'
import { usableTemplateCover, validateTemplateCover } from '~/lib/templates/template-page-validation.js'

// A template's cover (client/data/templates/covers/<slug>.json, CONTRACT §4).
// Every slug here is a fixture.

const SLUG = 'synthetic-template-with-cover'
const VERSION = 'c0ffee12'
const BASE = 'https://assets.formy.example/media/templates/'
const ALT = 'אישה מחייכת מחזיקה טלפון ליד שולחן עבודה מואר בשמש של בוקר'
const BYTES = { avif: 81000, webp: 120000, jpg: 180000, avif640: 28000, webp640: 41000, jpg640: 66000, og: 190000 }
const coverFile = (extra: Record<string, unknown> = {}) => ({ schema: 1, slug: SLUG, version: VERSION, alt: ALT, bytes: { ...BYTES }, ...extra })
const errorsOf = (data: unknown) => validateTemplateCover(data, { slug: SLUG }).errors
const warningsOf = (data: unknown) => validateTemplateCover(data, { slug: SLUG }).warnings

describe('the cover files', () => {
  it('are named and sized as the contract lists them', () => {
    expect(templateCoverBasenames(SLUG, VERSION)).toEqual({
      avif: `${SLUG}-cover.${VERSION}.avif`,
      webp: `${SLUG}-cover.${VERSION}.webp`,
      jpg: `${SLUG}-cover.${VERSION}.jpg`,
      avif640: `${SLUG}-cover-640.${VERSION}.avif`,
      webp640: `${SLUG}-cover-640.${VERSION}.webp`,
      jpg640: `${SLUG}-cover-640.${VERSION}.jpg`,
      og: `${SLUG}-og.${VERSION}.jpg`,
    })
    for (const name of Object.values(templateCoverBasenames(SLUG, VERSION))) expect(isTemplateMediaBasename(name), name).toBe(true)

    // Budgets in bytes (KB = 1000), and the hard og:image limit.
    expect(TEMPLATE_COVER_VARIANTS.map(({ key, width, height, budget }) => [key, width, height, budget])).toEqual([
      ['avif', 1280, 720, 100_000],
      ['webp', 1280, 720, 150_000],
      ['jpg', 1280, 720, 220_000],
      ['avif640', 640, 360, 35_000],
      ['webp640', 640, 360, 50_000],
      ['jpg640', 640, 360, 80_000],
      ['og', 1200, 630, 250_000],
    ])
    expect(TEMPLATE_COVER_VARIANTS.filter(variant => 'limit' in variant).map(variant => [variant.key, variant.limit])).toEqual([['og', 300_000]])
    expect(TEMPLATE_COVER_KEYS).toEqual(Object.keys(BYTES))
    expect(TEMPLATE_COVER_IMAGE_SIZE).toEqual({ width: 1280, height: 720 })
  })

  it('take only a version of 8 lowercase hex characters', () => {
    expect(isTemplateCoverVersion(VERSION)).toBe(true)
    for (const version of ['C0FFEE12', 'c0ffee1', 'c0ffee123', 'g0ffee12', '', null, 12345678]) {
      expect(isTemplateCoverVersion(version), String(version)).toBe(false)
    }
  })
})

describe('a cover picture', () => {
  it('offers AVIF, then WebP, at 640w and 1280w, and the JPG to every other browser', () => {
    const picture = templateCoverPicture(SLUG, VERSION, { baseUrl: BASE })
    const url = (name: string) => `${BASE}${SLUG}-${name}.${VERSION}`
    expect(picture).toMatchObject({
      sources: [
        { type: 'image/avif', srcset: `${url('cover-640')}.avif 640w, ${url('cover')}.avif 1280w` },
        { type: 'image/webp', srcset: `${url('cover-640')}.webp 640w, ${url('cover')}.webp 1280w` },
      ],
      src: `${url('cover')}.jpg`,
      srcset: `${url('cover-640')}.jpg 640w, ${url('cover')}.jpg 1280w`,
      width: 1280,
      height: 720,
    })
  })

  it('gives every source and the image the sizes it is drawn at', () => {
    const picture = templateCoverPicture(SLUG, VERSION, { baseUrl: BASE }, { sizes: TEMPLATE_COVER_HERO_SIZES })!
    expect(picture.sizes).toBe(TEMPLATE_COVER_HERO_SIZES)
    for (const source of picture.sources) expect(source.sizes).toBe(TEMPLATE_COVER_HERO_SIZES)
  })

  it('preloads exactly what its AVIF source offers, so the browser reuses the preload', () => {
    const picture = templateCoverPicture(SLUG, VERSION, { baseUrl: BASE }, { sizes: TEMPLATE_COVER_HERO_SIZES })!
    expect(picture.preload).toEqual({
      href: `${BASE}${SLUG}-cover.${VERSION}.avif`,
      imagesrcset: picture.sources[0].srcset,
      imagesizes: picture.sizes,
      type: 'image/avif',
    })
  })

  it('loads from the public folder, through the CDN when there is one, without a media base', () => {
    expect(templateCoverPicture(SLUG, VERSION, { baseUrl: '' })!.src).toBe(`/video/templates/${SLUG}-cover.${VERSION}.jpg`)
    expect(templateCoverPicture(SLUG, VERSION, { baseUrl: '', cdnURL: 'https://cdn.formy.example' })!.src)
      .toBe(`https://cdn.formy.example/video/templates/${SLUG}-cover.${VERSION}.jpg`)
  })

  it('is not drawn without a usable version or slug', () => {
    expect(templateCoverPicture(SLUG, null, { baseUrl: BASE })).toBeNull()
    expect(templateCoverPicture(SLUG, 'C0FFEE12', { baseUrl: BASE })).toBeNull()
    expect(templateCoverPicture('../escape', VERSION, { baseUrl: BASE })).toBeNull()
    expect(templateCoverPicture(undefined, VERSION, { baseUrl: BASE })).toBeNull()
  })
})

describe('the share image', () => {
  it('is the 1200×630 crop', () => {
    expect(templateCoverOgImage(SLUG, VERSION, { baseUrl: BASE })).toEqual({
      url: `${BASE}${SLUG}-og.${VERSION}.jpg`, width: 1200, height: 630, type: 'image/jpeg',
    })
    expect(templateCoverOgImage(SLUG, VERSION, { baseUrl: '' })!.url).toBe(`/video/templates/${SLUG}-og.${VERSION}.jpg`)
    expect(templateCoverOgImage(SLUG, 'nope', { baseUrl: BASE })).toBeNull()
  })
})

describe('a template with a cover', () => {
  const template = { slug: SLUG, name: 'Synthetic', image_url: 'https://images.example/stock.jpg', cover_image_url: null }

  it('has the cover\'s 1280 JPG as its image, and nothing else changed', () => {
    const covered = applyTemplateCover(template, { slug: SLUG, version: VERSION, alt: ALT }, { baseUrl: BASE })
    expect(covered).toEqual({ ...template, image_url: `${BASE}${SLUG}-cover.${VERSION}.jpg` })
    expect(template.image_url).toBe('https://images.example/stock.jpg')
  })

  it('is the template itself without a cover', () => {
    expect(applyTemplateCover(template, null, { baseUrl: BASE })).toBe(template)
    expect(applyTemplateCover(template, { slug: SLUG, version: 'bad', alt: ALT }, { baseUrl: BASE })).toBe(template)
    expect(applyTemplateCover(null, { slug: SLUG, version: VERSION, alt: ALT }, { baseUrl: BASE })).toBeNull()
  })
})

describe('the image of an owned template', () => {
  it('is its cover\'s JPG at the media base, or Formy\'s neutral preview without one', () => {
    expect(coverImageUrl(SLUG, coverFile())).toBe(`${DEFAULT_TEMPLATE_MEDIA_BASE_URL}${SLUG}-cover.${VERSION}.jpg`)
    expect(coverImageUrl(SLUG, coverFile(), { baseUrl: BASE })).toBe(`${BASE}${SLUG}-cover.${VERSION}.jpg`)
    expect(coverImageUrl(SLUG, null)).toBe(TEMPLATE_COVER_FALLBACK_IMAGE_URL)
    expect(coverImageUrl(SLUG, coverFile({ slug: 'another-template' }))).toBe(TEMPLATE_COVER_FALLBACK_IMAGE_URL)
    expect(isTemplateCover(coverFile(), SLUG)).toBe(true)
    expect(isTemplateCover(coverFile({ schema: 2 }), SLUG)).toBe(false)
  })
})

describe('the card index', () => {
  it('knows no cover for a template without a cover file', () => {
    expect(templateCoverVersion(SLUG)).toBeNull()
    expect(templateCoverVersion('')).toBeNull()
    expect(templateCoverVersion(undefined)).toBeNull()
  })
})

describe('a cover data file', () => {
  it('passes as the build script writes it, and renders as its version and alt', () => {
    expect(validateTemplateCover(coverFile(), { slug: SLUG })).toEqual({ errors: [], warnings: [] })
    expect(usableTemplateCover(coverFile({ alt: `  ${ALT} ` }), { slug: SLUG })).toEqual({ slug: SLUG, version: VERSION, alt: ALT })
  })

  it('names its template, schema and version exactly', () => {
    expect(errorsOf([])).toEqual(['the file must hold one JSON object'])
    expect(errorsOf(coverFile({ schema: 2 }))).toEqual(['schema must be 1'])
    expect(errorsOf(coverFile({ slug: 'another-template' }))).toEqual(['slug "another-template" does not match the file name "synthetic-template-with-cover.json"'])
    expect(errorsOf(coverFile({ slug: 'Synthetic' }))).toEqual(['slug must be a lowercase template slug'])
    expect(errorsOf(coverFile({ version: 'C0FFEE12' }))).toEqual(['version must be 8 lowercase hex characters'])
    expect(usableTemplateCover(coverFile({ version: 'c0ffee1' }), { slug: SLUG })).toBeNull()
  })

  it('describes in one line of Hebrew what the cover shows', () => {
    expect(errorsOf(coverFile({ alt: undefined }))).toEqual(['alt must describe in Hebrew what the cover shows'])
    expect(errorsOf(coverFile({ alt: 'אישה עם טלפון' }))).toEqual(['alt is 13 characters; it must be 30-120'])
    expect(errorsOf(coverFile({ alt: `${ALT} ${ALT} ${ALT}` }))).toEqual(['alt is 176 characters; it must be 30-120'])
    expect(errorsOf(coverFile({ alt: ALT.replace('ליד', 'ליד\n') }))).toEqual(['alt must be one line'])
    expect(errorsOf(coverFile({ alt: `${ALT} <b>` }))).toEqual(['alt must be plain text'])
    expect(errorsOf(coverFile({ alt: `${ALT} https://formy.co.il` }))).toContain('alt must not hold a URL')
    expect(errorsOf(coverFile({ alt: 'A smiling woman holds a phone next to a sunny desk in the morning' }))).toEqual(['alt must be written in Hebrew'])
    for (const opener of ['תמונה של', 'תמונת', 'צילום של', 'איור של', 'Photo of']) {
      expect(errorsOf(coverFile({ alt: `${opener} ${ALT}` })), opener)
        .toContain('alt must say what is visible, not open with "תמונה של" or the like')
    }
    // A word that only starts like one of them is fine.
    expect(errorsOf(coverFile({ alt: `צילומי רנטגן מונחים על ${ALT}` }))).toEqual([])
  })

  it('warns when the alt names the template or the brand, or the file carries an unknown key', () => {
    expect(warningsOf(coverFile({ alt: `${ALT} עם תבנית` }))).toEqual(['alt names the template or the brand; describe what the picture shows'])
    expect(warningsOf(coverFile({ provenance: 'work/x' }))).toEqual(['unknown key "provenance" is ignored'])
    expect(errorsOf(coverFile({ provenance: 'work/x' }))).toEqual([])
  })

  it('records the size of each of its seven files', () => {
    expect(errorsOf(coverFile({ bytes: undefined }))).toEqual(['bytes must list avif, webp, jpg, avif640, webp640, jpg640, og'])
    const { og, ...withoutOg } = BYTES
    expect(errorsOf(coverFile({ bytes: withoutOg }))).toEqual(['bytes.og must be a positive whole number of bytes'])
    expect(og).toBeGreaterThan(0)
    expect(errorsOf(coverFile({ bytes: { ...BYTES, jpg: 1.5 } }))).toEqual(['bytes.jpg must be a positive whole number of bytes'])
    expect(errorsOf(coverFile({ bytes: { ...BYTES, png: 10 } }))).toEqual(['bytes has an unknown file "png"'])
  })

  it('warns over a budget, and fails only an og:image link previews drop', () => {
    expect(validateTemplateCover(coverFile({ bytes: { ...BYTES, avif: 100_001 } }), { slug: SLUG }))
      .toEqual({ errors: [], warnings: ['bytes.avif is 100001 bytes, over its 100000-byte budget'] })
    expect(validateTemplateCover(coverFile({ bytes: { ...BYTES, og: 260_000 } }), { slug: SLUG }))
      .toEqual({ errors: [], warnings: ['bytes.og is 260000 bytes, over its 250000-byte budget'] })
    expect(errorsOf(coverFile({ bytes: { ...BYTES, og: 300_001 } })))
      .toEqual(['bytes.og is 300001 bytes, over the 300000-byte limit link previews accept'])
  })
})
