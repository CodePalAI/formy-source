<template>
  <div
    ref="host"
    class="stamp-composer"
    :class="{ 'is-inline': inline }"
  >
    <!--
      A signature given before (the signer is changing an earlier response):
      it is shown as it was kept, and only replaced when they ask.
    -->
    <div
      v-if="stored"
      class="stamp-composer__stored"
    >
      <div class="stamp-composer__plate">
        <img
          v-if="storedImage"
          :src="storedImage"
          :alt="t('forms.signatureStamp.stored.alt')"
          class="stamp-composer__plate-image"
        >
        <span
          v-else
          class="text-sm text-neutral-600"
        >{{ t('forms.signatureStamp.stored.title') }}</span>
      </div>
      <UButton
        color="neutral"
        variant="outline"
        class="min-h-11"
        icon="i-lucide-pen-line"
        :disabled="disabled"
        :label="t('forms.signatureStamp.stored.replace')"
        @click="startOver"
      />
    </div>

    <template v-else>
      <!--
        On a phone the field shows what was made, and opens the paper on the
        whole screen: there the finger draws without scrolling the form, and
        the stamp has room to be moved.
      -->
      <button
        v-if="!inline"
        ref="opener"
        type="button"
        class="stamp-composer__card"
        :class="[cardClass, `is-${status}`]"
        :disabled="disabled"
        :aria-invalid="ariaInvalid"
        :aria-describedby="describedBy"
        :aria-label="cardLabel"
        @click="open"
      >
        <span class="stamp-composer__plate">
          <img
            v-if="preview"
            :src="preview"
            alt=""
            class="stamp-composer__plate-image"
          >
          <span
            v-else
            class="stamp-composer__placeholder text-sm"
          >
            <UIcon
              :name="mode === 'required' ? 'i-lucide-stamp' : 'i-lucide-signature'"
              class="size-7"
              aria-hidden="true"
            />
            <span>{{ mode === 'required' ? t('forms.signatureStamp.card.emptyRequired') : t('forms.signatureStamp.card.emptyOptional') }}</span>
          </span>
        </span>
        <span class="stamp-composer__card-foot text-sm">
          <span
            class="stamp-composer__status"
            :class="`is-${status}`"
          >
            <UIcon
              :name="statusIcon"
              class="size-4 shrink-0"
              aria-hidden="true"
            />
            <span>{{ statusText }}</span>
          </span>
          <span class="stamp-composer__card-action">
            {{ preview ? t('forms.signatureStamp.card.edit') : t('forms.signatureStamp.overlay.open') }}
            <UIcon
              name="i-lucide-chevron-left"
              class="size-4 ltr:rotate-180"
              aria-hidden="true"
            />
          </span>
        </span>
      </button>

      <Teleport
        to="body"
        :disabled="inline"
      >
        <Transition
          name="stamp-overlay"
          :duration="{ enter: 320, leave: 220 }"
        >
          <div
            v-if="inline || isOpen"
            ref="surface"
            class="stamp-composer__surface"
            :class="{ 'is-overlay': !inline, 'dark': !inline && overlayDark }"
            :style="inline ? undefined : overlayStyle"
            :dir="inline ? undefined : overlayDir"
            :role="inline ? undefined : 'dialog'"
            :aria-modal="inline ? undefined : 'true'"
            :aria-labelledby="inline ? undefined : titleId"
            @keydown="onSurfaceKeydown"
          >
            <FocusScope
              as-child
              :loop="!inline"
              :trapped="!inline"
              @mount-auto-focus="onOverlayMountFocus"
              @unmount-auto-focus="onOverlayUnmountFocus"
            >
              <div class="stamp-composer__panel">
                <header
                  v-if="!inline"
                  class="stamp-composer__bar"
                >
                  <h2
                    :id="titleId"
                    ref="overlayTitle"
                    tabindex="-1"
                    class="stamp-composer__title text-base font-semibold"
                  >
                    {{ label || t('forms.signatureStamp.title') }}
                  </h2>
                  <!-- Quiet: everything is kept, and the way forward is below. -->
                  <UButton
                    color="neutral"
                    variant="ghost"
                    class="min-h-11 shrink-0 px-3"
                    icon="i-lucide-x"
                    :label="t('forms.signatureStamp.overlay.close')"
                    @click="close"
                  />
                </header>

                <div
                  class="stamp-composer__workspace"
                  :class="{ 'is-picking': view === 'source' }"
                >
                  <div
                    v-if="view === 'sheet'"
                    class="stamp-composer__top"
                  >
                    <div
                      role="radiogroup"
                      class="stamp-composer__layers"
                      :aria-label="t('forms.signatureStamp.layers.label')"
                      :aria-invalid="inline ? ariaInvalid : undefined"
                      :aria-describedby="inline ? describedBy : undefined"
                    >
                      <button
                        v-for="option in layerOptions"
                        :key="option.name"
                        :ref="el => (layerButtons[option.name] = el)"
                        type="button"
                        role="radio"
                        class="stamp-composer__layer text-sm font-medium"
                        :class="{ 'is-active': layer === option.name }"
                        :aria-checked="layer === option.name ? 'true' : 'false'"
                        :tabindex="layer === option.name ? 0 : -1"
                        :disabled="disabled"
                        @click="setLayer(option.name)"
                        @keydown="onLayerKeydown"
                      >
                        <UIcon
                          :name="option.done ? 'i-lucide-circle-check' : 'i-lucide-circle-dashed'"
                          class="size-4 shrink-0"
                          :class="option.done ? 'text-form' : 'text-neutral-400 dark:text-neutral-500'"
                          aria-hidden="true"
                        />
                        <span>{{ option.label }}</span>
                        <span class="sr-only">{{ option.state }}</span>
                      </button>
                    </div>
                    <p
                      :id="hintId"
                      class="stamp-composer__hint text-sm"
                    >
                      {{ hint }}
                    </p>
                  </div>

                  <div class="stamp-composer__stage">
                    <StampSourcePicker
                      v-if="view === 'source'"
                      ref="picker"
                      :allow-remember="allowRemember"
                      :initial-details="makerDetails"
                      :draft="pickerDraft"
                      :accent="formAccent"
                      @use="onUse"
                      @cancel="closePicker"
                      @draft="pickerDraft = $event"
                    />
                    <StampSheet
                      v-else
                      ref="sheet"
                      :class="{ 'is-invalid': invalid }"
                      :stamp="stamp"
                      :signature-image="signatureImage"
                      :strokes="strokes"
                      :basis="basis"
                      :active-layer="layer"
                      :disabled="disabled"
                      :pad-label="t('forms.signatureInput.padLabel')"
                      @size="onSheetSize"
                      @placement="onPlacement"
                      @strokes="onStrokes"
                      @done="onLayerDone"
                      @remove="onLayerRemove"
                    >
                      <template #empty>
                        <!-- On a phone the same step is the button under the
                             thumb; this one is for the eye and the finger. -->
                        <button
                          v-if="layer === 'stamp' && !stamp"
                          type="button"
                          class="stamp-composer__add"
                          :disabled="disabled"
                          :tabindex="inline ? undefined : -1"
                          :aria-hidden="inline ? undefined : 'true'"
                          @click="openPicker"
                        >
                          <UIcon
                            name="i-lucide-stamp"
                            class="size-6"
                            aria-hidden="true"
                          />
                          <span class="text-base font-medium">{{ t('forms.signatureStamp.empty.addStamp') }}</span>
                          <span class="text-xs text-neutral-600">{{ t('forms.signatureStamp.empty.addStampHelp') }}</span>
                        </button>
                        <span
                          v-else-if="layer === 'signature' && !hasSignature && !stamp"
                          class="stamp-composer__guide text-sm"
                          style="pointer-events: none"
                          aria-hidden="true"
                        >{{ t('forms.signatureStamp.empty.signHere') }}</span>
                      </template>
                    </StampSheet>
                  </div>

                  <p
                    v-if="view === 'sheet' && !inline"
                    class="stamp-composer__turn-tip text-xs"
                  >
                    <UIcon
                      name="i-lucide-smartphone"
                      class="size-4 shrink-0 rotate-90"
                      aria-hidden="true"
                    />
                    {{ t('forms.signatureStamp.overlay.rotateTip') }}
                  </p>

                  <div
                    v-if="view === 'sheet' && !disabled"
                    class="stamp-composer__tools"
                  >
                    <template v-if="layer === 'stamp' && stamp">
                      <div
                        v-if="inline"
                        role="group"
                        class="stamp-composer__nudges"
                        :aria-label="t('forms.signatureStamp.controls.stampLabel')"
                      >
                        <UButton
                          v-for="nudge in nudges"
                          :key="nudge.name"
                          color="neutral"
                          variant="outline"
                          square
                          class="min-h-10 min-w-10 justify-center"
                          :icon="nudge.icon"
                          :aria-label="nudge.label"
                          :title="nudge.label"
                          @click="nudgeStamp(nudge.name)"
                        />
                      </div>
                      <div class="stamp-composer__actions">
                        <!-- Fingers move the stamp on the paper; the exact
                             steps wait one tap away, each with its name. -->
                        <UButton
                          v-if="!inline"
                          color="neutral"
                          variant="ghost"
                          :class="toolButtonClass"
                          :ui="toolButtonUi"
                          icon="i-lucide-sliders-horizontal"
                          :aria-expanded="fineOpen ? 'true' : 'false'"
                          :aria-controls="fineId"
                          :label="t('forms.signatureStamp.controls.fineAdjust')"
                          @click="fineOpen = !fineOpen"
                        />
                        <UButton
                          color="neutral"
                          variant="ghost"
                          :class="toolButtonClass"
                          :ui="toolButtonUi"
                          icon="i-lucide-undo-2"
                          :disabled="!history.stamp"
                          :label="t('forms.signatureStamp.controls.undo')"
                          @click="undo"
                        />
                        <UButton
                          color="neutral"
                          variant="ghost"
                          :class="toolButtonClass"
                          :ui="toolButtonUi"
                          icon="i-lucide-replace"
                          :label="t('forms.signatureStamp.controls.replace')"
                          @click="openPicker"
                        />
                        <UButton
                          color="neutral"
                          variant="ghost"
                          :class="toolButtonClass"
                          :ui="toolButtonUi"
                          icon="i-lucide-trash-2"
                          :label="t('forms.signatureStamp.controls.remove')"
                          @click="removeStamp"
                        />
                      </div>
                      <div
                        v-if="!inline && fineOpen"
                        :id="fineId"
                        role="group"
                        class="stamp-composer__fine"
                        :aria-label="t('forms.signatureStamp.controls.stampLabel')"
                      >
                        <UButton
                          v-for="(nudge, index) in nudges"
                          :key="nudge.name"
                          color="neutral"
                          variant="outline"
                          class="min-h-11 justify-center"
                          :class="{ 'col-span-full': index === nudges.length - 1 }"
                          :icon="nudge.icon"
                          :label="nudge.label"
                          @click="nudgeStamp(nudge.name)"
                        />
                      </div>
                      <UButton
                        v-if="inline"
                        color="form"
                        :class="['ms-auto min-h-11', formAccent.textClass]"
                        :style="formAccent.style"
                        trailing-icon="i-lucide-pen-line"
                        :label="t('forms.signatureStamp.controls.signOver')"
                        @click="setLayer('signature', { focus: true })"
                      />
                    </template>

                    <template v-else-if="layer === 'stamp'">
                      <UButton
                        v-if="history.stamp"
                        color="neutral"
                        variant="ghost"
                        class="min-h-11"
                        icon="i-lucide-undo-2"
                        :label="t('forms.signatureStamp.controls.undo')"
                        @click="undo"
                      />
                      <UButton
                        v-if="mode !== 'required'"
                        color="neutral"
                        variant="ghost"
                        class="min-h-11"
                        :label="t('forms.signatureStamp.controls.withoutStamp')"
                        @click="setLayer('signature', { focus: true })"
                      />
                    </template>

                    <template v-else>
                      <div class="stamp-composer__actions">
                        <UButton
                          color="neutral"
                          variant="ghost"
                          :class="toolButtonClass"
                          :ui="toolButtonUi"
                          icon="i-lucide-undo-2"
                          :disabled="!history.signature"
                          :label="t('forms.signatureStamp.controls.undo')"
                          @click="undo"
                        />
                        <UButton
                          color="neutral"
                          variant="ghost"
                          :class="toolButtonClass"
                          :ui="toolButtonUi"
                          icon="i-lucide-eraser"
                          :disabled="!hasSignature"
                          :label="t('forms.signatureStamp.controls.clear')"
                          @click="clearSignature"
                        />
                        <template v-if="allowSignatureUpload">
                          <input
                            ref="signatureFile"
                            type="file"
                            class="hidden"
                            accept="image/png,image/jpeg,image/webp,image/heic,image/heif"
                            @change="onSignatureFile"
                          >
                          <UButton
                            color="neutral"
                            variant="ghost"
                            :class="toolButtonClass"
                            :icon="signatureBusy ? 'i-lucide-loader-circle' : 'i-lucide-image-plus'"
                            :ui="{ ...toolButtonUi, leadingIcon: signatureBusy ? 'animate-spin motion-reduce:animate-none' : '' }"
                            :disabled="signatureBusy"
                            :label="signatureBusy ? t('forms.signatureStamp.controls.preparingImage') : t('forms.signatureStamp.controls.uploadSignature')"
                            @click="pickSignatureFile"
                          />
                        </template>
                      </div>
                      <UButton
                        v-if="!stamp && (inline || primaryAction.kind !== 'addStamp')"
                        color="neutral"
                        variant="outline"
                        class="ms-auto min-h-11"
                        icon="i-lucide-stamp"
                        :label="t('forms.signatureStamp.controls.addStamp')"
                        @click="addStampFromSignature"
                      />
                    </template>
                  </div>

                  <p
                    v-if="problem"
                    class="stamp-composer__problem text-sm"
                    role="alert"
                  >
                    <UIcon
                      name="i-lucide-circle-alert"
                      class="mt-0.5 size-4 shrink-0"
                      aria-hidden="true"
                    />
                    <span>{{ problem }}</span>
                  </p>

                  <!-- One way forward, always in the same place under the
                       thumb, naming the next step. -->
                  <div
                    v-if="!inline && view === 'sheet' && !disabled"
                    class="stamp-composer__action"
                  >
                    <UButton
                      :color="primaryAction.strong ? 'form' : 'neutral'"
                      :variant="primaryAction.strong ? 'solid' : 'outline'"
                      size="xl"
                      :class="['min-h-13 w-full justify-center', primaryAction.strong && formAccent.textClass]"
                      :style="primaryAction.strong ? formAccent.style : undefined"
                      :icon="primaryAction.icon"
                      :trailing-icon="primaryAction.trailingIcon"
                      :label="primaryAction.label"
                      @click="runPrimary"
                    />
                  </div>
                </div>
              </div>
            </FocusScope>
          </div>
        </Transition>
      </Teleport>

      <p
        v-if="problem && !inline && !isOpen"
        class="stamp-composer__problem stamp-composer__problem--card text-sm"
        role="alert"
      >
        <UIcon
          name="i-lucide-circle-alert"
          class="mt-0.5 size-4 shrink-0"
          aria-hidden="true"
        />
        <span>{{ problem }}</span>
      </p>
    </template>

    <p
      class="sr-only"
      aria-live="polite"
      aria-atomic="true"
    >
      {{ announcement }}
    </p>
  </div>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, shallowRef, useId, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { FocusScope } from 'reka-ui'
import { useScrollLock } from '@vueuse/core'
import StampSheet from './StampSheet.vue'
import StampSourcePicker from './StampSourcePicker.vue'
import { clampPlacement, defaultPlacement, samePlacement, SHEET_RATIO } from '~/lib/stamps/placement.js'
import { EXPORT_WIDTH, exportSheet, scaleStrokes } from '~/lib/stamps/stampComposite.js'
import { readStampFile } from '~/lib/stamps/cleanStampPhoto.js'
import { rememberedCopy, rememberStamp } from '~/lib/stamps/rememberedStamp.js'
import { filledControlTheme } from '~/lib/forms/readable-text.js'

const props = defineProps({
  /** 'optional' or 'required'. */
  mode: { type: String, default: 'optional' },
  /** The field's answer: the composite, a stored signature, or nothing. */
  modelValue: { type: [String, Object], default: null },
  /** What the signer had arranged before this field was last on screen. */
  restore: { type: Object, default: null },
  disabled: { type: Boolean, default: false },
  label: { type: String, default: '' },
  invalid: { type: Boolean, default: false },
  ariaInvalid: { type: [String, Boolean], default: undefined },
  ariaDescribedby: { type: String, default: undefined },
  /** The themed box the field draws around its control. */
  cardClass: { type: [String, Array, Object], default: '' },
  compositeWidth: { type: Number, default: EXPORT_WIDTH },
  allowRemember: { type: Boolean, default: true },
  allowSignatureUpload: { type: Boolean, default: true },
})

const emit = defineEmits([
  // ({ value, entry }): the field's answer, and the stamp sent beside it.
  'change',
  // (snapshot): everything arranged so far, kept while the field is off screen.
  'state',
  // (type, meta): a step for the signing record.
  'journey',
])

const { t } = useI18n()
const uid = useId()
const titleId = `stamp-title-${uid}`
const hintId = `stamp-hint-${uid}`
const fineId = `stamp-fine-${uid}`

const host = ref(null)
const surface = ref(null)
const opener = ref(null)
const overlayTitle = ref(null)
const sheet = ref(null)
const picker = ref(null)
const signatureFile = ref(null)
const layerButtons = { stamp: null, signature: null }

// ---------------------------------------------------------------------------
// What is on the paper

const stamp = shallowRef(null)
const signatureImage = shallowRef(null)
const strokes = shallowRef([])
const basis = ref(0)
const layer = ref(props.mode === 'required' ? 'stamp' : 'signature')
const view = ref('sheet')
const makerDetails = ref(null)
// Whatever was under way in the picker when it closed: a photo already
// cleaned, details half typed. Closing is not the same as giving up.
const pickerDraft = shallowRef(null)
const fineOpen = ref(false)
const preview = ref('')
const sheetSize = reactive({ w: 0, h: 0 })
const problem = ref('')
const announcement = ref('')
const signatureBusy = ref(false)

const HISTORY_LIMIT = 50
const past = { stamp: [], signature: [] }
const history = reactive({ stamp: 0, signature: 0 })

const hasSignature = computed(() => Boolean(signatureImage.value)
  || strokes.value.some(group => group?.points?.length))
const hasStamp = computed(() => Boolean(stamp.value))

const status = computed(() => {
  if (hasStamp.value && hasSignature.value) return 'ready'
  if (hasStamp.value) return 'needs-signature'
  if (hasSignature.value) return props.mode === 'required' ? 'needs-stamp' : 'ready'
  return 'empty'
})

const statusText = computed(() => {
  switch (status.value) {
    case 'ready':
      return hasStamp.value ? t('forms.signatureStamp.status.ready') : t('forms.signatureStamp.status.signedOnly')
    case 'needs-signature':
      return t('forms.signatureStamp.status.needsSignature')
    case 'needs-stamp':
      return t('forms.signatureStamp.status.needsStamp')
    default:
      return props.mode === 'required' ? t('forms.signatureStamp.status.emptyRequired') : t('forms.signatureStamp.status.emptyOptional')
  }
})

const statusIcon = computed(() => {
  if (status.value === 'ready') return 'i-lucide-circle-check'
  if (status.value === 'empty') return 'i-lucide-pen-line'
  return 'i-lucide-circle-alert'
})

const cardLabel = computed(() => [
  props.label || t('forms.signatureStamp.title'),
  statusText.value,
  preview.value ? t('forms.signatureStamp.card.edit') : t('forms.signatureStamp.overlay.open'),
].join('. '))

const describedBy = computed(() => [props.ariaDescribedby].filter(Boolean).join(' ') || undefined)

const layerOptions = computed(() => [
  {
    name: 'stamp',
    label: t('forms.signatureStamp.layers.stamp'),
    done: hasStamp.value,
    state: hasStamp.value ? t('forms.signatureStamp.layers.stampAdded') : t('forms.signatureStamp.layers.stampMissing'),
  },
  {
    name: 'signature',
    label: t('forms.signatureStamp.layers.signature'),
    done: hasSignature.value,
    state: hasSignature.value ? t('forms.signatureStamp.layers.signatureAdded') : t('forms.signatureStamp.layers.signatureMissing'),
  },
])

// Whether the hand holding the device is a finger: the words for moving a
// stamp differ.
const coarse = ref(false)

const hint = computed(() => {
  if (layer.value === 'stamp') {
    if (!stamp.value) return t('forms.signatureStamp.hints.addStamp')
    return coarse.value ? t('forms.signatureStamp.hints.placeTouch') : t('forms.signatureStamp.hints.placePointer')
  }
  if (signatureImage.value) return t('forms.signatureStamp.hints.signatureImage')
  if (hasSignature.value) return t('forms.signatureStamp.hints.signed')
  return stamp.value ? t('forms.signatureStamp.hints.signOver') : t('forms.signatureStamp.hints.sign')
})

const nudges = computed(() => [
  { name: 'smaller', icon: 'i-lucide-minus', label: t('forms.signatureStamp.controls.smaller') },
  { name: 'larger', icon: 'i-lucide-plus', label: t('forms.signatureStamp.controls.larger') },
  { name: 'turnLeft', icon: 'i-lucide-rotate-ccw', label: t('forms.signatureStamp.controls.turnLeft') },
  { name: 'turnRight', icon: 'i-lucide-rotate-cw', label: t('forms.signatureStamp.controls.turnRight') },
  { name: 'center', icon: 'i-lucide-locate-fixed', label: t('forms.signatureStamp.controls.center') },
])

// The full screen sheet's one button at the bottom: the step that comes next.
// Strong while there is a next step, or once everything is in place.
const primaryAction = computed(() => {
  const addStamp = { kind: 'addStamp', label: t('forms.signatureStamp.controls.addStamp'), icon: 'i-lucide-stamp', strong: true }
  if (layer.value === 'stamp') {
    if (!stamp.value) return addStamp
    return { kind: 'signOver', label: t('forms.signatureStamp.controls.signOver'), trailingIcon: 'i-lucide-pen-line', strong: true }
  }
  if (!stamp.value && props.mode === 'required' && hasSignature.value) return addStamp
  return { kind: 'done', label: t('forms.signatureStamp.overlay.done'), icon: 'i-lucide-check', strong: status.value === 'ready' }
})

function runPrimary() {
  const kind = primaryAction.value.kind
  if (kind === 'addStamp') openPicker()
  else if (kind === 'signOver') setLayer('signature', { focus: true })
  else close()
}

// ---------------------------------------------------------------------------
// A signature kept from before

const stored = ref(typeof props.modelValue === 'string' && props.modelValue !== '' && !props.modelValue.startsWith('data:'))
const storedImage = computed(() => {
  const value = props.modelValue
  if (typeof value !== 'string') return null
  return /^(https?:)?\/\//.test(value) || value.startsWith('/') ? value : null
})

function startOver() {
  stored.value = false
  send(null, null)
  layer.value = props.mode === 'required' ? 'stamp' : 'signature'
  if (!inline.value) nextTick(open)
}

// ---------------------------------------------------------------------------
// History, one list per layer

function remember(name, entry) {
  past[name].push(entry)
  if (past[name].length > HISTORY_LIMIT) past[name].shift()
  history[name] = past[name].length
}

function signatureSnapshot() {
  return { strokes: strokes.value, basis: basis.value, signatureImage: signatureImage.value }
}

function undo() {
  const name = layer.value
  if (!past[name].length) return
  const previous = past[name].pop()
  history[name] = past[name].length
  if (name === 'stamp') {
    stamp.value = previous
  } else {
    strokes.value = previous.strokes
    basis.value = previous.basis
    signatureImage.value = previous.signatureImage
  }
  changed()
  say(t('forms.signatureStamp.announce.undone'))
}

// ---------------------------------------------------------------------------
// The answer

let exportTimer = null
let exportPending = false
let lastSent

function space() {
  if (sheetSize.w) return { w: sheetSize.w, h: sheetSize.h }
  const w = basis.value || 600
  return { w, h: w / SHEET_RATIO }
}

// The strokes are kept in pixels of the sheet they were drawn on, so the
// answer is drawn in that space.
function exportSpace() {
  if (basis.value) return { w: basis.value, h: basis.value / SHEET_RATIO }
  return space()
}

function send(value, entry) {
  lastSent = value
  emit('change', { value, entry })
}

function snapshot() {
  return {
    stamp: stamp.value,
    signatureImage: signatureImage.value,
    strokes: strokes.value,
    basis: basis.value,
    layer: layer.value,
    makerDetails: makerDetails.value,
    preview: preview.value,
    drawnRecorded,
    past: { stamp: [...past.stamp], signature: [...past.signature] },
  }
}

function changed() {
  problem.value = ''
  exportPending = true
  emit('state', snapshot())
  clearTimeout(exportTimer)
  // Drawn while the signer pauses, not on every pen lift: a phone takes a
  // moment to encode the images, and that moment should not land mid-stroke.
  exportTimer = setTimeout(runExport, 450)
}

function runExport() {
  clearTimeout(exportTimer)
  exportTimer = null
  if (!exportPending) return
  exportPending = false
  if (!stamp.value && !hasSignature.value) {
    preview.value = ''
    send(null, null)
    emit('state', snapshot())
    return
  }
  const area = exportSpace()
  let result
  try {
    result = exportSheet({
      sheet: area,
      stamp: stamp.value,
      strokes: scaleStrokes(strokes.value, basis.value || area.w, area.w),
      signatureImage: signatureImage.value,
      compositeWidth: props.compositeWidth,
    })
  } catch (error) {
    console.error('[SignatureStampComposer] export failed', error)
    // What the signer arranged stays on the paper; only the answer is missing.
    problem.value = t('forms.signatureStamp.errors.exportFailed')
    preview.value = ''
    send(null, null)
    return
  }
  preview.value = result.value || ''
  // A stamp with nothing signed over it is not an answer yet; the stamp is
  // still sent, so the form can say what is missing.
  send(hasSignature.value ? result.value : null, result.entry)
  emit('state', snapshot())
}

/** Make the answer now, if anything changed since it was last made. */
function flush() {
  if (exportPending) runExport()
}

// ---------------------------------------------------------------------------
// The sheet

function onSheetSize(size) {
  sheetSize.w = size.w
  sheetSize.h = size.h
}

function onPlacement(name, placement) {
  if (name === 'stamp' && stamp.value) {
    remember('stamp', stamp.value)
    stamp.value = { ...stamp.value, placement }
  } else if (name === 'signature' && signatureImage.value) {
    remember('signature', signatureSnapshot())
    signatureImage.value = { ...signatureImage.value, placement }
  } else {
    return
  }
  changed()
  sayPlacement(name, placement)
}

function onStrokes(next, width) {
  remember('signature', signatureSnapshot())
  strokes.value = next
  basis.value = width
  changed()
}

function onLayerDone(name) {
  if (name === 'stamp') setLayer('signature', { focus: true })
}

function onLayerRemove(name) {
  if (name === 'stamp') removeStamp()
  else clearSignature()
}

function setLayer(name, { focus = false } = {}) {
  if (props.disabled) return
  view.value = 'sheet'
  layer.value = name
  emit('state', snapshot())
  if (focus) nextTick(() => layerButtons[name]?.focus?.({ preventScroll: true }))
}

function onLayerKeydown(event) {
  const keys = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']
  if (!keys.includes(event.key)) return
  event.preventDefault()
  const next = layer.value === 'stamp' ? 'signature' : 'stamp'
  setLayer(next, { focus: true })
}

function nudgeStamp(kind) {
  if (!stamp.value) return
  const current = stamp.value.placement
  const changes = {
    smaller: { w: current.w / 1.1 },
    larger: { w: current.w * 1.1 },
    turnLeft: { rotation: current.rotation - 5 },
    turnRight: { rotation: current.rotation + 5 },
    center: { x: 0.5, y: 0.5 },
  }
  const next = clampPlacement({ ...current, ...changes[kind] }, stamp.value.aspect, space())
  if (samePlacement(next, current)) {
    say(t('forms.signatureStamp.announce.limit'))
    return
  }
  onPlacement('stamp', next)
}

function removeStamp() {
  if (!stamp.value) return
  remember('stamp', stamp.value)
  stamp.value = null
  changed()
  say(t('forms.signatureStamp.announce.stampRemoved'))
  nextTick(() => layerButtons.stamp?.focus?.({ preventScroll: true }))
}

function clearSignature() {
  if (!hasSignature.value) return
  remember('signature', signatureSnapshot())
  strokes.value = []
  signatureImage.value = null
  changed()
  if (drawnRecorded) {
    drawnRecorded = false
    emit('journey', 'signature_cleared', null)
  }
  say(t('forms.signatureStamp.announce.signatureCleared'))
}

// ---------------------------------------------------------------------------
// Getting a stamp

function openPicker() {
  if (props.disabled) return
  layer.value = 'stamp'
  view.value = 'source'
  nextTick(() => picker.value?.focus?.())
}

function closePicker() {
  view.value = 'sheet'
  nextTick(() => {
    if (stamp.value) sheet.value?.focusLayer('stamp')
    else layerButtons.stamp?.focus?.({ preventScroll: true })
  })
}

function addStampFromSignature() {
  openPicker()
}

function sizeOf(image) {
  return {
    width: image.naturalWidth || image.width || 1,
    height: image.naturalHeight || image.height || 1,
  }
}

function onUse({ image, source, remember: keep, details }) {
  const { width, height } = sizeOf(image)
  const aspect = width / height
  const url = typeof image.toDataURL === 'function' ? image.toDataURL('image/png') : image.src
  const area = space()
  const previous = stamp.value
  let placement = defaultPlacement(aspect, area)
  if (previous) {
    // A stamp put in place of another goes where that one was, at its tilt.
    placement = clampPlacement({ ...placement, x: previous.placement.x, y: previous.placement.y, rotation: previous.placement.rotation }, aspect, area)
  }
  remember('stamp', previous)
  stamp.value = { url, image, aspect, placement, source }
  if (details) makerDetails.value = details
  if (keep && props.allowRemember && typeof image.toDataURL === 'function') {
    if (!rememberStamp(rememberedCopy(image))) say(t('forms.signatureStamp.announce.rememberFailed'))
  }
  view.value = 'sheet'
  layer.value = 'stamp'
  changed()
  say(t(previous ? 'forms.signatureStamp.announce.stampReplaced' : 'forms.signatureStamp.announce.stampAdded'))
  nextTick(() => sheet.value?.focusLayer('stamp'))
}

// ---------------------------------------------------------------------------
// An image of a signature, for whoever cannot draw one here

function pickSignatureFile() {
  problem.value = ''
  if (!signatureFile.value) return
  signatureFile.value.value = ''
  signatureFile.value.click()
}

function onSignatureFile(event) {
  const file = event.target?.files?.[0]
  if (!file) return
  signatureBusy.value = true
  readStampFile(file)
    .then((result) => {
      // Without the paper, so it does not cover the stamp beneath it.
      const image = result.cleaned || result.original
      const aspect = image.width / image.height
      remember('signature', signatureSnapshot())
      strokes.value = []
      signatureImage.value = {
        url: image.toDataURL('image/png'),
        image,
        aspect,
        placement: defaultPlacement(aspect, space()),
      }
      changed()
      say(t('forms.signatureStamp.announce.signatureImageAdded'))
      nextTick(() => sheet.value?.focusLayer('signature'))
    })
    .catch((error) => {
      const known = ['svg', 'type', 'too_large', 'decode']
      problem.value = t(`forms.signatureStamp.picker.errors.${known.includes(error?.reason) ? error.reason : 'decode'}`)
    })
    .finally(() => {
      signatureBusy.value = false
    })
}

// ---------------------------------------------------------------------------
// Words for whoever is listening

let sayTimer = null
let placementTimer = null

function say(text) {
  clearTimeout(sayTimer)
  // Emptied first, so the same words said twice are heard twice.
  announcement.value = ''
  sayTimer = setTimeout(() => {
    announcement.value = text
  }, 60)
}

function sayPlacement(name, placement) {
  clearTimeout(placementTimer)
  placementTimer = setTimeout(() => {
    say(t('forms.signatureStamp.sheet.state', {
      width: Math.round(placement.w * 100),
      rotation: Math.round(placement.rotation),
    }))
  }, 450)
}

// ---------------------------------------------------------------------------
// Inline, or on the whole screen

const inline = ref(false)
// On the phone paper held upright the tools are one row of equal cells, the
// icon over its name, so none is left alone on a second line.
const toolButtonClass = computed(() => (inline.value
  ? 'min-h-11'
  : 'min-h-11 portrait:min-h-14 portrait:flex-col portrait:justify-start portrait:gap-1 portrait:px-1 portrait:pt-2 portrait:text-xs'))
const toolButtonUi = computed(() => (inline.value ? {} : { label: 'portrait:whitespace-normal portrait:text-center' }))
const isOpen = ref(false)
const overlayStyle = ref({})
const overlayDir = ref(undefined)
const overlayDark = ref(false)
const scrollLock = useScrollLock(import.meta.client ? document.body : null)
let wideQuery = null
let coarseQuery = null

const THEME_VARIABLES = ['--form-color', '--color-form', '--font-family', '--form-text-scale']
const FORM_SHADES = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950]

// A button filled with the form's colour looks like the form's own submit
// button, in light and dark alike: deepened until a white label reads on it,
// or a dark label on a colour too pale for that (lib/forms/readable-text.js).
const formColor = ref(null)
const formAccent = computed(() => filledControlTheme(formColor.value))

function readFormColor() {
  if (!host.value || typeof getComputedStyle === 'undefined') return
  formColor.value = getComputedStyle(host.value).getPropertyValue('--form-color').trim() || null
}

// The overlay is drawn outside the form, so it takes the form's colour, font
// and direction with it.
function captureTheme() {
  const element = host.value
  if (!element || typeof getComputedStyle === 'undefined') return
  const computed = getComputedStyle(element)
  const style = {}
  for (const name of [...THEME_VARIABLES, ...FORM_SHADES.map(shade => `--color-form-${shade}`)]) {
    const value = computed.getPropertyValue(name)
    if (value && value.trim()) style[name] = value.trim()
  }
  overlayStyle.value = style
  overlayDir.value = computed.direction === 'ltr' ? 'ltr' : 'rtl'
  overlayDark.value = Boolean(element.closest('.dark'))
  formColor.value = style['--form-color'] || null
}

function open() {
  if (props.disabled || inline.value) return
  captureTheme()
  // Closed in the middle of making or cleaning a stamp: back to it.
  if (['maker', 'photo'].includes(pickerDraft.value?.view)) view.value = 'source'
  isOpen.value = true
  scrollLock.value = true
  watchBack()
}

function close() {
  if (view.value === 'source') view.value = 'sheet'
  unwatchBack()
  flush()
  isOpen.value = false
  scrollLock.value = false
}

// The phone's back gesture steps back inside the sheet, then closes it, the
// way Escape does, instead of leaving the form. Where the browser offers no
// way to hear it, the sheet's own buttons remain.
let closeWatcher = null

function watchBack() {
  if (closeWatcher || typeof window === 'undefined' || typeof window.CloseWatcher !== 'function') return
  try {
    closeWatcher = new window.CloseWatcher()
  } catch {
    closeWatcher = null
    return
  }
  closeWatcher.onclose = () => {
    closeWatcher = null
    if (!isOpen.value) return
    if (view.value === 'source') {
      if (!picker.value?.back?.()) closePicker()
      watchBack()
      return
    }
    close()
  }
}

function unwatchBack() {
  const watcher = closeWatcher
  closeWatcher = null
  watcher?.destroy?.()
}

// Inline, the form keeps its own focus; the full screen sheet takes it and
// gives it back to the field when it closes.
function onOverlayMountFocus(event) {
  event.preventDefault()
  if (inline.value) return
  nextTick(() => overlayTitle.value?.focus?.({ preventScroll: true }))
}

function onOverlayUnmountFocus(event) {
  event.preventDefault()
  if (inline.value) return
  nextTick(() => opener.value?.focus?.({ preventScroll: true }))
}

function onSurfaceKeydown(event) {
  if (event.key !== 'Escape') return
  if (view.value === 'source') {
    event.preventDefault()
    event.stopPropagation()
    if (!picker.value?.back?.()) closePicker()
    return
  }
  if (!inline.value) {
    event.preventDefault()
    event.stopPropagation()
    close()
  }
}

function syncLayout() {
  const wasInline = inline.value
  inline.value = Boolean(wideQuery?.matches)
  coarse.value = Boolean(coarseQuery?.matches)
  if (inline.value && isOpen.value) {
    isOpen.value = false
    scrollLock.value = false
    unwatchBack()
  }
  if (wasInline && !inline.value) flush()
}

// Whatever was arranged is made into the answer before anything reads it:
// a press anywhere outside the field (the submit button, Next, another
// field) or the field losing focus.
function onOutsidePress(event) {
  if (!exportPending) return
  const target = event.target
  if (host.value?.contains(target) || surface.value?.contains(target)) return
  flush()
}

// ---------------------------------------------------------------------------
// The signing record

let drawnRecorded = false
let recording = false

watch(() => stamp.value?.url ?? null, (url, previousUrl) => {
  if (!recording) return
  if (url && url !== previousUrl) emit('journey', 'stamp_applied', { source: stamp.value.source })
  else if (!url && previousUrl) emit('journey', 'stamp_removed', null)
})

watch(hasSignature, (has) => {
  if (!recording || !has || drawnRecorded) return
  drawnRecorded = true
  emit('journey', 'signature_drawn', null)
})

// A new response (the form was reset) starts on clean paper.
watch(() => props.modelValue, (value) => {
  if (value === lastSent) return
  if ((value === null || value === '' || value === undefined) && (stamp.value || hasSignature.value || stored.value)) {
    reset()
  }
})

function reset() {
  clearTimeout(exportTimer)
  exportPending = false
  recording = false
  stamp.value = null
  signatureImage.value = null
  strokes.value = []
  basis.value = 0
  preview.value = ''
  problem.value = ''
  stored.value = false
  past.stamp = []
  past.signature = []
  history.stamp = 0
  history.signature = 0
  drawnRecorded = false
  view.value = 'sheet'
  pickerDraft.value = null
  fineOpen.value = false
  layer.value = props.mode === 'required' ? 'stamp' : 'signature'
  lastSent = null
  emit('state', null)
  nextTick(() => {
    recording = true
  })
}

// ---------------------------------------------------------------------------
// Coming back to the field

function restoreFrom(saved) {
  stamp.value = saved.stamp || null
  signatureImage.value = saved.signatureImage || null
  strokes.value = saved.strokes || []
  basis.value = saved.basis || 0
  layer.value = saved.layer || layer.value
  makerDetails.value = saved.makerDetails || null
  preview.value = saved.preview || ''
  drawnRecorded = Boolean(saved.drawnRecorded)
  past.stamp = [...(saved.past?.stamp || [])]
  past.signature = [...(saved.past?.signature || [])]
  history.stamp = past.stamp.length
  history.signature = past.signature.length
}

if (props.restore) {
  restoreFrom(props.restore)
  lastSent = props.modelValue ?? null
} else if (typeof props.modelValue === 'string' && props.modelValue.startsWith('data:')) {
  // A picture with nothing behind it: whoever made it is gone, and it cannot
  // be sent without its layers.
  lastSent = props.modelValue
  exportPending = true
}

onMounted(() => {
  if (typeof window !== 'undefined' && window.matchMedia) {
    wideQuery = window.matchMedia('(min-width: 640px) and (hover: hover) and (pointer: fine)')
    coarseQuery = window.matchMedia('(pointer: coarse)')
    syncLayout()
    wideQuery.addEventListener?.('change', syncLayout)
    coarseQuery.addEventListener?.('change', syncLayout)
  }
  document.addEventListener('pointerdown', onOutsidePress, true)
  document.addEventListener('focusin', onOutsidePress, true)
  readFormColor()
  if (exportPending) runExport()
  nextTick(() => {
    recording = true
  })
})

onBeforeUnmount(() => {
  wideQuery?.removeEventListener?.('change', syncLayout)
  coarseQuery?.removeEventListener?.('change', syncLayout)
  document.removeEventListener('pointerdown', onOutsidePress, true)
  document.removeEventListener('focusin', onOutsidePress, true)
  flush()
  clearTimeout(exportTimer)
  clearTimeout(sayTimer)
  clearTimeout(placementTimer)
  unwatchBack()
  if (isOpen.value) scrollLock.value = false
})

// Takes the signer to the field: the paper on a desktop, the card on a phone.
function focus() {
  const target = inline.value
    ? (layerButtons[layer.value] || layerButtons.stamp)
    : opener.value
  const still = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches
  target?.scrollIntoView?.({ block: 'center', behavior: still ? 'auto' : 'smooth' })
  target?.focus?.({ preventScroll: true })
}

defineExpose({
  flush,
  reset,
  open,
  focus,
  status,
})
</script>

<style scoped>
.stamp-composer {
  width: 100%;
}

/* The phone card: what was made, on paper, and a way in. */
.stamp-composer__card {
  display: flex;
  width: 100%;
  flex-direction: column;
  flex-wrap: nowrap;
  align-items: stretch;
  gap: 10px;
  padding: 10px;
  text-align: start;
  cursor: pointer;
  border-style: solid;
  transition: transform 160ms cubic-bezier(0.2, 0, 0, 1), box-shadow 160ms cubic-bezier(0.2, 0, 0, 1);
  -webkit-tap-highlight-color: transparent;
}

.stamp-composer__card:active:not(:disabled) {
  transform: scale(0.985);
}

.stamp-composer__card:focus-visible {
  outline: 2px solid var(--color-form);
  outline-offset: 2px;
}

.stamp-composer__card:disabled {
  cursor: not-allowed;
}

.stamp-composer__plate {
  display: flex;
  aspect-ratio: 5 / 2;
  width: 100%;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  border-radius: 8px;
  /* Paper in both themes: the answer is ink, and it prints on white. */
  background: #fff;
  box-shadow: 0 0 0 1px var(--color-neutral-200);
  color-scheme: light;
}

.stamp-composer__plate-image {
  display: block;
  max-width: 100%;
  max-height: 100%;
  object-fit: contain;
}

.stamp-composer__placeholder {
  display: flex;
  max-width: 28ch;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  padding: 12px;
  text-align: center;
  line-height: 1.4;
  color: var(--color-neutral-600);
}

.stamp-composer__card-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding-inline: 2px;
}

.stamp-composer__status {
  display: inline-flex;
  min-width: 0;
  align-items: center;
  gap: 6px;
  color: var(--color-neutral-600);
}

.stamp-composer__status.is-ready {
  color: var(--color-neutral-800);
}

.stamp-composer__status.is-ready :deep(.iconify),
.stamp-composer__status.is-ready > :first-child {
  color: var(--color-form);
}

.stamp-composer__status.is-needs-signature,
.stamp-composer__status.is-needs-stamp {
  color: var(--color-amber-800);
}

.stamp-composer__card-action {
  display: inline-flex;
  flex-shrink: 0;
  align-items: center;
  gap: 2px;
  font-weight: 500;
  color: var(--color-form);
}

.dark .stamp-composer__status {
  color: var(--color-neutral-300);
}

.dark .stamp-composer__status.is-ready {
  color: var(--color-neutral-100);
}

.dark .stamp-composer__status.is-needs-signature,
.dark .stamp-composer__status.is-needs-stamp {
  color: var(--color-amber-300);
}

.stamp-composer__stored {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 10px;
}

.stamp-composer__stored .stamp-composer__plate {
  max-width: 420px;
  padding: 8px;
}

/* The full screen sheet, and the same parts inline on a desktop. */
.stamp-composer__surface.is-overlay {
  position: fixed;
  inset: 0;
  z-index: 70;
  display: flex;
  flex-direction: column;
  /* The paper is white, so the table under it is not. */
  background: var(--color-surface-sunken, #f2f6fb);
  font-family: var(--font-family, inherit);
  overscroll-behavior: contain;
  padding:
    env(safe-area-inset-top, 0px)
    env(safe-area-inset-right, 0px)
    env(safe-area-inset-bottom, 0px)
    env(safe-area-inset-left, 0px);
}

.dark .stamp-composer__surface.is-overlay,
.stamp-composer__surface.is-overlay.dark {
  background: var(--color-notion-dark);
  color: var(--color-neutral-100);
}

.stamp-composer__panel {
  display: flex;
  min-height: 0;
  flex: 1;
  flex-direction: column;
}

.stamp-composer__bar {
  display: flex;
  min-height: 60px;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 8px 16px;
  border-bottom: 1px solid var(--color-neutral-200);
}

.dark .stamp-composer__bar {
  border-bottom-color: var(--color-neutral-800);
}

.stamp-composer__title {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  outline: none;
  /* The sheet's own ink, light or dark, not the base heading colour. */
  color: inherit;
}

.stamp-composer__workspace {
  display: grid;
  grid-template-areas:
    "top"
    "stage"
    "tip"
    "tools"
    "problem";
  gap: 12px;
}

.is-overlay .stamp-composer__workspace {
  min-height: 0;
  flex: 1;
  grid-template-areas:
    "top"
    "stage"
    "tip"
    "tools"
    "problem"
    "action";
  align-content: start;
  overflow-y: auto;
  padding: 16px;
  overscroll-behavior: contain;
}

.stamp-composer__top {
  grid-area: top;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 8px;
}

.stamp-composer__layers {
  display: inline-flex;
  gap: 2px;
  padding: 4px;
  border-radius: 12px;
  background: var(--color-neutral-100);
  box-shadow: inset 0 0 0 1px var(--color-neutral-200);
}

.is-overlay .stamp-composer__layers {
  background: color-mix(in oklab, var(--color-neutral-200) 70%, transparent);
  box-shadow: none;
}

.dark .stamp-composer__layers {
  background: var(--color-neutral-800);
  box-shadow: inset 0 0 0 1px var(--color-neutral-700);
}

.stamp-composer__layer {
  display: inline-flex;
  min-height: 44px;
  min-width: 96px;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 0 16px;
  border-radius: 8px;
  color: var(--color-neutral-700);
  transition: background-color 160ms cubic-bezier(0.2, 0, 0, 1), color 160ms cubic-bezier(0.2, 0, 0, 1), box-shadow 160ms cubic-bezier(0.2, 0, 0, 1);
}

.stamp-composer__layer:active:not(:disabled) {
  transform: scale(0.97);
}

.stamp-composer__layer.is-active {
  background: #fff;
  color: var(--color-neutral-900);
  box-shadow: var(--shadow-sm), 0 0 0 1px var(--color-neutral-200);
}

.dark .stamp-composer__layer {
  color: var(--color-neutral-300);
}

.dark .stamp-composer__layer.is-active {
  background: var(--color-neutral-700);
  color: #fff;
  box-shadow: none;
}

.stamp-composer__layer:focus-visible {
  outline: 2px solid var(--color-form);
  outline-offset: 2px;
}

.stamp-composer__hint {
  min-height: 1.25rem;
  line-height: 1.45;
  color: var(--color-neutral-600);
}

.is-overlay .stamp-composer__hint {
  min-height: 2.9em;
}

/* A larger sheet lifts a little more off the table. */
.is-overlay .stamp-composer__stage :deep(.stamp-sheet) {
  box-shadow: 0 0 0 1px var(--color-stroke-strong), var(--shadow-md);
}

.dark .stamp-composer__hint {
  color: var(--color-neutral-300);
}

.stamp-composer__stage {
  grid-area: stage;
  min-width: 0;
}

.stamp-composer__stage :deep(.stamp-sheet.is-invalid) {
  box-shadow: 0 0 0 2px var(--color-red-500);
}

.stamp-composer__add {
  display: inline-flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  padding: 14px 22px;
  border-radius: 12px;
  border: 1px dashed var(--color-neutral-400);
  background: #fff;
  color: var(--color-neutral-800);
  cursor: pointer;
  transition: transform 140ms cubic-bezier(0.2, 0, 0, 1), border-color 140ms cubic-bezier(0.2, 0, 0, 1);
}

.stamp-composer__add:hover:not(:disabled) {
  border-color: var(--color-form);
}

.stamp-composer__add:active:not(:disabled) {
  transform: scale(0.97);
}

.stamp-composer__add:focus-visible {
  outline: 2px solid var(--color-form);
  outline-offset: 2px;
}

.stamp-composer__guide {
  align-self: flex-end;
  margin-bottom: 8%;
  padding: 0 4px 2px;
  min-width: 40%;
  border-bottom: 1px solid var(--color-neutral-300);
  text-align: center;
  color: var(--color-neutral-400);
}

.stamp-composer__turn-tip {
  grid-area: tip;
  display: none;
  align-items: center;
  gap: 6px;
  color: var(--color-neutral-500);
}

@media (orientation: portrait) and (max-width: 639px) {
  .stamp-composer__turn-tip {
    display: flex;
  }
}

.stamp-composer__tools {
  grid-area: tools;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 12px;
}

.stamp-composer__nudges {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.stamp-composer__actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 2px;
}

/* The exact steps, each with its name, two by two and "to the middle" alone. */
.stamp-composer__fine {
  display: grid;
  width: 100%;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

.stamp-composer__action {
  grid-area: action;
  padding-top: 4px;
}

.stamp-composer__problem {
  grid-area: problem;
  display: flex;
  align-items: flex-start;
  gap: 6px;
  color: var(--color-red-700);
}

.dark .stamp-composer__problem {
  color: var(--color-red-300);
}

.stamp-composer__problem--card {
  margin-top: 8px;
}

/* A phone held upright: the steps, the paper and its tools stay together at
   the top, where the paper never moves, and the way forward waits at the
   bottom under the thumb. */
@media (orientation: portrait) {
  .is-overlay .stamp-composer__workspace:not(.is-picking) {
    grid-template-areas:
      "top"
      "stage"
      "tip"
      "tools"
      "problem"
      "."
      "action";
    grid-template-rows: auto auto auto auto auto minmax(0, 1fr) auto;
    align-content: stretch;
  }

  .is-overlay .stamp-composer__actions {
    display: grid;
    width: 100%;
    grid-auto-columns: minmax(0, 1fr);
    grid-auto-flow: column;
    /* Equal cells, icons on one line even when a label wraps. */
    align-items: stretch;
    gap: 4px;
  }
}

/* A phone on its side: the paper takes the height, the tools sit beside it,
   and the way forward ends that column level with the paper's foot. */
@media (orientation: landscape) and (max-height: 540px) {
  .is-overlay .stamp-composer__workspace:not(.is-picking) {
    grid-template-columns: min(calc((100dvh - 60px - 32px - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px)) * 2.5), 64vw) minmax(0, 1fr);
    grid-template-areas:
      "stage top"
      "stage tools"
      "stage problem"
      "stage action";
    grid-template-rows: auto auto auto minmax(0, 1fr);
    align-items: start;
    column-gap: 20px;
  }

  .is-overlay .stamp-composer__action {
    align-self: end;
  }

  .is-overlay .stamp-composer__bar {
    min-height: 52px;
    padding-block: 4px;
  }
}

/* Comes up from below and goes back down the same way, a little faster. */
.stamp-overlay-enter-active {
  transition: opacity 220ms cubic-bezier(0.2, 0, 0, 1), transform 320ms cubic-bezier(0.32, 0.72, 0, 1);
}

.stamp-overlay-leave-active {
  transition: opacity 180ms cubic-bezier(0.4, 0, 1, 1), transform 220ms cubic-bezier(0.4, 0, 1, 1);
}

.stamp-overlay-enter-from,
.stamp-overlay-leave-to {
  opacity: 0;
  transform: translateY(24px);
}

.is-inline .stamp-overlay-enter-active,
.is-inline .stamp-overlay-leave-active {
  transition: none;
}

@media (prefers-reduced-motion: reduce) {
  .stamp-overlay-enter-active,
  .stamp-overlay-leave-active {
    transition: opacity 160ms linear;
  }

  .stamp-overlay-enter-from,
  .stamp-overlay-leave-to {
    transform: none;
  }

  .stamp-composer__card,
  .stamp-composer__layer,
  .stamp-composer__add {
    transition: none;
  }

  .stamp-composer__card:active:not(:disabled),
  .stamp-composer__layer:active:not(:disabled),
  .stamp-composer__add:active:not(:disabled) {
    transform: none;
  }
}

@media (forced-colors: active) {
  .stamp-composer__layer.is-active {
    outline: 2px solid CanvasText;
  }
}
</style>
