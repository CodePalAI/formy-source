<template>
  <div
    dir="ltr"
    :class="ui.container({ class: props.ui?.slots?.container })"
  >
    <button
      type="button"
      :class="ui.button({ class: props.ui?.slots?.button })"
      :aria-label="isPlaying ? $t('audio_player.pause') : $t('audio_player.play')"
      @click="togglePlay"
    >
      <Icon
        :name="isPlaying ? 'i-heroicons-pause' : 'i-heroicons-play'"
        :class="ui.icon({ class: props.ui?.slots?.icon })"
      />
    </button>

    <span :class="ui.time({ class: props.ui?.slots?.time })">
      {{ formatTime(currentTime) }}
    </span>

    <input
      type="range"
      :class="ui.progress({ class: props.ui?.slots?.progress })"
      min="0"
      max="100"
      step="0.1"
      :value="progressPercent"
      :style="{ '--progress': `${progressPercent}%` }"
      :disabled="!duration"
      :aria-label="$t('audio_player.seek')"
      :aria-valuetext="$t('audio_player.position', { current: formatTime(currentTime), total: formatTime(duration) })"
      @input="seek"
    >

    <span :class="[ui.time({ class: props.ui?.slots?.time }), 'text-right']">
      {{ formatTime(duration) }}
    </span>

    <button
      type="button"
      :class="ui.button({ class: props.ui?.slots?.button })"
      :aria-label="isMuted ? $t('audio_player.unmute') : $t('audio_player.mute')"
      @click="toggleMute"
    >
      <Icon
        :name="isMuted ? 'i-heroicons-speaker-x-mark' : 'i-heroicons-speaker-wave'"
        :class="ui.icon({ class: props.ui?.slots?.icon })"
      />
    </button>

    <audio
      ref="audioRef"
      :src="src"
      class="hidden"
      preload="metadata"
      @timeupdate="onTimeUpdate"
      @loadedmetadata="onLoadedMetadata"
      @durationchange="onLoadedMetadata"
      @volumechange="onVolumeChange"
      @ended="onEnded"
      @play="isPlaying = true"
      @pause="isPlaying = false"
    />
  </div>
</template>

<script setup>
import { tv } from 'tailwind-variants'
import { nativeAudioPlayerTheme } from '~/lib/forms/themes/native-audio-player.theme.js'

/**
 * The transport row is pinned LTR (`dir="ltr"` on the root) even inside
 * Hebrew RTL forms.
 *
 * A seek bar maps a *physical* axis (elapsed → remaining) rather than a
 * reading order, so mirroring it would put "0:00" on the right and grow the
 * progress fill leftwards — the opposite of every player an Israeli
 * respondent already knows (native `<audio controls>`, YouTube, Spotify and
 * Apple Podcasts all keep the transport LTR in Hebrew UI). The numeric
 * timestamps are pinned for the same reason: `1:05` must not flip to `05:1`.
 *
 * Everything that *is* language — the aria labels — stays Hebrew, and the
 * block's own width still follows the form layout. Alignment is deliberately
 * not offered for `nf-audio`: the transport row is `w-full`, so `text-align`
 * could not move it anyway (see BlockOptions).
 */

const props = defineProps({
  src: { type: String, required: true },
  theme: { type: String, default: null },
  size: { type: String, default: null },
  borderRadius: { type: String, default: null },
  ui: { type: Object, default: () => ({}) },
})

const injectedTheme = inject('formTheme', null)
const injectedSize = inject('formSize', null)
const injectedBorderRadius = inject('formBorderRadius', null)

const resolvedTheme = computed(() => props.theme || injectedTheme?.value || 'default')
const resolvedSize = computed(() => props.size || injectedSize?.value || 'md')
const resolvedBorderRadius = computed(() => props.borderRadius || injectedBorderRadius?.value || 'small')

const ui = computed(() => tv(nativeAudioPlayerTheme, { twMerge: true })({
  theme: resolvedTheme.value,
  size: resolvedSize.value,
  borderRadius: resolvedBorderRadius.value,
}))

const audioRef = ref(null)
const isPlaying = ref(false)
const isMuted = ref(false)
const currentTime = ref(0)
const duration = ref(0)

const progressPercent = computed(() => {
  if (!duration.value) return 0
  return (currentTime.value / duration.value) * 100
})

function formatTime(seconds) {
  if (!seconds || Number.isNaN(seconds) || !Number.isFinite(seconds)) return '0:00'
  const minutes = Math.floor(seconds / 60)
  const secs = Math.floor(seconds % 60)
  return `${minutes}:${String(secs).padStart(2, '0')}`
}

function togglePlay() {
  const audio = audioRef.value
  if (!audio) return

  if (audio.paused) {
    audio.play().catch(() => {})
  } else {
    audio.pause()
  }
}

function toggleMute() {
  const audio = audioRef.value
  if (!audio) return

  audio.muted = !audio.muted
  isMuted.value = audio.muted
}

function seek(event) {
  const audio = audioRef.value
  if (!audio || !duration.value) return

  const percent = Number(event.target.value) / 100
  audio.currentTime = percent * duration.value
  // `timeupdate` only fires on the next frame, so mirror the seek locally to
  // keep the thumb from snapping back under the pointer while scrubbing.
  currentTime.value = audio.currentTime
}

function onTimeUpdate() {
  currentTime.value = audioRef.value?.currentTime || 0
}

function onLoadedMetadata() {
  const value = audioRef.value?.duration
  duration.value = Number.isFinite(value) ? value : 0
}

function onVolumeChange() {
  isMuted.value = !!audioRef.value?.muted
}

function onEnded() {
  isPlaying.value = false
  currentTime.value = 0
}

function syncFromElement() {
  const audio = audioRef.value
  if (!audio) return

  onLoadedMetadata()
  currentTime.value = audio.currentTime || 0
  isMuted.value = !!audio.muted
  isPlaying.value = !audio.paused
}

// The <audio> element is server-rendered and starts fetching immediately, so
// `loadedmetadata` can fire before hydration attaches the listeners above. Seed
// the state from the element on mount, otherwise the duration stays 0:00 and
// the seek bar is permanently disabled.
onMounted(syncFromElement)

watch(() => props.src, () => {
  if (audioRef.value) {
    audioRef.value.muted = false
  }

  isPlaying.value = false
  isMuted.value = false
  currentTime.value = 0
  duration.value = 0
})
</script>

<style scoped>
.native-audio-player__progress {
  -webkit-appearance: none;
  appearance: none;
  background: transparent;
  /* Elapsed portion, driven by the inline --progress custom property. The
     container is pinned LTR, so `to right` is always "elapsed -> remaining". */
  --native-audio-player-track: linear-gradient(
    to right,
    var(--color-form, currentColor) 0 var(--progress, 0%),
    rgb(163 163 163 / 0.45) var(--progress, 0%) 100%
  );
}

.native-audio-player__progress:disabled {
  cursor: default;
  --native-audio-player-track: rgb(163 163 163 / 0.45);
}

.native-audio-player__progress::-webkit-slider-runnable-track {
  height: var(--nap-track, 4px);
  border-radius: 9999px;
  background: var(--native-audio-player-track);
}

.native-audio-player__progress::-webkit-slider-thumb {
  -webkit-appearance: none;
  appearance: none;
  width: var(--nap-thumb, 12px);
  height: var(--nap-thumb, 12px);
  /* Re-centre the thumb on the track: WebKit aligns it to the track's top. */
  margin-top: calc((var(--nap-track, 4px) - var(--nap-thumb, 12px)) / 2);
  border-radius: 9999px;
  background: var(--color-form, currentColor);
}

.native-audio-player__progress::-moz-range-track {
  height: var(--nap-track, 4px);
  border-radius: 9999px;
  background: var(--native-audio-player-track);
}

.native-audio-player__progress::-moz-range-thumb {
  width: var(--nap-thumb, 12px);
  height: var(--nap-thumb, 12px);
  border: 0;
  border-radius: 9999px;
  background: var(--color-form, currentColor);
}

@media (prefers-reduced-motion: no-preference) {
  .native-audio-player__progress::-webkit-slider-thumb {
    transition: transform 0.1s ease;
  }

  .native-audio-player__progress:active::-webkit-slider-thumb {
    transform: scale(1.15);
  }
}
</style>
