import { describe, expect, it } from 'vitest'
import { readMcpApprovalPreview } from '~/lib/mcp/approval-previews.js'
import { readMcpTrashResult, readMcpUnpublishPreview, readMcpUnpublishResult } from '~/lib/mcp/approval-lifecycle.js'
import { readMcpApproval, readMcpOperationReceipt } from '~/lib/mcp/approval-contracts.js'
import { APPROVAL_ID, operationReceiptFixture } from '../utils/mcp-approval-fixtures'
import { trashPreviewFixture, trashResultFixture } from '../utils/mcp-trash-fixtures'
import { UNPUBLISH_OPERATION, unpublishApprovalFixture, unpublishPreviewFixture, unpublishResultFixture } from '../utils/mcp-unpublish-fixtures'

const parse = value => readMcpApprovalPreview(value, 'forms.visibility', 1)

describe('Qualified draft-only visibility preview v1', () => {
  it('preserves only the eleven exact keys, literal titles and frozen public/draft/closed targets', () => {
    const input = unpublishPreviewFixture()
    input.targets[0].title = '  טופס <img src=x> 📝\n  '
    const preview = parse(input)
    expect(Object.keys(preview)).toHaveLength(11)
    expect(preview).toEqual(input)
    expect(preview.targets).not.toBe(input.targets)
    expect(Object.isFrozen(preview.targets[0])).toBe(true)
    expect(Object.isFrozen(preview.counts)).toBe(true)
    expect(Object.isFrozen(preview.consequences)).toBe(true)
  })

  it('accepts one through twenty-five targets without sorting or truncating', () => {
    for (const length of [1, 25]) {
      const preview = unpublishPreviewFixture()
      preview.targets = Array.from({ length }, (_, index) => ({
        ...preview.targets[0], form_id: 81 + index, title: 'א📝'.repeat(250),
      }))
      preview.counts = { targets: length, changes: length, unchanged: 0 }
      expect(parse(preview)).toEqual(preview)
      if (length === 25) {
        preview.targets.push({ ...preview.targets[0], form_id: 106 })
        preview.counts = { targets: 26, changes: 26, unchanged: 0 }
        expect(() => parse(preview)).toThrow('invalid_response')
      }
    }
  })

  it('accepts only no_change when every frozen form is already draft', () => {
    const preview = unpublishPreviewFixture()
    preview.targets.forEach(target => { target.visibility = 'draft'; target.transition = 'no_op' })
    preview.counts = { targets: 3, changes: 0, unchanged: 3 }
    preview.consequences = ['no_change']
    expect(parse(preview)).toEqual(preview)
    preview.consequences.push('normal_platform_safety_checks')
    expect(() => parse(preview)).toThrow('invalid_response')
  })

  it.each([
    { operation_type: 'forms.trash' }, { operation_version: 2 },
    { variant: 'single' }, { variant: 'public' }, { variant: 'closed' }, { variant: 'restore' },
    { effect: 'committed' }, { effect: 'approved' }, { targets: [] }, { targets: null },
    { targets: [...unpublishPreviewFixture().targets].reverse() },
    { targets: [unpublishPreviewFixture().targets[0], unpublishPreviewFixture().targets[0]] },
    { counts: { targets: 3, changes: 3, unchanged: 0 } },
    { counts: { targets: 3, changes: 2, unchanged: 0 } },
    { counts: { targets: '3', changes: 2, unchanged: 1 } },
    { counts: { targets: 3, changes: 2, unchanged: 1, dependencies: 0 } },
    { consequences: [] }, { consequences: ['no_change'] },
    { consequences: unpublishPreviewFixture().consequences.slice(0, -1) },
    { consequences: [...unpublishPreviewFixture().consequences].reverse() },
    { consequences: [...unpublishPreviewFixture().consequences, 'no_change'] },
    { consequences: [...unpublishPreviewFixture().consequences, 'disables_integrations'] },
    { consequences: trashPreviewFixture().consequences },
    { cost: 'not_applicable' }, { cost: { kind: 'not_applicable', amount_minor: 0 } },
    { quota: [{}] }, { quota: null }, { dependency_count: 0 },
    { observation: 'recorded' }, { destination: null }, { recipients: [] },
    { html: '<script>SENTINEL</script>' },
  ])('rejects expanded, cross-profile or inconsistent closed envelopes: %j', patch => {
    expect(() => parse({ ...unpublishPreviewFixture(), ...patch })).toThrow('invalid_response')
  })

  it.each([
    { workspace_id: '42' }, { workspace_id: 0 }, { workspace_id: 43 },
    { form_id: 0 }, { form_id: 1.5 }, { form_id: Number.MAX_SAFE_INTEGER + 1 },
    { expected_revision: 0 }, { expected_revision: Infinity }, { expected_revision: '9' },
    { title: '' }, { title: 'x'.repeat(501) }, { title: '\ud800' }, { title: null },
    { visibility: 'private' }, { visibility: 'trashed' }, { visibility: 'draft' },
    { transition: 'no_op' }, { transition: 'trash' }, { transition: 'publish' }, { transition: 'already_draft' },
    { url: 'https://evil.example' }, { dependency_count: 0 }, { signing_request: 'SENTINEL' },
  ])('rejects malformed targets and a transition which contradicts frozen visibility: %j', patch => {
    const preview = unpublishPreviewFixture()
    Object.assign(preview.targets[0], patch)
    expect(() => parse(preview)).toThrow('invalid_response')
  })

  it('requires no_op iff draft, including closed forms and rows after the first', () => {
    const draft = unpublishPreviewFixture()
    draft.targets[1].transition = 'unpublish'
    draft.counts = { targets: 3, changes: 3, unchanged: 0 }
    expect(() => parse(draft)).toThrow('invalid_response')
    const closed = unpublishPreviewFixture()
    closed.targets[2].transition = 'no_op'
    closed.counts = { targets: 3, changes: 1, unchanged: 2 }
    expect(() => parse(closed)).toThrow('invalid_response')
  })

  it('rejects duplicate or swapped consequences even at the correct list length', () => {
    for (let index = 0; index < 6; index += 1) {
      const preview = unpublishPreviewFixture()
      preview.consequences[index] = preview.consequences[(index + 1) % 6]
      expect(() => parse(preview)).toThrow('invalid_response')
    }
  })

  it('requires every root, target, count and cost key without defaults', () => {
    const paths = [[], ['targets', 0], ['counts'], ['cost']]
    for (const path of paths) {
      const original = unpublishPreviewFixture()
      const record = path.reduce((value, key) => value[key], original)
      for (const key of Object.keys(record)) {
        const input = unpublishPreviewFixture()
        Reflect.deleteProperty(path.reduce((value, key) => value[key], input), key)
        expect(() => parse(input)).toThrow()
      }
    }
  })

  it.each([
    { kind: 'form_lifecycle_result' }, { kind: 'form_authoring' },
    { kind: 'html' }, { kind: 'json' }, { kind: 'future' }, { version: 2 }, { version: '1' },
  ])('keeps unknown family/version rejection: %j', patch => {
    expect(() => parse({ ...unpublishPreviewFixture(), ...patch })).toThrow('unsupported_preview')
  })

  it('does not relax trash or other operation contracts while sharing lifecycle helpers', () => {
    const trash = trashPreviewFixture()
    trash.targets[0].visibility = 'draft'
    expect(readMcpApprovalPreview(trash, 'forms.trash', 1)).toEqual(trash)
    expect(() => parse(trash)).toThrow('invalid_response')
    expect(() => readMcpUnpublishPreview(unpublishPreviewFixture(), 'forms.trash', 1)).toThrow('unsupported_preview')
    expect(() => readMcpApprovalPreview(unpublishPreviewFixture(), 'forms.restore', 1)).toThrow('unsupported_preview')
    expect(() => readMcpApprovalPreview(unpublishPreviewFixture(), 'forms.visibility', 2)).toThrow('unsupported_preview')
    expect(() => readMcpApprovalPreview(unpublishPreviewFixture(), undefined, undefined)).toThrow('unsupported_preview')
  })

  it('keeps the shared escaped-UTF-8 budget rather than accepting oversized bounded titles', () => {
    const preview = unpublishPreviewFixture()
    preview.targets = Array.from({ length: 25 }, (_, index) => ({
      ...preview.targets[0], form_id: 81 + index, title: '\u2028'.repeat(500),
    }))
    preview.counts = { targets: 25, changes: 25, unchanged: 0 }
    expect(() => parse(preview)).toThrow('invalid_response')
  })

  it('preserves bound actor and current password/MFA verification with no extra UI authority', () => {
    const bound = unpublishApprovalFixture()
    const approval = readMcpApproval(bound, { approvalId: APPROVAL_ID, actorId: 7 })
    expect(approval.preview).toEqual(unpublishPreviewFixture())
    expect(approval).not.toHaveProperty('decision_token')
    expect(approval.verification).toEqual({ password_required: true, two_factor_required: false, passwordless_supported: false })
    expect(() => readMcpApproval(bound, { approvalId: APPROVAL_ID, actorId: 8 })).toThrow('invalid_response')
    expect(() => readMcpApproval({ ...bound, operation_type: 'forms.fields.draft' }, { approvalId: APPROVAL_ID, actorId: 7 })).toThrow('unsupported_preview')
  })
})

describe('Original-preview-bound recorded unpublish result', () => {
  it('preserves only the nine exact keys and deep-freezes historical revisions', () => {
    const input = unpublishResultFixture()
    const result = readMcpUnpublishResult(input, unpublishPreviewFixture())
    expect(Object.keys(result)).toHaveLength(9)
    expect(result).toEqual(input)
    expect(result.items).not.toBe(input.items)
    expect(Object.isFrozen(result.items[0])).toBe(true)
    expect(result.observation).toBe('recorded')
    expect(result).not.toHaveProperty('visibility')
  })

  it('preserves revisions for an all-no-op recorded result', () => {
    const preview = unpublishPreviewFixture()
    preview.targets.forEach(target => { target.visibility = 'draft'; target.transition = 'no_op' })
    preview.counts = { targets: 3, changes: 0, unchanged: 3 }
    preview.consequences = ['no_change']
    const result = unpublishResultFixture()
    result.items.forEach(item => {
      item.revision = item.previous_revision
      item.etag = `"form-${item.form_id}-v${item.revision}"`
      item.outcome = 'already_draft'
    })
    result.counts = { targets: 3, changes: 0, unchanged: 3 }
    expect(readMcpUnpublishResult(result, preview)).toEqual(result)
  })

  it.each([
    { kind: 'form_authoring_result' }, { version: 2 }, { operation_type: 'forms.trash' },
    { operation_version: 2 }, { variant: 'public' }, { variant: 'single' },
    { observation: 'current' }, { observation: null }, { effect: 'not_executed' }, { effect: 'queued' },
    { items: [] }, { items: null }, { items: [...unpublishResultFixture().items].reverse() },
    { items: [unpublishResultFixture().items[0], unpublishResultFixture().items[0]] },
    { counts: { targets: 3, changes: 3, unchanged: 0 } },
    { counts: { targets: 3, changes: 0, unchanged: 3 } },
    { counts: { targets: 3, changes: 2, unchanged: 1, total: 1 } },
    { state: 'succeeded' }, { visibility: 'draft' }, { current_visibility: 'draft' },
    { artifact_url: 'https://evil.example' }, { canceled_signing_requests: 0 },
  ])('rejects unreviewed envelopes, current-state claims and incorrect counts: %j', patch => {
    expect(() => readMcpUnpublishResult({ ...unpublishResultFixture(), ...patch }, unpublishPreviewFixture())).toThrow('invalid_response')
  })

  it.each([
    { workspace_id: 43 }, { form_id: 83 }, { previous_revision: 8 }, { previous_revision: '9' },
    { revision: 9 }, { revision: 11 }, { revision: Infinity }, { revision: '10' },
    { outcome: 'already_draft' }, { outcome: 'trashed' },
    { etag: 'W/"form-81-v10"' }, { etag: '"form-82-v10"' }, { etag: '"form-81-v10"\n' },
    { etag: '"form-81-v11"' }, { title: 'Live replacement title' }, { visibility: 'draft' },
  ])('rejects substituted identities, revisions, outcomes, ETags and live metadata: %j', patch => {
    const result = unpublishResultFixture()
    Object.assign(result.items[0], patch)
    expect(() => readMcpUnpublishResult(result, unpublishPreviewFixture())).toThrow('invalid_response')
  })

  it('requires every result, item and count key including observation', () => {
    for (const path of [[], ['items', 0], ['counts']]) {
      const original = unpublishResultFixture()
      const record = path.reduce((value, key) => value[key], original)
      for (const key of Object.keys(record)) {
        const input = unpublishResultFixture()
        Reflect.deleteProperty(path.reduce((value, key) => value[key], input), key)
        expect(() => readMcpUnpublishResult(input, unpublishPreviewFixture())).toThrow('invalid_response')
      }
    }
  })

  it('rejects a revision increment for already-draft forms and unsafe changed revisions', () => {
    const changedNoop = unpublishResultFixture()
    Object.assign(changedNoop.items[1], { revision: 13, etag: '"form-82-v13"' })
    expect(() => readMcpUnpublishResult(changedNoop, unpublishPreviewFixture())).toThrow('invalid_response')
    const preview = unpublishPreviewFixture()
    preview.targets[0].expected_revision = Number.MAX_SAFE_INTEGER
    const result = unpublishResultFixture()
    Object.assign(result.items[0], {
      previous_revision: Number.MAX_SAFE_INTEGER, revision: Number.MAX_SAFE_INTEGER + 1,
      etag: `"form-81-v${Number.MAX_SAFE_INTEGER + 1}"`,
    })
    expect(() => readMcpUnpublishResult(result, preview)).toThrow('invalid_response')
  })

  it('requires the original frozen preview, not a later revision or a trash profile', () => {
    const preview = unpublishPreviewFixture()
    preview.targets[0].expected_revision = 10
    expect(() => readMcpUnpublishResult(unpublishResultFixture(), preview)).toThrow('invalid_response')
    expect(() => readMcpTrashResult(unpublishResultFixture(), trashPreviewFixture())).toThrow('invalid_response')
    expect(() => readMcpUnpublishResult(trashResultFixture(), unpublishPreviewFixture())).toThrow('invalid_response')
    expect(() => readMcpTrashResult({ ...trashResultFixture(), observation: 'recorded' }, trashPreviewFixture())).toThrow('invalid_response')
  })

  it('never turns a receipt into a recorded result or adds result fields to a decision response', () => {
    const receipt = { ...operationReceiptFixture('queued'), ...UNPUBLISH_OPERATION, total: 1 }
    expect(readMcpOperationReceipt(receipt, UNPUBLISH_OPERATION).state).toBe('queued')
    expect(() => readMcpUnpublishResult(receipt, unpublishPreviewFixture())).toThrow('invalid_response')
    expect(() => readMcpOperationReceipt({ ...receipt, result: unpublishResultFixture() }, UNPUBLISH_OPERATION)).toThrow('invalid_response')
  })
})
