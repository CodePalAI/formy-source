import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { CAPABILITY_ROWS } from '~/data/seo/capability-directory.js'
import { CODE_CAPABILITIES } from '~/data/seo/page-provenance.js'
import { FALLBACK_PLAN_MATRIX } from '~/lib/billing/plan-matrix.js'
import { isLiveOwnerPath, resolveOwner } from '~/lib/seo/capability-directory.js'
import { CAPABILITY_BY_BLOCK_TYPE, templateCapabilities } from '~/lib/templates/template-capabilities.js'
import {
  TEMPLATE_CAPABILITY_CHIPS,
  TEMPLATES_WITHOUT_BUILT_WITH,
  freePlanQuestionCap,
  templateCapabilityChips,
  templateChipIds,
  templateQuestionCount,
} from '~/lib/templates/template-capability-chips.js'
import { localTemplatePage } from '~/lib/templates/template-capability-index.js'
import { readTemplateContentFiles } from '../../lib/templates/template-content-files.mjs'

/*
 * The "built with" chips of a template page (SEO + GEO plan item #10). A chip
 * is a claim about the template's form, so every rule here is about truth: a
 * chip only for what the definition holds, a link only to a live page, the
 * plan the capability really needs, and nothing production has switched off.
 */

// What https://formy.co.il/api/content/feature-flags published on 2026-10-16,
// for the switches the chips read.
const PRODUCTION_FLAGS = {
  computed_fields: true,
  repeatable_groups: true,
  payments: { enabled: false },
  upstream_v2: { input_masks: true },
}

const logic = (actions = ['show-block']) => ({
  conditions: { operatorIdentifier: 'and', children: [{ identifier: 'field-a' }] },
  actions,
})

const chipsOf = (properties: object[], settings: object = {}, flags: object = PRODUCTION_FLAGS) =>
  templateCapabilityChips({ ...settings, properties }, { matrix: FALLBACK_PLAN_MATRIX, flags })

const files = readTemplateContentFiles()
const pageStructure = (slug: string) => localTemplatePage(slug, files.get(slug))?.structure

describe('each chip mirrors its /features directory row', () => {
  it('copies the row\'s gates, plan gates and owners verbatim', () => {
    for (const chip of TEMPLATE_CAPABILITY_CHIPS) {
      if (chip.id === 'payment-field') continue
      const row = CAPABILITY_ROWS.find((candidate) => candidate.id === chip.id)
      expect(row, `${chip.id} has no /features directory row`).toBeTruthy()
      // The chip copies its row so the template page does not import the
      // whole directory. When a row changes, copy its gates and owners here.
      expect(chip.gates, `${chip.id} gates`).toEqual(row!.gates || [])
      expect(chip.planGates || [], `${chip.id} planGates`).toEqual(row!.planGates || [])
      expect(chip.owners, `${chip.id} owners`).toEqual(row!.owners || [])
    }
  })

  it('gates the payment chip on the switch that gates the payment block', () => {
    const payment = TEMPLATE_CAPABILITY_CHIPS.find((chip) => chip.id === 'payment-field')
    const code = CODE_CAPABILITIES.find((capability) => capability.id === 'payment-field')
    expect(payment!.gates).toEqual(code!.gates)
  })

  it('draws every chip\'s icon from the inline icon set, never a glyph', () => {
    const icons = readFileSync(resolve(__dirname, '../../components/landing/LandingIcon.vue'), 'utf8')
    for (const chip of TEMPLATE_CAPABILITY_CHIPS) {
      expect(icons, `${chip.id}: LandingIcon has no "${chip.icon}"`).toMatch(new RegExp(`\\n\\s+${chip.icon}: \\[`))
    }
  })

  it('names only capabilities the template reader can find', () => {
    const readable = new Set([
      ...Object.values(CAPABILITY_BY_BLOCK_TYPE),
      'conditional-logic', 'option-scores', 'hidden-fields-and-ids', 'read-only-prefill', 'input-masks', 'masked-input', 'remember-on-device',
      'bot-protection', 'response-pdf', 'partial-submissions', 'editable-submissions', 'close-form', 'endings',
    ])
    for (const chip of TEMPLATE_CAPABILITY_CHIPS) expect(readable.has(chip.id), chip.id).toBe(true)
  })
})

describe('a template page shows what its own form is built with', () => {
  it('links each capability to its live owner page, with the plan it needs', () => {
    const chips = chipsOf([
      { type: 'text' },
      { type: 'signature', name: 'חתימת הלקוח' },
      { type: 'signature', name: 'חתימת הספק' },
      { type: 'files' },
      { type: 'computed' },
      { type: 'nf-page-break' },
      { type: 'nf-page-break' },
      { type: 'text', logic: logic() },
    ])
    expect(chips.map((chip) => [chip.id, chip.label, chip.gate])).toEqual([
      ['signature-field', 'שדות חתימה', null],
      ['calculated-fields', 'שדה מחושב', null],
      ['conditional-logic', 'לוגיקה מותנית', null],
      ['file-upload', 'העלאת קבצים', 'לייט ומעלה'],
      ['form-styles-and-pages', 'טופס של 3 עמודים', null],
    ])
    for (const chip of chips) {
      const definition = TEMPLATE_CAPABILITY_CHIPS.find((candidate) => candidate.id === chip.id)!
      expect(chip.owner, chip.id).toEqual(resolveOwner(definition.owners))
      if (chip.owner) expect(isLiveOwnerPath(chip.owner.path), chip.owner.path).toBe(true)
    }
    expect(chips.find((chip) => chip.id === 'signature-field')!.owner!.path).toBe('/features/digital-signature')
    expect(chips.find((chip) => chip.id === 'calculated-fields')!.owner!.path).toBe('/features/calculated-fields')
  })

  it('shows no payment chip while payments are off, and no chip for a switched-off block', () => {
    expect(chipsOf([{ type: 'payment' }]).map((chip) => chip.id)).toEqual([])
    expect(chipsOf([{ type: 'payment' }], {}, {}).map((chip) => chip.id)).toEqual([])
    expect(chipsOf([{ type: 'computed' }], {}, { ...PRODUCTION_FLAGS, computed_fields: false })).toEqual([])
    // The day production turns payments on, the block is a real capability again.
    expect(chipsOf([{ type: 'payment' }], {}, { ...PRODUCTION_FLAGS, payments: { enabled: true } }).map((chip) => chip.id))
      .toEqual(['payment-field'])
  })

  it('calls a question its condition reveals conditional logic, not a hidden field', () => {
    expect(chipsOf([{ type: 'text', hidden: true, logic: logic(['show-block', 'require-answer']) }]).map((chip) => chip.id))
      .toEqual(['conditional-logic'])
    expect(chipsOf([{ type: 'text', hidden: true }]).map((chip) => [chip.label, chip.gate])).toEqual([['שדה מוסתר', null]])
    expect(chipsOf([{ type: 'text', hidden: true, generates_uuid: true }]).map((chip) => [chip.label, chip.gate]))
      .toEqual([['מזהה אוטומטי לכל תגובה', 'לייט ומעלה']])
  })

  it('calls a field the respondent sees locked with a value a read-only prefill, and links the prefilled-links page', () => {
    const locked = { type: 'text', name: 'פרטי העסק', disabled: true, prefill: 'העסק שלי' }
    expect(chipsOf([locked]).map((chip) => [chip.id, chip.label, chip.gate])).toEqual([['read-only-prefill', 'שדה ממולא ונעול', null]])
    expect(chipsOf([locked, { ...locked, name: 'תאריך', type: 'date', prefill: null, prefill_today: true }]).map((chip) => chip.label))
      .toEqual(['שדות ממולאים ונעולים'])
    // A locked field with nothing in it, or a hidden one, is not a value the respondent sees.
    expect(chipsOf([{ type: 'text', disabled: true }]).map((chip) => chip.id)).toEqual([])
    expect(chipsOf([{ type: 'text', disabled: true, hidden: true, prefill: 'x' }]).map((chip) => chip.id)).toEqual(['hidden-fields-and-ids'])
    const chip = chipsOf([locked])[0]
    expect(chip.owner).toEqual(resolveOwner(['/features/prefilled-links']))
    if (chip.owner) expect(isLiveOwnerPath(chip.owner.path)).toBe(true)
  })

  it('shows a PDF chip only when the form delivers one, since every response downloads as a PDF anyway', () => {
    expect(chipsOf([{ type: 'text' }], { pdf_settings: { enabled: true } })).toEqual([])
    expect(chipsOf([{ type: 'text' }], { pdf_settings: { enabled: true, show_on_thank_you: true } }).map((chip) => chip.label))
      .toEqual(['PDF להורדה בעמוד התודה'])
    expect(chipsOf([{ type: 'text' }], { pdf_settings: { enabled: true, attach_to_owner_email: true } }).map((chip) => chip.label))
      .toEqual(['PDF אוטומטי לכל תגובה'])
    // No code uploads the response PDF to Google Drive, so that toggle alone is no delivery and no chip.
    expect(chipsOf([{ type: 'text' }], { pdf_settings: { enabled: true, include_in_drive_upload: true } })).toEqual([])
  })

  it('claims nothing about a form whose blocks it cannot read', () => {
    expect(templateCapabilityChips({ properties: [{ name: 'חתימה' }] })).toEqual([])
    expect(templateCapabilityChips(null)).toEqual([])
    expect(templateChipIds(undefined)).toEqual([])
  })

  it('leaves out Form 101, whose page offers no form', () => {
    expect(TEMPLATES_WITHOUT_BUILT_WITH).toEqual(['form-101'])
  })
})

describe('the Free plan\'s question cap', () => {
  const questions = (count: number) => Array.from({ length: count }, (_, index) => ({ type: 'text', name: `q${index}` }))
  const freeLimit = FALLBACK_PLAN_MATRIX.tiers.free.limits.fields_per_form as number

  it('counts questions as the plan does: structural blocks are free', () => {
    expect(templateQuestionCount({ properties: [...questions(3), { type: 'nf-text' }, { type: 'nf-page-break' }] })).toBe(3)
  })

  it('names the cap only for a form Free cannot publish as it is', () => {
    expect(freePlanQuestionCap({ properties: questions(freeLimit) })).toBeNull()
    expect(freePlanQuestionCap({ properties: [...questions(freeLimit), { type: 'nf-text' }] })).toBeNull()
    expect(freePlanQuestionCap({ properties: questions(freeLimit + 1) })).toEqual({
      count: freeLimit + 1, limit: freeLimit, tier: 'lite', tierLabel: 'לייט ומעלה',
    })
    expect(freePlanQuestionCap({ properties: [{ name: 'שאלה' }] })).toBeNull()
  })
})

describe('the real templates', () => {
  it('marks the price quote template\'s locked business details as a read-only prefill', () => {
    const chip = templateCapabilityChips(pageStructure('price-quote-form-template'), { flags: PRODUCTION_FLAGS })
      .find((candidate) => candidate.id === 'read-only-prefill')
    expect(chip?.label).toBe('שדות ממולאים ונעולים')
    expect(chip?.owner?.path).toBe('/features/prefilled-links')
  })

  it('gives the four templates with a calculation a calculated-fields chip', () => {
    for (const slug of ['price-quote-form-template', 'purchase-order-form-template', 'cash-register-reconciliation-form-template', 'disc-survey-form-template']) {
      const chip = templateCapabilityChips(pageStructure(slug), { flags: PRODUCTION_FLAGS })
        .find((candidate) => candidate.id === 'calculated-fields')
      expect(chip?.owner?.path, slug).toBe('/features/calculated-fields')
    }
  })

  it('never shows a payment chip on a template while payments are off', () => {
    for (const slug of files.keys()) {
      const ids = templateCapabilityChips(pageStructure(slug), { flags: PRODUCTION_FLAGS }).map((chip) => chip.id)
      expect(ids, slug).not.toContain('payment-field')
    }
  })

  it('asks forms 250, 501, 1345 and 1346 for a typed name, and calls it neither a signature nor a signature field', () => {
    for (const slug of ['form-250', 'form-501', 'form-1345', 'form-1346']) {
      const structure = pageStructure(slug)
      const confirmation = structure.properties.find((field: { id?: string }) => field.id === `${slug}-signature`)
      expect(confirmation, slug).toMatchObject({ type: 'text', name: 'אישור בשם מלא', required: true })
      expect(confirmation.help, slug).toContain('זו אינה חתימה')
      expect(structure.properties.some((field: { name?: string }) => /^חתימה/.test(String(field.name || ''))), slug).toBe(false)
      expect(templateCapabilities(structure), slug).not.toContain('signature-field')
      // The page renders the Hebrew overlay over the API's row, so the overlay
      // carries the corrected label as well as the local record.
      const file = files.get(slug)
      const overlayField = file.he.structure.properties.find((field: { id?: string, name?: string }) => (
        field.id === `${slug}-signature` || field.name === 'אישור בשם מלא'))
      expect(overlayField?.name, slug).toBe('אישור בשם מלא')
    }
  })

  it('gives forms 101, 116, 119 and 5329 the same typed-name label, in the overlay the page renders', () => {
    // SEO #30: one name for the typed-name confirmation across the government
    // forms. The API rows keep the old label until `formy:apply-template-content`.
    for (const slug of ['form-101', 'form-116', 'form-119', 'form-5329']) {
      const structure = pageStructure(slug)
      const confirmation = structure.properties.find((field: { id?: string }) => field.id === `${slug}-signature`)
      expect(confirmation, slug).toMatchObject({ type: 'text', name: 'אישור בשם מלא', required: true })
      expect(confirmation.help, slug).toMatch(/זו אינה חתימה|אין כאן שדה ציור חתימה/)
      expect(structure.properties.some((field: { name?: string }) => /^חתימה/.test(String(field.name || ''))), slug).toBe(false)
      expect(templateCapabilities(structure), slug).not.toContain('signature-field')
      expect(JSON.stringify(files.get(slug).he), slug).not.toContain('חתימה / שם מלא לאישור')
    }
  })
})
