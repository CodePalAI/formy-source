import { repeaterFlag } from './repeater.js'

/**
 * Per-type input props for a field rendered *inside* a repeatable group.
 *
 * `BlockRenderer` decides these for top-level fields, and it decides a great
 * deal else besides — logic, computed values, option conditions, upload
 * contexts, payment amounts. The repeater state adapter handles scoped child
 * visibility and calculations separately; this module only supplies scalar
 * input props and never creates shared options or irreversible side effects.
 *
 * What must not diverge is the small stuff. A number child that loses its
 * `inputmode="decimal"` opens a full QWERTY keyboard on a phone; an email
 * child that loses `dir="ltr"` renders the address backwards inside an RTL
 * form. Those are the same bugs `BlockRenderer` already fixed once, so the
 * fixes are restated here rather than left to be rediscovered per entry.
 *
 * Pure and side-effect free, so it can be tested without mounting anything.
 */

/**
 * Which component renders a given child type.
 *
 * Returned as a name rather than a component so this module stays free of
 * Vue imports; the caller maps names to its own imports.
 */
export function repeaterChildComponent(field) {
  switch (field?.type) {
    case 'select':
      return 'SelectInput'
    case 'checkbox':
      return 'CheckboxInput'
    case 'date':
      return 'DateInput'
    case 'phone_number':
      return field?.use_simple_text_input ? 'TextInput' : 'PhoneInput'
    default:
      return 'TextInput'
  }
}

export function repeaterChildProps(field, options = {}) {
  const props = {}
  if (!field) return props

  const optionImagesEnabled = options.selectOptionImagesEnabled === true

  switch (field.type) {
    case 'select': {
      const mapped = Array.isArray(field.select?.options)
        ? field.select.options.map(option => ({
          name: option.name,
          value: option.name,
          ...(optionImagesEnabled && option.image ? { image: option.image } : {})
        }))
        : []

      props.options = mapped
      props.multiple = false
      props.allowCreation = repeaterFlag(field.allow_creation)
      props.allowOther = false
      // Short lists are faster to read than to filter, and a search box over
      // three options is noise. Same threshold as a top-level select.
      props.searchable = props.allowCreation || mapped.length > 4
      props.clearable = !field.required
      props.optionDisplayMode = optionImagesEnabled && field.option_display_mode
        ? field.option_display_mode
        : 'text_only'
      props.optionImageSize = optionImagesEnabled && field.option_image_size
        ? field.option_image_size
        : 'md'
      break
    }

    case 'number': {
      // Permissive on purpose: a number legitimately takes a sign and a
      // decimal separator, and both spellings of that separator are in use on
      // Hebrew keyboards.
      props.pattern = '-?[0-9]*[.,]?[0-9]*'
      props.inputmode = 'decimal'
      // A leading minus is neutral, so an RTL field shows `-5` as `5-`.
      props.dir = 'ltr'
      const min = Number.parseFloat(field.min_value)
      const max = Number.parseFloat(field.max_value)
      if (Number.isFinite(min)) props.min = min
      if (Number.isFinite(max)) props.max = max
      break
    }

    case 'email':
      props.nativeType = 'email'
      props.inputmode = 'email'
      props.autocapitalize = 'none'
      props.spellcheck = false
      // An address is a Latin run, and inside an RTL form the bidi algorithm
      // moves its trailing dot to the wrong end.
      props.dir = 'ltr'
      // No `autocomplete`: the browser would offer the same saved address for
      // every entry in the group, which is right for a single contact field
      // and wrong for a list of different people.
      break

    case 'url':
      // Deliberately not `type="url"`: browsers demand a scheme, so
      // `formy.co.il` would be marked invalid.
      props.inputmode = 'url'
      props.autocapitalize = 'none'
      props.spellcheck = false
      props.dir = 'ltr'
      break

    case 'phone_number':
      if (field.use_simple_text_input) {
        // No `pattern`: a plain-text phone field exists so the respondent can
        // write `050-123 4567` or `+972 50 1234567`.
        props.inputmode = 'tel'
        props.dir = 'ltr'
      } else {
        props.unavailableCountries = field.unavailable_countries ?? []
      }
      break

    case 'date':
      props.timeFormat = field.time_format
      if (field.with_time) props.withTime = true
      if (field.time_only) props.timeOnly = true
      if (field.disable_past_dates) props.disablePastDates = true
      else if (field.disable_future_dates) props.disableFutureDates = true
      break

    case 'text':
      if (Number.isFinite(Number.parseInt(field.max_char_limit, 10))) {
        props.maxCharLimit = Number.parseInt(field.max_char_limit, 10)
        props.showCharLimit = field.show_char_limit === true
      }
      break

    default:
      break
  }

  return props
}
