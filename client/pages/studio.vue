<template>
  <div :dir="direction" class="studio flex flex-col" data-testid="studio-shell">
    <div class="flex-1 px-4 py-5 sm:px-6 lg:px-8">
      <div class="mx-auto w-full max-w-7xl">
        <AppBreadcrumbs :items="breadcrumbs" />

        <!--
          Client-only on purpose: whether the studio exists at all depends on
          the current workspace's features, which arrive from a query. Rendered
          on the server, the gate would answer before the workspace is known and
          the client would hydrate a different page.
        -->
        <ClientOnly>
          <div v-if="!ready" class="space-y-4" aria-busy="true">
            <USkeleton class="h-10 w-full max-w-md rounded-xl" />
            <USkeleton class="h-28 w-full rounded-2xl" />
            <USkeleton class="h-96 w-full rounded-2xl" />
          </div>

          <StudioNoAccess
            v-else-if="!enabled || paused"
            class="mt-4"
            :failed="failed"
            :paused="paused"
            :retrying="accessQuery.isFetching.value"
            @retry="retry"
          />

          <template v-else>
            <!-- The studio is named in the trail and the sidebar; this row holds only its sections -->
            <div class="mb-5 flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-ink-100">
              <!-- The other workspaces with the studio, when there are any: the switch stays in the studio -->
              <StudioWorkspaceSwitcher class="pb-1.5" />

              <nav :aria-label="t('studio.nav.aria')" class="-mb-px flex min-w-0 gap-0.5 overflow-x-auto sm:gap-1">
                <NuxtLink
                  v-for="tab in tabs"
                  :key="tab.key"
                  :to="tab.to"
                  :aria-current="tab.active ? 'page' : undefined"
                  class="flex shrink-0 items-center gap-1.5 rounded-t-md border-b-2 px-2 py-2.5 text-sm font-medium t-fast focus-visible:outline-none sm:px-3 focus-visible:ring-2 focus-visible:ring-brand-500/60 focus-visible:ring-offset-2"
                  :class="tab.active
                    ? 'border-brand-500 text-brand-700'
                    : 'border-transparent text-ink-500 hover:border-ink-200 hover:text-ink-800'"
                  :data-testid="`studio-tab-${tab.key}`"
                >
                  <UIcon :name="tab.icon" class="hidden h-4 w-4 sm:block" aria-hidden="true" />
                  {{ tab.label }}
                </NuxtLink>
              </nav>

              <div class="ms-auto flex min-w-0 items-center gap-2">
                <!-- An organisation's contract: its pooled AI requests, always in sight (nothing otherwise) -->
                <EnterpriseUsageChip v-if="workspace?.enterprise" class="pb-1.5" :workspace="workspace" />

                <!-- The page's own quiet line: what it holds and its two small controls (the library teleports them here) -->
                <div id="studio-tab-tools" class="ms-auto flex min-w-0 items-center gap-2 pb-1.5 empty:hidden" />
              </div>

              <!-- Development only: it floats, so the page measures as it will in production -->
              <span
                v-if="isDevBuild && mockOn"
                class="fixed bottom-3 start-3 z-50 inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-800 ring-1 ring-inset ring-amber-200"
                data-testid="studio-dev-mock"
              >
                <UIcon name="i-heroicons-beaker" class="h-3.5 w-3.5" aria-hidden="true" />
                {{ t('studio.dev_mock') }}
              </span>
            </div>

            <EnterpriseUsageNotice
              v-if="workspace?.enterprise"
              class="mb-5"
              :workspace="workspace"
              :subjects="['contract', 'ai']"
            />

            <!-- The engine starting after the power switch let it sleep: said above the page, never in its way -->
            <StudioWakeBanner :state="wakeState" />

            <!-- Keyed by workspace: a switch starts each page afresh rather than carrying another workspace's state -->
            <NuxtPage :key="workspace?.id" />
          </template>

          <template #fallback>
            <div class="space-y-4" aria-busy="true">
              <USkeleton class="h-10 w-full max-w-md rounded-xl" />
              <USkeleton class="h-28 w-full rounded-2xl" />
              <USkeleton class="h-96 w-full rounded-2xl" />
            </div>
          </template>
        </ClientOnly>
      </div>
    </div>
  </div>
</template>

<script setup>
/**
 * Formy Document Studio (סטודיו מסמכים) — the shell around every studio page.
 *
 * The studio is a mini-app for an organisation's printable forms: a library,
 * free-text requests compiled into reviewable plans, background runs with a
 * graded result per document, and new forms from the organisation's template.
 * This wrapper owns what every studio page shares: the gate, the trail and the
 * section tabs. Children append their own leaf to the trail.
 *
 * Access is the API's answer for this workspace (`/studio/{workspace}/access`);
 * without it the pages say so calmly instead of erroring.
 *
 * The studio's power switch (`/admin/studio-power`) is met here too, once for
 * every page: opening the studio wakes its engine, with a quiet banner while
 * it starts, and a studio closed for now shows as paused rather than refused.
 */
import { computed, onMounted, ref, watch } from 'vue'
import AppBreadcrumbs from '~/components/dashboard/AppBreadcrumbs.vue'
import StudioNoAccess from '~/components/studio/StudioNoAccess.vue'
import StudioWakeBanner from '~/components/studio/StudioWakeBanner.vue'
import StudioWorkspaceSwitcher from '~/components/studio/StudioWorkspaceSwitcher.vue'
import EnterpriseUsageChip from '~/components/enterprise/EnterpriseUsageChip.vue'
import EnterpriseUsageNotice from '~/components/enterprise/EnterpriseUsageNotice.vue'
import { STUDIO_MOCK_STORAGE_KEY } from '~/lib/studio/mock/switch'
import { removeStorageItem, writeStorageItem } from '~/lib/browser/safe-storage'
import { useStudioGate } from '~/composables/studio/useStudioGate'
import { useStudioWake } from '~/composables/studio/useStudioWake'
import { studioPowerSignals } from '~/lib/studio/power'

definePageMeta({
  middleware: ['auth'],
  layout: 'dashboard',
})

const { t } = useI18n()
const route = useRoute()
const { direction } = useAppDirection()
const { dashboardCrumb } = useBreadcrumbs()
const childCrumbs = useChildBreadcrumbsState()

// Development only: `?studio_mock=1` switches the studio onto its stand-in
// API, `?studio_mock=0` back. Never reachable in a production bundle.
if (import.meta.dev && import.meta.client) {
  const requested = route.query.studio_mock
  if (requested === '1') writeStorageItem('local', STUDIO_MOCK_STORAGE_KEY, '1')
  if (requested === '0') removeStorageItem('local', STUDIO_MOCK_STORAGE_KEY)
}

const { workspace, workspaceId, ready, enabled, paused: accessPaused, failed, retry, query: accessQuery, mock: mockOn } = useStudioGate()
const { can } = useWorkspaceAbilities()

// The access answer is kept for the session; a studio closed for now is asked
// again each time it is opened, so one opened again since shows at once.
onMounted(() => {
  if (accessPaused.value) accessQuery.refetch()
})

// A 403 `studio_paused` from any page's call: closed since access was asked.
// Shown at once (before that page's own "no access"), then asked again.
const pausedSeen = ref(false)
watch(() => studioPowerSignals.value.paused, () => {
  if (pausedSeen.value) return
  pausedSeen.value = true
  accessQuery.refetch().finally(() => {
    pausedSeen.value = false
  })
})
const paused = computed(() => accessPaused.value || pausedSeen.value)

const { state: wakeState } = useStudioWake(workspaceId, computed(() => enabled.value && !paused.value))

// The demo-data notice can only exist in a development build: production
// replaces `import.meta.dev` with false, which removes it from the template.
const isDevBuild = import.meta.dev

const breadcrumbs = computed(() => {
  const leaf = childCrumbs.value?.items ?? []
  return [
    dashboardCrumb(),
    { label: t('studio.title'), to: { name: 'studio' }, key: 'studio' },
    ...leaf,
  ]
})

const tabs = computed(() => {
  const name = String(route.name ?? '')
  return [
    {
      key: 'library',
      label: t('studio.nav.library'),
      icon: 'i-heroicons-rectangle-stack',
      to: { name: 'studio' },
      active: name === 'studio' || name.startsWith('studio-documents'),
    },
    {
      key: 'runs',
      label: t('studio.nav.runs'),
      icon: 'i-heroicons-clock',
      to: { name: 'studio-runs' },
      active: name.startsWith('studio-runs'),
    },
    {
      key: 'new',
      label: t('studio.nav.new_form'),
      icon: 'i-heroicons-document-plus',
      to: { name: 'studio-new' },
      active: name === 'studio-new' || name.startsWith('studio-templates'),
    },
    // The organisation profile, for the admins of a workspace a contract covers while it is in force.
    ...(workspace.value?.is_admin && ['active', 'grace'].includes(workspace.value?.enterprise?.phase)
      ? [{
          key: 'profile',
          label: t('studio.nav.profile'),
          icon: 'i-heroicons-identification',
          to: { name: 'studio-profile' },
          active: name === 'studio-profile',
        }]
      : []),
    // The audit trail, for the workspace's admins when the contract includes an activity log.
    ...(workspace.value?.is_admin && can('activity_log')
      ? [{
          key: 'audit',
          label: t('studio.nav.audit'),
          icon: 'i-heroicons-clipboard-document-list',
          to: { name: 'studio-audit' },
          active: name === 'studio-audit',
        }]
      : []),
  ]
})

useOpnSeoMeta({
  title: () => t('studio.title'),
  robots: 'noindex, nofollow',
})
</script>

<style>
/* The admin's floating plan switcher repeats the plan the sidebar already names, and on a
   phone it sits on the studio's rows. The studio leaves it out; stopping an impersonation stays. */
body:has([data-testid='studio-shell']) #admin-actions > button {
  display: none;
}
</style>
