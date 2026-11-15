<template>
  <div data-testid="studio-template">
    <StudioNoAccess v-if="forbidden" class="mt-4" />

    <div
      v-else-if="notFound"
      class="mx-auto flex max-w-lg flex-col items-center rounded-2xl border border-ink-200/70 bg-white px-6 py-12 text-center"
      data-testid="studio-template-not-found"
    >
      <UIcon name="i-heroicons-document-magnifying-glass" class="h-10 w-10 text-ink-300" aria-hidden="true" />
      <h1 class="mt-3 text-lg font-semibold text-ink-900">{{ t('studio.templates.not_found') }}</h1>
      <p class="mt-1 text-sm text-ink-600">{{ t('studio.templates.not_found_body') }}</p>
      <UButton class="mt-4" color="neutral" variant="outline" :to="{ name: 'studio-new' }" :label="t('studio.templates.back')" />
    </div>

    <DashboardErrorState
      v-else-if="query.isError.value && !template"
      :title="t('studio.templates.load_error')"
      :loading="query.isFetching.value"
      @retry="query.refetch()"
    />

    <div v-else-if="!template" class="flex flex-col gap-4" aria-busy="true">
      <USkeleton class="h-8 w-1/3 rounded-lg" />
      <USkeleton class="h-4 w-1/4 rounded" />
      <div class="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(19rem,23rem)_minmax(0,1fr)]">
        <USkeleton class="h-80 w-full rounded-2xl" />
        <USkeleton class="aspect-[1/1.2] w-full rounded-2xl" />
      </div>
    </div>

    <template v-else>
      <header class="mb-5 flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        <div class="min-w-0">
          <h1 class="truncate text-2xl font-semibold leading-tight text-ink-900" dir="auto" :title="template.name || undefined">{{ template.name || t('studio.templates.new_title') }}</h1>
          <p class="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-ink-600">
            <span v-if="kindLabelKey(template)">{{ t(`studio.templates.${kindLabelKey(template)}`) }}</span>
            <template v-if="template.isDefault">
              <span v-if="kindLabelKey(template)" class="text-ink-300" aria-hidden="true">·</span>
              <span class="font-medium text-brand-800">{{ t('studio.templates.default_badge') }}</span>
            </template>
          </p>
        </div>
        <UButton
          color="neutral"
          variant="ghost"
          icon="i-heroicons-arrow-small-right"
          :ui="{ leadingIcon: 'ltr:-scale-x-100' }"
          :to="{ name: 'studio-new' }"
          :label="t('studio.templates.back')"
          class="self-start max-md:hidden"
          data-testid="studio-template-back"
        />
      </header>

      <!-- Being read: the page to come, and an honest line about the wait -->
      <div v-if="template.status === 'analyzing'" class="template-layout" data-testid="studio-template-analyzing">
        <aside class="panel">
          <p class="flex items-center gap-2 text-sm font-semibold text-ink-900" role="status">
            <UIcon name="i-heroicons-arrow-path" class="h-4 w-4 shrink-0 text-brand-600 motion-safe:animate-spin" aria-hidden="true" />
            {{ t('studio.templates.analyzing') }}
          </p>
          <p class="text-sm leading-6 text-ink-600">{{ t('studio.templates.analyzing_hint') }}</p>
        </aside>
        <div class="stage">
          <div class="skeleton-page mx-auto aspect-[1/1.414] w-full max-w-[34rem]" aria-hidden="true">
            <span class="bar is-head" />
            <span class="bar is-line" />
            <span v-for="row in 6" :key="row" class="bar" :class="row % 3 === 0 ? 'is-short' : ''" />
            <span class="bar is-foot" />
          </div>
        </div>
      </div>

      <!-- Not read: what went wrong, and another file -->
      <div
        v-else-if="template.status === 'failed'"
        class="mx-auto flex max-w-lg flex-col items-center rounded-2xl border border-ink-200/70 bg-white px-6 py-10 text-center"
        data-testid="studio-template-failed"
      >
        <span class="flex h-12 w-12 items-center justify-center rounded-2xl bg-red-50 text-red-600 ring-1 ring-inset ring-red-100" aria-hidden="true">
          <UIcon name="i-heroicons-document-minus" class="h-6 w-6" />
        </span>
        <h2 class="mt-3 text-lg font-semibold text-ink-900">{{ t('studio.templates.failed_title') }}</h2>
        <p class="mt-1 text-sm leading-6 text-ink-600 text-pretty" dir="auto" data-testid="studio-template-failed-hint">{{ template.error || (template.sourceFormat === 'doc' ? t('studio.templates.failed_doc_hint') : t('studio.templates.failed_body')) }}</p>
        <p v-if="replaceError" class="mt-3 text-sm text-red-700" role="alert">{{ replaceError }}</p>
        <div class="mt-5 flex flex-wrap justify-center gap-2">
          <UButton
            v-if="canWrite && template.kind === 'word'"
            color="primary"
            icon="i-heroicons-arrow-up-tray"
            :loading="replacing"
            :label="t('studio.templates.failed_retry')"
            data-testid="studio-template-replace"
            @click="replaceInput?.click()"
          />
          <UButton color="neutral" variant="outline" :to="{ name: 'studio-new' }" :label="t('studio.templates.back')" />
        </div>
        <input ref="replaceInput" type="file" :accept="WORD_ACCEPT" class="sr-only" tabindex="-1" aria-hidden="true" data-testid="studio-template-replace-input" @change="onReplace">
      </div>

      <!-- A sample form in the template: the last step -->
      <div v-else-if="step === 'test'" class="template-layout" data-testid="studio-template-test">
        <aside class="panel">
          <p v-if="justSaved" class="flex items-center gap-2 rounded-xl bg-emerald-50 px-3 py-2 text-sm font-medium text-emerald-900 ring-1 ring-inset ring-emerald-200" role="status" data-testid="studio-template-saved">
            <UIcon name="i-heroicons-check-circle" class="h-5 w-5 shrink-0 text-emerald-600" aria-hidden="true" />
            {{ t('studio.templates.saved') }}
          </p>
          <div>
            <h2 class="text-base font-semibold text-ink-900">{{ t('studio.templates.test_title') }}</h2>
            <p class="mt-1 text-sm leading-6 text-ink-600">{{ t('studio.templates.test_body') }}</p>
          </div>
          <UButton
            color="primary"
            size="lg"
            block
            icon="i-heroicons-sparkles"
            :to="{ name: 'studio-new', query: { template: template.id } }"
            :label="t('studio.templates.use')"
            data-testid="studio-template-use"
          />
          <UButton
            v-if="editable && canWrite"
            color="neutral"
            variant="ghost"
            block
            icon="i-heroicons-pencil-square"
            :label="t('studio.templates.edit')"
            data-testid="studio-template-edit"
            @click="goEdit"
          />
        </aside>
        <div class="stage">
          <div v-if="testLoading" class="mx-auto flex w-full max-w-[34rem] flex-col gap-3" data-testid="studio-template-test-loading">
            <p class="flex items-center gap-2 text-sm font-medium text-ink-700" role="status">
              <UIcon name="i-heroicons-arrow-path" class="h-4 w-4 shrink-0 text-brand-600 motion-safe:animate-spin" aria-hidden="true" />
              {{ t('studio.templates.test_loading') }}
            </p>
            <div class="skeleton-page aspect-[1/1.414] w-full" aria-hidden="true">
              <span class="bar is-head" />
              <span class="bar is-line" />
              <span v-for="row in 6" :key="row" class="bar" :class="row % 3 === 0 ? 'is-short' : ''" />
              <span class="bar is-foot" />
            </div>
          </div>
          <!-- A whole form with no place marked yet: the step to take, with its way, not a failure -->
          <div v-else-if="testRegionNeeded" class="mx-auto flex max-w-[34rem] flex-col items-start gap-3 rounded-xl bg-brand-50 px-4 py-3 text-sm leading-6 text-ink-800 ring-1 ring-inset ring-brand-100" role="status" data-testid="studio-template-test-region-needed">
            <p class="text-pretty">{{ testRegionNeeded }}</p>
            <UButton v-if="canWrite" color="primary" size="sm" icon="i-heroicons-cursor-arrow-rays" :label="t('studio.templates.correct.mark')" data-testid="studio-template-test-mark" @click="markFromTest" />
          </div>
          <div v-else-if="testError" class="mx-auto flex max-w-[34rem] flex-col items-start gap-3 rounded-xl bg-amber-50 px-4 py-3 text-sm leading-6 text-amber-900 ring-1 ring-inset ring-amber-200" role="status" data-testid="studio-template-test-error">
            <p class="flex items-start gap-2">
              <UIcon name="i-heroicons-exclamation-triangle" class="mt-1 h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
              {{ typeof testError === 'string' ? testError : t('studio.templates.test_error') }}
            </p>
            <UButton v-if="testError === true" color="neutral" variant="outline" size="sm" icon="i-heroicons-arrow-path" :label="t('studio.templates.test_retry')" @click="runTest" />
          </div>
          <!-- The sample, with where our content landed framed when the engine says where (its body part) -->
          <TemplatePageStage
            v-else
            :pages="testPages"
            :parts="[]"
            :region="testContent"
            :show-parts="Boolean(testContent)"
            :selectable="false"
            :region-label="t('studio.templates.test_content_label')"
            :alt="t('studio.templates.test_alt')"
            data-testid="studio-template-test-pages"
          />
        </div>
      </div>

      <!-- The quick builder, filled in -->
      <TemplateQuickBuilder
        v-else-if="builderFields"
        :key="template.id"
        :workspace-id="workspaceId"
        :initial-fields="builderFields"
        :initial-name="template.name"
        :saving="saving"
        :save-error="saveError"
        @save="saveQuick"
      />

      <!-- A Word template: where the form goes, what we found, and every block corrected on the page itself -->
      <div v-else class="template-layout is-edit" data-testid="studio-template-edit-view">
        <aside class="panel max-xl:order-2 xl:col-start-1 xl:row-start-1">
          <!-- A whole form, not a letterhead: said once, with the way on -->
          <p v-if="isFullForm" class="lead-line" data-testid="studio-template-full-form">
            <UIcon name="i-heroicons-document-text" class="mt-0.5 h-4 w-4 shrink-0 text-brand-600" aria-hidden="true" />
            <span>{{ fullFormLead }}</span>
          </p>

          <!-- Where the form goes: one state, one way on -->
          <section class="area-card" aria-labelledby="studio-template-area-title" data-testid="studio-template-area-card">
            <h2 id="studio-template-area-title" class="text-sm font-semibold text-ink-900">{{ t('studio.templates.correct.area_title') }}</h2>
            <!-- Marking, a first area or another over the one there: what to do, and the way out -->
            <template v-if="!areaSet || marking">
              <p class="mt-1.5 text-sm leading-6 text-ink-700 text-pretty" data-testid="studio-template-marking-hint">{{ marking ? t('studio.templates.correct.marking_hint') : t(ownBands(template.parts).footer ? 'studio.templates.correct.area_none' : 'studio.templates.correct.area_none_end') }}</p>
              <div class="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
                <UButton
                  v-if="canWrite"
                  :color="marking ? 'neutral' : 'primary'"
                  :variant="marking ? 'outline' : 'solid'"
                  :icon="marking ? 'i-heroicons-x-mark' : 'i-heroicons-cursor-arrow-rays'"
                  :label="marking ? t('studio.templates.correct.marking_cancel') : t('studio.templates.correct.mark')"
                  class="press max-sm:min-h-11"
                  data-testid="studio-template-mark"
                  @click="marking ? stopMarking() : startMarking()"
                />
                <UButton
                  v-if="canWrite && bodyBox && !marking"
                  color="primary"
                  variant="link"
                  class="px-0 max-sm:min-h-11"
                  :label="useBodyLabel"
                  data-testid="studio-template-use-body"
                  @click="useBody"
                />
              </div>
            </template>
            <template v-else>
              <p class="mt-1.5 text-sm leading-6 text-ink-700 text-pretty" data-testid="studio-template-area-state">{{ areaStateText }}</p>
              <!-- The declaration and signatures the frame reaches over are kept: after the form, as in the file -->
              <p v-if="keptAfter" class="mt-1 text-sm leading-6 text-ink-700 text-pretty" data-testid="studio-template-area-then-kept">{{ t(`studio.templates.correct.area_then_kept.${keptAfter}`) }}</p>
              <!-- The area over the file's own header or footer: said here, with the one fix -->
              <div v-for="edge in frameOverlaps" :key="edge.kind" class="area-overlap" role="status" :data-testid="`studio-template-area-on-${edge.kind}`">
                <p class="flex items-start gap-2">
                  <UIcon name="i-heroicons-exclamation-circle" class="mt-0.5 h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
                  <span class="min-w-0 flex-1 text-pretty">{{ t(`studio.templates.correct.area_on_${edge.kind}`) }}</span>
                </p>
                <UButton
                  v-if="canWrite"
                  color="neutral"
                  variant="outline"
                  size="xs"
                  class="ms-6 self-start max-sm:min-h-11"
                  :label="t(`studio.templates.correct.area_off_${edge.kind}`)"
                  :data-testid="`studio-template-area-off-${edge.kind}`"
                  @click="moveEdgeOff(edge)"
                />
              </div>
              <!-- What the reading says of the area as saved (a list it splits), with its way on -->
              <div v-for="warning in areaWarnings" :key="warning.code" class="area-overlap" role="status" :data-testid="`studio-template-area-warning-${warning.code}`">
                <p class="flex items-start gap-2">
                  <UIcon name="i-heroicons-exclamation-circle" class="mt-0.5 h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
                  <span class="min-w-0 flex-1 text-pretty" dir="auto">{{ warning.text }}</span>
                </p>
                <UButton v-if="canWrite" color="neutral" variant="outline" size="xs" class="ms-6 self-start max-sm:min-h-11" :label="t('studio.templates.correct.mark_again')" @click="startMarking" />
              </div>
              <!-- A whole form's body left outside the frame prints in every form: said, with the one fix -->
              <div v-if="bodyOutside" class="area-overlap" role="status" data-testid="studio-template-area-leaves-body">
                <p class="flex items-start gap-2">
                  <UIcon name="i-heroicons-exclamation-circle" class="mt-0.5 h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
                  <span class="min-w-0 flex-1 text-pretty">{{ t('studio.templates.correct.area_leaves_body', { count: bodyOutside }, bodyOutside) }}</span>
                </p>
                <UButton v-if="canWrite && bodyBox" color="neutral" variant="outline" size="xs" class="ms-6 self-start max-sm:min-h-11" :label="useBodyLabel" data-testid="studio-template-area-use-body" @click="useBody" />
              </div>
              <p v-if="canWrite && areaShape === 'box'" class="mt-1 text-xs leading-5 text-ink-600">{{ t('studio.templates.correct.area_drag') }}</p>
              <div v-if="canWrite" class="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1">
                <UButton color="neutral" variant="link" size="sm" class="px-0 max-sm:min-h-11" :label="t('studio.templates.correct.mark_again')" data-testid="studio-template-mark-again" @click="startMarking" />
                <UButton
                  v-if="canReset"
                  color="neutral"
                  variant="link"
                  size="sm"
                  class="px-0 max-sm:min-h-11"
                  :label="firstSuggestion ? t('studio.templates.region_reset') : t('studio.templates.correct.area_clear')"
                  data-testid="studio-template-region-reset"
                  @click="resetRegion"
                />
              </div>
            </template>
            <p class="sr-only" role="status">{{ moveAnnouncement }}</p>
          </section>

          <!-- A new form in it, kept up to date with every correction -->
          <section v-if="areaSet" class="sample-card" aria-labelledby="studio-template-sample-title" data-testid="studio-template-sample">
            <div class="flex items-baseline justify-between gap-2">
              <h2 id="studio-template-sample-title" class="text-sm font-semibold text-ink-900">{{ t('studio.templates.correct.sample_title') }}</h2>
              <span v-if="sampleState === 'saving' || sampleState === 'loading'" class="text-xs text-ink-600" role="status">{{ t('studio.templates.correct.sample_updating') }}</span>
              <span v-else-if="sampleState === 'error'" class="text-xs text-amber-800" role="status">{{ t('studio.templates.correct.sample_error') }}</span>
            </div>
            <button
              v-if="samplePages.length"
              type="button"
              class="sample-thumb"
              :class="{ 'is-stale': sampleState === 'saving' || sampleState === 'loading' }"
              :aria-label="t('studio.templates.correct.sample_open')"
              data-testid="studio-template-sample-open"
              @click="sampleOpen = true"
            >
              <img :src="samplePages[0].url" alt="" class="block h-auto w-full" decoding="async">
            </button>
            <p v-else-if="sampleState !== 'error'" class="mt-2 text-xs text-ink-600">{{ t('studio.templates.correct.sample_soon') }}</p>
          </section>
          <!-- Anything the reading noticed, each with its one next step -->
          <ul v-if="shownWarnings.length" class="flex flex-col gap-2" data-testid="studio-template-warnings">
            <li v-for="warning in shownWarnings" :key="`${warning.code}-${warning.partId ?? ''}`" class="warning-row" :data-code="warning.code">
              <UIcon
                :name="warning.level === 'info' ? 'i-heroicons-information-circle' : 'i-heroicons-exclamation-circle'"
                class="mt-0.5 h-4 w-4 shrink-0"
                :class="warning.level === 'info' ? 'text-ink-500' : 'text-amber-600'"
                aria-hidden="true"
              />
              <span class="min-w-0 flex-1 text-pretty" :class="{ 'text-ink-600': warning.level === 'info' }" dir="auto">{{ warning.text }}</span>
              <UButton
                v-if="canWrite && warning.action === 'pick_part' && warning.partId"
                color="neutral"
                variant="outline"
                size="xs"
                class="shrink-0 max-sm:min-h-11"
                :label="t('studio.templates.correct.show_part')"
                data-testid="studio-template-warning-action"
                @click="showPart(warning.partId)"
              />
              <UButton
                v-else-if="canWrite && warning.action === 'mark_region'"
                color="neutral"
                variant="outline"
                size="xs"
                class="shrink-0 max-sm:min-h-11"
                :label="t('studio.templates.correct.mark')"
                data-testid="studio-template-warning-action"
                @click="startMarking"
              />
            </li>
          </ul>

          <!-- What we found: each kind lights its blocks; a click on a block on the page says what it is -->
          <section v-if="partKinds.length" :class="{ 'max-md:hidden': !template.notes.length }" aria-labelledby="studio-template-parts-title">
            <h2 id="studio-template-parts-title" class="text-sm font-semibold text-ink-900">{{ t('studio.templates.parts_title') }}</h2>
            <ul class="mt-2 flex flex-wrap gap-1.5 max-md:hidden" data-testid="studio-template-parts">
              <li v-for="kind in partKinds" :key="kind.kind">
                <button
                  type="button"
                  class="legend-chip"
                  :class="{ 'is-lit': highlight === kind.kind }"
                  :aria-pressed="pinnedKind === kind.kind"
                  :data-testid="`studio-template-legend-${kind.kind}`"
                  @pointerenter="lightKind(kind.kind)"
                  @pointerleave="unlightKind"
                  @focus="lightKind(kind.kind)"
                  @blur="unlightKind"
                  @click="pinKind(kind.kind)"
                >
                  {{ t(`studio.templates.part_kinds.${kind.kind}`) }}
                  <span v-if="kind.count > 1" class="tabular-nums text-ink-500">{{ kind.count }}</span>
                </button>
              </li>
            </ul>
            <p v-if="canWrite" class="mt-2 text-xs leading-5 text-ink-600 max-md:hidden">{{ t('studio.templates.correct.click_hint') }}</p>
            <p v-if="hasOwnFrame && !isFullForm" class="mt-1 text-xs leading-5 text-ink-600" data-testid="studio-template-frame-kept">{{ t(frameKeptKey) }}</p>
            <ul v-if="template.notes.length" class="mt-3 flex flex-col gap-1.5" data-testid="studio-template-notes">
              <li v-for="note in template.notes" :key="note" class="flex items-start gap-1.5 text-sm leading-6 text-ink-700 text-pretty" dir="auto">
                <UIcon name="i-heroicons-information-circle" class="mt-1 h-4 w-4 shrink-0 text-ink-500" aria-hidden="true" />
                {{ note }}
              </li>
            </ul>
          </section>

          <p v-if="correctError" class="flex items-start gap-2 text-sm leading-6 text-red-700" role="alert" data-testid="studio-template-correct-error">
            <UIcon name="i-heroicons-exclamation-triangle" class="mt-1 h-4 w-4 shrink-0" aria-hidden="true" />
            <span class="min-w-0 flex-1">{{ correctError }}</span>
            <UButton color="neutral" variant="link" size="xs" class="px-0" :label="t('studio.templates.correct.retry')" @click="saveCorrections" />
          </p>
        </aside>

        <div class="stage relative max-xl:order-first xl:col-start-2 xl:row-span-2 xl:row-start-1">
          <!-- The page read at the projector's distance -->
          <UButton
            color="neutral"
            variant="ghost"
            size="xs"
            icon="i-heroicons-arrows-pointing-out"
            class="absolute top-2 end-2 z-10 max-md:hidden"
            :label="t('studio.templates.enlarge')"
            data-testid="studio-template-enlarge"
            @click="enlarged = true"
          />
          <!-- On a phone the page takes the full width, and its parts are named here, above it -->
          <ul v-if="partKinds.length" class="mb-4 flex flex-wrap justify-center gap-1.5 md:hidden" :aria-label="t('studio.templates.parts_title')" data-testid="studio-template-parts-phone">
            <li v-for="kind in partKinds" :key="kind.kind">
              <button
                type="button"
                class="legend-chip"
                :class="{ 'is-lit': highlight === kind.kind }"
                :aria-pressed="pinnedKind === kind.kind"
                @focus="lightKind(kind.kind)"
                @blur="unlightKind"
                @click="pinKind(kind.kind)"
              >
                {{ t(`studio.templates.part_kinds.${kind.kind}`) }}
                <span v-if="kind.count > 1" class="tabular-nums text-ink-500">{{ kind.count }}</span>
              </button>
            </li>
          </ul>
          <TemplatePageStage
            :trailing-kept="!isFullForm"
            :pages="stagePages"
            :parts="effectiveParts"
            :region="region"
            :current-part="currentPart"
            :highlight="highlight"
            :selectable="canWrite && !saving"
            correctable
            zoomable
            fit-offset="11rem"
            :region-label="t('studio.templates.correct.area_label')"
            :frame-roles="template.partKindsApplied"
            :marking="marking"
            :covered="coveredParts"
            :open-part="openPart"
            :alt="t('studio.templates.page_alt', { name: template.name })"
            @highlight="kind => (highlight = kind ?? pinnedKind)"
            @role="setRole"
            @place="placeAt"
            @area="moveArea"
            @area-step="stepArea"
            @draw="draw"
            @open-part="id => (openPart = id)"
          />
        </div>

        <!-- The name and the save: on a phone a footer that stays in view, beside the page the panel's last card -->
        <form class="template-save-footer sticky bottom-0 z-20 flex flex-col gap-3 border-t border-ink-100 bg-white/95 px-4 py-4 backdrop-blur max-xl:order-1 xl:static xl:col-start-1 xl:row-start-2 xl:self-start xl:rounded-xl xl:border xl:border-ink-200 xl:bg-white xl:p-5 xl:shadow-xs xl:backdrop-blur-none" novalidate @submit.prevent="saveWord">
          <!-- Below 1280 the area card comes after the page: with no area yet, the footer carries its step, as the card says it -->
          <div v-if="canWrite && !areaSet" class="save-step flex flex-col gap-2 xl:hidden" data-testid="studio-template-footer-step">
            <p class="text-sm leading-6 text-ink-700 text-pretty">{{ marking ? t('studio.templates.correct.marking_hint') : t(ownBands(template.parts).footer ? 'studio.templates.correct.area_none' : 'studio.templates.correct.area_none_end') }}</p>
            <UButton
              type="button"
              :color="marking ? 'neutral' : 'primary'"
              :variant="marking ? 'outline' : 'solid'"
              size="lg"
              block
              :icon="marking ? 'i-heroicons-x-mark' : 'i-heroicons-cursor-arrow-rays'"
              :label="marking ? t('studio.templates.correct.marking_cancel') : t('studio.templates.correct.mark')"
              data-testid="studio-template-footer-mark"
              @click="marking ? stopMarking() : startMarking()"
            />
          </div>
          <UFormField :label="t('studio.templates.name_label')" name="name_he" :error="nameError || undefined" required>
            <UInput ref="nameInput" v-model="name" :placeholder="t('studio.templates.name_placeholder')" :dir="fieldDir(name)" class="w-full" :maxlength="120" :disabled="!canWrite" data-testid="studio-template-name" />
          </UFormField>
          <UButton
            v-if="canWrite"
            type="submit"
            :color="areaSet ? 'primary' : 'neutral'"
            :variant="areaSet ? 'solid' : 'outline'"
            size="lg"
            block
            icon="i-heroicons-check"
            :loading="saving"
            :label="saving ? t('studio.templates.saving') : t('studio.templates.save')"
            data-testid="studio-template-save"
          />
          <p v-if="saveError" class="flex items-start gap-2 text-sm leading-6 text-red-700" role="alert" data-testid="studio-template-save-error">
            <UIcon name="i-heroicons-exclamation-triangle" class="mt-1 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{{ saveError }}</span>
          </p>
        </form>

        <UModal
          v-model:open="enlarged"
          :title="template.name"
          :content="{ dir: direction }"
          :ui="{ content: 'sm:max-w-6xl', title: 'text-lg font-semibold text-ink-900', body: 'bg-ink-50/80' }"
          @after:leave="returnFocusEnlarged"
        >
          <template #body>
            <!-- Enlarged, the same page corrected the same way: at the projector's distance -->
            <TemplatePageStage
              :trailing-kept="!isFullForm"
              large
              fit-offset="9rem"
              :pages="stagePages"
              :parts="effectiveParts"
              :region="region"
              :current-part="currentPart"
              :highlight="highlight"
              :selectable="canWrite && !saving"
              correctable
              :region-label="t('studio.templates.correct.area_label')"
              :frame-roles="template.partKindsApplied"
              :marking="marking"
              :covered="coveredParts"
              :open-part="openPart"
              :alt="t('studio.templates.page_alt', { name: template.name })"
              @highlight="kind => (highlight = kind ?? pinnedKind)"
              @role="setRole"
              @place="placeAt"
              @area="moveArea"
              @area-step="stepArea"
              @draw="draw"
              @open-part="id => (openPart = id)"
            />
          </template>
        </UModal>

        <!-- The sample form, large -->
        <UModal
          v-model:open="sampleOpen"
          :title="t('studio.templates.correct.sample_title')"
          :content="{ dir: direction }"
          :ui="{ content: 'sm:max-w-4xl', title: 'text-lg font-semibold text-ink-900', body: 'bg-ink-50/80' }"
          @after:leave="returnFocusSampleOpen"
        >
          <template #body>
            <!-- Focusable, so the keyboard can scroll the page it holds -->
            <div tabindex="0" class="rounded-lg focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand-500" :aria-label="t('studio.templates.correct.sample_title')">
              <TemplatePageStage large fit-offset="9rem" :pages="samplePages" :show-parts="false" :alt="t('studio.templates.correct.sample_title')" />
            </div>
          </template>
        </UModal>
      </div>
    </template>
  </div>
</template>

<script setup>
/**
 * One template: read from its Word file (an honest wait, or what went
 * wrong), then the parts we found on its pages and the region the content
 * goes into, its name, and a sample form in it. A builder template opens in
 * the builder; any template ends on the sample form, with the way to a new
 * form in it.
 */
import { useStudioSaveBarClear } from '~/composables/studio/useStudioSaveBarClear'
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useQueryClient } from '@tanstack/vue-query'
import DashboardErrorState from '~/components/dashboard/states/DashboardErrorState.vue'
import StudioNoAccess from '~/components/studio/StudioNoAccess.vue'
import TemplatePageStage from '~/components/studio/templates/TemplatePageStage.vue'
import TemplateQuickBuilder from '~/components/studio/templates/TemplateQuickBuilder.vue'
import { studioApi } from '~/api/studio'
import { useStudioGate } from '~/composables/studio/useStudioGate'
import { useStudioTemplate } from '~/composables/studio/useStudioTemplates'
import { aboveBody, BODY_KINDS, bodyArea, bodyChoiceIgnores, bodyWords, clampArea, correctionParts, honestArea, keptAfterKey, keptByPerson, keptInArea, kindLabelKey, legendKinds, ownBands, pageHasFooter, partGroups, partsCovered, quickFields, regionForPart, regionNeeded, regionShape, roleMembers, sameRegion, sampleFrame, steppedTop, usableSuggestion, WORD_ACCEPT, wordFileProblem } from '~/lib/studio/templates'
import { readableServerMessage } from '~/lib/server-message'
import { whileStarting } from '~/lib/studio/power'
import { fieldDir } from '~/lib/studio/format'
import { useReturnFocus } from '~/composables/studio/useReturnFocus'

definePageMeta({
  middleware: ['auth'],
  layout: 'dashboard',
})

const { t, locale } = useI18n()
const { direction } = useAppDirection()
/** The page enlarged, for reading it on a projector. */
const enlarged = ref(false)
const returnFocusEnlarged = useReturnFocus(() => enlarged.value)
const route = useRoute()
const router = useRouter()
const queryClient = useQueryClient()
const { workspaceId, canWrite } = useStudioGate()
const templateId = computed(() => String(route.params.id ?? ''))

const { query, template } = useStudioTemplate(workspaceId, templateId)

const errorStatus = computed(() => Number(query.error.value?.status ?? query.error.value?.statusCode ?? 0))
const forbidden = ref(false)
watch(errorStatus, (status) => {
  if (status === 403) forbidden.value = true
})
const notFound = computed(() => errorStatus.value === 404 && !template.value)

useChildBreadcrumbs(() => [
  { label: t('studio.generate.title'), to: { name: 'studio-new' } },
  { label: template.value?.name || t('studio.templates.new_title') },
])
useOpnSeoMeta({ title: () => `${template.value?.name || t('studio.templates.new_title')} · ${t('studio.title')}` })
useStudioSaveBarClear()

function isForbidden(cause) {
  return Number(cause?.status ?? cause?.statusCode ?? 0) === 403
}

function refreshAll() {
  return queryClient.invalidateQueries({ queryKey: ['studio', workspaceId.value, 'templates'] })
}

const builderFields = computed(() => quickFields(template.value))
/** A Word template has parts to place the content among; a builder template has its fields. */
const editable = computed(() => template.value?.kind === 'word' || Boolean(builderFields.value))

// --- Which step: the template itself, or a sample form in it ------------------------

const step = computed(() => {
  if (route.query.step === 'test') return 'test'
  return editable.value ? 'edit' : 'test'
})
const justSaved = computed(() => route.query.saved === '1')

function goEdit() {
  router.replace({ query: {} })
}

function goTest() {
  router.replace({ query: { step: 'test', saved: '1' } })
}

// --- The pages, the parts and the region --------------------------------------------

const stagePages = computed(() => {
  const pages = template.value?.pages ?? []
  if (pages.length) return pages
  return template.value?.thumbnailUrl ? [{ page: 1, url: template.value.thumbnailUrl, width: null, height: null }] : []
})

/** The kinds found, as runs of blocks (as the page names them); the marker the content replaces is the content's. */
const partKinds = computed(() => {
  const counts = new Map()
  for (const page of stagePages.value) {
    for (const group of partGroups(effectiveParts.value, page.page, region.value)) counts.set(group.kind, (counts.get(group.kind) ?? 0) + 1)
  }
  return legendKinds(counts)
})

/**
 * Where the content goes, as chosen here: null, as saved (or suggested);
 * `{ part }`, a part of the body picked; `{ drawn }`, a region drawn on a
 * page that has no parts read; 'suggested', back to the suggestion (or, with
 * none, to the body of the page).
 */
const selection = ref(null)

const chosenRegion = computed(() => {
  const tpl = template.value
  if (!tpl) return null
  // A suggestion is shown only as an area worth writing in: never a line, never a strip at the page's foot,
  // and never on a whole form, whose way on is marking the area (a blank page after it is not where its body goes)
  const suggested = tpl.layout === 'full_form' ? null : usableSuggestion(tpl.suggestedRegion)
  if (selection.value === 'suggested') return suggested
  if (selection.value?.part) return regionForPart(selection.value.part, tpl.suggestedRegion)
  if (selection.value?.drawn) return selection.value.drawn
  // Saved as a part: just before that block, or in place of the marker.
  const saved = tpl.contentRegion
  const savedPart = saved?.partId ? tpl.parts.find(part => part.id === saved.partId) : null
  if (savedPart) return regionForPart(savedPart, tpl.suggestedRegion)
  return saved ?? suggested
})

/**
 * The area as the engine keeps it: a frame runs from where the form starts
 * on to the footer, whatever height was saved or suggested (a line before a
 * block, and a new page after the file's own, stay as they are).
 */
const region = computed(() => honestRegion(chosenRegion.value))


/** The part the content is at, when it was chosen as one. */
const currentPart = computed(() => {
  if (selection.value?.part) return selection.value.part.id
  if (selection.value) return null
  return template.value?.contentRegion?.partId ?? null
})

/** A kind of part lit on the page and in the legend at once. */
const highlight = ref(null)

/** A kind kept lit by a click on its name in the legend (a second click lets it go). */
const pinnedKind = ref(null)

function lightKind(kind) {
  highlight.value = kind
}

function unlightKind() {
  highlight.value = pinnedKind.value
}

function pinKind(kind) {
  pinnedKind.value = pinnedKind.value === kind ? null : kind
  highlight.value = pinnedKind.value ?? kind
}

/** A box area as the engine keeps it (a line before a block, or a new page, as it is). */
function honestRegion(area) {
  if (!area?.box || area.newPage || regionShape(area) !== 'box' || !stagePages.value.some(page => page.page === area.page)) return area
  return { ...area, box: clampArea(honestArea(effectiveParts.value, area.page, area.box)) }
}

/** «חזרה לאזור שהצענו» only when it moves the frame: the suggestion compared as it is drawn, snapped. */
const canReset = computed(() => {
  if (!region.value) return false
  return firstSuggestion.value ? !sameRegion(region.value, honestRegion(firstSuggestion.value)) : true
})

const moveAnnouncement = ref('')

function resetRegion() {
  // Back to the area suggested when the page opened (snapped, as it is drawn and kept), or no area at all
  if (firstSuggestion.value) setArea(firstSuggestion.value.page, { ...firstSuggestion.value.box })
  else {
    selection.value = 'suggested'
    scheduleSave()
  }
  moveAnnouncement.value = firstSuggestion.value ? t('studio.templates.region_moved_back') : t('studio.templates.correct.area_cleared')
}

// --- Correcting the reading on the page (R4) ----------------------------------------

/** A whole form, not a letterhead: its body is replaced, and nothing is suggested for it. */
const isFullForm = computed(() => template.value?.layout === 'full_form')

const areaSet = computed(() => Boolean(region.value))
const areaShape = computed(() => regionShape(region.value))

/** What a person said a block is, here, until it is saved. */
const roleOverrides = reactive(new Map())
/** Blocks left out because the area wrote over them (put back when it moves off them). */
const autoIgnored = reactive(new Set())
/** Blocks put back as text because the area moved off them: not a person's choice to keep them. */
const autoRestored = reactive(new Set())

const effectiveParts = computed(() => (template.value?.parts ?? []).map((part) => {
  const kind = roleOverrides.get(part.id)
  return kind && kind !== part.kind ? { ...part, kind, kindSource: kind === part.engineKind ? 'engine' : 'person' } : part
}))

/** What a whole form keeps and where its body lies, in words: its bands, its logo and details, its declaration and signatures. */
const words = computed(() => bodyWords(effectiveParts.value))

/** A whole form's lead: what every new form keeps of it, listed, and what the new form takes the place of. */
const fullFormLead = computed(() => {
  const items = words.value.kept.map(key => t(`studio.templates.correct.kept.${key}`))
  if (!items.length) return t('studio.templates.correct.full_form_none')
  const [a, b, c] = items
  const kept = items.length === 1 ? a : t(`studio.templates.correct.kept.list_${items.length}`, { a, b, c })
  return t(`studio.templates.correct.full_form_kept_${words.value.rest}`, { kept })
})

/** «כל הגוף שבין הכותרות», named by what bounds the body (the API's 422 names it the same way). */
const useBodyLabel = computed(() => t(`studio.templates.correct.${words.value.useBody}`))

/**
 * Blocks the reading itself doubts (a footer's table read into the body, a
 * header line left outside it): never written over by the area unasked, and
 * the body's edges stop at them, until the person says what they are.
 */
const SUSPECT_ROLES = { footer_inside_body: 'footer', header_outside: 'header' }
const suspectRoles = computed(() => new Map((template.value?.warnings ?? [])
  .filter(warning => SUSPECT_ROLES[warning.code] && warning.partId && !roleOverrides.has(warning.partId))
  .map(warning => [warning.partId, SUSPECT_ROLES[warning.code]])))

/** The blocks the area writes over: the body's, never the marker it fills, a block the person kept by name, or a doubted one. */
const coveredParts = computed(() => partsCovered(effectiveParts.value, region.value, { trailing: !isFullForm.value })
  .filter(part => part.kind !== 'placeholder' && !suspectRoles.value.has(part.id) && !(roleOverrides.has(part.id) && roleOverrides.get(part.id) !== 'ignore') && !keptByPerson(part, autoRestored)))
const coveredCount = computed(() => coveredParts.value.length)


/**
 * A whole form's body left outside the area: printed in every form unless
 * said otherwise (left out, or the area moved up), so it is said.
 */
const bodyOutside = computed(() => {
  if (!isFullForm.value || !region.value) return 0
  const covered = new Set(coveredParts.value.map(part => part.id))
  const kept = new Set(keptInArea(effectiveParts.value, region.value, { trailing: false }).map(part => part.id))
  return effectiveParts.value.filter(part => BODY_KINDS.includes(part.kind) && !part.letterhead && !aboveBody(part, bodyBox.value) && !covered.has(part.id) && !kept.has(part.id) && !suspectRoles.value.has(part.id) && !keptByPerson(part, autoRestored)).length
})

/** The file has its own header or footer (they take no role): said once, quietly. */
const ownFrameBands = computed(() => new Set((template.value?.parts ?? [])
  .filter(part => ['header', 'footer'].includes(part.engineKind) && Array.isArray(part.roles) && !part.roles.length)
  .map(part => part.engineKind)))
const hasOwnFrame = computed(() => ownFrameBands.value.size > 0)
/** The header, the footer or both: the note says only what the file has. */
const frameKeptKey = computed(() => {
  if (ownFrameBands.value.size > 1) return 'studio.templates.correct.frame_kept'
  return ownFrameBands.value.has('header') ? 'studio.templates.correct.frame_kept_header' : 'studio.templates.correct.frame_kept_footer'
})

/**
 * The body between the header and the footer, for one click: the reading's
 * own measure when it gives one, else the first page's, a doubted block read
 * as what it seems.
 */
const bodyBox = computed(() => {
  const measured = template.value?.bodyArea
  if (measured?.box && measured.box.h >= 0.05 && !suspectRoles.value.size) return { page: measured.page, box: { ...measured.box } }
  return bodyArea(
    effectiveParts.value.map(part => (suspectRoles.value.has(part.id) ? { ...part, kind: suspectRoles.value.get(part.id) } : part)),
    stagePages.value[0]?.page ?? 1,
  )
})

/**
 * The warnings worth a line: the area's own are said by the area's card, and
 * one said of many blocks (a mark not applied yet) is said once.
 */
const REGION_WARNINGS = ['full_form', 'no_region', 'region_on_footer', 'region_on_header', 'region_in_list']
const shownWarnings = computed(() => {
  const seen = new Set()
  const actionable = warning => (warning.action === 'none' ? 1 : 0) + (warning.level === 'info' ? 1 : 0)
  return (template.value?.warnings ?? [])
    .filter(warning => !REGION_WARNINGS.includes(warning.code))
    .filter((warning) => {
      const key = warning.action === 'pick_part' ? `${warning.code}:${warning.partId}` : `${warning.code}:${warning.text}`
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
    // The ones with a next step first; what is only to know after them
    .sort((a, b) => actionable(a) - actionable(b))
})

/**
 * The suggestion as it was when the page opened: «חזרה לאזור שהצענו» is
 * offered only for one that existed (a whole form never had one, whatever the
 * reading says once its body is left out).
 */
const firstSuggestion = ref(null)
watch(() => [template.value?.id, template.value?.status], ([id, status]) => {
  if (id && status === 'ready') firstSuggestion.value = template.value.layout === 'full_form' ? null : usableSuggestion(template.value.suggestedRegion)
}, { immediate: true })

/** The file's own header or footer under the area (more than a sliver of it): the form is never written there. */
const frameOverlaps = computed(() => {
  const area = region.value
  if (!area?.box || areaShape.value !== 'box') return []
  const top = area.box.y
  const bottom = area.box.y + area.box.h
  const found = []
  for (const kind of ['header', 'footer']) {
    const parts = effectiveParts.value.filter(part => part.page === area.page && part.kind === kind)
    const over = parts.filter(part => Math.min(bottom, part.box.y + part.box.h) - Math.max(top, part.box.y) > 0.004)
    if (over.length) {
      found.push(kind === 'footer'
        ? { kind, edge: Math.min(...over.map(part => part.box.y)) - 0.008 }
        : { kind, edge: Math.max(...over.map(part => part.box.y + part.box.h)) + 0.008 })
    }
  }
  return found
})

/** «הזזת הקצה»: the area's edge moved off the header or footer, the rest kept. */
function moveEdgeOff({ kind, edge }) {
  const area = region.value
  if (!area?.box) return
  const top = area.box.y
  const bottom = area.box.y + area.box.h
  const box = kind === 'footer'
    ? { ...area.box, h: Math.max(0.03, edge - top) }
    : { ...area.box, y: edge, h: Math.max(0.03, bottom - edge) }
  moveArea({ page: area.page, box })
}

/** The reading's word on the area as saved (a list it splits, the footer it sits on), in the area's card. */
const AREA_WARNINGS = ['region_on_footer', 'region_on_header', 'region_in_list']
const areaWarnings = computed(() => {
  if (selection.value) return []
  // The area over the header or footer is said by the card's own line (with its fix): not twice
  const saidHere = new Set(frameOverlaps.value.map(edge => `region_on_${edge.kind}`))
  return (template.value?.warnings ?? []).filter(warning => AREA_WARNINGS.includes(warning.code) && !saidHere.has(warning.code))
})

/** A declaration or signatures inside the frame on its page: they follow the form, kept as in the file. */
const keptAfter = computed(() => (region.value ? keptAfterKey(keptInArea(effectiveParts.value, region.value, { trailing: !isFullForm.value })) : null))

/** What the area does, said as the engine does it: from the frame's top on to the footer. */
const areaStateText = computed(() => {
  // The content after the file's own pages, on one of its own: nothing on these pages to frame
  if (region.value?.newPage || (region.value && !stagePages.value.some(page => page.page === region.value.page))) return t('studio.templates.correct.area_new_page')
  // On to the footer, or on a page with none, to the page's end
  const end = pageHasFooter(effectiveParts.value, region.value?.page) ? '' : '_end'
  if (coveredCount.value) return t(`studio.templates.correct.area_runs_replaces${end}`, { count: coveredCount.value }, coveredCount.value)
  return t(`studio.templates.correct.area_runs${end}`)
})

const marking = ref(false)
const openPart = ref(null)

/** What the form does at a part, said for each: in place of what it replaces, before what every form keeps. */
const AREA_AT_KINDS = ['fixed_text', 'title', 'placeholder', 'ignore', 'declaration', 'signatures', 'letterhead']

// Sent here to mark the area (`?mark=1`): the page opens marking, once it can be marked
watch(() => [route.query.mark, step.value, template.value?.status], ([mark, current, status]) => {
  if (mark !== '1' || current !== 'edit' || status !== 'ready' || !canWrite.value) return
  marking.value = true
  router.replace({ query: { ...route.query, mark: undefined } })
}, { immediate: true })

function startMarking() {
  openPart.value = null
  marking.value = true
}

function stopMarking() {
  marking.value = false
}

function onMarkingKey(event) {
  if (event.key === 'Escape' && marking.value) {
    event.preventDefault()
    stopMarking()
  }
}

onMounted(() => window.addEventListener('keydown', onMarkingKey))
onBeforeUnmount(() => window.removeEventListener('keydown', onMarkingKey))

function setArea(page, box) {
  selection.value = { drawn: { page, box: clampArea(honestArea(effectiveParts.value, page, box)) } }
  scheduleSave()
}

/** A drag or a click on the page while marking: where the form starts. */
function draw(drawn) {
  marking.value = false
  setArea(drawn.page, drawn.box)
  moveAnnouncement.value = t('studio.templates.region_drawn')
}

function moveArea({ page, box }) {
  setArea(page, box)
  const placed = selection.value?.drawn?.box ?? box
  moveAnnouncement.value = t(pageHasFooter(effectiveParts.value, page) ? 'studio.templates.correct.area_moved_start' : 'studio.templates.correct.area_moved_start_end', { top: Math.round(placed.y * 100) })
}

/** ↑ ↓ from the keyboard: the form starts at the previous or next place it can. */
function stepArea({ page, direction }) {
  const area = region.value
  if (!area?.box) return
  const next = steppedTop(effectiveParts.value, page, area.box, direction)
  if (next === undefined) return
  moveArea({ page, box: { ...area.box, y: next } })
}

/**
 * «כל הגוף שבין הכותרות»: the form from the body's first block on, and on a
 * whole form every other page's body left out too (the reading's doubted
 * blocks kept, for the person to say).
 */
function useBody() {
  if (!bodyBox.value) return
  if (isFullForm.value) {
    // Left out by this choice, not because the area covers them: a later move of the area never puts them back
    const skip = part => part.letterhead || suspectRoles.value.has(part.id) || roleOverrides.has(part.id) || keptByPerson(part, autoRestored)
    bodyChoiceIgnores(template.value?.parts, bodyBox.value.page, { skip }).forEach(id => roleOverrides.set(id, 'ignore'))
  }
  setArea(bodyBox.value.page, bodyBox.value.box)
  moveAnnouncement.value = t(`studio.templates.correct.${words.value.areaBody}`)
}

/** «הטופס ייכנס כאן»: the area takes that block's place. */
function placeAt(part) {
  openPart.value = null
  setArea(part.page, { ...part.box, h: Math.max(part.box.h, 0.03) })
  moveAnnouncement.value = t(`studio.templates.correct.area_at.${AREA_AT_KINDS.includes(part.kind) ? part.kind : 'other'}`)
}

function setRole({ part, kind }) {
  openPart.value = null
  // A list takes a frame, declaration or signatures role as one; one line can be left out on its own
  roleMembers(template.value?.parts, part, kind).forEach((member) => {
    roleOverrides.set(member.id, kind)
    autoIgnored.delete(member.id)
    autoRestored.delete(member.id)
  })
  moveAnnouncement.value = t('studio.templates.correct.role_set', { kind: t(`studio.templates.part_kinds.${kind}`) })
  scheduleSave()
}

/** A warning about a block: it opens on the page, in view, its roles at hand. */
function showPart(partId) {
  marking.value = false
  openPart.value = partId
  nextTick(() => {
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    document.querySelector(`[data-testid="studio-template-part-${partId}"]`)?.scrollIntoView({ block: 'center', behavior: reduced ? 'auto' : 'smooth' })
  })
}

// Every correction is saved a moment after it is made, and the sample follows it.
const SAVE_DELAY_MS = 800
const correctError = ref('')
const samplePages = ref([])
const sampleState = ref('idle')
const sampleOpen = ref(false)
const returnFocusSampleOpen = useReturnFocus(() => sampleOpen.value)
let saveTimer = null
let revision = 0

function scheduleSave() {
  if (!canWrite.value) return
  revision += 1
  correctError.value = ''
  sampleState.value = 'saving'
  clearTimeout(saveTimer)
  saveTimer = setTimeout(saveCorrections, SAVE_DELAY_MS)
}

function selectionPayload() {
  if (selection.value === 'suggested') return null
  if (selection.value?.part) return { part_id: selection.value.part.id }
  if (selection.value?.drawn) return { page: selection.value.drawn.page, box: selection.value.drawn.box }
  return undefined
}

/** What changed since the template was last saved: the area, and what each block is. */
function correctionPatch() {
  const changes = {}
  const area = selectionPayload()
  if (area !== undefined) changes.content_region = area
  const covered = new Set(coveredParts.value.map(part => part.id))
  const { changes: parts, ignoredNow } = correctionParts(template.value?.parts, { overrides: roleOverrides, covered, autoIgnored })
  if (parts.length) changes.parts = parts
  return { changes, ignoredNow }
}

function saveCorrections() {
  clearTimeout(saveTimer)
  if (!canWrite.value || !template.value) return
  const own = revision
  const { changes, ignoredNow } = correctionPatch()
  if (!Object.keys(changes).length) {
    refreshSample()
    return
  }
  studioApi.templates.update(workspaceId.value, templateId.value, changes)
    .then((response) => {
      ignoredNow.forEach(id => autoIgnored.add(id))
      // Put back because the area moved off them, not kept by a person: the area may write over them again
      ;(changes.parts ?? []).filter(change => change.kind !== 'ignore').forEach((change) => {
        if (autoIgnored.has(change.id)) autoRestored.add(change.id)
        autoIgnored.delete(change.id)
      })
      if (response?.template) queryClient.setQueryData(['studio', workspaceId.value, 'templates', templateId.value], { template: response.template })
      // Nothing newer meanwhile: the saved template is what the page shows
      if (own === revision) {
        selection.value = null
        roleOverrides.clear()
        refreshSample()
      }
    })
    .catch((cause) => {
      if (isForbidden(cause)) {
        forbidden.value = true
        return
      }
      correctError.value = readableServerMessage(cause, { locale: locale.value }) || t('studio.templates.correct.correct_error')
      sampleState.value = 'error'
    })
}

let sampleController = null

/** A new form in the template as it is now: its first page, beside the corrections. */
function refreshSample() {
  if (!workspaceId.value || !templateId.value || !areaSet.value) {
    sampleState.value = 'idle'
    return
  }
  sampleController?.abort()
  const own = new AbortController()
  sampleController = own
  sampleState.value = 'loading'
  const sampleWorkspace = workspaceId.value
  const sampleTemplate = templateId.value
  whileStarting(() => studioApi.templates.test(sampleWorkspace, sampleTemplate, { signal: own.signal }), { signal: own.signal })
    .then((response) => {
      if (sampleController !== own) return
      const pages = (Array.isArray(response?.pages) ? response.pages : []).filter(page => page?.url)
      samplePages.value = pages.map(page => ({ page: Number(page.page) || 1, url: page.url, width: page.width ?? null, height: page.height ?? null }))
      // Warnings from the sample (the form number, the template's own signatures) join the template's
      if (Array.isArray(response?.warnings) && response.warnings.length) {
        const current = queryClient.getQueryData(['studio', workspaceId.value, 'templates', templateId.value])
        if (current?.template) queryClient.setQueryData(['studio', workspaceId.value, 'templates', templateId.value], { template: { ...current.template, warnings: response.warnings } })
      }
      sampleState.value = pages.length ? 'ready' : 'error'
    })
    .catch((cause) => {
      if (sampleController !== own || own.signal.aborted) return
      // No place marked yet on a whole form: nothing to show, the area's card says what to do
      sampleState.value = regionNeeded(cause) ? 'idle' : 'error'
    })
    .finally(() => {
      if (sampleController === own) sampleController = null
    })
}

// The sample, once the page opens with an area to write in
watch(() => (step.value === 'edit' && template.value?.kind === 'word' && template.value.status === 'ready' ? template.value.id : null), (id) => {
  if (id && areaSet.value) nextTick(refreshSample)
}, { immediate: true })

/**
 * A frame saved before the engine's place was honoured (its top between two
 * places, its height short of the footer) is drawn snapped: saved back so,
 * once, so the engine writes the form where the page shows it.
 */
let resnapped = false
watch(() => [template.value?.contentRegion, stagePages.value.length], () => {
  const saved = template.value?.contentRegion
  if (resnapped || !canWrite.value || selection.value || !saved?.box || saved.partId || !stagePages.value.length) return
  const shown = region.value
  if (!shown?.box || regionShape(shown) !== 'box' || sameRegion(shown, { page: saved.page, box: saved.box })) return
  resnapped = true
  setArea(shown.page, shown.box)
}, { immediate: true })

onBeforeUnmount(() => {
  clearTimeout(saveTimer)
  sampleController?.abort()
})

// --- The name -----------------------------------------------------------------------

const name = ref('')
const nameError = ref('')
const nameInput = ref(null)

watch(() => template.value?.id, (id, previous) => {
  name.value = template.value?.name ?? ''
  // Another template's page, not this one's first load: nothing of the last one's work stays.
  // (On the first load «סימון בתבנית» may have just opened marking, `?mark=1`; it stays open.)
  if (previous === undefined || previous === id) return
  selection.value = null
  roleOverrides.clear()
  autoIgnored.clear()
  marking.value = false
  openPart.value = null
}, { immediate: true })

watch(name, () => {
  if (nameError.value && name.value.trim()) nameError.value = ''
})

// --- Saving -------------------------------------------------------------------------

const saving = ref(false)
const saveError = ref('')

function save(changes) {
  if (saving.value) return
  saving.value = true
  saveError.value = ''
  studioApi.templates.update(workspaceId.value, templateId.value, changes)
    .then((response) => {
      if (response?.template) queryClient.setQueryData(['studio', workspaceId.value, 'templates', templateId.value], { template: response.template })
      refreshAll()
      selection.value = null
      goTest()
    })
    .catch((cause) => {
      if (isForbidden(cause)) {
        forbidden.value = true
        return
      }
      saveError.value = readableServerMessage(cause, { locale: locale.value }) || t('studio.templates.save_error')
    })
    .finally(() => {
      saving.value = false
    })
}

function saveWord() {
  const trimmed = name.value.trim()
  if (!trimmed) {
    nameError.value = t('studio.templates.name_required')
    nameInput.value?.inputRef?.focus?.()
    return
  }
  // The corrections not yet saved go with the name
  clearTimeout(saveTimer)
  const { changes } = correctionPatch()
  changes.name_he = trimmed
  save(changes)
}

function saveQuick({ name: newName, fields }) {
  save({ ...fields, name_he: newName })
}

// --- A sample form in the template ----------------------------------------------------

const testPages = ref([])
/** Where the sample's content landed (the first page it is on), when the API says. */
const testContent = ref(null)
const testLoading = ref(false)
const testError = ref(false)
const testRegionNeeded = ref('')
let testController = null

/** From the sample's step back to the page, marking the area at once. */
function markFromTest() {
  testRegionNeeded.value = ''
  router.replace({ query: { mark: '1' } })
}

function runTest() {
  if (!workspaceId.value || !templateId.value) return
  testController?.abort()
  const own = new AbortController()
  testController = own
  testLoading.value = true
  testError.value = false
  testRegionNeeded.value = ''
  const testWorkspace = workspaceId.value
  const testTemplate = templateId.value
  whileStarting(() => studioApi.templates.test(testWorkspace, testTemplate, { signal: own.signal }), { signal: own.signal })
    .then((response) => {
      if (testController !== own) return
      const pages = (Array.isArray(response?.pages) ? response.pages : []).filter(page => page?.url)
      testPages.value = pages.map(page => ({ page: Number(page.page) || 1, url: page.url, width: page.width ?? null, height: page.height ?? null }))
      testContent.value = sampleFrame(response)
      testError.value = !pages.length
    })
    .catch((cause) => {
      if (testController !== own || own.signal.aborted) return
      if (isForbidden(cause)) {
        forbidden.value = true
        return
      }
      // A whole form with no place marked: a step, said with its way (C's 422 region_needed)
      const needed = regionNeeded(cause)
      if (needed) {
        testRegionNeeded.value = needed.message || t('studio.generate.region_needed')
        return
      }
      // Not available (503: an engine without Word templates, or one still starting after every wait): the server's own words, nothing to retry.
      const unavailable = Number(cause?.status ?? cause?.statusCode ?? 0) === 503 ? readableServerMessage(cause, { locale: locale.value }) : null
      testError.value = unavailable || true
    })
    .finally(() => {
      if (testController !== own) return
      testLoading.value = false
      testController = null
    })
}

const testable = computed(() => step.value === 'test' && template.value?.status === 'ready' && template.value.id === templateId.value)
watch(testable, (ready) => {
  if (ready) nextTick(runTest)
}, { immediate: true })

onBeforeUnmount(() => testController?.abort())

// --- Another file, for one that could not be read -------------------------------------

const replaceInput = ref(null)
const replacing = ref(false)
const replaceError = ref('')

function onReplace(event) {
  const file = event.target?.files?.[0]
  event.target.value = ''
  if (!file || replacing.value) return
  const problem = wordFileProblem(file)
  if (problem) {
    replaceError.value = t(`studio.templates.${problem}`)
    return
  }
  replaceError.value = ''
  replacing.value = true
  studioApi.templates.replaceFile(workspaceId.value, templateId.value, file)
    .then((response) => {
      if (response?.template) queryClient.setQueryData(['studio', workspaceId.value, 'templates', templateId.value], { template: response.template })
      refreshAll()
    })
    .catch((cause) => {
      if (isForbidden(cause)) {
        forbidden.value = true
        return
      }
      replaceError.value = readableServerMessage(cause, { locale: locale.value }) || t('studio.templates.upload_error')
    })
    .finally(() => {
      replacing.value = false
    })
}
</script>

<style scoped>
.template-layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 1.25rem;
}

/* Two columns from 1280 (the demo's width): at 1024 the page beside the panel, its parts' names
   taking their share, came out 124 px wide */
@media (min-width: 1280px) {
  .template-layout {
    grid-template-columns: minmax(18rem, 21rem) minmax(0, 1fr);
    align-items: start;
  }

  /* The page beside spans both rows; the second takes its extra height, so the save follows the panel */
  .template-layout.is-edit {
    grid-template-rows: auto 1fr;
  }
}

/* Below 1280 the name and the save stay at the screen's foot: what the keyboard reaches on the page
   scrolls clear of them rather than under them (10rem covers the footer with its error line) */
@media (max-width: 1279.98px) {
  :global(html:has(.template-save-footer)) {
    scroll-padding-block-end: 10rem;
  }

  /* With the area's step in it the footer is taller (on a phone its line wraps) */
  :global(html:has(.template-save-footer .save-step)) {
    scroll-padding-block-end: 17rem;
  }
}

.panel {
  display: flex;
  flex-direction: column;
  gap: 1rem;
  border-radius: var(--radius-xl);
  border: 1px solid var(--color-ink-200);
  background: #fff;
  padding: 1rem;
  box-shadow: var(--shadow-xs);
}

.template-save-footer {
  padding-block-end: max(0.75rem, env(safe-area-inset-bottom));
}

@media (min-width: 640px) {
  .panel {
    padding: 1.25rem;
  }
}

/* The panel scrolls with the page: taller than a laptop's window, a pinned one would slide under the save */

/* A whole form: said once, quietly, above the way on */
.lead-line {
  display: flex;
  align-items: flex-start;
  gap: 0.5rem;
  border-radius: var(--radius-lg);
  background: var(--color-brand-50);
  padding: 0.625rem 0.75rem;
  font-size: 0.875rem;
  line-height: 1.5rem;
  color: var(--color-ink-800);
  text-wrap: pretty;
}

/* Where the form goes: the step of the page */
/* What the area sits on, said in its card: a quiet line with its one fix */
.area-overlap {
  display: flex;
  flex-direction: column;
  gap: 0.375rem;
  margin-block-start: 0.625rem;
  font-size: 0.8125rem;
  line-height: 1.25rem;
  color: var(--color-ink-800);
}

.area-card {
  border-radius: var(--radius-lg);
  background: color-mix(in oklab, var(--color-brand-50) 70%, #fff);
  padding: 0.875rem;
  box-shadow: inset 0 0 0 1px var(--color-brand-100);
}

.warning-row {
  display: flex;
  align-items: flex-start;
  gap: 0.5rem;
  font-size: 0.8125rem;
  line-height: 1.25rem;
  color: var(--color-ink-800);
}

.sample-card {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

.sample-thumb {
  display: block;
  width: 9.5rem;
  overflow: hidden;
  border-radius: var(--radius-sm);
  background: #fff;
  box-shadow: 0 0 0 1px var(--color-ink-200), var(--shadow-sm);
  transition: opacity 200ms var(--ease-out), transform 160ms var(--ease-out);
}

.sample-thumb:active {
  transform: scale(0.97);
}

.sample-thumb:focus-visible {
  outline: 2px solid var(--color-focus-ring);
  outline-offset: 2px;
}

/* The last sample stays, softened, while the next is drawn */
.sample-thumb.is-stale {
  opacity: 0.55;
}

@media (prefers-reduced-motion: reduce) {
  .sample-thumb {
    transition: none;
  }
}

/* A kind of part found: it lights its parts on the page, and a click keeps them lit */
.legend-chip {
  display: inline-flex;
  align-items: center;
  gap: 0.375rem;
  border-radius: var(--radius-full);
  background: var(--color-ink-50);
  padding: 0.25rem 0.625rem;
  font-size: var(--text-xs);
  font-weight: 500;
  color: var(--color-ink-700);
  box-shadow: inset 0 0 0 1px var(--color-ink-200);
  transition:
    background-color 150ms var(--ease-out),
    color 150ms var(--ease-out),
    box-shadow 150ms var(--ease-out);
}

.legend-chip.is-lit {
  background: var(--color-brand-50);
  color: var(--color-brand-800);
  box-shadow: inset 0 0 0 1px var(--color-brand-200);
}

/* Kept lit by a click: the chip says so until it is clicked again */
.legend-chip[aria-pressed='true'] {
  background: var(--color-brand-100);
  color: var(--color-brand-900);
  box-shadow: inset 0 0 0 1.5px var(--color-brand-500);
}

@media (prefers-reduced-motion: reduce) {
  .legend-chip {
    transition: none;
  }
}

.stage {
  border-radius: var(--radius-xl);
  border: 1px solid var(--color-ink-200);
  background: color-mix(in oklab, var(--color-ink-50) 80%, transparent);
  padding: 1.25rem 1rem;
}

@media (min-width: 640px) {
  .stage {
    padding: 1.75rem 1.5rem;
  }
}

/* The page to come: paper with quiet bars, breathing while the file is read;
   on a laptop no taller than the window, as the pages themselves */
@media (min-width: 1024px) {
  .skeleton-page {
    max-width: min(34rem, calc((100dvh - 17rem) / 1.414));
  }
}

.skeleton-page {
  display: flex;
  flex-direction: column;
  gap: 4%;
  border-radius: var(--radius-sm);
  background: #fff;
  padding: 7% 8%;
  box-shadow: 0 18px 45px rgba(37, 37, 47, 0.14);
  outline: 1px solid color-mix(in oklab, var(--color-ink-200) 80%, transparent);
}

.skeleton-page .bar {
  display: block;
  height: 2.2%;
  width: 100%;
  border-radius: var(--radius-full);
  background: var(--color-ink-100);
  animation: breathe 1.6s ease-in-out infinite;
}

.skeleton-page .bar.is-head {
  height: 6%;
  width: 55%;
  margin-inline-end: auto;
  border-radius: var(--radius-md);
}

.skeleton-page .bar.is-line {
  width: 35%;
  margin-inline-end: auto;
}

.skeleton-page .bar.is-short {
  width: 70%;
}

.skeleton-page .bar.is-foot {
  margin-top: auto;
  width: 100%;
  height: 1.4%;
}

@keyframes breathe {
  0%,
  100% {
    opacity: 1;
  }

  50% {
    opacity: 0.55;
  }
}

@media (prefers-reduced-motion: reduce) {
  .skeleton-page .bar {
    animation: none;
  }
}
</style>
