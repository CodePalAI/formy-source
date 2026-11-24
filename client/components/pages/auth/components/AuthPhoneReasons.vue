<template>
  <section class="phone-reasons" :class="{ 'is-desk': desk }" :aria-labelledby="titled ? headingId : undefined">
    <h2 v-if="titled" :id="headingId" class="phone-reasons-title">
      {{ t('auth.phone_step.why_title') }}
    </h2>

    <ul class="phone-reasons-list">
      <li v-for="reason in reasons" :key="reason.key" class="phone-reasons-item">
        <span class="phone-reasons-mark" aria-hidden="true">
          <UIcon :name="reason.icon" class="size-[18px]" />
        </span>
        <span class="min-w-0">
          <span class="phone-reasons-item-title">{{ reason.title }}</span>
          <span class="phone-reasons-item-body">{{ reason.body }}</span>
        </span>
      </li>
    </ul>

    <a
      href="/privacy-policy#phone"
      target="_blank"
      rel="noopener"
      class="phone-reasons-link"
    >
      {{ t('auth.phone_step.privacy_link') }}
      <span class="sr-only">{{ t('auth.register.opens_new_tab') }}</span>
      <UIcon name="i-heroicons-arrow-up-left" class="size-3.5 shrink-0" aria-hidden="true" />
    </a>
  </section>
</template>

<script setup>
/**
 * Why the phone step asks for a number. Every purpose listed is true today:
 * the video only when one will really be sent, support that recognises the
 * number, and a no-spam promise. Under the action on a phone, under the
 * message on the desk.
 */
const props = defineProps({
  // The welcome video will be sent (a non-null whatsapp_welcome_preview).
  welcome: { type: Boolean, default: false },
  desk: { type: Boolean, default: false },
  // Off where a disclosure button already names the list (the quick modal).
  titled: { type: Boolean, default: true },
})

const { t } = useI18n()
const headingId = useId()

const reasons = computed(() => [
  props.welcome && {
    key: 'video',
    icon: 'i-heroicons-play-circle',
    title: t('auth.phone_step.why_video_title'),
    body: t('auth.phone_step.why_video_body'),
  },
  {
    key: 'support',
    icon: 'i-heroicons-chat-bubble-left-right',
    title: t('auth.phone_step.why_support_title'),
    body: t('auth.phone_step.why_support_body'),
  },
  {
    key: 'privacy',
    icon: 'i-heroicons-shield-check',
    title: t('auth.phone_step.why_privacy_title'),
    body: t('auth.phone_step.why_privacy_body'),
  },
].filter(Boolean))
</script>

<style scoped>
.phone-reasons {
  display: flex;
  flex-direction: column;
  gap: 0.875rem;
}

.phone-reasons-title {
  margin: 0;
  font-size: var(--text-base);
  font-weight: 600;
  line-height: 1.375rem;
  color: var(--color-ink-900);
}

.phone-reasons-list {
  display: flex;
  flex-direction: column;
  gap: 0.875rem;
  margin: 0;
  padding: 0;
  list-style: none;
}

.phone-reasons-item {
  display: flex;
  align-items: flex-start;
  gap: 0.75rem;
}

.phone-reasons-mark {
  display: flex;
  width: 2.25rem;
  height: 2.25rem;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  border-radius: 0.75rem;
  background: var(--color-brand-50);
  box-shadow: 0 0 0 1px var(--color-brand-100) inset;
  color: var(--color-brand-700);
}

.phone-reasons-item-title {
  display: block;
  font-size: var(--text-sm);
  font-weight: 600;
  line-height: 1.25rem;
  color: var(--color-ink-900);
}

.phone-reasons-item-body {
  display: block;
  margin-top: 0.125rem;
  font-size: var(--text-sm);
  line-height: 1.25rem;
  color: var(--color-ink-600);
}

.phone-reasons-link {
  display: inline-flex;
  min-height: 2.75rem;
  align-self: flex-start;
  align-items: center;
  gap: 0.25rem;
  color: var(--color-brand-700);
  font-size: var(--text-sm);
  font-weight: 600;
  text-decoration: underline;
  text-decoration-color: color-mix(in srgb, currentColor 35%, transparent);
  text-underline-offset: 3px;
}

.phone-reasons-link:hover {
  color: var(--color-brand-800);
  text-decoration-color: currentColor;
}

/* On the desk the list reads as the caption to the message above it. */
.phone-reasons.is-desk {
  width: 100%;
  max-width: 22rem;
}

.phone-reasons.is-desk .phone-reasons-mark {
  background: #ffffff;
  box-shadow: 0 0 0 1px var(--color-ink-100) inset, 0 6px 14px -10px rgb(22 32 68 / 0.35);
}
</style>
