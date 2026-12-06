// Formy secure e-signature — unit tests for the browser-side signing-ceremony
// recorder. Verifies the producer-side contract the server enforces in
// app/Services/Signature/SignatureEvidenceBuilder.php (whitelisted event types,
// bounded trail, single immutable consent).

import { describe, it, expect } from 'vitest'

import {
  useSignatureCeremony,
  sha256Hex,
  DISCLOSURE_VERSION,
  DOCUMENT_DISCLOSURE_VERSION,
  createSignatureDisclosure,
} from '../../lib/forms/composables/useSignatureCeremony.js'

describe('useSignatureCeremony', () => {
  it('records only whitelisted event types', () => {
    const c = useSignatureCeremony()
    c.record('form_opened')
    c.record('totally_made_up')
    c.record('signature_drawn', { field: 'sig_1' })

    const events = c.getAuditEvents()
    expect(events.map((e) => e.type)).toEqual(['form_opened', 'signature_drawn'])
    expect(events[0].at).toMatch(/^\d{4}-\d{2}-\d{2}T/)
    expect(events[1].meta).toEqual({ field: 'sig_1' })
  })

  it('caps the recorded trail at 200 events', () => {
    const c = useSignatureCeremony()
    for (let i = 0; i < 250; i++) c.record('page_viewed')
    expect(c.getAuditEvents()).toHaveLength(200)
  })

  it('captures consent once and never overwrites the original acceptance', () => {
    const c = useSignatureCeremony()
    expect(c.hasConsent.value).toBe(false)
    expect(c.getConsentPayload()).toBeNull()

    c.setConsent({ disclosureHash: 'd'.repeat(64), locale: 'he' })
    const first = c.getConsentPayload()
    expect(c.hasConsent.value).toBe(true)
    expect(first.accepted).toBe(true)
    expect(first.disclosure_version).toBe(DISCLOSURE_VERSION)
    expect(first.disclosure_hash).toBe('d'.repeat(64))
    expect(first.agreement_locale).toBe('he')

    // Accepting consent also records the journey event.
    expect(c.getAuditEvents().some((e) => e.type === 'consent_accepted')).toBe(true)

    // A second acceptance must not replace the original instant/version.
    c.setConsent({ disclosureHash: 'e'.repeat(64), locale: 'en' })
    expect(c.getConsentPayload().disclosure_hash).toBe('d'.repeat(64))
    expect(c.getConsentPayload().accepted_at).toBe(first.accepted_at)
  })

  it('returns snapshots, not live references', () => {
    const c = useSignatureCeremony()
    c.record('form_opened')
    const snap = c.getAuditEvents()
    c.record('signature_drawn')
    expect(snap).toHaveLength(1)
  })

  it('versions the combined original-PDF disclosure without changing ordinary form consent', () => {
    const t = (key: string) => key
    const ordinary = createSignatureDisclosure(t)
    expect(ordinary.paragraphs).toEqual(['forms.signatureInput.consentDisclosure'])
    expect(ordinary.version).toBe(DISCLOSURE_VERSION)

    const document = createSignatureDisclosure(t, { documentBacked: true })
    expect(document.paragraphs).toEqual(['forms.signatureInput.consentDisclosure', 'document_template.consent_disclosure'])
    expect(document.text).toBe(document.paragraphs.join('\n'))
    expect(document.version).toBe(DOCUMENT_DISCLOSURE_VERSION)
    expect(document.version).not.toBe(ordinary.version)

    const ceremony = useSignatureCeremony()
    ceremony.setConsent({ disclosureVersion: document.version, disclosureHash: 'a'.repeat(64), locale: 'en' })
    expect(ceremony.getConsentPayload()).toMatchObject({ disclosure_version: document.version, agreement_locale: 'en' })
    expect(ceremony.getAuditEvents()).toEqual([
      expect.objectContaining({ type: 'consent_accepted', meta: { disclosure_version: document.version } }),
    ])
  })

  it('computes a sha256 hex digest of the disclosure text', async () => {
    const hash = await sha256Hex('hello world')
    // Web Crypto is available in the test runtime; otherwise the helper
    // returns null (a contract the server accepts).
    if (hash !== null) {
      expect(hash).toMatch(/^[0-9a-f]{64}$/)
      expect(await sha256Hex('hello world')).toBe(hash)
      expect(await sha256Hex('different')).not.toBe(hash)
    }
  })

  it('configures the identity gate from the form config', () => {
    const c = useSignatureCeremony()
    expect(c.requireIdentity.value).toBe(false)
    expect(c.hasIdentity.value).toBe(false)

    c.configure({ slug: 'my-form', requireIdentity: true })
    expect(c.requireIdentity.value).toBe(true)
    expect(c.formSlug.value).toBe('my-form')
  })

  it('captures a verified identity once and records the journey event', () => {
    const c = useSignatureCeremony()

    // Ignores incomplete identity.
    c.setIdentity({ email: 'a@b.com' })
    expect(c.hasIdentity.value).toBe(false)

    c.setIdentity({ email: 'signer@example.com', token: 'tok-1' })
    expect(c.hasIdentity.value).toBe(true)
    expect(c.getIdentityPayload()).toEqual({ email: 'signer@example.com', token: 'tok-1' })
    expect(c.getAuditEvents().some((e) => e.type === 'identity_verified')).toBe(true)

    // A second verification must not overwrite the first.
    c.setIdentity({ email: 'other@example.com', token: 'tok-2' })
    expect(c.getIdentityPayload().token).toBe('tok-1')
  })
})
