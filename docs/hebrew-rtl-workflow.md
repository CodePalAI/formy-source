---
title: "Hebrew and mixed-language workflow acceptance"
description: "Reproduce the operator, recipient and output checks behind the Hebrew RTL feature page without treating a demo as a completed workflow."
---

# Hebrew and mixed-language workflow acceptance

The existing `/features/hebrew-rtl-forms` page is an evaluation guide, not an
end-to-end quality certificate. Its examples are fictional text, not screenshots
of submissions. It links to the existing
`/templates/client-inquiry-service-request-form-template`; it does not introduce
a fully bilingual template or an English/Arabic product mode.

## Evidence boundaries

- The page's component tests establish rendered content, metadata and selected
  template handoff. They do not establish a complete template catalog, successful
  publication, respondent completion, PDF typography or email delivery.
- The Hebrew catalog contains partial overrides for the selected template, but
  the committed local API catalog and page/field fallbacks do not supply its full
  structure. Confirm that your isolated runtime has the real complete template
  before testing a copy. Do not infer field types from localized labels or invent
  a structure to make the acceptance test pass.
- A template demo does not save or send a real inquiry. An owner preview, fake
  submission response, local email HTML or `dir="rtl"` attribute is not proof of
  an independent recipient workflow.
- Two independent recipient submissions and their downloaded PDFs remain a
  required gate before describing this workflow as verified. This gate has not
  been satisfied by the page/content change.

## Reproducible acceptance

Use an isolated worktree stack and synthetic accounts only. Verify the printed
UI/API URLs and sign in normally under browser automation. Never use a shared or
production database, customer data or real recipients.

1. Open the feature page anonymously at desktop and 360/390px widths. Check
   readable text, accessible links, no horizontal overflow, one H1 and the
   self-canonical URL. Check the selected-template CTA through registration and
   login. Authenticated/local actors go to creation; closed self-hosted
   registration goes to login.
2. Open the existing template preview. Confirm that its real field structure is
   available. Try fictional answers, and confirm the demo makes clear that no
   inquiry was submitted. Create an actual copy through the operator flow.
3. In the copy, inspect the available fields before configuring additional
   cases. Use a mixed label such as `שם הפרויקט / Project name`, a Hebrew name,
   `סטודיו Atlas 2`, `alpha@example.test`, and
   `פרויקט Atlas 2 — גרסה 3.5 (בדיקה)?`. Include `1,250.50 USD` in the description
   and select 15 September 2026 if a date field is present. Add phone, radio or
   checkbox fields only as explicit operator changes, not as claims about the
   original template.
4. Publish the copy. Open its actual public link in an independent recipient
   browser context. Test missing required data and malformed email, then correct
   them. Check labels, errors, radio/checkbox selection where configured, keyboard
   order, touch targets and page navigation. For phone fields, check local and
   international formats, including the leading plus sign.
5. Submit recipient A. Open a fresh context for recipient B, use
   `beta@example.test` and different fictional answers, and submit again. Confirm
   no A answer or signature appears in B's form and that the operator sees two
   separate records with matching answers.
6. Download the actual PDF for each submission through the product's download
   path. Open the downloaded files, not only their HTML model or editor preview.
   Inspect Hebrew glyphs, Latin punctuation, parentheses, numbers, currency,
   dates, wrapping, page breaks and clipping. Compare each file with its own
   record and confirm no cross-recipient content.
7. Save original screenshots of the operator, mobile recipient, visible error
   and each rendered downloaded PDF with the browser, viewport, date and result.
   Keep synthetic workflow artifacts private. A desktop Chromium result does
   not establish every browser or physical mobile device.
8. If email is needed, check it separately with an explicitly authorized
   controlled inbox. Local MIME/HTML rendering establishes only that rendering;
   fake callbacks and queued jobs do not prove provider delivery or inbox layout.
   Check the intended recipient and actual mobile email client.

Ordinary inquiries do not need signatures. If a distinct customer-approval job
does, test its signature screen separately with the customer as signer, two
independent instances and their actual downloaded outputs. Do not replace
customer approval with the operator's signature.

## Product and comparison constraints

Free has unlimited forms and ordinary unsigned responses, plus five signed
documents per calendar month. Other limits still apply. Hebrew alone is not a
paid feature or a reason to require signatures. Evaluate paid branding, team or
signing needs only when the job actually requires them.

Official sources reviewed on 2026-09-05:

> 2026-11-20 (lane H, batch H1c): these observations left `/features/hebrew-rtl-forms`. Fillout and Typeform are
> verdict 1 (their terms bar the use), and the reads are older than 10 October 2026, so they fail the record bar
> ([decision](seo/decision-log/2026-11-20-compare-h1c-out-of-lane-facts.md)). The table stays as the September
> research record; don't put its facts back on a page.

| Product | Documented observation | Primary source |
| --- | --- | --- |
| Fillout | Hebrew-inclusive RTL toggle under language settings; publish changes. | [Right to left forms](https://www.fillout.com/help/right-to-left-forms) |
| Typeform | Hebrew form defaults, helpers and errors; Hebrew/Arabic RTL. Operator platform languages are English and Spanish; question content needs separate translation. | [Change your form language](https://help.typeform.com/hc/en-us/articles/360050914231-Change-your-form-language) |
| Jotform | Documented CSS method for RTL, limited to basic elements and some widgets, with support for other elements. | [RTL alignment](https://www.jotform.com/help/how-to-align-your-forms-to-a-right-to-left-direction/) |
| Google Forms | Official Hebrew product page; no basis here for a blanket left-only claim. | [Hebrew product page](https://workspace.google.com/intl/he/products/forms/) |

These are documentation observations, not equivalent authenticated competitor
workflow tests. Do not turn them into PDF/email quality rankings or claim that
only Formy supports Hebrew.

## Failure handling and rollback

Record exact steps, field configuration, input and actual output for failures.
Do not infer a failure's cause from language or CSS direction alone. Keep product
defects with the owners of the relevant editor, input, privacy, PDF or delivery
surface instead of weakening their tests or changing unrelated algorithms.

The page correction has no migration or new catalog entry. Revert its focused
page/test/docs commit if needed; do not revert shared auth, input, PDF or
entitlement foundations. Keep any unresolved workflow limitation visible until
the corresponding real acceptance evidence is available.
