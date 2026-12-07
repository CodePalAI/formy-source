import { toValue } from 'vue'
import { formsApi } from '~/api/forms'
import { validateAiDocument, AI_DOCUMENT_ACCEPT, AI_DOCUMENT_MAX_BYTES } from '~/composables/forms/useAiDocumentReader'
import { normalizePhoto } from '~/lib/forms/normalize-photo'
import { readableMessage, readableServerMessage } from '~/lib/server-message'


/**
 * The files an author has attached to an AI request, and their journey to the
 * server.
 *
 * Shared by the create composer and the editor's assistant so the two behave
 * identically: an author who attached three scans on the way in and is then
 * refused the same three in the chat has found a bug, not a boundary.
 *
 * Uploading happens on pick, not on submit. The two have very different
 * tempos - choosing a 12MB scan on a phone takes twenty seconds, writing the
 * sentence that goes with it takes two - so uploading on pick puts the wait
 * where the author is already waiting, and leaves the generate button instant.
 * Removing a file they picked by mistake costs nothing, because nothing has
 * been charged.
 */

/**
 * Mirrors `AiAttachmentTypes::MAX_TOTAL_KILOBYTES`.
 *
 * The provider refuses a request whose files total more than 50MB. Refusing at
 * 40 leaves room for the prompt and the base64 inflation of what we actually
 * send, and refusing here means the author learns it at the picker rather than
 * two minutes into a generation.
 */
export const AI_ATTACHMENT_TOTAL_MAX_BYTES = 40960 * 1024

/** Until the server says otherwise. Matches the Free tier. */
export const AI_ATTACHMENT_DEFAULT_LIMIT = 3

let nextLocalId = 0

export function useAiAttachments(options = {}) {
  const { locale } = useI18n()
  const limit = ref(options.limit ?? AI_ATTACHMENT_DEFAULT_LIMIT)
  const totalMaxBytes = ref(options.totalMaxBytes ?? AI_ATTACHMENT_TOTAL_MAX_BYTES)
  const maxBytes = ref(options.maxBytes ?? AI_DOCUMENT_MAX_BYTES)
  const targetPlan = ref(options.targetPlan ?? null)

  /**
   * Every file the author has picked, in the order they picked them, whatever
   * state it is in.
   *
   * Failures stay in the list rather than vanishing. A file that disappeared
   * because its upload failed is indistinguishable from one the author removed
   * themselves, and the difference matters: one of them they still want.
   *
   * @type {import('vue').Ref<Array<{
   *   localId: number, id: string|null, name: string, size: number,
   *   mimeType: string, status: 'uploading'|'ready'|'error', error: string|null,
   *   errorKey: string|null
   * }>>}
   */
  const items = ref((options.initial || []).map(entry => reactive({
    localId: nextLocalId++,
    id: entry.id,
    name: entry.name,
    size: entry.size ?? 0,
    mimeType: entry.mimeType || entry.mime_type || '',
    // Restored, not re-uploaded: these are already on the server, and making
    // someone wait through the same transfer twice because they stepped back a
    // screen is the kind of thing that loses the file instead.
    status: 'ready',
    error: null,
    errorKey: null,
  })))
  const controllers = new Map()
  /**
   * The file each row was made from, as the author picked it.
   *
   * Held outside the reactive list because a File is not state to render, and
   * needed for two things the row itself can no longer answer: retrying an
   * upload without asking the author to find the file again, and telling
   * whether a newly picked file is one already attached - the row's own name
   * and size are the *converted* ones by then.
   */
  const sources = new Map()

  const ready = computed(() => items.value.filter(item => item.status === 'ready'))
  const ids = computed(() => ready.value.map(item => item.id).filter(Boolean))
  const isUploading = computed(() => items.value.some(item => item.status === 'uploading'))
  const usedBytes = computed(() => items.value.reduce((total, item) => total + (item.size || 0), 0))
  const remainingSlots = computed(() => Math.max(0, limit.value - items.value.length))
  const isFull = computed(() => remainingSlots.value === 0)

  /**
   * Adopt the ceilings the server reported.
   *
   * The defaults above are the Free tier's, which is the safe guess for a
   * picker that has to work before any request has been made. A paid account
   * that could attach eight and was told three would blame the product for a
   * limit it does not have.
   */
  function applyLimits(payload) {
    if (!payload) return
    if (typeof payload.attachments_per_request === 'number') limit.value = payload.attachments_per_request
    if (typeof payload.attachment_max_bytes === 'number') maxBytes.value = payload.attachment_max_bytes
    if (typeof payload.attachments_total_max_bytes === 'number') totalMaxBytes.value = payload.attachments_total_max_bytes
    if (payload.attachments_target_plan) targetPlan.value = payload.attachments_target_plan
  }

  /**
   * Why this file cannot be added, or null.
   *
   * Every refusal the server would make, made here instead, because each one
   * costs the author an upload to discover. The order matters: the reason
   * given is the first thing wrong with it, and "too many files" is more
   * actionable than "these files are too large together" when both are true.
   *
   * @returns {{ key: string, params?: object }|null}
   */
  function rejectionFor(file, { pending = 0 } = {}) {
    if (items.value.length + pending >= limit.value) {
      return { key: 'limit', params: { count: limit.value } }
    }

    const documentError = validateAiDocument(file, maxBytes.value)
    if (documentError === 'document_too_large') {
      return { key: 'too_large', params: { size: maxBytes.value / (1024 * 1024) } }
    }
    if (documentError) return { key: 'unsupported' }

    if (usedBytes.value + file.size > totalMaxBytes.value) {
      return { key: 'total_too_large', params: { size: Math.round(totalMaxBytes.value / (1024 * 1024)) } }
    }

    // A second copy of a file is a second copy in the request: the same scan
    // encoded twice, counted once against the cap, and charged twice by the
    // provider. Names collide legitimately ("scan.pdf" from two folders), so
    // size has to agree too.
    // Compared against the file as picked. A HEIC is uploaded as `name.jpg` at
    // a different size, and any photo over the recode threshold keeps its name
    // but not its size, so matching the row would let the same page in twice -
    // two slots of the tier cap and two copies in the same paid request.
    if (items.value.some((item) => {
      const source = sources.get(item.localId)

      return source ? (source.name === file.name && source.size === file.size)
        : (item.name === file.name && item.size === file.size)
    })) {
      return { key: 'duplicate', params: { name: file.name } }
    }

    return null
  }

  /**
   * Add files and start uploading them.
   *
   * Partial acceptance rather than all-or-nothing: an author who drags six
   * files at a three-file tier gets the first three and is told why the rest
   * did not come. Refusing all six would make them pick again, from a dialog
   * that does not remember what they chose.
   *
   * @returns {{ key: string, params?: object }|null} the first refusal, for the
   *          caller to show once rather than once per file.
   */
  function add(files) {
    const list = Array.from(files || [])
    let refusal = null
    let accepted = 0

    for (const file of list) {
      const rejection = rejectionFor(file, { pending: 0 })
      if (rejection) {
        refusal ??= rejection
        continue
      }

      accepted += 1
      const item = reactive({
        localId: nextLocalId++,
        id: null,
        name: file.name,
        size: file.size,
        mimeType: file.type || '',
        status: 'uploading',
        error: null,
        errorKey: null,
      })
      items.value.push(item)
      sources.set(item.localId, file)
      upload(item, file)
    }

    return accepted === 0 ? refusal : (accepted < list.length ? refusal : null)
  }

  function upload(item, file) {
    const controller = typeof AbortController === 'function' ? new AbortController() : null
    if (controller) controllers.set(item.localId, controller)

    // Converted and shrunk before it is sent, not after: an iPhone's HEIC is
    // not a format the model reads at all, and a 12-megapixel photo of a page
    // is several megabytes of upload the model discards on arrival. Both are
    // problems only the browser can solve, because only the browser still has
    // the pixels.
    return normalizePhoto(file)
      .then((prepared) => {
        if (prepared !== file) {
          item.name = prepared.name
          item.size = prepared.size
          item.mimeType = prepared.type
        }

        return formsApi.ai.uploadAttachment(prepared, {
          signal: controller?.signal,
          workspaceId: toValue(options.workspaceId) ?? null,
        })
      })
      .then((response) => {
        const attachment = response?.attachment
        if (!attachment?.id) throw new Error('attachment_failed')
        item.id = attachment.id
        item.name = attachment.name || item.name
        item.size = attachment.size ?? item.size
        item.mimeType = attachment.mime_type || item.mimeType
        item.status = 'ready'
        item.error = null
      })
      .catch((error) => {
        // An aborted upload is a removal, and the row is already gone.
        if (error?.name === 'AbortError') return
        item.status = 'error'
        // A picture this browser has no decoder for - a HEIC outside Safari,
        // almost always. It is the one failure the author can fix themselves,
        // so it gets its own wording instead of "upload failed".
        item.errorKey = error?.message === 'unreadable_image' ? 'unreadable_image' : null
        item.error = readableMessage(error?.data?.errors?.file?.[0], { locale: locale.value })
          || readableServerMessage(error, { locale: locale.value })
      })
      .finally(() => {
        controllers.delete(item.localId)
      })
  }

  /**
   * Try a failed upload again.
   *
   * The file is the one the author picked, kept since. Asking them to find it
   * a second time is what turns a dropped connection into an abandoned form -
   * and a row that can only be removed permanently costs a slot of the tier
   * cap for a file that was never sent.
   */
  function retry(localId, file = null) {
    const item = items.value.find(entry => entry.localId === localId)
    const source = file || sources.get(localId)
    if (!item || !source) return
    // A second retry while the first is still going would leave two uploads
    // racing for one row: the loser's staged file is never named by anything
    // and never cleaned up by the job that would have read it.
    if (item.status === 'uploading') return
    if (file) sources.set(localId, file)
    item.status = 'uploading'
    item.error = null
    item.errorKey = null
    upload(item, source)
  }

  function remove(localId) {
    controllers.get(localId)?.abort()
    controllers.delete(localId)
    sources.delete(localId)
    items.value = items.value.filter(item => item.localId !== localId)
  }

  function clear() {
    for (const controller of controllers.values()) controller.abort()
    controllers.clear()
    sources.clear()
    items.value = []
  }

  /**
   * Put back files that were cleared for a send the server then refused, or
   * that failed and had its files handed back to staging.
   *
   * The staged copies outlive both - a refusal read nothing, and a failed
   * request returns what it read - which makes the ids still good and
   * re-uploading pure waste.
   * Replaces rather than appends: the caller is restoring one known list, and
   * merging it with whatever was picked in the meantime is how a file ends up
   * attached twice.
   */
  function restore(entries) {
    const list = (entries || []).filter(entry => entry?.id)
    if (!list.length) return

    clear()
    items.value = list.map(entry => reactive({
      localId: nextLocalId++,
      id: entry.id,
      name: entry.name,
      size: entry.size ?? 0,
      mimeType: entry.mimeType || entry.mime_type || '',
      status: 'ready',
      error: null,
      errorKey: null,
    }))
  }

  /**
   * Stop uploading for a screen nobody is on any more.
   *
   * Closing the composer mid-upload used to leave the transfers running: the
   * author was gone, the rows they belonged to were gone, and anything that
   * still landed became a file on our disk that nothing knew the name of.
   * Scoped rather than tied to a component so the composable keeps working
   * outside one.
   */
  if (getCurrentScope()) {
    onScopeDispose(() => {
      for (const controller of controllers.values()) controller.abort()
      controllers.clear()
      sources.clear()
    })
  }

  return {
    // Already a comma-joined string, which is the shape a file input wants.
    accept: AI_DOCUMENT_ACCEPT,
    items,
    ready,
    ids,
    limit,
    maxBytes,
    totalMaxBytes,
    targetPlan,
    usedBytes,
    remainingSlots,
    isFull,
    isUploading,
    applyLimits,
    rejectionFor,
    add,
    retry,
    remove,
    clear,
    restore,
  }
}
