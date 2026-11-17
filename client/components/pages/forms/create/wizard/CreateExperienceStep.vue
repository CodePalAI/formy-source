<template>
  <section aria-labelledby="create-experience-title" class="experience-step">
    <div class="text-center">
      <h1 id="create-experience-title" ref="heading" tabindex="-1" class="experience__title">
        {{ t('forms.create.wizard.experience_title') }}
      </h1>
      <p class="experience__subtitle">
        {{ t('forms.create.wizard.experience_subtitle') }}
      </p>
    </div>

    <div class="experience__list">
      <div
        v-for="(option, index) in options"
        :key="option.value"
        class="experience"
        :style="{ '--i': index }"
        @click="emit('choose', option.value)"
      >
        <!--
          The demonstration comes before the words, because the difference is
          motion. Watching one scroll and the other advance is the explanation,
          and it needs no reading. The tray it sits on is what says "picture of
          a form", so no caption is needed to stop people typing into it.
        -->
        <FormStylePreview :variant="option.value" :label="option.label" size="lg" />

        <div class="experience__body">
          <h2 class="experience__name">
            {{ option.label }}
          </h2>
          <p :id="`experience-${option.value}-description`" class="experience__description">
            {{ option.description }}
          </p>
        </div>

        <!--
          The card carries the click and this button carries the semantics. An
          absolutely positioned pseudo-element stretched out of a `<button>`
          looks right and even satisfies `elementFromPoint`, but Chromium will
          not dispatch a real click through it, so the card would be dead
          everywhere except this strip. Listening on the card instead makes the
          whole panel clickable, keeps one focusable control for the keyboard,
          and still lets the replay control opt out with `@click.stop`.
        -->
        <button
          type="button"
          class="experience__choose"
          :data-testid="`experience-choice-${option.value}`"
          :aria-describedby="`experience-${option.value}-description`"
        >
          {{ option.action }}
          <UIcon :name="forwardIcon" class="experience__choose-arrow" aria-hidden="true" />
        </button>
      </div>
    </div>

    <!--
      The real explanation lives one tap away instead of in small print on the
      cards. Most people decide from the motion alone; the ones who want to
      know when to pick which get plain sentences, not feature ticks.
    -->
    <div class="experience__more">
      <button
        type="button"
        class="experience__toggle"
        :aria-expanded="explainOpen ? 'true' : 'false'"
        aria-controls="create-experience-explain"
        data-testid="experience-explain-toggle"
        @click="toggleExplain"
      >
        {{ t('forms.create.wizard.explain_toggle') }}
        <UIcon
          name="i-heroicons-chevron-down"
          class="experience__toggle-icon"
          :class="{ 'experience__toggle-icon--open': explainOpen }"
          aria-hidden="true"
        />
      </button>

      <div
        id="create-experience-explain"
        class="experience__explain"
        :class="{ 'experience__explain--open': explainOpen }"
        :inert="!explainOpen || undefined"
        data-testid="experience-explain"
      >
        <div class="experience__explain-inner">
          <dl class="experience__explain-list">
            <div v-for="option in options" :key="option.value" class="experience__explain-item">
              <dt class="experience__explain-name">
                {{ option.label }}
              </dt>
              <dd class="experience__explain-text">
                {{ option.when }}
              </dd>
            </div>
          </dl>
        </div>
      </div>

      <p ref="reassurance" class="experience__reassurance">
        {{ t('forms.create.wizard.experience_reversible') }}
      </p>
    </div>
  </section>
</template>

<script setup>
/**
 * Step two of the blank path: how people will fill the form in.
 *
 * Asked here rather than inside the editor because it decides the shape of
 * what the editor is about to show — arriving in one layout and discovering the
 * other exists is worse than being asked once, up front, with both moving.
 *
 * The two options are given equal room and an identical structure so the
 * decision is a comparison rather than a default with an alternative, and each
 * card opens the form on its own click. Nothing is preselected: clicking your
 * preference and clicking "continue" on it would be the same single click, and
 * a preselected card can silently open the wrong layout for someone who did
 * not read it.
 *
 * Each card says one thing. The longer "when would I pick this?" answer is in
 * a disclosure under the pair, so the screen stays calm for the majority who
 * decide by looking.
 */
import FormStylePreview from '~/components/pages/forms/create/FormStylePreview.vue'

const emit = defineEmits(['choose'])

const { t } = useI18n()
const { isRtl } = useAppDirection()
const heading = ref(null)
const explainOpen = ref(false)
const reassurance = ref(null)
const forwardIcon = computed(() => (isRtl.value ? 'i-heroicons-arrow-left' : 'i-heroicons-arrow-right'))

const options = computed(() => [
  {
    value: 'classic',
    label: t('forms.create.wizard.classic_name'),
    description: t('forms.create.wizard.classic_summary'),
    action: t('forms.create.wizard.classic_action'),
    when: t('forms.create.wizard.classic_when'),
  },
  {
    value: 'focused',
    label: t('forms.create.wizard.focused_name'),
    description: t('forms.create.wizard.focused_summary'),
    action: t('forms.create.wizard.focused_action'),
    when: t('forms.create.wizard.focused_when'),
  },
])

// Opening the explanation pushes the reassurance line down, often under the
// wizard's sticky footer; bring the end of the panel into view once it has
// finished growing.
function toggleExplain() {
  explainOpen.value = !explainOpen.value
  if (!explainOpen.value || !import.meta.client) return
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  setTimeout(() => {
    reassurance.value?.scrollIntoView?.({ block: 'nearest', behavior: reduced ? 'auto' : 'smooth' })
  }, reduced ? 0 : 320)
}

defineExpose({
  focus: () => heading.value?.focus?.(),
})
</script>

<style scoped>
.experience__title {
  text-wrap: balance;
  font-size: var(--text-2xl, 1.875rem);
  font-weight: 700;
  line-height: 1.15;
  letter-spacing: -0.03em;
  color: var(--color-ink-950, #0a0a10);
}

/* Hebrew carries no Latin tracking (DESIGN.md). */
.experience__title:lang(he),
.experience__name:lang(he) {
  letter-spacing: 0;
}

.experience__title:focus-visible {
  outline: none;
}

@media (min-width: 640px) {
  .experience__title {
    font-size: var(--text-3xl, 2.25rem);
  }
}

.experience__subtitle {
  margin-inline: auto;
  margin-top: 0.75rem;
  max-width: 30rem;
  text-wrap: pretty;
  font-size: var(--text-md, 1.0625rem);
  line-height: 1.6;
  color: var(--color-ink-600, #52526a);
}

.experience__list {
  margin-top: 1.5rem;
  display: grid;
  gap: 0.75rem;
}

@media (min-width: 640px) {
  .experience__list {
    margin-top: 2.75rem;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 1.5rem;
  }
}

.experience {
  position: relative;
  display: flex;
  cursor: pointer;
  flex-direction: column;
  border-radius: var(--radius-xl, 16px);
  border: 1px solid var(--color-ink-200, #dcdce4);
  overflow: hidden;
  background: #fff;
  padding: 0 0 1.25rem;
  transition:
    border-color 200ms var(--ease-out, cubic-bezier(0.22, 1, 0.36, 1)),
    box-shadow 200ms var(--ease-out, cubic-bezier(0.22, 1, 0.36, 1)),
    transform 200ms var(--ease-out, cubic-bezier(0.22, 1, 0.36, 1));
  animation: experience-in 560ms var(--ease-out, cubic-bezier(0.22, 1, 0.36, 1)) both;
  animation-delay: calc(var(--i, 0) * 80ms);
}

@media (min-width: 640px) {
  .experience {
    padding-bottom: 1.5rem;
  }
}

@media (hover: hover) {
  .experience:hover {
    border-color: var(--color-brand-300, #82bbff);
    box-shadow: 0 1px 2px rgb(37 99 235 / 0.06), 0 16px 36px -22px rgb(37 99 235 / 0.5);
    transform: translateY(-2px);
  }
}

.experience:active {
  transform: translateY(0) scale(0.995);
}

/* Drawn on the card, not on the button, because the button's hit area *is* the
   card: a ring around the button alone would point at a fraction of what the
   key press activates. */
.experience:has(.experience__choose:focus-visible) {
  outline: 2px solid var(--color-brand-500, #2563eb);
  outline-offset: 3px;
}

.experience__body {
  margin-block: 1rem;
  margin-inline: 1.25rem;
  text-align: center;
}

@media (min-width: 640px) {
  .experience__body {
    margin-block: 1.25rem;
  }
}

.experience__name {
  font-size: var(--text-lg, 1.25rem);
  font-weight: 700;
  line-height: 1.3;
  letter-spacing: -0.015em;
  color: var(--color-ink-950, #0a0a10);
}

.experience__description {
  margin-inline: auto;
  margin-top: 0.375rem;
  max-width: 17rem;
  text-wrap: pretty;
  font-size: var(--text-base, 0.9375rem);
  line-height: 1.55;
  color: var(--color-ink-600, #52526a);
}

/* `margin-top: auto` keeps both buttons on one line when one card's text wraps
   further than the other's. */
.experience__choose {
  margin-top: auto;
  margin-inline: 1.25rem;
  display: flex;
  min-height: 3rem;
  align-items: center;
  justify-content: center;
  gap: 0.5rem;
  border-radius: var(--radius-lg, 12px);
  background: #fff;
  box-shadow: inset 0 0 0 1px var(--color-brand-200, #b3d6ff);
  padding: 0.75rem 1rem;
  font-size: var(--text-base, 0.9375rem);
  font-weight: 600;
  color: var(--color-brand-700, #1d3fa6);
  transition:
    background-color 200ms var(--ease-out, cubic-bezier(0.22, 1, 0.36, 1)),
    color 200ms var(--ease-out, cubic-bezier(0.22, 1, 0.36, 1));
}

@media (hover: hover) {
  .experience:hover .experience__choose {
    background: var(--color-brand-600, #1e4fd0);
    box-shadow: none;
    color: #fff;
  }
}

.experience:active .experience__choose,
.experience__choose:focus-visible {
  background: var(--color-brand-600, #1e4fd0);
  box-shadow: none;
  color: #fff;
}

/* The card draws the ring for it. */
.experience__choose:focus-visible {
  outline: none;
}

.experience__choose-arrow {
  height: 1rem;
  width: 1rem;
  flex: none;
  transition: transform 200ms var(--ease-out, cubic-bezier(0.22, 1, 0.36, 1));
}

@media (hover: hover) {
  .experience:hover .experience__choose-arrow {
    transform: translateX(0.1875rem);
  }

  [dir='rtl'] .experience:hover .experience__choose-arrow {
    transform: translateX(-0.1875rem);
  }
}

/* ---- The explanation, one tap away ---------------------------------- */

.experience__more {
  margin-top: 1.75rem;
  display: flex;
  flex-direction: column;
  align-items: center;
}

.experience__toggle {
  display: inline-flex;
  min-height: 2.75rem;
  align-items: center;
  gap: 0.375rem;
  border-radius: 999px;
  padding: 0.5rem 1rem;
  font-size: var(--text-base, 0.9375rem);
  font-weight: 600;
  color: var(--color-brand-700, #1d3fa6);
  transition: background-color 150ms var(--ease-out, cubic-bezier(0.22, 1, 0.36, 1));
}

.experience__toggle:hover {
  background: var(--color-brand-50, #ecf5ff);
}

.experience__toggle:focus-visible {
  outline: 2px solid var(--color-brand-500, #2563eb);
  outline-offset: 2px;
}

.experience__toggle-icon {
  height: 1rem;
  width: 1rem;
  transition: transform 240ms var(--ease-out, cubic-bezier(0.22, 1, 0.36, 1));
}

.experience__toggle-icon--open {
  transform: rotate(180deg);
}

.experience__explain {
  display: grid;
  width: 100%;
  grid-template-rows: 0fr;
  opacity: 0;
  transition:
    grid-template-rows 320ms var(--ease-out, cubic-bezier(0.22, 1, 0.36, 1)),
    opacity 240ms var(--ease-out, cubic-bezier(0.22, 1, 0.36, 1));
}

.experience__explain--open {
  grid-template-rows: 1fr;
  opacity: 1;
}

.experience__explain-inner {
  min-height: 0;
  overflow: hidden;
}

.experience__explain-list {
  margin-top: 0.75rem;
  display: grid;
  gap: 1.25rem;
  border-radius: var(--radius-lg, 12px);
  background: var(--color-ink-50, #f6f6f9);
  padding: 1.25rem 1.25rem;
}

@media (min-width: 640px) {
  .experience__explain-list {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 2rem;
    padding: 1.5rem 1.75rem;
  }
}

.experience__explain-name {
  font-size: var(--text-base, 0.9375rem);
  font-weight: 700;
  color: var(--color-ink-900, #1a1a26);
}

.experience__explain-text {
  margin-top: 0.25rem;
  text-wrap: pretty;
  font-size: var(--text-base, 0.9375rem);
  line-height: 1.65;
  color: var(--color-ink-600, #52526a);
}

.experience__reassurance {
  /* Clears the wizard's sticky footer when scrolled into view. */
  scroll-margin-bottom: calc(5rem + env(safe-area-inset-bottom));
  margin-top: 1rem;
  text-align: center;
  text-wrap: pretty;
  font-size: var(--text-sm, 0.875rem);
  line-height: 1.5;
  color: var(--color-ink-500, #68687c);
}

@keyframes experience-in {
  from {
    opacity: 0;
    transform: translateY(0.75rem);
  }
}

@media (prefers-reduced-motion: reduce) {
  .experience,
  .experience__choose-arrow,
  .experience__toggle-icon,
  .experience__explain {
    animation: none;
    transition: none;
  }

  .experience:hover,
  .experience:active {
    transform: none;
  }
}
</style>
