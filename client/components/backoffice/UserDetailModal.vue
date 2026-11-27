<template>
  <USlideover
    class="user-inspector"
    :open="open"
    :title="headerName"
    :description="user?.email || ''"
    :side="isRtl ? 'left' : 'right'"
    :modal="isMobile"
    :overlay="isMobile"
    :transition="!prefersReducedMotion"
    :content="{ onInteractOutside }"
    :close="{ 'aria-label': t('admin.backoffice.users.close'), 'data-testid': 'user-detail-close' }"
    :ui="{ content: 'w-full sm:max-w-2xl', header: 'pe-12', wrapper: 'min-w-0 flex-1', body: 'p-4 sm:p-5', footer: 'flex-col items-stretch gap-3' }"
    @update:open="$emit('update:open', $event)"
    @after:leave="$emit('after:leave', !interactedOutside)"
  >
    <!--
      `#title`/`#description` rather than `#header`: overriding the header slot
      replaces the whole thing, including Nuxt UI's own `DialogClose`. That left
      the panel with no visible way out and no `DialogTitle`, so the dialog also
      had no accessible name.
    -->
    <template #title>
      <span class="flex min-w-0 items-center gap-2">
        <span
          class="break-words"
          dir="auto"
        >{{ headerName }}</span>
        <UBadge
          v-if="user?.admin"
          color="primary"
          variant="subtle"
          size="sm"
        >
          {{ t('admin.backoffice.users.badge_admin') }}
        </UBadge>
        <UBadge
          v-else-if="user?.moderator"
          color="info"
          variant="subtle"
          size="sm"
        >
          {{ t('admin.backoffice.users.badge_moderator') }}
        </UBadge>
        <UBadge
          v-if="user?.is_blocked"
          color="error"
          variant="subtle"
          size="sm"
        >
          {{ t('admin.backoffice.users.status_blocked') }}
        </UBadge>
      </span>
    </template>

    <template #description>
      <!--
        Inline, not block: the email is an LTR run inside an RTL panel, and the
        house convention is to isolate it with `dir` while letting the
        surrounding flow decide where it sits. A block would align itself to the
        left edge and drift away from the title above it.
      -->
      <span class="flex min-w-0">
        <span
          class="select-all break-all font-mono text-xs"
          dir="ltr"
        >{{ user?.email }}</span>
      </span>
    </template>

    <template #body>
      <div
        v-if="user"
        class="space-y-4"
      >
        <div class="flex flex-wrap items-center justify-between gap-2">
          <p
            class="flex flex-wrap items-center gap-1 text-xs text-neutral-600 dark:text-neutral-300"
            data-testid="user-detail-freshness"
          >
            <template v-if="updatedAt">
              <span>{{ t('admin.backoffice.users.account_read_at') }}</span>
              <BackofficeTimeAgo :value="updatedAt" />
            </template>
            <span v-else>{{ t('admin.backoffice.users.account_not_loaded') }}</span>
          </p>
          <UButton
            color="neutral"
            variant="outline"
            size="xs"
            icon="i-heroicons-arrow-path"
            :loading="isRefreshing"
            :disabled="busy"
            data-testid="user-detail-refresh"
            @click="$emit('refresh')"
          >{{ t('admin.backoffice.users.refresh_account') }}</UButton>
        </div>
        <div
          v-if="error"
          class="flex items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 p-3 dark:border-red-900 dark:bg-red-950"
          role="alert"
          data-testid="user-detail-error"
        >
          <p class="text-sm text-red-800 dark:text-red-200">{{ t('admin.backoffice.users.inspector_error') }}</p>
          <UButton
            color="neutral"
            variant="outline"
            size="xs"
            :loading="isRefreshing"
            @click="$emit('refresh')"
          >{{ t('admin.backoffice.list.retry') }}</UButton>
        </div>
        <!--
          The actions an operator reaches for while the panel is open, rather
          than closing it to find the row again.
        -->
        <div
          class="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-sm"
          data-testid="user-detail-phone-row"
        >
          <span class="shrink-0 text-xs text-neutral-500">{{ t('admin.backoffice.phone.label') }}</span>
          <BackofficeUserPhone
            :user="user"
            empty="label"
          />
        </div>
        <div class="flex flex-wrap items-center gap-1.5">
          <UButton
            size="xs"
            color="neutral"
            variant="outline"
            icon="i-heroicons-clipboard-document"
            data-testid="user-detail-copy-email"
            @click="$emit('copy-email', user)"
          >
            {{ t('admin.backoffice.users.copy_email') }}
          </UButton>
          <UButton
            v-if="!user.email_verified_at && !user.is_blocked"
            size="xs"
            color="primary"
            variant="soft"
            icon="i-heroicons-envelope-open"
            :loading="isVerifying"
            :disabled="busy || isLoading || isRefreshing || Boolean(error)"
            data-testid="user-detail-verify"
            @click="$emit('verify', user)"
          >
            {{ t('admin.backoffice.users.verify_email_action') }}
          </UButton>
          <UButton
            size="xs"
            color="neutral"
            variant="outline"
            icon="i-heroicons-envelope"
            :disabled="busy || isLoading || isRefreshing || Boolean(error)"
            data-testid="user-detail-send-email"
            @click="$emit('send-email', user)"
          >
            {{ t('admin.backoffice.users.send_email') }}
          </UButton>
          <UButton
            size="xs"
            color="neutral"
            variant="outline"
            icon="i-heroicons-clipboard-document-list"
            :to="`/admin/audit?target_type=User&target_id=${encodeURIComponent(user.id ?? '')}`"
          >
            {{ t('admin.backoffice.users.open_audit') }}
          </UButton>
        </div>

        <div
          v-if="isLoading"
          class="space-y-3"
          role="status"
          data-testid="user-detail-loading"
        >
          <span class="sr-only">{{ t('admin.backoffice.users.inspector_loading') }}</span>
          <USkeleton
            v-for="index in 4"
            :key="index"
            class="h-12 w-full"
          />
        </div>

        <template v-else>
          <div
            class="flex items-stretch gap-1 overflow-x-auto border-b border-neutral-200 dark:border-neutral-800"
            role="tablist"
            :aria-label="t('admin.backoffice.users.detail_sections')"
          >
            <button
              v-for="tab in tabs"
              :id="`user-detail-tab-${tab.id}`"
              :key="tab.id"
              type="button"
              role="tab"
              :aria-selected="activeTab === tab.id"
              :aria-controls="`user-detail-panel-${tab.id}`"
              :tabindex="activeTab === tab.id ? 0 : -1"
              class="flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-t-md border-b-2 px-3 py-2 text-sm font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-primary-500"
              :class="activeTab === tab.id
                ? 'border-primary-600 text-primary-700 dark:border-primary-400 dark:text-primary-300'
                : 'border-transparent text-neutral-600 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-neutral-100'"
              :data-testid="`user-detail-tab-${tab.id}`"
              @click="activeTab = tab.id"
              @keydown="onTabKeydown($event)"
            >
              <UIcon
                :name="tab.icon"
                class="size-4"
                aria-hidden="true"
              />
              <span>{{ tab.label }}</span>
              <UBadge
                v-if="tab.count !== null"
                color="neutral"
                variant="subtle"
                size="sm"
                class="font-mono"
              >{{ tab.count }}</UBadge>
            </button>
          </div>

          <div
            :id="`user-detail-panel-${activeTab}`"
            role="tabpanel"
            :aria-labelledby="`user-detail-tab-${activeTab}`"
            tabindex="0"
          >
            <UserOverviewDetail
              v-if="activeTab === 'overview'"
              :user="user"
            />
            <UserFormsDetail
              v-else-if="activeTab === 'forms'"
              :user-id="user.id"
              :expected-count="(user.forms_count ?? 0) + (user.auto_kept_drafts_count ?? 0)"
            />
            <UserWebsiteJourneyDetail
              v-else-if="activeTab === 'journey' && open"
              :key="user.id"
              :user-id="user.id"
              :refresh-key="updatedAt"
            />
            <UserEmailDetail
              v-else-if="activeTab === 'email'"
              :key="user.id"
              :user-id="user.id"
              :engagement="user.email_engagement || {}"
            />
            <UserAcquisitionDetail
              v-else-if="activeTab === 'acquisition'"
              :user="user"
            />
          </div>
        </template>
      </div>
    </template>

    <template #footer>
      <nav
        class="flex items-center justify-between gap-2"
        :aria-label="t('admin.backoffice.users.inspector_navigation')"
      >
        <UButton
          color="neutral"
          variant="outline"
          size="sm"
          :icon="backIcon"
          :disabled="busy || position <= 1"
          data-testid="user-detail-previous"
          @click="$emit('navigate', -1)"
        >{{ t('admin.backoffice.users.previous_user') }}</UButton>
        <span
          class="text-center text-xs tabular-nums text-neutral-600 dark:text-neutral-300"
          role="status"
          data-testid="user-detail-position"
        >
          {{ position > 0
            ? t('admin.backoffice.users.inspector_position', { position, count })
            : t('admin.backoffice.users.inspector_outside_results') }}
        </span>
        <UButton
          color="neutral"
          variant="outline"
          size="sm"
          :trailing-icon="forwardIcon"
          :disabled="busy || position < 1 || position >= count"
          data-testid="user-detail-next"
          @click="$emit('navigate', 1)"
        >{{ t('admin.backoffice.users.next_user') }}</UButton>
      </nav>
      <div
        v-if="user"
        class="flex flex-wrap items-center justify-between gap-2 border-t border-neutral-200 pt-3 dark:border-neutral-800"
      >
        <p class="max-w-72 text-xs text-neutral-600 dark:text-neutral-300">{{ t('admin.backoffice.users.support_actions_hint') }}</p>
        <UButton
          color="primary"
          variant="solid"
          icon="i-heroicons-identification"
          :to="`/admin/lookup?identifier=${encodeURIComponent(user.id)}`"
          data-testid="user-detail-full-record"
        >{{ t('admin.backoffice.users.open_lookup') }}</UButton>
      </div>
    </template>
  </USlideover>
</template>

<script setup>
import BackofficeUserPhone from '~/components/backoffice/BackofficeUserPhone.vue'
import { computed, ref, watch } from 'vue'
import { useMediaQuery } from '@vueuse/core'
import UserOverviewDetail from '~/components/backoffice/UserOverviewDetail.vue'
import UserFormsDetail from '~/components/backoffice/UserFormsDetail.vue'
import UserEmailDetail from '~/components/backoffice/UserEmailDetail.vue'
import UserAcquisitionDetail from '~/components/backoffice/UserAcquisitionDetail.vue'
import UserWebsiteJourneyDetail from '~/components/backoffice/UserWebsiteJourneyDetail.vue'

/**
 * Everything about one user that does not earn a table column.
 *
 * The list is deliberately narrow now — identity, plan/status, two counters
 * and two dates — and this is where the rest lives: workspace membership,
 * first-touch acquisition, and the user's actual forms, fetched on demand.
 */
const props = defineProps({
  open: {
    type: Boolean,
    default: false,
  },
  user: {
    type: [Object, null],
    default: null,
  },
  // The row-level verification is owned by the page (it patches the query
  // cache); the panel only offers the button and reflects its progress.
  isVerifying: {
    type: Boolean,
    default: false,
  },
  isLoading: { type: Boolean, default: false },
  isRefreshing: { type: Boolean, default: false },
  updatedAt: { type: [Number, String, Date, null], default: null },
  openRequest: { type: Number, default: 0 },
  error: { type: [Object, Error], default: null },
  position: { type: Number, default: 0 },
  count: { type: Number, default: 0 },
  busy: { type: Boolean, default: false },
  // Which tab to land on. Clicking the forms counter in the table opens
  // straight onto the forms list rather than making the operator find it.
  initialTab: {
    type: String,
    default: 'overview',
  },
})

defineEmits(['update:open', 'verify', 'copy-email', 'send-email', 'navigate', 'refresh', 'after:leave'])

const { t } = useI18n()
const { isRtl, backIcon, forwardIcon } = useAppDirection()
const isMobile = useMediaQuery('(max-width: 639px)')
const prefersReducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)')
const interactedOutside = ref(false)

function onInteractOutside() {
  interactedOutside.value = true
}

const TABS = ['overview', 'journey', 'forms', 'email', 'acquisition']

// The dialog needs a plain string for its accessible name; the rich
// version (with the role and status badges) is rendered by the `#title` slot.
const headerName = computed(
  () => props.user?.name || props.user?.email || t('admin.backoffice.users.no_name'),
)

const activeTab = ref(props.initialTab)

// Explicit row shortcuts choose a section; Previous/Next keeps the current
// investigation section while only changing the account.
watch(
  () => [props.open, props.initialTab, props.openRequest],
  ([open, initial]) => {
    if (open) {
      interactedOutside.value = false
      activeTab.value = TABS.includes(initial) ? initial : 'overview'
    }
  },
  { immediate: true },
)

const tabs = computed(() => [
  {
    id: 'overview',
    label: t('admin.backoffice.users.detail_account'),
    icon: 'i-heroicons-user-circle',
    count: null,
  },
  {
    id: 'journey',
    label: t('admin.backoffice.website_journey.tab'),
    icon: 'i-heroicons-cursor-arrow-rays',
    count: null,
  },
  {
    id: 'forms',
    label: t('admin.backoffice.users.col_forms'),
    icon: 'i-heroicons-document-text',
    // The panel lists every form, untouched auto drafts included.
    count: (props.user?.forms_count ?? 0) + (props.user?.auto_kept_drafts_count ?? 0),
  },
  {
    id: 'email',
    label: t('admin.backoffice.users.detail_email_activity'),
    icon: 'i-heroicons-envelope',
    count: props.user?.email_engagement?.sent ?? 0,
  },
  {
    id: 'acquisition',
    label: t('admin.backoffice.users.col_channel'),
    icon: 'i-heroicons-signal',
    count: null,
  },
])

/**
 * Arrow-key movement between tabs, direction-aware so the RTL console moves
 * the way the operator's eye does. `ArrowRight` in RTL means "previous".
 *
 * The direction is read off the element rather than off `document.dir` or the
 * locale: the console is Hebrew-first but individual regions can carry their
 * own `dir`, and the computed style is the only source that accounts for that.
 */
function onTabKeydown(event) {
  const keys = ['ArrowRight', 'ArrowLeft', 'Home', 'End']
  if (!keys.includes(event.key)) return

  event.preventDefault()

  const index = TABS.indexOf(activeTab.value)
  const forward = isRtlElement(event.currentTarget) ? 'ArrowLeft' : 'ArrowRight'

  let next = index
  if (event.key === 'Home') next = 0
  else if (event.key === 'End') next = TABS.length - 1
  else next = (index + (event.key === forward ? 1 : -1) + TABS.length) % TABS.length

  activeTab.value = TABS[next]

  if (import.meta.client) {
    document.getElementById(`user-detail-tab-${TABS[next]}`)?.focus()
  }
}

function isRtlElement(element) {
  if (!import.meta.client || !element) return false
  try {
    return window.getComputedStyle(element).direction === 'rtl'
  } catch {
    return false
  }
}
</script>
