import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

/**
 * Structural contract for the Publish-as-Milestone editor flow.
 *
 * The editor must:
 *   1. Map the navbar's `primary-cta` event to a dispatcher that routes both
 *      'publish' (draft -> public) and 'save' (already public/closed) intents
 *      through the publishForm pipeline so a successful click always lands the
 *      user on the share page.
 *   2. On 'publish' intent, flip visibility draft -> public on the working form
 *      and route through the same runSilentSave pipeline as a normal save.
 *   3. On a successful save/publish, navigate the user to the share page
 *      (`forms-slug-show-share`). The CTA is the user's distribution milestone —
 *      it always lands them on the share surface so they can immediately share.
 *   4. NEVER force-redirect to /forms/{slug}/show/share from the silent save
 *      path (the autosave/keyboard-shortcut regression that prompted this
 *      contract). Only the explicit primary-CTA path is allowed to navigate.
 *
 * Source-read assertions are faster and more focused than mounting the live
 * editor; runtime behaviour is exercised by the higher-level Nuxt suites.
 */

const editorSource = readFileSync(
  resolve(__dirname, '../../components/open/forms/components/FormEditor.vue'),
  'utf8'
)

describe('FormEditor publish-as-milestone wiring', () => {
  it('renders the editor and skeleton as a direct swap', () => {
    expect(editorSource).toMatch(/<div\s+v-if="form"[\s\S]*?<FormEditorSkeleton\s+v-else/)
    expect(editorSource).not.toMatch(/<VTransition[^>]*>[\s\S]*?v-if="form"/)
  })

  it('replays a dirty autosave deferred by an in-flight save', () => {
    expect(editorSource).toMatch(/autosaveDeferredWhileBusy = true/)
    expect(editorSource).toMatch(/const replayDeferredAutosave = \(\) =>/)
    expect(editorSource).toMatch(/finally \{[\s\S]*?autosaveInFlight = false[\s\S]*?replayDeferredAutosave\(\)/)
    expect(editorSource).toMatch(/if \(wasBusy && !busy\) replayDeferredAutosave\(\)/)
  })

  it('defers rather than drops edits made during the boot grace', () => {
    expect(editorSource).toMatch(/Date\.now\(\) < autosaveBootGraceUntil[\s\S]*?autosaveDirtySinceLastSave = true/)
    expect(editorSource).toMatch(/autosaveBootGraceTimer = setTimeout\(\(\) => \{[\s\S]*?scheduleAutosave\(\)/)
    expect(editorSource).toMatch(/onBeforeUnmount\(\(\) => \{[\s\S]*?clearTimeout\(autosaveBootGraceTimer\)/)
  })

  it('observes the complete serializable form payload for autosave', () => {
    // Autosave must react to *any* content change, including deeply nested
    // block edits — never a hand-picked subset of fields.
    //
    // This used to be a deep watcher over `form.value.data()`, which rebuilt
    // the payload and re-traversed every block on each mutation, duplicating
    // the traversal Pinia already performs. It now watches the history
    // plugin's `contentRevision`, derived from the same complete
    // `content.data()` snapshot. Completeness is verified at runtime in
    // test/nuxt/pinia-history-working-form.spec.ts ('contentRevision').
    expect(editorSource).toMatch(/watch\(\s*\(\) => workingFormStore\.contentRevision/)
    expect(editorSource).not.toMatch(/watch\([\s\S]{0,200}?form\.value\.data\(\)[\s\S]{0,200}?deep:\s*true/)
  })

  it('maps the navbar primary-cta event to a dispatcher that delegates to publishForm', () => {
    expect(editorSource).toMatch(/@primary-cta="onPrimaryCta"/)
    expect(editorSource).toMatch(/const onPrimaryCta = \(\) =>/)
    // Both intents now route through publishForm so the CTA always ends on the
    // share page; visibility flip happens conditionally inside publishForm.
    const dispatcherMatch = editorSource.match(/const onPrimaryCta = \(\)[\s\S]*?\n\}/)
    expect(dispatcherMatch).not.toBeNull()
    expect(dispatcherMatch?.[0]).toMatch(/publishForm\(\)/)
  })

  it('publishForm flips visibility to public for drafts and uses runSilentSave', () => {
    // The transition rides the existing silent-save pipeline rather than a
    // dedicated mutation so server-side FormCleaner behaves identically.
    // `options` carries only `verified`, set after the email code is accepted.
    expect(editorSource).toMatch(/const publishForm = async \((?:options = \{\})?\) =>/)
    expect(editorSource).toMatch(/publishFormValue\.visibility = 'public'/)
    // The primary CTA is explicit even for an already-published form, so failures
    // must open the recovery dialog and retry the full share-page intent.
    expect(editorSource).toMatch(/runSilentSave\('publish'\)/)
  })

  it('navigates to the share page on a successful publish transition', () => {
    // The publish CTA is the one place in the editor allowed to navigate after
    // a save. Landing on the share page is the entire point of the milestone.
    const publishMatch = editorSource.match(/const publishForm = async \((?:options = \{\})?\)[\s\S]*?\n\}/)
    expect(publishMatch).not.toBeNull()
    expect(publishMatch?.[0]).toMatch(/forms-slug-show-share/)
    expect(publishMatch?.[0]).toMatch(/useRouter\(\)\.push\(/)
  })

  it('reverts visibility locally on failure so the navbar reflects reality', () => {
    expect(editorSource).toMatch(/publishFormValue\.visibility = previousVisibility/)
  })

  it('mirrors server visibility and only blocks sharing for a rejected publish', () => {
    expect(editorSource).toMatch(/if \(updated\?\.visibility\) form\.value\.visibility = updated\.visibility/)
    expect(editorSource).toMatch(/if \(isPublishing && updated\?\.visibility !== 'public'\)/)
    expect(editorSource).toMatch(/emit\('on-save', form\.value\.data\(\)\)/)
  })

  it('replays the original publish or manual intent after logic confirmation', () => {
    expect(editorSource).toMatch(/const confirmedIntent = pendingSaveIntent\.value/)
    expect(editorSource).toMatch(/confirmedIntent === 'publish'[\s\S]*?publishForm\(\)/)
    expect(editorSource).toMatch(/confirmedIntent === 'manual'[\s\S]*?manualSave\(\)/)
  })

  it('does NOT force-redirect to forms-slug-show-share from saveFormEdit', () => {
    // Upstream OpnForm's saveFormEdit pushes the user to the share page on
    // every save. Formy's silent save must never do this — it caused the
    // share-page-never-seen-again regression. Only publishForm is allowed to
    // navigate (covered by the publish-success test above).
    const saveEditMatch = editorSource.match(/const saveFormEdit = \(\)[\s\S]*?\n\}/)
    expect(saveEditMatch).not.toBeNull()
    expect(saveEditMatch?.[0]).not.toMatch(/forms-slug-show-share/)
  })
})
