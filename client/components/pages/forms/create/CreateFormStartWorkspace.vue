<template>
  <div class="create-start flex min-h-[100dvh] flex-col bg-white text-ink-800">
    <header
      class="border-b border-ink-100/70 bg-white/80 backdrop-blur-md"
      style="padding-top: env(safe-area-inset-top);"
    >
      <div class="mx-auto flex h-14 w-full max-w-3xl items-center justify-between gap-3 px-5 sm:px-6">
        <div class="flex min-w-0 items-center gap-2 text-sm font-semibold tracking-tight text-ink-800">
          <img
            src="/img/logo-96.png"
            alt=""
            aria-hidden="true"
            width="24"
            height="24"
            class="h-6 w-6 object-contain"
          >
          <span class="truncate" translate="no">Formy</span>
        </div>

        <button
          type="button"
          class="create-start__leave"
          @click="emit('cancel')"
        >
          {{ isGuest ? t('common.back') : t('forms.create.start.back') }}
          <UIcon :name="backIcon" class="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
    </header>

    <div
      class="mx-auto w-full max-w-3xl flex-1 px-5 pt-6 sm:px-6 sm:pt-9"
      style="padding-bottom: max(3rem, env(safe-area-inset-bottom));"
    >
      <section class="text-center" aria-labelledby="create-start-title">
        <h1
          id="create-start-title"
          class="text-balance text-[1.75rem] font-bold leading-[1.15] tracking-[-0.03em] text-ink-950 sm:text-[2.25rem]"
        >
          {{ t('forms.create.start.title') }}
        </h1>
        <p class="mx-auto mt-3 max-w-xl text-pretty text-[15px] leading-7 text-ink-600 sm:text-base">
          {{ t('forms.create.start.subtitle') }}
        </p>
      </section>

      <section class="mt-7 space-y-3 sm:mt-8" :aria-label="t('forms.create.start.methods_title')">
        <!--
          A guest cannot run the account generator, so AI is offered the two
          ways a visitor really can use it: the no-signup paper-form converter
          when it is open, and describing the form in words in a free account.
          Each is a plain link, so the card is a group rather than one button.
        -->
        <div
          v-if="isGuest"
          class="create-method create-method--ai"
          role="group"
          aria-labelledby="create-guest-ai-title"
          data-testid="create-method-guest-ai"
        >
          <span class="create-method__icon create-method__icon--brand" aria-hidden="true">
            <UIcon name="i-heroicons-sparkles" class="h-[22px] w-[22px]" />
          </span>
          <span class="min-w-0 flex-1">
            <span class="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span id="create-guest-ai-title" class="text-base font-semibold text-ink-950">{{ t('forms.create.base.ai_generator') }}</span>
              <span class="rounded-full bg-brand-600 px-2 py-[3px] text-[11px] font-semibold leading-none text-white">
                {{ t('forms.create.wizard.recommended_badge') }}
              </span>
            </span>
            <span class="mt-1 block text-sm leading-6 text-ink-500">
              {{ guestConverterOpen ? t('forms.create.start.guest_ai_description') : t('forms.create.start.guest_ai_description_account') }}
            </span>
            <span class="create-method__actions">
              <NuxtLink
                v-if="guestConverterOpen"
                :to="{ path: '/features/paper-form-to-digital', hash: '#try', state: { ref: 'forms_create_guest_ai' } }"
                class="create-method__action create-method__action--primary"
                data-testid="create-guest-ai-upload"
              >
                <UIcon name="i-heroicons-document-arrow-up" class="size-[18px] shrink-0" aria-hidden="true" />
                {{ t('forms.create.start.guest_ai_upload') }}
              </NuxtLink>
              <NuxtLink
                :to="{ name: 'register', query: { ref: 'forms_create_guest_ai' } }"
                class="create-method__action"
                :class="{ 'create-method__action--primary': !guestConverterOpen }"
                data-testid="create-guest-ai-describe"
              >
                <UIcon name="i-heroicons-chat-bubble-bottom-center-text" class="size-[18px] shrink-0" aria-hidden="true" />
                {{ t('forms.create.start.guest_ai_describe') }}
              </NuxtLink>
            </span>
          </span>
        </div>

        <button
          v-if="showAiPath"
          type="button"
          class="create-method"
          data-testid="create-method-ai"
          @click="selectAiMethod"
        >
          <span class="create-method__icon" aria-hidden="true">
            <UIcon name="i-heroicons-sparkles" class="h-[22px] w-[22px]" />
          </span>
          <span class="min-w-0 flex-1">
            <span class="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span class="text-base font-semibold text-ink-950">{{ t('forms.create.base.ai_generator') }}</span>
              <UIcon
                v-if="!userCanUseAi"
                name="i-heroicons-lock-closed"
                class="size-3.5 text-ink-500"
                :aria-label="t('forms.create.ai.composer.locked_title')"
              />
            </span>
            <span class="mt-1 block text-sm leading-6 text-ink-500">{{ t('forms.create.base.ai_generator_description') }}</span>
          </span>
          <UIcon :name="forwardIcon" class="create-method__arrow" aria-hidden="true" />
        </button>

        <button
          type="button"
          class="create-method"
          data-testid="create-method-blank"
          @click="startFrom('blank')"
        >
          <span class="create-method__icon" aria-hidden="true">
            <UIcon name="i-heroicons-pencil-square" class="h-[22px] w-[22px]" />
          </span>
          <span class="min-w-0 flex-1">
            <span class="text-base font-semibold text-ink-950">{{ t('forms.create.base.blank_form') }}</span>
            <span class="mt-1 block text-sm leading-6 text-ink-500">{{ t('forms.create.base.blank_form_description') }}</span>
          </span>
          <UIcon :name="forwardIcon" class="create-method__arrow" aria-hidden="true" />
        </button>
      </section>

      <section
        v-if="intentStarts.length"
        class="mt-5 sm:mt-6"
        aria-labelledby="create-intent-starts"
        data-testid="create-intent-starts"
      >
        <h2 id="create-intent-starts" class="text-sm font-semibold text-ink-700">
          {{ t('forms.create.start.intent_title') }}
        </h2>
        <div class="mt-2.5 flex flex-wrap gap-2">
          <NuxtLink
            v-for="start in intentStarts"
            :key="start.slug"
            :to="{ name: isGuest ? 'forms-create-guest' : 'forms-create', query: { template: start.slug, ref: 'forms_create_intent' } }"
            class="create-intent"
            :data-testid="`create-intent-${start.slug}`"
          >
            <UIcon name="i-heroicons-document-text" class="h-4 w-4 shrink-0 text-brand-600" aria-hidden="true" />
            <span class="min-w-0 truncate">{{ start.label }}</span>
          </NuxtLink>
        </div>
      </section>

      <section class="mt-5 sm:mt-6" aria-labelledby="create-more-ways">
        <h2 id="create-more-ways" class="text-sm font-semibold text-ink-700">
          {{ t('forms.create.start.more_ways') }}
        </h2>
        <div class="mt-2.5 divide-y divide-ink-100 overflow-hidden rounded-2xl border border-ink-200 bg-white">
          <NuxtLink :to="{ name: 'templates', state: { ref: 'forms_create' } }" class="create-row" data-testid="create-method-templates">
            <span class="create-row__icon" aria-hidden="true">
              <UIcon name="i-heroicons-rectangle-stack" class="h-[18px] w-[18px]" />
            </span>
            <span class="min-w-0 flex-1">
              <span class="block text-sm font-semibold text-ink-900">{{ t('forms.create.base.browse_templates') }}</span>
              <span class="mt-0.5 block text-[13px] leading-5 text-ink-600">{{ t('forms.create.base.browse_templates_description') }}</span>
            </span>
            <UIcon :name="forwardIcon" class="create-row__arrow" aria-hidden="true" />
          </NuxtLink>
          <button type="button" class="create-row" data-testid="create-method-contact" @click="startFrom('contact')">
            <span class="create-row__icon" aria-hidden="true">
              <UIcon name="i-heroicons-envelope" class="h-[18px] w-[18px]" />
            </span>
            <span class="min-w-0 flex-1">
              <span class="block text-sm font-semibold text-ink-900">{{ t('forms.create.base.contact_form') }}</span>
              <span class="mt-0.5 block text-[13px] leading-5 text-ink-600">{{ t('forms.create.base.contact_form_description') }}</span>
            </span>
            <UIcon :name="forwardIcon" class="create-row__arrow" aria-hidden="true" />
          </button>
          <button v-if="!isGuest" type="button" class="create-row" data-testid="create-method-import" @click="importOpen = true">
            <span class="create-row__icon" aria-hidden="true">
              <UIcon name="i-heroicons-arrow-down-tray" class="h-[18px] w-[18px]" />
            </span>
            <span class="min-w-0 flex-1">
              <span class="block text-sm font-semibold text-ink-900">{{ t('forms.create.start.import_title') }}</span>
              <span class="mt-0.5 block text-[13px] leading-5 text-ink-600">{{ t('forms.create.start.import_description') }}</span>
            </span>
            <UIcon :name="forwardIcon" class="create-row__arrow" aria-hidden="true" />
          </button>
        </div>
      </section>

      <p class="mt-5 flex items-start justify-center gap-2 text-[13px] leading-5 text-ink-500">
        <UIcon name="i-heroicons-lock-closed" class="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        {{ t('forms.create.start.private_hint') }}
      </p>
    </div>

    <FormImportModal
      v-if="!isGuest"
      v-model="importOpen"
      :show-trigger="false"
      :navigate-on-success="false"
      :default-source="initialImportSource"
      @imported="emit('imported', $event)"
    />
  </div>
</template>

<script setup>
/**
 * Formy: "how do you want to start?" — the chooser in front of the editor.
 *
 * Deliberately built from the same parts as the welcome launchpad: one column,
 * a centred question, the real starting points as plain cards, and everything
 * else demoted to a quiet list. A returning author and a brand-new one should
 * recognise the same screen.
 *
 * The response-experience picker and its live demo form used to sit alongside
 * all of this. Asking someone to choose how answers are *presented* before
 * they have a single question written is a decision without a subject, and the
 * demo form invited them to fill in a form instead of building one. Every
 * start is רציף (classic); the experience is chosen in the editor, where there
 * is something to look at, or on the AI composer's own switch.
 */
import FormImportModal from '~/components/pages/forms/create/FormImportModal.vue'
import { DEFAULT_PRESENTATION_STYLE } from '~/lib/forms/create-style'
import { readSolutionIntent } from '~/lib/forms/solution-intent'

const props = defineProps({
  isGuest: { type: Boolean, default: false },
  initialMethod: { type: String, default: null },
  initialImportSource: { type: String, default: 'typeform' },
})

const emit = defineEmits(['cancel', 'start', 'ai', 'imported'])
const { t } = useI18n()
const { isRtl } = useAppDirection()
const aiAvailable = useFeatureFlagRef('ai_features', false)
const currentWorkspace = useCurrentWorkspace().current
const importOpen = ref(false)
const backIcon = computed(() => isRtl.value ? 'i-heroicons-arrow-right' : 'i-heroicons-arrow-left')
const forwardIcon = computed(() => isRtl.value ? 'i-heroicons-arrow-left' : 'i-heroicons-arrow-right')
const userCanUseAi = computed(() => !props.isGuest && Boolean(currentWorkspace.value?.features?.ai_generation))
const showAiPath = computed(() => Boolean(aiAvailable.value) && !props.isGuest)
// The no-signup paper-form converter, when it is switched on.
const guestConverterOpen = computed(() => props.isGuest && useFeatureFlag('guest_ai.enabled', false) === true)

// Read after mount: the note lives in this browser, and rendering it on the
// server would hydrate a list the server could not have known about.
const intentStarts = ref([])
onMounted(() => {
  intentStarts.value = readSolutionIntent()?.templates ?? []
})

function startFrom(method) {
  emit('start', { method, presentationStyle: DEFAULT_PRESENTATION_STYLE })
}

function selectAiMethod() {
  emit('ai', { presentationStyle: DEFAULT_PRESENTATION_STYLE })
}

watch(
  () => props.initialMethod,
  (method) => {
    if (method === 'import' && !props.isGuest) importOpen.value = true
  },
  { immediate: true },
)
</script>

<style scoped>
.create-start {
  color-scheme: light;
  touch-action: manipulation;
}

.create-start__leave {
  display: inline-flex;
  min-height: 2.75rem;
  align-items: center;
  gap: 0.375rem;
  border-radius: 0.5rem;
  padding-inline: 0.625rem;
  font-size: 0.875rem;
  font-weight: 500;
  color: var(--color-ink-500);
  transition: background-color var(--dur-fast) var(--ease-out), color var(--dur-fast) var(--ease-out);
}

.create-start__leave:hover {
  background: var(--color-ink-50);
  color: var(--color-ink-900);
}

/* ── Templates for the audience the visitor came from ──────────────────── */
.create-intent {
  display: inline-flex;
  max-width: 100%;
  min-height: 2.75rem;
  align-items: center;
  gap: 0.5rem;
  padding: 0.5rem 0.875rem;
  border: 1px solid var(--color-ink-200);
  border-radius: 9999px;
  background: #fff;
  font-size: 0.875rem;
  font-weight: 600;
  color: var(--color-ink-900);
  transition: border-color var(--dur) var(--ease-out), background-color var(--dur) var(--ease-out);
}

.create-intent:hover {
  border-color: var(--color-brand-400);
  background: var(--color-brand-50);
}

.create-intent:focus-visible {
  outline: 2px solid var(--color-focus-ring);
  outline-offset: 2px;
}

/* ── Starting points ───────────────────────────────────────────────────── */
.create-method {
  display: flex;
  width: 100%;
  align-items: center;
  gap: 0.875rem;
  padding: 1rem 1.125rem;
  text-align: start;
  border: 1px solid var(--color-ink-200);
  border-radius: 1rem;
  background: #fff;
  box-shadow: var(--shadow-xs);
  transition:
    border-color var(--dur) var(--ease-out),
    box-shadow var(--dur) var(--ease-out),
    transform var(--dur) var(--ease-out);
}

.create-method:hover {
  border-color: var(--color-brand-400);
  box-shadow: var(--shadow-md);
}

.create-method__icon {
  display: inline-flex;
  height: 2.5rem;
  width: 2.5rem;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  border-radius: 0.75rem;
  background: var(--color-ink-50);
  color: var(--color-ink-700);
  box-shadow: inset 0 0 0 1px var(--color-ink-100);
}

.create-method__icon--brand {
  background: var(--color-brand-600);
  color: #fff;
  box-shadow: none;
}

.create-method--ai {
  align-items: flex-start;
  border-color: var(--color-brand-200);
  background: linear-gradient(180deg, var(--color-brand-50), #fff 70%);
}

.create-method--ai:hover {
  border-color: var(--color-brand-200);
  box-shadow: var(--shadow-xs);
}

.create-method__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
  margin-top: 0.875rem;
}

.create-method__action {
  display: inline-flex;
  min-height: 2.75rem;
  align-items: center;
  gap: 0.5rem;
  padding: 0.5rem 1rem;
  border: 1px solid var(--color-ink-200);
  border-radius: 0.75rem;
  background: #fff;
  font-size: 0.9375rem;
  font-weight: 600;
  color: var(--color-ink-900);
  transition: border-color var(--dur-fast) var(--ease-out), background-color var(--dur-fast) var(--ease-out);
}

.create-method__action:hover {
  border-color: var(--color-brand-400);
  background: var(--color-brand-50);
  text-decoration: none;
}

.create-method__action--primary {
  border-color: var(--color-brand-600);
  background: var(--color-brand-600);
  color: #fff;
}

.create-method__action--primary:hover {
  border-color: var(--color-brand-700);
  background: var(--color-brand-700);
}

.create-method__action:focus-visible {
  outline: 2px solid var(--color-focus-ring);
  outline-offset: 2px;
}

@media (max-width: 30rem) {
  .create-method__action {
    flex: 1 1 100%;
    justify-content: center;
  }
}

.create-method__arrow {
  height: 1rem;
  width: 1rem;
  flex-shrink: 0;
  color: var(--color-ink-400);
}

/* ── Quieter alternatives ──────────────────────────────────────────────── */
.create-row {
  display: flex;
  width: 100%;
  align-items: center;
  gap: 0.75rem;
  padding: 0.75rem 0.875rem;
  text-align: start;
  background: #fff;
  transition: background-color var(--dur-fast) var(--ease-out);
}

/* The list clips at its rounded edge (rounded-2xl inside a 1px border), so
   the first and last rows take its inner corners, and the focus outline
   drawn inside a row follows the curve rather than being cut by it. */
.create-row:first-child {
  border-start-start-radius: calc(1rem - 1px);
  border-start-end-radius: calc(1rem - 1px);
}

.create-row:last-child {
  border-end-start-radius: calc(1rem - 1px);
  border-end-end-radius: calc(1rem - 1px);
}

.create-row:hover {
  background: var(--color-ink-50);
  text-decoration: none;
}

.create-row__icon {
  display: inline-flex;
  height: 2.125rem;
  width: 2.125rem;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  border-radius: 0.625rem;
  background: var(--color-ink-50);
  color: var(--color-brand-700);
  box-shadow: inset 0 0 0 1px var(--color-ink-100);
  transition: background-color var(--dur-fast) var(--ease-out);
}

.create-row:hover .create-row__icon {
  background: #fff;
}

.create-row__arrow {
  height: 1rem;
  width: 1rem;
  flex-shrink: 0;
  color: var(--color-ink-400);
  transition:
    color var(--dur) var(--ease-out),
    transform var(--dur) var(--ease-out);
}

.create-row:hover .create-row__arrow {
  color: var(--color-brand-600);
}

/* Focus. Forced colors drop box shadows and backgrounds, so every mark
   here has an outline in the house focus token, Highlight there. */
.create-method:focus-visible {
  outline: 2px solid transparent;
  outline-offset: 2px;
  border-color: var(--color-brand-500);
  box-shadow: 0 0 0 4px var(--color-focus-ring);
  /* The ring shows at once; while it shows, only the hover lift eases */
  transition-property: transform;
}

/* Inset, since the rows' list clips at its rounded edge (see the first and
   last rows' corners above) */
.create-row:focus-visible,
.create-start__leave:focus-visible {
  outline: 2px solid var(--color-focus-ring);
  outline-offset: -2px;
  background: var(--color-ink-50);
  box-shadow: none;
}

@media (forced-colors: active) {
  .create-method:focus-visible {
    outline-color: var(--color-focus-ring);
  }
}

@media (prefers-reduced-motion: no-preference) {
  .create-method:not(.create-method--ai):hover { transform: translateY(-2px); }
  .create-method:active { transform: translateY(0); }
  .create-row:hover .create-row__arrow { transform: translateX(var(--create-row-arrow-shift, 3px)); }
}

[dir="rtl"] .create-row {
  --create-row-arrow-shift: -3px;
}
</style>
