import { getCurrentInstance, nextTick, onBeforeUnmount, toValue, watch } from 'vue'

/**
 * A dialog opened from code (`v-model:open`, with no trigger of its own) gives
 * the focus back to what had it when it opened, once it has closed: Esc or ✕
 * leave the keyboard where the person was, never on the page's body. Opened
 * from a menu item, it goes back to that menu's button (the item is gone).
 * A dialog whose component is shown with `v-if` opens already open and goes
 * without a leave: it is caught at setup and at unmount.
 *
 *   const returnFocus = useReturnFocus(() => isOpen.value)
 *   <UModal v-model:open="isOpen" @after:leave="returnFocus">
 */
export function useReturnFocus(open) {
  let opener = null
  watch(() => Boolean(toValue(open)), (value) => {
    if (value && typeof document !== 'undefined') opener = originOf(document.activeElement)
  }, { immediate: true })

  function returnFocus() {
    const target = opener
    opener = null
    if (target && target !== document.body && target.isConnected && typeof target.focus === 'function') target.focus()
  }

  if (getCurrentInstance()) {
    onBeforeUnmount(() => {
      if (opener) nextTick(returnFocus)
    })
  }
  return returnFocus
}

/** The menu's button for an item of an open menu; the element itself otherwise. */
export function originOf(element) {
  const menu = element?.closest?.('[role="menu"]')
  if (!menu?.id) return element ?? null
  return [...document.querySelectorAll('[aria-controls]')].find(button => button.getAttribute('aria-controls') === menu.id) ?? element
}
