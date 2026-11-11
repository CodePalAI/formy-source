<template>
  <!--
    The page behind a form: a colour, a gradient or a photo
    (`settings.page_background`, lib/forms/page-background.js). Decoration
    only, so it is hidden from assistive technology and never takes a click.

    The layer spans the whole form, but what it paints lives in a viewport one
    screen tall that sticks while the page scrolls: a long form keeps the same
    gradient and the same crop of the photo all the way down, the way
    `background-attachment: fixed` would if iOS honoured it. The layer is
    absolutely positioned, so nothing about it can shift the layout, and its
    own colour (a photo's measured average) is what shows until the photo has
    loaded.
  -->
  <div
    class="formy-page-background"
    :style="layerStyle"
    aria-hidden="true"
    data-testid="form-page-background"
    :data-background-type="background.type"
  >
    <div
      class="formy-page-background__viewport"
      :style="viewportStyle"
    >
      <img
        v-if="imageAttrs"
        ref="imageEl"
        :src="imageAttrs.src"
        :srcset="imageAttrs.srcset"
        :sizes="imageAttrs.sizes"
        :style="imageAttrs.style"
        class="formy-page-background__image"
        :class="{ 'is-loaded': loaded }"
        alt=""
        decoding="async"
        @load="loaded = true"
        @error="loaded = false"
      >
      <div
        v-if="overlayColor"
        class="formy-page-background__overlay"
        :style="{ backgroundColor: overlayColor }"
      />
    </div>
    <!-- Dark mode dims whatever the author picked to about the darkness of
         Formy's own dark page (pageBackgroundDarkVeil). -->
    <div
      v-if="darkVeil > 0"
      class="formy-page-background__veil hidden dark:block"
      :style="{ backgroundColor: `rgb(0 0 0 / ${darkVeil})` }"
    />
  </div>
</template>

<script setup>
import { computed, onMounted, ref, watch } from 'vue'
import {
  pageBackgroundDarkVeil,
  pageBackgroundImageAttrs,
  pageBackgroundLayerStyle,
  pageBackgroundOverlayColor,
} from '~/lib/forms/page-background.js'

const props = defineProps({
  // A normalized background (`normalizePageBackground`).
  background: { type: Object, required: true },
})

const imageEl = ref(null)
const loaded = ref(false)

const layerStyle = computed(() => {
  const style = pageBackgroundLayerStyle(props.background) || {}
  return style.backgroundColor ? { backgroundColor: style.backgroundColor } : {}
})

const viewportStyle = computed(() => {
  const style = pageBackgroundLayerStyle(props.background) || {}
  return style.backgroundImage ? { backgroundImage: style.backgroundImage } : {}
})

const imageAttrs = computed(() => pageBackgroundImageAttrs(props.background))
const overlayColor = computed(() => pageBackgroundOverlayColor(props.background))
const darkVeil = computed(() => pageBackgroundDarkVeil(props.background))

// A server-rendered photo can finish loading before hydration attaches the
// `load` listener; without this check it would stay transparent for good.
const syncLoaded = () => {
  const img = imageEl.value
  loaded.value = Boolean(img && img.complete && img.naturalWidth > 0)
}

onMounted(syncLoaded)
watch(() => imageAttrs.value?.src, () => {
  loaded.value = false
  if (import.meta.client) requestAnimationFrame(syncLoaded)
})
</script>

<style scoped>
.formy-page-background {
  position: absolute;
  inset: 0;
  z-index: -1;
  overflow: clip;
  pointer-events: none;
}

.formy-page-background__viewport {
  position: sticky;
  top: 0;
  height: 100vh;
  /* The large viewport: no resize, and no repaint, as a phone's toolbars
     slide away while the respondent scrolls. */
  height: 100lvh;
  max-height: 100%;
  overflow: hidden;
  background-position: center;
  background-size: cover;
}

.formy-page-background__image {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  opacity: 0;
  transition: opacity 420ms cubic-bezier(0.16, 1, 0.3, 1);
}

.formy-page-background__image.is-loaded {
  opacity: 1;
}

.formy-page-background__overlay {
  position: absolute;
  inset: 0;
}

.formy-page-background__veil {
  position: absolute;
  inset: 0;
}

@media (prefers-reduced-motion: reduce) {
  .formy-page-background__image {
    transition: none;
  }
}
</style>
