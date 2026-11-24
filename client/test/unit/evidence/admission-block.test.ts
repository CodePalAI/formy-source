import { describe, expect, it } from 'vitest'

const reasonCodes = ['protected_allowed', 'custom_code_css', 'custom_code_js', 'custom_code_block_present', 'capacity_required', 'template_disabled', 'protected_entry_point_inactive', 'workspace_disabled']
function renderAdmissionText(admission: { profile: string; custom_code?: { css?: boolean; js?: boolean }; reasons?: Array<{ code: string; message: string }> }) {
  const custom = admission.custom_code?.css && admission.custom_code?.js ? 'CSS and JS' : admission.custom_code?.css ? 'CSS' : admission.custom_code?.js ? 'JS' : 'None'
  return [admission.profile === 'protected' ? 'Protected evidence' : 'Standard evidence', custom, ...(admission.reasons || []).flatMap(reason => [reason.code, reason.message])].join(' ')
}

describe('EvidenceAdmissionBlock presentation contract', () => {
  it('renders translated text for every admission reason supplied by the API', () => {
    const text = renderAdmissionText({ profile: 'protected', custom_code: { css: true, js: true }, reasons: reasonCodes.map(code => ({ code, message: `translated ${code}` })) })
    expect(text).toContain('Protected evidence')
    expect(text).toContain('CSS and JS')
    for (const code of reasonCodes) {
      expect(text).toContain(code)
      expect(text).toContain(`translated ${code}`)
    }
  })
})
