<template>
  <p
    v-if="article"
    class="mt-6 leading-7 text-ink-700"
    data-testid="help-article-callout"
  >
    {{ lead }}
    <NuxtLink
      :to="to"
      class="font-semibold text-brand-700 underline decoration-brand-300 underline-offset-2 hover:text-brand-800"
    >{{ article.title }}</NuxtLink>.
  </p>
</template>

<script setup>
// A sentence on a capability page that sends the reader who has decided to
// the help center's step-by-step article for the same task. The anchor is
// the article's own title, read from the catalog, so the two never disagree;
// an unknown path renders nothing.
import { computed } from 'vue'
import { getHelpArticle } from '~/data/help/catalog.js'

const props = defineProps({
  // The article's path, e.g. /help/add-calculated-field. Written as a plain
  // `to` so the internal-link audit reads it like any other link.
  to: { type: String, required: true },
  lead: { type: String, default: 'המדריך המלא, שלב אחר שלב ועם פתרון לבעיות נפוצות, נמצא במרכז העזרה:' },
})

const article = computed(() => getHelpArticle(props.to.replace(/^\/help\//, '')))
</script>
