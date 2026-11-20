<template>
  <div class="mt-4 w-full px-2" data-testid="protected-evidence-notice">
    <div class="mx-auto max-w-xl rounded-2xl border border-primary-200 bg-primary-50/80 p-4 text-start shadow-sm dark:border-primary-900 dark:bg-primary-950/30">
      <div class="flex items-start gap-3">
        <UIcon name="i-heroicons-shield-check" class="mt-0.5 size-5 shrink-0 text-primary-600" />
        <div class="min-w-0 space-y-2">
          <p class="text-sm font-semibold text-primary-950 dark:text-primary-50">{{ t('evidence.signer_notice.title') }}</p>
          <p class="text-sm leading-6 text-primary-900 dark:text-primary-100">{{ t('evidence.signer_notice.body') }}</p>
          <NuxtLink :to="practicePath" target="_blank" class="text-sm font-medium underline underline-offset-4">
            {{ t('evidence.signer_notice.link') }}
          </NuxtLink>
          <label v-if="evidence.capacity_statement" class="mt-2 flex gap-2 rounded-xl bg-white/70 p-3 text-sm text-primary-950 dark:bg-neutral-950/30 dark:text-primary-50">
            <UCheckbox v-model="acknowledged" :aria-label="evidence.capacity_statement" />
            <span>{{ evidence.capacity_statement }}</span>
          </label>
          <p v-if="capacityError" class="text-sm text-red-700 dark:text-red-300">{{ capacityError }}</p>
          <p class="text-xs text-primary-800/80 dark:text-primary-200/80" dir="ltr">{{ evidence.notice_version }}</p>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { EVIDENCE_PRACTICE_STATEMENT_PATH } from '~/lib/signing/evidence.js'

const props = defineProps({
  evidence: { type: Object, required: true },
  modelValue: { type: Boolean, default: false },
  capacityError: { type: String, default: '' },
})
const emit = defineEmits(['update:modelValue'])
const { t } = useI18n()
const practicePath = EVIDENCE_PRACTICE_STATEMENT_PATH
const acknowledged = computed({
  get: () => props.modelValue,
  set: value => emit('update:modelValue', value),
})
</script>
