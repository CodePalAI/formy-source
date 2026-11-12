<template>
  <section
    v-if="kind === 'loading'"
    class="notice notice--loading"
    aria-busy="true"
  >
    <p class="sr-only" role="status">
      {{ t('employees.portal.loading') }}
    </p>
    <div aria-hidden="true">
      <div class="skeleton h-4 w-28 rounded-md" />
      <div class="skeleton mt-6 h-8 w-48 rounded-lg" />
      <div class="skeleton mt-3 h-4 w-32 rounded-md" />
      <ol class="mt-8 flex flex-col gap-5">
        <li
          v-for="row in 5"
          :key="row"
          class="flex items-center gap-4"
        >
          <span class="skeleton size-10 shrink-0 rounded-xl" />
          <span class="flex flex-1 flex-col gap-2">
            <span class="skeleton h-4 w-2/3 rounded-md" />
            <span class="skeleton h-3 w-1/3 rounded-md" />
          </span>
        </li>
      </ol>
    </div>
  </section>

  <section
    v-else
    class="notice"
    :aria-labelledby="headingId"
  >
    <span
      class="notice__mark"
      aria-hidden="true"
    >
      <UIcon
        :name="icon"
        class="size-7"
      />
    </span>
    <h1
      :id="headingId"
      class="notice__title"
      tabindex="-1"
      data-portal-heading
    >
      {{ title }}
    </h1>
    <p class="notice__body">
      {{ body }}
    </p>
    <UButton
      v-if="retryable"
      size="xl"
      color="primary"
      class="notice__action"
      :loading="busy"
      :label="t('employees.portal.notice.retry')"
      @click="emit('retry')"
    />
  </section>
</template>

<script setup>
/**
 * The portal's whole-screen states: loading, and the calm answers when there
 * is nothing to show. An invalid or expired link names no organisation and no
 * person: whoever holds a dead link learns nothing from it.
 */
import { computed, useId } from 'vue'

const props = defineProps({
  kind: { type: String, required: true },
  busy: { type: Boolean, default: false },
})

const emit = defineEmits(['retry'])
const { t } = useI18n()
const headingId = useId()

const KINDS = {
  invalid: { icon: 'i-heroicons-link-slash', retry: false },
  rate_limited: { icon: 'i-heroicons-clock', retry: true },
  offline: { icon: 'i-heroicons-signal-slash', retry: true },
  error: { icon: 'i-heroicons-exclamation-circle', retry: true },
}

const config = computed(() => KINDS[props.kind] ?? KINDS.error)
const icon = computed(() => config.value.icon)
const retryable = computed(() => config.value.retry)
const key = computed(() => (KINDS[props.kind] ? props.kind : 'error'))
const title = computed(() => t(`employees.portal.notice.${key.value}.title`))
const body = computed(() => t(`employees.portal.notice.${key.value}.body`))
</script>

<style scoped>
.notice {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 12px;
  padding-block: 56px 32px;
}

.notice--loading {
  display: block;
  padding-block: 24px;
}

.notice__mark {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  inline-size: 56px;
  block-size: 56px;
  margin-block-end: 8px;
  border-radius: var(--radius-xl);
  background: var(--color-surface-sunken);
  color: var(--color-ink-600);
}

.notice__title {
  margin: 0;
  color: var(--color-ink-900);
  font-size: var(--text-xl);
  font-weight: var(--weight-bold);
  line-height: 1.25;
  text-wrap: balance;
}

.notice__title:focus {
  outline: none;
}

.notice__body {
  max-inline-size: 32ch;
  margin: 0;
  color: var(--color-ink-600);
  font-size: var(--text-md);
  line-height: var(--leading-normal);
  text-wrap: pretty;
}

.notice__action {
  min-block-size: 52px;
  margin-block-start: 16px;
  padding-inline: 28px;
  border-radius: var(--radius-lg);
}

.skeleton {
  display: block;
  background: var(--color-ink-100);
  animation: notice-pulse 1.4s ease-in-out infinite;
}

@keyframes notice-pulse {
  50% {
    opacity: 0.55;
  }
}

@media (prefers-reduced-motion: reduce) {
  .skeleton {
    animation: none;
  }
}
</style>
