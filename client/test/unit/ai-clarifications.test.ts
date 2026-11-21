import { describe, it, expect } from 'vitest'
import {
  clarificationCoverImage,
  clarificationInstructions,
  composeClarificationPrompt,
  defaultClarificationAnswers,
  isClarificationUnchanged,
} from '../../lib/forms/aiClarifications'

/**
 * The two properties this feature's economics rest on:
 *
 *   1. Accepting the generator's recommendations costs nothing. The recommended
 *      option is what it already built, so there is nothing to apply — which is
 *      what makes the automatic mode free, and what makes showing the review
 *      screen by default safe.
 *   2. Changing three answers costs one request, not three.
 *
 * Both are easy to lose in a refactor and invisible when they break: the
 * feature keeps working, it just quietly starts billing for it.
 */

const signatureQuestion = () => ({
  header: 'חתימה',
  question: 'האם הלקוח צריך לחתום?',
  kind: 'choice',
  multi_select: false,
  options: [
    { label: 'כן', description: '', recommended: true, instruction: null },
    { label: 'לא', description: '', recommended: false, instruction: 'הסר את שדה החתימה' },
  ],
})

const collectQuestion = () => ({
  header: 'פרטים',
  question: 'מה עוד לאסוף?',
  kind: 'choice',
  multi_select: true,
  options: [
    { label: 'טלפון', description: '', recommended: true, instruction: null },
    { label: 'כתובת', description: '', recommended: false, instruction: 'הוסף שדה כתובת' },
    { label: 'תעודת זהות', description: '', recommended: false, instruction: 'הוסף שדה תעודת זהות' },
  ],
})

describe('clarification answers', () => {
  it('opens with every recommendation already chosen', () => {
    expect(defaultClarificationAnswers([signatureQuestion(), collectQuestion()])).toEqual([
      { optionIndexes: [0], freeText: '' },
      { optionIndexes: [0], freeText: '' },
    ])
  })

  it('treats the untouched defaults as no change at all', () => {
    const clarifications = [signatureQuestion(), collectQuestion()]
    const answers = defaultClarificationAnswers(clarifications)

    expect(clarifications.every((c, i) => isClarificationUnchanged(c, answers[i]))).toBe(true)
    expect(clarificationInstructions(clarifications, answers)).toEqual([])
  })

  it('collects only what the author actually changed', () => {
    const clarifications = [signatureQuestion(), collectQuestion()]
    const answers = defaultClarificationAnswers(clarifications)

    answers[0] = { optionIndexes: [1], freeText: '' }

    expect(clarificationInstructions(clarifications, answers)).toEqual(['הסר את שדה החתימה'])
  })

  it('gathers every ticked option of a multi-select', () => {
    const clarifications = [collectQuestion()]
    const answers = defaultClarificationAnswers(clarifications)

    answers[0] = { optionIndexes: [0, 1, 2], freeText: '' }

    expect(clarificationInstructions(clarifications, answers))
      .toEqual(['הוסף שדה כתובת', 'הוסף שדה תעודת זהות'])
  })

  // The author has said what they want in their own words; rephrasing it would
  // only lose information the model could have used.
  it('passes free text through with the question for context', () => {
    const clarifications = [signatureQuestion()]
    const answers = defaultClarificationAnswers(clarifications)

    answers[0] = { optionIndexes: [0], freeText: 'רק אם הסכום מעל 5000' }

    expect(clarificationInstructions(clarifications, answers))
      .toEqual(['האם הלקוח צריך לחתום? רק אם הסכום מעל 5000'])
  })

  it('counts free text as a change even when the choice is untouched', () => {
    const clarifications = [signatureQuestion()]
    const answers = defaultClarificationAnswers(clarifications)

    answers[0] = { optionIndexes: [0], freeText: 'משהו אחר' }

    expect(isClarificationUnchanged(clarifications[0], answers[0])).toBe(false)
    expect(isClarificationUnchanged(clarifications[0], { optionIndexes: [0], freeText: '   ' })).toBe(true)
  })
})

describe('composing the edit', function () {
  // Accepting every recommendation must produce nothing to send: this is what
  // makes the automatic mode free and the review screen safe to show by
  // default. If it ever produces a prompt, generation quietly starts costing
  // two requests instead of one, and nothing else would show it.
  it('has nothing to send when every recommendation stands', () => {
    const clarifications = [signatureQuestion(), collectQuestion()]
    const answers = defaultClarificationAnswers(clarifications)

    expect(composeClarificationPrompt(clarificationInstructions(clarifications, answers))).toBe('')
  })

  it('sends a single change as itself, not as a list of one', () => {
    expect(composeClarificationPrompt(['הסר את שדה החתימה'])).toBe('הסר את שדה החתימה')
  })

  // Numbered so the editor prompt, which is asked to satisfy every part of a
  // request, can count the parts.
  it('numbers several changes so none is overlooked', () => {
    expect(composeClarificationPrompt(['הסר חתימה', 'הוסף כתובת', 'הוסף סכום']))
      .toBe('1. הסר חתימה\n2. הוסף כתובת\n3. הוסף סכום')
  })
})

describe('cover images', () => {
  const coverQuestion = () => ({
    header: 'תמונת נושא',
    question: 'נוסיף תמונה בראש הטופס?',
    kind: 'image',
    multi_select: false,
    media_query: 'מצלמות אבטחה',
    media_query_en: 'security cameras',
    options: [
      { label: 'כן', description: '', recommended: true, instruction: null },
      { label: 'בלי תמונה', description: '', recommended: false, instruction: 'הסר את תמונת הנושא' },
    ],
  })

  it('reads back the picture the author picked', () => {
    const clarifications = [coverQuestion()]
    const answers = defaultClarificationAnswers(clarifications)
    answers[0].mediaUrl = 'https://images.unsplash.com/photo-1'

    expect(clarificationCoverImage(clarifications, answers)).toBe('https://images.unsplash.com/photo-1')
  })

  it('has no picture to apply when none was picked', () => {
    const clarifications = [coverQuestion()]

    expect(clarificationCoverImage(clarifications, defaultClarificationAnswers(clarifications))).toBeUndefined()
  })

  // The recommended answer says the form should have a cover image, not which
  // one — so choosing the picture completes that answer rather than departing
  // from it, and still has to register as something to apply.
  it('counts a picked picture as a change', () => {
    const clarification = coverQuestion()

    expect(isClarificationUnchanged(clarification, { optionIndexes: [0], freeText: '' })).toBe(true)
    expect(isClarificationUnchanged(clarification, {
      optionIndexes: [0],
      freeText: '',
      mediaUrl: 'https://images.unsplash.com/photo-1',
    })).toBe(false)
  })

  // A picture is a form attribute, not something to describe to a model.
  it('spends no request on a picture alone', () => {
    const clarifications = [coverQuestion()]
    const answers = defaultClarificationAnswers(clarifications)
    answers[0].mediaUrl = 'https://images.unsplash.com/photo-1'

    expect(clarificationInstructions(clarifications, answers)).toEqual([])
  })
})

/**
 * Three ways the picture and the multi-select could disagree with what the
 * screen says is about to happen. All were live bugs.
 */
describe('when an answer and its promise could diverge', () => {
  const coverQuestion = () => ({
    header: 'תמונת נושא',
    question: 'נוסיף תמונה בראש הטופס?',
    kind: 'image',
    multi_select: false,
    media_query: 'מצלמות אבטחה',
    media_query_en: 'security cameras',
    options: [
      { label: 'כן', description: '', recommended: true, instruction: null, undo_instruction: null },
      { label: 'בלי תמונה', description: '', recommended: false, instruction: 'הסר את תמונת הנושא', undo_instruction: null },
    ],
  })

  // The card keeps a picked picture across a change of mind so it is not lost
  // if the author goes back. That means the URL can outlive the decision to use
  // it — and `cover_picture` is set directly rather than through the model, so
  // it would beat the instruction telling the model to remove it.
  it('does not apply a picture the author then declined', () => {
    const clarifications = [coverQuestion()]
    const declined = [{ optionIndexes: [1], freeText: '', mediaUrl: 'https://images.unsplash.test/a.jpg' }]

    expect(clarificationInstructions(clarifications, declined)).toEqual(['הסר את תמונת הנושא'])
    expect(clarificationCoverImage(clarifications, declined)).toBeUndefined()
  })

  it('still applies one the author kept', () => {
    const clarifications = [coverQuestion()]
    const kept = [{ optionIndexes: [0], freeText: '', mediaUrl: 'https://images.unsplash.test/a.jpg' }]

    expect(clarificationCoverImage(clarifications, kept)).toBe('https://images.unsplash.test/a.jpg')
  })

  it('does not count a declined picture as a change', () => {
    const clarification = coverQuestion()

    expect(isClarificationUnchanged(clarification, {
      optionIndexes: [0],
      freeText: '',
      mediaUrl: 'https://images.unsplash.test/a.jpg',
    })).toBe(false)

    // Selecting "no image" is itself the change; the stale URL must not add a
    // second, contradictory one.
    expect(clarificationCoverImage([clarification], [{
      optionIndexes: [1],
      freeText: '',
      mediaUrl: 'https://images.unsplash.test/a.jpg',
    }])).toBeUndefined()
  })

  const collectQuestion = () => ({
    header: 'פרטים',
    question: 'מה עוד לאסוף?',
    kind: 'choice',
    multi_select: true,
    options: [
      { label: 'טלפון', description: '', recommended: true, instruction: null, undo_instruction: 'הסר את שדה הטלפון' },
      { label: 'כתובת', description: '', recommended: false, instruction: 'הוסף שדה כתובת', undo_instruction: null },
    ],
  })

  // A ticked answer describes something the form already has, so unticking it
  // is a request to take it out. Without an undo the screen said "we'll update
  // the form" and then sent nothing.
  it('removes what the author unticked', () => {
    const clarifications = [collectQuestion()]
    const unticked = [{ optionIndexes: [], freeText: '' }]

    expect(clarificationInstructions(clarifications, unticked)).toEqual(['הסר את שדה הטלפון'])
    expect(isClarificationUnchanged(clarifications[0], unticked[0])).toBe(false)
  })

  it('promises nothing when unticking cannot be carried out', () => {
    const noUndo = collectQuestion()
    noUndo.options[0].undo_instruction = null

    const unticked = { optionIndexes: [], freeText: '' }

    expect(clarificationInstructions([noUndo], [unticked])).toEqual([])
    // The screen must agree with that, or it offers to apply nothing.
    expect(isClarificationUnchanged(noUndo, unticked)).toBe(true)
  })

  it('never treats a still-ticked answer as removed', () => {
    const clarifications = [collectQuestion()]
    const both = [{ optionIndexes: [0, 1], freeText: '' }]

    expect(clarificationInstructions(clarifications, both)).toEqual(['הוסף שדה כתובת'])
  })

  // Single-select has nothing to untick, so an undo there would be an
  // instruction nobody can reach.
  it('ignores an undo on a single-choice question', () => {
    const single = {
      header: 'חתימה',
      question: 'לחתום?',
      kind: 'choice',
      multi_select: false,
      options: [
        { label: 'כן', description: '', recommended: true, instruction: null, undo_instruction: 'הסר חתימה' },
        { label: 'לא', description: '', recommended: false, instruction: 'הסר את שדה החתימה', undo_instruction: null },
      ],
    }

    expect(clarificationInstructions([single], [{ optionIndexes: [0], freeText: '' }])).toEqual([])
  })
})
