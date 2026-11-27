import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

/**
 * A long document copied whole can put a form past the Free plan's field cap.
 * The server refuses to save it; the way out is an upgrade or removing
 * questions. Both have to end with the form saved, and neither may lose it:
 *
 *   - removing questions: autosave resumes by itself the moment it fits
 *   - upgrading: the form survives the trip to checkout and saves on return
 *
 * The editor and the create page are too large to mount for this, so, as the
 * other editor contracts here do, these pin the wiring in the source.
 */
const editorSource = readFileSync(
  resolve(__dirname, '../../components/open/forms/components/FormEditor.vue'),
  'utf8',
)
const createPageSource = readFileSync(
  resolve(__dirname, '../../pages/forms/create/index.vue'),
  'utf8',
)

describe('a save the plan refused', () => {
  it('records which limit refused it, on both the first create and later saves', () => {
    for (const marker of ['runSilentSave:planLimit', 'runSilentCreate:planLimit']) {
      const block = editorSource.slice(editorSource.indexOf(marker) - 400, editorSource.indexOf(marker))

      expect(block, marker).toContain("markSaveFailed('plan_limit', { planLimitCode: code })")
      expect(block, marker).toContain('autosaveBlockedByPlanLimit = true')
    }
  })

  it('resumes autosave by itself once a form over its field cap fits again', () => {
    const start = editorSource.indexOf("workingFormStore.saveError === 'plan_limit'\n    && workingFormStore.planLimitCode === 'fields_per_form'")
    const watcher = editorSource.slice(start, start + 600)

    expect(start).toBeGreaterThan(-1)
    expect(watcher).toContain('!fieldLimitOverage(form.value?.properties, form.value, workspace.value, planMatrix.value)')
    expect(watcher).toMatch(/if \(!fits \|\| !autosaveBlockedByPlanLimit\) return\s+autosaveBlockedByPlanLimit = false/)
    expect(watcher).toContain('scheduleAutosave()')
  })

  it('tries the save a returning form is owed once, unless it plainly still does not fit', () => {
    const start = editorSource.indexOf('const retryAfterPlanLimit = () => {')
    const retry = editorSource.slice(start, editorSource.indexOf('\n}\n', start))

    expect(start).toBeGreaterThan(-1)
    expect(retry).toMatch(/stillOverFieldCap = workingFormStore\.planLimitCode === 'fields_per_form'\s+&& Boolean\(fieldLimitOverage\(/)
    expect(retry).toMatch(/if \(stillOverFieldCap\) \{\s+autosaveBlockedByPlanLimit = true/)
    expect(retry).toMatch(/logEditorEvent\('autosave:retryAfterPlanLimit', \{\}\)\s+scheduleAutosave\(\)/)
  })

  it('tries it whether the form is back before the editor mounts or after', () => {
    const mounted = editorSource.slice(editorSource.indexOf('onMounted(() => {\n  logEditorEvent(\'mounted\''))
    expect(mounted).toContain("if (form.value && workingFormStore.saveError === 'plan_limit') retryAfterPlanLimit()")

    // The edit route mounts the editor before its form loads, so a copy
    // restored there arrives under an editor already on screen.
    expect(editorSource).toMatch(/\(\) => workingFormStore\.saveError === 'plan_limit',\s+\(refused\) => \{\s+if \(!refused \|\| autosaveBlockedByPlanLimit \|\| !form\.value\) return\s+retryAfterPlanLimit\(\)/)
    // Which is why the editor's own refusals must set the block first.
    for (const marker of ['runSilentSave:planLimit', 'runSilentCreate:planLimit']) {
      const block = editorSource.slice(editorSource.indexOf(marker) - 400, editorSource.indexOf(marker))
      expect(block, marker).toMatch(/markSaveFailed\('plan_limit', \{ planLimitCode: code \}\)\s+autosaveBlockedByPlanLimit = true/)
    }
  })

  it('says on arrival which pages of the document generation could not read', () => {
    const start = editorSource.indexOf('watch(() => workingFormStore.aiImportReport')
    const watcher = editorSource.slice(start, start + 700)

    expect(start).toBeGreaterThan(-1)
    expect(watcher).toContain("id: 'ai-import-report'")
    expect(watcher).toContain('component: AiImportGaps')
    expect(watcher).toContain('onDismiss: () => workingFormStore.clearAiImportReport()')
    expect(watcher).toContain('{ immediate: true }')
  })
})

describe('the trip to checkout and back', () => {
  it('treats a refused form as unsaved even when nothing changed since it arrived', () => {
    expect(createPageSource).toMatch(/if \(workingFormStore\.saveError === 'plan_limit'\) return true\s+return formInitialHash\.value !== hash/)
  })

  it('keeps the refused form from the moment it is refused, and lets go once it saves', () => {
    expect(createPageSource).toMatch(/watch\(refusedForFieldCap, \(refused\) => \{\s+if \(refused\) rememberRefusedForm\(\)/)
    const start = createPageSource.indexOf('watch(() => workingFormStore.lastSavedAt')
    const watcher = createPageSource.slice(start, createPageSource.indexOf('\n})\n', start))

    expect(start).toBeGreaterThan(-1)
    // A saved form by its id; a new one only if it is the form the copy is of.
    expect(watcher).toContain('const savedTheCopiedForm = record.form_id ? record.form_id === form.value?.id : keepsRefusedCopy')
    expect(watcher).toMatch(/if \(!savedTheCopiedForm\) return\s+keepsRefusedCopy = false\s+forgetPlanLimitedForm\(\)/)
  })

  it('goes to checkout without the unsaved-changes prompt only once the form is kept', () => {
    expect(createPageSource).toContain("const CHECKOUT_ROUTE_NAMES = new Set(['redirect-checkout', 'pricing'])")
    expect(createPageSource).toContain('if (refusedForFieldCap.value && CHECKOUT_ROUTE_NAMES.has(to.name) && rememberRefusedForm()) {')
  })

  it('forgets a refused form the author chose to leave', () => {
    expect(createPageSource).toMatch(/if \(window\.confirm\(t\('forms\.unsaved_changes_confirm'\)\)\) \{[\s\S]{0,160}if \(keepsRefusedCopy\) \{\s+keepsRefusedCopy = false\s+forgetPlanLimitedForm\(\)/)
  })

  it('brings a saved form back only when asked, and only over its own revision', () => {
    const start = createPageSource.indexOf('function resumeRefusedEdit()')
    const body = createPageSource.slice(start, createPageSource.indexOf('\n}\n', start))

    expect(body).toContain('if (route.query.resume !== PLAN_LIMITED_RESUME) return false')
    expect(body).toContain('if (!canRestorePlanLimitedForm(record, editForm.value)) {')
    expect(body).toContain('showRefusedForm(record, { baseline: useForm(editForm.value).data() })')
    expect(createPageSource).toMatch(/hasResolvedInitialState\.value = true\s+if \(resumeRefusedEdit\(\)\) return\s+workingFormStore\.reset\(\)/)
  })

  it('brings a new form back from the success link or Back, never on a plain visit', () => {
    const start = createPageSource.indexOf('function resumeRefusedCreate()')
    const body = createPageSource.slice(start, createPageSource.indexOf('\n}\n', start))

    expect(body).toContain('const asked = route.query.resume === PLAN_LIMITED_RESUME')
    expect(body).toContain('if (!asked && !cameBackInHistory()) return false')
    // Back keeps what is still in memory; only the link reads the stored copy.
    expect(body).toMatch(/if \(!asked\) return false\s+const record = readPlanLimitedForm\(\)\s+if \(!record \|\| record\.form_id\) return false/)
    expect(createPageSource).toMatch(/if \(hasResolvedInitialState\.value\) return\s+if \(resumeRefusedCreate\(\)\) return\s+const entry = createEntry\.value/)
  })

  it('restores everything the refused form was still owed', () => {
    const start = createPageSource.indexOf('function showRefusedForm(')
    const body = createPageSource.slice(start, createPageSource.indexOf('\n}\n', start))

    expect(body).toMatch(/enterEditor\(record\.data, \{\s+aiNotifications: record\.ai_notifications,\s+aiCompletionIds: record\.ai_completion_ids,\s+aiImportReport: record\.import_report,\s+\}\)/)
    expect(body).toContain("workingFormStore.markSaveFailed('plan_limit', { planLimitCode: record.code })")
  })
})
