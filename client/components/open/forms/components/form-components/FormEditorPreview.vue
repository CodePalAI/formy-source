<template>
  <!-- Backdrop -->
  <div
    v-if="isExpanded"
    class="editor-preview-backdrop fixed inset-0 z-40 bg-ink-900/18 backdrop-blur-xs"
    @click="toggleExpand"
  />

  <!-- Form Preview -->
  <div
    :id="previewId"
    class="form-editor-preview editor-preview-shell"
    ref="parent"
    data-tour="preview"
    :class="[previewClasses, { dark: darkMode }]"
    :role="isExpanded ? 'dialog' : undefined"
    :aria-modal="isExpanded ? 'true' : undefined"
    :aria-labelledby="isExpanded ? 'editor-preview-dialog-title' : undefined"
    :tabindex="isExpanded ? -1 : undefined"
    @keydown="onPreviewDialogKeydown"
  >
    <div
      class="editor-preview-frame edge-clip relative w-full grow min-h-0 overflow-hidden rounded-2xl border border-edge bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04),0_24px_48px_-32px_rgba(15,23,42,0.42)] t-default flex flex-col"
      :class="{ 'h-full': isExpanded }"
    >
      <!--
        Preview chrome. One row, one control height (28px), two zones:
        the mode toggle is anchored at the start and never moves; everything
        that depends on the mode (PDF paging, download / restart, device width)
        lives at the end, so switching modes only swaps controls in place
        instead of sliding the toolbar around. The title yields before any
        control does — the column can be as narrow as ~560px at 1280.
      -->
      <div class="editor-preview-header w-full h-12 shrink-0 border-b border-ink-100 bg-white ps-3 pe-2 flex items-center gap-x-2">
        <p id="editor-preview-dialog-title" class="editor-preview-title hidden 2xl:block shrink-0 select-none text-[13px] font-semibold text-ink-700 leading-4 me-1">
          {{ t('editor.preview.title') }}
        </p>

        <SegmentedControl
          class="shrink-0"
          :model-value="previewMode"
          :options="previewModeOptions"
          :aria-label="t('editor.preview.mode_aria')"
          size="xs"
          :separators="false"
          @update:model-value="setPreviewMode"
        />

        <!-- sr-only announcement on mode switch. -->
        <span class="sr-only" aria-live="polite">{{ modeAnnouncement }}</span>

        <div class="min-w-0 flex-grow" />

        <!-- PDF page navigation, only when there is more than one page. -->
        <div
          v-if="previewMode === 'pdf' && pdfDocument && pdfPageList.length > 1"
          class="editor-preview-pagenav-slot flex shrink-0 items-center gap-x-0.5"
        >
          <UButton
            icon="i-heroicons-chevron-left"
            color="neutral"
            variant="ghost"
            size="xs"
            square
            class="size-7 justify-center t-fast transition-[background-color,color] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)]"
            :ui="{ leadingIcon: 'rtl:rotate-180' }"
            :disabled="pdfPageIndex <= 0"
            :aria-label="t('editor.preview.page_prev')"
            @click="pdfPageIndex = Math.max(0, pdfPageIndex - 1)"
          />
          <span class="editor-preview-page-counter min-w-[3.5rem] text-center text-xs text-ink-600 tabular-nums">
            {{ t('editor.preview.pdf.page_counter', { page: pdfPageIndex + 1, total: pdfPageList.length }) }}
          </span>
          <UButton
            icon="i-heroicons-chevron-right"
            color="neutral"
            variant="ghost"
            size="xs"
            square
            class="size-7 justify-center t-fast transition-[background-color,color] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)]"
            :ui="{ leadingIcon: 'rtl:rotate-180' }"
            :disabled="pdfPageIndex >= pdfPageList.length - 1"
            :aria-label="t('editor.preview.page_next')"
            @click="pdfPageIndex = Math.min(pdfPageList.length - 1, pdfPageIndex + 1)"
          />
        </div>

        <div class="editor-preview-cta-slot flex shrink-0 items-center">
          <UButton
            v-if="previewMode === 'pdf'"
            icon="i-heroicons-arrow-down-tray"
            color="neutral"
            variant="outline"
            size="xs"
            class="h-7 t-fast transition-[background-color,color] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)]"
            :loading="isDownloadingPdf"
            :disabled="isDownloadingPdf || workingFormStore.isSaving"
            @click="downloadPdf"
          >
            {{ t('editor.preview.download_pdf') }}
          </UButton>

          <UButton
            v-else-if="previewFormSubmitted || (form && form.presentation_style === 'focused' && workingFormStore.formPageIndex !== 0)"
            icon="i-heroicons-arrow-path-rounded-square"
            color="neutral"
            variant="ghost"
            size="xs"
            class="h-7 t-fast transition-[background-color,color] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)]"
            @click="restartForm"
          >
            {{ t('editor.preview.restart') }}
          </UButton>
        </div>

        <!--
          Device width toggle. Most respondents open forms on a phone, so being
          able to check the narrow rendering without leaving the editor is the
          single most useful thing this pane can offer beyond "it exists".
        -->
        <SegmentedControl
          v-if="previewMode === 'web'"
          class="shrink-0"
          :model-value="previewDevice"
          :options="previewDeviceOptions"
          :aria-label="t('editor.preview.device_aria')"
          size="xs"
          :separators="false"
          @update:model-value="setPreviewDevice"
        />

        <span class="editor-preview-divider h-5 w-px shrink-0 bg-ink-200" aria-hidden="true" />

        <TrackClick
          class="flex shrink-0"
          name="form_editor_toggle_expand"
          :properties="{ toggle: !isExpanded }"
        >
          <UTooltip arrow :text="isExpanded ? t('editor.preview.collapse') : t('editor.preview.expand')">
            <UButton
              ref="expandButton"
              :icon="isExpanded ? 'i-heroicons-arrows-pointing-in' : 'i-heroicons-arrows-pointing-out'"
              color="neutral"
              variant="ghost"
              size="xs"
              square
              class="editor-preview-expand size-7 justify-center text-ink-600 hover:text-ink-900 t-fast transition-[background-color,color] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)]"
              :aria-label="isExpanded ? t('editor.preview.collapse') : t('editor.preview.expand')"
              @click="toggleExpand"
            />
          </UTooltip>
        </TrackClick>
      </div>

      <nav
        v-if="showWebPageNavigation"
        class="editor-preview-web-pagination @container shrink-0 border-b border-ink-100 px-3 py-2"
        :aria-label="t('editor.preview.page_navigation')"
        data-testid="web-preview-pagination"
      >
        <div class="mx-auto flex max-w-md items-center justify-between gap-2">
          <UButton
            type="button"
            color="neutral"
            variant="ghost"
            size="sm"
            icon="i-heroicons-chevron-left"
            :ui="{ leadingIcon: 'rtl:rotate-180' }"
            class="min-h-10 min-w-10 shrink-0 justify-center whitespace-nowrap rounded-lg text-ink-600 transition-colors duration-150 hover:bg-ink-100 hover:text-ink-900 motion-reduce:transition-none"
            :disabled="webNavigationDisabled || webPageIndex === 0"
            :aria-label="t('editor.preview.page_prev')"
            :aria-controls="`${previewId}-web`"
            @click="setWebPage(webPageIndex - 1)"
          >
            <span class="hidden @sm:inline">{{ t('editor.preview.page_prev') }}</span>
          </UButton>

          <!--
            Portal by element, never by `#id`: an editor opened from another
            page mounts while the old page is still fading out, before this
            root is in the document. A selector finds nothing then, Vue skips
            the menu, and the next page change crashes the editor.
          -->
          <USelect
            :model-value="webPageIndex"
            :items="webPageOptions"
            :disabled="webNavigationDisabled"
            :portal="parent || true"
            :content="{ side: 'bottom', align: 'center' }"
            :aria-label="t('editor.preview.page_select')"
            color="neutral"
            variant="ghost"
            size="sm"
            class="min-h-10 w-36 shrink-0 rounded-lg bg-ink-100/60 text-ink-700 transition-colors duration-150 hover:bg-ink-100 motion-reduce:transition-none"
            :ui="{
              value: 'flex-1 text-center tabular-nums',
              content: 'z-[60] max-h-60 bg-[var(--color-surface)] ring-ink-200',
              item: 'min-h-10 text-ink-700 data-highlighted:bg-ink-100 data-highlighted:text-ink-900',
            }"
            @update:model-value="setWebPage"
          />

          <UButton
            type="button"
            color="neutral"
            variant="ghost"
            size="sm"
            trailing-icon="i-heroicons-chevron-right"
            :ui="{ trailingIcon: 'rtl:rotate-180' }"
            class="min-h-10 min-w-10 shrink-0 justify-center whitespace-nowrap rounded-lg text-ink-600 transition-colors duration-150 hover:bg-ink-100 hover:text-ink-900 motion-reduce:transition-none"
            :disabled="webNavigationDisabled || webPageIndex === webPageCount - 1"
            :aria-label="t('editor.preview.page_next')"
            :aria-controls="`${previewId}-web`"
            @click="setWebPage(webPageIndex + 1)"
          >
            <span class="hidden @sm:inline">{{ t('editor.preview.page_next') }}</span>
          </UButton>
        </div>
        <span class="sr-only" role="status" aria-live="polite" aria-atomic="true">
          {{ t('forms.page_announcement', { current: webPageIndex + 1, total: webPageCount }) }}
        </span>
      </nav>

      <OverlayScrollbarsComponent
        ref="previewScrollInnerRef"
        defer
        class="editor-preview-content scrollbar-slim relative flex flex-grow flex-col overflow-y-auto transform-gpu"
      >
        <!-- The transform creates a containing block so descendants with position: fixed
             are anchored to this preview container instead of the page viewport. -->
        <!--
          NOTE: We intentionally do NOT wrap this swap in a <Transition>/VTransition.
          `open-complete-form` is a heavy stateful component (form manager, dark-mode
          watchers, refs); passing it as one branch of a v-if/v-else through a slotted
          Transition with mode="out-in" suppresses the v-else from mounting on toggle
          (the leave never resolves cleanly), which manifested as "PDF tab highlights
          but the right pane stays on the web form".

          The web branch uses `v-show`, not `v-if`, and that is load-bearing: the
          answers the author types into the אינטרנט preview live inside this
          component's form manager, so unmounting it on every mode switch would
          throw them away — flipping to PDF and back would silently empty the form
          the author was in the middle of filling. `v-show` keeps one manager alive
          for the editing session, makes the toggle instant (no async re-setup
          through Suspense), and `display: none` already removes the hidden branch
          from both the a11y tree and the tab order.
        -->
        <!--
          In phone mode the form is clamped to a 390px column (iPhone-class
          width) and framed, so the author sees the layout their respondents
          actually get. In desktop mode the wrapper is transparent and the form
          fills the pane exactly as before.

          `input`/`change` are captured here so paste, autofill, drag-and-drop
          and label clicks register as a fill even when they arrive without a
          keystroke. `paste`/`cut`/`drop` are captured alongside them because a
          field may cancel the browser's own handling and write its model
          directly — `MaskInput` does exactly that — which produces no `input`
          at all. Those three still fire and still bubble after
          `preventDefault()`, and they arrive after the keydown, so the ⌘V that
          disengages is immediately followed by the paste that re-engages.

          Pointer and key interactions are classified at the document instead —
          see `classifyInteraction` — because select popovers and date pickers
          render in a layer teleported out of this subtree. `drop` goes through
          its own guard: dragging a field in from the block palette is a native
          drop inside here too.
        -->
        <div
          v-show="previewMode === 'web'"
          :id="`${previewId}-web`"
          ref="previewStage"
          key="web"
          class="editor-preview-stage flex w-full grow min-h-0 flex-col"
          :class="isPhonePreview ? 'editor-preview-stage--phone items-center px-3 py-5' : ''"
          :aria-hidden="previewMode === 'web' ? undefined : 'true'"
          @input.capture="noteFillInput"
          @change.capture="noteFillInput"
          @paste.capture="noteFillInput"
          @cut.capture="noteFillInput"
          @drop.capture="noteFileDrop"
        >
          <open-complete-form
            ref="formPreview"
            class="editor-preview-web-form w-full grow min-h-0"
            :class="isPhonePreview ? 'editor-preview-web-form--phone' : ''"
            :form="previewForm"
            :dark-mode="darkMode"
            :mode="formMode"
            :scroll-page="false"
            @restarted="onPreviewRestarted"
            @submitted="previewFormSubmitted=true"
          />
        </div>
        <div
          v-if="previewMode === 'pdf'"
          key="pdf"
          class="flex w-full grow min-h-0 flex-col bg-surface-sunken"
        >
          <!--
            Live-fill notice. Answers only ever reach the PDF from the אינטרנט
            preview, and a printable page that quietly carries someone's test
            data is a trap — this states where the values came from and offers a
            one-click way out. It is a bar *above* the scrolling page surface,
            not a floating card inside it: the A4 page is 210mm wide and pans
            horizontally on a phone or a narrow preview column, which would
            otherwise slide the notice out of view.
          -->
          <VTransition name="fade">
            <div
              v-if="hasPreviewAnswers"
              class="editor-preview-filled-notice flex shrink-0 flex-wrap items-center gap-x-2 gap-y-1.5 border-b border-brand-200/80 bg-brand-50/80 px-3 py-2 text-xs text-brand-800"
              role="status"
            >
              <UIcon
                name="i-heroicons-pencil-square"
                class="editor-preview-filled-notice__icon h-4 w-4 shrink-0 text-brand-600"
                aria-hidden="true"
              />
              <p class="min-w-[10rem] flex-1 leading-snug">
                {{ t('editor.preview.live_fill_notice', { count: previewAnswerCount }, previewAnswerCount) }}
              </p>
              <UButton
                color="neutral"
                variant="outline"
                size="xs"
                class="shrink-0 t-fast transition-[background-color,color,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] motion-safe:hover:-translate-y-px motion-safe:active:translate-y-0"
                icon="i-heroicons-arrow-uturn-left"
                @click="clearPreviewFill"
              >
                {{ t('editor.preview.live_fill_clear') }}
              </UButton>
            </div>
          </VTransition>

          <!--
            The one layout problem measured pagination cannot solve for the
            author. Everything else we now fit to A4 automatically; a single
            block taller than a whole page has nowhere to go, so the printer
            cuts it mid-sentence. Naming the block and offering the two real
            remedies keeps this a piece of advice rather than an alarm — it is
            phrased as "worth knowing", not as an error, because the form is
            still perfectly usable.
          -->
          <VTransition name="fade">
            <div
              v-if="hasOversizedPdfBlock"
              class="editor-preview-oversized-notice flex shrink-0 flex-wrap items-start gap-x-2 gap-y-1 border-b border-amber-200/80 bg-amber-50/80 px-3 py-2 text-xs text-amber-900"
              role="status"
              data-testid="pdf-oversized-block-notice"
            >
              <UIcon
                name="i-heroicons-scissors"
                class="editor-preview-oversized-notice__icon mt-px h-4 w-4 shrink-0 text-amber-600"
                aria-hidden="true"
              />
              <div class="min-w-[12rem] flex-1 leading-snug">
                <p>
                  {{ oversizedPdfBlockTitle }}
                </p>
                <p class="mt-0.5 text-amber-800/90">
                  {{ t('editor.preview.pdf.oversized_block_hint', {
                    sheets: pdfLayoutWarnings?.sheets || 0,
                    pages: pdfPageList.length,
                  }) }}
                </p>
              </div>
            </div>
          </VTransition>

          <div class="editor-preview-pdf-surface w-full grow min-h-0 overflow-auto p-4 flex justify-center">
            <PdfDocumentRenderer
              v-if="pdfDocument"
              :document="pdfDocument"
              :page-index="pdfPageIndex"
              :editable="true"
              :selected-field-id="selectedPdfFieldId"
              class="shadow-lg"
              @select="handlePdfBlockSelect"
              @action="handlePdfBlockAction"
              @update:pages="pdfRenderedPages = $event"
              @update:layout-warnings="pdfLayoutWarnings = $event"
            />
          </div>
        </div>

        <!-- Quick actions for focused presentation (only when not expanded) -->
        <VTransition name="fade">
          <div
            v-if="previewMode === 'web' && !isExpanded && form && form.presentation_style === 'focused'"
            class="editor-preview-tools absolute top-3 end-3 z-20"
          >
            <UButtonGroup size="sm" class="editor-preview-tools__group t-fast">
              <UTooltip
                :text="t('editor.form_field.add_new_field')"
                :kbds="['meta', 'B']"
                arrow
              >
                <UButton
                  icon="i-heroicons-plus"
                  color="neutral"
                  variant="ghost"
                  class="h-8 w-8 justify-center rounded-lg px-0 text-ink-600 shadow-none transition-[color,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] hover:bg-white/80 hover:text-ink-900 motion-safe:hover:-translate-y-px motion-safe:active:translate-y-0 disabled:text-ink-400"
                  @click.stop="handleAddBlock"
                />
              </UTooltip>
              <UTooltip :text="t('editor.form_field.edit_field_settings')">
                <UButton
                  icon="i-heroicons-cog-6-tooth"
                  color="neutral"
                  variant="ghost"
                  :label="t('editor.form_field.edit_field_settings')"
                  class="h-8 rounded-lg px-2.5 text-ink-600 shadow-none transition-[color,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] hover:bg-white/80 hover:text-ink-900 motion-safe:hover:-translate-y-px motion-safe:active:translate-y-0 disabled:text-ink-400"
                  @click.stop="handleEditCurrent"
                />
              </UTooltip>
              <UDropdownMenu :items="moreMenuItems" :content="{ align: 'end' }">
                <UButton
                  color="neutral"
                  variant="ghost"
                  icon="i-heroicons-ellipsis-vertical"
                  class="h-8 w-8 justify-center rounded-lg px-0 text-ink-600 shadow-none transition-[color,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] hover:bg-white/80 hover:text-ink-900 motion-safe:hover:-translate-y-px motion-safe:active:translate-y-0 disabled:text-ink-400"
                  :aria-label="t('editor.preview.more_actions')"
                  @click.stop
                />
                <template #duplicate-label="{ item }">
                  <span class="inline-flex items-center gap-1.5">
                    {{ item.label }}
                    <ProTag
                      v-if="duplicateRestriction"
                      :scenario="duplicateRestriction.code"
                      :plan="duplicateRestriction.target_plan"
                      :allowed="false"
                      :interactive="false"
                    />
                  </span>
                </template>
              </UDropdownMenu>
            </UButtonGroup>
          </div>
        </VTransition>
      </OverlayScrollbarsComponent>

    </div>

    <!--
      Download disambiguation. A blank printable form and a form carrying the
      author's sample fill are both legitimate things to want out of "הורדת PDF",
      and standing in front of a filled page doesn't say which. Only shown when
      there is actually a fill to choose about — an empty preview downloads
      straight away.
    -->
    <UModal
      v-model:open="showDownloadChoice"
      :title="t('editor.preview.download_choice_title')"
      :ui="{ content: 'sm:max-w-md' }"
    >
      <template #body>
        <p
          class="text-sm leading-6 text-ink-700"
          data-testid="pdf-download-choice"
        >
          {{ t('editor.preview.download_choice_body', { count: previewAnswerCount }, previewAnswerCount) }}
        </p>
      </template>
      <template #footer>
        <div class="flex w-full flex-wrap items-center justify-end gap-2">
          <UButton
            color="neutral"
            variant="ghost"
            @click="showDownloadChoice = false"
          >
            {{ t('common.cancel') }}
          </UButton>
          <UButton
            color="neutral"
            variant="outline"
            icon="i-heroicons-pencil-square"
            data-testid="pdf-download-choice-filled"
            @click="confirmDownload(true)"
          >
            <span class="flex flex-col items-start leading-tight">
              <span>{{ t('editor.preview.download_choice_filled') }}</span>
              <!-- The author's sample answers only exist in this browser, so a
                   filled copy can only come out of the print dialog. Saying so
                   up front is what stops it being a surprise. -->
              <span class="text-[11px] font-normal opacity-70">
                {{ t('editor.preview.download_choice_filled_hint') }}
              </span>
            </span>
          </UButton>
          <UButton
            color="primary"
            icon="i-heroicons-document"
            data-testid="pdf-download-choice-blank"
            @click="confirmDownload(false)"
          >
            {{ t('editor.preview.download_choice_blank') }}
          </UButton>
        </div>
      </template>
    </UModal>
  </div>
</template>

<script setup>
import { computed, reactive, ref, shallowRef, watch, onMounted, onBeforeUnmount } from 'vue'
import cloneDeep from '~/lib/cloneDeep'
import OpenCompleteForm from '../../OpenCompleteForm.vue'
import PdfDocumentRenderer from './PdfDocumentRenderer.vue'

import { useWorkingFormStore } from '~/stores/working_form'
import { storeToRefs } from 'pinia'
import { FormMode } from "~/lib/forms/FormModeStrategy.js"
import { useCrisp } from '~/composables/useCrisp.js'
import { buildPdfDocument, countAnsweredBlocks } from '~/lib/forms/pdf/PdfDocumentModel.js'
import { useFormPdfDownload } from '~/composables/useFormPdfDownload.js'
import { useFormPreviewLiveFill } from '~/composables/useFormPreviewLiveFill.js'
import TrackClick from '~/components/global/TrackClick.vue'
import { reconcilePreviewSnapshot } from '~/lib/forms/editorPreviewSnapshot.js'
import ProTag from '~/components/app/ProTag.vue'
import { blockPlanRestriction } from '~/lib/forms/block-plan-gates'
import { BOT_PROTECTION_TYPE } from '~/lib/forms/bot-protection'
import { useWorkspaceBrand } from '~/composables/forms/useWorkspaceBrand.js'

const props = defineProps({
  showOnMobile: {
    type: Boolean,
    default: false,
  },
})

const { hideChat, showChat } = useCrisp()
const { t } = useI18n()
const { current: workspace } = useCurrentWorkspace()

const workingFormStore = useWorkingFormStore()

const previewId = useId()
const parent = ref(null)
const formPreview = ref(null)
const previewScrollInnerRef = ref(null)
const expandButton = ref(null)
const previewFormSubmitted = ref(false)
const isExpanded = ref(false)
let focusBeforeExpand = null
const previewClasses = computed(() => {
  if (isExpanded.value) {
    return 'fixed inset-2 z-50 !flex sm:inset-4 md:inset-8'
  }

  if (props.showOnMobile) {
    return 'flex w-full grow min-h-0 min-w-0 flex-col items-center editor-preview-canvas px-3 pb-3 pt-3'
  }

  // `min-w-0` is required so this flexible preview column can shrink when the
  // add/edit-field sidebar joins the row (`lg:relative`). Without it the
  // column's intrinsic `min-width: auto` keeps it at content width, pushing
  // the 315px sidebar past the container's left edge where `overflow-hidden`
  // clips it off-screen — making the "+" add-field button appear to do nothing.
  return 'hidden flex-grow min-h-0 min-w-0 flex-col items-center editor-preview-canvas px-5 pb-5 pt-5 md:flex lg:px-7 lg:pb-7 lg:pt-6'
})

watch(isExpanded, (expanded) => {
  if (expanded)
    hideChat()
  else
    showChat()
})

const { content: form } = storeToRefs(workingFormStore)
// Both previews show the form as respondents and the PDF will: wearing the
// workspace brand wherever it inherits (lib/forms/workspace-brand.js). The
// working form itself keeps only the form's own values.
const { brandForm, brandKeyFor } = useWorkspaceBrand()
// Keep the large respondent preview off the per-keystroke path. The editor
// state stays immediate; only its read-only preview snapshot is debounced.
const previewForm = shallowRef(null)
let previewRefreshTimer = null
let previewHistorySessionId = null

function snapshotForm(source) {
  return source
    ? brandForm(cloneDeep(typeof source.data === 'function' ? source.data() : source))
    : null
}

function replacePreviewForm(source) {
  if (previewRefreshTimer !== null) {
    clearTimeout(previewRefreshTimer)
    previewRefreshTimer = null
  }
  const snapshot = snapshotForm(source)
  previewForm.value = snapshot ? reactive(snapshot) : null
}

function refreshPreviewForm(source = form.value) {
  if (previewRefreshTimer !== null) {
    clearTimeout(previewRefreshTimer)
    previewRefreshTimer = null
  }

  const snapshot = snapshotForm(source)
  if (!snapshot) {
    previewForm.value = null
    return
  }
  if (!previewForm.value) {
    previewForm.value = reactive(snapshot)
    return
  }

  reconcilePreviewSnapshot(previewForm.value, snapshot)
}

function schedulePreviewRefresh() {
  if (previewRefreshTimer !== null) {
    clearTimeout(previewRefreshTimer)
  }
  previewRefreshTimer = setTimeout(refreshPreviewForm, 100)
}

/**
 * Direct manipulation of the cover image from inside the preview.
 *
 * `OpenForm` / `OpenFormFocused` render `CoverRepositionOverlay` only when
 * this is provided, so the public form carries no editor affordance at all.
 *
 * Two things this has to get right:
 *
 * 1. The preview renders `previewForm`, a *snapshot*. Writing there would be
 *    discarded by the next reconcile, so the authoritative write goes to the
 *    working form.
 * 2. That snapshot is refreshed on a 100ms debounce, which a drag would feel
 *    as lag. The same patch is therefore mirrored onto the snapshot
 *    immediately — a cheap optimistic echo the scheduled reconcile confirms,
 *    rather than a full re-clone on every pointer move.
 */
function patchCover(patch) {
  if (!form.value) return
  form.value.cover_settings = { ...(form.value.cover_settings || {}), ...patch }
  if (previewForm.value) {
    previewForm.value.cover_settings = { ...(previewForm.value.cover_settings || {}), ...patch }
  }
}

// Off while the preview is expanded: that is the author test-driving their own
// form full-screen, where a drag handle over the cover is noise.
provide('formy:editor:brandingEdit', computed(() => (
  isExpanded.value ? null : { patchCover }
)))

function refreshConfirmedPreview() {
  refreshPreviewForm()
}

watch(
  [() => workingFormStore.historySessionId, form],
  ([sessionId, source]) => {
    if (previewHistorySessionId !== sessionId) {
      previewHistorySessionId = sessionId
      replacePreviewForm(source)
      return
    }
    refreshPreviewForm(source)
  },
  { immediate: true },
)
watch(() => workingFormStore.mutationRevision, schedulePreviewRefresh)
watch(() => workingFormStore.contentRevision, refreshConfirmedPreview)
watch(() => brandKeyFor(form.value), () => refreshPreviewForm())

// Reactive dark-mode resolution.
//
// We previously imperatively toggled a `dark` class on the preview root via
// `handleDarkMode(...classList.add)` and then read it back with a
// MutationObserver (`useDarkMode`). That pattern broke whenever Vue's
// `:class` binding on the same element re-rendered (e.g. when `isExpanded`
// flipped `previewClasses`) — Vue's runtime `patchClass` rewrites
// `el.className` wholesale, stripping any class added outside the binding.
// The visible symptom: clicking הרחבה (expand) on a dark-mode preview
// instantly snapped the preview back to light mode.
//
// Driving the `dark` flag through a computed and binding it inside `:class`
// keeps Vue as the single source of truth, so subsequent class-binding
// updates preserve it correctly.
const systemPrefersDark = ref(false)
let darkModeMediaQuery = null
const handleSystemPrefChange = (event) => {
  systemPrefersDark.value = event.matches
}
onMounted(() => {
  if (!import.meta.client) return
  darkModeMediaQuery = window.matchMedia('(prefers-color-scheme: dark)')
  systemPrefersDark.value = darkModeMediaQuery.matches
  darkModeMediaQuery.addEventListener('change', handleSystemPrefChange)
})
onBeforeUnmount(() => {
  if (previewRefreshTimer !== null) {
    clearTimeout(previewRefreshTimer)
    previewRefreshTimer = null
  }
  if (revealBlockTimer !== null) {
    clearTimeout(revealBlockTimer)
    revealBlockTimer = null
  }
  if (darkModeMediaQuery) {
    darkModeMediaQuery.removeEventListener('change', handleSystemPrefChange)
    darkModeMediaQuery = null
  }
})
const darkMode = computed(() => {
  const setting = form.value?.dark_mode
  if (setting === 'dark') return true
  if (setting === 'light') return false
  // 'auto' (or unset) → follow OS preference.
  return systemPrefersDark.value
})

// Use PREVIEW mode when not expanded, TEST mode when expanded
const formMode = computed(() => isExpanded.value ? FormMode.TEST : FormMode.PREVIEW)

// ---- PDF preview mode -----------------------------------------------------
// PDF preview is only meaningful for classic (single-step) forms; the focused
// (multi-step) presentation renders one question per slide and isn't paginated
// like a printable document. Toggling to focused while on PDF would otherwise
// leave the user staring at a stale PDF render.
//
// `previewMode` lives in the working_form store so other surfaces (e.g. the
// field-options sidebar) can react — the local computed below proxies the
// store value with v-model semantics so the existing template bindings keep
// working unchanged.
const previewMode = computed({
  get: () => workingFormStore.previewMode,
  set: (value) => workingFormStore.setPreviewMode(value),
})
const pdfPageIndex = ref(0)
const modeAnnouncement = ref('')
const isFocusedPresentation = computed(() => form.value?.presentation_style === 'focused')

// Read the renderer's actual pages, not a second count of page-break blocks.
// Hidden, consecutive and trailing breaks do not each create a visible page.
const webFormManager = computed(() => formPreview.value?.formManager)
const webPageIndex = computed(() => webFormManager.value?.state.currentPage ?? 0)
const webPageCount = computed(() => webFormManager.value?.structure?.value?.pageCount?.value ?? 1)
const webNavigationDisabled = computed(() => (
  !webFormManager.value
  || webFormManager.value.state.isProcessing
  || webFormManager.value.state.isUploading
))
const showWebPageNavigation = computed(() => (
  previewMode.value === 'web'
  && !isFocusedPresentation.value
  && !previewFormSubmitted.value
  && webPageCount.value > 1
))
const webPageOptions = computed(() => Array.from({ length: webPageCount.value }, (_, index) => ({
  value: index,
  label: t('forms.page_announcement', { current: index + 1, total: webPageCount.value }),
})))

function setWebPage(index) {
  if (!Number.isInteger(index) || index < 0 || index >= webPageCount.value) {
    console.warn('[FormEditorPreview] Invalid preview page:', index)
    return
  }
  if (webNavigationDisabled.value || index === webPageIndex.value) return

  // Editor-only navigation must not validate answers or initiate payments.
  webFormManager.value.state.currentPage = index
}

watch(webPageIndex, () => {
  if (!import.meta.client || previewMode.value !== 'web' || isFocusedPresentation.value) return
  nextTick(() => {
    const viewport = previewScrollInnerRef.value?.osInstance?.()?.elements().viewport
      ?? previewScrollInnerRef.value?.getElement?.()
    viewport?.scrollTo({
      top: 0,
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    })
  })
})

// In focused (multi-step / רב-שלבי) presentation, PDF preview is meaningless
// — the form renders one question per slide, not as a paginated document.
// Hide the PDF option entirely rather than showing a disabled chip; the
// segmented control collapses to a single "web" option, which is cleaner UX
// and removes the dead click target. Guards in setPreviewMode / the ⌘⇧P
// shortcut / the isFocusedPresentation watcher remain as defense in depth.
const previewModeOptions = computed(() => {
  const options = [
    {
      value: 'web',
      label: t('editor.preview.mode_web'),
      icon: 'i-heroicons-globe-alt'
    }
  ]
  if (!isFocusedPresentation.value) {
    options.push({
      value: 'pdf',
      label: t('editor.preview.mode_pdf'),
      icon: 'i-heroicons-document-text'
    })
  }
  return options
})

// Device width preview. Persisted in localStorage so an author who works in
// phone mode keeps it across reloads instead of re-selecting it every session.
const previewDevice = ref('desktop')
const PREVIEW_DEVICE_STORAGE_KEY = 'formEditorPreviewDevice'
onMounted(() => {
  try {
    const stored = window.localStorage?.getItem(PREVIEW_DEVICE_STORAGE_KEY)
    if (stored === 'desktop' || stored === 'mobile') previewDevice.value = stored
  } catch { /* private mode / storage disabled */ }
})
// Icon-only: the preview column can be as narrow as ~600px, and two labelled
// segmented controls side by side overflowed the header and pushed the expand
// button out of the frame. `srLabel` keeps a proper accessible name, and the
// title attribute gives sighted users a hover hint.
const previewDeviceOptions = computed(() => ([
  {
    value: 'desktop',
    srLabel: t('editor.preview.device_desktop'),
    title: t('editor.preview.device_desktop'),
    icon: 'i-heroicons-computer-desktop'
  },
  {
    value: 'mobile',
    srLabel: t('editor.preview.device_mobile'),
    title: t('editor.preview.device_mobile'),
    icon: 'i-heroicons-device-phone-mobile'
  }
]))
const isPhonePreview = computed(() => previewMode.value === 'web' && previewDevice.value === 'mobile')
function setPreviewDevice(device) {
  if (device !== 'desktop' && device !== 'mobile') return
  if (previewDevice.value === device) return
  previewDevice.value = device
  try {
    window.localStorage?.setItem(PREVIEW_DEVICE_STORAGE_KEY, device)
  } catch { /* private mode / storage disabled */ }
  modeAnnouncement.value = device === 'mobile'
    ? t('editor.preview.device_announcement_mobile')
    : t('editor.preview.device_announcement_desktop')
}

const isRtlForm = computed(() => {
  // Hebrew dashboard default; honor the form's own direction when it is set.
  // The flag on a form resource is `layout_rtl` — there is no `is_rtl`, so
  // reading that name made an explicitly LTR form still preview as RTL.
  return form.value?.layout_rtl !== false
})

// ---- Live fill: אינטרנט preview → PDF preview ------------------------------
//
// The whole point of the builder's PDF tab is answering "what does this look
// like once it's filled in?", and until now it could only ever answer that with
// an empty page. The answers the author types into the web preview live in that
// preview's own form manager, so they are read off it here and handed to
// `buildPdfDocument` as the document's answers. `useFormPreviewLiveFill` owns
// the debouncing and the "has the author actually touched anything yet?"
// bookkeeping.

// `displayData` (not `data`) so computed fields — e.g. a time-difference
// duration — print the humanised value the respondent sees rather than the raw
// seconds stored behind it.
const liveFormData = computed(() => {
  const manager = formPreview.value?.formManager
  if (!manager) return null
  const data = manager.displayData?.value ?? manager.data?.value
  return (data && typeof data === 'object') ? data : null
})

const liveFill = useFormPreviewLiveFill(liveFormData, {
  // A computed field's value is derived, never stamped by a control's mounted()
  // hook, and the web pane shows a computed zero as a real read-out — so it is
  // exempt from the mirror's "untouched sentinel" rule.
  derivedKeys: computed(() => new Set(
    (previewForm.value?.properties || [])
      .filter(property => property?.type === 'computed' && property?.id)
      .map(property => String(property.id)),
  )),
})
const previewStage = ref(null)

/**
 * The builder's own affordances, which live *inside* the preview because the
 * web preview doubles as the editing canvas: the per-field toolbar (add, field
 * settings, delete) and the drag handle. Both are rendered only when
 * `showAdminControls` is on (`OpenFormField.vue`), so nothing a respondent ever
 * sees can match them.
 */
const EDITOR_AFFORDANCE = '.nffield-toolbar, .nffield-drag'

/**
 * What a respondent actually operates. Native controls, plus the ARIA roles the
 * custom widgets carry — rating stars are `role="button"`, scale and matrix
 * cells `role="radio"`, choice options `role="checkbox"`/`role="radio"`, the
 * toggle `role="switch"` — plus a focusable-element catch-all. Relying on the
 * accessibility contract rather than on a list of components means a new field
 * type is included the day it is written, provided it is reachable at all.
 */
const RESPONDENT_CONTROL = [
  'input', 'textarea', 'select', 'button', 'a[href]', 'canvas', 'summary',
  '[contenteditable=""]', '[contenteditable="true"]',
  '[role="button"]', '[role="radio"]', '[role="checkbox"]', '[role="switch"]',
  '[role="option"]', '[role="slider"]', '[role="textbox"]', '[role="combobox"]',
  '[role="spinbutton"]', '[role="menuitem"]', '[role="menuitemradio"]',
  '[role="menuitemcheckbox"]', '[role="tab"]',
  '[tabindex]:not([tabindex="-1"])',
].join(',')

function eventElement(event) {
  const target = event.target
  if (target instanceof Element) return target
  return target instanceof Node ? target.parentElement : null
}

/** Keys that dismiss or modify rather than produce a value. */
const INERT_KEYS = new Set(['Escape', 'Shift', 'Control', 'Alt', 'Meta', 'CapsLock'])

/**
 * Could this keystroke be someone entering a value?
 *
 * Every editor shortcut is a chord — ⌘Z/⌘⇧Z undo (`components/open/editors/
 * UndoRedo.vue`), ⌘S save, ⌘B, ⌘⇧P — and Nuxt UI only suppresses those while a
 * text field is focused. Park the caret on a date-picker trigger or a file drop
 * zone (both legitimate respondent controls) and ⌘Z would otherwise read as a
 * fill, then arm the mirror with the prefills the undo re-stamps.
 *
 * Little is lost by ignoring chords: ⌘Z inside a text field is the browser's own
 * undo, which fires `input`, and ⌘V/⌘X are picked up from the `paste`/`cut`
 * events on the stage — which is what covers the fields that cancel the default
 * paste and write their model directly.
 *
 * Alt alone is not a chord: Option composes characters on macOS. Windows AltGr
 * reports `ctrlKey` too and so is excluded here, but that costs nothing — the
 * composed character it produces still arrives as `input`.
 */
function canKeyEnterValue(event) {
  if (event.metaKey || event.ctrlKey) return false
  return !INERT_KEYS.has(event.key)
}

/**
 * Decide whether an interaction is someone filling the web preview in, someone
 * authoring the form, or something that belongs to whichever of the two opened
 * it.
 *
 * The mirror needs this because the preview's form manager writes to its own
 * data on its own — re-stamping a prefill whose configuration changed,
 * re-deriving a computed field whose formula changed, rebuilding its structure
 * on a presentation-style switch — and by the time a change reaches the mirror
 * those are indistinguishable from a keystroke. Only where the author is
 * working tells them apart.
 *
 * Being inside the preview is not enough on its own: in `FormMode.PREVIEW` the
 * preview *is* the editing canvas, so a click there may equally be "select this
 * field", "delete this field" or "drag it up two places". Hence the narrower
 * question — did this land on something a respondent would operate?
 *
 * Listened for at the document, in capture phase, because select popovers and
 * date pickers teleport their content to `<body>`: the option the author picks
 * is nowhere near the preview in the DOM. Those layers only *refresh* an
 * engagement, never create one, so the editor's own dropdowns cannot pass for
 * the preview — the click that opened one already counted as authoring.
 */
function classifyInteraction(event) {
  const stage = previewStage.value
  if (!stage) return

  const element = eventElement(event)
  if (!element) return

  if (stage.contains(element)) {
    if (
      !element.closest(EDITOR_AFFORDANCE)
      && element.closest(RESPONDENT_CONTROL)
      && (event.type !== 'keydown' || canKeyEnterValue(event))
    ) {
      liveFill.noteUserInput()
    } else {
      liveFill.noteForeignInput()
    }
    return
  }

  // Body-level ancestors: the app's own root for anything rendered in place, a
  // separate node for anything teleported out of it.
  const appRoot = stage.closest('body > *')
  const targetRoot = element.closest('body > *')
  if (!targetRoot) return

  if (appRoot && targetRoot !== appRoot) {
    liveFill.noteRelatedInput()
    return
  }
  liveFill.noteForeignInput()
}

/**
 * Paste, autofill, drag-and-drop and label clicks change a value without a
 * keystroke, and a `change` on blur is the backstop for anything the pointer
 * classification missed. Vue writes values to the DOM as properties, which fires
 * neither event, so the manager cannot trip this on its own.
 */
function noteFillInput(event) {
  const element = eventElement(event)
  if (element?.closest(EDITOR_AFFORDANCE)) return
  liveFill.noteUserInput()
}

/**
 * A file dropped onto a field, which is the one fill that reaches no other
 * listener: an OS drag produces no `pointerdown`, and `FileInput`/`ImageInput`
 * cancel the drop and upload it themselves, so no `input` follows either. It
 * matters because `url` fields with `file_upload` render a `FileInput`
 * (`BlockRenderer.vue:187`) and `url` values *are* printed.
 *
 * Narrowed to actual files on purpose. Dragging a new field in from the block
 * palette is also a native drop inside the preview — `AddFormBlock.vue:70` and
 * `OpenForm.vue:64` share the `form-elements` SortableJS group — and it lands on
 * the grid or on a field body, where no other guard would catch it. That drag
 * carries text, never `Files`, so this tells the two apart precisely.
 */
function noteFileDrop(event) {
  if (!Array.from(event.dataTransfer?.types ?? []).includes('Files')) return
  noteFillInput(event)
}

onMounted(() => {
  if (!import.meta.client) return
  document.addEventListener('pointerdown', classifyInteraction, true)
  document.addEventListener('keydown', classifyInteraction, true)
})

onBeforeUnmount(() => {
  if (!import.meta.client) return
  document.removeEventListener('pointerdown', classifyInteraction, true)
  document.removeEventListener('keydown', classifyInteraction, true)
})

// Switching to the PDF tab must never show a document that is a debounce tick
// behind what the author just typed.
watch(previewMode, (mode) => {
  if (mode === 'pdf') liveFill.flush()
})

function buildPreviewPdfOptions({ withFill = true } = {}) {
  return {
    isRtl: isRtlForm.value,
    submission: withFill ? liveFill.submission.value : null,
    // Answers normally mean "this is a copy of a completed submission", which
    // strips the required asterisks and replaces every unanswered field with a
    // "לא נענה" marker. Here the author is filling the form *now*, so the page
    // has to stay a blank printable form that happens to carry the values typed
    // so far — writing lines and all.
    isSubmission: false,
    // A group cell can hold a boolean, which prints as a word rather than a
    // mark, so the model needs the same translator the page uses.
    translate: t,
  }
}

/**
 * Drop the sample fill and put the web preview back to a pristine form. The
 * restart re-emits `restarted`, which re-baselines the mirror.
 */
function clearPreviewFill() {
  liveFill.discard()
  restartForm()
}

const pdfDocument = computed(() => {
  if (!form.value) return null
  try {
    return buildPdfDocument(brandForm(form.value), buildPreviewPdfOptions())
  } catch (error) {
    console.error('Failed to build PDF document:', error)
    return null
  }
})

// What the notice and the download prompt talk about is the *page*, not the
// mirrored answer map behind it. They diverge: `web_only` fields, hidden fields
// and types that cannot print at all (payments, video) are dropped before
// anything is drawn, so typing into one of those would otherwise raise a "you
// filled N fields" banner over a page that renders exactly as blank as before —
// and offer a blank-vs-filled download where both buttons produce the same file.
// Uploads are not in that set: an upload that carries a file does change the
// page (a photo, or a filename chip), so it counts like any other answer.
const previewAnswerCount = computed(() => countAnsweredBlocks(pdfDocument.value))
const hasPreviewAnswers = computed(() => previewAnswerCount.value > 0)

// The renderer paginates by measuring its own laid-out pages, because the
// model's per-block height estimate cannot describe wrapped prose. Its split is
// the one the exported PDF will have, so the pager has to follow it rather than
// the estimate — otherwise the preview promises 4 pages and the file has 6.
const pdfRenderedPages = shallowRef(null)
const pdfPageList = computed(() => pdfRenderedPages.value || pdfDocument.value?.pages || [])

// Measured pagination fits every page to A4 on its own, with one exception it
// cannot fix: a block taller than a whole page has no page to move to, so the
// printer cuts it. That is the only layout fact left that the author has to
// decide about, so it is the only one surfaced.
const pdfLayoutWarnings = shallowRef(null)
const hasOversizedPdfBlock = computed(() => Boolean(pdfLayoutWarnings.value?.oversizedBlock))
const oversizedPdfBlockTitle = computed(() => {
  const blocks = pdfLayoutWarnings.value?.blocks || []
  const name = blocks.find((block) => block?.name)?.name || ''
  // A rich-text block can genuinely have no text to quote (an image-only
  // block, say), so the message has to read correctly without a name.
  return name
    ? t('editor.preview.pdf.oversized_block_title', { name })
    : t('editor.preview.pdf.oversized_block_title_unnamed')
})

// Clamp page index when the document shrinks (e.g. fields removed, or pages
// merged once measurement found they fit after all).
watch(pdfPageList, (pages) => {
  const max = Math.max(0, pages.length - 1)
  if (pdfPageIndex.value > max) pdfPageIndex.value = max
})

// Server render first (a real file), browser print as the fallback.
const formPdfDownload = useFormPdfDownload()
const toast = (typeof useToast === 'function') ? useToast() : null

// Save-before-export seam: FormEditor.vue provides its silent-save pipeline
// via injection. We persist any pending edits before generating the PDF so
// the exported document always reflects the latest authored state (and the
// server-side store is consistent with whatever the user just downloaded).
// When the editor isn't an ancestor (e.g. standalone preview surfaces) the
// inject defaults to null and we fall back to a direct export.
const editorSilentSave = inject('formy:editor:silentSave', null)

// Reactive flag for the "save → render → print" sequence so the button
// shows a spinner and rejects double-clicks until the iframe print pipe
// has dispatched. Reset once the proceed/abort branches finish.
const isDownloadingPdf = ref(false)
// Open only when the PDF page on screen carries a sample fill; the button is a
// straight download otherwise.
const showDownloadChoice = ref(false)

function setPreviewMode(mode) {
  if (previewMode.value === mode) return
  // Guard: don't allow switching to PDF while the form is in focused mode.
  if (mode === 'pdf' && isFocusedPresentation.value) return
  previewMode.value = mode
  modeAnnouncement.value = mode === 'pdf'
    ? t('editor.preview.mode_announcement_pdf')
    : t('editor.preview.mode_announcement_web')
}

// Auto-flip back to the web preview when the form transitions to focused
// presentation while PDF mode is active. Without this the user sees a stale
// PDF render after toggling טופס רב-שלבי from the navbar chip.
watch(isFocusedPresentation, (focused) => {
  if (focused && previewMode.value === 'pdf') {
    previewMode.value = 'web'
    modeAnnouncement.value = t('editor.preview.mode_announcement_web')
  }
})

/**
 * Download the printable PDF.
 *
 * A blank form and a form carrying the author's sample fill are both legitimate
 * things to want out of this button, and looking at a filled page doesn't say
 * which one they meant — so when a fill is on screen we ask. An empty preview
 * has nothing to disambiguate and downloads straight away.
 */
function downloadPdf() {
  if (!form.value) return
  if (isDownloadingPdf.value) return

  if (hasPreviewAnswers.value) {
    showDownloadChoice.value = true
    return
  }
  runPdfDownload({ withFill: false })
}

function confirmDownload(withFill) {
  showDownloadChoice.value = false
  runPdfDownload({ withFill })
}

function runPdfDownload({ withFill }) {
  if (!form.value) return
  if (isDownloadingPdf.value) return

  // Save-before-export contract: the exported PDF MUST reflect the form
  // state that's persisted on the server. The injected silent-save seam
  // handles both modes:
  //   - existing form (form.id present) → silent UPDATE
  //   - brand-new form (no form.id yet) → silent CREATE in place (no
  //     redirect to the share page, working_form is rehydrated with the
  //     server-assigned id/slug/visibility)
  // Either branch resolves with the server response on success; we only
  // dispatch the print pipeline once the write has been acknowledged.
  const proceed = () => {
    try {
      return formPdfDownload
        .download(form.value, {
          exportOptions: buildPreviewPdfOptions({ withFill }),
          // Sample answers exist only in this browser. A server render would
          // come back blank, so a filled copy always goes through print.
          serverRenderable: !withFill,
          onDelivered: (mode) => {
            if (mode !== 'print') return
            // The print dialog is not what "download" promises, so say so
            // rather than letting it appear unexplained.
            if (toast && typeof toast.add === 'function') {
              toast.add({ title: t('editor.preview.pdf.print_dialog_hint'), color: 'info' })
            }
          }
        })
        .catch((error) => {
          console.error('PDF export failed:', error)
          if (toast && typeof toast.add === 'function') {
            toast.add({ title: t('editor.preview.pdf.export_failed'), color: 'error' })
          }
        })
    } catch (error) {
      console.error('PDF export failed:', error)
      if (toast && typeof toast.add === 'function') {
        toast.add({ title: t('editor.preview.pdf.export_failed'), color: 'error' })
      }
      return Promise.resolve()
    }
  }

  if (typeof editorSilentSave !== 'function') {
    // Editor seam not available (standalone preview). Fall through.
    isDownloadingPdf.value = true
    proceed().finally(() => {
      isDownloadingPdf.value = false
    })
    return
  }

  isDownloadingPdf.value = true
  Promise.resolve()
    .then(() => editorSilentSave('silent'))
    .then((response) => {
      // runSilentSaveOrCreate resolves null when the request was skipped
      // (busy / handled 401 / handled 422). We can't deterministically
      // wait for in-flight saves, so abort with a retry hint rather than
      // emitting a stale PDF.
      if (!response) {
        if (toast && typeof toast.add === 'function') {
          toast.add({ title: t('editor.preview.pdf.save_before_export_failed'), color: 'error' })
        }
        return
      }
      // Awaited, so the button stays busy until the file is actually on its
      // way. A server render takes seconds; releasing the spinner at the save
      // would leave the author staring at a button that looks idle.
      return proceed()
    })
    .catch((error) => {
      console.error('Save before PDF export failed:', error)
      if (toast && typeof toast.add === 'function') {
        toast.add({ title: t('editor.preview.pdf.save_before_export_failed'), color: 'error' })
      }
    })
    .finally(() => {
      isDownloadingPdf.value = false
    })
}

defineShortcuts({
  meta_shift_p: {
    usingInput: true,
    handler: () => {
      if (showDownloadChoice.value) return
      // Respect the focused-mode guard — ⌘⇧P stays on web for focused forms.
      if (isFocusedPresentation.value) return
      setPreviewMode(previewMode.value === 'web' ? 'pdf' : 'web')
    }
  }
})

// Watch for form mode changes to reset the form when switching modes
watch(formMode, () => {
  if (previewFormSubmitted.value) {
    restartForm()
  }
})

function restartForm() {
  previewFormSubmitted.value = false

  try {
    // Try using the component reference first
    if (formPreview.value && typeof formPreview.value.restart === 'function') {
      formPreview.value.restart()
      return
    }
  } catch (error) {
    console.error('Error restarting form:', error)
  }
}

/**
 * `restart()` re-runs the manager's initialization, which reapplies prefills and
 * default values — i.e. it hands back a pristine form. So the mirrored fill is
 * dropped and the fresh data becomes the new "untouched" baseline; otherwise
 * "התחלה מחדש" would leave the PDF page showing values the web form no longer has.
 */
function onPreviewRestarted() {
  previewFormSubmitted.value = false
  liveFill.discard()
  // Let the manager's reactive updates settle before deciding what pristine
  // looks like.
  nextTick(liveFill.rebaseline)
}

function getFocusablePreviewElements() {
  if (!parent.value) return []
  return [...parent.value.querySelectorAll(
    'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'
  )].filter((element) => !element.hidden && element.getClientRects().length > 0)
}

function onPreviewDialogKeydown(event) {
  if (!isExpanded.value || event.defaultPrevented || showDownloadChoice.value) return
  // A global Escape shortcut also consumes the key in support/settings dialogs.
  if (event.key === 'Escape') {
    const layer = eventElement(event)?.closest('[data-dismissable-layer]')
    if (layer && parent.value?.contains(layer)) return
    event.preventDefault()
    event.stopPropagation()
    toggleExpand()
    return
  }
  if (event.key !== 'Tab') return
  const focusable = getFocusablePreviewElements()
  if (focusable.length === 0) {
    event.preventDefault()
    parent.value?.focus()
    return
  }

  const first = focusable[0]
  const last = focusable[focusable.length - 1]
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault()
    last.focus()
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault()
    first.focus()
  }
}

function toggleExpand() {
  if (isExpanded.value) {
    isExpanded.value = false
    nextTick(() => {
      const target = focusBeforeExpand || expandButton.value?.$el
      target?.focus?.()
      focusBeforeExpand = null
    })
    return
  }

  focusBeforeExpand = document.activeElement
  isExpanded.value = true
  nextTick(() => parent.value?.focus())
}

// Helpers to get current focused slide index
const currentSlideIndex = computed(() => {
  try {
    // Prefer structure service from store if available
    const struct = workingFormStore.structureService
    if (struct && struct.currentPage !== undefined) {
      const cp = struct.currentPage
      return (typeof cp === 'number') ? cp : (cp?.value ?? 0)
    }
    // Fallback to formPreview's formManager
    return formPreview.value?.formManager?.state?.currentPage ?? 0
  } catch {
    return 0
  }
})

// Shared guards/helpers
const isFocusedEditing = computed(() => {
  return !!(
    form.value &&
    form.value.presentation_style === 'focused' &&
    workingFormStore.showEditFieldSidebar
  )
})

function isValidIndex(index) {
  const total = (workingFormStore.content?.properties?.length) || 0
  return typeof index === 'number' && index >= 0 && index < total
}

// Helper to get the absolute property index from a visible page index in focused mode
function getAbsoluteIndexFromVisiblePage(visiblePageIndex) {
  const struct = workingFormStore.structureService
  if (!struct || typeof struct.getPageFields !== 'function') return visiblePageIndex
  
  const pageFields = struct.getPageFields(visiblePageIndex)
  if (!pageFields || pageFields.length === 0) return visiblePageIndex
  
  const field = pageFields[0]
  const properties = workingFormStore.content?.properties || []
  const absoluteIndex = properties.findIndex(p => p?.id === field?.id)
  
  return absoluteIndex >= 0 ? absoluteIndex : visiblePageIndex
}

// Sync selected field with current page in focused mode while editing
watch(() => currentSlideIndex.value, (newIndex) => {
  try {
    if (!isFocusedEditing.value) return
    
    // Convert visible page index to absolute property index
    const absoluteIndex = getAbsoluteIndexFromVisiblePage(newIndex)
    
    if (!isValidIndex(absoluteIndex) || workingFormStore.selectedFieldIndex === absoluteIndex) return
    
    // Skip if the field at this index is hidden
    const field = workingFormStore.content?.properties?.[absoluteIndex]
    const struct = workingFormStore.structureService
    if (field && struct && typeof struct.isFieldHidden === 'function' && struct.isFieldHidden(field)) {
      return
    }
    // Update the selected field to follow the currently focused slide
    workingFormStore.setEditingField(absoluteIndex)
  } catch (e) {
    console.error(e)
  }
})

// Also keep the preview page aligned when selection changes externally
let revealBlockTimer = null
function revealBlockInPreview(fieldId) {
  if (revealBlockTimer !== null) {
    clearTimeout(revealBlockTimer)
    revealBlockTimer = null
  }

  // The preview snapshot is debounced (schedulePreviewRefresh), so a
  // just-added block is not in the DOM on the next tick. Poll briefly rather
  // than guessing a delay, and give up quietly if the block never renders
  // (hidden by logic, filtered out of the current page, PDF tab, ...).
  const deadline = Date.now() + 1200
  const attempt = () => {
    revealBlockTimer = null
    const el = document.getElementById(`block-${fieldId}`)
    if (el) {
      // 'nearest' leaves an already-visible block untouched, so clicking
      // through neighbouring fields never jitters the preview.
      el.scrollIntoView({
        block: 'nearest',
        behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'
      })
      return
    }
    if (Date.now() < deadline) {
      revealBlockTimer = setTimeout(attempt, 80)
    }
  }
  attempt()
}

// Bot protection is added from the palette rather than by selecting a field, so
// it never moves `selectedFieldIndex`. Without this the block appeared silently
// at the far end of a long form and the palette just closed, which reads as
// nothing having happened.
watch(() => workingFormStore.botProtectionRevealNonce, (nonce) => {
  if (!nonce) return
  if (isFocusedEditing.value) {
    // Focused mode paginates: the check lives on the last step, so go there
    // instead of scrolling a page that does not contain it. An empty form has
    // no last field to aim at, and also only one step, so there is nowhere else
    // to be.
    const lastFieldIndex = (workingFormStore.content?.properties?.length ?? 0) - 1
    if (lastFieldIndex >= 0) {
      workingFormStore.structureService?.setPageForField?.(lastFieldIndex)
    }
    return
  }
  revealBlockInPreview(BOT_PROTECTION_TYPE)
})

watch(() => workingFormStore.selectedFieldIndex, (newIndex) => {
  try {
    if (isFocusedEditing.value && isValidIndex(newIndex)) {
      // Skip if the selected field is hidden
      const field = workingFormStore.content?.properties?.[newIndex]
      const struct = workingFormStore.structureService
      if (field && struct && typeof struct.isFieldHidden === 'function' && struct.isFieldHidden(field)) {
        return
      }
      if (struct && typeof struct.setPageForField === 'function') {
        struct.setPageForField(newIndex)
      }
      return
    }

    // Classic (scrolling) preview. Focused mode already re-pages to follow the
    // selection; without the equivalent here the preview stayed wherever it
    // was, so adding or selecting a field far down a long form opened the
    // inspector on something the author could not see in the preview — the
    // one place that shows what the change actually looks like.
    if (!isValidIndex(newIndex)) return
    const target = workingFormStore.content?.properties?.[newIndex]
    if (target?.id) revealBlockInPreview(target.id)
  } catch (e) {
    console.error(e)
  }
})

function handleAddBlock() {
  try {
    workingFormStore.activeTab = 'build'
    const absoluteIndex = getAbsoluteIndexFromVisiblePage(currentSlideIndex.value)
    workingFormStore.openAddFieldSidebar(absoluteIndex)
  } catch (e) {
    console.error(e)
  }
}

function handleEditCurrent() {
  try {
    workingFormStore.activeTab = 'build'
    const absoluteIndex = getAbsoluteIndexFromVisiblePage(currentSlideIndex.value)
    workingFormStore.openSettingsForField(absoluteIndex, true)
  } catch (e) {
    console.error(e)
  }
}

// Dropdown items and actions for current slide
const duplicateRestriction = computed(() => {
  const index = getAbsoluteIndexFromVisiblePage(currentSlideIndex.value)
  const field = form.value?.properties?.[index]
  if (!field || !useFeatureFlag('billing.enabled')) return null
  return blockPlanRestriction(field, form.value, workspace.value, useFeatureFlag('plans'))
})

const moreMenuItems = computed(() => ([
  [
    {
      label: t('editor.field_panel.duplicate'),
      icon: 'i-heroicons-document-duplicate-20-solid',
      slot: 'duplicate',
      onClick: handleDuplicateCurrent
    }
  ],
  [
    {
      label: t('editor.field_panel.remove'),
      icon: 'i-heroicons-trash-20-solid',
      color: 'error',
      onClick: handleDeleteCurrent
    }
  ]
]))

function handleDuplicateCurrent() {
  const index = getAbsoluteIndexFromVisiblePage(currentSlideIndex.value)
  workingFormStore.duplicateField(index, workspace.value)
}

function handleDeleteCurrent() {
  const index = getAbsoluteIndexFromVisiblePage(currentSlideIndex.value)
  workingFormStore.removeField(index)
}

// ---- PDF preview interactive selection -----------------------------------
// The PDF preview renders blocks as click-to-select targets so authors can
// open the field side-panel directly from the printed view. Movement /
// duplication / removal are wired through the existing working-form store
// actions so changes flow through the same undo/save pipeline as the web
// preview.

const selectedPdfFieldId = computed(() => {
  const idx = workingFormStore.selectedFieldIndex
  if (idx === null || idx === undefined || idx < 0) return null
  const field = workingFormStore.content?.properties?.[idx]
  return field?.id || null
})

function findPdfPageForFieldId(fieldId) {
  if (!fieldId) return -1
  const pages = pdfPageList.value
  for (let i = 0; i < pages.length; i += 1) {
    const page = pages[i]
    if (Array.isArray(page) && page.some((block) => block?.id === fieldId)) return i
  }
  return -1
}

function indexOfFieldInProperties(fieldId) {
  if (!fieldId) return -1
  const properties = workingFormStore.content?.properties || []
  return properties.findIndex((p) => p && p.id === fieldId)
}

function handlePdfBlockSelect(fieldId) {
  if (!fieldId) return
  const absoluteIndex = indexOfFieldInProperties(fieldId)
  if (absoluteIndex < 0) return
  workingFormStore.activeTab = 'build'
  workingFormStore.openSettingsForField(absoluteIndex, true)
  // Ensure the containing PDF page stays visible after selection.
  const targetPage = findPdfPageForFieldId(fieldId)
  if (targetPage >= 0 && pdfPageIndex.value !== targetPage) {
    pdfPageIndex.value = targetPage
  }
}

function handlePdfBlockAction(payload) {
  if (!payload || !payload.fieldId) return
  const absoluteIndex = indexOfFieldInProperties(payload.fieldId)
  if (absoluteIndex < 0) return
  switch (payload.type) {
    case 'remove':
      workingFormStore.removeField(absoluteIndex)
      return
    case 'duplicate':
      workingFormStore.duplicateField(absoluteIndex, workspace.value)
      return
    case 'move-up':
      if (absoluteIndex > 0) workingFormStore.moveField(absoluteIndex, absoluteIndex - 1)
      return
    case 'move-down': {
      const total = workingFormStore.content?.properties?.length || 0
      if (absoluteIndex < total - 1) workingFormStore.moveField(absoluteIndex, absoluteIndex + 1)
      return
    }
  }
}
</script>

<style scoped>
.editor-preview-shell {
  will-change: transform, opacity;
}

/* The canvas the preview floats on. A flat sunken fill made the framed white
   form read as a panel butted against a panel; a soft wash gives the frame
   something to cast onto, so the preview reads as a document on a desk rather
   than as another region of chrome.

   `--color-surface-sunken` is re-declared on this same element by the `.dark`
   block below, so the fill follows the preview's colour mode for free. Only the
   light wash has to be switched off explicitly — and because `.dark` lands on
   the same element as this class, that has to be a compound selector, not a
   descendant one. */
.editor-preview-canvas {
  background-color: var(--color-surface-sunken);
  background-image:
    radial-gradient(120% 60% at 50% 0%, rgba(255, 255, 255, 0.9) 0%, rgba(255, 255, 255, 0) 60%),
    radial-gradient(70% 50% at 50% 100%, rgba(37, 99, 235, 0.05) 0%, rgba(37, 99, 235, 0) 70%);
  box-shadow: inset 0 1px 0 rgba(15, 23, 42, 0.04);
}

.editor-preview-canvas.dark {
  background-image: none;
  box-shadow: none;
}

.editor-preview-frame {
  transition:
    box-shadow 220ms cubic-bezier(0.16, 1, 0.3, 1),
    border-color 180ms cubic-bezier(0.16, 1, 0.3, 1),
    background-color 220ms cubic-bezier(0.16, 1, 0.3, 1),
    transform 240ms cubic-bezier(0.16, 1, 0.3, 1);
}

.editor-preview-web-pagination {
  background-color: var(--color-surface);
}

/* Phone mode puts a 390px column inside a white frame; without a stage behind
   it the handset silhouette is a white card on white and its outline does all
   the work. A shallow sunken fill gives the device something to sit on. */
.editor-preview-stage--phone {
  background-color: var(--color-surface-sunken);
  background-image: radial-gradient(90% 55% at 50% 0%, rgba(255, 255, 255, 0.85) 0%, rgba(255, 255, 255, 0) 62%);
}

.form-editor-preview.dark .editor-preview-stage--phone {
  background-image: none;
}

/* Focused-mode quick actions. They float over the respondent preview, so they
   need to read as an overlay control rather than as a second toolbar butted
   against the first. */
.editor-preview-tools__group {
  border-radius: 0.75rem;
  background-color: rgba(255, 255, 255, 0.92);
  backdrop-filter: blur(8px);
  box-shadow:
    0 0 0 1px var(--color-ink-200),
    0 6px 18px -10px rgba(15, 23, 42, 0.35);
}

.form-editor-preview.dark .editor-preview-tools__group {
  background-color: rgba(15, 23, 42, 0.86);
  box-shadow:
    0 0 0 1px rgba(71, 85, 105, 0.7),
    0 6px 18px -10px rgba(2, 6, 23, 0.9);
}

/* Phone preview: clamp the form to a handset-width column and frame it so the
   boundary between "the form" and "the editor canvas" stays legible. Height is
   left to the pane so long forms still scroll naturally. */
.editor-preview-web-form--phone {
  width: 100%;
  max-width: 390px;
  border-radius: 1.25rem;
  overflow: hidden;
  box-shadow:
    0 0 0 1px rgba(15, 23, 42, 0.1),
    0 24px 48px -28px rgba(15, 23, 42, 0.45);
}

.form-editor-preview.dark .editor-preview-web-form--phone {
  box-shadow:
    0 0 0 1px rgba(148, 163, 184, 0.28),
    0 24px 48px -28px rgba(2, 6, 23, 0.9);
}

.editor-preview-backdrop {
  animation: editor-preview-backdrop-in 150ms cubic-bezier(0.16, 1, 0.3, 1);
}

@keyframes editor-preview-backdrop-in {
  from {
    opacity: 0;
  }
  to {
    opacity: 1;
  }
}

.form-editor-preview.dark {
  --color-surface: #0b1220;
  --color-surface-muted: #111b2e;
  --color-surface-sunken: #0a1427;
  --color-ink-100: #26344a;
  --color-ink-200: #334155;
  --color-ink-300: #475569;
  --color-ink-500: #94a3b8;
  --color-ink-600: #cbd5e1;
  --color-ink-700: #e2e8f0;
  --color-ink-900: #f8fafc;
}

.form-editor-preview.dark .editor-preview-frame {
  background: linear-gradient(180deg, rgba(2, 6, 23, 0.92) 0%, rgba(15, 23, 42, 0.94) 100%);
  /* Opaque (slate-600 at 72% over the frame), since `edge-clip` redraws it. */
  border-color: #343f52;
  box-shadow: 0 22px 44px -30px rgba(2, 6, 23, 0.9);
}

.form-editor-preview.dark .editor-preview-header {
  background: linear-gradient(180deg, rgba(15, 23, 42, 0.98) 0%, rgba(15, 23, 42, 0.82) 100%);
  border-color: rgba(71, 85, 105, 0.64);
}

.form-editor-preview.dark .editor-preview-title {
  color: #f1f5f9;
}

.form-editor-preview.dark .editor-preview-divider {
  background-color: rgba(71, 85, 105, 0.64);
}

.form-editor-preview.dark .editor-preview-subtitle {
  color: #cbd5e1;
}

.form-editor-preview.dark .editor-preview-sync-badge {
  background-color: rgba(15, 23, 42, 0.72);
  border-color: rgba(71, 85, 105, 0.76);
  color: #cbd5e1;
}

.form-editor-preview.dark .editor-preview-page-counter {
  color: #cbd5e1;
}

.form-editor-preview.dark .editor-preview-content {
  background:
    radial-gradient(140% 80% at 50% -10%, rgba(37, 99, 235, 0.18) 0%, rgba(15, 23, 42, 0) 56%),
    linear-gradient(180deg, #0b1220 0%, #0a1427 100%);
}

.form-editor-preview.dark .editor-preview-web-form {
  color: #e2e8f0;
}

/* Dark-mode chrome for header controls. Tailwind utilities like bg-white
   on the segmented control's selected pill and the outline buttons render
   with hard light values; without these overrides they look out-of-place
   on the dark header gradient. We use :deep() so the rules cross the
   SegmentedControl / UButton scoped-style boundaries. */
.form-editor-preview.dark .editor-preview-header :deep([role="radiogroup"]) {
  background-color: rgba(15, 23, 42, 0.55);
  border-color: rgba(71, 85, 105, 0.55);
  box-shadow: inset 0 1px 2px rgba(2, 6, 23, 0.4);
}
.form-editor-preview.dark .editor-preview-header :deep([role="radiogroup"] [role="radio"]) {
  color: #cbd5e1;
  background-color: transparent;
  --tw-ring-color: transparent;
  box-shadow: none;
}
.form-editor-preview.dark .editor-preview-header :deep([role="radiogroup"] [role="radio"]:hover) {
  background-color: rgba(30, 41, 59, 0.55);
  color: #f1f5f9;
}
.form-editor-preview.dark .editor-preview-header :deep([role="radiogroup"] [role="radio"][aria-checked="true"]) {
  background-color: rgba(30, 41, 59, 0.95);
  color: #f8fafc;
  --tw-ring-color: rgba(71, 85, 105, 0.65);
  box-shadow: 0 1px 2px rgba(2, 6, 23, 0.4);
}
.form-editor-preview.dark .editor-preview-header :deep([role="radiogroup"] [role="radio"][aria-checked="true"] .iconify) {
  color: #e2e8f0;
}

/* Outline / ghost UButtons in the header (download, restart, expand,
   pdf paging). Pierce :deep() to reach the actual <button>. */
.form-editor-preview.dark .editor-preview-header :deep(button:not([role="radio"])) {
  color: #e2e8f0;
}
.form-editor-preview.dark .editor-preview-cta-slot :deep(button) {
  background-color: rgba(15, 23, 42, 0.55);
  border-color: rgba(71, 85, 105, 0.7);
  color: #e2e8f0;
}
.form-editor-preview.dark .editor-preview-cta-slot :deep(button:hover) {
  background-color: rgba(30, 41, 59, 0.9);
  border-color: rgba(100, 116, 139, 0.8);
  color: #f8fafc;
}
.form-editor-preview.dark .editor-preview-pagenav-slot :deep(button:hover),
.form-editor-preview.dark .editor-preview-header :deep(.editor-preview-expand:hover) {
  background-color: rgba(30, 41, 59, 0.6);
}

.form-editor-preview.dark .editor-preview-pdf-surface {
  background-color: var(--color-surface-sunken);
}

/* Live-fill notice. Its brand tints are tuned for the light preview; on the
   dark canvas the same light-blue band reads as a light leak across the top of
   the page, so it becomes a translucent wash of the same hue instead. */
.form-editor-preview.dark .editor-preview-filled-notice {
  background-color: rgba(37, 99, 235, 0.16);
  border-color: rgba(59, 130, 246, 0.34);
  color: #dbeafe;
}
.form-editor-preview.dark .editor-preview-filled-notice__icon {
  color: #93c5fd;
}
.form-editor-preview.dark .editor-preview-filled-notice :deep(button) {
  background-color: rgba(15, 23, 42, 0.55);
  border-color: rgba(71, 85, 105, 0.7);
  color: #e2e8f0;
}
.form-editor-preview.dark .editor-preview-filled-notice :deep(button:hover) {
  background-color: rgba(30, 41, 59, 0.9);
  border-color: rgba(100, 116, 139, 0.8);
  color: #f8fafc;
}

.form-editor-preview.dark .editor-preview-tools {
  background-color: rgba(15, 23, 42, 0.84);
  border-color: rgba(71, 85, 105, 0.78);
}

.preview-surface-swap-enter-active,
.preview-surface-swap-leave-active {
  transition:
    opacity 160ms cubic-bezier(0.16, 1, 0.3, 1),
    transform 240ms cubic-bezier(0.16, 1, 0.3, 1);
}

.preview-surface-swap-enter-from,
.preview-surface-swap-leave-to {
  opacity: 0;
  transform: translateY(6px);
}

.preview-tools-pop-enter-active,
.preview-tools-pop-leave-active {
  transition:
    opacity 130ms cubic-bezier(0.16, 1, 0.3, 1),
    transform 190ms cubic-bezier(0.16, 1, 0.3, 1);
}

.preview-tools-pop-enter-from,
.preview-tools-pop-leave-to {
  opacity: 0;
  transform: translateY(-4px) scale(0.98);
}

@media (prefers-reduced-motion: reduce) {
  .editor-preview-frame,
  .preview-surface-swap-enter-active,
  .preview-surface-swap-leave-active,
  .preview-tools-pop-enter-active,
  .preview-tools-pop-leave-active {
    transition: none;
  }

  .editor-preview-backdrop {
    animation: none;
  }

  .preview-surface-swap-enter-from,
  .preview-surface-swap-leave-to,
  .preview-tools-pop-enter-from,
  .preview-tools-pop-leave-to {
    transform: none;
  }
}
</style>

<style>
@reference '~/css/app.css';

.form-editor-preview .powered-by-button {
  @apply bottom-10 end-10 z-50;
}
</style>