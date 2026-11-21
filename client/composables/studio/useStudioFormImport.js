import { computed, shallowRef } from 'vue'
import { formsApi } from '~/api/forms'
import { studioApi } from '~/api/studio'
import { handlePlanLimitError } from '~/composables/usePlanLimitUpgrade'
import { importOutcome, importRefusal } from '~/lib/studio/online-form'
import { readableMessage, readableServerMessage } from '~/lib/server-message'
import { invalidateEnterpriseUsage } from '~/lib/enterprise/usage-query'

const POLL_MS = 3000
/** As the bulk import: a read still going after this long is reported, not waited on. */
const IMPORT_TIMEOUT_MS = 11 * 60 * 1000
/** A form already on its way, or imported: it is not started again from here. */
const ACTIVE = ['queued', 'starting', 'reading', 'done']

// One store for the page's life, each import with its workspace: an answer
// reopened from the trail (or after a visit to another workspace) shows its
// forms' imports as they stand, and a form is never imported twice from here.
const rows = shallowRef([])
/** A refusal for the person, `{ kind, answerId }`: it belongs to the answer it happened in. */
const refusal = shallowRef(null)
let timer = null
let starting = false
let generation = 0

/** Whether a workspace's form is on its way or imported (and so not offered again). */
function isActive(workspaceId, documentId) {
  return rows.value.some(row => String(row.workspaceId) === String(workspaceId) && row.documentId === documentId && ACTIVE.includes(row.status))
}

function update(documentId, patch) {
  rows.value = rows.value.map(row => (row.documentId === documentId ? { ...row, ...patch } : row))
}

function reset() {
  generation += 1
  clearTimeout(timer)
  timer = null
  starting = false
  rows.value = []
  refusal.value = null
}

/**
 * Library forms imported as online forms, in place: each is read and built as
 * a draft (about a minute), and its row says so until the draft can be opened.
 * They start one at a time, as each is a metered read: a refusal for the
 * person (the plan's AI allowance, or the AI service down) is said once and
 * the rest of that answer's forms are not started; a form whose file cannot be
 * read fails on its row and the others go on. A form that failed, or was not
 * started, can be started again. Progress comes from the bulk import's status.
 */
export function useStudioFormImport() {
  const { t, locale } = useI18n()

  function schedule(token) {
    if (timer || token !== generation) return
    timer = setTimeout(() => {
      timer = null
      poll(token)
    }, POLL_MS)
  }

  /** A read still going after the bulk import's own limit is reported, whether or not its status could be read. */
  function expire() {
    rows.value
      .filter(row => row.status === 'reading' && row.startedAt && Date.now() - row.startedAt > IMPORT_TIMEOUT_MS)
      .forEach(row => update(row.documentId, { status: 'failed', error: t('studio.online_form.too_long') }))
  }

  /** The imports still reading, asked about per workspace (the status route is a workspace's). */
  function poll(token) {
    if (token !== generation) return
    const waiting = rows.value.filter(row => row.status === 'reading' && row.completionId !== null)
    if (!waiting.length) return
    const workspaces = [...new Set(waiting.map(row => String(row.workspaceId)))]
    Promise.allSettled(workspaces.map(id => lookAt(waiting.filter(row => String(row.workspaceId) === id), token)))
      .then(() => {
        if (token !== generation) return
        // A look that failed is not a failed import: the read goes on on the server.
        expire()
        schedule(token)
      })
  }

  function lookAt(waiting, token) {
    return formsApi.bulkImport.status(waiting[0].workspaceId, waiting.map(row => row.completionId))
      .then((response) => {
        if (token !== generation) return
        const byId = new Map((response?.documents ?? []).map(item => [String(item.completion_id), item]))
        waiting.forEach((row) => {
          const outcome = importOutcome(byId.get(String(row.completionId)))
          if (outcome.status === 'done') {
            update(row.documentId, { status: 'done', form: outcome.form, report: outcome.report })
          }
          else if (outcome.status === 'failed') {
            const said = outcome.reason === 'no_form' ? '' : readableMessage(outcome.error, { locale: locale.value })
            update(row.documentId, { status: 'failed', error: said || t(outcome.reason === 'no_form' ? 'studio.online_form.no_form' : 'studio.online_form.failed') })
          }
        })
      })
  }

  function startNext(token) {
    if (starting || token !== generation) return
    const next = rows.value.find(row => row.status === 'queued')
    if (!next) return
    starting = true
    update(next.documentId, { status: 'starting', startedAt: Date.now() })

    studioApi.documents.importForm(next.workspaceId, next.documentId)
      .then((response) => {
        if (token !== generation) return
        update(next.documentId, { status: 'reading', completionId: response?.completion_id ?? null })
        invalidateEnterpriseUsage()
        schedule(token)
      })
      .catch((cause) => {
        if (token !== generation) return
        const kind = importRefusal(cause)
        if (kind) {
          // Said once, for the person: the plan's own upgrade prompt, and no more starts for this answer.
          if (kind === 'plan_limit') handlePlanLimitError(cause)
          const answerId = next.answerId
          refusal.value = { kind, answerId }
          rows.value = rows.value.map(row => (row.answerId === answerId && ['queued', 'starting'].includes(row.status) ? { ...row, status: 'skipped' } : row))
          return
        }
        update(next.documentId, { status: 'failed', error: readableServerMessage(cause, { locale: locale.value }) || t('studio.online_form.failed') })
      })
      .finally(() => {
        if (token !== generation) return
        starting = false
        startNext(token)
      })
  }

  /**
   * Forms to import for an answer, `[{ id, label }]`. One already on its way or
   * imported is left as it is; one that failed or was not started goes again.
   */
  function add(workspaceId, documents, answerId) {
    if (workspaceId == null) return []
    // A new try clears a refusal: the allowance may have been raised, the service may be back.
    refusal.value = null
    const fresh = documents.filter(doc => doc.id && !isActive(workspaceId, doc.id))
    if (!fresh.length) return []
    const ids = new Set(fresh.map(doc => doc.id))
    rows.value = [
      ...rows.value.filter(row => !(String(row.workspaceId) === String(workspaceId) && ids.has(row.documentId))),
      ...fresh.map(doc => ({ workspaceId, documentId: doc.id, answerId, label: doc.label, status: 'queued', completionId: null, form: null, error: '', startedAt: null })),
    ]
    startNext(generation)
    return fresh.map(doc => doc.id)
  }


  return {
    rows,
    refusal: computed(() => refusal.value),
    add,
    isActive,
    reset,
  }
}
