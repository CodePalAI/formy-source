// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { computed, defineComponent, h, nextTick, reactive, ref } from 'vue'
import Form from '~/composables/lib/vForm/Form.js'
import { useSdkBridge } from '~/lib/sdk/useSdkBridge.js'
import * as prefill from '~/lib/forms/prefill.js'

const mocks = vi.hoisted(() => ({
  sdkEnabled: true,
  submit: vi.fn(),
  renderer: {
    props: ['formManager'],
    emits: ['submit'],
    template: '<div><button @click="$emit(\'submit\')">Submit</button><slot name="after-submit" /></div>',
  },
}))

vi.mock('~/lib/forms/composables/useFormSubmission', () => ({
  useFormSubmission: () => ({ submit: mocks.submit }),
}))
vi.mock('~/composables/components/stripe/useStripeElements', () => ({
  createStripeElements: () => ({}),
}))
vi.mock('~/composables/useAmplitude', () => ({
  useAmplitude: () => ({ logEvent: vi.fn() }),
}))
vi.mock('~/composables/useAlert', () => ({
  useAlert: () => ({ remove: vi.fn(), formValidationError: vi.fn() }),
}))
vi.mock('~/composables/useFeatureFlag', async (importOriginal) => ({
  ...await importOriginal<typeof import('~/composables/useFeatureFlag')>(),
  useFeatureFlag: (key: string) => key === 'upstream_v2.sdk_bridge' && mocks.sdkEnabled,
}))
vi.mock('vue-i18n', async (importOriginal) => ({
  ...await importOriginal<typeof import('vue-i18n')>(),
  useI18n: () => ({ t: (key: string) => key, locale: ref('he') }),
}))
vi.mock('~/components/open/forms/OpenForm.vue', () => ({
  default: { ...mocks.renderer, name: 'OpenForm' },
}))
vi.mock('~/components/open/forms/OpenFormFocused.vue', () => ({
  default: { ...mocks.renderer, name: 'OpenFormFocused' },
}))

mockNuxtImport('useRoute', () => () => ({
  name: 'forms-slug',
  path: '/forms/sdk-items',
  fullPath: '/forms/sdk-items',
  query: {},
}))
mockNuxtImport('useAuth', () => () => ({ user: () => ({ data: { value: null } }) }))

// @ts-expect-error SFC imports do not carry TypeScript declarations.
import OpenCompleteForm from '~/components/open/forms/OpenCompleteForm.vue'

const PARENT_ORIGIN = 'https://embedder.example.test'
const parentPost = vi.fn()
const mounted: Array<{ unmount: () => void }> = []
let parentDescriptor: PropertyDescriptor | undefined
let originalUrl: string
let localPost: ReturnType<typeof vi.spyOn>

function condition(id: string, value: unknown, scope = 'item') {
  return {
    version: 1,
    conditions: {
      identifier: id,
      value: {
        operator: 'equals',
        value,
        property_meta: {
          id, type: 'select', scope,
          ...(scope === 'item' ? { repeater_id: 'items' } : {}),
        },
      },
    },
  }
}

function createConfig(presentationStyle = 'classic'): {
  id: number
  slug: string
  title: string
  definition_revision: number
  presentation_style: string
  properties: Array<Record<string, any>>
} {
  return {
    id: 42,
    slug: 'sdk-items',
    title: 'Item answers',
    definition_revision: 1,
    presentation_style: presentationStyle,
    properties: [
      { id: 'invoice', type: 'text' },
      { id: 'attachment', type: 'files' },
      { id: 'total', type: 'computed', formula: '-30', hidden: true },
      {
        id: 'items', type: 'repeater', repeater: {
          fields: [
            { id: 'category', type: 'select', select: { options: [{ name: 'A' }, { name: 'B' }] } },
            { id: 'detail', type: 'text', show_when: condition('category', 'A') },
            { id: 'amount', type: 'number' },
            { id: 'report', type: 'computed', formula: '-{amount}', hidden: true },
          ],
        },
      },
    ],
  }
}

function createAnswers() {
  return {
    invoice: 'invoice-123',
    attachment: [{ name: 'receipt.pdf', fileKey: 'test-only-receipt.pdf', size: 123 }],
    total: -30,
    enabled: false,
    zero: 0,
    empty: null,
    items: [
      { category: 'A', detail: 'first answer', amount: 10, report: -10 },
      { category: 'B', detail: 'second answer', amount: 20, report: -20 },
    ],
  }
}

function sdkEvents(event: string) {
  return parentPost.mock.calls
    .map(([message]) => message)
    .filter(message => message.type === 'opnform:event' && message.event === event)
}

function localForm() {
  return (window as any).formy.get('sdk-items')
}

function expectApplicable(data: ReturnType<typeof createAnswers>, active: boolean[]) {
  expect(data.items).toEqual([
    { category: active[0] ? 'A' : 'B', ...(active[0] ? { detail: 'first answer' } : {}), amount: 10, report: -10 },
    { category: active[1] ? 'A' : 'B', ...(active[1] ? { detail: 'second answer' } : {}), amount: 20, report: -20 },
  ])
  const { items: _items, ...ordinary } = data
  const { items: _rawItems, ...expectedOrdinary } = createAnswers()
  expect(ordinary).toEqual(expectedOrdinary)
}

async function waitForReady() {
  await vi.waitFor(() => expect(sdkEvents('ready')).toHaveLength(1))
}

async function mountForm(presentationStyle = 'classic') {
  const wrapper = await mountSuspended(OpenCompleteForm, {
    props: { form: createConfig(presentationStyle), scrollPage: false },
    global: {
      stubs: {
        VTransition: { template: '<div><slot /></div>' },
        FirstSubmissionModal: true,
        FormSuccessPage: true,
        FormCleanings: true,
        UAlert: true,
      },
    },
  })
  mounted.push(wrapper)
  const manager = wrapper.vm.formManager
  manager.form.resetAndFill(createAnswers())
  await nextTick()
  if (mocks.sdkEnabled) {
    window.dispatchEvent(new MessageEvent('message', {
      data: {
        type: 'opnform:handshake', formSlug: 'sdk-items',
        parentOrigin: PARENT_ORIGIN, _sdkToken: 'test-token',
      },
      origin: PARENT_ORIGIN,
      source: window.parent,
    }))
    expect(parentPost).toHaveBeenCalledWith({
      type: 'opnform:handshake-ack', formSlug: 'sdk-items', success: true,
    }, PARENT_ORIGIN)
    await waitForReady()
  }
  return { wrapper, manager }
}

function mountBridge(answers: Record<string, unknown> = createAnswers(), config = createConfig()) {
  const form = reactive(new Form(answers))
  const formConfig = ref(config)
  let bridge: ReturnType<typeof useSdkBridge> | undefined
  mounted.push(mount(defineComponent({
    setup() {
      bridge = useSdkBridge({
        formConfig,
        formData: computed(() => form.data()),
        formErrors: ref({}),
        formManager: { form },
        darkMode: ref(false),
      })
      return () => h('div')
    },
  })))
  if (!bridge) throw new Error('SDK bridge did not initialize')
  return { bridge, form, formConfig }
}

beforeEach(() => {
  mocks.sdkEnabled = true
  mocks.submit.mockReset().mockResolvedValue({ submission_id: 'saved-answer', completion_time: 12 })
  parentPost.mockReset()
  vi.stubGlobal('useWorkingFormStore', () => ({ setStructureService: vi.fn() }))
  vi.stubGlobal('useI18n', () => ({ t: (key: string) => key, locale: ref('he') }))
  originalUrl = window.location.href
  window.history.replaceState({}, '', `/forms/sdk-items?_sdkParentOrigin=${encodeURIComponent(PARENT_ORIGIN)}&_sdkToken=test-token`)
  parentDescriptor = Object.getOwnPropertyDescriptor(window, 'parent')
  Object.defineProperty(window, 'parent', {
    configurable: true,
    value: { postMessage: parentPost, location: { origin: PARENT_ORIGIN } },
  })
  localPost = vi.spyOn(window, 'postMessage').mockImplementation((message) => {
    window.dispatchEvent(new MessageEvent('message', {
      data: message, origin: window.location.origin, source: window,
    }))
  })
})

afterEach(() => {
  mounted.splice(0).forEach(wrapper => wrapper.unmount())
  const sdk = (window as any).formy ?? (window as any).opnform
  if (sdk?._messageHandler) window.removeEventListener('message', sdk._messageHandler)
  delete (window as any).formy
  delete (window as any).opnform
  if (parentDescriptor) Object.defineProperty(window, 'parent', parentDescriptor)
  window.history.replaceState({}, '', originalUrl)
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('SDK effective item snapshots', () => {
  it.each(['classic', 'focused'])('projects %s submission events without clearing independently toggled items', async (style) => {
    const { wrapper, manager } = await mountForm(style)
    expect((window as any).formy._isLocal).toBe(true)
    expect((window as any).opnform).toBe((window as any).formy)
    expectApplicable(sdkEvents('ready')[0].payload.data, [true, false])
    expectApplicable(localForm().getData(), [true, false])

    manager.form.items[0].category = 'B'
    await nextTick()
    expectApplicable(sdkEvents('dataChange').at(-1).payload.data, [false, false])
    manager.form.items[1].category = 'A'
    await nextTick()

    const change = sdkEvents('dataChange').at(-1).payload
    expectApplicable(change.data, [false, true])
    expect(change.changedField).toBe('items')
    expect(change.newValue).toEqual(change.data.items)
    expect(change.previousValue.every((item: object) => !Object.hasOwn(item, 'detail'))).toBe(true)
    expect(localForm().getField('items')).toEqual(change.data.items)

    await wrapper.get('button').trigger('click')
    await flushPromises()

    expect(wrapper.emitted('submitted')).toEqual([[true]])
    const submitted = sdkEvents('submit')[0]
    expect(submitted).toMatchObject({
      type: 'opnform:event', event: 'submit', formSlug: 'sdk-items',
      payload: { submissionId: 'saved-answer', completionTime: 12 },
    })
    expectApplicable(submitted.payload.data, [false, true])
    expectApplicable(wrapper.getComponent({ name: 'FormSuccessPage' }).props('submittedData'), [false, true])
    expect(manager.form.items.map((item: { detail: string }) => item.detail)).toEqual(['first answer', 'second answer'])
    expect(parentPost.mock.calls
      .filter(([message]) => message.type.startsWith('opnform:'))
      .every(([, origin]) => origin === PARENT_ORIGIN)).toBe(true)
    expect(localPost.mock.calls.every(([, origin]) => origin === window.location.origin)).toBe(true)

    manager.form.items[0].category = 'A'
    manager.form.items[1].category = 'B'
    await nextTick()
    expectApplicable(localForm().getData(), [true, false])
    expectApplicable(submitted.payload.data, [false, true])
  })

  it('does not expose or emit changes made only to an inactive draft answer', async () => {
    const { form } = mountBridge()
    await waitForReady()
    const changes = sdkEvents('dataChange').length
    form.items[1].detail = 'changed while inactive'
    await nextTick()

    expect(sdkEvents('dataChange')).toHaveLength(changes)
    expect(localForm().getField('items')[1]).not.toHaveProperty('detail')
    expect(form.items[1].detail).toBe('changed while inactive')
  })

  it('applies form-scoped conditions and RHS references to SDK snapshots and reads', async () => {
    const config = createConfig()
    config.properties.push(
      { id: 'rootCategory', type: 'select', select: { options: [{ name: 'A' }, { name: 'B' }] } },
      { id: 'expected', type: 'select', select: { options: [{ name: 'A' }, { name: 'B' }] } },
    )
    const group = config.properties.find(field => field.id === 'items')!
    group.repeater!.fields.push(
      { id: 'rootDetail', type: 'text', show_when: condition('rootCategory', 'A', 'form') },
      {
        id: 'matchingDetail', type: 'text',
        show_when: condition('category', { field_ref: { id: 'expected', type: 'select', scope: 'form' } }),
      },
    )
    const answers = {
      ...createAnswers(), rootCategory: 'B', expected: 'A',
      items: createAnswers().items.map(item => ({ ...item, rootDetail: 'root answer', matchingDetail: 'match answer' })),
    }
    const { form } = mountBridge(answers, config)
    await waitForReady()
    const initial = sdkEvents('ready')[0].payload.data
    expect(initial.items.every((item: object) => !Object.hasOwn(item, 'rootDetail'))).toBe(true)
    expect(initial.items[0].matchingDetail).toBe('match answer')
    expect(initial.items[1]).not.toHaveProperty('matchingDetail')

    form.rootCategory = 'A'
    form.expected = 'B'
    await nextTick()
    const changed = sdkEvents('dataChange').at(-1).payload.data
    expect(changed.items.map((item: { rootDetail: string }) => item.rootDetail)).toEqual(['root answer', 'root answer'])
    expect(changed.items[0]).not.toHaveProperty('matchingDetail')
    expect(changed.items[1].matchingDetail).toBe('match answer')
    expect(localForm().getData()).toEqual(changed)
    expect(form.items[0].matchingDetail).toBe('match answer')
  })

  it('refreshes the effective snapshot when conditions change without changing the raw draft', async () => {
    const { form, formConfig } = mountBridge()
    await waitForReady()
    const detail = formConfig.value.properties.find(field => field.id === 'items')!.repeater!.fields.find(field => field.id === 'detail')!
    detail.show_when = condition('category', 'B')
    await nextTick()

    const data = sdkEvents('dataChange').at(-1).payload.data
    expect(data.items[0]).not.toHaveProperty('detail')
    expect(data.items[1].detail).toBe('second answer')
    expect(localForm().getField('items')).toEqual(data.items)
    expect(form.items[0].detail).toBe('first answer')
  })

  it('includes hidden root defaults in snapshots and keeps an already captured today value pinned', async () => {
    const today = '2026-09-14T00:00:00+03:00'
    const resolveToday = vi.spyOn(prefill, 'resolvePrefillValue').mockReturnValue(today)
    const config = createConfig()
    config.properties.push(
      { id: 'rootCategory', type: 'select', hidden: true, prefill: 'A', select: { options: [{ name: 'A' }, { name: 'B' }] } },
      { id: 'today', type: 'date', hidden: true, prefill_today: true },
    )
    const group = config.properties.find(field => field.id === 'items')!
    group.repeater.fields.push({ id: 'rootDetail', type: 'text', show_when: condition('rootCategory', 'A', 'form') })
    const answers = {
      ...createAnswers(), rootCategory: null,
      items: createAnswers().items.map(item => ({ ...item, rootDetail: 'root answer' })),
    }
    const { bridge, form } = mountBridge(answers, config)
    await waitForReady()
    const snapshot = sdkEvents('ready')[0].payload.data
    expect(snapshot).toMatchObject({ rootCategory: 'A', today })
    expect(snapshot.items.map((item: { rootDetail: string }) => item.rootDetail)).toEqual(['root answer', 'root answer'])
    expect(localForm().getField('rootCategory')).toBe('A')
    expect(form.rootCategory).toBeNull()
    expect(form.data()).not.toHaveProperty('today')

    resolveToday.mockReturnValue('2026-09-15T00:00:00+03:00')
    bridge.onSubmitSuccess({ data: snapshot, submissionId: 'pinned-date' })
    expect(sdkEvents('submit')[0].payload.data).toEqual(snapshot)
    expect(sdkEvents('submit')[0].payload.data.today).toBe(today)
  })

  it('projects the supplied submission snapshot and the live-data fallback, never an empty replacement', async () => {
    const { bridge, form } = mountBridge()
    await waitForReady()
    const submitted = createAnswers()
    submitted.invoice = 'captured-invoice'
    submitted.items[0].category = 'B'
    bridge.onSubmitSuccess({ data: submitted, submissionId: 'captured', completionTime: 0 })
    const event = sdkEvents('submit')[0]
    expect(event.payload.data.invoice).toBe('captured-invoice')
    expect(event.payload.data.items.every((item: object) => !Object.hasOwn(item, 'detail'))).toBe(true)
    expect(event.payload.completionTime).toBe(0)
    expect(submitted.items[0].detail).toBe('first answer')

    bridge.onSubmitSuccess({ submissionId: 'live-fallback' })
    expectApplicable(sdkEvents('submit')[1].payload.data, [true, false])
    expect(form.items[1].detail).toBe('second answer')
  })

  it.each([true, false])('preserves ordinary and file answers with repeaters=%s', async (withRepeaters) => {
    // Node cannot structured-clone JSDOM File objects; observe the browser-bound
    // normalized message without substituting JSON serialization for that transport.
    vi.stubGlobal('structuredClone', (value: unknown) => value)
    const attachment = new File(['test-only'], 'receipt.txt', { type: 'text/plain' })
    const config = createConfig()
    const answers: Record<string, unknown> = { ...createAnswers(), attachment }
    if (!withRepeaters) {
      config.properties = config.properties.filter(field => field.type !== 'repeater')
      delete answers.items
    }
    const { bridge, form } = mountBridge(answers, config)
    await waitForReady()
    expect(localForm().getField('attachment')).toBe(attachment)
    expect(sdkEvents('ready')[0].payload.data.attachment).toBe(attachment)
    form.invoice = 'updated-invoice'
    await nextTick()
    bridge.onSubmitSuccess({ data: form.data(), submissionId: 'file-answer' })

    for (const event of ['dataChange', 'submit']) {
      expect(sdkEvents(event).at(-1).payload.data).toMatchObject({
        attachment, invoice: 'updated-invoice', total: -30, enabled: false, zero: 0, empty: null,
      })
      expect(sdkEvents(event).at(-1).payload.data.attachment).toBe(attachment)
    }
    if (withRepeaters) {
      expect(sdkEvents('submit')[0].payload.data.items[1]).not.toHaveProperty('detail')
      expect(form.items[1].detail).toBe('second answer')
    }
  })

  it('keeps the flag-off legacy submission contract effective and leaves the SDK disabled', async () => {
    mocks.sdkEnabled = false
    const { wrapper, manager } = await mountForm()
    await wrapper.get('button').trigger('click')
    await flushPromises()

    const legacy = parentPost.mock.calls.map(([message]) => message).find(message => message.type === 'form-submitted')
    expect(legacy.form).toMatchObject({ id: 42, slug: 'sdk-items', redirect_target_url: null })
    expectApplicable(legacy.submission_data, [true, false])
    expectApplicable(wrapper.getComponent({ name: 'FormSuccessPage' }).props('submittedData'), [true, false])
    expect(parentPost.mock.calls.some(([message]) => message.type === 'opnform:event')).toBe(false)
    expect((window as any).formy).toBeUndefined()
    expect((window as any).opnform).toBeUndefined()
    expect(manager.form.items[1].detail).toBe('second answer')
  })
})
