/**
 * Formy: carries the notification copy produced by "Build with AI" from the
 * create page to the editor.
 *
 * The generator runs before the form exists, so the notification emails it
 * writes cannot be created until the form has been saved once and has an id.
 * The copy is held here rather than on the form itself because it is not a
 * form attribute - `buildCreateFormData()` strips it so it is never POSTed -
 * and the create page and the lazily-mounted editor share no other scope.
 *
 * It is consumed exactly once, so a later manual save cannot re-create the
 * same notifications, and `enterEditor()` re-sets it on every entry, so a
 * generation the user abandoned cannot leak into the next form they start.
 */
const pending = ref(null)

export function usePendingAiNotifications() {
  function set(notifications) {
    pending.value = notifications && typeof notifications === 'object'
      ? notifications
      : null
  }

  function consume() {
    const value = pending.value
    pending.value = null
    return value
  }

  function clear() {
    pending.value = null
  }

  // Read without consuming, for keeping a copy of a form the plan refused to
  // save: the copy is still owed to it once it does.
  function peek() {
    return pending.value
  }

  return {
    hasPending: computed(() => pending.value !== null),
    set,
    consume,
    clear,
    peek,
  }
}
