<template>
  <p
    v-if="note && locale === 'en'"
    class="text-sm leading-6"
    data-testid="content-provenance-note"
    lang="en"
    dir="ltr"
  >
    {{ writtenEn }}<template v-if="note.lastVerified">
      and checked against the product on <time :datetime="note.lastVerified">{{ note.verifiedLabel }}</time></template>.
    <template v-if="note.extra">
      {{ note.extra }}
    </template>
    Approved for publication by
    <NuxtLink
      :to="note.author.path"
      class="font-semibold underline decoration-ink-300 underline-offset-4 hover:text-brand-700"
    >{{ note.author.name }}</NuxtLink>, {{ note.author.role }}.
    <OwnerReviewNote
      v-if="review"
      inline
      locale="en"
    />
    <NuxtLink
      :to="policyLinkEn.to"
      class="underline decoration-ink-300 underline-offset-4 hover:text-brand-700"
    >{{ policyLinkEn.label }}</NuxtLink>
  </p>
  <p
    v-else-if="note"
    class="text-sm leading-6"
    data-testid="content-provenance-note"
  >
    {{ written }}<template v-if="note.lastVerified">
      ונבדק מול המוצר ב-<time :datetime="note.lastVerified">{{ note.verifiedLabel }}</time></template>.
    <template v-if="note.extra">
      {{ note.extra }}
    </template>
    אושר לפרסום על ידי
    <NuxtLink
      :to="note.author.path"
      class="font-semibold underline decoration-ink-300 underline-offset-4 hover:text-brand-700"
    >{{ note.author.name }}</NuxtLink>, {{ note.author.role }}.
    <OwnerReviewNote
      v-if="review"
      inline
    />
    <NuxtLink
      :to="policyLink.to"
      class="underline decoration-ink-300 underline-offset-4 hover:text-brand-700"
    >{{ policyLink.label }}</NuxtLink>
  </p>
</template>

<script setup>
// "How this page was made" (SEO + GEO plan item #6): the same short note on
// every AI-assisted page — blog guides, comparisons, integration guides,
// template descriptions and new capability, help and workflow pages. The
// wording and its rules live in lib/seo/content-provenance-note.js; where each
// page family shows it is in docs/seo/page-brief-and-definition-of-done.md (H2).
// Never on legal pages.
import { computed } from 'vue'
import OwnerReviewNote from '~/components/global/OwnerReviewNote.vue'
import {
  PROVENANCE_NOTE_POLICY_LINK,
  PROVENANCE_NOTE_POLICY_LINK_EN,
  PROVENANCE_NOTE_WRITTEN,
  PROVENANCE_NOTE_WRITTEN_EN,
  contentProvenanceNote,
  contentProvenanceNoteEn,
} from '~/lib/seo/content-provenance-note.js'

const props = defineProps({
  // The page's provenance record date ('YYYY-MM-DD'), or null when nobody has
  // checked the page: then the note shows no date and no "checked" claim.
  lastVerified: { type: String, default: null },
  author: { type: String, default: 'tomer-gal' },
  // One more sentence about how the page was made, e.g. COVER_AI_DISCLOSURE.
  extra: { type: String, default: '' },
  // 'en' on the site's English pages (the developer docs); Hebrew everywhere else.
  locale: { type: String, default: 'he' },
  // The dated line of a page its owner read and checked himself
  // (data/seo/owner-reviews.js), after the approval. Off where the page shows
  // that line by its byline instead.
  review: { type: Boolean, default: true },
})

const written = PROVENANCE_NOTE_WRITTEN
const policyLink = PROVENANCE_NOTE_POLICY_LINK
const writtenEn = PROVENANCE_NOTE_WRITTEN_EN
const policyLinkEn = PROVENANCE_NOTE_POLICY_LINK_EN
const note = computed(() => (props.locale === 'en' ? contentProvenanceNoteEn : contentProvenanceNote)({ lastVerified: props.lastVerified, author: props.author, extra: props.extra }))
</script>
