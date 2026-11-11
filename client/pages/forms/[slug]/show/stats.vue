<template>
  <div class="p-4">
    <div class="w-full max-w-4xl mx-auto flex justify-end gap-2 mb-2">
      <PlanFeatureGate
        feature="analytics"
        :allowed="hasAnalytics"
        :workspace="planWorkspace"
        label="היסטוריית גרסאות"
      >
        <div class="flex items-center gap-1">
          <FormVersionHistory :key="`versions-${hasAnalytics}`" :form="form" />
          <ProTag feature="analytics" :allowed="hasAnalytics" :workspace="planWorkspace" :interactive="false" />
        </div>
      </PlanFeatureGate>
      <PlanFeatureGate
        v-if="!planWorkspace?.is_readonly"
        feature="analytics"
        :allowed="hasAnalytics"
        :workspace="planWorkspace"
        label="תבנית PDF"
      >
        <div class="flex items-center gap-1">
          <PdfTemplateEditor :key="`pdf-template-${hasAnalytics}`" :form="form" />
          <ProTag feature="analytics" :allowed="hasAnalytics" :workspace="planWorkspace" :interactive="false" />
        </div>
      </PlanFeatureGate>
    </div>

    <section
      v-if="!hasAnalytics"
      class="w-full max-w-4xl mx-auto mb-4 rounded-xl border border-blue-200 bg-blue-50/70 px-4 py-4 sm:px-5"
      role="status"
      data-testid="analytics-plan-lock-banner"
    >
      <div class="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div class="flex items-start gap-3 min-w-0">
          <span
            class="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg bg-blue-100 text-blue-700"
            aria-hidden="true"
          >
            <UIcon name="i-heroicons-lock-closed" class="h-5 w-5" />
          </span>
          <div class="min-w-0">
            <h2 class="text-sm font-semibold text-blue-950">
              אנליטיקת הטופס נפתחת במסלול {{ analyticsPlanLabel }}
              <ProTag feature="analytics" :allowed="hasAnalytics" :workspace="planWorkspace" />
            </h2>
            <p class="mt-0.5 text-sm leading-6 text-blue-900">
              המספרים שמוצגים כאן הם נתוני דוגמה. במסלול {{ analyticsPlanLabel }} ומעלה תראו את הצפיות האמיתיות של הטופס, אחוזי השלמה ונטישה ופילוח תנועה. סיכום התגובות לפי שאלה זמין בחינם בלשונית ״סיכום״.
            </p>
          </div>
        </div>

        <UButton
          class="flex-shrink-0 self-start sm:self-center"
          icon="i-heroicons-arrow-up-circle"
          :label="`שדרוג ל${analyticsPlanLabel}`"
          @click.prevent="requestAnalyticsUpgrade"
        />
      </div>
    </section>

    <PlanFeatureGate
      feature="analytics"
      :allowed="hasAnalytics"
      :workspace="planWorkspace"
      :label="t('forms.stats.seo_title')"
      class="w-full max-w-4xl mx-auto"
    >
    <div class="grid grid-cols-2 md:grid-cols-4 gap-2">
      <div
        v-for="(stat, index) in [
          { label: 'צפיות', value: totalViews, placeholder: '123' },
          { label: 'תגובות', value: totalSubmissions, placeholder: '123' },
          { label: 'אחוזי השלמה', value: completionRate + '%', placeholder: '100%' },
          { label: 'משך ממוצע', value: averageDuration, placeholder: '10 שניות' }
        ]"
        :key="index"
        class="border border-neutral-300 rounded-lg shadow-xs p-4"
      >
        <div class="mb-2 text-xs text-neutral-500">
          {{ stat.label }}
        </div>
         
        <VTransition name="fade">
        <USkeleton
          v-if="isLoading"
          class="h-7 w-16"
        />
        <span
          v-else-if="hasAnalytics"
          class="font-medium text-xl"
        >
          {{ stat.value }}
        </span>
        <span v-else>
          <span
            class="blur-[3px] pointer-events-none"
            aria-hidden="true"
          >
            {{ stat.placeholder }}
          </span>
          <span class="sr-only">
            נתוני דוגמה — זמין במסלול {{ analyticsPlanLabel }} ומעלה
          </span>
        </span>
      </VTransition>
      </div>
    </div>
    </PlanFeatureGate>

    <FormStats 
      class="w-full max-w-4xl mx-auto" 
      :form="form" 
    />
    
    <FormTrafficBreakdown
      class="w-full max-w-4xl mx-auto mt-8" 
      :form="form" 
      :meta-data="statsData?.meta_stats ?? {}" 
      :is-loading="isLoading"
    />

    <!-- Per-field results used to live here too, behind the analytics paywall.
         They are now free and own the Summary tab, so keeping a second, paid
         copy on this page would have shown a visitor an upgrade prompt for
         something they can already read one tab across. One concept, one
         place: this tab is about the form, Summary is about the answers. -->
  </div>
</template>

<script setup>
import FormStats from "~/components/open/forms/components/FormStats.vue"
import FormTrafficBreakdown from "~/components/open/forms/components/FormTrafficBreakdown.vue"
import FormVersionHistory from "~/components/open/forms/components/FormVersionHistory.vue"
import PdfTemplateEditor from "~/components/open/forms/components/PdfTemplateEditor.vue"
import PlanFeatureGate from "~/components/app/PlanFeatureGate.vue"
import ProTag from "~/components/app/ProTag.vue"
import { formPlanWorkspace } from '~/lib/plan/feature-gates'

const props = defineProps({
  form: { type: Object, required: true },
})

const { t } = useI18n()

const { current: workspace } = useCurrentWorkspace()
const planWorkspace = computed(() => formPlanWorkspace(props.form, workspace.value))
const {
  isAllowed: hasAnalytics,
  minimumPlanLabel: analyticsPlanLabel,
  requestUpgrade: requestAnalyticsUpgrade,
} = usePlanFeatureGate('analytics', {
  workspace: planWorkspace,
  modalTitle: () => t('plan_limits.scenarios.analytics.title'),
  modalDescription: () => t('plan_limits.scenarios.analytics.description'),
})

definePageMeta({
  middleware: "auth",
})
useOpnSeoMeta({
  title: computed(() => props.form
    ? t('forms.stats.seo_title_with_form', { title: props.form.title })
    : t('forms.stats.seo_title')),
})

// Use query composables instead of manual API calls
const { statsDetails } = useFormStats()

// Get stats data using query composable
const { data: statsData, isFetching: isQueryLoading } = statsDetails(
  props.form.workspace_id, 
  props.form.id,
  {
    enabled: computed(() => import.meta.client && !!props.form && hasAnalytics.value)
  }
)

const isLoading = computed(() => {
  if (import.meta.server) {
    return !!props.form && hasAnalytics.value
  }
  return isQueryLoading.value
})

// Computed values derived from query data
const totalViews = computed(() => statsData.value?.views ?? 0)
const totalSubmissions = computed(() => statsData.value?.submissions ?? 0)
const completionRate = computed(() => Math.min(100, statsData.value?.completion_rate ?? 0))
const averageDuration = computed(() => statsData.value?.average_duration ?? '-')
</script>
