<template>
  <section
    aria-labelledby="signing-queue-heading"
    data-testid="signing-attention-queue"
    class="rounded-xl border bg-white dark:bg-neutral-950"
    :class="items.length ? 'border-neutral-200 dark:border-neutral-800' : 'border-green-200 dark:border-green-900'"
  >
    <div
      v-if="items.length"
      class="px-4 py-4 sm:px-5"
    >
      <div class="flex items-center gap-2">
        <h2
          id="signing-queue-heading"
          class="text-lg font-semibold text-neutral-950 dark:text-neutral-50"
        >
          {{ label('queue.title') }}
        </h2>
        <span
          class="inline-flex min-w-6 items-center justify-center rounded-full bg-neutral-900 px-1.5 text-xs font-semibold tabular-nums text-white dark:bg-neutral-100 dark:text-neutral-900"
          dir="ltr"
        >{{ items.length }}</span>
      </div>
      <ul class="mt-3 divide-y divide-neutral-100 dark:divide-neutral-900">
        <li
          v-for="item in items"
          :key="item.id"
          class="flex flex-col gap-2 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:gap-4"
          :data-testid="`signing-queue-${item.kind}`"
        >
          <div class="flex min-w-0 flex-1 items-start gap-3">
            <UIcon
              :name="TONE_ICONS[item.tone] || TONE_ICONS.info"
              class="mt-0.5 size-5 shrink-0"
              :class="TONE_TEXT[item.tone] || TONE_TEXT.info"
              aria-hidden="true"
            />
            <div class="min-w-0">
              <p class="text-sm font-semibold text-neutral-950 dark:text-neutral-50">
                {{ title(item) }}
              </p>
              <p class="mt-0.5 text-sm leading-6 text-neutral-600 dark:text-neutral-400">
                {{ body(item) }}
              </p>
            </div>
          </div>
          <UButton
            class="shrink-0 self-start ms-8 sm:ms-0 sm:self-center"
            :color="item.tone === 'error' ? 'primary' : 'neutral'"
            :variant="item.tone === 'error' ? 'solid' : 'outline'"
            size="sm"
            trailing-icon="i-heroicons-arrow-left"
            :ui="{ trailingIcon: 'ltr:rotate-180' }"
            @click="$emit('jump', item.section)"
          >
            {{ label(`queue.items.${item.kind}.action`) }}
          </UButton>
        </li>
      </ul>
    </div>
    <div
      v-else
      class="flex items-start gap-3 px-4 py-4 sm:px-5"
    >
      <UIcon
        name="i-heroicons-check-circle"
        class="mt-0.5 size-5 shrink-0 text-green-700 dark:text-green-400"
        aria-hidden="true"
      />
      <div>
        <h2
          id="signing-queue-heading"
          class="text-sm font-semibold text-neutral-950 dark:text-neutral-50"
        >
          {{ label('queue.clear_title') }}
        </h2>
        <p class="mt-0.5 text-sm leading-6 text-neutral-600 dark:text-neutral-400">
          {{ label('queue.clear_body') }}
        </p>
      </div>
    </div>
  </section>
</template>

<script setup>
defineProps({
  items: { type: Array, default: () => [] },
})
defineEmits(['jump'])

const { t, label, enumLabel } = useSigningServiceFormat()

const TONE_ICONS = {
  error: 'i-heroicons-exclamation-circle',
  warning: 'i-heroicons-exclamation-triangle',
  info: 'i-heroicons-arrow-right-circle',
}
const TONE_TEXT = {
  error: 'text-red-600 dark:text-red-400',
  warning: 'text-amber-600 dark:text-amber-400',
  info: 'text-primary-600 dark:text-primary-400',
}

function params(item) {
  if (item.change) return { action: enumLabel('change_action', item.change.action), id: String(item.change.id).slice(0, 8) }
  if (item.kind === 'requests_attention') return { count: item.count }
  if (item.kind === 'readiness') return { count: item.checks.length, checks: item.checks.map(check => enumLabel('readiness', check.key)).join(', ') }
  if (item.kind === 'plane_unreachable') return { detail: item.detail ? enumLabel('readiness_detail', item.detail) : label('unknown') }
  return {}
}

function title(item) {
  const values = params(item)
  const key = `admin.signing_service.queue.items.${item.kind}.title`
  return values.count !== undefined ? t(key, values, values.count) : t(key, values)
}

function body(item) {
  return t(`admin.signing_service.queue.items.${item.kind}.body`, params(item))
}
</script>
