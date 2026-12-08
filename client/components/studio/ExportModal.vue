<template>
  <UModal
    v-model:open="isOpen"
    :title="t('studio.export.title')"
    :description="scopeLabel"
    :dismissible="!busy"
    :ui="{ content: 'sm:max-w-lg', title: 'text-lg font-semibold text-ink-900', description: 'text-sm text-ink-600' }"
    :content="{ dir: direction }"
    @after:leave="returnFocus"
  >
    <template #body>
      <div class="flex flex-col gap-5" data-testid="studio-export">
        <fieldset :disabled="locked" class="flex flex-col gap-2">
          <legend class="mb-2 text-sm font-medium text-ink-900">{{ t('studio.export.include.label') }}</legend>
          <label
            v-for="option in includeOptions"
            :key="option.value"
            class="flex cursor-pointer items-start gap-3 rounded-xl border px-3.5 py-3 t-fast has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand-500"
            :class="include === option.value ? 'border-brand-400 bg-brand-50/60' : 'border-ink-200 hover:border-ink-300'"
          >
            <input v-model="include" type="radio" name="studio-export-include" :value="option.value" class="mt-1 accent-brand-600">
            <span>
              <span class="block text-sm font-medium text-ink-900">{{ option.label }}</span>
              <span class="block text-xs text-ink-600">{{ option.hint }}</span>
            </span>
          </label>
        </fieldset>


        <!-- No format to choose: every file comes as it was uploaded. -->
        <div class="flex flex-col gap-1.5 text-xs leading-5 text-ink-600">
          <p class="flex items-start gap-2 text-pretty" data-testid="studio-export-formats">
            <UIcon name="i-heroicons-document-duplicate" class="mt-0.5 h-4 w-4 shrink-0 text-ink-500" aria-hidden="true" />
            {{ t('studio.export.formats_note') }}
          </p>
          <p class="flex items-start gap-2">
            <UIcon name="i-heroicons-table-cells" class="mt-0.5 h-4 w-4 shrink-0 text-ink-500" aria-hidden="true" />
            <span>{{ t('studio.export.report_note') }}</span>
          </p>
        </div>

        <!-- A library larger than one ZIP: numbered parts, each downloaded as soon as it is ready -->
        <div v-if="multipart" class="flex flex-col gap-3" data-testid="studio-export-parts">
          <p class="text-sm leading-6 text-ink-700 text-pretty">
            {{ t('studio.export.parts_note', { parts: formatCount(parts.length, locale), count: formatCount(partSize, locale) }) }}
          </p>
          <div v-if="busy" class="flex flex-col gap-2" role="status">
            <UProgress animation="carousel" size="sm" :aria-label="t('studio.export.preparing')" />
            <p class="text-sm text-ink-700">
              {{ t('studio.export.parts_progress', { ready: formatCount(readyParts.length, locale), parts: formatCount(parts.length, locale) }) }}
            </p>
          </div>
          <p v-else-if="state === 'ready'" class="text-sm font-semibold text-emerald-900" role="status">
            {{ t('studio.export.parts_ready') }}
          </p>
          <ul class="flex flex-col divide-y divide-ink-100 overflow-hidden rounded-xl border border-ink-200">
            <li
              v-for="part in parts"
              :key="part.id"
              class="flex items-center justify-between gap-3 px-4 py-2.5"
              :data-testid="`studio-export-part-${part.part}`"
            >
              <div class="min-w-0">
                <p class="text-sm font-medium text-ink-900">
                  {{ t('studio.export.part', { part: formatCount(part.part, locale), parts: formatCount(part.parts, locale) }) }}
                </p>
                <p class="text-xs text-ink-600">
                  {{ t('studio.export.part_count', { count: formatCount(part.document_count, locale) }, Number(part.document_count ?? 0)) }}
                </p>
              </div>
              <UButton
                v-if="part.status === 'ready' && part.url"
                size="sm"
                color="success"
                variant="soft"
                class="text-green-800"
                icon="i-heroicons-arrow-down-tray"
                :label="t('studio.export.download')"
                :aria-label="t('studio.export.download_part', { part: formatCount(part.part, locale), parts: formatCount(part.parts, locale) })"
                :data-testid="`studio-export-download-${part.part}`"
                @click="download(part)"
              />
              <span v-else-if="part.status === 'failed'" class="text-xs font-medium text-red-700">{{ t('studio.export.part_failed') }}</span>
              <span v-else class="flex items-center gap-1.5 text-xs text-ink-600">
                <UIcon name="i-heroicons-arrow-path" class="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
                {{ t('studio.export.part_preparing') }}
              </span>
            </li>
          </ul>
          <template v-if="!busy">
            <p v-if="readyParts.length" class="text-xs text-ink-600">{{ t('studio.export.expires') }}</p>
            <p
              v-for="line in conversionLines"
              :key="line.key"
              class="text-xs leading-5 text-ink-700 text-pretty"
              :data-testid="`studio-export-${line.key}`"
            >
              {{ t(`studio.export.${line.key}`, { count: formatCount(line.count, locale) }, line.count) }}
            </p>
            <p v-if="state === 'failed'" class="text-sm text-red-700" role="alert">
              {{ error || t('studio.export.parts_failed') }}
            </p>
          </template>
        </div>

        <div v-else-if="busy" class="flex flex-col gap-2" role="status">
          <UProgress animation="carousel" size="sm" :aria-label="t('studio.export.preparing')" />
          <p class="text-sm text-ink-700">{{ t('studio.export.preparing') }}</p>
        </div>

        <div
          v-else-if="state === 'ready'"
          class="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3"
          role="status"
        >
          <div>
            <p class="text-sm font-semibold text-emerald-900">{{ t('studio.export.ready') }}</p>
            <p class="text-xs text-emerald-800">{{ t('studio.export.expires') }}</p>
            <!-- What became of the changed DOC files, each said once, quietly; nothing when all went back as DOC -->
            <p
              v-for="line in conversionLines"
              :key="line.key"
              class="mt-1 text-xs leading-5 text-emerald-800 text-pretty"
              :data-testid="`studio-export-${line.key}`"
            >
              {{ t(`studio.export.${line.key}`, { count: formatCount(line.count, locale) }, line.count) }}
            </p>
          </div>
          <UButton
            color="success"
            class="bg-green-700 hover:bg-green-800"
            icon="i-heroicons-arrow-down-tray"
            :label="t('studio.export.download')"
            data-testid="studio-export-download"
            @click="download()"
          />
        </div>

        <p v-else-if="state === 'failed'" class="text-sm text-red-700" role="alert">
          {{ error || t('studio.export.error') }}
        </p>
      </div>
    </template>

    <template #footer>
      <div class="flex w-full justify-end gap-2">
        <UButton color="neutral" variant="ghost" :label="t('studio.export.close')" @click="isOpen = false" />
        <UButton
          v-if="state === 'ready' || state === 'failed'"
          color="neutral"
          variant="outline"
          :label="t('studio.export.again')"
          @click="reset"
        />
        <UButton
          v-else
          color="primary"
          icon="i-heroicons-archive-box-arrow-down"
          :loading="busy"
          :label="t('studio.export.start')"
          data-testid="studio-export-start"
          @click="start"
        />
      </div>
    </template>
  </UModal>
</template>

<script setup>
/**
 * Downloading documents as one ZIP, with the summary report inside; more
 * forms than one ZIP holds come as numbered ZIPs, each with its own report.
 * Built in the background: closing the dialog does not lose the file, but
 * the link is only shown here, so the dialog says how long it may take.
 */
import { computed, nextTick, ref, watch } from 'vue'
import { useReturnFocus } from '~/composables/studio/useReturnFocus'
import { openDownload, useStudioExport } from '~/composables/studio/useStudioDocuments'
import { count as formatCount } from '~/lib/studio/format'

const props = defineProps({
  open: { type: Boolean, default: false },
  workspaceId: { type: [String, Number], default: null },
  /** `{ kind: 'selected'|'filtered'|'all', count, documentIds?, filter? }` */
  scope: { type: Object, required: true },
})

const emit = defineEmits(['update:open'])

const { t, locale } = useI18n()
const { direction } = useAppDirection()
const { state, job, parts, error, busy, run, reset } = useStudioExport()

const include = ref('current')

const isOpen = computed({
  get: () => props.open,
  set: value => emit('update:open', value),
})

// What opened the export gets the focus back once it closes
const returnFocus = useReturnFocus(() => isOpen.value)

const locked = computed(() => busy.value || state.value === 'ready')

// The button that prepared the file is locked once it is ready: the keyboard goes on to its download
// (left alone, the focus fell back on the dialog itself, ringed all round)
watch(state, (value, previous) => {
  if (value !== 'ready' || previous === 'ready' || typeof document === 'undefined') return
  nextTick(() => document.querySelector('[data-testid="studio-export-download"], [data-testid^="studio-export-download-"]')?.focus())
})
/** More than one ZIP: the library is larger than one holds. */
const multipart = computed(() => parts.value.length > 1)
const readyParts = computed(() => parts.value.filter(part => part.status === 'ready' && part.url))
/** Every part but the last is full, so the first says how many forms one ZIP holds. */
const partSize = computed(() => Number(parts.value[0]?.document_count ?? 0))
/** The changed DOC files that did not simply go back as DOC: kept as DOCX, not converted, or converted with a layout to check. */
const conversionLines = computed(() => ['kept_docx', 'conversion_failed', 'converted_with_note']
  .map(key => ({ key, count: parts.value.reduce((sum, part) => sum + Number(part?.[key] ?? 0), 0) }))
  .filter(line => line.count > 0))

const includeOptions = computed(() => [
  { value: 'current', label: t('studio.export.include.current'), hint: t('studio.export.include.current_hint') },
  { value: 'original', label: t('studio.export.include.original'), hint: t('studio.export.include.original_hint') },
])

const scopeLabel = computed(() => {
  const count = props.scope?.count ?? 0
  const formatted = formatCount(count, locale.value)
  if (props.scope?.kind === 'answer') return t('studio.export.scope_answer', { count: formatted }, count)
  if (props.scope?.kind === 'selected') return t('studio.export.scope_selected', { count: formatted }, count)
  if (props.scope?.kind === 'filtered') return count ? t('studio.export.scope_filtered', { count: formatted }, count) : t('studio.export.scope_filtered_any')
  return t('studio.export.scope_all', { count: formatted }, count)
})

function start() {
  if (!props.workspaceId) return
  // Every file in its own format: no list of formats is sent.
  const payload = { include: include.value }
  if (props.scope?.kind === 'selected' || props.scope?.kind === 'answer') payload.document_ids = [...(props.scope.documentIds ?? [])]
  if (props.scope?.kind === 'filtered') payload.filter = { ...(props.scope.filter ?? {}) }
  run(props.workspaceId, payload)
}

function download(part = job.value) {
  openDownload(part?.url, part?.filename)
}
</script>
