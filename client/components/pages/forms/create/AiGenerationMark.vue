<template>
  <div
    ref="rootEl"
    class="ai-mark"
    :class="{ 'is-complete': completed, 'is-3d': glState === 'ready' }"
    :data-gl="glState"
    aria-hidden="true"
  >
    <span class="ai-mark__rings" />
    <span class="ai-mark__halo" />

    <!--
      The 2D mark: the first thing on screen, the whole mark when WebGL is not
      available, and what returns if the GPU drops the context. A conic sweep
      turns behind a mask cut to the asterisk, so its arms light in turn.
    -->
    <div class="ai-mark__flat">
      <svg class="ai-mark__glyph" viewBox="-8 -4 136 136" focusable="false">
        <path :d="MARK_PATH" />
      </svg>
      <span class="ai-mark__lit">
        <span class="ai-mark__sweep" />
      </span>
    </div>

    <canvas
      v-if="glState !== 'off'"
      ref="canvasEl"
      class="ai-mark__canvas"
    />

    <span class="ai-mark__core">
      <span class="ai-mark__seal">
        <UIcon name="i-heroicons-check-20-solid" class="size-4" />
      </span>
    </span>
  </div>
</template>

<script setup>
import { MARK_PATH } from '~/lib/ai-generation/mark-path.js'

const props = defineProps({
  activeIndex: { type: Number, default: 0 },
  stepCount: { type: Number, default: 0 },
  // The rail's own figure: an estimate that never arrives on its own.
  progress: { type: Number, default: 0 },
  completed: { type: Boolean, default: false },
})

const rootEl = ref(null)
const canvasEl = ref(null)
// 'loading' while the 2D mark covers the wait for three.js, 'ready' once the
// scene has drawn its first frame, 'off' when there is no WebGL to draw with.
const glState = ref('loading')

let scene = null
let resizeObserver = null
let motionQuery = null
let bootTimer = null
let unmounted = false

function webglUnavailable() {
  if (typeof window === 'undefined' || typeof window.WebGLRenderingContext === 'undefined') return true
  // Someone who has asked the browser to save data is not asking for a 3D
  // library on top of the request they are already waiting for.
  return navigator.connection?.saveData === true
}

function snapshot() {
  return {
    activeIndex: props.activeIndex,
    stepCount: props.stepCount,
    progress: props.progress,
    completed: props.completed,
  }
}

function fallBack() {
  teardown()
  glState.value = 'off'
}

function onMotionPreference(event) {
  scene?.setReducedMotion(event.matches)
}

function boot() {
  if (unmounted || !canvasEl.value) return
  import('~/lib/ai-generation/mark-scene.js')
    .then(({ createMarkScene }) => {
      if (unmounted || !canvasEl.value) return
      motionQuery = window.matchMedia?.('(prefers-reduced-motion: reduce)') || null
      scene = createMarkScene(canvasEl.value, {
        reducedMotion: Boolean(motionQuery?.matches),
        onFirstFrame: () => {
          if (!unmounted) glState.value = 'ready'
        },
        onLost: fallBack,
      })
      if (!scene) {
        fallBack()
        return
      }
      motionQuery?.addEventListener?.('change', onMotionPreference)
      scene.update(snapshot())
      const { width, height } = canvasEl.value.getBoundingClientRect()
      scene.resize(width, height)
      if (typeof ResizeObserver === 'function') {
        resizeObserver = new ResizeObserver(([entry]) => {
          const box = entry.contentRect
          scene?.resize(box.width, box.height)
        })
        resizeObserver.observe(canvasEl.value)
      }
      scene.start()
    })
    .catch(fallBack)
}

function teardown() {
  if (bootTimer !== null) {
    clearTimeout(bootTimer)
    bootTimer = null
  }
  resizeObserver?.disconnect()
  resizeObserver = null
  motionQuery?.removeEventListener?.('change', onMotionPreference)
  motionQuery = null
  scene?.dispose()
  scene = null
}

watch(
  () => [props.activeIndex, props.stepCount, props.progress, props.completed],
  () => scene?.update(snapshot()),
)

onMounted(() => {
  if (webglUnavailable()) {
    glState.value = 'off'
    return
  }
  // After the overlay's own entrance has painted: the 2D mark is the first
  // frame, and the library is fetched behind it rather than in front of it.
  bootTimer = setTimeout(() => {
    bootTimer = null
    boot()
  }, 160)
})

onBeforeUnmount(() => {
  unmounted = true
  teardown()
})
</script>

<style scoped>
/*
  The visual stage of the wait. Square, sized by the overlay's layout, and
  holding three layers that share one centre: depth rings in the field, the
  2D mark, and the canvas the 3D mark draws into.
*/
.ai-mark {
    --ai-mark-mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='-8 -4 136 136'%3E%3Cpath fill='%23ffffff' d='M60 0 C68 0 75 6 76 14 L78 42 L100 26 C107 21 117 23 121 30 C125 38 123 47 116 51 L94 64 L116 77 C123 82 125 91 121 98 C117 105 107 107 100 102 L78 86 L76 114 C75 122 68 128 60 128 C52 128 45 122 44 114 L42 86 L20 102 C13 107 3 105 -1 98 C-5 91 -3 82 4 77 L26 64 L4 51 C-3 47 -5 38 -1 30 C3 23 13 21 20 26 L42 42 L44 14 C45 6 52 0 60 0 Z'/%3E%3C/svg%3E");

    position: relative;
    display: grid;
    place-items: center;
    inline-size: 100%;
    aspect-ratio: 1;
    isolation: isolate;
}

/*
  Depth without a watermark: hairline rings radiating from the mark and
  fading out before they reach the type, so the object sits in a space
  rather than on a flat gradient. Static — the motion belongs to the mark.
*/
.ai-mark__rings {
    position: absolute;
    inset: -42%;
    z-index: -2;
    border-radius: 50%;
    background: repeating-radial-gradient(
        circle at 50% 50%,
        transparent 0,
        transparent calc(7.5% - 1px),
        rgb(255 255 255 / 0.07) calc(7.5% - 1px),
        rgb(255 255 255 / 0.07) 7.5%
    );
    mask-image: radial-gradient(circle at 50% 50%, transparent 14%, #ffffff 26%, rgb(255 255 255 / 0.5) 46%, transparent 68%);
    -webkit-mask-image: radial-gradient(circle at 50% 50%, transparent 14%, #ffffff 26%, rgb(255 255 255 / 0.5) 46%, transparent 68%);
    pointer-events: none;
}

.ai-mark__halo {
    position: absolute;
    inset: 4%;
    z-index: -1;
    border-radius: 50%;
    background: radial-gradient(
        circle,
        color-mix(in srgb, var(--ai-accent) 34%, transparent) 0%,
        color-mix(in srgb, var(--ai-accent) 10%, transparent) 42%,
        transparent 68%
    );
    filter: blur(14px);
    animation: ai-mark-halo 4.8s var(--ease-in-out, ease-in-out) infinite;
    will-change: transform, opacity;
}

.ai-mark__flat,
.ai-mark__core {
    position: absolute;
    inset: 27%;
}

.ai-mark__flat {
    transition:
        opacity 520ms var(--ease-out, ease-out),
        transform 720ms var(--ease-out, ease-out);
}

.ai-mark__glyph {
    display: block;
    inline-size: 100%;
    block-size: 100%;
    fill: rgb(255 255 255 / 0.3);
    transition: fill 420ms var(--ease-out, ease-out);
}

.ai-mark__lit {
    position: absolute;
    inset: 0;
    mask-image: var(--ai-mark-mask);
    -webkit-mask-image: var(--ai-mark-mask);
    mask-size: 100% 100%;
    -webkit-mask-size: 100% 100%;
    mask-repeat: no-repeat;
    -webkit-mask-repeat: no-repeat;
    transition: opacity 320ms var(--ease-out, ease-out);
}

.ai-mark__sweep {
    position: absolute;
    inset: -30%;
    background: conic-gradient(
        from 0turn,
        transparent 0turn,
        transparent 0.4turn,
        color-mix(in srgb, var(--ai-accent) 70%, transparent) 0.58turn,
        var(--ai-accent-bright) 0.7turn,
        #ffffff 0.76turn,
        var(--ai-accent-bright) 0.82turn,
        transparent 0.98turn,
        transparent 1turn
    );
    animation: ai-mark-sweep 3.2s linear infinite;
    will-change: transform;
}

.is-complete .ai-mark__glyph {
    fill: #ffffff;
}

.is-complete .ai-mark__lit {
    opacity: 0;
}

/*
  The canvas is laid over the whole stage and only revealed once the scene
  has drawn a frame; the 2D mark recedes into it at the same moment, so the
  hand-off reads as the mark gaining depth rather than being swapped.
*/
.ai-mark__canvas {
    position: absolute;
    inset: 0;
    inline-size: 100%;
    block-size: 100%;
    opacity: 0;
    transition: opacity 640ms var(--ease-out, ease-out);
}

.is-3d .ai-mark__canvas {
    opacity: 1;
}

.is-3d .ai-mark__flat {
    opacity: 0;
    transform: scale(0.92);
}

.is-3d .ai-mark__halo {
    inset: -2%;
}

.ai-mark__core {
    pointer-events: none;
}

/*
  The one authored moment in minutes of ambience: it arrives once, exactly
  when the result does, and settles rather than springs.
*/
.ai-mark__seal {
    position: absolute;
    inset-block-end: -6%;
    inset-inline-end: -10%;
    display: grid;
    place-items: center;
    inline-size: 2rem;
    block-size: 2rem;
    border-radius: 50%;
    background: var(--ai-accent);
    color: var(--ai-on-accent);
    box-shadow:
        0 0 0 3px color-mix(in srgb, var(--ai-deep) 80%, transparent),
        0 6px 18px -4px color-mix(in srgb, var(--ai-deep) 80%, transparent);
    opacity: 0;
    transform: scale(0.6);
}

.is-complete .ai-mark__seal {
    opacity: 1;
    transform: none;
    animation: ai-mark-seal 520ms cubic-bezier(0.16, 1, 0.3, 1) both;
}

/* The 3D scene says it itself: every card checked, the orbit gone emerald. */
.is-3d .ai-mark__seal {
    display: none;
}

@keyframes ai-mark-sweep {
    to {
        transform: rotate(1turn);
    }
}

@keyframes ai-mark-halo {
    0%,
    100% {
        transform: scale(1);
        opacity: 0.74;
    }

    50% {
        transform: scale(1.08);
        opacity: 1;
    }
}

@keyframes ai-mark-seal {
    from {
        opacity: 0;
        transform: scale(0.6);
    }

    to {
        opacity: 1;
        transform: none;
    }
}

@media (prefers-reduced-motion: reduce) {
    .ai-mark__halo,
    .ai-mark__sweep {
        animation: none;
        transform: none;
    }

    .ai-mark__flat,
    .ai-mark__canvas {
        transition: none;
    }

    /*
      The seal loses its landing, not its meaning: still absent for the whole
      wait and present only once the result is in.
    */
    .ai-mark__seal {
        animation: none;
        transition: none;
        transform: none;
    }

    .is-complete .ai-mark__seal {
        opacity: 1;
    }

    /* Without the sweep the 2D mark is shown as a full-strength static logo. */
    .ai-mark__glyph {
        fill: rgb(255 255 255 / 0.92);
    }

    .ai-mark__lit {
        opacity: 0;
    }
}

@media (prefers-contrast: more) {
    .ai-mark__rings,
    .ai-mark__halo {
        display: none;
    }
}
</style>
