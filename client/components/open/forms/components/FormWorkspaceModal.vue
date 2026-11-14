<template>
  <UModal
    v-model:open="isOpen"
    :ui="{ content: 'sm:max-w-lg' }"
  >
    <template #header>
      <div class="flex items-center w-full gap-4 px-2">
        <h2 class="font-semibold">
          העברת הטופס לסביבת עבודה אחרת
        </h2>
      </div>
      <UButton
        v-if="crisp.isEnabled"
        color="neutral"
        variant="outline"
        icon="i-heroicons-question-mark-circle"
        size="sm"
        @click="crisp.openHelpdeskArticle('how-to-move-a-form-to-another-workspace-1twq0kg')"
      >
        {{ $t('common.help') }}
      </UButton>
    </template>

    <template #body>
      <div class="flex gap-x-4 items-center">
        <p>{{ $t('workspaces.form_workspace_modal.current') }}</p>
        <div class="flex items-center cursor group p-2 rounded-sm border">
          <WorkspaceIcon :workspace="workspace" />
          <p
            class="lg:block max-w-10 truncate ms-2 text-neutral-800"
          >
            {{ workspace.name }}
          </p>
        </div>
      </div>
      <form @submit.prevent="onSubmit">
        <div class="my-4">
          <select-input
            v-model="selectedWorkspace"
            name="workspace"
            class=""
            :options="workspacesSelectOptions"
            :required="true"
            :label="$t('workspaces.form_workspace_modal.select')"
          />
        </div>
      </form>
    </template>

    <template #footer>
      <div class="flex justify-end gap-x-2">
        <UButton
          color="neutral"
          variant="outline"
          @click="close"
          label="סגירה"
        />
        <UButton
          :loading="loading"
          @click="onSubmit"
          :label="$t('workspaces.form_workspace_modal.change')"
        />
      </div>
    </template>
  </UModal>
</template>

<script setup>
import { ref, computed, watch } from "vue"
import WorkspaceIcon from "~/components/workspaces/WorkspaceIcon.vue"
import { snapshotFormDefinition } from '~/lib/forms/definition-revision'
import { isFormRevisionFailure } from '~/lib/forms/form-save-errors'

const emit = defineEmits(["close"])
const { switchTo } = useCurrentWorkspace()
const crisp = useCrisp()
const { t } = useI18n()

const selectedWorkspace = ref(null)
const props = defineProps({
  show: { type: Boolean, required: true }, 
  form: { type: Object, required: true },
})
const reviewedForm = ref(null)
const loading = ref(false)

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

const { data: workspaces } = useWorkspaces().list()
const workspace = computed(() =>
  workspaces.value?.find(w => w.id === (reviewedForm.value ?? props.form).workspace_id)
)
const workspacesSelectOptions = computed(() =>
  (workspaces.value ?? [])
    .filter((w) => {
      // A readonly member may not add forms there, and the move is refused.
      return w.id !== workspace.value?.id && !w.is_readonly
    })
    .map((workspace) => ({ name: workspace.name, value: workspace.id })),
)

const { updateWorkspace } = useForms()
const updateWorkspaceMutation = updateWorkspace()

const close = () => {
  reviewedForm.value = null
  emit("close")
}

watch(() => props.show, (shown) => {
  reviewedForm.value = shown ? snapshotFormDefinition(props.form, ['workspace_id', 'slug']) : null
  if (shown) selectedWorkspace.value = null
}, { immediate: true, flush: 'sync' })
watch(() => props.form.id, close, { flush: 'sync' })
onBeforeUnmount(() => { reviewedForm.value = null })
const isCurrent = (target) => reviewedForm.value === target && props.show && props.form.id === target.id

const onSubmit = () => {
  const target = reviewedForm.value
  if (loading.value || !target || !isCurrent(target)) return
  const destinationId = selectedWorkspace.value
  if (!destinationId) {
    useAlert().error("יש לבחור סביבת עבודה!")
    return
  }
  
  loading.value = true
  
  updateWorkspaceMutation.mutateAsync({
    id: target.id,
    workspaceId: destinationId,
    data: { expected_revision: target.definition_revision }
  }).then(() => {
    if (!isCurrent(target)) return
    close()
    useAlert().success("סביבת העבודה של הטופס עודכנה בהצלחה.")
    
    // Switch to the new workspace
    switchTo(destinationId)
    
    // Navigate to home if not already there
    const router = useRouter()
    const route = useRoute()
    if (route.name !== "home") {
      router.push({ name: "home" })
    }
  }).catch((error) => {
    if (!isCurrent(target)) return
    // Plan-limit hard block on the destination workspace (e.g. moving a
    // public form into a Free workspace that already hit `active_forms`):
    // open the targeted upgrade modal instead of a generic failure toast.
    if (isPlanLimitError(error)) {
      handlePlanLimitError(error)
      return
    }
    useAlert().error(
      isFormRevisionFailure(error) ? t('editor.save_errors.failure_conflict') : (error?.data?.message ?? "משהו השתבש, נסו שוב!"),
    )
  }).finally(() => {
    loading.value = false
  })
}
</script>
