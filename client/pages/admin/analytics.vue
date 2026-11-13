<template>
  <section
    class="min-w-0 space-y-5"
    :aria-label="t('admin.backoffice.analytics.title')"
    data-testid="analytics-dashboard"
  >
    <header class="border-b border-neutral-200 pb-4 dark:border-neutral-800">
      <div class="flex flex-col gap-4 xl:flex-row xl:items-start xl:justify-between">
        <div class="max-w-2xl">
          <h2 class="text-xl font-semibold text-neutral-950 dark:text-neutral-50">
            {{ t('admin.backoffice.analytics.title') }}
          </h2>
          <p class="mt-1 text-sm leading-6 text-neutral-500">
            {{ t('admin.backoffice.analytics.subtitle') }}
          </p>
        </div>

        <div class="flex max-w-full flex-wrap items-center gap-2">
          <div
            class="flex max-w-full gap-1 overflow-x-auto rounded-lg border border-neutral-200 bg-neutral-50 p-1 dark:border-neutral-700 dark:bg-neutral-900"
            role="group"
            :aria-label="t('admin.backoffice.analytics.range_label')"
          >
            <UButton
              v-for="option in rangeOptions"
              :key="option.value"
              size="xs"
              :variant="range === option.value ? 'solid' : 'ghost'"
              :color="range === option.value ? 'primary' : 'neutral'"
              class="shrink-0"
              :aria-pressed="range === option.value"
              :data-testid="`analytics-range-${option.value}`"
              @click="selectRange(option.value)"
            >
              {{ option.label }}
            </UButton>
            <UButton
              size="xs"
              :variant="range === 'custom' ? 'solid' : 'ghost'"
              :color="range === 'custom' ? 'primary' : 'neutral'"
              class="shrink-0"
              icon="i-heroicons-calendar"
              :aria-pressed="range === 'custom'"
              data-testid="analytics-range-custom"
              @click="openCustomRange"
            >
              {{ t('admin.backoffice.analytics.range_custom') }}
            </UButton>
          </div>
          <UTooltip :text="comparisonAvailable ? t('admin.backoffice.analytics.compare_toggle') : t('admin.backoffice.analytics.compare_unavailable')">
            <UButton
              color="neutral"
              :variant="compare && comparisonAvailable ? 'solid' : 'outline'"
              size="sm"
              icon="i-heroicons-arrows-right-left"
              data-testid="analytics-compare"
              :disabled="!comparisonAvailable"
              :aria-pressed="compare && comparisonAvailable"
              :aria-label="t('admin.backoffice.analytics.compare_toggle')"
              @click="toggleCompare"
            />
          </UTooltip>
          <UTooltip :text="t('admin.backoffice.analytics.export')">
            <UButton
              color="neutral"
              variant="outline"
              size="sm"
              icon="i-heroicons-arrow-down-tray"
              data-testid="analytics-export"
              :disabled="!data"
              :aria-label="t('admin.backoffice.analytics.export')"
              @click="exportAnalytics"
            />
          </UTooltip>
          <UTooltip :text="t('admin.backoffice.analytics.refresh')">
            <UButton
              color="neutral"
              variant="outline"
              size="sm"
              icon="i-heroicons-arrow-path"
              data-testid="analytics-refresh"
              :loading="isRefreshing"
              :aria-label="t('admin.backoffice.analytics.refresh')"
              @click="refreshAnalytics"
            />
          </UTooltip>
        </div>
      </div>

      <!--
        Only rendered once the operator asks for a hand-picked window. A pair
        of date inputs permanently parked next to the presets would imply the
        presets are the fallback, when they are what almost every visit wants.
      -->
      <div
        v-if="range === 'custom'"
        class="mt-3 flex flex-wrap items-end gap-3 rounded-lg border border-neutral-200 bg-neutral-50 p-3 dark:border-neutral-700 dark:bg-neutral-900"
        data-testid="analytics-custom-range"
      >
        <div>
          <label
            :for="customFromId"
            class="block text-xs font-medium text-neutral-600 dark:text-neutral-300"
          >{{ t('admin.backoffice.analytics.range_from') }}</label>
          <UInput
            :id="customFromId"
            v-model="customFrom"
            type="date"
            dir="ltr"
            size="sm"
            class="mt-1"
            :max="today"
            data-testid="analytics-custom-from"
          />
        </div>
        <div>
          <label
            :for="customToId"
            class="block text-xs font-medium text-neutral-600 dark:text-neutral-300"
          >{{ t('admin.backoffice.analytics.range_to') }}</label>
          <UInput
            :id="customToId"
            v-model="customTo"
            type="date"
            dir="ltr"
            size="sm"
            class="mt-1"
            :max="today"
            data-testid="analytics-custom-to"
          />
        </div>
        <UButton
          size="sm"
          color="primary"
          :disabled="!canApplyCustomRange"
          data-testid="analytics-custom-apply"
          @click="applyCustomRange"
        >
          {{ t('admin.backoffice.analytics.range_apply') }}
        </UButton>
        <p
          v-if="customRangeError"
          class="text-xs text-rose-600 dark:text-rose-400"
          role="alert"
          data-testid="analytics-custom-error"
        >
          {{ customRangeError }}
        </p>
      </div>

      <div
        v-if="data"
        class="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-neutral-500"
        role="status"
        aria-live="polite"
      >
        <span class="inline-flex items-center gap-1.5">
          <UIcon
            name="i-heroicons-calendar-days"
            class="size-4"
            aria-hidden="true"
          />
          {{ periodLabel }}
        </span>
        <span class="inline-flex items-center gap-1.5">
          <UIcon
            name="i-heroicons-clock"
            class="size-4"
            aria-hidden="true"
          />
          {{ generatedLabel }}
        </span>
        <span>{{ granularityLabel }}</span>
        <span
          v-if="compareEnabled && comparisonPeriodLabel"
          data-testid="analytics-compare-period"
        >{{ comparisonPeriodLabel }}</span>
        <span v-if="isRefreshing">
          {{ t('admin.backoffice.analytics.updating') }}
        </span>
      </div>
    </header>

    <BackofficeCreatorActivation />
    <BackofficeCreatorReturn />
    <BackofficeSignupRefFunnel />
    <BackofficePartnerFunnel />

    <div
      v-if="isInitialLoading"
      class="space-y-5"
      data-testid="analytics-loading"
      aria-busy="true"
    >
      <div class="grid grid-cols-2 overflow-hidden rounded-lg border border-neutral-200 sm:grid-cols-3 xl:grid-cols-6 dark:border-neutral-800">
        <USkeleton
          v-for="index in 6"
          :key="index"
          class="h-28 rounded-none"
        />
      </div>
      <div class="rounded-lg border border-neutral-200 dark:border-neutral-800">
        <div class="space-y-2 border-b border-neutral-200 p-4 dark:border-neutral-800">
          <USkeleton class="h-4 w-48" />
          <USkeleton class="h-3 w-full max-w-xl" />
        </div>
        <div class="grid grid-cols-2 border-b border-neutral-200 sm:grid-cols-4 dark:border-neutral-800">
          <div
            v-for="index in 4"
            :key="index"
            class="space-y-2 p-3"
          >
            <USkeleton class="h-3 w-24" />
            <USkeleton class="h-5 w-16" />
          </div>
        </div>
        <div class="p-3 sm:p-5">
          <USkeleton class="h-80 rounded-lg" />
        </div>
      </div>
      <div class="grid gap-4 lg:grid-cols-3">
        <USkeleton class="h-80 rounded-lg lg:col-span-2" />
        <USkeleton class="h-80 rounded-lg" />
      </div>
    </div>

    <div
      v-else-if="isError && !data"
      class="rounded-lg border border-rose-200 bg-rose-50 p-5 dark:border-rose-900 dark:bg-rose-950/30"
      data-testid="analytics-error"
      role="alert"
    >
      <div class="flex items-start gap-3">
        <UIcon
          name="i-heroicons-exclamation-triangle"
          class="mt-0.5 size-5 shrink-0 text-rose-600 dark:text-rose-400"
          aria-hidden="true"
        />
        <div class="min-w-0">
          <h3 class="font-semibold text-rose-900 dark:text-rose-100">
            {{ t('admin.backoffice.analytics.error_title') }}
          </h3>
          <p class="mt-1 text-sm text-rose-800 dark:text-rose-200">
            {{ errorMessage || t('admin.backoffice.analytics.error_description') }}
          </p>
          <UButton
            class="mt-4"
            color="error"
            variant="solid"
            size="sm"
            icon="i-heroicons-arrow-path"
            data-testid="analytics-retry"
            @click="retryAnalytics"
          >
            {{ t('admin.backoffice.analytics.retry') }}
          </UButton>
        </div>
      </div>
    </div>

    <template v-else-if="data">
      <UAlert
        v-if="missingSections.length"
        color="warning"
        variant="subtle"
        icon="i-heroicons-exclamation-circle"
        :title="t('admin.backoffice.analytics.partial_title')"
        :description="partialDataDescription"
        data-testid="analytics-partial"
      />

      <div
        v-if="isEmpty"
        class="rounded-lg border border-dashed border-neutral-300 px-5 py-16 text-center dark:border-neutral-700"
        data-testid="analytics-empty"
      >
        <UIcon
          name="i-heroicons-chart-bar-square"
          class="mx-auto size-8 text-neutral-400"
          aria-hidden="true"
        />
        <h3 class="mt-3 font-semibold text-neutral-900 dark:text-neutral-100">
          {{ t('admin.backoffice.analytics.empty_title') }}
        </h3>
        <p class="mx-auto mt-1 max-w-md text-sm text-neutral-500">
          {{ t('admin.backoffice.analytics.empty_description') }}
        </p>
        <UButton
          v-if="range !== 'all'"
          class="mt-4"
          color="neutral"
          variant="outline"
          size="sm"
          icon="i-heroicons-arrows-pointing-out"
          data-testid="analytics-empty-widen"
          @click="widenToAllTime"
        >
          {{ t('admin.backoffice.analytics.empty_widen') }}
        </UButton>
      </div>

      <template v-else>
        <!--
          A way into a very long page. Ten sections run to roughly seven
          thousand pixels, so every section below the third is reached only by
          scrolling until a heading looks familiar — which is how a panel that
          ships, renders and is correct still gets reported as missing.

          Plain anchors, no scroll hijacking: the browser's own behaviour is
          already the right one, works before hydration, and leaves the address
          bar carrying the section so a link to it can be shared. Wraps rather
          than scrolls sideways, because a hidden overflow row on a phone is
          just a differently-shaped hiding place.
        -->
        <nav
          class="mb-5 flex flex-wrap gap-1.5"
          :aria-label="t('admin.backoffice.analytics.sections_nav')"
          data-testid="analytics-section-index"
        >
          <a
            v-for="link in sectionIndex"
            :key="link.id"
            :href="`#${link.id}`"
            class="rounded-full border border-neutral-200 px-2.5 py-1 text-xs text-neutral-600 transition-colors hover:border-neutral-300 hover:bg-neutral-50 hover:text-neutral-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 dark:border-neutral-800 dark:text-neutral-400 dark:hover:border-neutral-700 dark:hover:bg-neutral-900 dark:hover:text-neutral-100"
          >
            {{ link.label }}
          </a>
        </nav>

        <section :aria-labelledby="'analytics-overview-title'">
          <div class="mb-3 flex items-end justify-between gap-3">
            <div>
              <h3
                id="analytics-overview-title"
                class="font-semibold text-neutral-950 dark:text-neutral-50"
              >
                {{ t('admin.backoffice.analytics.overview_title') }}
              </h3>
              <p class="mt-0.5 text-xs text-neutral-500">
                {{ t('admin.backoffice.analytics.comparison_context') }}
              </p>
            </div>
          </div>
          <div class="grid grid-cols-2 overflow-hidden rounded-lg border border-neutral-200 sm:grid-cols-3 xl:grid-cols-6 dark:border-neutral-800 [&>*]:border-b [&>*]:border-s [&>*]:border-neutral-200 sm:[&>*:nth-last-child(-n+3)]:border-b-0 xl:[&>*]:border-b-0 dark:[&>*]:border-neutral-800">
            <BackofficeAnalyticsMetric
              v-for="metric in overviewMetrics"
              :key="metric.key"
              :label="metric.label"
              :value="metric.value"
              :icon="metric.icon"
              :comparison-label="metric.comparisonLabel"
              :comparison-tone="metric.comparisonTone"
              :hint="metric.hint"
              :to="metric.to"
            />
          </div>
        </section>

        <section
          class="rounded-lg border border-neutral-200 bg-white dark:border-neutral-800 dark:bg-neutral-950"
          :aria-labelledby="'analytics-trends-title'"
        >
          <div class="border-b border-neutral-200 p-4 dark:border-neutral-800">
            <h3
              id="analytics-trends-title"
              class="font-semibold text-neutral-950 dark:text-neutral-50"
            >
              {{ t('admin.backoffice.analytics.trends_title') }}
            </h3>
            <p class="mt-1 text-xs text-neutral-500">
              {{ t('admin.backoffice.analytics.trends_description') }}
            </p>
          </div>
          <div class="grid grid-cols-2 border-b border-neutral-200 sm:grid-cols-4 dark:border-neutral-800">
            <div
              v-for="item in trendSummaryItems"
              :key="item.label"
              class="p-3"
            >
              <p class="text-xs text-neutral-500">
                {{ item.label }}
              </p>
              <p
                class="mt-1 font-mono text-lg font-semibold text-neutral-900 dark:text-neutral-100"
                dir="ltr"
              >
                {{ item.value }}
              </p>
              <p
                v-if="item.context"
                class="mt-0.5 truncate text-xs text-neutral-500"
              >
                {{ item.context }}
              </p>
            </div>
          </div>
          <div class="p-3 sm:p-5">
            <ClientOnly>
              <BackofficeLineChart
                :labels="trendLabels"
                :series="trendSeries"
                :tooltip-titles="trendTooltipTitles"
                :aria-label="trendChartAria"
                :locale="localeCode"
                :empty-label="t('admin.backoffice.analytics.empty')"
                :height="320"
              />
              <template #fallback>
                <USkeleton class="h-80 rounded-lg" />
              </template>
            </ClientOnly>

            <p
              v-if="partialBucketNote"
              class="mt-3 flex items-start gap-1.5 text-xs text-neutral-500"
              data-testid="analytics-partial-bucket"
            >
              <UIcon
                name="i-heroicons-information-circle"
                class="mt-0.5 size-3.5 shrink-0"
                aria-hidden="true"
              />
              <span>{{ partialBucketNote }}</span>
            </p>

            <details
              v-if="trendTableRows.length"
              class="mt-3 border-t border-neutral-200 pt-3 dark:border-neutral-800"
              data-testid="analytics-data-table"
            >
              <summary class="cursor-pointer text-xs text-neutral-500 hover:text-neutral-700 dark:hover:text-neutral-300">
                {{ t('admin.backoffice.analytics.data_table_toggle') }}
              </summary>
              <div class="mt-3 max-h-72 overflow-auto">
                <table class="w-full text-start text-xs">
                  <thead class="sticky top-0 bg-white text-neutral-500 dark:bg-neutral-950">
                    <tr class="border-b border-neutral-200 dark:border-neutral-800">
                      <th
                        scope="col"
                        class="py-1.5 pe-3 text-start font-medium"
                      >
                        {{ t('admin.backoffice.analytics.data_table_bucket') }}
                      </th>
                      <th
                        scope="col"
                        class="py-1.5 pe-3 text-start font-medium"
                      >
                        {{ t('admin.backoffice.analytics.signups_series') }}
                      </th>
                      <th
                        scope="col"
                        class="py-1.5 pe-3 text-start font-medium"
                      >
                        {{ t('admin.backoffice.analytics.submissions_series') }}
                      </th>
                      <template v-if="compareEnabled">
                        <th
                          scope="col"
                          class="py-1.5 pe-3 text-start font-medium"
                        >
                          {{ t('admin.backoffice.analytics.compare_series', { label: t('admin.backoffice.analytics.signups_series') }) }}
                        </th>
                        <th
                          scope="col"
                          class="py-1.5 text-start font-medium"
                        >
                          {{ t('admin.backoffice.analytics.compare_series', { label: t('admin.backoffice.analytics.submissions_series') }) }}
                        </th>
                      </template>
                    </tr>
                  </thead>
                  <tbody>
                    <tr
                      v-for="row in trendTableRows"
                      :key="row.key"
                      class="border-b border-neutral-100 last:border-0 dark:border-neutral-900"
                    >
                      <th
                        scope="row"
                        class="py-1.5 pe-3 text-start font-normal text-neutral-600 dark:text-neutral-300"
                      >
                        {{ row.label }}
                      </th>
                      <td
                        class="py-1.5 pe-3 font-mono"
                        dir="ltr"
                      >
                        {{ row.signups }}
                      </td>
                      <td
                        class="py-1.5 pe-3 font-mono"
                        dir="ltr"
                      >
                        {{ row.submissions }}
                      </td>
                      <template v-if="compareEnabled">
                        <td
                          class="py-1.5 pe-3 font-mono text-neutral-500"
                          dir="ltr"
                        >
                          {{ row.previousSignups }}
                        </td>
                        <td
                          class="py-1.5 font-mono text-neutral-500"
                          dir="ltr"
                        >
                          {{ row.previousSubmissions }}
                        </td>
                      </template>
                    </tr>
                  </tbody>
                </table>
              </div>
            </details>
          </div>
        </section>

        <section :aria-labelledby="'analytics-acquisition-title'">
          <div class="mb-3">
            <h3
              id="analytics-acquisition-title"
              class="font-semibold text-neutral-950 dark:text-neutral-50"
            >
              {{ t('admin.backoffice.analytics.section_acquisition') }}
            </h3>
            <p class="mt-0.5 text-xs text-neutral-500">
              {{ acquisitionCoverageLabel }}
            </p>
            <!--
              Answer rate for the self-reported question, kept next to the
              machine-capture rate. They measure different things, and reading
              a breakdown without knowing what share of the cohort it covers is
              how a 12-response sample gets treated as the whole picture.
            -->
            <p class="mt-0.5 text-xs text-neutral-500">
              {{ selfReportedCoverageLabel }}
            </p>
          </div>
          <!--
            Two lower bounds of the same thing, side by side: an assistant that
            strips the referrer leaves no first touch, and most people never
            answer the question. Neither feeds the other; the larger one is the
            number to plan with.
          -->
          <div
            v-if="analytics.acquisition?.ai_share"
            class="mb-4 rounded-lg border border-neutral-200 p-4 dark:border-neutral-800"
            data-testid="analytics-ai-share"
          >
            <h4 class="text-sm font-semibold text-neutral-800 dark:text-neutral-100">
              {{ t('admin.backoffice.analytics.ai_share_title') }}
            </h4>
            <p class="mt-0.5 text-xs text-neutral-500 dark:text-neutral-400">
              {{ t('admin.backoffice.analytics.ai_share_description') }}
            </p>
            <!--
              A phone reads each measurement as one row, the figure facing its
              label; from the small breakpoint the three stand side by side.
              The figure is an isolated LTR run inside a block that keeps the
              page direction, so it lines up under its label instead of being
              pushed to the far edge.
            -->
            <dl class="mt-3 grid gap-3 sm:grid-cols-3 sm:gap-4">
              <div
                v-for="figure in aiShareFigures"
                :key="figure.key"
                class="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 sm:block"
                :data-testid="`analytics-ai-share-${figure.key}`"
              >
                <dt class="text-xs text-neutral-500 dark:text-neutral-400">
                  {{ figure.label }}
                </dt>
                <dd
                  class="row-span-2 self-center font-semibold text-neutral-900 sm:mt-1 dark:text-neutral-100"
                  :class="figure.numeric ? 'font-mono text-lg tabular-nums' : 'text-sm'"
                >
                  <span
                    data-testid="analytics-ai-share-value"
                    :dir="figure.numeric ? 'ltr' : 'auto'"
                  >{{ figure.value }}</span>
                </dd>
                <dd class="mt-0.5 text-xs text-neutral-500 dark:text-neutral-400">
                  <NuxtLink
                    v-if="figure.to"
                    :to="figure.to"
                    :title="t('admin.backoffice.analytics.ai_share_link_hint')"
                    class="rounded-sm text-neutral-700 underline decoration-neutral-300 underline-offset-2 hover:text-primary-700 hover:decoration-current focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-500 dark:text-neutral-300 dark:decoration-neutral-600 dark:hover:text-primary-300"
                  >{{ figure.detail }}</NuxtLink>
                  <span v-else>{{ figure.detail }}</span>
                  <template v-if="figure.extra">
                    · {{ figure.extra }}
                  </template>
                </dd>
              </div>
            </dl>
          </div>
          <div class="grid gap-4 xl:grid-cols-5">
            <div class="rounded-lg border border-neutral-200 p-4 xl:col-span-2 dark:border-neutral-800">
              <h4 class="text-sm font-semibold text-neutral-800 dark:text-neutral-100">
                {{ t('admin.backoffice.analytics.acquisition_channel_title') }}
              </h4>
              <ClientOnly>
                <BackofficeDonutChart
                  :items="channelItems"
                  :aria-label="channelChartAria"
                  :empty-label="t('admin.backoffice.analytics.empty')"
                  :height="220"
                />
                <template #fallback>
                  <USkeleton class="mt-3 h-56 rounded-lg" />
                </template>
              </ClientOnly>
              <div class="mt-4 border-t border-neutral-200 pt-4 dark:border-neutral-800">
                <BackofficeAnalyticsRankedList
                  :title="t('admin.backoffice.analytics.channel_list_title')"
                  :items="channelRows"
                  :total="channelTotal"
                  :format-key="channelListLabel"
                  :link-for="channelLink"
                  :link-hint="t('admin.backoffice.analytics.channel_link_hint')"
                  :empty-label="t('admin.backoffice.analytics.empty')"
                />
              </div>
            </div>
            <div class="grid gap-5 rounded-lg border border-neutral-200 p-4 sm:grid-cols-2 xl:col-span-3 dark:border-neutral-800">
              <BackofficeAnalyticsRankedList
                :title="t('admin.backoffice.analytics.top_sources_title')"
                :items="analytics.acquisition?.top_sources || []"
                :total="acquisitionTotal"
                :link-for="sourceLink"
                :link-hint="t('admin.backoffice.analytics.cohort_link_hint')"
                :empty-label="t('admin.backoffice.analytics.empty')"
              />
              <BackofficeAnalyticsRankedList
                :title="t('admin.backoffice.analytics.top_mediums_title')"
                :items="analytics.acquisition?.top_mediums || []"
                :total="acquisitionTotal"
                :link-for="mediumLink"
                :link-hint="t('admin.backoffice.analytics.cohort_link_hint')"
                :empty-label="t('admin.backoffice.analytics.empty')"
              />
              <BackofficeAnalyticsRankedList
                :title="t('admin.backoffice.analytics.top_campaigns_title')"
                :items="analytics.acquisition?.top_campaigns || []"
                :total="acquisitionTotal"
                :link-for="campaignLink"
                :link-hint="t('admin.backoffice.analytics.cohort_link_hint')"
                :empty-label="t('admin.backoffice.analytics.empty')"
              />
              <BackofficeAnalyticsRankedList
                :title="t('admin.backoffice.analytics.top_landing_title')"
                :items="analytics.acquisition?.top_landing_pages || []"
                :total="acquisitionTotal"
                :link-for="landingLink"
                :link-hint="t('admin.backoffice.analytics.cohort_link_hint')"
                :empty-label="t('admin.backoffice.analytics.empty')"
              />
              <!--
                What people said when asked, next to what the browser reported.
                The two disagree constantly and that disagreement is the point:
                an ad blocker or a link pasted into a chat app erases the
                machine signal while leaving this one intact, and "a friend
                told me" has no machine equivalent at all.
              -->
              <BackofficeAnalyticsRankedList
                class="sm:col-span-2"
                :title="t('admin.backoffice.analytics.self_reported_title')"
                :items="analytics.acquisition?.self_reported || []"
                :total="acquisitionTotal"
                :format-key="selfReportedLabel"
                :link-for="selfSourceLink"
                :link-hint="t('admin.backoffice.analytics.cohort_link_hint')"
                :empty-label="t('admin.backoffice.analytics.empty')"
              />
            </div>
          </div>
        </section>

        <BackofficeAnalyticsConversion
          :conversion="analytics.conversion || {}"
          :locale="localeCode"
          :timezone="periodTimezone"
        />

        <section :aria-labelledby="'analytics-activation-title'">
          <div class="mb-3">
            <h3
              id="analytics-activation-title"
              class="font-semibold text-neutral-950 dark:text-neutral-50"
            >
              {{ t('admin.backoffice.analytics.section_activation') }}
            </h3>
            <p class="mt-0.5 text-xs text-neutral-500">
              {{ t('admin.backoffice.analytics.activation_description') }}
            </p>
          </div>
          <div class="grid gap-4 lg:grid-cols-3">
            <div class="rounded-lg border border-neutral-200 p-4 lg:col-span-2 dark:border-neutral-800">
              <h4 class="mb-1 text-sm font-semibold text-neutral-800 dark:text-neutral-100">
                {{ t('admin.backoffice.analytics.funnel_title') }}
              </h4>
              <p class="mb-3 text-xs leading-5 text-neutral-500">
                {{ t('admin.backoffice.analytics.funnel_cumulative_note') }}
              </p>
              <BackofficeFunnel
                :steps="funnelSteps"
                :empty-label="t('admin.backoffice.analytics.empty')"
                :stage-label="funnelStageLabel"
              />
            </div>
            <div class="rounded-lg border border-neutral-200 p-4 dark:border-neutral-800">
              <h4 class="text-sm font-semibold text-neutral-800 dark:text-neutral-100">
                {{ t('admin.backoffice.analytics.retention_title') }}
              </h4>
              <ClientOnly>
                <BackofficeDonutChart
                  :items="retentionItems"
                  :aria-label="retentionChartAria"
                  :empty-label="t('admin.backoffice.analytics.empty')"
                  :height="220"
                />
                <template #fallback>
                  <USkeleton class="mt-3 h-56 rounded-lg" />
                </template>
              </ClientOnly>
              <div class="mt-4 border-t border-neutral-200 pt-4 dark:border-neutral-800">
                <BackofficeAnalyticsRankedList
                  :title="t('admin.backoffice.analytics.retention_title')"
                  :items="retentionBreakdown"
                  :total="retentionTotal"
                  :format-key="retentionBucketLabel"
                  :empty-label="t('admin.backoffice.analytics.empty')"
                />
              </div>
              <div class="mt-4 border-t border-neutral-200 pt-3 dark:border-neutral-800">
                <p class="text-xs font-medium text-neutral-500">
                  {{ t('admin.backoffice.analytics.retention_links_title') }}
                </p>
                <div class="mt-2 flex flex-wrap gap-2">
                  <UButton
                    v-for="link in retentionLinks"
                    :key="link.key"
                    :to="link.to"
                    color="neutral"
                    variant="outline"
                    size="xs"
                    :data-testid="`analytics-retention-link-${link.key}`"
                  >
                    {{ link.label }}
                    <span
                      class="font-mono text-neutral-500"
                      dir="ltr"
                    >{{ formatNumber(link.value) }}</span>
                  </UButton>
                </div>
              </div>
              <p class="mt-3 text-xs text-neutral-500">
                {{ retentionCoverageLabel }}
              </p>
            </div>
          </div>
        </section>

        <section :aria-labelledby="'analytics-operations-title'">
          <div class="mb-3">
            <h3
              id="analytics-operations-title"
              class="font-semibold text-neutral-950 dark:text-neutral-50"
            >
              {{ t('admin.backoffice.analytics.operations_title') }}
            </h3>
            <p class="mt-0.5 text-xs text-neutral-500">
              {{ t('admin.backoffice.analytics.operations_description') }}
            </p>
            <p
              class="mt-2 text-sm text-neutral-600 dark:text-neutral-300"
              data-testid="analytics-run-rate-note"
            >
              {{ t('admin.backoffice.analytics.run_rate_note') }}
            </p>
            <p
              class="mt-1 text-xs text-neutral-500"
              data-testid="analytics-financial-coverage"
            >
              {{ financialCoverageLabel }}
            </p>
            <p
              class="mt-1 text-xs text-neutral-500"
              data-testid="analytics-financial-scope"
            >
              {{ financialScopeLabel }}
            </p>
          </div>
          <div class="grid gap-4 xl:grid-cols-3">
            <div class="rounded-lg border border-neutral-200 xl:col-span-2 dark:border-neutral-800">
              <div class="grid grid-cols-2 border-b border-neutral-200 sm:grid-cols-4 dark:border-neutral-800">
                <div
                  v-for="metric in revenueMetrics"
                  :key="metric.label"
                  class="p-4"
                  :data-testid="`analytics-financial-${metric.key}`"
                >
                  <p class="text-xs text-neutral-500">
                    {{ metric.label }}
                  </p>
                  <p
                    class="mt-1 font-mono text-lg font-semibold text-neutral-900 dark:text-neutral-100"
                    dir="ltr"
                  >
                    {{ metric.value }}
                  </p>
                  <p
                    v-if="metric.hint"
                    class="mt-1 text-xs text-neutral-500"
                    data-testid="analytics-financial-hint"
                  >
                    {{ metric.hint }}
                  </p>
                </div>
              </div>
              <div class="p-4">
                <h4 class="text-sm font-semibold text-neutral-800 dark:text-neutral-100">
                  {{ t('admin.backoffice.analytics.subscription_breakdown_title') }}
                </h4>
                <ClientOnly>
                  <BackofficeBarChart
                    :items="subscriptionStatusItems"
                    :aria-label="subscriptionStatusAria"
                    :empty-label="t('admin.backoffice.analytics.empty')"
                    :height="220"
                  />
                  <template #fallback>
                    <USkeleton class="mt-3 h-52 rounded-lg" />
                  </template>
                </ClientOnly>
                <p
                  class="mt-2 text-xs text-neutral-500"
                >
                  {{ t('admin.backoffice.analytics.subscription_groups_note') }}
                </p>
              </div>
            </div>

            <div class="space-y-4">
              <div class="rounded-lg border border-neutral-200 p-4 dark:border-neutral-800">
                <h4 class="text-sm font-semibold text-neutral-800 dark:text-neutral-100">
                  {{ t('admin.backoffice.analytics.engagement_title') }}
                </h4>
                <dl class="mt-3 grid grid-cols-2 gap-3">
                  <div
                    v-for="metric in engagementMetrics"
                    :key="metric.label"
                  >
                    <dt class="text-xs text-neutral-500">
                      {{ metric.label }}
                    </dt>
                    <dd
                      class="mt-1 font-mono font-semibold text-neutral-900 dark:text-neutral-100"
                      dir="ltr"
                    >
                      {{ metric.value }}
                    </dd>
                  </div>
                </dl>
              </div>
              <div class="rounded-lg border border-neutral-200 p-4 dark:border-neutral-800">
                <h4 class="text-sm font-semibold text-neutral-800 dark:text-neutral-100">
                  {{ t('admin.backoffice.analytics.verification_title') }}
                </h4>
                <dl class="mt-3 space-y-2">
                  <div
                    v-for="metric in verificationMetrics"
                    :key="metric.label"
                    class="flex items-center justify-between gap-3 text-xs"
                  >
                    <dt class="text-neutral-500">
                      {{ metric.label }}
                    </dt>
                    <dd
                      class="font-mono text-neutral-900 dark:text-neutral-100"
                      dir="ltr"
                    >
                      {{ metric.value }}
                    </dd>
                  </div>
                </dl>
                <p class="mt-3 border-t border-neutral-200 pt-3 text-xs leading-5 text-neutral-500 dark:border-neutral-800">
                  {{ t('admin.backoffice.analytics.verification_delivery_summary', verificationProviderCounts) }}
                </p>
              </div>
            </div>
          </div>
        </section>

        <section :aria-labelledby="'analytics-top-title'">
          <div class="mb-3">
            <h3
              id="analytics-top-title"
              class="font-semibold text-neutral-950 dark:text-neutral-50"
            >
              {{ t('admin.backoffice.analytics.section_top') }}
            </h3>
            <p class="mt-0.5 text-xs text-neutral-500">
              {{ t('admin.backoffice.analytics.top_description') }}
            </p>
          </div>
          <div class="grid gap-4 sm:grid-cols-2">
            <div class="rounded-lg border border-neutral-200 p-4 dark:border-neutral-800">
              <BackofficeAnalyticsRankedList
                :title="t('admin.backoffice.analytics.top_forms_title')"
                :items="topForms"
                :total="topFormsTotal"
                :link-for="topFormLink"
                :link-hint="t('admin.backoffice.analytics.top_form_link_hint')"
                :empty-label="t('admin.backoffice.analytics.empty')"
              />
            </div>
            <div class="rounded-lg border border-neutral-200 p-4 dark:border-neutral-800">
              <BackofficeAnalyticsRankedList
                :title="t('admin.backoffice.analytics.top_workspaces_title')"
                :items="topWorkspaces"
                :total="topWorkspacesTotal"
                :link-for="topWorkspaceLink"
                :link-hint="t('admin.backoffice.analytics.top_workspace_link_hint')"
                :empty-label="t('admin.backoffice.analytics.empty')"
              />
            </div>
          </div>
        </section>

        <section :aria-labelledby="'analytics-health-title'">
          <div class="mb-3">
            <h3
              id="analytics-health-title"
              class="font-semibold text-neutral-950 dark:text-neutral-50"
            >
              {{ t('admin.backoffice.analytics.section_health') }}
            </h3>
            <p class="mt-0.5 text-xs text-neutral-500">
              {{ t('admin.backoffice.analytics.health_description') }}
            </p>
          </div>
          <div
            class="grid gap-4 sm:grid-cols-2"
            :class="healthPanels.length === 4 ? 'xl:grid-cols-4' : 'lg:grid-cols-3'"
          >
            <div
              v-for="panel in healthPanels"
              :key="panel.key"
              class="rounded-lg border p-4"
              :class="panel.critical
                ? 'border-rose-200 bg-rose-50/50 dark:border-rose-900 dark:bg-rose-950/20'
                : 'border-neutral-200 dark:border-neutral-800'"
              :data-testid="`analytics-health-${panel.key}`"
            >
              <div class="flex items-start justify-between gap-2">
                <h4 class="text-sm font-semibold text-neutral-800 dark:text-neutral-100">
                  {{ panel.title }}
                </h4>
                <UIcon
                  :name="panel.icon"
                  class="size-4 shrink-0"
                  :class="panel.critical ? 'text-rose-500' : 'text-neutral-400'"
                  aria-hidden="true"
                />
              </div>
              <!--
                Tabular mono is for figures. Applying it to the "not available"
                wording stretched Hebrew letters across half the card and read
                as a rendering fault, so prose gets its own, quieter treatment.
              -->
              <p
                class="mt-2 font-semibold"
                :class="[
                  panel.critical ? 'text-rose-600 dark:text-rose-400' : 'text-neutral-900 dark:text-neutral-100',
                  panel.numeric ? 'font-mono text-2xl' : 'text-base text-neutral-500 dark:text-neutral-400',
                ]"
                :dir="panel.numeric ? 'ltr' : 'auto'"
              >
                {{ panel.headline }}
              </p>
              <p class="mt-1 text-xs text-neutral-500">
                {{ panel.caption }}
              </p>
              <dl
                v-if="panel.rows.length"
                class="mt-3 space-y-1.5 border-t border-neutral-200 pt-3 dark:border-neutral-800"
              >
                <div
                  v-for="row in panel.rows"
                  :key="row.label"
                  class="flex items-center justify-between gap-3 text-xs"
                >
                  <dt
                    class="min-w-0 truncate text-neutral-500"
                    dir="auto"
                  >
                    {{ row.label }}
                  </dt>
                  <!-- A status sentence is Hebrew prose, not a figure: it keeps the page's direction and font. -->
                  <dd
                    class="text-neutral-900 dark:text-neutral-100"
                    :class="row.prose ? 'min-w-0 text-end' : 'shrink-0 font-mono'"
                    :dir="row.prose ? 'auto' : 'ltr'"
                  >
                    {{ row.value }}
                  </dd>
                </div>
              </dl>
              <p
                v-if="panel.note"
                class="mt-3 text-xs leading-5 text-neutral-400"
              >
                {{ panel.note }}
              </p>
            </div>
          </div>
          <!--
            An outage is a run of days, not a rate: a whole day of refusals
            disappears inside a 90-day failure rate. Days, newest first, with
            why each failure happened.
          -->
          <div
            v-if="aiDailyRows.length"
            class="mt-4 overflow-x-auto rounded-lg border border-neutral-200 dark:border-neutral-800"
            data-testid="analytics-ai-daily"
          >
            <!-- No minimum width: the reason column is the point of the table, so on a phone it wraps rather than scrolls out of view. -->
            <table class="w-full text-start text-sm">
              <caption class="px-3 pt-3 text-start text-sm font-semibold text-neutral-800 dark:text-neutral-100">
                {{ t('admin.backoffice.analytics.health_ai_daily_title') }}
              </caption>
              <thead class="text-xs text-neutral-500">
                <tr>
                  <th
                    scope="col"
                    class="p-3 text-start font-medium"
                  >
                    {{ t('admin.backoffice.analytics.health_ai_daily_col_day') }}
                  </th>
                  <th
                    scope="col"
                    class="p-3 text-start font-medium"
                  >
                    {{ t('admin.backoffice.analytics.health_requests') }}
                  </th>
                  <th
                    scope="col"
                    class="p-3 text-start font-medium"
                  >
                    {{ t('admin.backoffice.analytics.health_failed') }}
                  </th>
                  <th
                    scope="col"
                    class="p-3 text-start font-medium"
                  >
                    {{ t('admin.backoffice.analytics.health_ai_daily_col_why') }}
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="row in aiDailyRows"
                  :key="row.date"
                  class="border-t border-neutral-100 dark:border-neutral-900"
                  :class="row.outage ? 'bg-rose-50/60 dark:bg-rose-950/20' : ''"
                  :data-testid="`analytics-ai-day-${row.date}`"
                >
                  <th
                    scope="row"
                    class="whitespace-nowrap p-3 text-start font-normal text-neutral-700 dark:text-neutral-300"
                  >
                    {{ row.label }}
                  </th>
                  <td class="p-3 tabular-nums">
                    {{ row.total }}
                  </td>
                  <td
                    class="p-3 tabular-nums"
                    :class="row.failedCount ? 'font-semibold text-rose-700 dark:text-rose-300' : ''"
                  >
                    {{ row.failed }}
                  </td>
                  <td class="p-3 text-neutral-600 dark:text-neutral-300">
                    {{ row.why }}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        <section :aria-labelledby="'analytics-cohorts-title'">
          <div class="mb-3">
            <h3
              id="analytics-cohorts-title"
              class="font-semibold text-neutral-950 dark:text-neutral-50"
            >
              {{ t('admin.backoffice.analytics.section_cohorts') }}
            </h3>
            <p class="mt-0.5 text-xs text-neutral-500">
              {{ t('admin.backoffice.analytics.cohorts_description') }}
            </p>
          </div>
          <div class="overflow-x-auto rounded-lg border border-neutral-200 dark:border-neutral-800">
            <table class="w-full min-w-[32rem] text-start text-sm">
              <caption class="sr-only">
                {{ t('admin.backoffice.analytics.cohorts_caption') }}
              </caption>
              <thead class="bg-neutral-50 text-xs text-neutral-500 dark:bg-neutral-900">
                <tr>
                  <th
                    scope="col"
                    class="p-3 text-start font-medium"
                  >
                    {{ t('admin.backoffice.analytics.cohorts_col_month') }}
                  </th>
                  <th
                    scope="col"
                    class="p-3 text-start font-medium"
                  >
                    {{ t('admin.backoffice.analytics.cohorts_col_users') }}
                  </th>
                  <th
                    scope="col"
                    class="p-3 text-start font-medium"
                  >
                    {{ t('admin.backoffice.analytics.cohorts_col_active') }}
                  </th>
                  <th
                    scope="col"
                    class="p-3 text-start font-medium"
                  >
                    {{ t('admin.backoffice.analytics.cohorts_col_retention') }}
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="row in cohortRows"
                  :key="row.cohort"
                  class="border-t border-neutral-100 dark:border-neutral-900"
                  :data-testid="`analytics-cohort-${row.cohort}`"
                >
                  <th
                    scope="row"
                    class="p-3 text-start font-normal text-neutral-700 dark:text-neutral-300"
                  >
                    {{ row.label }}
                    <span
                      v-if="row.partial"
                      class="ms-1 text-xs text-neutral-400"
                    >{{ t('admin.backoffice.analytics.cohorts_partial') }}</span>
                  </th>
                  <td class="p-3 tabular-nums">
                    {{ row.users }}
                  </td>
                  <td class="p-3 tabular-nums">
                    {{ row.active }}
                  </td>
                  <td class="p-3">
                    <div
                      v-if="row.retention !== null"
                      class="flex items-center gap-2"
                    >
                      <div class="h-1.5 w-full max-w-24 overflow-hidden rounded-full bg-neutral-100 dark:bg-neutral-800">
                        <div
                          class="h-full rounded-full bg-primary-500"
                          :style="{ width: `${row.retentionPercent}%` }"
                        />
                      </div>
                      <span class="shrink-0 text-xs tabular-nums text-neutral-600 dark:text-neutral-300">
                        {{ row.retentionLabel }}
                      </span>
                    </div>
                    <span
                      v-else
                      class="text-xs text-neutral-400"
                    >—</span>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <p class="mt-2 text-xs text-neutral-400">
            {{ t('admin.backoffice.analytics.cohorts_note') }}
          </p>
        </section>

        <section
          class="rounded-lg border border-neutral-200 bg-neutral-50 p-4 dark:border-neutral-800 dark:bg-neutral-900/50"
          :aria-labelledby="'analytics-coverage-title'"
        >
          <div class="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
            <div>
              <h3
                id="analytics-coverage-title"
                class="text-sm font-semibold text-neutral-800 dark:text-neutral-100"
              >
                {{ t('admin.backoffice.analytics.coverage_title') }}
              </h3>
              <p class="mt-1 max-w-2xl text-xs leading-5 text-neutral-500">
                {{ t('admin.backoffice.analytics.coverage_description') }}
              </p>
            </div>
            <dl class="grid grid-cols-2 gap-x-6 gap-y-2 sm:grid-cols-3">
              <div
                v-for="row in coverageRows"
                :key="row.label"
              >
                <dt class="text-xs text-neutral-500">
                  {{ row.label }}
                </dt>
                <dd
                  class="mt-0.5 font-mono text-sm font-semibold text-neutral-900 dark:text-neutral-100"
                  dir="ltr"
                >
                  {{ row.value }}
                </dd>
              </div>
            </dl>
          </div>
        </section>
      </template>
    </template>
  </section>
</template>

<script setup>
import { computed, ref, useId, watch } from 'vue'
import { keepPreviousData } from '@tanstack/vue-query'
import { translateEnum } from '~/lib/backoffice/labels.js'
import { zonedDateInput } from '~/lib/backoffice/audit.js'
import { formatCalendarDate, parseTimestamp } from '~/lib/timestamps.js'
import { attributionRoute, channelLabel as resolveChannelLabel } from '~/lib/backoffice/attribution.js'
import { SIGNUP_SOURCE_LABEL_PREFIX } from '~/lib/signup-sources.js'
import { useBackofficeAnalytics } from '~/composables/query/useBackoffice.js'
import { toCsv, downloadCsv, exportTimestamp } from '~/composables/useBackofficeExport.js'
import { formatMoney } from '~/lib/backoffice/subscriptions.js'
import {
  ANALYTICS_RANGE_VALUES,
  CUSTOM_ANALYTICS_RANGE,
  alignPreviousSeries,
  compareMetric,
  compareRate,
  formatBucketLabel,
  formatBucketTitle,
  isAnalyticsEmpty,
  missingAnalyticsSections,
  normalizeAnalyticsDate,
  normalizeAnalyticsRange,
  summarizeSeries,
} from '~/lib/analytics/admin-analytics.js'
import BackofficeAnalyticsConversion from '~/components/backoffice/analytics/BackofficeAnalyticsConversion.vue'
import BackofficeCreatorActivation from '~/components/backoffice/analytics/BackofficeCreatorActivation.vue'
import BackofficeCreatorReturn from '~/components/backoffice/analytics/BackofficeCreatorReturn.vue'
import BackofficeSignupRefFunnel from '~/components/backoffice/analytics/BackofficeSignupRefFunnel.vue'
import BackofficeAnalyticsMetric from '~/components/backoffice/analytics/BackofficeAnalyticsMetric.vue'
import BackofficeAnalyticsRankedList from '~/components/backoffice/analytics/BackofficeAnalyticsRankedList.vue'
import BackofficeLineChart from '~/components/backoffice/charts/BackofficeLineChart.vue'
import BackofficeBarChart from '~/components/backoffice/charts/BackofficeBarChart.vue'
import BackofficeDonutChart from '~/components/backoffice/charts/BackofficeDonutChart.vue'
import BackofficeFunnel from '~/components/backoffice/charts/BackofficeFunnel.vue'

definePageMeta({
  middleware: 'admin',
  layout: 'dashboard',
})

const { t, locale } = useI18n()
const route = useRoute()
const router = useRouter()
const ANALYTICS_PATH = '/admin/analytics'
const CONTRACTED_RUN_RATE_BASIS = 'active_paid_paddle_subscriptions_at_list_price'
const UNMEASURED_FINANCIAL_OUTCOMES = ['captured_payment_accounts', 'settled_customer_accounts', 'net_retained_revenue', 'net_mrr']
const range = ref(normalizeAnalyticsRange(route.query.range))
const compare = ref(route.query.compare === '1')

const customFromId = useId()
const customToId = useId()

/**
 * The applied window, and the two inputs that are still being edited.
 *
 * They are separate on purpose: typing a start date must not fire a request
 * for the half-finished window between it and whatever the end date used to
 * be. Nothing is requested until Apply.
 */
const appliedCustomRange = ref({
  from: normalizeAnalyticsDate(route.query.from),
  to: normalizeAnalyticsDate(route.query.to),
})
const customFrom = ref(appliedCustomRange.value.from)
const customTo = ref(appliedCustomRange.value.to)
const customRangeError = ref('')

const today = computed(() => zonedDateInput(new Date(), periodTimezone.value))

const {
  data,
  error,
  isError,
  isFetching,
  isLoading,
  refetch,
  refresh,
} = useBackofficeAnalytics(range, appliedCustomRange, {
  // Switching range should swap one set of numbers for another, not blank the
  // whole page back to skeletons for a second.
  placeholderData: keepPreviousData,
})

const analytics = computed(() => data.value || {})
const financialEvidence = computed(() => analytics.value.revenue?.contract_version === 'local-financial-evidence-v1'
  ? analytics.value.revenue
  : null)
const isInitialLoading = computed(() => (isLoading.value || isFetching.value) && !data.value)
const isRefreshing = computed(() => Boolean(isFetching.value && data.value))
const isEmpty = computed(() => isAnalyticsEmpty(data.value))
const missingSections = computed(() => missingAnalyticsSections(data.value))

watch(
  () => [route.query.range, route.query.from, route.query.to],
  ([routeRange, routeFrom, routeTo]) => {
    // Ignore the query change that accompanies leaving this tab — otherwise we
    // would rewrite the *next* tab's URL and start a competing navigation.
    if (route.path && route.path !== ANALYTICS_PATH) return

    const normalized = normalizeAnalyticsRange(routeRange)
    range.value = normalized

    if (normalized !== CUSTOM_ANALYTICS_RANGE) {
      appliedCustomRange.value = { from: '', to: '' }
      return
    }

    // Back/forward between two custom windows has to move the numbers, so the
    // applied window follows the URL rather than only the Apply button.
    const from = normalizeAnalyticsDate(routeFrom)
    const to = normalizeAnalyticsDate(routeTo)

    appliedCustomRange.value = { from, to }
    if (from) customFrom.value = from
    if (to) customTo.value = to
  },
)

watch(
  () => route.query.compare,
  (routeCompare) => {
    if (route.path && route.path !== ANALYTICS_PATH) return
    compare.value = routeCompare === '1'
  },
)

onMounted(() => {
  // Canonicalise `?range=` once the route has committed. Calling
  // `router.replace()` during setup (as an `immediate` watcher did) starts a
  // second navigation while the first is still suspended, which can leave the
  // page transition half-finished and the tab blank until a hard refresh.
  const raw = Array.isArray(route.query.range) ? route.query.range[0] : route.query.range
  const normalized = normalizeAnalyticsRange(raw)
  range.value = normalized
  compare.value = route.query.compare === '1'
  if (raw !== undefined && raw !== normalized) replaceQuery({ range: normalized })
})

const rangeOptions = computed(() => ANALYTICS_RANGE_VALUES.map((value) => ({
  value,
  label: t(`admin.backoffice.analytics.range_${value}`),
})))

/**
 * Everything an operator chose lives in the URL, so a link they paste shows the
 * same screen and a reload does not silently reset them to the default range.
 */
function replaceQuery(patch) {
  if (route.path && route.path !== ANALYTICS_PATH) return

  const query = { ...route.query, ...patch }
  Object.keys(patch).forEach((key) => {
    if (patch[key] === null) delete query[key]
  })

  const navigation = router.replace({ query })
  navigation?.catch((navigationError) => {
    console.error('Failed to persist analytics view state', navigationError)
  })
}

function selectRange(value) {
  const normalized = normalizeAnalyticsRange(value)
  if (normalized === range.value) return

  range.value = normalized
  // Leaving a custom window drops its dates from the URL, so a shared link
  // never carries a `from`/`to` that no longer applies to anything.
  replaceQuery({ range: normalized, from: null, to: null })
}

/**
 * Reveal the picker without requesting anything. The window is only applied —
 * and only put in the URL — once both ends are chosen and Apply is pressed.
 */
function openCustomRange() {
  if (range.value === CUSTOM_ANALYTICS_RANGE) return

  range.value = CUSTOM_ANALYTICS_RANGE
  customRangeError.value = ''

  // Seed with the window currently on screen so Apply is one click away for
  // the common "same period, nudged" case.
  if (!customFrom.value || !customTo.value) {
    const start = analytics.value.period?.start_at
    const end = analytics.value.period?.end_at
    if (start) customFrom.value = String(start).slice(0, 10)
    if (end) customTo.value = String(end).slice(0, 10)
  }
}

const canApplyCustomRange = computed(() =>
  Boolean(normalizeAnalyticsDate(customFrom.value) && normalizeAnalyticsDate(customTo.value)),
)

function applyCustomRange() {
  const from = normalizeAnalyticsDate(customFrom.value)
  const to = normalizeAnalyticsDate(customTo.value)

  if (!from || !to) {
    customRangeError.value = t('admin.backoffice.analytics.range_invalid')
    return
  }

  // Ordering is corrected rather than rejected: somebody who filled the fields
  // bottom-up meant a window, not an error message.
  const [start, end] = from <= to ? [from, to] : [to, from]

  customFrom.value = start
  customTo.value = end
  customRangeError.value = ''

  range.value = CUSTOM_ANALYTICS_RANGE
  appliedCustomRange.value = { from: start, to: end }
  replaceQuery({ range: CUSTOM_ANALYTICS_RANGE, from: start, to: end })
}

function toggleCompare() {
  compare.value = !compare.value
  replaceQuery({ compare: compare.value ? '1' : null })
}

function widenToAllTime() {
  selectRange('all')
}

function refreshAnalytics() {
  refresh().catch((refreshError) => {
    console.error('Failed to refresh analytics', refreshError)
  })
}

function retryAnalytics() {
  refetch().catch((retryError) => {
    console.error('Failed to retry analytics', retryError)
  })
}

const errorStatus = computed(() => Number(
  error.value?.statusCode
  || error.value?.status
  || error.value?.response?.status
  || 0,
))

// A 5xx body is an internal failure string ("boom", a stack fragment); it tells
// an operator nothing and looks broken. Server-authored 4xx messages ("your
// session expired") are worth surfacing verbatim.
const errorMessage = computed(() => {
  if (errorStatus.value >= 500) return ''

  return error.value?.data?.message
    || error.value?.response?._data?.message
    || ''
})

const localeCode = computed(() => locale.value || 'he')

/**
 * A rejected window has to be reported next to the control that produced it.
 * The page-level error panel only appears when there is nothing to show, and
 * with `keepPreviousData` a rejected custom range leaves the previous range's
 * numbers on screen — so without this the operator presses Apply, nothing
 * moves, and nothing explains why.
 */
watch(error, (value) => {
  if (!value) {
    customRangeError.value = ''
    return
  }

  if (range.value !== CUSTOM_ANALYTICS_RANGE || errorStatus.value !== 422) return

  const errors = value?.data?.errors || value?.response?._data?.errors || {}
  const first = Object.values(errors).flat()[0]

  customRangeError.value = first
    || value?.data?.message
    || t('admin.backoffice.analytics.range_invalid')
})
const periodTimezone = computed(() => analytics.value.period?.timezone || 'Asia/Jerusalem')
const dateTimeFormatter = computed(() => new Intl.DateTimeFormat(localeCode.value, {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: periodTimezone.value,
}))
const dateFormatter = computed(() => new Intl.DateTimeFormat(localeCode.value, {
  dateStyle: 'medium',
  timeZone: periodTimezone.value,
}))

function formatDateTime(value) {
  const date = parseTimestamp(value)
  return date ? dateTimeFormatter.value.format(date) : t('admin.backoffice.analytics.not_available')
}

function formatReportDate(value, formatter = dateFormatter.value) {
  const date = parseTimestamp(value)
  return date ? formatter.format(date) : formatCalendarDate(value, localeCode.value, formatter.resolvedOptions())
}

const periodLabel = computed(() => {
  const period = analytics.value.period
  if (!period?.start_at || !period?.end_at) return ''

  return formatDateRange(period.start_at, period.end_at)
})

/**
 * `formatRange` collapses the shared parts ("30 ביולי – 28 באוגוסט 2026") and
 * places the separator per locale, which a hand-rolled `a - b` cannot do in a
 * bidirectional paragraph.
 */
function formatDateRange(from, to) {
  const start = parseTimestamp(from)
  const end = parseTimestamp(to)
  if (!start || !end) return ''

  const formatter = dateFormatter.value
  return typeof formatter.formatRange === 'function'
    ? formatter.formatRange(start, end)
    : `${formatter.format(start)} – ${formatter.format(end)}`
}

const generatedLabel = computed(() =>
  t('admin.backoffice.analytics.generated_at', {
    value: formatDateTime(analytics.value.generated_at),
  }),
)

const granularityLabel = computed(() => {
  const granularity = analytics.value.period?.granularity
  if (!granularity) return ''
  return t('admin.backoffice.analytics.granularity', {
    value: translateEnum(t, 'admin.backoffice.analytics.granularity_', granularity),
    count: analytics.value.period?.bucket_count || 0,
  })
})

/**
 * The trailing bucket is the one `now` sits inside, so it is always short. Left
 * unmarked, its dip reads as a collapse in demand on every single chart.
 */
const partialBucketAt = computed(() => analytics.value.period?.partial_bucket_at || null)
const partialBucketNote = computed(() => {
  if (!partialBucketAt.value) return ''
  return t('admin.backoffice.analytics.partial_bucket_note', {
    value: formatBucketTitle(
      partialBucketAt.value,
      analytics.value.period?.granularity,
      localeCode.value,
      periodTimezone.value,
    ),
  })
})
const partialBucketIndex = computed(() => {
  if (!partialBucketAt.value) return null
  const index = (analytics.value.signups?.timeseries || [])
    .findIndex((point) => point.date === partialBucketAt.value)
  return index === -1 ? null : index
})

function formatNumber(value, options = {}) {
  return new Intl.NumberFormat(localeCode.value, options).format(Number(value || 0))
}

function formatEvidenceNumber(value) {
  return typeof value === 'number' && Number.isFinite(value)
    ? formatNumber(value)
    : t('admin.backoffice.analytics.not_available')
}

function formatPercent(value, fallback = '0%') {
  const number = Number(value)
  return Number.isFinite(number) ? `${Math.round(number * 100)}%` : fallback
}

function comparisonPresentation(comparison) {
  if (comparison.status === 'unavailable') {
    return {
      label: t('admin.backoffice.analytics.comparison_unavailable'),
      tone: 'neutral',
    }
  }
  if (comparison.status === 'new') {
    return {
      label: t('admin.backoffice.analytics.comparison_new'),
      tone: 'positive',
    }
  }

  const percent = comparison.percent || 0
  return {
    label: t('admin.backoffice.analytics.comparison_percent', {
      value: `${percent > 0 ? '+' : ''}${percent}%`,
    }),
    tone: comparison.status === 'up'
      ? 'positive'
      : comparison.status === 'down'
        ? 'negative'
        : 'neutral',
  }
}

function rateComparisonPresentation(comparison) {
  if (comparison.status === 'unavailable') {
    return {
      label: t('admin.backoffice.analytics.comparison_unavailable'),
      tone: 'neutral',
    }
  }

  const points = comparison.points || 0
  return {
    label: t('admin.backoffice.analytics.comparison_points', {
      value: `${points > 0 ? '+' : ''}${points}`,
    }),
    tone: comparison.status === 'up'
      ? 'positive'
      : comparison.status === 'down'
        ? 'negative'
        : 'neutral',
  }
}

const comparisonAvailable = computed(() => Boolean(analytics.value.period?.comparison_available))
const signupComparison = computed(() => comparisonPresentation(compareMetric(
  analytics.value.signups?.total_in_range,
  analytics.value.signups?.previous_total,
  comparisonAvailable.value,
)))
const submissionComparison = computed(() => comparisonPresentation(compareMetric(
  analytics.value.product?.submissions?.total_in_range,
  analytics.value.product?.submissions?.previous_total,
  comparisonAvailable.value,
)))
const formComparison = computed(() => comparisonPresentation(compareMetric(
  analytics.value.product?.forms_created?.total_in_range,
  analytics.value.product?.forms_created?.previous_total,
  comparisonAvailable.value,
)))
const subscriptionStatusRate = computed(() => {
  const funnel = analytics.value.funnel || {}
  const signedUp = funnel.totals?.signed_up
  const withStatus = funnel.totals?.subscription_status
  if (!Number.isFinite(signedUp) || signedUp <= 0 || !Number.isFinite(withStatus)) return null

  return withStatus / signedUp
})

const overviewMetrics = computed(() => [
  {
    key: 'signups',
    label: t('admin.backoffice.analytics.signups_total'),
    value: formatNumber(analytics.value.signups?.total_in_range),
    icon: 'i-heroicons-user-plus',
    comparisonLabel: signupComparison.value.label,
    comparisonTone: signupComparison.value.tone,
    // Every metric that stands for a set of records links to that set. The
    // question after "sign-ups are up 40%" is always "which ones".
    to: '/admin/users?sort=newest',
  },
  {
    key: 'submissions',
    label: t('admin.backoffice.analytics.submissions_total'),
    value: formatNumber(analytics.value.product?.submissions?.total_in_range),
    icon: 'i-heroicons-inbox-arrow-down',
    comparisonLabel: submissionComparison.value.label,
    comparisonTone: submissionComparison.value.tone,
    to: '/admin/forms?sort=submissions',
  },
  {
    key: 'forms',
    label: t('admin.backoffice.analytics.forms_created'),
    value: formatNumber(analytics.value.product?.forms_created?.total_in_range),
    icon: 'i-heroicons-document-plus',
    comparisonLabel: formComparison.value.label,
    comparisonTone: formComparison.value.tone,
    hint: untouchedAutoDraftsHint.value,
    to: '/admin/forms?sort=newest',
  },
  {
    key: 'completion-rate',
    label: t('admin.backoffice.analytics.completion_rate'),
    value: conversionRate.value === null
      ? t('admin.backoffice.analytics.not_available')
      : formatPercent(conversionRate.value),
    icon: 'i-heroicons-funnel',
    comparisonLabel: completionComparison.value.label,
    comparisonTone: completionComparison.value.tone,
    hint: conversionHint.value,
  },
  {
    key: 'subscription-status',
    label: t('admin.backoffice.analytics.subscription_status_rate'),
    value: subscriptionStatusRate.value === null
      ? t('admin.backoffice.analytics.not_available')
      : formatPercent(subscriptionStatusRate.value),
    icon: 'i-heroicons-bolt',
    hint: t('admin.backoffice.analytics.subscription_status_note'),
  },
  {
    key: 'historical-positive-records',
    label: t('admin.backoffice.analytics.historical_positive_records'),
    value: formatEvidenceNumber(financialEvidence.value?.transactions?.historical_positive_completed_transaction_accounts),
    icon: 'i-heroicons-document-check',
    hint: t('admin.backoffice.analytics.positive_records_note'),
  },
])

/**
 * The product's own conversion rate — people who opened a form against people
 * who finished one. Withheld rather than zeroed when no views were observed,
 * because "we cannot say" is not "nobody converted".
 */
const conversionRate = computed(() => {
  const rate = analytics.value.conversion?.completion_rate
  return rate === null || rate === undefined ? null : Number(rate)
})

// The forms count is authored forms only. The drafts the editor kept by
// itself when someone opened a template, untouched since, are named beside it
// so the number is never read as everything that was created.
const untouchedAutoDraftsHint = computed(() => {
  const count = Number(analytics.value.product?.forms_created?.untouched_auto_drafts_in_range) || 0
  if (!count) return ''

  return t('admin.backoffice.analytics.forms_created_auto_drafts', { count: formatNumber(count) }, count)
})

const conversionHint = computed(() => {
  const conversion = analytics.value.conversion
  if (!conversion) return ''

  const views = Number(conversion.views) || 0
  if (!views) return t('admin.backoffice.analytics.completion_no_views')

  return t('admin.backoffice.analytics.completion_hint', {
    completed: formatNumber(conversion.completed || 0),
    views: formatNumber(views),
  })
})

const completionComparison = computed(() => {
  const conversion = analytics.value.conversion
  if (!conversion?.previous) return { label: '', tone: 'neutral' }

  return rateComparisonPresentation(compareRate(
    conversion.completed,
    conversion.views,
    conversion.previous.completed,
    conversion.previous.views,
  ))
})

/**
 * Every timeseries the backend returns is gap-filled and carries the same
 * bucket count, so the two series (and the previous-period overlay) share one
 * label axis. The `partial` flag rides along on each point.
 */
function withPartialFlag(points) {
  return (points || []).map((point) => ({
    ...point,
    partial: Boolean(point.date && point.date === partialBucketAt.value),
  }))
}

const signupPoints = computed(() => withPartialFlag(analytics.value.signups?.timeseries))
const submissionPoints = computed(() => withPartialFlag(analytics.value.product?.submissions?.timeseries))
const signupSummary = computed(() => summarizeSeries(signupPoints.value))
const submissionSummary = computed(() => summarizeSeries(submissionPoints.value))

const comparisonPeriodLabel = computed(() => {
  const previous = analytics.value.signups?.previous_timeseries
  if (!comparisonAvailable.value || !previous?.length) return ''

  return t('admin.backoffice.analytics.compare_period', {
    from: formatReportDate(previous[0].date),
    to: formatReportDate(previous[previous.length - 1].date),
  })
})
const compareEnabled = computed(() => compare.value && comparisonAvailable.value)

const trendLabels = computed(() => signupPoints.value.map((point) =>
  formatBucketLabel(point.date, analytics.value.period?.granularity, localeCode.value, periodTimezone.value),
))
const trendTooltipTitles = computed(() => signupPoints.value.map((point) => {
  const title = formatBucketTitle(
    point.date,
    analytics.value.period?.granularity,
    localeCode.value,
    periodTimezone.value,
  )
  return point.partial ? `${title} · ${t('admin.backoffice.analytics.data_table_partial')}` : title
}))

const trendSeries = computed(() => {
  const partialFromIndex = partialBucketIndex.value
  const series = [
    {
      label: t('admin.backoffice.analytics.signups_series'),
      values: signupPoints.value.map((point) => point.count),
      colorIndex: 0,
      fill: true,
      partialFromIndex,
    },
    {
      label: t('admin.backoffice.analytics.submissions_series'),
      values: submissionPoints.value.map((point) => point.count),
      colorIndex: 1,
      fill: false,
      partialFromIndex,
    },
  ]

  if (!compareEnabled.value) return series

  return [
    ...series,
    {
      label: t('admin.backoffice.analytics.compare_series', {
        label: t('admin.backoffice.analytics.signups_series'),
      }),
      values: alignPreviousSeries(signupPoints.value, analytics.value.signups?.previous_timeseries).values,
      colorIndex: 0,
      fill: false,
      dashed: true,
      spanGaps: true,
    },
    {
      label: t('admin.backoffice.analytics.compare_series', {
        label: t('admin.backoffice.analytics.submissions_series'),
      }),
      values: alignPreviousSeries(
        submissionPoints.value,
        analytics.value.product?.submissions?.previous_timeseries,
      ).values,
      colorIndex: 1,
      fill: false,
      dashed: true,
      spanGaps: true,
    },
  ]
})

const trendChartAria = computed(() => t('admin.backoffice.analytics.trend_chart_aria', {
  count: formatNumber(trendLabels.value.length),
  from: trendLabels.value[0] || '',
  to: trendLabels.value[trendLabels.value.length - 1] || '',
}))

/** Text alternative for the chart: the same numbers, readable without colour. */
const trendTableRows = computed(() => {
  const previousSignups = compareEnabled.value
    ? alignPreviousSeries(signupPoints.value, analytics.value.signups?.previous_timeseries).values
    : null
  const previousSubmissions = compareEnabled.value
    ? alignPreviousSeries(submissionPoints.value, analytics.value.product?.submissions?.previous_timeseries).values
    : null

  return signupPoints.value.map((point, index) => ({
    key: point.date || String(index),
    label: trendTooltipTitles.value[index],
    partial: point.partial,
    signups: formatNumber(point.count),
    submissions: formatNumber(submissionPoints.value[index]?.count),
    previousSignups: previousSignups ? formatNumber(previousSignups[index]) : null,
    previousSubmissions: previousSubmissions ? formatNumber(previousSubmissions[index]) : null,
  }))
})

const trendSummaryItems = computed(() => [
  {
    label: t('admin.backoffice.analytics.signups_average'),
    value: formatNumber(signupSummary.value.average, { maximumFractionDigits: 1 }),
  },
  {
    label: t('admin.backoffice.analytics.signups_peak'),
    value: formatNumber(signupSummary.value.peak),
    context: signupSummary.value.peakAt
      ? formatBucketLabel(
        signupSummary.value.peakAt,
        analytics.value.period?.granularity,
        localeCode.value,
        periodTimezone.value,
      )
      : '',
  },
  {
    label: t('admin.backoffice.analytics.submissions_average'),
    value: formatNumber(submissionSummary.value.average, { maximumFractionDigits: 1 }),
  },
  {
    label: t('admin.backoffice.analytics.submissions_peak'),
    value: formatNumber(submissionSummary.value.peak),
    context: submissionSummary.value.peakAt
      ? formatBucketLabel(
        submissionSummary.value.peakAt,
        analytics.value.period?.granularity,
        localeCode.value,
        periodTimezone.value,
      )
      : '',
  },
])

function channelLabel(key) {
  return resolveChannelLabel(t, key)
}

const channelRows = computed(() => {
  const rows = (analytics.value.acquisition?.by_channel || []).map((row) => ({
    key: row.key,
    count: Number(row.count || 0),
  }))
  const untracked = Number(analytics.value.acquisition?.untracked || 0)
  if (untracked > 0) rows.push({ key: '__untracked__', count: untracked })

  return rows
})
const channelItems = computed(() => channelRows.value.map((row) => ({
  label: channelListLabel(row.key),
  value: row.count,
})))

function channelListLabel(key) {
  return key === '__untracked__'
    ? t('admin.backoffice.analytics.untracked')
    : channelLabel(key)
}

function channelLink(key) {
  // The untracked bucket is a cohort too — it is the coverage gap — and the
  // users list can now express it.
  return key === '__untracked__'
    ? { path: '/admin/users', query: { channel: 'none' } }
    : attributionRoute('channel', key)
}

/**
 * Every ranked acquisition row is a cohort. A breakdown that tells an operator
 * `summer-sale: 214` and then makes them go and reconstruct that filter by
 * hand on another tab is a report, not a tool — so each row links to the users
 * behind it.
 *
 * `(none)` is a real bucket here (the API labels blanks that way) and the
 * users list understands it as "rows with nothing in this field", so it links
 * like any other value.
 */
function attributionLink(key) {
  return (value) => attributionRoute(key, value)
}

const sourceLink = attributionLink('source')
const mediumLink = attributionLink('medium')
const campaignLink = attributionLink('campaign')
const landingLink = attributionLink('landing')
const selfSourceLink = attributionLink('self_source')

/** Allowlist keys are stored, so a breakdown reads `google_search` without this. */
const selfReportedLabel = (key) => translateEnum(t, SIGNUP_SOURCE_LABEL_PREFIX, key)

const channelChartAria = computed(() => t('admin.backoffice.analytics.channel_chart_aria', {
  value: channelItems.value
    .map((item) => t('admin.backoffice.analytics.value_pair', {
      label: item.label,
      value: formatNumber(item.value),
    }))
    .join(', '),
}))
const channelTotal = computed(() =>
  channelRows.value.reduce((sum, row) => sum + row.count, 0),
)
const acquisitionTotal = computed(() => Number(analytics.value.acquisition?.coverage?.total || 0))
const acquisitionCoverageLabel = computed(() => {
  const coverage = analytics.value.acquisition?.coverage
  return t('admin.backoffice.analytics.acquisition_coverage', {
    tracked: formatNumber(coverage?.tracked),
    total: formatNumber(coverage?.total),
    rate: coverage?.rate === null || coverage?.rate === undefined
      ? t('admin.backoffice.analytics.not_available')
      : formatPercent(coverage.rate),
  })
})

const selfReportedCoverageLabel = computed(() => {
  const coverage = analytics.value.acquisition?.self_reported_coverage
  return t('admin.backoffice.analytics.self_reported_coverage', {
    answered: formatNumber(coverage?.answered),
    total: formatNumber(coverage?.total),
    rate: coverage?.rate === null || coverage?.rate === undefined
      ? t('admin.backoffice.analytics.not_available')
      : formatPercent(coverage.rate),
  })
})

/**
 * The AI-assistant share measured both ways. A missing rate is "not
 * available", never a zero: an empty window has no share to report.
 */
const aiShareFigures = computed(() => {
  const share = analytics.value.acquisition?.ai_share || {}
  const rate = (measure) => (typeof measure?.rate === 'number' ? formatPercent(measure.rate) : null)
  const count = (measure) => t('admin.backoffice.analytics.ai_share_count', {
    count: formatNumber(measure?.count),
    total: formatNumber(measure?.total),
  })
  const figure = (key, label, measure, detail, extra = '') => {
    const value = rate(measure)
    return {
      key,
      label,
      value: value ?? t('admin.backoffice.analytics.not_available'),
      numeric: value !== null,
      detail,
      extra,
      to: null,
    }
  }
  const basisLabel = {
    first_touch: t('admin.backoffice.analytics.ai_share_first_touch'),
    self_reported: t('admin.backoffice.analytics.ai_share_self_reported'),
  }
  const basisNote = {
    first_touch: t('admin.backoffice.analytics.ai_share_basis_first_touch'),
    self_reported: t('admin.backoffice.analytics.ai_share_basis_self_reported'),
  }

  return [
    figure('planning', t('admin.backoffice.analytics.ai_share_planning'), share.planning, basisNote[share.planning?.basis] || ''),
    {
      ...figure('first_touch', basisLabel.first_touch, share.first_touch, count(share.first_touch)),
      to: share.first_touch?.count > 0 ? attributionRoute('channel', 'ai_assistant') : null,
    },
    {
      ...figure('self_reported', basisLabel.self_reported, share.self_reported, count(share.self_reported),
        t('admin.backoffice.analytics.ai_share_answered', { answered: formatNumber(share.self_reported?.answered) })),
      to: share.self_reported?.count > 0 ? attributionRoute('self_source', 'ai_assistant') : null,
    },
  ]
})

const funnelKeys = ['signed_up', 'verified', 'built_form', 'got_response', 'subscription_status']
// vue-i18n interpolates `{percent}` itself, so calling `t()` without the param
// would hand the funnel an already-emptied template. Formatting per stage keeps
// the number in the sentence.
const funnelStageLabel = (percent) => t('admin.backoffice.analytics.funnel_from_previous', { percent })
const funnelSteps = computed(() => funnelKeys.map((key) => {
  const comparison = comparisonPresentation(compareMetric(
    analytics.value.funnel?.[key],
    analytics.value.funnel?.previous?.[key],
    comparisonAvailable.value && key !== 'subscription_status',
  ))
  const raw = analytics.value.funnel?.totals?.[key]
  const value = Number(analytics.value.funnel?.[key] || 0)

  return {
    label: t(`admin.backoffice.analytics.funnel_${key}`),
    value,
    // The nested stage and the raw count diverge whenever someone skipped a
    // step; showing both stops the strict funnel from looking like data loss.
    hint: raw === undefined || Number(raw) === value
      ? ''
      : t('admin.backoffice.analytics.funnel_raw_hint', { value: formatNumber(raw) }),
    comparisonLabel: comparison.label,
    comparisonTone: comparison.tone === 'positive'
      ? 'text-emerald-700 dark:text-emerald-400'
      : comparison.tone === 'negative'
        ? 'text-rose-700 dark:text-rose-400'
        : 'text-neutral-500',
  }
}))

const RETENTION_BUCKETS = ['seen_7d', 'seen_30d', 'seen_90d', 'older', 'never']

function retentionBucketLabel(key) {
  return t(`admin.backoffice.analytics.retention_${key}`)
}

const retentionItems = computed(() => {
  const retention = analytics.value.retention || {}
  return RETENTION_BUCKETS.map((key) => ({
    label: retentionBucketLabel(key),
    value: Number(retention[key] || 0),
  }))
})
const retentionBreakdown = computed(() => {
  const retention = analytics.value.retention || {}
  return RETENTION_BUCKETS.map((key) => ({ key, count: Number(retention[key] || 0) }))
})
const retentionTotal = computed(() =>
  retentionItems.value.reduce((sum, item) => sum + item.value, 0),
)
const retentionChartAria = computed(() => t('admin.backoffice.analytics.retention_chart_aria', {
  value: retentionItems.value
    .map((item) => t('admin.backoffice.analytics.value_pair', {
      label: item.label,
      value: formatNumber(item.value),
    }))
    .join(', '),
}))

/**
 * The users tab only knows three activity buckets, so we only offer links whose
 * counts match those filters exactly. Linking "seen in the last 7 days" to the
 * 30-day `active` filter would send the operator to a different set of people
 * than the one they clicked on.
 */
const retentionLinks = computed(() => {
  const retention = analytics.value.retention || {}
  const number = (key) => Number(retention[key] || 0)

  return [
    {
      key: 'active',
      label: t('admin.backoffice.analytics.retention_link_active'),
      value: number('seen_7d') + number('seen_30d'),
      to: { path: '/admin/users', query: { activity: 'active' } },
    },
    {
      key: 'dormant',
      label: t('admin.backoffice.analytics.retention_link_dormant'),
      value: number('seen_90d') + number('older'),
      to: { path: '/admin/users', query: { activity: 'dormant' } },
    },
    {
      key: 'never',
      label: t('admin.backoffice.analytics.retention_link_never'),
      value: number('never'),
      to: { path: '/admin/users', query: { activity: 'never' } },
    },
  ]
})
const retentionCoverageLabel = computed(() => t('admin.backoffice.analytics.retention_coverage', {
  observed: formatNumber(analytics.value.retention?.observed),
  total: formatNumber(analytics.value.retention?.total),
}))

const subscriptionStatusItems = computed(() => (financialEvidence.value?.subscription_entitlements?.by_source_and_status || []).map((row) => ({
  key: `${t(`admin.backoffice.analytics.subscription_source_${row.source}`)} · ${t(`admin.backoffice.analytics.subscription_status_${row.status}`)}`,
  count: row.accounts,
})))
const subscriptionStatusAria = computed(() => t('admin.backoffice.analytics.subscription_chart_aria', {
  value: subscriptionStatusItems.value
    .map((item) => t('admin.backoffice.analytics.value_pair', {
      label: item.key,
      value: formatNumber(item.count),
    }))
    .join(', '),
}))
const financialScopeLabel = computed(() => t('admin.backoffice.analytics.financial_scope', {
  eligible: formatEvidenceNumber(financialEvidence.value?.population?.eligible_accounts),
  excluded: formatEvidenceNumber(financialEvidence.value?.population?.excluded_accounts),
  d7: formatEvidenceNumber(financialEvidence.value?.signup_cohort?.d7?.mature_accounts),
  d30: formatEvidenceNumber(financialEvidence.value?.signup_cohort?.d30?.mature_accounts),
}))

/**
 * List-price MRR/ARR from active paid Paddle subscriptions. Read only when the
 * payload states this exact basis, so a legacy `revenue.mrr` can never surface.
 */
const runRate = computed(() => {
  const value = analytics.value.revenue?.contracted_run_rate
  return value?.basis === CONTRACTED_RUN_RATE_BASIS ? value : null
})

function formatRunRateMoney(minorUnits) {
  const formatted = runRate.value && typeof minorUnits === 'number' && Number.isFinite(minorUnits)
    ? formatMoney(minorUnits, runRate.value.currency, { locale: localeCode.value })
    : ''
  return formatted || t('admin.backoffice.analytics.not_available')
}

const runRateMrrHint = computed(() => {
  const value = runRate.value
  if (!value) return ''
  const count = (raw) => Number(raw) || 0
  return [
    t('admin.backoffice.analytics.contracted_mrr_hint', { count: formatNumber(value.subscriptions) }, count(value.subscriptions)),
    count(value.extra_seats) > 0
      ? t('admin.backoffice.analytics.contracted_mrr_seats', { count: formatNumber(value.extra_seats) }, count(value.extra_seats))
      : null,
    count(value.unpriced_subscriptions) > 0
      ? t('admin.backoffice.analytics.contracted_mrr_unpriced', { count: formatNumber(value.unpriced_subscriptions) }, count(value.unpriced_subscriptions))
      : null,
  ].filter(Boolean).join(' · ')
})

const runRateTierHint = computed(() => (runRate.value?.by_tier || [])
  .map((row) => t('admin.backoffice.analytics.value_pair', {
    label: translateEnum(t, 'admin.backoffice.subscriptions.family_', row.tier),
    value: formatNumber(row.subscriptions),
  }))
  .join(' · '))

/**
 * The reconciled outcomes stay unmeasured until captures and adjustments are
 * reconciled. Naming them in one line keeps that visible without a row of
 * cards that can only ever say "not measured".
 */
const financialCoverageLabel = computed(() => t('admin.backoffice.analytics.financial_coverage_note', {
  metrics: UNMEASURED_FINANCIAL_OUTCOMES
    .filter((key) => (financialEvidence.value?.financial_outcomes?.[key]?.status ?? 'unavailable') === 'unavailable')
    .map((key) => t(`admin.backoffice.analytics.${key}`))
    .join(' · '),
}))

const revenueMetrics = computed(() => [
  {
    key: 'contracted_mrr',
    label: t('admin.backoffice.analytics.contracted_mrr'),
    value: formatRunRateMoney(runRate.value?.mrr),
    hint: runRateMrrHint.value,
  },
  {
    key: 'contracted_arr',
    label: t('admin.backoffice.analytics.contracted_arr'),
    value: formatRunRateMoney(runRate.value?.arr),
    hint: runRate.value ? t('admin.backoffice.analytics.contracted_arr_hint') : '',
  },
  {
    key: 'contracted_arpa',
    label: t('admin.backoffice.analytics.contracted_arpa'),
    value: formatRunRateMoney(runRate.value?.arpa),
  },
  {
    key: 'paying_accounts',
    label: t('admin.backoffice.analytics.paying_accounts'),
    value: formatEvidenceNumber(runRate.value?.accounts),
    hint: runRateTierHint.value,
  },
  {
    key: 'historical_positive_records',
    label: t('admin.backoffice.analytics.historical_positive_records'),
    value: formatEvidenceNumber(financialEvidence.value?.transactions?.historical_positive_completed_transaction_accounts),
  },
  ...['active_paddle_accounts', 'active_license_accounts', 'configured_access_grant_accounts'].map((key) => ({
    key,
    label: t(`admin.backoffice.analytics.${key}`),
    value: formatEvidenceNumber(financialEvidence.value?.subscription_entitlements?.[key]),
  })),
])

const engagementMetrics = computed(() => [
  { label: t('admin.backoffice.analytics.dau'), value: formatNumber(analytics.value.engagement?.dau) },
  { label: t('admin.backoffice.analytics.wau'), value: formatNumber(analytics.value.engagement?.wau) },
  { label: t('admin.backoffice.analytics.mau'), value: formatNumber(analytics.value.engagement?.mau) },
  { label: t('admin.backoffice.analytics.stickiness'), value: formatPercent(analytics.value.engagement?.stickiness) },
])

function verificationMetricLabel(metric) {
  if (!metric) return t('admin.backoffice.analytics.not_available')
  return `${formatNumber(metric.count)} (${formatNumber(metric.rate, { maximumFractionDigits: 1 })}%)`
}

const verificationMetrics = computed(() => {
  const verification = analytics.value.email_verification || {}
  const resendLabel = Number(verification.resend_users || 0) > 0
    ? `${formatNumber(verification.resend_verified)}/${formatNumber(verification.resend_users)} (${formatNumber(verification.resend_conversion_rate, { maximumFractionDigits: 1 })}%)`
    : t('admin.backoffice.analytics.not_available')

  return [
    { label: t('admin.backoffice.analytics.verified_within_10m'), value: verificationMetricLabel(verification.within_10m) },
    { label: t('admin.backoffice.analytics.verified_within_1h'), value: verificationMetricLabel(verification.within_1h) },
    { label: t('admin.backoffice.analytics.verified_within_24h'), value: verificationMetricLabel(verification.within_24h) },
    { label: t('admin.backoffice.analytics.resend_conversion'), value: resendLabel },
  ]
})
const verificationProviderCounts = computed(() => {
  const provider = analytics.value.email_verification?.provider || {}
  return {
    delivered: formatNumber(provider.delivered),
    delayed: formatNumber(provider.delayed),
    bounced: formatNumber(provider.bounced),
    complained: formatNumber(provider.complained),
  }
})

const coverageRows = computed(() => [
  {
    label: t('admin.backoffice.analytics.coverage_users'),
    value: formatNumber(analytics.value.coverage?.users_total),
  },
  {
    label: t('admin.backoffice.analytics.coverage_acquisition'),
    value: analytics.value.coverage?.acquisition?.rate === null
      || analytics.value.coverage?.acquisition?.rate === undefined
      ? t('admin.backoffice.analytics.not_available')
      : formatPercent(analytics.value.coverage.acquisition.rate),
  },
  {
    label: t('admin.backoffice.analytics.coverage_activity'),
    value: analytics.value.coverage?.activity?.rate === null
      || analytics.value.coverage?.activity?.rate === undefined
      ? t('admin.backoffice.analytics.not_available')
      : formatPercent(analytics.value.coverage.activity.rate),
  },
])

/**
 * Jump links to every section on the page, in the order they appear.
 *
 * This page is ten sections and roughly seven thousand pixels tall, and the
 * one operators are most often *sent* to — the AI health panel, which the AI
 * plan calls the go/no-go signal — sits about eighty per cent of the way down,
 * inside "platform health". Reaching it meant scrolling until you recognised a
 * heading, and the predictable result was someone reporting they could not find
 * a panel that had been shipped and was rendering correctly.
 *
 * Every id below is one a section already carried for `aria-labelledby`, so
 * this adds a way in without adding anything to keep in sync beyond the list
 * itself — and `analytics-section-index-resolves` fails the moment an id here
 * stops matching a heading on the page.
 */
const sectionIndex = computed(() => [
  { id: 'analytics-creator-activation-title', label: t('admin.backoffice.creator_activation.title') },
  { id: 'analytics-creator-return-title', label: t('admin.backoffice.creator_return.title') },
  { id: 'analytics-signup-ref-funnel-title', label: t('admin.backoffice.signup_ref_funnel.title') },
  { id: 'analytics-overview-title', label: t('admin.backoffice.analytics.overview_title') },
  { id: 'analytics-trends-title', label: t('admin.backoffice.analytics.section_growth') },
  { id: 'analytics-acquisition-title', label: t('admin.backoffice.analytics.section_acquisition') },
  { id: 'analytics-conversion-title', label: t('admin.backoffice.analytics.conversion_title') },
  { id: 'analytics-activation-title', label: t('admin.backoffice.analytics.section_activation') },
  { id: 'analytics-operations-title', label: t('admin.backoffice.analytics.section_revenue') },
  { id: 'analytics-top-title', label: t('admin.backoffice.analytics.section_top') },
  { id: 'analytics-health-title', label: t('admin.backoffice.analytics.section_health') },
  { id: 'analytics-cohorts-title', label: t('admin.backoffice.analytics.section_cohorts') },
  { id: 'analytics-coverage-title', label: t('admin.backoffice.analytics.coverage_title') },
])

const sectionLabels = computed(() => ({
  signups: t('admin.backoffice.analytics.section_growth'),
  product: t('admin.backoffice.analytics.section_product'),
  conversion: t('admin.backoffice.analytics.conversion_title'),
  acquisition: t('admin.backoffice.analytics.section_acquisition'),
  funnel: t('admin.backoffice.analytics.funnel_title'),
  retention: t('admin.backoffice.analytics.retention_title'),
  cohorts: t('admin.backoffice.analytics.section_cohorts'),
  top: t('admin.backoffice.analytics.section_top'),
  health: t('admin.backoffice.analytics.section_health'),
  revenue: t('admin.backoffice.analytics.section_revenue'),
  engagement: t('admin.backoffice.analytics.section_engagement'),
  email_verification: t('admin.backoffice.analytics.verification_title'),
  coverage: t('admin.backoffice.analytics.coverage_title'),
}))
const partialDataDescription = computed(() => t('admin.backoffice.analytics.partial_description', {
  sections: missingSections.value.map((section) => sectionLabels.value[section] || section).join(', '),
}))

/* ------------------------------------------------------------------ *
 * Top accounts
 * ------------------------------------------------------------------ */

const topForms = computed(() => analytics.value.top?.forms || [])
const topWorkspaces = computed(() => analytics.value.top?.workspaces || [])

/**
 * Ranked bars are drawn against the leader, not against the platform total:
 * every one of these lists is a top-ten of a long tail, so a share of the
 * whole would render ten near-invisible slivers.
 */
const topFormsTotal = computed(() => Number(topForms.value[0]?.count) || 0)
const topWorkspacesTotal = computed(() => Number(topWorkspaces.value[0]?.count) || 0)

function topFormLink(_key, item) {
  return item?.slug ? `/admin/forms/${item.slug}` : null
}

function topWorkspaceLink(key) {
  return key ? `/admin/workspaces?q=${encodeURIComponent(key)}` : null
}

/* ------------------------------------------------------------------ *
 * Platform health
 * ------------------------------------------------------------------ */

const AI_TYPE_PREFIX = 'admin.backoffice.analytics.ai_type_'
const AI_ERROR_PREFIX = 'admin.backoffice.analytics.ai_error_'

/**
 * What the provider probe and the AI jobs last said about the provider. Read
 * live by the API, so an outage shows the moment the page is opened.
 */
function aiProviderRow(provider) {
  const label = t('admin.backoffice.analytics.health_ai_provider')
  if (provider.unavailable) {
    return {
      label,
      prose: true,
      value: provider.unavailable_since
        ? t('admin.backoffice.analytics.health_ai_provider_down_since', { value: formatDateTime(provider.unavailable_since) })
        : t('admin.backoffice.analytics.health_ai_provider_down'),
    }
  }
  if (!provider.probe) return { label, prose: true, value: t('admin.backoffice.analytics.health_ai_provider_unchecked') }

  return {
    label,
    prose: true,
    value: t(
      provider.probe.outcome === 'ok'
        ? 'admin.backoffice.analytics.health_ai_provider_ok'
        : 'admin.backoffice.analytics.health_ai_provider_missed',
      { value: formatDateTime(provider.probe.checked_at) },
    ),
  }
}

const aiDailyRows = computed(() => (analytics.value.health?.ai?.daily || []).map((day) => {
  const codes = Object.entries(day.codes || {}).sort((a, b) => b[1] - a[1])
  return {
    date: day.date,
    label: formatReportDate(day.date),
    total: formatNumber(day.total),
    failed: formatNumber(day.failed),
    failedCount: Number(day.failed) || 0,
    outage: Boolean(day.codes?.ai_unavailable),
    why: codes.length
      ? codes.map(([code, count]) => `${translateEnum(t, AI_ERROR_PREFIX, code)} · ${formatNumber(count)}`).join(', ')
      : '—',
  }
}))

/**
 * Failure rates get a red panel only past a threshold, because a single failed
 * job out of four hundred is noise and colouring it like an outage is how a
 * dashboard teaches people to ignore red.
 */
const HEALTH_ALERT_RATE = 0.1

const healthPanels = computed(() => {
  const health = analytics.value.health || {}
  const integrations = health.integrations || {}
  const ai = health.ai || {}
  const aiChat = ai.chat || {}
  const storage = health.storage || {}

  const integrationRate = integrations.failure_rate
  const aiRate = ai.failure_rate
  const measured = (value) => value !== null && value !== undefined && Number.isFinite(Number(value))

  const panels = [
    {
      key: 'integrations',
      title: t('admin.backoffice.analytics.health_integrations_title'),
      icon: 'i-heroicons-bolt',
      headline: measured(integrationRate)
        ? formatPercent(integrationRate)
        : t('admin.backoffice.analytics.not_available'),
      numeric: measured(integrationRate),
      caption: t('admin.backoffice.analytics.health_failure_rate'),
      critical: Number(integrationRate) >= HEALTH_ALERT_RATE,
      rows: [
        { label: t('admin.backoffice.analytics.health_delivered'), value: formatNumber(integrations.success) },
        { label: t('admin.backoffice.analytics.health_failed'), value: formatNumber(integrations.error) },
        { label: t('admin.backoffice.analytics.health_skipped'), value: formatNumber(integrations.skipped) },
      ],
      // Says out loud that the window was clipped, rather than letting an
      // artificially healthy long-range number stand unexplained.
      note: integrations.truncated
        ? t('admin.backoffice.analytics.health_retention_note', { days: integrations.retention_days })
        : '',
    },
    {
      key: 'ai',
      title: t('admin.backoffice.analytics.health_ai_title'),
      icon: 'i-heroicons-sparkles',
      headline: measured(aiRate) ? formatPercent(aiRate) : t('admin.backoffice.analytics.not_available'),
      numeric: measured(aiRate),
      caption: t('admin.backoffice.analytics.health_failure_rate'),
      critical: Number(aiRate) >= HEALTH_ALERT_RATE || Boolean(ai.provider?.unavailable),
      rows: [
        // Absent from a payload cached before the API reported it; a missing
        // row is truer than an invented "not available".
        ...(ai.provider ? [aiProviderRow(ai.provider)] : []),
        { label: t('admin.backoffice.analytics.health_requests'), value: formatNumber(ai.total) },
        { label: t('admin.backoffice.analytics.health_failed'), value: formatNumber(ai.failed) },
        ...(ai.by_error_code || []).map((row) => ({
          label: `${t('admin.backoffice.analytics.health_failed')}: ${translateEnum(t, AI_ERROR_PREFIX, row.key)}`,
          value: formatNumber(row.count),
        })),
        // The chat's own outcomes. A turn that ends "I do not know, write to
        // support" completes without error, so every other counter on this card
        // reads it as a success — this is the only place it is visible.
        //
        // These rows render unconditionally. They were previously hidden when
        // there were no chat turns in the window, which made a quiet week look
        // exactly like a metric that was never built — the reader has no way to
        // tell "nothing happened" from "nothing is measured", and the sibling
        // rows above always render regardless of their value. `measured()`
        // keeps the distinction honest: a real zero prints `0`, while an API
        // response that omits the block prints the not-available dash instead
        // of a fabricated zero.
        {
          label: t('admin.backoffice.analytics.health_ai_chat_turns'),
          value: measured(aiChat.turns)
            ? formatNumber(aiChat.turns)
            : t('admin.backoffice.analytics.not_available'),
        },
        // Turns that gave the author prose and left the form untouched. This is
        // the closest counter to the incident that started this work — four
        // questions in nine minutes, none of which produced an edit — and it is
        // the wider of the two signals: `handed_off` below only catches turns
        // where the assistant knew it was stuck and said so. A turn that invents
        // a confident wrong answer hands off to nobody, so it is invisible
        // there and visible here. Read this row for "is the assistant actually
        // helping", and the one below it for "does it know when it cannot".
        {
          label: t('admin.backoffice.analytics.health_ai_answered_only'),
          value: measured(aiChat.answered_only)
            ? (measured(aiChat.answered_only_rate)
                ? `${formatNumber(aiChat.answered_only)} · ${formatPercent(aiChat.answered_only_rate)}`
                : formatNumber(aiChat.answered_only))
            : t('admin.backoffice.analytics.not_available'),
        },
        // A run is three or more fruitless turns in a row from one owner, close
        // enough together to be one sitting. The row above cannot separate ten
        // owners each asking one question — the feature working — from one owner
        // asking ten times, which is somebody drowning; both report the same
        // number there and are told apart only here. Three is the same threshold
        // at which the chat offers a human, so a rising count here is the
        // clearest early warning that the assistant is failing people, and the
        // owners row says whether it is one loud case or a systemic gap.
        {
          label: t('admin.backoffice.analytics.health_ai_stuck_runs'),
          value: measured(aiChat.stuck_runs)
            ? formatNumber(aiChat.stuck_runs)
            : t('admin.backoffice.analytics.not_available'),
        },
        {
          label: t('admin.backoffice.analytics.health_ai_stuck_owners'),
          value: measured(aiChat.stuck_owners)
            ? formatNumber(aiChat.stuck_owners)
            : t('admin.backoffice.analytics.not_available'),
        },
        {
          label: t('admin.backoffice.analytics.health_ai_handed_off'),
          value: measured(aiChat.handed_off)
            ? (measured(aiChat.handed_off_rate)
                ? `${formatNumber(aiChat.handed_off)} · ${formatPercent(aiChat.handed_off_rate)}`
                : formatNumber(aiChat.handed_off))
            : t('admin.backoffice.analytics.not_available'),
        },
        ...(ai.by_type || []).slice(0, 3).map((row) => ({
          label: translateEnum(t, AI_TYPE_PREFIX, row.key),
          value: formatNumber(row.count),
        })),
      ],
      note: ai.provider?.unavailable ? t('admin.backoffice.analytics.health_ai_provider_down_note') : '',
    },
  ]

  if (storage.available) {
    panels.push({
      key: 'storage',
      title: t('admin.backoffice.analytics.health_storage_title'),
      icon: 'i-heroicons-circle-stack',
      headline: formatBytes(storage.total_bytes),
      numeric: true,
      caption: t('admin.backoffice.analytics.health_storage_caption'),
      critical: false,
      rows: (storage.top || []).slice(0, 4).map((row) => ({
        label: row.label || row.key,
        value: formatBytes(row.count),
      })),
      note: storage.consuming_workspaces
        ? t('admin.backoffice.analytics.health_storage_note', {
          count: formatNumber(storage.consuming_workspaces),
        })
        : '',
    })
  }

  // Only shown where signing is actually installed, and only once something
  // has been sent: an empty panel on an instance that does not use signing is
  // three columns of nothing.
  const signing = health.signing || {}
  if (signing.available && Number(signing.total) > 0) {
    const stalled = Number(signing.stalled_rate)

    panels.splice(2, 0, {
      key: 'signing',
      title: t('admin.backoffice.analytics.health_signing_title'),
      icon: 'i-heroicons-pencil-square',
      headline: measured(signing.completion_rate)
        ? formatPercent(signing.completion_rate)
        : t('admin.backoffice.analytics.not_available'),
      numeric: measured(signing.completion_rate),
      caption: t('admin.backoffice.analytics.health_signing_caption'),
      // Undeliverable or timed-out invitations are the failure mode nobody
      // chose, so those — not declines — drive the alert colour.
      critical: Number.isFinite(stalled) && stalled >= HEALTH_ALERT_RATE,
      rows: [
        { label: t('admin.backoffice.analytics.health_signing_sent'), value: formatNumber(signing.total) },
        { label: t('admin.backoffice.analytics.health_signing_completed'), value: formatNumber(signing.completed) },
        { label: t('admin.backoffice.analytics.health_signing_declined'), value: formatNumber(signing.declined) },
        { label: t('admin.backoffice.analytics.health_signing_stalled'), value: formatNumber((Number(signing.bounced) || 0) + (Number(signing.expired) || 0)) },
      ],
      note: '',
    })
  }

  return panels
})

/**
 * Binary units, because that is what a disk quota is denominated in, and the
 * unit is picked per value so a 4 KB workspace and a 40 GB one are both
 * readable in the same column.
 */
function formatBytes(value) {
  const bytes = Number(value)
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'

  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  const exponent = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1)
  const scaled = bytes / 1024 ** exponent

  return `${new Intl.NumberFormat(localeCode.value, {
    maximumFractionDigits: scaled < 10 && exponent > 0 ? 1 : 0,
  }).format(scaled)} ${units[exponent]}`
}

/* ------------------------------------------------------------------ *
 * Cohorts
 * ------------------------------------------------------------------ */

const cohortMonthFormatter = computed(() => new Intl.DateTimeFormat(localeCode.value, {
  month: 'short',
  year: 'numeric',
  timeZone: periodTimezone.value,
}))

const cohortRows = computed(() => (analytics.value.cohorts?.items || []).map((row) => {
  const retention = row.retention === null || row.retention === undefined ? null : Number(row.retention)

  return {
    cohort: row.cohort,
    label: row.started_at
      ? formatReportDate(row.started_at, cohortMonthFormatter.value)
      : row.cohort,
    users: formatNumber(row.users),
    active: formatNumber(row.active_30d),
    retention,
    retentionPercent: retention === null ? 0 : Math.round(retention * 100),
    retentionLabel: retention === null ? '—' : formatPercent(retention),
    partial: Boolean(row.partial),
  }
}))

/* ------------------------------------------------------------------ *
 * Export
 * ------------------------------------------------------------------ */

/**
 * The trends payload as a spreadsheet.
 *
 * One row per metric rather than one wide row, because that is the shape
 * somebody pastes into a sheet and charts. Missing values export empty rather
 * than as zero, for the same reason the cards render an em dash: a number that
 * was never measured is not a nought.
 */
function exportAnalytics() {
  const payload = data.value
  if (!payload) return

  const scalar = (raw) => (Number.isFinite(Number(raw)) && raw !== null && raw !== undefined ? Number(raw) : '')

  const rows = [
    { key: 'generated_at', value: payload.generated_at || '' },
    { key: 'range', value: payload.range || '' },
    { key: 'period.start_at', value: payload.period?.start_at || '' },
    { key: 'period.end_at', value: payload.period?.end_at || '' },
    { key: 'signups.total', value: scalar(payload.signups?.total_in_range) },
    { key: 'submissions.total', value: scalar(payload.product?.submissions?.total_in_range) },
    { key: 'forms.created', value: scalar(payload.product?.forms_created?.total_in_range) },
    { key: 'forms.untouched_auto_drafts', value: scalar(payload.product?.forms_created?.untouched_auto_drafts_in_range) },
    { key: 'forms.active', value: scalar(payload.product?.active_forms) },
    { key: 'conversion.views', value: scalar(payload.conversion?.views) },
    { key: 'conversion.starts', value: scalar(payload.conversion?.starts) },
    { key: 'conversion.completed', value: scalar(payload.conversion?.completed) },
    { key: 'conversion.partial', value: scalar(payload.conversion?.partial) },
    { key: 'conversion.completion_rate', value: scalar(payload.conversion?.completion_rate) },
    ...financialExportRows(financialEvidence.value),
    { key: 'funnel.exclusion_policy', value: payload.funnel?.exclusion_policy || '' },
    { key: 'funnel.subscription_status_basis', value: payload.funnel?.subscription_status_basis || '' },
    ...funnelKeys.map((key) => ({ key: `funnel.totals.${key}`, value: scalar(payload.funnel?.totals?.[key]) })),
    { key: 'engagement.dau', value: scalar(payload.engagement?.dau) },
    { key: 'engagement.wau', value: scalar(payload.engagement?.wau) },
    { key: 'engagement.mau', value: scalar(payload.engagement?.mau) },
    { key: 'engagement.stickiness', value: scalar(payload.engagement?.stickiness) },
    { key: 'health.integrations.failure_rate', value: scalar(payload.health?.integrations?.failure_rate) },
    { key: 'health.ai.failure_rate', value: scalar(payload.health?.ai?.failure_rate) },
    { key: 'health.storage.total_bytes', value: scalar(payload.health?.storage?.total_bytes) },
    // The channel mix and both AI-assistant measurements, so a weekly
    // scorecard can read them from the export rather than from the screen.
    ...(payload.acquisition?.by_channel || []).map((row) => ({
      key: `acquisition.channel.${row.key}`,
      value: scalar(row.count),
    })),
    { key: 'acquisition.untracked', value: scalar(payload.acquisition?.untracked) },
    { key: 'acquisition.total', value: scalar(payload.acquisition?.coverage?.total) },
    ...['first_touch', 'self_reported', 'planning'].flatMap((measure) => [
      { key: `acquisition.ai_share.${measure}.count`, value: scalar(payload.acquisition?.ai_share?.[measure]?.count) },
      { key: `acquisition.ai_share.${measure}.rate`, value: scalar(payload.acquisition?.ai_share?.[measure]?.rate) },
    ]),
    { key: 'acquisition.ai_share.planning.basis', value: payload.acquisition?.ai_share?.planning?.basis || '' },
    ...(payload.signups?.timeseries || []).map((point) => ({
      key: `signups.series.${point.date}`,
      value: Number(point.count) || 0,
    })),
    ...(payload.conversion?.daily || []).map((point) => ({
      key: `views.series.${point.date}`,
      value: Number(point.views) || 0,
    })),
    ...(payload.cohorts?.items || []).map((row) => ({
      key: `cohort.${row.cohort}.retention`,
      value: scalar(row.retention),
    })),
  ]

  const csv = toCsv(
    [
      { label: t('admin.backoffice.analytics.export_col_metric'), value: (row) => row.key },
      { label: t('admin.backoffice.analytics.export_col_value'), value: (row) => row.value },
    ],
    rows,
  )

  downloadCsv(csv, `formy-analytics-${payload.range || 'range'}-${exportTimestamp()}.csv`)
}

function financialExportRows(value, path = 'revenue') {
  if (value === null || value === undefined) {
    return [{ key: path, value: '' }]
  }
  if (typeof value !== 'object') {
    // Keep minor-unit strings intact, including values outside JS safe integers.
    return [{ key: path, value }]
  }
  return Object.entries(value).flatMap(([key, entry]) => financialExportRows(entry, `${path}.${key}`))
}
</script>

<style scoped>
/*
  Breathing room above a heading the browser has just jumped to. Without it the
  target sits flush against the top edge and reads as though the page begins
  there, which makes it hard to tell the jump worked at all. Scoped to the ids
  the section index links to, so it applies to exactly the headings that can be
  a scroll target and to nothing else.
*/
:deep([id^='analytics-'][id$='-title']) {
  scroll-margin-top: 1.5rem;
}
</style>
