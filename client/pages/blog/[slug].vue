<template>
  <div dir="rtl" class="min-h-full bg-surface text-ink-800">
    <article>
      <header class="border-b border-ink-100 bg-gradient-to-b from-white to-surface-sunken/70 px-5 py-12 sm:px-6 sm:py-16 lg:px-10 lg:py-20">
        <div class="mx-auto max-w-3xl">
          <nav class="flex flex-wrap items-center gap-2 text-sm text-ink-500" aria-label="ניווט מקושר">
            <NuxtLink to="/" class="font-medium text-brand-600 hover:text-brand-700">Formy</NuxtLink>
            <UIcon name="i-lucide-chevron-left" class="h-4 w-4" aria-hidden="true" />
            <NuxtLink to="/blog" class="font-medium text-brand-600 hover:text-brand-700">בלוג</NuxtLink>
          </nav>
          <p class="mt-8 text-sm font-semibold text-brand-600">{{ post.category }}</p>
          <h1 class="mt-3 text-3xl font-bold tracking-tight text-ink-950 sm:text-4xl lg:text-[2.75rem] lg:leading-tight">
            {{ post.title }}
          </h1>
          <ToolsRentalExtensionQuickStart
            v-if="post.interactiveTool === 'rental-extension-appendix'"
            class="mt-6"
          />
          <ToolsRentalGuaranteeQuickStart
            v-if="post.interactiveTool === 'rental-guarantee-letter'"
            class="mt-6"
          />
          <p class="mt-5 text-base leading-8 text-ink-600 sm:text-lg">{{ post.excerpt }}</p>
          <div class="mt-6 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-ink-500">
            <template v-if="author">
              <span class="inline-flex items-center gap-2" data-testid="blog-byline">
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
                  מאת
                  <NuxtLink
                    :to="author.path"
                    rel="author"
                    class="font-semibold text-ink-700 underline-offset-4 hover:text-brand-700 hover:underline"
                  >{{ author.name }}</NuxtLink>, {{ author.role }}
                </span>
              </span>
              <span aria-hidden="true">•</span>
            </template>
            <time :datetime="post.publishedAt">{{ formattedDate }}</time>
            <span aria-hidden="true">•</span>
            <span>{{ post.readingMinutes }} דקות קריאה</span>
            <template v-if="formattedUpdated">
              <span aria-hidden="true">•</span>
              <span>עודכן ב־<time :datetime="post.updatedAt">{{ formattedUpdated }}</time></span>
            </template>
          </div>
          <ContentProvenanceNote
            :last-verified="post.provenance?.lastVerified ?? null"
            :author="post.author"
            class="mt-3 text-ink-500"
          />
        </div>
      </header>

      <div class="px-5 py-12 sm:px-6 sm:py-16 lg:px-10 lg:py-20">
        <div class="mx-auto max-w-3xl">
          <PageImageFigure
            v-if="cover"
            :figure="cover"
            frame="cover"
            eager
          />
          <img
            v-else
            :src="publicAssetUrl(post.heroImage)"
            :alt="blogCoverAlt(post)"
            width="1280"
            height="720"
            class="aspect-[16/9] w-full rounded-lg border border-ink-100 bg-white object-cover shadow-pop"
            loading="eager"
            fetchpriority="high"
            decoding="async"
          >

          <p class="mt-10 text-lg leading-9 text-ink-700">{{ post.intro }}</p>

          <section
            v-if="post.officialSources?.length"
            class="mt-8 rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
            aria-labelledby="official-sources-heading"
          >
            <h2 id="official-sources-heading" class="text-lg font-bold tracking-tight text-ink-950">מקורות רשמיים לבדיקה לפני פעולה</h2>
            <p class="mt-3 text-sm leading-7 text-ink-600">
              לפני פעולה בנושא משפטי, רפואי, כספי או ממשלתי יש לבדוק את הדרישות במקור הרשמי. עצם הקישור למקור אינו מעיד שכל פרט במדריך נבדק או אושר על ידו. Formy אינה שירות ממשלתי.
            </p>
            <ul class="mt-4 space-y-3">
              <li v-for="source in post.officialSources" :key="source.url" class="rounded-lg bg-surface-muted p-4">
                <a
                  :href="source.url"
                  target="_blank"
                  rel="noopener noreferrer"
                  class="inline-flex items-center gap-2 text-sm font-semibold text-brand-700 underline decoration-brand-300 underline-offset-2 hover:text-brand-800"
                >
                  {{ source.label }}
                  <UIcon name="i-lucide-external-link" class="h-4 w-4" aria-hidden="true" />
                </a>
                <p class="mt-1 text-xs font-medium text-ink-500">{{ source.authority }}</p>
                <p class="mt-2 text-sm leading-7 text-ink-600">{{ source.claimScope }}</p>
              </li>
            </ul>
          </section>

          <!-- Server-rendered companion-tool link. The interactive tools below are
               ClientOnly, so without this block a crawler sees no path from the guide
               to the tool that owns the same transactional intent. -->
          <NuxtLink
            v-if="post.toolCallout"
            :to="post.toolCallout.to"
            class="mt-8 flex flex-col gap-4 rounded-lg border border-brand-200 bg-brand-50/60 p-6 t-fast hover:-translate-y-0.5 hover:border-brand-300 hover:shadow-sm sm:flex-row sm:items-center sm:justify-between"
          >
            <span class="flex items-start gap-3">
              <UIcon
                :name="post.toolCallout.icon || 'i-lucide-wand-2'"
                class="mt-1 h-5 w-5 shrink-0 text-brand-600"
                aria-hidden="true"
              />
              <span class="flex flex-col gap-1">
                <span class="text-base font-bold text-ink-950">{{ post.toolCallout.title }}</span>
                <span class="text-sm leading-7 text-ink-600">{{ post.toolCallout.text }}</span>
              </span>
            </span>
            <span class="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-full bg-brand-gradient-strong px-5 py-2.5 text-sm font-semibold text-white shadow-glow-brand">
              {{ post.toolCallout.cta }}
              <UIcon name="i-lucide-arrow-left" class="h-4 w-4" aria-hidden="true" />
            </span>
          </NuxtLink>

          <!-- Contextual link from the guide to the one commercial page that owns its buying
               intent, placed within the first two screens rather than in the related-links
               module at the foot of the page. Only posts whose searcher can plausibly become a
               customer carry one — see docs/seo/blog-intent-audit-2026-08.md, which classifies
               47% of blog impressions as non-buyer traffic that this block must NOT chase.
               Styled deliberately flatter than toolCallout above so that a post carrying both
               does not read as two stacked adverts. -->
          <NuxtLink
            v-if="post.commercialCallout"
            ref="commercialJourneyCta"
            :to="post.commercialCallout.to"
            class="mt-8 block rounded-lg border border-ink-200 bg-surface-muted p-6 t-fast hover:border-brand-300 hover:bg-brand-50/40"
          >
            <span class="flex items-start gap-3">
              <UIcon
                :name="post.commercialCallout.icon || 'i-lucide-arrow-left-circle'"
                class="mt-0.5 h-5 w-5 shrink-0 text-brand-600"
                aria-hidden="true"
              />
              <span class="flex flex-col gap-1.5">
                <span class="text-base font-bold text-ink-950">{{ post.commercialCallout.title }}</span>
                <span class="text-sm leading-7 text-ink-600">{{ post.commercialCallout.text }}</span>
                <span class="mt-1 inline-flex items-center gap-1.5 text-sm font-semibold text-brand-700">
                  {{ post.commercialCallout.cta }}
                  <UIcon name="i-lucide-arrow-left" class="h-4 w-4" aria-hidden="true" />
                </span>
              </span>
            </span>
          </NuxtLink>

          <!-- Interactive tools render server-side, NOT inside <ClientOnly>. These posts rank
               for queries whose intent IS the tool ("יצירת חתימה דיגיטלית חינם",
               "יצירת חותמת אונליין חינם"), so the tool's heading, labelled inputs and default
               answers have to exist in the crawled HTML. Every component below was audited for
               a deterministic first render — state initialises to fixed values, every browser
               API sits in an event handler or onMounted, and number formatting is hand-rolled
               rather than Intl/toLocaleString. Anything added here must keep that contract, or
               SSR and hydration diverge and the whole post 500s.
               See components/tools/RentalExtensionAppendix.vue for the reference pattern. -->
          <ToolsSignatureMaker
            v-if="post.interactiveTool === 'signature-maker'"
            class="mt-10"
            @result-ready="journey.record('tool_result_ready', { placement: 'tool', output_format: 'png' })"
            @export-requested="journey.record('tool_download_requested', { placement: 'tool', output_format: 'png' })"
            @action-failed="reason => journey.record('tool_action_failed', { placement: 'tool', blocked_reason: reason })"
          />

          <ToolsPdfSigner v-if="post.interactiveTool === 'pdf-signer'" class="mt-10" />

          <ToolsStampMaker v-if="post.interactiveTool === 'stamp-maker'" class="mt-10" />

          <ToolsRentalExtensionAppendix
            v-if="post.interactiveTool === 'rental-extension-appendix'"
            class="mt-10"
            @result-ready="format => journey.record('tool_result_ready', { placement: 'tool', output_format: format })"
            @download-requested="format => journey.record('tool_download_requested', { placement: 'tool', output_format: format })"
            @print-requested="journey.record('tool_print_requested', { placement: 'tool', output_format: 'print' })"
            @action-failed="reason => journey.record('tool_action_failed', { placement: 'tool', blocked_reason: reason })"
          />

          <ToolsRentalExtensionSignBridge
            v-if="post.interactiveTool === 'rental-extension-appendix'"
            class="mt-10"
          />

          <ToolsRentalGuaranteeLetter
            v-if="post.interactiveTool === 'rental-guarantee-letter'"
            class="mt-10"
            @result-ready="format => journey.record('tool_result_ready', { placement: 'tool', output_format: format })"
            @download-requested="format => journey.record('tool_download_requested', { placement: 'tool', output_format: format })"
            @print-requested="journey.record('tool_print_requested', { placement: 'tool', output_format: 'print' })"
            @action-failed="reason => journey.record('tool_action_failed', { placement: 'tool', blocked_reason: reason })"
          />


          <ToolsTaxCreditPointsCalculator v-if="post.interactiveTool === 'tax-credit-points-calculator'" class="mt-10" />

          <ToolsSeveranceCalculator v-if="post.interactiveTool === 'severance-calculator'" class="mt-10" />

          <section
            v-if="post.howTo?.steps?.length"
            id="howto"
            class="mt-10 scroll-mt-24 rounded-lg border border-brand-100 bg-brand-50/40 p-6 sm:p-8"
            aria-labelledby="howto-heading"
          >
            <h2 id="howto-heading" class="text-xl font-bold tracking-tight text-ink-950">{{ post.howTo.name }}</h2>
            <p v-if="post.howTo.description" class="mt-3 text-base leading-8 text-ink-700">{{ post.howTo.description }}</p>
            <ol class="mt-5 space-y-4">
              <li
                v-for="(step, hIndex) in post.howTo.steps"
                :id="`howto-step-${hIndex + 1}`"
                :key="hIndex"
                class="flex gap-3 scroll-mt-24 text-base leading-8 text-ink-700"
              >
                <span class="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand-100 text-sm font-bold text-brand-700">{{ hIndex + 1 }}</span>
                <span><strong class="font-semibold text-ink-900">{{ step.name }}.</strong> {{ step.text }}</span>
              </li>
            </ol>
          </section>

          <nav
            v-if="showToc"
            class="mt-10 rounded-lg border border-ink-100 bg-surface-sunken/60 p-5 sm:p-6"
            aria-label="תוכן העניינים"
          >
            <p class="text-sm font-semibold text-ink-900">בעמוד הזה</p>
            <ol class="mt-3 space-y-2">
              <li
                v-for="(section, tocIndex) in post.sections"
                :key="tocIndex"
                class="text-sm leading-7"
              >
                <a
                  :href="`#section-${tocIndex + 1}`"
                  class="text-brand-600 t-fast hover:text-brand-700 hover:underline"
                >{{ section.heading }}</a>
              </li>
            </ol>
          </nav>

          <section
            v-for="(section, sIndex) in post.sections"
            :id="`section-${sIndex + 1}`"
            :key="section.heading"
            class="mt-10 scroll-mt-24"
          >
            <h2 class="text-2xl font-bold tracking-tight text-ink-950">{{ section.heading }}</h2>
            <p
              v-for="(paragraph, pIndex) in section.paragraphs"
              :key="pIndex"
              class="mt-4 text-base leading-8 text-ink-700"
            >
              <template v-if="Array.isArray(paragraph)"><template
                v-for="(segment, segIndex) in paragraph"
                :key="segIndex"
              ><NuxtLink
                v-if="segment && segment.to"
                :to="segment.to"
                class="font-medium text-brand-600 underline decoration-brand-300 underline-offset-2 hover:text-brand-700"
              >{{ segment.text }}</NuxtLink><a
                v-else-if="segment && segment.href"
                :href="segment.href"
                class="font-medium text-brand-600 underline decoration-brand-300 underline-offset-2 hover:text-brand-700"
                rel="noopener nofollow"
                target="_blank"
              >{{ segment.text }}<span class="sr-only"> (נפתח בכרטיסייה חדשה)</span></a><template v-else>{{ typeof segment === 'string' ? segment : segment.text }}</template></template></template>
              <template v-else>{{ paragraph }}</template>
            </p>
            <template v-if="section.list?.length">
              <p v-if="section.listTitle" class="mt-5 text-sm font-semibold text-ink-900">{{ section.listTitle }}</p>
              <ol
                v-if="section.listType === 'ordered'"
                class="mt-3 space-y-3"
              >
                <li
                  v-for="(item, iIndex) in section.list"
                  :key="iIndex"
                  class="flex gap-3 text-base leading-8 text-ink-700"
                >
                  <span class="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand-50 text-xs font-bold text-brand-700">{{ iIndex + 1 }}</span>
                  <span>{{ item }}</span>
                </li>
              </ol>
              <ul v-else class="mt-3 space-y-2">
                <li
                  v-for="(item, iIndex) in section.list"
                  :key="iIndex"
                  class="flex gap-3 text-base leading-8 text-ink-700"
                >
                  <span class="flex h-8 w-4 shrink-0 items-center justify-center" aria-hidden="true">
                    <span class="h-1.5 w-1.5 rounded-full bg-brand-500 forced-colors:bg-[CanvasText]" />
                  </span>
                  <span>{{ item }}</span>
                </li>
              </ul>
            </template>
            <div v-if="section.table?.rows?.length" class="mt-6 overflow-x-auto" tabindex="0">
              <table class="w-full border-collapse text-start [&_th]:text-start text-sm">
                <caption v-if="section.table.caption" class="sr-only">{{ section.table.caption }}</caption>
                <thead v-if="section.table.headers?.length">
                  <tr class="border-b-2 border-ink-200">
                    <template v-for="(header, hIndex) in section.table.headers" :key="hIndex">
                      <th
                        v-if="String(header ?? '').trim()"
                        scope="col"
                        class="px-3 py-2 text-sm font-bold text-ink-950"
                      >
                        {{ header }}
                      </th>
                      <!--
                        Tables whose first column holds row headers leave the
                        corner cell blank. An empty <th> names nothing, so it is
                        a <td> instead — the W3C pattern for a blank corner.
                      -->
                      <td v-else class="px-3 py-2" />
                    </template>
                  </tr>
                </thead>
                <tbody>
                  <tr
                    v-for="(row, rIndex) in section.table.rows"
                    :key="rIndex"
                    class="border-b border-ink-100 align-top"
                  >
                    <th scope="row" class="px-3 py-3 font-semibold text-ink-900">{{ row[0] }}</th>
                    <td
                      v-for="(cell, cIndex) in row.slice(1)"
                      :key="cIndex"
                      class="px-3 py-3 leading-7 text-ink-700"
                    >
                      {{ cell }}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
            <figure
              v-for="figure in section.figures || []"
              :key="figure.jpg"
              class="mt-6"
            >
              <picture>
                <source :srcset="publicAssetUrl(figure.webp)" type="image/webp">
                <img
                  :src="publicAssetUrl(figure.jpg)"
                  :alt="figure.alt"
                  :width="figure.width"
                  :height="figure.height"
                  class="h-auto w-full rounded-lg border border-ink-200 shadow-sm"
                  :class="figure.height > figure.width ? 'mx-auto max-w-xs' : ''"
                  loading="lazy"
                  decoding="async"
                >
              </picture>
              <figcaption class="mt-2 text-sm leading-6 text-ink-600" :class="figure.height > figure.width ? 'mx-auto max-w-xs' : ''">{{ figure.caption }}</figcaption>
            </figure>
            <PageImageFigure
              v-for="bodyFigure in bodyFiguresBySection.get(section.heading) || []"
              :key="bodyFigure.id"
              :figure="bodyFigure"
              :frame="bodyFigureLayout(bodyFigure).frame"
              :sizes="bodyFigureLayout(bodyFigure).sizes"
              :class="['mt-6', bodyFigureLayout(bodyFigure).class]"
              :style="bodyFigureLayout(bodyFigure).style"
            />
          </section>

          <div v-if="post.keyTakeaways?.length" class="mt-12 rounded-lg border border-brand-100 bg-brand-50/50 p-6 sm:p-8">
            <h2 class="text-lg font-bold tracking-tight text-ink-950">עיקרי הדברים</h2>
            <ul class="mt-4 space-y-2">
              <li
                v-for="(point, tIndex) in post.keyTakeaways"
                :key="tIndex"
                class="flex gap-3 text-sm leading-7 text-ink-700"
              >
                <span class="flex h-7 w-4 shrink-0 items-center justify-center" aria-hidden="true">
                  <span class="h-1.5 w-1.5 rounded-full bg-brand-500 forced-colors:bg-[CanvasText]" />
                </span>
                <span>{{ point }}</span>
              </li>
            </ul>
          </div>
        </div>
      </div>

      <section
        v-if="post.clusterIndex?.groups?.length"
        id="cluster"
        class="border-t border-ink-100 bg-surface-sunken/40 px-5 py-14 sm:px-6 sm:py-18 lg:px-10 lg:py-24"
        aria-labelledby="cluster-heading"
      >
        <div class="mx-auto max-w-7xl">
          <div class="max-w-2xl">
            <p class="text-sm font-semibold text-brand-600">{{ post.clusterIndex.eyebrow || 'מדריך מלא' }}</p>
            <h2 id="cluster-heading" class="mt-3 text-2xl font-bold tracking-tight text-ink-950 sm:text-3xl">{{ post.clusterIndex.heading }}</h2>
            <p v-if="post.clusterIndex.intro" class="mt-4 text-base leading-8 text-ink-600">{{ post.clusterIndex.intro }}</p>
          </div>
          <div class="mt-10 grid gap-x-8 gap-y-10 sm:grid-cols-2 lg:grid-cols-4">
            <div v-for="(group, gIndex) in post.clusterIndex.groups" :key="gIndex">
              <h3 class="text-sm font-bold text-ink-900">{{ group.title }}</h3>
              <ul class="mt-4 space-y-3">
                <li v-for="link in group.links" :key="link.to">
                  <NuxtLink
                    :to="link.to"
                    class="group flex flex-col gap-1 rounded-lg border border-ink-100 bg-white p-4 t-fast hover:-translate-y-0.5 hover:border-brand-200 hover:shadow-sm"
                  >
                    <span class="text-sm font-semibold text-ink-900 group-hover:text-brand-700">{{ link.label }}</span>
                    <span v-if="link.description" class="text-xs leading-6 text-ink-500">{{ link.description }}</span>
                  </NuxtLink>
                </li>
              </ul>
            </div>
          </div>
        </div>
      </section>

      <section v-if="post.faqs?.length" class="border-y border-ink-100 bg-surface-muted px-5 py-14 sm:px-6 sm:py-18 lg:px-10 lg:py-24">
        <div class="mx-auto grid max-w-7xl gap-10 lg:grid-cols-12">
          <div class="lg:col-span-5">
            <p class="text-sm font-semibold text-brand-600">שאלות נפוצות</p>
            <h2 class="mt-3 text-2xl font-bold tracking-tight text-ink-950 sm:text-3xl">מה שחשוב לדעת</h2>
          </div>
          <div class="space-y-3 lg:col-span-7">
            <details
              v-for="faq in post.faqs"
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

      <section v-if="post.relatedLinks?.length" class="px-5 py-14 sm:px-6 sm:py-18 lg:px-10 lg:py-24">
        <div class="mx-auto max-w-7xl">
          <div class="max-w-2xl">
            <p class="text-sm font-semibold text-brand-600">להמשך קריאה</p>
            <h2 class="mt-3 text-2xl font-bold tracking-tight text-ink-950 sm:text-3xl">קישורים שימושיים</h2>
          </div>
          <div class="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <NuxtLink
              v-for="link in post.relatedLinks"
              :key="link.to"
              :to="link.to"
              class="rounded-lg border border-ink-100 bg-white p-5 text-sm font-semibold text-ink-800 t-fast hover:-translate-y-0.5 hover:border-brand-200 hover:text-brand-700 hover:shadow-sm"
            >
              {{ link.label }}
            </NuxtLink>
          </div>
          <SigningReportMention
            v-if="aboutSigning"
            class="mt-8 max-w-3xl"
            :prefer="['finding-mobile', 'finding-time-to-sign']"
          />
        </div>
      </section>

      <section class="px-5 pb-16 pt-4 sm:px-6 sm:pb-20 lg:px-10 lg:pb-28">
        <div class="mx-auto max-w-5xl rounded-lg border border-ink-100 bg-white px-6 py-10 text-center shadow-sm sm:px-10">
          <h2 class="text-2xl font-bold tracking-tight text-ink-950 sm:text-3xl">{{ post.cta.title }}</h2>
          <p class="mx-auto mt-4 max-w-2xl text-base leading-8 text-ink-600">{{ post.cta.body }}</p>
          <div class="mt-8 flex flex-wrap justify-center gap-3">
            <NuxtLink
              :to="{ name: 'register', query: { ref: post.cta.ref } }"
              class="inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-brand-gradient-strong px-6 py-3 text-sm font-semibold text-white shadow-glow-brand t-fast hover:brightness-105"
            >
              התחילו בחינם
              <UIcon name="i-lucide-arrow-left" class="h-4 w-4" aria-hidden="true" />
            </NuxtLink>
            <NuxtLink
              v-if="post.cta.to"
              :to="post.cta.to"
              class="inline-flex min-h-11 items-center justify-center gap-2 rounded-full border border-brand-200 bg-white px-6 py-3 text-sm font-semibold text-brand-700 t-fast hover:bg-ink-50"
            >
              {{ post.cta.toLabel || 'מידע נוסף' }}
              <UIcon name="i-lucide-arrow-left" class="h-4 w-4" aria-hidden="true" />
            </NuxtLink>
            <NuxtLink
              to="/blog"
              class="inline-flex min-h-11 items-center justify-center rounded-full border border-ink-200 bg-white px-6 py-3 text-sm font-semibold text-ink-800 hover:bg-ink-50"
            >
              לכל המדריכים
            </NuxtLink>
          </div>
        </div>
      </section>
    </article>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { BLOG_FEED_PATH, blogCoverAlt, getBlogPost } from '~/data/seo/blog-posts'
import { authorPersonJsonLd, getAuthor } from '~/data/authors'
import { isNoindexedMarketingPath } from '~/lib/seo/indexability-contract.js'
import ContentProvenanceNote from '~/components/global/ContentProvenanceNote.vue'
import SigningReportMention from '~/components/pages/reports/SigningReportMention.vue'
import PageImageFigure from '~/components/pages/PageImageFigure.vue'
import { PAGE_COVER_FIGURE_ID, PAGE_IMAGE_CREDIT, isPageBodyFigure, pageFigureImageObject } from '~/lib/seo/page-images.js'

// The blog's name, as /blog's heading and its feed title give it.
const BLOG_NAME = 'הבלוג של Formy'

definePageMeta({
  middleware: ['root-redirect', 'self-hosted'],
})

defineRouteRules({
  swr: 3600,
})

const route = useRoute()
const runtimeConfig = useRuntimeConfig()
const publicAssetUrl = usePublicAssetUrl()
const slug = Array.isArray(route.params.slug) ? route.params.slug[0] : route.params.slug
const post = getBlogPost(slug)
// A post about signing links the signing data report, once one is published
// (the component renders nothing until then).
const aboutSigning = ['signature-field', 'signing-flow'].some((id) => post?.provenance?.capabilities?.includes(id))

if (!post) {
  throw createError({ statusCode: 404, message: 'הכתבה לא נמצאה' })
}

// The named author behind the byline and the BlogPosting `author` Person.
const author = getAuthor(post.author)

const journeyTool = {
  'rental-agreement-guide': 'rental_extension',
  'rental-guarantor-guide': 'rental_guarantor',
}[post.slug]
const journey = useJourneyAnalytics(journeyTool)
const commercialJourneyCta = ref(null)
useJourneyCta(commercialJourneyCta, {
  tool_id: journeyTool,
  workflow_id: journeyTool === 'signature_maker' ? 'collect_signatures' : 'rental_paperwork',
  placement: 'commercial_callout',
})

const appName = computed(() => runtimeConfig.public.appName || 'Formy')
const seoOrigin = computed(() => String(runtimeConfig.public.appUrl || '').replace(/\/$/, ''))
const canonicalUrl = computed(() => (seoOrigin.value ? `${seoOrigin.value}/blog/${post.slug}` : `/blog/${post.slug}`))
const heroImageUrl = computed(() => (seoOrigin.value ? `${seoOrigin.value}${post.heroImage}` : post.heroImage))
// The post's own cover (docs/seo/images/README.md): its card, drawn from what
// the post is about. Its markup names the very file the page shows.
const pageImages = await usePageImages(`/blog/${post.slug}`)
const cover = computed(() => pageImages.value?.figures?.find(figure => figure.id === PAGE_COVER_FIGURE_ID) || null)
const coverImageObject = computed(() => (
  cover.value
    ? pageFigureImageObject(cover.value, { assetUrl: publicAssetUrl, origin: seoOrigin.value, id: `${canonicalUrl.value}#cover` })
    : null
))
// The absolute URL an image element of the page loads for a public file: on
// the asset CDN in production, on the site otherwise.
const shownUrl = (src) => {
  const url = publicAssetUrl(src)
  return /^https?:\/\//.test(url) ? url : (seoOrigin.value ? `${seoOrigin.value}${url}` : url)
}
// Without a cover the page shows post.heroImage, and its markup names it by
// the URL that <img> loads. og:image keeps heroImageUrl, on the site.
const heroImageShownUrl = computed(() => shownUrl(post.heroImage))
// The figures inside the post's text (docs/seo/images/README.md, "Figures
// inside blog posts"), each under the section its record names, after the
// section's own figures. One the build found stale is already left out
// (usePageImages); one whose section the post no longer has shows nowhere,
// and the check fails on it. Only the cover loads eagerly.
const BODY_FIGURE_LAYOUTS = {
  // A template's own phone figure, at the width it takes on every page.
  phone: { frame: 'phone', class: '', sizes: '(min-width: 328px) 288px, calc(100vw - 40px)' },
  // A diagram, at the 400 CSS px it is drawn at (scripts/seo/page-images/diagram.mjs).
  diagram: { frame: 'plain', class: 'mx-auto max-w-[25rem]', sizes: '(min-width: 440px) 400px, calc(100vw - 40px)' },
}
// A capture of the product, at the CSS width it had on the screen (its 1x
// file) or narrower where the text is narrower, never wider: its words stay
// the size they were. The figure is 2px wider than the image, for the plain
// frame's 1px border on each side, so the image is drawn pixel for pixel
// rather than resampled 2px narrower. The text is 100vw - 40px wide below
// 640px, and 100vw - 48px up to its 768px.
const CAPTURE_FRAME_BORDERS = 2
function captureLayout(figure) {
  const width = Math.min(...(figure.files || []).map(file => file.width))
  if (!Number.isFinite(width)) return null
  const narrow = 40 + CAPTURE_FRAME_BORDERS
  const wide = 48 + CAPTURE_FRAME_BORDERS
  const sizes = width + narrow < 640
    ? `(min-width: ${width + narrow}px) ${width}px, calc(100vw - ${narrow}px)`
    : `(min-width: ${width + wide}px) ${width}px, (min-width: 640px) calc(100vw - ${wide}px), calc(100vw - ${narrow}px)`
  return { frame: 'plain', class: 'mx-auto', style: { maxWidth: `${width + CAPTURE_FRAME_BORDERS}px` }, sizes }
}
const bodyFigureLayout = figure => (figure.kind === 'capture' ? captureLayout(figure) : BODY_FIGURE_LAYOUTS[figure.kind] || null)
const bodyFiguresBySection = computed(() => {
  const headings = new Set((post.sections || []).map(section => section.heading))
  const bySection = new Map()
  for (const figure of pageImages.value?.figures || []) {
    if (!isPageBodyFigure(figure) || !headings.has(figure.section) || !bodyFigureLayout(figure)) continue
    bySection.set(figure.section, [...(bySection.get(figure.section) || []), figure])
  }
  return bySection
})
// Every image the post's text shows, in page order, each named by the file
// its image element loads: a section's own figures (their <img> loads the
// JPEG), then the figures inside its text. A section's own figures are
// Formy's screenshots of its product, credited as its other images are.
const textImages = computed(() => (post.sections || []).flatMap(section => [
  ...(section.figures || []).map(figure => ({
    '@type': 'ImageObject',
    url: shownUrl(figure.jpg),
    contentUrl: shownUrl(figure.jpg),
    encodingFormat: 'image/jpeg',
    width: figure.width,
    height: figure.height,
    ...(figure.caption ? { caption: figure.caption } : {}),
    ...(seoOrigin.value ? { creator: { '@id': `${seoOrigin.value}/#organization` } } : {}),
    creditText: PAGE_IMAGE_CREDIT.creditText,
    copyrightNotice: PAGE_IMAGE_CREDIT.copyrightNotice,
  })),
  ...(bodyFiguresBySection.value.get(section.heading) || [])
    .map(figure => pageFigureImageObject(figure, { assetUrl: publicAssetUrl, origin: seoOrigin.value, id: `${canonicalUrl.value}#figure-${figure.id}` }))
    .filter(Boolean),
]))
// The cover first, as the post's main image; a post that shows no other
// image keeps it alone, not in a list.
const postImage = computed(() => {
  const main = coverImageObject.value || heroImageShownUrl.value
  return textImages.value.length ? [main, ...textImages.value] : main
})
const absoluteUrl = (path) => (seoOrigin.value ? `${seoOrigin.value}${path}` : path)
const clusterItems = computed(() => (post.clusterIndex?.groups || []).flatMap((group) => group.links || []))
const keywords = computed(() => post.keywords.join(', '))
const showToc = computed(() => (post.sections?.length || 0) >= 4)
const paragraphText = (paragraph) =>
  Array.isArray(paragraph)
    ? paragraph.map((segment) => (typeof segment === 'string' ? segment : segment?.text || '')).join('')
    : paragraph
const wordCount = computed(() => {
  const parts = [post.intro]
  if (post.howTo?.steps?.length) {
    parts.push(post.howTo.name, post.howTo.description)
    for (const step of post.howTo.steps) {
      parts.push(step.name, step.text)
    }
  }
  for (const section of post.sections || []) {
    parts.push(section.heading, section.listTitle, ...(section.paragraphs || []).map(paragraphText), ...(section.list || []))
    if (section.table?.rows?.length) {
      parts.push(section.table.caption, ...(section.table.headers || []))
      for (const row of section.table.rows) {
        parts.push(...row)
      }
    }
  }
  if (post.clusterIndex?.groups?.length) {
    parts.push(post.clusterIndex.heading, post.clusterIndex.intro)
    for (const group of post.clusterIndex.groups) {
      parts.push(group.title)
      for (const link of group.links || []) parts.push(link.label, link.description)
    }
  }
  parts.push(...(post.keyTakeaways || []))
  for (const faq of post.faqs || []) {
    parts.push(faq.question, faq.answer)
  }
  return parts
    .filter(Boolean)
    .join(' ')
    .split(/\s+/)
    .filter(Boolean).length
})
const formattedDate = computed(() => {
  try {
    return new Intl.DateTimeFormat('he-IL', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(post.publishedAt))
  } catch {
    return post.publishedAt
  }
})
const formattedUpdated = computed(() => {
  if (!post.updatedAt || post.updatedAt === post.publishedAt) return ''
  try {
    return new Intl.DateTimeFormat('he-IL', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(post.updatedAt))
  } catch {
    return post.updatedAt
  }
})

useOpnSeoMeta({
  title: post.metaTitle,
  description: post.metaDescription,
  keywords,
  // A tax or National Insurance guide waiting for a professional's review
  // says "noindex, follow" (NOINDEXED_MARKETING_PAGES).
  ...(isNoindexedMarketingPath(`/blog/${post.slug}`) ? { robots: 'noindex, follow' } : {}),
  ogTitle: post.metaTitle,
  ogDescription: post.metaDescription,
  ogType: 'article',
  ogLocale: 'he_IL',
  ogSiteName: () => appName.value,
  ogUrl: canonicalUrl,
  ogImage: heroImageUrl,
  ogImageAlt: post.heroAlt,
  articlePublishedTime: post.publishedAt,
  articleModifiedTime: post.updatedAt,
  twitterCard: 'summary_large_image',
  twitterTitle: post.metaTitle,
  twitterDescription: post.metaDescription,
  twitterImage: heroImageUrl,
})

useHead({
  link: [
    { rel: 'canonical', href: canonicalUrl, key: 'canonical' },
    { rel: 'alternate', type: 'application/rss+xml', title: BLOG_NAME, href: computed(() => `${seoOrigin.value}${BLOG_FEED_PATH}`), key: 'blog-feed' },
  ],
  script: [
    {
      type: 'application/ld+json',
      key: 'blog-post-jsonld',
      innerHTML: computed(() => JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'BlogPosting',
        '@id': `${canonicalUrl.value}#article`,
        mainEntityOfPage: { '@type': 'WebPage', '@id': canonicalUrl.value },
        url: canonicalUrl.value,
        headline: post.title,
        description: post.metaDescription,
        keywords: keywords.value,
        articleSection: post.category,
        timeRequired: post.readingMinutes ? `PT${post.readingMinutes}M` : undefined,
        wordCount: wordCount.value,
        inLanguage: 'he-IL',
        datePublished: post.publishedAt,
        dateModified: post.updatedAt,
        image: postImage.value,
        ...(author ? { author: authorPersonJsonLd(author, seoOrigin.value, { image: 'avatar' }) } : {}),
        publisher: seoOrigin.value ? { '@id': `${seoOrigin.value}/#organization` } : { '@type': 'Organization', name: appName.value },
        // The blog the post belongs to, declared here with the `@id` /blog gives
        // it, so the reference resolves on the post's own page too.
        isPartOf: seoOrigin.value
          ? {
              '@type': 'Blog',
              '@id': `${seoOrigin.value}/blog#blog`,
              name: BLOG_NAME,
              url: `${seoOrigin.value}/blog`,
              isPartOf: { '@id': `${seoOrigin.value}/#website` },
            }
          : undefined,
      })),
    },
    ...(post.faqs?.length ? [{
      type: 'application/ld+json',
      key: 'blog-post-faq-jsonld',
      innerHTML: computed(() => JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'FAQPage',
        '@id': `${canonicalUrl.value}#faq`,
        inLanguage: 'he-IL',
        mainEntity: post.faqs.map((faq) => ({
          '@type': 'Question',
          name: faq.question,
          acceptedAnswer: { '@type': 'Answer', text: faq.answer },
        })),
      })),
    }] : []),
    ...(showToc.value ? [{
      type: 'application/ld+json',
      key: 'blog-post-toc-jsonld',
      innerHTML: computed(() => JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'ItemList',
        '@id': `${canonicalUrl.value}#toc`,
        name: post.title,
        itemListOrder: 'https://schema.org/ItemListOrderAscending',
        itemListElement: post.sections.map((section, i) => ({
          '@type': 'ListItem',
          position: i + 1,
          name: section.heading,
          url: `${canonicalUrl.value}#section-${i + 1}`,
        })),
      })),
    }] : []),
    ...(post.clusterIndex?.groups?.length ? [{
      type: 'application/ld+json',
      key: 'blog-post-cluster-jsonld',
      innerHTML: computed(() => JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'ItemList',
        '@id': `${canonicalUrl.value}#cluster`,
        name: post.clusterIndex.heading,
        numberOfItems: clusterItems.value.length,
        itemListOrder: 'https://schema.org/ItemListUnordered',
        itemListElement: clusterItems.value.map((link, i) => ({
          '@type': 'ListItem',
          position: i + 1,
          name: link.label,
          url: absoluteUrl(link.to),
        })),
      })),
    }] : []),
    ...(post.howTo?.steps?.length ? [{
      type: 'application/ld+json',
      key: 'blog-post-howto-jsonld',
      innerHTML: computed(() => JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'HowTo',
        '@id': `${canonicalUrl.value}#howto`,
        inLanguage: 'he-IL',
        name: post.howTo.name,
        description: post.howTo.description || post.metaDescription,
        image: postImage.value,
        ...(post.howTo.totalTime ? { totalTime: post.howTo.totalTime } : {}),
        ...(post.howTo.estimatedCost
          ? { estimatedCost: { '@type': 'MonetaryAmount', currency: 'ILS', value: post.howTo.estimatedCost } }
          : {}),
        ...(post.howTo.supply?.length
          ? { supply: post.howTo.supply.map((name) => ({ '@type': 'HowToSupply', name })) }
          : {}),
        ...(post.howTo.tool?.length
          ? { tool: post.howTo.tool.map((name) => ({ '@type': 'HowToTool', name })) }
          : {}),
        step: post.howTo.steps.map((stepItem, index) => ({
          '@type': 'HowToStep',
          position: index + 1,
          name: stepItem.name,
          text: stepItem.text,
          url: `${canonicalUrl.value}#howto-step-${index + 1}`,
        })),
      })),
    }] : []),
    {
      type: 'application/ld+json',
      key: 'blog-post-breadcrumb-jsonld',
      innerHTML: computed(() => JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'BreadcrumbList',
        '@id': `${canonicalUrl.value}#breadcrumb`,
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: appName.value, item: seoOrigin.value ? `${seoOrigin.value}/` : '/' },
          { '@type': 'ListItem', position: 2, name: 'בלוג', item: seoOrigin.value ? `${seoOrigin.value}/blog` : '/blog' },
          { '@type': 'ListItem', position: 3, name: post.title, item: canonicalUrl.value },
        ],
      })),
    },
  ],
})
</script>
