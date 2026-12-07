<template>
  <div data-testid="studio-run-page">
    <StudioNoAccess v-if="forbidden" class="mt-4" />

    <div
      v-else-if="notFound"
      class="mx-auto flex max-w-lg flex-col items-center rounded-2xl border border-ink-200/70 bg-white px-6 py-12 text-center"
    >
      <UIcon name="i-heroicons-document-magnifying-glass" class="h-10 w-10 text-ink-300" aria-hidden="true" />
      <h1 class="mt-3 text-lg font-semibold text-ink-900">{{ t('studio.run_page.not_found') }}</h1>
      <UButton class="mt-4" color="neutral" variant="outline" :to="{ name: 'studio-runs' }" :label="t('studio.run_page.back')" />
    </div>

    <DashboardErrorState
      v-else-if="query.isError.value && !run"
      :title="t('studio.run_page.load_error')"
      :loading="query.isFetching.value"
      @retry="refetch()"
    />

    <div v-else-if="!run" class="flex flex-col gap-4" aria-busy="true">
      <USkeleton class="h-8 w-2/3 rounded-lg" />
      <USkeleton class="h-4 w-1/3 rounded" />
      <USkeleton class="mt-2 h-56 w-full rounded-2xl" />
    </div>

    <template v-else>
      <RunHeader
        :instruction="run.instruction"
        :status="run.status"
        :document-count="run.documentCount"
        :created-by="run.created_by?.name ?? null"
        :created-at="run.created_at ?? null"
      />

      <PlanCompiling v-if="phase === 'planning'" />

      <section
        v-else-if="phase === 'plan_failed'"
        class="flex flex-col items-start gap-3 rounded-2xl border border-red-200 bg-red-50/50 p-6"
        role="alert"
        data-testid="studio-plan-failed"
      >
        <h2 class="flex items-center gap-2 text-base font-semibold text-ink-900">
          <UIcon name="i-heroicons-exclamation-triangle" class="h-5 w-5 text-red-600" aria-hidden="true" />
          {{ t('studio.plan.failed.title') }}
        </h2>
        <p class="max-w-2xl text-sm leading-6 text-ink-700">{{ run.planError || t('studio.plan.failed.body') }}</p>
        <UButton
          color="neutral"
          variant="outline"
          icon="i-heroicons-pencil-square"
          :to="{ name: 'studio' }"
          :label="t('studio.plan.failed.retry')"
        />
      </section>

      <PlanReview
        v-else-if="phase === 'review'"
        :key="run.id"
        :run="run"
        :workspace-id="workspaceId"
        :actions="{ updatePlan, requestPreview, start, refetch }"
        :read-only="!canWrite"
      />

      <RunProgress
        v-else-if="phase === 'running'"
        :counts="counts"
        :recent="progress?.recent ?? []"
        :started-at="progress?.startedAt ?? run.started_at ?? null"
        :eta-seconds="progress?.etaSeconds ?? run.etaSeconds"
        :notify-email="run.notifyEmail"
        :can-cancel="canWrite && runCan(run, 'cancel')"
        :on-cancel="cancel"
      />

      <RunResults
        v-else
        :run="run"
        :counts="counts"
        :workspace-id="workspaceId"
        :busy="pending"
        :read-only="!canWrite"
        :actions="{ decideItem, approveGreen, rollback, retryFailed, refetch }"
      />
    </template>
  </div>
</template>

<script setup>
/**
 * One change, from plan to results, on one address. The page follows the
 * run: it shows the plan while it is being written and reviewed, the progress
 * while it runs, and the graded results once it is done — so the link in the
 * completion email and the history list always land in the right place.
 */
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import DashboardErrorState from '~/components/dashboard/states/DashboardErrorState.vue'
import StudioNoAccess from '~/components/studio/StudioNoAccess.vue'
import RunHeader from '~/components/studio/run/RunHeader.vue'
import PlanCompiling from '~/components/studio/plan/PlanCompiling.vue'
import PlanReview from '~/components/studio/plan/PlanReview.vue'
import RunProgress from '~/components/studio/run/RunProgress.vue'
import RunResults from '~/components/studio/run/RunResults.vue'
import { useStudioGate } from '~/composables/studio/useStudioGate'
import { useStudioRun } from '~/composables/studio/useStudioRun'
import { runCan } from '~/lib/studio/normalize'

definePageMeta({
  middleware: ['auth'],
  layout: 'dashboard',
})

const { t } = useI18n()
const route = useRoute()
const { workspaceId, canWrite } = useStudioGate()
const runId = computed(() => String(route.params.id ?? ''))

const {
  query, run, phase, progress, counts, pending, refetch,
  updatePlan, requestPreview, start, cancel, retryFailed, approveGreen, rollback, decideItem,
} = useStudioRun(workspaceId, runId)

const errorStatus = computed(() => Number(query.error.value?.status ?? query.error.value?.statusCode ?? 0))
const forbidden = computed(() => errorStatus.value === 403)
const notFound = computed(() => errorStatus.value === 404)

useChildBreadcrumbs(() => [
  { label: t('studio.nav.runs'), to: { name: 'studio-runs' } },
  { label: run.value?.instruction ? truncate(run.value.instruction, 48) : t('studio.plan.title') },
])

useOpnSeoMeta({ title: () => `${t('studio.plan.title')} · ${t('studio.title')}` })

function truncate(text, max) {
  const value = String(text).replace(/\s+/g, ' ').trim()
  return value.length > max ? `${value.slice(0, max - 1)}…` : value
}
</script>
