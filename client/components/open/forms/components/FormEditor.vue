<template>
  <div
    v-if="form"
    id="form-editor"
    :dir="direction"
    class="relative flex min-h-0 w-full flex-1 flex-col overflow-hidden bg-surface-muted"
    key="form"
  >
      <!-- Loading overlay -->
      <div
        v-if="showBlockingOverlay"
        class="absolute inset-0 z-50 flex items-center justify-center bg-white/65 px-4 backdrop-blur-[2px]"
      >
        <div class="flex items-center gap-2 rounded-xl border border-ink-200 bg-white/95 px-4 py-2 shadow-lg shadow-ink-900/10 ring-1 ring-black/5">
          <loader class="h-5 w-5 text-brand-500" />
          <span class="text-sm font-medium text-ink-700">{{ t('editor.save.saving') }}</span>
        </div>
      </div>

      <!--
        AI assistant lock. Separate from the save overlay because it covers the
        editing surface only: the assistant's own modal renders above this and
        has to stay usable (the author needs its stop button). An AI turn is
        computed against the form as it was when the message was sent, so an
        edit made while it thinks would be thrown away the moment the new block
        list lands — the lock is what makes "it changed something I was in the
        middle of typing" impossible rather than merely unlikely.

        It says so, rather than silently swallowing clicks: a surface that stops
        responding with no explanation reads as a bug, and the author's next
        move is to reload the page and lose the turn they just paid for.
      -->
      <div
        v-if="aiChatBusy"
        class="absolute inset-0 z-40 flex items-start justify-center bg-white/50 pt-24 backdrop-blur-[1px]"
        data-testid="ai-chat-editor-lock"
      >
        <p
          class="flex items-center gap-2 rounded-full border border-brand-200 bg-white/95 px-3.5 py-1.5 text-sm font-medium text-brand-800 shadow-sm"
          role="status"
        >
          <UIcon name="i-heroicons-sparkles" class="h-4 w-4 shrink-0" aria-hidden="true" />
          {{ t('editor.ai_chat.editor_locked') }}
        </p>
      </div>

      <FormEditorNavbar
        ref="formEditorNavbarRef"
        @start-tour="replayTour"
        :back-button="backButton"
        :back-tooltip="backTooltip"
        :update-form-loading="form.busy"
        :save-button-class="saveButtonClass"
        :show-ai-assistant="showAiAssistant"
        :is-guest="isGuest"
        :has-logic="hasLogic"
        @go-back="goBack"
        @save-form="manualSave"
        @primary-cta="onPrimaryCta"
        @open-ai-chat="openAiChat"
        @open-logic-overview="showLogicOverview = true"
      >
        <template #before-save>
          <slot name="before-save" />
        </template>
      </FormEditorNavbar>

      <FormLogicOverview
        v-model:open="showLogicOverview"
        :form="form"
        @jump-to-field="jumpToLogicField"
      />

      <!--
        Mobile workspace switcher. On phones this is the ONLY tab strip: it
        merges the old two stacked segmented controls (editor|preview above,
        build|design inside the pane) into a single three-way control, which
        reclaims ~60px of vertical space and removes the duplicated navigation.
        It sits outside the editor pane so it stays reachable while the pane
        itself is hidden in preview mode.
      -->
      <div
        v-if="isMobileViewport"
        class="shrink-0 border-b border-ink-100 bg-white px-3 py-1.5 md:hidden"
      >
        <SegmentedControl
          v-model="workspaceTab"
          :options="workspaceTabOptions"
          :aria-label="t('editor.tabs.aria_label')"
          size="touch"
          full-width
        />
      </div>

      <!--
        Editor notices do NOT go here. This column is a flex stack, so a row
        between the navbar and the workspace takes height from the editing pane,
        the preview and the field rail — and these notices settle after the
        editor has painted, so one appearing here shoves the whole creator
        downwards under the author's cursor. Anything the author should read on
        arrival registers with `useEditorEntryNotices()` and is shown by
        `FormEditorEntryNotices` below, which is mounted outside this column.
      -->

      <FormEditorErrorHandler>
        <div
          class="relative flex w-full grow min-h-0 overflow-hidden border-t border-ink-100 bg-surface-sunken"
          :class="isMobileViewport ? 'flex-col' : ''"
        >
          <div 
            ref="elementRef"
            id="editor-field-pane"
            class="relative min-h-0 flex flex-col bg-white"
            :class="editorPaneClasses"
            :style="editorPaneStyles"
          >
            <ResizeHandle
              :show="!isMobileViewport && isResizable"
              :is-rtl="isRtl"
              :value-now="Number(editorPaneWidth)"
              :value-max="maxEditorPaneWidth"
              :label="`${t('editor.resize.aria_label')}: ${t('editor.form_field.list_aria_label')}`"
              controls="editor-field-pane"
              direction="left"
              @start-resize="startResize"
              @resize="resizeEditorPaneBy"
              @reset="resetEditorPaneWidth"
              @set-width="setEditorPaneWidth"
              class="z-20"
            />

            <!--
              Formy MVP: editor mode toggle (build / design) at the top of the
              editor pane. Desktop only — on mobile the shell-level three-way
              control above owns this, so rendering it here too would duplicate
              the navigation and cost another 60px row.
            -->
            <div
              v-if="!isMobileViewport"
              class="shrink-0 border-b border-ink-100 bg-white px-3 h-[60px] flex items-center"
            >
              <div class="flex items-center gap-2 w-full">
                <SegmentedControl
                  :model-value="activeTab"
                  :options="editorTabOptions"
                  :aria-label="t('editor.tabs.aria_label')"
                  size="sm"
                  full-width
                  class="min-w-0 grow"
                  @update:model-value="setActiveTab"
                />

                <UTooltip
                  :text="t('editor.field_panel.add_field')"
                  :kbds="['meta', 'B']"
                  arrow
                >
                  <button
                    type="button"
                    :aria-label="t('editor.field_panel.add_field')"
                    class="editor-add-button inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-white focus-visible:outline-none"
                    @click="openAddFieldSidebar"
                  >
                    <Icon
                      name="heroicons:plus-20-solid"
                      class="h-5 w-5"
                    />
                  </button>
                </UTooltip>
              </div>
            </div>

            <OverlayScrollbarsComponent
              defer
              class="flex-1 min-h-0 overflow-y-auto"
            >
              <VForm
                class="h-full"
                size="sm"
                @submit.prevent=""
              >
                <Transition name="editor-tab-panel" mode="out-in">
                  <div
                    v-if="activeTab === 'build'"
                    key="build"
                    class="h-full"
                  >
                    <FormFieldsEditor />
                  </div>
                  <div
                    v-else
                    key="design"
                    class="h-full"
                  >
                    <FormCustomization />
                  </div>
                </Transition>
              </VForm>
            </OverlayScrollbarsComponent>
          </div>

          <FormEditorPreview :show-on-mobile="isMobileViewport && mobileWorkspaceTab === 'preview'" />

          <FormEditorSidebar v-if="hasLoadedInspector" />

          <!--
            Idle rail. When nothing is selected this used to be 315px of "no
            field selected" — a permanent, purely negative panel. It now does
            work instead of describing itself, and it does the work of whichever
            tab the author is actually in: a palette of the most-used field
            types while they are building, a gallery of one-click looks while
            they are styling. It used to offer field tiles in both, which meant
            a third of the screen was advertising "add a phone number" to
            someone who had come to change the accent colour.
          -->
          <aside
            v-if="!isInspectorOpen"
            class="hidden w-[315px] shrink-0 flex-col border-s border-ink-100 bg-white xl:flex"
            :aria-label="activeTab === 'design' ? t('editor.design_presets.title') : t('editor.field_panel.quick_add')"
          >
            <Transition name="editor-tab-panel" mode="out-in">
              <FormDesignPresets v-if="activeTab === 'design'" key="design" />

              <div v-else key="build" class="flex min-h-0 flex-1 flex-col">
                <div class="flex h-[60px] shrink-0 items-center justify-between gap-2 border-b border-ink-100 px-4">
                  <h2 class="truncate text-sm font-semibold text-ink-800">{{ t('editor.field_panel.quick_add') }}</h2>
                  <!-- The shortcut opens the full catalogue, so the hint has to be
                       attached to a control that does that — not decorate a header
                       whose own content is the six-type shortlist. -->
                  <button
                    type="button"
                    class="inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-1 text-xs font-medium text-ink-600 transition-colors hover:bg-ink-50 hover:text-ink-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-300"
                    @click="openAddFieldSidebar"
                  >
                    {{ t('editor.field_panel.all_fields') }}
                    <span class="flex items-center gap-0.5" aria-hidden="true">
                      <UKbd value="meta" size="xs" />
                      <UKbd value="B" size="xs" />
                    </span>
                  </button>
                </div>
                <div class="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4 py-4">
                  <p class="text-xs leading-5 text-ink-500">{{ t('editor.field_panel.add_field_hint') }}</p>

                  <ul class="grid grid-cols-2 gap-2">
                    <li v-for="block in quickAddBlocks" :key="block.name">
                      <!--
                        Tile content is centred, not start-aligned. In a 315px rail
                        each tile is ~140px wide while its icon and one-line label
                        are ~60px, so hugging the inline start left every tile
                        visibly half-empty and the grid read as six ragged
                        fragments instead of a palette.
                      -->
                      <button
                        type="button"
                        class="quick-add-tile flex h-full w-full flex-col items-center justify-center gap-2 rounded-xl border border-ink-200/80 bg-white px-2.5 py-3.5 text-center focus-visible:outline-none"
                        :aria-haspopup="quickAddRestriction(block.name)?.target_plan ? 'dialog' : undefined"
                        @click="addQuickBlock(block.name)"
                      >
                        <BlockTypeIcon :type="block.name" />
                        <span class="line-clamp-2 text-xs font-medium leading-4 text-ink-700">{{ block.title }}</span>
                        <ProTag
                          v-if="quickAddRestriction(block.name)?.target_plan"
                          :plan="quickAddRestriction(block.name).target_plan"
                          :scenario="quickAddRestriction(block.name).code"
                          :allowed="false"
                          :interactive="false"
                        />
                      </button>
                    </li>
                  </ul>

                  <!--
                    Anchored to the rail's bottom edge rather than trailing the
                    grid. The rail is as tall as the editor, so a tip that stopped
                    a third of the way down left ~60% of the column as undesigned
                    void; pinning it gives the panel a top and a bottom and the
                    empty space becomes deliberate breathing room between them.
                  -->
                  <p class="mt-5 flex items-start gap-1.5 rounded-xl bg-ink-50 px-3 py-2.5 text-xs leading-5 text-ink-500">
                    <UIcon name="i-heroicons-cursor-arrow-rays" class="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    {{ t('editor.field_panel.click_to_edit') }}
                  </p>
                </div>
              </div>
            </Transition>
          </aside>
        </div>
      </FormEditorErrorHandler>

      <!-- Everything the author should read on arrival. Outside the flex column
           above, so a notice can arrive whenever it arrives without moving the
           surface the author is working on. -->
      <FormEditorEntryNotices />

      <!-- The builder's one short tour, offered on a first visit. -->
      <EditorTourOffer
        :show="tourOffered && !showBlockingOverlay && !editorEntryNotices.hasNotices.value && !fieldCapOverage"
        @start="acceptTourOffer"
        @dismiss="dismissTourOffer"
      />

      <!-- A Free draft over the question cap: counted while it is trimmed,
           and explained when the author presses publish. -->
      <FieldCapStatus :overage="fieldCapOverage" @explain="showFieldCapDialog = true" />
      <!-- A live signature form whose account is low on signed documents, or
           out of them. Waits while the question count holds the spot. -->
      <SignedAllowanceEditorStatus
        :form="form"
        :suppressed="Boolean(fieldCapOverage)"
        :just-collecting="liveSignatureFormId !== null && String(liveSignatureFormId) === String(form?.id)"
      />
      <FieldCapPublishDialog
        v-model:open="showFieldCapDialog"
        :overage="fieldCapOverage"
        :form-id="form?.id ?? null"
        @upgrade="rememberPlanLimitedForm({ form, code: 'fields_per_form' })"
        @trial-started="publishAfterTrial"
      />

      <!-- An author whose address is not verified yet: the draft is saved,
           and the code typed here publishes it. -->
      <PublishVerificationDialog
        v-model:open="showPublishVerification"
        :email="currentUser?.email || ''"
        :verified="Boolean(currentUser?.email_verified_at)"
        @verified="publishAfterVerification"
      />

      <!-- Form Error Modal -->
      <FormErrorModal
        :show="showFormErrorModal"
        :error-summary="saveErrorSummary"
        @close="handleFormErrorModalClose"
        @edit-field="editInvalidField"
        @edit-general="editInvalidGeneral"
        @retry="retryFailedSave"
        @resolve-failure="resolveSaveFailure"
      />

      <!-- Logic Confirmation Modal -->
      <LogicConfirmationModal
        :is-visible="showLogicConfirmationModal"
        :errors="logicErrors"
        @cancel="handleLogicConfirmationCancel"
        @confirm="handleLogicConfirmationConfirm"
      />

      <!-- AI assistant. Loaded on first open: it pulls in its own composable
           and block metadata, none of which the editor needs otherwise. -->
      <AiFormChatModal
        v-if="hasLoadedAiChat"
        v-model:open="aiChatOpen"
        @request-publish="publishFromChat"
      />
  </div>
  <FormEditorSkeleton
    v-else
    key="skeleton"
    :back-button="backButton"
    @go-back="goBack"
  />
</template>

<script setup>
import FormEditorNavbar from './FormEditorNavbar.vue'
import FormLogicOverview from './form-components/FormLogicOverview.vue'
import { formHasLogic } from '~/lib/forms/logicOverview.js'
import clonedeep from '~/lib/cloneDeep'
import FormEditorSkeleton from './FormEditorSkeleton.vue'
import FormErrorModal from "./form-components/FormErrorModal.vue"
import {
  classifyFormSaveFailure,
  getFormSavePreflightIssues,
  isFormRevisionFailure,
  normalizeFormSaveErrors,
  repairNonEditableFormSaveField,
} from "~/lib/forms/form-save-errors"
import { isStorageFlagEnabled } from "~/lib/browser/safe-storage"
import { normalizeTrackingId } from '~/lib/forms/form-analytics.js'
import { selfHostedCustomCodeAllowed } from '~/lib/utils.js'
import FormFieldsEditor from './FormFieldsEditor.vue'
import FormEditorPreview from "./form-components/FormEditorPreview.vue"
import FormDesignPresets from "./form-components/FormDesignPresets.vue"
import BlockTypeIcon from "./BlockTypeIcon.vue"
import blocksTypes from '~/data/blocks_types.json'
import ProTag from '~/components/app/ProTag.vue'
import { blockPlanRestriction, fieldLimitOverage } from '~/lib/forms/block-plan-gates.js'
import { handleEditorSavePlanLimit, openPlanLimitUpgrade } from '~/composables/usePlanLimitUpgrade'
import { rememberPlanLimitedForm } from '~/lib/forms/plan-limited-form.js'
import { formPlanWorkspace } from '~/lib/plan/feature-gates.js'
import { useFormLogic } from "~/composables/forms/useFormLogic.js"
import { useFormFieldSelection } from '~/composables/forms/useFormFieldSelection'
import { captureException, addBreadcrumb, withScope } from "@sentry/core"
import { NamedDiagnosticError } from '~/lib/sentry/namedIssue.js'
import FormEditorErrorHandler from '~/components/open/forms/components/FormEditorErrorHandler.vue'
import { setFormDefaults } from '~/composables/forms/initForm.js'
import {
  reconcileCreatedFormData,
  reconcileSavedFormData,
  resolveCreateWorkspaceId,
  waitForWorkspaceHydration,
  withAutoKeep,
} from '~/lib/forms/createFlow.js'
import { breakpointsTailwind, useBreakpoints, useLocalStorage } from '@vueuse/core'
import LogicConfirmationModal from '~/components/forms/heavy/LogicConfirmationModal.vue'
import AiFormChatModal from './form-components/AiFormChatModal.vue'
import AiAutoDecisions from './form-components/AiAutoDecisions.vue'
import AiImportGaps from './form-components/AiImportGaps.vue'
import FormEditorEntryNotices from './FormEditorEntryNotices.vue'
import EditorTourOffer from './EditorTourOffer.vue'
import FieldCapStatus from './FieldCapStatus.vue'
import FieldCapPublishDialog from './FieldCapPublishDialog.vue'
import PublishVerificationDialog from './PublishVerificationDialog.vue'
import { formsApi } from "~/api/forms"
import { usePendingAiNotifications } from "~/composables/forms/usePendingAiNotifications"
import { useEditorEntryNotices } from "~/composables/forms/useEditorEntryNotices"
import { useResizable } from '~/composables/components/useResizable'
import { signedInAgain } from '~/lib/auth/browser-changed.js'
import ResizeHandle from '~/components/global/ResizeHandle.vue'
import { useAppDirection } from '~/composables/useAppDirection'
import { useRenderDiagnostics } from '~/composables/useRenderDiagnostics'
import { publishBlockedReason } from '~/lib/analytics/journey.js'
import { publishBlockedFeedback } from '~/lib/forms/publish-blocked.js'
import { savedFormFromResponse } from '~/lib/forms/definition-revision'
import { saveWatchdogVerdict } from '~/lib/forms/saveWatchdog.js'
import { EDITOR_SAVE_MUTATION_OPTIONS, createSaveDeadline } from '~/lib/forms/saveDeadline.js'
import { resendLeftSaveUnanswered, saveMayHaveLanded } from '~/lib/forms/unansweredSave.js'
import { usePlanTrialArrival } from '~/composables/usePlanTrialArrival'
import { firstLiveSignatureNotice, useSignedAllowanceConsequence, useSignedPublishGuard } from '~/composables/useSignedAllowance'
import { applySignedAllowanceToCache, collectsSignedDocuments } from '~/lib/billing/signed-allowance.js'
import { createSignedVisibilityGuard } from '~/lib/forms/signed-visibility-guard.js'
import SignedAllowanceEditorStatus from './SignedAllowanceEditorStatus.vue'
import { useQueryClient } from '@tanstack/vue-query'

const FormCustomization = defineAsyncComponent(() =>
  import('./form-components/FormCustomization.vue')
)
const FormEditorSidebar = defineAsyncComponent(() =>
  import('./form-components/FormEditorSidebar.vue')
)

// Define props
const props = defineProps({
  isEdit: {
    required: false,
    type: Boolean,
    default: false,
  },
  isGuest: {
    required: false,
    type: Boolean,
    default: false,
  },
  backButton: {
    required: false,
    type: Boolean,
    default: true,
  },
  saveButtonClass: {
    required: false,
    type: String,
    default: "",
  },
  loading: {
    required: false,
    type: Boolean,
    default: false,
  }
})

// Define emits
const emit = defineEmits(['mounted', 'on-save', 'openRegister', 'go-back', 'save-form'])

// Reactive data
const showFormErrorModal = ref(false)
const showLogicConfirmationModal = ref(false)
const validationErrorResponse = ref(null)
const formEditorNavbarRef = ref(null)
const saveErrorRetryIntent = ref(null)
const createdFormSlug = ref(null)
const logicErrors = ref([])
let saveErrorFocusTimer = null

// Formy MVP (Phase 5C/5D): which CTA is currently running a save (drives the
// navbar save-state indicator). Values: null | 'silent' | 'manual' | 'publish'.
const savingMode = ref(null)
// Track the confirmation source so the LogicConfirmationModal can route back
// to the right continuation (manual save vs create).
const pendingSaveIntent = ref(null)
const mobileWorkspaceTab = ref('editor')

// Tracks an in-flight wait for workspace hydration triggered from
// saveFormCreate(). When the user clicks "פרסם טופס" before the
// workspaces query resolves we keep the click "live" instead of
// erroring, and replay the save once workspace.value?.id appears.
let pendingCreateHydrationCleanup = null

// Sidebar resizing using composable
const { direction, isRtl } = useAppDirection()
const breakpoints = useBreakpoints(breakpointsTailwind)
const hasInlineInspector = breakpoints.greaterOrEqual('xl')
// The inspector already persists this preference. Reading it here reserves its
// actual column width rather than letting a wide field rail swallow the preview.
const inspectorWidth = useLocalStorage('formEditorRightSidebarWidth', 315)

// Two independent gates, the same pair `AiFieldGenerator` already uses.
// `ai_features` is whether the deployment has an OpenAI key at all: a
// self-hosted install without one would otherwise show the assistant, accept a
// message and only fail on send. `ai_generation` is the plan entitlement, which
// the modal checks — every hosted tier has it, Free included.
const aiFeaturesEnabled = useFeatureFlagRef('ai_features', false)
const showAiAssistant = computed(() => !props.isGuest && aiFeaturesEnabled.value)

const { 
  elementRef, 
  isResizable, 
  dynamicStyles, 
  startResize,
  width: editorPaneWidth,
  resizeBy: resizeEditorPaneBy,
  resetWidth: resetEditorPaneWidth,
  setWidth: setEditorPaneWidth,
  maxWidth: maxEditorPaneWidth,
} = useResizable({
  storageKey: 'formEditorSidebarWidth',
  defaultWidth: 344,
  direction: 'left',
  isRtl,
  maxWidth: (containerWidth) => {
    const savedInspectorWidth = Number(inspectorWidth.value)
    const inlineWidth = hasInlineInspector.value
      ? (isInspectorOpen.value && Number.isFinite(savedInspectorWidth)
          ? Math.max(315, Math.min(600, savedInspectorWidth))
          : 315)
      : 0
    return Math.min(600, containerWidth - inlineWidth - 320)
  },
})

// Composables
const { content: form } = storeToRefs(useWorkingFormStore())
const { current: workspace } = useCurrentWorkspace()
provide('formy:editor:workspace', workspace)
const { isAuthenticated } = useCurrentActor()
const { t } = useI18n()
const route = useRoute()
const { emitFormSaved, emitNavigateBack } = useEditorEmbedBridge()

// Responsive editor shell
const isMobileViewport = breakpoints.smaller('md')
const defaultAddSidebarInitializedForFormId = ref(null)

watch(isMobileViewport, (isMobile) => {
  if (!isMobile) {
    mobileWorkspaceTab.value = 'editor'
  }
})

// Initialize TanStack Query mutations for forms. Both send at once whatever
// the browser's online events last said: see lib/forms/saveDeadline.js.
const { create: createFormMutationFactory, update: updateFormMutationFactory } = useForms()
const createMutation = createFormMutationFactory(EDITOR_SAVE_MUTATION_OPTIONS)

// Create update mutation with reactive form ID
const formId = computed(() => form.value?.id)
const updateMutation = updateFormMutationFactory(formId, EDITOR_SAVE_MUTATION_OPTIONS)

const workingFormStore = useWorkingFormStore()
useFormFieldSelection(workingFormStore)
const pendingAiNotifications = usePendingAiNotifications()
const crisp = useCrisp()
const amplitude = useAmplitude()
const { expectTrial } = usePlanTrialArrival()
let editorSessionActive = true
let pendingReauthenticationSave = null

const withPendingAiCompletions = (data, completionIds) => (
  completionIds.length
    ? {
        ...data,
        ai_form_completion_ids: completionIds,
      }
    : data
)

// The number a new form's first response receives, set in the numbering panel
// before the form had an id. Only a create carries it: the counter is not part
// of the definition, and an update ignores it.
const withPendingAutoNumberNext = data => (
  workingFormStore.pendingAutoNumberNext
    ? { ...data, auto_increment_next: workingFormStore.pendingAutoNumberNext }
    : data
)

// --- AI assistant ("chat with your form") ---
//
// The modal is deferred until first use, and the store flag it sets is read
// here so the editing surface can be locked for the length of a turn. The flag
// lives in the store rather than this component because the modal is the one
// that knows when a turn starts and ends, and the two are siblings.
const { aiChatBusy } = storeToRefs(workingFormStore)
const aiChatOpen = ref(false)
const hasLoadedAiChat = ref(false)
const openAiChat = () => {
  hasLoadedAiChat.value = true
  aiChatOpen.value = true
}

// --- What the automatic mode chose ---
//
// The autopilot run makes the same judgement calls as the guided one, it just
// does not stop to ask. Reporting them is what keeps "automatic" a shortcut
// rather than a box that produces forms for reasons nobody can inspect.
//
// It is queued as an entry notice rather than rendered in the column above.
// The decisions land with the generated form — after the editor has painted —
// so a row here dropped the entire creator down under the author's cursor the
// instant they arrived. `immediate` because on the create flow the store is
// already populated by the time this mounts.
const editorEntryNotices = useEditorEntryNotices()

watch(() => workingFormStore.aiAutoDecisions, decisions => {
  const count = decisions?.length ?? 0

  if (count === 0) return

  editorEntryNotices.push({
    id: 'ai-auto-decisions',
    severity: 'info',
    title: t('forms.create.ai.decisions.title'),
    description: t('forms.create.ai.decisions.subtitle', { count }, count),
    component: AiAutoDecisions,
    // Dismissal is the only thing that clears them, so the receipt cannot come
    // back on the next render of an editor the author has already read it in.
    onDismiss: () => workingFormStore.clearAiAutoDecisions(),
  })
}, { immediate: true })

// The pages of an attached document that generation could not read. Said on
// arrival, while the author can still send those pages to the assistant,
// rather than left for them to find by comparing the form with the paper.
watch(() => workingFormStore.aiImportReport, report => {
  if (!report) return

  editorEntryNotices.push({
    id: 'ai-import-report',
    severity: 'warning',
    title: report.pages_total
      ? t('forms.create.ai.import_report.title', { read: report.pages_read ?? 0, total: report.pages_total })
      : t('forms.create.ai.import_report.title_unknown'),
    description: t('forms.create.ai.import_report.subtitle'),
    component: AiImportGaps,
    onDismiss: () => workingFormStore.clearAiImportReport(),
  })
}, { immediate: true })

const currentEditorSessionId = () => workingFormStore.historySessionId
const isCurrentEditorSession = sessionId => (
  editorSessionActive && workingFormStore.historySessionId === sessionId
)

const queueSaveAfterReauthentication = (mode, options = {}) => {
  pendingReauthenticationSave = {
    mode,
    options,
    editorSessionId: currentEditorSessionId(),
  }
  workingFormStore.markSaveFailed('authentication_required')
  logEditorEvent('save:queuedAfterReauthentication', { mode }, 'warn')
}

const isEditorDebugEnabled = computed(() => {
  if (!import.meta.client) return false

  const queryFlag = String(route.query.editorDebug || '').toLowerCase()
  const disabledByQuery = queryFlag === '0' || queryFlag === 'false'
  if (disabledByQuery) return false

  const enabledByQuery = queryFlag === '1' || queryFlag === 'true'
  const enabledByStorage = isStorageFlagEnabled('local', 'formy:editor-debug')
  return import.meta.dev || enabledByQuery || enabledByStorage
})

const logEditorEvent = (event, payload = {}, level = 'info') => {
  if (!isEditorDebugEnabled.value) return

  const logger = typeof console[level] === 'function' ? console[level] : console.info
  logger('[editor:form-editor]', {
    event,
    at: new Date().toISOString(),
    route: route.fullPath,
    formId: form.value?.id ?? null,
    formBusy: !!form.value?.busy,
    showAddFieldSidebar: workingFormStore.showAddFieldSidebar,
    showEditFieldSidebar: workingFormStore.showEditFieldSidebar,
    selectedFieldIndex: workingFormStore.selectedFieldIndex,
    activeTab: workingFormStore.activeTab,
    ...payload,
  })
}

useRenderDiagnostics('FormEditor', {
  enabled: () => isEditorDebugEnabled.value,
  maxLogs: 180,
})

watch(
  () => [
    workingFormStore.showAddFieldSidebar,
    workingFormStore.showEditFieldSidebar,
    workingFormStore.selectedFieldIndex,
  ],
  (next, prev) => {
    logEditorEvent('sidebar-state-changed', {
      previous: {
        showAddFieldSidebar: prev?.[0] ?? null,
        showEditFieldSidebar: prev?.[1] ?? null,
        selectedFieldIndex: prev?.[2] ?? null,
      },
      next: {
        showAddFieldSidebar: next?.[0] ?? null,
        showEditFieldSidebar: next?.[1] ?? null,
        selectedFieldIndex: next?.[2] ?? null,
      },
    }, 'debug')
  },
  { immediate: true }
)

watch(
  () => route.fullPath,
  (next, prev) => {
    logEditorEvent('route-changed', { previousRoute: prev, nextRoute: next })
  }
)

watch(
  () => !!form.value,
  (next, prev) => {
    logEditorEvent('form-presence-changed', { previous: prev, next })
  },
  { immediate: true }
)

// Opens the add-field sidebar. When it's already open we don't silently no-op:
// nudge the panel (shake) and refocus the search box so the action is acknowledged.
const openAddFieldSidebar = () => {
  if (workingFormStore.showAddFieldSidebar) {
    logEditorEvent('openAddFieldSidebar:bounce')
    workingFormStore.bounceAddFieldSidebar()
    return
  }
  logEditorEvent('openAddFieldSidebar:click')
  workingFormStore.openAddFieldSidebar()
}

// Keyboard shortcut to open add field sidebar (same behavior as the toolbar "+")
defineShortcuts({
  meta_b: {
    handler: () => {
      openAddFieldSidebar()
    }
  },
  ctrl_b: {
    handler: () => {
      openAddFieldSidebar()
    }
  }
})

// Formy: the logic overview. See `FormLogicOverview.vue` for why it exists and
// `FormEditorNavbar.vue` for why its button only appears once a rule does.
const showLogicOverview = ref(false)
const hasLogic = computed(() => formHasLogic(form.value))

/**
 * Take the author from a rule in the overview to the field that carries it,
 * with the field's Logic section already open. The overview answers "what is on
 * this form"; the next thing anyone wants is to change it.
 */
const jumpToLogicField = (fieldId) => {
  const properties = form.value?.properties || []
  const index = properties.findIndex((property) => property?.id === fieldId)
  if (index === -1) return

  mobileWorkspaceTab.value = 'editor'
  workingFormStore.activeTab = 'build'
  workingFormStore.openSettingsForField(index, true)
  openFieldErrorSection('logic')

  nextTick(() => {
    document
      .getElementById(`block-${fieldId}`)
      ?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  })
}

// Computed properties
const activeTab = computed(() => workingFormStore.activeTab)
const isInspectorOpen = computed(() => Boolean(
  workingFormStore.showAddFieldSidebar || workingFormStore.showEditFieldSidebar
))
const hasLoadedInspector = ref(false)
watch(isInspectorOpen, (isOpen) => {
  if (isOpen) hasLoadedInspector.value = true
}, { immediate: true })
// Formy MVP: setter for the in-pane segmented build/design toggle.
const setActiveTab = (value) => {
  if (value !== 'build' && value !== 'design') return
  workingFormStore.activeTab = value
  logEditorEvent('setActiveTab', { value })
}
const openDefaultAddSidebarForEdit = () => {
  if (!props.isEdit) {
    logEditorEvent('openDefaultAddSidebarForEdit:skip:notEdit', {}, 'debug')
    return
  }

  const currentFormId = form.value?.id
  if (!currentFormId) {
    logEditorEvent('openDefaultAddSidebarForEdit:skip:noFormId', {}, 'debug')
    return
  }
  if (defaultAddSidebarInitializedForFormId.value === currentFormId) {
    logEditorEvent('openDefaultAddSidebarForEdit:skip:alreadyInitialized', { currentFormId }, 'debug')
    return
  }

  defaultAddSidebarInitializedForFormId.value = currentFormId

  if (workingFormStore.showAddFieldSidebar || workingFormStore.showEditFieldSidebar) {
    logEditorEvent('openDefaultAddSidebarForEdit:skip:sidebarAlreadyOpen', { currentFormId }, 'debug')
    return
  }

  // Formy: only auto-open the palette for a form that has nothing in it yet.
  // On a populated form the author's intent is almost always "tweak what's
  // here", so hijacking the inspector rail with the full field catalogue on
  // every load was pure noise — and on mobile it buried the field list under a
  // full-height overlay before the user had done anything.
  const hasFields = Array.isArray(form.value?.properties) && form.value.properties.length > 0
  if (hasFields) {
    logEditorEvent('openDefaultAddSidebarForEdit:skip:formHasFields', { currentFormId }, 'debug')
    return
  }

  // Never steal the viewport on a phone: the palette renders as a full-screen
  // overlay there, so the user would land on the catalogue instead of on their
  // form.
  if (isMobileViewport.value) {
    logEditorEvent('openDefaultAddSidebarForEdit:skip:mobile', { currentFormId }, 'debug')
    return
  }

  logEditorEvent('openDefaultAddSidebarForEdit:scheduleOpen', { currentFormId })

  nextTick(() => {
    if (workingFormStore.showAddFieldSidebar || workingFormStore.showEditFieldSidebar) {
      logEditorEvent('openDefaultAddSidebarForEdit:skipOnNextTick:sidebarAlreadyOpen', { currentFormId }, 'debug')
      return
    }
    logEditorEvent('openDefaultAddSidebarForEdit:openOnNextTick', { currentFormId })
    workingFormStore.openAddFieldSidebar()
  })
}
/**
 * The same rule for every other arrival: a form being created, and the editor
 * handed back after a tour. Only an empty form gets the palette, and never on
 * a phone, where it is a full-screen sheet over the form.
 */
const openPaletteOnArrival = () => {
  if (formHasFields.value || isMobileViewport.value) return
  if (workingFormStore.showAddFieldSidebar || workingFormStore.showEditFieldSidebar) return
  workingFormStore.openAddFieldSidebar()
}
const editorTabOptions = computed(() => ([
  {
    value: 'build',
    label: t('editor.tabs.build'),
    icon: 'i-heroicons-squares-plus-20-solid'
  },
  {
    value: 'design',
    label: t('editor.tabs.design'),
    icon: 'i-heroicons-paint-brush-20-solid'
  }
]))
// Formy: on mobile the shell exposes ONE tab strip covering all three
// workspaces. It projects the two underlying pieces of state — the store's
// build/design `activeTab` and the local editor/preview `mobileWorkspaceTab` —
// onto a single value so the user sees a flat choice instead of two nested
// ones. Desktop keeps them separate (preview is always visible there).
const workspaceTab = computed({
  get: () => (mobileWorkspaceTab.value === 'preview' ? 'preview' : activeTab.value),
  set: (value) => {
    if (value === 'preview') {
      mobileWorkspaceTab.value = 'preview'
      return
    }
    mobileWorkspaceTab.value = 'editor'
    setActiveTab(value)
  }
})
// The six field types that cover the overwhelming majority of real forms.
// Surfaced in the idle inspector rail so the most common next action is one
// click away instead of "open the palette, then scan a 25-item list".
const QUICK_ADD_BLOCK_NAMES = ['text', 'email', 'select', 'checkbox', 'date', 'phone_number']
const { matrix: planMatrix } = usePlanMatrix()
const billingEnabled = useFeatureFlagRef('billing.enabled', true)
// A signature form published while the account's signed documents are low or
// used up asks first; "publish anyway" always publishes.
const { confirmPublish: confirmSignedPublish } = useSignedPublishGuard()
const { notePublished: noteSignedPublish } = useSignedAllowanceConsequence()
// A live form that just started collecting signatures, saved by autosave: the
// balance is pointed out once, in the editor's floating notice.
const liveSignatureFormId = ref(null)
const noteLiveSignatureForm = (formId) => {
  if (firstLiveSignatureNotice(formId)) liveSignatureFormId.value = formId
}
const editorQueryClient = useQueryClient()
// One balance question at a time: a second click while it is open is ignored.
let signedPublishCheckPending = false
// A draft saves whatever its length; the plan's question cap applies when it
// goes public. Null when the form fits, or is not a draft.
const fieldCapOverage = computed(() => (billingEnabled.value && form.value?.visibility === 'draft'
  ? fieldLimitOverage(form.value?.properties, form.value, workspace.value, planMatrix.value)
  : null))
const showFieldCapDialog = ref(false)
// The no-card trial started from the field-cap dialog, and the workspace now
// carries its plan: publish what the author asked to publish. Should the
// workspace still read Free, publishForm explains the cap again rather than
// sending a request the server would refuse.
const publishAfterTrial = () => {
  logEditorEvent('publish:afterPlanTrial', { over: Boolean(fieldCapOverage.value) })
  nextTick(() => publishForm())
}
// Publishing waits on a verified address. An author who has not verified it
// gets the code step in the editor instead of a refused request: a quarter of
// the accounts that built a form and never published one had never verified,
// and none of them had a way to do it without leaving the editor.
const showPublishVerification = ref(false)
const needsEmailVerification = () => Boolean(currentUser.value) && !currentUser.value.email_verified_at
const askForPublishVerification = (reason) => {
  amplitude.logEvent('form_publish_blocked', {
    form_id: form.value?.id ?? null,
    resulting_visibility: 'draft',
    blocked_reason: 'email_verification',
  })
  logEditorEvent('publish:verificationRequired', { reason })
  showPublishVerification.value = true
}
// The code was accepted. The cached account may not say so yet, so this
// publish skips the check that just sent the author here.
// Closed first: a publish that stops short of the share page (logic warnings,
// a refused save, the plan) opens its own dialog, and must not leave this one
// behind it with a code that has already been used.
const publishAfterVerification = () => {
  logEditorEvent('publish:afterVerification')
  showPublishVerification.value = false
  nextTick(() => publishForm({ verified: true }))
}
// A publish the server kept as a draft. Each cause gets its own next step,
// and an unknown one still says the form is saved but not live: the button
// otherwise just stops spinning and looks like it worked.
const explainBlockedPublish = (response) => {
  const feedback = publishBlockedFeedback(response)
  if (feedback.action === 'verify_email') {
    showPublishVerification.value = true
  } else if (feedback.action === 'plan_limit') {
    openPlanLimitUpgrade(feedback.warning)
  } else {
    useAlert().warning(t(feedback.descriptionKey), 12000, { title: t(feedback.titleKey) })
  }
}
// Any other way of making an over-cap draft public (the visibility menu in
// settings) would be refused by the server, leave the badge saying
// "published" over a draft, and stall autosave. It stays a draft instead, and
// the same dialog says why. Only for the same form: loading another form into
// this editor is not a change of visibility.
//
// The same ways of making a signature form live (the settings menu, or
// settings copied from another form) ask about the account's signed documents
// first, like the publish button above; the question keeps the form as it was
// until the author publishes anyway.
const signedVisibilityGuard = createSignedVisibilityGuard({
  applies: target => !props.isGuest && billingEnabled.value && collectsSignedDocuments(target),
  ask: target => confirmSignedPublish({
    form: target,
    workspace: formPlanWorkspace(target, workspace.value),
    surface: 'editor_settings',
  }),
  currentForm: () => form.value,
  session: currentEditorSessionId,
})
watch(() => [form.value, form.value?.visibility], ([current, next], [previousForm, previous]) => {
  if (current !== previousForm || publishingDraft || !billingEnabled.value) return
  if (previous === 'draft' && ['public', 'closed'].includes(next)
    && fieldLimitOverage(current?.properties, current, workspace.value, planMatrix.value)) {
    current.visibility = 'draft'
    showFieldCapDialog.value = true
    return
  }
  signedVisibilityGuard.onChange(current, previous, next)
})
const quickAddRestriction = (name) => billingEnabled.value
  ? blockPlanRestriction(name, form.value, formPlanWorkspace(form.value, workspace.value), planMatrix.value)
  : null
const quickAddBlocks = computed(() => QUICK_ADD_BLOCK_NAMES
  .map(name => blocksTypes[name])
  .filter(Boolean))
const addQuickBlock = (name) => {
  logEditorEvent('quickAddBlock', { name })
  workingFormStore.addBlock(name, null, true, workspace.value)
}

const workspaceTabOptions = computed(() => ([
  ...editorTabOptions.value,
  {
    value: 'preview',
    label: t('editor.tabs.preview'),
    icon: 'i-heroicons-eye-20-solid'
  }
]))
const editorPaneClasses = computed(() => {
  if (isMobileViewport.value) {
    return mobileWorkspaceTab.value === 'editor'
      ? 'w-full grow border-b border-ink-100/80'
      : 'hidden'
  }

  return isResizable.value
    ? 'shrink-0 border-e border-ink-100/80'
    : 'shrink-0 border-e border-ink-100/80 w-full md:w-1/2 md:max-w-xs lg:w-2/5'
})
const editorPaneStyles = computed(() => {
  if (isMobileViewport.value || !isResizable.value) {
    return {}
  }

  return dynamicStyles.value
})

const showBlockingOverlay = computed(() => {
  if (props.loading) return true
  if (!form.value?.busy) return false
  // Silent autosave should not block the editor while typing.
  return savingMode.value !== 'silent'
})

// Methods
/**
 * Back leaves the editor for wherever the person came from.
 *
 * Editing an existing form is entered from that form's management screen, so
 * that is where back returns — landing on the dashboard instead would silently
 * discard the context (which form, which tab) and make "did my change stick?"
 * a three-click question. Creating a form has no such origin, so it falls back
 * to the dashboard.
 */
const goBack = () => {
  const slug = form.value?.slug
  // A guest has no forms page to return to; signed-out "home" would only bounce
  // them to the login screen.
  const target = props.isEdit && slug
    ? { name: 'forms-slug-show-submissions', params: { slug } }
    : (props.isGuest ? { name: 'index' } : { name: 'home' })

  emitNavigateBack(route.name, target.name)
  useRouter().push(target)
}

const backTooltip = computed(() => {
  if (props.isEdit && form.value?.slug) return t('editor.back_to_form')
  return props.isGuest ? t('editor.back_guest') : t('editor.back_to_dashboard')
})

const displayFormModificationAlert = (responseData) => {
  const alert = useAlert()
  if (
    responseData.form &&
    responseData.form.cleanings &&
    Object.keys(responseData.form.cleanings).length > 0
  ) {
    alert.warning(responseData.message, 10000, { form: responseData.form })
  } else if (responseData.message) {
    alert.success(responseData.message, 10000, { form: responseData.form })
  }
}

const showValidationErrors = (retryIntent = null) => {
  saveErrorRetryIntent.value = retryIntent
  showFormErrorModal.value = true
}

// Formy: a 422 from `PUT /open/forms/{id}` reports per-field problems under
// `properties.{index}[.path]` keys. Grouping them by field lets the modal name
// the offending field and jump straight to its settings sidebar instead of
// dumping an unattributable list of messages.
const saveErrorSummary = computed(() =>
  normalizeFormSaveErrors(
    validationErrorResponse.value,
    form.value?.properties || [],
    form.value || {},
  ),
)

const handleFormErrorModalClose = () => {
  showFormErrorModal.value = false
  saveErrorRetryIntent.value = null

  nextTick(() => {
    document.querySelector('[data-testid="save-form-button"]')?.focus()
  })
}

const translatePreflightIssue = (issue) => {
  const params = { ...issue.messageParams }
  if (params.providerLabelKey) {
    params.provider = t(params.providerLabelKey)
    delete params.providerLabelKey
  }

  return t(issue.messageKey, params)
}

const selfHostedCustomCode = selfHostedCustomCodeAllowed()

const blockSaveForPreflightIssues = (requestForm, mode) => {
  if (typeof requestForm?.analytics?.tracking_id === 'string') {
    requestForm.analytics.tracking_id = normalizeTrackingId(requestForm.analytics.provider, requestForm.analytics.tracking_id)
  }

  const issues = getFormSavePreflightIssues(requestForm, { selfHostedCustomCode })
  if (issues.length === 0) return false

  const errors = issues.reduce((accumulator, issue) => {
    const message = translatePreflightIssue(issue)
    if (!accumulator[issue.key]) accumulator[issue.key] = []
    accumulator[issue.key].push(message)
    return accumulator
  }, {})

  requestForm.errors?.set?.(errors)
  validationErrorResponse.value = {
    message: t('editor.save_errors.preflight_failed'),
    errors,
  }
  workingFormStore.markSaveFailed('validation')

  if (mode !== 'silent') {
    showValidationErrors()
  }

  logEditorEvent('save:preflightBlocked', {
    mode,
    keys: Object.keys(errors),
  }, 'warn')
  return true
}

const focusSaveErrorControl = (fieldName) => {
  if (!fieldName) return
  if (saveErrorFocusTimer) clearTimeout(saveErrorFocusTimer)

  let attempts = 0
  const findAndFocus = () => {
    const control = fieldName === 'analytics.provider'
      ? document.querySelector('#analytics-provider-options [role="radio"]')
      : document.getElementById(
          fieldName === 'analytics.tracking_id' ? 'analytics-tracking-id' : fieldName,
        ) || document.getElementsByName(fieldName)?.[0]

    if (control) {
      control.scrollIntoView?.({ block: 'center', behavior: 'smooth' })
      control.focus?.({ preventScroll: true })
      saveErrorFocusTimer = null
      return
    }

    attempts += 1
    if (attempts < 20) {
      saveErrorFocusTimer = setTimeout(findAndFocus, 100)
    } else {
      saveErrorFocusTimer = null
    }
  }

  nextTick(findAndFocus)
}

const openFieldErrorSection = (targetTab) => {
  if (targetTab !== 'logic') return
  if (saveErrorFocusTimer) clearTimeout(saveErrorFocusTimer)

  let attempts = 0
  const findAndOpen = () => {
    const panel = document.querySelector('[data-field-settings-section="logic"]')
    if (panel) {
      panel.open = true
      panel.querySelector('summary')?.focus()
      panel.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' })
      saveErrorFocusTimer = null
      return
    }

    attempts += 1
    if (attempts < 20) {
      saveErrorFocusTimer = setTimeout(findAndOpen, 100)
    } else {
      saveErrorFocusTimer = null
    }
  }

  nextTick(findAndOpen)
}

const editInvalidGeneral = ({ target }) => {
  if (!target) {
    handleFormErrorModalClose()
    return
  }

  const retryIntent = saveErrorRetryIntent.value
  showFormErrorModal.value = false
  saveErrorRetryIntent.value = null

  if (target.surface === 'repair') {
    const repairTargets = saveErrorSummary.value.generalErrors
      .map(error => error.target)
      .filter(errorTarget => errorTarget?.surface === 'repair')
    const repaired = repairTargets.reduce(
      (didRepair, repairTarget) => (
        repairNonEditableFormSaveField(form.value, repairTarget.repairKey) || didRepair
      ),
      false,
    )
    if (!repaired) return

    nextTick(() => {
      if (retryIntent === 'publish') {
        publishForm()
      } else {
        manualSave()
      }
    })
    return
  } else if (target.surface === 'settings') {
    formEditorNavbarRef.value?.openSettingsModal(target.tab)
  } else if (target.surface === 'editor') {
    mobileWorkspaceTab.value = 'editor'
    workingFormStore.activeTab = target.tab
    if (target.tab === 'build' && target.fieldName === 'properties') {
      openAddFieldSidebar()
    }
  }

  focusSaveErrorControl(target.fieldName)
}

const retryFailedSave = () => {
  const retryIntent = saveErrorRetryIntent.value
  showFormErrorModal.value = false
  saveErrorRetryIntent.value = null

  nextTick(() => {
    if (retryIntent === 'publish') {
      publishForm()
    } else if (retryIntent === 'create') {
      saveFormCreate()
    } else {
      manualSave()
    }
  })
}

const resolveSaveFailure = (failure) => {
  if (['review_latest', 'review_saved'].includes(failure?.action)) {
    const latest = useRouter().resolve(failure.action === 'review_latest' && form.value.slug
      ? { name: 'forms-slug-edit', params: { slug: form.value.slug } }
      : { name: 'home' })
    window.open(latest.href, '_blank', 'noopener,noreferrer')
    return
  }
  showFormErrorModal.value = false
  saveErrorRetryIntent.value = null

  if (failure?.action === 'forms') {
    useRouter().push({ name: 'home' })
  }
}

const editInvalidField = ({ fieldId, fieldIndex, targetTab }) => {
  const properties = form.value?.properties || []
  const indexedField = Number.isInteger(fieldIndex) ? properties[fieldIndex] : null
  const indexedFieldMatches = indexedField && (!fieldId || indexedField.id === fieldId)
  // Prefer the id: the user may have reordered fields since the failed save.
  const resolvedIndex = indexedFieldMatches
    ? fieldIndex
    : properties.findIndex(property => property?.id === fieldId)
  const targetIndex = resolvedIndex >= 0 ? resolvedIndex : fieldIndex

  if (!Number.isInteger(targetIndex) || !properties[targetIndex]) {
    handleFormErrorModalClose()
    return
  }

  showFormErrorModal.value = false
  saveErrorRetryIntent.value = null
  workingFormStore.activeTab = 'build'
  workingFormStore.openSettingsForField(targetIndex, true)
  openFieldErrorSection(targetTab)

  nextTick(() => {
    document
      .getElementById(`block-${properties[targetIndex].id}`)
      ?.scrollIntoView({ block: 'center', behavior: 'auto' })
  })
}

// Formy: the backend requires at least one property before it will persist a
// form (`properties => required`). An empty form (just the submit button) would
// otherwise sail past the always-enabled Save button and come back as a cryptic
// 422 ("השדה שדות הטופס הוא שדה חובה") that tells the user nothing. We detect the
// empty-form case up front and guide them instead. The condition mirrors the
// server exactly (empty properties array) so we never block a save it'd accept.
const formHasFields = computed(
  () => Array.isArray(form.value?.properties) && form.value.properties.length > 0,
)

// Bring the author to the fastest fix: build tab + the add-field panel open.
const focusAddFirstField = () => {
  workingFormStore.activeTab = 'build'
  openAddFieldSidebar()
}

// Friendly, actionable replacement for the empty-form 422. Returns true when it
// blocked (form is empty) so the save entry points can early-return. This is a
// handled, expected path — we log a breadcrumb + analytics signal (not a Sentry
// error) so we can see how often new users hit the empty-form wall.
const guideToAddFirstField = () => {
  if (formHasFields.value) return false

  focusAddFirstField()

  useAlert().warning(t('editor.save.empty_form_body'), 8000, {
    title: t('editor.save.empty_form_title'),
    actions: [{
      label: t('editor.save.empty_form_cta'),
      icon: 'i-heroicons-plus',
      onClick: focusAddFirstField,
    }],
  })

  addBreadcrumb({
    category: 'ux.friction',
    level: 'warning',
    message: 'Save blocked: form has no fields',
    data: { isEdit: props.isEdit, isGuest: props.isGuest, route: route.fullPath },
  })
  try {
    amplitude.logEvent('form_save_blocked_empty', {
      is_edit: props.isEdit,
      is_guest: props.isGuest,
    })
  } catch { /* analytics is best-effort */ }

  logEditorEvent('guideToAddFirstField:blocked', {}, 'warn')
  return true
}

// A save can 404 when the form was deleted while the editor was open (another
// tab, or a teammate in the same workspace). Autosave would then retry the same
// dead id every couple of seconds, each attempt raising a "404 Not Found"
// FetchError in Sentry that no code change can fix. Treat it as a handled,
// terminal state: stop the autosave loop and tell the user what happened.
const isFormMissingError = (error) => {
  const status = error?.response?.status || error?.status || error?.statusCode
  return status === 404
}

// A 403 is the server enforcing permissions correctly, not a defect: someone
// lost edit rights (role changed, form moved workspaces) while their editor was
// open. `classifyFormSaveFailure` already turns it into a specific message with
// a way out, and autosave already stops. Reporting it as an exception on top of
// that made a working authorization check look like a bug, and no code change
// could ever clear it.
const isExpectedSaveVerdict = (failure) => ['permission', 'conflict'].includes(failure?.kind)

const saveIntentForMode = (mode) => {
  if (mode === 'publish') return 'publish'
  if (mode === 'manual') return 'manual'
  return null
}

const presentSaveFailure = (error, mode, options = {}) => {
  const failure = classifyFormSaveFailure(error, {
    isOnline: typeof navigator === 'undefined' || navigator.onLine !== false,
  })
  const retryIntent = saveIntentForMode(mode)

  validationErrorResponse.value = { failure }
  workingFormStore.markSaveFailed(failure.kind)

  // A failure the classifier marks as non-retryable will fail identically on
  // every subsequent attempt: permission revoked (403), the form deleted
  // (404), a payload the server will never accept (413). Autosave used to
  // enumerate these case by case, so each newly classified terminal status
  // silently kept the loop alive and re-sent the same doomed request every
  // couple of seconds -- visible in Sentry as a repeating FetchError nobody
  // can act on. Deriving the stop condition from the classification keeps the
  // two in step by construction.
  if (failure.canRetry === false) {
    autosaveBlockedByTerminalFailure = true
  }

  if (mode !== 'silent' || options.force === true || failure.canRetry === false) {
    showValidationErrors(retryIntent)
  }

  return failure
}

// An autosave the server refuses for validation keeps failing identically
// until the author changes the offending field, and in silent mode the only
// sign of it was the red save pill. Authors kept editing for the better part
// of an hour without learning which field blocked every save. A single,
// non-blocking notice per distinct set of errors names the field and opens
// the same explanation the manual save shows; a successful save re-arms it.
let autosaveValidationNoticeSignature = null

const notifyAutosaveValidationFailure = (responseErrors) => {
  const signature = JSON.stringify(Object.entries(responseErrors).sort(([a], [b]) => a.localeCompare(b)))
  if (signature === autosaveValidationNoticeSignature) return
  autosaveValidationNoticeSignature = signature

  const firstField = saveErrorSummary.value.fieldGroups?.[0] || null
  const fieldName = firstField
    ? (firstField.fieldName || t('editor.save_errors.untitled_field', { number: firstField.fieldIndex + 1 }))
    : null

  useAlert().warning(
    fieldName
      ? t('editor.save_errors.autosave_blocked_field', { name: fieldName })
      : t('editor.save_errors.autosave_blocked_generic'),
    20000,
    {
      title: t('editor.save_errors.autosave_blocked_title'),
      actions: [{
        label: t('editor.save_errors.autosave_blocked_action'),
        onClick: () => showValidationErrors(null),
      }],
    },
  )
}

watch(() => workingFormStore.lastSavedAt, () => {
  autosaveValidationNoticeSignature = null
})

const presentValidationSaveFailure = (responseData, mode) => {
  const responseErrors = responseData?.errors
  const hasValidationMessages = responseErrors
    && typeof responseErrors === 'object'
    && !Array.isArray(responseErrors)
    && Object.values(responseErrors).some((messages) => {
      const values = Array.isArray(messages) ? messages : [messages]
      return values.some(message => message !== null && message !== undefined && String(message).trim())
    })

  if (!hasValidationMessages) {
    const failure = {
      kind: 'validation_unknown',
      messageKey: 'editor.save_errors.failure_validation_unknown',
      canRetry: true,
    }
    validationErrorResponse.value = { failure }
    workingFormStore.markSaveFailed(failure.kind)
    if (mode !== 'silent') {
      showValidationErrors(saveIntentForMode(mode))
    }
    return
  }

  validationErrorResponse.value = responseData
  workingFormStore.markSaveFailed('validation')
  if (mode !== 'silent') {
    showValidationErrors(saveIntentForMode(mode))
  } else {
    notifyAutosaveValidationFailure(responseErrors)
  }
}

const handleMissingFormError = (mode) => {
  autosaveBlockedByMissingForm = true
  presentSaveFailure({ status: 404 }, mode, { force: true })

  addBreadcrumb({
    category: 'ux.friction',
    level: 'warning',
    message: 'Save blocked: form no longer exists',
    data: { formId: form.value?.id ?? null, route: route.fullPath },
  })
  logEditorEvent('save:formMissing', { formId: form.value?.id ?? null }, 'warn')
}

// Formy MVP (Phase 5D): silent save pipeline. Shared by autosave, the Cmd/Ctrl+S
// shortcut, the "save and close draft" CTA, and (indirectly) PublishFormModal.
// Never redirects, never shows an upstream success alert, never opens the share
// page. Instead it updates working_form store timestamps so the navbar's
// save-state indicator reflects the last successful save.
//
// Guarantees:
//   - Skips when the form is busy (another save in flight) or has no id.
//   - On 401 it silently returns (the HTTP interceptor handles token expiry).
//   - On 422 it surfaces the validation error modal exactly like the legacy path.
//   - On any other error the caller's catch still sees the exception so higher-
//     level intents (save-and-close, publish) can abort their follow-up action.
const runSilentSave = async (mode = 'silent') => {
  if (['conflict', 'unconfirmed'].includes(validationErrorResponse.value?.failure?.kind)) {
    if (mode !== 'silent') showValidationErrors()
    return null
  }
  if (!form.value?.id) {
    logEditorEvent('runSilentSave:skip:noFormId', { mode }, 'debug')
    return null
  }
  if (form.value.busy) {
    logEditorEvent('runSilentSave:skip:formBusy', { mode }, 'debug')
    return null
  }
  if (mode !== 'silent') {
    satisfyPendingAutosave()
  }
  if (!formHasFields.value && form.value.visibility !== 'draft') {
    // Empty drafts are valid and recoverable. Public/closed forms still need
    // at least one field, matching the conditional backend request rule.
    logEditorEvent('runSilentSave:skip:noFields', { mode }, 'debug')
    if (mode !== 'silent') guideToAddFirstField()
    return null
  }
  if (blockSaveForPreflightIssues(form.value, mode)) {
    if (mode !== 'silent') {
      satisfyPendingAutosave()
    }
    return null
  }

  const requestForm = form.value
  const requestSessionId = currentEditorSessionId()
  // Declared out here so the success path can still emit it after the try.
  let savedFormData = null
  // The request on the wire, for the catch to keep if its answer was lost.
  let sentSave = null

  logEditorEvent('runSilentSave:start', { mode })

  savingMode.value = mode
  workingFormStore.markSaveStarted()
  // Bounds the request, so neither a dead connection nor a held mutation can
  // keep this save, and the form's `busy` with it, open indefinitely.
  const deadline = createSaveDeadline()
  activeSaveDeadline = deadline

  try {
    const sendUpdate = data => updateMutation.mutateAsync({
      requestFormId: requestForm.id,
      data,
      signal: deadline.signal,
      // Keep background saves non-interrupting; canonical values are
      // reconciled below. Explicit saves and publishes also show the toast.
      suppressPlanStripWarnings: mode === 'silent',
      // publishForm explains a draft the server kept with its own dialog.
      suppressPublishGateWarnings: mode === 'publish',
    })

    // A save whose answer was lost goes again first, exactly as it was sent,
    // so the server can say whether it landed (lib/forms/unansweredSave.js).
    // Sent at the old revision with the newer edits instead, it came back as
    // a conflict with the author's own write.
    unansweredSave = unansweredSave?.formId === requestForm.id && unansweredSave.sessionId === requestSessionId
      ? unansweredSave
      : null
    if (unansweredSave) {
      const resend = unansweredSave
      requestForm.busy = true
      sentSave = resend
      const resent = await sendUpdate(resend.requestData)
      if (!isCurrentEditorSession(requestSessionId)) return null
      const settled = reconcileSavedFormData({
        submittedData: resend.savedFormData,
        serverForm: savedFormFromResponse(resent, requestForm.id, resend.savedFormData.definition_revision),
        currentData: requestForm.data(),
      })
      workingFormStore.flushHistory?.()
      requestForm.update(settled.updates)
      workingFormStore.syncHistory?.()
      workingFormStore.forgetAiCompletions(resend.aiCompletionIds)
      unansweredSave = null
      sentSave = null
      logEditorEvent('runSilentSave:resent', { mode, status: resent?.status ?? null })
    }

    // Payload preparation lives inside the try on purpose. It used to run
    // between markSaveStarted() and this block, so anything it threw escaped
    // before the catch existed: the save pill span forever, no request was ever
    // sent, and the only trace was the watchdog firing 20s later against a form
    // whose last successful PUT was minutes earlier.
    //
    // Mirrors the legacy saveFormEdit() path so server-side FormCleaner behaves
    // the same.
    const { validatePropertiesLogic } = useFormLogic()
    const currentData = requestForm.data()
    savedFormData = clonedeep(currentData)
    const defaultedData = setFormDefaults({
      ...savedFormData,
      properties: validatePropertiesLogic(savedFormData.properties ?? []),
    })
    const aiCompletionIds = [...workingFormStore.pendingAiCompletionIds]
    const updateRequestData = withPendingAiCompletions(defaultedData, aiCompletionIds)

    validationErrorResponse.value = null

    sentSave = {
      formId: requestForm.id,
      sessionId: requestSessionId,
      requestData: updateRequestData,
      savedFormData,
      aiCompletionIds,
    }
    const response = await requestForm.mutate({ mutateAsync: sendUpdate }, { data: updateRequestData })
    if (!isCurrentEditorSession(requestSessionId)) return null
    const serverForm = savedFormFromResponse(response, requestForm.id, savedFormData.definition_revision)
    const reconciled = reconcileSavedFormData({
      submittedData: savedFormData,
      serverForm,
      currentData: requestForm.data(),
    })
    workingFormStore.flushHistory?.()
    requestForm.update(reconciled.updates)
    workingFormStore.syncHistory?.()
    savedFormData = reconciled.persistedFormData
    if (reconciled.hasConcurrentEdits) {
      scheduleAutosave()
    } else {
      // Server normalization is already persisted, not a new author edit.
      satisfyPendingAutosave()
    }
    workingFormStore.forgetAiCompletions(aiCompletionIds)
    workingFormStore.markSaveSucceeded()
    autosaveBlockedByPlanLimit = false
    autosaveBlockedByTerminalFailure = false
    logEditorEvent('runSilentSave:success', {
      mode,
      responseFormId: response?.form?.id ?? null,
    })
    // A save that put a signature form live (the settings menu, or a
    // signature added to a live form) states the account's balance: the
    // cached workspace takes it, as after the publish button, which does the
    // same itself.
    if (mode !== 'publish' && response?.signed_allowance) {
      applySignedAllowanceToCache(
        editorQueryClient,
        response?.form?.workspace_id ?? requestForm.workspace_id,
        response.signed_allowance,
      )
      if (savedFormData?.visibility === 'public') {
        const savedFormId = response?.form?.id ?? requestForm.id ?? null
        noteSignedPublish(savedFormId)
        noteLiveSignatureForm(savedFormId)
      }
    }
    emit("on-save", savedFormData)
    if (mode !== 'silent') {
      emitFormSaved(response?.form, { isNew: false })
    }
    try {
      amplitude.logEvent("form_saved", {
        form_id: response.form.id,
        form_slug: response.form.slug,
        save_mode: mode,
      })
    } catch (error) {
      console.error("שגיאת אנליטיקה", error)
    }
    return response
  } catch (error) {
    if (!isCurrentEditorSession(requestSessionId)) return null
    // Keep a save that may have been written although nothing said so, and
    // let go of one the server has now answered for.
    if (sentSave && sentSave === unansweredSave) {
      if (!resendLeftSaveUnanswered(error, { deadlineExpired: deadline.expired })) unansweredSave = null
    } else if (sentSave && saveMayHaveLanded(error, { deadlineExpired: deadline.expired })) {
      unansweredSave = sentSave
    }
    // Plan-limit hard block: open the upgrade modal, mark the save as
    // gracefully blocked (NOT a generic failure), halt the autosave loop so
    // we don't reopen the modal on every keystroke, and swallow the error.
    // The mutation's composed onError already opened the modal; calling
    // handlePlanLimitError again is idempotent and protects against any
    // future refactor that detaches the mutation interceptor.
    if (isPlanLimitError(error)) {
      const code = extractPlanLimitPayload(error)?.code ?? null
      // A publish refused for the question cap refuses the publish, not the
      // draft: it still saves at any length. Say that, and keep autosave
      // going for whatever the refused request was carrying.
      if (mode === 'publish' && publishingDraft && code === 'fields_per_form') {
        handleEditorSavePlanLimit(error, { published: false })
        workingFormStore.markSaveSettled()
        autosaveBlockedByPlanLimit = false
        logEditorEvent('runSilentSave:fieldCapPublish', { mode, code }, 'warn')
        scheduleAutosave()
        return null
      }
      handleEditorSavePlanLimit(error, { published: form.value?.visibility !== 'draft' })
      workingFormStore.markSaveFailed('plan_limit', { planLimitCode: code })
      autosaveBlockedByPlanLimit = true
      logEditorEvent('runSilentSave:planLimit', { mode, code }, 'warn')
      return null
    }

    if (isEmailVerificationRequiredError(error)) {
      // The server refused a publish the account looked allowed to make (a
      // stale cached account, or a second tab). Like the question cap, that
      // refuses the publish and not the draft: autosave keeps the edits, and
      // the author gets the code step rather than a red "could not save".
      if (mode === 'publish' && publishingDraft) {
        workingFormStore.markSaveSettled()
        logEditorEvent('runSilentSave:emailVerificationPublish', { mode }, 'warn')
        scheduleAutosave()
        askForPublishVerification('server')
        return null
      }
      handleEmailVerificationError(error)
      workingFormStore.markSaveFailed('email_verification_required')
      logEditorEvent('runSilentSave:emailVerificationRequired', { mode }, 'warn')
      return null
    }

    const errorStatus = error?.response?.status || error?.status || error?.statusCode
    if (errorStatus === 401) {
      // The interceptor opens reauthentication. Keep this save visibly pending
      // and replay its exact intent once a fresh token is available.
      queueSaveAfterReauthentication(mode)
      logEditorEvent('runSilentSave:handled401', { mode }, 'warn')
      return null
    }
    if (isFormMissingError(error)) {
      handleMissingFormError(mode)
      return null
    }
    if (errorStatus === 422 && !isFormRevisionFailure(error)) {
      presentValidationSaveFailure(error.data, mode)
      logEditorEvent('runSilentSave:validationError', {
        mode,
        keys: Object.keys(error?.data || {}),
      }, 'warn')
      return null
    }
    const failure = presentSaveFailure(error, mode)
    logEditorEvent('runSilentSave:error', {
      mode,
      status: errorStatus || null,
      message: error?.message || null,
      kind: failure.kind,
      deadlineExpired: deadline.expired,
    }, 'error')
    // A save the network never answered in time is the connection, not our
    // code: the author is told and autosave retries on reconnect. A save our
    // code left hanging is still reported, by the watchdog below.
    if (!isExpectedSaveVerdict(failure) && !deadline.expired) captureException(error)
    throw error
  } finally {
    deadline.clear()
    if (activeSaveDeadline === deadline) activeSaveDeadline = null
    requestForm.busy = false
    if (isCurrentEditorSession(requestSessionId)) {
      savingMode.value = null

      // Enforce a terminal state only for this session. An older request must
      // not clear the save indicator or report a failure for its replacement.
      if (workingFormStore.isSaving) {
        workingFormStore.markSaveFailed('save_incomplete')
        logEditorEvent('runSilentSave:incomplete', { mode }, 'error')
      }

      logEditorEvent('runSilentSave:finished', { mode }, 'debug')
    }
  }
}

// Expose the silent-save pipeline to descendant components (e.g. the PDF
// preview's "Download PDF" button) so they can persist pending edits before
// triggering a side-effect that depends on the latest server-side state.
// Consumers should await the returned promise; a thrown error means the
// save failed and the caller MUST abort the dependent action. A null
// resolution means the save was skipped (no form id / already in flight)
// and the caller may proceed with the existing client state.
//
// In create mode (no `form.id` yet) we run a one-shot POST through the
// same createMutation as the navbar's primary CTA, but WITHOUT redirecting
// to the share page — the working form is rehydrated in place with the
// server-assigned id/slug/visibility so the caller (e.g. PDF download) can
// proceed against a freshly persisted record.
//
// `options.publish: true` is reserved for the editor's explicit publish action.
// Other descendants (including PDF export) call the default draft-safe path.
// We restore the previous visibility on failure so the navbar reflects reality.
// Formy: create the notification emails "Build with AI" wrote copy for. This
// can only happen after the first successful save, because an integration
// needs a form id. Failures are swallowed: the form itself saved fine, and the
// owner can always add a notification by hand.
const provisionAiNotifications = (newForm) => {
  // Only consume once we know there is an id to attach to. Consuming first
  // threw the copy away for good on a create that came back without a form,
  // and nothing calls this again - the next save takes the update path.
  if (!newForm?.id) return

  const notifications = pendingAiNotifications.consume()
  if (!notifications) return

  formsApi.ai.createNotifications(newForm.id, { notifications })
    .catch((error) => {
      logEditorEvent('aiNotifications:failed', { message: error?.message ?? null })
    })
}

const runSilentSaveOrCreate = async (mode = 'silent', options = {}) => {
  if (['conflict', 'unconfirmed'].includes(validationErrorResponse.value?.failure?.kind)) {
    if (mode !== 'silent') showValidationErrors()
    return null
  }
  const shouldPublish = options.publish === true
  const requestForm = form.value
  const requestSessionId = currentEditorSessionId()
  let revertVisibility = null
  if (shouldPublish && requestForm?.visibility === 'draft') {
    revertVisibility = requestForm.visibility
    requestForm.visibility = 'public'
  }

  const restoreOnFailure = () => {
    if (revertVisibility !== null && isCurrentEditorSession(requestSessionId)) {
      requestForm.visibility = revertVisibility
      revertVisibility = null
    }
  }

  if (requestForm?.id) {
    try {
      const response = await runSilentSave(mode)
      if (!response) restoreOnFailure()
      return response
    } catch (error) {
      restoreOnFailure()
      throw error
    }
  }

  if (!requestForm || requestForm.busy) {
    logEditorEvent('runSilentCreate:skip', {
      mode,
      reason: requestForm ? 'busy' : 'noForm',
    }, 'debug')
    restoreOnFailure()
    return null
  }
  if (mode !== 'silent') {
    satisfyPendingAutosave()
  }

  if (!formHasFields.value && requestForm.visibility !== 'draft') {
    logEditorEvent('runSilentCreate:skip:noFields', { mode }, 'debug')
    if (mode !== 'silent') guideToAddFirstField()
    restoreOnFailure()
    return null
  }
  if (blockSaveForPreflightIssues(requestForm, mode)) {
    restoreOnFailure()
    if (mode !== 'silent') {
      satisfyPendingAutosave()
    }
    return null
  }

  // Mirror saveFormCreate's workspace resolution + defaults so the server
  // sees the exact same payload it would for a normal create.
  const resolvedWorkspaceId = resolveCreateWorkspaceId(
    requestForm.workspace_id,
    workspace.value?.id,
  )
  if (!resolvedWorkspaceId) {
    logEditorEvent('runSilentCreate:skip:noWorkspace', { mode }, 'warn')
    const workspaceError = new Error('workspace_unresolved')
    presentSaveFailure(workspaceError, mode)
    restoreOnFailure()
    throw workspaceError
  }
  requestForm.workspace_id = resolvedWorkspaceId

  const defaultedData = setFormDefaults(requestForm.data())
  // Unlike fill(), update() also registers newly added defaults in live form data.
  requestForm.update(defaultedData)
  const createPayload = clonedeep(defaultedData)
  const aiCompletionIds = [...workingFormStore.pendingAiCompletionIds]
  const createRequestData = withAutoKeep(
    withPendingAutoNumberNext(withPendingAiCompletions(createPayload, aiCompletionIds)),
    { mode, autoKeepPending },
  )

  logEditorEvent('runSilentCreate:start', { mode, publish: shouldPublish })
  savingMode.value = mode
  workingFormStore.markSaveStarted()
  validationErrorResponse.value = null

  try {
    const response = await requestForm.mutate({
      mutateAsync: data => createMutation.mutateAsync({
        data,
        // Same exemption the update path gets: the first save of a new form is
        // still a save the author did not ask for.
        suppressPlanStripWarnings: mode === 'silent',
        suppressPublishGateWarnings: mode === 'publish',
      }),
    }, { data: createRequestData })
    if (!isCurrentEditorSession(requestSessionId)) return null
    const newForm = savedFormFromResponse(response)
    let hasConcurrentEdits = false
    let persistedFormData = createPayload
    if (newForm) {
      const currentFormData = requestForm.data()
      const reconciled = reconcileCreatedFormData({
        submittedData: createPayload,
        serverForm: newForm,
        currentData: currentFormData,
      })
      persistedFormData = reconciled.persistedFormData
      hasConcurrentEdits = reconciled.hasConcurrentEdits

      // Rehydrate the working form with the server response (id, slug,
      // share_url, visibility …) so subsequent saves go through the
      // update path and any consumer reading `form.value.id` sees a real
      // identifier. Preserve any fields edited while the request was in
      // flight; those remain dirty and are saved again after route promotion.
      workingFormStore.set(useForm(reconciled.nextFormData), { preserveHistory: true })
      workingFormStore.forgetAiCompletions(aiCompletionIds)
      workingFormStore.setPendingAutoNumberNext(null)
    }
    workingFormStore.markSaveSucceeded()
    autosaveBlockedByPlanLimit = false
    autosaveBlockedByTerminalFailure = false
    autoKeepPending = false
    provisionAiNotifications(newForm)
    emit('on-save', persistedFormData)
    if (mode !== 'silent') {
      emitFormSaved(newForm, { isNew: true })
    }
    try {
      amplitude.logEvent('form_saved', {
        form_id: newForm?.id ?? null,
        form_slug: newForm?.slug ?? null,
        save_mode: `${mode}:create${shouldPublish ? ':publish' : ''}`,
      })
    } catch (error) {
      console.error('שגיאת אנליטיקה', error)
    }
    logEditorEvent('runSilentCreate:success', {
      mode,
      publish: shouldPublish,
      responseFormId: newForm?.id ?? null,
    })

    // Swap /forms/create → /forms/{slug}/edit in place so the URL reflects
    // that the form is now persisted. We use replace (not push) so the
    // browser back button doesn't return the user to the empty create
    // page. The edit route's TanStack query rehydrates working_form from
    // the server response, which matches what we just wrote. A publish that
    // the server soft-kept as draft needs the same promotion; otherwise a
    // create-route reset can bind the editor back to the original template.
    const shouldPromoteCreateRoute = !props.isEdit && !props.isGuest && newForm?.slug
      && (!shouldPublish || newForm.visibility !== 'public')
    if (shouldPromoteCreateRoute) {
      try {
        await useRouter().replace({
          name: 'forms-slug-edit',
          params: { slug: newForm.slug },
        })
        if (hasConcurrentEdits && isCurrentEditorSession(requestSessionId)) {
          await nextTick()
          scheduleAutosave()
        }
      } catch (navError) {
        logEditorEvent('runSilentCreate:navReplaceFailed', {
          message: navError?.message || null,
        }, 'warn')
      }
    }
    return response
  } catch (error) {
    if (!isCurrentEditorSession(requestSessionId)) return null
    // Plan-limit hard block on first POST: open the upgrade modal and revert
    // any optimistic visibility flip. Treated as a graceful block, not a
    // crash — no Sentry, no generic toast.
    if (isPlanLimitError(error)) {
      handleEditorSavePlanLimit(error, { published: form.value?.visibility !== 'draft' })
      const code = extractPlanLimitPayload(error)?.code ?? null
      workingFormStore.markSaveFailed('plan_limit', { planLimitCode: code })
      autosaveBlockedByPlanLimit = true
      logEditorEvent('runSilentCreate:planLimit', { mode, code }, 'warn')
      restoreOnFailure()
      return null
    }

    if (isEmailVerificationRequiredError(error)) {
      handleEmailVerificationError(error)
      workingFormStore.markSaveFailed('email_verification_required')
      logEditorEvent('runSilentCreate:emailVerificationRequired', { mode }, 'warn')
      restoreOnFailure()
      return null
    }

    const errorStatus = error?.response?.status || error?.status || error?.statusCode
    if (errorStatus === 401) {
      queueSaveAfterReauthentication(mode, { publish: shouldPublish })
      logEditorEvent('runSilentCreate:handled401', { mode }, 'warn')
      restoreOnFailure()
      return null
    }
    if (errorStatus === 422) {
      presentValidationSaveFailure(error.data, mode)
      logEditorEvent('runSilentCreate:validationError', {
        mode,
        keys: Object.keys(error?.data || {}),
      }, 'warn')
      restoreOnFailure()
      return null
    }
    const failure = presentSaveFailure(error, mode)
    logEditorEvent('runSilentCreate:error', {
      mode,
      status: errorStatus || null,
      message: error?.message || null,
      kind: failure.kind,
    }, 'error')
    if (!isExpectedSaveVerdict(failure)) captureException(error)
    restoreOnFailure()
    throw error
  } finally {
    requestForm.busy = false
    if (isCurrentEditorSession(requestSessionId)) {
      savingMode.value = null

      if (workingFormStore.isSaving) {
        workingFormStore.markSaveFailed('save_incomplete')
        logEditorEvent('runSilentCreate:incomplete', { mode }, 'error')
      }

      logEditorEvent('runSilentCreate:finished', { mode }, 'debug')
    }
  }
}

provide('formy:editor:silentSave', (mode = 'silent', options = {}) => runSilentSaveOrCreate(mode, options))

// Lets a block deep in the preview open the settings modal on its own tab —
// today the bot-protection block, whose only configuration (which CAPTCHA
// provider) lives under Security. The navbar owns the modal, so the reference
// is passed down rather than the state lifted up.
provide('formy:editor:openSettings', (tab) => formEditorNavbarRef.value?.openSettingsModal(tab))

// Formy MVP (Phase 5B): manual save triggered by Cmd/Ctrl+S. Stays on the editor.
const manualSave = () => {
  if (props.isGuest) {
    saveForm()
    return
  }
  if (!props.isEdit || !form.value?.id) {
    runSilentSaveOrCreate('manual').catch(() => { /* surfaced via save-state indicator */ })
    return
  }
  const { getLogicErrors } = useFormLogic()
  logicErrors.value = getLogicErrors(form.value.properties, t)
  if (logicErrors.value.length > 0) {
    pendingSaveIntent.value = 'manual'
    showLogicConfirmationModal.value = true
    return
  }
  runSilentSave('manual').catch(() => { /* surfaced via save-error dialog */ })
}

// Publish-as-Milestone: dispatcher for the navbar's primary CTA. Both the
// 'publish' (draft -> public) and 'save' (already public/closed) intents now
// route through publishForm so a successful click always lands the user on the
// share page. Visibility is only flipped for drafts; the keyboard shortcut
// (Cmd/Ctrl+S → manualSave) keeps the silent, in-place save behaviour.
//
// In create / guest mode the form has no id yet, so publishForm() would
// silently no-op (its `!props.isEdit || !form.value?.id` guard). Route those
// cases through the legacy saveForm() pipeline which handles
// create/guest-specific logic confirmation, redirect to the new edit URL,
// and the share-page hand-off after the first successful POST.
// The owner confirmed publishing in the assistant's card: the same button,
// pressed for them, so every check and question it has still comes first.
const publishFromChat = () => {
  aiChatOpen.value = false
  onPrimaryCta()
}

const onPrimaryCta = () => {
  if (guideToAddFirstField()) return
  if (props.isGuest) {
    saveForm()
    return
  }
  publishForm()
}

// Publish-as-Milestone: persist current edits and route to the share page.
// For drafts this also flips visibility draft -> public in the same PUT so the
// transition is atomic. On failure for a draft the visibility is reverted
// locally so the navbar CTA reflects reality.
const publishForm = async (options = {}) => {
  if (props.isGuest || !form.value) return

  // Over the question cap the server would refuse; explain the two ways
  // forward instead. The dialog says the draft is saved, so it is saved
  // first: the draft kept on arrival may not have landed yet, and the last
  // edits may still be waiting for autosave.
  if (fieldCapOverage.value) {
    if (!form.value.id || autosavePendingTimer || autosaveDirtySinceLastSave) {
      satisfyPendingAutosave()
      const saved = await runSilentSaveOrCreate('manual')
      if (!saved || !form.value?.id) return
    }
    showFieldCapDialog.value = true
    return
  }

  // Not verified yet: keep the draft, then ask for the code. Saved first for
  // the same reason as above: the dialog says the draft is saved.
  if (options?.verified !== true && form.value.visibility === 'draft' && needsEmailVerification()) {
    if (!form.value.id || autosavePendingTimer || autosaveDirtySinceLastSave) {
      satisfyPendingAutosave()
      const saved = await runSilentSaveOrCreate('manual')
      if (!saved || !form.value?.id) return
    }
    askForPublishVerification('preflight')
    return
  }

  const publishFormValue = form.value
  const publishSessionId = currentEditorSessionId()

  const { getLogicErrors } = useFormLogic()
  logicErrors.value = getLogicErrors(publishFormValue.properties, t)
  if (logicErrors.value.length > 0) {
    pendingSaveIntent.value = 'publish'
    showLogicConfirmationModal.value = true
    return
  }

  // Last before anything changes: a signature form while the balance is low
  // or spent says what that means and offers the next step. The draft stays
  // a draft unless the author publishes anyway (or starts the trial).
  if (options?.signedAllowanceConfirmed !== true && publishFormValue.visibility === 'draft') {
    if (signedPublishCheckPending) return
    signedPublishCheckPending = true
    let decision
    try {
      decision = await confirmSignedPublish({
        form: publishFormValue,
        workspace: formPlanWorkspace(publishFormValue, workspace.value),
        surface: 'editor',
      })
    } finally {
      signedPublishCheckPending = false
    }
    if (!isCurrentEditorSession(publishSessionId) || form.value !== publishFormValue) return
    if (decision !== 'publish') return
  }

  const isPublishing = publishFormValue.visibility === 'draft'
  const previousVisibility = publishFormValue.visibility
  workingFormStore.setPublishInFlight(true)
  publishingDraft = isPublishing
  if (isPublishing) publishFormValue.visibility = 'public'

  try {
    const response = publishFormValue.id
      ? await runSilentSave('publish')
      : await runSilentSaveOrCreate('publish', { publish: true })
    if (!isCurrentEditorSession(publishSessionId)) return
    if (response) {
      // Reflect any server-side adjustments (slug, share_url) on the working
      // form so subsequent actions read fresh values.
      const updated = response.form ?? response
      if (updated?.share_url) form.value.share_url = updated.share_url
      if (updated?.slug) form.value.slug = updated.slug
      if (updated?.visibility) form.value.visibility = updated.visibility
      // Public create attempts can be soft-coerced to draft by email
      // verification or active-form limits. Stay in the editor in that case
      // and say why: the save's own warning toasts are suppressed for publish.
      if (isPublishing && updated?.visibility !== 'public') {
        // Publish was attempted but the server kept the form as a draft. This
        // is the measurable half of the draft cliff — without it a blocked
        // publish is indistinguishable from a user who simply never tried.
        const blockedReason = publishBlockedReason(response)
        amplitude.logEvent('form_publish_blocked', {
          form_id: updated?.id ?? form.value?.id ?? null,
          resulting_visibility: updated?.visibility ?? null,
          blocked_reason: blockedReason,
        })
        emit('on-save', form.value.data())
        explainBlockedPublish(response)
        return
      }
      if (isPublishing) {
        amplitude.logEvent('form_published', {
          form_id: updated?.id ?? form.value?.id ?? null,
          form_slug: updated?.slug ?? form.value?.slug ?? null,
          fields_count: Array.isArray(form.value?.properties)
            ? form.value.properties.length
            : null,
        })
        expectTrial(form.value, updated?.id ?? form.value?.id ?? null)
      }
      // The account's signed-document balance, stated by the server when a
      // signature form went live: the share page reads it from the cache.
      if (response?.signed_allowance) {
        applySignedAllowanceToCache(
          editorQueryClient,
          updated?.workspace_id ?? form.value?.workspace_id ?? workspace.value?.id,
          response.signed_allowance,
        )
        if (isPublishing) noteSignedPublish(updated?.id ?? form.value?.id ?? null)
      }
      // Land the user on the share page so they can immediately distribute the
      // form. Silent / autosave flows go through runSilentSave directly and
      // must NEVER navigate — this redirect only fires for explicit CTA clicks.
      const targetSlug = updated?.slug ?? form.value.slug
      if (targetSlug) {
        useRouter().push({
          name: 'forms-slug-show-share',
          params: { slug: targetSlug },
        })
      }
    } else if (isPublishing) {
      // runSilentSave returned null on a handled 401/422 — revert locally.
      publishFormValue.visibility = previousVisibility
    }
  } catch (error) {
    if (!isCurrentEditorSession(publishSessionId)) return
    if (isPublishing) publishFormValue.visibility = previousVisibility
    logEditorEvent('publishForm:error', {
      message: error?.message || null,
    }, 'error')
  } finally {
    publishingDraft = false
    if (isCurrentEditorSession(publishSessionId)) {
      workingFormStore.setPublishInFlight(false)
    }
  }
}

// Legacy entry point retained for the create flow + validation-error replay.
// In edit mode it now delegates to manualSave() to keep behavior consistent.
const saveForm = () => {
  if (props.isEdit) {
    manualSave()
    return
  }

  // Create / guest flow unchanged.
  satisfyPendingAutosave()
  const defaultedData = setFormDefaults(form.value.data())
  form.value.update(defaultedData)

  const { getLogicErrors } = useFormLogic()
  logicErrors.value = getLogicErrors(form.value.properties, t)

  if (logicErrors.value.length > 0) {
    pendingSaveIntent.value = 'create'
    showLogicConfirmationModal.value = true
    return
  }

  proceedWithSave()
}

const proceedWithSave = () => {
  if (logicErrors.value.length > 0) {
    const { validatePropertiesLogic } = useFormLogic()
    form.value.properties = validatePropertiesLogic(form.value.properties)
  }

  if (props.isGuest) {
    saveFormGuest()
  } else if (props.isEdit) {
    pendingSaveIntent.value = null
    runSilentSave('manual').catch(() => {})
  } else {
    saveFormCreate()
  }
}

const handleLogicConfirmationCancel = () => {
  showLogicConfirmationModal.value = false
  pendingSaveIntent.value = null
}

const handleLogicConfirmationConfirm = () => {
  showLogicConfirmationModal.value = false
  const confirmedIntent = pendingSaveIntent.value
  pendingSaveIntent.value = null

  if (logicErrors.value.length > 0) {
    const { validatePropertiesLogic } = useFormLogic()
    form.value.properties = validatePropertiesLogic(form.value.properties)
    logicErrors.value = []
  }

  if (confirmedIntent === 'publish') {
    publishForm()
    return
  }
  if (confirmedIntent === 'manual') {
    manualSave()
    return
  }
  proceedWithSave()
}

const saveFormEdit = () => {
  // Formy MVP (Phase 5D): kept as a thin alias for any external caller that
  // still invokes the legacy save pathway (e.g. tests, defineExpose). New code
  // should prefer manualSave / runSilentSave directly so the
  // editor never force-navigates away from itself on save.
  manualSave()
}

const saveFormCreate = () => {
  if (['conflict', 'unconfirmed'].includes(validationErrorResponse.value?.failure?.kind)) {
    showValidationErrors()
    return
  }
  if (form.value.id) {
    manualSave()
    return
  }
  if (form.value.busy) return
  // Cancel only the autosave queued before this explicit create. Edits made
  // while the request is running schedule a new autosave and must remain dirty.
  satisfyPendingAutosave()
  // Empty-form guard: the guest login → auto-create hand-off calls this directly
  // (bypassing the navbar dispatchers), so guide the user here too rather than
  // firing a POST the backend rejects with a cryptic 422.
  if (guideToAddFirstField()) return
  if (blockSaveForPreflightIssues(form.value, 'manual')) return
  // Attach workspace ID before sending. Guest/login handoff and the
  // navbar's "publish" CTA can both fire before workspace hydration
  // settles (especially right after a hard reload of /forms/create).
  // Instead of failing the save, we queue it and replay automatically
  // the moment the workspaces query resolves.
  const resolvedWorkspaceId = resolveCreateWorkspaceId(
    form.value.workspace_id,
    workspace.value?.id,
  )
  if (!resolvedWorkspaceId) {
    if (pendingCreateHydrationCleanup) return
    const hydrationForm = form.value
    const hydrationSessionId = currentEditorSessionId()
    useAlert().warning(t('editor.save.workspace_loading'))
    pendingCreateHydrationCleanup = waitForWorkspaceHydration({
      getWorkspaceId: () => workspace.value?.id,
      watchWorkspaceId: (onWorkspaceReady) => watch(
        () => workspace.value?.id,
        (id) => { if (id) onWorkspaceReady(id) },
      ),
      onWorkspaceReady: (workspaceId) => {
        pendingCreateHydrationCleanup = null
        if (!isCurrentEditorSession(hydrationSessionId) || form.value !== hydrationForm) return
        hydrationForm.workspace_id = workspaceId
        saveFormCreate()
      },
      onTimeout: () => {
        if (!isCurrentEditorSession(hydrationSessionId) || form.value !== hydrationForm) return
        presentSaveFailure(new Error('workspace_unresolved'), 'manual')
      },
    })
    return
  }
  form.value.workspace_id = resolvedWorkspaceId
  validationErrorResponse.value = null
  const requestForm = form.value
  const requestSessionId = currentEditorSessionId()
  const aiCompletionIds = [...workingFormStore.pendingAiCompletionIds]
  // The complete payload the silent create sends: a working form that arrived
  // without its appearance settings was refused, and the author's explicit
  // save failed with a 422 they could not act on (FORMY-PHP-4Z).
  const defaultedData = setFormDefaults(requestForm.data())
  requestForm.update(defaultedData)
  const submittedData = clonedeep(defaultedData)
  const createRequestData = withPendingAutoNumberNext(withPendingAiCompletions(submittedData, aiCompletionIds))

  return requestForm.mutate({
    mutateAsync: data => createMutation.mutateAsync({ data }),
  }, { data: createRequestData }).then((response) => {
    if (!isCurrentEditorSession(requestSessionId)) return
    const newForm = savedFormFromResponse(response)
    const reconciled = reconcileCreatedFormData({
      submittedData,
      serverForm: newForm,
      currentData: requestForm.data(),
    })
    workingFormStore.set(useForm(reconciled.nextFormData), { preserveHistory: true })
    workingFormStore.forgetAiCompletions(aiCompletionIds)
    workingFormStore.setPendingAutoNumberNext(null)
    workingFormStore.markSaveSucceeded()
    emit("on-save", reconciled.persistedFormData)
    emitFormSaved(newForm, { isNew: true })
    createdFormSlug.value = newForm.slug

    try{
      // Analytics / alerts
      amplitude.logEvent("form_created", {
        form_id: newForm.id,
        form_slug: newForm.slug,
      })
      crisp.pushEvent("form_created", {
        form_id: newForm.id,
        form_slug: newForm.slug,
      })
    } catch (error) {
      console.error("שגיאת אנליטיקה", error)
    }
    // A new draft lands on the share page's ready step, which says what a
    // draft is and how to send it; a toast saying it again only competes.
    const cleaned = Object.keys(response.form?.cleanings || {}).length > 0
    if (cleaned || reconciled.hasConcurrentEdits || newForm.visibility !== 'draft') {
      displayFormModificationAlert(response)
    }

    if (reconciled.hasConcurrentEdits) {
      return useRouter().push({
        name: 'forms-slug-edit',
        params: { slug: newForm.slug },
      }).then(() => {
        if (isCurrentEditorSession(requestSessionId)) scheduleAutosave()
      })
    }
    return useRouter().push({
      name: "forms-slug-show-share",
      params: {
        slug: createdFormSlug.value,
        new_form: response.users_first_form ?? false,
      },
    })
  }).catch((error) => {
    if (!isCurrentEditorSession(requestSessionId)) return
    // Plan-limit hard block (HTTP 403 with structured payload): open the
    // scenario-aware upgrade modal instead of a scary generic toast. The
    // mutation's composed onError already routed this through
    // handlePlanLimitError, but we call it again defensively (it's
    // idempotent — opens the same shared SubscriptionModal) so the FE
    // never falls through to the generic error path on a plan limit.
    if (isPlanLimitError(error)) {
      handleEditorSavePlanLimit(error, { published: form.value?.visibility !== 'draft' })
      logEditorEvent('saveFormCreate:planLimit', {
        code: extractPlanLimitPayload(error)?.code ?? null,
      }, 'warn')
      return
    }

    if (isEmailVerificationRequiredError(error)) {
      handleEmailVerificationError(error)
      logEditorEvent('saveFormCreate:emailVerificationRequired', {}, 'warn')
      return
    }

    console.error("שגיאה בשמירת הטופס", error)

    // Check for 401 errors - these are handled by the HTTP interceptor
    const errorStatus = error?.response?.status || error?.status || error?.statusCode
    if (errorStatus === 401) {
      // Token expiry is handled by the HTTP interceptor (opens QuickRegister modal)
      queueSaveAfterReauthentication('legacy-create')
      return
    }

    if (errorStatus === 422) {
      presentValidationSaveFailure(error.data, 'manual')
    } else {
      presentSaveFailure(error, 'manual')
      captureException(error)
    }
  }).finally(() => {
    requestForm.busy = false
  })
}

const saveFormGuest = () => {
  emit("openRegister")
}

// Signed in again, or the token this tab sends usable again (a new one over a session a changed browser
// view kept, or its refusal lifted, composables/useRefusedToken.js): the save a 401 held is replayed.
const { usableToken } = useRefusedToken()
watch(() => [isAuthenticated.value, usableToken.value], async (now, before) => {
  if (!signedInAgain(now, before) || !pendingReauthenticationSave) return

  const pendingSave = pendingReauthenticationSave
  pendingReauthenticationSave = null
  await nextTick()

  if (!isCurrentEditorSession(pendingSave.editorSessionId)) return

  logEditorEvent('save:replayingAfterReauthentication', {
    mode: pendingSave.mode,
  })

  if (pendingSave.mode === 'publish') {
    await publishForm()
    return
  }

  if (pendingSave.mode === 'legacy-create') {
    saveFormCreate()
    return
  }

  runSilentSaveOrCreate(pendingSave.mode, pendingSave.options)
    .catch(() => { /* the save recovery UI owns subsequent failures */ })
})

// Formy MVP (Phase 5D): debounced autosave.
//
// Design choices (see plan.md Phase 5D):
//   * 2s trailing debounce keeps the worst-case request rate well under the
//     backend PUT throttle (config/formy.php: 120/min). Typical typing bursts
//     resolve in a single save.
//   * In-flight coalescing: if a save is already running when the timer fires,
//     skip this tick — any newer edits will bump the dirty flag and re-fire.
//   * A 1000 ms boot grace ignores the deep-watch fire that happens when the
//     form payload is first set into the working_form store.
//
// Authenticated create mode keeps a private draft as soon as there is
// something to keep: a generated, template or demo form when the editor opens
// (see onMounted), a blank form on its first content change. Guest mode still
// requires the explicit registration flow.
let autosavePendingTimer = null
let autosaveInFlight = false
let autosaveDirtySinceLastSave = false
let autosaveDeferredWhileBusy = false
let autosaveBootGraceUntil = 0
let autosaveBootGraceTimer = null
let autosaveHandledSessionId = null
let autosaveHandledThroughRevision = -1
// The form opened with content and nobody has edited it yet, so the create the
// editor starts by itself is an auto-keep (see `withAutoKeep`).
let autoKeepPending = false

const satisfyPendingAutosave = () => {
  if (autosavePendingTimer) {
    clearTimeout(autosavePendingTimer)
    autosavePendingTimer = null
  }
  autosaveDirtySinceLastSave = false
  autosaveDeferredWhileBusy = false
  autosaveHandledSessionId = currentEditorSessionId()
  autosaveHandledThroughRevision = workingFormStore.contentRevision
}
// Set to true once a save fails because the workspace is over a plan limit.
// We pause autosave entirely so editing the form does not reopen the upgrade
// modal on every debounce tick. The flag clears on the next successful
// manual save (e.g. after the user upgrades) via markSaveSucceeded, or by
// itself once a form over its field cap fits again (see below).
let autosaveBlockedByPlanLimit = false
// True while publishForm is turning a draft public. A publish refused for the
// question cap refuses only that, so its handling must not reach the "share"
// save of a form that is already live, which goes through the same mode.
let publishingDraft = false
// Set to true once a save 404s because the form no longer exists (deleted in
// another tab / by a teammate). Terminal for this editor session: there is no
// id left to write to, so retrying only produces more dead requests.
let autosaveBlockedByMissingForm = false
// Set to true once a save fails with a non-retryable classification (see
// `presentSaveFailure`). Terminal for this editor session: the same request
// would fail the same way. Cleared on any successful save, so a transient
// mis-classification can never wedge the editor permanently.
let autosaveBlockedByTerminalFailure = false

const AUTOSAVE_DEBOUNCE_MS = 2000

const replayDeferredAutosave = () => {
  if (!editorSessionActive) return
  if (!autosaveDeferredWhileBusy) return
  if (!autosaveDirtySinceLastSave || autosaveBlockedByPlanLimit || autosaveBlockedByMissingForm || autosaveBlockedByTerminalFailure) {
    autosaveDeferredWhileBusy = false
    return
  }
  if (autosaveInFlight || form.value?.busy) return

  autosaveDeferredWhileBusy = false
  logEditorEvent('scheduleAutosave:replayDeferred', {}, 'debug')
  scheduleAutosave()
}

const scheduleAutosave = () => {
  if (!editorSessionActive) return
  if (props.isGuest) {
    logEditorEvent('scheduleAutosave:skip:guest', {}, 'debug')
    return
  }
  const canCreateDraft = !props.isEdit && !form.value?.id
  if (!props.isEdit && !canCreateDraft) {
    logEditorEvent('scheduleAutosave:skip:notEditable', {}, 'debug')
    return
  }
  if (autosaveBlockedByPlanLimit) {
    // The workspace is over its plan limit — the upgrade modal is already
    // surfaced. Don't keep retrying on every keystroke and don't reopen it.
    logEditorEvent('scheduleAutosave:skip:planLimitBlocked', {}, 'debug')
    return
  }
  if (autosaveBlockedByMissingForm) {
    // The form was deleted out from under this editor; the alert already told
    // the user. Every further attempt would 404 against the same dead id.
    logEditorEvent('scheduleAutosave:skip:formMissing', {}, 'debug')
    return
  }
  if (autosaveBlockedByTerminalFailure) {
    // The last save failed in a way that cannot succeed on retry (permission
    // revoked, payload rejected outright, ...). The user has already been
    // shown the reason; re-sending would only repeat it.
    logEditorEvent('scheduleAutosave:skip:terminalFailure', {}, 'debug')
    return
  }
  if (Date.now() < autosaveBootGraceUntil) {
    autosaveDirtySinceLastSave = true
    if (autosaveBootGraceTimer) clearTimeout(autosaveBootGraceTimer)
    autosaveBootGraceTimer = setTimeout(() => {
      autosaveBootGraceTimer = null
      scheduleAutosave()
    }, autosaveBootGraceUntil - Date.now())
    logEditorEvent('scheduleAutosave:skip:bootGrace', {
      now: Date.now(),
      autosaveBootGraceUntil,
    }, 'debug')
    return
  }

  autosaveDirtySinceLastSave = true
  logEditorEvent('scheduleAutosave:markDirty', {
    debounceMs: AUTOSAVE_DEBOUNCE_MS,
  }, 'debug')

  if (autosavePendingTimer) clearTimeout(autosavePendingTimer)
  autosavePendingTimer = setTimeout(async () => {
    autosavePendingTimer = null
    if (!editorSessionActive) return
    logEditorEvent('scheduleAutosave:timerFired', {
      autosaveDirtySinceLastSave,
      autosaveInFlight,
      formBusy: !!form.value?.busy,
    }, 'debug')
    if (!autosaveDirtySinceLastSave) {
      logEditorEvent('scheduleAutosave:skip:notDirty', {}, 'debug')
      return
    }
    if (autosaveInFlight) {
      autosaveDeferredWhileBusy = true
      logEditorEvent('scheduleAutosave:skip:inFlight', {}, 'debug')
      return
    }
    if (form.value?.busy) {
      autosaveDeferredWhileBusy = true
      logEditorEvent('scheduleAutosave:skip:formBusy', {}, 'debug')
      return
    }
    autosaveInFlight = true
    autosaveDirtySinceLastSave = false
    logEditorEvent('scheduleAutosave:runSave', { createDraft: !form.value?.id })
    try {
      if (form.value?.id) {
        await runSilentSave('silent')
      } else {
        await runSilentSaveOrCreate('silent')
      }
    } catch {
      // Leave the dirty flag true so the next edit retries; save-state indicator
      // already reflects the failure via workingFormStore.saveError.
      autosaveDirtySinceLastSave = true
      logEditorEvent('scheduleAutosave:runSilentSaveFailed', {
        autosaveDirtySinceLastSave,
      }, 'warn')
    } finally {
      autosaveInFlight = false
      logEditorEvent('scheduleAutosave:finished', {
        autosaveDirtySinceLastSave,
      }, 'debug')
      replayDeferredAutosave()
    }
  }, AUTOSAVE_DEBOUNCE_MS)
}

// Autosave used to watch `form.value.data()` deeply, which rebuilt the whole
// form payload and re-traversed every block and field option on each mutation —
// duplicating the traversal Pinia already does for the store. The history
// plugin now publishes a revision that only moves when the tracked content
// really changed, so this is a cheap integer watch.
watch(
  () => workingFormStore.contentRevision,
  (revision) => {
    if (!form.value || props.isGuest) return
    // The store-population fire inside the boot grace is not an edit.
    if (Date.now() >= autosaveBootGraceUntil) autoKeepPending = false
    if (
      autosaveHandledSessionId === currentEditorSessionId()
      && revision <= autosaveHandledThroughRevision
    ) {
      logEditorEvent('scheduleAutosave:skip:coveredByExplicitSave', { revision }, 'debug')
      return
    }
    scheduleAutosave()
  },
)

watch(
  () => form.value?.busy,
  (busy, wasBusy) => {
    if (wasBusy && !busy) replayDeferredAutosave()
  }
)

// A form over its field cap - a long document copied whole, most often -
// stops autosave until it fits. Nothing else would start it again: the owner
// removes the extra questions, or upgrades, and the form would go on sitting
// unsaved behind a status that no longer applied. So the moment the count
// fits, autosave resumes by itself.
watch(
  () => workingFormStore.saveError === 'plan_limit'
    && workingFormStore.planLimitCode === 'fields_per_form'
    && !fieldLimitOverage(form.value?.properties, form.value, workspace.value, planMatrix.value),
  (fits) => {
    if (!fits || !autosaveBlockedByPlanLimit) return
    autosaveBlockedByPlanLimit = false
    logEditorEvent('autosave:planLimitLifted', { code: 'fields_per_form' })
    scheduleAutosave()
  },
)

// A form that reaches this editor already refused by the plan - kept across
// a checkout and brought back - is owed the save it never got, and no edit
// will ask for it: try it once. Unless it plainly still has more questions
// than the plan allows (back from checkout without paying), where trying
// would only reopen the upgrade prompt; the watcher above saves it the
// moment it fits.
const retryAfterPlanLimit = () => {
  const stillOverFieldCap = workingFormStore.planLimitCode === 'fields_per_form'
    && Boolean(fieldLimitOverage(form.value?.properties, form.value, workspace.value, planMatrix.value))
  if (stillOverFieldCap) {
    autosaveBlockedByPlanLimit = true
    logEditorEvent('autosave:stillOverFieldCap', {})
    return
  }
  logEditorEvent('autosave:retryAfterPlanLimit', {})
  scheduleAutosave()
}

// Brought back into an editor already on screen (the edit route mounts the
// editor before its form loads). This editor's own refusals set the block
// before this runs, so they pass straight through.
watch(
  () => workingFormStore.saveError === 'plan_limit',
  (refused) => {
    if (!refused || autosaveBlockedByPlanLimit || !form.value) return
    retryAfterPlanLimit()
  },
)

watch(
  () => form.value?.id,
  () => {
    logEditorEvent('watch:formId:changed', {
      nextFormId: form.value?.id ?? null,
    })
    openDefaultAddSidebarForEdit()
  },
  { immediate: true }
)

// Formy: save-stuck watchdog. The "שומרים..." indicator is driven by
// working_form.isSaving; if a save ever leaves that flag stuck true (a hung
// request, or — historically — an undo that restored a mid-save snapshot) the
// user is trapped on an endless spinner with no way out. We must not let that
// fail silently: after a generous timeout we (1) report it to Sentry so the
// class of bug stays visible in production, and (2) self-heal the UI back to a
// retryable error state so the user is never stuck. A slow-but-real save that
// resolves later simply flips the pill to saved/failed, correcting the recovery.
const SAVE_WATCHDOG_MS = 20000
let saveWatchdogTimer = null
// The deadline of the save in flight, so the watchdog's self-heal can end its
// request too; the save clears it when it settles.
let activeSaveDeadline = null
// A save that may have been written although its answer never came back, with
// what it sent; runSilentSave sends it again before the next save.
let unansweredSave = null

// A backgrounded tab is not a stuck save. Mobile Safari suspends timers and
// tears down in-flight fetches when the user switches away, so a save that was
// perfectly healthy comes back with a promise that will never settle and a
// timer that fires the moment the tab is restored. Reported as-is that is
// indistinguishable from a genuine hang, and it is the more common of the two.
//
// So the window only counts time the document was actually visible and running:
// hiding the tab, or a page freeze, restarts it. The self-heal still runs either way — the user gets their
// editor back — but Sentry only hears about saves that stalled with the tab in
// front of the user, which is the case that means our code is at fault.
let saveWatchdogInterrupted = false

const noteSaveWatchdogInterruption = (event) => {
  if (event?.type === 'freeze' || document.visibilityState === 'hidden') {
    saveWatchdogInterrupted = true
  }
}

const clearSaveWatchdog = () => {
  if (saveWatchdogTimer) {
    clearTimeout(saveWatchdogTimer)
    saveWatchdogTimer = null
  }
  saveWatchdogInterrupted = false
  if (import.meta.client) {
    document.removeEventListener('visibilitychange', noteSaveWatchdogInterruption)
    document.removeEventListener('freeze', noteSaveWatchdogInterruption)
  }
}

watch(
  () => workingFormStore.isSaving,
  (saving) => {
    clearSaveWatchdog()
    if (saveErrorFocusTimer) {
      clearTimeout(saveErrorFocusTimer)
      saveErrorFocusTimer = null
    }
    if (!saving || !import.meta.client) return

    document.addEventListener('visibilitychange', noteSaveWatchdogInterruption)
    document.addEventListener('freeze', noteSaveWatchdogInterruption)
    saveWatchdogInterrupted = document.visibilityState === 'hidden'

    const armSaveWatchdog = () => {
      const armedAt = Date.now()
      saveWatchdogTimer = setTimeout(() => {
        saveWatchdogTimer = null
        if (!workingFormStore.isSaving) {
          clearSaveWatchdog()
          return
        }
        // The tab was away or the page was frozen for part of this window, so
        // we never observed a full timeout with the editor running. Start the
        // clock over. See lib/forms/saveWatchdog.js.
        const verdict = saveWatchdogVerdict({
          timeoutMs: SAVE_WATCHDOG_MS,
          elapsedMs: Date.now() - armedAt,
          interrupted: saveWatchdogInterrupted,
          hidden: document.visibilityState === 'hidden',
        })
        if (verdict === 'rearm') {
          saveWatchdogInterrupted = false
          armSaveWatchdog()
          return
        }
        reportStuckSave()
      }, SAVE_WATCHDOG_MS)
    }

    armSaveWatchdog()
  },
)

const reportStuckSave = () => {
  const context = {
    formId: form.value?.id ?? null,
    savingMode: savingMode.value,
    isEdit: props.isEdit,
    isGuest: props.isGuest,
    route: route.fullPath,
    propertiesCount: Array.isArray(form.value?.properties)
      ? form.value.properties.length
      : null,
    timeoutMs: SAVE_WATCHDOG_MS,
  }

  addBreadcrumb({
    category: 'editor.save',
    level: 'error',
    message: 'save-watchdog: isSaving stuck past timeout',
    data: context,
  })
  withScope((scope) => {
    scope.setTag('editor.save_stuck', 'true')
    scope.setContext('editor_save', context)
    // Pinned so the issue groups on the fact, not on whichever frames the
    // bundler happened to produce for the timeout callback.
    scope.setFingerprint(['editor-save-stuck'])
    scope.setLevel('error')
    captureException(
      new NamedDiagnosticError(
        'EditorSaveStuck',
        'Editor save appears stuck (isSaving true past watchdog timeout)',
      ),
    )
  })
  logEditorEvent('saveWatchdog:stuck', context, 'error')

  // Self-heal: drop the blocking "saving" state so the user regains control
  // and the save-state pill offers a retry instead of spinning forever. Ending
  // the request too releases the form's `busy`, which would otherwise keep
  // skipping every autosave until that request settled.
  workingFormStore.markSaveFailed('timeout')
  activeSaveDeadline?.expire()
  useAlert().error(t('editor.save.stuck_recover'))
}

// A save that failed because the connection was gone is owed another try once
// it is back: the author's edits are only in this tab until then. The save
// used to wait for the connection by itself (and show "saving" all the while);
// it now fails at once and says so (lib/forms/saveDeadline.js), so the retry
// is started here, when the browser reports the connection back or the author
// returns to the tab. Existing forms only: a create whose answer was lost may
// have landed, and sending it again could make a second form.
const CONNECTION_SAVE_FAILURES = ['offline', 'network', 'timeout']

const retrySaveAfterReconnect = () => {
  if (!editorSessionActive || !form.value?.id) return
  if (document.visibilityState === 'hidden') return
  if (workingFormStore.isSaving) return
  if (!CONNECTION_SAVE_FAILURES.includes(workingFormStore.saveError)) return
  logEditorEvent('autosave:retryAfterReconnect', { failure: workingFormStore.saveError })
  scheduleAutosave()
}

onBeforeUnmount(() => {
  editorSessionActive = false
  pendingReauthenticationSave = null
  logEditorEvent('beforeUnmount')
  clearSaveWatchdog()
  window.removeEventListener('online', retrySaveAfterReconnect)
  document.removeEventListener('visibilitychange', retrySaveAfterReconnect)
  if (autosavePendingTimer) {
    clearTimeout(autosavePendingTimer)
    autosavePendingTimer = null
  }
  if (autosaveBootGraceTimer) {
    clearTimeout(autosaveBootGraceTimer)
    autosaveBootGraceTimer = null
  }
  if (typeof pendingCreateHydrationCleanup === 'function') {
    pendingCreateHydrationCleanup()
    pendingCreateHydrationCleanup = null
  }
})

// --- Guided tour (offered on the first visit to the builder) ---
//
// Gated on the server-side `form_builder_tour_completed_at` flag so it follows
// the person across devices rather than per browser, and skipped entirely for
// guests, who have no account to record it against. The tour is offered, not
// started (EditorTourOffer). "Not now", or the tour closing however it closes,
// is written as seen so the offer never comes back; `tourAttempted` guards the
// watcher against re-firing. Replay lives in the navbar help menu.
const { startTour: startBuilderTour } = useFormBuilderTour()
const { data: currentUser } = useAuth().user()
const completeBuilderTourMutation = useAuth().completeTour('form-builder')
const tourAttempted = ref(false)
const tourOffered = ref(false)

const acceptTourOffer = () => {
  tourOffered.value = false
  startBuilderTour({
    prepare: prepareForTour,
    onFinish: () => {
      completeBuilderTourMutation.mutate()
      restoreAfterTour()
    },
  }).then((shown) => {
    // Nothing to point at after all: "seen" all the same, so it is not offered again.
    if (!shown) completeBuilderTourMutation.mutate()
  })
}

const dismissTourOffer = () => {
  tourOffered.value = false
  completeBuilderTourMutation.mutate()
}

/**
 * Put the editor into the one state the tour can honestly narrate.
 *
 * The builder opens the field palette by itself for an empty form, and below
 * `xl` that palette is a scrim-backed overlay (full-screen on a phone). The
 * engine's anchor check only measures an element's box, so a control sitting
 * behind that scrim still measures as perfectly visible — the tour would
 * cheerfully highlight things the user cannot see or reach. Selecting the build
 * tab does the same job for the mobile editor/preview switch.
 */
const prepareForTour = () => {
  workingFormStore.closeAllSidebars()
  workspaceTab.value = 'build'
}

/**
 * Hand the editor back the way the product intends to leave it: the palette
 * for a form that is still empty, where adding a question is the useful next
 * action, and the form itself otherwise.
 */
const restoreAfterTour = () => {
  openPaletteOnArrival()
}

/** Replay, requested from the navbar's help menu. */
const replayTour = () => startBuilderTour({
  prepare: prepareForTour,
  onFinish: restoreAfterTour,
})

if (import.meta.client) {
  // Declared up front because the watcher is `immediate`: its first run is
  // synchronous, inside the `watch()` call itself, so a `const` assigned from
  // the return value would still be in its temporal dead zone. A returning user
  // with both the cached user and the page state already resolved hits exactly
  // that path.
  let stopTourWatcher = () => {}
  stopTourWatcher = watch(
    [currentUser, () => Boolean(form.value), showBlockingOverlay, editorEntryNotices.hasNotices],
    () => {
      if (tourAttempted.value || props.isGuest) return
      if (!currentUser.value || currentUser.value.form_builder_tour_completed_at) return
      // Staff inside somebody's account are not that person's first visit.
      if (useAuthStore().isImpersonating) return
      // Wait for a form in the store and for the blocking overlay to lift, so
      // the tour never points at a shell that is about to be replaced.
      //
      // Presence, not `form.id`: a form being created has no id until its first
      // save, and landing in the editor straight after creating a form is the
      // single most common way to see the builder for the first time.
      if (!form.value || showBlockingOverlay.value) return
      // What the editor has to say on arrival is read first. The notices are a
      // modal of their own, and a tour started under one dims it and fights it
      // for focus.
      if (editorEntryNotices.hasNotices.value) return

      tourAttempted.value = true
      stopTourWatcher()
      // Offered, not started: the card waits in a corner while the author
      // looks at their form. The editor arrives as if there were no tour.
      tourOffered.value = true
    },
    { immediate: true }
  )

  // If the immediate run already made the offer it could only stop the no-op
  // placeholder, so the real handle is released here instead.
  if (tourAttempted.value) stopTourWatcher()
}

defineExpose({
  saveFormCreate,
  saveFormEdit,
  showValidationErrors
})

// Lifecycle hooks
onMounted(() => {
  logEditorEvent('mounted', {
    isEdit: props.isEdit,
    isGuest: props.isGuest,
  })
  emit("mounted")
  workingFormStore.activeTab = 'build'
  amplitude.logEvent('form_editor_viewed')

  // Formy MVP (Phase 5D): 1s boot grace ignores the store-population watch fire.
  autosaveBootGraceUntil = Date.now() + 1000

  window.addEventListener('online', retrySaveAfterReconnect)
  document.addEventListener('visibilitychange', retrySaveAfterReconnect)

  // Refused by the plan before this editor mounted: back from checkout.
  if (form.value && workingFormStore.saveError === 'plan_limit') retryAfterPlanLimit()

  // The start screen promises a private draft, and a generated, template or
  // demo form arrives already written. Saving only on the first edit meant an
  // author could read it over, leave, and come back to nothing - in production
  // a returning author found their generated form gone and had to generate it
  // again. It is kept through the same autosave a first edit would start, so
  // the boot grace, plan-limit and failure guards all still apply.
  //
  // Marked as an auto-keep, so an untouched draft does not count as a built
  // form and reopening the same template reuses it rather than adding a copy.
  if (!props.isEdit && !form.value?.id && form.value?.properties?.length > 0) {
    autoKeepPending = true
    scheduleAutosave()
  }

  // A new blank form opens on the field palette, the one useful next step. A
  // template, AI or imported form already has its questions, and on a phone
  // the palette is a full-screen sheet: it buried the form the author had just
  // chosen, and the publish button behind it, the moment they arrived. Same
  // rule as `openDefaultAddSidebarForEdit` for a form opened for editing.
  //
  // The first-visit tour is only offered, so the editor arrives the same way
  // with or without it; the tour closes the palette itself if it is taken up.
  if (props.isEdit) openDefaultAddSidebarForEdit()
  else nextTick(openPaletteOnArrival)
})
</script>

<style lang="scss">
.editor-tab-panel-enter-active,
.editor-tab-panel-leave-active {
  transition:
    opacity 170ms cubic-bezier(0.16, 1, 0.3, 1),
    transform 240ms cubic-bezier(0.16, 1, 0.3, 1);
}

.editor-tab-panel-enter-from,
.editor-tab-panel-leave-to {
  opacity: 0;
  transform: translateY(4px);
}

@media (prefers-reduced-motion: reduce) {
  .editor-tab-panel-enter-active,
  .editor-tab-panel-leave-active {
    transition: opacity 60ms linear;
  }

  .editor-tab-panel-enter-from,
  .editor-tab-panel-leave-to {
    transform: none;
  }
}

.v-step {
  color: white;

  .v-step__header,
  .v-step__content {
    color: white;

    div {
      color: white;
    }
  }
}

/* The pane's add-field shortcut. A filled brand chip rather than an outlined
   tint: it is the one control in this row that creates something, and it has
   to read that way beside a neutral segmented control without shouting.

   The `:focus-visible` rule is load-bearing, not decorative: the app-wide focus
   ring is itself a `box-shadow` (css/app.css), so any component rule that sets
   `box-shadow` on a focusable element erases it unless the ring is re-stated
   here. Tailwind's `focus-visible:ring-*` utilities cannot rescue it either —
   they live in `@layer utilities`, and an unlayered declaration beats every
   layered one regardless of specificity. */
.editor-add-button {
  background-image: linear-gradient(135deg, var(--color-brand-500) 0%, var(--color-brand-600) 100%);
  box-shadow: 0 6px 16px -8px rgba(37, 99, 235, 0.75);
  transition:
    box-shadow var(--dur) var(--ease-out),
    filter var(--dur) var(--ease-out),
    transform var(--dur) var(--ease-out);
}

.editor-add-button:hover {
  filter: saturate(1.06) brightness(1.04);
  box-shadow: 0 10px 22px -10px rgba(37, 99, 235, 0.8);
}

.editor-add-button:focus-visible {
  box-shadow:
    0 0 0 2px #ffffff,
    0 0 0 4px var(--color-focus-ring),
    0 6px 16px -8px rgba(37, 99, 235, 0.75);
}

@media (prefers-reduced-motion: no-preference) {
  .editor-add-button:active {
    transform: scale(0.96);
  }
}

/* Quick-add tiles in the idle inspector rail. Same focus-ring caveat as above:
   the hover elevation would swallow the ring when a pointer happens to rest on
   the tile the keyboard is focusing. */
.quick-add-tile {
  transition:
    border-color var(--dur) var(--ease-out),
    background-color var(--dur) var(--ease-out),
    box-shadow var(--dur) var(--ease-out),
    transform var(--dur) var(--ease-out);
}

.quick-add-tile:hover {
  border-color: var(--color-brand-200);
  background-color: var(--color-brand-50);
  box-shadow: var(--shadow-sm);
}

.quick-add-tile:focus-visible {
  box-shadow:
    0 0 0 2px #ffffff,
    0 0 0 4px var(--color-focus-ring);
}

@media (prefers-reduced-motion: no-preference) {
  .quick-add-tile:hover {
    transform: translateY(-1px);
  }
  .quick-add-tile:active {
    transform: translateY(0);
  }
}
</style>
