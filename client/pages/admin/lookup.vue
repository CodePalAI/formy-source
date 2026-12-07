<template>
  <div class="py-2">
    <!--
      Exactly one root element: the console's page transition runs in `out-in`
      mode and a fragment root silently breaks tab navigation. Everything —
      including the confirmation dialogs the children render — lives inside.
    -->
    <header class="mb-4 flex flex-wrap items-start justify-between gap-3">
      <div class="min-w-0">
        <h1 class="text-lg font-semibold text-neutral-900 dark:text-neutral-100">
          {{ t('admin.page.title') }}
        </h1>
        <p class="mt-0.5 text-sm text-neutral-500">
          {{ t('admin.backoffice.lookup.description') }}
        </p>
      </div>

      <div
        v-if="selectedUser || searchState.searched"
        class="flex shrink-0 items-center gap-2"
      >
        <UButton
          variant="ghost"
          color="neutral"
          icon="i-heroicons-magnifying-glass-16-solid"
          data-testid="lookup-new-search"
          @click="startOver"
        >
          {{ t('admin.backoffice.lookup.new_search') }}
        </UButton>
      </div>
    </header>

    <!-- Search stays mounted alongside a selection so an agent can jump to the
         next caller without a round trip through an empty page. -->
    <BackofficeLookupSearch
      ref="searchRef"
      v-model="term"
      :query="searchState.query"
      :results="searchState.results"
      :total="searchState.total"
      :truncated="searchState.truncated"
      :busy="searchState.busy"
      :error="searchState.error"
      :searched="searchState.searched"
      class="mb-5"
      @submit="runSearch"
      @select="selectCandidate"
    />

    <!-- First run: a genuine starting point, not a blank page. -->
    <section
      v-if="!selectedUser && !profile.loading && !profile.error && !profile.notFound && !searchState.searched"
      class="rounded-lg border border-dashed border-neutral-300 p-6 text-center dark:border-neutral-700"
      data-testid="lookup-first-run"
    >
      <UIcon
        name="i-heroicons-identification"
        class="mx-auto size-8 text-neutral-400"
        aria-hidden="true"
      />
      <h2 class="mt-2 text-sm font-medium text-neutral-900 dark:text-neutral-100">
        {{ t('admin.backoffice.lookup.first_run_title') }}
      </h2>
      <p class="mx-auto mt-1 max-w-md text-sm text-neutral-500">
        {{ t('admin.backoffice.lookup.first_run_body') }}
      </p>
    </section>

    <!-- Resolving a deep link or a chosen candidate. -->
    <div
      v-if="profile.loading"
      class="space-y-3"
      data-testid="lookup-profile-loading"
    >
      <USkeleton class="h-28 w-full rounded-lg" />
      <div class="grid gap-3 lg:grid-cols-2">
        <USkeleton class="h-40 w-full rounded-lg" />
        <USkeleton class="h-40 w-full rounded-lg" />
      </div>
      <span class="sr-only">{{ t('admin.backoffice.lookup.profile_loading') }}</span>
    </div>

    <!--
      "No such account" is its own state. It is a normal outcome of typing an
      id from a ticket, it will never be fixed by retrying, and dressing it in
      a red incident alert with a Retry button taught operators to distrust the
      tab. It gets calm copy and the one thing that actually helps: a way back
      to the search box.
    -->
    <section
      v-else-if="profile.notFound"
      class="rounded-lg border border-dashed border-neutral-300 p-6 text-center dark:border-neutral-700"
      data-testid="lookup-not-found"
      role="status"
    >
      <UIcon
        name="i-heroicons-magnifying-glass"
        class="mx-auto size-8 text-neutral-400"
        aria-hidden="true"
      />
      <h2 class="mt-2 text-sm font-medium text-neutral-900 dark:text-neutral-100">
        {{ t('admin.backoffice.lookup.not_found_title') }}
      </h2>
      <p class="mx-auto mt-1 max-w-md text-sm text-neutral-500">
        {{ t('admin.backoffice.lookup.not_found_body', { identifier: profile.identifier }) }}
      </p>
      <UButton
        size="sm"
        color="neutral"
        variant="outline"
        class="mt-3"
        data-testid="lookup-new-search"
        @click="startOver"
      >
        {{ t('admin.backoffice.lookup.not_found_action') }}
      </UButton>
    </section>

    <UAlert
      v-else-if="profile.error"
      :color="profile.permissionDenied ? 'warning' : 'error'"
      variant="subtle"
      :icon="profile.permissionDenied ? 'i-heroicons-lock-closed' : 'i-heroicons-exclamation-triangle'"
      :title="profile.permissionDenied
        ? t('admin.backoffice.lookup.profile_forbidden_title')
        : t('admin.backoffice.lookup.profile_error_title')"
      :description="profile.error"
      data-testid="lookup-profile-error"
      class="mb-4"
    >
      <template #actions>
        <UButton
          v-if="!profile.permissionDenied"
          size="xs"
          color="neutral"
          variant="outline"
          @click="reloadProfile"
        >
          {{ t('admin.backoffice.lookup.panel_retry') }}
        </UButton>
      </template>
    </UAlert>

    <div
      v-else-if="selectedUser"
      class="space-y-4"
      data-testid="lookup-profile"
    >
      <BackofficeLookupSummary
        :user="selectedUser"
        :workspaces="workspaces"
        :context="context"
      >
        <template
          v-if="capabilities.canRunSupportActions"
          #actions
        >
          <BackofficeLookupActions
            :user="selectedUser"
            :context="context"
            @user-updated="onUserUpdate"
            @refresh="reloadProfile"
          />
        </template>
      </BackofficeLookupSummary>

      <!-- Each panel owns its own request, so a slow billing call never holds
           back the identity an agent is reading out loud. -->
      <div class="grid gap-3 lg:grid-cols-2">
        <BackofficeLookupWorkspaces :items="workspaces" />
        <BackofficeLookupBilling
          :key="`billing-${selectedUser.id}`"
          :user-id="selectedUser.id"
          :has-customer="hasBillingCustomer"
          :can-run-actions="capabilities.canRunSupportActions"
          @refresh="reloadProfile"
        />
        <!-- The plan's trial, running or past, with what started it and how it ended. -->
        <BackofficeTrialHistory
          v-if="context.trial"
          :trial="context.trial"
          :can-open-form="capabilities.canFollowAdminLinks"
          class="rounded-lg border border-neutral-200 bg-white px-4 py-3 dark:border-neutral-800 dark:bg-neutral-900"
          data-testid="lookup-trial"
        />
        <BackofficeLookupForms
          :key="`forms-${selectedUser.id}`"
          :user-id="selectedUser.id"
          :can-open-form="capabilities.canFollowAdminLinks"
        />
        <BackofficeLookupPayments
          :key="`payments-${selectedUser.id}`"
          :user-id="selectedUser.id"
          :has-customer="hasBillingCustomer"
        />
        <BackofficeLookupFeatureFlags
          :key="`feature-flags-${selectedUser.id}`"
          :user="selectedUser"
          :can-manage="capabilities.canRunSupportActions"
        />
        <BackofficeLookupReviewAccess
          :key="`review-access-${selectedUser.id}`"
          :user="selectedUser"
          :can-manage="capabilities.canRunSupportActions"
        />
        <BackofficeLookupDiscountRequests
          :key="`discount-requests-${selectedUser.id}`"
          :user-id="selectedUser.id"
          :can-manage="capabilities.canRunSupportActions"
          class="lg:col-span-2"
        />
        <BackofficeLookupActivity
          :key="`activity-${selectedUser.id}`"
          :user-id="selectedUser.id"
          class="lg:col-span-2"
        />
      </div>
    </div>

    <!--
      Template generation has nothing to do with looking a customer up; it used
      to sit directly under the search box and compete with it. Kept — removing
      a capability is not this tab's call — but folded away.
    -->
    <UCollapsible
      v-if="capabilities.isAdmin && !selectedUser"
      v-model:open="templateOpen"
      class="mt-8 max-w-lg"
    >
      <UButton
        variant="ghost"
        color="neutral"
        size="sm"
        icon="i-heroicons-sparkles-16-solid"
        :trailing-icon="templateOpen ? 'i-heroicons-chevron-up-16-solid' : 'i-heroicons-chevron-down-16-solid'"
      >
        {{ t('admin.page.create_template') }}
      </UButton>
      <template #content>
        <VForm
          size="sm"
          class="pt-3"
          @submit.prevent="createTemplate"
        >
          <TextAreaInput
            name="template_prompt"
            :form="createTemplateForm"
            :label="t('admin.page.template_prompt_label')"
            :required="true"
            :help="t('admin.page.template_prompt_help')"
          />
          <UButton
            type="submit"
            :loading="templateLoading"
            block
            class="mt-3"
            :label="t('admin.page.create_template')"
          />
        </VForm>
      </template>
    </UCollapsible>
  </div>
</template>

<script setup>
import { computed, nextTick, reactive, ref, watch } from 'vue'
import { adminApi } from '~/api/admin'
import { backofficeCapabilities } from '~/lib/backoffice/access.js'
import {
  LOOKUP_USER_PARAM,
  LOOKUP_LEGACY_PARAMS,
  createRequestSequence,
  isDirectIdentifier,
  isMissingUser,
  isPermissionError,
  isSearchableTerm,
  lookupErrorMessage,
  normalizeLookupTerm,
  readLookupTarget,
} from '~/lib/backoffice/lookup.js'

definePageMeta({
  middleware: 'moderator',
  layout: 'dashboard'
})

const { t } = useI18n()

useOpnSeoMeta({
  title: t('admin.page.title')
})

const alert = useAlert()
const router = useRouter()
const route = useRoute()
const authStore = useAuthStore()

/**
 * The only tab a moderator can open, so what it offers has to be derived from
 * the same source the console's navigation uses — not from an inline
 * `user.admin` check that drifts away from it.
 */
const capabilities = computed(() => backofficeCapabilities(authStore.user))

const searchRef = ref(null)
const term = ref('')
const templateOpen = ref(false)
const templateLoading = ref(false)
const createTemplateForm = useForm({ template_prompt: '' })

const searchState = reactive({
  query: '',
  results: [],
  total: 0,
  truncated: false,
  busy: false,
  error: '',
  searched: false,
})

const profile = reactive({
  user: null,
  workspaces: [],
  context: {},
  loading: false,
  error: '',
  permissionDenied: false,
  /** The identifier that resolved to nothing, so the empty state can quote it. */
  identifier: '',
  notFound: false,
})

// Two independent races: the operator retyping the search, and the operator
// picking a different candidate while the first profile is still loading.
const searchSequence = createRequestSequence()
const profileSequence = createRequestSequence()

const selectedUser = computed(() => profile.user)
const workspaces = computed(() => profile.workspaces ?? [])
const context = computed(() => profile.context ?? {})
const hasBillingCustomer = computed(() => Boolean(profile.context?.has_customer))

async function runSearch() {
  const value = normalizeLookupTerm(term.value)

  if (!value) {
    searchState.error = t('admin.backoffice.lookup.error_empty')
    searchState.results = []
    searchState.searched = false
    return
  }

  if (!isSearchableTerm(value)) {
    searchState.error = t('admin.backoffice.lookup.error_too_short')
    searchState.results = []
    searchState.searched = false
    return
  }

  const ticket = searchSequence.next()
  searchState.busy = true
  searchState.error = ''

  try {
    const response = await adminApi.searchUsers(value)
    // A slower earlier request must not repaint results for a term the
    // operator has already moved on from.
    if (!searchSequence.isCurrent(ticket)) return

    searchState.query = response?.query ?? value
    searchState.results = response?.results ?? []
    searchState.total = response?.total ?? searchState.results.length
    searchState.truncated = Boolean(response?.truncated)
    searchState.searched = true

    // Only skip the chooser when there is genuinely nothing to choose: one
    // candidate, and no further matches hidden behind the result cap.
    if (searchState.results.length === 1 && searchState.total === 1) {
      await selectCandidate(searchState.results[0])
    }
  } catch (error) {
    if (!searchSequence.isCurrent(ticket)) return
    searchState.results = []
    searchState.searched = true
    searchState.error = lookupErrorMessage(error, t('admin.backoffice.lookup.search_failed'))
  } finally {
    if (searchSequence.isCurrent(ticket)) searchState.busy = false
  }
}

async function selectCandidate(candidate) {
  const identifier = candidate?.id ?? candidate
  if (identifier === null || identifier === undefined || identifier === '') return
  await loadProfile(identifier, { canonicalize: true })
}

/**
 * @param identifier  id or email accepted by `fetch-user`.
 * @param canonicalize  Rewrite the address bar to `?user=<id>` so a reload, or
 *   a link pasted to a colleague, lands on the same account.
 */
async function loadProfile(identifier, { canonicalize = true, announce = true } = {}) {
  const ticket = profileSequence.next()
  profile.loading = true
  profile.error = ''
  profile.permissionDenied = false
  profile.notFound = false
  profile.identifier = String(identifier ?? '')

  try {
    const data = await adminApi.fetchUser(identifier)
    if (!profileSequence.isCurrent(ticket)) return

    profile.user = data?.user ?? null
    profile.workspaces = data?.workspaces ?? []
    profile.context = data?.context ?? {}

    if (canonicalize && profile.user?.id) syncUrl(profile.user.id)
    if (announce && profile.user) {
      alert.success(t('admin.toasts.user_fetched', { name: profile.user.name || profile.user.email }))
    }
  } catch (error) {
    if (!profileSequence.isCurrent(ticket)) return
    profile.user = null
    profile.workspaces = []
    profile.context = {}
    profile.permissionDenied = isPermissionError(error)
    profile.notFound = isMissingUser(error)
    profile.error = profile.notFound
      ? ''
      : lookupErrorMessage(error, t('admin.backoffice.lookup.profile_error_body'))
  } finally {
    if (profileSequence.isCurrent(ticket)) profile.loading = false
  }
}

function syncUrl(userId) {
  const canonical = String(userId)
  const alreadyCanonical = route.query[LOOKUP_USER_PARAM] === canonical
    && LOOKUP_LEGACY_PARAMS.every((key) => !route.query[key])
  if (alreadyCanonical) return

  const query = { ...route.query }
  // Collapse whichever historic parameter got us here onto the canonical one,
  // so what an operator copies out of the address bar is always the same shape.
  for (const key of LOOKUP_LEGACY_PARAMS) delete query[key]
  query[LOOKUP_USER_PARAM] = canonical

  router.replace({ query })
}

function clearUrl() {
  const query = { ...route.query }
  let changed = false
  for (const key of [LOOKUP_USER_PARAM, ...LOOKUP_LEGACY_PARAMS]) {
    if (key in query) {
      delete query[key]
      changed = true
    }
  }
  if (changed) router.replace({ query })
}

function onUserUpdate(updatedUser) {
  // Actions emit only the user row; the workspaces and context that came back
  // with the lookup have to survive, or the summary empties out mid-session.
  profile.user = { ...profile.user, ...updatedUser }
}

function reloadProfile() {
  const identifier = profile.user?.id
  if (!identifier) return undefined
  return loadProfile(identifier, { canonicalize: false, announce: false })
}

async function startOver() {
  profileSequence.cancel()
  searchSequence.cancel()
  profile.user = null
  profile.workspaces = []
  profile.context = {}
  profile.error = ''
  profile.permissionDenied = false
  profile.notFound = false
  profile.identifier = ''
  profile.loading = false
  searchState.query = ''
  searchState.results = []
  searchState.total = 0
  searchState.truncated = false
  searchState.error = ''
  searchState.searched = false
  searchState.busy = false
  term.value = ''
  clearUrl()
  await nextTick()
  searchRef.value?.focus()
}

async function createTemplate() {
  if (!createTemplateForm.template_prompt) {
    alert.error(t('admin.toasts.template_prompt_required'))
    return
  }

  templateLoading.value = true
  try {
    const data = await adminApi.createTemplate({
      template_prompt: createTemplateForm.template_prompt
    })
    createTemplateForm.reset()
    alert.success(t('admin.toasts.template_created'))
    router.push({ name: 'templates-slug', params: { slug: data.template_slug } })
  } catch (error) {
    alert.error(lookupErrorMessage(error, t('admin.backoffice.lookup.template_failed')))
  } finally {
    templateLoading.value = false
  }
}

/**
 * Deep links, including the historic `?identifier=`/`?user_id=`/`?impersonate=`
 * forms six other tabs still emit. Watching the route — rather than reading
 * `window.location` once on mount — means arriving here again from the command
 * palette with a different account actually reloads the profile.
 */
watch(
  () => readLookupTarget(route.query),
  (target) => {
    if (!target) return
    if (profile.user && String(profile.user.id) === String(target)) return
    if (!isDirectIdentifier(target) && !isSearchableTerm(target)) return
    term.value = target
    loadProfile(target)
  },
  { immediate: true }
)
</script>
