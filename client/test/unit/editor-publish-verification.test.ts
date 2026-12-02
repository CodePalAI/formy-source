import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

/**
 * Publishing waits on a verified address. In production, 31 of the 118
 * accounts that built a form and never published one (signups since July) had
 * never verified, against none of the 80 that published. Pressing "publish"
 * in the editor answered them with a toast and a red "could not save".
 *
 * Source-read like the other FormEditor wiring contracts; the dialog itself is
 * covered in publish-verification-dialog.spec.ts.
 */

const editorSource = readFileSync(
  resolve(__dirname, '../../components/open/forms/components/FormEditor.vue'),
  'utf8',
)
const publishForm = editorSource.slice(
  editorSource.indexOf('const publishForm = async (options = {}) => {'),
  editorSource.indexOf('// Legacy entry point retained for the create flow'),
)
const silentSaveCatch = editorSource.slice(
  editorSource.indexOf('const runSilentSave = '),
  editorSource.indexOf('const runSilentSaveOrCreate'),
)

describe('publishing from the editor before the address is verified', () => {
  it('asks for the code before sending a publish the server would refuse', () => {
    const verification = publishForm.indexOf('needsEmailVerification()')
    const request = publishForm.indexOf("runSilentSave('publish')")

    expect(verification).toBeGreaterThan(-1)
    expect(request).toBeGreaterThan(verification)
    expect(publishForm).toMatch(/options\?\.verified !== true && form\.value\.visibility === 'draft' && needsEmailVerification\(\)/)
  })

  it('saves the draft first, because the dialog says it is saved', () => {
    const block = publishForm.slice(publishForm.indexOf('needsEmailVerification()'), publishForm.indexOf("askForPublishVerification('preflight')"))

    expect(block).toMatch(/satisfyPendingAutosave\(\)\s*\n\s*const saved = await runSilentSaveOrCreate\('manual'\)/)
    expect(block).toMatch(/if \(!saved \|\| !form\.value\?\.id\) return/)
  })

  it('publishes after the code without re-checking an account that may not have refreshed', () => {
    expect(editorSource).toMatch(/const publishAfterVerification = \(\) => \{[\s\S]*?showPublishVerification\.value = false[\s\S]*?publishForm\(\{ verified: true \}\)/)
    expect(editorSource).toMatch(/<PublishVerificationDialog[\s\S]*?@verified="publishAfterVerification"/)
  })

  it('treats a server refusal of the publish as the code step, not a failed save', () => {
    const branch = silentSaveCatch.slice(silentSaveCatch.indexOf('if (isEmailVerificationRequiredError(error)) {'))
    const publishBranch = branch.slice(0, branch.indexOf('handleEmailVerificationError(error)'))

    expect(publishBranch).toMatch(/if \(mode === 'publish' && publishingDraft\)/)
    expect(publishBranch).toContain('workingFormStore.markSaveSettled()')
    expect(publishBranch).toContain('scheduleAutosave()')
    expect(publishBranch).toContain("askForPublishVerification('server')")
    expect(publishBranch).not.toContain('markSaveFailed')
  })

  it('keeps counting the blocked publish the way the funnel already reads it', () => {
    expect(editorSource).toMatch(/const askForPublishVerification = \(reason\) => \{[\s\S]*?amplitude\.logEvent\('form_publish_blocked', \{[\s\S]*?blocked_reason: 'email_verification'/)
  })
})

describe('arriving in the editor with a form that already has questions', () => {
  const mounted = editorSource.slice(editorSource.indexOf('onMounted(() => {'))

  it('opens the field palette only for a blank form, and never over the form on a phone', () => {
    // One arrival rule, shared with the hand-back after the first-visit tour.
    expect(editorSource).toMatch(/const openPaletteOnArrival = \(\) => \{\s*if \(formHasFields\.value \|\| isMobileViewport\.value\) return/)
    expect(mounted).toMatch(/else nextTick\(openPaletteOnArrival\)/)
    expect(mounted).not.toMatch(/if \(!props\.isEdit\) \{\s*nextTick\(\(\) => \{\s*workingFormStore\.openAddFieldSidebar\(\)/)
  })

  it('arrives the same way on a first visit, because the tour is only offered', () => {
    expect(mounted).toMatch(/if \(props\.isEdit\) openDefaultAddSidebarForEdit\(\)\s*else nextTick\(openPaletteOnArrival\)/)
    expect(mounted).not.toMatch(/tourAttempted/)
  })
})
