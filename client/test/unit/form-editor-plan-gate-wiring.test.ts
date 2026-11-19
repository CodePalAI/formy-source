import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const editor = readFileSync(resolve(__dirname, '../../components/open/forms/components/FormEditor.vue'), 'utf8')
const preview = readFileSync(resolve(__dirname, '../../components/open/forms/OpenForm.vue'), 'utf8')

describe('editor insertion plan context', () => {
  it('uses the shared quota rule and a passive badge on quick-add buttons', () => {
    const quickAddButton = editor.match(/class="quick-add-tile[\s\S]*?<\/button>/)?.[0]
    expect(quickAddButton).toContain('quickAddRestriction(block.name)?.target_plan')
    expect(quickAddButton).toContain(':plan="quickAddRestriction(block.name).target_plan"')
    expect(quickAddButton).toContain(':interactive="false"')
    expect(editor).toContain(
      'blockPlanRestriction(name, form.value, formPlanWorkspace(form.value, workspace.value), planMatrix.value)',
    )
    expect(editor).toContain('workingFormStore.addBlock(name, null, true, workspace.value)')
  })

  it('provides live workspace context to preview drops without querying from respondent forms', () => {
    expect(editor).toContain("provide('formy:editor:workspace', workspace)")
    expect(preview).toContain("inject('formy:editor:workspace', null)")
    expect(preview).toContain('workingFormStore.addBlock(payload, targetIndex, false, unref(editorWorkspace))')
    expect(preview).not.toContain('useCurrentWorkspace(')
  })
})
