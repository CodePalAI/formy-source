import { mountSuspended } from '@nuxt/test-utils/runtime'
import { describe, expect, it } from 'vitest'
import GoogleSheetsSpreadsheetLink from '../../components/open/integrations/components/GoogleSheetsSpreadsheetLink.vue'

describe('Spreadsheet link with the real form input', () => {
  it('labels errors accessibly and selects only the matching file on Enter without submitting', async () => {
    const wrapper = await mountSuspended(GoogleSheetsSpreadsheetLink, {
      props: {
        spreadsheets: [
          { spreadsheet_id: 'first', spreadsheet_name: 'Same name' },
          { spreadsheet_id: 'second', spreadsheet_name: 'Same name' },
        ],
      },
      global: { stubs: {
        Icon: true,
        UButton: {
          props: ['label'],
          template: '<button type="button">{{ label }}</button>',
        },
      } },
    })
    const input = wrapper.get('input[name="url"]')
    expect(input.attributes('dir')).toBe('ltr')
    expect(wrapper.get(`label[for="${input.attributes('id')}"]`).text()).toBeTruthy()
    await input.setValue('https://docs.google.com/spreadsheets/d/not-allowed/edit')
    await wrapper.get('[data-testid="sheets-select-by-link"]').trigger('click')
    expect(input.attributes('aria-invalid')).toBe('true')
    expect(input.attributes('aria-describedby')).toContain('url-error')
    expect(wrapper.emitted('select')).toBeUndefined()

    await input.setValue('https://docs.google.com/spreadsheets/d/second/edit#gid=9')
    const enter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
    input.element.dispatchEvent(enter)
    expect(enter.defaultPrevented).toBe(true)
    expect(wrapper.emitted('select')).toEqual([['second']])
    await wrapper.setProps({ selectedId: 'second' })
    expect(input.attributes('aria-invalid')).toBeUndefined()
    expect(wrapper.get('[role="status"]').text()).toBeTruthy()
    wrapper.unmount()
  })
})
