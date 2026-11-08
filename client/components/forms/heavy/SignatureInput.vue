<template>
  <InputWrapper v-bind="inputWrapperProps">
    <template #label>
      <slot name="label" />
    </template>

    <!--
      A signature field is not one control. Depending on where the signer is in
      the ceremony it shows an identity check, a consent gate, a drawing pad or
      an uploaded image -- and the label above points at the field either way.
      Anchoring the id to a wrapper that is always here is what keeps that
      reference from dangling mid-ceremony, and `group` is what lets the label
      name it.
    -->
    <div
      :id="inputId"
      role="group"
      :aria-labelledby="label && ariaRequired !== 'true' ? labelId : undefined"
      :aria-label="label && ariaRequired === 'true' ? `${label}, ${requiredWord}` : undefined"
    >
    <div
      v-if="loading || file"
      :class="ui.container({ class: props.ui?.slots?.container })"
    >
      <div
        v-if="loading"
        class="text-neutral-600 dark:text-neutral-400"
        role="status"
      >
        <Loader class="mx-auto h-6 w-6" />
        <p class="mt-2 text-center text-sm text-neutral-500">
          {{ $t('forms.fileInput.uploadingFile') }}
        </p>
      </div>
    
      <uploaded-file
        v-else
        :key="file.url"
        :file="file"
        :show-remove="false"
        :disabled="disabled"
      />
    </div>

    <!-- Identity-verification gate: when the form requires it, the signer must
         verify their email (one-time code) before the disclosure/pad appear.
         Only present in a live signing ceremony. -->
    <SignerIdentityVerification
      v-else-if="needsIdentity"
      :ui="props.ui"
    />

    <p v-else-if="needsDocumentReview" role="status" class="rounded-md border border-neutral-200 p-3 text-sm text-neutral-700 dark:text-neutral-200">
      {{ $t('document_template.review_required') }}
    </p>

    <template v-else-if="!needsConsent">
      <!--
        The pad on its own is a blank dashed rectangle. Nothing in it said what
        to do with it, and the two actions underneath render in the help slot's
        plain grey, so a signer meeting this for the first time on a phone was
        shown an empty box and no instruction. Say it in words, above the box,
        where it cannot be covered by the signature being drawn on top of it.
      -->
      <p class="mb-2 text-sm text-neutral-600 dark:text-neutral-300 text-start">
        {{ $t(allowUpload ? 'forms.signatureInput.drawHint' : 'forms.signatureInput.drawOnlyHint') }}
      </p>

      <VueSignaturePad
        ref="signaturePad"
        class="not-draggable signature-pad"
        :class="ui.container({ class: props.ui?.slots?.container })"
        height="150px"
        :name="name"
        role="group"
        :aria-label="fieldAriaLabel($t('forms.signatureInput.padLabel'), true)"
        :aria-invalid="ariaInvalid"
        :aria-describedby="ariaDescribedBy"
        :options="{ onEnd, penColor }"
      />
    </template>

    <!-- Intent-to-sign gate: the signer must accept the electronic-signature
         disclosure before the pad/upload becomes available. Only rendered when
         a live signing ceremony is provided (public form) — editor preview and
         read-only/edit modals are untouched. -->
    <div
      v-else
      :class="ui.container({ class: props.ui?.slots?.container })"
      class="!h-auto p-3 text-start"
    >
      <p
        v-for="(paragraph, index) in consentDisclosure.paragraphs"
        :key="index"
        class="text-sm text-neutral-600 dark:text-neutral-300"
        :class="{ 'mt-2': index > 0 }"
      >
        {{ paragraph }}
      </p>
      <label class="mt-3 flex cursor-pointer items-start gap-2">
        <!--
          Styled to match `VCheckbox`, which every other tick box a respondent
          meets goes through. Left bare, this rendered as the browser default:
          about 13px on a phone against the 20px of the checkbox one field
          above it, in the UA's blue rather than the form's own colour, and
          below the 24px WCAG 2.2 asks of a target. It is the gate on the one
          feature customers pay for, so it should not be the one control that
          looks like it was forgotten.
        -->
        <!--
          When the pad is gated, this is the only control the signer can act
          on, so it is the one that has to carry the field's error state. A
          failed submit told them the signature was required and then left the
          single thing they could do about it announced as though nothing were
          wrong.
        -->
        <input
          type="checkbox"
          class="mt-0.5 size-5 shrink-0 rounded border-neutral-500 checkbox focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-form/100 focus-visible:border-transparent"
          style="--accent-color: var(--color-form)"
          :checked="consentChecked"
          :aria-invalid="ariaInvalid"
          :aria-describedby="ariaDescribedBy"
          @change="onConsentChange"
        >
        <span class="text-sm font-medium text-neutral-700 dark:text-neutral-200">
          {{ $t('forms.signatureInput.consentLabel') }}
        </span>
      </label>
      <p v-if="consentErrorMessage" class="mt-2 text-sm text-red-700 dark:text-red-300" role="alert">
        {{ consentErrorMessage }}
      </p>
    </div>

    </div>

    <template #bottom_after_help>
      <!--
        These were anchors with href="#". They are actions, not destinations:
        a screen reader called them links, "open in new tab" offered nonsense,
        and Space — which activates a button — only scrolled the page. In the
        help slot's plain grey they also did not look pressable, which on the
        one field that stands in for a handwritten signature is the wrong thing
        to leave to guesswork.
      -->
      <small
        v-if="allowUpload && !file && !needsConsent && !needsIdentity && !needsDocumentReview"
        :class="ui.help({ class: props.ui?.slots?.help })"
        class="flex-auto"
      >
        <input
          ref="actual-input"
          class="hidden"
          :multiple="false"
          type="file"
          :accept="acceptedFileTypes"
          @change="manualFileUpload"
        >
        <button
          type="button"
          :disabled="disabled || loading"
          :aria-label="fieldAriaLabel($t('forms.signatureInput.uploadFileInstead'), true)"
          :aria-invalid="ariaInvalid"
          :aria-describedby="ariaDescribedBy"
          :class="ui.help({ class: props.ui?.slots?.help })"
          class="inline-flex items-center justify-center min-h-6 min-w-6 px-1 -mx-1 underline underline-offset-2 cursor-pointer rounded-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-form/100"
          @click="openFileUpload"
        >{{ $t('forms.signatureInput.uploadFileInstead') }}</button>
      </small>

      <small
        v-if="!needsConsent && !needsIdentity && !needsDocumentReview"
        :class="ui.help({ class: props.ui?.slots?.help })"
      >
        <button
          type="button"
          :disabled="disabled || loading"
          :aria-label="fieldAriaLabel($t('forms.signatureInput.clear'))"
          :class="ui.help({ class: props.ui?.slots?.help })"
          class="inline-flex items-center justify-center min-h-6 min-w-6 px-1 -mx-1 underline underline-offset-2 cursor-pointer rounded-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-form/100"
          @click="clear"
        >{{ $t('forms.signatureInput.clear') }}</button>
      </small>
    </template>

    <template #error>
      <slot name="error" />
    </template>
  </InputWrapper>
</template>

<script>
import { VueSignaturePad } from 'vue-signature-pad'
import { computed, inject, unref } from 'vue'
import { useI18n } from 'vue-i18n'
import { inputProps, useFormInput } from '../useFormInput.js'
import { storeFile } from '~/lib/file-uploads.js'
import { fileRejectionReason } from '~/lib/forms/file-rejection.js'
import { getNormalizedSignatureData } from '~/lib/forms/normalize-signature.js'
import { signatureInputTheme } from '~/lib/forms/themes/signature-input.theme.js'
import { SIGNATURE_CEREMONY_KEY, createSignatureDisclosure, sha256Hex } from '~/lib/forms/composables/useSignatureCeremony.js'
import SignerIdentityVerification from '~/components/forms/heavy/SignerIdentityVerification.vue'
import { DOCUMENT_REVIEW_KEY } from '~/lib/forms/document-template'

export default {
  name: 'SignatureInput',
  components: { VueSignaturePad, SignerIdentityVerification },

  props: {
    ...inputProps,
    // Mirrors FileInput. BlockRenderer passes the workspace limit; the default
    // matches the platform default so an uploaded signature is never checked
    // against a limit looser than the server's.
    mbLimit: { type: Number, default: 10 },
    // An uploaded signature is stored like any other file, so a form whose plan
    // refuses uploads cannot keep one. The server refuses it on submit;
    // BlockRenderer turns this off so the signer is never offered it.
    allowUpload: { type: Boolean, default: true },
  },

  setup(props, context) {
    const formInput = useFormInput(props, context, {
      variants: signatureInputTheme
    })
    // Optional live signing-ceremony recorder. Present only inside the public
    // OpenCompleteForm (which provides it); null in editor preview and the
    // read-only/edit submission modals, so those contexts keep the original
    // behaviour with no consent gating.
    const signatureCeremony = inject(SIGNATURE_CEREMONY_KEY, null)
    // Both are provided by OpenCompleteForm. They are wrapped rather than
    // returned directly because setup() refs are unwrapped on `this`, which
    // would turn the shared error ref into a plain string here.
    const consentErrorRef = inject('signatureConsentError', null)
    const disclosureHashRequired = inject('evidenceRequiresDisclosureHash', null)
    const consentErrorMessage = computed(() => consentErrorRef?.value || '')
    const requiresDisclosureHash = computed(() => !!unref(disclosureHashRequired))
    const setConsentError = (message) => {
      if (consentErrorRef) consentErrorRef.value = message
    }
    const documentReview = inject(DOCUMENT_REVIEW_KEY, null)
    const { locale } = useI18n()
    return {
      ...formInput,
      props,
      signatureCeremony,
      consentErrorMessage,
      requiresDisclosureHash,
      setConsentError,
      documentReview,
      i18nLocale: locale
    }
  },

  data: () => ({
    file: null,
    loading: false,
    consentChecked: false,
    signatureRecorded: false
  }),

  watch: {
    file: {
      handler(file) {
        this.compVal = file?.url || null
      }
    },
    'signatureCeremony.hasConsent.value'(accepted) {
      if (!accepted) this.consentChecked = false
    },
  },

  computed: {
    // Single source for both the file picker's filter and the check below it.
    acceptedFileTypes() {
      return this.documentReview?.imagesOnly.value ? '.png,.jpg,.jpeg' : '.pdf,.png,.jpg,.jpeg'
    },
    needsDocumentReview() {
      return !!this.documentReview?.required.value && !this.documentReview.ready.value && !this.disabled
    },
    consentDisclosure() {
      return createSignatureDisclosure(key => this.$t(key), { documentBacked: !!this.documentReview?.imagesOnly.value })
    },
    penColor() {
      return this.isDark ? '#fff' : '#000'
    },
    // True while a live ceremony requires identity verification the signer has
    // not yet completed. Gates everything else (the disclosure/pad only appear
    // once the email is verified). Always false when no ceremony is provided.
    needsIdentity() {
      return !!this.signatureCeremony
        && !!this.signatureCeremony.requireIdentity.value
        && !this.disabled
        && !this.file
        && !this.signatureCeremony.hasIdentity.value
    },
    // True while a live ceremony is active and the signer has not yet accepted
    // the electronic-signature disclosure. Gates the pad/upload so a signature
    // cannot be produced without recorded intent-to-sign. Always false (no
    // gating) when no ceremony is provided or the field is read-only.
    needsConsent() {
      return !!this.signatureCeremony
        && !this.disabled
        && !this.file
        && !this.signatureCeremony.hasConsent.value
    }
  },
  
  mounted() {
    this.$nextTick(() => {
      if (this.$refs.signaturePad) {
        this.$refs.signaturePad.resizeCanvas()
      }
    })
    // Record that the signer was shown the disclosure (start of the journey).
    this.signatureCeremony?.record('disclosure_shown')
  },

  methods: {
    async onConsentChange(event) {
      const checked = !!event?.target?.checked
      this.consentChecked = checked
      if (!checked || !this.signatureCeremony || this.needsDocumentReview) return
      // Bind the acceptance to the exact disclosure wording the signer saw.
      const disclosure = this.consentDisclosure
      const locale = this.i18nLocale?.value || this.i18nLocale || null
      const disclosureHash = await sha256Hex(disclosure.text)
      // Web Crypto is missing outside a secure context (for example an https
      // form framed by an http page). Standard forms keep accepting consent
      // without the hash, as before; protected evidence cannot bind it.
      if (!disclosureHash && this.requiresDisclosureHash) {
        this.setConsentError(this.$t('evidence.signature_consent_hash_required'))
        this.consentChecked = false
        return
      }
      if (!this.consentChecked || this.needsDocumentReview || this.consentDisclosure.text !== disclosure.text) return
      this.setConsentError('')
      this.signatureCeremony.setConsent({
        disclosureHash,
        disclosureVersion: disclosure.version,
        locale,
      })
      // Pad now reveals; ensure its canvas is sized for the freshly shown element.
      this.$nextTick(() => this.$refs.signaturePad?.resizeCanvas())
    },
    clear() {
      if (this.disabled || this.loading) return
      this.file = null
      this.$refs.signaturePad?.clearSignature()
      this.onEnd()
      if (this.signatureRecorded) {
        this.signatureCeremony?.record('signature_cleared')
        this.signatureRecorded = false
      }
    },
    onEnd() {
      if (!this.$refs.signaturePad) {
        this.form[this.name] = null
        return
      }

      if (this.disabled || this.needsDocumentReview) {
        this.$refs.signaturePad.clearSignature()
      } else {
        this.form[this.name] = getNormalizedSignatureData(this.$refs.signaturePad)
        this.markSignatureRecorded(this.form[this.name])
      }
    },
    // Record the first signature stroke once, so the journey shows when the
    // signer actually signed without flooding the trail on every pen lift.
    markSignatureRecorded(value) {
      if (value && !this.signatureRecorded) {
        this.signatureCeremony?.record('signature_drawn')
        this.signatureRecorded = true
      }
    },
    openFileUpload() {
      if (!this.allowUpload || this.disabled || this.needsDocumentReview || !this.$refs['actual-input']) return
      this.$refs['actual-input'].click()
    },
    manualFileUpload(e) {
      const files = e.target.files
      for (let i = 0; i < files.length; i++) {
        this.uploadFileToServer(files.item(i))
      }
    },
    uploadFileToServer(file) {
      if (!this.allowUpload || this.disabled || this.needsDocumentReview) return

      const rejection = fileRejectionReason({
        file,
        mbLimit: this.mbLimit,
        accept: this.acceptedFileTypes,
        t: this.$t,
      })
      if (rejection) {
        this.reportUploadProblem(rejection)

        return
      }

      this.clearUploadProblem()
      this.loading = true
      storeFile(file)
        .then((response) => {
          this.file = {
            file: file,
            url: file.name.split('.').slice(0, -1).join('.') + '_' + response.uuid + '.' + response.extension,
            src: this.getFileSrc(file)
          }
          this.loading = false
          this.markSignatureRecorded(this.file.url)
        })
        .catch(() => {
          // Silence here meant a signer uploaded an image of their signature,
          // watched the spinner disappear, and was left facing the empty pad
          // again with nothing to explain it — on the one field that carries
          // legal assent.
          this.reportUploadProblem(this.$t('forms.fileInput.uploadFailed', { name: file.name }))
          this.loading = false
          this.file = null
        })
    },
    // The message renders in the field's own error slot, so it sits beside the
    // control that failed and inherits the form's styling and direction.
    // `compVal`'s setter clears field errors, so it goes away by itself on the
    // next successful upload or when the pad is cleared.
    reportUploadProblem(message) {
      this.form?.errors?.set(this.name, message)
    },
    clearUploadProblem() {
      this.form?.errors?.clear(this.name)
    },
    getFileSrc(file) {
      if (file.type && file.type.split('/')[0] === 'image') {
        return URL.createObjectURL(file)
      }
      return null
    }
  },
}
</script>
