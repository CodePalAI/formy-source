import { ref } from 'vue'
import {
  buildRecipientChipHtml,
  chipifyRecipientHtml,
  isDuplicateRecipient,
  isValidRecipientEmail,
  pendingRecipientToken,
  splitRecipientTokens,
} from '~/lib/forms/recipient-chips.js'

/**
 * Keys that turn what has been typed into a chip.
 *
 * Space is in the list because this field only ever holds bare addresses, never
 * "Name <address>" — the same reason react-multi-email keeps space in its
 * default `[ ,;]` delimiter and drops it as soon as display names are allowed,
 * and the reason Gmail's recipient field commits on space while Slack's, which
 * accepts names, does not.
 */
const COMMIT_KEYS = new Set([' ', ',', ';', 'Enter', 'Tab'])
const SEPARATOR_PATTERN = /[\s,;]/

const TEXT_NODE = 3

/**
 * Chip behaviour for the recipient contenteditable: commit on a delimiter, on
 * blur and on paste; remove with the chip's own button; reopen a rejected
 * address for editing rather than making the owner retype it.
 *
 * @param {object} options
 * @param {import('vue').Ref<HTMLElement|null>} options.editable
 * @param {() => void} options.sync  persist the editable's markup to the model
 * @param {() => boolean} options.enabled
 */
export function useRecipientChips({ editable, sync, enabled = () => true }) {
  const { t } = useI18n()
  // Chips are inline in a contenteditable, where a screen reader has no natural
  // way to report that one appeared or went away.
  const status = ref('')

  const labels = () => ({
    removeLabel: address => t('forms.recipient_chips.remove', { address }),
    invalidLabel: t('forms.recipient_chips.invalid'),
  })

  const announce = (message) => {
    // Re-announce an identical message by clearing first, otherwise removing two
    // chips in a row is silent.
    status.value = ''
    nextTick(() => {
      status.value = message
    })
  }

  const chipify = (html) => chipifyRecipientHtml(html, labels())

  const buildFragment = (html) => {
    const template = document.createElement('div')
    template.innerHTML = html

    const fragment = document.createDocumentFragment()
    while (template.firstChild) fragment.appendChild(template.firstChild)

    return fragment
  }

  const placeCaretAfter = (node) => {
    if (!node) return

    const range = document.createRange()
    range.setStartAfter(node)
    range.collapse(true)
    selectRange(range)
  }

  const placeCaretAtStart = () => {
    if (!editable.value) return

    const range = document.createRange()
    range.setStart(editable.value, 0)
    range.collapse(true)
    selectRange(range)
  }

  const selectRange = (range) => {
    const selection = window.getSelection()
    selection?.removeAllRanges()
    selection?.addRange(range)
  }

  const caretRange = () => {
    const selection = window.getSelection()
    if (!selection || selection.rangeCount === 0) return null

    const range = selection.getRangeAt(0)
    if (!editable.value?.contains(range.startContainer)) return null

    return range
  }

  /**
   * Replace the address the caret sits after with a chip.
   *
   * @returns {boolean} whether anything was committed
   */
  const commitPendingToken = () => {
    const range = caretRange()
    if (!range || !range.collapsed) return false

    const node = range.startContainer
    if (node.nodeType !== TEXT_NODE) return false

    const offset = range.startOffset
    const token = pendingRecipientToken(node.data.slice(0, offset))
    if (!token) return false

    const tokenRange = document.createRange()
    tokenRange.setStart(node, offset - token.length)
    tokenRange.setEnd(node, offset)
    tokenRange.deleteContents()

    if (isDuplicateRecipient(editable.value.innerHTML, token)) {
      // Silently swallowed by every recipient input; say it out loud instead, so
      // the address vanishing from under the caret is not a mystery.
      announce(t('forms.recipient_chips.duplicate', { address: token }))
      selectRange(tokenRange)
      sync()

      return true
    }

    const fragment = buildFragment(`${buildRecipientChipHtml(token, labels())}&nbsp;`)
    const last = fragment.lastChild
    tokenRange.insertNode(fragment)
    placeCaretAfter(last)

    announce(
      isValidRecipientEmail(token)
        ? t('forms.recipient_chips.added', { address: token })
        : t('forms.recipient_chips.added_invalid', { address: token }),
    )
    sync()

    return true
  }

  const onKeydown = (event) => {
    if (!enabled() || !COMMIT_KEYS.has(event.key)) return
    if (event.isComposing) return
    if (!commitPendingToken()) return

    // Tab still has to move on to the next control, the way it would have if it
    // had not also committed an address.
    if (event.key !== 'Tab') event.preventDefault()
  }

  /**
   * Committing on blur is what react-multi-email and Gmail both do: an address
   * left mid-field is an address the owner believes they entered.
   */
  const onBlur = () => {
    if (!enabled() || !editable.value) return

    const chipped = chipify(editable.value.innerHTML)
    if (chipped === editable.value.innerHTML) return

    editable.value.innerHTML = chipped
    sync()
  }

  const onPaste = (event) => {
    if (!enabled()) return

    const text = event.clipboardData?.getData('text/plain') ?? ''
    if (!text) return

    event.preventDefault()

    // A fragment of an address — someone completing what they already typed.
    // Dropping it in as text lets them carry on to the delimiter themselves.
    if (!SEPARATOR_PATTERN.test(text)) {
      const range = caretRange()
      if (!range) return

      range.deleteContents()
      const node = document.createTextNode(text)
      range.insertNode(node)
      placeCaretAfter(node)
      sync()

      return
    }

    commitPendingToken()

    const range = caretRange()
    if (!range) return

    const existing = editable.value.innerHTML
    const added = []
    const html = splitRecipientTokens(text)
      .filter((address) => {
        if (isDuplicateRecipient(existing, address) || added.includes(address.toLowerCase())) {
          return false
        }
        added.push(address.toLowerCase())

        return true
      })
      .map(address => buildRecipientChipHtml(address, labels()))
      .join('&nbsp;')

    if (!html) return

    range.deleteContents()
    const fragment = buildFragment(`${html}&nbsp;`)
    const last = fragment.lastChild
    range.insertNode(fragment)
    placeCaretAfter(last)
    announce(t('forms.recipient_chips.added_many', added.length, { count: added.length }))
    sync()
  }

  const removeChip = (chip) => {
    const address = chip.getAttribute('recipient-address') || ''
    const trailing = chip.nextSibling
    // The separator that was inserted with the chip goes with it, so removing
    // every chip does not leave a field that looks blank but is not.
    if (trailing?.nodeType === TEXT_NODE && !trailing.data.trim()) trailing.remove()

    // Type-ahead must resume in the gap the chip left, not wherever the caret
    // happened to be — and not at offset 0, which is where the browser parks it
    // when the field was not focused before the click.
    const previous = chip.previousSibling
    chip.remove()

    editable.value?.focus()
    if (previous) placeCaretAfter(previous)
    else placeCaretAtStart()

    announce(t('forms.recipient_chips.removed', { address }))
    sync()
  }

  /**
   * A rejected address is nearly always a typo, and "delete it and type it
   * again" is a poor answer to a typo. Clicking it puts it back under the caret.
   */
  const editChip = (chip) => {
    const address = chip.getAttribute('recipient-address') || ''
    const node = document.createTextNode(address)
    chip.replaceWith(node)
    editable.value?.focus()
    placeCaretAfter(node)
    sync()
  }

  const onClick = (event) => {
    if (!enabled()) return

    const target = event.target
    if (!(target instanceof Element)) return

    const removeButton = target.closest('[data-recipient-remove]')
    if (removeButton) {
      const chip = removeButton.closest('[recipient]')
      if (!chip) return

      event.preventDefault()
      removeChip(chip)

      return
    }

    const chip = target.closest('[recipient]')
    if (chip?.getAttribute('recipient-valid') === 'false') {
      event.preventDefault()
      editChip(chip)
    }
  }

  /**
   * Pressing down on a chip must not move focus out of the field: blur commits
   * whatever was half-typed, which rebuilds the field's markup and takes the
   * button being clicked with it — so the click would land on nothing and the
   * chip would refuse to be removed. Preventing the default keeps focus (and the
   * caret) exactly where it is; the click still fires.
   */
  const onMousedown = (event) => {
    if (!enabled()) return
    if (!(event.target instanceof Element)) return
    if (!event.target.closest('[recipient]')) return

    event.preventDefault()
  }

  return {
    status,
    chipify,
    onKeydown,
    onBlur,
    onPaste,
    onClick,
    onMousedown,
    commitPendingToken,
  }
}
