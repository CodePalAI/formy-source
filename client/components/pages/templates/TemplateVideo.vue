<template>
  <section
    :id="sectionId"
    :class="['template-video', isHero ? 'template-video--hero w-full shrink-0 md:max-w-md lg:max-w-lg' : '']"
    :aria-labelledby="titleId"
    :data-placement="variant"
    data-testid="template-video"
  >
    <header
      v-if="!isHero"
      class="max-w-3xl"
    >
      <h2
        :id="titleId"
        class="text-balance text-xl font-bold tracking-tight text-neutral-900 sm:text-2xl"
      >
        {{ video.title }}
      </h2>
      <p
        :id="descriptionId"
        class="mt-2 text-pretty text-base leading-relaxed text-neutral-600"
      >
        {{ video.description }}
      </p>
      <p class="mt-2 flex flex-wrap items-center gap-x-2 text-sm text-neutral-600">
        <time :datetime="isoLength">{{ spokenLength }}</time>
        <span aria-hidden="true">·</span>
        <span>קריינות וכתוביות בעברית</span>
        <template v-if="youtube">
          <span aria-hidden="true">·</span>
          <a
            :href="youtube.watchUrl"
            target="_blank"
            rel="noopener"
            class="inline-flex min-h-11 items-center gap-1 font-semibold text-brand-700 underline decoration-brand-200 underline-offset-4 t-fast hover:text-brand-800 hover:decoration-brand-500"
            data-testid="template-video-youtube"
          >
            צפייה ביוטיוב<span class="sr-only"> (נפתח בכרטיסייה חדשה)</span>
            <svg
              class="h-4 w-4 shrink-0"
              viewBox="0 0 20 20"
              fill="currentColor"
              aria-hidden="true"
            ><path d="M11 3a1 1 0 1 0 0 2h2.59l-6.3 6.3a1 1 0 1 0 1.42 1.4L15 6.42V9a1 1 0 1 0 2 0V4a1 1 0 0 0-1-1h-5Z" /><path d="M5 5a2 2 0 0 0-2 2v8c0 1.1.9 2 2 2h8a2 2 0 0 0 2-2v-3a1 1 0 1 0-2 0v3H5V7h3a1 1 0 0 0 0-2H5Z" /></svg>
          </a>
        </template>
      </p>
      <p
        class="mt-1 max-w-prose text-sm leading-6 text-neutral-600"
        data-testid="template-video-ai-disclosure"
      >
        {{ aiDisclosure }}
      </p>
    </header>

    <div :class="isHero ? '' : 'mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_15.5rem] lg:items-start'">
      <!--
        The <video> is in the server HTML from the start, so crawlers find the
        file, but nothing of it loads until the visitor presses play: the
        picture above it is the poster, sized by the reserved aspect ratio.
        Captions are burned into the picture, so the track is offered but off.
        On a phone held upright, a tutorial with a 9:16 cut shows that cut:
        its poster, its file and its box, all chosen by one media query.
      -->
      <div
        ref="frame"
        class="template-video__frame relative overflow-hidden bg-ink-950 shadow-pop ring-1 ring-ink-950/5"
        :class="[isHero ? 'rounded-xl' : 'rounded-2xl', portrait ? PORTRAIT_FRAME_CLASSES : '']"
        :style="frameStyle"
      >
        <video
          ref="player"
          class="absolute inset-0 h-full w-full bg-ink-950"
          :width="video.width"
          :height="video.height"
          preload="none"
          playsinline
          :controls="showControls"
          :tabindex="showControls ? undefined : -1"
          :aria-hidden="showControls ? undefined : 'true'"
          :aria-label="`סרטון: ${video.title}`"
          :aria-describedby="isHero ? undefined : descriptionId"
          @loadedmetadata="applyPendingSeek"
          @play="onPlay"
          @playing="onPlaying"
          @timeupdate="syncTime"
          @seeked="syncTime"
          @error="onMediaError"
        >
          <!-- First, so a browser that ignores `media` here (before Chrome
               and Firefox 120) still gives a phone the cut made for it. If
               the file fails, the browser moves on to the next source. -->
          <source
            v-if="portraitVideoUrl"
            :media="PORTRAIT_MEDIA"
            :src="portraitVideoUrl"
            type="video/mp4"
          >
          <source
            :src="videoUrl"
            type="video/mp4"
            @error="onMediaError"
          >
          <!-- Raw path on purpose: captions load from the page origin (lib/templates/template-media.js). -->
          <track
            kind="captions"
            srclang="he"
            label="עברית"
            :src="captionsPath"
          >
        </video>

        <!--
          A link to the file until the page is interactive, so a press before
          the scripts arrive (or without them) still plays the video, in the
          browser's own player, from a ?t= deep link's moment too. Once
          mounted, it is the button that plays the video here.
        -->
        <Transition name="template-video-facade">
          <a
            v-if="!showControls"
            ref="facade"
            :href="enhanced ? undefined : playHref"
            :type="enhanced ? undefined : 'video/mp4'"
            :role="enhanced ? 'button' : undefined"
            :tabindex="enhanced ? 0 : undefined"
            class="template-video__facade group absolute inset-0 block h-full w-full cursor-pointer overflow-hidden text-start"
            :aria-label="playLabel"
            :aria-describedby="isHero ? undefined : descriptionId"
            data-testid="template-video-play"
            @click="press($event, () => start())"
            @keydown="pressKey($event, () => start())"
          >
            <picture>
              <template v-if="portraitPosterUrls">
                <source
                  :media="PORTRAIT_MEDIA"
                  type="image/avif"
                  :srcset="portraitPosterUrls.avif"
                  :width="portrait.width"
                  :height="portrait.height"
                >
                <source
                  :media="PORTRAIT_MEDIA"
                  type="image/webp"
                  :srcset="portraitPosterUrls.webp"
                  :width="portrait.width"
                  :height="portrait.height"
                >
                <source
                  :media="PORTRAIT_MEDIA"
                  type="image/jpeg"
                  :srcset="portraitPosterUrls.jpg"
                  :width="portrait.width"
                  :height="portrait.height"
                >
              </template>
              <source
                type="image/avif"
                :srcset="posterUrls.avif"
              >
              <source
                type="image/webp"
                :srcset="posterUrls.webp"
              >
              <img
                ref="posterImage"
                class="template-video__poster h-full w-full object-cover"
                :src="posterUrls.jpg"
                :alt="video.posterAlt || ''"
                :width="video.width"
                :height="video.height"
                :loading="isHero ? 'eager' : 'lazy'"
                :fetchpriority="isHero ? 'high' : undefined"
                decoding="async"
              >
            </picture>
            <!--
              Compact on a phone: the series thumbnail centres its headline
              vertically, and a full-size chip would touch its lower line.
            -->
            <span
              class="template-video__cue absolute bottom-2.5 start-2.5 inline-flex max-w-[calc(100%-1.25rem)] items-center gap-2 rounded-full bg-white/95 py-1 ps-1 pe-3 text-sm font-semibold text-neutral-900 shadow-lg sm:bottom-4 sm:start-4 sm:max-w-[calc(100%-2rem)] sm:gap-2.5 sm:py-1.5 sm:ps-1.5 sm:pe-4"
              aria-hidden="true"
            >
              <span class="template-video__disc flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-500 text-white sm:h-9 sm:w-9">
                <svg
                  v-if="state === 'loading'"
                  class="h-5 w-5 motion-safe:animate-spin"
                  viewBox="0 0 24 24"
                  fill="none"
                >
                  <circle
                    cx="12"
                    cy="12"
                    r="9"
                    stroke="currentColor"
                    stroke-opacity="0.3"
                    stroke-width="3"
                  />
                  <path
                    d="M21 12a9 9 0 0 0-9-9"
                    stroke="currentColor"
                    stroke-width="3"
                    stroke-linecap="round"
                  />
                </svg>
                <svg
                  v-else-if="state === 'error'"
                  class="h-5 w-5"
                  viewBox="0 0 20 20"
                  fill="currentColor"
                ><path
                  fill-rule="evenodd"
                  d="M15.312 11.424a5.5 5.5 0 0 1-9.201 2.466l-.312-.311h2.433a.75.75 0 0 0 0-1.5H3.989a.75.75 0 0 0-.75.75v4.242a.75.75 0 0 0 1.5 0v-2.43l.31.31a7 7 0 0 0 11.712-3.138.75.75 0 0 0-1.449-.39Zm1.23-3.723a.75.75 0 0 0 .219-.53V2.929a.75.75 0 0 0-1.5 0V5.36l-.31-.31A7 7 0 0 0 3.239 8.188a.75.75 0 1 0 1.448.389A5.5 5.5 0 0 1 13.89 6.11l.311.31h-2.432a.75.75 0 0 0 0 1.5h4.243a.75.75 0 0 0 .53-.219Z"
                  clip-rule="evenodd"
                /></svg>
                <svg
                  v-else
                  class="template-video__play-glyph h-5 w-5"
                  viewBox="0 0 20 20"
                  fill="currentColor"
                ><path d="M6.3 3.62A1.5 1.5 0 0 0 4 4.9v10.2a1.5 1.5 0 0 0 2.3 1.28l8.1-5.1a1.5 1.5 0 0 0 0-2.56l-8.1-5.1Z" /></svg>
              </span>
              <span class="truncate">{{ cueText }}</span>
              <span
                v-if="state === 'idle' && !startsLater"
                class="shrink-0 font-mono text-xs tabular-nums text-neutral-600"
                dir="ltr"
              >{{ lengthClock }}</span>
            </span>
          </a>
        </Transition>
        <p
          class="sr-only"
          role="status"
        >
          {{ statusText }}
        </p>
      </div>

      <div v-if="!isHero">
        <h3
          :id="chaptersHeadingId"
          class="text-sm font-semibold text-neutral-900"
        >
          פרקים בסרטון
        </h3>
        <ol
          class="mt-2 grid gap-1 sm:grid-cols-2 lg:grid-cols-1"
          :aria-labelledby="chaptersHeadingId"
        >
          <li
            v-for="(chapter, index) in chapters"
            :key="chapter.start"
          >
            <a
              :href="enhanced ? undefined : chapterHref(chapter)"
              :type="enhanced ? undefined : 'video/mp4'"
              :role="enhanced ? 'button' : undefined"
              :tabindex="enhanced ? 0 : undefined"
              :class="[
                'template-video__chapter flex min-h-11 w-full cursor-pointer items-center gap-3 rounded-xl px-3 py-2 text-start text-sm t-fast motion-safe:active:scale-[0.98]',
                index === activeIndex ? 'bg-brand-50 text-brand-900' : 'text-neutral-800 hover:bg-neutral-100',
              ]"
              :aria-current="index === activeIndex ? 'true' : undefined"
              data-testid="template-video-chapter"
              @click="press($event, () => playChapter(chapter))"
              @keydown="pressKey($event, () => playChapter(chapter))"
            >
              <span
                :class="['w-9 shrink-0 font-mono text-xs tabular-nums', index === activeIndex ? 'text-brand-700' : 'text-neutral-600']"
                dir="ltr"
              >{{ clockTime(chapter.start) }}</span>
              <span :class="index === activeIndex ? 'font-semibold' : 'font-medium'">{{ chapter.title }}</span>
              <span class="sr-only"> — הפעלה מהפרק הזה</span>
            </a>
          </li>
        </ol>
      </div>
    </div>

    <template v-if="isHero">
      <p
        :id="titleId"
        class="mt-3 text-pretty text-sm font-semibold text-neutral-900"
      >
        {{ video.title }}
      </p>
      <p class="mt-1 flex flex-wrap items-center gap-x-2 text-sm text-neutral-600">
        <time :datetime="isoLength">{{ spokenLength }}</time>
        <span aria-hidden="true">·</span>
        <span>כתוביות בעברית</span>
        <template v-if="youtube">
          <span aria-hidden="true">·</span>
          <a
            :href="youtube.watchUrl"
            target="_blank"
            rel="noopener"
            class="inline-flex min-h-11 items-center gap-1 font-semibold text-brand-700 underline decoration-brand-200 underline-offset-4 t-fast hover:text-brand-800 hover:decoration-brand-500"
            data-testid="template-video-youtube"
          >
            צפייה ביוטיוב<span class="sr-only"> (נפתח בכרטיסייה חדשה)</span>
          </a>
        </template>
      </p>
      <p
        class="mt-1 text-pretty text-sm leading-6 text-neutral-600"
        data-testid="template-video-ai-disclosure"
      >
        {{ aiDisclosure }}
      </p>
      <!-- Wrapped, not scrolled: every chapter stays in view, and a phone's
           page never grows sideways. -->
      <ol
        class="mt-2 flex flex-wrap gap-2"
        aria-label="פרקים בסרטון"
      >
        <li
          v-for="(chapter, index) in chapters"
          :key="chapter.start"
        >
          <a
            :href="enhanced ? undefined : chapterHref(chapter)"
            :type="enhanced ? undefined : 'video/mp4'"
            :role="enhanced ? 'button' : undefined"
            :tabindex="enhanced ? 0 : undefined"
            :class="[
              'inline-flex min-h-11 cursor-pointer items-center gap-2 whitespace-nowrap rounded-full border px-3 text-sm t-fast motion-safe:active:scale-[0.97]',
              index === activeIndex
                ? 'border-brand-300 bg-brand-50 font-semibold text-brand-900'
                : 'border-neutral-200 bg-white font-medium text-neutral-800 hover:border-neutral-300',
            ]"
            :aria-current="index === activeIndex ? 'true' : undefined"
            data-testid="template-video-chapter"
            @click="press($event, () => playChapter(chapter))"
            @keydown="pressKey($event, () => playChapter(chapter))"
          >
            <span
              class="font-mono text-xs tabular-nums text-neutral-600"
              dir="ltr"
            >{{ clockTime(chapter.start) }}</span>
            {{ chapter.title }}
            <span class="sr-only"> — הפעלה מהפרק הזה</span>
          </a>
        </li>
      </ol>
    </template>

    <details
      :class="[
        'template-video__transcript group border border-neutral-200 bg-white',
        isHero ? 'mt-2 rounded-xl' : 'mt-6 rounded-2xl',
      ]"
      data-testid="template-video-transcript"
    >
      <summary
        :class="[
          'flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3',
          isHero ? 'rounded-xl text-sm' : 'rounded-2xl text-base sm:px-5',
        ]"
      >
        <span class="font-semibold text-neutral-900">תמליל הסרטון</span>
        <svg
          class="h-5 w-5 shrink-0 text-neutral-500 t-fast group-open:rotate-180"
          viewBox="0 0 20 20"
          fill="currentColor"
          aria-hidden="true"
        ><path
          fill-rule="evenodd"
          d="M5.23 7.21a.75.75 0 0 1 1.06.02L10 11.17l3.71-3.94a.75.75 0 1 1 1.08 1.04l-4.25 4.5a.75.75 0 0 1-1.08 0l-4.25-4.5a.75.75 0 0 1 .02-1.06Z"
          clip-rule="evenodd"
        /></svg>
      </summary>
      <dl :class="['space-y-4 border-t border-neutral-200 px-4 py-4', isHero ? '' : 'sm:px-5 sm:py-5']">
        <div
          v-for="section in transcript"
          :key="section.start"
        >
          <dt class="flex items-baseline gap-3 text-sm font-semibold text-neutral-900">
            <span
              class="w-9 shrink-0 font-mono text-xs font-normal tabular-nums text-neutral-600"
              dir="ltr"
            >{{ clockTime(section.start) }}</span>
            {{ section.title }}
          </dt>
          <dd class="mt-1 max-w-prose ps-12 text-base leading-relaxed text-neutral-700">
            {{ section.text }}
          </dd>
        </div>
      </dl>
    </details>
  </section>
</template>

<script setup>
import { computed, nextTick, onMounted, ref } from 'vue'
import { clockTime, durationLabel, isoDuration, parseSeekSeconds } from '~/lib/video/media-time.js'
import {
  TEMPLATE_VIDEO_PORTRAIT_MEDIA as PORTRAIT_MEDIA,
  templateCaptionsPath,
  templateMediaConfig,
  templateMediaUrl,
  templatePosterUrls,
} from '~/lib/templates/template-media.js'
import {
  templateVideoChapters,
  templateVideoTranscriptSections,
  templateVideoYoutube,
} from '~/lib/templates/template-video-data.js'
import { videoAiDisclosure } from '~/lib/seo/ai-media.js'

// The tutorial video of a /templates/{slug} page, rendered from the slug's
// data file (client/data/templates/videos/<slug>.json, see
// client/data/templates/README.md). The page mounts it once, where the file's
// `placement` asks: after the form preview (a full section with chapters and
// transcript) or in the hero, in place of the cover image (a compact player).
const props = defineProps({
  video: { type: Object, required: true },
  variant: {
    type: String,
    default: 'section',
    validator: (value) => ['section', 'hero'].includes(value),
  },
})

const route = useRoute()
const mediaConfig = templateMediaConfig(useRuntimeConfig())

const isHero = computed(() => props.variant === 'hero')
// The line that is true of this cut: a screen-only one has no generated scene.
const aiDisclosure = computed(() => videoAiDisclosure(props.video))
const sectionId = 'template-video'
const titleId = 'template-video-title'
const descriptionId = 'template-video-description'
const chaptersHeadingId = 'template-video-chapters'

const videoUrl = computed(() => templateMediaUrl(props.video.media.video, mediaConfig))
const posterUrls = computed(() => templatePosterUrls(props.video.media.poster, mediaConfig))
const captionsPath = computed(() => templateCaptionsPath(props.video.media.captions))
const portrait = computed(() => props.video.portrait || null)
const portraitVideoUrl = computed(() => (portrait.value ? templateMediaUrl(portrait.value.video, mediaConfig) : null))
const portraitPosterUrls = computed(() => (portrait.value ? templatePosterUrls(portrait.value.poster, mediaConfig) : null))
const youtube = computed(() => templateVideoYoutube(props.video.youtubeId))
const chapters = computed(() => templateVideoChapters(props.video))
const transcript = computed(() => templateVideoTranscriptSections(props.video))
const isoLength = computed(() => isoDuration(props.video.duration))
const spokenLength = computed(() => durationLabel(props.video.duration))
// Rounded like the spoken length ("56 שניות" reads 0:56, not 0:55).
const lengthClock = computed(() => clockTime(Math.round(props.video.duration)))

// On a phone held upright, the frame takes the 9:16 cut's shape, as wide as
// the column and never taller than most of the screen. Global utilities (the
// `phone-portrait` variant in css/app.css), not this component's stylesheet:
// that arrives with the component's chunk, after the first paint, and the box
// must be right from the first paint. `!` outranks the inline landscape ratio.
const PORTRAIT_FRAME_CLASSES = 'phone-portrait:mx-auto phone-portrait:w-(--template-video-portrait-width) phone-portrait:aspect-(--template-video-portrait-ratio)!'
const frameStyle = computed(() => {
  const style = { aspectRatio: `${props.video.width} / ${props.video.height}` }
  if (!portrait.value) return style
  const { width, height } = portrait.value
  return {
    ...style,
    '--template-video-portrait-ratio': `${width} / ${height}`,
    '--template-video-portrait-width': `min(100%, calc(80svh * ${width} / ${height}))`,
  }
})

// A key moment in search links here as ?t=<seconds>. The clip is cued there
// and starts when the visitor presses play: nothing ever plays by itself.
const pendingStart = ref(parseSeekSeconds(route.query.t, props.video.duration))
const deepLinked = pendingStart.value !== null

// The server renders the play control and the chapters as links to the file
// (a media fragment carries the moment), which the browser plays itself.
// Mounted, they become buttons that play it here. Only after mounting, so the
// markup hydrates exactly as the server rendered it.
const enhanced = ref(false)
const fileAt = (seconds) => (seconds > 0 ? `${videoUrl.value}#t=${seconds}` : videoUrl.value)
const playHref = computed(() => fileAt(pendingStart.value))
const chapterHref = (chapter) => fileAt(chapter.start)

// A click on a link still opens the file the way a modifier asks (a new tab,
// a download) until the link is a button; any other press plays it here.
function press(event, action) {
  if (!enhanced.value && (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)) return
  event.preventDefault()
  action()
}

// As a button, Enter and Space press it. As a link, the browser turns Enter
// into a click itself, and Space scrolls the page as on any link.
function pressKey(event, action) {
  if (!enhanced.value || (event.key !== 'Enter' && event.key !== ' ')) return
  event.preventDefault()
  if (!event.repeat) action()
}

const player = ref(null)
const facade = ref(null)
const posterImage = ref(null)
const frame = ref(null)
// idle: poster only. loading: pressed, waiting for the first frame.
// playing: the native player is in charge. error: the file did not load.
const state = ref('idle')
const showControls = computed(() => state.value === 'playing')
const currentTime = ref(pendingStart.value)
let queuedSeek = null
let moveFocusToPlayer = false

const activeIndex = computed(() => {
  if (currentTime.value === null) return -1
  let index = -1
  chapters.value.forEach((chapter, position) => {
    if (chapter.start <= currentTime.value + 0.25) index = position
  })
  return index
})

const startsLater = computed(() => state.value === 'idle' && pendingStart.value > 0)
const cueText = computed(() => {
  if (state.value === 'loading') return 'טוען…'
  if (state.value === 'error') return 'הסרטון לא נטען. לנסות שוב'
  return startsLater.value ? `צפייה מ-${clockTime(pendingStart.value)}` : 'צפייה בסרטון'
})
const playLabel = computed(() => {
  if (state.value === 'error') return `הסרטון לא נטען. לנסות שוב: ${props.video.title}`
  const from = startsLater.value ? `, מ-${clockTime(pendingStart.value)}` : ''
  return `צפייה בסרטון: ${props.video.title} (${spokenLength.value}${from})`
})
const statusText = computed(() => {
  if (state.value === 'loading') return 'טוען את הסרטון'
  if (state.value === 'error') return 'לא הצלחנו לטעון את הסרטון'
  return ''
})

const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

function seekTo(seconds) {
  const element = player.value
  if (!element) return
  currentTime.value = seconds
  // Before the metadata loads, currentTime only sets where playback will
  // begin; loadedmetadata applies it again in case the browser ignored it.
  queuedSeek = element.readyState >= 1 ? null : seconds
  element.currentTime = seconds
}

function applyPendingSeek() {
  if (queuedSeek === null || !player.value) return
  if (Math.abs(player.value.currentTime - queuedSeek) > 0.5) player.value.currentTime = queuedSeek
  queuedSeek = null
}

// Starts playback from the poster (or a chapter). Always the direct result
// of a press, so it is never autoplay.
function start(at = null) {
  const element = player.value
  if (!element) return
  const from = at ?? pendingStart.value
  pendingStart.value = null
  if (state.value === 'error') element.load()
  if (from !== null) seekTo(from)
  moveFocusToPlayer = at === null && document.activeElement === facade.value
  state.value = 'loading'
  // Paint the chosen poster frame on the video itself, so nothing flashes
  // black between the facade fading out and the first decoded frame.
  if (posterImage.value?.currentSrc) element.poster = posterImage.value.currentSrc
  element.play().catch((error) => {
    if (error?.name === 'AbortError') return
    if (error?.name === 'NotSupportedError') {
      state.value = 'error'
      return
    }
    // Blocked for another reason: hand over to the native controls.
    state.value = 'playing'
  })
}

function onPlay() {
  if (state.value === 'idle' || state.value === 'error') state.value = 'loading'
}

function onPlaying() {
  const shouldFocus = moveFocusToPlayer
  moveFocusToPlayer = false
  state.value = 'playing'
  if (shouldFocus) nextTick(() => player.value?.focus({ preventScroll: true }))
}

function onMediaError() {
  if (state.value === 'playing' && player.value?.readyState >= 2) return
  state.value = 'error'
}

function syncTime() {
  if (player.value && state.value === 'playing') currentTime.value = player.value.currentTime
}

// The address bar follows the chapter, like a key moment link, without a
// navigation: the router keeps its state and the page does not re-render.
function rememberChapter(seconds) {
  if (typeof window === 'undefined') return
  const url = new URL(window.location.href)
  url.searchParams.set('t', String(Math.floor(seconds)))
  const current = `${url.pathname}${url.search}${url.hash}`
  window.history.replaceState({ ...(window.history.state || {}), current }, '', current)
}

function playChapter(chapter) {
  rememberChapter(chapter.start)
  if (state.value !== 'playing') {
    start(chapter.start)
  }
  else {
    seekTo(chapter.start)
    player.value?.play().catch(() => {})
  }
  frame.value?.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'nearest' })
}

onMounted(() => {
  enhanced.value = true
  if (!deepLinked || window.scrollY > 120) return
  requestAnimationFrame(() => {
    frame.value?.scrollIntoView({ behavior: 'auto', block: 'center' })
  })
})
</script>

<style scoped>
/* The theme variable, never a literal family, so this chunk does not depend on
   nuxt.config.ts opting the self-hosted families out of @nuxt/fonts: a named
   one would otherwise get whole-file faces here that outrank the preloaded
   subset (see seo-font-subset-guard.test.ts). */
.template-video__frame video::cue {
  font-family: var(--font-sans);
  font-size: 1.05em;
  line-height: 1.4;
  background: color-mix(in srgb, var(--color-ink-950) 86%, transparent);
  color: var(--color-ink-50);
}

/* The facade fills a clipped frame, so the page's outline ring would be cut
   off, and an inset shadow on the button itself would sit under the poster:
   draw the ring on a layer above the picture: brand with a white line inside
   it, readable on any poster. */
.template-video__facade,
.template-video__facade::after {
  border-radius: inherit;
}

.template-video__facade::after {
  content: '';
  position: absolute;
  inset: 0;
  pointer-events: none;
}

.template-video__facade:focus-visible {
  outline: none;
}

.template-video__facade:focus-visible::after {
  box-shadow: inset 0 0 0 3px var(--color-focus-ring), inset 0 0 0 5px #fff;
}

.template-video__poster,
.template-video__cue,
.template-video__disc {
  transition: transform 260ms cubic-bezier(0.23, 1, 0.32, 1), background-color 160ms cubic-bezier(0.23, 1, 0.32, 1);
}

.template-video__play-glyph {
  /* The triangle's visual centre sits right of its box centre. */
  transform: translateX(1px);
}

@media (hover: hover) and (pointer: fine) {
  .template-video__facade:hover .template-video__poster {
    transform: scale(1.02);
  }

  .template-video__facade:hover .template-video__cue {
    background-color: #fff;
  }

  .template-video__facade:hover .template-video__disc {
    background-color: var(--color-brand-600);
    transform: scale(1.06);
  }
}

.template-video__facade:active .template-video__cue {
  transform: scale(0.97);
}

.template-video-facade-leave-active {
  transition: opacity 200ms cubic-bezier(0.23, 1, 0.32, 1);
  pointer-events: none;
}

.template-video-facade-leave-to {
  opacity: 0;
}

.template-video__transcript summary::-webkit-details-marker {
  display: none;
}

@media (prefers-reduced-motion: reduce) {
  .template-video__poster,
  .template-video__cue,
  .template-video__disc,
  .template-video-facade-leave-active {
    transition: none;
  }

  .template-video__facade:hover .template-video__poster,
  .template-video__facade:hover .template-video__disc,
  .template-video__facade:active .template-video__cue {
    transform: none;
  }
}

/* Forced colours (Windows contrast themes) drop box shadows, and with them
   the ring above, which left the focused facade with no indicator at all.
   There the ring is an outline, inset so the clipped frame cannot cut it
   off, and on the same layer above the picture: on the facade itself, a
   hovered poster's scale would paint over it. */
@media (forced-colors: active) {
  .template-video__facade:focus-visible::after {
    outline: 3px solid Highlight;
    outline-offset: -3px;
  }
}
</style>
