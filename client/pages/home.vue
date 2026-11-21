<template>
  <div :dir="isRtl ? 'rtl' : 'ltr'" class="dashboard-home flex flex-col" data-testid="home-page">
    <div class="flex-1 px-4 py-6 sm:px-6 lg:px-8" :class="{ 'pb-40': selectedIds.length }">
      <div class="mx-auto w-full max-w-6xl">
        <header class="home-intro mb-6 flex flex-col gap-5 md:flex-row md:items-center md:justify-between">
          <div class="min-w-0">
            <h1 class="text-xl font-semibold tracking-tight text-ink-900 leading-snug sm:text-2xl">
              <i18n-t v-if="userName" keypath="dashboard.user.greeting" tag="span">
                <template #name><bdi>{{ userName }}</bdi></template>
              </i18n-t>
              <template v-else>{{ $t('dashboard.forms.title') }}</template>
            </h1>
            <!--
              The workspace numbers used to be a full-width band of hero
              metrics above the list. On a surface whose job is "open a form"
              they were chrome, so they live in Insights now and only this
              one-line digest stays behind — enough ambient signal to notice a
              new response, small enough to read as context, not as a widget.
            -->
            <ClientOnly>
              <p
                v-if="showSummary"
                class="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm text-ink-500"
                data-testid="dashboard-digest"
              >
                <span class="tabular-nums"><bdi>{{ digest.forms }}</bdi></span>
                <span class="text-ink-300" aria-hidden="true">&middot;</span>
                <span class="tabular-nums"><bdi>{{ digest.published }}</bdi></span>
                <span class="text-ink-300" aria-hidden="true">&middot;</span>
                <span class="font-medium tabular-nums text-ink-700"><bdi>{{ digest.recent }}</bdi></span>
              </p>
              <p v-else class="mt-1.5 max-w-prose text-sm leading-relaxed text-ink-500">
                {{ $t('dashboard.forms.subtitle') }}
              </p>
              <template #fallback>
                <p class="mt-1.5 max-w-prose text-sm leading-relaxed text-ink-500">
                  {{ $t('dashboard.forms.subtitle') }}
                </p>
              </template>
            </ClientOnly>
          </div>
          <!-- Wraps on narrow phones: three buttons do not fit 360px, and the
               row used to push the whole page 30px sideways. -->
          <div v-if="canManageForms" class="flex flex-wrap items-center gap-2 md:shrink-0 md:flex-nowrap">
            <BulkDocumentImportModal />
            <FormImportModal />
            <UButton
              :to="createFormRoute"
              no-prefetch
              color="primary"
              icon="i-heroicons-plus"
              size="lg"
              class="justify-center rounded-xl px-5 shadow-sm max-sm:order-first"
              :label="$t('dashboard.forms.create_cta')"
              data-testid="dashboard-create-cta"
              data-tour="create-form"
              @pointerenter="preloadCreateForm"
              @focus="preloadCreateForm"
            />
            <UButton
              :to="{ name: 'templates' }"
              prefetch-on="interaction"
              color="neutral"
              variant="ghost"
              icon="i-heroicons-document-duplicate"
              size="md"
              class="hidden lg:inline-flex"
              :label="$t('dashboard.sidebar.templates')"
            />
          </div>
        </header>

        <ClientOnly>
          <!--
            Before everything: an OAuth sign-in just claimed this account and
            left other people's access in place. Only the owner can tell
            whether it is theirs, and until they look it is a security question.
          -->
          <ClaimReviewNotice />
          <!--
            First: a failed renewal is the one state here that ends with the
            account losing its plan if nobody acts, and only the owner can act.
          -->
          <PastDueBanner />
          <EmailVerificationBanner />
          <!--
            The gift comes first: it is the only banner here that tells the
            user something was given to them rather than asking them for
            something, and it is what the accept page promised they would see.
          -->
          <PlanGiftBanner />
          <!-- The trial's last days and its end, with what changes on Free. -->
          <PlanTrialNotice spaced />
          <PlanUsageBanner :active-forms-used="counts.public" />
          <!-- An organisation's contract: its pooled AI and SMS/WhatsApp near or at their cap, or the term over. -->
          <EnterpriseUsageNotice
            v-if="currentWorkspace?.enterprise"
            :workspace="currentWorkspace"
            spaced
          />
          <!--
            Safety net for the sign-up source question. /welcome is the primary
            placement, but users with paid intent go straight to checkout and
            invited users straight here, so neither would ever be asked. Last,
            because it asks for a favour rather than telling the user something.
          -->
          <OnboardingSignupSourceCard variant="banner" />
          <!-- Employee onboarding, for a workspace with the flag: what waits on HR. -->
          <EmployeesHomeEntry />
        </ClientOnly>

        <ClientOnly>
          <div
            v-if="showSummary"
            class="mb-5 flex items-center justify-between gap-3 border-b border-ink-100"
          >
            <nav class="-mb-px flex gap-1" role="tablist" :aria-label="$t('dashboard.nav.aria')">
              <button
                v-for="(tab, index) in viewTabs"
                :id="`dashboard-tab-${tab.value}`"
                :key="tab.value"
                type="button"
                role="tab"
                :aria-selected="activeView === tab.value"
                :aria-controls="`dashboard-panel-${tab.value}`"
                :tabindex="activeView === tab.value ? 0 : -1"
                class="flex items-center gap-1.5 border-b-2 px-3 py-2.5 text-sm font-medium t-fast rounded-t-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/60 focus-visible:ring-offset-2"
                :class="activeView === tab.value
                  ? 'border-brand-500 text-brand-700'
                  : 'border-transparent text-ink-500 hover:border-ink-200 hover:text-ink-800'"
                :data-testid="`dashboard-nav-${tab.value}`"
                :data-tour="tab.value === 'insights' ? 'insights-tab' : undefined"
                @click="activeView = tab.value"
                @keydown="onTabKeydown($event, index)"
              >
                <UIcon :name="tab.icon" class="h-4 w-4" aria-hidden="true" />
                {{ tab.label }}
              </button>
            </nav>
            <UButton
              color="neutral"
              variant="ghost"
              size="sm"
              icon="i-heroicons-arrow-path"
              :aria-label="$t('dashboard.forms.refresh')"
              :title="$t('dashboard.forms.refresh')"
              :loading="isFetching && !isFetchingNextPage"
              :disabled="isFetching"
              data-testid="dashboard-refresh"
              @click="refreshDashboard"
            />
          </div>
        </ClientOnly>

        <ClientOnly>
          <div
            v-if="hasLoadError"
            class="mb-4 flex flex-col items-start gap-3 rounded-xl border border-red-200 bg-red-50 p-4 sm:flex-row sm:items-center"
            role="alert"
            :data-testid="isWorkspaceError ? 'dashboard-workspace-error' : 'dashboard-load-error'"
          >
            <UIcon name="i-heroicons-exclamation-circle" class="h-5 w-5 shrink-0 text-red-700" />
            <div class="flex-1">
              <h2 class="text-sm font-semibold text-red-900">{{ $t(isWorkspaceError ? 'dashboard.workspace.load_error_title' : 'dashboard.forms.error_title') }}</h2>
              <p class="mt-1 text-sm text-red-800">{{ isWorkspaceError ? $t('dashboard.workspace.load_error_body') : loadErrorDescription }}</p>
            </div>
            <UButton
              color="neutral"
              variant="outline"
              :label="$t('dashboard.forms.retry')"
              :loading="isRetrying"
              :disabled="isRetrying"
              data-testid="dashboard-retry"
              @click="retryForms"
            />
          </div>
        </ClientOnly>

        <div
          v-show="!showSummary || activeView === 'forms'"
          id="dashboard-panel-forms"
          :role="showSummary ? 'tabpanel' : undefined"
          :aria-labelledby="showSummary ? 'dashboard-tab-forms' : undefined"
          :tabindex="showSummary ? 0 : undefined"
        >
            <section
              v-if="workspaceId"
              class="mb-4 flex flex-col gap-3"
              data-tour="forms-toolbar"
              :aria-label="$t('dashboard.forms.toolbar_aria')"
            >
              <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <UInput
                  ref="searchInput"
                  v-model="search"
                  :dir="fieldDir(search)"
                  :aria-label="$t('dashboard.forms.search_placeholder')"
                  :placeholder="$t('dashboard.forms.search_placeholder')"
                  :maxlength="200"
                  icon="i-heroicons-magnifying-glass"
                  size="lg"
                  :ui="{ root: 'w-full sm:max-w-sm', base: 'rounded-xl bg-white pe-10' }"
                  data-testid="dashboard-search-input"
                  @keydown.esc="search = ''"
                >
                  <template #trailing>
                    <UButton
                      v-if="search"
                      color="neutral"
                      variant="link"
                      size="sm"
                      icon="i-heroicons-x-mark"
                      :aria-label="$t('dashboard.forms.clear_search')"
                      data-testid="dashboard-clear-search"
                      @click="clearSearch"
                    />
                    <kbd v-else class="hidden rounded border border-ink-200 px-1.5 text-xs text-ink-500 sm:block" aria-hidden="true">/</kbd>
                  </template>
                </UInput>
                <div class="flex items-center gap-2 sm:flex-shrink-0">
                  <USelect
                    v-model="sortBy"
                    :items="sortItems"
                    value-key="value"
                    icon="i-heroicons-bars-arrow-down"
                    size="md"
                    :ui="{ base: 'min-w-[9.5rem] rounded-lg', content: 'z-50' }"
                    :aria-label="$t('dashboard.forms.sort.label')"
                    data-testid="dashboard-sort-select"
                  />
                  <!-- View toggle (list / grid) -->
                  <div class="flex items-center rounded-lg border border-ink-200 bg-white p-0.5" role="group" :aria-label="$t('dashboard.view.label')">
                    <button
                      type="button"
                      class="flex h-9 w-9 items-center justify-center rounded-md t-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/60 focus-visible:ring-offset-1"
                      :class="view === 'list' ? 'bg-brand-50 text-brand-600' : 'text-ink-500 hover:text-ink-700'"
                      :aria-pressed="view === 'list'"
                      :aria-label="$t('dashboard.view.list')"
                      :title="$t('dashboard.view.list')"
                      data-testid="dashboard-view-list"
                      @click="view = 'list'"
                    >
                      <UIcon name="i-heroicons-bars-3" class="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      class="flex h-9 w-9 items-center justify-center rounded-md t-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/60 focus-visible:ring-offset-1"
                      :class="view === 'grid' ? 'bg-brand-50 text-brand-600' : 'text-ink-500 hover:text-ink-700'"
                      :aria-pressed="view === 'grid'"
                      :aria-label="$t('dashboard.view.grid')"
                      :title="$t('dashboard.view.grid')"
                      data-testid="dashboard-view-grid"
                      @click="view = 'grid'"
                    >
                      <UIcon name="i-heroicons-squares-2x2" class="h-4 w-4" />
                    </button>
                  </div>
                </div>
              </div>

              <div class="flex items-center gap-2 overflow-x-auto pb-1 sm:flex-wrap sm:overflow-visible sm:pb-0">
                <div
                  class="inline-flex shrink-0 items-center rounded-lg border border-ink-200 bg-white p-0.5"
                  role="group"
                  :aria-label="$t('dashboard.forms.status_aria')"
                  data-testid="dashboard-status-tabs"
                >
                  <button
                    v-for="tab in tabItems"
                    :key="tab.value"
                    type="button"
                    class="whitespace-nowrap rounded-md px-2.5 py-2 text-sm font-medium t-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/60 focus-visible:ring-offset-1 sm:px-3"
                    :class="statusTab === tab.value
                      ? 'bg-brand-50 text-brand-700'
                      : 'text-ink-500 hover:text-ink-800'"
                    :aria-pressed="statusTab === tab.value"
                    :data-tab-value="tab.value"
                    :data-active="statusTab === tab.value ? 'true' : 'false'"
                    data-testid="dashboard-status-tab"
                    @click="statusTab = tab.value"
                  >
                    {{ tab.label }}
                  </button>
                </div>
                <ClientOnly>
                  <template v-if="showSummary">
                    <span class="mx-0.5 hidden h-5 w-px bg-ink-200/70 sm:block" aria-hidden="true" />
                    <FolderRail
                      :key="workspaceId"
                      v-model="folderId"
                      :folders="folders"
                      :workspace-id="workspaceId"
                      :can-manage="canManageForms"
                    />
                    <button
                      type="button"
                      class="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 py-1.5 text-sm font-medium t-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/60 focus-visible:ring-offset-1"
                      :class="favoritesOnly
                        ? 'border-amber-300 bg-amber-50 text-amber-700'
                        : 'border-ink-200 bg-white text-ink-600 hover:border-ink-300 hover:bg-ink-50'"
                      :aria-pressed="favoritesOnly"
                      data-testid="dashboard-favorites-toggle"
                      @click="favoritesOnly = !favoritesOnly"
                    >
                      <UIcon :name="favoritesOnly ? 'i-heroicons-star-solid' : 'i-heroicons-star'" class="h-4 w-4" />
                      {{ $t('dashboard.folders.favorites') }}
                    </button>
                    <TagFilter
                      v-model="tagFilter"
                      :tags="tags"
                    />
                  </template>
                </ClientOnly>
              </div>
            </section>

            <div id="home-portals" class="relative z-50" />

            <ClientOnly>
              <!--
                Grouped at the start rather than pushed to opposite edges: on a
                wide container `justify-between` split one quiet status line
                into two stranded fragments once the list lost its panel.
              -->
              <div
                v-if="forms.length && !isInitialLoading"
                class="mb-3 flex min-h-8 flex-wrap items-center gap-x-4 gap-y-1 px-1"
              >
                <UCheckbox
                  v-if="canManageForms"
                  :model-value="selectionState"
                  :disabled="isUpdatingResults"
                  :label="$t('dashboard.bulk.select_visible')"
                  data-testid="dashboard-select-visible"
                  @update:model-value="toggleSelectVisible"
                />
                <p class="text-xs text-ink-500" role="status" aria-live="polite" data-testid="dashboard-results-count">
                  {{ isUpdatingResults ? $t('dashboard.forms.updating') : $t('dashboard.forms.results_count', { shown: forms.length, total }) }}
                </p>
                <WorkspaceBulkActions v-if="canManageForms" :workspace-id="workspaceId" class="ms-auto" />
              </div>

              <div v-if="hasActiveFilter" class="mb-3 flex items-center justify-between gap-2 px-1" data-testid="dashboard-active-filters">
                <div class="flex min-w-0 flex-wrap gap-1.5">
                  <UButton
                    v-for="filter in activeFilters"
                    :key="filter.key"
                    color="neutral"
                    variant="soft"
                    size="xs"
                    trailing-icon="i-heroicons-x-mark"
                    :label="filter.label"
                    :aria-label="$t('dashboard.forms.remove_filter', { label: filter.label })"
                    :data-testid="`dashboard-remove-filter-${filter.key}`"
                    @click="removeFilter(filter.key)"
                  />
                </div>
                <UButton
                  color="neutral"
                  variant="link"
                  size="sm"
                  icon="i-heroicons-x-mark"
                  :label="$t('dashboard.forms.clear_filters')"
                  data-testid="dashboard-clear-filters"
                  @click="clearFilters"
                />
              </div>

              <div
                v-if="!workspaceId && !isInitialLoading && !hasLoadError"
                class="rounded-xl bg-white px-5 py-12 text-center"
                data-testid="dashboard-no-workspace"
              >
                <UIcon name="i-heroicons-building-office-2" class="h-10 w-10 text-brand-600" />
                <h2 class="mt-4 text-lg font-semibold text-ink-900">{{ $t('dashboard.forms.no_workspace_title') }}</h2>
                <p class="mx-auto mt-2 max-w-md text-sm text-ink-500">{{ $t('dashboard.forms.no_workspace_body') }}</p>
                <UButton class="mt-5" :label="$t('dashboard.workspace.create')" @click="showCreateWorkspace = true" />
              </div>

              <div
                v-else-if="showEmptyState"
                class="rounded-xl bg-white px-4 py-10 sm:px-6 sm:py-14"
                data-testid="dashboard-empty-state"
                data-tour="quick-start"
              >
                <div class="mx-auto max-w-xl text-center">
                  <div
                    class="mx-auto flex h-16 w-16 items-center justify-center rounded-xl bg-brand-50 ring-1 ring-brand-200/70 text-brand-700"
                    aria-hidden="true"
                  >
                    <UIcon name="i-heroicons-document-plus" class="h-8 w-8" />
                  </div>
                  <h2 class="mt-4 text-lg font-semibold text-ink-900">
                    {{ $t('dashboard.forms.empty_state_title') }}
                  </h2>
                  <p class="mx-auto mt-1.5 max-w-md text-sm leading-relaxed text-ink-600">
                    {{ $t(canManageForms ? 'dashboard.forms.empty_state_body' : 'dashboard.forms.readonly_empty') }}
                  </p>
                </div>

                <div
                  v-if="canManageForms"
                  class="mx-auto mt-7 grid gap-3 sm:grid-cols-2"
                  :class="aiAvailable ? 'max-w-3xl lg:grid-cols-3' : 'max-w-xl'"
                >
                  <button
                    v-if="aiAvailable"
                    type="button"
                    class="group flex items-start gap-3.5 rounded-xl border border-brand-200/70 bg-brand-50/60 p-4 text-start t-default hover:-translate-y-0.5 hover:border-brand-300 hover:shadow-sm sm:p-5"
                    data-testid="dashboard-quickstart-ai"
                    @click="startWithAi"
                  >
                    <span
                      class="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-xl bg-brand-600 text-white"
                      aria-hidden="true"
                    >
                      <UIcon name="i-heroicons-sparkles" class="h-5 w-5" />
                    </span>
                    <span class="min-w-0">
                      <span class="flex flex-wrap items-center gap-2">
                        <span class="text-sm font-semibold text-ink-900">{{ $t('dashboard.forms.quick_start.ai_title') }}</span>
                        <span
                          v-if="!canUseAi"
                          class="rounded-full bg-ink-100 px-2 py-0.5 text-[11px] font-medium text-ink-700"
                        >
                          {{ $t('forms.create.base.ai_unavailable_badge') }}
                        </span>
                      </span>
                      <span class="mt-0.5 block text-xs leading-relaxed text-ink-500">{{ $t('dashboard.forms.quick_start.ai_body') }}</span>
                    </span>
                  </button>

                  <NuxtLink
                    :to="{ name: 'forms-create' }"
                    prefetch-on="interaction"
                    class="group flex items-start gap-3.5 rounded-xl border p-4 text-start t-default hover:-translate-y-0.5 hover:shadow-sm sm:p-5"
                    :class="aiAvailable
                      ? 'border-ink-200/70 bg-white/70 hover:border-brand-200 hover:bg-white'
                      : 'border-brand-200/70 bg-brand-50/60 hover:border-brand-300'"
                    data-testid="dashboard-quickstart-blank"
                  >
                    <span
                      class="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-xl"
                      :class="aiAvailable ? 'bg-brand-50 text-brand-600 ring-1 ring-brand-200/70' : 'bg-brand-600 text-white'"
                      aria-hidden="true"
                    >
                      <UIcon name="i-heroicons-plus" class="h-5 w-5" />
                    </span>
                    <span class="min-w-0">
                      <span class="block text-sm font-semibold text-ink-900">{{ $t('dashboard.forms.quick_start.blank_title') }}</span>
                      <span class="mt-0.5 block text-xs leading-relaxed text-ink-500">{{ $t('dashboard.forms.quick_start.blank_body') }}</span>
                    </span>
                  </NuxtLink>

                  <NuxtLink
                    :to="{ name: 'templates' }"
                    prefetch-on="interaction"
                    class="group flex items-start gap-3.5 rounded-xl border border-ink-200/70 bg-white/70 p-4 text-start t-default hover:-translate-y-0.5 hover:border-brand-200 hover:bg-white hover:shadow-sm sm:p-5"
                    data-testid="dashboard-quickstart-templates"
                  >
                    <span
                      class="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-600 ring-1 ring-brand-200/70"
                      aria-hidden="true"
                    >
                      <UIcon name="i-heroicons-document-duplicate" class="h-5 w-5" />
                    </span>
                    <span class="min-w-0">
                      <span class="block text-sm font-semibold text-ink-900">{{ $t('dashboard.forms.quick_start.template_title') }}</span>
                      <span class="mt-0.5 block text-xs leading-relaxed text-ink-500">{{ $t('dashboard.forms.quick_start.template_body') }}</span>
                    </span>
                  </NuxtLink>
                </div>
              </div>

              <div
                v-else-if="isInitialLoading"
                :class="view === 'grid' ? 'grid gap-4 lg:grid-cols-2 xl:grid-cols-3' : 'flex flex-col gap-3'"
                data-testid="dashboard-loading-skeletons"
              >
                <FormCardSkeleton v-for="n in 6" :key="`skeleton-${n}`" :view="view" />
              </div>

              <div
                v-else-if="!hasLoadError && forms.length === 0"
                class="flex flex-col gap-4"
              >
                <div
                  class="surface-panel-soft rounded-2xl border border-dashed border-ink-200/80 px-6 text-center"
                  :class="showTemplateSuggestions ? 'py-8' : 'py-12'"
                  data-testid="dashboard-no-results"
                >
                  <span
                    class="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-ink-50 text-ink-300"
                    aria-hidden="true"
                  >
                    <UIcon name="i-heroicons-magnifying-glass" class="h-6 w-6" />
                  </span>
                  <h2 class="mt-3 text-base font-semibold text-ink-800">
                    {{ $t(searchedWithoutForms ? 'dashboard.forms.no_forms_yet_title' : 'dashboard.forms.no_results_title') }}
                  </h2>
                  <p class="mt-1 text-sm text-ink-500">
                    {{ $t(searchedWithoutForms ? 'dashboard.forms.no_forms_yet_hint' : 'dashboard.forms.no_results_hint') }}
                  </p>
                  <UButton
                    class="mt-3"
                    color="neutral"
                    variant="soft"
                    size="sm"
                    :label="$t(searchedWithoutForms ? 'dashboard.forms.clear_search' : 'dashboard.forms.clear_filters')"
                    data-testid="dashboard-no-results-clear"
                    @click="clearFilters"
                  />
                </div>
                <DashboardTemplateSuggestions
                  v-if="showTemplateSuggestions"
                  :query="suggestionQuery"
                  :ai-available="aiAvailable"
                  @start-ai="startWithAi"
                />
              </div>

              <div
                v-else-if="forms.length"
                class="t-default"
                :class="{ 'opacity-55': isUpdatingResults }"
                :aria-busy="isUpdatingResults"
                :inert="isUpdatingResults || undefined"
              >
                <div
                  :class="view === 'grid' ? 'grid gap-4 lg:grid-cols-2 xl:grid-cols-3' : 'flex flex-col gap-3'"
                  data-testid="dashboard-form-grid"
                  data-tour="forms-list"
                >
                  <FormCard
                    v-for="form in forms"
                    :key="form.id"
                    :form="form"
                    :view="view"
                    :selectable="canManageForms"
                    :can-edit="canManageForms"
                    :selection-disabled="selectedIds.length >= selectionLimit && !selectedIds.includes(form.id)"
                    :selected="selectedIds.includes(form.id)"
                    :workspace-id="workspaceId"
                    :folder-name="folders.find(folder => folder.id === form.folder_id)?.name"
                    :signing-paused-hint="form.collects_signatures ? signingPausedHint : ''"
                    data-testid="dashboard-form-card"
                    @update:selected="(val) => toggleSelect(form.id, val)"
                  />
                </div>
              </div>

              <p v-if="selectedIds.length >= selectionLimit" class="mt-3 text-sm text-ink-600" role="status">
                {{ $t('dashboard.bulk.limit', { count: selectionLimit }) }}
              </p>
              <div v-if="hasNextPage" class="flex justify-center mt-6">
                <UButton
                  color="neutral"
                  variant="soft"
                  :label="$t(isFetchNextPageError ? 'dashboard.forms.retry' : 'dashboard.forms.load_more')"
                  :loading="isFetchingNextPage"
                  :disabled="isFetching || isFetchingNextPage || isUpdatingResults"
                  data-testid="dashboard-load-more"
                  @click="loadMore"
                />
              </div>

              <template #fallback>
                <div :class="view === 'grid' ? 'grid gap-4 lg:grid-cols-2 xl:grid-cols-3' : 'flex flex-col gap-3'" data-testid="dashboard-ssr-fallback">
                  <FormCardSkeleton v-for="n in 6" :key="`ssr-skeleton-${n}`" :view="view" />
                </div>
              </template>
            </ClientOnly>
        </div>

        <ClientOnly>
          <div
            v-if="showSummary"
            v-show="activeView === 'insights'"
            id="dashboard-panel-insights"
            role="tabpanel"
            aria-labelledby="dashboard-tab-insights"
            tabindex="0"
            class="space-y-5"
            data-testid="dashboard-insights"
          >
            <!-- Workspace totals belong to the tab that exists for them. -->
            <KpiCards
              :stats="stats"
              :counts="counts"
              :weekly-series="weeklySeries"
              :loading="isInitialLoading"
            />
            <div class="grid gap-5 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
              <div class="min-w-0 space-y-5">
                <ResponseTrend :values="weeklySeries" :dates="stats.trend_dates" />
                <OnboardingChecklist
                  v-if="canManageForms"
                  :counts="counts"
                  :stats="stats"
                  @show-drafts="showDrafts"
                  @show-public="showPublishedForms"
                />
              </div>
              <ActivityFeed :workspace-id="workspaceId" :enabled="activeView === 'insights'" />
            </div>
          </div>
        </ClientOnly>
      </div>
    </div>

    <!-- Multi-select bulk action bar -->
    <ClientOnly>
      <CreateWorkspaceModal
        v-if="showCreateWorkspace"
        :model-value="showCreateWorkspace"
        @close="showCreateWorkspace = false"
        @created="refetchWorkspace"
      />
      <BulkActionBar
        v-if="canManageForms && !hasLoadError"
        :key="workspaceId"
        :ids="selectedIds"
        :expected-revisions="selectedRevisions"
        :folders="folders"
        :workspace-id="workspaceId"
        :workspace="currentWorkspace"
        @clear="clearSelection"
        @done="onBulkDone"
      />
    </ClientOnly>
  </div>
</template>

<script setup>
import { refDebounced, useEventListener } from '@vueuse/core'
import { useQueryClient } from '@tanstack/vue-query'
import FormCard from '~/components/pages/home/FormCard.vue'
import FormCardSkeleton from '~/components/pages/home/FormCardSkeleton.vue'
import KpiCards from '~/components/pages/home/KpiCards.vue'
import ResponseTrend from '~/components/pages/home/ResponseTrend.vue'
import OnboardingChecklist from '~/components/pages/home/OnboardingChecklist.vue'
import FolderRail from '~/components/pages/home/FolderRail.vue'
import TagFilter from '~/components/pages/home/TagFilter.vue'
import ActivityFeed from '~/components/pages/home/ActivityFeed.vue'
import BulkActionBar from '~/components/pages/home/BulkActionBar.vue'
import FormImportModal from '~/components/pages/forms/create/FormImportModal.vue'
import BulkDocumentImportModal from '~/components/pages/forms/create/BulkDocumentImportModal.vue'
import WorkspaceBulkActions from '~/components/pages/home/WorkspaceBulkActions.vue'
import EmailVerificationBanner from '~/components/dashboard/EmailVerificationBanner.vue'
import PastDueBanner from '~/components/dashboard/PastDueBanner.vue'
import PlanGiftBanner from '~/components/dashboard/PlanGiftBanner.vue'
import PlanTrialNotice from '~/components/dashboard/PlanTrialNotice.vue'
import PlanUsageBanner from '~/components/dashboard/PlanUsageBanner.vue'
import EnterpriseUsageNotice from '~/components/enterprise/EnterpriseUsageNotice.vue'
import { useFormsList } from '~/composables/query/forms/useFormsList'
import { useAppDirection } from '~/composables/useAppDirection'
import { fieldDir } from '~/lib/bidi.js'
import { formatNumber } from '~/lib/utils.js'
import { signedAllowanceFrom } from '~/lib/billing/signed-allowance.js'
import { signedAllowanceLabels } from '~/composables/useSignedAllowance'

definePageMeta({
  middleware: ['auth'],
  layout: 'dashboard',
})

const { t, locale } = useI18n()
const queryClient = useQueryClient()
const { isRtl } = useAppDirection()
const CreateWorkspaceModal = defineAsyncComponent(() => import('~/components/workspaces/CreateWorkspaceModal.vue'))
// Loads the public template catalog, so only a search that found no forms
// pulls it in.
const DashboardTemplateSuggestions = defineAsyncComponent(() => import('~/components/pages/home/DashboardTemplateSuggestions.vue'))
const showCreateWorkspace = ref(false)
const createFormRoute = { name: 'forms-create' }

function preloadCreateForm() {
  void preloadRouteComponents(createFormRoute)
}

useOpnSeoMeta({
  title: t('dashboard.forms.title'),
  description: t('dashboard.forms.empty_state_body'),
  // Private, auth-gated dashboard: keep it out of the index and suppress the
  // canonical/hreflang emission for `/home` (see useOpnSeoMeta).
  noindex: true,
})

// Current user — drives the personalised greeting.
const { data: currentUser } = useAuth().user()
const completeTourMutation = useAuth().completeTour('dashboard')

// --- Filter state ---
const search = ref('')
const searchInput = ref(null)
// 300ms debounce keeps the query key stable while the user is typing.
const debouncedSearch = refDebounced(search, 300)
const querySearch = computed(() => search.value.trim() === '' ? '' : debouncedSearch.value)
const statusTab = ref('all')
const sortBy = ref('recent')
const folderId = ref(null)
const tagFilter = ref('')
const favoritesOnly = ref(false)

// Folder and favorites are mutually exclusive scopes — picking one clears the
// other so the active filter is never ambiguous (the toolbar shows a single
// highlighted scope at a time).
watch(folderId, (id) => {
  if (id !== null) favoritesOnly.value = false
})
watch(favoritesOnly, (on) => {
  if (on) folderId.value = null
})

// View preference (list / grid) persisted across sessions.
const viewPreference = useCookie('formy_dashboard_view', {
  default: () => 'list',
  maxAge: 60 * 60 * 24 * 365,
})
const view = computed({
  get: () => viewPreference.value === 'grid' ? 'grid' : 'list',
  set: (value) => { viewPreference.value = value },
})

// Active top-level tab (forms list vs insights). Persisted so the user lands
// back where they left off; defaults to the forms list so it's always first.
const tabPreference = useCookie('formy_dashboard_tab', {
  default: () => 'forms',
  maxAge: 60 * 60 * 24 * 365,
})
const activeView = computed({
  get: () => tabPreference.value === 'insights' ? 'insights' : 'forms',
  set: (value) => { tabPreference.value = value },
})

// --- Workspace ---
const {
  current: currentWorkspace,
  isLoading: isWorkspaceLoading,
  isFetching: isFetchingWorkspace,
  isError: isWorkspaceError,
  refetch: refetchWorkspace,
} = useCurrentWorkspace()
const workspaceId = computed(() => currentWorkspace.value?.id ?? null)
const canManageForms = computed(() => !!workspaceId.value && !currentWorkspace.value?.is_readonly)

// Every signed document on the account is used: live forms that collect
// signatures are not plainly "published", so their cards say signing is
// paused, and until when. Worked out once for the whole list.
const signedBillingEnabled = useFeatureFlagRef('billing.enabled', false)
const signingPausedHint = computed(() => {
  const allowance = signedBillingEnabled.value ? signedAllowanceFrom(currentWorkspace.value) : null
  if (allowance?.state !== 'exhausted') return ''
  const labels = signedAllowanceLabels(allowance, { t, locale: locale.value, tier: currentWorkspace.value?.plan_tier })
  return labels.date
    ? t('signed_allowance.badge_hint', { date: labels.date })
    : t('signed_allowance.badge_hint_undated')
})
const aiAvailable = useFeatureFlagRef('ai_features', false)
const canUseAi = computed(() => Boolean(currentWorkspace.value?.features?.ai_generation))

function startWithAi() {
  if (!canUseAi.value) {
    useAppModals().openUserSettings('billing')
    return
  }
  navigateTo({ name: 'forms-create', query: { base: 'ai' } })
}

// --- Data ---
const {
  forms,
  counts,
  stats,
  folders,
  tags,
  total,
  isLoading,
  isError,
  isFetchNextPageError,
  isFetching,
  isFetchingNextPage,
  isPlaceholderData,
  hasNextPage,
  fetchNextPage,
  refetch,
} = useFormsList(workspaceId, {
  search: querySearch,
  status: statusTab,
  sort: sortBy,
  folder: folderId,
  tag: tagFilter,
  favorite: favoritesOnly,
  enabled: computed(() => !!workspaceId.value && import.meta.client),
  staleTime: 15_000,
  refetchOnMount: 'always',
})

// --- Multi-select ---
const selectionLimit = 100
const selectedIds = ref([])
const selectedRevisions = ref({})
const selectableIds = computed(() => forms.value.slice(0, selectionLimit).map(form => form.id))
const selectionState = computed(() => {
  if (!selectedIds.value.length) return false
  return selectableIds.value.every(id => selectedIds.value.includes(id)) ? true : 'indeterminate'
})

function toggleSelect(id, value) {
  if (isUpdatingResults.value || !canManageForms.value) return
  const has = selectedIds.value.includes(id)
  if (value && !has && selectedIds.value.length < selectionLimit) {
    selectedRevisions.value[id] = forms.value.find(form => form.id === id)?.definition_revision
    selectedIds.value = [...selectedIds.value, id]
  } else if (!value && has) {
    selectedIds.value = selectedIds.value.filter((x) => x !== id)
    delete selectedRevisions.value[id]
  }
}
function clearSelection() {
  selectedIds.value = []
  selectedRevisions.value = {}
}
function toggleSelectVisible(value) {
  if (isUpdatingResults.value || !canManageForms.value) return
  selectedIds.value = value === true ? [...selectableIds.value] : []
  selectedRevisions.value = Object.fromEntries(
    forms.value.filter(form => selectedIds.value.includes(form.id)).map(form => [form.id, form.definition_revision]),
  )
}
function onBulkDone(failedIds = [], requestedIds = selectedIds.value) {
  const requested = new Set(requestedIds)
  selectedIds.value = selectedIds.value.filter(id => !requested.has(id) || failedIds.includes(id))
}

watch([search, statusTab, sortBy, folderId, tagFilter, favoritesOnly, activeView], clearSelection, { flush: 'sync' })
watch(workspaceId, () => {
  clearFilters()
  clearSelection()
}, { flush: 'sync' })
watch(canManageForms, (canManage) => {
  if (!canManage) clearSelection()
}, { flush: 'sync' })
watch(forms, (items) => {
  const visibleIds = new Set(items.map(form => form.id))
  const visibleSelection = selectedIds.value.filter(id => visibleIds.has(id))
  if (visibleSelection.length !== selectedIds.value.length) selectedIds.value = visibleSelection
}, { flush: 'sync' })

// --- Toolbar option lists ---
const tabItems = computed(() => [
  { value: 'all', label: t('dashboard.forms.tabs.all', { count: counts.value?.all ?? 0 }) },
  { value: 'public', label: t('dashboard.forms.tabs.published', { count: counts.value?.public ?? 0 }) },
  { value: 'draft', label: t('dashboard.forms.tabs.draft', { count: counts.value?.draft ?? 0 }) },
])

const sortItems = computed(() => [
  { value: 'recent', label: t('dashboard.forms.sort.recent') },
  { value: 'created', label: t('dashboard.forms.sort.created') },
  { value: 'submissions', label: t('dashboard.forms.sort.submissions') },
])

// Keep the detailed insights separate while workspace totals remain visible.
const viewTabs = computed(() => [
  { value: 'forms', label: t('dashboard.nav.forms'), icon: 'i-heroicons-document-text' },
  { value: 'insights', label: t('dashboard.nav.insights'), icon: 'i-heroicons-chart-bar' },
])

// --- Summary / KPIs ---
const showSummary = computed(() => (counts.value?.all ?? 0) > 0)

const weeklySeries = computed(() => stats.value?.trend ?? [])
const userName = computed(() => currentUser.value?.name?.trim() ?? '')

// One-line ambient digest under the greeting. The weekly figure is only
// honest when the workspace actually returned a full 7-day series, so it
// falls back to the all-time total rather than reporting a truncated week.
const digest = computed(() => {
  const weekly = weeklySeries.value
  const hasWeek = weekly.length === 7
  const recentCount = hasWeek
    ? weekly.reduce((sum, value) => sum + (Number(value) || 0), 0)
    : Number(stats.value?.submissions ?? 0) || 0

  return {
    forms: t('dashboard.forms.summary', { count: formatNumber(stats.value?.forms ?? 0) }, Number(stats.value?.forms ?? 0)),
    published: t('dashboard.kpis.published', { count: formatNumber(counts.value?.public ?? 0) }),
    recent: t(
      hasWeek ? 'dashboard.kpis.responses_recent' : 'dashboard.kpis.responses_total',
      { count: formatNumber(recentCount) },
      recentCount
    ),
  }
})

// --- Filter / empty-state derivation ---
const hasActiveFilter = computed(
  () =>
    (search.value || '').trim() !== '' ||
    statusTab.value !== 'all' ||
    folderId.value !== null ||
    (tagFilter.value || '') !== '' ||
    favoritesOnly.value === true
)
const isInitialLoading = computed(
  () => isWorkspaceLoading?.value || isLoading.value || (isFetching.value && forms.value.length === 0)
)
const hasLoadError = computed(() => isWorkspaceError?.value || isError?.value)
const isRetrying = computed(() => isWorkspaceError?.value ? isFetchingWorkspace?.value : isFetching.value)
const showEmptyState = computed(
  () => !!workspaceId.value && !isInitialLoading.value && !hasLoadError.value &&
    counts.value.all === 0 && forms.value.length === 0 && !hasActiveFilter.value
)
const isUpdatingResults = computed(() =>
  isPlaceholderData.value ||
  (isFetching.value && !isFetchingNextPage.value) ||
  search.value.trim() !== querySearch.value.trim()
)
// The search box only covers this workspace's forms. A search that finds none
// may be someone looking for a form we have as a template, so offer those.
const suggestionQuery = computed(() => querySearch.value.trim())
const showTemplateSuggestions = computed(() => canManageForms.value && suggestionQuery.value !== '')
const searchedWithoutForms = computed(() => (counts.value?.all ?? 0) === 0 && search.value.trim() !== '')

const activeFilters = computed(() => {
  const filters = []
  if (search.value.trim()) filters.push({ key: 'search', label: t('dashboard.forms.search_filter', { query: search.value.trim() }) })
  if (statusTab.value !== 'all') filters.push({ key: 'status', label: tabItems.value.find((tab) => tab.value === statusTab.value)?.label })
  if (folderId.value !== null) filters.push({ key: 'folder', label: folders.value.find((folder) => folder.id === folderId.value)?.name || t('dashboard.folders.label') })
  if (tagFilter.value) filters.push({ key: 'tag', label: `#${tagFilter.value}` })
  if (favoritesOnly.value) filters.push({ key: 'favorite', label: t('dashboard.folders.favorites') })
  return filters
})

function removeFilter(key) {
  if (key === 'search') search.value = ''
  if (key === 'status') statusTab.value = 'all'
  if (key === 'folder') folderId.value = null
  if (key === 'tag') tagFilter.value = ''
  if (key === 'favorite') favoritesOnly.value = false
}

const loadErrorDescription = computed(() => {
  if (isFetchNextPageError.value) return t('dashboard.forms.load_more_error')
  return t(forms.value.length ? 'dashboard.forms.refresh_error' : 'dashboard.forms.load_error_body')
})

function retryForms() {
  if (isRetrying.value) return
  if (isWorkspaceError?.value) return refetchWorkspace()
  if (isFetchNextPageError.value) fetchNextPage()
  else refetch()
}

function loadMore() {
  if (!hasNextPage.value || isFetching.value || isFetchingNextPage.value || isUpdatingResults.value) return
  fetchNextPage()
}

function refreshDashboard() {
  queryClient.invalidateQueries({ queryKey: ['workspace-activity', workspaceId.value] })
  return retryForms()
}
function clearSearch() {
  search.value = ''
  searchInput.value?.inputRef?.focus()
}
function clearFilters() {
  search.value = ''
  statusTab.value = 'all'
  folderId.value = null
  tagFilter.value = ''
  favoritesOnly.value = false
}

function showDrafts() {
  clearFilters()
  activeView.value = 'forms'
  statusTab.value = 'draft'
}

function showPublishedForms() {
  clearFilters()
  activeView.value = 'forms'
  statusTab.value = 'public'
  nextTick(() => document.getElementById('dashboard-tab-forms')?.focus())
}

function onTabKeydown(event, index) {
  let target
  if (event.key === 'Home') target = 0
  else if (event.key === 'End') target = viewTabs.value.length - 1
  else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
    const forward = event.key === (isRtl.value ? 'ArrowLeft' : 'ArrowRight')
    target = (index + (forward ? 1 : -1) + viewTabs.value.length) % viewTabs.value.length
  } else return

  event.preventDefault()
  activeView.value = viewTabs.value[target].value
  event.currentTarget.parentElement.querySelectorAll('[role="tab"]')[target]?.focus()
}

useEventListener('keydown', (event) => {
  if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey) return
  if (event.target instanceof Element && event.target.closest('input, textarea, select, [contenteditable="true"], [role="dialog"]')) return
  if (document.querySelector('[role="dialog"], .driver-overlay')) return
  event.preventDefault()
  activeView.value = 'forms'
  nextTick(() => searchInput.value?.inputRef?.focus())
})

// --- Guided tour (first visit only) ---
//
// Auto-starts once the dashboard has actually painted, gated on the server-side
// `dashboard_tour_completed_at` flag so it follows the user across devices
// rather than per browser. Completion is written as soon as the tour closes —
// finished or skipped — so it never re-appears. `tourAttempted` guards against
// the watcher re-firing while the write is in flight.
const { startTour } = useDashboardTour()
const tourAttempted = ref(false)

if (import.meta.client) {
  // Declared up front because the watcher is `immediate`: its first run is
  // synchronous, inside the `watch()` call itself, so a `const` assigned from
  // the return value would still be in its temporal dead zone. A returning user
  // with both the cached user and the page state already resolved hits exactly
  // that path.
  let stopTourWatcher = () => {}
  stopTourWatcher = watch(
    [() => currentUser.value, () => isInitialLoading.value, hasLoadError, workspaceId],
    () => {
      if (tourAttempted.value) return
      if (!currentUser.value || currentUser.value.dashboard_tour_completed_at) return
      // Wait for the real dashboard (list or empty state) so the tour never
      // highlights a skeleton that is about to be replaced.
      if (isInitialLoading.value || hasLoadError.value || !workspaceId.value) return

      tourAttempted.value = true
      stopTourWatcher()
      // `waitForAnchors` observes the DOM until the anchors are actually
      // painted, instead of guessing with a fixed delay — banners above the
      // list keep shifting the layout after the data resolves.
      startTour({
        auto: true,
        waitForAnchors: true,
        onFinish: () => completeTourMutation.mutate(),
      })
    },
    { immediate: true }
  )

  // If the immediate run already started the tour it could only stop the no-op
  // placeholder, so the real handle is released here instead.
  if (tourAttempted.value) stopTourWatcher()
}
</script>

<style scoped>
.dashboard-home {
  min-height: inherit;
  border-radius: inherit;
  background: radial-gradient(ellipse at 100% 0%, var(--color-brand-50), transparent 30rem);
}

@media (prefers-reduced-motion: no-preference) {
  .home-intro {
    animation: home-intro-in 240ms var(--ease-out) both;
  }

  @keyframes home-intro-in {
    from { opacity: 0; transform: translateY(5px); }
    to { opacity: 1; transform: translateY(0); }
  }
}

.dashboard-home :deep(input[type="search"]::-webkit-search-cancel-button) {
  display: none;
}
</style>
