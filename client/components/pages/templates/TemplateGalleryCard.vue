<template>
  <article
    class="group relative isolate flex min-w-0 flex-col rounded-xl border border-ink-200 bg-white t-fast hover:border-brand-300 has-[button:focus-visible]:outline-2 has-[button:focus-visible]:outline-offset-2 has-[button:focus-visible]:outline-(--color-focus-ring)"
    :data-testid="`gallery-template-${template.slug}`"
  >
    <div v-if="coverPicture && !imageFailed" class="overflow-hidden rounded-t-xl">
      <picture class="contents">
        <source
          v-for="source in coverPicture.sources"
          :key="source.type"
          :type="source.type"
          :srcset="source.srcset"
          :sizes="source.sizes"
        >
        <img
          :src="coverPicture.src"
          :srcset="coverPicture.srcset"
          :sizes="coverPicture.sizes"
          alt=""
          width="480"
          height="218"
          class="aspect-[11/5] w-full object-cover"
          loading="lazy"
          decoding="async"
          data-testid="gallery-card-cover"
          @error="imageFailed = true"
        >
      </picture>
    </div>
    <div v-else-if="featured && imageUrl && !imageFailed" class="overflow-hidden rounded-t-xl">
      <img
        :src="publicAssetUrl(imageUrl)"
        alt=""
        width="480"
        height="220"
        class="aspect-[11/5] w-full object-cover"
        loading="lazy"
        decoding="async"
        @error="imageFailed = true"
      >
    </div>
    <div class="flex flex-1 flex-col p-4">
      <component :is="headingLevel" class="text-base font-semibold leading-snug text-ink-900">
        <bdi>{{ name }}</bdi>
      </component>
      <p v-if="description" class="mt-2 line-clamp-2 text-sm leading-6 text-ink-600">
        <bdi>{{ description }}</bdi>
      </p>
      <p v-if="category" class="mt-3 text-xs text-ink-500">{{ category }}</p>
      <div class="mt-auto flex flex-wrap items-center gap-x-4 gap-y-1 pt-3">
        <!-- No prefetch: every card's ref makes its own sign-up payload URL. -->
        <NuxtLink
          v-if="useTo"
          :to="useTo"
          no-prefetch
          :data-ref="useTo.query?.ref"
          :aria-label="`${useLabel}: ${name}`"
          class="relative z-10 inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-brand-600 px-4 text-sm font-semibold text-white t-fast hover:bg-brand-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2"
          data-testid="gallery-card-use"
        >
          {{ useLabel }}
        </NuxtLink>
        <button
          type="button"
          class="inline-flex min-h-11 items-center gap-2 rounded-md text-sm font-semibold text-brand-700 after:absolute after:inset-0 after:rounded-xl after:content-[''] hover:text-brand-800 supports-[selector(:has(*))]:focus-visible:!outline-none supports-[selector(:has(*))]:focus-visible:!shadow-none active:transform-none"
          :aria-label="t('templates_page.gallery.preview_named', { name })"
          @click="$emit('preview', template, $event.currentTarget)"
        >
          {{ t('templates_page.gallery.preview') }}
          <UIcon :name="forwardIcon" class="size-4" aria-hidden="true" />
        </button>
      </div>
    </div>
  </article>
</template>

<script setup>
import { TEMPLATE_COVER_BANNER_SIZES, templateCoverPicture } from '~/lib/templates/template-cover.js'
import { templateCoverVersion } from '~/lib/templates/template-cover-index.js'
import { templateMediaConfig } from '~/lib/templates/template-media.js'

const props = defineProps({
  template: { type: Object, required: true },
  featured: { type: Boolean, default: false },
  category: { type: String, default: '' },
  headingLevel: { type: String, default: 'h4' },
  /** Shown instead of `template.name`, e.g. without the catalog's "תבנית ל" prefix. */
  displayName: { type: String, default: '' },
  /** Adds a direct "use this template" link beside the preview action. */
  useTo: { type: Object, default: null },
  useLabel: { type: String, default: '' },
})

defineEmits(['preview'])

const { t } = useI18n()
const { forwardIcon } = useAppDirection()
const publicAssetUrl = usePublicAssetUrl()
const imageFailed = ref(false)
const imageUrl = computed(() => props.template.image_url || props.template.cover_image_url || '')
const templateMedia = templateMediaConfig(useRuntimeConfig())
// The template's Formy-made cover, where it has one, in place of its catalog
// image. Every featured banner, cover or catalog image, is drawn 11:5 at every
// width, so a row that mixes them keeps its titles in line; about 2.2:1 is the
// widest crop a cover's subject is framed for (data/templates/README.md,
// "The cover").
const coverPicture = computed(() => (props.featured
  ? templateCoverPicture(props.template.slug, templateCoverVersion(props.template.slug), templateMedia, { sizes: TEMPLATE_COVER_BANNER_SIZES })
  : null))
const name = computed(() => props.displayName || props.template.name)
const description = computed(() => (props.template.short_description || '').replace(/^"|"$/g, '').trim())

watch([imageUrl, () => coverPicture.value?.src], () => { imageFailed.value = false })
</script>
