<template>
  <div data-testid="studio-runs">
    <header class="mb-5">
      <h1 class="sr-only">{{ t('studio.runs.title') }}</h1>
      <p class="max-w-2xl text-sm leading-6 text-ink-600 text-balance">{{ t('studio.runs.subtitle') }}</p>
    </header>

    <StudioNoAccess v-if="forbidden" />

    <DashboardErrorState
      v-else-if="query.isError.value && !runs.length"
      :title="t('studio.runs.load_error')"
      :loading="query.isFetching.value"
      @retry="query.refetch()"
    />

    <div v-else-if="query.isLoading.value" class="flex flex-col gap-2" aria-busy="true">
      <USkeleton v-for="n in 5" :key="n" class="h-[4.5rem] w-full rounded-xl" />
    </div>

    <div
      v-else-if="!runs.length"
      class="flex flex-col items-center rounded-2xl border border-dashed border-ink-300 bg-ink-50/50 px-6 py-12 text-center"
      data-testid="studio-runs-empty"
    >
      <UIcon name="i-heroicons-clock" class="h-9 w-9 text-ink-300" aria-hidden="true" />
      <h2 class="mt-3 text-base font-semibold text-ink-900">{{ t('studio.runs.empty.title') }}</h2>
      <p class="mt-1 max-w-md text-sm text-ink-600">{{ t('studio.runs.empty.body') }}</p>
      <UButton class="mt-4" color="primary" icon="i-heroicons-rectangle-stack" :to="{ name: 'studio' }" :label="t('studio.nav.library')" />
    </div>

    <template v-else>
      <ul class="overflow-hidden rounded-2xl border border-ink-200/80 bg-white" :class="{ 'opacity-60': query.isPlaceholderData.value }">
        <li v-for="run in runs" :key="run.id" class="flex items-center border-b border-ink-100 last:border-b-0">
          <!-- Its columns from 1280 up: below that, beside the map button, they squeezed the request to a word a line.
               The whole row is the link to the change, so no arrow points at the map button beside it. -->
          <NuxtLink
            :to="{ name: 'studio-runs-id', params: { id: run.id } }"
            class="group grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 px-4 py-3.5 t-fast hover:bg-ink-50/70 sm:px-5 xl:grid-cols-[minmax(0,1fr)_9rem_6rem_12rem]"
            :data-testid="`studio-run-row-${run.id}`"
          >
            <span class="min-w-0">
              <span class="line-clamp-2 text-balance text-sm font-semibold leading-6 text-ink-900 group-hover:text-brand-700" dir="auto">{{ oneLine(run.instruction) }}</span>
              <span class="mt-0.5 block text-xs text-ink-500">
                <time :datetime="run.created_at">{{ when(run.created_at) }}</time>
                <template v-if="run.created_by?.name"> · {{ t('studio.runs.by', { name: run.created_by.name }) }}</template>
              </span>
            </span>

            <span class="hidden xl:block">
              <UBadge :color="statusColor(run.status)" variant="subtle" size="md" class="gap-1" :class="statusColor(run.status) === 'primary' ? 'text-brand-700' : ''" :icon="statusIcon(run.status)">
                {{ t(`studio.runs.status.${run.status}`) }}
              </UBadge>
            </span>

            <span class="hidden text-sm tabular-nums text-ink-700 xl:block">
              {{ t('studio.plan.scope', { count: formatCount(run.documentCount) }, run.documentCount) }}
            </span>

            <!-- An undone change keeps no forms changed: its grades are not counted as if they were -->
            <span class="hidden items-center gap-2.5 text-xs tabular-nums xl:flex" :aria-label="t('studio.runs.results')">
              <template v-if="run.counts.done && run.status !== 'rolled_back'">
                <span v-for="grade in ['green', 'yellow', 'red']" :key="grade" class="inline-flex items-center gap-1" :class="gradeTone(grade, run.counts[grade])" :title="t(`studio.grades.${grade}.label`)">
                  <UIcon :name="GRADE_META[grade].icon" class="h-4 w-4" aria-hidden="true" />
                  <span class="font-semibold">{{ formatCount(run.counts[grade]) }}</span>
                  <span class="sr-only">{{ t(`studio.grades.${grade}.label`) }}</span>
                </span>
              </template>
              <span v-else class="text-ink-400" aria-hidden="true">—</span>
            </span>

            <span class="flex items-center gap-x-3 xl:hidden">
              <UBadge :color="statusColor(run.status)" variant="subtle" size="md" :class="statusColor(run.status) === 'primary' ? 'text-brand-700' : ''">
                {{ t(`studio.runs.status.${run.status}`) }}
              </UBadge>
              <!-- From 1024, its «לבדיקה» count (the wide row's ◉) when not 0: a change with forms to check stands out -->
              <span v-if="reviewCount(run)" class="hidden items-center gap-1 text-xs tabular-nums text-amber-700 lg:inline-flex" data-testid="studio-run-review-count">
                <UIcon :name="GRADE_META.yellow.icon" class="h-4 w-4" aria-hidden="true" />
                {{ t('studio.grades.yellow.label') }}
                <span class="font-semibold">{{ formatCount(reviewCount(run)) }}</span>
              </span>
            </span>
          </NuxtLink>
          <!-- The change over the library: each form it reached in its colour. -->
          <!-- A finished change only: a running one shows live on the library's own map. -->
          <UButton
            v-if="run.counts.done && isFinishedStatus(run.status)"
            :to="{ name: 'studio', query: { lens: run.id } }"
            color="neutral"
            variant="ghost"
            size="sm"
            icon="i-heroicons-map"
            class="me-2 shrink-0 sm:me-3"
            :data-testid="`studio-run-lens-${run.id}`"
          >
            <span class="hidden lg:inline">{{ t('studio.runs.lens') }}</span>
            <span class="sr-only lg:hidden">{{ t('studio.runs.lens') }}</span>
            <span class="sr-only">: {{ oneLine(run.instruction) }}</span>
          </UButton>
        </li>
      </ul>

      <div v-if="lastPage > 1" class="mt-4 flex justify-center">
        <UPagination v-model:page="page" :total="total" :items-per-page="perPage" :sibling-count="1" show-edges />
      </div>
    </template>
  </div>
</template>

<script setup>
/**
 * Every change made in the studio, newest first, each a way back to its plan
 * or its results. Grades are shown as counts with their own marks, so a run
 * that went badly stands out in the list without opening it.
 */
import { computed, ref } from 'vue'
import DashboardErrorState from '~/components/dashboard/states/DashboardErrorState.vue'
import StudioNoAccess from '~/components/studio/StudioNoAccess.vue'
import { useStudioGate } from '~/composables/studio/useStudioGate'
import { useStudioRuns } from '~/composables/studio/useStudioDocuments'
import { GRADE_META, isFinishedStatus, reviewCount } from '~/lib/studio/run'
import { count as formatNumberLocal, requestText, shortDate } from '~/lib/studio/format'

definePageMeta({
  middleware: ['auth'],
  layout: 'dashboard',
})

const { t, locale } = useI18n()
const { workspaceId } = useStudioGate()

const page = ref(1)
const { query, runs, total, lastPage, perPage } = useStudioRuns(workspaceId, page)

const forbidden = computed(() => Number(query.error.value?.status ?? query.error.value?.statusCode) === 403)

useChildBreadcrumbs(() => [{ label: t('studio.runs.title') }])
useOpnSeoMeta({ title: () => `${t('studio.runs.title')} · ${t('studio.title')}` })

function oneLine(text) {
  return requestText(text).replace(/\s*\n+\s*/g, ' · ')
}

function when(value) {
  return shortDate(value, locale.value)
}

function formatCount(value) {
  return formatNumberLocal(value, locale.value)
}

function statusColor(status) {
  return {
    completed: 'success',
    completed_with_issues: 'warning',
    failed: 'error',
    running: 'primary',
    planned: 'primary',
    ready: 'primary',
    previewing: 'primary',
  }[status] ?? 'neutral'
}

function statusIcon(status) {
  return {
    planning: 'i-heroicons-sparkles',
    planned: 'i-heroicons-clipboard-document-check',
    ready: 'i-heroicons-clipboard-document-check',
    previewing: 'i-heroicons-eye',
    running: 'i-heroicons-arrow-path',
    completed: 'i-heroicons-check-badge',
    completed_with_issues: 'i-heroicons-exclamation-triangle',
    failed: 'i-heroicons-x-circle',
    cancelled: 'i-heroicons-pause-circle',
    rolled_back: 'i-heroicons-arrow-uturn-left',
  }[status] ?? undefined
}

function gradeTone(grade, value) {
  if (!value) return 'text-ink-400'
  return { green: 'text-emerald-700', yellow: 'text-amber-700', red: 'text-red-700' }[grade]
}
</script>
