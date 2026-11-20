import { getStorageArea, removeStorageItem, writeStorageItem } from '~/lib/browser/safe-storage.js'

export const REMEMBERED_FIELD_MAX_LENGTH = 255
export const REMEMBERED_FIELD_DAYS = 90
const retentionMs = REMEMBERED_FIELD_DAYS * 24 * 60 * 60 * 1000
const isFlagSet = value => Array.isArray(value) ? value.length > 0 : ![undefined, null, false, 0, '0', ''].includes(value)

// A single choice is remembered as one of the field's own option names; a
// multi-choice answer is a set that drifts with every option edit, so it is not.
const REMEMBERABLE_TYPES = ['text', 'email', 'phone_number', 'select']

export function isRememberedChoice(field) {
  return field?.type === 'select'
}

export function canRememberField(field) {
  return !!field?.id && REMEMBERABLE_TYPES.includes(field.type)
    && !(field.type === 'text' && isFlagSet(field.multi_lines))
    && !['hidden', 'disabled', 'secret_input', 'generates_uuid', 'generates_auto_increment_id']
      .some(key => isFlagSet(field[key]))
    && field.pdf_display_mode !== 'pdf_only'
}

export function rememberedFieldSignature(field) {
  return JSON.stringify([field.type, field.name, isRememberedChoice(field) ? null : field.max_char_limit ?? null])
}

export function rememberedFormKey(form) {
  return Number.isSafeInteger(Number(form?.id)) && Number(form.id) > 0
    ? `formy:remembered-fields:v1:${form.id}` : null
}

export function rememberedFieldLimit(field) {
  if (isRememberedChoice(field)) return REMEMBERED_FIELD_MAX_LENGTH
  return Math.min(Number(field?.max_char_limit) || REMEMBERED_FIELD_MAX_LENGTH, REMEMBERED_FIELD_MAX_LENGTH)
}

export function rememberedChoiceNames(field) {
  return (field?.select?.options ?? []).map(option => option?.name).filter(name => typeof name === 'string')
}

// "Other" text and typed-in options are not listed, so they are never remembered;
// a renamed or removed option likewise retires the saved choice.
export function rememberedFieldValue(field, value) {
  if (typeof value !== 'string' || value.trim().length === 0 || value.length > rememberedFieldLimit(field)) return null
  return !isRememberedChoice(field) || rememberedChoiceNames(field).includes(value) ? value : null
}

function eligibleFields(form) {
  return (form?.properties ?? []).filter(field => field.remember_on_device === true && canRememberField(field))
}

export function readRememberedFields(form, now = Date.now()) {
  const key = rememberedFormKey(form)
  if (!key) return { entries: {}, error: 'unavailable' }
  try {
    const storage = getStorageArea('local')
    if (!storage) return { entries: {}, error: 'unavailable' }
    const raw = storage.getItem(key)
    if (raw === null) return { entries: {}, error: null }
    let saved
    try {
      saved = JSON.parse(raw)
    } catch {
      return { entries: {}, error: 'corrupt' }
    }
    if (!saved || saved.version !== 1 || !saved.entries || typeof saved.entries !== 'object' || Array.isArray(saved.entries)) {
      return { entries: {}, error: 'corrupt' }
    }
    const entries = {}
    for (const field of eligibleFields(form)) {
      if (!Object.hasOwn(saved.entries, field.id)) continue
      const entry = saved.entries[field.id]
      if (entry?.signature === rememberedFieldSignature(field)
        && rememberedFieldValue(field, entry.value) !== null
        && Number.isFinite(entry.expiresAt) && entry.expiresAt > now
        && entry.expiresAt <= now + retentionMs) {
        Object.defineProperty(entries, field.id, { value: entry, enumerable: true, configurable: true })
      }
    }
    if (Object.keys(entries).length !== Object.keys(saved.entries).length) {
      const result = writeEntries(key, entries)
      if (!result) return { entries: {}, error: 'unavailable' }
    }
    return { entries, error: null }
  } catch {
    return { entries: {}, error: 'unavailable' }
  }
}

function writeEntries(key, entries) {
  if (!key) return false
  return Object.keys(entries).length
    ? writeStorageItem('local', key, JSON.stringify({ version: 1, entries }))
    : removeStorageItem('local', key)
}

export function saveRememberedField(form, field, value, now = Date.now()) {
  const currentField = eligibleFields(form).find(candidate => candidate.id === field.id)
  if (!currentField || rememberedFieldValue(currentField, value) === null) return { entries: {}, error: 'invalid' }
  const result = readRememberedFields(form, now)
  if (result.error === 'unavailable') return result
  const entries = { ...result.entries, [field.id]: {
    signature: rememberedFieldSignature(currentField), value, expiresAt: now + retentionMs,
  } }
  return writeEntries(rememberedFormKey(form), entries)
    ? { entries, error: null } : { entries: result.entries, error: 'unavailable' }
}

export function forgetRememberedField(form, field) {
  const result = readRememberedFields(form)
  if (result.error === 'unavailable') return result
  const entries = { ...result.entries }
  delete entries[field.id]
  return writeEntries(rememberedFormKey(form), entries)
    ? { entries, error: null } : { entries: result.entries, error: 'unavailable' }
}
