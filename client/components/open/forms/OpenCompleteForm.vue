<template>
  <div
    v-if="form"
    class="open-complete-form flex flex-col min-h-full"
    :class="{ 'relative isolate': pageBackground }"
    :dir="formDirection"
    :data-text-size="textSizeAttr"
    :style="formStyle"
  >
    <FormPageBackground
      v-if="pageBackground"
      :background="pageBackground"
    />
    <!--
      A public form rendered nothing at heading level: the title lives in the
      document `<title>` and in whatever text block the author happened to
      write, so a screen reader landing here had no top-level heading to
      orient by. Visually hidden because most authors already repeat the title
      in the form body and a second visible one would read as a duplicate.
      Public page only — the editor preview sits inside a page with its own h1.
    -->
    <h1
      v-if="isPublicFormPage && form.title"
      class="sr-only"
    >
      {{ form.title }}
    </h1>

    <PaymentTestRibbon v-if="showsPaymentTestRibbon" />

    <v-transition name="fade" mode="out-in">
      <div v-if="isAutoSubmit" key="auto-submit" class="text-center p-6">
        <Loader class="h-6 w-6 text-brand-600 mx-auto" />
      </div>

      <component
        v-else-if="form && formManager && form"
        :key="'form'+form.presentation_style"
        :is="FormComponent"
        :form-manager="formManager"
        :scroll-page="scrollPage"
        :submission-error="submissionError"
        :submission-error-action="submissionErrorAction"
        @submit="triggerSubmit"
        @submission-error-action="reviewResponseDraft"
        @document-ready="onDocumentReady"
        @document-loading="documentReadyHash = null"
        @document-error="documentReadyHash = null"
        class="flex flex-col grow"
      >
      <template v-if="evidenceUnavailable || evidenceOpenInNewTab" #alerts>
        <div class="w-full px-2">
          <UAlert
            v-if="evidenceUnavailable"
            color="warning"
            variant="subtle"
            icon="i-heroicons-pause-circle"
            :title="t('evidence.paused.title')"
            :description="serviceStatusNotice"
            data-testid="evidence-paused-state"
          />
          <!--
            A protected request is only taken on Formy's own top-level page,
            so a framed copy of the form is replaced by a way out rather than
            fields that could never be submitted.
          -->
          <UAlert
            v-else
            class="mx-auto mt-4 max-w-xl"
            color="warning"
            variant="subtle"
            icon="i-heroicons-arrow-top-right-on-square"
            :title="t('evidence.framed.title')"
            :description="t('evidence.framed.description')"
            data-testid="evidence-framed-state"
          >
            <template #actions>
              <UButton
                :href="topLevelUrl"
                target="_blank"
                rel="noopener"
                color="warning"
                variant="solid"
                :label="t('evidence.framed.open')"
              />
            </template>
          </UAlert>
        </div>
      </template>

      <template #password v-if="isPublicFormPage && form.is_password_protected" >
          <div class="w-full">
            <div class="form-group flex flex-wrap w-full max-w-sm mx-auto">
              <div class="relative w-full px-2">
                <text-input :form="passwordForm" name="password" native-type="password" :label="t('forms.password_label')" :help="t('forms.password_protected')" @keydown.enter.prevent="passwordEntered" />
              </div>
            </div>
            <div class="flex flex-wrap justify-center w-full text-center">
              <open-form-button :form="form" class="my-4 px-8" @click="passwordEntered">
                {{ t('forms.submit') }}
              </open-form-button>
            </div>
          </div>
        </template>
        
        <template
          #alerts
          v-if="isPublicFormPage && (form.is_closed || form.visibility=='closed' || form.max_number_of_submissions_reached || form.temporarily_unavailable)"
        >
          <UAlert
            v-if="form.is_closed || form.visibility=='closed'"
            icon="i-heroicons-lock-closed-20-solid"
            color="warning"
            variant="subtle"
            class="m-2 my-4"
            data-testid="public-form-closed"
          >
            <template #description>
              <div class="break-words whitespace-break-spaces" v-html="closedMessage" />
            </template>
          </UAlert>
          <UAlert
            v-else-if="form.max_number_of_submissions_reached"
            icon="i-heroicons-lock-closed-20-solid"
            color="warning"
            variant="subtle"
            class="m-2 my-4"
            data-testid="public-form-max-submissions"
          >
            <template #description>
              <div class="break-words whitespace-break-spaces" v-html="normalizeThemeableColors(form.max_submissions_reached_text)" />
            </template>
          </UAlert>
          <!-- Every completion of this form must be signed and none can be
               right now. Said before anything is filled in, in the same
               neutral words as a refused submission, and nothing about why. -->
          <UAlert
            v-else
            icon="i-heroicons-clock-20-solid"
            color="warning"
            variant="subtle"
            class="m-2 my-4"
            :description="t('plan_limits.public_form_unavailable')"
            data-testid="public-form-temporarily-unavailable"
          />
        </template>

        <!--
          A draft an emailed "continue later" link reopened, and a payment
          this device left unfinished on this form. Both are picked up in
          place, so neither token stays in the address bar.
        -->
        <template
          v-if="resumeNotice || resumeNoticeHeld || showsPaymentResumeBanner"
          #notices
        >
          <div class="w-full space-y-3">
            <ResumeLinkNotice
              v-if="resumeNotice || resumeNoticeHeld"
              :notice="resumeNotice"
              :held="resumeNoticeHeld"
              :may-open="resumeLinkMayOpen"
              :signature="resumeNoticeSignature"
              @retry="resumeLink.retry()"
              @dismiss="resumeLink.dismiss()"
              @switch="resumeLink.switchDraft()"
            />
            <PaymentResumeBanner
              v-if="showsPaymentResumeBanner"
              :slug="form.slug"
              @resume="resumePayment"
            />
          </div>
        </template>

        <!-- Last of the `alerts`, so a payment being picked up wins. -->
        <template
          v-if="resumingPayment"
          #alerts
        >
          <div class="w-full px-2 py-2">
            <PaymentStatusPanel
              :form="form"
              :slug="form.slug"
              :token="resumingPayment.token"
              entry="resume"
              :payment="resumingPayment.view"
              @paid="onResumedPaymentPaid"
            />
            <template v-if="resumedPaidView">
              <PaymentRedirectNotice
                v-if="paidRedirectUrl(resumedPaidView)"
                :form="form"
                :url="paidRedirectUrl(resumedPaidView)"
              />
              <FormSuccessPage
                v-else
                class="mt-8"
                :form="form"
                :ending-text="resumedPaidView.ending?.submitted_text || null"
                :submitted-pdf-url="resumedPaidView.ending?.pdf_url || null"
                :autofocus="false"
                :show-icon="false"
                @restart="leaveResumedPayment"
              />
            </template>
            <div
              v-else
              class="mt-6 flex justify-center"
            >
              <UButton
                variant="link"
                color="neutral"
                class="min-h-11 px-3 font-medium underline underline-offset-4 hover:no-underline"
                data-testid="payment-resume-back"
                @click="leaveResumedPayment"
              >
                {{ t('forms.payment.cardcom.back_to_form') }}
              </UButton>
            </div>
          </div>
        </template>

        <template #cleanings>
          <form-cleanings
            v-if="showFormCleanings"
            class="mb-4 mx-2"
            :form="form"
            :specify-form-owner="true"
          />
        </template>

        <!-- Submitted view provided to renderer. Exposed as a passthrough slot
             so callers (e.g. the template demo preview) can replace the generic
             success page with a context-specific one, while every other usage
             keeps the default FormSuccessPage. -->
        <template #after-submit>
          <slot
            name="after-submit"
            :form="form"
            :submitted-data="submittedData"
            :submission-id="submissionId"
            :submission-editable="submissionEditable"
            :submitted-pdf-url="submittedPdfUrl"
            :ending-text="endingText"
            :restart="restart"
            :edit-submission="editSubmission"
          >
            <div class="space-y-4">
              <!--
                A repeated send whose first try had already arrived: the
                response stands as that try left it.
              -->
              <p
                v-if="sendKept"
                class="mx-2 text-center text-sm text-neutral-600 dark:text-neutral-300"
                role="status"
                data-testid="send-kept"
              >
                {{ t('forms.send_kept') }}
              </p>
              <!--
                Sent, and owes a payment: the response is stored, and the
                ending waits until the server has verified the payment.
              -->
              <template v-if="paymentHandoff">
                <PaymentStatusPanel
                  :form="form"
                  :slug="form.slug"
                  :token="paymentHandoff.token"
                  entry="submit"
                  :payment="paymentHandoff"
                  @paid="onPaymentPaid"
                />
                <template v-if="paymentPaidView">
                  <PaymentRedirectNotice
                    v-if="paidRedirectUrl(paymentPaidView)"
                    :form="form"
                    :url="paidRedirectUrl(paymentPaidView)"
                  />
                  <FormSuccessPage
                    v-else
                    class="mt-8"
                    :form="form"
                    :submitted-data="submittedData"
                    :submission-id="submissionId"
                    :submission-editable="submissionEditable"
                    :submitted-pdf-url="submittedPdfUrl"
                    :ending-text="endingText"
                    :offer-new-response="runsAsHomeScreenApp"
                    :autofocus="false"
                    :show-icon="false"
                    @restart="restart"
                    @edit-submission="editSubmission"
                  />
                </template>
              </template>
              <template v-else>
                <PaymentPreviewNote
                  v-if="previewPaymentMinor !== null"
                  :amount-minor="previewPaymentMinor"
                />
                <FormSuccessPage
                  :form="form"
                  :submitted-data="submittedData"
                  :submission-id="submissionId"
                  :submission-editable="submissionEditable"
                  :submitted-pdf-url="submittedPdfUrl"
                  :ending-text="endingText"
                  :offer-new-response="runsAsHomeScreenApp"
                  @restart="restart"
                  @edit-submission="editSubmission"
                />
              </template>
              <template v-if="!paymentHandoff || paymentPaidView">
                <EvidenceCopyPanel
                  v-if="evidenceCopyToken"
                  :token="evidenceCopyToken"
                  class="mx-2"
                />
                <FormMadeWithInvite
                  v-if="showsMadeWithInvite"
                  :form="form"
                />
              </template>
            </div>
          </slot>
        </template>

        <!--
          Standard forms keep the renderer's own submit button (with its
          captcha, alignment and focused-mode handling). Protected requests
          only add the evidence notice and the retry countdown above it.
          Callers may add their own line there too (the template demo
          preview says that its submit button sends nothing).
        -->
        <template v-if="protectedEvidenceAvailable || $slots['before-submit']" #before-submit>
          <slot name="before-submit" />
          <PublicEvidenceNotice
            v-if="protectedEvidenceAvailable"
            v-model="capacityAcknowledged"
            :evidence="form.evidence"
            :capacity-error="capacityError"
          />
          <p
            v-if="retryBlocked"
            class="mt-2 text-center text-sm text-neutral-600 dark:text-neutral-300"
            role="status"
            data-testid="evidence-retry-countdown"
          >
            {{ t('evidence.retry_in', { seconds: retrySeconds }) }}
          </p>
        </template>

        <!-- A caller may replace the send button itself: the no-signup
             converter's read-only preview shows it switched off, and says
             why. Without the slot, the renderer's own button stays. -->
        <template v-if="$slots['submit-btn']" #submit-btn="slotProps">
          <slot name="submit-btn" v-bind="slotProps" />
        </template>
      </component>
    </v-transition>

    <template v-if="!isAutoSubmit">
      <FirstSubmissionModal
        v-if="firstSubmissionModalOpened"
        :show="showFirstSubmissionModal"
        :form="form"
        @close="showFirstSubmissionModal=false"
      />
    </template>
  </div>
</template>

<script setup>
import { useFormManager } from '~/lib/forms/composables/useFormManager'
import { FormMode } from "~/lib/forms/FormModeStrategy.js"
import { useSignatureCeremony, SIGNATURE_CEREMONY_KEY } from '~/lib/forms/composables/useSignatureCeremony.js'
import OpenForm from './OpenForm.vue'
import OpenFormFocused from './OpenFormFocused.vue'
import OpenFormButton from './OpenFormButton.vue'
import FormSuccessPage from './FormSuccessPage.vue'
import FormMadeWithInvite from './FormMadeWithInvite.vue'
import FormPageBackground from './FormPageBackground.vue'
import { formPageBackground } from '~/lib/forms/page-background.js'
import { showsFormyBadge } from '~/lib/forms/made-with-formy.js'
import VTransition from '~/components/global/transitions/VTransition.vue'
import { useForm } from '~/composables/useForm'
import { useFormValidationToast } from '~/composables/forms/useFormValidationToast'
import { useI18n } from 'vue-i18n'
import { useIsIframe } from '~/composables/useIsIframe'
import Loader from '~/components/global/Loader.vue'
import { tailwindcssPaletteGenerator } from '~/lib/colors.js'
import { useRouter } from 'vue-router'
import { normalizeThemeableColors } from '~/lib/forms/normalizeThemeableColors.js'
import { resolveFormDirection } from '~/lib/forms/form-language.js'
import { provideFormDirection } from '~/composables/useFormDirection'
import { isConnectionFailure, readableServerMessage } from '~/lib/server-message.js'
import { plannedMaintenance } from '~/lib/api-maintenance.js'
import { focusFirstInvalidField } from '~/lib/forms/focusFirstInvalidField.js'
import { announceRefusal } from '~/lib/forms/refusalAnnouncement.js'
import { useSdkBridge } from '~/lib/sdk/useSdkBridge.js'
import { SubmissionVersionError } from '~/lib/forms/submission-revision.js'
import { reportPublicSubmitFailure } from '~/lib/forms/reportPublicSubmitFailure.js'
import { DOCUMENT_REVIEW_KEY } from '~/lib/forms/document-template'
import PublicEvidenceNotice from '~/components/evidence/PublicEvidenceNotice.vue'
import { buildEvidenceAnswerPayload, isPageFramed } from '~/lib/signing/evidence.js'
import { useStandaloneDisplay } from '~/composables/useStandaloneDisplay.js'
import { shouldStartFreshOnReturn } from '~/lib/forms/standalone-display.js'
import { formFontFamilyValue, formFontStylesheetUrl, formTextSizeAttr, formTextSizeStyle } from '~/lib/forms/form-typography.js'
import PaymentStatusPanel from './payments/PaymentStatusPanel.vue'
import PaymentResumeBanner from './payments/PaymentResumeBanner.vue'
import ResumeLinkNotice from './save-for-later/ResumeLinkNotice.vue'
import { RESUME_LINK_ATTRIBUTE, RESUME_PARAM, formHasSignature, saveForLaterMode } from '~/lib/forms/save-for-later.js'
import { useResumeLink } from '~/lib/forms/composables/useResumeLink.js'
import PaymentRedirectNotice from './payments/PaymentRedirectNotice.vue'
import PaymentPreviewNote from './payments/PaymentPreviewNote.vue'
import PaymentTestRibbon from './payments/PaymentTestRibbon.vue'
import { owedPaymentMinor } from '~/lib/forms/payments/payment-submit-label.js'
import { rememberedPayment } from '~/lib/forms/payments/respondent-payment.js'
import { getStorageArea } from '~/lib/browser/safe-storage'
import { takeKeptAnswers, typedAnswersFor } from '~/lib/forms/typed-before-load.js'
import { adoptTypedAnswers, answersBeforeAdopting } from '~/lib/forms/adopt-typed-answers.js'
import { sanitizeExternalUrl } from '~/lib/utils.js'
import { signatureStampMode } from '~/lib/forms/signature-stamp.js'
import { unreachedFieldIds } from '~/lib/forms/page-reachability.js'
import { isSubmissionPublicId } from '~/lib/forms/form-path-segment.js'

// Only an owner, or only a protected-evidence form, ever shows these. Loading
// them on demand keeps them, and the dashboard code under them, out of every
// respondent's first load.
const FormCleanings = defineAsyncComponent(() => import('../../pages/forms/show/FormCleanings.vue'))
const FirstSubmissionModal = defineAsyncComponent(() => import('~/components/open/forms/components/FirstSubmissionModal.vue'))
const loadEvidenceCopyPanel = () => import('~/components/evidence/EvidenceCopyPanel.vue')
const EvidenceCopyPanel = defineAsyncComponent(loadEvidenceCopyPanel)

const props = defineProps({
  form: { type: Object, required: true },
  mode: {
    type: String,
    default: FormMode.LIVE,
    validator: (value) => Object.values(FormMode).includes(value)
  },
  darkMode: {
    type: Boolean,
    default: false
  },
  // In-page demos must not scroll the surrounding workspace on navigation.
  scrollPage: { type: Boolean, default: true },
  showHiddenFields: { type: Boolean, default: undefined },
  // A personal fill link (pages/r/[token].vue): `{ token, params }`. The
  // params are the server-shaped opening values, in the share tab's URL
  // shape, so they seed the form exactly as a prefilled link would — without
  // ever having been in the address bar.
  fillLink: { type: Object, default: null },
  // The token of an emailed "continue later" link, read from the address's
  // fragment by the public page (pages/forms/[slug]/index.vue).
  resumeToken: { type: String, default: null },
})

const emit = defineEmits(['submitted', 'password-entered', 'restarted', 'evidence-form-changed', 'form-changed'])

const { t, locale } = useI18n()
const route = useRoute()
const router = useRouter()
const validationToast = useFormValidationToast()
watch(() => props.form?.id ?? props.form?.slug, validationToast.clear)

const workingFormStore = useWorkingFormStore()
const { data: user } = useAuth().user()
const passwordForm = useForm({ password: null })
// Removed unused hidePasswordDisabledMsg (was always false and unused)
// The response being edited, by its public id. The API answers only a UUID
// there (legacy Hashids are no longer accepted), so anything else, a repeated
// parameter included, opens the empty form without asking.
const submissionId = ref(isSubmissionPublicId(route.query.submission_id) ? route.query.submission_id : null)
// What the server said of the stored response: a signed one is not offered for editing.
const submissionEditable = ref(true)
// A repeated send found its response already stored, and kept it as it was.
const sendKept = ref(false)
const submittedData = ref(null)
const showFirstSubmissionModal = ref(false)
// Mounted the first time it opens, and kept, so it can still animate closed.
const firstSubmissionModalOpened = ref(false)
watch(showFirstSubmissionModal, (open) => {
  if (open) firstSubmissionModalOpened.value = true
})
// Formy PDF feature: signed URL minted server-side when
// `pdf_settings.show_on_thank_you` is enabled. Empty by default; the
// download button is hidden unless the server hands us a URL.
const submittedPdfUrl = ref(null)
const evidenceCopyToken = ref(null)
const capacityAcknowledged = ref(false)
const capacityError = ref('')
const signatureConsentError = ref('')
const retrySeconds = ref(0)
let retryTimer = null
const serviceStatus = ref(null)
const documentReadyHash = ref(null)
const requiresDocumentReview = computed(() => Boolean(props.form.document_template)
  && [FormMode.LIVE, FormMode.EDIT].includes(props.mode))
const documentReady = computed(() => !props.form.document_template || Boolean(documentReadyHash.value
  && documentReadyHash.value === props.form.document_template.revision_hash))
provide(DOCUMENT_REVIEW_KEY, {
  required: requiresDocumentReview,
  ready: documentReady,
  imagesOnly: computed(() => Boolean(props.form.document_template)),
})
provide('signatureConsentError', signatureConsentError)

// The thank-you copy the *server* picked for this answer, when the form has
// conditional endings. Held apart from `form.submitted_text` so the default
// stays the default: a respondent who matched no rule reads exactly what the
// author wrote once, and the branch never leaks into the editor's own copy.
const endingText = ref(null)

// A sent response that owes a payment, as the submit answered it: the payer
// is handed to Cardcom's page, and the ending waits for the verified payment.
const paymentHandoff = ref(null)
const paymentPaidView = ref(null)
let handoffSubmission = null
// What a preview would have charged: it never opens a payment page.
const previewPaymentMinor = ref(null)
// A payment this device left unfinished, picked up from the form's banner.
const resumingPayment = ref(null)
const resumedPaidView = ref(null)
const hasRememberedPayment = ref(false)

// A failed submit used to be announced by a toast and nothing else. The toast
// is fixed near the bottom of the viewport, which on a phone is behind the
// on-screen keyboard, and it takes itself away after a few seconds. So the
// respondent pressed send, saw the button come back to life, and pressed it
// again -- with no idea anything had gone wrong. This puts the words in the
// page instead, beside the button they just pressed, until the next attempt.
// Measured on a 360x740 phone: the toast landed on top of the submit button
// -- elementFromPoint at the button's centre returned the toast -- so the one
// control the respondent needed was unreachable for as long as the message was
// up. It also announced the sentence three times over (this region, plus the
// toast's own live span and list item). One calm message in the page wins.
const submissionError = ref(null)
const submissionErrorAction = computed(() => formManager?.canReviewAsNewResponse?.value
  ? t('forms.response_revision.review_new')
  : null)
const reportSubmissionFailure = (message) => {
  submissionError.value = message
  nextTick(() => {
    const el = document.querySelector('[data-submission-error]')
    if (!el) return
    const { top, bottom } = el.getBoundingClientRect()
    const offScreen = bottom < 0 || top > (window.innerHeight || 0)
    if (offScreen) el.scrollIntoView({ block: 'center', behavior: 'smooth' })
  })
}

const reviewResponseDraft = () => {
  if (!formManager?.canReviewAsNewResponse?.value) return
  const reviewedId = formManager.config.value.id
  const reviewedRevision = formManager.config.value.definition_revision
  useAlert().confirm(t('forms.response_revision.new_confirm'), () => {
    if (formManager.config.value.id !== reviewedId
      || formManager.config.value.definition_revision !== reviewedRevision) return
    try {
      formManager.reviewAsNewResponse()
      submissionError.value = null
    } catch {
      useAlert().error(t('forms.response_revision.conflict'))
    }
  })
}

// The fragment is never part of the query: in the browser `fullPath` carries
// it (a resume link's `#resume=…`), and read as part of the last parameter it
// would land in a prefilled answer.
const queryString = route.fullPath.split('#')[0].split('?')[1] || ''
const protectedEvidenceAvailable = computed(() => props.form?.evidence?.profile === 'protected' && props.form.evidence.availability === 'available')
const evidenceUnavailable = computed(() => props.form?.evidence?.profile === 'protected' && ['paused', 'unavailable'].includes(props.form.evidence.availability))
// Framing and the page URL are only known in the browser. Reading them in a
// computed would render one thing on the server and another on hydration.
const pageFramed = ref(false)
const topLevelUrl = ref(props.form?.share_url || '')
const evidenceOpenInNewTab = computed(() => protectedEvidenceAvailable.value && pageFramed.value)
const retryBlocked = computed(() => retrySeconds.value > 0)
const serviceStatusNotice = computed(() => serviceStatus.value?.notice?.message || t('evidence.paused.description'))
provide('evidenceRequiresDisclosureHash', protectedEvidenceAvailable)

function startRetryCountdown(seconds) {
  retrySeconds.value = Number(seconds) || 0
  if (retryTimer) clearInterval(retryTimer)
  if (retrySeconds.value <= 0) return
  retryTimer = setInterval(() => {
    retrySeconds.value = Math.max(0, retrySeconds.value - 1)
    if (retrySeconds.value === 0 && retryTimer) {
      clearInterval(retryTimer)
      retryTimer = null
    }
  }, 1000)
}

/**
 * What a closed form says to whoever just opened it.
 *
 * `closed_text` is only seeded with a sentence when the form is built in the
 * editor. A form created by the AI assistant, the API, an import or a seed
 * carries an empty string, and the alert then rendered a lock icon and nothing
 * else -- a respondent arrived at a heading, a wordless box and a footer, with
 * no way to tell whether the form was closed, broken, or still loading. The
 * sibling case (submission cap reached) has always had a sentence, because its
 * column carries a database default, so the two closed states did not behave
 * alike.
 *
 * Falling back here rather than at creation also covers the forms already
 * stored with an empty value, which is most of the ones that reach this.
 */
const closedMessage = computed(() => {
  const authored = props.form?.closed_text ?? ''
  const hasWords = authored
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .trim().length > 0

  return hasWords ? normalizeThemeableColors(authored) : t('forms.closed_default')
})

/**
 * A bulk fill invite, when the visitor arrived from "please fill this in".
 *
 * Held aside rather than read from the URL parameters that seed the form:
 * those fill fields only (`applyUrlParameters` drops any key that is not a
 * field id), and the token is not an answer. It identifies which seat in a batch
 * this response settles, so it rides alongside the signature evidence instead.
 */
const bulkInviteToken = ref(route.query.invite || null)

// Everything except the invite, for prefilling fields. A personal fill link
// brings its own values and ignores the address bar entirely.
const formQueryParams = () => {
  if (props.fillLink) {
    const params = new URLSearchParams()
    for (const pair of props.fillLink.params || []) {
      if (Array.isArray(pair) && pair.length === 2) params.append(String(pair[0]), String(pair[1]))
    }

    return params
  }

  const params = new URLSearchParams(queryString)
  params.delete('invite')
  params.delete(RESUME_PARAM)

  return params
}

// Check for auto_submit parameter during setup
const isAutoSubmit = ref(!props.form.document_template && import.meta.client && window.location.href.includes('auto_submit=true'))


// Create a reactive reference directly from the prop
const darkModeRef = toRef(props, 'darkMode')
// Create a reactive reference for the mode prop
const modeRef = toRef(props, 'mode')

// Provide theme context for components outside OpenForm (password input, TextBlock)
provide('formTheme', computed(() => props.form.theme || 'default'))
provide('formSize', computed(() => props.form.size || 'md'))  
provide('formBorderRadius', computed(() => props.form.border_radius || 'small'))
provide('formPresentationStyle', computed(() => props.form.document_template ? 'classic' : (props.form.presentation_style || 'classic')))
// "שמירה והמשך אחר כך" belongs to a respondent filling the form in on its
// public page, and to the owner's preview of it. An edit link, a personal
// fill link and a bulk invite already know whose response this is.
const respondentsOwnCopy = computed(() => (props.mode !== FormMode.LIVE || route.name === 'forms-slug')
  && !props.fillLink && !bulkInviteToken.value && !submissionId.value)
provide('formy:save-for-later', respondentsOwnCopy)

// The page behind the form (`settings.page_background`): painted wherever the
// form is shown as a respondent meets it, never inside a submission being
// edited or read. The renderers keep their card on it and set the footer on
// a surface of its own (see `formPageBackground` for when there is none).
const pageBackground = computed(() => (
  [FormMode.READ_ONLY, FormMode.EDIT].includes(props.mode) ? null : formPageBackground(props.form)
))
provide('formPageBackground', pageBackground)

// Secure electronic-signature ceremony recorder: collects the signer's
// intent-to-sign consent + a timeline of their journey, attached to the
// submission payload and persisted server-side (signed submissions only).
// Only *provided* for live public submissions, so SignatureInput shows the
// consent gate there and stays unchanged in editor preview / submission modals.
const signatureCeremony = useSignatureCeremony()
const reviewedDocumentPages = new Set()
function onDocumentReady(evidence) {
  const template = props.form.document_template
  if (!template || evidence?.revisionHash !== template.revision_hash || evidence?.sha256 !== template.sha256) return
  documentReadyHash.value = evidence.revisionHash
  const pageKey = `${evidence.revisionHash}:${evidence.page}`
  if (reviewedDocumentPages.has(pageKey)) return
  reviewedDocumentPages.add(pageKey)
  signatureCeremony.record('document_loaded', { document_template_hash: evidence.revisionHash, page: evidence.page })
}
watch(() => props.form.document_template?.revision_hash, () => {
  documentReadyHash.value = null
  signatureCeremony.clearConsent()
  if (props.form.document_template) isAutoSubmit.value = false
})
if (props.mode === FormMode.LIVE) {
  signatureCeremony.configure({
    slug: props.form.slug,
    requireIdentity: props.form.require_signer_identity_verification,
  })
  provide(SIGNATURE_CEREMONY_KEY, signatureCeremony)
}

// A signature signed over a company stamp needs both: a stamp placed with
// nothing signed over it, or a signature without the stamp the field asks for,
// is said at the field before anything is sent. Only a signature made now is
// held to it; one kept from an earlier response keeps its stamp.
function signatureStampProblems(fields) {
  if (props.mode !== FormMode.LIVE || !formManager) return []
  const answers = formManager.form.data()
  const unreached = unreachedFieldIds(props.form, answers)
  const problems = []
  for (const field of fields || []) {
    if (field?.type !== 'signature' || !field.id) continue
    const mode = signatureStampMode(field, props.form, props.mode)
    if (mode === 'off' || unreached.has(String(field.id))) continue
    if (formManager.structure?.value?.isFieldHidden?.(field)) continue
    const value = answers[field.id]
    const entry = signatureCeremony.getStamp?.(field.id) ?? null
    if (entry && !value) {
      problems.push({ id: field.id, message: t('forms.signatureStamp.errors.missingSignature') })
    } else if (mode === 'required' && !entry && typeof value === 'string' && value.startsWith('data:')) {
      problems.push({ id: field.id, message: t('forms.signatureStamp.errors.missingStampSigned') })
    }
  }
  return problems
}

const formManager = props.form
  ? useFormManager(props.form, props.mode, {
    darkMode: darkModeRef,
    mode: modeRef,
    showHiddenFields: toRef(props, 'showHiddenFields'),
    validationToast,
    flushAnswers: () => signatureCeremony.flushStamps?.(),
    pageCheck: signatureStampProblems,
  })
  : null
let sdkBridge = null

// Template refs can be assigned while async setup is suspended. Expose the
// manager before awaiting so parents receive its public API on first mount.
defineExpose({
  restart,
  formManager
})

if (formManager) {
  // Await initialization so SSR includes form structure and fields
  await formManager.initialize({
    submissionId: submissionId.value,
    urlParams: formQueryParams(),
  })

  if (useFeatureFlag('upstream_v2.sdk_bridge', false)) {
    sdkBridge = useSdkBridge({
      formConfig: computed(() => props.form),
      formData: computed(() => formManager.form.data()),
      formErrors: computed(() => formManager.form.errors?.all?.() || {}),
      formManager,
      darkMode: darkModeRef,
    })
  }
}

function isFormRevisionConflict(error) {
  return (error?.response?.status ?? error?.status ?? error?.statusCode) === 412
    && (error?.data?.code ?? error?.response?._data?.code) === 'form_revision_conflict'
}

// A form that saves partial responses syncs in the background, so an author's
// save meets that sync first, long before the respondent presses send: reload
// the form the same way, answers kept. Once per revision the server reports,
// so a stale reload cannot turn into a loop.
let reloadedForRevision = null
const reloadForRevision = (error) => {
  if (props.mode !== FormMode.LIVE || !isFormRevisionConflict(error)) return
  const revision = error?.data?.definition_revision ?? error?.response?._data?.definition_revision ?? null
  if (revision !== null && revision === reloadedForRevision) return
  reloadedForRevision = revision
  emit('form-changed')
}
watch(() => formManager?.partialSubmission?.lastError?.value, reloadForRevision)
// A "continue later" save the server refused for the same reason.
watch(() => formManager?.saveForLater?.lastError?.value, reloadForRevision)

// Watch for changes to the form prop and update formManager
watch(() => props.form, (newForm) => {
  // Only update if the form has changed and formManager is initialized
  if (formManager && newForm) {
    // Update form manager with the new config
    formManager.updateConfig(newForm, {
      submissionId: submissionId.value,
      urlParams: formQueryParams(),
    })
  }
})

// Keep the builder's structureService in sync whenever admin preview is on and the adapter changes
watch([
  () => formManager?.strategy?.value?.admin?.showAdminControls,
  () => formManager?.structure?.value
], ([showAdminControls, struct]) => {
  if (workingFormStore && showAdminControls && struct) {
    workingFormStore.setStructureService(struct)
  }
}, { immediate: true })

// If auto_submit is true, trigger submit after component is mounted
onMounted(() => {
  pageFramed.value = isPageFramed()
  topLevelUrl.value = window.location.href
  if (isLivePublicForm.value) {
    hasRememberedPayment.value = Boolean(rememberedPayment(getStorageArea('local'), props.form?.slug))
  }
  if (evidenceUnavailable.value) {
    import('~/api/evidence.js')
      .then(({ evidenceApi }) => evidenceApi.serviceStatus())
      .then((status) => { serviceStatus.value = status })
      .catch(() => {})
  }
  // The copy panel appears the moment a protected submission is accepted.
  // Fetch it now, while the respondent fills the form, not at that moment.
  if (props.form?.evidence?.profile === 'protected') {
    loadEvidenceCopyPanel().catch(() => {})
  }
  // Mark the start of the signer's journey for the signature audit trail.
  signatureCeremony.record('form_opened')
  registerBulkInviteOpen()
  if (isAutoSubmit.value && formManager) {
    // Using nextTick to ensure form is fully rendered and initialized
    nextTick(() => {
      triggerSubmit()
    })
  }
})

/**
 * Tell the batch this invite was opened.
 *
 * "18 sent, 11 opened, 4 answered" is the whole reason a batch is worth
 * tracking: it separates people who never saw it from people who saw it and
 * did nothing, and those call for completely different follow-ups. Nothing
 * else records the middle number, so without this call it is permanently zero.
 *
 * Deliberately fire-and-forget. It is telemetry for the sender; a recipient
 * who is offline, blocked by an extension, or holding a revoked link should
 * still get the form.
 */
const registerBulkInviteOpen = () => {
  if (!bulkInviteToken.value) return

  const token = bulkInviteToken.value
  import('~/api/contacts.js')
    .then(({ bulkInviteApi }) => bulkInviteApi.resolve(token))
    .catch(() => {})
}

const isPublicFormPage = computed(() => {
  return route.name === 'forms-slug'
})

const isLivePublicForm = computed(() => props.mode === FormMode.LIVE && isPublicFormPage.value)

// What the respondent typed before this page's code arrived: into the
// server-rendered fields while it loaded, or into an earlier copy of the page
// whose code failed to load (lib/forms/typed-before-load.js). Hydration writes
// the form's state over most of those fields, so they are read before it, and
// put into the state once it is done, which re-renders the fields with them
// without hydrating against a state the server never rendered. What was typed
// here is newer than anything kept from before, and a field typed into again
// while the rest of the page hydrated keeps that.
// Keeping the typing is a courtesy: a form manager without its config yet, or
// no Nuxt app around this form, must not stop the form from mounting.
if (formManager && import.meta.client) {
  const nuxtApp = tryUseNuxtApp()
  const formFields = () => formManager.config?.value?.properties
  let typedBeforeLoad = null
  let answersBefore = null
  onBeforeMount(() => {
    if (!isLivePublicForm.value) return
    const typedHere = nuxtApp?.isHydrating ? typedAnswersFor(formFields()) : {}
    typedBeforeLoad = { ...takeKeptAnswers(), ...typedHere }
    answersBefore = answersBeforeAdopting(formManager.form, typedBeforeLoad)
  })
  onMounted(() => {
    if (!typedBeforeLoad) return
    adoptTypedAnswers(formFields(), formManager.form, typedBeforeLoad, answersBefore)
    typedBeforeLoad = null
    answersBefore = null
  })
}

// The workspace pays into Cardcom's test terminal: whoever fills the form in
// is told no card is charged.
const showsPaymentTestRibbon = computed(() => isLivePublicForm.value
  && Boolean(props.form?.payment_state?.test_mode || paymentHandoff.value?.test_mode))

const showsPaymentResumeBanner = computed(() => isLivePublicForm.value
  && hasRememberedPayment.value
  && !resumingPayment.value
  && !paymentHandoff.value)

// The page opened from an emailed "continue later" link: the draft it names
// is opened once the page is ready (and its password, if any, entered), and
// the notice says what came of it. Registered after the typed-before-load
// adoption above, so anything typed while the page loaded is in the answers
// the draft is weighed against.
const resumeLink = formManager
  ? useResumeLink({
    token: () => props.resumeToken,
    form: () => props.form,
    enabled: () => isLivePublicForm.value && respondentsOwnCopy.value,
    formManager,
    onFormStale: () => emit('form-changed'),
  })
  : null
const resumeNotice = computed(() => resumeLink?.notice.value ?? null)

// Only the browser sees the link (it is in the fragment), so on a form that
// offers drafts the server renders the notice's loading state, held, and the
// first-paint script reveals it only when a link is there
// (resumeLinkMarkScript). Hydration keeps the same markup; once mounted the
// app owns the notice, in the same box, so the form never moves. Elsewhere a
// link can only say why it does not open: nothing is held, and its loading
// notice is one line.
const resumeLinkMayOpen = computed(() => isLivePublicForm.value && respondentsOwnCopy.value
  && saveForLaterMode(props.form, props.mode) === 'live')
const holdsResumeNotice = ref(Boolean(resumeLink)
  && (import.meta.server || tryUseNuxtApp()?.isHydrating === true))
const resumeNoticeHeld = computed(() => holdsResumeNotice.value && !resumeNotice.value
  && resumeLinkMayOpen.value && !props.form?.is_password_protected)
const resumeNoticeSignature = computed(() => formHasSignature(props.form))
// The renderer's ground around the notices is held with it, unless another
// notice stands there too.
provide('formy:resume-notice-held', computed(() => resumeNoticeHeld.value && !showsPaymentResumeBanner.value))
if (resumeLink) {
  onMounted(() => {
    resumeLink.open()
    holdsResumeNotice.value = false
    nextTick(() => document.documentElement.removeAttribute(RESUME_LINK_ATTRIBUTE))
  })
}

function paidRedirectUrl(view) {
  const ending = view?.ending
  return (ending?.redirect && sanitizeExternalUrl(ending.redirect_url)) || null
}

/**
 * The payment owed by the response just sent is verified: the response is
 * complete, and everything a response that owed nothing does on submit
 * happens now. A payment only found paid (`fresh` false: the page was
 * restored after paying elsewhere) was completed where it was paid.
 */
function onPaymentPaid({ view, fresh }) {
  paymentPaidView.value = view
  if (view?.ending?.submitted_text) endingText.value = view.ending.submitted_text
  if (view?.ending?.pdf_url) submittedPdfUrl.value = view.ending.pdf_url
  if (!fresh) return

  formManager?.completePaidSubmission(view?.ending ?? {})
  sdkBridge?.onSubmitSuccess({
    data: submittedData.value,
    submissionId: handoffSubmission?.submission_id,
    completionTime: handoffSubmission?.completion_time,
  })
  if (isFormOwner.value && !useIsIframe() && handoffSubmission?.is_first_submission) {
    showFirstSubmissionModal.value = true
  }
  emit('submitted', true)
}

function resumePayment({ token, view }) {
  resumedPaidView.value = null
  resumingPayment.value = { token, view }
}

// Paid in place (a framed form, in a tab of its own): the response was sent
// in an earlier visit, so only the conversion is counted here.
function onResumedPaymentPaid({ view, fresh }) {
  resumedPaidView.value = view
  if (fresh) emit('submitted', true)
}

function leaveResumedPayment() {
  resumingPayment.value = null
  resumedPaidView.value = null
  hasRememberedPayment.value = Boolean(rememberedPayment(getStorageArea('local'), props.form?.slug))
}

/**
 * The live form page opened from a home-screen icon (never an embed, a preview
 * or a browser tab). See lib/forms/standalone-display.js for the two rules
 * this enables: a new response is always offered after sending, and returning
 * to the app a while after sending opens a fresh form.
 */
const standaloneDisplay = useStandaloneDisplay()
const runsAsHomeScreenApp = computed(() => standaloneDisplay.value
  && props.mode === FormMode.LIVE
  && isPublicFormPage.value)

let hiddenAt = null
const onAppVisibilityChange = () => {
  if (document.visibilityState === 'hidden') {
    hiddenAt = Date.now()
    return
  }
  const awayForMs = hiddenAt === null ? 0 : Date.now() - hiddenAt
  hiddenAt = null
  if (!shouldStartFreshOnReturn({
    standalone: runsAsHomeScreenApp.value,
    submitted: Boolean(formManager?.state.isSubmitted),
    awayForMs,
  })) return
  restart().then(() => {
    window.scrollTo({ top: 0 })
  })
}
onMounted(() => document.addEventListener('visibilitychange', onAppVisibilityChange))
onBeforeUnmount(() => document.removeEventListener('visibilitychange', onAppVisibilityChange))

// First-party font proxy (server/routes/_font-proxy) — see pages/forms/[slug].
const getFontUrl = computed(() => formFontStylesheetUrl(props.form?.font_family))

const isFormOwner = computed(() => {
  const { isAuthenticated } = useIsAuthenticated()
  return isAuthenticated.value && props.form && props.form.creator_id === user.value.id
})

const isProcessing = computed(() => Boolean(formManager?.state.isProcessing || formManager?.state.isUploading))
// Only the owner's copy of a form carries `cleanings`, and only a form that
// lost a setting to its plan has any. The notice is rendered only then: it is
// a lazy part, and rendered for everyone it put four more files on every
// respondent's first load just to show nothing.
const hasFormCleanings = computed(() => Object.values(props.form?.cleanings ?? {})
  .some(items => Array.isArray(items) && items.some(Boolean)))
const showFormCleanings = computed(() => (formManager?.strategy.value.display.showFormCleanings ?? false)
  && hasFormCleanings.value)
// The thank-you invitation follows the same rule as the footer credit: never
// on a paid white-label form, never in an editor, template or demo preview.
const showsMadeWithInvite = computed(() => showsFormyBadge(props.form, {
  showBranding: formManager?.strategy?.value?.display?.showBranding ?? true,
}))
const showFontLink = computed(() => formManager?.strategy.value.display.showFontLink ?? false)
const formDirection = computed(() => resolveFormDirection(props.form))
provideFormDirection(formDirection)

const formStyle = computed(() => {
  const baseStyle = {
    '--font-family': formFontFamilyValue(props.form.font_family),
    ...formTextSizeStyle(props.form),
    'direction': formDirection.value,
    '--form-color': props.form.color,
    '--color-form': props.form.color
  }

  // Generate color palette variants
  if (props.form.color) {
    const colorPalette = tailwindcssPaletteGenerator(props.form.color).primary
    Object.entries(colorPalette).forEach(([shade, colorValue]) => {
      baseStyle[`--color-form-${shade}`] = colorValue
    })
  }

  return baseStyle
})

const textSizeAttr = computed(() => formTextSizeAttr(props.form))

const FormComponent = computed(() => {
  return !props.form?.document_template && props.form?.presentation_style === 'focused' ? OpenFormFocused : OpenForm
})

// Conditionally add font link to the page head (SSR-friendly)
useHead({
  link: computed(() =>
    (showFontLink.value && props.form?.font_family && getFontUrl.value) ? [
      {
        key: `form-font-${props.form.font_family}`,
        rel: 'stylesheet',
        href: getFontUrl.value,
        crossorigin: 'anonymous',
        referrerpolicy: 'no-referrer'
      }
    ] : []
  )
})

const handleScrollToError = () => {
  if (import.meta.server) return

  const headerOffset = 60 // Offset for fixed headers, adjust as needed

  nextTick(() => {
      // Take the respondent to the field itself, so a keyboard or screen-reader
      // user is put on the control that is wrong instead of being left at the
      // top of the document to hunt for red text.
      if (focusFirstInvalidField({ headerOffset })) {
        // Focus says what is wrong with the field it lands on; this says how
        // many others are waiting, so a long form does not hand the
        // respondent one problem at a time with no sense of what is left.
        announceRefusal(t)
        return
      }

      // Nothing claimed an invalid state — a captcha, a payment failure or a
      // whole-form refusal. Fall back to showing whatever message did render.
      const firstErrorElement = document.querySelector('.form-group [error], .form-group .has-error')
      if (firstErrorElement) {
        const elementPosition = firstErrorElement.getBoundingClientRect().top
        const offsetPosition = elementPosition + window.scrollY - headerOffset

        window.scrollTo({
            top: offsetPosition,
            behavior: 'smooth'
        })
      } 
  })
}

const triggerSubmit = () => {
  if (!formManager || isProcessing.value) return
  if (retryBlocked.value) {
    reportSubmissionFailure(t('evidence.retry_in', { seconds: retrySeconds.value }))
    return
  }
  if (evidenceUnavailable.value) {
    reportSubmissionFailure(serviceStatusNotice.value)
    return
  }
  if (evidenceOpenInNewTab.value) {
    reportSubmissionFailure(t('evidence.framed.description'))
    return
  }
  if (props.form?.evidence?.capacity_statement && !capacityAcknowledged.value) {
    capacityError.value = t('evidence.capacity_required')
    reportSubmissionFailure(t('evidence.capacity_required'))
    return
  }
  const signatureConsent = signatureCeremony.getConsentPayload()
  if (protectedEvidenceAvailable.value && (!signatureConsent?.accepted || !signatureConsent.disclosure_hash)) {
    signatureConsentError.value = signatureConsent?.accepted
      ? t('evidence.signature_consent_hash_required')
      : t('evidence.signature_consent_required')
    reportSubmissionFailure(signatureConsentError.value)
    return
  }
  if (requiresDocumentReview.value && !documentReady.value) {
    reportSubmissionFailure(t('document_template.review_required'))
    return
  }
  // Whatever was signed a moment ago becomes the answer before it is read.
  signatureCeremony.flushStamps?.()
  const stampProblems = signatureStampProblems(props.form?.properties)
  if (stampProblems.length) {
    const stampErrors = Object.fromEntries(stampProblems.map(({ id, message }) => [id, [message]]))
    for (const [id, messages] of Object.entries(stampErrors)) formManager.form.errors.set(id, messages)
    validationToast.show({ errors: stampErrors })
    // On a form of several pages, back to the page with the field.
    const pages = formManager.structure?.value?.fieldGroups?.value || []
    const page = pages.findIndex(group => group?.some(field => field?.id && stampErrors[field.id]))
    if (page !== -1 && page !== formManager.state.currentPage) formManager.state.currentPage = page
    handleScrollToError()
    return
  }

  // The previous failure is answered by this attempt, whatever comes of it.
  submissionError.value = null
  sendKept.value = false
  capacityError.value = ''
  signatureConsentError.value = ''
  validationToast.clear()
  sdkBridge?.onSubmitStart()

  // Close out the signing journey before the payload snapshot is taken.
  signatureCeremony.record('submission_confirmed')

  formManager.submit({
    submissionId: submissionId.value,
    signatureConsent,
    signatureAuditTrail: signatureCeremony.getAuditEvents(),
    signatureIdentity: signatureCeremony.getIdentityPayload(),
    // Only signatures that are sent: a field hidden or left unsigned keeps
    // its stamp out of the response.
    signatureStamps: signatureCeremony.getStampPayload?.((fieldId) => {
      const field = (props.form?.properties || []).find(property => property?.id === fieldId)
      const signed = formManager.form[fieldId]
      return !!field && typeof signed === 'string' && signed.startsWith('data:')
        && !formManager.structure?.value?.isFieldHidden?.(field)
    }),
    documentTemplateHash: documentReadyHash.value,
    bulkInviteToken: bulkInviteToken.value,
    fillLinkToken: props.fillLink?.token || null,
    evidence: buildEvidenceAnswerPayload(props.form?.evidence, {
      capacityAcknowledged: capacityAcknowledged.value,
      framed: isPageFramed(),
    }),
  }).then(result => {
      if (result) {
        submissionError.value = null
        // What the server stored: no answers the respondent's own path hid
        // or skipped.
        submittedData.value = formManager.submittedAnswers()
        
        if (result?.submission_id) {
          submissionId.value = result.submission_id
        }
        submissionEditable.value = result?.submission_editable !== false
        sendKept.value = result?.send_kept === true
        evidenceCopyToken.value = result?.evidence?.copy_token || null

        submittedPdfUrl.value = result?.pdf_url || null
        endingText.value = result?.submitted_text || null

        // Owes a payment: on to Cardcom's page. Completing the response
        // (the embedder's "submitted", the conversion, the first-response
        // modal) waits for the payment to be verified (`onPaymentPaid`).
        if (result?.payment?.required === true) {
          handoffSubmission = result
          paymentPaidView.value = null
          paymentHandoff.value = { ...result.payment }
          if (import.meta.client && props.scrollPage) {
            window.scrollTo({ top: 0, behavior: 'smooth' })
          }
          return
        }

        previewPaymentMinor.value = formManager.strategy?.value?.validation?.performActualSubmission === false
          ? owedPaymentMinor(formManager.config.value, formManager.form.data())
          : null

        sdkBridge?.onSubmitSuccess({
          data: submittedData.value,
          submissionId: result?.submission_id,
          completionTime: result?.completion_time,
        })

        if (isFormOwner.value && !useIsIframe() && result?.is_first_submission) {
          showFirstSubmissionModal.value = true
        }
        
        emit('submitted', true)

        // Ensure the submitted view starts at the top (parity with page change scroll)
        if (import.meta.client && props.scrollPage) {
          window.scrollTo({ top: 0, behavior: 'smooth' })
        }
      } else {
        console.warn('Form submission failed via composable, but no error thrown?')
        reportPublicSubmitFailure(null, { formId: props.form?.id })
        reportSubmissionFailure(t('forms.submission_error'))
      }
    })
    .catch(error => {
      console.error(error)
      reportPublicSubmitFailure(error, { formId: props.form?.id })
      sdkBridge?.onSubmitError(error.data?.errors || error.data || { general: error.message })
      if (error.code === 'document_template_changed') {
        reportSubmissionFailure(t('document_template.stale_submission'))
        return
      }
      // The author saved a change while this person was filling the form in.
      // Sending again with the old revision was refused every time, so the
      // page reloads the form and their answers are carried over.
      if (props.mode === FormMode.LIVE && isFormRevisionConflict(error)) {
        reportSubmissionFailure(t('forms.response_revision.form_updated'))
        emit('form-changed')
        handleScrollToError()
        return
      }
      if (error instanceof SubmissionVersionError) {
        const pending = formManager?.pendingSubmission
        const issue = (pending?.responseIssue ?? pending?.versionIssue)?.value
        if (issue) {
          reportSubmissionFailure(t(`forms.response_revision.${issue === 'unconfirmed' && pending?.retriesBySendKey?.value ? 'unconfirmed_retry' : issue}`))
          handleScrollToError()
          return
        }
      }
      // A re-seal's load balancer answers while Formy is being updated. The
      // send never reached Formy, and the draft is kept; the respondent sends
      // again once the wait the maintenance asked for is over.
      const maintenance = plannedMaintenance(error)
      if (maintenance) {
        startRetryCountdown(maintenance.retryAfter)
        reportSubmissionFailure(t('forms.maintenance.submit_paused'))
        handleScrollToError()
        return
      }
      if (error.response?.status === 409 && error.data?.code === 'evidence_form_changed') {
        reportSubmissionFailure(readableServerMessage(error, { locale: locale.value }) ?? t('evidence.errors.form_changed'))
        emit('evidence-form-changed')
        return
      }
      if (error.response?.status === 422 && error.data?.code === 'protected_entry_point_inactive') {
        reportSubmissionFailure(readableServerMessage(error, { locale: locale.value }) ?? t('evidence.errors.entry_inactive'))
        return
      }
      const capacityValidation = error.data?.errors?.['evidence.capacity_acknowledged']?.[0]
      if (capacityValidation) {
        capacityError.value = capacityValidation
        reportSubmissionFailure(capacityValidation)
        return
      }
      const consentValidation = Object.entries(error.data?.errors || {})
        .find(([key]) => key.startsWith('signature_consent.'))?.[1]?.[0]
      if (consentValidation) {
        signatureCeremony.clearConsent()
        signatureConsentError.value = `${consentValidation} ${t('evidence.signature_consent_accept_again')}`
        reportSubmissionFailure(signatureConsentError.value)
        return
      }
      if (error.response?.status === 503 && error.data?.code === 'evidence_unavailable') {
        startRetryCountdown(error.data.retry_after)
        reportSubmissionFailure(readableServerMessage(error, { locale: locale.value }) ?? t('evidence.errors.unavailable'))
        return
      }
      // Public-submission plan-limit (e.g. owner exceeded monthly_submissions
      // quota for the workspace). The submitter is NOT the owner, so we must
      // NEVER open the owner's upgrade modal here. Surface the polished,
      // neutral "form unavailable" copy via formatPublicLimitMessage().
      if (isPlanLimitError(error)) {
        reportSubmissionFailure(formatPublicLimitMessage(extractPlanLimitPayload(error)))
        handleScrollToError()
        isAutoSubmit.value = false
        return
      }
      if (error.response && error.response.status === 422 && error.data) {
        validationToast.show(error.data)
      } else if (isConnectionFailure(error)) {
        // No response at all. "We couldn't submit the form, try again in a
        // moment" reads like our problem and invites the same failing tap;
        // naming the connection tells them what to fix. A send that may have
        // landed is repeated under its send key, so sending again is safe.
        reportSubmissionFailure(t(formManager?.pendingSubmission?.retriesBySendKey?.value
          ? 'forms.send_connection_error'
          : 'forms.connection_error'))
      } else if (error.message) {
        // `|| error.data.message` relayed whatever the server said, and when the
        // server is Laravel answering an unhandled exception, what it said is
        // "Server Error". A respondent halfway through someone's form is the
        // reader least equipped to act on two English words — they do not
        // administer anything, and on the Hebrew forms this product exists for
        // they may not read the language at all. The API's deliberate refusals
        // ("הטופס נסגר", a plan message) are Hebrew and still come through.
        reportSubmissionFailure(readableServerMessage(error, { locale: locale.value }) ?? t('forms.submission_error'))
      }
      handleScrollToError()
    }).finally(() => {
      isAutoSubmit.value = false
    })
}

async function restart() {
  if (!formManager) return
  validationToast.clear()
  submittedData.value = null
  submissionId.value = null
  submissionEditable.value = true
  sendKept.value = false
  endingText.value = null
  const queryString = route.fullPath.split('?')[1]?.split('#')[0] || ''
  const urlParams = new URLSearchParams(queryString)

  // A new response starts from the link as it was opened: a personal
  // prefilled link (the technician's own name, the site) keeps its values, as
  // it does on first load. Only what belonged to the previous response goes —
  // the submission being edited, which also leaves the address bar.
  urlParams.delete('invite')
  if (urlParams.has('submission_id')) {
    urlParams.delete('submission_id')
    const newQueryString = urlParams.toString()
    await router.replace(newQueryString ? `${route.path}?${newQueryString}` : route.path)
  }

  await formManager.restart({
    urlParams,
    submissionId: null,
  })
  signatureCeremony.resetStamps?.()

  submittedPdfUrl.value = null
  paymentHandoff.value = null
  paymentPaidView.value = null
  handoffSubmission = null
  previewPaymentMinor.value = null
  sdkBridge?.onReset()
  emit('restarted', true)
}

const editSubmission = () => {
  const editUrl = props.form.share_url + '?submission_id=' + submissionId.value
  window.parent.location.href = editUrl
}

const addPasswordError = (msg) => {
  passwordForm.errors.set('password', msg)
}

// Inject password error from parent
const passwordError = inject('passwordError', ref(null))

// Watch for password error from parent and display it
watch(passwordError, (errorMsg) => {
  if (errorMsg) {
    addPasswordError(errorMsg)
  }
}, { immediate: true })

onBeforeUnmount(() => {
  if (retryTimer) clearInterval(retryTimer)
})

const passwordEntered = () => {
  if (passwordForm.password) {
    emit('password-entered', passwordForm.password)
  } else {
    addPasswordError(t('forms.password_required'))
  }
}

</script>

<style lang="scss">
.open-complete-form {
  * {
    font-family: var(--font-family, Rubik, Heebo, Inter, sans-serif) !important;
  }

}

/*
  The owner's text size (lib/forms/form-typography.js). Every `text-*` utility
  resolves through these tokens, so scaling them here scales every piece of
  text inside the form and nothing outside it. The base values mirror
  css/tokens.css; test/unit/form-typography.test.ts holds the two together.
  Only present when the owner picked a size other than the default.
*/
.open-complete-form[data-text-size] {
  --text-xs: calc(0.75rem * var(--form-text-scale));
  --text-sm: calc(0.8125rem * var(--form-text-scale));
  --text-base: calc(0.9375rem * var(--form-text-scale));
  --text-md: calc(1.0625rem * var(--form-text-scale));
  --text-lg: calc(1.25rem * var(--form-text-scale));
  --text-xl: calc(1.5rem * var(--form-text-scale));
  --text-2xl: calc(1.875rem * var(--form-text-scale));
  --text-3xl: calc(2.25rem * var(--form-text-scale));
  --text-4xl: calc(3rem * var(--form-text-scale));
}

/*
  css/app.css lifts fields to 16px on touch screens so iOS does not zoom into
  them. Re-pointing the tokens above would otherwise lose to that rule on the
  field itself, so the floor is restated here as a floor under the scaled size.
*/
@media (pointer: coarse) {
  .open-complete-form[data-text-size] :is(
    input:not([type='checkbox']):not([type='radio']):not([type='range']),
    textarea,
    select,
    [contenteditable]:not([contenteditable='false'])
  ) {
    --text-xs: max(1rem, calc(0.75rem * var(--form-text-scale)));
    --text-sm: max(1rem, calc(0.8125rem * var(--form-text-scale)));
    --text-base: max(1rem, calc(0.9375rem * var(--form-text-scale)));
  }
}
</style>
