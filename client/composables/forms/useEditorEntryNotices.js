/**
 * Formy: the editor's one-time notices, kept out of the editor's layout.
 *
 * Anything the author needs to read on arrival — what the automatic mode
 * decided, a warning about the form they just opened, an error that happened
 * before the editor painted — used to be rendered as a row at the top of the
 * editor column. That row is the defect. The editor is a flex column, so a row
 * there takes real height from the editing pane, the preview and the field
 * rail; and because these notices are settled after the editor has already
 * painted, the whole creator jumped downwards under the author's cursor.
 *
 * So notices register here instead, and a single modal reads the queue. The
 * author reads them on entry, closes them, and the editor's geometry never
 * moves. A notice that cannot be expressed this way does not belong at the top
 * of the editor either.
 *
 * The queue is module-scoped rather than per-component because the things that
 * raise notices (the store, the create flow) and the modal that shows them
 * share no other scope.
 */
const notices = ref([])

const SEVERITIES = new Set(['info', 'warning', 'error'])

/**
 * Queues a notice. Deduped by `id`, so a watcher that re-fires — or a component
 * that remounts while the same condition still holds — cannot stack the same
 * message twice.
 *
 * @param {object} notice
 * @param {string} notice.id              Stable identity, used for deduping and dismissal.
 * @param {'info'|'warning'|'error'} [notice.severity='info']
 * @param {string} [notice.title]         Heading. Omit when the component carries its own.
 * @param {string} [notice.description]   Supporting line under the title.
 * @param {object} [notice.component]     Rendered in the modal body under the heading.
 * @param {object} [notice.props]         Props for that component.
 * @param {Function} [notice.onDismiss]   Run once, when the notice is closed.
 */
function pushEditorEntryNotice(notice) {
  const id = notice?.id

  if (!id || notices.value.some(existing => existing.id === id)) return

  notices.value = [
    ...notices.value,
    {
      id,
      severity: SEVERITIES.has(notice.severity) ? notice.severity : 'info',
      title: notice.title ?? null,
      description: notice.description ?? null,
      // `markRaw`: a component definition dropped into a reactive array is
      // proxied, which Vue rightly warns about — it walks the whole definition
      // for no gain and `<component :is>` never needs it to be reactive.
      component: notice.component ? markRaw(notice.component) : null,
      props: notice.props ?? null,
      onDismiss: typeof notice.onDismiss === 'function' ? notice.onDismiss : null,
    },
  ]
}

/**
 * Drops a notice and runs its side effect. The side effect is what actually
 * settles the underlying state — clearing the decisions off the store, marking
 * something read server-side — so dismissal has to be the single path to it,
 * not something the caller also has to remember.
 */
function dismissEditorEntryNotice(id) {
  const notice = notices.value.find(entry => entry.id === id)

  if (!notice) return

  notices.value = notices.value.filter(entry => entry.id !== id)
  notice.onDismiss?.()
}

function dismissAllEditorEntryNotices() {
  // Snapshot first: each `onDismiss` may touch state that feeds the watchers
  // which queue notices, and iterating the live list while it drains would skip
  // entries.
  const pending = notices.value

  notices.value = []
  pending.forEach(notice => notice.onDismiss?.())
}

/**
 * Teardown. Unlike dismissal this runs no side effects: the editor is going
 * away, and a notice the author never saw should not be recorded as read. It
 * exists so a notice raised for one form cannot greet the author of the next.
 */
function clearEditorEntryNotices() {
  notices.value = []
}

export function useEditorEntryNotices() {
  return {
    notices: computed(() => notices.value),
    hasNotices: computed(() => notices.value.length > 0),
    push: pushEditorEntryNotice,
    dismiss: dismissEditorEntryNotice,
    dismissAll: dismissAllEditorEntryNotices,
    clear: clearEditorEntryNotices,
  }
}

export {
  pushEditorEntryNotice,
  dismissEditorEntryNotice,
  dismissAllEditorEntryNotices,
  clearEditorEntryNotices,
}
