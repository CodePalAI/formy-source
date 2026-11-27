<script setup lang="ts">
/**
 * Formy: same shell as `empty`, minus the <main> wrapper.
 *
 * The landing page renders its own page chrome — a site <header
 * role="banner">, the content region, and the site footer. Wrapping all of
 * that in the layout's <main> put the banner *inside* the main landmark,
 * which is invalid: banner and contentinfo must be top-level. Pages using
 * this layout own their own <main>, so the skip link has a real landmark to
 * jump to.
 *
 * Enforced by test/unit/single-main-landmark-guard.test.ts.
 */
</script>

<template>
  <div class="landing-layout min-h-screen flex flex-col">
    <slot />
  </div>
</template>
