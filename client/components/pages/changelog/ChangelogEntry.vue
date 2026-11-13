<template>
  <article
    :id="entry.id"
    class="scroll-mt-28 rounded-2xl border border-ink-100 bg-white p-6 shadow-sm sm:p-8"
    :aria-labelledby="`${entry.id}-title`"
    data-testid="changelog-entry"
  >
    <p class="text-sm font-medium text-ink-600">
      <template v-if="entry.items.length">
        עלו לאוויר עד <time :datetime="entry.date">{{ entry.dateLabel }}</time>
      </template>
      <template v-else>
        עלה לאוויר ב-<time :datetime="entry.date">{{ entry.dateLabel }}</time>
      </template>
    </p>
    <component
      :is="headingLevel"
      :id="`${entry.id}-title`"
      class="mt-2 text-balance text-xl font-bold leading-snug text-ink-950 sm:text-2xl"
    >
      {{ entry.title }}
    </component>

    <div v-if="entry.availability" class="mt-3">
      <p class="flex flex-wrap items-center gap-2 text-xs font-semibold">
        <span :class="['inline-flex items-center rounded-md px-2 py-1', availabilityClass]">
          {{ availabilityPrefix }} {{ entry.availability.label }}
        </span>
        <span
          v-if="entry.availability.trialWithheld"
          class="inline-flex items-center rounded-md bg-ink-50 px-2 py-1 text-ink-700"
        >{{ trialLabel }}</span>
      </p>
      <ul v-if="entry.availability.details.length" class="mt-2 space-y-1 text-xs leading-5 text-ink-600">
        <li v-for="detail in entry.availability.details" :key="detail">
          {{ detail }}
        </li>
      </ul>
    </div>

    <p class="mt-4 text-pretty text-base leading-7 text-ink-800">
      {{ entry.summary }}
    </p>
    <ul v-if="entry.items.length" class="mt-3 space-y-3">
      <li
        v-for="item in entry.items"
        :key="`${item.date}-${item.text}`"
        class="rounded-lg bg-surface-muted px-4 py-3 text-base leading-7 text-ink-800"
      >
        <time :datetime="item.date" class="font-semibold text-ink-900">{{ item.dateLabel }}</time>:
        {{ item.text }}
      </li>
    </ul>
    <p v-if="entry.why" class="mt-3 text-pretty text-base leading-7 text-ink-700">
      <strong class="font-semibold text-ink-900">למה זה חשוב:</strong>
      {{ entry.why }}
    </p>

    <figure v-if="entry.image" class="mt-6">
      <picture class="flex">
        <CaptureSources
          :jpg="entry.image.jpg"
          :webp="entry.image.webp"
          :sizes="imageSizes"
        />
        <img
          :src="publicAssetUrl(entry.image.jpg)"
          :alt="entry.image.alt"
          :width="entry.image.width"
          :height="entry.image.height"
          loading="lazy"
          decoding="async"
          class="h-auto max-h-[34rem] w-auto max-w-full rounded-lg border border-ink-100 bg-white object-contain"
        >
      </picture>
      <figcaption class="mt-2 text-sm leading-6 text-ink-600">
        {{ entry.image.caption }}
      </figcaption>
    </figure>

    <p v-if="entry.links.length" class="mt-5 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
      <span class="font-semibold text-ink-700">הסבר מלא:</span>
      <NuxtLink
        v-for="link in entry.links"
        :key="link.to"
        :to="link.to"
        class="inline-flex min-h-11 items-center gap-1 font-semibold text-brand-700 underline decoration-brand-200 underline-offset-4 hover:text-brand-800 hover:decoration-brand-500"
      >
        {{ link.label }}
        <LandingIcon name="arrowLeft" class="h-4 w-4" />
      </NuxtLink>
    </p>
  </article>
</template>

<script setup>
// One changelog entry as /changelog/<yyyy-mm> shows it (plan item #33). The
// page resolves the entry (lib/changelog.js `resolveChangelogEntry`): its date
// label, the plan line against the live plan matrix and switches, and its
// links. Screenshots are real product captures with demo data.
import { computed } from 'vue'
import LandingIcon from '~/components/landing/LandingIcon.vue'
import CaptureSources from '~/components/pages/CaptureSources.vue'
import { AVAILABILITY_LABELS } from '~/lib/seo/capability-directory.js'
import { AVAILABILITY_PREFIX } from '~/lib/changelog.js'

const props = defineProps({
  entry: { type: Object, required: true },
  headingLevel: { type: String, default: 'h2' },
})

const publicAssetUrl = usePublicAssetUrl()
const availabilityPrefix = AVAILABILITY_PREFIX
const trialLabel = AVAILABILITY_LABELS.trial

// How wide the screenshot shows, for its copies' `sizes`. On /changelog/<yyyy-mm>
// the article's content box is at most 782px (the max-w-4xl column less its
// padding, the article's border and its p-6/sm:p-8) and 100vw - 90px on a
// phone; the image's own border takes 2px more. The image keeps its own width
// (w-auto) and stops at 34rem high, so a narrow or tall capture shows smaller.
const imageSizes = computed(() => {
  const image = props.entry.image
  if (!image?.width || !image?.height) return ''
  const shown = Math.min(780, image.width, Math.ceil(544 * image.width / image.height))
  return `(min-width: ${shown + 92}px) ${shown}px, calc(100vw - 92px)`
})

const availabilityClass = computed(() => {
  const availability = props.entry.availability
  if (!availability) return ''
  if (availability.status === 'unavailable') return 'bg-ink-100 text-ink-700'
  if (availability.status === 'pilot') return 'bg-violet-50 text-violet-800'
  if (availability.status === 'on-request') return 'bg-amber-50 text-amber-800'
  return 'bg-brand-50 text-brand-800'
})
</script>
