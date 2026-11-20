<template>
  <div class="flex flex-col gap-5">
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div class="min-w-0">
        <h2 class="text-lg font-semibold text-neutral-900 dark:text-neutral-100">
          {{ t('admin.backoffice.studio_power.title') }}
        </h2>
        <p class="mt-0.5 max-w-prose text-sm text-neutral-600 dark:text-neutral-300">
          {{ t('admin.backoffice.studio_power.description') }}
        </p>
      </div>
      <UButton
        color="neutral"
        variant="outline"
        size="sm"
        icon="i-heroicons-arrow-path"
        :loading="statusQuery.isFetching.value"
        data-testid="studio-power-refresh"
        @click="statusQuery.refetch()"
      >
        {{ t('admin.backoffice.studio_power.refresh') }}
      </UButton>
    </div>

    <div
      v-if="statusQuery.error.value && !status"
      class="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200"
      role="alert"
      data-testid="studio-power-load-failed"
    >
      <span>{{ t('admin.backoffice.studio_power.load_failed') }}</span>
      <UButton
        size="xs"
        color="error"
        variant="outline"
        icon="i-heroicons-arrow-path"
        @click="statusQuery.refetch()"
      >
        {{ t('admin.backoffice.studio_power.retry') }}
      </UButton>
    </div>
    <USkeleton
      v-else-if="!status"
      class="h-64 w-full"
    />
    <template v-else>
      <div
        v-if="notices.length || statusQuery.error.value"
        class="flex flex-col gap-3"
      >
        <div
          v-for="notice in notices"
          :key="notice.key"
          class="flex items-start gap-2 rounded-lg border p-3 text-sm"
          :class="notice.tone === 'warning'
            ? 'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100'
            : 'border-sky-200 bg-sky-50 text-sky-900 dark:border-sky-900 dark:bg-sky-950/40 dark:text-sky-100'"
          :data-testid="`studio-power-notice-${notice.key}`"
        >
          <UIcon
            :name="notice.tone === 'warning' ? 'i-heroicons-exclamation-triangle' : 'i-heroicons-information-circle'"
            class="mt-0.5 size-5 shrink-0"
            aria-hidden="true"
          />
          <p>{{ t(`admin.backoffice.studio_power.notices.${notice.key}`) }}</p>
        </div>
        <p
          v-if="statusQuery.error.value"
          class="text-xs text-neutral-500 dark:text-neutral-400"
          role="status"
          data-testid="studio-power-refresh-failed"
        >
          {{ t('admin.backoffice.studio_power.refresh_failed') }}
        </p>
      </div>

      <section
        class="flex flex-col gap-4 rounded-xl border border-neutral-200 bg-white p-4 sm:p-5 dark:border-neutral-800 dark:bg-neutral-900"
        aria-labelledby="studio-power-mode-heading"
        data-testid="studio-power-mode"
      >
        <div class="space-y-1">
          <h3
            id="studio-power-mode-heading"
            class="flex flex-wrap items-center gap-2 text-base font-semibold text-neutral-900 dark:text-neutral-100"
          >
            {{ t('admin.backoffice.studio_power.mode.title') }}
            <UBadge
              :color="status.mode === 'off' ? 'warning' : 'primary'"
              variant="subtle"
              size="sm"
              data-testid="studio-power-current-mode"
            >
              {{ modeLabel(status.mode) }}
            </UBadge>
          </h3>
          <p class="text-sm text-neutral-600 dark:text-neutral-300">
            <template v-if="status.set_at">
              {{ status.set_by ? t('admin.backoffice.studio_power.mode.set_by', { name: status.set_by }) : t('admin.backoffice.studio_power.mode.set') }}
              <BackofficeTimeAgo :value="status.set_at" />
            </template>
            <template v-else>
              {{ t('admin.backoffice.studio_power.mode.never_set') }}
            </template>
          </p>
          <p
            v-if="status.note"
            class="max-w-prose border-s-2 border-neutral-300 ps-3 text-sm text-neutral-700 dark:border-neutral-700 dark:text-neutral-200"
            data-testid="studio-power-current-note"
          >
            <span class="sr-only">{{ t('admin.backoffice.studio_power.mode.note') }}: </span>{{ status.note }}
          </p>
        </div>

        <form
          class="flex flex-col gap-4"
          data-testid="studio-power-form"
          @submit.prevent="submit"
        >
          <URadioGroup
            v-model="selectedMode"
            :items="modeItems"
            variant="card"
            :legend="t('admin.backoffice.studio_power.mode.legend')"
            :ui="{ fieldset: 'grid gap-3 sm:grid-cols-2', legend: 'mb-2 text-sm font-medium text-neutral-800 dark:text-neutral-200' }"
            data-testid="studio-power-modes"
          >
            <template #label="{ item }">
              <span class="flex flex-wrap items-center gap-2">
                {{ item.label }}
                <UBadge
                  v-if="item.value === status.mode"
                  color="neutral"
                  variant="subtle"
                  size="sm"
                >
                  {{ t('admin.backoffice.studio_power.mode.current') }}
                </UBadge>
              </span>
            </template>
            <template #description="{ item }">
              <span class="block">{{ item.description }}</span>
              <span
                v-if="item.estimate"
                class="mt-1 block text-xs tabular-nums text-neutral-500 dark:text-neutral-400"
                :data-testid="`studio-power-estimate-${item.value}`"
              >{{ t('admin.backoffice.studio_power.mode.estimate', { amount: item.estimate }) }}</span>
            </template>
          </URadioGroup>
          <p class="text-xs text-neutral-500 dark:text-neutral-400">
            {{ t('admin.backoffice.studio_power.mode.estimate_basis') }}
          </p>

          <UFormField
            :label="t('admin.backoffice.studio_power.note.label')"
            :help="t('admin.backoffice.studio_power.note.help')"
          >
            <UTextarea
              :model-value="note"
              :dir="fieldDir(note)"
              :rows="2"
              :maxlength="NOTE_MAX"
              autoresize
              class="w-full"
              data-testid="studio-power-note"
              @update:model-value="editNote"
            />
          </UFormField>

          <div class="flex flex-wrap items-center justify-end gap-3">
            <UButton
              type="submit"
              :color="switching && selectedMode === 'off' ? 'warning' : 'primary'"
              icon="i-heroicons-power"
              :disabled="!changed || locked"
              :loading="mutation.isPending.value"
              data-testid="studio-power-submit"
            >
              {{ switching ? t('admin.backoffice.studio_power.mode.switch', { mode: modeLabel(selectedMode) }) : t('admin.backoffice.studio_power.mode.save_note') }}
            </UButton>
          </div>
        </form>

        <div
          role="status"
          aria-live="polite"
          aria-atomic="true"
          data-testid="studio-power-result-region"
        >
          <div
            v-if="result"
            class="flex items-start gap-2 rounded-lg border p-3 text-sm"
            :class="result.tone === 'warning'
              ? 'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100'
              : 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-100'"
            :data-testid="`studio-power-result-${result.kind}`"
          >
            <UIcon
              :name="result.tone === 'warning' ? 'i-heroicons-exclamation-triangle' : 'i-heroicons-check-circle'"
              class="mt-0.5 size-5 shrink-0"
              aria-hidden="true"
            />
            <div class="min-w-0 space-y-1">
              <p>{{ t(`admin.backoffice.studio_power.result.${result.kind}`) }}</p>
              <p
                v-if="result.applied"
                class="tabular-nums"
              >
                {{ t('admin.backoffice.studio_power.capacity.engines') }}:
                {{ t('admin.backoffice.studio_power.change.pair', { from: result.from.engines, to: result.to.engines }) }}
                ·
                {{ t('admin.backoffice.studio_power.capacity.workers') }}:
                {{ t('admin.backoffice.studio_power.change.pair', { from: result.from.workers, to: result.to.workers }) }}
                <template v-if="result.reason">
                  · {{ result.reason }}
                </template>
              </p>
            </div>
          </div>
        </div>
      </section>

      <StudioPowerStatus :status="status" />
    </template>

    <UModal
      v-model:open="confirmOpen"
      :title="t('admin.backoffice.studio_power.confirm.title', { mode: modeLabel(selectedMode) })"
    >
      <template #body>
        <div class="space-y-3 text-sm text-neutral-700 dark:text-neutral-200">
          <p>{{ t('admin.backoffice.studio_power.confirm.body') }}</p>
          <p
            v-if="selectedHint"
            class="font-medium text-neutral-900 dark:text-neutral-100"
          >
            {{ selectedHint }}
          </p>
          <p v-if="selectedEstimate">
            {{ t('admin.backoffice.studio_power.mode.estimate', { amount: selectedEstimate }) }}
          </p>
          <p
            v-if="status && status.configured === false"
            class="text-neutral-500 dark:text-neutral-400"
          >
            {{ t('admin.backoffice.studio_power.confirm.not_configured') }}
          </p>
        </div>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton
            color="neutral"
            variant="ghost"
            @click="confirmOpen = false"
          >
            {{ t('admin.backoffice.studio_power.confirm.cancel') }}
          </UButton>
          <UButton
            :color="selectedMode === 'off' ? 'warning' : 'primary'"
            :loading="mutation.isPending.value"
            data-testid="studio-power-confirm"
            @click="save"
          >
            {{ t('admin.backoffice.studio_power.confirm.confirm') }}
          </UButton>
        </div>
      </template>
    </UModal>
  </div>
</template>

<script setup>
import { computed, ref, unref, watch } from 'vue'
import StudioPowerStatus from '~/components/backoffice/studio-power/StudioPowerStatus.vue'
import { useBackofficeStudioPower, useBackofficeStudioPowerMutation } from '~/composables/query/useBackoffice.js'
import { useBackofficeClock } from '~/composables/useBackofficeClock.js'
import {
  capacityPair,
  heartbeatStale,
  modeKey,
  monthlyEstimate,
  powerModes,
  reasonKey,
} from '~/lib/backoffice/studio-power.js'
import { readableServerMessage } from '~/lib/server-message.js'
import { fieldDir } from '~/lib/bidi.js'

definePageMeta({
  middleware: 'admin',
  layout: 'dashboard',
})

/**
 * Document Studio's power switch (`/admin/studio-power`): where it stands,
 * what runs and why, and the switch itself. Moving it changes production
 * capacity at once, so a new position is confirmed first; the status is read
 * again every 15 seconds while the page is open.
 */
const NOTE_MAX = 500

const { t, locale } = useI18n()
const alert = useAlert()
const now = useBackofficeClock()

useOpnSeoMeta({ title: t('admin.backoffice.studio_power.title') })

const statusQuery = useBackofficeStudioPower()
const mutation = useBackofficeStudioPowerMutation()

const status = computed(() => statusQuery.data.value || null)
const currentLocale = computed(() => unref(locale) || 'he')

function modeLabel(mode) {
  const key = modeKey(mode, 'label')
  return key ? t(key) : (mode || '')
}

const notices = computed(() => {
  const value = status.value
  if (!value) return []
  const list = []
  if (value.unreadable) list.push({ key: 'unreadable', tone: 'warning' })
  if (value.configured === false) list.push({ key: 'not_configured', tone: 'info' })
  if (heartbeatStale(value, now.value || Date.now())) {
    list.push({ key: value.heartbeat_at ? 'heartbeat_stale' : 'heartbeat_missing', tone: 'warning' })
  }
  return list
})

const modeItems = computed(() => powerModes(status.value).map(mode => ({
  value: mode,
  label: modeLabel(mode),
  description: t(modeKey(mode, 'hint')),
  estimate: monthlyEstimate(status.value, mode, currentLocale.value),
})))

/*
 * The form follows the server until the operator touches it: a poll must not
 * move a mode they picked, and another admin's switch should show up in an
 * untouched form. A note belongs to the save it came with, so picking a new
 * position starts an empty one.
 */
const selected = ref(null)
const note = ref('')
const modeTouched = ref(false)
const noteTouched = ref(false)

watch(() => [status.value?.mode, status.value?.note], ([mode, currentNote]) => {
  if (!modeTouched.value) selected.value = mode ?? null
  if (!noteTouched.value) note.value = selected.value === mode ? (currentNote ?? '') : ''
}, { immediate: true })

const selectedMode = computed({
  get: () => selected.value,
  set: (mode) => {
    selected.value = mode
    modeTouched.value = mode !== status.value?.mode
    if (!noteTouched.value) note.value = mode === status.value?.mode ? (status.value?.note ?? '') : ''
  },
})

function editNote(value) {
  note.value = String(value ?? '').slice(0, NOTE_MAX)
  noteTouched.value = true
}

const switching = computed(() => Boolean(status.value && selected.value && selected.value !== status.value.mode))
const changed = computed(() => switching.value || note.value.trim() !== (status.value?.note ?? ''))
// The server refuses every save while it cannot read the stored setting; the notice says so.
const locked = computed(() => Boolean(status.value?.unreadable))

const selectedHint = computed(() => {
  const key = modeKey(selected.value, 'hint')
  return key ? t(key) : ''
})
const selectedEstimate = computed(() => monthlyEstimate(status.value, selected.value, currentLocale.value))

const confirmOpen = ref(false)
const lastSave = ref(null)

function submit() {
  if (!changed.value || locked.value || mutation.isPending.value) return
  if (switching.value) {
    confirmOpen.value = true
    return
  }
  save()
}

function save() {
  if (!selected.value || mutation.isPending.value) return
  const payload = { mode: selected.value, note: note.value.trim() || null }
  mutation.mutateAsync(payload)
    .then((response) => {
      const data = response?.data || {}
      lastSave.value = {
        applied: data.applied ?? null,
        error: data.apply_error ?? null,
        managed: data.managed ?? null,
      }
      modeTouched.value = false
      noteTouched.value = false
      selected.value = data.mode ?? payload.mode
      note.value = data.note ?? ''
      alert.success(t('admin.backoffice.studio_power.saved'))
    })
    .catch((error) => {
      alert.error(readableServerMessage(error, { locale: currentLocale.value }) || t('admin.backoffice.studio_power.save_failed'))
    })
    .finally(() => {
      confirmOpen.value = false
    })
}

/* What the save did right away: changed the counts, found nothing to change, or could not apply. */
const result = computed(() => {
  const saved = lastSave.value
  if (!saved) return null
  if (saved.error) return { kind: 'apply_failed', tone: 'warning' }
  if (saved.applied) {
    const key = reasonKey(saved.applied.reason)
    return {
      kind: 'applied',
      tone: 'success',
      applied: true,
      from: capacityPair(saved.applied.from),
      to: capacityPair(saved.applied.to),
      reason: key ? t(key) : (saved.applied.reason || ''),
    }
  }
  return { kind: saved.managed === false ? 'unmanaged' : 'nothing', tone: 'success' }
})
</script>
