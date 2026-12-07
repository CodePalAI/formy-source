import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import he from '../../i18n/lang/he.json'
import en from '../../i18n/lang/en.json'

/**
 * A form can disappear while its editor is still open — deleted in another tab,
 * or by a teammate in the same workspace. Autosave then keeps PUTing the dead
 * id every couple of seconds. In production this surfaced as an unhandled
 * `FetchError: [PUT] "https://formy.co.il/api/open/forms/116": 404 Not Found`
 * reported to Sentry, plus the generic "לא הצלחנו לשמור" pill, which tells the
 * user nothing about what actually happened.
 *
 * 404 is terminal for an editor session: there is no id left to write to, so
 * retrying can only produce more dead requests. It must be handled like the
 * plan-limit block — explain it, stop the loop, and do NOT report it as a bug.
 */
const editorSource = readFileSync(
  resolve(__dirname, '../../components/open/forms/components/FormEditor.vue'),
  'utf8',
)

describe('FormEditor handles a deleted form', () => {
  it('classifies a 404 save response as a missing form', () => {
    expect(editorSource).toMatch(
      /const isFormMissingError = \(error\) => \{[\s\S]*?status === 404/,
    )
  })

  it('handles the 404 before the generic capture-and-rethrow path', () => {
    const catchBlock = editorSource.slice(
      editorSource.indexOf("logEditorEvent('runSilentSave:start'"),
      editorSource.indexOf("logEditorEvent('runSilentSave:finished'"),
    )
    expect(catchBlock).toContain('isFormMissingError(error)')
    expect(catchBlock.indexOf('isFormMissingError(error)')).toBeLessThan(
      catchBlock.indexOf('captureException(error)'),
    )
    expect(catchBlock).toMatch(
      /if \(isFormMissingError\(error\)\) \{\s*handleMissingFormError\(mode\)\s*return null/,
    )
  })

  it('opens a persistent, non-retryable explanation instead of a generic toast', () => {
    expect(editorSource).toMatch(
      /const handleMissingFormError = \(mode\) => \{[\s\S]*?presentSaveFailure\(\{ status: 404 \}, mode, \{ force: true \}\)/,
    )
    expect(editorSource).toMatch(
      /validationErrorResponse\.value = \{ failure \}[\s\S]*?showValidationErrors\(retryIntent\)/,
    )
  })

  it('stops the autosave loop so the dead id is never retried', () => {
    expect(editorSource).toMatch(
      /const handleMissingFormError = \(mode\) => \{\s*autosaveBlockedByMissingForm = true/,
    )
    expect(editorSource).toMatch(
      /if \(autosaveBlockedByMissingForm\) \{[\s\S]*?scheduleAutosave:skip:formMissing[\s\S]*?return/,
    )
    expect(editorSource).toMatch(
      /!autosaveDirtySinceLastSave \|\| autosaveBlockedByPlanLimit \|\| autosaveBlockedByMissingForm/,
    )
  })

  it('ships the copy in both locales', () => {
    expect(he.editor.save_errors.failure_form_missing).toBeTruthy()
    expect(en.editor.save_errors.failure_form_missing).toBeTruthy()
    expect(en.editor.save_errors.failure_form_missing).not.toBe(
      he.editor.save_errors.failure_form_missing,
    )
  })
})
