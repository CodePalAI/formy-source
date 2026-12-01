<template>
  <div dir="rtl" class="min-h-full bg-surface text-ink-800" data-testid="compare-switch-page">
    <section class="border-b border-ink-100 bg-gradient-to-b from-white to-surface-sunken/70 px-5 pb-10 pt-4 sm:px-6 sm:py-14 lg:px-10 lg:py-20">
      <div class="mx-auto max-w-4xl">
        <NuxtLink to="/compare" class="inline-flex min-h-11 items-center gap-2 text-sm font-medium text-brand-700 hover:text-brand-800">
          <UIcon name="i-lucide-arrow-right" class="h-4 w-4" aria-hidden="true" />
          כל ההשוואות
        </NuxtLink>
        <p class="mt-2 text-sm font-semibold text-brand-600 sm:mt-4">{{ page.eyebrow }}</p>
        <h1 class="mt-2 max-w-3xl text-balance text-2xl font-bold leading-tight text-ink-950 sm:text-4xl lg:text-5xl">
          {{ page.title }}
        </h1>
        <p class="mt-4 max-w-2xl text-base leading-7 text-ink-600 sm:mt-5 sm:text-lg sm:leading-8">
          {{ page.subtitle }}
        </p>
        <div class="mt-6 flex flex-wrap items-center gap-3 sm:mt-8">
          <NuxtLink
            :to="{ name: 'register', query: { ref: `compare_${page.slug}` } }"
            class="inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-brand-gradient-strong px-6 py-3 text-sm font-semibold text-white shadow-glow-brand t-fast hover:brightness-105"
          >
            {{ page.primaryCta }}
            <UIcon name="i-lucide-arrow-left" class="h-4 w-4" aria-hidden="true" />
          </NuxtLink>
          <NuxtLink
            :to="{ name: 'templates', state: { ref: `compare_${page.slug}` } }"
            class="inline-flex min-h-11 items-center justify-center rounded-full border border-ink-200 bg-white px-6 py-3 text-sm font-semibold text-ink-800 t-fast hover:border-brand-200 hover:bg-brand-50/70"
          >
            {{ page.secondaryCta }}
          </NuxtLink>
        </div>
      </div>
    </section>

    <section class="px-5 pt-10 sm:px-6 sm:pt-14 lg:px-10">
      <div class="mx-auto max-w-4xl">
        <p class="mb-2 text-sm leading-6 text-ink-500" data-testid="compare-byline">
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
          מדריך מעבר מאת
          <NuxtLink
            :to="author.path"
            rel="author"
            class="font-semibold text-ink-700 underline decoration-ink-300 underline-offset-4 hover:text-brand-700"
          >{{ author.name }}</NuxtLink>, {{ author.role }}. ל-Formy יש עניין מסחרי בבחירה שלכם. העובדות בעמוד הן על Formy<template v-if="page.lawLevels"> ועל החוק</template>, ואת התשובות לשאלות על החשבון הקיים בודקים בחשבון שלכם.
          <NuxtLink
            to="/compare#method"
            class="font-semibold text-ink-700 underline decoration-ink-300 underline-offset-4 hover:text-brand-700"
            data-testid="compare-method-link"
          >איך אנחנו משווים</NuxtLink>
        </p>
        <ContentProvenanceNote
          :last-verified="page.provenance?.lastVerified ?? null"
          :author="author.id"
          class="text-ink-500"
        />
      </div>
    </section>

    <section aria-labelledby="compare-switch-checks" class="px-5 py-12 sm:px-6 sm:py-16 lg:px-10">
      <div class="mx-auto max-w-4xl">
        <h2 id="compare-switch-checks" class="text-2xl font-bold tracking-tight text-ink-950 sm:text-3xl">
          {{ page.checks.title }}
        </h2>
        <ul class="mt-6 grid gap-3 sm:grid-cols-2">
          <li
            v-for="item in page.checks.items"
            :key="item.title"
            class="rounded-lg border border-ink-100 bg-white p-5"
          >
            <h3 class="text-base font-semibold text-ink-950">{{ item.title }}</h3>
            <p class="mt-1 text-sm leading-7 text-ink-600">{{ item.body }}</p>
          </li>
        </ul>
      </div>
    </section>

    <section class="border-y border-ink-100 bg-surface-muted px-5 py-12 sm:px-6 sm:py-16 lg:px-10">
      <div class="mx-auto max-w-5xl">
        <h2 id="compare-switch-formy" class="text-2xl font-bold tracking-tight text-ink-950 sm:text-3xl">
          {{ page.formyFacts.title }}
        </h2>
        <div class="mt-6 overflow-x-auto rounded-lg border border-ink-100 bg-white shadow-sm" role="region" tabindex="0" aria-labelledby="compare-switch-formy">
          <table class="w-full min-w-[32rem] border-collapse text-start text-sm">
            <caption class="sr-only">{{ page.formyFacts.title }}</caption>
            <thead>
              <tr class="border-b border-ink-100 bg-surface-sunken/50">
                <th scope="col" class="px-5 py-4 text-start font-semibold text-ink-700">הצורך</th>
                <th scope="col" class="px-5 py-4 text-start font-semibold text-brand-700">ב-Formy</th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="row in page.formyFacts.rows"
                :key="row.need"
                class="border-b border-ink-50 last:border-b-0"
              >
                <th scope="row" class="w-40 px-5 py-4 text-start align-top font-medium text-ink-900">{{ row.need }}</th>
                <td class="px-5 py-4 leading-7 text-ink-700">{{ row.formy }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </section>

    <section v-if="page.lawLevels" aria-labelledby="compare-switch-law" class="px-5 py-12 sm:px-6 sm:py-16 lg:px-10">
      <div class="mx-auto max-w-4xl rounded-lg border border-ink-200 bg-white p-6 shadow-sm sm:p-8">
        <h2 id="compare-switch-law" class="text-2xl font-bold tracking-tight text-ink-950 sm:text-3xl">
          {{ lawLevels.title }}
        </h2>
        <p class="mt-4 text-base leading-8 text-ink-600">{{ lawLevels.intro }}</p>
        <dl class="mt-4 space-y-4">
          <div v-for="level in lawLevels.levels" :key="level.name">
            <dt class="text-base font-semibold text-ink-950">{{ level.name }}</dt>
            <dd class="mt-1 text-sm leading-7 text-ink-700">{{ level.body }}</dd>
          </div>
        </dl>
        <p class="mt-5 text-sm leading-7 text-ink-700">{{ lawLevels.formy }}</p>
        <p class="mt-3 text-sm leading-7 text-ink-700">{{ lawLevels.requirement }}</p>
        <p class="mt-3 text-sm font-medium leading-7 text-ink-700">{{ lawLevels.disclaimer }}</p>
        <ul class="mt-4 space-y-2 text-sm">
          <li v-for="link in lawLevels.links" :key="link.href">
            <a
              :href="link.href"
              class="font-medium text-brand-700 underline underline-offset-4 hover:text-brand-800"
              rel="noopener"
              target="_blank"
            >{{ link.label }}<span class="sr-only"> (נפתח בכרטיסייה חדשה)</span></a>
          </li>
        </ul>
      </div>
    </section>

    <section aria-labelledby="compare-switch-migration" class="border-y border-ink-100 bg-surface-muted px-5 py-12 sm:px-6 sm:py-16 lg:px-10">
      <div class="mx-auto max-w-4xl">
        <h2 id="compare-switch-migration" class="text-2xl font-bold tracking-tight text-ink-950 sm:text-3xl">
          {{ page.migrationTitle }}
        </h2>
        <ol class="mt-6 space-y-4">
          <li
            v-for="(step, index) in page.migrationSteps"
            :key="step.title"
            class="flex gap-4 rounded-lg border border-ink-100 bg-white p-5"
          >
            <span class="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-50 text-sm font-bold text-brand-700" aria-hidden="true">
              {{ index + 1 }}
            </span>
            <div>
              <h3 class="text-base font-semibold text-ink-950">{{ step.title }}</h3>
              <p class="mt-1 text-sm leading-7 text-ink-600">{{ step.body }}</p>
            </div>
          </li>
        </ol>
      </div>
    </section>

    <section aria-labelledby="compare-switch-links" class="px-5 py-12 sm:px-6 sm:py-16 lg:px-10">
      <div class="mx-auto max-w-5xl">
        <h2 id="compare-switch-links" class="text-2xl font-bold tracking-tight text-ink-950 sm:text-3xl">
          תבניות ומדריכים ב-Formy
        </h2>
        <ul class="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <li v-for="link in formyLinks" :key="link.to" class="flex">
            <NuxtLink
              :to="link.to"
              class="flex w-full items-center gap-3 rounded-lg border border-ink-100 bg-white p-5 text-sm font-semibold text-ink-800 t-fast hover:border-brand-200 hover:text-brand-700 hover:shadow-sm"
            >
              <UIcon name="i-lucide-book-open" class="h-4 w-4 shrink-0 text-brand-500" aria-hidden="true" />
              {{ link.label }}
            </NuxtLink>
          </li>
        </ul>
      </div>
    </section>

    <section aria-labelledby="compare-switch-faq" class="border-t border-ink-100 bg-surface-muted px-5 py-12 sm:px-6 sm:py-16 lg:px-10">
      <div class="mx-auto grid max-w-5xl gap-8 lg:grid-cols-12">
        <h2 id="compare-switch-faq" class="text-2xl font-bold tracking-tight text-ink-950 sm:text-3xl lg:col-span-4">
          שאלות על Formy
        </h2>
        <div class="space-y-3 lg:col-span-8">
          <details
            v-for="faq in page.faqs"
            :key="faq.question"
            class="group rounded-lg border border-ink-100 bg-white p-5"
          >
            <summary class="flex cursor-pointer list-none items-center justify-between gap-4 text-base font-semibold text-ink-950">
              {{ faq.question }}
              <UIcon name="i-lucide-chevron-down" class="h-4 w-4 shrink-0 text-ink-500 t-fast group-open:rotate-180" aria-hidden="true" />
            </summary>
            <p class="mt-3 text-sm leading-7 text-ink-600">{{ faq.answer }}</p>
          </details>
        </div>
      </div>
    </section>

    <section class="px-5 pb-16 pt-12 sm:px-6 sm:pb-20 sm:pt-16 lg:px-10 lg:pb-28">
      <div class="mx-auto max-w-4xl rounded-lg border border-ink-100 bg-white px-6 py-10 text-center shadow-sm sm:px-10">
        <h2 class="text-2xl font-bold tracking-tight text-ink-950 sm:text-3xl">
          בודקים את Formy עם טופס אחד
        </h2>
        <p class="mx-auto mt-4 max-w-2xl text-base leading-8 text-ink-600">
          המסלול החינמי אינו מוגבל בזמן. בנו טופס אחד, מלאו אותו בנתונים בדויים מהטלפון ומהמחשב, ובדקו את התוצאה לפני שאתם מעבירים משהו.
        </p>
        <div class="mt-8 flex flex-wrap justify-center gap-3">
          <NuxtLink
            :to="{ name: 'register', query: { ref: `compare_${page.slug}_bottom` } }"
            class="inline-flex min-h-11 items-center justify-center rounded-full bg-brand-gradient-strong px-6 py-3 text-sm font-semibold text-white shadow-glow-brand t-fast hover:brightness-105"
          >
            {{ page.primaryCta }}
          </NuxtLink>
          <NuxtLink
            to="/pricing"
            class="inline-flex min-h-11 items-center justify-center rounded-full border border-ink-200 bg-white px-6 py-3 text-sm font-semibold text-ink-800 t-fast hover:border-brand-200 hover:bg-brand-50/70"
          >
            מסלולים ומחירים
          </NuxtLink>
        </div>
        <ul class="mt-8 flex flex-wrap justify-center gap-x-5 gap-y-2 text-sm">
          <li v-for="link in page.vendorLinks" :key="link.href">
            <a
              :href="link.href"
              class="font-medium text-ink-700 underline decoration-ink-300 underline-offset-4 hover:text-brand-700"
              rel="noopener nofollow"
              target="_blank"
            >{{ link.label }}<span class="sr-only"> (נפתח בכרטיסייה חדשה)</span></a>
          </li>
        </ul>
        <p class="mx-auto mt-4 max-w-2xl text-xs leading-6 text-ink-500" data-testid="compare-trademark">
          השם {{ page.competitor }} מופיע כאן רק כדי לזהות את המוצר. זהו סימן מסחרי, ו-Formy אינה קשורה לבעליו.
        </p>
      </div>
    </section>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { switchLawLevels } from '~/data/seo/comparison-pages'
import ContentProvenanceNote from '~/components/global/ContentProvenanceNote.vue'

// A switching page (`kind: 'switch'` in data/seo/comparison-pages.js): Formy's
// facts and the law, for a reader moving from the product the page names.
const props = defineProps({
  page: { type: Object, required: true },
  author: { type: Object, required: true },
})

const publicAssetUrl = usePublicAssetUrl()
const lawLevels = switchLawLevels
const formyLinks = computed(() => [...(props.page.templateLinks || []), ...(props.page.guideLinks || [])])
</script>
