import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import registry from '../../data/forms/integrations.json'
import apiRegistry from '../../../api/resources/data/forms/integrations.json'
import consentLabels from '../../data/forms/sms-consent-labels.json'
import apiConsentLabels from '../../../api/resources/data/forms/sms-consent-labels.json'
import he from '../../i18n/lang/he.json'
import en from '../../i18n/lang/en.json'
import { integrationRequiresUpgrade, integrationUpgradeScenario } from '../../lib/plan/integration-gates'
import { minimumFamilyForScenario, workspaceHasPlanFeature } from '../../lib/plan/feature-gates'
import { resolveIntegrationHealth } from '../../lib/integrations/health'
import { getIntegrationDestination } from '../../lib/integrations/destination'
import { isSmsConsentField, smsMessageFields, smsRecipientSummary, smsRecipientTokens } from '../../lib/integrations/sms'

describe('SMS integration registry and entitlement', () => {
  it('uses the same Lite phone_delivery integration in both registries', () => {
    expect(registry.sms).toEqual(apiRegistry.sms)
    expect(registry.sms).toMatchObject({
      name: 'התראת SMS', file_name: 'SmsIntegration',
      required_feature: 'phone_delivery', required_tier: 'lite', duplication: 'inactive',
    })
    expect(minimumFamilyForScenario(integrationUpgradeScenario(registry.sms))).toBe('lite')
    expect(he.integrations.sms.plan_badge).toBe('Lite ומעלה')
  })

  it('keeps SMS fourth after Email Sheets and Webhook in a responsive four-card grid', () => {
    const page = readFileSync(resolve(__dirname, '../../pages/forms/[slug]/show/integrations/index.vue'), 'utf8')
    const keys = page.match(/const TOP_PICK_KEYS = (\[[^\n]+\])/)
    expect(keys).not.toBeNull()
    expect(JSON.parse(keys![1].replace(/'/g, '"'))).toEqual(['email', 'google_sheets', 'webhook', 'sms'])
    expect(page).toContain('grid-cols-2 gap-3 sm:grid-cols-4')
    const components = readFileSync(resolve(__dirname, '../../composables/components/useComponentRegistry.js'), 'utf8')
    expect(components).toContain("['sms', () => import('~/components/open/integrations/SmsIntegration.vue')]")
  })

  it('locks Free even if an account flag claims phone delivery', () => {
    const allowed = workspaceHasPlanFeature({ plan_tier: 'free', is_pro: false, features: { phone_delivery: true } }, 'phone_delivery')
    expect(allowed).toBe(false)
    expect(integrationRequiresUpgrade(registry.sms, allowed)).toBe(true)
    expect(integrationRequiresUpgrade(registry.sms, workspaceHasPlanFeature({
      plan_tier: 'lite', features: { phone_delivery: true },
    }, 'phone_delivery'))).toBe(false)
  })

  it('has matching English and Hebrew editor and outcome copy', () => {
    expect(consentLabels).toEqual(apiConsentLabels)
    expect(consentLabels.en).toBe(en.integrations.sms.consent_example)
    expect(consentLabels.he).toBe(he.integrations.sms.consent_example)
    expect(Object.keys(en.integrations.sms).sort()).toEqual(Object.keys(he.integrations.sms).sort())
    expect(Object.keys(en.integrations.events.reasons).filter(key => key.startsWith('sms_')).sort())
      .toEqual(Object.keys(he.integrations.events.reasons).filter(key => key.startsWith('sms_')).sort())
    expect(en.plan_limits.scenarios.phone_delivery.title).toContain('Lite')
    expect(he.plan_limits.scenarios.phone_delivery.title).toContain('Lite')
  })
})

describe('SMS recipient configuration', () => {
  it('parses formatted phone lists without treating spaces within a phone as separators', () => {
    expect(smsRecipientTokens('052 234 5678, 054-234-5678;\n+972522345678'))
      .toEqual(['052 234 5678', '054-234-5678', '+972522345678'])
    expect(smsRecipientSummary('052-234-5678, +972522345678\n0542345678'))
      .toEqual({ count: 2, invalid: [] })
  })

  it('identifies invalid and landline values without counting them as SMS recipients', () => {
    expect(smsRecipientSummary('bad, 03-625-7777, 0522345678'))
      .toEqual({ count: 1, invalid: ['bad', '03-625-7777'] })
    expect(smsRecipientSummary('')).toEqual({ count: 0, invalid: [] })
  })

  it('only offers a visible enabled unchecked SMS consent checkbox', () => {
    const field = { id: 'consent', type: 'checkbox', name: he.integrations.sms.consent_example, prefill: false }
    expect(isSmsConsentField(field)).toBe(true)
    expect(isSmsConsentField({ ...field, name: en.integrations.sms.consent_example })).toBe(true)
    for (const changed of [
      { hidden: true }, { disabled: true }, { hide_field_name: true }, { prefill: true },
      { pdf_display_mode: 'pdf_only' },
      { prefill: 'true' }, { name: 'I agree to the terms' }, { name: 'SMS status' }, { type: 'text' },
      { name: 'I disagree to SMS' }, { name: 'I do not consent to SMS' }, { name: 'אני לא מסכים לקבל SMS' },
      { name: "I don't agree to receive SMS" }, { name: 'I do not give permission to send me SMS' },
      { name: 'I agree not to receive SMS notifications' }, { name: 'אני לא נותן אישור לקבל SMS' },
      { name: 'Do you agree to receive SMS?' },
      { name: `${consentLabels.en} I withdraw that permission.` },
    ]) {
      expect(isSmsConsentField({ ...field, ...changed }), JSON.stringify(changed)).toBe(false)
    }
    expect(isSmsConsentField({ ...field, pdf_display_mode: 'form_only' })).toBe(true)
    expect(isSmsConsentField({ ...field, name: `  ${consentLabels.en.toUpperCase().replace(/\.$/, '')}  ` })).toBe(true)
  })

  it('keeps file uploads signatures hidden and secret fields out of SMS mentions', () => {
    expect(smsMessageFields([
      { id: 'name', type: 'text' }, { id: 'file', type: 'files' }, { id: 'signature', type: 'signature' },
      { id: 'hidden', type: 'text', hidden: true }, { id: 'secret', type: 'text', secret: true },
      { id: 'upload', type: 'url', file_upload: true },
    ]).map(field => field.id)).toEqual(['name'])
  })

  it('summarizes destinations without exposing full phone numbers in the card', () => {
    expect(getIntegrationDestination({ integration_id: 'sms', data: { recipient_mode: 'fixed', recipients: ['+972522345678'] } }))
      .toEqual({ parts: [], countKey: 'integrations.sms.destination_fixed', count: 1 })
    expect(getIntegrationDestination({ integration_id: 'sms', data: { recipient_mode: 'respondent', phone_field_id: 'phone' } }))
      .toEqual({ parts: [], countKey: 'integrations.sms.destination_respondent', count: 1 })
  })
})

describe('SMS event truth', () => {
  it.each([
    ['accepted', 'accepted', 'neutral', false],
    ['unknown', 'unknown', 'warning', true],
    ['error', 'failing', 'error', true],
    ['skipped', 'skipping', 'warning', true],
  ])('does not present %s as delivered', (status, state, tone, needsAttention) => {
    expect(resolveIntegrationHealth({
      integration_id: 'sms', status: 'active', last_event: { status },
    })).toMatchObject({ state, tone, needsAttention })
  })

  it('treats an old SMS payload missing its last event as unknown instead of green', () => {
    expect(resolveIntegrationHealth({ integration_id: 'sms', status: 'active' }))
      .toMatchObject({ state: 'unknown', needsAttention: true })
  })
})
