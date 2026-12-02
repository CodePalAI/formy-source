<template>
  <div
    v-if="show"
    class="mb-6 flex flex-col gap-3 rounded-2xl border border-amber-300/70 bg-gradient-to-br from-amber-50 via-amber-50/60 to-white px-4 py-3.5 shadow-sm sm:flex-row sm:items-center sm:gap-4 sm:px-5"
    data-testid="email-verification-banner"
  >
    <div class="flex items-start gap-3 sm:items-center">
      <div
        class="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-amber-400 to-amber-500 text-white shadow-sm"
        aria-hidden="true"
      >
        <UIcon name="i-heroicons-envelope" class="h-5 w-5" />
      </div>
      <div class="min-w-0">
        <p class="text-sm font-semibold text-amber-900">
          {{ $t('account_verification.publish_forms.title') }}
        </p>
        <p class="mt-0.5 text-sm leading-relaxed text-amber-700">
          {{ $t('account_verification.publish_forms.description') }}
        </p>
        <!-- The address itself, because the commonest reason somebody never
             verifies is that they cannot see the typo they made. Resending to
             a mistyped address forever is the one outcome this banner must not
             quietly produce — and it also means a stranger keeps receiving our
             mail, which is how a sender reputation gets spent. -->
        <p
          v-if="user?.email"
          class="mt-1.5 text-xs leading-relaxed text-amber-700"
        >
          {{ $t('account_verification.wrong_address.sent_to') }}
          <span
            dir="ltr"
            class="font-medium text-amber-900"
          >{{ user.email }}</span>
        </p>
        <!-- The code from any verification email can be typed right here, so
             verifying never waits for the first publish. -->
        <form
          class="mt-2.5 flex max-w-sm items-start gap-2"
          novalidate
          data-testid="email-verification-banner-code-form"
          @submit.prevent="confirmCode"
        >
          <label :for="codeInputId" class="sr-only">{{ $t('forms.show.publish_dialog.code_label') }}</label>
          <input
            :id="codeInputId"
            v-model="code"
            type="text"
            inputmode="numeric"
            autocomplete="one-time-code"
            maxlength="12"
            dir="ltr"
            :placeholder="$t('forms.show.publish_dialog.code_placeholder')"
            :aria-invalid="codeError ? 'true' : undefined"
            :aria-describedby="codeError ? codeErrorId : undefined"
            class="h-11 w-full min-w-0 flex-1 rounded-lg border border-amber-300 bg-white px-3 text-center text-base tracking-[0.3em] text-ink-900 placeholder:tracking-normal placeholder:text-ink-400 focus:border-amber-500 focus:outline-none focus:ring-2 focus:ring-amber-300"
            data-testid="email-verification-banner-code"
          >
          <UButton
            type="submit"
            color="warning"
            size="lg"
            class="min-h-11 shrink-0"
            :loading="isConfirming"
            :disabled="!code"
            :label="$t('account_verification.publish_forms.code_submit')"
            data-testid="email-verification-banner-code-submit"
          />
        </form>
        <p
          v-if="codeError"
          :id="codeErrorId"
          class="mt-1.5 text-xs leading-relaxed text-red-700"
          role="alert"
        >
          {{ codeError }}
        </p>
      </div>
    </div>
    <div class="flex flex-shrink-0 flex-col items-stretch gap-2 sm:ms-auto sm:items-end sm:self-center">
      <UButton
        color="warning"
        variant="soft"
        size="sm"
        block
        :loading="resending"
        :disabled="!canResend"
        :label="isRateLimited
          ? $t('account_verification.resend.rate_limited_countdown', { time: countdownLabel })
          : $t('account_verification.resend.cta')"
        data-testid="email-verification-banner-resend"
        @click="resend(user?.email)"
      />
      <!-- Subordinate on purpose: resending is right far more often than
           changing the address, and offering both with equal weight would
           make the rarer, heavier action look like the expected one. -->
      <UButton
        color="neutral"
        variant="link"
        size="sm"
        class="min-h-11 justify-center px-0 text-amber-800 underline underline-offset-2 hover:text-amber-900 sm:min-h-0 sm:py-1"
        :label="$t('account_verification.wrong_address.cta')"
        data-testid="email-verification-banner-change-address"
        @click="openAccountSettings"
      />
    </div>
  </div>
</template>

<script setup>
import { computed } from 'vue'

const { data: user } = useAuth().user()
const { resend, resending, canResend, isRateLimited, countdownLabel } = useEmailVerificationResend('dashboard')
const { code, codeError, isConfirming, confirm } = useEmailCodeVerification()
const { t } = useI18n()
const codeInputId = useId()
const codeErrorId = useId()

const confirmCode = () => confirm().then((verified) => {
  if (verified) useAlert().success(t('account_verification.publish_forms.code_success'))
})
const { openUserSettings } = useAppModals()

// Only nudge once the user object has loaded and the address is unverified.
const show = computed(() => !!user.value && !user.value.email_verified_at)

// The account tab is where the address lives, and it already re-authenticates
// before letting it move. Deep-linking straight to it means the person who
// spotted their typo is one tap from fixing it rather than hunting a menu.
const openAccountSettings = () => {
  openUserSettings('account')
}
</script>
