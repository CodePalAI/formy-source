<template>
  <div class="inline-flex flex-wrap items-center justify-center gap-2">
    <SegmentedControl
      :model-value="modelValue"
      :options="billingCycleOptions"
      :aria-label="t('pricing.billing_cycle.monthly') + ' / ' + t('pricing.billing_cycle.yearly')"
      :size="size"
      @update:model-value="set"
    />
    <div
      v-if="modelValue"
      class="inline-flex shrink-0 items-center rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold leading-4 text-emerald-700 shadow-sm"
    >
      {{ t('pricing.billing_cycle.save_discount') }}
    </div>
    <button
      v-else
      type="button"
      class="inline-flex min-h-9 shrink-0 items-center rounded-full border border-neutral-200 bg-white px-3 py-1.5 text-xs font-semibold leading-4 text-neutral-600 shadow-sm t-default hover:border-emerald-200 hover:bg-emerald-50 hover:text-emerald-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-500"
      @click="set(true)"
    >
      {{ t('pricing.billing_cycle.switch_to_yearly') }}
    </button>
  </div>
</template>

<script setup>
const { t } = useI18n()

defineProps({
  modelValue: { type: Boolean, required: true },
  /**
   * The public pricing grid renders this as its primary control on a touch
   * screen, so it asks for the taller variant; the in-app modal keeps `sm`.
   */
  size: { type: String, default: 'sm' }
})
const emit = defineEmits(['update:modelValue'])

const billingCycleOptions = computed(() => ([
  { value: false, label: t('pricing.billing_cycle.monthly') },
  { value: true, label: t('pricing.billing_cycle.yearly') }
]))

const set = (value) => {
  emit('update:modelValue', value)
}
</script>
