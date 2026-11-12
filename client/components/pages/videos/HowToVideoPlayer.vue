<template>
  <div class="how-to-player overflow-hidden rounded-2xl border border-ink-100 bg-ink-950 shadow-pop">
    <!--
      Narrated clip with the Hebrew captions burned into the picture, so the
      captions track is offered but not on by default (it would draw every
      line twice). No autoplay, native controls, and nothing loads beyond the
      poster and metadata until the visitor presses play.
    -->
    <video
      ref="player"
      class="block aspect-video w-full bg-ink-950"
      :poster="publicAssetUrl(video.poster)"
      width="1280"
      height="720"
      controls
      playsinline
      preload="metadata"
      crossorigin="anonymous"
      :aria-label="`סרטון הדרכה: ${video.title}`"
      :aria-describedby="describedBy || undefined"
      @loadedmetadata="applyPendingSeek"
      @play="emit('play')"
    >
      <source :src="publicAssetUrl(video.video)" type="video/mp4">
      <!-- Raw path on purpose: captions load from the page origin (see HOW_TO_CAPTIONS_DIR). -->
      <track
        kind="captions"
        srclang="he"
        label="עברית"
        :src="video.captions"
      >
      <p class="p-4 text-white">
        הדפדפן הזה לא מציג וידאו.
        <a :href="publicAssetUrl(video.video)" class="underline">להורדת הסרטון</a>
      </p>
    </video>
  </div>
</template>

<script setup>
import { onMounted, ref } from 'vue'

const props = defineProps({
  video: { type: Object, required: true },
  describedBy: { type: String, default: '' },
  // Start position in seconds (a chapter link such as ?t=12). The clip is
  // cued there but not started: playback is always the visitor's choice.
  startAt: { type: Number, default: null },
})

// Media events do not bubble, so a host that measures playback listens here.
const emit = defineEmits(['play'])

const publicAssetUrl = usePublicAssetUrl()
const player = ref(null)
let pendingSeek = null

function applyPendingSeek() {
  if (pendingSeek === null || !player.value) return
  player.value.currentTime = pendingSeek
  pendingSeek = null
}

// Jumps to a chapter. Called from a button press, so starting playback here
// is a direct response to the visitor, not autoplay.
function seek(seconds, { play = true } = {}) {
  const element = player.value
  if (!element) return
  if (element.readyState >= 1) element.currentTime = seconds
  else pendingSeek = seconds
  if (play) element.play().catch(() => {})
  element.focus({ preventScroll: true })
  element.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'nearest' })
}

onMounted(() => {
  if (Number.isFinite(props.startAt) && props.startAt > 0) {
    pendingSeek = Math.min(props.startAt, props.video.duration)
    applyPendingSeek()
  }
})

defineExpose({ seek })
</script>

<style scoped>
/* The theme variable, never a literal family. A family named here is one
   @nuxt/fonts resolves for this chunk unless nuxt.config.ts opts it out: it
   then adds whole-file faces that outrank the preloaded subset. `Rubik` here
   did that to every page that loads this chunk (mobile CLS 0.27 on template
   pages) until the opt-out; the variable keeps this rule off that path. */
.how-to-player video::cue {
  font-family: var(--font-sans);
  font-size: 1.05em;
  line-height: 1.4;
  background: color-mix(in srgb, var(--color-ink-950) 86%, transparent);
  color: var(--color-ink-50);
}
</style>
