<template>
  <div dir="rtl" class="integrations-page bg-surface text-ink-800">
    <section class="relative isolate overflow-hidden border-b border-ink-100 bg-white" aria-labelledby="integrations-heading">
      <div class="integrations-hero-backdrop absolute inset-0 -z-10" aria-hidden="true" />
      <div class="mx-auto max-w-7xl px-5 py-12 sm:px-6 sm:py-16 lg:px-10 lg:py-20">
        <div class="max-w-4xl">
          <p class="text-sm font-semibold text-brand-700">
            Formy · מדריך החיבורים
          </p>
          <h1 id="integrations-heading" class="mt-3 text-3xl font-bold tracking-tight text-ink-950 sm:text-5xl lg:leading-tight">
            אינטגרציות לטפסים ב-Formy: מה מתחבר, איך ובאיזה מסלול
          </h1>
          <p class="mt-5 max-w-3xl text-lg leading-8 text-ink-700 sm:text-xl sm:leading-9">
            {{ heroAnswer }}
          </p>
          <p class="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-ink-600">
            <span>נבדק מול המוצר ב-<time :datetime="verifiedAt">{{ verifiedLabel }}</time></span>
            <span aria-hidden="true">·</span>
            <span class="inline-flex items-center gap-2">
              <picture class="flex shrink-0">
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
              <span>
                נכתב על ידי
                <NuxtLink
                  v-if="authorPath"
                  :to="authorPath"
                  class="font-semibold text-brand-700 underline-offset-2 hover:underline"
                >{{ author.name }}</NuxtLink>
                <span v-else class="font-semibold text-ink-800">{{ author.name }}</span>,
                {{ author.role }}
              </span>
            </span>
          </p>
          <div class="mt-8 flex flex-wrap items-center gap-3">
            <NuxtLink
              :to="ctaWithRef('integrations_hero_primary')"
              class="inline-flex min-h-12 items-center justify-center rounded-lg bg-brand-600 px-6 py-3 text-base font-semibold text-white shadow-[0_14px_32px_-14px_rgba(37,99,235,0.75)] t-fast hover:bg-brand-700 hover:no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2"
            >
              {{ primaryCta.label }}
            </NuxtLink>
            <NuxtLink
              :to="{ name: 'pricing', state: { ref: 'integrations_hero_pricing' } }"
              class="inline-flex min-h-12 items-center justify-center rounded-lg border border-ink-200 bg-white px-6 py-3 text-base font-semibold text-ink-800 t-fast hover:border-ink-300 hover:no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2"
            >
              מחירים ומכסות
            </NuxtLink>
          </div>
        </div>

        <h2 id="summary-heading" class="mt-12 text-xl font-bold text-ink-950">
          בקצרה: {{ groupCountLabel }} דרכים לחבר טופס
        </h2>
        <ul class="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3" aria-labelledby="summary-heading">
          <li v-for="group in directory.groups" :key="group.id">
            <a
              :href="`#group-${group.id}`"
              class="group flex h-full flex-col rounded-lg border border-ink-100 bg-white/90 p-4 t-fast hover:border-brand-200 hover:no-underline hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
            >
              <span class="flex items-center gap-2 text-base font-bold text-ink-950 group-hover:text-brand-700">
                <LandingIcon :name="groupIcons[group.id] || 'link'" class="h-5 w-5 shrink-0 text-brand-600" />
                {{ group.title }}
              </span>
              <span class="mt-1 text-sm leading-6 text-ink-600">{{ group.summary }}</span>
            </a>
          </li>
        </ul>
      </div>
    </section>

    <nav class="sticky top-[var(--site-navbar-height)] z-30 border-b border-ink-100 bg-white/90 backdrop-blur-xl" aria-label="ניווט בעמוד האינטגרציות">
      <div class="mx-auto flex max-w-7xl gap-2 overflow-x-auto px-5 py-3 sm:px-6 lg:px-10">
        <a
          v-for="section in sectionNav"
          :key="section.id"
          :href="`#${section.id}`"
          class="inline-flex min-h-9 shrink-0 items-center rounded-lg px-3 text-sm font-semibold text-ink-600 t-fast hover:bg-ink-50 hover:text-ink-950 hover:no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
        >
          {{ section.label }}
        </a>
      </div>
    </nav>

    <section
      v-for="(group, groupIndex) in directory.groups"
      :id="`group-${group.id}`"
      :key="group.id"
      :class="['scroll-mt-32 px-5 py-14 sm:px-6 sm:py-16 lg:px-10', groupIndex % 2 ? 'bg-surface-muted' : 'bg-white']"
      :aria-labelledby="`group-${group.id}-heading`"
    >
      <div class="mx-auto max-w-7xl">
        <div class="max-w-3xl">
          <h2 :id="`group-${group.id}-heading`" class="flex items-center gap-3 text-2xl font-bold tracking-tight text-ink-950 sm:text-3xl">
            <LandingIcon :name="groupIcons[group.id] || 'link'" class="h-7 w-7 shrink-0 text-brand-600" />
            {{ group.title }}
          </h2>
          <p class="mt-3 text-base leading-7 text-ink-600">
            {{ group.intro }}
          </p>
          <p v-if="group.explainer" class="mt-3 text-sm leading-6 text-ink-600">
            לא בטוחים איזה כלי אוטומציה מתאים לכם? במדריך
            <NuxtLink :to="group.explainer.path" class="font-semibold text-brand-700 underline">{{ group.explainer.label }}</NuxtLink>
            מוסבר מה Formy שולחת לכל כלי ומתי מספיק Webhook ישיר.
          </p>
        </div>

        <ul class="mt-8 grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3" :aria-labelledby="`group-${group.id}-heading`">
          <li
            v-for="entry in group.entries"
            :id="`int-${entry.id}`"
            :key="entry.id"
            class="integrations-card flex scroll-mt-32 flex-col rounded-lg border border-ink-100 bg-white p-5 shadow-sm"
          >
            <div class="flex items-start gap-3">
              <span class="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-ink-100 bg-white shadow-sm" aria-hidden="true">
                <Icon :name="entry.icon" class="h-6 w-6" dynamic />
              </span>
              <h3 class="pt-2 text-base font-bold text-ink-950">{{ entry.name }}</h3>
            </div>
            <p class="mt-3 flex flex-wrap gap-2 text-xs font-semibold">
              <span :class="['inline-flex items-center rounded-md px-2 py-1', availabilityClass(entry.availability)]">{{ entry.availability.label }}</span>
              <span
                v-if="entry.availability.trialWithheld"
                class="inline-flex items-center rounded-md bg-ink-50 px-2 py-1 text-ink-600"
              >{{ trialLabel }}</span>
              <span class="inline-flex items-center rounded-md bg-ink-50 px-2 py-1 text-ink-700">{{ entry.viaLabel }}</span>
            </p>
            <p class="mt-3 text-sm leading-6 text-ink-800">{{ entry.does }}</p>
            <p class="mt-2 text-sm leading-6 text-ink-600">
              <span class="font-semibold text-ink-800">איך מחברים:</span> {{ entry.connect }}
            </p>
            <p v-if="entry.limit" class="mt-2 text-sm leading-6 text-ink-600">
              <span class="font-semibold text-ink-800">מה לא:</span> {{ entry.limit }}
            </p>
            <ul v-if="entry.details.length" class="mt-3 space-y-1.5 text-xs leading-5 text-ink-600">
              <li v-for="detail in entry.details" :key="detail.text" class="flex gap-2">
                <span class="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-ink-300 forced-colors:bg-[CanvasText]" aria-hidden="true" />
                <span>{{ detail.text }}</span>
              </li>
            </ul>
            <div v-if="entry.buyer || entry.guide" class="mt-auto flex flex-col gap-1 pt-4">
              <NuxtLink
                v-if="entry.buyer"
                :to="entry.buyer.path"
                class="inline-flex min-h-10 items-center gap-1 self-start text-sm font-semibold text-brand-700 hover:underline"
              >
                {{ entry.buyer.label }}
                <LandingIcon name="arrowLeft" class="h-4 w-4" />
              </NuxtLink>
              <NuxtLink
                v-if="entry.guide"
                :to="entry.guide.path"
                class="inline-flex min-h-10 items-center gap-1 self-start text-sm font-semibold text-brand-700 hover:underline"
              >
                {{ entry.guide.label }}
                <LandingIcon name="arrowLeft" class="h-4 w-4" />
              </NuxtLink>
            </div>
          </li>
        </ul>
      </div>
    </section>

    <section id="setup" class="scroll-mt-32 border-y border-ink-100 bg-white px-5 py-14 sm:px-6 sm:py-16 lg:px-10" aria-labelledby="setup-heading">
      <div class="mx-auto max-w-4xl">
        <h2 id="setup-heading" class="text-2xl font-bold tracking-tight text-ink-950 sm:text-3xl">
          איך מוסיפים חיבור לטופס
        </h2>
        <p class="mt-3 text-base leading-7 text-ink-600">
          כל החיבורים המובנים נוספים מאותו מקום בטופס, וכך גם Zapier, ‏n8n וכלים דומים, דרך כרטיס ה-Webhook. עוזרי AI, כלי מדידה ו-API מחברים במקום אחר, כמו שכתוב בכרטיס של כל אחד מהם.
        </p>
        <ol class="mt-6 space-y-4">
          <li v-for="(step, index) in setupSteps" :key="step" class="flex items-start gap-3">
            <span class="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-50 text-sm font-bold text-brand-700 ring-1 ring-inset ring-brand-200" aria-hidden="true">{{ index + 1 }}</span>
            <span class="pt-1 text-base leading-7 text-ink-800">{{ step }}</span>
          </li>
        </ol>
        <div class="mt-10 grid grid-cols-1 gap-8 md:grid-cols-2">
          <figure
            v-for="shot in screenshotList"
            :key="shot.key"
            :class="['overflow-hidden rounded-lg border border-ink-100 bg-surface-muted', shot.key === 'tab' ? 'md:col-span-2' : '']"
          >
            <picture>
              <CaptureSources
                :jpg="shot.jpg"
                :webp="shot.webp"
                :sizes="shot.sizes"
              />
              <img
                :src="publicAssetUrl(shot.jpg)"
                :width="shot.width"
                :height="shot.height"
                :alt="shot.alt"
                loading="lazy"
                decoding="async"
                class="block h-auto w-full"
              >
            </picture>
            <figcaption class="border-t border-ink-100 bg-white p-3 text-sm leading-6 text-ink-600">
              {{ shot.caption }}
            </figcaption>
          </figure>
        </div>
      </div>
    </section>

    <section id="tasks" class="scroll-mt-32 bg-surface-muted px-5 py-14 sm:px-6 sm:py-16 lg:px-10" aria-labelledby="tasks-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="tasks-heading" class="text-2xl font-bold tracking-tight text-ink-950 sm:text-3xl">
          מה רוצים שיקרה עם כל תגובה?
        </h2>
        <p class="mt-3 max-w-3xl text-base leading-7 text-ink-600">
          המטרות הנפוצות, החיבור שעושה כל אחת והמסלול שהיא צריכה. שם החיבור מוביל לכרטיס שלו בעמוד.
        </p>
        <div class="mt-8 overflow-x-auto rounded-lg border border-ink-100 bg-white shadow-sm">
          <table class="w-full min-w-[560px] border-collapse text-start text-sm">
            <caption class="sr-only">מטרה, החיבור שמבצע אותה והמסלול שהוא דורש</caption>
            <thead>
              <tr class="border-b border-ink-100 bg-surface-muted">
                <th scope="col" class="w-2/5 p-4 text-start font-bold text-ink-950">המטרה</th>
                <th scope="col" class="p-4 text-start font-bold text-ink-950">החיבור והמסלול</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="task in tasks" :key="task.id" class="border-b border-ink-100 align-top last:border-b-0">
                <th scope="row" class="p-4 text-start font-semibold text-ink-900">{{ task.job }}</th>
                <td class="p-4 leading-7 text-ink-700">
                  <template v-for="(option, index) in task.options" :key="option.id">
                    <a :href="`#${option.anchor}`" class="font-semibold text-brand-700 underline-offset-2 hover:underline">{{ option.name }}</a>
                    <span class="text-ink-600"> ({{ option.label }})</span><span v-if="index < task.options.length - 1"> · </span>
                  </template>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <p class="mt-6 max-w-3xl text-base leading-7 text-ink-600">
          להוריד את התגובות לקובץ לא צריך חיבור: מלשונית התגובות של כל טופס מייצאים לגיליון Excel, ל-CSV, ל-JSON או לקובץ ZIP של PDF ושל קבצים, בכל המסלולים.
          <NuxtLink to="/features/responses-and-exports" class="font-semibold text-brand-700 underline">ייצוא תגובות לאקסל ול-CSV</NuxtLink>.
        </p>
      </div>
    </section>

    <section id="plans" class="scroll-mt-32 bg-white px-5 py-14 sm:px-6 sm:py-16 lg:px-10" aria-labelledby="plans-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="plans-heading" class="text-2xl font-bold tracking-tight text-ink-950 sm:text-3xl">
          איזה מסלול צריך לכל חיבור
        </h2>
        <p class="mt-3 max-w-3xl text-base leading-7 text-ink-600">
          נכון ל-{{ verifiedLabel }}, מאותה טבלת מסלולים שעמוד המחירים מציג. כל מסלול כולל גם את מה שמעליו. חיבור דרך כלי אוטומציה זמין בצד של Formy בכל המסלולים, ואת המחיר בצד של הכלי עצמו בודקים אצלו.
        </p>
        <div class="mt-8 overflow-x-auto rounded-lg border border-ink-100 bg-white shadow-sm">
          <table class="w-full min-w-[560px] border-collapse text-start text-sm">
            <caption class="sr-only">החיבורים שנפתחים בכל מסלול של Formy</caption>
            <thead>
              <tr class="border-b border-ink-100 bg-surface-muted">
                <th scope="col" class="w-36 p-4 text-start font-bold text-ink-950">מסלול</th>
                <th scope="col" class="p-4 text-start font-bold text-ink-950">מה נפתח בו</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in plans" :key="row.tier" class="border-b border-ink-100 align-top last:border-b-0">
                <th scope="row" class="p-4 text-start font-semibold text-ink-900">{{ row.tier === 'free' ? 'כל המסלולים, כולל החינמי' : row.label }}</th>
                <td class="p-4 leading-7 text-ink-700">{{ row.items.join(PLAN_ITEM_SEPARATOR) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p class="mt-4 text-sm text-ink-600">
          המחירים מפורטים ב<NuxtLink to="/pricing" class="font-semibold text-brand-700 underline">עמוד המחירים</NuxtLink>, וכל מה ש-Formy יודעת לעשות, לא רק חיבורים, ב<NuxtLink to="/features" class="font-semibold text-brand-700 underline">מדריך היכולות</NuxtLink>.
        </p>
      </div>
    </section>

    <section v-if="limits.length" id="limits" class="scroll-mt-32 border-y border-ink-100 bg-surface-muted px-5 py-14 sm:px-6 sm:py-16 lg:px-10" aria-labelledby="limits-heading">
      <div class="mx-auto max-w-7xl">
        <div class="max-w-3xl">
          <h2 id="limits-heading" class="text-2xl font-bold tracking-tight text-ink-950 sm:text-3xl">
            מה עוד לא מתחבר, נכון ל-{{ verifiedLabel }}
          </h2>
          <p class="mt-3 text-base leading-7 text-ink-600">
            חיבורים שעוזרי AI ואתרי השוואה מייחסים לפעמים ל-Formy, ומה עושים במקומם.
          </p>
        </div>
        <ul class="mt-8 grid grid-cols-1 gap-4 md:grid-cols-3">
          <li
            v-for="limit in limits"
            :id="`limit-${limit.id}`"
            :key="limit.id"
            class="flex flex-col rounded-lg border border-ink-100 bg-white p-5"
          >
            <h3 class="text-base font-bold text-ink-950">{{ limit.title }}</h3>
            <p class="mt-2 text-sm leading-6 text-ink-700">{{ limit.text }}</p>
            <div v-if="limit.owner || limit.guide" class="mt-auto flex flex-col gap-1 pt-3">
              <NuxtLink
                v-if="limit.owner"
                :to="limit.owner.path"
                class="inline-flex min-h-10 items-center gap-1 self-start text-sm font-semibold text-brand-700 hover:underline"
              >
                {{ limit.owner.label }}
                <LandingIcon name="arrowLeft" class="h-4 w-4" />
              </NuxtLink>
              <NuxtLink
                v-if="limit.guide"
                :to="limit.guide.path"
                class="inline-flex min-h-10 items-center gap-1 self-start text-sm font-semibold text-brand-700 hover:underline"
              >
                {{ limit.guide.label }}
                <LandingIcon name="arrowLeft" class="h-4 w-4" />
              </NuxtLink>
            </div>
          </li>
        </ul>
      </div>
    </section>

    <section id="faq" class="scroll-mt-32 bg-white px-5 py-14 sm:px-6 sm:py-16 lg:px-10" aria-labelledby="faq-heading">
      <div class="mx-auto max-w-4xl">
        <h2 id="faq-heading" class="text-2xl font-bold tracking-tight text-ink-950 sm:text-3xl">
          שאלות נפוצות על אינטגרציות ב-Formy
        </h2>
        <div class="integrations-faq mt-8 divide-y divide-ink-100 rounded-lg border border-ink-100 bg-white">
          <details
            v-for="item in faqItems"
            :key="item.question"
            class="group p-5 open:bg-surface-muted/60"
          >
            <summary class="flex cursor-pointer list-none items-center justify-between gap-4 text-start text-base font-bold text-ink-950">
              <span>{{ item.question }}</span>
              <span class="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-ink-200 text-ink-500 t-fast group-open:rotate-45 group-open:border-brand-200 group-open:text-brand-700" aria-hidden="true">+</span>
            </summary>
            <p class="mt-3 max-w-3xl text-sm leading-7 text-ink-700">{{ item.answer }}</p>
          </details>
        </div>
      </div>
    </section>

    <section id="about-page" class="scroll-mt-32 bg-surface-muted px-5 py-12 sm:px-6 lg:px-10" aria-labelledby="about-page-heading">
      <div class="mx-auto max-w-4xl rounded-lg border border-ink-100 bg-white p-6">
        <h2 id="about-page-heading" class="text-lg font-bold text-ink-950">
          מי כתב את העמוד ואיך הוא נבדק
        </h2>
        <p class="mt-3 text-sm leading-7 text-ink-700">
          נכתב על ידי
          <NuxtLink
            v-if="authorPath"
            :to="authorPath"
            class="font-semibold text-brand-700 underline"
          >{{ author.name }}</NuxtLink>
          <span v-else class="font-semibold">{{ author.name }}</span>,
          {{ author.role }}. כל חיבור בעמוד נבדק מול הקוד ומול formy.co.il ב-{{ verifiedLabel }}: רשימת החיבורים שהעורך מציג, מתגי השירות בייצור וטבלת המסלולים. המסלול שליד כל חיבור נקרא מאותה טבלה שעמוד המחירים ועמוד היכולות מציגים, ומתעדכן איתה. כלי AI עזרו בטיוטה ובמחקר, ו{{ author.name }} ערך ואישר את העמוד.
        </p>
        <OwnerReviewNote class="mt-3 text-sm leading-7 text-ink-700" />
        <p class="mt-3 text-sm leading-7 text-ink-700">
          איך אנחנו כותבים ובודקים תוכן:
          <NuxtLink to="/editorial-policy" class="font-semibold text-brand-700 underline">מדיניות התוכן</NuxtLink>.
          מצאתם חיבור שחסר כאן, או משהו שכבר לא נכון? כתבו ל-<a href="mailto:support@formy.co.il" class="font-semibold text-brand-700 underline" dir="ltr">support@formy.co.il</a>.
        </p>
      </div>
    </section>

    <section class="bg-ink-950 px-5 py-14 text-white sm:px-6 lg:px-10" aria-labelledby="integrations-final-heading">
      <div class="mx-auto flex max-w-7xl flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
        <div class="max-w-2xl">
          <h2 id="integrations-final-heading" class="text-3xl font-bold text-white tracking-tight sm:text-4xl">
            לבנות טופס ולחבר אותו
          </h2>
          <p class="mt-3 text-base leading-7 text-white/75">
            {{ finalCtaText }}
          </p>
        </div>
        <div class="flex flex-wrap gap-3">
          <NuxtLink
            :to="ctaWithRef('integrations_final_primary')"
            class="inline-flex min-h-12 items-center justify-center rounded-lg bg-white px-6 py-3 text-base font-bold text-ink-950 t-fast hover:bg-brand-50 hover:no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-ink-950"
          >
            {{ primaryCta.label }}
          </NuxtLink>
          <NuxtLink
            :to="{ name: 'templates', state: { ref: 'integrations_final_templates' } }"
            class="inline-flex min-h-12 items-center justify-center rounded-lg border border-white/25 px-6 py-3 text-base font-bold text-white t-fast hover:border-white/50 hover:bg-white/10 hover:no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-ink-950"
          >
            עיון בתבניות
          </NuxtLink>
        </div>
      </div>
    </section>
  </div>
</template>

<script setup>
import CaptureSources from '~/components/pages/CaptureSources.vue'
import { authorPersonJsonLd } from '~/data/authors.js'
import {
  INTEGRATION_SCREENSHOTS,
  INTEGRATION_SETUP_STEPS,
  INTEGRATIONS_DIRECTORY_AUTHOR,
  INTEGRATIONS_DIRECTORY_VERIFIED_AT,
} from '~/data/integrations/directory.js'
import {
  buildIntegrationsFaq,
  buildIntegrationsItemList,
  integrationsByPlan,
  integrationsFinalCtaText,
  integrationsHeroAnswer,
  integrationsMetaDescription,
  INTEGRATIONS_VERIFIED_LABEL,
  PLAN_ITEM_SEPARATOR,
  resolveIntegrationLimits,
  resolveIntegrationsDirectory,
  resolveTasks,
} from '~/lib/integrations/directory.js'
import { authorPagePath, AVAILABILITY_LABELS } from '~/lib/seo/capability-directory.js'

definePageMeta({
  stickyNavbar: true,
  middleware: ['root-redirect', 'self-hosted'],
})

defineRouteRules({
  swr: 3600,
})

const runtimeConfig = useRuntimeConfig()
const { isAuthenticated, isLocalActorMode } = useCurrentActor()

const appName = computed(() => runtimeConfig.public.appName || 'Formy')
const seoOrigin = computed(() => String(runtimeConfig.public.appUrl || '').replace(/\/$/, ''))
const canonicalUrl = computed(() => (seoOrigin.value ? `${seoOrigin.value}/integrations` : '/integrations'))
const ogImage = computed(() => (seoOrigin.value ? `${seoOrigin.value}/img/social-preview.jpg` : '/img/social-preview.jpg'))
const isSelfHosted = computed(
  () => !!useFeatureFlag('self_hosted', false) && !useFeatureFlag('allow_public_registration', false)
)
const shouldGoDashboard = useMarketingCtaAuth({ isAuthenticated, isLocalActorMode })

const primaryCta = computed(() => {
  if (shouldGoDashboard.value) {
    return { to: { name: 'forms-create' }, label: 'יצירת טופס חדש' }
  }
  if (isSelfHosted.value) {
    return { to: { name: 'login', query: { ref: 'integrations' } }, label: 'כניסה ליצירת טופס' }
  }
  return { to: { name: 'register', query: { ref: 'integrations' } }, label: 'פתיחת חשבון' }
})

const ctaWithRef = (refName) => {
  const base = primaryCta.value.to
  if (typeof base === 'string') return { path: base, query: { ref: refName } }
  return { ...base, query: { ...(base.query || {}), ref: refName } }
}

// The cards are resolved against the same feature flags and plan matrix the
// rest of the site reads. Both are loaded during SSR and carried in the
// payload, so the server and the browser render the same badges.
const featureFlags = useState('featureFlags', () => ({}))
const { matrix } = usePlanMatrix()
const directoryOptions = computed(() => ({ matrix: matrix.value, flags: featureFlags.value || {} }))
const directory = computed(() => resolveIntegrationsDirectory(directoryOptions.value))
const tasks = computed(() => resolveTasks(directory.value.entries, directoryOptions.value))
const plans = computed(() => integrationsByPlan(directory.value.entries, directoryOptions.value))
const limits = computed(() => resolveIntegrationLimits(directoryOptions.value))
const faqItems = computed(() => buildIntegrationsFaq(directory.value, { ...directoryOptions.value, limits: limits.value }))
const setupSteps = INTEGRATION_SETUP_STEPS
// The integrations tab first and full width, then the catalogue and the events
// history side by side (data/integrations/directory.js). Each capture's
// `sizes` is its box in the setup section: a max-w-4xl (896px) column inside
// the section's px-5/sm:px-6/lg:px-10 padding, two columns 32px apart from md.
const SCREENSHOT_SIZES = {
  full: '(min-width: 944px) 896px, calc(100vw - 2.5rem)',
  half: '(min-width: 944px) 432px, (min-width: 768px) calc(50vw - 40px), calc(100vw - 2.5rem)',
}
const screenshotList = ['tab', 'catalog', 'events'].map((key) => ({
  key,
  ...INTEGRATION_SCREENSHOTS[key],
  sizes: key === 'tab' ? SCREENSHOT_SIZES.full : SCREENSHOT_SIZES.half,
}))

const author = INTEGRATIONS_DIRECTORY_AUTHOR
const authorPath = authorPagePath()
const publicAssetUrl = usePublicAssetUrl()
// The URL the page's <img> loads (the asset CDN in production), made absolute,
// so an ImageObject names the image the reader sees (docs/seo/images/README.md).
const absoluteAsset = (assetPath) => {
  const url = publicAssetUrl(assetPath)
  return /^https?:\/\//.test(url) ? url : (seoOrigin.value ? `${seoOrigin.value}${url}` : url)
}
const verifiedAt = INTEGRATIONS_DIRECTORY_VERIFIED_AT
const verifiedLabel = INTEGRATIONS_VERIFIED_LABEL
const trialLabel = AVAILABILITY_LABELS.trial

const heroAnswer = computed(() => integrationsHeroAnswer(directory.value, { limits: limits.value }))
const finalCtaText = computed(() => integrationsFinalCtaText(directory.value))

const HEBREW_COUNTS = ['', 'אחת', 'שתי', 'שלוש', 'ארבע', 'חמש', 'שש', 'שבע', 'שמונה', 'תשע', 'עשר']
const groupCountLabel = computed(() => HEBREW_COUNTS[directory.value.groups.length] || String(directory.value.groups.length))

const groupIcons = {
  native: 'bolt',
  platform: 'webhook',
  ai: 'sparkles',
  measurement: 'chart',
  developers: 'code',
  arrangement: 'receipt',
}

const availabilityClass = (availability) => {
  if (availability.status === 'unavailable') return 'bg-ink-100 text-ink-700'
  if (availability.status === 'pilot') return 'bg-violet-50 text-violet-800'
  if (availability.status === 'on-request') return 'bg-amber-50 text-amber-800'
  if (availability.tier === 'free') return 'bg-emerald-50 text-emerald-800'
  return 'bg-brand-50 text-brand-800'
}

const sectionNav = computed(() => [
  ...directory.value.groups.map((group) => ({ id: `group-${group.id}`, label: group.title })),
  { id: 'setup', label: 'איך מחברים' },
  { id: 'tasks', label: 'לפי מטרה' },
  { id: 'plans', label: 'לפי מסלול' },
  ...(limits.value.length ? [{ id: 'limits', label: 'מה עוד לא' }] : []),
  { id: 'faq', label: 'שאלות נפוצות' },
])

const seoTitle = 'אינטגרציות לטפסים: מה מתחבר, איך ובאיזה מסלול | Formy'
const seoDescription = computed(() => integrationsMetaDescription(directory.value, { ...directoryOptions.value, limits: limits.value }))

useOpnSeoMeta({
  title: seoTitle,
  description: seoDescription,
  ogTitle: seoTitle,
  ogDescription: seoDescription,
  ogType: 'website',
  ogLocale: 'he_IL',
  ogSiteName: () => appName.value,
  ogUrl: canonicalUrl,
  ogImage,
  ogImageAlt: () => `${appName.value} - אינטגרציות לטפסים`,
  twitterCard: 'summary_large_image',
  twitterTitle: seoTitle,
  twitterDescription: seoDescription,
  twitterImage: ogImage,
  breadcrumbs: [
    { name: 'בית', url: '/' },
    { name: 'אינטגרציות', url: '/integrations' },
  ],
})

// The same Person node every guide's byline emits (client/data/authors.js). It
// names the author page, so it is used only while that page is live; its
// `image` is the avatar the hero byline shows.
const authorJsonLd = computed(() => (authorPath
  ? authorPersonJsonLd(author, seoOrigin.value, { image: 'avatar' })
  : { '@type': 'Person', name: author.name, alternateName: author.alternateName, jobTitle: author.jobTitle }))

useHead({
  script: [
    {
      type: 'application/ld+json',
      key: 'integrations-collection-jsonld',
      innerHTML: computed(() => JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'CollectionPage',
        '@id': `${canonicalUrl.value}#webpage`,
        url: canonicalUrl.value,
        name: seoTitle,
        description: seoDescription.value,
        inLanguage: 'he-IL',
        dateModified: verifiedAt,
        isPartOf: seoOrigin.value ? { '@id': `${seoOrigin.value}/#website` } : undefined,
        about: seoOrigin.value ? { '@id': `${seoOrigin.value}/#organization` } : undefined,
        author: authorJsonLd.value,
        // The integrations tab is the page's representative image: a real
        // capture of where every connection on this page is added.
        primaryImageOfPage: {
          '@type': 'ImageObject',
          url: absoluteAsset(INTEGRATION_SCREENSHOTS.tab.jpg),
          width: INTEGRATION_SCREENSHOTS.tab.width,
          height: INTEGRATION_SCREENSHOTS.tab.height,
          caption: INTEGRATION_SCREENSHOTS.tab.caption,
        },
        mainEntity: { '@id': `${canonicalUrl.value}#integrations` },
      })),
    },
    {
      type: 'application/ld+json',
      key: 'integrations-itemlist-jsonld',
      innerHTML: computed(() => JSON.stringify(buildIntegrationsItemList(directory.value.entries, {
        origin: seoOrigin.value,
        id: `${canonicalUrl.value}#integrations`,
        name: `האינטגרציות של ${appName.value}`,
      }))),
    },
    {
      type: 'application/ld+json',
      key: 'integrations-faq-jsonld',
      innerHTML: computed(() => JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'FAQPage',
        '@id': `${canonicalUrl.value}#faq`,
        inLanguage: 'he-IL',
        isPartOf: seoOrigin.value ? { '@id': `${seoOrigin.value}/#website` } : undefined,
        mainEntity: faqItems.value.map((item) => ({
          '@type': 'Question',
          name: item.question,
          acceptedAnswer: { '@type': 'Answer', text: item.answer },
        })),
      })),
    },
  ],
})
</script>

<style scoped>
.integrations-hero-backdrop {
  background:
    radial-gradient(60% 70% at 18% 18%, rgba(37, 99, 235, 0.1) 0%, rgba(37, 99, 235, 0) 70%),
    linear-gradient(180deg, #f8fbff 0%, #ffffff 70%);
}

.integrations-card {
  contain: paint;
}

.integrations-faq summary::-webkit-details-marker {
  display: none;
}
</style>
