<template>
  <div dir="rtl" class="min-h-full bg-surface text-ink-800">
    <section class="border-b border-ink-100 bg-gradient-to-b from-white to-surface-sunken/70 px-5 pb-12 pt-8 sm:px-6 sm:pb-16 sm:pt-12 lg:px-10">
      <div class="mx-auto max-w-6xl">
        <nav aria-label="פירורי לחם" class="text-sm text-ink-600">
          <ol class="flex flex-wrap items-center gap-x-2">
            <li><NuxtLink to="/" class="inline-flex min-h-11 items-center hover:text-brand-700">בית</NuxtLink></li>
            <li aria-hidden="true">/</li>
            <li><NuxtLink to="/videos" class="inline-flex min-h-11 items-center hover:text-brand-700">סרטוני הדרכה</NuxtLink></li>
            <li aria-hidden="true">/</li>
            <li aria-current="page" class="font-semibold text-ink-700">{{ video.title }}</li>
          </ol>
        </nav>

        <h1 class="mt-3 max-w-4xl text-balance text-3xl font-bold text-ink-950 sm:text-4xl lg:text-5xl lg:leading-tight">
          {{ video.title }}
        </h1>
        <p id="video-summary" class="mt-4 max-w-3xl text-pretty text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
          {{ video.description }}
        </p>
        <p class="mt-3 text-sm text-ink-600">
          <time :datetime="isoDuration(video.duration)">{{ durationLabel(video.duration) }}</time>
          · קריינות וכתוביות בעברית
          <template v-if="recordedLabel">
            · הוקלט ב<time :datetime="video.recordedMonth" data-testid="video-recorded">{{ recordedLabel }}</time>
          </template>
          <template v-if="video.youtubeUrl">
            ·
            <a
              :href="video.youtubeUrl"
              target="_blank"
              rel="noopener"
              class="inline-flex min-h-11 items-center gap-1 font-semibold text-brand-700 underline decoration-brand-200 underline-offset-4 hover:text-brand-800"
            >
              צפייה ביוטיוב<span class="sr-only"> (נפתח בכרטיסייה חדשה)</span>
            </a>
          </template>
        </p>
        <p class="mt-2 max-w-3xl text-sm leading-6 text-ink-600" data-testid="video-ai-disclosure">
          {{ aiDisclosure }}
        </p>
        <ContentProvenanceNote class="mt-2 max-w-3xl text-sm leading-6 text-ink-600" :last-verified="null" />

        <div class="mt-8">
          <HowToVideoPlayer
            ref="player"
            :video="video"
            described-by="video-summary"
            :start-at="startAt"
          />
        </div>
      </div>
    </section>

    <div class="mx-auto grid max-w-6xl gap-12 px-5 py-12 sm:px-6 sm:py-16 lg:grid-cols-12 lg:gap-14 lg:px-10">
      <div class="lg:col-span-7">
        <section aria-labelledby="chapters-heading">
          <h2 id="chapters-heading" class="text-2xl font-bold text-ink-950 sm:text-3xl">
            פרקים בסרטון
          </h2>
          <ol class="mt-5 divide-y divide-ink-100 overflow-hidden rounded-2xl border border-ink-100 bg-white">
            <li v-for="chapter in video.chapters" :key="chapter.start">
              <button
                type="button"
                class="flex min-h-12 w-full items-center gap-4 px-4 py-3 text-start t-fast hover:bg-brand-50"
                @click="player?.seek(chapter.start)"
              >
                <span class="w-12 shrink-0 font-mono text-sm tabular-nums text-brand-700" dir="ltr">{{ clockTime(chapter.start) }}</span>
                <span class="text-base font-medium text-ink-800">{{ chapter.title }}</span>
                <span class="sr-only">— הפעלת הסרטון מהפרק הזה</span>
              </button>
            </li>
          </ol>
        </section>

        <!-- What this clip's viewer asks next, answered from the catalog (`details`). -->
        <section v-if="video.details" aria-labelledby="details-heading" class="mt-12" data-testid="video-details">
          <h2 id="details-heading" class="text-balance text-2xl font-bold text-ink-950 sm:text-3xl">
            {{ video.details.heading }}
          </h2>
          <div class="mt-4 space-y-4">
            <p v-for="(paragraph, index) in detailParagraphs" :key="index" class="text-pretty text-base leading-7 text-ink-800">
              {{ paragraph.before }}<NuxtLink v-if="paragraph.link" :to="paragraph.link.to" class="font-semibold text-brand-700 underline decoration-brand-200 underline-offset-4 hover:text-brand-800 hover:decoration-brand-500">{{ paragraph.link.label }}</NuxtLink>{{ paragraph.after }}
            </p>
          </div>
        </section>

        <section aria-labelledby="transcript-heading" class="mt-12">
          <h2 id="transcript-heading" class="text-2xl font-bold text-ink-950 sm:text-3xl">
            תמליל הקריינות
          </h2>
          <ol class="mt-5 space-y-4">
            <li v-for="cue in transcriptCues(video)" :key="cue.start" class="flex gap-4">
              <span class="w-12 shrink-0 pt-0.5 font-mono text-sm tabular-nums text-ink-500" dir="ltr">{{ clockTime(cue.start) }}</span>
              <p class="text-base leading-7 text-ink-800">{{ cue.text }}</p>
            </li>
          </ol>
        </section>
      </div>

      <aside class="lg:col-span-5" aria-labelledby="next-heading">
        <div class="rounded-2xl border border-ink-100 bg-surface-muted p-6 lg:sticky lg:top-24">
          <h2 id="next-heading" class="text-xl font-bold text-ink-950">
            עושים את זה בעצמכם
          </h2>
          <ul class="mt-4 space-y-2">
            <li v-for="link in video.related" :key="link.to">
              <NuxtLink :to="link.to" class="inline-flex min-h-11 items-center gap-2 font-semibold text-brand-700 underline decoration-brand-200 underline-offset-4 hover:text-brand-800 hover:decoration-brand-500">
                {{ link.label }}
                <UIcon name="i-lucide-arrow-left" class="h-4 w-4" aria-hidden="true" />
              </NuxtLink>
            </li>
          </ul>
          <NuxtLink
            :to="primaryCta.to"
            class="mt-6 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-brand-gradient-strong px-6 py-3 text-base font-bold text-white shadow-glow-brand t-fast hover:brightness-105 sm:w-auto"
          >
            {{ primaryCta.label }}
            <UIcon name="i-lucide-arrow-left" class="h-4 w-4" aria-hidden="true" />
          </NuxtLink>
        </div>
      </aside>
    </div>

    <!-- Other clips: related, not part of this one, so a complementary landmark. -->
    <aside class="border-t border-ink-100 bg-white px-5 py-12 sm:px-6 sm:py-16 lg:px-10" aria-labelledby="more-videos-heading">
      <div class="mx-auto max-w-6xl">
        <div class="flex flex-wrap items-end justify-between gap-4">
          <h2 id="more-videos-heading" class="text-2xl font-bold text-ink-950 sm:text-3xl">
            עוד סרטוני הדרכה
          </h2>
          <NuxtLink to="/videos" class="inline-flex min-h-11 items-center gap-2 font-semibold text-brand-700 hover:text-brand-800">
            לכל הסרטונים
            <UIcon name="i-lucide-arrow-left" class="h-4 w-4" aria-hidden="true" />
          </NuxtLink>
        </div>
        <HowToVideoList :videos="moreVideos" class="mt-6" heading-level="h3" />
      </div>
    </aside>
  </div>
</template>

<script setup>
import ContentProvenanceNote from '~/components/global/ContentProvenanceNote.vue'
import { computed, ref } from 'vue'
import HowToVideoList from '~/components/pages/videos/HowToVideoList.vue'
import HowToVideoPlayer from '~/components/pages/videos/HowToVideoPlayer.vue'
import { buildVideoObject, clockTime, durationLabel, getHowToVideo, howToVideos, isoDuration, publicMediaUrl, transcriptCues } from '~/data/seo/how-to-videos'
import { videoAiDisclosure } from '~/lib/seo/ai-media.js'
import { hebrewMonthLabel } from '~/lib/seo/content-provenance-note.js'

definePageMeta({
  middleware: ['root-redirect', 'self-hosted'],
})

defineRouteRules({
  swr: 3600,
})

const route = useRoute()
const runtimeConfig = useRuntimeConfig()
const { isAuthenticated, isLocalActorMode } = useCurrentActor()
const slug = Array.isArray(route.params.slug) ? route.params.slug[0] : route.params.slug
const video = getHowToVideo(slug)

if (!video) {
  throw createError({ statusCode: 404, message: 'הסרטון לא נמצא' })
}
const aiDisclosure = videoAiDisclosure(video)
// The month the screens were recorded, so a viewer can tell how current they are.
const recordedLabel = hebrewMonthLabel(video.recordedMonth)

// A paragraph's `{link}` is where its link sits inside the sentence.
const detailParagraphs = (video.details?.paragraphs || []).map(({ text, link }) => {
  if (!link) return { before: text, link: null, after: '' }
  const [before, after = ''] = text.split('{link}')
  return { before, link, after }
})

const player = ref(null)
// Chapter links in the structured data point at ?t={seconds}; honour them.
const startAt = computed(() => {
  const value = Number.parseInt(String(route.query.t ?? ''), 10)
  return Number.isFinite(value) && value > 0 ? value : null
})

const appName = computed(() => runtimeConfig.public.appName || 'Formy')
const seoOrigin = computed(() => String(runtimeConfig.public.appUrl || '').replace(/\/$/, ''))
const canonicalUrl = computed(() => `${seoOrigin.value}${video.path}`)
const cdnURL = runtimeConfig.app?.cdnURL || ''
const posterUrl = computed(() => publicMediaUrl(video.poster, { origin: seoOrigin.value, cdnURL }))
const videoUrl = computed(() => publicMediaUrl(video.video, { origin: seoOrigin.value, cdnURL }))
const seoTitle = computed(() => `${video.title} — סרטון הדרכה | ${appName.value}`)

// Next videos in catalog order, wrapping, so every clip is linked from three others.
const moreVideos = computed(() => {
  const index = howToVideos.findIndex((entry) => entry.slug === video.slug)
  return Array.from({ length: 3 }, (_, k) => howToVideos[(index + k + 1) % howToVideos.length])
})

const shouldGoDashboard = useMarketingCtaAuth({ isAuthenticated, isLocalActorMode })
const isSelfHosted = computed(
  () => !!useFeatureFlag('self_hosted', false) && !useFeatureFlag('allow_public_registration', false)
)
const signupRef = `video_${video.slug.replace(/-/g, '_')}`
const primaryCta = computed(() => {
  if (shouldGoDashboard.value) return { to: { name: 'forms-create', query: { ref: signupRef } }, label: 'יצירת טופס' }
  if (isSelfHosted.value) return { to: { name: 'login', query: { ref: signupRef } }, label: 'כניסה ליצירת טופס' }
  return { to: { name: 'register', query: { ref: signupRef } }, label: 'פתיחת חשבון ב-Formy' }
})

useOpnSeoMeta({
  title: seoTitle,
  description: video.description,
  keywords: video.tags.join(', '),
  ogTitle: seoTitle,
  ogDescription: video.description,
  ogType: 'video.other',
  ogLocale: 'he_IL',
  ogSiteName: () => appName.value,
  ogUrl: canonicalUrl,
  ogImage: posterUrl,
  ogImageAlt: video.posterAlt || video.title,
  ogImageWidth: 1280,
  ogImageHeight: 720,
  twitterCard: 'summary_large_image',
  twitterTitle: seoTitle,
  twitterDescription: video.description,
  twitterImage: posterUrl,
  breadcrumbs: [
    { name: 'בית', url: '/' },
    { name: 'סרטוני הדרכה', url: '/videos' },
    { name: video.title, url: video.path },
  ],
})

useHead({
  meta: [
    { property: 'og:video', content: videoUrl },
    { property: 'og:video:type', content: 'video/mp4' },
    { property: 'og:video:width', content: '1280' },
    { property: 'og:video:height', content: '720' },
  ],
  script: [{
    type: 'application/ld+json',
    key: 'how-to-video-jsonld',
    innerHTML: computed(() => JSON.stringify({
      '@context': 'https://schema.org',
      ...buildVideoObject(video, seoOrigin.value, { cdnURL }),
      mainEntityOfPage: canonicalUrl.value,
    })),
  }],
})
</script>
