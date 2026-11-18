<template>
  <div class="space-y-6">
    <div class="surface-panel-soft rounded-xl border border-ink-100/90 p-5 sm:p-6">
      <UsersSettingsTwoFactorAuth />
    </div>

    <section
      class="surface-panel-soft rounded-xl border border-ink-100/90 p-5 sm:p-6"
      aria-labelledby="password-title"
    >
      <h3
        id="password-title"
        class="text-lg font-medium text-ink-900"
      >
        סיסמה
      </h3>
      <p class="mt-1 max-w-prose text-sm leading-6 text-ink-500">
        <template v-if="hasPassword">
          כדאי לבחור סיסמה ארוכה שאינכם משתמשים בה באתר אחר.
        </template>
        <template v-else>
          החשבון הזה מתחבר דרך Google, ולכן אין לו סיסמה.
        </template>
      </p>

      <div class="mt-5 border-t border-ink-100 pt-5">
        <VForm
          v-if="hasPassword"
          size="sm"
        >
          <form
            class="max-w-sm"
            @submit.prevent="updatePassword"
          >
            <TextInput
              :form="passwordForm"
              name="current_password"
              label="הסיסמה הנוכחית"
              native-type="password"
              autocomplete="current-password"
              dir="ltr"
              :ui="settingsInputUi"
              :required="true"
            />

            <TextInput
              :form="passwordForm"
              name="password"
              label="סיסמה חדשה"
              native-type="password"
              autocomplete="new-password"
              dir="ltr"
              :ui="settingsInputUi"
              :required="true"
            />
            <PasswordStrengthIndicator
              v-if="passwordForm.password"
              :password="passwordForm.password"
            />

            <TextInput
              :form="passwordForm"
              name="password_confirmation"
              label="הסיסמה החדשה שוב"
              native-type="password"
              autocomplete="new-password"
              dir="ltr"
              :ui="settingsInputUi"
              :required="true"
            />

            <UButton
              type="submit"
              :loading="passwordForm.busy"
              color="primary"
              class="mt-2 min-h-11 w-full justify-center sm:w-auto"
            >
              עדכון הסיסמה
            </UButton>
          </form>
        </VForm>

        <div v-else>
          <p class="max-w-prose text-sm leading-6 text-ink-600">
            אפשר להגדיר סיסמה ולהיכנס גם איתה. נשלח אליכם מייל עם קישור להגדרה.
          </p>
          <UButton
            :to="{ name: 'password-email' }"
            color="neutral"
            variant="outline"
            icon="i-heroicons-key"
            class="mt-4 min-h-11 justify-center"
          >
            הגדרת סיסמה לחשבון
          </UButton>
        </div>
      </div>
    </section>
  </div>
</template>

<script setup>
const alert = useAlert()
const { data: user } = useAuth().user()

// Accounts created through Google have no password to confirm, so the form
// would only fail. They are pointed at the reset flow instead.
const hasPassword = computed(() => user.value?.can_change_email !== false)

// 16px stops iOS Safari zooming on focus; 44px is a reliable thumb target.
const settingsInputUi = {
  slots: {
    input: 'min-h-11 text-base',
  },
}

const passwordForm = useForm({
  current_password: '',
  password: '',
  password_confirmation: ''
})

const updatePassword = () => {
  passwordForm
    .patch('/settings/password')
    .then((data) => {
      // The change ends every earlier session, this one included, and hands
      // this one a fresh token to carry on with.
      if (data?.token) {
        useAuthStore().setToken(data.token, data.expires_in)
      }
      passwordForm.reset()
      alert.success('הסיסמה עודכנה.')
    })
    .catch((error) => {
      console.error(error)
    })
}
</script>
