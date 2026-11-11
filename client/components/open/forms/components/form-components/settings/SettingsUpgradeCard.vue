<template>
  <section
    class="relative overflow-hidden rounded-2xl border border-amber-300/70 bg-gradient-to-br from-amber-50 via-amber-50/70 to-white p-5 shadow-xs"
  >
    <div class="flex flex-col gap-4 sm:flex-row sm:items-start">
      <div
        class="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-amber-400 to-amber-500 text-white shadow-sm"
        aria-hidden="true"
      >
        <UIcon
          name="i-heroicons-lock-closed"
          class="h-5 w-5"
        />
      </div>
      <div class="min-w-0 flex-1">
        <h4 class="text-base font-semibold text-amber-900">
          {{ title }}
        </h4>
        <p class="mt-1 text-sm leading-relaxed text-amber-800/90">
          {{ description }}
        </p>
        <ul
          v-if="benefits.length"
          class="mt-3 grid gap-1.5 sm:grid-cols-2"
        >
          <li
            v-for="benefit in benefits"
            :key="benefit"
            class="flex items-start gap-1.5 text-[13px] text-amber-900/90"
          >
            <UIcon
              name="i-heroicons-check-circle"
              class="mt-px h-4 w-4 shrink-0 text-amber-500"
            />
            <span>{{ benefit }}</span>
          </li>
        </ul>
        <UButton
          class="mt-4"
          color="warning"
          icon="i-heroicons-sparkles"
          :label="t('plan_limits.upgrade_cta')"
          @click="emit('upgrade')"
        />
      </div>
    </div>
  </section>
</template>

<script setup>
// The single pro-gating treatment for the form settings tabs. Tabs used to
// mix an inline ProTag, a bare UAlert and a bespoke card, which made a locked
// feature look like three different kinds of problem.
defineProps({
  title: {
    type: String,
    required: true,
  },
  description: {
    type: String,
    required: true,
  },
  benefits: {
    type: Array,
    default: () => [],
  },
})

const emit = defineEmits(['upgrade'])

const { t } = useI18n()
</script>
