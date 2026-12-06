/**
 * Form modes for OpenForm components
 */
export const FormMode = {
  LIVE: 'live',           // Real form with full validation and submission
  PREVIEW: 'preview',     // Admin preview with no validation
  PREFILL: 'prefill',     // URL prefill preview with no validation
  EDIT: 'edit',           // Editing an existing submission
  TEST: 'test',           // Test fill: live-like, nothing validated or submitted
  DEMO: 'demo',           // Marketing demo with live-like UX and no actual submission
  TEMPLATE: 'template',   // Template sample: nothing validated or submitted
  READ_ONLY: 'read_only'  // Read only mode
}

/**
 * Creates a comprehensive strategy based on the form mode
 * This handles all mode-specific behaviors, not just validation
 * 
 * @param {string} mode - One of the FormMode values
 * @returns {Object} - Strategy object with all mode-specific behaviors
 */
export function createFormModeStrategy(mode) {
  // Default configuration (LIVE mode)
  const defaultStrategy = {
    // Validation behaviors. Each page is validated against the server
    // (precognition) on Next; the last page is validated by the server when
    // the response is submitted, so a mode that does not submit validates
    // nothing there.
    validation: {
      validateOnNextPage: true,
      performActualSubmission: true
    },

    // Display behaviors
    display: {
      showHiddenFields: false,
      enableDisabledFields: false,
      showFormCleanings: true,
      showFontLink: false,
      showBranding: true,
      disableFields: false,
      // When true, UI should force classic presentation regardless of form config
      forceClassicPresentation: false,
      // When true, the captcha slot renders an inert stand-in instead of the
      // real widget. Every mode that never reaches the API has nothing to
      // verify, so loading a live challenge there only invites the respondent
      // -- or the owner reviewing an answer -- to solve a puzzle that is
      // thrown away, and to be told off for skipping it.
      showCaptchaPlaceholder: false,
      // When true, a field only the respondent can answer (a signature, a
      // file, a payment) shows as left for them instead of as an input: the
      // owner preparing a prefilled link must not sign or pay in their place.
      leaveRecipientOnlyFields: false
    },
    
    // Admin behaviors
    admin: {
      allowDragging: false,
      showAdminControls: false,
    },
    
    // Submission behaviors
    submission: {
      enablePartialSubmissions: true
    }
  }

  // Return default strategy for LIVE mode or unknown modes
  if (mode === FormMode.LIVE || !Object.values(FormMode).includes(mode)) {
    return defaultStrategy
  }

  // Create a copy of the default strategy to modify
  const strategy = JSON.parse(JSON.stringify(defaultStrategy))

  // Apply mode-specific overrides
  switch (mode) {
    case FormMode.PREVIEW:
      // Admin preview - no validation, show admin controls but NOT hidden fields
      strategy.validation.validateOnNextPage = false
      strategy.validation.performActualSubmission = false
      
      strategy.display.showHiddenFields = false
      strategy.display.showFormCleanings = false
      strategy.display.showFontLink = true
      strategy.display.showBranding = false
      strategy.display.showCaptchaPlaceholder = true
      
      strategy.admin.allowDragging = true
      strategy.admin.showAdminControls = true
      
      strategy.submission.enablePartialSubmissions = false
      break

    case FormMode.PREFILL:
      // URL prefill - no validation, show hidden fields
      strategy.validation.validateOnNextPage = false
      strategy.validation.performActualSubmission = false
      
      strategy.display.showHiddenFields = true
      strategy.display.enableDisabledFields = true
      strategy.display.showBranding = false
      strategy.display.forceClassicPresentation = true
      strategy.display.showCaptchaPlaceholder = true
      strategy.display.leaveRecipientOnlyFields = true
      
      strategy.submission.enablePartialSubmissions = false
      break

    case FormMode.EDIT:
      // Editing submission - same validation as LIVE mode, but show hidden fields
      // This ensures edit mode behaves like live mode for validation
      strategy.display.showHiddenFields = true
      strategy.display.forceClassicPresentation = true
      strategy.display.showBranding = false
      strategy.submission.enablePartialSubmissions = false
      break

    case FormMode.TEST:
      // Test mode - the respondent's path without its consequences. Nothing is
      // validated: page validation is off, and the stand-in submit never
      // reaches the server that validates a response. Nothing is submitted.
      strategy.validation.performActualSubmission = false
      strategy.validation.validateOnNextPage = false
      strategy.submission.enablePartialSubmissions = false
      strategy.display.showCaptchaPlaceholder = true
      break

    case FormMode.DEMO:
      // Marketing demo - live-like interaction, no validation blocking, no network submission
      strategy.validation.performActualSubmission = false
      strategy.validation.validateOnNextPage = false
      strategy.display.showBranding = false
      strategy.display.showCaptchaPlaceholder = true
      strategy.submission.enablePartialSubmissions = false
      break

    case FormMode.TEMPLATE:
      // Template mode - a template's sample form, filled in for a look:
      // nothing is validated or submitted, as in TEST mode.
      strategy.validation.performActualSubmission = false
      strategy.validation.validateOnNextPage = false
      strategy.submission.enablePartialSubmissions = false
      strategy.display.showBranding = false
      strategy.display.showCaptchaPlaceholder = true
      break

    case FormMode.READ_ONLY:
      // Read only mode - no validation, no submission, fields are disabled
      strategy.validation.validateOnNextPage = false
      strategy.display.showHiddenFields = true
      strategy.validation.performActualSubmission = false
      strategy.display.disableFields = true
      strategy.display.forceClassicPresentation = true
      strategy.display.showBranding = false
      strategy.display.showCaptchaPlaceholder = true
      strategy.submission.enablePartialSubmissions = false
      break
    
  }

  return strategy
}
