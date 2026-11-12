<template>
  <section
    class="rounded-2xl border px-5 py-6 sm:px-8"
    :class="kind === 'plan' || kind === 'trial' ? 'border-brand-100 bg-brand-50/50' : 'border-ink-100 bg-white'"
    :aria-labelledby="titleId"
    :data-testid="`batch-fill-blocked-${kind}`"
  >
    <div class="grid gap-6 md:grid-cols-[minmax(0,1fr)_minmax(0,18rem)] md:items-center">
      <div class="min-w-0">
        <h2
          :id="titleId"
          class="text-lg font-semibold text-balance text-ink-900"
        >
          {{ title }}
        </h2>
        <p class="mt-1.5 max-w-prose text-sm leading-relaxed text-ink-600">
          {{ body }}
        </p>

        <ul
          v-if="kind === 'ineligible' && blockers.length"
          class="mt-4 flex flex-col gap-2"
        >
          <li
            v-for="blocker in blockers"
            :key="blocker.code"
            class="flex items-start gap-2 text-sm text-ink-800"
          >
            <UIcon
              name="i-heroicons-no-symbol"
              class="mt-0.5 size-4 shrink-0 text-ink-500"
              aria-hidden="true"
            />
            <span>
              {{ $t(`batch_fill.blocked.reasons.${blocker.code}`) }}
              <span
                v-if="blocker.fields?.length"
                class="text-ink-500"
              >({{ blocker.fields.join(', ') }})</span>
            </span>
          </li>
        </ul>

        <div class="mt-5 flex flex-wrap items-center gap-2">
          <UButton
            v-if="kind === 'plan' || kind === 'trial'"
            color="primary"
            size="lg"
            class="batch-fill-press"
            icon="i-heroicons-sparkles"
            :label="kind === 'trial' ? $t('batch_fill.blocked.trial_cta') : $t('batch_fill.blocked.plan_cta', { plan: planName })"
            data-testid="batch-fill-upgrade"
            @click="$emit('upgrade')"
          />
          <UButton
            v-if="kind === 'ineligible' && signing"
            color="primary"
            variant="outline"
            size="lg"
            class="batch-fill-press"
            icon="i-heroicons-paper-airplane"
            :to="{ name: 'bulk-send' }"
            :label="$t('batch_fill.blocked.bulk_send_cta')"
          />
          <UButton
            v-if="kind === 'ineligible'"
            color="neutral"
            variant="ghost"
            size="lg"
            class="batch-fill-press"
            icon="i-heroicons-pencil"
            :to="{ name: 'forms-slug-edit', params: { slug: formSlug } }"
            :label="$t('batch_fill.blocked.edit_form')"
          />
          <UButton
            color="neutral"
            variant="ghost"
            size="lg"
            class="batch-fill-press"
            icon="i-heroicons-question-mark-circle"
            :to="helpLink"
            :label="$t('batch_fill.blocked.learn_more')"
          />
        </div>
      </div>

      <!-- What the tab looks like once it is available, drawn rather than captured. -->
      <figure
        v-if="kind === 'plan' || kind === 'trial'"
        class="m-0 hidden rounded-xl border border-ink-100 bg-white p-3 shadow-sm md:block"
        aria-hidden="true"
      >
        <div
          v-for="(row, index) in sample"
          :key="index"
          class="flex items-center gap-2 border-b border-ink-100 py-2 last:border-b-0"
        >
          <span
            class="size-4 shrink-0 rounded border"
            :class="row.ticked ? 'border-brand-500 bg-brand-500' : 'border-ink-300'"
          />
          <span class="min-w-0 flex-1 truncate text-xs text-ink-800">{{ row.name }}</span>
          <span
            class="shrink-0 rounded-full px-2 py-0.5 text-xs tabular-nums"
            :class="row.done ? 'bg-green-50 text-green-800' : 'bg-ink-50 text-ink-500'"
          >{{ row.status }}</span>
        </div>
        <figcaption class="mt-2 text-xs text-ink-500">
          {{ $t('batch_fill.blocked.sample_caption') }}
        </figcaption>
      </figure>
    </div>
  </section>
</template>

<script setup>
import { computed, useId } from 'vue'

/**
 * The tab when batch fill cannot run here, and why: on a plan without it, in
 * a trial that holds it back, on a form it cannot fill (with every reason, and
 * the way to bulk send when the reason is a signature), or on an installation
 * that switched it off.
 */
const props = defineProps({
  kind: { type: String, required: true },
  blockers: { type: Array, default: () => [] },
  targetPlan: { type: String, default: 'lite' },
  formSlug: { type: String, default: '' },
})

defineEmits(['upgrade'])

const { t } = useI18n()
const titleId = `batch-fill-blocked-${useId()}`

const planName = computed(() => t(`plan_limits.plan_labels.${props.targetPlan || 'lite'}`))
const signing = computed(() => props.blockers.some(blocker => ['signature_field', 'signing_flow'].includes(blocker.code)))

const title = computed(() => t(`batch_fill.blocked.${props.kind}_title`))
const body = computed(() => (props.kind === 'ineligible' && signing.value
  ? t('batch_fill.blocked.ineligible_signing_body')
  : t(`batch_fill.blocked.${props.kind}_body`, { plan: planName.value })))

const helpLink = '/help/batch-fill-from-a-list'

const sample = computed(() => [
  { name: t('batch_fill.blocked.sample_1'), status: '#142', ticked: false, done: true },
  { name: t('batch_fill.blocked.sample_2'), status: t('batch_fill.blocked.sample_expected'), ticked: true, done: false },
  { name: t('batch_fill.blocked.sample_3'), status: t('batch_fill.blocked.sample_expected_2'), ticked: true, done: false },
])
</script>
