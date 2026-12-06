// The approval chain on the completion certificate.
//
// Without it the certificate describes only the first signature and silently
// omits the managers whose approval is the reason the document took effect —
// which is exactly what a dispute turns on.

import { describe, it, expect } from 'vitest'

import { buildPdfHtml } from '../../lib/forms/pdf/buildPdfHtml.js'
import { buildPdfDocument } from '../../lib/forms/pdf/PdfDocumentModel.js'

const t = (key, params = {}) => {
  if (key === 'editor.preview.pdf.page_counter') return `Page ${params.page} of ${params.total}`
  return key
}

const bodyOf = (html) => html.slice(html.indexOf('<body>'))

const docWithChain = (participants, { isRtl = false } = {}) => ({
  title: 'Supplier agreement',
  description: '',
  fingerprint: 'abc123',
  isRtl,
  isSubmission: true,
  submittedAt: '2024-01-15T10:00:00Z',
  pages: [],
  signatureEvidence: {
    signedAt: '2024-01-15T10:00:00Z',
    submittedAt: '2024-01-15T10:00:00Z',
    documentHash: 'deadbeef',
    hashAlgorithm: 'sha256',
    ipAddress: '203.0.113.9',
    userAgent: 'Mozilla/5.0',
    reference: 'REF-1',
    consent: null,
    auditTrail: null,
    identity: null,
    participants,
  },
})

const managerAndDirector = [
  {
    name: 'Dana Cohen',
    email: 'dana@example.test',
    action: 'approve',
    decision: 'approved',
    decidedAt: '2024-01-16T09:30:00Z',
    ipAddress: '198.51.100.4',
    comment: null,
  },
  {
    name: 'Noa Levi',
    email: 'noa@example.test',
    action: 'sign',
    decision: 'approved',
    decidedAt: '2024-01-17T14:05:00Z',
    ipAddress: '198.51.100.9',
    comment: 'Approved subject to budget',
  },
]

describe('certificate approval chain', () => {
  it('names everyone who acted, in order', () => {
    const html = bodyOf(buildPdfHtml(docWithChain(managerAndDirector), { t }))

    expect(html).toContain('Dana Cohen')
    expect(html).toContain('Noa Levi')
    expect(html.indexOf('Dana Cohen')).toBeLessThan(html.indexOf('Noa Levi'))
  })

  it('records what each person was asked to do, not just that they agreed', () => {
    const html = bodyOf(buildPdfHtml(docWithChain(managerAndDirector), { t }))

    // "Approved" and "signed" are different legal acts. A certificate that
    // flattens them cannot support the document it is certifying.
    expect(html).toContain('certificate.chain.action_approve')
    expect(html).toContain('certificate.chain.action_sign')
  })

  it('keeps each signer own address and IP intact', () => {
    const html = bodyOf(buildPdfHtml(docWithChain(managerAndDirector), { t }))

    expect(html).toContain('dana@example.test')
    expect(html).toContain('198.51.100.9')
  })

  it('carries any condition somebody attached to their approval', () => {
    const html = bodyOf(buildPdfHtml(docWithChain(managerAndDirector), { t }))

    // "Approved subject to budget" changes what was agreed; dropping it from
    // the certificate would misrepresent the approval.
    expect(html).toContain('Approved subject to budget')
  })

  it('shows nothing at all when the document was never routed', () => {
    const html = bodyOf(buildPdfHtml(docWithChain(null), { t }))

    expect(html).not.toContain('certificate.chain.title')
  })

  it('leaves out people who never responded', () => {
    const html = bodyOf(buildPdfHtml(docWithChain([
      ...managerAndDirector,
      {
        name: 'Never Replied',
        email: 'ghost@example.test',
        action: 'approve',
        decision: null,
        decidedAt: null,
        ipAddress: null,
        comment: null,
      },
    ]), { t }))

    // Listing someone who never answered beside people who signed reads as
    // though they took part.
    expect(html).not.toContain('Never Replied')
  })

  it('renders under RTL without leaking a physical direction', () => {
    const html = bodyOf(buildPdfHtml(docWithChain(managerAndDirector, { isRtl: true }), { t }))

    expect(html).toContain('Dana Cohen')
    // Latin atoms are isolated individually rather than forcing whole rows
    // LTR, which is what previously scrambled Hebrew timestamps.
    expect(html).toContain('dana@example.test')
  })

  it('marks a refusal as a refusal', () => {
    const html = bodyOf(buildPdfHtml(docWithChain([
      {
        name: 'Dana Cohen',
        email: 'dana@example.test',
        action: 'approve',
        decision: 'declined',
        decidedAt: '2024-01-16T09:30:00Z',
        ipAddress: '198.51.100.4',
        comment: 'Wrong counterparty',
      },
    ]), { t }))

    expect(html).toContain('certificate.chain.decision_declined')
    expect(html).toContain('Wrong counterparty')
  })
})

describe('signatures on the certificate', () => {
  it('prints the signature a signer actually drew', () => {
    const html = bodyOf(buildPdfHtml(docWithChain([{
      ...managerAndDirector[1],
      signature: 'data:image/png;base64,AAAA=',
      signatureKind: 'drawn',
    }]), { t }))

    // Capturing a signature and then never producing it leaves exactly the
    // evidentiary hole the column was added to close.
    expect(html).toContain('pdf-certificate__audit-signature')
    expect(html).toContain('data:image/png;base64,AAAA=')
  })

  it('renders a typed signature as text, not as a drawing', () => {
    const html = bodyOf(buildPdfHtml(docWithChain([{
      ...managerAndDirector[0],
      signature: 'typed:Dana Cohen',
      signatureKind: 'typed',
    }]), { t }))

    // Claiming a typed name was drawn would misdescribe how it was given.
    expect(html).toContain('Dana Cohen')
    expect(html).not.toContain('<img')
  })

  it('refuses to embed anything that is not a raster image', () => {
    for (const payload of [
      'javascript:alert(1)',
      'data:image/svg+xml;base64,PHN2Zz48c2NyaXB0PmFsZXJ0KDEpPC9zY3JpcHQ+PC9zdmc+',
      'data:text/html;base64,PHNjcmlwdD4=',
    ]) {
      const html = bodyOf(buildPdfHtml(docWithChain([{
        ...managerAndDirector[0],
        signature: payload,
        signatureKind: 'drawn',
      }]), { t }))

      // SVG is a document format with its own script and external-reference
      // semantics, and this value came from a participant.
      expect(html, payload).not.toContain('pdf-certificate__audit-signature')
    }
  })

  it('says nothing when an approval carried no signature', () => {
    const html = bodyOf(buildPdfHtml(docWithChain([managerAndDirector[0]]), { t }))

    expect(html).not.toContain('pdf-certificate__audit-signature')
  })
})

describe('tamper-evidence verdict', () => {
  it('states plainly that an intact record is intact', () => {
    const html = bodyOf(buildPdfHtml(docWithChain(managerAndDirector.map((p) => ({
      ...p, chainTip: 'a'.repeat(64), chainIntact: true,
    }))), { t }))

    expect(html).toContain('certificate.chain.intact')
    expect(html).not.toContain('certificate.chain.broken')
  })

  it('warns on the face of the certificate when it cannot be verified', () => {
    const html = bodyOf(buildPdfHtml(docWithChain(managerAndDirector.map((p) => ({
      ...p, chainTip: 'a'.repeat(64), chainIntact: false,
    }))), { t }))

    // Printing a tampered chain as though nothing were wrong would make the
    // certificate actively misleading — worse than having none at all.
    expect(html).toContain('certificate.chain.broken')
    expect(html).not.toContain('certificate.chain.intact')
  })
})

describe('how each signer confirmed the one-time code', () => {
  const withVerification = (verification, extra = {}) => docWithChain([{
    ...managerAndDirector[0], verification, ...extra,
  }])

  it('names the channel and the masked address the code went to', () => {
    const html = bodyOf(buildPdfHtml(withVerification({
      method: 'sms_otp', destination: '••12', verifiedAt: '2024-01-16T09:20:00Z', sharedMailbox: false, fallback: false,
    }), { t }))

    expect(html).toContain('certificate.chain.code_sms')
    expect(html).toContain('<span dir="ltr">••12</span>')
    expect(html).not.toContain('certificate.chain.code_email')
    expect(html).not.toContain('certificate.chain.code_shared_mailbox')
  })

  it('says a code sent to a shared mailbox does not show who signed', () => {
    const html = bodyOf(buildPdfHtml(withVerification({
      method: 'email_otp', destination: 'f•••@example.test', verifiedAt: null, sharedMailbox: true, fallback: true,
    }), { t }))

    expect(html).toContain('certificate.chain.code_email')
    expect(html).toContain('certificate.chain.code_shared_mailbox')
    expect(html).toContain('certificate.chain.code_fallback')
  })

  it('does not call an SMS code a fallback once a text message did go out', () => {
    const html = bodyOf(buildPdfHtml(withVerification({
      method: 'sms_otp', destination: '••12', verifiedAt: null, sharedMailbox: false, fallback: true,
    }), { t }))

    expect(html).not.toContain('certificate.chain.code_fallback')
  })

  it('prints nothing about a code when none was confirmed', () => {
    const html = bodyOf(buildPdfHtml(docWithChain(managerAndDirector), { t }))

    expect(html).not.toContain('certificate.chain.code_')
    expect(html).not.toContain('certificate.chain.statement')
    expect(html).not.toContain('certificate.chain.shared_email')
    expect(html).not.toContain('pdf-certificate__chain-notes')
  })
})

describe('signers who share one email address', () => {
  const sharedSigner = (identityStatement) => docWithChain([{
    ...managerAndDirector[1], sharedEmail: true, identityStatement,
  }])

  it('notes that the address is used by several signers', () => {
    const html = bodyOf(buildPdfHtml(sharedSigner(null), { t }))

    expect(html).toContain('certificate.chain.shared_email')
  })

  it('prints the typed name as the signer statement, marked as matching', () => {
    const html = bodyOf(buildPdfHtml(sharedSigner({
      typedName: 'Noa Levi', expectedName: 'Noa Levi', matchesExpected: true, declaredAt: '2024-01-17T14:04:00Z',
    }), { t }))

    expect(html).toContain('certificate.chain.statement')
    expect(html).toContain('certificate.chain.statement_matches')
    expect(html).toContain('certificate.chain.statement_note')
    expect(html).not.toContain('certificate.chain.statement_mismatch')
  })

  it('records a mismatch with the expected name instead of hiding it', () => {
    const html = bodyOf(buildPdfHtml(sharedSigner({
      typedName: 'Noa L.', expectedName: 'Noa Levi', matchesExpected: false, declaredAt: null,
    }), { t }))

    expect(html).toContain('certificate.chain.statement_mismatch')
    expect(html).toContain('<span dir="auto">Noa L.</span>')
    expect(html).toContain('<span dir="auto">Noa Levi</span>')
    expect(html).not.toContain('certificate.chain.statement_matches')
  })

  it('escapes a typed name rather than rendering it as markup', () => {
    const html = bodyOf(buildPdfHtml(sharedSigner({
      typedName: '<img src=x onerror=alert(1)>', expectedName: null, matchesExpected: false, declaredAt: null,
    }), { t }))

    expect(html).not.toContain('<img src=x')
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;')
  })
})

describe('optional steps that were skipped', () => {
  const withSkipped = (skippedSteps) => {
    const doc = docWithChain(managerAndDirector)
    doc.signatureEvidence.skippedSteps = skippedSteps
    return doc
  }

  it('lists each skipped step with the reason', () => {
    const html = bodyOf(buildPdfHtml(withSkipped([
      { label: 'Second owner', action: 'sign', routingOrder: 2, reason: 'optional_field_empty' },
    ]), { t }))

    expect(html).toContain('certificate.chain.skipped_title')
    expect(html).toContain('<span dir="auto">Second owner</span>')
    expect(html).toContain('certificate.chain.skipped_reason')
  })

  it('shows no skipped block when nothing was skipped', () => {
    const html = bodyOf(buildPdfHtml(withSkipped(null), { t }))

    expect(html).not.toContain('certificate.chain.skipped_title')
  })
})

describe('certificate evidence from the server payload', () => {
  const form = { title: 'Lease', properties: [] }
  const evidence = {
    signed_at: '2024-01-15T10:00:00Z',
    document_hash: 'a'.repeat(64),
    participants: [{
      name: 'Dana Cohen',
      email: 'family@example.test',
      action: 'sign',
      decision: 'approved',
      decided_at: '2024-01-16T09:30:00Z',
      shared_email: true,
      verification: {
        method: 'sms_otp', destination: '••12', verified_at: '2024-01-16T09:20:00Z', shared_mailbox: false, fallback: false,
      },
      identity_statement: {
        typed_name: 'Dana Cohen', expected_name: 'Dana Cohen', matches_expected: true, declared_at: '2024-01-16T09:29:00Z',
      },
    }],
    skipped_steps: [{ label: 'Second owner', action: 'sign', routing_order: 2, reason: 'optional_field_empty' }],
  }

  it('carries verification, statement and skipped steps into the document model', () => {
    const doc = buildPdfDocument(form, { submission: { id: 1, data: {} }, signatureEvidence: evidence })
    const [participant] = doc.signatureEvidence.participants

    expect(participant.sharedEmail).toBe(true)
    expect(participant.verification).toMatchObject({ method: 'sms_otp', destination: '••12', sharedMailbox: false })
    expect(participant.identityStatement).toMatchObject({ typedName: 'Dana Cohen', matchesExpected: true })
    expect(doc.signatureEvidence.skippedSteps).toEqual([
      { label: 'Second owner', action: 'sign', routingOrder: 2, reason: 'optional_field_empty' },
    ])
  })

  it('drops a verification method it does not recognise', () => {
    const doc = buildPdfDocument(form, {
      submission: { id: 1, data: {} },
      signatureEvidence: {
        ...evidence,
        participants: [{ ...evidence.participants[0], verification: { method: 'carrier_pigeon' } }],
      },
    })

    expect(doc.signatureEvidence.participants[0].verification).toBeNull()
  })
})
