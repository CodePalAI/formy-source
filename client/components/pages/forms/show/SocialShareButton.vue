<template>
  <UDropdownMenu :items="shareItems" :content="{ align: 'end' }" arrow>
    <!--
      The button is the popover's direct child on purpose. Reka merges the
      trigger's props onto its first child element, and `TrackClick` renders a
      <span> — so wrapping the button in it put `type="button"`, `aria-haspopup`
      and `aria-expanded` on a span, which cannot carry them (axe:
      `aria-allowed-attr`, critical), while the real button announced none of
      its own state. The event is recorded from the button's click instead.
    -->
    <UTooltip :text="$t('forms.share.social.tooltip')">
      <!--
        A tooltip does not name the control it decorates: Nuxt UI wires it as a
        description, and on touch it never opens at all. An icon-only button
        therefore needs its own label, or a screen reader announces "button".
      -->
      <UButton
        variant="outline"
        color="neutral"
        icon="i-heroicons-share"
        :aria-label="$t('forms.share.social.tooltip')"
        @click="trackOpen"
      />
    </UTooltip>
  </UDropdownMenu>
</template>

<script>
import {
  buildLinkedInShareUrl,
  buildMailtoShareUrl,
  buildTwitterShareUrl,
  buildWhatsAppShareUrl,
} from '~/lib/forms/share-links.js'

export default {
  name: "SocialShareButton",
  props: {
    form: {
      type: Object,
      required: true,
    },
    shareUrl: {
      type: String,
      required: true,
    },
  },

  computed: {
    shareItems() {
      // WhatsApp leads deliberately: it is how a form actually reaches people
      // in Israel. The rest are kept for the minority of business shares, with
      // Twitter last because it is the least used of the four here.
      return [
        [{
          label: this.$t('forms.share.social.whatsapp'),
          icon: 'i-bxl-whatsapp',
          onSelect: () => this.shareOnWhatsApp()
        }, {
          label: this.$t('forms.share.social.email'),
          icon: 'i-heroicons-envelope',
          onSelect: () => this.shareViaEmail()
        }, {
          label: this.$t('forms.share.social.linkedin'),
          icon: 'i-opnform-simple-icons-linkedin',
          onSelect: () => this.shareOnLinkedIn()
        }, {
          label: this.$t('forms.share.social.twitter'),
          icon: 'i-opnform-simple-icons-twitter',
          onSelect: () => this.shareOnTwitter()
        }]
      ]
    },

    shareMessage() {
      return this.$t('forms.share.social.message', {
        title: this.form.title,
        url: this.shareUrl,
      })
    },
  },

  methods: {
    trackOpen() {
      useAmplitude().logEvent('social_share_button_click', { form_id: this.form.id, form_slug: this.form.slug })
    },

    // `method` distinguishes the channel. Email keeps its own event name
    // because dashboards and cohorts are already keyed on `share_form_email`;
    // folding it into `share_form_social` would silently stop that data.
    trackShare(method, name = 'share_form_social') {
      const { logEvent } = useAmplitude()
      logEvent(name, {
        form_id: this.form.id,
        form_slug: this.form.slug,
        method,
      })
    },

    shareOnWhatsApp() {
      this.trackShare('whatsapp')
      window.open(buildWhatsAppShareUrl(this.shareMessage), '_blank', 'noopener')
    },

    shareViaEmail() {
      this.trackShare('email', 'share_form_email')

      window.open(buildMailtoShareUrl(
        this.$t('forms.share.social.email_subject', { title: this.form.title }),
        this.shareMessage,
      ))
    },

    shareOnLinkedIn() {
      this.trackShare('linkedin')
      window.open(buildLinkedInShareUrl(this.shareUrl), '_blank', 'noopener')
    },

    shareOnTwitter() {
      this.trackShare('twitter')

      window.open(
        buildTwitterShareUrl(
          this.$t('forms.share.social.short_message', { title: this.form.title }),
          this.shareUrl,
        ),
        '_blank',
        'noopener',
      )
    },
  },
}
</script>
