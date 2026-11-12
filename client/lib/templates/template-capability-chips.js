/**
 * @fileoverview The "built with" chips of a template page (SEO + GEO plan item
 * #10): the Formy capabilities that the template's own form uses, each linked
 * to the page that explains it and labelled with the plan it needs.
 *
 * Nothing on a chip is written about the template. A chip shows because the
 * form definition the page renders holds the block or the setting
 * (template-capabilities.js, the reader page provenance uses too). It links a
 * page only while that page is live, through the /features directory's own
 * resolver; its plan label comes from the plan matrix; and a capability that
 * production has switched off (payments, today) shows no chip at all.
 *
 * Every chip copies `gates`, `planGates` and `owners` from its /features
 * directory row (data/seo/capability-directory.js) rather than importing the
 * rows, which would put the whole directory in every template page's bundle.
 * test/unit/template-capability-chips.test.ts fails when a copy drifts.
 */

import { FALLBACK_PLAN_MATRIX } from '../billing/plan-matrix.js'
import { repeaterPlanFieldCount } from '../forms/repeater.js'
import { resolveAvailability, resolveOwner, tierAvailabilityLabel } from '../seo/capability-directory.js'
import { templateCapabilities, templateCapabilityBlocks } from './template-capabilities.js'

const count = (blocks) => blocks.length
const pageCount = (structure) => templateCapabilityBlocks(structure, 'form-styles-and-pages').length + 1

// The delivery toggles that make Formy produce a PDF by itself
// (GenerateSubmissionPdfJob::isEnabledFor). Every response can be downloaded
// as a PDF on every plan, so `pdf_settings.enabled` alone is no chip.
//
// `include_in_drive_upload` is left out on purpose: the job still reads it,
// but nothing uploads the PDF to Google Drive (the Drive connection copies
// uploads and drawn signatures only; see google-drive-integration-page.test),
// so a chip or a list line for it would promise a delivery that never happens.
const PDF_DELIVERY_TOGGLES = Object.freeze([
  'show_on_thank_you',
  'attach_to_owner_email',
  'attach_to_respondent_email',
  'append_to_chat',
])

/** The PDF delivery toggles a form switches on, in the order above. */
export function pdfDeliveryToggles(structure) {
  const settings = structure?.pdf_settings
  if (settings?.enabled !== true) return []
  return PDF_DELIVERY_TOGGLES.filter((toggle) => settings[toggle] === true)
}

const pdfDelivery = (structure) => pdfDeliveryToggles(structure)[0] || null

const generatesIds = (structure) => templateCapabilityBlocks(structure, 'hidden-fields-and-ids')
  .some((block) => block.generates_uuid === true || block.generates_auto_increment_id === true)

/**
 * The chips, in the order a reader weighs them: signing and calculation first,
 * housekeeping last. `label` takes the form definition; `gates`, `planGates`
 * and `owners` are the directory row's, copied verbatim; `extraGates` adds a
 * plan gate one variant of the capability needs; `when` leaves out a use of the
 * capability that is no news (a PDF any response gets anyway).
 */
export const TEMPLATE_CAPABILITY_CHIPS = Object.freeze([
  {
    id: 'signature-field',
    icon: 'pen',
    label: (structure) => (count(templateCapabilityBlocks(structure, 'signature-field')) > 1 ? 'שדות חתימה' : 'שדה חתימה'),
    gates: [],
    owners: ['/features/digital-signature', '/videos/form-with-signature-from-template'],
  },
  {
    id: 'calculated-fields',
    icon: 'calculator',
    label: (structure) => (count(templateCapabilityBlocks(structure, 'calculated-fields')) > 1 ? 'שדות מחושבים' : 'שדה מחושב'),
    gates: [{ deployment: 'computed_fields' }],
    owners: ['/features/calculated-fields', '/features/quiz-builder'],
  },
  {
    id: 'repeatable-group',
    icon: 'table',
    label: () => 'רשימת פריטים',
    gates: [{ feature: 'repeatable_groups' }],
    planGates: [{ deployment: 'repeatable_groups' }],
    owners: ['/features/repeatable-items'],
  },
  {
    id: 'conditional-logic',
    icon: 'branch',
    label: () => 'לוגיקה מותנית',
    gates: [],
    owners: ['/features/conditional-logic', '/videos/conditional-logic-show-hide-field'],
  },
  {
    id: 'option-scores',
    icon: 'star',
    label: () => 'ניקוד לכל אפשרות',
    gates: [{ deployment: 'computed_fields' }],
    owners: ['/features/quiz-builder', '/features/calculated-fields'],
  },
  {
    id: 'file-upload',
    icon: 'paperclip',
    label: () => 'העלאת קבצים',
    gates: [{ feature: 'file_upload' }],
    owners: ['/features/file-upload'],
  },
  {
    id: 'form-styles-and-pages',
    icon: 'steps',
    label: (structure) => (templateCapabilityBlocks(structure, 'form-styles-and-pages').length
      ? `טופס של ${pageCount(structure)} עמודים`
      : 'שאלה אחת בכל מסך'),
    gates: [],
    owners: ['/features/multi-step-forms'],
  },
  {
    id: 'response-pdf',
    icon: 'note',
    label: (structure) => (pdfDelivery(structure) === 'show_on_thank_you' ? 'PDF להורדה בעמוד התודה' : 'PDF אוטומטי לכל תגובה'),
    when: (structure) => pdfDelivery(structure) !== null,
    gates: [{ deployment: 'pdf' }],
    owners: ['/features/pdf-export', '/videos/view-responses-download-pdf'],
  },
  {
    id: 'barcode-scanner',
    icon: 'qr',
    label: (structure) => (templateCapabilityBlocks(structure, 'barcode-scanner').every((block) => block.type === 'qrcode')
      ? 'סריקת קוד QR'
      : 'סריקת ברקוד'),
    gates: [],
    owners: ['/features/barcode-scanner-field'],
  },
  {
    id: 'hidden-fields-and-ids',
    icon: 'hash',
    label: (structure) => (generatesIds(structure) ? 'מזהה אוטומטי לכל תגובה' : 'שדה מוסתר'),
    extraGates: (structure) => (generatesIds(structure) ? [{ feature: 'generated_ids' }] : []),
    gates: [],
    owners: ['/features/prefilled-links'],
  },
  {
    id: 'read-only-prefill',
    icon: 'lock',
    label: (structure) => (count(templateCapabilityBlocks(structure, 'read-only-prefill')) > 1 ? 'שדות ממולאים ונעולים' : 'שדה ממולא ונעול'),
    gates: [],
    owners: ['/features/prefilled-links'],
  },
  {
    id: 'masked-input',
    icon: 'lock',
    label: () => 'הקלדה מוסתרת',
    gates: [{ feature: 'secret_input' }],
    owners: [],
  },
  {
    id: 'input-masks',
    icon: 'validate',
    label: () => 'תבנית קלט',
    gates: [{ deployment: 'input_masks' }],
    owners: [],
  },
  {
    id: 'remember-on-device',
    icon: 'phone',
    label: () => 'זכירת ערך במכשיר',
    gates: [],
    owners: ['/features/prefilled-links'],
  },
  {
    id: 'bot-protection',
    icon: 'shield',
    label: () => 'הגנה מבוטים',
    gates: [],
    owners: ['/features/anti-spam-captcha'],
  },
  {
    id: 'close-form',
    icon: 'ban',
    label: () => 'מגבלת מספר תגובות',
    gates: [],
    owners: ['/features/form-access-controls'],
  },
  {
    id: 'partial-submissions',
    icon: 'clock',
    label: () => 'שמירת מילוי חלקי',
    gates: [{ feature: 'partial_submissions' }],
    owners: ['/features/responses-and-exports', '/features/form-analytics'],
  },
  {
    id: 'editable-submissions',
    icon: 'text',
    label: () => 'עריכת תגובה אחרי השליחה',
    gates: [{ feature: 'editable_submissions' }],
    owners: ['/features/responses-and-exports'],
  },
  {
    id: 'endings',
    icon: 'arrowLeft',
    label: () => 'הפניה לדף אחר בסיום',
    extraGates: () => [{ feature: 'redirect_url' }],
    gates: [],
    owners: ['/features/conditional-logic'],
  },
  {
    // Payments are off in production (`payments.enabled`), so this chip never
    // shows today. Its gate is CODE_CAPABILITIES' `payment-field` (data/seo/page-provenance.js).
    id: 'payment-field',
    icon: 'cart',
    label: () => 'תשלום בטופס',
    gates: [{ deployment: 'payments' }],
    owners: ['/features/payment-forms'],
  },
])

const CHIPS_BY_ID = new Map(TEMPLATE_CAPABILITY_CHIPS.map((chip) => [chip.id, chip]))

/**
 * Templates whose page does not offer their form as a template, so neither
 * that page nor a capability page says what the form is built with.
 * /templates/form-101 is the official download and its guide, without the
 * interactive preview or the copy (docs/seo/form-101-employer-boundaries.mdx);
 * the page hides both with `isForm101Template`.
 */
export const TEMPLATES_WITHOUT_BUILT_WITH = Object.freeze(['form-101'])

/**
 * The ids of the chips a form definition earns, in chip order, before plans
 * and production switches are applied. Empty for a definition without typed
 * blocks.
 */
export function templateChipIds(structure) {
  const ids = templateCapabilities(structure)
  if (!ids) return []
  return TEMPLATE_CAPABILITY_CHIPS
    .filter((chip) => ids.includes(chip.id) && (!chip.when || chip.when(structure)))
    .map((chip) => chip.id)
}

/**
 * The chips of a form definition: `{ id, icon, label, owner, tier, gate }`,
 * where `owner` is `{ path, label }` or null, `tier` the lowest plan that has
 * the capability, and `gate` its label ("לייט ומעלה") when that is not Free.
 * Empty when the definition holds nothing a chip names, and when it has no
 * typed blocks (what such a form holds is not known, so nothing is claimed).
 *
 * @param {object|null|undefined} structure the form definition the page renders
 * @param {{ matrix?: object, flags?: object }} [options] the live plan matrix
 *   (`/content/feature-flags` `plans`) and feature flags; both fall back to the
 *   verified values the /features directory uses
 */
export function templateCapabilityChips(structure, { matrix, flags } = {}) {
  const resolveOptions = { matrix: matrix || FALLBACK_PLAN_MATRIX, flags: flags || {} }
  return templateChipIds(structure).flatMap((id) => {
    const chip = CHIPS_BY_ID.get(id)
    const gates = [...chip.gates, ...(chip.extraGates ? chip.extraGates(structure) : [])]
    const availability = resolveAvailability({ gates, planGates: chip.planGates }, resolveOptions)
    if (availability.status === 'unavailable') return []
    const tier = availability.tier || null
    return [{
      id: chip.id,
      icon: chip.icon,
      label: chip.label(structure),
      owner: resolveOwner(chip.owners),
      tier,
      gate: tier && tier !== 'free' ? tierAvailabilityLabel(tier) : null,
    }]
  })
}

/** The chip definition of a capability id, or null. */
export const templateCapabilityChip = (id) => CHIPS_BY_ID.get(id) || null

/**
 * The questions a form counts against the plan's `fields_per_form`, as
 * PlanPolicy::fieldCount does: structural `nf-*` blocks are free, and an item
 * list counts as itself plus each of its fields.
 */
export function templateQuestionCount(structure) {
  const properties = Array.isArray(structure?.properties) ? structure.properties : []
  return properties.reduce((total, property) => {
    const type = typeof property?.type === 'string' ? property.type : ''
    if (!type || type.startsWith('nf-')) return total
    return total + repeaterPlanFieldCount(property)
  }, 0)
}

/**
 * `{ count, limit, tier, tierLabel }` when the form asks more questions than
 * the Free plan publishes (its `fields_per_form`), where `tier` is the lowest
 * plan that publishes it as it is; null when Free publishes it, or when the
 * definition has no typed blocks.
 */
export function freePlanQuestionCap(structure, { matrix } = {}) {
  if (!templateCapabilities(structure)) return null
  const plans = matrix || FALLBACK_PLAN_MATRIX
  const order = plans.tier_order || FALLBACK_PLAN_MATRIX.tier_order
  const tiers = plans.tiers || FALLBACK_PLAN_MATRIX.tiers
  const limitOf = (tier) => tiers[tier]?.limits?.fields_per_form
  const freeLimit = limitOf(order[0])
  if (typeof freeLimit !== 'number') return null
  const total = templateQuestionCount(structure)
  if (total <= freeLimit) return null
  const tier = order.find((key) => {
    const limit = limitOf(key)
    return limit === null || (typeof limit === 'number' && limit >= total)
  })
  return tier ? { count: total, limit: freeLimit, tier, tierLabel: tierAvailabilityLabel(tier) } : null
}
