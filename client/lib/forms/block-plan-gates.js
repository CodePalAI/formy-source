import blocksTypes from '~/data/blocks_types.json'
import { FALLBACK_PLAN_MATRIX } from '../billing/plan-matrix.js'
import { formPlanWorkspace, minimumFamilyForScenario, planFeatureFor, workspaceHasPlanFeature } from '../plan/feature-gates.js'
import { minimumTierForPlanLimit } from '../plan/limit-gates.js'
import { repeaterPlanFieldCount } from './repeater.js'
import { PAYMENTS_PLAN_REQUIRED, takesProviderPayments } from './payments/cardcom-block.js'
import { isProviderPaymentBlock } from './payments/resolvePaymentAmount.js'
import { fieldStampMode } from './signature-stamp.js'

const FORM_PAYMENTS = 'form_payments'

/**
 * Payments through the business's own terminal are sold from Lite. A saved
 * provider block always needs them; the palette's bare "payment" tile needs
 * them wherever it would add one. A deployment that only runs the dormant
 * Stripe block keeps that block as it was. Not `required_feature` in
 * blocks_types.json: the capability manifest and the MCP catalogs read that
 * key, and the tile is a Cardcom block only for some workspaces.
 */
function paysThroughProvider(block, entitlement) {
  if (typeof block === 'string') return block === 'payment' && takesProviderPayments(entitlement)
  return isProviderPaymentBlock(block)
}

function hasPlanFeature(entitlement, feature) {
  if (feature === FORM_PAYMENTS) {
    // The server's verdict, where the workspace carries it, already folds in
    // the plan, a grant and the trial.
    if (entitlement?.payments_state) return entitlement.payments_state !== PAYMENTS_PLAN_REQUIRED
    return workspaceHasPlanFeature(entitlement, planFeatureFor(FORM_PAYMENTS))
  }
  return workspaceHasPlanFeature(entitlement, feature)
}

function blockRequiredPlanFeatures(block, entitlement = null) {
  const type = typeof block === 'string' ? block : block?.type || block?.name
  const features = []
  const feature = blocksTypes[type]?.required_feature
  if (feature) features.push(feature)
  if (paysThroughProvider(block, entitlement)) features.push(FORM_PAYMENTS)
  if (block?.secret_input) features.push('secret_input')
  if (block?.file_upload) features.push('file_upload')
  // "חתימה וחותמת": the signer uploads their stamp, so it is sold with uploads.
  if (fieldStampMode(block) !== 'off') features.push('file_upload')
  if (block?.generates_uuid || block?.generates_auto_increment_id) features.push('generated_ids')
  if (['select', 'multi_select'].includes(type)) {
    const options = block[type]?.options
    if ((block.option_display_mode && block.option_display_mode !== 'text_only')
      || (Array.isArray(options) && options.some(option => option?.image))) features.push('file_upload')
  }
  return [...new Set(features)]
}

export function blockRequiredPlanFeature(block) {
  return blockRequiredPlanFeatures(block)[0] || null
}

function featureRestriction(feature) {
  return { type: 'plan_limit', code: feature, feature, target_plan: minimumFamilyForScenario(feature) }
}

function fieldCount(properties) {
  return (properties || []).reduce((count, field) => (
    !field || field.type?.startsWith('nf-') ? count : count + repeaterPlanFieldCount(field)
  ), 0)
}

function fieldLimitRestriction(required, entitlement, matrix) {
  const limit = entitlement?.limits?.fields_per_form
  if (limit === undefined || limit === null) return null
  if (required <= Number(limit)) return null
  return {
    type: 'plan_limit',
    code: 'fields_per_form',
    feature: 'fields_per_form',
    limit: Number(limit),
    current: required,
    target_plan: minimumTierForPlanLimit('fields_per_form', required, {
      matrix,
      currentTier: entitlement?.plan_tier,
    }),
  }
}

// A draft saves at any length; the plan's question cap applies when a form
// goes public, and is enforced there. So only a live form is stopped from
// growing past it.
function capsFieldCount(form, entitlement) {
  return entitlement?.limits?.fields_per_form != null && form?.visibility !== 'draft'
}

function highestPlanRestriction(restrictions, matrix, entitlement) {
  const unavailable = restrictions.find(restriction => restriction?.target_plan === null)
  const tiers = matrix?.tier_order || FALLBACK_PLAN_MATRIX.tier_order
  const result = unavailable || restrictions.filter(Boolean).reduce((highest, restriction) => (
    !highest || tiers.indexOf(restriction.target_plan) > tiers.indexOf(highest.target_plan)
      ? restriction
      : highest
  ), null)
  return result && entitlement?.id != null
    ? { ...result, context: { workspace_id: entitlement.id } }
    : result
}

export function blockPlanRestriction(block, form, workspace, matrix) {
  const entitlement = formPlanWorkspace(form, workspace)
  const restrictions = blockRequiredPlanFeatures(block, entitlement)
    .filter(feature => !hasPlanFeature(entitlement, feature))
    .map(featureRestriction)
  const property = typeof block === 'string'
    ? { type: block, ...blocksTypes[block]?.default_values }
    : block
  if (capsFieldCount(form, entitlement) && !(property?.type || property?.name || '').startsWith('nf-')) {
    restrictions.push(fieldLimitRestriction(
      fieldCount(form?.properties) + repeaterPlanFieldCount(property), entitlement, matrix,
    ))
  }
  return highestPlanRestriction(restrictions, matrix, entitlement)
}

function introducesPlanFeature(field, previous, feature) {
  if (!blockRequiredPlanFeatures(previous).includes(feature)) return true
  if (feature === 'generated_ids') {
    return ['generates_uuid', 'generates_auto_increment_id']
      .some(key => field[key] && !previous[key])
  }
  if (feature === 'file_upload') {
    if ((field.type === 'files' && previous.type !== 'files') || (field.file_upload && !previous.file_upload)) return true
    if (fieldStampMode(field) !== 'off' && fieldStampMode(previous) === 'off') return true
    const displayMode = field.option_display_mode || 'text_only'
    if (displayMode !== 'text_only' && displayMode !== (previous.option_display_mode || 'text_only')) return true
    const previousOptions = previous[previous.type]?.options
    const previousImages = new Set((Array.isArray(previousOptions) ? previousOptions : [])
      .map(option => option?.image).filter(Boolean))
    const options = field[field.type]?.options
    return Array.isArray(options) && options.some(option => option?.image && !previousImages.has(option.image))
  }
  return false
}

/**
 * The first plan restriction a replacement block list would run into.
 *
 * `ignoreFieldLimit` is for a list the owner already has on paper - a form
 * copied whole from their own file. Refusing it at the field cap would hand
 * back a form cut short with no way to see the rest; it lands, and the cap is
 * enforced where the form is published (or a live form saved), with
 * `fieldLimitOverage` saying by how much.
 */
export function propertiesPlanRestriction(properties, form, workspace, matrix, { ignoreFieldLimit = false } = {}) {
  const entitlement = formPlanWorkspace(form, workspace)
  const existing = new Map((form?.properties || [])
    .filter(field => field?.id != null)
    .map(field => [String(field.id), field]))
  const restrictions = properties.flatMap((field) => {
    const previous = field?.id == null ? null : existing.get(String(field.id))
    return blockRequiredPlanFeatures(field, entitlement)
      .filter(feature => !hasPlanFeature(entitlement, feature) && introducesPlanFeature(field, previous, feature))
      .map(featureRestriction)
  })
  if (!ignoreFieldLimit && capsFieldCount(form, entitlement)) {
    const required = fieldCount(properties)
    if (required > fieldCount(form?.properties)) {
      restrictions.push(fieldLimitRestriction(required, entitlement, matrix))
    }
  }
  return highestPlanRestriction(restrictions, matrix, entitlement)
}

/**
 * How far a block list is over the plan's field cap, as the restriction an
 * upgrade prompt takes, or null when it fits.
 *
 * Absolute, and blind to visibility, unlike the checks above, which only stop
 * a live list from growing past the cap: this answers whether the form could
 * go public as it stands, however it came to hold what it does.
 */
export function fieldLimitOverage(properties, form, workspace, matrix) {
  const entitlement = formPlanWorkspace(form, workspace)
  const restriction = fieldLimitRestriction(fieldCount(properties), entitlement, matrix)

  return restriction && entitlement?.id != null
    ? { ...restriction, context: { workspace_id: entitlement.id } }
    : restriction
}
