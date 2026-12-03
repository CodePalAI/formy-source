import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  TEMPLATE_BUILT_WITH_SCREENSHOT_PAGE,
  TEMPLATE_BUILT_WITH_SCREENSHOTS,
  TEMPLATE_BUILT_WITH_SCREENSHOTS_CAPTURED_AT,
} from '../../data/seo/template-built-with-screenshots.js'
import { templateCapabilityChips } from '../../lib/templates/template-capability-chips.js'
import { localTemplatePage } from '../../lib/templates/template-capability-index.js'
import { readTemplateContentFiles } from '../../lib/templates/template-content-files.mjs'

/**
 * The real screenshots of a template page's "built with" chips on
 * /templates (SEO + GEO plan item #10): the bytes at the declared
 * size, no camera or editor metadata, Hebrew alt text that names exactly the
 * chips that template's form shows today, and the page's art-directed figure.
 */

const clientRoot = resolve(__dirname, '../..')
const shots = [TEMPLATE_BUILT_WITH_SCREENSHOTS.desktop, TEMPLATE_BUILT_WITH_SCREENSHOTS.phone]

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

describe('screenshots of the "built with" chips', () => {
  it('ships each one as WebP and JPEG, at the size it declares, without metadata', () => {
    expect(TEMPLATE_BUILT_WITH_SCREENSHOTS_CAPTURED_AT).toBe('2026-10-16')
    for (const shot of shots) {
      expect(shot.webp).toMatch(/^\/img\/product\/template-built-with(?:-phone)?-he\.webp$/)
      expect(shot.jpg).toBe(shot.webp.replace(/\.webp$/, '.jpg'))
      const jpeg = jpegInfo(readFileSync(resolve(clientRoot, `public${shot.jpg}`)))
      const webp = webpInfo(readFileSync(resolve(clientRoot, `public${shot.webp}`)))
      expect({ width: jpeg.width, height: jpeg.height }, shot.jpg).toEqual({ width: shot.width, height: shot.height })
      expect({ width: webp.width, height: webp.height }, shot.webp).toEqual({ width: shot.width, height: shot.height })
      expect(jpeg.app1, `${shot.jpg}: Exif or XMP left in the JPEG`).toBe(false)
      expect(webp.chunks.filter((chunk) => ['EXIF', 'XMP '].includes(chunk)), shot.webp).toEqual([])
    }
  })

  it('describes, in Hebrew, exactly the chips that template\'s form shows today', () => {
    const slug = TEMPLATE_BUILT_WITH_SCREENSHOT_PAGE.replace('/templates/', '')
    const structure = localTemplatePage(slug, readTemplateContentFiles().get(slug))?.structure
    const chips = templateCapabilityChips(structure, { flags: { computed_fields: true, payments: { enabled: false } } })
      .map((chip) => (chip.gate ? `${chip.label} · ${chip.gate}` : chip.label))
    // If this fails, the template's form changed: capture the section again.
    expect(chips).toEqual(['שדות חתימה', 'העלאת קבצים · לייט ומעלה', 'PDF להורדה בעמוד התודה'])
    const { alt, caption } = TEMPLATE_BUILT_WITH_SCREENSHOTS
    expect(alt).toContain('"מה כבר בנוי בטופס"')
    for (const chip of chips) expect(alt, chip).toContain(`"${chip}"`)
    expect(caption).toMatch(/^[\u0590-\u05FF]/)
    expect(caption).toContain('צילום מסך')
  })

  // /features/form-templates merged into /templates (the 4 Nov 2026 verdict, executed 26 Nov 2026).
  it('shows them on /templates, the phone shot below 640px, sized and lazy', () => {
    const page = readFileSync(resolve(clientRoot, 'pages/templates/index.vue'), 'utf8')
    expect(page).toContain("import { TEMPLATE_BUILT_WITH_SCREENSHOTS } from '~/data/seo/template-built-with-screenshots.js'")
    const figure = page.slice(page.indexOf('data-testid="tpl-built-with-figure"'), page.indexOf('</figure>', page.indexOf('data-testid="tpl-built-with-figure"')))
    expect(figure.match(/media="\(max-width: 639px\)"/g)).toHaveLength(2)
    expect(figure).toContain(':width="builtWithShots.phone.width"')
    expect(figure).toContain(':height="builtWithShots.phone.height"')
    expect(figure).toContain(':width="builtWithShots.desktop.width"')
    expect(figure).toContain(':height="builtWithShots.desktop.height"')
    expect(figure).toContain(':alt="builtWithShots.alt"')
    expect(figure).toContain('loading="lazy"')
    expect(figure).toContain('{{ builtWithShots.caption }}')
  })
})
