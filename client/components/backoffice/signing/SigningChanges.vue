<template>
  <SigningSection
    id="changes"
    :title="label('changes.title')"
    :description="label('changes.description')"
    data-testid="signing-changes"
  >
    <details
      class="group rounded-lg border border-neutral-200 dark:border-neutral-800"
      :open="changes.length === 0 || undefined"
    >
      <summary class="flex min-h-10 cursor-pointer list-none items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-neutral-800 outline-none hover:bg-neutral-50 focus-visible:ring-2 focus-visible:ring-primary-500 dark:text-neutral-200 dark:hover:bg-neutral-900">
        <UIcon
          name="i-heroicons-plus"
          class="size-4 text-neutral-400"
          aria-hidden="true"
        />
        <span class="grow">{{ label('changes.propose_title') }}</span>
        <UIcon
          name="i-heroicons-chevron-down"
          class="size-4 text-neutral-400 transition-transform group-open:rotate-180"
          aria-hidden="true"
        />
      </summary>
      <form
        class="space-y-4 border-t border-neutral-200 p-3 sm:p-4 dark:border-neutral-800"
        @submit.prevent="submitChange"
      >
        <div class="grid gap-4 md:grid-cols-[minmax(0,16rem)_minmax(0,1fr)]">
          <UFormField
            :label="label('changes.action')"
            required
          >
            <USelect
              v-model="form.action"
              :items="actionOptions"
              class="w-full"
            />
          </UFormField>
          <UFormField
            :label="label('changes.description_label')"
            :help="label('changes.description_help')"
            :error="descriptionError"
            required
          >
            <UTextarea
              v-model="form.parameter"
              :dir="fieldDir(form.parameter)"
              :rows="2"
              autoresize
              class="w-full"
            />
          </UFormField>
        </div>

        <div
          class="flex items-start gap-2 rounded-lg px-3 py-2.5 text-sm"
          :class="isReducing ? 'bg-amber-50 text-amber-900 dark:bg-amber-950/30 dark:text-amber-200' : 'bg-neutral-50 text-neutral-700 dark:bg-neutral-900 dark:text-neutral-300'"
          data-testid="change-safety"
        >
          <UIcon
            :name="isReducing ? 'i-heroicons-clock' : 'i-heroicons-shield-check'"
            class="mt-0.5 size-4 shrink-0"
            aria-hidden="true"
          />
          <p>{{ isReducing ? label('changes.reducing_help') : label('changes.increasing_help') }}</p>
        </div>

        <UFormField
          v-if="isReducing"
          :label="label('changes.emergency_reason')"
          :help="label('changes.emergency_reason_help')"
          :error="emergencyError"
        >
          <UTextarea
            v-model="form.emergency_reason"
            :dir="fieldDir(form.emergency_reason)"
            :rows="2"
            autoresize
            class="w-full"
          />
        </UFormField>

        <div class="flex justify-end">
          <UButton
            :disabled="!canCreate"
            :loading="pending"
            @click="submitChange"
          >
            {{ label('changes.create') }}
          </UButton>
        </div>
      </form>
    </details>

    <ul
      v-if="changes.length"
      class="divide-y divide-neutral-100 rounded-lg border border-neutral-200 dark:divide-neutral-900 dark:border-neutral-800"
    >
      <li
        v-for="change in changes"
        :key="change.id"
        class="flex flex-col gap-3 px-3 py-3 lg:flex-row lg:items-start lg:justify-between"
        :data-testid="`change-${change.id}`"
      >
        <div class="min-w-0 space-y-1.5">
          <div class="flex flex-wrap items-center gap-2">
            <p class="text-sm font-semibold text-neutral-950 dark:text-neutral-50">
              {{ enumLabel('change_action', change.action) }}
            </p>
            <UBadge
              :color="statusColor(change.status)"
              variant="subtle"
              size="sm"
            >
              {{ enumLabel('change_status', change.status) }}
            </UBadge>
            <UBadge
              v-if="change.safety_direction"
              :color="change.safety_direction === 'reducing' ? 'warning' : 'neutral'"
              variant="outline"
              size="sm"
            >
              {{ enumLabel('safety', change.safety_direction) }}
            </UBadge>
          </div>
          <p
            v-if="change.parameters?.description"
            class="text-sm text-neutral-700 dark:text-neutral-300"
          >
            {{ change.parameters.description }}
          </p>
          <p
            v-else-if="change.scope?.hold_id"
            class="text-sm text-neutral-700 dark:text-neutral-300"
          >
            {{ label('changes.scope') }}:
            <span
              class="font-mono text-xs"
              dir="ltr"
            >{{ change.scope.hold_id }}</span>
          </p>
          <p class="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-neutral-500">
            <span
              class="font-mono"
              dir="ltr"
              :title="change.id"
            >{{ shortId(change.id) }}</span>
            <span :aria-label="t('admin.signing_service.changes.approvals', { count: approvalCount(change.approvals), required: change.required_approvals ?? 1 })">
              <UIcon
                name="i-heroicons-user-group"
                class="me-0.5 inline size-3.5 align-[-2px]"
                aria-hidden="true"
              />
              <span
                class="font-mono tabular-nums"
                dir="ltr"
              >{{ approvalCount(change.approvals) }}/{{ change.required_approvals ?? 1 }}</span>
            </span>
            <span
              v-if="timing(change)"
              :class="timing(change).tone"
              :title="timing(change).title"
            >{{ timing(change).text }}</span>
            <span
              v-if="change.expires_at && ['proposed', 'approved'].includes(change.status)"
              :title="absolute(change.expires_at)"
            >{{ label('changes.expires', { time: relative(change.expires_at, now) }) }}</span>
          </p>
          <p
            v-if="change.emergency_reason"
            class="text-xs text-amber-800 dark:text-amber-300"
          >
            {{ label('changes.emergency') }} · {{ change.emergency_reason }}
          </p>
          <details
            v-if="change.result || change.payload_digest"
            class="text-xs text-neutral-500"
          >
            <summary class="cursor-pointer select-none">
              {{ label('changes.digest') }}
            </summary>
            <dl class="mt-1 space-y-1">
              <div v-if="change.payload_digest">
                <dt class="sr-only">
                  {{ label('changes.digest') }}
                </dt>
                <dd
                  class="break-all font-mono"
                  dir="ltr"
                >
                  {{ change.payload_digest }}
                </dd>
              </div>
              <div v-if="change.result">
                <dt>{{ label('changes.result') }}</dt>
                <dd
                  class="break-all font-mono"
                  dir="ltr"
                >
                  {{ typeof change.result === 'string' ? change.result : JSON.stringify(change.result) }}
                </dd>
              </div>
            </dl>
          </details>
        </div>
        <div
          v-if="canApproveChange(change) || change.status === 'approved' || canCancelChange(change)"
          class="flex shrink-0 flex-wrap items-center gap-2"
        >
          <UButton
            v-if="canApproveChange(change)"
            size="sm"
            icon="i-heroicons-check"
            :loading="pending"
            @click="approve(change)"
          >
            {{ label('changes.approve') }}
          </UButton>
          <UButton
            v-if="change.status === 'approved'"
            size="sm"
            color="warning"
            icon="i-heroicons-bolt"
            :disabled="!canExecuteChange(change, new Date(now))"
            :loading="pending"
            @click="execute(change)"
          >
            {{ label('changes.execute') }}
          </UButton>
          <UButton
            v-if="canCancelChange(change)"
            size="sm"
            color="neutral"
            variant="ghost"
            @click="cancel(change)"
          >
            {{ label('changes.cancel') }}
          </UButton>
        </div>
      </li>
    </ul>
    <p
      v-else
      class="rounded-lg border border-dashed border-neutral-200 px-3 py-6 text-center text-sm text-neutral-500 dark:border-neutral-800"
    >
      {{ label('changes.empty') }}
    </p>
  </SigningSection>
</template>

<script setup>
import { computed, reactive } from 'vue'
import { fieldDir } from '~/lib/bidi.js'
import SigningSection from './SigningSection.vue'
import { approvalCount, buildChangePayload, canApproveChange, canCancelChange, canExecuteChange, changeActions, hasEnoughDescription, hasEnoughReason, isSafetyReducingChange } from '~/lib/signing/admin-signing-service.js'

const props = defineProps({
  changes: { type: Array, default: () => [] },
  pending: { type: Boolean, default: false },
  create: { type: Function, required: true },
  approve: { type: Function, required: true },
  execute: { type: Function, required: true },
  cancel: { type: Function, required: true },
  now: { type: Number, default: () => Date.now() },
})

const { t, label, enumLabel, absolute, relative } = useSigningServiceFormat()
const form = reactive({ action: changeActions[0], parameter: '', emergency_reason: '' })

const actionOptions = computed(() => changeActions.map(value => ({ label: enumLabel('change_action', value), value })))
const isReducing = computed(() => isSafetyReducingChange(form.action))
const descriptionError = computed(() => form.parameter && !hasEnoughDescription(form.parameter) ? label('validation.min_10') : undefined)
const emergencyError = computed(() => form.emergency_reason && !hasEnoughReason(form.emergency_reason) ? label('validation.min_20') : undefined)
const canCreate = computed(() => {
  if (!hasEnoughDescription(form.parameter)) return false
  if (isReducing.value && form.emergency_reason && !hasEnoughReason(form.emergency_reason)) return false
  return true
})

function shortId(id) {
  const value = String(id ?? '')
  return value.length > 13 ? `${value.slice(0, 8)}…` : value
}

function statusColor(status) {
  return { proposed: 'info', approved: 'primary', executed: 'success', failed: 'error', cancelled: 'neutral', expired: 'neutral' }[status] || 'neutral'
}

function timing(change) {
  if (change.status === 'executed' && change.executed_at) return { text: label('changes.executed', { time: relative(change.executed_at, props.now) }), title: absolute(change.executed_at), tone: '' }
  if (!['proposed', 'approved'].includes(change.status)) return null
  if (change.emergency_reason || !change.not_before) return change.status === 'approved' ? { text: label('changes.ready'), tone: 'text-green-700 dark:text-green-400' } : null
  if (new Date(change.not_before).getTime() <= props.now) return { text: label('changes.ready'), tone: 'text-green-700 dark:text-green-400', title: absolute(change.not_before) }
  return { text: label('changes.executable_at', { time: relative(change.not_before, props.now) }), title: absolute(change.not_before), tone: '' }
}

function submitChange() {
  if (!canCreate.value) return
  return Promise.resolve(props.create(buildChangePayload({ ...form, parameter: form.parameter.trim(), emergency_reason: form.emergency_reason.trim() }))).then((ok) => {
    if (!ok) return
    form.action = changeActions[0]
    form.parameter = ''
    form.emergency_reason = ''
  })
}
</script>
