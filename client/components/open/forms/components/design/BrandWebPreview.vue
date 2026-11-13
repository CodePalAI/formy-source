<template>
  <!--
    The public page, small: the page background with the logo on it and the
    solid card the questions sit on, the title in the brand's font and the
    button in its colour. The background is the public form's own layer
    (FormPageBackground) and the card takes the same legibility edge. It is
    laid out at a phone's width and scaled to the panel, so every size in it
    is a real one.
  -->
  <figure
    class="space-y-2"
    data-testid="brand-web-preview"
  >
    <figcaption :class="caption ? 'text-xs font-medium text-ink-600' : 'sr-only'">
      {{ t('brand.workspace.preview_web') }}
    </figcaption>
    <div
      ref="stage"
      class="overflow-hidden rounded-lg ring-1 ring-inset ring-ink-200/70"
      role="img"
      :aria-label="t('brand.workspace.preview_web_aria')"
    >
      <div
        class="relative isolate overflow-hidden bg-white"
        :style="{ width: `${PAGE_WIDTH}px`, height: `${PAGE_HEIGHT}px`, zoom: scale }"
        aria-hidden="true"
      >
        <FormPageBackground
          v-if="background"
          :background="background"
        />
        <div
          class="absolute inset-x-10 top-6"
          :style="{ fontFamily }"
          :dir="rtl ? 'rtl' : 'ltr'"
        >
          <!-- On the page, above the card, as the public form draws it; on a
               dark background it sits on a light plate. -->
          <img
            v-if="logo"
            :src="logo"
            alt=""
            class="mb-3 h-9 w-auto max-w-[50%] object-contain"
            :class="[
              background ? '' : 'mx-2',
              logoOnPlate ? 'rounded-md bg-white p-1 shadow-sm ring-1 ring-neutral-950/5' : '',
            ]"
            data-testid="brand-web-preview-logo"
          >
          <div :class="background ? ['rounded-2xl bg-white p-6 shadow-sm ring-1', cardRing] : 'px-2'">
            <p class="truncate text-lg font-semibold leading-snug text-neutral-900">
              {{ title }}
            </p>
            <div class="mt-4 space-y-3">
              <div
                v-for="label in fieldLabels"
                :key="label"
              >
                <p class="truncate text-sm font-medium text-neutral-700">
                  {{ label }}
                </p>
                <div class="mt-1.5 h-9 rounded-lg bg-white ring-1 ring-inset ring-neutral-300" />
              </div>
            </div>
            <div
              class="mt-5 inline-flex h-9 items-center rounded-lg px-5 text-sm font-semibold"
              :style="{ backgroundColor: color, color: buttonInk }"
            >
              {{ t('forms.buttons.submit') }}
            </div>
          </div>
        </div>
      </div>
    </div>
  </figure>
</template>

<script setup>
import FormPageBackground from '~/components/open/forms/FormPageBackground.vue'
import { curatedFontStack, curatedFormFont } from '~/lib/forms/form-typography.js'
import { contrastRatio, formPageBackground, normalizeHex, pageBackgroundCardRing, pageBackgroundTone } from '~/lib/forms/page-background.js'
import { DEFAULT_FORM_COLOR } from '~/lib/forms/workspace-brand.js'

const props = defineProps({
  /** The form as respondents see it (brand applied). */
  form: { type: Object, required: true },
  /** Off where a control around the preview already names it. */
  caption: { type: Boolean, default: true },
})

const PAGE_WIDTH = 400
const PAGE_HEIGHT = 380

const { t } = useI18n()

const rtl = computed(() => props.form.layout_rtl !== false)
const background = computed(() => formPageBackground(props.form))
const cardRing = computed(() => pageBackgroundCardRing(background.value))
const logo = computed(() => props.form.logo_picture || '')
const logoOnPlate = computed(() => Boolean(logo.value) && pageBackgroundTone(background.value) === 'dark')
const title = computed(() => props.form.title || '')
const color = computed(() => normalizeHex(props.form.color) || DEFAULT_FORM_COLOR)
const buttonInk = computed(() => (contrastRatio(color.value, '#ffffff') >= 3 ? '#ffffff' : '#111827'))
const fontFamily = computed(() => curatedFontStack(curatedFormFont(props.form.font_family) || curatedFormFont(null)))
const fieldLabels = computed(() => (props.form.properties || []).slice(0, 2).map(field => field.name))

const stage = ref(null)
const scale = ref(0.6)
let observer = null

function measure() {
  const width = stage.value?.clientWidth || 0
  if (width > 0) scale.value = Math.min(1, width / PAGE_WIDTH)
}

onMounted(() => {
  measure()
  if (typeof ResizeObserver !== 'undefined' && stage.value) {
    observer = new ResizeObserver(measure)
    observer.observe(stage.value)
  }
})

onBeforeUnmount(() => {
  observer?.disconnect()
  observer = null
})
</script>
