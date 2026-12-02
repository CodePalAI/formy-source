<template>
  <component
    :is="zoomable ? 'button' : 'div'"
    :type="zoomable ? 'button' : null"
    class="contract-page"
    :class="{ 'contract-page--button': zoomable }"
    :style="{ aspectRatio: `${page.width || 210} / ${page.height || 297}` }"
    :aria-label="zoomable ? t('employees.portal.contract.open_page', { number: page.number, total }) : null"
    @click="zoomable && emit('open')"
  >
    <img
      v-if="!failed"
      :src="page.image_url"
      :alt="zoomable ? '' : t('employees.portal.contract.page_alt', { number: page.number, total })"
      :width="page.width || null"
      :height="page.height || null"
      :loading="eager ? 'eager' : 'lazy'"
      :fetchpriority="eager ? 'high' : null"
      decoding="async"
      class="contract-page__image"
      draggable="false"
      @error="onError"
    >
    <span
      v-else
      class="contract-page__missing"
    >
      {{ t('employees.portal.contract.page_failed') }}
    </span>
    <!-- Spots are in the document's own coordinates (fractions from its top
         left), so they are placed with physical left/top: the page image is
         not mirrored in RTL and neither are the places on it. -->
    <span
      v-for="spot in spots"
      :key="`${spot.key}-${spot.x}-${spot.y}`"
      class="contract-page__value"
      aria-hidden="true"
      :style="spotStyle(spot)"
    ><bdi>{{ spot.value }}</bdi></span>
    <span
      v-if="zoomable"
      class="contract-page__zoom"
      aria-hidden="true"
    >
      <UIcon
        name="i-heroicons-magnifying-glass-plus-20-solid"
        class="size-5"
      />
    </span>
  </component>
</template>

<script setup>
/**
 * One page of the hire's contract as the real document: the page image with
 * their values laid over the blanks in a "filled" highlight. The values'
 * size follows the box (container query units), so the page reads the same
 * at any width and in the zoomed view.
 */
import { ref, watch } from 'vue'

const props = defineProps({
  page: { type: Object, required: true },
  spots: { type: Array, default: () => [] },
  total: { type: Number, default: 1 },
  eager: { type: Boolean, default: false },
  zoomable: { type: Boolean, default: false },
})

const emit = defineEmits(['open', 'broken'])
const { t } = useI18n()
const failed = ref(false)

watch(() => props.page.image_url, () => {
  failed.value = false
})

function onError() {
  failed.value = true
  emit('broken')
}

function percent(value) {
  const number = Math.min(1, Math.max(0, Number(value) || 0))
  return `${(number * 100).toFixed(3)}%`
}

function spotStyle(spot) {
  const ratio = (Number(props.page.height) || 297) / (Number(props.page.width) || 210)
  const height = Math.max(0.008, Number(spot.h) || 0.02)
  const font = Math.min(height * ratio * 100 * 0.62, 3.2)
  return {
    left: percent(spot.x),
    top: percent(spot.y),
    width: percent(Math.max(0.02, Number(spot.w) || 0.1)),
    height: percent(height),
    fontSize: `max(7px, ${font.toFixed(3)}cqw)`,
  }
}
</script>

<style scoped>
.contract-page {
  position: relative;
  display: block;
  inline-size: 100%;
  overflow: hidden;
  border: 1px solid var(--color-edge);
  border-radius: var(--radius-md);
  background: #fff;
  box-shadow: var(--shadow-sm);
  container-type: inline-size;
}

.contract-page--button {
  cursor: zoom-in;
  -webkit-tap-highlight-color: transparent;
  transition: transform var(--dur-fast) var(--ease-out), box-shadow var(--dur-fast) var(--ease-out);
}

.contract-page--button:active {
  transform: scale(0.99);
  box-shadow: var(--shadow-xs);
}

.contract-page__image {
  display: block;
  inline-size: 100%;
  block-size: 100%;
  object-fit: contain;
  user-select: none;
}

.contract-page__missing {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
  color: var(--color-ink-600);
  font-size: var(--text-base);
  text-align: center;
}

.contract-page__value {
  position: absolute;
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  padding-inline: 0.4cqw;
  border-radius: 0.5cqw;
  background: color-mix(in oklab, var(--color-brand-100) 88%, transparent);
  box-shadow: inset 0 -0.25cqw 0 var(--color-brand-500);
  color: var(--color-brand-800);
  font-weight: var(--weight-semibold);
  line-height: 1;
  white-space: nowrap;
  pointer-events: none;
}

.contract-page__zoom {
  position: absolute;
  inset-block-end: 10px;
  inset-inline-start: 10px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  inline-size: 36px;
  block-size: 36px;
  border-radius: var(--radius-full);
  background: rgb(21 21 28 / 0.72);
  color: #fff;
}

@media (forced-colors: active) {
  .contract-page__value {
    border: 1px solid Highlight;
    background: Canvas;
    color: CanvasText;
  }
}
</style>
