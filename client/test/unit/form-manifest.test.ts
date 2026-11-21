import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  buildFormManifest,
  FORM_PAGE_BACKGROUND,
  FORMY_MANIFEST_ICONS,
  formCustomFavicon,
  formHomeScreenHead,
  formManifestHref,
  formManifestIcons,
  formManifestName,
  formShortName,
  HOME_SCREEN_HEAD_KEYS,
  isValidFormSlug,
  NAME_MAX,
  parseManifestIconSize,
  sanitizeFormStartPath,
  SHORT_NAME_MAX,
} from '../../lib/forms/form-manifest.js'

const SLUG = 'field-report-1a2b3c'
const BASE = `/forms/${SLUG}`

const hebrewForm = (overrides = {}) => ({
  id: 7,
  slug: SLUG,
  title: 'דוח שטח - ארבל מערכות',
  description: 'דוח ביקור באתר לקוח, ממולא על ידי הטכנאי בסוף כל ביקור',
  language: 'he',
  layout_rtl: true,
  dark_mode: 'light',
  properties: [{ id: 'name', name: 'שם הטכנאי', type: 'text' }],
  ...overrides,
})

const graphemeCount = (text: string) => Array.from(new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(text)).length

describe('sanitizeFormStartPath', () => {
  it('keeps the exact form page with its prefill query', () => {
    const start = `${BASE}?technician=${encodeURIComponent('דורון')}&site=7&auto_submit=true`
    const result = sanitizeFormStartPath(start, SLUG)

    expect(result.startsWith(`${BASE}?`)).toBe(true)
    const params = new URLSearchParams(result.split('?')[1])
    expect(params.get('technician')).toBe('דורון')
    expect(params.get('site')).toBe('7')
    expect(params.get('auto_submit')).toBe('true')
  })

  it('falls back to the plain form path when there is no start', () => {
    expect(sanitizeFormStartPath(null, SLUG)).toBe(BASE)
    expect(sanitizeFormStartPath('', SLUG)).toBe(BASE)
    expect(sanitizeFormStartPath(42 as unknown as string, SLUG)).toBe(BASE)
    expect(sanitizeFormStartPath(BASE, SLUG)).toBe(BASE)
  })

  it.each([
    ['an absolute URL', `https://evil.example${BASE}`],
    ['a protocol-relative URL', `//evil.example${BASE}`],
    ['a backslash host', `/\\evil.example${BASE}`],
    ['a javascript: URL', 'javascript:alert(1)'],
    ['a relative path', `forms/${SLUG}`],
    ['another form', '/forms/someone-else'],
    ['a sub-route of the form', `${BASE}/show`],
    ['a dot-segment escape', `${BASE}/../someone-else`],
    ['an encoded dot-segment escape', `${BASE}/%2e%2e/someone-else`],
    ['a trailing slash variant', `${BASE}/`],
    ['a different case', BASE.toUpperCase()],
    ['a newline', `${BASE}?a=1\nSet-Cookie: x=1`],
    ['a NUL byte', `${BASE}?a=\u0000`],
    ['an oversized start', `${BASE}?q=${'x'.repeat(2100)}`],
  ])('rejects %s', (_label, start) => {
    expect(sanitizeFormStartPath(start, SLUG)).toBe(BASE)
  })

  it('drops the fragment and the response-specific parameters', () => {
    const result = sanitizeFormStartPath(`${BASE}?name=a&submission_id=abc&invite=tok#section`, SLUG)
    expect(result).toBe(`${BASE}?name=a`)
  })

  it('re-encodes the query so markup cannot ride along', () => {
    const result = sanitizeFormStartPath(`${BASE}?x="><script>alert(1)</script>`, SLUG)
    expect(result).not.toMatch(/[<>"]/)
    expect(new URLSearchParams(result.split('?')[1]).get('x')).toBe('"><script>alert(1)</script>')
  })
})

describe('isValidFormSlug', () => {
  it('accepts the slugs Formy generates and rejects anything path-like', () => {
    expect(isValidFormSlug(SLUG)).toBe(true)
    expect(isValidFormSlug('9f2c1e7a-0b6d-4e1f-8a3b-2c4d5e6f7a8b')).toBe(true)
    expect(isValidFormSlug('../etc')).toBe(false)
    expect(isValidFormSlug('a/b')).toBe(false)
    expect(isValidFormSlug('')).toBe(false)
    expect(isValidFormSlug('x'.repeat(201))).toBe(false)
    expect(isValidFormSlug(undefined)).toBe(false)
  })
})

describe('parseManifestIconSize', () => {
  it.each([
    ['192', 192],
    [512, 512],
    [['256'], 256],
    ['144', 144],
    ['143', null],
    ['64', null],
    ['5000', null],
    ['12px', null],
    ['', null],
    [null, null],
  ])('reads %j as %j', (value, expected) => {
    expect(parseManifestIconSize(value)).toBe(expected)
  })
})

describe('formManifestHref', () => {
  it('links the plain manifest for the plain form page', () => {
    expect(formManifestHref({ slug: SLUG, fullPath: BASE })).toBe(`/_manifest/forms/${SLUG}`)
  })

  it('carries a prefilled page through as the start URL', () => {
    const href = formManifestHref({ slug: SLUG, fullPath: `${BASE}?technician=Doron#top` })
    const url = new URL(href, 'https://example.test')

    expect(url.pathname).toBe(`/_manifest/forms/${SLUG}`)
    expect(url.searchParams.get('start')).toBe(`${BASE}?technician=Doron`)
  })

  it('passes a measured favicon size and ignores an unusable one', () => {
    expect(formManifestHref({ slug: SLUG, fullPath: BASE, iconSize: 512 })).toBe(`/_manifest/forms/${SLUG}?icon=512`)
    expect(formManifestHref({ slug: SLUG, fullPath: BASE, iconSize: 32 })).toBe(`/_manifest/forms/${SLUG}`)
  })
})

describe('names', () => {
  it('uses the form title as the name, without bidi or control characters', () => {
    expect(formManifestName({ title: '\u202eדוח\u200f  שטח\n' })).toBe('דוח שטח')
  })

  it('falls back to Formy for an untitled form', () => {
    expect(formManifestName({ title: '   ' })).toBe('Formy')
    expect(formManifestName(null)).toBe('Formy')
  })

  it('caps a very long title', () => {
    const name = formManifestName({ title: 'טופס '.repeat(40) })
    expect(graphemeCount(name)).toBeLessThanOrEqual(NAME_MAX)
    expect(name.endsWith('…')).toBe(true)
  })

  it.each([
    ['a title that fits', 'דוח שטח', 'דוח שטח'],
    ['the lead segment of a dashed title', 'דוח שטח - ארבל מערכות בע"מ', 'דוח שטח'],
    ['the lead segment before a colon', 'ביקור: לקוחות אזור המרכז', 'ביקור'],
    ['whole words of a long title', 'טופס ביקור טכנאי באתר הלקוח', 'טופס ביקור'],
    ['an English title', 'Daily site inspection report', 'Daily site'],
    ['whole words without a dangling preposition', 'דוח ביקור של טכנאי השירות', 'דוח ביקור'],
    ['an English title without a dangling preposition', 'Field log of north yard', 'Field log'],
  ])('shortens %s', (_label, title, expected) => {
    expect(formShortName(title)).toBe(expected)
  })

  it('cuts with an ellipsis rather than end a label on a preposition', () => {
    const short = formShortName('מסע אל חסידות ארץ ישראל')
    expect(short).toBe('מסע אל חסיד…')
    expect(graphemeCount(short)).toBe(SHORT_NAME_MAX)
  })

  it('cuts a single long word with an ellipsis as a last resort', () => {
    const short = formShortName('אאאאאאאאאאאאאאאאאאאאאאאא')
    expect(graphemeCount(short)).toBe(SHORT_NAME_MAX)
    expect(short.endsWith('…')).toBe(true)
  })

  it('never splits a grapheme cluster', () => {
    const short = formShortName('👩‍🔧👩‍🔧👩‍🔧👩‍🔧👩‍🔧👩‍🔧👩‍🔧👩‍🔧👩‍🔧👩‍🔧👩‍🔧👩‍🔧👩‍🔧👩‍🔧')
    expect(graphemeCount(short)).toBe(SHORT_NAME_MAX)
    expect(short).not.toMatch(/\u200d…/)
  })
})

describe('formCustomFavicon', () => {
  const withFavicon = (page_favicon: unknown, seo = true) => ({ features: { seo_meta: seo }, seo_meta: { page_favicon } })

  it('returns the favicon the form page uses', () => {
    expect(formCustomFavicon(withFavicon('https://cdn.example/icon.png'))).toBe('https://cdn.example/icon.png')
    expect(formCustomFavicon(withFavicon('/forms/assets/icon.svg'))).toBe('/forms/assets/icon.svg')
  })

  it('follows the page: no favicon without the SEO feature', () => {
    expect(formCustomFavicon(withFavicon('https://cdn.example/icon.png', false))).toBeNull()
  })

  it.each([
    'javascript:alert(1)',
    'data:image/png;base64,AAAA',
    '//evil.example/icon.png',
    'icon.png',
    'https://cdn.example/a b.png',
    '',
    null,
  ])('rejects %j', (value) => {
    expect(formCustomFavicon(withFavicon(value))).toBeNull()
  })
})

describe('formManifestIcons', () => {
  it("uses Formy's installable icons when the form has none", () => {
    expect(formManifestIcons(null)).toEqual(FORMY_MANIFEST_ICONS)
  })

  it('uses an SVG favicon at any size', () => {
    expect(formManifestIcons('/forms/assets/logo.svg')).toEqual([
      { src: '/forms/assets/logo.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
    ])
  })

  it('uses a PNG or WebP favicon only at its measured size', () => {
    expect(formManifestIcons('https://cdn.example/logo.png?v=2', { iconSize: 512 })).toEqual([
      { src: 'https://cdn.example/logo.png?v=2', sizes: '512x512', type: 'image/png', purpose: 'any' },
    ])
    expect(formManifestIcons('/forms/assets/logo.webp', { iconSize: 192 })[0]).toMatchObject({ sizes: '192x192', type: 'image/webp' })
  })

  it.each([
    ['an unmeasured PNG', '/forms/assets/logo.png', null],
    ['a PNG below 144px', '/forms/assets/logo.png', 96],
    ['an ICO', '/forms/assets/favicon.ico', 256],
    ['a JPEG', '/forms/assets/logo.jpg', 512],
    ['an unknown type', '/forms/assets/logo', 512],
  ])('keeps Formy icons for %s, so the form stays installable', (_label, favicon, iconSize) => {
    expect(formManifestIcons(favicon, { iconSize })).toEqual(FORMY_MANIFEST_ICONS)
  })
})

describe('buildFormManifest', () => {
  it('describes the form as its own app', () => {
    const start = `${BASE}?technician=${encodeURIComponent('דורון')}`
    const manifest = buildFormManifest(hebrewForm(), { start })

    expect(manifest).toMatchObject({
      name: 'דוח שטח - ארבל מערכות',
      short_name: 'דוח שטח',
      lang: 'he',
      dir: 'rtl',
      scope: BASE,
      display: 'standalone',
      background_color: FORM_PAGE_BACKGROUND.light,
      theme_color: FORM_PAGE_BACKGROUND.light,
      icons: FORMY_MANIFEST_ICONS,
    })
    expect(manifest.start_url).toBe(sanitizeFormStartPath(start, SLUG))
    expect(manifest.id).toBe(manifest.start_url)
    expect(manifest.start_url.startsWith(manifest.scope)).toBe(true)
  })

  it('gives every form and every prefilled link its own identity', () => {
    const plain = buildFormManifest(hebrewForm())
    const doron = buildFormManifest(hebrewForm(), { start: `${BASE}?technician=Doron` })
    const other = buildFormManifest(hebrewForm({ slug: 'other-form' }))

    expect(new Set([plain.id, doron.id, other.id]).size).toBe(3)
    expect(other.scope).toBe('/forms/other-form')
  })

  it('never lets the start URL leave the form', () => {
    const manifest = buildFormManifest(hebrewForm(), { start: 'https://evil.example/' })
    expect(manifest.start_url).toBe(BASE)
    expect(manifest.id).toBe(BASE)
  })

  it('follows an English form', () => {
    const manifest = buildFormManifest(hebrewForm({
      title: 'Site visit report',
      description: 'Filled in by the technician at the end of every visit',
      language: 'en',
      layout_rtl: false,
      properties: [{ id: 'name', name: 'Technician name', type: 'text' }],
    }))
    expect(manifest.lang).toBe('en')
    expect(manifest.dir).toBe('ltr')
  })

  it('opens a dark form on its dark page colour', () => {
    const manifest = buildFormManifest(hebrewForm({ dark_mode: 'dark' }))
    expect(manifest.background_color).toBe(FORM_PAGE_BACKGROUND.dark)
    expect(manifest.theme_color).toBe(FORM_PAGE_BACKGROUND.dark)
  })

  it('uses a qualifying custom favicon', () => {
    const manifest = buildFormManifest(hebrewForm({
      features: { seo_meta: true },
      seo_meta: { page_favicon: '/forms/assets/arbel.png' },
    }), { iconSize: 512 })
    expect(manifest.icons).toEqual([{ src: '/forms/assets/arbel.png', sizes: '512x512', type: 'image/png', purpose: 'any' }])
  })

  it('shows only the title for a password-protected form, as its lock screen does', () => {
    const manifest = buildFormManifest({ slug: SLUG, title: 'דוח שטח', is_password_protected: true })
    expect(manifest.name).toBe('דוח שטח')
    expect(manifest.icons).toEqual(FORMY_MANIFEST_ICONS)
  })
})

describe('formHomeScreenHead', () => {
  const metaContent = (head, name) => head.meta.find(tag => tag.name === name)?.content

  it('replaces the site-wide tags: links under their shared keys, metas by name', () => {
    const head = formHomeScreenHead(hebrewForm(), { fullPath: `${BASE}?technician=Doron` })

    expect(head.link).toEqual([
      expect.objectContaining({ key: HOME_SCREEN_HEAD_KEYS.manifest, rel: 'manifest' }),
    ])
    expect(head.link[0].href).toBe(formManifestHref({ slug: SLUG, fullPath: `${BASE}?technician=Doron` }))
    expect(metaContent(head, 'apple-mobile-web-app-title')).toBe('דוח שטח - ארבל מערכות')
    expect(metaContent(head, 'application-name')).toBe('דוח שטח - ארבל מערכות')
    expect(metaContent(head, 'apple-mobile-web-app-status-bar-style')).toBe('default')
    expect(head.meta.filter(tag => tag.name === 'theme-color')).toEqual([
      { name: 'theme-color', content: FORM_PAGE_BACKGROUND.light },
    ])
    // A keyed meta is duplicated on hydration: unhead renders no data-hid on
    // metas, so the browser cannot match the server's copy.
    expect(head.meta.every(tag => !('key' in tag))).toBe(true)
  })

  it('keeps one theme colour per scheme for an "auto" form, and an opaque bar for a dark one', () => {
    const auto = formHomeScreenHead(hebrewForm({ dark_mode: 'auto' }))
    expect(auto.meta.filter(tag => tag.name === 'theme-color').map(tag => tag.media)).toEqual([
      '(prefers-color-scheme: light)',
      '(prefers-color-scheme: dark)',
    ])

    const dark = formHomeScreenHead(hebrewForm({ dark_mode: 'dark' }))
    expect(metaContent(dark, 'apple-mobile-web-app-status-bar-style')).toBe('black')
  })

  it('points every icon tag at the custom favicon, with its real type', () => {
    const head = formHomeScreenHead(hebrewForm({
      features: { seo_meta: true },
      seo_meta: { page_favicon: '/forms/assets/arbel.png' },
    }))
    const byKey = Object.fromEntries(head.link.map(tag => [tag.key, tag]))

    expect(byKey[HOME_SCREEN_HEAD_KEYS.favicon]).toMatchObject({ rel: 'icon', type: 'image/png', href: '/forms/assets/arbel.png' })
    expect(byKey[HOME_SCREEN_HEAD_KEYS.appleTouchIcon]).toMatchObject({ rel: 'apple-touch-icon', href: '/forms/assets/arbel.png' })
    expect(byKey[HOME_SCREEN_HEAD_KEYS.shortcutIcon]).toMatchObject({ rel: 'shortcut icon', href: '/forms/assets/arbel.png' })
  })
})

describe('site-wide head contract', () => {
  const appVue = readFileSync(new URL('../../app.vue', import.meta.url), 'utf8')
  const formPage = readFileSync(new URL('../../pages/forms/[slug]/index.vue', import.meta.url), 'utf8')
  const siteManifest = JSON.parse(readFileSync(new URL('../../public/site.webmanifest', import.meta.url), 'utf8'))

  it('keys the global manifest and icons so a form page can replace them, and leaves its metas unkeyed', () => {
    expect(appVue).toMatch(/key: HOME_SCREEN_HEAD_KEYS\.manifest, rel: 'manifest', href: '\/site\.webmanifest'/)
    expect(appVue).toMatch(/key: HOME_SCREEN_HEAD_KEYS\.appleTouchIcon,\s+rel: 'apple-touch-icon'/)
    expect(appVue).toMatch(/\{ name: 'apple-mobile-web-app-title', content: \(\) => appName\.value \}/)
    expect(appVue).toMatch(/\{ name: 'application-name', content: \(\) => appName\.value \}/)
  })

  it('has the public form page swap in its own tags', () => {
    expect(formPage).toContain('formHomeScreenHead(form.value')
    expect(formPage).toContain('homeScreenHead.value.link')
    expect(formPage).toContain('homeScreenHead.value.meta')
    expect(formPage).not.toMatch(/rel: 'manifest'/)
  })

  it('leaves the site manifest opening the Formy homepage', () => {
    expect(siteManifest).toMatchObject({ name: 'Formy', start_url: '/?utm_source=pwa', scope: '/' })
  })
})
