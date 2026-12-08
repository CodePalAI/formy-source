<template>
  <form ref="formElement" v-if="form" method="dialog" @submit.prevent="" class="@container w-full relative overflow-hidden flex flex-col min-h-full" :class="{ 'has-logo': form.logo_picture }" :data-keeps-answers="keepsAnswers ? '' : undefined">
    <!-- `method="dialog"`: an early Enter must not GET the page with the answers in its URL (see OpenForm.vue). -->
    <!--
      Fixed fullscreen background from form cover. The media itself never takes
      pointer events; in the editor the reposition overlay is a sibling pinned
      at `z-0`, so every question, button and the card surface above it (z-10 /
      z-20) still receives its own clicks and only the exposed background is
      draggable.
    -->
    <div v-if="form.cover_picture" class="absolute inset-0 z-0 pointer-events-none">
      <div class="absolute inset-0">
        <BlockMediaLayout :image="coverMedia" :fallback-height="null" :alt="$t('forms.cover_image_alt')" />
      </div>
      <CoverRepositionOverlay v-if="brandingEdit" :image="coverMedia" :editor="brandingEdit" />
    </div>

    <!-- Reserve header space so short or zoomed layouts cannot put questions under the logo. -->
    <div v-if="form.logo_picture" class="relative mt-10 mb-4 w-fit shrink-0 z-20 max-w-[min(15rem,calc(100%-5rem))]" :class="logoAlignmentClass">
      <img :src="form.logo_picture" :alt="form.seo_meta?.site_name ? $t('forms.logo_alt_named', { name: form.seo_meta.site_name }) : $t('forms.logo_alt')" class="w-auto max-w-full object-contain" :class="logoHeightClass">
    </div>

    <!-- Progressbar -->
    <FormProgressbar :form-manager="formManager" />

    <!-- A word that does not replace the question, such as a payment this device left unfinished. -->
    <div
      v-if="$slots.notices && !props.formManager?.state.isSubmitted && !($slots.password && form?.is_password_protected)"
      class="relative z-20 mx-auto w-full max-w-2xl px-6 pt-4"
      :class="{ 'formy-resume-held': resumeNoticeHeld }"
    >
      <div :class="noticesSurfaceClass">
        <slot name="notices" />
      </div>
    </div>

    <!-- Announce slide changes: the sliding transition is a purely visual cue,
         so assistive tech gets no signal that the question changed. -->
    <p
      class="sr-only"
      aria-live="polite"
      aria-atomic="true"
    >{{ stepAnnouncement }}</p>

    <!-- Slide: question vertically centered, next/submit button slides with it -->
    <!--
      The four branches below are mutually exclusive, in order: password,
      alerts, after-submit, then the question itself.

      That running commentary used to sit between the branches, one line above
      each `v-if` / `v-else-if`. In a dev build Vue keeps template comments as
      real comment vnodes, and here they landed as extra children of
      SlidingTransition's slot — so the server sent three nodes the client vdom
      did not have and every focused-mode form logged "Hydration children
      mismatch", which makes Vue discard the server markup for that subtree and
      re-render it. Keep branch documentation out of this slot; a comment here
      is markup.
    -->
    <SlidingTransition 
      direction="vertical"
      :step="currentIndex"
      :auto-height="false"
      class="grow min-h-0 flex"
      :speed="500"
    >
      <template v-if="$slots.password && form?.is_password_protected" key="password">
        <div key="pwd" class="w-full flex items-center px-6 grow min-h-0 z-10">
          <div class="w-full max-w-xl mx-auto p-4">
            <slot name="password" />
          </div>
        </div>
      </template>
      <template v-else-if="$slots.alerts" key="alerts">
        <div key="alerts" class="w-full flex items-center px-6 grow min-h-0 z-10">
          <div class="w-full max-w-2xl mx-auto p-4">
            <div :class="formSurfaceClass" data-testid="focused-alerts-surface">
              <slot name="alerts" />
            </div>
          </div>
        </div>
      </template>
      <template v-else-if="props.formManager?.state.isSubmitted && $slots['after-submit']" key="submitted">
        <div key="submitted" class="w-full flex items-center px-6 grow min-h-0 z-10">
          <div class="w-full max-w-2xl mx-auto p-4">
            <slot name="after-submit" :submittedData="props.formManager?.form?.data?.()" />
          </div>
        </div>
      </template>
      <component v-else :is="currentLayoutComponent" v-bind="currentLayoutProps" :key="currentIndex">
        <!-- Formy: card surface (see OpenForm.vue). Slightly translucent with a
             backdrop blur so it reads well over full-screen cover imagery.
             Skipped when the form opts into a transparent background. -->
        <div :class="formSurfaceClass">
        <div class="relative">
          <BlockRenderer :block="currentBlock" :form-manager="formManager" @input-filled="onInputFilled" />
        </div>
        <!-- A failed submit, kept in the page until the next attempt. In this
             layout the question fills the screen, so anything that floats over
             the bottom of the viewport lands under the on-screen keyboard. -->
        <div
          v-if="submissionError && !props.formManager?.state.isSubmitted"
          data-submission-error
          role="alert"
          class="mt-3 flex max-w-lg items-start gap-2.5 rounded-xl border border-red-200 bg-red-50/80 px-3.5 py-3 text-start dark:border-red-900/70 dark:bg-red-950/40"
        >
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
        <div v-if="isLast && $slots['before-submit'] && !props.formManager?.state.isSubmitted" class="mt-2 w-full">
          <slot name="before-submit" />
        </div>
        <div v-if="!props.formManager?.state.isSubmitted" class="mt-2 flex gap-2" :class="[getFieldAlignClasses(currentBlock), {'flex-col justify-normal! items-center': isLast &&form.use_captcha}]">
          <slot name="submit-btn" v-if="isLast" :loading="isProcessing">
            <OpenFormCaptchaBlock v-if="form.use_captcha" :form-manager="formManager" />
            <open-form-button 
              native-type="button" 
              :form="form" 
              class="mt-0.5 px-6" 
              :loading="isProcessing" 
              @click.prevent.stop="handleSubmitClick"
            >
              {{ paymentSubmitLabel || form.submit_button_text || $t('forms.buttons.submit') }}
            </open-form-button>
          </slot>
          <open-form-button v-else native-type="button" :form="form" class="mt-0.5 px-6" :loading="isProcessing" @click.stop="handleNextClick">
            {{ form?.translations?.focused_next_button_text || $t('forms.buttons.next') }}
          </open-form-button>
        </div>
        <div v-if="hasPaymentBlock" class="mt-2">
          <p class="text-xs text-neutral-400 dark:text-neutral-500 max-w-md">
            {{ $t('forms.payment.payment_disclaimer') }}
          </p>
        </div>
        <!-- "שמירה והמשך אחר כך": quieter than the button above, never beside it. -->
        <SaveForLaterAction
          v-if="offersSaveForLater && !props.formManager?.state.isSubmitted"
          :form-manager="formManager"
          :align="saveForLaterAlign"
          class="mt-3"
        />
        </div>
      </component>
    </SlidingTransition>

    <!-- Cleanings slot -->
    <div class="fixed bottom-4 start-4 max-w-full z-10" v-if="$slots.cleanings">
      <div class="max-w-lg">
        <slot name="cleanings" />
      </div>
    </div>

    <!-- Bottom controls: safety footer, arrows and branding. Pin to end side
         (left under RTL). -->
    <div class="fixed bottom-8 end-8 z-10 flex flex-col items-end gap-2">
      <!-- Safety/policy links: shown on every presented form, independent of the
           Pro `no_branding` setting (which only removes the marketing button). -->
      <FormBrandingFooter
        v-if="showBranding"
        :form="form"
        :show-marketing="false"
        floating
      />
      <div
        class="flex gap-2"
        role="group"
        :aria-label="$t('forms.focused_controls_aria')"
      >
        <!-- Focused nav arrows with fade transition -->
        <Transition name="fade" mode="out-in">
          <div v-if="shouldShowArrows && showArrowsOnCurrentPage" class="flex gap-3">
            <!--
              These two are the whole interaction in the focused layout -- there
              is nothing else to press, once per question. They rendered 32x32
              with an 8px gap at 360px, so a thumb aiming at "next" could land
              on "previous" and lose the respondent's place. Sized to the 44px
              both Apple and Android ask for, and pulled further apart.

              Chevrons stay up/down rather than left/right on purpose: in an RTL
              form a horizontal arrow means the opposite of what it looks like.
            -->
            <UButton color="form" square variant="solid" class="min-h-11 min-w-11 justify-center" icon="i-heroicons-chevron-up-20-solid" :aria-label="$t('forms.focused_previous_aria')" :disabled="!canGoPrev || isProcessing" @click="goPrev" />
            <UButton color="form" square variant="solid" class="min-h-11 min-w-11 justify-center" icon="i-heroicons-chevron-down-20-solid" :aria-label="$t('forms.focused_next_aria')" :disabled="isLast || isProcessing" @click="goNext" />
          </div>
        </Transition>
        <!-- Branding button (marketing). Hidden once sent: the thank-you
             screen carries the invitation (FormMadeWithInvite). -->
        <PoweredBy
          v-if="!form.no_branding && showBranding && !props.formManager?.state.isSubmitted"
          :color="form.color"
          :form="form"
        />
      </div>
    </div>
  </form>
</template>

<script setup>
import BlockRenderer from './BlockRenderer.vue'
import BlockMediaLayout from './components/BlockMediaLayout.vue'
import CoverRepositionOverlay from './components/media/CoverRepositionOverlay.vue'
import SideMediaSplit from './components/layouts/SideMediaSplit.vue'
import SideMediaSmall from './components/layouts/SideMediaSmall.vue'
import CenteredStep from './components/layouts/CenteredStep.vue'
import FormProgressbar from './FormProgressbar.vue'
import OpenFormButton from './OpenFormButton.vue'
import SlidingTransition from '../../global/transitions/SlidingTransition.vue'
import OpenFormCaptchaBlock from '~/components/open/forms/OpenFormCaptchaBlock.vue'
import { FormMode } from '~/lib/forms/FormModeStrategy.js'
import { useFormImagePreloader } from '~/composables/forms/useFormImagePreloader.js'
import PoweredBy from '~/components/pages/forms/show/PoweredBy.vue'
import FormBrandingFooter from '~/components/pages/forms/show/FormBrandingFooter.vue'
import { shouldAutoAdvanceFocusedField } from '~/lib/forms/focused-auto-next.js'
import { coverMediaImage, logoAlignClass, logoSizeClass } from '~/lib/forms/branding.js'
import { pageBackgroundCardRing, pageBackgroundNoticeSurface } from '~/lib/forms/page-background.js'
import { usePaymentSubmitLabel } from '~/lib/forms/payments/payment-submit-label.js'
import { focusedQuestionPositionFor } from '~/lib/forms/progress.js'
import { saveForLaterMode } from '~/lib/forms/save-for-later.js'

// "שמירה והמשך אחר כך": fetched only by a form that offers it, as in
// OpenForm.vue.
const SaveForLaterAction = defineAsyncComponent(() => import('./save-for-later/SaveForLaterAction.vue'))

const props = defineProps({
  formManager: { type: Object, required: true },
  scrollPage: { type: Boolean, default: true },
  // Set by OpenCompleteForm when a submit fails for a reason that is not
  // field validation; field errors already show on the field itself.
  submissionError: { type: String, default: null },
  submissionErrorAction: { type: String, default: null },
})

const emit = defineEmits(['submit', 'submission-error-action'])

const { t } = useI18n()

const form = computed(() => props.formManager.config.value)
// See OpenForm.vue: lets the chunk recovery keep typing on a form that keeps drafts.
const keepsAnswers = computed(() => props.formManager.mode?.value === FormMode.LIVE && form.value?.auto_save === true)
const structure = props.formManager.structure
const state = computed(() => props.formManager.state)
const isTemplateMode = computed(() => props.formManager?.mode?.value === FormMode.TEMPLATE)
const offersSaveForLater = computed(() => saveForLaterMode(form.value, props.formManager.mode?.value) !== null)

const currentIndex = computed(() => state.value.currentPage)
const currentFields = computed(() => structure?.value?.getPageFields
  ? structure.value.getPageFields(currentIndex.value)
  : [])
const currentBlock = computed(() => currentFields.value?.[0] || null)
const currentMedia = computed(() => currentBlock.value?.image || null)

const questionPosition = computed(() => focusedQuestionPositionFor(structure?.value, currentIndex.value))
// A cover or heading screen is not a question, so it announces no count.
const stepAnnouncement = computed(() => questionPosition.value
  ? t('forms.focused_step_announcement', questionPosition.value)
  : '')

const isLast = computed(() => structure?.value?.isLastPage?.value ?? false)
const isProcessing = computed(() => Boolean(props.formManager.state.isProcessing || props.formManager.state.isUploading))
const hasPaymentBlock = computed(() => structure.value?.currentPageHasPaymentBlock?.value ?? false)
const paymentSubmitLabel = usePaymentSubmitLabel(props.formManager, t)

// Reserved for future gating if focused renderer wants to branch
// const isSubmitted = computed(() => !!props.formManager?.state.isSubmitted)
// const isPasswordProtected = computed(() => !!form.value?.is_password_protected)

const layoutName = computed(() => currentMedia.value?.layout || null)

// Lookup table for layout -> component + props
const layoutConfig = {
  'left-split': {
    component: SideMediaSplit,
    props: () => ({ image: currentMedia.value, side: 'left' })
  },
  'right-split': {
    component: SideMediaSplit,
    props: () => ({ image: currentMedia.value, side: 'right' })
  },
  'left-small': {
    component: SideMediaSmall,
    props: () => ({ image: currentMedia.value, side: 'left', borderRadius: borderRadius.value })
  },
  'right-small': {
    component: SideMediaSmall,
    props: () => ({ image: currentMedia.value, side: 'right', borderRadius: borderRadius.value })
  },
  'background': {
    component: CenteredStep,
    props: () => ({ background: currentMedia.value })
  }
}

// Single dynamic component + props for active layout
const currentLayoutComponent = computed(() => layoutConfig[layoutName.value]?.component || CenteredStep)
const currentLayoutProps = computed(() => layoutConfig[layoutName.value]?.props() || { background: null })
const autoNextEnabled = useFeatureFlag('upstream_v2.auto_next', false)

const handleNextClick = () => {
  props.formManager.nextPage().then((moved) => {
    if (moved) scrollToTopOnPageChange()
  })
}

const scrollToTopOnPageChange = () => {
  if (import.meta.client && props.scrollPage && !isTemplateMode.value) window.scrollTo({ top: 0, behavior: 'smooth' })
}

const onInputFilled = () => {
  if (!shouldAutoAdvanceFocusedField({
    featureEnabled: autoNextEnabled,
    fieldType: currentBlock.value?.type,
    autoNext: form.value?.settings?.auto_next,
    offersRemember: !!currentBlock.value && !!props.formManager?.rememberedFields?.canOffer(currentBlock.value),
  })) {
    return
  }

  // On last page, submit the form instead of advancing
  if (isLast.value) {
    // Don't submit if already processing
    if (isProcessing.value) {
      return
    }
    emit('submit')
    return
  }
  
  // On non-last pages, advance to next page
  pendingAutoAdvance.value = true
  handleNextClick()
}

const coverMedia = computed(() => coverMediaImage(form.value))

const logoHeightClass = computed(() => logoSizeClass(form.value?.logo_settings))
const logoAlignmentClass = computed(() => logoAlignClass(form.value?.logo_settings, 'wide'))

// Present only inside the form editor's preview — see `FormEditorPreview.vue`.
const brandingEdit = inject('formy:editor:brandingEdit', null)

const borderRadius = computed(() => form.value?.border_radius || 'small')

// Formy: match the classic renderer's card surface so focused (one-question)
// forms feel just as polished. Skipped when the form opts into a transparent
// background. Radius tracks the form's own `border_radius` setting. Slightly
// translucent + blurred so it reads over full-screen cover imagery. The
// notices that replace the questions (closed, full, unavailable) sit on it
// too: their own amber wash is a tenth opaque, and over a cover photo the
// text is lost, where in the classic layout they are already inside the card.
//
// Without a cover, the page background (OpenCompleteForm) stands in for it.
const pageBackground = inject('formPageBackground', null)
const formSurfaceClass = computed(() => {
  if (form.value?.transparent_background) return ''
  const radius = { none: 'rounded-none', small: 'rounded-2xl', full: 'rounded-3xl' }[form.value?.border_radius] || 'rounded-2xl'
  return [
    'p-6 sm:p-8',
    radius,
    'bg-white/95 dark:bg-notion-dark-light/95 backdrop-blur-sm',
    `ring-1 ${pageBackgroundCardRing(pageBackground?.value)} dark:ring-white/10`,
    'shadow-lg dark:shadow-none'
  ]
})

// The notices above the question (a draft a link reopened, a payment left
// unfinished) are translucent too, so over a cover or a page background they
// get the same ground.
const noticesSurfaceClass = computed(() => (form.value?.transparent_background
  ? ''
  : pageBackgroundNoticeSurface(pageBackground?.value, { cover: Boolean(form.value?.cover_picture) })))
// A resume link's notice the server holds until the browser knows of a link
// (OpenCompleteForm): the ground around it is held with it.
const resumeNoticeHeld = inject('formy:resume-notice-held', false)

// Preload images used by the form (cover/logo/blocks)
useFormImagePreloader(form, state)

// Auto-focus the input field after page transition
const formElement = ref(null)
// Auto-advance is a navigation the respondent never asked for, so focus has to
// follow the slide even when `auto_focus` is off — otherwise the focus ring is
// left on the control of a slide that has just been transitioned away, and
// keyboard/screen-reader users are stranded on hidden content.
const pendingAutoAdvance = ref(false)
const focusCurrentInput = (force = false) => {
  if (import.meta.server || isTemplateMode.value) return
  if (!force && !form.value?.auto_focus) return
  
  nextTick(() => {
    // Wait for transition to complete (500ms as defined in SlidingTransition)
    setTimeout(() => {
      // Find the first visible focusable input element in the current form
      if (!formElement.value) return
      
      const focusableSelectors = [
        'input:not([type="hidden"]):not([disabled])',
        'textarea:not([disabled])',
        'select:not([disabled])',
        'button[aria-haspopup="listbox"]:not([disabled])', // VSelect dropdown trigger
        '[contenteditable="true"]',
        'button[role="radio"]:not([disabled])',
        'button[role="checkbox"]:not([disabled])',
        '[role="listbox"][tabindex="0"]' // FocusedSelectorInput container
      ]
      
      const focusableElements = formElement.value.querySelectorAll(focusableSelectors.join(', '))
      
      // Find the first truly visible focusable element
      let firstVisible = null
      for (const element of focusableElements) {
        // Skip if element has hidden attribute
        if (element.hasAttribute('hidden')) continue
        
        // Skip if element has aria-hidden="true"
        if (element.getAttribute('aria-hidden') === 'true') continue
        
        // Check visibility: element is visible if it has layout (offsetParent) or client rects
        if (element.offsetParent !== null || element.getClientRects().length > 0) {
          firstVisible = element
          break
        }
      }
      
      if (firstVisible && typeof firstVisible.focus === 'function') {
        firstVisible.focus({ preventScroll: true })
      }
    }, 550) // Slightly longer than transition speed to ensure it's complete
  })
}

// Watch for page changes and auto-focus (only if auto_focus is enabled, or the
// move was an auto-advance the respondent did not trigger themselves)
watch(currentIndex, () => {
  if (pendingAutoAdvance.value) {
    pendingAutoAdvance.value = false
    focusCurrentInput(true)
  } else if (form.value?.auto_focus) {
    focusCurrentInput()
  }
})

// Focus on initial mount (only if auto_focus is enabled)
onMounted(() => {
  if (form.value?.auto_focus) {
    focusCurrentInput()
  }
})

// Slots/utilities
const slots = useSlots()

// Branding gating from strategy; defaults to true when not present
const showBranding = computed(() => props.formManager?.strategy?.value?.display?.showBranding ?? true)

// Focused arrows logic and gating
const showArrowsSetting = computed(() => (form.value?.settings?.navigation_arrows !== false))
const canGoPrev = computed(() => state.value.currentPage > 0)
const hasExclusiveView = computed(() => (
  !!(form.value?.is_password_protected && slots.password) ||
  !!slots.alerts ||
  (!!props.formManager?.state.isSubmitted && !!slots['after-submit'])
))
const shouldShowArrows = computed(() => showArrowsSetting.value && !hasExclusiveView.value)
const showArrowsOnCurrentPage = computed(() => {
  // Don't show arrows on first page (page 0) - only show when there are multiple pages and we're not on the first
  return state.value.currentPage > 0 || !isLast.value
})
const goPrev = () => { 
  if (canGoPrev.value && props.formManager?.previousPage) {
    try {
      const result = props.formManager.previousPage()
      if (result && typeof result.then === 'function') {
        result.then(() => {
          // Navigation successful
        }).catch(error => {
          console.warn('Error in previousPage:', error)
        }).finally(() => {
          scrollToTopOnPageChange()
        })
      } else {
        // Synchronous result, scroll immediately
        scrollToTopOnPageChange()
      }
    } catch (error) {
      console.warn('Error calling previousPage:', error)
      scrollToTopOnPageChange()
    }
  }
}
const handleSubmitClick = (event) => {
  // Prevent form submission if button is disabled/processing
  if (isProcessing.value) {
    event?.preventDefault()
    return
  }
  
  emit('submit')
}

const goNext = () => { if (!isLast.value) handleNextClick() }

// The save-for-later action lines up with the question's own buttons.
const saveForLaterAlign = computed(() => ({ right: 'end', center: 'center' }[currentBlock.value?.align] ?? 'start'))

// If block is text block, or any other block that has an align property, use the align property to determine the justify class
function getFieldAlignClasses(field) {
  if (!field?.align || field.align === 'left') return 'justify-start'
  else if (field.align === 'right') return 'justify-end'
  else if (field.align === 'center') return 'justify-center'
  else return 'justify-start'
}
</script>

<style scoped>
form {
  --form-focused-content-height: var(--form-focused-step-height, 100svh);
}

form.has-logo {
  /* Header: 2.5rem top margin + 5rem logo + 1rem gap. Keep usable content
     space even when zoom or a short window leaves less than that available. */
  --form-focused-content-height: max(12rem, calc(var(--form-focused-step-height, 100svh) - 8.5rem));
}
</style>
