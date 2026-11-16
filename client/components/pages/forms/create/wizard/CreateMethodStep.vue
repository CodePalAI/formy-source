<template>
  <section aria-labelledby="create-method-title">
    <div class="text-center">
      <h1 id="create-method-title" ref="heading" tabindex="-1" class="method__title">
        {{ t('forms.create.wizard.method_title') }}
      </h1>
      <p
        class="method__subtitle"
        :data-testid="greeting ? 'create-welcome-greeting' : undefined"
      >
        {{ greeting?.line || t('forms.create.wizard.method_subtitle') }}
      </p>
      <!--
        The minute-long clip of the recommended way in, under the line that
        asks. A link rather than a row: it answers "how does this work", not
        "how do you want to start". Not offered when the AI row cannot be used,
        or to a visit that already brought its template.
      -->
      <p v-if="showVideo" class="method__watch">
        <button
          type="button"
          class="method__link method__watch-link"
          aria-haspopup="dialog"
          data-testid="create-method-video"
          @click="onboardingVideo?.show()"
        >
          <UIcon name="i-heroicons-play-circle" class="size-[18px] shrink-0" aria-hidden="true" />
          {{ t('forms.create.video.method_link') }}
        </button>
        <CreateOnboardingVideo ref="onboardingVideo" surface="create_method" />
      </p>
    </div>

    <div class="method__list" :style="staggerRoot">
      <button
        v-for="(option, index) in options"
        :key="option.value"
        type="button"
        class="method"
        :class="{ 'method--lead': option.recommended, 'method--muted': option.disabled || option.loading }"
        :style="{ '--i': index }"
        :disabled="option.disabled || option.loading"
        :data-testid="`create-method-${option.value}`"
        @click="onOption(option)"
      >
        <span class="method__icon" aria-hidden="true">
          <UIcon :name="option.icon" class="h-[22px] w-[22px]" />
        </span>

        <span class="min-w-0 flex-1">
          <span class="method__heading">
            <span class="method__name">{{ option.label }}</span>
            <span v-if="option.badge" class="method__badge">{{ option.badge }}</span>
          </span>
          <USkeleton v-if="option.loading" class="mt-1.5 h-4 w-56 max-w-full" />
          <span v-else class="method__description">{{ option.description }}</span>
        </span>

        <UIcon :name="forwardIcon" class="method__arrow" aria-hidden="true" />
      </button>
    </div>

    <!--
      The picker for "I have an existing form". Off-screen rather than hidden:
      a `display:none` input cannot be opened by every browser we ship to.
    -->
    <input
      ref="documentInput"
      type="file"
      :accept="AI_DOCUMENT_ACCEPT"
      class="sr-only"
      tabindex="-1"
      aria-hidden="true"
      data-testid="create-method-document-input"
      @change="pickDocument"
    >
    <p
      v-if="documentError"
      class="method__notice method__notice--error"
      role="alert"
      data-testid="create-method-document-error"
    >
      <UIcon name="i-heroicons-exclamation-circle" class="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      {{ documentError }}
    </p>

    <!--
      Reported here rather than as a page-level error. A template that cannot be
      opened used to replace this entire screen, which left someone who followed
      a link to a retired template with no way to create anything at all. Now it
      costs one row its title and says what will happen instead.
    -->
    <p
      v-if="templateState === 'unavailable'"
      class="method__notice"
      role="status"
      data-testid="create-template-unavailable"
    >
      <UIcon name="i-heroicons-information-circle" class="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      {{ t('forms.create.wizard.template_unavailable') }}
    </p>

    <!--
      The templates of the audience page this visitor read before signing up,
      as a line of links rather than more rows. Offered only when no template
      came with the visit; choosing one leads the list with it, as a template
      link does.
    -->
    <p
      v-if="intentStarts.length && templateState === 'none'"
      class="method__more method__intent"
      data-testid="create-intent-starts"
    >
      <span class="method__intent-label">{{ t('forms.create.start.intent_title') }}:</span>
      <template v-for="(start, index) in intentStarts" :key="start.slug">
        <span v-if="index > 0" class="method__more-dot" aria-hidden="true">·</span>
        <NuxtLink
          :to="{ name: 'forms-create', query: { template: start.slug, ref: 'forms_create_intent' } }"
          class="method__link"
          :data-testid="`create-intent-${start.slug}`"
        >
          {{ start.label }}
        </NuxtLink>
      </template>
    </p>

    <!--
      Two links, not two more rows.
      Browsing templates and importing are detours, not answers to "how do you
      want to start" — and drawn as full rows with icons, descriptions and
      arrows they read as a second set of choices, which is how a screen holding
      one question ended up holding five. As a line of links they stay one click
      away and stop competing.
    -->
    <p class="method__more">
      <button type="button" class="method__link" data-testid="create-method-templates" @click="emit('browse')">
        {{ t('forms.create.base.browse_templates') }}
      </button>
      <span class="method__more-dot" aria-hidden="true">·</span>
      <!-- Named by where the form comes from: "an existing form" is now the
           row above, which reads the author's own file. -->
      <button type="button" class="method__link" data-testid="create-method-import" @click="emit('import')">
        {{ t('forms.create.wizard.import_link') }}
      </button>
    </p>
  </section>
</template>

<script setup>
import CreateOnboardingVideo from '~/components/pages/forms/create/CreateOnboardingVideo.vue'
import { readSolutionIntent } from '~/lib/forms/solution-intent'
import { AI_DOCUMENT_ACCEPT, AI_DOCUMENT_MAX_BYTES, validateAiDocument } from '~/composables/forms/useAiDocumentReader'
import { useAiQuota } from '~/composables/forms/useAiQuota'

/**
 * Step one: how the form gets made.
 *
 * Four rows, and then a line of links. Browsing templates and importing an
 * existing form are real capabilities, but they are not answers to "how do you
 * want to start" in the same sense as the other three — they are detours that
 * end back here or in the editor. Drawn as rows of their own, with icon chips,
 * descriptions and arrows, they turned a first screen into five decisions and a
 * section heading; as two links they stay one click away and stop competing.
 *
 * Every row acts on the first click. These used to be radios settled by a
 * primary button underneath, which asked for two clicks to answer a question
 * that has one answer — and, worse, put two interaction models on one screen,
 * since the two rows below have always acted immediately. Buttons also keep the
 * keyboard honest: in a radio group the arrow keys *change the selection*, so a
 * group that acted on change would carry someone off the screen for pressing
 * the key that merely looks at the next option.
 *
 * Nothing is preselected any more, so the recommendation has to be visible
 * rather than implied by a filled dot: the AI row keeps its badge and takes the
 * accent rail the chosen row used to wear.
 */
const props = defineProps({
  /** Whether the plan and workspace can actually run a generation. */
  aiAvailable: { type: Boolean, default: false },
  /** The template this visit arrived with, once it has loaded. */
  template: { type: Object, default: null },
  /** `none` | `pending` | `ready` | `unavailable`. */
  templateState: { type: String, default: 'none' },
  /**
   * Shown once per account: `{ title, line }`. Only the line is drawn — as the
   * subtitle, in place of the generic one. The title used to sit above the
   * heading as an eyebrow, which is a label the heading does not need, and
   * stacking it made a screen whose whole job is one question open with three
   * blocks of text before the question.
   */
  greeting: { type: Object, default: null },
})

const emit = defineEmits(['choose', 'document', 'browse', 'import'])

/**
 * "I have an existing form" acts like the other rows, on the first click, by
 * opening the file picker. The file is checked here, where the row is, so a
 * spreadsheet over the size limit is refused beside the button that chose
 * it, before anything uploads.
 */
const documentInput = ref(null)
const documentError = ref('')
const { limits: aiLimits, refresh: refreshLimits } = useAiQuota()
const documentMaxBytes = computed(() => aiLimits.value?.attachment_max_bytes ?? AI_DOCUMENT_MAX_BYTES)

function onOption(option) {
  if (option.value !== 'document') return emit('choose', option.value)
  documentError.value = ''
  documentInput.value?.click()
}

function pickDocument(event) {
  const file = event.target?.files?.[0]
  event.target.value = ''
  if (!file) return
  const problem = validateAiDocument(file, documentMaxBytes.value)
  if (problem) {
    documentError.value = problem === 'document_too_large'
      ? t('forms.create.wizard.document_too_large', { mb: documentMaxBytes.value / (1024 * 1024) })
      : t('forms.create.wizard.document_unsupported')
    return
  }
  emit('document', file)
}

// Read after mount: the note lives in this browser only.
const intentStarts = ref([])
onMounted(() => {
  intentStarts.value = readSolutionIntent()?.templates ?? []
  if (props.aiAvailable) refreshLimits()
})

const { t } = useI18n()
const { isRtl } = useAppDirection()
const forwardIcon = computed(() => (isRtl.value ? 'i-heroicons-arrow-left' : 'i-heroicons-arrow-right'))

const heading = ref(null)

/**
 * The predefined row describes whichever starting form is actually behind it.
 *
 * When a template loaded, it is named and described in the visitor's own words
 * from the catalogue. When one was requested and could not be opened, the row
 * falls back to the contact starter and says so, rather than keeping the
 * template's promise over a form that is not the template.
 */
const predefined = computed(() => {
  if (props.templateState === 'pending') {
    return { label: t('forms.create.wizard.predefined_loading'), description: '', loading: true }
  }
  if (props.templateState === 'ready' && props.template) {
    return {
      label: props.template.name || props.template.title || t('forms.create.base.contact_form'),
      description: props.template.short_description
        || props.template.description
        || t('forms.create.wizard.predefined_template_description'),
      loading: false,
    }
  }
  return {
    label: t('forms.create.base.contact_form'),
    description: t('forms.create.base.contact_form_description'),
    loading: false,
  }
})

/**
 * Someone who arrived on a template link has already answered "how do you want
 * to start": with that template. It leads the list and carries the accent,
 * instead of sitting third, below the fold on a phone, under two options they
 * did not come for. Without a template the order stays AI, blank, contact.
 */
const arrivedWithTemplate = computed(() => ['ready', 'pending'].includes(props.templateState))

const showVideo = computed(() => props.aiAvailable && !arrivedWithTemplate.value)
const onboardingVideo = ref(null)

const options = computed(() => {
  const [ai, document, blank, predefinedRow] = baseOptions.value
  if (!arrivedWithTemplate.value) return [ai, document, blank, predefinedRow]

  return [
    { ...predefinedRow, recommended: props.templateState === 'ready' },
    { ...ai, recommended: false, badge: null },
    document,
    blank,
  ]
})

const baseOptions = computed(() => [
  {
    value: 'ai',
    icon: 'i-heroicons-sparkles',
    label: t('forms.create.base.ai_generator'),
    description: props.aiAvailable
      ? t('forms.create.wizard.ai_description')
      : t('forms.create.wizard.ai_unavailable'),
    badge: props.aiAvailable ? t('forms.create.wizard.recommended_badge') : null,
    recommended: props.aiAvailable,
    disabled: !props.aiAvailable,
    loading: false,
  },
  {
    // The paper or digital form a business already uses. Read by the same
    // generator as the row above, so it needs what that row needs.
    value: 'document',
    icon: 'i-heroicons-document-arrow-up',
    label: t('forms.create.wizard.document_label'),
    description: props.aiAvailable
      ? t('forms.create.wizard.document_description')
      : t('forms.create.wizard.document_unavailable'),
    badge: null,
    recommended: false,
    disabled: !props.aiAvailable,
    loading: false,
  },
  {
    value: 'blank',
    icon: 'i-heroicons-pencil-square',
    label: t('forms.create.base.blank_form'),
    description: t('forms.create.wizard.blank_description'),
    badge: null,
    recommended: false,
    disabled: false,
    loading: false,
  },
  {
    value: 'predefined',
    icon: 'i-heroicons-document-duplicate',
    label: predefined.value.label,
    description: predefined.value.description,
    badge: props.templateState === 'ready' ? t('forms.create.wizard.your_template_badge') : null,
    recommended: false,
    disabled: false,
    // Held shut until the catalogue answers. This row opens the editor on the
    // click, and the fallback it would open while the template is still in
    // flight is the contact starter — the one form the visitor demonstrably did
    // not ask for, since they arrived on a template link.
    loading: predefined.value.loading,
  },
])

// One stagger origin for the whole list, so the rows arrive as a sequence
// rather than three independent animations that happen to overlap.
const staggerRoot = { '--stagger': '70ms' }

defineExpose({
  focus: () => heading.value?.focus?.(),
})
</script>

<style scoped>
.method__title {
  text-wrap: balance;
  font-size: 1.75rem;
  font-weight: 700;
  line-height: 1.15;
  letter-spacing: -0.03em;
  color: var(--color-ink-950, #0a0a10);
}

.method__title:focus-visible {
  outline: none;
}

@media (min-width: 640px) {
  .method__title {
    font-size: 2.25rem;
  }
}

.method__subtitle {
  margin-inline: auto;
  margin-top: 0.75rem;
  max-width: 34rem;
  text-wrap: pretty;
  font-size: 0.9375rem;
  line-height: 1.75rem;
  color: var(--color-ink-600, #52526a);
}

@media (min-width: 640px) {
  .method__subtitle {
    font-size: 1rem;
  }
}

/* ---- the choices ---------------------------------------------------- */

.method__list {
  margin-top: 1.75rem;
  display: flex;
  flex-direction: column;
  gap: 0.625rem;
}

@media (min-width: 640px) {
  .method__list {
    margin-top: 2rem;
  }
}

.method {
  position: relative;
  display: flex;
  cursor: pointer;
  align-items: flex-start;
  gap: 0.875rem;
  overflow: hidden;
  border-radius: var(--radius-xl, 16px);
  border: 1px solid var(--color-ink-200, #dcdce4);
  background: #fff;
  padding: 1rem 1.125rem;
  text-align: start;
  transition:
    border-color 180ms var(--ease-out, cubic-bezier(0.22, 1, 0.36, 1)),
    box-shadow 180ms var(--ease-out, cubic-bezier(0.22, 1, 0.36, 1)),
    transform 180ms var(--ease-out, cubic-bezier(0.22, 1, 0.36, 1));
  animation: method-in 520ms var(--ease-out, cubic-bezier(0.22, 1, 0.36, 1)) both;
  animation-delay: calc(var(--i, 0) * var(--stagger, 70ms));
}

/* An accent rail on the inline-start edge instead of a filled card. It used to
   mark the selected row; with nothing selected it marks the recommended one,
   which has to carry the suggestion on its own now that no dot is filled in. */
.method::before {
  content: '';
  position: absolute;
  inset-block: 0;
  inset-inline-start: 0;
  width: 3px;
  background: var(--color-brand-500, #2563eb);
  transform: scaleY(0);
  transform-origin: center;
  transition: transform 240ms var(--ease-out, cubic-bezier(0.22, 1, 0.36, 1));
}

.method:hover:not(:disabled) {
  border-color: var(--color-ink-300, #c4c4d0);
  box-shadow: 0 1px 2px rgb(10 10 16 / 0.04), 0 8px 24px -20px rgb(10 10 16 / 0.45);
}

.method--lead {
  border-color: var(--color-brand-300, #82bbff);
  box-shadow: 0 1px 2px rgb(37 99 235 / 0.06), 0 8px 24px -18px rgb(37 99 235 / 0.5);
}

.method--lead::before {
  transform: scaleY(1);
}

.method--lead:hover:not(:disabled) {
  border-color: var(--color-brand-500, #2563eb);
  box-shadow: 0 1px 2px rgb(37 99 235 / 0.08), 0 10px 28px -18px rgb(37 99 235 / 0.6);
}

.method--muted {
  cursor: not-allowed;
  background: var(--color-ink-50, #f7f7f9);
}

.method--muted .method__name,
.method--muted .method__icon {
  color: var(--color-ink-500, #68687c);
}

/* On the row itself: the row *is* the control now, so there is no inner
   element whose focus could be mistaken for the row's. */
.method:focus-visible {
  outline: 2px solid var(--color-brand-500, #2563eb);
  outline-offset: 2px;
}

.method__icon {
  display: flex;
  height: 2.5rem;
  width: 2.5rem;
  flex: none;
  align-items: center;
  justify-content: center;
  border-radius: var(--radius-lg, 12px);
  background: var(--color-ink-50, #f7f7f9);
  color: var(--color-ink-600, #52526a);
  transition:
    background-color 180ms var(--ease-out, cubic-bezier(0.22, 1, 0.36, 1)),
    color 180ms var(--ease-out, cubic-bezier(0.22, 1, 0.36, 1));
}

.method--lead .method__icon {
  background: var(--color-brand-50, #ecf5ff);
  color: var(--color-brand-600, #1e4fd0);
}

/* Says the row goes somewhere. Purely decorative — the accessible name is the
   option's own title and description — but it is the one mark that separates
   "pick this" from "this happens when you press it", and after the primary
   button below was retired it is the only place that difference is drawn. */
.method__arrow {
  margin-top: 0.625rem;
  height: 1rem;
  width: 1rem;
  flex: none;
  color: var(--color-ink-400, #9d9dad);
  transition: transform 180ms var(--ease-out, cubic-bezier(0.22, 1, 0.36, 1));
}

.method:hover:not(:disabled) .method__arrow {
  transform: translateX(0.125rem);
}

[dir='rtl'] .method:hover:not(:disabled) .method__arrow {
  transform: translateX(-0.125rem);
}

.method--lead .method__arrow {
  color: var(--color-brand-500, #2563eb);
}

.method__heading {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.25rem 0.5rem;
}

.method__name {
  font-size: 1rem;
  font-weight: 600;
  color: var(--color-ink-950, #0a0a10);
}

.method__badge {
  border-radius: 999px;
  background: var(--color-brand-50, #ecf5ff);
  padding: 0.1875rem 0.5rem;
  font-size: 0.6875rem;
  font-weight: 600;
  line-height: 1;
  color: var(--color-brand-700, #1d3fa6);
}

.method__description {
  margin-top: 0.25rem;
  display: block;
  font-size: 0.875rem;
  line-height: 1.5rem;
  color: var(--color-ink-500, #68687c);
}

/* ---- notice ---------------------------------------------------------- */

.method__notice {
  margin-top: 0.75rem;
  display: flex;
  align-items: flex-start;
  gap: 0.5rem;
  border-radius: var(--radius-lg, 12px);
  background: var(--color-ink-50, #f7f7f9);
  padding: 0.625rem 0.75rem;
  font-size: 0.8125rem;
  line-height: 1.25rem;
  color: var(--color-ink-600, #52526a);
}

.method__notice--error {
  background: var(--color-red-50, #fef2f2);
  color: var(--color-red-800, #991b1b);
}

/* ---- secondary ways -------------------------------------------------- */

.method__more {
  margin-top: 1.5rem;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: center;
  gap: 0.5rem;
  font-size: 0.875rem;
  line-height: 1.25rem;
}

.method__intent {
  margin-top: 1rem;
}

.method__intent-label {
  color: var(--color-ink-700, #3b3b4f);
  font-weight: 600;
}

.method__more-dot {
  color: var(--color-ink-300, #c4c4d0);
}

.method__link {
  border-radius: var(--radius-md, 8px);
  color: var(--color-ink-600, #52526a);
  text-decoration: underline;
  text-decoration-color: var(--color-ink-300, #c4c4d0);
  text-underline-offset: 4px;
  transition: color 150ms var(--ease-out, cubic-bezier(0.22, 1, 0.36, 1));
}

.method__link:hover {
  color: var(--color-ink-900, #15151c);
  text-decoration-color: currentColor;
}

.method__link:focus-visible {
  outline: 2px solid var(--color-brand-500, #2563eb);
  outline-offset: 3px;
}

/* The clip under the subtitle: the same quiet link, with a play mark and a
   target a thumb can hit. */
.method__watch {
  margin-top: 0.25rem;
  display: flex;
  justify-content: center;
  font-size: 0.875rem;
  line-height: 1.25rem;
}

.method__watch-link {
  display: inline-flex;
  min-height: 2.75rem;
  align-items: center;
  gap: 0.375rem;
  padding-inline: 0.25rem;
}

@keyframes method-in {
  from {
    opacity: 0;
    transform: translateY(0.625rem);
  }
}

@media (prefers-reduced-motion: reduce) {
  .method {
    animation: none;
  }

  .method::before,
  .method__arrow {
    transition: none;
  }
}
</style>
