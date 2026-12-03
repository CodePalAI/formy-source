import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { SIGNATURE_SCREENSHOTS, SIGNATURE_SCREENSHOTS_CAPTURED_AT, SIGNATURE_SCREENSHOTS_LATER_CAPTURED_AT } from '../../data/seo/signature-screenshots.js'
import { getBlogPost } from '../../data/seo/blog-posts.js'
import { STATIC_PAGE_PROVENANCE } from '../../data/seo/page-provenance.js'

/**
 * The real screenshots of the signing flow on the three signature owner pages
 * (SEO + GEO plan item #25). They were captured on a local run with invented
 * data; this file checks what a reader and a crawler receive: the bytes at the
 * declared size, no camera or editor metadata, Hebrew alt text that describes
 * the picture, a caption that says the data is invented, and that each page
 * shows the shots it was given.
 */

const clientRoot = resolve(__dirname, '../..')
const read = (path: string) => readFileSync(resolve(clientRoot, path), 'utf8')
const shots = Object.entries(SIGNATURE_SCREENSHOTS) as Array<[string, Record<string, any>]>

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

describe('signature pages: real screenshots of the signing flow', () => {
  it('ships each one as WebP and JPEG, at the size it declares, without metadata', () => {
    expect(shots.map(([key]) => key)).toEqual([
      'formSigned',
      'certificateSetting', 'completionCertificate', 'recordCheck',
      'roundSettings', 'roundTimeline', 'signerPhone',
      'pdfEditor', 'pdfRespondentPhone',
      'pdfAttach', 'bulkRecipients', 'reFillableSetting',
    ])
    expect(SIGNATURE_SCREENSHOTS_CAPTURED_AT).toBe('2026-10-16')
    expect(SIGNATURE_SCREENSHOTS_LATER_CAPTURED_AT).toBe('2026-11-05')
    for (const [key, shot] of shots) {
      expect(shot.webp, key).toMatch(/^\/img\/product\/(?:signature|signing|original-pdf)-[a-z-]+-he\.webp$/)
      expect(shot.jpg, key).toBe(shot.webp.replace(/\.webp$/, '.jpg'))
      const jpeg = jpegInfo(readFileSync(resolve(clientRoot, `public${shot.jpg}`)))
      const webp = webpInfo(readFileSync(resolve(clientRoot, `public${shot.webp}`)))
      expect({ width: jpeg.width, height: jpeg.height }, key).toEqual({ width: shot.width, height: shot.height })
      expect({ width: webp.width, height: webp.height }, key).toEqual({ width: shot.width, height: shot.height })
      expect(jpeg.app1, `${key}: Exif or XMP left in the JPEG`).toBe(false)
      expect(webp.chunks.filter((chunk) => ['EXIF', 'XMP '].includes(chunk)), key).toEqual([])
      expect(shot.alt, key).toMatch(/[\u0590-\u05FF]/)
      expect(shot.alt.length, key).toBeGreaterThan(80)
      expect(shot.caption, key).toContain('נתונים בדויים')
    }
  })

  it('says where the certificate\'s local IP address and link come from', () => {
    expect(SIGNATURE_SCREENSHOTS.completionCertificate.caption).toContain('מהרצה מקומית')
    expect(SIGNATURE_SCREENSHOTS.completionCertificate.caption).toContain('שייכים למחשב המקומי')
  })

  it('describes the controls by their real labels', () => {
    expect(SIGNATURE_SCREENSHOTS.certificateSetting.alt).toContain('"צירוף תעודת השלמת חתימה אלקטרונית" פועל')
    expect(SIGNATURE_SCREENSHOTS.certificateSetting.alt).toContain('מופעל כברירת מחדל בטפסים חדשים')
    expect(SIGNATURE_SCREENSHOTS.roundSettings.alt).toContain('אחד אחרי השני')
    expect(SIGNATURE_SCREENSHOTS.roundTimeline.alt).toContain('"שליחת תזכורת"')
    expect(SIGNATURE_SCREENSHOTS.recordCheck.alt).toContain('"לא נרשם חותם; לא בוצע אימות עצמאי"')
    expect(SIGNATURE_SCREENSHOTS.pdfEditor.alt).toContain('"PDF בלבד · עד 10 MiB ועד 30 עמודים"')
    expect(SIGNATURE_SCREENSHOTS.pdfAttach.alt).toContain('"טופס על גבי PDF מקורי"')
    expect(SIGNATURE_SCREENSHOTS.pdfAttach.alt).toContain('"צירוף PDF מקורי"')
    expect(SIGNATURE_SCREENSHOTS.bulkRecipients.alt).toContain('"הדבקת רשימת נמענים"')
    expect(SIGNATURE_SCREENSHOTS.bulkRecipients.alt).toContain('"4 נמענים תקינים"')
    // The capture was a bulk send for filling in; the caption says so, and that the step is the same for signing.
    expect(SIGNATURE_SCREENSHOTS.bulkRecipients.caption).toContain('השלב זהה בשליחה לחתימה ובשליחה למילוי; הצילום נלקח בשליחה למילוי')
    expect(SIGNATURE_SCREENSHOTS.reFillableSetting.alt).toContain('המתג "טופס לשליחה חוזרת" פועל')
    expect(SIGNATURE_SCREENSHOTS.reFillableSetting.alt).toContain('"שליחת תגובה נוספת"')
  })

  it('places each shot on the page it illustrates', () => {
    const digitalSignature = read('pages/features/digital-signature.vue')
    for (const key of ['formSigned', 'completionCertificate', 'recordCheck', 'certificateSetting', 'pdfAttach']) {
      expect(digitalSignature, key).toContain(`SIGNATURE_SCREENSHOTS.${key}`)
    }
    // The hero is the page's own capability, not the editor shot every
    // feature page used to share (plan item #6), and it is the page's
    // primaryImageOfPage, at its size and with its caption.
    expect(digitalSignature).toContain('const heroShot = SIGNATURE_SCREENSHOTS.formSigned')
    expect(digitalSignature).not.toContain('form-editor-he')
    expect(digitalSignature).toMatch(/primaryImageOfPage: \{\s+'@type': 'ImageObject',\s+url: absoluteAsset\(heroImage\),\s+width: heroShot\.width,\s+height: heroShot\.height,\s+caption: heroShot\.caption,/)
    // absoluteAsset names the URL the hero <img> loads: the asset CDN's, made absolute.
    expect(digitalSignature).toMatch(/const absoluteAsset = \(assetPath\) => \{\s+const url = publicAssetUrl\(assetPath\)/)
    expect(digitalSignature).toMatch(/<CaptureSources\s+:jpg="heroShot\.jpg"\s+:webp="heroShot\.webp"\s+sizes="[^"]+"\s*\/>\s+<img\s+:src="publicAssetUrl\(heroShot\.jpg\)"\s+:alt="heroShot\.alt"\s+width="1200"\s+height="900"/)
    const sender = read('pages/features/send-for-signature.vue')
    for (const key of ['roundSettings', 'roundTimeline', 'signerPhone', 'bulkRecipients']) {
      expect(sender, key).toContain(`SIGNATURE_SCREENSHOTS.${key}`)
    }
    const guide = getBlogPost('how-to-sign-a-pdf')
    const figures = guide.sections.flatMap((section: { figures?: unknown[] }) => section.figures || [])
    expect(figures).toEqual([SIGNATURE_SCREENSHOTS.pdfEditor, SIGNATURE_SCREENSHOTS.pdfRespondentPhone])
    // The kiosk section shows the setting it tells the reader to switch on.
    const kiosk = getBlogPost('digital-signature-business-use-cases').sections
      .find((section: { heading: string }) => section.heading === 'חתימה בעמדה: בדלפק, בקופה ועל טאבלט')
    expect(kiosk.paragraphs.join(' ')).toContain('"טופס לשליחה חוזרת"')
    expect(kiosk.figures).toEqual([SIGNATURE_SCREENSHOTS.reFillableSetting])
    // The blog renderer draws a section's figures as sized, lazy pictures with
    // captions, offering the WebP (or its AVIF/WebP copies) before the JPEG.
    const renderer = read('pages/blog/[slug].vue')
    expect(renderer).toContain('v-for="figure in section.figures || []"')
    expect(renderer).toMatch(/<source :srcset="publicAssetUrl\(figure\.webp\)" type="image\/webp">|<CaptureSources\s+:jpg="figure\.jpg"\s+:webp="figure\.webp"/)
    expect(renderer).toMatch(/:width="figure\.width"\s+:height="figure\.height"/)
    expect(renderer).toContain('{{ figure.caption }}')
  })

  it('records the re-check of the two feature pages', () => {
    for (const path of ['/features/digital-signature', '/features/send-for-signature']) {
      const entry = STATIC_PAGE_PROVENANCE[path]
      expect(entry.lastVerified, path).toBe('2026-10-16')
      expect(entry.capabilities, path).toContain('document-signing-pdf')
      expect(entry.capabilities, path).toContain('signing-certificate-and-evidence')
    }
  })
})
