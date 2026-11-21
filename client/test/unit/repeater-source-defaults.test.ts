import { afterEach, describe, expect, it, vi } from 'vitest'
import { repeaterRootDefaults, resolveRepeaterEntryState } from '../../lib/forms/repeater-computed.js'

function fixture(overrides: Record<string, unknown> = {}) {
  const source = { id: 'limit', type: 'number', hidden: true, prefill: 100, ...overrides }
  const group = {
    id: 'lines', type: 'repeater', repeater: {
      fields: [
        { id: 'anchor', type: 'text' },
        {
          id: 'detail', type: 'text', required: true, show_when: {
            version: 1, conditions: {
              operatorIdentifier: 'and', children: [{
                identifier: source.id,
                value: {
                  operator: 'is_not_empty',
                  property_meta: { id: source.id, type: source.type, scope: 'form' },
                },
              }],
            },
          },
        },
      ],
    },
  }
  return { source, group, properties: [source, group] }
}

afterEach(() => vi.useRealTimers())

describe('canonical hidden sources for item conditions', () => {
  it.each([undefined, null, '', []])('uses the hidden default for empty input %j without mutating the draft', value => {
    const { group, properties } = fixture()
    const data = { limit: value, lines: [{ anchor: 'present', detail: 'keep' }] }
    const before = structuredClone(data)
    expect(repeaterRootDefaults(properties, data)).toEqual({ limit: 100 })
    const state = resolveRepeaterEntryState(group, data.lines[0], properties, data)
    expect(state.requiredIds).toContain('detail')
    expect(state.values.detail).toBe('keep')
    expect(data).toEqual(before)
  })

  it.each([0, false, '0'])('preserves the explicit meaningful value %j', value => {
    const { properties } = fixture()
    expect(repeaterRootDefaults(properties, { limit: value })).toEqual({})
  })

  it.each([0, false])('preserves a falsy configured default %j', prefill => {
    const { properties } = fixture({ prefill })
    expect(repeaterRootDefaults(properties, { limit: null })).toEqual({ limit: prefill })
  })

  it('feeds the same default into a derived form-level condition source', () => {
    const { group, source } = fixture()
    const derived = { id: 'derived', type: 'computed', formula: '{limit} * 2' }
    group.repeater.fields[1].show_when!.conditions.children[0].identifier = 'derived'
    group.repeater.fields[1].show_when!.conditions.children[0].value.property_meta = {
      id: 'derived', type: 'computed', scope: 'form',
    }
    const properties = [source, derived, group]
    const data = { limit: null, lines: [{ anchor: 'present', detail: 'keep' }] }
    expect(resolveRepeaterEntryState(group, data.lines[0], properties, data).values.detail).toBe('keep')
  })

  it('pins an outgoing today default rather than replacing it when the clock advances', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-09-14T15:34:00Z'))
    const { properties } = fixture({ type: 'date', prefill_today: true, prefill: null })
    const defaults = repeaterRootDefaults(properties, { limit: null })
    expect(defaults.limit).toMatch(/^2026-09-14T00:00:00/)
    vi.advanceTimersByTime(24 * 60 * 60 * 1000)
    expect(repeaterRootDefaults(properties, defaults)).toEqual({})
  })

  it.each([
    { hidden: false },
    { generates_uuid: true, type: 'text' },
    { generates_auto_increment_id: true, type: 'text' },
    { type: 'files' },
    { type: 'url', file_upload: true },
    { type: 'computed', formula: '100' },
    { logic: { conditions: {}, actions: ['show-block'] } },
  ])('does not replace unsupported or independently controlled values: %j', overrides => {
    const { properties } = fixture(overrides)
    expect(repeaterRootDefaults(properties, { limit: null })).toEqual({})
  })

  it('leaves forms without scoped item conditions unchanged', () => {
    const { source } = fixture()
    expect(repeaterRootDefaults([source], { limit: null })).toEqual({})
  })
})
