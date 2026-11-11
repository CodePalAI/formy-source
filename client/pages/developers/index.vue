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
            <li
              aria-current="page"
              class="font-semibold text-ink-700"
            >
              {{ DEVELOPERS_HUB_NAME }}
            </li>
          </ol>
        </nav>
        <h1 class="mt-3 text-balance text-3xl font-bold tracking-tight text-ink-950 sm:text-4xl lg:text-5xl">
          {{ HUB.title }}
        </h1>
        <div
          class="mt-5 max-w-3xl space-y-3 text-base leading-8 text-ink-800 sm:text-lg"
          data-testid="developers-answer"
        >
          <DevRichText
            v-for="(paragraph, index) in HUB.answer"
            :key="index"
            :text="paragraph"
            tag="p"
          />
        </div>
        <div class="mt-6 flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-ink-600">
          <span
            class="inline-flex items-center gap-2"
            data-testid="developers-byline"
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
          <span>Published <time :datetime="DEVELOPERS_PUBLISHED_AT">{{ publishedLabel }}</time></span>
        </div>
        <ContentProvenanceNote
          :last-verified="DEVELOPERS_VERIFIED_AT"
          author="tomer-gal"
          locale="en"
          class="mt-3 text-ink-500"
        />

        <section
          lang="he"
          dir="rtl"
          class="mt-8 max-w-3xl rounded-lg border border-brand-200 bg-white p-6"
          aria-labelledby="developers-he-heading"
          data-testid="developers-hebrew-intro"
        >
          <h2
            id="developers-he-heading"
            class="text-xl font-bold text-ink-950"
          >
            {{ HUB_INTRO_HE.heading }}
          </h2>
          <p
            v-for="(paragraph, index) in HUB_INTRO_HE.paragraphs"
            :key="index"
            class="mt-3 leading-7 text-ink-800"
          >
            {{ paragraph }}
          </p>
          <p class="mt-3 leading-7 text-ink-700">
            {{ HUB_INTRO_HE.noCodeLead }}
            <template
              v-for="(link, index) in HUB_INTRO_HE.noCodeLinks"
              :key="link.to"
            >
              <NuxtLink
                :to="link.to"
                class="font-semibold text-brand-700 underline decoration-brand-300 underline-offset-2 hover:text-brand-800"
              >{{ link.label }}</NuxtLink><template v-if="index < HUB_INTRO_HE.noCodeLinks.length - 1">, </template>
            </template>.
          </p>
        </section>
      </div>
    </section>

    <section
      class="px-5 py-10 sm:px-6 sm:py-12 lg:px-10"
      aria-labelledby="developers-docs-heading"
    >
      <div class="mx-auto max-w-5xl">
        <h2
          id="developers-docs-heading"
          class="text-2xl font-bold text-ink-950"
        >
          The docs
        </h2>
        <ul class="mt-6 grid gap-4 md:grid-cols-2">
          <li
            v-for="doc in developerDocs"
            :key="doc.slug"
            class="flex flex-col rounded-xl border border-ink-200 bg-white p-6 shadow-sm"
          >
            <h3 class="text-lg font-bold leading-7 text-ink-950">
              <NuxtLink
                :to="developerDocPath(doc.slug)"
                class="hover:text-brand-700 hover:underline"
              >
                {{ doc.title }}
              </NuxtLink>
            </h3>
            <p class="mt-3 flex-1 text-sm leading-6 text-ink-700">
              {{ doc.summary }}
            </p>
            <NuxtLink
              :to="developerDocPath(doc.slug)"
              class="mt-4 inline-flex min-h-11 items-center text-sm font-semibold text-brand-700 underline decoration-brand-300 underline-offset-2 hover:text-brand-800"
            >
              Read {{ doc.breadcrumb }}
            </NuxtLink>
          </li>
        </ul>
      </div>
    </section>

    <section
      class="border-t border-ink-100 bg-white px-5 py-10 sm:px-6 sm:py-12 lg:px-10"
      aria-labelledby="developers-surfaces-heading"
    >
      <div class="mx-auto max-w-5xl">
        <h2
          id="developers-surfaces-heading"
          class="text-2xl font-bold text-ink-950"
        >
          Which part to use
        </h2>
        <DevTable :table="HUB.surfaces" />
      </div>
    </section>

    <section
      class="px-5 py-10 sm:px-6 sm:py-12 lg:px-10"
      aria-labelledby="developers-quickstart-heading"
    >
      <div class="mx-auto max-w-5xl">
        <h2
          id="developers-quickstart-heading"
          class="text-2xl font-bold text-ink-950"
        >
          Quickstart: your first call
        </h2>
        <ol class="mt-4 list-decimal space-y-2 ps-6 leading-7 text-ink-800 marker:font-semibold marker:text-ink-500">
          <DevRichText
            v-for="(step, index) in HUB.quickstart"
            :key="index"
            :text="step"
            tag="li"
          />
        </ol>
        <DevCode
          :code="HUB.quickstartCode"
          lang="bash"
        />
        <h3 class="mt-8 text-lg font-bold text-ink-950">
          Conventions
        </h3>
        <ul class="mt-3 list-disc space-y-2 ps-6 leading-7 text-ink-800 marker:text-ink-400">
          <DevRichText
            v-for="(item, index) in HUB.conventions"
            :key="index"
            :text="item"
            tag="li"
          />
        </ul>
      </div>
    </section>

    <section
      class="border-t border-ink-100 bg-white px-5 py-10 sm:px-6 sm:py-12 lg:px-10"
      aria-labelledby="developers-not-heading"
    >
      <div class="mx-auto max-w-5xl">
        <h2
          id="developers-not-heading"
          class="text-2xl font-bold text-ink-950"
        >
          What is not available
        </h2>
        <ul class="mt-4 list-disc space-y-2 ps-6 leading-7 text-ink-800 marker:text-ink-400">
          <DevRichText
            v-for="(item, index) in HUB.notAvailable"
            :key="index"
            :text="item"
            tag="li"
          />
        </ul>
      </div>
    </section>

    <section
      class="px-5 py-10 sm:px-6 sm:py-12 lg:px-10"
      aria-labelledby="developers-selfhosted-heading"
    >
      <div class="mx-auto max-w-5xl">
        <h2
          id="developers-selfhosted-heading"
          class="text-2xl font-bold text-ink-950"
        >
          Self-hosted installs and formy.co.il
        </h2>
        <DevRichText
          :text="HUB.selfHosted.intro"
          tag="p"
          class="mt-4 max-w-3xl leading-7 text-ink-800"
        />
        <DevTable :table="HUB.selfHosted" />
        <DevRichText
          :text="HUB.selfHosted.outro"
          tag="p"
          class="max-w-3xl leading-7 text-ink-700"
        />
        <p class="mt-6 max-w-3xl text-sm leading-6 text-ink-600">
          {{ HUB.entity }}
        </p>
      </div>
    </section>

    <section
      class="px-5 pb-14 sm:px-6 lg:px-10"
      aria-labelledby="developers-cta-heading"
    >
      <div class="mx-auto max-w-3xl rounded-lg border border-ink-100 bg-white px-6 py-8 text-center shadow-sm">
        <h2
          id="developers-cta-heading"
          class="text-xl font-bold text-ink-950"
        >
          {{ shouldGoDashboard ? 'Create an API token' : 'Start on a free account' }}
        </h2>
        <p class="mx-auto mt-2 max-w-xl text-sm leading-6 text-ink-600">
          {{ shouldGoDashboard ? 'Give it only the abilities your integration needs.' : 'The API, webhooks, the embed SDK and the MCP server are on every plan, Free included.' }}
        </p>
        <NuxtLink
          :to="cta.to"
          class="mt-5 inline-flex min-h-11 items-center justify-center rounded-full bg-brand-gradient-strong px-6 py-3 text-sm font-semibold text-white shadow-glow-brand t-fast hover:brightness-105"
        >
          {{ cta.label }}
        </NuxtLink>
      </div>
    </section>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import ContentProvenanceNote from '~/components/global/ContentProvenanceNote.vue'
import DevCode from '~/components/pages/developers/DevCode.vue'
import DevRichText from '~/components/pages/developers/DevRichText.vue'
import DevTable from '~/components/pages/developers/DevTable.vue'
import {
  DEVELOPERS_HUB_NAME,
  DEVELOPERS_PATH,
  DEVELOPERS_PUBLISHED_AT,
  DEVELOPERS_VERIFIED_AT,
  developerDocPath,
  developerDocs,
} from '~/data/developers/catalog.js'
import { HUB, HUB_INTRO_HE } from '~/data/developers/hub.js'
import { TOMER_GAL, authorPersonJsonLd } from '~/data/authors.js'
import { englishDateLabel } from '~/lib/seo/content-provenance-note.js'

definePageMeta({
  layout: 'developers',
  middleware: ['root-redirect', 'self-hosted'],
})

defineRouteRules({
  swr: 3600,
})

// The docs are English: the whole document says so, and the layout and the
// introduction mark their Hebrew parts as Hebrew.
useHead({ htmlAttrs: { lang: 'en', dir: 'ltr' } })

const runtimeConfig = useRuntimeConfig()
const publicAssetUrl = usePublicAssetUrl()
const seoOrigin = computed(() => String(runtimeConfig.public.appUrl || '').replace(/\/$/, ''))
const canonicalUrl = computed(() => (seoOrigin.value ? `${seoOrigin.value}${DEVELOPERS_PATH}` : DEVELOPERS_PATH))
const author = TOMER_GAL
const authorName = author.alternateName || author.name
const authorRole = `${author.jobTitle} of Formy`
const publishedLabel = englishDateLabel(DEVELOPERS_PUBLISHED_AT)

const { isAuthenticated, isLocalActorMode } = useCurrentActor()
const shouldGoDashboard = useMarketingCtaAuth({ isAuthenticated, isLocalActorMode })
const isSelfHosted = computed(() => !!useFeatureFlag('self_hosted', false) && !useFeatureFlag('allow_public_registration', false))
const cta = computed(() => {
  if (shouldGoDashboard.value) return { to: '/home?user-settings=access-tokens', label: 'Open your API tokens' }
  if (isSelfHosted.value) return { to: { name: 'login', query: { ref: 'developers' } }, label: 'Log in to Formy' }
  return { to: { name: 'register', query: { ref: 'developers' } }, label: 'Create a free account' }
})

const seoTitle = 'Developer docs: API, webhooks, embed SDK and MCP | Formy'
const seoDescription = 'Formy\'s developer docs: the REST API and its tokens, signed webhooks, the embed SDK, prefill links, signing requests and the read-only MCP server. On every plan, Free included.'

useOpnSeoMeta({
  title: seoTitle,
  description: seoDescription,
  canonical: canonicalUrl,
  ogLocale: 'en_US',
  ogImage: '/img/social-preview.jpg',
  breadcrumbs: [
    { name: 'Formy', url: '/' },
    { name: DEVELOPERS_HUB_NAME, url: DEVELOPERS_PATH },
  ],
  extraJsonLd: computed(() => [
    {
      '@context': 'https://schema.org',
      '@type': 'CollectionPage',
      '@id': `${canonicalUrl.value}#collection`,
      url: canonicalUrl.value,
      name: HUB.title,
      description: seoDescription,
      inLanguage: 'en',
      datePublished: DEVELOPERS_PUBLISHED_AT,
      author: authorPersonJsonLd(author, seoOrigin.value, { image: 'avatar' }),
      ...(seoOrigin.value
        ? {
            isPartOf: { '@id': `${seoOrigin.value}/#website` },
            publisher: { '@id': `${seoOrigin.value}/#organization` },
            about: { '@id': `${seoOrigin.value}/#software-application` },
          }
        : {}),
      mainEntity: {
        '@type': 'ItemList',
        numberOfItems: developerDocs.length,
        itemListElement: developerDocs.map((doc, index) => ({
          '@type': 'ListItem',
          position: index + 1,
          name: doc.title,
          url: seoOrigin.value ? `${seoOrigin.value}${developerDocPath(doc.slug)}` : developerDocPath(doc.slug),
        })),
      },
    },
  ]),
})
</script>
