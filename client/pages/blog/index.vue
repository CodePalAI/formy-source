<template>
  <div dir="rtl" class="min-h-full bg-surface text-ink-800">
    <section class="border-b border-ink-100 bg-gradient-to-b from-white to-surface-sunken/70 px-5 py-12 sm:px-6 sm:py-16 lg:px-10 lg:py-20">
      <div class="mx-auto max-w-4xl text-center">
        <NuxtLink to="/" class="inline-flex items-center gap-2 text-sm font-medium text-brand-600 hover:text-brand-700">
          <UIcon name="i-lucide-arrow-right" class="h-4 w-4" aria-hidden="true" />
          Formy
        </NuxtLink>
        <h1 class="mt-8 text-3xl font-bold tracking-tight text-ink-950 sm:text-4xl lg:text-5xl">
          הבלוג של Formy
        </h1>
        <p class="mx-auto mt-5 max-w-2xl text-base leading-8 text-ink-600 sm:text-lg">
          מדריכים פרקטיים בעברית על טפסים דיגיטליים, חתימה דיגיטלית, סקרים, טפסי ממשלה והרשמה לאירועים — כל מה שצריך כדי לבנות טופס שעובד.
        </p>
        <p class="mx-auto mt-4 max-w-2xl text-sm leading-7 text-ink-600" data-testid="blog-hub-authorship">
          את המדריכים כותב
          <NuxtLink
            :to="author.path"
            rel="author"
            class="font-semibold text-ink-800 underline decoration-ink-300 underline-offset-4 hover:text-brand-700"
          >{{ author.name }}</NuxtLink>, {{ author.role }}, וכלי AI עוזרים בטיוטות ובמחקר. הוא עורך ומאשר כל מדריך.
          <NuxtLink to="/editorial-policy" class="underline decoration-ink-300 underline-offset-4 hover:text-brand-700">איך אנחנו כותבים</NuxtLink>
        </p>
        <p class="mx-auto mt-1 max-w-2xl text-sm leading-7 text-ink-600">
          <a :href="BLOG_FEED_PATH" class="underline decoration-ink-300 underline-offset-4 hover:text-brand-700">מדריכים חדשים ב-RSS</a>
        </p>
        <OwnerReviewNote class="mx-auto mt-2 max-w-2xl text-sm leading-7 text-ink-600" />
      </div>
    </section>

    <section class="px-5 py-14 sm:px-6 sm:py-18 lg:px-10 lg:py-24">
      <div class="mx-auto max-w-7xl">
        <div class="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          <article
            v-for="(post, index) in posts"
            :key="post.slug"
            class="group flex flex-col overflow-hidden rounded-lg border border-ink-100 bg-white shadow-sm t-fast hover:-translate-y-0.5 hover:border-brand-200 hover:shadow-pop"
          >
            <NuxtLink :to="`/blog/${post.slug}`" class="flex h-full flex-col">
              <picture v-if="covers[post.slug]">
                <source
                  v-for="source in covers[post.slug].sources"
                  :key="source.type"
                  :type="source.type"
                  :srcset="source.srcset"
                  :sizes="source.sizes"
                >
                <img
                  :src="covers[post.slug].src"
                  :srcset="covers[post.slug].srcset"
                  :sizes="covers[post.slug].sizes"
                  :width="covers[post.slug].width"
                  :height="covers[post.slug].height"
                  alt=""
                  class="block h-auto w-full"
                  :loading="index < FIRST_ROW ? 'eager' : 'lazy'"
                  :fetchpriority="index === 0 ? 'high' : undefined"
                  decoding="async"
                >
              </picture>
              <img
                v-else
                :src="publicAssetUrl(post.heroImage)"
                :alt="blogCoverAlt(post)"
                class="aspect-[16/9] w-full object-cover"
                :loading="index < FIRST_ROW ? 'eager' : 'lazy'"
                :fetchpriority="index === 0 ? 'high' : undefined"
                decoding="async"
              >
              <div class="flex grow flex-col p-6">
                <p class="text-xs font-semibold uppercase tracking-wide text-brand-600">{{ post.category }}</p>
                <h2 class="mt-2 text-lg font-bold tracking-tight text-ink-950 group-hover:text-brand-700">{{ post.title }}</h2>
                <p class="mt-3 grow text-sm leading-7 text-ink-600">{{ post.excerpt }}</p>
                <span class="mt-4 inline-flex items-center gap-1 text-sm font-semibold text-brand-700">
                  קראו את המדריך
                  <UIcon name="i-lucide-arrow-left" class="h-4 w-4 t-fast group-hover:-translate-x-1" aria-hidden="true" />
                </span>
              </div>
            </NuxtLink>
          </article>
        </div>
      </div>
    </section>

    <!-- FAQ — single source of truth feeds both this section and FAQPage JSON-LD -->
    <section
      class="border-t border-ink-100 bg-surface-sunken/40 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
      aria-labelledby="blog-faq-heading"
    >
      <div class="mx-auto max-w-3xl">
        <div class="text-center">
          <p class="text-sm font-semibold text-brand-700">שאלות נפוצות</p>
          <h2 id="blog-faq-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
            שאלות נפוצות על הבלוג של Formy
          </h2>
        </div>
        <div class="mt-8 space-y-3">
          <details
            v-for="(item, index) in faqs"
            :key="item.question"
            class="group rounded-lg border border-ink-100 bg-white p-5 shadow-sm"
            :open="index === 0"
          >
            <summary class="flex cursor-pointer list-none items-start justify-between gap-4 text-base font-bold text-ink-950">
              <span>{{ item.question }}</span>
              <UIcon name="i-lucide-chevron-down" class="mt-1 h-5 w-5 shrink-0 text-ink-500 transition-transform group-open:rotate-180" aria-hidden="true" />
            </summary>
            <p class="mt-3 text-sm leading-7 text-ink-700">{{ item.answer }}</p>
          </details>
        </div>
      </div>
    </section>
    <section class="px-5 pb-16 pt-14 sm:px-6 sm:pb-20 sm:pt-18 lg:px-10 lg:pb-28 lg:pt-24">
      <div class="mx-auto max-w-5xl rounded-lg border border-ink-100 bg-white px-6 py-10 text-center shadow-sm sm:px-10">
        <h2 class="text-2xl font-bold tracking-tight text-ink-950 sm:text-3xl">
          קראתם איך עושים את זה — עכשיו בנו את הטופס עצמו
        </h2>
        <p class="mx-auto mt-4 max-w-2xl text-base leading-8 text-ink-600">
          אפשר להתחיל מטופס חדש או מתבנית ולהתאים את השדות לתהליך שלכם. תכונות ומכסות תלויות במסלול; מדריכים על טפסים ממשלתיים אינם הופכים את Formy לשירות הגשה לרשויות.
        </p>
        <div class="mt-8 flex flex-wrap justify-center gap-3">
          <NuxtLink
            :to="primaryCta.to"
            class="inline-flex min-h-11 items-center justify-center rounded-full bg-brand-gradient-strong px-6 py-3 text-sm font-semibold text-white shadow-glow-brand t-fast hover:brightness-105"
          >
            {{ primaryCta.label }}
          </NuxtLink>
          <NuxtLink
            to="/templates"
            class="inline-flex min-h-11 items-center justify-center rounded-full border border-ink-200 bg-white px-6 py-3 text-sm font-semibold text-ink-800 t-fast hover:border-brand-200 hover:bg-brand-50/70"
          >
            עיון בתבניות מוכנות
          </NuxtLink>
        </div>
      </div>
    </section>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { BLOG_FEED_PATH, blogCoverAlt, blogPosts } from '~/data/seo/blog-posts'
import { TOMER_GAL } from '~/data/authors'
import { PAGE_COVERS } from '~/data/seo/page-covers.generated.js'
import { pageFigurePicture } from '~/lib/seo/page-images.js'

definePageMeta({
  middleware: ['root-redirect', 'self-hosted'],
})

defineRouteRules({
  swr: 3600,
})

const runtimeConfig = useRuntimeConfig()
const publicAssetUrl = usePublicAssetUrl()
const { isAuthenticated, isLocalActorMode } = useCurrentActor()

const isSelfHosted = computed(
  () => !!useFeatureFlag('self_hosted', false) && !useFeatureFlag('allow_public_registration', false)
)
const shouldGoDashboard = useMarketingCtaAuth({ isAuthenticated, isLocalActorMode })

// The hub used to end on the FAQ, so a reader who finished the guides had
// nowhere to convert. `ref` keeps hub signups separable in analytics.
const primaryCta = computed(() => {
  if (shouldGoDashboard.value) {
    return { to: { name: 'forms-create', query: { ref: 'blog_hub' } }, label: 'יצירת טופס' }
  }
  if (isSelfHosted.value) {
    return { to: { name: 'login', query: { ref: 'blog_hub' } }, label: 'כניסה ליצירת טופס' }
  }
  return { to: { name: 'register', query: { ref: 'blog_hub' } }, label: 'התחלה בחינם' }
})

const posts = blogPosts
const author = TOMER_GAL

// Each post's cover (docs/seo/images/README.md), beside its title, so it
// needs no alt text of its own. A post without one keeps its hero image.
// The first row, three wide on a desktop, loads at once, and the first cover,
// the likely LCP image, comes first.
const FIRST_ROW = 3
const COVER_SIZES = '(min-width: 1360px) 411px, (min-width: 1024px) calc((100vw - 128px) / 3), (min-width: 640px) calc((100vw - 72px) / 2), calc(100vw - 40px)'
const staleCovers = new Set(runtimeConfig.public?.pageImagesStale || [])
const covers = Object.fromEntries(posts
  .filter(post => !staleCovers.has(`/blog/${post.slug}`))
  .map(post => [post.slug, pageFigurePicture({ ...PAGE_COVERS[`/blog/${post.slug}`], alt: '' }, { assetUrl: publicAssetUrl, sizes: COVER_SIZES })])
  .filter(([, picture]) => picture))

const appName = computed(() => runtimeConfig.public.appName || 'Formy')
const seoOrigin = computed(() => String(runtimeConfig.public.appUrl || '').replace(/\/$/, ''))
const canonicalUrl = computed(() => (seoOrigin.value ? `${seoOrigin.value}/blog` : '/blog'))
const metaTitle = 'מדריכים לטפסים דיגיטליים ולחתימה בעברית | Formy'
const metaDescription = 'מדריכים בעברית על טפסים דיגיטליים, חתימה דיגיטלית, סקרים, טופס 101, הצהרת בריאות והרשמה לאירועים. טיפים פרקטיים לבניית טפסים שעובדים.'

// Single source of truth for the visible FAQ section AND the FAQPage JSON-LD,
// so the on-page copy and the rich result can never drift apart. Targets the
// real entry questions readers search before opening a guide.
const faqs = [
  {
    question: 'אילו נושאים מכסה הבלוג של Formy?',
    answer: 'הבלוג מתמקד בטפסים דיגיטליים בעברית: בנייה של טפסים וסקרים, חתימה דיגיטלית, טפסי ממשלה כמו טופס 101, הצהרות בריאות, טפסי הרשמה לאירועים והפקת PDF. כל מדריך כתוב בעברית ומותאם לכיוון כתיבה מימין לשמאל.',
  },
  {
    question: 'מי כותב את המדריכים בבלוג של Formy?',
    answer: 'תומר גל, שותף מייסד ו-CTO של Formy, כותב את המדריכים, וכלי בינה מלאכותית עוזרים לו בטיוטות ובמחקר. הוא עורך ומאשר כל מדריך. בעמוד מדיניות התוכן מוסבר איך הם נכתבים, איך אנחנו מקשרים למקורות רשמיים ואיך מדווחים על טעות.',
  },
  {
    question: 'האם אפשר לקרוא את המדריכים בחינם?',
    answer: 'כן. כל המדריכים בבלוג פתוחים וזמינים לקריאה ללא תשלום וללא הרשמה. השימוש בתכונות המוצר נפרד מקריאת המדריכים וכפוף למסלול ולמכסות שלו; אפשר לבדוק אותם בעמוד התמחור.',
  },
  {
    question: 'איך יוצרים טופס דיגיטלי בעברית בלי לכתוב קוד?',
    answer: 'בוחרים תבנית מוכנה או מתחילים מטופס ריק, גוררים שדות כמו טקסט, בחירה, חתימה והעלאת קבצים (ממסלול Lite), ומשתפים קישור במייל או בוואטסאפ. הטפסים מותאמים לעברית ו-RTL כברירת מחדל ואין צורך בידע טכני. בבלוג יש מדריך מפורט שלב אחר שלב.',
  },
  {
    question: 'מה זה חתימה דיגיטלית והאם היא קבילה בישראל?',
    answer: 'חתימה דיגיטלית היא דרך לאשר מסמך אונליין במקום חתימה ידנית על נייר. בישראל חתימה אלקטרונית מוכרת לפי חוק חתימה אלקטרונית, התשס"א-2001, ומשמשת במגוון מסמכים עסקיים. בבלוג מוסבר ההבדל בין סוגי החתימות ואיך מוסיפים שדה חתימה לטופס.',
  },
  {
    question: 'אפשר למלא טופס 101 באופן דיגיטלי?',
    answer: 'רק במערכת שקיבלה אישור של רשות המסים לטופס 101 אלקטרוני ושהמעסיק בחר. אחרת ממלאים את ה-PDF הרשמי ומגישים למעסיק. Formy אינה מערכת מאושרת כזו. המדריך בבלוג מסביר את חלקי הטופס ומה חשוב לבדוק לפני ההגשה.',
  },
  {
    question: 'כל כמה זמן מתפרסם תוכן חדש בבלוג?',
    answer: 'אנחנו מוסיפים ומעדכנים מדריכים באופן שוטף, עם דגש על נושאים שמעניינים משתמשים ישראלים — טפסי ממשלה, חתימה דיגיטלית, סקרים והרשמות. כדאי לחזור ולבדוק מדי פעם או לעקוב אחרי Formy לעדכונים.',
  },
]

useOpnSeoMeta({
  title: metaTitle,
  description: metaDescription,
  ogTitle: metaTitle,
  ogDescription: metaDescription,
  ogType: 'website',
  ogLocale: 'he_IL',
  ogSiteName: () => appName.value,
  ogUrl: canonicalUrl,
})

useHead({
  link: [
    { rel: 'canonical', href: canonicalUrl, key: 'canonical' },
    { rel: 'alternate', type: 'application/rss+xml', title: 'הבלוג של Formy', href: computed(() => `${seoOrigin.value}${BLOG_FEED_PATH}`), key: 'blog-feed' },
  ],
  script: [
    {
      type: 'application/ld+json',
      key: 'blog-index-collection-jsonld',
      innerHTML: computed(() => JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'Blog',
        '@id': `${canonicalUrl.value}#blog`,
        url: canonicalUrl.value,
        name: metaTitle,
        description: metaDescription,
        inLanguage: 'he-IL',
        isPartOf: seoOrigin.value ? { '@id': `${seoOrigin.value}/#website` } : undefined,
        publisher: seoOrigin.value ? { '@id': `${seoOrigin.value}/#organization` } : undefined,
        blogPost: blogPosts.map((post) => ({
          '@type': 'BlogPosting',
          // The same `@id` the post's own page gives its BlogPosting.
          ...(seoOrigin.value ? { '@id': `${seoOrigin.value}/blog/${post.slug}#article` } : {}),
          headline: post.title,
          url: seoOrigin.value ? `${seoOrigin.value}/blog/${post.slug}` : `/blog/${post.slug}`,
          datePublished: post.publishedAt,
          dateModified: post.updatedAt,
        })),
      })),
    },
    {
      type: 'application/ld+json',
      key: 'blog-index-breadcrumb-jsonld',
      innerHTML: computed(() => JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'BreadcrumbList',
        '@id': `${canonicalUrl.value}#breadcrumb`,
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: appName.value, item: seoOrigin.value ? `${seoOrigin.value}/` : '/' },
          { '@type': 'ListItem', position: 2, name: 'בלוג', item: canonicalUrl.value },
        ],
      })),
    },
    {
      type: 'application/ld+json',
      key: 'blog-index-faq-jsonld',
      innerHTML: computed(() => JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'FAQPage',
        '@id': `${canonicalUrl.value}#faq`,
        inLanguage: 'he-IL',
        isPartOf: seoOrigin.value ? { '@id': `${seoOrigin.value}/#website` } : undefined,
        mainEntity: faqs.map((item) => ({
          '@type': 'Question',
          name: item.question,
          acceptedAnswer: { '@type': 'Answer', text: item.answer },
        })),
      })),
    },
  ],
})
</script>
