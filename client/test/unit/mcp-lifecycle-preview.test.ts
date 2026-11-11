import { describe, expect, it } from 'vitest'
import { readMcpApprovalPreview } from '~/lib/mcp/approval-previews.js'
import { readMcpTrashResult } from '~/lib/mcp/approval-lifecycle.js'
import { readMcpApproval, readMcpOperationReceipt } from '~/lib/mcp/approval-contracts.js'
import { APPROVAL_ID, operationReceiptFixture } from '../utils/mcp-approval-fixtures'
import { TRASH_OPERATION, trashApprovalFixture, trashPreviewFixture, trashResultFixture } from '../utils/mcp-trash-fixtures'

const parse = value => readMcpApprovalPreview(value, 'forms.trash', 1)

describe('Qualified native trash preview v1', () => {
  it('preserves literal titles, exact frozen targets, no-op transitions and immutable counts', () => {
    const input = trashPreviewFixture()
    input.targets[0].title = '  טופס <img src=x> 📝\n  '
    const preview = parse(input)
    expect(preview).toEqual(input)
    expect(preview).not.toBe(input)
    expect(Object.isFrozen(preview.targets[0])).toBe(true)
    expect(Object.isFrozen(preview.counts)).toBe(true)
  })

  it('accepts an exact single-target variant and the full 25-target boundary', () => {
    const single = trashPreviewFixture()
    single.variant = 'single'
    single.targets = single.targets.slice(0, 1)
    single.counts = { targets: 1, changes: 1, unchanged: 0 }
    expect(parse(single)).toEqual(single)
    const full = trashPreviewFixture()
    full.targets = Array.from({ length: 25 }, (_, index) => ({
      ...full.targets[0], form_id: 81 + index, title: 'א📝'.repeat(250),
    }))
    full.counts = { targets: 25, changes: 25, unchanged: 0 }
    expect(parse(full)).toEqual(full)
    full.targets.push({ ...full.targets[0], form_id: 106 })
    full.counts = { targets: 26, changes: 26, unchanged: 0 }
    expect(() => parse(full)).toThrow('invalid_response')
  })

  it('accepts only no_change for an entirely unchanged selection', () => {
    const preview = trashPreviewFixture()
    preview.targets.forEach(target => { target.transition = 'no_op' })
    preview.counts = { targets: 2, changes: 0, unchanged: 2 }
    preview.consequences = ['no_change']
    expect(parse(preview)).toEqual(preview)
    preview.consequences.push('preserves_submissions_and_versions')
    expect(() => parse(preview)).toThrow('invalid_response')
  })

  it.each([
    { operation_type: 'forms.restore' }, { operation_version: 2 }, { variant: 'all_trashed' },
    { variant: 'single' }, { effect: 'committed' }, { effect: 'approved' },
    { targets: [] }, { targets: null },
    { targets: [...trashPreviewFixture().targets].reverse() },
    { targets: [trashPreviewFixture().targets[0], trashPreviewFixture().targets[0]] },
    { counts: { targets: 1, changes: 1, unchanged: 1 } },
    { counts: { targets: 2, changes: 2, unchanged: 0 } },
    { counts: { targets: 2, changes: 1, unchanged: 0 } },
    { counts: { targets: '2', changes: 1, unchanged: 1 } },
    { counts: { targets: 2, changes: 1, unchanged: 1, dependencies: 0 } },
    { consequences: [] }, { consequences: ['no_change'] },
    { consequences: [...trashPreviewFixture().consequences].reverse() },
    { consequences: [...trashPreviewFixture().consequences, 'disables_integrations'] },
    { consequences: [...trashPreviewFixture().consequences, 'erases_journey_rows'] },
    { cost: 'not_applicable' }, { cost: { kind: 'not_applicable', amount_minor: 0 } },
    { quota: [{}] }, { quota: null }, { dependency_count: 0 }, { html: '<script>SENTINEL</script>' },
  ])('rejects expanded or inconsistent preview contracts: %j', patch => {
    expect(() => parse({ ...trashPreviewFixture(), ...patch })).toThrow('invalid_response')
  })

  it.each([
    { workspace_id: '42' }, { workspace_id: 0 }, { workspace_id: 43 },
    { form_id: 0 }, { form_id: 1.5 }, { form_id: Number.MAX_SAFE_INTEGER + 1 },
    { expected_revision: 0 }, { expected_revision: Infinity }, { expected_revision: '9' },
    { title: '' }, { title: 'x'.repeat(501) }, { title: '\ud800' }, { title: null },
    { visibility: 'private' }, { visibility: 'trashed' }, { transition: 'purge' },
    { transition: 'restore' }, { transition: 'already_trashed' },
    { url: 'https://evil.example' }, { dependency_count: 0 }, { signature: 'SENTINEL' },
  ])('rejects malformed, non-finite or unreviewed target values: %j', patch => {
    const value = trashPreviewFixture()
    Object.assign(value.targets[0], patch)
    expect(() => parse(value)).toThrow('invalid_response')
  })

  it('does not invent missing keys, normalize target order or default the declared operation', () => {
    for (const key of Object.keys(trashPreviewFixture())) {
      const value = trashPreviewFixture()
      Reflect.deleteProperty(value, key)
      expect(() => parse(value)).toThrow()
    }
    expect(() => readMcpApprovalPreview(trashPreviewFixture(), undefined, undefined)).toThrow('unsupported_preview')
    expect(() => readMcpApprovalPreview(trashPreviewFixture(), 'forms.restore', 1)).toThrow('unsupported_preview')
    expect(() => readMcpApprovalPreview(trashPreviewFixture(), 'forms.trash', 2)).toThrow('unsupported_preview')
  })

  it.each(['submission_export_snapshot', 'form_lifecycle_result', 'html', 'json', 'future'])('retains unknown-family rejection for %s', kind => {
    expect(() => parse({ ...trashPreviewFixture(), kind })).toThrow('unsupported_preview')
  })

  it('enforces the common escaped UTF-8 byte budget for otherwise valid bounded titles', () => {
    const value = trashPreviewFixture()
    value.targets = Array.from({ length: 25 }, (_, index) => ({
      ...value.targets[0], form_id: 81 + index, title: '\u2028'.repeat(500),
    }))
    value.counts = { targets: 25, changes: 25, unchanged: 0 }
    expect(() => parse(value)).toThrow('invalid_response')
  })

  it('uses the existing bound actor, operation and current-verification contract unchanged', () => {
    const bound = trashApprovalFixture()
    const approval = readMcpApproval(bound, { approvalId: APPROVAL_ID, actorId: 7 })
    expect(approval.preview).toEqual(trashPreviewFixture())
    expect(approval).not.toHaveProperty('decision_token')
    expect(approval.verification).toEqual({ password_required: true, two_factor_required: false, passwordless_supported: false })
    expect(() => readMcpApproval(bound, { approvalId: APPROVAL_ID, actorId: 8 })).toThrow('invalid_response')
    expect(() => readMcpApproval({ ...bound, operation_type: 'forms.fields.draft' }, { approvalId: APPROVAL_ID, actorId: 7 })).toThrow('unsupported_preview')
  })
})

describe('Original-preview-bound native trash result', () => {
  it('preserves only the exact committed projection and deep-freezes it', () => {
    const value = trashResultFixture()
    const result = readMcpTrashResult(value, trashPreviewFixture())
    expect(result).toEqual(value)
    expect(result.items).not.toBe(value.items)
    expect(Object.isFrozen(result.items[0])).toBe(true)
  })

  it('accepts a wholly unchanged result without incrementing revisions or claiming moved forms', () => {
    const preview = trashPreviewFixture()
    preview.targets.forEach(target => { target.transition = 'no_op' })
    preview.counts = { targets: 2, changes: 0, unchanged: 2 }
    preview.consequences = ['no_change']
    const result = trashResultFixture()
    Object.assign(result.items[0], { revision: 9, etag: '"form-81-v9"', outcome: 'already_trashed' })
    result.counts = { targets: 2, changes: 0, unchanged: 2 }
    expect(readMcpTrashResult(result, preview)).toEqual(result)
  })

  it.each([
    { kind: 'form_authoring_result' }, { version: 2 }, { operation_type: 'forms.purge' },
    { operation_version: 2 }, { variant: 'single' }, { effect: 'not_executed' },
    { effect: 'queued' }, { items: [] }, { items: null },
    { items: [...trashResultFixture().items].reverse() },
    { items: [trashResultFixture().items[0], trashResultFixture().items[0]] },
    { counts: { targets: 2, changes: 2, unchanged: 0 } },
    { counts: { targets: 2, changes: 0, unchanged: 2 } },
    { counts: { targets: 2, changes: 1, unchanged: 1, total: 1 } },
    { state: 'succeeded' }, { artifact_url: 'https://evil.example' },
  ])('rejects wrong envelopes and impossible native outcomes: %j', patch => {
    expect(() => readMcpTrashResult({ ...trashResultFixture(), ...patch }, trashPreviewFixture())).toThrow('invalid_response')
  })

  it.each([
    { workspace_id: 43 }, { form_id: 83 }, { previous_revision: 8 },
    { previous_revision: '9' }, { revision: 9 }, { revision: 11 }, { revision: Infinity },
    { revision: '10' }, { outcome: 'already_trashed' }, { outcome: 'deleted' },
    { etag: 'W/"form-81-v10"' }, { etag: '"form-82-v10"' }, { etag: '"form-81-v10"\n' },
    { etag: '"form-81-v11"' }, { title: 'Unbound replacement title' }, { deleted_at: 'SENTINEL' },
  ])('rejects unbound identities, revisions, ETags and extra properties: %j', patch => {
    const result = trashResultFixture()
    Object.assign(result.items[0], patch)
    expect(() => readMcpTrashResult(result, trashPreviewFixture())).toThrow('invalid_response')
  })

  it('binds historical outcomes to the original preview, never a later live revision', () => {
    const result = trashResultFixture()
    const original = trashPreviewFixture()
    expect(readMcpTrashResult(result, original).items[0].revision).toBe(10)
    original.targets[0].expected_revision = 11
    expect(() => readMcpTrashResult(result, original)).toThrow('invalid_response')
  })

  it('never upgrades an approval receipt into committed native data or accepts invented receipt fields', () => {
    const receipt = { ...operationReceiptFixture('queued'), ...TRASH_OPERATION, total: 1 }
    expect(readMcpOperationReceipt(receipt, TRASH_OPERATION).state).toBe('queued')
    expect(() => readMcpTrashResult(receipt, trashPreviewFixture())).toThrow('invalid_response')
    expect(() => readMcpOperationReceipt({ ...receipt, result: trashResultFixture() }, TRASH_OPERATION)).toThrow('invalid_response')
  })
})
