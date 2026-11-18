<template>
  <div class="min-h-full bg-surface text-ink-800">
    <section class="border-b border-ink-100 bg-gradient-to-b from-white to-surface-sunken/70 px-5 pb-10 pt-8 sm:px-6 sm:pb-12 sm:pt-12 lg:px-10">
      <div class="mx-auto max-w-5xl">
        <nav
          aria-label="Breadcrumb"
          class="text-sm text-ink-600"
        >
          <ol class="flex flex-wrap items-center gap-x-2">
            <li>
              <NuxtLink
                to="/"
                class="inline-flex min-h-11 items-center hover:text-brand-700"
              >
                Formy
              </NuxtLink>
            </li>
            <li aria-hidden="true">
              /
            </li>
            <li>
              <NuxtLink
                :to="DEVELOPERS_PATH"
                class="inline-flex min-h-11 items-center hover:text-brand-700"
              >
                {{ DEVELOPERS_HUB_NAME }}
              </NuxtLink>
            </li>
            <li aria-hidden="true">
              /
            </li>
            <li
              aria-current="page"
              class="font-semibold text-ink-700"
            >
              {{ doc.breadcrumb }}
            </li>
          </ol>
        </nav>
        <p class="mt-3 text-xs font-semibold uppercase tracking-wide text-brand-700">
          {{ DEVELOPERS_HUB_NAME }} · {{ doc.eyebrow }}
        </p>
        <h1 class="mt-2 text-balance text-3xl font-bold tracking-tight text-ink-950 sm:text-4xl">
          {{ doc.title }}
        </h1>
        <div
          class="mt-5 max-w-3xl space-y-3 text-base leading-8 text-ink-800 sm:text-lg"
          data-testid="developer-doc-answer"
        >
          <DevRichText
            v-for="(paragraph, index) in body.answer"
            :key="index"
            :text="paragraph"
            tag="p"
          />
        </div>
        <dl class="mt-6 grid max-w-4xl gap-x-6 gap-y-3 rounded-lg border border-ink-100 bg-white p-5 text-sm sm:grid-cols-2">
          <div
            v-for="fact in body.facts"
            :key="fact.term"
            class="flex flex-col gap-0.5"
          >
            <dt class="font-semibold text-ink-950">
              {{ fact.term }}
            </dt>
            <DevRichText
              :text="fact.detail"
              tag="dd"
              class="leading-6 text-ink-700"
            />
          </div>
        </dl>
        <div class="mt-6 flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-ink-600">
          <span
            class="inline-flex items-center gap-2"
            data-testid="developer-doc-byline"
          >
            <picture class="flex shrink-0">
              <source
                :srcset="publicAssetUrl(author.photo.avatarWebp)"
                type="image/webp"
              >
              <img
                :src="publicAssetUrl(author.photo.avatarJpg)"
                alt=""
                width="24"
                height="24"
                class="h-6 w-6 rounded-full object-cover"
                decoding="async"
                fetchpriority="low"
              >
            </picture>
            <span>
              By
              <NuxtLink
                :to="author.path"
                rel="author"
                class="font-semibold text-ink-800 underline-offset-4 hover:text-brand-700 hover:underline"
              >{{ authorName }}</NuxtLink>, {{ authorRole }}
            </span>
          </span>
          <span aria-hidden="true">•</span>
          <span>Published <time :datetime="doc.publishedAt">{{ publishedLabel }}</time></span>
          <span aria-hidden="true">•</span>
          <span>Updated <time :datetime="doc.updatedAt">{{ updatedLabel }}</time></span>
        </div>
        <ContentProvenanceNote
          :last-verified="doc.provenance.lastVerified"
          :author="doc.provenance.author"
          locale="en"
          class="mt-3 text-ink-500"
        />
      </div>
    </section>

    <div class="mx-auto max-w-5xl px-5 py-10 sm:px-6 lg:flex lg:gap-10 lg:px-10">
      <nav
        aria-labelledby="dev-toc-heading"
        class="mb-8 shrink-0 lg:sticky lg:top-24 lg:mb-0 lg:w-56 lg:self-start"
      >
        <h2
          id="dev-toc-heading"
          class="text-sm font-bold text-ink-950"
        >
          On this page
        </h2>
        <ul class="mt-3 space-y-1 text-sm">
          <li
            v-for="item in toc"
            :key="item.id"
          >
            <a
              :href="`#${item.id}`"
              class="inline-flex min-h-9 items-center text-ink-700 hover:text-brand-700 hover:underline"
            >{{ item.label }}</a>
          </li>
        </ul>
      </nav>

      <article class="min-w-0 flex-1">
        <section
          v-for="section in body.sections"
          :id="section.id"
          :key="section.id"
          class="scroll-mt-24 border-b border-ink-100 pb-10 pt-2 last:border-b-0"
          :aria-labelledby="`${section.id}-heading`"
        >
          <h2
            :id="`${section.id}-heading`"
            class="mb-4 text-2xl font-bold text-ink-950"
          >
            {{ section.heading }}
          </h2>
          <DevBlocks :blocks="section.blocks" />
        </section>

        <section
          id="faq"
          class="scroll-mt-24 pt-8"
          aria-labelledby="faq-heading"
        >
          <h2
            id="faq-heading"
            class="text-2xl font-bold text-ink-950"
          >
            Questions developers ask
          </h2>
          <div class="mt-4 divide-y divide-ink-200">
            <div
              v-for="item in body.faq"
              :key="item.question"
              class="py-5"
            >
              <h3 class="text-lg font-bold text-ink-950">
                {{ item.question }}
              </h3>
              <DevRichText
                :text="item.answer"
                tag="p"
                class="mt-2 leading-7 text-ink-700"
              />
            </div>
          </div>
        </section>

        <section
          class="mt-10 rounded-lg border border-ink-100 bg-white p-6"
          aria-labelledby="related-heading"
        >
          <h2
            id="related-heading"
            class="text-lg font-bold text-ink-950"
          >
            Related
          </h2>
          <ul class="mt-3 space-y-3">
            <li
              v-for="item in body.related"
              :key="item.to"
              class="leading-6"
            >
              <NuxtLink
                :to="item.to"
                class="font-semibold text-brand-700 underline decoration-brand-300 underline-offset-2 hover:text-brand-800"
              >
                {{ item.label }}
              </NuxtLink>
              <span class="text-ink-700">: {{ item.text }}</span>
            </li>
          </ul>
          <p class="mt-4 text-sm text-ink-600">
            Every page of the docs is listed in
            <NuxtLink
              :to="DEVELOPERS_PATH"
              class="font-semibold text-brand-700 underline decoration-brand-300 underline-offset-2 hover:text-brand-800"
            >
              Formy developer docs
            </NuxtLink>.
          </p>
        </section>

        <section
          class="mt-10 rounded-lg border border-ink-100 bg-white px-6 py-8 text-center shadow-sm"
          aria-labelledby="dev-cta-heading"
        >
          <h2
            id="dev-cta-heading"
            class="text-xl font-bold text-ink-950"
          >
            {{ shouldGoDashboard ? 'Continue in Formy' : 'Try it on a free account' }}
          </h2>
          <p class="mx-auto mt-2 max-w-xl text-sm leading-6 text-ink-600">
            {{ shouldGoDashboard ? cta.signedInText : 'Every plan includes the API, webhooks, the embed SDK and the MCP server, Free included.' }}
          </p>
          <NuxtLink
            :to="cta.to"
            class="mt-5 inline-flex min-h-11 items-center justify-center rounded-full bg-brand-gradient-strong px-6 py-3 text-sm font-semibold text-white shadow-glow-brand t-fast hover:brightness-105"
          >
            {{ cta.label }}
          </NuxtLink>
        </section>
      </article>
    </div>
  </div>
</template>

<script setup>
import { computed, shallowRef } from 'vue'
import { importDuringHydration } from '~/lib/browser/hydration-import.js'
import ContentProvenanceNote from '~/components/global/ContentProvenanceNote.vue'
import DevBlocks from '~/components/pages/developers/DevBlocks.vue'
import DevRichText from '~/components/pages/developers/DevRichText.vue'
import {
  DEVELOPERS_HUB_NAME,
  DEVELOPERS_PATH,
  developerDocPath,
  developerDocRef,
  getDeveloperDoc,
} from '~/data/developers/catalog.js'
import { developerRichTextPlain } from '~/lib/developers/rich-text.js'
import { developerBodyFigures } from '~/lib/developers/body-figures.js'
import { authorPersonJsonLd, getAuthor } from '~/data/authors.js'
import { englishDateLabel } from '~/lib/seo/content-provenance-note.js'

definePageMeta({
  layout: 'developers',
  middleware: ['root-redirect', 'self-hosted'],
})

defineRouteRules({
  swr: 3600,
})

// Each page's body is its own chunk, loaded only for its own page.
const bodies = import.meta.glob('../../data/developers/pages/*.js', { import: 'default' })

const route = useRoute()
const runtimeConfig = useRuntimeConfig()
const publicAssetUrl = usePublicAssetUrl()
const slug = Array.isArray(route.params.slug) ? route.params.slug[0] : route.params.slug
const doc = getDeveloperDoc(slug)
const loadBody = doc ? bodies[`../../data/developers/pages/${doc.slug}.js`] : null

if (!doc || !loadBody) {
  throw createError({ statusCode: 404, statusMessage: 'Page not found' })
}

const author = getAuthor(doc.provenance.author)
const authorName = author.alternateName || author.name
const authorRole = `${author.jobTitle} of Formy`
const path = developerDocPath(doc.slug)
const seoOrigin = computed(() => String(runtimeConfig.public.appUrl || '').replace(/\/$/, ''))
const canonicalUrl = computed(() => (seoOrigin.value ? `${seoOrigin.value}${path}` : path))
const publishedLabel = englishDateLabel(doc.publishedAt)
const updatedLabel = englishDateLabel(doc.updatedAt)

// The documents are English: the whole document says so, and the layout marks
// the Hebrew navigation and footer as Hebrew.
useHead({ htmlAttrs: { lang: 'en', dir: 'ltr' } })

const { isAuthenticated, isLocalActorMode } = useCurrentActor()
const shouldGoDashboard = useMarketingCtaAuth({ isAuthenticated, isLocalActorMode })
const isSelfHosted = computed(() => !!useFeatureFlag('self_hosted', false) && !useFeatureFlag('allow_public_registration', false))
// The signup ref names the page (`developers_<slug>`), so the launch scorecard
// credits a signup to it. A signed-in reader goes where the page's next step is.
const ctaRef = developerDocRef(doc.slug)
const SIGNED_IN = {
  mcp: { to: '/settings/mcp', label: 'Open your AI connections', text: 'Connect an assistant, review what it may read, or disconnect it.' },
  embed: { to: { name: 'home' }, label: 'Go to my forms', text: 'Open a form\'s share tab to copy its embed code.' },
  prefill: { to: { name: 'home' }, label: 'Go to my forms', text: 'Open a form\'s integrations tab to copy its field IDs.' },
}
const cta = computed(() => {
  if (shouldGoDashboard.value) {
    const target = SIGNED_IN[doc.slug] ?? { to: '/home?user-settings=access-tokens', label: 'Open your API tokens', text: 'Create a token with only the abilities your integration needs.' }
    return { to: target.to, label: target.label, signedInText: target.text }
  }
  if (isSelfHosted.value) return { to: { name: 'login', query: { ref: ctaRef } }, label: 'Log in to Formy' }
  return { to: { name: 'register', query: { ref: ctaRef } }, label: 'Create a free account' }
})

// The FAQ node mirrors the visible FAQ; it is set once the body is loaded,
// below, before the head is rendered.
const loadedBody = shallowRef(null)
// The page's first screenshot, when it has one, is its representative image.
const leadFigure = computed(() => developerBodyFigures(loadedBody.value)[0] ?? null)
// The URL the page's <img> loads (the asset CDN in production), made absolute,
// so an ImageObject names the image the reader sees (docs/seo/images/README.md).
const absoluteAsset = (assetPath) => {
  const url = publicAssetUrl(assetPath)
  return /^https?:\/\//.test(url) ? url : (seoOrigin.value ? `${seoOrigin.value}${url}` : url)
}

useOpnSeoMeta({
  title: doc.metaTitle,
  description: doc.metaDescription,
  canonical: canonicalUrl,
  ogType: 'article',
  ogLocale: 'en_US',
  ogImage: '/img/social-preview.jpg',
  articlePublishedTime: doc.publishedAt,
  articleModifiedTime: doc.updatedAt,
  breadcrumbs: [
    { name: 'Formy', url: '/' },
    { name: DEVELOPERS_HUB_NAME, url: DEVELOPERS_PATH },
    { name: doc.breadcrumb, url: path },
  ],
  extraJsonLd: computed(() => [
    {
      '@context': 'https://schema.org',
      '@type': 'WebPage',
      '@id': `${canonicalUrl.value}#webpage`,
      url: canonicalUrl.value,
      name: doc.title,
      description: doc.metaDescription,
      inLanguage: 'en',
      datePublished: doc.publishedAt,
      dateModified: doc.updatedAt,
      ...(leadFigure.value
        ? {
            primaryImageOfPage: {
              '@type': 'ImageObject',
              url: absoluteAsset(leadFigure.value.jpg),
              width: leadFigure.value.width,
              height: leadFigure.value.height,
              caption: developerRichTextPlain(leadFigure.value.caption),
            },
          }
        : {}),
      mainEntity: { '@id': `${canonicalUrl.value}#article` },
      ...(seoOrigin.value ? { isPartOf: { '@id': `${seoOrigin.value}/#website` } } : {}),
    },
    {
      '@context': 'https://schema.org',
      '@type': 'TechArticle',
      '@id': `${canonicalUrl.value}#article`,
      mainEntityOfPage: { '@id': `${canonicalUrl.value}#webpage` },
      url: canonicalUrl.value,
      headline: doc.title,
      description: doc.metaDescription,
      articleSection: DEVELOPERS_HUB_NAME,
      inLanguage: 'en',
      datePublished: doc.publishedAt,
      dateModified: doc.updatedAt,
      author: authorPersonJsonLd(author, seoOrigin.value, { image: 'avatar' }),
      ...(seoOrigin.value
        ? {
            publisher: { '@id': `${seoOrigin.value}/#organization` },
            about: { '@id': `${seoOrigin.value}/#software-application` },
            isPartOf: { '@type': 'CollectionPage', '@id': `${seoOrigin.value}${DEVELOPERS_PATH}#collection`, url: `${seoOrigin.value}${DEVELOPERS_PATH}`, name: DEVELOPERS_HUB_NAME },
          }
        : { publisher: { '@type': 'Organization', name: 'Formy' } }),
    },
    ...(loadedBody.value
      ? [{
          '@context': 'https://schema.org',
          '@type': 'FAQPage',
          '@id': `${canonicalUrl.value}#faq`,
          inLanguage: 'en',
          mainEntity: loadedBody.value.faq.map((item) => ({
            '@type': 'Question',
            name: item.question,
            acceptedAnswer: { '@type': 'Answer', text: developerRichTextPlain(item.answer) },
          })),
        }]
      : []),
  ]),
})

// The body is awaited after every composable above has run. Its chunk is
// fetched while the page hydrates; see hydration-import.js.
const body = await importDuringHydration(loadBody, useNuxtApp())
loadedBody.value = body

const toc = [
  ...body.sections.map((section) => ({ id: section.id, label: section.heading })),
  { id: 'faq', label: 'Questions developers ask' },
]
</script>
