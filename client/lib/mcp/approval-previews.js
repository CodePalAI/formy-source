import { mcpError } from './errors.js'
import { readMcpTrashPreview, readMcpVisibilityPreview } from './approval-lifecycle.js'
import { readMcpExportPreview } from './approval-exports.js'
import { readMcpCancellationPreview } from './approval-cancellation.js'
import { assertShape as assert, closedRecord as record, boundedInteger as integer, boundedText as text, uniqueList, freeze, matchesEntire, jsonBytes, assertJsonBudget, isMcpFieldReference as reference } from './closed-contract.js'

export const MCP_AUTHORING_OPERATIONS = [
  'forms.fields.draft', 'forms.settings.draft', 'forms.calculations.draft', 'forms.logic.draft',
]
export const MCP_AUTHORING_CONSEQUENCES = [
  'changes_live_form', 'removes_definition_fields', 'changes_required_answers', 'changes_visibility_rules',
  'changes_calculation_results', 'changes_respondent_routing', 'changes_form_presentation',
  'changes_future_submission_behavior', 'changes_sensitive_field_definition', 'requires_plan_entitlement',
  'preserves_existing_submissions', 'standard_automated_safety_processing', 'no_change',
]
const CHANGE_KINDS = {
  'forms.fields.draft': ['field_added', 'field_updated', 'field_removed', 'field_moved', 'field_duplicated'],
  'forms.settings.draft': ['setting_changed'],
  'forms.calculations.draft': ['calculation_changed'],
  'forms.logic.draft': ['logic_changed'],
}
const LINE_FORMATS = new Set(['logic', 'validation', 'repeater', 'field_definition'])
export const MCP_AUTHORING_SETTINGS = [
  'set_branding.color', 'set_branding.theme', 'set_branding.border_radius',
  'set_branding.size', 'set_branding.text_size', 'set_branding.width', 'set_branding.dark_mode',
  'set_branding.transparent_background', 'set_branding.uppercase_labels', 'set_branding.no_branding',
  'set_experience.show_progress_bar', 'set_experience.auto_focus', 'set_experience.auto_save',
  'set_experience.confetti_on_submission', 'set_experience.submit_button_text', 'set_experience.re_fill_button_text',
  'set_success_page.success_template', 'set_success_page.submitted_text', 'set_success_page.success_cta_text',
  'set_success_page.success_cta_url', 'set_success_page.redirect_url',
  'set_seo.page_title', 'set_seo.page_description',
]

function optionId(value) {
  return typeof value === 'string' && value.length <= 100 && matchesEntire(value, /^[A-Za-z0-9][A-Za-z0-9_-]*$/)
}

function list(value, maximum, minimum = 0) {
  assert(Array.isArray(value) && value.length >= minimum && value.length <= maximum)
}

function readValue(value) {
  assert(value && typeof value.kind === 'string')
  switch (value.kind) {
    case 'absent':
    case 'null':
      record(value, ['kind'])
      return { kind: value.kind }
    case 'text':
      record(value, ['kind', 'text'])
      return { kind: 'text', text: text(value.text, 10000) }
    case 'boolean':
      record(value, ['kind', 'value'])
      assert(typeof value.value === 'boolean')
      return { kind: 'boolean', value: value.value }
    case 'integer':
      record(value, ['kind', 'value'])
      assert(integer(value.value, -Number.MAX_SAFE_INTEGER))
      return { kind: 'integer', value: value.value }
    case 'decimal':
      record(value, ['kind', 'value'])
      assert(typeof value.value === 'string' && value.value.length <= 26
        && matchesEntire(value.value, /^-?(?:0|[1-9][0-9]{0,17})(?:\.[0-9]{1,6})?$/))
      return { kind: 'decimal', value: value.value }
    case 'references':
      record(value, ['kind', 'values'])
      return { kind: 'references', values: uniqueList(value.values, 200, reference) }
    case 'options': {
      record(value, ['kind', 'values'])
      list(value.values, 100)
      const ids = new Set()
      return { kind: 'options', values: value.values.map(option => {
        record(option, ['id', 'name'])
        assert(optionId(option.id) && !ids.has(option.id))
        ids.add(option.id)
        return { id: option.id, name: text(option.name, 200) }
      }) }
    }
    case 'lines':
      record(value, ['kind', 'format', 'values'])
      assert(LINE_FORMATS.has(value.format))
      list(value.values, 100, 1)
      return { kind: 'lines', format: value.format, values: value.values.map(line => text(line, 500, 1)) }
    default:
      throw mcpError('unsupported_preview')
  }
}

export function readMcpApprovalPreview(value, operationType, operationVersion) {
  if (value?.kind === 'operation_cancellation') return readMcpCancellationPreview(value, operationType, operationVersion)
  if (value?.kind === 'form_lifecycle') {
    return operationType === 'forms.visibility'
      ? readMcpVisibilityPreview(value, operationType, operationVersion)
      : readMcpTrashPreview(value, operationType, operationVersion)
  }
  if (value?.kind === 'submission_export_snapshot') return readMcpExportPreview(value, operationType, operationVersion)
  if (value?.kind !== 'form_authoring' || value.version !== 1 || operationVersion !== 1
    || !MCP_AUTHORING_OPERATIONS.includes(operationType)) throw mcpError('unsupported_preview')
  record(value, [
    'kind', 'version', 'operation_type', 'operation_version', 'target', 'affected_field_ids',
    'referenced_field_ids', 'changes', 'counts', 'consequences', 'cost', 'quota', 'effect',
  ])
  assert(value.operation_type === operationType && value.operation_version === operationVersion && value.effect === 'not_executed')
  record(value.target, ['workspace_id', 'form_id', 'expected_revision', 'title', 'visibility'])
  assert(['workspace_id', 'form_id', 'expected_revision'].every(key => integer(value.target[key], 1)))
  assert(['draft', 'public', 'closed'].includes(value.target.visibility))
  const target = {
    workspace_id: value.target.workspace_id, form_id: value.target.form_id, expected_revision: value.target.expected_revision,
    title: text(value.target.title, 255), visibility: value.target.visibility,
  }
  const affected = uniqueList(value.affected_field_ids, 200, reference)
  const referenced = uniqueList(value.referenced_field_ids, 500, reference)
  assert(affected.every(field => referenced.includes(field)))
  list(value.changes, 100)
  const changedFields = new Set()
  const changedSettings = new Set()
  const changeKeys = new Set()
  let factBytes = 0
  let fieldDelta = 0
  let removesFields = false
  const changes = value.changes.map(change => {
    record(change, ['kind', 'field_id', 'setting', 'facts'])
    assert(CHANGE_KINDS[operationType].includes(change.kind))
    if (change.kind === 'setting_changed') {
      assert(change.field_id === null && MCP_AUTHORING_SETTINGS.includes(change.setting) && !changedSettings.has(change.setting))
      changedSettings.add(change.setting)
    } else {
      assert(reference(change.field_id) && affected.includes(change.field_id) && change.setting === null)
      changedFields.add(change.field_id)
    }
    const key = `${change.kind}:${change.field_id ?? change.setting}`
    assert(!changeKeys.has(key))
    changeKeys.add(key)
    const addsField = ['field_added', 'field_duplicated'].includes(change.kind)
    const removesField = change.kind === 'field_removed'
    fieldDelta += addsField ? 1 : removesField ? -1 : 0
    removesFields ||= removesField
    list(change.facts, 100, 1)
    const factNames = new Set()
    return {
      kind: change.kind, field_id: change.field_id, setting: change.setting,
      facts: change.facts.map(fact => {
        record(fact, ['name', 'before', 'after'])
        const safe = { name: text(fact.name, 100, 1), before: readValue(fact.before), after: readValue(fact.after) }
        assert(!factNames.has(safe.name) && JSON.stringify(safe.before) !== JSON.stringify(safe.after))
        factNames.add(safe.name)
        assert((!addsField || safe.before.kind === 'absent') && (!removesField || safe.after.kind === 'absent'))
        factBytes += jsonBytes(safe)
        assert(factBytes <= 65536)
        return safe
      }),
    }
  })
  assert(changedFields.size === affected.length && affected.every(field => changedFields.has(field)))
  record(value.counts, ['changes', 'affected_fields', 'settings'])
  assert(value.counts.changes === changes.length && value.counts.affected_fields === affected.length
    && value.counts.settings === changes.filter(change => change.kind === 'setting_changed').length)
  const consequences = uniqueList(value.consequences, 12, consequence => MCP_AUTHORING_CONSEQUENCES.includes(consequence))
  assert(consequences.includes('no_change') === (changes.length === 0))
  assert(consequences.includes('removes_definition_fields') === removesFields)
  assert(consequences.includes('changes_live_form') === (changes.length > 0 && target.visibility !== 'draft'))
  assert(changes.length > 0 || (consequences.length === 1 && consequences[0] === 'no_change'))
  record(value.cost, ['kind'])
  assert(value.cost.kind === 'not_applicable')
  list(value.quota, 1)
  const quota = value.quota.map(item => {
    record(item, ['resource', 'delta'])
    assert(item.resource === 'form_fields' && integer(item.delta, -200, 200))
    return { resource: 'form_fields', delta: item.delta }
  })
  assert(fieldDelta === 0 ? quota.length === 0 : quota.length === 1 && quota[0].delta === fieldDelta)
  const preview = {
    kind: 'form_authoring', version: 1, operation_type: operationType, operation_version: operationVersion,
    target, affected_field_ids: affected, referenced_field_ids: referenced, changes,
    counts: { changes: changes.length, affected_fields: affected.length, settings: value.counts.settings },
    consequences, cost: { kind: 'not_applicable' }, quota, effect: 'not_executed',
  }
  assertJsonBudget(preview)
  return freeze(preview)
}
