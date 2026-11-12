<template>
  <div class="space-y-3">
    <!--
      A count per category, above the table rather than inside it.
      The log now mixes a handful of administrative actions into tens of
      thousands of page views, so the first question on opening this screen is
      no longer "what is the newest row" but "what is in here at all" — and the
      answer has to reflect the active filters, or it is a number about a
      different query. Each tile is also the fastest way to narrow to that
      category, which is what an operator does immediately afterwards anyway.
    -->
    <div
      v-if="statTiles.length"
      class="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6"
      data-testid="audit-stats"
    >
      <button
        v-for="tile in statTiles"
        :key="tile.id"
        type="button"
        class="flex flex-col items-start rounded-lg border px-3 py-2 text-start transition"
        :class="tile.active
          ? 'border-primary-400 bg-primary-50 dark:border-primary-700 dark:bg-primary-950/40'
          : 'border-neutral-200 bg-white hover:border-neutral-300 dark:border-neutral-800 dark:bg-neutral-900'"
        :aria-pressed="tile.active ? 'true' : 'false'"
        @click="tile.onClick"
      >
        <span class="truncate text-[11px] text-neutral-500">{{ tile.label }}</span>
        <span
          class="font-mono text-lg leading-tight"
          :class="tile.emphasis ? 'text-rose-600 dark:text-rose-400' : 'text-neutral-800 dark:text-neutral-100'"
          dir="ltr"
        >{{ tile.value }}</span>
      </button>
    </div>

    <BackofficeListShell
      :title="t('admin.backoffice.nav.audit')"
      :description="t('admin.backoffice.audit.description')"
      :data="data"
      :is-loading="isLoading"
      :is-fetching="isFetching"
      :is-filtered="isFiltered"
      :per-page="filters.per_page"
      :error="error"
      :segments="segments"
      :segment-filters="filters"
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
      @apply-segment="applySegment"
      @toggle-column="toggle"
      @show-all-columns="showAll"
      @export="exportCsv"
      @refresh="refetch"
      @clear-filters="reset"
    >
      <template #filters>
        <div
          v-if="targetScope"
          class="flex w-full flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-primary-200 bg-primary-50 px-3 py-2 dark:border-primary-900 dark:bg-primary-950/30"
          role="status"
          aria-live="polite"
          :aria-label="t('admin.backoffice.audit.scope_label')"
          data-testid="audit-scope"
        >
          <UIcon
            name="i-heroicons-funnel-solid"
            class="size-4 shrink-0 text-primary-600 dark:text-primary-400"
            aria-hidden="true"
          />
          <p class="min-w-0 text-sm text-primary-900 dark:text-primary-100">
            {{ scopeText }}
          </p>
          <NuxtLink
            v-if="targetScope.link"
            :to="targetScope.link"
            class="min-w-0 truncate text-sm font-medium text-primary-700 underline underline-offset-2 hover:text-primary-900 dark:text-primary-300"
            :title="t('admin.backoffice.audit.scope_open_target')"
          >
            {{ targetScope.name }}
          </NuxtLink>
          <span
            v-else-if="targetScope.name"
            class="min-w-0 truncate text-sm font-medium text-primary-800 dark:text-primary-200"
          >{{ targetScope.name }}</span>
          <span
            v-else-if="targetScope.missing"
            class="text-xs text-neutral-500"
          >{{ t('admin.backoffice.audit.scope_unresolved') }}</span>
          <UButton
            class="ms-auto"
            color="neutral"
            variant="ghost"
            size="xs"
            icon="i-heroicons-x-mark"
            data-testid="audit-scope-clear"
            @click="clearTargetScope"
          >
            {{ t('admin.backoffice.audit.scope_clear') }}
          </UButton>
        </div>
        <UInput
          v-model="filters.q"
          :dir="fieldDir(filters.q)"
          icon="i-heroicons-magnifying-glass"
          :placeholder="t('admin.backoffice.audit.search_wide_placeholder')"
          :aria-label="t('admin.backoffice.audit.search_wide_placeholder')"
          class="w-full sm:w-72"
          data-testid="audit-search"
        />
        <USelect
          v-model="filters.category"
          :items="categoryOptions"
          :aria-label="t('admin.backoffice.audit.filter_category')"
          class="w-full sm:w-40"
          data-testid="audit-category"
        />
        <USelect
          v-model="filters.status"
          :items="statusOptions"
          :aria-label="t('admin.backoffice.audit.col_status')"
          class="w-full sm:w-36"
          data-testid="audit-status"
        />
        <!--
          Page views outnumber everything else by orders of magnitude, so the
          single most common thing an operator needs is to get them out of the
          way — one click, next to the search box, rather than buried behind the
          "more filters" toggle with the other nine.
        -->
        <USwitch
          v-model="hidePageViews"
          :label="t('admin.backoffice.audit.hide_page_views')"
          size="sm"
          class="shrink-0"
          data-testid="audit-hide-page-views"
        />
        <UButton
          color="neutral"
          variant="outline"
          size="sm"
          class="sm:hidden"
          icon="i-heroicons-adjustments-horizontal"
          aria-controls="audit-more-filters"
          :aria-expanded="showMoreFilters ? 'true' : 'false'"
          data-testid="audit-more-filters"
          @click="showMoreFilters = !showMoreFilters"
        >
          {{ showMoreFilters ? t('admin.backoffice.audit.filters_fewer') : t('admin.backoffice.audit.filters_more') }}
        </UButton>
        <!--
          Ten filters is the right number for an audit log and the wrong number for a
          390px screen. Search and status stay put; the rest collapse behind a toggle
          that only exists below `sm`, where `display: contents` dissolves the wrapper
          so the desktop filter bar is byte-for-byte the same as before.
        -->
        <div
          id="audit-more-filters"
          class="w-full flex-wrap items-center gap-2 sm:contents"
          :class="showMoreFilters ? 'flex' : 'hidden sm:contents'"
        >
          <USelect
            v-model="filters.actor_id"
            :items="actorOptions"
            :aria-label="t('admin.backoffice.audit.filter_actor')"
            class="w-full sm:w-44"
            data-testid="audit-actor"
          />
          <USelect
            v-model="filters.actor_role"
            :items="roleOptions"
            :aria-label="t('admin.backoffice.audit.filter_role')"
            class="w-full sm:w-32"
            data-testid="audit-role"
          />
          <USelect
            v-model="filters.action"
            :items="actionOptions"
            :aria-label="t('admin.backoffice.audit.col_action')"
            class="w-full sm:w-56"
            data-testid="audit-action"
          />
          <USelect
            v-model="filters.target_type"
            :items="targetTypeOptions"
            :aria-label="t('admin.backoffice.audit.filter_target_type')"
            class="w-full sm:w-36"
            data-testid="audit-target-type"
          />
          <UInput
            v-model="filters.target_id"
            dir="ltr"
            inputmode="numeric"
            :placeholder="t('admin.backoffice.audit.filter_target_id_placeholder')"
            :aria-label="t('admin.backoffice.audit.filter_target_id')"
            class="w-full sm:w-32"
            data-testid="audit-target-id"
          />
          <label class="flex w-full items-center gap-1.5 text-xs whitespace-nowrap text-neutral-500 sm:w-auto">
            <span>{{ t('admin.backoffice.audit.date_from') }}</span>
            <UInput
              v-model="filters.from"
              type="date"
              dir="ltr"
              :max="filters.to || undefined"
              :aria-label="t('admin.backoffice.audit.date_from')"
              class="w-full sm:w-40"
              data-testid="audit-from"
            />
          </label>
          <label class="flex w-full items-center gap-1.5 text-xs whitespace-nowrap text-neutral-500 sm:w-auto">
            <span>{{ t('admin.backoffice.audit.date_to') }}</span>
            <UInput
              v-model="filters.to"
              type="date"
              dir="ltr"
              :min="filters.from || undefined"
              :aria-label="t('admin.backoffice.audit.date_to')"
              class="w-full sm:w-40"
              data-testid="audit-to"
            />
          </label>
          <USelect
            v-model="filters.actor_type"
            :items="actorTypeOptions"
            :aria-label="t('admin.backoffice.audit.filter_actor_type')"
            class="w-full sm:w-36"
            data-testid="audit-actor-type"
          />
          <USelect
            v-model="filters.device"
            :items="deviceOptions"
            :aria-label="t('admin.backoffice.audit.filter_device')"
            class="w-full sm:w-32"
            data-testid="audit-device"
          />
          <USelect
            v-model="filters.country"
            :items="countryOptions"
            :aria-label="t('admin.backoffice.audit.filter_country')"
            class="w-full sm:w-32"
            data-testid="audit-country"
          />
          <UInput
            v-model="filters.url"
            dir="ltr"
            :placeholder="t('admin.backoffice.audit.filter_url_placeholder')"
            :aria-label="t('admin.backoffice.audit.filter_url')"
            class="w-full sm:w-48"
            data-testid="audit-url"
          />
          <UInput
            v-model="filters.search_query"
            :dir="fieldDir(filters.search_query)"
            :placeholder="t('admin.backoffice.audit.filter_search_placeholder')"
            :aria-label="t('admin.backoffice.audit.filter_search')"
            class="w-full sm:w-44"
            data-testid="audit-search-query"
          />
          <UInput
            v-model="filters.ip"
            dir="ltr"
            :placeholder="t('admin.backoffice.audit.filter_ip_placeholder')"
            :aria-label="t('admin.backoffice.audit.col_ip')"
            class="w-full sm:w-36"
            data-testid="audit-ip"
          />
          <UInput
            v-model="filters.session_id"
            dir="ltr"
            :placeholder="t('admin.backoffice.audit.filter_session_placeholder')"
            :aria-label="t('admin.backoffice.audit.filter_session')"
            class="w-full sm:w-40"
            data-testid="audit-session"
          />
          <USelect
            v-model="filters.sort"
            :items="sortOptions"
            :aria-label="t('admin.backoffice.list.sort_label')"
            class="w-full sm:w-44"
          />
        </div>
      </template>

      <template #table="{ rows }">
        <UTable
          v-model:column-visibility="columnVisibility"
          :data="rows"
          :columns="tableColumns"
          :meta="tableMeta"
        >
          <template #created_at-cell="{ row }">
            <div class="flex items-start gap-1.5">
              <UIcon
                v-if="row.original.status === 'failure'"
                name="i-heroicons-exclamation-triangle-solid"
                class="mt-0.5 size-3.5 shrink-0 text-rose-600 dark:text-rose-400"
                aria-hidden="true"
              />
              <div class="flex min-w-0 flex-col whitespace-nowrap">
                <span class="text-xs text-neutral-700 dark:text-neutral-200">
                  {{ relativeTime(row.original.created_at) }}
                </span>
                <span
                  class="font-mono text-[11px] text-neutral-500"
                  dir="ltr"
                >{{ absoluteTime(row.original.created_at) }}</span>
              </div>
            </div>
          </template>

          <template #actor-cell="{ row }">
            <div class="flex min-w-0 max-w-44 flex-col">
              <span class="truncate text-sm text-neutral-800 dark:text-neutral-100">
                {{ actorName(row.original) }}
              </span>
              <span
                v-if="row.original.actor?.email"
                class="truncate text-xs text-neutral-500"
                dir="ltr"
              >{{ row.original.actor.email }}</span>
              <div class="mt-0.5 flex flex-wrap items-center gap-1">
                <span class="text-[11px] text-neutral-400">
                  {{ row.original.actor_role ? roleLabel(row.original.actor_role) : actorTypeLabel(row.original.actor_type) }}
                </span>
                <!--
                  An account that no longer exists is exactly when someone reads
                  this log, and the name beside it comes from a snapshot rather
                  than the users table — so the row has to say which it is
                  instead of presenting stale identity as current.
                -->
                <UBadge
                  v-if="row.original.actor?.deleted"
                  color="neutral"
                  variant="subtle"
                  size="sm"
                  :title="t('admin.backoffice.audit.actor_deleted_hint')"
                >
                  {{ t('admin.backoffice.audit.actor_deleted') }}
                </UBadge>
                <!--
                  An impersonated action is recorded against the user it was
                  performed as, which is correct and also the one case where the
                  actor column alone actively misleads.
                -->
                <UBadge
                  v-if="row.original.impersonator_id"
                  color="warning"
                  variant="subtle"
                  size="sm"
                  :title="t('admin.backoffice.audit.impersonated_hint', { id: row.original.impersonator_id })"
                >
                  {{ t('admin.backoffice.audit.impersonated') }}
                </UBadge>
              </div>
            </div>
          </template>

          <template #category-cell="{ row }">
            <UBadge
              :color="categoryColor(row.original.category)"
              variant="subtle"
              size="sm"
              class="whitespace-nowrap"
            >
              {{ categoryLabel(row.original.category) }}
            </UBadge>
          </template>

          <template #url-cell="{ row }">
            <div
              v-if="row.original.url || row.original.search_query"
              class="flex min-w-0 max-w-56 flex-col"
            >
              <span
                v-if="row.original.url"
                class="truncate font-mono text-[11px] text-neutral-600 dark:text-neutral-300"
                dir="ltr"
                :title="row.original.url"
              >{{ shortUrl(row.original.url) }}</span>
              <!--
                The search term is the most revealing thing a visitor
                volunteers, so it gets its own line rather than being left
                inside a truncated query string.
              -->
              <span
                v-if="row.original.search_query"
                class="mt-0.5 flex items-center gap-1 truncate text-xs text-neutral-500"
                dir="auto"
              >
                <UIcon
                  name="i-heroicons-magnifying-glass"
                  class="size-3 shrink-0"
                  aria-hidden="true"
                />
                {{ row.original.search_query }}
              </span>
            </div>
            <span
              v-else
              class="text-xs text-neutral-400"
            >—</span>
          </template>

          <template #session-cell="{ row }">
            <div class="flex min-w-0 max-w-40 flex-col items-start">
              <!--
                The session id is the thread between rows, so it is a control
                rather than a value: reading it is useless, but pulling the
                visitor's whole journey out of it is the investigation.
              -->
              <UButton
                v-if="row.original.session_id"
                color="neutral"
                variant="ghost"
                size="xs"
                class="max-w-full font-mono text-[11px]"
                icon="i-heroicons-arrow-trending-up"
                :title="t('admin.backoffice.audit.open_session')"
                data-testid="audit-open-session"
                @click="openSession(row.original.session_id)"
              >
                <span
                  class="truncate"
                  dir="ltr"
                >{{ row.original.session_id.slice(0, 10) }}</span>
              </UButton>
              <span
                v-else
                class="text-xs text-neutral-400"
              >—</span>
              <span
                v-if="deviceText(row.original)"
                class="mt-0.5 truncate text-[11px] text-neutral-400"
                dir="ltr"
              >{{ deviceText(row.original) }}</span>
            </div>
          </template>

          <template #action-cell="{ row }">
            <div class="flex min-w-0 max-w-52 flex-col">
              <span class="text-sm text-neutral-800 dark:text-neutral-100">
                {{ actionLabel(row.original.action) }}
              </span>
              <code
                class="truncate text-[11px] text-neutral-400"
                dir="ltr"
              >{{ row.original.action }}</code>
              <!--
                Only the localised summary belongs in the Hebrew table. The raw
                operator note is arbitrary free text of unknown language and
                length, so it lives in the detail modal instead of widening
                every row and dropping English into an RTL column.
              -->
              <span
                v-if="row.original.summary"
                class="mt-0.5 truncate text-xs text-neutral-500"
                :title="row.original.summary"
              >{{ row.original.summary }}</span>
            </div>
          </template>

          <template #target-cell="{ row }">
            <span
              v-if="!row.original.target"
              class="text-xs text-neutral-400"
            >{{ t('admin.backoffice.audit.target_none') }}</span>
            <div
              v-else
              class="flex min-w-0 max-w-52 flex-col"
            >
              <NuxtLink
                v-if="targetLink(row.original.target)"
                :to="targetLink(row.original.target)"
                class="truncate text-sm text-primary-600 hover:underline dark:text-primary-400"
              >
                {{ targetName(row.original.target) }}
              </NuxtLink>
              <span
                v-else
                class="truncate text-sm text-neutral-700 dark:text-neutral-200"
              >{{ targetName(row.original.target) }}</span>
              <span class="flex items-center gap-1 text-[11px] text-neutral-500">
                <span>{{ targetTypeLabel(row.original.target.raw_type) }}</span>
                <span
                  v-if="row.original.target.id"
                  class="font-mono text-neutral-400"
                  dir="ltr"
                >#{{ row.original.target.id }}</span>
              </span>
              <BackofficeUserPhone
                :user="row.original.target"
                text-class="text-[11px] text-neutral-600 dark:text-neutral-300"
              />
              <UBadge
                v-if="targetNotice(row.original.target)"
                color="neutral"
                variant="subtle"
                size="sm"
                class="mt-0.5 self-start"
                :title="targetNoticeHint(row.original.target)"
              >
                {{ targetNotice(row.original.target) }}
              </UBadge>
            </div>
          </template>

          <template #status-cell="{ row }">
            <UBadge
              :color="statusColor(row.original.status)"
              :variant="row.original.status === 'failure' ? 'solid' : 'subtle'"
              :icon="statusIcon(row.original.status)"
              size="sm"
            >
              {{ statusLabel(row.original.status) }}
            </UBadge>
          </template>

          <template #ip-cell="{ row }">
            <div
              v-if="row.original.ip || row.original.country"
              class="flex flex-col"
            >
              <!--
                Clicking an address filters to it. "Everything from this IP" is
                the second question after "who did this", and typing an IPv6
                address into a box by hand is how an investigation stalls.
              -->
              <UButton
                v-if="row.original.ip"
                color="neutral"
                variant="ghost"
                size="xs"
                class="justify-start font-mono text-xs"
                :title="t('admin.backoffice.audit.filter_by_ip')"
                data-testid="audit-filter-ip"
                @click="filterByIp(row.original.ip)"
              >
                <span dir="ltr">{{ row.original.ip }}</span>
              </UButton>
              <span
                v-if="row.original.country"
                class="text-[11px] text-neutral-400"
                dir="ltr"
              >{{ row.original.country }}</span>
            </div>
            <span
              v-else
              class="text-xs text-neutral-400"
            >—</span>
          </template>

          <template #details-cell="{ row }">
            <UButton
              color="neutral"
              variant="ghost"
              size="xs"
              icon="i-heroicons-magnifying-glass-circle"
              :aria-label="t('admin.backoffice.audit.open_details')"
              aria-haspopup="dialog"
              :aria-expanded="isDetailOpen && selected?.id === row.original.id ? 'true' : 'false'"
              data-testid="audit-details"
              @click="openDetail(row.original)"
            />
          </template>
        </UTable>
      </template>
    </BackofficeListShell>

    <UModal
      v-model:open="isDetailOpen"
      :title="t('admin.backoffice.audit.detail_title')"
      :description="selected ? actionLabel(selected.action) : ''"
      :ui="{ content: 'sm:max-w-2xl' }"
    >
      <template #body>
        <dl
          v-if="selected"
          class="space-y-3 text-sm"
          data-testid="audit-detail-body"
        >
          <div
            v-for="field in detailFields"
            :key="field.label"
            class="grid grid-cols-[minmax(0,9rem)_1fr] items-start gap-3"
          >
            <dt class="text-xs font-medium text-neutral-500">
              {{ field.label }}
            </dt>
            <dd
              class="min-w-0 break-words text-neutral-800 dark:text-neutral-100"
              :dir="field.ltr ? 'ltr' : field.auto ? 'auto' : undefined"
              :class="field.mono ? 'font-mono text-xs' : ''"
            >
              {{ field.value }}
            </dd>
          </div>

          <div class="pt-1">
            <dt class="mb-1 text-xs font-medium text-neutral-500">
              {{ t('admin.backoffice.audit.detail_meta') }}
            </dt>
            <dd>
              <!--
                Interpolated as text, never markup: `meta` can carry a form
                title, a rejection reason or a database error string, none of
                which originate inside the console.
              -->
              <pre
                v-if="metaText"
                class="max-h-72 overflow-auto rounded-md bg-neutral-50 p-3 font-mono text-xs whitespace-pre-wrap text-neutral-700 dark:bg-neutral-900 dark:text-neutral-200"
                dir="ltr"
                data-testid="audit-detail-meta"
              >{{ metaText }}</pre>
              <p
                v-else
                class="text-xs text-neutral-400"
              >
                {{ t('admin.backoffice.audit.detail_meta_empty') }}
              </p>
            </dd>
          </div>
        </dl>
      </template>
    </UModal>

    <!--
      The visitor journey. This is the screen the whole expansion exists for:
      individually, "viewed pricing", "registered" and "created a form" are
      three unremarkable rows scattered across thousands; in order, against one
      browser, they are the story an operator is actually trying to read.
      Oldest first, because a journey read newest-first is read backwards.
    -->
    <USlideover
      v-model:open="isSessionOpen"
      :title="t('admin.backoffice.audit.session_title')"
      :description="sessionDescription"
      :ui="{ content: 'sm:max-w-xl' }"
    >
      <template #body>
        <div
          v-if="isSessionLoading"
          class="space-y-2"
        >
          <USkeleton
            v-for="n in 6"
            :key="n"
            class="h-12 w-full"
          />
        </div>
        <p
          v-else-if="sessionError"
          class="text-sm text-rose-600 dark:text-rose-400"
        >
          {{ t('admin.backoffice.audit.session_error') }}
        </p>
        <div
          v-else-if="!sessionEvents.length"
          class="text-sm text-neutral-500"
        >
          {{ t('admin.backoffice.audit.session_empty') }}
        </div>
        <ol
          v-else
          class="space-y-1"
          data-testid="audit-session-timeline"
        >
          <li
            v-for="(event, index) in sessionEvents"
            :key="event.id"
            class="flex gap-3 rounded-md px-2 py-1.5"
            :class="event.status === 'failure' ? 'bg-rose-50/70 dark:bg-rose-950/25' : ''"
          >
            <div class="flex flex-col items-center pt-1">
              <span
                class="size-2 shrink-0 rounded-full"
                :class="event.status === 'failure' ? 'bg-rose-500' : 'bg-primary-400'"
                aria-hidden="true"
              />
              <span
                v-if="index < sessionEvents.length - 1"
                class="mt-1 w-px flex-1 bg-neutral-200 dark:bg-neutral-700"
                aria-hidden="true"
              />
            </div>
            <div class="min-w-0 flex-1 pb-2">
              <div class="flex flex-wrap items-baseline gap-x-2">
                <span class="text-sm text-neutral-800 dark:text-neutral-100">
                  {{ actionLabel(event.action) }}
                </span>
                <span
                  class="font-mono text-[11px] text-neutral-400"
                  dir="ltr"
                >{{ absoluteTime(event.created_at) }}</span>
                <!--
                  The gap since the previous event. A three-second hop and a
                  forty-minute pause are entirely different behaviours and look
                  identical without it.
                -->
                <span
                  v-if="event.gap"
                  class="text-[11px] text-neutral-400"
                  dir="ltr"
                >+{{ event.gap }}</span>
              </div>
              <span
                v-if="event.url"
                class="block truncate font-mono text-[11px] text-neutral-500"
                dir="ltr"
                :title="event.url"
              >{{ shortUrl(event.url) }}</span>
              <span
                v-if="event.search_query"
                class="block truncate text-xs text-neutral-600 dark:text-neutral-300"
                dir="auto"
              >{{ event.search_query }}</span>
            </div>
          </li>
        </ol>
      </template>

      <template #footer>
        <div class="flex w-full items-center justify-between gap-2">
          <span
            class="truncate font-mono text-[11px] text-neutral-400"
            dir="ltr"
          >{{ activeSession }}</span>
          <UButton
            color="neutral"
            variant="outline"
            size="xs"
            icon="i-heroicons-funnel"
            data-testid="audit-session-filter"
            @click="filterBySession"
          >
            {{ t('admin.backoffice.audit.session_filter') }}
          </UButton>
        </div>
      </template>
    </USlideover>
  </div>
</template>

<script setup>
import BackofficeUserPhone from '~/components/backoffice/BackofficeUserPhone.vue'
import { userPhone } from '~/lib/backoffice/phone.js'
import { parseTimestamp } from '~/lib/timestamps.js'
import { fieldDir } from '~/lib/bidi.js'
import { computed, onMounted, ref, watch } from 'vue'
import { backofficeApi } from '~/api/backoffice'
import { useBackofficeAuditLogs, useBackofficeAuditSession } from '~/composables/query/useBackoffice.js'
import { withSortableHeaders } from '~/lib/backoffice/columns.js'
import {
  auditActionLabel,
  auditActorTypeLabel,
  auditCategoryColor,
  auditCategoryLabel,
  auditDateTime,
  auditDayOffset,
  auditDeviceLabel,
  auditDuration,
  auditFilterParams,
  auditMetaText,
  auditRelativeTime,
  auditRoleLabel,
  auditShortUrl,
  auditStatusLabel,
  auditTargetLink,
  auditTargetTypeLabel,
  matchAuditTargetType,
} from '~/lib/backoffice/audit.js'

definePageMeta({
  middleware: 'admin',
  layout: 'dashboard'
})

const { t, locale } = useI18n()

const defaultFilters = {
  q: '',
  category: 'all',
  /*
   * Page views are excluded on arrival.
   *
   * They outnumber everything else by orders of magnitude — one row per
   * navigation per visitor — so leaving them in would bury the handful of
   * events someone opening this screen is usually looking for under a wall of
   * "viewed /pricing". They are one switch or one segment away, and the switch
   * sits in the main filter row rather than behind "more filters" precisely
   * because this is a default that has to announce itself.
   */
  exclude_category: 'navigation',
  actor_id: 'all',
  actor_role: 'all',
  actor_type: 'all',
  action: 'all',
  target_type: 'all',
  target_id: '',
  workspace_id: '',
  session_id: '',
  ip: '',
  country: 'all',
  device: 'all',
  url: '',
  search_query: '',
  has_search: '',
  status: 'all',
  from: '',
  to: '',
  sort: 'newest',
  page: 1,
  per_page: 50,
}

const { filters, params, isFiltered, reset } = useBackofficeFilters(defaultFilters, {
  // Every free-text box, or each keystroke is a query against a table that is
  // now the largest in the database.
  debounceKeys: ['q', 'target_id', 'url', 'search_query', 'ip', 'session_id'],
})

/**
 * "Hide page views" is a switch in the UI and a category exclusion on the wire.
 *
 * Modelled on top of `exclude_category` rather than as a filter of its own so
 * it stays in the shared filter state — which is what makes it survive a
 * reload and appear in a shared URL, so a link to a filtered view reproduces
 * what the sender was actually looking at.
 */
const hidePageViews = computed({
  get: () => String(filters.exclude_category || '').split(',').includes('navigation'),
  set: (value) => {
    filters.exclude_category = value ? 'navigation' : ''
    filters.page = 1
  },
})

/*
 * Asking for a category while also excluding it returns nothing, and the
 * filter bar would look entirely reasonable while it happened. Selecting a
 * category is the more specific instruction, so it wins — and clearing the
 * exclusion here rather than at the point of sending it keeps the switch
 * showing what is actually being applied.
 */
watch(() => filters.category, (category) => {
  if (!category || category === 'all') return
  if (!String(filters.exclude_category || '').split(',').includes(category)) return

  filters.exclude_category = String(filters.exclude_category)
    .split(',')
    .filter((entry) => entry && entry !== category)
    .join(',')
})

/**
 * The endpoint speaks instants; the filter bar speaks calendar days, and `all`
 * is the console's stand-in for "no opinion". Both are translated here rather
 * than in the URL, so a filtered view stays shareable exactly as the operator
 * left it.
 */
const apiParams = computed(() => auditFilterParams(params.value))

// Declared before the query: the interval is read as the query is created.
const autoRefresh = ref(false)

const { data, isLoading, isFetching, error, refetch } = useBackofficeAuditLogs(apiParams, {
  refetchInterval: computed(() => (autoRefresh.value ? 30000 : false)),
  refetchIntervalInBackground: false,
})

/**
 * Filter vocabularies come from the endpoint. Action used to be a free-text box
 * matched exactly server-side, so typing `user` — a prefix of six real actions —
 * returned nothing at all and read as an empty log.
 */
const facets = computed(() => data.value?.meta?.facets || {})

const auditRows = computed(() => data.value?.data || [])

const actorOptions = computed(() => [
  { label: t('admin.backoffice.audit.filter_actor_all'), value: 'all' },
  ...(facets.value.actors || []).map((actor) => ({
    label: actor.name || actor.email || `#${actor.id}`,
    value: String(actor.id),
  })),
])

const roleOptions = computed(() => [
  { label: t('admin.backoffice.audit.filter_role_all'), value: 'all' },
  { label: roleLabel('admin'), value: 'admin' },
  { label: roleLabel('moderator'), value: 'moderator' },
])

const actionOptions = computed(() => [
  { label: t('admin.backoffice.audit.filter_action_all'), value: 'all' },
  ...(facets.value.actions || []).map((action) => ({
    label: actionLabel(action),
    value: action,
  })),
])

/**
 * Categories come from the facets so the list only ever offers drawers that
 * have something in them — an empty option is a filter that reads as broken.
 */
const categoryOptions = computed(() => [
  { label: t('admin.backoffice.audit.filter_category_all'), value: 'all' },
  ...(facets.value.categories || []).map((category) => ({
    label: categoryLabel(category),
    value: category,
  })),
])

const actorTypeOptions = computed(() => [
  { label: t('admin.backoffice.audit.filter_actor_type_all'), value: 'all' },
  ...['admin', 'moderator', 'user', 'guest', 'system'].map((type) => ({
    label: actorTypeLabel(type),
    value: type,
  })),
])

const deviceOptions = computed(() => [
  { label: t('admin.backoffice.audit.filter_device_all'), value: 'all' },
  ...(facets.value.devices || []).map((device) => ({
    label: deviceLabel(device),
    value: device,
  })),
])

const countryOptions = computed(() => [
  { label: t('admin.backoffice.audit.filter_country_all'), value: 'all' },
  ...(facets.value.countries || []).map((country) => ({ label: country, value: country })),
])

const stats = computed(() => data.value?.meta?.stats || {})

/**
 * The summary strip. Only categories that actually have rows get a tile, so the
 * strip describes this log rather than the set of categories the code knows
 * about — and it shrinks as filters narrow, which is the feedback that tells an
 * operator their filter did what they meant.
 */
const statTiles = computed(() => {
  const byCategory = stats.value.by_category || {}
  const entries = Object.entries(byCategory)
  if (!entries.length) return []

  const tiles = [
    {
      id: 'total',
      label: t('admin.backoffice.audit.stat_total'),
      value: formatCount(stats.value.total),
      active: false,
      onClick: () => { filters.category = 'all' },
    },
  ]

  if (stats.value.failures) {
    tiles.push({
      id: 'failures',
      label: t('admin.backoffice.audit.stat_failures'),
      value: formatCount(stats.value.failures),
      emphasis: true,
      active: filters.status === 'failure',
      onClick: () => { filters.status = filters.status === 'failure' ? 'all' : 'failure' },
    })
  }

  tiles.push({
    id: 'sessions',
    label: t('admin.backoffice.audit.stat_sessions'),
    value: formatCount(stats.value.sessions),
    active: false,
    onClick: () => {},
  })

  // Biggest first: the long tail is what an operator is usually hunting for,
  // and it is easier to spot at the end of an ordered list than in a set
  // ordered by however the database returned the groups.
  const sorted = entries.sort(([, a], [, b]) => Number(b) - Number(a)).slice(0, 3)

  for (const [category, count] of sorted) {
    tiles.push({
      id: `cat-${category}`,
      label: categoryLabel(category),
      value: formatCount(count),
      active: filters.category === category,
      onClick: () => {
        filters.category = filters.category === category ? 'all' : category
        filters.page = 1
      },
    })
  }

  return tiles
})

function formatCount(value) {
  const number = Number(value)
  if (!Number.isFinite(number)) return '—'
  return new Intl.NumberFormat('en-US').format(number)
}

const targetTypeOptions = computed(() => {
  const reported = facets.value.target_types || []
  const options = reported.map((type) => ({ label: targetTypeLabel(type), value: type }))

  // A deep link can carry a spelling the current page of facets does not list
  // (`App\Models\User`, or a type with no rows left). Keeping the live value in
  // the list is what stops the control reading as "all target types" while the
  // log behind it is scoped to one.
  const current = filters.target_type
  if (current && current !== 'all' && !reported.includes(current)) {
    options.unshift({ label: targetTypeLabel(current), value: current })
  }

  return [{ label: t('admin.backoffice.audit.filter_target_all'), value: 'all' }, ...options]
})

/**
 * Canonicalise a linked-in target type onto the spelling the endpoint reports,
 * so `/admin/audit?target_type=User` and the `user` option are the same thing
 * to the select, to `isFiltered`, and to the URL an operator then shares on.
 */
watch(
  () => [filters.target_type, facets.value.target_types],
  ([current, reported]) => {
    if (!current || current === 'all' || !reported?.length) return
    if (reported.includes(current)) return

    const canonical = matchAuditTargetType(current, reported)
    if (canonical) filters.target_type = canonical
  },
  { immediate: true },
)

/**
 * "Everything that has been done to this account" is the reason the deep link
 * from the users tab exists, and a log that is quietly showing one entity while
 * looking like the whole log is worse than no link at all — so say so, name the
 * entity where the rows let us, and offer a way back out that leaves the rest
 * of the filters alone.
 */
const targetScope = computed(() => {
  const type = filters.target_type && filters.target_type !== 'all' ? filters.target_type : ''
  const id = String(filters.target_id ?? '').trim()
  if (!type && !id) return null

  const match = auditRows.value.find((row) => {
    const target = row?.target
    if (!target) return false
    if (id && String(target.id ?? '') !== id) return false
    if (type && matchAuditTargetType(type, [target.raw_type]) === '') return false
    return true
  })?.target || null

  return {
    type,
    id,
    typeLabel: targetTypeLabel(type || match?.raw_type),
    name: match?.state === 'found' ? match.label : '',
    link: match ? auditTargetLink(match) : null,
    missing: Boolean(match) && match.state === 'missing',
  }
})

const scopeText = computed(() => {
  const scope = targetScope.value
  if (!scope) return ''

  if (scope.type && scope.id) {
    return t('admin.backoffice.audit.scope_type_id', { type: scope.typeLabel, id: scope.id })
  }

  return scope.type
    ? t('admin.backoffice.audit.scope_type', { type: scope.typeLabel })
    : t('admin.backoffice.audit.scope_id', { id: scope.id })
})

function clearTargetScope() {
  filters.target_type = 'all'
  filters.target_id = ''
  filters.page = 1
}

const statusOptions = computed(() => [
  { label: t('admin.backoffice.audit.status_all'), value: 'all' },
  { label: statusLabel('success'), value: 'success' },
  { label: statusLabel('failure'), value: 'failure' },
])

const sortOptions = computed(() => [
  { label: t('admin.backoffice.list.sort_newest'), value: 'newest' },
  { label: t('admin.backoffice.list.sort_oldest'), value: 'oldest' },
  { label: t('admin.backoffice.audit.sort_action'), value: 'action' },
  { label: t('admin.backoffice.audit.sort_action_desc'), value: 'action_desc' },
  { label: t('admin.backoffice.audit.sort_category'), value: 'category' },
  { label: t('admin.backoffice.audit.sort_category_desc'), value: 'category_desc' },
])

const columns = computed(() => [
  { accessorKey: 'created_at', header: t('admin.backoffice.audit.col_when'), sort: { asc: 'oldest', desc: 'newest' }, alwaysVisible: true },
  { accessorKey: 'category', header: t('admin.backoffice.audit.col_category'), sort: { asc: 'category', desc: 'category_desc' } },
  { accessorKey: 'actor', header: t('admin.backoffice.audit.col_actor') },
  { accessorKey: 'action', header: t('admin.backoffice.audit.col_action'), sort: { asc: 'action', desc: 'action_desc' } },
  { accessorKey: 'url', header: t('admin.backoffice.audit.col_url') },
  { accessorKey: 'target', header: t('admin.backoffice.audit.col_target') },
  { accessorKey: 'session', header: t('admin.backoffice.audit.col_session') },
  { accessorKey: 'status', header: t('admin.backoffice.audit.col_status'), alwaysVisible: true },
  { accessorKey: 'ip', header: t('admin.backoffice.audit.col_ip') },
  { id: 'details', header: t('admin.backoffice.audit.col_details'), alwaysVisible: true },
])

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
} = useBackofficeTablePrefs('audit', columns)

onMounted(loadPrefs)

const tableColumns = computed(() => withSortableHeaders(columns.value, {
  current: () => filters.sort,
  onSort: (key) => {
    filters.sort = key || 'newest'
  },
}))

/**
 * A failure is the highest-signal row on this screen, so it is marked three
 * ways — tinted row, solid badge, warning glyph beside the timestamp — and
 * never by colour alone.
 *
 * `UTable` reads `meta` once, when it builds its TanStack instance, so this has
 * to stay a stable object whose function reads the row at render time.
 */
const tableMeta = {
  class: {
    tr: (row) => (row.original?.status === 'failure'
      ? 'bg-rose-50/70 dark:bg-rose-950/25'
      : ''),
  },
}

const segments = computed(() => [
  {
    id: 'failures',
    label: t('admin.backoffice.audit.status_failure'),
    icon: 'i-heroicons-exclamation-triangle',
    patch: { status: 'failure' },
  },
  {
    id: 'logins',
    label: t('admin.backoffice.audit.seg_auth'),
    icon: 'i-heroicons-key',
    patch: { category: 'auth' },
  },
  {
    id: 'security',
    label: t('admin.backoffice.audit.seg_security'),
    icon: 'i-heroicons-shield-exclamation',
    patch: { category: 'security' },
  },
  {
    id: 'forms',
    label: t('admin.backoffice.audit.seg_forms'),
    icon: 'i-heroicons-document-text',
    patch: { category: 'form' },
  },
  {
    id: 'billing',
    label: t('admin.backoffice.audit.seg_billing'),
    icon: 'i-heroicons-credit-card',
    patch: { category: 'billing' },
  },
  {
    id: 'pageviews',
    label: t('admin.backoffice.audit.seg_page_views'),
    icon: 'i-heroicons-eye',
    patch: { category: 'navigation', exclude_category: '' },
  },
  {
    id: 'searches',
    label: t('admin.backoffice.audit.seg_searches'),
    icon: 'i-heroicons-magnifying-glass',
    patch: { has_search: '1' },
  },
  {
    id: 'guests',
    label: t('admin.backoffice.audit.seg_guests'),
    icon: 'i-heroicons-user-circle',
    patch: { actor_type: 'guest' },
  },
  {
    id: 'admin',
    label: t('admin.backoffice.audit.seg_admin'),
    icon: 'i-heroicons-wrench-screwdriver',
    patch: { category: 'admin' },
  },
  {
    id: 'today',
    label: t('admin.backoffice.audit.seg_today'),
    icon: 'i-heroicons-clock',
    patch: { from: auditDayOffset(0), to: '' },
  },
  {
    id: '7d',
    label: t('admin.backoffice.audit.seg_7d'),
    icon: 'i-heroicons-calendar-days',
    patch: { from: auditDayOffset(6), to: '' },
  },
  {
    id: '30d',
    label: t('admin.backoffice.audit.seg_30d'),
    icon: 'i-heroicons-calendar',
    patch: { from: auditDayOffset(29), to: '' },
  },
])

function applySegment(segment) {
  const isActive = Object.entries(segment.patch).every(
    ([key, value]) => String(filters[key] ?? '') === String(value),
  )

  for (const [key, value] of Object.entries(segment.patch)) {
    filters[key] = isActive ? defaultFilters[key] : value
  }
}

const showMoreFilters = ref(false)
const isDetailOpen = ref(false)
const selected = ref(null)

function openDetail(row) {
  selected.value = row
  isDetailOpen.value = true
}

/*
 * -------------------------------------------------------------------------
 * Visitor journey
 * -------------------------------------------------------------------------
 */

const activeSession = ref('')
const isSessionOpen = ref(false)

const {
  data: sessionData,
  isLoading: isSessionLoading,
  error: sessionError,
} = useBackofficeAuditSession(activeSession)

/**
 * `activeSession` is deliberately never cleared when the drawer closes.
 * Clearing it would disable the query mid-close-animation, flashing the empty
 * state on the way out, and would throw away a cache entry an operator
 * comparing two visitors is about to ask for again.
 */
function openSession(sessionId) {
  if (!sessionId) return
  activeSession.value = sessionId
  isSessionOpen.value = true
}

/**
 * The journey, with the gap since the previous event folded into each row.
 * A three-second hop and a forty-minute pause are entirely different
 * behaviours and are indistinguishable from timestamps alone at a glance.
 */
const sessionEvents = computed(() => {
  const rows = sessionData.value?.data || []
  let previous = null

  return rows.map((row) => {
    const at = parseTimestamp(row.created_at)?.getTime()
    const gap = previous && Number.isFinite(at) ? auditDuration(at - previous) : ''
    if (Number.isFinite(at)) previous = at

    return { ...row, gap }
  })
})

const sessionDescription = computed(() => {
  const meta = sessionData.value?.meta
  if (!meta) return ''

  return t('admin.backoffice.audit.session_summary', {
    count: sessionEvents.value.length,
    from: absoluteTime(meta.started_at),
    to: absoluteTime(meta.ended_at),
  })
})

/**
 * Pin the whole list to this visitor. The drawer answers "what did they do";
 * this hands the session to the filter bar so the operator can then cross it
 * with a date range, a status, or an export.
 */
function filterBySession() {
  filters.session_id = activeSession.value
  filters.exclude_category = ''
  filters.page = 1
  isSessionOpen.value = false
}

function filterByIp(ip) {
  if (!ip) return
  filters.ip = ip
  filters.page = 1
}

const metaText = computed(() => auditMetaText(selected.value?.meta))

const detailFields = computed(() => {
  const row = selected.value
  if (!row) return []

  const target = row.target

  return [
    {
      label: t('admin.backoffice.audit.col_when'),
      value: [absoluteTime(row.created_at), relativeTime(row.created_at)].filter(Boolean).join(' · '),
    },
    {
      label: t('admin.backoffice.audit.col_actor'),
      value: [
        actorName(row),
        row.actor?.email,
        row.actor_role ? roleLabel(row.actor_role) : actorTypeLabel(row.actor_type),
        row.actor?.deleted ? t('admin.backoffice.audit.actor_deleted') : '',
      ].filter(Boolean).join(' · '),
    },
    ...(row.impersonator_id
      ? [{
        label: t('admin.backoffice.audit.detail_impersonator'),
        value: `#${row.impersonator_id}`,
        ltr: true,
        mono: true,
      }]
      : []),
    {
      label: t('admin.backoffice.audit.col_category'),
      value: `${categoryLabel(row.category)} · ${row.category || ''}`,
    },
    {
      label: t('admin.backoffice.audit.col_action'),
      value: `${actionLabel(row.action)} · ${row.action || ''}`,
    },
    ...(row.url
      ? [{ label: t('admin.backoffice.audit.col_url'), value: row.url, ltr: true, mono: true }]
      : []),
    ...(row.referrer
      ? [{ label: t('admin.backoffice.audit.detail_referrer'), value: row.referrer, ltr: true, mono: true }]
      : []),
    ...(row.search_query
      ? [{ label: t('admin.backoffice.audit.filter_search'), value: row.search_query, auto: true }]
      : []),
    ...(row.route || row.method
      ? [{
        label: t('admin.backoffice.audit.detail_route'),
        value: [row.method, row.route].filter(Boolean).join(' '),
        ltr: true,
        mono: true,
      }]
      : []),
    {
      label: t('admin.backoffice.audit.col_target'),
      value: target
        ? [
          targetName(target),
          targetTypeLabel(target.raw_type),
          target.id ? `#${target.id}` : '',
          targetNotice(target),
        ].filter(Boolean).join(' · ')
        : t('admin.backoffice.audit.target_none'),
    },
    {
      label: t('admin.backoffice.audit.col_status'),
      value: statusLabel(row.status),
    },
    ...(row.summary ? [{ label: t('admin.backoffice.audit.detail_summary'), value: row.summary }] : []),
    ...(row.detail && row.detail !== row.summary
      ? [{ label: t('admin.backoffice.audit.detail_note'), value: row.detail, auto: true }]
      : []),
    {
      label: t('admin.backoffice.audit.detail_ip'),
      value: [row.ip, row.country].filter(Boolean).join(' · ') || '—',
      ltr: true,
      mono: true,
    },
    {
      label: t('admin.backoffice.audit.detail_device'),
      value: [deviceLabel(row.device), row.browser, row.platform].filter(Boolean).join(' · ') || '—',
      ltr: true,
    },
    ...(row.duration_ms
      ? [{ label: t('admin.backoffice.audit.detail_duration'), value: auditDuration(row.duration_ms), ltr: true }]
      : []),
    ...(row.session_id
      ? [{ label: t('admin.backoffice.audit.filter_session'), value: row.session_id, ltr: true, mono: true }]
      : []),
    ...(row.workspace_id
      ? [{ label: t('admin.backoffice.audit.detail_workspace'), value: `#${row.workspace_id}`, ltr: true, mono: true }]
      : []),
    {
      label: t('admin.backoffice.audit.detail_user_agent'),
      value: row.user_agent || '—',
      ltr: true,
      mono: true,
    },
    {
      label: t('admin.backoffice.audit.detail_entry_id'),
      value: String(row.id ?? '—'),
      ltr: true,
      mono: true,
    },
  ]
})

const { run: runExport, isExporting, progress: exportProgress } = useBackofficeExport({
  fetchPage: (query) => backofficeApi.auditLogs(query),
  columns: () => [
    { label: t('admin.backoffice.audit.col_when'), value: (row) => row.created_at || '' },
    { label: t('admin.backoffice.audit.col_category'), value: (row) => row.category || '' },
    { label: t('admin.backoffice.audit.col_actor'), value: (row) => row.actor?.email || row.actor?.name || row.actor_id || '' },
    { label: t('admin.backoffice.audit.filter_actor_type'), value: (row) => actorTypeLabel(row.actor_type) },
    { label: t('admin.backoffice.audit.filter_role'), value: (row) => roleLabel(row.actor_role) },
    { label: t('admin.backoffice.audit.col_action'), value: (row) => row.action || '' },
    { label: t('admin.backoffice.audit.col_url'), value: (row) => row.url || '' },
    { label: t('admin.backoffice.audit.filter_search'), value: (row) => row.search_query || '' },
    { label: t('admin.backoffice.audit.detail_referrer'), value: (row) => row.referrer || '' },
    {
      label: t('admin.backoffice.audit.col_target'),
      value: (row) => (row.target
        ? [targetTypeLabel(row.target.raw_type), targetName(row.target)].filter(Boolean).join(' — ')
        : ''),
    },
    { label: t('admin.backoffice.audit.col_target_phone'), value: (row) => userPhone(row.target) },
    { label: t('admin.backoffice.audit.col_status'), value: (row) => statusLabel(row.status) },
    { label: t('admin.backoffice.audit.col_summary'), value: (row) => rowNote(row) },
    { label: t('admin.backoffice.audit.col_ip'), value: (row) => row.ip || '' },
    { label: t('admin.backoffice.audit.filter_country'), value: (row) => row.country || '' },
    { label: t('admin.backoffice.audit.filter_device'), value: (row) => row.device || '' },
    { label: t('admin.backoffice.audit.filter_session'), value: (row) => row.session_id || '' },
    { label: t('admin.backoffice.audit.detail_duration'), value: (row) => (row.duration_ms ?? '') },
    { label: t('admin.backoffice.audit.detail_user_agent'), value: (row) => row.user_agent || '' },
    { label: t('admin.backoffice.audit.detail_meta'), value: (row) => auditMetaText(row.meta).replace(/\s+/g, ' ') },
  ],
  filename: 'formy-audit-log',
  onWarn: (cap) => useAlert().warning(t('admin.backoffice.table.export_truncated', { count: cap })),
})

function exportCsv() {
  runExport(apiParams.value)
    .then((result) => {
      if (result) useAlert().success(t('admin.backoffice.table.export_done', { count: result.rows }))
    })
    .catch((error) => {
      useAlert().error(error?.data?.message || t('admin.backoffice.table.export_error'))
    })
}

function actionLabel(action) {
  return auditActionLabel(t, action)
}

function statusLabel(status) {
  return auditStatusLabel(t, status)
}

function roleLabel(role) {
  return auditRoleLabel(t, role)
}

function targetTypeLabel(type) {
  return auditTargetTypeLabel(t, type)
}

function categoryLabel(category) {
  return auditCategoryLabel(t, category)
}

function categoryColor(category) {
  return auditCategoryColor(category)
}

function actorTypeLabel(type) {
  return auditActorTypeLabel(t, type)
}

function deviceLabel(device) {
  return auditDeviceLabel(t, device)
}

function shortUrl(url) {
  return auditShortUrl(url)
}

/**
 * The actor's display name, falling back through the snapshot to an explicit
 * "guest". A blank cell would read as missing data on the very rows — signed-out
 * visitors — that the log was expanded to capture.
 */
function actorName(row) {
  if (row?.actor?.name) return row.actor.name
  if (row?.actor?.email) return row.actor.email
  if (row?.actor_type === 'guest') return t('admin.backoffice.audit.actor_guest')
  if (row?.actor_type === 'system') return t('admin.backoffice.audit.actor_system')
  return t('admin.backoffice.audit.actor_unknown')
}

/** Browser and platform on one line, skipping whichever the UA did not reveal. */
function deviceText(row) {
  return [row?.browser, row?.platform].filter(Boolean).join(' · ')
}

function statusColor(status) {
  if (status === 'failure') return 'error'
  if (status === 'success') return 'success'
  return 'neutral'
}

function statusIcon(status) {
  if (status === 'failure') return 'i-heroicons-x-circle'
  if (status === 'success') return 'i-heroicons-check-circle'
  return 'i-heroicons-question-mark-circle'
}

/**
 * Never a bare id, never `undefined`: a target that has since been deleted
 * still has to say what it was.
 */
function targetName(target) {
  if (!target) return t('admin.backoffice.audit.target_none')
  if (target.label) return target.label
  if (target.reference) return target.reference
  if (target.id) return `${targetTypeLabel(target.raw_type)} #${target.id}`
  return targetTypeLabel(target.raw_type)
}

function targetNotice(target) {
  if (!target) return ''
  if (target.state === 'missing') return t('admin.backoffice.audit.target_deleted')
  if (target.state === 'unknown') return t('admin.backoffice.audit.target_unresolved')
  if (target.trashed) return t('admin.backoffice.audit.target_trashed')
  return ''
}

function targetNoticeHint(target) {
  return target?.state === 'missing' ? t('admin.backoffice.audit.target_deleted_hint') : ''
}

function targetLink(target) {
  return auditTargetLink(target)
}

function rowNote(row) {
  return row?.summary || row?.detail || ''
}

function relativeTime(iso) {
  return auditRelativeTime(iso, {
    locale: locale.value,
    justNow: t('admin.backoffice.audit.just_now'),
  })
}

function absoluteTime(iso) {
  return auditDateTime(iso)
}
</script>
