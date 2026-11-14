<template>
  <div class="space-y-5">
    <!--
      Account first: an operator opening this panel from a support ticket needs
      "who is this and what state is their account in" before they care where
      the sign-up came from.
    -->
    <section>
      <h3 class="mb-2 text-sm font-semibold text-neutral-700 dark:text-neutral-200">
        {{ t('admin.backoffice.users.detail_account') }}
      </h3>
      <dl class="grid grid-cols-1 gap-x-4 gap-y-2 text-sm sm:grid-cols-2">
        <div class="flex items-start justify-between gap-2">
          <dt class="shrink-0 text-neutral-500">
            {{ t('admin.backoffice.users.detail_email') }}
          </dt>
          <dd
            class="min-w-0 break-all text-end"
            dir="ltr"
          >
            <a
              v-if="user.email"
              :href="`mailto:${user.email}`"
              class="text-primary-600 dark:text-primary-400 hover:underline"
            >{{ user.email }}</a>
            <span
              v-else
              class="text-neutral-400"
            >{{ t('admin.backoffice.users.detail_none') }}</span>
          </dd>
        </div>
        <div class="flex items-center justify-between gap-2">
          <dt class="shrink-0 text-neutral-500">
            {{ t('admin.backoffice.users.detail_user_id') }}
          </dt>
          <dd
            class="font-mono text-neutral-800 dark:text-neutral-100"
            dir="ltr"
          >
            #{{ user.id }}
          </dd>
        </div>
        <div class="flex items-center justify-between gap-2">
          <dt class="shrink-0 text-neutral-500">
            {{ t('admin.backoffice.users.detail_plan') }}
          </dt>
          <dd class="flex items-center gap-1.5">
            <UBadge
              color="neutral"
              variant="subtle"
              size="sm"
            >
              {{ planLabel }}
            </UBadge>
            <UBadge
              v-if="sourceBadge"
              :color="sourceBadge.color"
              variant="subtle"
              size="sm"
              :icon="sourceBadge.icon"
              data-testid="user-detail-billing-source"
            >
              {{ sourceBadge.label }}
            </UBadge>
            <UBadge
              v-if="user.is_blocked"
              color="error"
              variant="subtle"
              size="sm"
            >
              {{ t('admin.backoffice.users.detail_blocked') }}
            </UBadge>
          </dd>
        </div>
        <div class="flex items-center justify-between gap-2">
          <dt class="shrink-0 text-neutral-500">
            {{ t('admin.backoffice.users.detail_verified_at') }}
          </dt>
          <dd class="text-neutral-800 dark:text-neutral-100">
            <BackofficeTimeAgo
              v-if="user.email_verified_at"
              :value="user.email_verified_at"
            />
            <UBadge
              v-else
              color="warning"
              variant="subtle"
              size="sm"
            >
              {{ t('admin.backoffice.users.not_verified') }}
            </UBadge>
          </dd>
        </div>
        <div class="flex items-center justify-between gap-2">
          <dt class="text-neutral-500">{{ t('admin.backoffice.users.col_role') }}</dt>
          <dd class="font-medium text-neutral-800 dark:text-neutral-100">
            {{ t(`admin.backoffice.users.role_${userRoleKey(user)}`) }}
          </dd>
        </div>
        <div class="flex items-center justify-between gap-2">
          <dt class="text-neutral-500">{{ t('admin.backoffice.users.col_two_factor') }}</dt>
          <dd
            class="flex items-center gap-1.5 font-medium"
            :class="user.two_factor_enabled === true ? 'text-emerald-700 dark:text-emerald-300' : 'text-neutral-800 dark:text-neutral-100'"
            data-testid="user-detail-two-factor"
          >
            <Icon
              :name="user.two_factor_enabled === true ? 'i-heroicons-shield-check' : 'i-heroicons-shield-exclamation'"
              class="size-4"
              aria-hidden="true"
            />
            {{ twoFactorLabel }}
          </dd>
        </div>
      </dl>
      <p
        v-if="user.admin || user.moderator"
        class="mt-3 text-xs text-neutral-600 dark:text-neutral-300"
      >{{ t('admin.backoffice.users.role_config_hint') }}</p>
      <div
        v-if="user.is_blocked"
        class="mt-3 flex flex-wrap items-center gap-2 rounded-md bg-red-50 px-3 py-2 text-xs text-red-800 dark:bg-red-950 dark:text-red-200"
      >
        <Icon
          name="i-heroicons-no-symbol"
          class="size-4"
          aria-hidden="true"
        />
        <span>{{ t('admin.backoffice.users.detail_blocked') }}</span>
        <time
          v-if="user.blocked_at"
          :datetime="user.blocked_at"
          dir="ltr"
        >{{ absoluteTime(user.blocked_at) }}</time>
      </div>
    </section>

    <UserWhatsappDetail :user="user" />

    <UserEmailRiskDetail :user="user" />

    <BackofficeTrialHistory
      v-if="user.trial"
      :trial="user.trial"
      class="border-t border-neutral-200 pt-4 dark:border-neutral-800"
    />

    <section
      v-if="user.feature_flags?.length"
      class="border-t border-neutral-200 pt-4 dark:border-neutral-800"
    >
      <h3 class="mb-2 text-sm font-semibold text-neutral-700 dark:text-neutral-200">{{ t('admin.backoffice.users.feature_flags') }}</h3>
      <div class="flex flex-wrap gap-1.5">
        <UBadge
          v-for="flag in user.feature_flags"
          :key="flag"
          color="secondary"
          variant="subtle"
          icon="i-heroicons-flag"
        >{{ translateEnum(t, 'admin.backoffice.users.flag_', flag) }}</UBadge>
      </div>
      <p class="mt-2 text-xs text-neutral-500">{{ t('admin.backoffice.users.feature_flags_hint') }}</p>
    </section>

    <hr class="border-neutral-200 dark:border-neutral-800">

    <!--
      Workspaces used to occupy a table column, where three stacked links made
      every row three lines tall for information nobody triages by. Here they
      have room to be a complete, clickable list.
    -->
    <section>
      <h3 class="mb-2 flex items-center gap-2 text-sm font-semibold text-neutral-700 dark:text-neutral-200">
        {{ t('admin.backoffice.users.detail_workspaces') }}
        <UBadge
          color="neutral"
          variant="subtle"
          size="sm"
          class="font-mono"
        >{{ user.workspaces_count ?? 0 }}</UBadge>
      </h3>

      <div
        v-if="workspaces.length"
        class="flex flex-wrap gap-1.5"
        data-testid="user-detail-workspaces"
      >
        <NuxtLink
          v-for="workspace in workspaces"
          :key="workspace.id"
          :to="`/admin/workspaces?q=${encodeURIComponent(workspace.name)}`"
          class="inline-flex max-w-64 items-center gap-1 truncate rounded-md border border-neutral-200 px-2 py-1 text-xs text-neutral-700 transition-colors hover:border-primary-300 hover:text-primary-700 dark:border-neutral-700 dark:text-neutral-200 dark:hover:border-primary-700 dark:hover:text-primary-300"
          :title="workspace.name"
          dir="auto"
        >
          <UIcon
            name="i-heroicons-rectangle-group"
            class="size-3.5 shrink-0"
            aria-hidden="true"
          />
          <span class="truncate">{{ workspace.name }}</span>
        </NuxtLink>
        <NuxtLink
          v-if="extraWorkspaces > 0"
          :to="`/admin/workspaces?q=${encodeURIComponent(user.email || '')}`"
          class="self-center text-xs text-primary-700 underline-offset-4 hover:underline dark:text-primary-300"
        >{{ t('admin.backoffice.users.workspaces_more', { count: extraWorkspaces }) }}</NuxtLink>
      </div>
      <p
        v-else
        class="text-sm text-neutral-400"
      >
        {{ t('admin.backoffice.users.no_workspaces') }}
      </p>
    </section>

    <hr class="border-neutral-200 dark:border-neutral-800">

    <section>
      <h3 class="mb-2 text-sm font-semibold text-neutral-700 dark:text-neutral-200">
        {{ t('admin.backoffice.users.detail_activity') }}
      </h3>

      <div class="mb-4 grid grid-cols-3 rounded-lg border border-neutral-200 dark:border-neutral-800">
        <div
          v-for="stat in stats"
          :key="stat.key"
          class="p-3 text-center"
        >
          <p
            class="font-mono text-lg font-semibold text-neutral-900 dark:text-neutral-100"
            dir="ltr"
          >
            {{ stat.value }}
          </p>
          <p class="text-xs text-neutral-500">
            {{ stat.label }}
          </p>
        </div>
      </div>

      <dl class="grid grid-cols-1 gap-x-4 gap-y-2 text-sm sm:grid-cols-2">
        <div
          v-for="field in timeline"
          :key="field.key"
          class="flex items-start justify-between gap-2"
        >
          <dt class="text-neutral-500">
            {{ field.label }}
          </dt>
          <dd class="space-y-1 text-end text-neutral-800 dark:text-neutral-100">
            <span class="flex items-center gap-1.5">
              <BackofficePresenceDot
                v-if="field.presence"
                :user="user"
                test-id="user-detail-presence-dot"
              />
              <BackofficeTimeAgo
                :value="field.value"
                :empty-text="field.empty"
              />
            </span>
            <time
              v-if="field.value"
              :datetime="field.value"
              class="block text-xs tabular-nums text-neutral-500"
              dir="ltr"
            >{{ absoluteTime(field.value) }}</time>
          </dd>
        </div>
      </dl>
    </section>

    <hr class="border-neutral-200 dark:border-neutral-800">

    <UserPageActivityDetail
      :key="user.id"
      :user-id="user.id"
    />
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { translateEnum } from '~/lib/backoffice/labels.js'
import { billingSourceBadge } from '~/lib/backoffice/billing.js'
import { userRoleKey } from '~/lib/backoffice/user-directory.js'
import { formatAbsolute } from '~/lib/backoffice/time.js'
import UserWhatsappDetail from '~/components/backoffice/whatsapp/UserWhatsappDetail.vue'
import UserEmailRiskDetail from '~/components/backoffice/UserEmailRiskDetail.vue'
import UserPageActivityDetail from '~/components/backoffice/UserPageActivityDetail.vue'

const props = defineProps({
  user: { type: Object, required: true },
})

const { t, locale } = useI18n()

const planLabel = computed(() => translateEnum(t, 'admin.backoffice.users.plan_', props.user.plan_tier || 'free'))
const sourceBadge = computed(() => billingSourceBadge(t, props.user))
const twoFactorLabel = computed(() => {
  if (typeof props.user.two_factor_enabled !== 'boolean') return t('admin.backoffice.users.security_unknown')
  return t(props.user.two_factor_enabled ? 'admin.backoffice.users.two_factor_enabled' : 'admin.backoffice.users.two_factor_disabled')
})

function absoluteTime(value) {
  return formatAbsolute(value, { locale: locale.value || 'he' })
}

// The list endpoint sends a capped preview of workspace names alongside the
// full count, so the panel shows the names it has and accounts for the rest
// instead of silently under-reporting membership.
const workspaces = computed(() => (props.user.workspaces || []).filter((workspace) => workspace?.name))

const extraWorkspaces = computed(
  () => Math.max(0, (props.user.workspaces_count || 0) - workspaces.value.length),
)

const stats = computed(() => [
  {
    key: 'forms',
    label: t('admin.backoffice.users.detail_forms'),
    // Authored forms; untouched drafts the editor kept by itself are named
    // beside the number, not added into it.
    value: (props.user.auto_kept_drafts_count || 0) > 0
      ? `${formatNumber(props.user.forms_count)} (${t('admin.backoffice.users.auto_kept_drafts_suffix', { count: formatNumber(props.user.auto_kept_drafts_count) }, props.user.auto_kept_drafts_count)})`
      : formatNumber(props.user.forms_count),
  },
  { key: 'responses', label: t('admin.backoffice.users.detail_responses'), value: formatNumber(props.user.submissions_count) },
  { key: 'workspaces', label: t('admin.backoffice.users.detail_workspaces'), value: formatNumber(props.user.workspaces_count) },
])

const timeline = computed(() => [
  { key: 'created', label: t('admin.backoffice.users.detail_created'), value: props.user.created_at },
  { key: 'verified', label: t('admin.backoffice.users.detail_verified_at'), value: props.user.email_verified_at, empty: t('admin.backoffice.users.not_verified') },
  {
    key: 'last_seen',
    label: t('admin.backoffice.users.detail_last_seen'),
    value: props.user.last_seen_at,
    empty: t('admin.backoffice.users.never_seen'),
    // The only row here that describes a state as well as a moment: "created"
    // and "last form" are history, this one may still be happening.
    presence: true,
  },
  { key: 'last_form', label: t('admin.backoffice.users.detail_last_form'), value: props.user.last_form_at },
])

// Module-level: the users table renders this once per counter per row, and a
// fresh `Intl.NumberFormat` for each of those is the expensive half.
const NUMBER_FORMAT = new Intl.NumberFormat('he-IL')

function formatNumber(value) {
  return NUMBER_FORMAT.format(Number(value) || 0)
}
</script>
