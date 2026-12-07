<template>
  <section
    class="space-y-4"
    data-tour="bulk-review"
  >
    <div class="min-w-0">
      <h2 class="text-lg font-semibold text-ink-900">
        {{ $t('bulk_send.step_review.title') }}
      </h2>
      <p class="mt-1 text-sm text-ink-500">
        {{ mode === 'fill'
          ? $t('bulk_send.step_review.subtitle_fill')
          : $t('bulk_send.step_review.subtitle') }}
      </p>
    </div>

    <!--
      Repeated here because the mapping was confirmed two steps ago and this is
      the screen with the send button on it. When the values are a package and
      a price, "which columns are being written onto these contracts" is the
      last thing worth seeing before five hundred of them go out.
    -->
    <div
      v-if="valueColumns.length"
      class="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl border border-brand-200 bg-brand-50/50 px-3 py-2"
      data-testid="bulk-review-mapping"
    >
      <UIcon
        name="i-heroicons-sparkles"
        class="h-4 w-4 shrink-0 text-brand-600"
        aria-hidden="true"
      />
      <span class="text-xs font-medium text-brand-900">
        {{ $t('bulk_send.step_review.value_columns') }}
      </span>
      <UBadge
        v-for="field in valueColumns"
        :key="field.id"
        color="primary"
        variant="subtle"
        size="sm"
        :label="field.name || field.id"
      />
    </div>

    <UFormField
      :label="$t('bulk_send.name')"
      :help="$t('bulk_send.step_review.name_help')"
    >
      <UInput
        :model-value="name"
        :dir="fieldDir(name)"
        size="lg"
        class="w-full"
        :placeholder="$t('bulk_send.name_placeholder')"
        data-testid="bulk-name"
        @update:model-value="emit('update:name', $event)"
      />
    </UFormField>

    <!--
      What the list lost on the way in, said out loud. A batch that quietly
      addresses 38 people when 40 were selected is the kind of thing an owner
      only discovers when two of them never mention the document. With the
      row check below, rows it lists are not counted twice: these are only
      the address-book picks it merged or could not use.
    -->
    <div
      v-if="estimate && (removedDuplicates || removedInvalid)"
      class="flex flex-wrap gap-2"
    >
      <UBadge
        v-if="removedDuplicates"
        color="neutral"
        variant="subtle"
        icon="i-heroicons-document-duplicate"
        :label="$t('bulk_send.step_review.duplicates_removed', { count: removedDuplicates }, removedDuplicates)"
      />
      <UBadge
        v-if="removedInvalid"
        color="warning"
        variant="subtle"
        icon="i-heroicons-exclamation-triangle"
        :label="$t('bulk_send.step_review.invalid_removed', { count: removedInvalid }, removedInvalid)"
      />
    </div>

    <!--
      Kept mounted while a fresh check loads, so a filter the sender chose
      survives it; the previous verdict dims until the new one lands.
    -->
    <div
      v-if="estimate?.preflight"
      class="t-fast"
      :class="{ 'opacity-60': loading }"
      :aria-busy="loading ? 'true' : 'false'"
    >
      <BulkSendRowCheck
        ref="rowCheck"
        :preflight="estimate.preflight"
        :value-columns="valueColumns"
        :source-text="sourceText"
        :form-slug="formSlug"
      />
    </div>

    <div
      v-else
      class="overflow-hidden rounded-xl border border-ink-200 bg-white"
    >
      <div class="flex items-center justify-between gap-3 border-b border-ink-100 bg-ink-50/60 px-4 py-2.5">
        <h3 class="text-sm font-medium text-ink-900">
          {{ estimate
            ? $t('bulk_send.step_review.list_title', { count: estimate.recipients }, estimate.recipients)
            : $t('bulk_send.step_review.list_loading') }}
        </h3>

        <UInput
          v-if="preview.length > 8"
          v-model="filter"
          :dir="fieldDir(filter)"
          size="xs"
          icon="i-heroicons-magnifying-glass"
          :placeholder="$t('bulk_send.step_review.filter')"
          :aria-label="$t('bulk_send.step_review.filter')"
          class="w-36 sm:w-52"
        />
      </div>

      <div
        v-if="loading"
        class="space-y-2 p-4"
        aria-busy="true"
      >
        <USkeleton
          v-for="n in 4"
          :key="n"
          class="h-10 w-full rounded-lg"
        />
      </div>

      <p
        v-else-if="!preview.length"
        class="px-4 py-10 text-center text-sm text-ink-500"
      >
        {{ $t('bulk_send.step_review.empty') }}
      </p>

      <p
        v-else-if="!filtered.length"
        class="px-4 py-10 text-center text-sm text-ink-500"
      >
        {{ $t('bulk_send.step_review.no_matches') }}
      </p>

      <!--
        Capped and scrolled rather than paginated. The purpose here is
        recognition — spotting the supplier who left last year, or that the
        CEO is on the list — and that is done by skimming, not by paging.
      -->
      <ul
        v-else
        class="max-h-80 divide-y divide-ink-100 overflow-y-auto"
        data-testid="bulk-review-list"
      >
        <li
          v-for="(recipient, index) in filtered"
          :key="`${recipient.email}-${index}`"
          class="flex items-start gap-3 px-4 py-2.5"
        >
          <span
            class="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand-50 text-xs font-semibold uppercase text-brand-700"
            aria-hidden="true"
          >{{ initials(recipient) }}</span>

          <span class="min-w-0 flex-1">
            <span
              v-if="recipient.name"
              class="block truncate text-sm text-ink-900"
            >{{ recipient.name }}</span>
            <span
              class="block truncate text-xs text-ink-500"
              dir="ltr"
              :style="{ textAlign: isRtl ? 'right' : 'left' }"
            >{{ recipient.email }}</span>

            <!--
              The amounts and package names this person's own copy will carry.
              An agreement is signed on these, and a column that shifted by one
              looks exactly like a column that did not until somebody reads it
              back against the name next to it.
            -->
            <span
              v-if="valuesFor(recipient).length"
              class="mt-1 flex flex-wrap items-center gap-1"
              data-testid="bulk-review-recipient-values"
            >
              <span
                v-for="value in valuesFor(recipient)"
                :key="value.id"
                class="inline-flex max-w-full items-baseline gap-1 rounded-md bg-ink-50 px-1.5 py-0.5 text-xs text-ink-600"
              >
                <span class="shrink-0 text-ink-500">{{ value.label }}</span>
                <span class="truncate font-medium text-ink-800">{{ value.value }}</span>
              </span>
            </span>
          </span>
        </li>
      </ul>

      <!--
        The caveat is loudest while filtering, not quietest. The preview is
        capped, so a search that finds nothing has two possible meanings and
        only one of them is "that person is not on the list".
      -->
      <p
        v-if="estimate?.preview_truncated"
        class="border-t border-ink-100 bg-ink-50/60 px-4 py-2 text-xs text-ink-500"
      >
        {{ filter
          ? $t('bulk_send.step_review.search_scope', { count: preview.length })
          : $t('bulk_send.step_review.truncated', { count: estimate.recipients - preview.length }, estimate.recipients - preview.length) }}
      </p>
    </div>
  </section>
</template>

<script setup>
/**
 * The list, before it is committed to.
 *
 * The names come from the server's own resolution rather than being rebuilt
 * here from the selected sources: the union and its deduplication happen
 * there, so any list assembled in the browser would be a different list from
 * the one that actually goes out — which is precisely the mistake this screen
 * exists to catch.
 */
import { ref, computed } from 'vue'
import { fieldDir } from '~/lib/bidi.js'
import BulkSendRowCheck from '~/components/bulk-send/BulkSendRowCheck.vue'

const props = defineProps({
  name: { type: String, default: '' },
  estimate: { type: Object, default: null },
  loading: { type: Boolean, default: false },
  // See BulkSendFormStep: added after the fact, so an omitted `mode` has to
  // keep meaning what it meant before the prop existed.
  mode: { type: String, default: 'sign' },
  // The form fields an uploaded spreadsheet was found to carry values for.
  valueColumns: { type: Array, default: () => [] },
  // The pasted or uploaded import as it was checked, for the row check's
  // file of rows to fix.
  sourceText: { type: String, default: '' },
  formSlug: { type: String, default: null },
})

const emit = defineEmits(['update:name'])

const { isRtl } = useAppDirection()

const rowCheck = ref(null)

// For the action bar, when the check refuses every document: the way to the
// first problem, from the place that said "no".
defineExpose({
  focusFirstError: () => rowCheck.value?.focusFirstError?.(),
})

const filter = ref('')

const preview = computed(() => props.estimate?.preview ?? [])

// The row check lists every sheet row it holds back, so beside it only the
// address-book losses still need saying.
const removedDuplicates = computed(() => props.estimate?.preflight
  ? (props.estimate.preflight.merged_count ?? 0)
  : (props.estimate?.duplicates_removed ?? 0))

const removedInvalid = computed(() => props.estimate?.preflight
  ? (props.estimate.preflight.invalid_contact_count ?? 0)
  : (props.estimate?.invalid_removed ?? 0))

const filtered = computed(() => {
  const term = filter.value.trim().toLowerCase()

  if (!term) return preview.value

  return preview.value.filter((recipient) =>
    `${recipient.name ?? ''} ${recipient.email ?? ''}`.toLowerCase().includes(term),
  )
})

// Field ids are what travels; the owner named the question and should see
// that name. Falls back to the id rather than hiding the value, because a
// value nobody can account for is the thing worth showing most.
const valueLabels = computed(() => {
  const labels = new Map()

  props.valueColumns.forEach((field) => {
    if (field?.id) labels.set(field.id, field.name || field.id)
  })

  return labels
})

const valuesFor = (recipient) =>
  Object.entries(recipient?.prefill ?? {})
    .filter(([, value]) => value !== null && value !== undefined && `${value}` !== '')
    .map(([id, value]) => ({
      id,
      label: valueLabels.value.get(id) ?? id,
      value: Array.isArray(value) ? value.join(', ') : `${value}`,
    }))

const initials = (recipient) => {
  const source = (recipient.name || recipient.email || '').trim()

  if (!source) return '?'

  const parts = source.split(/[\s.@_-]+/).filter(Boolean)

  return (parts.length > 1 ? `${parts[0][0]}${parts[1][0]}` : source.slice(0, 2))
}
</script>
