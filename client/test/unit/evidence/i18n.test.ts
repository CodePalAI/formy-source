import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import he from '../../../i18n/lang/he.json'
import en from '../../../i18n/lang/en.json'

const touchedFiles = [
  'components/backoffice/signing/SigningAttentionQueue.vue',
  'components/backoffice/signing/SigningAudit.vue',
  'components/backoffice/signing/SigningChanges.vue',
  'components/backoffice/signing/SigningHealth.vue',
  'components/backoffice/signing/SigningHolds.vue',
  'components/backoffice/signing/SigningIncidentNotice.vue',
  'components/backoffice/signing/SigningNotices.vue',
  'components/backoffice/signing/SigningPauseForm.vue',
  'components/backoffice/signing/SigningProtectedHint.vue',
  'components/backoffice/signing/SigningRequests.vue',
  'components/backoffice/signing/SigningSection.vue',
  'components/backoffice/signing/SigningSectionMap.vue',
  'components/backoffice/signing/SigningSecurityKeys.vue',
  'components/backoffice/signing/SigningServiceControl.vue',
  'components/backoffice/signing/SigningStatusHeader.vue',
  'components/backoffice/signing/SigningTable.vue',
  'composables/useSigningServiceFormat.js',
  'components/evidence/EvidenceAdmissionBlock.vue',
  'components/evidence/EvidenceCopyPanel.vue',
  'components/evidence/PublicEvidenceNotice.vue',
  'components/evidence/SubmissionEvidencePanel.vue',
  'components/forms/heavy/SignatureInput.vue',
  'components/open/forms/OpenCompleteForm.vue',
  'components/open/forms/components/form-components/FormCustomCode.vue',
  'components/open/forms/components/form-components/FormSubmissionSettings.vue',
  'components/workspaces/settings/CustomCode.vue',
  'pages/admin/signing-service.vue',
  'pages/evidence/copies/[token].vue',
]
function get(obj: unknown, key: string) {
  return key.split('.').reduce((value: any, part) => value?.[part], obj as any)
}
function extractKeys(source: string) {
  const keys = new Set<string>()
  const regex = /t\(\s*['"]((?:evidence|admin\.signing_service)\.[^'"]+)['"]/g
  let match
  while ((match = regex.exec(source))) keys.add(match[1])
  // useSigningServiceFormat().label('x') resolves to admin.signing_service.x
  const scoped = /\blabel\(\s*['"]([a-z0-9_.]+)['"]/g
  while ((match = scoped.exec(source))) keys.add(`admin.signing_service.${match[1]}`)
  return keys
}

describe('evidence i18n keys', () => {
  it('does not turn a one-time access code into identity verification in any locale or fallback', () => {
    const keys = [
      'signing.verify.heading',
      'signing.verify.done',
      'signing.verify.required',
      'forms.submissions.file_preview.verified_identity',
      'editor.preview.pdf.certificate.label_identity',
    ]
    for (const file of fs.readdirSync(path.resolve(process.cwd(), 'i18n/lang')).filter(file => file.endsWith('.json'))) {
      const messages = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'i18n/lang', file), 'utf8'))
      for (const key of keys) {
        const effective = get(messages, key) || get(he, key)
        expect(effective, `${file}:${key}`).toBeTruthy()
        expect(effective, `${file}:${key}`).not.toMatch(/verify your identity|identity verified|verified identity|verified signer|אימות זהות|הזהות אומתה|זהות מאומתת|חותם מאומת|לאמת את הזהות/i)
      }
    }
  })

  it('qualifies future protection, the storage window and the service location', () => {
    expect(en.evidence.signer_notice.body).toContain('If this request is admitted')
    expect(en.evidence.signer_notice.body).toContain('30 days from sealing')
    expect(en.evidence.signer_notice.body).toContain('United States')
    expect(en.evidence.signer_notice.body).toContain('No independent security audit')
    expect(he.evidence.signer_notice.body).toContain('אם הבקשה תתקבל')
    expect(he.evidence.signer_notice.body).toContain('30 יום')
    expect(he.evidence.signer_notice.body).toContain('בארצות הברית')
    expect(he.evidence.signer_notice.body).toContain('טרם נערכה ביקורת אבטחה עצמאית')
  })

  it('has Hebrew and English entries for every static evidence/admin signing-service key used by touched files', () => {
    const missing: string[] = []
    for (const file of touchedFiles) {
      const source = fs.readFileSync(path.resolve(process.cwd(), file), 'utf8')
      for (const key of extractKeys(source)) {
        if (!get(he, key)) missing.push(`he:${key}`)
        if (!get(en, key)) missing.push(`en:${key}`)
      }
    }
    expect(missing).toEqual([])
  })
})
