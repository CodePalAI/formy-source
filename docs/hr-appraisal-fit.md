---
title: "Appraisal and employee feedback fit"
description: "Distinguish unsigned discussion notes from confidential review cycles and check actual record access before collecting employee information."
---

# Appraisal and employee feedback fit

Use the [appraisal template](https://formy.co.il/templates/employee-performance-appraisal-form-template) to prepare a manager's discussion notes about a particular employee. Use the [employee feedback template](https://formy.co.il/templates/employee-feedback-and-satisfaction-survey-template) to ask employees about their experience of the workplace. These are different purposes.

Ordinary notes and feedback can remain unsigned. Free includes unlimited forms and unsigned submissions. Do not add a signature or a paid capability merely because the form concerns employees. Respondents do not need a workspace seat just to answer.

## Know the limits

An appraisal form is not an HRIS or a performance-cycle system. Selecting the existing "360 feedback round" option labels a response; it does not select peers, collect a set of reviews, run calibration or release manager feedback to an employee in stages. A uniform rating scale does not guarantee objectivity, reduced bias or fair employment decisions.

A notification, acknowledgement, copy or generated PDF does not prove that a review conversation happened or that an employee agreed with its contents. A document requiring a legal signature is a separate need, not the default for feedback.

Formy organizes submissions by form and access by workspace membership. Membership, including readonly membership, is not automatic least-privilege access to one manager's employees. Readonly limits editing; it does not establish employee-record confidentiality. Paying for seats does not create that separation.

**Do not run a confidential appraisal workflow unless its required access boundaries and organizational permissions are established.** If you require controls or review stages that are not available, retain an appropriate existing process or evaluate a dedicated HR/review system. No real employee pilot or confidential-workflow validation is established by this guidance.

## Do not promise anonymity from optional fields

The feedback template includes employee name, employee number, department and role labels. Optional identifying fields can still identify respondents who fill them in.

Before collecting feedback without identifiers, review the configured fields, hidden or prefilled values, personalized links, enabled IP tracking, submission times, free-text comments and exported results. Removing a name alone is insufficient, especially in small groups. Do not assume automatic small-group suppression or promise higher candor or response rates.

If you use eNPS or ESI, configure the necessary questions, scales and calculation separately. The satisfaction fields do not by themselves implement those metrics.

## Establish permission and purpose

Before collecting employee information, obtain the responsible organization's authorization and define the purpose of each field. Explain who receives the information and how it will be used, retained and deleted. Review employee access or correction needs, notification recipients, integrations and exported copies with the responsible organizational, privacy or legal professional.

Do not infer employment consent or legal compliance from a checkbox, signature, timestamp or PDF. Use fictional records while evaluating fit; do not collect actual employee assessments for a demonstration.

## Check two managers and two employees

The following are acceptance requirements, **not reported test results**. Use separate sessions for Manager A, Manager B, Employee A and Employee B, with fictional data. Define the permitted readers of each record before checking access.

| Surface | Required observation when manager-specific confidentiality is needed |
| --- | --- |
| List, search, detail and summaries | Manager A cannot read Employee B's record, and Manager B cannot read Employee A's. Repeat with readonly membership. Shared-workspace access to both records fails this requirement. |
| Direct API requests and record IDs | Unauthorized readers receive no other employee's answers. Hiding a row or button is not sufficient. |
| CSV, PDF and file links | Downloads contain only the permitted records. Review who can create, receive or reuse links and exported copies. |
| Respondent sessions | Each employee starts a fresh submission without the other's values, attachments or edit link. Answering must not require workspace membership. |
| Employee access and review stages | Each employee sees only what the agreed process permits. If private drafts or staged release are required but unavailable, stop rather than substitute a signature flow. |
| Notifications and integrations | Only the intended recipients receive data. In a synthetic evaluation, use local captured messages rather than real external delivery. |
| Removal and retained artifacts | Check access after membership removal, link expiry and previously exported copies. Revoking dashboard access does not recall a downloaded file. |
| Repeat use | New A/B records do not overwrite or carry data from prior evaluations. Independent submissions do not prove cycle orchestration. |

If a required boundary fails, do not proceed with that confidential workflow. Keep the free template available for a compatible use instead of treating a passing owner-only demonstration as evidence of privacy, customer demand or a paid need.

## Further reading

Primary product documentation, accessed September 5, 2026:

- [Lattice performance reviews](https://lattice.com/platform/performance/reviews) describes review-cycle workflows and personalized permissions, beyond a standalone form.
- [Microsoft Forms collaboration](https://support.microsoft.com/en-us/forms/share-a-form-or-quiz-to-collaborate) distinguishes collaborators and response access.
- [Microsoft Forms results and exports](https://support.microsoft.com/en-us/forms/check-and-share-your-form-results) explains individual results, Excel exports and shared summary links.

These describe those products, not tested Formy behavior or a legal determination.
