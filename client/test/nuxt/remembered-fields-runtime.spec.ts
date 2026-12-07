import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, effectScope, nextTick, ref } from 'vue'
import { useForm } from '../../composables/useForm'
import { useRememberedFields } from '../../lib/forms/composables/useRememberedFields'
import { useFormInitialization } from '../../lib/forms/composables/useFormInitialization'
import { useFieldState } from '../../lib/forms/composables/useFieldState'
import { FormMode, createFormModeStrategy } from '../../lib/forms/FormModeStrategy'
import { readRememberedFields, rememberedFormKey, saveRememberedField } from '../../lib/forms/remembered-fields'

const field = { id: 'reporter', type: 'text', name: 'Reported by', remember_on_device: true }
const conditionalReporter = {
  ...field,
  logic: {
    conditions: { operatorIdentifier: 'and', children: [{
      identifier: 'hide',
      value: { operator: 'equals', value: 'yes', property_meta: { id: 'hide', type: 'text' } },
    }] },
    actions: ['hide-block'],
  },
}
const scopes: ReturnType<typeof effectScope>[] = []
let stored: Map<string, string>
let writes: ReturnType<typeof vi.fn>

beforeEach(() => {
  stored = new Map()
  writes = vi.fn((key: string, value: string) => { stored.set(key, value) })
  vi.stubGlobal('localStorage', {
    getItem: vi.fn((key: string) => stored.get(key) ?? null),
    setItem: writes,
    removeItem: vi.fn((key: string) => stored.delete(key)),
  })
})
afterEach(() => {
  scopes.splice(0).forEach(scope => scope.stop())
  vi.unstubAllGlobals()
})

function setup({ mode = FormMode.LIVE, pending = null, properties = [field] }: {
  mode?: string; pending?: Record<string, unknown> | null; properties?: Record<string, unknown>[]
} = {}) {
  const scope = effectScope()
  scopes.push(scope)
  return scope.run(() => {
    const config = ref({ id: 7, slug: 'report', properties })
    const form = useForm()
    const currentMode = ref(mode)
    const forced = ref({})
    const fieldState = useFieldState(computed(() => form.data()), config, computed(() => createFormModeStrategy(currentMode.value)), null, forced)
    const memory = useRememberedFields(config, form, currentMode, fieldState)
    const initialization = useFormInitialization(config, form, pending ? { enabled: ref(true), getAnswers: () => pending } : null, memory)
    async function initialize(options: Record<string, unknown> = {}) {
      memory.load(options)
      await initialization.initialize(options)
      await nextTick()
    }
    return { config, form, memory, initialize, currentMode, forced }
  })!
}

describe('remembered values are optional defaults, not identity', () => {
  it('requires a respondent click, survives new responses, and never silently updates a changed answer', async () => {
    const first = setup()
    await first.initialize()
    first.form.reporter = 'Dana'
    await nextTick()
    expect(writes).not.toHaveBeenCalled()
    first.memory.save(field)
    expect(writes).toHaveBeenCalledOnce()
    first.form.reporter = 'Someone else'
    await nextTick()
    expect(readRememberedFields(first.config.value).entries.reporter.value).toBe('Dana')

    const next = setup()
    await next.initialize()
    expect(next.form.reporter).toBe('Dana')
    next.form.reporter = ''
    await nextTick()
    expect(next.form.reporter).toBe('')
    next.memory.forget(field)
    expect(next.memory.stateFor(field).saved).toBe(false)
    expect(next.form.reporter).toBe('')
    const forgotten = setup()
    await forgotten.initialize()
    expect(forgotten.form.reporter).toBeUndefined()
  })

  it('restores ahead of the generic default but behind URL, imported defaults and saved drafts', async () => {
    const properties = [{ ...field, prefill: 'Generic name' }]
    const source = setup({ properties })
    saveRememberedField(source.config.value, properties[0], 'Personal name')
    await source.initialize()
    expect(source.form.reporter).toBe('Personal name')
    await source.initialize({ urlParams: new URLSearchParams('reporter=Link%20name') })
    expect(source.form.reporter).toBe('Link name')
    await source.initialize({ urlParams: new URLSearchParams('reporter=') })
    expect(source.form.reporter).toBe('')
    await source.initialize({ defaultData: { reporter: 'Imported name' } })
    expect(source.form.reporter).toBe('Imported name')
    const draft = setup({ properties, pending: { reporter: 'Draft name' } })
    await draft.initialize()
    expect(draft.form.reporter).toBe('Draft name')
  })

  it.each(Object.values(FormMode).filter(mode => mode !== FormMode.LIVE))('never accesses personal values in %s mode', async mode => {
    const target = setup({ mode })
    saveRememberedField(target.config.value, field, 'Private name')
    const get = vi.mocked(localStorage.getItem)
    get.mockClear()
    writes.mockClear()
    await target.initialize()
    target.memory.save(field)
    target.memory.forget(field)
    expect(target.form.reporter).toBeUndefined()
    expect(get).not.toHaveBeenCalled()
    expect(writes).not.toHaveBeenCalled()
  })

  it('excludes submission-edit URLs even if the containing page is in LIVE mode', () => {
    const target = setup()
    saveRememberedField(target.config.value, field, 'Private name')
    vi.mocked(localStorage.getItem).mockClear()
    target.memory.load({ submissionId: 'existing-response' })
    target.memory.apply()
    expect(target.form.reporter).toBeUndefined()
    expect(target.memory.canOffer(field)).toBe(false)
    expect(localStorage.getItem).not.toHaveBeenCalled()
  })

  it('does not restore hidden, disabled, nested, or removed fields', async () => {
    const target = setup()
    saveRememberedField(target.config.value, field, 'Private name')
    target.config.value.properties = [{ ...field, hidden: true }]
    await target.initialize()
    expect(target.form.reporter).toBeUndefined()
    expect(target.memory.canOffer(target.config.value.properties[0])).toBe(false)
    expect(readRememberedFields(target.config.value).entries).toEqual({})
    expect(target.memory.canOffer({ ...field, id: 'nested-field' })).toBe(false)
  })

  it('reports save failure without disturbing the current answer or reporting it saved', async () => {
    const target = setup()
    await target.initialize()
    target.form.reporter = 'Dana'
    writes.mockImplementation(() => { throw new Error('Quota exceeded') })
    target.memory.save(field)
    expect(target.memory.stateFor(field)).toMatchObject({ error: 'unavailable', saved: false, announcement: null })
    expect(target.form.reporter).toBe('Dana')
  })

  it('waits for a conditionally hidden field to become editable, without replacing something typed', async () => {
    const conditional = { ...field, logic: {
      conditions: { operatorIdentifier: 'and', children: [{
        identifier: 'hide',
        value: { operator: 'equals', value: 'yes', property_meta: { id: 'hide', type: 'text' } },
      }] },
      actions: ['hide-block'],
    } }
    const target = setup({ properties: [conditional, { id: 'hide', type: 'text' }] })
    saveRememberedField(target.config.value, conditional, 'Dana')
    await target.initialize({ urlParams: new URLSearchParams('hide=yes') })
    expect(target.form.reporter).toBeUndefined()
    expect(target.memory.canOffer(conditional)).toBe(false)
    target.form.hide = 'no'
    await nextTick()
    expect(target.form.reporter).toBe('Dana')
    target.form.reporter = ''
    target.form.hide = 'yes'
    await nextTick()
    target.form.hide = 'no'
    await nextTick()
    expect(target.form.reporter).toBe('')
  })

  it('never fills or persists a field locked by a logic value', async () => {
    const target = setup()
    saveRememberedField(target.config.value, field, 'Dana')
    target.forced.value = { reporter: 'Rule value' }
    await target.initialize()
    expect(target.form.reporter).toBeUndefined()
    expect(target.memory.canOffer(field)).toBe(false)
    target.form.reporter = 'Rule value'
    writes.mockClear()
    target.memory.save(field)
    expect(writes).not.toHaveBeenCalled()
    expect(readRememberedFields(target.config.value).entries.reporter.value).toBe('Dana')
  })

  it('keeps memory preferences out of the submitted answers and requires fresh SMS consent', async () => {
    const target = setup({ properties: [
      field, { id: 'consent', type: 'checkbox', name: 'I agree to receive a transactional SMS about this form submission.', prefill: false },
    ] })
    saveRememberedField(target.config.value, field, 'Dana')
    await target.initialize({ urlParams: new URLSearchParams('consent=1') })
    expect(target.form.data()).toEqual({ reporter: 'Dana', consent: false })
    target.memory.forget(field)
    expect(target.form.data()).toEqual({ reporter: 'Dana', consent: false })
    expect(target.config.value.properties[0]).toEqual(field)
  })

  it('ignores stale field objects after the owner opts out or the displayed form changes', async () => {
    const target = setup()
    await target.initialize()
    target.form.reporter = 'Dana'
    target.config.value.properties[0] = { ...field, remember_on_device: false }
    expect(target.memory.canOffer(field)).toBe(false)
    target.memory.save(field)
    expect(writes).not.toHaveBeenCalled()
    target.config.value = { id: 8, slug: 'another-form', properties: [field] }
    expect(target.memory.canOffer(field)).toBe(false)
    target.memory.save(field)
    expect(writes).not.toHaveBeenCalled()
  })

  it.each(['hide-block', 'disable-block'])('resolves generic defaults before remembering a field with %s logic', async action => {
    const conditional = { ...conditionalReporter, prefill: 'Generic name', logic: { ...conditionalReporter.logic, actions: [action] } }
    const target = setup({ properties: [conditional, { id: 'hide', type: 'text', prefill: 'yes' }] })
    saveRememberedField(target.config.value, conditional, 'Private name')
    await target.initialize()
    expect(target.memory.canOffer(conditional)).toBe(false)
    expect(target.form.reporter).toBe('Generic name')
  })

  it('does not keep an invisible personal value when another remembered value hides it', async () => {
    const toggle = { ...field, id: 'hide', name: 'Hide reporter' }
    const target = setup({ properties: [conditionalReporter, toggle] })
    saveRememberedField(target.config.value, conditionalReporter, 'Private name')
    saveRememberedField(target.config.value, toggle, 'yes')
    await target.initialize()
    expect(target.form.hide).toBe('yes')
    expect(target.memory.canOffer(conditionalReporter)).toBe(false)
    expect(target.form.reporter).toBeUndefined()
  })

  it('withdraws an untouched remembered default when hidden without erasing an answer the respondent edited', async () => {
    const target = setup({ properties: [conditionalReporter, { id: 'hide', type: 'text' }] })
    saveRememberedField(target.config.value, conditionalReporter, 'Private name')
    await target.initialize()
    target.form.hide = 'yes'
    await nextTick()
    expect(target.form.reporter).toBeUndefined()
    target.form.hide = 'no'
    await nextTick()
    target.form.reporter = 'Typed by respondent'
    target.form.hide = 'yes'
    await nextTick()
    expect(target.form.reporter).toBe('Typed by respondent')
  })

  it('honors forgetting in another tab before a hidden field becomes visible', async () => {
    const target = setup({ properties: [conditionalReporter, { id: 'hide', type: 'text' }] })
    saveRememberedField(target.config.value, conditionalReporter, 'Private name')
    await target.initialize({ urlParams: new URLSearchParams('hide=yes') })
    const key = rememberedFormKey(target.config.value)!
    localStorage.removeItem(key)
    window.dispatchEvent(new StorageEvent('storage', { key, newValue: null }))
    await nextTick()
    target.form.hide = 'no'
    await nextTick()
    expect(target.form.reporter).toBeUndefined()
    expect(target.memory.stateFor(conditionalReporter).saved).toBe(false)
  })

  it('keeps forgetting retryable after browser reads become temporarily unavailable', async () => {
    const target = setup()
    saveRememberedField(target.config.value, field, 'Dana')
    await target.initialize()
    vi.mocked(localStorage.getItem).mockImplementation(() => { throw new Error('Blocked') })
    target.memory.forget(field)
    expect(target.memory.stateFor(field)).toMatchObject({ saved: true, unchanged: false, error: 'unavailable', announcement: null })
    vi.mocked(localStorage.getItem).mockImplementation(key => stored.get(key) ?? null)
    target.memory.forget(field)
    expect(target.memory.stateFor(field)).toMatchObject({ saved: false, error: null, announcement: 'forgotten' })
    expect(target.form.reporter).toBe('Dana')
  })
})
