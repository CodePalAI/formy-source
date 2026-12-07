<template>
  <div
    v-if="steps.length"
    class="rounded-xl border border-blue-200 bg-blue-50/80 px-4 py-3 shadow-sm dark:border-blue-900/80 dark:bg-blue-950/40"
  >
    <div class="flex gap-2.5">
      <UIcon
        name="i-heroicons-arrow-path-rounded-square"
        class="mt-0.5 h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400"
      />
      <div class="min-w-0">
        <p class="text-sm font-semibold text-blue-950 dark:text-blue-100">
          {{ $t('signing.respondent_notice.title') }}
        </p>
        <p class="mt-1 text-xs leading-5 text-blue-800 dark:text-blue-200">
          {{ description }}
        </p>
      </div>
    </div>
  </div>
</template>

<script setup>
/**
 * Told to the respondent *before* they submit.
 *
 * Somebody who fills in a form believes they are finished when they press
 * send. If the document then quietly goes to two managers, the first they
 * hear of it is a week later when nothing has happened — and "I thought I was
 * done" is exactly where the support tickets come from.
 *
 * Only role labels are shown, never the recipients' addresses: publishing
 * those on a public form would leak a company's management structure.
 */
const props = defineProps({
  form: { type: Object, default: null },
})

const { t } = useI18n()

const steps = computed(() =>
  (props.form?.signing_flow_enabled ? props.form?.signing_flow_steps || [] : [])
    .filter((step) => step.action !== 'cc'),
)

const description = computed(() => {
  const named = steps.value.map((step) => step.label).filter(Boolean)

  // A chain whose steps were never named still needs to set the expectation,
  // just without pretending to know what the roles are called.
  if (!named.length) {
    return t('signing.respondent_notice.generic', { count: steps.value.length })
  }

  return t('signing.respondent_notice.named', { names: named.join(' → ') })
})
</script>
