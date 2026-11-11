import { mount, flushPromises } from '@vue/test-utils'
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query'
import { defineComponent, nextTick, ref } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useGoogleSheetsPicker } from '../../composables/useGoogleSheetsPicker'

const { session, selection, load, choose } = vi.hoisted(() => ({
  session: vi.fn(), selection: vi.fn(), load: vi.fn(), choose: vi.fn(),
}))
vi.mock('../../api/forms', () => ({
  formsApi: { integrations: { googleSheets: { pickerSession: session, pickerSelection: selection } } },
}))
vi.mock('../../lib/integrations/googlePicker', () => ({
  loadGooglePicker: load, chooseGoogleSpreadsheet: choose,
}))

function mountPicker() {
  const account = ref(9)
  const form = ref(1)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const key = ['forms', 1, 'integrations', 'google-sheets', 'destinations', 9]
  client.setQueryData(key, {
    spreadsheets: [{ spreadsheet_id: 'previous', spreadsheet_name: 'Previous' }],
    picker: { available: true },
  })
  let picker!: ReturnType<typeof useGoogleSheetsPicker>
  const wrapper = mount(defineComponent({
    setup() { picker = useGoogleSheetsPicker(form, account); return () => null },
  }), { global: { plugins: [[VueQueryPlugin, { queryClient: client }]] } })
  return { picker, wrapper, account, client, key }
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubGlobal('useI18n', () => ({ t: key => key, locale: ref('en') }))
  load.mockResolvedValue({})
  session.mockResolvedValue({ access_token: 'synthetic-access', api_key: 'synthetic-key', app_id: '123' })
  choose.mockResolvedValue('verified')
  selection.mockResolvedValue({
    spreadsheet: { spreadsheet_id: 'verified', spreadsheet_name: 'Verified title', form_titles: [] },
  })
  afterEach(() => vi.unstubAllGlobals())
})

describe('Google Sheets picker lifecycle', () => {
  it('registers only the chosen ID and caches verified file metadata without OAuth credentials', async () => {
    const { picker, client, key, wrapper } = mountPicker()
    await expect(picker.choose()).resolves.toBe('verified')
    expect(session).toHaveBeenCalledWith(1, 9, expect.objectContaining({ signal: expect.any(AbortSignal) }))
    expect(selection).toHaveBeenCalledWith(1, 9, 'verified', expect.any(Object))
    expect(client.getQueryData(key)).toEqual({
      picker: { available: true },
      spreadsheets: [
        { spreadsheet_id: 'previous', spreadsheet_name: 'Previous' },
        { spreadsheet_id: 'verified', spreadsheet_name: 'Verified title', form_titles: [] },
      ],
    })
    expect(JSON.stringify(client.getQueryCache().getAll().map(query => query.state.data))).not.toContain('synthetic-access')
    expect(picker.phase.value).toBeNull()
    expect(picker.dialogOpen.value).toBe(false)
    wrapper.unmount()
  })

  it('keeps the directory unchanged on cancellation or access failure', async () => {
    const { picker, client, key, wrapper } = mountPicker()
    const before = client.getQueryData(key)
    choose.mockResolvedValueOnce(null)
    await expect(picker.choose()).resolves.toBeNull()
    expect(selection).not.toHaveBeenCalled()
    expect(picker.error.value).toBeNull()
    selection.mockRejectedValueOnce({ data: { message: 'Choose a file you can edit.' } })
    await expect(picker.choose()).resolves.toBeNull()
    expect(picker.error.value).toBe('Choose a file you can edit.')
    expect(client.getQueryData(key)).toEqual(before)
    wrapper.unmount()
  })

  it('blocks duplicate opens and ignores a registration finishing after the account changed', async () => {
    let finish!: (value: unknown) => void
    selection.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    const { picker, account, client, key, wrapper } = mountPicker()
    const pending = picker.choose()
    await expect(picker.choose()).resolves.toBeNull()
    await flushPromises()
    expect(session).toHaveBeenCalledOnce()
    expect(picker.phase.value).toBe('checking')
    account.value = 10
    await nextTick()
    finish({ spreadsheet: { spreadsheet_id: 'stale' } })
    await expect(pending).resolves.toBeNull()
    expect(JSON.stringify(client.getQueryData(key))).not.toContain('stale')
    expect(picker.error.value).toBeNull()
    wrapper.unmount()
  })

  it('does not open a dialog after unmount while the script is loading', async () => {
    let finish!: (value: unknown) => void
    load.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    const { picker, wrapper } = mountPicker()
    const pending = picker.choose()
    wrapper.unmount()
    finish({})
    await expect(pending).resolves.toBeNull()
    expect(choose).not.toHaveBeenCalled()
    expect(selection).not.toHaveBeenCalled()
  })
})
