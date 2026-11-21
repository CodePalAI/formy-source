<template>
  <section
    :id="sectionId"
    class="scroll-mt-32 border-t border-ink-100 bg-white px-5 py-14 sm:px-6 sm:py-16 lg:px-10 lg:py-20"
    :aria-labelledby="`${sectionId}-heading`"
  >
    <div class="mx-auto grid max-w-7xl gap-8 lg:grid-cols-12 lg:items-center lg:gap-14">
      <div class="lg:col-span-5">
        <h2
          :id="`${sectionId}-heading`"
          class="text-balance text-3xl font-bold text-ink-950 sm:text-4xl"
        >
          {{ heading || video.title }}
        </h2>
        <p :id="`${sectionId}-summary`" class="mt-4 text-pretty text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
          {{ video.description }}
        </p>
        <p class="mt-4 text-sm leading-6 text-ink-600">
          סרטון של {{ durationLabel(video.duration) }}, עם קריינות וכתוביות בעברית.
          <span data-testid="video-ai-disclosure">{{ aiDisclosure }}</span>
        </p>
        <NuxtLink
          :to="video.path"
          class="mt-6 inline-flex min-h-11 items-center gap-2 rounded-full border border-ink-200 bg-white px-5 py-2.5 text-sm font-semibold text-ink-800 t-fast hover:border-brand-200 hover:bg-brand-50 hover:text-brand-800"
        >
          לעמוד הסרטון והתמליל המלא
          <UIcon name="i-lucide-arrow-left" class="h-4 w-4" aria-hidden="true" />
        </NuxtLink>
      </div>

      <div class="lg:col-span-7">
        <HowToVideoPlayer :video="video" :described-by="`${sectionId}-summary`" />
        <details class="group mt-4 rounded-xl border border-ink-100 bg-surface-muted px-4 py-3">
          <summary class="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 text-sm font-semibold text-ink-800">
            תמליל הסרטון
            <UIcon name="i-lucide-chevron-down" class="h-4 w-4 t-fast group-open:rotate-180" aria-hidden="true" />
          </summary>
          <ol class="mt-2 space-y-2 pb-1 text-sm leading-6 text-ink-700">
            <li v-for="cue in transcriptCues(video)" :key="cue.start">
              {{ cue.text }}
            </li>
          </ol>
        </details>
      </div>
    </div>
  </section>
</template>

<script setup>
import { computed } from 'vue'
import HowToVideoPlayer from '~/components/pages/videos/HowToVideoPlayer.vue'
import { buildVideoObject, durationLabel, getHowToVideo, transcriptCues } from '~/data/seo/how-to-videos'
import { videoAiDisclosure } from '~/lib/seo/ai-media.js'

const props = defineProps({
  slug: { type: String, required: true },
  heading: { type: String, default: '' },
})

const video = getHowToVideo(props.slug)
if (!video) throw new Error(`Unknown how-to video: ${props.slug}`)
const aiDisclosure = videoAiDisclosure(video)

const sectionId = `video-${props.slug}`
const runtimeConfig = useRuntimeConfig()
const origin = computed(() => String(runtimeConfig.public.appUrl || '').replace(/\/$/, ''))
const cdnURL = runtimeConfig.app?.cdnURL || ''

// The same VideoObject the watch page publishes, under the same @id, so the
// feature page and the watch page describe one clip rather than two. Without
// key moments: their URLs point at the watch page, a different path.
useHead({
  script: [{
    type: 'application/ld+json',
    key: `how-to-video-${props.slug}-jsonld`,
    innerHTML: computed(() => JSON.stringify({ '@context': 'https://schema.org', ...buildVideoObject(video, origin.value, { cdnURL, clips: false }) })),
  }],
})
</script>
