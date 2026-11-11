import { createHash } from 'node:crypto'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  RENTAL_EXTENSION_PDF_PATH,
  RENTAL_EXTENSION_PDF_DOWNLOAD_NAME,
  buildDocHtml,
  buildPlainText,
  emptyForm,
} from '../../data/seo/rental-extension-appendix.js'

// public/files/rental-extension-appendix.pdf is a COMMITTED artefact rendered by
// `npm run seo:rental:pdf` from data/seo/rental-extension-appendix.js. It is the
// one-click download served to the property's best-converting queries
// ('טופס הארכת חוזה שכירות pdf', 'נספח הארכת חוזה שכירות pdf'), and it is a legal
// document, so the file and the נוסח it was rendered from must never drift apart.
//
// If this test fails because BLANK_DOC_SHA256 no longer matches, the נוסח changed:
//   1. re-read the new text and confirm it is still legally accurate,
//   2. run `npm run seo:rental:pdf`,
//   3. commit the regenerated PDF and update BLANK_DOC_SHA256 below.
// Never update the hash without regenerating the file — that is exactly the
// silent divergence this guard exists to prevent.

const clientRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const pdfFile = resolve(clientRoot, 'public', RENTAL_EXTENSION_PDF_PATH.replace(/^\//, ''))

const BLANK_DOC_SHA256 = '3e4855a5eb5bda1a278d638178a7c72205e63e07c77e2f143387a72dd5388d0d'

describe('rental extension appendix — static PDF contract', () => {
  it('the blank נוסח has not changed without the PDF being regenerated', () => {
    const actual = createHash('sha256').update(buildPlainText(emptyForm()), 'utf8').digest('hex')
    expect(actual).toBe(BLANK_DOC_SHA256)
  })

  it('ships a real, non-empty PDF at the advertised path', () => {
    expect(existsSync(pdfFile)).toBe(true)
    const bytes = readFileSync(pdfFile)
    expect(bytes.subarray(0, 5).toString('latin1')).toBe('%PDF-')
    // A one-page A4 Hebrew document with an embedded font subset. Guards against a
    // truncated/placeholder file being committed.
    expect(statSync(pdfFile).size).toBeGreaterThan(10_000)
  })

  it('advertises a Hebrew download filename and an ASCII URL', () => {
    expect(RENTAL_EXTENSION_PDF_PATH).toMatch(/^\/files\/[a-z0-9-]+\.pdf$/)
    expect(RENTAL_EXTENSION_PDF_DOWNLOAD_NAME).toMatch(/\.pdf$/)
    expect(RENTAL_EXTENSION_PDF_DOWNLOAD_NAME).toContain('הארכת')
  })

  it('renders the blank document as a printable form, not an empty page', () => {
    const text = buildPlainText(emptyForm())
    expect(text).toContain('נספח הארכת חוזה שכירות')
    // Empty fields must degrade to fill-by-hand rules — that is what the
    // "להדפסה" / blank-form searchers came for.
    expect(text).toContain('____________')
    expect(text).toContain('ולראיה באו הצדדים על החתום')
    expect(text).toContain('חתימת המשכיר')
    expect(text).toContain('חתימת השוכר')
  })

  it('keeps the pdf render free of screen-only chrome and print bootstrapping', () => {
    const pdfHtml = buildDocHtml(emptyForm(), { mode: 'pdf' })
    expect(pdfHtml).not.toContain('window.print()')
    expect(pdfHtml).not.toContain('toolbar')
    // The print variant, by contrast, must still auto-open the print dialog.
    expect(buildDocHtml(emptyForm(), { mode: 'print' })).toContain('window.print()')
    // Word needs the office namespace to open the HTML payload as an editable .doc.
    expect(buildDocHtml(emptyForm(), { mode: 'word' })).toContain('urn:schemas-microsoft-com:office:word')
  })

  it('is deterministic on an empty form so SSR and hydration cannot diverge', () => {
    // The component is deliberately not wrapped in <ClientOnly>; a locale/date lookup
    // on the initial render would produce a different string on the server.
    expect(buildPlainText(emptyForm())).toBe(buildPlainText(emptyForm()))
    expect(buildDocHtml(emptyForm(), { mode: 'word' })).toBe(buildDocHtml(emptyForm(), { mode: 'word' }))
  })
})
