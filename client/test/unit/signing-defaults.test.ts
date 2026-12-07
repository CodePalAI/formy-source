import { describe, expect, it } from 'vitest'
import { withSigningDefaults, updateSigningStep } from '../../lib/forms/signingDefaults.js'

describe('new signing defaults', () => {
  it('leaves OTP off and certificate capture on without delivery', () => {
    expect(withSigningDefaults()).toEqual({
      require_signer_identity_verification: false,
      signing_document_type: 'general',
      pdf_settings: { include_signature_certificate: true },
    })
  })

  it('preserves explicit opt-outs while merging unrelated new-form PDF settings', () => {
    expect(withSigningDefaults({
      require_signer_identity_verification: false,
      pdf_settings: { include_signature_certificate: false, enabled: false },
    })).toMatchObject({
      require_signer_identity_verification: false,
      pdf_settings: { include_signature_certificate: false, enabled: false },
    })
    expect(withSigningDefaults({ pdf_settings: { enabled: false } }).pdf_settings)
      .toEqual({ enabled: false, include_signature_certificate: true })
  })

  it('does not add defaults to legacy editor records', () => {
    const legacy = { id: 42, require_signer_identity_verification: false, pdf_settings: null }
    expect(withSigningDefaults(legacy)).toEqual(legacy)
    expect(withSigningDefaults({ id: 42 })).toEqual({ id: 42 })
    expect(withSigningDefaults({ id: 42, require_signer_identity_verification: true }))
      .toEqual({ id: 42, require_signer_identity_verification: true })
    expect(withSigningDefaults({ require_signer_identity_verification: true }))
      .toMatchObject({ require_signer_identity_verification: true })
  })
})

describe('signature action defaults', () => {
  it('does not enable a code when an approval becomes a signature step', () => {
    expect(updateSigningStep({ action: 'approve', require_identity_verification: false }, { action: 'sign' }))
      .toEqual({ action: 'sign', require_identity_verification: false })
    expect(updateSigningStep({ action: 'approve' }, { action: 'sign' }))
      .toEqual({ action: 'sign', require_identity_verification: false })
  })

  it('preserves a saved opt-out when editing an existing signature step', () => {
    expect(updateSigningStep({ action: 'sign', require_identity_verification: false }, { label: 'Director' }))
      .toMatchObject({ require_identity_verification: false })
  })

  it.each(['sign', 'approve', 'acknowledge', 'cc'])('preserves a deliberate opt-in while editing %s', (action) => {
    expect(updateSigningStep({ action: 'sign', require_identity_verification: true }, { action }))
      .toEqual({ action, require_identity_verification: true })
  })

  it.each([true, false])('lets the owner explicitly choose verification = %s', (value) => {
    expect(updateSigningStep({ action: 'sign', require_identity_verification: !value }, { require_identity_verification: value }))
      .toEqual({ action: 'sign', require_identity_verification: value })
  })
})

describe('optional steps', () => {
  it('keeps a step optional while its address still comes from an answer', () => {
    const step = { action: 'sign', assignment_mode: 'from_field', assigned_field_id: 'email_2', is_optional: true }
    expect(updateSigningStep(step, { label: 'Second owner' })).toMatchObject({ is_optional: true })
    expect(updateSigningStep(step, { action: 'cc' })).toMatchObject({ is_optional: true })
    expect(updateSigningStep(step, { assigned_field_id: 'email_3' })).toMatchObject({ is_optional: true })
  })

  it.each(['fixed', 'recipient'])('drops the flag when the step switches to a %s address', (mode) => {
    const step = { action: 'sign', assignment_mode: 'from_field', assigned_field_id: 'email_2', is_optional: true }
    expect(updateSigningStep(step, { assignment_mode: mode })).toMatchObject({ assignment_mode: mode, is_optional: false })
  })

  it('refuses to make a fixed-address step optional', () => {
    expect(updateSigningStep({ action: 'sign', assignment_mode: 'fixed', assigned_email: 'a@example.test' }, { is_optional: true }))
      .toMatchObject({ is_optional: false })
  })

  it('lets the owner turn the flag on and off on an answer-addressed step', () => {
    const step = { action: 'approve', assignment_mode: 'from_field', assigned_field_id: 'email_2' }
    expect(updateSigningStep(step, { is_optional: true })).toMatchObject({ is_optional: true })
    expect(updateSigningStep({ ...step, is_optional: true }, { is_optional: false })).toMatchObject({ is_optional: false })
  })

  it('leaves steps that never had the flag untouched', () => {
    expect(updateSigningStep({ action: 'sign', assignment_mode: 'fixed' }, { label: 'Director' }))
      .not.toHaveProperty('is_optional')
  })
})
