<template>
  <div dir="rtl" class="min-h-full bg-surface text-ink-800">
    <!-- Hero -->
    <section
      class="relative overflow-hidden border-b border-ink-100 bg-gradient-to-b from-white to-surface-sunken/70 px-5 py-14 sm:px-6 sm:py-18 lg:px-10"
      aria-labelledby="tcp-hero-heading"
    >
      <div class="mx-auto max-w-5xl">
        <nav aria-label="פירורי לחם" class="mb-6 text-sm text-ink-500">
          <ol class="flex flex-wrap items-center gap-2">
            <li><NuxtLink to="/" class="hover:text-brand-700">בית</NuxtLink></li>
            <li aria-hidden="true">/</li>
            <li><NuxtLink to="/tools" class="hover:text-brand-700">כלים ומחשבונים</NuxtLink></li>
            <li aria-hidden="true">/</li>
            <li aria-current="page" class="font-semibold text-ink-700">מחשבון נקודות זיכוי</li>
          </ol>
        </nav>

        <p class="text-sm font-semibold text-brand-700">כלי חינמי של Formy · נקודות זיכוי בטופס 101 לשנת 2026</p>
        <h1
          id="tcp-hero-heading"
          class="mt-4 text-3xl font-bold text-ink-950 sm:text-5xl lg:leading-tight"
        >
          מחשבון נקודות זיכוי לטופס 101, לפי הטבלה של רשות המסים
        </h1>
        <p class="mt-6 max-w-2xl text-lg leading-8 text-ink-700">
          סמנו מין וילדים, ותראו <span class="font-semibold">כמה נקודות זיכוי מגיעות לכם ב-2026</span>, באילו סעיפים בחלק ח של טופס 101 מבקשים אותן ו<span class="font-semibold">כמה הן שוות</span>: ₪242 לחודש לכל נקודה, ₪2,904 לשנה. הנקודות על ילדים לפי הטבלה של רשות המסים לשנים 2024 עד 2026. חינם, בלי הרשמה, והחישוב רץ בדפדפן שלכם.
        </p>

        <div class="mt-8 flex flex-wrap items-center gap-3">
          <a
            href="#calculator"
            class="inline-flex min-h-12 items-center justify-center gap-2 rounded-lg bg-brand-gradient-strong px-6 py-3 text-base font-bold text-white shadow-glow-brand t-fast hover:brightness-105"
          >
            חישוב נקודות הזיכוי שלי
            <UIcon name="i-lucide-arrow-down" class="h-4 w-4" aria-hidden="true" />
          </a>
          <NuxtLink
            to="/templates/form-101"
            class="inline-flex min-h-12 items-center justify-center rounded-lg border border-ink-200 bg-white px-6 py-3 text-base font-semibold text-ink-800 t-fast hover:border-brand-300 hover:bg-brand-50/70 hover:no-underline"
          >
            טופס 101 להדפסה: PDF רשמי
          </NuxtLink>
        </div>

        <ul class="mt-8 flex flex-wrap gap-2" aria-label="יתרונות הכלי">
          <li
            v-for="proof in heroProof"
            :key="proof"
            class="rounded-full border border-ink-100 bg-white px-3 py-1.5 text-xs font-medium text-ink-600"
          >
            {{ proof }}
          </li>
        </ul>
      </div>
    </section>

    <!-- The tool -->
    <section id="calculator" class="scroll-mt-24 px-5 py-10 sm:px-6 sm:py-12 lg:px-10" aria-labelledby="tcp-tool-heading">
      <h2 id="tcp-tool-heading" class="sr-only">המחשבון</h2>
      <div class="mx-auto max-w-4xl">
        <ToolsTaxCreditPointsCalculator />
      </div>
    </section>

    <!-- What are credit points -->
    <section
      id="what"
      class="scroll-mt-24 bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
      aria-labelledby="tcp-what-heading"
    >
      <div class="mx-auto max-w-5xl">
        <p class="text-sm font-semibold text-brand-700">מה זה בעצם</p>
        <h2 id="tcp-what-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
          מה זה נקודות זיכוי ולמה הן שוות כסף
        </h2>
        <p class="mt-4 max-w-3xl text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
          נקודת זיכוי מורידה סכום קבוע מהמס עצמו: לא אחוז מההכנסה, אלא <span class="font-semibold">סכום בשקלים</span>. ב-2026 כל נקודה שווה <span class="font-semibold">₪242 לחודש</span>, שהם <span class="font-semibold">₪2,904 לשנה</span>. ככל שיש לכם יותר נקודות המעסיק מנכה פחות מס, ומי שמרוויח מעט יכול להגיע למס הכנסה של אפס.
        </p>
        <div class="mt-10 grid gap-5 sm:grid-cols-3">
          <div
            v-for="item in whatPoints"
            :key="item.title"
            class="rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
          >
            <div class="inline-flex h-10 w-10 items-center justify-center rounded-md bg-brand-50 text-brand-700 ring-1 ring-brand-100" aria-hidden="true">
              <UIcon :name="item.icon" class="h-5 w-5" aria-hidden="true" />
            </div>
            <h3 class="mt-4 text-lg font-bold text-ink-950">{{ item.title }}</h3>
            <p class="mt-2 text-sm leading-6 text-ink-600">{{ item.text }}</p>
          </div>
        </div>
        <p class="mt-6 max-w-3xl text-sm leading-7 text-ink-500">
          הערה חשובה: ניצול נקודות הזיכוי מוגבל לגובה המס שאתם משלמים בפועל. אם המס שלכם נמוך מהשווי המלא של הנקודות, לא "מקבלים" את ההפרש במזומן: הנקודות רק מאפסות את המס.
        </p>
      </div>
    </section>

    <!-- Who is entitled -->
    <section
      id="who"
      class="scroll-mt-24 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
      aria-labelledby="tcp-who-heading"
    >
      <div class="mx-auto max-w-5xl">
        <p class="text-sm font-semibold text-brand-700">מי זכאי</p>
        <h2 id="tcp-who-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
          למי מגיעות נקודות זיכוי, ובאיזה סעיף בטופס 101
        </h2>
        <p class="mt-4 max-w-3xl text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
          המחשבון סופר את שלוש הקבוצות הראשונות. אלה כל הסעיפים בחלק ח של טופס 101 (מעודכן ל-11.2025), עם התנאים שלהם בקצרה לפי פקודת מס הכנסה ולפי רשות המסים:
        </p>
        <div class="mt-10 grid gap-5 md:grid-cols-2">
          <div
            v-for="cat in entitlementCategories"
            :key="cat.title"
            class="rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
          >
            <div class="flex items-center gap-3">
              <span class="inline-flex h-10 w-10 items-center justify-center rounded-md bg-brand-50 text-brand-700 ring-1 ring-brand-100" aria-hidden="true">
                <UIcon :name="cat.icon" class="h-5 w-5" aria-hidden="true" />
              </span>
              <h3 class="text-lg font-bold text-ink-950">{{ cat.title }}</h3>
            </div>
            <p class="mt-2 text-xs font-semibold text-ink-500">
              {{ cat.items }}<template v-if="cat.counted"> · המחשבון סופר</template>
            </p>
            <p class="mt-2 text-sm leading-7 text-ink-600">{{ cat.text }}</p>
            <NuxtLink
              v-if="cat.link"
              :to="cat.link.to"
              class="mt-2 inline-block text-sm font-semibold text-brand-700 underline"
            >
              {{ cat.link.label }}
            </NuxtLink>
          </div>
        </div>
      </div>
    </section>

    <!-- Children reference table -->
    <section
      id="children"
      class="scroll-mt-24 bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
      aria-labelledby="tcp-children-heading"
    >
      <div class="mx-auto max-w-5xl">
        <p class="text-sm font-semibold text-brand-700">נקודות זיכוי לילדים</p>
        <h2 id="tcp-children-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
          נקודות זיכוי על ילדים ב-2026, לפי הטבלה של רשות המסים
        </h2>
        <p class="mt-4 max-w-3xl text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
          הנקודות על ילד נקבעות לפי הגיל שהילד ימלא <span class="font-semibold">במהלך שנת המס</span>, ולפי השורה של ההורה בטבלה. זו הטבלה של רשות המסים לשנים 2024 עד 2026, מספר נקודות לכל ילד:
        </p>
        <div class="mt-8 overflow-x-auto" tabindex="0" role="region" aria-labelledby="tcp-children-heading">
          <table class="w-full min-w-[40rem] border-collapse text-start text-sm">
            <thead>
              <tr class="border-b border-ink-200 align-bottom text-ink-500">
                <th scope="col" class="py-3 pe-4 text-start font-semibold">הגיל שהילד ימלא בשנת המס</th>
                <th
                  v-for="column in childTableColumns"
                  :key="column.row"
                  scope="col"
                  class="py-3 pe-4 text-start font-semibold"
                >
                  {{ column.label }}
                  <span class="block text-xs font-normal text-ink-500">טופס 101, {{ column.items }}</span>
                </th>
              </tr>
            </thead>
            <tbody class="divide-y divide-ink-100 text-ink-700">
              <tr v-for="band in childTableRows" :key="band.key">
                <th scope="row" class="py-3 pe-4 text-start font-medium text-ink-900">{{ band.label }}</th>
                <td
                  v-for="cell in band.cells"
                  :key="cell.row"
                  class="py-3 pe-4"
                >
                  {{ cell.text }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <p class="mt-4 max-w-3xl text-sm leading-7 text-ink-500">
          המקור: <a
            :href="CREDIT_POINTS_SOURCES.childrenTable"
            target="_blank"
            rel="noopener"
            class="font-medium text-brand-700 underline"
          >מדריך הטבות במס להורים עם ילדים קטנים</a> של רשות המסים, הפרק "סיכום נקודות זיכוי ילדים לשנים 2026-2024" (עודכן ב-11.5.2026, נקרא ב-5.11.2026). בשורה השנייה, בגיל 18, כתוב בטבלה "--": אין נקודות.
        </p>
        <ul class="mt-4 max-w-3xl list-disc space-y-2 ps-5 text-sm leading-7 text-ink-600">
          <li v-for="note in childTableNotes" :key="note">
            {{ note }}
          </li>
        </ul>
      </div>
    </section>

    <!-- How to claim on Form 101 -->
    <section
      id="claim"
      class="scroll-mt-24 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
      aria-labelledby="tcp-claim-heading"
    >
      <div class="mx-auto max-w-5xl">
        <p class="text-sm font-semibold text-brand-700">איך מקבלים אותן בפועל</p>
        <h2 id="tcp-claim-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
          איך מבקשים את הנקודות: טופס 101 אצל המעסיק
        </h2>
        <ol class="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          <li
            v-for="(step, index) in claimSteps"
            :key="step.title"
            class="rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
          >
            <span class="flex h-9 w-9 items-center justify-center rounded-full bg-brand-100 text-base font-bold text-brand-700">{{ index + 1 }}</span>
            <h3 class="mt-4 text-lg font-bold text-ink-950">{{ step.title }}</h3>
            <p class="mt-2 text-sm leading-6 text-ink-600">{{ step.text }}</p>
          </li>
        </ol>
        <div class="mt-8 flex flex-wrap items-center gap-3">
          <NuxtLink
            :to="primaryCta.to"
            class="inline-flex min-h-12 items-center justify-center gap-2 rounded-lg bg-brand-gradient-strong px-6 py-3 text-base font-bold text-white shadow-glow-brand t-fast hover:brightness-105"
          >
            {{ primaryCta.label }}
            <UIcon name="i-lucide-arrow-left" class="h-4 w-4" aria-hidden="true" />
          </NuxtLink>
          <NuxtLink
            to="/templates/form-101"
            class="inline-flex min-h-12 items-center justify-center rounded-lg border border-ink-200 bg-white px-6 py-3 text-base font-semibold text-ink-800 t-fast hover:border-brand-300 hover:bg-brand-50/70 hover:no-underline"
          >
            טופס 101 להדפסה: PDF רשמי
          </NuxtLink>
        </div>
      </div>
    </section>

    <!-- Privacy -->
    <section
      id="privacy"
      class="scroll-mt-24 bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
      aria-labelledby="tcp-privacy-heading"
    >
      <div class="mx-auto max-w-5xl grid gap-8 lg:grid-cols-2 lg:items-center">
        <div>
          <p class="text-sm font-semibold text-brand-700">פרטיות</p>
          <h2 id="tcp-privacy-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
            החישוב נעשה אצלכם בדפדפן &mdash; שום פרט לא נשלח לשרת
          </h2>
          <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
            כל החישוב מתבצע מקומית במכשיר שלכם. אנחנו לא שומרים את הנתונים שהזנתם, לא דורשים הרשמה ולא מבקשים אימייל. סגרתם את הדף &mdash; לא נשאר ממנו זכר אצלנו.
          </p>
        </div>
        <ul class="grid gap-3">
          <li
            v-for="point in privacyPoints"
            :key="point"
            class="flex items-start gap-3 rounded-lg border border-ink-100 bg-white p-4 text-sm leading-6 text-ink-700"
          >
            <UIcon name="i-lucide-shield-check" class="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" aria-hidden="true" />
            <span>{{ point }}</span>
          </li>
        </ul>
      </div>
    </section>

    <!-- How we checked -->
    <section
      id="how-we-checked"
      class="scroll-mt-24 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
      aria-labelledby="tcp-checked-heading"
    >
      <div class="mx-auto max-w-5xl">
        <p class="text-sm font-semibold text-brand-700">איך בדקנו</p>
        <h2 id="tcp-checked-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
          איך בדקנו את המחשבון
        </h2>
        <p class="mt-4 max-w-3xl text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
          ב-<time :datetime="CREDIT_POINTS_SOURCES.readOn">5 בנובמבר 2026</time> השווינו את המחשבון ואת הטקסט בעמוד הזה למקורות הרשמיים שלמטה. את כל 18 המספרים בטבלת הילדים, את נקודות הבסיס (2.25, ולאישה 2.75) ואת שווי הנקודה (₪242 לחודש) בודקות בדיקות אוטומטיות שרצות לפני כל עדכון של האתר. אלה שלוש דוגמאות שחישבנו ביד, והמחשבון נותן בהן את אותה תוצאה:
        </p>
        <div class="mt-8 overflow-x-auto" tabindex="0" role="region" aria-labelledby="tcp-checked-heading">
          <table class="w-full min-w-[40rem] border-collapse text-start text-sm">
            <thead>
              <tr class="border-b border-ink-200 text-ink-500">
                <th scope="col" class="py-3 pe-4 text-start font-semibold">המקרה</th>
                <th scope="col" class="py-3 pe-4 text-start font-semibold">החישוב</th>
                <th scope="col" class="py-3 pe-4 text-start font-semibold">נקודות</th>
                <th scope="col" class="py-3 pe-4 text-start font-semibold">בחודש</th>
                <th scope="col" class="py-3 text-start font-semibold">בשנה</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-ink-100 text-ink-700">
              <tr v-for="example in workedCases" :key="example.id">
                <th scope="row" class="py-3 pe-4 text-start font-medium text-ink-900">{{ example.label }}</th>
                <td class="py-3 pe-4" dir="ltr">{{ example.sum }}</td>
                <td class="py-3 pe-4 font-semibold text-ink-900">{{ example.points }}</td>
                <td class="py-3 pe-4">₪{{ example.monthly }}</td>
                <td class="py-3">₪{{ example.annual }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p class="mt-4 max-w-3xl text-sm leading-7 text-ink-500">
          בשתי הדוגמאות הראשונות האם בשורה הראשונה של הטבלה והאב בשנייה, ולכן הילד בן ה-8 שווה לאם 2 נקודות ולאב נקודה אחת. בשלישית האם הורה יחיד: 9 נקודות על הילד בשורה השלישית ועוד נקודה לפי סעיף 9.
        </p>

        <h3 id="tcp-sources-heading" class="mt-12 text-xl font-bold text-ink-950">
          המקורות
        </h3>
        <ul class="mt-4 grid gap-3" aria-labelledby="tcp-sources-heading">
          <li
            v-for="source in pageSources"
            :key="source.url"
            class="rounded-lg border border-ink-100 bg-white p-4 text-sm leading-6 text-ink-700"
          >
            <a
              :href="source.url"
              target="_blank"
              rel="noopener"
              class="font-semibold text-brand-700 underline"
            >{{ source.title }}</a>
            <span class="block text-ink-500">{{ source.note }}</span>
          </li>
        </ul>
      </div>
    </section>

    <!-- Related guides -->
    <section
      id="guides"
      class="scroll-mt-24 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
      aria-labelledby="tcp-guides-heading"
    >
      <div class="mx-auto max-w-5xl">
        <p class="text-sm font-semibold text-brand-700">להעמקה</p>
        <h2 id="tcp-guides-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
          מדריכים וכלים קשורים
        </h2>
        <ul class="mt-8 grid gap-4 sm:grid-cols-2">
          <li v-for="guide in relatedGuides" :key="guide.to">
            <NuxtLink
              :to="guide.to"
              class="flex h-full items-start gap-3 rounded-lg border border-ink-100 bg-white p-5 shadow-sm t-fast hover:border-brand-300 hover:no-underline hover:shadow-pop"
            >
              <UIcon name="i-lucide-arrow-up-left" class="mt-0.5 h-5 w-5 shrink-0 text-brand-600" aria-hidden="true" />
              <span>
                <span class="block font-semibold text-ink-900">{{ guide.title }}</span>
                <span class="mt-1 block text-sm leading-6 text-ink-500">{{ guide.text }}</span>
              </span>
            </NuxtLink>
          </li>
        </ul>
      </div>
    </section>

    <!-- FAQ -->
    <section
      id="faq"
      class="scroll-mt-24 bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
      aria-labelledby="tcp-faq-heading"
    >
      <div class="mx-auto max-w-3xl">
        <p class="text-sm font-semibold text-brand-700">שאלות נפוצות</p>
        <h2 id="tcp-faq-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
          שאלות נפוצות על נקודות זיכוי
        </h2>
        <dl class="mt-8 divide-y divide-ink-100">
          <div v-for="item in faqItems" :key="item.question" class="py-5">
            <dt class="text-lg font-semibold text-ink-950">{{ item.question }}</dt>
            <dd class="mt-2 text-base leading-8 text-ink-600">
              {{ item.answer }}
              <template v-if="item.link">
                <a
                  v-if="item.link.external"
                  :href="item.link.to"
                  target="_blank"
                  rel="noopener"
                  class="font-semibold text-brand-700 underline"
                >{{ item.link.label }}</a>
                <NuxtLink
                  v-else
                  :to="item.link.to"
                  class="font-semibold text-brand-700 underline"
                >
                  {{ item.link.label }}
                </NuxtLink>
              </template>
            </dd>
          </div>
        </dl>
      </div>
    </section>

    <!-- Who wrote the page -->
    <section id="about-page" class="scroll-mt-24 border-t border-ink-100 bg-white px-5 py-12 sm:px-6 lg:px-10" aria-labelledby="tcp-about-heading">
      <div class="mx-auto max-w-4xl rounded-lg border border-ink-100 bg-surface-muted p-6">
        <h2 id="tcp-about-heading" class="text-lg font-bold text-ink-950">מי כתב את העמוד ואיך הוא נבדק</h2>
        <p class="mt-3 text-sm leading-7 text-ink-700">
          <picture class="me-2 inline-flex shrink-0 align-middle">
            <source :srcset="publicAssetUrl(author.photo.avatarWebp)" type="image/webp">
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
          נכתב על ידי
          <NuxtLink
            v-if="authorPath"
            :to="authorPath"
            rel="author"
            class="font-semibold text-brand-700 underline"
          >{{ author.name }}</NuxtLink>
          <span v-else class="font-semibold">{{ author.name }}</span>,
          {{ author.role }}. המספרים והכללים בעמוד נבדקו מול המקורות הרשמיים שבפרק "איך בדקנו" ב-5 בנובמבר 2026. Formy אינה שירות ממשלתי והעמוד אינו ייעוץ מס: המעסיק מנכה מס לפי טופס 101, ופקיד השומה מכריע כשיש ספק.
        </p>
        <ContentProvenanceNote class="mt-3 text-ink-700" />
        <p class="mt-3 text-sm leading-7 text-ink-700">
          מצאתם משהו שכבר לא נכון? כתבו ל-<a href="mailto:support@formy.co.il" class="font-semibold text-brand-700 underline" dir="ltr">support@formy.co.il</a>.
        </p>
      </div>
    </section>

    <ToolsBusinessNextStep slug="tax-credit-points-calculator" />
  </div>
</template>

<script setup>
import ContentProvenanceNote from '~/components/global/ContentProvenanceNote.vue'
import { TOMER_GAL, authorPersonJsonLd } from '~/data/authors.js'
import { INDEXABLE_STATIC_MARKETING_PATHS } from '~/lib/seo/indexability-contract.js'
import {
  CHILD_AGE_BANDS,
  CHILD_POINT_ROWS,
  CREDIT_POINTS_SOURCES,
  WORKED_CASES,
  formatPoints,
  formatShekels,
} from '~/lib/tools/tax-credit-points.js'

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
const canonicalUrl = computed(() => (seoOrigin.value ? `${seoOrigin.value}/tools/tax-credit-points-calculator` : '/tools/tax-credit-points-calculator'))
const ogImage = computed(() => (seoOrigin.value ? `${seoOrigin.value}/img/social-preview.jpg` : '/img/social-preview.jpg'))

const author = TOMER_GAL
const authorPath = INDEXABLE_STATIC_MARKETING_PATHS.includes(author.path) ? author.path : null
const publicAssetUrl = usePublicAssetUrl()
const authorJsonLd = computed(() => (authorPath
  ? authorPersonJsonLd(author, seoOrigin.value, { image: 'avatar' })
  : { '@type': 'Person', name: author.name, alternateName: author.alternateName, jobTitle: author.jobTitle }))

const isSelfHosted = computed(
  () => !!useFeatureFlag('self_hosted', false) && !useFeatureFlag('allow_public_registration', false)
)
const shouldGoDashboard = useMarketingCtaAuth({ isAuthenticated, isLocalActorMode })

const primaryCta = computed(() => {
  if (shouldGoDashboard.value) {
    return { to: { name: 'forms-create', query: { ref: 'tools_credit_points' } }, label: 'יצירת טופס חדש' }
  }
  if (isSelfHosted.value) {
    return { to: { name: 'login', query: { ref: 'tools_credit_points' } }, label: 'כניסה ליצירת טופס' }
  }
  return { to: { name: 'register', query: { ref: 'tools_credit_points' } }, label: 'התחלה בחינם' }
})

const lastUpdatedIso = '2026-11-05'
const pageHeadline = 'מחשבון נקודות זיכוי לטופס 101, לפי הטבלה של רשות המסים'

const seoTitle = computed(() => `מחשבון נקודות זיכוי לטופס 101 ושוויין ב-2026 | ${appName.value}`)
const seoDescription = 'מחשבון נקודות זיכוי לטופס 101 לשנת 2026: סמנו מין וילדים וקבלו את הנקודות לפי טבלת רשות המסים, את הסעיפים בחלק ח ואת השווי, ₪242 לחודש לנקודה. חינם, בדפדפן.'
const seoKeywords = 'מחשבון נקודות זיכוי, נקודות זיכוי, כמה נקודות זיכוי מגיע לי, כמה נקודות זיכוי מגיעות לי, מחשבון נקודות זיכוי 2026, שווי נקודת זיכוי 2026, נקודות זיכוי לילדים, חישוב נקודות זיכוי, כמה נקודות זיכוי יש לי, נקודות זיכוי הורה יחיד, נקודות זיכוי טופס 101, נקודת זיכוי, Formy'

const heroProof = [
  'חינם, בלי הרשמה',
  'לפי טבלת רשות המסים 2024 עד 2026',
  'שווי בחודש ובשנה',
  'מספרי הסעיפים בטופס 101',
  'רץ בדפדפן שלכם',
]

const whatPoints = [
  { icon: 'i-lucide:coins', title: 'סכום בשקלים, לא אחוז', text: 'כל נקודת זיכוי מורידה ₪242 מהמס בחודש (₪2,904 בשנה), בלי קשר לגובה המשכורת.' },
  { icon: 'i-lucide:calendar-check', title: 'השווי קפוא עד 2027', text: 'בדרך כלל שווי הנקודה מתעדכן לפי המדד ב-1 בינואר. חוק ההתייעלות הכלכלית מדצמבר 2024 קבע שהסכומים הצמודים למדד לא יעודכנו בשנים 2025 עד 2027, ולכן ב-2026 הנקודה שווה כמו ב-2024.' },
  { icon: 'i-lucide:file-check', title: 'מבקשים אותן אצל המעסיק', text: 'המעסיק מנכה מס לפי מה שסימנתם בטופס 101. נקודה שלא סימנתם לא נכנסת לחישוב, עד שתעדכנו את הטופס או תבקשו החזר מס.' },
]

const itemsLabel = items => (items.length > 1 ? `סעיפים ${items.slice(0, -1).join(', ')} ו-${items[items.length - 1]}` : `סעיף ${items[0]}`)

const entitlementCategories = [
  {
    icon: 'i-lucide:user-check',
    title: 'תושב/ת ישראל',
    items: itemsLabel([1]),
    counted: true,
    text: '2 נקודות לתושב/ת ישראל ועוד רבע נקודה בעד נסיעה לעבודה: 2.25. אישה מקבלת עוד חצי נקודה: 2.75.',
  },
  {
    icon: 'i-lucide:baby',
    title: 'ילדים',
    items: itemsLabel([7, 8]),
    counted: true,
    text: 'נקודות לכל ילד לפי הגיל שימלא בשנת המס ולפי השורה של ההורה בטבלה של רשות המסים (למטה). בחלק ג של הטופס רושמים את הילדים שטרם מלאו להם 19.',
  },
  {
    icon: 'i-lucide:users',
    title: 'הורה החי בנפרד והורה יחיד',
    items: itemsLabel([6, 9, 10]),
    counted: true,
    text: 'עוד נקודה אחת לכל היותר: להורה החי בנפרד שהילדים בחזקתו, מקבל עליהם את קצבת הילדים ואין לו משק בית משותף עם אדם אחר (6); להורה יחיד (9); או להורה החי בנפרד שמשתתף בכלכלת ילדיו שאינם בחזקתו, עם פסק דין למזונות (10). בסעיף 10 הפקודה מאפשרת גם חלק מנקודה, לפי החלק בהוצאות.',
  },
  {
    icon: 'i-lucide:graduation-cap',
    title: 'סיום תואר או לימודי מקצוע',
    items: itemsLabel([15]),
    counted: false,
    text: 'נקודה או חצי נקודה לשנה אחת עד שלוש שנים, החל בשנת המס שאחרי סיום הלימודים, לפי סוג התואר או התעודה ומספר שנות הלימוד. מבקשים עם הצהרה בטופס 119.',
    link: { to: '/templates/form-119#form-119-tax-credit-points', label: 'כמה נקודות נותן כל מסלול לימודים' },
  },
  {
    icon: 'i-lucide:shield',
    title: 'חיילים משוחררים ושירות לאומי',
    items: itemsLabel([14]),
    counted: false,
    text: 'ב-36 החודשים שאחרי החודש שבו הסתיים השירות הסדיר: 1/6 נקודה לחודש למי ששירת לפחות 23 חודשים מלאים (גבר) או 22 (אישה), ו-1/12 נקודה לחודש למי ששירת פחות.',
  },
  {
    icon: 'i-lucide:shield-check',
    title: 'לוחמי מילואים',
    items: itemsLabel([16]),
    counted: false,
    text: 'לפי ימי המילואים כלוחם בשנת המס הקודמת: 30 עד 39 ימים חצי נקודה, 40 עד 49 שלושה רבעים, 50 ימים נקודה, ועוד רבע נקודה לכל 5 ימים נוספים, עד 4 נקודות. נוסף לפקודה בנובמבר 2025, עם אישור מצה"ל.',
  },
  {
    icon: 'i-lucide:plane',
    title: 'עולים חדשים',
    items: itemsLabel([4]),
    counted: false,
    text: 'מי שעלה מ-1.1.2022 מקבל נקודות במשך 54 חודשים מחודש העלייה, ומי שעלה לפני כן במשך 42 חודשים, בשיעורים שמשתנים לאורך התקופה. מי שעזב את ישראל כקטין וחזר אחרי חמש שנים לפחות נחשב עולה לעניין זה. עולים ותושבים חוזרים ותיקים שהגיעו בין 5.11.2025 ל-31.12.2026 מקבלים נוסף על כך פטור ממס על הכנסה מעבודה ומעסק, עד תקרה שנתית, בשנים 2026 עד 2030 (הוראת שעה).',
  },
  {
    icon: 'i-lucide:heart-handshake',
    title: 'ילד עם מוגבלות, בן/בת זוג, מזונות וגיל 16 עד 18',
    items: itemsLabel([5, 11, 12, 13]),
    counted: false,
    text: 'נקודה בעד בן/בת זוג שגר/ה איתכם בלי הכנסות, רק אם אחד מכם הגיע לגיל פרישה, נכה או עיוור (5). שתי נקודות לכל ילד עם מוגבלות שטרם מלאו לו 19 ושמקבלים עליו גמלת ילד נכה מהביטוח הלאומי (11). נקודה למי שנישא/ה שוב ומשלם/ת מזונות לבן/בת הזוג הקודם/ת (12). נקודה למי שמלאו לו או לבן/בת זוגו 16 וטרם 18 בשנת המס (13).',
  },
  {
    icon: 'i-lucide:info',
    title: 'הטבות בחלק ח שאינן נקודות זיכוי',
    items: itemsLabel([2, 3]),
    counted: false,
    text: 'נכות של 100% או עיוורון לצמיתות, ותגמול חודשי לפי חוק הנכים או חוק התגמולים לנפגעי פעולות איבה (2), מזכים בפטור ממס לפי תנאים. תושב/ת קבע ביישוב מזכה (3) מקבל/ת זיכוי באחוזים מההכנסה, עד תקרה. אלה אינן נקודות זיכוי, והמחשבון לא סופר אותן.',
  },
]

const ROW_HEADINGS = {
  row1: 'אישה נשואה, או הורה החי בנפרד שהילדים בחזקתו ומקבל את קצבת הילדים',
  row2: 'גבר נשוי, או הורה החי בנפרד שהילדים אינם בחזקתו או שאינו מקבל את קצבת הילדים',
  row3: 'ילד להורה אחד (הורה יחיד)',
}

const childTableColumns = Object.keys(CHILD_POINT_ROWS).map(row => ({
  row,
  label: ROW_HEADINGS[row],
  items: itemsLabel([...CHILD_POINT_ROWS[row].form101Items]),
}))

const childTableRows = CHILD_AGE_BANDS.map(band => ({
  key: band.key,
  label: band.label,
  cells: childTableColumns.map(({ row }) => ({ row, text: formatPoints(CHILD_POINT_ROWS[row].points[band.key]) })),
}))

const childTableNotes = [
  'ילד להורה אחד: ילד שטרם מלאו לו 19, שאחד מהוריו נפטר או שהוא רשום במרשם האוכלוסין בלי פרטי ההורה השני. אלמן או אלמנה שנישאו שוב: בן או בת הזוג החדשים מקבלים נקודות על הילדים, ונקודות "ילד להורה אחד" כבר לא ניתנות.',
  'בני זוג מאותו המין שרשומים כנשואים: מי שמקבל/ת את קצבת הילדים מקבל/ת את הנקודות של האם, ובן או בת הזוג את הנקודות של האב.',
  'נוסף על הנקודות שבטבלה ניתנת להורה עוד נקודה אחת לכל היותר, לפי סעיף 6, 9 או 10 (ראו למעלה). כל תושב/ת ישראל מקבל/ת גם 2.25 נקודות בסיס, ואישה חצי נקודה נוספת (סה״כ 2.75).',
]

const claimSteps = [
  { title: 'בודקים כמה מגיע', text: 'סופרים במחשבון את נקודות הבסיס ואת הנקודות על הילדים, ובודקים בחלק ח של הטופס אם מגיעות לכם נקודות נוספות.' },
  { title: 'ממלאים טופס 101', text: 'ממלאים אותו כשמתחילים לעבוד, ושוב בתחילת כל שנת מס, ומסמנים בחלק ח את הסעיפים שמתאימים לכם. על שינוי בפרטים מודיעים למעסיק תוך שבוע.' },
  { title: 'מגישים למעסיק', text: 'המעסיק מנכה את המס לפי הטופס, ומהמשכורת הבאה הנקודות כבר בחישוב. אפשר לבקש נקודות גם בתיאום מס מקוון או אצל פקיד השומה.' },
  { title: 'שכחתם? מבקשים החזר', text: 'נקודות שלא קיבלתם מבקשים בהחזר מס, עד שש שנים אחורה ורק אם שילמתם מס באותה שנה. מי שאינו חייב בדוח שנתי מגיש בקשה בטופס 135.' },
]

const privacyPoints = [
  'החישוב מתבצע בדפדפן שלכם — ללא שליחה לשרת.',
  'אין הרשמה, אין מסירת אימייל ואין התקנת תוכנה.',
  'אנחנו לא שומרים את הנתונים שהזנתם.',
  'אפשר לשנות ולחשב מחדש בכל רגע, ללא הגבלה.',
]

const workedCases = WORKED_CASES.map(example => ({
  id: example.id,
  label: example.label,
  sum: `${example.sum} = ${formatPoints(example.expected.total)}`,
  points: formatPoints(example.expected.total),
  monthly: formatShekels(example.expected.monthlyValue),
  annual: formatShekels(example.expected.annualValue),
}))

const pageSources = [
  {
    url: CREDIT_POINTS_SOURCES.childrenTable,
    title: 'רשות המסים: מדריך הטבות במס להורים עם ילדים קטנים',
    note: 'הפרק "סיכום נקודות זיכוי ילדים לשנים 2026-2024" ושווי הנקודה בשנים 2024 עד 2026. עודכן ב-11.5.2026, נקרא ב-5.11.2026.',
  },
  {
    url: CREDIT_POINTS_SOURCES.booklet,
    title: 'רשות המסים: לוח עזר לחישוב מס הכנסה ממשכורת ושכר עבודה 2026 (PDF)',
    note: 'פרק ג, שווי נקודת זיכוי: ₪242 לחודש; הקפאת עדכוני המדד בשנים 2025 עד 2027; הוראת השעה לעידוד עלייה. מעודכן לאפריל 2026, נקרא ב-5.11.2026.',
  },
  {
    url: CREDIT_POINTS_SOURCES.form101,
    title: 'רשות המסים: טופס 101, כרטיס עובד ובקשה להקלות במס (PDF)',
    note: 'חלק ח, סעיפים 1 עד 16, ודברי ההסבר. מעודכן ל-11.2025, נקרא ב-5.11.2026.',
  },
  {
    url: CREDIT_POINTS_SOURCES.ordinance,
    title: 'פקודת מס הכנסה [נוסח חדש], נבו',
    note: 'סעיפים 33א, 34, 35, 36, 36א, 37, 39א, 39ב, 40, 40א, 40ב ו-45. נוסח עדכני ליום 27.9.2026, נקרא ב-5.11.2026.',
  },
  {
    url: CREDIT_POINTS_SOURCES.rightsBooklet,
    title: 'רשות המסים: דע זכויותיך וחובותיך 2025 (PDF)',
    note: 'עולים חדשים (54 או 42 חודשים), חיילים משוחררים ונקודת הזיכוי לגיל 16 עד 18. העמוד עודכן ב-5.7.2026, נקרא ב-5.11.2026.',
  },
]

const relatedGuides = [
  { to: '/templates/form-101', title: 'טופס 101 להדפסה: PDF רשמי', text: 'הטופס שבו מבקשים מהמעסיק את נקודות הזיכוי: PDF רשמי להדפסה, בחינם וללא הרשמה.' },
  { to: '/templates/form-135', title: 'טופס 135: בקשה להחזר מס', text: 'נקודות זיכוי שלא קיבלתם בשנים קודמות? מי שאינו חייב בדוח שנתי מבקש אותן בדוח המקוצר, עד שש שנים אחורה.' },
  { to: '/blog/form-101-explained', title: 'מה זה טופס 101? הסבר פשוט על כרטיס העובד ובקשת ההקלות במס 2026', text: 'מי ממלא, מתי, ואילו נקודות זיכוי והקלות אפשר לדרוש בטופס.' },
  { to: '/templates/form-119', title: 'טופס 119 ונקודות זיכוי על לימודים', text: 'כמה נקודות נותן כל מסלול לימודים ולכמה שנים לפי פקודת מס הכנסה, וה-PDF הרשמי של רשות המסים.' },
  { to: '/templates/israeli-government-forms', title: 'כל הטפסים הממשלתיים', text: 'מרכז הטפסים של רשות המסים והביטוח הלאומי — להורדה ולמילוי דיגיטלי.' },
]

const faqItems = [
  {
    question: 'כמה נקודות זיכוי מגיעות לי?',
    answer: 'כל תושב/ת ישראל מקבל/ת 2.25 נקודות, ואישה 2.75. על זה מתווספות נקודות על ילדים לפי הגיל ולפי השורה שלכם בטבלה של רשות המסים, ולפעמים עוד נקודה להורה החי בנפרד או להורה יחיד. המחשבון למעלה סופר את כל אלה. נקודות על עלייה, שירות צבאי או לאומי, מילואים כלוחם, לימודים ועוד תלויות בתאריכים ובמסמכים, ואותן בודקים בחלק ח של טופס 101.',
  },
  {
    question: 'כמה שווה נקודת זיכוי ב-2026?',
    answer: 'נקודת זיכוי שווה ב-2026 242 ₪ לחודש (2,904 ₪ לשנה). לפי חוק ההתייעלות הכלכלית מדצמבר 2024, הסכומים הצמודים למדד לא מתעדכנים ב-1 בינואר של השנים 2025 עד 2027, ולכן השווי לא השתנה מאז 2024. המקור: לוח העזר של רשות המסים לחישוב מס הכנסה ממשכורת לשנת 2026, מעודכן לאפריל 2026, פרק ג.',
    link: { to: CREDIT_POINTS_SOURCES.booklet, label: 'לוח העזר לשנת 2026 (PDF)', external: true },
  },
  {
    question: 'איך מחשבים נקודות זיכוי על ילדים?',
    answer: 'לפי הגיל שהילד ימלא בשנת המס ולפי אחת משלוש שורות בטבלה של רשות המסים. אישה נשואה, או הורה החי בנפרד שהילדים בחזקתו ומקבל את קצבת הילדים: 2.5 בשנת הלידה, 4.5 בגיל 1 עד 2, 3.5 בגיל 3, 2.5 בגיל 4 עד 5, 2 בגיל 6 עד 17 וחצי נקודה בגיל 18. גבר נשוי, או הורה החי בנפרד שהילדים אינם בחזקתו או שאינו מקבל את קצבת הילדים: אותו הדבר עד גיל 5, נקודה אחת בגיל 6 עד 17 ואין נקודות בגיל 18. ילד להורה אחד, באותו סדר גילים: 5, 9, 7, 5, 3 וחצי נקודה.',
  },
  {
    question: 'איפה דורשים את נקודות הזיכוי?',
    answer: 'בטופס 101, שממלאים אצל המעסיק כשמתחילים לעבוד ושוב בתחילת כל שנת מס, ומעדכנים תוך שבוע כשמשהו משתנה. מסמנים בחלק ח את הסעיפים שמתאימים לכם, והמעסיק מנכה את המס לפיהם. אפשר לבקש נקודות גם בתיאום מס מקוון או אצל פקיד השומה.',
  },
  {
    question: 'מה ההבדל בין נקודת זיכוי לבין זיכוי או ניכוי?',
    answer: 'נקודת זיכוי מורידה סכום קבוע מהמס עצמו. זיכוי הוא הנחה אחוזית מסכום מסוים (למשל הפקדות לפנסיה), וניכוי מקטין את ההכנסה החייבת לפני חישוב המס. שלושתם מפחיתים את המס, אך בדרכים שונות.',
  },
  {
    question: 'מה עושים עם נקודות זיכוי שלא דרשתם?',
    answer: 'מבקשים אותן בהחזר מס, עד שש שנים אחורה. ההחזר מגיע רק אם שילמתם מס באותה שנה: הנקודות מקטינות את המס עד אפס, ונקודות שלא היה מס לקזז מולן לא מוחזרות בכסף. מי שאינו חייב בדוח שנתי מבקש את ההחזר בטופס 135.',
    link: { to: '/templates/form-135', label: 'טופס 135: בקשה להחזר מס' },
  },
  {
    question: 'האם המחשבון הזה רשמי?',
    answer: 'לא. Formy אינה שירות ממשלתי, והמחשבון אינו ייעוץ מס. המעסיק מנכה מס לפי טופס 101, ופקיד השומה מכריע כשיש ספק. לרשות המסים יש גם מחשבון נקודות זיכוי משלה.',
    link: { to: 'https://secapp.taxes.gov.il/srsimulatorNZ/#/simulator', label: 'מחשבון נקודות הזיכוי של רשות המסים', external: true },
  },
]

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
  ogImageAlt: () => `${appName.value} — מחשבון נקודות זיכוי לטופס 101`,
  twitterCard: 'summary_large_image',
  twitterTitle: seoTitle,
  twitterDescription: seoDescription,
  twitterImage: ogImage,
  breadcrumbs: [
    { name: 'בית', url: '/' },
    { name: 'כלים ומחשבונים', url: '/tools' },
    { name: 'מחשבון נקודות זיכוי', url: '/tools/tax-credit-points-calculator' },
  ],
})

useHead({
  script: [
    {
      type: 'application/ld+json',
      key: 'tcp-webpage-jsonld',
      innerHTML: computed(() => JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'WebPage',
        '@id': `${canonicalUrl.value}#webpage`,
        url: canonicalUrl.value,
        name: seoTitle.value,
        description: seoDescription,
        headline: pageHeadline,
        inLanguage: 'he-IL',
        datePublished: '2026-06-28',
        dateModified: lastUpdatedIso,
        author: authorJsonLd.value,
        isPartOf: seoOrigin.value ? { '@id': `${seoOrigin.value}/#website` } : undefined,
        publisher: seoOrigin.value ? { '@id': `${seoOrigin.value}/#organization` } : undefined,
        about: [
          { '@type': 'Thing', name: 'נקודות זיכוי' },
          { '@type': 'Thing', name: 'מס הכנסה' },
          { '@type': 'Thing', name: 'טופס 101' },
        ],
        mainEntity: { '@id': `${canonicalUrl.value}#app` },
        citation: pageSources.map(source => source.url),
      })),
    },
    {
      type: 'application/ld+json',
      key: 'tcp-app-jsonld',
      innerHTML: computed(() => JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'WebApplication',
        '@id': `${canonicalUrl.value}#app`,
        name: 'מחשבון נקודות זיכוי של Formy',
        applicationCategory: 'FinanceApplication',
        applicationSubCategory: 'Tax Credit Points Calculator',
        operatingSystem: 'Web',
        browserRequirements: 'Requires JavaScript. Runs in any modern browser.',
        inLanguage: 'he-IL',
        url: canonicalUrl.value,
        description: seoDescription,
        featureList: [
          'נקודות הבסיס: 2.25, ולאישה 2.75',
          'נקודות על ילדים לפי הטבלה של רשות המסים לשנים 2024 עד 2026',
          'הנקודה הנוספת להורה החי בנפרד ולהורה יחיד (סעיפים 6, 9 ו-10)',
          'מספרי הסעיפים בחלק ח של טופס 101',
          'שווי הנקודות בחודש ובשנה (2026)',
          'עיבוד מקומי בדפדפן ללא שליחה לשרת',
        ],
        offers: {
          '@type': 'Offer',
          price: '0',
          priceCurrency: 'ILS',
          availability: 'https://schema.org/InStock',
          url: canonicalUrl.value,
        },
        provider: seoOrigin.value ? { '@id': `${seoOrigin.value}/#organization` } : undefined,
      })),
    },
    {
      type: 'application/ld+json',
      key: 'tcp-howto-jsonld',
      innerHTML: computed(() => JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'HowTo',
        '@id': `${canonicalUrl.value}#howto`,
        name: 'איך משתמשים במחשבון נקודות הזיכוי',
        description: 'ספירת נקודות הזיכוי על בסיס וילדים לטופס 101, והשווי שלהן ב-2026, במחשבון החינמי של Formy.',
        inLanguage: 'he-IL',
        totalTime: 'PT1M',
        tool: [{ '@type': 'HowToTool', name: 'מחשבון נקודות זיכוי של Formy' }],
        step: [
          { title: 'בוחרים מין', text: 'אישה או גבר: 2.25 נקודות לתושב/ת ישראל, ולאישה 2.75.' },
          { title: 'מזינים את הילדים', text: 'כמה ילדים ימלאו בשנת המס כל גיל: נולדו השנה, 1 עד 2, 3, 4 עד 5, 6 עד 17 ו-18.' },
          { title: 'בוחרים את השורה בטבלה', text: 'אישה נשואה או הורה שמקבל את קצבת הילדים, גבר נשוי או ההורה השני, או הורה יחיד, ומסמנים אם מגיעה הנקודה הנוספת.' },
          { title: 'קוראים את התוצאה', text: 'מספר הנקודות, השווי בחודש ובשנה, והסעיפים בחלק ח של טופס 101 שבהם מבקשים אותן.' },
        ].map((step, index) => ({
          '@type': 'HowToStep',
          position: index + 1,
          name: step.title,
          text: step.text,
          url: `${canonicalUrl.value}#calculator`,
        })),
      })),
    },
    {
      type: 'application/ld+json',
      key: 'tcp-faq-jsonld',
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
