import {ref, computed, watch, inject, hasInjectionContext, getCurrentInstance, useSlots} from "vue"
import {default as _get} from "lodash/get"
import {default as _set} from "lodash/set"
import {default as _has} from "lodash/has"
import { tv } from "tailwind-variants"

export const inputProps = {
  id: {type: String, default: null},
  name: {type: String, required: true},
  label: {type: String, required: false},
  form: {type: Object, required: false},
  // Theme configuration as strings for tailwind-variants
  theme: {type: String, default: null},
  size: {type: String, default: null}, 
  borderRadius: {type: String, default: null},
  ui: {type: Object, default: () => ({})},
  modelValue: {required: false},
  required: {type: Boolean, default: false},
  disabled: {type: Boolean, default: false},
  placeholder: {type: String, default: null},
  uppercaseLabels: {type: Boolean, default: false},
  hideFieldName: {type: Boolean, default: false},
  showCharLimit: {type: Boolean, default: false},
  help: {type: String, default: null},
  helpPosition: {type: String, default: "below_input"},
  color: {type: String, default: "#3B82F6"},
  wrapperClass: { type: String, default: "" },
  media: { type: Object, default: null },
  isDark: { type: Boolean, default: false },
  locale: { type: String, default: "he-IL" },
  // `BlockRenderer` hands every field the form's presentation style, but only
  // `FocusedSelectorInput` reads it. Undeclared it was not a prop at all, so
  // Vue spilled it onto each field's wrapper as a non-standard
  // `presentation="classic"` DOM attribute — on every field of every public
  // form. Declaring it here keeps it out of `$attrs`; `EXCLUDED_FROM_WRAPPER`
  // below then stops it re-leaking onto `InputWrapper`, which resolves the
  // presentation style from `inject('formPresentationStyle')` rather than a prop.
  presentation: { type: String, default: "classic" },
  isAdminPreview: { type: Boolean, default: false }
}

export function useFormInput(props, context, options = {}) {
  // Resolved here, at the top of setup, because that is the only place
  // `useI18n` may be called; reading it lazily inside a computed throws.
  // Field components are also mounted in tests that stub i18n loosely, so a
  // missing translator degrades to no word rather than to a crash.
  let translate = null
  try {
    translate = useI18n().t
  } catch {
    translate = null
  }

  const composableOptions = {
    formPrefixKey: null,
    variants: null, // Tailwind-variants configuration object
    additionalVariants: {}, // Component-specific variants
    ...options
  }
  const content = ref(props.modelValue)
  const slots = context.slots || (getCurrentInstance() ? useSlots() : {})

  // Inject theme values at composable level - centralized for all form inputs
  const canInject = hasInjectionContext()
  const injectedTheme = canInject ? inject('formTheme', null) : null
  const injectedSize = canInject ? inject('formSize', null) : null
  const injectedBorderRadius = canInject ? inject('formBorderRadius', null) : null
  const injectedForm = canInject ? inject('form', null) : null

  // Resolve theme values with proper reactivity
  const resolvedTheme = computed(() => {
    return props.theme || injectedTheme?.value || 'default'
  })

  const resolvedSize = computed(() => {
    return props.size || injectedSize?.value || 'md'
  })

  const resolvedBorderRadius = computed(() => {
    return props.borderRadius || injectedBorderRadius?.value || 'small'
  })

  const resolvedForm = computed(() => {
    return props.form || injectedForm?.value || null
  })

  const inputStyle = computed(() => {
    return {
      "--tw-ring-color": props.color,
    }
  })

  const hasValidation = computed(() => {
    return (
      resolvedForm.value !== null &&
      resolvedForm.value !== undefined &&
      _has(resolvedForm.value, "errors")
    )
  })

  const hasError = computed(() => {
    return hasValidation.value && resolvedForm.value?.errors?.has(props.name, true)
  })

  const inputId = computed(() => props.id || props.name)
  // What InputLabel renders its `id` as. A control that cannot carry the
  // label's `for` -- a contenteditable, say -- points here instead.
  const labelId = computed(() => `${inputId.value}-label`)
  const helpId = computed(() => `${inputId.value}-help`)
  const errorId = computed(() => `${inputId.value}-error`)
  const hasHelp = computed(() => Boolean(props.help || slots.help))
  /**
   * The character counter is rendered into the help element's `after-help`
   * slot, so `#{inputId}-help` exists — and carries text worth hearing — on a
   * field that has a length limit but no help text of its own. Before this,
   * `hasHelp` alone decided whether anything referenced that element, so on
   * exactly those fields the counter was orphaned: present in the DOM, pointed
   * at by nothing, announced never.
   */
  const hasCharCounter = computed(() =>
    Boolean(props.showCharLimit && props.maxCharLimit)
  )
  const ariaDescribedBy = computed(() => {
    const ids = []
    if (hasHelp.value || hasCharCounter.value) ids.push(helpId.value)
    if (hasError.value) ids.push(errorId.value)
    return ids.join(' ') || null
  })

  /**
   * `aria-describedby` alone tells a screen reader where the error text is; it
   * does not say the field is wrong. Without `aria-invalid` a respondent who
   * tabs back through the form after a failed submit hears the field's label
   * and its error read as ordinary description, with nothing marking it out
   * from the fields that were accepted. Emitted as `null` rather than
   * `"false"` so the attribute is absent, not present-and-negative.
   */
  const ariaInvalid = computed(() => (hasError.value ? 'true' : null))

  /**
   * Name a widget that cannot carry the question's `<label for>`.
   *
   * A date picker, a rating, a scale, a file dropzone and a barcode scanner are
   * all buttons or groups, not labelable controls, so the label InputWrapper
   * renders above them points at nothing. Each one names itself instead --
   * "choose a date", "rating: 0 of 5", "choose a file or drag it here" -- which
   * describes the widget perfectly and never once says what is being asked.
   *
   * On a contract with a start date and an end date, both announce as "choose a
   * date". On one with three uploads, all three are "choose a file". The
   * respondent has the question written directly above the control and no way
   * to hear it.
   *
   * So put the question first and keep the widget's own wording after it, where
   * it still explains what kind of control this is:
   *
   *   "תאריך תחילת ההתקשרות, בחירת תאריך"
   *
   * Composed here rather than through `aria-labelledby` because these controls
   * already own an `aria-label`, and a `labelledby` would silently replace it
   * -- trading a name that says nothing about the question for one that says
   * nothing about the control.
   *
   * `announceRequired` covers the controls that cannot say it any other way.
   * `aria-required` is only allowed on widget roles -- axe rejects it outright
   * on `role="group"`, on `role="button"` and on a plain `<button>` -- so a
   * date picker, a file dropzone and a signature pad have nowhere to put it.
   * Folding the word into the name is the documented fallback, and it is the
   * difference between a required question and an optional one sounding
   * identical until the form is refused.
   *
   * @param {string} widgetDescription what the control calls itself today
   * @param {boolean} announceRequired whether the name must carry required-ness
   * @returns {string} the question, then the control
   */
  const fieldAriaLabel = (widgetDescription, announceRequired = false) => {
    const question = typeof props.label === 'string' ? props.label.trim() : ''
    const parts = [question, widgetDescription].filter(Boolean)
    if (announceRequired && props.required) parts.push(requiredWord.value)
    return parts.filter(Boolean).join(', ')
  }

  /**
   * The asterisk InputLabel draws next to a required question is
   * `aria-hidden="true"`, deliberately -- it is decoration, and read aloud it
   * is the word "asterisk". Native inputs carry `required` and are announced
   * correctly regardless. Everything that is a button or a group has to say so
   * itself, or a required question sounds exactly like an optional one until
   * the form is refused.
   */
  const ariaRequired = computed(() => (props.required ? 'true' : undefined))

  /**
   * Read by `fieldAriaLabel`. Resolved through the composable rather than the
   * template so that a control whose name is built in script still gets it.
   */
  const requiredWord = computed(() => {
    if (typeof translate !== 'function') return ''
    const word = translate('forms.required_announcement')
    // A missing key resolves to the key itself, which would be announced
    // verbatim.
    return word && word !== 'forms.required_announcement' ? word : ''
  })

  const compVal = computed({
    get: () => {
      if (resolvedForm.value) {
        return _get(resolvedForm.value, (composableOptions.formPrefixKey || "") + props.name)
      }
      return content.value
    },
    set: (val) => {
      if (resolvedForm.value) {
        const fullPath = (composableOptions.formPrefixKey || "") + props.name
        const pathParts = fullPath.split('.')
        
        // Ensure all parent objects exist before setting nested properties.
        // This is necessary for deeply nested form field paths (e.g., 'address.street.number')
        // where intermediate objects may not exist yet. Without this, lodash _set() would fail
        // or create the nested structure incorrectly on some form backends.
        // 
        // Edge case handling:
        // - If a path segment exists but is not an object (null, primitive value), it gets
        //   replaced with an empty object so the nested structure can be created.
        // - This ensures the form data structure is always valid for deeply nested fields.
        if (pathParts.length > 1) {
          let current = resolvedForm.value
          for (let i = 0; i < pathParts.length - 1; i++) {
            const part = pathParts[i]
            if (!current[part] || typeof current[part] !== 'object') {
              current[part] = {}
            }
            current = current[part]
          }
        }
        
        _set(resolvedForm.value, fullPath, val)
      } else {
        content.value = val
      }

      if (hasValidation.value) {
        resolvedForm.value.errors.clear(props.name, true)
      }

      context.emit("update:modelValue", compVal.value)
    },
  })

  const inputWrapperProps = computed(() => {
    const wrapperProps = {}
    // Exclude props that are not declared by InputWrapper. Forwarding them would
    // make Vue spill them onto the wrapper's root <div> as DOM attributes
    // (e.g. `showcharlimit="false" isdark="false" locale="en" isadminpreview="false"`),
    // which produces stray attributes in SSR output and triggers Vue hydration warnings.
    const EXCLUDED_FROM_WRAPPER = new Set([
      "modelValue",
      "disabled",
      "placeholder",
      "color",
      "theme",
      "size",
      "borderRadius",
      "ui",
      // Input-only props that InputWrapper does not declare:
      "showCharLimit",
      "isDark",
      "locale",
      "isAdminPreview",
      // InputWrapper resolves the presentation style from
      // `inject('formPresentationStyle')`, so forwarding the prop would only
      // put `presentation="classic"` back on its root <div>.
      "presentation",
    ])
    Object.keys(inputProps).forEach((key) => {
      if (!EXCLUDED_FROM_WRAPPER.has(key)) {
        wrapperProps[key] = props[key]
      }
    })
    // Add resolved theme values to wrapper props
    wrapperProps.theme = resolvedTheme.value
    wrapperProps.size = resolvedSize.value
    wrapperProps.borderRadius = resolvedBorderRadius.value
    wrapperProps.form = resolvedForm.value
    return wrapperProps
  })

  // CENTRALIZED VARIANTS: Single computed property for all tailwind-variants
  // Following Nuxt UI pattern: tv handles all merging via slot class parameter
  const ui = computed(() => {
    if (!composableOptions.variants) return {}
    
    // tv() slot functions handle ui merging via their class parameter
    // Components pass props.ui?.slots?.slotName via class: [ui.slot({ class: props.ui?.slots?.slotName })]
    return tv(composableOptions.variants, {
      twMerge: true  // Enabled by default, ensures conflict resolution
    })({
      theme: resolvedTheme.value,        // props.theme resolved with injection
      size: resolvedSize.value,
      borderRadius: resolvedBorderRadius.value,
      hasError: hasError.value,
      disabled: props.disabled,
      // Component-specific variants (e.g., loading, multiple, etc.)
      ...composableOptions.additionalVariants
    })
  })

  const onFocus = (event) => {
    context.emit('focus', event)
  }

  const onBlur = (event) => {
    context.emit('blur', event)
  }

  // Watch for changes in props.modelValue and update the local content
  watch(
    () => props.modelValue,
    (newValue) => {
      if (content.value !== newValue) {
        content.value = newValue
      }
    },
  )

  return {
    compVal,
    inputStyle,
    hasValidation,
    hasError,
    inputId,
    labelId,
    helpId,
    errorId,
    ariaDescribedBy,
    ariaInvalid,
    ariaRequired,
    requiredWord,
    fieldAriaLabel,
    inputWrapperProps,
    onFocus,
    onBlur,
    // Resolved theme values - available to all form input components
    resolvedTheme,
    resolvedSize,
    resolvedBorderRadius,
    resolvedForm,
    // Centralized UI variants - ready to use in templates
    ui,
  }
}
