// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { defineComponent, nextTick, ref } from 'vue'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import SigningFlowBuilder from '../../components/signing/SigningFlowBuilder.vue'
import hebrew from '../../i18n/lang/he.json'
import english from '../../i18n/lang/en.json'

const api = vi.hoisted(() => ({ get: vi.fn(), update: vi.fn() }))
const alerts = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }))
vi.mock('~/api/signing', () => ({ signingApi: { steps: api } }))
vi.mock('~/composables/useAlert', () => ({ useAlert: () => alerts }))
vi.mock('~/composables/query/useCurrentWorkspace', () => ({
  useCurrentWorkspace: () => ({ current: ref(null) }),
}))

const locale = ref<'he' | 'en'>('he')
const translate = (key: string, params: Record<string, unknown> = {}) => {
  const bundle = locale.value === 'he' ? hebrew : english
  const value = key.split('.').reduce<unknown>((node, part) =>
    node && typeof node === 'object' ? Reflect.get(node, part) : undefined, bundle)
  if (typeof value !== 'string') throw new Error(`Missing ${locale.value} translation: ${key}`)
  return value.replace(/\{(\w+)\}/g, (_, name) => String(params[name] ?? `{${name}}`))
}
vi.stubGlobal('useI18n', () => ({ t: translate, locale }))
vi.mock('vue-i18n', async (importOriginal) => ({
  ...await importOriginal<typeof import('vue-i18n')>(),
  useI18n: () => ({ t: translate, locale }),
}))

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((done, fail) => {
    resolve = done
    reject = fail
  })
  return { promise, resolve, reject }
}

const configuration = (label = 'A', count = 2, formId = 43, revision = 1) => ({
  definition_revision: revision,
  etag: `"form-${formId}-v${revision}"`,
  signing_flow_enabled: count > 0,
  notify_respondent: false,
  start_conditions: null,
  max_steps: 3,
  steps: Array.from({ length: count }, (_, index) => ({
    action: 'approve',
    assignment_mode: 'fixed',
    routing_order: index + 1,
    assigned_email: `${label.toLowerCase()}-${index}@example.test`,
    label: `${label} ${index}`,
  })),
})
type Configuration = ReturnType<typeof configuration>

const stubs = {
  UButton: {
    props: ['disabled', 'loading', 'label'],
    template: '<button type="button" :disabled="disabled || loading"><slot>{{ label }}</slot></button>',
  },
  ToggleSwitchInput: {
    props: ['modelValue', 'name', 'label', 'disabled'],
    emits: ['update:modelValue'],
    template: '<label><input type="checkbox" :name="name" :checked="modelValue" :disabled="disabled" @change="$emit(\'update:modelValue\', $event.target.checked)" />{{ label }}</label>',
  },
  ConditionEditor: { props: ['modelValue'], template: '<div data-condition-editor />' },
  SigningFlowStepRow: {
    props: ['step', 'index', 'errors'],
    emits: ['remove', 'update', 'move-up', 'move-down'],
    template: `<div data-step-row>
      <input aria-label="Participant label" :value="step.label" @input="$emit('update', { label: $event.target.value })" />
      <span>{{ step.assigned_email }}</span><span>{{ errors.assigned_email }}</span>
      <button type="button" data-remove @click="$emit('remove')">Remove</button>
    </div>`,
  },
  Icon: { template: '<i />' },
  UIcon: { template: '<i />' },
}
const globalOptions = { stubs, mocks: { $t: translate } }
const mounted: ReturnType<typeof mount>[] = []
function mountBuilder(id: number | null = 43) {
  const wrapper = mount(SigningFlowBuilder, {
    props: { form: { id, properties: [], definition_revision: 1, etag: `"form-${id}-v1"` } }, global: globalOptions,
  })
  mounted.push(wrapper)
  return wrapper
}
type Builder = ReturnType<typeof mountBuilder>
function button(wrapper: Builder, key: string) {
  const match = wrapper.findAll('button').find(item => item.text() === translate(key))
  if (!match) throw new Error(`Missing button: ${key}`)
  return match
}
const saveButton = (wrapper: Builder) => button(wrapper, 'editor.signing.save')
const retryButton = (wrapper: Builder) => button(wrapper, 'editor.signing.retry_configuration')
const rows = (wrapper: Builder) => wrapper.findAll('[data-step-row]')
const errors = (wrapper: Builder) => wrapper.findAll('[role="alert"]').map(item => item.text())
const stepData = (wrapper: Builder) =>
  wrapper.vm.steps.map(({ _key, ...value }: Record<string, unknown>) => value)

beforeEach(() => {
  vi.clearAllMocks()
  api.get.mockReset()
  api.update.mockReset()
  api.update.mockImplementation((id, payload) => Promise.resolve({
    ...payload, max_steps: 3, definition_revision: payload.expected_revision + 1,
    etag: `"form-${id}-v${payload.expected_revision + 1}"`,
  }))
  locale.value = 'he'
})
afterEach(() => mounted.splice(0).forEach(wrapper => wrapper.unmount()))

describe('current-form configuration readiness', () => {
  it('does not replace saved recipients through the Save control while the initial GET is pending', async () => {
    const pending = deferred<Configuration>()
    api.get.mockReturnValue(pending.promise)
    const wrapper = mountBuilder()
    await saveButton(wrapper).trigger('click')
    await flushPromises()
    expect(api.update).not.toHaveBeenCalled()
    expect(saveButton(wrapper).attributes('disabled')).toBeDefined()
    expect(wrapper.get('[role="status"]').text()).toContain(translate('common.loading'))
    expect(wrapper.get('input[name="signing_flow_enabled"]').attributes('disabled')).toBeDefined()

    wrapper.vm.save()
    expect(api.update).not.toHaveBeenCalled()
    expect(alerts.error).toHaveBeenCalledWith(translate('common.loading'))
    pending.resolve(configuration())
    await flushPromises()
    expect(stepData(wrapper)).toEqual(configuration().steps)
    expect(saveButton(wrapper).attributes('disabled')).toBeUndefined()
  })

  it('does not replace saved recipients through the Save control after the initial GET fails', async () => {
    api.get.mockRejectedValue(new TypeError('Temporary network failure'))
    const wrapper = mountBuilder()
    await flushPromises()
    expect(errors(wrapper)).toContain(translate('editor.signing.load_failed'))
    await saveButton(wrapper).trigger('click')
    await flushPromises()
    expect(api.update).not.toHaveBeenCalled()
    expect(saveButton(wrapper).attributes('disabled')).toBeDefined()
    wrapper.vm.save()
    expect(api.update).not.toHaveBeenCalled()
    expect(errors(wrapper)).toContain(translate('editor.signing.load_failed'))
    expect(alerts.error).toHaveBeenCalledWith(translate('editor.signing.load_failed'))
    expect(alerts.success).not.toHaveBeenCalled()
  })

  it.each(['he', 'en'] as const)('offers a working %s retry without treating a pending retry as ready', async (language) => {
    locale.value = language
    const retry = deferred<Configuration>()
    api.get.mockRejectedValueOnce(new TypeError('Offline')).mockReturnValueOnce(retry.promise)
    const wrapper = mountBuilder()
    await flushPromises()
    expect(retryButton(wrapper).text()).toBe(translate('editor.signing.retry_configuration'))
    await retryButton(wrapper).trigger('click')
    expect(api.get).toHaveBeenCalledTimes(2)
    expect(saveButton(wrapper).attributes('disabled')).toBeDefined()
    expect(wrapper.get('[role="status"]').text()).toContain(translate('common.loading'))
    expect(errors(wrapper)).not.toContain(translate('editor.signing.load_failed'))
    wrapper.vm.save()
    expect(api.update).not.toHaveBeenCalled()

    retry.resolve(configuration())
    await flushPromises()
    expect(saveButton(wrapper).attributes('disabled')).toBeUndefined()
    await saveButton(wrapper).trigger('click')
    await flushPromises()
    expect(api.update).toHaveBeenCalledWith(43, {
      expected_revision: 1,
      signing_flow_enabled: true, notify_respondent: false,
      send_signed_copy: true, respondent_outcome_email: true, respondent_email_field_id: null,
      start_conditions: null, steps: configuration().steps,
    })
    expect(alerts.success).toHaveBeenCalledTimes(1)
  })

  it('allows an intentional empty-list save after a successful load', async () => {
    api.get.mockResolvedValue(configuration())
    const wrapper = mountBuilder()
    await flushPromises()
    await rows(wrapper)[1].get('[data-remove]').trigger('click')
    await rows(wrapper)[0].get('[data-remove]').trigger('click')
    await wrapper.get('input[name="signing_flow_enabled"]').setValue(false)
    await saveButton(wrapper).trigger('click')
    await flushPromises()
    expect(api.update).toHaveBeenCalledWith(43, {
      expected_revision: 1,
      signing_flow_enabled: false, notify_respondent: false,
      send_signed_copy: true, respondent_outcome_email: true, respondent_email_field_id: null,
      start_conditions: null, steps: [],
    })
    expect(alerts.success).toHaveBeenCalledTimes(1)
  })

  it('accepts a legitimately empty configuration returned by GET', async () => {
    api.get.mockResolvedValue(configuration('A', 0))
    const wrapper = mountBuilder()
    await flushPromises()
    await saveButton(wrapper).trigger('click')
    await flushPromises()
    expect(api.update).toHaveBeenCalledWith(43, expect.objectContaining({ steps: [] }))
    expect(alerts.success).toHaveBeenCalledTimes(1)
  })

  it('requires a valid current form id, then loads when a new form receives its id', async () => {
    const pending = deferred<Configuration>()
    api.get.mockReturnValue(pending.promise)
    const wrapper = mountBuilder(null)
    expect(api.get).not.toHaveBeenCalled()
    await saveButton(wrapper).trigger('click')
    wrapper.vm.save()
    expect(api.update).not.toHaveBeenCalled()
    expect(alerts.error).toHaveBeenCalled()
    await wrapper.setProps({ form: { id: 43, properties: [] } })
    expect(api.get).toHaveBeenCalledWith(43)
    expect(saveButton(wrapper).attributes('disabled')).toBeDefined()
    pending.resolve(configuration())
    await flushPromises()
    expect(saveButton(wrapper).attributes('disabled')).toBeUndefined()
  })

  it('retains loaded rows and unrelated save errors while a reload fails and later succeeds', async () => {
    api.get.mockResolvedValue(configuration())
    const wrapper = mountBuilder()
    await flushPromises()
    const serverMessage = 'כתובת הנמען אינה תקינה'
    api.update.mockRejectedValueOnce({
      data: { errors: { steps: [serverMessage], 'steps.0.assigned_email': ['Email invalid'] } },
    })
    await saveButton(wrapper).trigger('click')
    await flushPromises()
    const original = stepData(wrapper)

    api.get.mockRejectedValueOnce(new TypeError('Offline'))
    wrapper.vm.load()
    await nextTick()
    expect(wrapper.get('fieldset').attributes('disabled')).toBeDefined()
    expect(wrapper.get('fieldset').attributes('inert')).toBeDefined()
    wrapper.vm.addStep()
    wrapper.vm.removeStep(0)
    wrapper.vm.moveStep(0, 1)
    wrapper.vm.onStepUpdate(0, { label: 'Should not change' })
    expect(stepData(wrapper)).toEqual(original)
    await flushPromises()
    expect(stepData(wrapper)).toEqual(original)
    expect(errors(wrapper)).toContain(serverMessage)
    expect(errors(wrapper)).toContain(translate('editor.signing.load_failed'))
    expect(rows(wrapper)[0].text()).toContain('Email invalid')
    wrapper.vm.save()
    expect(api.update).toHaveBeenCalledTimes(1)
    expect(errors(wrapper)).toContain(serverMessage)

    api.get.mockResolvedValueOnce(configuration())
    await retryButton(wrapper).trigger('click')
    await flushPromises()
    expect(errors(wrapper)).toEqual([serverMessage])
    expect(wrapper.vm.fieldErrors).toEqual({
      steps: [serverMessage], 'steps.0.assigned_email': ['Email invalid'],
    })
    expect(stepData(wrapper)).toEqual(original)
  })
})

describe('request identity defense, not evidence of ordinary keyed-route corruption', () => {
  it('keeps the keyed route remount as a disconfirming control for a late old-form GET', async () => {
    const page = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../../pages/forms/create/index.vue'), 'utf8')
    expect(page).toContain(':key="editorInstanceKey"')
    expect(page).toContain('const changedSavedForm = nextIsEdit')
    expect(page).toContain('editorInstanceKey.value += 1')
    expect(page).toContain("{ flush: 'sync' }")
    const oldRequest = deferred<Configuration>()
    api.get.mockImplementation(id => id === 43 ? oldRequest.promise : Promise.resolve(configuration('B', 2, id)))
    const Host = defineComponent({
      components: { SigningFlowBuilder },
      props: ['formId'],
      template: '<SigningFlowBuilder :key="formId" :form="{ id: formId, properties: [] }" />',
    })
    const host = mount(Host, { props: { formId: 43 }, global: globalOptions })
    mounted.push(host)
    const oldBuilder = host.findComponent(SigningFlowBuilder).vm
    await host.setProps({ formId: 44 })
    await flushPromises()
    expect(host.findComponent(SigningFlowBuilder).vm === oldBuilder).toBe(false)
    oldRequest.resolve(configuration('A'))
    await flushPromises()
    expect(host.text()).toContain('b-0@example.test')
    expect(host.text()).not.toContain('a-0@example.test')
    expect(api.update).not.toHaveBeenCalled()
  })

  it.each(['success', 'failure'] as const)('ignores a late old GET %s in the artificial same-instance id-change case', async (outcome) => {
    const oldRequest = deferred<Configuration>()
    api.get.mockImplementation(id => id === 43 ? oldRequest.promise : Promise.resolve(configuration('B', 2, id)))
    const wrapper = mountBuilder()
    await wrapper.setProps({ form: { id: 44, properties: [] } })
    await flushPromises()
    if (outcome === 'success') oldRequest.resolve(configuration('A'))
    else oldRequest.reject(new TypeError('Old request failed'))
    await flushPromises()
    expect(stepData(wrapper)).toEqual(configuration('B').steps)
    expect(errors(wrapper)).toEqual([])
    await saveButton(wrapper).trigger('click')
    await flushPromises()
    expect(api.update).toHaveBeenCalledWith(44, expect.objectContaining({ steps: configuration('B').steps }))
  })

  it('does not save previous-form rows while the replacement form GET is pending or failed', async () => {
    const pending = deferred<Configuration>()
    api.get.mockResolvedValueOnce(configuration('A')).mockReturnValueOnce(pending.promise)
    const wrapper = mountBuilder()
    await flushPromises()
    await wrapper.setProps({ form: { id: 44, properties: [] } })
    await saveButton(wrapper).trigger('click')
    wrapper.vm.save()
    expect(api.update).not.toHaveBeenCalled()
    pending.reject(new TypeError('B unavailable'))
    await flushPromises()
    await saveButton(wrapper).trigger('click')
    wrapper.vm.save()
    expect(api.update).not.toHaveBeenCalled()
    expect(stepData(wrapper)).toEqual(configuration('A').steps)
    expect(errors(wrapper)).toContain(translate('editor.signing.load_failed'))
  })

  it('invalidates old GETs even if the form id changes away and back', async () => {
    const oldRequest = deferred<Configuration>()
    api.get.mockReturnValueOnce(oldRequest.promise)
      .mockResolvedValueOnce(configuration('B', 2, 44))
      .mockResolvedValueOnce(configuration('Fresh-A'))
    const wrapper = mountBuilder()
    await wrapper.setProps({ form: { id: 44, properties: [] } })
    await flushPromises()
    await wrapper.setProps({ form: { id: 43, properties: [] } })
    await flushPromises()
    oldRequest.resolve(configuration('Old-A'))
    await flushPromises()
    expect(stepData(wrapper)).toEqual(configuration('Fresh-A').steps)
  })

  it('lets only the latest same-form read establish readiness', async () => {
    const oldRequest = deferred<Configuration>()
    const newRequest = deferred<Configuration>()
    api.get.mockReturnValueOnce(oldRequest.promise).mockReturnValueOnce(newRequest.promise)
    const wrapper = mountBuilder()
    wrapper.vm.load()
    oldRequest.resolve(configuration('Old'))
    await flushPromises()
    expect(saveButton(wrapper).attributes('disabled')).toBeDefined()
    expect(wrapper.vm.steps).toEqual([])
    newRequest.resolve(configuration('New'))
    await flushPromises()
    expect(saveButton(wrapper).attributes('disabled')).toBeUndefined()
    expect(stepData(wrapper)).toEqual(configuration('New').steps)
  })

  it.each(['success', 'failure'] as const)('ignores stale save %s without clearing a new form save state', async (outcome) => {
    const oldSave = deferred<Configuration>()
    const newSave = deferred<Configuration>()
    api.get.mockImplementation(id => Promise.resolve(configuration(id === 43 ? 'A' : 'B', 2, id)))
    api.update.mockReturnValueOnce(oldSave.promise).mockReturnValueOnce(newSave.promise)
    const wrapper = mountBuilder()
    await flushPromises()
    await saveButton(wrapper).trigger('click')
    await wrapper.setProps({ form: { id: 44, properties: [] } })
    await flushPromises()
    await saveButton(wrapper).trigger('click')
    expect(api.update).toHaveBeenCalledTimes(2)
    expect(wrapper.vm.saving).toBe(true)

    if (outcome === 'success') oldSave.resolve(configuration('Old-A'))
    else oldSave.reject({ data: { message: 'כשל ישן' } })
    await flushPromises()
    expect(stepData(wrapper)).toEqual(configuration('B').steps)
    expect(wrapper.vm.saving).toBe(true)
    expect(errors(wrapper)).toEqual([])
    expect(alerts.success).not.toHaveBeenCalled()
    newSave.resolve(configuration('Saved-B', 2, 44, 2))
    await flushPromises()
    expect(stepData(wrapper)).toEqual(configuration('Saved-B').steps)
    expect(wrapper.vm.saving).toBe(false)
    expect(alerts.success).toHaveBeenCalledTimes(1)
  })

  it.each(['get', 'save'] as const)('ignores a %s response after disposal without mutating retained local state or announcing success', async (kind) => {
    const pending = deferred<Configuration>()
    api.get.mockReturnValue(kind === 'get' ? pending.promise : Promise.resolve(configuration()))
    api.update.mockReturnValue(pending.promise)
    const wrapper = mountBuilder()
    await flushPromises()
    if (kind === 'save') await saveButton(wrapper).trigger('click')
    const state = wrapper.vm
    const before = stepData(wrapper)
    wrapper.unmount()
    mounted.splice(mounted.indexOf(wrapper), 1)
    pending.resolve(configuration('Late'))
    await flushPromises()
    expect(state.steps.map(({ _key, ...value }: Record<string, unknown>) => value)).toEqual(before)
    expect(alerts.success).not.toHaveBeenCalled()
    expect(alerts.error).not.toHaveBeenCalled()
  })

  it('does not start another GET over a pending save of the same configuration', async () => {
    const pending = deferred<Configuration>()
    api.get.mockResolvedValue(configuration())
    api.update.mockReturnValue(pending.promise)
    const wrapper = mountBuilder()
    await flushPromises()
    await saveButton(wrapper).trigger('click')
    wrapper.vm.load()
    wrapper.vm.save()
    await nextTick()
    expect(api.get).toHaveBeenCalledTimes(1)
    expect(api.update).toHaveBeenCalledTimes(1)
    pending.resolve(configuration())
    await flushPromises()
  })
})

describe('configuration response shape before state replacement', () => {
  const malformedResponses = [
    { name: 'empty object', value: {} },
    { name: 'HTML response', value: '<html>Gateway error</html>' },
    { name: 'null response', value: null },
    { name: 'array response', value: [] },
    { name: 'missing revision', value: { ...configuration(), definition_revision: undefined } },
    { name: 'invalid revision', value: { ...configuration(), definition_revision: 0 } },
    { name: 'missing ETag', value: { ...configuration(), etag: undefined } },
    { name: 'other form ETag', value: { ...configuration(), etag: '"form-44-v1"' } },
    { name: 'mismatched ETag', value: { ...configuration(), etag: '"form-43-v2"' } },
    { name: 'missing steps', value: { ...configuration(), steps: undefined } },
    { name: 'non-array steps', value: { ...configuration(), steps: {} } },
    { name: 'null row', value: { ...configuration(), steps: [null] } },
    { name: 'primitive row', value: { ...configuration(), steps: ['not a row'] } },
    { name: 'non-boolean enabled flag', value: { ...configuration(), signing_flow_enabled: 'true' } },
    { name: 'missing notification flag', value: { ...configuration(), notify_respondent: undefined } },
    { name: 'missing nominal cap', value: { ...configuration(), max_steps: undefined } },
    { name: 'negative nominal cap', value: { ...configuration(), max_steps: -1 } },
    { name: 'fractional nominal cap', value: { ...configuration(), max_steps: 2.5 } },
    { name: 'string nominal cap', value: { ...configuration(), max_steps: '3' } },
    { name: 'missing conditions', value: { ...configuration(), start_conditions: undefined } },
    { name: 'scalar conditions', value: { ...configuration(), start_conditions: false } },
  ]

  it.each(malformedResponses.slice(0, 2))('keeps malformed initial GET $name from enabling an empty save', async ({ value }) => {
    api.get.mockResolvedValue(value)
    const wrapper = mountBuilder()
    await flushPromises()
    await saveButton(wrapper).trigger('click')
    wrapper.vm.save()
    expect(api.update).not.toHaveBeenCalled()
    expect(wrapper.vm.configurationReady).toBe(false)
    expect(errors(wrapper)).toContain(translate('editor.signing.load_failed'))
  })

  it.each(malformedResponses)('rejects GET $name before changing any loaded configuration, then retries', async ({ value }) => {
    const original = configuration()
    api.get.mockResolvedValueOnce(original).mockResolvedValueOnce(value)
    const wrapper = mountBuilder()
    await flushPromises()
    wrapper.vm.load()
    await flushPromises()
    expect(stepData(wrapper)).toEqual(original.steps)
    expect(wrapper.vm.enabled).toBe(original.signing_flow_enabled)
    expect(wrapper.vm.notifyRespondent).toBe(original.notify_respondent)
    expect(wrapper.vm.startConditions).toBe(original.start_conditions)
    expect(wrapper.vm.maxSteps).toBe(original.max_steps)
    expect(wrapper.vm.configurationReady).toBe(false)
    expect(wrapper.vm.loadedFormId).toBeNull()
    expect(errors(wrapper)).toContain(translate('editor.signing.load_failed'))
    await saveButton(wrapper).trigger('click')
    wrapper.vm.save()
    expect(api.update).not.toHaveBeenCalled()

    api.get.mockResolvedValueOnce(configuration('Reloaded'))
    await retryButton(wrapper).trigger('click')
    await flushPromises()
    expect(wrapper.vm.configurationReady).toBe(true)
    expect(stepData(wrapper)).toEqual(configuration('Reloaded').steps)
    expect(errors(wrapper)).toEqual([])
  })

  it.each(malformedResponses)('does not trust PUT acknowledgement $name as saved or replace local rows', async ({ value }) => {
    const original = configuration()
    api.get.mockResolvedValueOnce(original)
    api.update.mockResolvedValueOnce(value)
    const wrapper = mountBuilder()
    await flushPromises()
    await rows(wrapper)[0].get('input').setValue('Local change')
    const localRows = stepData(wrapper)
    await saveButton(wrapper).trigger('click')
    await flushPromises()
    expect(stepData(wrapper)).toEqual(localRows)
    expect(wrapper.vm.enabled).toBe(original.signing_flow_enabled)
    expect(wrapper.vm.notifyRespondent).toBe(original.notify_respondent)
    expect(wrapper.vm.maxSteps).toBe(original.max_steps)
    expect(wrapper.vm.startConditions).toBe(original.start_conditions)
    expect(wrapper.vm.savedAt).toBeNull()
    expect(wrapper.vm.saving).toBe(false)
    expect(wrapper.vm.configurationReady).toBe(false)
    expect(alerts.success).not.toHaveBeenCalled()
    expect(errors(wrapper)).toContain(translate('editor.signing.save_unconfirmed'))
    expect(wrapper.findAll('span').some(span => span.text() === translate('editor.signing.saved'))).toBe(false)
    expect(wrapper.get('fieldset').attributes('disabled')).toBeDefined()
    expect(wrapper.get('fieldset').attributes('inert')).toBeDefined()
    wrapper.vm.removeStep(0)
    wrapper.vm.onStepUpdate(0, { label: 'Blind edit' })
    expect(stepData(wrapper)).toEqual(localRows)
    await saveButton(wrapper).trigger('click')
    wrapper.vm.save()
    expect(api.update).toHaveBeenCalledTimes(1)
    expect(api.get).toHaveBeenCalledTimes(1)

    api.get.mockResolvedValueOnce(configuration('Server-state'))
    await retryButton(wrapper).trigger('click')
    await flushPromises()
    expect(stepData(wrapper)).toEqual(configuration('Server-state').steps)
    expect(wrapper.vm.configurationReady).toBe(true)
    expect(errors(wrapper)).toEqual([])
    expect(alerts.success).not.toHaveBeenCalled()
  })

  it.each([
    { cap: null, conditions: null },
    { cap: 0, conditions: [] },
    { cap: 25, conditions: { operatorIdentifier: 'and', children: [] } },
  ])('accepts the API nominal cap $cap and structural condition value without a duplicated row schema', async ({ cap, conditions }) => {
    api.get.mockResolvedValue({ ...configuration('Empty', 0), max_steps: cap, start_conditions: conditions })
    const wrapper = mountBuilder()
    await flushPromises()
    expect(wrapper.vm.configurationReady).toBe(true)
    expect(wrapper.vm.maxSteps).toBe(cap)
    expect(wrapper.vm.startConditions).toEqual(conditions)
    expect(wrapper.vm.steps).toEqual([])
  })

  it('preserves additional row fields and accepts extra response keys', async () => {
    const response = {
      ...configuration(),
      future_response_field: 'extra',
      steps: configuration().steps.map(step => ({ ...step, future_row_field: { value: 'keep' } })),
    }
    api.get.mockResolvedValue(response)
    const wrapper = mountBuilder()
    await flushPromises()
    expect(wrapper.vm.configurationReady).toBe(true)
    expect(stepData(wrapper)).toEqual(response.steps)
    await saveButton(wrapper).trigger('click')
    await flushPromises()
    expect(api.update).toHaveBeenCalledWith(43, expect.objectContaining({ steps: response.steps }))
    expect(alerts.success).toHaveBeenCalledTimes(1)
  })

  it.each(['he', 'en'] as const)('describes a malformed save acknowledgement as unconfirmed in %s', async (language) => {
    locale.value = language
    api.get.mockResolvedValue(configuration())
    api.update.mockResolvedValue({})
    const wrapper = mountBuilder()
    await flushPromises()
    await saveButton(wrapper).trigger('click')
    await flushPromises()
    const message = translate('editor.signing.save_unconfirmed')
    expect(errors(wrapper)).toContain(message)
    expect(message).toMatch(/לא הצלחנו לאמת|could not confirm/)
    expect(message).toMatch(/השינויים עדיין בעורך|changes are still in the editor/)
    expect(message).toMatch(/טענו מחדש|Reload the configuration/)
    expect(retryButton(wrapper).exists()).toBe(true)
    expect(alerts.success).not.toHaveBeenCalled()
  })
})

describe('shared form revision conflicts and reconciliation', () => {
  it.each(['he', 'en'] as const)('retains local rows and blocks repeat writes and reloads after a %s conflict', async (language) => {
    locale.value = language
    api.get.mockResolvedValue(configuration())
    api.update.mockRejectedValue({
      status: 412,
      data: { code: 'form_revision_conflict', definition_revision: 8, etag: '"form-43-v8"' },
    })
    const wrapper = mountBuilder()
    await flushPromises()
    await rows(wrapper)[0].get('input').setValue('Do not discard this participant')
    const localRows = stepData(wrapper)
    await saveButton(wrapper).trigger('click')
    await flushPromises()

    expect(stepData(wrapper)).toEqual(localRows)
    expect(wrapper.vm.configurationRevision).toBe(1)
    expect(wrapper.props('form').definition_revision).toBe(1)
    expect(wrapper.vm.savedAt).toBeNull()
    expect(errors(wrapper)).toContain(translate('editor.save_errors.failure_conflict'))
    expect(saveButton(wrapper).attributes('disabled')).toBeDefined()
    expect(button(wrapper, 'editor.save_errors.review_latest').exists()).toBe(true)
    wrapper.vm.save()
    wrapper.vm.load()
    await flushPromises()
    expect(api.update).toHaveBeenCalledOnce()
    expect(api.get).toHaveBeenCalledOnce()
    expect(stepData(wrapper)).toEqual(localRows)
    expect(alerts.success).not.toHaveBeenCalled()
  })

  it('merges confirmed canonical settings with in-flight local nested edits', async () => {
    const pending = deferred<Configuration>()
    api.get.mockResolvedValue(configuration())
    api.update.mockReturnValue(pending.promise)
    const wrapper = mountBuilder()
    await wrapper.setProps({
      form: {
        ...wrapper.props('form'),
        signing_flow_enabled: false,
        signing_flow_settings: { notify_respondent: false, start_conditions: null, routing: { keep: true } },
      },
    })
    await flushPromises()
    await saveButton(wrapper).trigger('click')
    const current = wrapper.props('form')
    current.signing_flow_settings.routing.keep = false
    pending.resolve({ ...configuration('Saved', 2, 43, 2), notify_respondent: true })
    await flushPromises()
    expect(current).toMatchObject({
      definition_revision: 2, etag: '"form-43-v2"', signing_flow_enabled: true,
      signing_flow_settings: {
        notify_respondent: true, start_conditions: null, routing: { keep: false },
      },
    })
    expect(wrapper.vm.configurationRevision).toBe(2)
    expect(api.update).toHaveBeenCalledWith(43, expect.objectContaining({ expected_revision: 1 }))
  })

  it('does not replace a newer parent revision when an older related save arrives late', async () => {
    const pending = deferred<Configuration>()
    api.get.mockResolvedValue(configuration())
    api.update.mockReturnValue(pending.promise)
    const wrapper = mountBuilder()
    await flushPromises()
    await saveButton(wrapper).trigger('click')
    const current = wrapper.props('form')
    current.definition_revision = 3
    current.etag = '"form-43-v3"'
    pending.resolve(configuration('Saved', 2, 43, 2))
    await flushPromises()
    expect(current.definition_revision).toBe(3)
    expect(current.etag).toBe('"form-43-v3"')
    expect(wrapper.vm.configurationRevision).toBe(2)
  })
})
