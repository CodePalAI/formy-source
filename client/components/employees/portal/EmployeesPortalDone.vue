<template>
  <div class="done">
    <header class="done__org">
      <span>{{ payload.org?.name }}</span>
    </header>

    <span
      class="done__mark"
      aria-hidden="true"
    >
      <UIcon
        name="i-heroicons-check-20-solid"
        class="done__check"
      />
    </span>

    <h1
      class="done__title"
      tabindex="-1"
      data-portal-heading
    >
      {{ title }}
    </h1>
    <p class="done__lead">
      {{ lead }}
    </p>
    <p
      v-if="inReview"
      class="done__note"
    >
      {{ t('employees.portal.done.review_note') }}
    </p>

    <template v-if="!scoped">
      <h2 class="done__route-title">
        {{ t('employees.portal.done.route_title') }}
      </h2>
      <EmployeesPortalRoute
        class="done__route"
        :items="items"
        :label="t('employees.portal.route_label')"
        @open="item => emit('open', item)"
      />
      <p
        v-if="optionalLeft.length"
        class="done__note"
      >
        {{ t('employees.portal.done.optional_left', { names: optionalLeft.join(', ') }) }}
      </p>
    </template>

    <p class="done__close">
      {{ t('employees.portal.done.close') }}
    </p>
  </div>
</template>

<script setup>
/**
 * The end of the route: every station handed in. Calm, no confetti: a check,
 * what happens next (HR reviews, and will be in touch if something needs a
 * fix), and the finished route with each station checked or "בבדיקה".
 */
import { computed } from 'vue'
import EmployeesPortalRoute from '~/components/employees/portal/EmployeesPortalRoute.vue'

const props = defineProps({
  payload: { type: Object, required: true },
  scoped: { type: Boolean, default: false },
})

const emit = defineEmits(['open'])
const { t } = useI18n()

const items = computed(() => props.payload.items ?? [])
const org = computed(() => props.payload.org?.name || t('employees.portal.done.org_fallback'))
const inReview = computed(() => items.value.some(item => ['submitted', 'review'].includes(item.state)))
const optionalLeft = computed(() => items.value
  .filter(item => item.required === false && item.state === 'missing')
  .map(item => item.station?.name)
  .filter(Boolean))

const title = computed(() => (props.scoped ? t('employees.portal.done.scoped_title') : t('employees.portal.done.title')))
const lead = computed(() => t('employees.portal.done.lead', { org: org.value }))
</script>

<style scoped>
.done {
  display: flex;
  flex-direction: column;
  padding-block-end: 32px;
}

.done__org {
  min-block-size: 32px;
  color: var(--color-ink-700);
  font-size: var(--text-sm);
  font-weight: var(--weight-semibold);
}

.done__mark {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  inline-size: 64px;
  block-size: 64px;
  margin-block-start: 20px;
  border-radius: var(--radius-xl);
  background: var(--color-state-done);
  color: #fff;
  box-shadow: 0 10px 24px -12px color-mix(in oklab, var(--color-state-done) 70%, transparent);
  animation: settle 520ms cubic-bezier(0.32, 0.72, 0, 1) both;
}

.done__check {
  inline-size: 36px;
  block-size: 36px;
}

.done__title {
  margin: 20px 0 0;
  color: var(--color-ink-900);
  font-size: var(--text-2xl);
  font-weight: var(--weight-bold);
  line-height: var(--leading-tight);
  text-wrap: balance;
}

.done__title:focus {
  outline: none;
}

.done__lead {
  margin: 8px 0 0;
  color: var(--color-ink-700);
  font-size: var(--text-md);
  line-height: var(--leading-normal);
}

.done__note {
  margin: 10px 0 0;
  color: var(--color-ink-600);
  font-size: var(--text-base);
  line-height: var(--leading-normal);
}

.done__route-title {
  margin: 28px 0 0;
  color: var(--color-ink-900);
  font-size: var(--text-md);
  font-weight: var(--weight-semibold);
}

.done__route {
  margin-block-start: 8px;
  padding-inline: 10px 8px;
}

.done__close {
  margin: 24px 0 0;
  color: var(--color-ink-500);
  font-size: var(--text-sm);
}

@keyframes settle {
  from {
    opacity: 0;
    transform: scale(0.8);
  }
}

@media (prefers-reduced-motion: reduce) {
  .done__mark {
    animation: none;
  }
}

@media (forced-colors: active) {
  .done__mark {
    border: 2px solid CanvasText;
  }
}
</style>
