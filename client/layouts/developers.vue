<template>
  <div class="main-layout min-h-screen flex flex-col">
    <!--
      The developer docs are English, so their document is lang="en" dir="ltr"
      (pages/developers). The site's navigation and footer stay Hebrew, right
      to left, and say so, so a screen reader switches voice for them and they
      keep their layout.
    -->
    <div
      lang="he"
      dir="rtl"
    >
      <Navbar />
    </div>

    <main
      id="main"
      tabindex="-1"
      class="flex-1"
    >
      <slot />
    </main>

    <div
      v-if="showSiteFooter"
      lang="he"
      dir="rtl"
    >
      <SiteFooter />
    </div>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { useRoute } from '#imports'
import SiteFooter from '~/components/global/SiteFooter.vue'
import { routeRendersSharedSiteFooter } from '~/lib/seo/indexability-contract.js'

const route = useRoute()

const showSiteFooter = computed(() =>
  routeRendersSharedSiteFooter({ path: route.path, name: route.name }),
)
</script>
