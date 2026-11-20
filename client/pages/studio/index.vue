<template>
  <div
    class="studio-library flex flex-col gap-3"
    :class="{ 'pb-28': selectionCount > 0 && !selectionInScope }"
    data-testid="studio-library"
    @dragenter="onPageDragEnter"
    @dragover="onPageDragOver"
    @dragleave="onPageDragLeave"
    @drop="onPageDrop"
  >
    <h1 class="sr-only">{{ t('studio.library.title') }}</h1>

    <div ref="topStack" class="flex flex-col gap-3">
      <StudioRequestBar
        ref="requestBar"
        :scope="requestScope"
        :change-scope="changeScope"
        :total="libraryTotal ?? 0"
        :busy="chatBusy"
        :disabled="!canWrite || libraryEmpty"
        :placeholder="requestPlaceholder || (isPhone ? t('studio.request.label') : '')"
        :compact="turns.length > 0"
        :can-export="selectionInScope"
        :asked="activeTurn?.text ?? ''"
        :answered="Boolean(activeTurn) || Boolean(filters.check) || lensActive || Boolean(flips.run.value) || selectionCount > 0"
        :recent="recentQuestions"
        :examples="libraryEmpty ? [] : examples"
        :examples-loading="examplesLoading"
        @submit="ask"
        @reset="resetView"
        @escape="closeTopLayer"
        @recent="openRecent"
        @clear-scope="clearSelection"
        @clear-change="clearChange"
        @export="openExport('selection')"
      />
      <!-- An empty library shows the request bar it will have, disabled, and
           nothing to answer yet: the upload below is the one thing to do. -->
      <StudioAnswerLine
        v-if="!libraryEmpty && !lensActive"
        ref="answerLine"
        :exporting-list="exportingList"
        :turn="activeTurn"
        :workspace-id="workspaceId"
        :folders="folders"
        :pinned="pinnedMessages.has(pinKey(activeTurn))"
        :pinning="checks.busy.value === 'add'"
        :rerunning="rerunning"
        :docked="dockShown"
        :quotes-docked="quotesDocked"
        :details-open="detailsOpen"
        :changing="Boolean(changeScope)"
        :inline-run="inlineRun && !isNarrow"
        :run-started="dockStarted"
        @toggle-details="detailsOpen = !detailsOpen"
        :groups-docked="groupsDocked"
        :stats-only="answerStatsOnly"
        :quiet="dockShown && activeTurn?.phase === 'plan' && !runLineInAnswer"
        :variants-docked="variantsDocked"
        :import-docked="importDocked"
        :document-label="libraryLabel"
        :can-write="canWrite"
        @cancel="chat.cancel(activeTurn.id)"
        @retry="chat.retry(activeTurn.id)"
        @rerun="rerun"
        @select="selectAnswer"
        @change-these="changeThese"
        @export-list="exportAnswerList"
        @download="openExport('answer')"
        @open-list="openAnswerList"
        @pin="pinAnswer"
        @send="text => ask(text, { scope: activeTurn?.scope ?? null })"
        @preview="ids => (previewIds = ids ? new Set(ids) : null)"
        @pin-group="setPinned"
        @alternative="useAlternative"
        @open-dock="openDock"
        @open-quote="openQuote"
      >
        <!-- The request this answer shows, running: its counts in the line's own space, so the map stays whole -->
        <template #run>
          <StudioRunBanner
            v-if="runInAnswer"
            compact
            in-answer
            :run="flips.run.value"
            :counts="flips.counts.value"
            :finished="flips.finished.value"
            @dismiss="flips.dismiss()"
          />
        </template>
        <!-- While a מתווה is docked, another request's run line joins the answer line, rather than taking a row from the map -->
        <template #other-run>
          <StudioRunBanner
            v-if="runLineInAnswer && !runInAnswer"
            compact
            :run="flips.run.value"
            :counts="flips.counts.value"
            :finished="flips.finished.value"
            @dismiss="flips.dismiss()"
          />
        </template>
      </StudioAnswerLine>
    </div>

    <div
      class="grid grid-cols-1 items-start gap-6"
      :class="sideShown ? (dockWide ? 'xl:grid-cols-[minmax(0,1fr)_16rem] min-[1440px]:grid-cols-[minmax(0,1fr)_20rem]' : 'xl:grid-cols-[minmax(0,1fr)_13rem] min-[1440px]:grid-cols-[minmax(0,1fr)_16.5rem]') : ''"
    >
      <div class="flex min-w-0 flex-col gap-3">
        <!-- What the library holds, and its two quiet controls, at the end of the studio's own tab line -->
        <Teleport to="#studio-tab-tools" defer>
          <template v-if="!libraryEmpty">
            <p v-if="libraryTotal" class="hidden text-[0.8125rem] tabular-nums text-ink-500 lg:block" data-testid="studio-library-summary">
              {{ t('studio.library.summary', { forms: t('studio.answer.group_forms', { count: formatCount(libraryTotal) }, libraryTotal), folders: t('studio.library.folders', { count: formatCount(folders.length) }, folders.length) }) }}
            </p>
            <div class="flex shrink-0 items-center gap-0.5" data-testid="studio-library-tools">
              <div v-if="!lensActive" class="view-switch" role="group" :aria-label="t('studio.library.view_label')" data-testid="studio-view-toggle">
                <button
                  v-for="option in viewOptions"
                  :key="option.value"
                  type="button"
                  class="view-switch-option max-sm:min-h-11"
                  :aria-pressed="view === option.value"
                  :data-testid="`studio-view-${option.value}`"
                  @click="setView(option.value)"
                >
                  <UIcon :name="option.icon" class="h-4 w-4" aria-hidden="true" />
                  {{ option.label }}
                </button>
              </div>
              <!-- Named in full from 1440 px; on a laptop its icon, so the studio's line stays one line -->
              <UButton
                v-if="canWrite"
                color="neutral"
                variant="ghost"
                size="sm"
                class="text-ink-600 max-sm:min-h-11 max-sm:min-w-11 max-sm:justify-center"
                icon="i-heroicons-arrow-up-tray"
                :aria-label="t('studio.upload.button')"
                :title="t('studio.upload.button')"
                :aria-expanded="uploadOpen"
                aria-controls="studio-upload-region"
                :disabled="uploadBusy"
                data-testid="studio-upload-toggle"
                @click="toggleUpload"
              >
                <span class="hidden min-[1440px]:inline">{{ t('studio.upload.button') }}</span>
              </UButton>
            </div>
          </template>
        </Teleport>

        <!-- What only the table needs; the view and upload sit with the checks. -->
        <div v-if="view === 'table' && answerCount" class="flex flex-wrap items-center gap-2" data-testid="studio-table-tools">
          <UButton
            :color="onlyMatches ? 'primary' : 'neutral'"
            :variant="onlyMatches ? 'soft' : 'outline'"
            size="sm"
            :class="onlyMatches ? 'text-brand-700' : ''"
            icon="i-heroicons-check-circle"
            :aria-pressed="onlyMatches"
            :label="t('studio.library.only_matches', { count: formatCount(answerCount) }, answerCount)"
            data-testid="studio-only-matches"
            @click="onlyMatches = !onlyMatches"
          />
          <p v-if="litOnPage && !onlyMatches" class="text-xs text-ink-600">
            {{ t('studio.library.lit_on_page', { count: formatCount(litOnPage) }, litOnPage) }}
          </p>
        </div>

        <div id="studio-upload-region" class="empty:hidden">
          <LibraryUploadPanel
            v-if="canWrite && (uploadOpen || libraryEmpty)"
            ref="uploadPanel"
            :workspace-id="workspaceId"
            :hero="libraryEmpty"
            :closable="!libraryEmpty"
            @close="uploadOpen = false"
            @started="uploadOpen = true"
            @changed="refreshLibrary"
          />
        </div>

        <p
          v-if="inspectingCount > 0"
          class="flex items-center gap-2 rounded-xl bg-brand-50 px-3.5 py-2.5 text-sm text-brand-900 ring-1 ring-inset ring-brand-100"
          role="status"
        >
          <UIcon name="i-heroicons-arrow-path" class="h-4 w-4 shrink-0 text-brand-600 motion-safe:animate-spin" aria-hidden="true" />
          {{ t('studio.library.inspecting_banner', { count: inspectingCount }, inspectingCount) }}
        </p>

        <!-- A past request on the map, opened from the history -->
        <StudioRunLensBanner
          v-if="!libraryEmpty && lensActive"
          ref="lensBanner"
          :run="lens.run.value"
          :counts="lens.counts.value"
          :loading="lens.loading.value"
          :failed="lens.failed.value"
          :not-found="lens.notFound.value"
          :gone="lens.gone.value"
          @exit="exitLens"
          @retry="lens.retry()"
        />
        <StudioRunBanner
          v-else-if="!libraryEmpty && flips.run.value && !runLineInAnswer && !dockCarriesRun"
          :run="flips.run.value"
          :counts="flips.counts.value"
          :finished="flips.finished.value"
          :in-answer="flips.run.value.id === dockRunId"
          @dismiss="flips.dismiss()"
        />

        <div
          v-if="!libraryEmpty && view === 'map'"
          ref="mapFrame"
          class="min-h-60"
          :style="mapHeight ? { height: `${mapHeight}px` } : undefined"
        >
          <DashboardErrorState
            v-if="index.failed.value"
            :title="t('studio.library.load_error')"
            :loading="index.query.isFetching.value"
            @retry="index.query.refetch()"
          />
          <LibraryMap
            :version-labels="versionLabelMap"
            @select-folder="selectFolder"
            v-else
            :rows="index.rows.value"
            :lit="lensActive ? null : mapLit"
            :grades="lensActive ? lens.grades.value : flips.grades.value"
            :scope="gradeFocusIds"
            :sweep-key="lensSweepKey"
            :grade-note="lensActive && lens.run.value?.status === 'rolled_back' ? t('studio.grades.decisions.rolled_back') : ''"
            :selected="selectedIds"
            :snippets="snippetMap"
            :lit-label="mapLitLabel"
            :loading="index.loading.value"
            :fit="Boolean(mapHeight)"
            @toggle="toggleMapCell"
            @select-range="selectRange"
            @open="openDocument"
          />
        </div>

        <template v-if="!libraryEmpty && view === 'table'">
          <template v-if="onlyMatches && answerCount">
            <p class="text-sm text-ink-700" role="status" data-testid="studio-only-matches-note">
              {{ answerRows.length < answerCount
                ? t('studio.library.only_matches_partial', { shown: formatCount(answerRows.length), count: formatCount(answerCount) })
                : t('studio.library.only_matches_all', { count: formatCount(answerCount) }, answerCount) }}
            </p>
            <LibraryTable
              :documents="answerRows"
              :selected="selectedIds"
              :lit="litIds"
              :snippets="snippetMap"
              :lit-label="litLabel"
              :grades="lensActive ? lens.grades.value : flips.grades.value"
              @toggle="toggleOne"
              @toggle-page="toggleAnswerPage"
            />
          </template>

          <template v-else>
            <LibraryFilters
              v-model:search="searchInput"
              :format="filters.format"
              :language="filters.language"
              :folder="filters.folder"
              :health="filters.health"
              :check-label="activeCheckLabel"
              :sort="filters.sort"
              :folders="folders"
              :total="total"
              :loading="isInitialLoading"
              @update:format="setFilter('format', $event)"
              @update:language="setFilter('language', $event)"
              @update:folder="setFilter('folder', $event)"
              @update:sort="setFilter('sort', $event)"
              @update:health="setFilter('health', $event)"
              @update:check="setFilter('check', $event)"
              @clear="clearFilters"
            />

            <p class="sr-only" role="status" aria-live="polite">{{ announcement }}</p>

            <StudioNoAccess v-if="forbidden" />

            <DashboardErrorState
              v-else-if="isError && !documents.length"
              :title="t('studio.library.load_error')"
              :loading="isFetching"
              data-testid="studio-library-error"
              @retry="refetch()"
            />

            <div
              v-else-if="!isInitialLoading && !documents.length"
              class="flex flex-col items-center rounded-2xl border border-dashed border-ink-300 bg-ink-50/50 px-6 py-12 text-center"
              data-testid="studio-no-results"
            >
              <UIcon name="i-heroicons-magnifying-glass" class="h-8 w-8 text-ink-400" aria-hidden="true" />
              <h2 class="mt-3 text-base font-semibold text-ink-900">{{ t('studio.no_results.title') }}</h2>
              <p class="mt-1 max-w-md text-sm text-ink-600">{{ t('studio.no_results.body') }}</p>
              <UButton
                class="mt-4"
                color="neutral"
                variant="outline"
                icon="i-heroicons-x-mark"
                :label="t('studio.filters.clear')"
                @click="clearFilters"
              />
            </div>

            <template v-else>
              <LibraryTable
                :documents="documents"
                :selected="selectedIds"
                :all-matching="allMatching"
                :loading="isInitialLoading"
                :refreshing="isPlaceholderData"
                :lit="litIds"
                :snippets="snippetMap"
                :lit-label="litLabel"
                :grades="lensActive ? lens.grades.value : flips.grades.value"
                @toggle="toggleOne"
                @toggle-page="togglePage"
              />

              <div v-if="lastPage > 1" class="flex overflow-x-auto pt-1 [justify-content:safe_center]">
                <UPagination
                  :page="filters.page"
                  :total="total"
                  :items-per-page="perPage"
                  :sibling-count="isPhone ? 0 : 1"
                  show-edges
                  @update:page="setPage"
                />
              </div>
            </template>
          </template>
        </template>
      </div>

      <!-- Beside the map, only what was asked for: a change's מתווה, an answer's
           details (quotes, wordings, folders, forms to import), or the person's
           own saved questions. With none of these the map takes the width. -->
      <div v-if="sideShown" class="order-first max-sm:contents xl:order-none" :class="view === 'map' ? 'xl:relative xl:self-stretch' : 'xl:sticky xl:top-4'">
        <div class="flex flex-col gap-3 max-sm:contents" :class="view === 'map' ? 'xl:absolute xl:inset-0' : ''">
          <!-- A change's מתווה takes the checks' place while it is open. -->
          <StudioPlanDock
            v-if="dockShown"
            :key="dockRunId"
            ref="dockPanel"
            class="max-sm:order-last"
            :class="view === 'map' ? 'xl:-mx-1 xl:min-h-0 xl:flex-1 xl:overflow-y-auto xl:overscroll-contain xl:px-1 xl:pb-1' : ''"
            :workspace-id="workspaceId"
            :run-id="dockRunId"
            :can-write="canWrite"
            :live-counts="flips.run.value?.id === dockRunId ? liveRunCounts : null"
            @grade-focus="grade => (gradeFocus = grade)"
            :scope="activeTurn?.scope ?? null"
            :rows="index.rows.value"
            @preview="ids => (previewIds = ids ? new Set(ids) : null)"
            @replan="replanTurn"
            @close="closeDock"
          />
          <!-- What a form says: its quotes take the checks' place beside the map. -->
          <AnswerQuotes
            v-else-if="quotesDocked"
            docked
            :class="view === 'map' ? 'xl:-mx-1 xl:min-h-0 xl:flex-1 xl:overflow-y-auto xl:overscroll-contain xl:px-1 xl:pb-1' : ''"
            :message="readForms"
            @open="openQuote"
            @preview="ids => (previewIds = ids ? new Set(ids) : null)"
          />
          <!-- An answer about wordings: its wordings take the checks' place beside the map. -->
          <AnswerVariants
            v-else-if="variantsDocked"
            :key="answer?.id"
            :class="view === 'map' ? 'xl:-mx-1 xl:min-h-0 xl:flex-1 xl:overflow-y-auto xl:overscroll-contain xl:px-1 xl:pb-1' : ''"
            :message="answer"
            @preview="ids => (previewIds = ids ? new Set(ids) : null)"
            @pin="setPinned"
          />
          <!-- An answer by folder: its folders take the checks' place beside the map. -->
          <AnswerGroups
            v-else-if="groupsDocked"
            :key="answer?.id"
            docked
            :class="view === 'map' ? 'xl:-mx-1 xl:min-h-0 xl:flex-1 xl:overflow-y-auto xl:overscroll-contain xl:px-1 xl:pb-1' : ''"
            :message="answer"
            @preview="ids => (previewIds = ids ? new Set(ids) : null)"
            @pin="setPinned"
          />
          <!-- An offer to import forms as online forms: its forms take the checks' place beside the map. -->
          <AnswerImport
            v-else-if="importDocked"
            :key="importAnswer?.id"
            docked
            :class="view === 'map' ? 'xl:-mx-1 xl:min-h-0 xl:flex-1 xl:overflow-y-auto xl:overscroll-contain xl:px-1 xl:pb-1' : ''"
            :workspace-id="workspaceId"
            :answer-id="importAnswer?.id"
            :alternatives="importAlternatives"
            :document-label="libraryLabel"
            :can-write="canWrite"
          />
          <StudioChecksColumn
            v-else-if="savedChecks.length"
            ref="checksColumn"
            class="max-sm:order-last"
            :class="view === 'map' ? 'xl:-mx-1 xl:min-h-0 xl:flex-1 xl:overflow-y-auto xl:overscroll-contain xl:px-1 xl:pb-1' : ''"
            :checks="savedChecks"
            :active="filters.check"
            :computing="checks.computing.value"
            :busy="checks.busy.value"
            @toggle="toggleCheck"
            @remove="removeCheck"
          />
        </div>
      </div>
    </div>

    <!-- A quote of a document answer, on its page. -->
    <QuotePreview
      v-model:open="quoteOpen"
      :workspace-id="workspaceId"
      :quote="openedQuote"
      :document="openedQuoteDocument"
      @closed="returnQuoteFocus"
    />

    <!-- On a phone, a change's מתווה as a sheet over the map. -->
    <UDrawer
      v-if="sheetAvailable"
      v-model:open="sheetOpen"
      :title="t('studio.dock.title')"
      :content="{ dir: direction }"
      :ui="{ title: 'text-base font-semibold text-ink-900', body: 'px-4 pb-6' }"
    >
      <template #body>
        <StudioPlanDock
          :key="dockRunId"
          sheet
          :workspace-id="workspaceId"
          :run-id="dockRunId"
          :scope="activeTurn?.scope ?? null"
          :rows="index.rows.value"
          @preview="ids => (previewIds = ids ? new Set(ids) : null)"
          @replan="replanTurn"
          @close="closeSheet"
        />
      </template>
    </UDrawer>

    <LibrarySelectionBar
      v-if="!selectionInScope"
      :count="selectionCount"
      :total="view === 'map' ? selectionCount : total"
      :page-size="perPage"
      :all-matching="allMatching"
      :can-ask="canWrite"
      @ask="focusRequest"
      @export="openExport('selection')"
      @clear="clearSelection"
      @select-all-matching="allMatching = true"
    />

    <ExportModal
      v-if="exportOpen"
      v-model:open="exportOpen"
      :workspace-id="workspaceId"
      :scope="exportScope"
    />

    <Transition
      enter-active-class="transition duration-150 ease-out motion-reduce:transition-none"
      enter-from-class="opacity-0"
      leave-active-class="transition duration-100 ease-in motion-reduce:transition-none"
      leave-to-class="opacity-0"
    >
      <div
        v-if="pageDragging"
        class="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-brand-950/25 p-6 sm:ps-64"
        aria-hidden="true"
        data-testid="studio-drop-overlay"
      >
        <div class="flex flex-col items-center rounded-2xl border-2 border-dashed border-brand-400 bg-white px-10 py-9 text-center shadow-2xl">
          <span class="flex h-12 w-12 items-center justify-center rounded-xl bg-brand-50 text-brand-600 ring-1 ring-inset ring-brand-100">
            <UIcon name="i-heroicons-arrow-down-tray" class="h-6 w-6" />
          </span>
          <p class="mt-3 text-lg font-semibold text-ink-900">{{ t('studio.upload.overlay_title') }}</p>
          <p class="mt-1 text-sm text-ink-600">{{ t('studio.upload.overlay_hint') }}</p>
        </div>
      </div>
    </Transition>
  </div>
</template>

<script setup>
/**
 * סטודיו מסמכים — the library.
 *
 * One request bar for anything about the archive ("מה תרצו לעשות?"): a
 * question lights the matching forms, a change opens a מתווה to approve. The
 * answer line says what was understood and found; the trail keeps each
 * request of the conversation; the checks beside the forms are saved
 * questions with live counts. Filters live in the address bar, so a filtered
 * view can be shared and the back button returns to it.
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { breakpointsTailwind, useBreakpoints } from '@vueuse/core'
import DashboardErrorState from '~/components/dashboard/states/DashboardErrorState.vue'
import StudioNoAccess from '~/components/studio/StudioNoAccess.vue'
import LibraryUploadPanel from '~/components/studio/library/LibraryUploadPanel.vue'
import LibraryFilters from '~/components/studio/library/LibraryFilters.vue'
import LibraryTable from '~/components/studio/library/LibraryTable.vue'
import LibrarySelectionBar from '~/components/studio/library/LibrarySelectionBar.vue'
import ExportModal from '~/components/studio/ExportModal.vue'
import StudioRequestBar from '~/components/studio/map/StudioRequestBar.vue'
import StudioAnswerLine from '~/components/studio/map/StudioAnswerLine.vue'
import StudioChecksColumn from '~/components/studio/map/StudioChecksColumn.vue'
import StudioPlanDock from '~/components/studio/map/StudioPlanDock.vue'
import AnswerQuotes from '~/components/studio/map/AnswerQuotes.vue'
import AnswerGroups from '~/components/studio/map/AnswerGroups.vue'
import AnswerVariants from '~/components/studio/map/AnswerVariants.vue'
import AnswerImport from '~/components/studio/map/AnswerImport.vue'
import QuotePreview from '~/components/studio/map/QuotePreview.vue'
import LibraryMap from '~/components/studio/map/LibraryMap.vue'
import StudioRunBanner from '~/components/studio/map/StudioRunBanner.vue'
import StudioRunLensBanner from '~/components/studio/map/StudioRunLensBanner.vue'
import { useStudioRunFlips } from '~/composables/studio/useStudioRunFlips'
import { useStudioRunLens } from '~/composables/studio/useStudioRunLens'
import { useStudioRun } from '~/composables/studio/useStudioRun'
import { useStudioIndex } from '~/composables/studio/useStudioIndex'
import { NO_FOLDER, idsWithCheck } from '~/lib/studio/map'
import { useStudioGate } from '~/composables/studio/useStudioGate'
import { useStudioInvalidate, useStudioLibrary } from '~/composables/studio/useStudioLibrary'
import { useStudioChat, useStudioChatHistory } from '~/composables/studio/useStudioChat'
import { useStudioChecks } from '~/composables/studio/useStudioChecks'
import { useStudioExamples } from '~/composables/studio/useStudioExamples'
import { answerActionIds, answerScope, exportScopeFromRequest, pinBody, scopeFromAnswer, scopeFromSelection, sendableChangeScope, turnRunId } from '~/lib/studio/chat'
import { recentRequests } from '~/lib/studio/sentence'
import { useStudioInlineRun } from '~/composables/studio/useStudioInlineRun'
import { useStudioPendingAsk } from '~/composables/studio/useStudioPendingAsk'
import { studioApi } from '~/api/studio'
import { openDownload } from '~/composables/studio/useStudioDocuments'
import { documentLabel } from '~/lib/studio/citations'
import { count as formatNumberLocal } from '~/lib/studio/format'
import { HEALTH_KEYS } from '~/lib/studio/health'
import { entriesFromDrop } from '~/lib/studio/upload'
import { PAGE_OVERLAYS } from '~/lib/studio/overlays'
import { readableServerMessage } from '~/lib/server-message'

definePageMeta({
  middleware: ['auth'],
  layout: 'dashboard',
})

const { t, locale } = useI18n()
const alert = useAlert()
const route = useRoute()
const router = useRouter()
const { workspaceId, canWrite } = useStudioGate()
const invalidate = useStudioInvalidate()

useOpnSeoMeta({ title: () => `${t('studio.library.title')} · ${t('studio.title')}` })

// --- Filters (URL-backed) ----------------------------------------------------

const FORMATS = ['pdf', 'docx', 'doc']
const LANGUAGES = ['he', 'ar', 'mixed', 'other']
const SORTS = ['-updated_at', 'title', 'form_code']

function pick(value, allowed) {
  const text = Array.isArray(value) ? value[0] : value
  return allowed.includes(text) ? text : null
}

const filters = computed(() => ({
  search: typeof route.query.q === 'string' ? route.query.q : '',
  format: pick(route.query.format, FORMATS),
  language: pick(route.query.language, LANGUAGES),
  health: pick(route.query.health, HEALTH_KEYS),
  check: typeof route.query.check === 'string' && route.query.check ? route.query.check.slice(0, 64) : null,
  folder: typeof route.query.folder === 'string' && route.query.folder ? route.query.folder : null,
  sort: pick(route.query.sort, SORTS) ?? '-updated_at',
  page: Math.max(1, Number.parseInt(route.query.page, 10) || 1),
}))

function writeQuery(patch) {
  const next = { ...route.query, ...patch }
  Object.keys(next).forEach((key) => {
    if (next[key] === null || next[key] === undefined || next[key] === '' || (key === 'page' && Number(next[key]) === 1) || (key === 'sort' && next[key] === '-updated_at')) {
      delete next[key]
    }
  })
  return router.replace({ query: next })
}

function setFilter(key, value) {
  writeQuery({ [key]: value, page: null })
}

function setPage(page) {
  writeQuery({ page })
  if (import.meta.client) window.scrollTo({ top: 0, behavior: 'smooth' })
}

function clearFilters() {
  searchInput.value = ''
  writeQuery({ q: null, format: null, language: null, health: null, check: null, folder: null, page: null })
}

// The box updates on every keystroke; the address bar and the request follow
// a moment later, so a fast typist does not send a request per letter.
const searchInput = ref(filters.value.search)
let searchTimer = null
watch(searchInput, (value) => {
  clearTimeout(searchTimer)
  searchTimer = setTimeout(() => setFilter('q', value.trim() || null), 250)
})
watch(() => filters.value.search, (value) => {
  if (value !== searchInput.value.trim()) searchInput.value = value
})

const isFiltered = computed(() => Boolean(filters.value.search || filters.value.format || filters.value.language || filters.value.health || filters.value.check || filters.value.folder))

const { direction } = useAppDirection()
const breakpoints = useBreakpoints(breakpointsTailwind)
/** A phone's pager drops the neighbouring pages, so it fits beside nothing else. */
const isPhone = breakpoints.smaller('sm')
/** From 1280 the map has the side column beside it. */
const isWide = breakpoints.greaterOrEqual('xl')
/** Under 768 a change's מתווה opens as a sheet over the map. */
const isNarrow = breakpoints.smaller('md')

// --- Data --------------------------------------------------------------------

const {
  query, documents, stats, folders, total, lastPage, perPage,
} = useStudioLibrary(workspaceId, {
  search: () => filters.value.search,
  format: () => filters.value.format,
  language: () => filters.value.language,
  health: () => filters.value.health,
  check: () => filters.value.check,
  folder: () => filters.value.folder,
  sort: () => filters.value.sort,
  page: () => filters.value.page,
})

const { isLoading, isFetching, isError, isPlaceholderData, refetch } = query
const isInitialLoading = computed(() => isLoading.value && !documents.value.length)
const forbidden = computed(() => Number(query.error.value?.status ?? query.error.value?.statusCode) === 403)

const libraryTotal = computed(() => {
  const value = Number(stats.value?.total)
  return Number.isFinite(value) ? value : (isFiltered.value ? null : total.value)
})

const libraryEmpty = computed(() => !isInitialLoading.value && !isError.value && libraryTotal.value === 0 && !isFiltered.value)

const inspectingCount = computed(() => {
  const value = Number(stats.value?.inspecting)
  if (Number.isFinite(value)) return value
  return documents.value.filter(doc => doc.status === 'inspecting').length
})

// A page past the end after a filter narrowed the list lands on the last one.
watch([lastPage, () => query.isSuccess.value, isPlaceholderData], ([last, success, placeholder]) => {
  if (success && !placeholder && filters.value.page > Math.max(1, last)) writeQuery({ page: Math.max(1, last) })
})

const announcement = computed(() => {
  if (isInitialLoading.value) return t('studio.library.loading_announcement')
  if (isError.value) return ''
  if (!total.value) return t('studio.library.results_announcement_none')
  return t('studio.library.results_announcement', { count: total.value }, total.value)
})

function refreshLibrary() {
  invalidate(workspaceId.value, 'documents')
}

// --- Selection -----------------------------------------------------------------

const selectedIds = ref(new Set())
const allMatching = ref(false)
let lastToggledIndex = null

const selectionCount = computed(() => (allMatching.value ? total.value : selectedIds.value.size))

function clearSelection() {
  selectedIds.value = new Set()
  allMatching.value = false
  lastToggledIndex = null
}

// A selection describes a set of documents under one filter; a different
// filter is a different set, so it starts again. A check let go because a
// request took the map (see `ask`) keeps the forms chosen for that request.
let keepSelectionOnce = false
watch(() => [filters.value.search, filters.value.format, filters.value.language, filters.value.health, filters.value.check, filters.value.folder, workspaceId.value].join('|'), () => {
  if (keepSelectionOnce) {
    keepSelectionOnce = false
    return
  }
  clearSelection()
})

function toggleOne(id, index, range) {
  if (allMatching.value) {
    // Leaving "all matching" for an explicit list: keep the page as ticked.
    selectedIds.value = new Set(documents.value.map(doc => doc.id))
    allMatching.value = false
  }

  const next = new Set(selectedIds.value)
  const select = !next.has(id)

  if (range && lastToggledIndex !== null && lastToggledIndex !== index) {
    const [from, to] = [Math.min(lastToggledIndex, index), Math.max(lastToggledIndex, index)]
    documents.value.slice(from, to + 1).forEach((doc) => {
      if (select) next.add(doc.id)
      else next.delete(doc.id)
    })
  } else if (select) {
    next.add(id)
  } else {
    next.delete(id)
  }

  lastToggledIndex = index
  selectedIds.value = next
}

function togglePage() {
  const pageIds = documents.value.map(doc => doc.id)
  const everySelected = allMatching.value || pageIds.every(id => selectedIds.value.has(id))

  if (everySelected) {
    clearSelection()
    return
  }

  selectedIds.value = new Set([...selectedIds.value, ...pageIds])
}

// --- Requests and exports ----------------------------------------------------

const exportOpen = ref(false)
const exportScope = ref({ kind: 'all', count: 0 })

function currentFilter() {
  const { search, format, language, health, check, folder } = filters.value
  return Object.fromEntries(Object.entries({ search, format, language, health, check, folder }).filter(([, value]) => value))
}

function scopeFor(source) {
  // An answer with no forms has nothing to download: null, never the library in its place
  if (source === 'answer') return answerScope(pinnedGroupIds.value, answer.value?.documentIds)
  // What the request was asked about (its forms or filter), else the selection, else the library
  if (source === 'request') return exportScopeFromRequest(activeTurn.value?.scope) ?? scopeFor(selectionCount.value ? 'selection' : 'all')
  if (source === 'selection' && !allMatching.value) {
    return { kind: 'selected', count: selectedIds.value.size, documentIds: [...selectedIds.value] }
  }
  if ((source === 'selection' && allMatching.value) || isFiltered.value) {
    return { kind: 'filtered', count: total.value, filter: currentFilter() }
  }
  return { kind: 'all', count: libraryTotal.value ?? total.value }
}

function openExport(source) {
  const scope = scopeFor(source)
  if (!scope) return
  exportScope.value = scope
  exportOpen.value = true
}

// --- Upload, including drops anywhere on the page ----------------------------

const uploadOpen = ref(false)
const uploadPanel = ref(null)
const pageDragging = ref(false)
let dragDepth = 0

// While files are being sent the panel stays open: unmounting it would drop
// the batches still waiting.
const uploadBusy = computed(() => Boolean(uploadPanel.value?.busy))

function toggleUpload() {
  if (uploadOpen.value && uploadBusy.value) return
  uploadOpen.value = !uploadOpen.value
}

function hasFiles(event) {
  return Array.from(event.dataTransfer?.types ?? []).includes('Files')
}

function onPageDragEnter(event) {
  if (!canWrite.value || !hasFiles(event)) return
  event.preventDefault()
  dragDepth++
  pageDragging.value = true
}

function onPageDragOver(event) {
  if (!hasFiles(event)) return
  event.preventDefault()
}

function onPageDragLeave(event) {
  if (!hasFiles(event)) return
  dragDepth = Math.max(0, dragDepth - 1)
  if (dragDepth === 0) pageDragging.value = false
}

function onPageDrop(event) {
  if (!canWrite.value || !hasFiles(event)) return
  event.preventDefault()
  dragDepth = 0
  pageDragging.value = false
  if (uploadPanel.value?.busy) return

  entriesFromDrop(event.dataTransfer).then((entries) => {
    uploadOpen.value = true
    return nextTick().then(() => uploadPanel.value?.startEntries(entries))
  })
}

// --- The request bar, the answer line and the trail --------------------------

const requestBar = ref(null)
const chat = useStudioChat(workspaceId)
const turns = chat.turns
const chatBusy = chat.busy
const { conversations, unavailable: historyUnavailable } = useStudioChatHistory(workspaceId)
const historyAvailable = computed(() => !historyUnavailable.value && !chat.legacy.value)

const activeTurnId = ref(null)
const activeTurn = computed(() => turns.value.find(turn => turn.id === activeTurnId.value) ?? turns.value[turns.value.length - 1] ?? null)

// A new request becomes the one the answer line shows.
watch(() => turns.value.length, (length, previous) => {
  if (length > (previous ?? 0)) activeTurnId.value = turns.value[length - 1]?.id ?? null
})

/**
 * What the next request is about: the selection, or the whole library. Once
 * the change shown has run on that same selection, it is said in the past.
 */
const requestScope = computed(() => {
  if (!selectionCount.value) return null
  const asked = activeTurn.value?.phase === 'plan' ? (activeTurn.value.scope?.documentIds ?? null) : null
  const same = Boolean(asked) && !allMatching.value && asked.length === selectedIds.value.size && asked.every(id => selectedIds.value.has(String(id)))
  return { count: selectionCount.value, past: same && dockStarted.value }
})
const requestPlaceholder = ref('')

function requestScopeBody() {
  if (!selectionCount.value) return null
  return allMatching.value
    ? scopeFromSelection({ filter: currentFilter(), count: total.value })
    : scopeFromSelection({ documentIds: [...selectedIds.value] })
}

function ask(text, { scope } = {}) {
  leaveLens()
  previewIds.value = null
  onlyMatches.value = false
  putAwayDecidedRun()
  // A change written about an answer's forms is about them, said in words, not selected.
  // One about no forms is never sent: with no scope it would reach the whole library.
  if (scope === undefined && !sendableChangeScope(changeScope.value)) {
    changeScope.value = null
    return
  }
  const about = scope !== undefined ? scope : (changeScope.value ?? requestScopeBody())
  chat.send(text, { scope: about })
  changeScope.value = null
  requestPlaceholder.value = ''
  releaseCheck()
}

/** What the next request is about, while a change is written about an answer's forms. */
const changeScope = ref(null)

function clearChange() {
  changeScope.value = null
  requestPlaceholder.value = ''
  requestBar.value?.prefill(activeTurn.value?.text ?? '')
}

/**
 * "ניקוי": the whole view in one click, back to the calm map. The text, the
 * answer and its light (a past request's lens, a lit saved question, a
 * finished request's colours), the forms chosen by hand and the panel beside
 * the map all go. A change already running goes on: it leaves the map, and one
 * quiet note says where it is, with the way back to it. The conversation stays
 * in "בקשות קודמות" and among the bar's latest questions.
 */
function resetView() {
  const running = runningChange()
  changeScope.value = null
  sheetOpen.value = false
  dockOpen.value = false
  leaveLens()
  if (flips.run.value) flips.dismiss()
  newConversation()
  requestPlaceholder.value = ''
  previewIds.value = null
  pinnedGroupIds.value = null
  if (filters.value.check) setFilter('check', null)
  clearSelection()
  requestBar.value?.clear()
  if (running) announceRunningChange(running)
}

/** The change still running when the view is cleared: what it takes to bring the view back to it. */
function runningChange() {
  const tracked = flips.run.value && !flips.finished.value ? flips.run.value : null
  const docked = dockRun.value && dockPhase.value === 'running' ? dockRun.value : null
  const record = tracked ?? docked
  if (!record?.id) return null
  const ownTurn = docked && docked.id === record.id
  return {
    run: { id: record.id, status: record.status, counts: record.counts ?? null },
    conversationId: ownTurn ? chat.conversationId.value : null,
    turnId: ownTurn ? activeTurn.value?.id ?? null : null,
  }
}

function announceRunningChange(running) {
  alert.success(t('studio.request.reset_running_body'), 8000, {
    title: t('studio.request.reset_running_title'),
    icon: 'i-heroicons-arrow-path',
    color: 'neutral',
    actions: [{ label: t('studio.request.reset_running_back'), color: 'primary', variant: 'soft', onClick: () => returnToChange(running) }],
  })
}

/** «חזרה»: the change's colours back on the map, and its request with its panel, or else its own page. */
function returnToChange({ run, conversationId, turnId }) {
  flips.restore(run)
  if (!conversationId) {
    router.push({ name: 'studio-runs-id', params: { id: run.id } })
    return
  }
  chat.open(conversationId)
    .then(() => {
      activeTurnId.value = turns.value.some(turn => turn.id === turnId) ? turnId : (turns.value[turns.value.length - 1]?.id ?? null)
    })
    .catch(() => {
      router.push({ name: 'studio-runs-id', params: { id: run.id } })
    })
}

/**
 * Esc: the topmost layer only, one at a time. A change being written goes
 * back to its answer; the panel beside the map closes; then the answer (with
 * its light, a past request's lens, a lit saved question) goes, leaving the
 * calm map; then the forms chosen by hand.
 */
function closeTopLayer() {
  if (changeScope.value) {
    clearChange()
    return
  }
  if (dockShown.value) {
    closeDock()
    return
  }
  const key = 'check'
  // A finished request's colours belong to that layer too; one still running keeps turning.
  const finishedRun = Boolean(flips.run.value) && flips.finished.value
  if (activeTurn.value || lensActive.value || filters.value[key] || finishedRun) {
    leaveLens()
    if (finishedRun) flips.dismiss()
    newConversation()
    requestPlaceholder.value = ''
    previewIds.value = null
    pinnedGroupIds.value = null
    if (filters.value[key]) setFilter(key, null)
    requestBar.value?.clear()
    return
  }
  if (selectionCount.value) clearSelection()
  requestBar.value?.clear()
}

/** A question from the bar's menu: this conversation's answer comes back at once; an older one opens. */
function openRecent(item) {
  leaveLens()
  changeScope.value = null
  if (item?.turnId && turns.value.some(turn => turn.id === item.turnId)) {
    activeTurnId.value = item.turnId
    return
  }
  if (item?.conversationId) openConversation(item.conversationId)
  else if (item?.text) ask(item.text)
}

const recentQuestions = computed(() => recentRequests(turns.value, historyAvailable.value ? conversations.value : []))

/** The workspace's own questions to start from, or the generic four. */
const { examples, loading: examplesLoading } = useStudioExamples(workspaceId)

/** Something open on top (a dialog, a popover, a menu) keeps its own Esc. */
function overlayOpen() {
  return [...document.querySelectorAll(PAGE_OVERLAYS)].some(element => element.getClientRects().length > 0)
}

/** Esc anywhere on the page closes its topmost layer, unless something else is using it. */
function onPageKeydown(event) {
  if (event.key !== 'Escape' || event.defaultPrevented || overlayOpen()) return
  const target = event.target instanceof HTMLElement ? event.target : null
  if (target?.closest('input, textarea, select, [contenteditable="true"]') && !target.closest('[data-testid="studio-request-bar"]')) return
  if (!activeTurn.value && !selectionCount.value && !filters.value.check && !changeScope.value && !lensActive.value && !(flips.run.value && flips.finished.value)) return
  event.preventDefault()
  closeTopLayer()
}

/**
 * On the map a new request takes the light: a check lit before it lets go, so
 * the answer lights its own forms rather than the check's. Forms chosen by
 * hand stay chosen; "all matching" meant the check's set, so it does not.
 */
function releaseCheck() {
  if (view.value !== 'map') return
  const key = 'check'
  if (!filters.value[key]) return
  keepSelectionOnce = selectionCount.value > 0 && !allMatching.value
  setFilter(key, null)
}

function focusRequest() {
  requestBar.value?.focus()
}

function newConversation() {
  chat.reset()
  activeTurnId.value = null
  onlyMatches.value = false
}

function openConversation(id) {
  chat.open(id)
    .then(() => {
      activeTurnId.value = turns.value[turns.value.length - 1]?.id ?? null
    })
    .catch((cause) => {
      alert.error(readableServerMessage(cause, { locale: locale.value }) || t('studio.trail.open_error'))
    })
}

const rerunning = ref(false)

function rerun(query, options) {
  if (!activeTurn.value) return
  rerunning.value = true
  chat.rerun(activeTurn.value.id, query, options)
    .catch((cause) => {
      alert.error(readableServerMessage(cause, { locale: locale.value }) || t('studio.answer.rerun_error'))
    })
    .finally(() => {
      rerunning.value = false
    })
}

// --- What lights up -----------------------------------------------------------

/** Ids an option or a wording is hovered for, ahead of the answer itself. */
const previewIds = ref(null)

const answer = computed(() => (activeTurn.value?.phase === 'answered' ? activeTurn.value.message : null))
const answerCount = computed(() => answer.value?.documentIds?.length ?? 0)

/**
 * A statistic of the whole library (how many forms in each folder): nothing
 * stands out on the map, so it stays at rest, and a folder lights when its
 * row is pointed at. There is nothing to change or save in it either.
 */
const answerStatsOnly = computed(() => Boolean(answer.value?.groups?.length) && Number(libraryTotal.value) > 0 && answerCount.value >= Number(libraryTotal.value))

/** A question about what forms say lights the form it read (two for a comparison). */
const readForms = computed(() => (activeTurn.value?.phase === 'document' ? activeTurn.value.message : null))

/** "פירוט": an answer's details, asked for; they close with every new answer. */
const detailsOpen = ref(false)
watch(() => activeTurn.value?.id, () => {
  detailsOpen.value = false
})

/** Beside the map, on demand, its quotes take the column, as a change's מתווה does. */
const quotesDocked = computed(() => isWide.value && Boolean(readForms.value) && detailsOpen.value)

/** An answer by folder lists its folders there too, beside the map they light. */
const groupsDocked = computed(() => isWide.value && Boolean(answer.value?.groups?.length))

/** An answer about wordings lists them there as well, so the map stays whole at a laptop's size. */
const variantsDocked = computed(() => isWide.value && Boolean(answer.value?.variants?.length))
// Crossing 1280 swaps the wordings' column for the chips under the answer: each starts unpressed,
// so the pin and the light they held go too (one truth: what is pressed is what the actions take)
watch(variantsDocked, () => {
  pinnedGroupIds.value = null
  previewIds.value = null
})

/** An answer that offers to import forms as online forms: its forms, lit, and listed beside the map. */
const importAnswer = computed(() => {
  const message = activeTurn.value?.phase === 'unsupported' ? activeTurn.value.message : null
  return (message?.alternatives ?? []).some(alternative => alternative.kind === 'import_form' && alternative.documentIds?.length) ? message : null
})
const importAlternatives = computed(() => (importAnswer.value?.alternatives ?? []).filter(alternative => alternative.kind === 'import_form' && alternative.documentIds?.length))
const importDocked = computed(() => isWide.value && Boolean(importAnswer.value))

const quoteOpen = ref(false)
const openedQuote = ref(null)
const openedQuoteDocument = computed(() => (readForms.value?.documents ?? []).find(doc => doc.id === openedQuote.value?.documentId) ?? null)
let quoteOpener = null

function openQuote(quote, opener) {
  quoteOpener = opener ?? null
  openedQuote.value = quote
  quoteOpen.value = true
}

/** Back to the mark or the quote it was opened from. */
function returnQuoteFocus() {
  if (quoteOpener?.isConnected) quoteOpener.focus()
  quoteOpener = null
}

const litIds = computed(() => {
  if (previewIds.value) return previewIds.value
  if (answer.value) return answerStatsOnly.value ? null : new Set(answer.value.documentIds)
  if (importAnswer.value) return new Set(importAlternatives.value.flatMap(alternative => alternative.documentIds))
  if (readForms.value) return new Set(readForms.value.documentIds)
  // A change keeps its forms lit through its plan and while it runs: the
  // forms it was asked about, or, for the whole library, those it is expected
  // to change; each turns to its grade as it lands. Pointing at one of its
  // changes in the dock narrows the light (previewIds).
  if (activeTurn.value?.phase === 'plan' && dockPhase.value !== 'finished') {
    const asked = activeTurn.value.scope?.documentIds
    if (asked?.length) return new Set(asked.map(String))
    return planReachIds.value
  }
  return null
})

const snippetMap = computed(() => new Map((answer.value?.documents ?? []).map(doc => [doc.id, doc.snippets])))

/** The version printed on the forms an answer names, for the map's card when the index does not carry it. */
const versionLabelMap = computed(() => new Map([...(answer.value?.documents ?? []), ...(readForms.value?.documents ?? [])]
  .filter(doc => doc.versionLabel)
  .map(doc => [doc.id, doc.versionLabel])))
const litLabel = computed(() => t('studio.map.lit'))

const litOnPage = computed(() => (litIds.value ? documents.value.filter(doc => litIds.value.has(doc.id)).length : 0))

/** "רק התואמים": the answer's own list, as far as the answer carries it. */
const onlyMatches = ref(false)
watch(() => activeTurn.value?.id, () => {
  onlyMatches.value = false
})

/**
 * "פתיחה כרשימה": every form the answer found, in its order. The answer
 * carries the first of them in full; the library's index fills in the rest.
 */
const answerRows = computed(() => {
  const carried = new Map((answer.value?.documents ?? []).map(doc => [String(doc.id), doc]))
  return (answer.value?.documentIds ?? []).map((id) => {
    const doc = carried.get(String(id))
    const row = libraryRowsById.value.get(String(id))
    return {
      id: String(id),
      title: doc?.title ?? row?.title ?? '',
      original_filename: null,
      folder: doc?.folder ?? (row?.folder === NO_FOLDER ? null : row?.folder) ?? null,
      form_code: doc?.formCode ?? row?.formCode ?? null,
      format: doc?.format ?? row?.format ?? null,
      thumbnail_url: doc?.thumbnailUrl ?? row?.thumbnailUrl ?? null,
      version_label: doc?.versionLabel ?? row?.versionLabel ?? null,
      language: null,
      health: {},
      updated_at: null,
    }
  }).filter(row => row.title || row.form_code)
})

function toggleAnswerPage() {
  const ids = answerRows.value.map(row => row.id)
  const every = ids.every(id => selectedIds.value.has(id))
  selectedIds.value = every ? new Set([...selectedIds.value].filter(id => !ids.includes(id))) : new Set([...selectedIds.value, ...ids])
  allMatching.value = false
}

/** "בחירת המסמכים האלה": the answer becomes the selection, and the scope of what follows. */
/** A library form's name ("טופס 972"), from the index the map draws. */
const libraryRowsById = computed(() => new Map(index.rows.value.map(row => [row.id, row])))
function libraryLabel(id) {
  const row = libraryRowsById.value.get(String(id))
  return row ? documentLabel(row, t) : ''
}

/** A folder or a wording kept lit in an answer: the answer's actions take its forms. */
const pinnedGroupIds = ref(null)
watch(() => answer.value?.id, () => {
  pinnedGroupIds.value = null
})

/** An empty pin is no pin: nothing it holds could be acted on, and «כל הספרייה» must never stand in for it. */
function setPinned(ids) {
  pinnedGroupIds.value = Array.isArray(ids) && ids.length ? [...ids] : null
}

/** The forms the answer's actions take: the pinned ones, else every form the answer found. */
function answerIds() {
  return answerActionIds(pinnedGroupIds.value, answer.value?.documentIds)
}

function selectAnswer() {
  if (!answer.value) return
  const ids = answerIds()
  if (!ids.length) return
  selectedIds.value = new Set(ids)
  allMatching.value = false
}

/**
 * "שינוי בטפסים האלה…": the next request is about what this answer found,
 * said in words under the bar. Nothing is selected: rings come only from the
 * person's own choice on the map, a folder or the table.
 */
function changeThese() {
  const ids = answerIds()
  // No forms, no change: never a request with no scope, which would be the whole library
  if (!ids.length) return
  changeScope.value = { ...scopeFromAnswer({ ...answer.value, documentIds: ids }), count: ids.length }
  requestPlaceholder.value = t('studio.request.placeholder_change')
  requestBar.value?.prefill('')
}

/** "פתיחה כרשימה": the table, with only the answer's forms; each row opens its form. */
function openAnswerList() {
  if (!answer.value) return
  setView('table')
  onlyMatches.value = true
}

/** "ייצוא רשימה ל-Excel": the answer's forms as a sheet, in the answer's order. */
function exportAnswerList() {
  const turn = activeTurn.value
  const ids = answerIds()
  if (!ids.length || !turn) return
  // An answer worked out again from its edited sentence is no longer its turn's: its forms and reading go instead.
  const body = turn.edited || pinnedGroupIds.value || !turn.turnId
    ? { document_ids: [...ids], query: answer.value.query ?? undefined, title_he: activeTurn.value?.text || undefined }
    : { turn_id: turn.turnId }
  exportingList.value = true
  studioApi.exports.list(workspaceId.value, body)
    .then((response) => {
      if (!response?.url) throw new Error('no list')
      openDownload(response.url, response.filename)
      alert.success(t('studio.answer.export_list_done'))
    })
    .catch((cause) => {
      alert.error(readableServerMessage(cause, { locale: locale.value }) || t('studio.answer.export_list_error'))
    })
    .finally(() => {
      exportingList.value = false
    })
}
const exportingList = ref(false)

// --- Checks -------------------------------------------------------------------

const checks = useStudioChecks(workspaceId)
const pinnedMessages = ref(new Set())

const activeCheckLabel = computed(() => {
  if (!filters.value.check) return null
  return checks.checks.value.find(check => check.id === filters.value.check)?.label ?? null
})

function toggleCheck(key) {
  setFilter('check', filters.value.check === key ? null : key)
  onlyMatches.value = false
}

function removeCheck(id) {
  checks.remove(id)
    .then(() => {
      if (filters.value.check === id) setFilter('check', null)
      alert.success(t('studio.checks.removed'), 4000)
    })
    .catch((cause) => {
      alert.error(readableServerMessage(cause, { locale: locale.value }) || t('studio.checks.remove_error'))
    })
}

/** One pin per reading: an edited reading is a different check. */
function pinKey(turn) {
  return turn ? `${turn.id}:${JSON.stringify(turn.message?.query ?? null)}` : ''
}

function pinAnswer() {
  const message = answer.value
  const body = pinBody(activeTurn.value, { folderLabel: folder => t('studio.sentence.in_folder', { folder }) })
  if (!message || !body) return
  const key = pinKey(activeTurn.value)
  checks.add(body)
    .then(() => {
      // The button says it: "השאלה נשמרה".
      pinnedMessages.value = new Set([...pinnedMessages.value, key])
    })
    .catch((cause) => {
      alert.error(readableServerMessage(cause, { locale: locale.value }) || t('studio.checks.pin_error'))
    })
}

function useAlternative(alternative) {
  if (alternative?.message) {
    ask(alternative.message, { scope: activeTurn.value?.scope ?? null })
    return
  }
  // «הורדה כ-Word לעריכה ידנית»: the forms the request was about
  if (alternative?.kind === 'download_docx') openExport('request')
}

function formatCount(value) {
  return formatNumberLocal(value, locale.value)
}
// --- The map ---------------------------------------------------------------------

const index = useStudioIndex(workspaceId)
const flips = useStudioRunFlips(workspaceId)

/** The run whose colours are on the map, as its record stands (decisions included). */
const flipsRunId = computed(() => flips.run.value?.id ?? null)
const { run: flipsRunRecord } = useStudioRun(workspaceId, flipsRunId)

/**
 * A new request puts away a finished run that waits for nothing (all decided,
 * or undone), as one "ניקוי" would; one with forms still to decide keeps its line.
 */
function putAwayDecidedRun() {
  if (!flips.run.value || !flips.finished.value) return
  const record = flipsRunRecord.value
  if (!record || record.id !== flips.run.value.id) return
  const pending = record.status === 'rolled_back' ? 0 : (Number(record.counts?.awaiting_review) || 0)
  if (!pending) flips.dismiss()
}

// An undone request's forms are back as they were, so the live map is at rest again.
// Its record keeps its colours for the history's replay (`?lens=`).
watch(() => (flipsRunRecord.value?.id === flips.run.value?.id ? flipsRunRecord.value?.status : null), (status) => {
  if (status === 'rolled_back') flips.dismiss()
})

/**
 * The running request's counts as the panel shows them: its colours tallied
 * from the very grades the map paints, so the two never disagree; the rest
 * (how many done, of how many) from the progress poll.
 */
const liveRunCounts = computed(() => {
  const base = { ...(flips.counts.value ?? {}) }
  const tally = { green: 0, yellow: 0, red: 0 }
  for (const grade of flips.grades.value?.values?.() ?? []) {
    if (grade in tally) tally[grade] += 1
  }
  const painted = tally.green + tally.yellow + tally.red
  return { ...base, ...tally, done: Math.max(Number(base.done) || 0, painted + (Number(base.unchanged) || 0)) }
})


/**
 * A past request opened on the map from the history (`?lens=`): every form it
 * reached in the colour it got, an undone one too, until the way back.
 */
const lensRunId = computed(() => (typeof route.query.lens === 'string' && route.query.lens ? route.query.lens : null))
const lensActive = computed(() => Boolean(lensRunId.value))
const lens = useStudioRunLens(workspaceId, lensRunId)
const lensBanner = ref(null)

// Every opening sweeps in, a reopened request too, once its colours are here.
const lensOpenedAt = ref(0)
watch(lensRunId, (id) => {
  if (id) lensOpenedAt.value = Date.now()
}, { immediate: true })
const lensSweepKey = computed(() => (lensActive.value && lens.grades.value ? `${lensRunId.value}:${lensOpenedAt.value}` : null))

// Once on the map, focus goes to the request's name, which is read out; a
// reopened request, already at hand, too.
watch(lensSweepKey, (key) => {
  if (key) nextTick(() => lensBanner.value?.focusTitle?.())
}, { immediate: true })

/** "חזרה למפה": the library as it is now, and the request bar to ask from. */
function exitLens() {
  writeQuery({ lens: null }).then(() => nextTick(() => focusRequest()))
}

/** Asking something, or going back to an answer, leaves a past request. */
function leaveLens() {
  if (lensActive.value) writeQuery({ lens: null })
}

const view = computed(() => (!lensActive.value && route.query.view === 'table' ? 'table' : 'map'))
const viewOptions = computed(() => [
  { value: 'map', label: t('studio.library.view_map'), icon: 'i-heroicons-squares-2x2' },
  { value: 'table', label: t('studio.library.view_table'), icon: 'i-heroicons-table-cells' },
])

/**
 * A change's מתווה docks beside the map while its turn is the one shown and
 * it has not run; closing it brings the checks back until another turn is
 * shown, or the answer line opens it again. Once it runs, the answer line is
 * its one way on, and the checks come back.
 */
const dockRunId = computed(() => turnRunId(activeTurn.value))

/** The request the answer line shows is the one running: its counts live in that line, not in one more row above the map. */
const runInAnswerLine = computed(() => Boolean(flips.run.value) && activeTurn.value?.phase === 'plan' && flips.run.value.id === dockRunId.value)
const dockOpen = ref(false)
// Only another run or turn reopens it; an update to the same turn keeps it closed.
watch([dockRunId, () => activeTurn.value?.id], ([id]) => {
  dockOpen.value = Boolean(id)
}, { immediate: true })

/** The one-panel change flow (runtime config; only an explicit false turns it off). */
const inlineRun = useStudioInlineRun()

const { run: dockRun, phase: dockPhase } = useStudioRun(workspaceId, dockRunId)

/** The forms a whole-library plan expects to change: every form its included changes name, when each names them. */
const planReachIds = computed(() => {
  const rules = (dockRun.value?.plan?.rules ?? []).filter(rule => rule.enabled)
  if (!rules.length || !rules.every(rule => Array.isArray(rule.documentIds))) return null
  return new Set(rules.flatMap(rule => rule.documentIds.map(String)))
})
const dockStarted = computed(() => ['running', 'finished'].includes(dockPhase.value))
// Inline (Drop C) the dock follows its request through the run and its results; else it is the plan alone.
const dockShown = computed(() => dockOpen.value && Boolean(dockRunId.value) && (inlineRun || !dockStarted.value) && !isNarrow.value)

/**
 * Inline, the docked change is the working surface (its plan, preview, run,
 * results): beside the map it takes a wider column. The table keeps its width.
 */
const dockWide = computed(() => inlineRun && dockShown.value && view.value === 'map')

/** The dock is showing this run's progress or results: no other line repeats its counts. */
const dockCarriesRun = computed(() => inlineRun && dockShown.value && dockStarted.value && flips.run.value?.id === dockRunId.value)

/** The request the answer line shows is the one running: its counts live in that line, unless the dock carries them. */
const runInAnswer = computed(() => runInAnswerLine.value && !dockCarriesRun.value)

/**
 * Where a run's line goes: in the answer line when it is the answer's own
 * request, and while a מתווה is docked (the map is then a column narrower and
 * needs every row of its height); otherwise over the map.
 */
const runLineInAnswer = computed(() => runInAnswer.value || (dockShown.value && Boolean(flips.run.value) && !dockCarriesRun.value))

/** On a phone the מתווה is a sheet, opened from the answer line only. */
const sheetOpen = ref(false)
const sheetAvailable = computed(() => isNarrow.value && Boolean(dockRunId.value) && !dockStarted.value)
watch([dockRunId, () => activeTurn.value?.id], () => {
  sheetOpen.value = false
})

const answerLine = ref(null)
const dockPanel = ref(null)
const checksColumn = ref(null)

/** Opened from the answer line: focus goes to the panel, which brings it into view. */
function openDock() {
  if (isNarrow.value) {
    previewIds.value = null
    sheetOpen.value = true
    return
  }
  dockOpen.value = true
  nextTick(() => dockPanel.value?.focusTitle?.())
}

/**
 * Brings the first lit form into the map's own view when the map scrolls
 * within its frame; the page itself never moves.
 */
function revealFirstLit() {
  requestAnimationFrame(() => requestAnimationFrame(() => {
    const frame = mapFrame.value
    const cell = frame?.querySelector('.map-cell.is-lit')
    if (!cell) return
    let pane = cell.parentElement
    while (pane && pane !== frame.parentElement && !(pane.scrollHeight > pane.clientHeight + 1 && /(auto|scroll)/.test(getComputedStyle(pane).overflowY))) pane = pane.parentElement
    if (!pane || pane === frame.parentElement) return
    const cellBox = cell.getBoundingClientRect()
    const paneBox = pane.getBoundingClientRect()
    if (cellBox.top >= paneBox.top && cellBox.bottom <= paneBox.bottom) return
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    pane.scrollTo({ top: pane.scrollTop + cellBox.top - paneBox.top - pane.clientHeight / 3, behavior: reduced ? 'auto' : 'smooth' })
  }))
}

// What a form says lights the form it read; it should be in view when it does.
watch(() => (activeTurn.value?.phase === 'document' ? activeTurn.value.id : null), (id) => {
  if (id) revealFirstLit()
})

/** The sheet gave way to a chosen change: its first lit form comes into view. */
function closeSheet(payload) {
  sheetOpen.value = false
  if (!payload?.lit) return
  // After the map paints the light (it paints on the next frame).
  requestAnimationFrame(() => requestAnimationFrame(() => {
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    mapFrame.value?.querySelector('.map-cell.is-lit')?.scrollIntoView({ block: 'center', behavior: reduced ? 'auto' : 'smooth' })
  }))
}

/** Closed with its ✕: focus goes to the way to open it again, else to the checks. */
function closeDock() {
  dockOpen.value = false
  nextTick(() => {
    if (!answerLine.value?.focusPlan?.()) checksColumn.value?.focusTitle?.()
  })
}

/** Beside the map, the selection heads the side column instead of floating over the map. */
/** On a wide screen, over the map, the selection lives in the request bar's scope line, with its download and clear. */
const selectionInScope = computed(() => view.value === 'map' && isWide.value)

/** The person's own saved questions; the studio keeps no default checks. */
const savedChecks = computed(() => checks.checks.value.filter(check => !check.isDefault && check.removable !== false))

/** The column beside the map is there only for what was asked for. */
const sideShown = computed(() => !libraryEmpty.value && Boolean(
  dockShown.value || quotesDocked.value || variantsDocked.value || groupsDocked.value || importDocked.value || savedChecks.value.length,
))

function setView(value) {
  writeQuery({ view: value === 'table' ? 'table' : null })
}

/** A saved question lit on the map: its forms, from the index's bits. */
const checkLit = computed(() => (filters.value.check ? idsWithCheck(index.rows.value, filters.value.check, index.checkBits.value) : null))

/** On the map a check lights its forms; in the table it narrows the list. */
const mapLit = computed(() => previewIds.value ?? checkLit.value ?? litIds.value)

/** A grade pointed at in the dock's counts: its forms stand out, the rest of the map dims. */
const gradeFocus = ref(null)
// Only while the dock that lit it is there, for the same request
watch(dockShown, (shown) => {
  if (!shown) gradeFocus.value = null
})
watch(dockRunId, () => {
  gradeFocus.value = null
})
const gradeFocusIds = computed(() => {
  if (!gradeFocus.value || lensActive.value) return null
  const ids = [...(flips.grades.value?.entries?.() ?? [])].filter(([, grade]) => grade === gradeFocus.value).map(([id]) => id)
  return ids.length ? new Set(ids) : null
})

const mapLitLabel = computed(() => {
  if (!previewIds.value && checkLit.value) return activeCheckLabel.value ?? litLabel.value
  return litLabel.value
})

/** A folder's name on the map chooses its forms, or lets them go when all of them are chosen already. */
function selectFolder(ids) {
  if (allMatching.value) {
    selectedIds.value = new Set(documents.value.map(doc => doc.id))
    allMatching.value = false
  }
  const all = ids.every(id => selectedIds.value.has(id))
  const next = new Set(selectedIds.value)
  ids.forEach(id => (all ? next.delete(id) : next.add(id)))
  selectedIds.value = next
}

function toggleMapCell(id) {
  if (allMatching.value) {
    selectedIds.value = new Set(documents.value.map(doc => doc.id))
    allMatching.value = false
  }
  const next = new Set(selectedIds.value)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  selectedIds.value = next
}

function selectRange(ids) {
  allMatching.value = false
  selectedIds.value = new Set([...selectedIds.value, ...ids])
}

function openDocument(id) {
  navigateTo({ name: 'studio-documents-id', params: { id } })
}

/** The map fills what is left of the window, so the whole library is in view. */
const mapFrame = ref(null)
const mapHeight = ref(0)

function measureMap() {
  if (!import.meta.client) return
  // Side by side from 1280 (a projector's width); below it the map takes the
  // full width at its natural height, and the page scrolls.
  if (window.innerWidth < 1280 || !mapFrame.value) {
    mapHeight.value = 0
    return
  }
  const top = mapFrame.value.getBoundingClientRect().top + window.scrollY
  mapHeight.value = Math.max(240, Math.floor(window.innerHeight - top - spaceBelow(mapFrame.value)))
}

/**
 * What the layout keeps under an element: each ancestor's bottom padding and
 * border, and anything in flow beneath it (the selection bar's room). Read
 * from the boxes themselves, because a min-height layout pads the document
 * with empty space that is not really below anything.
 */
function spaceBelow(element) {
  let total = 0
  for (let node = element; node.parentElement && node !== document.body; node = node.parentElement) {
    const bottom = node.getBoundingClientRect().bottom
    let reach = bottom
    for (let sibling = node.nextElementSibling; sibling; sibling = sibling.nextElementSibling) {
      const position = getComputedStyle(sibling).position
      if (position === 'fixed' || position === 'absolute') continue
      const rect = sibling.getBoundingClientRect()
      if (rect.height && rect.top >= bottom - 1) reach = Math.max(reach, rect.bottom)
    }
    const style = getComputedStyle(node.parentElement)
    total += reach - bottom + (Number.parseFloat(style.paddingBottom) || 0) + (Number.parseFloat(style.borderBottomWidth) || 0)
  }
  return total
}

/* Whatever grows above the map (an answer, a plan) moves its top. */
const topStack = ref(null)
let topObserver = null

onMounted(() => {
  document.addEventListener('keydown', onPageKeydown)
  window.addEventListener('resize', measureMap, { passive: true })
  if (typeof ResizeObserver !== 'undefined') {
    topObserver = new ResizeObserver(() => measureMap())
    // Watched rather than read once, so a re-rendered stack keeps its observer.
    watch(topStack, (element, previous) => {
      if (previous) topObserver.unobserve(previous)
      if (element) topObserver.observe(element)
    }, { immediate: true })
    // The studio's own line above takes the library's count and tools after mount.
    nextTick(() => {
      const tabLine = document.getElementById('studio-tab-tools')?.parentElement
      if (tabLine) topObserver.observe(tabLine)
    })
  }
  nextTick(measureMap)
})

onBeforeUnmount(() => {
  document.removeEventListener('keydown', onPageKeydown)
  window.removeEventListener('resize', measureMap)
  topObserver?.disconnect()
})

watch(() => [view.value, libraryEmpty.value, turns.value.length, activeTurn.value?.phase, selectionCount.value > 0, Boolean(flips.run.value), lensActive.value], () => nextTick(measureMap))

// A request in the address (`?ask=`) is asked here, about the whole library.
watch(() => [route.query.ask, workspaceId.value, canWrite.value], ([pending, ws, writable]) => {
  if (typeof pending !== 'string' || !pending.trim() || !ws || !writable) return
  writeQuery({ ask: null })
  ask(pending)
}, { immediate: true })

/**
 * «הכנת מתווה מחדש» on a plan the library outgrew: the same request again,
 * about the same forms. Beside the map it is the request's own scope; from
 * the request's page it is handed over in memory with the forms the run named.
 */
function replanTurn({ instruction, scope } = {}) {
  if (!instruction?.trim()) return
  ask(instruction, { scope: scope ?? null })
}

const pendingAsk = useStudioPendingAsk()
watch(() => [pendingAsk.value, workspaceId.value, canWrite.value], ([pending, ws, writable]) => {
  if (!pending?.text?.trim() || !ws || !writable) return
  pendingAsk.value = null
  // Handed over in another workspace (switched since): not this library's request
  if (pending.workspaceId != null && String(pending.workspaceId) !== String(ws)) return
  replanTurn({ instruction: pending.text, scope: pending.scope })
}, { immediate: true })
</script>

<style scoped>
/* The two views, as a quiet pair of words: the pressed one carries a light ground. */
.view-switch {
  display: inline-flex;
  gap: 0.125rem;
}

.view-switch-option {
  display: inline-flex;
  align-items: center;
  gap: 0.375rem;
  border-radius: var(--ui-radius);
  padding: 0.25rem 0.5rem;
  font-size: 0.8125rem;
  font-weight: 500;
  color: var(--color-ink-600);
  transition: background-color 150ms ease-out, color 150ms ease-out, transform 120ms ease-out;
}

.view-switch-option:hover {
  background: var(--color-ink-50);
  color: var(--color-ink-900);
}

.view-switch-option[aria-pressed='true'] {
  background: var(--color-ink-100);
  color: var(--color-ink-900);
}

.view-switch-option:active {
  transform: scale(0.97);
}

.view-switch-option:focus-visible {
  outline: 2px solid var(--color-brand-500);
  outline-offset: 2px;
}

@media (prefers-reduced-motion: reduce) {
  .view-switch-option {
    transition: none;
  }
}
</style>
