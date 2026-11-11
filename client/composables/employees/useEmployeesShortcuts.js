import { onBeforeUnmount, onMounted, toValue } from 'vue'

/**
 * Single-key shortcuts for the review flows (A approve, R reject, J/K move…).
 * Ignored while typing in a field, with a modifier held, or while a dialog is
 * open, so a letter typed into a rejection reason never approves anything.
 *
 * @param {Record<string, (event: KeyboardEvent) => void>} map keys as `event.key` (lower-cased letters)
 * @param {{ enabled?: import('vue').MaybeRefOrGetter<boolean> }} [options]
 */
export function useEmployeesShortcuts(map, { enabled = true } = {}) {
  function isTyping(target) {
    if (!(target instanceof Element)) return false
    if (target.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"], [role="textbox"], [role="combobox"], [role="listbox"], [role="menu"]')) return true
    return false
  }

  function onKeydown(event) {
    if (!toValue(enabled)) return
    if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return
    if (isTyping(event.target)) return
    if (document.querySelector('[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"]')) return
    const key = event.key.length === 1 ? event.key.toLowerCase() : event.key
    // With the Hebrew layout on, the A key types "ש": fall back to the physical key.
    const physical = event.code?.startsWith('Key')
      ? event.code.slice(3).toLowerCase()
      : (event.code === 'Slash' && event.shiftKey ? '?' : null)
    const handler = map[key] ?? (physical ? map[physical] : undefined)
    if (!handler) return
    event.preventDefault()
    handler(event)
  }

  onMounted(() => window.addEventListener('keydown', onKeydown))
  onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown))
}
