<template>
  <div
    class="open-complete-form payment-return flex min-h-full flex-col"
    :class="{ 'relative isolate': pageBackground }"
    :dir="direction"
    :data-text-size="textSizeAttr"
    :style="themeStyle"
    data-testid="payment-return"
  >
    <FormPageBackground
      v-if="pageBackground"
      :background="pageBackground"
    />
    <h1
      v-if="look.title"
      class="sr-only"
    >
      {{ look.title }}
    </h1>

    <PaymentTestRibbon v-if="testMode" />

    <div
      class="mx-auto w-full max-w-xl px-4 pb-20"
      :class="isIframe ? 'mt-2' : 'mt-6 sm:mt-10'"
    >
      <img
        v-if="look.logo_picture"
        :src="look.logo_picture"
        :alt="t('forms.logo_alt')"
        class="mx-auto mb-6 w-auto max-w-[min(15rem,calc(100%-2.5rem))] object-contain"
        :class="logoHeightClass"
      >

      <div :class="surfaceClass">
        <PaymentStatusPanel
          :form="look"
          :slug="slug"
          :token="token"
          entry="return"
          :hint="hint"
          :new-tab="newTab"
          @view="onView"
          @state="onState"
          @paid="onPaid"
        />

        <template v-if="paidView && !newTab">
          <PaymentRedirectNotice
            v-if="redirectUrl"
            :form="look"
            :url="redirectUrl"
          />
          <FormSuccessPage
            v-else
            class="mt-8"
            :form="endingForm"
            :ending-text="ending.submitted_text || null"
            :submitted-pdf-url="ending.pdf_url || null"
            :autofocus="false"
            :show-icon="false"
            @restart="emit('restart')"
          />
        </template>
      </div>
    </div>
  </div>
</template>

<script setup>
import { useI18n } from 'vue-i18n'
import FormSuccessPage from '../FormSuccessPage.vue'
import PaymentStatusPanel from './PaymentStatusPanel.vue'
import PaymentRedirectNotice from './PaymentRedirectNotice.vue'
import PaymentTestRibbon from './PaymentTestRibbon.vue'
import { DEFAULT_COLOR } from '~/composables/forms/initForm.js'
import { tailwindcssPaletteGenerator } from '~/lib/colors.js'
import { resolveFormDirection } from '~/lib/forms/form-language.js'
import { formFontFamilyValue, formFontStylesheetUrl, formTextSizeAttr, formTextSizeStyle } from '~/lib/forms/form-typography.js'
import { logoSizeClass } from '~/lib/forms/branding.js'
import { formPageBackground, pageBackgroundCardRing } from '~/lib/forms/page-background.js'
import FormPageBackground from '../FormPageBackground.vue'
import { handleDarkMode } from '~/lib/forms/public-page'
import { sanitizeExternalUrl } from '~/lib/utils.js'
import { useConfetti } from '~/composables/useConfetti'
import { getStorageArea } from '~/lib/browser/safe-storage'
import { STATE, dropPaymentReturn, keepPaymentReturn } from '~/lib/forms/payments/respondent-payment.js'

/**
 * The form's page as the payer comes back to it from Cardcom's page, or
 * opens it from the payment's own link: what became of the payment and,
 * once it is paid, the form's own ending.
 */
const props = defineProps({
  slug: { type: String, required: true },
  token: { type: String, required: true },
  hint: { type: String, default: null },
  newTab: { type: Boolean, default: false },
  // The public form, when it loaded. The payment's own view carries the look
  // otherwise (a password-protected or closed form still shows the receipt).
  pageForm: { type: Object, default: null },
})

const emit = defineEmits(['paid', 'restart'])

const { t } = useI18n()
const isIframe = useIsIframe()

const view = ref(null)
const paidView = ref(null)

const look = computed(() => ({
  color: DEFAULT_COLOR,
  ...(view.value?.form ?? {}),
  ...(props.pageForm ?? {}),
}))

const testMode = computed(() => Boolean(view.value?.test_mode ?? props.pageForm?.payment_state?.test_mode))
const direction = computed(() => resolveFormDirection(look.value))
const textSizeAttr = computed(() => formTextSizeAttr(look.value))
const logoHeightClass = computed(() => logoSizeClass(look.value.logo_settings))

const themeStyle = computed(() => {
  const style = {
    '--font-family': formFontFamilyValue(look.value.font_family),
    ...formTextSizeStyle(look.value),
    direction: direction.value,
    '--form-color': look.value.color,
    '--color-form': look.value.color,
  }
  if (look.value.color) {
    const palette = tailwindcssPaletteGenerator(look.value.color).primary
    Object.entries(palette).forEach(([shade, value]) => {
      style[`--color-form-${shade}`] = value
    })
  }
  return style
})

// The page and the card the form itself sits on (OpenCompleteForm's
// background, OpenForm's `formSurfaceClass`).
const pageBackground = computed(() => formPageBackground(look.value))
const surfaceClass = computed(() => {
  if (look.value.transparent_background) return ''
  const radius = { none: 'rounded-none', small: 'rounded-2xl', full: 'rounded-3xl' }[look.value.border_radius] || 'rounded-2xl'
  return [
    'p-6 sm:p-8',
    radius,
    'bg-white dark:bg-notion-dark-light',
    `ring-1 ${pageBackgroundCardRing(pageBackground.value)} dark:ring-white/10`,
    'shadow-lg dark:shadow-none',
  ]
})

const ending = computed(() => paidView.value?.ending ?? {})

const redirectUrl = computed(() => (ending.value.redirect && sanitizeExternalUrl(ending.value.redirect_url)) || null)

// The form's ending as the server chose it for this response.
const endingForm = computed(() => ({
  ...look.value,
  submitted_text: ending.value.submitted_text ?? look.value.submitted_text,
  re_fillable: Boolean(ending.value.re_fillable),
  re_fill_button_text: ending.value.re_fill_button_text ?? null,
  success_template: ending.value.success_template ?? look.value.success_template,
  success_cta_text: ending.value.success_cta_text ?? null,
  success_cta_url: ending.value.success_cta_url ?? null,
  editable_submissions: false,
}))

function onView(next) {
  view.value = next
}

// A payment that is over, one way or another, leaves nothing for a reload
// in this tab to come back to: the form is shown again.
const CLOSED_STATES = new Set([STATE.EXPIRED, STATE.WITHDRAWN, STATE.NOT_FOUND])

function onState(state) {
  if (CLOSED_STATES.has(state)) dropPaymentReturn(getStorageArea('session'), props.slug)
}

function onPaid({ view: paid, fresh }) {
  paidView.value = paid
  if (fresh) {
    // A reload shows the receipt again, without a second celebration or a
    // second conversion.
    keepPaymentReturn(getStorageArea('session'), props.slug, { token: props.token, hint: null, newTab: props.newTab })
    const end = paid?.ending ?? {}
    if (!props.newTab && (end.confetti_on_submission || end.success_template === 'celebration')) useConfetti().play()
  }
  emit('paid', { view: paid, fresh })
}

// Without the public form (closed, protected, or it failed to load), the
// payment's own view themes the page.
watch(() => view.value?.form?.dark_mode, (mode) => {
  if (!props.pageForm && mode) handleDarkMode(mode)
})

useHead({
  link: computed(() => {
    if (props.pageForm) return []
    const href = formFontStylesheetUrl(view.value?.form?.font_family)
    return href ? [{ key: 'payment-return-font', rel: 'stylesheet', href }] : []
  }),
})
</script>
