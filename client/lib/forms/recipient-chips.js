/**
 * Recipient chips for the email notification "Send to" field.
 *
 * The field is a contenteditable that already renders form fields as mention
 * chips. A fixed address typed next to them used to stay as loose text, so
 * nothing told the owner that what they typed was understood as an address — or
 * that it was misspelled. Committing each address into a chip is the convention
 * every recipient input follows (Gmail, react-multi-email, react-select): the
 * chip *is* the confirmation that the address was read and accepted.
 *
 * Storage mirrors the mention convention, with one difference that matters: the
 * address lives in an attribute, not only in the text. The chip carries a remove
 * button, and every consumer that reads recipients out of this HTML does it by
 * stripping tags — so a glyph inside the chip would otherwise be glued onto the
 * address it sits next to.
 *
 *   <span recipient="true" recipient-address="a@b.com" recipient-valid="true"
 *         contenteditable="false" class="recipient-item">a@b.com<button …>×</button></span>
 *
 * Chips must never nest a `<span>`: the patterns below close on the first
 * `</span>`, here and in `RecipientChips::expand()` on the API.
 *
 * The chip pattern insists on a real ` recipient="true"` attribute rather than
 * the looser "contains the word" match the mention pattern uses, because a
 * mention for a field *named* "Recipient" would otherwise be read as a chip —
 * and, having no address attribute, be dropped from the recipient list.
 */

const RECIPIENT_CHIP_SOURCE = '<span\\b[^>]*\\srecipient="true"[^>]*>[\\s\\S]*?<\\/span>'
const MENTION_SOURCE = '<span\\b[^>]*\\bmention(?:=(?:"true"|\'true\'|true))?[^>]*>[\\s\\S]*?<\\/span>'
/**
 * Block-level markup is a separator, not nothing: the field is a
 * contenteditable, so pressing Enter yields `<div>` or `<p>` as often as `<br>`,
 * and dropping those without a space glues two addresses into one token.
 */
const BLOCK_TAG_SOURCE = '<\\/?(?:div|p|br|h[1-6]|ul|ol|li)\\b[^>]*>'

export const RECIPIENT_CHIP_PATTERN = new RegExp(RECIPIENT_CHIP_SOURCE, 'gi')
const RECIPIENT_ADDRESS_PATTERN = /\brecipient-address="([^"]*)"/i
const PRESERVED_MARKUP_PATTERN = new RegExp(
  `(${RECIPIENT_CHIP_SOURCE}|${MENTION_SOURCE}|${BLOCK_TAG_SOURCE})`,
  'gi',
)
const IS_RECIPIENT_CHIP = new RegExp(`^${RECIPIENT_CHIP_SOURCE}$`, 'i')

/**
 * Addresses are separated by whitespace, a comma or a semicolon — the exact
 * split the API applies when it resolves the recipient list, so what the owner
 * sees chipped and what actually receives mail can never disagree.
 */
const TOKEN_SEPARATOR_PATTERN = /[\s,;]+/

/**
 * Deliberately the same shape PHP's `FILTER_VALIDATE_EMAIL` accepts for the
 * addresses people actually type. A stricter client rule would chip an address
 * red that the API is happy to deliver to; a looser one would promise delivery
 * that the API then rejects on save.
 */
const EMAIL_PATTERN = /^[^\s@,;]+@[^\s@,;.]+(?:\.[^\s@,;.]+)+$/

export function isValidRecipientEmail(value) {
  const address = typeof value === 'string' ? value.trim() : ''
  if (!address || address.length > 254) return false

  return EMAIL_PATTERN.test(address)
}

/**
 * @param {string} text
 * @returns {string[]}
 */
export function splitRecipientTokens(text) {
  const content = typeof text === 'string' ? text : ''

  return content
    .replace(/\u00a0/g, ' ')
    .split(TOKEN_SEPARATOR_PATTERN)
    .map(token => token.trim())
    .filter(Boolean)
}

/**
 * @param {string} address
 * @param {{ removeLabel?: (address: string) => string, invalidLabel?: string }} [labels]
 */
export function buildRecipientChipHtml(address, labels = {}) {
  const value = typeof address === 'string' ? address.trim() : ''
  const valid = isValidRecipientEmail(value)
  const escaped = escapeHtml(value)
  const removeLabel = escapeHtml(
    typeof labels.removeLabel === 'function' ? labels.removeLabel(value) : `Remove ${value}`,
  )
  // Colour alone fails WCAG 1.4.1, so the invalid state also carries a name an
  // assistive technology can read; the warning icon comes from the stylesheet.
  const title = valid ? escaped : escapeHtml(labels.invalidLabel ?? '')
  const invalidAttributes = valid ? '' : ' aria-invalid="true"'

  // The address sits in its own element so it, and only it, gives way when the
  // chip runs out of room — otherwise a long address pushes the remove button
  // outside the clipped box and the chip can never be deleted. `bdi` also keeps
  // a Latin address reading left-to-right inside a right-to-left field.
  return `<span recipient="true" recipient-address="${escaped}" recipient-valid="${valid}"`
    + ` contenteditable="false" class="recipient-item" title="${title}"${invalidAttributes}>`
    + `<bdi class="recipient-item-address">${escaped}</bdi>`
    + `<button type="button" tabindex="-1" contenteditable="false"`
    + ` data-recipient-remove="true" class="recipient-item-remove"`
    + ` aria-label="${removeLabel}">×</button></span>`
}

/**
 * The chips in a stored value, in document order.
 *
 * @returns {{ address: string, valid: boolean }[]}
 */
export function parseRecipientChips(html) {
  const content = typeof html === 'string' ? html : ''

  return (content.match(RECIPIENT_CHIP_PATTERN) || []).map((chip) => {
    const address = decodeHtmlEntities(chip.match(RECIPIENT_ADDRESS_PATTERN)?.[1] ?? '')

    return {
      address,
      // Re-derive rather than trust the stored flag: an address chipped before a
      // change to the rule must not keep claiming it is fine.
      valid: isValidRecipientEmail(address),
    }
  })
}

/**
 * @returns {string[]} the chipped addresses that would not be delivered to
 */
export function invalidRecipientChips(html) {
  return parseRecipientChips(html)
    .filter(chip => !chip.valid)
    .map(chip => chip.address)
}

/**
 * Replace every chip with its address as plain text, so any consumer that reads
 * recipients by stripping tags keeps working unchanged.
 */
export function expandRecipientChips(html) {
  const content = typeof html === 'string' ? html : ''

  return content.replace(RECIPIENT_CHIP_PATTERN, (chip) => {
    const address = decodeHtmlEntities(chip.match(RECIPIENT_ADDRESS_PATTERN)?.[1] ?? '')

    return address ? ` ${address} ` : ' '
  })
}

/**
 * Turn a stored value into chips: every loose address becomes one and existing
 * chips are rebuilt from their address. Runs when the field is first shown, so a
 * value saved before chips existed — or written by another screen — reads
 * exactly like one typed today, and a chip whose markup has since changed is
 * brought up to date instead of lingering.
 *
 * @param {string} html
 * @param {{ removeLabel?: string, invalidLabel?: string }} [labels]
 */
export function chipifyRecipientHtml(html, labels = {}) {
  const content = typeof html === 'string' ? html : ''
  if (!content) return ''

  return content
    .split(PRESERVED_MARKUP_PATTERN)
    .map((part) => {
      if (!part) return ''

      if (IS_RECIPIENT_CHIP.test(part)) {
        const address = decodeHtmlEntities(part.match(RECIPIENT_ADDRESS_PATTERN)?.[1] ?? '')

        return address ? buildRecipientChipHtml(address, labels) : ''
      }

      // A mention or a line break: not ours to touch.
      if (part.startsWith('<')) return part

      const text = decodeHtmlEntities(stripTags(part))
      const tokens = splitRecipientTokens(text)
      // Whitespace between two chips is the only thing keeping them apart, and
      // a contenteditable collapses a plain space — so it has to survive as an
      // entity, which also makes running this over its own output a no-op.
      if (!tokens.length) return text && !text.trim() ? '&nbsp;' : ''

      return tokens
        .map(token => buildRecipientChipHtml(token, labels))
        .join('&nbsp;')
    })
    .join('')
}

/**
 * The address the caret is sitting just after, i.e. what a delimiter keypress
 * should commit. Everything before the last separator has already been chipped.
 */
export function pendingRecipientToken(textBeforeCaret) {
  const text = (typeof textBeforeCaret === 'string' ? textBeforeCaret : '').replace(/\u00a0/g, ' ')
  if (!text || TOKEN_SEPARATOR_PATTERN.test(text.slice(-1))) return ''

  const tokens = splitRecipientTokens(text)

  return tokens.length ? tokens[tokens.length - 1] : ''
}

/**
 * Whether an address is already chipped, compared the way mail servers compare
 * them. Deduping is what every recipient input does; a second identical chip
 * only makes the list harder to read.
 */
export function isDuplicateRecipient(html, address) {
  const candidate = typeof address === 'string' ? address.trim().toLowerCase() : ''
  if (!candidate) return false

  return parseRecipientChips(html).some(chip => chip.address.toLowerCase() === candidate)
}

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function stripTags(value) {
  return String(value ?? '').replace(/<[^>]*>/g, ' ')
}

function decodeHtmlEntities(value) {
  return String(value ?? '')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
}
