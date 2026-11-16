<template>
  <div class="space-y-4">
    <template
      v-for="(block, index) in blocks"
      :key="index"
    >
      <DevRichText
        v-if="block.p"
        :text="block.p"
        tag="p"
        class="leading-7 text-ink-800"
      />
      <h3
        v-else-if="block.h3"
        class="pt-3 text-lg font-bold text-ink-950"
      >
        {{ block.h3 }}
      </h3>
      <ul
        v-else-if="block.list"
        class="list-disc space-y-2 ps-6 leading-7 text-ink-800 marker:text-ink-400"
      >
        <DevRichText
          v-for="(item, itemIndex) in block.list"
          :key="itemIndex"
          :text="item"
          tag="li"
        />
      </ul>
      <ol
        v-else-if="block.steps"
        class="list-decimal space-y-2 ps-6 leading-7 text-ink-800 marker:font-semibold marker:text-ink-500"
      >
        <DevRichText
          v-for="(item, itemIndex) in block.steps"
          :key="itemIndex"
          :text="item"
          tag="li"
        />
      </ol>
      <DevCode
        v-else-if="block.code !== undefined"
        :code="block.code"
        :lang="block.lang"
        :title="block.title"
        :caption="block.caption"
      />
      <DevTable
        v-else-if="block.table"
        :table="block.table"
      />
      <figure
        v-else-if="block.figure"
        class="my-6"
      >
        <picture>
          <CaptureSources
            :jpg="block.figure.jpg"
            :webp="block.figure.webp"
            sizes="(min-width: 1024px) 680px, calc(100vw - 2.5rem)"
          />
          <img
            :src="publicAssetUrl(block.figure.jpg)"
            :alt="block.figure.alt"
            :width="block.figure.width"
            :height="block.figure.height"
            class="h-auto w-full rounded-lg border border-ink-200 bg-white"
            loading="lazy"
            decoding="async"
          >
        </picture>
        <figcaption class="mt-2 text-sm leading-6 text-ink-600">
          <DevRichText :text="block.figure.caption" />
        </figcaption>
      </figure>
      <aside
        v-else-if="block.note"
        class="rounded-lg border px-4 py-3 text-sm leading-6"
        :class="block.tone === 'warning'
          ? 'border-amber-300 bg-amber-50 text-amber-950'
          : 'border-brand-200 bg-brand-50 text-ink-900'"
        :aria-label="block.tone === 'warning' ? 'Warning' : 'Note'"
      >
        <DevRichText :text="block.note" />
      </aside>
    </template>
  </div>
</template>

<script setup>
// The body of one section of a developer doc: paragraphs, sub-headings,
// lists, numbered steps, code samples, tables and notes, in the order the data
// gives them (data/developers/pages/<slug>.js).
import CaptureSources from '~/components/pages/CaptureSources.vue'
import DevCode from '~/components/pages/developers/DevCode.vue'
import DevRichText from '~/components/pages/developers/DevRichText.vue'
import DevTable from '~/components/pages/developers/DevTable.vue'

defineProps({
  blocks: { type: Array, required: true },
})

const publicAssetUrl = usePublicAssetUrl()
</script>
