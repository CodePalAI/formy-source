/*
| Formy — the one PDF layout fact an author still has to decide about.
|
| Measured pagination fits every page to A4 by itself, with a single exception:
| a block taller than a whole page has no page to move to, so the print engine
| cuts it. A customer hit exactly this and could only see the symptom — a PDF
| with more sheets than the preview promised, one of them cut mid-clause.
|
| These are source invariants rather than a mounted component, in the style of
| `form-editor-preview-live-fill.test.ts`: the wiring is what breaks by
| accident, and mounting the whole editor preview to assert on a notice bar
| costs far more than it pins.
*/

import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import he from '../../i18n/lang/he.json'
import en from '../../i18n/lang/en.json'

const read = (relative: string) =>
  readFileSync(fileURLToPath(new URL(relative, import.meta.url)), 'utf8')

const preview = read('../../components/open/forms/components/form-components/FormEditorPreview.vue')
const renderer = read('../../components/open/forms/components/form-components/PdfDocumentRenderer.vue')

/** Lift a top-level `function name() {}` out of an SFC so it can be run for real. */
function extractFunction(src: string, name: string): string {
  const start = src.indexOf(`function ${name}(`)
  if (start === -1) throw new Error(`${name}() not found`)

  let parens = 0
  let bodyStart = -1
  for (let i = src.indexOf('(', start); i < src.length; i++) {
    if (src[i] === '(') parens++
    else if (src[i] === ')') {
      parens--
      if (parens === 0) {
        bodyStart = src.indexOf('{', i)
        break
      }
    }
  }
  if (bodyStart === -1) throw new Error(`${name}() has no body`)

  let depth = 0
  for (let i = bodyStart; i < src.length; i++) {
    if (src[i] === '{') depth++
    else if (src[i] === '}') {
      depth--
      if (depth === 0) return src.slice(start, i + 1)
    }
  }
  throw new Error(`${name}() is unbalanced`)
}

// eslint-disable-next-line no-new-func
const blockLabel = new Function(`${extractFunction(renderer, 'blockLabel')}; return blockLabel`)()

describe('naming the block that will be cut', () => {
  it('prefers the author-given field label', () => {
    expect(blockLabel({ name: 'הצהרת סטודנט', content: '<p>ignored</p>' })).toBe('הצהרת סטודנט')
  })

  it('falls back to the opening words of a rich-text block, which has no label', () => {
    // Rich text is what actually overflows, and it carries only HTML. An author
    // recognises the opening clause instantly; a block id tells them nothing.
    expect(blockLabel({ content: '<p><strong>מסמך זה</strong> מהווה בקשה</p>' }))
      .toBe('מסמך זה מהווה בקשה')
  })

  it('decodes entities and collapses whitespace so the quote reads naturally', () => {
    expect(blockLabel({ content: '<p>תנאים\n\n  &amp; הגבלות&nbsp;נוספות</p>' }))
      .toBe('תנאים & הגבלות נוספות')
  })

  it('truncates a long opening rather than spilling a paragraph into the bar', () => {
    const label = blockLabel({ content: `<p>${'א'.repeat(200)}</p>` })
    expect(label.endsWith('…')).toBe(true)
    expect(label.length).toBeLessThanOrEqual(41)
  })

  it('returns an empty label when there is genuinely no text to quote', () => {
    // An image-only block, for instance. The message has to read correctly
    // without a name, which is what `oversized_block_title_unnamed` is for.
    expect(blockLabel({})).toBe('')
    expect(blockLabel(null)).toBe('')
    expect(blockLabel({ content: '<img src="x.png">' })).toBe('')
  })

  it('does not mistake tag names for content', () => {
    expect(blockLabel({ content: '<div><span></span></div>' })).toBe('')
  })
})

describe('oversized-block wiring', () => {
  it('reports the offending blocks up from the renderer, not just a boolean', () => {
    expect(renderer).toMatch(/emit\('update:layout-warnings'/)
    expect(renderer).toMatch(/blocks:\s*oversized \? blocks : \[\]/)
    // Naming the block is only possible because the pack loop records it.
    expect(renderer).toMatch(/oversizedBlocks\.value = oversized/)
  })

  it('clears the warning when the document changes', () => {
    // Otherwise a stale block name survives into a form that no longer has it.
    const restart = extractFunction(renderer, 'restartMeasurement')
    expect(restart).toMatch(/oversizedBlocks\.value = \[\]/)
  })

  it('is listened to by the editor preview and shown as a notice', () => {
    expect(preview).toMatch(/@update:layout-warnings="pdfLayoutWarnings = \$event"/)
    expect(preview).toMatch(/data-testid="pdf-oversized-block-notice"/)
    expect(preview).toMatch(/v-if="hasOversizedPdfBlock"/)
  })

  it('states the printed sheet count, which is the number the author was surprised by', () => {
    expect(preview).toMatch(/sheets:\s*pdfLayoutWarnings\?\.sheets/)
    expect(preview).toMatch(/pages:\s*pdfPageList\.length/)
  })

  it('is advice, not an error — the form is still perfectly usable', () => {
    expect(preview).toMatch(/data-testid="pdf-oversized-block-notice"/)
    const notice = preview.slice(preview.indexOf('pdf-oversized-block-notice') - 600)
    expect(notice).toMatch(/role="status"/)
    expect(notice).not.toMatch(/role="alert"/)
  })
})

describe('oversized-block copy', () => {
  const keys = ['oversized_block_title', 'oversized_block_title_unnamed', 'oversized_block_hint']

  it('exists in both locales', () => {
    for (const key of keys) {
      expect((he as any).editor.preview.pdf[key], `he.${key}`).toBeTruthy()
      expect((en as any).editor.preview.pdf[key], `en.${key}`).toBeTruthy()
    }
  })

  it('interpolates the same placeholders in both locales', () => {
    const placeholders = (value: string) =>
      [...value.matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort()

    for (const key of keys) {
      expect(placeholders((he as any).editor.preview.pdf[key]))
        .toEqual(placeholders((en as any).editor.preview.pdf[key]))
    }
  })

  it('tells the author what to do, not merely what is wrong', () => {
    // The hint has to name both remedies: shorten, or split with a page break.
    expect((he as any).editor.preview.pdf.oversized_block_hint).toContain('מעבר עמוד')
    expect((en as any).editor.preview.pdf.oversized_block_hint).toContain('page break')
  })
})
