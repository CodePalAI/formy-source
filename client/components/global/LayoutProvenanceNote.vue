<template>
  <aside
    v-if="hasNote"
    class="border-t border-ink-100 bg-white px-5 py-6 sm:px-6 lg:px-10"
    aria-label="איך נכתב העמוד"
    data-testid="layout-provenance-note"
  >
    <div class="mx-auto max-w-7xl">
      <ContentProvenanceNote
        :last-verified="lastVerified"
        :byline="byline"
        :review="false"
        class="max-w-3xl text-ink-500"
      />
    </div>
  </aside>
</template>

<script setup>
// The "how this page was made" note for the feature pages whose own component
// has no place for it (data/seo/layout-provenance-notes.js). The page's hero
// already carries its OwnerReviewNote, so the review line is left out here.
import { computed } from 'vue'
import { useRoute } from '#imports'
import ContentProvenanceNote from '~/components/global/ContentProvenanceNote.vue'
import { layoutNoteHasByline, layoutProvenanceNoteFor } from '~/data/seo/layout-provenance-notes.js'

const route = useRoute()
const record = computed(() => layoutProvenanceNoteFor(route.path))
const hasNote = computed(() => record.value !== undefined)
const lastVerified = computed(() => record.value ?? null)
const byline = computed(() => layoutNoteHasByline(route.path))
</script>
