import { describe, it, expect } from 'vitest'
import registry from '../../data/forms/integrations.json'
import { integrationIsVisible } from '../../lib/plan/integration-gates.js'

/**
 * Integration *visibility* under an account feature flag.
 *
 * Separate from the entitlement gate: this decides whether a card is rendered
 * at all, which is the question a deployment kill switch answers. An account
 * override has to be able to reopen that for one customer without reopening it
 * for the install — and, just as importantly, must not reopen it for anybody
 * who merely has the right plan.
 */
describe('integration visibility with account overrides', () => {
  const morning = registry.morning

  it('shows an integration the deployment has switched on', () => {
    expect(integrationIsVisible(morning, true, null)).toBe(true)
  })

  it('hides an integration the deployment has switched off', () => {
    expect(integrationIsVisible(morning, false, { overridden_features: [] })).toBe(false)
  })

  it('shows a switched-off integration to a workspace holding an override for it', () => {
    expect(
      integrationIsVisible(morning, false, { overridden_features: ['morning_integration'] }),
    ).toBe(true)
  })

  it('ignores an override for a different feature', () => {
    expect(
      integrationIsVisible(morning, false, { overridden_features: ['pro_integrations'] }),
    ).toBe(false)
  })

  it('keeps a switched-off integration hidden from a workspace that merely has the plan', () => {
    // The trap. `features` is true for any Unlimited workspace, override or
    // not, so reading it here would turn a per-account exception back into an
    // install-wide switch — which is exactly what the kill switch exists to
    // prevent.
    const entitledButNotOverridden = {
      features: { morning_integration: true },
      overridden_features: [],
    }

    expect(integrationIsVisible(morning, false, entitledButNotOverridden)).toBe(false)
  })

  it('survives a workspace that predates the overrides field', () => {
    // Cached payloads, and the logged-out case, carry no such key.
    expect(integrationIsVisible(morning, false, {})).toBe(false)
    expect(integrationIsVisible(morning, false, null)).toBe(false)
    expect(integrationIsVisible(morning, false, undefined)).toBe(false)
  })

  it('never hides a free integration that the deployment flag defaults on', () => {
    // Free integrations declare no `required_feature`, so no override can name
    // them. They must ride the deployment flag alone.
    const free = registry.webhook

    expect(free.required_feature ?? null).toBeNull()
    expect(integrationIsVisible(free, true, null)).toBe(true)
  })
})
