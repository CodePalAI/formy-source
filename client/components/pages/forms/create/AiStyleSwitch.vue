<template>
  <!--
    How the people who fill the form in will see it, chosen beside the words
    that describe it.

    It used to be one of two settings folded under "more options", where a
    single click, often an accident, was then remembered for every form the
    author made afterwards. Now it is in plain sight, starts on רציף every
    time, and only changes because the author changed it or wrote that they
    want one question at a time, in which case it says so.

    Two native radios: arrow keys move between them, a screen reader hears a
    named group of two with a description each, and nothing here has to
    reimplement either.
  -->
  <fieldset
    class="ai-style"
    data-testid="ai-style-switch"
    :data-style="modelValue"
    :data-source="source"
  >
    <legend class="sr-only">{{ t('forms.create.ai.composer.style.label') }}</legend>

    <div class="ai-style__row">
      <p class="ai-style__label" aria-hidden="true">
        {{ t('forms.create.ai.composer.style.label') }}
      </p>

      <div class="ai-style__track" :data-active="modelValue">
        <span class="ai-style__thumb" aria-hidden="true" />
        <label
          v-for="option in options"
          :key="option.value"
          class="ai-style__option"
          :class="{ 'is-selected': option.value === modelValue }"
          :data-testid="`ai-style-option-${option.value}`"
          @pointerenter="preview = option.value"
          @pointerleave="preview = null"
        >
          <input
            type="radio"
            class="ai-style__input"
            :name="name"
            :value="option.value"
            :checked="option.value === modelValue"
            :aria-describedby="`${name}-${option.value}-summary`"
            :data-testid="`ai-style-input-${option.value}`"
            @change="choose(option.value)"
            @focus="preview = option.value"
            @blur="preview = null"
          >
          <svg
            v-if="option.value === 'classic'"
            class="ai-style__glyph"
            viewBox="0 0 20 20"
            aria-hidden="true"
            focusable="false"
          >
            <rect x="3.75" y="2.75" width="12.5" height="14.5" rx="2.25" />
            <path d="M6.75 7h6.5M6.75 10h6.5M6.75 13h4" />
          </svg>
          <svg
            v-else
            class="ai-style__glyph"
            viewBox="0 0 20 20"
            aria-hidden="true"
            focusable="false"
          >
            <rect class="ai-style__glyph-back" x="6.25" y="2.75" width="10.5" height="11.5" rx="2" />
            <rect class="ai-style__glyph-front" x="3.25" y="5.75" width="10.5" height="11.5" rx="2" />
            <path d="M5.75 11.5h5.5" />
          </svg>
          <span class="ai-style__name">{{ option.name }}</span>
          <span v-if="option.value === DEFAULT_PRESENTATION_STYLE" class="ai-style__badge">
            {{ t('forms.create.style.default_badge') }}
          </span>
        </label>
      </div>
    </div>

    <!--
      What the respondent will experience, for the option that is selected or
      the one under the pointer or the keyboard. Hidden from assistive
      technology: each radio already carries its own description below, and
      reading this as well would say everything twice.
    -->
    <p
      v-show="!showDetectedNote"
      class="ai-style__caption"
      aria-hidden="true"
      data-testid="ai-style-caption"
      :data-style="captionStyle"
    >
      <span v-if="captionStyle === DEFAULT_PRESENTATION_STYLE" class="ai-style__caption-default">
        {{ t('forms.create.style.default_badge') }} ·
      </span>
      {{ summaries[captionStyle] }}
    </p>

    <!--
      Always in the tree, so its first message is announced: a live region
      that appears together with its text is one most screen readers miss.
    -->
    <p
      class="ai-style__note"
      :class="{ 'is-visible': showDetectedNote }"
      role="status"
      data-testid="ai-style-detected"
    >
      <template v-if="showDetectedNote">
        <svg class="ai-style__note-icon" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
          <path d="M8 1.75l1.4 3.6 3.85.25-2.98 2.45.98 3.75L8 9.7l-3.25 2.1.98-3.75L2.75 5.6l3.85-.25z" />
        </svg>
        <span>{{ t('forms.create.ai.composer.style.detected') }}</span>
      </template>
    </p>

    <span
      v-for="option in options"
      :id="`${name}-${option.value}-summary`"
      :key="option.value"
      class="sr-only"
    >{{ summaries[option.value] }}</span>
  </fieldset>
</template>

<script setup>
import { DEFAULT_PRESENTATION_STYLE, PRESENTATION_STYLES } from '~/lib/forms/create-style'

const props = defineProps({
  modelValue: { type: String, default: DEFAULT_PRESENTATION_STYLE },
  /**
   * Why the switch is where it is: `default` (nobody chose), `detected` (the
   * description asked for one question at a time), `manual` (the author
   * chose) or `restored` (a run picked back up after a reload).
   */
  source: { type: String, default: 'default' },
  /** Radio group name; unique per screen. */
  name: { type: String, default: 'ai-presentation-style' },
})

const emit = defineEmits(['update:modelValue'])
const { t } = useI18n()

const preview = ref(null)

const options = computed(() => PRESENTATION_STYLES.map(value => ({
  value,
  name: t(`forms.create.wizard.${value}_name`),
})))

const summaries = computed(() => Object.fromEntries(
  PRESENTATION_STYLES.map(value => [value, t(`forms.create.wizard.${value}_summary`)]),
))

const captionStyle = computed(() => preview.value || props.modelValue)
const showDetectedNote = computed(() => (
  props.source === 'detected' && props.modelValue === 'focused' && !preview.value
))

function choose(value) {
  if (value === props.modelValue) return
  emit('update:modelValue', value)
}
</script>

<style scoped>
.ai-style {
  container: ai-style / inline-size;
  min-width: 0;
  margin: 0;
  border: 0;
  padding: 0;
}

.ai-style__row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem 0.875rem;
}

.ai-style__label {
  font-size: var(--text-sm, 0.8125rem);
  font-weight: 500;
  line-height: 1.25rem;
  color: var(--color-ink-700, #3f3f50);
}

/* Equal columns, so the thumb travels exactly one column and the two options
   never change width when the selection moves between them. */
.ai-style__track {
  --dir: 1;
  position: relative;
  isolation: isolate;
  display: inline-grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  border-radius: var(--radius-full, 9999px);
  background: var(--color-ink-100, #ededf2);
  padding: 3px;
  box-shadow: inset 0 1px 2px rgb(15 23 42 / 0.06);
}

.ai-style__track:dir(rtl) {
  --dir: -1;
}

.ai-style__thumb {
  position: absolute;
  inset-block: 3px;
  inset-inline-start: 3px;
  z-index: -1;
  width: calc(50% - 3px);
  border-radius: var(--radius-full, 9999px);
  background: #fff;
  box-shadow:
    0 1px 2px rgb(15 23 42 / 0.08),
    0 2px 8px -2px rgb(15 23 42 / 0.12),
    inset 0 0 0 1px rgb(15 23 42 / 0.04);
  transition: transform 260ms var(--ease-out, cubic-bezier(0.22, 1, 0.36, 1));
}

.ai-style__track[data-active="focused"] .ai-style__thumb {
  transform: translateX(calc(100% * var(--dir)));
}

.ai-style__option {
  position: relative;
  display: inline-flex;
  min-height: 2.375rem;
  min-width: 0;
  cursor: pointer;
  align-items: center;
  justify-content: center;
  gap: 0.4375rem;
  border-radius: var(--radius-full, 9999px);
  padding-inline: 0.875rem;
  color: var(--color-ink-600, #52526a);
  white-space: nowrap;
  transition: color 160ms var(--ease-out, cubic-bezier(0.22, 1, 0.36, 1));
  -webkit-tap-highlight-color: transparent;
}

.ai-style__option:hover {
  color: var(--color-ink-900, #16161d);
}

.ai-style__option.is-selected {
  color: var(--color-ink-950, #0c0c12);
}

.ai-style__option:has(.ai-style__input:focus-visible) {
  outline: 2px solid var(--color-brand-500, #2563eb);
  outline-offset: 1px;
}

/* Visually hidden but still the control: it takes focus and arrow keys, and
   the label around it is what the pointer hits. */
.ai-style__input {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  margin: 0;
  cursor: pointer;
  opacity: 0;
}

.ai-style__glyph {
  width: 1.25rem;
  height: 1.25rem;
  flex-shrink: 0;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.5;
  stroke-linecap: round;
  stroke-linejoin: round;
  color: var(--color-ink-500, #68687c);
  transition: color 160ms var(--ease-out, cubic-bezier(0.22, 1, 0.36, 1));
}

.ai-style__option.is-selected .ai-style__glyph {
  color: var(--color-brand-600, #2563eb);
}

.ai-style__glyph-back {
  opacity: 0.5;
}

.ai-style__glyph-front {
  fill: var(--color-ink-100, #ededf2);
}

.ai-style__option.is-selected .ai-style__glyph-front {
  fill: #fff;
}

.ai-style__name {
  font-size: var(--text-sm, 0.8125rem);
  font-weight: 600;
  line-height: 1.25rem;
}

.ai-style__badge {
  border-radius: var(--radius-full, 9999px);
  background: var(--color-ink-100, #ededf2);
  padding: 0.0625rem 0.4375rem;
  font-size: 0.6875rem;
  font-weight: 500;
  line-height: 1rem;
  color: var(--color-ink-600, #52526a);
  transition:
    background-color 160ms var(--ease-out, cubic-bezier(0.22, 1, 0.36, 1)),
    color 160ms var(--ease-out, cubic-bezier(0.22, 1, 0.36, 1));
}

.ai-style__option.is-selected .ai-style__badge {
  background: var(--color-brand-50, #ecf5ff);
  color: var(--color-brand-700, #1d4ed8);
}

.ai-style__caption,
.ai-style__note {
  margin-top: 0.5rem;
  font-size: var(--text-sm, 0.8125rem);
  line-height: 1.25rem;
  text-wrap: pretty;
}

.ai-style__caption {
  color: var(--color-ink-600, #52526a);
}

/* The badge lives inside the option while there is room for it; below that
   the caption carries the same word, so "default" is never lost. */
.ai-style__caption-default {
  display: none;
  font-weight: 500;
  color: var(--color-ink-700, #3f3f50);
}

.ai-style__note {
  display: none;
  align-items: flex-start;
  gap: 0.375rem;
  font-weight: 500;
  color: var(--color-brand-800, #1e3a8a);
}

.ai-style__note.is-visible {
  display: flex;
  animation: ai-style-note-in 280ms var(--ease-out, cubic-bezier(0.22, 1, 0.36, 1)) both;
}

.ai-style__note-icon {
  width: 1rem;
  height: 1rem;
  margin-top: 0.125rem;
  flex-shrink: 0;
  fill: var(--color-brand-500, #3b82f6);
}

@keyframes ai-style-note-in {
  from {
    opacity: 0;
    transform: translateY(-3px);
  }
  to {
    opacity: 1;
    transform: none;
  }
}

/* A finger needs more than a cursor does. */
@media (pointer: coarse) {
  .ai-style__option {
    min-height: 2.5rem;
  }
}

/* Narrow: the label above, the track across the full width, and the default
   named in the caption rather than squeezed into the option. */
@container ai-style (max-width: 27rem) {
  .ai-style__track {
    display: grid;
    width: 100%;
  }

  .ai-style__option {
    padding-inline: 0.5rem;
  }

  .ai-style__badge {
    display: none;
  }

  .ai-style__caption-default {
    display: inline;
  }
}

@media (prefers-reduced-motion: reduce) {
  .ai-style__thumb,
  .ai-style__option,
  .ai-style__glyph,
  .ai-style__badge {
    transition: none;
  }

  .ai-style__note.is-visible {
    animation: none;
  }
}
</style>
