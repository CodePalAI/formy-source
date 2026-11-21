<template>
  <SigningSection
    id="audit"
    :title="label('audit.title')"
    :description="label('audit.description')"
    data-testid="audit-card"
  >
    <div>
      <h3 class="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
        {{ label('audit.app_title') }}
      </h3>
      <SigningTable
        class="mt-2"
        :columns="appColumns"
        :rows="appRows"
        :caption="label('audit.app_title')"
        :empty-text="label('audit.app_empty')"
      >
        <template #at="{ row }">
          <span
            class="whitespace-nowrap"
            :title="relative(row.at, now)"
          >{{ absolute(row.at) }}</span>
        </template>
        <template #actor="{ row }">
          {{ row.actor || label('audit.system') }}
        </template>
        <template #action="{ row }">
          <span :title="row.action">{{ enumLabel('audit_action', auditActionKey(row.action), row.action) }}</span>
        </template>
        <template #status="{ row }">
          <span
            class="inline-flex items-center gap-1 text-xs font-medium"
            :class="row.status === 'failure' ? 'text-red-700 dark:text-red-400' : 'text-green-700 dark:text-green-400'"
          >
            <UIcon
              :name="row.status === 'failure' ? 'i-heroicons-x-circle' : 'i-heroicons-check-circle'"
              class="size-4"
              aria-hidden="true"
            />
            {{ enumLabel('audit_status', row.status) }}
          </span>
        </template>
      </SigningTable>
    </div>

    <div>
      <h3 class="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
        {{ label('audit.plane_title') }}
      </h3>
      <p
        v-if="audit?.plane_error"
        class="mt-2 flex items-start gap-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-950/30 dark:text-amber-200"
        role="status"
      >
        <UIcon
          name="i-heroicons-exclamation-triangle"
          class="mt-0.5 size-4 shrink-0"
          aria-hidden="true"
        />
        {{ label('audit.plane_unreachable') }}
      </p>
      <SigningTable
        class="mt-2"
        :columns="planeColumns"
        :rows="planeRows"
        :row-key="(row, index) => `${row.at}-${index}`"
        :caption="label('audit.plane_title')"
        :empty-text="label('audit.plane_empty')"
      >
        <template #at="{ row }">
          <span
            class="whitespace-nowrap"
            :title="relative(row.at, now)"
          >{{ absolute(row.at) }}</span>
        </template>
        <template #actor="{ row }">
          {{ row.actor || label('audit.system') }}
        </template>
        <template #action="{ row }">
          {{ enumLabel('control_action', row.action) }}
        </template>
        <template #to_state="{ row }">
          {{ enumLabel('state', row.to_state) }}
        </template>
        <template #reason_code="{ row }">
          {{ enumLabel('pause_reason', row.reason_code) }}
        </template>
      </SigningTable>
      <p
        v-if="planeEntries.length > planeRows.length"
        class="mt-2 text-xs text-neutral-500"
      >
        {{ label('audit.plane_truncated', { shown: planeRows.length, total: planeEntries.length }) }}
      </p>
    </div>
  </SigningSection>
</template>

<script setup>
import { computed } from 'vue'
import SigningSection from './SigningSection.vue'
import SigningTable from './SigningTable.vue'
import { auditActionKey, auditLogRows, planeControlRows } from '~/lib/signing/admin-signing-service.js'

const props = defineProps({
  audit: { type: Object, default: null },
  now: { type: Number, default: () => Date.now() },
})

const PLANE_LOG_LIMIT = 20
const { label, enumLabel, absolute, relative } = useSigningServiceFormat()

const appRows = computed(() => auditLogRows(props.audit))
const planeEntries = computed(() => planeControlRows(props.audit))
const planeRows = computed(() => planeEntries.value.slice(0, PLANE_LOG_LIMIT))

const appColumns = computed(() => [
  { key: 'at', label: label('columns.at') },
  { key: 'actor', label: label('columns.actor') },
  { key: 'action', label: label('columns.action') },
  { key: 'status', label: label('columns.outcome') },
])
const planeColumns = computed(() => [
  { key: 'at', label: label('columns.at') },
  { key: 'actor', label: label('columns.actor') },
  { key: 'action', label: label('columns.action') },
  { key: 'to_state', label: label('columns.to_state') },
  { key: 'reason_code', label: label('columns.reason_code') },
])
</script>
