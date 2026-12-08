<template>
  <header class="step-head">
    <button
      v-if="!scoped"
      type="button"
      class="step-head__back t-fast"
      @click="emit('back')"
    >
      <UIcon
        name="i-heroicons-chevron-right-20-solid"
        class="size-5 ltr:rotate-180"
        aria-hidden="true"
      />
      {{ t('employees.portal.step.back') }}
    </button>

    <div class="step-head__heading">
      <EmployeesStation
        :index="item.station?.index ?? ''"
        :state="item.state"
        size="md"
      />
      <div class="step-head__titles">
        <h1
          class="step-head__title"
          tabindex="-1"
          data-portal-heading
        >
          {{ title }}
        </h1>
        <p class="step-head__kind">
          {{ kindLabel }}<span
            v-if="item.required === false"
            class="step-head__optional"
          > · {{ t('employees.portal.optional') }}</span>
        </p>
      </div>
    </div>

    <div
      v-if="item.state === 'rejected'"
      class="step-head__banner"
      data-tone="danger"
    >
      <UIcon
        name="i-heroicons-exclamation-triangle-16-solid"
        class="step-head__banner-icon"
        aria-hidden="true"
      />
      <div>
        <p class="step-head__banner-title">
          {{ t('employees.portal.step.rejected_title') }}
        </p>
        <p
          v-if="item.rejection_reason"
          class="step-head__banner-body"
        >
          {{ item.rejection_reason }}
        </p>
      </div>
    </div>
    <div
      v-else-if="locked"
      class="step-head__banner"
      :data-tone="item.state === 'review' ? 'review' : 'done'"
    >
      <UIcon
        :name="item.state === 'review' ? 'i-heroicons-clock-16-solid' : 'i-heroicons-check-circle-16-solid'"
        class="step-head__banner-icon"
        aria-hidden="true"
      />
      <div>
        <p class="step-head__banner-title">
          {{ t(`employees.portal.step.locked.${item.state}`) }}
        </p>
        <p class="step-head__banner-body">
          {{ t('employees.portal.step.locked_hint') }}
        </p>
      </div>
    </div>

    <p
      v-if="item.instructions && !locked"
      class="step-head__lead"
    >
      {{ item.instructions }}
    </p>
    <p
      v-if="item.example && !locked"
      class="step-head__example"
    >
      <strong>{{ t('employees.portal.step.example') }}</strong>
      {{ item.example }}
    </p>
    <slot />
  </header>
</template>

<script setup>
/**
 * The top of a step: the way back to the checklist, the one h1 (focused on
 * arrival) beside its station mark with the kind of task under it, and above
 * the instructions the reason HR returned it, in the danger tone, when it
 * needs a fix.
 */
import { computed } from 'vue'
import EmployeesStation from '~/components/employees/EmployeesStation.vue'

const props = defineProps({
  item: { type: Object, required: true },
  scoped: { type: Boolean, default: false },
  locked: { type: Boolean, default: false },
})

const emit = defineEmits(['back'])
const { t } = useI18n()

const name = computed(() => props.item.station?.name ?? '')
const kindLabel = computed(() => t(`employees.kind.${props.item.kind ?? 'upload'}`))
const title = computed(() => (props.item.state === 'rejected'
  ? t('employees.portal.step.fix_title', { name: name.value })
  : name.value))
</script>

<style scoped>
.step-head {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 10px;
  padding-block-start: 8px;
}

.step-head__back {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-block-size: 48px;
  margin-inline-start: -12px;
  padding-inline: 8px 14px;
  border-radius: var(--radius-lg);
  color: var(--color-brand-700);
  font-size: var(--text-base);
  font-weight: var(--weight-medium);
  -webkit-tap-highlight-color: transparent;
}

.step-head__back:hover {
  background: var(--color-brand-50);
}

.step-head__back:active {
  background: var(--color-brand-100);
  transform: scale(0.97);
}

.step-head__heading {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  margin-block-start: 8px;
}

.step-head__titles {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-inline-size: 0;
}

.step-head__kind {
  margin: 0;
  color: var(--color-ink-600);
  font-size: var(--text-sm);
  font-weight: var(--weight-medium);
}

.step-head__optional {
  color: var(--color-ink-500);
  font-weight: var(--weight-regular);
}

.step-head__title {
  margin: 0;
  color: var(--color-ink-900);
  font-size: var(--text-xl);
  font-weight: var(--weight-bold);
  line-height: var(--leading-tight);
  text-wrap: balance;
  scroll-margin-block-start: 16px;
}

.step-head__title:focus {
  outline: none;
}

.step-head__banner {
  display: flex;
  gap: 10px;
  inline-size: 100%;
  margin-block: 4px;
  padding: 12px 14px;
  border: 1px solid transparent;
  border-radius: var(--radius-lg);
}

.step-head__banner[data-tone='danger'] {
  border-color: color-mix(in oklab, var(--color-state-danger) 35%, white);
  background: var(--color-state-danger-surface);
  color: var(--color-state-danger);
}

.step-head__banner[data-tone='review'] {
  border-color: var(--color-state-review-edge);
  background: var(--color-state-review-surface);
  color: var(--color-state-review-ink);
}

.step-head__banner[data-tone='done'] {
  border-color: color-mix(in oklab, var(--color-state-done) 30%, white);
  background: var(--color-state-done-surface);
  color: var(--color-state-done);
}

.step-head__banner-icon {
  flex: none;
  inline-size: 20px;
  block-size: 20px;
  margin-block-start: 2px;
}

.step-head__banner-title {
  margin: 0;
  font-size: var(--text-base);
  font-weight: var(--weight-semibold);
}

.step-head__banner-body {
  margin: 4px 0 0;
  color: var(--color-ink-800);
  font-size: var(--text-base);
  line-height: var(--leading-normal);
  white-space: pre-line;
}

.step-head__lead {
  margin: 0;
  color: var(--color-ink-700);
  font-size: var(--text-md);
  line-height: var(--leading-normal);
  text-wrap: pretty;
}

.step-head__example {
  margin: 0;
  color: var(--color-ink-600);
  font-size: var(--text-base);
  line-height: var(--leading-normal);
}

.step-head__example strong {
  color: var(--color-ink-800);
  font-weight: var(--weight-semibold);
}

@media (forced-colors: active) {
  .step-head__banner {
    border-color: CanvasText;
  }
}
</style>
