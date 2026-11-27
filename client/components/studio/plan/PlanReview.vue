<template>
  <div class="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_19rem] xl:grid-cols-[minmax(0,1fr)_21rem]" data-testid="studio-plan-review">
    <div class="flex min-w-0 flex-col gap-5">
      <section
        v-if="plan.summary || summaryFacts.length"
        class="rounded-2xl border border-ink-200/80 bg-white p-4 sm:p-5"
        aria-labelledby="studio-summary-title"
        data-testid="studio-plan-summary"
      >
        <h2 id="studio-summary-title" class="flex items-center gap-2 text-base font-semibold text-ink-900">
          <UIcon name="i-heroicons-sparkles" class="h-5 w-5 text-brand-600" aria-hidden="true" />
          {{ t('studio.plan.summary') }}
        </h2>
        <p
          v-if="summaryFacts.length"
          class="mt-2 flex flex-wrap items-baseline gap-x-2.5 gap-y-1 text-lg font-semibold leading-8 text-ink-900 sm:text-xl"
          data-testid="studio-plan-facts"
        >
          <template v-for="(fact, index) in summaryFacts" :key="fact.key">
            <span v-if="index" class="text-ink-300" aria-hidden="true">·</span>
            <span class="tabular-nums">{{ fact.text }}</span>
          </template>
        </p>
        <p v-if="plan.summary" class="mt-1.5 max-w-3xl text-sm leading-6 text-ink-600" dir="auto">{{ plan.summary }}</p>
      </section>

      <PlanPolicyCard
        v-if="policy"
        ref="policyCard"
        :text="policy.text"
        :options="policy.options"
        :value="policy.value"
        :default-value="policy.defaultValue"
        :explicit="policy.explicit"
        :saving="policySaving"
        :disabled="locked"
        @change="setPolicy"
      />

      <section aria-labelledby="studio-rules-title" class="flex flex-col gap-3">
        <div class="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <h2 id="studio-rules-title" class="text-base font-semibold text-ink-900">{{ t('studio.plan.rules') }}</h2>
          <p class="text-xs text-ink-500">
            <span v-if="savingCount" role="status">{{ t('studio.plan.saving') }}</span>
            <span v-else-if="savedOnce" class="inline-flex items-center gap-1 text-emerald-700" role="status">
              <UIcon name="i-heroicons-check" class="h-3.5 w-3.5" aria-hidden="true" />
              {{ t('studio.plan.saved') }}
            </span>
            <span v-else>{{ t('studio.plan.rules_hint') }}</span>
          </p>
        </div>
        <PlanRuleCard
          v-for="rule in plan.rules"
          :key="rule.id"
          :rule="rule"
          :disabled="locked"
          :legal-summary="isRenameLike(rule) && rule.language !== 'ar' ? legalSummary : null"
          :legal-included="rule.id === legalIncludedRuleId"
          :toggle-locked="(rule.language === 'ar' && !plan.arabicWrite) || rule.locked"
          :editable-while-off="rule.language === 'ar' && plan.arabicWrite && rule.locked"
          :handled-exceptions="handledExceptions[rule.id] ?? null"
          :document-count="run.documentCount"
          @toggle="toggleRule(rule, $event)"
          @edit="(field, value) => editRule(rule, field, value)"
        />
      </section>

      <StudioUnsupportedPanel
        :parts="plan.unsupported ?? []"
        :title="t('studio.dock.unchanged_title')"
        :hint="t('studio.unsupported.plan_hint')"
      />

      <PlanQuestions
        :questions="otherQuestions"
        :answers="answers"
        :disabled="locked"
        @answer="answerQuestion"
      />

      <PlanPreview
        ref="previewPanel"
        :items="previewItems"
        :running="previewRunning"
        :stale="previewStale"
        :error="previewError"
        :disabled="locked || !enabledCount || !runCan(run, 'preview')"
        :document-count="run.documentCount"
        @run="runPreview"
        @open="openViewer"
      />

      <PlanAmbiguousPanel
        v-if="hasRename"
        :workspace-id="workspaceId"
        :run-id="run.id"
        :rules="plan.rules"
        :disabled="locked"
        :save="savePlan"
      />
    </div>

    <aside class="flex flex-col gap-3 lg:sticky lg:top-4">
      <PlanLaunchPanel
        v-model:notify-email="notifyEmail"
        :document-count="run.documentCount"
        :enabled-rules="enabledCount"
        :rules="plan.rules"
        :blocker="blocker"
        :email="userEmail"
        :starting="starting"
        :preview-done="previewItems.length > 0 && !previewStale"
        :error="startError"
        :stale="stale"
        :replan-note="replanNote"
        :preview-disabled="locked || !enabledCount || !runCan(run, 'preview')"
        :preview-running="previewRunning"
        :preview-count="Math.min(3, run.documentCount || 3)"
        @start="start"
        @replan="replan"
        @preview="previewFromLaunch"
        @focus-blocker="focusLegal"
      />
    </aside>

    <BeforeAfterViewer
      v-model:open="viewerOpen"
      v-model:index="viewerIndex"
      :items="previewItems"
    />
  </div>
</template>

<script setup>
/**
 * The plan, for a person to check before anything changes: what will happen,
 * the one decision the plan cannot take, each rule with every form it found,
 * the cases that need judgment, and a preview on three real documents.
 *
 * Every edit is saved as it is made. The run is pinned to the plan as saved,
 * so the launch button waits for the last save to land.
 */
import { nextTick, ref } from 'vue'
import PlanPolicyCard from '~/components/studio/plan/PlanPolicyCard.vue'
import PlanRuleCard from '~/components/studio/plan/PlanRuleCard.vue'
import PlanQuestions from '~/components/studio/plan/PlanQuestions.vue'
import PlanAmbiguousPanel from '~/components/studio/plan/PlanAmbiguousPanel.vue'
import PlanPreview from '~/components/studio/plan/PlanPreview.vue'
import PlanLaunchPanel from '~/components/studio/plan/PlanLaunchPanel.vue'
import BeforeAfterViewer from '~/components/studio/BeforeAfterViewer.vue'
import StudioUnsupportedPanel from '~/components/studio/StudioUnsupportedPanel.vue'
import { usePlanReview } from '~/composables/studio/usePlanReview'
import { isRenameLike } from '~/lib/studio/plan'
import { runCan } from '~/lib/studio/normalize'

const props = defineProps({
  run: { type: Object, required: true },
  workspaceId: { type: [String, Number], required: true },
  /** `{ updatePlan, requestPreview, start, refetch }` from `useStudioRun`. */
  actions: { type: Object, required: true },
  /** A read-only member can look at the plan but not change or run it. */
  readOnly: { type: Boolean, default: false },
})

const { t } = useI18n()

// The review itself (edits, the legal decision, preview, start) is shared with
// the library's dock; this page lays it out in full.
const {
  userEmail, plan, locked, handledExceptions, summaryFacts, enabledCount, hasRename,
  savingCount, savedOnce, policySaving, savePlan, toggleRule, editRule, otherQuestions,
  policy, legalSummary, legalIncludedRuleId, setPolicy, answers, answerQuestion, previewItems, previewRunning,
  previewError, previewStale, runPreview, notifyEmail, starting, startError, stale,
  blocker, start, replan, replanNote,
} = usePlanReview(() => props.run, props.actions, { readOnly: () => props.readOnly, workspaceId: () => props.workspaceId })

const previewPanel = ref(null)
const policyCard = ref(null)

/** "קודם בחרו מה לעשות בשם המשפטי": the legal choice, into view and focused. */
function focusLegal() {
  policyCard.value?.focus?.()
}

/** From the launch card: the preview runs, and comes into view where it will appear. */
function previewFromLaunch() {
  runPreview()
  nextTick(() => previewPanel.value?.$el?.scrollIntoView?.({ block: 'start', behavior: 'smooth' }))
}

const viewerOpen = ref(false)
const viewerIndex = ref(0)

function openViewer(index) {
  viewerIndex.value = index
  viewerOpen.value = true
}
</script>
