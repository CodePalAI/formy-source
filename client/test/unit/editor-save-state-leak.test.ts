import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

/**
 * The editor's save pill is driven by `working_form.isSaving`. If a save leaves
 * that flag true the pill spins forever and the editor is effectively locked,
 * so a watchdog fires after 20s, reports to Sentry and self-heals.
 *
 * It fired in production against form 190: `isSaving` went true and no PUT was
 * ever sent — the last successful request was minutes earlier. Payload
 * preparation (`requestForm.data()`, `clonedeep`, `setFormDefaults`,
 * `validatePropertiesLogic`) ran *between* `markSaveStarted()` and the `try`,
 * so anything it threw escaped before any handler could clear the flag.
 *
 * The missing-form branch can also return without a terminal transition.
 * Stale-session exits, however, must leave the replacement session alone.
 *
 * The watchdog is the safety net, not the fix. These tests pin the invariant it
 * was catching: every exit from a current-session save reaches a terminal state.
 */
const source = readFileSync(
  fileURLToPath(
    new URL('../../components/open/forms/components/FormEditor.vue', import.meta.url),
  ),
  'utf8',
)

/** The body of a `finally { ... }` block following the given log marker. */
function finallyBlockFor (marker) {
  const pattern = new RegExp(`\\} finally \\{([\\s\\S]*?)${marker}`)
  const match = source.match(pattern)

  expect(match, `no finally block found for ${marker}`).not.toBeNull()

  return match[1]
}

describe('editor save state cannot leak', () => {
  for (const fn of ['runSilentSave', 'runSilentCreate']) {
    it(`${fn} resolves isSaving in finally only for its originating session`, () => {
      const block = finallyBlockFor(`${fn}:finished`)

      // Guarded so the normal paths stay untouched: markSaveSucceeded and
      // markSaveFailed have already cleared the flag by the time we get here.
      expect(block).toMatch(/if \(workingFormStore\.isSaving\)/)
      expect(block).toMatch(/markSaveFailed\('save_incomplete'\)/)
      expect(block).toMatch(/requestForm\.busy = false\s+if \(isCurrentEditorSession\(requestSessionId\)\) \{/)
    })
  }

  it('prepares the payload inside the try, not before it', () => {
    // Everything between markSaveStarted() and the try used to be unprotected.
    const between = source.match(
      /workingFormStore\.markSaveStarted\(\)([\s\S]*?)\n  try \{/,
    )

    expect(between).not.toBeNull()

    for (const unprotected of [
      'clonedeep(',
      'setFormDefaults(',
      'validatePropertiesLogic(',
      'requestForm.data()',
    ]) {
      expect(between[1]).not.toContain(unprotected)
    }
  })

  it('still runs the payload preparation the backend depends on', () => {
    // Guards against "fixing" the leak by deleting the work instead of moving
    // it: FormCleaner on the API expects defaults applied and logic validated.
    expect(source).toContain('setFormDefaults({')
    expect(source).toContain('validatePropertiesLogic(savedFormData.properties ?? [])')
  })

  it('keeps the watchdog as a safety net', () => {
    // The fix removes the cause; the watchdog stays for whatever comes next.
    expect(source).toContain('editor-save-stuck')
    expect(source).toMatch(/markSaveFailed\('timeout'\)/)
  })

  it('bounds every update request and lets the watchdog end one it finds stuck (FORMY-PHP-2T)', () => {
    // A held or unanswered request kept the form busy after the watchdog fired.
    expect(source).toMatch(/markSaveFailed\('timeout'\)\s+activeSaveDeadline\?\.expire\(\)/)
    expect(source).toContain('createFormMutationFactory(EDITOR_SAVE_MUTATION_OPTIONS)')
    expect(source).toContain('updateFormMutationFactory(formId, EDITOR_SAVE_MUTATION_OPTIONS)')
    for (const [target, event] of [['window', 'online'], ['document', 'visibilitychange']]) {
      expect(source).toContain(`${target}.addEventListener('${event}', retrySaveAfterReconnect)`)
      expect(source).toContain(`${target}.removeEventListener('${event}', retrySaveAfterReconnect)`)
    }
  })

  it('keeps a 401 visibly pending and replays the original save after login', () => {
    expect(source).not.toContain('markSaveInterrupted')
    expect(source).toMatch(
      /if \(errorStatus === 401\) \{[\s\S]*?queueSaveAfterReauthentication\(mode\)/,
    )
    // Replayed on signing in again, and on a new or usable-again token while signed in (a kept session)
    expect(source).toMatch(
      /watch\(\(\) => \[isAuthenticated\.value, usableToken\.value\], async \(now, before\) => \{\s*if \(!signedInAgain\(now, before\) \|\| !pendingReauthenticationSave\) return[\s\S]*?pendingSave\.mode === 'publish'[\s\S]*?publishForm\(\)/,
    )
    expect(source).toMatch(
      /runSilentSaveOrCreate\(pendingSave\.mode, pendingSave\.options\)/,
    )
  })

  it('marks explicit-save revisions as handled so queued autosave cannot replace their recovery UI', () => {
    expect(source).toMatch(
      /const satisfyPendingAutosave = \(\) => \{[\s\S]*?clearTimeout\(autosavePendingTimer\)[\s\S]*?autosaveHandledThroughRevision = workingFormStore\.contentRevision/,
    )
    expect(source).toMatch(
      /revision <= autosaveHandledThroughRevision[\s\S]*?scheduleAutosave:skip:coveredByExplicitSave/,
    )
    expect(source).toMatch(
      /if \(mode !== 'silent'\) \{\s*satisfyPendingAutosave\(\)\s*\}/,
    )
  })

  it('does not mark edits made during an in-flight save as already persisted', () => {
    expect(source).not.toMatch(
      /savingMode\.value = null\s*if \(mode !== 'silent'\) \{\s*satisfyPendingAutosave\(\)/,
    )
    expect(source).not.toMatch(
      /workingFormStore\.setPublishInFlight\(false\)\s*satisfyPendingAutosave\(\)/,
    )
    expect(source).not.toMatch(
      /\}\)\.finally\(\(\) => \{\s*satisfyPendingAutosave\(\)\s*\}\)/,
    )
    expect(source).toMatch(
      /const saveFormCreate = \(\) => \{[\s\S]*?if \(form\.value\.busy\) return[\s\S]*?satisfyPendingAutosave\(\)/,
    )
  })

  it('opens details even when a silent failure cannot be retried', () => {
    expect(source).toMatch(
      /mode !== 'silent' \|\| options\.force === true \|\| failure\.canRetry === false/,
    )
  })

  it('retries an in-place manual creation through the same manual pipeline', () => {
    expect(source).toMatch(
      /if \(mode === 'manual'\) return 'manual'/,
    )
    expect(source).not.toMatch(
      /if \(mode === 'manual'\) return form\.value\?\.id \? 'manual' : 'create'/,
    )
  })
})
