<template>
  <div class="dashboard-layout min-h-[100dvh]">
    <!-- Sidebar -->
    <AppSidebar />
    
    <!-- Main content area -->
    <main id="main" tabindex="-1" class="min-w-0 sm:ps-64">
      <div class="min-h-[calc(100dvh-4rem)] p-2 sm:min-h-dvh sm:p-3 md:p-4">
        <div class="dashboard-chrome-surface min-h-[calc(100dvh-5rem)] rounded-xl sm:min-h-[calc(100dvh-1.5rem)] sm:rounded-2xl md:min-h-[calc(100dvh-2rem)]">
          <slot />
        </div>
      </div>
    </main>
  </div>
</template>

<script setup>
import AppSidebar from "~/components/layouts/AppSidebar.vue"
</script>

<style scoped>
.dashboard-layout {
  /* Keep the dashboard content in front of the shell gradients. */
  position: relative;
}
</style> 