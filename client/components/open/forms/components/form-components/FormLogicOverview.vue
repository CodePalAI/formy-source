<template>
  <USlideover
    v-model:open="isOpen"
    :side="isRtl ? 'left' : 'right'"
    :title="t('editor.logic_overview.title')"
    :description="t('editor.logic_overview.description')"
    :ui="{
      content: 'w-full sm:max-w-xl',
      header: 'pe-14',
      body: 'p-0',
    }"
  >
    <template #body>
      <div class="flex h-full flex-col">
        <!--
          The trial panel comes first because the author's question is shaped
          that way: "if someone answers X, what happens?" Outcomes below the
          input that produces them reads as cause and effect; the other order
          reads as a list with a form attached.
        -->
        <section class="shrink-0 border-b border-ink-100 bg-ink-50/60 p-4 sm:p-5">
          <div class="flex items-start justify-between gap-3">
            <div class="min-w-0">
              <h3 class="text-sm font-semibold text-ink-900">
                {{ t('editor.logic_overview.trial_title') }}
              </h3>
              <p class="mt-0.5 text-xs leading-5 text-ink-600">
                {{ t('editor.logic_overview.trial_help') }}
              </p>
            </div>

            <UButton
              v-if="hasTrialAnswers"
              color="neutral"
              variant="ghost"
              size="xs"
              icon="i-heroicons-arrow-path"
              class="shrink-0"
              @click="resetTrial"
            >
              {{ t('editor.logic_overview.trial_reset') }}
            </UButton>
          </div>

          <p
            v-if="overview.conditionFields.length === 0"
            class="mt-3 text-xs text-ink-500"
          >
            {{ t('editor.logic_overview.trial_none') }}
          </p>

          <div
            v-else
            data-testid="logic-trial-panel"
            class="mt-3 grid gap-3 sm:grid-cols-2"
          >
            <div
              v-for="field in overview.conditionFields"
              :key="field.id"
            >
              <label
                :for="`trial-${field.id}`"
                dir="auto"
                class="mb-1 block truncate text-xs font-medium text-ink-700"
              >{{ field.name }}</label>

              <USwitch
                v-if="field.type === 'checkbox'"
                :id="`trial-${field.id}`"
                :model-value="trial[field.id] === true"
                @update:model-value="setTrial(field.id, $event)"
              />

              <USelectMenu
                v-else-if="choicesFor(field)"
                :id="`trial-${field.id}`"
                :model-value="trial[field.id] ?? null"
                :items="choicesFor(field)"
                value-key="value"
                size="sm"
                class="w-full"
                :multiple="field.type === 'multi_select'"
                :placeholder="t('editor.logic_overview.trial_placeholder')"
                @update:model-value="setTrial(field.id, $event)"
              />

              <UInput
                v-else
                :id="`trial-${field.id}`"
                :model-value="trial[field.id] ?? ''"
                :type="inputTypeFor(field)"
                :dir="inputTypeFor(field) === 'text' ? fieldDir(trial[field.id]) : 'ltr'"
                size="sm"
                class="w-full"
                :placeholder="t('editor.logic_overview.trial_placeholder')"
                @update:model-value="setTrial(field.id, $event)"
              />
            </div>
          </div>
        </section>

        <div class="min-h-0 flex-1 overflow-y-auto p-4 sm:p-5">
          <div class="mb-3 flex items-center justify-between gap-3">
            <h3 class="text-sm font-semibold text-ink-900">
              {{ t('editor.logic_overview.rules_title', { count: overview.rules.length }) }}
            </h3>

            <span
              v-if="overview.problemCount > 0"
              class="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800 ring-1 ring-inset ring-amber-200"
            >
              <UIcon
                name="i-heroicons-exclamation-triangle-20-solid"
                class="size-3.5"
              />
              {{ t('editor.logic_overview.problem_count', { count: overview.problemCount }) }}
            </span>
          </div>

          <p
            v-if="overview.rules.length === 0"
            class="rounded-xl border border-dashed border-ink-200 bg-white p-6 text-center text-sm text-ink-500"
          >
            {{ t('editor.logic_overview.empty') }}
          </p>

          <ul
            v-else
            class="space-y-2.5"
          >
            <li
              v-for="rule in evaluatedRules"
              :key="rule.key"
              class="rounded-xl border bg-white p-3.5 t-fast"
              :class="rule.firing === true
                ? 'border-emerald-200 ring-1 ring-emerald-100'
                : 'border-ink-200'"
            >
              <div class="flex items-start justify-between gap-2">
                <div class="flex min-w-0 flex-wrap items-center gap-1.5">
                  <!--
                    One chip per field the rule governs. Copying a rule onto
                    several fields is how most multi-field logic gets built, so
                    the common case here is genuinely a list — and the chip is
                    the way back to the field, which is shorter than a separate
                    link per card and stays right for a rule that governs five.
                  -->
                  <component
                    :is="field.id ? 'button' : 'span'"
                    v-for="field in rule.fields"
                    :key="field.id ?? field.name"
                    dir="auto"
                    :type="field.id ? 'button' : undefined"
                    class="max-w-[12rem] truncate rounded-md bg-ink-100 px-1.5 py-0.5 text-xs font-semibold text-ink-800"
                    :class="field.id ? 'cursor-pointer hover:bg-ink-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-form-color t-fast' : ''"
                    :title="field.id ? t('editor.logic_overview.jump') : undefined"
                    @click="field.id && jumpToField(field.id)"
                  >{{ field.name }}</component>

                  <span
                    v-for="(action, index) in rule.actions"
                    :key="index"
                    class="rounded-md px-1.5 py-0.5 text-xs font-medium"
                    :class="toneClass(action.tone)"
                  >{{ action.text }}</span>
                </div>

                <!--
                  Firing state appears only once the author has set an answer.
                  Before that every rule would read "not firing", which is not a
                  finding — it is an empty form — and a column of grey "no"
                  badges is indistinguishable from a form where everything is
                  broken.
                -->
                <span
                  v-if="rule.firing !== null"
                  class="inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium"
                  :class="rule.firing
                    ? 'bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-200'
                    : 'bg-ink-50 text-ink-500 ring-1 ring-inset ring-ink-200'"
                >
                  <UIcon
                    :name="rule.firing ? 'i-heroicons-bolt-20-solid' : 'i-heroicons-minus-small-20-solid'"
                    class="size-3.5"
                  />
                  {{ rule.firing ? t('editor.logic_overview.firing') : t('editor.logic_overview.not_firing') }}
                </span>
              </div>

              <div
                v-if="rule.summary.parts.length > 0"
                class="mt-2 flex items-start gap-1.5 text-sm"
              >
                <span class="mt-0.5 shrink-0 text-xs font-medium text-ink-500">
                  {{ t('editor.logic_overview.when') }}
                </span>
                <ConditionSummaryLine
                  :summary="rule.summary"
                  chip-class="bg-ink-50 text-ink-800"
                />
              </div>

              <!--
                A rule with no condition at all has no sentence to print, and
                "when —" reads as a rendering fault rather than as the finding
                it is. The problem line below says what is actually wrong.
              -->
              <p
                v-else
                class="mt-2 text-sm text-ink-500"
              >
                {{ t('editor.logic_overview.no_conditions') }}
              </p>

              <p
                v-for="(problem, index) in rule.problems"
                :key="`${problem.code}-${index}`"
                class="mt-2 flex items-start gap-1.5 text-xs leading-5 text-amber-700"
              >
                <UIcon
                  name="i-heroicons-exclamation-triangle-20-solid"
                  class="mt-0.5 size-3.5 shrink-0"
                />
                <span>{{ problemText(problem) }}</span>
              </p>

            </li>
          </ul>
        </div>
      </div>
    </template>
  </USlideover>
</template>

<script setup>
import ConditionSummaryLine from '../form-logic-components/ConditionSummaryLine.vue'
import { collectFormLogic, isolate } from '~/lib/forms/logicOverview.js'
import { fieldDir } from '~/lib/bidi.js'
import { buildConditionSummary } from '~/lib/forms/conditionSummary.js'
import { conditionsMet, hasCompleteConditions } from '~/lib/forms/FormLogicConditionChecker.js'

/**
 * Formy: read every rule on the form in one place, and try them out.
 *
 * Logic is authored inside the field it acts on, which is the right place to
 * write it and the wrong place to check it. Answering "why does this keep
 * appearing?" meant remembering which of eighteen fields carried the rule,
 * opening it, opening the condition popover, reading — then repeating for the
 * next suspect. Nothing anywhere said "these six rules exist".
 *
 * So this lists them, in plain Hebrew, with the problems that make a
 * correct-looking rule misbehave named on the rule itself. And because the
 * condition engine is a pure function that already runs on the client, the same
 * panel can *run* them: set a trial answer and every rule reports whether it
 * fires. No form filling, no publishing, no guessing.
 *
 * Trial answers never touch the form. They live in local state and are thrown
 * away when the panel closes.
 */
const props = defineProps({
  form: { type: Object, required: true },
})

const emit = defineEmits(['jump-to-field'])

const isOpen = defineModel('open', { type: Boolean, default: false })

const { t, locale } = useI18n()
const isRtl = computed(() => ['he', 'ar'].includes(locale.value))

const translate = (key, named) => t(key, named ?? {})

const trial = ref({})

const overview = computed(() => collectFormLogic(props.form, translate))

const hasTrialAnswers = computed(() => Object.keys(trial.value).length > 0)

/**
 * Before any trial answer exists a rule has no firing state — not "false".
 * See the badge's own comment for why the difference matters.
 */
const evaluatedRules = computed(() => overview.value.rules.map((rule) => ({
  ...rule,
  summary: buildConditionSummary(rule.conditions, {
    properties: props.form?.properties || [],
    translate,
    limit: 4,
  }),
  firing: !hasTrialAnswers.value || !hasCompleteConditions(rule.conditions)
    ? null
    : conditionsMet(rule.conditions, trial.value),
})))

function choicesFor(field) {
  const options = field?.[field.type]?.options
  if (!Array.isArray(options) || options.length === 0) return null
  return options.map((option) => ({
    label: String(option.name ?? option),
    value: option.name ?? option,
  }))
}

function inputTypeFor(field) {
  if (['number', 'rating', 'scale', 'slider'].includes(field.type)) return 'number'
  if (field.type === 'date') return 'date'
  return 'text'
}

/**
 * An answer cleared back to nothing is removed rather than stored as `''`, so
 * that clearing the last field returns the panel to its neutral, un-run state
 * instead of leaving every rule reporting "not firing" against a blank answer.
 */
function setTrial(fieldId, value) {
  const next = { ...trial.value }
  const empty = value === null
    || value === undefined
    || value === false
    || (typeof value === 'string' && value.trim() === '')
    || (Array.isArray(value) && value.length === 0)

  if (empty) delete next[fieldId]
  else next[fieldId] = value

  trial.value = next
}

function resetTrial() {
  trial.value = {}
}

/**
 * Green for a rule that turns something on, grey for one that turns something
 * off — a grammar an author can read across a column of cards without reading
 * the words. Showing a field and requiring an answer both add to what the
 * respondent faces, so they share a colour and let the label say which.
 *
 * Amber is deliberately absent: it is the colour of the problem lines below,
 * and "make this field required" printed in warning amber reads as a fault
 * report rather than as the rule working.
 */
function toneClass(tone) {
  return {
    show: 'bg-emerald-50 text-emerald-700',
    require: 'bg-emerald-50 text-emerald-700',
    hide: 'bg-ink-100 text-ink-700',
    optional: 'bg-ink-100 text-ink-700',
    skip: 'bg-violet-50 text-violet-700',
    fill: 'bg-sky-50 text-sky-700',
    end: 'bg-brand-50 text-brand-700',
  }[tone] ?? 'bg-ink-100 text-ink-700'
}

function problemText(problem) {
  return t(`editor.logic_overview.problem_${problem.code.replace(/-/g, '_')}`, {
    field: isolate(problem.fieldName ?? ''),
  })
}

function jumpToField(fieldId) {
  emit('jump-to-field', fieldId)
  isOpen.value = false
}

// Trial answers describe one run-through. Keeping them across an open/close
// would have the author reading last week's answers as this week's result.
watch(isOpen, (open) => {
  if (!open) resetTrial()
})
</script>
