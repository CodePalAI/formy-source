<template>
  <UModal
    v-model:open="isOpen"
    :title="$t('workspaces.create_modal.create')"
    :close="false"
    :ui="{
      content: 'w-full max-w-md',
      wrapper: 'w-full px-2'
    }"
  >
    <template #title>
      <span class="inline-flex flex-wrap items-center gap-2">
        {{ $t('workspaces.create_modal.create') }}
        <ProTag
          v-if="minimumCreationPlan"
          scenario="workspaces"
          :plan="minimumCreationPlan"
          :allowed="canCreateWorkspace"
          :interactive="false"
        />
      </span>
    </template>

    <template #actions>
      <UButton
        v-if="crisp.isEnabled"
        color="neutral"
        variant="outline"
        icon="i-heroicons-question-mark-circle"
        size="sm"
        @click="crisp.openHelpdeskArticle('how-many-workspaces-can-i-create-r4dvt6')"
      >
        {{ $t('common.help') }}
      </UButton>
    </template>
    
    <template #body>
      <UAlert
        v-if="!canCreateWorkspace && !minimumCreationPlan"
        color="neutral"
        variant="subtle"
        :title="$t('plan_limits.unavailable.title')"
        :description="$t('plan_limits.unavailable.description')"
        class="mb-4"
      />
      <PlanFeatureGate
        scenario="workspaces"
        :plan="minimumCreationPlan"
        :allowed="canCreateWorkspace || !minimumCreationPlan"
        :label="$t('workspaces.create_modal.create')"
      >
        <VForm size="sm">
          <form
            @submit.prevent="handleSubmit"
          >
            <text-input
              name="name"
              :form="form"
              :required="true"
              :disabled="form.busy || (!canCreateWorkspace && !minimumCreationPlan)"
              :label="$t('workspaces.create_modal.name_label')"
              :placeholder="$t('workspaces.create_modal.name_placeholder')"
            />
            <text-input
              name="emoji"
              class="mt-4"
              :form="form"
              :required="false"
              :disabled="form.busy || (!canCreateWorkspace && !minimumCreationPlan)"
              :label="$t('workspaces.create_modal.emoji_label')"
              placeholder="🚀"
              :help="$t('workspaces.create_modal.emoji_help')"
            />
          </form>
        </VForm>
      </PlanFeatureGate>
    </template>
    <template #footer>
      <div class="flex gap-2 w-full">
        <UButton color="neutral" variant="outline" @click="closeModal">{{ $t('common.cancel') }}</UButton>
        <UButton
          block
          type="submit"
          :loading="form.busy"
          :disabled="form.busy || (!canCreateWorkspace && !minimumCreationPlan)"
          @click="handleSubmit"
        >
          {{ $t('workspaces.create_modal.create') }}
          <ProTag
            v-if="minimumCreationPlan"
            scenario="workspaces"
            :plan="minimumCreationPlan"
            :allowed="canCreateWorkspace"
            :interactive="false"
          />
        </UButton>
      </div>
    </template>
  </UModal>
</template>

<script setup>
import PlanFeatureGate from '~/components/app/PlanFeatureGate.vue'
import ProTag from '~/components/app/ProTag.vue'
import { readableServerMessage } from '~/lib/server-message.js'
import { useWorkspaceCreationGate } from './useWorkspaceCreationGate'
const { t } = useI18n()

const emit = defineEmits(['created', 'close'])

const props = defineProps({
  modelValue: {
    type: Boolean,
    default: false
  }
})

const { create } = useWorkspaces()
const appStore = useAppStore()
const crisp = useCrisp()
const alert = useAlert()
const { canCreateWorkspace, minimumCreationPlan, requestWorkspaceUpgrade } = useWorkspaceCreationGate()

// Modal state
const isOpen = computed({
  get: () => props.modelValue,
  set: (value) => emit('close', value)
})

// Form state
const form = useForm({
  name: '',
  emoji: ''
})

// Handle form submission
const createMutation = create()

const handleSubmit = () => {
  if (!canCreateWorkspace.value) {
    requestWorkspaceUpgrade()
    return
  }
  form.mutate(createMutation).then((response) => {
    const newWorkspace = response.workspace
    appStore.setCurrentId(newWorkspace.id)

    // Show success message
    alert.success(t('workspaces.create_modal.success_message'), 10000, {
      title: t('workspaces.create_modal.success_title')
    })

    // Emit created event and close modal
    emit('created', newWorkspace)
    closeModal()
  }).catch((error) => {
    // Plan-limit hard block (HTTP 403, e.g. `workspaces` quota reached):
    // the create mutation's composed onError already opened the scenario
    // upgrade modal — swallow the error here so we don't also flash a
    // scary generic toast on top of the pricing modal.
    if (isPlanLimitError(error)) {
      handlePlanLimitError(error)
      return
    }

    console.error('Error creating workspace:', error)
    alert.error(readableServerMessage(error) || t('workspaces.create_modal.error_message'), 10000, {
      title: t('workspaces.create_modal.error_title')
    })
  })
}

// Close modal and reset form
const closeModal = () => {
  form.reset()
  isOpen.value = false
}

// Reset form when modal opens
watch(isOpen, (newValue) => {
  if (newValue) {
    form.reset()
  }
})
</script> 