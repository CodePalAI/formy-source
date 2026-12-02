<template>
  <div
    class="drop"
    :class="{ 'is-over': over || active, 'is-disabled': disabled, 'is-busy': uploading }"
    data-testid="review-drop-zone"
    @dragenter.prevent="onEnter"
    @dragover.prevent
    @dragleave="onLeave"
    @drop.prevent="onDrop"
  >
    <span class="stack" aria-hidden="true">
      <span class="stack-sheet stack-sheet--back" />
      <span class="stack-sheet stack-sheet--front">
        <span class="stack-line" style="--w: 70%" />
        <span class="stack-line" style="--w: 52%" />
        <span class="stack-mark" />
        <span class="stack-line" style="--w: 64%" />
        <span class="stack-line" style="--w: 40%" />
      </span>
    </span>

    <div class="min-w-[14rem] flex-1">
      <p class="text-base font-semibold text-ink-900">
        {{ uploading ? t('review.drop.uploading') : (over || active) ? t('review.drop.release') : t('review.drop.title') }}
      </p>
      <p class="mt-1 text-sm leading-6 text-ink-600">
        {{ disabled ? t(paused ? 'review.drop.paused' : 'review.drop.read_only') : t('review.drop.hint', { pages: limits.maxPages, files: limits.maxFiles, mb: limits.maxFileMb }) }}
      </p>
    </div>

    <UButton
      color="primary"
      icon="i-heroicons-arrow-up-tray"
      class="max-sm:w-full max-sm:justify-center"
      :label="t('review.drop.choose')"
      :disabled="disabled"
      :loading="uploading"
      data-testid="review-choose-files"
      @click="input?.click()"
    />
    <input
      ref="input"
      type="file"
      accept="application/pdf,.pdf"
      multiple
      class="sr-only"
      tabindex="-1"
      aria-hidden="true"
      data-testid="review-file-input"
      @change="onPick"
    >
  </div>
</template>

<script setup>
/**
 * The intake: a calm place to drop one proposal or forty. PDFs only; each
 * becomes a check that answers in about a minute.
 */
import { ref } from 'vue'

const props = defineProps({
  disabled: { type: Boolean, default: false },
  // Why it is disabled, when it is: new checks wait while Studio's power switch is off.
  paused: { type: Boolean, default: false },
  uploading: { type: Boolean, default: false },
  active: { type: Boolean, default: false },
  limits: { type: Object, default: () => ({ maxPages: 12, maxFiles: 40, maxFileMb: 25 }) },
})

const emit = defineEmits(['files'])
const { t } = useI18n()
const input = ref(null)
const over = ref(false)
let depth = 0

function onEnter() {
  if (props.disabled) return
  depth++
  over.value = true
}

function onLeave() {
  depth = Math.max(0, depth - 1)
  if (depth === 0) over.value = false
}

function onDrop(event) {
  depth = 0
  over.value = false
  if (props.disabled) return
  const files = Array.from(event.dataTransfer?.files || [])
  if (files.length) emit('files', files)
}

function onPick(event) {
  const files = Array.from(event.target.files || [])
  event.target.value = ''
  if (files.length) emit('files', files)
}
</script>

<style scoped>
.drop {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 16px 24px;
  border-radius: var(--radius-xl);
  background: var(--color-surface-sunken);
  padding: 24px 28px;
  box-shadow: inset 0 0 0 1px rgb(198 212 229 / 0.9);
  transition: background-color 160ms ease-out, box-shadow 160ms ease-out;
}

.drop.is-over {
  background: var(--color-brand-50);
  box-shadow: inset 0 0 0 1.5px var(--color-brand-500);
}

.drop.is-disabled {
  opacity: 0.7;
}

.stack {
  position: relative;
  width: 64px;
  height: 76px;
  flex: none;
}

.stack-sheet {
  position: absolute;
  width: 50px;
  height: 66px;
  border-radius: var(--radius-sm);
  background: #fff;
  box-shadow: 0 0 0 1px rgb(198 212 229 / 0.9), var(--shadow-sm);
  transition: transform 220ms cubic-bezier(0.23, 1, 0.32, 1);
}

.stack-sheet--back {
  top: 0;
  inset-inline-start: 12px;
  transform: rotate(4deg);
}

.stack-sheet--front {
  top: 8px;
  inset-inline-start: 0;
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding: 9px 8px;
}

.is-over .stack-sheet--front {
  transform: translateY(-4px);
}

.is-over .stack-sheet--back {
  transform: rotate(7deg) translateY(-2px);
}

.stack-line {
  display: block;
  width: var(--w);
  height: 3px;
  border-radius: var(--radius-full);
  background: var(--color-ink-100);
}

/* A tiny reticle: what the check does to a page. */
.stack-mark {
  display: block;
  width: 60%;
  height: 8px;
  margin-inline-start: auto;
  border-radius: 0;
  outline: 1.5px solid var(--color-red-600);
  outline-offset: 1px;
}

@media (max-width: 639px) {
  .drop {
    padding: 20px;
  }

  .stack {
    display: none;
  }
}

@media (prefers-reduced-motion: reduce) {
  .stack-sheet {
    transition: none;
  }
}
</style>
