<template>
  <component
    :is="inline ? 'span' : tag"
    v-if="reviews.length"
    data-testid="owner-review-note"
    v-bind="locale === 'en' ? { lang: 'en', dir: 'ltr' } : {}"
  >
    <span
      v-for="(review, index) in reviews"
      :key="review.reviewer"
    >{{ index ? ' ' : '' }}<NuxtLink
      v-if="review.path"
      :to="review.path"
      class="font-semibold underline decoration-ink-300 underline-offset-4 hover:text-brand-700"
    >{{ review.name }}</NuxtLink><template v-else>{{ review.name }}</template><template v-if="review.profession">, {{ review.profession }},</template> {{ review.lead }}<time :datetime="review.reviewedOn">{{ review.dateLabel }}</time>.<template v-if="review.disclosure">{{ ` ${review.disclosure}` }}</template><template v-if="review.note">{{ ` ${review.noteLabel} ${review.note}` }}</template></span>{{ inline ? ' ' : '' }}
  </component>
</template>

<script setup>
// The dated "read and checked" line of a page its owner (or, later, a named
// professional) reviewed himself. It renders only from data/seo/owner-reviews.js,
// so it is empty on every page nobody reviewed. ContentProvenanceNote shows it
// after the approval sentence; pages without that note place it near their
// byline or, without one, in their hero (the home page: at the end of the
// page). test/unit/owner-reviews.test.ts keeps a place for it on every page
// that can be reviewed, and every reviewed page showing it.
import { computed } from 'vue'
import { ownerReviewsFor, ownerReviewsForEnglish } from '~/lib/seo/owner-review.js'

const props = defineProps({
  // The page path; the current route's when not given.
  path: { type: String, default: null },
  // 'en' on the site's English pages (the developer docs); Hebrew everywhere else.
  locale: { type: String, default: 'he' },
  tag: { type: String, default: 'p' },
  // A sentence inside another paragraph (ContentProvenanceNote): a span that
  // ends with a space, so the text after it stays apart from it.
  inline: { type: Boolean, default: false },
})

const route = useRoute()
const reviews = computed(() => (props.locale === 'en' ? ownerReviewsForEnglish : ownerReviewsFor)(props.path ?? route.path))
</script>
