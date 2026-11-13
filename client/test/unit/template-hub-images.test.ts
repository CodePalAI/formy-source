import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

// The curated template hubs' images (docs/seo/images/README.md): a capture is
// shown at its file's own size, through CaptureSources, and the JSON-LD names
// only an image the page shows, by the URL its img element loads. Share cards
// stay in og:image and twitter:image alone.

const clientRoot = resolve(__dirname, '../..')
const read = (path: string) => readFileSync(resolve(clientRoot, path), 'utf8')

/** Width and height of a baseline or progressive JPEG, from its frame header. */
function jpegSize(bytes: Buffer) {
  expect(bytes.readUInt16BE(0)).toBe(0xFFD8)
  for (let offset = 2; offset + 9 <= bytes.length; offset += 2 + bytes.readUInt16BE(offset + 2)) {
    const marker = bytes.readUInt16BE(offset)
    if (marker === 0xFFC0 || marker === 0xFFC2) {
      return { width: bytes.readUInt16BE(offset + 7), height: bytes.readUInt16BE(offset + 5) }
    }
  }
  throw new Error('No SOF marker')
}

describe('the government forms hub', () => {
  const source = read('pages/templates/israeli-government-forms.vue')
  const shot = source.match(/const heroImage = '([^']+)'/)?.[1] || ''
  const size = () => jpegSize(readFileSync(resolve(clientRoot, `public${shot}`)))

  it('shows its hero capture through CaptureSources, at the file\'s size, as the prioritised LCP image', () => {
    expect(shot).toMatch(/^\/img\/product\/[a-z0-9-]+\.jpg$/)
    const hero = source.match(/<picture>\s*<CaptureSources\s+:jpg="heroImage"\s+sizes="([^"]+)"\s*\/>\s*(<img\b[^>]*>)\s*<\/picture>/)
    expect(hero, 'hero picture with CaptureSources').toBeTruthy()
    // lg:col-span-5 of the max-w-7xl lg:grid-cols-12 lg:gap-14 grid inside lg:px-10, a
    // 4:3 frame that object-cover crops the 1554×978 capture to, so the capture draws
    // about 1.19 times the column's width (597 = 501 × 1.19).
    expect(hero![1]).toBe('(min-width: 1360px) 597px, (min-width: 1024px) calc(50vw - 78px), calc(120vw - 47px)')
    const { width, height } = size()
    expect(Math.abs(width / height - 1554 / 978)).toBeLessThan(0.001)
    for (const attribute of [
      ':src="publicAssetUrl(heroImage)"',
      `width="${width}"`,
      `height="${height}"`,
      'loading="eager"',
      'fetchpriority="high"',
    ]) expect(hero![2], attribute).toContain(attribute)
    expect(source.match(/fetchpriority="high"/g)).toHaveLength(1)
  })

  it('names that capture, by the URL it loads and at its size, as its primary and article image', () => {
    const { width, height } = size()
    expect(source).toMatch(/const absoluteAsset = \(assetPath\) => \{\s+const url = publicAssetUrl\(assetPath\)\n/)
    // Without its own hero (test/nuxt/page-heroes.spec.ts) the hub shows this capture.
    expect(source).toMatch(new RegExp(`const heroImageObject = computed\\(\\(\\) => \\(heroFigure\\s+\\? pageFigureImageObject\\(heroFigure, [^\\n]+\\)\\s+: \\{\\s+'@type': 'ImageObject',\\s+url: absoluteAsset\\(heroImage\\),\\s+width: ${width},\\s+height: ${height},\\s+\\}\\)\\)`))
    expect(source).toContain('primaryImageOfPage: heroImageObject.value,')
    expect(source).toContain('image: heroImageObject.value,')
    // The share card is for og:image and twitter:image only (useOpnSeoMeta takes the ref).
    expect(source).not.toContain('ogImage.value')
  })
})

describe('the survey templates hub', () => {
  it('names no image in its JSON-LD, since it shows none', () => {
    const source = read('pages/templates/survey-templates.vue')
    expect(source).not.toMatch(/<img\b/)
    expect(source).not.toMatch(/^\s*(?:primaryImageOfPage|image):/m)
    expect(source).not.toContain('ogImage.value')
  })
})
