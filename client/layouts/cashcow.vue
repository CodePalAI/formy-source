<template>
  <div class="cashcow-surface">
    <main
      id="main"
      tabindex="-1"
    >
      <slot />
    </main>
  </div>
</template>

<script setup>
/*
 * The CashCow pages' shell. No viewport-height anywhere: CashCow's admin grows
 * its iframe to the height the page reports, so a `min-h-screen` here would
 * report the iframe's own height back to it and the two would never shrink.
 */
useHead({
  htmlAttrs: { class: 'cashcow-document' },
  meta: [{ name: 'robots', content: 'noindex, nofollow' }],
})
</script>

<style>
.cashcow-document,
.cashcow-document body {
  background: var(--color-surface-muted);
}

.cashcow-surface {
  --cc-ease-out: cubic-bezier(0.23, 1, 0.32, 1);
  color: var(--color-ink-800);
}

/* Press feedback for the surface's own actions: quick, and gone when motion is reduced. */
.cashcow-surface .cc-press {
  transition: transform 160ms var(--cc-ease-out), background-color var(--dur-fast) var(--ease-out),
    color var(--dur-fast) var(--ease-out), box-shadow var(--dur-fast) var(--ease-out);
}

.cashcow-surface .cc-press:active:not(:disabled):not([aria-disabled='true']) {
  transform: scale(0.97);
}

@media (prefers-reduced-motion: reduce) {
  .cashcow-surface .cc-press,
  .cashcow-surface .cc-press:active {
    transform: none;
    transition: background-color var(--dur-fast) linear, color var(--dur-fast) linear;
  }
}

.cashcow-surface [data-num] {
  font-variant-numeric: tabular-nums;
}
</style>
