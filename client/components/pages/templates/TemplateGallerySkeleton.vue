<template>
  <div class="@container/gallery" role="status" data-testid="template-gallery-loading">
    <span class="sr-only">{{ t('templates_page.gallery.loading') }}</span>
    <div aria-hidden="true">
      <USkeleton class="h-12 w-full rounded-lg" />
      <div class="mt-3 flex gap-2">
        <USkeleton v-for="n in 4" :key="n" class="h-11 w-20 rounded-lg" />
      </div>
      <USkeleton class="mb-4 mt-8 h-6 w-44" />
      <div class="grid grid-cols-1 gap-4 @[32rem]/gallery:grid-cols-2 @[48rem]/gallery:grid-cols-3">
        <div v-for="n in 3" :key="n" class="rounded-xl border border-ink-200 bg-white p-4">
          <USkeleton class="h-32 w-full rounded-lg" />
          <USkeleton class="mt-4 h-5 w-2/3" />
          <USkeleton class="mt-3 h-4 w-full" />
          <USkeleton class="mt-2 h-4 w-3/4" />
          <USkeleton class="mt-4 h-11 w-32 rounded-lg" />
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
const { t } = useI18n()
</script>
