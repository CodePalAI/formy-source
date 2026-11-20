<template>
  <div
    class="formy-branding-footer"
    :class="rootClass"
  >
    <div :class="panelClass">
      <div
        class="flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1.5 text-xs"
      >
        <!-- Marketing: logo + "created with Formy" CTA. Gated by `showMarketing`
             so paid `no_branding` (Lite+) forms hide it, while the safety links
             below always render. -->
        <template v-if="showMarketing">
          <a
            :href="brandingLink"
            target="_blank"
            rel="noopener noreferrer"
            class="group inline-flex min-h-6 items-center gap-1.5 text-neutral-600 transition-colors hover:text-neutral-800 dark:text-neutral-300 dark:hover:text-neutral-100"
          >
            <img
              src="/img/logo-96.png"
              alt=""
              width="16"
              height="16"
              loading="lazy"
              class="h-4 w-4 shrink-0 opacity-80 transition-opacity group-hover:opacity-100"
            >
            <span>
              {{ $t('forms.branding.created_with') }}
              <span class="font-semibold">Formy</span>
            </span>
            <span
              class="text-neutral-300 dark:text-neutral-600"
              aria-hidden="true"
            >·</span>
            <span class="underline decoration-dotted underline-offset-2 group-hover:decoration-solid">
              {{ $t('forms.branding.create_your_own') }}
            </span>
          </a>

          <span
            class="hidden text-neutral-300 dark:text-neutral-600 sm:inline"
            aria-hidden="true"
          >|</span>
        </template>

        <a
          :href="privacyLink"
          target="_blank"
          rel="noopener noreferrer"
          class="inline-flex min-h-6 items-center text-neutral-600 underline underline-offset-2 transition-colors hover:text-neutral-800 dark:text-neutral-300 dark:hover:text-neutral-100"
        >
          {{ $t('forms.branding.privacy_policy') }}
        </a>

        <!-- Separators are decoration only, and they are dropped below `sm`
             for a layout reason: this row wraps on a phone, and a separator is
             a standalone flex child, so when the link after it moves to the
             next line the bar is left stranded at the end of the previous one,
             reading as a typo on the last screen a respondent sees. Narrow
             screens rely on the row's gap instead, which cannot dangle. Keep
             every separator in this row gated the same way. -->
        <span
          class="hidden text-neutral-300 dark:text-neutral-600 sm:inline"
          aria-hidden="true"
        >|</span>

        <a
          :href="reportLink"
          target="_blank"
          rel="noopener noreferrer"
          class="inline-flex min-h-6 items-center text-neutral-600 underline underline-offset-2 transition-colors hover:text-neutral-800 dark:text-neutral-300 dark:hover:text-neutral-100"
        >
          {{ $t('forms.branding.report_content') }}
        </a>
      </div>
    </div>
  </div>
</template>

<script setup>
import { madeWithFormyUrl } from '~/lib/forms/made-with-formy.js'

const runtimeConfig = useRuntimeConfig()

const props = defineProps({
  // The public form being displayed. Used to attribute the abuse report to a
  // specific form (via ?form=<slug>) so moderation knows what is being flagged.
  form: {
    type: Object,
    default: () => ({})
  },
  // Show the "created with Formy" marketing block. Callers gate this on the
  // form's `no_branding` (Lite+) setting; the safety/policy links always render.
  showMarketing: {
    type: Boolean,
    default: true
  },
  // Compact pill styling for fixed/overlay placement (focused presentation),
  // instead of the inline end-of-form divider used in the classic renderer.
  floating: {
    type: Boolean,
    default: false
  },
  // The classic footer over a page background the author picked: the same
  // links on a surface of their own, since grey text on a photo or a deep
  // colour is not legible.
  onBackground: {
    type: Boolean,
    default: false
  }
})

const PILL = 'bg-white/85 shadow-sm ring-1 ring-black/5 backdrop-blur dark:bg-neutral-900/70 dark:ring-white/10'

// Layout variants: inline end-of-form footer (classic) vs. a compact floating
// pill that stays legible over any form background (focused), and the classic
// footer set on that pill's surface when the page has a background.
const rootClass = computed(() => {
  if (props.floating) return 'inline-flex'
  return props.onBackground ? 'flex w-full justify-center px-4 pt-6 pb-6' : 'w-full px-4 pt-6 pb-6'
})
const panelClass = computed(() => {
  if (props.floating) return `rounded-full px-3 py-1 ${PILL}`
  if (props.onBackground) return `max-w-2xl rounded-2xl px-4 py-2 text-center ${PILL}`
  return 'mx-auto flex max-w-2xl flex-col items-center gap-2 border-t border-neutral-200/70 pt-5 text-center dark:border-neutral-700/50'
})
// All links point at the canonical Formy marketing site (absolute URLs) so the
// footer keeps working inside embeds, custom domains and iframes where a
// relative path would resolve against the wrong origin.
const baseUrl = computed(() =>
  (runtimeConfig.public.appUrl || 'https://formy.co.il').replace(/\/+$/, '')
)

// The respondent landing page, tagged with the placement and the form id
// (lib/forms/made-with-formy.js).
const brandingLink = computed(() => madeWithFormyUrl(baseUrl.value, 'footer', props.form))

const privacyLink = computed(() => `${baseUrl.value}/privacy-policy`)

const reportLink = computed(() => {
  const slug = props.form?.slug
  const url = `${baseUrl.value}/report-content`
  return slug ? `${url}?form=${encodeURIComponent(slug)}` : url
})
</script>
