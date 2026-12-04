<template>
  <section
    v-if="notice"
    class="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border px-3 py-2"
    :class="notice.blocking
      ? 'border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-100'
      : 'border-ink-200/70 bg-ink-50/70 text-ink-700 dark:border-ink-800 dark:bg-ink-900/40 dark:text-ink-200'"
    :aria-labelledby="titleId"
    data-testid="form-payment-notice"
    :data-reason="notice.reason"
  >
    <UIcon
      :name="notice.blocking ? 'i-heroicons-exclamation-triangle' : 'i-heroicons-beaker'"
      class="size-4 shrink-0"
      :class="notice.blocking ? 'text-amber-600' : 'text-ink-400'"
      aria-hidden="true"
    />
    <p class="min-w-0 flex-1 text-sm">
      <strong
        :id="titleId"
        class="font-semibold"
      >{{ notice.title }}</strong>
      {{ notice.body }}
    </p>
    <UButton
      v-if="notice.action"
      size="xs"
      color="neutral"
      variant="outline"
      class="shrink-0 max-sm:min-h-11"
      :to="notice.action.to"
      data-testid="form-payment-notice-action"
      @click="notice.action.onClick?.()"
    >
      {{ notice.action.label }}
    </UButton>
  </section>
</template>

<script setup>
import { computed, useId } from 'vue'
import { formPlanWorkspace, planFeatureFor } from '~/lib/plan/feature-gates'

/**
 * Why a form that takes payments cannot take a new response right now, on
 * the form's own page, with the one step that fixes it. The server works the
 * reason out; respondents only ever see that the form is unavailable.
 */
const props = defineProps({
  form: { type: Object, required: true },
})

const { t } = useI18n()
const titleId = useId()
const { current: currentWorkspace } = useCurrentWorkspace()
const planWorkspace = computed(() => formPlanWorkspace(props.form, currentWorkspace.value))

const { requestUpgrade } = usePlanFeatureGate(planFeatureFor('form_payments'), {
  workspace: planWorkspace,
  scenario: 'form_payments',
})

const REASONS = ['off', 'plan_required', 'no_connection', 'connection_invalid', 'connection_revoked']

function actionFor(reason) {
  switch (reason) {
    case 'plan_required':
      return { label: t('payments.owner.form_notice.action.upgrade'), onClick: requestUpgrade }
    case 'no_connection':
      return {
        label: t('payments.owner.form_notice.action.editor'),
        to: { name: 'forms-slug-edit', params: { slug: props.form.slug } },
      }
    case 'connection_invalid':
    case 'connection_revoked':
      return {
        label: t('payments.owner.form_notice.action.settings'),
        onClick: () => useAppModals().openWorkspaceSettings('payments'),
      }
    default:
      return null
  }
}

const notice = computed(() => {
  const state = props.form?.payment_state
  if (!state || typeof state !== 'object') return null

  if (state.state === 'unavailable') {
    const reason = REASONS.includes(state.reason) ? state.reason : 'off'
    return {
      reason,
      blocking: true,
      title: t('payments.owner.form_notice.title'),
      body: t(`payments.owner.form_notice.reasons.${reason}`),
      action: actionFor(reason),
    }
  }

  if (state.test_mode === true) {
    return {
      reason: 'test_mode',
      blocking: false,
      title: t('payments.owner.form_notice.test_title'),
      body: t('payments.owner.form_notice.test_body'),
      action: null,
    }
  }

  return null
})
</script>
