import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import blocksTypes from '../../data/blocks_types.json'
import { FALLBACK_PLAN_MATRIX } from '../../lib/billing/plan-matrix'
import { blockPlanRestriction, blockRequiredPlanFeature } from '../../lib/forms/block-plan-gates'
import { createFieldSearcher } from '../../lib/forms/field-search.js'
import {
  AUTO_NUMBER_TYPE,
  autoNumberBlockPreset,
  autoNumberFieldPreset,
  autoNumberPaletteBlock,
} from '../../lib/forms/auto-number-block.js'

const t = (key: string) => key

function workspace(tier: keyof typeof FALLBACK_PLAN_MATRIX.tiers) {
  return { id: 1, plan_tier: tier, ...FALLBACK_PLAN_MATRIX.tiers[tier] }
}

describe('"מספר רץ" in the add-field palette', () => {
  // The API, the MCP catalogs and the search aliases are all checked against
  // `blocks_types.json`; the entry adds an ordinary text field instead.
  it('is a preset, not a block type', () => {
    expect(Object.keys(blocksTypes)).not.toContain(AUTO_NUMBER_TYPE)
    expect(autoNumberFieldPreset()).toEqual({
      type: 'text',
      name: 'מספר רץ',
      generates_auto_increment_id: true,
      generates_uuid: false,
      hidden: true,
    })
  })

  it('is findable by the words people use for numbering', () => {
    const searcher = createFieldSearcher([...Object.values(blocksTypes), autoNumberPaletteBlock(t)])
    const search = (term: string) => searcher.search(term).map((block: any) => block.name)

    for (const term of ['מספר רץ', 'מספור', 'מספר קבלה', 'מספר סידורי', 'running number', 'מספר אישור', 'auto number']) {
      expect(search(term), `"${term}" should surface the running number`).toContain(AUTO_NUMBER_TYPE)
    }
    expect(search('מספר רץ')[0]).toBe(AUTO_NUMBER_TYPE)
    expect(search('מספור')[0]).toBe(AUTO_NUMBER_TYPE)
    // A plain number field still wins its own name.
    expect(search('מספר')[0]).toBe('number')
    expect(search('אימייל')).not.toContain(AUTO_NUMBER_TYPE)
  })

  it('carries a description and the generated ids gate', () => {
    const block = autoNumberPaletteBlock(t)
    expect(block.title).toBe('editor.auto_number_block.title')
    expect(block.description).toBe('editor.auto_number_block.description')
    expect(block.required_feature).toBe('generated_ids')
  })

  it('registers the field to add and the settings group to open', () => {
    expect(autoNumberBlockPreset()).toEqual({ field: autoNumberFieldPreset(), settingsGroup: 'advanced' })
  })

  // The palette and the store gate the preset field, never the palette name:
  // block-plan-gates.js is loaded by the public form, so it knows nothing of it.
  it('asks for exactly what the "מספר רץ אוטומטי" switch asks for', () => {
    const { field } = autoNumberBlockPreset()
    expect(blockRequiredPlanFeature(field)).toBe('generated_ids')
    expect(autoNumberPaletteBlock(t).required_feature).toBe(blockRequiredPlanFeature(field))
    expect(blockRequiredPlanFeature({ type: 'text', generates_auto_increment_id: true })).toBe('generated_ids')

    expect(blockPlanRestriction(field, { properties: [] }, workspace('free'))).toMatchObject({
      feature: 'generated_ids', target_plan: 'lite',
    })
    expect(blockPlanRestriction(field, { properties: [] }, workspace('lite'))).toBeNull()
  })

  it('counts against the field allowance like any field', () => {
    const fullForm = { properties: Array.from({ length: 30 }, () => ({ type: 'text' })) }
    const paid = { ...workspace('free'), features: { generated_ids: true } }
    expect(blockPlanRestriction(autoNumberBlockPreset().field, fullForm, paid)).toMatchObject({ code: 'fields_per_form' })
  })

  it('stays out of the shared files the public form loads', () => {
    for (const file of ['../../stores/working_form.js', '../../lib/forms/block-plan-gates.js']) {
      expect(readFileSync(fileURLToPath(new URL(file, import.meta.url)), 'utf8'), file).not.toMatch(/auto-number-block|reveal-in-scroll-pane/)
    }
  })

  it('leaves a real field that happens to be named "auto_number" alone', () => {
    expect(blockRequiredPlanFeature({ type: 'text', name: AUTO_NUMBER_TYPE })).toBeNull()
  })
})
