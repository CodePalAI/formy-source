#!/usr/bin/env node
// build-rental-guarantee-pdf.mjs — render the BLANK כתב ערבות לחוזה שכירות to
// client/public/files/rental-guarantee-letter.pdf, and the blank Word file to
// client/public/files/rental-guarantee-letter.doc.
//
//   npm run seo:rental:guarantee:pdf
//
// Same approach as build-rental-extension-pdf.mjs: Chrome's print engine lays out RTL
// Hebrew with ID numbers and amounts correctly, so it runs once here and the result is
// committed and served as a plain <a download>. The source of truth is
// data/seo/rental-guarantee-letter.js, and test/unit/rental-guarantee-letter-contract.test.ts
// fails if the files and the נוסח drift apart.
//
// Requires a local Chrome/Chromium. Not wired into `build`: CI has no browser, and the
// document only changes when the נוסח changes.

import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  buildBlankWordFile,
  buildDocHtml,
  emptyForm,
  RENTAL_GUARANTEE_PDF_PATH,
  RENTAL_GUARANTEE_WORD_PATH,
} from '../../data/seo/rental-guarantee-letter.js'

const __dirname = dirname(fileURLToPath(import.meta.url))
const CLIENT_ROOT = resolve(__dirname, '../..')
const OUT_FILE = join(CLIENT_ROOT, 'public', RENTAL_GUARANTEE_PDF_PATH.replace(/^\//, ''))
const WORD_OUT_FILE = join(CLIENT_ROOT, 'public', RENTAL_GUARANTEE_WORD_PATH.replace(/^\//, ''))

const CHROME_CANDIDATES = [
  process.env.CHROME_BIN,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
].filter(Boolean)

const findChrome = () => {
  const hit = CHROME_CANDIDATES.find((p) => existsSync(p))
  if (hit) return hit
  console.error('error: no Chrome/Chromium found. Set CHROME_BIN to a browser binary.')
  process.exit(1)
}

const main = () => {
  const chrome = findChrome()
  const work = mkdtempSync(join(tmpdir(), 'formy-guarantee-pdf-'))
  const htmlPath = join(work, 'guarantee.html')

  // 'pdf' mode = the document with no screen chrome and no print-dialog bootstrap.
  writeFileSync(htmlPath, buildDocHtml(emptyForm(), { mode: 'pdf' }), 'utf8')
  mkdirSync(dirname(OUT_FILE), { recursive: true })

  execFileSync(chrome, [
    '--headless=new',
    '--disable-gpu',
    '--no-sandbox',
    '--no-pdf-header-footer',
    `--print-to-pdf=${OUT_FILE}`,
    `file://${htmlPath}`,
  ], { stdio: 'inherit' })

  rmSync(work, { recursive: true, force: true })

  if (!existsSync(OUT_FILE)) {
    console.error(`error: failed to write ${OUT_FILE}`)
    process.exit(1)
  }
  const bytes = readFileSync(OUT_FILE)
  if (bytes.subarray(0, 4).toString('latin1') !== '%PDF') {
    console.error(`error: ${OUT_FILE} is not a PDF`)
    process.exit(1)
  }
  console.log(`wrote public${RENTAL_GUARANTEE_PDF_PATH}  ${bytes.length} B`)

  // The blank Word file needs no browser: it is the same HTML payload the generator's
  // Word button saves for an empty form.
  writeFileSync(WORD_OUT_FILE, buildBlankWordFile(), 'utf8')
  console.log(`wrote public${RENTAL_GUARANTEE_WORD_PATH}  ${readFileSync(WORD_OUT_FILE).length} B`)
  console.log('Commit the regenerated files together with any change to data/seo/rental-guarantee-letter.js.')
}

main()
