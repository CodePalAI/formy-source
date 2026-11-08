/**
 * A document answer as the reader meets it: the answer's paragraphs with
 * their quotes marked inline, the quotes grouped by the form they come from,
 * and the names of a form's other copies.
 *
 * The API leaves only ASCII marks `[n]`, each with its quote (`quotes[].n`),
 * and turns "[1, 3]" into "[1] [3]" itself.
 */

import { isolate } from '~/lib/studio/format'

const MARK = /\[(\d{1,3})\]/g

/**
 * The answer's paragraphs, each a list of pieces: `{ text }`, or a run of
 * marks `{ quotes, before, after }` where `[n]` names the answer's quotes. A
 * run holds the word before it and the punctuation after it, so a line never
 * breaks between a word and its mark. A mark with no quote is left out, and
 * the space it leaves before punctuation with it.
 */
export function answerParagraphs(text, quotes = []) {
  const byNumber = new Map((quotes ?? []).map(quote => [quote.n, quote]))

  return String(text ?? '')
    .split(/\n+/)
    .map(line => line.trim())
    .filter(Boolean)
    .map((line) => {
      const pieces = []
      const pushText = (value) => {
        if (!value) return
        const last = pieces[pieces.length - 1]
        if (last && 'text' in last) last.text += value
        else pieces.push({ text: value })
      }
      let cursor = 0
      for (const match of line.matchAll(MARK)) {
        pushText(line.slice(cursor, match.index))
        const quote = byNumber.get(Number(match[1]))
        if (quote) {
          const last = pieces[pieces.length - 1]
          if (last && 'text' in last) last.text = last.text.replace(/\s+$/, '')
          if (last?.quotes) last.quotes.push(quote)
          else pieces.push({ quotes: [quote], before: '', after: '' })
        }
        cursor = match.index + match[0].length
      }
      pushText(line.slice(cursor))

      pieces.forEach((piece) => {
        if ('text' in piece) piece.text = piece.text.replace(/\s+([.,;:!?])/g, '$1')
      })
      pieces.forEach((piece, index) => {
        if (!piece.quotes) return
        const previous = pieces[index - 1]
        const word = previous && 'text' in previous ? previous.text.match(/\S+$/) : null
        if (word) {
          piece.before = word[0]
          previous.text = previous.text.slice(0, -word[0].length)
        }
        const next = pieces[index + 1]
        const punctuation = next && 'text' in next ? next.text.match(/^[.,;:!?)\]״"'”’]+/) : null
        if (punctuation) {
          piece.after = punctuation[0]
          next.text = next.text.slice(punctuation[0].length)
        }
      })
      return pieces.filter(piece => piece.quotes || piece.text)
    })
    .filter(pieces => pieces.length)
}

/**
 * The quotes by the form they come from, in the order of the answer's forms,
 * each group in the order of its marks. Quotes of a form the answer does not
 * list come last, under no form.
 */
export function quoteGroups(documents = [], quotes = []) {
  const groups = (documents ?? []).map(document => ({ document, quotes: [] }))
  const byId = new Map(groups.map(group => [group.document.id, group]))
  const loose = { document: null, quotes: [] }
  ;[...(quotes ?? [])].sort((a, b) => a.n - b.n).forEach((quote) => {
    ;(byId.get(quote.documentId) ?? loose).quotes.push(quote)
  })
  return [...groups, loose].filter(group => group.quotes.length)
}

/** What makes another copy of a form different: its language, an accessible copy, Word, or a copy. */
export function versionKind(version) {
  if (!version) return 'copy'
  if (version.language === 'ar') return 'arabic'
  if (/נגיש|accessible/i.test(`${version.folder ?? ''} ${version.title ?? ''}`)) return 'accessible'
  if (version.format && version.format !== 'pdf') return 'word'
  return 'copy'
}

/** A form as the answer names it: "טופס 972", its code kept in order; else its title. */
export function documentLabel(doc, t) {
  if (!doc) return t('studio.read.untitled')
  if (doc.formCode) return t('studio.read.form', { code: isolate(String(doc.formCode)) })
  return doc.title || t('studio.read.untitled')
}

/**
 * What the reading noticed. The server says it in `notes_he`; without them,
 * the facts it sent: a form read only in part (each one named in a
 * comparison) and quotes taken out.
 */
export function answerNoteLines(message, t) {
  const documents = message?.documents ?? []
  const lines = documents
    .filter(doc => doc.truncated)
    .map(doc => (documents.length > 1 ? t('studio.read.truncated_form', { form: documentLabel(doc, t) }) : t('studio.read.truncated')))
  if (lines.length) return lines
  // The API's own notes, short of the one about quotes taken out: the answer
  // shows only quotes found in the form, and there is nothing to do about it.
  return (message?.notes ?? []).filter(note => !/ציטוט|quote/i.test(String(note)))
}
