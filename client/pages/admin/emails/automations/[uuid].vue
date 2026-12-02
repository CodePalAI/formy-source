<template>
  <div class="flex flex-col gap-4">
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div class="min-w-0">
        <h2 class="flex items-center gap-2 text-lg font-semibold text-neutral-900 dark:text-neutral-100">
          {{ isNew ? t('admin.backoffice.email_automations.add') : draft.name }}
          <UBadge
            v-if="!isNew && automation"
            :color="emailAutomationStatusColor(automation.status)"
            variant="subtle"
            size="sm"
          >
            {{ t(`admin.backoffice.email_automations.status.${automation.status}`) }}
          </UBadge>
          <!--
            A shipped journey that has been edited will be reverted by the next
            import unless somebody knows to look. The badge is the only warning
            there is, so it sits on the title rather than in a details panel.
          -->
          <UBadge
            v-if="automation?.is_customized"
            color="warning"
            variant="subtle"
            size="sm"
            icon="i-heroicons-pencil-square"
            data-testid="automation-customized"
          >
            {{ t('admin.backoffice.email_automations.customized') }}
          </UBadge>
        </h2>
        <p
          v-if="!isNew && automation"
          class="mt-0.5 font-mono text-xs text-neutral-500"
          dir="ltr"
        >
          {{ automation.key }}
        </p>
      </div>

      <div class="flex shrink-0 flex-wrap items-center gap-2">
        <UButton
          color="neutral"
          variant="outline"
          size="sm"
          :icon="backIcon"
          to="/admin/emails/automations"
        >
          {{ t('admin.backoffice.email_automations.back') }}
        </UButton>

        <UDropdownMenu
          v-if="!isNew && automation"
          :items="statusMenu"
        >
          <UButton
            color="neutral"
            variant="outline"
            size="sm"
            icon="i-heroicons-arrow-path-rounded-square"
            data-testid="automation-status-menu"
          >
            {{ t('admin.backoffice.email_automations.change_status') }}
          </UButton>
        </UDropdownMenu>

        <UButton
          v-if="automation?.is_customized"
          color="neutral"
          variant="outline"
          size="sm"
          icon="i-heroicons-arrow-uturn-left"
          :loading="restoring"
          data-testid="automation-restore"
          @click="restoreShipped"
        >
          {{ t('admin.backoffice.email_automations.restore_shipped') }}
        </UButton>

        <UButton
          color="primary"
          size="sm"
          icon="i-heroicons-check"
          :loading="saving"
          :disabled="!canSave"
          data-testid="automation-save"
          @click="save"
        >
          {{ t('admin.backoffice.email_automations.save') }}
        </UButton>
      </div>
    </div>

    <UAlert
      v-if="isDirty"
      color="warning"
      variant="subtle"
      icon="i-heroicons-pencil"
      :title="t('admin.backoffice.email_editor.unsaved')"
      :description="t('admin.backoffice.email_editor.save_before_sending')"
      data-testid="automation-dirty"
    />

    <!--
      Anything that would make this journey fail at send time, named before it
      does. A step pointing at a missing template used to be invisible until a
      run died on it; the engine now fails loudly, and this is the same fact
      shown before anybody is enrolled.
    -->
    <div
      v-if="health.length"
      class="flex flex-col gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 dark:border-red-900 dark:bg-red-950"
      data-testid="automation-health"
    >
      <div
        v-for="issue in health"
        :key="`${issue.code}-${issue.step_position}`"
        class="flex items-start gap-2 text-sm"
        :class="issue.level === 'error'
          ? 'text-red-800 dark:text-red-200'
          : 'text-amber-800 dark:text-amber-200'"
      >
        <UIcon
          :name="issue.level === 'error' ? 'i-heroicons-x-circle' : 'i-heroicons-exclamation-triangle'"
          class="mt-0.5 size-4 shrink-0"
          aria-hidden="true"
        />
        <span class="min-w-0">{{ healthMessage(issue) }}</span>
      </div>
    </div>

    <!--
      Promotion is the only irreversible-feeling action here, so it says what
      will happen in the same sentence as the button rather than in a tooltip.
    -->
    <div
      v-if="automation?.status === 'shadow'"
      class="flex flex-wrap items-center gap-3 rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-800 dark:border-blue-900 dark:bg-blue-950 dark:text-blue-200"
      data-testid="automation-shadow-notice"
    >
      <UIcon
        name="i-heroicons-eye"
        class="size-5 shrink-0"
      />
      <p class="min-w-0 flex-1">
        {{ t('admin.backoffice.email_automations.shadow_notice') }}
      </p>
      <UButton
        size="xs"
        color="primary"
        icon="i-heroicons-play-circle"
        data-testid="automation-promote"
        :disabled="isDirty || saving"
        @click="setStatus('active')"
      >
        {{ t('admin.backoffice.email_automations.promote') }}
      </UButton>
    </div>

    <div
      v-if="loadError"
      class="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700 dark:border-red-900 dark:bg-red-950 dark:text-red-300"
    >
      {{ t('admin.backoffice.list.error_title') }}
    </div>

    <div
      v-else-if="isLoading"
      class="space-y-2"
    >
      <USkeleton
        v-for="n in 4"
        :key="n"
        class="h-20 w-full"
      />
    </div>

    <fieldset
      v-else
      :disabled="saving"
      class="grid min-w-0 grid-cols-1 gap-4 lg:grid-cols-3"
    >
      <div class="flex min-w-0 flex-col gap-4 lg:col-span-2">
        <UCard>
          <template #header>
            <h3 class="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
              {{ t('admin.backoffice.email_automations.section_trigger') }}
            </h3>
          </template>

          <div class="flex flex-col gap-4">
            <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <UFormField :label="t('admin.backoffice.email_automations.name_label')">
                <UInput
                  v-model="draft.name"
                  :dir="fieldDir(draft.name)"
                  data-testid="automation-name"
                />
              </UFormField>

              <UFormField
                :label="t('admin.backoffice.email_automations.key_label')"
                :description="t('admin.backoffice.email_automations.key_hint')"
              >
                <UInput
                  v-model="draft.key"
                  dir="ltr"
                  class="font-mono"
                  :disabled="Boolean(automation?.is_system)"
                  data-testid="automation-key"
                />
              </UFormField>
            </div>

            <UFormField :label="t('admin.backoffice.email_automations.description_label')">
              <UTextarea
                v-model="draft.description"
                :dir="fieldDir(draft.description)"
                :rows="2"
                data-testid="automation-description"
              />
            </UFormField>

            <UFormField
              :label="t('admin.backoffice.email_automations.trigger_label')"
              :description="t('admin.backoffice.email_automations.trigger_hint')"
            >
              <USelect
                v-model="draft.trigger_event"
                class="w-full"
                :items="triggerItems"
                data-testid="automation-trigger"
              />
            </UFormField>

            <!--
              Exit events are the thing Make.com had no answer for. A journey
              without one keeps chasing somebody who already did the thing.
            -->
            <UFormField
              :label="t('admin.backoffice.email_automations.exit_label')"
              :description="t('admin.backoffice.email_automations.exit_hint')"
            >
              <USelectMenu
                v-model="draft.exit_events"
                class="w-full"
                multiple
                value-key="value"
                :items="triggerItems"
                data-testid="automation-exit-events"
                :aria-label="t('admin.backoffice.email_automations.exit_label')"
              />
            </UFormField>

            <UFormField
              :label="t('admin.backoffice.email_automations.reentry_label')"
              :description="t('admin.backoffice.email_automations.reentry_hint')"
            >
              <USelect
                v-model="draft.reentry_policy"
                class="w-full"
                :items="reentryItems"
                data-testid="automation-reentry"
              />
            </UFormField>

            <!--
              The goal is what turns a send count into an answer. Without one
              the panel can say how many emails went out but not whether any of
              them did anything, which is the question worth asking.
            -->
            <UFormField
              :label="t('admin.backoffice.email_automations.goal_label')"
              :description="t('admin.backoffice.email_automations.goal_hint')"
            >
              <USelectMenu
                v-model="draft.goal_event"
                class="w-full"
                value-key="value"
                :items="goalItems"
                data-testid="automation-goal"
                :aria-label="t('admin.backoffice.email_automations.goal_label')"
              />
            </UFormField>

            <UFormField
              v-if="draft.goal_event"
              :label="t('admin.backoffice.email_automations.goal_window_label')"
              :description="t('admin.backoffice.email_automations.goal_window_hint')"
            >
              <UInput
                v-model.number="draft.goal_window_hours"
                type="number"
                dir="ltr"
                min="1"
                :placeholder="String(defaultGoalWindow)"
                data-testid="automation-goal-window"
              />
            </UFormField>

            <!--
              Quiet hours were configurable by import only, so the one setting
              that decides whether a journey wakes someone at 03:00 was the one
              setting the panel could not show. Shabbat and festivals are not
              here on purpose: those are a system-wide rule, not a per-journey
              preference.
            -->
            <UFormField
              :label="t('admin.backoffice.email_automations.quiet_label')"
              :description="quietHint"
            >
              <USelect
                v-model="quietMode"
                :items="quietModeItems"
                data-testid="automation-quiet-mode"
              />
            </UFormField>

            <div
              v-if="quietMode === 'custom'"
              class="grid grid-cols-2 gap-3"
            >
              <UFormField :label="t('admin.backoffice.email_automations.quiet_start_label')">
                <USelect
                  v-model="draft.quiet_start"
                  :items="hourItems"
                  data-testid="automation-quiet-start"
                />
              </UFormField>
              <UFormField :label="t('admin.backoffice.email_automations.quiet_end_label')">
                <USelect
                  v-model="draft.quiet_end"
                  :items="hourItems"
                  data-testid="automation-quiet-end"
                />
              </UFormField>
            </div>
          </div>
        </UCard>

        <UCard>
          <template #header>
            <div class="flex items-center justify-between gap-2">
              <h3 class="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
                {{ t('admin.backoffice.email_automations.section_steps') }}
              </h3>
              <UDropdownMenu :items="addStepMenu">
                <UButton
                  size="xs"
                  color="neutral"
                  variant="outline"
                  icon="i-heroicons-plus"
                  data-testid="automation-add-step"
                >
                  {{ t('admin.backoffice.email_automations.add_step') }}
                </UButton>
              </UDropdownMenu>
            </div>
          </template>

          <div
            v-if="!draft.steps.length"
            class="rounded-lg border border-dashed border-neutral-300 p-8 text-center text-sm text-neutral-500 dark:border-neutral-700"
            data-testid="automation-steps-empty"
          >
            {{ t('admin.backoffice.email_automations.steps_empty') }}
          </div>

          <ol
            v-else
            class="flex flex-col gap-2"
            data-testid="automation-steps"
          >
            <li
              v-for="(step, index) in draft.steps"
              :key="step.uid"
              class="rounded-lg border border-neutral-200 p-3 dark:border-neutral-800"
              :data-testid="`automation-step-${index}`"
            >
              <div class="flex items-center gap-2">
                <span
                  class="inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-neutral-100 font-mono text-xs text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300"
                >
                  {{ index + 1 }}
                </span>
                <UIcon
                  :name="emailAutomationStepIcon(step.type)"
                  class="size-4 shrink-0 text-neutral-400"
                />
                <span class="flex-1 text-sm font-medium text-neutral-900 dark:text-neutral-100">
                  {{ t(`admin.backoffice.email_automations.step_type.${step.type}`) }}
                </span>

                <UButton
                  size="xs"
                  color="neutral"
                  variant="ghost"
                  icon="i-heroicons-arrow-up"
                  :disabled="index === 0"
                  :aria-label="t('admin.backoffice.email_automations.move_up')"
                  @click="moveStep(index, -1)"
                />
                <UButton
                  size="xs"
                  color="neutral"
                  variant="ghost"
                  icon="i-heroicons-arrow-down"
                  :disabled="index === draft.steps.length - 1"
                  :aria-label="t('admin.backoffice.email_automations.move_down')"
                  @click="moveStep(index, 1)"
                />
                <UButton
                  size="xs"
                  color="neutral"
                  variant="ghost"
                  icon="i-heroicons-trash"
                  :aria-label="t('admin.backoffice.email_automations.remove_step')"
                  :data-testid="`automation-step-remove-${index}`"
                  @click="draft.steps.splice(index, 1)"
                />
              </div>

              <div class="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                <UFormField
                  v-if="step.type === 'wait'"
                  :label="t('admin.backoffice.email_automations.wait_label')"
                >
                  <div class="flex items-center gap-2">
                    <UInput
                      v-model.number="step.wait_amount"
                      type="number"
                      dir="ltr"
                      min="1"
                      class="w-24"
                      :data-testid="`automation-step-wait-${index}`"
                    />
                    <USelect
                      v-model="step.wait_unit"
                      class="w-32"
                      :items="waitUnitItems"
                    />
                  </div>
                </UFormField>

                <UFormField
                  v-if="step.type === 'send'"
                  :label="t('admin.backoffice.email_automations.template_label')"
                  class="sm:col-span-2"
                >
                  <USelect
                    v-model="step.template_key"
                    class="w-full"
                    :items="templateItems"
                    :data-testid="`automation-step-template-${index}`"
                    :title="templateItems.find(item => item.value === step.template_key)?.label"
                  />
                </UFormField>

                <!--
                  Conditions are offered on send steps too, not only on
                  condition steps: attaching the check to the send is what makes
                  "still true at delivery" the default rather than an extra step
                  somebody has to remember.
                -->
                <UFormField
                  v-if="step.type !== 'exit'"
                  :label="t('admin.backoffice.email_automations.conditions_label')"
                  :description="t('admin.backoffice.email_automations.conditions_hint')"
                  class="sm:col-span-2"
                >
                  <USelectMenu
                    v-model="step.conditions"
                    class="w-full"
                    multiple
                    value-key="value"
                    :items="conditionItems"
                    :data-testid="`automation-step-conditions-${index}`"
                    :aria-label="t('admin.backoffice.email_automations.conditions_label')"
                  />
                </UFormField>
              </div>
            </li>
          </ol>
        </UCard>
      </div>

      <div class="flex flex-col gap-4">
        <!--
          Whether the journey worked. Conversion is attributed only to runs that
          actually sent something, so this is not "how often the goal happens"
          but "how often it happened after we mailed someone".
        -->
        <UCard v-if="!isNew && conversion.goal_event">
          <template #header>
            <h3 class="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
              {{ t('admin.backoffice.email_automations.section_conversion') }}
            </h3>
          </template>

          <div
            class="grid grid-cols-3 gap-3 text-center"
            data-testid="automation-conversion"
          >
            <div>
              <p class="font-mono text-lg text-neutral-900 dark:text-neutral-100">
                {{ conversion.enrolled ?? 0 }}
              </p>
              <p class="text-xs text-neutral-500">
                {{ t('admin.backoffice.email_automations.conversion_enrolled') }}
              </p>
            </div>
            <div>
              <p class="font-mono text-lg text-neutral-900 dark:text-neutral-100">
                {{ conversion.converted ?? 0 }}
              </p>
              <p class="text-xs text-neutral-500">
                {{ t('admin.backoffice.email_automations.conversion_converted') }}
              </p>
            </div>
            <div>
              <p
                class="font-mono text-lg text-neutral-900 dark:text-neutral-100"
                data-testid="automation-conversion-rate"
              >
                {{ formatRate(conversion.conversion_rate) }}
              </p>
              <p class="text-xs text-neutral-500">
                {{ t('admin.backoffice.email_automations.conversion_rate') }}
              </p>
            </div>
          </div>

          <p class="mt-3 text-xs text-neutral-400">
            {{ t('admin.backoffice.email_automations.conversion_goal_note', {
              event: conversion.goal_event,
              hours: conversion.goal_window_hours ?? defaultGoalWindow,
            }) }}
          </p>
        </UCard>

        <!--
          The funnel. Reach is cumulative, so the drop between two rows is the
          number of people a step stopped; a send with high reach and near-zero
          sends is a condition that never passes, which is the failure mode
          that hides longest.
        -->
        <UCard v-if="!isNew">
          <template #header>
            <h3 class="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
              {{ t('admin.backoffice.email_automations.section_funnel') }}
            </h3>
          </template>

          <div
            v-if="!funnel.length"
            class="text-sm text-neutral-500"
          >
            {{ t('admin.backoffice.email_automations.funnel_empty') }}
          </div>

          <ol
            v-else
            class="flex flex-col gap-3"
            data-testid="automation-funnel"
          >
            <li
              v-for="row in funnel"
              :key="row.position"
              :data-testid="`automation-funnel-${row.position}`"
            >
              <div class="flex items-baseline justify-between gap-2 text-xs">
                <span class="min-w-0 truncate text-neutral-700 dark:text-neutral-300">
                  {{ row.summary }}
                </span>
                <span class="shrink-0 font-mono text-neutral-500">
                  {{ row.reached }}
                </span>
              </div>
              <div class="mt-1 h-1.5 overflow-hidden rounded-full bg-neutral-100 dark:bg-neutral-800">
                <div
                  class="h-full rounded-full bg-brand-500"
                  :style="{ width: `${emailFunnelShare(row.reached, funnelTotal) ?? 0}%` }"
                />
              </div>
              <p
                v-if="row.stopped_here || row.sent !== null"
                class="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-neutral-400"
              >
                <span v-if="row.sent !== null">
                  {{ t('admin.backoffice.email_automations.funnel_sent', { count: row.sent }) }}
                </span>
                <!--
                  Reached but not emailed: a failed condition, a suppression or
                  an unsubscribe. Nothing else in the panel shows this, and it
                  is usually where a silent journey is broken.
                -->
                <span
                  v-if="row.not_sent"
                  :data-testid="`automation-funnel-${row.position}-not-sent`"
                >
                  {{ t('admin.backoffice.email_automations.funnel_not_sent', { count: row.not_sent }) }}
                </span>
                <span v-if="row.stopped_here">
                  {{ t('admin.backoffice.email_automations.funnel_stopped', { count: row.stopped_here }) }}
                </span>
                <span v-if="row.open_rate !== null && row.open_rate !== undefined">
                  {{ t('admin.backoffice.email_automations.funnel_opened', { rate: formatRate(row.open_rate) }) }}
                </span>
                <span v-if="row.click_rate !== null && row.click_rate !== undefined">
                  {{ t('admin.backoffice.email_automations.funnel_clicked', { rate: formatRate(row.click_rate) }) }}
                </span>
                <span
                  v-if="row.converted"
                  class="text-emerald-600 dark:text-emerald-400"
                >
                  {{ t('admin.backoffice.email_automations.funnel_converted', { count: row.converted }) }}
                </span>
              </p>
            </li>
          </ol>
        </UCard>

        <UCard v-if="!isNew">
          <template #header>
            <h3 class="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
              {{ t('admin.backoffice.email_automations.section_runs') }}
            </h3>
          </template>

          <div
            v-if="runsError"
            class="text-sm text-red-600 dark:text-red-400"
            role="alert"
            data-testid="automation-runs-error"
          >
            <p>{{ t('admin.backoffice.list.error_title') }}</p>
            <UButton
              class="mt-2"
              size="xs"
              color="neutral"
              variant="outline"
              @click="refetchRuns"
            >
              {{ t('admin.backoffice.list.retry') }}
            </UButton>
          </div>
          <USkeleton
            v-else-if="runsLoading"
            class="h-20 w-full"
          />
          <div
            v-else-if="!runs.length"
            data-testid="automation-runs-empty"
            class="text-sm text-neutral-500"
          >
            {{ t('admin.backoffice.email_automations.runs_empty') }}
          </div>

          <ul
            v-else
            class="flex flex-col gap-2"
            data-testid="automation-runs"
          >
            <li
              v-for="run in runs"
              :key="run.id"
              class="flex items-start gap-2 text-xs"
            >
              <UBadge
                :color="runColor(run.status)"
                variant="subtle"
                size="sm"
              >
                {{ t(`admin.backoffice.email_automations.run_status.${run.status}`) }}
              </UBadge>
              <div class="min-w-0 flex-1">
                <p
                  class="truncate text-neutral-600 dark:text-neutral-400"
                  dir="ltr"
                >
                  {{ run.email }}
                </p>
                <p
                  v-if="run.exit_reason"
                  class="mt-1 break-words text-neutral-500"
                  dir="auto"
                  :data-testid="`automation-run-reason-${run.id}`"
                >
                  {{ emailAutomationRunReasonLabel(run.exit_reason, t, te) }}
                </p>
              </div>
              <BackofficeTimeAgo
                :value="run.created_at"
                class="shrink-0 text-neutral-400"
              />
              <!--
                A failed run holds its position at the step it died on, so a
                retry resumes there rather than mailing the earlier steps a
                second time. Only offered on failures for that reason.
              -->
              <UButton
                v-if="run.status === 'failed'"
                size="xs"
                color="neutral"
                variant="ghost"
                icon="i-heroicons-arrow-path"
                :loading="retryingRunId === run.id"
                :aria-label="t('admin.backoffice.email_automations.retry_run')"
                :title="t('admin.backoffice.email_automations.retry_run')"
                :data-testid="`automation-run-retry-${run.id}`"
                @click="retryRun(run)"
              />
            </li>
          </ul>
        </UCard>

        <!--
          Variables for the selected trigger, with samples. Without this an
          author has to guess what a template can reference and finds out by
          sending themselves a test with an empty greeting.
        -->
        <UCard v-if="selectedTrigger?.variables?.length">
          <template #header>
            <h3 class="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
              {{ t('admin.backoffice.email_automations.section_variables') }}
            </h3>
          </template>

          <ul class="flex flex-col gap-1.5">
            <li
              v-for="variable in selectedTrigger.variables"
              :key="variable.key"
              class="flex items-baseline justify-between gap-2 text-xs"
            >
              <code
                class="shrink-0 text-neutral-700 dark:text-neutral-300"
                dir="ltr"
              >{{ variable.key }}</code>
              <span class="min-w-0 truncate text-neutral-400">{{ variable.label }}</span>
            </li>
          </ul>
        </UCard>
      </div>
    </fieldset>
  </div>
</template>

<script setup>
import { computed, ref } from 'vue'
import cloneDeep from '~/lib/cloneDeep'
import { fieldDir } from '~/lib/bidi.js'
import { useEmailEditorDraft } from '~/composables/useEmailEditorDraft.js'
import { useBackofficeEmailAutomation, useBackofficeEmailAutomationOptions, useBackofficeEmailAutomationRuns, useBackofficeEmailAutomationMutations } from '~/composables/query/useBackoffice.js'
import {
  emailAutomationStatusColor,
  emailAutomationStatusIcon,
  emailAutomationStepIcon,
  emailAutomationRunReasonLabel,
  emailFunnelShare,
  emailRate,
} from '~/lib/backoffice/emails.js'

definePageMeta({
  middleware: 'admin',
  layout: 'dashboard',
})

const { t, te, locale } = useI18n()
const { backIcon } = useAppDirection()
const route = useRoute()
const router = useRouter()
const alert = useAlert()

const formatRate = (value) => emailRate(value, locale.value)

const restoring = ref(false)
const retryingRunId = ref(null)

const STATUSES = ['draft', 'shadow', 'active', 'paused']

const isNew = computed(() => route.params.uuid === 'new')
const uuid = computed(() => (isNew.value ? null : route.params.uuid))

const { data: options } = useBackofficeEmailAutomationOptions()
const {
  data: record,
  isLoading,
  error: loadError,
} = useBackofficeEmailAutomation(uuid)
const {
  data: runsPage,
  isLoading: runsLoading,
  error: runsError,
  refetch: refetchRuns,
} = useBackofficeEmailAutomationRuns(uuid, { per_page: 10 }, { refetchInterval: 15000 })
const mutations = useBackofficeEmailAutomationMutations()

// `show` puts the resource under `data` because `additional()` needs somewhere
// to put `meta`, and Laravel adds the wrapper even under `withoutWrapping()`.
// Read through it, tolerating a bare body so the page survives either shape.
const resource = computed(() => record.value?.data ?? record.value ?? null)

const automation = computed(() => (isNew.value ? null : resource.value))
const funnel = computed(() => record.value?.meta?.funnel || [])
const conversion = computed(() => record.value?.meta?.conversion || {})
const funnelTotal = computed(() => funnel.value[0]?.reached || 0)
const runs = computed(() => runsPage.value?.data || [])

useChildBreadcrumbs(() => [
  { label: t('admin.backoffice.email_automations.title'), to: '/admin/emails/automations' },
  { label: isNew.value ? t('admin.backoffice.email_automations.add') : automation.value?.name || '' },
])

let uid = 0
const newStep = (type) => ({
  uid: ++uid,
  type,
  template_key: null,
  wait_amount: type === 'wait' ? 1 : null,
  wait_unit: 'days',
  conditions: [],
})

const BLANK = {
  key: '',
  name: '',
  description: '',
  trigger_event: 'user.registered',
  trigger_filters: null,
  exit_events: [],
  reentry_policy: 'once',
  goal_event: null,
  goal_window_hours: null,
  quiet_mode: 'inherit',
  quiet_start: 21,
  quiet_end: 8,
  steps: [],
}

/**
 * Minutes are what the scheduler stores; an amount plus a unit is what a human
 * reads. Converting on the way in picks the largest unit that divides evenly so
 * "3 days" does not come back as "4320 minutes".
 */
const splitWait = (minutes) => {
  const value = Number(minutes) || 0
  if (value && value % (60 * 24) === 0) return { wait_amount: value / (60 * 24), wait_unit: 'days' }
  if (value && value % 60 === 0) return { wait_amount: value / 60, wait_unit: 'hours' }
  return { wait_amount: value, wait_unit: 'minutes' }
}

const toMinutes = (step) => {
  const amount = Number(step.wait_amount) || 0
  if (step.wait_unit === 'days') return amount * 60 * 24
  if (step.wait_unit === 'hours') return amount * 60
  return amount
}

function automationDraft(value) {
  const quiet = value.quiet_hours
  return {
    key: value.key,
    name: value.name,
    description: value.description || '',
    trigger_event: value.trigger_event,
    trigger_filters: value.trigger_filters ?? null,
    exit_events: value.exit_events || [],
    reentry_policy: value.reentry_policy,
    goal_event: value.goal_event || null,
    goal_window_hours: value.goal_window_hours || null,
    quiet_mode: quiet?.enabled === false ? 'off' : quiet?.start != null ? 'custom' : 'inherit',
    quiet_start: quiet?.start ?? BLANK.quiet_start,
    quiet_end: quiet?.end ?? BLANK.quiet_end,
    steps: (value.steps || []).map((step) => ({
      uid: ++uid,
      type: step.type,
      template_key: step.template_key,
      conditions: step.conditions || [],
      ...splitWait(step.wait_minutes),
    })),
  }
}

const { draft, isDirty, signature, load, commit } = useEmailEditorDraft(automation, BLANK, {
  map: automationDraft,
  serialize: (value) => JSON.stringify(value, (key, entry) => key === 'uid' ? undefined : entry),
  confirmLeave: () => window.confirm(t('forms.unsaved_changes_confirm')),
})

const triggerItems = computed(() =>
  (options.value?.triggers || []).map((trigger) => ({
    label: trigger.label,
    value: trigger.key,
  })),
)

const conditionItems = computed(() =>
  (options.value?.conditions || []).map((condition) => ({
    label: condition.label,
    value: condition.key,
  })),
)

const templateItems = computed(() =>
  (options.value?.templates || []).map((template) => ({
    label: `${template.name} (${template.key})`,
    value: template.key,
  })),
)

const reentryItems = computed(() =>
  ['once', 'after_completion', 'always'].map((value) => ({
    label: t(`admin.backoffice.email_automations.reentry.${value}`),
    value,
  })),
)

/**
 * A goal is any trigger the bus already emits, plus an explicit "none" so a
 * journey can be measured on sends alone. Reusing the trigger list keeps the
 * two in step: the API rejects a goal it cannot observe.
 */
const goalItems = computed(() => [
  { label: t('admin.backoffice.email_automations.goal_none'), value: null },
  ...triggerItems.value,
])

const defaultGoalWindow = computed(() => options.value?.default_goal_window_hours || 168)

// `quiet_mode` is UI-only; the API stores a shape, not a mode.
const quietMode = computed({
  get: () => draft.quiet_mode,
  set: (value) => {
    draft.quiet_mode = value
  },
})

const pad = (hour) => String(hour).padStart(2, '0') + ':00'

const hourItems = computed(() =>
  Array.from({ length: 24 }, (_, hour) => ({ label: pad(hour), value: hour })),
)

const quietModeItems = computed(() =>
  ['inherit', 'off', 'custom'].map((value) => ({
    label: t(`admin.backoffice.email_automations.quiet_mode.${value}`),
    value,
  })),
)

// Names the window actually inherited rather than repeating a hardcoded pair
// that config is free to change underneath the panel.
const quietHint = computed(() => {
  if (draft.quiet_mode === 'off') return t('admin.backoffice.email_automations.quiet_hint_off')
  if (draft.quiet_mode === 'custom') return t('admin.backoffice.email_automations.quiet_hint_custom')

  const fallback = options.value?.default_quiet_hours || {}
  if (fallback.start === null || fallback.start === undefined) {
    return t('admin.backoffice.email_automations.quiet_hint_inherit_none')
  }

  return t('admin.backoffice.email_automations.quiet_hint_inherit', {
    start: pad(fallback.start),
    end: pad(fallback.end),
  })
})

const waitUnitItems = computed(() =>
  ['minutes', 'hours', 'days'].map((value) => ({
    label: t(`admin.backoffice.email_automations.unit.${value}`),
    value,
  })),
)

const selectedTrigger = computed(() =>
  (options.value?.triggers || []).find((trigger) => trigger.key === draft.trigger_event),
)

const addStepMenu = computed(() => [
  ['wait', 'send', 'condition', 'exit'].map((type) => ({
    label: t(`admin.backoffice.email_automations.step_type.${type}`),
    icon: emailAutomationStepIcon(type),
    onSelect: () => draft.steps.push(newStep(type)),
  })),
])

const statusMenu = computed(() => [
  STATUSES.filter((status) => status !== automation.value?.status).map((status) => ({
    label: t('admin.backoffice.email_automations.move_to', {
      status: t(`admin.backoffice.email_automations.status.${status}`),
    }),
    icon: emailAutomationStatusIcon(status),
    disabled: saving.value || (status === 'active' && isDirty.value),
    onSelect: () => setStatus(status),
  })),
])

const runColor = (status) =>
  ({
    active: 'info',
    completed: 'success',
    exited: 'neutral',
    failed: 'error',
  })[status] || 'neutral'

const moveStep = (index, delta) => {
  const target = index + delta
  if (target < 0 || target >= draft.steps.length) return
  const [step] = draft.steps.splice(index, 1)
  draft.steps.splice(target, 0, step)
}

const canSave = computed(() => !loadError.value && !isLoading.value && Boolean(draft.key && draft.name && draft.steps.length) && (isNew.value || isDirty.value))
const saving = ref(false)

// null inherits the global window; the API rejects a half-filled pair, so the
// two hours are only ever sent together.
const quietPayload = () => {
  if (draft.quiet_mode === 'off') return { enabled: false }
  if (draft.quiet_mode === 'custom') {
    return { enabled: true, start: draft.quiet_start, end: draft.quiet_end }
  }

  return null
}

const payload = () => ({
  key: draft.key,
  name: draft.name,
  description: draft.description || null,
  trigger_event: draft.trigger_event,
  trigger_filters: draft.trigger_filters,
  exit_events: draft.exit_events,
  reentry_policy: draft.reentry_policy,
  goal_event: draft.goal_event || null,
  // A blank window means "use the configured default", which the API fills in.
  // Sending 0 would be a real value and would convert nothing.
  goal_window_hours: draft.goal_event ? draft.goal_window_hours || null : null,
  quiet_hours: quietPayload(),
  steps: draft.steps.map((step) => ({
    type: step.type,
    template_key: step.type === 'send' ? step.template_key : null,
    wait_minutes: step.type === 'wait' ? toMinutes(step) : null,
    conditions: step.conditions?.length ? step.conditions : null,
  })),
})

const save = () => {
  const submitted = signature()
  saving.value = true
  const request = isNew.value
    ? mutations.create.mutateAsync(cloneDeep(payload()))
    : mutations.update.mutateAsync({ uuid: uuid.value, payload: cloneDeep(payload()) })

  return request
    .then((saved) => {
      commit(saved, submitted)
      alert.success(t('admin.backoffice.email_automations.saved'))
      if (isNew.value && saved?.uuid) {
        return router.replace(`/admin/emails/automations/${saved.uuid}`)
      }
    })
    .catch((err) =>
      alert.error(err?.data?.message || t('admin.backoffice.email_automations.save_failed')),
    )
    .finally(() => {
      saving.value = false
    })
}

// Going live starts real sends to real customers, and switching off strands
// everyone mid-journey. Both deserve a question, not just a banner.
// `shadow` is intentionally absent — it enrols but never sends, so there is
// nothing to warn about.
const confirmStatus = (status, name) => {
  const key = { active: 'activate', paused: 'deactivate', draft: 'deactivate' }[status]
  if (!key) return true

  return window.confirm(t(`admin.backoffice.email_automations.confirm.${key}`, { name }))
}

const setStatus = (status) => {
  if (!confirmStatus(status, automation.value?.name)) return Promise.resolve()

  return mutations.updateStatus
    .mutateAsync({ uuid: uuid.value, status })
    .then(() => alert.success(t('admin.backoffice.email_automations.status_changed')))
    .catch((err) =>
      alert.error(err?.data?.message || t('admin.backoffice.email_automations.status_failed')),
    )
}

const health = computed(() => automation.value?.health || [])

const healthMessage = (issue) =>
  t(`admin.backoffice.email_automations.health_${issue.code}`, {
    position: (issue.step_position ?? 0) + 1,
    template: issue.template_key || '',
  })

const restoreShipped = () => {
  if (!window.confirm(t('admin.backoffice.email_automations.restore_confirm'))) return

  restoring.value = true

  return mutations.restoreShipped
    .mutateAsync(uuid.value)
    .then((restored) => {
      load(restored)
      alert.success(t('admin.backoffice.email_automations.restored'))
    })
    .catch((err) =>
      alert.error(err?.data?.message || t('admin.backoffice.email_automations.restore_failed')),
    )
    .finally(() => {
      restoring.value = false
    })
}

const retryRun = (run) => {
  retryingRunId.value = run.id

  return mutations.retryRun
    .mutateAsync({ uuid: uuid.value, runId: run.id })
    .then(() => alert.success(t('admin.backoffice.email_automations.run_retried')))
    .catch((err) =>
      alert.error(err?.data?.message || t('admin.backoffice.email_automations.retry_failed')),
    )
    .finally(() => {
      retryingRunId.value = null
    })
}
</script>
