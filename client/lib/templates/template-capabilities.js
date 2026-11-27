/**
 * @fileoverview The capabilities a template's form uses, read from its own
 * definition rather than from anything written about it: a signature field, a
 * file upload, calculated fields, scoring, conditional logic, an item list,
 * page breaks and so on.
 *
 * Template pages cite these ids in their page provenance (SEO + GEO plan item
 * #2, client/scripts/seo/page-provenance-inventory.mjs), so the drift report
 * notices, for example, a template whose form holds a block that production
 * has switched off. They also show them, as the "built with" chips of each
 * template page and the reverse lists on the capability pages (plan item #10,
 * lib/templates/template-capability-chips.js and template-capability-index.js).
 * The ids are capability-manifest ids
 * (client/data/capabilities.js) where the manifest has one, and otherwise row
 * ids of the /features directory (client/data/seo/capability-directory.js) or
 * `CODE_CAPABILITIES` ids (client/data/seo/page-provenance.js), so a page that
 * links a capability's owner can resolve it from the same id.
 */

/** Blocks that are a capability by their type alone. */
export const CAPABILITY_BY_BLOCK_TYPE = Object.freeze({
  signature: 'signature-field',
  files: 'file-upload',
  computed: 'calculated-fields',
  repeater: 'repeatable-group',
  barcode: 'barcode-scanner',
  qrcode: 'barcode-scanner',
  payment: 'payment-field',
  password: 'masked-input',
  'nf-page-break': 'form-styles-and-pages',
})

const hasLogic = (property) => {
  const logic = property?.logic
  if (!logic || typeof logic !== 'object') return false
  const conditions = logic.conditions
  const hasConditions = Array.isArray(conditions?.children) ? conditions.children.length > 0 : Boolean(conditions)
  return hasConditions && Array.isArray(logic.actions) && logic.actions.length > 0
}

// A block hidden until its own condition shows it is a conditional question,
// which 'conditional-logic' already counts, not a hidden field.
const shownByLogic = (property) => hasLogic(property) && property.logic.actions.includes('show-block')

const hasValue = (value) => (Array.isArray(value)
  ? value.length > 0
  : value !== null && value !== undefined && value !== '' && value !== false)

// A value the respondent sees but cannot change: the ״מושבת״ state with a value
// of the field's own, or today's date, already in it.
const lockedWithValue = (property) => property?.disabled === true && property?.hidden !== true
  && (hasValue(property.prefill) || property.prefill_today === true)

/** What one block adds, in the order it is checked. */
function blockCapabilities(property) {
  const ids = []
  const byType = CAPABILITY_BY_BLOCK_TYPE[property?.type]
  if (byType) ids.push(byType)
  if (hasLogic(property)) ids.push('conditional-logic')
  if (property?.option_scores_enabled === true) ids.push('option-scores')
  if ((property?.hidden === true && !shownByLogic(property))
    || property?.generates_uuid === true || property?.generates_auto_increment_id === true) {
    ids.push('hidden-fields-and-ids')
  }
  if (lockedWithValue(property)) ids.push('read-only-prefill')
  if (property?.input_mask) ids.push('input-masks')
  if (property?.secret_input === true) ids.push('masked-input')
  if (property?.remember_on_device === true) ids.push('remember-on-device')
  return ids
}

/**
 * What the form's own settings switch on: bot protection, a PDF per response,
 * partial and editable responses, a response limit, a redirect when it ends,
 * the focused (one question a screen) style.
 */
export function templateSettingCapabilities(structure) {
  const ids = []
  if (structure?.use_captcha === true) ids.push('bot-protection')
  if (structure?.pdf_settings?.enabled === true) ids.push('response-pdf')
  if (structure?.enable_partial_submissions === true) ids.push('partial-submissions')
  if (structure?.editable_submissions === true) ids.push('editable-submissions')
  if (Number(structure?.max_submissions_count) > 0) ids.push('close-form')
  if (typeof structure?.redirect_url === 'string' && structure.redirect_url.trim() !== '') ids.push('endings')
  if (structure?.presentation_style === 'focused') ids.push('form-styles-and-pages')
  return ids
}

/**
 * The blocks that make a form use one capability, in form order: its
 * signature fields for 'signature-field', its questions with a condition for
 * 'conditional-logic'. Empty for a capability that only the form's settings
 * switch on, and for a definition without typed blocks.
 */
export function templateCapabilityBlocks(structure, id) {
  const properties = Array.isArray(structure?.properties) ? structure.properties : []
  return properties.filter((property) => blockCapabilities(property).includes(id))
}

/**
 * The capability ids a form definition uses, each once, in the order they
 * first appear: its blocks, then its settings. Null when the definition has
 * no typed blocks to read (a Hebrew overlay of a template the API defines),
 * because then what the form holds is not known here.
 */
export function templateCapabilities(structure) {
  const properties = Array.isArray(structure?.properties) ? structure.properties : null
  if (!properties || !properties.some((property) => typeof property?.type === 'string')) return null
  const ids = new Set()
  for (const property of properties) {
    for (const id of blockCapabilities(property)) ids.add(id)
  }
  for (const id of templateSettingCapabilities(structure)) ids.add(id)
  return [...ids]
}
