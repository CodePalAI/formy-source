import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope, ref } from 'vue'
import { useRememberedFields } from '../../lib/forms/composables/useRememberedFields.js'
import {
  canRememberField, rememberedFormKey, readRememberedFields,
  saveRememberedField, forgetRememberedField, REMEMBERED_FIELD_DAYS,
} from '../../lib/forms/remembered-fields.js'

const field = { id: 'reporter', name: 'Reported by', type: 'text', remember_on_device: true }
const form = { id: 7, properties: [field] }
let values: Map<string, string>
let storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

beforeEach(() => {
  values = new Map()
  storage = {
    getItem: vi.fn(key => values.get(key) ?? null),
    setItem: vi.fn((key, value) => { values.set(key, value) }),
    removeItem: vi.fn(key => { values.delete(key) }),
  }
  vi.stubGlobal('localStorage', storage)
})
afterEach(() => vi.unstubAllGlobals())

describe('explicit per-field browser memory', () => {
  it('does not save anything just because the owner enabled the option', () => {
    expect(readRememberedFields(form)).toEqual({ entries: {}, error: null })
    expect(storage.setItem).not.toHaveBeenCalled()
  })

  it('saves only the expressly chosen field and keeps forms isolated', () => {
    const result = saveRememberedField(form, field, 'דנה לוי')
    expect(result.error).toBeNull()
    expect(Object.keys(result.entries)).toEqual(['reporter'])
    expect(values.size).toBe(1)
    expect(readRememberedFields(form).entries.reporter.value).toBe('דנה לוי')
    expect(readRememberedFields({ ...form, id: 8 }).entries).toEqual({})
    expect(rememberedFormKey({ id: null })).toBeNull()
  })

  it('forgets one field without removing another chosen value', () => {
    const second = { ...field, id: 'email', name: 'Email', type: 'email' }
    const config = { ...form, properties: [field, second] }
    saveRememberedField(config, field, 'Dana')
    saveRememberedField(config, second, 'dana@example.test')
    expect(forgetRememberedField(config, field).error).toBeNull()
    expect(Object.keys(readRememberedFields(config).entries)).toEqual(['email'])
  })

  it('expires values after exactly the disclosed retention period', () => {
    const now = Date.now()
    saveRememberedField(form, field, 'Dana', now)
    expect(readRememberedFields(form, now + REMEMBERED_FIELD_DAYS * 86400000 - 1).entries.reporter).toBeDefined()
    expect(readRememberedFields(form, now + REMEMBERED_FIELD_DAYS * 86400000).entries).toEqual({})
    expect(values.size).toBe(0)
  })

  it.each([
    { remember_on_device: false }, { hidden: true }, { disabled: true }, { secret_input: true },
    { multi_lines: true }, { generates_uuid: true }, { generates_auto_increment_id: true },
    { pdf_display_mode: 'pdf_only' }, { type: 'files' }, { type: 'number' },
    { type: 'signature' }, { type: 'checkbox' }, { type: 'payment' },
    { type: 'multi_select', select: { options: [{ id: 'p', name: 'private' }] } },
  ])('does not persist values for ineligible setting %j', changes => {
    const changed = { ...field, ...changes }
    expect(saveRememberedField({ ...form, properties: [changed] }, changed, 'private').error).toBe('invalid')
    expect(values.size).toBe(0)
  })

  it('supports only ordinary short text, email, phone, and single-choice fields', () => {
    for (const type of ['text', 'email', 'phone_number', 'select']) expect(canRememberField({ ...field, type })).toBe(true)
    for (const type of ['multi_select', 'matrix', 'rating', 'scale']) expect(canRememberField({ ...field, type })).toBe(false)
    expect(canRememberField({ ...field, secret_input: '1' })).toBe(false)
    expect(canRememberField({ ...field, secret_input: 'true' })).toBe(false)
    expect(canRememberField({ ...field, disabled: '0' })).toBe(true)
    for (const type of ['email', 'phone_number']) {
      expect(canRememberField({ ...field, type, multi_lines: true })).toBe(true)
    }
  })

  it('rejects repeater children, even when their type and flag look eligible', () => {
    expect(saveRememberedField({
      ...form, properties: [{ id: 'items', type: 'repeater', repeater: { fields: [field] } }],
    }, field, 'Dana').error).toBe('invalid')
    expect(values.size).toBe(0)
  })

  it.each(['', ' ', 'x'.repeat(256), false, 0, ['Dana'], { name: 'Dana' }])('rejects invalid value %j without storage writes', value => {
    expect(saveRememberedField(form, field, value).error).toBe('invalid')
    expect(values.size).toBe(0)
  })

  it('does not reuse values after a field is removed, repurposed, or disabled', () => {
    for (const changes of [{ name: 'New purpose' }, { type: 'email' }, { remember_on_device: false }, { max_char_limit: 2 }]) {
      saveRememberedField(form, field, 'Dana')
      expect(readRememberedFields({ ...form, properties: [{ ...field, ...changes }] }).entries).toEqual({})
      expect(values.size).toBe(0)
    }
    saveRememberedField(form, field, 'Dana')
    expect(readRememberedFields({ ...form, properties: [] }).entries).toEqual({})
  })

  it('reports blocked storage, failed writes, and failed forgetting instead of claiming persistence', () => {
    saveRememberedField(form, field, 'Dana')
    vi.mocked(storage.setItem).mockImplementation(() => { throw new Error('Quota exceeded') })
    expect(saveRememberedField(form, field, 'Updated').error).toBe('unavailable')
    expect(readRememberedFields(form).entries.reporter.value).toBe('Dana')
    vi.mocked(storage.removeItem).mockImplementation(() => { throw new Error('Blocked') })
    expect(forgetRememberedField(form, field).error).toBe('unavailable')
    expect(readRememberedFields(form).entries.reporter.value).toBe('Dana')
    vi.stubGlobal('localStorage', undefined)
    expect(readRememberedFields(form).error).toBe('unavailable')
  })

  it('reports corrupt data and lets an explicit save replace it', () => {
    values.set(rememberedFormKey(form)!, '{bad-json')
    expect(readRememberedFields(form).error).toBe('corrupt')
    expect(saveRememberedField(form, field, 'Dana').error).toBeNull()
    expect(readRememberedFields(form).entries.reporter.value).toBe('Dana')
  })

  describe('single-choice fields', () => {
    const options = [{ id: 'a', name: 'דנה לוי' }, { id: 'b', name: 'יוסי כהן' }]
    const choice = { id: 'reporter', name: 'מדווח ע"י', type: 'select', remember_on_device: true, select: { options } }
    const choiceForm = { id: 7, properties: [choice] }
    const withOptions = (list: typeof options, changes = {}) => ({
      ...choiceForm, properties: [{ ...choice, ...changes, select: { options: list } }],
    })

    it('remembers a listed option as the answer the field stores', () => {
      expect(saveRememberedField(choiceForm, choice, 'יוסי כהן').error).toBeNull()
      expect(readRememberedFields(choiceForm).entries.reporter.value).toBe('יוסי כהן')
    })

    it.each(['שם אחר שהוקלד', '', 'a', null, ['דנה לוי']])('rejects %j, which is not one of the listed options', value => {
      const permissive = { ...choice, allow_other: true, allow_creation: true }
      expect(saveRememberedField({ ...choiceForm, properties: [permissive] }, permissive, value).error).toBe('invalid')
      expect(values.size).toBe(0)
    })

    it('retires a saved choice whose option was renamed or removed, but keeps it when options are added', () => {
      saveRememberedField(choiceForm, choice, 'דנה לוי')
      expect(readRememberedFields(withOptions([...options, { id: 'c', name: 'רונית' }])).entries.reporter.value).toBe('דנה לוי')
      expect(readRememberedFields(withOptions([{ id: 'a', name: 'דנה לוי-כהן' }, options[1]])).entries).toEqual({})
      expect(values.size).toBe(0)
      saveRememberedField(choiceForm, choice, 'דנה לוי')
      expect(readRememberedFields(withOptions([options[1]])).entries).toEqual({})
      saveRememberedField(choiceForm, choice, 'דנה לוי')
      expect(readRememberedFields(withOptions(options, { name: 'אחראי משמרת' })).entries).toEqual({})
    })

    it('ignores a text length limit left over from another field type', () => {
      const limited = { ...choice, max_char_limit: 3 }
      const limitedForm = { ...choiceForm, properties: [limited] }
      expect(saveRememberedField(limitedForm, limited, 'דנה לוי').error).toBeNull()
      expect(readRememberedFields(choiceForm).entries.reporter.value).toBe('דנה לוי')
    })
  })

  it('never reads or writes browser memory during server rendering, even if a storage shim exists', () => {
    const scope = effectScope()
    const memory = scope.run(() => useRememberedFields(ref(form), { reporter: 'Dana' }, ref('live'), {
      getState: () => ({ hidden: false, effectiveDisabled: false }),
    }))!
    try {
      memory.load()
      memory.apply()
      memory.save(field)
      memory.forget(field)
      expect(memory.canOffer(field)).toBe(false)
      expect(storage.getItem).not.toHaveBeenCalled()
      expect(storage.setItem).not.toHaveBeenCalled()
      expect(storage.removeItem).not.toHaveBeenCalled()
    } finally { scope.stop() }
  })
})
