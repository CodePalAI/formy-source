<template>
  <section
    class="flex flex-col gap-3"
    :aria-labelledby="headingId"
  >
    <div class="flex flex-wrap items-end justify-between gap-3">
      <div class="min-w-0">
        <h3
          :id="headingId"
          class="text-base font-semibold text-neutral-900 dark:text-neutral-100"
        >
          {{ t('admin.backoffice.whatsapp.rules.title') }}
        </h3>
        <p class="max-w-prose text-sm text-neutral-600 dark:text-neutral-300">
          {{ t('admin.backoffice.whatsapp.rules.description') }}
        </p>
      </div>
      <UButton
        color="primary"
        variant="soft"
        size="sm"
        icon="i-heroicons-plus"
        data-testid="whatsapp-rule-new"
        @click="$emit('create')"
      >
        {{ t('admin.backoffice.whatsapp.rules.add') }}
      </UButton>
    </div>

    <div
      v-if="error"
      class="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200"
      role="alert"
    >
      <span>{{ t('admin.backoffice.whatsapp.rules.load_failed') }}</span>
      <UButton
        size="xs"
        color="error"
        variant="outline"
        icon="i-heroicons-arrow-path"
        @click="$emit('retry')"
      >
        {{ t('admin.backoffice.whatsapp.retry') }}
      </UButton>
    </div>

    <div
      v-else-if="loading"
      class="space-y-2"
      aria-hidden="true"
    >
      <USkeleton
        v-for="n in 4"
        :key="n"
        class="h-24 w-full"
      />
    </div>

    <ul
      v-else
      class="divide-y divide-neutral-200 overflow-hidden rounded-xl border border-neutral-200 dark:divide-neutral-800 dark:border-neutral-800"
      data-testid="whatsapp-rules"
    >
      <li
        v-for="rule in rules"
        :key="rule.id"
        class="grid gap-3 bg-white p-3 sm:grid-cols-[9rem_minmax(0,1fr)_auto] sm:items-start sm:p-4 dark:bg-neutral-900"
        :class="rule.enabled ? '' : 'opacity-70'"
        :data-testid="`whatsapp-rule-${rule.id}`"
      >
        <div class="flex flex-col gap-1">
          <video
            class="aspect-video w-full rounded-md bg-neutral-200 object-cover dark:bg-neutral-800"
            :src="rule.video_absolute_url"
            :poster="rule.poster_absolute_url || undefined"
            preload="metadata"
            controls
            playsinline
            :aria-label="t('admin.backoffice.whatsapp.rules.video_of', { intent: intentLabel(rule) })"
            @loadedmetadata="durations[rule.id] = $event.target.duration"
          />
          <p class="text-xs tabular-nums text-neutral-500 dark:text-neutral-400">
            <span>{{ formatDuration(durations[rule.id]) || '—' }}</span>
            <span v-if="videoSize(rule)"> · {{ videoSize(rule) }}</span>
            <span
              v-if="durations[rule.id] > VIDEO_LONG_SECONDS"
              class="block text-amber-700 dark:text-amber-300"
            >{{ t('admin.backoffice.whatsapp.rules.long_video') }}</span>
          </p>
        </div>

        <div class="min-w-0 space-y-1.5">
          <p class="flex flex-wrap items-center gap-2">
            <UBadge
              :color="rule.is_default ? 'primary' : 'neutral'"
              variant="subtle"
              size="sm"
            >
              {{ intentLabel(rule) }}
            </UBadge>
            <span
              v-if="rule.template_slug"
              class="truncate font-mono text-xs text-neutral-600 dark:text-neutral-300"
              dir="ltr"
            >{{ rule.template_slug }}</span>
            <UBadge
              v-if="!rule.enabled"
              color="neutral"
              variant="outline"
              size="sm"
            >
              {{ t('admin.backoffice.whatsapp.rules.off') }}
            </UBadge>
          </p>
          <p
            class="text-sm text-neutral-700 dark:text-neutral-200"
            dir="rtl"
          >
            …שמראה איך <strong class="font-semibold text-neutral-900 dark:text-neutral-50">{{ rule.topic }}</strong>.
          </p>
          <p class="flex flex-wrap items-center gap-1.5 text-xs text-neutral-500 dark:text-neutral-400">
            <UIcon
              name="i-heroicons-arrow-uturn-left"
              class="size-3.5 shrink-0 rtl:-scale-x-100"
              aria-hidden="true"
            />
            <span>{{ t('admin.backoffice.whatsapp.rules.continue_to') }}</span>
            <span
              class="font-mono"
              dir="ltr"
            >/{{ rule.continue_path }}</span>
          </p>
        </div>

        <div class="flex flex-wrap items-center gap-2 sm:flex-col sm:items-end">
          <USwitch
            :model-value="rule.enabled"
            :disabled="rule.is_default || togglingId === rule.id"
            :label="rule.is_default ? t('admin.backoffice.whatsapp.rules.always_on') : t('admin.backoffice.whatsapp.rules.enabled')"
            :data-testid="`whatsapp-rule-toggle-${rule.id}`"
            @update:model-value="(enabled) => $emit('toggle', rule, enabled)"
          />
          <div class="flex gap-2">
            <UButton
              size="xs"
              color="neutral"
              variant="outline"
              icon="i-heroicons-pencil-square"
              :data-testid="`whatsapp-rule-edit-${rule.id}`"
              @click="$emit('edit', rule)"
            >
              {{ t('admin.backoffice.whatsapp.rules.edit') }}
            </UButton>
            <UButton
              size="xs"
              color="neutral"
              variant="outline"
              icon="i-heroicons-paper-airplane"
              :data-testid="`whatsapp-rule-test-${rule.id}`"
              @click="$emit('test', rule)"
            >
              {{ t('admin.backoffice.whatsapp.rules.test') }}
            </UButton>
          </div>
        </div>
      </li>
    </ul>
  </section>
</template>

<script setup>
import { reactive, useId } from 'vue'
import { VIDEO_LONG_SECONDS, formatBytes, formatDuration } from '~/lib/backoffice/whatsapp-welcome.js'

defineProps({
  rules: { type: Array, default: () => [] },
  loading: { type: Boolean, default: false },
  error: { type: [Object, Error, null], default: null },
  togglingId: { type: [Number, null], default: null },
})

defineEmits(['create', 'edit', 'test', 'toggle', 'retry'])

const { t } = useI18n()
const headingId = useId()
const durations = reactive({})

function intentLabel(rule) {
  return t(`admin.backoffice.whatsapp.intent.${rule.intent}`)
}

function videoSize(rule) {
  return formatBytes(rule.video_check?.bytes)
}
</script>
