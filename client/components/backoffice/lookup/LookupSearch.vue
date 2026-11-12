<template>
  <div class="space-y-4">
    <form
      role="search"
      class="space-y-2"
      data-backoffice-action="search"
      :aria-label="t('admin.backoffice.lookup.search_label')"
      @submit.prevent="$emit('submit')"
    >
      <label
        :for="inputId"
        class="block text-sm font-medium text-neutral-700 dark:text-neutral-200"
      >
        {{ t('admin.backoffice.lookup.search_label') }}
      </label>
      <div class="flex flex-col gap-2 sm:flex-row">
        <UInput
          :id="inputId"
          ref="inputRef"
          :model-value="modelValue"
          :dir="fieldDir(modelValue)"
          class="w-full sm:flex-1"
          size="lg"
          icon="i-heroicons-magnifying-glass"
          autocomplete="off"
          spellcheck="false"
          :placeholder="t('admin.backoffice.lookup.search_placeholder')"
          :aria-describedby="`${inputId}-help ${inputId}-status`"
          data-testid="lookup-search-input"
          @update:model-value="$emit('update:modelValue', $event)"
          @keydown.down.prevent="focusFirstResult"
        />
        <UButton
          type="submit"
          size="lg"
          icon="i-heroicons-magnifying-glass"
          :loading="busy"
          :disabled="busy"
          class="justify-center sm:w-auto"
          data-testid="lookup-search-submit"
        >
          {{ t('admin.backoffice.lookup.search_submit') }}
        </UButton>
      </div>
      <p
        :id="`${inputId}-help`"
        class="text-xs text-neutral-500"
      >
        {{ t('admin.backoffice.lookup.search_help') }}
      </p>
    </form>

    <!--
      Single live region for the whole search. Results appear without any
      navigation, so a screen-reader user otherwise gets no signal at all that
      the page changed under them.
    -->
    <p
      :id="`${inputId}-status`"
      class="sr-only"
      role="status"
      aria-live="polite"
      data-testid="lookup-search-status"
    >
      {{ statusMessage }}
    </p>

    <div
      v-if="error"
      class="rounded-lg border border-rose-200 bg-rose-50 p-4 dark:border-rose-900 dark:bg-rose-950/30"
      role="alert"
      data-testid="lookup-search-error"
    >
      <div class="flex items-start gap-3">
        <UIcon
          name="i-heroicons-exclamation-triangle"
          class="mt-0.5 size-5 shrink-0 text-rose-600 dark:text-rose-400"
          aria-hidden="true"
        />
        <div class="min-w-0 space-y-2">
          <p class="text-sm text-rose-800 dark:text-rose-200">
            {{ error }}
          </p>
          <UButton
            size="sm"
            color="error"
            variant="outline"
            icon="i-heroicons-arrow-path"
            :loading="busy"
            @click="$emit('submit')"
          >
            {{ t('admin.backoffice.lookup.panel_retry') }}
          </UButton>
        </div>
      </div>
    </div>

    <div
      v-else-if="busy"
      class="space-y-2"
      data-testid="lookup-search-loading"
    >
      <USkeleton
        v-for="index in 3"
        :key="index"
        class="h-14 rounded-lg"
      />
    </div>

    <div
      v-else-if="showNoResults"
      class="rounded-lg border border-dashed border-neutral-200 p-8 text-center dark:border-neutral-800"
      data-testid="lookup-search-empty"
    >
      <UIcon
        name="i-heroicons-user-circle"
        class="mx-auto size-8 text-neutral-300 dark:text-neutral-600"
        aria-hidden="true"
      />
      <p class="mt-3 text-sm font-medium text-neutral-700 dark:text-neutral-200">
        {{ t('admin.backoffice.lookup.no_results_title', { term: query }) }}
      </p>
      <p class="mt-1 text-sm text-neutral-500">
        {{ t('admin.backoffice.lookup.no_results_hint') }}
      </p>
    </div>

    <div
      v-else-if="results.length"
      class="space-y-2"
    >
      <div class="flex flex-wrap items-baseline justify-between gap-2">
        <h3 class="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
          {{ t('admin.backoffice.lookup.results_title') }}
        </h3>
        <p class="text-xs text-neutral-500">
          {{ truncated
            ? t('admin.backoffice.lookup.results_truncated', { shown: results.length, total })
            : t('admin.backoffice.lookup.results_count', { total }) }}
        </p>
      </div>

      <ul
        class="divide-y divide-neutral-200 overflow-hidden rounded-lg border border-neutral-200 dark:divide-neutral-800 dark:border-neutral-800"
        data-testid="lookup-search-results"
      >
        <li
          v-for="(candidate, index) in results"
          :key="candidate.id"
        >
          <button
            :ref="(element) => setResultRef(element, index)"
            type="button"
            class="flex w-full items-center gap-3 px-3 py-2.5 text-start transition-colors hover:bg-neutral-50 focus:outline-none focus-visible:bg-neutral-50 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary-500 disabled:cursor-not-allowed disabled:opacity-60 dark:hover:bg-neutral-800/60 dark:focus-visible:bg-neutral-800/60"
            :disabled="candidate.is_admin"
            :aria-describedby="candidate.is_admin ? `${inputId}-admin-${candidate.id}` : undefined"
            data-testid="lookup-result"
            :data-user-id="candidate.id"
            @click="$emit('select', candidate)"
            @keydown.down.prevent="focusResult(index + 1)"
            @keydown.up.prevent="focusResult(index - 1)"
          >
            <UIcon
              :name="candidate.is_blocked ? 'i-heroicons-no-symbol' : 'i-heroicons-user-circle'"
              class="size-5 shrink-0"
              :class="candidate.is_blocked ? 'text-rose-500' : 'text-neutral-400'"
              aria-hidden="true"
            />
            <span class="min-w-0 flex-1">
              <span class="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span class="truncate text-sm font-medium text-neutral-900 dark:text-neutral-100">
                  {{ candidate.name || t('admin.backoffice.lookup.unnamed') }}
                </span>
                <UBadge
                  v-if="candidate.is_blocked"
                  color="error"
                  variant="subtle"
                  size="sm"
                >{{ t('admin.backoffice.lookup.badge_blocked') }}</UBadge>
                <UBadge
                  v-if="!candidate.is_verified"
                  color="warning"
                  variant="subtle"
                  size="sm"
                >{{ t('admin.backoffice.lookup.badge_unverified') }}</UBadge>
                <UBadge
                  v-if="candidate.is_admin"
                  color="neutral"
                  variant="subtle"
                  size="sm"
                >{{ t('admin.backoffice.lookup.badge_admin') }}</UBadge>
              </span>
              <!--
                Latin address and numeric id inside a Hebrew layout: both are
                LTR runs and both need `dir` or the punctuation migrates to the
                wrong end of the string.
              -->
              <span class="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-neutral-500">
                <span
                  class="truncate font-mono"
                  dir="ltr"
                >{{ candidate.email }}</span>
                <span
                  class="font-mono"
                  dir="ltr"
                >#{{ candidate.id }}</span>
                <BackofficeUserPhone
                  :user="candidate"
                  plain
                />
                <span v-if="candidate.created_at">{{ t('admin.backoffice.lookup.joined_on', { date: formatDate(candidate.created_at) }) }}</span>
              </span>
            </span>
            <span
              v-if="candidate.is_admin"
              :id="`${inputId}-admin-${candidate.id}`"
              class="shrink-0 text-xs text-neutral-500"
            >{{ t('admin.backoffice.lookup.admin_not_openable') }}</span>
            <UIcon
              v-else
              name="i-heroicons-chevron-left"
              class="size-4 shrink-0 text-neutral-400 rtl:rotate-0 ltr:rotate-180"
              aria-hidden="true"
            />
          </button>
        </li>
      </ul>
    </div>

    <slot v-else />
  </div>
</template>

<script setup>
import BackofficeUserPhone from '~/components/backoffice/BackofficeUserPhone.vue'
import { computed, nextTick, ref, useId } from 'vue'
import { formatDateTime } from '~/lib/utils.js'
import { fieldDir } from '~/lib/bidi.js'

/**
 * The search box and its chooser.
 *
 * Two things this fixes outright. An ambiguous term now lists every candidate
 * instead of silently resolving to whichever row the database returned first —
 * "dana" matching two customers used to open one of them with no indication
 * that the other existed. And admin accounts, which `fetch-user` refuses to
 * open, are shown disabled with the reason attached rather than failing after
 * the click.
 */
const props = defineProps({
  modelValue: { type: String, default: '' },
  /** The term the currently displayed results belong to. */
  query: { type: String, default: '' },
  results: { type: Array, default: () => [] },
  total: { type: Number, default: 0 },
  truncated: { type: Boolean, default: false },
  busy: { type: Boolean, default: false },
  error: { type: String, default: '' },
  /** True once a search has completed at least once. */
  searched: { type: Boolean, default: false },
})

defineEmits(['update:modelValue', 'submit', 'select'])

const { t, locale } = useI18n()

const inputId = useId()
const inputRef = ref(null)
const resultRefs = ref([])

const showNoResults = computed(() => props.searched && !props.results.length && !props.busy)

const statusMessage = computed(() => {
  if (props.busy) return t('admin.backoffice.lookup.status_searching')
  if (props.error) return props.error
  if (!props.searched) return ''
  if (!props.results.length) return t('admin.backoffice.lookup.status_no_results', { term: props.query })
  return t('admin.backoffice.lookup.status_results', { count: props.results.length, total: props.total })
})

function setResultRef(element, index) {
  if (element) resultRefs.value[index] = element
  else delete resultRefs.value[index]
}

function focusResult(index) {
  const target = resultRefs.value[index]
  if (target) target.focus()
  else if (index < 0) inputRef.value?.$el?.querySelector('input')?.focus()
}

async function focusFirstResult() {
  await nextTick()
  focusResult(0)
}

function formatDate(value) {
  return formatDateTime(value, locale.value, { year: 'numeric', month: 'short', day: 'numeric' })
}

defineExpose({
  focus: () => inputRef.value?.$el?.querySelector('input')?.focus(),
})
</script>
