<template>
  <div class="main-layout min-h-screen flex flex-col">
    <Navbar />

    <main id="main" tabindex="-1" class="flex-1">
      <slot />
    </main>

    <LayoutProvenanceNote v-if="showSiteFooter" />
    <SiteFooter v-if="showSiteFooter" />
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { useRoute } from '#imports'
import LayoutProvenanceNote from '~/components/global/LayoutProvenanceNote.vue'
import SiteFooter from '~/components/global/SiteFooter.vue'
import { routeRendersSharedSiteFooter } from '~/lib/seo/indexability-contract.js'

const route = useRoute()

// Site-wide crawlable link block for the indexable marketing surfaces. Auth,
// dashboard and other non-indexable routes that happen to use this layout get
// nothing, and the /templates pages keep their own TemplatePageFooter.
const showSiteFooter = computed(() =>
  routeRendersSharedSiteFooter({ path: route.path, name: route.name }),
)
</script>
