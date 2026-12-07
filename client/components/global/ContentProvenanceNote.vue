<template>
  <p
    v-if="locale === 'en'"
    class="text-sm leading-6"
    data-testid="content-provenance-note"
    :data-note-kind="note.kind"
    lang="en"
    dir="ltr"
  >
    <template v-if="byline">
      <NuxtLink
        :to="note.author.path"
        class="font-semibold underline decoration-ink-300 underline-offset-4 hover:text-brand-700"
      >{{ note.author.name }}</NuxtLink>, {{ note.author.role }}, {{ responsibleEn }}.
    </template>
    <template v-else>
      {{ impersonalEn }}
    </template>
    <template v-if="note.lastVerified">
      {{ verifiedEn }}<time :datetime="note.lastVerified">{{ note.verifiedLabel }}</time>.
    </template>
    <span
      v-if="note.approvedOn"
      data-testid="tomer-approval-line"
    >{{ ' ' }}<NuxtLink
      :to="note.author.path"
      class="font-semibold underline decoration-ink-300 underline-offset-4 hover:text-brand-700"
    >{{ note.author.name }}</NuxtLink>, {{ note.author.role }}, {{ approvedEn }}<time :datetime="note.approvedOn">{{ note.approvedLabel }}</time>.</span>{{ note.approvedOn ? ' ' : '' }}
    <template v-if="note.extra">
      {{ note.extra }}{{ ' ' }}
    </template>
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
    v-else
    class="text-sm leading-6"
    data-testid="content-provenance-note"
    :data-note-kind="note.kind"
  >
    <template v-if="byline">
      <NuxtLink
        :to="note.author.path"
        class="font-semibold underline decoration-ink-300 underline-offset-4 hover:text-brand-700"
      >{{ note.author.name }}</NuxtLink>, {{ note.author.role }}, {{ responsible }}.
    </template>
    <template v-else>
      {{ impersonal }}
    </template>
    <template v-if="note.lastVerified">
      {{ verified }}<time :datetime="note.lastVerified">{{ note.verifiedLabel }}</time>.
    </template>
    <span
      v-if="note.approvedOn"
      data-testid="tomer-approval-line"
    >{{ ' ' }}<NuxtLink
      :to="note.author.path"
      class="font-semibold underline decoration-ink-300 underline-offset-4 hover:text-brand-700"
    >{{ note.author.name }}</NuxtLink>, {{ note.author.role }}, {{ approved }}<time :datetime="note.approvedOn">{{ note.approvedLabel }}</time>.</span>{{ note.approvedOn ? ' ' : '' }}
    <template v-if="note.extra">
      {{ note.extra }}{{ ' ' }}
    </template>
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
// "How this page was made" (SEO + GEO plan item #6): one short line on every
// content page. R on a page that renders Tomer Gal's byline (the page passes
// `byline`), I everywhere else, and the A line only from
// data/seo/tomer-approvals.js. The wording and its rules live in
// lib/seo/content-provenance-note.js (docs/seo/decision-log/2026-11-27-authorship-narrow.md);
// where each page family shows it is in docs/seo/page-brief-and-definition-of-done.md (H2).
// Never on legal pages.
import { computed } from 'vue'
import OwnerReviewNote from '~/components/global/OwnerReviewNote.vue'
import { tomerApprovalFor } from '~/data/seo/tomer-approvals.js'
import {
  PROVENANCE_NOTE_APPROVED,
  PROVENANCE_NOTE_APPROVED_EN,
  PROVENANCE_NOTE_IMPERSONAL,
  PROVENANCE_NOTE_IMPERSONAL_EN,
  PROVENANCE_NOTE_POLICY_LINK,
  PROVENANCE_NOTE_POLICY_LINK_EN,
  PROVENANCE_NOTE_RESPONSIBLE,
  PROVENANCE_NOTE_RESPONSIBLE_EN,
  PROVENANCE_NOTE_VERIFIED,
  PROVENANCE_NOTE_VERIFIED_EN,
  contentProvenanceNote,
  contentProvenanceNoteEn,
} from '~/lib/seo/content-provenance-note.js'

const props = defineProps({
  // The page's provenance record date ('YYYY-MM-DD'), or null when nobody has
  // checked the page: then the note shows no date and no "checked" claim.
  lastVerified: { type: String, default: null },
  // True on a page that renders Tomer Gal's byline outside the note (R).
  // Decided by the byline the page shows, never by a record's author field.
  byline: { type: Boolean, default: false },
  // One more sentence about how the page was made, e.g. COVER_AI_DISCLOSURE.
  extra: { type: String, default: '' },
  // 'en' on the site's English pages (the developer docs); Hebrew everywhere else.
  locale: { type: String, default: 'he' },
  // The dated line of a page its owner read and checked again himself
  // (data/seo/owner-reviews.js). Off where the page shows that line by its
  // byline instead.
  review: { type: Boolean, default: true },
  // The page path for the A line; the current route's when not given.
  path: { type: String, default: null },
})

const route = useRoute()
const responsible = PROVENANCE_NOTE_RESPONSIBLE
const impersonal = PROVENANCE_NOTE_IMPERSONAL
const verified = PROVENANCE_NOTE_VERIFIED
const approved = PROVENANCE_NOTE_APPROVED
const policyLink = PROVENANCE_NOTE_POLICY_LINK
const responsibleEn = PROVENANCE_NOTE_RESPONSIBLE_EN
const impersonalEn = PROVENANCE_NOTE_IMPERSONAL_EN
const verifiedEn = PROVENANCE_NOTE_VERIFIED_EN
const approvedEn = PROVENANCE_NOTE_APPROVED_EN
const policyLinkEn = PROVENANCE_NOTE_POLICY_LINK_EN
const note = computed(() => (props.locale === 'en' ? contentProvenanceNoteEn : contentProvenanceNote)({
  lastVerified: props.lastVerified,
  byline: props.byline,
  approval: tomerApprovalFor(props.path ?? route.path),
  extra: props.extra,
}))
</script>
