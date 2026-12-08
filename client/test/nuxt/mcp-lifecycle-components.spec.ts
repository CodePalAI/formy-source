import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import { mount } from '@vue/test-utils'
import McpApprovalPreview from '~/components/mcp/McpApprovalPreview.vue'
import McpTrashResult from '~/components/mcp/McpTrashResult.vue'
import { MCP_TRASH_CONSEQUENCES } from '~/lib/mcp/approval-lifecycle.js'
import { trashPreviewFixture, trashResultFixture } from '../utils/mcp-trash-fixtures'
import { operationReceiptFixture } from '../utils/mcp-approval-fixtures'
import en from '../../i18n/lang/en.json'
import he from '../../i18n/lang/he.json'

const wrappers = []
let language = 'he'
const messages = { en, he }
const fetch = vi.fn()
function render(component, props) {
  const wrapper = mount(component, { props })
  wrappers.push(wrapper)
  return wrapper
}
beforeEach(() => {
  language = 'he'
  fetch.mockReset()
  vi.stubGlobal('$fetch', fetch)
  vi.stubGlobal('useI18n', () => ({
    locale: ref(language),
    t: key => key.split('.').reduce((value, part) => value?.[part], messages[language]) ?? key,
  }))
})
afterEach(() => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount())
  vi.unstubAllGlobals()
})

describe('Inert native lifecycle presentation', () => {
  it.each(['en', 'he'])('renders exact frozen targets, revisions, no-op distinctions and consequences in %s', locale => {
    language = locale
    const preview = trashPreviewFixture()
    preview.targets[0].title = '<img src=https://evil.example/pixel> טופס\n<script>alert(1)</script>'
    const wrapper = render(McpApprovalPreview, { preview })
    const copy = messages[locale].mcp.approval
    expect(wrapper.text()).toContain(preview.targets[0].title)
    expect(wrapper.text()).toContain(copy.operations.forms_trash)
    expect(wrapper.text()).toContain(copy.not_executed)
    expect(wrapper.text()).toContain(copy.expected_revision)
    expect(wrapper.text()).toContain(copy.lifecycle.transitions.trash)
    expect(wrapper.text()).toContain(copy.lifecycle.transitions.no_op)
    expect(wrapper.text()).toContain(copy.lifecycle.dependencies_help)
    expect(wrapper.text()).toContain(copy.cost_not_applicable)
    expect(wrapper.text()).toContain(copy.no_quota_change)
    for (const consequence of preview.consequences) expect(wrapper.text()).toContain(copy.consequences[consequence])
    expect(wrapper.findAll('ol > li')).toHaveLength(2)
    expect(wrapper.findAll('img,a,iframe,script,button,input')).toHaveLength(0)
    expect(wrapper.findAll('bdi[dir=ltr]').map(node => node.text())).toEqual(['81', '42', '9', '82', '42', '12'])
    expect(fetch).not.toHaveBeenCalled()
  })

  it('shows a wholly no-op preview without moved-form or dependency-changing claims', () => {
    const preview = trashPreviewFixture()
    preview.targets.forEach(target => { target.transition = 'no_op' })
    preview.counts = { targets: 2, changes: 0, unchanged: 2 }
    preview.consequences = ['no_change']
    const wrapper = render(McpApprovalPreview, { preview })
    expect(wrapper.text()).toContain(he.mcp.approval.lifecycle.no_changes)
    expect(wrapper.text()).not.toContain(he.mcp.approval.consequences.hides_forms)
    expect(wrapper.text()).not.toContain(he.mcp.approval.lifecycle.transitions.trash)
  })

  it.each([
    { kind: 'submission_export_snapshot' }, { kind: 'json' }, { version: 2 },
    { operation_type: 'forms.purge' }, { consequences: ['disables_integrations'] },
    { dependency_count: 0 }, { effect: 'committed' },
  ])('fails visibly closed rather than rendering unsupported properties: %j', patch => {
    const wrapper = render(McpApprovalPreview, { preview: { ...trashPreviewFixture(), ...patch } })
    expect(wrapper.get('[role=alert]').text()).toBeTruthy()
    expect(wrapper.find('ol').exists()).toBe(false)
    expect(wrapper.findAll('pre,code,img,a,button,input')).toHaveLength(0)
    expect(fetch).not.toHaveBeenCalled()
  })

  it('renders only original-preview-bound recorded revisions, not inferred current state', () => {
    const preview = trashPreviewFixture()
    preview.targets[0].title = '<a href="javascript:alert(1)">literal</a>'
    const wrapper = render(McpTrashResult, { preview, result: trashResultFixture() })
    expect(wrapper.text()).toContain(preview.targets[0].title)
    expect(wrapper.text()).toContain(he.mcp.approval.lifecycle.result_title)
    expect(wrapper.text()).toContain(he.mcp.approval.lifecycle.result_help)
    expect(wrapper.text()).toContain(he.mcp.approval.lifecycle.outcomes.trashed)
    expect(wrapper.text()).toContain(he.mcp.approval.lifecycle.outcomes.already_trashed)
    expect(wrapper.findAll('bdi[dir=ltr]').map(node => node.text())).toEqual([
      '81', '42', '9', '10', '"form-81-v10"', '82', '42', '12', '12', '"form-82-v12"',
    ])
    expect(wrapper.findAll('a,img,script,button')).toHaveLength(0)
    expect(fetch).not.toHaveBeenCalled()
  })

  it('does not present a queued receipt or unbound result as a completed native action', () => {
    for (const result of [
      operationReceiptFixture('queued'),
      { ...trashResultFixture(), items: [{ ...trashResultFixture().items[0], revision: 11 }] },
      { ...trashResultFixture(), download_url: 'https://evil.example' },
    ]) {
      const wrapper = render(McpTrashResult, { preview: trashPreviewFixture(), result })
      expect(wrapper.get('[role=alert]').text()).toBe(he.mcp.approval.errors.invalid_response)
      expect(wrapper.text()).not.toContain(he.mcp.approval.lifecycle.result_title)
      expect(wrapper.find('ol').exists()).toBe(false)
    }
    expect(fetch).not.toHaveBeenCalled()
  })

  it('localizes the complete finite lifecycle vocabulary in English and Hebrew', () => {
    for (const copy of [en.mcp.approval, he.mcp.approval]) {
      expect(copy.operations.forms_trash).toBeTruthy()
      for (const consequence of MCP_TRASH_CONSEQUENCES) expect(copy.consequences[consequence]).toBeTruthy()
      for (const key of ['targets', 'changes', 'unchanged']) {
        expect(copy.lifecycle.preview_counts[key]).toBeTruthy()
        expect(copy.lifecycle.result_counts[key]).toBeTruthy()
      }
      for (const key of ['trash', 'no_op']) expect(copy.lifecycle.transitions[key]).toBeTruthy()
      for (const key of ['trashed', 'already_trashed']) expect(copy.lifecycle.outcomes[key]).toBeTruthy()
    }
  })
})
