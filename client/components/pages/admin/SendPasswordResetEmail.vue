<template>
  <UButton
    variant="outline"
    icon="i-heroicons-key-16-solid"
    :loading="form.busy"
    @click="resetPassword"
    label="איפוס סיסמה"
  />
</template>

<script setup>
const props = defineProps({
    user: { type: Object, required: true }
})

const form = useForm({
  user_id: props.user.id
})

const resetPassword = () => {
    return useAlert().confirm(
    "לשלוח למשתמש הזה מייל לאיפוס סיסמה?",
        () => {
            form
                .patch('/moderator/send-password-reset-email')
                .then(async (data) => {
                    useAlert().success(data.message)
                })
                .catch((error) => {
          useAlert().error(error.data?.message || 'לא הצלחנו לשלוח את מייל איפוס הסיסמה.')
                })
        })
}
</script>