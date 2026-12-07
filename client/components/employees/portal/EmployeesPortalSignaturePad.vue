<template>
  <div
    :id="id"
    class="sig"
    role="group"
    tabindex="-1"
    :aria-labelledby="labelId"
    :aria-describedby="describedBy"
  >
    <div class="sig__head">
      <p
        :id="labelId"
        class="sig__label"
      >
        {{ t('employees.portal.signature.label') }}
      </p>
      <div class="sig__modes">
        <button
          type="button"
          class="sig__mode t-fast"
          :aria-pressed="mode === 'draw' ? 'true' : 'false'"
          :disabled="disabled"
          @click="setMode('draw')"
        >
          {{ t('employees.portal.signature.draw') }}
        </button>
        <button
          type="button"
          class="sig__mode t-fast"
          :aria-pressed="mode === 'type' ? 'true' : 'false'"
          :disabled="disabled"
          @click="setMode('type')"
        >
          {{ t('employees.portal.signature.type') }}
        </button>
      </div>
    </div>
    <p
      :id="hintId"
      class="sig__hint"
    >
      {{ mode === 'draw' ? t('employees.portal.signature.draw_hint') : t('employees.portal.signature.type_hint') }}
    </p>

    <div
      v-if="mode === 'draw'"
      ref="padBox"
      class="sig__pad"
      :data-invalid="error ? 'true' : null"
      :data-empty="modelValue ? null : 'true'"
    >
      <VueSignaturePad
        ref="pad"
        width="100%"
        height="100%"
        :options="padOptions"
      />
      <span
        class="sig__baseline"
        aria-hidden="true"
      />
      <span
        class="sr-only"
        aria-live="polite"
      >{{ modelValue ? t('employees.portal.signature.signed') : '' }}</span>
    </div>

    <div v-else>
      <label
        :for="typedId"
        class="sr-only"
      >{{ t('employees.portal.signature.type_label') }}</label>
      <input
        :id="typedId"
        v-model="typed"
        type="text"
        :dir="fieldDir(typed)"
        class="sig__typed"
        autocomplete="name"
        :placeholder="t('employees.portal.signature.type_placeholder')"
        :disabled="disabled"
        :aria-describedby="describedBy"
        :aria-invalid="error ? 'true' : null"
      >
    </div>

    <div class="sig__actions">
      <button
        type="button"
        class="sig__clear t-fast"
        :disabled="disabled || !modelValue"
        @click="clear"
      >
        <UIcon
          name="i-heroicons-arrow-path-16-solid"
          class="size-4"
          aria-hidden="true"
        />
        {{ t('employees.portal.signature.clear') }}
      </button>
    </div>

    <p
      v-if="error"
      :id="errorId"
      class="sig__error"
    >
      <UIcon
        name="i-heroicons-exclamation-circle-16-solid"
        class="mt-0.5 size-4 shrink-0"
        aria-hidden="true"
      />
      {{ error }}
    </p>
  </div>
</template>

<script setup>
/**
 * A signature: drawn with a finger in a pad (vue-signature-pad, loaded only
 * when a step asks for a signature; pointer events, devicePixelRatio aware),
 * or, for anyone who cannot draw one, typed as a name and set as an image.
 * Either way the step gets a PNG data URL, kept under the API's 300KB cap.
 */
import { computed, defineAsyncComponent, nextTick, onBeforeUnmount, ref, useId, watch } from 'vue'
import { fieldDir } from '~/lib/bidi.js'

const VueSignaturePad = defineAsyncComponent(() => import('vue-signature-pad').then(module => module.VueSignaturePad))

const props = defineProps({
  modelValue: { type: String, default: null },
  error: { type: String, default: null },
  disabled: { type: Boolean, default: false },
  id: { type: String, default: null },
})

const emit = defineEmits(['update:modelValue'])
const { t } = useI18n()

const uid = useId()
const labelId = `${uid}-label`
const hintId = `${uid}-hint`
const errorId = `${uid}-error`
const typedId = `${uid}-typed`

const MAX_DATA_URL = 380_000

const mode = ref('draw')
const typed = ref('')
const pad = ref(null)
const padBox = ref(null)

const describedBy = computed(() => [hintId, props.error ? errorId : null].filter(Boolean).join(' '))

const padOptions = {
  penColor: '#15151c',
  minWidth: 1,
  maxWidth: 2.8,
  onEnd: () => capture(),
}

function downscale(canvas) {
  const width = canvas.offsetWidth || canvas.width
  const height = canvas.offsetHeight || canvas.height
  const copy = document.createElement('canvas')
  copy.width = width
  copy.height = height
  copy.getContext('2d').drawImage(canvas, 0, 0, width, height)
  const url = copy.toDataURL('image/png')
  copy.width = 0
  copy.height = 0
  return url
}

function capture() {
  const instance = pad.value
  if (!instance) return
  const { isEmpty, data } = instance.saveSignature('image/png')
  if (isEmpty) {
    emit('update:modelValue', null)
    return
  }
  let url = data
  if (url.length > MAX_DATA_URL) {
    const canvas = padBox.value?.querySelector('canvas')
    if (canvas) url = downscale(canvas)
  }
  emit('update:modelValue', url)
}

function typedToPng(name) {
  const width = 640
  const height = 200
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')
  let size = 72
  const font = px => `500 ${px}px Rubik, "Rubik Fallback", Heebo, Arial, sans-serif`
  context.font = font(size)
  while (size > 24 && context.measureText(name).width > width - 48) {
    size -= 4
    context.font = font(size)
  }
  context.direction = 'rtl'
  context.textAlign = 'center'
  context.textBaseline = 'middle'
  context.fillStyle = '#15151c'
  context.fillText(name, width / 2, height / 2)
  const url = canvas.toDataURL('image/png')
  canvas.width = 0
  canvas.height = 0
  return url
}

let typedTimer = null
watch(typed, (value) => {
  clearTimeout(typedTimer)
  const name = value.trim()
  if (!name) {
    emit('update:modelValue', null)
    return
  }
  typedTimer = setTimeout(() => {
    const ready = document.fonts?.load ? document.fonts.load('500 72px Rubik').catch(() => null) : Promise.resolve()
    ready.then(() => {
      if (mode.value === 'type' && typed.value.trim() === name) emit('update:modelValue', typedToPng(name))
    })
  }, 250)
})

function clear() {
  if (mode.value === 'draw') pad.value?.clearSignature()
  else typed.value = ''
  emit('update:modelValue', null)
}

function setMode(next) {
  if (mode.value === next) return
  mode.value = next
  typed.value = ''
  emit('update:modelValue', null)
  if (next === 'type') nextTick(() => document.getElementById(typedId)?.focus())
}

// The pad keeps its strokes across a resize (rotation, zoom) itself on
// window resize; a container that changes width without one needs a nudge.
let observer = null
watch(padBox, (box) => {
  observer?.disconnect()
  observer = null
  if (!box || typeof ResizeObserver === 'undefined') return
  let lastWidth = box.offsetWidth
  observer = new ResizeObserver(() => {
    if (box.offsetWidth === lastWidth) return
    lastWidth = box.offsetWidth
    pad.value?.resizeCanvas?.()
  })
  observer.observe(box)
})

watch(() => props.disabled, (disabled) => {
  if (disabled) pad.value?.lockSignaturePad?.()
  else pad.value?.openSignaturePad?.()
})

onBeforeUnmount(() => {
  observer?.disconnect()
  clearTimeout(typedTimer)
})
</script>

<style scoped>
.sig {
  display: flex;
  flex-direction: column;
  gap: 8px;
  scroll-margin-block: 24px;
}

.sig:focus {
  outline: none;
}

.sig__head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.sig__label {
  margin: 0;
  color: var(--color-ink-900);
  font-size: var(--text-md);
  font-weight: var(--weight-semibold);
}

.sig__modes {
  display: inline-flex;
  padding: 3px;
  border-radius: var(--radius-lg);
  background: var(--color-surface-sunken);
}

.sig__mode {
  min-block-size: 44px;
  padding-inline: 12px;
  border-radius: var(--radius-md);
  color: var(--color-ink-600);
  font-size: var(--text-base);
  font-weight: var(--weight-medium);
  -webkit-tap-highlight-color: transparent;
}

.sig__mode[aria-pressed='true'] {
  background: var(--color-surface);
  box-shadow: var(--shadow-xs), 0 0 0 1px var(--color-edge);
  color: var(--color-ink-900);
}

.sig__hint {
  margin: 0;
  color: var(--color-ink-600);
  font-size: var(--text-base);
}

.sig__pad {
  position: relative;
  block-size: 180px;
  border: 1.5px solid var(--color-ink-500);
  border-radius: var(--radius-lg);
  background: var(--color-surface);
  overflow: hidden;
  touch-action: none;
  -webkit-user-select: none;
  user-select: none;
}

.sig__pad[data-invalid='true'] {
  border-color: var(--color-state-danger);
}

.sig__pad :deep(canvas) {
  display: block;
  cursor: crosshair;
}

.sig__baseline {
  position: absolute;
  inset-inline: 24px;
  inset-block-end: 44px;
  block-size: 1px;
  background: var(--color-ink-300);
  pointer-events: none;
}

.sig__typed {
  inline-size: 100%;
  min-block-size: 64px;
  padding: 12px 14px;
  border: 1.5px solid var(--color-ink-500);
  border-radius: var(--radius-lg);
  background: var(--color-surface);
  color: var(--color-ink-900);
  font-size: var(--text-xl);
  font-weight: var(--weight-medium);
}

.sig__typed:focus {
  border-color: var(--color-brand-600);
  outline: 2px solid transparent;
  box-shadow: 0 0 0 3px rgb(37 99 235 / 0.24);
}

.sig__actions {
  display: flex;
  justify-content: flex-end;
}

.sig__clear {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-block-size: 44px;
  padding-inline: 12px;
  border-radius: var(--radius-md);
  color: var(--color-ink-700);
  font-size: var(--text-base);
  font-weight: var(--weight-medium);
  -webkit-tap-highlight-color: transparent;
}

.sig__clear:active:not(:disabled) {
  background: var(--color-surface-sunken);
}

.sig__clear:disabled {
  color: var(--color-ink-400);
}

.sig__error {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  margin: 0;
  color: var(--color-state-danger);
  font-size: var(--text-base);
  font-weight: var(--weight-medium);
}

@media (prefers-contrast: more) {
  .sig__pad,
  .sig__typed {
    border-color: var(--color-ink-700);
  }
}

@media (forced-colors: active) {
  .sig__pad,
  .sig__typed {
    border-color: CanvasText;
  }

  .sig__mode[aria-pressed='true'] {
    outline: 2px solid Highlight;
  }
}
</style>
