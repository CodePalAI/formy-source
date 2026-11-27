<template>
  <div
    class="template-demo-success mx-auto flex w-full max-w-xl flex-col items-center px-2 py-3 text-center"
  >
    <!-- Eyebrow badge: this was only a demo, not a real submission -->
    <span
      class="inline-flex items-center gap-1.5 rounded-full bg-brand-50 px-3 py-1 text-xs font-semibold text-brand-700 ring-1 ring-inset ring-brand-200"
    >
      <UIcon
        name="i-heroicons-eye"
        class="h-3.5 w-3.5"
        aria-hidden="true"
      />
      {{ t('templates_page.demo_success.badge') }}
    </span>

    <!-- Celebration icon — deliberately NOT a checkmark, so it never reads as
         "your answers were received". -->
    <div
      class="mt-5 flex h-16 w-16 items-center justify-center rounded-2xl bg-brand-gradient text-white shadow-glow-brand"
    >
      <UIcon
        name="i-heroicons-sparkles-20-solid"
        class="h-8 w-8"
        aria-hidden="true"
      />
    </div>

    <h2 class="mt-5 text-2xl font-bold tracking-tight text-ink-900 sm:text-3xl">
      {{ t('templates_page.demo_success.title') }}
    </h2>
    <p class="mt-3 max-w-lg text-base leading-relaxed text-ink-600">
      {{ t('templates_page.demo_success.body') }}
    </p>

    <!-- "Your real form will work exactly like this" — the reassurance that they
         can have this too, spelled out as concrete next steps. -->
    <div
      class="mt-6 w-full rounded-2xl border border-brand-100 bg-brand-50/50 p-5 text-start"
    >
      <p class="text-sm font-semibold text-ink-900">
        {{ t('templates_page.demo_success.benefits_title') }}
      </p>
      <ul class="mt-3 space-y-2.5">
        <li
          v-for="benefit in benefits"
          :key="benefit"
          class="flex items-start gap-2.5 text-sm leading-6 text-ink-700"
        >
          <UIcon
            name="i-heroicons-check-circle-20-solid"
            class="mt-0.5 h-5 w-5 shrink-0 text-brand-600"
            aria-hidden="true"
          />
          <span>{{ benefit }}</span>
        </li>
      </ul>
    </div>

    <!-- Primary (create/fork this template) + secondary (replay demo) -->
    <div class="mt-6 flex w-full flex-col items-center gap-2.5">
      <TrackClick
        name="template_demo_success_create_clicked"
        :properties="{ template: templateSlug }"
        class="w-full"
      >
        <UButton
          block
          color="primary"
          size="lg"
          class="min-h-12 justify-center font-semibold"
          :to="useTemplateTo"
          leading-icon="i-heroicons-sparkles-20-solid"
          :label="t('templates_page.demo_success.primary_cta')"
        />
      </TrackClick>
      <UButton
        block
        color="neutral"
        variant="ghost"
        size="lg"
        class="min-h-11 justify-center"
        icon="i-heroicons-arrow-path-20-solid"
        :label="t('templates_page.demo_success.restart_cta')"
        @click="$emit('restart')"
      />
    </div>

    <!-- Trust row: mirrors the copy under the hero CTA on the template page. -->
    <ul
      class="mt-5 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-xs text-ink-500"
    >
      <li class="flex items-center gap-1.5">
        <LandingIcon
          name="check"
          class="h-3.5 w-3.5 shrink-0 text-emerald-600"
          :stroke-width="2.6"
        />
        <span>{{ collectsSignatures ? t('templates_page.no_submissions_limit', { count: freeSubmissionLimit }) : t('templates_page.free_unlimited_responses') }}</span>
      </li>
    </ul>
  </div>
</template>

<script setup>
import { computed } from "vue"
import { useI18n } from "vue-i18n"
import TrackClick from "~/components/global/TrackClick.vue"

defineProps({
  // Route location that creates a form from this template (registers first for
  // guests). Passed from the template page so this component stays presentational.
  useTemplateTo: {
    type: [Object, String],
    default: null,
  },
  // Slug forwarded to analytics only.
  templateSlug: {
    type: String,
    default: "",
  },
  freeSubmissionLimit: {
    type: [Number, String],
    default: 0,
  },
  // False for a template with no signature question: its responses are not
  // metered on any plan, so the trust row says so instead of naming the
  // signed-document allowance.
  collectsSignatures: {
    type: Boolean,
    default: true,
  },
})

defineEmits(["restart"])

const { t } = useI18n()

const benefits = computed(() => [
  t("templates_page.demo_success.benefit_copy"),
  t("templates_page.demo_success.benefit_edit"),
  t("templates_page.demo_success.benefit_share"),
])
</script>
