export const EVIDENCE_PURPOSE_GROUPS = {
  allowed: ['business_agreement', 'consent_waiver', 'employment', 'health_intake', 'private_registration', 'operational_record'],
  lawyer_first: ['residential_lease_brokerage', 'tax_national_insurance_form', 'medical_consent_formal', 'finance_credit_insurance'],
  blocked: ['will', 'notarial_affidavit', 'real_estate_transfer', 'enduring_power_of_attorney', 'court_filing', 'tax_invoice_bookkeeping', 'personal_status', 'witness_or_in_person'],
}

export function evidencePurposeOptions(t) {
  const option = (code, group, disabled = false) => ({
    name: t(`evidence.purposes.${code}`),
    value: code,
    disabled,
    help: disabled ? t(`evidence.purpose_groups.${group}`) : null,
  })
  return [
    { name: t('editor.signing.document_type_general'), value: 'general' },
    ...EVIDENCE_PURPOSE_GROUPS.allowed.map(code => option(code, 'allowed')),
    ...EVIDENCE_PURPOSE_GROUPS.lawyer_first.map(code => option(code, 'lawyer_first', true)),
    ...EVIDENCE_PURPOSE_GROUPS.blocked.map(code => option(code, 'blocked', true)),
  ]
}
