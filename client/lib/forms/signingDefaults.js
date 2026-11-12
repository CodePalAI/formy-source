export function withSigningDefaults(form = {}) {
  if (form.id) return { ...form }

  return {
    ...form,
    require_signer_identity_verification: form.require_signer_identity_verification ?? false,
    signing_document_type: form.signing_document_type ?? 'general',
    pdf_settings: {
      include_signature_certificate: true,
      ...(form.pdf_settings || {}),
    },
  }
}

export function updateSigningStep(step, patch) {
  // Choosing a signature action never opts the author into an email-code gate.
  // Preserve a deliberate verification choice when editing an existing step.
  const next = { require_identity_verification: false, ...step, ...patch }

  // Only a step whose address comes from an answer can be skipped when that
  // answer is left blank. A fixed address is always there, so a step switched
  // to one cannot stay optional — the server would refuse to save it.
  if (next.is_optional && next.assignment_mode !== 'from_field') next.is_optional = false

  // Only a signature carries a company stamp, so a step that stops signing
  // stops asking for one.
  if (next.action !== 'sign' && next.stamp && next.stamp !== 'off') next.stamp = 'off'

  return next
}
