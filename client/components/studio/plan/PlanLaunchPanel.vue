<template>
  <section
    class="flex flex-col"
    :class="docked ? 'gap-1.5' : 'gap-4 rounded-2xl border border-ink-200/80 bg-white p-4 shadow-[0_10px_30px_-22px_rgba(15,23,42,0.45)] sm:p-5'"
    aria-labelledby="studio-launch-title"
    data-testid="studio-launch"
  >
    <h2 id="studio-launch-title" class="text-base font-semibold text-ink-900" :class="{ 'sr-only': docked }">{{ t('studio.plan.launch.title') }}</h2>

    <!-- On the request's page, what will be touched -->
    <dl v-if="!docked" class="flex flex-col gap-2 text-sm">
      <div class="flex items-center gap-2 text-ink-800">
        <dt class="sr-only">{{ t('studio.runs.documents') }}</dt>
        <UIcon name="i-heroicons-rectangle-stack" class="h-4 w-4 text-ink-400" aria-hidden="true" />
        <dd class="font-medium tabular-nums">{{ t('studio.plan.launch.documents', { count: formatCount(documentCount) }, documentCount) }}</dd>
      </div>
      <div class="flex items-center gap-2 text-ink-800">
        <dt class="sr-only">{{ t('studio.plan.rules') }}</dt>
        <UIcon name="i-heroicons-adjustments-horizontal" class="h-4 w-4 text-ink-400" aria-hidden="true" />
        <dd>{{ t('studio.plan.launch.rules', { count: enabledRules }, enabledRules) }}</dd>
      </div>
    </dl>

    <!-- One next step at a time: the decision still missing, then the check on a few forms, then the run -->
    <template v-if="step === 'blocked'">
      <button
        v-if="blocker === 'legal'"
        type="button"
        class="launch-blocker-link"
        data-testid="studio-launch-blocker"
        @click="emit('focus-blocker', blocker)"
      >
        <UIcon name="i-heroicons-arrow-up" class="h-4 w-4 shrink-0" aria-hidden="true" />
        <span role="status">{{ t('studio.plan.launch.blocked.legal') }}</span>
      </button>
      <p v-else class="flex items-start gap-1.5 text-sm text-amber-900" role="status" data-testid="studio-launch-blocker">
        <UIcon name="i-heroicons-hand-raised" class="mt-0.5 h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
        {{ t(`studio.plan.launch.blocked.${blocker}`) }}
      </p>
    </template>

    <template v-else-if="step === 'check'">
      <UButton
        color="primary"
        :size="docked ? 'md' : 'xl'"
        block
        icon="i-heroicons-eye"
        class="rounded-xl text-white"
        :loading="previewRunning"
        :disabled="previewDisabled || busy"
        :label="previewRunning ? t('studio.dock.preview_running') : t('studio.dock.preview_run', { count: formatCount(previewCount) }, previewCount)"
        aria-describedby="studio-launch-after-check"
        data-testid="studio-launch-preview-run"
        @click="emit('preview')"
      />
      <p id="studio-launch-after-check" class="text-center text-xs leading-5 text-ink-600" data-testid="studio-launch-after-check">
        {{ t('studio.plan.launch.after_check', { count: formatCount(documentCount) }, documentCount) }}
      </p>
    </template>

    <template v-else>
      <!-- Beside the map, one line: the address it goes to is said on hover -->
      <div :class="docked ? '' : 'rounded-xl bg-ink-50 px-3 py-2.5'" :title="docked && email ? t('studio.plan.launch.notify_hint', { email: isolate(email) }) : undefined">
        <UCheckbox
          :model-value="notifyEmail"
          :label="t('studio.plan.launch.notify')"
          :description="email && !docked ? t('studio.plan.launch.notify_hint', { email: isolate(email) }) : undefined"
          :disabled="starting"
          data-testid="studio-launch-notify"
          @update:model-value="emit('update:notifyEmail', $event)"
        />
      </div>
      <!-- The button's width sets its label: the forms it runs on and, when the plan changes
           fewer, how many it changes, side by side where they fit, else one under the other -->
      <div class="launch-cta">
        <UButton
          color="primary"
          :size="docked ? 'md' : 'xl'"
          block
          icon="i-heroicons-play"
          class="rounded-xl shadow-[0_10px_24px_-12px_rgba(37,99,235,0.9)]"
          :loading="starting"
          :disabled="busy || starting"
          :aria-label="ctaChanges && !starting ? `${ctaScope} · ${ctaChanges}` : undefined"
          data-testid="studio-launch-cta"
          @click="emit('start')"
        >
          <span v-if="starting" class="truncate">{{ t('studio.plan.launch.starting') }}</span>
          <span v-else class="launch-cta-label">
            <span>{{ ctaScope }}</span>
            <template v-if="ctaChanges">
              <span class="launch-cta-dot">·</span>
              <span class="launch-cta-changes">{{ ctaChanges }}</span>
            </template>
          </span>
        </UButton>
      </div>
      <slot name="run-note" />
    </template>

    <!-- A moment's wait (the last edit is being saved): said under the step, which stays where it is -->
    <p v-if="busy" class="flex items-center gap-1.5 text-xs text-ink-600" role="status" data-testid="studio-launch-busy">
      <UIcon name="i-heroicons-arrow-path" class="h-3.5 w-3.5 shrink-0 motion-safe:animate-spin" aria-hidden="true" />
      {{ t('studio.plan.launch.blocked.busy') }}
    </p>

    <div v-if="stale" class="flex flex-col gap-2 rounded-xl bg-amber-50 px-3.5 py-3 ring-1 ring-inset ring-amber-200" role="alert" data-testid="studio-launch-stale">
      <p class="flex items-center gap-1.5 text-sm font-semibold text-amber-900">
        <UIcon name="i-heroicons-arrow-path-rounded-square" class="h-4 w-4 shrink-0" aria-hidden="true" />
        {{ t('studio.plan.stale.title') }}
      </p>
      <p class="text-sm leading-6 text-amber-900">{{ t('studio.plan.stale.body') }}</p>
      <p v-if="replanNote" class="text-sm font-medium leading-6 text-amber-900" data-testid="studio-launch-replan-library">{{ replanNote }}</p>
      <UButton
        color="neutral"
        variant="outline"
        size="sm"
        class="self-start"
        icon="i-heroicons-arrow-path"
        :label="t('studio.plan.stale.replan')"
        data-testid="studio-launch-replan"
        @click="emit('replan')"
      />
    </div>
    <p v-else-if="error" class="text-sm text-red-700" role="alert">{{ error }}</p>

    <!-- Beside the map the results' "ביטול כל הבקשה" keeps this promise in sight -->
    <p v-if="!docked" class="flex items-start gap-2 text-xs leading-5 text-ink-600">
      <UIcon name="i-heroicons-shield-check" class="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
      {{ t('studio.plan.launch.safety') }}
    </p>
  </section>
</template>

<script setup>
/**
 * Where the plan becomes a run, one step at a time: the decision still
 * missing, then the check on a few forms, then the run. Each step shows only
 * its own action, so nothing can be skipped or mistaken for allowed.
 */
import { computed } from 'vue'
import { changedForms } from '~/lib/studio/plan'
import { count as formatNumberLocal } from '~/lib/studio/format'

const props = defineProps({
  /** In the library's dock: no frame, and no facts the dock already shows. */
  docked: { type: Boolean, default: false },
  /** In the dock: the check on a few forms is being produced. */
  previewRunning: { type: Boolean, default: false },
  /** How many forms that check reads (the API previews three). */
  previewCount: { type: Number, default: 3 },
  /** Whether the preview cannot be produced now (the plan is locked, or nothing is enabled). */
  previewDisabled: { type: Boolean, default: false },
  documentCount: { type: Number, default: 0 },
  enabledRules: { type: Number, default: 0 },
  /** The plan's changes (`plan.rules`): the run says how many forms they change, when fewer than it runs on. */
  rules: { type: Array, default: null },
  blocker: { type: String, default: null },
  notifyEmail: { type: Boolean, default: false },
  email: { type: String, default: null },
  starting: { type: Boolean, default: false },
  previewDone: { type: Boolean, default: false },
  error: { type: String, default: null },
  /** The library changed after the plan was approved; the server refused to run it. */
  stale: { type: Boolean, default: false },
  /** Said before «הכנת מתווה מחדש» when the new מתווה cannot keep the request's forms: it covers the whole library. */
  replanNote: { type: String, default: '' },
})

const emit = defineEmits(['update:notifyEmail', 'start', 'replan', 'preview', 'focus-blocker'])

/** A moment's wait while the last edit is saved: not a step of its own. */
const busy = computed(() => props.blocker === 'busy')

/**
 * The one next step: a decision still missing (or a reason it cannot run),
 * then the check on a few forms until a fresh one exists, then the run.
 */
const step = computed(() => {
  if (props.blocker && !busy.value) return 'blocked'
  return props.previewDone ? 'run' : 'check'
})

const { t, locale } = useI18n()

const ctaScope = computed(() => t('studio.plan.launch.cta', { count: formatCount(props.documentCount) }, props.documentCount))

/** "השינוי יחול על 346 טפסים", beside the scope it runs on. */
const ctaChanges = computed(() => {
  const count = changedForms(props.rules, props.documentCount)
  return count === null ? '' : t('studio.plan.launch.cta_changes', { count: formatCount(count) }, count)
})

function formatCount(value) {
  return formatNumberLocal(value, locale.value)
}

/** An address is a left-to-right run inside a Hebrew sentence; isolate it so the hyphen stays put. */
function isolate(text) {
  return `\u2068${text}\u2069`
}
</script>

<style scoped>
/* The run's label: its scope and, when fewer, the forms it changes. Where the
   two do not fit side by side on the button (a narrow column), the second goes
   under the first and the dot between them goes. */
.launch-cta {
  container-type: inline-size;
}

.launch-cta-label {
  display: flex;
  min-width: 0;
  flex-wrap: wrap;
  justify-content: center;
  column-gap: 0.375rem;
  text-align: center;
}

.launch-cta-changes {
  font-weight: 400;
}

@container (max-width: 28rem) {
  .launch-cta-dot {
    display: none;
  }

  .launch-cta-changes {
    flex-basis: 100%;
  }
}

.launch-blocker-link {
  display: inline-flex;
  align-items: center;
  gap: 0.375rem;
  align-self: flex-start;
  border-radius: var(--ui-radius);
  font-size: 0.8125rem;
  font-weight: 600;
  color: var(--color-amber-800, #92400e);
  text-decoration: underline;
  text-decoration-color: transparent;
  text-underline-offset: 3px;
  transition: text-decoration-color 150ms ease-out;
}

.launch-blocker-link:hover {
  text-decoration-color: currentColor;
}

.launch-blocker-link:focus-visible {
  outline: 2px solid var(--color-brand-500);
  outline-offset: 2px;
}
</style>
