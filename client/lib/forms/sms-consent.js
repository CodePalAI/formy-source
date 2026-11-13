import consentLabels from '../../data/forms/sms-consent-labels.json'

const normalizeConsentLabel = label => String(label || '').replace(/<[^>]*>/g, '')
  .replace(/\s+/g, ' ').trim().replace(/\.$/, '').toLowerCase()
const approvedLabels = new Set(Object.values(consentLabels).map(normalizeConsentLabel))

export function isSmsConsentField(field) {
  return field?.type === 'checkbox'
    && !field.hidden && !field.hide_field_name && !field.disabled
    && field.pdf_display_mode !== 'pdf_only'
    && [undefined, null, false, 0, '0', '', 'false'].includes(field.prefill)
    && approvedLabels.has(normalizeConsentLabel(field.name))
}
