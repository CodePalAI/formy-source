<template>
  <div data-testid="studio-generate-page">
    <StudioNoAccess v-if="forbidden" class="mt-4" />

    <template v-else>
      <!-- Once a template is chosen the page is about the form: title and template on one row. -->
      <header class="flex flex-col gap-3 md:flex-row md:justify-between" :class="selectedTemplate ? 'mb-3 md:items-center' : 'mb-5 md:items-start'">
        <div class="min-w-0">
          <h1 class="text-2xl font-semibold leading-tight text-ink-900">{{ t('studio.generate.title') }}</h1>
          <p v-if="!selectedTemplate" class="mt-1.5 max-w-2xl text-sm leading-6 text-ink-600">{{ t('studio.generate.subtitle') }}</p>
        </div>

        <div v-if="selectedTemplate" class="flex shrink-0 flex-wrap items-center gap-2 rounded-2xl bg-white p-1.5 ring-1 ring-ink-200" data-testid="studio-generate-selected-template">
          <span class="inline-flex min-w-0 items-center gap-2 px-2 text-sm text-ink-700">
            <UIcon name="i-heroicons-document-check" class="h-4 w-4 shrink-0 text-brand-600" aria-hidden="true" />
            <span class="max-w-56 truncate" dir="auto" :title="selectedTemplate.name">{{ selectedTemplate.name }}</span>
          </span>
          <UButton
            color="neutral"
            variant="ghost"
            size="sm"
            icon="i-heroicons-arrows-right-left"
            :label="t('studio.generate.change_template')"
            :disabled="turnPending || saveState === 'saving'"
            data-testid="studio-generate-change-template"
            @click="askClearSelection"
          />
        </div>
      </header>

      <GenerateTemplatePicker
        v-if="!selectedTemplate"
        ref="picker"
        :templates="templates"
        :loading="templatesQuery.isLoading.value"
        :fetching="templatesQuery.isFetching.value"
        :error="templatesQuery.isError.value"
        :selected-id="selectedTemplate?.id ?? null"
        :can-write="canWrite"
        :manage="templateActions"
        @select="selectTemplate"
        @retry="templatesQuery.refetch()"
      />

      <!-- From a laptop's width the two panes fill the window: the conversation's
           box and its latest reply stay in view, and the pages scroll in theirs.
           The conversation keeps a narrow column; the form, the stage, takes the rest.
           On a phone, which only looks, the form comes first once there is one. -->
      <div
        v-else
        ref="workspaceEl"
        class="grid grid-cols-1 gap-5 lg:grid-cols-[clamp(17rem,30%,22rem)_minmax(0,1fr)]"
        :style="workspaceHeight ? { height: `${workspaceHeight}px` } : undefined"
        data-testid="studio-generate-workspace"
      >
        <GenerateChat
          ref="chat"
          :messages="messages"
          :pending="turnPending"
          :started-at="turnStartedAt"
          :error="turnError"
          :error-action="turnAction"
          :follow-up="Boolean(generated.id)"
          @send="sendTurn"
          @retry="retryTurn"
          @cancel="cancelTurn"
        />
        <GeneratePreview
          ref="preview"
          :class="{ 'max-lg:order-first': generated.pages.length > 0 }"
          :pages="generated.pages"
          :spec="generated.spec"
          :generated-id="generated.id"
          :docx-url="generated.docxUrl"
          :pdf-url="generated.pdfUrl"
          :generating="turnPending"
          :started-at="turnStartedAt"
          :save-state="saveState"
          :saved-document="savedDocument"
          :save-error="saveError"
          :render-error="generated.error"
          :can-rerender="canRerender"
          :changes="lastChanges"
          :marks="lastMarks"
          :template-page="templatePreview?.page ?? null"
          :template-region="templatePreview?.region ?? null"
          :template-parts="templatePreview?.parts ?? []"
          @download-docx="download('docx')"
          @download-pdf="download('pdf')"
          @save="saveGenerated"
          @rerender="rerender"
          @cancel="cancelTurn"
        />
      </div>
    </template>

    <!-- A form written and not saved goes with the template: said before it goes -->
    <UModal
      v-model:open="switchOpen"
      :title="t('studio.generate.switch_title')"
      :description="t('studio.generate.switch_body')"
      :content="{ dir: direction }"
      :ui="{ title: 'text-lg font-semibold text-ink-900', description: 'text-sm leading-6 text-ink-700' }"
      @after:leave="returnFocusSwitchOpen"
    >
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton color="neutral" variant="ghost" :label="t('common.cancel')" data-testid="studio-generate-switch-keep" @click="switchOpen = false" />
          <UButton color="primary" icon="i-heroicons-arrows-right-left" :label="t('studio.generate.change_template')" data-testid="studio-generate-switch-confirm" @click="confirmClearSelection" />
        </div>
      </template>
    </UModal>
  </div>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useQueryClient } from '@tanstack/vue-query'
import StudioNoAccess from '~/components/studio/StudioNoAccess.vue'
import GenerateTemplatePicker from '~/components/studio/generate/GenerateTemplatePicker.vue'
import GenerateChat from '~/components/studio/generate/GenerateChat.vue'
import GeneratePreview from '~/components/studio/generate/GeneratePreview.vue'
import { studioApi } from '~/api/studio'
import { useStudioGate } from '~/composables/studio/useStudioGate'
import { useStudioTemplate, useStudioTemplates } from '~/composables/studio/useStudioTemplates'
import { contentRegionOf, regionNeeded } from '~/lib/studio/templates'
import { openDownload } from '~/composables/studio/useStudioDocuments'
import { readableServerMessage } from '~/lib/server-message'
import { invalidateEnterpriseUsage } from '~/lib/enterprise/usage-query'
import { asksBeforeSwitch, changedSectionMarks, generateConflict, hasRevision, specChanges, waitWhileGenerating } from '~/lib/studio/generate'
import { useReturnFocus } from '~/composables/studio/useReturnFocus'

definePageMeta({
  middleware: ['auth'],
  layout: 'dashboard',
})

const { t, locale } = useI18n()
const { direction } = useAppDirection()
const route = useRoute()
const router = useRouter()
const { workspaceId, canWrite } = useStudioGate()
const queryClient = useQueryClient()

const selectedTemplate = ref(null)
const messages = ref([])
const turnPending = ref(false)
/** When the turn being waited for began, for the honest wait's elapsed time. */
const turnStartedAt = ref(null)
const turnError = ref('')
/** A whole form chosen with no place marked: the way to its page, to mark one. */
const turnAction = ref(null)
/** What the last follow-up changed in the form, against the last form that rendered. */
const lastChanges = ref(null)
/** Where on its pages the last follow-up's sections are, to frame them there (see `changedSectionMarks`). */
const lastMarks = ref([])
const forbidden = ref(false)
const saveState = ref('idle')
const saveError = ref('')
const savedDocument = ref(null)

const generated = reactive({
  id: null,
  spec: null,
  /** The spec of the pages on screen; a turn that did not render leaves it. */
  renderedSpec: null,
  pages: [],
  docxUrl: null,
  pdfUrl: null,
  error: '',
  /** The server's revision of the form, when it keeps one. */
  revision: null,
})

const {
  query: templatesQuery,
  templates,
  rename: renameTemplate,
  setDefault: setDefaultTemplate,
  duplicate: duplicateTemplate,
  replaceFile: replaceTemplateFile,
  remove: removeTemplate,
} = useStudioTemplates(workspaceId)

const templateActions = {
  rename: renameTemplate,
  setDefault: setDefaultTemplate,
  duplicate: duplicateTemplate,
  replaceFile: replaceTemplateFile,
  remove: removeTemplate,
}

const templateStatus = computed(() => Number(templatesQuery.error.value?.status ?? templatesQuery.error.value?.statusCode ?? 0))

watch(templateStatus, (status) => {
  if (status === 403) forbidden.value = true
})

/**
 * The chosen template's own page, and where it writes the form: shown before
 * the first form, so the wait starts on the template itself. Only a template
 * that knows where its content goes (a Word file) has the frame.
 */
const { template: selectedDetail } = useStudioTemplate(workspaceId, () => selectedTemplate.value?.id ?? null)
const templatePreview = computed(() => {
  const detail = selectedDetail.value
  if (!detail || detail.id !== selectedTemplate.value?.id) return null
  const page = detail.pages[0] ?? null
  const region = contentRegionOf(detail)
  return page && region ? { page, region, parts: detail.parts } : null
})

/**
 * Arriving from a template's page (`?template=`), that template is already
 * chosen once the list has it, ready.
 */
watch([templates, () => route.query.template], ([list, wanted]) => {
  if (!wanted || selectedTemplate.value) return
  const match = list.find(template => template.id === String(wanted) && template.status === 'ready')
  if (match) selectTemplate(match)
}, { immediate: true })

useChildBreadcrumbs(() => [{ label: t('studio.generate.title') }])
useOpnSeoMeta({ title: () => `${t('studio.generate.title')} · ${t('studio.title')}` })

const chat = ref(null)
const picker = ref(null)
const preview = ref(null)

/** A template chosen: focus goes to the message box, where the form begins. */
function selectTemplate(template) {
  selectedTemplate.value = template
  nextTick(() => chat.value?.focusComposer?.())
}

/** Back to the templates: focus goes to the first of them. */
/** «החלפת תבנית» starts a new form: a written one not yet in the library is asked about first. */
const switchOpen = ref(false)
const returnFocusSwitchOpen = useReturnFocus(() => switchOpen.value)
function askClearSelection() {
  if (asksBeforeSwitch(generated.id, saveState.value)) {
    switchOpen.value = true
    return
  }
  clearSelection()
}

function confirmClearSelection() {
  switchOpen.value = false
  clearSelection()
}

function clearSelection() {
  selectedTemplate.value = null
  resetGeneration()
  if (route.query.template) router.replace({ query: { ...route.query, template: undefined } })
  nextTick(() => picker.value?.focusFirst?.())
}

function makeId(prefix) {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

/** A message's own id, sent with it every time: the server applies a message once, however often it arrives. */
function makeTurnId() {
  return globalThis.crypto?.randomUUID?.() ?? makeId('turn')
}

function messageById(id) {
  return messages.value.find(item => item.id === id) ?? null
}

/**
 * Whether the server keeps a revision of the form. A message sent again is then
 * answered from what it already did, one written against an older form is
 * refused, and a layout can be tried again alone. An older server keeps none:
 * there a follow-up is never sent twice, and only the first form's layout is
 * tried again, as a fresh start.
 */
const resendSafe = computed(() => generated.revision !== null)

/** The layout of the form can be tried again without applying a request twice. */
const canRerender = computed(() => resendSafe.value || !generated.renderedSpec)

/** The conversation as the API reads it: a message that did not go through is left out. */
function apiMessages() {
  return messages.value
    .filter(message => message.status !== 'failed')
    .map(message => ({ role: message.role, content: message.content }))
}

function sendTurn(content) {
  if (!selectedTemplate.value || turnPending.value) return
  const id = makeId('user')
  messages.value = [...messages.value, {
    id,
    role: 'user',
    content,
    status: 'sending',
    turnId: makeTurnId(),
    // A follow-up names the form it was written against.
    followUp: Boolean(generated.id),
    baseRevision: generated.revision,
  }]
  submitTurn(id)
}

/**
 * "ניסיון נוסף" on a message that did not go through: the same message, under
 * the same turn id, now the latest in the conversation.
 */
function retryTurn(messageId) {
  if (turnPending.value) return
  const message = messageById(messageId)
  if (!message || message.retryable === false) return
  messages.value = [...messages.value.filter(item => item.id !== messageId), { ...message, status: 'sending' }]
  submitTurn(messageId)
}

/** The last request was understood but not laid out: its pages again, nothing asked anew. */
function rerender() {
  if (turnPending.value || !generated.error || !canRerender.value) return
  if (resendSafe.value && generated.id) {
    submitRender()
    return
  }
  // An older server, and no form laid out yet: the first message, as a fresh start.
  const first = messages.value.find(item => item.role === 'user')
  if (first) submitTurn(first.id, { fresh: true })
}

let controller = null

/** "ביטול": the wait is given up; where the server keeps revisions, the message can go again safely. */
function cancelTurn() {
  controller?.abort()
}

/** One wait at a time, whatever it waits for: a turn, a layout, or a turn running elsewhere. */
function beginWait() {
  turnPending.value = true
  turnStartedAt.value = Date.now()
  turnError.value = ''
  turnAction.value = null
  controller = new AbortController()
  return controller.signal
}

/** The wait ends, unless a newer one took its place. */
function endWait(signal) {
  if (controller?.signal !== signal) return
  turnPending.value = false
  turnStartedAt.value = null
  controller = null
  // The message box, read-only while waiting, keeps the turn, without
  // pulling a phone away from the new form it is brought to.
  nextTick(() => chat.value?.focusComposer?.({ preventScroll: true }))
  revealPreview()
}

function turnPayload(message, { fresh = false } = {}) {
  const followUp = Boolean(generated.id) && !fresh
  return {
    template_id: selectedTemplate.value.id,
    messages: fresh ? [{ role: 'user', content: message.content }] : apiMessages(),
    generated_form_id: followUp ? generated.id : undefined,
    turn_id: fresh ? makeTurnId() : message.turnId,
    base_revision: followUp ? (message.baseRevision ?? generated.revision ?? undefined) : undefined,
  }
}

/**
 * A message to the studio. Refused because a turn is still running on the
 * form, it waits for that one under the same wait (and the same "ביטול"), then
 * goes again: the answer is then its own, replayed, or word that the form
 * moved on.
 */
function requestTurn(payload, signal) {
  const send = () => studioApi.generate.turn(workspaceId.value, payload, { signal })
  return send().catch((cause) => {
    const conflict = generateConflict(cause)
    const formId = conflict?.state?.generated_form_id ?? generated.id
    if (conflict?.kind !== 'in_progress' || !formId) throw cause
    return waitWhileGenerating(options => studioApi.generate.show(workspaceId.value, formId, options), { signal })
      .then(send)
  })
    // Charged, refunded or refused: an organisation's meter moved either way.
    .finally(invalidateEnterpriseUsage)
}

function submitTurn(messageId, { fresh = false } = {}) {
  const message = messageById(messageId)
  if (!message) return
  const signal = beginWait()

  requestTurn(turnPayload(message, { fresh }), signal)
    .then((response) => {
      const sent = messageById(messageId)
      if (sent) sent.status = 'sent'
      const rendered = applyTurnResponse(response)
      const reply = response?.reply_he ?? ''
      const waiting = messages.value.find(item => item.notRendered)
      if (fresh && waiting) {
        // The first form, started afresh: its reply stops waiting for pages.
        waiting.notRendered = !rendered
        if (reply) waiting.content = reply
      }
      else if (reply) {
        messages.value = [
          // A form laid out now carries every earlier change too.
          ...messages.value.map(item => (rendered && item.notRendered ? { ...item, notRendered: false } : item)),
          { id: makeId('assistant'), role: 'assistant', content: reply, status: 'sent', notRendered: !rendered },
        ]
      }
      saveState.value = savedDocument.value ? saveState.value : 'idle'
      saveError.value = ''
    })
    .catch((cause) => {
      if (isForbidden(cause)) {
        forbidden.value = true
        return
      }
      const conflict = generateConflict(cause)
      if (conflict?.kind === 'stale') {
        showStale(messageId, conflict.state)
        return
      }
      const failed = messageById(messageId)
      if (failed) {
        failed.status = 'failed'
        // Stopped by the person («ביטול»): not a failure, and its bubble says so calmly
        failed.stopped = signal.aborted
        // An older server cannot tell a message sent twice: a follow-up is not sent again.
        failed.retryable = !failed.followUp || resendSafe.value
      }
      const needed = regionNeeded(cause)
      if (needed && selectedTemplate.value) {
        turnError.value = needed.message || t('studio.generate.region_needed')
        turnAction.value = { label: t('studio.generate.region_needed_action'), to: { name: 'studio-templates-id', params: { id: selectedTemplate.value.id }, query: { mark: '1' } } }
        return
      }
      turnError.value = turnErrorText(cause, signal.aborted, { kept: failed?.retryable === false })
    })
    .finally(() => endWait(signal))
}

/**
 * The form moved on while this message was on its way (one stopped earlier
 * still finished), so nothing was applied. The form is shown as it stands,
 * with the reply that brought it there, and this message can go again on top.
 */
function showStale(messageId, state) {
  const rendered = applyTurnResponse(state)
  const index = messages.value.findIndex(item => item.id === messageId)
  const before = index < 0 ? messages.value : messages.value.slice(0, index)
  const after = index < 0 ? [] : messages.value.slice(index)
  // The message stopped just before this one went through after all, when it
  // is the only one that could have; with two or more, none is guessed at.
  const stopped = []
  for (let at = before.length - 1; at >= 0 && before[at].role === 'user' && before[at].status === 'failed'; at -= 1) stopped.push(before[at])
  if (stopped.length === 1) stopped[0].status = 'sent'
  const reply = state?.reply_he ?? ''
  const shown = before.findLast(item => item.role === 'assistant')
  const added = reply && shown?.content !== reply
    ? [{ id: makeId('assistant'), role: 'assistant', content: reply, status: 'sent', notRendered: !rendered }]
    : []
  messages.value = [...before, ...added, ...after]
  const refused = messageById(messageId)
  if (refused) {
    refused.status = 'failed'
    refused.retryable = true
    refused.baseRevision = generated.revision
  }
  turnError.value = t('studio.generate.turn_stale')
}

/** A form laid out now carries every change: no reply waits for its pages any more. */
function markLaidOut() {
  messages.value = messages.value.map(item => (item.notRendered ? { ...item, notRendered: false } : item))
}

/**
 * The stored form laid out again. Refused because a turn on the form still
 * runs, it waits for that turn: the form as it then stands is the answer, laid
 * out by that turn or saying why not.
 */
function requestRender(signal) {
  const formId = generated.id
  const render = () => studioApi.generate.render(workspaceId.value, formId, { base_revision: generated.revision ?? undefined }, { signal })
  return render().catch((cause) => {
    if (generateConflict(cause)?.kind !== 'in_progress') throw cause
    return waitWhileGenerating(options => studioApi.generate.show(workspaceId.value, formId, options), { signal })
  })
}

/** "ניסיון נוסף" where the server keeps revisions: the stored form laid out again, no request repeated. */
function submitRender() {
  const signal = beginWait()

  requestRender(signal)
    .then((response) => {
      if (applyTurnResponse(response)) markLaidOut()
    })
    .catch((cause) => {
      if (isForbidden(cause)) {
        forbidden.value = true
        return
      }
      const conflict = generateConflict(cause)
      if (conflict?.kind === 'stale') {
        if (applyTurnResponse(conflict.state)) markLaidOut()
        turnError.value = t('studio.generate.form_moved_on')
        return
      }
      const last = messages.value.findLast(item => item.role === 'user')
      if (Number(cause?.status ?? cause?.statusCode ?? 0) === 422 && last && !signal.aborted) {
        // Nothing to lay out yet: the message itself goes again, under its own turn id.
        endWait(signal)
        submitTurn(last.id)
        return
      }
      turnError.value = turnErrorText(cause, signal.aborted)
    })
    .finally(() => endWait(signal))
}

/**
 * What a failed turn says, in our own words: a busy service, a timeout or a
 * dropped connection is a passing load, and the request is not lost; a
 * cancelled one was the person's choice. Where a follow-up cannot be sent
 * again (`kept`), it says the change may still arrive. Only a refusal the API
 * explains (a request it cannot take) is shown as the API says it.
 */
function turnErrorText(cause, cancelled, { kept = false } = {}) {
  if (cancelled) return t(kept ? 'studio.generate.turn_cancelled_kept' : 'studio.generate.turn_cancelled')
  const status = Number(cause?.status ?? cause?.statusCode ?? cause?.response?.status ?? 0)
  // Not available on this server yet (503 with its own words, e.g. a Word template before its engine): said as is.
  if (status === 503) {
    const said = readableServerMessage(cause, { locale: locale.value })
    if (said) return said
  }
  // A refusal left over from a turn still running elsewhere (409) is a passing load too.
  if (!status || status === 408 || status === 409 || status === 429 || status >= 500) return t(kept ? 'studio.generate.turn_busy_kept' : 'studio.generate.turn_busy')
  return readableServerMessage(cause, { locale: locale.value }) || t('studio.generate.turn_error')
}

/**
 * A turn can be understood but not rendered (the engine was busy): the answer
 * then carries the new spec but no files. The last form that did render stays
 * on screen, with the reason beside it and, where it is safe, a way to lay it
 * out again, rather than a blank page. Returns whether new pages arrived.
 */
function applyTurnResponse(response = {}) {
  generated.id = response.generated_form_id ?? generated.id
  generated.spec = response.spec ?? generated.spec
  if (hasRevision(response)) generated.revision = response.revision

  if (response.status === 'failed') {
    // Our own words: with no earlier form there is nothing to keep showing; with no
    // safe way to lay it out again, the next request does.
    generated.error = !generated.pages.length
      ? t('studio.generate.render_failed_first')
      : t(canRerender.value ? 'studio.generate.render_failed' : 'studio.generate.render_failed_next')
    return false
  }

  // A follow-up names what it changed against the form last on screen; the first has nothing to compare with.
  lastChanges.value = generated.renderedSpec ? specChanges(generated.renderedSpec, response.spec) : null
  // ...and frames them on the pages, where the engine says it drew those sections in this same answer
  lastMarks.value = changedSectionMarks(generated.renderedSpec, response.spec, response.sections, response.pages)

  generated.error = ''
  generated.renderedSpec = response.spec ?? generated.spec
  generated.pages = Array.isArray(response.pages) ? response.pages : []
  generated.docxUrl = response.docx_url ?? null
  generated.pdfUrl = response.pdf_url ?? null
  return true
}

/** On a phone the form comes first; after a turn it comes into view. */
function revealPreview() {
  if (typeof window === 'undefined' || window.innerWidth >= 1024 || !generated.pages.length) return
  nextTick(() => preview.value?.$el?.scrollIntoView?.({ block: 'start', behavior: 'smooth' }))
}

function download(kind) {
  if (kind === 'docx') {
    openDownload(generated.docxUrl, filename('docx'))
    return
  }
  openDownload(generated.pdfUrl, filename('pdf'))
}

function filename(extension) {
  const base = String(generated.renderedSpec?.form_code || generated.renderedSpec?.title || t('studio.generate.generated_filename'))
    .replace(/[\\/:*?"<>|]+/g, '-')
    .replace(/\s+/g, '-')
  return `${base}.${extension}`
}

function saveGenerated() {
  if (!workspaceId.value || !generated.id || generated.error || saveState.value === 'saving' || saveState.value === 'saved') return
  saveState.value = 'saving'
  saveError.value = ''

  studioApi.generate.save(workspaceId.value, generated.id)
    .then((response) => {
      savedDocument.value = response?.document ?? null
      saveState.value = 'saved'
      queryClient.invalidateQueries({ queryKey: ['studio', workspaceId.value, 'documents'] })
    })
    .catch((cause) => {
      if (isForbidden(cause)) {
        forbidden.value = true
        return
      }
      saveState.value = 'error'
      // Not ready yet (409: a turn stopped with "ביטול" may still be running) is a moment's wait, in our words.
      const notReady = Number(cause?.status ?? cause?.statusCode ?? 0) === 409
      saveError.value = (!notReady && readableServerMessage(cause, { locale: locale.value })) || t('studio.generate.save_error')
    })
}

// --- The workspace fills the window from a laptop's width ---------------------------

const workspaceEl = ref(null)
const workspaceHeight = ref(null)
const WORKSPACE_MIN = 480
// The dashboard's own padding below the page, so the window itself never scrolls.
const WORKSPACE_GAP_BELOW = 40

function measureWorkspace() {
  const el = workspaceEl.value
  if (!el || window.innerWidth < 1024) {
    workspaceHeight.value = null
    return
  }
  const top = el.getBoundingClientRect().top + window.scrollY
  workspaceHeight.value = Math.max(WORKSPACE_MIN, Math.floor(window.innerHeight - top - WORKSPACE_GAP_BELOW))
}

onMounted(() => window.addEventListener('resize', measureWorkspace))
onBeforeUnmount(() => {
  window.removeEventListener('resize', measureWorkspace)
  controller?.abort()
})
watch(selectedTemplate, () => nextTick(measureWorkspace))

function isForbidden(cause) {
  return Number(cause?.status ?? cause?.statusCode ?? 0) === 403
}

function resetGeneration() {
  controller?.abort()
  messages.value = []
  turnPending.value = false
  turnStartedAt.value = null
  turnError.value = ''
  turnAction.value = null
  lastChanges.value = null
  lastMarks.value = []
  saveState.value = 'idle'
  saveError.value = ''
  savedDocument.value = null
  generated.id = null
  generated.spec = null
  generated.renderedSpec = null
  generated.pages = []
  generated.docxUrl = null
  generated.pdfUrl = null
  generated.error = ''
  generated.revision = null
}
</script>
