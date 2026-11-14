import { generateUUID } from '../utils.js'

export function renameSelectOption(options, index, name) {
  return options.map((option, optionIndex) => optionIndex === index
    ? { ...option, name }
    : option)
}

export function appendSelectOption(options, labelPrefix, idFactory = generateUUID) {
  const existingNames = new Set(options.map(option => option.name))
  let counter = options.length + 1
  let name = `${labelPrefix} ${counter}`
  while (existingNames.has(name)) {
    counter++
    name = `${labelPrefix} ${counter}`
  }

  return [...options, { id: idFactory(), name, image: null }]
}
/**
 * Turn the one-option-per-line textarea into option records.
 *
 * Authors build these lists by pasting a column out of Sheets or Excel, which
 * arrives with CRLF endings and often a stray blank line. Splitting on "\n"
 * alone left an invisible carriage return on every name, so a logic condition
 * written against the option no longer matched it, and a blank line became an
 * option with no name that the API rejects on save.
 *
 * Every keystroke in that textarea rebuilds the whole list, so `previousOptions`
 * carries per-option state across by label — the score, any conditions, and the
 * image. Without it, fixing one typo in a scored question resets the entire
 * points table, and fixing one in a cascading question silently removes every
 * condition on the field.
 */
export function parseSelectOptionLines(text, previousOptions = []) {
  const previousByName = new Map(
    (Array.isArray(previousOptions) ? previousOptions : [])
      .filter(option => option && typeof option.name === 'string')
      .map(option => [option.name, option]),
  )

  return String(text ?? '')
    .split(/\r\n|\r|\n/)
    .map(line => line.trim())
    .filter(line => line !== '')
    .map(name => {
      const previous = previousByName.get(name)

      if (!previous) return { name, id: name }

      // Everything the textarea cannot express but the option still owns.
      // Rebuilding from the text alone wiped an option's conditions and its
      // image on the first keystroke of an unrelated typo fix — silently, with
      // no undo, changing what respondents are offered.
      const carried = { name, id: name }

      for (const key of ['score', 'conditions', 'image']) {
        if (key in previous) carried[key] = previous[key]
      }

      return carried
    })
}
