import { computed, toValue } from 'vue'
import FormLogicPropertyResolver from '~/lib/forms/FormLogicPropertyResolver.js'
import { uploadUnavailableFor } from '~/lib/forms/upload-availability.js'

/**
 * Centralized field state resolver for a form instance.
 * Required inputs: formDataRef, formRef (with properties), strategyRef.
 * Provides a big computed map to minimize recomputation and a getState(field) accessor.
 *
 * Unified state shape:
 * { hidden, required, disabled, effectiveDisabled, hiddenIndicator }
 */
export function useFieldState(formDataRef, formRef, strategyRef, computedValuesRef = null, logicValuesRef = null) {
  function resolveRawState(field) {
    try {
      const currentData = {
        ...(toValue(formDataRef) || {}),
        ...(toValue(computedValuesRef) || {})
      }
      const resolver = new FormLogicPropertyResolver(field, currentData)
      // Fields marked `pdf_only` are intentionally absent from the web
      // form (they exist only on the printed/exported PDF — e.g. signature
      // lines or mailing instructions). Treat them as hidden in every
      // web-side resolver so structure/page grouping, validation and
      // the editor's web preview all skip them consistently. The PDF
      // render path uses `buildPdfBlocks` directly and is unaffected.
      const pdfOnly = field?.pdf_display_mode === 'pdf_only'
      // A field a rule is currently filling in is locked for as long as the
      // rule applies. The lock is the explanation: a value that is plainly
      // not yours to edit reads as the form working, where the same value
      // silently reverting under the cursor reads as a broken form.
      const forced = !!field?.id && Object.hasOwn(toValue(logicValuesRef) || {}, field.id)
      // An upload the plan refuses can never be supplied, so it is never
      // required. Mirrored in `SubmissionAnswerValidator`.
      const uploadUnavailable = uploadUnavailableFor(field, toValue(formRef))
      return {
        hidden: pdfOnly || !!resolver.isHidden(),
        // A forced field is not one the respondent is being asked for. It is
        // locked, so when the rule resolves to nothing — it copies from a
        // question that was left blank — `required` would mark a field the
        // respondent cannot type into, and the submission it blocks has no
        // fix available on the page. Mirrored in `AnswerFormRequest`.
        required: !pdfOnly && !forced && !uploadUnavailable && !!resolver.isRequired(),
        disabled: forced || !!resolver.isDisabled()
      }
    } catch {
      const pdfOnly = field?.pdf_display_mode === 'pdf_only'
      return {
        hidden: pdfOnly || !!field?.hidden,
        required: !pdfOnly && !uploadUnavailableFor(field, toValue(formRef)) && !!field?.required,
        disabled: !!field?.disabled
      }
    }
  }

  function withDerived(raw, strategy) {
    const effectiveDisabled = strategy?.display?.disableFields === true
      ? true
      : (strategy?.display?.enableDisabledFields === true ? false : !!raw.disabled)
    const hiddenIndicator = !!(strategy?.display?.showHiddenFields === true && raw.hidden)
    return {
      hidden: raw.hidden,
      required: raw.required,
      disabled: raw.disabled,
      effectiveDisabled,
      hiddenIndicator
    }
  }

  // Big computed map keyed by field.id over formRef.properties
  const statesById = computed(() => {
    const form = toValue(formRef) || {}
    const strategy = toValue(strategyRef) || {}
    const properties = form?.properties || []
    const map = new Map()
    for (const field of properties) {
      if (!field || !field.id) continue
      const raw = resolveRawState(field)
      map.set(field.id, withDerived(raw, strategy))
    }
    return map
  })

  /**
   * Get the unified state for a given field; prefers precomputed map entry.
   */
  function getState(field) {
    const strategy = toValue(strategyRef) || {}
    if (field?.id && statesById.value.has(field.id)) return statesById.value.get(field.id)
    const raw = resolveRawState(field)
    return withDerived(raw, strategy)
  }

  return {
    getState,
    statesById
  }
}
