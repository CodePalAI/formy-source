/**
 * Canonical PDF document model.
 *
 * Both the live builder preview (FormEditorPreview.vue PDF mode) and the
 * print/export pipeline consume this same model so we get parity by
 * construction instead of best-effort drift between two engines.
 *
 * The output is a normalized list of "blocks" describing what should appear
 * on paper. Layout (page size, paginated chunking, headers/footers) is
 * applied uniformly by `paginate()` and the PDF stylesheet (`pdf.css`).
 */

import { isTimeDifferenceField, resolveComputedDisplay, shouldHumanizeComputed } from '../computed/timeDifference.js'
import { resolveBlockAlign } from '../blockAlignment.js'
import { resolveFormLanguage } from '../form-language.js'
import {
  normalizeCoverSettings,
  normalizeLogoSettings,
  pdfCoverHeightMm,
  pdfLogoHeightMm,
} from '../branding.js'
import {
  repeaterAnswerTotal,
  repeaterEntryCells,
  repeaterFilledEntries,
  repeaterReadFields,
  repeaterReadTotals,
  repeaterSnapshotOf,
} from '../repeaterAnswer.js'
import { pdfDateAnswer } from './dateAnswer.js'
import { PDF_DEFAULT_ACCENT, darkenToContrast, normalizeHex, resolvePdfAccent } from './pdfAccent.js'
import { pdfFormFont } from '../form-typography.js'
import { letterheadContentRatio, pdfLetterhead } from '../letterhead.js'
import { pdfPaperFromBackground } from '../page-background.js'
import { DEFAULT_FORM_COLOR } from '../workspace-brand.js'
import { InvalidDocumentTemplateError, validateDocumentTemplate } from './documentTemplate.js'
import { readPdfSetting } from '../pdfSettings.js'
import { scaleStepCount } from '../scale-values.js'
import { FormSubmissionFormatter } from '../../../components/forms/components/FormSubmissionFormatter.js'
import { canBeLogicHidden, isLogicHidden, withSelectOptionNames, withoutLogicHiddenAnswers } from '../logic-hidden-answers.js'
import { mentionText, renderMentionFallbacks, replaceMentions } from '../mention-text.js'
import { isRunningNumberField } from '../auto-number.js'
import { isProviderPaymentBlock } from '../payments/resolvePaymentAmount.js'
import { PAYMENT_ROW_KEY } from '../payments/owner-payment.js'

export const PDF_PAGE_SIZE = 'A4'
// Vertical budget per page, in "standard rows" (see `layoutWeight`). One unit
// is a `label ▸ writing-rule` row plus its row gap — about 32px at the PDF's
// 12px base size.
//
// A4 is 297mm tall with 18mm of block padding on each side, leaving ~986px of
// paper. Page one spends ~175px on the meta strip, branding, title and rule and
// ~43px on the footer, so ~768px ≈ 24 rows survive for content. Later pages are
// roomier (~29 rows); budgeting for page one keeps the estimate conservative.
//
// This is only meaningful alongside `packGridRows()`: blocks are packed into
// 12-column rows first and each row is charged the height of its *tallest*
// member. The previous model summed a per-block area weight and guessed that
// inline blocks packed "≈2 per row", which over-charged short fields and broke
// pages early — the "lots of blank space at the bottom" symptom.
export const PDF_PAGE_WEIGHT = 24

const TEXTUAL_TYPES = new Set([
  'text',
  'email',
  'url',
  'phone_number',
  'number',
  'password',
])

// Fields whose printed value should always render LTR, even inside an RTL
// document — phone numbers, URLs, emails, and bare digits read backwards
// otherwise.
const LTR_VALUE_TYPES = new Set([
  'email',
  'url',
  'phone_number',
  'number',
])

const CHOICE_TYPES = new Set(['select', 'multi_select', 'radio'])
const RATING_TYPES = new Set(['rating'])
const SCALE_TYPES = new Set(['scale', 'slider'])
const FILE_TYPES = new Set(['files', 'signature'])
const DATE_TYPES = new Set(['date'])
const BOOLEAN_TYPES = new Set(['checkbox', 'toggle_switch'])
const BARCODE_TYPES = new Set(['barcode', 'qrcode'])

/**
 * Field types that don't make sense on a printed/exported PDF and are
 * therefore force-excluded from the PDF render — regardless of the
 * author's `pdf_display_mode` setting.
 *
 * - `payment`   — Stripe/checkout cells require interactive UI; the PDF
 *                 has no way to charge a respondent.
 * - `nf-video`  — Video blocks can't render frames on paper.
 * - `nf-audio`  — Audio blocks have nothing to draw and nothing to play on
 *                 paper; a printed transport bar would be a dead control.
 *
 * The editor's PDF display panel detects this set and surfaces a notice
 * so the author understands why the field won't appear in the PDF.
 */
export const PDF_INCOMPATIBLE_TYPES = new Set([
  'payment',
  'nf-video',
  'nf-audio',
])

/**
 * Field types that print only once they carry a value.
 *
 * A file upload cannot be *filled* on paper, so a blank printable form has
 * nothing to draw for it — nobody staples a photo into a PDF. A captured
 * upload is the opposite: it is part of the record the respondent gets
 * emailed back to them, so leaving it out silently deletes a whole section
 * of their own answers. Images are embedded into the document; anything
 * else is listed by filename.
 */
export const PDF_VALUE_ONLY_TYPES = new Set([
  'files',
])

export function isPdfIncompatibleField(type) {
  return PDF_INCOMPATIBLE_TYPES.has(type)
}

/**
 * OpnForm stores choice options under a type-keyed sub-object, e.g.
 * `field.select.options` or `field.multi_select.options`. Older / external
 * payloads sometimes flatten them onto `field.options`. Read both shapes so
 * the PDF renderer renders the same options the web preview shows.
 */
function extractFieldOptions(field) {
  if (!field) return []
  const candidates = []
  const typed = field.type && field[field.type]
  if (typed && Array.isArray(typed.options)) candidates.push(typed.options)
  if (Array.isArray(field.options)) candidates.push(field.options)
  for (const list of candidates) {
    if (list.length > 0) {
      return list.map((opt) => (typeof opt === 'string' ? { name: opt } : opt))
    }
  }
  return []
}

/**
 * Whitelist the URL schemes we are willing to put into a printed `<img src>`.
 * Form branding (`logo_picture`, `cover_picture`) is author-controlled, so we
 * only accept absolute http(s) URLs, same-origin absolute paths, and inline
 * base64 image data. Anything else (javascript:, blob:, relative junk) is
 * dropped so the PDF never carries an unrenderable or hostile source.
 */
export function sanitizePdfImageUrl(value) {
  if (typeof value !== 'string') return ''
  const url = value.trim()
  if (!url) return ''
  if (/^https?:\/\//i.test(url)) return url
  if (/^data:image\/[a-z0-9.+-]+;base64,/i.test(url)) return url
  // Same-origin absolute path (but not a protocol-relative `//host/...`).
  if (/^\/(?!\/)/.test(url)) return url
  return ''
}

function toPrintableValue(value) {
  if (value === undefined || value === null) return ''
  if (typeof value === 'string') return value.trim()
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  return ''
}

function pickPrintableValue(...candidates) {
  for (const candidate of candidates) {
    const printable = toPrintableValue(candidate)
    if (printable) return printable
  }
  return ''
}

const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value)

const submissionAnswerData = (submission) => {
  if (!isRecord(submission)) return null
  return isRecord(submission.data) ? submission.data : submission
}

/**
 * Resolve the image URL from signature-pad values and serialized
 * FormSubmissionResource file values.
 */
export function resolveSignatureImageSource(value, depth = 0) {
  if (!value || depth > 3) return ''
  if (typeof value === 'string') {
    return sanitizePdfImageUrl(value)
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      const source = resolveSignatureImageSource(item, depth + 1)
      if (source) return source
    }
    return ''
  }
  if (!isRecord(value)) return ''

  const filename = pickPrintableValue(value.file_name, value.filename, value.name)
  const mimeType = pickPrintableValue(value.mime_type, value.mimeType, value.type).toLowerCase()
  const uploadedFileIsImage = mimeType
    ? mimeType.startsWith('image/')
    : !filename || /\.(?:avif|bmp|gif|jpe?g|png|svg|webp)$/i.test(filename)

  for (const candidate of [
    value.signature,
    value.image,
    value.url,
    uploadedFileIsImage ? value.file_url : null,
    value.files,
  ]) {
    const source = resolveSignatureImageSource(candidate, depth + 1)
    if (source) return source
  }
  return ''
}

export function resolveSignatureFileName(value, depth = 0) {
  if (!value || depth > 3) return ''
  if (Array.isArray(value)) {
    for (const item of value) {
      const filename = resolveSignatureFileName(item, depth + 1)
      if (filename) return filename
    }
    return ''
  }
  if (!isRecord(value)) return ''

  const filename = pickPrintableValue(value.file_name, value.filename, value.name)
  if (filename) return filename

  for (const candidate of [value.files, value.file]) {
    const nestedFilename = resolveSignatureFileName(candidate, depth + 1)
    if (nestedFilename) return nestedFilename
  }
  return ''
}

// Raster formats only. An SVG is a program the renderer would execute, and
// unlike the author-supplied artwork elsewhere in the document an upload comes
// from whoever filled the form — a pathological one could hang Browsershot and
// cost the owner the whole PDF. It still appears, by name, like any other file
// the page can't draw.
const IMAGE_EXTENSION_PATTERN = /\.(?:avif|bmp|gif|jpe?g|png|webp)$/i

// Uploads are stored as `originalName_{uuid}.ext` to avoid collisions
// (see `StorageFileNameParser` on the API). The uuid is storage plumbing:
// printing it hands the respondent a 36-character hex string where they
// expect to read "IMG_4821.jpg".
const STORAGE_UUID_SUFFIX_PATTERN
  = /^(.+)_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(\.[^.]+)$/i

/**
 * Human-readable name for an uploaded file, with the storage uuid removed.
 */
export function pdfFileDisplayName(rawName) {
  const name = toPrintableValue(rawName)
  if (!name) return ''
  return name.replace(STORAGE_UUID_SUFFIX_PATTERN, '$1$2')
}

function looksLikeImage(fileName, mimeType) {
  if (mimeType) return mimeType.startsWith('image/') && !mimeType.includes('svg')
  // No mime type is the common case: `FormSubmissionResource` serialises an
  // upload as `{file_url, file_name}` only. Fall back to the extension, and
  // treat an extension-less value as "not an image" so a non-image never gets
  // a broken <img> where its filename chip belongs.
  return IMAGE_EXTENSION_PATTERN.test(fileName)
}

/**
 * Filename an entry's URL implies, used only to sniff the extension when the
 * payload carries no filename of its own.
 */
function urlFileName(url) {
  if (!url) return ''
  const path = url.split('?')[0].split('#')[0]
  const tail = path.split('/').pop() || ''
  try { return decodeURIComponent(tail) } catch { return tail }
}

/**
 * How many photos a single upload field may embed.
 *
 * Chromium hands the source image straight through into the PDF — a 4MB photo
 * costs 4MB of document — and Browsershot waits for network idle under a 30s
 * timeout, so it must first download every one of them. An unbounded gallery
 * therefore risks both an undeliverable attachment and a render that times out
 * and produces no PDF at all. Past the cap an upload still appears, by name,
 * exactly like any other file the page can't draw.
 *
 * This caps image *count*, which alone was not enough: twelve phone photos
 * still produced an 11.5MB attachment that SES rejected outright. The server
 * now downscales uploads first (`SubmissionPdfImageOptimizer`) and enforces a
 * byte budget, handing them over as inline `data:` URLs. Those are exempt from
 * this cap by design — they cost no fetch, which is what this number bounds.
 *
 * Keep this value in sync with `SubmissionPdfImageOptimizer::CLIENT_FETCH_CAP`,
 * which mirrors it so uploads past the cap are inlined rather than demoted.
 */
export const PDF_MAX_EMBEDDED_IMAGES = 12

/**
 * Normalize a `files` answer into the entries both PDF renderers draw.
 *
 * Accepts every shape the value travels in: the serialized submission
 * (`[{file_url, file_name}]`), a bare array of filenames or URLs, the
 * `{files: [...]}` wrapper, and a single scalar.
 *
 * `src` is set only for entries that are both an image *and* carry a URL the
 * PDF is willing to load, so a non-image (or an unrenderable source) always
 * falls back to its filename instead of printing a broken image box.
 *
 * @returns {{name: string, src: string}[]}
 */
export function resolvePdfFileEntries(value) {
  if (value === undefined || value === null || value === '') return []

  const list = Array.isArray(value)
    ? value
    : (isRecord(value) && Array.isArray(value.files))
      ? value.files
      : [value]

  let embedded = 0

  return list
    .map((entry) => {
      if (!entry) return null

      const isString = typeof entry === 'string'
      if (!isString && !isRecord(entry)) return null

      // A data: URL is the payload itself, not a path — `fileEntryLabel` would
      // read `png;base64,iVBORw0…` off it as the "filename".
      const isInlineData = isString && entry.startsWith('data:')
      const name = isInlineData ? '' : pdfFileDisplayName(fileEntryLabel(entry))
      const mimeType = isString
        ? ''
        : pickPrintableValue(entry.mime_type, entry.mimeType, entry.type).toLowerCase()
      const url = isString
        ? entry
        : pickPrintableValue(entry.file_url, entry.url, entry.signature, entry.image)

      // A data: URL carries no filename, and a signed download URL ends in an
      // opaque encoded key — so sniff the name first and only fall back to the
      // URL's own tail, never the other way round.
      const isImage = looksLikeImage(name, mimeType)
        || (!name && looksLikeImage(urlFileName(url), ''))
        || (!mimeType && url.startsWith('data:image/') && !url.startsWith('data:image/svg'))

      const src = isImage ? sanitizePdfImageUrl(url) : ''
      // The cap exists to bound what Browsershot has to *fetch*, and a demoted
      // entry has to survive as its filename — so only a named, network-backed
      // image is ever demoted. Inline `data:` payloads are already in hand and
      // have no name to fall back on.
      const isFetched = src !== '' && !src.startsWith('data:')
      if (isFetched && name) {
        if (embedded >= PDF_MAX_EMBEDDED_IMAGES) return { name, src: '' }
        embedded += 1
      }

      return { name, src }
    })
    .filter((entry) => entry !== null && (entry.name !== '' || entry.src !== ''))
}

// A gallery row is one capped figure plus the row gap, against a ~37px
// standard row (A4 minus 18mm margins, over PDF_PAGE_WEIGHT). Every figure is
// capped at a fixed height and an exact fraction of the width, so the row count
// is deterministic rather than intrinsic to the photos' aspect ratio.
const FILE_SPLIT_PER_ROW = 2
const FILE_SPLIT_ROW_WEIGHT = 5.9
const FILE_GRID_PER_ROW = 3
const FILE_GRID_ROW_WEIGHT = 4.3
// Above this many photos the gallery switches to the denser three-up grid.
const FILE_SPLIT_MAX_IMAGES = 6
const FILE_CHIP_WEIGHT = 0.8
const FILE_LABEL_WEIGHT = 0.9

// A matrix row is a table row: `padding: 4px 6px` around a 14px choice mark,
// so ~22px against the same ~32px standard row.
const MATRIX_ROW_WEIGHT = 0.69
// The label plus the header row carrying the column titles.
const MATRIX_HEADER_WEIGHT = 2

// A group entry prints as one table row of the same construction as a matrix
// row, so it costs the same. The header carries the label, the child column
// titles, and — when the owner asked for one — the totals row underneath.
const REPEATER_ROW_WEIGHT = 0.69
const REPEATER_HEADER_WEIGHT = 2
const REPEATER_TOTAL_WEIGHT = 0.8
// Below this a continuation stub reads as a rendering glitch rather than a
// deliberate break, so the tail moves to the next page instead. A group that
// splits after a single allocation looks like a bug on an accounting record.
const REPEATER_MIN_CHUNK_ROWS = 2
// A blank printable form has no entries to draw, so it prints writing rows for
// somebody to fill in by hand. Exported so the renderer draws exactly as many
// rows as `layoutWeight()` charges for; two copies would disagree and the
// disagreement would show up as a table running off the bottom of a sheet.
export const PDF_REPEATER_BLANK_ROWS = 3

/**
 * How a gallery of `imageCount` photos is laid out.
 *
 * A few photos get a generous half-width slot; a photo-heavy submission — a
 * field report is often a dozen shots of the same site — packs three to a row
 * so the set still lands on one sheet instead of straggling across two. Both
 * renderers and {@link layoutWeight} read this, so the drawn row count and the
 * charged row count can never disagree.
 *
 * @returns {{perRow: number, rows: number, modifier: string}}
 */
export function pdfFileGalleryLayout(imageCount) {
  const count = Number.isFinite(imageCount) ? Math.max(0, imageCount) : 0
  const dense = count > FILE_SPLIT_MAX_IMAGES
  const perRow = dense ? FILE_GRID_PER_ROW : FILE_SPLIT_PER_ROW

  return {
    perRow,
    rows: Math.ceil(count / perRow),
    modifier: count > 1 ? (dense ? 'pdf-block__file-figure--grid' : 'pdf-block__file-figure--split') : '',
  }
}

/**
 * True when a `files` answer has something to put on the page.
 *
 * A cleared upload survives as `[]` or `null` rather than disappearing from
 * the answer map, and neither draws anything.
 */
export function hasPrintableFileEntries(value) {
  return resolvePdfFileEntries(value).length > 0
}

// Currencies Stripe stores in their major unit (no fractional part).
// All other currencies are stored as the smallest unit (cents → /100).
const ZERO_DECIMAL_CURRENCIES = new Set([
  'BIF', 'CLP', 'DJF', 'GNF', 'JPY', 'KMF', 'KRW', 'MGA', 'PYG',
  'RWF', 'UGX', 'VND', 'VUV', 'XAF', 'XOF', 'XPF',
])

/**
 * Format a Stripe-style payment amount + currency for printing.
 * Returns an empty string when amount/currency cannot be formatted.
 */
export function formatPaymentAmount(amount, currency, locale = 'en-GB') {
  if (amount === null || amount === undefined) return ''
  const numeric = Number(amount)
  if (!Number.isFinite(numeric)) return ''
  const code = String(currency || '').toUpperCase()
  const major = code && !ZERO_DECIMAL_CURRENCIES.has(code) ? numeric / 100 : numeric
  if (!code) return String(major)
  try {
    return new Intl.NumberFormat(locale, { style: 'currency', currency: code }).format(major)
  } catch {
    return `${major} ${code}`
  }
}


// Anything outside this set is rendered as-is so we never hide real provider
// strings — but well-known statuses get a localized label.
const KNOWN_PAYMENT_STATUSES = new Set([
  'succeeded',
  'processing',
  'pending',
  'requires_action',
  'requires_confirmation',
  'requires_payment_method',
  'requires_capture',
  'canceled',
  'cancelled',
  'failed',
  'refunded',
  // A provider payment the server verified (Cardcom), in the payer's words.
  'paid',
  'awaiting_payment',
  'expired',
  'in_review',
])

/**
 * Look up a known payment status i18n key, or return null when the status
 * is unknown (caller renders the raw provider string in that case).
 */
export function paymentStatusI18nKey(status) {
  const normalized = toPrintableValue(status).toLowerCase().replace(/\s+/g, '_')
  if (!normalized) return null
  // Map British "cancelled" onto Stripe's "canceled" key for consistency.
  const canonical = normalized === 'cancelled' ? 'canceled' : normalized
  if (!KNOWN_PAYMENT_STATUSES.has(canonical)) return null
  return `editor.preview.pdf.payment_status.${canonical}`
}

function pickFiniteNumber(...candidates) {
  for (const candidate of candidates) {
    if (candidate === null || candidate === undefined || candidate === '') continue
    const n = typeof candidate === 'number' ? candidate : Number(candidate)
    if (Number.isFinite(n)) return n
  }
  return null
}

/**
 * Normalize payment submission payloads to printable metadata.
 *
 * Returns `{ reference, status, amount, currency }` where:
 * - `reference` is the payment intent / transaction id (may be empty).
 * - `status` is the raw provider status string (caller localizes via
 *   `paymentStatusI18nKey`).
 * - `amount` is the smallest-unit numeric amount (Stripe convention) or
 *   `null` when not available.
 * - `currency` is the upper-cased ISO 4217 currency code or '' when unknown.
 */
export function normalizePaymentDetails(answer, submission = null) {
  const answerObject = answer && typeof answer === 'object' && !Array.isArray(answer)
    ? answer
    : null
  const submissionObject = submission && typeof submission === 'object' && !Array.isArray(submission)
    ? submission
    : null
  const nestedIntent = submissionObject?.payment_intent && typeof submissionObject.payment_intent === 'object'
    ? submissionObject.payment_intent
    : null
  const answerIntent = answerObject?.payment_intent && typeof answerObject.payment_intent === 'object'
    ? answerObject.payment_intent
    : null

  const reference = pickPrintableValue(
    typeof answer === 'string' ? answer : '',
    answerObject?.stripe_payment_intent_id,
    answerObject?.payment_intent_id,
    answerObject?.paymentIntentId,
    answerObject?.intent_id,
    answerObject?.intentId,
    answerObject?.reference,
    answerObject?.id,
    answerIntent?.id,
    submissionObject?.stripe_payment_intent_id,
    submissionObject?.payment_intent_id,
    submissionObject?.paymentIntentId,
    nestedIntent?.id,
  )

  const status = pickPrintableValue(
    answerObject?.payment_status,
    answerObject?.paymentStatus,
    answerObject?.status,
    answerIntent?.status,
    submissionObject?.payment_status,
    submissionObject?.paymentStatus,
    nestedIntent?.status,
  )

  const amount = pickFiniteNumber(
    answerObject?.amount,
    answerIntent?.amount,
    submissionObject?.payment_amount,
    nestedIntent?.amount,
  )

  const currency = pickPrintableValue(
    answerObject?.currency,
    answerIntent?.currency,
    submissionObject?.payment_currency,
    nestedIntent?.currency,
  ).toUpperCase()

  return { reference, status, amount, currency }
}

/**
 * A provider payment the server verified, as the PDF prints it.
 *
 * The PDF is also the respondent's own copy, so it carries only what the
 * payer already knows: the amount, the deal number and where the payment
 * stands. "Needs review" reads as "being checked", as on the payer's page;
 * no card digits, no review reasons and no second charges.
 */
export function providerPaymentDetails(payment) {
  if (!payment || typeof payment !== 'object' || Array.isArray(payment)) {
    return { reference: '', status: '', amount: null, currency: '' }
  }
  const paid = payment.paid && typeof payment.paid === 'object' ? payment.paid : null
  const status = toPrintableValue(payment.status)
  return {
    reference: toPrintableValue(paid?.transaction_id),
    status: status === 'needs_review' ? 'in_review' : status,
    amount: pickFiniteNumber(paid?.amount_minor, payment.amount_minor),
    currency: toPrintableValue(payment.currency).toUpperCase(),
  }
}

/**
 * Normalize scanned barcode/QR answers to a printable string.
 */
export function normalizeBarcodeValue(answer) {
  if (Array.isArray(answer)) {
    for (const item of answer) {
      const printable = normalizeBarcodeValue(item)
      if (printable) return printable
    }
    return ''
  }

  if (typeof answer === 'string' || typeof answer === 'number' || typeof answer === 'boolean') {
    return toPrintableValue(answer)
  }

  if (!answer || typeof answer !== 'object') return ''

  return pickPrintableValue(
    answer.value,
    answer.code,
    answer.text,
    answer.rawValue,
    answer.raw,
    answer.data,
  )
}

/**
 * Normalize a field type to a render-block type used by the PDF surface.
 *
 * `field` is optional and only consulted for shapes that a bare type string
 * cannot express. The important one is multi-line text: OpnForm (and therefore
 * Formy) has **no `textarea` field type** — a multi-line input is `type: 'text'`
 * with `multi_lines: true`, which is how `BlockRenderer.vue` picks
 * `TextAreaInput`. Without this the answer lands in the inline `label ______`
 * row, whose rule is the answer box's own bottom border; a value containing a
 * newline then grows the box downward and drags the rule off the label.
 */
export function classifyFieldType(type, field = null) {
  if (!type) return 'text'
  if (type === 'text' && field?.multi_lines) return 'textarea'
  // A `url` field with `file_upload` collects a file, and its answer arrives in
  // the file-payload shape rather than as a link. Classified as text it printed
  // "[object Object]" where the file name belonged.
  if (type === 'url' && field?.file_upload) return 'file'
  if (type === 'nf-page-break') return 'page_break'
  if (type === 'nf-divider') return 'divider'
  if (type === 'nf-text') return 'static'
  if (type === 'nf-code') return 'code'
  if (type === 'nf-image') return 'image'
  if (type === 'nf-video') return 'video'
  if (type === 'nf-audio') return 'audio'
  if (type === 'textarea' || type === 'rich_text') return 'textarea'
  if (type === 'matrix') return 'matrix'
  if (type === 'repeater') return 'repeater'
  if (type === 'payment') return 'payment'
  if (type === 'signature') return 'signature'
  if (CHOICE_TYPES.has(type)) return 'choice'
  if (RATING_TYPES.has(type)) return 'rating'
  if (SCALE_TYPES.has(type)) return 'scale'
  if (BARCODE_TYPES.has(type)) return 'barcode'
  if (FILE_TYPES.has(type)) return 'file'
  if (DATE_TYPES.has(type)) return 'date'
  if (BOOLEAN_TYPES.has(type)) return 'checkbox'
  if (TEXTUAL_TYPES.has(type)) return 'text'
  return 'text'
}

/**
 * Printable row geometry, in CSS pixels at 96dpi.
 *
 * A4 is 210mm wide and `pdf.css` reserves an 18mm inline padding on each side,
 * so the printable row is 174mm ≈ 658px. `.pdf-page__body` lays that row out as
 * a fixed 12-column grid, which is what makes column packing *deterministic*:
 * before, blocks were `flex: 1 1 220px` in a `flex-wrap` container, so which
 * fields ended up sharing a row was an emergent property of their content
 * width — a long label silently orphaned the field after it.
 */
export const PDF_GRID_COLUMNS = 12
const PDF_CONTENT_WIDTH_PX = 658
const PDF_COL_GAP_PX = 28
const PDF_GRID_COLUMN_PX
  = (PDF_CONTENT_WIDTH_PX - PDF_COL_GAP_PX * (PDF_GRID_COLUMNS - 1)) / PDF_GRID_COLUMNS

/** Default span for an inline input when the author set no explicit width. */
const PDF_DEFAULT_INLINE_SPAN = PDF_GRID_COLUMNS / 2

/** Rendered width of a grid cell spanning `span` of the 12 columns. */
export function gridCellWidthPx(span) {
  const columns = Math.min(Math.max(Math.round(span) || 1, 1), PDF_GRID_COLUMNS)
  return columns * PDF_GRID_COLUMN_PX + (columns - 1) * PDF_COL_GAP_PX
}

/**
 * Average glyph advance as a fraction of the font size, per script class.
 *
 * The PDF model has no access to a text-measurement API — it runs in Node for
 * the Browsershot pipeline as well as in the browser — so inline-vs-stacked
 * layout is decided from an estimate. A *character count* cannot do this job:
 * Hebrew letters are wider than Latin lowercase and much narrower than Latin
 * uppercase, so one threshold calibrated on English mis-fires on every Hebrew
 * form. These ratios are measured against the Rubik/Heebo stack the PDF ships.
 */
const GLYPH_ADVANCE_EM = {
  // Measured in Chromium against the shipped `.pdf-block__static` stack, over
  // real prose rather than an equiprobable alphabet — letter frequency moves
  // these by several percent, and a few percent is a whole extra line once
  // `Math.ceil` gets hold of it. Hebrew in particular was carrying 0.56, which
  // over-states real Hebrew prose (0.492) by 14% and used to inflate a long
  // form by most of a page.
  hebrew: 0.49,
  latinUpper: 0.64,
  latinLower: 0.53,
  digit: 0.58,
  space: 0.245,
  // Prose punctuation measures 0.29 and the full ASCII symbol block 0.46; the
  // midpoint keeps a `#`-heavy string from under-counting without inflating
  // ordinary sentences.
  other: 0.34,
  // CJK, Hangul, kana and emoji are full-width squares in every fallback face.
  // Bucketing them with punctuation at 0.34em under-counts a run by a factor of
  // three, which is enough to call a wrapping answer "inline" and drag the
  // writing rule off its label.
  wide: 1,
}

const HEBREW_RANGE = /[\u0590-\u05FF\uFB1D-\uFB4F]/
const ARABIC_RANGE = /[\u0600-\u06FF\u0750-\u077F]/
// CJK ideographs + radicals, kana, Hangul, and full-width forms.
const WIDE_RANGE = /[\u1100-\u11FF\u2E80-\u303E\u3041-\u33FF\u3400-\u4DBF\u4E00-\u9FFF\uA000-\uA4CF\uAC00-\uD7AF\uF900-\uFAFF\uFE30-\uFE4F\uFF00-\uFF60\uFFE0-\uFFE6]/

function glyphAdvanceEm(char) {
  if (char === ' ' || char === '\t') return GLYPH_ADVANCE_EM.space
  if (HEBREW_RANGE.test(char) || ARABIC_RANGE.test(char)) return GLYPH_ADVANCE_EM.hebrew
  if (char >= '0' && char <= '9') return GLYPH_ADVANCE_EM.digit
  if (char >= 'a' && char <= 'z') return GLYPH_ADVANCE_EM.latinLower
  if (char >= 'A' && char <= 'Z') return GLYPH_ADVANCE_EM.latinUpper
  if (WIDE_RANGE.test(char)) return GLYPH_ADVANCE_EM.wide
  // Anything outside the BMP arrives here as a two-unit string from the
  // code-point iteration below: emoji, dingbats and CJK extensions are all
  // full-width, so measure them as such rather than as punctuation.
  if (char.codePointAt(0) > 0xFFFF) return GLYPH_ADVANCE_EM.wide
  return GLYPH_ADVANCE_EM.other
}

/**
 * Estimate the rendered width (px) of a single line of text.
 *
 * This is a *ruler*: it answers "how wide is this", as accurately as the glyph
 * table allows, and nothing else. It used to carry a deliberate upward bias so
 * that inline-vs-stacked decisions rounded towards stacking — but the same
 * function also counts how many lines a paragraph wraps to, where that bias
 * silently added a line per paragraph and, across a 37-paragraph form, a whole
 * page. The bias now lives in {@link inlineFitWidthPx}, next to the decision it
 * exists to protect.
 */
export function estimateTextWidthPx(text, fontSizePx, { weightFactor = 1 } = {}) {
  const value = typeof text === 'string' ? text : ''
  let em = 0
  for (const char of value) em += glyphAdvanceEm(char)
  return em * fontSizePx * weightFactor
}

/**
 * The two failure modes here are not symmetrical. A stacked field always reads
 * correctly — the label sits on its own line above the rule. An inline row that
 * turns out not to fit wraps the label away from its writing rule and looks
 * broken. So the fit decision, and only the fit decision, over-states the run
 * it is asked about and rounds towards stacking.
 */
const INLINE_FIT_SAFETY = 1.08

function inlineFitWidthPx(text, fontSizePx, options) {
  return estimateTextWidthPx(text, fontSizePx, options) * INLINE_FIT_SAFETY
}

// Metrics mirrored from `pdf.css`: the label is 11.5px/600, the answer is
// 12px/500 inside a line with 6px of inline padding per side, and the row puts
// a 6px gap between them. `.pdf-block__line` never shrinks below 30px.
const LABEL_FONT_PX = 11.5
const LABEL_WEIGHT_FACTOR = 1.04
const VALUE_FONT_PX = 12
const ROW_GAP_PX = 6
const LINE_PADDING_PX = 12
const LINE_MIN_WIDTH_PX = 30
const REQUIRED_MARK_PX = 8

// On a blank printable form the rule is where a human writes, so "it fits" has
// to mean "there is still something worth writing on" — a 30px stub is not a
// field. A rule shorter than this share of its cell sends the label to its own
// line instead. A filled submission has no such need: it only has to hold the
// value it already carries.
const LINE_MIN_SHARE = 0.38

// Fixed-size inline widgets, measured in Chromium against the real `pdf.css`
// boxes rather than derived from the declared box sizes — every one of these
// sits in a flex row whose `gap` is part of the footprint, so a per-item width
// that ignores it under-counts a 10-star rating by 84px and wraps the row.
const DATE_FONT_PX = 11
const DATE_BOXES_WIDTH_PX = 100
const BOOLEAN_WIDGET_WIDTH_PX = 120
const RATING_STAR_WIDTH_PX = 21
const SCALE_PILL_WIDTH_PX = 33

/**
 * First physical line of a printable answer. A value carrying a newline can
 * never sit on a single writing rule, so it is reported as unmeasurably wide.
 */
function firstAnswerLine(text) {
  const value = typeof text === 'string' ? text : ''
  const newline = value.search(/[\n\r]/)
  return { line: newline === -1 ? value : value.slice(0, newline), isMultiline: newline !== -1 }
}

/**
 * Does this block print a value, rather than a blank affordance to write one
 * into? Layout has to follow the *content*, not the document's provenance: the
 * builder's live preview carries real answers while staying a fillable blank
 * form (`isSubmission: false`), so keying height and fit off `isSubmission`
 * alone would budget a typed answer as if it were an empty writing rule.
 *
 * A submission copy always counts, even when the answer is empty — it prints
 * the "not answered" placeholder in the answer's place rather than a rule.
 */
function printsAnswer(block) {
  return !!block?.isSubmission || formatAnswer(block) !== ''
}

/**
 * Does `label ▸ answer-rule` fit on one physical line inside a `span`-wide
 * cell? This is the whole inline-vs-stacked decision: an inline row draws the
 * writing rule as the answer box's own bottom border, so the moment the answer
 * wraps, the rule slides a line down and detaches from its label.
 */
function inlineRowFits(block, span) {
  const answerWidth = inlineAnswerWidthPx(block)
  if (!Number.isFinite(answerWidth)) return false

  const cellWidth = gridCellWidthPx(span)
  const labelWidth = inlineFitWidthPx(block.name, LABEL_FONT_PX, { weightFactor: LABEL_WEIGHT_FACTOR })
    + (block.required ? REQUIRED_MARK_PX : 0)
  const minAnswer = printsAnswer(block) ? LINE_MIN_WIDTH_PX : cellWidth * LINE_MIN_SHARE

  return labelWidth + ROW_GAP_PX + Math.max(answerWidth, minAnswer) <= cellWidth
}

/**
 * Estimated width of the answer affordance drawn beside an inline label.
 * `Infinity` means "cannot sit on one rule" (a multi-line answer), which forces
 * the stacked layout no matter how much room the cell has.
 *
 * Non-textual inline types draw a fixed-size widget rather than the answer
 * string, so they are measured from that widget, not from `formatAnswer()` —
 * a date renders as `dd / mm / yyyy` boxes whatever its stored ISO value is.
 */
function inlineAnswerWidthPx(block) {
  switch (block.renderType) {
    case 'date': {
      const { parts, text } = pdfDateAnswer(block.answer, block)
      const textWidth = text ? inlineFitWidthPx(text, DATE_FONT_PX) : 0
      // `parts === null` means the answer prints as plain text (a range, or an
      // hours-only value) with no D / M / Y boxes beside it.
      return parts ? DATE_BOXES_WIDTH_PX + (text ? textWidth + 4 : 0) : textWidth
    }
    case 'checkbox':
      return BOOLEAN_WIDGET_WIDTH_PX
    case 'rating': {
      const stars = Math.min(Math.max(Number(block.ratingMax) || block.options?.length || 5, 3), 10)
      return stars * RATING_STAR_WIDTH_PX
    }
    case 'scale': {
      const steps = Number.isFinite(block.scaleMin) && Number.isFinite(block.scaleMax)
        ? Math.min(scaleStepCount(block.scaleMin, block.scaleMax, Number(block.scaleStep) > 0 ? Number(block.scaleStep) : 1), 12)
        : 5
      return Math.max(steps, 2) * SCALE_PILL_WIDTH_PX
    }
    default: {
      const { line, isMultiline } = firstAnswerLine(formatAnswer(block))
      if (isMultiline) return Infinity
      if (!line) return LINE_MIN_WIDTH_PX
      return inlineFitWidthPx(line, VALUE_FONT_PX) + LINE_PADDING_PX
    }
  }
}

/**
 * Width hint for the compact print layout. Short input-style fields are
 * inline (they share a grid row with their neighbours); rich fields take the
 * full row.
 */
function widthHintFor(renderType) {
  switch (renderType) {
    case 'textarea':
    case 'choice':
    case 'static':
    case 'image':
    case 'video':
    case 'audio':
    case 'divider':
    case 'section':
    case 'matrix':
    case 'repeater':
    case 'payment':
    case 'file':
    case 'signature':
    case 'barcode':
    case 'code':
      return 'full'
    case 'rating':
    case 'scale':
    case 'checkbox':
    case 'date':
      return 'inline'
    default:
      return 'inline'
  }
}

/**
 * Map a width string (`full`, `1/2`, `1/3`, `2/3`, `1/4`, `3/4`) to a
 * numeric fraction of the printable row. Unknown / unset values fall
 * back to 1 (full row). The PDF model exposes `widthFraction` on each
 * block so both pipelines (Vue preview + server Browsershot) emit
 * matching `pdf-block--span-*` classes from a single source of truth.
 */
function widthFractionFor(pdfWidth, fallbackWidth) {
  const raw = (typeof pdfWidth === 'string' && pdfWidth) ? pdfWidth
    : (typeof fallbackWidth === 'string' && fallbackWidth) ? fallbackWidth
    : 'full'
  switch (raw) {
    case '1/2': return 0.5
    case '1/3': return 1 / 3
    case '2/3': return 2 / 3
    case '1/4': return 0.25
    case '3/4': return 0.75
    case 'full':
    default:
      return 1
  }
}

/**
 * Render types the stylesheet pins to the full row regardless of any authored
 * width. `.pdf-block__section` / `.pdf-block__divider` carry their own
 * `grid-column: span 12`, which wins over the `--span-*` class, so the model
 * has to agree or it paginates against a layout the browser never draws.
 */
const FULL_ROW_RENDER_TYPES = new Set(['section', 'divider'])

/**
 * Number of the 12 grid columns a block occupies. Derived from `widthFraction`
 * (an explicit author choice) or, for the implicit default, from `widthHint`:
 * a full-row render type takes all 12, an inline input takes half the row.
 *
 * Rounded to the nearest whole column so 1/3 → 4 and 2/3 → 8 land exactly on
 * the grid and three 1/3 cells still add up to a full row.
 */
export function pdfBlockSpan(block) {
  if (!block) return PDF_GRID_COLUMNS
  if (FULL_ROW_RENDER_TYPES.has(block.renderType)) return PDF_GRID_COLUMNS
  const fraction = typeof block.widthFraction === 'number' && Number.isFinite(block.widthFraction)
    ? block.widthFraction
    : 1
  if (fraction < 1) {
    return Math.min(Math.max(Math.round(fraction * PDF_GRID_COLUMNS), 1), PDF_GRID_COLUMNS)
  }
  // `widthHint` is set by `buildPdfBlock`; fall back to the render type's own
  // natural width so a hand-built block (tests, ad-hoc callers) still lands on
  // the right span instead of silently defaulting to half a row.
  const hint = block.widthHint || widthHintFor(block.renderType)
  return hint === 'full' ? PDF_GRID_COLUMNS : PDF_DEFAULT_INLINE_SPAN
}

/**
 * CSS class fragment for a PDF block: the single grid span that fully
 * determines its width. Returned with a leading space so it can be
 * concatenated directly onto a class string. Both rendering pipelines
 * (Vue preview + server Browsershot) use this one helper so their markup stays
 * byte-identical.
 */
export function pdfBlockWidthClass(block) {
  if (!block) return ''
  return ` pdf-block--span-${pdfBlockSpan(block)}`
}

/**
 * CSS class fragment for a block's authored text alignment, or `''` when the
 * author set none.
 *
 * The alignment control (`BlockOptions.vue`) has always written `align`, and
 * the web renderer has always honoured it — but nothing in the PDF pipeline
 * read it, so an author who centred a paragraph saw the change in the web
 * preview and no change at all in the PDF preview, the PDF download or the
 * emailed copy. That is what this class fixes, and it must be emitted from
 * this one helper so `buildPdfHtml.js` and `PdfDocumentRenderer.vue` cannot
 * disagree about it.
 *
 * Emitting nothing for an unaligned block is deliberate: no class means the
 * block keeps inheriting `.pdf-document`'s own direction, so documents whose
 * author never touched the control are unchanged.
 */
export function pdfBlockAlignClass(block) {
  return block?.align ? ` pdf-block--align-${block.align}` : ''
}

/**
 * Rendered line count of a submitted multi-line answer, split by the newlines
 * the author actually typed. Each entry carries the wrapped height that line
 * occupies inside the block's own grid cell, which is what lets a long answer
 * cost the page height it really takes instead of a flat two rows.
 */
function textareaPhysicalLines(block) {
  const value = formatAnswer(block)
  if (typeof value !== 'string' || value === '') return []
  const cellWidth = Math.max(gridCellWidthPx(pdfBlockSpan(block)) - LINE_PADDING_PX, LINE_MIN_WIDTH_PX)
  // Capturing the separator keeps a CRLF document CRLF: a split answer is still
  // a submitted record, and it should not come back normalized.
  const parts = value.split(/(\r\n|\r|\n)/)
  const lines = []
  for (let i = 0; i < parts.length; i += 2) {
    lines.push({
      text: parts[i],
      separator: i === 0 ? '' : parts[i - 1],
      lines: Math.max(1, Math.ceil(estimateTextWidthPx(parts[i], VALUE_FONT_PX) / cellWidth)),
    })
  }
  return lines
}

/** Re-join a slice of `textareaPhysicalLines()` with the separators it was cut from. */
function joinPhysicalLines(entries) {
  return entries.map((entry, i) => (i === 0 ? '' : entry.separator) + entry.text).join('')
}

function textareaAnswerLines(block) {
  const physical = textareaPhysicalLines(block)
  if (physical.length === 0) return 1
  return physical.reduce((total, entry) => total + entry.lines, 0)
}

const TEXTAREA_LABEL_WEIGHT = 1.4
const TEXTAREA_LINE_WEIGHT = 0.62
// Below this a continuation stub reads as a rendering glitch rather than a
// deliberate break, so the tail moves to the next page instead.
const TEXTAREA_MIN_CHUNK_LINES = 4

/**
 * A printed multi-line answer is the only block that can be divided across
 * pages: it is built from lines the author typed, so a break between two of
 * them loses nothing. Splitting at a soft wrap would not be safe — a soft wrap
 * is a function of the resolved font, and hardening one would rewrite a
 * submitted record.
 *
 * Keyed off the answer rather than `isSubmission` so the builder's live preview
 * (answers, but a blank fillable form) can page-break a long answer too.
 */
function isSplittableTextarea(block) {
  return block?.renderType === 'textarea' && formatAnswer(block) !== ''
}

/** How many answer lines a block of `weight` page budget can hold. */
function textareaCapacityLines(weight) {
  return Math.floor((weight - TEXTAREA_LABEL_WEIGHT) / TEXTAREA_LINE_WEIGHT)
}

/**
 * How many printed rows a group answer draws, and what they cost.
 *
 * A blank printable form draws writing rows instead, because there is nothing
 * to report yet and a table with only a header is not something anyone can
 * fill in by hand.
 */
function repeaterPrintedRowCount(block) {
  const rows = Array.isArray(block?.repeaterRows) ? block.repeaterRows.length : 0

  if (rows > 0) return rows

  // A submission copy with no entries prints a "not answered" marker; a blank
  // printable form prints writing rows. Keyed off `isSubmission` alone so this
  // matches the renderer exactly — `printsAnswer()` also returns true for a
  // blank form carrying a preview fill, which still needs its writing rows.
  return block?.isSubmission ? 0 : PDF_REPEATER_BLANK_ROWS
}

function repeaterBlockWeight(block) {
  const totalRow = block?.repeaterTotal ? REPEATER_TOTAL_WEIGHT : 0

  return REPEATER_HEADER_WEIGHT + repeaterPrintedRowCount(block) * REPEATER_ROW_WEIGHT + totalRow
}

/**
 * A group answer is the second block that can be divided across pages, and for
 * the same reason a long typed answer can: it is built from units the
 * respondent entered, so a break between two of them loses nothing. A group
 * holding twenty allocations is taller than a sheet, and a block that cannot
 * split is a block whose tail is silently clipped — on a record that exists to
 * account for money.
 *
 * Only a group with entries splits. A blank printable table is three writing
 * rows and always fits.
 */
function isSplittableRepeater(block) {
  return block?.renderType === 'repeater' && (block.repeaterRows?.length || 0) > 0
}

/** How many entry rows a block of `weight` page budget can hold. */
function repeaterCapacityRows(weight) {
  return Math.floor((weight - REPEATER_HEADER_WEIGHT) / REPEATER_ROW_WEIGHT)
}

/**
 * A file block is a placeholder card on a blank form, but a filled one is a
 * gallery of embedded photos. Charging the flat placeholder height for a page
 * of images would let them run off the bottom of the sheet.
 */
function fileBlockWeight(block) {
  const entries = resolvePdfFileEntries(block?.answer)
  if (entries.length === 0) return 1.6

  const images = entries.filter((entry) => entry.src).length
  const chips = entries.length - images
  const { rows, perRow } = pdfFileGalleryLayout(images)
  const rowWeight = perRow === FILE_GRID_PER_ROW ? FILE_GRID_ROW_WEIGHT : FILE_SPLIT_ROW_WEIGHT

  return FILE_LABEL_WEIGHT + rows * rowWeight + chips * FILE_CHIP_WEIGHT
}

/**
 * Whether a choice list prints as a non-wrapping column, one option per line.
 *
 * Mirrors `PdfDocumentRenderer`'s `isSingleChoice()`, which is what applies the
 * `--single` modifier that turns the list into a column. The two have to agree:
 * this is the difference between a height that grows with every option and one
 * that grows with every wrapped row.
 */
function isSingleChoiceBlock(block) {
  return block?.rawType === 'select' || block?.rawType === 'radio'
}

/* ── Content-aware height estimation ────────────────────────────────────────
 *
 * Every figure below is read off `pdf.css`, and every block that can hold an
 * arbitrary amount of text is charged by simulating how that text wraps in its
 * own grid cell instead of by a constant.
 *
 * The constants this replaces were the cause of the "my 4-page form printed as
 * 6, and page 2 is blank" report: a 2,264-character rich-text block was charged
 * the same 1.6 rows as a one-line note while really standing nine rows tall, so
 * a page kept accepting content long after it had run past A4. Tuning those
 * numbers cannot work — the height of wrapped prose is a function of the text,
 * the column it wraps in and the font — which is why `measuredPagination.js`
 * now has the final word. This estimate is what the reader sees before
 * measurement lands, and how close it starts decides whether the page count
 * settles silently or visibly jumps.
 */

const PDF_MM_TO_PX = 96 / 25.4
// The vertical room a page has for blocks: A4 less its 18mm block padding.
const PDF_CONTENT_HEIGHT_PX = (297 - 36) * PDF_MM_TO_PX
/** Pixels in one unit of layout weight, so a height can be priced directly. */
const PDF_ROW_HEIGHT_PX = PDF_CONTENT_HEIGHT_PX / PDF_PAGE_WEIGHT

const PDF_LINE_HEIGHT = 1.55

/**
 * Chrome (`.pdf-page__meta`, `.pdf-page__header`, `.pdf-page__footer`) eats
 * into the room a page has for blocks, and `.pdf-page__body` puts a gap
 * between grid rows. The old estimate charged for none of it and handed every
 * page the full 24 units, which is a whole page's worth of error across a
 * four-page form — a page that estimates as full is really ~5% over, and the
 * first page is over by the height of the header on top of that.
 *
 * All four numbers below are read straight out of `pdf.css` and confirmed
 * against Chromium.
 */
// `.pdf-page__body { row-gap: 14px }`.
const PDF_GRID_ROW_GAP_PX = 14
// A 9.5px line of small caps measures 14.72px in Chromium's normal line-height.
const PDF_META_LINE_PX = 14.72
// `.pdf-page__footer`: 20px clear of the body, 8px padding, a 1px rule, one line.
const PDF_FOOTER_PX = 20 + 8 + 1 + PDF_META_LINE_PX
// `.pdf-page__meta`: one line plus `margin-block-end: 10px`.
const PDF_META_PX = PDF_META_LINE_PX + 10
// `.pdf-page__header`: `padding-block-end: 14px`, a 1.5px rule, `margin-block-end: 22px`.
const PDF_HEADER_CHROME_PX = 14 + 1.5 + 22
// `.pdf-page__title`: 24px at line-height 1.2.
const PDF_HEADER_TITLE_LINE_PX = 24 * 1.2
const PDF_HEADER_TITLE_FONT_PX = 24
// `.pdf-page__brand { margin-block-end: 12px }` wrapping a logo or cover image.
const PDF_HEADER_BRAND_GAP_PX = 12
// `.pdf-page__description { font-size: 12px; margin: 8px auto 0 }`.
const PDF_HEADER_DESCRIPTION_GAP_PX = 8
// `measuredPagination.js` keeps the same 4px of slack, for the same reason:
// `.pdf-block` is `page-break-inside: avoid`, so one pixel of overshoot throws
// a whole block onto the next sheet.
const PDF_PAGE_SAFETY_PX = 4

/**
 * However much chrome a page carries, blocks must still get *some* room, or a
 * form with a tall cover image and a long description would paginate into an
 * unbounded run of empty sheets.
 *
 * The floor is a share of the budget the caller asked for rather than an
 * absolute, so a deliberately tiny budget still behaves like a tiny budget —
 * it only has to stay above zero for pagination to make progress.
 */
const MIN_PAGE_BUDGET_SHARE = 0.25

const STATIC_FONT_PX = 12
const STATIC_PARAGRAPH_GAP_PX = 4
// A rich-text block that is present but empty still occupies its paragraph.
const STATIC_MIN_WEIGHT = 0.5

const SECTION_TITLE_FONT_PX = 12.5
const SECTION_HELP_FONT_PX = 10
const SECTION_HELP_GAP_PX = 2

const HELP_FONT_PX = 9.5
const HELP_LINE_HEIGHT = 1.45
const HELP_GAP_PX = 1

// `.pdf-block__line { height: 1.3em }` against the 12px base size, and the
// filled variant's `min-height: 1.3em` on each of its wrapped lines.
const ANSWER_LINE_HEIGHT = 1.3
const WRITING_RULE_HEIGHT_PX = VALUE_FONT_PX * ANSWER_LINE_HEIGHT

const CHOICE_OPTION_FONT_PX = 12
const CHOICE_OPTION_LINE_HEIGHT = ANSWER_LINE_HEIGHT
const CHOICE_MARK_PX = 14
const CHOICE_MARK_GAP_PX = 7
const CHOICE_LIST_MARGIN_PX = 4
const CHOICE_STACKED_GAP_PX = 8
const CHOICE_WRAPPED_ROW_GAP_PX = 7
const CHOICE_WRAPPED_COL_GAP_PX = 20

// Tags that end a visual line in the sanitized rich text the PDF prints.
const RICH_TEXT_BREAK = /<\/(?:p|div|h[1-6]|li|blockquote|pre|tr|figcaption)\s*>|<br\s*\/?>/gi
const HTML_TAG = /<[^>]*>/g
const HTML_ENTITY = /&(nbsp|amp|lt|gt|quot|#39|#x27|apos);/gi
const ENTITY_TEXT = {
  nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", '#x27': "'", apos: "'",
}

/**
 * Split sanitized rich text into the paragraphs it prints as.
 *
 * Quill writes an empty line as `<p><br></p>`, which yields two empty segments;
 * runs of empties are collapsed to one so a deliberate blank line still costs a
 * line without being counted twice, and leading/trailing empties are dropped
 * because `pdf.css` zeroes the first and last margins.
 */
function richTextParagraphs(raw) {
  if (typeof raw !== 'string' || raw === '') return []
  const segments = raw
    .replace(RICH_TEXT_BREAK, '\u0000')
    .replace(HTML_TAG, '')
    .split('\u0000')
    .map((part) => part
      .replace(HTML_ENTITY, (_, name) => ENTITY_TEXT[String(name).toLowerCase()] ?? ' ')
      .replace(/\s+/g, ' ')
      .trim())

  const collapsed = []
  for (const segment of segments) {
    if (segment === '' && collapsed[collapsed.length - 1] === '') continue
    collapsed.push(segment)
  }
  while (collapsed.length && collapsed[0] === '') collapsed.shift()
  while (collapsed.length && collapsed[collapsed.length - 1] === '') collapsed.pop()
  return collapsed
}

/** How many lines `text` wraps to inside `widthPx`. Never fewer than one. */
function wrappedLineCount(text, fontSizePx, widthPx, options) {
  const width = Math.max(widthPx, LINE_MIN_WIDTH_PX)
  return Math.max(1, Math.ceil(estimateTextWidthPx(text, fontSizePx, options) / width))
}

/** Rendered height (px) of a run of rich text laid out at `widthPx`. */
function richTextHeightPx(raw, widthPx, fontSizePx, lineHeight = PDF_LINE_HEIGHT, gapPx = STATIC_PARAGRAPH_GAP_PX) {
  const paragraphs = richTextParagraphs(raw)
  if (!paragraphs.length) return 0
  let lines = 0
  for (const paragraph of paragraphs) {
    lines += paragraph === '' ? 1 : wrappedLineCount(paragraph, fontSizePx, widthPx)
  }
  return lines * fontSizePx * lineHeight + (paragraphs.length - 1) * gapPx
}

/**
 * `.pdf-block__media`: a dashed placeholder card, or the author's own image.
 *
 * Only a video figure carries a caption; an image prints on its own (see the
 * image branch in `buildPdfHtml`), so nothing is reserved beneath it.
 *
 * An uploaded image has no intrinsic size at this point, so it is charged the
 * `max-height: 220px` cap. Over-charging pushes the page break early, which
 * measured repagination pulls straight back; under-charging is what runs a
 * block off the bottom of the sheet.
 */
const MEDIA_GAP_PX = 4
const MEDIA_PLACEHOLDER_PX = 90
const MEDIA_VIDEO_PLACEHOLDER_PX = 120
const MEDIA_IMAGE_MAX_PX = 220
// `.pdf-block__media-caption`: 10.5px text in a 2px-gap column.
const MEDIA_CAPTION_FONT_PX = 10.5
const MEDIA_CAPTION_LINE_PX = 15.5

function mediaBlockWeight(block) {
  const isVideo = block.renderType === 'video'
  let px = isVideo
    ? MEDIA_VIDEO_PLACEHOLDER_PX
    : (block.imageSrc ? MEDIA_IMAGE_MAX_PX : MEDIA_PLACEHOLDER_PX)

  const captionLines = []
  // Only a video carries its name into the page. An image prints uncaptioned,
  // so charging it for one reserved a strip of space nothing draws into and
  // pushed the page break early on every form with a picture in it.
  if (isVideo && block.name) {
    captionLines.push(wrappedLineCount(
      toPrintableValue(block.name),
      MEDIA_CAPTION_FONT_PX,
      blockContentWidthPx(block),
    ))
  }
  if (isVideo && block.videoSrc) captionLines.push(1)
  if (captionLines.length > 0) {
    px += MEDIA_GAP_PX
      + captionLines.reduce((sum, n) => sum + n, 0) * MEDIA_CAPTION_LINE_PX
      + (captionLines.length - 1) * 2
  }

  return px / PDF_ROW_HEIGHT_PX
}

/**
 * `.pdf-block__signature`: a 56px ruled box under the label, with a caption
 * strip naming the signer and the date.
 *
 * The caption is a `space-between` flex row of two localized labels; in Hebrew
 * they routinely wrap, so it is charged two lines.
 */
const SIGNATURE_MARGIN_PX = 4
const SIGNATURE_LINE_PX = 56
const SIGNATURE_GAP_PX = 4
const SIGNATURE_CAPTION_PX = PDF_META_LINE_PX * 2

function signatureBlockWeight(block) {
  const width = blockContentWidthPx(block)
  const box = block?.stamped ? stampBoxHeightPx(width) : SIGNATURE_LINE_PX
  const px = stackedLabelHeightPx(block, width)
    + SIGNATURE_MARGIN_PX + box + SIGNATURE_GAP_PX + SIGNATURE_CAPTION_PX
    + helpHeightPx(block, width)
  return px / PDF_ROW_HEIGHT_PX
}

/**
 * The stamp box ("חתימה וחותמת") is the signer's sheet at its own 5:2
 * proportions, about 10 cm wide: a rubber stamp is 4-5 cm across and the
 * signature crosses it. A narrower column shrinks it; nothing enlarges it.
 */
export const PDF_STAMP_BOX_MAX_WIDTH_PX = 378
export const PDF_STAMP_BOX_RATIO = 5 / 2

function stampBoxHeightPx(contentWidthPx) {
  return Math.min(PDF_STAMP_BOX_MAX_WIDTH_PX, contentWidthPx) / PDF_STAMP_BOX_RATIO
}

/** The width a block's own content wraps inside, from its grid span. */
function blockContentWidthPx(block) {
  return gridCellWidthPx(pdfBlockSpan(block))
}

/** Height (px) of a block's help text, or 0 when it prints none. */
function helpHeightPx(block, widthPx) {
  const help = block?.help
  if (typeof help !== 'string' || help === '') return 0
  const height = richTextHeightPx(help, widthPx, HELP_FONT_PX, HELP_LINE_HEIGHT, 0)
  return height ? height + HELP_GAP_PX : 0
}

/**
 * A rich-text block is priced by the prose it actually holds. This is the block
 * type that broke pagination on real forms, because it is the only one an
 * author fills with unbounded text without thinking of it as an answer.
 */
function staticBlockWeight(block) {
  const raw = block?.content || block?.help || block?.placeholder || block?.name || ''
  const height = richTextHeightPx(raw, blockContentWidthPx(block), STATIC_FONT_PX)
  return Math.max(STATIC_MIN_WEIGHT, height / PDF_ROW_HEIGHT_PX)
}

/** A section heading is a title that may wrap, over optional subtitle prose. */
function sectionBlockWeight(block) {
  const width = blockContentWidthPx(block)
  const title = block?.name || ''
  const titleLines = title === '' ? 0 : wrappedLineCount(title, SECTION_TITLE_FONT_PX, width)
  let height = titleLines * SECTION_TITLE_FONT_PX * PDF_LINE_HEIGHT
  const helpHeight = richTextHeightPx(block?.help, width, SECTION_HELP_FONT_PX, PDF_LINE_HEIGHT, 0)
  if (helpHeight) height += helpHeight + SECTION_HELP_GAP_PX
  return Math.max(STATIC_MIN_WEIGHT, height / PDF_ROW_HEIGHT_PX)
}

/** Height (px) of a block's stacked label, wrapped in its own cell. */
function stackedLabelHeightPx(block, widthPx) {
  const name = block?.name || ''
  const usable = Math.max(widthPx - (block?.required ? REQUIRED_MARK_PX : 0), LINE_MIN_WIDTH_PX)
  const lines = name === '' ? 1 : wrappedLineCount(name, LABEL_FONT_PX, usable, { weightFactor: LABEL_WEIGHT_FACTOR })
  return lines * LABEL_FONT_PX * PDF_LINE_HEIGHT
}

function choiceOptionLabel(option) {
  if (typeof option === 'string') return option
  return option?.name || option?.value || ''
}

/**
 * What the meta strip and header cost the first page, in layout weight.
 *
 * The first page is the one the reader judges the form by, and it is the one
 * that used to overflow: it carries the logo, the title and the description on
 * top of a full page of blocks, and the estimate charged it nothing for any of
 * them.
 *
 * @param {{title?: string, description?: string, logo?: string, cover?: string, coverSettings?: object, logoSettings?: object}} header
 */
export function firstPageOverheadWeight(header = {}) {
  // `renderPage()` always draws the meta strip and the header on page 0, and
  // falls back to a placeholder title when the form has none, so both are
  // unconditional here.
  let px = PDF_META_PX + PDF_HEADER_CHROME_PX

  // Cover and logo stack inside `.pdf-page__brand` with an 8px gap. The
  // intrinsic size of an author's upload is unknowable here, so charge the
  // `max-height` cap the header will apply: over-charging the header breaks
  // the first page early, which is safe, while under-charging it is what
  // pushed content past the bottom of the sheet. Both caps are now
  // author-selectable, so the charge follows the chosen size.
  const brand = []
  if (header.cover) brand.push(pdfCoverHeightMm(header.coverSettings) * PDF_MM_TO_PX)
  if (header.logo) brand.push(pdfLogoHeightMm(header.logoSettings) * PDF_MM_TO_PX)
  if (brand.length > 0) {
    px += brand.reduce((sum, h) => sum + h, 0)
      + PDF_HEADER_BRAND_GAP_PX * brand.length
  }

  const title = toPrintableValue(header.title || '') || 'x'
  px += PDF_HEADER_TITLE_LINE_PX * wrappedLineCount(
    title,
    PDF_HEADER_TITLE_FONT_PX,
    PDF_CONTENT_WIDTH_PX,
    { bold: true },
  )

  // `.pdf-page__description { max-width: 80% }`.
  const descriptionHeight = richTextHeightPx(
    header.description,
    PDF_CONTENT_WIDTH_PX * 0.8,
    STATIC_FONT_PX,
  )
  if (descriptionHeight > 0) px += PDF_HEADER_DESCRIPTION_GAP_PX + descriptionHeight

  return px / PDF_ROW_HEIGHT_PX
}

/** Rendered width (px) of one printed option: its mark, the gap, and its text. */
function choiceOptionWidthPx(option) {
  return CHOICE_MARK_PX + CHOICE_MARK_GAP_PX
    + estimateTextWidthPx(choiceOptionLabel(option), CHOICE_OPTION_FONT_PX)
}

/**
 * Height weight of an ordinary field — a label beside or above a writing rule.
 *
 * The flat `1` this replaces described no real block: an inline row is a 15.6px
 * rule under an 17.8px label, which is 0.43 of a standard row, and a stacked
 * one is those two stacked with a gap between them plus however many lines the
 * label wrapped to. Charging both a whole row over-counted every short field on
 * the page, which is what let the rich-text under-count hide for so long — the
 * two errors cancelled on forms that mixed them evenly, and diverged violently
 * on forms like Maxim's that do not.
 */
function fieldBlockWeight(block) {
  const width = blockContentWidthPx(block)
  const help = helpHeightPx(block, width)
  const labelLine = LABEL_FONT_PX * PDF_LINE_HEIGHT

  if (block?.labelLayout !== 'stacked') {
    // `inlineRowFits()` only chose this layout because label and rule share one
    // line, so the row is exactly one line tall.
    return (Math.max(labelLine, WRITING_RULE_HEIGHT_PX) + help) / PDF_ROW_HEIGHT_PX
  }

  const lineWidth = Math.max(width - LINE_PADDING_PX, LINE_MIN_WIDTH_PX)
  const answer = printsAnswer(block) ? formatAnswer(block) : ''
  const answerHeight = answer
    ? wrappedLineCount(answer, VALUE_FONT_PX, lineWidth) * VALUE_FONT_PX * ANSWER_LINE_HEIGHT
    : 0
  const rule = Math.max(WRITING_RULE_HEIGHT_PX, answerHeight)
  return (stackedLabelHeightPx(block, width) + ROW_GAP_PX + rule + help) / PDF_ROW_HEIGHT_PX
}

/**
 * Height weight of a choice block — the one ordinary field whose height is
 * unbounded in something the author typed rather than in the answer.
 *
 * This began as `1.6 + Math.min(options, 8) * 0.25`, and both halves were
 * wrong: `renderableOptions()` draws every option there is, never eight, and
 * 0.25 is about a third of the room a printed option row takes. A "which
 * department" question was charged roughly a sixth of its height, so the
 * paginator believed a page still had space when its content already ran off
 * the bottom of the sheet.
 *
 * Replacing that with per-option constants fixed long stacked lists and broke
 * short wrapped ones — five options that share a single line were charged 3.7
 * rows against a real 1.0. So the list is laid out here the way `pdf.css` lays
 * it out: single-choice lists stack, multi-choice lists flow and wrap, and each
 * option is measured from its own label.
 *
 * A list longer than a whole page still overflows, because the renderer marks
 * the list `break-inside: avoid` and will not split it. What it gets is a page
 * to itself instead of taking unrelated fields over the edge with it.
 */
function choiceBlockWeight(block) {
  const width = blockContentWidthPx(block)
  let height = stackedLabelHeightPx(block, width) + helpHeightPx(block, width)

  const options = Array.isArray(block?.options) ? block.options : []
  if (options.length === 0) return height / PDF_ROW_HEIGHT_PX

  height += CHOICE_LIST_MARGIN_PX
  const optionLine = CHOICE_OPTION_FONT_PX * CHOICE_OPTION_LINE_HEIGHT

  if (isSingleChoiceBlock(block)) {
    // `flex-direction: column` — one option per line, each free to wrap beside
    // its mark, separated by the list's 8px gap.
    const textWidth = Math.max(width - CHOICE_MARK_PX - CHOICE_MARK_GAP_PX, LINE_MIN_WIDTH_PX)
    for (const option of options) {
      const lines = wrappedLineCount(choiceOptionLabel(option), CHOICE_OPTION_FONT_PX, textWidth)
      height += Math.max(CHOICE_MARK_PX, lines * optionLine)
    }
    return (height + (options.length - 1) * CHOICE_STACKED_GAP_PX) / PDF_ROW_HEIGHT_PX
  }

  // `flex-wrap: wrap` — options flow along the line and wrap when the next one
  // no longer fits, exactly as the browser packs them.
  let rows = 1
  let used = 0
  for (const option of options) {
    const optionWidth = choiceOptionWidthPx(option)
    const cost = used === 0 ? optionWidth : optionWidth + CHOICE_WRAPPED_COL_GAP_PX
    if (used !== 0 && used + cost > width) {
      rows += 1
      used = optionWidth
    } else {
      used += cost
    }
  }
  const rowHeight = Math.max(CHOICE_MARK_PX, optionLine)
  return (height + rows * rowHeight + (rows - 1) * CHOICE_WRAPPED_ROW_GAP_PX) / PDF_ROW_HEIGHT_PX
}

/**
 * Height weight of a block, in "standard rows" — one label + one writing rule
 * plus the row gap is 1.0. `paginate()` packs blocks into 12-column grid rows
 * and charges each row the height of its *tallest* member, so these are pure
 * heights: two half-width inline fields sharing a row cost 1.0 between them,
 * not 2.0.
 */
export function layoutWeight(block) {
  switch (block.renderType) {
    case 'textarea':
      // A blank printable form prints a stacked label over three writing lines.
      // Anything printing an answer prints that answer itself, and it is
      // unbounded — charging it a flat two rows lets a long one run off the
      // bottom of the sheet, onto a physical page the model never counted.
      return printsAnswer(block)
        ? TEXTAREA_LABEL_WEIGHT + textareaAnswerLines(block) * TEXTAREA_LINE_WEIGHT
        : 3.4
    case 'choice': return choiceBlockWeight(block)
    case 'checkbox': return 1
    case 'matrix': return MATRIX_HEADER_WEIGHT + (block.rows?.length || 0) * MATRIX_ROW_WEIGHT
    case 'repeater': return repeaterBlockWeight(block)
    case 'payment': return 3
    case 'static': return staticBlockWeight(block)
    case 'code': return 2.5
    case 'image':
    case 'video': return mediaBlockWeight(block)
    case 'audio': return 1.6
    case 'divider': return 0.6
    case 'section': return sectionBlockWeight(block)
    case 'rating':
    case 'scale': return 1.1
    case 'signature': return signatureBlockWeight(block)
    case 'file': return fileBlockWeight(block)
    case 'barcode': return 2.2
    // A stacked label sits on its own line above the writing rule, and a label
    // long enough to wrap adds a line for every wrap — which is exactly what a
    // required question phrased as a sentence produces.
    default: return fieldBlockWeight(block)
  }
}

/**
 * Render types whose `help` is the block's own content rather than an
 * instruction about filling something in.
 *
 * A static text block falls back to `help` for the prose it exists to print,
 * and a section break renders it as the heading's subtitle. Neither asks the
 * reader to do anything, so both keep it on a submission copy — clearing it
 * there would delete authored content, not a stale prompt. `divider` is
 * included because {@link buildPdfBlocks} promotes a named divider to a
 * section after the block is built.
 */
const HELP_AS_CONTENT_RENDER_TYPES = new Set(['static', 'section', 'divider'])

/**
 * A group answer as a printed table.
 *
 * The owners this exists for print the PDF as the paper record behind a
 * spreadsheet row, so the printed shape is the spreadsheet's: one column per
 * child field, one row per allocation, in the group's configured order. That
 * is also the only shape that stays readable when a group holds twenty
 * entries — a prose list of twenty labelled pairs is a page of noise.
 *
 * A blank printable form has no entries, so it prints the same table with
 * writing rows for somebody to fill in by hand.
 */
function buildRepeaterPrintModel(field, answer, { repeaterSnapshot = null, locale = 'he', translate = null } = {}) {
  const fields = repeaterReadFields(field, repeaterSnapshot)
  const totals = repeaterReadTotals(field, repeaterSnapshot)
  const deps = { t: translate, locale }

  const columns = fields
    .filter(child => child?.id !== undefined && child?.id !== null)
    .map(child => ({
      id: String(child.id),
      label: typeof child.name === 'string' ? child.name.trim() : '',
    }))

  const entries = repeaterFilledEntries(answer)
  const rows = entries.map((entry, index) => {
    // Keyed by column so a cell whose child was archived still lands under the
    // right heading, and a blank one leaves a blank cell rather than shifting
    // every value in the row one column to the left.
    const byColumn = new Map(
      repeaterEntryCells(entry, fields, deps).map(cell => [cell.id, cell.text]),
    )

    return {
      position: index + 1,
      cells: columns.map(column => byColumn.get(column.id) || ''),
      // A cell the definition no longer knows about is still part of what the
      // respondent answered, so it is appended rather than dropped.
      extra: [...byColumn.entries()]
        .filter(([id]) => !columns.some(column => column.id === id))
        .map(([, text]) => text)
        .filter(text => text !== ''),
    }
  })

  return {
    columns,
    rows,
    total: repeaterAnswerTotal(answer, fields, totals),
  }
}

/**
 * Convert a single form field definition to a normalized PDF block.
 * @param {object} field
 * @param {object} options
 * @param {(value: any) => any} [options.resolveAnswer] Optional answer accessor
 *   for submission rendering. Returns undefined when no answer should be drawn.
 * @param {object|null} [options.submission] Submission payload (when available)
 *   for extracting printable metadata outside raw field answer values.
 * @param {boolean} [options.isSubmission] True when the document being built is
 *   a copy of a filled submission rather than a blank printable form. Submission
 *   copies drop every "fill me in" affordance — required asterisks, blank writing
 *   lines, help text, and the placeholder cards for file/payment/barcode inputs —
 *   because nobody is going to complete them on paper.
 */
/**
 * The signatures a response drew over a company stamp, field id => summary,
 * as the owner-side submission resource reports them in
 * `meta.signature_stamps`. Null when the response says nothing about stamps.
 */
function signatureStampsOf(submission) {
  const stamps = submission?.meta?.signature_stamps
  return stamps && typeof stamps === 'object' && !Array.isArray(stamps) ? stamps : null
}

/**
 * Whether a signature block prints in the stamp box.
 *
 * A response's copy follows what the signer did: the box is for a signature
 * that was drawn over a stamp, whatever the field asks today. A blank form or
 * the builder's preview follows the field, so there is room to stamp and sign
 * on paper.
 */
function isStampedSignature(field, { isSubmission, stampedSignatures, stampsAllowed }) {
  if (isSubmission) {
    return !!stampedSignatures && Object.prototype.hasOwnProperty.call(stampedSignatures, String(field.id))
  }
  return stampsAllowed && ['optional', 'required'].includes(field?.signature_stamp)
}

export function buildPdfBlock(field, { resolveAnswer, submission = null, paymentRecord = null, locale = 'he', isSubmission = false, repeaterSnapshot = null, translate = null, renderMentions = null, stampedSignatures = null, stampsAllowed = true } = {}) {
  if (!field) return null

  const renderType = classifyFieldType(field.type, field)
  const rawAnswer = resolveAnswer ? resolveAnswer(field) : undefined
  // A time-difference computed field stores signed seconds and a number-mode
  // one may be wrapped by the author's display template; printing `12600` or a
  // bare `120` on paper is not the answer the form showed, so it is humanised
  // here rather than in every downstream renderer.
  const computedDisplay = shouldHumanizeComputed(field) && rawAnswer !== undefined
    ? resolveComputedDisplay(field, rawAnswer, { locale })
    : null
  const answer = computedDisplay ? computedDisplay.text : rawAnswer
  const paymentDetails = renderType !== 'payment'
    ? { reference: '', status: '', amount: null, currency: '' }
    : isProviderPaymentBlock(field)
      ? providerPaymentDetails(paymentRecord)
      : normalizePaymentDetails(answer, submission)
  const barcodeValue = renderType === 'barcode'
    ? normalizeBarcodeValue(answer)
    : ''
  const repeater = renderType === 'repeater'
    ? buildRepeaterPrintModel(field, answer, { repeaterSnapshot, locale, translate })
    : null

  const block = {
    id: field.id,
    // The name is always carried, even when the author hid it: the editor
    // needs it for the "select field" accessible name and media blocks use it
    // as their image alt text. `hideName` below is what suppresses the printed
    // label, exactly as the web form renders it `sr-only`.
    name: field.name || '',
    hideName: !!field.hide_field_name,
    // Help text tells the respondent how to fill the field in ("you can attach
    // photos of the work carried out"). On a blank printable form that is the
    // whole point of it; on a submission copy the filling already happened, so
    // it prints an instruction nobody can act on directly beneath the answer
    // that already satisfied it. Blocks whose help *is* their content keep it.
    help: isSubmission && !HELP_AS_CONTENT_RENDER_TYPES.has(renderType) ? '' : (field.help || ''),
    // Where the author asked for the help text to sit relative to the input,
    // honoured on paper exactly as the web form honours it. Anything other
    // than an explicit `above_input` keeps the default below-the-input place.
    helpPosition: field.help_position === 'above_input' ? 'above_input' : 'below_input',
    placeholder: field.placeholder || '',
    // A submission copy documents what was answered; the asterisk marks a
    // field the *web form* refused to submit empty and is meaningless once
    // the answer is on paper. Blank printable forms keep it.
    required: !!field.required && !isSubmission,
    isSubmission: !!isSubmission,
    rawType: field.type || 'text',
    renderType,
    options: extractFieldOptions(field),
    // Matrix-specific data carried through verbatim for the matrix renderer.
    rows: Array.isArray(field.rows) ? field.rows.slice() : [],
    columns: Array.isArray(field.columns) ? field.columns.slice() : [],
    // Numeric scale / rating ranges (with safe defaults).
    scaleMin: Number.isFinite(field.scale_min_value) ? field.scale_min_value
      : Number.isFinite(field.slider_min_value) ? field.slider_min_value
      : null,
    scaleMax: Number.isFinite(field.scale_max_value) ? field.scale_max_value
      : Number.isFinite(field.slider_max_value) ? field.slider_max_value
      : null,
    scaleStep: Number.isFinite(field.scale_step_value) ? field.scale_step_value
      : Number.isFinite(field.slider_step_value) ? field.slider_step_value
      : 1,
    // The captions that tell a reader which end of the scale is which
    // ("לא מרוצה בכלל" … "מרוצה מאוד"). Without them a printed 1-5 pill row is
    // unanswerable, so they travel with the range they annotate.
    minLabel: SCALE_TYPES.has(field.type) ? String(field.min_label || '') : '',
    maxLabel: SCALE_TYPES.has(field.type) ? String(field.max_label || '') : '',
    ratingMax: Number.isFinite(field.rating_max_value) ? field.rating_max_value : null,
    // Media block sources (nf-image / nf-video / nf-audio).
    imageSrc: field.image_block || '',
    videoSrc: field.video_block || '',
    audioSrc: field.audio_block || '',
    // Misc field flags carried for rendering.
    secret: !!field.secret_input,
    multiLines: !!field.multi_lines,
    // Static-content rendering (nf-text / nf-code uses field.content). A text
    // block's mentions are read here, escaped, as the form's own text blocks
    // read them; code is printed verbatim.
    content: renderType === 'static' && renderMentions
      ? renderMentions(field.content || '')
      : (field.content || ''),
    // The author's text alignment, honoured on paper exactly as the web
    // renderer honours it. `null` for every block whose type exposes no
    // alignment control, so a stale value left on an input field cannot
    // override the document direction.
    align: resolveBlockAlign(field),
    // True when the value is structurally LTR (phone, url, email, number)
    // and should render unicode-bidi:isolate / direction:ltr in RTL docs.
    isLtrValue: isTimeDifferenceField(field)
      ? ['clock', 'decimal_hours'].includes(field.output_format)
      : LTR_VALUE_TYPES.has(field.type),
    // Date-field shape, so the PDF prints exactly what every other surface
    // does: a clock time only when the author asked for one, and hours-only
    // answers in the configured 12/24-hour form.
    withTime: !!field.with_time,
    timeOnly: !!field.time_only,
    timeFormat: field.time_format,
    // Payment/barcode printable details for submission PDFs.
    paymentReference: paymentDetails.reference,
    paymentStatus: paymentDetails.status,
    paymentAmount: paymentDetails.amount,
    paymentCurrency: paymentDetails.currency,
    barcodeValue,
    // Group entries as printed rows: column titles, one row per allocation,
    // and the totals line when the owner nominated a column to sum.
    repeaterColumns: repeater ? repeater.columns : [],
    repeaterRows: repeater ? repeater.rows : [],
    repeaterTotal: repeater ? repeater.total : null,
    // "חתימה וחותמת": the signature was drawn over a company stamp, so it
    // prints in the larger stamp box. See `isStampedSignature`.
    stamped: renderType === 'signature'
      && isStampedSignature(field, { isSubmission, stampedSignatures, stampsAllowed }),
    answer,
  }
  block.widthHint = widthHintFor(renderType)
  // PDF-specific width override; falls back to web `field.width` when the
  // author hasn't set a separate PDF value. When the resulting fraction is
  // below 1 (the common "1/2", "1/3" cases) we also flip the widthHint to
  // 'inline' so the block packs alongside its siblings on the grid row, even
  // if the renderType normally takes a full row.
  block.widthFraction = widthFractionFor(field.pdf_width, field.width)
  const authorSetWidth = (typeof field.pdf_width === 'string' && field.pdf_width !== '')
    || (typeof field.width === 'string' && field.width !== '' && field.width !== 'full')
  if (block.widthFraction < 1) {
    block.widthHint = 'inline'
  } else if (authorSetWidth) {
    // The author explicitly picked "full" for a field that would otherwise
    // share a row — honour it.
    block.widthHint = 'full'
  }
  block.labelLayout = resolveLabelLayout(block, authorSetWidth)
  return block
}

/**
 * Decide whether a block draws `label ▸ answer-rule` on one line or stacks the
 * label above a full-width answer, and widen the block when that is what makes
 * it fit.
 *
 * The inline row draws the writing rule as the answer box's own bottom border,
 * so an answer that does not fit on one physical line pushes the rule a line
 * down and detaches it from its label — the ragged, unreadable rows this
 * function exists to prevent. The ladder is:
 *
 *   1. fits in its natural cell            → stay inline, stay that width
 *   2. fits once widened to the full row   → stay inline, take the full row
 *   3. still does not fit                  → stack the label, take the full row
 *
 * Widening is skipped when the author picked an explicit width — their choice
 * is honoured and the label simply stacks instead. Because a stacked block
 * always takes the full row, a grid row is either *all* single-line inline
 * cells (whose rules therefore align) or one stacked block. Never a mix.
 */
function resolveLabelLayout(block, authorSetWidth) {
  // Render types that draw a stacked label by construction (textarea, choice,
  // matrix, signature, …) have no inline row to fit anything into — and that
  // stays true when the author narrows them, so this keys off the render type
  // rather than the possibly-overridden `widthHint`.
  if (widthHintFor(block.renderType) === 'full' || block.widthHint === 'full') return 'stacked'

  if (inlineRowFits(block, pdfBlockSpan(block))) return 'inline'
  if (authorSetWidth) return 'stacked'

  block.widthHint = 'full'
  block.widthFraction = 1
  return inlineRowFits(block, PDF_GRID_COLUMNS) ? 'inline' : 'stacked'
}

/**
 * How a text block's mentions print: with answers, the answer formatted as the
 * form's own text blocks format it, escaped, and without the answers a rule
 * hid; with none, or none to read, the mention's fallback — never the field
 * name the span holds for the editor.
 */
function pdfMentionRenderer(form, properties, answers, hiddenIds) {
  if (!answers) return renderMentionFallbacks

  let values = null
  const formatted = () => {
    if (values) return values
    try {
      values = new FormSubmissionFormatter({ ...form, properties }, withoutLogicHiddenAnswers(answers, hiddenIds))
        .setOutputStringsOnly()
        .setIsolateRtlUnsafeValues()
        .getFormattedData()
    } catch {
      // A value the formatter cannot read must not cost the respondent
      // their document; its mention prints the fallback instead.
      values = {}
    }
    return values
  }

  return (content) => replaceMentions(content, ({ fieldId, fallback }) => mentionText(formatted()[fieldId], fallback))
}

/**
 * The payment the server verified for a response. A `FormSubmissionResource`
 * carries it beside `data`; a submissions-table row (the browser-print
 * fallback) keeps it among the answers under its own key.
 */
function paymentRecordOf(submission) {
  if (!submission || typeof submission !== 'object') return null
  const record = submission.data && typeof submission.data === 'object'
    ? submission.payment
    : submission[PAYMENT_ROW_KEY]
  return record && typeof record === 'object' && !Array.isArray(record) ? record : null
}

/**
 * Build the full ordered list of PDF blocks for a form, optionally with
 * submission answers resolved.
 *
 * @param {object} form
 * @param {object} [options]
 * @param {object} [options.submission] Submission payload (or a bare answer map).
 * @param {boolean} [options.includeHiddenFields]
 * @param {boolean} [options.isSubmission] Overrides the "this document is a
 *   submission copy" inference. Answers normally imply a submission copy, which
 *   drops every fill-me-in affordance. The builder's live preview needs the
 *   opposite: answers drawn onto a form that is still blank everywhere the
 *   author hasn't typed yet, so it passes `false` explicitly.
 */
export function buildPdfBlocks(form, { submission, includeHiddenFields = false, isSubmission, translate = null } = {}) {
  const properties = Array.isArray(form?.properties) ? form.properties : []
  const answers = submissionAnswerData(submission)
  const asSubmission = isSubmission === undefined ? !!answers : !!isSubmission
  // Read from the envelope, not from `answers`. A `FormSubmissionResource`
  // nests its answers under `data` and keeps `meta` outside it, so resolving
  // the pinned group definitions from the answer object alone finds nothing
  // and every historical group is relabelled by today's form.
  const repeaterSnapshot = repeaterSnapshotOf(submission) || repeaterSnapshotOf(answers)
  const paymentRecord = paymentRecordOf(submission)
  const stampedSignatures = signatureStampsOf(submission)
  // A form whose plan no longer includes stamps takes plain signatures.
  const stampsAllowed = form?.features?.file_upload !== false

  const resolveAnswer = answers
    ? (field) => {
      if (!field || !field.id) return undefined
      // Submissions are commonly stored keyed by either id or stable slug.
      if (Object.prototype.hasOwnProperty.call(answers, field.id)) {
        return answers[field.id]
      }
      if (field.nf_name && Object.prototype.hasOwnProperty.call(answers, field.nf_name)) {
        return answers[field.nf_name]
      }
      return undefined
    }
    : undefined

  // Rules read select options by name, whichever way the answer was stored.
  const logicValues = asSubmission && answers ? withSelectOptionNames(properties, answers) : null
  const isHidden = (field) => (logicValues ? isLogicHidden(field, logicValues) : !!field?.hidden)
  const ruleHiddenIds = new Set(logicValues
    ? properties.filter((field) => canBeLogicHidden(field) && isLogicHidden(field, logicValues)).map((field) => String(field.id))
    : [])
  const renderMentions = pdfMentionRenderer(form, properties, answers, includeHiddenFields ? new Set() : ruleHiddenIds)

  const blocks = properties
    // Filter out fields the author opted out of the PDF render. `web_only`
    // means "show in the web form, skip in the PDF". `pdf_only`/`both` are
    // both included here; `pdf_only` is excluded from the web form by the
    // shared structure layer instead.
    .filter((field) => field?.pdf_display_mode !== 'web_only')
    // Hidden fields never render on the web form (URL-prefill holders,
    // logic-gated fields), so they must not appear on the PDF either — a
    // printed form with invisible plumbing fields is not the form the
    // respondent saw.
    //
    // On a submission copy "hidden" is what the respondent's own choices
    // made it: each field's show/hide rule is evaluated on the stored
    // answers, as the email evaluates it, so a question a rule revealed
    // prints and one it hid does not. A blank form has no choices yet and
    // follows the flag the author set.
    //
    // A captured value is NOT a licence to print: the same artifact is
    // attached to the respondent's own copy of their answers, and a hidden
    // field's value is usually internal plumbing the respondent was never
    // shown (URL-prefilled routing keys, scoring, margins, UTM capture).
    // Printing it leaks that back to them, while the email body beside it
    // deliberately suppresses the very same fields.
    //
    // Three escape hatches remain: `pdf_only` fields are hidden on the web
    // *by design* and belong on paper; a running number ("מספר רץ
    // אוטומטי") is hidden only because the server writes it, and it is the
    // receipt or order number the document exists to carry (an owner who
    // wants it off the paper picks `web_only`, filtered above); and an
    // author who genuinely wants hidden answers printed opts in per form
    // via `pdf_settings.include_hidden_fields`.
    .filter((field) => {
      if (!isHidden(field)) return true
      if (field.pdf_display_mode === 'pdf_only') return true
      // A blank form or the builder's preview shows where the number will
      // go; a response's copy prints the number it was issued, and nothing
      // for a response that has none yet (a partial one).
      if (isRunningNumberField(field)) {
        if (!asSubmission) return true
        const issued = resolveAnswer ? resolveAnswer(field) : undefined
        return issued !== undefined && issued !== null && issued !== ''
      }
      if (!includeHiddenFields) return false
      const answer = resolveAnswer ? resolveAnswer(field) : undefined
      return answer !== undefined && answer !== null && answer !== ''
    })
    // Field types that can't be meaningfully expressed on paper (payment
    // cells, embedded video) are always excluded from the PDF, even if the
    // author left them in `both`/`pdf_only`. The editor surfaces a notice so
    // authors aren't surprised. A response's verified provider payment is
    // the exception: it is a fact about the response, not a control.
    .filter((field) => !PDF_INCOMPATIBLE_TYPES.has(field?.type)
      || (asSubmission && isProviderPaymentBlock(field) && paymentRecord !== null))
    // Uploads sit between the two: there is nothing to draw for one on a
    // blank printable form — you cannot staple a photo into a PDF — but a
    // captured upload is part of the record the respondent is emailed back,
    // so dropping it silently deletes a section of their own answers.
    .filter((field) => !PDF_VALUE_ONLY_TYPES.has(field?.type)
      || hasPrintableFileEntries(resolveAnswer ? resolveAnswer(field) : undefined))
    .map((field) => buildPdfBlock(field, {
      resolveAnswer,
      submission: answers,
      paymentRecord,
      locale: resolveFormLanguage(form),
      isSubmission: asSubmission,
      repeaterSnapshot,
      translate,
      renderMentions,
      stampedSignatures,
      stampsAllowed,
    }))
    .filter((block) => block !== null)

  // A divider that carries a name acts as a section heading.
  for (const block of blocks) {
    if (block.renderType === 'divider' && block.name) {
      block.renderType = 'section'
    }
  }

  return blocks
}

/**
 * Pack a run of blocks into 12-column grid rows, exactly the way
 * `.pdf-page__body` will lay them out on paper.
 *
 * This is what makes pagination honest. The old model summed a per-block area
 * weight and *guessed* that inline blocks packed "≈2 per row", which
 * over-charged short fields and broke pages early — the "large blank space at
 * the bottom" symptom. With fixed spans the packing is arithmetic, so a row's
 * cost is simply the height of its tallest member.
 *
 * @returns {{ blocks: object[], weight: number }[]}
 */
export function packGridRows(blocks) {
  const rows = []
  let row = null

  for (const block of blocks) {
    const span = pdfBlockSpan(block)
    if (!row || row.span + span > PDF_GRID_COLUMNS) {
      row = { blocks: [], span: 0 }
      rows.push(row)
    }
    row.blocks.push(block)
    row.span += span
  }

  return rows.map(({ blocks: rowBlocks }) => {
    // An inline cell draws its rule beside the label; a stacked one draws it
    // underneath. Mixing the two in one row is exactly what makes the writing
    // rules go ragged. The author's chosen widths are worth keeping, so instead
    // of isolating the odd block we level the row up: if any cell has to stack,
    // they all do, and the rules line up again at the same height.
    if (rowBlocks.some((b) => b?.labelLayout === 'stacked')) {
      for (const b of rowBlocks) {
        if (b && b.labelLayout === 'inline') b.labelLayout = 'stacked'
      }
    }
    return {
      blocks: rowBlocks,
      weight: rowBlocks.reduce((max, b) => Math.max(max, layoutWeight(b)), 0),
    }
  })
}

/**
 * Paginate normalized blocks. Page-break fields force a new page.
 * Blocks are first packed into grid rows, then rows are accumulated until
 * their combined height exceeds `weightBudget` so we never spill into a
 * phantom blank sheet nor break a row across two pages.
 *
 * Orphan-rule: a section heading at the very end of a page is moved to the
 * next page along with its following block, so a section title never dangles
 * without at least one of the fields it introduces.
 *
 * This is an *estimate*. `measuredPagination.js` re-packs the same rows against
 * the browser's real layout once the document is on screen, because no table of
 * constants can know how tall a paragraph wraps. Keeping the estimate close
 * still matters: it is the first paint and the no-JS fallback.
 */
export function paginate(blocks, weightBudget = PDF_PAGE_WEIGHT) {
  return paginateWithMeta(blocks, weightBudget).pages
}

/**
 * `paginate()` plus the run each page belongs to.
 *
 * A run is a stretch of the document between author-placed page breaks. The
 * printable document carries it per page so measured repagination knows which
 * boundaries are the author's — and must be kept — and which are only the
 * estimate's guess at where the paper ran out.
 *
 * @returns {{pages: object[][], pageRuns: number[]}}
 */
export function paginateWithMeta(blocks, weightBudget = PDF_PAGE_WEIGHT, options = {}) {
  const { firstPageOverheadWeight = 0 } = options

  // Every sheet gives up its bottom to the footer, and the first also gives up
  // its top to the meta strip and header. What is left is what blocks can use.
  const bodyBudget = Math.max(
    weightBudget * MIN_PAGE_BUDGET_SHARE,
    weightBudget - (PDF_FOOTER_PX + PDF_PAGE_SAFETY_PX) / PDF_ROW_HEIGHT_PX,
  )
  const firstPageBudget = Math.max(
    bodyBudget * MIN_PAGE_BUDGET_SHARE,
    bodyBudget - Math.max(0, firstPageOverheadWeight),
  )
  const rowGapWeight = PDF_GRID_ROW_GAP_PX / PDF_ROW_HEIGHT_PX

  const pages = []
  const pageRuns = []
  let current = []
  let currentWeight = 0
  let currentRun = 0

  /** The room left on the page being filled right now. */
  const budgetNow = () => (pages.length === 0 ? firstPageBudget : bodyBudget)

  const pushCurrent = () => {
    if (current.length > 0) {
      pages.push(current)
      pageRuns.push(currentRun)
    }
    current = []
    currentWeight = 0
  }

  // `page_break` blocks are hard splits, so each run between them paginates
  // independently — a row must never straddle one.
  const runs = []
  let run = []
  for (const block of blocks) {
    if (block.renderType === 'page_break') {
      runs.push(run)
      run = []
      continue
    }
    run.push(block)
  }
  runs.push(run)

  for (let r = 0; r < runs.length; r += 1) {
    if (r > 0) pushCurrent()
    currentRun = r

    for (const { blocks: rowBlocks, weight } of packGridRows(runs[r])) {
      // An answer taller than the space left is poured into the page rather
      // than bounced off it, so a long reply fills the sheet it starts on and
      // the page counter matches the sheets that actually print.
      const gap = current.length > 0 ? rowGapWeight : 0

      if (rowBlocks.length === 1 && isSplittableTextarea(rowBlocks[0]) && weight + gap > budgetNow() - currentWeight) {
        const block = rowBlocks[0]
        const pending = textareaPhysicalLines(block)
        let isContinuation = false
        currentWeight += gap

        while (pending.length > 0) {
          let capacity = textareaCapacityLines(budgetNow() - currentWeight)
          if (current.length > 0 && capacity < TEXTAREA_MIN_CHUNK_LINES) {
            pushCurrent()
            capacity = textareaCapacityLines(budgetNow())
          }

          const chunk = []
          let chunkLines = 0
          // Always take one line even when it is taller than a whole page:
          // a single typed line is atomic, and the browser breaks it.
          while (pending.length > 0 && (chunk.length === 0 || chunkLines + pending[0].lines <= capacity)) {
            chunkLines += pending[0].lines
            chunk.push(pending.shift())
          }

          current.push({ ...block, answer: joinPhysicalLines(chunk), isContinuation })
          currentWeight += TEXTAREA_LABEL_WEIGHT + chunkLines * TEXTAREA_LINE_WEIGHT
          isContinuation = true
        }
        continue
      }

      // The same treatment for a group answer, split on whole entries. The
      // totals row travels with the last chunk, where a reader expects to find
      // it, and every chunk repeats the column titles so a continuation is a
      // readable table rather than a run of unlabelled values.
      if (rowBlocks.length === 1 && isSplittableRepeater(rowBlocks[0]) && weight + gap > budgetNow() - currentWeight) {
        const block = rowBlocks[0]
        const pending = [...block.repeaterRows]
        let isContinuation = false
        currentWeight += gap

        while (pending.length > 0) {
          let capacity = repeaterCapacityRows(budgetNow() - currentWeight)
          if (current.length > 0 && capacity < REPEATER_MIN_CHUNK_ROWS) {
            pushCurrent()
            capacity = repeaterCapacityRows(budgetNow())
          }

          // Always take one entry even when a single row is taller than a whole
          // page: an allocation is atomic, and dropping it is not an option.
          const chunk = pending.splice(0, Math.max(1, capacity))
          const isLast = pending.length === 0

          current.push({
            ...block,
            repeaterRows: chunk,
            repeaterTotal: isLast ? block.repeaterTotal : null,
            isContinuation,
          })
          currentWeight += REPEATER_HEADER_WEIGHT
            + chunk.length * REPEATER_ROW_WEIGHT
            + (isLast && block.repeaterTotal ? REPEATER_TOTAL_WEIGHT : 0)
          isContinuation = true
        }
        continue
      }

      if (currentWeight + gap + weight > budgetNow() && current.length > 0) {
        // If the current page ends on a section heading, push it forward onto
        // the next page so it stays glued to its first field.
        const last = current[current.length - 1]
        if (last && last.renderType === 'section') {
          current.pop()
          pushCurrent()
          current.push(last)
          currentWeight = layoutWeight(last) + rowGapWeight
        } else {
          pushCurrent()
        }
        current.push(...rowBlocks)
        currentWeight += weight
        continue
      }
      current.push(...rowBlocks)
      currentWeight += gap + weight
    }
  }
  pushCurrent()

  if (pages.length === 0) {
    pages.push([])
    pageRuns.push(0)
  }
  return { pages, pageRuns }
}

/**
 * Extract a printable filename from a single file payload entry.
 * Accepts strings (URL or filename) and the OpenForm file object shape.
 */
function fileEntryLabel(entry) {
  if (!entry) return ''
  if (typeof entry === 'string') {
    // Strip query strings and decode URI components for nicer display.
    const cleaned = entry.split('?')[0]
    const tail = cleaned.split('/').pop() || cleaned
    try { return decodeURIComponent(tail) } catch { return tail }
  }
  if (typeof entry !== 'object') return ''
  return toPrintableValue(
    entry.name || entry.filename || entry.file_name || entry.original_name || entry.label || '',
  ) || (typeof entry.url === 'string' ? fileEntryLabel(entry.url) : '')
}

/**
 * Format a submission answer for plain-text rendering inside the PDF.
 */
export function formatAnswer(block) {
  const value = block?.answer
  if (value === undefined || value === null || value === '') return ''
  // Signature fields render as images; never print the raw data: URL.
  if (block?.renderType === 'signature') return ''
  if (block?.renderType === 'file') {
    if (Array.isArray(value)) {
      return value.map(fileEntryLabel).filter(Boolean).join(', ')
    }
    if (typeof value === 'object' && Array.isArray(value.files)) {
      return value.files.map(fileEntryLabel).filter(Boolean).join(', ')
    }
    return fileEntryLabel(value)
  }
  if (Array.isArray(value)) return value.join(', ')
  if (typeof value === 'object') {
    if (Array.isArray(value.files)) return value.files.map(fileEntryLabel).filter(Boolean).join(', ')
    return JSON.stringify(value)
  }
  return String(value)
}

/**
 * Normalize the raw signature-evidence payload (snake_case from PHP) into a
 * camelCase descriptor the certificate page consumes. Returns null when there
 * is nothing meaningful to certify (no signing time and no content hash), so
 * the builder can decide whether to append a certificate page at all.
 */
function normalizeSignatureEvidence(raw) {
  if (!raw || typeof raw !== 'object') return null
  const pick = (value) => (typeof value === 'string' && value.trim() !== '' ? value.trim() : null)
  const signedAt = pick(raw.signed_at)
  const documentHash = pick(raw.document_hash)
  if (!signedAt && !documentHash) return null
  const annualReport = normalizeAnnualReport(raw.annual_report)
  return {
    signedAt,
    submittedAt: pick(raw.submitted_at),
    documentHash,
    hashAlgorithm: pick(raw.hash_algorithm) || 'sha256',
    ipAddress: pick(raw.ip_address),
    userAgent: pick(raw.user_agent),
    reference: pick(raw.reference),
    consent: normalizeConsent(raw.consent),
    auditTrail: normalizeAuditTrail(raw.audit_trail),
    identity: normalizeIdentity(raw.identity),
    participants: normalizeSigningParticipants(raw.participants),
    skippedSteps: normalizeSkippedSteps(raw.skipped_steps),
    stamps: normalizeCertificateStamps(raw.stamps),
    ...(annualReport ? { annualReport } : {}),
  }
}

const STAMP_SOURCES = ['photo', 'upload', 'maker', 'remembered']
const SHA256_HEX = /^[0-9a-f]{64}$/i

/**
 * The company stamps the respondent signed over, as sealed in the evidence:
 * which field, how they got the stamp, when, the stored stamp's hash, and a
 * small copy of it. Only a PNG data URL is accepted as the copy; the server
 * makes it from the stored file.
 */
function normalizeCertificateStamps(raw) {
  if (!Array.isArray(raw) || raw.length === 0) return null
  const pick = (value) => (typeof value === 'string' && value.trim() !== '' ? value.trim() : null)
  const entries = raw
    .filter((entry) => entry && typeof entry === 'object' && SHA256_HEX.test(String(entry.stamp_sha256 || '')))
    .slice(0, 20)
    .map((entry) => ({
      fieldName: pick(entry.field_name),
      source: STAMP_SOURCES.includes(entry.source) ? entry.source : null,
      appliedAt: pick(entry.applied_at),
      stampSha256: String(entry.stamp_sha256).toLowerCase(),
      image: typeof entry.image === 'string' && /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(entry.image)
        ? entry.image
        : null,
    }))
  return entries.length > 0 ? entries : null
}

/**
 * The company stamp a signer in the round signed over, if any. A signer who
 * typed their name has the stored stamp copied here, to print under the name.
 */
function normalizeParticipantStamp(raw) {
  if (!raw || typeof raw !== 'object' || !SHA256_HEX.test(String(raw.stamp_sha256 || ''))) return null
  const pick = (value) => (typeof value === 'string' && value.trim() !== '' ? value.trim() : null)
  return {
    source: STAMP_SOURCES.includes(raw.source) ? raw.source : null,
    appliedAt: pick(raw.applied_at),
    stampSha256: String(raw.stamp_sha256).toLowerCase(),
    typed: raw.typed === true,
    image: typeof raw.image === 'string' && /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(raw.image)
      ? raw.image
      : null,
  }
}

/**
 * Optional steps the round passed over because the form named nobody for
 * them. Printed so the chain reads as complete, not as a signer who vanished.
 */
function normalizeSkippedSteps(raw) {
  if (!Array.isArray(raw) || raw.length === 0) return null
  const pick = (value) => (typeof value === 'string' && value.trim() !== '' ? value.trim() : null)
  const entries = raw
    .filter((entry) => entry && typeof entry === 'object')
    .map((entry) => ({
      label: pick(entry.label),
      action: pick(entry.action),
      routingOrder: Number.isSafeInteger(entry.routing_order) ? entry.routing_order : null,
      reason: pick(entry.reason) || 'optional_field_empty',
    }))
    .slice(0, 50)
  return entries.length > 0 ? entries : null
}

const CERTIFICATE_ANNUAL_REPORT_EVENT_LIMIT = 60

function normalizeAnnualReport(raw) {
  if (!raw || typeof raw !== 'object') return null
  const pick = (value) => (typeof value === 'string' && value.trim() !== '' ? value.trim() : null)
  const pickHex = (value) => {
    const text = pick(value)
    return text && /^[0-9a-f]{16,128}$/i.test(text) ? text : null
  }
  const person = (value) => {
    if (!value || typeof value !== 'object') return null
    const normalized = {
      name: pick(value.name),
      email: pick(value.email),
      office: pick(value.office),
      phoneMasked: pick(value.phone_masked),
    }
    return Object.values(normalized).some(Boolean) ? normalized : null
  }
  const document = raw.document && typeof raw.document === 'object'
    ? {
        fileName: pick(raw.document.file_name),
        sha256: pickHex(raw.document.sha256),
        byteLength: Number.isSafeInteger(raw.document.byte_length) ? raw.document.byte_length : null,
        pageCount: Number.isSafeInteger(raw.document.page_count) ? raw.document.page_count : null,
        createdAt: pick(raw.document.created_at),
        createdBy: person(raw.document.created_by),
        createdIp: pick(raw.document.created_ip),
      }
    : null
  const sender = raw.sender && typeof raw.sender === 'object'
    ? { ...person(raw.sender), sentAt: pick(raw.sender.sent_at), ip: pick(raw.sender.ip) }
    : null
  const initialIdentification = raw.initial_identification && typeof raw.initial_identification === 'object'
    ? {
        method: pick(raw.initial_identification.method),
        contactOwnershipConfirmed: raw.initial_identification.contact_ownership_confirmed === true,
        statementVersion: pick(raw.initial_identification.statement_version),
        statementSha256: pickHex(raw.initial_identification.statement_sha256),
        attestedAt: pick(raw.initial_identification.attested_at),
        attestedBy: person(raw.initial_identification.attested_by),
      }
    : null
  const identityVerification = raw.identity_verification && typeof raw.identity_verification === 'object'
    ? {
        methods: Array.isArray(raw.identity_verification.methods)
          ? raw.identity_verification.methods.map(pick).filter(Boolean).slice(0, 5)
          : [],
        verifiedAt: pick(raw.identity_verification.verified_at),
        ip: pick(raw.identity_verification.ip),
        userAgent: pick(raw.identity_verification.user_agent),
      }
    : null
  const readConfirmation = raw.read_confirmation && typeof raw.read_confirmation === 'object'
    ? {
        version: pick(raw.read_confirmation.version),
        text: pick(raw.read_confirmation.text),
        sha256: pickHex(raw.read_confirmation.sha256),
        confirmedAt: pick(raw.read_confirmation.confirmed_at),
        ip: pick(raw.read_confirmation.ip),
        userAgent: pick(raw.read_confirmation.user_agent),
      }
    : null
  const eventLog = raw.event_log && typeof raw.event_log === 'object'
    ? {
        algorithm: pick(raw.event_log.algorithm) || 'sha256',
        eventCount: Number.isSafeInteger(raw.event_log.event_count) ? raw.event_log.event_count : null,
        chainTip: pickHex(raw.event_log.chain_tip),
        events: Array.isArray(raw.event_log.events)
          ? raw.event_log.events
              .filter(event => event && typeof event === 'object' && pick(event.type))
              .slice(0, CERTIFICATE_ANNUAL_REPORT_EVENT_LIMIT)
              .map(event => ({
                seq: Number.isSafeInteger(event.seq) ? event.seq : null,
                type: pick(event.type),
                actor: pick(event.actor),
                at: pick(event.at),
                ip: pick(event.ip),
              }))
          : [],
      }
    : null

  const normalized = {
    version: Number.isSafeInteger(raw.version) ? raw.version : 1,
    reference: pick(raw.reference),
    document,
    sender,
    signer: person(raw.signer),
    initialIdentification,
    identityVerification,
    readConfirmation,
    eventLog,
  }

  return normalized.document && normalized.sender && normalized.signer ? normalized : null
}

/**
 * Normalize the approval chain for the certificate.
 *
 * Only people who actually acted appear. Listing someone who was invited but
 * never responded next to people who signed would read as though they had
 * taken part, which is the opposite of what a certificate is for.
 */
function normalizeSigningParticipants(raw) {
  if (!Array.isArray(raw) || raw.length === 0) return null

  const pick = (value) => (typeof value === 'string' && value.trim() !== '' ? value.trim() : null)

  const entries = raw
    .filter((entry) => entry && typeof entry === 'object' && pick(entry.decided_at))
    .map((entry) => ({
      name: pick(entry.name),
      email: pick(entry.email),
      action: pick(entry.action) || 'approve',
      decision: pick(entry.decision) || 'approved',
      decidedAt: pick(entry.decided_at),
      ipAddress: pick(entry.ip_address),
      comment: pick(entry.comment),
      signature: pick(entry.signature),
      signatureKind: pick(entry.signature_kind),
      chainTip: pick(entry.chain_tip),
      chainIntact: entry.chain_intact !== false,
      verification: normalizeParticipantVerification(entry.verification),
      sharedEmail: entry.shared_email === true,
      identityStatement: normalizeIdentityStatement(entry.identity_statement),
      stamp: normalizeParticipantStamp(entry.stamp),
    }))

  return entries.length > 0 ? entries : null
}

const PARTICIPANT_CODE_METHODS = ['email_otp', 'sms_otp', 'whatsapp_otp']

/**
 * The one-time code a participant confirmed before deciding, if any.
 */
function normalizeParticipantVerification(raw) {
  if (!raw || typeof raw !== 'object') return null
  const pick = (value) => (typeof value === 'string' && value.trim() !== '' ? value.trim() : null)
  const method = pick(raw.method)
  if (!PARTICIPANT_CODE_METHODS.includes(method)) return null
  return {
    method,
    destination: pick(raw.destination),
    verifiedAt: pick(raw.verified_at),
    sharedMailbox: raw.shared_mailbox === true,
    fallback: raw.fallback === true,
  }
}

/**
 * The name a signer typed, and declared to be their own, on a document sent
 * to an address other signers share. A statement, not proof of identity.
 */
function normalizeIdentityStatement(raw) {
  if (!raw || typeof raw !== 'object') return null
  const pick = (value) => (typeof value === 'string' && value.trim() !== '' ? value.trim() : null)
  const typedName = pick(raw.typed_name)
  if (!typedName) return null
  return {
    typedName,
    expectedName: pick(raw.expected_name),
    matchesExpected: typeof raw.matches_expected === 'boolean' ? raw.matches_expected : null,
    declaredAt: pick(raw.declared_at),
  }
}

/**
 * Normalize the verified signer identity (email OTP) for the certificate.
 * Returns null when no verified email is present.
 */
function normalizeIdentity(raw) {
  if (!raw || typeof raw !== 'object') return null
  const pick = (value) => (typeof value === 'string' && value.trim() !== '' ? value.trim() : null)
  const email = pick(raw.email)
  if (!email) return null
  return {
    email,
    method: pick(raw.method) || 'email_otp',
    verifiedAt: pick(raw.verified_at),
  }
}

/**
 * Normalize the intent-to-sign consent record for the certificate. Returns
 * null unless the signer explicitly accepted, so the consent row only renders
 * when there is a real acceptance to show.
 */
function normalizeConsent(raw) {
  if (!raw || typeof raw !== 'object' || raw.accepted !== true) return null
  const pick = (value) => (typeof value === 'string' && value.trim() !== '' ? value.trim() : null)
  return {
    accepted: true,
    version: pick(raw.disclosure_version),
    recordedAt: pick(raw.recorded_at),
    disclosureHash: pick(raw.disclosure_hash),
  }
}

/** Max audit events surfaced on the printed certificate (the stored trail may hold more). */
const CERTIFICATE_AUDIT_LIMIT = 40

/**
 * Normalize the signing-journey audit trail for the certificate: a bounded,
 * display-ready list of `{ type, at }` steps plus the chain tip and total
 * count. Returns null when there are no events to show.
 */
function normalizeAuditTrail(raw) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.events) || raw.events.length === 0) return null
  const pick = (value) => (typeof value === 'string' && value.trim() !== '' ? value.trim() : null)
  const events = raw.events
    .filter((e) => e && typeof e === 'object' && pick(e.type))
    .slice(0, CERTIFICATE_AUDIT_LIMIT)
    .map((e) => ({ type: pick(e.type), at: pick(e.client_at) || pick(e.server_at) }))
  if (events.length === 0) return null
  return {
    eventCount: Number.isInteger(raw.event_count) ? raw.event_count : events.length,
    chainTip: pick(raw.chain_tip),
    algorithm: pick(raw.algorithm) || 'sha256',
    events,
  }
}

/**
 * Build a complete PDF document descriptor (form metadata + paginated blocks).
 *
 * `options.isSubmission` overrides the inference drawn from `options.submission`.
 * The form builder's live preview passes answers with `isSubmission: false` so the
 * page keeps its blank-form identity (no "תגובה" badge, no submitted-at stamp, and
 * writing lines wherever the author hasn't typed) while still drawing what they did.
 */
export function buildPdfDocument(form, options = {}) {
  const documentTemplate = form?.document_template == null
    ? null
    : validateDocumentTemplate(form.document_template, form.properties)
  const blocks = buildPdfBlocks(form, options)
  const formLogo = sanitizePdfImageUrl(form?.logo_picture)
  const cover = sanitizePdfImageUrl(form?.cover_picture)
  const accent = resolvePdfAccent(form)
  // The organisation's paper, on every page (see `letterhead.js`). An uploaded
  // document is already the organisation's own paper, so it never gets one.
  const letterhead = documentTemplate ? null : withLetterheadRule(pdfLetterhead(form, { logo: formLogo }), form, accent)
  // A tint of the form's page background, when the form asked for it and has
  // no letterhead (the letterhead is the paper then).
  const paper = documentTemplate || letterhead || readPdfSetting(form, 'paper_from_background', false) !== true
    ? null
    : pdfPaperFromBackground(form?.settings?.page_background)
  // The letterhead carries the organisation's identity on every page, so the
  // form logo is not printed a second time under it on page one.
  const logo = letterhead && (letterhead.mode === 'artwork' || letterhead.logo) ? '' : formLogo
  // The author's branding choices, normalized once here so the two PDF
  // renderers cannot disagree — and so the printed page finally honours the
  // focal point and brightness the web form has always applied.
  const coverSettings = normalizeCoverSettings(form?.cover_settings)
  const logoSettings = normalizeLogoSettings(form?.logo_settings)
  // A letterhead's margins take room from every page; the first guess at the
  // page breaks shrinks with them, and the measured pass then corrects it.
  const weightBudget = (options.weightBudget || PDF_PAGE_WEIGHT) * letterheadContentRatio(letterhead)
  const { pages, pageRuns } = documentTemplate
    ? buildDocumentOverlayPages(documentTemplate, blocks)
    : paginateWithMeta(blocks, weightBudget, {
      firstPageOverheadWeight: firstPageOverheadWeight({
        title: form?.title || '',
        description: form?.description || '',
        logo,
        cover,
        coverSettings,
        logoSettings,
      }),
    })

  // Short, deterministic form fingerprint for the printed footer (so a
  // physically-printed form is traceable back to its digital origin).
  const formId = form?.slug || form?.id || ''
  const fingerprint = String(formId).slice(-8).toUpperCase()

  const submission = options.submission || null
  const answers = submissionAnswerData(submission)
  const isSubmission = options.isSubmission === undefined ? !!submission : !!options.isSubmission
  const submittedAt = isSubmission
    ? (submission?.created_at
      || submission?.submitted_at
      || answers?.created_at
      || answers?.submitted_at
      || null)
    : null
  const signatureEvidence = documentTemplate
    && (!isSubmission || ![true, 1, '1'].includes(readPdfSetting(form, 'include_signature_certificate', false)))
    ? null
    : normalizeSignatureEvidence(options.signatureEvidence)

  // Public verification URL printed on the completion certificate, so a holder
  // of the (possibly printed) PDF knows where to re-verify it.
  const verifyBase = typeof options.verifyBaseUrl === 'string' ? options.verifyBaseUrl.replace(/\/$/, '') : ''
  const verifyUrl = signatureEvidence && verifyBase && signatureEvidence.reference
    ? `${verifyBase}/verify?ref=${encodeURIComponent(signatureEvidence.reference)}`
    : null

  return {
    title: form?.title || '',
    description: form?.description || '',
    // Form branding. The web form renders `cover_picture` as a banner and
    // `logo_picture` on top of it; the PDF mirrors both in the page-1
    // header so a printed copy carries the same identity as the live form.
    logo,
    cover,
    // Normalized placement for both, so the printed header reproduces the
    // author's crop, brightness, zoom, band height, logo size and alignment.
    coverSettings,
    logoSettings,
    // The printed accent, opt-in per form via `pdf_settings.accent_from_brand`.
    // `branded` stays false for every form that never asked, and the renderers
    // emit no override at all in that case — see `pdfAccent.js`.
    accent,
    // The letterhead printed on every page, the signature record included, or
    // null. See `letterhead.js` for its shape; `pdfPageSurfaceStyle` turns it
    // into each page's margins and artwork.
    letterhead,
    // The page colour taken from the form's page background, or null.
    paper,
    // The form's chosen face, when it is one of the curated Hebrew fonts.
    // `null` for the default and for legacy free-text families, so those
    // documents keep printing in Rubik exactly as before.
    font: pdfFormFont(form?.font_family),
    isRtl: !!options.isRtl,
    submissionId: isSubmission ? (submission?.id ?? null) : null,
    submittedAt,
    isSubmission,
    formId,
    fingerprint,
    signatureEvidence,
    verifyUrl,
    ...(documentTemplate ? { documentTemplate } : {}),
    pages,
    // Which run each page belongs to — see `paginateWithMeta`. Renderers emit
    // it per page so measured repagination can tell an author's page break
    // apart from the estimate's guess at where the paper ran out.
    pageRuns,
    pageSize: PDF_PAGE_SIZE,
  }
}

/**
 * The colour of a composed letterhead's rule: the printed accent when the form
 * opted into its brand colour, else the form's own colour when it has one
 * (darkened until it prints legibly on white), else the PDF's ink.
 */
function withLetterheadRule(letterhead, form, accent) {
  if (!letterhead || letterhead.mode !== 'composed') return letterhead
  let ruleColor = PDF_DEFAULT_ACCENT
  if (accent?.branded) {
    ruleColor = accent.accent
  } else {
    const own = normalizeHex(form?.color)
    if (own && own !== normalizeHex(DEFAULT_FORM_COLOR)) ruleColor = darkenToContrast(own) || PDF_DEFAULT_ACCENT
  }
  return { ...letterhead, ruleColor }
}

function buildDocumentOverlayPages(template, blocks) {
  const fields = new Map(blocks.map(block => [block.id, block]))
  const pages = template.pages.map(() => [])
  for (const zone of template.zones) {
    const block = fields.get(zone.field_id)
    if (!block) {
      throw new InvalidDocumentTemplateError(
        'A mapped document field is excluded from the PDF.',
        'PDF_DOCUMENT_MAPPING_INVALID',
      )
    }
    pages[zone.page - 1].push({ ...block, documentZone: zone })
  }
  return { pages, pageRuns: pages.map((_, index) => index) }
}

/**
 * True for a value that puts something on paper.
 *
 * Deliberately stricter than the renderer's `hasAnswer()`, which only rejects
 * `undefined`/`null`/`''`. Containers routinely survive being cleared: a
 * checkbox group hands back `[]`, and `MatrixInput` writes `{ row: null }` when
 * a selected cell is unticked rather than dropping the key — the renderer paints
 * nothing for either, so neither is a fill.
 *
 * Only arrays and plain objects are inspected. A `File`, `Date` or any other
 * class instance carries its data outside its own enumerable keys, so recursing
 * into it would read as empty.
 */
function isPrintedValue(value, depth = 0) {
  if (value === undefined || value === null || value === '') return false
  if (depth > 4) return true
  if (Array.isArray(value)) return value.some((entry) => isPrintedValue(entry, depth + 1))
  if (typeof value !== 'object') return true

  const proto = Object.getPrototypeOf(value)
  if (proto !== Object.prototype && proto !== null) return true
  return Object.values(value).some((entry) => isPrintedValue(entry, depth + 1))
}

/**
 * How many fields of a built document carry a printed value.
 *
 * The builder's live-fill notice and its download prompt describe the page in
 * front of the author, and the answer map they are mirrored from is not that
 * page: `buildPdfBlocks` drops `web_only` fields, hidden fields (other than
 * running numbers), empty uploads and the types that can't be printed at all
 * (payments, video). Counting the
 * raw map would announce a fill — and offer to download it — over a page that
 * renders exactly as blank as it did before.
 *
 * @param {object|null} doc Document from {@link buildPdfDocument}.
 * @returns {number}
 */
export function countAnsweredBlocks(doc) {
  if (!doc || !Array.isArray(doc.pages)) return 0

  let count = 0
  for (const page of doc.pages) {
    if (!Array.isArray(page)) continue
    for (const block of page) {
      // A long answer is split across pages as one block per chunk. They are one
      // field the author filled once, not one per sheet it happens to span.
      if (block?.isContinuation) continue
      if (isPrintedValue(block?.answer)) count += 1
    }
  }
  return count
}
