<template>
  <div class="rounded-2xl border border-neutral-200 bg-white p-4 text-start shadow-sm dark:border-neutral-800 dark:bg-neutral-950" data-testid="evidence-admission-block">
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div>
        <p class="text-xs font-semibold uppercase tracking-[0.18em] text-neutral-500">{{ t('evidence.admission.kicker') }}</p>
        <h3 class="mt-1 font-semibold text-neutral-950 dark:text-neutral-50">{{ t('evidence.admission.title') }}</h3>
      </div>
      <UBadge v-if="admission && !isLoading && !error" :color="admission?.profile === 'protected' ? 'primary' : 'neutral'" variant="subtle">
        {{ admission?.profile === 'protected' ? t('evidence.labels.eligible') : t('evidence.labels.standard') }}
      </UBadge>
    </div>
    <div v-if="isLoading" class="mt-4 space-y-2"><USkeleton class="h-4 w-full" /><USkeleton class="h-4 w-2/3" /></div>
    <UAlert v-else-if="error" class="mt-4" color="warning" variant="subtle" :title="t('evidence.admission.load_failed')" />
    <template v-else-if="admission">
      <dl class="mt-4 grid gap-3 text-sm sm:grid-cols-3">
        <div><dt class="text-neutral-500">{{ t('evidence.admission.used_profile') }}</dt><dd class="font-medium">{{ admission.profile }}</dd></div>
        <div><dt class="text-neutral-500">{{ t('evidence.admission.purpose') }}</dt><dd class="font-medium">{{ admission.purpose }}</dd></div>
        <div>
          <dt class="text-neutral-500">{{ t('evidence.admission.custom_code') }}</dt>
          <dd class="font-medium" data-testid="evidence-admission-custom-code">
            <span v-for="label in customCodeLabels" :key="label" class="block">{{ label }}</span>
          </dd>
        </div>
      </dl>
      <ol v-if="admission.reasons?.length" class="mt-4 space-y-2">
        <li v-for="reason in admission.reasons" :key="reason.code" class="rounded-xl border border-neutral-200 bg-neutral-50 p-3 text-sm dark:border-neutral-800 dark:bg-neutral-900">
          <span class="font-mono text-xs text-neutral-500" dir="ltr">{{ reason.code }}</span>
          <p>{{ reason.message }}</p>
        </li>
      </ol>
      <p v-else class="mt-4 text-sm text-neutral-600 dark:text-neutral-300">{{ t('evidence.admission.no_reasons') }}</p>
    </template>
  </div>
</template>

<script setup>
const props = defineProps({
  admission: { type: Object, default: null },
  isLoading: { type: Boolean, default: false },
  error: { type: Object, default: null },
})
const { t } = useI18n()
const customCodeLabels = computed(() => {
  const state = props.admission?.custom_code
  if (!state) return ['—']
  const labels = []
  if (state.css && state.js) labels.push(t('evidence.admission.custom_code_css_js'))
  else if (state.css) labels.push(t('evidence.admission.custom_code_css'))
  else if (state.js) labels.push(t('evidence.admission.custom_code_js'))
  if (state.blocks) labels.push(t('evidence.admission.custom_code_blocks'))
  return labels.length ? labels : [t('evidence.admission.custom_code_none')]
})
</script>
