/*
  The one contract that spans two languages.

  A printable document repaginates itself against its own real layout, then sets
  `data-pdf-paginated="ready"` on <html>. Everything that captures that document
  has to wait for the signal, or it captures the half-corrected version — which
  is the estimate-based pagination this whole change set exists to replace.

  Two of the three waiters live in JavaScript and import the constants. The
  third is `BrowsershotPdfDriver`, which runs in PHP and therefore has to spell
  the predicate out as a string. Nothing in either language's type system
  connects them, so renaming the constant here would leave the PHP driver
  waiting for an attribute that is never set: submission PDFs would stall for
  the full timeout and then silently fall back to the estimate. That failure is
  invisible — the PDF still renders, just wrongly paginated.

  So the comparison is made explicitly, here.
*/
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'

import {
  PDF_PAGINATED_ATTR,
  PDF_PAGINATED_READY,
} from '../../lib/forms/pdf/measuredPagination.js'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')
const driverPath = resolve(repoRoot, 'api/app/Services/Pdf/BrowsershotPdfDriver.php')
const driver = readFileSync(driverPath, 'utf8')

const predicate = driver.match(/PAGINATED_PREDICATE\s*=\s*"([^"]+)"/)?.[1] ?? ''

describe('the ready signal the PHP driver waits for', () => {
  it('is declared where this test can find it', () => {
    expect(predicate, `no PAGINATED_PREDICATE in ${driverPath}`).not.toBe('')
  })

  it('waits for the attribute JavaScript actually sets', () => {
    expect(predicate).toContain(`getAttribute('${PDF_PAGINATED_ATTR}')`)
  })

  it('waits for the value JavaScript actually sets it to', () => {
    expect(predicate).toContain(`=== '${PDF_PAGINATED_READY}'`)
  })

  it('reads it off the element JavaScript sets it on', () => {
    // `documentElement`, not `body` — the script sets it on <html> so the
    // attribute survives any body-level re-rendering.
    expect(predicate).toContain('document.documentElement')
  })

  it('allows the document longer to settle than the document allows itself', () => {
    // The in-page script gives up after 5s and declares itself ready anyway, so
    // the driver must wait past that or it will time out on a document that was
    // about to answer. A driver timeout is not a broken PDF, but it is a slow
    // one and a misleading log line.
    const timeout = Number(driver.match(/PAGINATION_TIMEOUT_MS\s*=\s*(\d+)/)?.[1] ?? 0)

    expect(timeout).toBeGreaterThan(5000)
  })
})
