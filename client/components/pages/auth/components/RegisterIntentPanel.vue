<template>
  <div
    v-if="card"
    class="register-intent"
    :data-intent="card.kind"
    data-testid="register-intent"
  >
    <div
      class="register-intent-thumb"
      aria-hidden="true"
    >
      <img
        v-if="card.image && !imageFailed"
        :src="card.image"
        alt=""
        width="56"
        height="56"
        class="h-full w-full object-cover"
        decoding="async"
        @error="imageFailed = true"
      >
      <UIcon
        v-else
        :name="card.icon"
        class="size-6 text-brand-700"
      />
    </div>

    <div class="min-w-0 flex-1">
      <!--
        The choice leads with its own name; "the template you chose" rides in
        the line under it rather than as a label above it.
      -->
      <template v-if="card.kind === 'template'">
        <p
          v-if="card.loading"
          class="my-1 h-4 w-3/4 animate-pulse rounded bg-brand-100 motion-reduce:animate-none"
          role="status"
        >
          <span class="sr-only">{{ t('auth.register.intent.template_loading') }}</span>
        </p>
        <p
          v-else
          class="line-clamp-2 text-base font-semibold leading-6 text-ink-950"
        >
          <bdi>{{ card.title }}</bdi>
        </p>
        <p class="mt-0.5 text-sm leading-5 text-ink-600">
          {{ t('auth.register.intent.template_label') }}. {{ t('auth.register.intent.template_next') }}
        </p>
      </template>

      <template v-else-if="card.kind === 'plan'">
        <p class="text-base font-semibold leading-6 text-ink-950">
          <bdi translate="no">{{ card.title }}</bdi>
          <template v-if="card.price">
            <span aria-hidden="true" class="mx-1.5 font-normal text-ink-500">·</span>
            <span class="font-medium text-ink-800"><bdi dir="ltr">{{ card.price }}</bdi>{{ t('auth.register.intent.plan_price_after', { cycle: card.cycle }) }}</span>
          </template>
        </p>
        <p class="mt-0.5 text-sm leading-5 text-ink-600">
          {{ t('auth.register.intent.plan_label') }}. {{ card.trialDays ? t('auth.register.intent.plan_next_trial', { days: card.trialDays }) : t('auth.register.intent.plan_next') }}
        </p>
      </template>

      <template v-else>
        <p class="text-base font-semibold leading-6 text-ink-950">
          {{ t('auth.register.intent.ai_title_before') }}<bdi translate="no">{{ card.title }}</bdi>{{ t('auth.register.intent.ai_title_after') }}
        </p>
        <p class="mt-0.5 text-sm leading-5 text-ink-600">
          {{ t('auth.register.intent.ai_body') }}
        </p>
      </template>
    </div>
  </div>
</template>

<script setup>
/**
 * Restates what the visitor already chose before they reach /register, so the
 * sign-up reads as "keep going" rather than "start over": the template that
 * will open after sign-up, the plan the checkout will carry, or — for someone
 * an AI assistant sent — that the same describe-it-in-words flow is waiting.
 *
 * Presentational only: `useRegisterIntentCard()` decides what may be said, so
 * the page can keep its subtitle in step with whether a card is shown.
 */
defineProps({
  card: { type: Object, default: null },
})

const { t } = useI18n()
const imageFailed = ref(false)
</script>

<style scoped>
/*
 * A paper tile, like the homepage's starter tiles: white sheet, hairline
 * edge, the 3px header rule of a printed form. It is the continuity device of
 * the page, so it reads as the visitor's own form waiting for them rather
 * than as a notice.
 */
.register-intent {
  position: relative;
  display: flex;
  min-width: 0;
  align-items: center;
  gap: 0.875rem;
  margin-bottom: 1.25rem;
  padding: 1rem 1rem 0.875rem 0.875rem;
  overflow: hidden;
  border: 1px solid var(--color-ink-200);
  border-radius: 0.875rem;
  background: #ffffff;
  box-shadow: 0 10px 24px -18px rgb(22 32 68 / 0.35);
}

/* The paper tile's header rule, at rest: the card is not a control. */
.register-intent::before {
  content: '';
  position: absolute;
  inset-inline: 0;
  top: 0;
  height: 3px;
  background: var(--color-ink-100);
}

.register-intent-thumb {
  display: flex;
  width: 3.5rem;
  height: 3.5rem;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  border-radius: 0.75rem;
  background: var(--color-brand-50);
  box-shadow: 0 0 0 1px var(--color-brand-100) inset;
}

@media (min-width: 640px) {
  .register-intent {
    margin-bottom: 1.5rem;
  }
}
</style>
