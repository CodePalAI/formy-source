import { describe, expect, it } from 'vitest'
import { buysForWorkspace, isAccountLimitScenario } from '../../lib/billing/quota-owner.js'

/**
 * A workspace's plan is its account owner's to buy. A member's purchase would
 * not change the workspace, and a co-admin's would start a second
 * subscription beside the owner's and move the workspace onto it.
 */
describe('who may buy a plan for a workspace', () => {
  it('is the account owner the workspace runs on', () => {
    expect(buysForWorkspace({ is_admin: true, is_quota_owner: true })).toBe(true)
  })

  it('is not a co-admin, or a member', () => {
    expect(buysForWorkspace({ is_admin: true, is_quota_owner: false })).toBe(false)
    expect(buysForWorkspace({ is_admin: false, is_quota_owner: false })).toBe(false)
    expect(buysForWorkspace({ is_admin: false })).toBe(false)
  })

  it('keeps the admin rule where nothing is metered and the flag is absent', () => {
    expect(buysForWorkspace({ is_admin: true })).toBe(true)
  })

  it('is nobody without a workspace', () => {
    expect(buysForWorkspace(null)).toBe(false)
    expect(buysForWorkspace(undefined)).toBe(false)
  })
})

describe('limits of the signed-in account itself', () => {
  it.each(['workspaces', 'ai_generation', 'ai_generations', 'ai_prompt_chars', 'ai_attachments_per_request'])(
    'counts %s as the account\'s own',
    scenario => expect(isAccountLimitScenario(scenario)).toBe(true),
  )

  it.each(['signed_submissions', 'workspace_storage', 'custom_code', 'generic', null, undefined])(
    'leaves %s with the workspace',
    scenario => expect(isAccountLimitScenario(scenario)).toBe(false),
  )
})
