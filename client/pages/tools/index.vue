<template>
  <div dir="rtl" class="min-h-full bg-surface text-ink-800">
    <!-- Hero -->
    <section
      class="relative overflow-hidden border-b border-ink-100 bg-gradient-to-b from-white to-surface-sunken/70 px-5 py-14 sm:px-6 sm:py-20 lg:px-10"
      aria-labelledby="tools-hero-heading"
    >
      <div class="pointer-events-none absolute inset-x-0 -top-24 h-64 bg-brand-gradient opacity-[0.06] blur-3xl" aria-hidden="true" />
      <div class="relative mx-auto grid max-w-7xl items-center gap-10 lg:grid-cols-12 lg:gap-14">
        <div class="lg:col-span-7">
          <nav aria-label="פירורי לחם" class="mb-6 text-sm text-ink-500">
            <ol class="flex flex-wrap items-center gap-2">
              <li><NuxtLink to="/" class="hover:text-brand-700">בית</NuxtLink></li>
              <li aria-hidden="true">/</li>
              <li aria-current="page" class="font-semibold text-ink-700">כלים ומחשבונים</li>
            </ol>
          </nav>
          <p class="text-sm font-semibold text-brand-700">
            חינם · בעברית · בלי הרשמה
          </p>
          <h1
            id="tools-hero-heading"
            class="mt-4 text-balance text-3xl font-bold leading-tight text-ink-950 sm:text-5xl lg:text-6xl lg:leading-tight"
          >
            כלים חינמיים לחתימה, להצעת מחיר ולדוח שעות
          </h1>
          <p class="mt-6 max-w-2xl text-pretty text-lg leading-8 text-ink-700 sm:text-xl sm:leading-9">
            אלה הכלים החינמיים של {{ appName }}: מחולל חתימה גרפית, מחולל חותמת, בדיקה ראשונית של חתימה בקובץ, מחולל הצעת מחיר, מחשבון שעות עבודה ומחשבון נקודות זיכוי לטופס 101. כולם בעברית, רצים בדפדפן שלכם ולא דורשים הרשמה או התקנה. כל אחד עושה צעד אחד מהעבודה, ומשם אפשר להמשיך לטופס שממלאים, חותמים ושולחים.
          </p>
          <!-- TLDR answer-first block (GEO / AI Overviews lift these first lines) -->
          <div
            id="tldr"
            class="mt-6 max-w-2xl rounded-lg border border-brand-100 bg-brand-50/40 p-4 text-sm leading-6 text-ink-800"
            aria-label="תקציר מהיר"
          >
            <p class="text-xs font-semibold uppercase tracking-wider text-brand-700">תקציר מהיר</p>
            <p class="mt-2">
              <strong class="font-semibold text-ink-900">הכלים של {{ appName }}</strong> הם {{ liveTools.length }} כלים חינמיים בעברית, ב־{{ toolCategories.length }} קטגוריות: חתימה, נקודות זיכוי, שעות עבודה והצעות מחיר. כל כלי רץ <strong class="font-semibold text-ink-900">בדפדפן בלבד</strong>: הקבצים והנתונים לא עולים לשרת, ואין הרשמה ואין תשלום. כל כלי מקושר לטופס דיגיטלי שאפשר למלא, לחתום ולשלוח.
            </p>
          </div>
          <div class="mt-8 flex flex-wrap items-center gap-3">
            <a
              href="#tools"
              class="inline-flex min-h-12 items-center justify-center gap-2 rounded-lg bg-brand-gradient-strong px-6 py-3 text-base font-bold text-white shadow-glow-brand t-fast hover:brightness-105"
            >
              לכל הכלים
              <UIcon name="i-lucide-arrow-down" class="h-4 w-4" aria-hidden="true" />
            </a>
            <NuxtLink
              :to="primaryCta.to"
              class="inline-flex min-h-12 items-center justify-center rounded-lg border border-ink-200 bg-white px-6 py-3 text-base font-semibold text-ink-800 t-fast hover:border-brand-300 hover:bg-brand-50/70 hover:no-underline"
            >
              {{ primaryCta.label }}
            </NuxtLink>
          </div>
          <ul class="mt-8 flex flex-wrap gap-2" aria-label="יתרונות הכלים">
            <li
              v-for="proof in heroProof"
              :key="proof"
              class="rounded-full border border-ink-100 bg-white px-3 py-1.5 text-xs font-medium text-ink-600"
            >
              {{ proof }}
            </li>
          </ul>
          <ContentProvenanceNote class="mt-6 max-w-2xl text-ink-600" :last-verified="verifiedAt" />
        </div>
        <div class="lg:col-span-5">
          <!-- Decorative featured-tools preview (no image dependency) -->
          <div class="rounded-2xl border border-ink-100 bg-white p-5 shadow-pop sm:p-6">
            <p class="text-xs font-semibold uppercase tracking-wider text-brand-700">הכלים הפופולריים</p>
            <ul class="mt-4 grid gap-3">
              <li
                v-for="tool in featuredTools"
                :key="tool.to"
              >
                <NuxtLink
                  :to="tool.to"
                  class="group flex items-center gap-4 rounded-xl border border-ink-100 bg-surface-sunken/40 p-4 t-fast hover:border-brand-200 hover:bg-white hover:no-underline hover:shadow-pop"
                >
                  <span :class="['inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg', tool.accentClass]">
                    <UIcon :name="tool.icon" class="h-5 w-5" aria-hidden="true" />
                  </span>
                  <span class="min-w-0">
                    <span class="block text-sm font-bold leading-snug text-ink-900">{{ tool.name }}</span>
                    <span class="mt-0.5 block truncate text-xs text-ink-500">{{ tool.tagline }}</span>
                  </span>
                  <UIcon name="i-lucide-arrow-left" class="ms-auto h-4 w-4 shrink-0 text-ink-300 t-fast group-hover:text-brand-600" aria-hidden="true" />
                </NuxtLink>
              </li>
            </ul>
          </div>
        </div>
      </div>
    </section>

    <!-- Quick stats strip -->
    <section
      aria-label="נתונים מהירים על הכלים"
      class="border-b border-ink-100 bg-white px-5 py-6 sm:px-6 lg:px-10"
    >
      <dl class="mx-auto grid max-w-7xl gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div
          v-for="stat in quickStats"
          :key="stat.label"
          class="flex items-baseline gap-3 rounded-lg bg-surface-sunken/40 p-4"
        >
          <dt class="text-2xl font-bold text-brand-700 sm:text-3xl">{{ stat.value }}</dt>
          <dd class="text-sm leading-5 text-ink-700">{{ stat.label }}</dd>
        </div>
      </dl>
    </section>

    <!-- In-page nav -->
    <nav
      aria-label="ניווט פנים-עמוד"
      class="sticky top-[var(--site-navbar-height)] z-10 border-b border-ink-100 bg-white/85 backdrop-blur px-5 py-3 sm:px-6 lg:px-10"
    >
      <ol class="mx-auto flex max-w-7xl flex-wrap items-center gap-x-5 gap-y-2 text-sm font-medium text-ink-600">
        <li v-for="item in sectionNav" :key="item.id">
          <a :href="`#${item.id}`" class="hover:text-brand-700">{{ item.label }}</a>
        </li>
      </ol>
    </nav>

    <!-- Tool catalog -->
    <section
      id="tools"
      class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
      aria-labelledby="tools-catalog-heading"
    >
      <div class="mx-auto max-w-7xl">
        <div class="max-w-3xl">
          <p class="text-sm font-semibold text-brand-700">כל הכלים</p>
          <h2 id="tools-catalog-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
            הכלים והמחשבונים החינמיים של {{ appName }}
          </h2>
          <p class="mt-3 text-base leading-7 text-ink-700">
            לכל כלי: למה הוא משמש, איך הוא עוזר לכם להשלים טופס או מסמך, וקישור ישיר לפתיחה. כולם חינמיים, בעברית, ורצים בדפדפן בלי הרשמה.
          </p>
        </div>

        <div class="mt-10 space-y-12">
          <div
            v-for="category in toolCategories"
            :id="category.id"
            :key="category.id"
            class="scroll-mt-32"
          >
            <header class="flex items-start gap-4">
              <div :class="['inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-xl', category.accentClass]">
                <UIcon :name="category.icon" class="h-6 w-6" aria-hidden="true" />
              </div>
              <div>
                <h3 class="text-balance text-xl font-bold text-ink-900 sm:text-2xl">{{ category.label }}</h3>
                <p class="mt-1 max-w-2xl text-pretty text-sm leading-6 text-ink-600">{{ category.description }}</p>
              </div>
            </header>

            <ol class="mt-6 grid gap-6 sm:grid-cols-2 xl:grid-cols-3">
              <li
                v-for="tool in category.tools"
                :key="tool.to"
                class="group relative flex h-full flex-col rounded-xl border border-ink-100 bg-white p-6 shadow-xs t-fast hover:border-brand-200 hover:shadow-pop has-[a:focus-visible]:outline-2 has-[a:focus-visible]:outline-offset-2 has-[a:focus-visible]:outline-(--color-focus-ring)"
              >
                <div class="flex items-start justify-between gap-3">
                  <div :class="['inline-flex h-11 w-11 items-center justify-center rounded-lg', tool.accentClass]">
                    <UIcon :name="tool.icon" class="h-5 w-5" aria-hidden="true" />
                  </div>
                  <span class="rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700">
                    חינם
                  </span>
                </div>
                <h4 class="mt-4 text-lg font-bold leading-snug text-ink-900">
                  <NuxtLink :to="tool.to" class="t-fast hover:text-brand-700 hover:no-underline supports-[selector(:has(*))]:focus-visible:!outline-none supports-[selector(:has(*))]:focus-visible:!shadow-none">
                    {{ tool.name }}
                    <span class="absolute inset-0 rounded-xl" aria-hidden="true" />
                  </NuxtLink>
                </h4>
                <p class="mt-2 flex-1 text-sm leading-6 text-ink-600">
                  {{ tool.description }}
                </p>
                <ul v-if="tool.tags?.length" class="mt-4 flex flex-wrap gap-2">
                  <li
                    v-for="tag in tool.tags"
                    :key="tag"
                    class="rounded-full border border-ink-100 bg-surface-sunken/50 px-2.5 py-1 text-xs font-medium text-ink-600"
                  >
                    {{ tag }}
                  </li>
                </ul>
                <span class="pointer-events-none mt-5 inline-flex items-center gap-1.5 text-sm font-semibold text-brand-700">
                  פתיחת הכלי
                  <UIcon name="i-lucide-arrow-left" class="h-4 w-4 t-fast group-hover:-translate-x-0.5" aria-hidden="true" />
                </span>
              </li>
            </ol>
          </div>
        </div>
      </div>
    </section>

    <!-- Calculators inside our guides (embed-only, honest framing) -->
    <section
      id="in-guides"
      class="border-y border-ink-100 bg-surface-sunken/40 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
      aria-labelledby="tools-guides-heading"
    >
      <div class="mx-auto max-w-7xl">
        <div class="max-w-3xl">
          <p class="text-sm font-semibold text-brand-700">כלים בתוך מדריך או טופס</p>
          <h2 id="tools-guides-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
            כלים שגרים בתוך עמוד אחר
          </h2>
          <p class="mt-3 text-base leading-7 text-ink-700">
            שני כלים נמצאים בתוך עמוד של מדריך או של טופס, ולא בעמוד משלהם: מחולל החותמת במדריך לחותמת דיגיטלית, ומחשבון תיאום המס בעמוד של טופס 116. לחצו כדי לפתוח את העמוד ולהשתמש בכלי שבו.
          </p>
        </div>
        <ol class="mt-10 grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
          <li v-for="tool in embeddedTools" :key="tool.to">
            <NuxtLink
              :to="tool.to"
              class="group flex h-full flex-col rounded-xl border border-ink-100 bg-white p-6 shadow-xs t-fast hover:border-brand-200 hover:no-underline hover:shadow-pop"
            >
              <div class="flex items-start justify-between gap-3">
                <div :class="['inline-flex h-11 w-11 items-center justify-center rounded-lg', tool.accentClass]">
                  <UIcon :name="tool.icon" class="h-5 w-5" aria-hidden="true" />
                </div>
                <span class="rounded-full bg-ink-50 px-2.5 py-1 text-xs font-semibold text-ink-600">
                  {{ tool.badge }}
                </span>
              </div>
              <h3 class="mt-4 text-base font-bold leading-snug text-ink-900 group-hover:text-brand-700">
                {{ tool.name }}
              </h3>
              <p class="mt-2 flex-1 text-sm leading-6 text-ink-600">{{ tool.description }}</p>
              <span class="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-brand-700">
                {{ tool.linkLabel }}
                <UIcon name="i-lucide-arrow-left" class="h-4 w-4 t-fast group-hover:-translate-x-0.5" aria-hidden="true" />
              </span>
            </NuxtLink>
          </li>
        </ol>
      </div>
    </section>

    <!-- Why Formy tools -->
    <section
      id="why"
      class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
      aria-labelledby="tools-why-heading"
    >
      <div class="mx-auto max-w-7xl">
        <div class="max-w-3xl">
          <p class="text-sm font-semibold text-brand-700">למה הכלים האלה</p>
          <h2 id="tools-why-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
            חינמיים, פרטיים ומחוברים לטופס אמיתי
          </h2>
          <p class="mt-4 text-base leading-7 text-ink-700">
            כל כלי כאן רץ אצלכם בדפדפן, בעברית, בלי הרשמה ובלי פרסומות. הקבצים והנתונים שאתם מזינים לא עולים לשרת. ומכל כלי אפשר להמשיך לטופס דיגיטלי שממלאים, חותמים ושולחים.
          </p>
        </div>
        <div class="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          <div
            v-for="prop in valueProps"
            :key="prop.title"
            class="rounded-xl border border-ink-100 bg-white p-6 shadow-xs"
          >
            <div :class="['inline-flex h-10 w-10 items-center justify-center rounded-lg', prop.accentClass]">
              <UIcon :name="prop.icon" class="h-5 w-5" aria-hidden="true" />
            </div>
            <h3 class="mt-4 text-lg font-bold text-ink-900">{{ prop.title }}</h3>
            <p class="mt-2 text-sm leading-6 text-ink-600">{{ prop.description }}</p>
          </div>
        </div>
      </div>
    </section>

    <!-- Bridge: from tool to a real form -->
    <section
      id="how"
      class="border-y border-ink-100 bg-surface-sunken/40 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
      aria-labelledby="tools-how-heading"
    >
      <div class="mx-auto max-w-7xl">
        <div class="max-w-3xl">
          <p class="text-sm font-semibold text-brand-700">איך זה מתחבר לטפסים</p>
          <h2 id="tools-how-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
            מהכלי החינמי לטופס חתום, בארבעה שלבים
          </h2>
          <p class="mt-3 text-base leading-7 text-ink-700">
            הכלים נותנים תוצאה מיד: חתימה, חותמת, הצעת מחיר או חישוב. כשצריך לאסוף חתימות מאחרים, להפיק PDF לכל הגשה ולשלוח אותו, ממשיכים לטופס ב-{{ appName }}.
          </p>
        </div>
        <ol class="mt-10 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
          <li
            v-for="(step, index) in workflowSteps"
            :key="step.title"
            class="relative rounded-xl border border-ink-100 bg-white p-6 shadow-xs"
          >
            <div class="inline-flex h-10 w-10 items-center justify-center rounded-full bg-brand-50 text-base font-bold text-brand-700 ring-1 ring-inset ring-brand-200">
              {{ index + 1 }}
            </div>
            <h3 class="mt-4 text-base font-bold leading-tight text-ink-900">{{ step.title }}</h3>
            <p class="mt-2 text-sm leading-6 text-ink-600">{{ step.description }}</p>
          </li>
        </ol>
      </div>
    </section>

    <!-- Related hubs -->
    <section
      id="related"
      class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
      aria-labelledby="tools-related-heading"
    >
      <div class="mx-auto max-w-7xl">
        <div class="max-w-3xl">
          <p class="text-sm font-semibold text-brand-700">להמשך</p>
          <h2 id="tools-related-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
            מאגרים ומדריכים קשורים
          </h2>
        </div>
        <ul class="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <li v-for="hub in relatedHubs" :key="hub.to">
            <NuxtLink
              :to="hub.to"
              class="flex h-full items-start gap-3 rounded-lg border border-ink-100 bg-white p-5 shadow-sm t-fast hover:border-brand-300 hover:no-underline hover:shadow-pop"
            >
              <UIcon :name="hub.icon" class="mt-0.5 h-5 w-5 shrink-0 text-brand-600" aria-hidden="true" />
              <span>
                <span class="block font-semibold text-ink-900">{{ hub.title }}</span>
                <span class="mt-1 block text-sm leading-6 text-ink-500">{{ hub.text }}</span>
              </span>
            </NuxtLink>
          </li>
        </ul>
      </div>
    </section>

    <!-- FAQ -->
    <section
      id="faq"
      class="border-t border-ink-100 bg-surface-sunken/40 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
      aria-labelledby="tools-faq-heading"
    >
      <div class="mx-auto max-w-3xl">
        <p class="text-sm font-semibold text-brand-700">שאלות נפוצות</p>
        <h2 id="tools-faq-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
          שאלות נפוצות על הכלים והמחשבונים
        </h2>
        <dl class="mt-8 divide-y divide-ink-100">
          <div v-for="item in faqItems" :key="item.question" class="py-5">
            <dt class="text-lg font-semibold text-ink-950">{{ item.question }}</dt>
            <dd class="mt-2 text-base leading-8 text-ink-600">{{ item.answer }}</dd>
          </div>
        </dl>
      </div>
    </section>

    <!-- CTA -->
    <section class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10" aria-labelledby="tools-cta-heading">
      <div class="mx-auto max-w-5xl rounded-2xl border border-brand-100 bg-brand-50/40 p-8 text-center sm:p-12">
        <h2 id="tools-cta-heading" class="text-2xl font-bold text-ink-950 sm:text-3xl">
          השתמשתם בכלי? עכשיו הפכו אותו לטופס דיגיטלי
        </h2>
        <p class="mx-auto mt-4 max-w-2xl text-base leading-7 text-ink-700">
          בנו טופס בעברית עם שדה חתימה, מילוי מהנייד והפקת PDF, בחינם ובלי כרטיס אשראי.
        </p>
        <div class="mt-8 flex flex-wrap items-center justify-center gap-3">
          <NuxtLink
            :to="primaryCta.to"
            class="inline-flex min-h-12 items-center justify-center gap-2 rounded-lg bg-brand-gradient-strong px-6 py-3 text-base font-bold text-white shadow-glow-brand t-fast hover:brightness-105"
          >
            {{ primaryCta.label }}
            <UIcon name="i-lucide-arrow-left" class="h-4 w-4" aria-hidden="true" />
          </NuxtLink>
          <NuxtLink
            to="/templates"
            class="inline-flex min-h-12 items-center justify-center rounded-lg border border-ink-200 bg-white px-6 py-3 text-base font-semibold text-ink-800 t-fast hover:border-brand-300 hover:bg-white hover:no-underline"
          >
            עיון בתבניות מוכנות
          </NuxtLink>
        </div>
      </div>
    </section>
  </div>
</template>

<script setup>
import { TOOLS_HUB_VERIFIED_AT } from '~/data/seo/tools-pages.js'

definePageMeta({
  middleware: ['root-redirect', 'self-hosted'],
})

defineRouteRules({
  swr: 3600,
})

const runtimeConfig = useRuntimeConfig()
const { isAuthenticated, isLocalActorMode } = useCurrentActor()

const appName = computed(() => runtimeConfig.public.appName || 'Formy')
const seoOrigin = computed(() => String(runtimeConfig.public.appUrl || '').replace(/\/$/, ''))
const canonicalUrl = computed(() => (seoOrigin.value ? `${seoOrigin.value}/tools` : '/tools'))
const ogImage = computed(() => (seoOrigin.value ? `${seoOrigin.value}/img/social-preview.jpg` : '/img/social-preview.jpg'))
const absoluteUrl = (path) => (seoOrigin.value ? `${seoOrigin.value}${path}` : path)

const isSelfHosted = computed(
  () => !!useFeatureFlag('self_hosted', false) && !useFeatureFlag('allow_public_registration', false)
)
const shouldGoDashboard = useMarketingCtaAuth({ isAuthenticated, isLocalActorMode })

const primaryCta = computed(() => {
  if (shouldGoDashboard.value) {
    return { to: { name: 'forms-create', query: { ref: 'tools_hub' } }, label: 'יצירת טופס דיגיטלי' }
  }
  if (isSelfHosted.value) {
    return { to: { name: 'login', query: { ref: 'tools_hub' } }, label: 'כניסה ליצירת טופס' }
  }
  return { to: { name: 'register', query: { ref: 'tools_hub' } }, label: 'התחלה בחינם' }
})

const lastUpdatedIso = '2026-11-21'
const verifiedAt = TOOLS_HUB_VERIFIED_AT

// --- Tool catalog (live standalone /tools pages) -----------------------------
const toolCategories = [
  {
    id: 'signature',
    label: 'חתימה ובדיקת מסמך חתום',
    description: 'כלים ליצירת תמונת חתימה ולבדיקה ראשונית של מסמך חתום. הכול בדפדפן, בלי העלאה לשרת.',
    icon: 'i-lucide:signature',
    accentClass: 'bg-violet-50 text-violet-700',
    tools: [
      {
        name: 'מחולל חתימה גרפית',
        to: '/tools/signature-maker',
        description: 'ציירו על המסך או הקלידו את השם, בחרו סגנון והורידו את החתימה כקובץ PNG עם רקע שקוף, להדבקה במסמך. הקובץ הוא תמונה של החתימה, לא חתימה על מסמך.',
        icon: 'i-lucide:pen-tool',
        accentClass: 'bg-violet-50 text-violet-700',
        tags: ['ציור או הקלדה', 'PNG שקוף', 'בלי הרשמה'],
      },
      {
        name: 'בדיקת חתימה דיגיטלית',
        to: '/tools/signature-verification',
        description: 'גררו מסמך חתום או קובץ ‎.signed‎ והכלי יחפש בו סימנים לחתימה דיגיטלית ויציג פרטים שנמצאו בקובץ, בלי לאמת אותם. לאימות מלא הוא מפנה לתוכנה שתומכת בפורמט, כמו Acrobat Reader ל-PDF.',
        icon: 'i-lucide:file-search',
        accentClass: 'bg-emerald-50 text-emerald-700',
        tags: ['PDF ו-‎.signed‎', 'בדפדפן בלבד', 'זיהוי ראשוני'],
      },
    ],
  },
  {
    id: 'tax',
    label: 'מס ונקודות זיכוי',
    description: 'כמה נקודות זיכוי מגיעות לכם ומה הן שוות בשקלים, לפני שממלאים את טופס 101.',
    icon: 'i-lucide:coins',
    accentClass: 'bg-sky-50 text-sky-700',
    tools: [
      {
        name: 'מחשבון נקודות זיכוי 2026',
        to: '/tools/tax-credit-points-calculator',
        description: 'סמנו מין וילדים וקבלו כמה נקודות זיכוי מגיעות לכם בטופס 101 ומה הן שוות בשקלים, לפי הטבלה של רשות המסים לשנת 2026.',
        icon: 'i-lucide:calculator',
        accentClass: 'bg-sky-50 text-sky-700',
        tags: ['מותאם לטופס 101', 'שווי בשקלים', '2026'],
      },
    ],
  },
  {
    id: 'work',
    label: 'שעות עבודה',
    description: 'כמה שעות עבדתם, כמה מהן שעות נוספות, ודוח נוכחות שבועי או חודשי להורדה ולהדפסה.',
    icon: 'i-lucide:calendar-clock',
    accentClass: 'bg-teal-50 text-teal-700',
    tools: [
      {
        name: 'מחשבון שעות עבודה ושעות נוספות',
        to: '/tools/work-hours-calculator',
        description: 'הזינו שעת כניסה, יציאה והפסקה וקבלו סך שעות נטו, שעות נוספות לפי 125% ו-150% וערך השכר. כולל דוח נוכחות שבועי או חודשי להורדה ולהדפסה.',
        icon: 'i-lucide:timer',
        accentClass: 'bg-sky-50 text-sky-700',
        tags: ['שעות נוספות', 'דוח נוכחות', 'יום מקוצר'],
      },
    ],
  },
  {
    id: 'business',
    label: 'עסק, חשבוניות והצעות מחיר',
    description: 'לעסק קטן ולעצמאים: הצעת מחיר עם מע״מ, כ-PDF מוכן לשליחה ללקוח.',
    icon: 'i-lucide:briefcase',
    accentClass: 'bg-emerald-50 text-emerald-700',
    tools: [
      {
        name: 'מחולל הצעת מחיר',
        to: '/tools/price-quote-generator',
        description: 'מלאו פרטי עסק, לקוח ופריטים. המע״מ מתווסף למחירים או מחולץ מהם, ההנחה והסכומים מחושבים, ומורידים הצעת מחיר כ-PDF. בלי Word ובלי הרשמה.',
        icon: 'i-lucide:file-text',
        accentClass: 'bg-sky-50 text-sky-700',
        tags: ['הוספה וחילוץ מע״מ', 'ייצוא PDF', 'בלי הרשמה'],
      },
    ],
  },
]

const liveTools = computed(() => toolCategories.flatMap((c) => c.tools))

// In the order of each destination's clicks in Search Console: all countries,
// web, 22 August to 19 November 2026 (signature maker 987, the stamp guide
// 178, signature check 96, work hours 29, credit points 15, price quote 2).
const featuredTools = [
  { name: 'מחולל חתימה גרפית', tagline: 'ציירו חתימה והורידו PNG שקוף', to: '/tools/signature-maker', icon: 'i-lucide:pen-tool', accentClass: 'bg-violet-50 text-violet-700' },
  { name: 'מחולל חותמת דיגיטלית', tagline: 'חותמת חברה או עוסק מורשה', to: '/blog/digital-stamp-guide#stamp-maker', icon: 'i-lucide:stamp', accentClass: 'bg-amber-50 text-amber-700' },
  { name: 'בדיקת חתימה דיגיטלית', tagline: 'זיהוי ראשוני של חתימה בקובץ', to: '/tools/signature-verification', icon: 'i-lucide:file-search', accentClass: 'bg-emerald-50 text-emerald-700' },
  { name: 'מחשבון שעות עבודה', tagline: 'שעות נוספות ודוח נוכחות', to: '/tools/work-hours-calculator', icon: 'i-lucide:timer', accentClass: 'bg-teal-50 text-teal-700' },
  { name: 'מחשבון נקודות זיכוי', tagline: 'כמה מגיע לכם בטופס 101', to: '/tools/tax-credit-points-calculator', icon: 'i-lucide:calculator', accentClass: 'bg-sky-50 text-sky-700' },
  { name: 'מחולל הצעת מחיר', tagline: 'הצעת מחיר עם מע״מ, כ-PDF', to: '/tools/price-quote-generator', icon: 'i-lucide:file-text', accentClass: 'bg-emerald-50 text-emerald-700' },
]

// --- Calculators that exist ONLY inside a guide (no standalone /tools page) ---
// Anything that ships a standalone page belongs in toolCategories above, not
// here: listing it twice told the reader the tool was still "coming soon".
const embeddedTools = [
  {
    name: 'מחולל חותמת דיגיטלית',
    to: '/blog/digital-stamp-guide#stamp-maker',
    description: 'עצבו חותמת חברה, עוסק מורשה או חותמת עגולה עם שם ומספר ח.פ, והורידו PNG שקוף להטבעה על מסמך, חשבונית או PDF. המחולל נמצא בתוך המדריך לחותמת דיגיטלית.',
    badge: 'בתוך המדריך',
    linkLabel: 'למדריך החותמת',
    icon: 'i-lucide:stamp',
    accentClass: 'bg-amber-50 text-amber-700',
  },
  {
    name: 'מחשבון תיאום מס (טופס 116)',
    to: '/templates/form-116#form-116-calculator',
    description: 'שני מעסיקים, או משכורת וקצבה? המחשבון משווה את המס שמנוכה מההכנסה הנוספת בלי תיאום, 47%, לניכוי עם תיאום לפי מדרגות 2026. הוא בתוך העמוד של טופס 116, עם המקורות ודוגמה מחושבת.',
    badge: 'בתוך עמוד הטופס',
    linkLabel: 'לעמוד טופס 116',
    icon: 'i-lucide:percent',
    accentClass: 'bg-sky-50 text-sky-700',
  },
]

const heroProof = [
  'חינם, בלי הרשמה',
  'רץ בדפדפן, בלי העלאה לשרת',
  'מותאם לישראל',
  'מחובר לטופס דיגיטלי',
]

const quickStats = computed(() => [
  { value: liveTools.value.length, label: 'כלים עצמאיים זמינים עכשיו' },
  { value: toolCategories.length, label: 'קטגוריות לפי המשימה שאתם צריכים' },
  { value: '₪0', label: 'עלות: הכול חינם' },
  { value: '0', label: 'שדות הרשמה לפני שימוש' },
])

const sectionNav = [
  { id: 'tools', label: 'כל הכלים' },
  { id: 'in-guides', label: 'כלים בתוך עמודים' },
  { id: 'why', label: 'למה הכלים' },
  { id: 'how', label: 'איך זה עובד' },
  { id: 'faq', label: 'שאלות נפוצות' },
]

// Rendered into the FAQ answer AND into FAQPage JSON-LD, so it is derived from
// toolCategories rather than hand-written: a hand-written list drifted out of
// sync with the catalog and named 13 tools while the count rendered 16.
const liveToolNames = computed(() => liveTools.value.map((tool) => tool.name))
const hebrewList = (items) =>
  items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} ו${items[items.length - 1]}`

const valueProps = [
  { title: 'חינמיים לגמרי', description: 'כל כלי וכל מחשבון בעמוד הזה זמינים בחינם, בלי הגבלת שימוש ובלי לבקש פרטי תשלום.', icon: 'i-lucide:gift', accentClass: 'bg-emerald-50 text-emerald-700' },
  { title: 'בלי הרשמה', description: 'אפשר להשתמש מיד, בלי לפתוח חשבון ובלי למסור אימייל. נרשמים רק כשרוצים לבנות טופס.', icon: 'i-lucide:user-x', accentClass: 'bg-sky-50 text-sky-700' },
  { title: 'רצים בדפדפן', description: 'הכלים מעבדים את המידע אצלכם במכשיר. חתימות, קבצים ונתונים לא עולים לשרת ולא נשמרים אצלנו.', icon: 'i-lucide:shield-check', accentClass: 'bg-violet-50 text-violet-700' },
  { title: 'בעברית, מימין לשמאל', description: 'הממשק והקבצים בעברית מימין לשמאל, עם סכומים בשקלים ושעות בשעון של 24 שעות.', icon: 'i-lucide:languages', accentClass: 'bg-amber-50 text-amber-700' },
  { title: 'לפי הכללים בישראל', description: 'נקודות זיכוי לטופס 101 לפי הטבלה של רשות המסים, מע״מ לפי השיעור בישראל, ושעות נוספות לפי חוק שעות עבודה ומנוחה וצו ההרחבה לשבוע של 42 שעות. בחתימה, ההבדל בין חתימה אלקטרונית לחתימה מאושרת מוסבר בעמוד החתימה הדיגיטלית.', icon: 'i-lucide:map-pin', accentClass: 'bg-rose-50 text-rose-700' },
  { title: 'מחוברים לטופס אמיתי', description: 'מכל כלי אפשר להמשיך לצעד הבא: לבנות טופס דיגיטלי, לאסוף חתימות ולהפיק PDF לכל הגשה.', icon: 'i-lucide:link', accentClass: 'bg-indigo-50 text-indigo-700' },
]

const workflowSteps = [
  { title: 'בחרו כלי', description: 'מחולל חתימה, מחולל חותמת, בדיקה ראשונית של חתימה, הצעת מחיר או מחשבון, לפי מה שצריך עכשיו.' },
  { title: 'קבלו תוצאה מיד', description: 'חתימה כ-PNG, חותמת, זיהוי ראשוני של חתימה בקובץ, הצעת מחיר כ-PDF או חישוב, תוך שניות ובדפדפן.' },
  { title: 'בנו טופס דיגיטלי', description: 'הוסיפו שדה חתימה, מילוי מהנייד והפקת PDF, או התחילו מתבנית מוכנה בעברית.' },
  { title: 'אספו, חתמו ושלחו', description: 'כל הגשה הופכת ל-PDF מסודר עם מועד השליחה לפי שעון השרת, ונשלחת אוטומטית אליכם ולחותמים בסבב החתימות.' },
]

const relatedHubs = [
  { to: '/templates/israeli-government-forms', title: 'מאגר טפסים ממשלתיים', text: 'טופס 101, 106, 116, 119, 161 ועוד: הסבר בעברית וקישור למקור הרשמי.', icon: 'i-lucide:landmark' },
  { to: '/features/digital-signature', title: 'חתימה דיגיטלית בטפסים', text: 'איך עובד שדה חתימה בתוך טופס, התוקף המשפטי בישראל ומתי כל רמה מתאימה.', icon: 'i-lucide:signature' },
  { to: '/templates', title: 'מאגר התבניות', text: 'תבניות טפסים מוכנות בעברית למילוי, לחתימה ולשליחה, בלי להתחיל מאפס.', icon: 'i-lucide:layout-template' },
]

const faqItems = [
  {
    question: 'האם הכלים והמחשבונים בחינם?',
    answer: `כן. כל ${liveTools.value.length} הכלים והמחשבונים בעמוד הזה זמינים בחינם, בלי הגבלת שימוש ובלי לבקש פרטי תשלום. נרשמים ל-${appName.value} רק כשרוצים לבנות ולשלוח טופס דיגיטלי.`,
  },
  {
    question: 'צריך הרשמה כדי להשתמש?',
    answer: 'לא. אפשר לפתוח כל כלי ולהשתמש בו מיד, בלי לפתוח חשבון ובלי למסור אימייל. ההרשמה נדרשת רק אם בוחרים להמשיך ולבנות טופס שאוסף תשובות וחתימות.',
  },
  {
    question: 'מה קורה למידע שאני מזין? האם הוא נשמר?',
    answer: 'הכלים רצים בדפדפן שלכם ומעבדים את המידע במכשיר. חתימה שאתם מציירים, קובץ שאתם בודקים או נתונים שאתם מזינים לא עולים לשרת ולא נשמרים אצלנו. מחולל הצעת המחיר שומר את פרטי העסק בדפדפן שלכם בלבד, כדי שלא תצטרכו למלא אותם שוב.',
  },
  {
    question: 'מה הקשר בין הכלים האלה לטפסים?',
    answer: `${appName.value} היא מערכת לבניית טפסים דיגיטליים בעברית. הכלים כאן עושים צעד אחד מהעבודה: תמונת חתימה או חותמת להדבקה, בדיקה ראשונית של מסמך שקיבלתם, הצעת מחיר או חישוב שצריך לטופס. משם ממשיכים לטופס שממלאים, חותמים ושולחים.`,
  },
  {
    question: 'אילו כלים זמינים כרגע?',
    answer: `כרגע זמינים ${liveTools.value.length} כלים עצמאיים: ${hebrewList(liveToolNames.value)}. בנוסף יש שני כלים בתוך עמוד של מדריך או של טופס: מחולל החותמת במדריך לחותמת דיגיטלית, ומחשבון תיאום המס בעמוד של טופס 116.`,
  },
  {
    question: 'האם הכלים עובדים בנייד?',
    answer: 'כן. כל הכלים רצים בדפדפן בטלפון ובמחשב. במחולל החתימה בטלפון מציירים את החתימה באצבע.',
  },
  {
    question: 'האם המחשבונים מהווים ייעוץ מס או ייעוץ מקצועי?',
    answer: 'לא. המחשבונים נועדו לאומדן ולהבנה כללית בלבד ואינם מהווים ייעוץ מס, פנסיוני או משפטי. לפני הגשה או החלטה כדאי לאמת את הנתונים מול המקור הרשמי (רשות המסים, ביטוח לאומי) או מול איש מקצוע.',
  },
]

const seoTitle = computed(() => `כלים חינמיים לחתימה, הצעת מחיר ושעות עבודה | ${appName.value}`)
const seoDescription = 'כלים חינמיים בעברית: מחולל חתימה, בדיקה ראשונית של חתימה בקובץ, מחולל הצעת מחיר, מחשבון שעות עבודה ונקודות זיכוי לטופס 101. בלי הרשמה, רצים בדפדפן.'
const seoKeywords = 'כלים ומחשבונים, כלים חינם, מחשבונים חינם, כלים אונליין חינם, מחשבון נקודות זיכוי, מחולל חתימה גרפית, מחולל חותמת דיגיטלית, בדיקת חתימה דיגיטלית, מחשבון תיאום מס, כלים לעסק חינם, כלים בעברית, מחשבונים לעסק, Formy'

useOpnSeoMeta({
  title: seoTitle,
  description: seoDescription,
  keywords: seoKeywords,
  ogTitle: seoTitle,
  ogDescription: seoDescription,
  ogType: 'website',
  ogLocale: 'he_IL',
  ogSiteName: () => appName.value,
  ogUrl: canonicalUrl,
  ogImage,
  ogImageAlt: () => `${appName.value}: כלים חינמיים לחתימה, להצעת מחיר ולדוח שעות`,
  twitterCard: 'summary_large_image',
  twitterTitle: seoTitle,
  twitterDescription: seoDescription,
  twitterImage: ogImage,
  breadcrumbs: [
    { name: 'בית', url: '/' },
    { name: 'כלים ומחשבונים', url: '/tools' },
  ],
})

useHead({
  script: [
    {
      type: 'application/ld+json',
      key: 'tools-hub-webpage-jsonld',
      innerHTML: computed(() => JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'CollectionPage',
        '@id': `${canonicalUrl.value}#webpage`,
        url: canonicalUrl.value,
        name: seoTitle.value,
        description: seoDescription,
        headline: 'כלים חינמיים לחתימה, להצעת מחיר ולדוח שעות',
        inLanguage: 'he-IL',
        datePublished: '2026-06-28',
        dateModified: lastUpdatedIso,
        isPartOf: seoOrigin.value ? { '@id': `${seoOrigin.value}/#website` } : undefined,
        publisher: seoOrigin.value ? { '@id': `${seoOrigin.value}/#organization` } : undefined,
        about: [
          { '@type': 'Thing', name: 'מחולל חתימה גרפית' },
          { '@type': 'Thing', name: 'מחולל חותמת דיגיטלית' },
          { '@type': 'Thing', name: 'בדיקת חתימה דיגיטלית' },
          { '@type': 'Thing', name: 'מחולל הצעת מחיר' },
          { '@type': 'Thing', name: 'מחשבון שעות עבודה' },
          { '@type': 'Thing', name: 'מחשבון נקודות זיכוי' },
        ],
        mainEntity: { '@id': `${canonicalUrl.value}#tools-list` },
      })),
    },
    {
      type: 'application/ld+json',
      key: 'tools-hub-itemlist-jsonld',
      innerHTML: computed(() => JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'ItemList',
        '@id': `${canonicalUrl.value}#tools-list`,
        name: 'הכלים והמחשבונים החינמיים של Formy',
        inLanguage: 'he-IL',
        numberOfItems: liveTools.value.length,
        itemListOrder: 'https://schema.org/ItemListOrderAscending',
        itemListElement: liveTools.value.map((tool, index) => ({
          '@type': 'ListItem',
          position: index + 1,
          name: tool.name,
          description: tool.description,
          url: absoluteUrl(tool.to),
        })),
      })),
    },
    {
      type: 'application/ld+json',
      key: 'tools-hub-faq-jsonld',
      innerHTML: computed(() => JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'FAQPage',
        '@id': `${canonicalUrl.value}#faq`,
        inLanguage: 'he-IL',
        isPartOf: seoOrigin.value ? { '@id': `${seoOrigin.value}/#website` } : undefined,
        mainEntity: faqItems.map((item) => ({
          '@type': 'Question',
          name: item.question,
          acceptedAnswer: { '@type': 'Answer', text: item.answer },
        })),
      })),
    },
  ],
})
</script>
