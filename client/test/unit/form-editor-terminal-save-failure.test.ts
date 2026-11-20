import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import he from '../../i18n/lang/he.json'
import en from '../../i18n/lang/en.json'
import { classifyFormSaveFailure } from '../../lib/forms/form-save-errors.js'

/**
 * Autosave must stop after a save that cannot succeed on retry.
 *
 * `classifyFormSaveFailure` is already the single source of truth for whether
 * a failure is retryable, but the autosave loop used to enumerate its stop
 * conditions by status — one flag for the plan limit, one for a deleted form.
 * Anything else classified as terminal kept the loop alive, so the editor
 * re-sent the identical doomed request every couple of seconds.
 *
 * In production this surfaced as a repeating
 * `FetchError: [PUT] "https://formy.co.il/api/open/forms/235": 403` in Sentry:
 * a visitor without edit rights on a `/forms/{slug}/edit` URL, whose autosave
 * hammered the API with a request that could never be authorised. 413 was
 * latently in the same class.
 *
 * The fix derives the stop condition from `canRetry`, so the loop and the
 * classifier can no longer drift apart.
 */
const editorSource = readFileSync(
  resolve(__dirname, '../../components/open/forms/components/FormEditor.vue'),
  'utf8',
)

describe('FormEditor stops autosaving after a terminal failure', () => {
  it('treats permission and payload rejections as non-retryable', () => {
    // Behavioural anchor: these are the statuses the gate must act on.
    expect(classifyFormSaveFailure({ status: 403 }).canRetry).toBe(false)
    expect(classifyFormSaveFailure({ status: 403 }).kind).toBe('permission')
    expect(classifyFormSaveFailure({ status: 413 }).canRetry).toBe(false)
    expect(classifyFormSaveFailure({ status: 404 }).canRetry).toBe(false)
  })

  it('keeps genuinely transient failures retryable', () => {
    // The gate must not freeze the editor on a blip.
    for (const status of [429, 500, 503, 504]) {
      expect(classifyFormSaveFailure({ status }).canRetry).toBe(true)
    }
    expect(classifyFormSaveFailure({}, { isOnline: false }).canRetry).toBe(true)
  })

  it('derives the block from the classification, not from a status list', () => {
    expect(editorSource).toMatch(
      /if \(failure\.canRetry === false\) \{\s*autosaveBlockedByTerminalFailure = true/,
    )
    // A bare `status === 403` branch would mean the enumeration bug came back.
    expect(editorSource).not.toMatch(/errorStatus === 403|status === 403/)
  })

  it('gates both autosave entry points', () => {
    expect(editorSource).toMatch(
      /if \(autosaveBlockedByTerminalFailure\) \{[\s\S]*?scheduleAutosave:skip:terminalFailure[\s\S]*?return/,
    )
    expect(editorSource).toMatch(
      /!autosaveDirtySinceLastSave \|\| autosaveBlockedByPlanLimit \|\| autosaveBlockedByMissingForm \|\| autosaveBlockedByTerminalFailure/,
    )
  })

  it('clears the block on every successful save', () => {
    // Both the update and the create success paths, so a recovered session
    // (permission regained, payload trimmed) resumes autosaving.
    const cleared = editorSource.match(/^ {4}autosaveBlockedByTerminalFailure = false$/gm) || []
    expect(cleared.length).toBe(2)
    expect(editorSource).toMatch(
      /markSaveSucceeded\(\)\s*\n\s*autosaveBlockedByPlanLimit = false\s*\n\s*autosaveBlockedByTerminalFailure = false/,
    )
  })

  it('ships the permission copy in both locales', () => {
    expect(he.editor.save_errors.failure_permission).toBeTruthy()
    expect(en.editor.save_errors.failure_permission).toBeTruthy()
    expect(en.editor.save_errors.failure_permission).not.toBe(
      he.editor.save_errors.failure_permission,
    )
  })
})
