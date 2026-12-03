import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  FEATURE_HERO_SCREENSHOTS,
  FEATURE_HERO_SCREENSHOTS_CAPTURED_AT,
  FEATURE_HERO_SKIPPED,
  WEBHOOKS_SETTINGS_SCREENSHOT,
} from '../../data/seo/feature-hero-screenshots.js'
import { HELP_SCREENSHOTS } from '../../data/help/screenshots.js'
import { SCREENSHOTS as RESPONSES_SCREENSHOTS } from '../../data/seo/responses-and-exports.js'
import { SCREENSHOTS as DRIVE_SCREENSHOTS } from '../../data/seo/google-drive-integration.js'
import { INTEGRATION_SCREENSHOTS } from '../../data/integrations/directory.js'
import { FEATURE_CAPTURES, readFeatureCaptures } from '../../scripts/seo/page-images/feature-captures.mjs'

/**
 * The hero of each /features/* page that used to share one generic editor
 * shot (SEO + GEO plan item #34): a real screenshot of that page's own
 * capability. This file checks what a reader and a crawler receive: the bytes
 * at the declared size and without metadata, small enough for an eagerly
 * loaded LCP image, Hebrew alt text that describes the picture, a caption that
 * says the data is invented, and that each page shows its hero, offers its
 * AVIF/WebP copies before the JPEG, and names it as primaryImageOfPage by the
 * URL its <img> loads. A capture reused from another page keeps that page's
 * alt text.
 */

const clientRoot = resolve(__dirname, '../..')
const read = (path: string) => readFileSync(resolve(clientRoot, path), 'utf8')
const heroes = Object.entries(FEATURE_HERO_SCREENSHOTS) as Array<[string, Record<string, any>]>
const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

// How wide a hero is shown: lg:col-span-5 of a max-w-7xl, lg:grid-cols-12,
// lg:gap-14 grid inside px-5 sm:px-6 lg:px-10 (the webhooks signing shot sits
// in the same column). The browser picks the AVIF/WebP copy from this.
const HERO_SIZES = '(min-width: 1360px) 501px, (min-width: 1024px) calc(41.67vw - 66px), calc(100vw - 2.5rem)'
const CAPTURE_SOURCES_IMPORT = "import CaptureSources from '~/components/pages/CaptureSources.vue'"
// The page's absoluteAsset (indentation stripped): the URL its <img> loads
// through publicAssetUrl (the asset CDN in production), made absolute.
const ABSOLUTE_ASSET = [
  'const absoluteAsset = (assetPath) => {',
  'const url = publicAssetUrl(assetPath)',
  'return /^https?:\\/\\//.test(url) ? url : (seoOrigin.value ? `${seoOrigin.value}${url}` : url)',
  '}',
].join('\n')
const unindented = (source: string) => source.replace(/^[ \t]+/gm, '')

const SOURCES: Record<string, Record<string, Record<string, any>>> = {
  'data/help/screenshots.js': HELP_SCREENSHOTS,
  'data/seo/responses-and-exports.js': RESPONSES_SCREENSHOTS,
  'data/seo/google-drive-integration.js': DRIVE_SCREENSHOTS,
  'data/integrations/directory.js': INTEGRATION_SCREENSHOTS,
}

/** Width and height of a baseline or progressive JPEG, and whether it carries APP1 (Exif or XMP). */
function jpegInfo(bytes: Buffer) {
  expect(bytes.readUInt16BE(0)).toBe(0xFFD8)
  let offset = 2
  let app1 = false
  while (offset < bytes.length) {
    const marker = bytes.readUInt16BE(offset)
    const length = bytes.readUInt16BE(offset + 2)
    if (marker === 0xFFE1) app1 = true
    if (marker === 0xFFC0 || marker === 0xFFC2) {
      return { height: bytes.readUInt16BE(offset + 5), width: bytes.readUInt16BE(offset + 7), app1 }
    }
    offset += 2 + length
  }
  throw new Error('No SOF marker')
}

/** Width and height of a WebP, and the names of its RIFF chunks. */
function webpInfo(bytes: Buffer) {
  expect(bytes.toString('ascii', 0, 4)).toBe('RIFF')
  expect(bytes.toString('ascii', 8, 12)).toBe('WEBP')
  const chunks: string[] = []
  let size: { width: number, height: number } | null = null
  for (let offset = 12; offset + 8 <= bytes.length;) {
    const name = bytes.toString('ascii', offset, offset + 4)
    const length = bytes.readUInt32LE(offset + 4)
    const data = offset + 8
    chunks.push(name)
    if (name === 'VP8 ') {
      size = { width: bytes.readUInt16LE(data + 6) & 0x3FFF, height: bytes.readUInt16LE(data + 8) & 0x3FFF }
    } else if (name === 'VP8L') {
      const bits = bytes.readUInt32LE(data + 1)
      size = { width: (bits & 0x3FFF) + 1, height: ((bits >> 14) & 0x3FFF) + 1 }
    } else if (name === 'VP8X') {
      size = { width: bytes.readUIntLE(data + 4, 3) + 1, height: bytes.readUIntLE(data + 7, 3) + 1 }
    }
    offset = data + length + (length % 2)
  }
  return { ...size!, chunks }
}

describe('feature pages: a real hero of their own capability', () => {
  it('ships each hero as a small landscape WebP and JPEG, at the size it declares, without metadata', () => {
    expect(heroes.length).toBeGreaterThan(0)
    expect(FEATURE_HERO_SCREENSHOTS_CAPTURED_AT).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    for (const [route, shot] of heroes) {
      expect(route).toMatch(/^\/features\/[a-z0-9-]+$/)
      expect(shot.webp, route).toMatch(/^\/img\/product\/[a-z0-9-]+-he\.webp$/)
      expect(shot.jpg, route).toBe(shot.webp.replace(/\.webp$/, '.jpg'))
      const jpegFile = resolve(clientRoot, `public${shot.jpg}`)
      const webpFile = resolve(clientRoot, `public${shot.webp}`)
      const jpeg = jpegInfo(readFileSync(jpegFile))
      const webp = webpInfo(readFileSync(webpFile))
      expect({ width: jpeg.width, height: jpeg.height }, route).toEqual({ width: shot.width, height: shot.height })
      expect({ width: webp.width, height: webp.height }, route).toEqual({ width: shot.width, height: shot.height })
      expect(jpeg.app1, `${route}: Exif or XMP left in the JPEG`).toBe(false)
      expect(webp.chunks.filter((chunk) => ['EXIF', 'XMP '].includes(chunk)), route).toEqual([])
      // The hero column is wide, not tall: a portrait shot would push the
      // page's text below the fold on desktop.
      expect(shot.width / shot.height, route).toBeGreaterThanOrEqual(1.15)
      expect(shot.width / shot.height, route).toBeLessThanOrEqual(2)
      // Loaded eagerly as the LCP image: keep it light.
      expect(statSync(webpFile).size, `${route}: WebP over 100 KB`).toBeLessThanOrEqual(100 * 1024)
      expect(statSync(jpegFile).size, `${route}: JPEG over 180 KB`).toBeLessThanOrEqual(180 * 1024)
      expect(shot.capturedAt, route).toMatch(/^\d{4}-\d{2}-\d{2}$/)
      expect(shot.alt, route).toMatch(/[\u0590-\u05FF]/)
      expect(shot.alt.length, route).toBeGreaterThan(80)
      expect(shot.caption, route).toMatch(/[\u0590-\u05FF]/)
      expect(shot.caption, route).toContain('נתונים בדויים')
    }
  })

  it('dates a hero captured for this module, and keeps the alt text of a capture reused from another page', () => {
    const records = readFeatureCaptures() as Record<string, { capturedAt: string, width: number, height: number }>
    for (const [route, shot] of heroes) {
      if (!shot.source) {
        expect(shot.webp, `${route}: a hero captured for this module is named feature-*`).toMatch(/^\/img\/product\/feature-[a-z0-9-]+-he\.webp$/)
        const name = shot.webp.replace(/^\/img\/product\/|\.webp$/g, '')
        if (!(name in FEATURE_CAPTURES)) {
          expect(shot.capturedAt, route).toBe(FEATURE_HERO_SCREENSHOTS_CAPTURED_AT)
          continue
        }
        // Made by captures/feature-masters.mjs: the day and size its record gives.
        const record = records[name]
        expect(record, `${route}: ${name} is not in data/seo/feature-captures.json`).toBeTruthy()
        expect(shot.capturedAt, route).toBe(record.capturedAt.slice(0, 10))
        expect({ width: shot.width, height: shot.height }, route).toEqual({ width: record.width, height: record.height })
        continue
      }
      const [file, key] = String(shot.source).split('#')
      const source = SOURCES[file]?.[key]
      expect(source, `${route}: unknown source ${shot.source}`).toBeTruthy()
      expect({ webp: shot.webp, jpg: shot.jpg, width: shot.width, height: shot.height, alt: shot.alt }, route)
        .toEqual({ webp: source.webp, jpg: source.jpg, width: source.width, height: source.height, alt: source.alt })
    }
  })

  // The product's words that the alt text of each hero taken by the
  // feature-capture scenes (2026-11-13 and later) quotes, in the files the
  // product keeps them in. When that copy changes, the capture no longer
  // shows the product as it is: take it again with the feature-capture
  // scenes (data/seo/feature-captures.json), then update the alt text and
  // this list.
  const QUOTED_UI: Record<string, { words: string[], sources: string[] }> = {
    '/features/embed-forms': {
      words: [
        'שיתוף', 'עוד אפשרויות', 'ממלאים רשומה עסקית בעצמכם?', 'גישה מהירה מהטלפון', 'קישורים אישיים ומילוי מראש',
        'הטמעת הטופס באתר', 'קוד HTML שמציג את הטופס בתוך דף באתר שלכם, או כחלון קופץ.', 'העתקת הקוד', 'הטמעה כ-פופאפ',
      ],
      sources: ['pages/forms/[slug]/show/share.vue', 'i18n/lang/he.json', 'components/pages/forms/show/EmbedFormAsPopupModal.vue'],
    },
    '/features/google-sheets-integration': {
      words: [
        'Google Sheets', 'מופעל', 'שמירת התגובות ב-Google Sheets, בשורה לכל תגובה או לכל פריט.', 'חשבון Google המחובר',
        'לאן יגיעו התגובות?', 'יצירת קובץ Google Sheets חדש', 'שימוש בקובץ Google Sheets קיים',
      ],
      sources: ['i18n/lang/he.json', 'data/forms/integrations.json'],
    },
    '/features/save-and-resume': {
      words: [
        'שליחה ותגובות', 'כפתורים וטיוטות', 'טקסט כפתור שליחה', 'שמירה אוטומטית של תגובת הטופס',
        'שומר את ההתקדמות בדפדפן של המשיב, כדי שיוכל להמשיך מאוחר יותר מאותו מכשיר.', 'שמירה והמשך אחר כך',
        'משיבים יכולים לשמור את מה שמילאו ולקבל במייל קישור להמשך, מכל מכשיר, למשך 30 יום.', 'יעד התגובה', 'יצירת רשומה חדשה',
      ],
      sources: ['i18n/lang/he.json'],
    },
  }

  it('quotes in each new hero\'s alt text only words the product still shows', () => {
    const taken = heroes.filter(([, shot]) => !shot.source && shot.webp.replace(/^\/img\/product\/|\.webp$/g, '') in FEATURE_CAPTURES)
    expect(taken.map(([route]) => route).sort()).toEqual(Object.keys(QUOTED_UI).sort())
    for (const [route, shot] of taken) {
      const { words, sources } = QUOTED_UI[route]
      const product = sources.map(read).join('\n')
      for (const quoted of words) {
        expect(shot.alt, route).toContain(`"${quoted}"`)
        expect(product, `${route}: "${quoted}" is no longer in ${sources.join(', ')}`).toContain(quoted)
      }
      const sample = ['הרשמה לסדנת אפייה', 'שליחת ההרשמה']
      const quotedNow = [...shot.alt.matchAll(/"([^"]+)"/g)].map(([, q]) => q)
      expect(quotedNow.filter(q => !words.includes(q) && !sample.includes(q)), route).toEqual([])
    }
    const he = JSON.parse(read('i18n/lang/he.json'))
    expect(he.forms.show.nav.share).toBe('שיתוף')
    expect(he.integrations.status_toggle_label).toBe('מופעל')
    expect(JSON.parse(read('data/forms/integrations.json')).google_sheets.name).toBe('Google Sheets')
  })

  it('makes each hero the page\'s eager, prioritised LCP image and its primaryImageOfPage', () => {
    for (const [route, shot] of heroes) {
      const slug = route.replace('/features/', '')
      const page = read(`pages/features/${slug}.vue`)
      // white-label also imports the design panel it took over from /features/form-branding.
      expect(page, route).toMatch(/import \{ FEATURE_HERO_SCREENSHOTS(?:, [A-Z_]+)* \} from '~\/data\/seo\/feature-hero-screenshots\.js'/)
      expect(page, route).toContain(`const heroShot = FEATURE_HERO_SCREENSHOTS['${route}']`)
      expect(page, route).not.toContain('form-editor-he')
      expect(page, route).toContain(CAPTURE_SOURCES_IMPORT)
      expect(page, route).toMatch(new RegExp(
        `<CaptureSources\\s+:jpg="heroShot\\.jpg"\\s+:webp="heroShot\\.webp"\\s+sizes="${escapeRegExp(HERO_SIZES)}"\\s*/>\\s+<img\\s+:src="publicAssetUrl\\(heroShot\\.jpg\\)"\\s+:alt="heroShot\\.alt"\\s+width="${shot.width}"\\s+height="${shot.height}"\\s+class="[^"]*"\\s+loading="eager"\\s+decoding="async"\\s+fetchpriority="high"`,
      ))
      expect(page, route).toContain('{{ heroShot.caption }}</figcaption>')
      expect(page, route).toMatch(/primaryImageOfPage: \{\s+'@type': 'ImageObject',\s+url: absoluteAsset\(heroImage\),\s+width: heroShot\.width,\s+height: heroShot\.height,\s+caption: heroShot\.caption,/)
      expect(unindented(page), route).toContain(ABSOLUTE_ASSET)
      expect(page, route).toMatch(/const heroImage = heroShot\.jpg\n/)
    }
  })

  it('illustrates the webhooks signing section with the same Webhook window, and makes it the page\'s primaryImageOfPage', () => {
    const page = read('pages/features/webhooks.vue')
    const shot = WEBHOOKS_SETTINGS_SCREENSHOT as Record<string, any>
    // The Webhook window that headed /features/crm-integration until it merged into
    // /features/zapier-make-integration (26 Nov 2026).
    expect({ webp: shot.webp, jpg: shot.jpg, width: shot.width, height: shot.height })
      .toEqual({ webp: '/img/product/feature-webhooks-he.webp', jpg: '/img/product/feature-webhooks-he.jpg', width: 1200, height: 894 })
    expect(shot.alt).toContain('החלון "התראת Webhook"')
    expect(shot.caption).toContain('נתונים בדויים')
    expect(page).toContain('const settingsShot = WEBHOOKS_SETTINGS_SCREENSHOT')
    expect(page).toContain(CAPTURE_SOURCES_IMPORT)
    expect(page).toMatch(new RegExp(
      `<CaptureSources\\s+:jpg="settingsShot\\.jpg"\\s+:webp="settingsShot\\.webp"\\s+sizes="${escapeRegExp(HERO_SIZES)}"\\s*/>\\s+<img\\s+:src="publicAssetUrl\\(settingsShot\\.jpg\\)"\\s+:alt="settingsShot\\.alt"\\s+width="${shot.width}"\\s+height="${shot.height}"`,
    ))
    expect(page).toContain('{{ settingsShot.caption }}</figcaption>')
    expect(page).toMatch(/primaryImageOfPage: \{\s+'@type': 'ImageObject',\s+url: absoluteAsset\(settingsShot\.jpg\),\s+width: settingsShot\.width,\s+height: settingsShot\.height,\s+caption: settingsShot\.caption,/)
    expect(unindented(page)).toContain(ABSOLUTE_ASSET)
  })

  it('lists every feature page that still shares the generic editor shot, with the reason', () => {
    const sharing = readdirSync(resolve(clientRoot, 'pages/features'))
      .filter((file) => file.endsWith('.vue'))
      .filter((file) => read(`pages/features/${file}`).includes('form-editor-he'))
      .map((file) => `/features/${file.replace(/\.vue$/, '')}`)
      .sort()
    expect(sharing).toEqual(Object.keys(FEATURE_HERO_SKIPPED).sort())
    for (const [route, reason] of Object.entries(FEATURE_HERO_SKIPPED)) {
      expect(existsSync(resolve(clientRoot, `pages${route}.vue`)), route).toBe(true)
      expect(FEATURE_HERO_SCREENSHOTS, route).not.toHaveProperty(route)
      expect(reason, route).toMatch(/[\u0590-\u05FF]|[a-z]{4}/i)
    }
  })

  it('offers the editor shot cropped to the 4:3 hero frame at the width it draws, about 1.19 times the column', () => {
    // object-cover crops the 1554×978 capture to the frame, so the browser must
    // pick a copy for 1.19 times HERO_SIZES (597 = 501 × 1.19), or a 1.5x
    // screen gets one about 10% too small.
    const cropped = '(min-width: 1360px) 597px, (min-width: 1024px) calc(50vw - 78px), calc(120vw - 47px)'
    for (const page of ['custom-domain']) {
      const source = read(`pages/features/${page}.vue`)
      expect(source, page).toContain("const heroImage = '/img/product/form-editor-he.jpg'")
      const hero = source.match(/<CaptureSources\s+:jpg="heroImage"\s+sizes="([^"]+)"\s*\/>\s*(<img\b[^>]*>)/)
      expect(hero, `${page} hero`).toBeTruthy()
      expect(hero![1], page).toBe(cropped)
      expect(hero![2], page).toContain('class="aspect-[4/3] w-full object-cover"')
      expect(hero![2], page).toMatch(/width="1554"\s+height="978"/)
    }
  })

  it('names every capture once: a file shown on several pages is described the same way on each', () => {
    const byFile = new Map<string, Record<string, any>>()
    for (const [route, shot] of heroes) {
      const seen = byFile.get(shot.webp)
      if (seen) {
        expect({ width: shot.width, height: shot.height, alt: shot.alt }, route)
          .toEqual({ width: seen.width, height: seen.height, alt: seen.alt })
        expect(shot.caption, `${route}: write the caption for the page`).not.toBe(seen.caption)
      } else {
        byFile.set(shot.webp, shot)
      }
      expect(existsSync(resolve(clientRoot, `pages${route}.vue`)), route).toBe(true)
    }
  })
})
