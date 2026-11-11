<template>
  <UModal
    v-model:open="isOpen"
    :ui="{ content: 'sm:max-w-2xl' }"
  >
    <template #header>
      <div class="flex items-center w-full gap-4 px-2">
        <Icon
          name="i-heroicons-clock"
          class="text-neutral-500"
          size="32px"
        />
        <h2 class="text-lg font-semibold">
          {{ integrationId }}
        </h2>
      </div>
    </template>

    <template #body>
      <OverlayScrollbarsComponent
        defer
        class="overflow-y-auto px-2"
      >
        <UAlert
          v-if="unavailable"
          class="mb-4"
          color="neutral"
          variant="subtle"
          icon="i-heroicons-pause-circle"
          description="האינטגרציה מושבתת כרגע בשרת, ולכן אי אפשר לערוך את ההגדרות שלה. הרשומות של מה שכבר בוצע נשמרות, ואפשר להמשיך לטפל בהן כאן."
        />

        <Suspense v-if="recordComponent">
          <component
            :is="recordComponent"
            :form-id="form.id"
            :form-integration-id="formIntegrationId"
            :workspace="planWorkspace"
          />
          <template #fallback>
            <USkeleton class="h-24 w-full" />
          </template>
        </Suspense>
      </OverlayScrollbarsComponent>
    </template>

    <template #footer>
      <div class="flex justify-center w-full">
        <UButton
          color="neutral"
          variant="outline"
          class="px-8"
          @click.prevent="isOpen = false"
        >
          {{ t('common.close') }}
        </UButton>
      </div>
    </template>
  </UModal>
</template>

<script setup>
/**
 * The record half of `IntegrationModal`, for a stored integration whose type is
 * no longer in the client registry.
 *
 * `IntegrationModal` cannot serve this case: it is built around a registry
 * entry it does not have — icon, name, settings component, the save footer that
 * would be rejected by `FormIntegrationsRequest` anyway. But the records
 * themselves outlive the registry entry, and for Morning they carry the only
 * reconcile and link controls in the product. So the settings door stays shut
 * and this one stays open.
 */
import { computed } from 'vue'
import { useComponentRegistry } from '~/composables/components/useComponentRegistry'
import { integrationRecordComponent } from '~/lib/integrations/records'
import { formPlanWorkspace } from '~/lib/plan/feature-gates'

const { t } = useI18n()
const emit = defineEmits(['close'])

const props = defineProps({
  show: { type: Boolean, required: true },
  form: { type: Object, required: true },
  integrationId: { type: String, required: true },
  formIntegrationId: { type: Number, required: true },
  unavailable: { type: Boolean, default: true },
})
const { current: workspace, workspaces } = useCurrentWorkspace()
const planWorkspace = computed(() => formPlanWorkspace(props.form, workspace.value, workspaces?.value))

const { getIntegrationRecordComponent } = useComponentRegistry()

const recordComponent = computed(() => {
  const name = integrationRecordComponent(props.integrationId)

  return name ? getIntegrationRecordComponent(name) : null
})

const isOpen = computed({
  get: () => props.show,
  set: (value) => {
    if (!value) emit('close')
  },
})
</script>
