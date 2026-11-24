import { describe, expect, it } from 'vitest'
import { readMcpApprovalPreview } from '~/lib/mcp/approval-previews.js'
import {
  MCP_PUBLISH_CONSEQUENCES, readMcpPublishPreview, readMcpPublishResult, readMcpUnpublishPreview,
  readMcpUnpublishResult, readMcpVisibilityResult,
} from '~/lib/mcp/approval-lifecycle.js'
import { readMcpApproval, readMcpOperationReceipt } from '~/lib/mcp/approval-contracts.js'
import { APPROVAL_ID, operationReceiptFixture } from '../utils/mcp-approval-fixtures'
import { trashPreviewFixture } from '../utils/mcp-trash-fixtures'
import { unpublishPreviewFixture, unpublishResultFixture } from '../utils/mcp-unpublish-fixtures'
import { PUBLISH_OPERATION, publishApprovalFixture, publishPreviewFixture, publishResultFixture } from '../utils/mcp-publish-fixtures'

const parse = value => readMcpApprovalPreview(value, 'forms.visibility', 1)

describe('Qualified publish visibility preview v1', () => {
  it('preserves only the eleven exact keys, literal titles and frozen draft/public/closed targets', () => {
    const input = publishPreviewFixture()
    input.targets[0].title = '  טופס <img src=x> 📝\n  '
    const preview = parse(input)
    expect(Object.keys(preview)).toHaveLength(11)
    expect(preview).toEqual(input)
    expect(preview.targets).not.toBe(input.targets)
    expect(Object.isFrozen(preview.targets[0])).toBe(true)
    expect(Object.isFrozen(preview.consequences)).toBe(true)
    expect(readMcpPublishPreview(publishPreviewFixture(), 'forms.visibility', 1)).toEqual(publishPreviewFixture())
  })

  it('lists the six publish consequences in their exact order', () => {
    expect(parse(publishPreviewFixture()).consequences).toEqual(MCP_PUBLISH_CONSEQUENCES.slice(0, -1))
    expect(MCP_PUBLISH_CONSEQUENCES).toEqual([
      'public_form_and_links_available', 'responses_run_integrations_and_notifications',
      'counts_toward_active_form_limit', 'requires_verified_email',
      'first_publication_follows_native_publishing', 'normal_platform_safety_checks', 'no_change',
    ])
  })

  it('accepts only no_change when every frozen form is already public', () => {
    const preview = publishPreviewFixture()
    preview.targets.forEach(target => { target.visibility = 'public'; target.transition = 'no_op' })
    preview.counts = { targets: 3, changes: 0, unchanged: 3 }
    preview.consequences = ['no_change']
    expect(parse(preview)).toEqual(preview)
    preview.consequences.push('counts_toward_active_form_limit')
    expect(() => parse(preview)).toThrow('invalid_response')
  })

  it.each([
    { variant: 'public' }, { variant: 'closed' }, { variant: 'single' }, { variant: 'draft' },
    { effect: 'committed' }, { targets: [] }, { targets: [...publishPreviewFixture().targets].reverse() },
    { counts: { targets: 3, changes: 3, unchanged: 0 } }, { counts: { targets: 3, changes: 1, unchanged: 2 } },
    { consequences: [] }, { consequences: ['no_change'] },
    { consequences: publishPreviewFixture().consequences.slice(0, -1) },
    { consequences: [...publishPreviewFixture().consequences].reverse() },
    { consequences: unpublishPreviewFixture().consequences },
    { consequences: trashPreviewFixture().consequences },
    { quota: [{ resource: 'forms', delta: 2 }] }, { observation: 'recorded' }, { active_form_limit: 5 },
  ])('rejects expanded, cross-profile or inconsistent closed envelopes: %j', patch => {
    expect(() => parse({ ...publishPreviewFixture(), ...patch })).toThrow('invalid_response')
  })

  it.each([
    { transition: 'no_op' }, { transition: 'unpublish' }, { transition: 'trash' }, { transition: 'published' },
    { visibility: 'public' }, { visibility: 'private' }, { email_verified: true },
  ])('rejects a target whose transition contradicts its frozen visibility: %j', patch => {
    const preview = publishPreviewFixture()
    Object.assign(preview.targets[0], patch)
    expect(() => parse(preview)).toThrow('invalid_response')
  })

  it('requires no_op iff public, including closed forms and rows after the first', () => {
    const publicForm = publishPreviewFixture()
    publicForm.targets[1].transition = 'publish'
    publicForm.counts = { targets: 3, changes: 3, unchanged: 0 }
    expect(() => parse(publicForm)).toThrow('invalid_response')
    const closed = publishPreviewFixture()
    closed.targets[2].transition = 'no_op'
    closed.counts = { targets: 3, changes: 1, unchanged: 2 }
    expect(() => parse(closed)).toThrow('invalid_response')
  })

  it('keeps each strict reader to its own variant while the approval reader routes by variant', () => {
    expect(() => readMcpPublishPreview(unpublishPreviewFixture(), 'forms.visibility', 1)).toThrow('invalid_response')
    expect(() => readMcpUnpublishPreview(publishPreviewFixture(), 'forms.visibility', 1)).toThrow('invalid_response')
    expect(() => readMcpPublishPreview(publishPreviewFixture(), 'forms.trash', 1)).toThrow('unsupported_preview')
    expect(parse(unpublishPreviewFixture())).toEqual(unpublishPreviewFixture())
    expect(() => readMcpApprovalPreview(publishPreviewFixture(), 'forms.visibility', 2)).toThrow('unsupported_preview')
  })

  it('preserves bound actor and current password/MFA verification with no extra UI authority', () => {
    const bound = publishApprovalFixture()
    const approval = readMcpApproval(bound, { approvalId: APPROVAL_ID, actorId: 7 })
    expect(approval.preview).toEqual(publishPreviewFixture())
    expect(approval).not.toHaveProperty('decision_token')
    expect(() => readMcpApproval(bound, { approvalId: APPROVAL_ID, actorId: 8 })).toThrow('invalid_response')
  })
})

describe('Original-preview-bound recorded publish result', () => {
  it('preserves the nine exact keys and the recorded observation', () => {
    const input = publishResultFixture()
    const result = readMcpPublishResult(input, publishPreviewFixture())
    expect(Object.keys(result)).toHaveLength(9)
    expect(result).toEqual(input)
    expect(Object.isFrozen(result.items[0])).toBe(true)
    expect(readMcpVisibilityResult(input, publishPreviewFixture())).toEqual(input)
  })

  it.each([
    { variant: 'draft' }, { observation: 'current' }, { effect: 'not_executed' },
    { counts: { targets: 3, changes: 3, unchanged: 0 } }, { visibility: 'public' },
  ])('rejects unreviewed envelopes and current-state claims: %j', patch => {
    expect(() => readMcpPublishResult({ ...publishResultFixture(), ...patch }, publishPreviewFixture())).toThrow('invalid_response')
  })

  it.each([
    { outcome: 'already_public' }, { outcome: 'unpublished' }, { revision: 9 }, { revision: 11 },
    { etag: '"form-81-v11"' }, { previous_revision: 8 },
  ])('rejects substituted outcomes and revisions: %j', patch => {
    const result = publishResultFixture()
    Object.assign(result.items[0], patch)
    expect(() => readMcpPublishResult(result, publishPreviewFixture())).toThrow('invalid_response')
  })

  it('binds the profile to the approved preview, never to the result it is asked to read', () => {
    expect(() => readMcpVisibilityResult(unpublishResultFixture(), publishPreviewFixture())).toThrow('invalid_response')
    expect(() => readMcpVisibilityResult(publishResultFixture(), unpublishPreviewFixture())).toThrow('invalid_response')
    expect(() => readMcpUnpublishResult(publishResultFixture(), publishPreviewFixture())).toThrow('invalid_response')
    const changedNoop = publishResultFixture()
    Object.assign(changedNoop.items[1], { revision: 13, etag: '"form-82-v13"', outcome: 'published' })
    expect(() => readMcpPublishResult(changedNoop, publishPreviewFixture())).toThrow('invalid_response')
  })

  it('never turns a receipt into a recorded result', () => {
    const receipt = { ...operationReceiptFixture('queued'), ...PUBLISH_OPERATION, total: 1 }
    expect(readMcpOperationReceipt(receipt, PUBLISH_OPERATION).state).toBe('queued')
    expect(() => readMcpPublishResult(receipt, publishPreviewFixture())).toThrow('invalid_response')
  })
})
