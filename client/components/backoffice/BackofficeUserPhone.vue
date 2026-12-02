<template>
  <span
    v-if="phone"
    class="inline-flex min-w-0 max-w-full items-center gap-0.5"
    data-testid="backoffice-user-phone"
  >
    <span
      v-if="plain"
      class="truncate font-mono tabular-nums"
      :class="textClass"
      dir="ltr"
      :title="display"
      data-testid="backoffice-user-phone-text"
    >{{ display }}</span>
    <a
      v-else
      :href="telHref"
      class="truncate font-mono tabular-nums hover:underline"
      :class="textClass || 'text-primary-600 dark:text-primary-400'"
      dir="ltr"
      :title="t('admin.backoffice.phone.call', { phone: display })"
      :aria-label="t('admin.backoffice.phone.call', { phone: display })"
      data-testid="backoffice-user-phone-text"
      @click.stop
    >{{ display }}</a>
    <template v-if="!plain">
      <!--
        Icon-only on purpose: these sit inline with an email and an id, often
        in a 390px-wide row, so a labelled button would push the number out of
        view. The accessible name carries the label instead.
      -->
      <UButton
        v-if="whatsappHref"
        :to="whatsappHref"
        target="_blank"
        rel="noopener noreferrer"
        icon="i-heroicons-chat-bubble-left-ellipsis"
        color="neutral"
        variant="ghost"
        :size="size"
        class="shrink-0"
        :aria-label="t('admin.backoffice.phone.whatsapp', { phone: display })"
        :title="t('admin.backoffice.phone.whatsapp', { phone: display })"
        data-testid="backoffice-user-phone-whatsapp"
        @click.stop
      />
      <UButton
        :icon="copied ? 'i-heroicons-check' : 'i-heroicons-clipboard-document'"
        color="neutral"
        variant="ghost"
        :size="size"
        class="shrink-0"
        :aria-label="t('admin.backoffice.phone.copy', { phone: display })"
        :title="t('admin.backoffice.phone.copy', { phone: display })"
        data-testid="backoffice-user-phone-copy"
        @click.stop="copy"
      />
    </template>
  </span>
  <span
    v-else-if="empty !== 'hide'"
    class="text-neutral-400"
    :class="textClass"
    data-testid="backoffice-user-phone-empty"
  >
    <template v-if="empty === 'label'">{{ t('admin.backoffice.phone.none') }}</template>
    <template v-else>
      <span aria-hidden="true">—</span>
      <span class="sr-only">{{ t('admin.backoffice.phone.none') }}</span>
    </template>
  </span>
</template>

<script setup>
import { computed, onBeforeUnmount, ref } from 'vue'
import { phoneTelHref, phoneWhatsappHref, userPhone, userPhoneDisplay } from '~/lib/backoffice/phone.js'

/**
 * A user's account mobile wherever the console names a person: the number as
 * it reads (national for Israeli numbers), a `tel:` link on the number itself,
 * a WhatsApp shortcut and a one-click copy of the E.164 value — the form every
 * dialler and WhatsApp accepts.
 *
 * `plain` renders text only, for places that are themselves a button (a
 * search result row), where nested controls would be invalid markup.
 */
const props = defineProps({
  /** Any payload carrying `phone` (E.164) and optionally `phone_display`. */
  user: { type: Object, default: null },
  /** `hide` renders nothing without a number; `dash` a muted dash; `label` a muted "No phone". */
  empty: { type: String, default: 'hide', validator: (value) => ['hide', 'dash', 'label'].includes(value) },
  plain: { type: Boolean, default: false },
  size: { type: String, default: 'xs' },
  textClass: { type: String, default: '' },
})

const { t } = useI18n()
const nuxtApp = useNuxtApp()
// Resolved on use, not in setup: the chip renders inside many host pages, and a
// toast is only needed once someone actually copies.
const notify = (kind, key) => nuxtApp.runWithContext(() => useAlert())[kind](t(key))

const phone = computed(() => userPhone(props.user))
const display = computed(() => userPhoneDisplay(props.user))
const telHref = computed(() => phoneTelHref(phone.value))
const whatsappHref = computed(() => phoneWhatsappHref(phone.value))

const copied = ref(false)
let resetTimer = null

function copy() {
  if (!import.meta.client || !navigator.clipboard || !phone.value) {
    notify('error', 'admin.backoffice.phone.copy_failed')
    return
  }
  navigator.clipboard.writeText(phone.value)
    .then(() => {
      copied.value = true
      clearTimeout(resetTimer)
      resetTimer = setTimeout(() => { copied.value = false }, 1500)
      notify('success', 'admin.backoffice.phone.copied')
    })
    .catch(() => notify('error', 'admin.backoffice.phone.copy_failed'))
}

onBeforeUnmount(() => clearTimeout(resetTimer))
</script>
