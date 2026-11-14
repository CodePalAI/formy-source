<template>
  <div
    class="space-y-3"
    data-testid="page-background-editor"
  >
    <OptionSelectorInput
      :model-value="type"
      :name="name"
      seamless
      :label="label"
      :options="typeOptions"
      :multiple="false"
      :columns="4"
      data-testid="page-background-type"
      @update:model-value="setType"
    >
      <template
        v-if="$slots.label"
        #label
      >
        <slot name="label" />
      </template>
    </OptionSelectorInput>

    <!-- A colour: the calm swatches first, then any colour at all. -->
    <div
      v-if="type === 'color'"
      class="space-y-3"
    >
      <div
        role="radiogroup"
        :aria-label="t('brand.background.swatches_label')"
        class="grid grid-cols-5 gap-2"
        @keydown="onSwatchKeydown"
      >
        <button
          v-for="(swatch, index) in PAGE_BACKGROUND_SWATCHES"
          :key="swatch"
          :ref="el => (swatchRefs[index] = el)"
          type="button"
          role="radio"
          :aria-checked="isSwatch(swatch) ? 'true' : 'false'"
          :tabindex="swatchTabIndex(index)"
          :aria-label="t(`brand.background.swatch_${index}`)"
          :title="t(`brand.background.swatch_${index}`)"
          class="relative flex aspect-square min-h-9 items-center justify-center rounded-full ring-1 ring-inset ring-black/10 outline-none transition-transform duration-150 ease-out focus-visible:ring-2 focus-visible:ring-brand-400 focus-visible:ring-offset-2 active:scale-90 motion-reduce:transition-none motion-reduce:active:scale-100"
          :style="{ backgroundColor: swatch }"
          @click="setColor(swatch)"
        >
          <Icon
            v-if="isSwatch(swatch)"
            name="i-heroicons-check-16-solid"
            class="size-4"
            :class="toneOf(swatch) === 'dark' ? 'text-white' : 'text-ink-900'"
            aria-hidden="true"
          />
        </button>
      </div>
      <ColorInput
        :model-value="value?.color"
        :name="`${name}_color`"
        :label="t('brand.background.custom_color')"
        @update:model-value="setColor"
      />
    </div>

    <!-- A gradient: ready-made pairs, then the two ends and the angle. -->
    <div
      v-else-if="type === 'gradient'"
      class="space-y-3"
    >
      <div
        role="radiogroup"
        :aria-label="t('brand.background.gradient_presets')"
        class="grid grid-cols-3 gap-2"
        @keydown="onPresetKeydown"
      >
        <button
          v-for="(preset, index) in PAGE_BACKGROUND_GRADIENTS"
          :key="preset.id"
          :ref="el => (presetRefs[index] = el)"
          type="button"
          role="radio"
          :aria-checked="isPreset(preset) ? 'true' : 'false'"
          :tabindex="presetTabIndex(index)"
          class="relative flex h-11 items-end rounded-lg px-2 pb-1 text-start text-xs font-medium ring-1 ring-inset outline-none transition-transform duration-150 ease-out focus-visible:ring-2 focus-visible:ring-brand-400 focus-visible:ring-offset-2 active:scale-95 motion-reduce:transition-none motion-reduce:active:scale-100"
          :class="[
            isPreset(preset) ? 'ring-2 ring-brand-500' : 'ring-black/10',
            toneOf(mixHex(preset.from, preset.to, 0.5)) === 'dark' ? 'text-white' : 'text-ink-800',
          ]"
          :style="{ backgroundImage: `linear-gradient(${preset.angle}deg, ${preset.from}, ${preset.to})` }"
          @click="setGradient({ from: preset.from, to: preset.to, angle: preset.angle })"
        >
          {{ t(`brand.background.gradient_${preset.id}`) }}
        </button>
      </div>
      <div class="grid grid-cols-2 gap-3">
        <ColorInput
          :model-value="value?.from"
          :name="`${name}_from`"
          :label="t('brand.background.gradient_from')"
          @update:model-value="from => setGradient({ from })"
        />
        <ColorInput
          :model-value="value?.to"
          :name="`${name}_to`"
          :label="t('brand.background.gradient_to')"
          @update:model-value="to => setGradient({ to })"
        />
      </div>
      <SliderInput
        :model-value="value?.angle ?? PAGE_BACKGROUND_DEFAULT_ANGLE"
        :name="`${name}_angle`"
        :label="t('brand.background.gradient_angle')"
        :min-slider="0"
        :max-slider="360"
        :step-slider="15"
        @update:model-value="angle => setGradient({ angle: Number(angle) })"
      />
    </div>

    <!-- A photo: upload, then where it is anchored and how it reads. -->
    <div
      v-else-if="type === 'image'"
      class="space-y-3"
    >
      <template v-if="value?.type === 'image' && !replacing">
        <div class="space-y-1.5">
          <InputLabel
            label=""
            :native-for="`${name}_focal`"
          >{{ t('brand.background.focal_point') }}</InputLabel>
          <div
            class="flex justify-center rounded-lg bg-ink-50 p-1.5 ring-1 ring-inset ring-ink-200"
          >
            <div
              ref="focalArea"
              class="relative cursor-crosshair touch-none overflow-hidden rounded-md select-none"
              :style="{ backgroundColor: value.color }"
              @pointerdown="onFocalDown"
              @pointermove="onFocalMove"
              @pointerup="onFocalUp"
              @pointercancel="onFocalUp"
            >
              <img
                :src="value.image_small || value.image"
                alt=""
                class="pointer-events-none block h-auto max-h-56 w-auto max-w-full"
                draggable="false"
              >
              <button
                :id="`${name}_focal`"
                type="button"
                class="absolute size-7 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-ink-900/70 shadow-md outline-none transition-transform duration-150 ease-out focus-visible:ring-4 focus-visible:ring-brand-300 motion-reduce:transition-none"
                :class="draggingFocal ? 'scale-110' : 'scale-100'"
                :style="{ left: `${focal.x}%`, top: `${focal.y}%` }"
                :aria-label="t('brand.background.focal_aria', { x: focal.x, y: focal.y })"
                :aria-describedby="`${name}_focal_help`"
                @keydown="onFocalKey"
              />
            </div>
          </div>
          <p
            :id="`${name}_focal_help`"
            class="text-xs leading-relaxed text-ink-500"
          >
            {{ t('brand.background.focal_help') }}
          </p>
        </div>

        <SliderInput
          :model-value="value.brightness"
          :name="`${name}_brightness`"
          :label="t('brand.background.brightness')"
          :min-slider="-100"
          :max-slider="100"
          :step-slider="5"
          @update:model-value="brightness => patchImage({ brightness: Number(brightness) })"
        />
        <SliderInput
          :model-value="value.overlay"
          :name="`${name}_overlay`"
          :label="t('brand.background.overlay')"
          :help="t('brand.background.overlay_help')"
          :min-slider="0"
          :max-slider="PAGE_BACKGROUND_OVERLAY_MAX"
          :step-slider="5"
          @update:model-value="overlay => patchImage({ overlay: Number(overlay) })"
        />

        <div class="flex flex-wrap gap-2">
          <UButton
            size="sm"
            color="neutral"
            variant="outline"
            icon="i-lucide-image-up"
            :label="t('brand.background.image_replace')"
            @click="replacing = true"
          />
          <UButton
            size="sm"
            color="neutral"
            variant="ghost"
            icon="i-heroicons-trash"
            :label="t('brand.background.image_remove')"
            @click="setType('none')"
          />
        </div>
      </template>

      <template v-else>
        <BrandImageDrop
          ref="drop"
          accept="image/jpeg,image/png,image/webp,image/avif,image/heic,image/heif"
          :title="t('brand.background.image_upload')"
          :hint="t('brand.background.image_hint')"
          :state="uploadState"
          :busy-label="busyLabel"
          :error="uploadError"
          @file="onImageFile"
        />
        <UButton
          v-if="replacing"
          size="sm"
          color="neutral"
          variant="ghost"
          :label="t('common.cancel')"
          :disabled="uploadState === 'busy'"
          @click="replacing = false"
        />
      </template>
    </div>

    <!--
      Legibility, said plainly. The questions always sit on a solid card; when
      the page is close to that card's own colour a hairline ring separates
      them, and the note says so instead of leaving it a mystery.
    -->
    <p
      v-if="value"
      class="flex items-start gap-1.5 text-xs leading-relaxed text-ink-500"
      data-testid="page-background-legibility"
    >
      <Icon
        :name="legibility?.cardBlends ? 'i-lucide-scan' : 'i-heroicons-check-circle-16-solid'"
        class="mt-0.5 size-3.5 shrink-0"
        :class="legibility?.cardBlends ? 'text-ink-500' : 'text-emerald-600'"
        aria-hidden="true"
      />
      <span>
        {{ legibility?.cardBlends ? t('brand.background.legibility_blends') : t('brand.background.legibility_ok') }}
        <template v-if="logoOnPlate">{{ ' ' + t('brand.background.legibility_logo') }}</template>
      </span>
    </p>

    <slot name="notes" />
  </div>
</template>

<script setup>
import InputLabel from '~/components/forms/core/components/InputLabel.vue'
import BrandImageDrop from './BrandImageDrop.vue'
import {
  PAGE_BACKGROUND_DEFAULT_ANGLE,
  PAGE_BACKGROUND_GRADIENTS,
  PAGE_BACKGROUND_OVERLAY_MAX,
  PAGE_BACKGROUND_SWATCHES,
  mixHex,
  normalizeHex,
  normalizePageBackground,
  pageBackgroundLegibility,
  pageBackgroundTone,
} from '~/lib/forms/page-background.js'
import { preparePageBackground, uploadBrandAsset } from '~/lib/forms/brand-images.js'

const props = defineProps({
  modelValue: { type: Object, default: null },
  name: { type: String, default: 'page_background' },
  label: { type: String, default: '' },
  /** Judge legibility against a dark form. */
  dark: { type: Boolean, default: false },
  /** Whether a logo is drawn straight onto this background (no cover under it). */
  hasLogo: { type: Boolean, default: false },
})

const emit = defineEmits(['update:modelValue'])
const { t } = useI18n()

const value = computed(() => normalizePageBackground(props.modelValue))
const legibility = computed(() => (value.value ? pageBackgroundLegibility(value.value, { dark: props.dark }) : null))
// The public form puts such a logo on a light plate (OpenForm), and says so here.
const logoOnPlate = computed(() => props.hasLogo && !props.dark && pageBackgroundTone(value.value) === 'dark')

/*
  "Image" can be chosen before there is an image to save. Until the upload
  lands, the form keeps whatever background it had; the choice is only shown.
*/
const pendingType = ref(null)
const replacing = ref(false)
const type = computed(() => pendingType.value ?? value.value?.type ?? 'none')

watch(() => JSON.stringify(value.value), () => {
  pendingType.value = null
  replacing.value = false
})

const typeOptions = computed(() => [
  { name: 'none', label: t('brand.background.type_none'), icon: 'i-lucide-ban' },
  { name: 'color', label: t('brand.background.type_color'), icon: 'i-lucide-palette' },
  { name: 'gradient', label: t('brand.background.type_gradient'), icon: 'i-lucide-blend' },
  { name: 'image', label: t('brand.background.type_image'), icon: 'i-lucide-image' },
])

const toneOf = color => pageBackgroundTone({ type: 'color', color })

const commit = next => emit('update:modelValue', next ? normalizePageBackground(next) : null)

const setType = (next) => {
  if (next === type.value) return
  replacing.value = false
  if (next === 'none') {
    pendingType.value = null
    commit(null)
    return
  }
  if (next === 'color') {
    pendingType.value = null
    const keep = value.value?.type === 'color' ? value.value.color : null
    commit({ type: 'color', color: keep || PAGE_BACKGROUND_SWATCHES[0] })
    return
  }
  if (next === 'gradient') {
    pendingType.value = null
    const [first] = PAGE_BACKGROUND_GRADIENTS
    commit({ type: 'gradient', from: first.from, to: first.to, angle: first.angle })
    return
  }
  pendingType.value = value.value?.type === 'image' ? null : 'image'
}

const setColor = (color) => {
  const hex = normalizeHex(color)
  if (!hex) return
  commit({ type: 'color', color: hex })
}

const setGradient = (patch) => {
  const current = value.value?.type === 'gradient' ? value.value : PAGE_BACKGROUND_GRADIENTS[0]
  commit({
    type: 'gradient',
    from: normalizeHex(patch.from) || current.from,
    to: normalizeHex(patch.to) || current.to,
    angle: Number.isFinite(patch.angle) ? patch.angle : current.angle,
  })
}

const patchImage = (patch) => {
  if (value.value?.type !== 'image') return
  commit({ ...value.value, ...patch })
}

const isSwatch = swatch => value.value?.type === 'color' && value.value.color.toLowerCase() === swatch.toLowerCase()
const isPreset = preset => value.value?.type === 'gradient'
  && value.value.from.toLowerCase() === preset.from.toLowerCase()
  && value.value.to.toLowerCase() === preset.to.toLowerCase()

/*
  Radio groups take one tab stop and move with the arrow keys (the selected
  item, or the first one, holds the stop).
*/
const swatchRefs = ref([])
const presetRefs = ref([])
const selectedSwatchIndex = computed(() => PAGE_BACKGROUND_SWATCHES.findIndex(isSwatch))
const selectedPresetIndex = computed(() => PAGE_BACKGROUND_GRADIENTS.findIndex(isPreset))
const swatchTabIndex = index => (index === Math.max(0, selectedSwatchIndex.value) ? 0 : -1)
const presetTabIndex = index => (index === Math.max(0, selectedPresetIndex.value) ? 0 : -1)

const arrowStep = (event) => {
  const rtl = getComputedStyle(event.currentTarget).direction === 'rtl'
  switch (event.key) {
    case 'ArrowRight': return rtl ? -1 : 1
    case 'ArrowLeft': return rtl ? 1 : -1
    case 'ArrowDown': return 1
    case 'ArrowUp': return -1
    default: return 0
  }
}

const moveIn = (event, refs, items, apply) => {
  const step = arrowStep(event)
  if (!step) return
  event.preventDefault()
  const current = refs.value.findIndex(el => el === document.activeElement)
  const next = (Math.max(0, current) + step + items.length) % items.length
  apply(items[next])
  nextTick(() => refs.value[next]?.focus())
}

const onSwatchKeydown = event => moveIn(event, swatchRefs, PAGE_BACKGROUND_SWATCHES, setColor)
const onPresetKeydown = event => moveIn(event, presetRefs, PAGE_BACKGROUND_GRADIENTS,
  preset => setGradient({ from: preset.from, to: preset.to, angle: preset.angle }))

/*
  The focal point follows the finger one to one: it jumps to where the
  pointer went down and tracks it until release, with the handle lifted a
  touch while it is held. Arrow keys move it in steps of 5 (1 with Shift).
*/
const focalArea = ref(null)
const draggingFocal = ref(false)
const focal = computed(() => ({
  x: Math.round(value.value?.focal_point?.x ?? 50),
  y: Math.round(value.value?.focal_point?.y ?? 50),
}))

const focalFromEvent = (event) => {
  const rect = focalArea.value?.getBoundingClientRect()
  if (!rect?.width || !rect?.height) return null
  const clamp = n => Math.max(0, Math.min(100, Math.round(n)))
  return {
    x: clamp(((event.clientX - rect.left) / rect.width) * 100),
    y: clamp(((event.clientY - rect.top) / rect.height) * 100),
  }
}

const onFocalDown = (event) => {
  if (event.button !== undefined && event.button !== 0) return
  const point = focalFromEvent(event)
  if (!point) return
  draggingFocal.value = true
  focalArea.value?.setPointerCapture?.(event.pointerId)
  patchImage({ focal_point: point })
}
const onFocalMove = (event) => {
  if (!draggingFocal.value) return
  const point = focalFromEvent(event)
  if (point) patchImage({ focal_point: point })
}
const onFocalUp = (event) => {
  if (!draggingFocal.value) return
  draggingFocal.value = false
  focalArea.value?.releasePointerCapture?.(event.pointerId)
}

// The picture is never mirrored in RTL, so the arrows move the point as drawn.
const onFocalKey = (event) => {
  const step = event.shiftKey ? 1 : 5
  const delta = {
    ArrowLeft: { x: -step, y: 0 },
    ArrowRight: { x: step, y: 0 },
    ArrowUp: { x: 0, y: -step },
    ArrowDown: { x: 0, y: step },
  }[event.key]
  if (!delta) return
  event.preventDefault()
  const clamp = n => Math.max(0, Math.min(100, n))
  patchImage({ focal_point: { x: clamp(focal.value.x + delta.x), y: clamp(focal.value.y + delta.y) } })
}

/*
  Upload: the browser makes a large and a phone-sized rendition, then both
  are stored as form assets. A newer pick, or leaving, makes an older one
  moot; its result is dropped rather than applied late.
*/
const uploadState = ref('idle')
const uploadError = ref('')
const busyLabel = ref('')
let uploadToken = 0

const onImageFile = (file) => {
  const token = ++uploadToken
  uploadState.value = 'busy'
  uploadError.value = ''
  busyLabel.value = t('brand.background.image_preparing')
  preparePageBackground(file)
    .then(({ large, small, color }) => {
      if (token !== uploadToken) return null
      busyLabel.value = t('brand.background.image_uploading')
      return Promise.all([
        uploadBrandAsset(large, 'page-background'),
        uploadBrandAsset(small, 'page-background-small'),
      ]).then(([image, imageSmall]) => ({ image, imageSmall, color }))
    })
    .then((result) => {
      if (!result || token !== uploadToken) return
      uploadState.value = 'idle'
      pendingType.value = null
      replacing.value = false
      const keep = value.value?.type === 'image' ? value.value : null
      commit({
        type: 'image',
        image: result.image,
        image_small: result.imageSmall,
        color: result.color,
        focal_point: { x: 50, y: 50 },
        brightness: keep?.brightness ?? 0,
        overlay: keep?.overlay ?? 0,
      })
    })
    .catch((error) => {
      if (token !== uploadToken) return
      uploadState.value = 'error'
      uploadError.value = t(`brand.upload_errors.${error?.code || 'upload_failed'}`)
    })
}

onBeforeUnmount(() => {
  uploadToken += 1
})
</script>
