<template>
  <!-- In the dock beside the map: the title and the steps, nothing else -->
  <section v-if="compact" class="flex flex-col gap-3" aria-labelledby="studio-planning-title" aria-busy="true" data-testid="studio-planning">
    <h3 id="studio-planning-title" class="text-sm font-semibold text-ink-900">{{ t('studio.plan.planning.title') }}</h3>
    <ol class="flex flex-col gap-2.5">
      <li v-for="(step, index) in steps" :key="step" class="flex items-center gap-2.5 text-sm">
        <span
          class="flex h-6 w-6 shrink-0 items-center justify-center rounded-full ring-1 ring-inset t-default"
          :class="index < active ? 'bg-emerald-50 text-emerald-600 ring-emerald-200' : index === active ? 'bg-brand-50 text-brand-600 ring-brand-200' : 'bg-white text-ink-400 ring-ink-200'"
          aria-hidden="true"
        >
          <UIcon v-if="index < active" name="i-heroicons-check" class="h-3.5 w-3.5" />
          <UIcon v-else-if="index === active" name="i-heroicons-arrow-path" class="h-3.5 w-3.5 motion-safe:animate-spin" />
          <span v-else class="h-1.5 w-1.5 rounded-full bg-ink-300" />
        </span>
        <span :class="index <= active ? 'font-medium text-ink-900' : 'text-ink-500'">{{ t(`studio.plan.planning.steps.${step}`) }}</span>
      </li>
    </ol>
  </section>

  <section
    v-else
    class="overflow-hidden rounded-2xl border border-ink-200/70 bg-white"
    aria-labelledby="studio-planning-title"
    aria-busy="true"
    data-testid="studio-planning"
  >
    <div class="flex flex-col gap-6 p-6 sm:flex-row sm:items-start sm:p-8">
      <div class="studio-planning-sheet relative mx-auto h-36 w-[6.5rem] shrink-0 sm:mx-0" aria-hidden="true">
        <span class="absolute inset-0 translate-x-2 translate-y-2 rounded-md bg-white ring-1 ring-ink-200" />
        <span class="absolute inset-0 translate-x-1 translate-y-1 rounded-md bg-white ring-1 ring-ink-200" />
        <span class="absolute inset-0 overflow-hidden rounded-md bg-white shadow-sm ring-1 ring-ink-200">
          <span class="absolute end-3 top-3 h-4 w-4 rounded-full bg-ink-200" />
          <span class="absolute end-9 top-3.5 h-1.5 w-10 rounded-full bg-ink-200" />
          <span v-for="line in 6" :key="line" class="absolute end-3 h-1 rounded-full bg-ink-100" :style="{ top: `${2.25 + line * 0.85}rem`, width: `${55 + ((line * 17) % 30)}%` }" />
          <span class="studio-planning-scan absolute inset-x-0 h-8" />
        </span>
      </div>

      <div class="min-w-0 flex-1">
        <h2 id="studio-planning-title" class="text-lg font-semibold text-ink-900">{{ t('studio.plan.planning.title') }}</h2>
        <p class="mt-1 max-w-xl text-sm leading-6 text-ink-600">{{ t('studio.plan.planning.body') }}</p>

        <ol class="mt-5 flex flex-col gap-2.5">
          <li v-for="(step, index) in steps" :key="step" class="flex items-center gap-2.5 text-sm">
            <span
              class="flex h-6 w-6 shrink-0 items-center justify-center rounded-full ring-1 ring-inset t-default"
              :class="index < active ? 'bg-emerald-50 text-emerald-600 ring-emerald-200' : index === active ? 'bg-brand-50 text-brand-600 ring-brand-200' : 'bg-white text-ink-400 ring-ink-200'"
              aria-hidden="true"
            >
              <UIcon v-if="index < active" name="i-heroicons-check" class="h-3.5 w-3.5" />
              <UIcon v-else-if="index === active" name="i-heroicons-arrow-path" class="h-3.5 w-3.5 motion-safe:animate-spin" />
              <span v-else class="h-1.5 w-1.5 rounded-full bg-ink-300" />
            </span>
            <span :class="index <= active ? 'font-medium text-ink-900' : 'text-ink-500'">{{ t(`studio.plan.planning.steps.${step}`) }}</span>
          </li>
        </ol>
      </div>
    </div>
  </section>
</template>

<script setup>
/**
 * While the plan is being written. The steps advance on a clock, not on
 * server events — the API reports only "compiling" — so they describe what
 * is happening rather than claiming progress through it; the last step waits
 * for the real answer.
 */
import { onBeforeUnmount, onMounted, ref } from 'vue'

defineProps({
  /** The dock's form: the title and the steps only. */
  compact: { type: Boolean, default: false },
})

const { t } = useI18n()

const steps = ['read', 'find', 'write']
const active = ref(0)
let timer = null

onMounted(() => {
  timer = setInterval(() => {
    if (active.value < steps.length - 1) active.value++
  }, 3500)
})

onBeforeUnmount(() => clearInterval(timer))
</script>

<style scoped>
.studio-planning-scan {
  background: linear-gradient(to bottom, transparent, color-mix(in oklab, var(--color-brand-500) 16%, transparent), transparent);
  animation: studio-scan 2.4s cubic-bezier(0.22, 1, 0.36, 1) infinite;
}

@keyframes studio-scan {
  from { transform: translateY(-2rem); }
  to { transform: translateY(9rem); }
}

@media (prefers-reduced-motion: reduce) {
  .studio-planning-scan {
    animation: none;
    opacity: 0;
  }
}
</style>
