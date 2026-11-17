import { createHash } from 'node:crypto'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  BLANK,
  OBLIGATIONS,
  RENTAL_GUARANTEE_PDF_DOWNLOAD_NAME,
  RENTAL_GUARANTEE_PDF_PATH,
  RENTAL_GUARANTEE_WORD_DOWNLOAD_NAME,
  RENTAL_GUARANTEE_WORD_PATH,
  buildBlankWordFile,
  buildClauses,
  buildDocHtml,
  buildPlainText,
  buildSigners,
  emptyForm,
} from '../../data/seo/rental-guarantee-letter.js'

// public/files/rental-guarantee-letter.pdf and .doc are COMMITTED artefacts rendered by
// `npm run seo:rental:guarantee:pdf` from data/seo/rental-guarantee-letter.js. They are the
// downloads /blog/rental-guarantor-guide offers, and a guarantee is a legal document, so
// the files and the נוסח they were rendered from must never drift apart.
//
// If BLANK_DOC_SHA256 no longer matches, the נוסח changed:
//   1. re-read the new text against חוק הערבות and confirm it is still accurate,
//   2. run `npm run seo:rental:guarantee:pdf`,
//   3. commit the regenerated files and update BLANK_DOC_SHA256 below.
// Never update the hash without regenerating the files.

const clientRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const publicFile = (path: string) => resolve(clientRoot, 'public', path.replace(/^\//, ''))

const BLANK_DOC_SHA256 = '1764894cb78f519ea960480f83c3a7f673cd9510960eee1b4b5b99e6b2011950'

const filledForm = () => ({
  ...emptyForm(),
  guarantorName: 'דנה לוי',
  landlordName: 'משה כהן',
  tenantName: 'יוסי ישראלי',
  capAmount: '24000',
})

describe('rental guarantee letter — static files contract', () => {
  it('the blank נוסח has not changed without the files being regenerated', () => {
    const actual = createHash('sha256').update(buildPlainText(emptyForm()), 'utf8').digest('hex')
    expect(actual).toBe(BLANK_DOC_SHA256)
  })

  it('ships a real one-page PDF at the advertised path', () => {
    const pdfFile = publicFile(RENTAL_GUARANTEE_PDF_PATH)
    expect(existsSync(pdfFile)).toBe(true)
    const bytes = readFileSync(pdfFile)
    expect(bytes.subarray(0, 5).toString('latin1')).toBe('%PDF-')
    expect(statSync(pdfFile).size).toBeGreaterThan(10_000)
    // A guarantee that spills onto a second page invites a signature on page 1 only.
    expect(bytes.toString('latin1').match(/\/Type\s*\/Page[^s]/g)).toHaveLength(1)
  })

  it('ships the blank Word file byte for byte as the generator saves it', () => {
    expect(readFileSync(publicFile(RENTAL_GUARANTEE_WORD_PATH), 'utf8')).toBe(buildBlankWordFile())
    expect(buildBlankWordFile()).toContain('lang="he" dir="rtl"')
  })

  it('advertises Hebrew download filenames and ASCII URLs', () => {
    expect(RENTAL_GUARANTEE_PDF_PATH).toMatch(/^\/files\/[a-z0-9-]+\.pdf$/)
    expect(RENTAL_GUARANTEE_WORD_PATH).toMatch(/^\/files\/[a-z0-9-]+\.doc$/)
    expect(RENTAL_GUARANTEE_PDF_DOWNLOAD_NAME).toMatch(/ערבות.*\.pdf$/)
    expect(RENTAL_GUARANTEE_WORD_DOWNLOAD_NAME).toMatch(/ערבות.*\.doc$/)
  })

  it('renders the blank document as a printable form, signed by the guarantor alone', () => {
    const text = buildPlainText(emptyForm())
    expect(text).toContain('כתב ערבות לחוזה שכירות')
    expect(text).toContain(BLANK)
    expect(text).toContain('ולראיה באתי על החתום')
    // חוק הערבות ס' 3: the guarantor's own undertaking creates the guarantee.
    expect(buildSigners(emptyForm())).toEqual(['חתימת הערב'])
  })

  it('keeps the pdf render free of screen-only chrome and print bootstrapping', () => {
    const pdfHtml = buildDocHtml(emptyForm(), { mode: 'pdf' })
    expect(pdfHtml).not.toContain('window.print()')
    expect(pdfHtml).not.toContain('toolbar')
    expect(buildDocHtml(emptyForm(), { mode: 'print' })).toContain('window.print()')
    expect(buildDocHtml(emptyForm(), { mode: 'word' })).toContain('urn:schemas-microsoft-com:office:word')
  })

  it('is deterministic on an empty form so SSR and hydration cannot diverge', () => {
    expect(buildPlainText(emptyForm())).toBe(buildPlainText(emptyForm()))
    expect(buildDocHtml(emptyForm(), { mode: 'word' })).toBe(buildDocHtml(emptyForm(), { mode: 'word' }))
  })
})

describe('rental guarantee letter — legal substance', () => {
  it('limits the guarantee to the listed obligations and an agreed total', () => {
    // חוק הערבות ס' 4(ג): a guarantee limited in scope binds only within the limit.
    const clauses = buildClauses(filledForm())
    expect(clauses[2]).toContain('(א) דמי השכירות')
    expect(clauses[2]).toContain('(ד) הסכומים שהשוכר יחויב בהם')
    expect(clauses[3]).toContain('24,000 ש"ח, לכל החיובים שבסעיף 3 יחד')
    expect(clauses[3]).toContain('ריבית, הפרשי הצמדה והוצאות')
  })

  it('letters only the obligations that were ticked, and leaves a line when none were', () => {
    const someOff = { ...filledForm(), coverRepairs: false }
    expect(buildClauses(someOff)[2]).not.toContain('תיקון ליקויים')
    expect(buildClauses(someOff)[2]).toContain('(ג) הסכומים שהשוכר יחויב בהם')
    const noneOn = Object.fromEntries(OBLIGATIONS.map(o => [o.id, false]))
    expect(buildClauses({ ...filledForm(), ...noneOn })[2]).toContain(`לפי חוזה השכירות: ${BLANK}.`)
  })

  it('never computes the 25י(ב) cap: it does not apply to a personal guarantor', () => {
    const text = buildPlainText(filledForm())
    expect(text).not.toMatch(/שלושה חודשים|שליש|25י/)
  })

  it('binds the guarantor to later increases and extensions only with his signature (ס\' 5(ב))', () => {
    const lease = buildClauses({ ...filledForm(), period: 'lease' })[4]
    expect(lease).toContain('יחייבו אותי רק אם אחתום עליהם')
    const extensions = buildClauses({ ...filledForm(), period: 'extensions' })[4]
    expect(extensions).toContain('וגם בהארכה של תקופת השכירות לפי חוזה השכירות')
    expect(extensions).toContain('לא תעלה על הסכום שבסעיף 4')
    expect(extensions).toContain('יחייב אותי רק אם אחתום עליו')
    expect(buildClauses({ ...filledForm(), period: 'blank' })[4]).toBe(`הערבות חלה על חיובי השוכר בתקופה: ${BLANK}.`)
  })

  it('keeps the demand-on-the-tenant-first rule of ס\' 8 and waives nothing', () => {
    const text = buildPlainText(filledForm())
    expect(text).toContain('לפני שדרש את קיומו מהשוכר, אלא במקרים שבהם סעיף 8 לחוק הערבות, התשכ"ז-1967, מתיר זאת')
    expect(text).not.toMatch(/מוותר|ויתור/)
  })
})
