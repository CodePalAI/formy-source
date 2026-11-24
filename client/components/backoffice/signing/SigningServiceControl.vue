<template>
  <SigningSection
    id="control"
    :title="label('control.title')"
    :description="description"
    data-testid="signing-control"
    :data-mode="mode"
  >
    <template v-if="mode === 'recovery'">
      <div>
        <h3 class="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
          {{ label('control.recovery_title') }}
        </h3>
        <ol class="mt-2 divide-y divide-neutral-100 rounded-lg border border-neutral-200 dark:divide-neutral-900 dark:border-neutral-800">
          <li
            v-for="(step, index) in steps"
            :key="step.key"
            class="flex flex-wrap items-start gap-3 px-3 py-3"
            :data-testid="`recovery-step-${step.key}`"
            :data-done="step.done ? 'true' : 'false'"
          >
            <span
              class="flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold"
              :class="step.done ? 'bg-green-100 text-green-800 dark:bg-green-900/60 dark:text-green-200' : 'border border-neutral-300 text-neutral-600 dark:border-neutral-700 dark:text-neutral-400'"
            >
              <UIcon
                v-if="step.done"
                name="i-heroicons-check"
                class="size-4"
                :aria-label="label('readiness_ok')"
              />
              <span
                v-else
                dir="ltr"
              >{{ index + 1 }}</span>
            </span>
            <div class="min-w-0 flex-1">
              <p class="text-sm font-medium text-neutral-900 dark:text-neutral-100">
                {{ label(`control.steps.${step.key}.title`) }}
                <span
                  v-if="step.optional"
                  class="ms-1 text-xs font-normal text-neutral-500"
                >({{ label('control.optional') }})</span>
              </p>
              <p class="mt-0.5 text-sm text-neutral-600 dark:text-neutral-400">
                {{ stepText(step) }}
              </p>
            </div>
            <UButton
              v-if="!step.done && step.key !== 'operator'"
              size="xs"
              color="neutral"
              variant="ghost"
              trailing-icon="i-heroicons-arrow-left"
              :ui="{ trailingIcon: 'ltr:rotate-180' }"
              @click="$emit('jump', step.section)"
            >
              {{ label(`control.steps.${step.key}.action`) }}
            </UButton>
          </li>
        </ol>
      </div>

      <div
        class="rounded-lg border border-neutral-200 bg-neutral-50 p-3 dark:border-neutral-800 dark:bg-neutral-900"
        data-testid="resume-operator"
      >
        <div class="flex items-start gap-3">
          <UIcon
            name="i-heroicons-command-line"
            class="mt-0.5 size-5 shrink-0 text-neutral-500"
            aria-hidden="true"
          />
          <div class="min-w-0 flex-1">
            <h3 class="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
              {{ label('control.operator_title') }}
            </h3>
            <p class="mt-1 text-sm text-neutral-600 dark:text-neutral-400">
              {{ label('control.operator_body') }}
            </p>
            <code
              dir="ltr"
              class="mt-2 block select-all overflow-x-auto whitespace-nowrap rounded-md bg-white px-2.5 py-1.5 font-mono text-xs text-neutral-800 ring-1 ring-neutral-200 dark:bg-neutral-950 dark:text-neutral-200 dark:ring-neutral-800"
              data-testid="resume-command"
            >{{ resumeCommand }}</code>
          </div>
        </div>
      </div>

      <details class="group rounded-lg border border-neutral-200 dark:border-neutral-800">
        <summary class="flex min-h-10 cursor-pointer list-none items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-neutral-700 outline-none hover:bg-neutral-50 focus-visible:ring-2 focus-visible:ring-primary-500 dark:text-neutral-300 dark:hover:bg-neutral-900">
          <span class="grow">{{ label('control.repause_title') }}</span>
          <UIcon
            name="i-heroicons-chevron-down"
            class="size-4 text-neutral-400 transition-transform group-open:rotate-180"
            aria-hidden="true"
          />
        </summary>
        <div class="space-y-4 border-t border-neutral-200 p-3 dark:border-neutral-800">
          <p class="text-sm text-neutral-600 dark:text-neutral-400">
            {{ label('control.repause_body') }}
          </p>
          <SigningPauseForm
            :pending="pending"
            :submit="pause"
            :submit-label="label('control.repause_title')"
            secondary
          />
        </div>
      </details>
    </template>

    <template v-else-if="mode === 'emergency_paused'">
      <SigningPauseForm
        :pending="pending"
        :submit="pause"
        :submit-label="label('control.repause_title')"
        secondary
      />
    </template>

    <template v-else-if="mode === 'unreachable'">
      <div class="flex items-start gap-3 rounded-lg border border-red-200 bg-red-50/70 p-3 text-sm text-red-900 dark:border-red-900 dark:bg-red-950/30 dark:text-red-200">
        <UIcon
          name="i-heroicons-signal-slash"
          class="mt-0.5 size-5 shrink-0"
          aria-hidden="true"
        />
        <p>{{ unreachableDetail }}</p>
      </div>
    </template>

    <template v-else>
      <SigningPauseForm
        :pending="pending"
        :submit="pause"
        :submit-label="label('control.pause')"
      />
    </template>
  </SigningSection>
</template>

<script setup>
import { computed } from 'vue'
import SigningPauseForm from './SigningPauseForm.vue'
import SigningSection from './SigningSection.vue'
import { canOfferResume, failingChecks, operatorCommand, recoverySteps } from '~/lib/signing/admin-signing-service.js'

const props = defineProps({
  status: { type: Object, default: null },
  incident: { type: Object, default: null },
  isEmergency: { type: Boolean, default: false },
  pending: { type: Boolean, default: false },
  pause: { type: Function, required: true },
  now: { type: Number, default: () => Date.now() },
})
defineEmits(['jump'])

const { t, label, enumLabel, relative } = useSigningServiceFormat()

const mode = computed(() => {
  if (props.status?.plane?.reachable === false) return 'unreachable'
  if (canOfferResume(props.status)) return props.isEmergency ? 'emergency_paused' : 'recovery'
  return 'pause'
})

const description = computed(() => ({
  recovery: label('control.paused_body'),
  emergency_paused: label('control.emergency_paused_body'),
  unreachable: label('control.unreachable_body'),
  pause: label('control.running_body'),
}[mode.value]))

const unreachableDetail = computed(() => {
  const error = props.status?.plane?.error
  return error ? enumLabel('readiness_detail', error) : label('verdict.unreachable.body')
})

const steps = computed(() => recoverySteps({ status: props.status, incident: props.incident }))
const resumeCommand = computed(() => operatorCommand(props.status, 'resume'))

function stepText(step) {
  if (step.done) {
    if (step.key === 'regulator') return label('control.steps.regulator.done', { time: relative(props.incident?.sent_at, props.now) })
    return label(`control.steps.${step.key}.done`)
  }
  if (step.key === 'readiness') {
    const count = failingChecks(props.status).filter(check => check.key !== 'plane_running').length
    return t('admin.signing_service.control.steps.readiness.todo', { count }, count)
  }
  return label(`control.steps.${step.key}.todo`)
}
</script>
