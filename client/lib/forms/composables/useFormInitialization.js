import { toValue } from 'vue'
import { formsApi } from '~/api/forms'
import clonedeep from '~/lib/cloneDeep'
import { createError } from '#app'
import {
  createPrefillTracker,
  formPrefillSignature,
} from '../prefill.js'
import { isSmsConsentField } from '../sms-consent.js'
import { recipientOnlyKind } from '../prefill-link.js'
import { publicSubmissionVersion, SubmissionVersionError } from '../submission-revision.js'

/**
 * @fileoverview Composable for initializing form data, with complete handling of 
 * form state persistence, URL parameters, and default values.
 */
export function useFormInitialization(formConfig, form, pendingSubmission, rememberedFields = null) {
  let generation = 0

  // Tracks the prefills we applied ourselves so a prefill edited after
  // initialization (the form editor's live preview) can be re-applied without
  // clobbering a value the respondent actually typed.
  const prefillTracker = createPrefillTracker({
    getProperties: () => toValue(formConfig)?.properties,
    getValue: fieldId => form[fieldId],
    setValue: (fieldId, value) => { form[fieldId] = value },
    normalizeValue: (field, value) => normalizeFieldValue(field, value),
  })

  /**
     * Main method to initialize the form data.
     * Follows a clear priority order:
     * 1. Load from submission ID (if provided)
     * 2. Load from pendingSubmission (localStorage) - client-side only
     * 3. Apply URL parameters
     * 4. Apply generic field defaults, then imported default data
     * 5. Resolve remembered defaults against the resulting visibility/lock state
     * 
     * @param {Object} options - Initialization options
     * @param {String} [options.submissionId] - ID of submission to load
     * @param {URLSearchParams} [options.urlParams] - URL parameters
     * @param {Object} [options.defaultData] - Default data to apply
     * @param {Array} [options.fields] - Form fields for special handling
     */
  const initialize = async (options = {}) => {
    const config = toValue(formConfig)
    const current = ++generation
    const formId = config?.id
    const formRevision = config?.definition_revision
    const isCurrent = () => current === generation && toValue(formConfig)?.id === formId
      && toValue(formConfig)?.definition_revision === formRevision
    
    // 1. Reset form state
    form.reset()
    form.errors.clear()
    prefillTracker.reset()
    
    // 2. Try loading from submission ID
    if (options.submissionId) {
      const loaded = await tryLoadFromSubmissionId(options.submissionId, isCurrent)
      if (loaded) {
        updateSpecialFields({ apply: false })
        return
      }
    }
    
    // 3. Try loading from pendingSubmission
    if (!(options.skipPendingSubmission ?? false) && tryLoadFromPendingSubmission()) {
      updateSpecialFields()
      requireFreshSmsConsent()
      return // Exit if loaded successfully
    }
    
    // 4. Apply URL parameters
    if (!(options.skipUrlParams ?? false) && options.urlParams) {
      applyUrlParameters(options.urlParams)
    }
    
    const protectedFields = new Set(Object.keys(form.data()))

    // 5. Apply special field handling
    updateSpecialFields()
    
    // 6. Apply default data from config or options
    const defaultValuesToApply = options.defaultData || config?.default_data
    if (defaultValuesToApply) {
      applyDefaultValues(defaultValuesToApply, config?.properties)
      Object.keys(defaultValuesToApply).forEach(fieldId => protectedFields.add(fieldId))
    }
    
    // 7. Process any select fields to ensure IDs are converted to names
    // This is crucial when receiving data that might contain IDs instead of names
    const currentData = form.data()
    if (Object.keys(currentData).length > 0) {
      resetAndFill(currentData)
    }
    requireFreshSmsConsent()
    rememberedFields?.apply({ defaultValues: form.data(), protectedFields })
  }

  // URL/imported defaults and restored drafts are not a respondent's opt-in.
  // Existing submitted responses retain their recorded values on the edit path.
  const requireFreshSmsConsent = () => {
    for (const field of toValue(formConfig)?.properties || []) {
      if (field.id && isSmsConsentField(field)) {
        form[field.id] = false
      }
    }
  }
  
  /**
   * Normalizes a raw value for a field: booleans for checkboxes, option names
   * (rather than option ids) for selects.
   * @param {Object} field - Field configuration
   * @param {*} value - Raw value
   * @returns {*} Normalized value
   */
  const normalizeFieldValue = (field, value) => {
    if (!field || typeof field !== 'object') return value
    if (!field.id || !field.type) return value
    if (value === undefined || value === null) return value

    // Process checkbox fields - convert string and numeric values to boolean
    if (field.type === 'checkbox') {
      if (typeof value === 'string' && value.toLowerCase() === 'true' || value === '1' || value === 1) {
        return true
      }
      if (typeof value === 'string' && value.toLowerCase() === 'false' || value === '0' || value === 0) {
        return false
      }
      return value
    }

    // Only process select, multi_select fields
    if (!['select', 'multi_select'].includes(field.type)) return value
    if (!field[field.type] || !Array.isArray(field[field.type].options)) return value

    const options = field[field.type].options

    // Process array values (multi-select)
    if (Array.isArray(value)) {
      return value.map(optionId => {
        const option = options.find(opt => opt.id === optionId)
        return option ? option.name : optionId
      })
    }

    // Process single values (select)
    const option = options.find(opt => opt.id === value)
    return option ? option.name : value
  }

  /**
   * Wrapper for form.resetAndFill that converts select option IDs to names
   * @param {Object} formData - Form data to clean and fill
   */
  const resetAndFill = (formData) => {
    if (!formData) {
      form.reset()
      return
    }
    
    // Clone the data to avoid mutating the original
    const cleanData = clonedeep(formData)
    
    // Process select fields to convert IDs to names
    if (!formConfig.value || !formConfig.value.properties || !Array.isArray(formConfig.value.properties)) {
      // If properties aren't available, just use the data as is
      form.resetAndFill(cleanData)
      return
    }
    
    // Iterate through form fields to process select fields
    formConfig.value.properties.forEach(field => {
      if (!field?.id) return
      // Skip only when value is truly undefined or null
      if (cleanData[field.id] === undefined || cleanData[field.id] === null) return

      cleanData[field.id] = normalizeFieldValue(field, cleanData[field.id])
    })
    
    // Fill with cleaned data
    form.resetAndFill(cleanData)
  }


  /**
   * Applies URL parameters to the form data.
   * @param {URLSearchParams} params - The URL search parameters.
   */
  const applyUrlParameters = (params) => {
    if (!params) return

    // A link fills the form's own fields and nothing else. Any other key
    // (`signature_stamps`, `signature_consent`, `evidence`, a token,
    // `__proto__`) would ride into the submission beside the answers as if
    // the respondent had sent it. And a signature, a file or a payment is the
    // respondent's own act: one that arrives in the link was made by whoever
    // wrote the link, so it is never applied either.
    const linkable = new Set((toValue(formConfig)?.properties || [])
      .filter(field => field?.id && !recipientOnlyKind(field))
      .map(field => String(field.id)))

    // First, handle regular parameters
    params.forEach((value, key) => {
      // Arrays (key[]) are handled below
      if (key.endsWith('[]') || !linkable.has(key)) return

      try {
        // Try to parse JSON if the value starts with '{'
        const parsedValue = (typeof value === 'string' && value.startsWith('{')) 
          ? JSON.parse(value) 
          : value
          
        form[key] = parsedValue
      } catch {
        // If parsing fails, use the original value
        form[key] = value
      }
    })
    
    // Handle array parameters (key[])
    const paramKeys = [...new Set([...params.keys()])]
    paramKeys.forEach(key => {
      if (key.endsWith('[]')) {
        const baseKey = key.slice(0, -2)
        const arrayValues = params.getAll(key)
        if (arrayValues.length > 0 && linkable.has(baseKey)) {
          form[baseKey] = arrayValues
        }
      }
    })
  }

  /**
   * Applies default data to form fields that don't already have values.
   * @param {Object} defaultData - Default data object.
   */
  const applyDefaultValues = (defaultData) => {
    if (!defaultData || Object.keys(defaultData).length === 0) return

    form.resetAndFill(defaultData)
  }

  /**
   * Applies prefills to still-empty fields and records the configuration they
   * came from.
   * @param {Object} [options]
   * @param {Boolean} [options.apply=true] - When false, only records the current
   *   prefill configuration (used when values come from elsewhere).
   */
  const updateSpecialFields = (options = {}) => {
    prefillTracker.capture(options)
  }

  /**
   * Re-applies prefills whose configuration changed after initialization.
   *
   * The form editor's live preview shares this manager, so toggling "prefill
   * with today's date" (or editing any prefill) must be reflected immediately —
   * initialization already ran and would otherwise keep the stale value.
   *
   * Values the respondent (or the author, while trying the preview) actually
   * edited are never overwritten.
   */
  const syncPrefillValues = () => prefillTracker.sync()

  /**
   * Attempts to load form data from an existing submission.
   * @param {String} submissionId - UUID of the submission to load
   * @returns {Promise<Boolean>} - Whether loading was successful
   */
  const tryLoadFromSubmissionId = async (submissionId, isCurrent = () => true) => {
    const submissionIdValue = toValue(submissionId)
    if (!submissionIdValue) return false
    const config = toValue(formConfig) // Get the form config value
    const slug = config?.slug // Extract the slug

    if (!slug) {
      throw new SubmissionVersionError('submission_version_missing')
    }

    // Use the correct route format: /forms/{slug}/submissions/{submission_id}
    return formsApi.submissions.get(slug, submissionIdValue)
      .then(submissionData => {
        if (!isCurrent()) throw new SubmissionVersionError('submission_version_conflict')
        if (submissionData.data) {
          const version = publicSubmissionVersion(config, submissionData, submissionIdValue)
          const restored = pendingSubmission?.acceptLoadedVersion(version)
          if (restored?.preserveDraft) {
            resetAndFill(restored.answers)
            return true
          }
          resetAndFill({
            ...submissionData.data, 
            submission_id: submissionIdValue
          })
          return true
        } else {
          // No data returned - throw 404 error to show 404 page instead of rendering form
          throw createError({
            statusCode: 404,
            statusMessage: 'התגובה לא נמצאה'
          })
        }
      })
      .catch(error => {
        if (!isCurrent()) throw error
        const draft = pendingSubmission?.getAnswers()
        if (draft && Object.keys(draft).length > 0) resetAndFill(draft)
        pendingSubmission?.recordLoadFailure()
        // A signed response is no longer its respondent's to edit: the page
        // says so, rather than a form that could never be saved.
        if (error?.data?.code === 'signed_response_locked') {
          throw createError({
            statusCode: 403,
            statusMessage: 'signed_response_locked',
            data: { code: 'signed_response_locked' },
          })
        }
        // Handle 404 errors - throw to show 404 page instead of rendering form
        if (error?.response?.status === 404 || error?.statusCode === 404) {
          throw createError({
            statusCode: 404,
            statusMessage: 'התגובה לא נמצאה'
          })
        }
        throw error
      })
  }

  /**
   * Attempts to load form data from pendingSubmission in localStorage.
   * @returns {Boolean} - Whether loading was successful
   */
  const tryLoadFromPendingSubmission = () => {
    // Skip on server or if pendingSubmission is not available
    if (import.meta.server || !pendingSubmission) {
      return false
    }
    
    // Check if auto-save is enabled for this form
    if (!pendingSubmission.enabled?.value) {
      return false
    }
    
    // Get the saved data
    const pendingData = pendingSubmission.getAnswers()
    
    if (!pendingData || Object.keys(pendingData).length === 0) {
      return false
    }
    
    resetAndFill(pendingData)
    return true
  }

  return {
    initialize,
    applyUrlParameters,
    applyDefaultValues,
    syncPrefillValues,
    prefillConfigSignature: () => formPrefillSignature(toValue(formConfig)),
    requireFreshSmsConsent,
    resetAndFill // Export our wrapped function for use elsewhere
  }
}
