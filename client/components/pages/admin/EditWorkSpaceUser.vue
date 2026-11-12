<template>
  <UModal
    v-model:open="showEditUserModal"
    :ui="{ width: 'lg:max-w-lg' }"
    @close="$emit('close')"
    title="עריכת תפקיד משתמש"
  >
    <template #body>
      <UCard>
        <div class="px-4">
          <form
            @submit.prevent="updateUserRole"
          >
            <div>
              <FlatSelectInput
                v-model="userNewRole"
                name="newUserRole"
                :label="'תפקיד חדש עבור '+props.user.name"
                :options="[
                  { name: 'משתמש', value: 'user' },
                  { name: 'מנהל', value: 'admin' },
                  { name: 'קריאה בלבד', value: 'readonly' },
                ]"
                option-key="value"
                display-key="name"
              />
            </div>

            <div class="w-full mt-6">
              <UButton
                :loading="updateMutation.isPending.value"
                class="my-3"
                block
                label="עדכון"
              />
            </div>
          </form>
        </div>
      </UCard>
    </template>
  </UModal>
</template>

<script setup> 
const props = defineProps(['user', 'showEditUserModal'])
const emit = defineEmits(['close', 'fetchUsers'])

const { currentId } = useCurrentWorkspace()
const { updateUserRole: updateUserRoleMutation } = useWorkspaceUsers()

const userNewRole = ref("")

const updateMutation = updateUserRoleMutation(currentId)

watch(() => props.user, () => {
  userNewRole.value = props.user.pivot.role
})

const updateUserRole = () => {
  updateMutation.mutateAsync({
    userId: props.user.id,
    data: { role: userNewRole.value }
  }).then(() => {
    useAlert().success("תפקיד המשתמש עודכן.")
    emit('close')
    // No need to emit 'fetchUsers' - the mutation handles cache updates automatically
  }).catch(() => {
    useAlert().error("אירעה שגיאה בעדכון תפקיד המשתמש")
  })
}
</script>
