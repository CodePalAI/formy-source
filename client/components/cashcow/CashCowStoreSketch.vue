<template>
  <figure
    class="cc-sketch"
    :data-device="device"
  >
    <div
      class="cc-sketch__frame"
      :class="device === 'mobile' ? 'cc-sketch__frame--mobile' : 'cc-sketch__frame--desktop'"
    >
      <div
        v-if="device === 'desktop'"
        class="cc-sketch__bar"
        aria-hidden="true"
      >
        <span class="cc-sketch__dots">
          <i /><i /><i />
        </span>
        <span class="cc-sketch__address">
          <UIcon
            name="i-heroicons-lock-closed-20-solid"
            class="size-3 shrink-0"
          />
          <bdi
            dir="ltr"
            class="min-w-0 truncate"
          >{{ displayUrl }}</bdi>
        </span>
      </div>
      <div
        v-else
        class="cc-sketch__notch"
        aria-hidden="true"
      />

      <div
        class="cc-sketch__page"
        aria-hidden="true"
      >
        <div class="cc-sketch__store-header">
          <span class="cc-sketch__store-name">{{ storeName || 'החנות שלכם' }}</span>
          <span class="cc-sketch__nav"><i /><i /><i /></span>
        </div>

        <template v-if="mode === 'thank_you'">
          <div class="cc-sketch__thanks">
            <span class="cc-sketch__thanks-check">
              <UIcon
                name="i-heroicons-check-20-solid"
                class="size-4"
              />
            </span>
            <span class="cc-sketch__line w-2/5" />
            <span class="cc-sketch__line cc-sketch__line--soft w-3/5" />
          </div>
          <div class="cc-sketch__inline">
            <SketchForm
              :title="formTitle"
              :accent="accent"
              compact
            />
          </div>
        </template>

        <template v-else>
          <div class="cc-sketch__hero" />
          <div class="cc-sketch__grid">
            <span
              v-for="tile in tiles"
              :key="tile"
              class="cc-sketch__tile"
            >
              <i class="cc-sketch__tile-image" />
              <i class="cc-sketch__line w-3/4" />
              <i class="cc-sketch__line cc-sketch__line--soft w-1/3" />
            </span>
          </div>
          <div
            v-if="mode === 'inline'"
            class="cc-sketch__inline"
          >
            <SketchForm
              :title="formTitle"
              :accent="accent"
              compact
            />
          </div>
        </template>
      </div>

      <template v-if="mode === 'button'">
        <span
          class="cc-sketch__fab"
          :class="side === 'start' ? 'cc-sketch__fab--start' : 'cc-sketch__fab--end'"
          :style="accentStyle"
          aria-hidden="true"
        >
          <UIcon
            name="i-heroicons-document-text-20-solid"
            class="size-3.5 shrink-0"
          />
          <span class="truncate">{{ label || 'השאירו פרטים' }}</span>
        </span>
      </template>

      <template v-if="open && (mode === 'button' || mode === 'popup')">
        <div
          class="cc-sketch__scrim"
          aria-hidden="true"
        />
        <div
          class="cc-sketch__sheet"
          :class="[
            mode === 'popup' ? 'cc-sketch__sheet--center' : '',
            mode === 'button' && device === 'desktop' ? (side === 'start' ? 'cc-sketch__sheet--start' : 'cc-sketch__sheet--end') : '',
            device === 'mobile' && mode === 'button' ? 'cc-sketch__sheet--bottom' : '',
          ]"
          aria-hidden="true"
        >
          <SketchForm
            :title="formTitle"
            :accent="accent"
          />
        </div>
      </template>
    </div>

    <figcaption
      v-if="caption"
      class="mt-3 text-center text-[0.8125rem] text-ink-500"
    >
      {{ caption }}
    </figcaption>
  </figure>
</template>

<script setup>
import { h } from 'vue'

const props = defineProps({
  device: { type: String, default: 'desktop' },
  mode: { type: String, default: 'button' },
  side: { type: String, default: 'end' },
  label: { type: String, default: '' },
  color: { type: String, default: '' },
  open: { type: Boolean, default: false },
  storeName: { type: String, default: '' },
  storeUrl: { type: String, default: '' },
  formTitle: { type: String, default: '' },
  caption: { type: String, default: '' },
})

const tiles = computed(() => (props.device === 'mobile' ? 4 : 6))

const displayUrl = computed(() => {
  try {
    return props.storeUrl ? new URL(props.storeUrl).host : 'www.your-store.co.il'
  } catch {
    return props.storeUrl || 'www.your-store.co.il'
  }
})

const accent = computed(() => (/^#[0-9a-f]{6}$/i.test(props.color) ? props.color : 'var(--color-brand-600)'))

const accentStyle = computed(() => ({ '--cc-accent': accent.value }))

/* A drawn form: title, two fields, a signature with its stroke, a submit bar. */
const SketchForm = (formProps) => h('div', {
  class: ['cc-sketch-form', formProps.compact ? 'cc-sketch-form--compact' : ''],
  style: { '--cc-accent': formProps.accent },
}, [
  h('span', { class: 'cc-sketch-form__title' }, formProps.title || 'הסכם שירות'),
  h('span', { class: 'cc-sketch-form__field' }),
  h('span', { class: 'cc-sketch-form__field' }),
  h('span', { class: 'cc-sketch-form__signature' }, [
    h('svg', { viewBox: '0 0 120 28', fill: 'none', class: 'cc-sketch-form__stroke' }, [
      h('path', {
        d: 'M6 20c8-12 14-15 17-8 2 5-3 9 3 6 7-4 9-12 14-9 4 3-1 9 4 8 6-1 9-9 15-8 5 1 2 7 8 6 8-1 14-6 22-6 6 0 12 2 20 0',
        stroke: 'currentColor',
        'stroke-width': '2',
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
      }),
    ]),
  ]),
  h('span', { class: 'cc-sketch-form__submit' }),
])
SketchForm.props = ['title', 'accent', 'compact']
</script>

<style scoped>
.cc-sketch {
  --cc-accent: var(--color-brand-600);
  margin: 0;
}

.cc-sketch__frame {
  position: relative;
  overflow: hidden;
  background: #fff;
  border: 1px solid var(--color-ink-200);
  box-shadow: 0 18px 40px -24px rgba(21, 21, 28, 0.35), 0 2px 6px -2px rgba(21, 21, 28, 0.08);
}

.cc-sketch__frame--desktop {
  border-radius: 14px;
  aspect-ratio: 16 / 11;
}

.cc-sketch__frame--mobile {
  margin-inline: auto;
  width: min(15rem, 100%);
  aspect-ratio: 9 / 18;
  border-radius: 1.5rem;
  border-width: 6px;
  border-color: var(--color-ink-900);
}

.cc-sketch__bar {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  height: 2rem;
  padding-inline: 0.75rem;
  border-bottom: 1px solid var(--color-ink-100);
  background: var(--color-surface-sunken);
}

.cc-sketch__dots {
  display: inline-flex;
  gap: 0.3rem;
}

.cc-sketch__dots i {
  width: 0.5rem;
  height: 0.5rem;
  border-radius: 999px;
  background: var(--color-ink-200);
}

.cc-sketch__address {
  /* An address reads left to right and loses its end, not its start. */
  direction: ltr;
  display: inline-flex;
  align-items: center;
  gap: 0.3rem;
  min-width: 0;
  max-width: 70%;
  margin-inline: auto;
  padding: 0.15rem 0.75rem;
  border-radius: 999px;
  background: #fff;
  color: var(--color-ink-500);
  font-size: 0.75rem;
  white-space: nowrap;
  overflow: hidden;
}

.cc-sketch__notch {
  width: 40%;
  height: 0.9rem;
  margin: 0.35rem auto 0.25rem;
  border-radius: 999px;
  background: var(--color-ink-900);
}

.cc-sketch__page {
  padding: 0.75rem 0.9rem;
}

.cc-sketch__store-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-bottom: 0.6rem;
  border-bottom: 1px solid var(--color-ink-100);
}

.cc-sketch__store-name {
  font-size: 0.75rem;
  font-weight: 600;
  color: var(--color-ink-800);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 60%;
}

.cc-sketch__nav {
  display: inline-flex;
  gap: 0.35rem;
}

.cc-sketch__nav i {
  width: 1.4rem;
  height: 0.3rem;
  border-radius: 999px;
  background: var(--color-ink-100);
}

.cc-sketch__hero {
  height: 3.2rem;
  margin-block: 0.7rem;
  border-radius: 8px;
  background: linear-gradient(135deg, var(--color-brand-50), var(--color-surface-sunken));
}

.cc-sketch[data-device='mobile'] .cc-sketch__hero {
  height: 4.5rem;
}

.cc-sketch__grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 0.6rem;
}

.cc-sketch[data-device='mobile'] .cc-sketch__grid {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}

.cc-sketch__tile {
  display: grid;
  gap: 0.3rem;
}

.cc-sketch__tile-image {
  display: block;
  aspect-ratio: 4 / 3;
  border-radius: 6px;
  background: var(--color-ink-50);
}

.cc-sketch__line {
  display: block;
  height: 0.3rem;
  border-radius: 999px;
  background: var(--color-ink-200);
}

.cc-sketch__line--soft {
  background: var(--color-ink-100);
}

.cc-sketch__inline {
  margin-top: 0.8rem;
  padding: 0.6rem;
  border: 1px dashed var(--color-brand-200);
  border-radius: 12px;
  background: var(--color-surface-muted);
}

.cc-sketch__thanks {
  display: grid;
  justify-items: center;
  gap: 0.35rem;
  margin-block: 0.9rem 0.2rem;
}

.cc-sketch__thanks-check {
  display: grid;
  place-items: center;
  width: 1.8rem;
  height: 1.8rem;
  border-radius: 999px;
  background: var(--color-green-50);
  color: var(--color-green-700);
}

.cc-sketch__fab {
  position: absolute;
  bottom: 0.9rem;
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  max-width: 55%;
  padding: 0.4rem 0.8rem;
  border-radius: 999px;
  background: var(--cc-accent);
  color: #fff;
  font-size: 0.75rem;
  font-weight: 600;
  box-shadow: 0 8px 18px -10px rgba(21, 21, 28, 0.55);
}

.cc-sketch__fab--end {
  inset-inline-end: 0.9rem;
}

.cc-sketch__fab--start {
  inset-inline-start: 0.9rem;
}

.cc-sketch__scrim {
  position: absolute;
  inset: 0;
  background: rgba(15, 15, 21, 0.18);
}

.cc-sketch__sheet {
  position: absolute;
  width: min(13.5rem, 72%);
  padding: 0.8rem;
  border-radius: 12px;
  background: #fff;
  box-shadow: 0 22px 40px -18px rgba(21, 21, 28, 0.45);
}

.cc-sketch__sheet--end {
  bottom: 3.2rem;
  inset-inline-end: 0.9rem;
}

.cc-sketch__sheet--start {
  bottom: 3.2rem;
  inset-inline-start: 0.9rem;
}

.cc-sketch__sheet--center {
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
}

.cc-sketch__sheet--bottom {
  inset-inline: 0;
  bottom: 0;
  width: auto;
  border-radius: 14px 14px 0 0;
}

.cc-sketch-form {
  display: grid;
  gap: 0.45rem;
}

.cc-sketch-form__title {
  font-size: 0.75rem;
  font-weight: 600;
  color: var(--color-ink-900);
}

.cc-sketch-form__field {
  display: block;
  height: 1.15rem;
  border: 1px solid var(--color-ink-200);
  border-radius: 4px;
}

.cc-sketch-form__signature {
  display: block;
  height: 2rem;
  padding: 0.15rem 0.3rem;
  border-bottom: 1px solid var(--color-ink-300);
  color: var(--cc-accent);
}

.cc-sketch-form__stroke {
  width: 100%;
  height: 100%;
}

.cc-sketch-form__submit {
  display: block;
  height: 1.15rem;
  border-radius: 4px;
  background: var(--cc-accent);
}

.cc-sketch-form--compact {
  gap: 0.35rem;
}

.cc-sketch-form--compact .cc-sketch-form__signature {
  height: 1.5rem;
}
</style>
