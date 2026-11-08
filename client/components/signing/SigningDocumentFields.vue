<template>
  <dl
    v-if="entries.length"
    class="space-y-3"
  >
    <div
      v-for="entry in entries"
      :key="entry.key"
      class="grid grid-cols-1 gap-1 text-sm sm:grid-cols-3 sm:gap-3"
    >
      <dt
        class="text-neutral-500 dark:text-neutral-400"
        dir="auto"
      >
        {{ entry.label }}
      </dt>
      <dd class="text-neutral-900 dark:text-neutral-100 sm:col-span-2">
        <!--
          A signature is evidence that something happened, not a value to
          read. What a manager needs to know is that the respondent signed —
          the image itself belongs to the certificate and the owner's record.
        -->
        <span
          v-if="entry.kind === 'signature'"
          class="inline-flex items-center gap-1.5 font-medium text-green-700 dark:text-green-400"
        >
          <UIcon
            name="i-heroicons-check-circle"
            class="size-4 shrink-0"
            aria-hidden="true"
          />
          {{ $t('signing.respondent_signed') }}
        </span>

        <span
          v-else-if="entry.kind === 'payment'"
          class="inline-flex items-center gap-1.5 font-medium text-green-700 dark:text-green-400"
        >
          <UIcon
            name="i-heroicons-check-circle"
            class="size-4 shrink-0"
            aria-hidden="true"
          />
          {{ $t('signing.payment_paid') }}
        </span>

        <div
          v-else-if="entry.kind === 'files'"
          class="flex flex-wrap gap-2"
        >
          <a
            v-for="file in entry.files"
            :key="file.url"
            :href="file.url"
            target="_blank"
            rel="noopener noreferrer"
            :title="file.name"
            class="block overflow-hidden rounded-lg border border-neutral-200 bg-neutral-50 transition hover:border-neutral-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 dark:border-neutral-700 dark:bg-neutral-800 dark:hover:border-neutral-500"
          >
            <img
              v-if="file.isImage && !failedPreviews.includes(file.url)"
              :src="file.url"
              :alt="file.name"
              loading="lazy"
              class="h-24 w-32 object-cover"
              @error="onPreviewError(file.url)"
            >
            <span
              v-else
              class="flex max-w-[16rem] items-center gap-2 px-3 py-2 text-xs font-medium text-neutral-700 dark:text-neutral-200"
            >
              <UIcon
                name="i-heroicons-paper-clip"
                class="size-4 shrink-0 text-neutral-400"
                aria-hidden="true"
              />
              <span
                class="truncate"
                dir="auto"
              >{{ file.name }}</span>
            </span>
          </a>
        </div>

        <!--
          `dir="auto"` rather than the page direction. An answer can be Hebrew
          prose or an email address, and a fixed direction mangles whichever
          one it was not written for.
        -->
        <span
          v-else
          class="whitespace-pre-line break-words"
          dir="auto"
        >{{ entry.value }}</span>
      </dd>
    </div>
  </dl>

  <p
    v-else
    class="text-sm text-neutral-500 dark:text-neutral-400"
  >
    {{ $t('signing.document_empty') }}
  </p>
</template>

<script setup>
/**
 * The document a participant is being asked to sign or approve.
 *
 * All the interpretation lives in `buildDocumentEntries`, which the page
 * shares so that "is there anything to show" and "what is shown" are decided
 * by the same code. This component only knows how to draw the result.
 */
import { buildDocumentEntries } from '~/lib/signing/documentEntries.js'

const props = defineProps({
  fields: { type: Array, default: () => [] },
  answers: { type: Object, default: null },
})

const { t, locale } = useI18n()

const entries = computed(() =>
  buildDocumentEntries(props.fields, props.answers, { t, locale: locale.value }),
)

/**
 * Attachments are served as downloads, so whether a browser will also render
 * one inline is not ours to promise. A thumbnail that cannot load falls back
 * to the named link rather than leaving a broken-image icon in the middle of
 * a document somebody is about to sign.
 */
const failedPreviews = ref([])

const onPreviewError = (url) => {
  if (!failedPreviews.value.includes(url)) failedPreviews.value.push(url)
}
</script>
