<template>
  <UModal
    v-model:open="isOpen"
    :ui="{ content: 'sm:max-w-4xl' }"
    :title="t('integrations.events.title')"
  >
    <template #body>
      <p v-if="integrationEvents.length" class="mb-4 text-xs text-neutral-600 dark:text-neutral-400">
        {{ t('integrations.events.time_zone', { zone: timeZone }) }}
      </p>
      <UAlert
        v-if="integrationEventsFailed"
        icon="i-heroicons-exclamation-triangle"
        color="warning"
        variant="subtle"
        class="mb-3"
        :title="t('integrations.events.load_failed')"
      >
        <template #actions>
          <UButton
            color="warning"
            size="xs"
            :loading="integrationEventsLoading"
            :label="t('integrations.events.retry')"
            @click.prevent="fetchEvents"
          />
        </template>
      </UAlert>

      <div v-if="integrationEventsLoading && !integrationEvents.length" class="space-y-5" role="status" :aria-label="t('integrations.events.loading')">
        <div v-for="index in 3" :key="index" class="space-y-3">
          <USkeleton class="h-5 w-40" />
          <USkeleton class="h-4 w-full" />
          <USkeleton class="h-4 w-2/3" />
        </div>
      </div>
      <ol
        v-else-if="integrationEvents.length"
        :key="`${form.id}-${formIntegrationId}`"
        :aria-label="t('integrations.events.title')"
        :aria-busy="integrationEventsLoading"
        class="-my-5 min-w-0 divide-y divide-neutral-200 dark:divide-neutral-700"
      >
        <li v-for="(event, index) in integrationEvents" :key="event.id ?? `${event.created_at || event.date}-${index}`" class="min-w-0">
          <IntegrationEvent :event="event" />
        </li>
      </ol>
      <p v-else-if="!integrationEventsFailed" class="py-6 text-center text-sm text-neutral-600 dark:text-neutral-400">
        {{ t('integrations.events.empty') }}
      </p>
    </template>

    <template #footer>
      <UButton
        color="neutral"
        variant="outline"
        @click="close"
        :label="t('integrations.events.close')"
      />
    </template>
  </UModal>
</template>

<script setup>
import IntegrationEvent from "./IntegrationEvent.vue"
import { useFormIntegrations } from "~/composables/query/forms/useFormIntegrations.js"

const props = defineProps({
  show: { type: Boolean, required: true },
  form: { type: Object, required: true },
  formIntegrationId: { type: Number, required: true },
})

const { t } = useI18n()
const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone
const emit = defineEmits(["close"])

// Modal state
const isOpen = computed({
  get() {
    return props.show
  },
  set(value) {
    if (!value) {
      close()
    }
  }
})
const { integrationEvents: eventsQuery } = useFormIntegrations()
const {
  data: eventsData,
  isFetching: integrationEventsLoading,
  isError: integrationEventsFailed,
  refetch: fetchEvents,
} = eventsQuery(
  computed(() => props.form.id),
  computed(() => props.formIntegrationId),
  { enabled: computed(() => props.show), staleTime: 0 },
)
const integrationEvents = computed(() => eventsData.value ?? [])

const close = () => {
  emit("close")
}
</script>
