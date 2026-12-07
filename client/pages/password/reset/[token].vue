<template>
  <AuthEntryScaffold
    mode="login"
    :title="t('auth.password_reset.reset_title')"
    :subtitle="t('auth.password_reset.reset_subtitle')"
  >
    <div v-if="isComplete" class="auth-form" role="status" aria-live="polite">
      <div class="rounded-xl border border-green-200 bg-green-50 p-4">
        <div class="flex items-start gap-3">
          <span class="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg bg-green-100 text-green-700">
            <UIcon name="i-heroicons-check" class="h-5 w-5" aria-hidden="true" />
          </span>
          <div>
            <h2 class="font-semibold text-green-950">{{ t('auth.password_reset.success_title') }}</h2>
            <p class="mt-1 text-sm leading-6 text-green-900">{{ successMessage }}</p>
          </div>
        </div>
      </div>
      <UButton
        class="auth-submit"
        block
        :to="{ name: 'login', query: { email: form.email } }"
        :label="t('auth.password_reset.back_to_login')"
      />
    </div>

    <VForm
      v-else
      form-class="auth-form flex min-w-0 flex-col"
      :form="form"
      method="POST"
      @submit.prevent="resetPassword"
    >
      <TextInput
        name="email"
        :form="form"
        :label="t('auth.password_reset.email')"
        native-type="email"
        autocomplete="username"
        dir="ltr"
        :disabled="Boolean(form.email)"
        :ui="authInputUi"
        wrapper-class="mt-0 mb-4 gap-1.5"
        required
      />

      <AuthPasswordInput
        name="password"
        :form="form"
        :label="t('auth.password_reset.new_password')"
        :placeholder="t('auth.register.password_placeholder')"
        autocomplete="new-password"
        :ui="authInputUi"
        wrapper-class="my-0 gap-1.5"
        required
      />
      <PasswordStrengthIndicator
        v-if="form.password"
        :password="form.password"
      />

      <p
        v-if="generalError"
        class="auth-general-error"
        role="alert"
      >
        <UIcon name="i-heroicons-exclamation-circle" class="mt-0.5 size-[18px] shrink-0" aria-hidden="true" />
        <span>{{ generalError }}</span>
      </p>

      <UButton
        class="auth-submit"
        block
        type="submit"
        :loading="form.busy"
        :disabled="form.busy"
        :label="t('auth.password_reset.reset_submit')"
      />
    </VForm>
  </AuthEntryScaffold>
</template>

<script setup>
import '~/css/auth-form.css'
import AuthEntryScaffold from '~/components/pages/auth/AuthEntryScaffold.vue'
import AuthPasswordInput from '~/components/pages/auth/components/AuthPasswordInput.vue'
import { AUTH_INPUT_UI } from '~/lib/auth/field-ui'

const { t } = useI18n()
const route = useRoute()
const form = useForm({
  token: typeof route.params.token === 'string' ? route.params.token : '',
  email: typeof route.query.email === 'string' ? route.query.email : '',
  password: '',
  password_confirmation: '',
})
const isComplete = ref(false)
const successMessage = ref('')
const generalError = ref('')
const authInputUi = AUTH_INPUT_UI

definePageMeta({
  layout: 'empty',
  middleware: 'guest',
})

useOpnSeoMeta({
  title: t('auth.password_reset.reset_title'),
  noindex: true,
})

function resetPassword() {
  if (form.busy) return
  form.password_confirmation = form.password
  generalError.value = ''
  form.post('/password/reset')
    .then((response) => {
      successMessage.value = response?.status || t('auth.password_reset.success_body')
      isComplete.value = true
    })
    .catch((error) => {
      const status = error?.status ?? error?.statusCode ?? error?.response?.status
      if (status !== 422) {
        generalError.value = t('auth.password_reset.failed')
      }
    })
}
</script>
