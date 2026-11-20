<template>
  <div :data-testid="testId ? `${testId}-root` : undefined">
    <!-- Stays mounted so the announcement is a change inside an existing live region. -->
    <p role="status" class="sr-only">
      {{ visible ? status : '' }}
    </p>
    <section
      v-if="visible"
      :data-testid="testId"
      :aria-labelledby="headingId"
      class="mt-6 rounded-xl bg-brand-50 px-5 pb-5 pt-4 sm:px-6 sm:pb-6"
    >
      <p class="flex items-center gap-2 text-sm font-semibold text-emerald-800" aria-hidden="true">
        <UIcon name="i-lucide-circle-check" class="h-5 w-5 shrink-0 text-emerald-600" aria-hidden="true" />
        {{ status }}
      </p>
      <div class="mt-3">
        <h3 :id="headingId" class="text-xl font-bold leading-snug text-ink-950 [text-wrap:balance]">
          {{ heading }}
        </h3>
        <p class="mt-2 max-w-[62ch] text-base leading-7 text-ink-700">
          {{ body }}
        </p>
        <ol
          v-if="steps.length"
          class="mt-4 grid gap-2 text-sm font-medium text-ink-800"
          :aria-label="stepsLabel"
        >
          <li
            v-for="(step, index) in steps"
            :key="step"
            class="flex items-center gap-2"
          >
            <span
              class="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-white text-xs font-bold text-brand-700 ring-1 ring-brand-200"
              aria-hidden="true"
            >{{ index + 1 }}</span>
            <span>{{ step }}</span>
          </li>
        </ol>
        <div class="mt-5 flex flex-wrap items-center gap-x-5 gap-y-3">
          <NuxtLink
            ref="primaryLink"
            :to="primary.to"
            :data-testid="primaryTestId"
            class="inline-flex min-h-12 items-center justify-center gap-2 rounded-lg bg-brand-gradient-strong px-6 py-3 text-base font-bold text-white shadow-glow-brand t-fast hover:brightness-105 hover:no-underline"
            @click="emit('select')"
          >
            {{ primary.label }}
            <UIcon name="i-lucide-arrow-left" class="h-4 w-4" aria-hidden="true" />
          </NuxtLink>
          <NuxtLink
            v-if="secondary"
            :to="secondary.to"
            class="inline-flex min-h-11 items-center font-semibold text-brand-700 underline underline-offset-4 hover:text-brand-800"
          >
            {{ secondary.label }}
          </NuxtLink>
        </div>
        <p v-if="note" class="mt-4 text-sm leading-6 text-ink-600">
          {{ note }}
        </p>
      </div>
    </section>
  </div>
</template>

<script setup>
const props = defineProps({
  visible: { type: Boolean, default: false },
  status: { type: String, required: true },
  heading: { type: String, required: true },
  headingId: { type: String, required: true },
  body: { type: String, required: true },
  steps: { type: Array, default: () => [] },
  stepsLabel: { type: String, default: 'איך זה עובד' },
  primary: { type: Object, required: true },
  secondary: { type: Object, default: null },
  note: { type: String, default: '' },
  testId: { type: String, default: '' },
  primaryTestId: { type: String, default: undefined },
  journey: { type: Object, default: null },
  trackClicks: { type: Boolean, default: true },
})

const emit = defineEmits(['select'])

const primaryLink = ref(null)
if (props.journey) {
  useJourneyCta(primaryLink, () => props.journey, { trackClicks: props.trackClicks })
}
</script>
