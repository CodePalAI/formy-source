<template>
  <AdminCard
    v-if="props.user.paddle_id"
    :title="$t('admin_extras.extend_trial')"
    icon="heroicons:calendar-16-solid"
  >
    <form
      class="space-y-6 flex flex-col justify-between"
      @submit.prevent="extendTrial"
    >
      <p class="text-xs text-neutral-500">
        {{ $t('admin_extras.extend_trial_intro') }}
      </p>
      <div>
        <TextInput
          name="number_of_day"
          :form="form"
          :label="$t('admin_extras.extend_days')"
          native-type="day"
          dir="ltr"
          :required="true"
          :help="$t('admin_extras.extend_days_help')"
          placeholder="7"
        />
        <UButton
          :loading="form.busy"
          type="submit"
          block
          :label="$t('admin_extras.apply_extend')"
        />
      </div>
    </form>
  </AdminCard>
</template>

<script setup>
const props = defineProps({
  user: { type: Object, required: true }
})

const form = useForm({
  user_id: props.user.id,
  number_of_day: ''
})

const extendTrial = () => {
  if (!props.user.paddle_id) return
  form
    .patch('/moderator/extend-trial')
    .then(async (data) => {
      useAlert().success(data.message)
    })
    .catch((error) => {
      useAlert().error(error.data.message)
    })
}

</script>
