<template>
  <div class="mvp-dashboard min-h-screen" :dir="direction">
    <main id="main" tabindex="-1" class="min-h-screen p-2 sm:p-3 md:p-4">
      <div class="dashboard-chrome-surface min-h-[calc(100vh-1rem)] rounded-xl sm:min-h-[calc(100vh-1.5rem)] sm:rounded-2xl">
        <slot />
      </div>
    </main>
  </div>
</template>

<script setup>
// Formy MVP layout: no sidebar, no upstream Navbar. The header
// lives inside the page (DashboardHeader.vue) so individual MVP pages decide
// what their top bar looks like.
//
// Direction is bound to the active i18n locale via `useAppDirection` rather
// than hardcoded so the layout follows locale switches without remount.
import { useAppDirection } from '~/composables/useAppDirection'

const { direction } = useAppDirection()
</script>
