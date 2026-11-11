import { describe, expect, it } from 'vitest'
import blocks from '../../data/blocks_types.json'
import { FALLBACK_PLAN_MATRIX } from '../../lib/billing/plan-matrix'
import {
  blockPlanRestriction,
  blockRequiredPlanFeature,
  fieldLimitOverage,
  propertiesPlanRestriction,
} from '../../lib/forms/block-plan-gates'

function workspace(tier: keyof typeof FALLBACK_PLAN_MATRIX.tiers) {
  return { id: 1, plan_tier: tier, ...FALLBACK_PLAN_MATRIX.tiers[tier] }
}

describe('paid field discovery', () => {
  it.each([
    ['files', 'file_upload', 'lite'],
    ['password', 'secret_input', 'lite'],
    ['repeater', 'repeatable_groups', 'basic'],
  ] as const)('keeps %s in the registry with its actual minimum plan', (type, feature, tier) => {
    expect(blocks[type as keyof typeof blocks]).toBeDefined()
    expect(blockRequiredPlanFeature(type)).toBe(feature)
    expect(blockPlanRestriction(type, { properties: [] }, workspace('free'))).toMatchObject({
      feature, target_plan: tier,
    })
    expect(blockPlanRestriction(type, { properties: [] }, workspace(tier))).toBeNull()
  })

  it.each(['text', 'signature', 'computed', 'email', 'select', 'nf-code', 'nf-image'])(
    'does not introduce a plan restriction on free %s capabilities',
    (type) => expect(blockPlanRestriction(type, { properties: [] }, workspace('free'))).toBeNull(),
  )

  it('carries aliased paid options into the duplicate-field check', () => {
    expect(blockRequiredPlanFeature({ type: 'text', secret_input: true })).toBe('secret_input')
    expect(blockRequiredPlanFeature({ type: 'text', generates_uuid: true })).toBe('generated_ids')
    expect(blockRequiredPlanFeature({ type: 'url', file_upload: true })).toBe('file_upload')
    expect(blockRequiredPlanFeature({
      type: 'select', select: { options: [{ name: 'Choice', image: '/image.png' }] },
    })).toBe('file_upload')
    expect(blockRequiredPlanFeature({ type: 'multi_select', option_display_mode: 'images_only' })).toBe('file_upload')
    expect(blockRequiredPlanFeature({ type: 'select', option_display_mode: 'text_only' })).toBeNull()
  })

  it('respects explicit grants without selling a feature already available', () => {
    const granted = { ...workspace('free'), features: { file_upload: true } }
    expect(blockPlanRestriction('files', { properties: [] }, granted)).toBeNull()
  })
})

describe('field quota upgrade affordances', () => {
  const fullForm = { properties: Array.from({ length: 30 }, () => ({ type: 'text' })) }

  it.each(['text', 'email', 'select', 'checkbox', 'date', 'phone_number'])(
    'offers Lite before quick-adding %s over the free allowance',
    (type) => {
      expect(blockPlanRestriction(type, fullForm, workspace('free'))).toMatchObject({
        code: 'fields_per_form', current: 31, limit: 30, target_plan: 'lite',
        context: { workspace_id: 1 },
      })
      expect(fullForm.properties).toHaveLength(30)
    },
  )

  it('still allows layout blocks at the field limit and unlimited paid fields', () => {
    expect(blockPlanRestriction('nf-page-break', fullForm, workspace('free'))).toBeNull()
    expect(blockPlanRestriction('text', fullForm, workspace('lite'))).toBeNull()
  })

  it('counts repeater children, not respondent entries, when duplicating a group', () => {
    const group = { type: 'repeater', max_entries: 100, repeater: { fields: [{ type: 'text' }, { type: 'number' }] } }
    const entitled = { ...workspace('free'), features: { repeatable_groups: true }, limits: { fields_per_form: 5 } }
    expect(blockPlanRestriction(group, { properties: [group] }, entitled)).toMatchObject({
      code: 'fields_per_form', current: 6, limit: 5, target_plan: 'lite',
    })
  })

  it('does not invent a paid solution where the live plan matrix has no larger allowance', () => {
    const matrix = {
      tier_order: ['free', 'lite'],
      tiers: {
        free: { limits: { fields_per_form: 30 } },
        lite: { limits: { fields_per_form: 30 } },
      },
    }
    expect(blockPlanRestriction('text', fullForm, workspace('free'), matrix)).toMatchObject({
      target_plan: null,
    })
    expect(blockPlanRestriction('files', fullForm, workspace('free'), matrix)).toMatchObject({
      code: 'fields_per_form', target_plan: null,
    })
  })
})

describe('a form copied whole from the owner\'s file', () => {
  const fields = (count: number) => Array.from({ length: count }, (_, index) => ({ id: `q${index}`, type: 'text' }))
  const blank = { properties: [] }

  it('lands above the field cap when asked to, and nowhere else', () => {
    // The customer's report: a long paper form came back as its first page,
    // because a copy past the cap was refused rather than landed.
    expect(propertiesPlanRestriction(fields(42), blank, workspace('free'))).toMatchObject({
      code: 'fields_per_form', current: 42, limit: 30,
    })
    expect(propertiesPlanRestriction(fields(42), blank, workspace('free'), undefined, { ignoreFieldLimit: true }))
      .toBeNull()
  })

  it('still refuses a paid capability in a copied form', () => {
    const copied = [...fields(42), { id: 'upload', type: 'files' }]
    expect(propertiesPlanRestriction(copied, blank, workspace('free'), undefined, { ignoreFieldLimit: true }))
      .toMatchObject({ feature: 'file_upload', target_plan: 'lite' })
  })

  it('says how far the form is over its cap, as an upgrade prompt takes it', () => {
    const form = { properties: fields(42) }
    expect(fieldLimitOverage(form.properties, form, workspace('free'))).toMatchObject({
      type: 'plan_limit', code: 'fields_per_form', current: 42, limit: 30, target_plan: 'lite',
      context: { workspace_id: 1 },
    })
  })

  it('is satisfied once the form fits, whatever made it fit', () => {
    const layout = Array.from({ length: 12 }, (_, index) => ({ id: `h${index}`, type: 'nf-text' }))
    const trimmed = { properties: [...fields(30), ...layout] }
    expect(fieldLimitOverage(trimmed.properties, trimmed, workspace('free'))).toBeNull()

    const upgraded = { properties: fields(42) }
    expect(fieldLimitOverage(upgraded.properties, upgraded, workspace('lite'))).toBeNull()
  })

  it('counts a repeated group and each field inside it, as saving does', () => {
    const group = { id: 'kids', type: 'repeater', repeater: { fields: [{ type: 'text' }, { type: 'date' }] } }
    const form = { properties: [...fields(29), group] }
    expect(fieldLimitOverage(form.properties, form, workspace('free'))).toMatchObject({ current: 32, limit: 30 })
  })
})

describe('a draft over the question cap', () => {
  const fields = (count: number) => Array.from({ length: count }, (_, index) => ({ id: `q${index}`, type: 'text' }))

  it('keeps growing, because only publishing is capped', () => {
    const draft = { visibility: 'draft', properties: fields(30) }
    expect(blockPlanRestriction('text', draft, workspace('free'))).toBeNull()
    expect(propertiesPlanRestriction(fields(45), draft, workspace('free'))).toBeNull()
  })

  it('still stops a live form from growing past the cap', () => {
    for (const visibility of ['public', 'closed', undefined]) {
      const live = { visibility, properties: fields(30) }
      expect(blockPlanRestriction('text', live, workspace('free'))).toMatchObject({ code: 'fields_per_form', current: 31 })
      expect(propertiesPlanRestriction(fields(45), live, workspace('free'))).toMatchObject({ code: 'fields_per_form', current: 45 })
    }
  })

  it('still asks a paid capability of a draft', () => {
    const draft = { visibility: 'draft', properties: fields(40) }
    expect(blockPlanRestriction('files', draft, workspace('free'))).toMatchObject({ feature: 'file_upload', target_plan: 'lite' })
  })

  it('measures how far the draft is from publishing', () => {
    const draft = { visibility: 'draft', properties: fields(34) }
    expect(fieldLimitOverage(draft.properties, draft, workspace('free'))).toMatchObject({
      code: 'fields_per_form', current: 34, limit: 30, target_plan: 'lite',
    })
  })
})

describe('payments through the business\'s own terminal', () => {
  const cardcom = { id: 'pay', type: 'payment', provider: 'cardcom' }
  const withState = (tier: keyof typeof FALLBACK_PLAN_MATRIX.tiers, payments_state: string) => ({
    ...workspace(tier), payments_state,
  })

  it('sells the palette tile from Lite where the workspace would take payments', () => {
    expect(blockPlanRestriction('payment', { properties: [] }, withState('free', 'plan_required'))).toMatchObject({
      feature: 'form_payments', target_plan: 'lite', context: { workspace_id: 1 },
    })
    expect(blockPlanRestriction('payment', { properties: [] }, withState('lite', 'available'))).toBeNull()
  })

  it('trusts the server\'s verdict over the tier, so a grant or a trial counts', () => {
    expect(blockPlanRestriction(cardcom, { properties: [] }, withState('free', 'available'))).toBeNull()
  })

  it('leaves the dormant Stripe tile alone where payments are off', () => {
    expect(blockPlanRestriction('payment', { properties: [] }, withState('free', 'off'))).toBeNull()
    expect(blockPlanRestriction({ id: 'stripe', type: 'payment' }, { properties: [] }, workspace('free'))).toBeNull()
  })

  it('falls back to the plan when the workspace carries no verdict', () => {
    expect(blockPlanRestriction(cardcom, { properties: [] }, workspace('free'))).toMatchObject({
      feature: 'form_payments', target_plan: 'lite',
    })
    expect(blockPlanRestriction(cardcom, { properties: [] }, workspace('lite'))).toBeNull()
  })

  it('stops a copied block on Free, but not one the form already had', () => {
    const free = withState('free', 'plan_required')
    expect(propertiesPlanRestriction([cardcom], { properties: [] }, free)).toMatchObject({ feature: 'form_payments' })
    expect(propertiesPlanRestriction([{ ...cardcom, amount: '200' }], { properties: [cardcom] }, free)).toBeNull()
  })
})
