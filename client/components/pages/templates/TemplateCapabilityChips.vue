<template>
  <!--
    TemplateCapabilityChips — "what's already built into this form" on a
    template page (SEO + GEO plan item #10). The chips are read from the form
    definition the page previews and copies (lib/templates/template-capability-chips.js):
    each one links the page that explains the capability while that page is
    live, and names the plan it needs when that is not Free. A form with more
    questions than Free publishes says so, with its own count.
  -->
  <section
    class="rounded-xl border border-neutral-200 bg-neutral-50/60 p-5 text-start sm:p-6"
    :aria-labelledby="chips.length ? 'template-capabilities-heading' : undefined"
    data-testid="template-capabilities"
  >
    <template v-if="chips.length">
      <h2
        id="template-capabilities-heading"
        class="text-lg font-bold text-neutral-900"
      >
        מה כבר בנוי בטופס
      </h2>
      <p class="mt-1 text-sm leading-6 text-neutral-600">
        היכולות של Formy שהטופס בתבנית הזו כבר משתמש בהן. הן מגיעות איתו כשמשתמשים בתבנית, ואפשר לשנות כל אחת מהן בעורך.
      </p>
      <ul class="mt-4 flex flex-wrap gap-2">
        <li
          v-for="chip in chips"
          :key="chip.id"
          class="min-w-0"
        >
          <NuxtLink
            v-if="chip.owner"
            :to="chip.owner.path"
            class="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-brand-200 bg-white px-3 py-1.5 text-sm font-semibold text-brand-800 transition-colors hover:border-brand-300 hover:bg-brand-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2"
            :data-testid="`template-capability-${chip.id}`"
          >
            <LandingIcon
              :name="chip.icon"
              class="h-4 w-4 shrink-0 text-brand-600"
            />
            <span>{{ chip.label }}<span
              v-if="chip.gate"
              class="font-normal text-neutral-600"
            > · {{ chip.gate }}</span></span>
          </NuxtLink>
          <span
            v-else
            class="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-neutral-200 bg-white px-3 py-1.5 text-sm font-medium text-neutral-800"
            :data-testid="`template-capability-${chip.id}`"
          >
            <LandingIcon
              :name="chip.icon"
              class="h-4 w-4 shrink-0 text-neutral-500"
            />
            <span>{{ chip.label }}<span
              v-if="chip.gate"
              class="font-normal text-neutral-600"
            > · {{ chip.gate }}</span></span>
          </span>
        </li>
      </ul>
    </template>
    <p
      v-if="questionCap"
      :class="['text-sm leading-6 text-neutral-700', chips.length ? 'mt-4' : '']"
      data-testid="template-question-cap"
    >
      בטופס הזה {{ questionCap.count }} שאלות. במסלול החינמי אפשר לפרסם טופס עם עד {{ questionCap.limit }} שאלות, ולכן כדי לפרסם אותו כמו שהוא צריך מסלול בתשלום ({{ questionCap.tierLabel }}), או להסיר ממנו שאלות.
    </p>
  </section>
</template>

<script setup>
defineProps({
  /** templateCapabilityChips() of the form the page renders. */
  chips: { type: Array, default: () => [] },
  /** freePlanQuestionCap() of the same form, or null. */
  questionCap: { type: Object, default: null },
})
</script>
