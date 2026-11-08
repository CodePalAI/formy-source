import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'
import { PDFDocument } from 'pdf-lib'

const source = new URL('../../data/seo/work-log-blank.html', import.meta.url)
const output = new URL('../../public/files/work-log-blank.pdf', import.meta.url)
const browser = await chromium.launch()

try {
  const page = await browser.newPage()
  await page.goto(source.href)
  await page.evaluate(() => document.fonts.ready)
  const fontReady = await page.evaluate(() => document.fonts.check('12px Heebo'))
  if (!fontReady) throw new Error('The printable Hebrew font did not load')
  const bytes = await page.pdf({ format: 'A4', preferCSSPageSize: true, printBackground: true })
  const pdf = await PDFDocument.load(bytes)
  if (pdf.getPageCount() !== 1) throw new Error('The blank work log must fit one A4 page')
  pdf.setTitle('יומן עבודה יומי - דף ריק להדפסה')
  pdf.setSubject('Original blank Hebrew daily work log; not a completed submission')
  // Pin metadata so rebuilding unchanged source does not create timestamp-only diffs.
  pdf.setCreationDate(new Date('2026-09-06T00:00:00Z'))
  pdf.setModificationDate(new Date('2026-09-06T00:00:00Z'))
  writeFileSync(output, await pdf.save())
  if (readFileSync(output).subarray(0, 4).toString() !== '%PDF') throw new Error('Invalid PDF output')
  console.log(`Wrote ${fileURLToPath(output)} (one A4 page)`)
}
finally {
  await browser.close()
}
