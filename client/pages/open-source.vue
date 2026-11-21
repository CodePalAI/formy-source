<template>
  <div>
    <article class="mt-6 flex flex-col">
      <div class="w-full md:max-w-3xl md:mx-auto px-4 md:pt-16 pb-16">
        <header class="mb-8">
          <h1 class="sm:text-5xl">
            {{ seoTitle }}
          </h1>
          <p class="mt-3 text-sm text-ink-500">
            עודכן לאחרונה: {{ lastUpdatedDisplay }}
          </p>
          <p class="mt-6 text-base leading-7 text-ink-700">
            חלק מהתוכנה שמפעילה את Formy הוא תוכנה חופשית. בעמוד הזה מופיעים הודעת
            זכויות היוצרים, הרישיון וקוד המקור של הגרסה הפעילה.
          </p>
        </header>

        <section
          id="copyright"
          class="mt-10 space-y-3"
          aria-labelledby="os-copyright-heading"
        >
          <h2
            id="os-copyright-heading"
            class="text-2xl font-semibold text-ink-900"
          >
            זכויות יוצרים
          </h2>
          <ul
            dir="ltr"
            class="space-y-1 rounded-lg border border-ink-100 bg-surface-sunken/50 px-4 py-3 text-sm text-ink-800"
          >
            <li
              v-for="line in copyrightLines"
              :key="line"
            >
              {{ line }}
            </li>
          </ul>
        </section>

        <section
          id="license"
          class="mt-10 space-y-3"
          aria-labelledby="os-license-heading"
        >
          <h2
            id="os-license-heading"
            class="text-2xl font-semibold text-ink-900"
          >
            רישיון
          </h2>
          <p class="leading-7 text-ink-700">
            התוכנה מופצת תחת רישיון
            <span dir="ltr">GNU Affero General Public License</span>,
            גרסה 3, או (לבחירתכם) כל גרסה מאוחרת יותר. מותר להעתיק, לשנות ולהפיץ אותה
            בהתאם לתנאי הרישיון. רכיבי צד שלישי שכלולים בתוכנה כפופים לרישיונות המקוריים
            שלהם.
          </p>
          <p class="leading-7 text-ink-700">
            <a
              :href="licenseUrl"
              target="_blank"
              rel="noopener noreferrer"
              class="text-brand-600 hover:text-brand-800"
            >לנוסח המלא של הרישיון<span class="sr-only"> (נפתח בכרטיסייה חדשה)</span></a>.
            קובץ LICENSE כלול גם בקוד המקור.
          </p>
        </section>

        <section
          id="warranty"
          class="mt-10 space-y-3"
          aria-labelledby="os-warranty-heading"
        >
          <h2
            id="os-warranty-heading"
            class="text-2xl font-semibold text-ink-900"
          >
            היעדר אחריות
          </h2>
          <p class="leading-7 text-ink-700">
            התוכנה מסופקת "כמות שהיא" <span dir="ltr">(AS IS)</span>, ללא אחריות מכל סוג,
            במידה המרבית שהדין מתיר. פרטים בסעיפים 15 ו-16 של הרישיון. על השימוש בשירות
            Formy עצמו חלים
            <NuxtLink
              :to="{ name: 'terms-conditions' }"
              class="text-brand-600 hover:text-brand-800"
            >
              תנאי השירות
            </NuxtLink>.
          </p>
        </section>

        <section
          id="source"
          class="mt-10 space-y-3"
          aria-labelledby="os-source-heading"
        >
          <h2
            id="os-source-heading"
            class="text-2xl font-semibold text-ink-900"
          >
            קוד המקור
          </h2>
          <p class="leading-7 text-ink-700">
            כל מי שמשתמש ב-Formy דרך הרשת יכול לקבל, ללא תשלום, את קוד המקור המלא של
            הגרסה שפועלת כעת.
          </p>
          <p class="leading-7 text-ink-700">
            הגרסה הפעילה:
            <span
              dir="ltr"
              class="break-all font-mono text-sm text-ink-900"
            >{{ appVersion }}</span>
          </p>
          <p>
            <a
              :href="sourceCodeUrl"
              rel="noopener noreferrer"
              class="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-brand-600 px-5 py-2.5 text-sm font-semibold text-white t-fast hover:bg-brand-700 hover:no-underline"
            >
              <UIcon
                name="i-lucide-download"
                class="h-4 w-4"
                aria-hidden="true"
              />
              הורדת קוד המקור
            </a>
          </p>
          <p class="leading-7 text-ink-700">
            אם הקישור לא תואם לגרסה הפעילה, או שצריך עזרה בגישה לקבצים, כתבו לנו:
            <a
              :href="`mailto:${contactEmail}`"
              class="text-brand-600 hover:text-brand-800"
            >{{ contactEmail }}</a>
          </p>
        </section>
      </div>
    </article>
  </div>
</template>

<script setup>
const runtimeConfig = useRuntimeConfig()

const appVersion = computed(() => runtimeConfig.public.appVersion || 'dev')
const sourceCodeUrl = computed(() => runtimeConfig.public.sourceCodeUrl || 'https://github.com/CodePalAI/formy-source')
const licenseUrl = 'https://www.gnu.org/licenses/agpl-3.0.html'
const contactEmail = 'support@formy.co.il'

const seoTitle = 'רישיון וקוד פתוח'
const seoDescription = 'הודעת זכויות היוצרים, רישיון GNU AGPL וקוד המקור של הגרסה הפעילה של Formy.'

const lastUpdatedDisplay = '14 באוקטובר 2026'

// The first line is the upstream notice, verbatim from LICENSE (AGPL §4, §5).
const copyrightLines = [
  'Copyright (c) 2025 OpnForm',
  'Copyright (c) 2026 CodePal',
]

// The notice and source offer the licence requires (AGPL §5(d), §13). Kept out
// of the index and the sitemap; mirrored in lib/seo/indexability-contract.js
// and nuxt.config.ts.
useOpnSeoMeta({
  title: seoTitle,
  description: seoDescription,
  robots: 'noindex, follow',
})

defineRouteRules({
  swr: 3600,
})
</script>
