<template>
  <div
    class="flex flex-col gap-2"
    data-testid="template-preview"
  >
    <div class="flex flex-wrap items-center gap-2">
      <UButtonGroup size="xs">
        <UButton
          v-for="option in devices"
          :key="option.value"
          :color="device === option.value ? 'primary' : 'neutral'"
          :variant="device === option.value ? 'solid' : 'outline'"
          :icon="option.icon"
          :aria-pressed="device === option.value"
          :data-testid="`preview-device-${option.value}`"
          @click="device = option.value"
        >
          {{ option.label }}
        </UButton>
      </UButtonGroup>

      <UButtonGroup size="xs">
        <UButton
          v-for="option in schemes"
          :key="option.value"
          :color="scheme === option.value ? 'primary' : 'neutral'"
          :variant="scheme === option.value ? 'solid' : 'outline'"
          :icon="option.icon"
          :aria-pressed="scheme === option.value"
          :aria-label="t(`admin.backoffice.email_templates.preview.${option.value}`)"
          :data-testid="`preview-scheme-${option.value}`"
          @click="scheme = option.value"
        />
      </UButtonGroup>

      <UBadge
        v-if="isFetching"
        color="neutral"
        variant="subtle"
        size="sm"
      >
        {{ t('admin.backoffice.email_templates.preview.rendering') }}
      </UBadge>

      <UButton
        size="xs"
        variant="ghost"
        color="neutral"
        icon="i-heroicons-arrow-path"
        class="ms-auto"
        :aria-label="t('admin.backoffice.email_templates.preview.refresh')"
        data-testid="preview-refresh"
        @click="$emit('refresh')"
      />
    </div>

    <div
      v-if="error"
      class="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950 dark:text-red-300"
      data-testid="preview-error"
    >
      {{ t('admin.backoffice.email_templates.preview.error') }}
    </div>

    <div
      v-else
      class="rounded-lg border border-neutral-200 dark:border-neutral-800"
      :class="scheme === 'dark' ? 'bg-neutral-950' : 'bg-neutral-100'"
    >
      <div class="border-b border-neutral-200 px-3 py-2 text-sm dark:border-neutral-800">
        <p class="text-xs text-neutral-500">
          {{ t('admin.backoffice.email_templates.preview.subject') }}
        </p>
        <p
          class="truncate font-medium text-neutral-900 dark:text-neutral-100"
          data-testid="preview-subject"
        >
          {{ subject || '—' }}
        </p>
      </div>

      <div class="flex justify-center overflow-x-auto p-3">
        <!--
          Rendered in an iframe, not injected into the page.
          The email HTML carries its own `<html>`, `<body>` and a full stylesheet
          written for mail clients; dropping that into the console would let it
          restyle the admin around it, and would let a template's CSS be read as
          console CSS. The iframe is also the only honest way to preview a
          320px-wide phone without a media query lying about it.
        -->
        <iframe
          ref="frame"
          class="border-0 bg-white transition-[width] duration-200"
          :class="device === 'mobile' ? 'w-[360px] shrink-0' : 'w-full max-w-[680px]'"
          :style="{ height: `${height}px`, colorScheme: scheme }"
          :title="t('admin.backoffice.email_templates.preview.title')"
          sandbox=""
          data-testid="preview-frame"
          @load="fit"
        />
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, ref, watch } from 'vue'

const props = defineProps({
  html: { type: String, default: '' },
  subject: { type: String, default: '' },
  isFetching: { type: Boolean, default: false },
  error: { type: [Object, Boolean, String], default: null },
})

defineEmits(['refresh'])

const { t } = useI18n()

const frame = ref(null)
const height = ref(560)
const device = ref('desktop')
const scheme = ref('light')

const devices = computed(() => [
  { value: 'desktop', icon: 'i-heroicons-computer-desktop', label: t('admin.backoffice.email_templates.preview.desktop') },
  { value: 'mobile', icon: 'i-heroicons-device-phone-mobile', label: t('admin.backoffice.email_templates.preview.mobile') },
])

const schemes = [
  { value: 'light', icon: 'i-heroicons-sun' },
  { value: 'dark', icon: 'i-heroicons-moon' },
]

const withScheme = (html) => {
  if (!html) return ''

  // An opaque sandbox cannot inherit the console's media preference. Resolve
  // only that media condition, preserving the email's responsive conditions.
  const forcePreference = (query) => query.replace(
    /\(\s*prefers-color-scheme\s*:\s*(light|dark)\s*\)/gi,
    (_, value) => value.toLowerCase() === scheme.value ? '(min-width: 0px)' : '(max-width: 0px)',
  )
  const document = new DOMParser().parseFromString(html, 'text/html')
  document.querySelectorAll('style').forEach((style) => {
    style.textContent = style.textContent.replace(
      /(@media\s+)([^{]+)/gi,
      (_, prefix, query) => prefix + forcePreference(query),
    )
  })
  document.querySelectorAll('[media]').forEach((element) => {
    element.setAttribute('media', forcePreference(element.getAttribute('media')))
  })
  document.documentElement.style.colorScheme = scheme.value
  return `<!doctype html>${document.documentElement.outerHTML}`
}

function paint() {
  const el = frame.value
  if (!el) return

  // `srcdoc` rather than `document.write`: it keeps the frame's origin opaque
  // under `sandbox=""`, which is what stops template HTML reaching the console.
  el.srcdoc = withScheme(props.html)
}

function fit() {
  const doc = frame.value?.contentDocument
  if (!doc?.body) return

  height.value = Math.max(320, Math.min(2400, doc.body.scrollHeight + 32))
}

watch(() => [props.html, scheme.value, device.value, frame.value], paint, { flush: 'post' })
</script>
