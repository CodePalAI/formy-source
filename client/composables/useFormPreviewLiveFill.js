/**
 * useFormPreviewLiveFill — mirror the builder's אינטרנט preview into its PDF preview.
 *
 * The form editor shows one form two ways: a live web preview the author can
 * actually type into, and a printable PDF page. Until this existed the PDF page
 * could only ever answer "what does my form look like empty?", which is the
 * less interesting half of the question. This composable carries whatever the
 * author types in the web preview over to the PDF document.
 *
 * The answers live inside the web preview's own form manager, so the caller
 * passes a ref to that manager's data and this takes care of the three rules
 * that keep the mirror honest:
 *
 *   1. **Nothing is mirrored until a person actually fills something in.**
 *      A form manager at rest already reports prefills, default values and URL
 *      params, and it keeps writing to itself long after mount: it re-stamps
 *      prefills when the author edits one in the field sidebar, re-derives
 *      computed fields when their formula changes, and rebuilds its structure
 *      when the presentation style changes. None of that is a fill, and
 *      printing it would silently turn a blank printable page into a pre-filled
 *      one for an author who never touched the web preview.
 *
 *      Two conditions therefore have to hold before anything is mirrored: the
 *      data must differ from the baseline captured at rest, *and* the person
 *      must have been working in the web preview — rather than in the editor
 *      around it — just before it changed (see `noteUserInput()`,
 *      `noteRelatedInput()` and `noteForeignInput()`). Diffing alone can't tell
 *      a keystroke from the editor writing into the preview: they are identical
 *      from here.
 *   2. **Writes are debounced.** The PDF document is a computed over this
 *      state and rebuilding it re-paginates the whole form, so a burst of
 *      keystrokes must repaginate once, not once per character.
 *   3. **An absent manager never clears the fill.** The web preview is kept
 *      mounted with `v-show`, but HMR and form swaps can still drop it for a
 *      tick; letting that flush an empty map would wipe the page the author is
 *      looking at.
 */

import { computed, onScopeDispose, watch } from 'vue'

import { useWorkingFormStore } from '~/stores/working_form'

const DEFAULT_DEBOUNCE_MS = 140
/**
 * How long after an input event a data change still counts as that input's
 * doing.
 *
 * Only a backstop: the caller's engaged/foreign classification does the real
 * work, and it already ends an engagement the moment the author touches the
 * editor. This just bounds how long an interaction stays attributable, and it
 * has to outlast the slowest control that reports its value asynchronously — a
 * barcode scanned through the camera, a file chosen in an OS dialog — because
 * only the *first* value ever consults it. Once a fill has started the mirror
 * is latched and this is not read again.
 */
const DEFAULT_INPUT_GRACE_MS = 30_000
/**
 * Order-independent fingerprint of an answer map. Only used to tell "still the
 * pristine form" from "the author has started filling it in", and only until
 * that first edit, so the stringify cost is bounded.
 *
 * @returns {string|null} `null` when the payload can't be serialized (a File in
 *   an upload field, a cyclic value) — treated as a change rather than as
 *   "nothing happened".
 */
function answersSignature(data) {
  try {
    return JSON.stringify(Object.keys(data).sort().map(key => [key, data[key]]))
  } catch {
    return null
  }
}

/**
 * A value a field carries without anyone having answered it.
 *
 * Several inputs write into the manager from their own `mounted()` hook with no
 * user action at all: a checkbox and a toggle stamp `false`, a rating and a
 * slider stamp `0`. On screen those read as *unanswered* — an empty box, an
 * unlit star — but on paper they are indistinguishable from a deliberate
 * answer, and the renderers duly tick "לא" and light the first scale pill. A
 * blank printable form must not assert a negative answer nobody gave.
 */
function isUnansweredSentinel(value) {
  if (value === undefined || value === null || value === '' || value === false || value === 0) return true
  if (Array.isArray(value)) return value.length === 0
  if (value instanceof Date) return false
  if (typeof value === 'object') return Object.keys(value).length === 0
  return false
}

/**
 * @param {import('vue').Ref<object|null>} source Live answer map from the web
 *   preview's form manager, or `null` while no manager is mounted.
 * @param {{ debounceMs?: number, inputGraceMs?: number,
 *   derivedKeys?: import('vue').Ref<Iterable<string>|null> }} [options]
 *   `derivedKeys` names fields whose value is *derived* rather than entered —
 *   computed fields. Nothing stamps those from a `mounted()` hook, and the web
 *   pane renders a derived zero as a real read-out (`00:00`, `סה"כ 0 ₪`), so the
 *   sentinel rule below must not apply to them.
 */
export function useFormPreviewLiveFill(source, {
  debounceMs = DEFAULT_DEBOUNCE_MS,
  inputGraceMs = DEFAULT_INPUT_GRACE_MS,
  derivedKeys = null,
} = {}) {
  const workingFormStore = useWorkingFormStore()

  let syncTimer = null
  // Fingerprint of the pristine (prefilled-but-untouched) data, whether we have
  // one yet, and whether the author has since moved away from it.
  let baseline = null
  let baselineCaptured = false
  let started = false
  // Which fields already held a real answer at rest. Kept as a key set rather
  // than a snapshot of the values because the manager mutates its data in
  // place: a live reference would silently re-answer the question later.
  let baselineAnswered = new Set()
  // Whether the person is working in the web preview (as opposed to the editor
  // around it), and when they last did something there. Data that changes
  // without both is the editor writing into the preview, not a fill.
  let engaged = false
  let lastUserInputAt = 0

  // Whether any change waiting on the debounce was made by the author rather
  // than by the editor. Decided when the change is *observed*, which is the
  // moment closest to the input that caused it — by the time the debounce
  // elapses the author may already have clicked away to the PDF tab, which
  // would otherwise read as "not engaged" and swallow the fill they just made.
  let pendingUserDriven = false

  const answers = computed(() => workingFormStore.previewAnswers)
  const answerCount = computed(() => workingFormStore.previewAnswerCount)
  const hasAnswers = computed(() => answerCount.value > 0)

  /**
   * Answers in the shape `buildPdfDocument` reads, or `null` when the author
   * hasn't filled anything in — which keeps an untouched PDF tab rendering
   * exactly the blank form it rendered before this feature existed.
   */
  const submission = computed(() => (hasAnswers.value ? { data: answers.value } : null))

  function cancelPending() {
    if (syncTimer === null) return
    clearTimeout(syncTimer)
    syncTimer = null
  }

  function discardPending() {
    cancelPending()
    pendingUserDriven = false
  }

  /**
   * Is the change being observed right now the author's doing?
   *
   * Answered at observation time and remembered, never re-asked later: see
   * `pendingUserDriven`.
   */
  function changeIsUserDriven() {
    return engaged && lastUserInputAt !== 0 && Date.now() - lastUserInputAt <= inputGraceMs
  }

  /**
   * Remember which fields arrived already answered, so a value that is only a
   * mount-time sentinel can be told apart from one the author later chose.
   */
  function captureBaselineAnswered(data) {
    baselineAnswered = new Set(
      Object.keys(data).filter(key => !isUnansweredSentinel(data[key])),
    )
  }

  /**
   * Fields whose value the form derives rather than the respondent enters.
   * Read fresh each time: the author can add or retype a formula mid-session.
   */
  function derivedKeySet() {
    const keys = typeof derivedKeys === 'function' ? derivedKeys() : derivedKeys?.value
    if (!keys) return null
    return keys instanceof Set ? keys : new Set(keys)
  }

  /**
   * What the author actually filled in.
   *
   * Everything on screen is mirrored — prefills included, because what the
   * author sees is what they expect to print — *except* fields still sitting on
   * an unanswered sentinel they never chose. A field that arrived answered and
   * has since been cleared keeps its cleared value: that erasure is a real edit.
   *
   * Derived fields are exempt: a computed field is absent from the map until it
   * first resolves, so it can never be in `baselineAnswered`, and a computed
   * zero is a read-out the web pane displays — not an untouched control.
   */
  function fillOf(data) {
    const derived = derivedKeySet()
    const out = {}
    for (const [key, value] of Object.entries(data)) {
      if (isUnansweredSentinel(value)
        && !baselineAnswered.has(key)
        && !derived?.has(key)) continue
      out[key] = value
    }
    return out
  }

  function sync() {
    const data = source.value
    const userDriven = pendingUserDriven
    pendingUserDriven = false
    if (!data) return

    if (!started) {
      const signature = answersSignature(data)
      if (signature !== null && signature === baseline) return

      if (!userDriven) {
        // Nobody was filling the preview in, so this is the editor writing into
        // it — a prefill the author just configured, a re-derived computed
        // field, a rebuilt structure. Adopt it as the new pristine state.
        baseline = signature
        baselineCaptured = true
        captureBaselineAnswered(data)
        return
      }
      started = true
    }

    workingFormStore.setPreviewAnswers(fillOf(data))
  }

  /** Sync immediately, skipping the debounce. */
  function flush() {
    cancelPending()
    sync()
  }

  /** Treat the manager's current data as the pristine, unfilled starting point. */
  function rebaseline() {
    discardPending()
    started = false
    engaged = false
    lastUserInputAt = 0
    const data = source.value
    baselineCaptured = !!data
    baseline = data ? answersSignature(data) : null
    if (data) captureBaselineAnswered(data)
    else baselineAnswered = new Set()
  }

  /**
   * Record that someone just interacted with the web preview itself.
   *
   * This is the whole difference between "a person filled a field in" and "the
   * editor wrote into the preview". The form manager writes to its own data for
   * several reasons that have nothing to do with the person at the keyboard — a
   * prefill re-stamped when its configuration changes, a computed field
   * re-derived when its formula changes, a structure rebuilt when the
   * presentation style changes — and every one of those is byte-for-byte
   * indistinguishable, at this level, from a keystroke. Asking where the hands
   * are separates them without having to enumerate the writers.
   */
  function noteUserInput() {
    engaged = true
    lastUserInputAt = Date.now()
  }

  /**
   * Record an interaction that belongs to whatever opened it — a select popover
   * or date picker, which render in a layer teleported out of the preview. It
   * keeps an existing engagement alive (browsing a long option list can take a
   * while) but never creates one, so the editor's own dropdowns can't pass for
   * the preview.
   */
  function noteRelatedInput() {
    if (engaged) lastUserInputAt = Date.now()
  }

  /**
   * Record an interaction with the editor around the preview. The author has
   * gone back to authoring, so whatever the manager writes next — a re-stamped
   * prefill, a re-derived computed field — is the editor's doing, not a fill.
   */
  function noteForeignInput() {
    engaged = false
  }

  /** Drop the mirrored fill and start watching for a fresh one. */
  function discard() {
    discardPending()
    started = false
    baselineCaptured = false
    baseline = null
    baselineAnswered = new Set()
    engaged = false
    lastUserInputAt = 0
    workingFormStore.clearPreviewAnswers()
  }

  const stop = watch(source, (data) => {
    // Decided here, not in `sync()`: this runs synchronously with the data
    // change, so it still knows whether the author was filling the form in.
    // Sticky across a debounce window — one real keystroke makes the whole
    // batch a fill, prefills folded in with it, because what is on screen is
    // what the author expects to print.
    if (!started) pendingUserDriven = pendingUserDriven || changeIsUserDriven()

    cancelPending()
    if (!data) return
    if (!baselineCaptured && !started) {
      pendingUserDriven = false
      // First data the manager ever reports: the pristine form, not a fill.
      // Flagged separately from `baseline` itself, which is legitimately null
      // for a payload that can't be fingerprinted.
      baselineCaptured = true
      baseline = answersSignature(data)
      captureBaselineAnswered(data)
      return
    }
    syncTimer = setTimeout(() => {
      syncTimer = null
      sync()
    }, debounceMs)
  }, { deep: true })

  // Usually the manager mounts after this runs, so the watcher above captures
  // the baseline. Capture it here too for the case where the source already has
  // data — otherwise the author's first edit would be mistaken for the pristine
  // form and swallowed.
  rebaseline()

  onScopeDispose(cancelPending)

  return {
    answers,
    answerCount,
    hasAnswers,
    submission,
    flush,
    rebaseline,
    noteUserInput,
    noteRelatedInput,
    noteForeignInput,
    discard,
    stop,
  }
}
