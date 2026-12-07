<template>
  <div class="relative w-full h-full" :class="{ 'overflow-hidden': isZoomed }" :style="wrapperStyle">
    <VTransition name="fade">
      <div
        v-if="image && image.url && !isLoaded"
        class="absolute inset-0 bg-neutral-500"
      />
    </VTransition>
    <img
      v-if="image && image.url"
      :src="image.url"
      :alt="(image.alt && image.alt.length > 0) ? image.alt : alt"
      :class="[imgClass, { 'opacity-0': !isLoaded }]"
      :style="imageStyle"
      draggable="false"
      ref="imgEl"
      @dragstart.prevent
      @load="onLoad"
      @error="onError"
    >
    <!--
      Tint drawn over the image, not under it: its job is to hold text legible
      on top of a busy photo. `pointer-events-none` because the editor's
      reposition overlay sits above this and must still receive the drag.
    -->
    <div
      v-if="overlayColor"
      class="absolute inset-0 pointer-events-none"
      :style="{ backgroundColor: overlayColor }"
      aria-hidden="true"
    />
  </div>
  
</template>

<script>
// Module-scope state SHARED across every <BlockMediaLayout> instance.
//
// IMPORTANT: code at the top of `<script setup>` runs once per component
// instance, NOT once per module. To get a true module-scoped (and therefore
// session-scoped) cache, declare it in a regular `<script>` block alongside
// `<script setup>`. Without this, every remount or sibling instance starts
// with an empty cache and replays the loader/fade-in.
//
// We use a reactive map keyed by image URL so that whichever sibling fires
// `@load` first instantly flips every other instance rendering the same URL
// to "loaded" — eliminating the double-fade we get from `SideMediaSplit`
// rendering both the mobile band and the desktop side simultaneously.
import { reactive } from 'vue'

// Reactive { url: true } — a Set isn't deeply reactive, so we use a plain
// object whose keys we add/read via the reactive proxy.
const loadedRegistry = reactive(Object.create(null))
const isLoadedFor = (url) => Boolean(url) && loadedRegistry[url] === true
const markLoaded = (url) => {
  if (url) loadedRegistry[url] = true
}

// Diagnostic counter — also module-scoped so concurrent instances are
// numbered uniquely (#1, #2, …) instead of every instance starting from 1.
let _instanceCounter = 0
const nextInstanceId = () => ++_instanceCounter

const _shortUrl = (u) => {
  if (!u) return '(none)'
  try {
    const parsed = new URL(u)
    return parsed.pathname.split('/').pop() || parsed.host
  } catch {
    return String(u).slice(0, 40)
  }
}
const isLoggingEnabled = () => {
  if (typeof window === 'undefined') return false
  return window.__FORMY_LOG_BLOCK_MEDIA__ !== false
}
const debugLog = (instanceId, event, extra) => {
  if (!isLoggingEnabled()) return
  console.log(`[BlockMediaLayout #${instanceId}] ${event}`, extra ?? '')
}

export { isLoadedFor, markLoaded, _shortUrl }
</script>

<script setup>
/*
  BlockMediaLayout
  Props:
    - image: {
        url: string,
        alt?: string,
        layout?: 'between'|'right-small'|'left-small'|'right-split'|'left-split'|'background',
        focal_point?: { x: number, y: number }, // 0..100
        brightness?: number, // -100..100
        zoom?: number, // 100..300
        overlay?: number // 0..100, black tint opacity
      }
*/

import { coverImageStyle, coverOverlayColor } from '~/lib/forms/branding.js'

const props = defineProps({
  image: { type: Object, required: false },
  // min-height to reserve space before image loads; accepts number (px) or CSS size string
  fallbackHeight: { type: [String, Number], default: '12rem' },
  // classes applied to the <img> element
  imgClass: { type: String, default: 'w-full h-full object-cover transition-opacity duration-300' },
  alt: { type: String, default: '' }
})

const instanceId = nextInstanceId()
const imgEl = ref(null)

// `isLoaded` is derived from the SHARED reactive registry. Whichever sibling
// or earlier mount marks the URL loaded, every subsequent / concurrent
// instance picks it up instantly — no per-instance fade-in.
const isLoaded = computed(() => isLoadedFor(props.image?.url))

debugLog(instanceId, 'setup', {
  url: _shortUrl(props.image?.url),
  cached: isLoaded.value,
  cacheKeys: Object.keys(loadedRegistry).length,
})

const onLoad = () => {
  const url = props.image?.url
  const wasInCache = isLoadedFor(url)
  markLoaded(url)
  debugLog(instanceId, 'img@load', {
    url: _shortUrl(url),
    cachedBeforeLoad: wasInCache,
    naturalWidth: imgEl.value?.naturalWidth,
  })
}

const onError = () => {
  debugLog(instanceId, 'img@error', { url: _shortUrl(props.image?.url) })
}

onMounted(() => {
  // SSR or HTTP-cache hit: the image element may already be complete
  // synchronously, in which case the @load event will not fire.
  const url = props.image?.url
  const complete = !!(imgEl.value && imgEl.value.complete && imgEl.value.naturalWidth > 0)
  if (complete && url) markLoaded(url)
  debugLog(instanceId, 'mounted', {
    url: _shortUrl(url),
    complete,
    isLoadedNow: isLoaded.value,
  })
})

onBeforeUnmount(() => {
  debugLog(instanceId, 'beforeUnmount', { url: _shortUrl(props.image?.url) })
})

const imageStyle = computed(() => coverImageStyle(props.image))

const isZoomed = computed(() => {
  const zoom = Number(props.image?.zoom)
  return Number.isFinite(zoom) && zoom > 100
})

const overlayColor = computed(() => coverOverlayColor(props.image?.overlay))

const wrapperStyle = computed(() => {
  const h = props.fallbackHeight
  if (h === null || h === undefined || h === '') return {}
  const value = typeof h === 'number' ? `${h}px` : h
  return { minHeight: value }
})
</script>



