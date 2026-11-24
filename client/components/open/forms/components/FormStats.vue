<template>
  <PlanFeatureGate
    feature="analytics"
    :allowed="canUseAnalytics"
    :workspace="planWorkspace"
    :label="$t('forms.stats.seo_title')"
  >
    <div class="flex flex-wrap items-end mt-5 gap-2">
      <h3 class="flex-grow font-medium text-lg">
        צפיות והיסטוריית תגובות
        <ProTag
          feature="analytics"
          :allowed="canUseAnalytics"
          :workspace="planWorkspace"
          :interactive="false"
        />
      </h3>
      <VForm size="sm">
      <DateInput
        :key="canUseAnalytics ? 'available' : 'locked'"
        :form="filterForm"
        name="filter_date"
        class="flex-1 !mb-0"
        :date-range="true"
        :disable-future-dates="true"
        :aria-label="$t('forms.stats.seo_title')"
      />
      </VForm>
      <UButton 
        class="self-stretch mt-1"
        color="neutral"
        variant="outline"
        :aria-label="$t('forms.submissions.refresh')"
        @click.prevent="refresh" 
        icon="i-heroicons-arrow-path" 
        :loading="isLoading"
      />
    </div>
    <div
      class="border border-neutral-300 rounded-lg shadow-xs p-4 mb-5 w-full mx-auto mt-2 select-all"
    >
      <div
        v-if="!canUseAnalytics"
        class="relative"
      >
        <div class="absolute inset-0 z-10">
          <div class="p-5 max-w-md mx-auto flex flex-col items-center justify-center h-full">
            <p class="text-center font-medium">
              אנליטיקת הטופס זמינה במסלול {{ analyticsPlanLabel }} ומעלה
            </p>
            <p class="mt-1 text-center text-sm text-neutral-600">
              שדרגו כדי לראות את הצפיות והתגובות האמיתיות של הטופס לאורך זמן.
            </p>
            <UButton
              class="mt-5 flex justify-center"
              icon="i-heroicons-arrow-up-circle"
              :label="`שדרוג ל${analyticsPlanLabel}`"
              @click.prevent="requestAnalyticsUpgrade"
            />
          </div>
        </div>
        <img
          src="/img/pages/forms/blurred_graph.png"
          alt="תרשים לדוגמה"
          class="mx-auto w-full filter blur-md z-0 pointer-events-none"
        >
      </div>
      <VTransition v-else name="fade">
        <div
          v-if="isLoading"
          class="space-y-3"
        >
          <USkeleton class="h-4 w-full" />
          <USkeleton class="h-4 w-3/4" />
          <USkeleton class="h-4 w-1/2" />
          <USkeleton class="h-32 w-full" />
        </div>
        <LineChart
          v-else
          :options="chartOptions"
          :data="chartData"
        />
      </VTransition>
    </div>
  </PlanFeatureGate>
</template>

<script setup>
import { formPlanWorkspace } from '~/lib/plan/feature-gates'
import { showsDraftResponses } from '~/lib/forms/save-for-later.js'
import PlanFeatureGate from '~/components/app/PlanFeatureGate.vue'
import ProTag from '~/components/app/ProTag.vue'
import { Line as LineChart } from "vue-chartjs"
import {
  Chart as ChartJS,
  Title,
  Tooltip,
  Legend,
  LineElement,
  LinearScale,
  CategoryScale,
  PointElement,
} from "chart.js"

ChartJS.register(
  Title,
  Tooltip,
  Legend,
  LineElement,
  LinearScale,
  CategoryScale,
  PointElement,
)

const props = defineProps({
  form: {
    type: Object,
    required: true,
  },
})

const { current: workspace } = useCurrentWorkspace()
const planWorkspace = computed(() => formPlanWorkspace(props.form, workspace.value))
const {
  isAllowed: canUseAnalytics,
  minimumPlanLabel: analyticsPlanLabel,
  requestUpgrade: requestAnalyticsUpgrade,
} = usePlanFeatureGate('analytics', {
  workspace: planWorkspace,
  modalTitle: () => 'שדרגו עכשיו לקבלת אנליטיקה מתקדמת',
})
const { isAllowed: canUsePartialSubmissions } = usePlanFeatureGate('partial_submissions', {
  workspace: planWorkspace,
})

const toDate = new Date()
const fromDate = new Date(toDate)
fromDate.setDate(toDate.getDate() - 29)
const filterForm = useForm({
  filter_date: [fromDate.toISOString().split('T')[0], toDate.toISOString().split('T')[0]],
})

// Use query composables instead of manual API calls
const { stats, invalidateStats } = useFormStats()

// Set up default date range (last 30 days)
onMounted(() => {
  const toDate = new Date()
  const fromDate = new Date(toDate)
  fromDate.setDate(toDate.getDate() - 29)
  filterForm.filter_date = [fromDate.toISOString().split('T')[0], toDate.toISOString().split('T')[0]]
})

const fromDateComputed = computed(() => {
  return filterForm.filter_date?.[0] ? filterForm.filter_date[0].split('T')[0] : null
})
const toDateComputed = computed(() => {
  return filterForm.filter_date?.[1] ? filterForm.filter_date[1].split('T')[0] : null
})

// Get stats data using query composable
const { data: statsData, isFetching: isQueryLoading } = stats(
  props.form.workspace_id,
  props.form.id,
  fromDateComputed,
  toDateComputed,
  { enabled: computed(() => import.meta.client && canUseAnalytics.value) }
)

// Handle loading state for SSR - show skeleton during SSR if query would run on client
const isLoading = computed(() => {
  if (import.meta.server) {
    return canUseAnalytics.value
  }
  return isQueryLoading.value
})

// Refresh function to invalidate both stats and stats-details queries with current parameters
const refresh = () => {
  if (!canUseAnalytics.value) {
    requestAnalyticsUpgrade()
    return
  }
  invalidateStats(props.form.id)
}

// Chart configuration
const chartOptions = {
  scales: {
    y: {
      beginAtZero: true,
      ticks: {
        precision: 0,
      },
    },
  },
  responsive: true,
  maintainAspectRatio: true,
}

// Chart data computed from query results
const chartData = computed(() => {
  const baseDatasets = [
    {
      label: "צפיות בטופס",
      backgroundColor: "rgba(59, 130, 246, 1)",
      borderColor: "rgba(59, 130, 246, 1)",
      data: statsData.value?.views || [],
    },
    {
      label: "תגובות לטופס",
      backgroundColor: "rgba(16, 185, 129, 1)",
      borderColor: "rgba(16, 185, 129, 1)",
      data: statsData.value?.submissions || [],
    },
  ]

  // Add partial submissions dataset if enabled
  if (canUsePartialSubmissions.value && showsDraftResponses(props.form)) {
    baseDatasets.push({
      label: "תגובות חלקיות",
      backgroundColor: "rgba(255, 193, 7, 1)",
      borderColor: "rgba(255, 193, 7, 1)",
      data: statsData.value?.partial_submissions || [],
    })
  }

  return {
    labels: Object.keys(statsData.value?.views || {}),
    datasets: baseDatasets,
  }
})
</script>
