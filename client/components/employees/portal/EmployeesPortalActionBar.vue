<template>
  <div
    class="portal-bar-spacer"
    aria-hidden="true"
  />
  <div class="portal-bar">
    <div class="portal-bar__inner">
      <slot />
    </div>
  </div>
</template>

<script setup>
/**
 * The portal's sticky bottom action bar: translucent white over the content
 * with a blur, opaque when the reader asks for less transparency or more
 * contrast. It sits above the cookie banner's height (the page sets
 * `--consent-h`) and the phone's home indicator, and stops sticking on short
 * viewports (landscape, 200% zoom) where it would cover the step.
 *
 * A spacer before it takes up whatever height a short step leaves, so the bar
 * rests at the bottom of the screen instead of floating under the content.
 * Its parent must be a flex column that fills the view.
 */
</script>

<style scoped>
.portal-bar-spacer {
  flex: 1 0 28px;
}

.portal-bar {
  position: sticky;
  inset-block-end: var(--consent-h, 0px);
  z-index: 20;
  /* Bleed to the screen's edges through the page's side padding. */
  margin-inline: calc(-1 * var(--portal-pad, 0px));
  border-block-start: 1px solid rgb(21 21 28 / 0.08);
  background: var(--color-surface-glass);
  -webkit-backdrop-filter: saturate(1.6) blur(16px);
  backdrop-filter: saturate(1.6) blur(16px);
}

.portal-bar__inner {
  display: flex;
  flex-direction: column;
  gap: 8px;
  max-inline-size: 40rem;
  margin-inline: auto;
  padding-block: 12px calc(12px + env(safe-area-inset-bottom, 0px));
  padding-inline: 16px;
}

@media (min-width: 640px) {
  .portal-bar__inner {
    padding-inline: 24px;
  }
}

@media (prefers-reduced-transparency: reduce) {
  .portal-bar {
    background: var(--color-surface);
    -webkit-backdrop-filter: none;
    backdrop-filter: none;
  }
}

@media (prefers-contrast: more) {
  .portal-bar {
    border-block-start-color: var(--color-ink-500);
    background: var(--color-surface);
    -webkit-backdrop-filter: none;
    backdrop-filter: none;
  }
}

@media (forced-colors: active) {
  .portal-bar {
    border-block-start: 1px solid CanvasText;
    background: Canvas;
  }
}

@media (max-height: 420px) {
  .portal-bar {
    position: static;
  }
}
</style>
