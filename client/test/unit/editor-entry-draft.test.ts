import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

/**
 * A generated, template or demo form arrives in the editor already written, and
 * the start screen promises "a private draft". Autosave only ran on the first
 * content change, so an author who read the form over and left without
 * touching it lost it. In production a returning author found their generated
 * form gone the next day and had to generate it again.
 *
 * Source-read like the other FormEditor wiring contracts; the save itself is
 * the ordinary autosave create, covered where that path is tested.
 */

const editorSource = readFileSync(
  resolve(__dirname, '../../components/open/forms/components/FormEditor.vue'),
  'utf8',
)
const mounted = editorSource.slice(editorSource.indexOf('onMounted(() => {'))
const scheduleAutosave = editorSource.match(/const scheduleAutosave = \(\) => \{[\s\S]*?\n\}/)?.[0] ?? ''

describe('keeping a form that arrives with content', () => {
  it('starts autosave when a new form opens with questions in it', () => {
    expect(mounted).toMatch(
      /if \(!props\.isEdit && !form\.value\?\.id && form\.value\?\.properties\?\.length > 0\) \{\s*autoKeepPending = true\s*scheduleAutosave\(\)/,
    )
  })

  it('tells the server that create is an auto-keep, until the first edit', () => {
    const create = editorSource.match(/const runSilentSaveOrCreate = async[\s\S]*?\n\}\n/)?.[0] ?? ''
    expect(create).toMatch(/withAutoKeep\([\s\S]*?\{ mode, autoKeepPending \}/)
    expect(create).toMatch(/autoKeepPending = false/)

    const revisionWatch = editorSource.match(/\(\) => workingFormStore\.contentRevision,[\s\S]*?scheduleAutosave\(\)/)?.[0] ?? ''
    expect(revisionWatch).toMatch(/if \(Date\.now\(\) >= autosaveBootGraceUntil\) autoKeepPending = false/)
  })

  it('goes through the boot grace and the plan-limit retry rather than around them', () => {
    const grace = mounted.indexOf('autosaveBootGraceUntil = Date.now() + 1000')
    const retry = mounted.indexOf('retryAfterPlanLimit()')
    const draft = mounted.indexOf('scheduleAutosave()')

    expect(grace).toBeGreaterThan(-1)
    expect(retry).toBeGreaterThan(grace)
    expect(draft).toBeGreaterThan(retry)
  })

  it('still leaves guests to the registration flow and an over-limit form alone', () => {
    expect(scheduleAutosave).toMatch(/if \(props\.isGuest\) \{[\s\S]*?return/)
    expect(scheduleAutosave).toMatch(/if \(autosaveBlockedByPlanLimit\) \{[\s\S]*?return/)
    expect(scheduleAutosave).toMatch(/const canCreateDraft = !props\.isEdit && !form\.value\?\.id/)
  })
})
