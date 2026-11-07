<template>
  <div />
</template>

<script setup>
import { canonicalMarketingLocation } from '~/lib/seo/internal-ref.js'

definePageMeta({
  middleware: ['root-redirect', 'self-hosted'],
})

const route = useRoute()
await navigateTo(canonicalMarketingLocation(route.fullPath), {
  redirectCode: 301,
  replace: true,
})
</script>
