<!--
  Rows for the form's batch fill list, read out of a list the owner gave the
  assistant.

  A proposal and nothing more. The assistant creates no response and sends
  nothing; this card shows the rows exactly as the list would hold them, says
  what will not be carried, and adds them to the list, or replaces the list
  with them, only when the owner presses one of its two buttons. Creating the
  responses happens on the "מילוי מרוכז" tab, after its own check and
  confirmation.
-->
<template>
  <div
    class="mt-2.5 rounded-xl border border-ink-200 bg-white p-3"
    data-testid="ai-chat-batch-fill"
  >
    <div class="flex items-start gap-2">
      <span
        class="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-brand-50 text-brand-700"
        aria-hidden="true"
      >
        <UIcon
          name="i-heroicons-queue-list"
          class="h-3.5 w-3.5"
        />
      </span>
      <div class="min-w-0 flex-1">
        <p class="text-sm font-semibold leading-5 text-ink-900">
          {{ t('editor.ai_chat.batch_fill.title', { count: proposal.rows.length }, proposal.rows.length) }}
        </p>
        <p class="text-xs leading-5 text-ink-600">
          {{ t('editor.ai_chat.batch_fill.not_saved') }}
        </p>
      </div>
    </div>

    <div class="mt-2 max-h-56 overflow-auto rounded-lg border border-ink-100">
      <table class="min-w-full border-collapse text-xs">
        <thead class="sticky top-0 bg-surface-muted">
          <tr>
            <th
              v-for="field in proposal.fields"
              :key="field.id"
              scope="col"
              class="whitespace-nowrap border-b border-ink-100 px-2 py-1.5 text-start font-medium text-ink-600"
            >
              {{ field.name }}
              <span
                v-if="proposal.newColumns.includes(field.id) && proposal.list.exists"
                class="ms-1 rounded bg-brand-50 px-1 text-brand-700"
              >{{ t('editor.ai_chat.batch_fill.new_column') }}</span>
            </th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="(row, index) in shownRows"
            :key="row.key || index"
          >
            <td
              v-for="field in proposal.fields"
              :key="field.id"
              class="max-w-40 truncate border-b border-ink-100/70 px-2 py-1.5 text-ink-800"
            >
              <span class="inline-flex max-w-full items-center gap-1">
                <BatchFillValue
                  :field="field"
                  :value="row.values[field.id]"
                  truncate
                />
                <UIcon
                  v-if="row.problems[field.id]"
                  name="i-heroicons-exclamation-triangle"
                  class="size-3.5 shrink-0 text-amber-700"
                  :aria-label="t(`batch_fill.problems.${row.problems[field.id]}`)"
                  :title="t(`batch_fill.problems.${row.problems[field.id]}`)"
                />
              </span>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <p
      v-if="proposal.rows.length > shownRows.length"
      class="mt-1 text-xs text-ink-500"
    >
      {{ t('editor.ai_chat.batch_fill.more_rows', { count: proposal.rows.length - shownRows.length }, proposal.rows.length - shownRows.length) }}
    </p>

    <ul
      v-if="notices.length"
      class="mt-2 space-y-1 text-xs leading-5"
    >
      <li
        v-for="notice in notices"
        :key="notice.code"
        class="flex items-start gap-1.5"
        :data-testid="`ai-chat-batch-fill-notice-${notice.code}`"
      >
        <UIcon
          :name="notice.warning ? 'i-heroicons-exclamation-triangle' : 'i-heroicons-information-circle'"
          class="mt-0.5 h-3.5 w-3.5 shrink-0"
          :class="notice.warning ? 'text-amber-600' : 'text-ink-400'"
          aria-hidden="true"
        />
        <span :class="notice.warning ? 'text-amber-800' : 'text-ink-600'">{{ notice.text }}</span>
      </li>
    </ul>

    <div
      v-if="done"
      class="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm"
      role="status"
    >
      <span class="inline-flex items-center gap-1 font-medium text-green-700">
        <UIcon
          name="i-heroicons-check-circle"
          class="size-4"
          aria-hidden="true"
        />
        {{ done === 'replaced'
          ? t('editor.ai_chat.batch_fill.replaced', { count: proposal.rows.length }, proposal.rows.length)
          : t('editor.ai_chat.batch_fill.added', { count: proposal.rows.length }, proposal.rows.length) }}
      </span>
      <NuxtLink
        v-if="proposal.path"
        :to="proposal.path"
        class="font-medium text-brand-700 underline underline-offset-4"
      >{{ t('editor.ai_chat.batch_fill.open_tab') }}</NuxtLink>
    </div>

    <template v-else>
      <p
        v-if="error"
        class="mt-2 text-xs text-red-700"
        role="alert"
      >
        {{ error }}
      </p>
      <div
        v-if="confirmingReplace"
        class="mt-3 rounded-lg bg-amber-50 p-2.5 text-xs text-amber-900"
        role="alert"
      >
        <p>{{ t('editor.ai_chat.batch_fill.replace_question', { count: proposal.list.rows }, proposal.list.rows) }}</p>
        <div class="mt-2 flex flex-wrap gap-2">
          <UButton
            color="error"
            size="sm"
            :loading="busy === 'replace'"
            :disabled="disabled || !!busy"
            :label="t('editor.ai_chat.batch_fill.replace_confirm')"
            @click="save(true)"
          />
          <UButton
            color="neutral"
            variant="outline"
            size="sm"
            :disabled="!!busy"
            :label="t('editor.ai_chat.batch_fill.keep_list')"
            @click="confirmingReplace = false"
          />
        </div>
      </div>
      <div
        v-else
        class="mt-3 flex flex-wrap items-center gap-2"
      >
        <UButton
          color="primary"
          size="sm"
          icon="i-heroicons-plus"
          :loading="busy === 'add'"
          :disabled="disabled || !!busy"
          :label="t('editor.ai_chat.batch_fill.add')"
          data-testid="ai-chat-batch-fill-add"
          @click="save(false)"
        />
        <UButton
          v-if="proposal.list.exists && proposal.list.rows > 0"
          color="neutral"
          variant="outline"
          size="sm"
          :disabled="disabled || !!busy"
          :label="t('editor.ai_chat.batch_fill.replace')"
          data-testid="ai-chat-batch-fill-replace"
          @click="confirmingReplace = true"
        />
      </div>
    </template>
  </div>
</template>

<script setup>
import { computed, ref } from 'vue'
import { batchFillApi } from '~/api/batch-fill'
import BatchFillValue from '~/components/batch-fill/BatchFillValue.vue'
import { handlePlanLimitError } from '~/composables/usePlanLimitUpgrade'
import { readableServerMessage } from '~/lib/server-message.js'

const props = defineProps({
  proposal: { type: Object, required: true },
  formId: { type: [Number, String], default: null },
  disabled: { type: Boolean, default: false },
})

const emit = defineEmits(['saved'])

const { t, locale } = useI18n()

const busy = ref(null)
const error = ref('')
const confirmingReplace = ref(false)
const done = ref(props.proposal.status)

const shownRows = computed(() => props.proposal.rows.slice(0, 5))

const WARNINGS = new Set(['card_numbers_removed', 'sensitive_values', 'list_would_overflow'])

const notices = computed(() => props.proposal.notices.map(notice => ({
  code: notice.code,
  warning: WARNINGS.has(notice.code),
  text: t(`editor.ai_chat.batch_fill.notices.${notice.code}`, {
    count: notice.count ?? 0,
    max: notice.max ?? props.proposal.list.maxRows,
    rows: notice.rows.join(', '),
    fields: notice.fields.join(', '),
  }, notice.count ?? notice.rows.length ?? 1),
})))

/**
 * Add the rows to the list as it is saved now, or replace it with them,
 * against its current version. A list someone saved a moment ago is read
 * again and the rows added to that one, so nobody's rows are lost.
 */
function save(replace, attempt = 0) {
  if (!props.formId) return Promise.resolve()
  busy.value = replace ? 'replace' : 'add'
  error.value = ''

  return batchFillApi.state(props.formId)
    .then((state) => {
      const list = state?.list ?? null
      const existing = replace ? [] : (list?.rows ?? []).map(row => ({
        key: row.key,
        values: row.values,
        source: row.source,
        contact_id: row.contact_id,
      }))
      const columns = replace
        ? props.proposal.columns
        : [...new Set([...(list?.columns ?? []), ...props.proposal.columns])]
      const incoming = props.proposal.rows.map(row => ({ values: row.values, source: 'ai' }))
      return batchFillApi.saveList(props.formId, {
        version: list?.version ?? 0,
        columns,
        rows: [...existing, ...incoming],
      })
    })
    .then(() => {
      done.value = replace ? 'replaced' : 'added'
      confirmingReplace.value = false
      emit('saved', done.value)
    })
    .catch((failure) => {
      const data = failure?.data ?? failure?.response?._data
      if (data?.code === 'list_conflict' && attempt === 0) {
        return save(replace, 1)
      }
      if (handlePlanLimitError(failure)) return
      error.value = readableServerMessage(failure, { locale: locale.value }) || t('editor.ai_chat.batch_fill.failed')
    })
    .finally(() => {
      if (busy.value) busy.value = null
    })
}
</script>
