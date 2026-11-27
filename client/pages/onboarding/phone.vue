<template>
  <AuthEntryScaffold
    mode="onboarding"
    :title="title"
    :subtitle="subtitle"
    :step-label="welcome ? t('auth.phone_step.eyebrow') : ''"
    :exit-label="t('auth.phone_step.signout')"
    :exit-prompt="t('auth.phone_step.signout_prompt')"
    :exit-busy="signingOut"
    @exit="signOut"
  >
    <AuthPhoneStep
      surface="page"
      :user="user"
      autofocus
      @saved="onSaved"
    />

    <template #desk>
      <div class="phone-desk" :class="{ 'is-plain': !preview }">
        <span v-if="!preview" class="phone-desk-glow" aria-hidden="true" />
        <AuthWhatsAppPreview v-if="preview" :preview="preview" variant="device" />
        <div class="phone-desk-reasons">
          <AuthPhoneReasons :welcome="welcome" desk />
        </div>
      </div>
    </template>
  </AuthEntryScaffold>
</template>

<script setup>
/**
 * The last step of a sign-up made while a mobile number is required, for an
 * account that arrived without one (Google, Apple, Facebook, One Tap). The
 * global gate sends such accounts here from every app route; the only way out
 * is a save or signing out.
 */
import { useQueryClient } from '@tanstack/vue-query'
import { authApi } from '~/api/auth'
import AuthEntryScaffold from '~/components/pages/auth/AuthEntryScaffold.vue'
import AuthPhoneReasons from '~/components/pages/auth/components/AuthPhoneReasons.vue'
import AuthPhoneStep from '~/components/pages/auth/components/AuthPhoneStep.vue'
import AuthWhatsAppPreview from '~/components/pages/auth/components/AuthWhatsAppPreview.vue'
import { needsPhoneGate, phoneStepNext } from '~/lib/auth/phone-step'

definePageMeta({
  layout: 'empty',
  middleware: ['phone-step'],
})

const { t, locale } = useI18n()
const route = useRoute()
const queryClient = useQueryClient()
const { logEvent } = useAmplitude()
const { user: userQuery, logout } = useAuth()

const { data: user } = userQuery()
// Held once the number is saved, so the page does not re-render as it leaves.
const leaving = ref(null)
const preview = computed(() => (leaving.value ? leaving.value.preview : user.value?.whatsapp_welcome_preview || null))
const welcome = computed(() => Boolean(preview.value))
const title = computed(() => t(welcome.value ? 'auth.phone_step.title_welcome' : 'auth.phone_step.title_contact'))
// The topic is written in Hebrew on the server, so only Hebrew copy quotes it.
const subtitle = computed(() => {
  if (!welcome.value) return t('auth.phone_step.subtitle_contact')
  return (locale?.value ?? 'he') === 'he'
    ? t('auth.phone_step.subtitle_welcome', { topic: preview.value.topic })
    : t('auth.phone_step.subtitle_welcome_generic')
})

useOpnSeoMeta({
  title: t('auth.phone_step.seo_title'),
  noindex: true,
})

const continueOn = () => navigateTo(phoneStepNext(route.query.next), { replace: true })

const onSaved = () => {
  leaving.value = { preview: preview.value }
  continueOn()
}

// Saved in another tab, or the requirement was lifted: nothing left to ask.
onMounted(() => {
  queryClient.fetchQuery({ queryKey: ['user'], queryFn: () => authApi.user.get(), staleTime: 0 })
    .then((fresh) => {
      if (fresh && !needsPhoneGate(fresh)) continueOn()
    })
    .catch(() => {})
})

const signingOut = ref(false)
const logoutMutation = logout()

const signOut = () => {
  if (signingOut.value) return
  signingOut.value = true
  logEvent('phone_step_signed_out', { surface: 'page' })
  logoutMutation.mutateAsync()
    .catch(() => {})
    .finally(() => {
      signingOut.value = false
    })
}
</script>

<style scoped>
.phone-desk {
  position: relative;
  display: flex;
  width: 100%;
  max-width: 24rem;
  flex-direction: column;
  align-items: center;
  gap: 2.25rem;
}

.phone-desk-reasons {
  display: flex;
  width: 100%;
  justify-content: center;
}

/* A laptop-height desk sets the reasons beside the phone, so the whole desk
   stays in view; taller screens keep them under it. */
@media (min-width: 1280px) and (max-height: 1000px) {
  .phone-desk:not(.is-plain) {
    max-width: 44rem;
    flex-direction: row;
    align-items: center;
    gap: 2.5rem;
  }

  .phone-desk:not(.is-plain) > .wa-preview {
    flex-shrink: 0;
  }

  .phone-desk:not(.is-plain) .phone-desk-reasons {
    min-width: 15rem;
    max-width: 20rem;
    flex: 1 1 17rem;
  }
}

/* Without a message to show, the reasons carry the desk on a paper tile,
   lit by the same glow the sign-up stage uses. */
.phone-desk-glow {
  position: absolute;
  top: 50%;
  left: 50%;
  width: 28rem;
  height: 24rem;
  border-radius: 9999px;
  background:
    radial-gradient(closest-side, color-mix(in srgb, var(--color-brand-500) 34%, transparent) 0%, color-mix(in srgb, var(--color-brand-400) 18%, transparent) 55%, transparent 100%),
    radial-gradient(closest-side at 28% 72%, color-mix(in srgb, var(--color-accent-400) 32%, transparent), transparent 70%);
  filter: blur(40px);
  transform: translate(-50%, -50%);
  pointer-events: none;
}

.phone-desk.is-plain {
  max-width: 30rem;
}

.phone-desk.is-plain .phone-desk-reasons {
  position: relative;
  padding: 2.25rem 2.25rem 1.25rem;
  border-radius: 0.875rem;
  background: #ffffff;
  box-shadow: 0 0 0 1px var(--color-ink-100), 0 24px 48px -32px rgb(22 32 68 / 0.35);
}

.phone-desk.is-plain :deep(.phone-reasons) {
  max-width: none;
  gap: 1.25rem;
}

.phone-desk.is-plain :deep(.phone-reasons-title) {
  font-size: var(--text-lg);
  line-height: 1.75rem;
}

.phone-desk.is-plain :deep(.phone-reasons-list) {
  gap: 1.25rem;
}

.phone-desk.is-plain :deep(.phone-reasons-item-title) {
  font-size: var(--text-base);
  line-height: 1.5rem;
}

.phone-desk.is-plain :deep(.phone-reasons-item-body) {
  font-size: 0.9375rem;
  line-height: 1.5rem;
}

.phone-desk.is-plain :deep(.phone-reasons-mark) {
  width: 2.5rem;
  height: 2.5rem;
}
</style>
