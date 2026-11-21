import { describe, it, expect } from 'vitest'
import registry from '../../data/forms/integrations.json'
import apiRegistry from '../../../api/resources/data/forms/integrations.json'
import {
  integrationNeedsSalesContact,
  integrationIsVisible,
  integrationRequiredFeature,
  integrationRequiresUpgrade,
  integrationUpgradeScenario,
} from '../../lib/plan/integration-gates.js'
import { SCENARIO_MIN_FAMILY } from '../../lib/plan/feature-gates.js'

/**
 * The integration entitlement gate.
 *
 * Before this, all three UI gate sites tested `integration.is_pro` — a key no
 * registry entry has ever had. `undefined === true` is always false, so Slack,
 * Discord and Telegram appeared unlocked to every visitor and only the server
 * 403 stopped them. These tests exist so that regression cannot come back
 * silently.
 */
describe('integration entitlement gate', () => {
  it('finds no integration relying on the phantom is_pro key', () => {
    const withIsPro = Object.entries(registry).filter(([, v]) => 'is_pro' in v)
    expect(withIsPro).toEqual([])
  })

  it('gives every paid integration a required_feature', () => {
    const paid = Object.entries(registry).filter(([, v]) => v.required_tier && v.required_tier !== 'free')

    expect(paid.length).toBeGreaterThan(0)

    for (const [key, entry] of paid) {
      expect(entry.required_feature, `${key} must declare required_feature`).toBeTruthy()
    }
  })

  it('keeps the client and server registries in agreement on entitlement', () => {
    for (const [key, entry] of Object.entries(registry)) {
      expect(apiRegistry[key]?.required_tier, `${key} tier`).toBe(entry.required_tier)
      expect(apiRegistry[key]?.required_feature ?? null, `${key} feature`).toBe(entry.required_feature ?? null)
    }
  })

  it('never gates an integration that has no required_feature', () => {
    // The trap: workspaceHasPlanFeature(ws, undefined) returns false, so a
    // naive gate would lock the free integrations for everyone.
    expect(integrationRequiresUpgrade(registry.webhook, false)).toBe(false)
    expect(integrationRequiresUpgrade(registry.email, false)).toBe(false)
    expect(integrationRequiresUpgrade(registry.zapier, undefined)).toBe(false)
  })

  it('gates Slack when the workspace lacks pro integrations', () => {
    expect(integrationRequiredFeature(registry.slack)).toBe('pro_integrations')
    expect(integrationRequiresUpgrade(registry.slack, false)).toBe(true)
    expect(integrationRequiresUpgrade(registry.slack, true)).toBe(false)
  })

  it('gates Morning on its own feature, not on pro integrations', () => {
    expect(integrationRequiredFeature(registry.morning)).toBe('morning_integration')

    // A Pro workspace has pro_integrations but not morning_integration.
    expect(integrationRequiresUpgrade(registry.morning, false)).toBe(true)
  })

  it('trusts authoritative admin Morning availability over a stale deployment flag', () => {
    expect(integrationIsVisible(registry.morning, false, {
      is_admin: true, morning_available: false, morning_plan_required: true,
    })).toBe(true)
    expect(integrationIsVisible(registry.morning, false, {
      is_admin: true, morning_available: true, morning_plan_required: false,
    })).toBe(true)
    expect(integrationIsVisible(registry.morning, false, {
      is_admin: true, morning_available: false, morning_plan_required: false,
    })).toBe(false)
    expect(integrationIsVisible(registry.morning, false, {
      is_admin: false, morning_available: false, morning_plan_required: false,
    })).toBe(false)
    expect(integrationIsVisible(registry.slack, false, {
      is_admin: true, morning_available: true, morning_plan_required: false,
    })).toBe(false)
  })

  it('sends only contact-sales tiers to sales rather than to checkout', () => {
    // The Unlimited plan is custom priced ("בהתאמה"), so an upgrade button
    // would lead nowhere. Morning moved to Basic in the 2026-08 ladder and is
    // now a self-serve upgrade like any other.
    expect(integrationNeedsSalesContact(registry.morning)).toBe(false)
    expect(integrationNeedsSalesContact(registry.slack)).toBe(false)
    expect(integrationNeedsSalesContact({ required_tier: 'enterprise' })).toBe(true)
  })

  it('maps each gated integration to upgrade copy that exists', () => {
    expect(integrationUpgradeScenario(registry.slack)).toBe('pro_integration')
    expect(integrationUpgradeScenario(registry.morning)).toBe('morning_integration')
    expect(integrationUpgradeScenario(registry.webhook)).toBeNull()
  })

  it('keeps each integration badge and its upgrade modal on the same tier', () => {
    // The badge reads `required_tier` from the registry and the modal reads
    // SCENARIO_MIN_FAMILY. When they disagree, a customer is told to buy one
    // plan and then sold a different one.
    for (const [key, entry] of Object.entries(registry) as [string, any][]) {
      const scenario = integrationUpgradeScenario(entry)
      if (!scenario) continue
      expect(SCENARIO_MIN_FAMILY[scenario], key).toBe(entry.required_tier)
    }

    expect(SCENARIO_MIN_FAMILY.morning_integration).toBe('basic')
    expect(SCENARIO_MIN_FAMILY.pro_integration).toBe('basic')
  })
})
