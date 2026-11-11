<template>
  <ul class="grid gap-x-6 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
    <li v-for="(video, index) in videos" :key="video.slug" class="group relative flex flex-col">
      <div class="relative overflow-hidden rounded-xl border border-ink-100 bg-ink-950">
        <img
          :src="publicAssetUrl(video.poster)"
          alt=""
          width="1280"
          height="720"
          class="aspect-video w-full object-cover t-fast group-hover:scale-[1.02] motion-reduce:transform-none"
          :loading="index < eagerCount ? 'eager' : 'lazy'"
          decoding="async"
        >
        <span class="absolute bottom-2 start-2 rounded-md bg-ink-950/85 px-2 py-0.5 font-mono text-xs tabular-nums text-white" dir="ltr" aria-hidden="true">
          {{ clockTime(video.duration) }}
        </span>
      </div>
      <component :is="headingLevel" class="mt-4 text-lg font-bold leading-snug text-ink-950">
        <NuxtLink
          :to="video.path"
          class="after:absolute after:inset-0 after:content-[''] group-hover:text-brand-700"
        >
          {{ video.title }}
        </NuxtLink>
      </component>
      <p class="mt-2 line-clamp-3 text-sm leading-6 text-ink-600">
        {{ video.description }}
      </p>
      <p class="mt-2 text-sm text-ink-600">
        {{ durationLabel(video.duration) }}
      </p>
    </li>
  </ul>
</template>

<script setup>
import { clockTime, durationLabel } from '~/data/seo/how-to-videos'

defineProps({
  videos: { type: Array, required: true },
  headingLevel: { type: String, default: 'h2' },
  eagerCount: { type: Number, default: 0 },
})

const publicAssetUrl = usePublicAssetUrl()
</script>
