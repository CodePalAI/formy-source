import { reactive, computed, ref, toValue, onBeforeUnmount, shallowRef, watch } from 'vue'
import { useForm } from '~/composables/useForm.js' // Assuming useForm handles vForm setup
import { FormMode, createFormModeStrategy } from '../FormModeStrategy'
import { useFormStructure } from './useFormStructure'
import { useFocusedStructure } from './useFocusedStructure'
import { useFormInitialization } from './useFormInitialization'
import { useFormValidation } from './useFormValidation'
import { useFormSubmission } from './useFormSubmission'
import { useFormPayment } from './useFormPayment'
import { useFormTimer } from './useFormTimer'
import { usePendingSubmission } from '~/lib/forms/composables/usePendingSubmission.js'
import { useRememberedFields } from './useRememberedFields.js'
import { usePartialSubmission } from '~/composables/forms/usePartialSubmission.js'
import { useSaveForLater } from './useSaveForLater.js'
import { useIsIframe } from '~/composables/useIsIframe'
import { useAmplitude } from '~/composables/useAmplitude'
import { useConfetti } from '~/composables/useConfetti'
import cloneDeep from '~/lib/cloneDeep.js'
import { useFieldState } from './useFieldState'
import { resolveLiveComputedValues } from '~/lib/forms/computed/timeDifference.js'
import { resolveLogicValues } from '~/lib/forms/logicValues.js'
import { resolveInitialTrustedOrigin } from '~/lib/sdk/sdkBridgeMessaging'
import { sanitizeExternalUrl } from '~/lib/utils.js'
import { formPrefillSignature } from '~/lib/forms/prefill.js'
import { useSubmissionAttribution } from './useSubmissionAttribution'
import { getFormUploadState } from '../file-upload-state'
import { pruneInactiveRepeaterAnswers } from '../repeater-submission.js'
import { countedResponse, withoutLogicHiddenAnswers } from '../logic-hidden-answers.js'
import { SubmissionVersionError } from '../submission-revision.js'

// Payment failures the respondent causes and can fix on the spot: a card
// Stripe declined or could not validate, a 3-D Secure check they failed or
// abandoned, or details they have not filled in.
const RESPONDENT_PAYMENT_FAILURES = new Set([
  'card_details_required',
  'card_name_required',
  'card_email_required',
  'stripe:card_error',
  'stripe:validation_error',
  'stripe:authentication_failure',
])

/**
 * @fileoverview Main orchestrator composable for form operations.
 * Initializes and coordinates various form composables (Structure, Init, Validation, etc.)
 * based on the provided form configuration and mode.
 */

/**
 * Whether writing this value back would actually change the answer.
 *
 * Guards the write, not the comparison: assigning an equal array still
 * triggers every watcher downstream, and with a rule feeding the data its
 * conditions read, that is a loop rather than a wasted render.
 */
function isSameAnswer(current, next) {
  if (current === next) return true
  if (Array.isArray(current) && Array.isArray(next)) {
    return current.length === next.length && current.every((item, index) => item === next[index])
  }
  return false
}
export function useFormManager(initialFormConfig, initialMode = FormMode.LIVE, options = {}) {
  const { t } = useI18n()
  // --- Reactive State ---
  const config = ref(initialFormConfig) // Use ref for potentially replaceable config
  let generation = 0
  let disposed = false
  const explicitSubmissionId = shallowRef(null)
  const form = useForm() // Core vForm instance
  const uploadState = getFormUploadState(form)
  
  // Keep manager-owned refs writable. Vue prop refs are readonly; adopting
  // them directly makes public setters such as setDarkMode() write to props.
  const incomingMode = options.mode && typeof options.mode === 'object' && 'value' in options.mode
    ? options.mode
    : null
  const mode = ref(incomingMode ? toValue(incomingMode) : initialMode)
  if (incomingMode) {
    watch(incomingMode, (nextMode) => {
      mode.value = nextMode
    })
  }
  
  const strategy = computed(() => {
    const resolved = createFormModeStrategy(mode.value)
    const showHiddenFields = toValue(options.showHiddenFields)
    if (typeof showHiddenFields === 'boolean') {
      resolved.display.showHiddenFields = showHiddenFields
    }
    return resolved
  })
  
  const incomingDarkMode = options.darkMode && typeof options.darkMode === 'object' && 'value' in options.darkMode
    ? options.darkMode
    : null
  const darkMode = ref(incomingDarkMode ? Boolean(toValue(incomingDarkMode)) : Boolean(options.darkMode))
  if (incomingDarkMode) {
    watch(incomingDarkMode, (nextDarkMode) => {
      darkMode.value = Boolean(nextDarkMode)
    })
  }

  const state = reactive({
    currentPage: 0,
    // Where Back goes, as a stack of the pages actually visited.
    //
    // Tier-one skipping could be derived live from the answers, so Back simply
    // walked to the previous page with something on it. An explicit skip-to-page
    // jump cannot: nothing in the destination page records which page sent the
    // respondent there, and re-deriving it would walk back into the pages the
    // branch deliberately stepped over.
    pageHistory: [],
    isSubmitted: false,
    isProcessing: false, // Unified flag for async ops
    isUploading: uploadState.isUploading,
    // Narrower than `isProcessing`, which also covers initialization and page
    // validation. Consumers that must react to a real submit attempt (the
    // captcha, for one) cannot use the unified flag: opening a submission in a
    // modal initializes the manager, and that alone used to look like a submit.
    isSubmitting: false,
  })

  // --- Initialize services that depend on config and form data ---
  // Create a reactive reference to the form data for dependent composables to watch
  const formDataRef = computed(() => form.data())

  // Campaign attribution for this form instance (own URL + host page when
  // embedded). Declared before the submission services that consume it.
  const submissionAttribution = useSubmissionAttribution()

  // A respondent's response leaves out the answers their own path hid or
  // skipped, totals included. A mode that shows every field — an owner
  // editing a response — keeps and counts every answer, as the server does
  // for an owner's edit.
  const countsEveryAnswer = computed(() => !!strategy.value?.display?.showHiddenFields)

  // Live values for computed fields. Derived only: they feed display and
  // client-side logic, never the submitted payload (the server recomputes
  // and treats client-supplied computed values as tampering).
  const computedValues = computed(() => {
    const formConfig = config.value
    if (countsEveryAnswer.value || !formConfig?.properties?.some?.((field) => field?.type === 'computed')) {
      return resolveLiveComputedValues(formConfig, formDataRef.value)
    }
    return countedResponse(formConfig, formDataRef.value).computed
  })

  // Values a rule is currently writing into a field on the respondent's
  // behalf. Derived, then written back below: unlike a computed field, this
  // lands in a real answer the respondent can see and the form submits.
  const logicValues = computed(() => resolveLogicValues(config.value, {
    ...(formDataRef.value || {}),
    ...computedValues.value,
  }))

  // A rule's value has to reach `form` itself, not just the surfaces that read
  // it, or the field would show one thing and submit another. Writing during a
  // watcher rather than inside the computed keeps the read path free of
  // side effects; the computed settles first, so this runs once per change.
  watch(logicValues, (forced) => {
    for (const [fieldId, value] of Object.entries(forced)) {
      if (!isSameAnswer(form[fieldId], value)) form[fieldId] = value
    }
  }, { immediate: true, deep: true })

  // Form data merged with live computed values — what display surfaces
  // (mentions, read-outs) should read so a duration resolves before submit.
  const displayData = computed(() => ({ ...(formDataRef.value || {}), ...computedValues.value }))

  // The response as the server stores it, for the copies the browser keeps
  // after a submit (the success page, the embedding page, the SDK): without
  // rows of a group that no longer apply, and without answers the
  // respondent's own path hid or skipped. The payload itself stays whole —
  // the server evaluates the rules against what the respondent saw, then
  // drops the same answers.
  const submittedAnswers = () => {
    const answers = pruneInactiveRepeaterAnswers(toValue(config), form.data())
    return countsEveryAnswer.value
      ? answers
      : withoutLogicHiddenAnswers(answers, countedResponse(toValue(config), answers).excluded)
  }

  // Centralized field state (single instance per manager)
  const fieldState = useFieldState(formDataRef, computed(() => config.value), computed(() => strategy.value), computedValues, logicValues)

  // Instantiate pending submission service (handles localStorage saving)
  const pendingSubmissionService = usePendingSubmission(config, formDataRef)
  
  // Instantiate partial submission service (handles server auto-sync)
  const partialSubmissionService = usePartialSubmission(
    config,
    formDataRef,
    pendingSubmissionService,
    submissionAttribution.attribution,
  )
  const partialSyncEnabled = () => !explicitSubmissionId.value && config.value.enable_partial_submissions
    && strategy.value.submission.enablePartialSubmissions
  const currentGeneration = (expected) => !disposed && generation === expected
  watch(() => [config.value?.id, config.value?.definition_revision, mode.value], () => {
    const stopped = ++generation
    partialSubmissionService.stopSync().catch(error => {
      if (currentGeneration(stopped)) pendingSubmissionService.recordSubmissionFailure(error)
    })
  }, { flush: 'sync' })

  // --- Instantiate Other Composables (Services) ---
  const timer = useFormTimer(pendingSubmissionService)
  const rememberedFields = useRememberedFields(config, form, mode, fieldState)
  const initialization = useFormInitialization(config, form, pendingSubmissionService, rememberedFields)
  // Structure adapter (hot-swappable)
  const structure = shallowRef(null)

  function buildStructureAdapter() {
    const forceClassic = !!strategy.value?.display?.forceClassicPresentation || !!toValue(config)?.document_template
    const style = forceClassic ? 'classic' : ((toValue(config)?.presentation_style) || 'classic')
    // `displayData`, not `form`: the only thing the structure reads answers
    // for is a `skip-to-page` condition, and a skip that could not see a
    // computed field would route a respondent down the wrong branch in
    // silence, while every other rule on the form saw the value.
    return style === 'focused'
      ? useFocusedStructure(config, state, displayData, fieldState)
      : useFormStructure(config, state, displayData, fieldState)
  }

  function clampCurrentPage() {
    try {
      const totalPages = structure.value?.pageCount?.value ?? 1
      if (typeof totalPages === 'number' && totalPages >= 1) {
        if (state.currentPage >= totalPages) {
          state.currentPage = Math.max(0, totalPages - 1)
        } else if (state.currentPage < 0) {
          state.currentPage = 0
        }
        // Pages the author has since deleted must not stay on the route Back
        // replays, or the preview walks to a page that no longer exists.
        if (state.pageHistory.length > 0) {
          state.pageHistory = state.pageHistory.filter(
            (page) => page >= 0 && page < totalPages,
          )
        }
      }
    } catch { /* no-op */ }
  }

  function replaceStructure() {
    structure.value = buildStructureAdapter()
    // Clamp current page to valid range for the new structure
    clampCurrentPage()
  }

  // The editor preview keeps one manager alive while the author edits the
  // structure, so pages can disappear underneath it: deleting the only field on
  // the last page removes that page while the preview is sitting on it, which
  // left `currentPage` out of range and the preview rendering nothing, with no
  // control to get back. Upstream only clamps when the structure adapter is
  // rebuilt (init / presentation style).
  watch(() => structure.value?.pageCount?.value ?? 1, () => {
    clampCurrentPage()
  })

  const validation = useFormValidation(config, form, state, { toast: options.validationToast })
  const payment = useFormPayment(config, form)
  const submission = useFormSubmission(config, form, submissionAttribution.attribution)
  // "שמירה והמשך אחר כך": the draft on the server, and its emailed link.
  const saveForLater = useSaveForLater({
    config, form, state, structure, initialization, clampCurrentPage,
    pending: pendingSubmissionService,
    partial: partialSubmissionService,
    partialSyncEnabled,
    attribution: submissionAttribution.attribution,
    generation: () => generation,
    isCurrentGeneration: expected => currentGeneration(expected),
  })

  /**
   * Updates the form configuration when the entire form reference changes.
   * @param {Object} newConfig - The new form configuration
   * @param {Object} options - Optional initialization options
   * @returns {Promise<void>}
   */
  const updateConfig = async (newConfig, options = {}) => {
    if (!newConfig) return

    // The same form, reloaded while someone is filling it in: its author saved
    // a change, and the send that follows must carry the new revision. What
    // they already answered stays, for the questions that still exist, and so
    // does the page they are on. Their draft was saved under the old
    // revision's key, so re-initializing alone came back empty.
    const previous = toValue(config)
    const carried = mode.value === FormMode.LIVE && !state.isSubmitted && previous?.id === newConfig.id
      ? { answers: form.data(), page: state.currentPage }
      : null

    // Update the config reference
    config.value = newConfig
    
    // Reset form state
    state.isSubmitted = false
    state.currentPage = 0
    state.pageHistory = []
    
    // Reinitialize with new config. When answers are carried, the form first
    // forgets the old configuration's values: `initialize()` resets to them,
    // and a prefill only fills an empty field, so the author's new defaults
    // and hidden values would otherwise never apply.
    if (carried) form.originalData = {}
    const expected = generation + 1
    await initialize(options)
    if (carried && generation === expected) carryAnswers(carried, previous, newConfig)
  }

  /**
   * Only what the respondent could have typed comes along. Hidden fields are
   * the author's (prefills, tracking), a default the author has since changed
   * takes the new value unless the respondent changed it, and a signature
   * drawn over a document that changed must be drawn again over the new one.
   */
  function carryAnswers({ answers, page }, previousConfig, newConfig) {
    const byId = (config) => new Map((config?.properties || []).filter(field => field?.id).map(field => [field.id, field]))
    const before = byId(previousConfig)
    const after = byId(newConfig)
    const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)
    const documentChanged = !same(previousConfig?.document_template?.revision_hash, newConfig?.document_template?.revision_hash)
    for (const [fieldId, value] of Object.entries(answers || {})) {
      const field = after.get(fieldId)
      if (!field || field.hidden === true || value === undefined || value === null) continue
      if (field.type === 'signature' && documentChanged) continue
      const oldDefault = before.get(fieldId)?.prefill
      if (same(value, oldDefault) && !same(oldDefault, field.prefill)) continue
      form[fieldId] = value
    }
    state.currentPage = page
    clampCurrentPage()
  }

  /**
   * Initializes the form: loads data, resets state, starts timer.
   * @param {Object} options - Initialization options (passed to useFormInitialization).
   */
  const initialize = async (options = {}) => {
    const current = ++generation
    // A link saved for the response before belongs to that response.
    saveForLater.forget()
    await partialSubmissionService.stopSync().catch(error => pendingSubmissionService.recordSubmissionFailure(error))
    if (!currentGeneration(current)) return
    explicitSubmissionId.value = options.submissionId ?? null
    uploadState.reset()
    state.isProcessing = true
    state.isSubmitted = false
    state.isSubmitting = false
    state.currentPage = 0
    state.pageHistory = []
    // Latched: only the first initialization reads the URL, so a config swap
    // or a "submit another response" reset keeps the original campaign.
    submissionAttribution.captureIframeAttribution(options.urlParams)
    rememberedFields.load({ submissionId: options.submissionId })
    if (mode.value === FormMode.LIVE) pendingSubmissionService.beginVersion(options)
   
    const initializationPromise = initialization.initialize({
      ...options
    })

    if (options.eagerStructure) {
      replaceStructure()
      timer.reset()
      timer.start()
      state.isProcessing = false
    }

    try {
      await initializationPromise
    } catch (error) {
      if (currentGeneration(current) && mode.value === FormMode.LIVE) pendingSubmissionService.recordLoadFailure()
      throw error
    } finally {
      if (currentGeneration(current)) {
        pendingSubmissionService.finishRestore()
        state.isProcessing = false
      }
    }
    if (!currentGeneration(current)) return

    if (!options.eagerStructure) {
      timer.reset()
      timer.start()
    }

    // Ensure structure is built after initialization
    replaceStructure()
    
    // Start partial submission sync if enabled in both config and strategy
    if (import.meta.client && partialSyncEnabled()) {
      partialSubmissionService.startSync()
    }
    
    state.isProcessing = false
  }

  // React to presentation_style changes
  watch([() => toValue(config)?.presentation_style, () => !!toValue(config)?.document_template], () => {
    replaceStructure()
  })

  // React to prefill configuration changes.
  //
  // The form editor's live preview shares this manager with an already
  // initialized form, so a prefill edited after mount (e.g. toggling "prefill
  // with today's date") would otherwise never reach the previewed inputs.
  watch(
    () => formPrefillSignature(toValue(config)),
    () => {
      initialization.syncPrefillValues()
    },
  )

  /**
   * Moves to the next page that renders something.
   *
   * Pages whose every field is hidden by logic are stepped over rather than
   * shown, because "hide all the fields on this page" is the only vocabulary
   * the logic builder gives an author for "skip this page" — and taken
   * literally it handed the respondent a step containing nothing but a Next
   * button. A page break carrying an explicit `skip-to-page` rule overrides
   * that walk with the destination the author named. Returns false when there
   * is nowhere left to go.
   */
  const advanceToNextRenderedPage = () => {
    const branch = structure.value.skipTargetForPage(state.currentPage)
    const target = branch ?? structure.value.nextRenderedPage(state.currentPage + 1)
    if (target === null || target === undefined) return false

    state.pageHistory.push(state.currentPage)
    state.currentPage = target
    return true
  }

  /**
   * Navigates to the next page, handling validation and payment intent creation.
   */
  const nextPage = async () => {
    if (state.isProcessing || state.isUploading) {
      return false
    }
    // An answer still being made (a signature drawn a moment ago) is made
    // now, before the page is read.
    if (typeof options.flushAnswers === 'function') options.flushAnswers()

    // Check if we're already on the last page - if so, don't do anything (no validation, no advance)
    const isCurrentlyLastPage = structure.value.isLastPage.value
    if (isCurrentlyLastPage) {
      return false
    }

    // Derive fields and conditions up-front so we can decide if we need a loading state
    const currentPageFields = structure.value.getPageFields(state.currentPage)
    const paymentBlock = structure.value.currentPagePaymentBlock.value

    // Determine if this step requires validation via validation helper filtering
    const validatableFields = validation.filterValidatableFields(currentPageFields)
    const needsValidation = !!(strategy.value?.validation?.validateOnNextPage) && validatableFields.length > 0

    // If no validation and no payment work is needed, skip loading and just advance
    if (!needsValidation && !paymentBlock) {
      advanceToNextRenderedPage()
      return true
    }

    state.isProcessing = true

    try {
      // 1. Validate current page if needed
      if (needsValidation) {
        let failure = null
        try {
          await validation.validateCurrentPage(currentPageFields, strategy.value)
        } catch (error) {
          failure = error
        }
        // What only the page itself can tell: a signature field's stamp, say,
        // which the server checks with the final submit.
        const problems = typeof options.pageCheck === 'function'
          ? (options.pageCheck(currentPageFields) || []).filter(problem => problem?.id && problem?.message)
          : []
        if (problems.length) {
          const pageErrors = Object.fromEntries(problems.map(({ id, message }) => [id, [message]]))
          for (const [id, messages] of Object.entries(pageErrors)) form.errors.set(id, messages)
          // A connection failure keeps its own toast; otherwise one toast
          // lists everything on the page that needs fixing.
          if (!failure || failure?.data?.errors) {
            options.validationToast?.show?.({ errors: { ...(failure?.data?.errors || {}), ...pageErrors } })
          }
          failure ??= new Error('The page has answers to finish')
        }
        if (failure) throw failure
      }

      // 2. Process payment (Create Payment Intent if applicable)
      if (paymentBlock) {
        // In editor/test mode (not LIVE), skip payment validation
        const isPaymentRequired = mode.value === FormMode.LIVE ? !!paymentBlock.required : false
        
        // Pass required refs if Stripe needs them now (unlikely for just intent creation)
        const paymentResult = await payment.processPayment(paymentBlock, isPaymentRequired)
        if (!paymentResult.success) {
          throw paymentResult.error || new Error('Payment intent creation failed')
        }
      }

      // 3. Move to the next page that has something on it
      advanceToNextRenderedPage()
      state.isProcessing = false
      return true

    } catch (error) {
      console.error('[useFormManager] nextPage: Error occurred', error)
      // Use validation composable's failure handler
      validation.onValidationFailure({
        fieldGroups: structure.value.fieldGroups.value, // Pass reactive groups
        setPageIndexCallback: (index) => { state.currentPage = index },
        timerService: timer // Pass the timer composable instance
      })
      state.isProcessing = false
      return false
    }
  }

  /**
   * Navigates back to the page the respondent actually came from.
   *
   * The stack is the record of the route taken, but it is not trusted blindly:
   * an answer changed on the way forward can empty a page that was visited
   * while it still had fields, so popped pages are checked before being landed
   * on. With nothing usable left — a form resumed from a saved draft has no
   * history at all — it falls back to walking to the previous page with
   * something on it, which is the right answer whenever no branch was taken.
   */
  const previousPage = () => {
    if (state.isProcessing || state.isUploading) return

    while (state.pageHistory.length > 0) {
      const candidate = state.pageHistory.pop()
      if (candidate < state.currentPage && structure.value.isPageRendered(candidate)) {
        state.currentPage = candidate
        return
      }
    }

    const target = structure.value.previousRenderedPage(state.currentPage - 1)
    if (target === null) return
    state.currentPage = target
  }

  /** The time the last sent response took, kept for its payment's completion. */
  let lastCompletionTime = null

  const celebrate = (ending) => {
    if (import.meta.client && (ending?.confetti_on_submission || ending?.success_template === 'celebration')) {
      useConfetti().play()
    }
  }

  /** Tell the embedding page, and this window's own listeners, that the response is in. */
  const announceSubmission = (ending, completionTime) => {
    if (!import.meta.client) return
    const isIframe = useIsIframe()
    const formConfig = toValue(config)
    const payload = cloneDeep({
      type: 'form-submitted',
      form: {
        slug: formConfig.slug,
        id: formConfig.id,
        redirect_target_url: (ending?.redirect && ending?.redirect_url)
                          ? ending.redirect_url 
                          : null
      },
      submission_data: submittedAnswers(),
      completion_time: completionTime
    })
    
    // Send message to parent if in iframe.
    // The submission payload contains every answer, so it must never be
    // broadcast with a wildcard targetOrigin: a `window.parent` reference
    // survives a cross-origin navigation and would deliver the answers to
    // whatever origin the embedder navigated to. Resolve the embedding
    // origin and pin to it; only fall back to a wildcard when the browser
    // gives us no way to learn it (no ancestorOrigins, no referrer), which
    // is the pre-existing legacy-embed contract.
    if (isIframe) {
      const parentOrigin = resolveInitialTrustedOrigin(true)
      window.parent.postMessage(payload, parentOrigin || '*')
    }
    // Also send to current window for potential internal listeners
    window.postMessage(payload, window.location.origin)
  }

  // The URL is form-owner controlled, so it must be scheme-checked before
  // it reaches `location.href`: a `javascript:` value would otherwise
  // execute in the app origin (stored XSS against the respondent).
  const followRedirect = (ending) => {
    if (import.meta.client && ending?.redirect && ending?.redirect_url) {
      const safeRedirectUrl = sanitizeExternalUrl(ending.redirect_url)
      if (safeRedirectUrl) {
        window.location.href = safeRedirectUrl
      }
    }
  }

  /**
   * The payment a sent response owed is verified, so the response is
   * complete: celebrate it and tell the embedding page, as a response that
   * owed nothing was on submit. The form's redirect is the caller's: the
   * payer is shown their receipt before they are taken away.
   *
   * @param {Object} ending - the paid payment's ending, from the server
   */
  const completePaidSubmission = (ending = {}) => {
    celebrate(ending)
    announceSubmission({ redirect: false, ...ending }, lastCompletionTime)
  }

  /**
   * Attempts the final form submission.
   * Handles timer stop, final validation, captcha, and submission call.
   * @param {Object} submitOptions - Optional extra data for submission.
   * @returns {Promise<Object>} Result from submission composable.
   */
  const submit = async (submitOptions = {}) => {
    if (state.isUploading) {
      // `expected`: shown to the respondent as it is, not a defect to report.
      throw Object.assign(new Error(t('forms.fileInput.waitForUploads')), { code: 'uploads_in_progress', expected: true })
    }
    // A draft being saved for later, or a saved link kept current, moves the
    // response version on: the send waits for it, and goes out under the
    // version it leaves.
    if (saveForLater.isSaving()) await saveForLater.settled()
    if (state.isProcessing) {
        return Promise.reject('Processing')
    }
    state.isProcessing = true
    state.isSubmitting = true
    const current = generation
    let attempted = false

    try {
      let submissionHash = null
      let submissionVersion = null
      if (!import.meta.server && partialSyncEnabled()) {
        await partialSubmissionService.stopSync()
        submissionHash = partialSubmissionService.getSubmissionHash()
      }
      if (strategy.value.validation.performActualSubmission) {
        submissionVersion = pendingSubmissionService.getSubmissionVersion({ allowFreshStorageFallback: true })
      }
      if (!currentGeneration(current)) throw new SubmissionVersionError('submission_version_conflict')
      
      // 1. Stop Timer & Get Time
      timer.stop()
      const completionTime = timer.getCompletionTime()

      // 2. Process payment if applicable
      const paymentBlock = structure.value.currentPagePaymentBlock.value
      if (paymentBlock) {
        
        // In editor/test mode (not LIVE), skip payment validation
        const isPaymentRequired = mode.value === FormMode.LIVE ? !!paymentBlock.required : false
        
        const paymentResult = await payment.processPayment(paymentBlock, isPaymentRequired)
        
        if (!paymentResult.success) {
          // If payment was skipped because it's not required, we continue
          if (!paymentResult.skipped) {
            // Payment error - don't proceed with submission
            state.isProcessing = false
            state.isSubmitting = false
            const reason = paymentResult.reason || 'unknown'
            // Only what the respondent can fix is `expected`. A Stripe
            // integration that never loaded or an intent our API would not
            // create looks the same to them, but it fails for everyone.
            throw Object.assign(new Error(paymentResult.error || t('forms.payment.failed_retry')), {
              code: 'payment_failed',
              reason,
              expected: RESPONDENT_PAYMENT_FAILURES.has(reason),
            })
          }
        }
      }

      // 3. Perform Submission (using submission composable)
      if (!currentGeneration(current)) throw new SubmissionVersionError('submission_version_conflict')
      if (submissionVersion) {
        // The version the send goes out under, with its send key and try.
        submissionVersion = pendingSubmissionService.markSubmissionAttempt({ allowFreshStorageFallback: true })
        attempted = true
      }
      const submissionResult = await submission.submit({
        formModeStrategy: strategy.value,
        completionTime: completionTime,
        submissionHash: submissionHash,
        ...submitOptions,
        ...(submissionVersion ? { submissionVersion } : {}),
        isCurrentInvocation: () => currentGeneration(current),
      })
      if (!currentGeneration(current)) throw new SubmissionVersionError('submission_version_conflict')

      // A response that owes a payment is stored, but it is not finished: the
      // payer is on their way to the payment page. The celebration, the
      // embedder's "submitted" message and the redirect all wait for the
      // payment to be verified (`completePaidSubmission`).
      const paymentOwed = submissionResult?.payment?.required === true

      // 5. Update State on Success
      state.isSubmitted = true
      state.isProcessing = false
      state.isSubmitting = false
      lastCompletionTime = completionTime
      
      // 6. Play confetti if enabled in config (explicit toggle or the
      // celebration success-page template, which implies a celebratory finish)
      if (!paymentOwed) celebrate(toValue(config))
      
      // 7. Clear pending submission data on successful submit
      pendingSubmissionService?.clear()
      
      // 9. Handle amplitude logging for real submissions only
      if (import.meta.client && strategy.value?.validation?.performActualSubmission !== false) {
        const amplitude = useAmplitude()
        amplitude.logEvent('form_submission', {
          workspace_id: toValue(config).workspace_id,
          form_id: toValue(config).id
        })
      }
      
      if (!paymentOwed) {
        // 10. Handle postMessage communication for iframe integration
        announceSubmission(submissionResult, completionTime)

        // 11. Handle redirect if server response includes redirect info.
        followRedirect(submissionResult)
      }
      
      return submissionResult // Return result from submission composable

    } catch (error) {
      if (!currentGeneration(current)) throw error
      if (mode.value === FormMode.LIVE && (attempted || error instanceof SubmissionVersionError)) {
        pendingSubmissionService.recordSubmissionFailure(error, { attempted })
      }
      // Restart partial submission sync if there was an error and it's enabled
      if (!import.meta.server && partialSyncEnabled()) {
        partialSubmissionService.startSync()
      }

      // Handle validation or submission errors using validation composable's handler
      validation.onValidationFailure({
        fieldGroups: structure.value.fieldGroups.value,
        setPageIndexCallback: (index) => { state.currentPage = index },
        timerService: timer
      })
      state.isProcessing = false 
      state.isSubmitting = false
      throw error
    }
  }
  
  // A send that may have landed and has a usable key is simply sent again:
  // the server will not store it twice. Asking first is for a send it cannot
  // recognise.
  const canReviewAsNewResponse = computed(() => mode.value === FormMode.LIVE && !explicitSubmissionId.value
    && ['conflict', 'unreviewed', 'unconfirmed'].includes(pendingSubmissionService.responseIssue.value)
    && !pendingSubmissionService.retriesBySendKey?.value)
  const reviewAsNewResponse = () => {
    if (!canReviewAsNewResponse.value || state.isProcessing || state.isUploading) {
      throw new SubmissionVersionError('submission_version_conflict')
    }
    pendingSubmissionService.reviewAsNewResponse()
    if (import.meta.client && partialSyncEnabled()) partialSubmissionService.startSync()
  }

  /** Resets the form to its initial state for refilling with optional URL parameters. */
  const restart = async (options = {}) => {
    state.isSubmitted = false
    state.currentPage = 0
    state.pageHistory = []
    state.isProcessing = false
    state.isSubmitting = false
    timer.reset() // Reset timer via composable
    timer.start() // Restart timer

    // Use resetAndFill with empty object to properly clear originalData and all fields
    form.resetAndFill({})    
    pendingSubmissionService?.clear()
    
    // Reinitialize the form to reapply URL parameters and default values
    await initialize({
      urlParams: options.urlParams,
      submissionId: options.submissionId, // Explicitly pass submissionId (usually null)
      skipPendingSubmission: true, // Don't reload from localStorage on restart
      skipUrlParams: options.skipUrlParams // Pass through the skipUrlParams option
    })
  }
  
  // Clean up when component using the manager is unmounted
  if (import.meta.client) {
    onBeforeUnmount(() => {
      disposed = true
      generation++
      uploadState.reset()
      if (toValue(config).enable_partial_submissions && strategy.value.submission.enablePartialSubmissions) {
        partialSubmissionService.stopSync().catch(error => pendingSubmissionService.recordSubmissionFailure(error))
      }
    })
  }

  // --- Exposed API --- 
  return {
    // Reactive State & Config
    state,          // Core state (currentPage, isProcessing, isSubmitted)
    config,         // Form configuration (ref)
    form,           // The vForm instance (from useForm)
    strategy,       // Current mode strategy (computed)
    pendingSubmission: pendingSubmissionService, // Expose pendingSubmission service
    rememberedFields,
    partialSubmission: partialSubmissionService, // Expose partialSubmission service with debounced sync
    attribution: submissionAttribution.attribution,
    mergeParentAttribution: submissionAttribution.mergeParentAttribution,

    // UI-related properties
    darkMode,       // Dark mode setting
    setDarkMode: (isDark) => { darkMode.value = isDark }, // Method to update dark mode
    mode,           // Form mode setting (ref)
    setMode: (newMode) => { mode.value = newMode }, // Method to update form mode

    // Composables (Expose if direct access needed, often not necessary)
    structure,
    fieldState,     // Expose centralized field state service
    payment,        // Expose payment service
    computedValues, // Live time-difference values (display/logic only)
    logicValues,    // Values a rule is currently writing into a field
    displayData,    // Form data merged with computedValues, for mentions & read-outs
    submittedAnswers, // The response as the server stores it, for post-submit copies

    // Core Methods
    initialize,
    updateConfig,   // New method to update form config
    nextPage,
    previousPage,
    submit,
    completePaidSubmission,
    restart,
    canReviewAsNewResponse,
    reviewAsNewResponse,
    saveForLater,   // "שמירה והמשך אחר כך": save, resume, switchDraft

    // Convenience Computed Getters for vForm state
    data: computed(() => form.data()),
    errors: computed(() => form.errors),
    isDirty: computed(() => form.isDirty),
    busy: computed(() => form.busy), // Or potentially combine with state.isProcessing
  }
}
