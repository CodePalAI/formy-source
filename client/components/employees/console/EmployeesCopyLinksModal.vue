<template>
  <UModal
    v-model:open="isOpen"
    :title="t('employees.console.copy_links_title')"
    :content="{ dir: direction }"
    :ui="{ content: 'sm:max-w-xl' }"
  >
    <template #body>
      <div class="space-y-4" data-testid="employees-copy-links">
        <template v-if="phase === 'confirm'">
          <p class="text-sm leading-6 text-ink-700">
            {{ t('employees.console.copy_links_body', { count: rows.length }, rows.length) }}
          </p>
          <p class="flex items-start gap-2 rounded-xl bg-[var(--color-state-review-surface)] px-3 py-2.5 text-sm text-[var(--color-state-review-ink)] ring-1 ring-inset ring-[var(--color-state-review-edge)]">
            <UIcon name="i-heroicons-exclamation-triangle" class="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            {{ t('employees.console.copy_links_warning') }}
          </p>
        </template>

        <div v-else-if="phase === 'working'" class="space-y-2" aria-busy="true">
          <p class="text-sm text-ink-700 tabular-nums" aria-live="polite">
            {{ t('employees.console.copy_links_progress', { done: doneCount, total: rows.length }) }}
          </p>
          <div class="h-1.5 overflow-hidden rounded-full bg-ink-100" aria-hidden="true">
            <div class="h-full rounded-full bg-brand-500 t-default" :style="{ inlineSize: `${(doneCount / Math.max(1, rows.length)) * 100}%` }" />
          </div>
        </div>

        <template v-else>
          <label :for="fieldId" class="block text-sm font-medium text-ink-800">
            {{ t('employees.console.copy_links_ready', { count: links.length }, links.length) }}
          </label>
          <textarea
            :id="fieldId"
            :value="text"
            readonly
            rows="8"
            :dir="fieldDir(text)"
            class="w-full rounded-xl border border-ink-200 bg-ink-50/60 px-3 py-2 font-mono text-xs leading-6 text-ink-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/60"
            @focus="$event.target.select()"
          />
          <p v-if="failures.length" class="text-sm text-[var(--color-state-danger)]">
            {{ t('employees.console.copy_links_failed', { count: failures.length, names: failures.join(', ') }, failures.length) }}
          </p>
          <span class="sr-only" aria-live="polite">{{ copied ? t('employees.console.copied') : '' }}</span>
        </template>
      </div>
    </template>

    <template #footer>
      <div class="flex w-full flex-wrap justify-end gap-2">
        <UButton color="neutral" variant="ghost" :label="phase === 'done' ? t('common.close') : t('common.cancel')" @click="isOpen = false" />
        <UButton
          v-if="phase !== 'done'"
          color="primary"
          icon="i-heroicons-link"
          :loading="phase === 'working'"
          :label="t('employees.console.copy_links_submit')"
          @click="generate"
        />
        <UButton
          v-else
          color="primary"
          :icon="copied ? 'i-heroicons-check' : 'i-heroicons-clipboard-document'"
          :label="copied ? t('employees.console.copied') : t('employees.console.copy_all')"
          :disabled="!links.length"
          @click="copyAll"
        />
      </div>
    </template>
  </UModal>
</template>

<script setup>
/**
 * Fresh links for the chosen hires, to paste into HR's own channel. Each one
 * is a new link (the earlier link stops working), which the dialog says
 * before anything is issued. Issued four at a time; the result is a
 * name-and-link list with one copy button, a click away from the clipboard.
 */
import { computed, ref, useId, watch } from 'vue'
import { useClipboard } from '@vueuse/core'
import { employeesApi } from '~/api/employees'
import { fieldDir } from '~/lib/bidi.js'
import { useEmployeesGate } from '~/composables/employees/useEmployeesGate'
import { useEmployeesCache } from '~/composables/employees/useEmployeesQueries'

const props = defineProps({
  open: { type: Boolean, default: false },
  rows: { type: Array, default: () => [] },
})

const emit = defineEmits(['update:open'])

const { t } = useI18n()
const { direction } = useAppDirection()
const { workspaceId } = useEmployeesGate()
const cache = useEmployeesCache()
const { copy } = useClipboard({ legacy: true })
const fieldId = `emp-copy-links-${useId()}`

const isOpen = computed({
  get: () => props.open,
  set: (value) => emit('update:open', value),
})

const phase = ref('confirm')
const doneCount = ref(0)
const links = ref([])
const failures = ref([])
const copied = ref(false)

watch(() => props.open, (open) => {
  if (!open) return
  phase.value = 'confirm'
  doneCount.value = 0
  links.value = []
  failures.value = []
  copied.value = false
})

const text = computed(() => links.value.map((entry) => `${entry.name}\t${entry.url}`).join('\n'))

function generate() {
  phase.value = 'working'
  const queue = [...props.rows]
  const results = []
  const failed = []
  const worker = () => {
    const row = queue.shift()
    if (!row) return Promise.resolve()
    return employeesApi.cases.send(workspaceId.value, row.id, { channel: 'copy' })
      .then((response) => {
        if (response?.url) results.push({ id: row.id, name: row.full_name, url: response.url })
        else failed.push(row.full_name)
      })
      .catch(() => failed.push(row.full_name))
      .finally(() => {
        doneCount.value++
      })
      .then(worker)
  }
  Promise.all(Array.from({ length: Math.min(4, queue.length) }, worker))
    .then(() => {
      const order = new Map(props.rows.map((row, index) => [row.id, index]))
      links.value = results.sort((a, b) => order.get(a.id) - order.get(b.id))
      failures.value = failed
      phase.value = 'done'
      cache.casesChanged()
    })
}

function copyAll() {
  copy(text.value).then(() => {
    copied.value = true
    setTimeout(() => {
      copied.value = false
    }, 2000)
  })
}
</script>
