<template>
  <div class="overflow-hidden rounded-2xl border border-ink-200/70 bg-white" data-testid="studio-library-table">
    <div class="overflow-x-auto">
      <table class="w-full table-fixed border-collapse text-sm">
        <caption class="sr-only">{{ t('studio.table.caption') }}</caption>
        <thead>
          <tr class="border-b border-ink-100 bg-ink-50/60 text-start text-xs font-medium text-ink-500">
            <th scope="col" class="w-11 py-2.5 ps-4 text-start">
              <UCheckbox
                :model-value="headerState"
                :aria-label="t('studio.table.select_page')"
                :disabled="loading || !documents.length"
                data-testid="studio-select-page"
                @update:model-value="emit('toggle-page')"
              />
            </th>
            <th scope="col" class="w-[3.75rem] py-2.5"><span class="sr-only">{{ t('studio.table.thumbnail') }}</span></th>
            <th scope="col" class="py-2.5 pe-3 text-start font-medium">{{ t('studio.table.document') }}</th>
            <!-- While a request's colours are on the map, each row says its grade in a word -->
            <th v-if="gradesShown" scope="col" class="w-28 py-2.5 pe-3 text-start font-medium" data-testid="studio-table-result">{{ t('studio.table.result') }}</th>
            <th scope="col" class="hidden w-20 py-2.5 pe-3 text-start font-medium md:table-cell">{{ t('studio.table.code') }}</th>
            <th scope="col" class="hidden w-20 py-2.5 pe-3 text-start font-medium xl:table-cell">{{ t('studio.table.version') }}</th>
            <th scope="col" class="hidden w-20 py-2.5 pe-3 text-start font-medium xl:table-cell">{{ t('studio.table.format') }}</th>
            <th scope="col" class="hidden w-40 py-2.5 pe-3 text-start font-medium sm:table-cell xl:w-[13.5rem]">{{ t('studio.table.health') }}</th>
            <th scope="col" class="hidden w-24 py-2.5 pe-4 text-start font-medium xl:table-cell">{{ t('studio.table.updated') }}</th>
          </tr>
        </thead>

        <tbody v-if="loading">
          <tr v-for="n in 8" :key="`skeleton-${n}`" class="border-b border-ink-100 last:border-b-0">
            <td class="py-3 ps-4"><USkeleton class="h-4 w-4 rounded" /></td>
            <td class="py-3"><USkeleton class="h-12 w-[2.125rem] rounded" /></td>
            <td class="py-3 pe-3"><USkeleton class="h-4 w-3/4" /><USkeleton class="mt-2 h-3 w-1/2" /></td>
            <td v-if="gradesShown" class="py-3 pe-3"><USkeleton class="h-5 w-16 rounded-md" /></td>
            <td class="hidden py-3 pe-3 md:table-cell"><USkeleton class="h-4 w-10" /></td>
            <td class="hidden py-3 pe-3 xl:table-cell"><USkeleton class="h-4 w-14" /></td>
            <td class="hidden py-3 pe-3 xl:table-cell"><USkeleton class="h-5 w-12 rounded-md" /></td>
            <td class="hidden py-3 pe-3 sm:table-cell"><USkeleton class="h-5 w-40 rounded-md" /></td>
            <td class="hidden py-3 pe-4 xl:table-cell"><USkeleton class="h-4 w-16" /></td>
          </tr>
        </tbody>

        <tbody v-else :class="{ 'opacity-60 transition-opacity': refreshing }">
          <tr
            v-for="(doc, index) in documents"
            :key="doc.id"
            class="group border-b border-ink-100 align-middle t-fast last:border-b-0"
            :class="isSelected(doc.id) ? 'bg-brand-50/60' : (isLit(doc.id) ? 'bg-brand-50/35 hover:bg-brand-50/60' : 'hover:bg-ink-50/70')"
            :data-lit="isLit(doc.id) ? 'true' : undefined"
            :data-testid="`studio-row-${doc.id}`"
          >
            <td class="py-2.5 ps-4">
              <UCheckbox
                :model-value="isSelected(doc.id)"
                :aria-label="t('studio.table.select_one', { title: doc.title || doc.original_filename })"
                @pointerdown="rememberModifier"
                @keydown="rememberModifier"
                @update:model-value="emit('toggle', doc.id, index, rangeModifier)"
              />
            </td>
            <td class="py-2">
              <NuxtLink :to="documentRoute(doc)" tabindex="-1" aria-hidden="true" class="block w-fit">
                <DocThumb :src="doc.thumbnail_url" :format="doc.format" />
              </NuxtLink>
            </td>
            <td class="min-w-0 py-2.5 pe-3">
              <div class="flex min-w-0 items-center gap-1.5">
                <UIcon v-if="isLit(doc.id)" name="i-heroicons-check-circle-solid" class="h-4 w-4 shrink-0 text-brand-600" aria-hidden="true" />
                <span v-if="isLit(doc.id)" class="sr-only">{{ litLabel || t('studio.map.lit') }}:</span>
                <NuxtLink
                  :to="documentRoute(doc)"
                  class="block min-w-0 truncate font-medium text-ink-900 underline-offset-4 hover:text-brand-700 hover:underline"
                  dir="auto"
                  :title="doc.title"
                >{{ doc.title || displayFilename(doc.original_filename) }}</NuxtLink>
              </div>
              <p class="mt-0.5 flex min-w-0 items-center gap-1.5 text-xs text-ink-500">
                <span class="truncate" dir="auto" :title="displayFilename(doc.original_filename)">{{ displayFilename(doc.original_filename) }}</span>
                <template v-if="doc.folder">
                  <span class="text-ink-300" aria-hidden="true">·</span>
                  <span class="truncate" dir="auto" :title="doc.folder">{{ doc.folder }}</span>
                </template>
                <span class="contents xl:hidden">
                  <span class="text-ink-300" aria-hidden="true">·</span>
                  <span class="shrink-0 uppercase">{{ formatLabel(doc.format) }}</span>
                  <template v-if="doc.version_label">
                    <span class="text-ink-300" aria-hidden="true">·</span>
                    <bdi class="shrink-0 tabular-nums">{{ doc.version_label }}</bdi>
                  </template>
                </span>
              </p>
              <p v-if="snippetOf(doc.id)" class="table-snippet" dir="auto" data-testid="studio-row-snippet">
                <template v-for="(segment, segmentIndex) in snippetOf(doc.id)" :key="segmentIndex">
                  <mark v-if="segment.mark">{{ segment.text }}</mark><span v-else>{{ segment.text }}</span>
                </template>
              </p>
              <div class="mt-1.5 sm:hidden">
                <HealthBadges :document="doc" :max="2" :show-accessible="false" />
              </div>
            </td>
            <td v-if="gradesShown" class="py-2.5 pe-3">
              <GradeBadge v-if="gradeOf(doc.id) && gradeOf(doc.id) !== 'processing'" :grade="gradeOf(doc.id)" size="sm" />
              <span v-else-if="gradeOf(doc.id) === 'processing'" class="text-xs text-ink-500">{{ t('studio.map.status.processing') }}</span>
            </td>
            <td class="hidden py-2.5 pe-3 md:table-cell">
              <bdi v-if="doc.form_code" class="font-medium tabular-nums text-ink-800">{{ doc.form_code }}</bdi>
              <span v-else class="text-ink-300" aria-hidden="true">—</span>
            </td>
            <td class="hidden py-2.5 pe-3 xl:table-cell">
              <bdi v-if="doc.version_label" class="tabular-nums text-ink-700">{{ doc.version_label }}</bdi>
              <span v-else class="text-ink-300" aria-hidden="true">—</span>
            </td>
            <td class="hidden py-2.5 pe-3 xl:table-cell">
              <span class="inline-flex rounded-md bg-ink-50 px-1.5 py-0.5 text-xs font-semibold tracking-wide text-ink-700 ring-1 ring-inset ring-ink-200/80">
                {{ formatLabel(doc.format) }}
              </span>
              <span v-if="doc.language" class="mt-0.5 block text-xs text-ink-500">{{ languageLabel(doc.language) }}</span>
            </td>
            <td class="hidden py-2.5 pe-3 sm:table-cell">
              <HealthBadges :document="doc" :max="2" />
            </td>
            <td class="hidden py-2.5 pe-4 text-xs text-ink-500 xl:table-cell">
              <time :datetime="doc.last_change_at ?? doc.updated_at" :title="exactDate(doc.last_change_at ?? doc.updated_at)">{{ updated(doc.last_change_at ?? doc.updated_at) }}</time>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>

<script setup>
/**
 * The library as a table: one row per document, read left-to-right in the
 * order a person checks a form — what it is, which version, what is wrong.
 * Narrow screens fold the version and format into the title's second line
 * instead of dropping them.
 */
import { computed, ref } from 'vue'
import DocThumb from '~/components/studio/DocThumb.vue'
import GradeBadge from '~/components/studio/GradeBadge.vue'
import HealthBadges from '~/components/studio/HealthBadges.vue'
import { dateTime, displayFilename, relativeDate } from '~/lib/studio/format'
import { snippetSegments } from '~/lib/studio/normalize'

const props = defineProps({
  documents: { type: Array, default: () => [] },
  selected: { type: Set, default: () => new Set() },
  allMatching: { type: Boolean, default: false },
  loading: { type: Boolean, default: false },
  refreshing: { type: Boolean, default: false },
  /** Ids the current answer matches; their rows light up. */
  lit: { type: Object, default: null },
  /** id → the answer's snippets, shown under a lit row's title. */
  snippets: { type: Object, default: null },
  litLabel: { type: String, default: '' },
  /** id → a request's grade, while its colours are on the map: a column says it in a word. */
  grades: { type: Object, default: null },
})

const emit = defineEmits(['toggle', 'toggle-page'])

const gradesShown = computed(() => Boolean(props.grades?.size))

function gradeOf(id) {
  return typeof props.grades?.get === 'function' ? (props.grades.get(String(id)) ?? null) : null
}

const { t, locale } = useI18n()

const rangeModifier = ref(false)

function rememberModifier(event) {
  rangeModifier.value = Boolean(event?.shiftKey)
}

function isLit(id) {
  return Boolean(props.lit?.has?.(id))
}

function snippetOf(id) {
  if (!isLit(id) || !props.snippets) return null
  const list = typeof props.snippets.get === 'function' ? props.snippets.get(id) : props.snippets[id]
  return list?.length ? snippetSegments(list[0]) : null
}

function isSelected(id) {
  return props.allMatching || props.selected.has(id)
}

/**
 * Nuxt UI's checkbox takes the mixed state as the value 'indeterminate';
 * a boolean plus a separate flag renders an empty box beside a bar that says
 * twelve documents are selected.
 */
const headerState = computed(() => {
  if (!props.documents.length) return false
  const all = props.documents.every(doc => isSelected(doc.id))
  if (all) return true
  return props.documents.some(doc => isSelected(doc.id)) ? 'indeterminate' : false
})

function documentRoute(doc) {
  return { name: 'studio-documents-id', params: { id: doc.id } }
}

function formatLabel(format) {
  return { pdf: 'PDF', docx: 'DOCX', doc: 'DOC' }[format] ?? String(format || '').toUpperCase()
}

function languageLabel(language) {
  return t(`studio.filters.language.${['he', 'ar', 'mixed', 'other'].includes(language) ? language : 'other'}`)
}

function updated(value) {
  return relativeDate(value, locale.value)
}

function exactDate(value) {
  return dateTime(value, locale.value)
}
</script>

<style scoped>
.table-snippet {
  margin-top: 0.25rem;
  display: -webkit-box;
  overflow: hidden;
  font-size: 0.75rem;
  line-height: 1.25rem;
  color: var(--color-ink-700);
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
}

.table-snippet mark {
  border-radius: var(--ui-radius);
  background: var(--color-brand-100);
  padding-inline: 1px;
  color: var(--color-brand-800, #1f3a85);
}
</style>
