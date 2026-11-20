import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import { mount } from '@vue/test-utils'
import McpApprovalVerification from '~/components/mcp/McpApprovalVerification.vue'
import McpOperationReceipt from '~/components/mcp/McpOperationReceipt.vue'
import McpApprovalPreview from '~/components/mcp/McpApprovalPreview.vue'
import McpApprovalValue from '~/components/mcp/McpApprovalValue.vue'
import he from '../../i18n/lang/he.json'
import en from '../../i18n/lang/en.json'
import { MCP_JOB_STATES } from '~/lib/mcp/approval-contracts.js'
import { MCP_OPERATION_FAILURES } from '~/lib/mcp/errors.js'
import { MCP_AUTHORING_CONSEQUENCES, MCP_AUTHORING_OPERATIONS, MCP_AUTHORING_SETTINGS, readMcpApprovalPreview } from '~/lib/mcp/approval-previews.js'
import { authoringPreviewFixture, operationReceiptFixture } from '../utils/mcp-approval-fixtures'

const wrappers = []
const stubs = {
  UButton: {
    props: ['label', 'disabled', 'loading', 'type'],
    template: '<button :type="type" :disabled="disabled || loading"><slot>{{ label }}</slot></button>',
  },
  UIcon: true,
  Icon: true,
}
function translate(key, params = {}) {
  const message = key.split('.').reduce((value, part) => value?.[part], he)
  return typeof message === 'string' ? message.replace(/\{(\w+)\}/g, (_, name) => String(params[name] ?? name)) : key
}
function render(component, props) {
  const wrapper = mount(component, { props, global: { stubs } })
  wrappers.push(wrapper)
  return wrapper
}
function verificationForm({ mfa = false, ...props } = {}) {
  return render(McpApprovalVerification, {
    verification: { password_required: true, two_factor_required: mfa, passwordless_supported: false }, ...props,
  })
}
async function fill(wrapper, code = null) {
  await wrapper.get('input[type=checkbox]').setValue(true)
  await wrapper.get('input[name=mcp-current-password]').setValue('SENTINEL_PASSWORD')
  if (code) await wrapper.get('input[name=mcp-current-two-factor]').setValue(code)
}

beforeEach(() => {
  vi.stubGlobal('useI18n', () => ({ t: translate, locale: ref('he') }))
})
afterEach(() => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount())
  vi.unstubAllGlobals()
})

describe('Fresh operation verification UI', () => {
  it('starts with no consent or credentials and has labeled current-password inputs', () => {
    const wrapper = verificationForm()
    const input = wrapper.get('input[name=mcp-current-password]')
    expect(input.attributes('type')).toBe('password')
    expect(input.attributes('autocomplete')).toBe('current-password')
    expect(input.attributes('dir')).toBe('ltr')
    expect(wrapper.find(`label[for="${input.attributes('id')}"]`).text()).toContain(he.mcp.approval.password)
    expect(wrapper.get('input[type=checkbox]').element.checked).toBe(false)
    expect(wrapper.get('button[type=submit]').element.disabled).toBe(true)
    expect(wrapper.text()).toContain(he.mcp.approval.passwordless_help)
    expect(wrapper.find('input[name=mcp-current-two-factor]').exists()).toBe(false)
  })

  it.each(['123456', 'aB12CD34'])('sends exact fresh verification once and clears all inputs and emitted credentials immediately: %s', async code => {
    const received = []
    const wrapper = verificationForm({ mfa: true, onDecision: (decision, data) => received.push({ decision, ...data }) })
    await fill(wrapper, code)
    expect(wrapper.get('input[name=mcp-current-two-factor]').attributes('autocomplete')).toBe('one-time-code')
    expect(wrapper.get('button[type=submit]').element.disabled).toBe(false)
    await wrapper.get('form').trigger('submit')
    expect(received).toEqual([{ decision: 'approve', password: 'SENTINEL_PASSWORD', two_factor_code: code }])
    expect(wrapper.get('input[name=mcp-current-password]').element.value).toBe('')
    expect(wrapper.get('input[name=mcp-current-two-factor]').element.value).toBe('')
    expect(wrapper.get('input[type=checkbox]').element.checked).toBe(false)
    expect(wrapper.emitted('decision')).toEqual([['approve', {}]])
    expect(wrapper.get('button[type=submit]').element.disabled).toBe(true)
  })

  it('denies without credentials even after the verification cap and clears any typed inputs', async () => {
    const received = []
    const wrapper = verificationForm({ mfa: true, onDecision: (decision, data) => received.push({ decision, ...data }) })
    await fill(wrapper, '123456')
    await wrapper.setProps({ locked: true })
    const deny = wrapper.findAll('button').find(button => button.text() === he.mcp.approval.deny)!
    expect(deny.element.disabled).toBe(false)
    expect(wrapper.get('button[type=submit]').element.disabled).toBe(true)
    await deny.trigger('click')
    expect(received).toEqual([{ decision: 'deny' }])
    expect(wrapper.get('input[name=mcp-current-password]').element.value).toBe('')
    expect(wrapper.get('input[name=mcp-current-two-factor]').element.value).toBe('')
  })

  it('requires an explicit decision and never auto-submits a complete MFA code', async () => {
    const wrapper = verificationForm({ mfa: true })
    await fill(wrapper, '123456')
    expect(wrapper.emitted('decision')).toBeUndefined()
    await wrapper.setProps({ pending: 'approve' })
    await wrapper.get('form').trigger('submit')
    expect(wrapper.emitted('decision')).toBeUndefined()
  })

  it('clears native input values synchronously before a document can enter the back-forward cache', async () => {
    const wrapper = verificationForm({ mfa: true })
    await fill(wrapper, '123456')
    window.dispatchEvent(new Event('pagehide'))
    expect(wrapper.get('input[name=mcp-current-password]').element.value).toBe('')
    expect(wrapper.get('input[name=mcp-current-two-factor]').element.value).toBe('')
    expect(wrapper.emitted('decision')).toBeUndefined()
  })
})

describe('Honest operation receipt presentation', () => {
  it.each(MCP_JOB_STATES)('labels %s as an exact response state, not live progress or implied execution', state => {
    const wrapper = render(McpOperationReceipt, { receipt: operationReceiptFixture(state) })
    expect(wrapper.get('[role=status]').text()).toBe(he.mcp.approval.states[state])
    expect(wrapper.text()).toContain(he.mcp.approval.state_help[state])
    expect(wrapper.text()).toContain(he.mcp.approval.receipt_no_polling)
    expect(wrapper.findAll('button,a')).toHaveLength(0)
  })

  it('renders only opaque ordinals and fixed localized outcome codes, never recipient identifiers', () => {
    const receipt = {
      ...operationReceiptFixture('uncertain'), total: 2, accepted: 1, uncertain: 1,
      outcomes: [{ item_id: 1, state: 'accepted', code: null }, { item_id: 2, state: 'uncertain', code: 'unknown_effect' }],
    }
    const wrapper = render(McpOperationReceipt, { receipt })
    expect(wrapper.text()).toContain(he.mcp.approval.outcomes_help)
    expect(wrapper.text()).toContain(he.mcp.approval.outcome_codes.unknown_effect)
    expect(wrapper.findAll('li').map(item => item.find('bdi').text())).toEqual(['#1', '#2'])
  })

  it('covers every core state and failure in both English and Hebrew', () => {
    for (const messages of [en, he]) {
      for (const state of MCP_JOB_STATES) {
        expect(messages.mcp.approval.states[state]).toBeTruthy()
        expect(messages.mcp.approval.state_help[state]).toBeTruthy()
      }
      for (const code of MCP_OPERATION_FAILURES) expect(messages.mcp.approval.errors[code]).toBeTruthy()
      for (const operation of MCP_AUTHORING_OPERATIONS) expect(messages.mcp.approval.operations[operation.replaceAll('.', '_')]).toBeTruthy()
      for (const setting of MCP_AUTHORING_SETTINGS) expect(messages.mcp.approval.settings[setting.replaceAll('.', '_')]).toBeTruthy()
      for (const consequence of MCP_AUTHORING_CONSEQUENCES) expect(messages.mcp.approval.consequences[consequence]).toBeTruthy()
    }
  })
})

describe('Inert exact authoring preview', () => {
  it('shows safety processing only when frozen in the changed preview, never as completed processing or an invented no-op effect', () => {
    const historical = authoringPreviewFixture()
    expect(render(McpApprovalPreview, { preview: historical }).text()).not.toContain(he.mcp.approval.consequences.standard_automated_safety_processing)
    const preview = authoringPreviewFixture()
    preview.consequences.push('standard_automated_safety_processing')
    const wrapper = render(McpApprovalPreview, { preview })
    expect(wrapper.text()).toContain(he.mcp.approval.consequences.standard_automated_safety_processing)
    expect(wrapper.text()).toContain(he.mcp.approval.cost_not_applicable)
    expect(wrapper.findAll('input,button,a')).toHaveLength(0)
    const noOp = {
      ...preview, changes: [], affected_field_ids: [], referenced_field_ids: [],
      counts: { changes: 0, affected_fields: 0, settings: 0 }, consequences: ['no_change'],
    }
    expect(render(McpApprovalPreview, { preview: noOp }).text()).not.toContain(he.mcp.approval.consequences.standard_automated_safety_processing)
  })

  it('shows a localized purpose, immutable target/revision, consequences and complete before/after values without fetching anything', () => {
    const value = authoringPreviewFixture()
    value.target.title = '<img src=https://evil.example/pixel>'
    value.changes[0].facts[0].after = { kind: 'text', text: '<a href="javascript:alert(1)">Not a link</a>' }
    const preview = readMcpApprovalPreview(value, value.operation_type, 1)
    const wrapper = render(McpApprovalPreview, { preview })
    expect(wrapper.text()).toContain(he.mcp.approval.operations.forms_fields_draft)
    expect(wrapper.text()).toContain(value.target.title)
    expect(wrapper.text()).toContain(value.changes[0].facts[0].after.text)
    expect(wrapper.text()).toContain(he.mcp.approval.expected_revision)
    expect(wrapper.text()).toContain(he.mcp.approval.consequences.preserves_existing_submissions)
    expect(wrapper.text()).toContain(he.mcp.approval.before)
    expect(wrapper.text()).toContain(he.mcp.approval.after)
    expect(wrapper.findAll('img,a,iframe,script')).toHaveLength(0)
    expect(wrapper.findAll('input,button')).toHaveLength(0)
  })

  it.each([
    [{ kind: 'absent' }, he.mcp.approval.values.absent],
    [{ kind: 'null' }, he.mcp.approval.values.null],
    [{ kind: 'text', text: '' }, he.mcp.approval.values.empty_text],
    [{ kind: 'references', values: [] }, he.mcp.approval.values.no_references],
    [{ kind: 'options', values: [] }, he.mcp.approval.values.no_options],
  ])('visibly distinguishes explicit empty and missing values: %j', (value, label) => {
    expect(render(McpApprovalValue, { value }).text()).toBe(label)
  })

  it('never rounds decimals, normalizes composite fields, linkifies URLs or evaluates domain lines', () => {
    const decimal = render(McpApprovalValue, { value: { kind: 'decimal', value: '123456789012345678.000001' } })
    expect(decimal.text()).toBe('123456789012345678.000001')
    const fields = render(McpApprovalValue, { value: { kind: 'references', values: ['group::amount', 'other::amount'] } })
    expect(fields.findAll('bdi').map(item => item.text())).toEqual(['group::amount', 'other::amount'])
    const lines = render(McpApprovalValue, { value: { kind: 'lines', format: 'logic', values: [
      'https://evil.example', '<img src=x onerror=alert(1)>',
    ] } })
    expect(lines.findAll('a,img,iframe')).toHaveLength(0)
    expect(lines.text()).toContain('<img src=x onerror=alert(1)>')
  })
})
