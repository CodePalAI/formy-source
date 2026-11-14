import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

/**
 * Editor panel contract for upload fields in the PDF export.
 *
 * Uploads used to be advertised as "not supported in PDF" and had no display
 * controls at all. They now print whenever they carry a value, which opens two
 * settings that were previously unreachable — so the panel has to explain the
 * behaviour and must not offer a mode that would make the field disappear.
 */
const source = readFileSync(
  resolve(__dirname, '../../components/open/forms/fields/components/PdfDisplayOptions.vue'),
  'utf8',
)

const en = JSON.parse(readFileSync(resolve(__dirname, '../../i18n/lang/en.json'), 'utf8'))
const he = JSON.parse(readFileSync(resolve(__dirname, '../../i18n/lang/he.json'), 'utf8'))
const pdfDisplay = (locale: Record<string, any>) => locale.editor.field_options.pdf_display

describe('PdfDisplayOptions — upload fields', () => {
  it('no longer calls uploads unsupported', () => {
    expect(source).not.toContain('type_files')
    expect(pdfDisplay(en).type_files).toBeUndefined()
    expect(pdfDisplay(he).type_files).toBeUndefined()
  })

  it('explains what an upload actually does in the PDF', () => {
    expect(source).toContain('isFileUpload')
    expect(source).toContain('pdf_display.files_note')
    for (const locale of [en, he]) {
      expect(typeof pdfDisplay(locale).files_note).toBe('string')
      expect(pdfDisplay(locale).files_note.length).toBeGreaterThan(20)
    }
  })

  // `pdf_only` hides the field from the web form. On an upload that leaves a
  // field nobody can fill and nothing to print — invisible everywhere.
  it('withholds pdf_only from uploads', () => {
    expect(source).toMatch(/if \(!isFileUpload\.value\)[\s\S]{0,200}mode_pdf_only/)
  })

  it('shows a stale pdf_only upload as the default rather than blank', () => {
    expect(source).toMatch(/value === 'pdf_only'[\s\S]{0,80}isFileUpload\.value \? 'both'/)
  })

  it('still offers width and mode controls to uploads', () => {
    // Both controls hang off `!isIncompatible`, and an upload is no longer
    // incompatible — so neither may be gated on the file check.
    expect(source).not.toMatch(/v-if="!isFileUpload"/)
    expect(source).toContain('v-if="!isIncompatible"')
  })
})
