import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import { mount } from '@vue/test-utils'
import McpApprovalPreview from '~/components/mcp/McpApprovalPreview.vue'
import McpCancellationResult from '~/components/mcp/McpCancellationResult.vue'
import McpOperationReceipt from '~/components/mcp/McpOperationReceipt.vue'
import { MCP_CANCELLATION_TARGETS, MCP_CANCELLATION_WARNINGS } from '~/lib/mcp/approval-cancellation.js'
import {
  CANCELLATION_TARGET_ID, cancellationContractFixtures, cancellationPreviewFixture,
  cancellationReceiptFixture, cancellationResultFixture,
} from '../utils/mcp-cancellation-fixtures'
import { OPERATION_ID, operationReceiptFixture } from '../utils/mcp-approval-fixtures'
import en from '../../i18n/lang/en.json'
import he from '../../i18n/lang/he.json'

const wrappers = []
const messages = { en, he }
const fetch = vi.fn()
const nativeFetch = vi.fn()
let language = 'he'
const cases = Object.entries(cancellationContractFixtures()).flatMap(([name, pair]) =>
  ['en', 'he'].map(locale => ({ name, locale, ...pair })),
)
function render(component, props) {
  const wrapper = mount(component, { props })
  wrappers.push(wrapper)
  return wrapper
}
function facts(wrapper) {
  return Object.fromEntries(wrapper.findAll('dl > div').map(node => [node.get('dt').text(), node.get('dd').text()]))
}
beforeEach(() => {
  language = 'he'
  fetch.mockReset()
  nativeFetch.mockReset()
  vi.stubGlobal('$fetch', fetch)
  vi.stubGlobal('fetch', nativeFetch)
  vi.stubGlobal('useI18n', () => ({
    locale: ref(language),
    t: (key, values = {}) => {
      const text = key.split('.').reduce((value, part) => value?.[part], messages[language]) ?? key
      return String(text).replace(/\{(\w+)\}/g, (match, name) => values[name] ?? match)
    },
  }))
})
afterEach(() => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount())
  expect(fetch).not.toHaveBeenCalled()
  expect(nativeFetch).not.toHaveBeenCalled()
  vi.unstubAllGlobals()
})

describe('Inert cancellation review and historical outcome', () => {
  it.each(cases)('renders the exact $name review with ordered limits in $locale', ({ locale, preview }) => {
    language = locale
    const wrapper = render(McpApprovalPreview, { preview })
    const copy = messages[locale].mcp.approval
    const displayed = facts(wrapper)
    expect(wrapper.get('h3').text()).toBe(copy.operations.operations_cancel)
    expect(wrapper.text()).toContain(copy.not_executed)
    expect(displayed[copy.cancellation.target_id]).toBe(preview.target_operation_id)
    expect(displayed[copy.cancellation.target_type]).toContain(preview.target_operation_type)
    expect(displayed[copy.cancellation.target_type]).toContain(copy.operations[preview.target_operation_type.replaceAll('.', '_')])
    expect(displayed[copy.cancellation.observed_state]).toBe(copy.states[preview.observed_state])
    expect(displayed[copy.cancellation.source_mode]).toBe(copy.cancellation.source_modes[preview.source_proof_mode])
    expect(displayed[copy.cancellation.pending_approval_included]).toBe(copy.values[String(preview.pending_approval_included)])
    expect(displayed[copy.cancellation.planned_items]).toBe(String(preview.planned_items))
    expect(displayed[copy.cancellation.max_unstarted_items]).toBe(String(preview.max_unstarted_items))
    expect(wrapper.text()).toContain(copy.cancellation[`${preview.source_proof_mode}_help`])
    expect(wrapper.text()).toContain(copy.cancellation.bounds_help)
    expect(wrapper.text()).toContain(copy.cancellation.horizon_help)
    expect(wrapper.findAll('ul > li').map(node => node.text())).toEqual(
      MCP_CANCELLATION_WARNINGS.map(warning => copy.cancellation.warnings[warning]),
    )
    expect(wrapper.get('time').attributes('datetime')).toBe(preview.expires_no_later_than)
    expect(wrapper.findAll('bdi[dir=ltr]').map(node => node.text())).toEqual([
      preview.target_operation_id, preview.target_operation_type, String(preview.planned_items),
      String(preview.max_unstarted_items), preview.expires_no_later_than,
    ])
    expect(wrapper.findAll('img,a,iframe,script,button,input,pre,code')).toHaveLength(0)
    expect(wrapper.text()).not.toContain('mcp.approval.')
  })

  it.each(cases)('keeps the $name result historical and separate from command counts in $locale', ({ locale, preview, result }) => {
    language = locale
    const wrapper = render(McpCancellationResult, { preview, result })
    const copy = messages[locale].mcp.approval
    const displayed = facts(wrapper)
    expect(wrapper.get('section').attributes('aria-label')).toBe(copy.cancellation.result_title)
    expect(wrapper.get('h3').text()).toBe(copy.cancellation.result_title)
    expect(wrapper.text()).toContain(copy.cancellation.result_help)
    expect(wrapper.text()).toContain(copy.cancellation.outcomes[result.outcome])
    expect(wrapper.text()).toContain(copy.cancellation.warnings.no_rollback)
    expect(displayed[copy.cancellation.target_id]).toBe(CANCELLATION_TARGET_ID)
    expect(displayed[copy.cancellation.target_type]).toContain(preview.target_operation_type)
    expect(displayed[copy.cancellation.target_type]).toContain(copy.operations[preview.target_operation_type.replaceAll('.', '_')])
    expect(displayed[copy.cancellation.snapshot_state]).toBe(copy.states[result.target_receipt_at_commit.state])
    expect(displayed[copy.cancellation.pending_approval_cancelled]).toBe(copy.values[String(result.pending_approval_cancelled)])
    expect(displayed[copy.cancellation.newly_cancelled_items]).toBe(String(result.newly_cancelled_items))
    expect(displayed[copy.cancellation.target_cancel_requested]).toBe(copy.values[String(result.target_receipt_at_commit.cancel_requested)])
    for (const counter of ['total', 'completed', 'accepted', 'failed', 'uncertain']) {
      expect(displayed[copy.counts[counter]]).toBe(String(result.target_receipt_at_commit[counter]))
    }
    expect(wrapper.text()).not.toContain(OPERATION_ID)
    expect(wrapper.text()).not.toContain(copy.cancellation.command_receipt_title)
    expect(wrapper.text()).not.toContain('mcp.approval.')
    expect(wrapper.findAll('a,img,iframe,script,button,input,pre,code')).toHaveLength(0)
  })

  it('preserves the pending export distinction: one planned effect, zero persisted and newly stopped items', () => {
    const { preview, result } = cancellationContractFixtures().pending_export_approval_cancelled
    const review = facts(render(McpApprovalPreview, { preview }))
    const outcome = facts(render(McpCancellationResult, { preview, result }))
    const copy = he.mcp.approval
    expect(review[copy.cancellation.planned_items]).toBe('1')
    expect(review[copy.cancellation.max_unstarted_items]).toBe('0')
    expect(outcome[copy.counts.total]).toBe('0')
    expect(outcome[copy.cancellation.newly_cancelled_items]).toBe('0')
    expect(outcome[copy.cancellation.pending_approval_cancelled]).toBe(copy.values.true)
  })

  it('shows still-running work with zero newly stopped items rather than a successful-stop claim', () => {
    const pair = cancellationContractFixtures().sending_export_no_recall
    const wrapper = render(McpCancellationResult, pair)
    const copy = he.mcp.approval
    expect(facts(wrapper)[copy.cancellation.snapshot_state]).toBe(copy.states.running)
    expect(facts(wrapper)[copy.cancellation.newly_cancelled_items]).toBe('0')
    expect(wrapper.text()).toContain(copy.cancellation.outcomes.cancellation_requested)
    expect(wrapper.text()).not.toContain(copy.states.cancelled)
    expect(wrapper.get('details > summary').text()).toBe(copy.cancellation.snapshot_outcomes_title)
    expect(wrapper.get('summary').classes()).toContain('min-h-11')
    expect(wrapper.get('summary').classes()).toContain('focus-visible:outline-2')
    expect(wrapper.findAll('ol > li')).toHaveLength(1)
  })

  it('retains an old snapshot and exact inert artifact IDs without refreshing or offering a download', () => {
    const pair = cancellationContractFixtures().completed_during_approval_no_write
    pair.preview.expires_no_later_than = '2001-01-01T00:00:00Z'
    pair.result.target_receipt_at_commit.artifact_ids = ['20000000-0000-4000-8000-000000000002']
    const wrapper = render(McpCancellationResult, pair)
    const copy = he.mcp.approval.cancellation
    expect(wrapper.text()).toContain(copy.result_help)
    expect(wrapper.text()).toContain(copy.snapshot_artifacts_help)
    expect(wrapper.findAll('ul > li').map(node => node.text())).toEqual(pair.result.target_receipt_at_commit.artifact_ids)
    expect(wrapper.findAll('a,button,iframe,img')).toHaveLength(0)
    expect(wrapper.find('[role=status]').exists()).toBe(false)
  })

  it.each([
    { version: 2 }, { operation_type: 'operations.reconcile' }, { target_operation_version: 2 },
    { kind: 'operation_cancellation_result' }, { observed_state: 'succeeded' },
    { target_operation_id: '<img src=https://evil.example/pixel>' },
    { target_title: '<script>private sentinel</script>' }, { effect: 'committed' },
    { warnings: ['all_work_stopped'] }, { current_state: 'cancelled' },
  ])('rejects an unsupported, malformed or stronger preview claim visibly: %j', patch => {
    const wrapper = render(McpApprovalPreview, { preview: { ...cancellationPreviewFixture(), ...patch } })
    expect(wrapper.get('[role=alert]').text()).toBeTruthy()
    expect(wrapper.findAll('h3,dl,ul,pre,code,img,a,script')).toHaveLength(0)
    expect(wrapper.text()).not.toContain('private sentinel')
  })

  it.each([
    () => operationReceiptFixture('succeeded'),
    () => cancellationReceiptFixture('succeeded'),
    () => ({ ...cancellationResultFixture(), outcome: 'all_work_stopped' }),
    () => ({ ...cancellationResultFixture(), rollback: 'completed' }),
    () => ({ ...cancellationResultFixture(), kind: 'operation_cancellation_result' }),
    () => ({ ...cancellationResultFixture(), observation: 'current' }),
    () => ({ ...cancellationResultFixture(), target_operation_id: OPERATION_ID }),
    () => ({
      ...cancellationResultFixture(),
      target_receipt_at_commit: { ...cancellationResultFixture().target_receipt_at_commit, current_state: 'cancelled' },
    }),
    () => ({
      ...cancellationResultFixture(),
      target_receipt_at_commit: { ...cancellationResultFixture().target_receipt_at_commit, artifact_ids: ['javascript:private-sentinel'] },
    }),
  ])('never turns a receipt or malformed projection into a recorded result: %j', fixture => {
    const wrapper = render(McpCancellationResult, { preview: cancellationPreviewFixture(), result: fixture() })
    expect(wrapper.get('[role=alert]').text()).toBe(he.mcp.approval.errors.invalid_response)
    expect(wrapper.findAll('h3,dl,ol,ul,pre,code,a,img,script')).toHaveLength(0)
    expect(wrapper.text()).not.toContain('private-sentinel')
  })

  it('discards a previously rendered result when its original preview binding changes', async () => {
    const wrapper = render(McpCancellationResult, { preview: cancellationPreviewFixture(), result: cancellationResultFixture() })
    expect(wrapper.find('h3').exists()).toBe(true)
    await wrapper.setProps({ preview: { ...cancellationPreviewFixture(), target_operation_id: OPERATION_ID } })
    expect(wrapper.get('[role=alert]').text()).toBe(he.mcp.approval.errors.invalid_response)
    expect(wrapper.find('h3').exists()).toBe(false)
    expect(wrapper.text()).not.toContain(CANCELLATION_TARGET_ID)
  })

  it.each(['en', 'he'])('labels the zero-effect receipt as this command only in %s', locale => {
    language = locale
    const receipt = cancellationReceiptFixture()
    const wrapper = render(McpOperationReceipt, { receipt })
    const copy = messages[locale].mcp.approval
    expect(wrapper.get('h2').text()).toBe(copy.cancellation.command_receipt_title)
    expect(wrapper.get('h2').attributes('tabindex')).toBe('-1')
    expect(wrapper.get('[role=status]').text()).toBe(copy.states.succeeded)
    expect(wrapper.text()).toContain(copy.cancellation.command_state_help)
    expect(wrapper.text()).toContain(copy.cancellation.command_receipt_help)
    expect(wrapper.text()).toContain(copy.receipt_no_polling)
    expect(wrapper.text()).not.toContain(copy.state_help.succeeded)
    expect(wrapper.text()).not.toContain(copy.cancellation.result_title)
    expect(wrapper.text()).not.toContain(CANCELLATION_TARGET_ID)
    expect(facts(wrapper)[copy.cancellation.command_id]).toBe(OPERATION_ID)
    for (const counter of ['total', 'completed', 'accepted', 'failed', 'uncertain']) {
      expect(facts(wrapper)[copy.counts[counter]]).toBe('0')
    }
  })

  it('does not label a stop of the command itself as a confirmed target stop', () => {
    const receipt = { ...cancellationReceiptFixture('cancelled'), cancel_requested: true }
    const wrapper = render(McpOperationReceipt, { receipt })
    expect(wrapper.text()).toContain(he.mcp.approval.cancellation.command_cancel_requested)
    expect(wrapper.text()).not.toContain(he.mcp.approval.cancellation_requested)
  })

  it('preserves the ordinary non-control receipt labels', () => {
    const wrapper = render(McpOperationReceipt, { receipt: operationReceiptFixture('succeeded') })
    const copy = he.mcp.approval
    expect(wrapper.get('h2').text()).toBe(copy.receipt_title)
    expect(wrapper.text()).toContain(copy.state_help.succeeded)
    expect(wrapper.text()).toContain(copy.receipt_counts_help)
    expect(wrapper.text()).not.toContain(copy.cancellation.command_receipt_help)
  })

  it('has matching English and Hebrew keys for every closed origin, source mode, warning and outcome', () => {
    function leaves(value, prefix = '') {
      return Object.entries(value).flatMap(([key, child]) => typeof child === 'string'
        ? [`${prefix}${key}`] : leaves(child, `${prefix}${key}.`))
    }
    expect(leaves(en.mcp.approval.cancellation)).toEqual(leaves(he.mcp.approval.cancellation))
    for (const copy of [en.mcp.approval, he.mcp.approval]) {
      for (const target of MCP_CANCELLATION_TARGETS) expect(copy.operations[target.replaceAll('.', '_')]).toBeTruthy()
      for (const warning of MCP_CANCELLATION_WARNINGS) expect(copy.cancellation.warnings[warning]).toBeTruthy()
      for (const mode of ['pending', 'committed']) expect(copy.cancellation.source_modes[mode]).toBeTruthy()
      for (const outcome of ['cancellation_requested', 'already_requested', 'no_unstarted_work']) {
        expect(copy.cancellation.outcomes[outcome]).toBeTruthy()
      }
    }
  })
})
