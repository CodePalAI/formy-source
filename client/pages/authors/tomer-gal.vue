<template>
  <div>
    <article class="mt-6 flex flex-col" aria-labelledby="author-heading">
      <div class="w-full md:max-w-3xl md:mx-auto px-4 md:pt-16 pb-16">
        <nav aria-label="פירורי לחם" class="mb-6 text-sm text-ink-500">
          <ol class="flex flex-wrap items-center gap-2">
            <li><NuxtLink to="/" class="hover:text-brand-700">בית</NuxtLink></li>
            <li aria-hidden="true">/</li>
            <li aria-current="page" class="font-semibold text-ink-700">{{ author.name }}</li>
          </ol>
        </nav>

        <header class="mb-8">
          <p class="text-xs font-semibold uppercase tracking-[0.22em] text-ink-500">
            Formy (פורמי) · עמוד הכותב
          </p>
          <div class="mt-4 flex items-center gap-5">
            <picture class="shrink-0">
              <source :srcset="publicAssetUrl(author.photo.webp)" type="image/webp">
              <img
                :src="publicAssetUrl(author.photo.jpg)"
                :alt="author.photo.alt"
                :width="author.photo.size"
                :height="author.photo.size"
                class="h-24 w-24 rounded-full object-cover ring-1 ring-ink-100 sm:h-32 sm:w-32"
                fetchpriority="high"
                decoding="async"
                data-testid="author-photo"
              >
            </picture>
            <div>
              <h1 id="author-heading" class="sm:text-5xl">
                {{ author.name }}
              </h1>
              <p class="mt-1 text-base font-semibold text-ink-700">
                {{ author.role }}
                <span class="whitespace-nowrap font-normal text-ink-500">(<span lang="en" dir="ltr">{{ author.alternateName }}</span>)</span>
              </p>
              <p class="mt-2 text-sm">
                <a
                  :href="author.linkedin"
                  rel="me noopener"
                  target="_blank"
                  class="inline-flex min-h-6 items-center gap-1.5 font-medium text-brand-700 underline underline-offset-4 hover:text-brand-800"
                  data-testid="author-linkedin"
                ><UIcon name="i-lucide-linkedin" class="h-4 w-4" aria-hidden="true" /><span lang="en" dir="ltr">LinkedIn</span><span class="sr-only"> (נפתח בכרטיסייה חדשה)</span></a>
              </p>
            </div>
          </div>
          <p class="mt-6 text-pretty text-base leading-7 text-ink-700">
            תומר גל הוא שותף מייסד ו-CTO של Formy (פורמי), מערכת ישראלית לבניית טפסים דיגיטליים בעברית
            לעסקים ולארגונים, עם חתימה דיגיטלית בתוך הטופס ושליחת מסמכים לחתימה. הוא אחראי לעמודים שחתומים
            בשמו, וכלי AI עוזרים לו בטיוטות ובמחקר. כאן מוסבר מי הוא, לאילו עמודים הוא אחראי, איך התוכן נכתב
            ולמי כותבים כשמוצאים טעות.
          </p>
          <p class="mt-3 text-sm text-ink-500">
            עודכן לאחרונה: <time :datetime="pageUpdatedIso">{{ pageUpdatedDisplay }}</time>
          </p>
        </header>

        <nav
          aria-labelledby="author-toc-title"
          class="mb-10 rounded-xl border border-ink-100 bg-surface-sunken/60 p-5"
        >
          <h2 id="author-toc-title" class="mb-3 text-sm font-semibold text-ink-700">
            בעמוד הזה
          </h2>
          <ul class="grid gap-2 text-sm sm:grid-cols-2">
            <li v-for="item in tableOfContents" :key="item.id">
              <a
                :href="`#${item.id}`"
                class="inline-flex min-h-6 items-center gap-2 text-brand-600 hover:text-brand-800"
              >
                {{ item.label }}
                <UIcon name="i-lucide-chevron-left" class="h-4 w-4 shrink-0 ltr-only:rotate-180" aria-hidden="true" />
              </a>
            </li>
          </ul>
        </nav>

        <section id="facts" class="scroll-mt-24" aria-labelledby="facts-title">
          <h2 id="facts-title" class="text-2xl font-semibold text-ink-900">תומר גל בקצרה</h2>
          <dl class="mt-4 divide-y divide-ink-100 border-y border-ink-100">
            <div class="grid gap-1 py-3 sm:grid-cols-[11rem_1fr] sm:gap-6">
              <dt class="font-semibold text-ink-900">שם</dt>
              <dd class="leading-7 text-ink-700">
                {{ author.name }} (<span lang="en" dir="ltr">{{ author.alternateName }}</span>)
              </dd>
            </div>
            <div class="grid gap-1 py-3 sm:grid-cols-[11rem_1fr] sm:gap-6">
              <dt class="font-semibold text-ink-900">תפקיד</dt>
              <dd class="leading-7 text-ink-700">שותף מייסד ו-CTO ב-Formy (פורמי)</dd>
            </div>
            <div class="grid gap-1 py-3 sm:grid-cols-[11rem_1fr] sm:gap-6">
              <dt class="font-semibold text-ink-900">ניסיון</dt>
              <dd class="leading-7 text-ink-700">
                יותר מ-20 שנות ניסיון בתעשיית ההייטק הישראלית, כמהנדס תוכנה בכיר, ראש צוות טכני וארכיטקט תוכנה
              </dd>
            </div>
            <div class="grid gap-1 py-3 sm:grid-cols-[11rem_1fr] sm:gap-6">
              <dt class="font-semibold text-ink-900">תפקידים</dt>
              <dd class="leading-7 text-ink-700">
                <ul class="space-y-1" data-testid="author-career">
                  <li v-for="job in author.career" :key="job.organization">
                    {{ job.role }} <template v-if="job.organizationHe">ב{{ job.organizationHe }}</template><template v-else>ב-{{ job.organization }}</template><template v-if="job.period">, {{ job.period }}</template>
                  </li>
                </ul>
              </dd>
            </div>
            <div class="grid gap-1 py-3 sm:grid-cols-[11rem_1fr] sm:gap-6">
              <dt class="font-semibold text-ink-900">השכלה</dt>
              <dd class="leading-7 text-ink-700">
                <p v-for="entry in author.education" :key="entry.institution">
                  תואר <span lang="en" dir="ltr">{{ entry.degree }}</span> ב{{ entry.field }}, {{ entry.institution }}, {{ entry.period }}
                </p>
              </dd>
            </div>
            <div class="grid gap-1 py-3 sm:grid-cols-[11rem_1fr] sm:gap-6">
              <dt class="font-semibold text-ink-900">הסמכה</dt>
              <dd class="leading-7 text-ink-700">
                <p v-for="entry in author.certifications" :key="entry.name">
                  <span lang="en" dir="ltr">{{ entry.name }}</span>
                </p>
              </dd>
            </div>
            <div class="grid gap-1 py-3 sm:grid-cols-[11rem_1fr] sm:gap-6">
              <dt class="font-semibold text-ink-900">שותף מייסד של</dt>
              <dd class="leading-7 text-ink-700">
                <ul class="space-y-1" data-testid="author-co-founded">
                  <li>
                    Formy, עם אדוה בר.
                    <NuxtLink to="/about#team" class="text-brand-700 underline underline-offset-4 hover:text-brand-800">מי אנחנו</NuxtLink>
                  </li>
                  <li v-for="company in author.coFounded" :key="company.name">
                    {{ company.name }}: {{ company.description }}
                  </li>
                </ul>
              </dd>
            </div>
            <div class="grid gap-1 py-3 sm:grid-cols-[11rem_1fr] sm:gap-6">
              <dt class="font-semibold text-ink-900">החברה</dt>
              <dd class="leading-7 text-ink-700">
                Formy מופעלת על ידי CodePal, עוסק מורשה בישראל.
                <NuxtLink to="/about" class="text-brand-700 underline underline-offset-4 hover:text-brand-800">העובדות על השירות</NuxtLink>
              </dd>
            </div>
            <div class="grid gap-1 py-3 sm:grid-cols-[11rem_1fr] sm:gap-6">
              <dt class="font-semibold text-ink-900">על מה הוא כותב</dt>
              <dd class="leading-7 text-ink-700">
                טפסים דיגיטליים בעברית, חתימה דיגיטלית ושליחת מסמכים לחתימה, טפסים ממשלתיים, מסמכי העסקה
                ושכירות, חיבור טפסים לכלים אחרים, והשוואות בין Formy לכלים אחרים.
              </dd>
            </div>
            <div class="grid gap-1 py-3 sm:grid-cols-[11rem_1fr] sm:gap-6">
              <dt class="font-semibold text-ink-900">איך התוכן נכתב</dt>
              <dd class="leading-7 text-ink-700">
                כלי AI עוזרים לו בטיוטות ובמחקר. כשהוא מאשר עמוד, כתוב בעמוד שהוא אישר אותו ומתי.
                <NuxtLink to="/editorial-policy" class="text-brand-700 underline underline-offset-4 hover:text-brand-800">מדיניות התוכן</NuxtLink>
              </dd>
            </div>
            <div class="grid gap-1 py-3 sm:grid-cols-[11rem_1fr] sm:gap-6">
              <dt class="font-semibold text-ink-900">פרופיל</dt>
              <dd class="leading-7 text-ink-700">
                <a
                  :href="author.linkedin"
                  rel="me noopener"
                  target="_blank"
                  class="text-brand-700 underline underline-offset-4 hover:text-brand-800"
                ><span lang="en" dir="ltr">LinkedIn</span><span class="sr-only"> (נפתח בכרטיסייה חדשה)</span></a>
              </dd>
            </div>
            <div class="grid gap-1 py-3 sm:grid-cols-[11rem_1fr] sm:gap-6">
              <dt class="font-semibold text-ink-900">תיקונים ופניות</dt>
              <dd class="leading-7 text-ink-700">
                <p>
                  טעות באתר:
                  <a :href="`mailto:${author.email}`" class="text-brand-700 underline underline-offset-4 hover:text-brand-800"><bdi>{{ author.email }}</bdi></a>
                </p>
                <p>
                  שאלות על השירות:
                  <a href="mailto:support@formy.co.il" class="text-brand-700 underline underline-offset-4 hover:text-brand-800"><bdi>support@formy.co.il</bdi></a>
                </p>
              </dd>
            </div>
          </dl>
        </section>

        <section id="background" class="mt-12 scroll-mt-24 space-y-4" aria-labelledby="background-title">
          <h2 id="background-title" class="text-2xl font-semibold text-ink-900">רקע מקצועי</h2>
          <div class="space-y-4 leading-7 text-ink-700" data-testid="author-bio">
            <p>
              תומר גל הוא שותף מייסד ו-CTO של Formy. יש לו יותר מ-20 שנות ניסיון בתעשיית ההייטק הישראלית
              בפיתוח מוצרי תוכנה ובתכנון ארכיטקטורות מורכבות, כמהנדס תוכנה בכיר, ראש צוות טכני וארכיטקט תוכנה.
              מאז 2022 הוא ארכיטקט תוכנה בכיר במיקרוסופט. לפני כן היה ארכיטקט תוכנה בכיר ב-AppsFlyer
              (2020-2022), שם התמחה בתשתיות ותכנן את פלטפורמת התשתיות מהיום הראשון, ולפני כן מהנדס תוכנה
              בכיר ב-Broadcom.
            </p>
            <p>
              יש לו תואר <span lang="en" dir="ltr">B.Sc.</span> במדעי המחשב מהמכללה האקדמית תל אביב-יפו
              (2012-2016) והסמכת <span lang="en" dir="ltr">Microsoft Certified: Azure Solutions Architect Expert</span>.
              הוא גם שותף מייסד של CodePal, פלטפורמה לבניית אפליקציות בעזרת AI (<span lang="en" dir="ltr">vibe coding</span>),
              ושל Glim, שהופכת תמונות לסרטון מונפש עם מוזיקה וכותרות בעברית בעזרת AI.
            </p>
          </div>
          <p class="text-sm leading-6 text-ink-500" data-testid="author-bio-source">
            מקור הרקע והציטוטים שלו בעמוד הזה: תומר גל, בריאיון ב-<time :datetime="interviewIso">{{ interviewDisplay }}</time>.
            כלי AI עזרו לנסח את הטקסטים מדבריו, והוא אישר אותם כפי שהם.
          </p>
        </section>

        <section id="why" class="mt-12 scroll-mt-24 space-y-4" aria-labelledby="why-title">
          <h2 id="why-title" class="text-2xl font-semibold text-ink-900">למה בניתי את Formy</h2>
          <figure class="rounded-2xl border border-ink-100 bg-white p-6" data-testid="author-why">
            <blockquote class="text-lg leading-8 text-ink-900">
              <p>
                בניתי את Formy כי עסקים בישראל עדיין מאבדים שעות על טפסי נייר וקובצי PDF, ואף אחד מהכלים
                שניסיתי לא התאים למה שהייתי צריך. כ-CTO תכננתי את המוצר, כתבתי את הקוד ואני עובד ישירות עם
                לקוחות, כדי ש-Formy תיתן ערך אמיתי למי שמשתמש בה.
              </p>
            </blockquote>
            <figcaption class="mt-3 text-sm text-ink-600">
              תומר גל, שותף מייסד ו-CTO של Formy
            </figcaption>
          </figure>
        </section>

        <section id="work" class="mt-12 scroll-mt-24 space-y-4" aria-labelledby="work-title">
          <h2 id="work-title" class="text-2xl font-semibold text-ink-900">העמודים שתומר גל אחראי להם</h2>
          <p class="leading-7 text-ink-700">
            תומר גל תכנן את Formy וכתב את הקוד שלה, כולל בניית הטפסים והחתימה הדיגיטלית בתוך הטופס, והוא
            עובד ישירות עם לקוחות. ב-AppsFlyer הוא תכנן תשתיות למידע רגיש בהיקפים גדולים, והניסיון הזה מנחה
            את האופן שבו Formy מטפלת בחתימות ובמידע אישי. אלה הנושאים שבהם הניסיון שלו נוגע ישירות למדריכים:
            בניית טפסים, חתימה דיגיטלית ושמירה על מידע אישי.
          </p>
          <p class="leading-7 text-ink-700">
            הניסיון שלו הוא בבניית מוצרי תוכנה, לא במשפטים או במיסוי. לכן בנושאי מס, ביטוח לאומי, חקיקה
            וחתימה אלקטרונית העמודים מקשרים למקור הרשמי, ואם יש פער, המקור הרשמי קובע. בכל העמודים בטבלה
            מופיע שמו, עם קישור לעמוד הזה.
          </p>
          <div
            class="overflow-x-auto rounded-lg border border-ink-100"
            tabindex="0"
            role="region"
            aria-labelledby="work-title"
          >
            <table class="w-full border-collapse text-start text-sm">
              <caption class="sr-only">סוגי העמודים שתומר גל אחראי להם באתר, ומספר העמודים מכל סוג</caption>
              <thead>
                <tr class="border-b border-ink-100 bg-surface-sunken/50">
                  <th scope="col" class="px-4 py-3 text-start font-semibold text-ink-700">סוג תוכן</th>
                  <th scope="col" class="px-4 py-3 text-start font-semibold text-ink-700">מה תמצאו שם</th>
                  <th scope="col" class="px-4 py-3 text-start font-semibold text-ink-700">עמודים</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="row in workRows" :key="row.to" class="border-b border-ink-50 last:border-b-0">
                  <th scope="row" class="px-4 py-3 text-start align-top font-semibold text-ink-900">
                    <NuxtLink :to="row.to" class="text-brand-700 underline underline-offset-4 hover:text-brand-800">{{ row.label }}</NuxtLink>
                  </th>
                  <td class="px-4 py-3 align-top leading-6 text-ink-700">{{ row.description }}</td>
                  <td class="px-4 py-3 align-top text-ink-700">{{ row.count }}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <h3 class="pt-2 text-lg font-semibold text-ink-900">המדריכים לטפסים ממשלתיים ולמסמכים</h3>
          <ul class="grid gap-2 sm:grid-cols-2">
            <li v-for="guide in templateGuides" :key="guide.slug">
              <NuxtLink
                :to="`/templates/${guide.slug}`"
                class="inline-flex min-h-6 items-center text-brand-700 underline underline-offset-4 hover:text-brand-800"
              >{{ guide.label }}</NuxtLink>
            </li>
          </ul>
          <h3 class="pt-2 text-lg font-semibold text-ink-900">המדריכים לפי תחום עיסוק</h3>
          <ul class="grid gap-2 sm:grid-cols-2">
            <li v-for="hub in industryHubGuides" :key="hub.slug">
              <NuxtLink
                :to="hub.path"
                class="inline-flex min-h-6 items-center text-brand-700 underline underline-offset-4 hover:text-brand-800"
              >{{ hub.label }}</NuxtLink>
            </li>
          </ul>
        </section>

        <section id="latest" class="mt-12 scroll-mt-24 space-y-4" aria-labelledby="latest-title">
          <h2 id="latest-title" class="text-2xl font-semibold text-ink-900">מדריכים שעודכנו לאחרונה</h2>
          <ul class="divide-y divide-ink-100 border-y border-ink-100">
            <li v-for="post in recentPosts" :key="post.slug" class="py-3">
              <NuxtLink
                :to="`/blog/${post.slug}`"
                class="font-semibold text-ink-900 underline-offset-4 hover:text-brand-700 hover:underline"
              >{{ post.title }}</NuxtLink>
              <p class="mt-1 text-sm text-ink-500">
                {{ post.category }} · עודכן ב-<time :datetime="post.date">{{ post.dateDisplay }}</time>
              </p>
            </li>
          </ul>
          <p>
            <NuxtLink to="/blog" class="inline-flex items-center gap-2 font-semibold text-brand-700 hover:text-brand-800">
              לכל {{ blogCount }} המדריכים בבלוג
              <UIcon name="i-lucide-arrow-left" class="h-4 w-4 ltr-only:rotate-180" aria-hidden="true" />
            </NuxtLink>
          </p>
        </section>

        <section id="process" class="mt-12 scroll-mt-24 space-y-4" aria-labelledby="process-title">
          <h2 id="process-title" class="text-2xl font-semibold text-ink-900">איך התוכן נכתב</h2>
          <p class="leading-7 text-ink-700">
            כך אנחנו עובדים בכל עמוד שנכתב או מתעדכן:
          </p>
          <ol class="list-decimal space-y-3 ps-6 leading-7 text-ink-700">
            <li v-for="step in processSteps" :key="step.title">
              <strong class="font-semibold text-ink-900">{{ step.title }}</strong>
              {{ step.body }}
            </li>
          </ol>
          <p class="leading-7 text-ink-700" data-testid="owner-review-step">
            כשתומר עובר על עמוד בעצמו, כתוב בעמוד מתי.
          </p>
          <p class="rounded-lg border border-ink-100 bg-surface-sunken/60 p-4 text-sm leading-6 text-ink-700">
            מה אומר השם של תומר גל על עמוד: שהוא אחראי לעמוד, ושכלי AI עזרו לו בטיוטה ובמחקר. אם הוא אישר את
            פרסום העמוד, כתוב בעמוד גם מתי. מה הוא לא אומר: שהתוכן
            נבדק בידי עורך דין, רואה חשבון או איש מקצוע מוסמך אחר. העבודה שלו היא של מי שבנה את המוצר, לא ייעוץ
            משפטי או ייעוץ מס.
            <NuxtLink to="/editorial-policy" class="font-semibold text-brand-700 underline underline-offset-4 hover:text-brand-800">כל הפרטים במדיניות התוכן</NuxtLink>
          </p>
        </section>

        <section id="contact" class="mt-12 scroll-mt-24 space-y-4" aria-labelledby="contact-title">
          <h2 id="contact-title" class="text-2xl font-semibold text-ink-900">למי לכתוב</h2>
          <figure class="rounded-2xl border border-ink-100 bg-white p-6" data-testid="author-contact">
            <blockquote class="text-lg leading-8 text-ink-900">
              <p>
                היום אני בונה את Formy עם צוות קטן ועם כלי AI לכתיבת קוד, ואני קורא כל יום את המשוב של הלקוחות
                ואת הפניות לתמיכה. מצאתם טעות באתר? כתבו לי ל-<a
                  :href="`mailto:${author.email}`"
                  class="text-brand-700 underline underline-offset-4 hover:text-brand-800"
                ><bdi>{{ author.email }}</bdi></a> ואטפל בזה מיד.
              </p>
            </blockquote>
            <figcaption class="mt-3 text-sm text-ink-600">
              תומר גל
            </figcaption>
          </figure>
          <p class="leading-7 text-ink-700">
            לשאלות על השירות, על החשבון או על תשלום כותבים לתמיכה:
            <a href="mailto:support@formy.co.il" class="text-brand-700 underline underline-offset-4 hover:text-brand-800"><bdi>support@formy.co.il</bdi></a>
          </p>
        </section>

        <section id="faq" class="mt-12 scroll-mt-24 space-y-6" aria-labelledby="faq-title">
          <h2 id="faq-title" class="text-2xl font-semibold text-ink-900">שאלות נפוצות</h2>
          <div v-for="faq in faqs" :key="faq.question" class="space-y-2">
            <h3 class="text-lg font-semibold text-ink-900">{{ faq.question }}</h3>
            <p class="leading-7 text-ink-700">{{ faq.answer }}</p>
          </div>
        </section>

        <section class="mt-12 rounded-xl border border-ink-100 bg-white p-6 shadow-sm" aria-labelledby="author-cta-title">
          <h2 id="author-cta-title" class="text-xl font-semibold text-ink-900">רוצים לנסות את מה שמתואר במדריכים?</h2>
          <p class="mt-2 leading-7 text-ink-700">
            פותחים חשבון בחינם, בוחרים תבנית ומשתפים קישור לטופס בתוך דקות.
          </p>
          <div class="mt-4 flex flex-wrap gap-3">
            <NuxtLink
              :to="{ name: 'register', query: { ref: 'about_author' } }"
              class="inline-flex h-11 items-center justify-center rounded-full bg-brand-600 px-5 text-sm font-semibold text-white t-fast hover:bg-brand-700"
            >
              התחילו בחינם
            </NuxtLink>
            <NuxtLink
              to="/templates"
              class="inline-flex h-11 items-center justify-center rounded-full border border-brand-200 bg-white px-5 text-sm font-medium text-brand-700 t-fast hover:border-brand-300 hover:bg-brand-50"
            >
              עיון בתבניות
            </NuxtLink>
          </div>
        </section>
      </div>
    </article>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { TOMER_GAL, authorPersonJsonLd, authorProfileJsonLd } from '~/data/authors'
import { blogPosts } from '~/data/seo/blog-posts'
import { indexableComparePages } from '~/data/seo/comparison-pages'
import { OWNED_OFFICIAL_FORM_GUIDES, TEMPLATE_GUIDE_BYLINES } from '~/data/seo/template-guide-bylines'
import { PUBLISHED_INTEGRATION_SLUGS } from '~/lib/seo/indexability-contract'
import { changelogMonths } from '~/lib/changelog.js'
import { guides } from '~/data/guides/catalog.js'
import { developerDocs } from '~/data/developers/catalog.js'
import { helpArticles } from '~/data/help/catalog.js'
import { BYLINED_FEATURE_PAGES, BYLINED_TOOL_PAGES } from '~/data/seo/bylined-pages.js'

defineRouteRules({
  swr: 3600,
})

const runtimeConfig = useRuntimeConfig()
const publicAssetUrl = usePublicAssetUrl()
const seoOrigin = computed(() => String(runtimeConfig.public.appUrl || '').replace(/\/$/, ''))
const canonicalUrl = computed(() => (seoOrigin.value ? `${seoOrigin.value}${TOMER_GAL.path}` : TOMER_GAL.path))

const author = TOMER_GAL
const seoTitle = 'תומר גל, שותף מייסד ו-CTO ב-Formy'
const seoDescription = 'תומר גל הוא שותף מייסד ו-CTO של Formy (פורמי). הוא אחראי לעמודים שחתומים בשמו, וכלי AI עוזרים לו בטיוטות ובמחקר. כאן מוסבר מי הוא ואיך התוכן נכתב.'

// The day this page last changed in what a reader sees (the responsibility and AI-assistance wording of
// docs/seo/decision-log/2026-11-27-authorship-narrow.md), not the date of the newest article.
const pageUpdatedIso = '2026-12-02'
const pageUpdatedDisplay = '2 בדצמבר 2026'
// The day the page was first published.
const pageCreatedIso = '2026-10-16'
// The guided interview in which he supplied his background and approved the
// bio and quote texts on this page (data/authors.js).
const interviewIso = '2026-11-04'
const interviewDisplay = '4 בנובמבר 2026'

const tableOfContents = [
  { id: 'facts', label: 'תומר גל בקצרה' },
  { id: 'background', label: 'רקע מקצועי' },
  { id: 'why', label: 'למה בניתי את Formy' },
  { id: 'work', label: 'העמודים שבאחריותו' },
  { id: 'latest', label: 'מדריכים שעודכנו לאחרונה' },
  { id: 'process', label: 'איך התוכן נכתב' },
  { id: 'contact', label: 'למי לכתוב' },
  { id: 'faq', label: 'שאלות נפוצות' },
]

const blogCount = blogPosts.length
// The official form guides first, the Formy-owned ones after the rest, then the documents.
const isFormGuide = (guide) => guide.slug.startsWith('form-')
const templateGuides = [
  ...TEMPLATE_GUIDE_BYLINES.filter(isFormGuide),
  ...OWNED_OFFICIAL_FORM_GUIDES,
  ...TEMPLATE_GUIDE_BYLINES.filter((guide) => !isFormGuide(guide)),
]
// The industry hubs whose use-case guide carries his byline (plan item #27),
// by the name each hub shows. Listed here rather than read from the 150 KB hub
// metadata; test/unit/content-authorship.test.ts keeps it equal to the hubs
// that have a guide, and each name equal to the hub's own.
const industryHubGuides = [
  { slug: 'construction_forms', label: 'טפסים לבנייה וקבלנות' },
  { slug: 'automotive_forms', label: 'טפסי רכב' },
  { slug: 'real_estate_forms', label: 'טפסי נדל״ן' },
  { slug: 'retail_forms', label: 'טפסי קמעונאות' },
  { slug: 'summer_camps_forms', label: 'טפסי קייטנות קיץ' },
  { slug: 'childcare_forms', label: 'טפסים לגנים ולמעונות יום' },
  { slug: 'manufacturing_forms', label: 'טפסים לתעשייה וייצור' },
].map((hub) => ({ ...hub, path: `/templates/industries/${hub.slug}` }))

const workRows = [
  {
    label: 'מדריכים בבלוג',
    to: '/blog',
    description: 'מדריכים בעברית לבניית טפסים, חתימה דיגיטלית, טפסים ממשלתיים, הצהרות בריאות, חוזים והרשמה.',
    count: blogCount,
  },
  {
    label: 'השוואות',
    to: '/compare',
    description: 'Formy מול כלי טפסים וחתימה אחרים, עם התאריך שבו כל נתון נבדק מול האתר של הכלי האחר.',
    count: indexableComparePages.length,
  },
  {
    label: 'טפסים ממשלתיים ומסמכים',
    to: '/templates/israeli-government-forms',
    description: 'מדריכים לטפסים של רשות המסים והביטוח הלאומי, ולהסכם עבודה, למכתב סיום העסקה ולחוזה שכירות, עם קישור למקור הרשמי.',
    count: templateGuides.length,
  },
  {
    label: 'מדריכי חיבור',
    to: '/integrations',
    description: 'איך מחברים טופס ל-Google Sheets, ל-Slack, ל-Make, ל-Zapier, ל-Webhook ולכלים נוספים.',
    count: PUBLISHED_INTEGRATION_SLUGS.length,
  },
  {
    label: 'מדריכים לפי תחום עיסוק',
    to: '/templates',
    description: 'התבניות של תחום אחד לפי סדר העבודה: מה כל טופס אוסף, מה מחברים אליו ובאיזה מסלול, ומה Formy לא עושה בתחום.',
    count: industryHubGuides.length,
  },
  {
    label: 'מדריכי תהליך',
    to: '/guides',
    description: 'תהליכים עסקיים שלמים ב-Formy, כמו קליטת עובד חדש והשכרת דירה: אילו טפסים, באיזה סדר, מי חותם, מה נשמר איפה וכמה זה עולה.',
    count: guides.length,
  },
  {
    label: 'תיעוד למפתחים',
    to: '/developers',
    description: 'התיעוד הטכני באנגלית: ה-API והטוקנים, ה-Webhooks והחתימה שלהם, ה-SDK להטמעה, מילוי מראש, בקשות חתימה ב-API ושרת ה-MCP.',
    count: developerDocs.length,
  },
  {
    label: 'מדריכי עזרה',
    to: '/help',
    description: 'איך עושים משימה אחת ב-Formy, צעד אחר צעד, עם שמות הכפתורים וההודעות כפי שהם מופיעים במוצר.',
    // An article joins the count once it carries his byline (data/help/catalog.js).
    count: helpArticles.filter((article) => article.byline !== false).length,
  },
  {
    label: 'עמודי יכולות שחתומים בשמו',
    to: '/features',
    description: 'עמודים שמסבירים יכולת של Formy: מה היא עושה, איך מגדירים אותה, באיזה מסלול היא זמינה ומה היא לא עושה.',
    count: BYLINED_FEATURE_PAGES.length,
  },
  {
    label: 'כלים שחתומים בשמו',
    to: '/tools',
    description: 'כלים שעובדים בדפדפן בלי חשבון: מחולל תמונת חתימה, בדיקה ראשונית של חתימה בקובץ ומחשבון נקודות זיכוי. בכל עמוד כתוב מה הכלי עושה ומה הוא לא עושה.',
    count: BYLINED_TOOL_PAGES.length,
  },
  {
    label: 'עמוד באנגלית',
    to: '/hebrew-form-builder',
    description: 'עמוד באנגלית למי שמחפש בונה טפסים בעברית: מה Formy עושה בעברית ומימין לשמאל, ומה היא לא עושה.',
    count: 1,
  },
  {
    label: 'יומן השינויים',
    to: '/changelog',
    description: 'מה השתנה במוצר ומתי: כל עדכון מתוארך ביום שבו עלה לאוויר, עם מה שהוא נותן, המסלול שבו הוא זמין והסבר מלא. סיכום אחד לכל חודש.',
    count: changelogMonths().length,
  },
]

const israelDate = new Intl.DateTimeFormat('he-IL', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'Asia/Jerusalem',
})

// Newest edits first. Ties keep a stable order, so the server and the browser
// render the same list.
const recentPosts = [...blogPosts]
  .map((post) => ({ ...post, date: post.updatedAt || post.publishedAt }))
  .sort((a, b) => String(b.date).localeCompare(String(a.date)) || a.slug.localeCompare(b.slug))
  .slice(0, 6)
  .map((post) => ({
    slug: post.slug,
    title: post.title,
    category: post.category,
    date: post.date,
    dateDisplay: israelDate.format(new Date(`${post.date}T12:00:00Z`)),
  }))

const processSteps = [
  {
    title: 'כתיבה בסיוע כלי AI.',
    body: 'בעמוד שחתום בשם של תומר גל, הוא אחראי לעמוד, וכלי AI עוזרים לו בטיוטה ובמחקר. עמודי התוכן שלנו שאינם חתומים בשם של אדם נכתבים בסיוע כלי AI, וכשבדקנו אותם מול המוצר, כתוב בהם מתי. כלי AI לא מוצג אצלנו ככותב של עמוד.',
  },
  {
    title: 'בדיקה מול המוצר.',
    body: 'טענה על Formy, כמו שם של הגדרה, מגבלה או מסלול, נבדקת לפני הפרסום מול הקוד של המוצר ומול השירות החי, גם היא בסיוע כלי AI. תכונה שלא קיימת, או שכבויה, לא אמורה להופיע כזמינה. מצאתם כזו? כתבו לנו.',
  },
  {
    title: 'מקור רשמי בנושאים רגישים.',
    body: 'בנושאי מס, ביטוח לאומי, חקיקה וחתימה אלקטרונית יש קישור למקור הרשמי. אם יש פער בין העמוד שלנו למקור הרשמי, המקור הרשמי קובע.',
  },
  {
    title: 'אישור.',
    body: 'כשתומר מאשר עמוד, כתוב בעמוד שהוא אישר אותו ומתי. בלי תיעוד של אישור, לא כתוב בעמוד שהוא אושר. העובדות נלקחות מהמקורות שמצוטטים בעמוד ומהמוצר עצמו.',
  },
  {
    title: 'תיקונים.',
    body: 'מי שמוצא טעות כותב לתומר גל בדוא״ל tomer@formy.co.il, או לתמיכה בדוא״ל support@formy.co.il. אנחנו מתקנים את העמוד ומעדכנים את תאריך העדכון שלו.',
  },
]

const faqs = [
  {
    question: 'מי כותב את התוכן ב-Formy?',
    answer: 'תומר גל, שותף מייסד ו-CTO של Formy (פורמי), אחראי לעמודים שחתומים בשמו, וכלי AI עוזרים לו בטיוטות ובמחקר. עמודי התוכן שלנו שאינם חתומים בשם של אדם נכתבים בסיוע כלי AI, וכשבדקנו אותם מול המוצר, כתוב בהם מתי.',
  },
  {
    question: 'האם המדריכים נכתבים בעזרת בינה מלאכותית?',
    answer: 'כן, וכתוב את זה בעמודים עצמם. כלי AI עוזרים בטיוטות ובמחקר, אבל כלי AI לא מוצג אצלנו ככותב של עמוד. העובדות נלקחות מהמקורות שמצוטטים בעמוד ומהמוצר עצמו.',
  },
  {
    question: 'האם המדריכים מחליפים ייעוץ משפטי או ייעוץ מס?',
    answer: 'לא. המדריכים הם מידע כללי, ותומר גל, שאחראי לעמודים שחתומים בשמו, בנה את המוצר: הוא לא עורך דין ולא רואה חשבון, והמדריכים לא נבדקו בידי עורך דין או רואה חשבון. לפני פעולה בנושא מס, זכויות או חוזה, בדקו מול המקור הרשמי שמקושר בעמוד או התייעצו עם איש מקצוע.',
  },
  {
    question: 'מה הקשר בין תומר גל, Formy ו-CodePal?',
    answer: 'תומר גל הוא שותף מייסד ו-CTO של Formy (פורמי). הוא ואדוה בר הקימו יחד גם את CodePal, ו-Formy היא מוצר של CodePal, עוסק מורשה בישראל שמפעיל את השירות. מי עומד מאחורי השירות, ועובדות כמו מחירים, מכסות ואחסון המידע, מרוכזים בעמוד אודות.',
  },
  {
    question: 'איך מדווחים על טעות במדריך?',
    answer: 'כותבים לתומר גל בדוא״ל tomer@formy.co.il, עם כתובת העמוד ומה לא מדויק. אם יש מקור רשמי שמראה את הנוסח הנכון, מצרפים אליו קישור. לשאלות על השירות כותבים לתמיכה בדוא״ל support@formy.co.il.',
  },
]

useOpnSeoMeta({
  title: seoTitle,
  description: seoDescription,
  ogType: 'profile',
  breadcrumbs: [
    { name: 'בית', url: '/' },
    { name: author.name, url: author.path },
  ],
})

// A ProfilePage whose main entity is the author (Google's profile-page and
// author markup guidance). Every value is visible on the page above: the
// summary opens his background, the college and the certification are in his
// facts, and the subjects are the ones his background and his pages cover.
// His employer is not marked up; `worksFor` stays Formy.
const profileJsonLd = computed(() => {
  const person = authorPersonJsonLd(author, seoOrigin.value, { image: 'photo' })
  return {
    '@context': 'https://schema.org',
    '@type': 'ProfilePage',
    '@id': `${canonicalUrl.value}#profile`,
    url: canonicalUrl.value,
    name: seoTitle,
    description: seoDescription,
    inLanguage: 'he-IL',
    dateCreated: pageCreatedIso,
    dateModified: pageUpdatedIso,
    ...(seoOrigin.value ? { isPartOf: { '@id': `${seoOrigin.value}/#website` } } : {}),
    ...(seoOrigin.value ? { publisher: { '@id': `${seoOrigin.value}/#organization` } } : {}),
    mainEntity: {
      ...person,
      ...authorProfileJsonLd(author),
      agentInteractionStatistic: {
        '@type': 'InteractionCounter',
        interactionType: 'https://schema.org/WriteAction',
        userInteractionCount: blogCount,
      },
    },
    hasPart: recentPosts.map((post) => ({
      '@type': 'BlogPosting',
      headline: post.title,
      url: seoOrigin.value ? `${seoOrigin.value}/blog/${post.slug}` : `/blog/${post.slug}`,
      dateModified: post.date,
      author: person['@id'] ? { '@id': person['@id'] } : { '@type': 'Person', name: author.name },
    })),
  }
})

useHead({
  script: [
    {
      type: 'application/ld+json',
      key: 'author-profile-jsonld',
      innerHTML: computed(() => JSON.stringify(profileJsonLd.value)),
    },
  ],
})
</script>
