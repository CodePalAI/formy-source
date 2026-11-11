<template>
  <MorningSection
    title="היסטוריית הפקות"
    subtitle="מה קרה בפועל בכל שליחה."
  >
    <div>
      <!--
        Live region for the issuance counts.

        Every action here announces what was *sent* — "נשלח לניסיון חוזר" — and
        nothing announces what came back. The badges are the only signal that a
        retry actually issued the document or that a reconcile found nothing,
        and a badge is invisible to a screen reader. Re-announcing the summary
        after each reload is what closes that gap.

        Always sr-only: the badges alongside already carry this visually, and
        the region is mounted from the first render rather than appearing with
        its own first message, which is announced unreliably.
      -->
      <div
        aria-live="polite"
        class="sr-only"
      >
        <span v-if="historyAnnouncement">{{ historyAnnouncement }}</span>
      </div>

      <div class="flex items-center justify-between gap-2 mb-2">
        <div class="flex flex-wrap gap-1.5">
          <UBadge
            v-for="entry in countBadges"
            :key="entry.state"
            :color="entry.color"
            variant="subtle"
            size="sm"
          >
            {{ entry.label }}: {{ entry.total }}
          </UBadge>
        </div>
        <UButton
          size="xs"
          color="neutral"
          variant="ghost"
          icon="i-heroicons-arrow-path"
          :loading="loading"
          @click.prevent="load"
        >
          רענון
        </UButton>
      </div>

      <UAlert
        v-if="pausedCount > 0"
        class="mb-3"
        color="warning"
        variant="subtle"
        icon="i-heroicons-pause-circle"
        title="יש שליחות שלא הופקו בגלל שינוי במסלול"
        :description="unavailableWithoutUpgrade
          ? t('plan_limits.unavailable.description')
          : `${pausedCount} שליחות נרשמו אך לא הופק עבורן מסמך. אחרי חידוש המסלול אפשר להפיק אותן — הפעולה לעולם לא רצה אוטומטית.`"
      >
        <template #actions>
          <UButton
            v-if="installationEnabled"
            size="xs"
            color="warning"
            :loading="reprocessing"
            :disabled="canIssueDocuments && !selectedPaused.length"
            @click.prevent="reprocessSelected"
          >
            הפקה לנבחרות ({{ selectedPaused.length }})
            <ProTag
              feature="morning_integration"
              :allowed="canIssueDocuments"
              :workspace="planWorkspace"
              :interactive="false"
            />
          </UButton>
        </template>
      </UAlert>

      <div
        v-if="loading && !issuances.length"
        class="space-y-2"
      >
        <USkeleton class="h-12 w-full" />
        <USkeleton class="h-12 w-full" />
      </div>

      <p
        v-else-if="!issuances.length"
        class="text-sm text-neutral-500"
      >
        עוד לא הופקו מסמכים.
      </p>

      <ul
        v-else
        class="divide-y divide-neutral-200 border border-neutral-200 rounded-lg"
      >
        <li
          v-for="issuance in issuances"
          :key="issuance.id"
          class="p-3"
        >
          <div class="flex items-start justify-between gap-3">
            <div class="min-w-0">
              <div class="flex items-center gap-2">
                <UCheckbox
                  v-if="issuance.state === 'skipped_plan'"
                  :model-value="selectedPaused.includes(issuance.id)"
                  :aria-label="$t('forms.submissions.actions.select_row')"
                  @update:model-value="value => togglePaused(issuance.id, value)"
                />
                <UBadge
                  :color="stateColor(issuance.state)"
                  variant="subtle"
                  size="sm"
                >
                  {{ stateLabel(issuance.state) }}
                </UBadge>
                <!-- The reference is Latin-and-digits ("Formy-12-3456") sitting
                     in an RTL line next to a Hebrew badge. Without isolation the
                     bidi algorithm reorders its hyphens against the surrounding
                     text, and a support reference that reads back wrong is worse
                     than one that is hard to read. -->
                <span class="text-xs text-neutral-400 truncate">
                  <bdi>{{ issuance.reference }}</bdi>
                </span>
              </div>
              <p
                v-if="issuance.document_number"
                class="text-sm mt-1"
              >
                מסמך <bdi>{{ issuance.document_number }}</bdi>
                <a
                  v-if="issuance.document_url"
                  :href="issuance.document_url"
                  target="_blank"
                  rel="noopener noreferrer"
                  class="text-brand-600 ms-1"
                >
                  פתיחה
                </a>
              </p>
              <p
                v-if="issuance.error_code || issuance.error_message"
                class="text-xs text-red-500 mt-1"
              >
                {{ errorLabel(issuance) }}
              </p>
              <p
                v-if="issuance.allocation_number"
                class="text-xs text-neutral-600 mt-1"
              >
                מספר הקצאה <bdi dir="ltr">{{ issuance.allocation_number }}</bdi>
              </p>
              <p
                v-if="issuance.review_reason"
                class="text-xs text-amber-700 mt-1"
              >
                {{ reviewLabel(issuance.review_reason) }}
              </p>
              <details
                v-if="issuance.review_reason === 'tax_authority_allocation_failed'"
                class="text-xs text-neutral-700 mt-1"
              >
                <summary class="cursor-pointer font-medium min-h-8 flex items-center">
                  איך מחברים את מורנינג לרשות המסים
                </summary>
                <ol class="list-decimal ps-4 mt-1 space-y-0.5">
                  <li
                    v-for="step in TAX_AUTHORITY_STEPS"
                    :key="step"
                  >
                    {{ step }}
                  </li>
                </ol>
                <a
                  :href="MORNING_TAX_AUTHORITY_VIDEO_URL"
                  target="_blank"
                  rel="noopener noreferrer"
                  class="inline-flex min-h-8 items-center text-brand-700 underline underline-offset-4"
                >סרטון ההסבר של מורנינג<span class="sr-only"> (נפתח בלשונית חדשה)</span></a>
              </details>
              <p class="text-xs text-neutral-400 mt-1">
                <span dir="ltr">{{ formatDate(issuance.issued_at || issuance.created_at) }}</span>
              </p>
            </div>

            <div class="flex flex-col items-end gap-1 shrink-0">
              <!-- Actions come from the server, never from the state string.
                   A row whose outcome is unknown must never offer a retry. -->
              <UButton
                v-if="issuance.can_retry && installationEnabled"
                size="xs"
                color="neutral"
                variant="outline"
                :loading="busyId === issuance.id && busyAction === 'retry'"
                @click.prevent="retry(issuance)"
              >
                ניסיון חוזר
                <ProTag
                  feature="morning_integration"
                  :allowed="canIssueDocuments"
                  :workspace="planWorkspace"
                  :interactive="false"
                />
              </UButton>
              <UButton
                v-if="issuance.can_reconcile"
                size="xs"
                color="warning"
                variant="outline"
                :loading="busyId === issuance.id && busyAction === 'reconcile'"
                @click.prevent="reconcile(issuance)"
              >
                בדיקה מול מורנינג
              </UButton>
              <UButton
                v-if="issuance.needs_review"
                size="xs"
                color="neutral"
                variant="ghost"
                @click.prevent="startLink(issuance)"
              >
                קישור למסמך קיים
              </UButton>
            </div>
          </div>

          <div
            v-if="linkingId === issuance.id"
            class="mt-3 border-t border-neutral-200 pt-3"
          >
            <p class="text-xs text-neutral-500 mb-2">
              הזינו את מזהה המסמך במורנינג. נוודא שהוא באמת תואם — סוג, מטבע, סכום והמזהה הפנימי — לפני הקישור.
            </p>
            <TextInput
              v-model="linkDocumentId"
              name="link_document_id"
              dir="ltr"
              label="מזהה מסמך במורנינג"
              required
            />
            <div class="flex gap-2">
              <UButton
                size="xs"
                :loading="busyId === issuance.id && busyAction === 'link'"
                :disabled="!linkDocumentId"
                @click.prevent="link(issuance)"
              >
                קישור
              </UButton>
              <UButton
                size="xs"
                color="neutral"
                variant="ghost"
                @click.prevent="linkingId = null"
              >
                ביטול
              </UButton>
            </div>
          </div>
        </li>
      </ul>
    </div>
  </MorningSection>
</template>

<script setup>
import { formatDateTime } from '~/lib/utils.js'
import MorningSection from './MorningSection.vue'
import { computed, onMounted, ref } from 'vue'
import { morningApi } from '~/api/morning'
import { readableMessage } from '~/lib/server-message.js'
import { MORNING_TAX_AUTHORITY_VIDEO_URL, TAX_AUTHORITY_STEPS } from '~/lib/morning/connect-copy.js'
import ProTag from '~/components/app/ProTag.vue'
import { integrationIsVisible } from '~/lib/plan/integration-gates'
import { formPlanWorkspace } from '~/lib/plan/feature-gates'
import integrations from '~/data/forms/integrations.json'
import { integrationHasPlanFeature, integrationUnavailableWithoutUpgrade } from './useIntegrationCatalog'

/**
 * The issuance audit trail.
 *
 * The single most important rule here: the available actions are read from
 * `can_retry` / `can_reconcile` / `needs_review` on the server resource, never
 * inferred from the state string. An "uncertain" row means Formy does not know
 * whether a document exists — offering a retry there is exactly how a customer
 * ends up with two tax invoices for one sale.
 */
const props = defineProps({
  formId: { type: [Number, String], required: true },
  formIntegrationId: { type: Number, default: null },
  workspace: { type: Object, default: undefined },
})

const alert = useAlert()
const { t } = useI18n()
const { current: currentWorkspace, workspaces } = useCurrentWorkspace()
const planWorkspace = computed(() => props.workspace ? formPlanWorkspace({
  workspace_id: props.workspace?.workspace_id || props.workspace?.id,
  workspace: props.workspace,
}, null, workspaces?.value) : currentWorkspace.value)
const { isAllowed: fallbackAllowed, requestUpgrade } = usePlanFeatureGate('morning_integration', {
  workspace: planWorkspace,
})
const canIssueDocuments = computed(() => integrationHasPlanFeature(
  'morning_integration', planWorkspace.value, fallbackAllowed.value,
))
const unavailableWithoutUpgrade = computed(() => integrationUnavailableWithoutUpgrade(integrations.morning, planWorkspace.value))
const installationEnabled = computed(() => !unavailableWithoutUpgrade.value && integrationIsVisible(
  integrations.morning,
  useFeatureFlag('integrations.morning', true),
  planWorkspace.value,
))

function guardIssuance() {
  if (!installationEnabled.value) {
    alert.warning(t('plan_limits.unavailable.description'))
    return false
  }
  if (!canIssueDocuments.value) {
    requestUpgrade()
    return false
  }
  return true
}

const issuances = ref([])
const counts = ref({})
const loading = ref(false)
const reprocessing = ref(false)
const busyId = ref(null)
const busyAction = ref(null)
const linkingId = ref(null)
const linkDocumentId = ref('')
const selectedPaused = ref([])

const STATE_META = {
  pending: { label: 'ממתין', color: 'neutral' },
  processing: { label: 'בעיבוד', color: 'neutral' },
  succeeded: { label: 'הופק', color: 'success' },
  failed_safe: { label: 'נכשל — לא נוצר מסמך', color: 'error' },
  uncertain: { label: 'לא ידוע — דורש בדיקה', color: 'warning' },
  review_required: { label: 'דורש בדיקה', color: 'warning' },
  skipped_logic: { label: 'דולג — לא עמד בתנאים', color: 'neutral' },
  skipped_plan: { label: 'דולג — שינוי במסלול', color: 'warning' },
}

// Every value the server can put in `review_reason` needs a line here. The
// fallback below renders the raw value, and a raw `reconcile_no_match` in the
// middle of a Hebrew screen is noise to the business owner reading it.
const REVIEW_REASONS = {
  ambiguous_client: 'נמצאו כמה לקוחות עם אותו אימייל. המסמך הופק עם פרטים מוטבעים ולא עודכן אף כרטיס לקוח.',
  uncertain_outcome: 'התשובה ממורנינג לא התקבלה במלואה. בדקו במורנינג אם המסמך הופק לפני שתפיקו שוב.',
  plan_paused: 'ההפקה הושהתה כי המנוי אינו כולל את מורנינג. חידוש המנוי יאפשר להפיק את הממתינות.',
  reconciled: 'המסמך אותר במורנינג וחובר אוטומטית להגשה.',
  reconciled_amount_differs: 'המסמך אותר במורנינג וחובר להגשה, אך הסכום בו שונה מהסכום שנשלח — ייתכן עיגול או הנחה שמוגדרים בחשבון. כדאי לוודא את הסכום במסמך.',
  manually_linked: 'המסמך חובר להגשה ידנית על ידי מנהל.',
  manually_linked_amount_differs: 'המסמך חובר להגשה ידנית, אך הסכום בו שונה מהסכום שנשלח — ייתכן עיגול או הנחה שמוגדרים בחשבון. כדאי לוודא את הסכום במסמך.',
  reconcile_no_match: 'לא נמצא מסמך תואם במורנינג. אם המסמך קיים, אפשר לחבר אותו ידנית לפי מספר המסמך.',
  reconcile_multiple_matches: 'נמצאו כמה מסמכים אפשריים במורנינג. בחרו את המסמך הנכון וחברו אותו ידנית.',
  tax_authority_allocation_failed: 'המסמך הופק, אבל לפי התשובה ממורנינג לא התקבל עבורו מספר הקצאה מרשות המסים. בדקו במורנינג את החיבור לרשות המסים: ההרשאה תקפה 3 חודשים, ואם פגה, מחדשים אותה במורנינג. התייעצו עם רואה החשבון אם המסמך הזה צריך מספר הקצאה. אין להפיק אותו שוב.',
}

// The server sets `error_code` on every failure but `error_message` only on
// some, so a row that failed on missing context or a switched-off integration
// used to render as a bare red "נכשל" with an enabled retry button and no
// stated reason. Codes are the stable contract; the message is extra detail.
//
// `provider` marks the codes whose message comes from Morning and is worth
// showing — those messages are written for the business owner and usually
// arrive in Hebrew. The rest carry an internal English string meant for logs,
// which is noise next to the label and is deliberately not rendered.
const ERROR_CODES = {
  missing_context: { label: 'חסרים נתונים להפקה — הטופס, ההגדרה או ההגשה כבר לא קיימים.' },
  integration_inactive: { label: 'האינטגרציה כבויה או נמחקה. הפעילו אותה מחדש לפני ניסיון חוזר.' },
  configuration_invalid: { label: 'ההגדרה של מורנינג אינה תקינה. פתחו את ההגדרות ובדקו את המיפויים.' },
  client_sync_failed: { label: 'לא הצלחנו לאתר או ליצור את כרטיס הלקוח במורנינג.', provider: true },
  rejected: { label: 'מורנינג דחתה את הבקשה.', provider: true },
  uncertain: { label: 'התקשורת עם מורנינג נקטעה ולא ידוע אם המסמך הופק.', provider: true },
  job_failed: { label: 'ההפקה נעצרה באמצע ולא ידוע אם נוצר מסמך.' },
  worker_lost: { label: 'העיבוד נעצר לפני שנרשמה התוצאה. ייתכן שהמסמך הופק — הריצו "בדיקה מול מורנינג".' },
  never_dispatched: { label: 'ההגשה נרשמה אך ההפקה מעולם לא יצאה לדרך. לא נוצר מסמך.' },
}

const SKIP_REASONS = {
  integration_inactive: 'האינטגרציה כבויה',
  submission_missing: 'ההגשה נמחקה',
  already_moved: 'כבר טופלה',
  not_eligible: 'לא ממתינה להפקה',
}

function stateLabel (state) {
  return STATE_META[state]?.label || state
}

function stateColor (state) {
  return STATE_META[state]?.color || 'neutral'
}

function reviewLabel (reason) {
  return REVIEW_REASONS[reason] || reason
}

function errorLabel (issuance) {
  const entry = ERROR_CODES[issuance.error_code]

  // A mapping failure — a price that is not a number, a missing email — has no
  // entry here on purpose: the server already phrased it in Hebrew, naming the
  // field the admin has to go and fix, which is more useful than any label a
  // code alone could carry.
  if (!entry) return issuance.error_message || issuance.error_code

  if (entry.provider && issuance.error_message) return `${entry.label} (${issuance.error_message})`

  return entry.label
}

function skipReasons (skipped) {
  return [...new Set(skipped.map(item => SKIP_REASONS[item?.reason] || item?.reason))].join(', ')
}

const countBadges = computed(() => Object.entries(counts.value || {})
  .filter(([, total]) => total > 0)
  .map(([state, total]) => ({ state, total, label: stateLabel(state), color: stateColor(state) })))

const pausedCount = computed(() => Number(counts.value?.skipped_plan || 0))

/**
 * What the live region says.
 *
 * Empty while loading, which is deliberate: it clears the region so that a
 * reload landing on identical counts still re-announces. A reconcile that
 * changed nothing is a real answer, and silence reads as "the button did
 * nothing" rather than "nothing was found".
 */
const historyAnnouncement = computed(() => {
  if (loading.value) return ''
  if (!countBadges.value.length) return ''

  return `היסטוריית הפקות: ${countBadges.value.map(entry => `${entry.label}: ${entry.total}`).join(', ')}`
})

function formatDate (value) {
  if (!value) return ''
  return formatDateTime(value, 'he-IL')
}

function reportError (error, fallback) {
  const data = error?.data ?? error?.response?._data ?? {}
  alert.error(readableMessage(data?.message) || Object.values(data.errors ?? {}).flat()[0] || fallback)
}

async function load () {
  if (loading.value) return
  loading.value = true
  try {
    const response = await morningApi.issuances.list(props.formId)
    const payload = response?.data ?? {}
    issuances.value = payload.data ?? payload ?? []
    counts.value = response?.counts ?? {}
  } catch (error) {
    reportError(error, 'טעינת ההיסטוריה נכשלה.')
  } finally {
    loading.value = false
  }
}
onMounted(load)

function togglePaused (id, selected) {
  selectedPaused.value = selected
    ? [...new Set([...selectedPaused.value, id])]
    : selectedPaused.value.filter(value => value !== id)
}

async function retry (issuance) {
  if (!guardIssuance()) return
  busyId.value = issuance.id
  busyAction.value = 'retry'
  try {
    await morningApi.issuances.retry(props.formId, issuance.id)
    alert.success('נשלח לניסיון חוזר.')
    await load()
  } catch (error) {
    reportError(error, 'הניסיון החוזר נכשל.')
  } finally {
    busyId.value = null
    busyAction.value = null
  }
}

async function reconcile (issuance) {
  busyId.value = issuance.id
  busyAction.value = 'reconcile'
  try {
    const response = await morningApi.issuances.reconcile(props.formId, issuance.id)
    const outcome = response?.result?.outcome
    if (outcome === 'resolved') {
      alert.success('נמצא מסמך תואם והרשומה עודכנה.')
    } else if (outcome === 'multiple_matches') {
      alert.warning('נמצאו כמה מסמכים אפשריים. בדקו במורנינג וקשרו ידנית.')
    } else {
      alert.warning('לא נמצא מסמך תואם. הרשומה נשארת לבדיקה — אין להפיק שוב לפני בירור מול מורנינג.')
    }
    await load()
  } catch (error) {
    reportError(error, 'הבדיקה מול מורנינג נכשלה.')
  } finally {
    busyId.value = null
    busyAction.value = null
  }
}

function startLink (issuance) {
  linkingId.value = issuance.id
  linkDocumentId.value = ''
}

async function link (issuance) {
  busyId.value = issuance.id
  busyAction.value = 'link'
  try {
    await morningApi.issuances.link(props.formId, issuance.id, { document_id: linkDocumentId.value })
    alert.success('המסמך קושר לרשומה.')
    linkingId.value = null
    await load()
  } catch (error) {
    reportError(error, 'הקישור נכשל. ודאו שהמסמך אכן תואם.')
  } finally {
    busyId.value = null
    busyAction.value = null
  }
}

async function reprocessSelected () {
  if (!guardIssuance()) return
  if (!selectedPaused.value.length) return
  if (!confirm(`להפיק מסמכים עבור ${selectedPaused.value.length} שליחות? הפעולה יוצרת מסמכים אמיתיים במורנינג ואי אפשר לבטל אותה.`)) return
  if (!guardIssuance()) return

  reprocessing.value = true
  try {
    const response = await morningApi.issuances.reprocess(props.formId, {
      issuance_ids: selectedPaused.value,
      confirm: true,
    })
    // `queued` is the list of ids; the count lives in `queued_count`.
    // Skipped rows must be surfaced, not swallowed: after a bulk reprocess
    // that queued nothing, "נשלחו להפקה: 0" alone leaves an admin guessing.
    const queued = Number(response?.queued_count ?? 0)
    const skipped = response?.skipped ?? []
    alert.success(skipped.length
      ? `נשלחו להפקה: ${queued}. דולגו: ${skipped.length} (${skipReasons(skipped)}).`
      : `נשלחו להפקה: ${queued}.`)
    selectedPaused.value = []
    await load()
  } catch (error) {
    reportError(error, 'ההפקה החוזרת נכשלה.')
  } finally {
    reprocessing.value = false
  }
}
</script>
