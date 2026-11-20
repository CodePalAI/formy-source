<template>
  <header class="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-b border-ink-100 bg-white px-5 py-3.5 sm:px-8">
    <div class="flex min-w-0 items-center gap-3">
      <img
        src="/img/logo-96.png"
        alt=""
        width="32"
        height="32"
        class="size-8 shrink-0 rounded-lg"
      >
      <p class="flex min-w-0 items-baseline gap-2 text-[0.9375rem]">
        <span class="font-semibold text-ink-950">פורמי</span>
        <template v-if="store?.name">
          <span
            class="text-ink-300"
            aria-hidden="true"
          >·</span>
          <span class="truncate text-ink-600">{{ store.name }}</span>
        </template>
      </p>
    </div>

    <div class="flex min-w-0 flex-wrap items-center gap-2">
      <p
        v-if="store"
        class="inline-flex min-h-8 min-w-0 items-center gap-2 rounded-full px-3 py-1 text-[0.8125rem] font-medium"
        :class="connection ? 'bg-green-50 text-green-800' : 'bg-ink-50 text-ink-600'"
      >
        <span
          class="size-2 shrink-0 rounded-full"
          :class="connection ? 'bg-green-600' : 'bg-ink-400'"
          aria-hidden="true"
        />
        <template v-if="connection">
          <span class="whitespace-nowrap">מחובר לסביבה</span>
          <bdi class="min-w-0 max-w-[14rem] truncate font-semibold">{{ connection.workspace.name }}</bdi>
        </template>
        <template v-else>
          לא מחובר עדיין
        </template>
      </p>
      <UButton
        v-if="connection"
        :to="formyUrl"
        target="_blank"
        rel="noopener"
        color="neutral"
        variant="ghost"
        size="sm"
        trailing-icon="i-heroicons-arrow-up-left-20-solid"
        class="cc-press"
      >
        פתיחת פורמי
        <span class="sr-only">(בלשונית חדשה)</span>
      </UButton>
    </div>
  </header>
</template>

<script setup>
const props = defineProps({
  store: { type: Object, default: null },
  connection: { type: Object, default: null },
})

const config = useRuntimeConfig()

const formyUrl = computed(() => {
  const base = (config.public.appUrl || '').replace(/\/$/, '')
  const workspace = props.connection?.workspace?.id
  return `${base}/home${workspace ? `?workspace_id=${encodeURIComponent(workspace)}` : ''}`
})
</script>
