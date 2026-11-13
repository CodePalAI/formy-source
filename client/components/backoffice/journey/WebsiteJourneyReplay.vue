<template>
  <section
    class="space-y-3 rounded-lg border border-neutral-200 bg-neutral-50 p-3 dark:border-neutral-800 dark:bg-neutral-900"
    :aria-label="t('admin.backoffice.website_journey.replay_title')"
    data-testid="website-journey-replay"
  >
    <p class="text-xs leading-relaxed text-neutral-500">{{ t('admin.backoffice.website_journey.masked_note') }}</p>
    <div
      v-if="segments.length > 1"
      class="flex flex-wrap gap-1"
      role="group"
      :aria-label="t('admin.backoffice.website_journey.segments')"
    >
      <UButton
        v-for="(segment, index) in segments"
        :key="segment.id"
        size="xs"
        color="neutral"
        :variant="segmentId === segment.id ? 'soft' : 'ghost'"
        :aria-pressed="segmentId === segment.id"
        @click="selectSegment(segment.id)"
      >{{ t('admin.backoffice.website_journey.segment', { number: index + 1 }) }}</UButton>
    </div>
    <p
      v-if="segments.length > 1"
      class="text-xs text-amber-700 dark:text-amber-300"
    >{{ t('admin.backoffice.website_journey.segment_gaps') }}</p>

    <div
      v-if="error || playerError"
      role="alert"
      data-testid="website-replay-error"
    >
      <p class="text-sm text-red-800 dark:text-red-200">{{ t(failedSafely ? 'admin.backoffice.website_journey.replay_unsafe' : 'admin.backoffice.website_journey.replay_error') }}</p>
      <UButton
        class="mt-2"
        color="neutral"
        variant="outline"
        size="xs"
        :loading="isFetching || importing"
        @click="retry"
      >{{ t('admin.backoffice.list.retry') }}</UButton>
    </div>
    <p
      v-else-if="isLoading || importing || !ready"
      role="status"
      class="text-xs text-neutral-500"
    >{{ t('admin.backoffice.website_journey.replay_loading') }}</p>

    <div
      ref="viewport"
      class="relative w-full overflow-hidden rounded border border-neutral-200 bg-white dark:border-neutral-700"
      :class="{ hidden: !ready }"
      :style="{ height: `${displayHeight}px` }"
      dir="ltr"
      aria-hidden="true"
      inert
    >
      <div
        ref="host"
        class="absolute start-0 top-0 origin-top-left"
        :style="{ transform: `scale(${scale})`, width: `${recordedWidth}px` }"
      />
    </div>
    <div
      v-if="ready"
      class="space-y-3"
    >
      <div class="flex flex-wrap items-center gap-2">
        <UButton
          size="xs"
          color="primary"
          variant="soft"
          :icon="playing ? 'i-heroicons-pause' : 'i-heroicons-play'"
          data-testid="website-replay-play"
          @click="togglePlayback"
        >{{ t(playing ? 'admin.backoffice.website_journey.pause' : 'admin.backoffice.website_journey.play') }}</UButton>
        <USelect
          :model-value="speed"
          :items="[0.5, 1, 1.5, 2].map((value) => ({ label: `${value}×`, value }))"
          size="xs"
          class="w-20"
          :aria-label="t('admin.backoffice.website_journey.speed')"
          @update:model-value="setSpeed"
        />
        <bdi
          dir="ltr"
          class="ms-auto font-mono text-xs tabular-nums text-neutral-500"
        >{{ duration(position) }} / {{ duration(totalTime) }}</bdi>
      </div>
      <USlider
        :model-value="position"
        :min="0"
        :max="Math.max(totalTime, 1)"
        :step="Math.min(100, Math.max(totalTime, 1))"
        :aria-label="t('admin.backoffice.website_journey.seek')"
        :aria-valuetext="duration(position)"
        @update:model-value="seek"
      />
    </div>
  </section>
</template>

<script setup>
import { useResizeObserver } from '@vueuse/core'
import { useBackofficeWebsiteJourney } from '~/composables/query/useBackoffice.js'
import { journeyDuration, WEBSITE_REPLAY_CSP, WEBSITE_REPLAY_SANDBOX } from '~/lib/backoffice/website-journey.js'

const props = defineProps({
  userId: { type: [String, Number], required: true },
  segments: { type: Array, required: true },
})
const { t, locale } = useI18n()
const segmentId = ref(props.segments[0]?.id)
const { data, error, isLoading, isFetching, refetch } = useBackofficeWebsiteJourney().replay(
  () => props.userId, segmentId,
)
const host = ref(null)
const viewport = ref(null)
const ready = ref(false)
const importing = ref(false)
const playerError = ref(null)
const playing = ref(false)
const speed = ref(1)
const position = ref(0)
const totalTime = ref(0)
const recordedWidth = ref(1024)
const recordedHeight = ref(768)
const viewportWidth = ref(500)
const scale = computed(() => Math.min(viewportWidth.value / recordedWidth.value, 360 / recordedHeight.value, 1))
const displayHeight = computed(() => recordedHeight.value * scale.value)
const failedSafely = computed(() => error.value?.code === 'unsafe_website_replay' || playerError.value?.code === 'unsafe_website_replay')
let player = null
let generation = 0
let timer = null
let buildTimeout = null

useResizeObserver(viewport, ([entry]) => {
  if (entry?.contentRect.width > 0) viewportWidth.value = entry.contentRect.width
})

function destroy() {
  generation++
  clearInterval(timer)
  clearTimeout(buildTimeout)
  timer = null
  buildTimeout = null
  player?.destroy()
  player = null
  ready.value = false
  playing.value = false
  position.value = 0
  importing.value = false
  host.value?.replaceChildren()
}

function loadPlayer(recording) {
  destroy()
  playerError.value = null
  if (!recording || !host.value) return
  const expected = generation
  importing.value = true
  function unavailable() {
    if (expected !== generation) return
    playerError.value = Object.assign(new Error('Incomplete replay rendering'), { code: 'unsafe_website_replay' })
    ready.value = false
    queueMicrotask(() => {
      if (expected === generation) destroy()
    })
  }
  // This entire component, and then rrweb, are loaded only after Watch.
  import('@rrweb/replay').then(({ Replayer }) => {
    if (expected !== generation || !host.value) return
    buildTimeout = setTimeout(unavailable, 5000)
    player = new Replayer(recording.events, {
      root: host.value,
      speed: speed.value,
      triggerFocus: false,
      UNSAFE_replayCanvas: false,
      mouseTail: false,
      useVirtualDom: false,
      showWarning: true,
      showDebug: false,
      logger: { warn: unavailable },
      skipInactive: false,
      loadTimeout: 0,
      insertStyleRules: [
        'html { color: #25252f; background: white; font: 14px sans-serif; }',
        'body { padding: 16px; margin: 0; }',
        'input,button,select,textarea,a,form { pointer-events: none !important; }',
        '* { animation: none !important; transition: none !important; }',
      ],
    })
    // rrweb 2.1.4 creates this exact script-free sandbox before rebuilding.
    // Refuse playback if an upgrade changes that invariant.
    if (player.iframe?.getAttribute('sandbox') !== WEBSITE_REPLAY_SANDBOX) {
      throw Object.assign(new Error('Unsafe replay sandbox'), { code: 'unsafe_website_replay' })
    }
    player.iframe.setAttribute('title', t('admin.backoffice.website_journey.replay_title'))
    player.iframe.setAttribute('tabindex', '-1')
    player.iframe.setAttribute('referrerpolicy', 'no-referrer')
    player.disableInteract()
    const metadata = recording.events.find((event) => event.type === 4)?.data
    recordedWidth.value = Math.max(1, metadata?.width || 1024)
    recordedHeight.value = Math.max(1, metadata?.height || 768)
    totalTime.value = player.getMetaData().totalTime
    player.on('resize', ({ width, height }) => {
      recordedWidth.value = Math.max(1, width)
      recordedHeight.value = Math.max(1, height)
    })
    player.on('finish', () => {
      playing.value = false
      position.value = totalTime.value
      clearInterval(timer)
      timer = null
    })
    player.on('fullsnapshot-rebuilded', () => {
      clearTimeout(buildTimeout)
      buildTimeout = null
      if (playerError.value) return
      const policy = player?.iframe.contentDocument?.querySelector('meta[http-equiv="content-security-policy" i]')
      if (policy?.getAttribute('content') !== WEBSITE_REPLAY_CSP) {
        destroy()
        playerError.value = Object.assign(new Error('Missing replay resource policy'), { code: 'unsafe_website_replay' })
        return
      }
      ready.value = true
    })
    player.pause(0)
  }).catch((reason) => {
    if (expected !== generation) return
    destroy()
    playerError.value = reason
  }).finally(() => {
    if (expected === generation) importing.value = false
  })
}

watch(data, (recording) => loadPlayer(recording), { flush: 'post' })
watch(error, (reason) => {
  if (reason) destroy()
}, { flush: 'sync' })
watch(() => props.userId, () => {
  destroy()
  segmentId.value = props.segments[0]?.id
}, { flush: 'sync' })
onMounted(() => {
  if (data.value) loadPlayer(data.value)
})
onBeforeUnmount(destroy)

function selectSegment(id) {
  if (segmentId.value === id) return
  destroy()
  playerError.value = null
  segmentId.value = id
}
function retry() {
  destroy()
  playerError.value = null
  const requestedUser = props.userId
  const requestedSegment = segmentId.value
  return refetch().then((result) => {
    if (!result.error && props.userId === requestedUser && segmentId.value === requestedSegment) loadPlayer(result.data)
  })
}
function togglePlayback() {
  if (!player) return
  if (playing.value) {
    player.pause()
    position.value = player.getCurrentTime()
    clearInterval(timer)
    timer = null
  } else {
    if (position.value >= totalTime.value) position.value = 0
    player.play(position.value)
    timer = setInterval(() => {
      if (player) position.value = Math.min(totalTime.value, Math.max(0, player.getCurrentTime()))
    }, 250)
  }
  playing.value = !playing.value
}
function seek(value) {
  if (!player) return
  const offset = Array.isArray(value) ? value[0] : value
  position.value = Math.max(0, Math.min(totalTime.value, offset))
  player.pause(position.value)
  playing.value = false
  clearInterval(timer)
  timer = null
}
function setSpeed(value) {
  speed.value = value
  player?.setConfig({ speed: value })
}
function duration(value) {
  return journeyDuration(Math.round(value), locale.value)
}
</script>

<style scoped>
:deep(.replayer-wrapper) {
  position: relative;
}
:deep(.replayer-wrapper iframe) {
  border: 0;
  pointer-events: none;
}
:deep(.replayer-mouse) {
  position: absolute;
  z-index: 1;
  width: 10px;
  height: 10px;
  border: 2px solid #fff;
  border-radius: 50%;
  background: #2563eb;
  pointer-events: none;
}
</style>
