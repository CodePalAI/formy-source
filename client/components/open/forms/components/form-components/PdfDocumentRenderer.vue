<template>
  <div
    ref="rootEl"
    class="pdf-document"
    :class="{ 'pdf-document--editable': editable }"
    :dir="document.isRtl ? 'rtl' : 'ltr'"
    :style="accentStyle"
  >
    <div
      v-for="(blocks, pageIndex) in renderedPages"
      :key="pageIndex"
      class="pdf-page"
      :class="{
        'pdf-page--offstage': !isPageVisible(pageIndex),
        'pdf-page--overflowing': pageSheetsFor(pageIndex) > 1,
        'pdf-page--letterhead': !!document.letterhead,
        'pdf-page--paper': !document.letterhead && !!document.paper,
      }"
      :style="pageSurfaceStyle"
      :data-pdf-run="pageRunFor(pageIndex)"
      :data-pdf-sheets="pageSheetsFor(pageIndex) > 1 ? pageSheetsFor(pageIndex) : null"
    >
      <div
        v-if="composedLetterhead?.hasHeader"
        class="pdf-letterhead pdf-letterhead--head"
        :class="letterheadClasses"
        :style="letterheadRuleStyle"
        data-pdf-page-chrome="head"
      >
        <img
          v-if="composedLetterhead.logo"
          class="pdf-letterhead__logo"
          :src="composedLetterhead.logo"
          alt=""
        >
        <span
          v-if="composedLetterhead.name"
          class="pdf-letterhead__name"
          dir="auto"
        >{{ composedLetterhead.name }}</span>
      </div>
      <template v-if="pageIndex === 0">
        <div class="pdf-page__meta">
          <span v-if="document.isSubmission" class="pdf-page__meta-badge">
            {{ t('editor.preview.pdf.submission_badge') }}
          </span>
          <span v-else>{{ t('editor.preview.pdf.document_label') }}</span>

          <span v-if="document.fingerprint" class="pdf-page__meta-id">
            {{ document.fingerprint }}
          </span>
          <span v-else />

          <span
            dir="auto"
            :class="document.isSubmission ? 'pdf-page__meta-submitted' : ''"
          >{{ stampLabel }}</span>
        </div>
        <div class="pdf-page__header">
          <div v-if="document.cover || document.logo" class="pdf-page__brand">
            <span
              v-if="document.cover"
              class="pdf-page__cover-frame"
              :style="coverFrameStyle"
            >
              <img
                class="pdf-page__cover"
                :src="document.cover"
                :style="coverImageStyle"
                alt=""
              >
              <span
                v-if="coverOverlayColor"
                class="pdf-page__cover-tint"
                :style="{ backgroundColor: coverOverlayColor }"
              />
            </span>
            <img
              v-if="document.logo"
              class="pdf-page__logo"
              :src="document.logo"
              :style="logoStyle"
              :alt="document.title || ''"
            >
          </div>
          <p class="pdf-page__title">
            <span dir="auto">{{ document.title || t('editor.preview.pdf.untitled_form') }}</span>
          </p>
          <div
            v-if="document.description"
            class="pdf-page__description"
            v-html="sanitizedDescription"
          />
        </div>
      </template>

      <div class="pdf-page__body">
        <template v-for="(block, blockIndex) in blocks" :key="block.id || blockIndex">
          <div
            class="pdf-block-track"
            :class="trackClass(block)"
            :data-field-id="block.id || ''"
            :role="editable && block.id ? 'button' : null"
            :tabindex="editable && block.id ? 0 : null"
            :aria-pressed="editable && block.id ? selectedFieldId === block.id : null"
            :aria-label="editable && block.id ? t('editor.preview.pdf.select_field', { name: block.name || block.rawType || '' }) : null"
            @click="handleBlockClick(block, $event)"
            @keydown.enter.prevent="handleBlockClick(block, $event)"
            @keydown.space.prevent="handleBlockClick(block, $event)"
          >
            <!-- Section heading (named divider). -->
            <div
              v-if="block.renderType === 'section'"
              class="pdf-block__section"
            >
              <p class="pdf-block__section-title"><span dir="auto">{{ block.name }}</span></p>
              <div v-if="helpHtmlFor(block)" class="pdf-block__section-help" v-html="helpHtmlFor(block)" />
            </div>

            <hr
              v-else-if="block.renderType === 'divider'"
              class="pdf-block__divider"
            />

            <div
              v-else
              class="pdf-block"
              :class="[blockWidthClasses(block), blockAlignClass(block)]"
            >
            <p
              v-if="block.renderType === 'static'"
              class="pdf-block__static"
              v-html="renderStaticHtml(block)"
            />

            <!-- Code snippet block: monospace, LTR, preserves whitespace. -->
            <pre
              v-else-if="block.renderType === 'code'"
              class="pdf-block__code"
              dir="ltr"
            ><code>{{ block.content || '' }}</code></pre>

            <!-- Choice list (radio / select / multi-select).
                 Print convention: single-choice fields (radio, select) use a
                 circular radio mark, multi-choice fields use a square
                 checkbox. The visual cue tells the person filling the form
                 by hand whether to pick one option or several. -->
            <template v-else-if="block.renderType === 'choice'">
              <p v-if="showsLabel(block)" class="pdf-block__label pdf-block__label--stacked">
                <span dir="auto">{{ block.name }}</span><span v-if="block.required" class="pdf-block__required">*</span>
              </p>
              <div v-if="helpHtmlFor(block) && isHelpAbove(block)" class="pdf-block__help" v-html="helpHtmlFor(block)" />
              <div
                class="pdf-block__choices"
                :class="{ 'pdf-block__choices--single': isSingleChoice(block) }"
              >
                <span
                  v-for="(option, optionIndex) in renderableOptions(block)"
                  :key="optionIndex"
                  class="pdf-block__choice"
                >
                  <span
                    class="pdf-block__choice-mark"
                    :class="{
                      'pdf-block__choice-mark--radio': isSingleChoice(block),
                      'pdf-block__choice-mark--checked': isOptionChecked(block, option),
                    }"
                  />
                  <span dir="auto">{{ option.name || option.value || option }}</span>
                </span>
              </div>
              <div v-if="helpHtmlFor(block) && !isHelpAbove(block)" class="pdf-block__help" v-html="helpHtmlFor(block)" />
            </template>

            <!-- Boolean checkbox: yes / no pair. -->
            <template v-else-if="block.renderType === 'checkbox'">
              <div v-if="helpHtmlFor(block) && isHelpAbove(block)" class="pdf-block__help" v-html="helpHtmlFor(block)" />
              <div class="pdf-block__row">
                <p v-if="block.name && showsLabel(block)" :class="inlineLabelClass(block)">
                  <span dir="auto">{{ block.name }}</span><span v-if="block.required" class="pdf-block__required">*</span>
                </p>
                <span class="pdf-block__boolean">
                  <span class="pdf-block__boolean-option">
                    <span
                      class="pdf-block__choice-mark"
                      :class="{ 'pdf-block__choice-mark--checked': isYes(block) }"
                    />
                    <span>{{ t('editor.preview.pdf.yes') }}</span>
                  </span>
                  <span class="pdf-block__boolean-option">
                    <span
                      class="pdf-block__choice-mark"
                      :class="{ 'pdf-block__choice-mark--checked': isNo(block) }"
                    />
                    <span>{{ t('editor.preview.pdf.no') }}</span>
                  </span>
                </span>
              </div>
              <div v-if="helpHtmlFor(block) && !isHelpAbove(block)" class="pdf-block__help" v-html="helpHtmlFor(block)" />
            </template>

            <!-- Star rating. -->
            <template v-else-if="block.renderType === 'rating'">
              <div v-if="helpHtmlFor(block) && isHelpAbove(block)" class="pdf-block__help" v-html="helpHtmlFor(block)" />
              <div class="pdf-block__row">
                <p v-if="block.name && showsLabel(block)" :class="inlineLabelClass(block)">
                  <span dir="auto">{{ block.name }}</span><span v-if="block.required" class="pdf-block__required">*</span>
                </p>
                <span class="pdf-block__rating">
                  <span
                    v-for="i in ratingMax(block)"
                    :key="i"
                    class="pdf-block__rating-star"
                    :class="{ 'pdf-block__rating-star--active': i <= ratingValue(block) }"
                  >{{ i <= ratingValue(block) ? '\u2605' : '\u2606' }}</span>
                </span>
              </div>
              <div v-if="helpHtmlFor(block) && !isHelpAbove(block)" class="pdf-block__help" v-html="helpHtmlFor(block)" />
            </template>

            <!-- Numeric scale (1-N pills). -->
            <template v-else-if="block.renderType === 'scale'">
              <div v-if="helpHtmlFor(block) && isHelpAbove(block)" class="pdf-block__help" v-html="helpHtmlFor(block)" />
              <div class="pdf-block__row">
                <p v-if="block.name && showsLabel(block)" :class="inlineLabelClass(block)">
                  <span dir="auto">{{ block.name }}</span><span v-if="block.required" class="pdf-block__required">*</span>
                </p>
                <span class="pdf-block__scale" dir="ltr">
                  <span
                    v-for="step in scaleSteps(block)"
                    :key="step"
                    class="pdf-block__scale-pill"
                    :class="{ 'pdf-block__scale-pill--active': Number(block.answer) === step }"
                  >{{ step }}</span>
                </span>
              </div>
              <div v-if="hasScaleEndpoints(block)" class="pdf-block__scale-endpoints" dir="ltr">
                <span class="pdf-block__scale-endpoint" dir="auto">{{ block.minLabel || '' }}</span>
                <span class="pdf-block__scale-endpoint pdf-block__scale-endpoint--max" dir="auto">{{ block.maxLabel || '' }}</span>
              </div>
              <div v-if="helpHtmlFor(block) && !isHelpAbove(block)" class="pdf-block__help" v-html="helpHtmlFor(block)" />
            </template>

            <!-- Signature (own track with caption, or rendered image when filled). -->
            <template v-else-if="block.renderType === 'signature'">
              <p v-if="showsLabel(block)" class="pdf-block__label pdf-block__label--stacked">
                <span dir="auto">{{ block.name }}</span><span v-if="block.required" class="pdf-block__required">*</span>
              </p>
              <div v-if="helpHtmlFor(block) && isHelpAbove(block)" class="pdf-block__help" v-html="helpHtmlFor(block)" />
              <!-- "חתימה וחותמת": the signer's sheet, stamp under signature,
                   in the larger stamp box. A blank form leaves room to stamp
                   and sign by hand. -->
              <div
                v-if="block.stamped && (signatureImage(block) || !block.isSubmission)"
                class="pdf-block__signature pdf-block__signature--stamped"
              >
                <div
                  class="pdf-block__stamp-box"
                  :class="{ 'pdf-block__stamp-box--blank': !signatureImage(block) }"
                >
                  <img
                    v-if="signatureImage(block)"
                    class="pdf-block__stamp-image"
                    :src="signatureImage(block)"
                    :alt="t('editor.preview.pdf.stamp_caption')"
                  >
                  <span v-else class="pdf-block__stamp-hint">{{ t('editor.preview.pdf.stamp_area') }}</span>
                </div>
                <div class="pdf-block__signature-caption">
                  <span>{{ t('editor.preview.pdf.stamp_caption') }}</span>
                  <span v-if="!block.isSubmission" class="pdf-block__signature-caption-date">{{ t('editor.preview.pdf.date_label') }}: <span dir="ltr">____ / ____ / ________</span></span>
                </div>
              </div>
              <div v-else class="pdf-block__signature">
                <img
                  v-if="signatureImage(block)"
                  class="pdf-block__signature-image"
                  :src="signatureImage(block)"
                  :alt="t('editor.preview.pdf.signature_caption')"
                >
                <div
                  v-else-if="signatureFileName(block)"
                  class="pdf-block__signature-file"
                  dir="auto"
                >
                  {{ signatureFileName(block) }}
                </div>
                <div v-else-if="isBlankInSubmission(block)" class="pdf-block__signature-file">
                  <span class="pdf-block__empty">{{ t('editor.preview.pdf.no_answer') }}</span>
                </div>
                <div v-else class="pdf-block__signature-line" />
                <div class="pdf-block__signature-caption">
                  <span>{{ t('editor.preview.pdf.signature_caption') }}</span>
                  <!-- The `__ / __ / ____` date skeleton is a place for a
                       hand-written signing date. A submission copy already
                       carries its submitted-at stamp in the page header. -->
                  <span v-if="!block.isSubmission" class="pdf-block__signature-caption-date">{{ t('editor.preview.pdf.date_label') }}: <span dir="ltr">____ / ____ / ________</span></span>
                </div>
              </div>
              <div v-if="helpHtmlFor(block) && !isHelpAbove(block)" class="pdf-block__help" v-html="helpHtmlFor(block)" />
            </template>

            <!-- Matrix grid. -->
            <template v-else-if="block.renderType === 'matrix'">
              <p v-if="showsLabel(block)" class="pdf-block__label pdf-block__label--stacked">
                <span dir="auto">{{ block.name }}</span><span v-if="block.required" class="pdf-block__required">*</span>
              </p>
              <div v-if="helpHtmlFor(block) && isHelpAbove(block)" class="pdf-block__help" v-html="helpHtmlFor(block)" />
              <table class="pdf-block__matrix">
                <thead>
                  <tr>
                    <th />
                    <th v-for="col in matrixColumns(block)" :key="col"><span dir="auto">{{ col }}</span></th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="row in matrixRows(block)" :key="row">
                    <th scope="row"><span dir="auto">{{ row }}</span></th>
                    <td v-for="col in matrixColumns(block)" :key="col">
                      <span
                        class="pdf-block__choice-mark pdf-block__choice-mark--radio"
                        :class="{ 'pdf-block__choice-mark--checked': matrixSelected(block, row, col) }"
                      />
                    </td>
                  </tr>
                </tbody>
              </table>
              <div v-if="helpHtmlFor(block) && !isHelpAbove(block)" class="pdf-block__help" v-html="helpHtmlFor(block)" />
            </template>

            <template v-else-if="block.renderType === 'repeater'">
              <p v-if="showsLabel(block)" class="pdf-block__label pdf-block__label--stacked">
                <span dir="auto">{{ block.name }}</span><span v-if="block.isContinuation" class="pdf-block__label-continued">{{ t('editor.preview.pdf.continued') }}</span><span v-else-if="block.required" class="pdf-block__required">*</span>
              </p>
              <div v-if="helpHtmlFor(block)" class="pdf-block__help" v-html="helpHtmlFor(block)" />
              <table v-if="block.repeaterRows?.length || !block.isSubmission" class="pdf-block__repeater">
                <thead>
                  <tr>
                    <th class="pdf-block__repeater-index">#</th>
                    <th v-for="column in block.repeaterColumns" :key="column.id"><span dir="auto">{{ column.label }}</span></th>
                  </tr>
                </thead>
                <tbody>
                  <template v-if="block.repeaterRows?.length">
                    <tr v-for="entry in block.repeaterRows" :key="entry.position">
                      <th scope="row" class="pdf-block__repeater-index">{{ entry.position }}</th>
                      <td v-for="(column, index) in block.repeaterColumns" :key="column.id">
                        <span v-if="entry.cells?.[index]" dir="auto">{{ entry.cells[index] }}</span>
                        <span v-if="index === block.repeaterColumns.length - 1 && entry.extra?.length" class="pdf-block__repeater-extra">{{ ' ' }}<span dir="auto">{{ entry.extra.join(', ') }}</span></span>
                      </td>
                    </tr>
                  </template>
                  <template v-else>
                    <tr v-for="position in PDF_REPEATER_BLANK_ROWS" :key="position">
                      <th scope="row" class="pdf-block__repeater-index">{{ position }}</th>
                      <td v-for="column in block.repeaterColumns" :key="column.id" />
                    </tr>
                  </template>
                </tbody>
                <tfoot v-if="block.repeaterTotal">
                  <tr>
                    <th class="pdf-block__repeater-index" />
                    <th class="pdf-block__repeater-total" :colspan="Math.max(1, block.repeaterColumns.length)">
                      <span dir="auto">{{ block.repeaterTotal.label || t('editor.preview.pdf.repeater_total') }}</span>: <span dir="ltr">{{ block.repeaterTotal.formatted }}</span>
                    </th>
                  </tr>
                </tfoot>
              </table>
              <div v-else class="pdf-block__repeater-empty">
                <span class="pdf-block__empty">{{ t('editor.preview.pdf.no_answer') }}</span>
              </div>
            </template>

            <!-- Payment placeholder. -->
            <template v-else-if="block.renderType === 'payment'">
              <p v-if="showsLabel(block)" class="pdf-block__label pdf-block__label--stacked">
                <span dir="auto">{{ block.name }}</span><span v-if="block.required" class="pdf-block__required">*</span>
              </p>
              <div v-if="helpHtmlFor(block) && isHelpAbove(block)" class="pdf-block__help" v-html="helpHtmlFor(block)" />
              <div class="pdf-block__payment">
                <template v-if="hasPaymentDetails(block)">
                  <p v-if="paymentAmountLabel(block)" class="pdf-block__payment-label">
                    {{ t('editor.preview.pdf.payment_amount_label') }}:
                    <span dir="auto">{{ paymentAmountLabel(block) }}</span>
                  </p>
                  <p v-if="paymentReference(block)" class="pdf-block__payment-label">
                    {{ t('editor.preview.pdf.payment_reference_label') }}:
                    <span dir="ltr">{{ paymentReference(block) }}</span>
                  </p>
                  <p v-if="paymentStatusLabel(block)" class="pdf-block__payment-label">
                    {{ t('editor.preview.pdf.payment_status_label') }}:
                    <span dir="auto">{{ paymentStatusLabel(block) }}</span>
                  </p>
                </template>
                <p v-else-if="isBlankInSubmission(block)" class="pdf-block__payment-label">
                  <span class="pdf-block__empty">{{ t('editor.preview.pdf.no_answer') }}</span>
                </p>
                <p v-else class="pdf-block__payment-label">{{ t('editor.preview.pdf.payment_placeholder') }}</p>
              </div>
              <div v-if="helpHtmlFor(block) && !isHelpAbove(block)" class="pdf-block__help" v-html="helpHtmlFor(block)" />
            </template>

            <!-- Barcode / QR code reader placeholder. -->
            <template v-else-if="block.renderType === 'barcode'">
              <p v-if="showsLabel(block)" class="pdf-block__label pdf-block__label--stacked">
                <span dir="auto">{{ block.name }}</span><span v-if="block.required" class="pdf-block__required">*</span>
              </p>
              <div v-if="helpHtmlFor(block) && isHelpAbove(block)" class="pdf-block__help" v-html="helpHtmlFor(block)" />
              <div v-if="barcodeSubmissionValue(block)" class="pdf-block__row">
                <span class="pdf-block__line pdf-block__line--filled pdf-block__line--ltr" dir="ltr">{{ barcodeSubmissionValue(block) }}</span>
              </div>
              <div v-else-if="isBlankInSubmission(block)" class="pdf-block__row">
                <span class="pdf-block__line pdf-block__line--filled"><span class="pdf-block__empty">{{ t('editor.preview.pdf.no_answer') }}</span></span>
              </div>
              <div v-else class="pdf-block__barcode">
                <span class="pdf-block__barcode-label">
                  {{ block.rawType === 'qrcode' ? t('editor.preview.pdf.qrcode_placeholder') : t('editor.preview.pdf.barcode_placeholder') }}
                </span>
              </div>
              <div v-if="helpHtmlFor(block) && !isHelpAbove(block)" class="pdf-block__help" v-html="helpHtmlFor(block)" />
            </template>

            <!--
              Image block — deliberately captionless, matching buildPdfHtml.
              `block.name` is the editor's label for the block (required, and
              defaulting to "תמונה"), never something the author asked to have
              printed, so it stays in `alt` and out of the page. A visible
              caption is a text block, which renders on the web form too.
            -->
            <template v-else-if="block.renderType === 'image'">
              <figure class="pdf-block__media">
                <img
                  v-if="block.imageSrc"
                  :src="block.imageSrc"
                  :alt="block.name || ''"
                  class="pdf-block__media-image"
                />
                <div v-else class="pdf-block__media-placeholder">
                  {{ t('editor.preview.pdf.image_placeholder') }}
                </div>
              </figure>
            </template>

            <!-- Video block (printed as a placeholder card with the URL). -->
            <template v-else-if="block.renderType === 'video'">
              <figure class="pdf-block__media">
                <div class="pdf-block__media-placeholder pdf-block__media-placeholder--video">
                  <span class="pdf-block__media-icon" aria-hidden="true">▶</span>
                  <span>{{ t('editor.preview.pdf.video_placeholder') }}</span>
                </div>
                <figcaption v-if="block.videoSrc || block.name" class="pdf-block__media-caption">
                  <span v-if="block.name" dir="auto">{{ block.name }}</span>
                  <span v-if="block.videoSrc" class="pdf-block__media-url" dir="ltr">{{ block.videoSrc }}</span>
                </figcaption>
              </figure>
            </template>

            <!-- Textarea. -->
            <template v-else-if="block.renderType === 'textarea'">
              <p v-if="showsLabel(block)" class="pdf-block__label pdf-block__label--stacked">
                <span dir="auto">{{ block.name }}</span><span v-if="block.isContinuation" class="pdf-block__label-continued">{{ t('editor.preview.pdf.continued') }}</span><span v-else-if="block.required" class="pdf-block__required">*</span>
              </p>
              <div v-if="helpHtmlFor(block) && isHelpAbove(block)" class="pdf-block__help" v-html="helpHtmlFor(block)" />
              <div class="pdf-block__lines">
                <template v-if="hasAnswer(block)">
                  <p class="pdf-block__line pdf-block__line--filled"><template v-if="answerLines(formatAnswer(block)).length > 1"><span v-for="(line, idx) in answerLines(formatAnswer(block))" :key="idx" class="pdf-block__answer-line" dir="auto">{{ line }}</span></template><span v-else dir="auto">{{ formatAnswer(block) }}</span></p>
                </template>
                <template v-else-if="isBlankInSubmission(block)">
                  <p class="pdf-block__line pdf-block__line--filled"><span class="pdf-block__empty">{{ t('editor.preview.pdf.no_answer') }}</span></p>
                </template>
                <template v-else>
                  <span class="pdf-block__line" />
                  <span class="pdf-block__line" />
                  <span class="pdf-block__line" />
                </template>
              </div>
              <div v-if="helpHtmlFor(block) && !isHelpAbove(block)" class="pdf-block__help" v-html="helpHtmlFor(block)" />
            </template>

            <!-- File upload — embedded photos, plus a chip per other file. -->
            <template v-else-if="block.renderType === 'file'">
              <p v-if="showsLabel(block)" class="pdf-block__label pdf-block__label--stacked">
                <span dir="auto">{{ block.name }}</span><span v-if="block.required" class="pdf-block__required">*</span>
              </p>
              <div v-if="helpHtmlFor(block) && isHelpAbove(block)" class="pdf-block__help" v-html="helpHtmlFor(block)" />
              <div v-if="fileImages(block).length" class="pdf-block__file-gallery">
                <figure
                  v-for="(entry, idx) in fileImages(block)"
                  :key="`img-${idx}`"
                  class="pdf-block__file-figure"
                  :class="fileGalleryModifier(block)"
                >
                  <img
                    class="pdf-block__file-image"
                    :src="entry.src"
                    :alt="entry.name || block.name || ''"
                  >
                </figure>
              </div>
              <ul v-if="fileDocuments(block).length" class="pdf-block__file-list">
                <li v-for="(entry, idx) in fileDocuments(block)" :key="`doc-${idx}`" class="pdf-block__file">
                  <span class="pdf-block__file-icon" aria-hidden="true">⎘</span>
                  <span class="pdf-block__file-label" dir="auto">{{ entry.name }}</span>
                </li>
              </ul>
              <template v-else-if="!fileImages(block).length">
                <div v-if="isBlankInSubmission(block)" class="pdf-block__file">
                  <span class="pdf-block__empty">{{ t('editor.preview.pdf.no_answer') }}</span>
                </div>
                <div v-else class="pdf-block__file">
                  <span class="pdf-block__file-icon" aria-hidden="true">⎘</span>
                  <span class="pdf-block__file-label">{{ t('editor.preview.pdf.file_placeholder') }}</span>
                </div>
              </template>
              <div v-if="helpHtmlFor(block) && !isHelpAbove(block)" class="pdf-block__help" v-html="helpHtmlFor(block)" />
            </template>

            <!-- Date split boxes. -->
            <template v-else-if="block.renderType === 'date'">
              <div v-if="helpHtmlFor(block) && isHelpAbove(block)" class="pdf-block__help" v-html="helpHtmlFor(block)" />
              <div class="pdf-block__row">
                <p v-if="block.name && showsLabel(block)" :class="inlineLabelClass(block)">
                  <span dir="auto">{{ block.name }}</span><span v-if="block.required" class="pdf-block__required">*</span>
                </p>
                <span v-if="isBlankInSubmission(block)" class="pdf-block__line pdf-block__line--filled">
                  <span class="pdf-block__empty">{{ t('editor.preview.pdf.no_answer') }}</span>
                </span>
                <span v-else class="pdf-block__date">
                  <!--
                    An hours-only field only returns boxes when unanswered, so
                    this is the blank printable form: it needs a slot for a
                    time, not a date it cannot store.
                  -->
                  <template v-if="dateAnswer(block).parts && block.timeOnly">
                    <span class="pdf-block__date-cell" />
                    <span class="pdf-block__date-sep">:</span>
                    <span class="pdf-block__date-cell" />
                  </template>
                  <template v-else-if="dateAnswer(block).parts">
                    <span class="pdf-block__date-cell">{{ dateAnswer(block).parts[0] }}</span>
                    <span class="pdf-block__date-sep">/</span>
                    <span class="pdf-block__date-cell">{{ dateAnswer(block).parts[1] }}</span>
                    <span class="pdf-block__date-sep">/</span>
                    <span class="pdf-block__date-cell pdf-block__date-cell--year">{{ dateAnswer(block).parts[2] }}</span>
                    <span v-if="dateAnswer(block).text" class="pdf-block__date-time">{{ dateAnswer(block).text }}</span>
                  </template>
                  <template v-else>{{ dateAnswer(block).text }}</template>
                </span>
              </div>
              <div v-if="helpHtmlFor(block) && !isHelpAbove(block)" class="pdf-block__help" v-html="helpHtmlFor(block)" />
            </template>

            <!-- Default inline text input. -->
            <template v-else>
              <div v-if="helpHtmlFor(block) && isHelpAbove(block)" class="pdf-block__help" v-html="helpHtmlFor(block)" />
              <div class="pdf-block__row">
                <p v-if="block.name && showsLabel(block)" :class="inlineLabelClass(block)">
                  <span dir="auto">{{ block.name }}</span><span v-if="block.required" class="pdf-block__required">*</span>
                </p>
                <span
                  v-if="isBlankInSubmission(block)"
                  class="pdf-block__line pdf-block__line--filled"
                ><span class="pdf-block__empty">{{ t('editor.preview.pdf.no_answer') }}</span></span>
                <span
                  v-else
                  class="pdf-block__line"
                  :class="{
                    'pdf-block__line--filled': hasAnswer(block),
                    'pdf-block__line--ltr': block.isLtrValue,
                  }"
                  :dir="block.isLtrValue ? 'ltr' : null"
                ><template
                  v-if="hasAnswer(block) && !block.isLtrValue"
                ><template v-if="answerLines(maskedAnswer(block)).length > 1"><span v-for="(line, idx) in answerLines(maskedAnswer(block))" :key="idx" class="pdf-block__answer-line" dir="auto">{{ line }}</span></template><span v-else dir="auto">{{ maskedAnswer(block) }}</span></template><template v-else>{{ hasAnswer(block) ? maskedAnswer(block) : '' }}</template></span>
              </div>
              <div v-if="helpHtmlFor(block) && !isHelpAbove(block)" class="pdf-block__help" v-html="helpHtmlFor(block)" />
            </template>
          </div>

          <div
            v-if="editable && block.id && selectedFieldId === block.id"
            class="pdf-block-track__toolbar"
            :dir="document.isRtl ? 'rtl' : 'ltr'"
            @click.stop
          >
            <button
              type="button"
              class="pdf-block-track__btn"
              :aria-label="t('editor.preview.pdf.move_up')"
              :title="t('editor.preview.pdf.move_up')"
              :disabled="!canMoveBlock(block, -1)"
              @click.stop="emitAction('move-up', block)"
            >↑</button>
            <button
              type="button"
              class="pdf-block-track__btn"
              :aria-label="t('editor.preview.pdf.move_down')"
              :title="t('editor.preview.pdf.move_down')"
              :disabled="!canMoveBlock(block, 1)"
              @click.stop="emitAction('move-down', block)"
            >↓</button>
            <button
              type="button"
              class="pdf-block-track__btn"
              :aria-label="t('editor.field_panel.duplicate')"
              :title="t('editor.field_panel.duplicate')"
              @click.stop="emitAction('duplicate', block)"
            >⎘</button>
            <button
              type="button"
              class="pdf-block-track__btn pdf-block-track__btn--danger"
              :aria-label="t('editor.field_panel.remove')"
              :title="t('editor.field_panel.remove')"
              @click.stop="emitAction('remove', block)"
            >×</button>
          </div>
        </div>
        </template>

        <p v-if="!blocks.length" class="pdf-block__help">
          {{ t('editor.preview.pdf.empty') }}
        </p>
      </div>

      <div class="pdf-page__footer">
        <span class="pdf-page__footer-title">
          <span dir="auto">{{ document.title || t('editor.preview.pdf.untitled_form') }}</span>
        </span>
        <span class="pdf-page__footer-fingerprint">{{ document.fingerprint || '' }}</span>
        <span class="pdf-page__footer-pages">
          {{ t('editor.preview.pdf.page_counter', { page: sheetNumberFor(pageIndex), total: totalSheets }) }}
        </span>
      </div>

      <div
        v-if="composedLetterhead?.hasFooter"
        class="pdf-letterhead pdf-letterhead--foot"
        :class="letterheadClasses"
        :style="letterheadRuleStyle"
        data-pdf-page-chrome="foot"
      >
        <span class="pdf-letterhead__contact" dir="auto">{{ composedLetterhead.contact }}</span>
      </div>
    </div>
  </div>
</template>

<script setup>
import { formatPdfTimestamp } from '~/lib/forms/pdf/timestamps.js'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import '~/css/pdf.css'
import {
  PDF_REPEATER_BLANK_ROWS,
  formatAnswer as formatAnswerUtil,
  formatPaymentAmount,
  paymentStatusI18nKey,
  pdfBlockAlignClass,
  pdfBlockSpan,
  pdfBlockWidthClass,
  pdfFileGalleryLayout,
  resolvePdfFileEntries,
  resolveSignatureFileName,
  resolveSignatureImageSource,
} from '~/lib/forms/pdf/PdfDocumentModel.js'
import { packRowsIntoPages, readPdfLayout } from '~/lib/forms/pdf/measuredPagination.js'
import { sanitizePdfDescription } from '~/lib/forms/pdf/sanitizeDescription.js'
import { pdfDateAnswer } from '~/lib/forms/pdf/dateAnswer.js'
import { scaleValues } from '~/lib/forms/scale-values.js'
import {
  pdfCoverFrameStyle,
  pdfCoverImageStyle,
  pdfCoverOverlayColor,
  pdfLogoStyle,
} from '~/lib/forms/branding.js'
import { pdfPageSurfaceStyle } from '~/lib/forms/letterhead.js'
import { cssUrl } from '~/lib/forms/page-background.js'

const props = defineProps({
  document: {
    type: Object,
    required: true,
  },
  /**
   * Which page to show. Every page is always rendered — the rest are moved
   * offstage rather than dropped, because pagination is corrected by measuring
   * the laid-out document and a page that was never laid out cannot be
   * measured. `null` shows the whole document.
   */
  pageIndex: {
    type: Number,
    default: null,
  },
  /**
   * When true, blocks are rendered as click-to-select targets and a
   * floating toolbar appears on the selected block. Used by the form
   * editor preview only — server export and respondent paths leave
   * this false so exported PDFs never carry editor affordances.
   */
  editable: {
    type: Boolean,
    default: false,
  },
  /**
   * Field id of the currently selected block (when `editable`).
   */
  selectedFieldId: {
    type: String,
    default: null,
  },
})

const emit = defineEmits(['select', 'action', 'update:pages', 'update:layout-warnings'])

const { t } = useI18n()

/**
 * Printed branding geometry, derived from the same helpers the web form and
 * the export renderer use so a preview, a print and a server-side PDF cannot
 * disagree about where the cover sits or how large the logo is.
 */
const coverFrameStyle = computed(() => pdfCoverFrameStyle(props.document?.coverSettings))
const coverImageStyle = computed(() => pdfCoverImageStyle(props.document?.coverSettings))
const coverOverlayColor = computed(() => pdfCoverOverlayColor(props.document?.coverSettings))
const logoStyle = computed(() => pdfLogoStyle(props.document?.logoSettings))

/**
 * Flat ordered list of block ids across all pages, used to compute
 * move-up / move-down boundary state for the inline toolbar without
 * recomputing it on every render.
 */
const flatBlockIds = computed(() => {
  const pages = props.document?.pages || []
  const ids = []
  for (const page of pages) {
    if (!Array.isArray(page)) continue
    for (const block of page) {
      if (block?.id) ids.push(block.id)
    }
  }
  return ids
})

function trackClass(block) {
  return {
    [`pdf-block-track--span-${pdfBlockSpan(block)}`]: true,
    'pdf-block-track--selectable': props.editable && !!block?.id,
    'pdf-block-track--selected': props.editable && !!block?.id && props.selectedFieldId === block.id,
  }
}

/**
 * `block.labelLayout` is resolved once in the model (`resolveLabelLayout`) by
 * measuring the label against the width its grid span actually gives it, so
 * this preview and `buildPdfHtml.js` cannot disagree about which labels need
 * their own line above the writing rule.
 */
function inlineLabelClass(block) {
  return block?.labelLayout === 'stacked'
    ? 'pdf-block__label pdf-block__label--wrap'
    : 'pdf-block__label'
}

/**
 * Mirror of `autoLines()` in `buildPdfHtml.js`. A multi-line answer is several
 * paragraphs, but `dir="auto"` resolves direction only once per element — so a
 * single wrapper lets an English first line impose LTR on every Hebrew line
 * below it. Splitting into physical lines lets the template give each line its
 * own direction.
 */
function answerLines(value) {
  return String(value ?? '').replace(/\r\n?/g, '\n').split('\n')
}

/**
 * Apply the same width modifier classes the server pipeline emits, so the
 * Vue preview and the Browsershot HTML render byte-identical markup.
 *
 * In editable mode the outer `.pdf-block-track` is the actual grid item of
 * `.pdf-page__body` (the inner `.pdf-block` then sits in a column flex
 * context inside the track) — so the span modifier MUST live on the track,
 * not the inner block, otherwise `grid-column` lands on an element that is
 * not a grid item and is ignored. We therefore only emit the inner span class
 * when the track is `display: contents` (i.e. non-editable), where the inner
 * `.pdf-block` itself is the grid item.
 */
function blockWidthClasses(block) {
  if (props.editable) return {}
  const raw = pdfBlockWidthClass(block).trim()
  if (!raw) return {}
  return raw.split(/\s+/).reduce((acc, cls) => {
    acc[cls] = true
    return acc
  }, {})
}

/**
 * Authored text alignment, from the same helper the server pipeline uses.
 *
 * Deliberately separate from `blockWidthClasses()`: that one returns nothing
 * in editable mode because the grid span has to live on the track instead, and
 * folding alignment into it would have made the control dead in the editor's
 * PDF preview — the exact surface where authors click these buttons.
 * Alignment is a plain `text-align` on the block itself, so it belongs on
 * `.pdf-block` in both modes.
 */
function blockAlignClass(block) {
  return pdfBlockAlignClass(block).trim()
}

/**
 * The opted-in brand accent, as inline custom properties.
 *
 * `undefined` for a form that never asked, so the element carries no `style`
 * attribute at all and the stylesheet's own defaults apply untouched — the
 * preview for an existing form is unchanged by this feature. The values are
 * canonical hex from `resolvePdfAccent`, never raw author input.
 */
const accentStyle = computed(() => {
  const accent = props.document?.accent
  const font = props.document?.font
  if (!accent?.branded && !font?.stack) return undefined

  return {
    ...(accent?.branded ? { '--pdf-accent': accent.accent, '--pdf-accent-ink': accent.accentInk } : {}),
    // The form's curated font (see form-typography.js); absent for the default.
    ...(font?.stack ? { fontFamily: font.stack } : {}),
  }
})


/**
 * The page's letterhead margins and artwork, or its paper colour, from the
 * same helper the printed document uses (see `buildPdfHtml.js`). `undefined`
 * for a form with neither, so its pages carry no `style` at all.
 */
const pageSurfaceStyle = computed(() => (
  pdfPageSurfaceStyle(props.document?.letterhead || null, props.document?.paper || null, cssUrl) || undefined
))

const composedLetterhead = computed(() => (
  props.document?.letterhead?.mode === 'composed' ? props.document.letterhead : null
))

const letterheadClasses = computed(() => {
  const letterhead = composedLetterhead.value
  if (!letterhead) return []
  return [`pdf-letterhead--${letterhead.align}`, letterhead.rule ? 'pdf-letterhead--rule' : '']
})

const letterheadRuleStyle = computed(() => {
  const letterhead = composedLetterhead.value
  return letterhead?.rule && letterhead.ruleColor ? { '--pdf-letterhead-rule': letterhead.ruleColor } : undefined
})

/**
 * `hide_field_name` is the author saying the field's wording already lives in
 * the text above it. The web form keeps the label mounted and hides it
 * visually for screen readers; paper has no such split, so it is simply not
 * printed.
 */
function showsLabel(block) {
  return !block?.hideName
}

/**
 * Help text sits either side of the field body, matching the `help_position`
 * choice the web form already honours. Every branch renders both slots and
 * exactly one fills, so this preview and the server pipeline cannot drift.
 */
function isHelpAbove(block) {
  return block?.helpPosition === 'above_input'
}

function hasScaleEndpoints(block) {
  return !!(block?.minLabel || block?.maxLabel)
}

function handleBlockClick(block, event) {
  if (!props.editable || !block?.id) return
  event?.stopPropagation?.()
  emit('select', block.id)
}

function emitAction(type, block) {
  if (!props.editable || !block?.id) return
  emit('action', { type, fieldId: block.id })
}

function canMoveBlock(block, delta) {
  if (!block?.id) return false
  const ids = flatBlockIds.value
  const idx = ids.indexOf(block.id)
  if (idx < 0) return false
  const target = idx + delta
  return target >= 0 && target < ids.length
}

function normalizePageBlocks(blocks, absolutePageIndex) {
  if (!Array.isArray(blocks)) return []
  // A leading divider right under the title creates a visual "double rule".
  if (absolutePageIndex === 0 && blocks[0]?.renderType === 'divider') {
    return blocks.slice(1)
  }
  return blocks
}

const rootEl = ref(null)

/**
 * Pagination as `PdfDocumentModel` estimated it — the first paint, and the
 * fallback whenever the document cannot be measured honestly.
 */
const estimatedPages = computed(() => {
  const pages = props.document?.pages || []
  if (pages.length === 0) return [[]]
  return pages.map((blocks, index) => normalizePageBlocks(blocks, index))
})

/**
 * Pagination as the browser actually laid it out. `null` until the first
 * measurement lands, and reset whenever the document changes.
 */
const measuredPages = shallowRef(null)

// Which vertical run each measured page belongs to, kept alongside the split.
const measuredRuns = shallowRef([])

// How many printed sheets each measured page takes. Always 1 except where a
// single block is taller than A4 and the printer has to cut it.
const measuredSheets = shallowRef([])

// The blocks behind those cuts, so the editor can name them rather than just
// report that the document is over-long somewhere.
const oversizedBlocks = shallowRef([])

const renderedPages = computed(() => measuredPages.value || estimatedPages.value)

function isPageVisible(index) {
  if (props.pageIndex === null) return true
  const last = Math.max(0, renderedPages.value.length - 1)
  return Math.min(Math.max(props.pageIndex, 0), last) === index
}

/**
 * Which vertical run a page belongs to. Author-placed page breaks split the
 * document into runs, and repagination must never merge two of them, so the run
 * travels with the page rather than being re-derived from the current split.
 */
function pageRunFor(index) {
  if (measuredPages.value) return measuredRuns.value[index] ?? 0
  return props.document?.pageRuns?.[index] ?? 0
}

/**
 * Printed sheets for a page.
 *
 * A block taller than A4 cannot be moved to a page where it fits, so the
 * printer cuts it. Showing "page 3 of 5" on what prints as sheet 5 of 7 is the
 * same lie measured pagination exists to remove, so the counter is expressed in
 * sheets as soon as any page needs more than one.
 */
function pageSheetsFor(index) {
  const sheets = measuredSheets.value[index]
  return sheets > 1 ? sheets : 1
}

const totalSheets = computed(() => {
  let total = 0
  for (let i = 0; i < renderedPages.value.length; i += 1) total += pageSheetsFor(i)
  return total
})

/** The sheet a page's footer prints on — the last one, since it follows the body. */
function sheetNumberFor(index) {
  let sheet = 0
  for (let i = 0; i <= index; i += 1) sheet += pageSheetsFor(i)
  return sheet
}

/** True when any page holds a block the printer will have to cut. */
const hasOversizedBlock = computed(() => totalSheets.value > renderedPages.value.length)

/* ── Measured pagination ─────────────────────────────────────────────────────
 * The estimate charges every rich-text block a flat height, so a page holding
 * long prose silently grows past A4 and the print engine spills it onto an
 * extra, near-empty sheet. Rather than tune constants that can never describe
 * wrapped text, we let the browser lay the document out and then repack the
 * rows it produced against the page's real budget. See `measuredPagination.js`.
 */

// Measurement changes the split, which re-renders, which triggers measurement.
// Block heights do not depend on which page a block sits on, so it settles on
// the second pass; the cap only exists so a pathological document cannot spin.
const MAX_MEASURE_PASSES = 4
let measurePasses = 0
let measureScheduled = false

function measureAndRepack() {
  measureScheduled = false
  if (typeof window === 'undefined') return
  const root = rootEl.value
  if (!root) return

  const layout = readPdfLayout(root, window)
  if (!layout) return

  const current = renderedPages.value
  const flat = current.flat()
  let measuredItems = 0
  for (const row of layout.rows) measuredItems += row.items.length
  // Every block renders exactly one grid child, so the counts must agree. When
  // they do not — the empty-form placeholder is a grid child with no block
  // behind it — the row-to-block mapping cannot be trusted, so leave the
  // estimate alone rather than reshuffle content by guesswork.
  if (!flat.length || measuredItems !== flat.length) return

  const packed = packRowsIntoPages(layout.rows, layout.budgets)
  if (!packed.length) return

  const next = []
  const runs = []
  const sheets = []
  // Which blocks the printer will have to cut. Naming them turns "something on
  // this form is too tall" into "this block is too tall", which is the
  // difference between a warning an author can act on and one they can only
  // dismiss.
  const oversized = []
  let cursor = 0
  for (const page of packed) {
    let count = 0
    for (let r = page.start; r < page.end; r += 1) count += layout.rows[r].items.length
    const blocks = flat.slice(cursor, cursor + count)
    next.push(blocks)
    runs.push(Number(layout.rows[page.start].run) || 0)
    sheets.push(page.sheets > 1 ? page.sheets : 1)
    if (page.sheets > 1) {
      for (const block of blocks) {
        oversized.push({ id: block?.id ?? null, name: blockLabel(block), sheets: page.sheets })
      }
    }
    cursor += count
  }

  // The sheet count can change without the split changing — a block growing
  // past a second page keeps the same one-block page — so it is committed
  // before the early return below.
  measuredSheets.value = sheets
  oversizedBlocks.value = oversized

  if (samePageSplit(current, next)) return
  measuredRuns.value = runs
  measuredPages.value = next
  scheduleMeasure()
}

function samePageSplit(a, b) {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i += 1) {
    if (a[i].length !== b[i].length) return false
  }
  return true
}

function scheduleMeasure() {
  if (measureScheduled || measurePasses >= MAX_MEASURE_PASSES) return
  measureScheduled = true
  measurePasses += 1
  nextTick(measureAndRepack)
}

function restartMeasurement() {
  measurePasses = 0
  measuredPages.value = null
  measuredRuns.value = []
  measuredSheets.value = []
  oversizedBlocks.value = []
  scheduleMeasure()
}

// Wrapping — and therefore pagination — moves when the Hebrew webfont swaps in,
// so the first honest measurement is only possible once fonts have settled.
onMounted(() => {
  scheduleMeasure()
  const fonts = typeof document !== 'undefined' ? document.fonts : null
  if (fonts?.ready?.then) fonts.ready.then(restartMeasurement).catch(() => {})
})

watch(() => props.document, restartMeasurement)

watch(renderedPages, (pages) => emit('update:pages', pages), { immediate: true })

// The editor turns this into an explanation the author can act on: a block
// taller than a page is the one layout problem no automatic repagination can
// solve for them.
watch(
  [hasOversizedBlock, totalSheets, oversizedBlocks],
  ([oversized, sheets, blocks]) => emit('update:layout-warnings', {
    oversizedBlock: oversized,
    sheets,
    blocks: oversized ? blocks : [],
  }),
  { immediate: true },
)

onBeforeUnmount(() => {
  measurePasses = MAX_MEASURE_PASSES
})

const todayLabel = computed(() => {
  try {
    return new Date().toLocaleDateString(props.document?.isRtl ? 'he-IL' : 'en-GB')
  } catch {
    return ''
  }
})

const stampLabel = computed(() => {
  if (props.document?.isSubmission) {
    return formatPdfTimestamp(props.document.submittedAt, props.document.isRtl) || '—'
  }
  return todayLabel.value
})

const sanitizedDescription = computed(() => sanitizePdfDescription(props.document?.description || '', { title: props.document?.title || '' }))

// Field help is rich text (Quill `<p>…</p>`) — sanitize and render as HTML so
// the preview matches the web form instead of printing literal tags.
function helpHtmlFor(block) {
  return sanitizePdfDescription(block?.help || '')
}

function hasAnswer(block) {
  if (!block) return false
  return block.answer !== undefined && block.answer !== null && block.answer !== ''
}

/**
 * A submission copy is a record, not a form to fill in. When a block carries no
 * answer we print an explicit "not answered" marker instead of the blank writing
 * lines / placeholder cards that only make sense on a printable blank form.
 * Mirrors `isBlankInSubmission()` in `buildPdfHtml.js` — keep both in sync.
 */
function isBlankInSubmission(block) {
  return !!block?.isSubmission && !hasAnswer(block)
}

function paymentReference(block) {
  return typeof block?.paymentReference === 'string' ? block.paymentReference : ''
}

function paymentStatus(block) {
  return typeof block?.paymentStatus === 'string' ? block.paymentStatus : ''
}

function paymentStatusLabel(block) {
  const raw = paymentStatus(block)
  if (!raw) return ''
  const key = paymentStatusI18nKey(raw)
  return key ? t(key) : raw
}

function paymentAmountLabel(block) {
  const amount = block?.paymentAmount
  if (amount === null || amount === undefined) return ''
  const locale = props.document?.isRtl ? 'he-IL' : 'en-GB'
  return formatPaymentAmount(amount, block.paymentCurrency, locale)
}

function hasPaymentDetails(block) {
  return !!(paymentReference(block) || paymentStatus(block) || paymentAmountLabel(block))
}

function barcodeSubmissionValue(block) {
  return typeof block?.barcodeValue === 'string' ? block.barcodeValue : ''
}

function fileEntries(block) {
  if (!hasAnswer(block)) return []
  return resolvePdfFileEntries(block.answer)
}

function fileImages(block) {
  return fileEntries(block).filter(entry => entry.src)
}

function fileDocuments(block) {
  return fileEntries(block).filter(entry => !entry.src)
}

// Shared with the print renderer so the preview never shows a different
// gallery shape — and a different page count — than the emailed PDF.
function fileGalleryModifier(block) {
  return pdfFileGalleryLayout(fileImages(block).length).modifier
}

function formatAnswer(block) {
  return formatAnswerUtil(block)
}

/**
 * A short, human name for a block, for the "this block is too tall" warning.
 *
 * Rich-text blocks are the ones that overflow in practice and they carry no
 * label — only HTML — so fall back to their opening words. An author scanning a
 * long form recognises "מסמך זה מהווה…" far faster than a block id.
 */
function blockLabel(block) {
  const named = String(block?.name || '').trim()
  if (named) return named

  const html = String(block?.content || block?.help || block?.placeholder || '')
  const text = html
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim()
  if (!text) return ''
  return text.length > 40 ? `${text.slice(0, 40).trimEnd()}…` : text
}

function renderStaticHtml(block) {
  const raw = block?.content || block?.help || block?.placeholder || block?.name || ''
  return sanitizePdfDescription(raw)
}

function signatureImage(block) {
  return resolveSignatureImageSource(block?.answer)
}

function signatureFileName(block) {
  return resolveSignatureFileName(block?.answer)
}

function renderableOptions(block) {
  if (!Array.isArray(block.options) || block.options.length === 0) return []
  return block.options
}

// Single-choice fields render with a circular radio mark; multi_select uses
// the default square checkbox so a person filling the printed page knows
// they may tick more than one.
function isSingleChoice(block) {
  return block?.rawType === 'select' || block?.rawType === 'radio'
}

function isOptionChecked(block, option) {
  if (!hasAnswer(block)) return false
  const optionValue = (option && (option.value ?? option.name)) ?? option
  if (Array.isArray(block.answer)) return block.answer.includes(optionValue)
  return block.answer === optionValue
}

function scaleSteps(block) {
  if (Number.isFinite(block?.scaleMin) && Number.isFinite(block?.scaleMax)) {
    const step = Number(block.scaleStep) > 0 ? Number(block.scaleStep) : 1
    const out = scaleValues(block.scaleMin, block.scaleMax, step, 12)
    if (out.length >= 2) return out
  }
  const max = Number(block?.options?.length) > 0 ? block.options.length : 5
  const safeMax = Math.min(Math.max(max, 3), 10)
  return Array.from({ length: safeMax }, (_, i) => i + 1)
}

function ratingMax(block) {
  if (Number.isFinite(block?.ratingMax)) return Math.min(Math.max(block.ratingMax, 3), 10)
  const max = Number(block?.options?.length) > 0 ? block.options.length : 5
  return Math.min(Math.max(max, 3), 10)
}

function matrixRows(block) {
  return Array.isArray(block?.rows) ? block.rows.filter(Boolean) : []
}

function matrixColumns(block) {
  return Array.isArray(block?.columns) ? block.columns.filter((c) => c !== undefined && c !== null) : []
}

function matrixSelected(block, row, col) {
  const data = block?.answer && typeof block.answer === 'object' ? block.answer : null
  if (!data) return false
  const cell = data[row]
  if (cell === undefined || cell === null) return false
  return String(cell) === String(col)
}

function maskedAnswer(block) {
  if (block?.secret && block.answer) return '•'.repeat(Math.min(String(block.answer).length, 12))
  return formatAnswer(block)
}

function ratingValue(block) {
  return Number(block?.answer) || 0
}

function isYes(block) {
  return block?.answer === true || block?.answer === 'true' || block?.answer === 1
}

function isNo(block) {
  return block?.answer === false || block?.answer === 'false' || block?.answer === 0
}

function dateAnswer(block) {
  return pdfDateAnswer(block?.answer, block || {})
}
</script>

<style src="~/css/pdf.css"></style>
