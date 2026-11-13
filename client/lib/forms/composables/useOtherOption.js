import { computed, ref, watch } from "vue"
import { fieldDir } from "../../bidi.js"

/**
 * The value the list carries for the "other" row.
 *
 * It never reaches the submission: the answer stored for an "other" choice is
 * the text the respondent typed, exactly as if it had been an option all along.
 * Keeping the sentinel out of the data is what lets everything downstream —
 * conditional logic, computed fields, exports, Google Sheets, the results table
 * — go on treating a choice answer as a plain string.
 *
 * Prefixed and improbable on purpose: it shares a namespace with option values
 * that form owners write by hand.
 */
export const OTHER_OPTION_VALUE = "__formy_other_option__"

const isBlank = (value) =>
  value === null || value === undefined || value === ""
/**
 * Adds an "other, please specify" row to a choice field.
 *
 * The row is a normal option as far as the list is concerned, so selection,
 * keyboard navigation, min/max counting and images keep working untouched. Only
 * the *value* is translated: picking the row turns the answer into whatever is
 * typed in the box it reveals, and picking anything else takes the answer back.
 *
 * The two states are deliberately not stored separately. Which row is lit up is
 * derived from the answer itself — an answer that matches no option can only
 * have come from the other box — so a half-finished submission restored from
 * storage, a URL prefill, or a value set by logic all reopen the box with the
 * text already in it, with nothing extra to persist.
 *
 * @param {object} props     the host component's props (allowOther, otherLabel, options, optionKey, displayKey, multiple)
 * @param {import('vue').WritableComputedRef} compVal the field's answer, from useFormInput
 */
export function useOtherOption(props, compVal) {
  const otherText = ref("")
  const otherPicked = ref(false)

  /** Whether a list of answers has already used up `max_selection`. */
  const atCap = (values) =>
    Boolean(props.maxSelection) && (Array.isArray(values) ? values.length : 0) >= props.maxSelection

  /**
   * The "other" row carries no image of its own, so a list rendered as images
   * would show it as an unlabelled placeholder. That is a rendering problem and
   * it is answered here, at render time — rather than by writing `false` into
   * the author's stored setting, which lost the setting for good the moment
   * they tried images out.
   */
  const enabled = computed(
    () => props.allowOther === true && props.optionDisplayMode !== "image_only"
  )

  const optionValues = computed(
    () => new Set((props.options ?? []).map((option) => option?.[props.optionKey]))
  )

  /**
   * The value standing in for the row, moved out of the way if a form owner
   * happens to have an option carrying it.
   *
   * That is an absurd option to write by hand, but the list is author-controlled
   * and an import, a template or the AI generator can produce anything. A
   * collision would give two rows the same key, make the real option select the
   * box instead of itself, and leave that option unanswerable — so the sentinel
   * yields rather than the owner's data.
   */
  const sentinel = computed(() => {
    let candidate = OTHER_OPTION_VALUE

    while (optionValues.value.has(candidate)) {
      candidate = `${candidate}_`
    }

    return candidate
  })

  const resolvedOptions = computed(() => {
    if (!enabled.value) return props.options ?? []

    // Always last, and appended after any shuffle the caller applied: "other"
    // reads as the end of a list, never as one of the choices on offer.
    return [
      ...(props.options ?? []),
      {
        [props.optionKey]: sentinel.value,
        [props.displayKey ?? "name"]: props.otherLabel,
        isOtherOption: true,
      },
    ]
  })

  /**
   * The ticked options, with the typed answer taken back out.
   *
   * Removing it by *identity* rather than by "keep everything that is a listed
   * option" matters more than it looks: the text is rebuilt on every keystroke,
   * and someone typing "Red and Blue" passes through "Red" on the way. Judged
   * by membership alone, that keystroke is indistinguishable from a ticked
   * "Red" — it would be adopted as one, stay in the answer for good, and appear
   * in the submission as an option the respondent never chose.
   *
   * One occurrence, so a respondent who has genuinely ticked "Red" *and* typed
   * "Red" keeps the tick.
   */
  const listedSelection = () => {
    const current = Array.isArray(compVal.value) ? [...compVal.value] : []

    if (!isBlank(otherText.value)) {
      const written = current.indexOf(otherText.value)
      if (written !== -1) current.splice(written, 1)
    }

    return current.filter((value) => optionValues.value.has(value))
  }

  /**
   * Answers that are not one of the offered options — which is what an "other"
   * answer looks like once it has been stored.
   */
  const strayValues = computed(() => {
    if (!enabled.value) return []

    const current = compVal.value

    if (props.multiple) {
      return (Array.isArray(current) ? current : []).filter(
        (value) => !isBlank(value) && !optionValues.value.has(value)
      )
    }

    return isBlank(current) || optionValues.value.has(current) ? [] : [current]
  })

  const isOtherSelected = computed(
    () => enabled.value && (otherPicked.value || strayValues.value.length > 0)
  )

  /**
   * How many answers the field actually holds.
   *
   * Not the same as how many rows are lit: an "other" row with an empty box is
   * lit and answers nothing. Counting the lit rows instead would tell a
   * respondent that a `min_selection` of 2 was met while the submission carried
   * one answer — and the server, which counts the answer, would reject it with
   * nothing on screen to explain why.
   */
  const answeredCount = computed(() => {
    if (props.multiple) return Array.isArray(compVal.value) ? compVal.value.length : 0

    return isBlank(compVal.value) ? 0 : 1
  })

  /**
   * Whether toggling this row off would take an answer away with it.
   */
  const contributesToAnswer = (value) => {
    if (value === sentinel.value) return !isBlank(otherText.value)

    return true
  }

  /**
   * How many slots are spoken for against `max_selection`.
   *
   * A lit "other" row answers nothing yet, but the respondent has committed the
   * slot the box is about to fill. Counting answers alone let them spend the
   * last slot on a listed option while the box was still open, and the answer
   * they then typed had nowhere to go: it was dropped, and the row it was typed
   * into closed itself on the first keystroke.
   *
   * `min_selection` and the "n selected" caption stay on `answeredCount` — they
   * describe what will be submitted, and an empty box submits nothing.
   */
  const claimedCount = computed(() => {
    if (!props.multiple) return answeredCount.value

    const reserved = isOtherSelected.value && isBlank(otherText.value) ? 1 : 0

    return answeredCount.value + reserved
  })

  /**
   * What the list should show as chosen, with the sentinel standing in for a
   * typed answer.
   */
  const selectionValue = computed({
    get: () => {
      if (!enabled.value) return compVal.value

      if (props.multiple) {
        const chosen = listedSelection()

        return isOtherSelected.value ? [...chosen, sentinel.value] : chosen
      }

      return isOtherSelected.value ? sentinel.value : compVal.value
    },
    set: (next) => {
      if (!enabled.value) {
        compVal.value = next
        return
      }

      if (props.multiple) {
        const selected = Array.isArray(next) ? next : []
        const picked = selected.includes(sentinel.value)

        const chosen = selected.filter((value) => value !== sentinel.value)

        compVal.value =
          picked && !isBlank(otherText.value)
            ? [...chosen, otherText.value]
            : chosen

        otherPicked.value = picked
        if (!picked) otherText.value = ""

        return
      }

      const picked = next === sentinel.value

      otherPicked.value = picked
      if (!picked) otherText.value = ""

      // Deliberately left empty until something is typed. An "other" with no
      // text is not an answer, and writing the sentinel here would let a
      // required field pass with a placeholder.
      compVal.value = picked ? (otherText.value || null) : next
    },
  })

  const setOtherText = (text) => {
    // Read the ticked options against the text still in the answer, then swap
    // in the new one.
    const chosen = props.multiple ? listedSelection() : null

    otherText.value = text ?? ""
    otherPicked.value = true

    if (props.multiple) {
      // The row is already lit, so nothing greys it out — but the text is what
      // turns it into an answer, and that answer has to obey the same limit as
      // every other. Without this the field accepts a selection the server then
      // refuses, and its own counter reads "3 of max 2".
      const overMax = atCap(chosen)

      compVal.value = isBlank(otherText.value) || overMax
        ? chosen
        : [...chosen, otherText.value]

      return
    }

    compVal.value = isBlank(otherText.value) ? null : otherText.value
  }

  // Re-open the box for an answer that arrived from somewhere other than this
  // component — a restored draft, a URL prefill, a value written by logic.
  watch(
    strayValues,
    (stray) => {
      if (stray.length === 0) return
      if (otherText.value === stray[0]) return

      otherText.value = stray[0]
      otherPicked.value = true
    },
    { immediate: true }
  )

  // And close it again when the answer it produced is taken away from outside.
  //
  // Option-level conditions can drop an answer that is no longer on offer, and
  // a typed answer is indistinguishable from a chosen one to whatever does the
  // dropping. Left alone, the row stayed lit with the text still rendered in
  // the box while the stored answer was already gone — so a required field
  // reported itself unanswered over a box the respondent could see they had
  // filled in.
  watch(
    () => compVal.value,
    (current) => {
      if (!enabled.value || isBlank(otherText.value)) return

      const stillThere = props.multiple
        ? (Array.isArray(current) ? current : []).includes(otherText.value)
        : current === otherText.value

      if (stillThere) return

      // A cap that kept the typed answer out is not the answer being taken
      // away: the box still holds what the respondent wrote, and closing it
      // here would erase it on the first keystroke.
      if (props.multiple && atCap(current)) return

      otherText.value = ""
      otherPicked.value = false
    }
  )

  // The written answer reads in its own language once there is one, and in
  // the form's direction while the box is empty.
  const otherTextDir = computed(() => fieldDir(otherText.value))

  return {
    resolvedOptions,
    selectionValue,
    isOtherSelected,
    otherText,
    otherTextDir,
    setOtherText,
    answeredCount,
    claimedCount,
    contributesToAnswer,
    otherOptionValue: sentinel,
  }
}

/**
 * Props every choice input needs to render the row. Kept here so the dropdown
 * and the radio/checkbox renderer cannot drift apart.
 */
export const otherOptionProps = {
  allowOther: { type: Boolean, default: false },
  otherLabel: { type: String, default: "" },
  otherPlaceholder: { type: String, default: "" },
}
