<template>
  <div class="space-y-5" :aria-busy="isLoading" data-testid="billing-settings">
    <template v-if="isLoading">
      <div class="surface-panel-soft space-y-4 rounded-xl border border-ink-100/90 p-5 sm:p-6">
        <USkeleton class="h-6 w-44" />
        <USkeleton class="h-4 w-full max-w-lg" />
        <USkeleton class="h-10 w-36" />
      </div>
      <USkeleton class="h-56 rounded-xl" />
      <USkeleton class="h-64 rounded-xl" />
    </template>

    <div
      v-else-if="loadErrorMessage"
      class="rounded-xl border border-red-200 bg-red-50 p-5 text-red-950"
      role="alert"
      data-testid="billing-error"
    >
      <div class="flex items-start gap-3">
        <UIcon name="i-heroicons-exclamation-triangle" class="mt-0.5 h-5 w-5 shrink-0 text-red-600" />
        <div class="min-w-0">
          <h3 class="font-semibold">לא הצלחנו לטעון את פרטי המנוי</h3>
          <p class="mt-1 text-sm leading-6 text-red-800">{{ loadErrorMessage }}</p>
          <UButton
            class="mt-4 min-h-11"
            color="error"
            variant="outline"
            icon="i-heroicons-arrow-path"
            label="ניסיון נוסף"
            data-testid="billing-retry"
            @click="loadOverview()"
          />
        </div>
      </div>
    </div>

    <template v-else-if="overview">
      <div
        v-if="billingNotice"
        class="flex items-start gap-3 rounded-xl border p-4"
        :class="billingNotice.classes"
        :role="['past_due', 'trial_expired'].includes(subscription.status) ? 'alert' : 'status'"
        data-testid="billing-status-notice"
      >
        <UIcon :name="billingNotice.icon" class="mt-0.5 h-5 w-5 shrink-0" />
        <div class="min-w-0">
          <p class="text-sm font-semibold">{{ billingNotice.title }}</p>
          <p class="mt-0.5 text-sm leading-6">{{ billingNotice.description }}</p>
          <UButton
            v-if="subscription.status === 'past_due' && subscription.can_manage_billing"
            :to="paymentMethodUpdateRoute"
            target="_blank"
            rel="noopener noreferrer"
            color="error"
            icon="i-heroicons-credit-card"
            class="mt-3 min-h-11"
            data-testid="billing-past-due-update"
          >
            עדכון אמצעי תשלום
            <span class="sr-only">(נפתח בלשונית חדשה)</span>
          </UButton>
        </div>
      </div>

      <!--
        The plan, what it costs, when it renews and every action that can change
        it live in one card. Splitting "what you have" from "what you can do
        about it" is what used to send people to the public pricing page just to
        move down a tier.
      -->
      <section
        class="surface-panel-soft rounded-xl border border-ink-100/90 p-5 sm:p-6"
        aria-labelledby="billing-current-plan"
      >
        <div class="flex flex-wrap items-start justify-between gap-4">
          <!-- flex-auto, not flex-1: a zero basis kept the status badge on this
               line on a phone and squeezed the plan name until it broke mid-word. -->
          <div class="flex min-w-0 flex-auto items-center gap-3">
            <span class="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-700 ring-1 ring-brand-200/70">
              <UIcon name="i-heroicons-sparkles" class="h-6 w-6" />
            </span>
            <div class="min-w-0">
              <p id="billing-current-plan" class="text-sm font-medium text-ink-500">המסלול הנוכחי</p>
              <h3 class="break-words text-2xl font-semibold tracking-tight text-ink-900">
                {{ planLabel(subscription.tier) }}
              </h3>
              <p class="mt-1 text-sm text-ink-600" data-testid="billing-price-line">{{ priceLine }}</p>
            </div>
          </div>
          <UBadge color="neutral" variant="soft" :class="subscriptionStatusClass">
            {{ subscriptionStatusLabel }}
          </UBadge>
        </div>

        <p class="mt-4 flex items-center gap-1.5 text-sm text-ink-600" data-testid="billing-renewal-line">
          <UIcon :name="renewalIcon" class="size-4 shrink-0 text-ink-400" aria-hidden="true" />
          {{ renewalLine }}
        </p>

        <!-- Where a nonprofit / student discount request stands, and a way to
             ask for one, on the screen that shows what is charged. -->
        <DiscountEligibilityNotice
          class="mt-4"
          variant="billing"
          heading-tag="h4"
          :enabled="showDiscountNotice"
          :context="{ sourceSurface: 'billing_settings' }"
        />

        <div class="mt-5 flex flex-wrap gap-2 border-t border-ink-100 pt-5">
          <UButton
            v-if="canResume"
            color="primary"
            icon="i-heroicons-arrow-path-rounded-square"
            label="חידוש המנוי"
            class="min-h-11"
            :loading="isResuming"
            data-testid="billing-resume-action"
            @click="resumeSubscription"
          />
          <UButton
            v-if="showPlanAction"
            :color="canChangePlan ? 'neutral' : 'primary'"
            :variant="canChangePlan ? 'outline' : 'solid'"
            :icon="canChangePlan ? 'i-heroicons-arrows-right-left' : 'i-heroicons-arrow-up-circle'"
            :label="canChangePlan ? 'שינוי מסלול' : 'בחירת מסלול'"
            class="min-h-11"
            data-testid="billing-plan-action"
            @click="togglePlans"
          />
          <UButton
            v-if="subscription.can_manage_billing"
            :to="{ name: 'redirect-billing-portal' }"
            target="_blank"
            rel="noopener noreferrer"
            color="neutral"
            variant="outline"
            icon="i-heroicons-credit-card"
            label="אמצעי תשלום ופרטי חיוב"
            class="min-h-11"
            data-testid="billing-manage-action"
          />
          <UButton
            v-if="canCancel"
            color="neutral"
            variant="ghost"
            icon="i-heroicons-x-circle"
            label="ביטול המנוי"
            class="min-h-11 text-ink-500 hover:text-red-700"
            data-testid="billing-cancel-action"
            @click="openCancelDialog"
          />
          <UButton
            v-if="needsSupportForPlanChange"
            color="neutral"
            variant="outline"
            icon="i-heroicons-chat-bubble-left-right"
            label="שינוי המסלול דרך התמיכה"
            class="min-h-11"
            data-testid="billing-support-action"
            @click="contactSupport"
          />
        </div>

        <!--
          A monthly subscriber is the only person for whom the annual discount is
          a real, one-click saving. For everyone else this would just be an ad.
        -->
        <button
          v-if="showYearlyNudge"
          type="button"
          class="mt-4 flex w-full items-center gap-2 rounded-lg bg-emerald-50 p-3 text-start text-xs leading-5 text-emerald-900 transition hover:bg-emerald-100"
          data-testid="billing-yearly-nudge"
          @click="startIntervalSwitch"
        >
          <UIcon name="i-heroicons-banknotes" class="size-4 shrink-0" aria-hidden="true" />
          <span class="min-w-0 flex-1">
            מעבר לתשלום שנתי יחסוך לכם {{ yearlySavings }}% מהמחיר החודשי.
          </span>
          <span class="shrink-0 font-semibold underline">מעבר לשנתי</span>
        </button>
      </section>

      <BillingPlanPicker
        v-if="showPlans"
        ref="planPickerEl"
        :current-tier="subscription.tier"
        :tiers-by-key="tiersByKey"
        :families="paidFamilies"
        :interval="previewInterval"
        :current-interval="subscription.interval"
        :tier-rank="tierRank"
        :format-plan-price="formatPlanPrice"
        :is-purchasable="isPurchasable"
        :highlighted-plan="highlightedPlan"
        :can-swap="canChangePlan"
        :busy="isChangingPlan"
        :pending-plan="isChangingPlan ? pendingPlan : null"
        @update:interval="previewInterval = $event"
        @select="onSelectPlan"
        @contact-sales="contactSupport"
      />

      <section class="overflow-hidden rounded-xl border border-ink-100 bg-white" aria-labelledby="billing-workspace-usage">
        <header class="flex flex-col gap-1 border-b border-ink-100 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h4 id="billing-workspace-usage" class="font-semibold text-ink-900">השימוש שלכם</h4>
            <p class="mt-0.5 text-xs text-ink-500">הנתונים זהים למכסות שנאכפות במערכת</p>
          </div>
          <span class="text-xs tabular-nums text-ink-500">
            {{ countLabel(overview.usage.totals.workspaces, 'סביבת עבודה אחת', 'סביבות עבודה') }} ·
            {{ countLabel(overview.usage.totals.active_forms, 'טופס מפורסם אחד', 'טפסים מפורסמים') }} ·
            {{ formatBytes(overview.usage.totals.storage_used_bytes) }} אחסון
          </span>
        </header>

        <div
          v-if="overview.usage.workspaces.length === 0"
          class="px-5 py-10 text-center"
          data-testid="billing-usage-empty"
        >
          <UIcon name="i-heroicons-squares-2x2" class="mx-auto h-8 w-8 text-ink-300" />
          <p class="mt-3 text-sm font-medium text-ink-700">אין עדיין סביבת עבודה בניהולכם</p>
        </div>

        <div v-else class="divide-y divide-ink-100">
          <div v-if="accountMetrics.length" class="bg-ink-50/60 p-5" data-testid="billing-account-usage">
            <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
              <h5 class="text-sm font-semibold text-ink-900">מכסות החשבון</h5>
              <span class="text-xs text-ink-500">משותפות לכל סביבות העבודה שלכם</span>
            </div>

            <div class="mt-4 grid gap-4 sm:grid-cols-2">
              <div
                v-for="metric in accountMetrics"
                :key="metric.key"
                class="min-w-0"
                :data-testid="`billing-account-metric-${metric.key}`"
              >
                <div class="flex flex-wrap items-start justify-between gap-x-2 gap-y-1 text-xs">
                  <span class="font-medium text-ink-600">{{ metric.label }}</span>
                  <span class="break-words tabular-nums text-ink-500">{{ metric.value }}</span>
                </div>
                <div
                  v-if="metric.percent !== null"
                  class="mt-2 h-1.5 overflow-hidden rounded-full bg-ink-100"
                  role="progressbar"
                  :aria-label="metric.label"
                  aria-valuemin="0"
                  aria-valuemax="100"
                  :aria-valuenow="metric.percent"
                  :aria-valuetext="metric.value"
                >
                  <div
                    class="h-full rounded-full"
                    :class="metric.percent >= 100 ? 'bg-red-600' : metric.percent >= 75 ? 'bg-amber-600' : 'bg-brand-500'"
                    :style="{ width: `${metric.percent}%` }"
                  />
                </div>
                <p v-else-if="!metric.billed" class="mt-2 text-xs text-ink-500">ללא הגבלה</p>
                <p
                  v-if="metric.remaining"
                  class="mt-2 text-sm font-medium text-ink-800"
                  :data-testid="`billing-${metric.key}-remaining`"
                >
                  <template v-if="metric.remaining.count === 0">המכסה לתקופה הנוכחית נוצלה</template>
                  <template v-else-if="metric.remaining.count === 1">נותר אחד מתוך <bdi class="tabular-nums">{{ metric.remaining.limitText }}</bdi></template>
                  <template v-else>נותרו <bdi class="tabular-nums">{{ metric.remaining.countText }}</bdi> מתוך <bdi class="tabular-nums">{{ metric.remaining.limitText }}</bdi></template>
                </p>
                <p v-if="metric.hint" class="mt-1 text-[11px] leading-4 text-ink-500">{{ metric.hint }}</p>
                <p
                  v-if="metric.explanation"
                  class="mt-1 text-[11px] leading-4 text-ink-500"
                  :data-testid="`billing-${metric.key}-explanation`"
                >
                  {{ metric.explanation }}
                </p>
              </div>
            </div>
          </div>

          <article
            v-for="workspace in overview.usage.workspaces"
            :key="workspace.id"
            class="p-5"
            :data-testid="`billing-workspace-${workspace.id}`"
          >
            <div class="flex flex-wrap items-start justify-between gap-3">
              <h5 class="min-w-0 flex-1 break-words text-sm font-semibold text-ink-900">{{ workspace.name }}</h5>
              <UBadge color="neutral" variant="soft">{{ planLabel(workspace.plan_tier) }}</UBadge>
            </div>

            <div class="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              <div v-for="metric in workspaceMetrics(workspace)" :key="metric.key" class="min-w-0">
                <div class="flex flex-wrap items-start justify-between gap-x-2 gap-y-1 text-xs">
                  <span class="font-medium text-ink-600">{{ metric.label }}</span>
                  <span class="break-words tabular-nums text-ink-500">{{ metric.value }}</span>
                </div>
                <div
                  v-if="metric.percent !== null"
                  class="mt-2 h-1.5 overflow-hidden rounded-full bg-ink-100"
                  role="progressbar"
                  :aria-label="metric.label"
                  aria-valuemin="0"
                  aria-valuemax="100"
                  :aria-valuenow="metric.percent"
                  :aria-valuetext="metric.value"
                >
                  <div
                    class="h-full rounded-full"
                    :class="metric.percent >= 100 ? 'bg-red-600' : metric.percent >= 75 ? 'bg-amber-600' : 'bg-brand-500'"
                    :style="{ width: `${metric.percent}%` }"
                  />
                </div>
                <p v-else class="mt-2 text-xs text-ink-500">ללא הגבלה</p>
                <p v-if="metric.hint" class="mt-1 text-[11px] leading-4 text-ink-500">{{ metric.hint }}</p>
              </div>
            </div>
          </article>
        </div>
      </section>

      <section class="overflow-hidden rounded-xl border border-ink-100 bg-white" aria-labelledby="billing-payment-history">
        <header class="flex flex-wrap items-center justify-between gap-4 border-b border-ink-100 px-5 py-4">
          <div>
            <h4 id="billing-payment-history" class="font-semibold text-ink-900">תשלומים וחשבוניות</h4>
            <p class="mt-0.5 text-xs text-ink-500">
              <template v-if="overview.customer.email">
                חשבוניות מופקות על ידי Paddle ונשלחות אל
                <span dir="ltr" class="break-all">{{ overview.customer.email }}</span>
                <template v-if="overview.customer.name"> ({{ overview.customer.name }})</template>
              </template>
              <template v-else>חשבוניות מופקות על ידי Paddle</template>
            </p>
          </div>
          <span v-if="overview.transactions.length" class="text-xs tabular-nums text-ink-500">
            {{ countLabel(overview.transactions.length, 'תשלום אחד', 'תשלומים') }}
          </span>
        </header>

        <div
          v-if="overview.transactions.length === 0"
          class="px-5 py-10 text-center"
          data-testid="billing-transactions-empty"
        >
          <UIcon name="i-heroicons-document-text" class="mx-auto h-8 w-8 text-ink-300" />
          <p class="mt-3 text-sm font-medium text-ink-700">אין עדיין תשלומים להצגה</p>
          <p class="mt-1 text-xs text-ink-500">לאחר התשלום הראשון החשבונית תופיע כאן.</p>
        </div>

        <div v-else class="divide-y divide-ink-100">
          <div
            v-for="transaction in visibleTransactions"
            :key="transaction.id"
            class="grid gap-3 px-5 py-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center"
            :data-testid="`billing-transaction-${transaction.id}`"
          >
            <div class="min-w-0">
              <div class="flex flex-wrap items-center gap-2">
                <p class="break-all text-sm font-semibold text-ink-900">
                  {{ transaction.invoice_number || 'תשלום' }}
                </p>
                <UBadge
                  color="neutral"
                  variant="soft"
                  size="sm"
                  :class="transactionStatusClass(transaction.status)"
                >
                  {{ transactionStatusLabel(transaction.status) }}
                </UBadge>
              </div>
              <p class="mt-1 text-xs text-ink-500">
                {{ formatDate(transaction.billed_at) || 'לא זמין' }}
                <span v-if="transaction.tax > 0">, כולל מס {{ formatMoney(transaction.tax, transaction.currency) }}</span>
              </p>
            </div>

            <div class="flex flex-wrap items-center justify-between gap-3 sm:justify-end">
              <span class="text-sm font-semibold tabular-nums text-ink-900" dir="ltr">
                {{ formatMoney(transaction.total, transaction.currency) }}
              </span>
              <UButton
                v-if="transaction.can_download_invoice"
                color="neutral"
                variant="outline"
                size="sm"
                icon="i-heroicons-arrow-down-tray"
                label="הורדה"
                class="min-h-11"
                :loading="downloadingInvoiceId === transaction.id"
                :disabled="downloadingInvoiceId !== null"
                :data-testid="`billing-invoice-${transaction.id}`"
                @click="downloadInvoice(transaction)"
              />
              <span v-else class="text-xs text-ink-500">אין מסמך</span>
            </div>
          </div>
        </div>

        <div v-if="hasMoreTransactions" class="border-t border-ink-100 px-5 py-3 text-center">
          <UButton
            color="neutral"
            variant="ghost"
            size="sm"
            icon="i-heroicons-chevron-down"
            label="הצגת תשלומים נוספים"
            class="min-h-11"
            data-testid="billing-show-more-transactions"
            @click="visibleTransactionCount += TRANSACTION_PAGE_SIZE"
          />
        </div>
      </section>

      <p class="px-1 text-xs leading-5 text-ink-500">
        שאלה על המנוי או על החיוב?
        <button type="button" class="inline-block py-0.5 align-baseline font-medium text-brand-700 underline" data-testid="billing-support-link" @click="contactSupport">
          דברו איתנו
        </button>
        ונשמח לעזור.
      </p>

      <BillingPlanChangeDialog
        v-model:open="isPlanDialogOpen"
        :from-tier="tiersByKey[subscription.tier]"
        :to-tier="tiersByKey[pendingPlan]"
        :interval="pendingInterval"
        :direction="pendingDirection"
        :price-label="pendingPriceLabel"
        :workspaces="overview.usage.workspaces"
        :account="overview.usage.account"
        :busy="isChangingPlan"
        :error="planChangeError"
        @confirm="confirmPlanChange"
      />

      <BillingCancelDialog
        v-model:open="isCancelDialogOpen"
        :plan-name="planLabel(subscription.tier)"
        :access-until="formatDate(subscription.ends_at)"
        :retention-plan="retentionPlan"
        :lost-features="featuresLostOnCancel"
        :busy="isCanceling"
        :error="cancelError"
        @confirm="confirmCancel"
        @switch-plan="onRetentionSwitch"
      />
    </template>

    <AppSumoBilling v-if="user?.active_license && !isLoading" />
  </div>
</template>

<script setup>
import { computed, nextTick, onMounted, ref } from 'vue'
import AppSumoBilling from '../../vendor/appsumo/AppSumoBilling.vue'
import BillingPlanPicker from './billing/PlanPicker.vue'
import BillingPlanChangeDialog from './billing/PlanChangeDialog.vue'
import BillingCancelDialog from './billing/CancelDialog.vue'
import DiscountEligibilityNotice from '~/components/pricing/discount/DiscountEligibilityNotice.vue'
import { billingApi } from '~/api/billing'
import { paymentMethodUpdateRoute } from '~/lib/billing/payment-method-link'
import { usePlanMatrix } from '~/composables/usePlanMatrix'
import {
  PLAN_FEATURE_LABELS,
  formatBytes,
  formatDate,
  formatMinorAmount,
  formatNumber,
  formatRenewalDay,
  planLabel,
  yearlySavingsPercent,
} from '~/lib/billing/plan-presentation.js'

/**
 * Subscription management (settings → ניהול מנוי).
 *
 * This is the one place a customer is guaranteed to look when they want to
 * spend less, pause, or leave, so every one of those paths lives here next to
 * the upgrade path instead of behind the public pricing page. The screen owns
 * the overview fetch and the three mutations (swap, cancel, resume); the picker
 * and both dialogs are presentational.
 */

const TRANSACTION_PAGE_SIZE = 8

const auth = useAuth()
const { data: user } = auth.user()
const { invalidateUser } = auth
const { invalidateAll: invalidateAllWorkspaces } = useWorkspaces()
const { current: currentWorkspace, currentId: currentWorkspaceId } = useCurrentWorkspace()
const { openSubscriptionModal } = useAppModals()
const route = useRoute()
const router = useRouter()
const {
  tiersByKey,
  paidFamilies,
  tierRank,
  isPurchasable,
  formatPlanPrice,
} = usePlanMatrix()
const alert = useAlert()
// A re-seal's entitlement write freeze: "billing is being updated", with a retry.
const { notify: notifyBillingUpdating } = useBillingUpdating()

const overview = ref(null)
const isLoading = ref(true)
const loadErrorMessage = ref(null)
const downloadingInvoiceId = ref(null)
const visibleTransactionCount = ref(TRANSACTION_PAGE_SIZE)

const showPlans = ref(false)
const planPickerEl = ref(null)
const previewInterval = ref('yearly')
const highlightedPlan = ref(null)

const isPlanDialogOpen = ref(false)
const pendingPlan = ref(null)
const pendingInterval = ref('yearly')
const pendingDirection = ref('upgrade')
const isChangingPlan = ref(false)
const planChangeError = ref('')

const isCancelDialogOpen = ref(false)
const isCanceling = ref(false)
const cancelError = ref('')
const isResuming = ref(false)

const subscriptionStatusLabels = {
  free: 'ללא מנוי בתשלום',
  active: 'פעיל',
  trialing: 'בתקופת ניסיון',
  trial_expired: 'תקופת הניסיון הסתיימה',
  past_due: 'נדרש תשלום',
  paused: 'מושהה',
  pause_scheduled: 'השהיה מתוכננת',
  canceling: 'מסתיים',
  ended: 'הסתיים',
  canceled: 'בוטל',
}

const subscriptionStatusClasses = {
  free: 'bg-ink-50 text-ink-700 ring-1 ring-inset ring-ink-200',
  active: 'bg-emerald-50 text-emerald-800 ring-1 ring-inset ring-emerald-200',
  trialing: 'bg-brand-50 text-brand-800 ring-1 ring-inset ring-brand-200',
  trial_expired: 'bg-red-50 text-red-800 ring-1 ring-inset ring-red-200',
  past_due: 'bg-red-50 text-red-800 ring-1 ring-inset ring-red-200',
  paused: 'bg-amber-50 text-amber-900 ring-1 ring-inset ring-amber-200',
  pause_scheduled: 'bg-amber-50 text-amber-900 ring-1 ring-inset ring-amber-200',
  canceling: 'bg-amber-50 text-amber-900 ring-1 ring-inset ring-amber-200',
  ended: 'bg-ink-50 text-ink-700 ring-1 ring-inset ring-ink-200',
  canceled: 'bg-ink-50 text-ink-700 ring-1 ring-inset ring-ink-200',
}

const transactionStatusLabels = {
  completed: 'שולם',
  paid: 'שולם',
  billed: 'חויב',
  past_due: 'באיחור',
  canceled: 'בוטל',
  refunded: 'הוחזר',
  pending: 'בטיפול',
  ready: 'מוכן לחיוב',
  draft: 'טיוטה',
}

const subscription = computed(() => overview.value?.subscription || {})
// A lifetime license or an enterprise contract has nothing to discount.
const showDiscountNotice = computed(() => Boolean(overview.value)
  && ['free', 'paddle', 'grant'].includes(subscription.value.source))

const canChangePlan = computed(() => Boolean(subscription.value.can_change_plan))
const canCancel = computed(() => Boolean(subscription.value.can_cancel))
const canResume = computed(() => Boolean(subscription.value.can_resume))

// Free and lapsed accounts pick a plan through checkout; self-serve subscribers
// swap in place. Grants, lifetime licenses, enterprise contracts and legacy
// plans that map to no catalog price get a support button *instead of* a picker
// that would either dead-end or sell them a plan they already pay for. The
// backend decides which of the three it is; the client must not re-derive it.
const planAction = computed(() => subscription.value.plan_action || 'checkout')
const needsSupportForPlanChange = computed(() => planAction.value === 'support')
const showPlanAction = computed(() => ['self_serve', 'checkout'].includes(planAction.value))

const subscriptionStatusLabel = computed(() => (
  subscriptionStatusLabels[subscription.value.status] || subscription.value.status
))

const subscriptionStatusClass = computed(() => (
  subscriptionStatusClasses[subscription.value.status] || subscriptionStatusClasses.free
))

const priceLine = computed(() => {
  const { price, source, interval, tier } = subscription.value

  if (price?.monthly_amount) {
    // An approved nonprofit / student pays the discounted amount; the list
    // price here would read as the discount having been lost.
    const discount = price.discount?.monthly_amount ? price.discount : null
    const monthly = formatMinorAmount(discount ? discount.monthly_amount : price.monthly_amount, price.currency)
    const yearly = formatMinorAmount(discount ? discount.amount : price.amount, price.currency)
    let base = interval === 'yearly'
      ? `${monthly} לחודש · ${yearly} בחיוב שנתי`
      : `${monthly} לחודש`
    if (discount) base = `${base} · כולל הנחת עמותות וסטודנטים של ${discount.percent}%`

    // The seat add-on is metered by Paddle and priced there, so we can state the
    // count but not the amount. Saying nothing would make the headline price
    // disagree with the invoices listed a few rows below it.
    const seats = Number(price.extra_seats) || 0
    return seats > 0
      ? `${base} · בתוספת חיוב על ${countLabel(seats, 'מושב נוסף', 'מושבים נוספים')}`
      : base
  }

  if (source === 'license') return 'רישיון לכל החיים · ללא חיוב מתחדש'
  if (source === 'grant') return 'מסלול הטבה · ללא חיוב'
  if (source === 'enterprise') return 'חוזה מותאם אישית'
  if (tier === 'free') return 'ללא עלות'
  return 'חיוב דרך Paddle'
})

const renewalLine = computed(() => {
  const {
    status,
    ends_at: endsAt,
    trial_ends_at: trialEndsAt,
    paused_at: pausedAt,
    interval,
    tier,
  } = subscription.value

  if (status === 'canceling') {
    return endsAt
      ? `המנוי מסתיים ב-${formatDate(endsAt)} ואחריו החשבון יעבור למסלול החינמי.`
      : 'המנוי מסתיים בסוף התקופה ששולמה.'
  }
  if (['ended', 'canceled'].includes(status)) return 'המנוי הסתיים. אפשר לבחור מסלול חדש בכל רגע.'
  // A paid trial's first charge is the one a customer has not seen yet, so
  // it is named with its amount and how to avoid it.
  if (status === 'trialing' && trialEndsAt) {
    const price = subscription.value.price
    const amount = price?.discount?.amount ?? price?.amount
    const firstCharge = amount ? formatMinorAmount(amount, price.currency) : null
    return firstCharge
      ? `תקופת הניסיון מסתיימת ב-${formatDate(trialEndsAt)}, ואז יחל חיוב של ${firstCharge}. ביטול לפני כן לא יעלה דבר.`
      : `תקופת הניסיון מסתיימת ב-${formatDate(trialEndsAt)}. ביטול לפני כן לא יעלה דבר.`
  }
  if (status === 'pause_scheduled' && pausedAt) return `המנוי יושהה ב-${formatDate(pausedAt)}.`
  if (status === 'paused') return 'המנוי מושהה כרגע.'
  if (status === 'past_due') return 'החיוב האחרון לא עבר, וננסה לחייב שוב בימים הקרובים.'
  if (interval === 'yearly') return 'המנוי מתחדש אוטומטית מדי שנה. אפשר לבטל בכל רגע.'
  if (interval === 'monthly') return 'המנוי מתחדש אוטומטית מדי חודש. אפשר לבטל בכל רגע.'
  if (tier === 'free') return 'אתם במסלול החינמי — אין חיוב ואין תאריך חידוש.'
  return 'המנוי פעיל.'
})

const renewalIcon = computed(() => {
  const status = subscription.value.status
  if (['canceling', 'ended', 'canceled', 'paused', 'pause_scheduled'].includes(status)) return 'i-heroicons-clock'
  if (status === 'past_due') return 'i-heroicons-exclamation-triangle'
  return 'i-heroicons-arrow-path'
})

const yearlySavings = computed(() => yearlySavingsPercent(tiersByKey.value?.[subscription.value.tier]))

const showYearlyNudge = computed(() => (
  canChangePlan.value
  && subscription.value.interval === 'monthly'
  && yearlySavings.value > 0
))

// The cheapest self-serve plan strictly below the current one, offered as an
// alternative to leaving altogether.
const retentionPlan = computed(() => {
  const family = paidFamilies.find((key) => tierRank(key) < tierRank(subscription.value.tier))
  if (!canChangePlan.value || !family || !isPurchasable(family)) return null

  const tier = tiersByKey.value?.[family]
  const isYearly = subscription.value.interval === 'yearly'
  return {
    key: family,
    label: planLabel(family),
    priceLabel: formatPlanPrice(isYearly ? tier?.yearly : tier?.monthly),
    intervalNote: isYearly ? ' בחיוב שנתי' : '',
  }
})

const featuresLostOnCancel = computed(() => {
  const current = tiersByKey.value?.[subscription.value.tier]?.features || {}
  const free = tiersByKey.value?.free?.features || {}

  return Object.keys(PLAN_FEATURE_LABELS)
    .filter((key) => current[key] === true && free[key] !== true)
    .map((key) => PLAN_FEATURE_LABELS[key])
})

const pendingPriceLabel = computed(() => {
  const tier = tiersByKey.value?.[pendingPlan.value]
  if (!tier) return ''

  const perMonth = formatPlanPrice(pendingInterval.value === 'yearly' ? tier.yearly : tier.monthly)
  return pendingInterval.value === 'yearly' ? `${perMonth} לחודש, בחיוב שנתי` : `${perMonth} לחודש`
})

const billingNotice = computed(() => {
  const status = subscription.value.status

  if (status === 'past_due') {
    return {
      title: 'התשלום האחרון על המנוי לא עבר',
      description: 'המסלול ממשיך לפעול בינתיים. כדי שהמנוי לא יבוטל, עדכנו את אמצעי התשלום.',
      icon: 'i-heroicons-exclamation-triangle',
      classes: 'border-red-200 bg-red-50 text-red-900',
    }
  }
  if (status === 'paused') {
    return {
      title: 'המנוי מושהה',
      description: 'הגישה ליכולות שבתשלום מושהית עד להפעלה מחדש. דברו איתנו ונחזיר אותה.',
      icon: 'i-heroicons-pause-circle',
      classes: 'border-amber-200 bg-amber-50 text-amber-900',
    }
  }
  if (status === 'pause_scheduled') {
    return {
      title: 'המנוי יושהה',
      description: subscription.value.paused_at
        ? `ההשהיה מתוכננת ל-${formatDate(subscription.value.paused_at)}.`
        : 'ההשהיה מתוכננת ותיכנס לתוקף בקרוב.',
      icon: 'i-heroicons-clock',
      classes: 'border-amber-200 bg-amber-50 text-amber-900',
    }
  }
  if (status === 'trial_expired') {
    return {
      title: 'תקופת הניסיון הסתיימה',
      description: 'בחרו מסלול כדי להמשיך ליהנות מהיכולות שבתשלום.',
      icon: 'i-heroicons-exclamation-triangle',
      classes: 'border-red-200 bg-red-50 text-red-900',
    }
  }
  if (status === 'canceling') {
    return {
      title: 'המנוי מסתיים',
      description: subscription.value.ends_at
        ? `הגישה נשמרת עד ${formatDate(subscription.value.ends_at)}. שיניתם את דעתכם? אפשר לחדש את המנוי בלחיצה.`
        : 'הגישה נשמרת עד סוף התקופה ששולמה. אפשר לחדש את המנוי בלחיצה.',
      icon: 'i-heroicons-information-circle',
      classes: 'border-ink-200 bg-ink-50 text-ink-800',
    }
  }
  if (['ended', 'canceled'].includes(status)) {
    return {
      title: 'המנוי הסתיים',
      description: 'אתם במסלול החינמי. אפשר לבחור מסלול חדש בכל רגע.',
      icon: 'i-heroicons-information-circle',
      classes: 'border-ink-200 bg-ink-50 text-ink-800',
    }
  }
  return null
})

const visibleTransactions = computed(() => (
  overview.value?.transactions.slice(0, visibleTransactionCount.value) || []
))

const hasMoreTransactions = computed(() => (
  visibleTransactionCount.value < (overview.value?.transactions.length || 0)
))

/**
 * @param {{silent?: boolean}} options `silent` refreshes the data in place after
 *   a mutation, so a completed action does not blank the screen back to
 *   skeletons and lose the customer's scroll position.
 */
function loadOverview({ silent = false } = {}) {
  if (!silent) {
    isLoading.value = true
    visibleTransactionCount.value = TRANSACTION_PAGE_SIZE
  }
  loadErrorMessage.value = null

  return billingApi.getOverview()
    .then((data) => {
      overview.value = data
      // The picker starts open for anyone with no plan to manage: for them this
      // screen *is* the plan selection screen. Everyone else opens it by choice.
      showPlans.value = data?.subscription?.plan_action === 'checkout'
      previewInterval.value = data?.subscription?.interval || 'yearly'
      applyDeepLinkIntent()
    })
    .catch((error) => {
      // A failed background refresh must not replace a screen that is still
      // showing correct data with a full-page error.
      if (silent) {
        console.error('Failed to refresh the billing overview', error)
        return
      }

      overview.value = null
      loadErrorMessage.value = errorMessage(error, 'אירעה שגיאה זמנית. בדקו את החיבור ונסו שוב.')
    })
    .finally(() => {
      isLoading.value = false
    })
}

/**
 * Pricing CTAs deep-link into this tab carrying the plan and cadence the
 * customer just clicked (…?plan=lite&yearly=true&user-settings=billing). Landing
 * them on a collapsed picker set to the wrong cadence is how that intent used to
 * get lost. The plan is opened and highlighted — never pre-confirmed, because a
 * URL must not be able to stage a charge.
 *
 * The intent is consumed on arrival: leaving it in the URL would re-open the
 * picker behind the customer's back on every later refresh of this screen.
 */
function applyDeepLinkIntent() {
  const requested = String(firstQueryValue(route.query?.plan) || '').toLowerCase()
  if (!requested || !paidFamilies.includes(requested)) return

  const yearly = firstQueryValue(route.query?.yearly)
  if (yearly !== undefined && yearly !== null) {
    previewInterval.value = ['true', '1', ''].includes(String(yearly)) ? 'yearly' : 'monthly'
  }
  consumeDeepLinkIntent()

  highlightedPlan.value = requested
  if (!needsSupportForPlanChange.value) {
    showPlans.value = true
    scrollToPlans()
  }
}

// A repeated query key arrives as an array; only the first value is an intent.
function firstQueryValue(value) {
  return Array.isArray(value) ? value[0] : value
}

function consumeDeepLinkIntent() {
  const query = { ...route.query }
  delete query.plan
  delete query.yearly

  // Navigation is a nicety here; the plan is already staged either way.
  Promise.resolve(router.replace({ query })).catch(() => {})
}

function scrollToPlans() {
  nextTick(() => {
    planPickerEl.value?.$el?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' })
  })
}

function togglePlans() {
  showPlans.value = !showPlans.value
  if (showPlans.value) scrollToPlans()
}

function startIntervalSwitch() {
  previewInterval.value = 'yearly'
  onSelectPlan({
    plan: subscription.value.family || subscription.value.tier,
    interval: 'yearly',
    direction: 'interval',
  })
}

function onSelectPlan({ plan, interval, direction, purchasable = true }) {
  if (!purchasable) {
    contactSupport()
    return
  }

  // Without a swappable subscription there is nothing to prorate, so these
  // customers go through the regular checkout flow instead.
  if (!canChangePlan.value) {
    openSubscriptionModal({
      modal_title: 'בחירת מסלול',
      plan,
      yearly: interval === 'yearly',
      sourceSurface: 'billing_settings',
      gate: 'billing_settings',
    })
    return
  }

  pendingPlan.value = plan
  pendingInterval.value = interval
  pendingDirection.value = direction
  planChangeError.value = ''
  isPlanDialogOpen.value = true
}

function confirmPlanChange() {
  // The swap is authorized against a workspace the customer *administers*, and
  // the active workspace may be one they were merely invited into. The overview
  // already lists only their admin workspaces, so pick from there and fall back
  // to the first rather than sending a workspace the API will reject with advice
  // ("ask your workspace admin") that makes no sense for their own subscription.
  const adminWorkspaces = overview.value?.usage?.workspaces || []
  const activeId = currentWorkspace.value?.id || currentWorkspaceId.value
  const workspaceId = adminWorkspaces.find((workspace) => workspace.id === activeId)?.id
    || adminWorkspaces[0]?.id

  if (!workspaceId) {
    planChangeError.value = 'לא נמצאה סביבת עבודה שאתם מנהלים, ולכן אי אפשר לשנות את המסלול.'
    return
  }

  const targetPlan = pendingPlan.value
  isChangingPlan.value = true
  planChangeError.value = ''

  billingApi.changePlan({
    workspace_id: workspaceId,
    plan: targetPlan,
    interval: pendingInterval.value,
  })
    .then(() => {
      // The swap already went through: cache refreshes are best-effort and must
      // never turn a completed change into an error the customer retries.
      refreshCachedPlanState()
      isPlanDialogOpen.value = false
      showPlans.value = false
      alert.success(`המסלול עודכן ל${planLabel(targetPlan)}.`)
      return loadOverview({ silent: true })
    })
    .catch((error) => {
      if (notifyBillingUpdating(error, { retry: confirmPlanChange })) return
      planChangeError.value = errorMessage(error, 'שינוי המסלול נכשל. נסו שוב בעוד רגע.')
    })
    .finally(() => {
      isChangingPlan.value = false
    })
}

function openCancelDialog() {
  cancelError.value = ''
  isCancelDialogOpen.value = true
}

function onRetentionSwitch(family) {
  isCancelDialogOpen.value = false
  showPlans.value = true

  // Let the cancel dialog finish closing before the confirmation dialog opens,
  // so the two never fight over the focus trap and the body scroll lock.
  nextTick(() => {
    onSelectPlan({
      plan: family,
      interval: subscription.value.interval || 'monthly',
      direction: 'downgrade',
    })
  })
}

function confirmCancel(reason) {
  isCanceling.value = true
  cancelError.value = ''

  billingApi.cancelSubscription(reason ? { reason } : {})
    .then((data) => {
      refreshCachedPlanState()
      isCancelDialogOpen.value = false
      alert.success(data?.ends_at
        ? `המנוי בוטל. הגישה נשמרת עד ${formatDate(data.ends_at)}.`
        : 'המנוי בוטל. הגישה נשמרת עד סוף התקופה ששולמה.')
      return loadOverview({ silent: true })
    })
    .catch((error) => {
      if (notifyBillingUpdating(error, { retry: () => confirmCancel(reason) })) return
      cancelError.value = errorMessage(error, 'ביטול המנוי נכשל. נסו שוב או פנו לתמיכה.')
    })
    .finally(() => {
      isCanceling.value = false
    })
}

function resumeSubscription() {
  isResuming.value = true

  billingApi.resumeSubscription()
    .then(() => {
      refreshCachedPlanState()
      alert.success('המנוי חודש והחיוב יימשך כרגיל.')
      return loadOverview({ silent: true })
    })
    .catch((error) => {
      if (notifyBillingUpdating(error, { retry: resumeSubscription })) return
      alert.error(errorMessage(error, 'חידוש המנוי נכשל. נסו שוב או פנו לתמיכה.'))
    })
    .finally(() => {
      isResuming.value = false
    })
}

function refreshCachedPlanState() {
  try {
    invalidateUser()
    invalidateAllWorkspaces()
  } catch (error) {
    console.error('Failed to refresh cached plan state', error)
  }
}

function contactSupport() {
  useCrisp().contactSales()
}

/**
 * The API layer surfaces a failed response as `error.data` in some paths and
 * `error.response.data` in others; reading only one of them silently swaps a
 * precise server message for a generic one.
 */
function errorMessage(error, fallback) {
  return error?.data?.message || error?.response?.data?.message || fallback
}

function downloadInvoice(transaction) {
  const invoiceWindow = window.open('', '_blank')
  if (invoiceWindow) {
    invoiceWindow.opener = null
    invoiceWindow.document.title = 'מכינים את החשבונית'
  }

  downloadingInvoiceId.value = transaction.id
  billingApi.getTransactionInvoice(transaction.id)
    .then((data) => {
      const invoiceUrl = safeInvoiceUrl(data.invoice_url)
      if (!invoiceUrl) {
        throw new Error('Invoice URL missing')
      }

      if (invoiceWindow) {
        invoiceWindow.location.replace(invoiceUrl)
      } else {
        window.location.assign(invoiceUrl)
      }
    })
    .catch((error) => {
      invoiceWindow?.close()
      alert.error(errorMessage(error, 'לא הצלחנו להוריד את החשבונית. נסו שוב בעוד רגע.'))
    })
    .finally(() => {
      downloadingInvoiceId.value = null
    })
}

function safeInvoiceUrl(value) {
  if (typeof value !== 'string') return null

  try {
    const url = new URL(value)
    return url.protocol === 'https:' ? url.href : null
  } catch {
    return null
  }
}

function formatMoney(minorAmount, currency) {
  return formatMinorAmount(minorAmount, currency)
}

function metricPercent(metric) {
  if (metric.limit === null) return null
  if (Number(metric.limit) <= 0) return Number(metric.used) > 0 ? 100 : 0

  return Math.min(100, Math.max(0, Math.round((Number(metric.used) / Number(metric.limit)) * 100)))
}

function metricValue(metric, formatter = formatNumber) {
  const used = formatter(metric.used)
  if (metric.limit === null) return used

  return `${used} מתוך ${formatter(metric.limit)}`
}

/**
 * When the signed-document allowance resets, in words. A concrete date when
 * the server knows it (`window_end`), so "until when?" has an answer.
 */
function signedWindowHint(metric) {
  // During the signature-form trial the allowance ends with the trial, and a
  // fresh Free month starts: nothing "renews".
  const trialEndsOn = metric?.trial?.ends_at ? formatRenewalDay(metric.trial.ends_at) : null
  if (trialEndsOn) {
    return `תקופת הניסיון מסתיימת ב־${trialEndsOn}, ומאותו יום ${formatNumber(metric.trial.free_limit ?? 0)} בחודש במסלול החינמי`
  }
  if (metric?.window === 'total') return 'מכסה חד־פעמית לכל חיי החשבון'
  if (metric?.window === 'year') return 'נספר על פני 12 החודשים האחרונים'
  const resetsOn = formatRenewalDay(metric?.window_end)
  if (resetsOn) return `מתחדש ב־${resetsOn}`
  if (metric?.window === 'month') return 'מתחדש בתחילת החודש'
  return 'מתחדש בתחילת תקופת החיוב'
}

/** What is left of a capped meter, or null when it is unlimited. */
function remainingOf(metric) {
  if (metric?.limit === null || metric?.limit === undefined) return null
  const limit = Number(metric.limit) || 0
  const count = Math.max(0, limit - (Number(metric.used) || 0))

  return { count, countText: formatNumber(count), limitText: formatNumber(limit) }
}

const SIGNED_EXPLANATION = 'כל תגובה עם חתימה דיגיטלית נספרת כמסמך חתום אחד. תגובות ללא חתימה — ללא הגבלה.'

/**
 * Seats above the bundle are billed rather than blocked, so the hint has to
 * say so — a member count on its own looks like a cap the user is about to hit.
 *
 * The billed count comes from the server (`billed_extra`) rather than being
 * recomputed here, because it has to agree exactly with the quantity sent to
 * Paddle; deriving it independently is what let the two drift apart before.
 */
function seatHint(metric) {
  const included = metric?.included ?? null
  if (included === null) return null

  const extra = Number(metric?.billed_extra) || 0
  if (extra > 0) return `${formatNumber(included)} כלולים · ${countLabel(extra, 'מושב נוסף בחיוב', 'מושבים נוספים בחיוב')}`

  return `${formatNumber(included)} מושבים כלולים במסלול`
}

/**
 * Signed documents pool across every workspace on the account, AI generations
 * are counted per user, and seats are billed on the account's total headcount
 * against the tier's bundle — so all three belong here rather than repeated
 * under each workspace.
 */
const accountMetrics = computed(() => {
  const account = overview.value?.usage?.account
  if (!account) return []

  const rows = []
  if (account.signed_submissions) {
    rows.push({
      key: 'signed_submissions',
      label: 'מסמכים חתומים',
      hint: signedWindowHint(account.signed_submissions),
      explanation: SIGNED_EXPLANATION,
      remaining: remainingOf(account.signed_submissions),
      value: metricValue(account.signed_submissions),
      percent: metricPercent(account.signed_submissions),
    })
  }
  if (account.ai_generations) {
    rows.push({
      key: 'ai_generations',
      label: 'בקשות AI',
      hint: 'מתחדש בתחילת החודש',
      value: metricValue(account.ai_generations),
      percent: metricPercent(account.ai_generations),
    })
  }
  if (account.members) {
    rows.push({
      key: 'members',
      label: 'חברי צוות',
      hint: seatHint(account.members),
      // Seats above the bundle are billed, never blocked, so there is no
      // limit to measure against and a progress bar would imply a cap.
      // `billed` suppresses the "unlimited" fallback: seats are not free
      // beyond the bundle, they just do not stop you.
      value: formatNumber(account.members.used),
      percent: null,
      billed: true,
    })
  }

  return rows
})

function workspaceMetrics(workspace) {
  const metrics = workspace.metrics
  return [
    {
      key: 'active_forms',
      label: 'טפסים מפורסמים',
      value: metricValue(metrics.active_forms),
      percent: metricPercent(metrics.active_forms),
    },
    {
      key: 'storage',
      label: 'אחסון',
      value: metricValue(metrics.storage, formatBytes),
      percent: metricPercent(metrics.storage),
    },
  ]
}

/**
 * Hebrew has a distinct singular form, so "1 תשלומים" reads as a bug to a
 * native speaker. The singular phrase is passed in whole because its numeral
 * agrees with the noun's gender (תשלום אחד but סביבת עבודה אחת).
 */
function countLabel(count, singularPhrase, plural) {
  const value = Number(count) || 0
  return value === 1 ? singularPhrase : `${formatNumber(value)} ${plural}`
}

function transactionStatusLabel(status) {
  return transactionStatusLabels[status] || status
}

function transactionStatusClass(status) {
  if (['completed', 'paid', 'billed'].includes(status)) {
    return 'bg-emerald-50 text-emerald-800 ring-1 ring-inset ring-emerald-200'
  }
  if (status === 'past_due') {
    return 'bg-red-50 text-red-800 ring-1 ring-inset ring-red-200'
  }
  if (['pending', 'ready'].includes(status)) {
    return 'bg-amber-50 text-amber-900 ring-1 ring-inset ring-amber-200'
  }
  return 'bg-ink-50 text-ink-700 ring-1 ring-inset ring-ink-200'
}

onMounted(loadOverview)
</script>
