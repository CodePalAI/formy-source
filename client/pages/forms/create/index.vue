<template>
  <div
    class="flex w-full flex-col bg-white"
    :inert="isNavigatingStart || undefined"
    :aria-busy="isNavigatingStart || undefined"
    :class="isEditRoute || phase === CREATE_FLOW_PHASES.EDITOR ? 'h-[100dvh] overflow-hidden' : 'min-h-[100dvh]'"
  >
    <CreateWizardShell
      v-if="!isEditRoute && isWizardStep"
      :stage="wizardStage"
      :stages="wizardStages"
      :can-go-back="wizardStage !== 'method'"
      @back="openChooser"
      @exit="goToDashboard"
    >

      <CreateMethodStep
        v-if="phase === CREATE_FLOW_PHASES.CHOOSING"
        ref="methodStep"
        :ai-available="Boolean(aiAvailable)"
        :template="offeredTemplate"
        :template-state="templateOffer"
        :greeting="welcomeGreeting"
        @choose="chooseMethod"
        @document="chooseDocument"
        @browse="browseTemplates"
        @import="importOpen = true"
      />

      <CreateExperienceStep
        v-else
        ref="experienceStep"
        @choose="chooseExperience"
      />
    </CreateWizardShell>

    <CreateFormAiComposer
      v-else-if="!isEditRoute && phase === CREATE_FLOW_PHASES.AI"
      v-model:prompt="aiPrompt"
      v-model:attached-files="aiAttachedFiles"
      v-model:style-choice="aiStyleChoice"
      :pending-documents="aiPendingDocuments"
      @pending-documents-consumed="aiPendingDocuments = []"
      @cancel="goToDashboard"
      @generated="handleGenerated"
      @start-blank="handleStartBlank"
      @choose-another="openChooser"
    >
    </CreateFormAiComposer>

    <AiClarificationReview
      v-else-if="!isEditRoute && phase === CREATE_FLOW_PHASES.REVIEWING"
      :structure="pendingGeneration.structure"
      :presentation-style="pendingGeneration.presentationStyle"
      @done="finishGeneration"
    >
    </AiClarificationReview>

    <div
      v-else-if="!isEditRoute && phase === CREATE_FLOW_PHASES.RESOLVING"
      class="flex min-h-[100dvh] flex-col bg-white"
      role="status"
      aria-live="polite"
    >
      <div class="h-14 border-b border-ink-100" />
      <div class="mx-auto w-full max-w-3xl flex-1 px-5 pt-10 sm:px-6 sm:pt-14">
        <USkeleton class="h-10 w-72 max-w-full" />
        <USkeleton class="mt-4 h-5 w-full max-w-xl" />
        <div class="mt-9 space-y-3">
          <USkeleton class="h-[104px] w-full rounded-2xl" />
          <USkeleton class="h-[76px] w-full rounded-2xl" />
        </div>
        <USkeleton class="mt-10 h-3 w-28" />
        <USkeleton class="mt-3 h-[216px] w-full rounded-2xl" />
        <span class="sr-only">{{ t('forms.create.loading') }}</span>
      </div>
    </div>

    <div
      v-else-if="phase === CREATE_FLOW_PHASES.ERROR"
      class="flex min-h-[100dvh] items-center justify-center bg-white px-5 py-12"
    >
      <div class="w-full max-w-md text-center">
        <span class="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-red-50 text-red-600 ring-1 ring-inset ring-red-100">
          <UIcon name="i-heroicons-exclamation-triangle" class="h-6 w-6" aria-hidden="true" />
        </span>
        <h1 class="mt-5 text-2xl font-semibold tracking-tight text-ink-900">
          {{ isEditRoute ? t('common.error') : t('forms.create.start.error_title') }}
        </h1>
        <p class="mt-2 text-sm leading-6 text-ink-500">
          {{ isEditRoute ? editErrorMessage : t('forms.create.start.error_description') }}
        </p>
        <div class="mt-6 flex flex-col-reverse justify-center gap-2 sm:flex-row">
          <UButton
            v-if="isEditRoute"
            color="neutral"
            variant="outline"
            :to="{ name: 'home' }"
            :icon="backIcon"
            :label="t('editor.back_to_dashboard')"
            class="justify-center"
          />
          <UButton
            v-if="!isEditRoute"
            color="neutral"
            variant="ghost"
            :label="t('forms.create.start.back')"
            class="justify-center"
            @click="goToDashboard"
          />
          <UButton
            v-if="!isEditRoute"
            color="primary"
            :label="t('forms.create.start.choose_another')"
            class="justify-center"
            @click="openChooser"
          />
        </div>
      </div>
    </div>

    <template v-else-if="isEditRoute || phase === CREATE_FLOW_PHASES.EDITOR">
      <!--
        Floating, not stacked above the editor: the form is fetched, so this
        arrives after the editor has painted, and in the flow it pushed the
        whole editor down under the author's cursor. See the component.
      -->
      <PlanStrippedFeaturesNotice
        v-if="strippedOnArrival.length"
        :features="strippedOnArrival"
        :form-id="strippedSnapshotFor"
      />
      <Suspense>
        <FormEditor
          :key="editorInstanceKey"
          ref="editor"
          class="min-h-0 w-full flex-1"
          :is-edit="isEditRoute"
          :loading="isEditRoute && editFormLoading && !hasMatchingEditForm"
          @on-save="setSavedFormBaseline"
        />
        <template #fallback>
          <div class="flex min-h-0 flex-1 flex-col bg-surface-muted" role="status" aria-live="polite">
            <div class="flex h-12 items-center justify-between border-b border-ink-100 bg-white px-4">
              <USkeleton class="h-7 w-24 rounded-md" />
              <USkeleton class="h-7 w-48 rounded-md" />
              <USkeleton class="h-9 w-28 rounded-lg" />
            </div>
            <div class="grid min-h-0 flex-1 border-t border-ink-100 bg-surface-sunken md:grid-cols-[21.5rem_minmax(0,1fr)]">
              <div class="hidden border-e border-ink-100 bg-white p-4 md:block">
                <USkeleton class="h-full w-full rounded-2xl" />
              </div>
              <div class="p-5 lg:p-7">
                <USkeleton class="mx-auto h-full w-full rounded-2xl" />
              </div>
            </div>
            <span class="sr-only">{{ t('forms.create.loading') }}</span>
          </div>
        </template>
      </Suspense>
    </template>

    <!-- Outside the phase chain: a `v-if` here would break the `v-else-if`
         sequence above, and the importer is an overlay on a step rather than
         a step of its own. -->
    <FormImportModal
      v-if="!isEditRoute && isWizardStep"
      v-model="importOpen"
      :show-trigger="false"
      :navigate-on-success="false"
      :default-source="initialImportSource"
      @imported="handleImported"
    />
  </div>
</template>

<script setup>
import { isNavigationFailure, NavigationFailureType, onBeforeRouteLeave, onBeforeRouteUpdate } from 'vue-router'
import { hash } from '~/lib/utils.js'
import { readStorageItem, removeStorageItem } from '~/lib/browser/safe-storage'
import { initForm } from '~/composables/forms/initForm.js'
import { useCreateFormFlow, CREATE_FLOW_PHASES } from '~/composables/forms/useCreateFormFlow'
import { DEFAULT_PRESENTATION_STYLE, forgetLegacyStylePreference } from '~/lib/forms/create-style'
import { AI_MODE_AUTOMATIC } from '~/composables/forms/useAiModePreference'
import { usePendingAiNotifications } from '~/composables/forms/usePendingAiNotifications'
import { useCreationWelcome } from '~/composables/forms/useCreationWelcome'
import {
  buildCreateFormData,
  createNavigationQuery,
  CREATE_ENTRY_STEPS,
  CREATE_START_METHODS,
  resolveCreateEntry,
} from '~/lib/forms/createFlow.js'
import { startOnWorkspaceBrand } from '~/lib/forms/workspace-brand.js'
import CreateWizardShell from '~/components/pages/forms/create/wizard/CreateWizardShell.vue'
import CreateMethodStep from '~/components/pages/forms/create/wizard/CreateMethodStep.vue'
import CreateExperienceStep from '~/components/pages/forms/create/wizard/CreateExperienceStep.vue'
import FormImportModal from '~/components/pages/forms/create/FormImportModal.vue'
import CreateFormAiComposer from '~/components/pages/forms/create/CreateFormAiComposer.vue'
import AiClarificationReview from '~/components/pages/forms/create/AiClarificationReview.vue'
import PlanStrippedFeaturesNotice from '~/components/open/forms/components/PlanStrippedFeaturesNotice.vue'
import { readableServerMessage } from '~/lib/server-message.js'
import {
  canRestorePlanLimitedForm,
  forgetPlanLimitedForm,
  PLAN_LIMITED_RESUME,
  readPlanLimitedForm,
  rememberPlanLimitedForm,
} from '~/lib/forms/plan-limited-form.js'
import { forgetAiGeneration } from '~/lib/forms/ai-generation-resume.js'
import { takeGuestCapability } from '~/lib/forms/guest-ai-capability.js'
import { formsApi } from '~/api/forms'

const FormEditor = defineAsyncComponent(() => import('~/components/open/forms/components/FormEditor.vue'))

definePageMeta({
  middleware: 'auth',
  layout: 'empty',
  key: 'form-editor-session',
})

const { t, locale } = useI18n()
const route = useRoute()
const router = useRouter()
const workingFormStore = useWorkingFormStore()
const { current: workspace } = useCurrentWorkspace()
const { content: form } = storeToRefs(workingFormStore)
const isEditRoute = computed(() => route.name === 'forms-slug-edit')
const editSlug = computed(() => isEditRoute.value ? String(route.params.slug || '') : '')
const { detail: formDetail } = useForms()
const {
  data: editForm,
  isLoading: editFormLoading,
  error: editFormError,
} = formDetail(editSlug, {
  usePrivate: true,
  enabled: computed(() => import.meta.client && isEditRoute.value),
})
const hasMatchingEditForm = computed(() => Boolean(
  form.value?.id
    && form.value?.slug === editSlug.value
    && typeof form.value?.data === 'function'
))

/**
 * What this form had already lost when the author arrived.
 *
 * Snapshotted rather than read live, because the autosave `update` response is
 * written straight into this same query — and that response carries the record
 * the same save just wrote. Reading it live made the notice appear about two
 * seconds after the first keystroke, which is precisely the interruption this
 * surface exists to avoid, and made "not now" useless: the next autosave put
 * it straight back.
 *
 * Taken once per form, so it reports what was waiting and nothing that happens
 * while the author works. Anything stripped during this session is theirs to
 * find on the next visit, when the editor is loading the stored form again.
 */
const strippedOnArrival = ref([])
const strippedSnapshotFor = ref(null)

watch(editForm, (loaded) => {
  if (!loaded?.id || strippedSnapshotFor.value === loaded.id) return

  strippedSnapshotFor.value = loaded.id
  strippedOnArrival.value = loaded.plan_stripped_features ?? []
}, { immediate: true })
const { isRtl } = useAppDirection()
const backIcon = computed(() => (isRtl.value ? 'i-heroicons-arrow-right' : 'i-heroicons-arrow-left'))
const editErrorMessage = computed(() => {
  if (editFormError.value?.response?.status === 401) return 'אין לכם הרשאה לגשת לטופס זה.'
  if (editFormError.value?.response?.status === 404) return 'הטופס לא נמצא.'
  return readableServerMessage(editFormError.value, { locale: locale.value }) ?? 'שגיאה בטעינת הטופס'
})
const runtimeConfig = useRuntimeConfig()
const editorBrandName = computed(() => runtimeConfig.public?.appName || 'Formy')
const editorFormTitle = computed(() => (form.value?.title || '').trim())

useOpnSeoMeta({ noindex: true })
useHead({
  title: () => {
    if (!isEditRoute.value) return 'יצירת טופס חדש'
    return editorFormTitle.value
      ? `${editorBrandName.value} - ${editorFormTitle.value}`
      : editorBrandName.value
  },
  titleTemplate: (titleChunk) => {
    if (isEditRoute.value) return titleChunk || editorBrandName.value
    return titleChunk ? `${titleChunk} - ${editorBrandName.value}` : editorBrandName.value
  },
})

const aiPrompt = ref('')
const aiAttachedFiles = ref([])
// A filling experience the author picked on the composer's switch, held with
// the draft in memory so a trip to the chooser and back keeps it. Never stored:
// the next form starts on the default again.
const aiStyleChoice = ref(null)
// A file chosen on the start screen, on its way to the composer, which reads
// it as soon as it opens. Held here only across that one navigation.
const aiPendingDocuments = ref([])
const isNavigatingStart = ref(false)
const pendingAiNotifications = usePendingAiNotifications()
const aiAvailable = useFeatureFlagRef('ai_features', false)
const autoNextEnabled = useFeatureFlag('upstream_v2.auto_next', false)

// A new form starts on the organisation's brand, whatever the template or the
// AI picked for colour, font and the rest (`workspace.brand` is null unless
// the plan includes it).
const buildGatedCreateFormData = options => startOnWorkspaceBrand(buildCreateFormData({
  ...options,
  autoNextEnabled,
}), workspace.value?.brand ?? null)
const {
  phase,
  showChooser,
  showAiComposer,
  showReview,
  showEditor,
  showError,
} = useCreateFormFlow()

/**
 * Which of the two wizard steps is showing, and how it is labelled.
 *
 * The rail names the stages instead of counting them: the AI branch can add a
 * review of the questions the generator wants to ask, and being promised two
 * steps and then shown a third is worse than never being counted.
 */
const WIZARD_STAGES = Object.freeze({
  [CREATE_FLOW_PHASES.CHOOSING]: 'method',
  [CREATE_FLOW_PHASES.EXPERIENCE]: 'prepare',
})

/**
 * A choice on either step is the whole answer.
 *
 * These used to set a selection that a primary button then carried out, which
 * charged two clicks for a question with one answer and left the screen holding
 * two interaction models at once — the rows below the list have always acted on
 * the first click. Acting here is also what lets both steps be buttons rather
 * than radios, and a radio group cannot be made to act on change without
 * carrying a keyboard user off the screen for pressing the arrow key that only
 * looks at the next option.
 *
 * A second press while the route is already settling is dropped rather than
 * queued: `isNavigatingStart` marks the page inert for that window, so this is
 * a guard against a programmatic caller, not against a fast hand.
 */
function chooseMethod(method) {
  if (isNavigatingStart.value) return
  handleMethodContinue({ method })
}

/**
 * "I have an existing form": a file straight from the start screen, read by
 * the same generator the AI row opens, without asking for a description
 * first. The composer attaches it and builds as soon as it has uploaded.
 */
function chooseDocument(file) {
  if (isNavigatingStart.value || !file) return
  aiPendingDocuments.value = [file]
  openAiComposer()
}

function chooseExperience(presentationStyle) {
  if (isNavigatingStart.value) return
  handleExperienceChosen({ presentationStyle })
}

const importOpen = ref(false)
const methodStep = ref(null)
const experienceStep = ref(null)

const isWizardStep = computed(() => Boolean(WIZARD_STAGES[phase.value]))
const wizardStage = computed(() => WIZARD_STAGES[phase.value] || 'method')
// One stage since a blank form stopped asking for its experience first, and a
// single stage hides the rail.
const wizardStages = computed(() => [{ id: 'method', label: t('forms.create.wizard.stage_method') }])

/**
 * Say hello exactly once, and only on a real first visit.
 *
 * Scoped to the method screen of a genuine create route: an author who opens
 * the editor for an existing form is not starting out.
 */
const { welcomed } = useCreationWelcome({
  enabled: computed(() => !isEditRoute.value && phase.value === CREATE_FLOW_PHASES.CHOOSING),
})
const welcomeGreeting = computed(() => (welcomed.value
  ? { title: t('forms.create.wizard.welcome_greeting'), line: t('forms.create.wizard.welcome_line') }
  : null))

/**
 * Put the caret where the next decision is.
 *
 * Vue moves focus to the document body when a step unmounts, which sends a
 * screen reader back to the top of the page and leaves the keyboard with
 * nothing to act on. Each step exposes its own entry point and claims focus
 * after the swap, so tabbing continues from the newly asked question.
 */
const stepAwaitingFocus = ref(null)

watch(phase, () => {
  if (!import.meta.client) return
  stepAwaitingFocus.value = isWizardStep.value ? phase.value : null
})

/**
 * Spent once the page is interactive again, not when the step changes.
 *
 * `navigateStart` marks this page `inert` for as long as the route is settling,
 * and `focus()` inside an inert subtree is silently a no-op. The phase changes
 * while that attribute is still on, so asking there threw every request away
 * and left the caret on `<body>` — the precise behaviour this exists to
 * prevent. Holding the request until navigation ends costs a frame and is the
 * difference between the guard working and only appearing to.
 */
watch([stepAwaitingFocus, isNavigatingStart], ([step, navigating]) => {
  if (!step || navigating) return
  stepAwaitingFocus.value = null
  const target = step === CREATE_FLOW_PHASES.EXPERIENCE ? experienceStep : methodStep
  nextTick(() => target.value?.focus?.())
})

/**
 * Leave for the gallery, remembering that this attempt sent them.
 *
 * The gallery links back to `/forms/create?template=…`, so choosing there
 * returns to this screen with that template on the predefined row rather than
 * dropping someone into an editor they did not ask to open.
 */
function browseTemplates() {
  return router.push({ name: 'templates', state: { ref: 'forms_create' } })
}

/**
 * What this URL asks for, resolved once instead of per screen.
 *
 * Every branch reads the same answer, which is what stops a leftover
 * `?template=` from quietly overriding the path someone explicitly chose.
 */
const createEntry = computed(() => resolveCreateEntry(route.query, {
  aiAvailable: aiAvailable.value,
  isAuthenticated: true,
}))

/**
 * The generation waiting on the author's review. Held here rather than in the
 * review component so that leaving it — by finishing or by skipping — is a
 * phase change on this page and not a remount that would lose the form.
 */
const pendingGeneration = ref({ structure: null, completionId: null, presentationStyle: 'classic' })

const templateSlug = computed(() => (isEditRoute.value ? '' : createEntry.value.template || ''))
const {
  data: templateData,
  error: templateError,
  isSuccess: templateResolved,
  isFetching: templateFetching,
} = useTemplates().detail(templateSlug, {
  enabled: computed(() => !isEditRoute.value && Boolean(templateSlug.value)),
  transform: (template, { localize }) => localize(template),
})

const editor = ref(null)
const editorInstanceKey = ref(0)
const initialMethod = ref(null)
const initialImportSource = computed(() => createEntry.value.importSource || 'typeform')

/**
 * Whether the template someone arrived with can actually be offered.
 *
 * Deliberately a state rather than a gate. A template used to decide the whole
 * page: it opened the editor on success and replaced everything with an error
 * page on failure, which meant a retired or renamed template left a visitor
 * staring at a dead end with no way to create anything at all. Now it decorates
 * one row of the method screen, and a failure costs that row its title rather
 * than costing the visitor the screen.
 */
const templateOffer = computed(() => {
  if (!templateSlug.value) return 'none'
  if (templateError.value) return 'unavailable'
  if (templateData.value?.slug === templateSlug.value) {
    return Array.isArray(templateData.value.structure?.properties) ? 'ready' : 'unavailable'
  }
  return templateFetching.value || !templateResolved.value ? 'pending' : 'unavailable'
})
const offeredTemplate = computed(() => (templateOffer.value === 'ready' ? templateData.value : null))
const createIntentKey = computed(() => JSON.stringify({
  template: templateSlug.value,
  base: route.query.base ?? null,
  import: route.query.import ?? null,
  from: route.query.from ?? null,
}))
const formInitialHash = ref(null)
const hasMounted = ref(false)
const hasResolvedInitialState = ref(false)

function getBaseFormData(withDefaultProperties) {
  return initForm({
    title: t(withDefaultProperties ? 'forms.create.base.contact_form' : 'forms.create.start.untitled_form'),
    workspace_id: workspace.value?.id,
    no_branding: workspace.value?.features?.remove_branding === true,
    visibility: 'draft',
  }, withDefaultProperties).data()
}

function enterEditor(formData, { aiNotifications = null, aiCompletionIds = [], aiAutoDecisions = [], aiImportReport = null } = {}) {
  const autoIncrementNext = formData?.auto_increment_next
  const editorFormData = { ...formData }
  delete editorFormData.auto_increment_next
  // The notification copy belongs to this editor entry alone. Setting it here,
  // rather than only where it is produced, means a generation the user
  // abandoned cannot attach its emails to the next form they start: the
  // payload lives in module scope and would otherwise still be waiting.
  pendingAiNotifications.set(aiNotifications)
  workingFormStore.reset()
  workingFormStore.set(useForm(editorFormData))
  workingFormStore.setPendingAiCompletionIds(aiCompletionIds)
  workingFormStore.setPendingAutoNumberNext(autoIncrementNext)
  // What the automatic mode decided without asking. The editor surfaces these
  // so the mode is transparent rather than merely quiet: an author who cannot
  // see what was chosen for them has no way to disagree with it.
  workingFormStore.setAiAutoDecisions(aiAutoDecisions)
  // Pages of the attached document that were not read, so the editor can say
  // which ones rather than hand back a form that silently stops early.
  workingFormStore.setAiImportReport(aiImportReport)
  formInitialHash.value = hash(JSON.stringify(form.value.data()))
  showEditor()
}

function buildManualStart(method, presentationStyle) {
  const withDefaultProperties = method === 'contact'
  const baseFormData = getBaseFormData(withDefaultProperties)
  return buildGatedCreateFormData({
    baseFormData,
    presentationStyle,
    seedImage: withDefaultProperties,
  })
}

/**
 * Open the predefined option the method screen was showing.
 *
 * Which one that is was settled before the button existed: the template the
 * visitor arrived with if it loaded, and the contact starter otherwise. The
 * fallback is never dressed up as the template — the screen says which one it
 * is offering, so continuing produces the form that was on the button.
 *
 * Neither asks about the filling experience. Both are finished forms someone
 * chose on purpose, and their author already answered that question.
 */
function handlePredefined() {
  const template = offeredTemplate.value

  if (!template) {
    enterEditor(buildManualStart('contact', DEFAULT_PRESENTATION_STYLE))
    return
  }

  enterEditor(buildGatedCreateFormData({
    baseFormData: getBaseFormData(false),
    structure: template.structure,
    sourceTemplate: template.slug,
    sourceRef: createEntry.value.templateRef,
    presentationStyle: DEFAULT_PRESENTATION_STYLE,
    preserveStructureStyle: true,
    seedImage: false,
  }))
}

/**
 * The blank path, once the filling experience has been chosen.
 *
 * Genuinely empty: no contact fields, no generated content, no seeded cover
 * image. Someone who asked to start from nothing gets nothing.
 */
function handleExperienceChosen({ presentationStyle }) {
  enterEditor(buildManualStart('blank', presentationStyle || DEFAULT_PRESENTATION_STYLE))
}

/**
 * Continue from the method screen down whichever branch is selected.
 *
 * The two that need a second question navigate, so the step lands in the URL
 * and the back button works. The two that do not open the editor directly.
 */
function handleMethodContinue({ method }) {
  if (method === CREATE_START_METHODS.AI) return openAiComposer()
  // A blank form opens in the classic experience straight away. Asking how
  // answers are presented before there is a single question was a decision
  // without a subject; the editor's own switch changes it at any time.
  if (method === CREATE_START_METHODS.BLANK) return handleStartBlank({ presentationStyle: DEFAULT_PRESENTATION_STYLE })
  if (method === CREATE_START_METHODS.PREDEFINED) return handlePredefined()
}

function handleGenerated({ structure, completionId, presentationStyle, mode }) {
  // A review step only exists when there is something to review. A detailed
  // brief leaves the generator with nothing to ask, and the automatic mode
  // asks nothing by definition — both go straight to the editor, which is what
  // keeps the automatic mode genuinely faster rather than merely quieter.
  const hasQuestions = Array.isArray(structure?.clarifications) && structure.clarifications.length > 0

  if (hasQuestions && mode !== AI_MODE_AUTOMATIC) {
    pendingGeneration.value = { structure, completionId, presentationStyle }
    showReview()
    return
  }

  finishGeneration({
    structure,
    completionId,
    presentationStyle,
    // In automatic mode the decisions were still made — they were just made
    // without asking. Carried into the editor so it can say which ones, rather
    // than leaving the author to discover them.
    autoDecisions: mode === AI_MODE_AUTOMATIC ? (structure?.clarifications ?? []) : [],
  })
}

/**
 * Leave the AI flow for the editor, whether or not a review happened.
 */
function finishGeneration({ structure, completionId, presentationStyle, autoDecisions = [] }) {
  const resolvedStructure = structure || pendingGeneration.value.structure
  const resolvedCompletionId = completionId ?? pendingGeneration.value.completionId
  const resolvedStyle = presentationStyle || pendingGeneration.value.presentationStyle

  pendingGeneration.value = { structure: null, completionId: null, presentationStyle: 'classic' }
  aiPrompt.value = ''
  aiAttachedFiles.value = []
  aiStyleChoice.value = null
  // The generated form is the editor's now, and its first save keeps it. A
  // reload from here on must not bring the composer back to build it again.
  forgetAiGeneration()

  enterEditor(
    buildGatedCreateFormData({
      baseFormData: getBaseFormData(false),
      structure: resolvedStructure,
      presentationStyle: resolvedStyle,
      seedImage: true,
    }),
    // Held until the form is first saved: notification emails need a form id.
    {
      aiNotifications: resolvedStructure?.notifications,
      aiCompletionIds: resolvedCompletionId ? [resolvedCompletionId] : [],
      aiAutoDecisions: autoDecisions,
      aiImportReport: resolvedStructure?.import_report ?? null,
    },
  )
}

function handleImported(importedForm) {
  if (!importedForm?.slug) {
    showError(new Error('import_missing_form'))
    return
  }

  workingFormStore.reset()
  workingFormStore.set(useForm(importedForm))
  formInitialHash.value = hash(JSON.stringify(workingFormStore.content.data()))
  router.replace({
    name: 'forms-slug-edit',
    params: { slug: importedForm.slug },
  })
}

/**
 * Move the form the no-signup converter built into this account, then open it
 * the way a form generated here opens: through the review when the generator
 * left questions, straight into the editor when it did not. On any failure the
 * author lands on the normal create screen and is told why; the file is still
 * theirs, and uploading it here converts it again.
 */
function claimGuestConversion() {
  const capability = takeGuestCapability()

  if (!capability) {
    useAlert().error('לא מצאנו את הטופס שהומר לפני ההרשמה. אפשר להעלות את הקובץ שוב כאן.')
    openChooser()
    return
  }

  formsApi.aiGuest.claim(capability)
    .then((claimed) => {
      if (!Array.isArray(claimed?.structure?.properties)) throw new Error('guest_claim_missing_structure')
      handleGenerated({
        structure: claimed.structure,
        completionId: claimed.ai_form_completion_id ?? null,
        presentationStyle: DEFAULT_PRESENTATION_STYLE,
      })
    })
    .catch((error) => {
      useAlert().error(
        readableServerMessage(error, { locale: locale.value })
          ?? 'לא הצלחנו לשמור את הטופס שהומר. אפשר להעלות את הקובץ שוב כאן.',
      )
      openChooser()
    })
}

function readHeroStructure() {
  // The read is one-shot: whether or not it parses, the stash is cleared so a
  // stale demo can never resurface on a later visit. `removeStorageItem` is
  // used rather than a `finally` block because a throw inside `finally`
  // replaces the caught result and escapes the function entirely — which is
  // exactly what a storage-blocked browser used to do here.
  const raw = readStorageItem('session', 'formy:hero-demo-form')
  removeStorageItem('session', 'formy:hero-demo-form')

  if (!raw) return null

  try {
    const candidate = JSON.parse(raw)?.structure
    return candidate && Array.isArray(candidate.properties) ? candidate : null
  } catch {
    return null
  }
}

function resolveInitialState() {
  if (!hasMounted.value) return

  if (isEditRoute.value) {
    if (hasResolvedInitialState.value) return
    if (editFormError.value) {
      showError(editFormError.value)
      return
    }
    if (hasMatchingEditForm.value) {
      hasResolvedInitialState.value = true
      formInitialHash.value = hash(JSON.stringify(form.value.data()))
      showEditor()
      return
    }
    if (!editForm.value || editForm.value.slug !== editSlug.value) return

    hasResolvedInitialState.value = true
    if (resumeRefusedEdit()) return
    workingFormStore.reset()
    workingFormStore.set(useForm(editForm.value))
    showEditor()
    nextTick(() => {
      if (form.value?.slug === editSlug.value) {
        formInitialHash.value = hash(JSON.stringify(form.value.data()))
      }
    })
    return
  }

  if (hasResolvedInitialState.value) return

  if (resumeRefusedCreate()) return

  const entry = createEntry.value

  // A form the no-signup converter built before this account existed: claim
  // it into the account and open it as if it had just been generated here.
  if (entry.step === CREATE_ENTRY_STEPS.DIRECT && entry.method === CREATE_START_METHODS.GUEST_AI) {
    hasResolvedInitialState.value = true
    claimGuestConversion()
    return
  }

  // The hero demo is a form the visitor already watched being assembled. It
  // goes straight to the editor: a wizard here would be asking them to describe
  // something that is already on their screen.
  if (entry.step === CREATE_ENTRY_STEPS.DIRECT) {
    hasResolvedInitialState.value = true
    const heroStructure = readHeroStructure()
    if (!heroStructure) {
      showError(new Error('hero_payload_unavailable'))
      return
    }
    enterEditor(buildGatedCreateFormData({
      baseFormData: getBaseFormData(false),
      structure: heroStructure,
      presentationStyle: DEFAULT_PRESENTATION_STYLE,
      preserveStructureStyle: true,
      seedImage: false,
    }))
    return
  }

  hasResolvedInitialState.value = true
  workingFormStore.reset()

  // A declared AI intent opens the AI screen directly. Entitlement is handled
  // there, so a plan without AI sees an explicit explanation rather than a
  // silent redirection to something that is not what was asked for.
  if (entry.step === CREATE_ENTRY_STEPS.AI) {
    showAiComposer()
    return
  }

  // `?base=blank` opens an empty classic form; the experience is switched in
  // the editor, where there is something to look at.
  if (entry.step === CREATE_ENTRY_STEPS.EXPERIENCE) {
    enterEditor(buildManualStart('blank', DEFAULT_PRESENTATION_STYLE))
    return
  }

  initialMethod.value = entry.step === CREATE_ENTRY_STEPS.IMPORT
    ? CREATE_START_METHODS.IMPORT
    : entry.method
  showChooser()
}

/**
 * Open the importer when that is what the URL asked for.
 *
 * All this watcher used to do besides was preselect a row, which no longer
 * exists: every row acts on its own click, so the screen has nothing to be
 * "ready" with and a recommendation that arrives late can no longer move a
 * selection out from under a hand already reaching for it. Import is the one
 * arrival intent with no row of its own, so it still has to be acted on here.
 */
watch(initialMethod, (method, previous) => {
  if (phase.value !== CREATE_FLOW_PHASES.CHOOSING) return

  // Only a change of arrival intent is an instruction. Re-running it whenever
  // the watcher fires would reopen an importer the visitor has just closed.
  // The first run counts as a change, because arriving on `?import=` is the
  // whole reason the importer opens without being asked for again.
  const arrivalChanged = previous === undefined || previous !== method
  if (arrivalChanged && method === CREATE_START_METHODS.IMPORT) importOpen.value = true
}, { immediate: true })

function handleStartBlank({ presentationStyle }) {
  enterEditor(buildManualStart('blank', presentationStyle || DEFAULT_PRESENTATION_STYLE))
}

// Clear every previous entry intent, not just `base`: a template or import
// otherwise wins resolution again when the author picks a different path.
function openChooser() {
  return navigateStart(CREATE_START_METHODS.CHOOSE)
}

// A start-screen file belongs to the one trip to the composer it was chosen
// for. Leaving that step any way at all (a button, the browser's back) drops
// it, so a later visit to the composer cannot quietly build from it.
watch(phase, (next) => {
  if (next !== CREATE_FLOW_PHASES.AI) aiPendingDocuments.value = []
})

// Keep each wizard step linkable and reload-safe by declaring it in the URL.
// The template offer travels with it, so stepping back finds the template the
// visitor arrived with still selected.
function openAiComposer() {
  return navigateStart(CREATE_START_METHODS.AI)
}

const STEP_PHASE_BY_METHOD = {
  [CREATE_START_METHODS.AI]: showAiComposer,
}

/**
 * Move to another step of the wizard.
 *
 * Pushed rather than replaced, because these are the person's own decisions and
 * the back button is how they take one back. Only the compatibility redirect
 * and the first-save route promotion replace.
 */
function navigateStart(method, { dropTemplate = false } = {}) {
  isNavigatingStart.value = true
  const query = createNavigationQuery(route.query, method, { dropTemplate })
  return router.push({ name: 'forms-create', query })
    .then((failure) => {
      if (failure && !isNavigationFailure(failure, NavigationFailureType.duplicated)) return
      if (route.name !== 'forms-create') return
      // Commit the URL before accepting another choice; its watcher otherwise
      // resets a form the author started during the navigation.
      ;(STEP_PHASE_BY_METHOD[method] ?? showChooser)()
    })
    .catch(showError)
    .finally(() => {
      isNavigatingStart.value = false
    })
}

function goToDashboard() {
  router.push({ name: 'home' })
}

function setSavedFormBaseline(savedFormData) {
  const snapshot = savedFormData ?? form.value?.data()
  if (!snapshot) return
  formInitialHash.value = hash(JSON.stringify(snapshot))
}

/**
 * A form the plan refused to save because it has more questions than the plan
 * allows - most often a long document copied whole.
 *
 * The way out is an upgrade, and the upgrade is a checkout somewhere else, so
 * the form is kept (see `plan-limited-form.js`) from the moment it is refused
 * until it saves, and picked back up on the way back. Other plan refusals are
 * about a feature, which removing it settles here; they are not kept.
 */
const refusedForFieldCap = computed(() => workingFormStore.saveError === 'plan_limit'
  && workingFormStore.planLimitCode === 'fields_per_form')
// Whether the new, never-saved form in the store is the one a kept copy is
// of. A saved form is recognised by its id; a new one has none to compare.
let keepsRefusedCopy = false

function rememberRefusedForm() {
  if (!refusedForFieldCap.value || !form.value) return false
  keepsRefusedCopy = true
  return rememberPlanLimitedForm({
    form: form.value,
    code: workingFormStore.planLimitCode,
    aiCompletionIds: workingFormStore.pendingAiCompletionIds,
    aiNotifications: pendingAiNotifications.peek(),
    importReport: workingFormStore.aiImportReport,
  })
}

watch(refusedForFieldCap, (refused) => {
  if (refused) rememberRefusedForm()
})

// Saving it lets go of the copy - and saving some other form must not throw
// away a copy that is still owed.
watch(() => workingFormStore.lastSavedAt, (savedAt) => {
  if (!savedAt) return
  const record = readPlanLimitedForm()
  if (!record) return
  const savedTheCopiedForm = record.form_id ? record.form_id === form.value?.id : keepsRefusedCopy
  if (!savedTheCopiedForm) return
  keepsRefusedCopy = false
  forgetPlanLimitedForm()
})

function cameBackInHistory() {
  if (!import.meta.client) return false
  try {
    // vue-router records the entry a Back left in `forward`; a fresh visit
    // has none. Read defensively - it is the browser's state object.
    return Boolean(window.history.state?.forward)
  } catch {
    return false
  }
}

/**
 * Put a refused form back in the editor, marked refused, so the editor tries
 * the save it is owed once and the page treats it as unsaved. Through
 * `enterEditor`, like every other entry, so what it carries replaces rather
 * than joins whatever the last entry left.
 */
function showRefusedForm(record, { baseline = null } = {}) {
  enterEditor(record.data, {
    aiNotifications: record.ai_notifications,
    aiCompletionIds: record.ai_completion_ids,
    aiImportReport: record.import_report,
  })
  workingFormStore.markSaveFailed('plan_limit', { planLimitCode: record.code })
  keepsRefusedCopy = true
  // What is on the server, for a form that has been saved before.
  if (baseline) formInitialHash.value = hash(JSON.stringify(baseline))
}

/**
 * The refused copy of a saved form, when the success page's link asked for it.
 *
 * Only over the very revision it was built on. Anything the server has since
 * - an edit in another tab, a restored version - wins, and the copy goes.
 */
function resumeRefusedEdit() {
  if (route.query.resume !== PLAN_LIMITED_RESUME) return false

  const record = readPlanLimitedForm()
  if (!record?.form_id || record.form_id !== editForm.value?.id) return false
  if (!canRestorePlanLimitedForm(record, editForm.value)) {
    forgetPlanLimitedForm()
    return false
  }

  showRefusedForm(record, { baseline: useForm(editForm.value).data() })
  return true
}

/**
 * A new form the plan refused, on the way back to it instead of a fresh start.
 *
 * Asked for by the success page's link, or by Back from the checkout itself -
 * never by a plain visit, where the author asked for a new form and an old
 * refused one appearing instead would be a loop they could not leave.
 */
function resumeRefusedCreate() {
  const asked = route.query.resume === PLAN_LIMITED_RESUME
  if (!asked && !cameBackInHistory()) return false

  if (form.value && !form.value.id && workingFormStore.saveError === 'plan_limit') {
    hasResolvedInitialState.value = true
    keepsRefusedCopy = true
    formInitialHash.value = hash(JSON.stringify(form.value.data()))
    showEditor()
    return true
  }
  if (!asked) return false

  const record = readPlanLimitedForm()
  if (!record || record.form_id) return false

  hasResolvedInitialState.value = true
  showRefusedForm(record)
  return true
}

function isDirty() {
  if (phase.value !== CREATE_FLOW_PHASES.EDITOR || !form.value || !formInitialHash.value) {
    return false
  }
  // A form the plan refused to save is unsaved even when nothing changed
  // since it arrived: a long document copied past the field cap is exactly
  // that, and leaving without a word would lose the whole copy.
  if (workingFormStore.saveError === 'plan_limit') return true
  return formInitialHash.value !== hash(JSON.stringify(form.value.data()))
}

const CHECKOUT_ROUTE_NAMES = new Set(['redirect-checkout', 'pricing'])

function guardUnsavedNavigation(to, next) {
  const isCreatePromotion = !isEditRoute.value
    && to.name === 'forms-slug-edit'
    && form.value?.slug === String(to.params.slug || '')
  if (isCreatePromotion) {
    next()
    return
  }

  // The upgrade is the way out of a field-cap refusal. The form is kept for
  // the way back, so going to pay for it is not leaving it behind.
  if (refusedForFieldCap.value && CHECKOUT_ROUTE_NAMES.has(to.name) && rememberRefusedForm()) {
    next()
    return
  }

  if (!isDirty()) {
    next()
    return
  }
  if (window.confirm(t('forms.unsaved_changes_confirm'))) {
    // Leaving it was a decision; it should not reappear after a checkout.
    if (keepsRefusedCopy) {
      keepsRefusedCopy = false
      forgetPlanLimitedForm()
    }
    next()
    return
  }
  next(false)
}

onBeforeRouteLeave((to, from, next) => guardUnsavedNavigation(to, next))
onBeforeRouteUpdate((to, from, next) => guardUnsavedNavigation(to, next))

watch(workspace, (nextWorkspace) => {
  if (nextWorkspace && form.value) form.value.workspace_id = nextWorkspace.id
})

watch(
  [hasMounted, templateData, templateError, templateResolved, templateFetching, editForm, editFormError, isEditRoute],
  resolveInitialState,
  { immediate: true },
)

watch(
  [isEditRoute, editSlug, createIntentKey],
  ([nextIsEdit, nextSlug, nextCreateIntent], [previousIsEdit, previousSlug, previousCreateIntent]) => {
    if (!hasMounted.value) return

    const promotedCreateSession = !previousIsEdit
      && nextIsEdit
      && form.value?.slug === nextSlug
    if (promotedCreateSession) {
      hasResolvedInitialState.value = true
      if (!formInitialHash.value) setSavedFormBaseline()
      return
    }

    const changedSavedForm = nextIsEdit
      && previousIsEdit
      && nextSlug !== previousSlug
    const changedRouteMode = nextIsEdit !== previousIsEdit
    if (changedRouteMode) {
      aiPrompt.value = ''
      aiAttachedFiles.value = []
      aiStyleChoice.value = null
    }
    const changedCreateIntent = !nextIsEdit
      && !previousIsEdit
      && nextCreateIntent !== previousCreateIntent
    if (!changedSavedForm && !changedRouteMode && !changedCreateIntent) return

    editorInstanceKey.value += 1
    hasResolvedInitialState.value = false
    formInitialHash.value = null
    initialMethod.value = null
    keepsRefusedCopy = false
    workingFormStore.reset()
    nextTick(resolveInitialState)
  },
  { flush: 'sync' },
)

onMounted(() => {
  hasMounted.value = true
  forgetLegacyStylePreference()
  window.onbeforeunload = () => isDirty() || undefined
  resolveInitialState()
})

onBeforeUnmount(() => {
  window.onbeforeunload = null
})
</script>
