/**
 * What a respondent typed into a public form before its code finished loading.
 *
 * The server renders the form complete, so its fields take typing the moment
 * the page shows. Nothing reads them until Vue hydrates the page, and on a slow
 * network that can be many seconds (a government office's inspecting proxy
 * took 18). Two things then threw the typing away:
 *
 * - Hydration itself. Vue adopts typing into a plain text box or text area,
 *   but writes the form's state over every other control it adopts (an email
 *   box, a checkbox), and that state never saw the typing.
 * - A page whose code would not load. The chunk recovery reloads it once, and
 *   if that fails too the error page replaces the form. Either way the next
 *   document starts from the server's empty form.
 *
 * So the form adopts what is in its fields just before it hydrates, and the
 * chunk recovery keeps what was typed in this tab's sessionStorage before it
 * reloads or gives up, for the next copy of the page to pick up. Keeping it is
 * limited to forms whose owner turned on auto-save, which already keeps
 * answers on the device; on any other form typing is only ever adopted in
 * place. Kept answers are for one page, for 30 minutes, and are removed as soon
 * as the form takes them.
 *
 * Only plain controls are read: a text box, a text area or a checkbox the
 * respondent changed from what the server rendered. Passwords are never read.
 * Which fields may take what was read is decided in `adopt-typed-answers.js`,
 * kept apart so the chunk recovery, which loads with the app, does not carry it.
 */
import { getStorageArea } from '~/lib/browser/safe-storage'

export const KEPT_ANSWERS_KEY = 'formy:typed-before-load'
export const KEPT_FOR_MS = 30 * 60_000

/** The attribute a live form carries when its owner keeps drafts on the device. */
export const KEEPS_ANSWERS_ATTRIBUTE = 'data-keeps-answers'

const MAX_ANSWERS = 200
const MAX_LENGTH = 20_000
const TEXT_CONTROL_TYPES = new Set(['text', 'email', 'url', 'tel', 'number', 'search'])

/**
 * The answer in a native control that differs from what the server rendered
 * into it, or `undefined` when there is none to keep.
 */
export function typedValueOf(control) {
  if (!control || control.disabled || control.readOnly) return undefined
  const tag = String(control.tagName || '').toUpperCase()
  let value
  if (tag === 'TEXTAREA') {
    value = control.value !== control.defaultValue ? control.value : undefined
  } else if (tag === 'INPUT') {
    const type = String(control.type || 'text').toLowerCase()
    if (type === 'checkbox') return control.checked !== control.defaultChecked ? control.checked : undefined
    if (!TEXT_CONTROL_TYPES.has(type)) return undefined
    value = control.value !== control.defaultValue ? control.value : undefined
  }
  return typeof value === 'string' ? value.slice(0, MAX_LENGTH) : undefined
}

function addTyped(answers, name, controls) {
  // Radios and option lists share one name across several controls; none of
  // them alone is the answer.
  if (!name || controls.length !== 1 || Object.keys(answers).length >= MAX_ANSWERS) return
  const value = typedValueOf(controls[0])
  if (value !== undefined) answers[name] = value
}

/** Typed answers in the named controls inside `root`, by control name (a field id). */
export function typedAnswersIn(root) {
  const answers = {}
  if (!root?.querySelectorAll) return answers
  const byName = new Map()
  for (const control of root.querySelectorAll('input[name], textarea[name]')) {
    const group = byName.get(control.name) ?? []
    group.push(control)
    byName.set(control.name, group)
  }
  for (const [name, controls] of byName) addTyped(answers, name, controls)
  return answers
}

/** Typed answers for the given fields, read from their server-rendered controls. */
export function typedAnswersFor(properties, doc = globalThis.document) {
  const answers = {}
  if (!doc?.getElementsByName) return answers
  for (const field of properties || []) {
    if (field?.id) addTyped(answers, field.id, doc.getElementsByName(field.id))
  }
  return answers
}

function readKept(storage) {
  try {
    const raw = storage?.getItem(KEPT_ANSWERS_KEY)
    const kept = raw ? JSON.parse(raw) : null
    if (!kept || typeof kept !== 'object' || typeof kept.path !== 'string') return null
    if (!kept.answers || typeof kept.answers !== 'object' || Array.isArray(kept.answers)) return null
    return kept
  } catch {
    return null
  }
}

function forget(storage) {
  try {
    storage?.removeItem(KEPT_ANSWERS_KEY)
  } catch {
    // Unreachable storage holds nothing to forget.
  }
}

function freshFor(kept, path, now) {
  return kept && kept.path === path && now - Number(kept.at ?? 0) < KEPT_FOR_MS && now >= Number(kept.at ?? 0)
}

/**
 * Keeps what was typed into this page's form for the next copy of the page,
 * on a form whose owner keeps drafts. Called just before the page is reloaded
 * or given up on because its code would not load.
 *
 * @returns {boolean} whether anything typed is now kept for this page
 */
export function keepTypedAnswers({
  doc = globalThis.document,
  storage = getStorageArea('session'),
  path = globalThis.location?.pathname,
  now = Date.now(),
} = {}) {
  if (!doc?.querySelectorAll || !storage || typeof path !== 'string') return false
  const typed = {}
  for (const form of doc.querySelectorAll(`form[${KEEPS_ANSWERS_ATTRIBUTE}]`)) {
    Object.assign(typed, typedAnswersIn(form))
  }
  const previous = readKept(storage)
  const earlier = freshFor(previous, path, now) ? previous.answers : {}
  if (Object.keys(typed).length === 0) return Object.keys(earlier).length > 0
  try {
    // An earlier copy of the page may have kept answers this one never
    // showed; what was typed here is newer.
    storage.setItem(KEPT_ANSWERS_KEY, JSON.stringify({ path, at: now, answers: { ...earlier, ...typed } }))
    return true
  } catch {
    return false
  }
}

/** Whether answers typed on this page are waiting for its next copy. */
export function hasKeptAnswers({
  storage = getStorageArea('session'),
  path = globalThis.location?.pathname,
  now = Date.now(),
} = {}) {
  const kept = readKept(storage)
  return Boolean(freshFor(kept, path, now) && Object.keys(kept.answers).length > 0)
}

/**
 * Hands over the answers kept for this page and forgets them. Kept answers for
 * another page stay; stale ones are dropped.
 */
export function takeKeptAnswers({
  storage = getStorageArea('session'),
  path = globalThis.location?.pathname,
  now = Date.now(),
} = {}) {
  const kept = readKept(storage)
  if (!kept) return {}
  if (freshFor(kept, path, now)) {
    forget(storage)
    return kept.answers
  }
  if (kept.path === path || now - Number(kept.at ?? 0) >= KEPT_FOR_MS) forget(storage)
  return {}
}
