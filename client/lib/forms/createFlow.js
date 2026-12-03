import isEqual from 'lodash/isEqual'
import isPlainObject from 'lodash/isPlainObject'
import { applyPresentationStyle } from '~/lib/forms/presentation-style'
import { normalizeTemplateSlug, normalizeTemplateRef } from '~/lib/auth/template-intent'

export const CREATE_START_METHODS = Object.freeze({
  CHOOSE: 'choose',
  AI: 'ai',
  BLANK: 'blank',
  // One row on the method screen, two possible payloads: the contact starter
  // by default, or the template the visitor arrived with. They are the same
  // choice to the person making it — "start from something that already
  // exists" — so they are one option rather than two competing ones.
  PREDEFINED: 'predefined',
  TEMPLATE: 'template',
  HERO: 'hero',
  IMPORT: 'import',
  // A form the no-signup converter built before the visitor had an account,
  // claimed into the account they just signed up or logged in with.
  GUEST_AI: 'guest_ai',
})

/**
 * Which screen an entry URL lands on.
 *
 * `DIRECT` means the wizard is bypassed entirely: the work was already done
 * elsewhere and putting a questionnaire in front of it would be asking a
 * question that has an answer.
 */
export const CREATE_ENTRY_STEPS = Object.freeze({
  METHOD: 'method',
  AI: 'ai',
  EXPERIENCE: 'experience',
  IMPORT: 'import',
  DIRECT: 'direct',
})

const SUPPORTED_IMPORT_SOURCES = new Set(['typeform', 'tally', 'fillout', 'google_forms'])

const readQueryValue = (value) => (typeof value === 'string' ? value : null)

const normalizeImportSource = (value) => {
  const source = readQueryValue(value)
  return source && SUPPORTED_IMPORT_SOURCES.has(source) ? source : null
}

/**
 * The URL for a given step of an attempt.
 *
 * Steps live in the URL so that reload, back, forward and a shared link all
 * land where the person was rather than at the beginning. Three things never
 * go in: `from`, because the hero handoff is a one-shot stash that must not
 * replay; `prompt`, because what someone is building is nobody else's
 * business; and any import provider that is not being used right now.
 *
 * `template` and `ref` survive every step. They describe the option being
 * offered, not the branch being taken, so switching to AI and back has to find
 * the chosen template still sitting there.
 */
export function createNavigationQuery(query = {}, method = CREATE_START_METHODS.CHOOSE, options = {}) {
  const next = { ...query }
  for (const key of ['base', 'from', 'import', 'prompt']) {
    delete next[key]
  }

  if (options.dropTemplate) {
    delete next.template
    delete next.ref
  }

  if (method === CREATE_START_METHODS.AI) next.base = 'ai'
  if (method === CREATE_START_METHODS.BLANK) next.base = 'blank'
  if (method === CREATE_START_METHODS.IMPORT) {
    const source = normalizeImportSource(options.importSource ?? query.import)
    if (source) next.import = source
  }

  return next
}

/**
 * Everything an entry URL says about how this attempt should start.
 *
 * Kept pure and in one place because the alternative — each screen reading the
 * query for the parts it cares about — is how `?template=` ended up able to
 * hijack a branch the person had explicitly chosen. Precedence is decided once,
 * here, and the answer describes a screen rather than a form.
 *
 * An explicit `base` wins over an offered template: someone who asked for AI
 * asked for AI, and a template slug left over from the page they came from is
 * an offer, not an instruction.
 */
export function resolveCreateEntry(query = {}, options = {}) {
  const aiAvailable = options.aiAvailable === true
  const isAuthenticated = options.isAuthenticated !== false

  const template = normalizeTemplateSlug(readQueryValue(query.template))
  const templateRef = template ? normalizeTemplateRef(readQueryValue(query.ref)) : null
  const offered = { template, templateRef }

  // The hero demo is a form the visitor already watched being built. It goes
  // straight through; anything else would be asking them to describe what is
  // already on their screen.
  if (readQueryValue(query.from) === 'hero') {
    return { step: CREATE_ENTRY_STEPS.DIRECT, method: CREATE_START_METHODS.HERO, ...offered, importSource: null }
  }

  // The same for a form the no-signup converter already built: the visitor
  // saw it, and signed up to keep it.
  if (readQueryValue(query.from) === 'guest-ai' && isAuthenticated) {
    return { step: CREATE_ENTRY_STEPS.DIRECT, method: CREATE_START_METHODS.GUEST_AI, ...offered, importSource: null }
  }

  const importSource = isAuthenticated ? normalizeImportSource(query.import) : null
  if (importSource) {
    return { step: CREATE_ENTRY_STEPS.IMPORT, method: CREATE_START_METHODS.IMPORT, ...offered, importSource }
  }

  const base = readQueryValue(query.base)
  if (base === 'blank') {
    return { step: CREATE_ENTRY_STEPS.EXPERIENCE, method: CREATE_START_METHODS.BLANK, ...offered, importSource: null }
  }
  if (base === 'ai' && aiAvailable) {
    return { step: CREATE_ENTRY_STEPS.AI, method: CREATE_START_METHODS.AI, ...offered, importSource: null }
  }

  return {
    step: CREATE_ENTRY_STEPS.METHOD,
    method: resolveOfferedMethod({ template, aiAvailable }),
    ...offered,
    importSource: null,
  }
}

/**
 * Which row starts selected on the method screen.
 *
 * A visitor who picked a template before signing up already made a choice;
 * landing on anything else would be losing it. Otherwise AI leads, because it
 * is the path that turns a sentence into a working form. When AI is not on the
 * plan it is not silently swapped for something that looks like it — the blank
 * start takes the selection, and the screen says why.
 */
export function resolveOfferedMethod({ template = null, aiAvailable = false } = {}) {
  if (template) return CREATE_START_METHODS.PREDEFINED
  return aiAvailable ? CREATE_START_METHODS.AI : CREATE_START_METHODS.BLANK
}

export const FORM_IDENTITY_KEYS = Object.freeze([
  'id',
  'slug',
  'share_url',
  'submissions_url',
  'workspace_id',
  'workspace',
  'created_at',
  'updated_at',
  'definition_revision',
  'etag',
  'form_pending_submission_key',
])

// A saved form's custom URL is editable; only creation promotes a server slug.
const SAVED_FORM_IDENTITY_KEYS = FORM_IDENTITY_KEYS.filter(key => key !== 'slug')

function reconcileFormData({ submittedData, serverForm, currentData, mergeNestedObjects = false }, identityKeys) {
  const persistedFormData = { ...submittedData, ...serverForm }
  const nextFormData = { ...persistedFormData }
  let hasConcurrentEdits = false

  for (const [key, currentValue] of Object.entries(currentData || {})) {
    if (identityKeys.includes(key)) continue
    if (isEqual(currentValue, submittedData?.[key])) continue
    nextFormData[key] = mergeNestedObjects && isPlainObject(currentValue)
      && isPlainObject(submittedData?.[key]) && isPlainObject(serverForm?.[key])
      ? reconcileFormData({
        submittedData: submittedData[key], serverForm: serverForm[key], currentData: currentValue, mergeNestedObjects,
      }, []).nextFormData
      : currentValue
    hasConcurrentEdits = true
  }

  for (const key of Object.keys(submittedData || {})) {
    if (identityKeys.includes(key) || Object.hasOwn(currentData || {}, key)) continue
    delete nextFormData[key]
    hasConcurrentEdits = true
  }

  // Updating only canonical differences preserves live field references (and
  // focus) when a response arrives while the author is editing another field.
  const updates = Object.fromEntries(
    Object.entries(nextFormData).filter(([key, value]) => !isEqual(value, currentData?.[key])),
  )

  return { persistedFormData, nextFormData, hasConcurrentEdits, updates }
}

export function reconcileSavedFormData(options) {
  return reconcileFormData(options, SAVED_FORM_IDENTITY_KEYS)
}

export function reconcileCreatedFormData(options) {
  return reconcileFormData(options, FORM_IDENTITY_KEYS)
}

/**
 * The pre-wizard answer: a single method, no step.
 *
 * Still used by the guest creation page, which has no wizard to place someone
 * in — no AI to offer, no import to run, and a template it resolves before
 * asking anything. Expressed through the shared resolver so the two pages
 * cannot drift apart on what a given URL means, with the one difference that
 * page needs: a template is an instruction there, not an offer, because there
 * is no method screen on which to offer it.
 */
export function resolveCreateStartMethod(query = {}, options = {}) {
  if (normalizeTemplateSlug(readQueryValue(query.template))) return CREATE_START_METHODS.TEMPLATE

  const { step, method } = resolveCreateEntry(query, options)

  return step === CREATE_ENTRY_STEPS.METHOD ? CREATE_START_METHODS.CHOOSE : method
}

/**
 * Merge a starting structure into Formy's defaults, then apply presentation
 * invariants once to the final field set. This keeps blank, contact, AI, hero,
 * and template starts from drifting on focused defaults.
 */
export function buildCreateFormData({
  baseFormData,
  structure = null,
  presentationStyle = 'classic',
  preserveStructureStyle = false,
  seedImage = true,
  autoNextEnabled = false,
  sourceTemplate = null,
  sourceRef = null,
} = {}) {
  const formData = {
    ...(baseFormData || {}),
    ...(structure || {}),
  }

  // The AI blueprint carries notification copy alongside the form itself. It is
  // not a form attribute, so it must not reach the create/update payload; the
  // create page stashes it and provisions it once the form has an id.
  delete formData.notifications

  // Likewise the decisions the generator wants to put back to the author. They
  // describe how the form was built, not what it is, and the review step reads
  // them from the completion rather than from the form being saved.
  delete formData.clarifications

  // And the pages of an attached document the generator could not read. The
  // editor reports them on arrival; they are no part of the form.
  delete formData.import_report
  const slug = normalizeTemplateSlug(sourceTemplate)
  const ref = normalizeTemplateRef(sourceRef)
  formData.template_source = {
    contract: 'template-origin-v1',
    ...(sourceTemplate !== null ? { slug } : {}),
    ...(slug && ref ? { ref } : {}),
  }

  const structureStyle = preserveStructureStyle ? structure?.presentation_style : null
  const targetStyle = structureStyle || presentationStyle || 'classic'

  formData.language = 'he'
  formData.layout_rtl = true

  applyPresentationStyle({
    form: formData,
    target: targetStyle,
    prune: false,
    seedImage,
    autoNextEnabled,
  })

  // A classic start keeps the control size its structure chose (the AI picks
  // "lg" for short consumer forms, "sm" for dense internal ones). Focused
  // always uses "lg".
  if (targetStyle === 'classic' && ['sm', 'md', 'lg'].includes(structure?.size)) {
    formData.size = structure.size
  }

  return formData
}

/**
 * Resolve the workspace used by create-form POST requests.
 *
 * Priority:
 *   1) workspace id already attached to the working form payload
 *   2) current workspace query state
 */
/**
 * Mark a create as the editor keeping an opened form by itself.
 *
 * A template, starter, demo or generated form is kept as a draft the moment the
 * editor opens it, before the author changes anything. The server keeps such a
 * draft out of the "built a form" counts until its first real edit or publish,
 * and reuses an untouched one from the same start instead of keeping another
 * copy. Only a silent create that no edit has reached yet qualifies: an edit, a
 * manual save or a publish is the author's own.
 */
export function withAutoKeep(data, { mode, autoKeepPending } = {}) {
  return mode === 'silent' && autoKeepPending === true
    ? { ...data, auto_keep: true }
    : data
}

export const resolveCreateWorkspaceId = (formWorkspaceId, currentWorkspaceId) => {
  return formWorkspaceId ?? currentWorkspaceId ?? null
}

/**
 * Wait for workspace hydration after guest login and trigger a single save.
 *
 * The timeout is informational only: it does not stop watching, so a later
 * hydration still triggers autosave without requiring another user action.
 */
export const waitForWorkspaceHydration = ({
  getWorkspaceId,
  watchWorkspaceId,
  onWorkspaceReady,
  onTimeout,
  timeoutMs = 5000,
  setTimeoutFn = setTimeout,
  clearTimeoutFn = clearTimeout,
}) => {
  let saveTriggered = false
  let stopWatch = null
  let timeoutId = null

  const cleanup = () => {
    if (typeof stopWatch === 'function') {
      stopWatch()
      stopWatch = null
    }
    if (timeoutId) {
      clearTimeoutFn(timeoutId)
      timeoutId = null
    }
  }

  const triggerWorkspaceReady = (workspaceId) => {
    if (!workspaceId || saveTriggered) return false
    saveTriggered = true
    cleanup()
    onWorkspaceReady(workspaceId)
    return true
  }

  if (triggerWorkspaceReady(getWorkspaceId())) {
    return cleanup
  }

  stopWatch = watchWorkspaceId((workspaceId) => {
    triggerWorkspaceReady(workspaceId)
  })

  timeoutId = setTimeoutFn(() => {
    timeoutId = null
    if (saveTriggered || getWorkspaceId()) return
    onTimeout()
  }, timeoutMs)

  return cleanup
}