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
                  :to="HELP_CENTER_PATH"
                  class="inline-flex min-h-11 items-center hover:text-brand-700"
                >
                  מרכז העזרה
                </NuxtLink>
              </li>
              <li aria-hidden="true">
                /
              </li>
              <li
                aria-current="page"
                class="font-semibold text-ink-700"
              >
                {{ article.title }}
              </li>
            </ol>
          </nav>

          <p class="mt-4 text-sm font-semibold text-brand-700">
            <NuxtLink
              :to="`${HELP_CENTER_PATH}#${category.id}`"
              class="hover:underline"
            >
              {{ category.title }}
            </NuxtLink>
          </p>
          <h1 class="mt-2 text-balance text-3xl font-bold tracking-tight text-ink-950 sm:text-4xl">
            {{ article.title }}
          </h1>

          <div class="mt-5 space-y-3 text-base leading-8 text-ink-700 sm:text-lg">
            <HelpRichText
              v-for="paragraph in body.intro"
              :key="paragraph"
              :text="paragraph"
              tag="p"
            />
          </div>

          <div class="mt-6 flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-ink-600">
            <span
              v-if="author"
              class="inline-flex items-center gap-2"
              data-testid="help-byline"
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
            <span
              v-if="author"
              aria-hidden="true"
            >•</span>
            <span>פורסם ב-<time :datetime="article.publishedAt">{{ publishedLabel }}</time></span>
            <template v-if="article.updatedAt !== article.publishedAt">
              <span aria-hidden="true">•</span>
              <span>עודכן ב-<time :datetime="article.updatedAt">{{ updatedLabel }}</time></span>
            </template>
          </div>
          <ContentProvenanceNote
            :byline="Boolean(author)"
            :last-verified="article.provenance.lastVerified"
            class="mt-3 text-ink-500"
          />
        </div>
      </header>

      <div class="px-5 py-10 sm:px-6 sm:py-12 lg:px-10">
        <div class="mx-auto max-w-3xl space-y-12">
          <section aria-labelledby="help-before">
            <h2
              id="help-before"
              class="text-2xl font-bold text-ink-950"
            >
              מה צריך לפני שמתחילים
            </h2>
            <ul class="mt-4 list-disc space-y-2 ps-6 leading-7 text-ink-700 marker:text-ink-400">
              <HelpRichText
                v-for="item in body.before"
                :key="item"
                :text="item"
                tag="li"
              />
            </ul>
          </section>

          <section aria-labelledby="help-steps">
            <h2
              id="help-steps"
              class="text-2xl font-bold text-ink-950"
            >
              איך עושים את זה, שלב אחר שלב
            </h2>
            <ol class="mt-6 space-y-4">
              <li
                v-for="(step, index) in body.steps"
                :id="`step-${index + 1}`"
                :key="step.title"
                class="scroll-mt-24 rounded-lg border border-ink-200 bg-white p-5"
              >
                <h3 class="flex items-start gap-3 text-lg font-bold text-ink-950">
                  <span
                    class="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand-50 text-sm font-bold text-brand-700"
                    aria-hidden="true"
                  >{{ index + 1 }}</span>
                  <span>{{ step.title }}</span>
                </h3>
                <HelpRichText
                  :text="step.text"
                  tag="p"
                  class="mt-2 leading-7 text-ink-700"
                />
                <HelpRichText
                  v-if="step.note"
                  :text="step.note"
                  tag="p"
                  class="mt-3 rounded-md bg-surface-muted px-3 py-2 text-sm leading-6 text-ink-600"
                />
                <HelpFigure
                  v-if="step.figure"
                  :name="step.figure"
                />
              </li>
            </ol>
          </section>

          <section aria-labelledby="help-check">
            <h2
              id="help-check"
              class="text-2xl font-bold text-ink-950"
            >
              איך בודקים שזה עבד
            </h2>
            <div class="mt-4 space-y-3 leading-7 text-ink-700">
              <HelpRichText
                v-for="paragraph in body.check"
                :key="paragraph"
                :text="paragraph"
                tag="p"
              />
            </div>
            <HelpFigure
              v-for="figure in body.checkFigures || []"
              :key="figure"
              :name="figure"
            />
          </section>

          <section
            v-for="(section, sectionIndex) in body.sections || []"
            :key="section.title"
            :aria-labelledby="`help-section-${sectionIndex + 1}`"
          >
            <h2
              :id="`help-section-${sectionIndex + 1}`"
              class="text-2xl font-bold text-ink-950"
            >
              {{ section.title }}
            </h2>
            <div
              v-if="section.paragraphs"
              class="mt-4 space-y-3 leading-7 text-ink-700"
            >
              <HelpRichText
                v-for="paragraph in section.paragraphs"
                :key="paragraph"
                :text="paragraph"
                tag="p"
              />
            </div>
            <ul
              v-if="section.list"
              class="mt-4 list-disc space-y-2 ps-6 leading-7 text-ink-700 marker:text-ink-400"
            >
              <HelpRichText
                v-for="item in section.list"
                :key="item"
                :text="item"
                tag="li"
              />
            </ul>
            <HelpTable
              v-if="section.table"
              :table="section.table"
              class="mt-5"
            />
            <div
              v-if="section.notes"
              class="mt-4 space-y-2 text-sm leading-6 text-ink-600"
            >
              <HelpRichText
                v-for="note in section.notes"
                :key="note"
                :text="note"
                tag="p"
              />
            </div>
            <HelpFigure
              v-if="section.figure"
              :name="section.figure"
            />
          </section>

          <section aria-labelledby="help-problems">
            <h2
              id="help-problems"
              class="text-2xl font-bold text-ink-950"
            >
              מה עושים כשמשהו לא עובד
            </h2>
            <dl class="mt-6 divide-y divide-ink-100 rounded-lg border border-ink-200 bg-white">
              <div
                v-for="item in body.problems"
                :key="item.problem"
                class="p-5"
              >
                <HelpRichText
                  :text="item.problem"
                  tag="dt"
                  class="font-bold text-ink-950"
                />
                <HelpRichText
                  :text="item.fix"
                  tag="dd"
                  class="mt-2 leading-7 text-ink-700"
                />
              </div>
            </dl>
          </section>

          <section aria-labelledby="help-limits">
            <h2
              id="help-limits"
              class="text-2xl font-bold text-ink-950"
            >
              מגבלות ומסלולים
            </h2>
            <HelpTable
              :table="body.limits"
              class="mt-5"
            />
            <p class="mt-2 text-xs text-ink-500">
              נכון ל-<time :datetime="article.provenance.lastVerified">{{ verifiedLabel }}</time>. המחירים והמכסות המלאים ב<NuxtLink
                to="/pricing"
                class="font-semibold text-brand-700 underline underline-offset-2"
              >עמוד המחירים</NuxtLink>.
            </p>
            <div
              v-if="body.limitNotes"
              class="mt-4 space-y-2 leading-7 text-ink-700"
            >
              <HelpRichText
                v-for="note in body.limitNotes"
                :key="note"
                :text="note"
                tag="p"
              />
            </div>
            <h3 class="mt-8 text-lg font-bold text-ink-950">
              מה אי אפשר לעשות
            </h3>
            <ul class="mt-3 list-disc space-y-2 ps-6 leading-7 text-ink-700 marker:text-ink-400">
              <HelpRichText
                v-for="item in body.cannot"
                :key="item"
                :text="item"
                tag="li"
              />
            </ul>
          </section>

          <section aria-labelledby="help-next">
            <h2
              id="help-next"
              class="text-2xl font-bold text-ink-950"
            >
              מה עוד כדאי לקרוא
            </h2>
            <p class="mt-4 leading-7 text-ink-700">
              מה היכולת עושה, למי היא מתאימה ומה היא לא עושה, בעמוד
              <NuxtLink
                :to="article.feature.to"
                class="font-semibold text-brand-700 underline decoration-brand-300 underline-offset-2 hover:text-brand-800"
              >{{ article.feature.label }}</NuxtLink>.
            </p>
            <p
              v-if="video"
              class="mt-3 leading-7 text-ink-700"
            >
              רוצים לראות את זה במסך? בסרטון ההדרכה
              <NuxtLink
                :to="video.to"
                class="font-semibold text-brand-700 underline decoration-brand-300 underline-offset-2 hover:text-brand-800"
              >{{ video.title }}</NuxtLink>.
            </p>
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
            aria-labelledby="help-cta"
          >
            <h2
              id="help-cta"
              class="text-xl font-bold text-ink-950"
            >
              {{ shouldGoDashboard ? 'ממשיכים ב-Formy' : 'אין לכם עדיין חשבון ב-Formy?' }}
            </h2>
            <p class="mx-auto mt-2 max-w-xl text-sm leading-6 text-ink-600">
              {{ shouldGoDashboard ? 'הטפסים שלכם מחכים במסך הטפסים.' : 'פותחים חשבון חינמי, בונים טופס, ומשתמשים במדריך הזה צעד אחר צעד.' }}
            </p>
            <NuxtLink
              :to="cta.to"
              class="mt-5 inline-flex min-h-11 items-center justify-center rounded-full bg-brand-gradient-strong px-6 py-3 text-sm font-semibold text-white shadow-glow-brand t-fast hover:brightness-105"
            >
              {{ cta.label }}
            </NuxtLink>
          </section>

          <p class="text-sm leading-6 text-ink-600">
            לא הסתדרתם, או שמשהו כאן כבר לא תואם למה שאתם רואים? כתבו ל-<a
              href="mailto:support@formy.co.il"
              class="font-semibold text-brand-700 underline underline-offset-2"
              dir="ltr"
            >support@formy.co.il</a>, ונבדוק. <NuxtLink
              :to="HELP_CENTER_PATH"
              class="font-semibold text-brand-700 underline underline-offset-2"
            >לכל המדריכים במרכז העזרה</NuxtLink>
          </p>
        </div>
      </div>
    </article>
  </div>
</template>

<script setup>
import { computed, shallowRef } from 'vue'
import { importDuringHydration } from '~/lib/browser/hydration-import.js'
import HelpRichText from '~/components/pages/help/HelpRichText.vue'
import HelpTable from '~/components/pages/help/HelpTable.vue'
import HelpFigure from '~/components/pages/help/HelpFigure.vue'
import ContentProvenanceNote from '~/components/global/ContentProvenanceNote.vue'
import { HELP_CENTER_PATH, getHelpArticle, helpArticlePath } from '~/data/help/catalog.js'
import { helpCategory } from '~/data/help/categories.js'
import { howToVideoCatalog } from '~/data/seo/how-to-videos.catalog.js'
import { authorPersonJsonLd, getAuthor } from '~/data/authors.js'
import { formyOrganizationRef } from '~/lib/seo/global-jsonld.js'
import { hebrewDateLabel } from '~/lib/seo/content-provenance-note.js'
import { helpArticleScreenshots } from '~/lib/help/article-figures.js'

definePageMeta({
  middleware: ['root-redirect', 'self-hosted'],
})

defineRouteRules({
  swr: 3600,
})

// Each article's body is its own chunk, loaded only for its own page.
const bodies = import.meta.glob('../../data/help/articles/*.js', { import: 'default' })

const route = useRoute()
const runtimeConfig = useRuntimeConfig()
const publicAssetUrl = usePublicAssetUrl()
const slug = Array.isArray(route.params.slug) ? route.params.slug[0] : route.params.slug
const article = getHelpArticle(slug)
const loadBody = article ? bodies[`../../data/help/articles/${article.slug}.js`] : null

if (!article || !loadBody) {
  throw createError({ statusCode: 404, message: 'המדריך לא נמצא' })
}

const category = helpCategory(article.category)
// An article without his OK has no byline: the impersonal note and the
// Organization as author (data/help/catalog.js, `byline`).
const author = article.byline === false ? null : getAuthor(article.provenance.author)
const path = helpArticlePath(article.slug)
const appName = computed(() => runtimeConfig.public.appName || 'Formy')
const seoOrigin = computed(() => String(runtimeConfig.public.appUrl || '').replace(/\/$/, ''))
const canonicalUrl = computed(() => (seoOrigin.value ? `${seoOrigin.value}${path}` : path))
const publishedLabel = hebrewDateLabel(article.publishedAt)
const updatedLabel = hebrewDateLabel(article.updatedAt)
const verifiedLabel = hebrewDateLabel(article.provenance.lastVerified)

const videoEntry = article.video ? howToVideoCatalog.find((entry) => entry.slug === article.video) : null
const video = videoEntry ? { to: `/videos/${videoEntry.slug}`, title: videoEntry.title } : null

const { isAuthenticated, isLocalActorMode } = useCurrentActor()
const shouldGoDashboard = useMarketingCtaAuth({ isAuthenticated, isLocalActorMode })
const isSelfHosted = computed(() => !!useFeatureFlag('self_hosted', false) && !useFeatureFlag('allow_public_registration', false))
// The CTA ref names the article (`help_<slug>`), so the launch scorecard can
// credit signups to it (docs/seo/launch-scorecard/README.md).
const ctaRef = `help_${article.slug.replaceAll('-', '_')}`
const cta = computed(() => {
  if (shouldGoDashboard.value) return { to: { name: 'home' }, label: 'מעבר לטפסים שלי' }
  if (isSelfHosted.value) return { to: { name: 'login', query: { ref: ctaRef } }, label: 'כניסה ל-Formy' }
  return { to: { name: 'register', query: { ref: ctaRef } }, label: 'פתיחת חשבון בחינם' }
})

const seoTitle = article.metaTitle
const authorJsonLd = computed(() => (author
  ? authorPersonJsonLd(author, seoOrigin.value, { image: 'avatar' })
  : formyOrganizationRef(seoOrigin.value, appName.value)))

// The article's first screenshot in reading order (steps, then the checks,
// then the extra sections) is its image in the structured data. Set once the
// body has loaded, below.
const loadedBody = shallowRef(null)
const leadShot = computed(() => helpArticleScreenshots(loadedBody.value)[0] ?? null)
// The URL the page's <img> loads (the asset CDN in production), made absolute,
// so an ImageObject names the image the reader sees (docs/seo/images/README.md).
const absoluteAsset = (assetPath) => {
  const url = publicAssetUrl(assetPath)
  return /^https?:\/\//.test(url) ? url : (seoOrigin.value ? `${seoOrigin.value}${url}` : url)
}

useOpnSeoMeta({
  title: seoTitle,
  description: article.metaDescription,
  canonical: canonicalUrl,
  ogType: 'article',
  ogLocale: 'he_IL',
  ogImage: '/img/social-preview.jpg',
  articlePublishedTime: article.publishedAt,
  articleModifiedTime: article.updatedAt,
  breadcrumbs: [
    { name: 'בית', url: '/' },
    { name: 'מרכז העזרה', url: HELP_CENTER_PATH },
    { name: article.title, url: path },
  ],
  extraJsonLd: computed(() => [
    {
      '@context': 'https://schema.org',
      '@type': 'TechArticle',
      '@id': `${canonicalUrl.value}#article`,
      mainEntityOfPage: { '@type': 'WebPage', '@id': canonicalUrl.value },
      url: canonicalUrl.value,
      headline: article.title,
      description: article.metaDescription,
      articleSection: category.title,
      inLanguage: 'he-IL',
      datePublished: article.publishedAt,
      dateModified: article.updatedAt,
      author: authorJsonLd.value,
      ...(leadShot.value
        ? {
            image: {
              '@type': 'ImageObject',
              url: absoluteAsset(leadShot.value.jpg),
              width: leadShot.value.width,
              height: leadShot.value.height,
              caption: leadShot.value.caption,
            },
          }
        : {}),
      ...(seoOrigin.value
        ? {
            publisher: { '@id': `${seoOrigin.value}/#organization` },
            isPartOf: { '@type': 'CollectionPage', '@id': `${seoOrigin.value}${HELP_CENTER_PATH}#collection`, url: `${seoOrigin.value}${HELP_CENTER_PATH}`, name: 'מרכז העזרה של Formy' },
          }
        : { publisher: { '@type': 'Organization', name: appName.value } }),
    },
  ]),
})

// The body is awaited after every composable above has run. Its chunk is
// fetched while the page hydrates; see hydration-import.js.
const body = await importDuringHydration(loadBody, useNuxtApp())
loadedBody.value = body
</script>
