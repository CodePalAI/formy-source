/**
 * Mentions are inserted at the caret. In a list-style input (email recipients)
 * that means an address and a mention regularly end up glued together on one
 * line, which resolves to a single unparseable token at delivery time. Decide
 * here whether a line break has to go in first, so the rule is testable without
 * a contenteditable.
 *
 * @param {string} htmlBeforeCaret markup between the start of the input and the caret
 * @returns {boolean}
 */
export function needsMentionLineBreak(htmlBeforeCaret) {
  const html = typeof htmlBeforeCaret === 'string' ? htmlBeforeCaret : ''
  if (html.replace(/<[^>]*>/g, '').trim() === '' && !/<span\b/i.test(html)) {
    return false
  }

  return !/<br\s*\/?>\s*$/i.test(html)
}
