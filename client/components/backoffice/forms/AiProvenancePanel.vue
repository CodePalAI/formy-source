<template>
  <div class="space-y-4">
    <!--
      The verdict leads because it is the question the operator arrived with,
      and because the old panel answered it by implication: an empty list read
      as "built by hand" when it meant "no record was kept". Each verdict states
      its own evidence, so "unproven" can never be mistaken for either answer.
    -->
    <div
      data-testid="ai-verdict"
      class="flex flex-wrap items-start gap-x-4 gap-y-3 rounded-xl border p-4"
      :class="verdictMeta.shell"
    >
      <span
        class="flex size-10 shrink-0 items-center justify-center rounded-lg"
        :class="verdictMeta.badge"
      >
        <UIcon
          :name="verdictMeta.icon"
          class="size-5"
          aria-hidden="true"
        />
      </span>
      <div class="min-w-0 flex-1">
        <p
          class="text-sm font-semibold"
          :class="verdictMeta.title"
        >
          {{ verdictMeta.label }}
        </p>
        <p class="mt-0.5 text-xs leading-5 text-neutral-600 dark:text-neutral-400">
          {{ verdictMeta.description }}
        </p>
        <dl
          v-if="countRows.length"
          class="mt-3 flex flex-wrap gap-x-5 gap-y-2"
        >
          <div
            v-for="count in countRows"
            :key="count.key"
            class="min-w-0"
          >
            <dt class="text-xs text-neutral-500">
              {{ count.label }}
            </dt>
            <dd
              class="font-mono text-sm font-semibold text-neutral-900 dark:text-neutral-100"
              dir="ltr"
              :data-testid="`ai-count-${count.key}`"
            >
              {{ formatRecordNumber(count.value) }}
            </dd>
          </div>
        </dl>
      </div>
    </div>

    <!--
      Where the blocks came from when they did not come from a prompt on this
      form. A copy inherits its source's wording and its source's history, and
      without this line it reports itself as hand-written.
    -->
    <div
      v-if="lineage.copied_from"
      data-testid="ai-lineage-parent"
      class="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border border-neutral-200 bg-neutral-50 px-3 py-2 text-sm dark:border-neutral-800 dark:bg-neutral-900"
    >
      <UIcon
        name="i-heroicons-document-duplicate"
        class="size-4 shrink-0 text-neutral-400"
        aria-hidden="true"
      />
      <span class="text-neutral-600 dark:text-neutral-400">{{ t('admin.backoffice.form_view.ai_copied_from') }}</span>
      <NuxtLink
        :to="`/admin/forms/${lineage.copied_from.slug}`"
        class="min-w-0 truncate font-medium text-primary-600 hover:underline dark:text-primary-400"
      >
        {{ lineage.copied_from.title || t('admin.backoffice.forms.untitled') }}
      </NuxtLink>
      <UBadge
        v-if="lineage.copied_from.deleted"
        color="error"
        variant="subtle"
        size="sm"
      >
        {{ t('admin.backoffice.forms.status_deleted') }}
      </UBadge>
      <span
        v-if="lineage.copied_from.ai_completions"
        class="text-xs text-neutral-500"
      >{{ t('admin.backoffice.form_view.ai_copied_from_history', { count: lineage.copied_from.ai_completions }) }}</span>
    </div>

    <div
      v-if="lineage.copies.length"
      data-testid="ai-lineage-copies"
      class="rounded-lg border border-neutral-200 px-3 py-2 dark:border-neutral-800"
    >
      <p class="text-xs text-neutral-500">
        {{ t('admin.backoffice.form_view.ai_copies', { count: lineage.copies_total }) }}
      </p>
      <ul class="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-sm">
        <li
          v-for="copy in lineage.copies"
          :key="copy.id"
          class="min-w-0"
        >
          <NuxtLink
            :to="`/admin/forms/${copy.slug}`"
            class="text-primary-600 hover:underline dark:text-primary-400"
          >
            {{ copy.title || t('admin.backoffice.forms.untitled') }}
          </NuxtLink>
        </li>
      </ul>
    </div>

    <AiCompletionList
      v-if="items.length"
      data-testid="ai-prompt-history"
      :items="items"
      :show-full="showFull"
      :chronological="showFull"
    />
    <p
      v-else
      data-testid="ai-prompts-empty"
      class="rounded-lg border border-dashed border-neutral-300 p-6 text-center text-sm text-neutral-500 dark:border-neutral-700"
    >
      {{ t('admin.backoffice.form_view.ai_prompts_empty') }}
    </p>

    <p
      v-if="!showFull && total > items.length"
      class="text-xs text-neutral-500"
    >
      {{ t('admin.backoffice.form_view.ai_prompts_truncated', {
        shown: formatRecordNumber(items.length),
        total: formatRecordNumber(total),
      }) }}
    </p>

    <!--
      Leads, kept visibly apart from the history above. These are AI requests
      from this form's own lifetime, by people who can reach it, that share no
      block with it: enough for an operator to follow, never enough to say the
      form was built with AI. Collapsed by default so the record reads as what
      is known before it reads as what is suspected.
    -->
    <section
      v-if="candidates.length"
      data-testid="ai-candidates"
      class="rounded-xl border border-dashed border-amber-300 bg-amber-50/40 dark:border-amber-800/60 dark:bg-amber-950/20"
    >
      <button
        type="button"
        class="flex w-full items-start gap-3 rounded-xl px-4 py-3 text-start outline-none focus-visible:ring-2 focus-visible:ring-primary-500"
        :aria-expanded="showCandidates"
        :aria-controls="showCandidates ? 'ai-candidate-list' : undefined"
        data-testid="ai-candidates-toggle"
        @click="showCandidates = !showCandidates"
      >
        <UIcon
          name="i-heroicons-question-mark-circle"
          class="mt-0.5 size-5 shrink-0 text-amber-600 dark:text-amber-400"
          aria-hidden="true"
        />
        <span class="min-w-0 flex-1">
          <span class="block text-sm font-semibold text-amber-900 dark:text-amber-200">
            {{ t('admin.backoffice.form_view.ai_candidates_title', { count: candidates.length }) }}
          </span>
          <span class="mt-0.5 block text-xs leading-5 text-amber-800/90 dark:text-amber-300/80">
            {{ t('admin.backoffice.form_view.ai_candidates_body', { count: leadWindowHours, hours: leadWindowHours }) }}
          </span>
        </span>
        <UIcon
          :name="showCandidates ? 'i-heroicons-chevron-up' : 'i-heroicons-chevron-down'"
          class="mt-0.5 size-4 shrink-0 text-amber-700 dark:text-amber-400"
          aria-hidden="true"
        />
      </button>
      <div
        v-if="showCandidates"
        id="ai-candidate-list"
        class="px-3 pb-3"
      >
        <AiCompletionList :items="candidates" />
      </div>
    </section>
  </div>
</template>

<script setup>
import { computed, ref } from 'vue'
import { formatRecordNumber } from '~/lib/backoffice/forms.js'
import AiCompletionList from './AiCompletionList.vue'

const props = defineProps({
  ai: {
    type: Object,
    default: () => ({}),
  },
  lineage: {
    type: Object,
    default: () => ({}),
  },
  showFull: {
    type: Boolean,
    default: false,
  },
})

const { t } = useI18n()

const showCandidates = ref(false)

const items = computed(() => (Array.isArray(props.ai?.items) ? props.ai.items : []))
const candidates = computed(() => (Array.isArray(props.ai?.candidates) ? props.ai.candidates : []))
const total = computed(() => Number(props.ai?.total || 0))
const leadWindowHours = computed(() => Number(props.ai?.lead_window_hours ?? 1))

const lineage = computed(() => ({
  copied_from: props.lineage?.copied_from || null,
  copies: Array.isArray(props.lineage?.copies) ? props.lineage.copies : [],
  copies_total: Number(props.lineage?.copies_total || 0),
}))

/**
 * Only the grades that actually occur are named.
 *
 * A row of three zeroes teaches the reader the vocabulary of a system they are
 * not currently looking at, and buries the one number that matters.
 */
const countRows = computed(() => {
  const counts = props.ai?.counts || {}

  return [
    { key: 'linked', label: t('admin.backoffice.form_view.ai_count_linked'), value: Number(counts.linked || 0) },
    { key: 'matched', label: t('admin.backoffice.form_view.ai_count_matched'), value: Number(counts.matched || 0) },
    { key: 'targeted', label: t('admin.backoffice.form_view.ai_count_targeted'), value: Number(counts.targeted || 0) },
    { key: 'possible', label: t('admin.backoffice.form_view.ai_count_possible'), value: Number(counts.possible || 0) },
  ].filter((row) => row.value > 0)
})

const VERDICTS = {
  confirmed: {
    icon: 'i-heroicons-sparkles',
    shell: 'border-primary-200 bg-primary-50/60 dark:border-primary-900 dark:bg-primary-950/30',
    badge: 'bg-primary-100 text-primary-700 dark:bg-primary-900/60 dark:text-primary-300',
    title: 'text-primary-900 dark:text-primary-200',
  },
  // AI provably ran against this form and none of its output is here. A real
  // state of its own, not a weaker `confirmed`: it is the honest answer for a
  // failed generation, a chat turn that changed nothing, and output since
  // deleted, and rounding it up would credit the model for a form it never
  // wrote.
  assisted: {
    icon: 'i-heroicons-wrench-screwdriver',
    shell: 'border-sky-200 bg-sky-50/60 dark:border-sky-900 dark:bg-sky-950/30',
    badge: 'bg-sky-100 text-sky-700 dark:bg-sky-900/60 dark:text-sky-300',
    title: 'text-sky-900 dark:text-sky-200',
  },
  unproven: {
    icon: 'i-heroicons-question-mark-circle',
    shell: 'border-amber-200 bg-amber-50/60 dark:border-amber-900 dark:bg-amber-950/30',
    badge: 'bg-amber-100 text-amber-700 dark:bg-amber-900/60 dark:text-amber-300',
    title: 'text-amber-900 dark:text-amber-200',
  },
  none: {
    icon: 'i-heroicons-pencil-square',
    shell: 'border-neutral-200 bg-neutral-50 dark:border-neutral-800 dark:bg-neutral-900',
    badge: 'bg-neutral-100 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300',
    title: 'text-neutral-900 dark:text-neutral-100',
  },
}

const verdictMeta = computed(() => {
  const verdict = VERDICTS[props.ai?.verdict] ? props.ai.verdict : 'none'

  return {
    ...VERDICTS[verdict],
    label: t(`admin.backoffice.form_view.ai_verdict_${verdict}`),
    description: t(`admin.backoffice.form_view.ai_verdict_${verdict}_body`),
  }
})
</script>
