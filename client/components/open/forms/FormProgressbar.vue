<template>
  <div v-if="showProgressBar" :class="wrapperClasses">
    <!--
      The percentage exists in `formProgress` and was, until now, rendered
      only as a width — so someone who cannot see the bar had no way to ask
      how far through the form they are.

      `aria-valuetext` carries the count rather than the percentage, because
      the two modes are measuring different things and neither is usefully a
      percentage. Focused mode paginates, so the useful fact is which question
      of how many. Classic mode fills a single page, so the useful fact is how
      many required questions are still unanswered — that is what stands
      between the respondent and a successful submit. "40%" answers neither.

      Deliberately not a live region. Focused mode already announces each step
      change through the live region in `OpenFormFocused`, and classic mode
      would fire on every keystroke-completed field. This makes progress
      *queryable* at any moment, which is the gap; announcing it is either
      already handled or actively unwanted.
    -->
    <div
      class="w-full bg-neutral-200 dark:bg-neutral-600 relative overflow-hidden"
      :class="barContainerClasses"
      role="progressbar"
      :aria-label="t('forms.progress.label')"
      aria-valuemin="0"
      aria-valuemax="100"
      :aria-valuenow="formProgress"
      :aria-valuetext="progressText"
    >
      <div
        class="h-full transition-all duration-300"
        :class="[barFillClasses, { 'w-0': formProgress === 0 }]"
        :style="{ width: formProgress + '%', background: config?.color }"
      />
    </div>
  </div>
</template>

<script setup>
import { useIsIframe } from '~/composables/useIsIframe'
import { isFieldAnswered } from '~/lib/forms/answered.js'
import { countableRequiredFields, focusedQuestionPositionFor, routePageIndexes } from '~/lib/forms/progress.js'

const { t } = useI18n()

const props = defineProps({
  formManager: {
    type: Object,
    required: true
  }
})

const config = computed(() => props.formManager?.config.value)
const form = computed(() => props.formManager?.form)
const structure = props.formManager.structure
const state = computed(() => props.formManager?.state)

const showProgressBar = computed(() => {
  if (!config.value?.show_progress_bar) return false
  // Formy: in classic (single-page) mode the bar reflects completed required
  // fields; a form with zero required fields would sit permanently at 100%,
  // which reads as broken. Hide it in that degenerate case. Focused mode
  // paginates instead, so it always conveys real progress.
  //
  // This has to ask the same question the fraction asks. Counting the authored
  // `required` flag here while the fraction counts the ones logic actually
  // left standing brings the degenerate case straight back: hide the only
  // required field with a rule and the bar appears, full, reading "0 מתוך 0"
  // before the respondent has typed anything.
  if (config.value?.presentation_style !== 'focused') {
    if (requiredFields.value.length === 0) return false
  }
  return true
})

const isIframe = useIsIframe()
const isFocusedMode = computed(() => config.value?.presentation_style === 'focused')
const isSubmitted = computed(() => props.formManager?.state?.isSubmitted ?? false)

// Wrapper classes - different positioning for iframe vs standalone
const wrapperClasses = computed(() => {
  return isIframe.value 
    ? 'mb-4 p-2' 
    : 'fixed top-0 start-0 end-0 z-50'
})

// Bar container classes - border/rounded for iframe, height varies by mode
const barContainerClasses = computed(() => {
  const heightClass = isIframe.value
    ? (isFocusedMode.value ? 'h-1' : 'h-1')
    : (isFocusedMode.value ? 'h-1' : 'h-[0.2rem]')
  
  const borderClass = isIframe.value ? 'border rounded-full' : ''
  
  return [heightClass, borderClass].filter(Boolean).join(' ')
})

// Bar fill classes - rounded for iframe
const barFillClasses = computed(() => {
  return isIframe.value ? 'rounded-e-full' : ''
})

const formProgress = computed(() => {
  if (isFocusedMode.value) {
    // Focused mode: progress based on current page / total pages
    const currentPage = state.value?.currentPage ?? 0
    const totalPages = totalSteps.value
    
    if (totalPages === 0 || totalPages === 1) return 100
    
    // Show 100% after form submission (thank you page)
    if (isSubmitted.value) return 100
    
    // Progress shows how many pages have been completed (current page / total pages)
    // First page (0) = 0/n = 0%, last page (n-1) = (n-1)/n, after submit = n/n = 100%
    const progress = (currentPage / totalPages) * 100
    return Math.round(progress)
  } else {
    // Classic mode: progress based on completed required fields
    if (requiredFields.value.length === 0) {
      return 100
    }

    const progress = (answeredRequiredCount.value / requiredFields.value.length) * 100
    return Math.round(progress)
  }
})

/**
 * The questions the respondent still has to answer — as the form resolves them
 * right now, not as the author typed them.
 *
 * Reading the authored `required` flag counted fields logic had hidden, so a
 * form that hid one required question behind a rule could never reach 100%:
 * the respondent filled in everything they could see, the bar said 4 of 5, and
 * nothing on screen accounted for the fifth. It counted a field logic had made
 * optional, and missed one logic had made required, for the same reason.
 *
 * The resolved state is also exactly the predicate the submit path enforces, so
 * the bar reaching 100% and the form accepting the submission are now the same
 * question. A field hidden by a rule leaves both sides of the fraction, so the
 * bar stays meaningful rather than jumping. So does one on a page a
 * `skip-to-page` branch jumps over: the respondent is never shown it and the
 * server does not enforce it, and counting it held the bar below 100% on a
 * finished form.
 */
const requiredFields = computed(() => {
  const route = routePageIndexes(structure?.value)
  return countableRequiredFields(
    config.value?.properties,
    props.formManager?.fieldState?.statesById?.value,
    route ? (_field, index) => route.has(structure.value.getPageForField(index)) : null,
  )
})

// Lazily evaluated, so it never runs in focused mode — nothing there reads it.
const answeredRequiredCount = computed(() => {
  const currentFormData = form.value.data() || {}
  return requiredFields.value.filter(
    field => field && isFieldAnswered(field, currentFormData[field.id])
  ).length
})

const totalSteps = computed(() => structure?.value?.pageCount?.value ?? 1)

// Counts questions, not screens: a cover or heading block gets a screen of its
// own in focused mode but is not "שאלה 1". The thank-you page is not a step you
// can be on, so a submitted form reads as finished.
const questionPosition = computed(() => focusedQuestionPositionFor(
  structure?.value,
  state.value?.currentPage ?? 0,
  isSubmitted.value,
))

const progressText = computed(() => {
  if (isFocusedMode.value) {
    // Same sentence the step live-region uses, so hearing it announced and then
    // querying the bar do not give two different accounts of the same position.
    // On a screen that asks nothing, no count: the percentage stands alone.
    if (!questionPosition.value) return null
    return t('forms.focused_step_announcement', questionPosition.value)
  }

  return t('forms.progress.required_answered', {
    completed: answeredRequiredCount.value,
    total: requiredFields.value.length,
  })
})
</script> 