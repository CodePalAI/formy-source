<template>
  <div class="min-h-screen bg-neutral-50 flex flex-col">
    <div class="mx-auto w-full max-w-2xl px-4 py-8 grow flex flex-col">
      <p
        v-if="pending"
        class="text-center mt-10"
        role="status"
        aria-live="polite"
      >
        <Loader class="h-6 w-6 text-brand-600 mx-auto" />
        <span class="sr-only">{{ $t('signing.loading') }}</span>
      </p>

      <div v-else-if="loadError" class="mt-10 space-y-4" role="alert">
        <p class="text-neutral-700">{{ $t('signing.load_error') }}</p>
        <UButton class="min-h-11" @click="load">{{ $t('common.retry') }}</UButton>
      </div>

      <!--
        Focused and announced on arrival. A screen-reader user who has just
        submitted otherwise hears nothing at all and has no way to know
        whether their signature was recorded.
      -->
      <template v-else-if="!isActionable">
        <SigningNotice
          ref="noticeRef"
          :state="state"
          :participant="participant"
          tabindex="-1"
          role="status"
          aria-live="polite"
          class="outline-none"
        />

        <!--
          Whenever the server was willing to send the document, show it. A
          copy recipient whose entire step is "here is the document" would
          otherwise be sent a link that displays nothing at all, and someone
          who signed is entitled to re-read what they put their name to.
        -->
        <section
          v-if="hasDocument"
          class="mt-5 rounded-xl border border-neutral-200 bg-white p-5 shadow-sm"
          :aria-label="$t('signing.document_heading')"
        >
          <h2 class="text-sm font-semibold text-neutral-900 mb-3 [overflow-wrap:anywhere]">
            {{ document?.form_title || $t('signing.document_heading') }}
          </h2>
          <DocumentTemplatePreview
            v-if="document?.document_template"
            :template="document.document_template"
            :fields="document.fields"
            :answers="document.answers"
            class="mb-5"
          />
          <SigningDocumentFields
            :fields="document?.fields"
            :answers="document?.answers"
          />
        </section>
      </template>

      <template v-else>
        <header class="mb-6">
          <h1 class="text-2xl font-semibold text-neutral-900 [overflow-wrap:anywhere]">
            {{ document?.form_title }}
          </h1>
          <p class="mt-2 text-sm text-neutral-600">
            {{ introText }}
          </p>
        </header>

        <section
          class="rounded-xl border border-neutral-200 bg-white p-5 mb-6 shadow-sm"
          :aria-label="$t('signing.document_heading')"
        >
          <h2 class="text-sm font-semibold text-neutral-900 mb-3">
            {{ $t('signing.document_heading') }}
          </h2>
          <DocumentTemplatePreview
            v-if="document?.document_template"
            :template="document.document_template"
            :fields="document.fields"
            :answers="document.answers"
            class="mb-5"
            @ready="onDocumentReady"
            @loading="documentReadyHash = null"
            @error="documentReadyHash = null"
          />
          <SigningDocumentFields
            :fields="document?.fields"
            :answers="document?.answers"
          />
        </section>

        <!--
          Several signers of this document receive their links in one mailbox,
          so the link alone says nothing about which of them opened it. Each
          states who they are before deciding. The statement is recorded with
          the evidence; it is the signer's word, not a check of who they are,
          and a name that differs from the expected one does not block.
        -->
        <section
          v-if="needsStatement"
          ref="statementSection"
          class="rounded-xl border border-sky-200 bg-sky-50/60 p-5 mb-6 shadow-sm"
          aria-labelledby="signing-statement-heading"
          data-testid="signing-identity-statement"
        >
          <h2
            id="signing-statement-heading"
            class="text-sm font-semibold text-neutral-900 mb-1"
          >
            {{ $t('signing.statement.heading') }}
          </h2>
          <p class="text-sm text-neutral-600 mb-3">
            {{ $t('signing.statement.intro') }}
          </p>
          <p
            v-if="participant?.name"
            class="text-sm text-neutral-800 mb-3 [overflow-wrap:anywhere]"
            data-testid="signing-statement-expected"
          >
            {{ $t('signing.statement.expected') }}
            <bdi class="font-medium">{{ participant.name }}</bdi>
          </p>
          <UFormField
            :label="$t('signing.statement.name_label')"
            name="statement_name"
          >
            <UInput
              v-model="statementName"
              :dir="fieldDir(statementName)"
              autocomplete="name"
              maxlength="191"
              class="w-full"
              :ui="{ base: 'min-h-11 text-lg' }"
              :disabled="submitting"
              data-testid="signing-statement-name"
            />
          </UFormField>
          <UCheckbox
            v-model="statementDeclared"
            class="mt-3 min-h-11 items-center"
            :label="$t('signing.statement.declare')"
            :disabled="submitting"
            data-testid="signing-statement-declared"
          />
        </section>

        <!--
          The step-up, when the owner asked for one. Shown before the pad
          rather than after it, so nobody draws a signature and only then
          discovers they cannot use it.
        -->
        <section
          v-if="needsVerification"
          class="rounded-xl border border-amber-200 bg-amber-50/60 p-5 mb-6 shadow-sm"
        >
          <h2 class="text-sm font-semibold text-neutral-900 mb-1">
            {{ $t('signing.verify.heading') }}
          </h2>

          <template v-if="!identityVerified">
            <p class="text-sm text-neutral-600 mb-3 [overflow-wrap:anywhere]">
              {{ codeSentTo ? $t(codeSentMessageKey, codeSentParams) : $t(codeByPhone ? 'signing.verify.intro_phone' : 'signing.verify.intro') }}
            </p>
            <!--
              Said out loud rather than left to the certificate: everyone who
              shares the mailbox can read this code, so it shows the mailbox
              was reached, not which of them is signing.
            -->
            <p
              v-if="sharedMailboxCode"
              class="text-sm text-neutral-700 mb-3 flex items-start gap-1.5"
              data-testid="signing-verify-shared-mailbox"
            >
              <UIcon
                name="i-heroicons-information-circle"
                class="h-4 w-4 mt-0.5 shrink-0"
                aria-hidden="true"
              />
              <span>{{ $t('signing.verify.shared_mailbox_note') }}</span>
            </p>

            <!--
              The field is always here, never revealed only after a successful
              send. Someone who already has a code in their inbox — from a
              previous visit, or after a reload — would otherwise have nowhere
              to type it, and asking for another one runs into the sending
              cooldown. That is a dead end with no way out of it.
            -->
            <div class="flex flex-wrap items-end gap-3">
              <UFormField :label="$t('signing.verify.code_label')">
                <UInput
                  v-model="verificationCode"
                  dir="ltr"
                  inputmode="numeric"
                  autocomplete="one-time-code"
                  class="w-40"
                  :ui="{ base: 'min-h-11 text-lg' }"
                  :disabled="verifying || submitting"
                  @keyup.enter="confirmCode"
                />
              </UFormField>
              <UButton
                color="primary"
                size="lg"
                class="min-h-11"
                :loading="verifying && verifyingAction === 'confirm'"
                :disabled="verifying || submitting || !verificationCode.trim()"
                @click="confirmCode"
              >
                {{ $t('signing.verify.confirm') }}
              </UButton>
              <UButton
                color="neutral"
                variant="ghost"
                size="lg"
                class="min-h-11"
                :disabled="verifying || submitting"
                :loading="verifying && verifyingAction === 'request'"
                @click="requestCode"
              >
                {{ codeSentTo ? $t('signing.verify.resend') : $t('signing.verify.send') }}
              </UButton>
            </div>

            <p
              v-if="verificationError"
              class="mt-2 text-sm text-red-600"
              role="alert"
            >
              {{ verificationError }}
            </p>
          </template>

          <p
            v-else
            class="text-sm text-green-700 flex items-center gap-1.5"
          >
            <UIcon
              name="i-heroicons-check-circle"
              class="h-4 w-4"
            />
            {{ participant?.shared_email ? $t('signing.verify.done_code') : $t('signing.verify.done') }}
          </p>
        </section>

        <section
          v-if="needsSignature && documentReady"
          class="rounded-xl border border-neutral-200 bg-white p-5 mb-6 shadow-sm"
        >
          <h2 class="text-sm font-semibold text-neutral-900 mb-1">
            {{ $t('signing.signature_heading') }}
          </h2>
          <p class="text-sm text-neutral-600 mb-3">
            {{ stamping ? $t(`signing.stamp_hint_${stampMode}`) : $t('signing.signature_hint') }}
          </p>

          <!--
            A step that asks for the company stamp: the stamp goes on the
            paper first, and the signature is drawn over it.
          -->
          <template v-if="stamping">
            <SignatureStampComposer
              ref="stampComposer"
              :mode="stampMode"
              :model-value="stampValue"
              :restore="stampRestore"
              :disabled="submitting"
              :label="$t('signing.signature_heading')"
              :invalid="!!stampProblem"
              :aria-invalid="stampProblem ? 'true' : undefined"
              :aria-describedby="stampProblem ? stampProblemId : undefined"
              :composite-width="800"
              :allow-signature-upload="false"
              @change="onStampChange"
              @state="stampRestore = $event"
            />
            <p
              v-if="stampProblem"
              :id="stampProblemId"
              class="mt-2 text-sm text-red-600"
            >
              {{ stampProblem }}
            </p>
          </template>

          <template v-else>
            <div
              class="signing-pad rounded-md border border-dashed border-neutral-300 bg-neutral-50"
              role="img"
              :aria-label="$t('signing.signature_canvas_label')"
            >
              <VueSignaturePad
                ref="signaturePad"
                width="100%"
                height="180px"
                :options="{ penColor: '#111827' }"
              />
            </div>

            <div class="mt-3">
              <UButton
                color="neutral"
                variant="outline"
                size="lg"
                class="min-h-11"
                :disabled="submitting"
                @click="clearSignature"
              >
                {{ $t('signing.clear') }}
              </UButton>
            </div>
          </template>

          <!--
            Intent to sign, captured for this signer personally and versioned,
            because it is what separates a signature from a picture of one.
            Reusing the respondent's acceptance would mean nobody in the chain
            but the first person ever actually agreed to anything.
          -->
          <div class="mt-4 rounded-md bg-neutral-50 p-3">
            <p
              v-for="(paragraph, index) in consentDisclosure.paragraphs"
              :key="index"
              class="text-sm leading-6 text-neutral-600"
              :class="{ 'mt-2': index > 0 }"
            >
              {{ paragraph }}
            </p>
            <UCheckbox
              v-model="consentAccepted"
              class="mt-2"
              :disabled="submitting"
              :label="$t('forms.signatureInput.consentLabel')"
            />
          </div>

          <!--
            A canvas cannot be operated with a keyboard or a screen reader, so
            without an alternative the feature is unusable for a whole class of
            signers — and a signing page is a legal instrument, not a nicety.
          -->
          <div class="mt-4 pt-4 border-t border-neutral-200">
            <UFormField
              :label="$t('signing.typed_name_label')"
              :help="$t('signing.typed_name_help')"
            >
              <UInput
                v-model="typedName"
                :placeholder="participant?.name || ''"
                :dir="fieldDir(typedName)"
                autocomplete="name"
                class="w-full"
                :ui="{ base: 'min-h-11 text-lg' }"
                :disabled="submitting"
              />
            </UFormField>
          </div>
        </section>

        <section class="rounded-xl border border-neutral-200 bg-white p-5 mb-6 shadow-sm">
          <UFormField :label="$t('signing.comment_label')">
            <UTextarea
              v-model="comment"
              :rows="3"
              :placeholder="$t('signing.comment_placeholder')"
              :dir="fieldDir(comment)"
              class="w-full"
              :ui="{ base: 'text-lg' }"
              :disabled="submitting"
            />
          </UFormField>
        </section>

        <p
          v-if="errorMessage"
          class="mb-4 text-sm text-red-600"
          role="alert"
        >
          {{ errorMessage }}
        </p>

        <div class="signing-actions flex flex-col sm:flex-row gap-3 pb-[env(safe-area-inset-bottom)]">
          <UButton
            color="primary"
            size="lg"
            block
            :loading="submitting"
            class="min-h-11 sm:flex-1"
            :disabled="verifying || submitting || !documentReady"
            @click="decide('approved')"
          >
            {{ needsSignature ? $t('signing.cta_sign') : $t('signing.cta_approve') }}
          </UButton>
          <UButton
            v-if="canRequestChanges"
            color="neutral"
            variant="outline"
            size="lg"
            block
            :disabled="verifying || submitting"
            class="min-h-11 sm:w-auto"
            @click="decide('changes_requested')"
          >
            {{ $t('signing.cta_changes') }}
          </UButton>
          <UButton
            color="error"
            variant="ghost"
            size="lg"
            block
            :disabled="verifying || submitting"
            class="min-h-11 sm:w-auto"
            @click="confirmDecline"
          >
            {{ $t('signing.cta_decline') }}
          </UButton>
        </div>
      </template>
    </div>
  </div>
</template>

<script setup>
import { VueSignaturePad } from 'vue-signature-pad'
import Loader from '~/components/global/Loader.vue'
import SigningNotice from '~/components/signing/SigningNotice.vue'
import SigningDocumentFields from '~/components/signing/SigningDocumentFields.vue'
import { buildDocumentEntries } from '~/lib/signing/documentEntries.js'
import { signingApi } from '~/api/signing'
import { isParticipantToken } from '~/lib/signing/participant-token.js'
import { useJourneyPageContext } from '~/composables/useJourneyPageContext'
import { createSignatureDisclosure, sha256Hex } from '~/lib/forms/composables/useSignatureCeremony'
import { readableServerMessage } from '~/lib/server-message.js'
import { fieldDir } from '~/lib/bidi.js'
import DocumentTemplatePreview from '~/components/open/forms/document/DocumentTemplatePreview.vue'
import SignatureStampComposer from '~/components/forms/heavy/signature-stamp/SignatureStampComposer.vue'
import { fitDataUrl } from '~/lib/stamps/stampComposite.js'

definePageMeta({ layout: 'empty' })

useOpnSeoMeta({
  title: 'Formy',
  robots: 'noindex, nofollow',
})

const { t, locale, setLocale } = useI18n()
const token = useRoute().params.token
// The router hands over a decoded token, so "x%2F..%2Fy" arrives as "x/../y".
// A token the API could not have minted is the invalid link the API would
// answer 404 for, so the page says so without asking it anything.
const tokenWellFormed = isParticipantToken(token)
if (!tokenWellFormed && import.meta.server) {
  setResponseStatus(useRequestEvent(), 404, 'Not Found')
}
const previousLocale = locale.value

const pending = ref(true)
const loadError = ref(false)
let disposed = false
const submitting = ref(false)
const state = ref('invalid')
const participant = ref(null)
const document = ref(null)
const consentDisclosure = computed(() => createSignatureDisclosure(t, { documentBacked: !!document.value?.document_template }))
const documentReadyHash = ref(null)
const documentReady = computed(() => !document.value?.document_template || Boolean(documentReadyHash.value
  && documentReadyHash.value === document.value.document_template.revision_hash))
function onDocumentReady(evidence) {
  const template = document.value?.document_template
  if (template && evidence?.revisionHash === template.revision_hash && evidence?.sha256 === template.sha256) {
    documentReadyHash.value = evidence.revisionHash
  }
}
const journeyContext = ref(null)
if (import.meta.client) {
  useJourneyPageContext(journeyContext)
}
const comment = ref('')
const typedName = ref('')
const consentAccepted = ref(false)
const verificationCode = ref('')
const verificationError = ref('')
const verifying = ref(false)
const verifyingAction = ref(null)
const codeSentTo = ref(null)
const codeSentChannel = ref(null)
const sharedMailboxCode = ref(false)
const identityVerified = ref(false)
const statementName = ref('')
const statementDeclared = ref(false)
const statementSection = ref(null)
const errorMessage = ref('')
const signaturePad = ref(null)
const noticeRef = ref(null)

const isActionable = computed(() => state.value === 'actionable')
const needsSignature = computed(() => participant.value?.action === 'sign')
const canRequestChanges = computed(() => participant.value?.can_request_changes !== false)
const needsVerification = computed(() => participant.value?.requires_identity_verification === true)
const needsStatement = computed(() => participant.value?.identity_statement_required === true)
const codeByPhone = computed(() => participant.value?.code_by_phone === true)

// A step that asks this signer for the company stamp under their signature.
const stampMode = computed(() => (['optional', 'required'].includes(participant.value?.stamp) ? participant.value.stamp : 'off'))
const stamping = computed(() => needsSignature.value && stampMode.value !== 'off')
const stampComposer = ref(null)
const stampValue = ref(null)
const stampEntry = shallowRef(null)
const stampRestore = shallowRef(null)
const stampProblem = ref('')
const stampProblemId = 'signing-stamp-problem'
// The signing page accepts a signature up to this long; the server draws the
// kept copy again from the layers either way.
const SIGNATURE_MAX_CHARS = 500000

function onStampChange({ value, entry }) {
  stampValue.value = value || null
  stampEntry.value = entry || null
  stampProblem.value = ''
}

// Which "we sent it to…" line to show, and what to interpolate into it. A
// phone hint is the last two digits, so the copy has to read "ending 78"
// rather than reusing the email sentence with a number in it.
const codeSentMessageKey = computed(() => {
  if (codeSentChannel.value === 'sms') return 'signing.verify.sent_sms'
  if (codeSentChannel.value === 'whatsapp') return 'signing.verify.sent_whatsapp'
  return 'signing.verify.sent'
})

const codeSentParams = computed(() => (
  codeSentChannel.value === 'email' || !codeSentChannel.value
    ? { email: codeSentTo.value }
    : { phone: codeSentTo.value }
))

// The same builder the panel renders with, so the page can never decide it
// has a document to show and then draw an empty bordered box.
const documentEntries = computed(() =>
  buildDocumentEntries(document.value?.fields, document.value?.answers, { t, locale: locale.value }),
)

const hasDocument = computed(() => Boolean(document.value?.document_template) || documentEntries.value.length > 0)

const introText = computed(() => {
  const sender = document.value?.sender_name

  // Asking for a signature and asking for an approval are different requests,
  // and the page must not tell a signer their approval is wanted when their
  // signature is what will be recorded.
  const suffix = needsSignature.value ? '_sign' : '_approve'

  return sender
    ? t(`signing.intro_from${suffix}`, { sender })
    : t(`signing.intro_generic${suffix}`)
})

const SUPPORTED_LOCALES = ['he', 'en']

/**
 * Show the page in the language this participant was written to.
 *
 * The invitation already goes out in `participant.locale`, so without this a
 * manager who was set to English gets an English email and then lands on a
 * Hebrew page — and the page is the part they have to act on. Switching the
 * locale also flips the document direction, because `useAppDirection` derives
 * `dir` from it.
 */
const applyParticipantLocale = (participantPayload) => {
  const preferred = participantPayload?.locale

  if (SUPPORTED_LOCALES.includes(preferred) && locale.value !== preferred) {
    setLocale(preferred)
  }
}

const load = () => {
  if (disposed) return
  if (!tokenWellFormed) {
    state.value = 'invalid'
    pending.value = false
    return
  }
  pending.value = true
  loadError.value = false
  document.value = null
  journeyContext.value = null

  signingApi.show(token)
    .then((response) => {
      if (disposed) return
      if (typeof response?.state !== 'string') throw new Error('Missing signing state')
      journeyContext.value = response.journey_context || null
      state.value = response.state
      participant.value = response.participant
      document.value = response.document
      applyParticipantLocale(response.participant)
      // Carried back from the server, so somebody who verified and then
      // reloaded is not blocked by our own client against an action the
      // server would already allow.
      identityVerified.value = response.participant?.identity_verified === true
    })
    .catch((error) => {
      if (disposed) return
      // A refused link still tells us why, and the reason is the entire
      // message: "expired" and "someone already declined this" call for very
      // different responses from the person holding it.
      state.value = error?.data?.state || 'invalid'
      loadError.value = !error?.data?.state && error?.response?.status !== 404
      participant.value = error?.data?.participant || null
      applyParticipantLocale(error?.data?.participant)
    })
    .finally(() => {
      if (!disposed) pending.value = false
    })
}

// The signer's language belongs to their link, not to the browser that opened
// it. An owner who clicks through from their own dashboard must not be left
// with the whole app switched to a manager's language.
onBeforeRouteLeave(() => {
  if (locale.value !== previousLocale) setLocale(previousLocale)
})

const applyAccessError = (error) => {
  if (!error?.data?.state) return
  state.value = error.data.state
  participant.value = error.data.participant || null
  identityVerified.value = error.data.participant?.identity_verified === true
  if (state.value !== 'actionable') document.value = null
}

const requestCode = () => {
  if (verifying.value || submitting.value || disposed) return
  verifying.value = true
  verifyingAction.value = 'request'
  verificationError.value = ''

  signingApi.requestCode(token)
    .then((response) => {
      if (disposed) return
      // The backend reports the channel that actually carried the code, which
      // is not always the one the owner configured: a plan without phone
      // delivery, or a provider that is down, legitimately falls back to
      // email. Telling the signer to check WhatsApp for a code sitting in
      // their inbox is how a chain stalls.
      codeSentChannel.value = response.channel || 'email'
      codeSentTo.value = codeSentChannel.value === 'email'
        ? response.email_hint
        : response.phone_hint
      sharedMailboxCode.value = response.shared_mailbox === true
    })
    .catch((error) => {
      if (disposed) return
      applyAccessError(error)
      verificationError.value = readableServerMessage(error, { locale: locale.value }) || t('signing.generic_error')
    })
    .finally(() => {
      verifying.value = false
      verifyingAction.value = null
    })
}

const confirmCode = () => {
  if (!verificationCode.value.trim() || verifying.value || submitting.value || disposed) return

  verifying.value = true
  verifyingAction.value = 'confirm'
  verificationError.value = ''

  signingApi.confirmCode(token, verificationCode.value.trim())
    .then((response) => {
      if (disposed) return
      if (response?.verified !== true) throw new Error('Verification was not confirmed')
      identityVerified.value = true
    })
    .catch((error) => {
      if (disposed) return
      applyAccessError(error)
      verificationError.value = readableServerMessage(error, { locale: locale.value }) || t('signing.generic_error')
    })
    .finally(() => {
      verifying.value = false
      verifyingAction.value = null
    })
}

const clearSignature = () => {
  signaturePad.value?.clearSignature()
}

// The card sits above the pad, so on a phone the signer is usually scrolled
// past it when the decision is refused. Bring them back to the field.
const statementTypedNameIsMissing = () => {
  const name = statementName.value.trim()
  return name.length < 2 || name.length > 191
}

const focusStatement = () => {
  nextTick(() => {
    const section = statementSection.value
    if (!section) return
    section.scrollIntoView?.({ block: 'center', behavior: 'smooth' })
    const input = statementTypedNameIsMissing()
      ? section.querySelector('input:not([type="checkbox"])')
      : section.querySelector('button[role="checkbox"], input[type="checkbox"]')
    input?.focus?.({ preventScroll: true })
  })
}

const collectSignature = () => {
  if (stamping.value) {
    stampComposer.value?.flush?.()
    if (stampValue.value) return stampValue.value
    if (typedName.value.trim()) return `typed:${typedName.value.trim()}`
    return null
  }

  const drawn = signaturePad.value?.saveSignature()

  if (drawn && !drawn.isEmpty) return drawn.data
  if (typedName.value.trim()) return `typed:${typedName.value.trim()}`

  return null
}

const confirmDecline = () => {
  if (submitting.value || verifying.value) return
  // Declining kills the document for everyone behind them, so it should never
  // happen because a thumb landed on the wrong button on a phone.
  if (!window.confirm(t('signing.decline_confirm'))) return

  decide('declined')
}

const decide = (decision) => {
  if (submitting.value || verifying.value || !isActionable.value || disposed) return
  errorMessage.value = ''
  if (decision === 'approved' && !documentReady.value) {
    errorMessage.value = t('document_template.review_required')
    return
  }

  // Without a reason the owner has no idea what to fix, and the audit trail
  // cannot explain why the document went round twice.
  if (decision !== 'approved' && !comment.value.trim()) {
    errorMessage.value = t('signing.reason_required')
    return
  }

  // Asked for every decision, a decline included: when several people share
  // the mailbox, "who declined" matters as much as "who signed". The server
  // enforces the same rule; this only saves a round trip.
  const statementTypedName = statementName.value.trim().replace(/\s+/g, ' ')
  if (needsStatement.value) {
    if (!statementTypedName || !statementDeclared.value) {
      errorMessage.value = t('signing.statement.required')
      focusStatement()
      return
    }

    if (statementTypedName.length < 2 || statementTypedName.length > 191) {
      errorMessage.value = t('signing.statement.name_invalid')
      focusStatement()
      return
    }
  }

  let signature = null

  let stamp = null

  if (decision === 'approved' && needsSignature.value) {
    signature = collectSignature()

    if (stamping.value) {
      stamp = stampEntry.value
      const typed = typeof signature === 'string' && signature.startsWith('typed:')
      let problem = ''
      if (stamp && !signature) problem = t('forms.signatureStamp.errors.missingSignature')
      else if (!stamp && stampMode.value === 'required') {
        problem = t(signature ? 'forms.signatureStamp.errors.missingStampSigned' : 'forms.signatureStamp.errors.missingStamp')
      }
      // A typed name is kept as typed; the stamp is kept beside it.
      if (stamp && typed) stamp = { ...stamp, signature: null, signature_box: null }
      if (problem) {
        stampProblem.value = problem
        errorMessage.value = problem
        // Said at the field, and the signer is taken there to fix it.
        nextTick(() => stampComposer.value?.focus?.())
        return
      }
    }

    if (!signature) {
      errorMessage.value = t('signing.signature_required')
      return
    }

    if (!consentAccepted.value) {
      errorMessage.value = t('signing.consent_required')
      return
    }
  }

  if (needsVerification.value && !identityVerified.value) {
    errorMessage.value = t('signing.verify.required')
    return
  }

  submitting.value = true

  const send = (payload) => signingApi.submit(token, payload)
    .then((response) => {
      if (disposed) return
      if (typeof response?.flow_completed !== 'boolean') throw new Error('Decision was not confirmed')
      if (decision === 'declined') {
        state.value = 'declined'
      } else if (decision === 'changes_requested') {
        state.value = 'changes_requested'
      } else {
        state.value = response.flow_completed ? 'flow_completed' : 'already_completed'
      }

      // Replace rather than push, so browser-back lands on the receipt
      // instead of a stale signable copy of a document already signed.
      if (import.meta.client) {
        window.history.replaceState({}, '', `/signing/${token}`)
      }
    })
    .catch((error) => {
      if (disposed) return
      errorMessage.value = readableServerMessage(error, { locale: locale.value }) || t('signing.generic_error')
      applyAccessError(error)
    })
    .finally(() => {
      submitting.value = false
    })

  const basePayload = { decision, comment: comment.value || null, signature }
  if (stamp) basePayload.stamp = stamp
  if (decision === 'approved' && document.value?.document_template) {
    basePayload.document_template_hash = documentReadyHash.value
  }
  if (needsStatement.value) {
    basePayload.typed_name = statementTypedName
    basePayload.declared = true
  }

  if (!signature) {
    send(basePayload)
    return
  }

  // A stamp photo can make the picture longer than the page accepts; the
  // server draws the kept copy again from the layers, so a narrower one does.
  const fitted = stamp && signature.length > SIGNATURE_MAX_CHARS
    ? fitDataUrl(signature, SIGNATURE_MAX_CHARS).catch(() => null)
    : Promise.resolve(signature)

  // Hash the exact disclosure wording this signer was shown, so we can prove
  // which text they agreed to even after the copy changes.
  const disclosure = consentDisclosure.value
  const consentLocale = locale.value
  fitted.then((value) => {
    if (disposed) return
    if (!value) {
      submitting.value = false
      errorMessage.value = t('forms.signatureStamp.errors.exportFailed')
      return
    }
    const payload = { ...basePayload, signature: value }
    sha256Hex(disclosure.text)
      .then((disclosureHash) => {
        const consent = {
          accepted: true,
          disclosure_version: disclosure.version,
          disclosure_hash: disclosureHash,
          agreement_locale: consentLocale,
          accepted_at: new Date().toISOString(),
        }

        send({ ...payload, consent })
      })
      .catch(() => {
        send({ ...payload, consent: { accepted: true, disclosure_version: disclosure.version, agreement_locale: consentLocale } })
      })
  })
}

// Moving focus to the outcome is the whole point: without it a keyboard or
// screen-reader user is left on a button that no longer exists, with no
// indication that anything happened.
watch(isActionable, (actionable) => {
  if (actionable || pending.value) return

  nextTick(() => {
    noticeRef.value?.$el?.focus?.()
  })
  watch(() => document.value?.document_template?.revision_hash, () => {
    documentReadyHash.value = null
    consentAccepted.value = false
  })
})

onMounted(() => {
  load()
})

onBeforeUnmount(() => {
  disposed = true
})
</script>

<style scoped>
/*
 * Without this a finger-drag scrolls the page instead of drawing, which is
 * the most common reason people abandon signing on a phone.
 */
.signing-pad :deep(canvas) {
  touch-action: none;
}

/*
 * Clear of the cookie sheet too: while it shows, the page's scroll padding
 * (html[data-cookie-sheet] in css/app.css) adds its height.
 */
.signing-actions :deep(button) {
  scroll-margin-bottom: 1rem;
}
</style>
