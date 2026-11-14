<template>
  <!--
    Where the stamp comes from: a photo of one pressed on paper (or any
    image), one made here from a few details, or the one this device was
    asked to remember. Each path ends on the same "use this stamp" step, and
    nothing is kept on the device unless the signer ticks the box.
  -->
  <div class="stamp-source text-start">
    <!-- Choose -->
    <div
      v-if="view === 'choose'"
      class="space-y-3"
    >
      <h3
        ref="heading"
        tabindex="-1"
        class="text-base font-semibold text-neutral-900 dark:text-neutral-100 outline-none"
      >
        {{ $t('forms.signatureStamp.picker.title') }}
      </h3>

      <p
        v-if="error"
        class="flex items-start gap-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800 dark:bg-red-950/50 dark:text-red-200"
        role="alert"
      >
        <UIcon
          name="i-lucide-circle-alert"
          class="mt-0.5 size-4 shrink-0"
          aria-hidden="true"
        />
        <span>{{ error }}</span>
      </p>

      <ul class="space-y-2">
        <li v-if="remembered">
          <div class="stamp-source__option !cursor-default">
            <span class="stamp-source__thumb">
              <img
                :src="remembered.image"
                alt=""
                class="max-h-full max-w-full object-contain"
              >
            </span>
            <span class="min-w-0 flex-1">
              <span class="block text-sm font-semibold text-neutral-900 dark:text-neutral-100">
                {{ $t('forms.signatureStamp.picker.remembered.title') }}
              </span>
              <span class="mt-2 flex flex-wrap items-center gap-2">
                <UButton
                  color="form"
                  size="md"
                  :class="['min-h-11', accent?.textClass]"
                  :style="accent?.style"
                  :disabled="busy"
                  @click="useRemembered"
                >
                  {{ $t('forms.signatureStamp.picker.remembered.use') }}
                </UButton>
                <UButton
                  color="neutral"
                  variant="ghost"
                  size="md"
                  class="min-h-11"
                  icon="i-lucide-trash-2"
                  :disabled="busy"
                  @click="forgetRemembered"
                >
                  {{ $t('forms.signatureStamp.picker.remembered.forget') }}
                </UButton>
              </span>
            </span>
          </div>
        </li>
        <li>
          <button
            type="button"
            class="stamp-source__option"
            :disabled="busy"
            @click="pickFile"
          >
            <span class="stamp-source__icon">
              <UIcon
                name="i-lucide-camera"
                class="size-5"
                aria-hidden="true"
              />
            </span>
            <span class="min-w-0 flex-1">
              <span class="block text-sm font-semibold text-neutral-900 dark:text-neutral-100">
                {{ $t('forms.signatureStamp.picker.photo.title') }}
              </span>
              <span class="mt-0.5 block text-sm text-neutral-600 dark:text-neutral-300">
                {{ $t('forms.signatureStamp.picker.photo.description') }}
              </span>
            </span>
            <UIcon
              name="i-lucide-chevron-right"
              class="size-5 shrink-0 text-neutral-400 rtl:rotate-180"
              aria-hidden="true"
            />
          </button>
        </li>
        <li>
          <button
            type="button"
            class="stamp-source__option"
            :disabled="busy"
            @click="openMaker"
          >
            <span class="stamp-source__icon">
              <UIcon
                name="i-lucide-stamp"
                class="size-5"
                aria-hidden="true"
              />
            </span>
            <span class="min-w-0 flex-1">
              <span class="block text-sm font-semibold text-neutral-900 dark:text-neutral-100">
                {{ $t('forms.signatureStamp.picker.maker.title') }}
              </span>
              <span class="mt-0.5 block text-sm text-neutral-600 dark:text-neutral-300">
                {{ $t('forms.signatureStamp.picker.maker.description') }}
              </span>
            </span>
            <UIcon
              name="i-lucide-chevron-right"
              class="size-5 shrink-0 text-neutral-400 rtl:rotate-180"
              aria-hidden="true"
            />
          </button>
        </li>
      </ul>

      <div
        v-if="forgotten"
        class="flex flex-wrap items-center gap-x-2"
      >
        <p
          class="text-sm text-neutral-600 dark:text-neutral-300"
          role="status"
        >
          {{ $t('forms.signatureStamp.picker.remembered.forgotten') }}
        </p>
        <UButton
          v-if="lastForgotten"
          color="neutral"
          variant="link"
          class="min-h-11 px-1"
          @click="undoForget"
        >
          {{ $t('forms.signatureStamp.picker.remembered.undo') }}
        </UButton>
      </div>

      <div
        v-if="cancellable"
        class="pt-1"
      >
        <UButton
          color="neutral"
          variant="ghost"
          class="min-h-11"
          icon="i-lucide-arrow-right"
          :ui="{ leadingIcon: 'rtl:rotate-0 ltr:rotate-180' }"
          @click="$emit('cancel')"
        >
          {{ $t('forms.signatureStamp.picker.back') }}
        </UButton>
      </div>
    </div>

    <!-- Working on a photo -->
    <div
      v-else-if="view === 'processing'"
      class="flex min-h-40 flex-col items-center justify-center gap-3 py-6 text-center"
      role="status"
    >
      <UIcon
        name="i-lucide-loader-circle"
        class="size-7 animate-spin text-form motion-reduce:animate-none"
        aria-hidden="true"
      />
      <p
        ref="heading"
        tabindex="-1"
        class="text-sm font-medium text-neutral-700 dark:text-neutral-200 outline-none"
      >
        {{ $t('forms.signatureStamp.picker.processing') }}
      </p>
    </div>

    <!-- The photo, cleaned -->
    <div
      v-else-if="view === 'photo' && photo"
      class="space-y-3"
    >
      <h3
        ref="heading"
        tabindex="-1"
        class="text-base font-semibold text-neutral-900 dark:text-neutral-100 outline-none"
      >
        {{ $t('forms.signatureStamp.picker.result.title') }}
      </h3>

      <fieldset
        v-if="photo.cleaned"
        class="stamp-source__segmented"
      >
        <legend class="sr-only">
          {{ $t('forms.signatureStamp.picker.result.viewLabel') }}
        </legend>
        <label
          v-for="option in photoViews"
          :key="option"
          class="stamp-source__segment text-sm font-medium"
          :class="{ 'is-on': photoView === option }"
        >
          <input
            v-model="photoView"
            type="radio"
            class="sr-only"
            name="stamp-photo-view"
            :value="option"
          >
          {{ $t(`forms.signatureStamp.picker.result.${option}`) }}
        </label>
      </fieldset>

      <div
        class="stamp-source__paper"
        :class="{ 'is-checker': photoView === 'cleaned' || photo.transparent }"
      >
        <img
          :src="photoView === 'cleaned' && photo.cleanedUrl ? photo.cleanedUrl : photo.originalUrl"
          :alt="$t('forms.signatureStamp.picker.result.alt')"
          class="max-h-full max-w-full object-contain"
        >
      </div>

      <p
        class="text-sm text-neutral-600 dark:text-neutral-300"
        aria-live="polite"
      >
        {{ photoNote }}
      </p>

      <RememberToggle
        v-if="allowRemember"
        v-model="remember"
      />

      <div class="flex flex-col-reverse gap-2 sm:flex-row sm:items-center">
        <UButton
          color="neutral"
          variant="ghost"
          class="min-h-11 justify-center"
          icon="i-lucide-arrow-right"
          :ui="{ leadingIcon: 'rtl:rotate-0 ltr:rotate-180' }"
          @click="backToChoose"
        >
          {{ $t('forms.signatureStamp.picker.back') }}
        </UButton>
        <UButton
          color="neutral"
          variant="ghost"
          class="min-h-11 justify-center"
          icon="i-lucide-image-plus"
          @click="pickFile"
        >
          {{ $t('forms.signatureStamp.picker.result.another') }}
        </UButton>
        <UButton
          color="form"
          :class="['min-h-11 justify-center sm:ms-auto', accent?.textClass]"
          :style="accent?.style"
          @click="usePhoto"
        >
          {{ $t('forms.signatureStamp.picker.use') }}
        </UButton>
      </div>
    </div>

    <!--
      Make one. Not a <form>: on a desktop this sits inside the form being
      filled, and a nested form's submit would carry on up to it. Enter in a
      field uses the stamp instead.
    -->
    <div
      v-else-if="view === 'maker'"
      class="space-y-4"
      @keydown.enter="onMakerEnter"
    >
      <h3
        ref="heading"
        tabindex="-1"
        class="text-base font-semibold text-neutral-900 dark:text-neutral-100 outline-none"
      >
        {{ $t('forms.signatureStamp.picker.maker.title') }}
      </h3>

      <div
        class="stamp-source__paper is-checker"
        role="img"
        :aria-label="previewLabel"
      >
        <img
          v-if="makerUrl"
          :src="makerUrl"
          alt=""
          class="max-h-full max-w-full object-contain"
        >
        <span
          v-else
          class="px-4 text-center text-sm text-neutral-500"
        >
          {{ $t('forms.signatureStamp.picker.maker.needsContent') }}
        </span>
      </div>

      <div class="grid gap-3 sm:grid-cols-2">
        <div class="sm:col-span-2">
          <label
            :for="ids.name"
            class="mb-1 block text-sm font-medium text-neutral-700 dark:text-neutral-200"
          >
            {{ $t('forms.signatureStamp.picker.maker.name') }}
          </label>
          <UInput
            :id="ids.name"
            v-model="details.name"
            size="lg"
            :ui="{ base: 'min-h-11 text-base' }"
            class="w-full"
            maxlength="40"
            autocomplete="organization"
            dir="auto"
          />
        </div>

        <fieldset>
          <legend class="mb-1 block text-sm font-medium text-neutral-700 dark:text-neutral-200">
            {{ $t('forms.signatureStamp.picker.maker.idType') }}
          </legend>
          <div class="stamp-source__segmented">
            <label
              v-for="type in idTypes"
              :key="type"
              class="stamp-source__segment text-sm font-medium"
              :class="{ 'is-on': details.idType === type }"
            >
              <input
                v-model="details.idType"
                type="radio"
                class="sr-only"
                :name="ids.idType"
                :value="type"
              >
              {{ $t(`forms.signatureStamp.picker.maker.idTypes.${type}`) }}
            </label>
          </div>
        </fieldset>

        <div>
          <label
            :for="ids.number"
            class="mb-1 block text-sm font-medium text-neutral-700 dark:text-neutral-200"
          >
            {{ $t('forms.signatureStamp.picker.maker.idNumber') }}
          </label>
          <UInput
            :id="ids.number"
            v-model="details.idNumber"
            size="lg"
            :ui="{ base: 'min-h-11 text-base' }"
            class="w-full"
            maxlength="20"
            inputmode="numeric"
            dir="ltr"
          />
        </div>

        <div class="sm:col-span-2">
          <label
            :for="ids.address"
            class="mb-1 block text-sm font-medium text-neutral-700 dark:text-neutral-200"
          >
            {{ $t('forms.signatureStamp.picker.maker.address') }}
          </label>
          <UInput
            :id="ids.address"
            v-model="details.address"
            size="lg"
            :ui="{ base: 'min-h-11 text-base' }"
            class="w-full"
            maxlength="42"
            autocomplete="street-address"
            dir="auto"
          />
        </div>

        <fieldset>
          <legend class="mb-1 block text-sm font-medium text-neutral-700 dark:text-neutral-200">
            {{ $t('forms.signatureStamp.picker.maker.shape') }}
          </legend>
          <div class="stamp-source__segmented">
            <label
              v-for="shape in shapes"
              :key="shape"
              class="stamp-source__segment text-sm font-medium"
              :class="{ 'is-on': details.shape === shape }"
            >
              <input
                v-model="details.shape"
                type="radio"
                class="sr-only"
                :name="ids.shape"
                :value="shape"
              >
              <UIcon
                :name="shape === 'round' ? 'i-lucide-circle' : 'i-lucide-rectangle-horizontal'"
                class="size-4"
                aria-hidden="true"
              />
              {{ $t(`forms.signatureStamp.picker.maker.shapes.${shape}`) }}
            </label>
          </div>
        </fieldset>

        <fieldset>
          <legend class="mb-1 block text-sm font-medium text-neutral-700 dark:text-neutral-200">
            {{ $t('forms.signatureStamp.picker.maker.ink') }}
          </legend>
          <div class="flex flex-wrap gap-1">
            <label
              v-for="ink in inks"
              :key="ink.id"
              class="stamp-source__ink"
              :class="{ 'is-on': details.color === ink.value }"
              :title="$t(`forms.signatureStamp.picker.maker.inks.${ink.id}`)"
            >
              <input
                v-model="details.color"
                type="radio"
                class="sr-only"
                :name="ids.ink"
                :value="ink.value"
              >
              <span
                class="stamp-source__swatch"
                :style="{ backgroundColor: ink.value }"
                aria-hidden="true"
              />
              <span class="sr-only">{{ $t(`forms.signatureStamp.picker.maker.inks.${ink.id}`) }}</span>
            </label>
          </div>
        </fieldset>
      </div>

      <RememberToggle
        v-if="allowRemember"
        v-model="remember"
      />

      <div class="flex flex-col-reverse gap-2 sm:flex-row sm:items-center">
        <UButton
          color="neutral"
          variant="ghost"
          class="min-h-11 justify-center"
          icon="i-lucide-arrow-right"
          :ui="{ leadingIcon: 'rtl:rotate-0 ltr:rotate-180' }"
          @click="backToChoose"
        >
          {{ $t('forms.signatureStamp.picker.back') }}
        </UButton>
        <UButton
          color="form"
          :class="['min-h-11 justify-center sm:ms-auto', accent?.textClass]"
          :style="accent?.style"
          :disabled="!makerCanvas"
          @click="useMade"
        >
          {{ $t('forms.signatureStamp.picker.use') }}
        </UButton>
      </div>
    </div>

    <input
      ref="fileInput"
      type="file"
      accept="image/*"
      class="hidden"
      tabindex="-1"
      aria-hidden="true"
      @change="onFile"
    >
  </div>
</template>

<script setup>
import { computed, defineComponent, h, nextTick, onBeforeUnmount, onMounted, reactive, ref, useId, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { readStampFile } from '~/lib/stamps/cleanStampPhoto.js'
import { forgetStamp, readRememberedStamp, rememberStamp } from '~/lib/stamps/rememberedStamp.js'
import { imageFromDataUrl } from '~/lib/stamps/stampComposite.js'
import {
  loadStampFont,
  renderStampCanvas,
  STAMP_ID_TYPES,
  STAMP_INKS,
  STAMP_SHAPES,
  stampSpecFromDetails,
} from '~/lib/stamps/stampDrawing.js'

const props = defineProps({
  /** Offer "remember on this device". */
  allowRemember: { type: Boolean, default: true },
  /** Show a way back to the sheet. */
  cancellable: { type: Boolean, default: true },
  /** Details from an earlier stamp made here, so a second try starts filled in. */
  initialDetails: { type: Object, default: null },
  /** What was under way when the picker last closed, to carry on from. */
  draft: { type: Object, default: null },
  /** How a button filled with the form's colour looks: { style, textClass }. */
  accent: { type: Object, default: null },
})

const emit = defineEmits([
  // ({ image, source, remember, details? }): the stamp to place.
  'use',
  'cancel',
  // (busy): a photo is being read.
  'busy',
  // (draft | null): what was under way as the picker closes; null once used.
  'draft',
])

const { t } = useI18n()
const uid = useId()
const ids = {
  name: `stamp-name-${uid}`,
  idType: `stamp-id-type-${uid}`,
  number: `stamp-number-${uid}`,
  address: `stamp-address-${uid}`,
  shape: `stamp-shape-${uid}`,
  ink: `stamp-ink-${uid}`,
}

const view = ref('choose')
const heading = ref(null)
const fileInput = ref(null)
const error = ref('')
const busy = ref(false)
const remember = ref(false)
const remembered = ref(null)
const forgotten = ref(false)
// The stamp just forgotten, held in memory only, for "undo".
const lastForgotten = ref(null)
let used = false

const idTypes = STAMP_ID_TYPES
const shapes = STAMP_SHAPES
const inks = STAMP_INKS

// A small tick box that says plainly what remembering means.
const RememberToggle = defineComponent({
  props: { modelValue: Boolean },
  emits: ['update:modelValue'],
  setup(toggleProps, { emit: toggleEmit }) {
    const id = `stamp-remember-${useId()}`
    return () => h('div', { class: 'flex items-start gap-2' }, [
      h('input', {
        id,
        type: 'checkbox',
        class: 'mt-0.5 size-5 shrink-0 rounded border-neutral-500 checkbox focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-form/100 focus-visible:border-transparent',
        style: '--accent-color: var(--color-form)',
        checked: toggleProps.modelValue,
        'aria-describedby': `${id}-help`,
        onChange: event => toggleEmit('update:modelValue', Boolean(event.target.checked)),
      }),
      h('label', { for: id, class: 'cursor-pointer' }, [
        h('span', { class: 'block text-sm font-medium text-neutral-800 dark:text-neutral-100' }, t('forms.signatureStamp.picker.remember')),
        h('span', { id: `${id}-help`, class: 'block text-xs text-neutral-600 dark:text-neutral-300' }, t('forms.signatureStamp.picker.rememberHelp')),
      ]),
    ])
  },
})

function focusHeading() {
  nextTick(() => heading.value?.focus?.({ preventScroll: true }))
}

watch(view, focusHeading)
watch(busy, value => emit('busy', value))

onMounted(() => {
  remembered.value = readRememberedStamp()
})

// ---------------------------------------------------------------------------
// A photo or an image

const photo = ref(null)
const photoView = ref('cleaned')
const photoViews = ['cleaned', 'original']

const photoNote = computed(() => {
  if (!photo.value) return ''
  if (photo.value.transparent) return t('forms.signatureStamp.picker.result.transparent')
  if (!photo.value.cleaned) return t('forms.signatureStamp.picker.result.noInk')
  return photoView.value === 'cleaned'
    ? t('forms.signatureStamp.picker.result.cleanedNote')
    : t('forms.signatureStamp.picker.result.originalNote')
})

function pickFile() {
  error.value = ''
  forgotten.value = false
  if (fileInput.value) {
    fileInput.value.value = ''
    fileInput.value.click()
  }
}

function errorFor(reason) {
  const known = ['svg', 'type', 'too_large', 'decode']
  return t(`forms.signatureStamp.picker.errors.${known.includes(reason) ? reason : 'decode'}`)
}

function onFile(event) {
  const file = event.target?.files?.[0]
  if (!file) return
  busy.value = true
  view.value = 'processing'
  // Let the "working on it" state paint before the pixels are read.
  new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve, 16)))
    .then(() => readStampFile(file))
    .then((result) => {
      photo.value = {
        ...result,
        cleanedUrl: result.cleaned ? result.cleaned.toDataURL('image/png') : null,
        originalUrl: result.original.toDataURL(result.transparent ? 'image/png' : 'image/jpeg', 0.9),
      }
      photoView.value = result.cleaned && result.cleanedByDefault ? 'cleaned' : 'original'
      view.value = 'photo'
    })
    .catch((problem) => {
      // The message waits on the list of ways in, where the next try starts.
      error.value = errorFor(problem?.reason)
      view.value = 'choose'
    })
    .finally(() => {
      busy.value = false
    })
}

function usePhoto() {
  if (!photo.value) return
  const cleaned = photoView.value === 'cleaned' && photo.value.cleaned
  used = true
  emit('use', {
    image: cleaned ? photo.value.cleaned : photo.value.original,
    // The server is told whether the paper was taken away on the device.
    source: cleaned ? 'photo' : 'upload',
    remember: remember.value,
  })
}

// ---------------------------------------------------------------------------
// Made here

const details = reactive({
  name: '',
  idType: 'company',
  idNumber: '',
  address: '',
  shape: 'rect',
  color: STAMP_INKS[0].value,
  ...(props.initialDetails || {}),
})
const makerCanvas = ref(null)
const makerUrl = ref('')
let makerTimer = null
let fontReady = null

const previewLabel = computed(() => (makerUrl.value
  ? t('forms.signatureStamp.picker.maker.preview')
  : t('forms.signatureStamp.picker.maker.needsContent')))

function drawMade() {
  const canvas = renderStampCanvas(stampSpecFromDetails(details), { size: 900 })
  makerCanvas.value = canvas
  makerUrl.value = canvas ? canvas.toDataURL('image/png') : ''
}

watch(details, () => {
  if (view.value !== 'maker') return
  clearTimeout(makerTimer)
  makerTimer = setTimeout(drawMade, 90)
})

function openMaker() {
  error.value = ''
  forgotten.value = false
  view.value = 'maker'
  fontReady ||= loadStampFont()
  fontReady.then(() => {
    if (view.value === 'maker') drawMade()
  })
}

function onMakerEnter(event) {
  if (event.target?.tagName !== 'INPUT' || event.isComposing) return
  event.preventDefault()
  useMade()
}

function useMade() {
  clearTimeout(makerTimer)
  drawMade()
  if (!makerCanvas.value) return
  used = true
  emit('use', {
    image: makerCanvas.value,
    source: 'maker',
    remember: remember.value,
    details: { ...details },
  })
}

function backToChoose() {
  error.value = ''
  view.value = 'choose'
}

// ---------------------------------------------------------------------------
// Remembered on this device

function useRemembered() {
  if (!remembered.value) return
  busy.value = true
  imageFromDataUrl(remembered.value.image)
    .then((image) => {
      used = true
      emit('use', { image, source: 'remembered', remember: false })
    })
    .catch(() => {
      // A stored stamp that no longer opens is of no use to anyone.
      forgetStamp()
      remembered.value = null
      error.value = t('forms.signatureStamp.picker.errors.decode')
    })
    .finally(() => {
      busy.value = false
    })
}

function forgetRemembered() {
  lastForgotten.value = remembered.value
  forgetStamp()
  remembered.value = null
  forgotten.value = true
  focusHeading()
}

function undoForget() {
  const previous = lastForgotten.value
  lastForgotten.value = null
  forgotten.value = false
  if (!previous || !rememberStamp(previous.image)) {
    error.value = t('forms.signatureStamp.announce.rememberFailed')
    return
  }
  remembered.value = readRememberedStamp()
  focusHeading()
}

// ---------------------------------------------------------------------------
// Closing is not giving up: what was under way comes back next time.

if (props.draft) {
  const draft = props.draft
  if (draft.photo) {
    photo.value = draft.photo
    photoView.value = photoViews.includes(draft.photoView) ? draft.photoView : 'cleaned'
  }
  if (draft.details) Object.assign(details, draft.details)
  remember.value = Boolean(draft.remember)
  if (draft.view === 'photo' && photo.value) view.value = 'photo'
  else if (draft.view === 'maker') view.value = 'maker'
}

onMounted(() => {
  if (view.value === 'maker') {
    fontReady ||= loadStampFont()
    fontReady.then(() => {
      if (view.value === 'maker') drawMade()
    })
  }
})

onBeforeUnmount(() => {
  clearTimeout(makerTimer)
  emit('draft', used
    ? null
    : {
        view: view.value === 'processing' ? 'choose' : view.value,
        photo: photo.value,
        photoView: photoView.value,
        details: { ...details },
        remember: remember.value,
      })
})

defineExpose({
  focus: focusHeading,
  /** Escape steps back inside the picker first. True when it did. */
  back() {
    if (view.value === 'maker' || view.value === 'photo') {
      backToChoose()
      return true
    }
    return false
  },
})
</script>

<style scoped>
.stamp-source__option {
  display: flex;
  width: 100%;
  min-height: 4.5rem;
  align-items: center;
  gap: 0.75rem;
  border-radius: 12px;
  border: 1px solid var(--color-neutral-200);
  background: var(--color-white, #fff);
  padding: 0.75rem;
  text-align: start;
  cursor: pointer;
  transition: border-color 150ms ease, background-color 150ms ease, transform 120ms ease;
}

.dark .stamp-source__option {
  border-color: var(--color-neutral-700);
  background: var(--color-neutral-900);
}

@media (hover: hover) {
  .stamp-source__option:not(:disabled):hover {
    border-color: color-mix(in oklab, var(--color-form) 55%, var(--color-neutral-200));
  }
}

.stamp-source__option:not(:disabled):active {
  transform: scale(0.985);
}

.stamp-source__option:focus-visible {
  outline: 2px solid var(--color-form);
  outline-offset: 2px;
}

.stamp-source__option:disabled {
  opacity: 0.6;
  cursor: default;
}

.stamp-source__icon {
  display: inline-flex;
  width: 2.5rem;
  height: 2.5rem;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  border-radius: 8px;
  color: var(--color-form);
  background: color-mix(in oklab, var(--color-form) 12%, transparent);
}

.stamp-source__thumb {
  display: inline-flex;
  width: 4.5rem;
  height: 3rem;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  padding: 0.25rem;
  border-radius: 8px;
  background: #fff;
  box-shadow: inset 0 0 0 1px var(--color-neutral-200);
}

/* The result on paper, with a faint check where the paper was taken away. */
.stamp-source__paper {
  display: flex;
  height: clamp(9rem, 32vh, 15rem);
  align-items: center;
  justify-content: center;
  padding: 0.75rem;
  border-radius: 12px;
  background-color: #fff;
  color-scheme: light;
  box-shadow: inset 0 0 0 1px var(--color-neutral-200);
}

.stamp-source__paper.is-checker {
  background-image:
    linear-gradient(45deg, #f1f5f9 25%, transparent 25%),
    linear-gradient(-45deg, #f1f5f9 25%, transparent 25%),
    linear-gradient(45deg, transparent 75%, #f1f5f9 75%),
    linear-gradient(-45deg, transparent 75%, #f1f5f9 75%);
  background-size: 16px 16px;
  background-position: 0 0, 0 8px, 8px -8px, -8px 0;
}

.stamp-source__segmented {
  display: inline-flex;
  width: 100%;
  gap: 2px;
  padding: 2px;
  border-radius: 12px;
  background: var(--color-neutral-100);
}

.dark .stamp-source__segmented {
  background: var(--color-neutral-800);
}

.stamp-source__segment {
  display: inline-flex;
  min-height: 2.75rem;
  flex: 1 1 0;
  align-items: center;
  justify-content: center;
  gap: 0.375rem;
  padding: 0 0.75rem;
  border-radius: 10px;
  color: var(--color-neutral-700);
  cursor: pointer;
  transition: background-color 150ms ease, color 150ms ease, box-shadow 150ms ease;
}

.dark .stamp-source__segment {
  color: var(--color-neutral-200);
}

.stamp-source__segment.is-on {
  background: #fff;
  color: var(--color-neutral-900);
  box-shadow: var(--shadow-xs, 0 1px 2px rgba(15, 23, 42, 0.04)), 0 0 0 1px var(--color-neutral-200);
}

.dark .stamp-source__segment.is-on {
  background: var(--color-neutral-700);
  color: #fff;
  box-shadow: none;
}

.stamp-source__segment:has(input:focus-visible) {
  outline: 2px solid var(--color-form);
  outline-offset: 1px;
}

.stamp-source__ink {
  display: inline-flex;
  width: 2.75rem;
  height: 2.75rem;
  align-items: center;
  justify-content: center;
  border-radius: 999px;
  cursor: pointer;
}

.stamp-source__swatch {
  width: 1.75rem;
  height: 1.75rem;
  border-radius: 999px;
  box-shadow: inset 0 0 0 1px rgba(0, 0, 0, 0.15);
  transition: box-shadow 150ms ease, transform 150ms ease;
}

/* A dark ink on a dark sheet still shows its edge. */
.dark .stamp-source__swatch {
  box-shadow: inset 0 0 0 1px var(--color-neutral-500);
}

.stamp-source__ink.is-on .stamp-source__swatch {
  box-shadow: 0 0 0 2px #fff, 0 0 0 4px var(--color-neutral-800);
}

.dark .stamp-source__ink.is-on .stamp-source__swatch {
  box-shadow: 0 0 0 2px var(--color-neutral-900), 0 0 0 4px #fff;
}

.stamp-source__ink:has(input:focus-visible) {
  outline: 2px solid var(--color-form);
  outline-offset: 0;
}

@media (prefers-reduced-motion: reduce) {
  .stamp-source__option,
  .stamp-source__segment,
  .stamp-source__swatch {
    transition: none;
  }

  .stamp-source__option:not(:disabled):active {
    transform: none;
  }
}
</style>
