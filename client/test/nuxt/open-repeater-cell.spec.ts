// @vitest-environment nuxt
//
// Formy repeatable groups — the cell the owner meets in the submissions table
// and in the answer reader.
//
// Regression context: this component exists because the generic cell renderer
// prints `[object Object]` for a group answer. The two behaviours worth
// pinning are the ones that would otherwise be quietly wrong rather than
// visibly broken:
//
//  - the compact cell shows a **count**, not the entries. A group can hold
//    twenty allocations, and pasting those into a table cell pushes every
//    other column off the screen at exactly the moment the owner is scanning
//    for one response among many.
//  - labels come from the definitions **pinned to the response**. A March
//    allocation must keep March's wording, not the wording a column was
//    renamed to in July.

import { describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { ref } from 'vue'

import { translateHe } from '../support/i18n'

// @ts-expect-error Vue SFC imports do not carry TypeScript declarations here.
import OpenRepeater from '../../components/open/tables/components/OpenRepeater.vue'

const t = (key: string, params?: Record<string, unknown>) => translateHe(key, params)

vi.stubGlobal('useI18n', () => ({ t, locale: ref('he') }))

const stubs = {
  UBadge: { template: '<span class="badge"><slot /></span>' },
}

const SECTION = 'sect-1'
const AMOUNT = 'amt-1'

const property = {
  id: 'group-1',
  name: 'פירוט תקציבי',
  type: 'repeater',
  total_field: AMOUNT,
  total_label: 'סה״כ החשבונית',
  repeater: {
    fields: [
      { id: SECTION, name: 'סעיף תקציבי', type: 'text' },
      { id: AMOUNT, name: 'סכום', type: 'number', decimal_places: 2 },
    ],
  },
}

const answer = [
  { [SECTION]: 'א', [AMOUNT]: 100 },
  { [SECTION]: 'ב', [AMOUNT]: 100 },
  { [SECTION]: 'ג', [AMOUNT]: 100 },
]

const render = (props: Record<string, unknown>) => mount(OpenRepeater, {
  props: { property, ...props },
  global: { stubs },
})

describe('OpenRepeater', () => {
  it('summarises a group as a count and a total, not as its entries', () => {
    const wrapper = render({ value: answer })

    expect(wrapper.text()).toContain('3 פריטים')
    expect(wrapper.text()).toContain('סה״כ החשבונית')
    expect(wrapper.text()).toContain('300.00')
    // The detail belongs in the answer reader, which has room for it.
    expect(wrapper.text()).not.toContain('סעיף תקציבי')
  })

  it('never prints a stringified object', () => {
    expect(render({ value: answer }).text()).not.toContain('object Object')
  })

  it('reads naturally for a single item instead of "1 פריטים"', () => {
    expect(render({ value: [answer[0]] }).text()).toContain('פריט אחד')
  })

  it('shows no total badge when the owner nominated no column', () => {
    const wrapper = render({
      value: answer,
      property: { ...property, total_field: null },
    })

    expect(wrapper.text()).toContain('3 פריטים')
    expect(wrapper.text()).not.toContain('300')
  })

  it('renders nothing at all for an unanswered group, so the row stays clean', () => {
    expect(render({ value: null }).text()).toBe('')
    expect(render({ value: [] }).text()).toBe('')
  })

  // The number the table shows is the number of report rows the response
  // generated. An entry holding only `false` is one the server counted, so
  // counting it as empty here would show one fewer item than the spreadsheet
  // received, with no way for the owner to tell which surface is lying.
  it('counts an entry whose only answer is a cleared checkbox', () => {
    const wrapper = render({
      value: [{ [SECTION]: 'א' }, { agreed: false }],
      property: { ...property, total_field: null },
    })

    expect(wrapper.text()).toContain('2 פריטים')
  })

  describe('detailed mode', () => {
    it('lists every entry with its labels', () => {
      const wrapper = render({ value: answer, detailed: true })

      expect(wrapper.findAll('li')).toHaveLength(3)
      expect(wrapper.text()).toContain('סעיף תקציבי')
      expect(wrapper.text()).toContain('סכום')
      expect(wrapper.text()).toContain('ג')
    })

    it('numbers the entries with the owner\'s own wording when they set one', () => {
      const named = render({
        value: answer,
        property: { ...property, entry_label: 'סעיף' },
        detailed: true,
      })

      expect(named.text()).toContain('סעיף 1')
      expect(render({ value: answer, detailed: true }).text()).toContain('פריט 1')
    })

    it('aligns each value under its label, isolating only the value', () => {
      // With `dir="auto"` on the <dd>, an amount turned its block
      // left-to-right and sat at the far edge of a Hebrew entry, away from
      // its right-aligned label.
      const values = render({ value: answer, detailed: true }).findAll('dd')

      expect(values.length).toBeGreaterThan(0)
      for (const value of values) {
        expect(value.attributes('dir')).toBeUndefined()
        expect(value.get('span').attributes('dir')).toBe('auto')
      }
      expect(values.some(value => value.text().includes('100'))).toBe(true)
    })

    it('shows the total under the list', () => {
      expect(render({ value: answer, detailed: true }).text()).toContain('300.00')
    })

    it('keeps an answer whose child field was deleted, rather than dropping it', () => {
      const wrapper = render({
        value: [{ [SECTION]: 'א', 'gone-1': 'ערך יתום' }],
        detailed: true,
      })

      expect(wrapper.text()).toContain('ערך יתום')
    })
  })

  describe('pinned definitions', () => {
    const snapshot = {
      version: 1,
      groups: {
        'group-1': {
          entry_label: 'הקצאה',
          total_field: AMOUNT,
          total_label: 'סך ההקצאות במרץ',
          fields: [
            { id: SECTION, name: 'סעיף תקציבי במרץ', type: 'text' },
            { id: AMOUNT, name: 'סכום במרץ', type: 'number', decimal_places: 2 },
          ],
        },
      },
    }

    it('reads a flattened table row, where the resource envelope is gone', () => {
      const wrapper = render({
        value: answer,
        detailed: true,
        submission: { 'group-1': answer, repeater_snapshot: snapshot },
      })

      expect(wrapper.text()).toContain('סעיף תקציבי במרץ')
      expect(wrapper.text()).toContain('הקצאה 1')
      expect(wrapper.text()).toContain('סך ההקצאות במרץ')
      expect(wrapper.text()).not.toContain('סה״כ החשבונית')
    })

    it('reads a resource envelope, where the snapshot sits outside `data`', () => {
      const wrapper = render({
        value: answer,
        detailed: true,
        submission: { data: { 'group-1': answer }, meta: { repeaters: snapshot } },
      })

      expect(wrapper.text()).toContain('סכום במרץ')
    })

    it('falls back to today\'s definition for a response collected before snapshots', () => {
      const wrapper = render({ value: answer, detailed: true, submission: { 'group-1': answer } })

      expect(wrapper.text()).toContain('סעיף תקציבי')
    })
  })
})
