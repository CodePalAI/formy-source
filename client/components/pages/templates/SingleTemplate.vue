<template>
  <NuxtLink
    v-if="template"
    :to="{
      params: { slug: template.slug },
      name: 'templates-slug',
      state: internalNavigationRef ? { ref: internalNavigationRef } : undefined,
    }"
    class="group relative block rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2"
  >
    <div
      v-if="template.is_new"
      class="absolute top-0 end-0 z-10 p-3"
    >
      <span
        class="inline-flex items-center gap-1 rounded-full bg-brand-gradient-strong px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider text-white shadow-glow-brand"
      >
        <UIcon name="i-heroicons-sparkles-20-solid" class="h-3 w-3" />
        {{ $t('templates_page.new_badge') }}
      </span>
    </div>

    <div class="aspect-[4/3] overflow-hidden rounded-2xl border border-ink-100 bg-surface-muted shadow-sm transition-shadow duration-180 group-hover:shadow-pop">
      <picture v-if="coverPicture && !imageError" class="contents">
        <source
          v-for="source in coverPicture.sources"
          :key="source.type"
          :type="source.type"
          :srcset="source.srcset"
          :sizes="source.sizes"
        >
        <img
          class="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.04]"
          :src="coverPicture.src"
          :srcset="coverPicture.srcset"
          :sizes="coverPicture.sizes"
          alt=""
          :width="coverPicture.width"
          :height="coverPicture.height"
          :loading="priority ? 'eager' : 'lazy'"
          :fetchpriority="priority ? 'high' : undefined"
          :decoding="priority ? undefined : 'async'"
          data-testid="template-card-cover"
          @error="handleImageError"
        >
      </picture>
      <img
        v-else-if="template.image_url && !imageError"
        class="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.04]"
        :src="publicAssetUrl(template.image_url)"
        alt=""
        width="600"
        height="450"
        :loading="priority ? 'eager' : 'lazy'"
        :fetchpriority="priority ? 'high' : undefined"
        :decoding="priority ? undefined : 'async'"
        @error="handleImageError"
      >
      <!-- Fallback when no image or image error -->
      <div
        v-else
        class="flex h-full w-full items-center justify-center bg-ink-50"
        aria-hidden="true"
      >
        <UIcon
          name="i-heroicons-document-duplicate"
          class="h-16 w-16 text-ink-400"
        />
      </div>
    </div>
    <p
      class="mt-4 text-lg font-semibold leading-tight tracking-tight text-ink-900 transition-colors duration-150 group-hover:text-brand-600"
    >
      {{ template.name }}
    </p>
    <p class="mt-1.5 line-clamp-2 text-sm font-normal leading-relaxed text-ink-500">
      {{ cleanQuotes(template.short_description) }}
    </p>
    <template-tags
      :template="template"
      class="mt-4 flex flex-wrap items-center gap-2"
    />
  </NuxtLink>
</template>

<script>
import { TEMPLATE_COVER_CARD_SIZES, templateCoverPicture } from "~/lib/templates/template-cover.js"
import { templateCoverVersion } from "~/lib/templates/template-cover-index.js"
import { templateMediaConfig } from "~/lib/templates/template-media.js"
import TemplateTags from "./TemplateTags.vue"

export default {
  components: { TemplateTags },

  setup() {
    return {
      internalNavigationRef: useInternalNavigationRef(),
      publicAssetUrl: usePublicAssetUrl(),
      templateMedia: templateMediaConfig(useRuntimeConfig()),
    }
  },

  props: {
    template: {
      type: Object,
    },
    // The first card of a hub's grid: on a phone its image (the cover, or
    // image_url when there is no cover) is the LCP element, so it loads
    // eagerly at high priority instead of waiting for layout.
    priority: {
      type: Boolean,
      default: false,
    },
  },

  data() {
    return {
      imageError: false,
    }
  },

  computed: {
    // The template's Formy-made cover, where it has one: it replaces the
    // catalog image on every card.
    coverPicture() {
      const slug = this.template?.slug
      return templateCoverPicture(slug, templateCoverVersion(slug), this.templateMedia, { sizes: TEMPLATE_COVER_CARD_SIZES })
    },
  },

  methods: {
    cleanQuotes(str) {
      // Remove starting and ending quotes if any
      return str ? str.replace(/^"/, "").replace(/"$/, "") : ""
    },
    handleImageError() {
      this.imageError = true
    },
  },
}
</script>
