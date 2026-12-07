import { defineStore } from "pinia"
import clonedeep from "~/lib/cloneDeep"
import { generateUUID } from "~/lib/utils.js"
import { isStorageFlagEnabled } from "~/lib/browser/safe-storage"
import blocksTypes from "~/data/blocks_types.json"
import { AI_CHAT_SETTING_PATHS, captureChatSettings } from "~/lib/forms/ai-chat-settings"
import opnformConfig from '~/opnform.config.js'
import { useAlert } from '~/composables/useAlert'
import { useIsAuthenticated } from '~/composables/useAuthFlow'
import { isCrispConfigured } from '~/composables/useCrisp'

import { useForm } from '~/composables/useForm'
import { FORM_IDENTITY_KEYS } from '~/lib/forms/createFlow.js'
import { blockPlanRestriction, propertiesPlanRestriction } from '~/lib/forms/block-plan-gates'
import { cardcomBlockDefaults, takesProviderPayments } from '~/lib/forms/payments/cardcom-block.js'
import { DEFAULT_CAPTCHA_PROVIDER } from '~/lib/forms/bot-protection'
import { openPlanLimitUpgrade } from '~/composables/usePlanLimitUpgrade'
import { prepareFieldMoveToRepeater } from '~/lib/forms/repeater-move'
import { mapRepeaterConditionReferences } from '~/lib/forms/repeater-conditions'
import { retargetValidation } from '~/lib/forms/condition-references'
import { isValidAutoNumber } from '~/lib/forms/auto-number'

// Palette entries that add a preset field rather than a `blocks_types.json`
// type (the "מספר רץ" entry): name -> () => ({ field, settingsGroup }). The
// editor's palette registers them, so this store, which the public form loads
// too, imports none of the editor-only palette code.
const blockPresets = new Map()

// What the assistant can change about whether the form is open, on the
// owner's confirmation (`set_form_lifecycle`).
const AI_CHAT_LIFECYCLE_KEYS = ['visibility', 'closes_at', 'closed_text', 'password']

const IMMUTABLE_HISTORY_KEYS = [
  'id',
  'workspace_id',
  'workspace',
  'created_at',
  'updated_at',
  'definition_revision',
  'etag',
  'form_pending_submission_key',
]

// A saved form's running-number formats change only through the numbering
// request, which saves them with the counter (applyAutoNumbering). Undo and redo
// leave them as they are: putting an older prefix back would reach the server
// through autosave, without the collision check that request makes.
const NUMBERING_FORMAT_KEYS = ['auto_increment_prefix', 'auto_increment_min_digits']

const liveNumberingFormats = (properties) => new Map(
  (Array.isArray(properties) ? properties : [])
    .filter(property => property?.generates_auto_increment_id && typeof property.id === 'string')
    .map(property => [property.id, Object.fromEntries(NUMBERING_FORMAT_KEYS
      .filter(key => Object.hasOwn(property, key))
      .map(key => [key, property[key]]))]),
)

const keepNumberingFormats = (properties, formats) => {
  if (!formats.size || !Array.isArray(properties)) return
  for (const property of properties) {
    const live = property?.generates_auto_increment_id ? formats.get(property.id) : null
    if (!live) continue
    for (const key of NUMBERING_FORMAT_KEYS) {
      if (Object.hasOwn(live, key)) property[key] = clonedeep(live[key])
      else delete property[key]
    }
  }
}

const normalizeAiCompletionIds = ids => [...new Set(
  (Array.isArray(ids) ? ids : [])
    .map(id => Number(id))
    .filter(id => Number.isInteger(id) && id > 0)
)]

/**
 * Whether a preview answer counts as "the author actually filled this in".
 * Mirrors the PDF renderer's `hasAnswer()` so the notice and the printed page
 * never disagree about whether the document carries live data.
 */
const isAnsweredValue = (value) => {
  if (value === undefined || value === null || value === '') return false
  if (Array.isArray(value)) return value.length > 0
  if (value instanceof Date) return true
  if (typeof value === 'object') return Object.keys(value).length > 0
  return true
}

const countAnsweredFields = (answers) => {
  if (!answers || typeof answers !== 'object') return 0
  let count = 0
  for (const value of Object.values(answers)) {
    if (isAnsweredValue(value)) count += 1
  }
  return count
}

/**
 * Cheap equality for one preview answer. Values are scalars, option-name
 * arrays, signature data URLs or small matrix objects, so a shallow compare
 * with a JSON fallback for objects is both correct and far cheaper than
 * cloning + deep-diffing the whole answer map on every keystroke.
 */
const shallowEqualAnswer = (a, b) => {
  if (a === b) return true
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((item, index) => item === b[index])
  }
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    try {
      return JSON.stringify(a) === JSON.stringify(b)
    } catch {
      return false
    }
  }
  return false
}

/**
 * Detach preview answers from the live form manager's reactive objects, so a
 * later keystroke can't mutate the PDF document out from under the computed
 * that built it.
 *
 * Cloned per answer rather than in one pass so that one pathological field
 * cannot take the whole editor down: a stale render is survivable, a crash in
 * the middle of authoring is not. The cloner itself now carries a cycle guard,
 * so a self-referencing value no longer overflows the stack; the `catch` stays
 * for whatever else a value can do on the way through (a throwing getter, an
 * exotic constructor).
 */
const detachAnswers = (answers) => {
  const out = {}
  for (const [key, value] of Object.entries(answers)) {
    try {
      out[key] = clonedeep(value)
    } catch {
      out[key] = value
    }
  }
  return out
}

const isEditorDebugEnabled = () => {
  if (!import.meta.client) return false

  const queryFlag = String(new URLSearchParams(window.location.search).get('editorDebug') || '').toLowerCase()
  if (queryFlag === '0' || queryFlag === 'false') return false

  if (import.meta.dev || queryFlag === '1' || queryFlag === 'true') return true

  // Reading `window.localStorage` is itself throwing on iOS Safari once the
  // user blocks cookies, so the probe goes through the shared safe wrapper.
  // Three copy-pasted variants of this check lost the guard on the way and
  // crashed the editor; there is now exactly one implementation.
  return isStorageFlagEnabled('local', 'formy:editor-debug')
}

const getEditorDebugCaller = () => {
  if (!import.meta.dev) return null

  const stack = new Error().stack
  if (!stack) return null

  return stack
    .split('\n')
    .slice(2, 5)
    .map(line => line.trim())
    .join(' <- ')
}

const getSidebarDebugState = (store) => ({
  selectedFieldIndex: store.selectedFieldIndex,
  showEditFieldSidebar: store.showEditFieldSidebar,
  showAddFieldSidebar: store.showAddFieldSidebar,
})

const logEditorStoreEvent = (event, payload = {}, level = 'info') => {
  if (!isEditorDebugEnabled()) return

  const logger = typeof console[level] === 'function' ? console[level] : console.info
  logger('[editor:working-form]', {
    event,
    at: new Date().toISOString(),
    path: window.location.pathname + window.location.search,
    ...payload,
  })
}

export const useWorkingFormStore = defineStore("working_form", {
  state: () => ({
    content: null,
    activeTab: 'build',
    
    // Field being edited
    selectedFieldIndex: null,
    selectedRepeaterChild: null,
    repeaterChildFocusNonce: 0,
    repeaterMoveHistory: null,
    repeaterMoveSequence: 0,
    draggingExistingFieldId: null,
    draggingFieldSurface: null,
    repeaterMoveNotice: null,
    showEditFieldSidebar: null,
    showAddFieldSidebar: null,
    blockForm: null,
    draggingNewBlock: false,
    
    // Structure service instance - will be set from useFormManager
    structureService: null,
    
    // Animation state
    sidebarBounce: false,

    // Formy MVP: bumped each time the user re-triggers the already-open
    // add-field sidebar so AddFormBlock re-focuses its "search field" input.
    addFieldSearchFocusNonce: 0,
    // Bumped when protection is switched on, so the preview can scroll the
    // newly added block into view. A counter rather than a boolean: adding it
    // twice in a row (undo, re-add) has to fire the watcher twice.
    botProtectionRevealNonce: 0,
    // A settings group to open and scroll to once a field's settings show:
    // `{ fieldId, group }`. Set by the palette's "מספר רץ" entry, whose
    // numbering panel sits in the collapsed "מתקדם" group.
    settingsReveal: null,

    // Formy MVP (Phase 5): save-state tracking for dual CTA workflow + autosave
    // lastSavedAt is a timestamp (Date) of the last 2xx PUT /open/forms/{id} response.
    // isSaving is set true while a save is in flight (covers both manual save and autosave).
    // saveError holds the most recent non-401/422 error message for the save-state indicator.
    // publishInFlight is set true while a visibility transition is pending (suppresses autosave).
    lastSavedAt: null,
    isSaving: false,
    saveError: null,
    // Which plan limit refused the last save, when one did. Kept beside
    // `saveError` so an editor that remounts (on the way back from checkout,
    // say) knows whether removing questions is what lets saving resume.
    planLimitCode: null,
    publishInFlight: false,
    historySessionId: 0,

    // Formy: true while a "chat with your form" turn is in flight. The editing
    // surface is locked for its duration — an AI turn rewrites the block list
    // wholesale, so an edit made while it is thinking would be silently
    // overwritten by an answer computed against the form as it was before.
    aiChatBusy: false,

    // AI work completed before the form's first save has no form id to attach
    // to yet. These ids travel alongside that one create request, never inside
    // the persisted form payload.
    pendingAiCompletionIds: [],

    // Where running numbers start for a form that has no id yet (continuing a
    // paper receipt book, say). The counter is not part of the definition, so
    // this travels beside the one create request, like the completion ids.
    pendingAutoNumberNext: null,

    // The decisions the automatic mode made on the author's behalf, for the
    // editor to report. They are not part of the form and are never saved: the
    // moment the author has seen them the list is spent, which is why it lives
    // here rather than on the form payload.
    aiAutoDecisions: [],

    // The pages of an attached document that generation could not read, for
    // the editor to report on arrival. Like the decisions above, it describes
    // how the form was made, is never saved, and is spent once read.
    aiImportReport: null,

    // Editor preview mode ('web' | 'pdf'). Lifted into the store so the
    // field options sidebar can react (e.g. hoisting the PDF display
    // section higher when the author is staring at the PDF preview).
    previewMode: 'web',

    // Answers the author typed into the אינטרנט (web) preview, keyed by field
    // id, mirrored out of the preview's form manager. The PDF preview draws
    // them onto the printable page so switching modes shows the same filled
    // document instead of an always-blank template. Sample data only: it is
    // never submitted and never persisted with the form.
    previewAnswers: {},
  }),
  getters: {
    // How many preview fields carry a real (non-empty) answer. Drives the
    // "these are your test values" notice and its clear action.
    previewAnswerCount() {
      return countAnsweredFields(this.previewAnswers)
    },
    hasPreviewAnswers() {
      return this.previewAnswerCount > 0
    },
    // Get all blocks/properties in the form
    formBlocks() {
      return this.content?.properties || []
    },
    // Whether custom code is allowed for the current form/context
    isCustomCodeAllowed() {
      const hasCustomDomain = !!this.content?.custom_domain
      const selfHosted = !!useFeatureFlag('self_hosted')
      const allowSelfHosted = !!useFeatureFlag('custom_code.enable_self_hosted')
      return hasCustomDomain || (selfHosted && allowSelfHosted)
    },

    // Get page count using structure service
    simplePageCount() {
      if (!this.structureService) return 1
      return this.structureService.pageCount.value
    },
    
    // Current page index from structure service
    formPageIndex() {
      if (!this.structureService) return 0
      const cp = this.structureService.currentPage
      return (typeof cp === 'number') ? cp : (cp?.value || 0)
    }
  },
  actions: {
    // Unified alert for disallowed custom code
    showCustomCodeDisabledAlert() {
      const selfHosted = !!useFeatureFlag('self_hosted')
      const actions = []
      let message = ''
      if (selfHosted) {
        // Self-hosted: safety notice + docs
        message = 'שדות קוד מותאם אישית מושבתים מטעמי בטיחות בהתקנה עצמית. ראו את התיעוד הטכני לפרטים.'
        actions.push({
          label: 'פתחו תיעוד',
          icon: 'i-heroicons-book-open',
          onClick: () => { if (import.meta.client) window.open(opnformConfig.links.tech_docs, '_blank') }
        })
      } else {
        // Cloud: require custom domain, plus the Crisp help article when a
        // Crisp workspace is configured (Formy ships without one).
        message = 'יש להגדיר דומיין מותאם אישית עבור הטופס לפני הוספת שדה קוד.'
        if (isCrispConfigured()) {
          actions.push({
            label: 'עזרה',
            icon: 'i-heroicons-question-mark-circle',
            onClick: () => { try { useCrisp().openHelpdeskArticle('how-do-i-add-custom-code-to-my-form-1amadj3') } catch { /* noop */ } }
          })
        }
      }
      useAlert().error(message, 10000, { title: 'שדות קוד מותאם מושבתים', actions })
    },
    set(form, { preserveHistory = false } = {}) {
      if (preserveHistory) {
        this.flushHistory?.()
      } else {
        this.historySessionId += 1
        this.pendingAiCompletionIds = []
        this.pendingAutoNumberNext = null
        this.selectedRepeaterChild = null
        this.repeaterMoveHistory = null
        this.repeaterMoveSequence = 0
        this.draggingExistingFieldId = null
        this.draggingFieldSurface = null
        this.repeaterMoveNotice = null
        // A different form is being loaded into the editor, so the answers the
        // author typed into the previous form's preview no longer describe any
        // field here. `preserveHistory` marks an in-place rehydration of the
        // *same* form (the silent save/create round-trip), which must keep them.
        this.clearPreviewAnswers()
      }
      this.content = form
      if (preserveHistory) {
        this.syncHistory?.()
      } else {
        this.clearHistory?.()
      }
      // Don't reset structure service here - it's externally managed now
      logEditorStoreEvent('set', {
        formId: form?.id ?? null,
        propertiesCount: Array.isArray(form?.properties) ? form.properties.length : null,
        ...getSidebarDebugState(this),
      })
    },
    setStructureService(service) {
      this.structureService = service
      logEditorStoreEvent('setStructureService', {
        hasStructureService: !!service,
      })
    },
    setProperties(properties) {
      if (!this.content) return
      const previousCount = Array.isArray(this.content?.properties)
        ? this.content.properties.length
        : null
      this.content.properties = [...properties]
      // No need to reset structure service as it's externally managed
      logEditorStoreEvent('setProperties', {
        previousCount,
        nextCount: Array.isArray(properties) ? properties.length : null,
        caller: getEditorDebugCaller(),
      })
    },
    objectToIndex(field) {
      if (!this.content?.properties) return -1
      if (typeof field === 'object' && field !== null && field.id !== undefined) {
        return this.content.properties.findIndex(
          prop => prop && prop.id === field.id
        )
      }
      if (typeof field === 'number') {
        return field
      }
      return -1
    },
    setEditingField(field) {
      const index = this.objectToIndex(field)
      if (this.content?.properties?.[index]?.id !== this.selectedRepeaterChild?.repeaterId) {
        this.selectedRepeaterChild = null
      }
      this.selectedFieldIndex = index
    },
    openSettingsForField(field, triggerBounce = false) {
      const targetIndex = this.objectToIndex(field)
      const previousIndex = this.selectedFieldIndex

      logEditorStoreEvent('openSettingsForField:start', {
        fieldType: typeof field === 'object' && field !== null ? field.type : null,
        targetIndex,
        previousIndex,
        triggerBounce,
        ...getSidebarDebugState(this),
        caller: getEditorDebugCaller(),
      })
      
      // Check if sidebar is already open for the same field and bounce is requested
      if (triggerBounce && this.showEditFieldSidebar && targetIndex === previousIndex) {
        this.triggerSidebarBounce()
        logEditorStoreEvent('openSettingsForField:bounced', {
          targetIndex,
          previousIndex,
          ...getSidebarDebugState(this),
        })
        return
      }
      
      if (this.content?.properties?.[targetIndex]?.id !== this.selectedRepeaterChild?.repeaterId) {
        this.selectedRepeaterChild = null
      }
      this.selectedFieldIndex = targetIndex
      this.showEditFieldSidebar = true
      this.showAddFieldSidebar = false

      logEditorStoreEvent('openSettingsForField:applied', {
        targetIndex,
        previousIndex,
        ...getSidebarDebugState(this),
      })
      
      if (this.selectedFieldIndex !== -1 && previousIndex !== this.selectedFieldIndex) {
        // Find which page contains the selected field and set to that page
        if (this.structureService) {
          // Skip if the selected field is hidden
          const field = this.content?.properties?.[this.selectedFieldIndex]
          if (field && typeof this.structureService.isFieldHidden === 'function' && this.structureService.isFieldHidden(field)) {
            logEditorStoreEvent('openSettingsForField:skipHiddenFieldPageSet', {
              targetIndex: this.selectedFieldIndex,
              fieldId: field?.id ?? null,
            })
            return
          }
          this.structureService.setPageForField(this.selectedFieldIndex)
          logEditorStoreEvent('openSettingsForField:setPageForField', {
            targetIndex: this.selectedFieldIndex,
          })
        }
      }
    },
    closeEditFieldSidebar() {
      this.showEditFieldSidebar = false
      this.selectedRepeaterChild = null
      logEditorStoreEvent('closeEditFieldSidebar', {
        ...getSidebarDebugState(this),
        caller: getEditorDebugCaller(),
      })
    },
    openAddFieldSidebar(field = null) {
      this.selectedRepeaterChild = null
      const previousState = getSidebarDebugState(this)
      if (field !== null) {
        this.setEditingField(field)
      } else {
        this.selectedFieldIndex = null
      }
      this.showAddFieldSidebar = true
      this.showEditFieldSidebar = false
      logEditorStoreEvent('openAddFieldSidebar', {
        fieldArgType: typeof field,
        fieldArg: typeof field === 'number' ? field : null,
        previousState,
        nextState: getSidebarDebugState(this),
        caller: getEditorDebugCaller(),
      })
    },
    // Formy MVP: the add-field sidebar is already open and the user clicked the
    // "+" toolbar button / hit Cmd+B again. Rather than a silent no-op, nudge
    // the panel (shake) and signal AddFormBlock to re-focus its search input.
    bounceAddFieldSidebar() {
      this.triggerSidebarBounce()
      this.addFieldSearchFocusNonce++
      logEditorStoreEvent('bounceAddFieldSidebar', {
        addFieldSearchFocusNonce: this.addFieldSearchFocusNonce,
        ...getSidebarDebugState(this),
      })
    },
    closeAddFieldSidebar() {
      this.selectedFieldIndex = null
      this.showAddFieldSidebar = false
      logEditorStoreEvent('closeAddFieldSidebar', {
        ...getSidebarDebugState(this),
        caller: getEditorDebugCaller(),
      })
    },
    closeAllSidebars() {
      this.selectedFieldIndex = null
      this.selectedRepeaterChild = null
      this.showEditFieldSidebar = false
      this.showAddFieldSidebar = false
      logEditorStoreEvent('closeAllSidebars', {
        ...getSidebarDebugState(this),
        caller: getEditorDebugCaller(),
      })
    },
    reset() {
      this.historySessionId += 1
      this.content = null
      this.selectedFieldIndex = null
      this.selectedRepeaterChild = null
      this.repeaterMoveHistory = null
      this.repeaterMoveSequence = 0
      this.draggingExistingFieldId = null
      this.draggingFieldSurface = null
      this.repeaterMoveNotice = null
      this.showEditFieldSidebar = false
      this.showAddFieldSidebar = false
      this.blockForm = null
      this.structureService = null
      this.lastSavedAt = null
      this.isSaving = false
      this.saveError = null
      this.planLimitCode = null
      this.publishInFlight = false
      // A turn in flight belongs to the form being torn down. Leaving the flag
      // set would lock the next form's editor with nothing on screen to explain
      // it and no turn left to release it.
      this.aiChatBusy = false
      this.pendingAiCompletionIds = []
      this.pendingAutoNumberNext = null
      this.aiAutoDecisions = []
      this.aiImportReport = null
      this.previewAnswers = {}
      this.clearHistory?.()
      logEditorStoreEvent('reset', {
        ...getSidebarDebugState(this),
        hasContent: !!this.content,
        caller: getEditorDebugCaller(),
      })
    },

    // Formy MVP (Phase 5): save-state helpers.
    markSaveStarted() {
      this.isSaving = true
      this.saveError = null
      this.planLimitCode = null
    },
    markSaveSucceeded() {
      this.isSaving = false
      this.saveError = null
      this.planLimitCode = null
      this.lastSavedAt = new Date()
    },
    markSaveFailed(message, { planLimitCode = null } = {}) {
      this.isSaving = false
      this.saveError = message || 'save_error'
      this.planLimitCode = this.saveError === 'plan_limit' ? planLimitCode : null
    },
    // A request that ended with nothing saved and no fault to show: a refused
    // publish, whose draft saves on the next autosave.
    markSaveSettled() {
      this.isSaving = false
      this.saveError = null
      this.planLimitCode = null
    },
    setPublishInFlight(value) {
      this.publishInFlight = !!value
    },

    /**
     * Update the editor preview mode. Accepts 'web' or 'pdf'; any other
     * value is ignored to keep the segmented control state strictly
     * disjoint with downstream conditional UI (e.g. the field-options
     * sidebar that hoists the PDF display section in PDF mode).
     */
    setPreviewMode(mode) {
      if (mode !== 'web' && mode !== 'pdf') return
      if (this.previewMode === mode) return
      this.previewMode = mode
    },

    /**
     * Mirror the אינטרנט preview's live answers so the PDF preview can draw
     * them. Called on every (debounced) change of the preview form manager's
     * display data, so it bails when nothing actually changed — the PDF
     * document is a computed over this state and rebuilding it on every
     * keystroke would paginate the whole form for nothing.
     */
    setPreviewAnswers(answers) {
      const next = (answers && typeof answers === 'object' && !Array.isArray(answers))
        ? answers
        : {}
      const current = this.previewAnswers || {}
      const nextKeys = Object.keys(next)
      if (nextKeys.length === Object.keys(current).length
        && nextKeys.every(key => shallowEqualAnswer(current[key], next[key]))) {
        return
      }
      this.previewAnswers = detachAnswers(next)
    },

    clearPreviewAnswers() {
      if (Object.keys(this.previewAnswers || {}).length === 0) return
      this.previewAnswers = {}
    },

    resetBlockForm() {
      this.blockForm = useForm({
        type: null,
        name: null,
      })
    },

    /**
     * Determine where to insert a new block based on current page index and selection.
     * Uses the FormStructureService if available.
     * @param {number|null} explicitIndex - Optional explicit index to insert at
     * @returns {number} The index where the block should be inserted relative to all properties
     */
    determineInsertIndex(explicitIndex, insertOnSamePage = false) {
      // If we have a structure service, use its method
      if (this.structureService) {
        return this.structureService.determineInsertIndex(
          this.selectedFieldIndex,
          this.formPageIndex,
          explicitIndex,
          insertOnSamePage
        )
      }
      
      // Fallback to old logic
      if (explicitIndex !== null && typeof explicitIndex === 'number') {
        return explicitIndex
      }

      if (this.selectedFieldIndex !== null && this.selectedFieldIndex >= 0) {
        return this.selectedFieldIndex + 1
      }
      
      // Default: end of properties array
      return this.content?.properties?.length || 0
    },

    prefillDefault(data) {
      if (!this.content?.properties) return data

      let baseName = data.name
      let counter = 1
      let uniqueName = data.name
      while (this.content.properties.some(prop => prop && prop.name === uniqueName)) {
        counter++
        uniqueName = `${baseName} ${counter}`
      }
      data.name = uniqueName
      
      if (data.type === "nf-text") {
        data.content = "<p>זהו שדה טקסט.</p>"
      } else if (data.type === "nf-page-break") {
        data.next_btn_text = null
        data.previous_btn_text = null
      } else if (data.type === "nf-code") {
        data.content =
          '<div class="text-blue-500 italic">זהו שדה קוד.</div>'
      } else if (data.type === "signature") {
        data.help = "ציירו את החתימה שלכם למעלה"
      }
      return data
    },

    registerBlockPreset(name, preset) {
      blockPresets.set(name, preset)
    },

    // The preset a palette entry adds, as `{ field, settingsGroup }`, or null.
    blockPreset(type) {
      return typeof type === 'string' ? blockPresets.get(type)?.() ?? null : null
    },

    canAddPlanBlock(block, workspace = null) {
      if (!useFeatureFlag('billing.enabled')) return true
      // A preset is gated as the field it adds, exactly like that field's switches.
      const gated = this.blockPreset(block)?.field ?? block
      const restriction = blockPlanRestriction(gated, this.content, workspace, useFeatureFlag('plans'))
      if (!restriction) return true
      openPlanLimitUpgrade(restriction)
      return false
    },

    addBlock(type, index = null, openSettings = true, workspace = null) {
      if (!this.content || !this.canAddPlanBlock(type, workspace)) return
      if (!this.blockForm) {
        this.resetBlockForm()
      }

      // "מספר רץ" adds the text field the numbering switch makes, already
      // switched on, and opens its settings at the numbering panel.
      const preset = this.blockPreset(type)
      if (preset) type = preset.field.type

      const originalBlockDefinition = blocksTypes[type]
      const effectiveType = originalBlockDefinition?.actual_input || type
      const effectiveBlockDefinition = blocksTypes[effectiveType]

      // Block adding custom code blocks unless allowed (custom domain or self-hosted with explicit enable)
      if (effectiveType === 'nf-code' && !this.isCustomCodeAllowed) {
        this.showCustomCodeDisabledAlert()
        return
      }

      if (originalBlockDefinition?.self_hosted !== undefined && !originalBlockDefinition.self_hosted && useFeatureFlag('self_hosted')) {
        useAlert().error((originalBlockDefinition?.title || '') + ' אינו זמין במצב אירוח עצמי. אנא השתמשו בגרסה המאוחסנת אצלנו.')
        return
      }
      if (originalBlockDefinition?.auth_required && !useIsAuthenticated().isAuthenticated.value) {
        useAlert().error('יש להתחבר כדי להוסיף את השדה הזה.')
        return
      }

      if (originalBlockDefinition?.max_count !== undefined) {
        const currentCount = this.content.properties.filter(prop => prop && prop.type === type).length
        if (currentCount >= originalBlockDefinition.max_count) {
          useAlert().error(`ניתן להוסיף עד ${originalBlockDefinition.max_count} שדות מסוג '${originalBlockDefinition.title}' בכל טופס.`)
          return
        }
        openSettings = true 
      }
      
      this.blockForm.type = effectiveType
      this.blockForm.name = preset?.field.name ?? originalBlockDefinition?.default_block_name ?? effectiveBlockDefinition?.default_block_name ?? 'שדה חדש'
      const newBlock = this.prefillDefault({ ...this.blockForm.data() })
      newBlock.id = generateUUID()
      newBlock.hidden = false
      newBlock.help_position = "below_input"

      // Apply effective block's default_values (base block defaults)
      if (effectiveBlockDefinition?.default_values) {
        Object.assign(newBlock, effectiveBlockDefinition.default_values)
      }

      // Apply original block's default_values to override effective block defaults when using actual_input
      // (e.g., password secret_input, toggle_switch use_toggle_switch)
      if (originalBlockDefinition?.actual_input && originalBlockDefinition?.default_values) {
        Object.assign(newBlock, originalBlockDefinition.default_values)
      }

      if (preset) {
        for (const [key, value] of Object.entries(preset.field)) {
          if (key !== 'type' && key !== 'name') newBlock[key] = value
        }
      }

      // Where payments run through the business's own Cardcom terminal the
      // tile adds a Cardcom block. It goes after everything else unless it was
      // dropped somewhere: the respondent pays once they have answered, and
      // the amount is worked out from those answers.
      const cardcomPayment = effectiveType === 'payment' && takesProviderPayments(workspace)
      if (cardcomPayment) {
        Object.assign(newBlock, cardcomBlockDefaults())
      }

      const insertIndex = cardcomPayment && index === null
        ? (this.content.properties?.length || 0)
        : this.determineInsertIndex(index)
      
      const newFields = clonedeep(this.content.properties || [])
      newFields.splice(insertIndex, 0, newBlock)
      // Use setProperties to ensure content update triggers computed service update
      this.setProperties(newFields)
      
      if (preset?.settingsGroup) this.settingsReveal = { fieldId: newBlock.id, group: preset.settingsGroup }
      if (openSettings) {
        this.openSettingsForField(insertIndex)
      }
      return newBlock
    },
    canApplyPlanProperties(properties, workspace = null, { allowFieldOverage = false } = {}) {
      if (!useFeatureFlag('billing.enabled')) return true
      const restriction = propertiesPlanRestriction(properties, this.content, workspace, useFeatureFlag('plans'), {
        ignoreFieldLimit: allowFieldOverage,
      })
      if (!restriction) return true
      openPlanLimitUpgrade(restriction)
      return false
    },

    addGeneratedFields(fields, workspace = null) {
      if (!this.content) return
      
      const insertIndex = this.determineInsertIndex(null, true)
      
      const newFields = clonedeep(this.content.properties || [])
      newFields.splice(insertIndex, 0, ...fields)
      if (!this.canApplyPlanProperties(newFields, workspace)) return false
      this.setProperties(newFields)
    },

    setAiChatBusy(value) {
      this.aiChatBusy = Boolean(value)
      logEditorStoreEvent('setAiChatBusy', { aiChatBusy: this.aiChatBusy })
    },

    setPendingAiCompletionIds(ids) {
      this.pendingAiCompletionIds = normalizeAiCompletionIds(ids)
    },

    setPendingAutoNumberNext(next) {
      this.pendingAutoNumberNext = isValidAutoNumber(next) ? next : null
    },

    setAiAutoDecisions(decisions) {
      this.aiAutoDecisions = Array.isArray(decisions) ? decisions : []
    },

    clearAiAutoDecisions() {
      this.aiAutoDecisions = []
    },

    /**
     * Keep only a report that names something missing: the editor tells the
     * author which pages to send again, and an empty one would say nothing.
     */
    setAiImportReport(report) {
      const missing = Array.isArray(report?.missing) ? report.missing : []
      const lines = Array.isArray(report?.lines)
        ? report.lines.filter(line => typeof line === 'string' && line.trim() !== '')
        : []
      this.aiImportReport = missing.length > 0 || lines.length > 0
        ? {
            pages_read: Number.isSafeInteger(report.pages_read) ? report.pages_read : null,
            pages_total: Number.isSafeInteger(report.pages_total) ? report.pages_total : null,
            lines,
          }
        : null
    },

    clearAiImportReport() {
      this.aiImportReport = null
    },

    trackAiCompletion(id) {
      this.pendingAiCompletionIds = normalizeAiCompletionIds([
        ...this.pendingAiCompletionIds,
        id,
      ])
    },

    clearPendingAiCompletionIds() {
      this.pendingAiCompletionIds = []
    },

    forgetAiCompletions(ids) {
      const completed = new Set(normalizeAiCompletionIds(ids))
      this.pendingAiCompletionIds = this.pendingAiCompletionIds.filter(id => !completed.has(id))
    },

    /**
     * Formy: swap the whole block list for the one an AI chat turn produced,
     * and hand back the list it replaced so the turn can be undone.
     *
     * The snapshot is returned rather than kept here because rollback is
     * per-message: the transcript shows several turns, each of which must be
     * able to restore the form to how it looked before *that* turn. A single
     * store-held snapshot could only ever undo the most recent one.
     *
     * Selection is dropped rather than remapped. `selectedFieldIndex` is a
     * position, and a turn that deleted or reordered blocks makes every
     * position stale — leaving it would open the settings panel on whichever
     * field happened to slide into that slot.
     *
     * `allowFieldOverage` lets a whole-file import land above the plan's
     * field cap. Every other plan restriction still applies.
     *
     * @returns {Array|null|false} the previous properties, or false when an upgrade is required
     */
    applyAiChatProperties(properties, workspace = null, { allowFieldOverage = false } = {}) {
      if (!this.content || !Array.isArray(properties)) return null
      if (!this.canApplyPlanProperties(properties, workspace, { allowFieldOverage })) return false

      const previous = clonedeep(this.content.properties || [])

      this.closeAllSidebars()
      this.setProperties(clonedeep(properties))

      logEditorStoreEvent('applyAiChatProperties', {
        previousCount: previous.length,
        nextCount: properties.length,
      })

      return previous
    },

    /**
     * Formy: capture everything an AI chat turn is allowed to change, so the
     * turn can be undone exactly.
     *
     * Richer than the block list `applyAiChatProperties` returns, because a
     * confirmed form-level action reaches past `properties`: switching the
     * filling experience also rewrites `presentation_style`, `size` and the
     * navigation settings. Undoing one by restoring blocks alone would leave
     * the form in a state it was never in — the old questions inside the new
     * mode.
     *
     * Whether the form is open — its visibility, closing date, closed message
     * and password — is captured only for the keys asked for: the turn that
     * sets them restores exactly those on undo, and nothing else of them.
     *
     * @param {object} [options]
     * @param {string[]} [options.lifecycleKeys] which of those to capture
     * @returns {?object} a snapshot for `restoreFormSnapshot`
     */
    captureFormSnapshot({ lifecycleKeys = [] } = {}) {
      if (!this.content) return null
      const lifecycle = lifecycleKeys.filter(key => AI_CHAT_LIFECYCLE_KEYS.includes(key))

      return {
        ...(lifecycle.length
          ? { lifecycle: Object.fromEntries(lifecycle.map(key => [key, clonedeep(this.content[key] ?? null)])) }
          : {}),
        properties: clonedeep(this.content.properties || []),
        // The assistant can rename the form, and an undo that restored the
        // questions but left the new name would be a half-undo.
        title: this.content.title ?? null,
        presentation_style: this.content.presentation_style ?? null,
        size: this.content.size ?? null,
        settings: clonedeep(this.content.settings ?? null),
        // The form-level settings the assistant can change. Captured whole
        // rather than by diff: undo has to be exact, and a patch tells you what
        // moved, not what it moved from.
        form_settings: captureChatSettings(this.content),
      }
    },

    /**
     * Put the form back exactly as `captureFormSnapshot` found it.
     *
     * Keys absent from the snapshot are deleted rather than left in place: a
     * switch to focused mode *adds* settings that did not exist before, and
     * restoring by assignment alone would strand them.
     */
    restoreFormSnapshot(snapshot) {
      if (!this.content || !snapshot || !Array.isArray(snapshot.properties)) return false

      this.closeAllSidebars()

      if (snapshot.title !== null && snapshot.title !== undefined) {
        this.content.title = snapshot.title
      }

      if (snapshot.presentation_style === null) {
        delete this.content.presentation_style
      } else {
        this.content.presentation_style = snapshot.presentation_style
      }

      if (snapshot.size === null) {
        delete this.content.size
      } else {
        this.content.size = snapshot.size
      }

      if (snapshot.settings === null) {
        delete this.content.settings
      } else {
        this.content.settings = clonedeep(snapshot.settings)
      }

      // Same rule as the keys above, applied to the whole AI-settable set: a
      // null in the snapshot means the form did not carry that key before the
      // turn, and leaving the assistant's value in place would make undo a
      // half-undo.
      if (snapshot.form_settings && typeof snapshot.form_settings === 'object') {
        for (const key of AI_CHAT_SETTING_PATHS) {
          if (!Object.hasOwn(snapshot.form_settings, key)) continue

          if (snapshot.form_settings[key] === null) {
            delete this.content[key]
          } else {
            this.content[key] = clonedeep(snapshot.form_settings[key])
          }
        }
      }

      if (snapshot.lifecycle && typeof snapshot.lifecycle === 'object') {
        for (const key of AI_CHAT_LIFECYCLE_KEYS) {
          if (Object.hasOwn(snapshot.lifecycle, key)) this.content[key] = clonedeep(snapshot.lifecycle[key])
        }
      }

      this.setProperties(clonedeep(snapshot.properties))

      logEditorStoreEvent('restoreFormSnapshot', {
        count: snapshot.properties.length,
        presentationStyle: snapshot.presentation_style,
      })

      return true
    },

    /**
     * Put back a block list captured before an AI turn.
     *
     * Deliberately not `undo()`: undo walks one debounced history step, and
     * between the turn landing and the user deciding to reject it they may have
     * typed, which would make the step boundary land somewhere other than the
     * edit they want gone. Restoring the captured list is exact regardless.
     */
    restoreProperties(properties) {
      if (!this.content || !Array.isArray(properties)) return false

      this.closeAllSidebars()
      this.setProperties(clonedeep(properties))

      logEditorStoreEvent('restoreProperties', { count: properties.length })

      return true
    },
    removeField(field) {
      this.internalRemoveField(field)
    },

    /**
     * Turn bot protection on or off.
     *
     * Bot protection is a form setting, but the editor presents it as a block
     * (see `~/lib/forms/bot-protection`), so it needs the same two guarantees
     * every block action has: the history step is its own, and removing it is
     * reversible from the message that says it went.
     *
     * The history is flushed first so the step boundary lands exactly here. The
     * debounce would otherwise fold this into whatever the author typed a second
     * ago, and the "בטל" button in the toast would take that with it.
     */
    setBotProtection(enabled) {
      if (!this.content) return false

      const next = Boolean(enabled)
      if (Boolean(this.content.use_captcha) === next) return false

      this.flushHistory?.()
      this.content.use_captcha = next

      // A form that has never had protection has no provider preference, and an
      // empty `captcha_provider` renders the settings tab's provider picker
      // blank while the widget silently falls back to reCAPTCHA.
      if (next && !this.content.captcha_provider) {
        this.content.captcha_provider = DEFAULT_CAPTCHA_PROVIDER
      }

      if (!next) {
        useAlert().success('לחצו Ctrl + Z כדי לבטל פעולה', 10000, {
          title: 'ההגנה מפני בוטים הוסרה',
          actions: [{
            label: 'בטל',
            icon: 'i-material-symbols-undo',
            onClick: () => {
              this.undo()
            },
          }],
        })
      }

      if (next) this.botProtectionRevealNonce++

      logEditorStoreEvent('setBotProtection', { enabled: next })

      return true
    },
    duplicateField(fieldOrIndex, workspace = null) {
      if (!this.content?.properties) return
      const index = this.objectToIndex(fieldOrIndex)
      if (index === -1) return
      if (!this.canAddPlanBlock(this.content.properties[index], workspace)) return
      const fields = clonedeep(this.content.properties)
      const source = fields[index]
      const cloned = clonedeep(source)
      cloned.id = generateUUID()
      // The copy validates its own answer, not the original's.
      if (cloned.validation) cloned.validation = retargetValidation(cloned.validation, source.id, cloned.id)
      if (cloned.type === 'repeater' && Array.isArray(cloned.repeater?.fields)) {
        for (const child of cloned.repeater.fields) {
          if (!child.show_when?.conditions) continue
          child.show_when.conditions = mapRepeaterConditionReferences(child.show_when.conditions, reference => (
            reference?.scope === 'item' && reference.repeater_id === source.id
              ? { ...reference, repeater_id: cloned.id }
              : reference
          ))
        }
      }
      if (cloned.name) cloned.name = `העתק של ${cloned.name}`
      fields.splice(index + 1, 0, cloned)
      this.setProperties(fields)
      this.openSettingsForField(index + 1)
    },
    internalRemoveField(field) {
      const index = this.objectToIndex(field)

      if (index !== -1 && this.content?.properties) {
        useAlert().success('לחצו Ctrl + Z כדי לבטל פעולה',10000,{
          title: 'השדה הוסר',
          actions: [{
            label: 'בטל',
            icon:"i-material-symbols-undo",
            onClick: () => {
              this.undo()
            }
          }]
        })
        const newProps = [...this.content.properties]
        newProps.splice(index, 1)
        this.setProperties(newProps)
      }
    },
    moveField(oldIndex, newIndex) {
      if (!this.content?.properties || oldIndex === newIndex) return
      
      const newFields = clonedeep(this.content.properties)
      if (oldIndex < 0 || oldIndex >= newFields.length) return
      
      const field = newFields.splice(oldIndex, 1)[0]
      
      const validNewIndex = Math.max(0, Math.min(newIndex, newFields.length))
      
      newFields.splice(validNewIndex, 0, field)
      this.setProperties(newFields)
    },

    openSettingsForRepeaterChild(repeaterId, fieldId) {
      const index = this.content?.properties?.findIndex(field => (
        field.id === repeaterId && field.type === 'repeater'
        && field.repeater?.fields?.some(child => child.id === fieldId)
      )) ?? -1
      if (index < 0) return false
      this.openSettingsForField(index)
      this.selectedRepeaterChild = { repeaterId, fieldId }
      this.repeaterChildFocusNonce++
      return true
    },

    beginExistingFieldDrag(fieldId, surface = 'list') {
      this.draggingExistingFieldId = this.content?.properties?.some(field => field.id === fieldId)
        ? fieldId
        : null
      this.draggingFieldSurface = this.draggingExistingFieldId ? surface : null
    },

    endExistingFieldDrag() {
      this.draggingExistingFieldId = null
      this.draggingFieldSurface = null
    },

    checkFieldMoveToRepeater(fieldId, repeaterId, options = {}) {
      if (this.aiChatBusy || this.publishInFlight || this.isSaving) {
        return { ok: false, blockers: [{ code: 'busy' }] }
      }
      return prepareFieldMoveToRepeater(this.content, fieldId, repeaterId, options)
    },

    captureFieldSelection() {
      return {
        fieldId: this.content?.properties?.[this.selectedFieldIndex]?.id ?? null,
        child: clonedeep(this.selectedRepeaterChild),
        edit: Boolean(this.showEditFieldSidebar),
        add: Boolean(this.showAddFieldSidebar),
      }
    },

    restoreFieldSelection(selection) {
      if (!selection) return
      const index = this.content?.properties?.findIndex(field => field.id === selection.fieldId) ?? -1
      this.selectedFieldIndex = index < 0 ? null : index
      this.showEditFieldSidebar = index >= 0 && selection.edit
      this.showAddFieldSidebar = selection.add
      this.selectedRepeaterChild = index >= 0 && selection.child
        && this.content.properties[index].repeater?.fields?.some(child => child.id === selection.child.fieldId)
        ? clonedeep(selection.child)
        : null
      this.repeaterChildFocusNonce++
      if (this.showEditFieldSidebar) this.structureService?.setPageForField?.(index)
    },

    moveFieldToRepeater(fieldId, repeaterId, options = {}) {
      const result = this.checkFieldMoveToRepeater(fieldId, repeaterId, options)
      if (!result.ok) return result

      this.flushHistory?.()
      const before = this.captureFieldSelection()
      // One properties assignment is the entire schema edit. Neither drag
      // surface is allowed to bind Sortable's intermediate remove/add arrays.
      this.setProperties(result.properties)
      this.openSettingsForRepeaterChild(repeaterId, fieldId)
      this.repeaterMoveHistory = {
        id: ++this.repeaterMoveSequence,
        before,
        after: this.captureFieldSelection(),
        fieldName: result.fieldName,
        repeaterName: result.repeaterName,
        fieldId,
        repeaterId,
        origin: options.origin ?? this.draggingFieldSurface ?? 'list',
      }
      this.repeaterMoveNotice = { ...this.repeaterMoveHistory, kind: 'moved' }
      this.flushHistory?.()
      return result
    },
    
    // Trigger sidebar bounce animation
    triggerSidebarBounce() {
      this.sidebarBounce = true
      logEditorStoreEvent('triggerSidebarBounce', {
        ...getSidebarDebugState(this),
      })
      // Reset after animation duration
      setTimeout(() => {
        this.sidebarBounce = false
        logEditorStoreEvent('triggerSidebarBounce:reset', {
          ...getSidebarDebugState(this),
        })
      }, 600)
    }
  },
  history: {
    // Undo/redo tracks content, plus a move transaction's selection checkpoint.
    // Ordinary selection changes must never create history entries.
    // Every other state key here is ephemeral UI / save-lifecycle state, and
    // snapshotting it caused two real bugs:
    //   1. `isSaving` (+ saveError/lastSavedAt/publishInFlight) got captured in
    //      history mid-save; a later undo restored `isSaving: true` with no save
    //      in flight to clear it, leaving the editor stuck on "שומרים..." forever.
    //   2. Toggling a sidebar / triggering a save registered as an undoable step,
    //      so `canUndo` was true even when the user hadn't edited the form.
    // Ignoring all non-content keys makes undo/redo operate purely on the form
    // structure, which is the only thing the user thinks of as "undoable".
    ignoreKeys: [
      'activeTab',
      'selectedFieldIndex',
      'selectedRepeaterChild',
      'repeaterChildFocusNonce',
      'repeaterMoveSequence',
      'draggingExistingFieldId',
      'draggingFieldSurface',
      'repeaterMoveNotice',
      'showEditFieldSidebar',
      'showAddFieldSidebar',
      'blockForm',
      'draggingNewBlock',
      'structureService',
      'sidebarBounce',
      'addFieldSearchFocusNonce',
      'botProtectionRevealNonce',
      'settingsReveal',
      'lastSavedAt',
      'isSaving',
      'saveError',
      'publishInFlight',
      'aiChatBusy',
      'previewMode',
      'previewAnswers',
    ],
    snapshot: state => ({
      sessionId: state.historySessionId,
      repeaterMove: state.repeaterMoveHistory,
      content: typeof state.content?.data === 'function'
        ? Object.fromEntries(Object.entries(state.content.data())
          .filter(([key]) => !['definition_revision', 'etag'].includes(key)))
        : null,
    }),
    restore: (store, snapshot) => {
      const currentForm = store.content
      const previousForm = snapshot?.content
      if (snapshot?.sessionId !== store.historySessionId
        || !currentForm
        || typeof currentForm.data !== 'function'
        || !previousForm) {
        return false
      }

      const currentId = currentForm.id ?? null
      const previousId = previousForm.id ?? null
      if (previousId !== null && (currentId === null || String(currentId) !== String(previousId))) {
        return false
      }

      const currentData = currentForm.data()
      const currentMove = store.repeaterMoveHistory
      const previousMove = snapshot.repeaterMove ?? null
      const crossedMove = (currentMove?.id ?? 0) !== (previousMove?.id ?? 0)
      const selection = crossedMove
        ? ((currentMove?.id ?? 0) > (previousMove?.id ?? 0) ? currentMove.before : previousMove.after)
        : null
      const isPersistencePromotion = previousId === null && currentId !== null
      const preservedKeys = isPersistencePromotion ? FORM_IDENTITY_KEYS : IMMUTABLE_HISTORY_KEYS
      const currentIdentity = Object.fromEntries(
        preservedKeys
          .filter(key => Object.hasOwn(currentData, key))
          .map(key => [key, clonedeep(currentData[key])]),
      )
      Object.keys(currentData)
        .filter(key => !preservedKeys.includes(key) && !Object.hasOwn(previousForm, key))
        .forEach(key => delete currentForm[key])
      const numberingFormats = currentId !== null ? liveNumberingFormats(currentData.properties) : new Map()
      Object.assign(currentForm, clonedeep(previousForm))
      Object.assign(currentForm, currentIdentity)
      keepNumberingFormats(currentForm.properties, numberingFormats)
      store.repeaterMoveHistory = clonedeep(previousMove)
      if (selection) {
        const isUndo = (currentMove?.id ?? 0) > (previousMove?.id ?? 0)
        store.restoreFieldSelection(selection)
        store.repeaterMoveNotice = {
          ...(isUndo ? currentMove : previousMove),
          kind: isUndo ? 'undone' : 'redone',
          focusPending: isUndo && !store.showEditFieldSidebar,
        }
      }
      return true
    },
  },
})
