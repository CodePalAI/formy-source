<script setup>
/**
 * The retired onboarding launchpad, kept alive as a redirect.
 *
 * All of the behaviour lives in `middleware/welcome-redirect`, which resolves
 * before render; this component exists because Nuxt needs a route to hang the
 * middleware on and never gets far enough to draw it.
 */
definePageMeta({
  middleware: 'welcome-redirect',
  layout: 'empty',
})
</script>

<template>
  <div />
</template>
