<template>
  <div
    :lang="lang"
    :dir="dir"
    class="flex grow items-center justify-center px-5 py-16"
  >
    <section
      role="status"
      aria-live="polite"
      class="w-full max-w-md text-center"
    >
      <span
        class="mx-auto mb-6 flex h-14 w-14 items-center justify-center rounded-full bg-brand-50"
      >
        <Icon
          name="i-heroicons-arrow-path"
          class="h-7 w-7 text-brand-600"
          aria-hidden="true"
        />
      </span>

      <h1 class="text-dark text-2xl font-medium leading-snug md:text-3xl">
        {{ title }}
      </h1>

      <p class="mx-auto mt-3 max-w-sm text-neutral-600">
        {{ description }}
      </p>

      <button
        type="button"
        class="mt-8 inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-brand-600 px-6 py-3 font-medium text-white transition-colors hover:bg-brand-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 disabled:cursor-default disabled:opacity-70 sm:w-auto"
        :disabled="retrying"
        :aria-busy="retrying ? 'true' : 'false'"
        @click="$emit('retry')"
      >
        <Loader
          v-if="retrying"
          class="h-4 w-4"
        />
        {{ retrying ? retryingLabel : retryLabel }}
      </button>

      <p
        v-if="showPersistentHelp"
        class="mt-6 text-sm text-neutral-500"
      >
        אם זה ממשיך, כדאי לבדוק את חיבור האינטרנט ולנסות שוב בעוד דקה.
      </p>
    </section>
  </div>
</template>

<script setup>
/**
 * Shown when the form could not be fetched for a reason a second attempt might
 * fix — a dropped connection, a restarting API, a timeout behind a proxy.
 *
 * Deliberately not the 404 page. Most visitors arrive from a WhatsApp message
 * on mobile data; telling them the form is gone when it is merely unreachable
 * ends the interaction for good and sends the form owner chasing a link that
 * was never broken. Here the only thing on offer is another attempt.
 *
 * Hebrew unless told otherwise. A page that knows better (planned maintenance,
 * worded in the visitor's locale) passes its own words with their `lang` and
 * `dir`, so a screen reader never reads them as Hebrew.
 */
defineProps({
  title: { type: String, default: 'רגע, הטופס לא נטען' },
  description: { type: String, default: 'משהו השתבש בדרך והטופס לא הספיק להיטען. זה כנראה זמני — אפשר לנסות שוב.' },
  retryLabel: { type: String, default: 'נסו שוב' },
  retryingLabel: { type: String, default: 'מנסים שוב…' },
  lang: { type: String, default: 'he' },
  dir: { type: String, default: 'rtl' },
  retrying: { type: Boolean, default: false },
  // Two manual attempts have already failed, so stop implying one more click
  // will fix it and say something the visitor can actually act on.
  showPersistentHelp: { type: Boolean, default: false },
})

defineEmits(['retry'])
</script>
