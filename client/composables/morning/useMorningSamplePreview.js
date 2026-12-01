import { onBeforeUnmount, ref } from 'vue'
import { morningApi } from '~/api/morning'
import { readableServerMessage } from '~/lib/server-message.js'

/**
 * A sample document rendered by Morning through one connection, as a link
 * the owner can open.
 *
 * Morning sends no business name with a connection; the preview PDF carries
 * the business's own header, so it is the plainest way to see whose books a
 * connection writes to. The PDF arrives as Base64 and is turned into a Blob
 * URL rather than a data: URL, which browsers refuse to open in a new tab.
 * The link is a real anchor the owner clicks, so no pop-up blocker is
 * involved.
 */
export function useMorningSamplePreview () {
  const loading = ref(false)
  const url = ref(null)
  const error = ref(null)
  // The connection as the server left it, when the sample failed because
  // Morning no longer accepts the connection (its key was removed there).
  const stopped = ref(null)

  function release () {
    if (url.value && typeof URL !== 'undefined' && URL.revokeObjectURL) URL.revokeObjectURL(url.value)
    url.value = null
  }

  async function load (workspaceId, connectionId) {
    if (loading.value) return
    loading.value = true
    error.value = null
    stopped.value = null
    release()

    try {
      const response = await morningApi.connections.samplePreview(workspaceId, connectionId)
      const document = response?.data

      if (!document?.available || !document.file) {
        error.value = 'מורנינג לא החזירה מסמך לדוגמה הפעם. נסו שוב בעוד רגע.'

        return
      }

      const bytes = Uint8Array.from(atob(document.file), character => character.charCodeAt(0))
      url.value = URL.createObjectURL(new Blob([bytes], { type: document.mime || 'application/pdf' }))
    } catch (failure) {
      error.value = readableServerMessage(failure) || 'לא הצלחנו להציג מסמך לדוגמה. נסו שוב בעוד רגע.'
      const body = failure?.data ?? failure?.response?._data ?? null
      if (body?.connection?.id) stopped.value = body.connection
    } finally {
      loading.value = false
    }
  }

  onBeforeUnmount(release)

  return { loading, url, error, stopped, load, release }
}
