<template>
  <div class="space-y-6">
    <div
      v-if="isLoading && !form"
      class="space-y-3"
    >
      <USkeleton class="h-24 rounded-lg" />
      <USkeleton class="h-32 rounded-lg" />
      <USkeleton class="h-96 rounded-lg" />
    </div>

    <!--
      A missing slug is an answer, not a failure: it ends the operator's search
      instead of leaving them staring at a spinner or a generic red box.
    -->
    <UCard
      v-else-if="isNotFound"
      data-testid="form-not-found"
    >
      <div class="flex flex-col items-center gap-3 py-8 text-center">
        <UIcon
          name="i-heroicons-document-magnifying-glass"
          class="size-10 text-neutral-400"
          aria-hidden="true"
        />
        <h1 class="text-lg font-semibold text-neutral-900 dark:text-neutral-100">
          {{ t('admin.backoffice.form_view.not_found_title') }}
        </h1>
        <p class="max-w-md text-sm text-neutral-500">
          {{ t('admin.backoffice.form_view.not_found_body', { slug: String(slug) }) }}
        </p>
        <UButton
          to="/admin/forms"
          color="primary"
          variant="soft"
          icon="i-heroicons-arrow-uturn-left"
        >
          {{ t('admin.backoffice.form_view.back') }}
        </UButton>
      </div>
    </UCard>

    <UCard
      v-else-if="isOrphaned"
      data-testid="form-orphaned"
    >
      <div class="flex flex-col gap-3">
        <div class="flex items-start gap-3">
          <UIcon
            name="i-heroicons-exclamation-triangle"
            class="mt-0.5 size-6 shrink-0 text-amber-500"
            aria-hidden="true"
          />
          <div class="min-w-0">
            <h1 class="text-lg font-semibold text-neutral-900 dark:text-neutral-100">
              {{ t('admin.backoffice.form_view.orphan_title') }}
            </h1>
            <p class="text-sm text-neutral-500">
              {{ t('admin.backoffice.form_view.orphan_body') }}
            </p>
          </div>
        </div>
        <dl class="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
          <div class="min-w-0">
            <dt class="text-neutral-500">
              {{ t('admin.backoffice.forms.col_title') }}
            </dt>
            <dd class="break-words">
              {{ orphanDetails.title || t('admin.backoffice.forms.untitled') }}
            </dd>
          </div>
          <div class="min-w-0">
            <dt class="text-neutral-500">
              {{ t('admin.backoffice.forms.col_slug') }}
            </dt>
            <dd
              class="font-mono text-xs"
              dir="ltr"
            >
              {{ orphanDetails.slug }}
            </dd>
          </div>
          <div class="min-w-0">
            <dt class="text-neutral-500">
              {{ t('admin.backoffice.form_view.meta_workspace') }}
            </dt>
            <dd
              class="font-mono text-xs"
              dir="ltr"
            >
              #{{ orphanDetails.workspace_id ?? '—' }}
            </dd>
          </div>
          <div class="min-w-0">
            <dt class="text-neutral-500">
              {{ t('admin.backoffice.form_view.meta_creator') }}
            </dt>
            <dd
              class="font-mono text-xs"
              dir="ltr"
            >
              #{{ orphanDetails.creator_id ?? '—' }}
            </dd>
          </div>
        </dl>
      </div>
    </UCard>

    <UAlert
      v-else-if="error"
      color="error"
      variant="subtle"
      :title="t('admin.backoffice.form_view.error_title')"
      :description="errorMessage"
      :actions="[{ label: t('admin.backoffice.list.retry'), color: 'error', variant: 'soft', onClick: () => refetch() }]"
    />

    <template v-else-if="form">
      <UAlert
        v-if="admin.state?.deleted_at"
        icon="i-heroicons-trash"
        color="error"
        variant="subtle"
        :title="t('admin.backoffice.form_view.deleted_title')"
        :description="t('admin.backoffice.form_view.deleted_body', { date: formatRecordDateTime(admin.state.deleted_at) })"
      />

      <UAlert
        v-if="cloneResult"
        data-testid="clone-result"
        role="status"
        aria-live="polite"
        icon="i-heroicons-check-circle"
        color="success"
        variant="subtle"
        :title="t('admin.backoffice.form_view.clone_success')"
        :description="cloneResult.title || cloneResult.slug"
        :actions="[{ label: t('admin.backoffice.form_view.clone_open_copy'), color: 'success', variant: 'soft', onClick: openClone }]"
      />

      <section class="overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-sm shadow-neutral-950/5 dark:border-neutral-800 dark:bg-neutral-950">
        <div class="flex flex-col gap-4 p-5 sm:p-6">
          <div class="flex flex-wrap items-start justify-between gap-3">
            <div class="min-w-0">
              <h1 class="break-words text-xl font-semibold text-neutral-900 dark:text-neutral-100">
                <span v-if="hasTitle">{{ form.title }}</span>
                <span
                  v-else
                  class="italic text-neutral-500"
                >{{ t('admin.backoffice.forms.untitled') }}</span>
              </h1>
              <!--
                The three facts an operator has to restate to anyone they
                escalate to, each one click from the clipboard. Retyping a slug
                or a uuid by eye is how the wrong record gets investigated.
              -->
              <div class="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
                <button
                  v-for="identifier in identifiers"
                  :key="identifier.id"
                  type="button"
                  class="group flex min-h-11 max-w-full items-center gap-1 rounded-lg px-1 text-xs text-neutral-500 outline-none hover:text-primary-600 focus-visible:ring-2 focus-visible:ring-primary-500 dark:hover:text-primary-400"
                  :data-testid="`copy-${identifier.id}`"
                  :aria-label="t('admin.backoffice.form_view.copy_labelled', { label: identifier.label })"
                  @click="copyValue(identifier.value)"
                >
                  <span
                    class="truncate font-mono"
                    dir="ltr"
                  >{{ identifier.display }}</span>
                  <UIcon
                    name="i-heroicons-clipboard-document"
                    class="size-3 shrink-0 opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
                    aria-hidden="true"
                  />
                </button>
              </div>
            </div>
            <div class="flex shrink-0 flex-col items-start gap-1">
              <div class="flex flex-wrap items-center gap-1.5">
                <UBadge
                  data-testid="detail-status"
                  :color="statusMeta.color"
                  variant="subtle"
                  size="sm"
                >
                  {{ statusMeta.label }}
                </UBadge>
                <!--
                  How the form came to exist, stated on the record header rather
                  than only inside the AI tab. It is the first thing asked about
                  a form nobody recognises, and it changes how the rest of the
                  page is read.
                -->
                <UBadge
                  data-testid="detail-origin"
                  :color="originChip.color"
                  variant="subtle"
                  size="sm"
                  :class="originChip.class"
                  :title="originChip.hint"
                >
                  <UIcon
                    :name="originChip.icon"
                    class="size-3"
                    aria-hidden="true"
                  />
                  {{ originChip.label }}
                </UBadge>
              </div>
              <span
                v-if="statusMeta.hint"
                class="text-xs text-neutral-500"
              >{{ statusMeta.hint }}</span>
            </div>
          </div>

          <div
            ref="headerActions"
            class="flex flex-wrap items-center gap-2 border-t border-neutral-100 pt-4 dark:border-neutral-800"
          >
            <UButton
              data-testid="clone-open"
              :disabled="isCloning"
              variant="solid"
              color="primary"
              icon="i-heroicons-document-duplicate"
              @click="openCloneModal"
            >
              {{ t('admin.backoffice.form_view.clone') }}
            </UButton>
            <UButton
              v-if="form.visibility === 'public' && !form.deleted_at && form.share_url"
              :to="form.share_url"
              target="_blank"
              rel="noopener"
              variant="outline"
              color="neutral"
              icon="i-heroicons-arrow-top-right-on-square"
            >
              {{ t('admin.backoffice.form_view.open_public') }}
            </UButton>
            <UDropdownMenu
              :items="moreActions"
              :content="{ align: 'end' }"
            >
              <UButton
                data-testid="form-more-actions"
                variant="ghost"
                color="neutral"
                icon="i-heroicons-ellipsis-horizontal"
                :aria-label="t('admin.backoffice.form_view.more_actions')"
              />
            </UDropdownMenu>
          </div>

          <dl class="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
            <div class="min-w-0">
              <dt class="text-neutral-500">
                {{ t('admin.backoffice.form_view.meta_workspace') }}
              </dt>
              <dd class="truncate">
                <NuxtLink
                  v-if="admin.ownership?.workspace?.name"
                  :to="`/admin/workspaces?q=${encodeURIComponent(admin.ownership.workspace.name)}`"
                  class="text-primary-600 hover:underline dark:text-primary-400"
                  :title="admin.ownership.workspace.name"
                >
                  {{ admin.ownership.workspace.name }}
                </NuxtLink>
                <span
                  v-else
                  class="text-neutral-500"
                >{{ t('admin.backoffice.form_view.meta_missing') }}</span>
                <NuxtLink
                  v-if="admin.ownership?.workspace?.id"
                  :to="`/admin/forms?workspace=${admin.ownership.workspace.id}`"
                  data-testid="workspace-forms-link"
                  class="block text-xs text-neutral-500 hover:underline"
                >
                  {{ t('admin.backoffice.form_view.meta_workspace_forms') }}
                </NuxtLink>
              </dd>
            </div>
            <div class="min-w-0">
              <dt class="text-neutral-500">
                {{ t('admin.backoffice.form_view.meta_creator') }}
              </dt>
              <dd class="truncate">
                <NuxtLink
                  v-if="admin.ownership?.creator?.email"
                  :to="`/admin/lookup?identifier=${encodeURIComponent(admin.ownership.creator.email)}`"
                  class="text-primary-600 hover:underline dark:text-primary-400"
                  :title="admin.ownership.creator.email"
                >
                  <span v-if="admin.ownership.creator.name">{{ admin.ownership.creator.name }} · </span>{{ admin.ownership.creator.email }}
                </NuxtLink>
                <span
                  v-else
                  class="text-neutral-500"
                >{{ t('admin.backoffice.form_view.meta_missing') }}</span>
              </dd>
            </div>
            <div>
              <dt class="text-neutral-500">
                {{ t('admin.backoffice.form_view.meta_created') }}
              </dt>
              <dd
                class="font-mono text-neutral-700 dark:text-neutral-300"
                dir="ltr"
              >
                {{ formatRecordDateTime(form.created_at) }}
              </dd>
            </div>
            <div>
              <dt class="text-neutral-500">
                {{ t('admin.backoffice.form_view.meta_updated') }}
              </dt>
              <dd
                class="font-mono text-neutral-700 dark:text-neutral-300"
                dir="ltr"
              >
                {{ formatRecordDateTime(form.updated_at) }}
              </dd>
            </div>
          </dl>
        </div>

        <dl
          class="grid grid-cols-2 divide-x divide-y divide-neutral-200 border-t border-neutral-200 bg-neutral-50/80 lg:grid-cols-4 lg:divide-y-0 dark:divide-neutral-800 dark:border-neutral-800 dark:bg-neutral-900/60"
          :aria-label="t('admin.backoffice.form_view.usage_title')"
        >
          <div class="min-w-0 p-4 sm:p-5">
            <dt class="flex items-center gap-2 text-xs font-medium text-neutral-500">
              <UIcon name="i-heroicons-eye" class="size-4 text-primary-500" aria-hidden="true" />
              {{ t('admin.backoffice.form_view.usage_views') }}
            </dt>
            <dd
              class="mt-2 text-xl font-semibold tabular-nums text-neutral-950 dark:text-neutral-50"
              data-testid="usage-metric-views"
            >
              {{ formatRecordNumber(usage.views ?? 0) }}
            </dd>
            <p class="mt-1 text-xs text-neutral-500">
              {{ t('admin.backoffice.form_view.usage_window', { days: usage.window_days ?? 30, count: formatRecordNumber(usage.window?.views ?? 0) }) }}
            </p>
          </div>
          <div class="min-w-0 p-4 sm:p-5">
            <dt class="flex items-center gap-2 text-xs font-medium text-neutral-500">
              <UIcon name="i-heroicons-inbox-arrow-down" class="size-4 text-emerald-500" aria-hidden="true" />
              {{ t('admin.backoffice.form_view.usage_submissions') }}
            </dt>
            <dd
              class="mt-2 text-xl font-semibold tabular-nums text-neutral-950 dark:text-neutral-50"
              data-testid="usage-metric-submissions"
            >
              {{ formatRecordNumber(usage.submissions ?? 0) }}
            </dd>
            <p class="mt-1 text-xs text-neutral-500">
              {{ t('admin.backoffice.form_view.usage_window', { days: usage.window_days ?? 30, count: formatRecordNumber(usage.window?.submissions ?? 0) }) }}
            </p>
          </div>
          <div class="min-w-0 p-4 sm:p-5">
            <dt class="flex items-center gap-2 text-xs font-medium text-neutral-500">
              <UIcon name="i-heroicons-chart-bar" class="size-4 text-neutral-400" aria-hidden="true" />
              {{ t('admin.backoffice.form_view.usage_completion') }}
            </dt>
            <dd
              class="mt-2 text-xl font-semibold tabular-nums text-neutral-950 dark:text-neutral-50"
              data-testid="usage-metric-completion"
            >
              {{ usage.completion_rate === null || usage.completion_rate === undefined
                ? '—'
                : `${formatRecordNumber(usage.completion_rate)}%` }}
            </dd>
          </div>
          <div class="min-w-0 p-4 sm:p-5">
            <dt class="flex items-center gap-2 text-xs font-medium text-neutral-500">
              <UIcon name="i-heroicons-clock" class="size-4 text-neutral-400" aria-hidden="true" />
              {{ t('admin.backoffice.form_view.usage_last') }}
            </dt>
            <dd
              class="mt-2 text-xl font-semibold text-neutral-950 dark:text-neutral-50"
              data-testid="usage-metric-last"
            >
              {{ usage.last_submission_at ? formatRecordDay(usage.last_submission_at) : t('admin.backoffice.form_view.usage_never') }}
            </dd>
            <p
              v-if="usage.last_submission_at"
              class="mt-1 text-xs text-neutral-500"
            >
              {{ t('admin.backoffice.form_view.usage_last_hint', { time: formatRecordTime(usage.last_submission_at) }) }}
            </p>
          </div>
        </dl>
      </section>

      <div class="grid items-start gap-4 lg:grid-cols-[13rem_minmax(0,1fr)] xl:gap-6">
        <aside class="sticky top-4 z-10">
          <details class="group rounded-xl border border-neutral-200 bg-white shadow-sm shadow-neutral-950/5 lg:hidden dark:border-neutral-800 dark:bg-neutral-950">
            <summary class="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-xl px-3 py-2 text-sm font-medium text-neutral-800 outline-none focus-visible:ring-2 focus-visible:ring-primary-500 dark:text-neutral-200">
              <UIcon
                name="i-heroicons-list-bullet"
                class="size-4 shrink-0 text-neutral-400"
                aria-hidden="true"
              />
              <span class="grow">{{ t('admin.backoffice.form_view.sections_jump') }}</span>
              <span class="truncate text-neutral-500">{{ activeSectionLabel }}</span>
              <UIcon
                name="i-heroicons-chevron-down"
                class="size-4 shrink-0 text-neutral-400 transition-transform group-open:rotate-180"
                aria-hidden="true"
              />
            </summary>
            <nav
              class="grid border-t border-neutral-200 p-1.5 dark:border-neutral-800"
              :aria-label="t('admin.backoffice.form_view.sections')"
            >
              <button
                v-for="section in recordSections"
                :key="section.id"
                type="button"
                class="flex min-h-11 items-center gap-2 rounded-lg px-3 py-2 text-start text-sm font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-primary-500"
                :class="activeSection === section.id
                  ? 'bg-primary-50 text-primary-800 dark:bg-primary-950/50 dark:text-primary-200'
                  : 'text-neutral-600 hover:bg-neutral-50 hover:text-neutral-950 dark:text-neutral-400 dark:hover:bg-neutral-900 dark:hover:text-neutral-100'"
                :aria-current="activeSection === section.id ? 'location' : undefined"
                :data-testid="`form-section-mobile-link-${section.id}`"
                @click="scrollToSection(section.id, { closeMobileIndex: true })"
              >
                <UIcon
                  :name="section.icon"
                  class="size-4 shrink-0"
                  aria-hidden="true"
                />
                <span class="grow">{{ section.label }}</span>
                <span
                  v-if="section.count !== null"
                  class="font-mono text-xs tabular-nums text-neutral-400"
                  dir="ltr"
                >{{ formatRecordNumber(section.count) }}</span>
                <UBadge
                  v-if="section.leadCount"
                  color="warning"
                  variant="subtle"
                  size="sm"
                >
                  {{ t('admin.backoffice.form_view.ai_leads_count', { count: formatRecordNumber(section.leadCount) }) }}
                </UBadge>
              </button>
            </nav>
          </details>
          <nav
            class="hidden gap-1 rounded-xl border border-neutral-200 bg-white p-1.5 shadow-sm shadow-neutral-950/5 lg:flex lg:flex-col dark:border-neutral-800 dark:bg-neutral-950"
            :aria-label="t('admin.backoffice.form_view.sections')"
          >
            <button
              v-for="section in recordSections"
              :key="section.id"
              type="button"
              class="flex items-center gap-2 rounded-lg px-3 py-2 text-start text-sm font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-primary-500"
              :class="activeSection === section.id
                ? 'bg-primary-50 text-primary-800 dark:bg-primary-950/50 dark:text-primary-200'
                : 'text-neutral-600 hover:bg-neutral-50 hover:text-neutral-950 dark:text-neutral-400 dark:hover:bg-neutral-900 dark:hover:text-neutral-100'"
              :aria-current="activeSection === section.id ? 'location' : undefined"
              :data-testid="`form-section-link-${section.id}`"
              @click="scrollToSection(section.id)"
            >
              <UIcon
                :name="section.icon"
                class="size-4 shrink-0"
                aria-hidden="true"
              />
              <span class="grow">{{ section.label }}</span>
              <span
                v-if="section.count !== null"
                class="font-mono text-xs tabular-nums text-neutral-400"
                dir="ltr"
              >{{ formatRecordNumber(section.count) }}</span>
              <UBadge
                v-if="section.leadCount"
                color="warning"
                variant="subtle"
                size="sm"
              >
                {{ t('admin.backoffice.form_view.ai_leads_count', { count: formatRecordNumber(section.leadCount) }) }}
              </UBadge>
            </button>
          </nav>
        </aside>

        <div class="min-w-0 space-y-6">
          <section
            id="form-section-overview"
            ref="overviewSection"
            data-testid="form-section-overview"
            class="scroll-mt-4 space-y-4"
            :aria-labelledby="sectionHeadingId('overview')"
          >
            <div>
              <h2
                :id="sectionHeadingId('overview')"
                class="text-lg font-semibold text-neutral-950 dark:text-neutral-50"
              >
                {{ t('admin.backoffice.form_view.section_overview_title') }}
              </h2>
              <p class="mt-1 max-w-3xl text-sm leading-6 text-neutral-500">
                {{ t('admin.backoffice.form_view.section_overview_body') }}
              </p>
            </div>

          <UCard :ui="{ body: 'p-3 sm:p-4' }">
            <h3 class="mb-2 text-xs font-medium text-neutral-500">
              {{ t('admin.backoffice.form_view.usage_chart_title', { days: usage.window_days ?? 30 }) }}
            </h3>
            <ClientOnly>
              <BackofficeLineChart
                :labels="seriesLabels"
                :series="chartSeries"
                :tooltip-titles="seriesTooltips"
                :height="200"
                :empty-label="t('admin.backoffice.form_view.usage_chart_empty')"
                :aria-label="t('admin.backoffice.form_view.usage_chart_aria', { count: usage.window?.submissions ?? 0, days: usage.window_days ?? 30 })"
              />
              <template #fallback>
                <div class="h-[200px]" />
              </template>
            </ClientOnly>
          </UCard>

          <UCard>
            <template #header>
              <h3 class="text-sm font-semibold text-neutral-700 dark:text-neutral-300">
                {{ t('admin.backoffice.form_view.settings_title') }}
              </h3>
            </template>
            <dl class="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
              <div
                v-for="setting in settingRows"
                :key="setting.label"
                class="min-w-0"
              >
                <dt class="text-neutral-500">
                  {{ setting.label }}
                </dt>
                <dd
                  class="truncate"
                  :class="setting.warn ? 'font-medium text-amber-600 dark:text-amber-400' : 'text-neutral-700 dark:text-neutral-300'"
                  :title="setting.value"
                >
                  {{ setting.value }}
                </dd>
              </div>
            </dl>
          </UCard>
          </section>

          <section
            id="form-section-ai"
            ref="aiSection"
            data-testid="form-section-ai"
            class="scroll-mt-4 space-y-4"
            :aria-labelledby="sectionHeadingId('ai')"
          >
            <div class="flex flex-wrap items-end justify-between gap-3">
              <div>
                <h2
                  :id="sectionHeadingId('ai')"
                  class="text-lg font-semibold text-neutral-950 dark:text-neutral-50"
                >
                  {{ t('admin.backoffice.form_view.section_ai_title') }}
                </h2>
                <p class="mt-1 max-w-3xl text-sm leading-6 text-neutral-500">
                  {{ t('admin.backoffice.form_view.section_ai_body') }}
                </p>
              </div>
              <div class="flex flex-wrap items-center gap-2">
                <UBadge
                  color="neutral"
                  variant="subtle"
                  size="sm"
                  class="font-mono tabular-nums"
                >
                  {{ t('admin.backoffice.form_view.ai_prompts_count', { count: formatRecordNumber(ai.total || 0) }) }}
                </UBadge>
                <UBadge
                  v-if="ai.candidates?.length"
                  color="warning"
                  variant="subtle"
                  size="sm"
                >
                  {{ t('admin.backoffice.form_view.ai_leads_count', { count: formatRecordNumber(ai.candidates.length) }) }}
                </UBadge>
              </div>
            </div>

            <AiProvenancePanel
              :ai="ai"
              :lineage="lineage"
              show-full
            />

            <UCard v-if="edits.total">
              <template #header>
                <h3 class="text-sm font-semibold text-neutral-700 dark:text-neutral-300">
                  {{ t('admin.backoffice.form_view.edits_title') }}
                </h3>
              </template>
              <ol class="space-y-2 text-sm">
                <li
                  v-for="edit in edits.items"
                  :key="edit.id"
                  class="flex flex-wrap items-center gap-x-2 gap-y-0.5"
                >
                  <time
                    :datetime="edit.at"
                    class="font-mono text-xs text-neutral-500"
                    dir="ltr"
                  >{{ formatRecordDateTime(edit.at) }}</time>
                  <NuxtLink
                    v-if="edit.actor?.email"
                    :to="`/admin/lookup?identifier=${encodeURIComponent(edit.actor.email)}`"
                    class="truncate text-primary-600 hover:underline dark:text-primary-400"
                  >
                    {{ edit.actor.name || edit.actor.email }}
                  </NuxtLink>
                  <span
                    v-else
                    class="text-neutral-500"
                  >{{ t('admin.backoffice.form_view.ai_prompts_actor_unknown') }}</span>
                </li>
              </ol>
              <p
                v-if="edits.total > edits.items.length"
                class="mt-2 text-xs text-neutral-500"
              >
                {{ t('admin.backoffice.form_view.edits_truncated', {
                  shown: formatRecordNumber(edits.items.length),
                  total: formatRecordNumber(edits.total),
                }) }}
              </p>
            </UCard>
          </section>

          <section
            id="form-section-structure"
            ref="structureSection"
            data-testid="form-section-structure"
            class="scroll-mt-4 space-y-4"
            :aria-labelledby="sectionHeadingId('structure')"
          >
            <div>
              <h2
                :id="sectionHeadingId('structure')"
                class="text-lg font-semibold text-neutral-950 dark:text-neutral-50"
              >
                {{ t('admin.backoffice.form_view.section_structure_title') }}
              </h2>
              <p class="mt-1 max-w-3xl text-sm leading-6 text-neutral-500">
                {{ t('admin.backoffice.form_view.section_structure_body') }}
              </p>
            </div>

          <UCard>
            <template #header>
              <h3 class="text-sm font-semibold text-neutral-700 dark:text-neutral-300">
                {{ t('admin.backoffice.form_view.structure_title') }}
              </h3>
            </template>
            <dl class="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
              <div
                v-for="entry in structureRows"
                :key="entry.label"
              >
                <dt class="text-neutral-500">
                  {{ entry.label }}
                </dt>
                <dd
                  class="font-mono text-neutral-700 dark:text-neutral-300"
                  dir="ltr"
                >
                  {{ formatRecordNumber(entry.value) }}
                </dd>
              </div>
            </dl>
          </UCard>

          <!--
            The preview above renders the same blocks, but a preview cannot be
            searched for the field called `email_2`, and it hides exactly the
            fields ("why is this export column empty?") most often asked about.
          -->
          <UCard>
            <template #header>
              <h3 class="text-sm font-semibold text-neutral-700 dark:text-neutral-300">
                {{ t('admin.backoffice.form_view.fields_title') }}
              </h3>
            </template>
            <FieldInventory :fields="fields" />
          </UCard>
          </section>

        <!--
          Every question "I set it up and nothing happened" raises, answered
          without opening the database: is it switched on, does the form collect
          what the integration needs, and what did the last run say.
        -->
          <section
            id="form-section-integrations"
            ref="integrationsSection"
            data-testid="form-section-integrations"
            class="scroll-mt-4 space-y-4"
            :aria-labelledby="sectionHeadingId('integrations')"
          >
            <div>
              <h2
                :id="sectionHeadingId('integrations')"
                class="text-lg font-semibold text-neutral-950 dark:text-neutral-50"
              >
                {{ t('admin.backoffice.form_view.section_integrations_title') }}
              </h2>
              <p class="mt-1 max-w-3xl text-sm leading-6 text-neutral-500">
                {{ t('admin.backoffice.form_view.section_integrations_body') }}
              </p>
            </div>

          <UCard v-if="integrationRows.length">
            <ul class="space-y-3 text-sm">
              <li
                v-for="row in integrationRows"
                :key="row.key"
                class="flex flex-wrap items-center gap-x-2 gap-y-1"
              >
                <span class="font-medium text-neutral-700 dark:text-neutral-300">{{ row.name }}</span>
                <UBadge
                  :color="row.active ? 'success' : 'neutral'"
                  variant="subtle"
                  size="xs"
                >{{ row.statusLabel }}</UBadge>
                <UBadge
                  v-for="warning in row.warnings"
                  :key="warning"
                  color="warning"
                  variant="subtle"
                  size="xs"
                >{{ warning }}</UBadge>
                <UBadge
                  v-for="note in row.notes"
                  :key="note"
                  color="neutral"
                  variant="subtle"
                  size="xs"
                >{{ note }}</UBadge>
                <span class="text-neutral-500">{{ row.lastRun }}</span>
              </li>
            </ul>
          </UCard>
          <p
            v-else
            data-testid="integrations-empty"
            class="rounded-lg border border-dashed border-neutral-300 p-6 text-center text-sm text-neutral-500 dark:border-neutral-700"
          >
            {{ t('admin.backoffice.form_view.integrations_empty') }}
          </p>
          </section>

          <section
            id="form-section-preview"
            ref="previewSection"
            data-testid="form-section-preview"
            class="scroll-mt-4 space-y-4"
            :aria-labelledby="sectionHeadingId('preview')"
          >
            <div>
              <h2
                :id="sectionHeadingId('preview')"
                class="text-lg font-semibold text-neutral-950 dark:text-neutral-50"
              >
                {{ t('admin.backoffice.form_view.section_preview_title') }}
              </h2>
              <p class="mt-1 max-w-3xl text-sm leading-6 text-neutral-500">
                {{ t('admin.backoffice.form_view.section_preview_body') }}
              </p>
            </div>

          <UAlert
            icon="i-heroicons-eye"
            color="neutral"
            variant="subtle"
            :title="t('admin.backoffice.form_view.readonly_title')"
            :description="`${t('admin.backoffice.form_view.readonly_note')} ${t('admin.backoffice.form_view.clone_hint')}`"
          />

          <div class="overflow-hidden rounded-lg border border-neutral-200 bg-white dark:border-neutral-800 dark:bg-neutral-950">
            <p
              v-if="!blockCount"
              class="p-6 text-center text-sm text-neutral-500"
            >
              {{ t('admin.backoffice.form_view.preview_unavailable') }}
            </p>
            <!--
              A form with hundreds of blocks builds hundreds of field components
              at once, which locks the tab for seconds. Past the threshold the
              preview waits to be asked for.
            -->
            <div
              v-else-if="!showPreview"
              class="flex flex-col items-center gap-2 p-6 text-center"
            >
              <p class="text-sm font-medium text-neutral-700 dark:text-neutral-300">
                {{ t('admin.backoffice.form_view.preview_large_title') }}
              </p>
              <p class="max-w-md text-xs text-neutral-500">
                {{ t('admin.backoffice.form_view.preview_large_body', { count: formatRecordNumber(blockCount) }) }}
              </p>
              <UButton
                variant="soft"
                color="primary"
                data-testid="preview-load"
                icon="i-heroicons-eye"
                @click="showPreview = true"
              >
                {{ t('admin.backoffice.form_view.preview_load') }}
              </UButton>
            </div>
            <template v-else-if="isClientMounted">
              <div
                v-if="isLargeForm"
                class="flex justify-end border-b border-neutral-200 p-2 dark:border-neutral-800"
              >
                <UButton
                  variant="ghost"
                  color="neutral"
                  size="xs"
                  icon="i-heroicons-eye-slash"
                  @click="showPreview = false"
                >
                  {{ t('admin.backoffice.form_view.preview_hide') }}
                </UButton>
              </div>
              <OpenCompleteForm
                :key="form.id"
                :form="form"
                :mode="FormMode.READ_ONLY"
                :show-hidden-fields="false"
                class="w-full p-4 sm:p-6"
              />
            </template>
            <div
              v-else
              class="min-h-[320px]"
            />
          </div>
          </section>
        </div>
      </div>
    </template>

    <UModal
      v-model:open="isCloneModalOpen"
      :dismissible="!isCloning"
      :ui="{ content: 'sm:max-w-lg' }"
      :title="t('admin.backoffice.form_view.clone_modal_title')"
      @after:leave="restoreCloneFocus"
    >
      <template #body>
        <div class="space-y-3 text-sm">
          <div class="min-w-0">
            <p class="text-xs text-neutral-500">
              {{ t('admin.backoffice.form_view.clone_modal_form') }}
            </p>
            <p class="break-words font-medium text-neutral-900 dark:text-neutral-100">
              {{ hasTitle ? form.title : t('admin.backoffice.forms.untitled') }}
            </p>
            <code
              class="text-xs text-neutral-500"
              dir="ltr"
            >{{ form?.slug }}</code>
          </div>
          <p class="text-neutral-600 dark:text-neutral-400">
            {{ t('admin.backoffice.form_view.clone_confirm') }}
          </p>
          <div>
            <p class="text-xs font-medium text-neutral-500">
              {{ t('admin.backoffice.form_view.clone_modal_drops_title') }}
            </p>
            <ul class="mt-1 list-disc space-y-0.5 text-xs text-neutral-600 ltr:pl-5 rtl:pr-5 dark:text-neutral-400">
              <li>{{ t('admin.backoffice.form_view.clone_modal_drops_submissions') }}</li>
              <li>{{ t('admin.backoffice.form_view.clone_modal_drops_views') }}</li>
              <li>{{ t('admin.backoffice.form_view.clone_modal_drops_integrations') }}</li>
              <li>{{ t('admin.backoffice.form_view.clone_modal_drops_secrets') }}</li>
            </ul>
          </div>
          <p class="text-xs text-neutral-500">
            {{ t('admin.backoffice.form_view.clone_modal_target') }}
          </p>
          <UAlert
            v-if="!currentWorkspaceId"
            color="warning"
            variant="subtle"
            :description="t('admin.backoffice.form_view.clone_no_workspace')"
          />
          <UAlert
            v-if="cloneError"
            data-testid="clone-error"
            color="error"
            variant="subtle"
            :title="t('admin.backoffice.form_view.clone_error')"
            :description="cloneError"
          />
        </div>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton
            color="neutral"
            variant="ghost"
            data-testid="clone-cancel"
            :disabled="isCloning"
            @click="isCloneModalOpen = false"
          >
            {{ t('common.cancel') }}
          </UButton>
          <UButton
            color="primary"
            data-testid="clone-confirm"
            icon="i-heroicons-document-duplicate"
            :loading="isCloning"
            :disabled="isCloning || !currentWorkspaceId"
            @click="confirmClone"
          >
            {{ isCloning ? t('admin.backoffice.form_view.clone_pending') : t('admin.backoffice.form_view.clone_modal_confirm') }}
          </UButton>
        </div>
      </template>
    </UModal>
  </div>
</template>

<script setup>
import { translateEnum } from '~/lib/backoffice/labels.js'
import { integrationName } from '~/lib/integrations/records.js'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useClipboard } from '@vueuse/core'
import OpenCompleteForm from '~/components/open/forms/OpenCompleteForm.vue'
import BackofficeLineChart from '~/components/backoffice/charts/BackofficeLineChart.vue'
import AiProvenancePanel from '~/components/backoffice/forms/AiProvenancePanel.vue'
import FieldInventory from '~/components/backoffice/forms/FieldInventory.vue'
import { FormMode } from '~/lib/forms/FormModeStrategy.js'
import { useBackofficeForm, useBackofficeCloneForm } from '~/composables/query/useBackoffice.js'
import {
  formatRecordDateTime,
  formatRecordDay,
  formatRecordDayShort,
  formatRecordNumber,
  formatRecordTime,
} from '~/lib/backoffice/forms.js'

definePageMeta({
  middleware: 'admin',
  layout: 'dashboard'
})

// Past this many blocks the read-only preview costs more than it tells us, so
// it becomes opt-in.
const PREVIEW_AUTOLOAD_MAX_BLOCKS = 40

const { t } = useI18n()
const route = useRoute()
const router = useRouter()

const slug = computed(() => route.params.slug)

const { data: form, isLoading, error, refetch } = useBackofficeForm(slug, {
  // A missing or unrenderable form is a settled answer. Retrying it three
  // times only makes the operator wait longer for the same 404.
  retry: (failureCount, err) => statusOf(err) >= 500 && failureCount < 2,
})
const { currentId: currentWorkspaceId } = useCurrentWorkspace()
const cloneFormMutation = useBackofficeCloneForm()
const { copy } = useClipboard({ legacy: true })

// Appended to the console trail rendered by `pages/admin.vue`: that wrapper
// knows the tab, only this page knows which form is open.
useChildBreadcrumbs(() => [{ label: form.value?.title || slug.value }])

const isCloneModalOpen = ref(false)
const cloneError = ref('')
const cloneResult = ref(null)
const headerActions = ref(null)
const isCloning = computed(() => cloneFormMutation.isPending.value)

const admin = computed(() => form.value?.admin || {})
const usage = computed(() => admin.value.usage || {})
const ai = computed(() => admin.value.ai || {})
const lineage = computed(() => admin.value.lineage || {})
const fields = computed(() => (Array.isArray(admin.value.fields) ? admin.value.fields : []))
const edits = computed(() => ({
  total: Number(admin.value.edits?.total || 0),
  items: Array.isArray(admin.value.edits?.items) ? admin.value.edits.items : [],
}))
const hasTitle = computed(() => Boolean(form.value?.title?.trim?.() ?? form.value?.title))

function statusOf(err) {
  return Number(err?.status ?? err?.statusCode ?? err?.response?.status ?? 0)
}

const errorReason = computed(() => error.value?.data?.reason || error.value?.response?._data?.reason || '')
const isNotFound = computed(() => !form.value && statusOf(error.value) === 404 && errorReason.value !== 'workspace_missing')
const isOrphaned = computed(() => !form.value && errorReason.value === 'workspace_missing')
const orphanDetails = computed(() => error.value?.data?.admin || error.value?.response?._data?.admin || {})

const errorMessage = computed(() =>
  error.value?.data?.message ||
  error.value?.response?._data?.message ||
  t('admin.backoffice.list.error_description'),
)

const STATUS_COLORS = {
  public: 'success',
  draft: 'neutral',
  closed: 'warning',
  closed_by_date: 'warning',
  limit_reached: 'warning',
  deleted: 'error',
}

const SECTION_IDS = ['overview', 'ai', 'structure', 'integrations', 'preview']
const activeSection = ref(SECTION_IDS.includes(route.query.tab) ? route.query.tab : 'overview')
const overviewSection = ref(null)
const aiSection = ref(null)
const structureSection = ref(null)
const integrationsSection = ref(null)
const previewSection = ref(null)
let sectionObserver = null
let hasMounted = false

/**
 * A persistent record map rather than hidden panels. Counts stay visible where
 * they change the operator's next move, while every section remains searchable
 * and printable in the document at the same time.
 */
const recordSections = computed(() => [
  {
    id: 'overview',
    icon: 'i-heroicons-squares-2x2',
    label: t('admin.backoffice.form_view.section_overview_title'),
    count: null,
    leadCount: 0,
  },
  {
    id: 'ai',
    icon: 'i-heroicons-sparkles',
    label: t('admin.backoffice.form_view.section_ai_title'),
    count: Number(ai.value.total || 0),
    leadCount: ai.value.candidates?.length || 0,
  },
  {
    id: 'structure',
    icon: 'i-heroicons-list-bullet',
    label: t('admin.backoffice.form_view.section_structure_title'),
    count: fields.value.length,
    leadCount: 0,
  },
  {
    id: 'integrations',
    icon: 'i-heroicons-bolt',
    label: t('admin.backoffice.form_view.section_integrations_title'),
    count: integrationRows.value.length,
    leadCount: 0,
  },
  {
    id: 'preview',
    icon: 'i-heroicons-eye',
    label: t('admin.backoffice.form_view.section_preview_title'),
    count: blockCount.value,
    leadCount: 0,
  },
])

const activeSectionLabel = computed(() =>
  recordSections.value.find(section => section.id === activeSection.value)?.label || '',
)

function sectionHeadingId(id) {
  return `form-section-heading-${id}`
}

/**
 * Keep the existing `?tab=` links useful while presenting a single document.
 * The query now points at a section instead of deciding which content exists.
 */
function scrollToSection(id, options = {}) {
  if (!SECTION_IDS.includes(id) || !import.meta.client) return

  activeSection.value = id
  if (options.closeMobileIndex) {
    document.activeElement?.closest?.('details')?.removeAttribute('open')
  }
  document.getElementById(`form-section-${id}`)?.scrollIntoView?.({
    behavior: options.behavior || 'smooth',
    block: 'start',
  })

  if (options.updateRoute === false) return

  const query = { ...route.query, tab: id === 'overview' ? undefined : id }
  Promise.resolve(router.replace?.({ query })).catch(() => { /* the section already moved */ })
}

watch(() => route.query.tab, (value) => {
  if (!hasMounted) return
  const id = SECTION_IDS.includes(value) ? value : 'overview'
  if (id !== activeSection.value) scrollToSection(id, { behavior: 'auto', updateRoute: false })
})

/**
 * The identifiers an operator quotes when escalating. The public URL is
 * included because the two questions that follow "which form?" are "can you
 * send me the link" and "does it open".
 */
const identifiers = computed(() => {
  if (!form.value) return []

  return [
    { id: 'slug', label: t('admin.backoffice.forms.col_slug'), value: form.value.slug, display: form.value.slug },
    { id: 'id', label: t('admin.backoffice.form_view.identifier_id'), value: String(form.value.id), display: `#${form.value.id}` },
    form.value.share_url
      ? { id: 'url', label: t('admin.backoffice.form_view.identifier_url'), value: form.value.share_url, display: shortUrl(form.value.share_url) }
      : null,
  ].filter(Boolean)
})

function shortUrl(url) {
  return String(url).replace(/^https?:\/\//, '')
}

function copyValue(value) {
  copy(String(value))
    .then(() => useAlert().success(t('admin.backoffice.form_view.copied')))
    .catch(() => useAlert().error(t('admin.backoffice.form_view.copy_failed')))
}

/**
 * How the form came to exist, as one chip. `unproven` is deliberately its own
 * state rather than being folded into either answer: the evidence for it is a
 * lead, and a chip that says "AI" on a lead is how a hunch becomes a fact
 * nobody checked.
 */
const ORIGIN_CHIPS = {
  confirmed: { color: 'primary', icon: 'i-heroicons-sparkles' },
  // Sky tokens, not the `info` alias: this app maps `info` to `brand`, so
  // through the alias "AI was used on this form" would wear the identical chip
  // to "this form was built with AI" — the strongest claim on the page next to
  // one that deliberately stops short of it.
  assisted: {
    color: 'info',
    icon: 'i-heroicons-wrench-screwdriver',
    class: 'bg-sky-100 text-sky-700 ring-sky-500/25 dark:bg-sky-900/50 dark:text-sky-300 dark:ring-sky-400/25',
  },
  unproven: { color: 'warning', icon: 'i-heroicons-question-mark-circle' },
  none: { color: 'neutral', icon: 'i-heroicons-pencil-square' },
}

const originChip = computed(() => {
  const verdict = ORIGIN_CHIPS[ai.value.verdict] ? ai.value.verdict : 'none'

  return {
    ...ORIGIN_CHIPS[verdict],
    label: t(`admin.backoffice.form_view.origin_${verdict}`),
    hint: t(`admin.backoffice.form_view.ai_verdict_${verdict}_body`),
  }
})

const moreActions = computed(() => {
  const workspaceId = admin.value.ownership?.workspace?.id
  const creatorEmail = admin.value.ownership?.creator?.email

  return [[
    {
      label: t('admin.backoffice.form_view.copy_slug'),
      icon: 'i-heroicons-clipboard-document',
      onSelect: () => copyValue(form.value?.slug),
    },
    {
      label: t('admin.backoffice.form_view.copy_id'),
      icon: 'i-heroicons-hashtag',
      onSelect: () => copyValue(form.value?.id),
    },
  ], [
    workspaceId
      ? {
          label: t('admin.backoffice.form_view.meta_workspace_forms'),
          icon: 'i-heroicons-rectangle-stack',
          to: `/admin/forms?workspace=${workspaceId}`,
        }
      : null,
    creatorEmail
      ? {
          label: t('admin.backoffice.form_view.open_creator'),
          icon: 'i-heroicons-user',
          to: `/admin/lookup?identifier=${encodeURIComponent(creatorEmail)}`,
        }
      : null,
  ].filter(Boolean)].filter((group) => group.length)
})

// The badge states what the form actually does right now; the hint states the
// setting responsible, because "public" on a form nobody can reach is the
// single most expensive thing this page could get wrong.
const statusMeta = computed(() => {
  const state = admin.value.state || {}
  const effective = state.effective || (form.value?.deleted_at ? 'deleted' : form.value?.visibility) || 'draft'
  const hints = []

  if (effective !== (state.visibility || form.value?.visibility)) {
    hints.push(t('admin.backoffice.forms.status_hint_visibility', {
      value: translateEnum(t, 'admin.backoffice.forms.visibility_', state.visibility || form.value?.visibility),
    }))
  }
  if (effective === 'deleted' && state.deleted_at) {
    hints.push(t('admin.backoffice.forms.status_hint_deleted', { date: formatRecordDay(state.deleted_at) }))
  }
  if (state.closes_at) {
    hints.push(t(
      state.closed_by_date ? 'admin.backoffice.forms.status_hint_closes_on' : 'admin.backoffice.forms.status_hint_closing_on',
      { date: formatRecordDay(state.closes_at) },
    ))
  }
  if (state.max_submissions_count) {
    hints.push(t('admin.backoffice.forms.status_hint_limit', {
      count: formatRecordNumber(usage.value.submissions ?? 0),
      max: formatRecordNumber(state.max_submissions_count),
    }))
  }

  return {
    label: translateEnum(t, 'admin.backoffice.forms.status_', effective),
    color: STATUS_COLORS[effective] || 'neutral',
    hint: hints.join(' · '),
  }
})

const series = computed(() => usage.value.series || [])
const seriesLabels = computed(() => series.value.map((point) => formatRecordDayShort(point.date)))
const seriesTooltips = computed(() => series.value.map((point) => point.date))
const chartSeries = computed(() => [
  {
    label: t('admin.backoffice.forms.col_views'),
    values: series.value.map((point) => Number(point.views || 0)),
    colorIndex: 0,
    fill: true,
  },
  {
    label: t('admin.backoffice.forms.col_submissions'),
    values: series.value.map((point) => Number(point.submissions || 0)),
    colorIndex: 1,
    fill: false,
  },
])

const settingRows = computed(() => {
  const state = admin.value.state || {}

  return [
    {
      label: t('admin.backoffice.form_view.setting_visibility'),
      value: translateEnum(t, 'admin.backoffice.forms.visibility_', state.visibility || form.value?.visibility),
      warn: (state.visibility || form.value?.visibility) !== 'public',
    },
    {
      label: t('admin.backoffice.form_view.setting_closes_at'),
      value: state.closes_at ? formatRecordDateTime(state.closes_at) : t('admin.backoffice.form_view.value_none'),
      warn: Boolean(state.closed_by_date),
    },
    {
      label: t('admin.backoffice.form_view.setting_max_submissions'),
      value: state.max_submissions_count
        ? t('admin.backoffice.forms.status_hint_limit', {
          count: formatRecordNumber(usage.value.submissions ?? 0),
          max: formatRecordNumber(state.max_submissions_count),
        })
        : t('admin.backoffice.form_view.value_none'),
      warn: Boolean(state.limit_reached),
    },
    {
      label: t('admin.backoffice.form_view.setting_password'),
      value: state.has_password ? t('admin.backoffice.form_view.value_on') : t('admin.backoffice.form_view.value_off'),
      warn: Boolean(state.has_password),
    },
    {
      label: t('admin.backoffice.form_view.setting_captcha'),
      value: state.use_captcha
        ? `${t('admin.backoffice.form_view.value_on')}${state.captcha_provider ? ` · ${state.captcha_provider}` : ''}`
        : t('admin.backoffice.form_view.value_off'),
      warn: Boolean(state.use_captcha),
    },
    {
      label: t('admin.backoffice.form_view.setting_indexable'),
      value: state.can_be_indexed ? t('admin.backoffice.form_view.value_on') : t('admin.backoffice.form_view.value_off'),
      warn: false,
    },
    {
      label: t('admin.backoffice.form_view.setting_editable'),
      value: state.editable_submissions ? t('admin.backoffice.form_view.value_on') : t('admin.backoffice.form_view.value_off'),
      warn: false,
    },
    {
      label: t('admin.backoffice.form_view.setting_domain'),
      value: state.custom_domain || t('admin.backoffice.form_view.value_none'),
      warn: Boolean(state.custom_domain),
    },
  ]
})

const structureRows = computed(() => {
  const structure = admin.value.structure || {}

  return [
    { label: t('admin.backoffice.form_view.structure_fields'), value: structure.fields ?? 0 },
    { label: t('admin.backoffice.form_view.structure_required'), value: structure.required_fields ?? 0 },
    { label: t('admin.backoffice.form_view.structure_blocks'), value: structure.blocks ?? 0 },
    { label: t('admin.backoffice.form_view.structure_pages'), value: structure.pages ?? 0 },
  ]
})

/**
 * The same two lookups the owner's own event list uses, so support reads what
 * the owner reads instead of the machine keys behind it.
 */
const eventStatusLabel = (status) => {
  if (status === 'success') return t('integrations.events.status_success')
  if (status === 'skipped') return t('integrations.events.status_skipped')
  return t('integrations.events.status_error')
}

const eventReasonLabel = (event) => {
  const reason = event?.reason
  if (!reason) return null

  const key = `integrations.events.reasons.${reason}`
  const label = t(key, event.values ?? {})

  return label === key ? reason : label
}

/**
 * One line per integration, saying what it is set to do and what it last did.
 * Written for whoever is reading a support email, so every value is a sentence
 * rather than a key.
 */
const integrationRows = computed(() => (admin.value.integrations || []).map((integration, index) => {
  const warnings = []
  const notes = []

  if (integration.integration_id === 'google_drive' && !integration.form_collects_files) {
    warnings.push(t('admin.backoffice.form_view.integration_no_file_field'))
  }

  // Not a fault, and the single most common answer to "I set it up and no
  // folder appeared": the response they tested with carried no file.
  if (integration.integration_id === 'google_drive' && integration.file_fields_all_optional) {
    notes.push(t('admin.backoffice.form_view.integration_optional_file_fields'))
  }

  if (integration.requires_oauth && !integration.has_oauth) {
    warnings.push(t('admin.backoffice.form_view.integration_no_account'))
  }

  // Conditional delivery is a deliberate setup, not a fault. As a warning it
  // put an amber badge on every correctly-configured form, in a panel whose
  // whole job is to make the broken one stand out.
  if (integration.has_logic) {
    notes.push(t('admin.backoffice.form_view.integration_has_logic'))
  }

  const event = integration.last_event

  return {
    key: `${integration.integration_id}-${index}`,
    name: integrationName(integration.integration_id),
    active: integration.status === 'active',
    statusLabel: integration.status === 'active'
      ? t('admin.backoffice.form_view.integration_active')
      : t('admin.backoffice.form_view.integration_paused'),
    warnings,
    notes,
    lastRun: event === null
      ? t('admin.backoffice.form_view.integration_never_ran')
      : t('admin.backoffice.form_view.integration_last_run', {
        status: eventStatusLabel(event.status),
        reason: eventReasonLabel(event) || t('admin.backoffice.form_view.integration_no_reason'),
      }),
  }
}))

const blockCount = computed(() => admin.value.structure?.blocks ?? (form.value?.properties?.length || 0))
const isLargeForm = computed(() => blockCount.value > PREVIEW_AUTOLOAD_MAX_BLOCKS)
const showPreview = ref(false)

watch(
  () => [form.value?.id, isLargeForm.value],
  () => {
    if (form.value) showPreview.value = !isLargeForm.value
  },
  { immediate: true },
)

function openCloneModal() {
  cloneError.value = ''
  isCloneModalOpen.value = true
}

// Nuxt UI's Modal cancels Reka's `closeAutoFocus` (Modal.vue), so dismissing the
// dialog drops a keyboard user on <body> at the top of the document. Put them
// back on the control they opened it from.
function restoreCloneFocus() {
  // `UButton` renders through a renderless `ULink`, so a ref on it yields no
  // element; the surrounding action bar is the reliable handle.
  const trigger = headerActions.value?.querySelector('[data-testid="clone-open"]')
  if (trigger?.isConnected) trigger.focus()
}

// Clones the customer's form into the admin's own workspace as a draft. The
// source form is never modified — the backend owns that guarantee.
function confirmClone() {
  if (isCloning.value || !currentWorkspaceId.value) return
  cloneError.value = ''

  cloneFormMutation.mutateAsync({
    slug: slug.value,
    expectedRevision: form.value.definition_revision,
    workspaceId: currentWorkspaceId.value,
  }).then((data) => {
    cloneResult.value = data?.new_form || null
    isCloneModalOpen.value = false
    useAlert().success(data?.message || t('admin.backoffice.form_view.clone_success'))
  }).catch((err) => {
    // Kept in the dialog rather than fired as a toast: the operator is still
    // looking at the thing that failed, and the reason ("you are a read-only
    // member of that workspace") is what tells them what to do next.
    cloneError.value =
      err?.data?.message ||
      err?.response?._data?.message ||
      t('admin.backoffice.form_view.clone_error')
  })
}

function openClone() {
  if (!cloneResult.value?.slug) return
  router.push({ name: 'forms-slug-show', params: { slug: cloneResult.value.slug } })
}

// OpenCompleteForm builds its form manager during async setup; mount it
// client-side only (mirrors the template preview) to keep this admin page
// out of the SSR suspense path.
const isClientMounted = ref(false)
onMounted(() => {
  isClientMounted.value = true
  hasMounted = true

  nextTick(() => {
    if (typeof IntersectionObserver !== 'undefined') {
      sectionObserver = new IntersectionObserver((entries) => {
        const visible = entries
          .filter(entry => entry.isIntersecting)
          .sort((left, right) => left.boundingClientRect.top - right.boundingClientRect.top)

        if (visible[0]?.target?.id) {
          activeSection.value = visible[0].target.id.replace('form-section-', '')
        }
      }, {
        rootMargin: '-12% 0px -72% 0px',
        threshold: 0,
      })

      ;[
        overviewSection.value,
        aiSection.value,
        structureSection.value,
        integrationsSection.value,
        previewSection.value,
      ].filter(Boolean).forEach(section => sectionObserver.observe(section))
    }

    const initialSection = SECTION_IDS.includes(route.query.tab) ? route.query.tab : 'overview'
    if (initialSection !== 'overview') {
      scrollToSection(initialSection, { behavior: 'auto', updateRoute: false })
    }
  })
})

onBeforeUnmount(() => {
  sectionObserver?.disconnect()
  sectionObserver = null
})
</script>
