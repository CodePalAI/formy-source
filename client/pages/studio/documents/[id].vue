<template>
  <div data-testid="studio-document">
    <StudioNoAccess v-if="forbidden" class="mt-4" />

    <div
      v-else-if="notFound"
      class="mx-auto flex max-w-lg flex-col items-center rounded-2xl border border-ink-200/70 bg-white px-6 py-12 text-center"
    >
      <UIcon name="i-heroicons-document-magnifying-glass" class="h-10 w-10 text-ink-300" aria-hidden="true" />
      <h1 class="mt-3 text-lg font-semibold text-ink-900">{{ t('studio.document.not_found') }}</h1>
      <p class="mt-1 text-sm text-ink-600">{{ t('studio.document.not_found_body') }}</p>
      <UButton class="mt-4" color="neutral" variant="outline" :to="{ name: 'studio' }" :label="t('studio.document.back')" />
    </div>

    <DashboardErrorState
      v-else-if="query.isError.value && !document"
      :title="t('studio.document.load_error')"
      :loading="query.isFetching.value"
      @retry="query.refetch()"
    />

    <div v-else-if="!document" class="flex flex-col gap-4" aria-busy="true">
      <USkeleton class="h-8 w-1/2 rounded-lg" />
      <USkeleton class="h-4 w-1/3 rounded" />
      <div class="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <USkeleton class="aspect-[1/1.2] w-full rounded-2xl" />
        <USkeleton class="h-96 w-full rounded-2xl" />
      </div>
    </div>

    <template v-else>
      <!-- Below 1280 the actions take their own row under the title, which keeps the width -->
      <header class="mb-5 flex flex-col gap-4 xl:flex-row xl:items-start xl:justify-between">
        <div class="min-w-0">
          <h1 class="text-2xl font-semibold leading-tight text-balance text-ink-900" dir="auto">{{ keepDash(document.title || displayFilename(document.original_filename)) }}</h1>
          <p v-if="document.folder" class="mt-1.5 text-sm text-ink-600" dir="auto">{{ document.folder }}</p>
          <div class="mt-2.5">
            <HealthBadges :document="document" :max="5" />
          </div>
        </div>

        <div class="flex shrink-0 flex-wrap items-center gap-2">
          <UButton
            color="neutral"
            variant="outline"
            icon="i-heroicons-arrow-down-tray"
            :loading="downloading === currentVersion?.id"
            :disabled="!currentVersion"
            :label="t('studio.document.download')"
            @click="download(currentVersion)"
          />
          <UButton
            v-if="canWrite"
            color="primary"
            icon="i-heroicons-sparkles"
            :label="t('studio.document.ask')"
            data-testid="studio-document-ask"
            @click="askOpen = true"
          />
          <UDropdownMenu v-if="canWrite" :items="menuItems">
            <UButton color="neutral" variant="ghost" icon="i-heroicons-ellipsis-horizontal" :aria-label="t('studio.document.more')" />
          </UDropdownMenu>
        </div>
      </header>

      <p
        v-if="document.status === 'inspecting'"
        class="mb-4 flex items-center gap-2 rounded-xl bg-brand-50 px-3.5 py-2.5 text-sm text-brand-900 ring-1 ring-inset ring-brand-100"
        role="status"
      >
        <UIcon name="i-heroicons-arrow-path" class="h-4 w-4 text-brand-600 motion-safe:animate-spin" aria-hidden="true" />
        {{ t('studio.document.inspecting') }}
      </p>

      <div class="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <!-- Preview -->
        <section class="min-w-0 rounded-2xl border border-ink-200/80 bg-white" aria-labelledby="studio-doc-preview-title">
          <div class="flex flex-wrap items-center justify-between gap-2 border-b border-ink-100 px-4 py-3 sm:px-5">
            <h2 id="studio-doc-preview-title" class="text-sm font-semibold text-ink-900">{{ t('studio.document.preview') }}</h2>
            <span v-if="viewedVersion" class="text-xs font-medium text-ink-600" role="status">
              {{ viewedVersion.isProposal ? t('studio.document.viewing_proposal') : t('studio.document.viewing', { number: viewedVersion.number }) }}
            </span>
          </div>
          <div class="bg-ink-50/70 p-4 sm:p-6">
            <div v-if="pagesQuery.isLoading.value" class="mx-auto max-w-2xl" aria-busy="true">
              <USkeleton class="aspect-[1/1.414] w-full rounded-md" />
            </div>
            <ol v-else-if="previewPages.length" class="mx-auto flex max-w-2xl flex-col gap-4">
              <li v-for="page in previewPages" :key="page.page" class="overflow-hidden bg-white shadow-[0_2px_10px_-4px_rgba(15,23,42,0.35)] ring-1 ring-ink-200">
                <img :src="page.url" :alt="t('studio.viewer.page', { page: page.page, pages: previewPages.length })" class="block h-auto w-full" loading="lazy" decoding="async">
              </li>
            </ol>
            <p v-else class="py-16 text-center text-sm text-ink-500">{{ t('studio.document.preview_unavailable') }}</p>
          </div>
        </section>

        <div class="flex flex-col gap-5">
          <!-- Versions -->
          <section class="rounded-2xl border border-ink-200/80 bg-white" aria-labelledby="studio-doc-versions-title">
            <h2 id="studio-doc-versions-title" class="border-b border-ink-100 px-4 py-3 text-sm font-semibold text-ink-900 sm:px-5">
              {{ t('studio.document.versions') }}
            </h2>
            <ol class="relative px-4 py-3 sm:px-5">
              <li v-for="(version, index) in versions" :key="version.id" class="relative flex gap-3 pb-4 last:pb-0">
                <span
                  v-if="index < versions.length - 1"
                  class="absolute bottom-0 top-6 w-px bg-ink-200"
                  style="inset-inline-start: 0.6875rem;"
                  aria-hidden="true"
                />
                <span
                  class="relative z-10 mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full ring-1 ring-inset"
                  :class="isCurrent(version) ? 'bg-brand-600 text-white ring-brand-600' : 'bg-white text-ink-500 ring-ink-300'"
                  aria-hidden="true"
                >
                  <UIcon :name="isCurrent(version) ? 'i-heroicons-check' : (version.run ? 'i-heroicons-sparkles' : 'i-heroicons-arrow-up-tray')" class="h-3.5 w-3.5" />
                </span>
                <div class="min-w-0 flex-1">
                  <p class="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span class="text-sm font-semibold text-ink-900">{{ t('studio.document.version', { number: version.number }) }}</span>
                    <UBadge v-if="isCurrent(version)" color="primary" variant="subtle" size="md" class="text-brand-700">{{ t('studio.document.current') }}</UBadge>
                    <UBadge v-if="version.number === 1 || !version.run" color="neutral" variant="outline" size="md">{{ t('studio.document.original') }}</UBadge>
                  </p>
                  <p class="mt-0.5 text-xs leading-5 text-ink-600" dir="auto">
                    <NuxtLink
                      v-if="version.run?.id"
                      :to="{ name: 'studio-runs-id', params: { id: version.run.id } }"
                      class="underline-offset-2 hover:text-brand-700 hover:underline"
                    >{{ t('studio.document.from_run', { instruction: oneLine(version.run.instruction) }) }}</NuxtLink>
                    <template v-else>{{ t('studio.document.uploaded') }}</template>
                  </p>
                  <p class="mt-0.5 text-xs text-ink-500">
                    <time :datetime="version.created_at">{{ when(version.created_at) }}</time>
                    <template v-if="version.created_by?.name"> · {{ t('studio.document.by', { name: version.created_by.name }) }}</template>
                    <template v-if="version.size"> · <bdi>{{ size(version.size) }}</bdi></template>
                  </p>
                  <div class="mt-2 flex flex-wrap items-center gap-1">
                    <UButton
                      color="neutral"
                      :variant="viewedVersion?.id === version.id ? 'soft' : 'ghost'"
                      size="xs"
                      icon="i-heroicons-eye"
                      :aria-pressed="viewedVersion?.id === version.id"
                      :aria-label="t('studio.document.view_version', { number: version.number })"
                      @click="viewVersion(version)"
                    />
                    <UButton
                      color="neutral"
                      variant="ghost"
                      size="xs"
                      icon="i-heroicons-arrow-down-tray"
                      :loading="downloading === version.id"
                      :aria-label="t('studio.document.download_aria', { number: version.number })"
                      @click="download(version)"
                    />
                    <UButton
                      v-if="canWrite && !isCurrent(version)"
                      color="neutral"
                      variant="outline"
                      size="xs"
                      icon="i-heroicons-arrow-uturn-left"
                      :label="t('studio.document.rollback', { number: version.number })"
                      :data-testid="`studio-rollback-${version.number}`"
                      @click="askRollback(version)"
                    />
                  </div>
                </div>
              </li>
            </ol>
            <DocumentProposals
              v-if="proposals.length"
              :proposals="proposals"
              :viewed-id="viewedVersion?.isProposal ? viewedVersion.id : null"
              :downloading="downloading"
              :when="when"
              @view="viewVersion"
              @download="download"
            />
          </section>

          <!-- Changes that touched this form -->
          <section
            v-if="documentRuns.length"
            class="rounded-2xl border border-ink-200/80 bg-white p-4 sm:p-5"
            aria-labelledby="studio-doc-runs-title"
          >
            <h2 id="studio-doc-runs-title" class="text-sm font-semibold text-ink-900">{{ t('studio.document.runs') }}</h2>
            <ul class="mt-2 flex flex-col divide-y divide-ink-100">
              <li v-for="run in documentRuns" :key="run.id" class="flex items-center gap-2 py-2">
                <NuxtLink
                  :to="{ name: 'studio-runs-id', params: { id: run.id } }"
                  class="min-w-0 flex-1 truncate text-sm text-ink-800 underline-offset-2 hover:text-brand-700 hover:underline"
                  dir="auto"
                  :title="oneLine(run.instruction)"
                >{{ oneLine(run.instruction) }}</NuxtLink>
                <GradeBadge :grade="run.item?.grade ?? null" :decision="itemDecision(run.item)" />
              </li>
            </ul>
          </section>

          <!-- What is out of date -->
          <section class="rounded-2xl border border-ink-200/80 bg-white p-4 sm:p-5" aria-labelledby="studio-doc-issues-title">
            <h2 id="studio-doc-issues-title" class="text-sm font-semibold text-ink-900">{{ t('studio.document.issues') }}</h2>
            <p v-if="!issues.length" class="mt-2 flex items-center gap-1.5 text-sm text-emerald-800">
              <UIcon name="i-heroicons-check-circle" class="h-4 w-4 text-emerald-600" aria-hidden="true" />
              {{ t('studio.document.no_issues') }}
            </p>
            <ul v-else class="mt-2 flex flex-col gap-1.5">
              <li v-for="issue in issues" :key="issue.key" class="flex items-start gap-2 text-sm text-ink-800">
                <UIcon :name="HEALTH_ICONS[issue.key]" class="mt-0.5 h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
                <span>{{ t(`studio.health.items.${issue.key}.hint`) }}</span>
              </li>
            </ul>
          </section>

          <!-- Properties -->
          <section class="rounded-2xl border border-ink-200/80 bg-white p-4 sm:p-5" aria-labelledby="studio-doc-props-title">
            <h2 id="studio-doc-props-title" class="text-sm font-semibold text-ink-900">{{ t('studio.document.properties') }}</h2>
            <dl class="mt-2 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-sm">
              <template v-for="row in properties" :key="row.key">
                <dt class="text-ink-500">{{ row.label }}</dt>
                <!-- The value keeps the column's start, like the others; only its own words take their direction -->
                <dd class="min-w-0 truncate text-ink-900" :title="row.value">
                  <bdi v-if="row.dir" :dir="row.dir">{{ row.value }}</bdi>
                  <template v-else>{{ row.value }}</template>
                </dd>
              </template>
            </dl>
          </section>
        </div>
      </div>

      <AskComposerModal
        v-model:open="askOpen"
        :workspace-id="workspaceId"
        :scope="{ kind: 'document', count: 1, documentIds: [document.id] }"
      />

      <UModal
        v-model:open="rollbackOpen"
        :title="rollbackTarget ? t('studio.document.rollback_title', { number: rollbackTarget.number }) : ''"
        :description="rollbackTarget ? t('studio.document.rollback_body', { number: rollbackTarget.number }) : ''"
        :content="{ dir: direction }"
        :ui="{ title: 'text-lg font-semibold text-ink-900', description: 'text-sm leading-6 text-ink-700' }"
        @after:leave="returnFocusRollbackOpen"
      >
        <template #footer>
          <div class="flex w-full justify-end gap-2">
            <UButton color="neutral" variant="ghost" :label="t('common.cancel')" @click="rollbackOpen = false" />
            <UButton
              color="primary"
              icon="i-heroicons-arrow-uturn-left"
              :loading="rollingBack"
              :label="rollbackTarget ? t('studio.document.rollback_confirm', { number: rollbackTarget.number }) : ''"
              data-testid="studio-rollback-confirm"
              @click="confirmRollback"
            />
          </div>
        </template>
      </UModal>

      <UModal
        v-model:open="removeOpen"
        :title="t('studio.document.remove_title')"
        :description="t('studio.document.remove_body')"
        :content="{ dir: direction }"
        :ui="{ title: 'text-lg font-semibold text-ink-900', description: 'text-sm leading-6 text-ink-700' }"
        @after:leave="returnFocusRemoveOpen"
      >
        <template #footer>
          <div class="flex w-full justify-end gap-2">
            <UButton color="neutral" variant="ghost" :label="t('common.cancel')" @click="removeOpen = false" />
            <UButton color="error" class="bg-red-700 hover:bg-red-800" icon="i-heroicons-trash" :loading="removing" :label="t('studio.document.remove_confirm')" @click="confirmRemove" />
          </div>
        </template>
      </UModal>
    </template>
  </div>
</template>

<script setup>
/**
 * One document: what it looks like now, every version it has had, and what is
 * still out of date in it. Any version can be previewed, downloaded or made
 * current again — rolling back moves a pointer and deletes nothing.
 */
import { computed, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import DashboardErrorState from '~/components/dashboard/states/DashboardErrorState.vue'
import StudioNoAccess from '~/components/studio/StudioNoAccess.vue'
import HealthBadges from '~/components/studio/HealthBadges.vue'
import AskComposerModal from '~/components/studio/AskComposerModal.vue'
import GradeBadge from '~/components/studio/GradeBadge.vue'
import DocumentProposals from '~/components/studio/DocumentProposals.vue'
import { itemDecision } from '~/lib/studio/run'
import { studioApi } from '~/api/studio'
import { useStudioGate } from '~/composables/studio/useStudioGate'
import { openDownload, useStudioDocument, useStudioVersionPages } from '~/composables/studio/useStudioDocuments'
import { documentIssues, HEALTH_ICONS, isTaggedPdf } from '~/lib/studio/health'
import { dateTime, displayFilename, fileSize, keepDash, requestText } from '~/lib/studio/format'
import { readableServerMessage } from '~/lib/server-message'
import { useReturnFocus } from '~/composables/studio/useReturnFocus'

definePageMeta({
  middleware: ['auth'],
  layout: 'dashboard',
})

const { t, locale } = useI18n()
const route = useRoute()
const alert = useAlert()
const { direction } = useAppDirection()
const { workspaceId, canWrite } = useStudioGate()
const documentId = computed(() => String(route.params.id ?? ''))

const { query, document, notFound: missing, rollback, remove } = useStudioDocument(workspaceId, documentId)

const errorStatus = computed(() => Number(query.error.value?.status ?? query.error.value?.statusCode ?? 0))
const forbidden = computed(() => errorStatus.value === 403)
const notFound = computed(() => missing.value && !forbidden.value)

useChildBreadcrumbs(() => [{ label: document.value?.title || t('studio.document.properties') }])
useOpnSeoMeta({ title: () => `${document.value?.title || t('studio.document.properties')} · ${t('studio.title')}` })

const versions = computed(() => document.value?.versions ?? [])
const currentVersionId = computed(() => document.value?.current_version?.id ?? versions.value.find(version => version.is_current)?.id ?? versions.value[0]?.id ?? null)
const currentVersion = computed(() => versions.value.find(version => version.id === currentVersionId.value) ?? document.value?.current_version ?? null)

function isCurrent(version) {
  return version.id === currentVersionId.value
}

// --- Preview of the version being looked at ------------------------------------

const viewedVersionId = ref(null)
const proposals = computed(() => document.value?.proposals ?? [])
const viewedVersion = computed(() => [...versions.value, ...proposals.value].find(version => version.id === (viewedVersionId.value ?? currentVersionId.value)) ?? currentVersion.value)

watch(currentVersionId, () => { viewedVersionId.value = null })

const { query: pagesQuery, pages } = useStudioVersionPages(workspaceId, documentId, () => viewedVersion.value?.id ?? null)

const previewPages = computed(() => {
  if (pages.value.length) return pages.value
  const fallback = viewedVersion.value?.thumbnail_url ?? (isCurrent(viewedVersion.value ?? {}) ? document.value?.thumbnail_url : null)
  return fallback ? [{ page: 1, url: fallback }] : []
})

function viewVersion(version) {
  viewedVersionId.value = version.id
}

// --- Facts ------------------------------------------------------------------------

const issues = computed(() => documentIssues(document.value))
const documentRuns = computed(() => (Array.isArray(document.value?.runs) ? document.value.runs.slice(0, 8) : []))

const properties = computed(() => {
  const doc = document.value
  if (!doc) return []
  const accessibility = doc.format === 'pdf'
    ? (isTaggedPdf(doc) ? t('studio.document.accessible_yes') : t('studio.document.accessible_no'))
    : t('studio.document.accessible_word')
  return [
    { key: 'code', label: t('studio.document.props.code'), value: doc.form_code || '—' },
    { key: 'version', label: t('studio.document.props.version_label'), value: doc.version_label || '—' },
    { key: 'format', label: t('studio.document.props.format'), value: String(doc.format || '').toUpperCase() },
    { key: 'pages', label: t('studio.document.props.pages'), value: doc.page_count ? String(doc.page_count) : '—' },
    { key: 'size', label: t('studio.document.props.page_size'), value: doc.page_size || '—' },
    { key: 'language', label: t('studio.document.props.language'), value: doc.language ? t(`studio.filters.language.${['he', 'ar', 'mixed', 'other'].includes(doc.language) ? doc.language : 'other'}`) : '—' },
    { key: 'a11y', label: t('studio.document.props.accessibility'), value: accessibility },
    ...(doc.folder ? [{ key: 'folder', label: t('studio.document.props.folder'), value: doc.folder, dir: 'auto' }] : []),
    { key: 'file', label: t('studio.document.props.filename'), value: displayFilename(doc.original_filename) || '—', dir: 'auto' },
  ]
})

function oneLine(text) {
  return requestText(text).replace(/\s*\n+\s*/g, ' · ')
}

function when(value) {
  return dateTime(value, locale.value)
}

function size(bytes) {
  return fileSize(bytes, locale.value)
}

// --- Actions ------------------------------------------------------------------------

const askOpen = ref(false)
const downloading = ref(null)

function download(version) {
  if (!version?.id || downloading.value) return
  downloading.value = version.id
  studioApi.documents.download(workspaceId.value, documentId.value, version.id)
    .then((response) => {
      if (!response?.url) throw new Error('missing url')
      openDownload(response.url, response.file_name ?? response.filename)
      // A DOC on its way out: said only when worth a look (kept as DOCX, not converted, or a layout to check).
      if (response.message && (response.flagged === true || (response.conversion && response.conversion !== 'converted'))) alert.warning(response.message, 9000)
    })
    .catch((cause) => {
      alert.error(readableServerMessage(cause, { locale: locale.value }) || t('studio.document.download_error'))
    })
    .finally(() => {
      downloading.value = null
    })
}

const rollbackOpen = ref(false)
const returnFocusRollbackOpen = useReturnFocus(() => rollbackOpen.value)
const rollbackTarget = ref(null)
const rollingBack = ref(false)

function askRollback(version) {
  rollbackTarget.value = version
  rollbackOpen.value = true
}

function confirmRollback() {
  const target = rollbackTarget.value
  if (!target) return
  rollingBack.value = true
  rollback(target.id)
    .then(() => {
      rollbackOpen.value = false
      alert.success(t('studio.document.rollback_done', { number: target.number }), 5000)
    })
    .catch((cause) => {
      alert.error(readableServerMessage(cause, { locale: locale.value }) || t('studio.document.rollback_error'))
    })
    .finally(() => {
      rollingBack.value = false
    })
}

const removeOpen = ref(false)
const returnFocusRemoveOpen = useReturnFocus(() => removeOpen.value)
const removing = ref(false)

const menuItems = computed(() => [[{
  label: t('studio.document.remove'),
  icon: 'i-heroicons-trash',
  color: 'error',
  onSelect: () => { removeOpen.value = true },
}]])

function confirmRemove() {
  removing.value = true
  remove()
    .then(() => {
      removeOpen.value = false
      alert.success(t('studio.document.remove_done'), 5000)
      return navigateTo({ name: 'studio' })
    })
    .catch((cause) => {
      alert.error(readableServerMessage(cause, { locale: locale.value }) || t('studio.document.remove_error'))
    })
    .finally(() => {
      removing.value = false
    })
}
</script>
