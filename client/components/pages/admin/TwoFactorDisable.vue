<template>
  <AdminCard
    v-if="props.user.two_factor_enabled"
    title="כיבוי אימות דו-שלבי"
    icon="i-heroicons-shield-exclamation-20-solid"
  >
    <div class="space-y-6 flex flex-col justify-between">
      <UAlert
        icon="i-heroicons-exclamation-triangle"
        color="error"
        variant="subtle"
      >
        <template #description>
          <div>
            כיבוי אימות דו-שלבי הוא צעד אבטחה קריטי.
            ודאו שיש סיבה מוצקה והוכחה חזקה לבעלות על החשבון (זיהוי מאומת או הסכמה בכתב) לפני המשך.
            המשתמש יידרש להפעיל מחדש את האימות הדו-שלבי בכניסה הבאה.
          </div>
        </template>
      </UAlert>

      <VForm @submit.prevent="submit">
        <TextAreaInput
          label="סיבה"
          name="reason"
          :form="form"
          :required="true"
          help="הסיבה תישלח ל-Slack לשימוש פנימי בלבד."
        />
        <div class="flex space-x-2 mt-4">
          <UButton
            block
            :loading="form.busy"
            type="submit"
            class="grow"
            :label="'כיבוי האימות הדו-שלבי'"
          />
        </div>
      </VForm>
    </div>
  </AdminCard>
</template>

<script setup>
const props = defineProps({
  user: { type: Object, required: true }
})
const emit = defineEmits(['user-updated'])

const alert = useAlert()

const form = useForm({
  user_id: props.user.id,
  reason: ''
})

async function submit() {
  try {
    let response
    response = await form.post('/moderator/disable-two-factor-authentication')
    alert.success(response.message)
    emit('user-updated', response.user)
    form.reset()
  } catch (error) {
    alert.error(error.data?.message || 'לא הצלחנו לכבות את האימות הדו-שלבי.')
  }
}
</script> 