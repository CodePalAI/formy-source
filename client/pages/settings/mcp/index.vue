<template>
  <div :dir="direction" class="mx-auto max-w-4xl px-4 py-7 sm:px-7 sm:py-9 ph-no-capture sentry-block" data-journey-private>
    <AppBreadcrumbs :items="breadcrumbs" />

    <header class="mb-8">
      <h1 class="text-2xl font-semibold tracking-tight text-ink-950">{{ t('mcp.connections_title') }}</h1>
      <p class="mt-2 max-w-[65ch] text-[0.9375rem] leading-relaxed text-ink-600">{{ t(authoring ? 'mcp.connections_intro' : 'mcp.connections_intro_read') }}</p>
    </header>

    <McpErrorNotice v-if="connections.session.problem.value" :error="connections.session.problem.value" />
    <div v-else-if="listQuery.isPending.value" role="status" class="rounded-xl border border-ink-200 p-6 text-sm text-ink-600">
      {{ t('mcp.loading') }}
    </div>
    <McpErrorNotice v-else-if="listQuery.isError.value" :error="listQuery.error.value" retry :loading="listQuery.isFetching.value" @retry="listQuery.refetch()" />
    <template v-else>
      <McpConnectGuide v-if="!listQuery.data.value?.connections.length" first :waiting="page === 1" :authoring="authoring" />
      <template v-else>
        <div v-if="justConnected" class="mb-6">
          <div class="flex items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4 sm:p-5" role="status">
            <Icon name="i-heroicons-check-circle" class="mt-0.5 size-6 shrink-0 text-emerald-700" aria-hidden="true" />
            <div class="min-w-0">
              <p class="font-semibold text-emerald-950">{{ t('mcp.connect.connected_title', { name: justConnected }) }}</p>
              <p class="mt-1 text-sm leading-relaxed text-emerald-900">{{ t('mcp.connect.connected_help', { name: justConnected }) }}</p>
            </div>
          </div>
          <McpTryPrompts class="mt-5" :authoring="authoring" />
        </div>
        <ul class="space-y-4">
          <li v-for="connection in listQuery.data.value.connections" :key="connection.id" class="rounded-xl border border-ink-200 bg-white p-5 sm:p-6">
            <div class="flex flex-wrap items-start justify-between gap-3">
              <McpClientIdentity :client="connection.client" />
              <UBadge :color="connection.revoked_at || connection.client.revoked ? 'neutral' : connection.reauthorization_required ? 'warning' : 'success'" variant="subtle">
                {{ t(connection.revoked_at || connection.client.revoked ? 'mcp.status_revoked' : connection.reauthorization_required ? 'mcp.status_reauthorize' : 'mcp.status_active') }}
              </UBadge>
            </div>
            <dl class="mt-4 grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
              <div><dt class="text-ink-500">{{ t('mcp.consented_at') }}</dt><dd class="mt-1 text-ink-800"><time :datetime="connection.consented_at">{{ formatTime(connection.consented_at) }}</time></dd></div>
              <div><dt class="text-ink-500">{{ t('mcp.last_used') }}</dt><dd class="mt-1 text-ink-800">{{ connection.last_used_at ? formatTime(connection.last_used_at) : t('mcp.never_used') }}</dd></div>
              <div><dt class="text-ink-500">{{ t('mcp.access_expires') }}</dt><dd class="mt-1 text-ink-800"><time :datetime="connection.consent_expires_at">{{ formatTime(connection.consent_expires_at) }}</time></dd></div>
              <div><dt class="text-ink-500">{{ t('mcp.consent_version') }}</dt><dd class="mt-1 text-ink-800">{{ connection.consent_version }}</dd></div>
            </dl>
            <details class="mt-4 border-t border-ink-100 pt-2">
              <summary class="min-h-11 cursor-pointer py-3 text-sm font-medium text-brand-700 focus-visible:outline-2 focus-visible:outline-brand-600">
                {{ t('mcp.view_access') }}
              </summary>
              <McpAuthoritySummary :authority="connection.authority" />
              <p class="mt-3 break-all text-xs text-ink-500">{{ t('mcp.connection_id') }} <bdi dir="ltr">{{ connection.id }}</bdi></p>
            </details>
            <p v-if="connection.reauthorization_required && !connection.revoked_at" class="mt-3 text-sm leading-relaxed text-amber-900">{{ t('mcp.reauthorization_help') }}</p>
            <div v-if="!connection.revoked_at && !connection.client.revoked" class="mt-4 flex flex-wrap gap-3">
              <UButton color="neutral" variant="outline" class="min-h-11" :label="t('mcp.reduce_access')" @click="openEdit(connection.id)" />
              <UButton color="error" variant="ghost" class="min-h-11" :label="t('mcp.disconnect')" @click="openRevoke(connection)" />
            </div>
          </li>
        </ul>
        <nav v-if="page > 1 || listQuery.data.value?.has_more" class="mt-5 flex items-center gap-3" :aria-label="t('mcp.connection_pages')">
          <UButton color="neutral" variant="outline" class="min-h-11" :disabled="page === 1" :label="t('mcp.previous')" @click="page--" />
          <span class="text-sm text-ink-600">{{ t('mcp.page_number', { page }) }}</span>
          <UButton color="neutral" variant="outline" class="min-h-11" :disabled="!listQuery.data.value?.has_more" :label="t('mcp.next')" @click="page++" />
        </nav>
      </template>
    </template>

    <p class="mt-4 min-h-5 text-sm font-medium text-emerald-800" role="status" aria-live="polite">{{ saved }}</p>
    <template v-if="hasConnections">
      <p class="mt-1 max-w-[70ch] text-sm leading-relaxed text-ink-600">{{ t('mcp.disconnect_effect') }}</p>
      <details class="group mt-10 border-t border-ink-200 pt-4">
        <summary class="flex min-h-12 cursor-pointer list-none items-center gap-3 rounded-lg py-2 focus-visible:outline-2 focus-visible:outline-brand-600 [&::-webkit-details-marker]:hidden">
          <Icon name="i-heroicons-plus-circle" class="size-6 shrink-0 text-brand-700" aria-hidden="true" />
          <span class="min-w-0 flex-1">
            <span class="block text-base font-semibold text-ink-950">{{ t('mcp.connect.title_more') }}</span>
            <span class="block text-sm text-ink-600">{{ t('mcp.connect.title_more_help') }}</span>
          </span>
          <Icon name="i-heroicons-chevron-down" class="size-5 shrink-0 text-ink-500 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none" aria-hidden="true" />
        </summary>
        <McpConnectGuide class="pt-4" embedded />
      </details>
    </template>
    <p class="mt-8 max-w-[70ch] text-sm leading-relaxed text-ink-500">{{ t('mcp.plan_limits') }}</p>

    <UModal
      :open="!!editId"
      :title="t('mcp.reduce_access')"
      :description="t('mcp.reduction_help')"
      :dismissible="!reduceMutation.isPending.value"
      :ui="{ content: 'sm:max-w-3xl' }"
      @update:open="value => { if (!value && !reduceMutation.isPending.value) editId = null }"
    >
      <template #body>
        <p v-if="detailQuery.isPending.value || (detailQuery.isFetching.value && !draft)" role="status" class="text-sm text-ink-600">{{ t('mcp.loading') }}</p>
        <McpErrorNotice v-else-if="detailQuery.isError.value" :error="detailQuery.error.value" retry :loading="detailQuery.isFetching.value" @retry="reloadEdit" />
        <template v-else-if="detailQuery.data.value && draft">
          <p class="mb-5 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm leading-relaxed text-amber-950">{{ t('mcp.reduction_warning') }}</p>
          <McpErrorNotice v-if="writeError" class="mb-4" :error="writeError" />
          <UButton
            v-if="writeError"
            class="mb-4 min-h-11"
            color="neutral"
            variant="outline"
            :label="t('mcp.reload_access')"
            @click="reloadEdit"
          />
          <McpAuthorityEditor
            v-if="!reviewing"
            v-model="draft"
            :grants="[]"
            :ceiling="detailQuery.data.value.authority"
            :session="connections.session"
            :disabled="reduceMutation.isPending.value || !!writeError"
          />
          <div v-else class="space-y-4">
            <h3 class="text-base font-semibold text-ink-950">{{ t('mcp.review_reduction') }}</h3>
            <McpAuthoritySummary :authority="draft" />
          </div>
        </template>
      </template>
      <template #footer>
        <div class="flex w-full flex-wrap gap-3">
          <UButton
            v-if="!reviewing"
            class="min-h-11"
            :label="t('mcp.review_reduction')"
            :disabled="!canReduce || !!writeError"
            @click="reviewing = true"
          />
          <UButton
            v-else
            class="min-h-11"
            :label="t('mcp.save_reduction')"
            :loading="reduceMutation.isPending.value"
            :disabled="!canReduce || !!writeError || reduceMutation.isPending.value"
            @click="saveReduction"
          />
          <UButton v-if="reviewing" color="neutral" variant="outline" class="min-h-11" :label="t('mcp.edit_selection')" :disabled="reduceMutation.isPending.value" @click="reviewing = false" />
          <UButton color="neutral" variant="ghost" class="min-h-11 sm:ms-auto" :label="t('mcp.cancel')" :disabled="reduceMutation.isPending.value" @click="editId = null" />
        </div>
      </template>
    </UModal>

    <UModal
      :open="!!revokeTarget"
      :title="t('mcp.disconnect_title')"
      :description="t('mcp.disconnect_effect')"
      :dismissible="!revokeMutation.isPending.value"
      @update:open="value => { if (!value && !revokeMutation.isPending.value) revokeTarget = null }"
    >
      <template #body>
        <McpClientIdentity v-if="revokeTarget" :client="revokeTarget.client" />
        <McpErrorNotice v-if="revokeError" class="mt-4" :error="revokeError" />
      </template>
      <template #footer>
        <div class="flex w-full flex-wrap gap-3">
          <UButton color="neutral" variant="outline" class="min-h-11" :label="t('mcp.cancel')" :disabled="revokeMutation.isPending.value" autofocus @click="revokeTarget = null" />
          <UButton color="error" class="min-h-11 sm:ms-auto" :label="t('mcp.confirm_disconnect')" :disabled="revokeMutation.isPending.value" :loading="revokeMutation.isPending.value" @click="revoke" />
        </div>
      </template>
    </UModal>
  </div>
</template>

<script setup>
import { useMcpConnections } from '~/composables/query/useMcpConnections'
import AppBreadcrumbs from '~/components/dashboard/AppBreadcrumbs.vue'
import { copyMcpAuthority, equalMcpAuthority, isMcpAuthorityReduction } from '~/lib/mcp/authority.js'
import { sanitizeMcpError } from '~/lib/mcp/errors.js'

definePageMeta({ layout: 'dashboard', middleware: ['auth'], pageTransition: false, layoutTransition: false })
const { t, locale } = useI18n()
const { direction } = useAppDirection()
const { dashboardCrumb } = useBreadcrumbs()
const breadcrumbs = computed(() => [dashboardCrumb(), { label: t('mcp.connections_title') }])
const connections = useMcpConnections()
const page = ref(1)
// While nothing is connected yet the customer is finishing consent in another
// tab; poll so the page answers the moment the connection exists.
const listQuery = connections.list(page, {
  refetchInterval: query => (page.value === 1 && query.state.data?.connections?.length === 0 ? 5000 : false),
  refetchOnWindowFocus: true,
})
const knownConnections = ref(null)
const justConnected = ref('')
const authoring = computed(() => listQuery.data.value?.capabilities?.draft_authoring === true)
const hasConnections = computed(() => !connections.session.problem.value && !listQuery.isPending.value
  && !listQuery.isError.value && !!listQuery.data.value?.connections.length)
const editId = ref(null)
const draft = ref(null)
const reviewing = ref(false)
const writeError = ref(null)
const saved = ref('')
const detailQuery = connections.detail(editId)
const reduceMutation = connections.reduce(detailQuery.data)
const revokeTarget = ref(null)
const revokeError = ref(null)
const revokeMutation = connections.revoke(computed(() => revokeTarget.value?.id))
const canReduce = computed(() => draft.value && detailQuery.data.value
  && !detailQuery.data.value.revoked_at && !detailQuery.data.value.client.revoked
  && isMcpAuthorityReduction(draft.value, detailQuery.data.value.authority)
  && !equalMcpAuthority(draft.value, detailQuery.data.value.authority))

function formatTime(value) {
  return new Intl.DateTimeFormat(locale.value, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value))
}
function openEdit(id) {
  saved.value = ''
  writeError.value = null
  reviewing.value = false
  draft.value = null
  editId.value = id
}
function reloadEdit() {
  writeError.value = null
  reviewing.value = false
  draft.value = null
  return detailQuery.refetch().then(result => {
    if (result.error) writeError.value = sanitizeMcpError(result.error)
    else if (result.data) draft.value = copyMcpAuthority(result.data.authority)
  })
}
function saveReduction() {
  if (!canReduce.value || reduceMutation.isPending.value) return
  writeError.value = null
  return reduceMutation.mutateAsync(copyMcpAuthority(draft.value)).then(() => {
    editId.value = null
    saved.value = t('mcp.reduction_saved')
  }).catch(error => { writeError.value = sanitizeMcpError(error) })
}
function openRevoke(connection) {
  saved.value = ''
  revokeError.value = null
  revokeTarget.value = connection
}
function revoke() {
  if (!revokeTarget.value || revokeMutation.isPending.value) return
  revokeError.value = null
  return revokeMutation.mutateAsync().then(() => {
    revokeTarget.value = null
    saved.value = t('mcp.disconnected')
  }).catch(error => { revokeError.value = sanitizeMcpError(error) })
}
watch(() => listQuery.data.value?.connections, list => {
  if (!list || page.value !== 1) return
  const ids = new Set(list.map(connection => connection.id))
  if (knownConnections.value) {
    const added = list.filter(connection => !knownConnections.value.has(connection.id) && !connection.revoked_at)
    if (added.length) justConnected.value = added[0].client.name
  }
  knownConnections.value = ids
}, { immediate: true })
watch(() => detailQuery.data.value, value => {
  if (value) draft.value = copyMcpAuthority(value.authority)
})
watch(connections.session.generation, () => {
  editId.value = null
  draft.value = null
  revokeTarget.value = null
  saved.value = ''
  knownConnections.value = null
  justConnected.value = ''
})

useHead({ meta: [{ name: 'referrer', content: 'no-referrer' }] })
useOpnSeoMeta({ title: t('mcp.connections_title'), robots: 'noindex, nofollow' })
</script>
