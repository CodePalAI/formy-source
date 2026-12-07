import { cashcowErrorCode } from './useCashCowApp'
import { readableMessage } from '~/lib/server-message'
import { pathSegment } from '~/lib/api/path-segment.js'

/*
 * The forms a store shows, and the workspace forms it could show.
 *
 * Plain calls rather than a query cache: the list belongs to one store
 * session in one frame, changes only through this screen, and every write
 * returns the row it wrote.
 */
export function useCashCowPlacements(app) {
  const placements = ref([])
  const forms = ref([])
  const createUrl = ref(null)
  const loading = ref(true)
  const failed = ref(false)

  function guard(error) {
    if (cashcowErrorCode(error) === 'session_expired') app.fail('session_expired')
    throw error
  }

  function load() {
    loading.value = true
    failed.value = false
    return Promise.all([app.api.get('/placements'), app.api.get('/forms')])
      .then(([placementPayload, formPayload]) => {
        placements.value = placementPayload?.placements || []
        forms.value = formPayload?.forms || []
        createUrl.value = formPayload?.create_url || null
      })
      .catch((error) => {
        if (cashcowErrorCode(error) === 'session_expired') {
          app.fail('session_expired')
          return
        }
        failed.value = true
      })
      .finally(() => {
        loading.value = false
      })
  }

  function refreshForms() {
    return app.api.get('/forms')
      .then((payload) => {
        forms.value = payload?.forms || []
      })
      .catch(() => {
        // The list on screen stays usable; the next focus tries again.
      })
  }

  async function save(draft) {
    const body = {
      form_id: draft.form_id,
      mode: draft.mode,
      status: draft.status,
      pages: draft.pages,
      appearance: draft.appearance,
      trigger: draft.trigger,
      frequency: draft.frequency,
      prefill: draft.prefill,
    }
    const request = draft.id ? app.api.put(`/placements/${pathSegment(draft.id)}`, body) : app.api.post('/placements', body)
    return request
      .then((payload) => {
        const saved = payload.placement
        const index = placements.value.findIndex((item) => item.id === saved.id)
        if (index >= 0) placements.value.splice(index, 1, saved)
        else placements.value.push(saved)
        return saved
      })
      .catch(guard)
  }

  async function setStatus(placement, status) {
    return app.api.put(`/placements/${pathSegment(placement.id)}`, { status })
      .then((payload) => {
        const index = placements.value.findIndex((item) => item.id === placement.id)
        if (index >= 0) placements.value.splice(index, 1, payload.placement)
        return payload.placement
      })
      .catch(guard)
  }

  async function remove(placement) {
    return app.api.delete(`/placements/${pathSegment(placement.id)}`)
      .then(() => {
        placements.value = placements.value.filter((item) => item.id !== placement.id)
      })
      .catch(guard)
  }

  function previewUrl() {
    return app.api.post('/placements/preview', {}).then((payload) => payload.url).catch(guard)
  }

  async function fields(formId) {
    return app.api.get(`/forms/${pathSegment(formId)}/fields`).catch(guard)
  }

  function products() {
    return app.api.get('/catalog/products').catch(() => ({ available: false, products: [] }))
  }

  return { placements, forms, createUrl, loading, failed, load, refreshForms, save, setStatus, remove, previewUrl, fields, products }
}

/** The message a refused save carries, when it is ours to show. */
export function placementError(error) {
  const fieldErrors = error?.data?.errors
  if (fieldErrors && typeof fieldErrors === 'object') {
    const first = Object.values(fieldErrors).flat().find((message) => readableMessage(message))
    if (first) return first
  }
  return readableMessage(error?.data?.message) || 'השמירה לא הצליחה. בדקו את החיבור לאינטרנט ונסו שוב.'
}

export const MODE_COPY = {
  button: {
    title: 'כפתור צף',
    body: 'כפתור קבוע בפינת המסך שפותח את הטופס. מתאים ליצירת קשר ולהצעות מחיר.',
    icon: 'i-heroicons-cursor-arrow-rays',
  },
  popup: {
    title: 'חלון קופץ',
    body: 'הטופס נפתח לבד: אחרי כמה שניות, בגלילה, או כשהגולש עומד לצאת.',
    icon: 'i-heroicons-window',
  },
  inline: {
    title: 'בתוך העמוד',
    body: 'הטופס מופיע כחלק מהעמוד: בעמוד מוצר, בדף תוכן או בעמוד התודה.',
    icon: 'i-heroicons-document-text',
  },
}

/** "Where" in one short line, for the list. */
export function describePages(pages) {
  if (!pages || pages.scope === 'all') return 'בכל האתר'
  const parts = []
  if (pages.home) parts.push('דף הבית')
  if (pages.products?.enabled) {
    const count = pages.products.ids?.length || 0
    parts.push(count ? (count === 1 ? 'מוצר אחד' : `${count} מוצרים`) : 'עמודי מוצר')
  }
  if (pages.categories?.enabled) parts.push('עמודי קטגוריה')
  if (pages.content?.enabled) {
    const count = pages.content.paths?.length || 0
    parts.push(count ? (count === 1 ? 'דף תוכן אחד' : `${count} דפי תוכן`) : 'דפי תוכן')
  }
  if (pages.thank_you) parts.push('עמוד התודה')
  return parts.join(', ')
}

export function blankDraft() {
  return {
    id: null,
    form_id: null,
    mode: 'button',
    status: 'active',
    pages: {
      scope: 'all',
      home: false,
      products: { enabled: false, ids: [] },
      categories: { enabled: false },
      content: { enabled: false, paths: [] },
      thank_you: false,
    },
    appearance: { label: 'השאירו פרטים', color: 'store', side: 'end' },
    trigger: { kind: 'delay', seconds: 8, percent: 50 },
    frequency: { kind: 'days', days: 7 },
    prefill: {},
  }
}

export function draftFrom(placement) {
  const blank = blankDraft()
  return {
    ...blank,
    id: placement.id,
    form_id: placement.form?.id ?? null,
    mode: placement.mode,
    status: placement.status,
    pages: {
      ...blank.pages,
      ...(placement.pages || {}),
      products: { ...blank.pages.products, ...(placement.pages?.products || {}) },
      categories: { ...blank.pages.categories, ...(placement.pages?.categories || {}) },
      content: { ...blank.pages.content, ...(placement.pages?.content || {}) },
    },
    appearance: { ...blank.appearance, ...(placement.appearance || {}) },
    trigger: { ...blank.trigger, ...(placement.trigger || {}) },
    frequency: { ...blank.frequency, ...(placement.frequency || {}) },
    prefill: { ...(placement.prefill || {}) },
  }
}
