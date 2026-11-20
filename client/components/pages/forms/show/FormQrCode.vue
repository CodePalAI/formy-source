<template>
  <UPopover arrow>
    <!--
      The button is the popover's direct child on purpose. Reka merges the
      trigger's props onto its first child element, and `TrackClick` renders a
      <span> — so wrapping the button in it put `type="button"`, `aria-haspopup`
      and `aria-expanded` on a span, which cannot carry them (axe:
      `aria-allowed-attr`, critical), while the real button announced none of
      its own state. The event is recorded from the button's click instead.
    -->
    <UTooltip :text="$t('forms.qr_code.tooltip')">
      <UButton
        variant="outline"
        color="neutral"
        icon="i-heroicons-qr-code"
        :aria-label="$t('forms.qr_code.tooltip')"
        @click="trackOpen"
      />
    </UTooltip>

    <template #content>
      <div class="p-4 w-80">

        <h3 class="font-semibold text-medium">
          {{ $t('forms.qr_code.title') }}
        </h3>
        <p class="text-sm text-neutral-600">{{ $t('forms.qr_code.description') }}</p>
        <div class="flex justify-center">
          <img
            v-if="QrUrl"
            ref="qrImage"
            :src="QrUrl"
            class="max-w-full h-auto"
            :alt="$t('forms.qr_code.image_alt')"
          >
        </div>
        <div class="space-y-2">
          <TrackClick
            name="qr_code_copy_image_click"
            :properties="{form_id: form.id, form_slug: form.slug}"
          >
            <UButton
              @click="copyImage"
              :color="imageCopied ? 'success' : 'neutral'"
              :icon="imageCopied ? 'i-heroicons-check' : 'i-heroicons-document-duplicate'"
              variant="outline"
              block
            >
              {{ imageCopied ? $t('forms.qr_code.image_copied') : $t('forms.qr_code.copy_image') }}
            </UButton>
          </TrackClick>
        </div>
      </div>
    </template>
  </UPopover>
</template>

<script>
import QRCode from "qrcode"
import { useClipboard } from '@vueuse/core'

export default {
  name: "FormQrCode",
  props: {
    form: { type: Object, required: true },
    extraQueryParam: { type: String, default: "" },
  },

  data() {
    return {
      QrUrl: null,
      imageCopied: false,
    }
  },

  computed: {
    shareUrl() {
      return this.extraQueryParam
        ? this.form.share_url + "?" + this.extraQueryParam
        : this.form.share_url + this.extraQueryParam
    },
  },

  setup() {
    // Use VueUse clipboard for URL copying
    const { copy: copyToClipboard, copied: urlCopied } = useClipboard({
      copiedDuring: 2000 // Reset after 2 seconds
    })

    return {
      copyToClipboard,
      urlCopied
    }
  },

  watch: {
    shareUrl() {
      this.generateQR()
    },
  },

  mounted() {
    this.generateQR()
  },

  methods: {
    trackOpen() {
      useAmplitude().logEvent('form_qr_code_click', { form_id: this.form.id, form_slug: this.form.slug })
    },

    generateQR() {
      QRCode.toDataURL(this.shareUrl).then((url) => {
        this.QrUrl = url
      })
    },
    
    copyImage() {
      // Convert data URL to blob
      fetch(this.QrUrl).then((response) => {
        return response.blob()
      }).then((blob) => {
        // Copy to clipboard
        return navigator.clipboard.write([
          new ClipboardItem({
            [blob.type]: blob
          })
        ])
      }).then(() => {
        // Show success state
        this.imageCopied = true
        setTimeout(() => {
          this.imageCopied = false
        }, 2000)
      }).catch((error) => {
        console.error('Failed to copy image:', error)
      })
    },
  },
}
</script>
