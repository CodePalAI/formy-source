<template>
  <section
    id="template-video-guides"
    class="scroll-mt-20 border-t border-ink-100 bg-white px-5 py-12 sm:px-6 sm:py-16 lg:px-10"
    aria-labelledby="template-video-guides-heading"
    data-testid="template-video-guides"
  >
    <div class="mx-auto max-w-6xl">
      <h2 id="template-video-guides-heading" class="text-2xl font-bold text-ink-950 sm:text-3xl">
        מדריכי וידאו לתבניות
      </h2>
      <p class="mt-3 max-w-3xl text-pretty text-base leading-7 text-ink-600">
        {{ total }} סרטונים קצרים, כל אחד על תבנית אחת: מה היא אוספת ואיך עובדים איתה. כל סרטון מתנגן בעמוד התבנית שלו, עם פרקים ותמליל מלא בעברית.
      </p>

      <div
        v-for="group in sections"
        :key="group.id"
        class="mt-12 sm:mt-14"
        :data-testid="`template-video-group-${group.id}`"
      >
        <div class="flex flex-wrap items-center justify-between gap-x-6">
          <h3 :id="`template-video-group-${group.id}`" class="text-xl font-bold text-ink-950">
            {{ group.title }}
          </h3>
          <NuxtLink
            :to="group.hub.path"
            class="inline-flex min-h-11 items-center text-sm font-semibold text-brand-700 underline-offset-4 hover:underline"
          >
            {{ group.hub.label }}
          </NuxtLink>
        </div>
        <ul class="mt-4 grid gap-y-5 sm:grid-cols-2 sm:gap-x-6 sm:gap-y-9 md:grid-cols-3 lg:grid-cols-4" :aria-labelledby="`template-video-group-${group.id}`">
          <li
            v-for="guide in group.guides"
            :key="guide.slug"
            class="group relative grid grid-cols-[8.5rem_minmax(0,1fr)] items-start gap-x-4 sm:flex sm:flex-col"
          >
            <div class="relative overflow-hidden rounded-lg border border-ink-100 bg-ink-950 sm:rounded-xl">
              <picture>
                <source v-if="guide.posterUrls.avif" type="image/avif" :srcset="guide.posterUrls.avif">
                <source v-if="guide.posterUrls.webp" type="image/webp" :srcset="guide.posterUrls.webp">
                <img
                  :src="guide.posterUrls.jpg"
                  alt=""
                  width="1280"
                  height="720"
                  class="aspect-video w-full object-cover transition-[scale] duration-(--dur) ease-out motion-safe:group-hover:scale-[1.02]"
                  loading="lazy"
                  decoding="async"
                >
              </picture>
              <span
                class="absolute bottom-1.5 start-1.5 rounded-md bg-ink-950/85 px-1.5 py-0.5 font-mono text-xs tabular-nums text-white sm:bottom-2 sm:start-2 sm:px-2"
                dir="ltr"
                aria-hidden="true"
              >{{ clockTime(guide.duration) }}</span>
            </div>
            <h4 class="text-base leading-snug sm:mt-3">
              <NuxtLink
                :to="guide.href"
                class="block after:absolute after:-inset-2 after:rounded-xl after:content-[''] focus-visible:!shadow-none focus-visible:!outline-none focus-visible:after:outline-2 focus-visible:after:outline-solid focus-visible:after:outline-(--color-focus-ring)"
                :data-testid="`template-video-guide-${guide.slug}`"
              >
                <span class="block font-bold text-ink-950 t-fast group-hover:text-brand-700">{{ guide.lead }}</span>
                <template v-if="guide.rest">
                  <span class="sr-only">: </span>
                  <span class="mt-1 line-clamp-2 text-sm leading-6 text-ink-600">{{ guide.rest }}</span>
                </template>
                <span class="sr-only">, באורך {{ durationLabel(guide.duration) }}</span>
              </NuxtLink>
            </h4>
          </li>
        </ul>
      </div>
    </div>
  </section>
</template>

<script setup>
// The "מדריכי וידאו לתבניות" section of /videos: every template tutorial as a
// card that links to the player on its template's page, the video's one watch
// page. No player and no VideoObject here. `groups` is
// `virtual:template-video-guides` (lib/templates/template-video-guides.js).
// The link's box stretches over the card, and so does its focus ring: `!`
// takes the editorial ring (css/app.css, unlayered, so it beats a plain
// utility) off the title, which would otherwise wear a second one.
import { computed } from 'vue'
import { templateMediaConfig, templatePosterUrls } from '~/lib/templates/template-media.js'
import { clockTime, durationLabel } from '~/lib/video/media-time.js'

const props = defineProps({
  groups: { type: Array, required: true },
})

const mediaConfig = templateMediaConfig(useRuntimeConfig())

const sections = computed(() => props.groups.map(group => ({
  ...group,
  guides: group.guides.map(guide => ({ ...guide, posterUrls: templatePosterUrls(guide.poster, mediaConfig) })),
})))

const total = computed(() => props.groups.reduce((sum, group) => sum + group.guides.length, 0))
</script>
