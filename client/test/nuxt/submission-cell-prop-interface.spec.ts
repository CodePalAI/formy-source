// @vitest-environment nuxt
import { describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { ref } from 'vue'
import { submissionFieldComponents } from '../../components/open/tables/submissionFieldComponents'

// Faithful to the real composable, which always hands back a `locale` ref. A
// cell that formats a date or a number needs it, and a stub without it fails
// inside the component rather than at the assertion.
;(globalThis as unknown as Record<string, unknown>).useI18n = () => ({
  t: (key: string) => key,
  locale: ref('he'),
})

const stubs = {
  UBadge: { template: '<span>{{ label }}<slot /></span>', props: ['label', 'color'] },
  UButton: { template: '<a :href="to">{{ label }}<slot /></a>', props: ['label', 'to', 'icon'] },
  UIcon: { template: '<i />' },
  UTooltip: { template: '<span><slot /></span>' },
  UModal: { template: '<section><slot /></section>' },
  USkeleton: { template: '<div />' },
  UPopover: { template: '<span><slot /></span>' },
  Icon: { template: '<i />' },
}

/**
 * Every component in this map is rendered by both `OpenTable.vue` and
 * `SubmissionCards.vue` through one shared binding: `:property` (the column
 * definition) plus `:value` (the answer). A cell that does not declare
 * `property` does not simply ignore it — Vue falls the attribute through onto
 * the root element, where an object stringifies into the DOM as
 * `property="[object Object]"`.
 */
const REALISTIC_VALUES: Record<string, unknown> = {
  text: 'שלום',
  rich_text: '<p>hi</p>',
  number: 42,
  rating: 3,
  scale: 4,
  slider: 7,
  select: 'A',
  matrix: { row: 'col' },
  multi_select: ['A', 'B'],
  date: '2026-08-25',
  files: [{ file_url: 'https://api.test/f', file_name: 'a.pdf' }],
  checkbox: true,
  url: 'https://example.test',
  email: 'a@b.test',
  phone_number: '+972500000000',
  signature: [{ file_url: 'https://api.test/s', file_name: 's.png' }],
  payment: 'pi_3AbCdEf',
  barcode: '12345',
  status: 'completed',
  ip_address: '127.0.0.1',
  computed: '3',
  signing_status: { status: 'completed' },
  repeater: [{ sect: 'א', amt: 100 }, { sect: 'ב', amt: 100 }],
}

// A group's children live on the property, so the generic `{ id, name, type }`
// column above would render an empty cell here and quietly stop guarding it.
const REALISTIC_PROPERTIES: Record<string, Record<string, unknown>> = {
  repeater: {
    total_field: 'amt',
    repeater: { fields: [{ id: 'sect', name: 'Line', type: 'text' }, { id: 'amt', name: 'Amount', type: 'number' }] },
  },
}

describe('submission cell renderers share one prop interface', () => {
  for (const [type, component] of Object.entries(submissionFieldComponents)) {
    it(`renders the ${type} cell without leaking the column definition`, () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      const property = { id: `${type}_field`, name: 'Col', type, ...(REALISTIC_PROPERTIES[type] ?? {}) }

      const wrapper = mount(component as never, {
        props: { property, value: REALISTIC_VALUES[type] } as never,
        global: { stubs, mocks: { $t: (key: string) => key } },
      })

      expect(wrapper.html()).not.toContain('object Object')

      const warnings = warn.mock.calls.flat().join(' ')
      expect(warnings).not.toContain('Invalid prop')
      warn.mockRestore()
    })
  }
})
