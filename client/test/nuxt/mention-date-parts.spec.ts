import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import { nextTick, reactive } from 'vue'
import MentionDropdown from '../../components/forms/heavy/components/MentionDropdown.vue'

// MentionDropdown calls defineShortcuts (Nuxt UI auto-import), which this
// environment does not provide. Same treatment as the other component specs.
;(globalThis as unknown as Record<string, unknown>).defineShortcuts = () => {}

const dateField = { id: 'invoice_date', name: 'תאריך החשבונית', type: 'date' }
const otherDateField = { id: 'paid_at', name: 'תאריך התשלום', type: 'date' }
const textField = { id: 'supplier', name: 'ספק', type: 'text' }
// Still `type: date`, but it holds only a clock reading.
const hoursOnlyField = { id: 'arrived_at', name: 'שעת הגעה', type: 'date', time_only: true }

function mountDropdown(dateParts: boolean) {
  const inserted: any[] = []
  const mentionState = reactive({
    open: true,
    onInsert: (mention: any) => inserted.push(mention),
    onCancel: () => {},
  })

  const wrapper = mount(MentionDropdown, {
    props: { mentionState, mentions: [dateField, otherDateField, textField, hoursOnlyField], dateParts },
    global: {
      stubs: {
        UPopover: { template: '<div><slot /><slot name="content" /></div>' },
        UButton: { template: '<button @click="$emit(\'click\', $event)"><slot /></button>' },
        BlockTypeIcon: { template: '<i />' },
      },
      mocks: { $t: (key: string) => key },
    },
  })

  return { wrapper, inserted }
}

function fieldRows(wrapper: any) {
  return wrapper.findAll('.cursor-pointer')
}

describe('MentionDropdown date parts', () => {
  it('does not offer date parts where a mention is not a folder name', async () => {
    const { wrapper } = mountDropdown(false)

    await fieldRows(wrapper)[0].trigger('click')

    expect(wrapper.text()).not.toContain('mention.date_part_label')
  })

  it('does not offer date parts for a field that is not a date', async () => {
    const { wrapper } = mountDropdown(true)

    await fieldRows(wrapper)[2].trigger('click')

    expect(wrapper.text()).not.toContain('mention.date_part_label')
  })

  it('does not offer date parts for a field that only holds a time', async () => {
    // The server ignores a part taken from an hours-only field, so offering the
    // choice would let an author pick "month" and never learn it does nothing.
    const { wrapper } = mountDropdown(true)

    await fieldRows(wrapper)[3].trigger('click')

    expect(wrapper.text()).not.toContain('mention.date_part_label')
  })

  it('offers date parts once a date field is chosen', async () => {
    const { wrapper } = mountDropdown(true)

    await fieldRows(wrapper)[0].trigger('click')

    expect(wrapper.text()).toContain('mention.date_part_label')
  })

  it('carries the chosen part to the inserted mention', async () => {
    const { wrapper, inserted } = mountDropdown(true)

    await fieldRows(wrapper)[0].trigger('click')
    const month = wrapper.findAll('button').find((b: any) => b.text() === 'mention.date_part_month')
    await month!.trigger('click')
    await wrapper.findAll('button').find((b: any) => b.text().includes('הוספה'))!.trigger('click')

    expect(inserted[0].datePart).toBe('month')
  })

  it('carries no part for a full date, so old templates keep their meaning', async () => {
    const { wrapper, inserted } = mountDropdown(true)

    await fieldRows(wrapper)[0].trigger('click')
    await wrapper.findAll('button').find((b: any) => b.text().includes('הוספה'))!.trigger('click')

    expect(inserted[0].datePart).toBe(null)
  })

  it('forgets a part chosen for a field the author then changed', async () => {
    // Picking "month" on the date field and then switching to the text field
    // must not smuggle a date part onto a mention that has no date in it.
    const { wrapper, inserted } = mountDropdown(true)

    await fieldRows(wrapper)[0].trigger('click')
    const month = wrapper.findAll('button').find((b: any) => b.text() === 'mention.date_part_month')
    await month!.trigger('click')

    await fieldRows(wrapper)[2].trigger('click')
    await nextTick()
    await wrapper.findAll('button').find((b: any) => b.text().includes('הוספה'))!.trigger('click')

    expect(inserted[0].datePart).toBe(null)
  })

  it('starts fresh when the author switches to a different date field', async () => {
    // Switching away from a date to a text field is caught by the field type
    // alone. Switching between two dates is not: the previously chosen part
    // would silently ride along onto a field it was never chosen for. A
    // mutation sweep walked straight through the earlier version of this file
    // because nothing here had two date fields in it.
    const { wrapper, inserted } = mountDropdown(true)

    await fieldRows(wrapper)[0].trigger('click')
    const month = wrapper.findAll('button').find((b: any) => b.text() === 'mention.date_part_month')
    await month!.trigger('click')

    await fieldRows(wrapper)[1].trigger('click')
    await nextTick()
    await wrapper.findAll('button').find((b: any) => b.text().includes('הוספה'))!.trigger('click')

    expect(inserted[0].field.id).toBe('paid_at')
    expect(inserted[0].datePart).toBe(null)
  })
})
