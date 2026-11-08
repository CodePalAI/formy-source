<template>
  <!--
    Wrapper for a setting that only exists because of another setting (the
    "closed form" message, the "limit reached" message...). Animating the
    grid row from 0fr to 1fr gets an auto-height transition without measuring
    anything, so a rich text editor of any size expands smoothly instead of
    popping into the layout.
  -->
  <Transition name="settings-reveal">
    <div
      v-if="show"
      class="settings-reveal grid"
    >
      <div class="overflow-hidden">
        <div class="rounded-xl border border-ink-100 bg-ink-50/60 p-3 sm:p-4">
          <slot />
        </div>
      </div>
    </div>
  </Transition>
</template>

<script setup>
defineProps({
  show: {
    type: Boolean,
    default: false,
  },
})
</script>

<style scoped>
.settings-reveal {
  grid-template-rows: 1fr;
}

.settings-reveal-enter-active,
.settings-reveal-leave-active {
  transition: grid-template-rows 200ms var(--ease-out, ease-out), opacity 160ms ease-out;
}

.settings-reveal-enter-from,
.settings-reveal-leave-to {
  grid-template-rows: 0fr;
  opacity: 0;
}

@media (prefers-reduced-motion: reduce) {
  .settings-reveal-enter-active,
  .settings-reveal-leave-active {
    transition: none;
  }
}
</style>
