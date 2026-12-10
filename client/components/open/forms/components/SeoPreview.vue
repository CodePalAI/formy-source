<template>
  <div class="relative w-full">
    <div class="mb-3 flex items-center justify-between gap-3">
      <h4 class="flex items-center gap-1.5 text-sm font-semibold text-ink-800">
        <UIcon name="i-heroicons-eye" class="h-4 w-4 text-ink-400" />
        {{ $t('editor.form_settings.seo.preview_title') }}
      </h4>
      <span class="text-[11px] text-ink-500">
        {{ $t('editor.form_settings.seo.preview_hint') }}
      </span>
    </div>

    <!--
      Six platforms do not fit the ~19rem column, and Nuxt UI's tabs shrink
      and truncate their labels by default; in RTL that cut every Latin
      platform name from its start ("…ook" for Facebook). Each tab keeps its
      whole name and the row scrolls instead; the scrolling row clips
      anything outside it, so the active underline moves inside its edge.
    -->
    <UTabs
      v-model="activePlatform"
      :items="platformTabs"
      :content="false"
      variant="link"
      size="sm"
      class="mb-4"
      :ui="{
        list: 'overflow-x-auto scrollbar-slim',
        indicator: 'bottom-0',
        trigger: 'shrink-0',
        label: 'overflow-visible whitespace-nowrap',
      }"
      data-testid="seo-preview-platform-tabs"
    />

    <!-- Hidden probe: reads the real pixel size of the OG image so the
         checklist can warn about a crop before the user posts the link. -->
    <img
      v-if="seo.image"
      :key="seo.image"
      :src="seo.image"
      alt=""
      aria-hidden="true"
      class="pointer-events-none absolute h-px w-px opacity-0"
      @load="onProbeLoad"
      @error="onProbeError"
    >

    <!-- ============================ Google ============================ -->
    <div
      v-if="activePlatform === 'google'"
      class="rounded-2xl border border-ink-200/80 bg-white p-4 shadow-xs"
    >
      <div class="mb-3 flex items-center gap-2" dir="ltr">
        <span class="edge-clip relative flex h-7 w-7 items-center justify-center overflow-hidden rounded-full border border-ink-200 bg-white">
          <img
            v-if="seo.favicon"
            :src="seo.favicon"
            alt=""
            class="h-full w-full object-cover"
          >
          <span v-else class="text-[10px] font-bold text-brand-600">F</span>
        </span>
        <div class="min-w-0 leading-tight">
          <p class="truncate text-[13px] text-ink-800">{{ seo.appName }}</p>
          <p class="truncate text-xs text-ink-500">{{ googleBreadcrumb }}</p>
        </div>
      </div>
      <p class="line-clamp-2 text-[19px] leading-snug text-[#1a0dab] hover:underline">
        {{ clamped.googleTitle }}
      </p>
      <p
        v-if="clamped.googleDescription"
        class="mt-1 line-clamp-2 text-[13px] leading-relaxed text-ink-600"
      >
        {{ clamped.googleDescription }}
      </p>
      <p v-else class="mt-1 text-[13px] italic text-ink-500">
        {{ $t('editor.form_settings.seo.preview_no_description') }}
      </p>

      <div
        v-if="!seo.indexable"
        class="mt-3 flex items-start gap-2 rounded-lg bg-amber-50 px-3 py-2 text-[11px] leading-relaxed text-amber-800"
      >
        <UIcon name="i-heroicons-eye-slash" class="mt-px h-3.5 w-3.5 shrink-0" />
        <span>{{ $t('editor.form_settings.seo.preview_noindex') }}</span>
      </div>
    </div>

    <!-- ===================== Facebook / LinkedIn ===================== -->
    <div
      v-else-if="activePlatform === 'facebook' || activePlatform === 'linkedin'"
      class="edge-clip relative overflow-hidden rounded-xl border border-edge bg-white shadow-xs"
    >
      <SeoPreviewImage :src="seo.image" />
      <div
        class="space-y-0.5 border-t border-ink-100 px-3 py-2.5"
        :class="activePlatform === 'facebook' ? 'bg-[#f2f3f5]' : 'bg-white'"
      >
        <p class="truncate text-[11px] uppercase tracking-wide text-ink-500" dir="ltr">
          {{ seo.domain }}
        </p>
        <p class="line-clamp-2 text-sm font-semibold leading-snug text-ink-900">
          {{ clamped.socialTitle }}
        </p>
        <p v-if="clamped.socialDescription" class="line-clamp-1 text-xs text-ink-500">
          {{ clamped.socialDescription }}
        </p>
      </div>
    </div>

    <!-- ============================== X ============================== -->
    <div v-else-if="activePlatform === 'x'" class="rounded-2xl border border-ink-200/80 bg-white p-3 shadow-xs">
      <div class="edge-clip relative overflow-hidden rounded-2xl border border-ink-200">
        <SeoPreviewImage :src="seo.image" />
        <span
          class="absolute bottom-2 start-2 rounded bg-black/70 px-1.5 py-0.5 text-[11px] text-white"
          dir="ltr"
        >
          {{ seo.domain }}
        </span>
      </div>
      <p class="mt-2 line-clamp-1 text-sm font-semibold text-ink-900">
        {{ clamped.socialTitle }}
      </p>
      <p v-if="clamped.socialDescription" class="line-clamp-2 text-xs text-ink-500">
        {{ clamped.socialDescription }}
      </p>
    </div>

    <!-- =========================== WhatsApp =========================== -->
    <div
      v-else-if="activePlatform === 'whatsapp'"
      class="rounded-2xl bg-[#e7ded4] p-4"
    >
      <div class="ms-auto max-w-[19rem] rounded-xl rounded-se-sm bg-[#d9fdd3] p-1.5 shadow-sm">
        <div class="overflow-hidden rounded-lg bg-white/70">
          <SeoPreviewImage :src="seo.image" />
          <div class="space-y-0.5 px-2.5 py-2">
            <p class="line-clamp-2 text-[13px] font-medium leading-snug text-ink-900">
              {{ clamped.socialTitle }}
            </p>
            <p v-if="clamped.socialDescription" class="line-clamp-2 text-[11px] leading-snug text-ink-500">
              {{ clamped.socialDescription }}
            </p>
            <p class="truncate text-[11px] text-ink-500" dir="ltr">{{ seo.domain }}</p>
          </div>
        </div>
        <p class="truncate px-1.5 pt-1.5 text-[12px] text-[#027eb5]" dir="ltr">
          {{ seo.shareUrl }}
        </p>
        <p class="flex items-center justify-end gap-1 px-1.5 pb-0.5 text-[10px] text-ink-400">
          <span dir="ltr">12:24</span>
          <UIcon name="i-heroicons-check" class="h-3 w-3 text-sky-500" />
        </p>
      </div>
    </div>

    <!-- ========================== Browser tab ========================== -->
    <div v-else-if="activePlatform === 'tab'" class="rounded-2xl border border-ink-200/80 bg-ink-100 p-3 shadow-xs">
      <div class="flex items-end gap-1" dir="ltr">
        <div class="flex min-w-0 max-w-[15rem] flex-1 items-center gap-2 rounded-t-lg bg-white px-3 py-2 shadow-sm">
          <span class="flex h-4 w-4 shrink-0 items-center justify-center overflow-hidden rounded-sm bg-ink-100">
            <img
              v-if="seo.favicon"
              :src="seo.favicon"
              alt=""
              class="h-full w-full object-cover"
            >
            <span v-else class="text-[9px] font-bold text-brand-600">F</span>
          </span>
          <span class="truncate text-[11px] text-ink-700">{{ clamped.googleTitle }}</span>
          <UIcon name="i-heroicons-x-mark" class="h-3 w-3 shrink-0 text-ink-400" />
        </div>
        <div class="h-6 w-8 rounded-t-lg bg-white/40" />
      </div>
      <div class="flex items-center gap-2 rounded-b-lg rounded-se-lg bg-white px-3 py-2" dir="ltr">
        <UIcon name="i-heroicons-lock-closed" class="h-3 w-3 shrink-0 text-emerald-600" />
        <span class="truncate text-[11px] text-ink-500">{{ seo.shareUrl }}</span>
      </div>
      <p class="mt-2.5 text-[11px] leading-relaxed text-ink-500">
        {{ $t('editor.form_settings.seo.preview_tab_hint') }}
      </p>
    </div>
  </div>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { resolveFormSeo, SEO_TITLE, SEO_DESCRIPTION, truncateAtWord } from '~/lib/seo/form-seo.js'
import SeoPreviewImage from '~/components/open/forms/components/SeoPreviewImage.vue'

const props = defineProps({
  form: {
    type: Object,
    required: true,
  },
})

const emit = defineEmits(['image-measured'])

const { t } = useI18n()
const runtimeConfig = useRuntimeConfig()

const activePlatform = ref('google')

const platformTabs = computed(() => [
  { label: 'Google', value: 'google', icon: 'i-heroicons-magnifying-glass' },
  { label: 'Facebook', value: 'facebook' },
  { label: 'WhatsApp', value: 'whatsapp' },
  { label: 'X', value: 'x' },
  { label: 'LinkedIn', value: 'linkedin' },
  { label: t('editor.form_settings.seo.preview_tab'), value: 'tab' },
])

const seo = computed(() => resolveFormSeo(props.form, {
  appUrl: runtimeConfig.public.appUrl || 'https://formy.co.il',
  appName: runtimeConfig.public.appName || 'Formy',
}))

// Networks truncate rather than wrap forever; mirroring that here is the whole
// point of the preview, so a 400-char description cannot look fine in the editor.
const clamped = computed(() => ({
  googleTitle: truncateAtWord(seo.value.title, SEO_TITLE.recommendedMax + 10) || seo.value.title,
  googleDescription: truncateAtWord(seo.value.description, SEO_DESCRIPTION.recommendedMax + 20) || seo.value.description,
  socialTitle: truncateAtWord(seo.value.title, 88) || seo.value.title,
  socialDescription: truncateAtWord(seo.value.description, 140) || seo.value.description,
}))

const googleBreadcrumb = computed(() => {
  const segments = String(seo.value.path || '').split('/').filter(Boolean)
  if (!segments.length) return seo.value.domain
  return `${seo.value.domain} › ${segments.join(' › ')}`
})

const onProbeLoad = (event) => {
  emit('image-measured', {
    width: event.target?.naturalWidth,
    height: event.target?.naturalHeight,
  })
}

const onProbeError = () => emit('image-measured', null)

watch(() => seo.value.image, () => emit('image-measured', null))
</script>
