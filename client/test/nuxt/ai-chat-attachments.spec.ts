// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, mount } from '@vue/test-utils'
import { computed, reactive, ref } from 'vue'

enableAutoUnmount(afterEach)

/**
 * Attaching files to a message in the form chat.
 *
 * This replaces a suite about a flow that no longer exists. The chat used to
 * take exactly one file, read it in a call of its own, write a paragraph
 * describing it into the message box, and send that paragraph — so the model
 * edited the form from a description of a page rather than from the page, and
 * an author with a three-page scan had to choose which page mattered.
 *
 * Files now travel with the message and are read inside the same call. What is
 * pinned here is what that has to be worth: several files at once, every
 * refusal made at the picker rather than discovered after an upload, nothing
 * sent while a transfer is still in flight, and the founding request kept at
 * the head of the conversation so the assistant knows what the form is for.
 *
 * The original suite's real subject — that a file is visible from the moment
 * it is chosen, not when the server is done with it — is kept, because it came
 * from a bug report and the new tray owes the same debt.
 */

// Hoisted with the `vi.mock` factories that read them: a plain `const` here is
// still in its temporal dead zone when the mocked modules are first requested.
const { send, logEvent, isRunning, uploadAttachment, origin, aiLimits, wasAccepted } = vi.hoisted(() => {
  const { ref: hoistedRef } = require('vue')
  return {
    send: vi.fn(),
    logEvent: vi.fn(),
    isRunning: hoistedRef(false),
    uploadAttachment: vi.fn(),
    origin: vi.fn(),
    aiLimits: hoistedRef(null as Record<string, unknown> | null),
    wasAccepted: hoistedRef(true),
  }
})

vi.mock('~/composables/forms/useAiFormChat', () => ({
  useAiFormChat: () => ({
    status: ref('idle'),
    elapsedSeconds: ref(0),
    isRunning: computed(() => isRunning.value),
    wasAccepted: computed(() => wasAccepted.value),
    send,
    cancel: vi.fn(),
  }),
}))

// The browser-side conversion step. Stubbed so these tests stay about the
// tray, and driven directly by the two that are about the conversion itself -
// jsdom has no canvas and no HEIC decoder, so the real one cannot run here.
const { normalizePhoto } = vi.hoisted(() => ({ normalizePhoto: vi.fn() }))

vi.mock('~/lib/forms/normalize-photo', () => ({
  normalizePhoto: (...args: unknown[]) => normalizePhoto(...args),
}))

vi.mock('~/api/forms', () => ({
  formsApi: {
    ai: {
      uploadAttachment: (...args: unknown[]) => uploadAttachment(...args),
      origin: (...args: unknown[]) => origin(...args),
    },
  },
}))

vi.mock('~/composables/forms/useAiQuota', () => ({
  useAiQuota: () => ({
    quota: computed(() => null),
    remaining: computed(() => null),
    isExhausted: computed(() => false),
    limits: computed(() => aiLimits.value),
    hasLoaded: ref(true),
    apply: vi.fn(),
    refresh: vi.fn(),
  }),
}))

vi.mock('~/composables/usePlanLimitUpgrade', () => ({
  handlePlanLimitError: vi.fn(() => false),
  openPlanLimitUpgrade: vi.fn(),
}))

vi.mock('~/composables/useAlert', () => ({
  useAlert: () => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn() }),
}))

vi.mock('~/composables/query/useCurrentWorkspace', () => ({
  useCurrentWorkspace: () => ({ current: ref({ features: { ai_generation: true } }) }),
}))

vi.mock('~/composables/query/forms/useFormIntegrations', () => ({
  useFormIntegrations: () => ({
    invalidateIntegrations: vi.fn(),
    invalidateEmailFieldStatuses: vi.fn(),
  }),
}))

const formContent = ref<Record<string, unknown>>({})
const store = reactive({
  selectedFieldIndex: null as number | null,
  historySessionId: 0,
  setAiChatBusy: vi.fn(),
  applyAiChatProperties: vi.fn(),
  captureFormSnapshot: vi.fn(),
  restoreFormSnapshot: vi.fn(),
  trackAiCompletion: vi.fn(),
  closeAllSidebars: vi.fn(),
  openSettingsForField: vi.fn(),
})

;(globalThis as unknown as Record<string, unknown>).useWorkingFormStore = () => store
;(globalThis as unknown as Record<string, unknown>).storeToRefs = () => ({ content: formContent })
;(globalThis as unknown as Record<string, unknown>).useI18n = () => ({
  locale: ref('he'),
  t: (key: string, params?: Record<string, unknown>) =>
    (params ? `${key}:${JSON.stringify(params)}` : key),
})
;(globalThis as unknown as Record<string, unknown>).useAppDirection = () => ({ isRtl: ref(true) })
;(globalThis as unknown as Record<string, unknown>).useAmplitude = () => ({ logEvent })
;(globalThis as unknown as Record<string, unknown>).useAlert = () => ({ success: vi.fn() })

import AiFormChatModal from '../../components/open/forms/components/form-components/AiFormChatModal.vue'

function mountModal() {
  return mount(AiFormChatModal, {
    props: { open: true },
    global: {
      stubs: {
        UModal: { template: '<div><slot name="content" /></div>' },
        UButton: {
          props: ['label', 'disabled', 'type', 'icon'],
          emits: ['click'],
          template: '<button :type="type || \'button\'" :disabled="disabled" @click="$emit(\'click\')">{{ label }}<slot /></button>',
        },
        UIcon: { template: '<i />' },
        loader: { template: '<span />' },
      },
    },
    attachTo: document.body,
  })
}

function file(name: string, size = 2_411_724, type = 'application/pdf') {
  return new File([new Uint8Array(1)], name, { type, lastModified: Date.now() }) as File & { size: number }
}

/** A File's `size` is read-only, so the byte count is faked rather than filled. */
function sized(name: string, size: number, type = 'application/pdf') {
  const f = file(name, size, type)
  Object.defineProperty(f, 'size', { value: size })
  return f
}

type Wrapper = ReturnType<typeof mountModal>

/** Choose files the way the paperclip does. */
async function attach(wrapper: Wrapper, files: File[]) {
  const input = wrapper.get('[data-testid="ai-chat-file-input"]')
  Object.defineProperty(input.element, 'files', { value: files, configurable: true })
  await input.trigger('change')
  await wrapper.vm.$nextTick()
  await wrapper.vm.$nextTick()
}

let resolveUpload: ((value: unknown) => void)[] = []

beforeEach(() => {
  vi.clearAllMocks()
  resolveUpload = []
  normalizePhoto.mockImplementation((f: File) => Promise.resolve(f))
  send.mockResolvedValue({ summary: 'ok', properties: null, changes: [] })
  origin.mockResolvedValue({ ai_origin: null })
  let seq = 0
  uploadAttachment.mockImplementation((f: File) => new Promise((resolve) => {
    seq += 1
    const id = `att-${seq}`
    resolveUpload.push(() => resolve({
      attachment: { id, name: f.name, size: f.size, mime_type: f.type },
    }))
  }))
  isRunning.value = false
  aiLimits.value = null
  wasAccepted.value = true
  formContent.value = { title: 'טופס', properties: [{ id: 'field-1', type: 'text', name: 'שם מלא' }] }
  store.selectedFieldIndex = null
})

/** Let every queued upload land. */
async function settleUploads(wrapper: Wrapper) {
  resolveUpload.splice(0).forEach(resolve => resolve(null))
  await wrapper.vm.$nextTick()
  await wrapper.vm.$nextTick()
  await wrapper.vm.$nextTick()
}

describe('attaching files to a chat message', () => {
  it('names every file the moment it is chosen, not when the upload finishes', async () => {
    // The debt inherited from the original report: an author who cannot see
    // that a 2.4MB scan is being worked on reloads the page.
    const wrapper = mountModal()
    await attach(wrapper, [file('הצעת-מחיר.pdf'), file('נספח.pdf')])

    const rows = wrapper.findAll('[data-testid="ai-attachment-uploading"]')
    expect(rows).toHaveLength(2)
    expect(rows[0].text()).toContain('הצעת-מחיר.pdf')
    expect(rows[1].text()).toContain('נספח.pdf')

    await settleUploads(wrapper)
    expect(wrapper.findAll('[data-testid="ai-attachment-ready"]')).toHaveLength(2)
  })

  it('sends the files with the message and empties the tray afterwards', async () => {
    const wrapper = mountModal()
    await attach(wrapper, [file('א.pdf'), file('ב.pdf')])
    await settleUploads(wrapper)

    await wrapper.get('[data-testid="ai-chat-prompt"]').setValue('הוסיפו את השדות מהקבצים')
    await wrapper.get('[data-testid="ai-chat-send"]').trigger('click')

    expect(send).toHaveBeenCalledWith(expect.objectContaining({
      prompt: 'הוסיפו את השדות מהקבצים',
      attachmentIds: ['att-1', 'att-2'],
    }))
    // Staged files are deleted server-side once read, so holding the ids would
    // put a second message behind files that no longer exist.
    expect(wrapper.findAll('[data-testid="ai-attachment-ready"]')).toHaveLength(0)
  })

  it('keeps the files named on the message they went with', async () => {
    const wrapper = mountModal()
    await attach(wrapper, [file('הצעת-מחיר.pdf')])
    await settleUploads(wrapper)
    await wrapper.get('[data-testid="ai-chat-prompt"]').setValue('תוסיפו את זה')
    await wrapper.get('[data-testid="ai-chat-send"]').trigger('click')
    await wrapper.vm.$nextTick()

    const attached = wrapper.get('[data-testid="ai-chat-message-attachments"]')
    expect(attached.text()).toContain('הצעת-מחיר.pdf')
  })

  it('lets files alone be the message', async () => {
    // Dropping three scans says "these" as plainly as a sentence would, and
    // demanding one be typed anyway asks the author to narrate what they just
    // handed over.
    const wrapper = mountModal()
    await attach(wrapper, [file('סרוק.pdf')])
    await settleUploads(wrapper)

    const button = wrapper.get('[data-testid="ai-chat-send"]')
    expect(button.attributes('disabled')).toBeUndefined()

    await button.trigger('click')
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ prompt: '', attachmentIds: ['att-1'] }))
  })

  it('will not send while a file is still on its way up', async () => {
    // The id would name something the server has nothing behind.
    const wrapper = mountModal()
    await attach(wrapper, [file('גדול.pdf')])
    await wrapper.get('[data-testid="ai-chat-prompt"]').setValue('תוסיפו את זה')

    expect(wrapper.get('[data-testid="ai-chat-send"]').attributes('disabled')).toBeDefined()

    await settleUploads(wrapper)
    expect(wrapper.get('[data-testid="ai-chat-send"]').attributes('disabled')).toBeUndefined()
  })

  it('refuses the fourth file at the picker, once, rather than after an upload', async () => {
    const wrapper = mountModal()
    await attach(wrapper, [file('א.pdf'), file('ב.pdf'), file('ג.pdf'), file('ד.pdf')])

    expect(uploadAttachment).toHaveBeenCalledTimes(3)
    // One refusal for the group, not one per file that did not fit.
    expect(wrapper.findAll('[data-testid="ai-attachments-refusal"]')).toHaveLength(1)
  })

  it('takes the allowance the server reports over the one it guessed', async () => {
    aiLimits.value = { attachments_per_request: 5 }
    const wrapper = mountModal()
    await attach(wrapper, [file('א.pdf'), file('ב.pdf'), file('ג.pdf'), file('ד.pdf')])

    expect(uploadAttachment).toHaveBeenCalledTimes(4)
    expect(wrapper.find('[data-testid="ai-attachments-refusal"]').exists()).toBe(false)
  })

  it('keeps a file whose upload failed, rather than making it vanish', async () => {
    // A row that disappeared is indistinguishable from one the author removed,
    // and the difference matters: one of them they still want.
    uploadAttachment.mockRejectedValueOnce({ data: { message: 'nope' } })
    const wrapper = mountModal()
    await attach(wrapper, [file('שבור.pdf')])
    await wrapper.vm.$nextTick()

    expect(wrapper.get('[data-testid="ai-attachment-error"]').text()).toContain('שבור.pdf')
  })

  it('takes files dropped anywhere on the panel', async () => {
    const wrapper = mountModal()
    await wrapper.get('[data-testid="ai-chat-dropzone"]').trigger('drop', {
      dataTransfer: { types: ['Files'], files: [file('גרירה.pdf')] },
    })
    await wrapper.vm.$nextTick()

    expect(uploadAttachment).toHaveBeenCalledTimes(1)
  })

  it('leaves a block dragged around the editor alone', async () => {
    const wrapper = mountModal()
    await wrapper.get('[data-testid="ai-chat-dropzone"]').trigger('drop', {
      dataTransfer: { types: ['text/plain'], files: [] },
    })

    expect(uploadAttachment).not.toHaveBeenCalled()
  })

  it('takes a screenshot pasted straight into the box, and leaves pasted text alone', async () => {
    const wrapper = mountModal()
    const box = wrapper.get('[data-testid="ai-chat-prompt"]')

    await box.trigger('paste', { clipboardData: { files: [file('צילום.png', 40_000, 'image/png')] } })
    await wrapper.vm.$nextTick()
    expect(uploadAttachment).toHaveBeenCalledTimes(1)

    await box.trigger('paste', { clipboardData: { files: [] } })
    expect(uploadAttachment).toHaveBeenCalledTimes(1)
  })

  it('refuses a file larger than one request may carry', async () => {
    const wrapper = mountModal()
    await attach(wrapper, [sized('ענק.pdf', 60 * 1024 * 1024)])

    expect(uploadAttachment).not.toHaveBeenCalled()
    expect(wrapper.find('[data-testid="ai-attachments-refusal"]').exists()).toBe(true)
  })
})

describe('the request the form was built from', () => {
  it('opens the conversation, and travels with every turn', async () => {
    origin.mockResolvedValue({
      ai_origin: {
        prompt: 'טופס הרשמה לקייטנת הקיץ, גילאי 6-12',
        attachments: [{ name: 'טופס-ישן.pdf', mime_type: 'application/pdf', size: 1000 }],
        created_at: '2024-01-01T00:00:00+00:00',
      },
    })
    formContent.value = { id: 42, title: 'טופס', properties: [] }

    const wrapper = mountModal()
    await wrapper.vm.$nextTick()
    await wrapper.vm.$nextTick()

    const first = wrapper.get('[data-testid="ai-chat-message-user"]')
    expect(first.text()).toContain('טופס הרשמה לקייטנת הקיץ')
    expect(first.text()).toContain('טופס-ישן.pdf')

    // And the brief reaches the model, which is the whole point: an assistant
    // asked to "add a field for allergies" had never heard of the camp.
    await wrapper.get('[data-testid="ai-chat-prompt"]').setValue('תוסיפו שדה לאלרגיות')
    await wrapper.get('[data-testid="ai-chat-send"]').trigger('click')

    const history = send.mock.calls[0][0].history
    expect(history[0].role).toBe('user')
    expect(history[0].content).toContain('טופס הרשמה לקייטנת הקיץ')
    expect(history[0].content).toContain('טופס-ישן.pdf')
  })

  it('says nothing at all about a form that was built by hand', async () => {
    origin.mockResolvedValue({ ai_origin: null })
    formContent.value = { id: 43, title: 'טופס', properties: [] }

    const wrapper = mountModal()
    await wrapper.vm.$nextTick()
    await wrapper.vm.$nextTick()

    expect(wrapper.find('[data-testid="ai-chat-message-user"]').exists()).toBe(false)
  })

  /**
   * Pinning is not the same as adding.
   *
   * The API refuses a history longer than ten outright, and the refusal is an
   * English 422 the modal cannot show - so the author would get "try describing
   * it differently" on every turn from the sixth one onward, about a request
   * that no rewording could fix. The brief takes the oldest windowed slot.
   */
  it('keeps the brief without pushing the conversation past what the API takes', async () => {
    origin.mockResolvedValue({
      ai_origin: { prompt: 'טופס הרשמה לקייטנת הקיץ, גילאי 6-12', attachments: [] },
    })
    formContent.value = { id: 42, title: 'טופס', properties: [] }

    const wrapper = mountModal()
    await wrapper.vm.$nextTick()
    await wrapper.vm.$nextTick()

    // Each turn is two messages, so eight of them put the brief well outside
    // any ten-message window.
    for (let turn = 0; turn < 8; turn += 1) {
      await wrapper.get('[data-testid="ai-chat-prompt"]').setValue(`בקשה ${turn}`)
      await wrapper.get('[data-testid="ai-chat-send"]').trigger('click')
      await wrapper.vm.$nextTick()
      await wrapper.vm.$nextTick()
    }

    const history = send.mock.calls.at(-1)![0].history
    expect(history.length).toBeLessThanOrEqual(10)
    expect(history[0].content).toContain('טופס הרשמה לקייטנת הקיץ')
  })

  /**
   * The transcript is restored from storage on a form switch, and it
   * deliberately does not contain the brief - that is a fact about the form,
   * read from the server. Switching away and back therefore wiped it from the
   * conversation with nothing left to put it back.
   */
  it('puts the brief back after switching to another form and returning', async () => {
    origin.mockResolvedValue({
      ai_origin: { prompt: 'טופס הרשמה לקייטנת הקיץ, גילאי 6-12', attachments: [] },
    })
    formContent.value = { id: 42, title: 'טופס', properties: [] }

    const wrapper = mountModal()
    await wrapper.vm.$nextTick()
    await wrapper.vm.$nextTick()
    expect(wrapper.get('[data-testid="ai-chat-message-user"]').text()).toContain('קייטנת הקיץ')

    store.historySessionId += 1
    await wrapper.vm.$nextTick()
    await wrapper.vm.$nextTick()
    await wrapper.vm.$nextTick()

    expect(wrapper.get('[data-testid="ai-chat-message-user"]').text()).toContain('קייטנת הקיץ')
    // And read once: the second seeding came from what the first one cached.
    expect(origin).toHaveBeenCalledTimes(1)
  })
})

describe('a turn the server never took', () => {
  /**
   * The tray empties on send because the message bubble takes the files over.
   * When the turn is refused, the author is handed their sentence back - and
   * used to be left staring at it with the scans it was about gone, and no way
   * to attach them again without finding the originals.
   */
  it('hands the files back when the send is refused', async () => {
    wasAccepted.value = false
    send.mockRejectedValue(new Error('chat_failed'))

    const wrapper = mountModal()
    await attach(wrapper, [file('חוזה.pdf')])
    await settleUploads(wrapper)

    await wrapper.get('[data-testid="ai-chat-prompt"]').setValue('תבנו טופס מזה')
    await wrapper.get('[data-testid="ai-chat-send"]').trigger('click')
    await wrapper.vm.$nextTick()
    await wrapper.vm.$nextTick()

    expect(wrapper.find('[data-testid="ai-attachment-ready"]').text()).toContain('חוזה.pdf')
  })

  it('lets an accepted turn keep them, because the worker deletes them', async () => {
    wasAccepted.value = true
    send.mockRejectedValue(new Error('chat_failed'))

    const wrapper = mountModal()
    await attach(wrapper, [file('חוזה.pdf')])
    await settleUploads(wrapper)

    await wrapper.get('[data-testid="ai-chat-prompt"]').setValue('תבנו טופס מזה')
    await wrapper.get('[data-testid="ai-chat-send"]').trigger('click')
    await wrapper.vm.$nextTick()
    await wrapper.vm.$nextTick()

    expect(wrapper.find('[data-testid="ai-attachment-ready"]').exists()).toBe(false)
  })
})

describe('photographs, which arrive in a format the model cannot read', () => {
  // Every iPhone shoots HEIC by default and the vision API does not open it.
  // Before conversion this was an upload that succeeded and a generation that
  // died - and with several files in one request, it took the others with it.
  it('sends the converted JPEG rather than the HEIC that was picked', async () => {
    const heic = file('IMG_4210.HEIC', 2048, 'image/heic')
    const converted = file('IMG_4210.jpg', 700, 'image/jpeg')
    normalizePhoto.mockResolvedValue(converted)

    const wrapper = mountModal()
    await attach(wrapper, [heic])

    expect(normalizePhoto).toHaveBeenCalledWith(heic)
    expect(uploadAttachment.mock.calls[0][0]).toBe(converted)
  })

  it('shows the converted name, because that is what was actually sent', async () => {
    normalizePhoto.mockResolvedValue(file('IMG_4210.jpg', 700, 'image/jpeg'))

    const wrapper = mountModal()
    await attach(wrapper, [file('IMG_4210.HEIC', 2048, 'image/heic')])

    expect(wrapper.get('[data-testid="ai-attachment-uploading"]').text()).toContain('IMG_4210.jpg')
  })

  // Chrome and Firefox have no HEIC decoder at all. The author can fix this
  // themselves, so the row says how instead of "upload failed".
  it('tells the author what to do when the browser cannot open the picture', async () => {
    normalizePhoto.mockRejectedValue(new Error('unreadable_image'))

    const wrapper = mountModal()
    await attach(wrapper, [file('IMG_4210.HEIC', 2048, 'image/heic')])
    await wrapper.vm.$nextTick()

    // i18n is stubbed to echo keys here, so the assertion is on which sentence
    // was chosen. Its wording lives in the locale files.
    const row = wrapper.get('[data-testid="ai-attachment-error"]')
    expect(row.text()).toContain('attachments.unreadable_image')
    expect(uploadAttachment).not.toHaveBeenCalled()
  })

  // One unreadable picture is not a reason to lose the other three files.
  it('keeps the rest of the drop when one picture cannot be opened', async () => {
    normalizePhoto.mockImplementation((f: File) => (
      f.name.endsWith('.HEIC') ? Promise.reject(new Error('unreadable_image')) : Promise.resolve(f)
    ))

    const wrapper = mountModal()
    await attach(wrapper, [file('IMG_4210.HEIC', 2048, 'image/heic'), file('נספח.pdf')])
    await wrapper.vm.$nextTick()
    await settleUploads(wrapper)

    expect(wrapper.findAll('[data-testid="ai-attachment-error"]')).toHaveLength(1)
    expect(wrapper.findAll('[data-testid="ai-attachment-ready"]')).toHaveLength(1)
  })
})

describe('the same file, picked twice', () => {
  // The duplicate check runs on the file as picked; the row then shows the
  // *converted* name and size. Comparing the row would let the same photo in
  // twice - two slots of the tier cap, two copies in one paid request.
  it('still recognises a HEIC that was renamed on its way to the server', async () => {
    normalizePhoto.mockImplementation((f: File) => Promise.resolve(
      f.name.endsWith('.HEIC') ? file('IMG_4210.jpg', 700, 'image/jpeg') : f,
    ))

    const wrapper = mountModal()
    await attach(wrapper, [file('IMG_4210.HEIC', 2048, 'image/heic')])
    await settleUploads(wrapper)
    await attach(wrapper, [file('IMG_4210.HEIC', 2048, 'image/heic')])

    expect(wrapper.get('[data-testid="ai-attachments-refusal"]').text()).toContain('duplicate')
    expect(uploadAttachment).toHaveBeenCalledTimes(1)
  })

  it('recognises a large JPEG whose size changed when it was shrunk', async () => {
    const shrunk = file('page.jpg', 400_000, 'image/jpeg')
    normalizePhoto.mockResolvedValue(shrunk)

    const wrapper = mountModal()
    await attach(wrapper, [sized('page.jpg', 4_000_000, 'image/jpeg')])
    await settleUploads(wrapper)
    await attach(wrapper, [sized('page.jpg', 4_000_000, 'image/jpeg')])

    expect(uploadAttachment).toHaveBeenCalledTimes(1)
  })
})

describe('an upload that failed', () => {
  // A row that can only be deleted costs a slot of the tier cap for a file
  // that never arrived, and costs the author finding it on disk again.
  it('can be sent again without asking the author to find the file', async () => {
    uploadAttachment.mockRejectedValueOnce(new Error('network'))

    const wrapper = mountModal()
    await attach(wrapper, [file('סרוק.pdf')])
    await wrapper.vm.$nextTick()

    const retry = wrapper.get('[data-testid="ai-attachment-retry"]')
    await retry.trigger('click')
    await wrapper.vm.$nextTick()

    expect(uploadAttachment).toHaveBeenCalledTimes(2)
    expect(wrapper.find('[data-testid="ai-attachment-uploading"]').exists()).toBe(true)
  })

  it('offers no retry on a row that is doing fine', async () => {
    const wrapper = mountModal()
    await attach(wrapper, [file('סרוק.pdf')])
    await settleUploads(wrapper)

    expect(wrapper.find('[data-testid="ai-attachment-retry"]').exists()).toBe(false)
  })
})
