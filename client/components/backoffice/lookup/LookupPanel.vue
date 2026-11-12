<template>
  <section
    data-testid="lookup-panel"
    class="rounded-lg border border-neutral-200 bg-white dark:border-neutral-800 dark:bg-neutral-900"
    :aria-busy="isLoading ? 'true' : 'false'"
  >
    <header class="flex items-start justify-between gap-2 border-b border-neutral-200 px-4 py-3 dark:border-neutral-800">
      <h3 class="flex min-w-0 items-center gap-2 text-sm font-semibold text-neutral-900 dark:text-neutral-100">
        <UIcon
          :name="icon"
          class="size-4 shrink-0 text-neutral-400"
          aria-hidden="true"
        />
        <span class="truncate">{{ title }}</span>
        <UBadge
          v-if="count !== null && !isLoading && !error"
          color="neutral"
          variant="subtle"
          size="sm"
          class="font-mono"
        >{{ count }}</UBadge>
      </h3>

      <div class="flex shrink-0 items-center gap-1">
        <slot name="actions" />
        <UTooltip
          v-if="reloadable && !permissionDenied"
          :text="t('admin.backoffice.lookup.panel_reload')"
        >
          <UButton
            color="neutral"
            variant="ghost"
            size="xs"
            icon="i-heroicons-arrow-path"
            :loading="isLoading"
            :aria-label="t('admin.backoffice.lookup.panel_reload_of', { panel: title })"
            @click="$emit('reload')"
          />
        </UTooltip>
      </div>
    </header>

    <div class="px-4 py-3">
      <!--
        Each panel owns its own failure. One unreachable section (billing needs
        a live Paddle round trip) must not blank out the profile next to it, so
        the error renders inside the panel with its own retry.

        A 403 is the exception: the operator's role is what it is, and a retry
        button that can only fail again is a false promise. `permissionDenied`
        swaps the icon for a lock and removes every reload affordance, here and
        in the header.
      -->
      <div
        v-if="error"
        class="rounded-md border border-amber-200 bg-amber-50 p-3 dark:border-amber-900 dark:bg-amber-950/30"
        role="status"
        data-testid="lookup-panel-error"
      >
        <div class="flex items-start gap-2">
          <UIcon
            :name="permissionDenied ? 'i-heroicons-lock-closed' : 'i-heroicons-exclamation-triangle'"
            class="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400"
            aria-hidden="true"
          />
          <div class="min-w-0 space-y-2">
            <p class="text-sm text-amber-900 dark:text-amber-100">
              {{ error }}
            </p>
            <UButton
              v-if="reloadable && !permissionDenied"
              size="xs"
              color="neutral"
              variant="outline"
              icon="i-heroicons-arrow-path"
              :loading="isLoading"
              @click="$emit('reload')"
            >
              {{ t('admin.backoffice.lookup.panel_retry') }}
            </UButton>
          </div>
        </div>
      </div>

      <div
        v-else-if="isLoading"
        class="space-y-2"
        data-testid="lookup-panel-loading"
      >
        <USkeleton
          v-for="index in skeletonRows"
          :key="index"
          class="h-8 rounded"
        />
      </div>

      <div
        v-else-if="isEmpty"
        class="flex flex-col items-center gap-2 py-6 text-center"
        data-testid="lookup-panel-empty"
      >
        <UIcon
          name="i-heroicons-inbox"
          class="size-6 text-neutral-300 dark:text-neutral-600"
          aria-hidden="true"
        />
        <p class="text-sm text-neutral-500">
          {{ emptyLabel || t('admin.backoffice.lookup.panel_empty') }}
        </p>
        <slot name="empty" />
      </div>

      <slot v-else />
    </div>
  </section>
</template>

<script setup>
/**
 * The chrome every lookup panel shares: heading, count, per-panel reload and
 * the four states a panel can be in.
 *
 * Giving each panel its own loading and error state matters because the
 * profile is assembled from five independent requests. Blocking the whole view
 * on the slowest one — or hiding a panel when it fails — is how an agent ends
 * up telling a customer "the system is down" because one Paddle call timed out.
 */
defineProps({
  title: { type: String, required: true },
  icon: { type: String, default: 'i-heroicons-rectangle-stack' },
  isLoading: { type: Boolean, default: false },
  isEmpty: { type: Boolean, default: false },
  error: { type: String, default: '' },
  /** Suppresses the retry button for a rejection retrying cannot fix. */
  permissionDenied: { type: Boolean, default: false },
  emptyLabel: { type: String, default: '' },
  count: { type: [Number, String], default: null },
  reloadable: { type: Boolean, default: true },
  skeletonRows: { type: Number, default: 3 },
})

defineEmits(['reload'])

const { t } = useI18n()
</script>
