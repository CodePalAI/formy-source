import { describe, expect, it } from 'vitest'
import { computed, nextTick, ref } from 'vue'
import { OTHER_OPTION_VALUE, useOtherOption } from '../../lib/forms/composables/useOtherOption.js'

/**
 * The contract this composable has to hold is narrow but load-bearing: an
 * "other" answer must reach the submission as a plain string, indistinguishable
 * from an answer that was on the list. Everything downstream — validation,
 * conditional logic, exports, Google Sheets — reads choice answers that way, and
 * leaking the sentinel into the data would break all of it at once.
 */
const OPTIONS = [
  { value: 'תלונה', name: 'תלונה' },
  { value: 'בקשה', name: 'בקשה' },
]

function harness(overrides = {}) {
  const answer = ref(overrides.initial ?? null)
  const compVal = computed({
    get: () => answer.value,
    set: (value) => { answer.value = value },
  })

  const props = {
    allowOther: true,
    otherLabel: 'אחר',
    options: OPTIONS,
    optionKey: 'value',
    displayKey: 'name',
    multiple: false,
    ...overrides.props,
  }

  return { answer, ...useOtherOption(props, compVal) }
}

describe('useOtherOption', () => {
  it('appends the other row last, so it never reads as one of the choices', () => {
    const { resolvedOptions } = harness()

    expect(resolvedOptions.value).toHaveLength(3)
    expect(resolvedOptions.value.at(-1).value).toBe(OTHER_OPTION_VALUE)
    expect(resolvedOptions.value.at(-1).name).toBe('אחר')
  })

  it('moves its own row out of the way of an option carrying the same value', () => {
    // Absurd to write by hand, but the list is author-controlled and an import,
    // a template or the AI generator can produce anything. A collision would
    // give two rows the same key and leave the real option unanswerable.
    const { resolvedOptions, selectionValue, otherOptionValue, answer, setOtherText } = harness({
      props: {
        options: [...OPTIONS, { value: OTHER_OPTION_VALUE, name: 'אפשרות מוזרה' }],
      },
    })

    expect(otherOptionValue.value).not.toBe(OTHER_OPTION_VALUE)
    expect(resolvedOptions.value.at(-1).value).toBe(otherOptionValue.value)

    // The owner's option still selects itself.
    selectionValue.value = OTHER_OPTION_VALUE
    expect(answer.value).toBe(OTHER_OPTION_VALUE)

    selectionValue.value = otherOptionValue.value
    setOtherText('משהו')
    expect(answer.value).toBe('משהו')
  })

  it('leaves the list and the answer alone when the row is turned off', () => {
    const { resolvedOptions, selectionValue, answer } = harness({
      props: { allowOther: false },
    })

    expect(resolvedOptions.value).toHaveLength(2)

    selectionValue.value = 'בקשה'
    expect(answer.value).toBe('בקשה')
  })

  it('stores no answer until something is typed, so a required field still blocks', () => {
    const { selectionValue, answer, isOtherSelected } = harness()

    selectionValue.value = OTHER_OPTION_VALUE

    expect(isOtherSelected.value).toBe(true)
    // Writing the sentinel here would let a required field pass on a
    // placeholder nobody answered.
    expect(answer.value).toBeNull()
  })

  it('stores the typed text as the answer', () => {
    const { selectionValue, setOtherText, answer } = harness()

    selectionValue.value = OTHER_OPTION_VALUE
    setOtherText('בקשת החזר')

    expect(answer.value).toBe('בקשת החזר')
  })

  it('keeps the other row lit while the typed text is the answer', () => {
    const { selectionValue, setOtherText, isOtherSelected } = harness()

    selectionValue.value = OTHER_OPTION_VALUE
    setOtherText('בקשת החזר')

    expect(selectionValue.value).toBe(OTHER_OPTION_VALUE)
    expect(isOtherSelected.value).toBe(true)
  })

  it('drops the typed text when a listed option is chosen instead', () => {
    const { selectionValue, setOtherText, answer, isOtherSelected } = harness()

    selectionValue.value = OTHER_OPTION_VALUE
    setOtherText('בקשת החזר')
    selectionValue.value = 'תלונה'

    expect(answer.value).toBe('תלונה')
    expect(isOtherSelected.value).toBe(false)
  })

  it('clears the answer when the text is emptied again', () => {
    const { selectionValue, setOtherText, answer } = harness()

    selectionValue.value = OTHER_OPTION_VALUE
    setOtherText('בקשת החזר')
    setOtherText('')

    expect(answer.value).toBeNull()
  })

  it('reopens the box for an answer restored from a draft or a prefill', () => {
    // An answer matching no option can only have come from the other box, so
    // nothing extra needs persisting for a half-finished form to come back the
    // way it was left.
    const { isOtherSelected, otherText, selectionValue } = harness({ initial: 'משהו אחר' })

    expect(isOtherSelected.value).toBe(true)
    expect(otherText.value).toBe('משהו אחר')
    expect(selectionValue.value).toBe(OTHER_OPTION_VALUE)
  })

  it('treats a restored listed answer as an ordinary choice', () => {
    const { isOtherSelected, selectionValue } = harness({ initial: 'תלונה' })

    expect(isOtherSelected.value).toBe(false)
    expect(selectionValue.value).toBe('תלונה')
  })

  describe('multi-select', () => {
    const multi = (overrides = {}) => harness({
      props: { multiple: true },
      initial: overrides.initial ?? [],
      ...overrides,
    })

    it('carries the typed text alongside the ticked options', () => {
      const { selectionValue, setOtherText, answer } = multi()

      selectionValue.value = ['תלונה', OTHER_OPTION_VALUE]
      setOtherText('בקשת החזר')

      expect(answer.value).toEqual(['תלונה', 'בקשת החזר'])
    })

    it('counts nothing for an other row with an empty box', () => {
      const { selectionValue, answer } = multi()

      selectionValue.value = ['תלונה', OTHER_OPTION_VALUE]

      expect(answer.value).toEqual(['תלונה'])
    })

    it('removes only the typed text when the other row is unticked', () => {
      const { selectionValue, setOtherText, answer } = multi()

      selectionValue.value = ['תלונה', OTHER_OPTION_VALUE]
      setOtherText('בקשת החזר')
      selectionValue.value = ['תלונה']

      expect(answer.value).toEqual(['תלונה'])
    })

    it('reopens the box for a restored answer holding an unlisted value', () => {
      const { isOtherSelected, otherText, selectionValue } = multi({
        initial: ['בקשה', 'משהו אחר'],
      })

      expect(isOtherSelected.value).toBe(true)
      expect(otherText.value).toBe('משהו אחר')
      expect(selectionValue.value).toEqual(['בקשה', OTHER_OPTION_VALUE])
    })

    it('never lets the sentinel reach the answer', () => {
      const { selectionValue, setOtherText, answer } = multi()

      selectionValue.value = ['תלונה', OTHER_OPTION_VALUE]
      setOtherText('בקשת החזר')

      expect(answer.value).not.toContain(OTHER_OPTION_VALUE)
    })

    it('does not adopt a listed option the typed text passes through', () => {
      const { selectionValue, setOtherText, answer } = multi()

      selectionValue.value = [OTHER_OPTION_VALUE]

      // Typing "תלונה חוזרת" goes through "תלונה", which is on the list. Judged
      // by membership alone that keystroke is indistinguishable from a ticked
      // option — it would be adopted, kept for good, and submitted as a choice
      // the respondent never made.
      for (const text of ['ת', 'תל', 'תלו', 'תלונ', 'תלונה', 'תלונה ', 'תלונה חוזרת']) {
        setOtherText(text)
      }

      expect(answer.value).toEqual(['תלונה חוזרת'])
    })

    it('lets a ticked option be unticked while the same word sits in the box', () => {
      const { selectionValue, setOtherText, answer } = multi()

      selectionValue.value = ['תלונה', OTHER_OPTION_VALUE]
      setOtherText('תלונה')

      // Both are legitimately in the answer, and unticking the row must remove
      // the tick rather than bounce back off the identical typed text.
      expect(answer.value).toEqual(['תלונה', 'תלונה'])

      selectionValue.value = [OTHER_OPTION_VALUE]
      expect(answer.value).toEqual(['תלונה'])
    })

    it('keeps a ticked option when the typed text is the very same word', () => {
      const { selectionValue, setOtherText, answer } = multi()

      selectionValue.value = ['תלונה', OTHER_OPTION_VALUE]
      setOtherText('תלונה')

      // Both are legitimately in the answer. Removing the typed text by
      // membership rather than by identity would take the tick with it, and the
      // respondent would watch their own choice disappear as they typed.
      expect(answer.value).toEqual(['תלונה', 'תלונה'])

      setOtherText('תלונה חוזרת')
      expect(answer.value).toEqual(['תלונה', 'תלונה חוזרת'])
    })

    it('counts an other row with an empty box as no answer at all', () => {
      const { selectionValue, setOtherText, answeredCount } = multi()

      selectionValue.value = ['תלונה', OTHER_OPTION_VALUE]

      // Counting the lit rows would tell a respondent a min_selection of 2 was
      // met while the submission carried one answer — and the server, which
      // counts the answer, would reject it with nothing on screen to explain.
      expect(answeredCount.value).toBe(1)

      setOtherText('בקשת החזר')
      expect(answeredCount.value).toBe(2)
    })

    it('reserves the slot the other box is about to fill', () => {
      const { selectionValue, answeredCount, claimedCount } = multi({
        props: { multiple: true, maxSelection: 2 },
      })

      selectionValue.value = ['תלונה', OTHER_OPTION_VALUE]

      // The caption and min_selection still describe what will be submitted…
      expect(answeredCount.value).toBe(1)
      // …but the last slot is spoken for, so it cannot be spent on a listed
      // option while the respondent is still typing into the box.
      expect(claimedCount.value).toBe(2)
    })

    it('keeps what was typed when the cap kept it out of the answer', async () => {
      const { selectionValue, setOtherText, answer, otherText, isOtherSelected } = multi({
        props: { multiple: true, maxSelection: 2 },
      })

      // The state a stored draft can still arrive in: both slots answered and
      // the other row lit. Typing used to write nothing, and the watch that
      // closes an externally-dropped answer then wiped the box on the first
      // keystroke — the row vanished under the cursor.
      answer.value = ['תלונה', 'בקשה']
      selectionValue.value = ['תלונה', 'בקשה', OTHER_OPTION_VALUE]

      setOtherText('אחר')
      await nextTick()

      expect(otherText.value).toBe('אחר')
      expect(isOtherSelected.value).toBe(true)
      expect(answer.value).toEqual(['תלונה', 'בקשה'])
    })

    it('closes the box when its answer is taken away from outside', async () => {
      const { selectionValue, setOtherText, answer, isOtherSelected, otherText } = multi()

      selectionValue.value = ['תלונה', OTHER_OPTION_VALUE]
      setOtherText('בקשת החזר')

      // Option-level conditions can drop an answer that is no longer on offer,
      // and a typed answer looks the same as a chosen one to whatever drops it.
      // Left alone, the row stayed lit with the text still in the box while the
      // stored answer was already gone.
      answer.value = ['תלונה']
      await nextTick()

      expect(isOtherSelected.value).toBe(false)
      expect(otherText.value).toBe('')
    })

    it('knows whether unticking a row would cost an answer', () => {
      const { selectionValue, setOtherText, contributesToAnswer } = multi()

      selectionValue.value = [OTHER_OPTION_VALUE]
      expect(contributesToAnswer(OTHER_OPTION_VALUE)).toBe(false)

      setOtherText('בקשת החזר')
      expect(contributesToAnswer(OTHER_OPTION_VALUE)).toBe(true)
      expect(contributesToAnswer('תלונה')).toBe(true)
    })
  })
})
