import { mcpError } from './errors.js'
import { assertShape as assert, closedRecord as record, boundedInteger as integer, boundedText as text, freeze, assertJsonBudget } from './closed-contract.js'

export const MCP_TRASH_CONSEQUENCES = [
  'hides_forms', 'prevents_new_submissions', 'preserves_submissions_and_versions',
  'does_not_recall_prior_deliveries', 'no_change',
]
export const MCP_UNPUBLISH_CONSEQUENCES = [
  'public_form_and_edit_links_unavailable', 'preserves_submissions_versions_and_integrations',
  'does_not_cancel_issued_signing_requests', 'does_not_recall_prior_deliveries',
  'other_links_and_jobs_keep_existing_access_checks', 'normal_platform_safety_checks', 'no_change',
]
export const MCP_PUBLISH_CONSEQUENCES = [
  'public_form_and_links_available', 'responses_run_integrations_and_notifications',
  'counts_toward_active_form_limit', 'requires_verified_email',
  'first_publication_follows_native_publishing', 'normal_platform_safety_checks', 'no_change',
]
const TRASH = {
  operation: 'forms.trash', variants: ['single', 'trash'], transition: 'trash', settled: null,
  consequences: MCP_TRASH_CONSEQUENCES.slice(0, -1), changed: 'trashed', unchanged: 'already_trashed',
}
// `settled` is the visibility a variant ends in: a frozen target already there is the only no-op.
const UNPUBLISH = {
  operation: 'forms.visibility', variants: ['draft'], transition: 'unpublish', settled: 'draft',
  consequences: MCP_UNPUBLISH_CONSEQUENCES.slice(0, -1), changed: 'unpublished', unchanged: 'already_draft',
}
const PUBLISH = {
  operation: 'forms.visibility', variants: ['publish'], transition: 'publish', settled: 'public',
  consequences: MCP_PUBLISH_CONSEQUENCES.slice(0, -1), changed: 'published', unchanged: 'already_public',
}
const PREVIEW_KEYS = [
  'kind', 'version', 'operation_type', 'operation_version', 'variant', 'targets',
  'counts', 'consequences', 'cost', 'quota', 'effect',
]

function selection(items, variant, profile) {
  assert(profile.variants.includes(variant) && Array.isArray(items) && items.length >= 1 && items.length <= 25)
  assert(variant !== 'single' || items.length === 1)
}

function counts(value, total, changed) {
  record(value, ['targets', 'changes', 'unchanged'])
  assert(value.targets === total && value.changes === changed && value.unchanged === total - changed)
  return { targets: total, changes: changed, unchanged: total - changed }
}

function targetOrder(item, index, items) {
  assert(integer(item.workspace_id, 1) && integer(item.form_id, 1)
    && item.workspace_id === items[0].workspace_id && (index === 0 || items[index - 1].form_id < item.form_id))
}

function readLifecyclePreview(value, operationType, operationVersion, profile) {
  if (value?.kind !== 'form_lifecycle' || value.version !== 1 || operationType !== profile.operation || operationVersion !== 1) {
    throw mcpError('unsupported_preview')
  }
  record(value, PREVIEW_KEYS)
  assert(value.operation_type === operationType && value.operation_version === operationVersion && value.effect === 'not_executed')
  selection(value.targets, value.variant, profile)
  const targets = value.targets.map((target, index) => {
    record(target, ['workspace_id', 'form_id', 'expected_revision', 'title', 'visibility', 'transition'])
    targetOrder(target, index, value.targets)
    assert(integer(target.expected_revision, 1) && ['draft', 'public', 'closed'].includes(target.visibility)
      && [profile.transition, 'no_op'].includes(target.transition))
    if (profile.settled) {
      assert(target.transition === (target.visibility === profile.settled ? 'no_op' : profile.transition))
    }
    return {
      workspace_id: target.workspace_id, form_id: target.form_id, expected_revision: target.expected_revision,
      title: text(target.title, 500, 1), visibility: target.visibility, transition: target.transition,
    }
  })
  const changes = targets.filter(target => target.transition === profile.transition).length
  const expected = changes === 0 ? ['no_change'] : profile.consequences
  assert(Array.isArray(value.consequences) && value.consequences.length === expected.length
    && value.consequences.every((consequence, index) => consequence === expected[index]))
  record(value.cost, ['kind'])
  assert(value.cost.kind === 'not_applicable' && Array.isArray(value.quota) && value.quota.length === 0)
  const preview = {
    kind: 'form_lifecycle', version: 1, operation_type: operationType, operation_version: operationVersion,
    variant: value.variant, targets, counts: counts(value.counts, targets.length, changes),
    consequences: [...expected], cost: { kind: 'not_applicable' }, quota: [], effect: 'not_executed',
  }
  assertJsonBudget(preview)
  return freeze(preview)
}

function readLifecycleResult(value, originalPreview, profile) {
  const preview = readLifecyclePreview(originalPreview, profile.operation, 1, profile)
  const recorded = profile.operation === 'forms.visibility'
  record(value, ['kind', 'version', 'operation_type', 'operation_version', 'variant', 'items', 'counts', 'effect', ...(recorded ? ['observation'] : [])])
  assert(value.kind === 'form_lifecycle_result' && value.version === 1 && value.operation_type === profile.operation
    && value.operation_version === 1 && value.effect === 'committed' && value.variant === preview.variant)
  assert(!recorded || value.observation === 'recorded')
  selection(value.items, value.variant, profile)
  assert(value.items.length === preview.targets.length)
  const items = value.items.map((item, index) => {
    record(item, ['workspace_id', 'form_id', 'previous_revision', 'revision', 'etag', 'outcome'])
    targetOrder(item, index, value.items)
    const target = preview.targets[index]
    const changed = target.transition === profile.transition
    assert(item.workspace_id === target.workspace_id && item.form_id === target.form_id
      && item.previous_revision === target.expected_revision && integer(item.revision, 1)
      && item.revision === item.previous_revision + Number(changed)
      && item.outcome === (changed ? profile.changed : profile.unchanged)
      && item.etag === `"form-${item.form_id}-v${item.revision}"`)
    return {
      workspace_id: item.workspace_id, form_id: item.form_id, previous_revision: item.previous_revision,
      revision: item.revision, etag: item.etag, outcome: item.outcome,
    }
  })
  const result = {
    kind: 'form_lifecycle_result', version: 1, operation_type: profile.operation, operation_version: 1,
    variant: value.variant, ...(recorded ? { observation: 'recorded' } : {}),
    items, counts: counts(value.counts, items.length, preview.counts.changes), effect: 'committed',
  }
  assertJsonBudget(result)
  return freeze(result)
}

export function readMcpTrashPreview(value, operationType, operationVersion) {
  return readLifecyclePreview(value, operationType, operationVersion, TRASH)
}

export function readMcpTrashResult(value, originalPreview) {
  return readLifecycleResult(value, originalPreview, TRASH)
}

export function readMcpUnpublishPreview(value, operationType, operationVersion) {
  return readLifecyclePreview(value, operationType, operationVersion, UNPUBLISH)
}

export function readMcpUnpublishResult(value, originalPreview) {
  return readLifecycleResult(value, originalPreview, UNPUBLISH)
}

export function readMcpPublishPreview(value, operationType, operationVersion) {
  return readLifecyclePreview(value, operationType, operationVersion, PUBLISH)
}

export function readMcpPublishResult(value, originalPreview) {
  return readLifecycleResult(value, originalPreview, PUBLISH)
}

// One `forms.visibility` operation, two closed profiles: the variant of the
// preview the person approved picks the profile, and every other variant fails closed.
function visibilityProfile(preview) {
  return preview?.variant === 'publish' ? PUBLISH : UNPUBLISH
}

export function readMcpVisibilityPreview(value, operationType, operationVersion) {
  return readLifecyclePreview(value, operationType, operationVersion, visibilityProfile(value))
}

export function readMcpVisibilityResult(value, originalPreview) {
  return readLifecycleResult(value, originalPreview, visibilityProfile(originalPreview))
}
