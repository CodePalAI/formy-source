/**
 * What the register page's "paper to signed" stage shows.
 *
 * The stage plays a real Formy form: the template the visitor came to sign up
 * for when there is one, otherwise a real popular public template. Only the
 * labels come from the template; the typed values are examples (the stage
 * says so under it), the phone number is the one the product already uses as
 * its placeholder, and the whole stage is presentational (aria-hidden), so
 * nothing here is ever sent.
 *
 * Values are chosen from the field's label and type so the demo reads as a
 * believable filled form in Hebrew. Fields that would ask for an ID number,
 * a card or a password are skipped rather than faked, and dates are avoided
 * because a date in cached HTML goes stale.
 */

// The fallback is the public rental-agreement template, as published at
// /templates/rental-agreement-form-template. The labels and the submit text
// are the template's own.
export const STAGE_FALLBACK = Object.freeze({
  title: 'הסכם שכירות',
  fields: Object.freeze([
    Object.freeze({ label: 'שם השוכר', value: 'נועה אבירם', ltr: false }),
    Object.freeze({ label: 'טלפון השוכר', value: '050-123-4567', ltr: true }),
    Object.freeze({ label: 'כתובת הנכס המושכר', value: 'הנרקיסים 14, רמת גן', ltr: false }),
  ]),
  signature: 'חתימת השוכר',
  submitLabel: 'שמירת הסכם השכירות',
})

const MAX_FIELDS = 3
const HEBREW = /[\u0590-\u05FF]/
const SENSITIVE = /זהות|ח[״"]?פ|ח\.פ|דרכון|אשראי|כרטיס|סיסמ|חשבון בנק|מספר חשבון|iban|cvv/i
const SUPPORTED_TYPES = new Set(['text', 'phone_number', 'email', 'number', 'select'])

const PERSON_NAME = 'נועה אבירם'
const BUSINESS_NAME = 'סטודיו אבירם'

/**
 * @param {{ type?: string, name?: string, select?: { options?: Array<{ name?: string }> } }} field
 * @returns {{ value: string, ltr: boolean } | null}
 */
export function sampleValueFor(field) {
  const type = field?.type
  const label = typeof field?.name === 'string' ? field.name : ''
  if (!SUPPORTED_TYPES.has(type) || !label.trim() || SENSITIVE.test(label)) return null

  if (type === 'phone_number' || /טלפון|נייד|פלאפון/.test(label)) {
    return { value: '050-123-4567', ltr: true }
  }
  if (type === 'email' || /אימייל|מייל|דוא[״"]?ל/i.test(label)) {
    return { value: 'noa.aviram@example.com', ltr: true }
  }
  if (type === 'select') {
    const option = field?.select?.options?.find(item => typeof item?.name === 'string' && item.name.trim())
    return option ? { value: option.name.trim(), ltr: false } : null
  }
  if (type === 'number') {
    return /₪|שכר|מחיר|סכום|תשלום|עלות|דמי/.test(label)
      ? { value: '5,200 ₪', ltr: false }
      : { value: '3', ltr: true }
  }
  if (/כתובת|רחוב|יישוב|עיר/.test(label)) {
    return { value: 'הנרקיסים 14, רמת גן', ltr: false }
  }
  if (/שם/.test(label)) {
    return /חברה|עסק|ארגון|ספק|מעסיק|סטודיו|מוסד/.test(label)
      ? { value: BUSINESS_NAME, ltr: false }
      : { value: PERSON_NAME, ltr: false }
  }
  if (/תפקיד/.test(label)) return { value: 'מנהלת משרד', ltr: false }
  if (/הערות|תיאור|פרטים|תנאים/.test(label)) return { value: 'כמסוכם בשיחה', ltr: false }

  return null
}

/**
 * Builds the stage from a template detail (the `/templates/{slug}` payload).
 * Returns null when the template cannot fill a believable stage, in which
 * case the page falls back to STAGE_FALLBACK.
 */
export function stageFromTemplate(template) {
  const structure = template?.structure && typeof template.structure === 'object' ? template.structure : null
  const properties = Array.isArray(structure?.properties) ? structure.properties : []
  const visible = properties.filter(field => field && !field.hidden && typeof field.type === 'string')

  const fields = []
  for (const field of visible) {
    if (fields.length >= MAX_FIELDS) break
    // The stage is Hebrew; a template authored in another language falls
    // back rather than mixing English labels with Hebrew answers.
    if (!HEBREW.test(field.name ?? '')) continue
    const sample = sampleValueFor(field)
    if (sample) fields.push({ label: field.name.trim(), value: sample.value, ltr: sample.ltr })
  }
  const title = [structure?.title, template?.name].find(value => typeof value === 'string' && HEBREW.test(value))
  if (fields.length < 2 || !title) return null

  const signatureField = visible.find(field => field.type === 'signature' && typeof field.name === 'string' && HEBREW.test(field.name))
  const submitText = typeof structure?.submit_button_text === 'string' ? structure.submit_button_text.trim() : ''

  return {
    title: title.trim(),
    fields,
    signature: signatureField ? signatureField.name.trim() : null,
    submitLabel: HEBREW.test(submitText) ? submitText : 'שליחה',
  }
}
