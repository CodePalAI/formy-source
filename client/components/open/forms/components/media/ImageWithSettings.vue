<template>
  <image-input
    :form="form"
    :name="name"
    :label="label"
    :required="false"
  >
    <template #left-action>
      <UPopover
        v-if="hasImage"
        arrow
        :content="{ side: 'bottom', align: 'start' }"
      >
        <button
          class="text-neutral-500 hover:text-neutral-700 flex items-center me-2"
          type="button"
          :aria-label="settingsAriaLabel"
          @click.stop
        >
          <Icon name="heroicons:cog-6-tooth" class="h-5 w-5" />
        </button>

        <template #content>
          <div class="p-3 w-80 max-h-[70vh] overflow-y-auto">
            <template v-if="kind === 'logo'">
              <OptionSelectorInput
                v-model="logoSizeModel"
                name="logo_settings.size"
                :label="t('editor.media.logo_size')"
                :options="logoSizeOptions"
                :multiple="false"
                :columns="3"
                seamless
              />

              <div class="mt-4">
                <OptionSelectorInput
                  v-model="logoAlignModel"
                  name="logo_settings.align"
                  :label="t('editor.media.logo_alignment')"
                  :options="logoAlignOptions"
                  :multiple="false"
                  :columns="3"
                  seamless
                />
              </div>
            </template>

            <template v-else>
              <FocalPointPicker :name="focalName" :label="focalLabel" v-model="focalPointModel" :src="imageUrl" />
              <p v-if="kind === 'cover'" class="mt-1 text-xs text-neutral-500">
                {{ t('editor.media.focal_point_help') }}
              </p>

              <!--
                Band height only exists in the classic layout. A focused form
                paints the cover edge to edge behind the question, so offering
                a height there would be a control that does nothing.
              -->
              <div v-if="showCoverHeight" class="mt-4">
                <OptionSelectorInput
                  v-model="coverHeightModel"
                  name="cover_settings.height"
                  :label="t('editor.media.cover_height')"
                  :options="coverHeightOptions"
                  :multiple="false"
                  :columns="3"
                  seamless
                />
              </div>

              <div v-if="kind === 'cover'" class="mt-4">
                <SliderInput
                  v-model="zoomModel"
                  name="cover_settings.zoom"
                  :form="form"
                  :min-slider="COVER_ZOOM_MIN"
                  :max-slider="COVER_ZOOM_MAX"
                  :step-slider="5"
                  :label="t('editor.media.zoom')"
                  :help="t('editor.media.zoom_help')"
                />
              </div>

              <div class="mt-4">
                <SliderInput
                  v-model="brightnessModel"
                  :name="brightnessName"
                  :form="form"
                  :min-slider="-100"
                  :max-slider="100"
                  :step-slider="1"
                  :label="brightnessLabel"
                />
              </div>

              <div v-if="kind === 'cover'" class="mt-4">
                <SliderInput
                  v-model="overlayModel"
                  name="cover_settings.overlay"
                  :form="form"
                  :min-slider="COVER_OVERLAY_MIN"
                  :max-slider="COVER_OVERLAY_MAX"
                  :step-slider="5"
                  :label="t('editor.media.overlay')"
                  :help="t('editor.media.overlay_help')"
                />
              </div>

              <div v-if="showAlt" class="mt-4">
                <text-input
                  :form="form"
                  :name="altName"
                  :label="t('editor.media.alt_text_label')"
                  :placeholder="t('editor.media.alt_text_placeholder')"
                  :max-char-limit="125"
                  :show-char-limit="true"
                />
              </div>
            </template>
          </div>
        </template>
      </UPopover>
    </template>
  </image-input>
</template>

<script setup>
import FocalPointPicker from './FocalPointPicker.vue'
import SliderInput from '~/components/forms/core/SliderInput.vue'
import OptionSelectorInput from '~/components/forms/core/OptionSelectorInput.vue'
import {
  COVER_OVERLAY_MAX,
  COVER_OVERLAY_MIN,
  COVER_ZOOM_MAX,
  COVER_ZOOM_MIN,
  DEFAULT_COVER_HEIGHT,
  DEFAULT_LOGO_ALIGN,
  DEFAULT_LOGO_SIZE,
  normalizeCoverSettings,
  normalizeLogoSettings,
} from '~/lib/forms/branding.js'

const props = defineProps({
  // The vForm object to bind ImageInput and text-input/slider to
  form: { type: Object, required: true },
  // The field path for the ImageInput (e.g. 'cover_picture' or 'image.url')
  name: { type: String, required: true },
  // UI label for the ImageInput
  label: { type: String, required: true },
  // Kind controls default paths for settings handling
  kind: { type: String, default: 'block' } // 'block' | 'cover' | 'logo'
})

const { t } = useI18n()

const settingsAriaLabel = computed(() => {
  if (props.kind === 'cover') return t('editor.media.cover_image_settings')
  if (props.kind === 'logo') return t('editor.media.logo_settings')
  return t('editor.media.image_settings')
})
const focalLabel = computed(() => t('editor.media.focal_point'))
const brightnessLabel = computed(() => t('editor.media.brightness'))

// Derived paths based on kind
const showAlt = computed(() => props.kind === 'block')
const altName = computed(() => props.kind === 'block' ? 'image.alt' : null)
const brightnessName = computed(() => props.kind === 'block' ? 'image.brightness' : 'cover_picture_brightness')
const focalName = computed(() => props.kind === 'cover' ? 'cover_focal_point' : 'image.focal_point')

const showCoverHeight = computed(() => (
  props.kind === 'cover' && (props.form?.presentation_style || 'classic') !== 'focused'
))

const coverHeightOptions = computed(() => [
  { name: 'short', label: t('editor.media.cover_height_short') },
  { name: 'medium', label: t('editor.media.cover_height_medium') },
  { name: 'tall', label: t('editor.media.cover_height_tall') },
])

const logoSizeOptions = computed(() => [
  { name: 'small', label: t('editor.media.logo_size_small') },
  { name: 'medium', label: t('editor.media.logo_size_medium') },
  { name: 'large', label: t('editor.media.logo_size_large') },
])

// `start` / `end` rather than left / right: in a Hebrew form `start` is the
// right-hand side, and the classes rendered for it are logical too.
const logoAlignOptions = computed(() => [
  { name: 'start', icon: 'i-heroicons-bars-3-bottom-left', label: t('editor.media.logo_align_start') },
  { name: 'center', icon: 'i-heroicons-bars-3', label: t('editor.media.logo_align_center') },
  { name: 'end', icon: 'i-heroicons-bars-3-bottom-right', label: t('editor.media.logo_align_end') },
])

// Resolve current image URL from form + name path (simple cases only)
const imageUrl = computed(() => {
  try {
    if (!props.form || !props.name) return null
    const parts = props.name.split('.')
    let ref = props.form
    for (const p of parts) {
      ref = ref && ref[p]
    }
    return ref || null
  } catch {
    return null
  }
})

const hasImage = computed(() => !!imageUrl.value)

/**
 * Merge a patch into one of the form's settings objects.
 *
 * Replaces the object rather than writing a key in place, which is what the
 * cover focal point already did: the editor's preview snapshot is rebuilt from
 * `form`, and replacing the object keeps that trigger unambiguous.
 */
function patchSettings(key, patch) {
  const base = props.form?.[key] ? { ...props.form[key] } : {}
  props.form[key] = { ...base, ...patch }
}

const coverSettings = computed(() => normalizeCoverSettings(props.form?.cover_settings))
const logoSettings = computed(() => normalizeLogoSettings(props.form?.logo_settings))

// Focal point mapping
const focalPointModel = computed({
  get() {
    if (props.kind === 'cover') {
      const s = props.form?.cover_settings || {}
      return s.focal_point ?? { x: 50, y: 50 }
    } else {
      const img = props.form?.image || {}
      return img.focal_point ?? { x: 50, y: 50 }
    }
  },
  set(val) {
    if (props.kind === 'cover') {
      patchSettings('cover_settings', { focal_point: val })
    } else {
      if (!props.form.image) props.form.image = {}
      props.form.image.focal_point = val
    }
  }
})

// Brightness mapping
const brightnessModel = computed({
  get() {
    if (props.kind === 'cover') {
      const s = props.form?.cover_settings
      return (s && typeof s.brightness === 'number') ? s.brightness : 0
    } else {
      const img = props.form?.image
      return (img && typeof img.brightness === 'number') ? img.brightness : 0
    }
  },
  set(val) {
    const num = typeof val === 'number' ? val : 0
    if (props.kind === 'cover') {
      patchSettings('cover_settings', { brightness: num })
    } else {
      if (!props.form.image) props.form.image = {}
      props.form.image.brightness = num
    }
  }
})

const coverHeightModel = computed({
  get: () => coverSettings.value.height,
  set: (val) => patchSettings('cover_settings', { height: val || DEFAULT_COVER_HEIGHT }),
})

const zoomModel = computed({
  get: () => coverSettings.value.zoom,
  set: (val) => patchSettings('cover_settings', { zoom: typeof val === 'number' ? val : COVER_ZOOM_MIN }),
})

const overlayModel = computed({
  get: () => coverSettings.value.overlay,
  set: (val) => patchSettings('cover_settings', { overlay: typeof val === 'number' ? val : COVER_OVERLAY_MIN }),
})

const logoSizeModel = computed({
  get: () => logoSettings.value.size,
  set: (val) => patchSettings('logo_settings', { size: val || DEFAULT_LOGO_SIZE }),
})

const logoAlignModel = computed({
  get: () => logoSettings.value.align,
  set: (val) => patchSettings('logo_settings', { align: val || DEFAULT_LOGO_ALIGN }),
})

watch(imageUrl, (val) => {
  // Reset settings when image cleared
  if (!val) {
    if (props.kind === 'cover') {
      props.form.cover_settings = {}
    } else if (props.kind === 'logo') {
      props.form.logo_settings = {}
    } else if (props.form?.image) {
      props.form.image.alt = null
      props.form.image.layout = null
      props.form.image.focal_point = null
      props.form.image.brightness = 0
    }
  } else {
    // Ensure defaults exist when an image is set
    if (props.kind === 'block') {
      if (!props.form.image) props.form.image = {}
      props.form.image.focal_point = props.form.image.focal_point ?? { x: 50, y: 50 }
      props.form.image.brightness = typeof props.form.image.brightness === 'number' ? props.form.image.brightness : 0
    }
  }
})
</script>
