// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h, ref } from 'vue'
import { enableAutoUnmount, mount } from '@vue/test-utils'

enableAutoUnmount(afterEach)

const { uploadAttachment, normalizePhoto } = vi.hoisted(() => ({
  uploadAttachment: vi.fn(),
  normalizePhoto: vi.fn(),
}))

vi.mock('~/api/forms', () => ({
  formsApi: { ai: { uploadAttachment: (...args: unknown[]) => uploadAttachment(...args) } },
}))

vi.mock('~/lib/forms/normalize-photo', () => ({
  normalizePhoto: (file: File) => normalizePhoto(file),
}))

import { useAiAttachments } from '~/composables/forms/useAiAttachments'

type Tray = ReturnType<typeof useAiAttachments>

function mountTray(options: Record<string, unknown> = {}) {
  let tray: Tray
  const wrapper = mount(defineComponent({
    setup() {
      tray = useAiAttachments(options)
      return () => h('div')
    },
  }))

  return { wrapper, tray: tray! }
}

function file(name: string, size = 1024, type = 'application/pdf') {
  const made = new File([new Uint8Array(1)], name, { type })
  Object.defineProperty(made, 'size', { value: size })

  return made
}

/** Hold every upload open so the rows stay in flight. */
let settle: Array<(value: unknown) => void> = []
const locale = ref('he')

beforeEach(() => {
  vi.clearAllMocks()
  locale.value = 'he'
  vi.stubGlobal('useI18n', () => ({ locale }))
  settle = []
  normalizePhoto.mockImplementation((f: File) => Promise.resolve(f))
  let seq = 0
  uploadAttachment.mockImplementation((f: File) => new Promise((resolve) => {
    seq += 1
    settle.push(() => resolve({ attachment: { id: `att-${seq}`, name: f.name, size: f.size, mime_type: f.type } }))
  }))
})

afterEach(() => vi.unstubAllGlobals())

const flush = () => new Promise(resolve => setTimeout(resolve, 0))

describe('readable upload errors', () => {
  it('validates each attachment against the server ceiling rather than a hardcoded 15 MB', () => {
    const { tray } = mountTray()
    tray.applyLimits({ attachment_max_bytes: 2.5 * 1024 * 1024 })

    expect(tray.rejectionFor(file('fits.pdf', 2.5 * 1024 * 1024))).toBeNull()
    expect(tray.rejectionFor(file('too-large.docx', 2.5 * 1024 * 1024 + 1)))
      .toEqual({ key: 'too_large', params: { size: 2.5 } })

    tray.applyLimits({ attachment_max_bytes: 20 * 1024 * 1024 })
    expect(tray.rejectionFor(file('fits-new-ceiling.pdf', 16 * 1024 * 1024))).toBeNull()
  })

  it('keeps the ordinary default at 15 MB per file, not across all files', () => {
    const { tray } = mountTray()
    tray.add([file('first.pdf', 10 * 1024 * 1024)])

    expect(tray.rejectionFor(file('second.docx', 10 * 1024 * 1024))).toBeNull()
    expect(tray.rejectionFor(file('large.pdf', 15 * 1024 * 1024 + 1)))
      .toEqual({ key: 'too_large', params: { size: 15 } })
  })

  it.each([
    { language: 'he', cause: { data: { message: 'Server Error' } }, expected: null },
    { language: 'he', cause: { data: { message: 'Too Many Attempts.' } }, expected: null },
    { language: 'he', cause: { data: { message: 'לא הצלחנו להעלות את הקובץ.' } }, expected: 'לא הצלחנו להעלות את הקובץ.' },
    {
      language: 'he',
      cause: { data: { errors: { file: ['הקובץ גדול מדי.'] }, message: 'The given data was invalid.' } },
      expected: 'הקובץ גדול מדי.',
    },
    {
      language: 'he',
      cause: { data: { errors: { file: ['The file failed to upload.'] }, message: 'The given data was invalid.' } },
      expected: null,
    },
    {
      language: 'he',
      cause: { data: { errors: { file: ['The file failed to upload.'] }, message: 'לא הצלחנו להעלות את הקובץ.' } },
      expected: 'לא הצלחנו להעלות את הקובץ.',
    },
    { language: 'en', cause: { data: { message: 'Upload unavailable' } }, expected: 'Upload unavailable' },
    {
      language: 'en',
      cause: { data: { errors: { file: ['The file is too large.'] }, message: 'The given data was invalid.' } },
      expected: 'The file is too large.',
    },
    { language: 'he', cause: { data: { message: { detail: 'invalid' } } }, expected: null },
    { language: 'en', cause: new Error('[POST] /attachments: 500 Internal Server Error'), expected: null },
  ])('uses readable copy or the translated fallback in $language: $expected', async ({ language, cause, expected }) => {
    locale.value = language
    uploadAttachment.mockRejectedValueOnce(cause)
    const { tray } = mountTray()

    tray.add([file('failed.pdf')])
    await flush()

    expect(tray.items.value[0]).toMatchObject({ status: 'error', error: expected, errorKey: null })
    expect(tray.ids.value).toEqual([])
  })

  it('keeps the actionable image-decoding error instead of a generic upload error', async () => {
    normalizePhoto.mockRejectedValueOnce(new Error('unreadable_image'))
    const { tray } = mountTray()

    tray.add([file('photo.heic', 1024, 'image/heic')])
    await flush()

    expect(tray.items.value[0]).toMatchObject({ status: 'error', error: null, errorKey: 'unreadable_image' })
    expect(uploadAttachment).not.toHaveBeenCalled()
  })
})

describe('leaving a screen with uploads still running', () => {
  /**
   * The transfers used to outlive the screen. The author was gone, their rows
   * were gone, and anything that still landed became a file on our disk that
   * nothing held the name of and no job would ever delete.
   */
  it('aborts every transfer nobody is waiting for any more', async () => {
    const { wrapper, tray } = mountTray()
    tray.add([file('one.pdf'), file('two.pdf')])
    await flush()

    expect(uploadAttachment).toHaveBeenCalledTimes(2)
    const signals = uploadAttachment.mock.calls.map(call => (call[1] as { signal: AbortSignal }).signal)
    expect(signals.every(signal => signal.aborted)).toBe(false)

    wrapper.unmount()

    expect(signals.every(signal => signal.aborted)).toBe(true)
  })

  it('leaves a finished upload alone', async () => {
    const { wrapper, tray } = mountTray()
    tray.add([file('done.pdf')])
    await flush()
    settle.splice(0).forEach(resolve => resolve(null))
    await flush()

    expect(tray.items.value[0].status).toBe('ready')
    const { signal } = uploadAttachment.mock.calls[0][1] as { signal: AbortSignal }

    wrapper.unmount()

    // A settled upload has already dropped its controller, so teardown has
    // nothing to abort and the row it produced is left exactly as it was.
    expect(signal.aborted).toBe(false)
    expect(tray.items.value[0].id).toBe('att-1')
  })
})

describe('retrying a failed upload', () => {
  it('refuses to start a second transfer for a row already uploading', async () => {
    const { tray } = mountTray()
    uploadAttachment.mockRejectedValueOnce(new Error('network'))
    tray.add([file('flaky.pdf')])
    await flush()

    expect(tray.items.value[0].status).toBe('error')

    const { localId } = tray.items.value[0]
    tray.retry(localId)
    tray.retry(localId)
    await flush()

    // One failure plus one retry. A second retry landing on a row that is
    // already in flight would leave two uploads racing for it, and the loser's
    // staged file named by nothing.
    expect(uploadAttachment).toHaveBeenCalledTimes(2)
    expect(tray.items.value[0].status).toBe('uploading')
  })

  it('does nothing for a row it no longer holds the file for', async () => {
    const { tray } = mountTray()
    uploadAttachment.mockRejectedValueOnce(new Error('network'))
    tray.add([file('gone.pdf')])
    await flush()

    const { localId } = tray.items.value[0]
    tray.remove(localId)
    tray.retry(localId)
    await flush()

    expect(uploadAttachment).toHaveBeenCalledTimes(1)
    expect(tray.items.value).toHaveLength(0)
  })
})
