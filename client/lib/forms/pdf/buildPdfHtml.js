/**
 * Pure builder that turns a `buildPdfDocument()` result into a standalone
 * HTML string ready for headless-print (server-side via Browsershot) or
 * iframe-based browser print (client-side via `usePdfExport.js`).
 *
 * EXTRACTED from `client/composables/usePdfExport.js` so the same logic
 * runs on the Nuxt server route at `/api/__pdf/render` (Phase 1 of the
 * Formy PDF feature, see `/memories/session/plan.md`).
 *
 * Inputs:
 *   - `pdfDocument`: the result of `buildPdfDocument(form, { submission, isRtl })`.
 *   - `options.t`:   i18n function `(key, params?) => string`. On the server
 *                    pass a function backed by the form locale's JSON bundle;
 *                    on the client pass `useI18n().t`.
 *
 * The builder is intentionally environment-agnostic — no `window`, no
 * Vue runtime, no Pinia. All i18n resolution happens through the injected
 * `t` callable so the same function powers SSR + browser flows.
 */

import {
  PDF_REPEATER_BLANK_ROWS,
  formatAnswer,
  formatPaymentAmount,
  paymentStatusI18nKey,
  pdfBlockAlignClass,
  pdfBlockWidthClass,
  pdfFileGalleryLayout,
  resolvePdfFileEntries,
  resolveSignatureFileName,
  resolveSignatureImageSource,
} from './PdfDocumentModel.js'
import {
  PDF_AUTOPAGINATE_ATTR,
  PDF_PAGE_COUNTER_ATTR,
  PDF_PAGE_TOKEN,
  PDF_PAGINATED_ATTR,
  PDF_PAGINATED_READY,
  PDF_RUN_ATTR,
  PDF_TOTAL_TOKEN,
  stripModuleExports,
} from './measuredPagination.js'
// Inlined verbatim so the print iframe and Browsershot repaginate themselves
// with exactly the module the editor preview imports. `?raw` keeps that a
// single source of truth instead of a copy that quietly rots.
import { sha256Base64 } from './sha256.js'
import measuredPaginationSource from './measuredPagination.js?raw'
import documentOverlayReadySource from './documentOverlayReady.js?raw'
import { InvalidDocumentTemplateError } from './documentTemplate.js'
import { makeHtmlBrowsershotSafe, makeScriptBrowsershotSafe } from './browsershotSafeHtml.js'
import { sanitizePdfDescription } from './sanitizeDescription.js'
import { pdfDateAnswer } from './dateAnswer.js'
import { formatPdfTimestamp } from './timestamps.js'
import { scaleValues } from '../scale-values.js'
import { pdfPageSurfaceStyle } from '../letterhead.js'
import { cssUrl } from '../page-background.js'
import {
  pdfCoverFrameStyle,
  pdfCoverImageStyle,
  pdfCoverOverlayColor,
  pdfLogoStyle,
  styleObjectToString,
} from '../branding.js'

export const escapeHtml = (value = '') => String(value)
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;')

const hasAnswer = (block) => block?.answer !== undefined && block?.answer !== null && block?.answer !== ''

// A submission copy is a record, not a form to fill in. When a block carries no
// answer we print an explicit "not answered" marker instead of the blank writing
// lines / placeholder cards that only make sense on a printable blank form.
const isBlankInSubmission = (block) => !!block?.isSubmission && !hasAnswer(block)
const emptyAnswerHtml = (t) => `<span class="pdf-block__empty" aria-label="${escapeHtml(t('editor.preview.pdf.no_answer'))}">${escapeHtml(t('editor.preview.pdf.no_answer'))}</span>`

// Bidirectional text rule for this renderer:
//
//   dir="ltr"  — only for strings we know are structurally Latin no matter the
//                locale (code, URLs, hashes, IPs, numeric scale steps, and the
//                `____ / ____ / ____` skeletons we print ourselves).
//   dir="auto" — for anything locale-formatted or user-supplied. The UA picks
//                the direction from the first strong character, so a Hebrew
//                date stays RTL, a Latin filename stays LTR, and a digits-only
//                run like "30.7.2026, 12:28" falls back to LTR instead of
//                being reordered by the surrounding RTL paragraph.
//
// Setting `dir` also isolates the element for the bidi algorithm, so an LTR
// atom nested in an RTL line can no longer drag its neighbours out of order.
const ltrAtom = (value) => `<span dir="ltr">${escapeHtml(value)}</span>`

// Author- and respondent-supplied text (labels, answers, options, titles) can
// run counter to the document direction — an English answer inside a Hebrew
// form is routine. Without `dir="auto"` the surrounding RTL paragraph pulls
// trailing neutrals to the wrong side, so "Urgent!" prints as "!Urgent".
//
// The attribute goes on an *inner* span rather than the block element on
// purpose: `dir` also resolves `text-align: start/end`, so setting it on the
// block would left-align an English matrix header inside a Hebrew table. An
// inner span fixes the character order and leaves layout untouched.
const autoText = (value) => `<span dir="auto">${escapeHtml(value)}</span>`

// A multi-line answer is several paragraphs, not one string. `dir="auto"`
// resolves direction from the first strong character of the element it sits
// on, so a single wrapper lets an English first line impose LTR on every
// Hebrew line beneath it — trailing punctuation then flips to the wrong side.
// Emitting one auto-direction element per physical line lets each line resolve
// on its own, which is what a Hebrew user filling a free-text field expects.
const autoLines = (value) => {
  const text = String(value ?? '').replace(/\r\n?/g, '\n')
  if (!text.includes('\n')) return autoText(text)
  return text
    .split('\n')
    .map((line) => `<span class="pdf-block__answer-line" dir="auto">${escapeHtml(line)}</span>`)
    .join('')
}

const requiredHtml = (block) => block.required
  ? '<span class="pdf-block__required">*</span>'
  : ''

// `hide_field_name` is the author saying "this field's wording already lives in
// the text above it". The web form keeps the label for screen readers and hides
// it visually; paper has no such split, so the label is simply not printed.
const showsLabel = (block) => !block?.hideName

const stackedLabelHtml = (block, t) => showsLabel(block)
  ? `<p class="pdf-block__label pdf-block__label--stacked"><span dir="auto">${escapeHtml(block.name || '')}</span>${block.isContinuation ? `<span class="pdf-block__label-continued">${escapeHtml(t ? t('editor.preview.pdf.continued') : '')}</span>` : requiredHtml(block)}</p>`
  : ''

// The inline `label * ______` variant, shared by every single-line field.
// `block.labelLayout` is decided once in the model (`resolveLabelLayout`) from
// the measured label width against the block's grid span, so this renderer and
// the Vue preview cannot disagree about which labels get their own line.
const inlineLabelHtml = (block) => block.name && showsLabel(block)
  ? `<p class="pdf-block__label${block.labelLayout === 'stacked' ? ' pdf-block__label--wrap' : ''}">${autoText(block.name)}${requiredHtml(block)}</p>`
  : ''

// Field help text is authored in the same rich-text editor as the form
// description (Quill emits `<p>…</p>`), and the web form renders it with
// `v-html`. Escaping it here would print literal `<p>` tags on paper, so
// run it through the shared sanitizer and emit real markup.
const helpHtml = (block) => {
  const html = sanitizePdfDescription(block?.help)
  return html ? `<div class="pdf-block__help">${html}</div>` : ''
}

// Help sits either side of the field body depending on `help_position`, the
// same choice the web form offers. Every block renders both slots and exactly
// one of them fills, so the two PDF engines cannot drift on placement.
const isHelpAbove = (block) => block?.helpPosition === 'above_input'
const helpAboveHtml = (block) => (isHelpAbove(block) ? helpHtml(block) : '')
const helpBelowHtml = (block) => (isHelpAbove(block) ? '' : helpHtml(block))

// The captions naming each end of a scale. The pill row is forced LTR so the
// numbers read low-to-high, and the captions sit in the same LTR track so
// "min" stays under the low end in a Hebrew document too; each caption then
// resolves its own direction from its text.
const scaleEndpointsHtml = (block) => {
  const min = String(block?.minLabel || '')
  const max = String(block?.maxLabel || '')
  if (!min && !max) return ''
  return `<div class="pdf-block__scale-endpoints" dir="ltr"><span class="pdf-block__scale-endpoint" dir="auto">${escapeHtml(min)}</span><span class="pdf-block__scale-endpoint pdf-block__scale-endpoint--max" dir="auto">${escapeHtml(max)}</span></div>`
}

const isOptionChecked = (block, option) => {
  if (!hasAnswer(block)) return false
  const optionValue = (option && (option.value ?? option.name)) ?? option
  if (Array.isArray(block.answer)) return block.answer.includes(optionValue)
  return block.answer === optionValue
}

const paymentReference = (block) => (typeof block?.paymentReference === 'string' ? block.paymentReference : '')
const paymentStatus = (block) => (typeof block?.paymentStatus === 'string' ? block.paymentStatus : '')
const paymentStatusLabel = (block, t) => {
  const raw = paymentStatus(block)
  if (!raw) return ''
  const key = paymentStatusI18nKey(raw)
  return key ? t(key) : raw
}
const paymentAmountLabel = (block, isRtl) => {
  const amount = block?.paymentAmount
  if (amount === null || amount === undefined) return ''
  const locale = isRtl ? 'he-IL' : 'en-GB'
  return formatPaymentAmount(amount, block.paymentCurrency, locale)
}
const hasPaymentDetails = (block) => !!(paymentReference(block) || paymentStatus(block) || (block?.paymentAmount !== null && block?.paymentAmount !== undefined))
const barcodeSubmissionValue = (block) => (typeof block?.barcodeValue === 'string' ? block.barcodeValue : '')

const fileEntries = (block) => (hasAnswer(block) ? resolvePdfFileEntries(block.answer) : [])

const dateBoxesHtml = (block) => {
  const { parts, text } = pdfDateAnswer(block.answer, block)
  if (!parts) return `<span class="pdf-block__date">${escapeHtml(text)}</span>`
  // An hours-only field only ever returns boxes when it has no answer, so this
  // is the blank printable form. It must offer somewhere to write a *time* —
  // drawing `__ / __ / ____` here asks the respondent for a date the field
  // cannot even store.
  if (block.timeOnly) {
    return `<span class="pdf-block__date">
  <span class="pdf-block__date-cell"></span>
  <span class="pdf-block__date-sep">:</span>
  <span class="pdf-block__date-cell"></span>
</span>`
  }
  return `<span class="pdf-block__date">
  <span class="pdf-block__date-cell">${escapeHtml(parts[0])}</span>
  <span class="pdf-block__date-sep">/</span>
  <span class="pdf-block__date-cell">${escapeHtml(parts[1])}</span>
  <span class="pdf-block__date-sep">/</span>
  <span class="pdf-block__date-cell pdf-block__date-cell--year">${escapeHtml(parts[2])}</span>${text ? `<span class="pdf-block__date-time">${escapeHtml(text)}</span>` : ''}
</span>`
}

const stripLeadingDivider = (blocks, pageIndex) => {
  if (!Array.isArray(blocks)) return []
  if (pageIndex === 0 && blocks[0]?.renderType === 'divider') return blocks.slice(1)
  return blocks
}

const renderBlock = (block, t, isRtl = false) => {
  const widthClass = pdfBlockWidthClass(block)
  // Authored text alignment. Only the block types that expose the control
  // resolve to a value, so this is empty for everything else.
  const alignClass = pdfBlockAlignClass(block)

  if (block.renderType === 'section') {
    const sectionHelp = sanitizePdfDescription(block.help)
    return `<div class="pdf-block__section"><p class="pdf-block__section-title">${autoText(block.name)}</p>${sectionHelp ? `<div class="pdf-block__section-help">${sectionHelp}</div>` : ''}</div>`
  }

  if (block.renderType === 'divider') {
    return '<hr class="pdf-block__divider" />'
  }

  if (block.renderType === 'static') {
    const staticHtml = sanitizePdfDescription(block.content || block.help || block.placeholder || block.name || '')
    return `<div class="pdf-block${widthClass}${alignClass}"><div class="pdf-block__static">${staticHtml}</div></div>`
  }

  if (block.renderType === 'code') {
    const code = String(block.content || '')
    return `<div class="pdf-block${widthClass}"><pre class="pdf-block__code" dir="ltr"><code>${escapeHtml(code)}</code></pre></div>`
  }

  if (block.renderType === 'image') {
    // Deliberately captionless. `block.name` is the *editor's* label for the
    // block — the panel calls it "block name", it is required, and it defaults
    // to "תמונה" — so printing it stamped a stray word under every uploaded
    // image. The web renderer, reading the same field, has only ever used it as
    // `alt`; the PDF was the outlier, and no author could have consented to a
    // caption they were never shown. It survives as `alt` for a screen reader
    // and for an image that fails to load. An author who wants a visible caption
    // writes one in a text block, which renders on both surfaces.
    const img = block.imageSrc
      ? `<img class="pdf-block__media-image" src="${escapeHtml(block.imageSrc)}" alt="${escapeHtml(block.name || '')}" />`
      : `<div class="pdf-block__media-placeholder">${escapeHtml(t('editor.preview.pdf.image_placeholder'))}</div>`
    return `<figure class="pdf-block${widthClass}${alignClass} pdf-block__media">${img}</figure>`
  }

  if (block.renderType === 'video') {
    const captionParts = []
    if (block.name) captionParts.push(autoText(block.name))
    if (block.videoSrc) captionParts.push(`<span class="pdf-block__media-url" dir="ltr">${escapeHtml(block.videoSrc)}</span>`)
    const caption = captionParts.length ? `<figcaption class="pdf-block__media-caption">${captionParts.join('')}</figcaption>` : ''
    return `<figure class="pdf-block${widthClass}${alignClass} pdf-block__media"><div class="pdf-block__media-placeholder pdf-block__media-placeholder--video"><span class="pdf-block__media-icon" aria-hidden="true">▶</span><span>${escapeHtml(t('editor.preview.pdf.video_placeholder'))}</span></div>${caption}</figure>`
  }

  if (block.renderType === 'choice') {
    const opts = (block.options && block.options.length) ? block.options : []
    // Single-choice and multi-choice lists are not just marked differently,
    // they *lay out* differently — `--single` stacks one option per line while
    // a multi-select wraps. Getting this wrong here made the exported PDF a
    // different height from the preview the author signed off on, which is the
    // one thing this renderer exists not to do. Must stay in step with
    // `isSingleChoice()` in `PdfDocumentRenderer.vue` and
    // `isSingleChoiceBlock()` in `PdfDocumentModel.js`.
    const isRadio = block.rawType === 'select' || block.rawType === 'radio'
    const choices = opts.map((o) => {
      const checked = isOptionChecked(block, o) ? ' pdf-block__choice-mark--checked' : ''
      const radio = isRadio ? ' pdf-block__choice-mark--radio' : ''
      return `<span class="pdf-block__choice"><span class="pdf-block__choice-mark${radio}${checked}"></span>${autoText(o.name || o.value || o)}</span>`
    }).join('')
    const choicesClass = isRadio ? ' pdf-block__choices--single' : ''
    return `<div class="pdf-block${widthClass}">${stackedLabelHtml(block, t)}${helpAboveHtml(block)}<div class="pdf-block__choices${choicesClass}">${choices}</div>${helpBelowHtml(block)}</div>`
  }

  if (block.renderType === 'checkbox') {
    const yes = block.answer === true || block.answer === 'true' || block.answer === 1
    const no = block.answer === false || block.answer === 'false' || block.answer === 0
    return `<div class="pdf-block${widthClass}">${helpAboveHtml(block)}<div class="pdf-block__row">${inlineLabelHtml(block)}<span class="pdf-block__boolean"><span class="pdf-block__boolean-option"><span class="pdf-block__choice-mark${yes ? ' pdf-block__choice-mark--checked' : ''}"></span><span>${escapeHtml(t('editor.preview.pdf.yes'))}</span></span><span class="pdf-block__boolean-option"><span class="pdf-block__choice-mark${no ? ' pdf-block__choice-mark--checked' : ''}"></span><span>${escapeHtml(t('editor.preview.pdf.no'))}</span></span></span></div>${helpBelowHtml(block)}</div>`
  }

  if (block.renderType === 'rating') {
    const max = Math.min(Math.max(Number(block.ratingMax) || Number(block.options?.length) || 5, 3), 10)
    const value = Number(block.answer) || 0
    const stars = Array.from({ length: max }, (_, i) => {
      const active = i < value
      return `<span class="pdf-block__rating-star${active ? ' pdf-block__rating-star--active' : ''}">${active ? '\u2605' : '\u2606'}</span>`
    }).join('')
    return `<div class="pdf-block${widthClass}">${helpAboveHtml(block)}<div class="pdf-block__row">${inlineLabelHtml(block)}<span class="pdf-block__rating">${stars}</span></div>${helpBelowHtml(block)}</div>`
  }

  if (block.renderType === 'scale') {
    let steps
    if (Number.isFinite(block.scaleMin) && Number.isFinite(block.scaleMax)) {
      const step = Number(block.scaleStep) > 0 ? Number(block.scaleStep) : 1
      steps = scaleValues(block.scaleMin, block.scaleMax, step, 12)
    }
    if (!steps || steps.length < 2) {
      const max = (block.options?.length && block.options.length >= 3) ? Math.min(block.options.length, 10) : 5
      steps = Array.from({ length: max }, (_, i) => i + 1)
    }
    const pills = steps.map((s) => {
      const active = Number(block.answer) === s ? ' pdf-block__scale-pill--active' : ''
      return `<span class="pdf-block__scale-pill${active}">${s}</span>`
    }).join('')
    return `<div class="pdf-block${widthClass}">${helpAboveHtml(block)}<div class="pdf-block__row">${inlineLabelHtml(block)}<span class="pdf-block__scale" dir="ltr">${pills}</span></div>${scaleEndpointsHtml(block)}${helpBelowHtml(block)}</div>`
  }

  if (block.renderType === 'textarea') {
    const body = hasAnswer(block)
      ? `<p class="pdf-block__line pdf-block__line--filled">${autoLines(formatAnswer(block))}</p>`
      : isBlankInSubmission(block)
        ? `<p class="pdf-block__line pdf-block__line--filled">${emptyAnswerHtml(t)}</p>`
        : '<span class="pdf-block__line"></span><span class="pdf-block__line"></span><span class="pdf-block__line"></span>'
    return `<div class="pdf-block${widthClass}">${stackedLabelHtml(block, t)}${helpAboveHtml(block)}<div class="pdf-block__lines">${body}</div>${helpBelowHtml(block)}</div>`
  }

  if (block.renderType === 'signature') {
    const sig = resolveSignatureImageSource(block?.answer)
    const filename = resolveSignatureFileName(block?.answer)
    const stampHtml = stampedSignatureHtml(block, sig, t)
    if (stampHtml) {
      return `<div class="pdf-block${widthClass}">${stackedLabelHtml(block)}${helpAboveHtml(block)}${stampHtml}${helpBelowHtml(block)}</div>`
    }
    const signatureBody = sig
      ? `<img class="pdf-block__signature-image" src="${escapeHtml(sig)}" alt="${escapeHtml(t('editor.preview.pdf.signature_caption'))}" />`
      : filename
        ? `<div class="pdf-block__signature-file" dir="auto">${escapeHtml(filename)}</div>`
        : isBlankInSubmission(block)
          ? `<div class="pdf-block__signature-file">${emptyAnswerHtml(t)}</div>`
          : '<div class="pdf-block__signature-line"></div>'
    // The `__ / __ / ____` date skeleton is a place for a hand-written signing
    // date. A submission copy already carries its submitted-at stamp in the page
    // header, so the skeleton would just invite someone to alter the record.
    const captionDate = block.isSubmission
      ? ''
      : `<span class="pdf-block__signature-caption-date">${escapeHtml(t('editor.preview.pdf.date_label'))}: <span dir="ltr">____ / ____ / ________</span></span>`
    return `<div class="pdf-block${widthClass}">${stackedLabelHtml(block)}${helpAboveHtml(block)}<div class="pdf-block__signature">${signatureBody}<div class="pdf-block__signature-caption"><span>${escapeHtml(t('editor.preview.pdf.signature_caption'))}</span>${captionDate}</div></div>${helpBelowHtml(block)}</div>`
  }

  if (block.renderType === 'file') {
    const entries = fileEntries(block)
    const images = entries.filter((entry) => entry.src)
    const documents = entries.filter((entry) => !entry.src)
    // Photos share a row, so each figure is narrowed to an exact fraction of
    // the width — otherwise one wide image pushes the rest onto rows the
    // pagination model never charged for.
    const { modifier } = pdfFileGalleryLayout(images.length)
    const figureClass = modifier ? `pdf-block__file-figure ${modifier}` : 'pdf-block__file-figure'
    const gallery = images.length
      ? `<div class="pdf-block__file-gallery">${images.map((entry) => `<figure class="${figureClass}"><img class="pdf-block__file-image" src="${escapeHtml(entry.src)}" alt="${escapeHtml(entry.name || block.name || '')}" /></figure>`).join('')}</div>`
      : ''
    const chips = documents.length
      ? `<ul class="pdf-block__file-list">${documents.map((entry) => `<li class="pdf-block__file"><span class="pdf-block__file-icon" aria-hidden="true">⎘</span><span class="pdf-block__file-label" dir="auto">${escapeHtml(entry.name)}</span></li>`).join('')}</ul>`
      : ''
    const body = gallery || chips
      ? `${gallery}${chips}`
      : isBlankInSubmission(block)
        ? `<div class="pdf-block__file">${emptyAnswerHtml(t)}</div>`
        : `<div class="pdf-block__file"><span class="pdf-block__file-icon" aria-hidden="true">⎘</span><span class="pdf-block__file-label">${escapeHtml(t('editor.preview.pdf.file_placeholder'))}</span></div>`
    return `<div class="pdf-block${widthClass}">${stackedLabelHtml(block)}${helpAboveHtml(block)}${body}${helpBelowHtml(block)}</div>`
  }

  if (block.renderType === 'matrix') {
    const rows = Array.isArray(block.rows) ? block.rows.filter(Boolean) : []
    const cols = Array.isArray(block.columns) ? block.columns.filter((c) => c !== undefined && c !== null) : []
    const matrixAnswer = block.answer && typeof block.answer === 'object' ? block.answer : {}
    const head = `<thead><tr><th></th>${cols.map((c) => `<th>${autoText(String(c))}</th>`).join('')}</tr></thead>`
    const body = `<tbody>${rows.map((r) => {
      const tds = cols.map((c) => {
        const checked = String(matrixAnswer[r] ?? '') === String(c) ? ' pdf-block__choice-mark--checked' : ''
        return `<td><span class="pdf-block__choice-mark pdf-block__choice-mark--radio${checked}"></span></td>`
      }).join('')
      return `<tr><th scope="row">${autoText(String(r))}</th>${tds}</tr>`
    }).join('')}</tbody>`
    return `<div class="pdf-block${widthClass}">${stackedLabelHtml(block)}${helpAboveHtml(block)}<table class="pdf-block__matrix">${head}${body}</table>${helpBelowHtml(block)}</div>`
  }

  // A repeatable group prints as the table it becomes downstream: one column
  // per child field, one row per entry. That is the shape the owner meets in
  // the spreadsheet this PDF is the paper record behind, and the only shape
  // that survives twenty allocations without becoming a page of prose.
  if (block.renderType === 'repeater') {
    const columns = Array.isArray(block.repeaterColumns) ? block.repeaterColumns : []
    const entries = Array.isArray(block.repeaterRows) ? block.repeaterRows : []
    const head = `<thead><tr><th class="pdf-block__repeater-index">#</th>${columns
      .map((column) => `<th>${autoText(column.label || '')}</th>`).join('')}</tr></thead>`

    // A blank printable form has nothing to report, so it prints writing rows
    // for somebody to fill in by hand rather than an empty header.
    const printedRows = entries.length > 0
      ? entries.map((entry) => {
        const extra = Array.isArray(entry.extra) && entry.extra.length > 0
          ? ` <span class="pdf-block__repeater-extra">${autoText(entry.extra.join(', '))}</span>`
          : ''
        const cells = columns.map((column, index) => {
          const text = entry.cells?.[index] || ''
          const tail = index === columns.length - 1 ? extra : ''
          return `<td>${text ? autoText(text) : ''}${tail}</td>`
        }).join('')
        return `<tr><th scope="row" class="pdf-block__repeater-index">${escapeHtml(String(entry.position))}</th>${cells}</tr>`
      })
      : (block.isSubmission
        ? []
        : Array.from({ length: PDF_REPEATER_BLANK_ROWS }, (_, index) => (
          `<tr><th scope="row" class="pdf-block__repeater-index">${index + 1}</th>${
            columns.map(() => '<td></td>').join('')}</tr>`
        )))

    if (printedRows.length === 0) {
      return `<div class="pdf-block${widthClass}">${stackedLabelHtml(block, t)}${helpHtml(block)}<div class="pdf-block__repeater-empty">${emptyAnswerHtml(t)}</div></div>`
    }

    const total = block.repeaterTotal
    const foot = total
      ? `<tfoot><tr><th class="pdf-block__repeater-index"></th><th class="pdf-block__repeater-total" colspan="${Math.max(1, columns.length)}"><span dir="auto">${escapeHtml(total.label || t('editor.preview.pdf.repeater_total'))}</span>: <span dir="ltr">${escapeHtml(total.formatted)}</span></th></tr></tfoot>`
      : ''

    return `<div class="pdf-block${widthClass}">${stackedLabelHtml(block, t)}${helpHtml(block)}<table class="pdf-block__repeater">${head}<tbody>${printedRows.join('')}</tbody>${foot}</table></div>`
  }

  if (block.renderType === 'payment') {
    let details
    if (hasPaymentDetails(block)) {
      const parts = []
      const amount = paymentAmountLabel(block, isRtl)
      if (amount) {
        parts.push(`<p class="pdf-block__payment-label">${escapeHtml(t('editor.preview.pdf.payment_amount_label'))}: <span dir="auto">${escapeHtml(amount)}</span></p>`)
      }
      if (paymentReference(block)) {
        parts.push(`<p class="pdf-block__payment-label">${escapeHtml(t('editor.preview.pdf.payment_reference_label'))}: <span dir="ltr">${escapeHtml(paymentReference(block))}</span></p>`)
      }
      const statusLabel = paymentStatusLabel(block, t)
      if (statusLabel) {
        parts.push(`<p class="pdf-block__payment-label">${escapeHtml(t('editor.preview.pdf.payment_status_label'))}: ${autoText(statusLabel)}</p>`)
      }
      details = parts.join('')
    } else {
      details = isBlankInSubmission(block)
        ? `<p class="pdf-block__payment-label">${emptyAnswerHtml(t)}</p>`
        : `<p class="pdf-block__payment-label">${escapeHtml(t('editor.preview.pdf.payment_placeholder'))}</p>`
    }
    return `<div class="pdf-block${widthClass}">${stackedLabelHtml(block)}${helpAboveHtml(block)}<div class="pdf-block__payment">${details}</div>${helpBelowHtml(block)}</div>`
  }

  if (block.renderType === 'barcode') {
    const value = barcodeSubmissionValue(block)
    const body = value
      ? `<div class="pdf-block__row"><span class="pdf-block__line pdf-block__line--filled pdf-block__line--ltr" dir="ltr">${escapeHtml(value)}</span></div>`
      : isBlankInSubmission(block)
        ? `<div class="pdf-block__row"><span class="pdf-block__line pdf-block__line--filled">${emptyAnswerHtml(t)}</span></div>`
        : `<div class="pdf-block__barcode"><span class="pdf-block__barcode-label">${escapeHtml(block.rawType === 'qrcode' ? t('editor.preview.pdf.qrcode_placeholder') : t('editor.preview.pdf.barcode_placeholder'))}</span></div>`
    return `<div class="pdf-block${widthClass}">${stackedLabelHtml(block)}${helpAboveHtml(block)}${body}${helpBelowHtml(block)}</div>`
  }

  if (block.renderType === 'date') {
    const body = isBlankInSubmission(block)
      ? `<span class="pdf-block__line pdf-block__line--filled">${emptyAnswerHtml(t)}</span>`
      : dateBoxesHtml(block)
    return `<div class="pdf-block${widthClass}">${helpAboveHtml(block)}<div class="pdf-block__row">${inlineLabelHtml(block)}${body}</div>${helpBelowHtml(block)}</div>`
  }

  // Default inline field: label * ____________
  const lineClass = hasAnswer(block) ? ' pdf-block__line--filled' : ''
  const ltrClass = block.isLtrValue ? ' pdf-block__line--ltr' : ''
  const dirAttr = block.isLtrValue ? ' dir="ltr"' : ''
  const rawAnswer = hasAnswer(block) ? formatAnswer(block) : ''
  const masked = block.secret && rawAnswer ? '•'.repeat(Math.min(String(rawAnswer).length, 12)) : rawAnswer
  // Type-gated LTR fields (email/url/phone/number) already carry `dir="ltr"`
  // on the line itself; everything else is free text and resolves its own.
  const lineContent = masked === '' || block.isLtrValue ? escapeHtml(masked) : autoLines(masked)
  if (isBlankInSubmission(block)) {
    return `<div class="pdf-block${widthClass}">${helpAboveHtml(block)}<div class="pdf-block__row">${inlineLabelHtml(block)}<span class="pdf-block__line pdf-block__line--filled">${emptyAnswerHtml(t)}</span></div>${helpBelowHtml(block)}</div>`
  }
  return `<div class="pdf-block${widthClass}">${helpAboveHtml(block)}<div class="pdf-block__row">${inlineLabelHtml(block)}<span class="pdf-block__line${lineClass}${ltrClass}"${dirAttr}>${lineContent}</span></div>${helpBelowHtml(block)}</div>`
}

/**
 * The page's own surface: the letterhead's margins and artwork, or the paper
 * colour taken from the form's page background. A form with neither gets no
 * class and no style, so its pages stay exactly what they were.
 */
const pageSurface = (doc) => {
  const style = pdfPageSurfaceStyle(doc.letterhead || null, doc.paper || null, cssUrl)
  let classes = ''
  if (doc.letterhead) classes = ' pdf-page--letterhead'
  else if (doc.paper) classes = ' pdf-page--paper'
  return { classes, style: style ? ` style="${escapeHtml(style)}"` : '' }
}

/**
 * A composed letterhead's header and footer, drawn in the page margins it
 * reserved. Artwork needs none: the artwork is the page's background.
 * `measuredPagination.js` copies both onto every page it adds.
 */
const letterheadChrome = (doc) => {
  const letterhead = doc.letterhead
  if (!letterhead || letterhead.mode !== 'composed') return { head: '', foot: '' }
  const ruleClass = letterhead.rule ? ' pdf-letterhead--rule' : ''
  const ruleStyle = letterhead.rule && letterhead.ruleColor ? ` style="--pdf-letterhead-rule:${escapeHtml(letterhead.ruleColor)}"` : ''
  const align = ` pdf-letterhead--${escapeHtml(letterhead.align)}`
  let head = ''
  if (letterhead.hasHeader) {
    const logo = letterhead.logo ? `<img class="pdf-letterhead__logo" src="${escapeHtml(letterhead.logo)}" alt="" />` : ''
    const name = letterhead.name ? `<span class="pdf-letterhead__name" dir="auto">${escapeHtml(letterhead.name)}</span>` : ''
    head = `<div class="pdf-letterhead pdf-letterhead--head${align}${ruleClass}" data-pdf-page-chrome="head"${ruleStyle}>${logo}${name}</div>`
  }
  const foot = letterhead.hasFooter
    ? `<div class="pdf-letterhead pdf-letterhead--foot${align}${ruleClass}" data-pdf-page-chrome="foot"${ruleStyle}><span class="pdf-letterhead__contact" dir="auto">${escapeHtml(letterhead.contact)}</span></div>`
    : ''
  return { head, foot }
}

const renderPage = (blocks, pageIndex, totalPages, doc, t) => {  let meta = ''
  if (pageIndex === 0) {
    const left = doc.isSubmission
      ? `<span class="pdf-page__meta-badge">${escapeHtml(t('editor.preview.pdf.submission_badge'))}</span>`
      : `<span>${escapeHtml(t('editor.preview.pdf.document_label'))}</span>`
    const center = doc.fingerprint
      ? `<span class="pdf-page__meta-id">${escapeHtml(doc.fingerprint)}</span>`
      : '<span></span>'
    const stamp = doc.isSubmission
      ? formatPdfTimestamp(doc.submittedAt, doc.isRtl) || '—'
      : new Date().toLocaleDateString(doc.isRtl ? 'he-IL' : 'en-GB')
    const right = doc.isSubmission
      ? `<span class="pdf-page__meta-submitted" dir="auto">${escapeHtml(stamp)}</span>`
      : `<span dir="auto">${escapeHtml(stamp)}</span>`
    meta = `<div class="pdf-page__meta">${left}${center}${right}</div>`
  }

  const brandParts = []
  if (doc.cover) {
    // The cover is wrapped in a fixed-height frame so the author's zoom has
    // something to clip against and the tint has something to cover, exactly
    // as on the web form.
    const frameStyle = styleObjectToString(pdfCoverFrameStyle(doc.coverSettings))
    const coverStyle = styleObjectToString(pdfCoverImageStyle(doc.coverSettings))
    const tint = pdfCoverOverlayColor(doc.coverSettings)
    const tintHtml = tint
      ? `<span class="pdf-page__cover-tint" style="background-color:${escapeHtml(tint)};"></span>`
      : ''
    brandParts.push(`<span class="pdf-page__cover-frame" style="${escapeHtml(frameStyle)}"><img class="pdf-page__cover" src="${escapeHtml(doc.cover)}" style="${escapeHtml(coverStyle)}" alt="" />${tintHtml}</span>`)
  }
  if (doc.logo) {
    const logoStyle = styleObjectToString(pdfLogoStyle(doc.logoSettings))
    brandParts.push(`<img class="pdf-page__logo" src="${escapeHtml(doc.logo)}" style="${escapeHtml(logoStyle)}" alt="${escapeHtml(doc.title || '')}" />`)
  }
  const brandHtml = brandParts.length
    ? `<div class="pdf-page__brand">${brandParts.join('')}</div>`
    : ''

  const headerHtml = pageIndex === 0
    ? `${meta}<div class="pdf-page__header">${brandHtml}<p class="pdf-page__title">${autoText(doc.title || t('editor.preview.pdf.untitled_form'))}</p>${doc.description ? (() => { const desc = sanitizePdfDescription(doc.description, { title: doc.title || '' }); return desc ? `<div class="pdf-page__description">${desc}</div>` : '' })() : ''}</div>`
    : ''

  const visibleBlocks = stripLeadingDivider(blocks, pageIndex)
  const body = visibleBlocks.length
    ? visibleBlocks.map((b) => renderBlock(b, t, !!doc.isRtl)).join('')
    : `<p class="pdf-block__help">${escapeHtml(t('editor.preview.pdf.empty'))}</p>`

  const footer = `<div class="pdf-page__footer">
    <span class="pdf-page__footer-title">${autoText(doc.title || t('editor.preview.pdf.untitled_form'))}</span>
    <span class="pdf-page__footer-fingerprint">${escapeHtml(doc.fingerprint || '')}</span>
    <span class="pdf-page__footer-pages">${escapeHtml(t('editor.preview.pdf.page_counter', { page: pageIndex + 1, total: totalPages }))}</span>
  </div>`

  const surface = pageSurface(doc)
  const chrome = letterheadChrome(doc)
  return `<section class="pdf-page${surface.classes}" ${PDF_RUN_ATTR}="${escapeHtml(String(doc.pageRuns?.[pageIndex] ?? 0))}"${surface.style}>${chrome.head}${headerHtml}<div class="pdf-page__body">${body}</div>${footer}${chrome.foot}</section>`
}

// Format an ISO timestamp for the completion certificate. Returns '' for
// missing/invalid input so callers can skip the row entirely.
const formatCertificateStamp = (iso, isRtl) => {
  return formatPdfTimestamp(iso, isRtl, 'long')
}

// One <dt>/<dd> pair in the certificate details grid. Skips empty values so
// the certificate only ever shows evidence that was actually captured.
// `ltr` is reserved for structurally-Latin evidence (reference, IP, user
// agent); everything else resolves its own direction so localized stamps are
// not reordered.
const certificateRow = (label, value, { mono = false, ltr = false, html = false } = {}) => {
  if (!value) return ''
  const valueClass = `pdf-certificate__value${mono ? ' pdf-certificate__value--mono' : ''}`
  const dirAttr = ltr ? ' dir="ltr"' : ' dir="auto"'
  const valueHtml = html ? value : escapeHtml(value)
  return `<div class="pdf-certificate__row"><dt class="pdf-certificate__label">${escapeHtml(label)}</dt><dd class="${valueClass}"${dirAttr}>${valueHtml}</dd></div>`
}

/**
 * A signature drawn over a company stamp ("חתימה וחותמת"), in the stamp box:
 * the signer's whole sheet at its own proportions, about 10 cm wide, on the
 * signing line. A blank form prints the empty box, with room to stamp and
 * sign by hand. Returns '' when the block is not a stamp box, or when a
 * response's copy has no picture to put in it (it prints as any signature).
 */
const stampedSignatureHtml = (block, source, t) => {
  if (!block?.stamped) return ''
  const caption = `<div class="pdf-block__signature-caption"><span>${escapeHtml(t('editor.preview.pdf.stamp_caption'))}</span>${block.isSubmission ? '' : `<span class="pdf-block__signature-caption-date">${escapeHtml(t('editor.preview.pdf.date_label'))}: <span dir="ltr">____ / ____ / ________</span></span>`}</div>`
  if (source) {
    return `<div class="pdf-block__signature pdf-block__signature--stamped"><div class="pdf-block__stamp-box"><img class="pdf-block__stamp-image" src="${escapeHtml(source)}" alt="${escapeHtml(t('editor.preview.pdf.stamp_caption'))}" /></div>${caption}</div>`
  }
  if (block.isSubmission) return ''
  return `<div class="pdf-block__signature pdf-block__signature--stamped"><div class="pdf-block__stamp-box pdf-block__stamp-box--blank"><span class="pdf-block__stamp-hint">${escapeHtml(t('editor.preview.pdf.stamp_area'))}</span></div>${caption}</div>`
}

/**
 * Render the secure electronic-signature completion certificate as a final
 * standalone page. Returns '' when the document carries no signature evidence
 * (blank-form previews and unsigned submissions), so the page only appears
 * when there is a real, verifiable signing trail to certify.
 *
 * `counter` numbers its footer as the file's last page, which is what every
 * PDF viewer calls it. Without one the footer names the page instead: an
 * uploaded document keeps its own page numbers, and Formy adds none to it.
 */
const renderCertificatePage = (doc, t, counter = null) => {
  const evidence = doc?.signatureEvidence
  if (!evidence) return ''
  const isRtl = !!doc.isRtl

  // Both of these interleave Latin atoms (an email, a version tag) with a
  // localized timestamp that is Hebrew under `he-IL`. Isolate the Latin parts
  // individually rather than forcing the whole row LTR, which used to scramble
  // the Hebrew stamp.
  const consent = evidence.consent
  const consentValue = consent
    ? [escapeHtml(t('editor.preview.pdf.certificate.consent_accepted')), consent.version ? ltrAtom(consent.version) : '', escapeHtml(formatCertificateStamp(consent.recordedAt, isRtl))]
        .filter(Boolean)
        .join(' · ')
    : null

  const identity = evidence.identity
  const identityValue = identity
    ? [identity.email ? ltrAtom(identity.email) : '', escapeHtml(formatCertificateStamp(identity.verifiedAt, isRtl))].filter(Boolean).join(' · ')
    : null

  const rows = [
    certificateRow(t('editor.preview.pdf.certificate.label_document'), doc.title || t('editor.preview.pdf.untitled_form')),
    certificateRow(t('editor.preview.pdf.certificate.label_reference'), evidence.reference || doc.fingerprint, { mono: true, ltr: true }),
    certificateRow(t('editor.preview.pdf.certificate.label_signed_at'), formatCertificateStamp(evidence.signedAt, isRtl)),
    certificateRow(t('editor.preview.pdf.certificate.label_received_at'), formatCertificateStamp(evidence.submittedAt, isRtl)),
    identityValue ? certificateRow(t('editor.preview.pdf.certificate.label_identity'), identityValue, { html: true }) : '',
    certificateRow(t('editor.preview.pdf.certificate.label_ip'), evidence.ipAddress, { mono: true, ltr: true }),
    certificateRow(t('editor.preview.pdf.certificate.label_device'), evidence.userAgent, { ltr: true }),
    consentValue ? certificateRow(t('editor.preview.pdf.certificate.label_consent'), consentValue, { html: true }) : '',
    renderCertificateStamps(evidence.stamps, t),
  ].filter(Boolean).join('')

  const algoLabel = (evidence.hashAlgorithm || 'sha256').toUpperCase()
  const hashBlock = evidence.documentHash
    ? `<div class="pdf-certificate__hash"><p class="pdf-certificate__hash-label">${escapeHtml(t('editor.preview.pdf.certificate.label_hash'))} <span dir="ltr">(${escapeHtml(algoLabel)})</span></p><p class="pdf-certificate__hash-value" dir="ltr">${escapeHtml(evidence.documentHash)}</p><p class="pdf-certificate__hash-note">${escapeHtml(t('editor.preview.pdf.certificate.hash_note'))}</p></div>`
    : ''

  const auditBlock = renderCertificateAudit(evidence.auditTrail, isRtl, t)
  const chainBlock = renderCertificateChain(evidence.participants, isRtl, t)
  const skippedBlock = renderCertificateSkipped(evidence.skippedSteps, t)
  const annualReportBlock = renderAnnualReportSigningPath(evidence.annualReport, isRtl, t)

  const verifyBlock = doc.verifyUrl
    ? `<p class="pdf-certificate__verify">${escapeHtml(t('editor.preview.pdf.certificate.verify_note'))} <span class="pdf-certificate__verify-url" dir="ltr">${escapeHtml(doc.verifyUrl)}</span></p>`
    : ''

  const stamp = formatCertificateStamp(evidence.signedAt, isRtl)
  const meta = `<div class="pdf-page__meta"><span class="pdf-page__meta-badge">${escapeHtml(t('editor.preview.pdf.certificate.badge'))}</span><span class="pdf-page__meta-id">${escapeHtml(doc.fingerprint || '')}</span>${stamp ? `<span class="pdf-page__meta-submitted" dir="auto">${escapeHtml(stamp)}</span>` : '<span></span>'}</div>`

  const footer = `<div class="pdf-page__footer">
    <span class="pdf-page__footer-title">${autoText(doc.title || t('editor.preview.pdf.untitled_form'))}</span>
    <span class="pdf-page__footer-fingerprint">${escapeHtml(doc.fingerprint || '')}</span>
    <span class="pdf-page__footer-pages">${escapeHtml(counter ? t('editor.preview.pdf.page_counter', counter) : t('editor.preview.pdf.certificate.badge'))}</span>
  </div>`

  // The signature record is a page of the organisation's document like any
  // other, so it is printed on the same paper.
  const surface = pageSurface(doc)
  const chrome = letterheadChrome(doc)
  return `<section class="pdf-page pdf-page--certificate${surface.classes}"${surface.style} data-pdf-continued="${escapeHtml(t('editor.preview.pdf.continued'))}">${chrome.head}${meta}<div class="pdf-page__header"><p class="pdf-page__title">${escapeHtml(t('editor.preview.pdf.certificate.title'))}</p></div><div class="pdf-page__body pdf-certificate__body"><p class="pdf-certificate__intro">${escapeHtml(t('editor.preview.pdf.certificate.intro'))}</p><dl class="pdf-certificate__grid">${rows}</dl>${hashBlock}${chainBlock}${skippedBlock}${auditBlock}${annualReportBlock}<p class="pdf-certificate__legal">${escapeHtml(t('editor.preview.pdf.certificate.legal_note'))}</p>${verifyBlock}</div>${footer}${chrome.foot}</section>`
}

// How the signer got the stamp. Literal keys, so the locale test sees them.
const stampSourceLabel = (source, t) => {
  if (source === 'photo') return t('editor.preview.pdf.certificate.stamps.source_photo')
  if (source === 'upload') return t('editor.preview.pdf.certificate.stamps.source_upload')
  if (source === 'maker') return t('editor.preview.pdf.certificate.stamps.source_maker')
  if (source === 'remembered') return t('editor.preview.pdf.certificate.stamps.source_remembered')
  return ''
}

// The digest moves to its own line whole rather than leave a character behind.
const stampHashHtml = (hash, className = 'pdf-certificate__chain-stamp-hash') => `<span class="${className}" dir="ltr">SHA-256 <span class="pdf-certificate__stamp-digest">${escapeHtml(hash)}</span></span>`

/**
 * The company stamps the respondent signed over, one row each among the
 * signing facts: a copy of the stamp as stored, large enough to read, then
 * the field, who applied it (the signer, always), how they got it, and the
 * hash of the stored file. When it happened is the stamp line of the audit
 * trail below. Three short lines beside the image, so a single signer's
 * certificate still fits on one sheet.
 */
const renderCertificateStamps = (stamps, t) => {
  if (!Array.isArray(stamps) || stamps.length === 0) return ''

  return stamps.map((stamp) => {
    const detail = [
      escapeHtml(t('editor.preview.pdf.certificate.stamps.applied_by_signer')),
      stamp.source ? escapeHtml(stampSourceLabel(stamp.source, t)) : '',
    ].filter(Boolean).join(' · ')
    const image = stamp.image
      ? `<span class="pdf-certificate__stamp-image"><img src="${escapeHtml(stamp.image)}" alt="" /></span>`
      : ''
    const field = stamp.fieldName
      ? `<span class="pdf-certificate__stamp-field">${autoText(stamp.fieldName)}</span>`
      : ''
    const hash = stamp.stampSha256 ? stampHashHtml(stamp.stampSha256, 'pdf-certificate__stamp-hash') : ''
    const value = `<span class="pdf-certificate__stamp">${image}<span class="pdf-certificate__stamp-text">${field}<span class="pdf-certificate__audit-time">${detail}</span>${hash}</span></span>`
    return certificateRow(t('editor.preview.pdf.certificate.stamps.row_label'), value, { html: true })
  }).join('')
}

// A signer in the round who signed over their company stamp. Their signature
// below is the stamp and signature together (or their typed name over the
// stamp), and the time above is when they signed; this line says which of the
// two it is, how the stamp got there and which image it was.
const renderChainStamp = (participant, t) => {
  const stamp = participant.stamp
  if (!stamp) return ''
  const line = [
    escapeHtml(stamp.typed
      ? t('editor.preview.pdf.certificate.stamps.chain_line_typed')
      : t('editor.preview.pdf.certificate.stamps.chain_line')),
    stamp.source ? escapeHtml(stampSourceLabel(stamp.source, t)) : '',
  ].filter(Boolean).join(' · ')
  return `<span class="pdf-certificate__audit-time">${line}</span>${stamp.stampSha256 ? stampHashHtml(stamp.stampSha256) : ''}`
}

/**
 * Render the approval chain on the certificate.
 *
 * Without this the certificate describes only the first signature and omits
 * the managers whose approval is the reason the document took effect — which
 * is exactly what a dispute turns on. Each row is self-contained (who, what
 * they were asked to do, what they decided, when, from where) so a printed
 * page stands on its own.
 */
const renderChainSignature = (participant) => {
  const value = participant.signature

  if (!value) return ''

  if (participant.signatureKind === 'typed' || value.startsWith('typed:')) {
    const name = autoText(value.replace(/^typed:/, ''))
    // A typed name over a stamp: the stored stamp, with the name across it.
    if (participant.stamp?.image) {
      return `<span class="pdf-certificate__typed-stamp"><img src="${escapeHtml(participant.stamp.image)}" alt="" /><span class="pdf-certificate__typed-stamp-name">${name}</span></span>`
    }
    return `<span class="pdf-certificate__audit-time">${name}</span>`
  }

  // An explicit allowlist of raster formats rather than "any data:image/".
  // The signature pad only ever produces PNG, and `data:image/svg+xml` is a
  // document format with its own script and external-reference semantics —
  // not something to embed from a value a participant posted.
  if (!/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(value)) return ''

  const stamped = participant.stamp ? ' pdf-certificate__audit-signature--stamped' : ''
  return `<span class="pdf-certificate__audit-signature${stamped}"><img src="${escapeHtml(value)}" alt="" /></span>`
}

// Each channel a code can travel over has its own sentence. Literal keys, so
// the locale test can see every one of them.
const chainCodeLabel = (method, t) => {
  if (method === 'sms_otp') return t('editor.preview.pdf.certificate.chain.code_sms')
  if (method === 'whatsapp_otp') return t('editor.preview.pdf.certificate.chain.code_whatsapp')
  return t('editor.preview.pdf.certificate.chain.code_email')
}

const chainNote = (text) => `<span class="pdf-certificate__audit-time">${escapeHtml(text)}</span>`

// The one-time code this person confirmed: how it travelled, where to (masked)
// and when. A code that reached a mailbox several signers use cannot say which
// of them signed, and the certificate says so rather than letting the code
// read as a link to one person.
const renderChainVerification = (participant, isRtl, t) => {
  const verification = participant.verification
  if (!verification) return ''

  const stamp = formatCertificateStamp(verification.verifiedAt, isRtl)
  const line = [
    escapeHtml(chainCodeLabel(verification.method, t)),
    verification.destination ? ltrAtom(verification.destination) : '',
    stamp ? `<span dir="auto">${escapeHtml(stamp)}</span>` : '',
  ].filter(Boolean).join(' · ')

  const notes = []
  if (verification.method === 'email_otp' && verification.fallback) {
    notes.push(chainNote(t('editor.preview.pdf.certificate.chain.code_fallback')))
  }
  if (verification.sharedMailbox) {
    notes.push(chainNote(t('editor.preview.pdf.certificate.chain.code_shared_mailbox')))
  }

  return `<span class="pdf-certificate__audit-time">${line}</span>${notes.join('')}`
}

// The name a signer typed and declared to be their own, on a document sent to
// an address other signers share. Printed with whether it matched the name the
// step was set up for, and with what it is: the signer's statement.
const renderChainStatement = (participant, isRtl, t) => {
  const statement = participant.identityStatement
  if (!statement) return ''

  let match = ''
  if (statement.matchesExpected === true) {
    match = escapeHtml(t('editor.preview.pdf.certificate.chain.statement_matches'))
  } else if (statement.matchesExpected === false && statement.expectedName) {
    match = `${escapeHtml(t('editor.preview.pdf.certificate.chain.statement_mismatch'))} ${autoText(statement.expectedName)}`
  }

  const stamp = formatCertificateStamp(statement.declaredAt, isRtl)
  const line = [
    `${escapeHtml(t('editor.preview.pdf.certificate.chain.statement'))} ${autoText(statement.typedName)}`,
    match,
    stamp ? `<span dir="auto">${escapeHtml(stamp)}</span>` : '',
  ].filter(Boolean).join(' · ')

  return `<span class="pdf-certificate__audit-time">${line}</span>${chainNote(t('editor.preview.pdf.certificate.chain.statement_note'))}`
}

/**
 * Optional steps the round passed over because the form named nobody for
 * them. Without this list a reader of the certificate sees a gap in the
 * order and cannot tell a skipped step from a signer who went missing.
 */
const renderCertificateSkipped = (skipped, t) => {
  if (!Array.isArray(skipped) || skipped.length === 0) return ''

  const rows = skipped.map((step) => {
    const label = step.label || t('editor.preview.pdf.certificate.chain.skipped_unnamed')
    return `<li class="pdf-certificate__audit-item"><span class="pdf-certificate__audit-step">${autoText(label)}</span><span class="pdf-certificate__audit-time">${escapeHtml(t('editor.preview.pdf.certificate.chain.skipped_reason'))}</span></li>`
  }).join('')

  return `<div class="pdf-certificate__audit"><p class="pdf-certificate__hash-label">${escapeHtml(t('editor.preview.pdf.certificate.chain.skipped_title'))}</p><ul class="pdf-certificate__audit-list">${rows}</ul></div>`
}

const renderCertificateChain = (participants, isRtl, t) => {
  if (!Array.isArray(participants) || participants.length === 0) return ''

  // Filtered here as well as in the model. Listing someone who never answered
  // beside people who signed reads as though they took part, and this is a
  // legal artifact — it must not depend on every upstream caller having
  // normalized its input first.
  const acted = participants.filter((participant) => participant && participant.decidedAt)

  if (acted.length === 0) return ''

  const rows = acted.map((participant, index) => {
    const who = [participant.name, participant.email].filter(Boolean)
    const whoHtml = [
      participant.name ? autoText(participant.name) : '',
      participant.email ? ltrAtom(participant.email) : '',
    ].filter(Boolean).join(' · ')

    const actionLabel = t(`editor.preview.pdf.certificate.chain.action_${participant.action}`)
    const decisionLabel = t(`editor.preview.pdf.certificate.chain.decision_${participant.decision}`)
    const stamp = formatCertificateStamp(participant.decidedAt, isRtl)

    const detail = [
      escapeHtml(actionLabel),
      escapeHtml(decisionLabel),
      stamp ? `<span dir="auto">${escapeHtml(stamp)}</span>` : '',
      participant.ipAddress ? ltrAtom(participant.ipAddress) : '',
    ].filter(Boolean).join(' · ')

    const comment = participant.comment
      ? `<span class="pdf-certificate__audit-time">${autoText(participant.comment)}</span>`
      : ''

    // The signature itself, so the certificate is evidence rather than an
    // assertion that evidence exists. A typed name is rendered as text
    // because claiming it was drawn would misdescribe how it was given.
    const signature = renderChainSignature(participant)
    const verification = renderChainVerification(participant, isRtl, t)
    const statement = renderChainStatement(participant, isRtl, t)
    const stampLine = renderChainStamp(participant, t)
    const shared = participant.sharedEmail
      ? chainNote(t('editor.preview.pdf.certificate.chain.shared_email'))
      : ''
    const notes = `${shared}${verification}${statement}${stampLine}`
    const notesHtml = notes ? `<span class="pdf-certificate__chain-notes">${notes}</span>` : ''

    return `<li class="pdf-certificate__audit-item"><span class="pdf-certificate__audit-step">${escapeHtml(String(index + 1))}. ${whoHtml || escapeHtml(who.join(' '))}</span><span class="pdf-certificate__audit-time">${detail}</span>${notesHtml}${comment}${signature}</li>`
  }).join('')

  // A certificate that cannot state whether the record is intact is an
  // assertion by a database. Say it either way, and say it plainly when the
  // answer is no.
  const intact = acted.every((participant) => participant.chainIntact !== false)
  const verdict = `<p class="pdf-certificate__hash-note">${escapeHtml(
    t(intact ? 'editor.preview.pdf.certificate.chain.intact' : 'editor.preview.pdf.certificate.chain.broken'),
  )}</p>`

  return `<div class="pdf-certificate__audit"><p class="pdf-certificate__hash-label">${escapeHtml(t('editor.preview.pdf.certificate.chain.title'))}</p><ol class="pdf-certificate__audit-list">${rows}</ol>${verdict}</div>`
}

/**
 * Render the signing-journey audit trail as a compact, tamper-evident timeline
 * on the certificate. Returns '' when there is no trail to show.
 */
const renderCertificateAudit = (trail, isRtl, t) => {
  if (!trail || !Array.isArray(trail.events) || trail.events.length === 0) return ''

  const items = trail.events.map((event) => {
    const labelKey = `editor.preview.pdf.certificate.events.${event.type}`
    const label = t(labelKey)
    const labelText = label === labelKey ? event.type : label
    const stamp = formatCertificateStamp(event.at, isRtl)
    const stampHtml = stamp ? `<span class="pdf-certificate__audit-time" dir="auto">${escapeHtml(stamp)}</span>` : ''
    return `<li class="pdf-certificate__audit-item"><span class="pdf-certificate__audit-step">${escapeHtml(labelText)}</span>${stampHtml}</li>`
  }).join('')

  const count = escapeHtml(t('editor.preview.pdf.certificate.audit_count', { count: trail.eventCount }))

  return `<div class="pdf-certificate__audit"><p class="pdf-certificate__audit-label">${escapeHtml(t('editor.preview.pdf.certificate.label_audit'))} <span class="pdf-certificate__audit-count">${count}</span></p><ol class="pdf-certificate__audit-list">${items}</ol><p class="pdf-certificate__audit-note">${escapeHtml(t('editor.preview.pdf.certificate.audit_note'))}</p></div>`
}

const annualReportPerson = (person, { office = false } = {}) => {
  if (!person) return ''
  return [
    person.name ? autoText(person.name) : '',
    person.email ? ltrAtom(person.email) : '',
    office && person.office ? autoText(person.office) : '',
  ].filter(Boolean).join(' · ')
}

const annualReportMethodLabel = (method, t) => {
  const key = `editor.preview.pdf.certificate.signing_path.methods.${method}`
  const label = t(key)
  return label === key ? method : label
}

const annualReportEventLabel = (type, t) => {
  const key = `annual_report.events.${type}`
  const label = t(key)
  return label === key ? type : label
}

const renderAnnualReportSigningPath = (annualReport, isRtl, t) => {
  if (!annualReport) return ''
  const createdBy = annualReportPerson(annualReport.document?.createdBy)
  const sender = annualReportPerson(annualReport.sender, { office: true })
  const signer = annualReportPerson(annualReport.signer)
  const identificationMethod = annualReport.initialIdentification?.method
  const identification = identificationMethod
    ? [
        escapeHtml(annualReportMethodLabel(identificationMethod, t)),
        escapeHtml(formatCertificateStamp(annualReport.initialIdentification?.attestedAt, isRtl)),
      ].filter(Boolean).join(' · ')
    : ''
  const verificationMethods = annualReport.identityVerification?.methods?.length
    ? annualReport.identityVerification.methods.map(method => annualReportMethodLabel(method, t)).join(', ')
    : ''
  const verification = [
    verificationMethods ? escapeHtml(verificationMethods) : '',
    escapeHtml(formatCertificateStamp(annualReport.identityVerification?.verifiedAt, isRtl)),
  ].filter(Boolean).join(' · ')
  const readConfirmation = [
    escapeHtml(formatCertificateStamp(annualReport.readConfirmation?.confirmedAt, isRtl)),
    annualReport.readConfirmation?.sha256 ? ltrAtom(annualReport.readConfirmation.sha256.slice(0, 16)) : '',
  ].filter(Boolean).join(' · ')
  const documentFile = [
    annualReport.document?.fileName ? autoText(annualReport.document.fileName) : '',
    annualReport.document?.sha256 ? ltrAtom(annualReport.document.sha256) : '',
    annualReport.document?.pageCount ? escapeHtml(t('editor.preview.pdf.certificate.signing_path.page_count', { count: annualReport.document.pageCount })) : '',
  ].filter(Boolean).join(' · ')

  const rows = [
    certificateRow(t('editor.preview.pdf.certificate.signing_path.document_creator'), createdBy, { html: true }),
    certificateRow(t('editor.preview.pdf.certificate.signing_path.document_created_at'), formatCertificateStamp(annualReport.document?.createdAt, isRtl)),
    certificateRow(t('editor.preview.pdf.certificate.signing_path.sender'), sender, { html: true }),
    certificateRow(t('editor.preview.pdf.certificate.signing_path.sent_at'), formatCertificateStamp(annualReport.sender?.sentAt, isRtl)),
    certificateRow(t('editor.preview.pdf.certificate.signing_path.sender_ip'), annualReport.sender?.ip, { mono: true, ltr: true }),
    certificateRow(t('editor.preview.pdf.certificate.signing_path.signer'), signer, { html: true }),
    identification ? certificateRow(t('editor.preview.pdf.certificate.signing_path.initial_identification'), identification, { html: true }) : '',
    verification ? certificateRow(t('editor.preview.pdf.certificate.signing_path.pre_document_verification'), verification, { html: true }) : '',
    readConfirmation ? certificateRow(t('editor.preview.pdf.certificate.signing_path.read_confirmation'), readConfirmation, { html: true }) : '',
    documentFile ? certificateRow(t('editor.preview.pdf.certificate.signing_path.original_file'), documentFile, { html: true }) : '',
  ].filter(Boolean).join('')

  const events = annualReport.eventLog?.events?.length
    ? `<ol class="pdf-certificate__audit-list">${annualReport.eventLog.events.map((event) => {
        const detail = [
          event.actor ? escapeHtml(t(`editor.preview.pdf.certificate.signing_path.actors.${event.actor}`)) : '',
          escapeHtml(formatCertificateStamp(event.at, isRtl)),
          event.ip ? ltrAtom(event.ip) : '',
        ].filter(Boolean).join(' · ')
        return `<li class="pdf-certificate__audit-item"><span class="pdf-certificate__audit-step">${escapeHtml(annualReportEventLabel(event.type, t))}</span>${detail ? `<span class="pdf-certificate__audit-time">${detail}</span>` : ''}</li>`
      }).join('')}</ol>`
    : ''
  const chain = annualReport.eventLog?.chainTip
    ? `<p class="pdf-certificate__hash-note">${escapeHtml(t('editor.preview.pdf.certificate.signing_path.chain_tip'))}: ${ltrAtom(annualReport.eventLog.chainTip)}</p>`
    : ''
  const note = `<p class="pdf-certificate__audit-note">${escapeHtml(t('editor.preview.pdf.certificate.signing_path.hash_chain_note'))}</p>`

  return `<div class="pdf-certificate__audit"><p class="pdf-certificate__hash-label">${escapeHtml(t('editor.preview.pdf.certificate.signing_path.title'))}</p><dl class="pdf-certificate__grid">${rows}</dl>${events}${chain}${note}</div>`
}

/**
 * The document root's `style` attribute: a form's opted-in accent and its
 * curated font, or nothing at all.
 *
 * Returning an empty string for a form that chose neither is deliberate rather
 * than merely tidy: it keeps the markup for every such form byte-identical to
 * what this produced before either feature existed.
 *
 * Interpolating into a `style` attribute is safe because the accent comes back
 * from `resolvePdfAccent`, which only ever yields a canonical `#rrggbb` and
 * falls back to the default for anything else — the form's `color` column is
 * validated as a bare string server-side and can hold arbitrary text — and the
 * font stack only ever comes from the fixed list in `form-typography.js`.
 */
const documentStyleAttr = (doc) => {
  const declarations = []
  if (doc.accent?.branded) declarations.push(`--pdf-accent:${doc.accent.accent};--pdf-accent-ink:${doc.accent.accentInk}`)
  if (doc.font?.stack) declarations.push(`font-family:${doc.font.stack}`)

  return declarations.length ? ` style="${declarations.join(';')}"` : ''
}

/**
 * The document's fonts as an inline stylesheet. `fontFaceCss` comes from
 * `pdfFonts.js`: @font-face rules over the bundled files, inlined as base64
 * data: URLs, so neither renderer fetches a font. The rules carry no markup
 * (`</` cannot occur in them), and none of the substrings the Browsershot
 * guard defuses can occur in base64, so the markup pass leaves them intact
 * (a unit test checks every bundled family).
 */
const fontStyle = (fontFaceCss) => {
  if (typeof fontFaceCss !== 'string') throw new Error('buildPdfHtml `options.fontFaceCss` must be a string.')
  if (fontFaceCss.includes('</')) throw new Error('buildPdfHtml `options.fontFaceCss` must be plain CSS.')
  return fontFaceCss ? `<style>${fontFaceCss}</style>` : ''
}

function documentAnswerHtml(block, t) {
  if (!hasAnswer(block) || (Array.isArray(block.answer) && !block.answer.length)) return ''
  if (block.renderType === 'signature') {
    const source = resolveSignatureImageSource(block.answer)
    if (!source) {
      throw new InvalidDocumentTemplateError('A document signature cannot be displayed.', 'PDF_DOCUMENT_ANSWER_INVALID')
    }
    return `<img class="pdf-document-zone__signature" src="${escapeHtml(source)}" alt="${escapeHtml(t('editor.preview.pdf.signature_caption'))}" />`
  }
  if (block.renderType === 'checkbox') {
    const yes = block.answer === true || block.answer === 'true' || block.answer === 1
    const no = block.answer === false || block.answer === 'false' || block.answer === 0
    return autoText(yes ? t('editor.preview.pdf.yes') : no ? t('editor.preview.pdf.no') : formatAnswer(block))
  }
  if (block.renderType === 'date') {
    const { parts, text } = pdfDateAnswer(block.answer, block)
    const value = [parts?.join('/'), text].filter(Boolean).join(' ')
    if (!value) {
      throw new InvalidDocumentTemplateError('A document date cannot be displayed.', 'PDF_DOCUMENT_ANSWER_INVALID')
    }
    return `<span dir="ltr">${escapeHtml(value)}</span>`
  }
  let printable = block
  if (block.renderType === 'choice') {
    const selected = Array.isArray(block.answer) ? block.answer : [block.answer]
    printable = {
      ...block,
      answer: selected.map(value => {
        const option = block.options?.find(option => (option.value ?? option.name) === value)
        return option?.name ?? value
      }),
    }
  }
  const answer = formatAnswer(printable)
  const masked = block.secret && answer ? '•'.repeat(Math.min(answer.length, 12)) : answer
  return block.isLtrValue ? `<span dir="ltr">${escapeHtml(masked)}</span>` : autoLines(masked)
}

/**
 * The document's content security policy, as the first element of <head>: the
 * document runs only its own script (pinned by its hash), its own inline
 * styles and the fonts embedded in them as data: URLs, loads images from
 * data:, blob: and https: URLs, and loads nothing else: no frames, objects,
 * local files, stylesheets, fonts or other scripts from anywhere, and no
 * network requests.
 */
export const pdfContentSecurityPolicy = (script) => [
  "default-src 'none'",
  `script-src 'sha256-${sha256Base64(script)}'`,
  "style-src 'unsafe-inline'",
  'font-src data:',
  'img-src data: blob: https:',
  "connect-src 'none'",
  "media-src 'none'",
  "frame-src 'none'",
  "child-src 'none'",
  "worker-src 'none'",
  "object-src 'none'",
  "manifest-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ')

const cspMeta = (script) => `<meta http-equiv="Content-Security-Policy" content="${pdfContentSecurityPolicy(script)}" />`

/**
 * The tail the print iframe needs (usePdfExport): the document prints itself
 * once it is ready, because the page that made it cannot reach into it, and
 * tells that page when printing ends so it can remove the frame.
 *
 * Printing ends at `afterprint` and nowhere else. A desktop browser's print()
 * blocks until its dialog closes, then fires it; iOS Safari's returns at once
 * with the print sheet still open, and a frame removed then prints blank.
 * Where `afterprint` never comes, the page reaps the frame after a minute.
 */
export const PRINT_WHEN_READY_SCRIPT = `
;(function () {
  var root = document.documentElement
  var started = Date.now()
  var done = false
  var finish = function () { if (done) return; done = true; try { parent.postMessage({ type: 'formy-pdf-print-done' }, '*') } catch (e) {} }
  window.addEventListener('afterprint', finish)
  var print = function () { try { window.focus(); window.print() } catch (e) { finish() } }
  var poll = function () {
    if (root.getAttribute('${PDF_PAGINATED_ATTR}') === '${PDF_PAGINATED_READY}') return setTimeout(print, 80)
    if (Date.now() - started > 6000) return setTimeout(print, 350)
    setTimeout(poll, 50)
  }
  poll()
})()
`

function buildDocumentOverlayHtml(doc, t, printWhenReady, fontFaceCss) {
  const pageStyles = doc.documentTemplate.pages.map((page, index) =>
    `@page formy-document-${index + 1}{size:${page.width}pt ${page.height}pt;margin:0;}`,
  ).join('\n')
  const pages = doc.documentTemplate.pages.map((page, index) => {
    const zones = doc.pages[index].map(block => {
      const zone = block.documentZone
      const style = `left:${zone.x * page.width}pt;top:${zone.y * page.height}pt;width:${zone.width * page.width}pt;height:${zone.height * page.height}pt;font-size:${zone.font_size}pt;`
      return `<div class="pdf-document-zone" data-pdf-document-zone="${escapeHtml(zone.id)}" style="${style}" dir="${block.isLtrValue ? 'ltr' : doc.isRtl ? 'rtl' : 'ltr'}">${documentAnswerHtml(block, t)}</div>`
    }).join('')
    return `<section class="pdf-document-page" data-pdf-document-page="${index + 1}" style="page:formy-document-${index + 1};width:${page.width}pt;height:${page.height}pt;">${zones}</section>`
  }).join('')
  const overlayScript = makeScriptBrowsershotSafe(
    stripModuleExports(documentOverlayReadySource).replace(/<\/script/gi, '<\\/script'),
  )
  const script = printWhenReady ? `${overlayScript}${PRINT_WHEN_READY_SCRIPT}` : overlayScript
  const markup = `<!doctype html>
<html lang="${doc.isRtl ? 'he' : 'en'}" dir="${doc.isRtl ? 'rtl' : 'ltr'}" data-pdf-document-overlay>
  <head>
    ${cspMeta(script)}
    <meta charset="utf-8" />
    <title>${escapeHtml(doc.title || 'PDF')}</title>
    ${fontStyle(fontFaceCss)}
    <style>${PDF_PRINT_STYLES}
${PDF_DOCUMENT_OVERLAY_STYLES}
${pageStyles}</style>
  </head>
  <body>
    <div class="pdf-document pdf-document--overlay" dir="${doc.isRtl ? 'rtl' : 'ltr'}"${documentStyleAttr(doc)}>${pages}${renderCertificatePage(doc, t)}</div>
`
  return `${makeHtmlBrowsershotSafe(markup)}    <script>${script}</script>
  </body>
</html>`
}

const PDF_DOCUMENT_OVERLAY_STYLES = `
html,body,.pdf-document--overlay{background:transparent !important;margin:0;padding:0;}
.pdf-document-page{position:relative;display:block;box-sizing:border-box;margin:0;padding:0;border:0;background:transparent;break-after:page;page-break-after:always;break-inside:avoid;page-break-inside:avoid;overflow:visible;direction:ltr;}
.pdf-document-page:last-child{break-after:auto;page-break-after:auto;}
.pdf-document-zone{position:absolute;box-sizing:border-box;margin:0;padding:0;border:0;background:transparent;line-height:1.2;white-space:pre-wrap;overflow-wrap:anywhere;word-break:normal;overflow:visible;text-align:start;font-weight:400;}
.pdf-document-zone__signature{display:block;width:100%;height:100%;object-fit:contain;object-position:center;}
.pdf-document--overlay .pdf-page--certificate{page:formy-evidence;border-radius:0;margin:0;}
.pdf-document--overlay .pdf-certificate__audit{break-inside:auto;page-break-inside:auto;}
.pdf-document--overlay .pdf-certificate__audit-item{flex-wrap:wrap;break-inside:avoid;}
.pdf-document--overlay .pdf-certificate__audit-time{white-space:normal;overflow-wrap:anywhere;}
@page formy-evidence{size:A4;margin:0;}
@media screen{.pdf-document-zone[data-pdf-zone-overflow]{outline:2px solid #dc2626;}}
`

/**
 * Build the standalone HTML document for a `buildPdfDocument()` result.
 *
 * @param {object} pdfDocument output of `buildPdfDocument(form, opts)`
 * @param {object} options
 * @param {(key: string, params?: Record<string, unknown>) => string} options.t i18n function
 * @param {boolean} [options.printWhenReady] the document prints itself once paginated (the print iframe)
 * @param {string} [options.fontFaceCss] the embedded fonts, from `pdfFonts.js`; every renderer passes
 *   them, and without them the document draws in whatever fonts the machine has
 * @returns {string} self-contained `<!doctype html>...` document
 */
export const buildPdfHtml = (pdfDocument, { t, printWhenReady = false, fontFaceCss = '' }) => {
  if (!pdfDocument || !Array.isArray(pdfDocument.pages)) {
    throw new Error('buildPdfHtml requires a pdfDocument with a pages array.')
  }
  if (typeof t !== 'function') {
    throw new Error('buildPdfHtml requires an `options.t` translator function.')
  }
  if (pdfDocument.documentTemplate) return buildDocumentOverlayHtml(pdfDocument, t, printWhenReady, fontFaceCss)

  // Never let a stray `</script>` inside the module source terminate the tag,
  // then defuse the substrings Browsershot refuses to render. Both matter for
  // this one constant: a JSDoc comment in `measuredPagination.js` mentioning
  // Browsershot's own `file:` temp-file mechanism is inlined verbatim by the
  // `?raw` import above, and cost every server-side render until it was
  // escaped. See `browsershotSafeHtml.js`.
  const paginationScript = makeScriptBrowsershotSafe(
    stripModuleExports(measuredPaginationSource).replace(/<\/script/gi, '<\\/script'),
  )
  const script = printWhenReady ? `${paginationScript}${PRINT_WHEN_READY_SCRIPT}` : paginationScript
  // The footers are renumbered after repagination, so the script needs the
  // localized "page N of M" phrasing rather than a finished string.
  const pageCounterTemplate = t('editor.preview.pdf.page_counter', { page: PDF_PAGE_TOKEN, total: PDF_TOTAL_TOKEN })
  // The certificate is a page of the file, so the count includes it. One sheet
  // until the layout can measure it.
  const totalPages = pdfDocument.pages.length + (pdfDocument.signatureEvidence ? 1 : 0)

  // Everything a form author or respondent can influence — titles, answers,
  // file names. Sanitised as one finished string rather than per
  // interpolation, because the guard is a property of the whole document and
  // any per-field approach leaves the next new field unprotected.
  const markup = `<!doctype html>
<html lang="${pdfDocument.isRtl ? 'he' : 'en'}" dir="${pdfDocument.isRtl ? 'rtl' : 'ltr'}" ${PDF_AUTOPAGINATE_ATTR} ${PDF_PAGE_COUNTER_ATTR}="${escapeHtml(pageCounterTemplate)}">
  <head>
    ${cspMeta(script)}
    <meta charset="utf-8" />
    <title>${escapeHtml(pdfDocument.title || 'PDF')}</title>
    ${fontStyle(fontFaceCss)}
    <style>${PDF_PRINT_STYLES}</style>
  </head>
  <body>${letterheadPreload(pdfDocument)}
    <div class="pdf-document" dir="${pdfDocument.isRtl ? 'rtl' : 'ltr'}"${documentStyleAttr(pdfDocument)}>
      ${pdfDocument.pages.map((blocks, i) => renderPage(blocks, i, totalPages, pdfDocument, t)).join('')}${renderCertificatePage(pdfDocument, t, { page: totalPages, total: totalPages })}
    </div>
`

  // Concatenated after sanitising rather than interpolated before it: the
  // script needs the JS-safe escapes applied above, and the zero-width spaces
  // the markup pass inserts would corrupt a string literal.
  return `${makeHtmlBrowsershotSafe(markup)}    <script>${script}</script>
  </body>
</html>`
}

/**
 * Letterhead artwork is a CSS background, which nothing waits for. A hidden
 * copy as an image puts it in `document.images`, so the pagination script (and
 * with it the print) waits until the artwork has arrived.
 */
const letterheadPreload = (pdfDocument) => {
  const letterhead = pdfDocument.letterhead
  if (!letterhead || letterhead.mode !== 'artwork' || !letterhead.image) return ''
  return `
    <img class="pdf-letterhead-preload" src="${escapeHtml(letterhead.image)}" alt="" hidden />`
}

// Inlined copy of `client/css/pdf.css` so the print iframe + Browsershot
// document is fully self-contained. Whenever pdf.css changes, mirror the
// change here.
export const PDF_PRINT_STYLES = `
:root{--pdf-page-width:210mm;--pdf-page-min-height:297mm;--pdf-page-padding-block:18mm;--pdf-page-padding-inline:18mm;--pdf-ink:#111111;--pdf-ink-soft:#4b5563;--pdf-muted:#6b7280;--pdf-faint:#9ca3af;--pdf-rule:#111111;--pdf-rule-soft:#d1d5db;--pdf-rule-hairline:#e5e7eb;--pdf-paper:#ffffff;--pdf-accent:#111111;--pdf-accent-ink:#ffffff;--pdf-required:#dc2626;--pdf-row-gap:14px;--pdf-col-gap:28px;--pdf-base-size:12px;--pdf-line-height:1.55;}
html,body{margin:0;padding:0;background:#ffffff;}
.pdf-document,.pdf-document *,.pdf-document *::before,.pdf-document *::after{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact;}
.pdf-document{font-family:'Rubik','Heebo','Inter','Noto Sans Hebrew',system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;color:var(--pdf-ink);background:var(--pdf-paper);line-height:var(--pdf-line-height);font-size:var(--pdf-base-size);font-feature-settings:'kern' 1,'liga' 1,'calt' 1,'ss01' 1;font-variant-ligatures:common-ligatures;-webkit-font-smoothing:antialiased;-moz-osx-font-smoothing:grayscale;text-rendering:optimizeLegibility;word-spacing:-0.01em;}
.pdf-document[dir='rtl']{text-align:right;}
.pdf-page{position:relative;width:var(--pdf-page-width);min-height:var(--pdf-page-min-height);padding-block-start:var(--pdf-page-padding-top,var(--pdf-page-padding-block));padding-block-end:var(--pdf-page-padding-bottom,var(--pdf-page-padding-block));padding-inline:var(--pdf-page-padding-inline);margin-inline:auto;margin-block-end:14px;background:#ffffff;border-radius:4px;page-break-after:always;break-after:page;display:flex;flex-direction:column;}
.pdf-page:last-child{page-break-after:auto;break-after:auto;}
.pdf-page--overflowing,.pdf-page--overflowing .pdf-block,.pdf-page--overflowing .pdf-block > *{page-break-inside:auto;break-inside:auto;}
.pdf-page::before{content:'';position:absolute;inset-block-start:0;inset-inline-start:0;inset-inline-end:0;height:4px;background:var(--pdf-accent);}
.pdf-page--letterhead::before{content:none;}
.pdf-letterhead{position:absolute;inset-inline:var(--pdf-page-padding-inline);display:flex;align-items:center;gap:4mm;color:var(--pdf-ink-soft);}
.pdf-letterhead--head{inset-block-start:10mm;height:16mm;}
.pdf-letterhead--foot{inset-block-end:8mm;min-height:6mm;font-size:9.5px;line-height:1.45;color:var(--pdf-muted);}
.pdf-letterhead--start{justify-content:flex-start;}
.pdf-letterhead--center{justify-content:center;text-align:center;}
.pdf-letterhead--end{justify-content:flex-end;}
.pdf-letterhead--head.pdf-letterhead--rule{border-block-end:0.6mm solid var(--pdf-letterhead-rule,var(--pdf-accent));}
.pdf-letterhead--foot.pdf-letterhead--rule{border-block-start:0.6mm solid var(--pdf-letterhead-rule,var(--pdf-accent));padding-block-start:2mm;}
.pdf-letterhead__logo{display:block;max-height:12mm;max-width:48mm;width:auto;height:auto;object-fit:contain;}
.pdf-letterhead__name{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;font-size:15px;font-weight:600;line-height:1.3;color:var(--pdf-ink);overflow-wrap:anywhere;}
.pdf-letterhead__contact{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;overflow-wrap:anywhere;}
.pdf-page__header{text-align:center;margin-block-end:22px;padding-block-end:14px;border-block-end:1.5px solid var(--pdf-rule);position:relative;page-break-after:avoid;break-after:avoid;}
.pdf-page__header::after{content:none !important;}
.pdf-page__title{font-size:24px;font-weight:700;margin:0;letter-spacing:-0.01em;line-height:1.2;}
.pdf-page__brand{display:flex;flex-direction:column;align-items:center;gap:8px;margin-block-end:12px;}
.pdf-page__cover-frame{position:relative;display:block;width:100%;overflow:hidden;border-radius:3px;}
.pdf-page__cover{display:block;width:100%;height:100%;object-fit:cover;}
.pdf-page__cover-tint{position:absolute;inset:0;display:block;}
.pdf-page__logo{display:block;max-height:20mm;max-width:60mm;width:auto;height:auto;object-fit:contain;}
.pdf-page__description{font-size:12px;color:var(--pdf-ink-soft);margin:8px auto 0;max-width:80%;line-height:1.55;font-weight:400;}
.pdf-page__description > :first-child{margin-block-start:0;}
.pdf-page__description > :last-child{margin-block-end:0;}
:is(.pdf-page__description,.pdf-block__static,.pdf-block__help,.pdf-block__section-help) table{width:100%;border-collapse:collapse;margin-block:6px;white-space:normal;overflow-wrap:anywhere;}
:is(.pdf-page__description,.pdf-block__static,.pdf-block__help,.pdf-block__section-help) :is(th,td){border:1px solid var(--pdf-rule-soft);padding:4px 6px;text-align:inherit;vertical-align:top;}
.pdf-page__description p{margin:4px 0;}
.pdf-page__description h1,.pdf-page__description h2,.pdf-page__description h3,.pdf-page__description h4,.pdf-page__description h5,.pdf-page__description h6{margin:4px 0;font-size:inherit;font-weight:600;color:var(--pdf-ink);line-height:1.3;}
.pdf-page__description ul,.pdf-page__description ol{margin:4px 0;padding-inline-start:1.4em;text-align:start;display:inline-block;}
.pdf-page__description a{color:var(--pdf-ink);text-decoration:underline;}
.pdf-page__meta{display:flex;justify-content:space-between;align-items:center;font-size:9.5px;color:var(--pdf-muted);letter-spacing:0.04em;text-transform:uppercase;margin-block-end:10px;font-variant-numeric:tabular-nums;}
.pdf-page__meta-id{font-family:'JetBrains Mono','Menlo',ui-monospace,monospace;letter-spacing:0.06em;}
.pdf-page__meta-badge{display:inline-flex;align-items:center;gap:4px;padding:1px 7px;border:1px solid var(--pdf-accent);background:var(--pdf-accent);color:var(--pdf-accent-ink);border-radius:999px;font-size:9px;font-weight:600;letter-spacing:0.08em;}
.pdf-page__meta-submitted{font-family:'JetBrains Mono','Menlo',ui-monospace,monospace;letter-spacing:0.04em;color:var(--pdf-ink-soft);text-transform:none;}
.pdf-document[dir='rtl'] .pdf-page__meta,.pdf-document[dir='rtl'] .pdf-page__footer,.pdf-document[dir='rtl'] .pdf-block__section-title,.pdf-document[dir='rtl'] .pdf-block__signature-caption,.pdf-document[dir='rtl'] .pdf-block__media-placeholder,.pdf-document[dir='rtl'] .pdf-block__barcode,.pdf-document[dir='rtl'] .pdf-page__meta-badge,.pdf-document[dir='rtl'] .pdf-certificate__label,.pdf-document[dir='rtl'] .pdf-certificate__hash-label,.pdf-document[dir='rtl'] .pdf-certificate__audit-label{text-transform:none;letter-spacing:0;}
.pdf-document[dir='rtl'] .pdf-certificate__audit-time,.pdf-document[dir='rtl'] .pdf-page__meta-submitted{font-family:inherit;letter-spacing:0;}
.pdf-document[dir='rtl'] .pdf-page__footer-title{letter-spacing:0;}
.pdf-page__body{display:grid;grid-template-columns:repeat(12,1fr);column-gap:var(--pdf-col-gap);row-gap:var(--pdf-row-gap);flex:1;align-content:start;align-items:start;}
.pdf-page__body > .pdf-block__help{grid-column:span 12;}
.pdf-page__footer{margin-block-start:20px;padding-block-start:8px;border-block-start:1px solid var(--pdf-rule-soft);display:grid;grid-template-columns:1fr auto 1fr;align-items:baseline;gap:12px;font-size:9.5px;color:var(--pdf-muted);letter-spacing:0.04em;text-transform:uppercase;font-variant-numeric:tabular-nums;}
.pdf-page__footer-title{font-weight:600;color:var(--pdf-ink-soft);letter-spacing:0.06em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.pdf-page__footer-fingerprint{text-align:center;font-family:'JetBrains Mono','Menlo',ui-monospace,monospace;letter-spacing:0.08em;color:var(--pdf-faint);}
.pdf-page__footer-pages{text-align:end;white-space:nowrap;}
.pdf-block{display:flex;flex-direction:column;gap:4px;break-inside:avoid;page-break-inside:avoid;min-width:0;grid-column:span 6;}
.pdf-block--span-1{grid-column:span 1;}
.pdf-block--span-2{grid-column:span 2;}
.pdf-block--span-3{grid-column:span 3;}
.pdf-block--span-4{grid-column:span 4;}
.pdf-block--span-5{grid-column:span 5;}
.pdf-block--span-6{grid-column:span 6;}
.pdf-block--span-7{grid-column:span 7;}
.pdf-block--span-8{grid-column:span 8;}
.pdf-block--span-9{grid-column:span 9;}
.pdf-block--span-10{grid-column:span 10;}
.pdf-block--span-11{grid-column:span 11;}
.pdf-block--span-12{grid-column:span 12;}
.pdf-block--align-left{text-align:left;}
.pdf-block--align-center{text-align:center;}
.pdf-block--align-right{text-align:right;}
.pdf-block--align-justify{text-align:justify;}
.pdf-block--align-center .pdf-block__static ul,.pdf-block--align-center .pdf-block__static ol{list-style-position:inside;padding-inline-start:0;}
.pdf-block--align-left.pdf-block__media,.pdf-block--align-left .pdf-block__media{align-items:flex-start;}
.pdf-block--align-right.pdf-block__media,.pdf-block--align-right .pdf-block__media{align-items:flex-end;}
.pdf-block__row{display:flex;flex-wrap:wrap;align-items:baseline;gap:6px;width:100%;min-width:0;}
.pdf-block__label{font-size:11.5px;font-weight:600;color:var(--pdf-ink);margin:0;white-space:nowrap;flex-shrink:0;letter-spacing:-0.005em;}
.pdf-block__label--wrap{flex:1 1 100%;white-space:normal;}
.pdf-block__label--stacked{white-space:normal;display:flex;align-items:baseline;gap:6px;}
.pdf-block__required{color:var(--pdf-required);margin-inline-start:2px;font-weight:700;}
.pdf-block__label-continued{color:var(--pdf-muted);margin-inline-start:4px;font-weight:400;}
.pdf-block__help{font-size:9.5px;color:var(--pdf-muted);margin:1px 0 0;line-height:1.45;font-style:italic;}
.pdf-block__help > :first-child{margin-block-start:0;}
.pdf-block__help > :last-child{margin-block-end:0;}
.pdf-block__help p{margin:2px 0;}
.pdf-block__help h1,.pdf-block__help h2,.pdf-block__help h3,.pdf-block__help h4,.pdf-block__help h5,.pdf-block__help h6{margin:2px 0;font-size:inherit;font-weight:600;}
.pdf-block__help ul,.pdf-block__help ol{margin:2px 0;padding-inline-start:1.4em;}
.pdf-block__help a{color:inherit;text-decoration:underline;}
.pdf-block__line{margin-block:0;flex:1 1 auto;min-width:30px;border-block-end:1px solid var(--pdf-rule);height:1.3em;align-self:flex-end;display:inline-block;position:relative;}
.pdf-block__line--filled{font-size:12px;color:var(--pdf-ink);font-weight:500;white-space:pre-wrap;overflow-wrap:anywhere;padding-inline:6px;padding-block-end:1px;height:auto;min-height:1.3em;}
.pdf-block__answer-line{display:block;min-height:calc(1em * var(--pdf-line-height));}
.pdf-block__empty{color:var(--pdf-muted);font-size:11.5px;font-weight:400;}
.pdf-block__lines{display:flex;flex-direction:column;gap:11px;width:100%;margin-block-start:4px;}
.pdf-block__lines .pdf-block__line{align-self:stretch;}
.pdf-block__choices{display:flex;flex-wrap:wrap;gap:7px 20px;margin-block-start:4px;}
.pdf-block__choices--single{flex-direction:column;flex-wrap:nowrap;align-items:flex-start;gap:8px;}
.pdf-block__choice{display:inline-flex;align-items:center;gap:7px;font-size:12px;line-height:1.3;}
.pdf-block__choice-mark{display:inline-block;width:12px;height:12px;border:1.2px solid var(--pdf-accent);border-radius:1.5px;background:#ffffff;flex-shrink:0;position:relative;}
.pdf-block__choice-mark--radio{border-radius:50%;}
.pdf-block__choice-mark--checked{background:var(--pdf-accent);}
.pdf-block__choice-mark--checked::after{content:'';position:absolute;inset:2px;background:#ffffff;border-radius:inherit;}
.pdf-block__choice-mark--radio.pdf-block__choice-mark--checked::after{inset:2.5px;background:var(--pdf-accent);border:1.5px solid #ffffff;}
.pdf-block__boolean{display:inline-flex;align-items:center;gap:14px;flex-shrink:0;}
.pdf-block__boolean-option{display:inline-flex;align-items:center;gap:6px;font-size:12px;line-height:1.3;}
.pdf-block__boolean-option .pdf-block__choice-mark{width:13px;height:13px;}
.pdf-block__scale{display:flex;flex-wrap:wrap;gap:5px;margin-block-start:4px;}
.pdf-block__scale-pill{border:1px solid var(--pdf-rule-soft);border-radius:999px;padding:1px 10px;font-size:10.5px;color:var(--pdf-muted);min-width:24px;text-align:center;font-variant-numeric:tabular-nums;}
.pdf-block__scale-pill--active{border-color:var(--pdf-accent);background:var(--pdf-accent);color:var(--pdf-accent-ink);font-weight:600;}
.pdf-block__scale-endpoints{display:flex;justify-content:space-between;gap:12px;margin-block-start:3px;font-size:9.5px;color:var(--pdf-muted);}
.pdf-block__scale-endpoint{max-width:48%;text-align:left;}
.pdf-block__scale-endpoint--max{text-align:right;}
.pdf-block__rating{display:inline-flex;gap:4px;font-size:18px;line-height:1;unicode-bidi:isolate;direction:ltr;}
.pdf-block__rating-star{color:var(--pdf-muted);font-weight:400;}
.pdf-block__rating-star--active{color:var(--pdf-accent);}
.pdf-block__date{display:inline-flex;align-items:center;gap:4px;font-size:11px;color:var(--pdf-ink);font-variant-numeric:tabular-nums;flex:0 0 auto;unicode-bidi:isolate;direction:ltr;}
.pdf-block__date-cell{border-block-end:1px solid var(--pdf-rule);padding:0 5px 1px;min-width:1.6em;text-align:center;font-weight:500;display:inline-block;}
.pdf-block__date-cell--year{min-width:3em;}
.pdf-block__date-sep{color:var(--pdf-muted);font-weight:400;}
.pdf-block__date-time{margin-inline-start:4px;font-weight:500;}
.pdf-block__static{font-size:12px;color:var(--pdf-ink);margin:0;line-height:1.55;}
.pdf-block__static > :first-child{margin-block-start:0;}
.pdf-block__static > :last-child{margin-block-end:0;}
.pdf-block__static p{margin:4px 0;}
.pdf-block__static h1,.pdf-block__static h2,.pdf-block__static h3,.pdf-block__static h4,.pdf-block__static h5,.pdf-block__static h6{margin:4px 0;font-size:inherit;font-weight:600;color:var(--pdf-ink);line-height:1.3;}
.pdf-block__static ul,.pdf-block__static ol{margin:4px 0;padding-inline-start:1.4em;}
.pdf-block__static a{color:var(--pdf-ink);text-decoration:underline;}
.pdf-block__divider{grid-column:span 12;width:100%;border:0;border-block-end:1px solid var(--pdf-rule-soft);margin-block:6px;}
.pdf-block__section{grid-column:span 12;width:100%;margin-block:4px 2px;padding-block-end:4px;border-block-end:1px solid var(--pdf-rule);break-after:avoid;page-break-after:avoid;}
.pdf-block__section-title{margin:0;font-size:12.5px;font-weight:700;letter-spacing:0.02em;text-transform:uppercase;color:var(--pdf-ink);}
.pdf-block__section-help{margin:2px 0 0;font-size:10px;color:var(--pdf-muted);font-weight:400;text-transform:none;letter-spacing:0;}
.pdf-block__signature{display:flex;flex-direction:column;gap:4px;margin-block-start:4px;}
.pdf-block__signature-line{border-block-end:1.5px solid var(--pdf-rule);height:56px;width:100%;}
.pdf-block__signature-image{display:block;height:56px;width:auto;max-width:60%;object-fit:contain;border-block-end:1.5px solid var(--pdf-rule);padding-block-end:2px;}
.pdf-block__signature-file{display:flex;align-items:center;height:56px;width:100%;border-block-end:1.5px solid var(--pdf-rule);font-size:11px;font-weight:500;color:var(--pdf-ink-soft);word-break:break-all;}
.pdf-block__line--ltr{direction:ltr;unicode-bidi:isolate;text-align:start;font-variant-numeric:tabular-nums;}
.pdf-block__code{flex:1 1 100%;width:100%;margin:0;padding:8px 10px;background:#f7f7f7;border:1px solid var(--pdf-rule-soft);border-radius:3px;font-family:'SFMono-Regular',Menlo,Consolas,'Liberation Mono',monospace;font-size:11px;line-height:1.5;color:var(--pdf-ink);white-space:pre-wrap;overflow-wrap:anywhere;direction:ltr;}
.pdf-block__code code{font:inherit;background:transparent;padding:0;}
.pdf-block__stamp-box{position:relative;display:flex;align-items:center;justify-content:center;width:100%;max-width:378px;aspect-ratio:5/2;border-block-end:1.5px solid var(--pdf-rule);}.pdf-block__stamp-image{display:block;width:100%;height:100%;object-fit:contain;object-position:center;}.pdf-block__stamp-box--blank{border:1px dashed var(--pdf-rule-soft);border-block-end:1.5px solid var(--pdf-rule);border-start-start-radius:6px;border-start-end-radius:6px;}.pdf-block__stamp-hint{font-size:9.5px;color:var(--pdf-muted);}
.pdf-block__signature-caption{display:flex;justify-content:space-between;font-size:9.5px;color:var(--pdf-muted);letter-spacing:0.04em;text-transform:uppercase;}
.pdf-block__file-list{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:4px;}
.pdf-block__file{display:flex;align-items:center;gap:8px;margin-block-start:4px;padding:8px 10px;border:1px dashed var(--pdf-rule-soft);border-radius:3px;font-size:11px;color:var(--pdf-muted);min-height:28px;}
.pdf-block__file-icon{font-size:14px;color:var(--pdf-faint);flex-shrink:0;}
.pdf-block__file-label{flex:1 1 auto;overflow-wrap:anywhere;}
.pdf-block__file-gallery{display:flex;flex-wrap:wrap;gap:8px;margin-block-start:4px;}
.pdf-block__file-figure{margin:0;display:flex;flex-direction:column;max-width:100%;}
.pdf-block__file-figure--split{max-width:calc(50% - 4px);}
.pdf-block__file-figure--grid{max-width:calc(33.333% - 6px);}
.pdf-block__file-image{display:block;max-width:100%;max-height:210px;border:1px solid var(--pdf-rule-hairline);border-radius:3px;}
.pdf-block__file-figure--grid .pdf-block__file-image{max-height:150px;}
.pdf-block__matrix{width:100%;border-collapse:collapse;margin-block-start:4px;font-size:10.5px;}
.pdf-block__matrix th,.pdf-block__matrix td{border:1px solid var(--pdf-rule-hairline);padding:4px 6px;text-align:center;vertical-align:middle;color:var(--pdf-ink-soft);font-weight:500;}
.pdf-block__matrix thead th{background:var(--pdf-rule-hairline);font-weight:600;color:var(--pdf-ink);letter-spacing:0.02em;}
.pdf-block__matrix tbody th[scope='row']{text-align:start;font-weight:600;color:var(--pdf-ink);background:#fafafa;}
.pdf-block__matrix td .pdf-block__choice-mark{margin:0 auto;}
.pdf-block__repeater{width:100%;border-collapse:collapse;table-layout:fixed;margin-block-start:4px;font-size:10.5px;}
.pdf-block__repeater th,.pdf-block__repeater td{border:1px solid var(--pdf-rule-hairline);padding:4px 6px;text-align:start;vertical-align:top;color:var(--pdf-ink-soft);font-weight:500;word-break:break-word;}
.pdf-block__repeater thead th{background:var(--pdf-rule-hairline);font-weight:600;color:var(--pdf-ink);letter-spacing:0.02em;}
.pdf-block__repeater tbody th[scope='row']{font-weight:600;color:var(--pdf-ink);background:#fafafa;}
.pdf-block__repeater-index{width:28px;text-align:center;}
.pdf-block__repeater-total{text-align:start;font-weight:700;color:var(--pdf-ink);background:#fafafa;}
.pdf-block__repeater-extra{color:var(--pdf-ink-soft);}
.pdf-block__repeater-empty{margin-block-start:4px;}
.pdf-block__payment{margin-block-start:4px;padding:10px 12px;border:1px dashed var(--pdf-rule-soft);border-radius:3px;text-align:center;}
.pdf-block__payment-label{margin:0;font-size:11px;color:var(--pdf-muted);font-style:italic;}
.pdf-block__barcode{margin-block-start:4px;padding:18px 12px;border:1.5px dashed var(--pdf-rule-soft);border-radius:3px;text-align:center;font-size:10px;color:var(--pdf-muted);letter-spacing:0.04em;text-transform:uppercase;}
.pdf-block__barcode-label{display:inline-block;}
.pdf-block__media{margin:0;display:flex;flex-direction:column;gap:4px;align-items:center;}
.pdf-block__media-image{max-width:100%;max-height:220px;display:block;}
.pdf-block__media-placeholder{display:flex;align-items:center;justify-content:center;gap:8px;width:100%;min-height:90px;border:1px dashed var(--pdf-rule-soft);border-radius:3px;background:#fafafa;font-size:10.5px;color:var(--pdf-muted);letter-spacing:0.04em;text-transform:uppercase;}
.pdf-block__media-placeholder--video{min-height:120px;}
.pdf-block__media-icon{font-size:16px;color:var(--pdf-faint);}
.pdf-block__media-caption{display:flex;flex-direction:column;gap:2px;font-size:10px;color:var(--pdf-muted);text-align:center;}
.pdf-block__media-url{font-family:'JetBrains Mono','Menlo',ui-monospace,monospace;font-size:9px;color:var(--pdf-faint);word-break:break-all;}
.pdf-page--certificate .pdf-page__title{font-size:21px;}
.pdf-certificate__body{display:block;}
.pdf-certificate__intro{margin:0 0 18px;font-size:12px;line-height:1.6;color:var(--pdf-ink-soft);max-width:46em;}
.pdf-certificate__grid{margin:0;padding:0;border-block-start:1px solid var(--pdf-rule-hairline);}
.pdf-certificate__row{display:flex;gap:18px;align-items:baseline;padding-block:9px;border-block-end:1px solid var(--pdf-rule-hairline);break-inside:avoid;page-break-inside:avoid;}
.pdf-certificate__label{flex:0 0 34%;margin:0;font-size:9.5px;font-weight:600;color:var(--pdf-muted);letter-spacing:0.04em;text-transform:uppercase;}
.pdf-document[dir='rtl'] .pdf-certificate__label{letter-spacing:0;text-transform:none;font-size:11px;}
.pdf-certificate__value{flex:1 1 auto;margin:0;font-size:12px;font-weight:500;color:var(--pdf-ink);word-break:break-word;min-width:0;}
.pdf-certificate__value--mono{font-family:'JetBrains Mono','Menlo',ui-monospace,monospace;font-size:11px;letter-spacing:0.02em;}
.pdf-certificate__hash{margin-block-start:18px;padding:12px 14px;border:1px solid var(--pdf-rule-soft);border-radius:3px;background:#fafafa;break-inside:avoid;page-break-inside:avoid;}
.pdf-certificate__hash-label{margin:0 0 5px;font-size:9.5px;font-weight:600;color:var(--pdf-muted);letter-spacing:0.04em;text-transform:uppercase;}
.pdf-document[dir='rtl'] .pdf-certificate__hash-label{letter-spacing:0;text-transform:none;font-size:11px;}
.pdf-certificate__hash-value{margin:0;font-family:'JetBrains Mono','Menlo',ui-monospace,monospace;font-size:10.5px;line-height:1.5;color:var(--pdf-ink);word-break:break-all;letter-spacing:0.02em;}
.pdf-certificate__hash-note{margin:6px 0 0;font-size:9.5px;line-height:1.5;color:var(--pdf-muted);font-style:italic;}
.pdf-certificate__audit{margin-block-start:18px;break-inside:avoid;page-break-inside:avoid;}
.pdf-certificate__audit-label{margin:0 0 8px;font-size:9.5px;font-weight:600;color:var(--pdf-muted);letter-spacing:0.04em;text-transform:uppercase;}
.pdf-document[dir='rtl'] .pdf-certificate__audit-label{letter-spacing:0;text-transform:none;font-size:11px;}
.pdf-certificate__audit-count{font-weight:400;color:var(--pdf-faint);}
.pdf-certificate__audit-list{margin:0;padding:0;list-style:none;border-block-start:1px solid var(--pdf-rule-hairline);}
.pdf-certificate__audit-item{display:flex;flex-wrap:wrap;justify-content:space-between;gap:12px;padding:5px 0;border-block-end:1px solid var(--pdf-rule-hairline);font-size:10.5px;line-height:1.5;}
.pdf-certificate__audit-step{color:var(--pdf-ink-soft);}
.pdf-certificate__audit-time{color:var(--pdf-muted);font-family:'JetBrains Mono','Menlo',ui-monospace,monospace;font-size:9.5px;white-space:nowrap;}
.pdf-certificate__chain-notes{display:flex;flex-direction:column;gap:2px;flex-basis:100%;}
.pdf-certificate__chain-notes .pdf-certificate__audit-time{white-space:normal;}
.pdf-certificate__audit-signature{display:block;margin-block-start:4px;}
.pdf-certificate__audit-signature img{max-height:44px;max-width:180px;object-fit:contain;}.pdf-certificate__audit-signature--stamped img{max-width:min(100%,10cm);max-height:4cm;}.pdf-certificate__typed-stamp{position:relative;display:inline-flex;align-items:center;justify-content:center;margin-block-start:4px;max-width:min(100%,6cm);}.pdf-certificate__typed-stamp img{display:block;max-width:100%;max-height:3cm;object-fit:contain;}.pdf-certificate__typed-stamp-name{position:absolute;inset-inline:0;top:50%;transform:translateY(-50%);padding-inline:4px;text-align:center;font-size:16px;font-weight:500;line-height:1.2;color:var(--pdf-ink);overflow-wrap:anywhere;}.pdf-certificate__stamp{display:flex;align-items:flex-start;gap:10px;min-width:0;}.pdf-certificate__stamp-image{flex:none;align-self:flex-start;display:flex;align-items:center;justify-content:center;min-width:44px;min-height:44px;padding:4px;border:1px solid var(--pdf-rule-hairline);border-radius:6px;background:#ffffff;}.pdf-certificate__stamp-image img{display:block;max-width:136px;max-height:68px;object-fit:contain;}.pdf-certificate__stamp-text{align-self:baseline;display:flex;flex-direction:column;gap:1px;min-width:0;font-size:10.5px;line-height:1.4;}.pdf-certificate__stamp-field{font-size:12px;font-weight:600;color:var(--pdf-ink);}.pdf-certificate__stamp-text .pdf-certificate__audit-time{white-space:normal;}.pdf-certificate__stamp-hash,.pdf-certificate__chain-stamp-hash{font-family:'JetBrains Mono','Menlo',ui-monospace,monospace;font-size:8.5px;color:var(--pdf-muted);word-break:break-all;}.pdf-certificate__stamp-digest{display:inline-block;max-width:100%;}.pdf-certificate__stamp-hash{display:block;text-align:left;}.pdf-document[dir='rtl'] .pdf-certificate__stamp-hash{text-align:right;}
.pdf-certificate__audit-note{margin:8px 0 0;font-size:9.5px;line-height:1.5;color:var(--pdf-muted);font-style:italic;}
.pdf-certificate__legal{margin-block-start:18px;padding-block-start:12px;border-block-start:1px solid var(--pdf-rule-hairline);font-size:9.5px;line-height:1.6;color:var(--pdf-muted);}
.pdf-certificate__verify{margin:8px 0 0;font-size:9.5px;line-height:1.6;color:var(--pdf-muted);}
.pdf-certificate__verify-url{font-family:'JetBrains Mono','Menlo',ui-monospace,monospace;color:var(--pdf-ink);word-break:break-all;}
.pdf-page--certificate .pdf-page__footer{page-break-before:avoid;break-before:avoid;}
@media print{html,body{background:#ffffff;}.pdf-page{box-shadow:none !important;border-radius:0 !important;margin:0 !important;}.pdf-block__section,.pdf-page__header{page-break-after:avoid;break-after:avoid;}.pdf-block,.pdf-block__lines,.pdf-block__choices,.pdf-block__signature,.pdf-block__file,.pdf-block__file-figure,.pdf-block__matrix,.pdf-block__payment,.pdf-block__barcode,.pdf-block__media,.pdf-block__rating,.pdf-block__scale,.pdf-block__date,.pdf-certificate__row,.pdf-certificate__hash{page-break-inside:avoid;break-inside:avoid;}@page{size:A4;margin:0;}}
`
