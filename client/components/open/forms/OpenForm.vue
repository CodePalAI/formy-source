<template>
  <form
    v-if="form"
    ref="formRoot"
    method="dialog"
    class="@container pb-20"
    :data-keeps-answers="keepsAnswers ? '' : undefined"
    @submit.prevent=""
  >
    <!--
      `method="dialog"` is for the moments before Vue hydrates the page. The
      server-rendered form has no submit handler yet, and its inputs are named
      by field id, so Enter in a field or a press on Send made the browser
      reload the page as a GET with every answer, or the form password, in
      its URL. A dialog-method submit outside a <dialog> does nothing. Once
      hydrated, `@submit.prevent` takes every submit before the method counts.
    -->
    <!--
      Present from first render, and deliberately empty. A live region only
      announces changes it was already watching -- inserted together with its
      text, most screen readers say nothing at all, which is how a refused
      submit could be silent. Kept `sr-only` because a visible banner would
      push the whole form down at the moment the respondent is trying to read
      it; sighted respondents are served by focus moving to the field itself.
    -->
    <p
      class="sr-only"
      role="status"
      aria-live="polite"
    >{{ refusalAnnouncement }}</p>
    <p v-if="allowDragging" role="status" aria-live="polite" aria-atomic="true" class="sr-only">
      {{ moveAnnouncement }}
    </p>
    <!-- Classic cover/logo rendering -->
    <div v-if="showBrandingMedia" class="mb-2">
      <div v-if="form.cover_picture">
        <!--
          The band itself is `pointer-events-none` so a respondent cannot drag
          or select the image. In the editor the reposition overlay sits on top
          and re-enables pointer events on itself alone.
        -->
        <div id="cover-picture" class="relative w-full overflow-hidden pointer-events-none" :class="coverBandHeightClass">
          <div class="h-full w-full">
            <!--
              `fallback-height` reserves space for a block image that has no
              height of its own. This band already has one, and the default
              floor (12rem) is taller than the `short` preset (10rem) — which
              would paint the image past the bottom of its own crop.
            -->
            <BlockMediaLayout
              :image="coverMedia"
              img-class="w-full h-full object-cover"
              :fallback-height="null"
              :alt="$t('forms.cover_image_alt')"
            />
          </div>
          <CoverRepositionOverlay v-if="brandingEdit" :image="coverMedia" :editor="brandingEdit" />
        </div>
      </div>
      <div
        v-if="form.logo_picture"
        class="w-full p-5 relative mx-auto"
        :class="[
          !form.cover_picture ? 'pt-20' : '',
          form.width === 'centered' ? CENTERED_WIDTH_CLASSES : '',
          (form.width === 'full' && !isIframe) ? 'max-w-7xl' : ''
        ]"
        :style="{ direction: formDirection }"
      >
        <img
          :src="form.logo_picture"
          :alt="form.seo_meta?.site_name ? $t('forms.logo_alt_named', { name: form.seo_meta.site_name }) : $t('forms.logo_alt')"
          :class="[
            { 'top-5': !form.cover_picture, '-top-10': form.cover_picture },
            logoHeightClass,
            logoAlignmentClass,
            logoOnPlate ? 'rounded-lg bg-white p-1.5 shadow-sm ring-1 ring-neutral-950/5 dark:bg-transparent dark:p-0 dark:shadow-none dark:ring-0' : ''
          ]"
          class="w-auto max-w-[min(15rem,calc(100%-2.5rem))] object-contain absolute inset-x-0 transition-all"
          :data-plate="logoOnPlate ? 'true' : undefined"
        >
      </div>
    </div>

    <div
      class="@container w-full mx-auto px-4"
      :class="[
        (!isIframe && !showBrandingMedia) ? 'mt-6' : '',
        form && form.width === 'centered' ? CENTERED_WIDTH_CLASSES : '',
        (form && form.width === 'full' && !isIframe) ? 'max-w-7xl' : ''
      ]"
    >
      <FormProgressbar :form-manager="formManager" />
      <UAlert
        v-if="responseSaveIssue && !isSubmitted && !slots.password"
        class="my-4"
        color="warning"
        variant="soft"
        :description="$t(`forms.response_revision.${responseSaveIssue}`)"
        data-testid="response-save-issue"
      >
        <template v-if="formManager.canReviewAsNewResponse?.value" #actions>
          <UButton
            variant="outline"
            :disabled="state.isProcessing || state.isUploading"
            :label="$t('forms.response_revision.review_new')"
            @click="reviewResponseDraft"
          />
        </template>
      </UAlert>
      <!--
        A word that does not replace the form, such as a payment this device
        left unfinished. The `alerts` slot below replaces the form instead.
      -->
      <div
        v-if="$slots.notices && !isSubmitted && !slots.password"
        class="my-4"
        :class="{ 'formy-resume-held': resumeNoticeHeld }"
      >
        <div :class="noticesSurfaceClass">
          <slot name="notices" />
        </div>
      </div>
      <!--
        A page change destroys every field on screen, so focus falls back to
        <body>: the next Tab starts again from the top of the document, past
        the cover image and the progress bar, to reach a field already in
        front of the respondent. Nothing said the page had changed either --
        on screen it is obvious, and to a screen reader it was silent.

        This sits outside the transition below on purpose. The fields fade out
        and in, so there is a window where neither page is in the document and
        there is nothing to focus; this heading is always here, and it comes
        before the fields, so focus lands on the page's name and Tab carries
        on into the first question.
      -->
      <h2
        v-if="pageCount > 1"
        ref="pageHeadingRef"
        tabindex="-1"
        class="sr-only"
      >
        {{ $t('forms.page_announcement', { current: formPageIndex + 1, total: pageCount }) }}
      </h2>
      <!-- Formy: card surface elevating live forms. Skipped when the form
           opts into a transparent background (embeds / custom page bg). -->
      <div :class="formSurfaceClass">
      <transition
        name="fade"
        mode="out-in"
      >
        <div v-if="$slots.password" key="password" class="w-full">
          <slot name="password" />
        </div>

        <!--
          Submitted wins over the closure notice. A form that fills its
          quota on the very submission just made flips
          `max_number_of_submissions_reached`, and in the old order that
          respondent was told the form was closed instead of being thanked
          for the answer they had just given. Whatever the form's state is
          now, the person in front of it has submitted, and that is what
          they need told.
        -->
        <div v-else-if="isSubmitted" key="submitted" class="px-2 w-full">
          <slot name="after-submit" :submittedData="submittedData" />
        </div>

        <div v-else-if="$slots.alerts" key="alerts" class="w-full">
          <slot name="alerts" />
        </div>

        <div v-else-if="shouldDisplayForm" :key="formPageIndex" class="form-group flex flex-wrap w-full">
          <DocumentTemplatePreview
            v-if="form.document_template"
            :template="form.document_template"
            :fields="form.properties"
            :answers="documentAnswers"
            class="mb-6 w-full min-w-0"
            @ready="emit('document-ready', $event)"
            @loading="emit('document-loading')"
            @error="emit('document-error', $event)"
          />
          <VueDraggable
            :model-value="currentFields"
            group="form-elements"
            item-key="id"
            class="grid grid-cols-12 relative transition-all w-full"
            :class="[
              draggingNewBlock ? 'rounded-md bg-brand-50 dark:bg-neutral-800' : '',
            ]"
            ghost-class="ghost-item"
            filter=".not-draggable"
            :animation="200"
            :disabled="!allowDragging"
            @add="handleDragAdd"
            @update="handleDragUpdate"
            @start="handleDragStart"
            @end="workingFormStore.endExistingFieldDrag()"
          >
            <template #default>
              <div
                v-for="element in currentFields"
                :key="element.id"
                class="repeater-move-transfer min-w-0"
                :class="getFieldWidthClasses(element.width)"
                :data-field-id="element.id"
              >
                <VTransition name="fadeHeight">
                  <open-form-field
                    :field="element"
                    :form-manager="formManager"
                  />
                </VTransition>
                <RepeaterMoveDropTarget
                  v-if="allowDragging && element.type === 'repeater'"
                  :repeater-id="element.id"
                />
              </div>
            </template>
          </VueDraggable>
        </div>
      </transition>

      <!-- Captcha -->
      <OpenFormCaptchaBlock v-if="form.use_captcha && !isSubmitted" :form-manager="formManager" />

      <!--
        A failed submit, said in the page rather than only in a toast. The
        toast sits near the bottom of the viewport, which on a phone is behind
        the on-screen keyboard, and it removes itself after a few seconds;
        this stays until the next attempt, directly under the button that was
        just pressed. `role="alert"` also means it is announced properly,
        which the toast currently is not.
      -->
      <div
        v-if="shouldDisplayForm && submissionError"
        data-submission-error
        role="alert"
        class="mt-4 w-full px-2"
      >
        <div class="mx-auto flex max-w-lg items-start gap-2.5 rounded-xl border border-red-200 bg-red-50/80 px-3.5 py-3 text-start dark:border-red-900/70 dark:bg-red-950/40">
          <Icon
            name="i-heroicons-exclamation-triangle"
            class="mt-0.5 size-5 shrink-0 text-red-600 dark:text-red-400"
            aria-hidden="true"
          />
          <div class="min-w-0 flex-1 space-y-2">
            <p class="text-sm leading-5 text-red-900 dark:text-red-100">
              {{ submissionError }}
            </p>
            <UButton
              v-if="submissionErrorAction"
              color="error"
              variant="outline"
              size="sm"
              class="min-h-11"
              :label="submissionErrorAction"
              data-testid="submission-error-recovery"
              @click="emit('submission-error-action')"
            />
          </div>
        </div>
      </div>

      <!--  Submit, Next and previous buttons  -->
      <div v-if="shouldDisplayForm" class="flex flex-wrap justify-center w-full">
        <open-form-button
          v-if="formPageIndex>0 && previousFieldsPageBreak"
          native-type="button"
          :form="form"
          class="mt-2 px-8 mx-1"
          :disabled="isProcessing"
          @click.stop="handlePreviousClick"
        >
          {{ previousFieldsPageBreak.previous_btn_text || $t('forms.buttons.previous') }}
        </open-form-button>

        <template v-if="isLastPage">
          <!--
            Set the expectation before they press send. Somebody filling in a
            form believes they are finished at this point; if the document then
            quietly goes to two managers, the first they hear of it is a week
            later when nothing has happened.
          -->
          <SigningRespondentNotice
            v-if="form?.signing_flow_enabled && form?.signing_flow_notify_respondent"
            :form="form"
            class="mt-4 mb-2 w-full"
          />
          <div v-if="$slots['before-submit']" class="w-full">
            <slot name="before-submit" />
          </div>
          <slot name="submit-btn" :loading="isProcessing">
            <open-form-button
              :form="form"
              class="mt-2 px-8 mx-1"
              :loading="isProcessing"
              @click.prevent="emit('submit')"
            >
              {{ paymentSubmitLabel || form.submit_button_text || $t('forms.buttons.submit') }}
            </open-form-button>
          </slot>
        </template>
        <open-form-button
          v-else-if="currentFieldsPageBreak"
          native-type="button"
          :form="form"
          class="mt-2 px-8 mx-1"
          :loading="isProcessing"
          @click.stop="handleNextClick"
        >
          {{ currentFieldsPageBreak.next_btn_text || $t('forms.buttons.next') }}
        </open-form-button>
        <div v-if="structure && !currentFieldsPageBreak && !isLastPage">
          {{ $t('forms.wrong_form_structure') }}
        </div>
        <div v-if="hasPaymentBlock" class="mt-6 flex justify-center w-full">
          <p class="text-xs text-neutral-400 dark:text-neutral-500 flex text-center max-w-md">
            {{ $t('forms.payment.payment_disclaimer') }}
          </p>
        </div>
      </div>

      <!-- Save and continue later: quieter than the buttons above, never beside them. -->
      <SaveForLaterAction
        v-if="shouldDisplayForm && offersSaveForLater"
        :form-manager="formManager"
        class="mt-3"
      />

      <!-- Branding slot (renderer placement) -->
      <slot name="branding" />
      </div>
      <!-- Formy: end card surface -->

      <!-- Cleanings slot -->
      <!-- Formy: Hebrew-only RTL mode. Pin to the start side of the viewport so
           the cleanings panel hugs the edge that aligns with the form text
           direction (right under RTL). -->
      <div class="fixed bottom-4 start-4 max-w-full z-10" v-if="$slots.cleanings">
        <div class="max-w-lg">
          <slot name="cleanings" />
        </div>
      </div>

    </div>

    <!-- Branding footer -->
    <!-- Formy: subtle end-of-form footer. The safety/policy links (privacy +
         report offensive content) show on every presented form, while the
         "created with Formy" marketing block is gated behind the per-form
         `no_branding` (Pro) setting. `showBranding` keeps the whole footer out
         of editor/template previews. Once the form is sent, the thank-you
         screen carries the invitation itself (FormMadeWithInvite), so the
         footer drops its credit there rather than asking twice. -->
    <FormBrandingFooter
      v-if="showBranding"
      :form="form"
      :show-marketing="!form.no_branding && !isSubmitted"
      :on-background="Boolean(pageBackground)"
    />
  </form>
</template>

<script setup>
import { formResponsesAreAlwaysNew } from '~/lib/forms/submission-revision.js'
import { VueDraggable } from 'vue-draggable-plus'
import { shouldIgnoreTopLevelDragUpdate } from '~/lib/forms/repeater-move'
import OpenFormButton from './OpenFormButton.vue'
import BlockMediaLayout from './components/BlockMediaLayout.vue'
import CoverRepositionOverlay from './components/media/CoverRepositionOverlay.vue'
import OpenFormCaptchaBlock from '~/components/open/forms/OpenFormCaptchaBlock.vue'
import { pageBackgroundCardRing, pageBackgroundNoticeSurface, pageBackgroundTone } from '~/lib/forms/page-background.js'
import OpenFormField from './OpenFormField.vue'
import FormProgressbar from './FormProgressbar.vue'
import SigningRespondentNotice from '~/components/signing/SigningRespondentNotice.vue'
import { saveForLaterMode } from '~/lib/forms/save-for-later.js'
import FormBrandingFooter from '~/components/pages/forms/show/FormBrandingFooter.vue'
import { useWorkingFormStore } from '~/stores/working_form'
import { FormMode } from '~/lib/forms/FormModeStrategy.js'
import { resolveFormDirection } from '~/lib/forms/form-language.js'
import { coverHeightClass, coverMediaImage, logoAlignClass, logoSizeClass } from '~/lib/forms/branding.js'
import { useIsIframe } from '~/composables/useIsIframe'
import { focusFirstInvalidField } from '~/lib/forms/focusFirstInvalidField.js'
import { refusalAnnouncement, announceRefusal, clearRefusalAnnouncement } from '~/lib/forms/refusalAnnouncement.js'
import RepeaterMoveDropTarget from './components/RepeaterMoveDropTarget.vue'
import { usePaymentSubmitLabel } from '~/lib/forms/payments/payment-submit-label.js'

// Only document forms render it; loaded on demand to keep it out of every
// other form's first load.
const DocumentTemplatePreview = defineAsyncComponent(() => import('./document/DocumentTemplatePreview.vue'))
// "שמירה והמשך אחר כך", likewise: fetched only by a form that offers it
// (saveForLaterMode), and kept off the files every public form needs first
// (scripts/public-form-chunk-guard.mjs). The server renders it in place, so
// the page shows it before its code arrives.
const SaveForLaterAction = defineAsyncComponent(() => import('./save-for-later/SaveForLaterAction.vue'))

const props = defineProps({
  formManager: { type: Object, required: true },
  scrollPage: { type: Boolean, default: true },
  // Set by OpenCompleteForm when a submit fails for a reason that is not
  // field validation; field errors already show on the fields themselves.
  submissionError: { type: String, default: null },
  submissionErrorAction: { type: String, default: null },
})

const emit = defineEmits(['submit', 'submission-error-action', 'document-ready', 'document-loading', 'document-error'])

const workingFormStore = useWorkingFormStore()
const formRoot = ref(null)
const editorWorkspace = inject('formy:editor:workspace', null)
const isIframe = useIsIframe()
const { t } = useI18n()

// Derive everything from formManager
const state = computed(() => props.formManager.state)
const form = computed(() => props.formManager.config.value)
const documentAnswers = computed(() => props.formManager.form?.data?.() || {})
const formDirection = computed(() => resolveFormDirection(form.value))
const formPageIndex = computed(() => props.formManager.state.currentPage)
const strategy = computed(() => props.formManager.strategy.value)
// A live form whose owner keeps drafts on the device says so on its element:
// if the page's code fails to load, the chunk recovery keeps what was typed
// for the reloaded page (lib/forms/typed-before-load.js).
const keepsAnswers = computed(() => props.formManager.mode?.value === FormMode.LIVE && form.value?.auto_save === true)
const responseSaveIssue = computed(() => {
  if (props.formManager.mode?.value !== FormMode.LIVE) return null
  // An open "continue later" panel says what came of its own save.
  if (props.formManager.saveForLater?.panelOpen?.value) return null
  const pending = props.formManager.pendingSubmission
  const issue = (pending?.responseIssue ?? pending?.versionIssue)?.value
    || (props.formManager.partialSubmission?.lastError?.value ? 'rejected' : null)
  // A form whose responses are always new still sends when the browser cannot
  // keep a draft (the send starts a fresh response), so say only that.
  if (['storage', 'unreadable'].includes(issue) && formResponsesAreAlwaysNew(form.value)) return 'draft_unavailable'
  // A send that may have landed goes again under its send key, so pressing
  // Send is safe. Right after the failed send, the line by the button says
  // so already.
  if (issue === 'unconfirmed' && pending?.retriesBySendKey?.value) {
    return props.submissionError ? null : 'unconfirmed_retry'
  }
  return issue
})
const reviewResponseDraft = () => {
  const manager = props.formManager
  const reviewedId = form.value.id
  const reviewedRevision = form.value.definition_revision
  useAlert().confirm(t('forms.response_revision.new_confirm'), () => {
    if (manager !== props.formManager || form.value.id !== reviewedId
      || form.value.definition_revision !== reviewedRevision) return
    try {
      manager.reviewAsNewResponse()
    } catch {
      useAlert().error(t('forms.response_revision.conflict'))
    }
  })
}
const structure = props.formManager.structure

// Slots/utilities
const slots = useSlots()

const hasPaymentBlock = computed(() => structure.value?.currentPageHasPaymentBlock?.value ?? false)
const paymentSubmitLabel = usePaymentSubmitLabel(props.formManager, t)

const currentFields = computed(() => structure.value?.getPageFields?.(state.value.currentPage) ?? [])

const isLastPage = computed(() => {
  const s = structure.value
  if (!s) return true
  if (s.isLastPage && 'value' in s.isLastPage) return s.isLastPage.value
  if (s.pageCount && 'value' in s.pageCount) {
    const count = s.pageCount.value || 0
    return state.value.currentPage >= Math.max(0, count - 1)
  }
  return true
})

const currentFieldsPageBreak = computed(() => structure.value?.currentPageBreak?.value ?? null)
const previousFieldsPageBreak = computed(() => structure.value?.previousPageBreak?.value ?? null)

const allowDragging = computed(() => strategy.value.admin.allowDragging)
const draggingNewBlock = computed(() => workingFormStore.draggingNewBlock)
const moveAnnouncement = computed(() => {
  const notice = workingFormStore.repeaterMoveNotice
  return notice?.origin === 'preview'
    ? t(`editor.field_options.repeater.move_${notice.kind}`, { name: notice.fieldName, list: notice.repeaterName })
    : ''
})
const isTemplateMode = computed(() => props.formManager?.mode?.value === FormMode.TEMPLATE)
const offersSaveForLater = computed(() => saveForLaterMode(form.value, props.formManager.mode?.value) !== null)

const scrollToTopOnPageChange = () => {
  if (import.meta.client && props.scrollPage && !isTemplateMode.value) window.scrollTo({ top: 0, behavior: 'smooth' })
}

const pageCount = computed(() => structure.value?.pageCount?.value ?? 1)
const pageHeadingRef = ref(null)

/**
 * Announce the page the respondent has just been moved to, and put them in it.
 *
 * Focusing the heading is what does the announcing -- landing on it reads out
 * which page this is of how many -- and it also repairs the tab order, which
 * otherwise restarts from the top of the document on every page change.
 */
const announcePageChange = () => {
  if (!import.meta.client || isTemplateMode.value) return
  nextTick(() => pageHeadingRef.value?.focus?.({ preventScroll: true }))
}

const handlePreviousClick = () => {
  props.formManager.previousPage()
  scrollToTopOnPageChange()
  announcePageChange()
}

const handleNextClick = () => {
  props.formManager.nextPage().then((moved) => {
    if (moved) {
      clearRefusalAnnouncement()
      scrollToTopOnPageChange()
      announcePageChange()
      return
    }
    // The page was refused, so the respondent stays where they are. Take them
    // to the answer that was rejected rather than to the top of the page --
    // scrolling to the top of a long page hides the very field they have to
    // fix, and leaves someone listening with no idea anything was wrong.
    nextTick(() => {
      focusFirstInvalidField()
      announceRefusal(t)
    })
  })
}

const getAbsoluteIndex = (relativeIndex) => {
  return structure.value.getTargetDropIndex(relativeIndex, state.value.currentPage)
}

const handleDragAdd = (evt) => {
  const payload = evt?.clonedData
  if (!structure.value || typeof payload !== 'string') return
  const targetIndex = getAbsoluteIndex(evt.newIndex)
  workingFormStore.addBlock(payload, targetIndex, false, unref(editorWorkspace))
}

const handleDragUpdate = (evt) => {
  if (!structure.value || shouldIgnoreTopLevelDragUpdate(evt)) return
  const oldTargetIndex = getAbsoluteIndex(evt.oldIndex)
  const newTargetIndex = getAbsoluteIndex(evt.newIndex)
  if (oldTargetIndex !== newTargetIndex) {
    workingFormStore.flushHistory?.()
    workingFormStore.moveField(oldTargetIndex, newTargetIndex)
  }
}

function handleDragStart(event) {
  const index = event?.oldDraggableIndex ?? event?.oldIndex
  workingFormStore.beginExistingFieldDrag(event?.data?.id ?? currentFields.value[index]?.id, 'preview')
}

watch([() => workingFormStore.repeaterMoveNotice, currentFields], ([notice]) => {
  if (!allowDragging.value || !notice?.focusPending || notice.kind !== 'undone' || notice.origin !== 'preview'
    || workingFormStore.showEditFieldSidebar) return
  nextTick(() => {
    if (notice !== workingFormStore.repeaterMoveNotice || !notice.focusPending) return
    const field = Array.from(formRoot.value?.querySelectorAll('[data-field-id]') || [])
      .find(element => element.dataset.fieldId === notice.fieldId)
    const control = field?.querySelector('input:not([type="hidden"]):not(:disabled), select:not(:disabled), textarea:not(:disabled), [role="combobox"]')
      || field?.querySelector('button:not(:disabled), [tabindex]')
    control?.focus({ preventScroll: true })
    if (field?.contains(field.ownerDocument.activeElement)) notice.focusPending = false
    field?.scrollIntoView({ block: 'nearest', behavior: 'auto' })
  })
}, { flush: 'post', immediate: true })

const isProcessing = computed(() => Boolean(props.formManager.state.isProcessing || props.formManager.state.isUploading))

// Renderer-level gates
const isSubmitted = computed(() => !!props.formManager?.state.isSubmitted)
const shouldDisplayForm = computed(() => {
  const showAdminControls = !!props.formManager?.strategy?.value?.admin?.showAdminControls
  return (!isSubmitted.value && !form.value?.is_closed && !form.value?.max_number_of_submissions_reached && !form.value?.temporarily_unavailable && !slots.password) || showAdminControls
})
const submittedData = computed(() => props.formManager?.form?.data?.() ?? null)

/*
 * How wide a `centered` form is allowed to get.
 *
 * These are container queries, and the container is the <form> itself, so the
 * same classes serve the public page (container = viewport) and the editor
 * preview (container = the preview pane) without either needing a special
 * case. The preview used to take a flat `max-w-lg`, which pinned the form to
 * 512px inside a pane that is routinely 720px wide and made every form look
 * like it had been designed for a phone.
 *
 * The steps only ever go up. The previous public-page rule was
 * `@3xl:w-3/5 @5xl:w-1/2 @3xl:max-w-2xl`, and the percentages crossed: at a
 * 900px viewport a form was 540px, and at 1024px — a *wider* screen — it fell
 * to 512px, because 50% of 1024 is less than 60% of 900. Fixed max-widths
 * cannot do that.
 *
 * `@2xl` (672px) is chosen so the first cap engages exactly where the form
 * stops filling its container, rather than snapping inwards: at that container
 * width `w-full` minus the 16px gutters is already 640px, so `max-w-2xl` only
 * starts binding once there is room to spare. 768px is the ceiling — past that
 * a single column of inputs reads as a stretched band rather than a form.
 */
const CENTERED_WIDTH_CLASSES = '@2xl:max-w-2xl @5xl:max-w-3xl'

const coverMedia = computed(() => coverMediaImage(form.value))

const coverBandHeightClass = computed(() => coverHeightClass(form.value?.cover_settings))
const logoHeightClass = computed(() => logoSizeClass(form.value?.logo_settings))
const logoAlignmentClass = computed(() => logoAlignClass(form.value?.logo_settings, 'narrow'))

// Present only inside the form editor's preview — see `FormEditorPreview.vue`.
// The public form never provides this, so it renders no editor affordance.
const brandingEdit = inject('formy:editor:brandingEdit', null)

// Hide logo/cover in READ_ONLY and EDIT modes
const showBrandingMedia = computed(() => {
  const mode = props.formManager?.mode?.value
  if (mode === FormMode.READ_ONLY || mode === FormMode.EDIT) return false
  return !!(form.value && (form.value.logo_picture || form.value.cover_picture))
})

// ponytail: container-query (@xl) breakpoints, not viewport (sm), so columns
// track the actual content width from the enclosing @container rather than the
// window. A narrow container — the phone preview, a small embed — stacks
// fields full-width instead of cramming 3-across and overlapping, and a wide
// one shares rows. Because the desktop editor preview is now sized by the same
// CENTERED_WIDTH_CLASSES as the public page, it lays fields out exactly the
// way the respondent will see them; it used to be pinned under @xl (576px) and
// stacked everything, so a two-column row only revealed itself after publish.
//
// `nf-row-field` marks a field that can share a row with another, so its label
// can reserve a second line and keep the inputs on one line. See the
// "Side-by-side field alignment" rule in css/app.css.
const getFieldWidthClasses = (width) => {
  if (!width || width === 'full') return 'col-span-full'
  else if (width === '1/2') {
    return 'nf-row-field @xl:col-span-6 col-span-full'
  } else if (width === '1/3') {
    return 'nf-row-field @xl:col-span-4 col-span-full'
  } else if (width === '2/3') {
    return 'nf-row-field @xl:col-span-8 col-span-full'
  } else if (width === '1/4') {
    return 'nf-row-field @xl:col-span-3 col-span-full'
  } else if (width === '3/4') {
    return 'nf-row-field @xl:col-span-9 col-span-full'
  }
  return 'col-span-full'
}

// Branding display control comes from strategy; default to true
const showBranding = computed(() => props.formManager?.strategy?.value?.display?.showBranding ?? true)

// Formy: elevate live forms with a card surface (background, hairline ring,
// soft shadow, generous padding). The card radius tracks the form's own
// `border_radius` setting. Skipped entirely when the form opts into a
// transparent background so embeds and custom page backgrounds still show
// through untouched.
//
// On a page background (OpenCompleteForm) the card is what keeps every
// question legible, so its edge firms up when the background is nearly white.
const pageBackground = inject('formPageBackground', null)
const formSurfaceClass = computed(() => {
  if (form.value?.transparent_background) return ''
  const radius = { none: 'rounded-none', small: 'rounded-2xl', full: 'rounded-3xl' }[form.value?.border_radius] || 'rounded-2xl'
  return [
    'p-6 sm:p-8',
    radius,
    'bg-white dark:bg-notion-dark-light',
    `ring-1 ${pageBackgroundCardRing(pageBackground?.value)} dark:ring-white/10`,
    'shadow-lg dark:shadow-none'
  ]
})

// A logo drawn straight onto a dark page background sits on a light plate, so
// a dark logo stays legible. Dark mode keeps its own dark page, as without a
// background, and a logo on a cover is the cover's business.
const logoOnPlate = computed(() => !form.value?.cover_picture && pageBackgroundTone(pageBackground?.value) === 'dark')

// The notices above the card stay legible on a page background too.
const noticesSurfaceClass = computed(() => pageBackgroundNoticeSurface(pageBackground?.value))
// A resume link's notice the server holds until the browser knows of a link
// (OpenCompleteForm): the ground around it is held with it.
const resumeNoticeHeld = inject('formy:resume-notice-held', false)
</script>

<style lang='scss' scoped>
.ghost-item {
  border-radius: var(--radius-md);
  background: var(--color-brand-100);

  :where(.dark) & {
    background: var(--color-brand-900);
  }
}
</style>
