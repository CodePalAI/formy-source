import { describe, it, expect } from 'vitest'
import {
  REPEATER_STARTERS,
  blankChildField,
  canAddChildField,
  normalizeRepeaterProperty,
  sanitizeChildField,
  starterFields,
  totalCandidates,
  totalComparisonCandidates
} from '../../lib/forms/repeater-authoring.js'
import { REPEATER_MAX_CHILD_FIELDS } from '../../lib/forms/repeater.js'

/**
 * The authoring decisions behind the group settings panel.
 *
 * Each of these is a way an owner can end up with a group that saves cleanly
 * and then behaves as though it were never configured: a total pointing at a
 * deleted field, a dropdown whose choices went missing when its type changed,
 * a starting configuration that quietly invented budget categories.
 */

const translate = (key: string) => key.split('.').pop() as string

const group = (fields: Array<Record<string, unknown>>, extra: Record<string, unknown> = {}) => ({
  id: 'group-1',
  type: 'repeater',
  repeater: { fields },
  ...extra,
})

describe('blankChildField', () => {
  it('gives every child a distinct id', () => {
    const ids = new Set(Array.from({ length: 20 }, () => blankChildField('text').id))
    expect(ids.size).toBe(20)
  })

  it('falls back to text for a type a group may not contain', () => {
    // `files` is excluded on purpose. Silently creating it would produce a
    // child the server refuses on save, long after the author chose it.
    expect(blankChildField('files').type).toBe('text')
    expect(blankChildField('signature').type).toBe('text')
  })

  it('gives a dropdown the container its option editor writes into', () => {
    expect(blankChildField('select').select).toEqual({ options: [] })
  })

  it('leaves other types without one', () => {
    expect(blankChildField('number').select).toBeUndefined()
  })
})

describe('starterFields', () => {
  it('names its fields through the caller\'s translator', () => {
    const fields = starterFields('category_amount', translate)

    expect(fields.map(field => field.name)).toEqual(['category', 'amount'])
    expect(fields.map(field => field.type)).toEqual(['select', 'number'])
  })

  it('never invents choices for the dropdown it creates', () => {
    // Plausible-looking budget categories in a live form read as the
    // customer's own data. They are not.
    const [category] = starterFields('category_amount', translate)

    expect(category.select.options).toEqual([])
  })

  it('gives each starter its own field ids', () => {
    const first = starterFields('participants', translate)
    const second = starterFields('participants', translate)

    expect(first[0].id).not.toBe(second[0].id)
  })

  it('returns nothing for a starter that does not exist', () => {
    expect(starterFields('nope', translate)).toEqual([])
  })

  it('covers every starter offered in the panel', () => {
    REPEATER_STARTERS.forEach((starter) => {
      expect(starterFields(starter.id, translate).length).toBeGreaterThan(0)
    })
  })
})

describe('canAddChildField', () => {
  it('stops at the platform limit', () => {
    const fields = Array.from({ length: REPEATER_MAX_CHILD_FIELDS }, () => blankChildField('text'))

    expect(canAddChildField(group(fields.slice(0, -1)))).toBe(true)
    expect(canAddChildField(group(fields))).toBe(false)
  })
})

describe('totalCandidates', () => {
  it('offers only numbers', () => {
    const property = group([
      { id: 'a', type: 'text', name: 'תיאור' },
      { id: 'b', type: 'number', name: 'סכום' },
      { id: 'c', type: 'select', name: 'סעיף' },
    ])

    expect(totalCandidates(property).map(field => field.id)).toEqual(['b'])
  })
})

describe('totalComparisonCandidates', () => {
  const properties = [
    { id: 'invoice', type: 'number', name: 'סכום החשבונית' },
    { id: 'derived', type: 'computed', name: 'סכום כולל מע"מ' },
    { id: 'group-1', type: 'repeater', name: 'חלוקה' },
    { id: 'group-2', type: 'repeater', name: 'משתתפים' },
    { id: 'note', type: 'text', name: 'הערה' },
  ]

  it('offers numbers and computed fields', () => {
    expect(totalComparisonCandidates(properties, 'group-1').map(field => field.id))
      .toEqual(['invoice', 'derived'])
  })

  it('never offers the group itself', () => {
    const withNumberId = [...properties, { id: 'group-1', type: 'number', name: 'x' }]

    expect(totalComparisonCandidates(withNumberId, 'group-1').map(field => field.id))
      .not.toContain('group-1')
  })

  it('survives a form with no properties yet', () => {
    expect(totalComparisonCandidates(undefined, 'group-1')).toEqual([])
    expect(totalComparisonCandidates([], 'group-1')).toEqual([])
  })
})

describe('sanitizeChildField', () => {
  it('drops settings that must not exist inside a group', () => {
    // These arrive by duplicating a top-level field into a group. Keeping them
    // would mint colliding ids inside one submission, or run per-entry logic
    // the group has no way to evaluate.
    const clean = sanitizeChildField({
      id: 'a',
      type: 'text',
      name: 'תיאור',
      generates_uuid: true,
      logic: { conditions: {} },
      multiple: true,
      secret_input: true,
      remember_on_device: true,
    })

    expect(clean).toEqual({ id: 'a', type: 'text', name: 'תיאור' })
  })

  it('drops a leftover options container from a retyped field', () => {
    const clean = sanitizeChildField({ id: 'a', type: 'number', name: 'סכום', select: { options: [{ id: 'x', name: 'x' }] } })

    expect(clean.select).toBeUndefined()
  })

  it('keeps the choices of a field that is still a dropdown', () => {
    const options = [{ id: 'x', name: 'סעיף א' }]
    const clean = sanitizeChildField({ id: 'a', type: 'select', name: 'סעיף', select: { options } })

    expect(clean.select.options).toEqual(options)
  })
})

describe('normalizeRepeaterProperty', () => {
  it('clears a total whose field was deleted', () => {
    const normalized = normalizeRepeaterProperty(group(
      [{ id: 'kept', type: 'number', name: 'סכום' }],
      { total_field: 'deleted', total_must_equal: 'invoice', total_label: 'סה"כ' }
    ))

    expect(normalized.total_field).toBeNull()
    expect(normalized.total_must_equal).toBeNull()
    expect(normalized.total_label).toBeNull()
  })

  it('keeps a total that still points at a live field', () => {
    const normalized = normalizeRepeaterProperty(group(
      [{ id: 'amount', type: 'number', name: 'סכום' }],
      { total_field: 'amount', total_must_equal: 'invoice', total_label: 'סה"כ' }
    ))

    expect(normalized.total_field).toBe('amount')
    expect(normalized.total_must_equal).toBe('invoice')
  })

  it('clamps limits to what the server will accept', () => {
    const normalized = normalizeRepeaterProperty(group([], { min_entries: 50, max_entries: 5 }))

    expect(normalized.max_entries).toBe(5)
    expect(normalized.min_entries).toBe(5)
  })

  it('drops a child that is not an object', () => {
    const normalized = normalizeRepeaterProperty({
      id: 'group-1',
      type: 'repeater',
      repeater: { fields: [null, 'סעיף', { id: 'a', type: 'text', name: 'תיאור' }] },
    })

    expect(normalized.repeater.fields).toEqual([{ id: 'a', type: 'text', name: 'תיאור' }])
  })

  it('leaves the rest of the container alone', () => {
    const normalized = normalizeRepeaterProperty({
      id: 'group-1',
      type: 'repeater',
      repeater: { fields: [], archived_fields: [{ id: 'gone' }] },
    })

    expect(normalized.repeater.archived_fields).toEqual([{ id: 'gone' }])
  })
})
