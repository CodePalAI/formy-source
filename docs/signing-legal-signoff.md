---
title: "Signing legal sign-off"
description: "Open Israeli legal review: statutory boundaries, evidence limitations, and release conditions."
---

# Signing: legal sign-off runbook

**Status: OPEN — reviewed 2026-09-18. No upgraded legal-tier claim is approved.**

This is an internal fact pack and counsel checklist, not legal advice or a
legal-validity guarantee. Formy's published position remains ordinary electronic
signatures. Neither an engineering improvement nor passing
[`check-commercial-claims.sh`](../scripts/check-commercial-claims.sh) closes this
review. The guard remains in force; this document does not authorize weakening it.

Read with [`signing-legal-research.md`](./signing-legal-research.md). This
reconciliation preserves the useful sources and counsel topics introduced by
upstream commit `41d0e3026`: Registrar guidance, regulation 9, institutional
records, the Bizi Finance judgment and adjacent privacy/tax questions. Earlier
broad validity, customer-burden and OTP conclusions are withdrawn. Reconcile
differences against the cited law and tested implementation, not merely
whichever document labels itself newer.

## 1. Correct statutory baseline

The relevant enacted reform is **Amendment No. 3, 2018**, published on
28 February 2018. The earlier account of an unverified “2024 amendment” changing
the Israeli tiers is withdrawn. Do not confuse a proposal or the EU's 2024
eIDAS amendments with enacted Israeli law. Counsel must still confirm the
current consolidated law, regulations and applicable sector-specific rules.
The [2026 Economic Plan Law, §29, pp. 364–365][amendment-2026] also amends the
Electronic Signature Law: it broadens the permitted guarantor sources in §§1,
11 and 24, not the signature tests in §§2, 3 and 3א. Its commencement provisions
need to be applied separately. “The 2018 reform governs these tests” must not
be shortened to “no later amendment exists.”

| Question | What the law supports — and what it does not |
| --- | --- |
| Statutory signature requirement, §2 | Subject to §2(b), a requirement can be met by a חתימה אלקטרונית מאושרת or another electronic signature that achieves the purposes of the particular requirement with sufficient certainty in the circumstances. This is a **purpose- and fact-specific test**, not universal validity for ordinary signatures. |
| Admissibility, §3(a) | A signature cannot be excluded **solely** because it is electronic. This does not establish attribution, authority, consent, enforceability or the weight of the evidence. |
| Secure signature, §§1 and 3(b)(1)–(2) | The four definition requirements concern uniqueness, apparent identification, signing means capable of the holder's sole control, and detection of later changes. If the classification is established, the message is prima facie evidence of integrity and use of the identified signing means, as described in §3(b)(2), including its qualification concerning an attached electronic certificate. This is not the additional holder-attribution proposition in §3(b)(3). |
| Certified tier, §§1, 3(b)(3), 4 | Adds prima facie evidence that the holder of the signing means signed; §4 supplies a classification presumption when the specified approved certificate is issued. These are not guarantees against challenge, fraud or defects in the underlying transaction. Formy does not claim this tier. |
| Contractual attribution burden, §3א | A **גורם מעצב** relying on its contractual counterparty's electronic signature bears the burden of proving that the counterparty signed. The definition is a **party to the contract with an advantage in designing the signing method**. Determine that role from the transaction; it is not automatically every Formy customer, nor automatically the platform. The rule overrides contractual wording and does not apply to a message signed in the certified tier. |
| Foreign issuers, §22 | Recognition and registration of a foreign certifying authority can give its approved certificates the same treatment as those of an Israeli authority. A foreign certificate is neither automatically recognized nor categorically excluded. Check the particular issuer, registration, certificate and signing method. |
| Other duties, §25 | The law supplements, rather than displaces, other law. Contract, privacy, consumer-protection, professional and sector-specific obligations still matter. A customer declaration or a burden-of-proof provision does not immunize Formy. |

**Sources:** [official 2018 amendment, §§4–6 and 9, pp. 212–214][amendment],
[official original law, especially §§1, 22 and 25][original], and the
[consolidated statutory text, §§1–4, 22, 25 and First Schedule][consolidated].
The consolidated copy is a **non-government reproduction**, labelled current to
2026-04-02 when read; it is not proof that no later rule exists.

### Preserve the upstream guidance and regulatory route

The [Registrar's July 2019 background document, §5.2][registrar-guidance] explains
the §2 test as identifying the particular signature purposes, assessing the
required certainty in context and selecting an adequate method. Its discussion
of server-held signing means (§3.2) does not categorically reject cloud signing:
the user-identification and administrator-access controls matter. It is not an
approval of Formy's shared evidence key or OTP flow.

[Regulations 8–9][signature-regulations] provide presumption routes, including
an application for a Registrar determination concerning a technology outside
regulation 8(1). No Formy determination is established here. Ask about current
requirements, evidence, costs and practical value; do not treat historic
cryptographic thresholds as a recommended security design or a substitute for
the statutory definition.

### First Schedule: narrow distinctions, not a blanket will ban

| Provision | Signature substitution rule |
| --- | --- |
| Part A, item 1 | A will under Succession Law §20 or §22 requires the certified electronic tier if the statutory signature requirement is met electronically. |
| Part A, item 2 | The memorandum of an oral will under Succession Law §23(b) likewise requires that tier for electronic signature substitution. |
| Part B, item 1 | The statutory signature requirement for a handwritten will under Succession Law §19 cannot be met electronically. |

These provisions do **not** remove witnessing, presence, capacity, authority,
deposit or other formalities. They do not make Formy suitable for wills.
Notarial acts and enduring powers of attorney are not blanket First Schedule
exclusions; their separate regimes need separate advice. The earlier statement
that an enduring power of attorney invariably requires notarial authentication
is withdrawn: the [Legal Capacity and Guardianship Law, §§32יד–32טו][capacity]
sets its own execution and professional requirements.

## 2. Separate existing evidence from proposed changes

Use a versioned, tested fact pack rather than the earlier “send this verbatim”
assurance. That assurance overstated identity, sole control, exact-PDF binding,
independent verification and retention.

The following are the **baseline limitations identified for review**, not a
new production attestation:

- **Email verification:** the existing configurable email OTP mechanism adds
  evidence of access to an address. The baseline includes optional verification
  and legacy flows without it. A link and code sent to the same mailbox are not
  independent-channel authentication or proof of civil identity. Shared,
  forwarded, delegated or compromised access remains possible.
- **Links and intent:** a unique, expiring link and recorded consent can support
  evidence. They do not prove that the intended individual alone controlled the
  signing means, had authority, understood the transaction or acted freely.
- **Content:** the legacy answer-data hash and recorded snapshots are not, by
  themselves, a digest of the exact downloaded PDF or proof of the exact screen
  seen at each step. Attach the actual inputs, renderings and version mappings.
- **Integrity:** application-key HMAC chains can detect covered changes within
  their threat model. They are not tamper-proof; a party controlling signing
  keys and records can construct replacement evidence. Whole-state rollback,
  selective omission, key compromise and access to old backups need evaluation.
- **Verification:** server verification or an evidence-summary PDF is not
  automatically vendor-independent verification. A shared-secret HMAC is not
  a publicly verifiable signer signature. Explain who must be trusted and which
  original bytes, keys, records and software a later examiner needs.
- **Retention:** verify the actual retention and deletion paths, backups,
  account closure, legal holds and export continuity. Do not repeat an
  unconditional seven-year guarantee from a configured retention period alone.

### Engineering work underway — not asserted as shipped

The implementation owner reports the work below **underway on 2026-09-18**.
Completion, deployment and operational validation remain unconfirmed for this
sign-off. Do not infer deployment from this plan, a working branch, or passing
tests. The baseline limitations above remain relevant to historical evidence.

| Work underway | Evidence required before updating the fact pack |
| --- | --- |
| New first-signer evidence HMAC and frozen form-display snapshot; preserve legacy SHA-256 answer hashes | A versioned mapping between original answer data, display configuration, participant snapshots and PDF bytes. Verify historical SHA-256-only evidence remains readable without presenting it as authenticated by a newly introduced HMAC. A stored display snapshot is not a recording of the signer's screen. |
| Separate SHA-256 digest of exact generated PDF bytes, content-addressed storage and shared download/archive/job handling | Test that all paths use the preserved artifact, and that missing or altered bytes fail rather than silently regenerate. Establish when the PDF was created relative to signing; an export generated later is not necessarily what the signer saw. Content-addressed naming alone does not make underlying storage immutable. |
| Archive checksum manifest and supplied-PDF-hash comparison | Test manifest scope, archive contents and the verification API against changed bytes. The browser design hashes the local file without uploading its bytes; only the digest is compared. A matching digest or offline checksum manifest establishes consistency with its reference, not independent authenticity, signer identity or trusted time. |
| Email-code verification is optional and OFF by default, configurable by the owner and changed by AI only on explicit user request (policy updated 2026-09-19) | Test initial and downstream signers, explicit enable/disable requests, copied forms, old flows and API-created flows. Preserve saved settings and in-flight participant snapshots. Existing evidence must not be retroactively relabelled as verified; a code establishes mailbox access, not civil identity. |
| Default completion certificates on for new signed forms | Demonstrate scope and defaults without altering old records. A completion certificate is an evidence report, not an approved electronic certificate issued by a certifying authority. |
| Declared document category `general` / `will`, with a will-use guard | Verify server-side enforcement and disclosure, including old/API-created forms and partial submissions. The category defaults to `general`; this is **not content detection**, proof of permitted use, or enforcement of a complete legal exclusion list. Broader policy for notarial acts, enduring powers of attorney and regulated documents remains a counsel question. |
| Dedicated evidence key, Secrets Manager provisioning, fail-closed new writes and legacy read verification | A migration/rotation plan, explicit evidence versions and key identifiers, missing-key failure tests, and continued verification of authentic historical records. Confirm actual secret provisioning and access controls. Retaining a legacy verification key must not silently permit fallback for new writes. |

The PDF implementation owner also reports tightened provenance boundaries:
existing historical PDFs are preserved as `legacy_pdf_capture`; legacy material
rebuilt because its PDF or layout is missing is labelled `legacy_reconstruction`
with a conspicuous reconstructed title. Such reconstruction is **not an
authenticated signing-time source**. This explicit legacy path must remain
distinct from silently regenerating a missing or altered frozen artifact.
New revisions require HMAC-protected form and answer snapshots; corrected PDFs
omit the original respondent's signature image and consent and include only
current participants. Verify those distinctions in exports and evidence reports,
so a historical signature cannot be presented as assent to corrected content.
These are implementation reports, not confirmation of production deployment.

The evidence-key implementation owner reports this **code contract implemented;
deployment and complete integration testing remain unconfirmed**:

- `FORMY_SIGNING_EVIDENCE_SECRET` is required for new writes and must contain at
  least 32 random bytes, supplied as raw text or canonical `base64:<encoded>`.
  A configured value alone does not demonstrate randomness or secure custody.
- `FORMY_SIGNING_EVIDENCE_PREVIOUS_SECRETS` contains comma-separated historical
  secret values for verification only. New links use the current dedicated key,
  including links appended to an older chain.
- Legacy `APP_KEY`-derived chains remain readable. Before changing `APP_KEY`,
  preserve the legacy evidence secret derived as
  `SHA-256('formy-signing-evidence:' + old literal APP_KEY)` in the previous
  evidence secrets. Use the exact historical derivation, not a newly decoded
  or reformatted application-key value.
- Retain required historical keys for the retained evidence's lifetime, subject
  to counsel-approved compromise and destruction procedures. There is no
  automatic rotation. Do not put actual secrets in this fact pack or test logs.
- Treat initial rollout as a compatibility migration: old binaries cannot
  verify version-2 dedicated-key links. Prefer controlled signing maintenance
  and draining old API/queue/scheduler tasks; mixed versions can temporarily
  return failed or unavailable verification. After any version-2 write, do not
  roll back to pre-version-2 code. Retain keys and use compatible readers and
  writers; do not describe a rollout-related verification failure as proof that
  a signer altered evidence.

Terraform provisioning work is also underway: the reported design generates a
dedicated key in a Secrets Manager `current` / `previous` bundle for the API,
queue and scheduler, while preserving subsequent operator-managed rotations.
No production apply is confirmed. Provisioning on deployment is not automatic
rotation, and neither demonstrates that historical evidence has survived a
rotation until that behavior is tested. Keep the operational procedure in
`infra/README.md`; counsel should receive configuration and test results, not
the secret values.

**Outside services remain unimplemented:** Formy has no deployed
certificate-authority integration for this review. PAdES sealing is unavailable;
the baseline provider is `NullSealProvider`. Third-party RFC-3161 timestamping
is not implemented. Neither certificate procurement nor trusted timestamping is
implied by a PDF hash, an evidence key, or a completion report.

A server seal, if later added and correctly validated, can support integrity,
origin and chain of custody; it does not by itself establish the human
counterparty's identity or intent. A trusted timestamp can help establish that
particular data existed by a time; it does not prove the truth of the data or
prevent all omissions and rollback. See [eIDAS Articles 25, 35 and 41–42][eidas]
for the EU distinction between signatures, seals and timestamps, **not** an
Israeli classification or a Formy compliance claim.

### External integration boundary and readiness checklist

**No contracted provider, documented API integration or provider sandbox is
available for this work.** Do not infer any of them from the `SealProvider`
interface, a synthetic test result, or a provider name in configuration.
The only registered implementation is `NullSealProvider`.

The current code boundary has these rules; deployment is not attested here:

- With `FORMY_SIGNATURE_SEAL_ENABLED=false` (the default), the listener does
  not call a provider or append seal metadata. An unused driver setting does
  not interrupt ordinary signing.
- Explicitly enabling the `null` driver records only `status=skipped` and
  `provider=null`. An unsupported enabled driver raises a configuration
  exception through Laravel's exception/queue reporting. It must not silently
  fall back to a skipped or successful result. Check failed jobs and deployment
  logs, correct the configuration, and reload cached configuration/workers as
  appropriate; do not mark failures as completed.
- Provider results accept only `sealed`, `pending`, `failed` or `skipped`,
  with the same provider identifier as the configured adapter. A reported
  completion requires a nonblank provider reference and an explicit RFC3339
  provider timestamp; Formy does not invent a completion time. Pending reports
  require a tracking reference. Skipped and failed results cannot carry a
  completion timestamp.
- These checks validate **metadata shape and adapter attribution only**.
  `status=sealed` is still a provider-reported outcome, not cryptographic
  validation of original bytes, a trusted timestamp, or a signer certificate.
  The verifier must continue to describe the seal as reported metadata.
- Appending a report preserves the original signing evidence and unrelated
  metadata, refuses evidence changed during the request, and does not replace
  an already recorded completion. The request runs outside the database lock:
  this does **not** guarantee exactly-once external calls under concurrency or
  remote success followed by local failure.

Before implementing any external adapter, collect and review the following.
This is an integration checklist, not an assertion that these controls exist:

1. **Contract and actual service:** obtain the provider's documented API,
   sandbox access, authorized use, operational/error semantics and test
   artifacts. Establish whether the contracted product is an organization
   seal, trusted timestamp, or per-person signing service. Do not invent an
   endpoint or infer a product contract from another provider's API.
2. **Signer authorization and certificate:** a per-person certified signing
   workflow is not available through this organization-seal hook. It needs
   the appropriate signer enrollment/identity proofing, signer-linked
   certificate and signing means, and explicit authorization for each signing
   operation over the identified immutable content. Establish certificate
   ownership, issuance, custody, sole-control/remote-authorization controls
   and revocation. An organization certificate or mailbox code alone does not
   supply these properties.
3. **Immutable artifacts and versions:** retain the exact authorized source
   bytes and each returned signed artifact, their separate digests and
   revisions, signer/authorization linkage, provider receipts and signing
   order. Do not regenerate, overwrite or substitute artifacts after consent,
   or transplant a person's signature to changed content. Confirm that the
   provider signs those bytes rather than a later locally rendered summary.
4. **Cryptographic validation, not status strings:** independently validate
   returned signature values, covered byte ranges and hashes, certificate
   chain/trust policy, certificate purpose, validity and revocation evidence,
   and any timestamp token's imprint, chain and relevant time. PAdES/LTV
   validation is **not implemented**; require the appropriate profile and
   preserved validation material for the actual contracted service. Test
   modified bytes, wrong certificates, revoked/expired credentials, invalid
   timestamps and substituted artifacts with synthetic material. A successful
   HTTP response, reference or self-signed test certificate is not validation.
5. **Retry and incident behavior:** use the actual provider's idempotency and
   authenticated response/callback mechanisms, bound to the immutable
   artifact, signer authorization and signing stage. Test duplicate/out-of-order
   callbacks, timeouts, replay, remote success with local rollback, evidence
   changes and reconciliation without weakening fail-closed behavior. Keep
   credentials and raw sensitive provider responses out of metadata and logs.
6. **Legal and operational acceptance:** obtain counsel's assessment of the
   exact issuer, certificate, service, signer controls and transaction class,
   including Israeli registration/recognition where relevant. Complete
   artifact-retention, independent-validation, incident and recovery checks
   before changing availability or claims. Do not weaken the declared-document
   restriction or `scripts/check-commercial-claims.sh` based on adapter work.

## 3. Engage Israeli counsel with a reproducible fact pack

Choose counsel experienced in Israeli electronic-signature, contract and
evidence law. Agree the scope and deliverables rather than assuming a price or
that only marketing needs review.

Supply:

1. The release commit, deployment/configuration date, flow version, defaults and
   any optional settings. Distinguish the code's capability from production use.
2. Synthetic examples covering a public-form signer, a downstream signer,
   approval without a signature image, an unverified legacy flow and an explicit
   verification opt-out. Do not include unrelated real people's IDs.
3. Original answer payloads, the stored legacy hash, participant snapshots,
   actual downloaded PDF bytes, any artifact hashes, consent text/version,
   verification events and the event chain.
4. Reproduction steps and results for alteration, key rotation, unavailable
   keys, revocation, backup restore and historical verification. Identify
   checks that cannot run independently of Formy.
5. Retention/deletion procedures, access controls, subprocessors, incident
   handling, proposed use restrictions and the actual customer contract.
6. A separate list of work still underway, broader policy proposals and absent
   external services, as above.

## 4. Request written answers

1. **Attribution burden:** who is the גורם מעצב in each customer, platform,
   negotiated and delegated-signing arrangement? What evidence is sufficient
   under §3א, and what duties or liability remain with Formy regardless?
2. **Adequacy and scope:** for which transaction classes does each actual flow
   meet the §2 purpose/adequacy test? Which additional formalities or regulator
   requirements apply? Ordinary signatures are not a blanket safe harbor.
3. **Email OTP limits:** what does mailbox access establish in context? Address
   shared mailboxes, forwarding, impersonation, compromise, agency and authority;
   explain when stronger proofing or another channel is needed. No single
   configuration field is assumed to discharge the burden.
4. **Tier and control:** assess each §1 requirement separately, then distinguish
   the §3 integrity/means propositions from holder attribution. Does any actual
   flow qualify for a higher tier, and with what conditions? Until confirmed,
   no higher-tier claim is authorized. Separately assess a regulation 9
   application, its evidence/costs and value; that route does not itself remove
   the §3א attribution burden.
5. **Original data versus frozen PDF:** which electronic message was signed at
   each step? What must be retained to link the answer hash, presentation,
   participant snapshot, signature image and exact PDF? Does a later export
   need different wording from a contemporaneous signed artifact? Review the
   `legacy_pdf_capture` / `legacy_reconstruction` distinctions and corrected
   revisions that exclude original signatures and consent.
6. **Integrity and independence:** what weight do the HMAC chain, server seal
   (if implemented later), timestamps and downloadable reports provide? What
   is needed for expert verification if Formy is unavailable, compromised or
   itself a party to the dispute? Review the archive manifest and local-PDF-hash
   comparison as consistency checks, not independent proof of authenticity.
7. **Keys and legacy evidence:** is the proposed dedicated-key migration,
   fail-closed new signing and versioned legacy read verification sufficient?
   What key custody, rotation, compromise disclosure and evidence-preservation
   procedure is needed, including on business closure?
8. **Intent and approvals:** what do approval-only events prove? What consent,
   authority, capacity and disclosure records should accompany signatures and
   approvals, without conflating the two?
9. **Unsupported uses:** confirm the First Schedule distinctions and separate
   sector rules. Review the limited `general` / `will` declaration and proposed
   broader product policy for notarial acts and enduring powers of attorney.
   The current design does not classify document content or enforce every
   restriction. What additional warnings, attestation, escalation and
   remediation are required?
10. **External trust services:** would a specific certifying-authority or
    timestamping integration change the assessment? For a foreign issuer,
    establish §22 recognition/registration and the exact covered service.
    External services are not yet implemented.
11. **Retention and other duties:** approve defensible retention/deletion periods,
    privacy notices, access controls, incident duties and customer obligations.
    Do not assume evidence requirements override all privacy requirements.
12. **Claims and cross-border use:** provide permitted Hebrew/English wording
    for each reviewed use case and configuration, with express limits. Analyze
    foreign law only within the engagement's scope; do not treat EU status as
    automatic Israeli recognition or vice versa.
13. **Institutional records:** if relying on Evidence Ordinance §§35–36, what
    evidence establishes routine contemporaneous recording, reliable compilation
    and output, and regular reasonable security controls under §36(a)(3)(b)?
    Address §39ב's savings provision and §41ב's treatment of institutional-record
    output. Neither a log nor a security certification alone establishes all
    admissibility conditions. Preserve operational evidence, not just hashes.
14. **Case-specific authority:** review [Bizi Finance, 41866-12-23, 11 February
    2025, especially §45 and the disposition][bizi]. The decision addresses
    execution of non-negotiable or unnegotiated promissory notes between immediate
    parties. It does not find that Formy's email OTP or HMAC meets its conditions.
    Check subsequent appellate/procedural developments and relevance to the
    proposed uses; do not market one first-instance judgment as universal approval.
15. **Tax and regulated records:** distinguish an ordinary signed attachment
    from a regulated computerized accounting document, invoice or electronic
    Form 101. Identify current bookkeeping, Tax Authority and integration
    requirements before claiming those workflows are supported.
16. **Privacy and biometric data:** apply [Privacy Amendment 13][privacy-13] and
    current security regulations to the actual data, roles, purposes and scale.
    Salary/financial data can be specially sensitive; assess DPO, notification,
    security and processor/controller duties rather than assuming the same tier
    for every form. Determine the treatment of signature images and any proposed
    stroke-dynamics collection; lack of identified guidance is not a finding
    that the legal question is settled or that an image is exempt.

## 5. Close only against the reviewed implementation

Keep this review open until a named accountable owner has:

1. Received a dated written opinion identifying the law/regulations, use cases,
   reviewed release, conditions, exclusions and permitted claims.
2. Verified any required controls, disclosures, contracts and operational
   procedures in the actual deployment, including legacy compatibility.
3. Recorded material unresolved risks and accepted or prohibited use cases.
4. Updated the fact pack and public documentation to match that release.
5. Reviewed any proposed guard change separately, with narrowly scoped approved
   wording and regression checks. Do not delete general tripwires or exemptions
   merely because counsel approved one flow.

Engineering can improve evidence before legal review finishes, but legal advice
may require changes to implementation and operations, not just a different
sentence. Reopen sign-off when material flow, key, artifact, retention or legal
requirements change.

## Source record

Read on **2026-09-18**:

- [Official Amendment No. 3 (2018), Sefer HaHukim 2696, pp. 212–214][amendment].
  The actual gazette PDF was retrieved and its text examined.
- [Original Electronic Signature Law, Sefer HaHukim 1785 (2001)][original].
  Read with the amendment and consolidated copy, not as current law alone.
- [Knesset bill metadata][bill] confirms the amendment's title, publication
  date and gazette reference. The ordinary Knesset page returned a browser
  challenge; its public metadata endpoint and the gazette were accessible.
- [Consolidated Electronic Signature Law][consolidated] and
  [Legal Capacity and Guardianship Law][capacity]: statutory reproductions
  hosted by Nevo, not official government consolidations.
- [2026 Economic Plan Law][amendment-2026], §29, Sefer HaHukim **3510**,
  pp. 364–365: official gazette; 364 is a page number, not the gazette number.
- [2001 signature regulations][signature-regulations], regulations 8–9, and
  [Registrar background document, version 2, July 2019][registrar-guidance]:
  government-hosted PDFs retrieved and examined, following the upstream sources.
- [Bizi Finance judgment][bizi]: judgment text hosted by law.co.il, not an
  official court URL; retrieved and read with its limited subject matter.
  Later procedural history has not been verified.
- [Evidence Ordinance, §§35–36, 39ב and 41ב][evidence-ordinance]: non-government
  statutory reproduction, used to scope counsel's institutional-record review.
- [Official Privacy Amendment 13][privacy-13]: sensitive-data, biometric and
  scale-dependent DPO provisions checked; no operational privacy audit is claimed.
- [Official EU consolidated Regulation 910/2014, 2024-10-18 version][eidas]:
  Articles 25, 35 and 41–42, for the limited comparison above.
- [Official Israeli CA registry][registry]: access returned HTTP 403 in this
  review. Current registrations, §22 recognitions and any relevant registrar
  determinations remain **unverified**; do not infer their absence.

[amendment]: https://fs.knesset.gov.il/20/law/20_lsr_491449.pdf
[original]: https://fs.knesset.gov.il/15/law/15_lsr_300353.pdf
[bill]: https://knesset.gov.il/Odata/ParliamentInfo.svc/KNS_Bill?$filter=BillID%20eq%202064242&$format=json
[consolidated]: https://www.nevo.co.il/law_html/law00/72042.htm
[capacity]: https://www.nevo.co.il/law_html/law00/70325.htm
[eidas]: https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:02014R0910-20241018
[registry]: https://www.gov.il/he/pages/approving_authorities
[amendment-2026]: https://fs.knesset.gov.il/25/law/25_lsr_12224370.pdf
[signature-regulations]: https://www.gov.il/BlobFolder/generalpage/electronic_signature_law2/he/c4.pdf
[registrar-guidance]: https://www.gov.il/BlobFolder/generalpage/electronic_signature_about/he/Electronic%20signature%20background%20document.pdf
[bizi]: https://www.law.co.il/media/computer-law/bizi_finance.pdf
[evidence-ordinance]: https://he.wikisource.org/wiki/פקודת_הראיות
[privacy-13]: https://fs.knesset.gov.il/25/law/25_lsr_4810658.pdf
