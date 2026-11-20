<template>
  <div
    dir="rtl"
    class="min-h-full bg-surface text-ink-800"
  >
    <article>
      <header class="border-b border-ink-100 bg-gradient-to-b from-white to-surface-sunken/70 px-5 pb-10 pt-8 sm:px-6 sm:pb-12 sm:pt-10 lg:px-10">
        <div class="mx-auto max-w-3xl">
          <nav
            aria-label="פירורי לחם"
            class="text-sm text-ink-600"
          >
            <ol class="flex flex-wrap items-center gap-x-2">
              <li>
                <NuxtLink
                  to="/"
                  class="inline-flex min-h-11 items-center hover:text-brand-700"
                >
                  בית
                </NuxtLink>
              </li>
              <li aria-hidden="true">
                /
              </li>
              <li>
                <NuxtLink
                  :to="GUIDES_PATH"
                  class="inline-flex min-h-11 items-center hover:text-brand-700"
                >
                  {{ GUIDES_HUB_NAME }}
                </NuxtLink>
              </li>
              <li aria-hidden="true">
                /
              </li>
              <li
                aria-current="page"
                class="font-semibold text-ink-700"
              >
                {{ guide.breadcrumb }}
              </li>
            </ol>
          </nav>

          <p class="mt-4 text-sm font-semibold text-brand-700">
            {{ guide.eyebrow }}
          </p>
          <h1 class="mt-2 text-balance text-3xl font-bold tracking-tight text-ink-950 sm:text-4xl">
            {{ guide.title }}
          </h1>

          <div
            class="mt-5 space-y-3 text-base leading-8 text-ink-700 sm:text-lg"
            data-testid="guide-answer"
          >
            <GuideRichText
              v-for="paragraph in body.answer"
              :key="paragraph"
              :text="paragraph"
              tag="p"
            />
          </div>

          <dl class="mt-6 grid gap-3 sm:grid-cols-2">
            <div
              v-for="fact in body.facts"
              :key="fact.term"
              class="rounded-lg border border-ink-100 bg-white p-4"
            >
              <dt class="text-xs font-semibold text-ink-500">
                {{ fact.term }}
              </dt>
              <GuideRichText
                :text="fact.detail"
                tag="dd"
                class="mt-1 text-sm leading-6 text-ink-800"
              />
            </div>
          </dl>

          <div class="mt-6 flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-ink-600">
            <span
              class="inline-flex items-center gap-2"
              data-testid="guide-byline"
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
                מאת
                <NuxtLink
                  :to="author.path"
                  rel="author"
                  class="font-semibold text-ink-800 underline-offset-4 hover:text-brand-700 hover:underline"
                >{{ author.name }}</NuxtLink>, {{ author.role }}
              </span>
            </span>
            <span aria-hidden="true">•</span>
            <span>פורסם ב-<time :datetime="guide.publishedAt">{{ publishedLabel }}</time></span>
            <template v-if="guide.updatedAt !== guide.publishedAt">
              <span aria-hidden="true">•</span>
              <span>עודכן ב-<time :datetime="guide.updatedAt">{{ updatedLabel }}</time></span>
            </template>
          </div>
          <ContentProvenanceNote
            :last-verified="guide.provenance.lastVerified"
            :author="guide.provenance.author"
            :extra="GUIDES_SCREENSHOT_NOTE"
            class="mt-3 text-ink-500"
          />

          <nav
            aria-labelledby="guide-toc-title"
            class="mt-8 rounded-lg border border-ink-100 bg-white p-4"
          >
            <h2
              id="guide-toc-title"
              class="text-sm font-semibold text-ink-700"
            >
              בעמוד הזה
            </h2>
            <ol class="mt-2 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
              <li
                v-for="item in toc"
                :key="item.id"
              >
                <a
                  :href="`#${item.id}`"
                  class="inline-flex min-h-9 items-center text-brand-700 underline-offset-4 hover:underline"
                >{{ item.label }}</a>
              </li>
            </ol>
          </nav>
        </div>
      </header>

      <div class="px-5 py-10 sm:px-6 sm:py-12 lg:px-10">
        <div class="mx-auto max-w-3xl space-y-14">
          <section
            id="chain"
            aria-labelledby="guide-chain"
            class="scroll-mt-24"
          >
            <h2
              id="guide-chain"
              class="text-2xl font-bold text-ink-950"
            >
              {{ body.chain.title }}
            </h2>
            <GuideRichText
              :text="body.chain.intro"
              tag="p"
              class="mt-4 leading-7 text-ink-700"
            />
            <GuideTable
              :table="body.chain.table"
              class="mt-5"
            />
            <GuideFigure
              v-if="body.chain.figure"
              :name="body.chain.figure"
            />
          </section>

          <section
            id="before"
            aria-labelledby="guide-before"
            class="scroll-mt-24"
          >
            <h2
              id="guide-before"
              class="text-2xl font-bold text-ink-950"
            >
              {{ body.before.title }}
            </h2>
            <div class="mt-4 space-y-3 leading-7 text-ink-700">
              <GuideRichText
                v-for="paragraph in body.before.paragraphs"
                :key="paragraph"
                :text="paragraph"
                tag="p"
              />
            </div>
            <ul
              v-if="body.before.list"
              class="mt-4 list-disc space-y-2 ps-6 leading-7 text-ink-700 marker:text-ink-400"
            >
              <GuideRichText
                v-for="item in body.before.list"
                :key="item"
                :text="item"
                tag="li"
              />
            </ul>
            <GuideTable
              v-if="body.before.table"
              :table="body.before.table"
              class="mt-5"
            />
          </section>

          <section
            id="steps"
            aria-labelledby="guide-steps"
            class="scroll-mt-24"
          >
            <h2
              id="guide-steps"
              class="text-2xl font-bold text-ink-950"
            >
              {{ body.stagesTitle }}
            </h2>
            <ol class="mt-6 space-y-8">
              <li
                v-for="(stage, index) in body.stages"
                :id="`stage-${stage.id}`"
                :key="stage.id"
                class="scroll-mt-24 rounded-xl border border-ink-200 bg-white p-5 sm:p-6"
              >
                <h3 class="flex items-start gap-3 text-xl font-bold text-ink-950">
                  <span
                    class="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-50 text-sm font-bold text-brand-700"
                    aria-hidden="true"
                  >{{ index + 1 }}</span>
                  <span>{{ stage.title }}</span>
                </h3>
                <GuideRichText
                  :text="stage.summary"
                  tag="p"
                  class="mt-3 leading-7 text-ink-800"
                />
                <ol
                  v-if="stage.steps"
                  class="mt-4 list-decimal space-y-2 ps-6 leading-7 text-ink-700 marker:font-semibold marker:text-ink-500"
                >
                  <GuideRichText
                    v-for="step in stage.steps"
                    :key="step"
                    :text="step"
                    tag="li"
                  />
                </ol>
                <GuideTable
                  v-if="stage.table"
                  :table="stage.table"
                  class="mt-5"
                />
                <div
                  v-if="stage.notes"
                  class="mt-4 space-y-2 rounded-md bg-surface-muted px-4 py-3 text-sm leading-6 text-ink-700"
                >
                  <GuideRichText
                    v-for="note in stage.notes"
                    :key="note"
                    :text="note"
                    tag="p"
                  />
                </div>
                <GuideFigure
                  v-for="figure in stage.figures || []"
                  :key="figure"
                  :name="figure"
                />
                <HelpArticleCallout
                  v-if="stage.help"
                  :to="stage.help"
                  lead="איך עושים את זה במסך, שלב אחר שלב, במרכז העזרה:"
                  class="text-sm leading-6"
                />
              </li>
            </ol>
          </section>

          <section
            id="where"
            aria-labelledby="guide-where"
            class="scroll-mt-24"
          >
            <h2
              id="guide-where"
              class="text-2xl font-bold text-ink-950"
            >
              {{ body.where.title }}
            </h2>
            <GuideRichText
              :text="body.where.intro"
              tag="p"
              class="mt-4 leading-7 text-ink-700"
            />
            <GuideTable
              :table="body.where.table"
              class="mt-5"
            />
            <div
              v-if="body.where.notes"
              class="mt-4 space-y-2 leading-7 text-ink-700"
            >
              <GuideRichText
                v-for="note in body.where.notes"
                :key="note"
                :text="note"
                tag="p"
              />
            </div>
          </section>

          <section
            id="plans"
            aria-labelledby="guide-plans"
            class="scroll-mt-24"
          >
            <h2
              id="guide-plans"
              class="text-2xl font-bold text-ink-950"
            >
              {{ body.plans.title }}
            </h2>
            <GuideRichText
              :text="body.plans.intro"
              tag="p"
              class="mt-4 leading-7 text-ink-700"
            />
            <GuideTable
              :table="body.plans.table"
              class="mt-5"
            />
            <p class="mt-2 text-xs text-ink-500">
              נכון ל-<time :datetime="guide.provenance.lastVerified">{{ verifiedLabel }}</time>, לפי מטריצת המסלולים של Formy. המחירים המלאים ב<NuxtLink
                to="/pricing"
                class="font-semibold text-brand-700 underline underline-offset-2"
              >עמוד המחירים</NuxtLink>.
            </p>
            <div
              v-if="body.plans.notes"
              class="mt-4 space-y-2 leading-7 text-ink-700"
            >
              <GuideRichText
                v-for="note in body.plans.notes"
                :key="note"
                :text="note"
                tag="p"
              />
            </div>
          </section>

          <section
            id="cannot"
            aria-labelledby="guide-cannot"
            class="scroll-mt-24"
          >
            <h2
              id="guide-cannot"
              class="text-2xl font-bold text-ink-950"
            >
              {{ body.cannotTitle }}
            </h2>
            <ul class="mt-4 list-disc space-y-2 ps-6 leading-7 text-ink-700 marker:text-ink-400">
              <GuideRichText
                v-for="item in body.cannot"
                :key="item"
                :text="item"
                tag="li"
              />
            </ul>
          </section>

          <section
            id="templates"
            aria-labelledby="guide-templates"
            class="scroll-mt-24"
          >
            <h2
              id="guide-templates"
              class="text-2xl font-bold text-ink-950"
            >
              תבניות שמתחילים מהן
            </h2>
            <GuideRichText
              :text="body.templatesIntro"
              tag="p"
              class="mt-4 leading-7 text-ink-700"
            />
            <ul class="mt-5 grid gap-3 sm:grid-cols-2">
              <li
                v-for="template in body.templates"
                :key="template.slug"
                class="flex flex-col rounded-lg border border-ink-100 bg-white p-4"
              >
                <NuxtLink
                  :to="`/templates/${template.slug}`"
                  class="font-semibold text-brand-700 underline decoration-brand-300 underline-offset-2 hover:text-brand-800"
                >
                  {{ template.title }}
                </NuxtLink>
                <GuideRichText
                  :text="template.role"
                  tag="p"
                  class="mt-2 text-sm leading-6 text-ink-700"
                />
              </li>
            </ul>
          </section>

          <section
            id="faq"
            aria-labelledby="guide-faq"
            class="scroll-mt-24"
          >
            <h2
              id="guide-faq"
              class="text-2xl font-bold text-ink-950"
            >
              שאלות נפוצות
            </h2>
            <dl class="mt-6 divide-y divide-ink-100 rounded-lg border border-ink-200 bg-white">
              <div
                v-for="item in body.faq"
                :key="item.question"
                class="p-5"
              >
                <dt class="font-bold text-ink-950">
                  {{ item.question }}
                </dt>
                <GuideRichText
                  :text="item.answer"
                  tag="dd"
                  class="mt-2 leading-7 text-ink-700"
                />
              </div>
            </dl>
          </section>

          <section
            v-if="body.sources?.length"
            id="sources"
            aria-labelledby="guide-sources"
            class="scroll-mt-24"
          >
            <h2
              id="guide-sources"
              class="text-2xl font-bold text-ink-950"
            >
              מקורות רשמיים
            </h2>
            <ul class="mt-4 space-y-3 text-sm leading-6 text-ink-700">
              <li
                v-for="source in body.sources"
                :key="source.url"
              >
                <a
                  :href="source.url"
                  target="_blank"
                  rel="noopener noreferrer"
                  class="font-semibold text-brand-700 underline decoration-brand-300 underline-offset-2 hover:text-brand-800"
                >{{ source.label }}</a>
                <span class="text-ink-600">. {{ source.note }}</span>
              </li>
            </ul>
          </section>

          <section
            v-if="body.productSources?.items?.length"
            id="product-sources"
            aria-labelledby="guide-product-sources"
            class="scroll-mt-24"
          >
            <h2
              id="guide-product-sources"
              class="text-2xl font-bold text-ink-950"
            >
              {{ body.productSources.title }}
            </h2>
            <p
              v-if="body.productSources.intro"
              class="mt-2 leading-7 text-ink-700"
            >
              {{ body.productSources.intro }}
            </p>
            <ul class="mt-4 space-y-3 text-sm leading-6 text-ink-700">
              <li
                v-for="source in body.productSources.items"
                :key="source.url"
              >
                <a
                  :href="source.url"
                  target="_blank"
                  rel="noopener noreferrer"
                  class="font-semibold text-brand-700 underline decoration-brand-300 underline-offset-2 hover:text-brand-800"
                >{{ source.label }}</a>
                <span class="text-ink-600">. {{ source.note }}</span>
              </li>
            </ul>
          </section>

          <SigningReportMention
            v-if="aboutSigning"
            :prefer="['finding-time-to-sign', 'finding-mobile']"
          />

          <section
            id="related"
            aria-labelledby="guide-related"
            class="scroll-mt-24"
          >
            <h2
              id="guide-related"
              class="text-2xl font-bold text-ink-950"
            >
              להמשך קריאה
            </h2>
            <ul class="mt-5 grid gap-3 sm:grid-cols-2">
              <li
                v-for="link in body.related"
                :key="link.to"
              >
                <NuxtLink
                  :to="link.to"
                  class="block h-full rounded-lg border border-ink-100 bg-white p-4 text-sm font-semibold text-ink-800 t-fast hover:border-brand-200 hover:text-brand-700"
                >
                  {{ link.label }}
                </NuxtLink>
              </li>
            </ul>
          </section>

          <section
            class="rounded-lg border border-ink-100 bg-white px-6 py-8 text-center shadow-sm"
            aria-labelledby="guide-cta"
          >
            <h2
              id="guide-cta"
              class="text-xl font-bold text-ink-950"
            >
              {{ shouldGoDashboard ? 'ממשיכים ב-Formy' : 'מתחילים מהתבנית הראשונה בתהליך' }}
            </h2>
            <p class="mx-auto mt-2 max-w-xl text-sm leading-6 text-ink-600">
              {{ shouldGoDashboard ? guide.cta.signedIn : guide.cta.anonymous }}
            </p>
            <NuxtLink
              :to="cta.to"
              class="mt-5 inline-flex min-h-11 items-center justify-center rounded-full bg-brand-gradient-strong px-6 py-3 text-sm font-semibold text-white shadow-glow-brand t-fast hover:brightness-105"
            >
              {{ cta.label }}
            </NuxtLink>
          </section>

          <p class="text-sm leading-6 text-ink-600">
            משהו כאן כבר לא תואם למה שאתם רואים במוצר? כתבו ל-<a
              href="mailto:support@formy.co.il"
              class="font-semibold text-brand-700 underline underline-offset-2"
              dir="ltr"
            >support@formy.co.il</a>, ונבדוק. <NuxtLink
              :to="GUIDES_PATH"
              class="font-semibold text-brand-700 underline underline-offset-2"
            >לכל מדריכי התהליך</NuxtLink>
          </p>
        </div>
      </div>
    </article>
  </div>
</template>

<script setup>
import { computed, shallowRef } from 'vue'
import { importDuringHydration } from '~/lib/browser/hydration-import.js'
import GuideRichText from '~/components/pages/guides/GuideRichText.vue'
import GuideTable from '~/components/pages/guides/GuideTable.vue'
import GuideFigure from '~/components/pages/guides/GuideFigure.vue'
import HelpArticleCallout from '~/components/pages/help/HelpArticleCallout.vue'
import ContentProvenanceNote from '~/components/global/ContentProvenanceNote.vue'
import SigningReportMention from '~/components/pages/reports/SigningReportMention.vue'
import {
  GUIDES_HUB_NAME,
  GUIDES_PATH,
  GUIDES_SCREENSHOT_NOTE,
  getGuide,
  guidePath,
  guideRef,
} from '~/data/guides/catalog.js'
import { guideFigure } from '~/data/guides/figures.js'
import { guideLabel } from '~/data/guides/ui-labels.js'
import { helpRichTextPlain } from '~/lib/help/rich-text.js'
import { authorPersonJsonLd, getAuthor } from '~/data/authors.js'
import { hebrewDateLabel } from '~/lib/seo/content-provenance-note.js'

definePageMeta({
  middleware: ['root-redirect', 'self-hosted'],
})

defineRouteRules({
  swr: 3600,
})

// Each guide's body is its own chunk, loaded only for its own page.
const bodies = import.meta.glob('../../data/guides/bodies/*.js', { import: 'default' })

const route = useRoute()
const runtimeConfig = useRuntimeConfig()
const publicAssetUrl = usePublicAssetUrl()
const slug = Array.isArray(route.params.slug) ? route.params.slug[0] : route.params.slug
const guide = getGuide(slug)
// A guide whose process collects signatures links the signing data report,
// once one is published (the component renders nothing until then).
const aboutSigning = ['signature-field', 'signing-flow'].some((id) => guide?.provenance?.capabilities?.includes(id))
const loadBody = guide ? bodies[`../../data/guides/bodies/${guide.slug}.js`] : null

if (!guide || !loadBody) {
  throw createError({ statusCode: 404, statusMessage: 'המדריך לא נמצא' })
}

const author = getAuthor(guide.provenance.author)
const path = guidePath(guide.slug)
const seoOrigin = computed(() => String(runtimeConfig.public.appUrl || '').replace(/\/$/, ''))
const canonicalUrl = computed(() => (seoOrigin.value ? `${seoOrigin.value}${path}` : path))
const publishedLabel = hebrewDateLabel(guide.publishedAt)
const updatedLabel = hebrewDateLabel(guide.updatedAt)
const verifiedLabel = hebrewDateLabel(guide.provenance.lastVerified)

const toc = [
  { id: 'chain', label: 'התהליך במבט אחד' },
  { id: 'before', label: 'לפני שמתחילים' },
  { id: 'steps', label: 'שלב אחר שלב' },
  { id: 'where', label: 'מה נשמר איפה' },
  { id: 'plans', label: 'מסלולים ועלות' },
  { id: 'cannot', label: 'מה התהליך לא עושה' },
  { id: 'templates', label: 'תבניות' },
  { id: 'faq', label: 'שאלות נפוצות' },
]

const { isAuthenticated, isLocalActorMode } = useCurrentActor()
const shouldGoDashboard = useMarketingCtaAuth({ isAuthenticated, isLocalActorMode })
const isSelfHosted = computed(() => !!useFeatureFlag('self_hosted', false) && !useFeatureFlag('allow_public_registration', false))
// The CTA opens the guide's first template and names the guide in its ref
// (`guides_<slug>`), so the launch scorecard credits the signup to this page.
const ctaRef = guideRef(guide.slug)
const cta = computed(() => {
  const query = { template: guide.cta.template, ref: ctaRef }
  if (shouldGoDashboard.value) return { to: { name: 'forms-create', query }, label: guide.cta.label }
  if (isSelfHosted.value) return { to: { name: 'login', query }, label: 'כניסה ל-Formy' }
  return { to: { name: 'register', query }, label: 'פתיחת חשבון בחינם והתחלה מהתבנית' }
})

const plain = (text) => helpRichTextPlain(text, (key) => guideLabel(key) ?? key)
// The URL the page's <img> loads (the asset CDN in production), made absolute,
// so an ImageObject names the image the reader sees (docs/seo/images/README.md).
const absoluteAsset = (assetPath) => {
  const url = publicAssetUrl(assetPath)
  return /^https?:\/\//.test(url) ? url : (seoOrigin.value ? `${seoOrigin.value}${url}` : url)
}
const lead = guideFigure(guide.primaryFigure)
const leadImage = computed(() => ({
  '@type': 'ImageObject',
  url: absoluteAsset(lead.jpg),
  width: lead.width,
  height: lead.height,
  caption: lead.caption,
}))

// The HowTo and FAQ nodes are built from the same body the page shows. It is
// set once loaded, below, before the head is rendered.
const loadedBody = shallowRef(null)

useOpnSeoMeta({
  title: guide.metaTitle,
  description: guide.metaDescription,
  canonical: canonicalUrl,
  ogType: 'article',
  ogLocale: 'he_IL',
  ogImage: '/img/social-preview.jpg',
  articlePublishedTime: guide.publishedAt,
  articleModifiedTime: guide.updatedAt,
  breadcrumbs: [
    { name: 'בית', url: '/' },
    { name: GUIDES_HUB_NAME, url: GUIDES_PATH },
    { name: guide.breadcrumb, url: path },
  ],
  extraJsonLd: computed(() => [
    {
      '@context': 'https://schema.org',
      '@type': 'WebPage',
      '@id': `${canonicalUrl.value}#webpage`,
      url: canonicalUrl.value,
      name: guide.metaTitle,
      description: guide.metaDescription,
      inLanguage: 'he-IL',
      datePublished: guide.publishedAt,
      dateModified: guide.updatedAt,
      primaryImageOfPage: leadImage.value,
      mainEntity: { '@id': `${canonicalUrl.value}#article` },
      ...(seoOrigin.value ? { isPartOf: { '@id': `${seoOrigin.value}/#website` } } : {}),
    },
    {
      '@context': 'https://schema.org',
      '@type': 'Article',
      '@id': `${canonicalUrl.value}#article`,
      mainEntityOfPage: { '@id': `${canonicalUrl.value}#webpage` },
      url: canonicalUrl.value,
      headline: guide.title,
      description: guide.metaDescription,
      articleSection: GUIDES_HUB_NAME,
      inLanguage: 'he-IL',
      datePublished: guide.publishedAt,
      dateModified: guide.updatedAt,
      author: authorPersonJsonLd(author, seoOrigin.value, { image: 'avatar' }),
      image: leadImage.value,
      ...(seoOrigin.value
        ? {
            publisher: { '@id': `${seoOrigin.value}/#organization` },
            isPartOf: { '@type': 'CollectionPage', '@id': `${seoOrigin.value}${GUIDES_PATH}#collection`, url: `${seoOrigin.value}${GUIDES_PATH}`, name: GUIDES_HUB_NAME },
          }
        : { publisher: { '@type': 'Organization', name: 'Formy' } }),
    },
    ...(loadedBody.value
      ? [
          {
            '@context': 'https://schema.org',
            '@type': 'HowTo',
            '@id': `${canonicalUrl.value}#howto`,
            name: guide.title,
            inLanguage: 'he-IL',
            step: loadedBody.value.stages.map((stage, index) => {
              const figure = stage.figures?.length ? guideFigure(stage.figures[0]) : null
              return {
                '@type': 'HowToStep',
                position: index + 1,
                name: stage.title,
                text: plain(stage.summary),
                url: `${canonicalUrl.value}#stage-${stage.id}`,
                ...(figure ? { image: absoluteAsset(figure.jpg) } : {}),
              }
            }),
          },
          {
            '@context': 'https://schema.org',
            '@type': 'FAQPage',
            '@id': `${canonicalUrl.value}#faq`,
            inLanguage: 'he-IL',
            mainEntity: loadedBody.value.faq.map((item) => ({
              '@type': 'Question',
              name: item.question,
              acceptedAnswer: { '@type': 'Answer', text: plain(item.answer) },
            })),
          },
        ]
      : []),
  ]),
})

// The body is awaited after every composable above has run. Its chunk is
// fetched while the page hydrates; see hydration-import.js.
const body = await importDuringHydration(loadBody, useNuxtApp())
loadedBody.value = body
</script>
