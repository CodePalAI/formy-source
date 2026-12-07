import { onBeforeUnmount, onMounted, ref } from 'vue'

/**
 * Console-wide keyboard shortcuts.
 *
 * Support work is repetitive, and the difference between a console that is
 * merely usable and one that is fast is whether an operator ever has to reach
 * for the mouse. The bindings follow the conventions people already know from
 * GitHub/Linear/Slack rather than inventing a scheme: `Cmd/Ctrl+K` opens the
 * palette, `/` jumps to the page filter, `g` then a letter navigates, `?` shows
 * the cheatsheet.
 *
 * Two rules keep this from becoming hostile:
 *
 *  - Single-key bindings are suppressed while the operator is typing. Without
 *    this, searching a user for "greg" would fire `g` → "go to…" mid-word.
 *    `Cmd/Ctrl+K` is deliberately exempt, because that is the one binding users
 *    expect to work from inside a field.
 *  - Nothing is bound that the browser or a screen reader already owns, and no
 *    handler calls `preventDefault()` unless it actually consumed the key.
 */

const SEQUENCE_TIMEOUT_MS = 900

/**
 * `g`-prefixed destinations, keyed by the second key pressed. Mnemonics are
 * taken from the English route name so they stay stable under RTL/Hebrew UI.
 */
export const BACKOFFICE_GOTO_KEYS = {
  o: '/admin',
  a: '/admin/analytics',
  u: '/admin/users',
  s: '/admin/subscriptions',
  w: '/admin/workspaces',
  f: '/admin/forms',
  d: '/admin/audit',
  l: '/admin/lookup',
  // `a` was already spent on analytics when alerts arrived, so alerts takes
  // the next distinctive letter of its own route rather than renaming a
  // binding operators have already learned.
  r: '/admin/alerts',
}

/**
 * True when the event originated inside something the operator is typing into,
 * so single-key shortcuts must stand down.
 */
export function isTypingTarget(target) {
  if (!target || typeof target !== 'object') return false

  const tag = String(target.tagName || '').toLowerCase()
  if (tag === 'input' || tag === 'textarea' || tag === 'select') return true
  if (target.isContentEditable) return true

  // Reka/Radix comboboxes and listboxes swallow their own keys; treat any
  // widget that owns text entry as a typing context.
  const role = String(target.getAttribute?.('role') || '')
  return role === 'textbox' || role === 'combobox' || role === 'searchbox'
}

export function useBackofficeShortcuts(options = {}) {
  const {
    onPalette,
    onFocusSearch,
    onRefresh,
    onHelp,
    navigate,
    isEnabled = () => true,
  } = options

  const pendingSequence = ref(null)
  let sequenceTimer = null

  function clearSequence() {
    pendingSequence.value = null
    if (sequenceTimer) {
      clearTimeout(sequenceTimer)
      sequenceTimer = null
    }
  }

  function startSequence(key) {
    pendingSequence.value = key
    if (sequenceTimer) clearTimeout(sequenceTimer)
    sequenceTimer = setTimeout(clearSequence, SEQUENCE_TIMEOUT_MS)
  }

  function onKeydown(event) {
    if (!isEnabled()) return

    const key = event.key

    // Cmd/Ctrl+K works everywhere, including from inside a text field.
    if ((event.metaKey || event.ctrlKey) && (key === 'k' || key === 'K')) {
      event.preventDefault()
      clearSequence()
      onPalette?.()
      return
    }

    if (event.metaKey || event.ctrlKey || event.altKey) return
    if (isTypingTarget(event.target)) return

    if (key === 'Escape') {
      clearSequence()
      return
    }

    // Second key of a `g …` sequence.
    if (pendingSequence.value === 'g') {
      const destination = BACKOFFICE_GOTO_KEYS[key.toLowerCase()]
      clearSequence()
      if (destination) {
        event.preventDefault()
        navigate?.(destination)
      }
      return
    }

    if (key === 'g' || key === 'G') {
      startSequence('g')
      return
    }

    if (key === '/') {
      event.preventDefault()
      onFocusSearch?.()
      return
    }

    if (key === '?') {
      event.preventDefault()
      onHelp?.()
      return
    }

    if (key === 'r' || key === 'R') {
      event.preventDefault()
      onRefresh?.()
    }
  }

  onMounted(() => {
    window.addEventListener('keydown', onKeydown)
  })

  onBeforeUnmount(() => {
    window.removeEventListener('keydown', onKeydown)
    clearSequence()
  })

  return { pendingSequence, onKeydown }
}
