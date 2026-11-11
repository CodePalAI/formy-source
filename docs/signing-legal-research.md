---
title: "Israeli electronic-signature research"
description: "Source notes and open legal questions, reconciled with the signing sign-off runbook."
---

# Israeli e-signature law: research findings

**Researched 18 September 2026; reconciled 19 September 2026. Not a legal
opinion.** Read with [`signing-legal-signoff.md`](./signing-legal-signoff.md).
This note preserves upstream sources while withdrawing conclusions that
outran them. Primary legal text, vendor commentary, unverified leads and
implementation reports are not interchangeable. Neither document overrides
the other merely by claiming to be newer. Counsel sign-off remains open.

---

## 1. The headline

**Adequacy and attribution are separate questions.** Amendment No. 3 (2018)
allows an ordinary electronic signature to satisfy a statutory signature
requirement only when it fulfils that requirement's purposes with sufficient
certainty in the circumstances, subject to §2(b). It does not guarantee
validity for every customer document or waive other legal formalities.

**The attribution burden is fact-specific.** Section 3א concerns a party to the
particular contract with an advantage in designing the signing method, when
that party relies on its contractual counterparty's signature. The role is not
automatically the customer, nor the software vendor merely because it designed
the product. Evidence records may help discharge an applicable burden; neither
a Formy bundle nor email OTP guarantees the result or excludes other evidence.

Formy's separate contractual, privacy and other duties remain relevant.

---

## 2. Statute: current consolidated position

Non-government consolidated reproductions:
[Nevo](https://www.nevo.co.il/law_html/law00/72042.htm), labelled current to
2026-04-02 when checked, and
[Wikisource](https://he.wikisource.org/wiki/חוק_חתימה_אלקטרונית).
Original law: [15_lsr_300353.pdf](https://fs.knesset.gov.il/15/law/15_lsr_300353.pdf).
Amendment 3: [20_lsr_491449.pdf](https://fs.knesset.gov.il/20/law/20_lsr_491449.pdf)
(ס״ח התשע״ח 2696, 28.2.2018, p. 212).

### 2.1 Section 2 — the liberalisation

> **2(א)** נדרשה לפי חיקוק חתימתו של אדם על מסמך, ניתן לקיים דרישה זו לגבי
> מסמך שהוא מסר אלקטרוני, באמצעות אחת מאלה: (1) חתימה אלקטרונית מאושרת;
> (2) **חתימה אלקטרונית אחרת, ובלבד שמתקיימות, ברמת ודאות מספקת בנסיבות
> העניין, התכליות לדרישת החתימה בהתאם לאותו חיקוק.**

*"Where an enactment requires a person's signature on a document, that
requirement may be satisfied for an electronic message by … (2) another
electronic signature, provided that the purposes of the signature requirement
under that enactment are fulfilled to a sufficient level of certainty in the
circumstances."*

The pre-2018 text permitted **only** the certified tier. Amendment 3 inverted
the default, from a whitelist to a functional-equivalence test.

The Registrar's own guidance sets out how the test is applied — a three-step
analysis: identify the purposes of the signature requirement in the specific
enactment, determine the certainty level by risk analysis, then match the
signature type to it. It expressly permits *splitting* the purposes, e.g.
in-person identity checking combined with electronic integrity assurance.
Source: *מסמך רקע על חתימה אלקטרונית*, גרסה 2, יולי 2019, §5.2
([gov.il PDF](https://www.gov.il/BlobFolder/generalpage/electronic_signature_about/he/Electronic%20signature%20background%20document.pdf)).

The same document, footnote 24, defines the outer boundary of what counts as an
electronic signature at all:

> החל בהקלדה של שם החותם בתחתית מסמך WORD או בסימון תיבת "אני מאשר" על גבי
> טופס מקוון, עבור לחתימה גרפית על גבי פד דיגיטלי, או בחתימה גרפית סרוקה
> וכלה בחתימה באמצעות "כרטיס חכם".

A drawn image or typed name can fall within the broad electronic-signature
definition. That does not establish compliance with §2 in every transaction.

### 2.2 Section 3 — what each tier actually buys

> **3(א)** לא תישלל קבילותה של חתימה רק בשל היותה חתימה אלקטרונית.
> **3(ב)** מסר אלקטרוני החתום בחתימה אלקטרונית מאובטחת … ראיה לכאורה לכך –
> (1) שהמסר לא שונה לאחר מועד החתימה; (2) שהמסר נחתם באמצעי החתימה המזוהה
> על ידי האמצעי לאימות החתימה…; **(3) לעניין מסר אלקטרוני החתום בחתימה
> אלקטרונית מאושרת – גם לכך שהמסר האלקטרוני נחתם על ידי בעל אמצעי החתימה.**

**This is the finding that most changes our position.** Amendment 3 *removed*
attribution-to-the-holder from the secure tier and reserved it for the top
tier. So:

| Tier | What the presumption covers |
| --- | --- |
| חתימה אלקטרונית | Electronic form alone does not justify exclusion under §3(a); this is not a blanket admissibility or attribution guarantee. |
| חתימה אלקטרונית מאובטחת | Content unchanged since signing; signed **by the identified signing means**. **Not** that the owner of that means signed. |
| חתימה אלקטרונית מאושרת | The above **plus prima facie evidence** that the holder of the signing means signed; not an irrebuttable conclusion. |

Confirmed in secondary analysis: *"חתימה אלקטרונית מאובטחת אינה מהווה עוד
ראיה לכאורה שהחתימה נעשתה על ידי בעליה"* — Reinhold Cohn,
[חתימה אלקטרונית בישראל](https://www.rcip.co.il/he/articles/חתימה-אלקטרונית-בישראל/),
citing ה״ח הממשלה תשע״ח 1192 at 300.

The secure tier's statutory propositions are not equivalent to a provider's
HMAC verification result. Section 3(b)(2) concerns identified signing means,
including its qualification concerning an attached electronic certificate.
The additional statutory holder-attribution proposition is reserved to the
certified tier; factual attribution can still be established through other
evidence at a lower tier. A server seal can support integrity, origin and chain
of custody without itself proving the counterparty's identity or consent.
Formy does not claim either higher tier.

### 2.3 Section 3א — the burden-shifting rule

> **3א(א)** גורם מעצב המבקש להסתמך על חתימה של צד לחוזה עמו על מסר אלקטרוני …
> **עליו הנטל להוכיח כי אותו צד חתם**; … "גורם מעצב" – צד לחוזה שיש לו עדיפות
> בעיצוב אופן החתימה האלקטרונית…
> **3א(ב)** הוראות סעיף זה יחולו **על אף האמור בכל חוזה**.
> **3א(ג)** לא יחולו לעניין מסר אלקטרוני שנחתם בחתימה אלקטרונית מאושרת.

Three bounded conclusions follow:

1. Identify the **party to the particular contract** with the design advantage.
   Assess the actual arrangement; do not assume a customer or vendor always
   satisfies the definition.
2. 3א(ב) makes it **mandatory law** — a term in their contract reversing it is
   ineffective. Selling "put it in your terms" as a mitigation is wrong.
3. 3א(ג) disapplies it **only** at the top tier. Reaching the middle tier does
   not lift the burden.

The provision does not decide all platform liability or the enforceability of
unrelated liability waivers. Evidence preservation is useful, but no single
control guarantees that a party will prove signing.

### 2.4 Section 6 repealed

The former §6, which deemed a printout of a securely-signed message to be an
original rather than a copy, was repealed by Amendment 3 together with the
Second Schedule. Do not rely on the repealed provision for an “original”
claim; consider the Evidence Ordinance (§6 below) and applicable other law.

---

## 3. First Schedule: signature substitution, not every formality

תוספת ראשונה (תיקון: תשע״ח), in full:

**Part A — certified tier required when substituting an electronic signature:**

1. צוואה לפי ס׳ 20 או 22 לחוק הירושה (attested will / will before an authority)
2. זיכרון דברים על צוואה בעל פה לפי ס׳ 23(ב)

**Part B — the statutory signature requirement cannot be met electronically:**

1. צוואה בכתב יד לפי ס׳ 19 לחוק הירושה

These are the First Schedule entries in the reviewed text, not an exhaustive
list of restrictions under every law. The pre-2018 Schedule was broader
([olaw.org.il PDF](https://www.olaw.org.il/takanot/takanot-7901.pdf)); Amendment
3 cut it back to wills. The Minister may amend it by order with the approval of
the Knesset Science & Technology Committee (s.2(ג)), so it is worth re-checking
before relying on it for a particular use.

### 3.1 Correction to the runbook's exclusion list

Earlier versions listed notarial acts and ייפוי כוח מתמשך as First Schedule
exclusions. The schedule does not mention them. Their separate legal regimes
require specialist review, including execution, professional, presence and
filing requirements. Enduring powers of attorney do not invariably require
notarial authentication; see the
[Legal Capacity and Guardianship Law, §§32יד–32טו](https://www.nevo.co.il/law_html/law00/70325.htm).
No blanket ban on every form of electronic execution is inferred here.

These distinctions do not make Formy suitable for wills or dispense with
witnessing, capacity and other formalities. The current remediation's declared
`general` / `will` category is a limited product-policy guard, not a content
detector or enforcement of every statutory restriction.

---

## 4. Regulations, and a route nobody costed

תקנות חתימה אלקטרונית (חתימה אלקטרונית מאובטחת, מערכות חומרה ותוכנה ובדיקת
בקשות), התשס״ב–2001 —
[gov.il PDF](https://www.gov.il/BlobFolder/generalpage/electronic_signature_law2/he/c4.pdf).

**תקנה 8** sets conditions for a secure-tier presumption, including technical
standards and an alternative based on regulation 9 approval. Read the precise
conditions together; do not treat a password alone as establishing that tier.
Historic thresholds are not a recommended contemporary security design.
Formy's default `NullSealProvider` establishes the absence of the contemplated
external seal, not a complete legal analysis of every signing method.

**תקנה 9 supplies an administrative route worth assessing.** Anyone
may apply in writing to the רשם for a determination either that a technology
meets תקנה 8(1), **or that a technology produces a presumed-secure signature
even though it does not meet תקנה 8(1)**. Approvals are published in רשומות and
the Registrar keeps a public list (תקנה 9(ב)).

Counsel should assess the current process, required technical evidence, costs
and practical value. No Formy approval or guaranteed route for this particular
architecture is established. A secure-tier determination would not itself
disapply §3א.

On sole control, the Registrar's guidance (§3.2) is explicitly friendly to
server-held keys: storing a signing key on a secure server does not by itself
defeat sole control, provided the server uniquely identifies the user and
blocks administrator access to the personal signing means. A cloud product is
not structurally excluded from the middle tier.

**Registered certification authorities:** ComSign (registered 13.2.2003) and
Personal ID (7.7.2011), per the Registrar's report under reg. 61
([mada20-1.pdf](https://m.knesset.gov.il/Activity/committees/Science/ReportsToCommittee/mada20-1.pdf)).
The [current registry](https://www.gov.il/he/pages/approving_authorities) could
not be retrieved. These historical registrations are not a verified current
or exhaustive list.

The earlier research also identified a **draft-amendment lead** at
[tazkirim.gov.il](https://www.tazkirim.gov.il/s/legislativeworkactivity/a133Y00000K4O6uQAF),
whose current status and effect need verification. Do not treat a draft as law.

---

## 5. Distinguish the 2018 reform from other amendments

The claim that a 2024 amendment changed the relevant tier/attribution tests was
not substantiated. Failed retrieval does not prove that no amendment of any
kind exists. The reform examined for §§2, 3 and 3א is Amendment No. 3 of 2018.

There **is** a 2026 amendment — חוק התוכנית הכלכלית לשנת התקציב 2026,
ס״ח 3510, §29, pp. 364–365
([PDF](https://fs.knesset.gov.il/25/law/25_lsr_12224370.pdf)).
It broadens permitted guarantor sources in §§1, 11 and 24; it does not amend
the tests in §§2, 3 or 3א. Apply its commencement provisions separately rather
than treating the entire consolidated law as unchanged since 2018.

---

## 6. Evidence Ordinance: our logs are not automatically admissible

[פקודת הראיות](https://he.wikisource.org/wiki/פקודת_הראיות):

- **s.35** — *"רשומה מוסדית"* covers a record made by an institution in its
  ordinary course, and *"מוסד"* expressly includes a **business** and anyone
  supplying a service to the public. Whether particular logs satisfy the
  definition and admission requirements needs a factual foundation.
- **s.36(א)** — admissible to prove the truth of its contents only if the
  institution records routinely and contemporaneously, the compilation method
  evidences truthfulness, and, for a printout, **(ב) "המוסד נוקט, באורח סדיר,
  אמצעי הגנה סבירים מפני חדירה לחומר מחשב ומפני שיבוש בעבודת המחשב."**
- **s.41ב** — an institutional-record printout is treated as an original, not a
  copy.

For the institutional-record route, §36(a)(3)(b) requires evidence of regular
reasonable protection against intrusion and disruption, alongside the other
conditions. Section 39ב preserves other admissibility routes and limitations.
Document the actual recording, output and security practices; neither an
ISO/SOC narrative nor a hash alone satisfies all evidentiary or privacy duties.

---

## 7. Case law

**רער״צ 41866-12-23 ביזי פיננסים בע״מ נ׳ לשכת הוצל״פ** (שלום פ״ת, השופטת
לימור חלד-רון) —
[judgment PDF](https://www.law.co.il/media/computer-law/bizi_finance.pdf).
A first-instance judgment dated 11 February 2025; its text is hosted by
law.co.il rather than an official court site. Later procedural history has
not been verified:

- s.2 applies to פקודת השטרות; a promissory note may be signed electronically.
- *"אין הבדל בין ההיבט האישי של החותם באופן פיזי … לבין החותם בעצמו באופן
  גרפי על מסך מחשב באמצעות חתימה אלקטרונית."*
- Conditions: the technology must enable **זיהוי חד-ערכי** and **היעדר אפשרות
  לשנות את קובץ המקור**, with a traceable digital trail.
- The relevant holding concerns non-negotiable or unnegotiated promissory notes
  between immediate parties. It does not resolve every digital negotiable
  instrument or every signing technology.
- The court criticised *"חוסר הבהירות הטמון בסעיף 2 לחוק חתימה אלקטרונית"* and
  called for comprehensive legislation.

Do not equate those conditions with “HMAC plus OTP.” Same-mailbox OTP supplies
evidence of mailbox access, not necessarily unique human identification.
A hash chain does not prevent all replacement or establish the bytes displayed
to the signer. Counsel must apply the judgment to the actual flow, artifact,
trust model and transaction; it makes no finding about Formy.

**ת״א (שלום י-ם) 27082-04-12 שמעון נ׳ פרטנר תקשורת** (נבו, 19.11.2014) — a
the earlier research attributed to it the passage
*"חסרת כל ערך משפטי ואינה מלמדת על הסכמה למסמך"* concerning a signature pad
without the document. The full judgment and context were not independently
verified in this reconciliation. Preserve as a counsel research lead, not a
finding that Formy's display or snapshots necessarily satisfy the case.

**ע״א 3601/96 בראשי נ׳ עיזבון בראשי**, פ״ד נב(2) 582, 599 — *"חתימתו של מתקשר
מהווה בדרך-כלל אינדיקציה מכרעת לגמירת-דעת מצדו"*. This quotation is retained
from the earlier research as a lead for counsel; its full context was not
independently checked here. Do not convert it into a guarantee of intent.

Israeli case law here is under-sampled: Nevo, Psakdin and Takdin are paywalled,
so there are likely further first-instance judgments on signature pads and
click-wrap that we have not seen.

---

## 8. Adjacent obligations

These are counsel-review topics, not a completed compliance audit. Determine
the applicable roles, data, scale, exemptions and current regulations rather
than assigning duties from a form's name alone.

### 8.1 Privacy — Amendment 13, in force 14 August 2025

חוק הגנת הפרטיות (תיקון מס׳ 13), התשפ״ד–2024, ס״ח 3287
([PDF](https://fs.knesset.gov.il/25/law/25_lsr_4810658.pdf)), commencing one
year after publication.

- **מחזיק** is defined as *"גורם חיצוני לבעל השליטה במאגר המידע המעבד בעבורו
  מידע"*. Assess Formy's role for each processing purpose; do not assume all
  platform processing has the same role.
- *"מידע בעל רגישות מיוחדת"* now expressly includes **(10) נתוני שכר של אדם
  ועל פעילותו הפיננסית**. Those data may occur in Form 101, HR, loan and lease
  flows. Determine the applicable database security requirements from the
  actual processing and current rules, not a blanket workflow classification.
- **DPO** duties under §17ב1(a)(3)–(4) include qualifying main activities
  involving significant-scale sensitive-data processing or regular systematic
  monitoring. Assess the full conditions, rather than scale alone.
- s.8א(ב)(1): a non-registrable database holding sensitive data on **more than
  100,000 people** requires notification to the Authority within 30 days,
  including the database definitions document.
- Penalties depend on the particular violation and applicable statutory
  calculation. Do not quote one per-person formula as the universal exposure.

**Open question for this review:** whether a stored signature image
is a *מזהה ביומטרי* under s.3(4), defined as a *"מאפיין אנושי, פיזיולוגי או
**התנהגותי**, ייחודי, הניתן למדידה ממוחשבת"* that is used or intended for
computerised identification. No relevant guidance or case law was established
by this review. That does not prove the law is unresolved or that static images
are exempt. Ask counsel about the capture, intended use and processing,
including any proposed stroke-dynamics or automated-matching features.

The earlier implementation review described a normalized flattened PNG
(`client/lib/forms/normalize-signature.js`), not stroke-dynamics capture.
Reconfirm the actual capture/storage behavior before relying on it. Avoid
adding more invasive collection without a necessity and legal assessment;
less collection is not by itself a legal classification.

### 8.2 Security regulations

תקנות הגנת הפרטיות (אבטחת מידע), התשע״ז–2017
([PDF](https://www.olaw.org.il/takanot/takanot-7809.pdf)). Ask counsel to map the
applicable security level to access logging (reg. 10), risk assessments/testing
(reg. 5), remote access (reg. 9), audits (reg. 16), outsourcing (reg. 15) and
incident reporting (reg. 11). The requirements and frequencies are not uniform
across levels. No independent security audit or satisfaction of these duties is
established by this note.

### 8.3 Tax bookkeeping — where the middle tier is genuinely required

הוראות מס הכנסה (ניהול פנקסי חשבונות), התשל״ג–1973 defines *"מסמך ממוחשב"* as
one that is created, sent, received, displayed and stored electronically **and**
*"חתום בחתימה אלקטרונית מאושרת או בחתימה אלקטרונית מאובטחת, של עורך התיעוד"*.
s.18ב additionally requires prior registered-mail notice to the assessing
officer and the recipient's prior consent, retained in the books.

Confirm the quoted definition, current procedural requirements and their scope
against the operative rules. Distinguish a regulated computerized accounting
document from an ordinary attachment or contract, including in the
**Morning / חשבונית ירוקה** integration. Neither a blanket compliance claim nor
a blanket exemption for HR/contracts follows from the integration's name.

Other sector leads requiring separate verification include VAT returns (חוק
ההתייעלות הכלכלית התשס״ט–2009), securities reporting (תקנות ניירות ערך (חתימה
ודיווח אלקטרוני), התשס״ג–2003), and electronic prescriptions. The prescription
rules are worth watching as a pattern: a
[July 2026 draft](https://www.law.co.il/legislation/2026/07/25/physicians-regulations-draft-prescription-issuance-amendment/)
was described as proposing *"אמצעי חתימה אחר שאישר המנהל"* and system-level
integrity controls. Its status and scope remain unverified here; a draft is not
evidence that regulations generally favor Formy's architecture.

### 8.4 Accessibility

תקנות שוויון זכויות לאנשים עם מוגבלות (התאמות נגישות לשירות), התשע״ג–2013,
reg. 35א and ת״י 5568 are relevant leads for internet service forms. Confirm
scope, applicable standards, exceptions and remedies with counsel. Do not treat
a notice/cure provision as blanket immunity from accessibility duties, or assume
that exemptions always apply to the customer and never to the platform.

---

## 9. EU comparison

[Reg. (EU) 910/2014](https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:02014R0910-20241018)
gives the EU's top signature tier handwritten-signature equivalence under
Article 25(2). Articles 35 and 41–42 distinguish seals and timestamps. These EU
effects are not interchangeable with Israeli §§2–4 and do not establish
Formy's compliance with either regime.

Israeli **§22 expressly permits recognition and registration of a foreign
certifying authority**, with corresponding treatment of its approved
certificates. A foreign certificate or EU label is not automatically recognized,
but the route is not categorically unavailable. This review did not verify
current recognitions or establish an exhaustive conclusion about international
agreements. Check the issuer, registration, exact service and applicable law.

---

## 10. Historical implementation gaps and remediation boundaries

The earlier list described a pre-remediation baseline, not current production
and not a substantiated ranking of litigation outcomes. The
[runbook](./signing-legal-signoff.md) records work reported underway, validation
requirements and key-rollout constraints. Do not overwrite legacy evidence or
retroactively apply new assurances to it.

| Area | Baseline limitation | Remediation boundary |
| --- | --- | --- |
| Content and PDF | A legacy answer-data hash does not bind exact PDF bytes or record the screen seen. | New evidence HMAC, frozen snapshots and separate PDF digests need validation. Legacy captures and explicitly labelled reconstructions do not gain authenticated signing-time provenance retroactively. |
| Email verification | Same-mailbox OTP records mailbox access, not conclusive personal identification. | Email-code verification is optional and off by default on new forms and steps. Owners can enable it; AI changes it only on explicit request. Existing configured choices and in-flight snapshots remain unchanged. Neither the default nor an opt-in establishes that §3א is discharged. |
| Unsupported uses | The legal distinctions in §3 cannot be enforced merely by inferring content from a form. | A `general` / `will` declaration guard is not a content detector or a complete restriction policy. |
| Evidence keys | Historical evidence may use an `APP_KEY`-derived secret. | Dedicated new-write keys and historical read keys need fail-closed configuration, retention, compatibility and rotation tests. |
| External trust services | Third-party RFC-3161 timestamping and a certifying-authority integration remain unimplemented. | A checksum manifest, completion report or dedicated HMAC key does not supply either service or independent authenticity. |

Additional limits:

- Do not add stroke-dynamics collection without the §8.1 assessment.
- Formy makes no higher-tier claim; a provider interface is not a live trust
  service.
- An age-based purge exemption in
  `api/app/Service/Forms/SubmissionRetentionExemptions.php` does not guarantee
  seven-year availability through every deletion, closure, backup or key-loss
  scenario. Test retention and legal holds against privacy duties.

---

## 11. What could not be verified

State these to counsel; an omission found later discounts everything else.

1. **Current registry of certification authorities.** The gov.il registry is an
   Angular SPA behind Cloudflare. The two names in §4 come from a report that is
   several years old.
2. **Form 101 electronic signing requirements.** The deduction regulations
   and Tax Authority procedures must be checked for the particular service.
   Evidence about a government payroll officer's certificate does not establish
   an employee-signature requirement or Formy's approval.
3. **Explanatory notes to Amendment 3** (ה״ח הממשלה תשע״ח 1192, pp. 296–300),
   remain a separate interpretive source to examine, not a substitute for enacted
   wording. The enacted text and Registrar guidance were checked directly.
4. **Whether a signature image is a biometric identifier** under Amendment 13
   (§8.1). Not resolved by this review; no claim of exhaustive legal research.
5. **Whether the 2017 security regulations' schedules were formally amended** to
   Amendment 13 vocabulary, or whether the Law's new Third Schedule now controls.
6. **Whether s.2 reaches a pure *writing* requirement** such as חוק המקרקעין
   s.8, which demands a document in writing rather than a signature. Assess the
   full lease provisions and exceptions in §79 rather than treating all leases
   of five years or less as unconditionally exempt.
