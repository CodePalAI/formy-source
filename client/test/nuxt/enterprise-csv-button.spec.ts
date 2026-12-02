// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, mount } from '@vue/test-utils'

enableAutoUnmount(afterEach)

/**
 * The console's "ייצוא ל-CSV" buttons write the rows a table shows, in the
 * columns it was given, under the file name it was given, with numbers left
 * as numbers so staff can total them.
 */

const downloadCsv = vi.fn()
vi.mock('~/composables/useBackofficeExport', async (importOriginal) => ({
  ...(await importOriginal<typeof import('~/composables/useBackofficeExport')>()),
  downloadCsv: (...args: unknown[]) => downloadCsv(...args),
}))

import EnterpriseCsvButton from '~/components/backoffice/enterprise/EnterpriseCsvButton.vue'

const stubs = {
  UButton: {
    props: ['disabled', 'size'],
    emits: ['click'],
    template: '<button type="button" v-bind="$attrs" :data-size="size" :disabled="disabled" @click="$emit(\'click\')"><slot /></button>',
  },
}

const COLUMNS = [
  { label: 'קוד', value: (row: { code: string }) => row.code },
  { label: 'יחידות', value: (row: { units: number }) => row.units },
]

function mountButton(props: Record<string, unknown>) {
  return mount(EnterpriseCsvButton as never, {
    props: { columns: COLUMNS, filename: 'btl-ai_units-grants-2026-12-01.csv', testId: 'csv', ...props },
    global: { stubs },
  })
}

beforeEach(() => {
  downloadCsv.mockReset()
})

describe('EnterpriseCsvButton', () => {
  it('downloads the rows in the columns given, a negative adjustment still a number', async () => {
    const wrapper = mountButton({ rows: [{ code: 'pack', units: 1000 }, { code: '=cmd', units: -50 }] })

    await wrapper.get('[data-testid="csv"]').trigger('click')

    expect(downloadCsv).toHaveBeenCalledTimes(1)
    expect(downloadCsv).toHaveBeenCalledWith("קוד,יחידות\r\npack,1000\r\n'=cmd,-50", 'btl-ai_units-grants-2026-12-01.csv')
  })

  it('cannot download an empty table', async () => {
    const wrapper = mountButton({ rows: [] })
    const button = wrapper.get('[data-testid="csv"]')

    expect(button.attributes('disabled')).toBeDefined()
    await button.trigger('click')
    expect(downloadCsv).not.toHaveBeenCalled()
  })

  it('is small beside a card title and matches the page buttons when asked', () => {
    expect(mountButton({ rows: [] }).get('[data-testid="csv"]').attributes('data-size')).toBe('xs')
    expect(mountButton({ rows: [], size: 'sm' }).get('[data-testid="csv"]').attributes('data-size')).toBe('sm')
  })
})
