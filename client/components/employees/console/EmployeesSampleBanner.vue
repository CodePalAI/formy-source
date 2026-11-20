<template>
  <div
    class="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl bg-[var(--color-state-review-surface)] px-4 py-2.5 text-sm text-[var(--color-state-review-ink)] ring-1 ring-inset ring-[var(--color-state-review-edge)]"
    role="status"
    data-testid="employees-sample-banner"
  >
    <UIcon name="i-heroicons-beaker" class="h-4 w-4 shrink-0" aria-hidden="true" />
    <p class="min-w-0 flex-1">{{ t('employees.setup.sample_banner') }}</p>
    <UButton
      v-if="canRemove"
      color="neutral"
      variant="link"
      size="sm"
      class="px-0 text-[var(--color-state-review-ink)] underline underline-offset-2"
      :label="t('employees.setup.sample_remove')"
      data-testid="employees-sample-remove"
      @click="open = true"
    />

    <UModal
      v-model:open="open"
      :title="t('employees.setup.sample_remove_title')"
      :description="t('employees.setup.sample_remove_body')"
      :content="{ dir: direction }"
    >
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton color="neutral" variant="ghost" :label="t('common.cancel')" :disabled="busy" @click="open = false" />
          <UButton color="error" :label="t('employees.setup.sample_remove_confirm')" :loading="busy" data-testid="employees-sample-remove-confirm" @click="remove" />
        </div>
      </template>
    </UModal>
  </div>
</template>

<script setup>
/**
 * "נתוני דוגמה מוצגים · להסרה": visible for as long as the sample set is
 * loaded, so a sample hire is never mistaken for a real one.
 */
import { ref } from 'vue'
import { employeesApi } from '~/api/employees'
import { readableServerMessage } from '~/lib/server-message'
import { useEmployeesGate } from '~/composables/employees/useEmployeesGate'
import { useEmployeesCache } from '~/composables/employees/useEmployeesQueries'

defineProps({
  canRemove: { type: Boolean, default: false },
})

const { t, locale } = useI18n()
const { direction } = useAppDirection()
const alert = useAlert()
const { workspaceId } = useEmployeesGate()
const cache = useEmployeesCache()

const open = ref(false)
const busy = ref(false)

function remove() {
  busy.value = true
  employeesApi.sample.remove(workspaceId.value)
    .then(() => {
      open.value = false
      cache.everything()
      alert.success(t('employees.setup.sample_removed'))
    })
    .catch((error) => {
      alert.error(readableServerMessage(error, { locale: locale.value }) ?? t('employees.setup.sample_remove_error'))
    })
    .finally(() => {
      busy.value = false
    })
}
</script>
