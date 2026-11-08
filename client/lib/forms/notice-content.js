/**
 * Formy — turning a typed notice into the form builder's prose markup.
 *
 * The bulk-notice API stores an `nf-text` block, whose content is HTML. Nobody
 * writing "you can also reach us on WhatsApp" should have to type a tag to do
 * it, so the dialog takes plain text and this turns it into paragraphs.
 *
 * Everything the user typed is escaped. That is not only about safety: these
 * notices carry phone numbers and addresses, and a `<` typed as part of one
 * must survive as a `<` rather than silently swallowing the rest of the line.
 */

const ENTITIES = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
}

function escape(value) {
  return value.replace(/[&<>]/g, (character) => ENTITIES[character])
}

/**
 * A blank line starts a new paragraph; a single newline is a line break within
 * one. Empty input gives an empty string rather than an empty paragraph, so a
 * caller can treat "nothing to add" as falsy.
 *
 * @param {string} text
 * @returns {string}
 */
export function noticeContentToHtml(text) {
  if (typeof text !== 'string') return ''

  return text
    .split(/\n{2,}/)
    .map(paragraph => paragraph.trim())
    .filter(Boolean)
    .map(paragraph => `<p>${escape(paragraph).replace(/\n/g, '<br>')}</p>`)
    .join('')
}
