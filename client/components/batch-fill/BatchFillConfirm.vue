<template>
  <component
    :is="isMobile ? UDrawer : UModal"
    :open="open"
    :title="title"
    :description="$t('batch_fill.confirm.description')"
    :content="{ 'data-testid': 'batch-fill-confirm' }"
    :ui="isMobile
      ? { title: 'text-lg font-semibold text-ink-900', body: 'px-4 pb-2', footer: 'px-4 pb-4 pt-2' }
      : { content: 'sm:max-w-xl', body: 'p-5 sm:p-6', footer: 'justify-end gap-2' }"
    @update:open="$emit('update:open', $event)"
  >
    <template #body>
      <div
        v-if="summary"
        class="flex flex-col gap-6 text-sm text-ink-700"
      >
        <section :aria-labelledby="`${uid}-what`">
          <h3
            :id="`${uid}-what`"
            class="mb-2 text-[0.9375rem] font-semibold text-ink-900"
          >
            {{ $t('batch_fill.confirm.what_heading') }}
          </h3>
          <p>{{ $t('batch_fill.confirm.what_body', { count: summary.count, form: formTitle }, summary.count) }}</p>
          <p
            v-if="summary.numbers"
            class="mt-1.5"
          >
            {{ $t('batch_fill.confirm.numbers', { field: summary.numbers.field_name }) }}
            <bdi class="font-semibold tabular-nums text-ink-900">{{ summary.numbers.range }}</bdi>.
            <span class="text-ink-500">{{ $t('batch_fill.confirm.numbers_caveat') }}</span>
          </p>
          <dl
            v-if="sharedLines.length || totals.length"
            class="mt-3 grid grid-cols-[minmax(0,auto)_1fr] gap-x-3 gap-y-1 rounded-lg bg-surface-muted px-3 py-2"
          >
            <template
              v-for="line in sharedLines"
              :key="line.field.id"
            >
              <dt class="truncate text-ink-500">
                {{ line.field.name }}
              </dt>
              <dd class="min-w-0 truncate text-ink-900">
                <BatchFillValue
                  :field="line.field"
                  :value="line.value"
                />
              </dd>
            </template>
            <template
              v-for="total in totals"
              :key="`total-${total.field.id}`"
            >
              <dt class="truncate text-ink-500">
                {{ $t('batch_fill.confirm.total_of', { field: total.field.name }) }}
              </dt>
              <dd class="font-semibold text-ink-900">
                <bdi class="tabular-nums">{{ formatNumber(total.sum) }}</bdi>
              </dd>
            </template>
          </dl>
          <p
            v-if="overrideCount > 0"
            class="mt-2 text-ink-500"
          >
            {{ $t('batch_fill.confirm.overrides', { count: overrideCount }, overrideCount) }}
          </p>
        </section>

        <section :aria-labelledby="`${uid}-sent`">
          <h3
            :id="`${uid}-sent`"
            class="mb-2 text-[0.9375rem] font-semibold text-ink-900"
          >
            {{ $t('batch_fill.confirm.sent_heading') }}
          </h3>
          <p
            v-if="!hasMessages"
            class="text-ink-500"
          >
            {{ $t('batch_fill.confirm.nothing_sent') }}
          </p>
          <ul
            v-else
            class="flex flex-col divide-y divide-ink-100 rounded-lg border border-ink-100"
          >
            <li
              v-for="kind in messageKinds"
              :key="kind.key"
              class="flex items-start gap-3 px-3 py-2.5"
            >
              <USwitch
                :model-value="messages[kind.key]"
                :aria-label="kind.label"
                class="mt-0.5"
                @update:model-value="setMessage(kind.key, $event)"
              />
              <div class="min-w-0 flex-1">
                <p class="font-medium text-ink-900">
                  {{ kind.label }}
                  <span class="font-normal text-ink-500">
                    · <bdi class="tabular-nums">{{ kind.count }}</bdi> {{ kind.unit }}
                  </span>
                </p>
                <p
                  v-for="(note, index) in kind.notes"
                  :key="index"
                  class="mt-0.5 text-xs"
                  :class="note.warn ? 'text-amber-800' : 'text-ink-500'"
                >
                  {{ note.text }}
                </p>
              </div>
            </li>
          </ul>
          <p
            v-if="summary.messages?.sms?.respondent_mode"
            class="mt-2 text-xs text-ink-500"
          >
            {{ $t('batch_fill.confirm.sms_respondent_skipped') }}
          </p>
        </section>

        <section :aria-labelledby="`${uid}-runs`">
          <h3
            :id="`${uid}-runs`"
            class="mb-2 text-[0.9375rem] font-semibold text-ink-900"
          >
            {{ $t('batch_fill.confirm.runs_heading') }}
          </h3>
          <UAlert
            v-if="summary.morning"
            color="warning"
            variant="subtle"
            icon="i-heroicons-exclamation-triangle"
            :title="$t('batch_fill.confirm.morning_title', { count: summary.morning.count }, summary.morning.count)"
            :description="$t('batch_fill.confirm.morning_body', { types: morningTypes })"
            class="mb-3"
          >
            <template #actions>
              <UCheckbox
                :model-value="acknowledgeMorning"
                :label="$t('batch_fill.confirm.morning_ack')"
                data-testid="batch-fill-morning-ack"
                @update:model-value="$emit('update:acknowledgeMorning', $event)"
              />
            </template>
          </UAlert>
          <ul
            v-if="runsList.length"
            class="flex flex-wrap gap-2"
          >
            <li
              v-for="entry in runsList"
              :key="entry"
              class="rounded-full border border-ink-100 bg-white px-2.5 py-1 text-xs text-ink-700"
            >
              {{ entry }}
            </li>
          </ul>
          <p
            v-else-if="!summary.morning"
            class="text-ink-500"
          >
            {{ $t('batch_fill.confirm.no_integrations') }}
          </p>
        </section>

        <section
          :aria-labelledby="`${uid}-know`"
          class="rounded-lg border border-dashed border-ink-200 px-3 py-2.5"
        >
          <h3
            :id="`${uid}-know`"
            class="mb-1 text-[0.8125rem] font-semibold text-ink-900"
          >
            {{ $t('batch_fill.confirm.know_heading') }}
          </h3>
          <p class="text-ink-600">
            {{ $t('batch_fill.confirm.know_body') }}
          </p>
        </section>
      </div>
    </template>

    <template #footer>
      <div class="flex w-full flex-wrap items-center justify-end gap-2">
        <UButton
          color="neutral"
          variant="outline"
          size="lg"
          class="batch-fill-press"
          :label="$t('batch_fill.confirm.back')"
          @click="$emit('update:open', false)"
        />
        <UButton
          color="primary"
          size="lg"
          class="batch-fill-press flex-1 justify-center sm:flex-none"
          :loading="starting"
          :disabled="!!summary?.morning && !acknowledgeMorning"
          :label="title"
          data-testid="batch-fill-create"
          @click="$emit('confirm')"
        />
      </div>
    </template>
  </component>
</template>

<script setup>
import { computed, useId } from 'vue'
import { UDrawer, UModal } from '#components'
import { integrationName } from '~/lib/integrations/records.js'
import BatchFillValue from './BatchFillValue.vue'

/**
 * The check before anything is created, said in full: how many responses and
 * which numbers, every kind of message that will go out with its count and a
 * switch, everything else each response sets off (Morning first, because it
 * issues tax documents that cannot be taken back), and that a response can be
 * deleted later while a sent message cannot be recalled. The button names the
 * action it takes.
 */
const props = defineProps({
  open: { type: Boolean, default: false },
  summary: { type: Object, default: null },
  formTitle: { type: String, default: '' },
  sharedFields: { type: Array, default: () => [] },
  sharedValues: { type: Object, default: () => ({}) },
  totals: { type: Array, default: () => [] },
  overrideCount: { type: Number, default: 0 },
  pdfEnabled: { type: Boolean, default: false },
  messages: { type: Object, required: true },
  acknowledgeMorning: { type: Boolean, default: false },
  starting: { type: Boolean, default: false },
  isMobile: { type: Boolean, default: false },
})

const emit = defineEmits(['update:open', 'update:messages', 'update:acknowledgeMorning', 'confirm'])

const { t, te, locale } = useI18n()
const uid = `batch-fill-confirm-${useId()}`

const title = computed(() => t('batch_fill.confirm.create', { count: props.summary?.count ?? 0 }, props.summary?.count ?? 0))

const sharedLines = computed(() => props.sharedFields
  .map(field => ({ field, value: props.sharedValues[field.id] }))
  .filter(line => line.value !== undefined && line.value !== null && line.value !== ''))

function setMessage(key, value) {
  emit('update:messages', { ...props.messages, [key]: value })
}

const messageKinds = computed(() => {
  const messages = props.summary?.messages ?? {}
  const kinds = []
  const owner = messages.owner_email
  if (owner?.integrations?.length) {
    kinds.push({
      key: 'owner_email',
      label: t('batch_fill.confirm.owner_email'),
      count: owner.count,
      unit: t('batch_fill.confirm.emails', owner.count),
      notes: [],
    })
  }
  const copies = messages.respondent_copy
  if (copies?.integrations?.length) {
    const notes = []
    if (copies.rows_without_address > 0) {
      notes.push({ text: t('batch_fill.confirm.copies_without_address', { count: copies.rows_without_address }, copies.rows_without_address) })
    }
    if (copies.invite_cap?.pauses_after !== null && copies.invite_cap?.pauses_after !== undefined) {
      notes.push({ warn: true, text: t('batch_fill.confirm.copies_pause', { count: copies.invite_cap.pauses_after }, copies.invite_cap.pauses_after) })
    }
    kinds.push({
      key: 'respondent_copy',
      label: t('batch_fill.confirm.respondent_copy'),
      count: copies.count,
      unit: t('batch_fill.confirm.emails', copies.count),
      notes,
    })
  }
  const sms = messages.sms
  if (sms?.integrations?.length) {
    const notes = []
    if (sms.credits_remaining !== null && sms.credits_remaining !== undefined) {
      notes.push({ text: t('batch_fill.confirm.sms_credits', { count: sms.count, remaining: sms.credits_remaining }) })
    }
    if (sms.insufficient) notes.push({ warn: true, text: t('batch_fill.confirm.sms_insufficient') })
    if (sms.available === false) notes.push({ warn: true, text: t('batch_fill.confirm.sms_unavailable') })
    kinds.push({
      key: 'sms',
      label: t('batch_fill.confirm.sms'),
      count: sms.count,
      unit: t('batch_fill.confirm.sms_unit', sms.count),
      notes,
    })
  }
  return kinds
})

const hasMessages = computed(() => messageKinds.value.length > 0)

const morningTypes = computed(() => (props.summary?.morning?.document_types ?? [])
  .map(type => (te(`batch_fill.confirm.morning_types.${type}`) ? t(`batch_fill.confirm.morning_types.${type}`) : String(type)))
  .join(', ') || t('batch_fill.confirm.morning_types.unknown'))

const runsList = computed(() => {
  const entries = []
  if (props.pdfEnabled) entries.push(t('batch_fill.confirm.pdf_each'))
  for (const integration of props.summary?.integrations ?? []) {
    entries.push(integrationName(integration.integration_id))
  }
  return [...new Set(entries)]
})

function formatNumber(value) {
  return new Intl.NumberFormat(locale.value === 'he' ? 'he-IL' : 'en-US', { maximumFractionDigits: 2 }).format(value)
}
</script>
