<template>
  <UApp :locale="appLocale" :toaster="toasterConfig" :tooltip="tooltipConfig">
    <slot />
  </UApp>
</template>

<script setup>
import { he as heLocale } from "@nuxt/ui/locale"
import { useAppStore } from "~/stores/app"
import { nameToastRegion } from "~/lib/nameToastRegion.js"

// Formy: Hebrew-only product. Pass the Nuxt UI `he` locale so Reka's
// ConfigProvider receives `dir="rtl"` — this is what makes teleported
// primitives (DropdownMenu, Popover, Modal, Tooltip, etc.) render with
// correct RTL ordering. Without this, Reka portals fall back to LTR even
// though <html dir="rtl"> is set, since Reka resolves direction from its
// own context, not from inherited CSS.
const appLocale = heLocale

const { t } = useI18n()

const appStore = useAppStore()

// Reka names the toast landmark itself, in English, and Nuxt UI gives no route
// to that prop — so it is renamed on the element. Re-run on locale change,
// which is when the name would otherwise be left in the previous language.
if (import.meta.client) {
  const { locale } = useI18n()
  const renameToastRegion = () => nameToastRegion(t('app.toast_region_label'))

  onMounted(() => nextTick(renameToastRegion))
  watch(locale, () => nextTick(renameToastRegion))
}

// Get Crisp chat state from the store
const crispChatOpened = computed(() => appStore.crisp.chatOpened)
const crispHidden = computed(() => appStore.crisp.hidden)

// Configure toaster positioning based on Crisp chat state
const toasterConfig = computed(() => {
  const baseConfig = {
    position: 'bottom-right',
    duration: 5000,
    expand: true,
    // Reka reads every toast out through a hidden live region, prefixed with
    // this label. Its default is the English word "Notification", which is
    // what a Hebrew respondent heard before their own validation errors.
    label: t('app.toast_announcement_label'),
  }

  // Dynamically adjust the UI class based on Crisp chat state
  if (crispHidden.value) {
    // Crisp is hidden: normal bottom-right position
    return {
      ...baseConfig,
      ui: {
        viewport: 'end-4 bottom-4',
      },
    }
  }

  if (crispChatOpened.value) {
    // Crisp chat is opened: keep default bottom-right (chat overlay already shifted)
    return {
      ...baseConfig,
      ui: {
        viewport: 'end-4 bottom-4',
      },
    }
  }

  // Crisp chat is closed but visible: move toasts above the chat button
  return {
    ...baseConfig,
    ui: {
      viewport: 'end-4 bottom-24',
    },
  }
})

const tooltipConfig = {
  delayDuration: 100
}

</script> 