<template>
  <!--
    The editor's publish button, for an author whose address is not verified
    yet. Publishing waits on a verified address (it keeps people from putting
    forms live under an address that is not theirs), and this used to be said
    in a twelve-second toast whose only action sent another link to the inbox
    the author had not opened, while the save state turned red. Most of those
    authors never published anything.

    Here the draft is already saved, a code is on its way as the dialog opens,
    and typing it publishes the form and lands on the share page: the step the
    author is on, between the two they can see.
  -->
  <UModal
    v-model:open="isOpen"
    :title="t('editor.publish_verification.title')"
    :description="t('editor.publish_verification.description', { email: ltr(email) })"
    :dismissible="!isBusy"
    :ui="{ content: 'sm:max-w-md', title: 'pe-10 text-xl leading-snug', description: 'break-words' }"
    :content="{ onOpenAutoFocus: focusCode }"
  >
    <template #body>
      <div ref="body" class="space-y-5" data-testid="publish-verification-dialog">
        <ol
          class="grid grid-cols-3 gap-2"
          :aria-label="t('editor.publish_verification.steps_label')"
          data-testid="publish-verification-steps"
        >
          <li
            v-for="step in steps"
            :key="step.key"
            class="relative flex flex-col items-center gap-1.5 text-center"
            :aria-current="step.state === 'current' ? 'step' : undefined"
            :data-state="step.state"
          >
            <span
              class="flex h-8 w-8 items-center justify-center rounded-full border"
              :class="stepMarkerClass[step.state]"
              aria-hidden="true"
            >
              <UIcon :name="step.icon" class="h-4 w-4" />
            </span>
            <span class="text-xs leading-4" :class="step.state === 'current' ? 'font-semibold text-ink-900' : 'text-ink-600'">
              {{ step.label }}
              <span class="sr-only">({{ step.stateLabel }})</span>
            </span>
          </li>
        </ol>

        <form class="space-y-3" novalidate @submit.prevent="submit">
          <UFormField
            :label="t('forms.show.publish_dialog.code_label')"
            :error="codeError || undefined"
          >
            <UInput
              v-model="code"
              inputmode="numeric"
              autocomplete="one-time-code"
              dir="ltr"
              maxlength="8"
              size="xl"
              class="w-full"
              :placeholder="t('forms.show.publish_dialog.code_placeholder')"
              :disabled="isBusy"
              data-testid="publish-verification-code"
            />
          </UFormField>
          <UButton
            type="submit"
            color="primary"
            size="lg"
            block
            class="min-h-11"
            icon="i-heroicons-rocket-launch"
            :loading="isConfirming"
            :disabled="isBusy || !code"
            :label="t('forms.show.publish_dialog.code_submit')"
            data-testid="publish-verification-submit"
          />
        </form>

        <UAlert
          v-if="notice"
          :color="notice.color"
          variant="subtle"
          :icon="notice.icon"
          :title="notice.title"
          :description="notice.description"
          data-testid="publish-verification-notice"
        />

        <div class="flex flex-wrap items-center gap-x-5 gap-y-1">
          <UButton
            color="primary"
            variant="link"
            class="min-h-11 px-0"
            icon="i-heroicons-paper-airplane"
            :loading="isResending"
            :disabled="isBusy"
            :label="t('forms.show.publish_dialog.resend_verification')"
            data-testid="publish-verification-resend"
            @click="resend"
          />
          <UButton
            color="neutral"
            variant="link"
            class="min-h-11 px-0 text-ink-600 underline underline-offset-2"
            :disabled="isBusy"
            :label="t('account_verification.wrong_address.cta')"
            data-testid="publish-verification-change-address"
            @click="changeAddress"
          />
        </div>

        <p class="text-xs leading-5 text-ink-600">
          {{ t('editor.publish_verification.why') }}
        </p>
      </div>
    </template>

    <template #footer>
      <div class="flex w-full flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <UButton
          color="neutral"
          variant="outline"
          class="min-h-11 justify-center sm:min-h-0"
          :disabled="isBusy"
          :label="t('common.close')"
          @click="isOpen = false"
        />
        <!-- For the author who pressed the link in the email instead. Not
             primary: typing the code is what this step asks for. -->
        <UButton
          color="neutral"
          variant="subtle"
          class="min-h-11 justify-center sm:min-h-0"
          icon="i-heroicons-check-badge"
          :loading="isChecking"
          :disabled="isBusy"
          :label="t('forms.show.publish_dialog.verification_retry')"
          data-testid="publish-verification-retry"
          @click="checkVerified"
        />
      </div>
    </template>
  </UModal>
</template>

<script setup>
import { useEmailCodeVerification } from '~/composables/useEmailCodeVerification'
import { ltr } from '~/lib/bidi'
import { useAuth } from '~/composables/query/useAuth'
import { useAppModals } from '~/composables/useAppModals'

const props = defineProps({
  email: { type: String, default: '' },
  verified: { type: Boolean, default: false },
})

const emit = defineEmits(['verified'])
const isOpen = defineModel('open', { type: Boolean, default: false })
const { t } = useI18n()
const { openUserSettings } = useAppModals()
const { code, codeError, notice, isConfirming, isResending, reset, requestCode, confirm, resend } = useEmailCodeVerification()

const auth = useAuth()
const body = ref(null)
const isChecking = ref(false)
const isBusy = computed(() => isConfirming.value || isResending.value || isChecking.value)
let handedOver = false

const steps = computed(() => [
  { key: 'saved', state: 'done', icon: 'i-heroicons-check', label: t('editor.publish_verification.step_saved'), stateLabel: t('editor.publish_verification.state_done') },
  { key: 'verify', state: 'current', icon: 'i-heroicons-envelope', label: t('editor.publish_verification.step_verify'), stateLabel: t('editor.publish_verification.state_current') },
  { key: 'link', state: 'next', icon: 'i-heroicons-link', label: t('editor.publish_verification.step_link'), stateLabel: t('editor.publish_verification.state_next') },
])

const stepMarkerClass = {
  done: 'border-brand-200 bg-brand-50 text-brand-700',
  current: 'border-brand-600 bg-brand-600 text-white',
  next: 'border-ink-200 bg-white text-ink-400',
}

// Once, however it was reached: the code, the "I already verified" check, or
// the account refreshing because the link was opened in another tab.
function handOver() {
  if (handedOver) return
  handedOver = true
  emit('verified')
}

watch(isOpen, (open) => {
  if (!open) return
  handedOver = false
  isChecking.value = false
  reset()
  requestCode()
}, { immediate: true })

watch(() => props.verified, (verified) => {
  if (isOpen.value && verified) handOver()
})

function submit() {
  if (isBusy.value) return
  confirm().then((verified) => {
    if (verified && isOpen.value) handOver()
  })
}

function checkVerified() {
  isChecking.value = true
  notice.value = null
  auth.invalidateUser()
    .catch(() => {})
    .then(() => {
      if (!isOpen.value) return
      if (props.verified) {
        handOver()
        return
      }
      notice.value = {
        color: 'warning',
        icon: 'i-heroicons-envelope',
        title: t('editor.publish_verification.not_yet_title'),
        description: t('editor.publish_verification.not_yet_description'),
      }
    })
    .finally(() => { isChecking.value = false })
}

// Straight into the code field rather than the close button: typing the code
// is the one thing this step is for, and a phone offers the code from the mail
// on a focused one-time-code field.
function focusCode(event) {
  event.preventDefault()
  nextTick(() => body.value?.querySelector('input')?.focus({ preventScroll: true }))
}

function changeAddress() {
  isOpen.value = false
  openUserSettings('account')
}
</script>
