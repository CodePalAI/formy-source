---
title: "Configure and check a repeat rental signing workflow"
description: "Separate landlord and tenant actions, preserve free downloads, and check each tenancy record before operational use."
---

# Configure and check a repeat rental signing workflow

This is a manual configuration example, not a preconfigured rental bundle or
a claim that an entire property-management workflow is ready. Use it when the
actual landlord needs to complete and sign agreed terms, then the actual tenant
needs to review and sign those same details separately.

The free [rental-extension generator](https://formy.co.il/blog/rental-agreement-guide)
still offers Word, print-to-PDF, text copy and a blank PDF without registration.
It does not transfer entered details into an account, import a contract or send
signature requests. Keep that path for readers who only need a file.

## The extension addendum template

For a renewal, the [rental extension addendum template](https://formy.co.il/templates/rental-extension-addendum-form-template)
ships this landlord-first shape already: a required landlord signature, a
required tenant email field and no tenant signature field. Its clauses are the
generator's, and `test/unit/rental-guide-sign-bridge.test.ts` fails if the
shared clauses drift. The owner still adds the tenant step (step 4 below); a
template cannot carry a signing round, and without that step only the landlord
signs.

The guide links to it twice, with the ref in navigation state rather than the
URL: from the first screen (`blog_rental_guide_sign`, next to the blank Word and
PDF downloads) and after the generator (`blog_rental_guide_sign_after_tool`).
Both refs use the allowlisted `blog` family, so `/register` records them as
themselves. Measure them with `formy:creator-activation --by-signup-ref` and the
template's row in `formy:template-activation`.

## Configure your own copy

1. Copy the [rental template](https://formy.co.il/templates/rental-agreement-form-template)
   into your account. Review the complete agreement wording, not just the party
   names and rent. Adapt terms to the transaction before collecting signatures.
2. Keep a visible property address and add a required text field for a tenancy
   reference or period. Add a required email field for the tenant. Use a new
   reference for each tenancy or renewal.
3. **Only in the example where the landlord genuinely signs first**, make the
   landlord signature required in your copy. Remove the ordinary tenant signature
   field from the form the landlord fills. The public template is unchanged.
4. In signing-flow settings, enable routing and add a tenant step. Choose
   **sign**, not approve, acknowledge or CC. Assign its recipient from the tenant
   email field, select email delivery and save. Do not keep a previous tenant's
   address as a fixed recipient.
5. Have the actual landlord complete and sign the form. Have the actual tenant
   open the separate personal invitation, review the details and act for
   themselves. A submitted response or sent invitation is not a completed tenant
   signature. Check the routing status and each participant's decision.
6. Newly created forms include the PDF completion certificate by default;
   older and copied forms preserve their saved setting. Check PDF settings
   in your copy and inspect the actual final file after all required
   participants complete.

A property manager may prepare the form but must not impersonate either party.
Do not require a manager or landlord signature solely to make a PDF pipeline
work. A configuration where an unsigned preparer routes to all signers later is
a different workflow and needs independent evidence and final-PDF acceptance.
The landlord-first example does not establish that variant's readiness.

Attachments are optional and have separate feature, file-size and storage
limits. Remove the attachment field if you do not need it. If you add handover
photos or other documents, check access for the intended parties before using
the flow; their inclusion in a form is not proof of correct PDF presentation.

## Check a second tenancy, not a reused completed response

Start a new, clean form fill with another tenancy reference and a different
tenant email. Do not edit a completed response into the next agreement or
carry forward a completed signature, participant link or prior tenant data.
Use two independent browser contexts for the recipient checks.

In the owner submissions screen, search by the property address or tenancy
reference. Check the returned reference, party details and completed routing
status before downloading. Open each final Hebrew PDF and confirm that it
contains the intended tenancy details and both actual signatures, with no data
or signature from the other tenancy.

Retrieval is through ordinary submission records, not a native property or
tenancy database. Renewals, guarantor documents, handovers and reminders are
separate work: this example does not create or schedule them automatically.

If an invitation went to the wrong person, reassign only an undecided step.
Reassignment revokes the previous link and clears that recipient's recorded
code verification. A replacement email also clears the previous phone and
uses email delivery; a phone belonging to the former recipient must not
receive the new person's signing link or verification code.

## Free and paid usage

Free includes unlimited forms and unsigned responses, plus five signed documents
per calendar month. One document is one unit regardless of how many people sign;
two separate signed tenancy records are two units, not four.

Every additional participant after the original respondent counts toward the
plan's participant allowance, including approvers, acknowledgers and CC
recipients. Free permits three additional participants. The global API ceiling
of 20 still applies independently of plans without a plan-level cap.

Consider a paid plan only for actual document volume or required capabilities.
Do not assume that a landlord needs to pay, that unsigned intake needs a
signature, or that a reserved quota unit proves a counterparty has completed.

## Acceptance boundary

`RentalSigningRepeatJourneyTest.php` exercises the configuration endpoint,
original response, independent tenant consent and signature, two records,
owner listing, document metering and PDF payloads with certificate inclusion
off and on. Mail and the PDF transport/driver are fake: these tests do not
establish delivered email, real PDF rendering or a working browser journey.

The default PHP runner uses SQLite. Owner search uses PostgreSQL
`jsonb_each_text` and `ILIKE` in the deployed path, so a passing SQLite run does
not prove property/reference search. Before presenting this as a ready
operational workflow, run the following in an assigned isolated environment:

1. Configure the copy through the current editor and publish it. Confirm the
   guide's free downloads and the canonical template/solution links still work,
   including Hebrew/RTL on a narrow screen.
2. Complete two separate landlord/tenant journeys using synthetic data and a
   local mail sink. Confirm missing signatures/consent are rejected, and that
   tenant B cannot see tenancy A through their link.
3. Search for each property/reference against PostgreSQL and retrieve the
   correct completed record.
4. Open each real final Hebrew PDF, with certificate inclusion configured as
   intended. Check both signatures, text, current details and cross-tenancy
   isolation. If attachments are offered, check their permissions and output.

Do not replace a failed result with an owner-drawn tenant signature or a fixture
PDF. Keep any broader readiness claim gated until the actual journey passes.
The content correction can stand on its own without claiming that acceptance.

## Legal and product boundaries

This guide describes configuration, not legal suitability, enforceability or
certified signing. Obtain appropriate advice for the agreement and transaction.
The [Tel Aviv-Yafo recommended rental contract](https://www.tel-aviv.gov.il/Residents/Assets/Pages/Rent.aspx)
is one public primary resource; the municipality itself states that its
contract and explanations are not a substitute for legal advice. Its suggested
terms are not a universal rule or an endorsement of this Formy configuration.

Formy does not become a property-management system, CRM, automatic renewal
service or legal adviser through this setup.
