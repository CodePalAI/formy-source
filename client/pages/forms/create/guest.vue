<template>
  <div
    class="flex w-full flex-col bg-white"
    :inert="isNavigatingStart || undefined"
    :aria-busy="isNavigatingStart || undefined"
    :class="phase === CREATE_FLOW_PHASES.EDITOR ? 'h-[100dvh] overflow-hidden' : 'min-h-[100dvh]'"
  >
    <CreateFormStartWorkspace
      v-if="phase === CREATE_FLOW_PHASES.CHOOSING"
      is-guest
      @cancel="goToLandingPage"
      @start="handleStart"
    />

    <div
      v-else-if="phase === CREATE_FLOW_PHASES.RESOLVING"
      class="flex min-h-[100dvh] flex-col bg-surface-sunken"
      role="status"
      aria-live="polite"
    >
      <div class="h-14 border-b border-ink-100 bg-white" />
      <div class="mx-auto w-full max-w-6xl flex-1 px-4 py-10 sm:px-6 lg:px-8">
        <USkeleton class="h-9 w-64 max-w-full" />
        <USkeleton class="mt-3 h-5 w-96 max-w-full" />
        <div class="mt-8 grid gap-8 lg:grid-cols-[minmax(0,1fr)_19rem] lg:gap-10">
          <div class="space-y-3">
            <USkeleton class="h-5 w-32" />
            <USkeleton class="h-24 w-full rounded-xl" />
            <USkeleton class="h-24 w-full rounded-xl" />
            <USkeleton class="h-56 w-full rounded-xl" />
          </div>
          <USkeleton class="h-52 w-full rounded-xl" />
        </div>
        <span class="sr-only">{{ t('forms.create.loading') }}</span>
      </div>
    </div>

    <div
      v-else-if="phase === CREATE_FLOW_PHASES.ERROR"
      class="flex min-h-[100dvh] items-center justify-center bg-surface-sunken px-4 py-12"
    >
      <div class="w-full max-w-md text-center">
        <span class="mx-auto flex h-12 w-12 items-center justify-center rounded-lg bg-red-50 text-red-700">
          <UIcon name="i-heroicons-exclamation-triangle" class="h-6 w-6" aria-hidden="true" />
        </span>
        <h1 class="mt-5 text-2xl font-semibold text-ink-900">{{ t('forms.create.start.error_title') }}</h1>
        <p class="mt-2 text-sm leading-6 text-ink-600">{{ t('forms.create.start.error_description') }}</p>
        <div class="mt-6 flex flex-col-reverse justify-center gap-2 sm:flex-row">
          <UButton
            color="neutral"
            variant="ghost"
            :label="t('common.back')"
            class="justify-center"
            @click="goToLandingPage"
          />
          <UButton
            color="primary"
            :label="t('forms.create.start.choose_another')"
            class="justify-center"
            @click="openChooser"
          />
        </div>
      </div>
    </div>

    <Suspense v-else-if="phase === CREATE_FLOW_PHASES.EDITOR">
      <FormEditor
        ref="editor"
        class="min-h-0 w-full flex-1"
        :is-guest="isGuest"
        :loading="workspacesLoading"
        @on-save="setSavedFormBaseline"
        @open-register="appStore.quickRegisterModal = true"
      />
      <template #fallback>
        <div class="flex min-h-0 flex-1 flex-col bg-surface-muted" role="status" aria-live="polite">
          <div class="h-12 border-b border-ink-100 bg-white" />
          <USkeleton class="m-4 min-h-96 flex-1 rounded-xl sm:m-6" />
          <span class="sr-only">{{ t('forms.create.loading') }}</span>
        </div>
      </template>
    </Suspense>
  </div>
</template>

<script setup>
import { isNavigationFailure, NavigationFailureType, onBeforeRouteLeave, onBeforeRouteUpdate } from 'vue-router'
import { useQueryClient } from '@tanstack/vue-query'
import { WindowMessageTypes } from '~/composables/useWindowMessage'
import { initForm } from '~/composables/forms/initForm.js'
import { readStorageItem, removeStorageItem } from '~/lib/browser/safe-storage'
import { useCreateFormFlow, CREATE_FLOW_PHASES } from '~/composables/forms/useCreateFormFlow'
import { DEFAULT_PRESENTATION_STYLE, forgetLegacyStylePreference } from '~/lib/forms/create-style'
import {
  buildCreateFormData,
  createNavigationQuery,
  CREATE_START_METHODS,
  resolveCreateStartMethod,
  waitForWorkspaceHydration,
} from '~/lib/forms/createFlow.js'
import { hash } from '~/lib/utils.js'
import { getCrawlableNoindexRobots } from '~/lib/seo/indexability-contract.js'
import CreateFormStartWorkspace from '~/components/pages/forms/create/CreateFormStartWorkspace.vue'

const FormEditor = defineAsyncComponent(() => import('~/components/open/forms/components/FormEditor.vue'))

useOpnSeoMeta({
  title: 'יצירת טופס חדש בחינם',
  robots: getCrawlableNoindexRobots('/forms/create/guest'),
})

definePageMeta({
  middleware: ['guest-create', 'self-hosted'],
  layout: 'empty',
})

const appStore = useAppStore()
const workingFormStore = useWorkingFormStore()
const route = useRoute()
const router = useRouter()
const queryClient = useQueryClient()
const { t } = useI18n()
const { invalidateAll } = useWorkspaces()
const { current: liveWorkspace } = useCurrentWorkspace()
const { content: form } = storeToRefs(workingFormStore)
const {
  phase,
  showChooser,
  showEditor,
  showError,
} = useCreateFormFlow()

const templateSlug = computed(() =>
  typeof route.query.template === 'string' ? route.query.template : ''
)
const {
  data: templateData,
  error: templateError,
  isSuccess: templateResolved,
  isFetching: templateFetching,
} = useTemplates().detail(templateSlug, {
  enabled: computed(() => Boolean(templateSlug.value)),
  transform: (template, { localize }) => localize(template),
})

const editor = ref(null)
const isNavigatingStart = ref(false)
const isGuest = ref(true)
const hasMounted = ref(false)
const hasResolvedInitialState = ref(false)
const formInitialHash = ref(null)
const createIntentKey = computed(() => JSON.stringify({
  template: templateSlug.value,
  base: route.query.base ?? null,
  from: route.query.from ?? null,
}))
let clearWorkspaceHydrationWait = null

const workspacesLoading = computed(() => phase.value === CREATE_FLOW_PHASES.RESOLVING)

function getBaseFormData(withDefaultProperties) {
  return initForm({
    visibility: 'draft',
    title: t(withDefaultProperties ? 'forms.create.base.contact_form' : 'forms.create.start.untitled_form'),
  }, withDefaultProperties).data()
}

const autoNextEnabled = useFeatureFlag('upstream_v2.auto_next', false)
const buildGatedCreateFormData = options => buildCreateFormData({
  ...options,
  autoNextEnabled,
})

function enterEditor(formData) {
  const autoIncrementNext = formData?.auto_increment_next
  const editorFormData = { ...formData }
  delete editorFormData.auto_increment_next
  workingFormStore.reset()
  workingFormStore.set(useForm(editorFormData))
  workingFormStore.setPendingAutoNumberNext(autoIncrementNext)
  formInitialHash.value = hash(JSON.stringify(form.value.data()))
  showEditor()
}

function handleStart({ method, presentationStyle }) {
  if (!['contact', 'blank'].includes(method)) return
  const withDefaultProperties = method === 'contact'
  enterEditor(buildGatedCreateFormData({
    baseFormData: getBaseFormData(withDefaultProperties),
    presentationStyle,
    seedImage: withDefaultProperties,
  }))
}

function openChooser() {
  isNavigatingStart.value = true
  return router.replace({
    name: 'forms-create-guest',
    // A template that failed to open must not be carried back into the chooser,
    // or picking another path resolves straight into the same failure.
    query: createNavigationQuery(route.query, CREATE_START_METHODS.CHOOSE, { dropTemplate: true }),
  })
    .then((failure) => {
      if (failure && !isNavigationFailure(failure, NavigationFailureType.duplicated)) return
      if (route.name === 'forms-create-guest') showChooser()
    })
    .catch(showError)
    .finally(() => {
      isNavigatingStart.value = false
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
  if (!hasMounted.value || hasResolvedInitialState.value) return

  if (templateSlug.value) {
    if (templateError.value) {
      showError(templateError.value)
      return
    }
    if (!templateData.value || templateData.value.slug !== templateSlug.value) {
      if (templateResolved.value && !templateFetching.value) showError(new Error('template_unavailable'))
      return
    }
    if (!Array.isArray(templateData.value.structure?.properties)) {
      if (templateFetching.value) return
      hasResolvedInitialState.value = true
      showError(new Error('template_missing_structure'))
      return
    }

    hasResolvedInitialState.value = true
    enterEditor(buildGatedCreateFormData({
      baseFormData: getBaseFormData(false),
      structure: templateData.value.structure,
      sourceTemplate: templateData.value.slug,
      sourceRef: route.query.ref,
      presentationStyle: DEFAULT_PRESENTATION_STYLE,
      preserveStructureStyle: true,
      seedImage: false,
    }))
    return
  }

  const method = resolveCreateStartMethod(route.query, {
    aiAvailable: false,
    isAuthenticated: false,
  })

  if (method === CREATE_START_METHODS.HERO) {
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
  if (method === CREATE_START_METHODS.BLANK) {
    enterEditor(buildGatedCreateFormData({
      baseFormData: getBaseFormData(false),
      presentationStyle: DEFAULT_PRESENTATION_STYLE,
      seedImage: false,
    }))
    return
  }

  workingFormStore.reset()
  showChooser()
}

function cleanupWorkspaceHydrationWait() {
  if (typeof clearWorkspaceHydrationWait === 'function') {
    clearWorkspaceHydrationWait()
    clearWorkspaceHydrationWait = null
  }
}

function afterLogin() {
  isGuest.value = false
  invalidateAll()
  cleanupWorkspaceHydrationWait()

  clearWorkspaceHydrationWait = waitForWorkspaceHydration({
    getWorkspaceId: () => liveWorkspace.value?.id,
    watchWorkspaceId: (onWorkspaceReady) => watch(
      () => liveWorkspace.value?.id,
      (id) => { if (id) onWorkspaceReady(id) },
    ),
    onWorkspaceReady: (workspaceId) => {
      if (form.value) form.value.workspace_id = workspaceId
      editor.value?.saveFormCreate?.()
    },
    onTimeout: () => {
      useAlert().error('סביבת העבודה עדיין נטענת. השמירה תתבצע אוטומטית ברגע שתהיה זמינה.')
    },
  })
}

function goToLandingPage() {
  router.push({ name: 'index' })
}

function setSavedFormBaseline(savedFormData) {
  const snapshot = savedFormData ?? form.value?.data()
  if (!snapshot) return
  formInitialHash.value = hash(JSON.stringify(snapshot))
}

function isDirty() {
  if (phase.value !== CREATE_FLOW_PHASES.EDITOR || !form.value || !formInitialHash.value) {
    return false
  }
  return formInitialHash.value !== hash(JSON.stringify(form.value.data()))
}

function guardUnsavedNavigation(to, next) {
  if (!isDirty()) {
    next()
    return
  }
  if (window.confirm(t('forms.unsaved_changes_confirm'))) {
    next()
    return
  }
  next(false)
}

onBeforeRouteLeave((to, from, next) => guardUnsavedNavigation(to, next))
onBeforeRouteUpdate((to, from, next) => guardUnsavedNavigation(to, next))

watch([hasMounted, templateData, templateError, templateResolved, templateFetching], resolveInitialState, { immediate: true })

watch(createIntentKey, (nextIntent, previousIntent) => {
  if (!hasMounted.value || nextIntent === previousIntent) return

  hasResolvedInitialState.value = false
  formInitialHash.value = null
  workingFormStore.reset()
  nextTick(resolveInitialState)
})

onMounted(() => {
  hasMounted.value = true
  forgetLegacyStylePreference()
  window.onbeforeunload = () => isDirty() || undefined
  resolveInitialState()

  queryClient.setQueryData(['workspaces', 'list'], [{
    id: null,
    name: t('errors.guest_workspace_name'),
    is_enterprise: false,
    is_pro: false,
    features: {},
  }])

  const afterLoginMessage = useWindowMessage(WindowMessageTypes.AFTER_LOGIN)
  afterLoginMessage.listen(afterLogin, { useMessageChannel: false })
})

onBeforeUnmount(() => {
  window.onbeforeunload = null
  cleanupWorkspaceHydrationWait()
})
</script>
