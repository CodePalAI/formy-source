#!/usr/bin/env node
// build-rental-extension-pdf.mjs — render the BLANK נספח הארכת חוזה שכירות to
// client/public/files/rental-extension-appendix.pdf, and the blank Word file to
// client/public/files/rental-extension-appendix.doc.
//
//   npm run seo:rental:pdf
//
// WHY a committed static file rather than client-side PDF generation:
//   'טופס הארכת חוזה שכירות pdf' and 'נספח הארכת חוזה שכירות pdf' are the queries this
//   page converts on, and they ask for a *file*. Generating a real PDF in the browser
//   would mean shipping a PDF engine plus an embedded Hebrew font and hand-rolling bidi
//   for a legal document full of dates, ID numbers and amounts — the exact place where a
//   mis-ordered digit is not a cosmetic bug. Chrome's own print engine already lays out
//   RTL Hebrew correctly, so we run it once, check the result, and commit it. The
//   download is then a plain <a download>: one click, no JavaScript, and crawlable.
//
// Same toolchain contract as scripts/seo/build-og-cards.mjs: the source of truth is a
// module under data/seo/, the rendered asset is committed, and a unit test
// (test/unit/rental-extension-pdf-contract.test.ts) fails if the two drift apart.
//
// Requires a local Chrome/Chromium. Not wired into `build` — CI has no browser, and the
// document only changes when the נוסח in data/seo/rental-extension-appendix.js changes.

import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  buildBlankWordFile,
  buildDocHtml,
  emptyForm,
  RENTAL_EXTENSION_PDF_PATH,
  RENTAL_EXTENSION_WORD_PATH,
} from '../../data/seo/rental-extension-appendix.js'

const __dirname = dirname(fileURLToPath(import.meta.url))
const CLIENT_ROOT = resolve(__dirname, '../..')
const OUT_FILE = join(CLIENT_ROOT, 'public', RENTAL_EXTENSION_PDF_PATH.replace(/^\//, ''))
const WORD_OUT_FILE = join(CLIENT_ROOT, 'public', RENTAL_EXTENSION_WORD_PATH.replace(/^\//, ''))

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
  const work = mkdtempSync(join(tmpdir(), 'formy-rental-pdf-'))
  const htmlPath = join(work, 'appendix.html')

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
  console.log(`wrote public${RENTAL_EXTENSION_PDF_PATH}  ${bytes.length} B`)

  // The blank Word file needs no browser: it is the same HTML payload the generator's
  // Word button saves, so it is written straight from the shared module.
  writeFileSync(WORD_OUT_FILE, buildBlankWordFile(), 'utf8')
  console.log(`wrote public${RENTAL_EXTENSION_WORD_PATH}  ${readFileSync(WORD_OUT_FILE).length} B`)
  console.log('Commit the regenerated PDF together with any change to data/seo/rental-extension-appendix.js.')
}

main()
