import { cashcowErrorCode } from './useCashCowApp'
import { readableMessage } from '~/lib/server-message'
import { pathSegment } from '~/lib/api/path-segment.js'

/*
 * After-purchase rules for one store: what a paying customer is sent, when,
 * and how — plus what the editor needs to set one up (the workspace's forms,
 * the store's recent orders for sample values, its products).
 *
 * Plain calls rather than a query cache, like the storefront forms: the list
 * belongs to one store session in one frame and changes only through here.
 */
export function useCashCowAutomations(app) {
  const automations = ref([])
  const plan = ref({ after_purchase: false, phone_delivery: false })
  const smsAttestation = ref(null)
  const orderKeys = ref([])
  const statuses = ref([])
  const forms = ref([])
  const createUrl = ref(null)
  const loading = ref(true)
  const failed = ref(false)
  const recent = reactive({ loading: false, loaded: false, available: false, orders: [] })

  function guard(error) {
    if (cashcowErrorCode(error) === 'session_expired') app.fail('session_expired')
    throw error
  }

  function adopt(payload) {
    automations.value = payload?.automations || []
    plan.value = payload?.plan || { after_purchase: false, phone_delivery: false }
    smsAttestation.value = payload?.sms_attestation || null
    orderKeys.value = payload?.order_keys || []
    statuses.value = payload?.statuses || []
  }

  function load() {
    loading.value = true
    failed.value = false
    return Promise.all([app.api.get('/automations'), app.api.get('/forms')])
      .then(([rulePayload, formPayload]) => {
        adopt(rulePayload)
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

  /** Quietly, when the tab comes back into view: counts and pauses move on their own. */
  function refresh() {
    return app.api.get('/automations')
      .then(adopt)
      .catch(() => {
        // What is on screen stays usable; the next look tries again.
      })
  }

  function refreshForms() {
    return app.api.get('/forms')
      .then((payload) => {
        forms.value = payload?.forms || []
      })
      .catch(() => {})
  }

  function loadRecent() {
    if (recent.loaded || recent.loading) return Promise.resolve()
    recent.loading = true
    return app.api.get('/orders/recent')
      .then((payload) => {
        recent.available = Boolean(payload?.available)
        recent.orders = payload?.orders || []
        recent.loaded = true
      })
      .catch(() => {
        recent.available = false
      })
      .finally(() => {
        recent.loading = false
      })
  }

  function replace(rule) {
    const index = automations.value.findIndex((item) => item.id === rule.id)
    if (index >= 0) automations.value.splice(index, 1, rule)
    else automations.value.push(rule)
    return rule
  }

  async function save(body, id = null) {
    const request = id ? app.api.put(`/automations/${pathSegment(id)}`, body) : app.api.post('/automations', body)
    return request.then((payload) => replace(payload.automation)).catch(guard)
  }

  async function pause(rule) {
    return app.api.put(`/automations/${pathSegment(rule.id)}`, { status: 'paused' })
      .then((payload) => replace(payload.automation))
      .catch(guard)
  }

  /** The rule as it was, switched back on for new orders. */
  async function resume(rule) {
    return app.api.put(`/automations/${pathSegment(rule.id)}`, { status: 'active' })
      .then((payload) => replace(payload.automation))
      .catch(guard)
  }

  async function remove(rule) {
    return app.api.delete(`/automations/${pathSegment(rule.id)}`)
      .then(() => {
        automations.value = automations.value.filter((item) => item.id !== rule.id)
      })
      .catch(guard)
  }

  async function sendSample(rule) {
    return app.api.post(`/automations/${pathSegment(rule.id)}/test`, {}).catch(guard)
  }

  function attest() {
    return app.api.post('/sms-attestation', { accepted: true })
      .then((payload) => {
        smsAttestation.value = payload?.sms_attestation || null
        return smsAttestation.value
      })
      .catch(guard)
  }

  function withdrawAttestation() {
    return app.api.delete('/sms-attestation')
      .then(() => {
        smsAttestation.value = null
        automations.value = automations.value.map((rule) => ({ ...rule, send_sms: false }))
      })
      .catch(guard)
  }

  async function fields(formId) {
    return app.api.get(`/forms/${pathSegment(formId)}/fields`).catch(guard)
  }

  function products() {
    return app.api.get('/catalog/products').catch(() => ({ available: false, products: [] }))
  }

  return {
    automations,
    plan,
    smsAttestation,
    orderKeys,
    statuses,
    forms,
    createUrl,
    loading,
    failed,
    recent,
    load,
    refresh,
    refreshForms,
    loadRecent,
    save,
    pause,
    resume,
    remove,
    sendSample,
    attest,
    withdrawAttestation,
    fields,
    products,
  }
}

export const DELAY_OPTIONS = [
  { value: 0, label: 'מיד', sentence: 'מיד' },
  { value: 60, label: 'אחרי שעה', sentence: 'שעה אחרי ההזמנה' },
  { value: 1440, label: 'למחרת', sentence: 'יום אחרי ההזמנה' },
]

export const MODE_COPY = {
  fill: {
    title: 'למלא טופס',
    body: 'הלקוח מקבל קישור לטופס, כשהפרטים מההזמנה כבר ממולאים בו.',
    icon: 'i-heroicons-pencil-square',
    done: 'מולא',
  },
  sign: {
    title: 'לחתום על מסמך',
    body: 'הלקוח מקבל מסמך אישי, ממולא בפרטי ההזמנה, וחותם עליו דיגיטלית.',
    icon: 'i-heroicons-pencil',
    done: 'נחתם',
  },
}

/** "Paid or delivered", in the store's own words. */
export function describeStatuses(codes, statuses) {
  const labels = (codes || [])
    .map((code) => statuses.find((status) => status.code === code)?.label)
    .filter(Boolean)
    .map((label) => label.replace(/\s*\(.*\)$/, ''))
  if (!labels.length) return ''
  if (labels.length === 1) return labels[0]
  return `${labels.slice(0, -1).join(', ')} או ${labels[labels.length - 1]}`
}

export function describeProducts(filter) {
  const count = (filter?.ids?.length || 0) || (filter?.names?.length || 0)
  if (!count) return 'כל הזמנה'
  return count === 1 ? 'הזמנה עם המוצר שבחרתם' : `הזמנה עם אחד מ-${count} המוצרים שבחרתם`
}

export function blankRule() {
  return {
    id: null,
    form_id: null,
    mode: 'fill',
    statuses: [4],
    // Option ids: the product id where CashCow gave one, its name otherwise.
    products: { scope: 'all', selection: [] },
    field_map: {},
    send_sms: false,
    delay_minutes: 0,
  }
}

export function ruleDraftFrom(rule) {
  const blank = blankRule()
  const ids = (rule.product_filter?.ids || []).map(String)
  const names = rule.product_filter?.names || []
  return {
    ...blank,
    id: rule.id,
    form_id: rule.form?.id ?? rule.form_id ?? null,
    mode: rule.mode === 'sign' ? 'sign' : 'fill',
    statuses: [...(rule.statuses || blank.statuses)],
    products: { scope: ids.length || names.length ? 'some' : 'all', selection: ids.length ? ids : [...names] },
    field_map: { ...(rule.field_map || {}) },
    send_sms: Boolean(rule.send_sms),
    delay_minutes: Number(rule.delay_minutes) || 0,
  }
}

/**
 * The stored shape the API takes. Products go as ids and names both: an order
 * matches on either, so a product CashCow lists without an id still counts.
 *
 * @param {Array<{id:string,name:string}>} options the products the picker offered
 */
export function ruleBody(draft, options = [], extra = {}) {
  const some = draft.products.scope === 'some'
  const selection = some ? draft.products.selection : []
  const names = selection
    .map((id) => options.find((option) => option.id === id)?.name || (/^\d+$/.test(id) ? null : id))
    .filter(Boolean)
  return {
    form_id: draft.form_id,
    mode: draft.mode,
    statuses: draft.statuses,
    product_filter: some ? { ids: selection.filter((id) => /^\d+$/.test(id)), names } : null,
    field_map: draft.field_map,
    send_sms: draft.mode === 'fill' && draft.send_sms,
    delay_minutes: draft.delay_minutes,
    ...extra,
  }
}

const SUGGESTIONS = [
  ['customer_email', (field, name) => field.type === 'email' || /מייל|אימייל|דוא"?ל|e-?mail/i.test(name)],
  ['customer_phone', (field, name) => field.type === 'phone_number' || /טלפון|נייד|סלולרי|phone|mobile/i.test(name)],
  ['customer_first_name', (_field, name) => /שם\s*פרטי|first\s*name/i.test(name)],
  ['customer_last_name', (_field, name) => /שם\s*(ה)?משפחה|last\s*name|surname/i.test(name)],
  ['customer_full_name', (_field, name) => /שם\s*מלא|full\s*name|^\s*(ה)?שם\s*$|^\s*name\s*$|שם\s*(ה)?(לקוח|מזמין|קונה)/i.test(name)],
  ['order_id', (_field, name) => /מספר\s*(ה)?הזמנה|order\s*(id|number|no|#)/i.test(name)],
  ['order_date', (field, name) => field.type === 'date' && /הזמנה|רכישה|order|purchase/i.test(name)],
  ['order_total', (field, name) => /סכום|מחיר|לתשלום|total|amount/i.test(name) && field.type !== 'date'],
  ['products', (_field, name) => /מוצר|פריט|product|item/i.test(name)],
  ['city', (_field, name) => /^\s*(עיר|ישוב|יישוב|city)\s*$/i.test(name)],
  ['address_full', (_field, name) => /כתובת|address/i.test(name)],
  ['shipping_method', (_field, name) => /משלוח|shipping|delivery/i.test(name)],
  ['payment_method', (_field, name) => /אמצעי\s*תשלום|payment/i.test(name)],
  ['customer_note', (_field, name) => /הער(ה|ות)|note/i.test(name)],
]

/**
 * A first guess at which order detail fills which field, from the field's type
 * and name. Each detail goes to one field at most; the merchant reviews it all.
 *
 * @returns {Record<string,string>} order detail key => field id
 */
export function suggestFieldMap(fields) {
  const map = {}
  const taken = new Set()
  for (const [key, matches] of SUGGESTIONS) {
    const field = fields.find((candidate) => candidate.prefillable
      && !taken.has(candidate.id)
      && matches(candidate, String(candidate.name || '')))
    if (field) {
      map[key] = field.id
      taken.add(field.id)
    }
  }
  return map
}

/** The message a refused save carries, when it is ours to show. */
export function automationError(error) {
  const fieldErrors = error?.data?.errors
  if (fieldErrors && typeof fieldErrors === 'object') {
    const first = Object.values(fieldErrors).flat().find((message) => readableMessage(message))
    if (first) return first
  }
  return readableMessage(error?.data?.message) || 'השמירה לא הצליחה. בדקו את החיבור לאינטרנט ונסו שוב.'
}

/** "₪189" for whole shekels, "₪119.80" otherwise. */
export function formatMoney(value) {
  if (value === null || value === undefined || value === '' || Number.isNaN(Number(value))) return ''
  const amount = Number(value)
  const digits = Number.isInteger(amount) ? 0 : 2
  try {
    return new Intl.NumberFormat('he-IL', { style: 'currency', currency: 'ILS', minimumFractionDigits: digits, maximumFractionDigits: digits }).format(amount)
  } catch {
    return `₪${amount.toFixed(digits)}`
  }
}
