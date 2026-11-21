<template>
  <section
    v-if="visible"
    class="fixed inset-x-0 bottom-0 z-40 border-t border-ink-200 bg-white shadow-[0_-1px_3px_rgba(0,0,0,0.06)]"
    role="dialog"
    aria-labelledby="form-tracking-consent-title"
    aria-describedby="form-tracking-consent-description"
    data-testid="form-tracking-consent"
  >
    <div class="mx-auto flex max-w-3xl flex-col gap-4 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
      <div class="min-w-0 text-start">
        <h2
          id="form-tracking-consent-title"
          class="text-sm font-semibold text-ink-950"
        >
          {{ $t('forms.tracking_consent.title') }}
        </h2>
        <p
          id="form-tracking-consent-description"
          class="mt-1 text-sm leading-6 text-ink-600"
        >
          {{ $t('forms.tracking_consent.description', { provider: providerLabel }) }}
        </p>
      </div>

      <!--
        Both answers are full-size buttons with the same padding, the same type
        scale and the same 44px target — the product's standard primary/secondary
        pair, not a button next to a grey text link. "No" comes first in reading
        order because the respondent is being asked to let a third party measure
        them on a page they did not choose to visit.
      -->
      <div class="flex shrink-0 flex-col gap-2 sm:flex-row">
        <button
          type="button"
          class="inline-flex min-h-11 items-center justify-center rounded-lg border border-ink-300 bg-white px-5 py-2.5 text-sm font-semibold text-ink-800 hover:bg-ink-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600"
          data-testid="form-tracking-consent-decline"
          @click="decide(false)"
        >
          {{ $t('forms.tracking_consent.decline') }}
        </button>
        <button
          type="button"
          class="inline-flex min-h-11 items-center justify-center rounded-lg border border-brand-600 bg-brand-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-brand-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600"
          data-testid="form-tracking-consent-accept"
          @click="decide(true)"
        >
          {{ $t('forms.tracking_consent.accept') }}
        </button>
      </div>
    </div>
  </section>
</template>

<script setup>
import {
  TRACKING_PROVIDER_LABELS,
  shouldAskForTrackingConsent,
} from '~/lib/privacy/form-tracking-consent.js'

const props = defineProps({
  provider: {
    type: String,
    default: null,
  },
  consent: {
    type: Object,
    default: null,
  },
  embedded: {
    type: Boolean,
    default: false,
  },
})

const emit = defineEmits(['decide'])

const visible = computed(() => shouldAskForTrackingConsent({
  provider: props.provider,
  consent: props.consent,
  embedded: props.embedded,
}))

// Name the actual tool. "Our partners" tells a respondent nothing they could
// act on, and this is the one moment they get to act on it.
const providerLabel = computed(() => TRACKING_PROVIDER_LABELS[props.provider] ?? '')

function decide(granted) {
  emit('decide', granted)
}

// A fixed bar on a marketing page merely overlaps decoration. On a form it can
// sit on top of the submit button once the respondent scrolls to the end, with
// no way to scroll further — the prompt would block the very thing they came to
// do. Reserve the space for as long as we are asking, and give it back after.
const BODY_CLASS = 'has-form-tracking-consent'

function syncBodyClass(isVisible) {
  if (!import.meta.client) return
  document.body.classList.toggle(BODY_CLASS, isVisible)
}

watch(visible, syncBodyClass, { immediate: true })
onBeforeUnmount(() => syncBodyClass(false))
</script>

<style>
/* Global on purpose: the padding belongs to the page being covered, not to the
   bar doing the covering. Generous enough for the two-button mobile stack. */
body.has-form-tracking-consent #public-form {
  padding-bottom: 11rem;
}

@media (min-width: 640px) {
  body.has-form-tracking-consent #public-form {
    padding-bottom: 7rem;
  }
}
</style>
