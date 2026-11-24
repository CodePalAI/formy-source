import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import { mount } from '@vue/test-utils'
import McpApprovalPreview from '~/components/mcp/McpApprovalPreview.vue'
import McpLifecycleResult from '~/components/mcp/McpLifecycleResult.vue'
import McpUnpublishResult from '~/components/mcp/McpUnpublishResult.vue'
import { MCP_PUBLISH_CONSEQUENCES } from '~/lib/mcp/approval-lifecycle.js'
import { publishPreviewFixture, publishResultFixture } from '../utils/mcp-publish-fixtures'
import { unpublishPreviewFixture, unpublishResultFixture } from '../utils/mcp-unpublish-fixtures'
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

describe('Inert publish presentation', () => {
  it.each(['en', 'he'])('renders exact frozen targets, every publish consequence and the active-form slot in %s', locale => {
    language = locale
    const preview = publishPreviewFixture()
    preview.targets[0].title = '<img src=https://evil.example/pixel> טופס\n<script>alert(1)</script>'
    const wrapper = render(McpApprovalPreview, { preview })
    const copy = messages[locale].mcp.approval
    expect(wrapper.get('h3').text()).toBe(copy.publish.title)
    expect(wrapper.text()).toContain(preview.targets[0].title)
    expect(wrapper.text()).toContain(copy.not_executed)
    expect(wrapper.text()).toContain(copy.publish.transitions.publish)
    expect(wrapper.text()).toContain(copy.publish.transitions.no_op)
    expect(wrapper.text()).toContain(copy.publish.dependencies_help)
    expect(wrapper.text()).toContain(copy.publish.quota_impact)
    expect(wrapper.text()).not.toContain(copy.no_quota_change)
    expect(wrapper.text()).not.toContain(copy.unpublish.dependencies_help)
    expect(wrapper.text()).not.toContain(copy.unpublish.transitions.unpublish)
    for (const consequence of preview.consequences) expect(wrapper.text()).toContain(copy.consequences[consequence])
    expect(wrapper.findAll('ol > li')).toHaveLength(3)
    expect(wrapper.findAll('bdi[dir=ltr]').map(node => node.text())).toEqual(['81', '42', '9', '82', '42', '12', '83', '42', '6'])
    expect(wrapper.findAll('img,a,iframe,script,button,input,pre,code')).toHaveLength(0)
    expect(fetch).not.toHaveBeenCalled()
  })

  it('keeps the move-to-draft title and quota line for the draft variant', () => {
    const wrapper = render(McpApprovalPreview, { preview: unpublishPreviewFixture() })
    expect(wrapper.get('h3').text()).toBe(he.mcp.approval.unpublish.title)
    expect(wrapper.text()).toContain(he.mcp.approval.no_quota_change)
    expect(wrapper.text()).not.toContain(he.mcp.approval.publish.quota_impact)
  })

  it('shows a wholly no-op publish without publishing or active-form claims', () => {
    const preview = publishPreviewFixture()
    preview.targets.forEach(target => { target.visibility = 'public'; target.transition = 'no_op' })
    preview.counts = { targets: 3, changes: 0, unchanged: 3 }
    preview.consequences = ['no_change']
    const wrapper = render(McpApprovalPreview, { preview })
    expect(wrapper.text()).toContain(he.mcp.approval.publish.no_changes)
    expect(wrapper.text()).toContain(he.mcp.approval.consequences.no_change)
    expect(wrapper.text()).toContain(he.mcp.approval.no_quota_change)
    expect(wrapper.text()).not.toContain(he.mcp.approval.publish.quota_impact)
    expect(wrapper.text()).not.toContain(he.mcp.approval.publish.transitions.publish)
    expect(wrapper.text()).not.toContain(he.mcp.approval.consequences.counts_toward_active_form_limit)
  })

  it.each([
    { variant: 'draft' }, { variant: 'public' }, { consequences: unpublishPreviewFixture().consequences },
    { quota: [{ resource: 'forms', delta: 2 }] }, { observation: 'recorded' },
  ])('fails visibly closed instead of rendering a contradictory publish: %j', patch => {
    const wrapper = render(McpApprovalPreview, { preview: { ...publishPreviewFixture(), ...patch } })
    expect(wrapper.get('[role=alert]').text()).toBeTruthy()
    expect(wrapper.find('ol').exists()).toBe(false)
    expect(fetch).not.toHaveBeenCalled()
  })

  it.each(['en', 'he'])('labels the recorded publish result, not current visibility, in %s', locale => {
    language = locale
    const wrapper = render(McpLifecycleResult, {
      preview: publishPreviewFixture(), result: publishResultFixture(), operationType: 'forms.visibility',
    })
    const copy = messages[locale].mcp.approval.publish
    expect(wrapper.get('section').attributes('aria-label')).toBe(copy.result_title)
    expect(wrapper.get('h3').text()).toBe(copy.result_title)
    expect(wrapper.text()).toContain(copy.result_help)
    expect(wrapper.text()).toContain(copy.outcomes.published)
    expect(wrapper.text()).toContain(copy.outcomes.already_public)
    expect(wrapper.text()).not.toContain(messages[locale].mcp.approval.unpublish.outcomes.unpublished)
    expect(wrapper.findAll('bdi[dir=ltr]').map(node => node.text())).toEqual([
      '81', '42', '9', '10', '"form-81-v10"', '82', '42', '12', '12', '"form-82-v12"',
      '83', '42', '6', '7', '"form-83-v7"',
    ])
  })

  it('refuses a result whose variant differs from the approved preview', () => {
    for (const [preview, result] of [
      [publishPreviewFixture(), unpublishResultFixture()],
      [unpublishPreviewFixture(), publishResultFixture()],
    ]) {
      const wrapper = render(McpUnpublishResult, { preview, result })
      expect(wrapper.get('[role=alert]').text()).toBe(he.mcp.approval.errors.invalid_response)
      expect(wrapper.find('ol').exists()).toBe(false)
    }
  })

  it('localizes every publish transition, consequence and recorded outcome in English and Hebrew', () => {
    for (const copy of [en.mcp.approval, he.mcp.approval]) {
      expect(copy.operations.forms_visibility).toBeTruthy()
      for (const key of ['title', 'no_changes', 'dependencies_help', 'quota_impact', 'result_title', 'result_help']) {
        expect(copy.publish[key]).toBeTruthy()
      }
      for (const consequence of MCP_PUBLISH_CONSEQUENCES) expect(copy.consequences[consequence]).toBeTruthy()
      for (const key of ['targets', 'changes', 'unchanged']) {
        expect(copy.publish.preview_counts[key]).toBeTruthy()
        expect(copy.publish.result_counts[key]).toBeTruthy()
      }
      for (const key of ['publish', 'no_op']) expect(copy.publish.transitions[key]).toBeTruthy()
      for (const key of ['published', 'already_public']) expect(copy.publish.outcomes[key]).toBeTruthy()
    }
  })
})
