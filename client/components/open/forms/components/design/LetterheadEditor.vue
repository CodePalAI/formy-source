<template>
  <div
    class="space-y-3"
    data-testid="letterhead-editor"
  >
    <!--
      A letterhead saved while the plan included it stays saved after a
      downgrade; it just stops printing. Say so, offer the way back, and keep
      removing it one click away (removing is never gated).
    -->
    <UAlert
      v-if="locked && value"
      color="warning"
      variant="subtle"
      icon="i-heroicons-pause-circle"
      :title="t('brand.letterhead.dormant_title')"
      :description="t('brand.letterhead.dormant_body')"
      :actions="[
        { label: t('brand.letterhead.upgrade_cta'), color: 'warning', variant: 'solid', onClick: () => emit('upgrade') },
        { label: t('brand.letterhead.remove'), color: 'neutral', variant: 'ghost', onClick: () => setMode('none') },
      ]"
      data-testid="letterhead-dormant"
    />

    <PlanFeatureGate
      feature="remove_branding"
      scenario="remove_branding"
      :allowed="!locked"
      :workspace="planWorkspace"
      :label="t('brand.letterhead.title')"
      :upgrade-modal-title="t('brand.letterhead.upgrade_title')"
      :upgrade-modal-description="t('brand.letterhead.upgrade_description')"
    >
      <div class="space-y-3">
        <OptionSelectorInput
          :model-value="mode"
          :name="name"
          seamless
          :label="label"
          :options="modeOptions"
          :multiple="false"
          :columns="3"
          data-testid="letterhead-mode"
          @update:model-value="setMode"
        >
          <template
            v-if="$slots.label"
            #label
          >
            <slot name="label" />
          </template>
        </OptionSelectorInput>

        <!-- Composed: a header and a footer built from parts. -->
        <div
          v-if="mode === 'composed'"
          class="space-y-3"
        >
          <ToggleSwitchInput
            :model-value="composed.logo !== false"
            :name="`${name}_logo`"
            :label="t('brand.letterhead.composed_logo')"
            :help="logo ? '' : logoMissingHelp"
            @update:model-value="on => patchComposed({ logo: Boolean(on) })"
          />
          <TextInput
            :model-value="composed.name ?? ''"
            :name="`${name}_name`"
            :label="t('brand.letterhead.composed_name')"
            :placeholder="t('brand.letterhead.composed_name_placeholder')"
            :max-char-limit="LETTERHEAD_NAME_MAX"
            @update:model-value="text => patchComposed({ name: text ?? '' })"
          />
          <TextInput
            :model-value="composed.contact ?? ''"
            :name="`${name}_contact`"
            :label="t('brand.letterhead.composed_contact')"
            :placeholder="t('brand.letterhead.composed_contact_placeholder')"
            :help="t('brand.letterhead.composed_contact_help')"
            :max-char-limit="LETTERHEAD_CONTACT_MAX"
            @update:model-value="text => patchComposed({ contact: text ?? '' })"
          />
          <ToggleSwitchInput
            :model-value="composed.rule !== false"
            :name="`${name}_rule`"
            :label="t('brand.letterhead.composed_rule')"
            @update:model-value="on => patchComposed({ rule: Boolean(on) })"
          />
          <OptionSelectorInput
            :model-value="composed.align || 'start'"
            :name="`${name}_align`"
            seamless
            :label="t('brand.letterhead.composed_align')"
            :options="alignOptions"
            :multiple="false"
            :columns="3"
            @update:model-value="align => patchComposed({ align })"
          />
        </div>

        <!-- Artwork: the organisation's own paper, as an image or a PDF page. -->
        <div
          v-else-if="mode === 'artwork'"
          class="space-y-3"
        >
          <template v-if="value?.mode === 'artwork' && !replacing">
            <div class="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-ink-50 px-3 py-2 ring-1 ring-inset ring-ink-200/80">
              <span class="flex min-w-0 items-center gap-2 text-sm text-ink-700">
                <Icon
                  :name="value.source === 'pdf' ? 'i-heroicons-document-text' : 'i-heroicons-photo'"
                  class="size-4 shrink-0 text-ink-500"
                  aria-hidden="true"
                />
                {{ value.source === 'pdf' ? t('brand.letterhead.artwork_from_pdf') : t('brand.letterhead.artwork_from_image') }}
              </span>
              <span class="flex gap-1">
                <UButton
                  size="xs"
                  color="neutral"
                  variant="outline"
                  icon="i-lucide-file-up"
                  :label="t('brand.letterhead.replace')"
                  @click="replacing = true"
                />
                <UButton
                  size="xs"
                  color="neutral"
                  variant="ghost"
                  icon="i-heroicons-trash"
                  :label="t('brand.letterhead.remove')"
                  @click="setMode('none')"
                />
              </span>
            </div>
            <p
              v-if="pagesInLastFile > 1"
              class="text-xs leading-relaxed text-ink-600"
              role="status"
            >
              {{ t('brand.letterhead.artwork_multi_page', { count: pagesInLastFile }) }}
            </p>

            <fieldset class="space-y-2">
              <legend class="text-sm font-medium text-ink-800">
                {{ t('brand.letterhead.margins_title') }}
              </legend>
              <p class="text-xs leading-relaxed text-ink-500">
                {{ t('brand.letterhead.margins_help') }}
              </p>
              <SliderInput
                :model-value="value.margin_top"
                :name="`${name}_margin_top`"
                :label="t('brand.letterhead.margin_top')"
                :min-slider="LETTERHEAD_MARGIN_MIN"
                :max-slider="LETTERHEAD_MARGIN_MAX"
                :step-slider="1"
                @update:model-value="mm => patchArtwork({ margin_top: Number(mm) })"
              />
              <SliderInput
                :model-value="value.margin_bottom"
                :name="`${name}_margin_bottom`"
                :label="t('brand.letterhead.margin_bottom')"
                :min-slider="LETTERHEAD_MARGIN_MIN"
                :max-slider="LETTERHEAD_MARGIN_MAX"
                :step-slider="1"
                @update:model-value="mm => patchArtwork({ margin_bottom: Number(mm) })"
              />
              <SliderInput
                :model-value="value.margin_side"
                :name="`${name}_margin_side`"
                :label="t('brand.letterhead.margin_side')"
                :min-slider="LETTERHEAD_SIDE_MIN"
                :max-slider="LETTERHEAD_SIDE_MAX"
                :step-slider="1"
                @update:model-value="mm => patchArtwork({ margin_side: Number(mm) })"
              />
            </fieldset>
          </template>

          <template v-else>
            <BrandImageDrop
              accept="application/pdf,.pdf,image/png,image/jpeg,image/webp"
              icon="i-lucide-file-up"
              :title="t('brand.letterhead.artwork_upload')"
              :hint="t('brand.letterhead.artwork_hint')"
              :state="uploadState"
              :busy-label="busyLabel"
              :error="uploadError"
              @file="onArtworkFile"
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
      </div>
    </PlanFeatureGate>
  </div>
</template>

<script setup>
import PlanFeatureGate from '~/components/app/PlanFeatureGate.vue'
import BrandImageDrop from './BrandImageDrop.vue'
import {
  LETTERHEAD_CONTACT_MAX,
  LETTERHEAD_MARGIN_MAX,
  LETTERHEAD_MARGIN_MIN,
  LETTERHEAD_NAME_MAX,
  LETTERHEAD_SIDE_MAX,
  LETTERHEAD_SIDE_MIN,
  normalizeLetterhead,
} from '~/lib/forms/letterhead.js'
import { prepareLetterheadArtwork, uploadBrandAsset } from '~/lib/forms/brand-images.js'

const props = defineProps({
  modelValue: { type: Object, default: null },
  name: { type: String, default: 'letterhead' },
  label: { type: String, default: '' },
  /** The logo a composed letterhead would carry (the form's, or the brand's). */
  logo: { type: String, default: '' },
  /** Where an author adds a logo, said when there is none. */
  logoMissingHelp: { type: String, default: '' },
  /** Prefilled organisation name for a new composed letterhead. */
  defaultName: { type: String, default: '' },
  /** Reading direction of the printed page, for the alignment words. */
  rtl: { type: Boolean, default: true },
  /** The owner's plan does not include a letterhead (`remove_branding`). */
  locked: { type: Boolean, default: false },
  planWorkspace: { type: Object, default: undefined },
})

const emit = defineEmits(['update:modelValue', 'upgrade'])
const { t } = useI18n()

const value = computed(() => normalizeLetterhead(props.modelValue))

/*
  Typed text is kept as typed (a trailing space included, or the next word
  could never be started); the renderers tidy it when they print.
*/
const composed = computed(() => (props.modelValue?.mode === 'composed' ? props.modelValue : {}))

const pendingMode = ref(null)
const replacing = ref(false)
const mode = computed(() => pendingMode.value ?? value.value?.mode ?? 'none')

watch(() => JSON.stringify(value.value), () => {
  pendingMode.value = null
  replacing.value = false
})

// Switching kinds and back within a visit brings back what was there.
const remembered = { composed: null, artwork: null }

const modeOptions = computed(() => [
  { name: 'none', label: t('brand.letterhead.mode_none'), icon: 'i-lucide-ban' },
  { name: 'composed', label: t('brand.letterhead.mode_composed'), icon: 'i-lucide-panel-top' },
  { name: 'artwork', label: t('brand.letterhead.mode_artwork'), icon: 'i-lucide-file-image' },
])

const alignOptions = computed(() => {
  const startIcon = props.rtl ? 'i-lucide-align-right' : 'i-lucide-align-left'
  const endIcon = props.rtl ? 'i-lucide-align-left' : 'i-lucide-align-right'
  return [
    { name: 'start', icon: startIcon, tooltip: props.rtl ? t('brand.letterhead.align_right') : t('brand.letterhead.align_left') },
    { name: 'center', icon: 'i-lucide-align-center', tooltip: t('brand.letterhead.align_center') },
    { name: 'end', icon: endIcon, tooltip: props.rtl ? t('brand.letterhead.align_left') : t('brand.letterhead.align_right') },
  ]
})

const commit = next => emit('update:modelValue', next)

const setMode = (next) => {
  if (next !== 'none' && props.locked) {
    emit('upgrade')
    return
  }
  if (value.value) remembered[value.value.mode] = props.modelValue
  replacing.value = false
  if (next === 'none') {
    pendingMode.value = null
    commit(null)
    return
  }
  if (next === 'composed') {
    pendingMode.value = null
    commit(remembered.composed || {
      mode: 'composed',
      logo: true,
      name: props.defaultName || '',
      contact: '',
      rule: true,
      align: 'start',
    })
    return
  }
  if (remembered.artwork) {
    pendingMode.value = null
    commit(remembered.artwork)
    return
  }
  pendingMode.value = 'artwork'
}

const patchComposed = (patch) => {
  const base = props.modelValue?.mode === 'composed'
    ? props.modelValue
    : { mode: 'composed', logo: true, name: '', contact: '', rule: true, align: 'start' }
  commit({ ...base, ...patch })
}

const patchArtwork = (patch) => {
  if (value.value?.mode !== 'artwork') return
  commit({ ...value.value, ...patch })
}

/*
  Upload: the browser lays the file onto an A4 sheet (the first page, for a
  PDF), measures where its artwork ends, and stores the sheet as an image.
*/
const uploadState = ref('idle')
const uploadError = ref('')
const busyLabel = ref('')
const pagesInLastFile = ref(0)
let uploadToken = 0

const onArtworkFile = (file) => {
  const token = ++uploadToken
  uploadState.value = 'busy'
  uploadError.value = ''
  busyLabel.value = t('brand.letterhead.artwork_preparing')
  prepareLetterheadArtwork(file)
    .then((prepared) => {
      if (token !== uploadToken) return null
      busyLabel.value = t('brand.letterhead.artwork_uploading')
      return uploadBrandAsset(prepared.blob, 'letterhead').then(url => ({ ...prepared, url }))
    })
    .then((result) => {
      if (!result || token !== uploadToken) return
      uploadState.value = 'idle'
      pendingMode.value = null
      replacing.value = false
      pagesInLastFile.value = result.pageCount
      commit({
        mode: 'artwork',
        image: result.url,
        source: result.source,
        ...result.margins,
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
