<template>
  <!-- Mirrors the loaded row: identity block, status column, switch. A
       skeleton that resolves into a different shape is a layout shift. -->
  <div class="flex items-center gap-4 px-4 py-4 sm:px-5">
    <USkeleton class="size-10 flex-shrink-0 rounded-xl" />
    <div class="min-w-0 flex-1 space-y-2">
      <USkeleton class="h-3.5 w-40" />
      <USkeleton class="h-3 w-56" />
    </div>
    <USkeleton class="hidden h-6 w-24 flex-shrink-0 rounded-full sm:block" />
    <USkeleton class="h-5 w-9 flex-shrink-0 rounded-full" />
  </div>
</template>
