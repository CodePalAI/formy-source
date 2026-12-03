<template>
  <!--
    The respondent's last screen on a free-plan form. It sits under the
    owner's own thank-you and actions, set off by a hairline rather than a
    box (it already sits inside the form's card), in Formy's neutral ink and
    blue rather than the form's colour, so it reads as Formy speaking and
    never competes with the owner's call to action. Paid white-label forms never render it
    (`showsFormyBadge`), and neither do editor or template previews.
  -->
  <aside
    class="formy-invite mx-auto mt-10 w-full max-w-md px-2"
    :aria-labelledby="titleId"
    data-testid="formy-made-with-invite"
  >
    <div
      class="flex items-start gap-3 border-t border-neutral-200 pt-6 text-start dark:border-neutral-700"
    >
      <img
        src="/img/logo-96.png"
        alt=""
        width="32"
        height="32"
        loading="lazy"
        decoding="async"
        class="mt-0.5 h-8 w-8 shrink-0 rounded-lg bg-white p-1 ring-1 ring-neutral-200 dark:ring-neutral-700"
      >
      <div class="min-w-0">
        <p
          :id="titleId"
          class="text-[15px] font-semibold leading-6 text-neutral-900 dark:text-neutral-50"
        >
          {{ t('forms.branding.invite_title') }}
        </p>
        <p class="mt-1 text-sm leading-6 text-neutral-600 dark:text-neutral-300">
          {{ t('forms.branding.invite_body') }}
        </p>
        <a
          :href="link"
          target="_blank"
          rel="noopener"
          class="formy-invite-link group mt-1 inline-flex min-h-11 items-center gap-1.5 rounded-md text-sm font-semibold text-brand-700 underline decoration-brand-300 underline-offset-4 transition-colors hover:text-brand-800 hover:decoration-brand-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2 dark:text-brand-300 dark:decoration-brand-500 dark:hover:text-brand-200 dark:focus-visible:ring-offset-neutral-900"
          data-testid="formy-made-with-invite-link"
        >
          {{ t('forms.branding.create_your_own') }}
          <UIcon
            name="i-lucide-arrow-left"
            class="formy-invite-arrow size-4 shrink-0"
            aria-hidden="true"
          />
          <span class="sr-only"> ({{ t('forms.opens_in_new_tab') }})</span>
        </a>
      </div>
    </div>
  </aside>
</template>

<script setup>
import { computed, useId } from 'vue'
import { useI18n } from 'vue-i18n'
import { madeWithFormyUrl } from '~/lib/forms/made-with-formy.js'

const props = defineProps({
  form: { type: Object, required: true },
})

const { t } = useI18n()
const runtimeConfig = useRuntimeConfig()
const titleId = `formy-invite-${useId()}`

const link = computed(() => madeWithFormyUrl(runtimeConfig.public.appUrl, 'thank_you', props.form))
</script>

<style scoped>
.formy-invite-arrow {
  transition: transform 150ms cubic-bezier(0.16, 1, 0.3, 1);
}

/* The arrow points the way the sentence reads: left in an RTL form, right in
 * an LTR one, and nudges 2px that way on hover. */
[dir='ltr'] .formy-invite-arrow {
  transform: scaleX(-1);
}

.formy-invite-link:hover .formy-invite-arrow {
  transform: translateX(-2px);
}

[dir='ltr'] .formy-invite-link:hover .formy-invite-arrow {
  transform: scaleX(-1) translateX(-2px);
}

@media (prefers-reduced-motion: reduce) {
  .formy-invite-arrow {
    transition: none;
  }

  .formy-invite-link:hover .formy-invite-arrow {
    transform: none;
  }

  [dir='ltr'] .formy-invite-link:hover .formy-invite-arrow {
    transform: scaleX(-1);
  }
}
</style>
