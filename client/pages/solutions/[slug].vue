<template>
  <div dir="rtl" class="min-h-full bg-surface text-ink-800">
    <section class="border-b border-ink-100 bg-gradient-to-b from-white to-surface-sunken/70 px-5 py-12 sm:px-6 sm:py-16 lg:px-10 lg:py-20">
      <div class="mx-auto grid max-w-7xl items-center gap-10 lg:grid-cols-12 lg:gap-14">
        <div class="lg:col-span-7">
          <NuxtLink to="/" class="inline-flex items-center gap-2 text-sm font-medium text-brand-600 hover:text-brand-700">
            <UIcon name="i-lucide-arrow-right" class="h-4 w-4" aria-hidden="true" />
            Formy
          </NuxtLink>
          <p class="mt-8 text-sm font-semibold text-brand-600">{{ page.eyebrow }}</p>
          <h1 class="mt-3 max-w-3xl text-3xl font-bold tracking-tight text-ink-950 sm:text-4xl lg:text-5xl">
            {{ page.title }}
          </h1>
          <p class="mt-5 max-w-2xl text-base leading-8 text-ink-600 sm:text-lg">
            {{ page.subtitle }}
          </p>
          <div class="mt-8 flex flex-wrap items-center gap-3">
            <NuxtLink
              :to="page.primaryCtaTo || { name: 'register', query: { ref: `solution_${page.slug}` } }"
              class="inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-brand-gradient-strong px-6 py-3 text-sm font-semibold text-white shadow-glow-brand t-fast hover:brightness-105"
            >
              {{ page.primaryCta }}
              <UIcon name="i-lucide-arrow-left" class="h-4 w-4" aria-hidden="true" />
            </NuxtLink>
            <NuxtLink
              :to="{ name: 'templates', state: { ref: `solution_${page.slug}` } }"
              class="inline-flex min-h-11 items-center justify-center rounded-full border border-ink-200 bg-white px-6 py-3 text-sm font-semibold text-ink-800 t-fast hover:border-brand-200 hover:bg-brand-50/70"
            >
              {{ page.secondaryCta }}
            </NuxtLink>
          </div>
          <ul class="mt-8 flex flex-wrap gap-2">
            <li
              v-for="item in page.proof"
              :key="item"
              class="rounded-full border border-ink-100 bg-white px-3 py-1.5 text-xs font-medium text-ink-600"
            >
              {{ item }}
            </li>
          </ul>
          <PageUpdatedNote
            :date="contentUpdatedDay"
            class="mt-6 text-sm leading-6 text-ink-500"
          />
          <!-- The updated date above is the page's one date, so the note carries
               none: it says how the page was written and who approved it, with
               the owner-review line when there is one. -->
          <ContentProvenanceNote
            :last-verified="null"
            :author="page.provenance?.author || 'tomer-gal'"
            class="mt-2 max-w-2xl text-ink-600"
          />
        </div>
        <div class="lg:col-span-5">
          <PageImageFigure
            v-if="heroFigure"
            :figure="heroFigure"
            frame="hero"
            eager
          />
          <picture v-else>
            <CaptureSources
              :jpg="page.heroImage"
              :sizes="heroSizes"
            />
            <img
              :src="publicAssetUrl(page.heroImage)"
              :alt="page.heroAlt"
              :width="page.heroImageWidth"
              :height="page.heroImageHeight"
              class="aspect-[4/3] w-full rounded-lg border border-ink-100 bg-white object-cover shadow-pop"
              loading="eager"
              decoding="async"
              fetchpriority="high"
            >
          </picture>
        </div>
      </div>
    </section>

    <section v-if="page.intro" class="border-b border-ink-100 bg-white px-5 py-10 sm:px-6 sm:py-12 lg:px-10 lg:py-14">
      <div class="mx-auto max-w-3xl">
        <p class="text-base leading-8 text-ink-700 sm:text-lg sm:leading-9">{{ page.intro }}</p>
      </div>
    </section>

    <section v-if="page.stats?.length" class="border-b border-ink-100 bg-white px-5 py-12 sm:px-6 sm:py-14 lg:px-10 lg:py-16">
      <div class="mx-auto max-w-7xl">
        <div
          class="grid gap-4 sm:grid-cols-2"
          :class="{ 'lg:grid-cols-3': page.stats.length === 3, 'lg:grid-cols-4': page.stats.length >= 4 }"
        >
          <div
            v-for="stat in page.stats"
            :key="stat.label"
            class="rounded-lg border border-ink-100 bg-surface-sunken/40 p-6 text-center"
          >
            <p class="text-3xl font-bold text-brand-600 sm:text-4xl">{{ stat.value }}</p>
            <p class="mt-3 text-sm leading-7 text-ink-700">{{ stat.label }}</p>
            <p v-if="stat.source" class="mt-2 text-xs text-ink-500">מקור: {{ stat.source }}</p>
          </div>
        </div>
        <p v-if="page.statsNote" class="mt-6 max-w-3xl text-sm leading-7 text-ink-500">{{ page.statsNote }}</p>
      </div>
    </section>

    <section v-if="page.chart?.bars?.length" class="border-b border-ink-100 bg-surface-muted px-5 py-14 sm:px-6 sm:py-18 lg:px-10 lg:py-24">
      <div class="mx-auto max-w-5xl">
        <div class="max-w-2xl">
          <p class="text-sm font-semibold text-brand-600">{{ page.chart.eyebrow }}</p>
          <h2 class="mt-3 text-2xl font-bold tracking-tight text-ink-950 sm:text-3xl">{{ page.chart.title }}</h2>
          <p class="mt-4 text-base leading-8 text-ink-600">{{ page.chart.intro }}</p>
        </div>
        <div class="mt-8 space-y-5" role="img" :aria-label="page.chart.ariaLabel || page.chart.title">
          <div v-for="bar in page.chart.bars" :key="bar.label">
            <div class="flex items-baseline justify-between gap-3">
              <span class="text-sm font-semibold text-ink-800">{{ bar.label }}</span>
              <span class="shrink-0 text-sm font-bold text-brand-700">{{ bar.display }}</span>
            </div>
            <div class="mt-2 h-3 w-full overflow-hidden rounded-full bg-white ring-1 ring-inset ring-ink-100">
              <div class="h-full rounded-full bg-brand-gradient" :style="{ width: barWidth(bar.value) }" aria-hidden="true" />
            </div>
            <p v-if="bar.note" class="mt-1.5 text-xs leading-6 text-ink-500">{{ bar.note }}</p>
          </div>
        </div>
        <p v-if="page.chart.note" class="mt-6 max-w-3xl text-sm leading-7 text-ink-500">{{ page.chart.note }}</p>
      </div>
    </section>

    <section class="px-5 py-14 sm:px-6 sm:py-18 lg:px-10 lg:py-24">
      <div class="mx-auto grid max-w-7xl gap-8 lg:grid-cols-2 lg:gap-10">
        <article
          v-for="section in page.sections"
          :key="section.title"
          class="rounded-lg border border-ink-100 bg-white p-6 shadow-sm sm:p-8"
        >
          <h2 class="text-2xl font-bold tracking-tight text-ink-950">{{ section.title }}</h2>
          <p class="mt-4 text-base leading-8 text-ink-600">{{ section.body }}</p>
          <ul class="mt-6 space-y-3">
            <li v-for="bullet in section.bullets" :key="bullet" class="flex gap-3 text-sm leading-7 text-ink-700">
              <span v-if="!isNumberedBullet(bullet)" class="flex h-7 w-4 shrink-0 items-center justify-center" aria-hidden="true">
                <span class="h-1.5 w-1.5 rounded-full bg-brand-500 forced-colors:bg-[CanvasText]" />
              </span>
              <span>{{ bullet }}</span>
            </li>
          </ul>
          <div v-if="section.sources?.length" class="mt-6 border-t border-ink-100 pt-5">
            <h3 class="text-sm font-bold text-ink-950">מקורות רשמיים</h3>
            <ul class="mt-3 space-y-2 text-sm leading-6 text-ink-700">
              <li v-for="source in section.sources" :key="source.url">
                <a
                  :href="source.url"
                  target="_blank"
                  rel="noopener noreferrer"
                  class="font-semibold text-brand-700 underline decoration-brand-300 underline-offset-2 hover:text-brand-800"
                >{{ source.label }}<span class="sr-only"> (נפתח בכרטיסייה חדשה)</span></a>
                <span class="text-ink-600">. {{ source.note }}</span>
              </li>
            </ul>
          </div>
        </article>
      </div>
    </section>

    <section v-if="page.comparison" class="border-y border-ink-100 bg-surface-muted px-5 py-14 sm:px-6 sm:py-18 lg:px-10 lg:py-24">
      <div class="mx-auto max-w-5xl">
        <div class="max-w-2xl">
          <p class="text-sm font-semibold text-brand-600">{{ page.comparison.eyebrow || 'למה טופס ולא מייל' }}</p>
          <h2 class="mt-3 text-2xl font-bold tracking-tight text-ink-950 sm:text-3xl">{{ page.comparison.title }}</h2>
          <p class="mt-4 text-base leading-8 text-ink-600">{{ page.comparison.intro }}</p>
        </div>
        <div class="mt-8 overflow-x-auto rounded-lg border border-ink-100 bg-white" tabindex="0">
          <table class="w-full min-w-[36rem] text-start [&_th]:text-start text-sm">
            <thead>
              <tr class="border-b border-ink-100 bg-surface-sunken/50">
                <th scope="col" class="p-4 font-semibold text-ink-700"><span class="sr-only">היבט</span></th>
                <th scope="col" class="p-4 font-semibold text-ink-500">{{ page.comparison.beforeLabel }}</th>
                <th scope="col" class="p-4 font-semibold text-brand-700">{{ page.comparison.afterLabel }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in page.comparison.rows" :key="row.label" class="border-b border-ink-50 last:border-0">
                <th scope="row" class="p-4 text-start align-top font-semibold text-ink-800">{{ row.label }}</th>
                <td class="p-4 align-top leading-7 text-ink-500">{{ row.before }}</td>
                <td class="p-4 align-top leading-7 text-ink-700">
                  {{ row.after }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </section>

    <section v-if="page.workflow" class="px-5 py-14 sm:px-6 sm:py-18 lg:px-10 lg:py-24">
      <div class="mx-auto max-w-7xl">
        <div class="max-w-2xl">
          <p class="text-sm font-semibold text-brand-600">שלב אחר שלב</p>
          <h2 class="mt-3 text-2xl font-bold tracking-tight text-ink-950 sm:text-3xl">{{ page.workflow.title }}</h2>
          <p class="mt-4 text-base leading-8 text-ink-600">{{ page.workflow.intro }}</p>
        </div>
        <ol class="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <li
            v-for="(step, idx) in page.workflow.steps"
            :key="step.title"
            class="rounded-lg border border-ink-100 bg-white p-5"
          >
            <span class="inline-flex h-9 w-9 items-center justify-center rounded-full bg-brand-50 text-base font-bold text-brand-700">{{ idx + 1 }}</span>
            <h3 class="mt-4 text-base font-semibold text-ink-950">{{ step.title }}</h3>
            <p class="mt-2 text-sm leading-7 text-ink-600">{{ step.description }}</p>
          </li>
        </ol>
      </div>
    </section>

    <section v-if="page.buyerGuide" aria-labelledby="solution-buyer-guide" class="border-t border-ink-100 px-5 py-14 sm:px-6 sm:py-18 lg:px-10 lg:py-24">
      <div class="mx-auto max-w-5xl">
        <div class="max-w-2xl">
          <h2 id="solution-buyer-guide" class="text-2xl font-bold tracking-tight text-ink-950 sm:text-3xl">{{ page.buyerGuide.title }}</h2>
          <p class="mt-4 text-base leading-8 text-ink-600">{{ page.buyerGuide.intro }}</p>
        </div>
        <dl class="mt-8 divide-y divide-ink-100 border-y border-ink-100">
          <div
            v-for="item in page.buyerGuide.items"
            :key="item.question"
            class="grid gap-2 py-5 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] sm:gap-8"
          >
            <dt class="text-base font-semibold leading-7 text-ink-950">{{ item.question }}</dt>
            <dd class="text-sm leading-7 text-ink-600 sm:text-base sm:leading-8">{{ item.answer }}</dd>
          </div>
        </dl>
      </div>
    </section>

    <section v-if="page.showPricing" aria-labelledby="solution-pricing" class="border-t border-ink-100 bg-surface-muted px-5 py-14 sm:px-6 sm:py-18 lg:px-10 lg:py-24">
      <div class="mx-auto max-w-5xl">
        <div class="max-w-2xl">
          <h2 id="solution-pricing" class="text-2xl font-bold tracking-tight text-ink-950 sm:text-3xl">כמה עולה מערכת טפסים דיגיטליים ב-Formy?</h2>
          <p class="mt-4 text-base leading-8 text-ink-600">
            טפסים ותגובות שלא נשלחות לחתימה אינם מוגבלים בכל המסלולים, גם בחינמי. המסלולים נבדלים בעיקר במספר המסמכים החתומים, בצוות וביכולות מתקדמות. המחיר המוצג הוא הסכום הסופי בחיוב חודשי, וחיוב שנתי זול יותר.
          </p>
        </div>
        <ul class="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <li v-for="row in pricingRows" :key="row.key" class="rounded-lg border border-ink-100 bg-white p-5">
            <p class="text-sm font-semibold text-ink-700">{{ row.name }}</p>
            <p class="mt-2 text-2xl font-bold tabular-nums text-ink-950">{{ row.price }}</p>
            <p class="mt-2 text-sm leading-6 text-ink-600">{{ row.signed }}</p>
          </li>
        </ul>
        <p class="mt-6 text-sm leading-7 text-ink-600">
          לארגון שצריך מסמכים חתומים ללא מכסה יש מסלול Unlimited בהצעה אישית.
          <NuxtLink to="/pricing" class="font-semibold text-brand-700 underline underline-offset-4 hover:text-brand-800">כל המסלולים וההשוואה המלאה</NuxtLink>
        </p>
      </div>
    </section>

    <section v-if="page.alternatives" aria-labelledby="solution-alternatives" class="border-t border-ink-100 px-5 py-14 sm:px-6 sm:py-18 lg:px-10 lg:py-24">
      <div class="mx-auto max-w-5xl">
        <div class="max-w-2xl">
          <h2 id="solution-alternatives" class="text-2xl font-bold tracking-tight text-ink-950 sm:text-3xl">{{ page.alternatives.title }}</h2>
          <p class="mt-4 text-base leading-8 text-ink-600">{{ page.alternatives.intro }}</p>
        </div>
        <ul class="mt-8 divide-y divide-ink-100 border-y border-ink-100">
          <li
            v-for="alt in page.alternatives.items"
            :key="alt.to"
            class="grid gap-2 py-5 sm:grid-cols-[minmax(0,1fr)_minmax(0,3fr)_auto] sm:items-baseline sm:gap-8"
          >
            <p class="text-base font-semibold text-ink-950">{{ alt.name }}</p>
            <p class="text-sm leading-7 text-ink-600 sm:text-base sm:leading-8">{{ alt.summary }}</p>
            <NuxtLink
              :to="alt.to"
              class="inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-brand-700 underline underline-offset-4 hover:text-brand-800"
            >
              {{ alt.linkLabel }}
              <UIcon name="i-lucide-arrow-left" class="h-4 w-4" aria-hidden="true" />
            </NuxtLink>
          </li>
        </ul>
      </div>
    </section>

    <section class="border-y border-ink-100 bg-surface-muted px-5 py-14 sm:px-6 sm:py-18 lg:px-10 lg:py-24">
      <div class="mx-auto max-w-7xl">
        <div class="max-w-2xl">
          <p class="text-sm font-semibold text-brand-600">מקרי שימוש נפוצים</p>
          <h2 class="mt-3 text-2xl font-bold tracking-tight text-ink-950 sm:text-3xl">
            איפה זה פוגש את העסק?
          </h2>
        </div>
        <div class="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <article
            v-for="useCase in page.useCases"
            :key="useCase.title"
            class="rounded-lg border border-ink-100 bg-white p-5"
          >
            <h3 class="text-base font-semibold text-ink-950">{{ useCase.title }}</h3>
            <p class="mt-2 text-sm leading-7 text-ink-600">{{ useCase.description }}</p>
          </article>
        </div>
      </div>
    </section>

    <section v-if="page.templateLinks?.length" class="px-5 py-14 sm:px-6 sm:py-18 lg:px-10 lg:py-24">
      <div class="mx-auto max-w-7xl">
        <div class="max-w-2xl">
          <p class="text-sm font-semibold text-brand-600">תבניות להתחלה מהירה</p>
          <h2 class="mt-3 text-2xl font-bold tracking-tight text-ink-950 sm:text-3xl">
            התחילו מתבנית קיימת והתאימו אותה
          </h2>
          <p class="mt-4 text-base leading-8 text-ink-600">
            בחרו תבנית קרובה, החליפו ניסוחים ושדות, ופרסמו טופס מוכן בלי לבנות הכול מאפס.
          </p>
        </div>
        <div class="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <NuxtLink
            v-for="link in page.templateLinks"
            :key="link.to"
            :to="link.to"
            class="rounded-lg border border-ink-100 bg-white p-5 text-sm font-semibold text-ink-800 t-fast hover:-translate-y-0.5 hover:border-brand-200 hover:text-brand-700 hover:shadow-sm"
          >
            {{ link.label }}
          </NuxtLink>
        </div>
      </div>
    </section>

    <section v-if="page.guideLinks?.length" class="border-t border-ink-100 px-5 py-14 sm:px-6 sm:py-18 lg:px-10 lg:py-24">
      <div class="mx-auto max-w-7xl">
        <div class="max-w-2xl">
          <p class="text-sm font-semibold text-brand-600">מדריכים שיעזרו לכם</p>
          <h2 class="mt-3 text-2xl font-bold tracking-tight text-ink-950 sm:text-3xl">
            להעמיק לפני שמתחילים
          </h2>
          <p class="mt-4 text-base leading-8 text-ink-600">
            מדריכים מעשיים בעברית שמסבירים איך לבנות את הטופס נכון, אילו שדות לכלול ואיך להפיק ממנו את המרב.
          </p>
        </div>
        <div class="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <NuxtLink
            v-for="link in page.guideLinks"
            :key="link.to"
            :to="link.to"
            class="flex items-center gap-3 rounded-lg border border-ink-100 bg-white p-5 text-sm font-semibold text-ink-800 t-fast hover:-translate-y-0.5 hover:border-brand-200 hover:text-brand-700 hover:shadow-sm"
          >
            <UIcon name="i-lucide-book-open" class="h-4 w-4 shrink-0 text-brand-600" aria-hidden="true" />
            {{ link.label }}
          </NuxtLink>
        </div>
      </div>
    </section>

    <section v-if="page.relatedFeatureLinks?.length" class="border-t border-ink-100 px-5 py-14 sm:px-6 sm:py-18 lg:px-10 lg:py-24">
      <div class="mx-auto max-w-7xl">
        <div class="max-w-2xl">
          <p class="text-sm font-semibold text-brand-600">יכולות שמחזקות את הטופס</p>
          <h2 class="mt-3 text-2xl font-bold tracking-tight text-ink-950 sm:text-3xl">להפיק יותר מכל פנייה</h2>
        </div>
        <div class="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <NuxtLink
            v-for="link in page.relatedFeatureLinks"
            :key="link.to"
            :to="link.to"
            class="flex items-center gap-3 rounded-lg border border-ink-100 bg-white p-5 text-sm font-semibold text-ink-800 t-fast hover:-translate-y-0.5 hover:border-brand-200 hover:text-brand-700 hover:shadow-sm"
          >
            <UIcon name="i-lucide-arrow-up-left" class="h-4 w-4 shrink-0 text-brand-600" aria-hidden="true" />
            {{ link.label }}
          </NuxtLink>
        </div>
      </div>
    </section>

    <section class="px-5 py-14 sm:px-6 sm:py-18 lg:px-10 lg:py-24" :class="(page.templateLinks?.length || page.guideLinks?.length || page.relatedFeatureLinks?.length) ? 'border-t border-ink-100 bg-surface-muted' : ''">
      <div class="mx-auto grid max-w-7xl gap-10 lg:grid-cols-12">
        <div class="lg:col-span-5">
          <h2 class="text-2xl font-bold tracking-tight text-ink-950 sm:text-3xl">
            שאלות נפוצות לפני שמתחילים
          </h2>
        </div>
        <div class="space-y-3 lg:col-span-7">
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
            <ul v-if="faq.links" class="mt-3 space-y-1 text-sm leading-6">
              <li v-for="link in faq.links" :key="link.href || link.to">
                <a v-if="link.href" :href="link.href" class="font-semibold text-brand-700 underline underline-offset-4 hover:text-brand-800">{{ link.label }}</a>
                <NuxtLink v-else :to="link.to" class="font-semibold text-brand-700 underline underline-offset-4 hover:text-brand-800">{{ link.label }}</NuxtLink><span v-if="link.note">, {{ link.note }}</span>
              </li>
            </ul>
          </details>
        </div>
      </div>
    </section>

    <section class="px-5 pb-16 sm:px-6 sm:pb-20 lg:px-10 lg:pb-28">
      <div class="mx-auto max-w-5xl rounded-lg border border-ink-100 bg-white px-6 py-10 text-center shadow-sm sm:px-10">
        <h2 class="text-2xl font-bold tracking-tight text-ink-950 sm:text-3xl">
          מתחילים מטופס אחד, משפרים תהליך שלם.
        </h2>
        <p class="mx-auto mt-4 max-w-2xl text-base leading-8 text-ink-600">
          {{ page.bottomDescription || 'בחרו תבנית או פתחו עורך ריק, התאימו את השדות ובדקו את חוויית המילוי לפני פרסום ושיתוף הקישור.' }}
        </p>
        <div class="mt-8 flex flex-wrap justify-center gap-3">
          <NuxtLink
            :to="page.primaryCtaTo || { name: 'register', query: { ref: `solution_${page.slug}_bottom` } }"
            class="inline-flex min-h-11 items-center justify-center rounded-full bg-brand-gradient-strong px-6 py-3 text-sm font-semibold text-white shadow-glow-brand t-fast hover:brightness-105"
          >
            {{ page.primaryCta }}
          </NuxtLink>
          <NuxtLink
            v-for="solution in relatedSolutions"
            :key="solution.slug"
            :to="`/solutions/${solution.slug}`"
            class="inline-flex min-h-11 items-center justify-center rounded-full border border-ink-200 bg-white px-6 py-3 text-sm font-semibold text-ink-800 hover:bg-ink-50"
          >
            {{ solution.eyebrow }}
          </NuxtLink>
        </div>
      </div>
    </section>
  </div>
</template>

<script setup>
import ContentProvenanceNote from '~/components/global/ContentProvenanceNote.vue'
import { computed, onMounted } from 'vue'
import { getSolutionPage, solutionPages } from '~/data/seo/solution-pages'
import { rememberSolutionIntent } from '~/lib/forms/solution-intent'
import { isNoindexedMarketingPath } from '~/lib/seo/indexability-contract.js'
import { solutionPricingRows } from '~/lib/seo/solution-pricing'
import { pageFigureImageObject, pageHeroFigure } from '~/lib/seo/page-images.js'
import { sitemapEntryDay } from '~/lib/seo/page-dates.js'
import { PAGE_HEROES } from '~/data/seo/page-heroes.generated.js'
import CaptureSources from '~/components/pages/CaptureSources.vue'
import PageImageFigure from '~/components/pages/PageImageFigure.vue'

const route = useRoute()
const runtimeConfig = useRuntimeConfig()
const publicAssetUrl = usePublicAssetUrl()
const slug = Array.isArray(route.params.slug) ? route.params.slug[0] : route.params.slug
const page = getSolutionPage(slug)

if (!page) {
  throw createError({ statusCode: 404, statusMessage: 'עמוד הפתרון לא נמצא' })
}

// Remembered so the creation screen can open with this audience's templates.
onMounted(() => rememberSolutionIntent(page))

// The hero's 4:3 frame is lg:col-span-5 of the max-w-7xl lg:grid-cols-12 lg:gap-14
// grid inside lg:px-10. object-cover crops a wider 1554×978 capture to it, so that
// capture draws about 1.19 times the frame's width; a 4:3 capture fills it exactly.
const HERO_FRAME_SIZES = '(min-width: 1360px) 501px, (min-width: 1024px) calc(41.67vw - 66px), calc(100vw - 2.5rem)'
const HERO_CROPPED_SIZES = '(min-width: 1360px) 597px, (min-width: 1024px) calc(50vw - 78px), calc(120vw - 47px)'
const heroSizes = page.heroImageWidth * 3 > page.heroImageHeight * 4 ? HERO_CROPPED_SIZES : HERO_FRAME_SIZES

const appName = computed(() => runtimeConfig.public.appName || 'Formy')
const seoOrigin = computed(() => String(runtimeConfig.public.appUrl || '').replace(/\/$/, ''))
// The URL the page's <img> loads (the asset CDN in production), made absolute,
// so an ImageObject names the image the reader sees (docs/seo/images/README.md).
const absoluteAsset = (assetPath) => {
  const url = publicAssetUrl(assetPath)
  return /^https?:\/\//.test(url) ? url : (seoOrigin.value ? `${seoOrigin.value}${url}` : url)
}
const canonicalUrl = computed(() => (seoOrigin.value ? `${seoOrigin.value}/solutions/${page.slug}` : `/solutions/${page.slug}`))
// The day the page's own text last changed: the sitemap's lastmod for this URL.
const contentUpdatedDay = sitemapEntryDay(`/solutions/${page.slug}`)
// The page's own hero (docs/seo/images/README.md, "Heroes"): the templates its
// card shows, on phones, as Formy shows them. Without one, or while it is older
// than those templates, the page shows page.heroImage. Either way its markup
// names the file the page shows.
const heroFigure = pageHeroFigure(PAGE_HEROES, `/solutions/${page.slug}`, runtimeConfig.public?.pageImagesStale)
const heroImageObject = computed(() => (heroFigure
  ? pageFigureImageObject(heroFigure, { assetUrl: publicAssetUrl, origin: seoOrigin.value, id: `${canonicalUrl.value}#hero` })
  : {
      '@type': 'ImageObject',
      url: absoluteAsset(page.heroImage),
      width: page.heroImageWidth,
      height: page.heroImageHeight,
      caption: page.heroAlt,
    }))
const ogImage = computed(() => (seoOrigin.value ? `${seoOrigin.value}/img/social-preview.jpg` : '/img/social-preview.jpg'))
const keywords = computed(() => page.keywords.join(', '))
const pricingRows = page.showPricing ? solutionPricingRows() : []

const chartMax = computed(() => {
  const bars = page.chart?.bars
  if (!bars?.length) return 1
  return Math.max(...bars.map((bar) => Number(bar.value) || 0), 1)
})

// A bullet that starts with its own number ("1. ...") needs no dot before it
const isNumberedBullet = (text) => /^\d+\.\s/.test(text)

function barWidth(value) {
  const pct = Math.round(((Number(value) || 0) / chartMax.value) * 100)
  return `${Math.min(Math.max(pct, 6), 100)}%`
}
const relatedSolutions = computed(() => {
  // Surface a balanced ring of sibling solutions: the next 4 in catalog order,
  // wrapping around. This guarantees every solution is linked from an even share
  // of sibling pages — no catalog-tail page is left under-linked — while keeping
  // the section contextually useful with no dead ends.
  const idx = solutionPages.findIndex((solution) => solution.slug === page.slug)
  const n = solutionPages.length
  return Array.from({ length: 4 }, (_, k) => solutionPages[(idx + k + 1) % n])
})

useOpnSeoMeta({
  title: page.metaTitle,
  description: page.metaDescription,
  keywords,
  ogTitle: page.metaTitle,
  ogDescription: page.metaDescription,
  ogType: 'article',
  ogLocale: 'he_IL',
  ogSiteName: () => appName.value,
  ogUrl: canonicalUrl,
  ogImage,
  ogImageAlt: () => `${appName.value} — תמונת שיתוף כללית: טפסים דיגיטליים בעברית מלאה`,
  twitterCard: 'summary_large_image',
  twitterTitle: page.metaTitle,
  twitterDescription: page.metaDescription,
  twitterImage: ogImage,
  // The route rule sends the same header; both keep an SWR-cached page out of the index.
  ...(isNoindexedMarketingPath(`/solutions/${page.slug}`) ? { robots: 'noindex, follow' } : {}),
})

useHead({
  link: [{ rel: 'canonical', href: canonicalUrl, key: 'canonical' }],
  script: [
    {
      type: 'application/ld+json',
      key: 'solution-webpage-jsonld',
      innerHTML: computed(() => JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'WebPage',
        '@id': `${canonicalUrl.value}#webpage`,
        url: canonicalUrl.value,
        name: page.metaTitle,
        headline: page.title,
        description: page.metaDescription,
        keywords: keywords.value,
        inLanguage: 'he-IL',
        ...(contentUpdatedDay ? { dateModified: contentUpdatedDay } : {}),
        isPartOf: seoOrigin.value ? { '@id': `${seoOrigin.value}/#website` } : undefined,
        publisher: seoOrigin.value ? { '@id': `${seoOrigin.value}/#organization` } : undefined,
        primaryImageOfPage: heroImageObject.value,
      })),
    },
    {
      type: 'application/ld+json',
      key: 'solution-faq-jsonld',
      innerHTML: computed(() => JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'FAQPage',
        '@id': `${canonicalUrl.value}#faq`,
        inLanguage: 'he-IL',
        mainEntity: page.faqs.map((faq) => ({
          '@type': 'Question',
          name: faq.question,
          acceptedAnswer: { '@type': 'Answer', text: faq.answer },
        })),
      })),
    },
    {
      type: 'application/ld+json',
      key: 'solution-breadcrumb-jsonld',
      innerHTML: computed(() => JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'BreadcrumbList',
        '@id': `${canonicalUrl.value}#breadcrumb`,
        itemListElement: [
          {
            '@type': 'ListItem',
            position: 1,
            name: appName.value,
            item: seoOrigin.value ? `${seoOrigin.value}/` : '/',
          },
          {
            '@type': 'ListItem',
            position: 2,
            name: page.eyebrow,
            item: canonicalUrl.value,
          },
        ],
      })),
    },
    ...(page.workflow?.steps?.length
      ? [{
          type: 'application/ld+json',
          key: 'solution-howto-jsonld',
          innerHTML: computed(() => JSON.stringify({
            '@context': 'https://schema.org',
            '@type': 'HowTo',
            '@id': `${canonicalUrl.value}#howto`,
            name: page.workflow.title,
            description: page.workflow.intro,
            inLanguage: 'he-IL',
            step: page.workflow.steps.map((step, idx) => ({
              '@type': 'HowToStep',
              position: idx + 1,
              name: step.title,
              text: step.description,
            })),
          })),
        }]
      : []),
    ...(page.useCases?.length
      ? [{
          type: 'application/ld+json',
          key: 'solution-itemlist-jsonld',
          innerHTML: computed(() => JSON.stringify({
            '@context': 'https://schema.org',
            '@type': 'ItemList',
            '@id': `${canonicalUrl.value}#usecases`,
            name: page.title,
            inLanguage: 'he-IL',
            itemListElement: page.useCases.map((useCase, idx) => ({
              '@type': 'ListItem',
              position: idx + 1,
              name: useCase.title,
              description: useCase.description,
            })),
          })),
        }]
      : []),
  ],
})
</script>