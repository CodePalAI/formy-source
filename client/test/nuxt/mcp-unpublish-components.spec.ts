import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import { mount } from '@vue/test-utils'
import McpApprovalPreview from '~/components/mcp/McpApprovalPreview.vue'
import McpUnpublishResult from '~/components/mcp/McpUnpublishResult.vue'
import McpTrashResult from '~/components/mcp/McpTrashResult.vue'
import { MCP_UNPUBLISH_CONSEQUENCES } from '~/lib/mcp/approval-lifecycle.js'
import { unpublishPreviewFixture, unpublishResultFixture } from '../utils/mcp-unpublish-fixtures'
import { operationReceiptFixture } from '../utils/mcp-approval-fixtures'
import en from '../../i18n/lang/en.json'
import he from '../../i18n/lang/he.json'

const wrappers = []
const messages = { en, he }
const fetch = vi.fn()
let language = 'he'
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

describe('Inert draft-only visibility presentation', () => {
  it.each(['en', 'he'])('renders exact frozen targets and truthful independent-link/signing consequences in %s', locale => {
    language = locale
    const preview = unpublishPreviewFixture()
    preview.targets[0].title = '<img src=https://evil.example/pixel> טופס\n<script>alert(1)</script>'
    const wrapper = render(McpApprovalPreview, { preview })
    const copy = messages[locale].mcp.approval
    expect(wrapper.get('h3').text()).toBe(copy.unpublish.title)
    expect(wrapper.text()).toContain(preview.targets[0].title)
    expect(wrapper.text()).toContain(copy.not_executed)
    expect(wrapper.text()).toContain(copy.expected_revision)
    expect(wrapper.text()).toContain(copy.unpublish.transitions.unpublish)
    expect(wrapper.text()).toContain(copy.unpublish.transitions.no_op)
    expect(wrapper.text()).toContain(copy.unpublish.dependencies_help)
    expect(wrapper.text()).not.toContain(copy.lifecycle.dependencies_help)
    expect(wrapper.text()).not.toContain(copy.lifecycle.transitions.trash)
    expect(wrapper.text()).toContain(copy.cost_not_applicable)
    expect(wrapper.text()).toContain(copy.no_quota_change)
    for (const consequence of preview.consequences) expect(wrapper.text()).toContain(copy.consequences[consequence])
    expect(wrapper.findAll('ol > li')).toHaveLength(3)
    expect(wrapper.get('ol > li').classes()).toEqual(expect.arrayContaining(['border-s-2', 'ps-3']))
    expect(wrapper.findAll('bdi[dir=ltr]').map(node => node.text())).toEqual(['81', '42', '9', '82', '42', '12', '83', '42', '6'])
    expect(wrapper.findAll('img,a,iframe,script,button,input,pre,code')).toHaveLength(0)
    expect(fetch).not.toHaveBeenCalled()
  })

  it('shows a wholly no-op preview without unpublishing or new safety-processing claims', () => {
    const preview = unpublishPreviewFixture()
    preview.targets.forEach(target => { target.visibility = 'draft'; target.transition = 'no_op' })
    preview.counts = { targets: 3, changes: 0, unchanged: 3 }
    preview.consequences = ['no_change']
    const wrapper = render(McpApprovalPreview, { preview })
    expect(wrapper.text()).toContain(he.mcp.approval.unpublish.no_changes)
    expect(wrapper.text()).toContain(he.mcp.approval.consequences.no_change)
    expect(wrapper.text()).not.toContain(he.mcp.approval.unpublish.transitions.unpublish)
    expect(wrapper.text()).not.toContain(he.mcp.approval.consequences.public_form_and_edit_links_unavailable)
    expect(wrapper.text()).not.toContain(he.mcp.approval.consequences.normal_platform_safety_checks)
    expect(fetch).not.toHaveBeenCalled()
  })

  it.each([
    { kind: 'form_lifecycle_result' }, { kind: 'json' }, { version: 2 },
    { variant: 'public' }, { variant: 'closed' }, { operation_type: 'forms.restore' },
    { consequences: ['revokes_all_links'] }, { canceled_jobs: 0 },
    { observation: 'recorded' }, { effect: 'committed' },
  ])('fails visibly closed instead of rendering a broader or unqualified operation: %j', patch => {
    const wrapper = render(McpApprovalPreview, { preview: { ...unpublishPreviewFixture(), ...patch } })
    expect(wrapper.get('[role=alert]').text()).toBeTruthy()
    expect(wrapper.find('ol').exists()).toBe(false)
    expect(wrapper.findAll('pre,code,img,a,button,input')).toHaveLength(0)
    expect(fetch).not.toHaveBeenCalled()
  })

  it.each(['en', 'he'])('labels the original-preview-bound result as recorded, not current visibility in %s', locale => {
    language = locale
    const preview = unpublishPreviewFixture()
    preview.targets[0].title = '<a href="javascript:alert(1)">literal</a>'
    const wrapper = render(McpUnpublishResult, { preview, result: unpublishResultFixture() })
    const copy = messages[locale].mcp.approval.unpublish
    expect(wrapper.get('section').attributes('aria-label')).toBe(copy.result_title)
    expect(wrapper.get('h3').text()).toBe(copy.result_title)
    expect(wrapper.text()).toContain(copy.result_help)
    expect(wrapper.text()).toContain(preview.targets[0].title)
    expect(wrapper.text()).toContain(copy.outcomes.unpublished)
    expect(wrapper.text()).toContain(copy.outcomes.already_draft)
    expect(wrapper.text()).not.toContain(messages[locale].mcp.approval.lifecycle.outcomes.trashed)
    expect(wrapper.findAll('bdi[dir=ltr]').map(node => node.text())).toEqual([
      '81', '42', '9', '10', '"form-81-v10"', '82', '42', '12', '12', '"form-82-v12"',
      '83', '42', '6', '7', '"form-83-v7"',
    ])
    expect(wrapper.findAll('a,img,script,button,input')).toHaveLength(0)
    expect(fetch).not.toHaveBeenCalled()
  })

  it('does not turn a receipt, current observation or unbound projection into a recorded result', () => {
    for (const result of [
      operationReceiptFixture('queued'), operationReceiptFixture('succeeded'),
      { ...unpublishResultFixture(), observation: 'current' },
      { ...unpublishResultFixture(), items: [{ ...unpublishResultFixture().items[0], revision: 11 }] },
      { ...unpublishResultFixture(), visibility: 'draft' },
    ]) {
      const wrapper = render(McpUnpublishResult, { preview: unpublishPreviewFixture(), result })
      expect(wrapper.get('[role=alert]').text()).toBe(he.mcp.approval.errors.invalid_response)
      expect(wrapper.find('ol').exists()).toBe(false)
    }
    expect(fetch).not.toHaveBeenCalled()
  })

  it('does not let the existing trash presenter silently display the draft-only profile', () => {
    const wrapper = render(McpTrashResult, { preview: unpublishPreviewFixture(), result: unpublishResultFixture() })
    expect(wrapper.get('[role=alert]').text()).toBe(he.mcp.approval.errors.invalid_response)
    expect(wrapper.find('ol').exists()).toBe(false)
    expect(fetch).not.toHaveBeenCalled()
  })

  it('localizes every closed transition, consequence and recorded outcome in English and Hebrew', () => {
    for (const copy of [en.mcp.approval, he.mcp.approval]) {
      expect(copy.operations.forms_visibility).toBeTruthy()
      expect(copy.unpublish.title).toBeTruthy()
      for (const consequence of MCP_UNPUBLISH_CONSEQUENCES) expect(copy.consequences[consequence]).toBeTruthy()
      for (const key of ['targets', 'changes', 'unchanged']) {
        expect(copy.unpublish.preview_counts[key]).toBeTruthy()
        expect(copy.unpublish.result_counts[key]).toBeTruthy()
      }
      for (const key of ['unpublish', 'no_op']) expect(copy.unpublish.transitions[key]).toBeTruthy()
      for (const key of ['unpublished', 'already_draft']) expect(copy.unpublish.outcomes[key]).toBeTruthy()
    }
  })
})
