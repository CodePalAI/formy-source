---
title: "Enterprise document conversion: limits and quoting"
description: "Internal wording and costing reference for upload acceptance, AI reading units and partial imports."
---

# Enterprise document conversion: limits and quoting

Use **reading units**, not “printed pages” or “successful conversions,” when
describing document-related AI weights. Upload acceptance and conversion are
different operations. This reference does not change any ceiling or billing rule.

## Current ceilings and their sources

| Operation | Existing default | Source |
| --- | --- | --- |
| Studio library upload | 25 MB per file | `studio.upload.max_kilobytes` = 25 × 1024 KiB |
| Studio PDF reader, also used for Word previews | 80 PDF pages | Docs engine `DOCS_ENGINE_MAX_PAGES`, default 80 (`services/docs-engine/app/config.py`); enforced by `app/pdf/inspect.py::open_pdf` |
| Ordinary AI attachment / document-reader upload | 15 MB **per file** | `AiAttachmentTypes::MAX_KILOBYTES_PER_FILE` / `AiReadDocumentRequest::MAX_KILOBYTES` |
| Combined ordinary AI attachments | 40 MB per request, also subject to the plan's file-count allowance | `AiAttachmentTypes::MAX_TOTAL_KILOBYTES` |
| AI document reading, including a Studio-to-online-form import | 40 reading units per request by default, across its attachments | `services.openai.document_reading.max_pages` (`AI_DOCUMENT_MAX_PAGES`); the plan clamps to at least 1 |

Here the UI's MB values use 1024 × 1024 bytes. A stored Studio file can exceed the
ordinary 15 MB attachment limit; importing it uses the Studio importer, not a new
ordinary attachment upload. Being accepted into Studio does **not** guarantee that
all 80 pages will be converted.

`DocumentConversionLimits::toArray()` exposes the effective PHP-side limits:
`studio_upload_max_bytes`, `ai_attachment_max_bytes`, `max_reading_units` and
`text_segment_chars`. The AI usage endpoint returns it under
`ai_limits.document_conversion`. Include that same object under
`document_conversion` in `EnterpriseUsage::summary()` for the workspace and
backoffice descriptions. The UI does not invent numeric values while that
payload is unavailable.

The engine's rendered-page ceiling is separate configuration, not a
`studio.upload.max_pages` PHP setting. The PHP payload deliberately does not
pretend to know an independently overridden engine value. Verify the engine
configuration when quoting an upload-page ceiling.

Do not describe 80 as a universal Word-upload rejection: DOCX inspection reads
document properties and text independently. If its optional PDF preview exceeds
the PDF reader's ceiling, `app/docx/inspect.py` catches the `EngineError` and records
`preview_error`; it can still return the Word inspection. The engine limit stays
unchanged, but a technical schedule must distinguish PDF processing from Word
preview availability rather than promise identical enforcement for both.

## What one reading unit means

- **PDF:** a detected source page.
- **Word and other extracted-text documents:** an approximate text chunk, targeted
  around `DocumentReadingPlan::TEXT_SEGMENT_CHARS` (3,000 characters). Paragraph
  boundaries and balancing affect chunk length. It is not a physical Word page,
  and `ceil(characters / 3000)` is not an exact billing calculation.
- **Images:** image tiles when the image is split; a short image can stay whole.
- A readable file kept whole counts as one unit. An unreadable unit has zero
  reading weight. The plan reports known unreadable, failed, partial and
  ceiling-omitted spans instead of silently labelling them complete.

Always review the draft against its source before publication. An import report
identifies **known** gaps; its absence is not a guarantee that AI transcribed
every field correctly.

## Costing and contractual wording

Enterprise document usage remains:

```text
document_base
  + max(0, planned_reading_units - document_included_pages)
    × document_extra_page
```

The legacy configuration keys retain “pages”; their meaning is **reading units**.
`DocumentReadingPlan::weight()` supplies the capped planned weight to
`AiUsageMeter::documentPlanned()`, which calls `EnterpriseAiQuota::topUpDocument()`.
The count is not the total pages uploaded, the number of successful fields, or
only the parts that eventually succeeded. A partial import can therefore retain
the planned charge. Existing whole-operation failure/no-op refunds and the
single-charge linked read → generation flow remain unchanged; do not promise
automatic per-missing-page refunds.

For the existing 5-base / 5-included / 1-extra weights, a 40-unit plan costs
40 AI units. This is a worked example, not a substitute for the contract's actual
weights, an estimate of provider token costs, or a promise of 40 completed pages.

Suggested Hebrew wording for a quote:

> המרת מסמך לטופס מקוון מחויבת ביחידות AI לפי משקל הפעולה שנקבע בהסכם ולפי
> יחידות הקריאה שתוכננו, עד תקרת הקריאה הטכנית החלה על הבקשה. ב-PDF יחידות
> הקריאה הן עמודים; ב-Word ובקובצי טקסט הן מקטעי טקסט של כ-3,000 תווים ולא
> עמודי הדפסה; תמונה עשויה להתחלק למקטעי קריאה. קליטת קובץ בספריית הסטודיו
> אינה התחייבות להמרה מלאה. התוצאה היא טיוטה לבדיקה מול המקור, וחלקים שזוהו
> כחסרים מדווחים למשתמש. מגבלות ההעלאה והקריאה נפרדות ממכסת יחידות ה-AI.

Keep the numeric upload and reading ceilings explicit in the technical schedule
when needed; do not describe the engine's 80-page PDF ceiling as an 80-page AI
conversion entitlement or a universal Word-upload rejection. This is implementation-backed wording guidance, not a
legal review. See [the enterprise runbook](enterprise-contracts-runbook.md) for
contract administration.
