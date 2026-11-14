---
title: "Guarantor signing: configuration requirements and acceptance boundaries"
description: "Separate preparation from each guarantor's consent, preserve free sample text, and establish the evidence needed before operational use."
---

# Guarantor signing: configuration requirements

**This is not a ready guarantor workflow or a legally reviewed template.**
The [guarantor guide](https://formy.co.il/blog/rental-guarantor-guide)
provides a free sample to copy and explains what you must check if you want to
coordinate signatures. The configuration below is an acceptance target, not
evidence that the complete workflow has passed.

Your job may be to prepare tenancy-specific terms and collect each actual
guarantor's personal acceptance. That differs from collecting the tenant's
signature on a rental agreement. Naming the landlord and tenant in a guarantee
does not, by itself, establish which people must sign it. Determine the required
parties and wording with appropriate advice, not from the software's routing
order.

## Keep the free alternative

If you only need a file, copy the sample into a document editor, adapt it, then
save as Word or PDF or print it. Copying does not require a Formy account. The
guarantor guide does not supply a downloadable Word/PDF file or a generator.
Saving a file is not signing it or reviewing its legal suitability.

The separate [rental guide](https://formy.co.il/blog/rental-agreement-guide)
retains its existing free rental-extension tools and downloads. Those tools
do not import a guarantee into your account or send it for signature.
The [rental template](https://formy.co.il/templates/rental-agreement-form-template)
is a starting point for a rental form, not a configured guarantor document.

## Define the actual roles

For a case that genuinely needs two guarantors, the candidate configuration is:

| Actor | Action | Additional roles |
| --- | --- | --- |
| Preparer | Submit the complete agreed content and correct recipient addresses without a signature, unless genuinely required to sign | 0 |
| Guarantor A | Personal `sign` action, email delivery, assigned from their required email field | 1 |
| Guarantor B | Separate personal `sign` action, assigned from their own required email field | 1 |
| Other party | Add only an action the actual job requires | 1 per configured role |

Use the existing signing-flow editor to configure these roles. Ordinary
signature fields on the original form do not assign actions to different
people. `approve`, `acknowledge` and `cc` do not stand in for a required
signature. For the smallest sequential example, A has routing order 1 and B
has routing order 2.

The preparer must not draw anyone else's signature. Do not add a landlord,
manager or other original signer merely to make a PDF render. A genuinely
original-signing guarantor is a different configuration; passing that case
does not prove the unsigned-preparer case.

Use fresh recipient values for each new tenancy, not a fixed email left from
the previous guarantee. Avoid unnecessary identity scans, financial documents
and other sensitive attachments. File upload has separate feature and storage
limits and is not required for the basic acceptance target.

## Gates before operational use

The current correction does not establish complete downstream document
visibility or a correct downstream-only signed PDF. Do not describe the
workflow as ready until all of these gates pass in an assigned isolated
environment with synthetic data.

1. **Actual configuration.** Create and publish the form through the current
   editor. Include a tenancy reference, property/period, complete reviewed
   wording and each required guarantor's email. Keep the preparer unsigned in
   this scenario.
2. **Complete document review.** Open each personal invitation and compare
   the displayed content with the complete intended guarantee and referenced
   tenancy terms. A title, names, address and amount alone are not enough.
   Do not assume descriptive or non-answer text blocks appear in the
   recipient snapshot. Stop if material wording is missing; do not silently
   replace it or count a successful API response as review.
3. **Independent actions and mail.** Use separate guest browser contexts for
   A and B and a real local mail sink. Open the delivered invitations, not
   fabricated links. Check sequence, personal consent and required signatures.
   Missing consent/signatures must be rejected. A sent invitation, an owner
   test or one participant's action does not complete the other participant.
4. **Optional mailbox code.** If you enable per-role email OTP, deliver and
   enter the actual local code and reject wrong or unverified attempts. This
   demonstrates access to the mailbox, not civil identity, authority,
   financial capacity or legal certification.
5. **Actual Hebrew PDF.** Signature-certificate inclusion is off by default.
   Exercise it both off and explicitly on. After all required actions finish,
   download through the normal owner path and inspect the real file for the
   intended content, readable Hebrew/RTL, correct reference and the signatures
   and evidence expected for that setting. PDF magic bytes, a fake driver or
   an HTTP render payload are not sufficient. Missing downstream evidence
   must not be hidden by adding an unnecessary original signature.
6. **Two independent records.** Start another clean fill with a different
   reference, tenancy details and guarantor emails/signatures. Do not turn a
   completed response into a renewal. Check each personal link and final PDF
   for absence of the other tenancy's data, signatures and active actions.
7. **PostgreSQL retrieval and state.** In the owner submissions UI, search
   each reference/property against the isolated PostgreSQL database and open
   the intended completed record. An unfiltered listing or SQLite test is not
   this check. Also check partial completion, decline and expired, cancelled
   or superseded links; none may appear as every required party having signed.

Use only the assigned UI/API URLs, local mail and the real local PDF pipeline.
Do not use a shared stack, production records, external messaging providers
or payment accounts for acceptance.

## Free and paid usage

Free includes unlimited forms and unsigned responses plus five signed
documents per calendar month. One document counts once regardless of signer
count. Two separate guarantees count as two documents, not as the number of
people who signed them. Reserving a quota unit does not prove completion.

Additional-role limits are independent of document usage. The effective
limits are 3, 5, 10, 20 and 20 for Free, Lite, Basic, Pro and Unlimited:
the last two have no plan-level cap, but the server accepts at most 20 roles.
The original respondent is outside this count. Signers, approvers,
acknowledgers and CC recipients all count as additional roles.

Two guarantor roles fit within Free's three-role allowance. Adding both a
landlord role and a tenant role makes four additional roles and does not fit
Free. Do not add these roles unless the job needs them, or assume a paid plan
is necessary merely because the user manages a property. Consider payment
only for actual volume or capabilities that the user needs.

## Legal and product boundaries

This guide does not establish enforceability, a statutory security cap,
guarantor classification, filing eligibility, certified signing or identity
certification. It does not create a bundle of rental agreement, appendix and
guarantee, import a prepared file, or automate renewals.

The article no longer applies one numerical cap to all securities or implies
that every private residential guarantor has the protections of an
individual guarantor. This is a conservative correction of overbroad
wording, not a replacement legal interpretation. The sample itself remains
general and requires transaction-specific review.

Public references checked on September 5, 2026:

- [Tel Aviv-Yafo recommended rental contract](https://www.tel-aviv.gov.il/Residents/Assets/Pages/Rent.aspx):
  an official municipal advisory resource whose page explicitly disclaims
  legal advice. Its suggested terms are not universal requirements or an
  endorsement of this configuration.
- [Kol Zchut: limits on rental security amounts](https://www.kolzchut.org.il/he/הגבלת_סכום_הערובה_שמותר_לדרוש_משוכר_דירה):
  a secondary rights explainer distinguishing types and conditions of
  securities, not an official consolidated statute or legal sign-off.
- [Kol Zchut: definitions of securities and guarantors](https://www.kolzchut.org.il/he/הגדרת_ערובה_(ערבות)):
  a secondary explanation of classifications and creditor-related
  conditions. Do not infer a person's legal protections merely from their
  being an individual.

## What the regression coverage establishes

`client/test/unit/guarantor-commercial-workflow.test.ts` checks the bounded
article contract: free copying, existing destinations/referral, no ready
bundle/import claim, separate roles, conservative legal wording, actual
acceptance gates and honest Free usage.

It does not exercise editor configuration, delivered email, participant
completion, PostgreSQL search or actual PDF rendering. Those remain the
separate acceptance gates above. Do not infer workflow readiness or revenue
uplift from a passing content test.
