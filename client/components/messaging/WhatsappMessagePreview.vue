<template>
  <figure
    class="m-0 flex flex-col gap-2 rounded-xl bg-neutral-100 p-4 dark:bg-neutral-800/70"
    :aria-label="t('admin.backoffice.whatsapp.preview.label')"
  >
    <div
      class="max-w-xs overflow-hidden rounded-lg rounded-ss-sm bg-white text-neutral-900 shadow-sm ring-1 ring-neutral-200 dark:bg-neutral-900 dark:text-neutral-100 dark:ring-neutral-700"
      dir="rtl"
      lang="he"
    >
      <div class="p-1 pb-0">
        <video
          v-if="videoUrl"
          :key="videoUrl"
          class="block aspect-video w-full rounded-md bg-neutral-200 object-cover dark:bg-neutral-700"
          :src="videoUrl"
          :poster="posterUrl || undefined"
          preload="none"
          controls
          playsinline
          :aria-label="t('admin.backoffice.whatsapp.preview.video')"
        />
        <img
          v-else-if="posterUrl"
          class="block aspect-video w-full rounded-md bg-neutral-200 object-cover dark:bg-neutral-700"
          :src="posterUrl"
          alt=""
        >
        <div
          v-else
          class="grid aspect-video w-full place-items-center rounded-md bg-neutral-200 text-neutral-500 dark:bg-neutral-700 dark:text-neutral-400"
        >
          <UIcon
            name="i-heroicons-film"
            class="size-6"
            aria-hidden="true"
          />
        </div>
      </div>

      <p class="m-0 flex flex-col gap-1 px-2.5 pt-2 pb-1 text-sm leading-relaxed [overflow-wrap:anywhere]">
        <span>{{ WHATSAPP_WELCOME_TEMPLATE.greeting(name) }}</span>
        <span>{{ sentence }}</span>
        <span>{{ WHATSAPP_WELCOME_TEMPLATE.closing }}</span>
      </p>
      <p class="m-0 px-2.5 pb-2 text-xs text-neutral-500 dark:text-neutral-400">
        {{ WHATSAPP_WELCOME_TEMPLATE.footer }}
      </p>

      <ul class="m-0 list-none p-0">
        <li class="flex flex-col items-center gap-0.5 border-t border-neutral-200 px-2.5 py-2 dark:border-neutral-700">
          <span class="inline-flex items-center gap-1.5 text-sm font-medium text-primary-700 dark:text-primary-300">
            <UIcon
              name="i-heroicons-arrow-top-right-on-square"
              class="size-4 shrink-0"
              aria-hidden="true"
            />
            {{ WHATSAPP_WELCOME_TEMPLATE.buttons[0] }}
          </span>
          <span
            v-if="continueUrl"
            class="max-w-full truncate font-mono text-xs text-neutral-500 dark:text-neutral-400"
            dir="ltr"
          >{{ continueUrl }}</span>
        </li>
        <li class="flex justify-center border-t border-neutral-200 px-2.5 py-2 dark:border-neutral-700">
          <span class="inline-flex items-center gap-1.5 text-sm font-medium text-primary-700 dark:text-primary-300">
            <UIcon
              name="i-heroicons-arrow-top-right-on-square"
              class="size-4 shrink-0"
              aria-hidden="true"
            />
            {{ WHATSAPP_WELCOME_TEMPLATE.buttons[1] }}
          </span>
        </li>
      </ul>
    </div>
    <figcaption class="text-xs text-neutral-600 dark:text-neutral-300">
      {{ t('admin.backoffice.whatsapp.preview.caption') }}
    </figcaption>
  </figure>
</template>

<script setup>
/**
 * The account welcome as the recipient sees it, from the approved
 * `formy_account_welcome` template: the video header, the two body
 * parameters, the footer and both buttons. The wording here is the
 * template's own, so it stays Hebrew whatever the console's language.
 */
import { computed } from 'vue'
import { welcomeSentence } from '~/lib/backoffice/whatsapp-welcome.js'
import { WHATSAPP_WELCOME_FALLBACK_NAME, WHATSAPP_WELCOME_TEMPLATE } from '~/lib/messaging/whatsapp-welcome.js'

const props = defineProps({
  firstName: { type: String, default: '' },
  topic: { type: String, default: '' },
  videoUrl: { type: String, default: '' },
  posterUrl: { type: String, default: '' },
  continueUrl: { type: String, default: '' },
})

const { t } = useI18n()

const name = computed(() => props.firstName?.trim() || WHATSAPP_WELCOME_FALLBACK_NAME)
const sentence = computed(() => welcomeSentence(props.topic))
</script>
