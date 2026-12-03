<template>
  <!--
    IndustryHubGuide — the use-case guide of an upgraded industry hub (SEO +
    GEO plan item #27): the workflow, the hub's template videos, what the
    templates' own forms already use, the capabilities the workflow adds, what
    Formy does not do, the Israeli rules that bear on it and a FAQ. The view
    model comes from lib/templates/industry-hub-guide.js, server-rendered and
    handed to the browser in the payload.
  -->
  <div
    class="border-t border-ink-100 bg-surface"
    data-testid="industry-hub-guide"
  >
    <div class="mx-auto max-w-4xl px-4 py-12 sm:px-6 sm:py-16 lg:px-8">
      <section aria-labelledby="hub-workflow-heading">
        <h2
          id="hub-workflow-heading"
          class="text-2xl font-bold tracking-tight text-ink-900 sm:text-3xl"
        >
          {{ guide.workflow.title }}
        </h2>
        <p
          v-if="guide.workflow.intro"
          class="mt-4 text-pretty text-base leading-8 text-ink-600"
        >
          {{ guide.workflow.intro }}
        </p>
        <ol class="mt-8 space-y-8">
          <li
            v-for="(step, index) in guide.workflow.steps"
            :key="`step-${index}`"
            class="relative ps-12"
          >
            <span
              class="absolute start-0 top-0 flex size-8 items-center justify-center rounded-full bg-brand-50 text-sm font-bold text-brand-700 ring-1 ring-inset ring-brand-200"
              aria-hidden="true"
            >{{ index + 1 }}</span>
            <h3 class="text-lg font-semibold text-ink-900">
              {{ step.title }}
            </h3>
            <p class="mt-2 text-pretty text-base leading-8 text-ink-600">
              {{ step.body }}
            </p>
            <p
              v-if="step.link"
              class="mt-1 text-sm leading-6 text-ink-500"
            >
              {{ step.link.lead }}
              <a
                :href="step.link.href"
                class="font-medium text-brand-700 underline underline-offset-4 hover:text-brand-800"
              >{{ step.link.label }}</a>
            </p>
            <ul
              v-if="step.templates.length"
              class="mt-3 flex flex-wrap gap-2"
              :aria-label="`התבניות לשלב: ${step.title}`"
            >
              <li
                v-for="item in step.templates"
                :key="`${index}-${item.slug}`"
                class="inline-flex flex-wrap items-center gap-1"
              >
                <NuxtLink
                  :to="item.path"
                  class="inline-flex min-h-10 items-center rounded-full border border-brand-200 bg-white px-3 py-1.5 text-sm font-semibold text-brand-800 transition-colors hover:border-brand-300 hover:bg-brand-50"
                >
                  {{ item.label }}
                </NuxtLink>
                <NuxtLink
                  v-if="item.video"
                  :to="item.video.href"
                  class="inline-flex min-h-10 items-center gap-1 rounded-full px-2 py-1.5 text-sm text-ink-600 underline-offset-4 hover:text-brand-700 hover:underline"
                >
                  <Icon
                    name="heroicons:play-circle-20-solid"
                    class="size-4 shrink-0 text-brand-600"
                    aria-hidden="true"
                  />
                  <span>סרטון הדרכה</span>
                  <span
                    dir="ltr"
                    class="tabular-nums"
                    aria-hidden="true"
                  >{{ item.video.clock }}</span>
                  <span class="sr-only">, {{ item.video.spoken }}</span>
                </NuxtLink>
              </li>
            </ul>
          </li>
        </ol>
      </section>

      <section
        v-if="guide.videos.length"
        class="mt-14"
        aria-labelledby="hub-videos-heading"
      >
        <h2
          id="hub-videos-heading"
          class="text-xl font-bold tracking-tight text-ink-900 sm:text-2xl"
        >
          סרטוני הדרכה לתבניות בעמוד
        </h2>
        <p class="mt-3 text-pretty text-base leading-7 text-ink-600">
          כל סרטון מתנגן בעמוד התבנית שלו, עם פרקים ותמליל מלא בעברית.
        </p>
        <ul class="mt-6 grid gap-x-5 gap-y-7 sm:grid-cols-2 lg:grid-cols-3">
          <li
            v-for="video in videoCards"
            :key="video.slug"
            class="group relative rounded-xl has-[a:focus-visible]:outline-2 has-[a:focus-visible]:outline-offset-4 has-[a:focus-visible]:outline-(--color-focus-ring)"
          >
            <div class="relative overflow-hidden rounded-xl border border-ink-100 bg-ink-950">
              <picture>
                <source
                  v-if="video.posterUrls.avif"
                  type="image/avif"
                  :srcset="video.posterUrls.avif"
                >
                <source
                  v-if="video.posterUrls.webp"
                  type="image/webp"
                  :srcset="video.posterUrls.webp"
                >
                <img
                  :src="video.posterUrls.jpg"
                  alt=""
                  width="1280"
                  height="720"
                  class="aspect-video w-full object-cover"
                  loading="lazy"
                  decoding="async"
                >
              </picture>
              <span
                class="absolute bottom-2 start-2 rounded-md bg-ink-950/85 px-2 py-0.5 font-mono text-xs tabular-nums text-white"
                dir="ltr"
                aria-hidden="true"
              >{{ video.clock }}</span>
            </div>
            <h3 class="mt-3 text-base leading-snug">
              <NuxtLink
                :to="video.href"
                class="block after:absolute after:inset-0 after:rounded-xl after:content-[''] supports-[selector(:has(*))]:focus-visible:!outline-none supports-[selector(:has(*))]:focus-visible:!shadow-none"
              >
                <span class="block font-bold text-ink-900 group-hover:text-brand-700">{{ video.lead }}</span>
                <span
                  v-if="video.rest"
                  class="mt-1 block text-sm leading-6 text-ink-600"
                >{{ video.rest }}</span>
                <span class="sr-only">, סרטון של {{ video.spoken }}</span>
              </NuxtLink>
            </h3>
          </li>
        </ul>
        <p class="mt-6 text-sm leading-6 text-ink-500">
          {{ videoDisclosure }}
        </p>
      </section>

      <section
        v-if="guide.builtWith.groups.length"
        class="mt-14"
        aria-labelledby="hub-built-with-heading"
      >
        <h2
          id="hub-built-with-heading"
          class="text-xl font-bold tracking-tight text-ink-900 sm:text-2xl"
        >
          {{ guide.builtWith.title }}
        </h2>
        <p
          v-if="guide.builtWith.intro"
          class="mt-3 text-pretty text-base leading-7 text-ink-600"
        >
          {{ guide.builtWith.intro }}
        </p>
        <div class="mt-6 overflow-x-auto rounded-xl border border-ink-100">
          <table class="w-full text-start text-sm">
            <thead class="bg-surface-muted">
              <tr>
                <th
                  scope="col"
                  class="w-2/5 p-3 text-start font-semibold text-ink-800 sm:w-1/3"
                >
                  מה בנוי בטופס, ובאיזה מסלול
                </th>
                <th
                  scope="col"
                  class="p-3 text-start font-semibold text-ink-800"
                >
                  באילו תבניות כאן
                </th>
              </tr>
            </thead>
            <tbody class="divide-y divide-ink-100 bg-white">
              <tr
                v-for="group in guide.builtWith.groups"
                :key="group.key"
              >
                <th
                  scope="row"
                  class="p-3 text-start align-top font-semibold text-ink-900"
                >
                  <NuxtLink
                    v-if="group.owner"
                    :to="group.owner.path"
                    class="text-brand-700 underline decoration-brand-300 underline-offset-4 hover:text-brand-800"
                  >
                    {{ group.label }}
                  </NuxtLink>
                  <span v-else>{{ group.label }}</span>
                  <span class="mt-1 block text-xs font-normal leading-5 text-ink-600">{{ group.gate || 'בכל המסלולים' }}</span>
                </th>
                <td class="p-3 align-top leading-6 text-ink-700">
                  <template
                    v-for="(item, tIndex) in group.templates"
                    :key="item.slug"
                  >
                    <span v-if="tIndex">, </span><NuxtLink
                      :to="item.path"
                      class="underline decoration-ink-300 underline-offset-4 hover:text-brand-700"
                    >{{ item.label }}</NuxtLink>
                  </template>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section
        class="mt-14"
        aria-labelledby="hub-capabilities-heading"
      >
        <h2
          id="hub-capabilities-heading"
          class="text-xl font-bold tracking-tight text-ink-900 sm:text-2xl"
        >
          {{ guide.capabilities.title }}
        </h2>
        <p
          v-if="guide.capabilities.intro"
          class="mt-3 text-pretty text-base leading-7 text-ink-600"
        >
          {{ guide.capabilities.intro }}
        </p>
        <div class="mt-6 overflow-x-auto rounded-xl border border-ink-100">
          <table class="w-full text-start text-sm">
            <thead class="bg-surface-muted">
              <tr>
                <th
                  scope="col"
                  class="w-2/5 p-3 text-start font-semibold text-ink-800 sm:w-1/3"
                >
                  יכולת, ובאיזה מסלול
                </th>
                <th
                  scope="col"
                  class="p-3 text-start font-semibold text-ink-800"
                >
                  איך משתמשים בה כאן
                </th>
              </tr>
            </thead>
            <tbody class="divide-y divide-ink-100 bg-white">
              <tr
                v-for="row in guide.capabilities.rows"
                :key="row.id"
              >
                <th
                  scope="row"
                  class="p-3 text-start align-top font-semibold text-ink-900"
                >
                  <NuxtLink
                    v-if="row.owner"
                    :to="row.owner.path"
                    class="text-brand-700 underline decoration-brand-300 underline-offset-4 hover:text-brand-800"
                  >
                    {{ row.name }}
                  </NuxtLink>
                  <span v-else>{{ row.name }}</span>
                  <span class="mt-1 block text-xs font-normal leading-5 text-ink-600">{{ row.availability }}</span>
                  <span
                    v-if="row.trial"
                    class="block text-xs font-normal leading-5 text-ink-600"
                  >{{ row.trial }}</span>
                  <span
                    v-for="detail in row.details"
                    :key="detail"
                    class="mt-1 block text-xs font-normal leading-5 text-ink-600"
                  >{{ detail }}</span>
                </th>
                <td class="p-3 align-top leading-6 text-ink-700">
                  {{ row.use }}
                  <NuxtLink
                    v-if="row.help"
                    :to="row.help.path"
                    class="mt-1 block font-medium text-brand-700 underline-offset-4 hover:underline"
                  >
                    במרכז העזרה: {{ row.help.title }}
                  </NuxtLink>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <p
          v-if="guide.lastVerified"
          class="mt-3 text-sm leading-6 text-ink-500"
        >
          המסלולים נכונים ל-<time :datetime="guide.lastVerified">{{ guide.lastVerifiedLabel }}</time>, לפי הגדרות המסלולים ב-formy.co.il.
        </p>
      </section>

      <section
        class="mt-14"
        aria-labelledby="hub-limits-heading"
      >
        <h2
          id="hub-limits-heading"
          class="text-xl font-bold tracking-tight text-ink-900 sm:text-2xl"
        >
          {{ guide.limits.title }}
        </h2>
        <ul class="mt-5 space-y-3">
          <li
            v-for="(item, index) in guide.limits.items"
            :key="`limit-${index}`"
            class="flex items-start gap-3 text-base leading-7 text-ink-700"
          >
            <Icon
              name="heroicons:minus-circle-20-solid"
              class="mt-1 size-5 shrink-0 text-ink-400"
              aria-hidden="true"
            />
            <span>
              {{ item.text }}
              <span
                v-if="item.link"
                class="mt-1 block text-sm leading-6 text-ink-500"
              >
                {{ item.link.lead }}
                <a
                  :href="item.link.href"
                  class="font-medium text-brand-700 underline underline-offset-4 hover:text-brand-800"
                >{{ item.link.label }}</a>
              </span>
            </span>
          </li>
        </ul>
      </section>

      <section
        v-if="guide.israel"
        class="mt-14"
        aria-labelledby="hub-israel-heading"
      >
        <h2
          id="hub-israel-heading"
          class="text-xl font-bold tracking-tight text-ink-900 sm:text-2xl"
        >
          {{ guide.israel.title }}
        </h2>
        <p
          v-if="guide.israel.intro"
          class="mt-3 text-pretty text-base leading-7 text-ink-600"
        >
          {{ guide.israel.intro }}
        </p>
        <div
          v-if="guide.israel.introSources.length"
          class="mt-2 space-y-1 text-sm leading-6 text-ink-500"
        >
          <p
            v-for="source in guide.israel.introSources"
            :key="source.url"
          >
            מקור:
            <a
              :href="source.url"
              class="font-medium text-brand-700 underline underline-offset-4 hover:text-brand-800"
            >{{ source.title }}</a>,
            {{ source.publisher }}. נקרא ב-<time :datetime="source.accessed">{{ source.accessedLabel }}</time>.
          </p>
        </div>
        <ul class="mt-5 space-y-4">
          <li
            v-for="(item, index) in guide.israel.items"
            :key="`law-${index}`"
            class="rounded-xl border border-ink-100 bg-white p-4 text-base leading-7 text-ink-700"
          >
            <p>{{ item.text }}</p>
            <p class="mt-2 text-sm leading-6 text-ink-500">
              מקור:
              <a
                :href="item.source.url"
                class="font-medium text-brand-700 underline underline-offset-4 hover:text-brand-800"
              >{{ item.source.title }}</a>,
              {{ item.source.publisher }}. נקרא ב-<time :datetime="item.source.accessed">{{ item.source.accessedLabel }}</time>.
            </p>
          </li>
        </ul>
        <p class="mt-4 text-sm leading-6 text-ink-500">
          זה סיכום של הסעיפים, לא ייעוץ משפטי. Formy לא בודקת אם עסקה מסוימת עומדת בהם.
        </p>
      </section>

      <section
        v-if="guide.faqs.length"
        class="mt-14"
        aria-labelledby="hub-faq-heading"
      >
        <h2
          id="hub-faq-heading"
          class="text-xl font-bold tracking-tight text-ink-900 sm:text-2xl"
        >
          שאלות נפוצות
        </h2>
        <dl class="mt-6 space-y-5">
          <div
            v-for="(faq, index) in guide.faqs"
            :key="`faq-${index}`"
            class="rounded-2xl border border-ink-100 bg-white p-5"
          >
            <dt class="text-base font-semibold text-ink-900">
              {{ faq.question }}
            </dt>
            <dd class="mt-2 text-base leading-7 text-ink-600">
              {{ faq.answer }}
            </dd>
          </div>
        </dl>
      </section>

      <section
        v-if="guide.related.length"
        class="mt-14"
        aria-labelledby="hub-related-heading"
      >
        <h2
          id="hub-related-heading"
          class="text-xl font-bold tracking-tight text-ink-900 sm:text-2xl"
        >
          להמשך הדרך
        </h2>
        <ul class="mt-5 grid gap-3 sm:grid-cols-2">
          <li
            v-for="link in guide.related"
            :key="link.to"
          >
            <NuxtLink
              :to="link.to"
              class="block h-full rounded-xl border border-ink-100 bg-white px-4 py-3 transition hover:border-brand-300 hover:bg-brand-50"
            >
              <span class="block text-sm font-semibold text-ink-900">{{ link.label }}</span>
              <span
                v-if="link.description"
                class="mt-1 block text-sm leading-6 text-ink-600"
              >{{ link.description }}</span>
            </NuxtLink>
          </li>
        </ul>
      </section>

      <ContentProvenanceNote
        byline
        class="mt-14 text-ink-500"
        :last-verified="guide.lastVerified"
      />
    </div>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import ContentProvenanceNote from '~/components/global/ContentProvenanceNote.vue'
import { templateMediaConfig, templatePosterUrls } from '~/lib/templates/template-media.js'
import { videosAiDisclosure } from '~/lib/seo/ai-media.js'

const props = defineProps({
  // The view model of lib/templates/industry-hub-guide.js (loadIndustryHubGuide).
  guide: { type: Object, required: true },
})

// The template videos have a synthetic narrator, and those not yet re-cut
// screen-only also generated opening and closing scenes (lib/seo/ai-media.js).
// The posters link to the players, which carry the full disclosure; this says
// it here too, true of every video in the list.
const videoDisclosure = computed(() => videosAiDisclosure(props.guide.videos))

const mediaConfig = templateMediaConfig(useRuntimeConfig())
const videoCards = computed(() => props.guide.videos.map((video) => ({
  ...video,
  posterUrls: templatePosterUrls(video.poster, mediaConfig),
})))
</script>
