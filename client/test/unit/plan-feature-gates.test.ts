import { describe, expect, it } from 'vitest'
import { FALLBACK_PLAN_MATRIX } from '../../lib/billing/plan-matrix'
import {
  minimumFamilyForScenario,
  formPlanWorkspace,
  workspaceCanUsePlanLimit,
  workspaceHasPlanFeature,
} from '../../lib/plan/feature-gates'

describe('workspaceHasPlanFeature', () => {
  it('uses the feature matrix for tier-specific entitlements', () => {
    const workspace = {
      is_pro: true,
      features: { custom_code: false, analytics: true },
    }

    expect(workspaceHasPlanFeature(workspace, 'custom_code')).toBe(false)
    expect(workspaceHasPlanFeature(workspace, 'analytics')).toBe(true)
  })

  it.each([
    { tier: 'lite', allowed: false },
    { tier: 'basic', allowed: true },
  ] as const)('uses the $tier invitation entitlement rather than its paid-plan flag', ({ tier, allowed }) => {
    const workspace = {
      is_pro: true,
      features: FALLBACK_PLAN_MATRIX.tiers[tier].features,
    }

    expect(workspaceHasPlanFeature(workspace, 'team_invites')).toBe(allowed)
  })

  it('falls back to paid-plan status for legacy editor options', () => {
    expect(workspaceHasPlanFeature({ is_pro: false, features: {} }, 'secret_input')).toBe(false)
    expect(workspaceHasPlanFeature({ is_pro: true, features: {} }, 'secret_input')).toBe(true)
  })

  it('uses the actual tier before the legacy paid flag when a feature map is incomplete', () => {
    expect(workspaceHasPlanFeature({ plan_tier: 'lite', is_pro: true }, 'analytics')).toBe(false)
    expect(workspaceHasPlanFeature({ plan_tier: 'basic', is_pro: true }, 'custom_code')).toBe(false)
    expect(workspaceHasPlanFeature({ plan_tier: 'pro' }, 'custom_code')).toBe(true)
    expect(workspaceHasPlanFeature({ plan_tier: 'free' }, 'response_summary')).toBe(true)
  })

  it('fails closed while workspace data is unavailable', () => {
    expect(workspaceHasPlanFeature(null, 'secret_input')).toBe(false)
  })

  it('recommends the cheapest family that unlocks each scenario', () => {
    expect(minimumFamilyForScenario('remove_branding')).toBe('lite')
    expect(minimumFamilyForScenario('email_recipients')).toBe('lite')
    expect(minimumFamilyForScenario('generated_ids')).toBe('lite')
    expect(minimumFamilyForScenario('active_forms')).toBe('lite')
    expect(minimumFamilyForScenario('analytics')).toBe('basic')
    expect(minimumFamilyForScenario('custom_code')).toBe('pro')
    expect(minimumFamilyForScenario('custom_domain')).toBe('basic')
    expect(minimumFamilyForScenario('morning_integration')).toBe('basic')
    expect(minimumFamilyForScenario('repeatable_groups')).toBe('basic')
    expect(minimumFamilyForScenario('bulk_send')).toBe('lite')
    expect(minimumFamilyForScenario('team_seats')).toBe('basic')
    expect(minimumFamilyForScenario('sso')).toBe('enterprise')
    expect(minimumFamilyForScenario('unknown_feature')).toBe('pro')
  })
})

describe('minimum upgrade targets match actual entitlements', () => {
  const featureScenarios = {
    remove_branding: 'remove_branding',
    secret_input: 'secret_input',
    file_upload: 'file_upload',
    seo_meta: 'seo_meta',
    redirect_url: 'redirect_url',
    database_fields_update: 'database_fields_update',
    email_appearance: 'email_appearance',
    email_recipients: 'email_advanced_recipients',
    generated_ids: 'generated_ids',
    ai_generation: 'ai_generation',
    partial_submissions: 'partial_submissions',
    ip_tracking: 'ip_tracking',
    editable_submissions: 'editable_submissions',
    pro_integration: 'pro_integrations',
    analytics: 'analytics',
    response_summary: 'response_summary',
    bulk_send: 'bulk_send',
    custom_smtp: 'custom_smtp',
    custom_code: 'custom_code',
    custom_css: 'custom_css',
    team_seats: 'team_invites',
    morning_integration: 'morning_integration',
    drive_folder_routing: 'drive_folder_routing',
    repeatable_groups: 'repeatable_groups',
    phone_delivery: 'phone_delivery',
    pro_integrations: 'pro_integrations',
    team_invites: 'team_invites',
    email_advanced_recipients: 'email_advanced_recipients',
  } as const

  it.each(Object.entries(featureScenarios))('recommends the first plan granting %s', (scenario, feature) => {
    const minimumTier = Object.entries(FALLBACK_PLAN_MATRIX.tiers)
      .find(([, tier]) => tier.features[feature] === true)?.[0]

    expect(minimumTier).toBeDefined()
    expect(minimumFamilyForScenario(scenario)).toBe(minimumTier)
  })

  describe('formPlanWorkspace', () => {
    it('uses refreshed entitlements from the matching workspace, including unsaved forms', () => {
      const workspace = { id: 3, plan_tier: 'basic' }
      expect(formPlanWorkspace({ workspace_id: '3', plan_tier: 'free' }, workspace)).toBe(workspace)
      expect(formPlanWorkspace({ properties: [] }, workspace)).toBe(workspace)
    })

    it('does not borrow entitlements from an unrelated active workspace', () => {
      const workspace = { id: 3, plan_tier: 'pro' }
      const form = { workspace_id: 8, plan_tier: 'free' }
      expect(formPlanWorkspace(form, workspace)).toEqual({ ...form, id: 8 })
      const ownerWorkspace = { id: 8, plan_tier: 'free' }
      expect(formPlanWorkspace({ ...form, workspace: ownerWorkspace }, workspace)).toBe(ownerWorkspace)
    })

    it('retains outer plan metadata when the embedded workspace is the public subset', () => {
      const form = {
        workspace: { id: 8, max_file_size: 25, settings: {} },
        plan_tier: 'basic',
        features: { analytics: true },
        limits: { fields_per_form: null },
      }
      const entitlement = formPlanWorkspace(form, { id: 3, plan_tier: 'free' })
      expect(entitlement).toMatchObject({
        id: 8, plan_tier: 'basic', features: { analytics: true },
        limits: { fields_per_form: null }, max_file_size: 25,
      })
      expect(workspaceHasPlanFeature(entitlement, 'analytics')).toBe(true)
    })

    it('never treats a form ID as a workspace ID while private metadata hydrates', () => {
      const form = { id: 7, workspace_id: 8, plan_tier: 'free' }
      expect(formPlanWorkspace(form, { id: 3, plan_tier: 'pro' })).toEqual({ ...form, id: 8 })
      expect(formPlanWorkspace({ id: 7, plan_tier: 'free' }, null)?.id).toBeNull()
    })

    it('prefers explicit private workspace entitlements over stale outer form flags', () => {
      const ownerWorkspace = { id: 8, plan_tier: 'free' }
      const form = { workspace: ownerWorkspace, plan_tier: 'pro', features: { custom_code: true } }
      const entitlement = formPlanWorkspace(form, { id: 3, plan_tier: 'pro' })
      expect(entitlement).toBe(ownerWorkspace)
      expect(workspaceHasPlanFeature(entitlement, 'custom_code')).toBe(false)
    })

    it('hydrates a cross-workspace form from its own private workspace rather than the selection', () => {
      const selected = { id: 3, plan_tier: 'pro' }
      const owned = { id: 8, plan_tier: 'basic', is_admin: true, morning_available: true, morning_plan_required: false }
      const form = { workspace_id: '8', workspace: { id: 8 }, features: { morning_integration: false } }
      expect(formPlanWorkspace(form, selected, [selected, owned])).toBe(owned)
      expect(formPlanWorkspace(form, selected, [selected])).not.toBe(selected)
    })
  })

  it('recommends the first plan including a custom domain', () => {
    const minimumTier = Object.entries(FALLBACK_PLAN_MATRIX.tiers)
      .find(([, tier]) => tier.limits.custom_domains === null || tier.limits.custom_domains > 0)?.[0]

    expect(minimumFamilyForScenario('custom_domain')).toBe(minimumTier)
  })
})

describe('workspaceCanUsePlanLimit', () => {
  it('distinguishes zero quotas from unlimited quotas', () => {
    expect(workspaceCanUsePlanLimit({ limits: { custom_domains: 0 } }, 'custom_domains')).toBe(false)
    expect(workspaceCanUsePlanLimit({ limits: { custom_domains: null } }, 'custom_domains')).toBe(true)
  })

  it('fails closed when the workspace limit is unavailable', () => {
    expect(workspaceCanUsePlanLimit({ limits: {} }, 'custom_domains')).toBe(false)
  })
})