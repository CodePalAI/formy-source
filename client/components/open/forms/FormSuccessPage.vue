<template>
  <div
    ref="root"
    tabindex="-1"
    class="form-success-page flex flex-col items-center w-full text-center focus:outline-none"
  >
    <!--
      Submitting replaces the form with this page. On screen that is obvious;
      to a screen reader it was silent — the submit button was removed from the
      document, focus fell back to <body>, and nothing said the submission had
      gone through. On a form that stands in for a signature, "did that work?"
      is not a question to leave a respondent holding. Focus moves here, so the
      confirmation is read out, and it is stated in words rather than left to
      whatever the form's author happened to write in the success message —
      which may be nothing at all.
    -->
    <h2 class="sr-only">
      {{ t('forms.submitted_announcement') }}
    </h2>

    <!-- Visual confirmation icon (template-driven, optional) -->
    <div
      v-if="iconName"
      class="form-success-icon flex items-center justify-center rounded-full mb-4"
      :style="iconWrapperStyle"
    >
      <UIcon
        :name="iconName"
        class="size-9"
        aria-hidden="true"
        :style="{ color: 'var(--form-color)' }"
      />
    </div>

    <!-- Heading / body copy (creator-authored rich text).
         A conditional ending replaces these words and nothing else: the icon,
         the style, the buttons and the PDF link all still belong to the form,
         so a respondent who took a different branch is not handed a page that
         looks like it came from somewhere else. -->
    <TextBlock
      v-if="successText"
      class="form-description text-neutral-700 dark:text-neutral-300 whitespace-pre-wrap"
      :content="successText"
      :mentions-allowed="true"
      :form="form"
      :form-data="submittedData"
    />

    <div
      v-if="showsSigningFlowNotice"
      class="mt-5 flex w-full max-w-lg items-start gap-3 rounded-xl border border-blue-200 bg-blue-50/80 px-4 py-3 text-start shadow-sm dark:border-blue-900/80 dark:bg-blue-950/40"
      role="status"
    >
      <UIcon
        name="i-heroicons-arrow-path-rounded-square"
        class="mt-0.5 h-5 w-5 shrink-0 text-blue-600 dark:text-blue-400"
        aria-hidden="true"
      />
      <div>
        <p class="text-sm font-semibold text-blue-950 dark:text-blue-100">
          {{ t('signing.respondent_success.title') }}
        </p>
        <p class="mt-1 text-sm leading-5 text-blue-800 dark:text-blue-200">
          {{ t('signing.respondent_success.body') }}
        </p>
      </div>
    </div>

    <!-- Optional primary call-to-action (next step) -->
    <UButton
      v-if="ctaUrl && ctaText"
      color="form"
      size="lg"
      :to="ctaUrl"
      :external="isExternalCta"
      :target="isExternalCta ? '_blank' : undefined"
      :rel="isExternalCta ? 'noopener noreferrer' : undefined"
      class="mt-5 btn min-h-11 text-[15px]"
      :class="ctaTextClass"
      :style="ctaAccent.style"
      data-testid="form-success-cta"
    >
      {{ ctaText }}
      <span
        v-if="isExternalCta"
        class="sr-only"
      > ({{ t('forms.opens_in_new_tab') }})</span>
    </UButton>

    <!-- Secondary actions: re-fill / edit submission / download PDF -->
    <div
      v-if="showSecondaryActions"
      class="flex flex-wrap w-full gap-2 items-center justify-center mt-6"
    >
      <open-form-button
        v-if="showsNewResponse"
        :form="form"
        icon="i-lucide-rotate-ccw"
        data-testid="form-success-new-response"
        @click="$emit('restart')"
      >
        {{ newResponseLabel }}
      </open-form-button>
      <open-form-button
        v-if="offersEdit"
        :form="form"
        data-testid="form-success-edit-response"
        @click="$emit('edit-submission')"
      >
        {{ form.editable_submissions_button_text }}
      </open-form-button>
      <a
        v-if="submittedPdfUrl"
        :href="submittedPdfUrl"
        target="_blank"
        rel="noopener"
        class="inline-flex min-h-11 items-center gap-2 rounded-md border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 px-4 py-2 text-sm font-medium text-neutral-700 dark:text-neutral-200 hover:bg-neutral-50 dark:hover:bg-neutral-800 transition"
        data-testid="form-pdf-download-button"
      >
        <UIcon
          name="i-lucide-file-down"
          class="size-4"
          aria-hidden="true"
        />
        <span>{{ t('forms.buttons.download_pdf') }}</span>
        <!--
          A link that replaces the page and a link that opens a tab behave
          differently, and only one of them leaves the back button working.
          Said here rather than in the visible label, which the author does
          not control and which is already long enough on a phone.
        -->
        <span class="sr-only"> ({{ t('forms.opens_in_new_tab') }})</span>
      </a>
    </div>
  </div>
</template>

<script setup>
import { filledControlTheme } from '~/lib/forms/readable-text.js'
import { computed, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import TextBlock from '~/components/forms/core/TextBlock.vue'
import OpenFormButton from './OpenFormButton.vue'
import { sanitizeCtaUrl, isExternalCtaUrl } from '~/lib/forms/successCta.js'

const props = defineProps({
  form: { type: Object, required: true },
  submittedData: { type: Object, default: null },
  submissionId: { type: [String, Number], default: null },
  // False for a response that was signed: its respondent may no longer edit
  // it, so the edit is not offered (the server refuses it anyway).
  submissionEditable: { type: Boolean, default: true },
  submittedPdfUrl: { type: String, default: null },
  endingText: { type: String, default: null },
  // Opened from a home-screen icon: there is no reload button, so a new
  // response is always on offer (lib/forms/standalone-display.js).
  offerNewResponse: { type: Boolean, default: false },
  // Under a payment's receipt, which has its own mark and takes focus with
  // its own heading, this page is the rest of the ending: no second mark,
  // and focus stays where the receipt put it.
  autofocus: { type: Boolean, default: true },
  showIcon: { type: Boolean, default: true },
})

const successText = computed(() => props.endingText || props.form.submitted_text)

defineEmits(['restart', 'edit-submission'])

const { t } = useI18n()

const root = ref(null)

onMounted(() => {
  if (!props.autofocus) return
  // `preventScroll` because the caller already animates the window back to the
  // top; without it the browser jumps there instantly and fights that.
  root.value?.focus({ preventScroll: true })
})

// Static icon map — keep names static so the Nuxt Icon module can validate /
// bundle them (dynamic name concatenation silently fails to render).
const SUCCESS_ICONS = {
  classic: null,
  success: 'i-lucide-circle-check',
  celebration: 'i-lucide-party-popper',
  minimal: 'i-lucide-check',
}

const iconName = computed(() => (props.showIcon
  ? SUCCESS_ICONS[props.form?.success_template] ?? SUCCESS_ICONS.success
  : null))

const iconWrapperStyle = computed(() => ({
  width: '4rem',
  height: '4rem',
  backgroundColor: 'color-mix(in srgb, var(--form-color) 12%, transparent)',
}))

// Sanitize the optional CTA URL: allow http(s), mailto, tel and same-origin
// relative paths only. Reject javascript:/data:/vbscript: and anything that
// cannot be parsed, returning null so the button simply isn't rendered.
const ctaUrl = computed(() => sanitizeCtaUrl(props.form?.success_cta_url))

const ctaText = computed(() => (props.form?.success_cta_text || '').trim())

const isExternalCta = computed(() => isExternalCtaUrl(ctaUrl.value))

const showsNewResponse = computed(() => Boolean(props.form?.re_fillable || props.offerNewResponse))

// The owner's own wording when they turned the button on. Otherwise the
// stored text is only the untouched default (English on older forms), so the
// respondent-language label is used instead.
const newResponseLabel = computed(() => (props.form?.re_fillable && props.form?.re_fill_button_text)
  || t('forms.buttons.re_fill'))

const offersEdit = computed(() => Boolean(props.form?.editable_submissions && props.submissionId && props.submissionEditable))

const showSecondaryActions = computed(() =>
  showsNewResponse.value ||
  offersEdit.value ||
  props.submittedPdfUrl
)

const showsSigningFlowNotice = computed(() =>
  props.form?.signing_flow_enabled && props.form?.signing_flow_notify_respondent
)

// The filled CTA is the same control as the submit button in a different
// place, so it is painted by the same rule: deepen the form colour until a
// white label reads on it, and only fall back to a dark label when the colour
// is too pale for that to be possible.
const ctaAccent = computed(() => filledControlTheme(props.form?.color))
const ctaTextClass = computed(() => ctaAccent.value.textClass)
</script>

<style scoped>
.form-success-icon {
  animation: form-success-pop 0.45s cubic-bezier(0.34, 1.56, 0.64, 1) both;
}

@keyframes form-success-pop {
  0% {
    transform: scale(0.6);
    opacity: 0;
  }
  100% {
    transform: scale(1);
    opacity: 1;
  }
}

@media (prefers-reduced-motion: reduce) {
  .form-success-icon {
    animation: none;
  }
}
</style>
