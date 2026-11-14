import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import he from '../../i18n/lang/he.json'
import en from '../../i18n/lang/en.json'

/**
 * An autosave refused for validation must tell the author which field to fix.
 *
 * Production, 2026-09-24: one author's autosaves were refused 77 times over
 * about forty minutes. In silent mode the editor stored the per-field errors
 * but only turned the save pill red, so she never learned that a single field
 * blocked every save. The field-named messages the API now returns reached
 * nobody unless the pill was clicked.
 */
const editorSource = readFileSync(
  resolve(__dirname, '../../components/open/forms/components/FormEditor.vue'),
  'utf8',
)

describe('FormEditor autosave validation notice', () => {
  const handler = editorSource.slice(
    editorSource.indexOf('const presentValidationSaveFailure ='),
    editorSource.indexOf('const handleMissingFormError ='),
  )

  it('notifies on a silent validation failure instead of only colouring the pill', () => {
    expect(handler).toMatch(/if \(mode !== 'silent'\) \{\s*showValidationErrors\(saveIntentForMode\(mode\)\)\s*\} else \{\s*notifyAutosaveValidationFailure\(responseErrors\)/)
  })

  it('names the first field, offers the full explanation, and does not repeat for the same errors', () => {
    const notifier = editorSource.slice(
      editorSource.indexOf('const notifyAutosaveValidationFailure ='),
      editorSource.indexOf('const presentValidationSaveFailure ='),
    )

    expect(notifier).toContain('if (signature === autosaveValidationNoticeSignature) return')
    expect(notifier).toContain("t('editor.save_errors.autosave_blocked_field', { name: fieldName })")
    expect(notifier).toContain('onClick: () => showValidationErrors(null)')
    // A successful save re-arms the notice for the next, different problem.
    expect(editorSource).toMatch(/watch\(\(\) => workingFormStore\.lastSavedAt, \(\) => \{\s*autosaveValidationNoticeSignature = null/)
  })

  it('ships the notice copy in Hebrew and English', () => {
    for (const locale of [he, en]) {
      const copy = (locale as any).editor.save_errors
      expect(copy.autosave_blocked_title).toBeTruthy()
      expect(copy.autosave_blocked_field).toContain('{name}')
      expect(copy.autosave_blocked_generic).toBeTruthy()
      expect(copy.autosave_blocked_action).toBeTruthy()
    }
  })
})
