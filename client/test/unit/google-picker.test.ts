// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { chooseGoogleSpreadsheet } from '../../lib/integrations/googlePicker'

function fixture() {
  const dispose = vi.fn()
  const setVisible = vi.fn()
  let callback: (data: Record<string, unknown>) => void
  const view = {
    setIncludeFolders: vi.fn().mockReturnThis(),
    setSelectFolderEnabled: vi.fn().mockReturnThis(),
    setMimeTypes: vi.fn().mockReturnThis(),
    setMode: vi.fn().mockReturnThis(),
  }
  const builder = Object.fromEntries(
    ['setDeveloperKey', 'setAppId', 'setOAuthToken', 'setOrigin', 'setLocale', 'setTitle', 'addView']
      .map(key => [key, vi.fn().mockReturnThis()]),
  )
  builder.setCallback = vi.fn(fn => { callback = fn; return builder })
  builder.build = vi.fn(() => ({ dispose, setVisible }))
  const api = {
    DocsView: vi.fn(() => view), PickerBuilder: vi.fn(() => builder),
    ViewId: { SPREADSHEETS: 'spreadsheets' }, DocsViewMode: { LIST: 'list' },
    Action: { PICKED: 'picked', CANCEL: 'cancel' },
  }
  const controller = new AbortController()
  const promise = chooseGoogleSpreadsheet(api, {
    api_key: 'synthetic-key', app_id: '123', access_token: 'synthetic-access',
  }, { locale: 'he', title: 'Choose file', signal: controller.signal })
  return { api, builder, view, dispose, setVisible, controller, promise, reply: data => callback(data) }
}

describe('Native Google spreadsheet picker', () => {
  it('uses the connected account, Hebrew UI, and spreadsheet-only single selection', async () => {
    const test = fixture()
    expect(test.builder.setOAuthToken).toHaveBeenCalledWith('synthetic-access')
    expect(test.builder.setLocale).toHaveBeenCalledWith('iw')
    expect(test.view.setMimeTypes).toHaveBeenCalledWith('application/vnd.google-apps.spreadsheet')
    expect(test.view.setSelectFolderEnabled).toHaveBeenCalledWith(false)
    expect(test.setVisible).toHaveBeenCalledWith(true)
    test.reply({ action: 'picked', docs: [{ id: 'chosen-file', name: 'Untrusted name' }] })
    await expect(test.promise).resolves.toBe('chosen-file')
    expect(test.dispose).toHaveBeenCalledOnce()
  })

  it('treats cancellation as no selection and disposes its dialog', async () => {
    const test = fixture()
    test.reply({ action: 'cancel' })
    await expect(test.promise).resolves.toBeNull()
    test.controller.abort()
    expect(test.dispose).toHaveBeenCalledOnce()
  })

  it('ignores a late selection after the account changed or the wizard closed', async () => {
    const test = fixture()
    test.controller.abort()
    test.reply({ action: 'picked', docs: [{ id: 'stale-file' }] })
    await expect(test.promise).resolves.toBeNull()
    expect(test.dispose).toHaveBeenCalledOnce()
  })

  it('rejects malformed picker replies rather than reporting success', async () => {
    const test = fixture()
    test.reply({ action: 'picked', docs: [{ id: '../not-a-file' }] })
    await expect(test.promise).rejects.toThrow('no spreadsheet')
    expect(test.dispose).toHaveBeenCalledOnce()
  })
})

describe('Picker script loading', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.useFakeTimers()
    document.head.innerHTML = ''
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('loads once for concurrent callers and retries after a network failure', async () => {
    const { loadGooglePicker } = await import('../../lib/integrations/googlePicker')
    const first = loadGooglePicker()
    const concurrent = loadGooglePicker()
    expect(concurrent).toBe(first)
    const rejected = expect(first).rejects.toThrow('could not load')
    document.querySelector('script')!.dispatchEvent(new Event('error'))
    await rejected
    expect(document.querySelector('script')).toBeNull()
    const retry = loadGooglePicker()
    expect(document.querySelectorAll('script')).toHaveLength(1)
    const retryRejected = expect(retry).rejects.toThrow('could not load')
    await vi.advanceTimersByTimeAsync(15000)
    await retryRejected
    expect(document.querySelector('script')).toBeNull()
  })
})
