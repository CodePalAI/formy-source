<template>
  <div class="users-console space-y-4">
    <!--
      Page components must render a single root ELEMENT (a leading comment also
      makes the root a fragment). nuxt.config.ts enables
      `pageTransition: { mode: 'out-in' }`, and Vue <Transition> cannot animate a
      fragment root: the leave callback never fires, so the next route never
      mounts and operators see a blank tab until they hard-refresh.
    -->
    <BackofficeListShell
      :title="t('admin.backoffice.nav.users')"
      :description="t('admin.backoffice.users.description')"
      :data="data"
      :is-loading="isLoading"
      :is-fetching="isFetching"
      :is-filtered="isFiltered"
      :show-clear-filters="false"
      compact-mobile
      :per-page="filters.per_page"
      :error="error"
      :toggleable-columns="toggleableColumns"
      :is-column-visible="isVisible"
      :hidden-count="hiddenCount"
      :density="density"
      exportable
      :is-exporting="isExporting"
      :export-progress="exportProgress"
      :auto-refresh="autoRefresh"
      @update:page="(p) => (filters.page = p)"
      @update:per-page="(size) => (filters.per_page = size)"
      @update:density="setDensity"
      @update:auto-refresh="(value) => (autoRefresh = value)"
      @toggle-column="toggle"
      @show-all-columns="showAll"
      @export="exportCsv"
      @refresh="refreshDirectory"
      @clear-filters="reset"
    >
      <template #actions>
        <ActivityAlertSettings
          :muted="alertsMuted"
          :sound-types="alertSoundTypes"
          :is-sound-enabled-raw="isSoundEnabledRaw"
          :active-sound-count="activeSoundCount"
          :is-fully-muted="isFullyMuted"
          @update:muted="setAlertsMuted"
          @toggle-sound="toggleAlertSound"
          @preview="previewAlertSound"
        />
      </template>

      <template #controls>
        <BackofficeTableControls
          :toggleable-columns="toggleableColumns"
          :is-visible="isVisible"
          :hidden-count="hiddenCount"
          :density="density"
          exportable
          :is-exporting="isExporting"
          :export-progress="exportProgress"
          @toggle-column="toggle"
          @show-all-columns="showAll"
          @update:density="setDensity"
          @export="exportCsv"
        >
          <template #presets>
            <label class="mb-3 block space-y-1 text-xs text-neutral-600 dark:text-neutral-300">
              <span>{{ t('admin.backoffice.users.column_view') }}</span>
              <USelect
                v-model="columnPreset"
                :items="columnPresetOptions"
                :aria-label="t('admin.backoffice.users.column_view')"
                class="w-full"
                data-testid="users-column-preset"
              />
            </label>
          </template>
        </BackofficeTableControls>
        <UTooltip :text="t('admin.backoffice.users.live_hint')">
          <UButton
            :color="autoRefresh ? 'primary' : 'neutral'"
            :variant="autoRefresh ? 'soft' : 'outline'"
            size="sm"
            :icon="autoRefresh ? 'i-heroicons-signal' : 'i-heroicons-pause'"
            :aria-label="t('admin.backoffice.list.auto_refresh')"
            :aria-pressed="autoRefresh"
            data-testid="backoffice-auto-refresh"
            @click="autoRefresh = !autoRefresh"
          >
            <span class="hidden xl:inline">{{ t(autoRefresh ? 'admin.backoffice.users.live_on' : 'admin.backoffice.users.live_off') }}</span>
          </UButton>
        </UTooltip>
        <UButton
          color="neutral"
          variant="outline"
          size="sm"
          icon="i-heroicons-arrow-path"
          :loading="isFetching"
          :disabled="mutationBusy"
          :aria-label="t('admin.backoffice.users.refresh_directory')"
          data-testid="backoffice-refresh"
          data-backoffice-action="refresh"
          @click="refreshDirectory"
        />
      </template>

      <template #summary>
        <UserDirectorySnapshot
          :summary="summary"
          :error="summaryError"
          :is-loading="isSummaryLoading"
          :is-fetching="isSummaryFetching"
          :filters="filters"
          @apply-view="applyView"
          @refresh="refetchSummary"
        />
      </template>

      <template #filters>
        <UserDirectoryFilters
          :filters="filters"
          :status-options="statusOptions"
          :plan-options="planOptions"
          :groups="filterGroups"
          :chips="filterChips"
          :advanced-count="advancedFilterCount"
          @change="setFilter"
          @clear="clearFilter"
          @reset="reset"
        />
      </template>

      <template #toolbar>
        <div class="flex items-center justify-between gap-2">
          <UDropdownMenu
            :items="quickViewItems"
            :content="{ align: 'start' }"
          >
            <UButton
              color="neutral"
              variant="outline"
              size="sm"
              icon="i-heroicons-bookmark-square"
              trailing-icon="i-heroicons-chevron-down"
              data-testid="users-quick-views"
            >{{ t('admin.backoffice.users.quick_views') }}</UButton>
          </UDropdownMenu>
          <USelect
            v-model="filters.sort"
            :items="sortOptions"
            :aria-label="t('admin.backoffice.list.sort_label')"
            class="w-40 min-w-0 sm:w-44"
            data-testid="users-sort"
          />
        </div>

        <div
          class="flex flex-wrap items-center gap-1.5 text-xs"
          :class="isReviewing && autoRefresh ? 'text-amber-700 dark:text-amber-300' : 'text-neutral-500'"
          data-testid="users-refresh-status"
        >
          <Icon
            :name="isReviewing || !autoRefresh ? 'i-heroicons-pause-circle' : 'i-heroicons-clock'"
            class="size-3.5"
            aria-hidden="true"
          />
          <span v-if="isReviewing && autoRefresh">{{ t('admin.backoffice.users.refresh_held') }}</span>
          <span v-else-if="!autoRefresh">{{ t('admin.backoffice.users.refresh_off') }}</span>
          <span v-else-if="isPlaceholderData">{{ t('admin.backoffice.users.results_loading') }}</span>
          <span
            v-if="data?.fetchedAt"
            class="inline-flex items-center gap-1"
            data-testid="users-table-freshness"
          >
            <span>{{ t('admin.backoffice.users.updated') }}</span>
            <BackofficeTimeAgo :value="data.fetchedAt" />
          </span>
          <span v-else-if="!isReviewing && autoRefresh">{{ t('admin.backoffice.users.live_hint') }}</span>
        </div>

        <div
          v-if="selectedCount"
          class="flex flex-wrap items-center gap-2 rounded-lg border border-primary-200 bg-primary-50 px-3 py-2 dark:border-primary-900 dark:bg-primary-950/30"
          role="region"
          :aria-label="t('admin.backoffice.users.selection_label')"
          data-testid="users-selection-bar"
        >
          <span class="text-sm font-medium text-primary-800 dark:text-primary-200">
            {{ t('admin.backoffice.users.selected_count', { count: selectedCount }, selectedCount) }}
          </span>
          <span
            v-if="selectedOffPageCount"
            class="text-xs text-primary-800 dark:text-primary-200"
            data-testid="users-selection-off-page"
          >{{ t('admin.backoffice.users.selected_off_page', { count: selectedOffPageCount }, selectedOffPageCount) }}</span>
          <div class="flex flex-wrap items-center gap-1.5">
            <UButton
              size="xs"
              color="neutral"
              variant="outline"
              icon="i-heroicons-list-bullet"
              data-testid="users-review-selection"
              :disabled="mutationBusy || isPlaceholderData"
              @click="confirmBulkVerification"
            >{{ t('admin.backoffice.users.review_selection') }}</UButton>
            <UButton
              size="xs"
              color="neutral"
              variant="outline"
              icon="i-heroicons-clipboard-document"
              data-testid="users-bulk-copy"
              :disabled="mutationBusy"
              @click="copySelectedEmails"
            >
              {{ t('admin.backoffice.users.bulk_copy_emails') }}
            </UButton>
            <UButton
              size="xs"
              color="neutral"
              variant="outline"
              icon="i-heroicons-arrow-down-tray"
              data-testid="users-bulk-export"
              :disabled="mutationBusy"
              @click="exportSelected"
            >
              {{ t('admin.backoffice.users.bulk_export') }}
            </UButton>
            <UButton
              v-if="selectedUnverified.length"
              size="xs"
              color="primary"
              variant="soft"
              icon="i-heroicons-envelope-open"
              :loading="isBulkVerifying"
              :disabled="mutationBusy || isPlaceholderData"
              data-testid="users-bulk-verify"
              @click="confirmBulkVerification"
            >
              {{ t('admin.backoffice.users.bulk_verify', { count: selectedUnverified.length }, selectedUnverified.length) }}
            </UButton>
          </div>
          <span
            v-if="isBulkVerifying"
            class="text-xs text-primary-800 dark:text-primary-200"
            role="status"
            data-testid="users-bulk-progress"
          >{{ t('admin.backoffice.users.bulk_verify_progress', bulkProgress) }}</span>
          <UButton
            class="ms-auto"
            size="xs"
            color="neutral"
            variant="ghost"
            icon="i-heroicons-x-mark"
            data-testid="users-selection-clear"
            :disabled="mutationBusy"
            @click="clearSelection"
          >
            {{ t('admin.backoffice.users.clear_selection') }}
          </UButton>
        </div>
        <UserDirectoryBulkResult
          :result="bulkResult"
          :busy="mutationBusy"
          @dismiss="bulkResult = null"
          @retry="confirmBulkVerification"
        />
      </template>

      <template #table="{ rows }">
        <UTable
          :data="rows"
          v-model:column-visibility="columnVisibility"
          :columns="tableColumns"
          :ui="{ th: 'px-2 sm:px-3', td: 'px-2 sm:px-3' }"
          :inert="isPlaceholderData || undefined"
          :get-row-id="(row) => String(row.id)"
        >
          <template #select-header>
            <UCheckbox
              :model-value="headerSelectionState(currentRows)"
              :aria-label="t('admin.backoffice.users.select_all_rows')"
              data-testid="users-select-all"
              :disabled="mutationBusy"
              @update:model-value="togglePageSelection(currentRows)"
            />
          </template>
          <template #select-cell="{ row }">
            <UCheckbox
              :model-value="isSelected(row.original.id)"
              :aria-label="t('admin.backoffice.users.select_row', { name: rowName(row.original) })"
              data-testid="users-select-row"
              :disabled="mutationBusy"
              @update:model-value="toggleSelection(row.original.id)"
            />
          </template>
          <template #name-cell="{ row }">
            <div class="w-40 min-w-0 sm:w-auto">
              <div class="flex items-center gap-1.5">
                <button
                  type="button"
                  class="max-w-full truncate rounded text-start font-semibold underline-offset-4 hover:text-primary-700 hover:underline focus-visible:outline-2 focus-visible:outline-primary-500 sm:max-w-64 dark:hover:text-primary-300"
                  :class="row.original.name ? '' : 'text-neutral-400 italic'"
                  dir="auto"
                  :title="rowName(row.original)"
                  :aria-label="t('admin.backoffice.users.inspect_user', { name: rowName(row.original) })"
                  data-testid="users-open-user"
                  @click="openDetail(row.original, 'overview', $event)"
                >{{ row.original.name || t('admin.backoffice.users.no_name') }}</button>
                <UBadge
                  v-if="row.original.admin"
                  color="primary"
                  variant="subtle"
                  size="sm"
                >
                  {{ t('admin.backoffice.users.badge_admin') }}
                </UBadge>
                <UBadge
                  v-else-if="row.original.moderator"
                  color="info"
                  variant="subtle"
                  size="sm"
                >
                  {{ t('admin.backoffice.users.badge_moderator') }}
                </UBadge>
              </div>
              <!--
                Email and id share a line under the name. They used to be a
                column each, which pushed everything an operator actually scans
                past the fold on anything narrower than a desktop monitor.
              -->
              <div class="flex items-baseline gap-1.5">
                <NuxtLink
                  :to="`/admin/lookup?identifier=${encodeURIComponent(row.original.email || '')}`"
                  class="block min-w-0 max-w-[46vw] truncate text-xs text-primary-600 dark:text-primary-400 hover:underline md:max-w-72"
                  dir="ltr"
                  :title="row.original.email"
                >
                  {{ row.original.email }}
                </NuxtLink>
                <span
                  class="shrink-0 font-mono text-[11px] text-neutral-400"
                  dir="ltr"
                  :title="t('admin.backoffice.users.user_id', { id: row.original.id })"
                >#{{ row.original.id }}</span>
              </div>
              <!--
                The phone column folds away below 768px; the number then rides
                under the email so it is still one tap from a call or a copy.
              -->
              <BackofficeUserPhone
                v-if="!columnVisibility.phone"
                :user="row.original"
                text-class="text-xs"
                data-testid="users-row-phone-inline"
              />
              <UserAccountBadges
                v-if="!columnVisibility.account"
                class="mt-1"
                :user="row.original"
                compact
              />
              <PartnerBadge
                v-if="row.original.partners?.length"
                class="mt-1"
                :connections="row.original.partners"
              />
            </div>
          </template>
          <template #phone-cell="{ row }">
            <BackofficeUserPhone
              :user="row.original"
              empty="dash"
              text-class="text-xs"
            />
          </template>
          <template #role-cell="{ row }">
            <span class="text-xs text-neutral-700 dark:text-neutral-200">
              {{ t(`admin.backoffice.users.role_${userRoleKey(row.original)}`) }}
            </span>
          </template>
          <template #two_factor_enabled-cell="{ row }">
            <span
              class="inline-flex items-center gap-1.5 text-xs"
              :class="row.original.two_factor_enabled === true ? 'text-emerald-700 dark:text-emerald-300' : 'text-neutral-600 dark:text-neutral-300'"
            >
              <Icon
                :name="row.original.two_factor_enabled === true ? 'i-heroicons-shield-check' : 'i-heroicons-shield-exclamation'"
                class="size-4"
                aria-hidden="true"
              />
              {{ twoFactorLabel(row.original) }}
            </span>
          </template>
          <template #account-cell="{ row }">
            <div class="space-y-1">
              <UserAccountBadges :user="row.original" />
              <PartnerBadge :connections="row.original.partners" />
            </div>
          </template>
          <template #email_verified_at-cell="{ row }">
            <BackofficeTimeAgo
              v-if="row.original.email_verified_at"
              :value="row.original.email_verified_at"
              class="text-xs text-neutral-500"
            />
            <span
              v-else
              class="text-xs text-amber-700 dark:text-amber-400"
            >
              {{ t('admin.backoffice.users.not_verified') }}
            </span>
          </template>
          <!--
            Counters are the way into the detail panel: the number an operator
            is looking at is the thing they want to see behind. The dotted
            underline is the affordance — a bare number in a ghost button reads
            as static text until the pointer happens to land on it, which is a
            feature nobody discovers.
          -->
          <!--
            `forms_count` is the forms this person made their own. Drafts the
            editor kept by itself from an opened template, untouched since,
            are named beside it; the panel behind the number lists both.
          -->
          <template #forms_count-cell="{ row }">
            <span class="inline-flex items-center gap-1">
              <UButton
                v-if="listedFormsCount(row.original) > 0"
                color="neutral"
                variant="ghost"
                size="xs"
                class="font-mono underline decoration-dotted decoration-neutral-400 underline-offset-4 hover:text-primary-600 dark:hover:text-primary-300 hover:decoration-primary-500 dark:decoration-neutral-500"
                :title="t('admin.backoffice.users.open_forms_hint')"
                :aria-label="t('admin.backoffice.users.open_forms_count', { count: listedFormsCount(row.original), name: rowName(row.original) }, listedFormsCount(row.original))"
                data-testid="users-forms-count"
                @click="openDetail(row.original, 'forms', $event)"
              >
                {{ formatNumber(row.original.forms_count || 0) }}
              </UButton>
              <span
                v-else
                class="inline-block px-2 py-1 font-mono text-xs text-neutral-400"
                dir="ltr"
              >0</span>
              <span
                v-if="(row.original.auto_kept_drafts_count || 0) > 0"
                class="whitespace-nowrap text-xs text-neutral-500 dark:text-neutral-400"
                :title="t('admin.backoffice.users.auto_kept_drafts_hint')"
                data-testid="users-auto-kept-drafts"
              >{{ t('admin.backoffice.users.auto_kept_drafts_suffix', { count: formatNumber(row.original.auto_kept_drafts_count) }, row.original.auto_kept_drafts_count) }}</span>
            </span>
          </template>
          <template #submissions_count-cell="{ row }">
            <span
              class="font-mono text-xs"
              :class="(row.original.submissions_count || 0) > 0 ? 'text-neutral-700 dark:text-neutral-200' : 'text-neutral-400'"
              dir="ltr"
            >{{ formatNumber(row.original.submissions_count) }}</span>
          </template>
          <template #workspaces_count-cell="{ row }">
            <UButton
              v-if="(row.original.workspaces_count || 0) > 0"
              color="neutral"
              variant="ghost"
              size="xs"
              class="font-mono underline decoration-dotted decoration-neutral-400 underline-offset-4 hover:text-primary-600 dark:hover:text-primary-300 hover:decoration-primary-500 dark:decoration-neutral-500"
              :title="t('admin.backoffice.users.open_workspaces_hint')"
              :aria-label="t('admin.backoffice.users.open_workspaces_count', { count: row.original.workspaces_count, name: rowName(row.original) }, row.original.workspaces_count)"
              data-testid="users-workspaces-count"
              @click="openDetail(row.original, 'overview', $event)"
            >
              {{ formatNumber(row.original.workspaces_count) }}
            </UButton>
            <span
              v-else
              class="inline-block px-2 py-1 text-xs text-neutral-400"
            >{{ t('admin.backoffice.users.no_workspaces') }}</span>
          </template>
          <template #last_seen_at-cell="{ row }">
            <!--
              The dot answers "are they here now", the timestamp answers "when
              were they last here". The text used to turn emerald off
              `is_active`, which means *seen in the last 30 days* — a second
              green saying something entirely different from this one. It goes
              neutral; the dot carries the state.
            -->
            <div class="flex min-w-0 flex-col gap-0.5">
              <div class="flex items-center gap-1.5">
                <BackofficePresenceDot
                  :user="row.original"
                  test-id="users-presence-dot"
                />
                <BackofficeTimeAgo
                  :value="row.original.last_seen_at"
                  :empty-text="t('admin.backoffice.users.never_seen')"
                  class="text-xs text-neutral-500"
                />
              </div>
              <!-- Which page they have open right now, from the page heartbeat. -->
              <BackofficeCurrentPage
                :user="row.original"
                test-id="users-current-page"
              />
            </div>
          </template>
          <template #created_at-cell="{ row }">
            <BackofficeTimeAgo
              :value="row.original.created_at"
              class="text-xs text-neutral-500"
            />
          </template>
          <template #last_form_at-cell="{ row }">
            <BackofficeTimeAgo
              :value="row.original.last_form_at"
              class="text-xs text-neutral-500"
            />
          </template>
          <template #email_engagement-cell="{ row }">
            <!--
              Two numbers, never merged into a rate. An open rate implies a
              denominator an operator can act on, and opens are not that: Apple
              Mail fetches images for people who never looked, so the figure is
              inflated by an unknown amount. Shown as "sent, of which opened",
              with the caveat in the tooltip.
            -->
            <UButton
              v-if="(row.original.email_engagement?.sent || 0) > 0"
              color="neutral"
              variant="ghost"
              size="xs"
              class="gap-1 font-mono underline decoration-dotted decoration-neutral-400 underline-offset-4 hover:text-primary-600 dark:hover:text-primary-300 hover:decoration-primary-500 dark:decoration-neutral-500"
              :title="t('admin.backoffice.users.emails_summary_hint', {
                sent: row.original.email_engagement.sent,
                opened: row.original.email_engagement.opened,
              })"
              :aria-label="t('admin.backoffice.users.open_emails_count', {
                count: row.original.email_engagement.sent,
                name: rowName(row.original),
              }, row.original.email_engagement.sent)"
              data-testid="users-email-engagement"
              @click="openDetail(row.original, 'email', $event)"
            >
              <span dir="ltr">{{ formatNumber(row.original.email_engagement.sent) }}</span>
              <span
                v-if="(row.original.email_engagement.opened || 0) > 0"
                class="flex items-center gap-0.5 text-xs font-normal text-neutral-400"
                dir="ltr"
              >
                <UIcon
                  name="i-heroicons-envelope-open"
                  class="size-3"
                />
                {{ formatNumber(row.original.email_engagement.opened) }}
              </span>
            </UButton>
            <span
              v-else
              class="text-xs text-neutral-400"
              :title="t('admin.backoffice.users.emails_none')"
            >—</span>
          </template>
          <template #channel-cell="{ row }">
            <UserAttributionCell
              class="max-w-44"
              :user="row.original"
            />
          </template>
          <template #landing-cell="{ row }">
            <a
              v-if="landingHref(row.original)"
              :href="landingHref(row.original)"
              target="_blank"
              rel="noopener noreferrer"
              class="block max-w-40 truncate text-xs text-primary-600 dark:text-primary-400 hover:underline"
              dir="ltr"
              :title="row.original.acquisition?.landing_page || ''"
            >
              {{ row.original.acquisition?.landing_page }}
            </a>
            <span
              v-else
              class="block max-w-40 truncate text-xs text-neutral-500"
              dir="ltr"
              :title="row.original.acquisition?.landing_page || ''"
            >
              {{ row.original.acquisition?.landing_page || '—' }}
            </span>
          </template>
          <template #campaign-cell="{ row }">
            <NuxtLink
              v-if="attributionRoute('campaign', row.original.acquisition?.campaign)"
              :to="attributionRoute('campaign', row.original.acquisition.campaign)"
              class="block max-w-40 truncate text-xs text-primary-600 dark:text-primary-400 hover:underline"
              dir="auto"
              :title="t('admin.backoffice.users.attribution_filter_hint', { value: row.original.acquisition.campaign })"
            >
              {{ row.original.acquisition.campaign }}
            </NuxtLink>
            <span
              v-else
              class="text-xs text-neutral-400"
            >—</span>
          </template>
          <template #source-cell="{ row }">
            <div class="flex min-w-0 flex-col text-xs">
              <span
                class="truncate text-neutral-700 dark:text-neutral-200"
                dir="ltr"
              >{{ row.original.acquisition?.source || '—' }}</span>
              <span
                v-if="row.original.acquisition?.medium"
                class="truncate text-[11px] text-neutral-400"
                dir="ltr"
              >{{ row.original.acquisition.medium }}</span>
            </div>
          </template>
          <template #signup_source-cell="{ row }">
            <span class="block max-w-40 truncate text-xs text-neutral-500">
              {{ signupSourceLabel(translateEnum, t, row.original.signup_source) || '—' }}
            </span>
          </template>
          <template #actions-cell="{ row }">
            <div class="flex items-center gap-1">
              <UButton
                icon="i-heroicons-eye"
                class="size-10 justify-center sm:size-auto"
                size="xs"
                color="neutral"
                variant="ghost"
                :aria-label="t('admin.backoffice.users.view_details')"
                data-testid="users-open-detail"
                @click="openDetail(row.original, 'overview', $event)"
              />
              <ImpersonateUser
                v-if="!row.original.admin && !row.original.moderator"
                :user="row.original"
                compact
                confirm
                :confirm-message="t('admin.backoffice.lookup.confirm_impersonate', {
                  name: row.original.name || row.original.email,
                })"
                data-testid="users-impersonate"
              />
              <UDropdownMenu
                :items="rowMenu(row.original)"
                :content="{ align: 'end' }"
              >
                <UButton
                  icon="i-heroicons-ellipsis-horizontal"
                  class="size-10 justify-center sm:size-auto"
                  size="xs"
                  color="neutral"
                  variant="ghost"
                  :aria-label="t('admin.backoffice.users.row_actions', { name: row.original.name || row.original.email })"
                  data-testid="users-row-menu"
                />
              </UDropdownMenu>
            </div>
          </template>
        </UTable>
      </template>
    </BackofficeListShell>

    <!--
      Toasts are visual-only for a screen reader that is not tracking focus, so
      the outcome of the one write on this page is also announced here.
    -->
    <p
      class="sr-only"
      role="status"
      aria-live="polite"
      data-testid="users-verify-status"
    >
      {{ verifyAnnouncement }}
    </p>

    <!--
      Sounds are the primary channel for the live alerts and are useless to a
      screen reader (and to anyone who muted them), so every alert is mirrored
      here as text.
    -->
    <p
      class="sr-only"
      role="status"
      aria-live="polite"
      data-testid="users-activity-status"
    >
      {{ activityAnnouncement }}
    </p>

    <UserEmailSendModal
      v-model:open="isEmailOpen"
      :user="emailUser"
      :options="emailOptions"
      :is-loading="isLoadingEmailOptions"
      :load-error="emailOptionsError"
      @reload="refetchEmailOptions"
      @sent="refetchEmailOptions"
    />

    <UserVerificationReviewModal
      v-model:open="isVerificationReviewOpen"
      :users="reviewTargets"
      :current-ids="currentRows.map(user => user.id)"
      :retry="isRetryReview"
      :busy="mutationBusy"
      @remove="removeReviewTarget"
      @confirm="submitReviewedVerification"
    />

    <UserDetailModal
      v-model:open="isDetailOpen"
      :user="inspectedUser"
      :is-loading="isUserLoading"
      :is-refreshing="isUserFetching"
      :error="userError"
      :is-verifying="verifyingUserId !== null && verifyingUserId === selectedUser?.id"
      :initial-tab="detailTab"
      :open-request="detailOpenRequest"
      :updated-at="freshUser?.id === selectedUser?.id ? freshUser?.fetchedAt : null"
      :position="detailIndex + 1"
      :count="currentRows.length"
      :busy="mutationBusy"
      @navigate="moveDetail"
      @refresh="refetchUser"
      @after:leave="restoreDetailFocus"
      @verify="confirmEmailVerification"
      @copy-email="copyEmail"
      @send-email="openEmailFromDetail"
    />
  </div>
</template>

<script setup>
import '~/css/user-directory.css'
import { translateEnum } from '~/lib/backoffice/labels.js'
import { billingSourceLabel, trialOutcomeLabel } from '~/lib/backoffice/billing.js'
import { computed, nextTick, onMounted, ref, shallowRef, watch } from 'vue'
import { useWindowSize } from '@vueuse/core'
import { useQueryClient } from '@tanstack/vue-query'
import { backofficeApi } from '~/api/backoffice'
import { useBackofficeUsers, useBackofficeUsersSummary, useBackofficeUser, useBackofficeUserEmailOptions } from '~/composables/query/useBackoffice.js'
import { withSortableHeaders } from '~/lib/backoffice/columns.js'
import { downloadCsv, exportTimestamp, toCsv } from '~/composables/useBackofficeExport.js'
import { sanitizeExternalUrl } from '~/lib/utils.js'
import { ACQUISITION_CHANNELS, ATTRIBUTION_NONE, attributionRoute } from '~/lib/backoffice/attribution.js'
import { SIGNUP_SOURCE_KEYS, signupSourceLabel } from '~/lib/signup-sources.js'
import UserDetailModal from '~/components/backoffice/UserDetailModal.vue'
import UserEmailSendModal from '~/components/backoffice/UserEmailSendModal.vue'
import UserAttributionCell from '~/components/backoffice/UserAttributionCell.vue'
import ActivityAlertSettings from '~/components/backoffice/ActivityAlertSettings.vue'
import UserDirectorySnapshot from '~/components/backoffice/UserDirectorySnapshot.vue'
import UserDirectoryFilters from '~/components/backoffice/UserDirectoryFilters.vue'
import UserDirectoryBulkResult from '~/components/backoffice/UserDirectoryBulkResult.vue'
import UserAccountBadges from '~/components/backoffice/UserAccountBadges.vue'
import PartnerBadge from '~/components/backoffice/PartnerBadge.vue'
import BackofficeUserPhone from '~/components/backoffice/BackofficeUserPhone.vue'
import { userPhone } from '~/lib/backoffice/phone.js'
import UserVerificationReviewModal from '~/components/backoffice/UserVerificationReviewModal.vue'
import { useBackofficeActivityAlerts, ALERT_SOUND_TYPES } from '~/composables/useBackofficeActivityAlerts.js'
import { useBackofficeActivityFeed, PULSE_INTERVAL_MS } from '~/composables/useBackofficeActivityFeed.js'
import { activityBatchDescription } from '~/lib/backoffice/activity-events.js'
import {
  USER_DIRECTORY_DEFAULTS,
  USER_ATTRIBUTION_KEYS,
  USER_COLUMN_PRESETS,
  activeUserFilterKeys,
  matchesUserView,
  readUserVerification,
  verificationExclusion,
  userOperationError,
  userRoleKey,
} from '~/lib/backoffice/user-directory.js'

definePageMeta({
  middleware: 'admin',
  layout: 'dashboard',
  adminUsersWorkbench: true,
})

const { t } = useI18n()
const queryClient = useQueryClient()

const defaultFilters = USER_DIRECTORY_DEFAULTS
const { filters, params, reset } = useBackofficeFilters(defaultFilters, {
  controlKeys: ['page', 'per_page', 'sort'],
  debounceKeys: ['q', ...USER_ATTRIBUTION_KEYS],
})
const activeFilterKeys = computed(() => activeUserFilterKeys(filters))
const isFiltered = computed(() => activeFilterKeys.value.length > 0)

const selectedRows = ref(new Map())
const selectedUser = ref(null)
const isDetailOpen = ref(false)
const detailTab = ref('overview')
const detailOpenRequest = ref(0)
const detailTrigger = shallowRef(null)
const isEmailOpen = ref(false)
const emailUser = ref(null)
const verifyingUserId = ref(null)
const isBulkVerifying = ref(false)
const bulkResult = ref(null)
const bulkProgress = ref({ done: 0, total: 0 })
const isVerificationReviewOpen = ref(false)
const reviewTargets = ref([])
const isRetryReview = ref(false)
const mutationBusy = computed(() => verifyingUserId.value !== null || isBulkVerifying.value)
const isReviewing = computed(() => selectedRows.value.size > 0 || isDetailOpen.value || isEmailOpen.value || isVerificationReviewOpen.value || mutationBusy.value)

/**
 * The server trims `q` anyway, so `dana ` and `dana` are the same search — but
 * they are different cache keys, which means trailing whitespace (very common
 * when pasting an address out of a ticket) costs a second round-trip and a
 * second cache entry for an identical result. Normalise before the query sees
 * it; `filters.q` stays untouched so the operator's input is never rewritten
 * under their cursor.
 */
const queryParams = computed(() => {
  const next = { ...params.value }
  for (const key of ['q', ...USER_ATTRIBUTION_KEYS]) {
    if (typeof next[key] === 'string') next[key] = next[key].trim()
  }
  return next
})

// Declared before the query: the interval is read as the query is created.
//
// On by default. This console is watched live — an operator sits on it to see
// sign-ups and responses land — so the useful default is "keep itself current",
// and the toggle is right there for the rare read-only audit that wants a
// frozen table.
const autoRefresh = ref(true)

const { data, isLoading, isFetching, isPlaceholderData, error, refetch } = useBackofficeUsers(queryParams, {
  refetchInterval: computed(() => (autoRefresh.value && !isReviewing.value ? PULSE_INTERVAL_MS : false)),
  refetchIntervalInBackground: false,
  refetchOnWindowFocus: computed(() => autoRefresh.value && !isReviewing.value),
  refetchOnReconnect: computed(() => autoRefresh.value && !isReviewing.value),
})

const {
  data: summary,
  isLoading: isSummaryLoading,
  isFetching: isSummaryFetching,
  error: summaryError,
  refetch: refetchSummary,
} = useBackofficeUsersSummary({
  refetchInterval: computed(() => autoRefresh.value ? PULSE_INTERVAL_MS : false),
  refetchIntervalInBackground: false,
  refetchOnWindowFocus: autoRefresh,
  refetchOnReconnect: autoRefresh,
})

const {
  data: freshUser,
  isLoading: isUserLoading,
  isFetching: isUserFetching,
  error: userError,
  refetch: refetchUser,
} = useBackofficeUser(computed(() => isDetailOpen.value ? selectedUser.value?.id : null))

const inspectedUser = computed(() => freshUser.value?.id === selectedUser.value?.id ? freshUser.value : selectedUser.value)

function refreshDirectory() {
  return Promise.all([refetch(), refetchSummary()])
}

watch([autoRefresh, isReviewing], ([live, reviewing], [wasLive, wasReviewing]) => {
  if (!live || reviewing) {
    if (data.value && !isPlaceholderData.value) {
      queryClient.cancelQueries({ queryKey: ['backoffice', 'users'] })
    }
  } else if (!wasLive || wasReviewing) {
    refetch({ cancelRefetch: false })
  }
}, { flush: 'sync' })

/**
 * Live activity alerts.
 *
 * The table refresh keeps the numbers current, but an operator watching this
 * console wants to be *told* when something happens rather than to spot a row
 * that moved. The events come from `/admin/activity-pulse` rather than from a
 * diff of the rows on screen, because the list is filtered, sorted and
 * paginated: a sign-up that lands on page 3, or a response to a form owned by
 * somebody the current filter excludes, would otherwise pass in silence.
 *
 * Polling is tied to the same auto-refresh switch and cadence as the table, so
 * "auto refresh off" means one quiet page, not a silent table that still pings.
 */
const {
  muted: alertsMuted,
  load: loadAlertPrefs,
  isSoundEnabledRaw,
  setMuted: setAlertsMuted,
  toggleSound: toggleAlertSound,
  play: playAlertSound,
  activeSoundCount,
  isFullyMuted,
} = useBackofficeActivityAlerts()

const alertSoundTypes = ALERT_SOUND_TYPES

// Mirrors the alert toasts into a live region for screen readers, which is
// also the only channel left when every sound is muted.
const activityAnnouncement = ref('')

/**
 * Toast styling per event, and the order a mixed batch is announced in: people
 * first, then what they built, then the responses that follow.
 *
 * `submission_received` is deliberately absent from the sound preferences —
 * responses are by far the highest-volume event, so they are toast-only and
 * there is nothing to mute.
 */
const ACTIVITY_TOASTS = {
  user_registered: { icon: 'i-heroicons-user-plus', color: 'success' },
  form_created: { icon: 'i-heroicons-document-plus', color: 'primary' },
  email_verified: { icon: 'i-heroicons-envelope-open', color: 'info' },
  submission_received: { icon: 'i-heroicons-inbox-arrow-down', color: 'neutral' },
}

const ACTIVITY_ORDER = ['user_registered', 'form_created', 'email_verified', 'submission_received']

/**
 * One toast (and at most one cue) per event type per cycle.
 *
 * A campaign landing can produce a dozen sign-ups inside a single 30s window;
 * twelve stacked toasts and twelve overlapping chimes is how an operator learns
 * to turn the feature off, so a batch collapses into "3 new sign-ups" — while
 * still naming the forms and accounts involved, which is what the operator acts
 * on. See `lib/backoffice/activity-events.js`.
 */
function handleActivityEvents(events) {
  const grouped = new Map()

  for (const event of events) {
    if (!ACTIVITY_TOASTS[event?.type]) continue
    if (!grouped.has(event.type)) grouped.set(event.type, [])
    grouped.get(event.type).push(event)
  }

  if (!grouped.size) return

  const announced = []

  for (const type of ACTIVITY_ORDER) {
    const batch = grouped.get(type)
    if (!batch?.length) continue

    const title = t(`admin.backoffice.alerts.event_${type}`)
    const description = activityBatchDescription(t, batch)

    useToast().add({
      icon: ACTIVITY_TOASTS[type].icon,
      color: ACTIVITY_TOASTS[type].color,
      title,
      description,
      duration: 8000,
      closeIcon: 'i-heroicons-x-mark-20-solid',
    })

    announced.push(`${title}: ${description}`)
    playAlertSound(type)
  }

  activityAnnouncement.value = announced.join(' · ')

  // The pulse knows about rows the table has not asked for yet — pull them in
  // now so the toast and the table agree instead of disagreeing until the next
  // tick of the table's own timer.
  if (!isReviewing.value) refetch()
  refetchSummary()
}

function previewAlertSound(type) {
  playAlertSound(type)
}

useBackofficeActivityFeed(autoRefresh, { onEvents: handleActivityEvents })

// Mirrors the toast into a live region — see the markup above.
const verifyAnnouncement = ref('')

/**
 * The rows currently painted. `BackofficeListShell` hands them to the table
 * slot, but the header checkbox and the bulk actions need them too, so they are
 * read straight off the query payload rather than threaded back up through the
 * slot.
 */
const currentRows = computed(() => data.value?.data || [])
const detailIndex = computed(() => currentRows.value.findIndex((user) => user.id === selectedUser.value?.id))
const selectedOffPageCount = computed(() => [...selectedRows.value.keys()]
  .filter((id) => !currentRows.value.some((user) => user.id === id)).length)

watch(currentRows, (rows) => {
  if (isPlaceholderData?.value) return
  for (const user of rows) {
    if (selectedRows.value.has(user.id)) selectedRows.value.set(user.id, { ...user })
  }
})

/**
 * Splice a server-returned user into every cached page of the list.
 *
 * The row objects handed to the table come straight out of the query cache, so
 * the previous implementation assigned onto `row.original` and mutated that
 * cache in place — invisible to Vue until the refetch landed, and wrong if the
 * request had failed. Replacing the row immutably makes the new state paint at
 * once, and keeps it correct even if the operator pages away and back before
 * the reconciling refetch returns.
 */
function patchUserRow(updated) {
  if (!updated?.id) return

  queryClient.setQueriesData({ queryKey: ['backoffice', 'users'] }, (cached) => {
    if (!Array.isArray(cached?.data)) return cached

    let touched = false
    const rows = cached.data.map((row) => {
      if (row?.id !== updated.id) return row
      touched = true
      return { ...row, ...updated }
    })

    return touched ? { ...cached, data: rows } : cached
  })

  // The selection holds its own copies of the rows (they have to survive
  // paging), so a stale one there would offer to verify an account that was
  // just verified.
  if (selectedRows.value.has(updated.id)) {
    selectedRows.value.set(updated.id, { ...selectedRows.value.get(updated.id), ...updated })
  }

  if (selectedUser.value?.id === updated.id) {
    selectedUser.value = { ...selectedUser.value, ...updated }
  }

  // The answer is the list projection, which leaves out the WhatsApp
  // standing only the detail read carries; keep the panel's copy of it.
  queryClient.setQueryData(['backoffice', 'user', updated.id], (cached) => cached
    ? { ...cached, ...updated, whatsapp: updated.whatsapp ?? cached.whatsapp }
    : undefined)
}

function confirmEmailVerification(user) {
  // Already verified, or another verification is in flight — including a bulk
  // run, which writes the same rows: a second confirm dialog stacked on the
  // first is how double-submits happen.
  if (mutationBusy.value || user.email_verified_at || user.is_blocked) return

  useAlert().confirm(
    t('admin.backoffice.users.verify_email_confirm', { email: user.email }),
    () => verifyUserEmail(user),
    null,
    10000,
    {
      title: t('admin.backoffice.users.verify_email_title'),
      successLabel: t('admin.backoffice.users.verify_email_confirm_action'),
    },
  )
}

function verifyUserEmail(user) {
  if (mutationBusy.value || user.is_blocked || user.email_verified_at) return

  verifyingUserId.value = user.id
  verifyAnnouncement.value = t('admin.backoffice.users.verify_email_pending', { email: user.email })

  backofficeApi.verifyUserEmail(user.id, user.email)
    .then((response) => reconcileVerification(response, user))
    .then(({ changed }) => {
      const message = !changed
        ? t('admin.backoffice.users.verify_email_already', { email: user.email })
        : t('admin.backoffice.users.verify_email_success_for', { email: user.email })

      verifyAnnouncement.value = message
      if (!changed) useAlert().warning(message)
      else useAlert().success(message)

      // Reconcile totals and filter membership (a verified user drops out of
      // the "unverified" segment) without flashing the table — the patched row
      // is already correct, so this only settles the surrounding numbers.
      refreshDirectory()
    })
    .catch((error) => {
      const message = userOperationError(error, t('admin.backoffice.users.verify_email_error'))
      patchChangedEmailRow(error, user)

      // Nothing was verified, so there is nothing to roll back: the row still
      // shows "unverified", which is the truth.
      verifyAnnouncement.value = message
      useAlert().error(message)
    })
    .finally(() => {
      verifyingUserId.value = null
    })
}

// A 409 means the account's email changed before it could be verified; the
// server sends the refreshed row so the console shows the new address.
function patchChangedEmailRow(error, user) {
  const status = error?.status ?? error?.response?.status
  const updated = (error?.data || error?.response?._data)?.user
  if (status === 409 && updated?.id === user.id) patchUserRow(updated)
}

function reconcileVerification(response, user) {
  const result = readUserVerification(response, user)
  return Promise.all([
    queryClient.cancelQueries({ queryKey: ['backoffice', 'users'] }),
    queryClient.cancelQueries({ queryKey: ['backoffice', 'user', user.id], exact: true }),
  ]).then(() => {
    patchUserRow(result.updated)
    return result
  })
}

function copyText(value, successKey, errorKey) {
  if (!value || !import.meta.client || !navigator.clipboard) {
    useAlert().error(t(errorKey))
    return Promise.resolve(false)
  }
  return navigator.clipboard.writeText(value)
    .then(() => {
      useAlert().success(successKey)
      return true
    })
    .catch(() => {
      useAlert().error(t(errorKey))
      return false
    })
}

function copyEmail(user) {
  return copyText(user?.email, t('admin.backoffice.users.copy_email_done'), 'admin.backoffice.users.copy_email_error')
}

function copyViewLink() {
  const url = new URL(window.location.href)
  for (const [key, value] of Object.entries(filters)) {
    if (value === defaultFilters[key] || value === '') url.searchParams.delete(key)
    else url.searchParams.set(key, String(value).trim())
  }
  return copyText(url.toString(), t('admin.backoffice.users.copy_view_done'), 'admin.backoffice.users.copy_view_error')
}

/* ------------------------------------------------------------------ *
 * Bulk selection
 *
 * Selection retains account snapshots as well as ids across pages — an
 * operator can tick four people on page one, jump to page three for a fifth,
 * and still act on all five.
 *
 * One structure, not an id set plus a row cache: "copy the emails" and "export
 * what I ticked" need the rows themselves (which can page out from under us),
 * and two containers that can disagree is a selection counter that promises
 * five addresses and hands over four.
 * ------------------------------------------------------------------ */

const selectedCount = computed(() => selectedRows.value.size)

const selectedUnverified = computed(
  () => [...selectedRows.value.values()].filter((user) => !verificationExclusion(user)),
)

function isSelected(id) {
  return selectedRows.value.has(id)
}

function toggleSelection(id) {
  if (mutationBusy.value || isPlaceholderData?.value) return
  if (selectedRows.value.delete(id)) return

  const row = currentRows.value.find((entry) => entry.id === id)
  // Nothing to retain means nothing to act on later, so an unresolvable row is
  // not selectable rather than selectable-but-inert.
  if (row) selectedRows.value.set(id, row)
}

/**
 * Tri-state, mirroring what the operator sees: all of this page ticked, none of
 * it, or a mix. `indeterminate` is what stops the header checkbox from claiming
 * "nothing is selected" while four rows are.
 */
function headerSelectionState(rows) {
  const list = rows || []
  if (!list.length) return false

  const selected = list.filter((row) => selectedRows.value.has(row.id)).length
  if (selected === 0) return false
  if (selected === list.length) return true
  return 'indeterminate'
}

function togglePageSelection(rows) {
  if (mutationBusy.value || isPlaceholderData?.value) return
  const list = rows || []
  const allSelected = list.length > 0 && list.every((row) => selectedRows.value.has(row.id))

  for (const row of list) {
    if (allSelected) selectedRows.value.delete(row.id)
    else selectedRows.value.set(row.id, row)
  }
}

function clearSelection() {
  if (mutationBusy.value) return
  selectedRows.value.clear()
}

function copySelectedEmails() {
  const emails = [...selectedRows.value.values()].map((user) => user.email).filter(Boolean)
  if (!emails.length) return

  return copyText(
    emails.join(', '),
    t('admin.backoffice.users.bulk_copy_done', { count: emails.length }, emails.length),
    'admin.backoffice.users.copy_email_error',
  )
}

/**
 * The selection is already in memory, so this writes the file directly instead
 * of re-walking the endpoint the way the full export has to.
 */
function exportSelected() {
  const rows = [...selectedRows.value.values()]
  if (!rows.length) return

  downloadCsv(toCsv(exportColumns(), rows), `formy-users-selection-${exportTimestamp()}.csv`)
  useAlert().success(t('admin.backoffice.table.export_done', { count: rows.length }))
}

function confirmBulkVerification(retryTargets) {
  const retry = Array.isArray(retryTargets)
  const targets = retry ? retryTargets : [...selectedRows.value.values()]
  if (!targets.length || mutationBusy.value) return

  reviewTargets.value = targets.map((user) => ({ ...user }))
  isRetryReview.value = retry
  isVerificationReviewOpen.value = true
}

function removeReviewTarget(id) {
  if (mutationBusy.value) return
  reviewTargets.value = reviewTargets.value.filter((user) => user.id !== id)
  if (!isRetryReview.value) selectedRows.value.delete(id)
}

function submitReviewedVerification() {
  if (!isVerificationReviewOpen.value || mutationBusy.value) return
  const targets = reviewTargets.value.filter((user) => !verificationExclusion(user)).map((user) => ({ ...user }))
  if (!targets.length) return

  // Start the held mutation before closing preflight, so refresh cannot resume
  // between a retry review with no selection and its first request.
  runBulkVerification(targets, isRetryReview.value)
  isVerificationReviewOpen.value = false
}

/**
 * Sequential on purpose. Firing thirty verification writes in parallel is a
 * burst of thirty audit-log entries and thirty mail-side effects against an API
 * sized for a handful of operators; one at a time is slower and survives
 * contact with production.
 */
function runBulkVerification(targets, retry = false) {
  if (mutationBusy.value) return

  const previous = retry ? bulkResult.value : null
  const deferredFailures = (previous?.failed || []).filter((entry) => !targets.some((user) => user.id === entry.user.id))
  isBulkVerifying.value = true
  bulkResult.value = null
  bulkProgress.value = { done: 0, total: targets.length }
  let done = previous?.done || 0
  let unchanged = previous?.unchanged || 0
  const failed = [...deferredFailures]

  return targets.reduce((pending, user, index) => pending.then(() => {
    bulkProgress.value = { done: index + 1, total: targets.length }
    verifyAnnouncement.value = t('admin.backoffice.users.bulk_verify_progress', bulkProgress.value)
    return backofficeApi.verifyUserEmail(user.id, user.email)
      .then((response) => reconcileVerification(response, user))
      .then(({ changed }) => { if (changed) done += 1; else unchanged += 1 })
      .catch((error) => {
        patchChangedEmailRow(error, user)
        failed.push({ user, error: userOperationError(error, t('admin.backoffice.users.verify_email_error')) })
      })
  }), Promise.resolve())
    .then(() => {
      const message = failed.length
        ? t('admin.backoffice.users.bulk_verify_partial', { done, failed: failed.length })
        : done
          ? t('admin.backoffice.users.bulk_verify_done', { count: done }, done)
          : t('admin.backoffice.users.bulk_no_changes')

      bulkResult.value = { done, unchanged, failed, message }
      verifyAnnouncement.value = message
      if (failed.length) useAlert().warning(message)
      else useAlert().success(message)
      refreshDirectory()
    })
    .finally(() => { isBulkVerifying.value = false })
}

/**
 * Where a row leads. Every destination is pre-filtered to this user, because
 * the alternative — landing on an unfiltered list and re-typing the address —
 * is what makes eight tabs feel like eight products.
 */
function rowMenu(user) {
  const term = encodeURIComponent(user?.email || '')

  return [
    [{
      label: t('admin.backoffice.users.open_lookup'),
      icon: 'i-heroicons-identification',
      to: `/admin/lookup?identifier=${term}`,
    }],
    [
      {
        label: t('admin.backoffice.users.open_workspaces'),
        icon: 'i-heroicons-rectangle-group',
        to: `/admin/workspaces?q=${term}`,
      },
      {
        label: t('admin.backoffice.users.open_forms'),
        icon: 'i-heroicons-document-text',
        to: `/admin/forms?q=${term}`,
      },
      {
        label: t('admin.backoffice.users.open_subscription'),
        icon: 'i-heroicons-credit-card',
        to: `/admin/subscriptions?q=${term}`,
      },
      // The audit log resolves its target against the numeric id, not the
      // email the other links search by — an email would silently match
      // nothing there.
      {
        label: t('admin.backoffice.users.open_audit'),
        icon: 'i-heroicons-clipboard-document-list',
        to: `/admin/audit?target_type=User&target_id=${encodeURIComponent(user?.id ?? '')}`,
      },
    ],
    // Its own group. Writing to a customer is the one entry here that leaves
    // the console and reaches a person, and it should not sit a pixel away
    // from "copy email".
    [{
      label: t('admin.backoffice.users.send_email'),
      icon: 'i-heroicons-envelope',
      onSelect: () => openEmailModal(user),
    }, {
      // Sits with the send rather than with the other links, because the
      // question it answers -- "what have we already said to them, and what
      // are we about to" -- is the one you ask right before writing.
      label: t('admin.backoffice.users.email_journey'),
      icon: 'i-heroicons-map',
      to: `/admin/emails?user_id=${encodeURIComponent(user?.id ?? '')}&view=journey`,
    }],
    [
      ...(!user.email_verified_at && !user.is_blocked ? [{
        label: t('admin.backoffice.users.verify_email_action'),
        icon: 'i-heroicons-envelope-open',
        disabled: mutationBusy.value,
        'data-testid': 'users-verify-email',
        onSelect: () => confirmEmailVerification(user),
      }] : []),
      {
        label: t('admin.backoffice.users.copy_email'),
        icon: 'i-heroicons-clipboard-document',
        onSelect: () => copyEmail(user),
      },
    ],
  ]
}

/**
 * The dialog reads this person's situation live every time it opens. Nothing
 * about it is cacheable: the stage, the remaining messages and whether the
 * scheduler is about to write are all facts about this minute.
 */
const {
  data: emailOptions,
  isLoading: isLoadingEmailOptions,
  error: emailOptionsError,
  refetch: refetchEmailOptions,
} = useBackofficeUserEmailOptions(computed(() => (isEmailOpen.value ? emailUser.value?.id : null)))

function openEmailModal(user) {
  emailUser.value = { ...user }
  isEmailOpen.value = true
}

function openEmailFromDetail(user) {
  isDetailOpen.value = false
  nextTick(() => openEmailModal(user))
}

const statusOptions = computed(() => [
  { label: t('admin.backoffice.users.status_all'), value: 'all' },
  { label: t('admin.backoffice.users.status_active'), value: 'active' },
  { label: t('admin.backoffice.users.status_verified'), value: 'verified' },
  { label: t('admin.backoffice.users.status_unverified'), value: 'unverified' },
  { label: t('admin.backoffice.users.status_blocked'), value: 'blocked' },
])

const planOptions = computed(() => [
  { label: t('admin.backoffice.users.plan_all'), value: 'all' },
  { label: t('admin.backoffice.users.plan_free'), value: 'free' },
  { label: t('admin.backoffice.users.plan_lite'), value: 'lite' },
  { label: t('admin.backoffice.users.plan_basic'), value: 'basic' },
  { label: t('admin.backoffice.users.plan_pro'), value: 'pro' },
  { label: t('admin.backoffice.users.plan_enterprise'), value: 'enterprise' },
  // Where the plan comes from rather than which tier it is. "Paying" is a real
  // Paddle subscription only; trials and staff grants are their own cohorts.
  { label: t('admin.backoffice.users.plan_subscribed'), value: 'subscribed' },
  { label: t('admin.backoffice.users.plan_trial'), value: 'trial' },
  { label: t('admin.backoffice.users.plan_staff_grant'), value: 'staff_grant' },
])

const partnerOptions = computed(() => [
  { label: 'כל החיבורים', value: 'all' },
  { label: 'עם חיבור שותף', value: 'any' },
  { label: 'Fireberry', value: 'fireberry' },
  { label: 'CashCow', value: 'cashcow' },
  { label: 'Morning', value: 'morning' },
  { label: 'בלי חיבור שותף', value: 'none' },
])

const sortOptions = computed(() => [
  { label: t('admin.backoffice.users.sort_newest'), value: 'newest' },
  { label: t('admin.backoffice.users.sort_oldest'), value: 'oldest' },
  { label: t('admin.backoffice.users.sort_name'), value: 'name' },
  { label: t('admin.backoffice.users.sort_name_desc'), value: 'name_desc' },
  { label: t('admin.backoffice.users.sort_email'), value: 'email' },
  { label: t('admin.backoffice.users.sort_email_desc'), value: 'email_desc' },
  { label: t('admin.backoffice.users.sort_last_seen'), value: 'last_seen' },
  { label: t('admin.backoffice.users.sort_last_seen_asc'), value: 'last_seen_asc' },
  { label: t('admin.backoffice.users.sort_verified'), value: 'verified' },
  { label: t('admin.backoffice.users.sort_verified_asc'), value: 'verified_asc' },
  { label: t('admin.backoffice.users.sort_workspaces'), value: 'workspaces' },
  { label: t('admin.backoffice.users.sort_workspaces_asc'), value: 'workspaces_asc' },
  { label: t('admin.backoffice.users.sort_forms'), value: 'forms' },
  { label: t('admin.backoffice.users.sort_forms_asc'), value: 'forms_asc' },
  { label: t('admin.backoffice.users.sort_responses'), value: 'responses' },
  { label: t('admin.backoffice.users.sort_responses_asc'), value: 'responses_asc' },
  { label: t('admin.backoffice.users.sort_channel'), value: 'channel' },
  { label: t('admin.backoffice.users.sort_channel_desc'), value: 'channel_desc' },
])

const channelOptions = computed(() => [
  { label: t('admin.backoffice.users.channel_all'), value: 'all' },
  // One option per reported channel, in the order every report lists them.
  ...ACQUISITION_CHANNELS.map((channel) => ({ label: t(`admin.backoffice.channels.${channel}`), value: channel })),
  // The accounts we know nothing about are a cohort in their own right: it is
  // the coverage gap, and it is the first thing anyone auditing attribution
  // asks to see.
  { label: t('admin.backoffice.users.channel_none'), value: 'none' },
])

/**
 * Self-reported source. The option list is the same allowlist the /welcome
 * card offers and the API validates against, so the labels are read from that
 * one namespace rather than duplicated into an admin-only one.
 */
const selfSourceOptions = computed(() => [
  { label: t('admin.backoffice.users.self_source_all'), value: 'all' },
  ...SIGNUP_SOURCE_KEYS.map((key) => ({
    label: t(`welcome.source.options.${key}`),
    value: key,
  })),
  // "Never answered the question" is the coverage gap for this signal, and the
  // cohort worth chasing — the same reason the channel filter offers `none`.
  { label: t('admin.backoffice.users.self_source_none'), value: ATTRIBUTION_NONE },
])

const activityOptions = computed(() => [
  { label: t('admin.backoffice.users.activity_all'), value: 'all' },
  { label: t('admin.backoffice.users.activity_active'), value: 'active' },
  { label: t('admin.backoffice.users.activity_dormant'), value: 'dormant' },
  { label: t('admin.backoffice.users.activity_never'), value: 'never' },
])

const signupOptions = computed(() => [
  { label: t('admin.backoffice.users.signup_all'), value: 'all' },
  { label: t('admin.backoffice.users.signup_24h'), value: '24h' },
  { label: t('admin.backoffice.users.signup_7d'), value: '7d' },
  { label: t('admin.backoffice.users.signup_30d'), value: '30d' },
  { label: t('admin.backoffice.users.signup_90d'), value: '90d' },
  { label: t('admin.backoffice.users.signup_1y'), value: '1y' },
])

const usageOptions = computed(() => [
  { label: t('admin.backoffice.users.usage_all'), value: 'all' },
  { label: t('admin.backoffice.users.usage_with_forms'), value: 'with_forms' },
  { label: t('admin.backoffice.users.usage_without_forms'), value: 'without_forms' },
  { label: t('admin.backoffice.users.usage_with_responses'), value: 'with_responses' },
])

const roleOptions = computed(() => ['all', 'staff', 'admin', 'moderator', 'user'].map((value) => ({
  value,
  label: t(`admin.backoffice.users.role_${value}`),
})))
const twoFactorOptions = computed(() => ['all', 'enabled', 'disabled'].map((value) => ({
  value,
  label: t(`admin.backoffice.users.two_factor_${value}`),
})))
const featureFlagOptions = computed(() => [
  { value: 'all', label: t('admin.backoffice.users.feature_flag_all') },
  { value: 'any', label: t('admin.backoffice.users.feature_flag_any') },
  ...(summary.value?.available_feature_flags || []).map((value) => ({ value, label: featureFlagLabel(value) })),
])

const filterGroups = computed(() => [
  {
    id: 'access',
    label: t('admin.backoffice.users.filter_access'),
    fields: [
      { key: 'role', label: t('admin.backoffice.users.col_role'), options: roleOptions.value },
      { key: 'two_factor', label: t('admin.backoffice.users.col_two_factor'), options: twoFactorOptions.value },
      { key: 'feature_flag', label: t('admin.backoffice.users.feature_flags'), options: featureFlagOptions.value },
      { key: 'partner', label: 'חיבור שותף', options: partnerOptions.value },
    ],
  },
  {
    id: 'activity',
    label: t('admin.backoffice.users.detail_activity'),
    fields: [
      { key: 'signup', label: t('admin.backoffice.users.detail_created'), options: signupOptions.value },
      { key: 'activity', label: t('admin.backoffice.users.col_last_seen'), options: activityOptions.value },
      { key: 'usage', label: t('admin.backoffice.users.filter_usage'), options: usageOptions.value },
    ],
  },
  {
    id: 'acquisition',
    label: t('admin.backoffice.users.detail_acquisition'),
    fields: [
      { key: 'channel', label: t('admin.backoffice.users.col_channel'), options: channelOptions.value },
      { key: 'self_source', label: t('admin.backoffice.users.detail_signup_source'), options: selfSourceOptions.value },
    ],
  },
])

// Safe href for the landing page (block javascript:/data: from a stored URL).
function landingHref(user) {
  return sanitizeExternalUrl(user.acquisition?.landing_page)
}

const filterChips = computed(() => {
  const fields = [
    { key: 'q', label: t('admin.backoffice.users.filter_search'), options: [] },
    { key: 'status', label: t('admin.backoffice.users.col_status'), options: statusOptions.value },
    { key: 'plan', label: t('admin.backoffice.users.col_plan'), options: planOptions.value },
    ...filterGroups.value.flatMap((group) => group.fields),
    ...USER_ATTRIBUTION_KEYS.map((key) => ({ key, label: t(`admin.backoffice.users.attribution_chip_${key}`), options: [] })),
  ]
  return activeFilterKeys.value.map((key) => {
    const field = fields.find((entry) => entry.key === key)
    const option = field?.options.find((entry) => entry.value === filters[key])
    return {
      key,
      label: field?.label || key,
      value: filters[key] === ATTRIBUTION_NONE
        ? t('admin.backoffice.users.attribution_chip_blank')
        : option?.label || filters[key],
      dir: ['q', 'campaign'].includes(key) ? 'auto' : undefined,
    }
  })
})

const advancedFilterCount = computed(() => activeFilterKeys.value.filter((key) => !['q', 'status', 'plan'].includes(key)).length)

function setFilter(key, value) {
  filters[key] = value
}

function clearFilter(key) {
  filters[key] = defaultFilters[key]
}

function openDetail(user, tab = 'overview', event) {
  selectedUser.value = { ...user }
  detailTab.value = tab
  detailOpenRequest.value += 1
  detailTrigger.value = event?.currentTarget || document.activeElement
  isDetailOpen.value = true
}

function moveDetail(offset) {
  if (mutationBusy.value || detailIndex.value < 0) return
  const user = currentRows.value[detailIndex.value + offset]
  if (user) selectedUser.value = { ...user }
}

function restoreDetailFocus(restoreFocus = true) {
  if (restoreFocus && !isDetailOpen.value && !isEmailOpen.value && detailTrigger.value?.isConnected) detailTrigger.value.focus()
}

/**
 * Workspace names travel with the row (eager-loaded, capped server-side) and
 * are rendered in the detail panel rather than in a column: three stacked
 * links made every row three lines tall for something nobody triages by. The
 * export still carries them.
 */
function workspaceNames(user) {
  return (user?.workspaces || []).filter((workspace) => workspace && workspace.name)
}

// Everything the forms panel lists: authored forms and untouched auto drafts.
function listedFormsCount(user) {
  return (user?.forms_count || 0) + (user?.auto_kept_drafts_count || 0)
}

function rowName(user) {
  return user?.name || user?.email || `#${user?.id}`
}

// Module-level: the users table renders this once per counter per row, and a
// fresh `Intl.NumberFormat` for each of those is the expensive half.
const NUMBER_FORMAT = new Intl.NumberFormat('he-IL')

function formatNumber(value) {
  return NUMBER_FORMAT.format(Number(value) || 0)
}

const columns = computed(() => [
  { id: 'select', header: '', alwaysVisible: true, meta: { class: {
    th: 'sticky start-0 z-10 w-8 bg-white px-2 dark:bg-neutral-900',
    td: 'sticky start-0 z-10 w-8 bg-white px-2 dark:bg-neutral-900',
  } } },
  // Name, email and id in one cell. They were three columns, which is three
  // times the horizontal budget for one answer to one question: who is this.
  { accessorKey: 'name', header: t('admin.backoffice.users.col_user'), sort: { asc: 'name', desc: 'name_desc' }, alwaysVisible: true },
  // The account mobile: support recognises callers by it and reaches people
  // on WhatsApp with it, so it ships visible wherever there is room.
  { accessorKey: 'phone', header: t('admin.backoffice.phone.label'), defaultHiddenBelow: 768 },
  { accessorKey: 'account', header: t('admin.backoffice.users.col_account'), defaultHiddenBelow: 640 },
  { accessorKey: 'role', header: t('admin.backoffice.users.col_role'), defaultHidden: true },
  { accessorKey: 'two_factor_enabled', header: t('admin.backoffice.users.col_two_factor'), defaultHidden: true },
  { accessorKey: 'forms_count', header: t('admin.backoffice.users.col_forms'), sort: { asc: 'forms_asc', desc: 'forms' }, defaultHiddenBelow: 640 },
  { accessorKey: 'submissions_count', header: t('admin.backoffice.users.col_responses'), sort: { asc: 'responses_asc', desc: 'responses' }, defaultHiddenBelow: 640 },
  // Outreach, on the page where outreach is decided. "How much have we
  // already written to this person" is what stops the same quiet account
  // being added to a third campaign, and an operator cannot ask it from a
  // column they have to know to switch on — so it ships visible, and folds
  // away on narrow viewports like the other secondary answers.
  { accessorKey: 'email_engagement', header: t('admin.backoffice.users.col_emails'), defaultHiddenBelow: 1024 },
  // Where this person came from. One column rather than the three it used to
  // be, and it earns its place in the default view: "who is signing up and
  // from where" is the question this table is opened with, and answering it
  // from a column an operator has to know to switch on is not answering it.
  { accessorKey: 'channel', header: t('admin.backoffice.users.col_attribution'), sort: { asc: 'channel', desc: 'channel_desc' }, defaultHiddenBelow: 768 },
  { accessorKey: 'last_seen_at', header: t('admin.backoffice.users.col_last_seen'), sort: { asc: 'last_seen_asc', desc: 'last_seen' }, defaultHiddenBelow: 768 },
  { accessorKey: 'created_at', header: t('admin.backoffice.users.col_created'), sort: { asc: 'oldest', desc: 'newest' }, defaultHiddenBelow: 768 },
  // Everything below this line is real data an operator occasionally needs and
  // never scans, so it ships folded away behind the column control instead of
  // costing every visit a horizontal scrollbar.
  { accessorKey: 'workspaces_count', header: t('admin.backoffice.users.col_workspaces'), sort: { asc: 'workspaces_asc', desc: 'workspaces' }, defaultHidden: true },
  { accessorKey: 'email_verified_at', header: t('admin.backoffice.users.col_verified'), sort: { asc: 'verified_asc', desc: 'verified' }, defaultHidden: true },
  { accessorKey: 'last_form_at', header: t('admin.backoffice.users.col_last_active'), defaultHidden: true },
  // The attribution column shows whichever of these identifies a given row.
  // These break it back out for the reading where the operator wants one
  // specific field across every row — comparing campaigns, auditing UTMs.
  { accessorKey: 'campaign', header: t('admin.backoffice.users.col_campaign'), defaultHidden: true },
  { accessorKey: 'source', header: t('admin.backoffice.users.col_utm_source'), defaultHidden: true },
  { accessorKey: 'landing', header: t('admin.backoffice.users.col_landing'), defaultHidden: true },
  { accessorKey: 'signup_source', header: t('admin.backoffice.users.col_source'), defaultHidden: true },
  { id: 'actions', header: t('admin.backoffice.users.col_actions'), alwaysVisible: true, meta: { class: {
    th: 'sticky end-0 z-10 bg-white dark:bg-neutral-900',
    td: 'sticky end-0 z-10 bg-white dark:bg-neutral-900',
  } } },
])

const { width: viewportWidth } = useWindowSize()
const {
  density,
  load: loadPrefs,
  columnVisibility,
  toggleableColumns,
  hiddenCount,
  isVisible,
  toggle,
  showAll,
  setDensity,
} = useBackofficeTablePrefs('users', columns, { version: 3, defaultDensity: 'compact', viewportWidth })

const columnPresetOptions = computed(() => [
  ...Object.keys(USER_COLUMN_PRESETS).map((value) => ({ value, label: t(`admin.backoffice.users.view_${value}`) })),
  { value: 'custom', label: t('admin.backoffice.users.view_custom'), disabled: true },
])

const columnPreset = computed({
  get() {
    const visible = columns.value.map((column) => column.id || column.accessorKey)
      .filter((key) => !['select', 'actions'].includes(key) && columnVisibility.value[key] !== false)
    return Object.entries(USER_COLUMN_PRESETS).find(([, keys]) => keys.length === visible.length && keys.every((key) => visible.includes(key)))?.[0] || 'custom'
  },
  set(preset) {
    const keys = USER_COLUMN_PRESETS[preset]
    if (!keys) return
    columnVisibility.value = Object.fromEntries(columns.value.map((column) => {
      const key = column.id || column.accessorKey
      return [key, Boolean(column.alwaysVisible || keys.includes(key))]
    }))
  },
})

onMounted(() => {
  loadPrefs()
  loadAlertPrefs()
})

// Sort keys the API accepts are named orderings, not column+direction, so the
// header click maps through `sort` metadata on each column definition.
const tableColumns = computed(() => withSortableHeaders(columns.value, {
  current: () => filters.sort,
  onSort: (key) => {
    filters.sort = key || 'newest'
  },
}))

const segments = computed(() => [
  {
    id: 'unverified',
    label: t('admin.backoffice.users.segment_unverified'),
    icon: 'i-heroicons-envelope',
    patch: { status: 'unverified' },
  },
  {
    id: 'blocked',
    label: t('admin.backoffice.users.segment_blocked'),
    icon: 'i-heroicons-no-symbol',
    patch: { status: 'blocked' },
  },
  {
    id: 'paying',
    label: t('admin.backoffice.users.segment_paying'),
    icon: 'i-heroicons-credit-card',
    patch: { plan: 'subscribed' },
  },
  {
    id: 'trials',
    label: t('admin.backoffice.users.segment_trials'),
    icon: 'i-heroicons-clock',
    patch: { plan: 'trial' },
  },
  {
    id: 'active',
    label: t('admin.backoffice.users.segment_active'),
    icon: 'i-heroicons-bolt',
    patch: { activity: 'active' },
  },
  {
    id: 'dormant',
    label: t('admin.backoffice.users.segment_dormant'),
    icon: 'i-heroicons-moon',
    patch: { activity: 'dormant' },
  },
  {
    id: 'new_this_week',
    label: t('admin.backoffice.users.segment_new_week'),
    icon: 'i-heroicons-sparkles',
    patch: { signup: '7d' },
  },
  // The single most useful cohort in the product and the one the old table
  // could not express at all: people who signed up and never built anything.
  {
    id: 'no_forms',
    label: t('admin.backoffice.users.segment_no_forms'),
    icon: 'i-heroicons-document-minus',
    patch: { usage: 'without_forms' },
  },
  // Everyone we paid to acquire, newest first — the cohort spend gets judged
  // on, and previously two dropdowns and a sort away.
  {
    id: 'paid_acquisition',
    label: t('admin.backoffice.users.segment_paid_acquisition'),
    icon: 'i-heroicons-megaphone',
    patch: { channel: 'paid' },
  },
  // The attribution coverage gap: accounts we cannot say anything about.
  {
    id: 'untracked',
    label: t('admin.backoffice.users.segment_untracked'),
    icon: 'i-heroicons-question-mark-circle',
    patch: { channel: 'none' },
  },
])

const quickViewItems = computed(() => [
  [{
    label: t('admin.backoffice.users.snapshot_all'),
    icon: 'i-heroicons-users',
    onSelect: () => applyView({}),
  }],
  segments.value.map((segment) => ({
    label: segment.label,
    icon: matchesUserView(filters, segment.patch) ? 'i-heroicons-check' : segment.icon,
    onSelect: () => applyView(segment.patch),
  })),
  [{
    label: t('admin.backoffice.users.view_staff_without_two_factor'),
    icon: 'i-heroicons-shield-exclamation',
    onSelect: () => applyView({ role: 'staff', two_factor: 'disabled' }),
  }, {
    label: t('admin.backoffice.users.feature_flag_any'),
    icon: 'i-heroicons-flag',
    onSelect: () => applyView({ feature_flag: 'any' }),
  }],
  [{
    label: t('admin.backoffice.users.copy_view'),
    icon: 'i-heroicons-link',
    'data-testid': 'users-copy-view',
    onSelect: copyViewLink,
  }],
])

function applyView(patch) {
  for (const [key, value] of Object.entries(defaultFilters)) {
    if (key !== 'per_page') filters[key] = patch[key] ?? value
  }
}

const exportColumns = () => [
  { label: t('admin.backoffice.users.col_id'), value: (row) => row.id },
  { label: t('admin.backoffice.users.col_name'), value: (row) => row.name },
  { label: t('admin.backoffice.users.col_email'), value: (row) => row.email },
  { label: t('admin.backoffice.phone.label'), value: (row) => userPhone(row) },
  { label: t('admin.backoffice.users.col_role'), value: (row) => t(`admin.backoffice.users.role_${userRoleKey(row)}`) },
  { label: t('admin.backoffice.users.col_two_factor'), value: (row) => twoFactorLabel(row) },
  { label: t('admin.backoffice.users.feature_flags'), value: (row) => (row.feature_flags || []).join(' | ') },
  { label: t('admin.backoffice.users.col_plan'), value: (row) => planLabel(row) },
  { label: t('admin.backoffice.users.col_billing_source'), value: (row) => (row.billing_source ? billingSourceLabel(t, row.billing_source) : '') },
  { label: t('admin.backoffice.users.col_trial'), value: (row) => (row.trial ? billingSourceLabel(t, row.trial.kind) : '') },
  { label: t('admin.backoffice.users.col_trial_started'), value: (row) => row.trial?.started_at || '' },
  { label: t('admin.backoffice.users.col_trial_ends'), value: (row) => row.trial?.ends_at || '' },
  { label: t('admin.backoffice.users.col_trial_outcome'), value: (row) => (row.trial ? trialOutcomeLabel(t, row.trial.outcome) : '') },
  {
    label: t('admin.backoffice.users.col_status'),
    value: (row) => {
      if (row.is_blocked) return t('admin.backoffice.users.status_blocked')
      if (!row.email_verified_at) return t('admin.backoffice.users.status_unverified')
      return t('admin.backoffice.users.status_active')
    },
  },
  { label: t('admin.backoffice.users.col_verified'), value: (row) => row.email_verified_at || '' },
  { label: t('admin.backoffice.users.col_channel'), value: (row) => row.acquisition?.channel || '' },
  { label: t('admin.backoffice.users.col_workspaces'), value: (row) => row.workspaces_count ?? 0 },
  { label: t('admin.backoffice.users.open_workspaces'), value: (row) => workspaceNames(row).map((workspace) => workspace.name).join(' | ') },
  { label: t('admin.backoffice.users.col_forms'), value: (row) => row.forms_count ?? 0 },
  { label: t('admin.backoffice.users.col_auto_kept_drafts'), value: (row) => row.auto_kept_drafts_count ?? 0 },
  { label: t('admin.backoffice.users.col_responses'), value: (row) => row.submissions_count ?? 0 },
  { label: t('admin.backoffice.users.col_last_seen'), value: (row) => row.last_seen_at || '' },
  // The full first-touch capture, one column per field. A CSV is where
  // attribution actually gets *used* — reconciled against an ad platform,
  // pivoted by campaign — so it carries everything, including the click ids
  // that are the only way to line a sign-up up against a Google or Meta report.
  { label: t('admin.backoffice.users.col_utm_source'), value: (row) => row.acquisition?.source || '' },
  { label: t('admin.backoffice.users.detail_medium'), value: (row) => row.acquisition?.medium || '' },
  { label: t('admin.backoffice.users.col_campaign'), value: (row) => row.acquisition?.campaign || '' },
  { label: t('admin.backoffice.users.detail_content'), value: (row) => row.acquisition?.content || '' },
  { label: t('admin.backoffice.users.detail_search_term'), value: (row) => row.acquisition?.search_term || '' },
  { label: t('admin.backoffice.users.detail_referrer'), value: (row) => row.acquisition?.referrer || row.acquisition?.referrer_domain || '' },
  { label: t('admin.backoffice.users.col_landing'), value: (row) => row.acquisition?.landing_page || '' },
  { label: t('admin.backoffice.users.detail_gclid'), value: (row) => row.acquisition?.gclid || '' },
  { label: t('admin.backoffice.users.detail_fbclid'), value: (row) => row.acquisition?.fbclid || '' },
  { label: t('admin.backoffice.users.detail_captured_at'), value: (row) => row.acquisition?.captured_at || '' },
  { label: t('admin.backoffice.users.col_source'), value: (row) => row.signup_source || '' },
  { label: t('admin.backoffice.users.col_created'), value: (row) => row.created_at || '' },
]

const { run: runExport, isExporting, progress: exportProgress } = useBackofficeExport({
  fetchPage: (query) => backofficeApi.users(query),
  columns: exportColumns,
  filename: 'formy-users',
  onWarn: (cap) => useAlert().warning(t('admin.backoffice.table.export_truncated', { count: cap })),
})

function exportCsv() {
  runExport(queryParams.value)
    .then((result) => {
      if (result) useAlert().success(t('admin.backoffice.table.export_done', { count: result.rows }))
    })
    .catch((error) => {
      useAlert().error(error?.data?.message || t('admin.backoffice.table.export_error'))
    })
}

function planLabel(user) {
  return translateEnum(t, 'admin.backoffice.users.plan_', user.plan_tier || 'free')
}

/**
 * The flag registry lives in the API config, so the client cannot know every
 * key ahead of time. A translated label is used when one exists and the key
 * degrades to a readable form otherwise — a new flag shows up as "Some flag"
 * rather than as a raw i18n key, with no client release required.
 */
function featureFlagLabel(flag) {
  return translateEnum(t, 'admin.backoffice.users.flag_', flag)
}

function twoFactorLabel(user) {
  if (typeof user.two_factor_enabled !== 'boolean') return t('admin.backoffice.users.security_unknown')
  return t(user.two_factor_enabled ? 'admin.backoffice.users.two_factor_enabled' : 'admin.backoffice.users.two_factor_disabled')
}

</script>
