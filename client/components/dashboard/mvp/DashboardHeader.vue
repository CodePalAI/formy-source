<template>
  <header
    class="sticky top-0 z-40 border-b border-ink-100/80 bg-white/84 text-ink-900 backdrop-blur-xl"
    :dir="direction"
  >
    <div class="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4">
      <!-- Brand: visually appears at the END (left in RTL) -->
      <div class="flex items-center gap-2 flex-shrink-0">
        <div class="flex items-center gap-2">
          <span class="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-white ring-1 ring-ink-100 shadow-sm">
            <img
              src="/img/logo-96.png"
              alt=""
              aria-hidden="true"
              class="h-5 w-5 object-contain"
              decoding="async"
              loading="eager"
            >
          </span>
          <span class="text-xl font-semibold tracking-tight text-ink-900">{{ brandName }}</span>
        </div>
      </div>

      <!-- Reserved CTA slots (Phase 7 will wire upgrade/logo upload) -->
      <div class="flex items-center gap-3">
        <slot name="primaryCta" />
        <slot name="secondaryCta" />

        <!-- User chip (visually appears at the START side in RTL) -->
        <div
          v-if="actor.user?.value"
          class="flex items-center gap-2 rounded-full border border-ink-200 bg-white/88 px-2.5 py-1 shadow-xs"
        >
          <bdi class="text-sm font-medium text-ink-700">{{ displayName }}</bdi>
          <span class="inline-flex h-7 w-7 items-center justify-center rounded-full bg-brand-50 text-sm ring-1 ring-brand-200">
            <UIcon name="i-heroicons-user" class="h-4 w-4 text-brand-600" aria-hidden="true" />
          </span>
        </div>
      </div>
    </div>
  </header>
</template>

<script setup>
import { computed } from 'vue'
import { useCurrentActor } from '~/composables/useCurrentActor'

const config = useRuntimeConfig()
const actor = useCurrentActor()
const { direction } = useAppDirection()

const brandName = computed(() => config.public.appName || 'Formy')
const displayName = computed(() => {
  const name = actor.user?.value?.name || ''
  if (!name) return ''
  return name.split(' ')[0]
})
</script>
