<template>
  <div dir="rtl" class="min-h-full bg-surface text-ink-800">
    <section class="border-b border-ink-100 bg-gradient-to-b from-white to-surface-sunken/70 px-5 pb-12 pt-8 sm:px-6 sm:pb-16 sm:pt-12 lg:px-10">
      <div class="mx-auto max-w-6xl">
        <nav aria-label="פירורי לחם" class="text-sm text-ink-600">
          <ol class="flex flex-wrap items-center gap-x-2">
            <li><NuxtLink to="/" class="inline-flex min-h-11 items-center hover:text-brand-700">בית</NuxtLink></li>
            <li aria-hidden="true">/</li>
            <li aria-current="page" class="font-semibold text-ink-700">סרטוני הדרכה</li>
          </ol>
        </nav>
        <h1 class="mt-3 max-w-4xl text-balance text-3xl font-bold text-ink-950 sm:text-4xl lg:text-5xl lg:leading-tight">
          סרטוני הדרכה ל-Formy בעברית
        </h1>
        <p class="mt-4 max-w-3xl text-pretty text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
          {{ howToVideos.length }} סרטונים קצרים, כל אחד משימה אחת מההתחלה עד הסוף: טופס שה-AI בונה מתיאור קצר, טופס עם חתימה, שליחה לחתימה בוואטסאפ, חוזה ששני צדדים חותמים עליו, תשובות ו-PDF. כל סרטון מראה את המערכת האמיתית עם נתוני הדגמה, עם קריינות, כתוביות ותמליל בעברית.
        </p>
        <p v-if="templateGuides.length" class="mt-3 max-w-3xl text-pretty text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
          ובהמשך העמוד, <a href="#template-video-guides" class="font-semibold text-brand-700 underline underline-offset-4 hover:text-brand-800">{{ templateGuides.length }} מדריכי וידאו לתבניות</a>, מסודרים לפי תחום.
        </p>
        <ContentProvenanceNote class="mt-3 max-w-3xl text-sm leading-6 text-ink-600" :last-verified="null" />
      </div>
    </section>

    <!--
      The start-here video: the one a new account is sent (the WhatsApp
      welcome, the creation screen). Shown once, above the topics, and left out
      of its own topic so the page lists every clip in the catalog's order.
    -->
    <section
      v-if="featuredVideos.length"
      class="px-5 pt-12 sm:px-6 sm:pt-16 lg:px-10"
      aria-labelledby="start-here-heading"
      data-testid="how-to-start-here"
    >
      <div class="mx-auto max-w-6xl">
        <h2 id="start-here-heading" class="text-2xl font-bold text-ink-950 sm:text-3xl">
          מתחילים כאן
        </h2>
        <article
          v-for="(video, index) in featuredVideos"
          :key="video.slug"
          class="group relative mt-6 grid gap-5 rounded-xl lg:grid-cols-12 lg:items-center lg:gap-10 has-[a:focus-visible]:outline-2 has-[a:focus-visible]:outline-offset-4 has-[a:focus-visible]:outline-(--color-focus-ring)"
        >
          <div class="relative overflow-hidden rounded-xl border border-ink-100 bg-ink-950 lg:col-span-7">
            <img
              :src="publicAssetUrl(video.poster)"
              alt=""
              width="1280"
              height="720"
              class="aspect-video w-full object-cover t-fast motion-safe:group-hover:scale-[1.02]"
              loading="eager"
              :fetchpriority="index === 0 ? 'high' : undefined"
              decoding="async"
            >
            <span class="absolute bottom-2 start-2 rounded-md bg-ink-950/85 px-2 py-0.5 font-mono text-xs tabular-nums text-white" dir="ltr" aria-hidden="true">
              {{ clockTime(video.duration) }}
            </span>
          </div>
          <div class="lg:col-span-5">
            <h3 class="text-balance text-xl font-bold leading-snug text-ink-950 sm:text-2xl">
              <NuxtLink
                :to="video.path"
                class="after:absolute after:inset-0 after:rounded-xl after:content-[''] group-hover:text-brand-700 supports-[selector(:has(*))]:focus-visible:!outline-none supports-[selector(:has(*))]:focus-visible:!shadow-none"
              >
                {{ video.title }}
              </NuxtLink>
            </h3>
            <p class="mt-3 text-pretty text-base leading-7 text-ink-600">
              {{ video.description }}
            </p>
            <p class="mt-3 text-sm text-ink-600">
              {{ durationLabel(video.duration) }}
            </p>
          </div>
        </article>
      </div>
    </section>

    <section
      v-for="(topic, topicIndex) in topics"
      :key="topic.id"
      class="px-5 py-12 sm:px-6 sm:py-16 lg:px-10"
      :class="topicIndex ? 'border-t border-ink-100 bg-white' : ''"
      :aria-labelledby="`topic-${topic.id}`"
    >
      <div class="mx-auto max-w-6xl">
        <h2 :id="`topic-${topic.id}`" class="text-2xl font-bold text-ink-950 sm:text-3xl">
          {{ topic.title }}
        </h2>
        <HowToVideoList :videos="topic.videos" heading-level="h3" :eager-count="topicIndex || featuredVideos.length ? 0 : 3" class="mt-6" />
      </div>
    </section>

    <TemplateVideoGuides v-if="templateGuides.length" :groups="templateVideoGuides.groups" />
  </div>
</template>

<script setup>
import ContentProvenanceNote from '~/components/global/ContentProvenanceNote.vue'
import { computed } from 'vue'
import templateVideoGuides from 'virtual:template-video-guides'
import HowToVideoList from '~/components/pages/videos/HowToVideoList.vue'
import TemplateVideoGuides from '~/components/pages/videos/TemplateVideoGuides.vue'
import { HOW_TO_VIDEO_TOPICS, clockTime, durationLabel, howToVideos, publicMediaUrl } from '~/data/seo/how-to-videos'

definePageMeta({
  middleware: ['root-redirect', 'self-hosted'],
})

defineRouteRules({
  swr: 3600,
})

const runtimeConfig = useRuntimeConfig()
const appName = computed(() => runtimeConfig.public.appName || 'Formy')
const seoOrigin = computed(() => String(runtimeConfig.public.appUrl || '').replace(/\/$/, ''))
const canonicalUrl = computed(() => `${seoOrigin.value}/videos`)
const ogImage = computed(() => publicMediaUrl(howToVideos[0].poster, { origin: seoOrigin.value, cdnURL: runtimeConfig.app?.cdnURL || '' }))
const seoTitle = computed(() => `סרטוני הדרכה בעברית: טפסים, חתימות ותשובות | ${appName.value}`)
const seoDescription = 'סרטונים קצרים בעברית: איך יוצרים טופס עם AI או עם חתימה, שולחים לחתימה בוואטסאפ, מגדירים סבב חתימות ומורידים PDF ב-Formy, ומדריכי וידאו לתבניות מוכנות.'

const publicAssetUrl = usePublicAssetUrl()
// First in the catalog, so the page, its ItemList and og:image agree on the order.
const featuredVideos = howToVideos.filter((video) => video.featured)
const topics = HOW_TO_VIDEO_TOPICS.map((topic) => ({
  ...topic,
  videos: howToVideos.filter((video) => video.topic === topic.id && !video.featured),
}))

// Every template tutorial, built from data/templates/videos at build time.
const templateGuides = templateVideoGuides.groups.flatMap((group) => group.guides)

useOpnSeoMeta({
  title: seoTitle,
  description: seoDescription,
  ogTitle: seoTitle,
  ogDescription: seoDescription,
  ogType: 'website',
  ogLocale: 'he_IL',
  ogSiteName: () => appName.value,
  ogUrl: canonicalUrl,
  ogImage,
  ogImageAlt: 'סרטוני הדרכה של Formy בעברית',
  twitterCard: 'summary_large_image',
  twitterTitle: seoTitle,
  twitterDescription: seoDescription,
  twitterImage: ogImage,
  breadcrumbs: [
    { name: 'בית', url: '/' },
    { name: 'סרטוני הדרכה', url: '/videos' },
  ],
})

// A list of watch pages, not a set of VideoObjects: each clip is described
// once, on its own page. A template tutorial's watch page is its template's.
const watchPages = [
  ...howToVideos.map((video) => ({ path: video.path, name: video.title })),
  ...templateGuides.map((guide) => ({ path: guide.path, name: guide.title })),
]

useHead({
  script: [{
    type: 'application/ld+json',
    key: 'how-to-videos-hub-jsonld',
    innerHTML: computed(() => JSON.stringify({
      '@context': 'https://schema.org',
      '@type': 'CollectionPage',
      '@id': `${canonicalUrl.value}#webpage`,
      url: canonicalUrl.value,
      name: seoTitle.value,
      description: seoDescription,
      inLanguage: 'he-IL',
      isPartOf: seoOrigin.value ? { '@id': `${seoOrigin.value}/#website` } : undefined,
      mainEntity: {
        '@type': 'ItemList',
        numberOfItems: watchPages.length,
        itemListElement: watchPages.map((page, index) => ({
          '@type': 'ListItem',
          position: index + 1,
          url: `${seoOrigin.value}${page.path}`,
          name: page.name,
        })),
      },
    })),
  }],
})
</script>
