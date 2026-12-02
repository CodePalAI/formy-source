<template>
  <div dir="rtl" class="min-h-full bg-surface text-ink-800 selection:bg-brand-100 selection:text-ink-950">
    <section class="border-b border-ink-100 bg-white px-5 py-14 sm:px-6 sm:py-20 lg:px-10" aria-labelledby="morning-hero-heading">
      <div class="mx-auto grid max-w-7xl items-start gap-10 lg:grid-cols-12 lg:gap-14">
        <div class="lg:col-span-7">
          <nav aria-label="פירורי לחם" class="mb-6 text-sm text-ink-600">
            <ol class="flex flex-wrap items-center gap-2">
              <li><NuxtLink to="/" class="underline underline-offset-4">בית</NuxtLink></li>
              <li aria-hidden="true">/</li>
              <li><NuxtLink :to="{ name: 'features' }" class="underline underline-offset-4">יכולות</NuxtLink></li>
              <li aria-hidden="true">/</li>
              <li aria-current="page">{{ page.breadcrumb }}</li>
            </ol>
          </nav>
          <p class="text-sm font-semibold text-brand-700">{{ page.eyebrow }}</p>
          <h1 id="morning-hero-heading" class="mt-4 text-3xl font-bold leading-tight text-ink-950 sm:text-5xl">
            {{ page.heading }}
          </h1>
          <p class="mt-6 max-w-2xl text-lg leading-8 text-ink-700" data-testid="morning-answer">
            {{ page.answer }}
          </p>
          <p class="mt-4 max-w-2xl text-base leading-7 text-ink-800" data-testid="morning-statement">
            {{ page.statement }}
          </p>
          <div class="mt-8 flex flex-wrap gap-3">
            <NuxtLink
              :to="primaryCta.to"
              data-testid="morning-start"
              class="inline-flex min-h-12 items-center justify-center rounded-lg bg-brand-gradient-strong px-6 py-3 font-bold text-white shadow-glow-brand hover:brightness-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2"
            >
              {{ primaryCta.label }}
            </NuxtLink>
            <NuxtLink
              :to="{ name: 'integrations', state: { ref: 'features_morning_integration_hero' } }"
              class="inline-flex min-h-12 items-center justify-center rounded-lg border border-ink-200 px-6 py-3 font-semibold text-ink-800 hover:bg-brand-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2"
            >
              כל האינטגרציות של Formy
            </NuxtLink>
          </div>
          <p class="mt-6 flex flex-wrap items-center gap-x-3 gap-y-2 text-sm leading-7 text-ink-600" data-testid="morning-byline">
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
                מאת
                <NuxtLink
                  v-if="authorPath"
                  :to="authorPath"
                  rel="author"
                  class="font-semibold text-brand-700 underline underline-offset-4"
                >{{ author.name }}</NuxtLink>
                <span v-else class="font-semibold text-ink-800">{{ author.name }}</span>, {{ author.role }}
              </span>
            </span>
            <span aria-hidden="true">·</span>
            <span>עודכן לאחרונה: <time :datetime="updatedAt">{{ updatedLabel }}</time></span>
          </p>
        </div>

        <aside class="rounded-lg border border-ink-200 bg-surface-sunken/50 p-6 lg:col-span-5" aria-labelledby="morning-facts-heading">
          <h2 id="morning-facts-heading" class="text-xl font-bold text-ink-950">בקצרה</h2>
          <dl class="mt-4 divide-y divide-ink-200">
            <div v-for="fact in quickFacts" :key="fact.term" class="grid gap-1 py-3 sm:grid-cols-3 sm:gap-4">
              <dt class="text-sm font-semibold text-ink-700">{{ fact.term }}</dt>
              <dd class="text-sm leading-6 text-ink-900 sm:col-span-2">{{ fact.detail }}</dd>
            </div>
          </dl>
          <p class="mt-4 text-xs leading-6 text-ink-600">
            נכון ל-<time :datetime="verifiedAt">{{ verifiedLabel }}</time>. המסלולים והמכסות של מורנינג לפי המחירון שלה, שנקרא ב-{{ priceListReadLabel }}.
          </p>
        </aside>
      </div>
    </section>

    <nav aria-label="ניווט פנים-עמוד" class="border-b border-ink-100 bg-white px-5 py-4 sm:px-6 lg:px-10">
      <ol class="mx-auto flex max-w-7xl flex-wrap gap-x-6 gap-y-3 text-sm">
        <li v-for="item in sectionNav" :key="item.id">
          <a :href="`#${item.id}`" class="font-semibold text-brand-700 underline underline-offset-4">{{ item.label }}</a>
        </li>
      </ol>
    </nav>

    <section id="what" class="scroll-mt-24 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="morning-what-heading">
      <div class="mx-auto max-w-7xl">
        <div class="max-w-3xl">
          <h2 id="morning-what-heading" class="text-3xl font-bold text-ink-950">מה Formy עושה מול מורנינג</h2>
          <p class="mt-4 leading-8 text-ink-700">
            אחרי החיבור, Formy בונה בקשת מסמך אחת מתגובה אחת שהושלמה. הבקשה כוללת את הלקוח, שורת ההכנסה, המטבע, הגדרת המע״מ והאם מורנינג תשלח את המסמך במייל. היא אינה מוכיחה תשלום ואינה מחכה לסבב חתימות מאוחר יותר.
          </p>
        </div>
        <ul class="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          <li v-for="point in valuePoints" :key="point.title" class="rounded-lg border border-ink-100 bg-white p-5 shadow-sm">
            <span class="inline-flex h-10 w-10 items-center justify-center rounded-md bg-brand-50 text-brand-700 ring-1 ring-brand-100" aria-hidden="true">
              <UIcon :name="point.icon" class="h-5 w-5" />
            </span>
            <h3 class="mt-4 text-lg font-bold text-ink-950">{{ point.title }}</h3>
            <p class="mt-2 text-sm leading-6 text-ink-700">{{ point.detail }}</p>
          </li>
        </ul>
        <div class="mt-10 overflow-x-auto rounded-lg border border-ink-200 bg-white" tabindex="0" role="region" aria-label="סוגי מסמכים נתמכים">
          <table class="w-full min-w-[42rem] text-sm">
            <caption class="sr-only">סוגי המסמכים ש-Formy יכולה לבקש ממורנינג להפיק</caption>
            <thead>
              <tr class="border-b border-ink-200 bg-surface-sunken/60">
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">סוג המסמך</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">המספר במורנינג</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">מתי לשקול</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-ink-100">
              <tr v-for="type in documentTypes" :key="type.value">
                <th scope="row" class="p-4 text-start font-semibold text-ink-950">{{ type.label }}</th>
                <td class="p-4 text-ink-700"><bdi dir="ltr">{{ type.value }}</bdi></td>
                <td class="p-4 leading-6 text-ink-700">{{ type.use }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </section>

    <section id="connect" class="scroll-mt-24 bg-surface-sunken/50 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="morning-connect-heading">
      <div class="mx-auto grid max-w-7xl gap-10 lg:grid-cols-12">
        <div class="lg:col-span-4">
          <h2 id="morning-connect-heading" class="text-3xl font-bold text-ink-950">איך מחברים חשבון מורנינג</h2>
          <p class="mt-4 leading-8 text-ink-700">
            החיבור נעשה באישור של בעל החשבון במורנינג. אין מפתח שמעתיקים מהגדרות מפתחים, ואין פעולה שצוות Formy עושה במקום הלקוח.
          </p>
        </div>
        <ol class="grid gap-5 lg:col-span-8">
          <li v-for="(step, index) in connectSteps" :key="step.title" class="grid gap-2 rounded-lg border border-ink-100 bg-white p-5 shadow-sm sm:grid-cols-[2.5rem_1fr]">
            <span class="flex h-10 w-10 items-center justify-center rounded-full bg-brand-50 font-bold text-brand-700 ring-1 ring-brand-100" aria-hidden="true">{{ index + 1 }}</span>
            <div>
              <h3 class="text-lg font-bold text-ink-950">{{ step.title }}</h3>
              <p class="mt-2 leading-7 text-ink-700">{{ step.detail }}</p>
            </div>
          </li>
        </ol>
      </div>
    </section>

    <section id="settings" class="scroll-mt-24 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="morning-settings-heading">
      <div class="mx-auto max-w-7xl">
        <div class="max-w-3xl">
          <h2 id="morning-settings-heading" class="text-3xl font-bold text-ink-950">מה מגדירים בטופס</h2>
          <p class="mt-4 leading-8 text-ink-700">
            ההגדרה נמצאת בלשונית אינטגרציות של הטופס. היא מפורשת בכוונה: מסמך שהופק במורנינג הוא פעולה חשבונאית אמיתית, ולכן ברירות מחדל ש״מנחשות״ בשבילכם מסוכנות.
          </p>
        </div>
        <figure class="mt-8 max-w-2xl" data-testid="morning-settings-figure">
          <picture>
            <CaptureSources
              :jpg="settingsShot.jpg"
              :webp="settingsShot.webp"
              sizes="(min-width: 720px) 672px, (min-width: 640px) calc(100vw - 3rem), calc(100vw - 2.5rem)"
            />
            <img
              :src="publicAssetUrl(settingsShot.jpg)"
              :alt="settingsShot.alt"
              :width="settingsShot.width"
              :height="settingsShot.height"
              class="h-auto w-full rounded-lg border border-ink-200 shadow-sm"
              loading="lazy"
              decoding="async"
            >
          </picture>
          <figcaption class="mt-3 text-sm leading-6 text-ink-600">{{ settingsShot.caption }}</figcaption>
        </figure>
        <ul class="mt-8 grid gap-5 md:grid-cols-2 lg:grid-cols-3">
          <li v-for="group in settingsGroups" :key="group.title" class="rounded-lg border border-ink-100 bg-white p-5 shadow-sm">
            <h3 class="text-lg font-bold text-ink-950">{{ group.title }}</h3>
            <p class="mt-2 text-sm leading-7 text-ink-700">{{ group.detail }}</p>
          </li>
        </ul>
        <div class="mt-8 rounded-lg border border-ink-100 bg-white p-5">
          <h3 class="text-lg font-bold text-ink-950">הגדרת המע״מ במסמך</h3>
          <dl class="mt-4 grid gap-3 sm:grid-cols-3">
            <div v-for="option in vatOptions" :key="option.value" class="rounded-lg bg-surface-sunken/70 p-4">
              <dt class="text-sm font-semibold text-ink-950"><bdi dir="ltr">{{ option.value }}</bdi></dt>
              <dd class="mt-1 text-sm leading-6 text-ink-700">{{ option.label }}</dd>
            </div>
          </dl>
        </div>
      </div>
    </section>

    <section id="preview" class="scroll-mt-24 bg-surface-sunken/50 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="morning-preview-heading">
      <div class="mx-auto grid max-w-7xl gap-8 lg:grid-cols-12">
        <div class="lg:col-span-5">
          <h2 id="morning-preview-heading" class="text-3xl font-bold text-ink-950">תצוגה מקדימה לפני מסמך אמיתי</h2>
          <p class="mt-4 leading-8 text-ink-700">
            לפני הפעלה, שולחים את הטופס פעם אחת עם נתוני בדיקה. התצוגה המקדימה מראה את הבקשה ש-Formy תשלח למורנינג, ומאפשרת לפתוח PDF לדוגמה כשמורנינג מחזירה אותו.
          </p>
        </div>
        <ul class="grid gap-4 lg:col-span-7">
          <li v-for="point in previewPoints" :key="point" class="rounded-lg border border-ink-100 bg-white p-5 leading-7 text-ink-700 shadow-sm">
            {{ point }}
          </li>
        </ul>
      </div>
    </section>

    <section id="history" class="scroll-mt-24 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="morning-history-heading">
      <div class="mx-auto max-w-7xl">
        <div class="max-w-3xl">
          <h2 id="morning-history-heading" class="text-3xl font-bold text-ink-950">היסטוריית הפקות: מה קרה בכל תגובה</h2>
          <p class="mt-4 leading-8 text-ink-700">
            ההיסטוריה נשארת גם אם המסלול השתנה או החיבור הפסיק לעבוד. הפעולות על רשומה מגיעות מהשרת: ניסיון חוזר מוצע רק כשידוע שלא נוצר מסמך; בבקשה לא ודאית מוצעת בדיקה מול מורנינג או קישור למסמך קיים.
          </p>
        </div>
        <div class="mt-8 overflow-x-auto rounded-lg border border-ink-200 bg-white" tabindex="0" role="region" aria-label="מצבי היסטוריית ההפקות">
          <table class="w-full min-w-[48rem] text-sm">
            <caption class="sr-only">מצבי היסטוריית ההפקות של חיבור מורנינג</caption>
            <thead>
              <tr class="border-b border-ink-200 bg-surface-sunken/60">
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">מצב</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">מה זה אומר</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-ink-100">
              <tr v-for="state in issuanceStates" :key="state.state">
                <th scope="row" class="p-4 text-start font-semibold text-ink-950">{{ state.label }}</th>
                <td class="p-4 leading-6 text-ink-700">{{ state.meaning }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </section>

    <section id="plans" class="scroll-mt-24 bg-surface-sunken/50 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="morning-plans-heading">
      <div class="mx-auto max-w-7xl">
        <div class="max-w-3xl">
          <h2 id="morning-plans-heading" class="text-3xl font-bold text-ink-950">מסלולים: Formy בנפרד, מורנינג בנפרד</h2>
          <p class="mt-4 leading-8 text-ink-700">
            החיבור תלוי בשתי זכאויות: מסלול Formy שמאפשר את האינטגרציה, וחשבון מורנינג פעיל בתשלום. המספרים בטבלת מורנינג הם מתוך מחירון מורנינג, שנקרא ב-{{ priceListReadLabel }}, ואינם מחירי Formy.
          </p>
        </div>
        <ul class="mt-8 grid gap-4 lg:grid-cols-3">
          <li v-for="note in planNotes" :key="note" class="rounded-lg border border-ink-100 bg-white p-5 leading-7 text-ink-700 shadow-sm">{{ note }}</li>
        </ul>
        <div class="mt-8 grid gap-6 lg:grid-cols-2">
          <div class="overflow-x-auto rounded-lg border border-ink-200 bg-white" tabindex="0" role="region" aria-label="זכאות Formy">
            <table class="w-full min-w-[26rem] text-sm">
              <caption class="p-4 text-start text-lg font-bold text-ink-950">Formy</caption>
              <thead>
                <tr class="border-y border-ink-200 bg-surface-sunken/60">
                  <th scope="col" class="p-4 text-start font-semibold text-ink-800">מסלול</th>
                  <th scope="col" class="p-4 text-start font-semibold text-ink-800">מורנינג</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-ink-100">
                <tr v-for="row in formyPlanRows" :key="row.tier">
                  <th scope="row" class="p-4 text-start font-semibold text-ink-950">{{ row.name }}</th>
                  <td class="p-4 text-ink-700">{{ row.available }}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <div class="overflow-x-auto rounded-lg border border-ink-200 bg-white" tabindex="0" role="region" aria-label="מכסות מורנינג">
            <table class="w-full min-w-[34rem] text-sm">
              <caption class="p-4 text-start text-lg font-bold text-ink-950">מורנינג</caption>
              <thead>
                <tr class="border-y border-ink-200 bg-surface-sunken/60">
                  <th scope="col" class="p-4 text-start font-semibold text-ink-800">מסלול</th>
                  <th scope="col" class="p-4 text-start font-semibold text-ink-800">מסמכים</th>
                  <th scope="col" class="p-4 text-start font-semibold text-ink-800">מחיר</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-ink-100">
                <tr v-for="row in morningPlanRows" :key="row.tier">
                  <th scope="row" class="p-4 text-start font-semibold text-ink-950"><bdi dir="ltr">{{ row.tier }}</bdi></th>
                  <td class="p-4 leading-6 text-ink-700">{{ row.documents }}; {{ row.businesses }}; {{ row.extras }}</td>
                  <td class="p-4 leading-6 text-ink-700">{{ row.price }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
        <p class="mt-4 text-sm leading-7 text-ink-600">
          מקור: <a :href="morningPricingUrl" target="_blank" rel="noopener noreferrer" class="font-semibold text-brand-700 underline underline-offset-4">מחירון מורנינג<span class="sr-only"> (נפתח בלשונית חדשה)</span></a>, נקרא ב-{{ priceListReadLabel }}.
        </p>
      </div>
    </section>

    <section id="allocation" class="scroll-mt-24 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="morning-allocation-heading">
      <div class="mx-auto grid max-w-7xl gap-8 lg:grid-cols-12">
        <div class="lg:col-span-5">
          <h2 id="morning-allocation-heading" class="text-3xl font-bold text-ink-950">מספרי הקצאה מגיעים דרך מורנינג</h2>
          <p class="mt-4 leading-8 text-ink-700">
            {{ allocationRule }}
          </p>
          <p class="mt-4 leading-8 text-ink-700">
            Formy לא מבקשת מספרי הקצאה מרשות המסים. כשהחשבון במורנינג מחובר לשירותים הדיגיטליים של רשות המסים, מורנינג מבקשת ומחזירה את המספר, ו-Formy מציגה אותו בהיסטוריית ההפקות כשקיים.
          </p>
          <p class="mt-4 leading-8 text-ink-700">
            לפי דף העזרה של מורנינג, החיבור לרשות המסים זמין במסלול Basic ומעלה שלה, ומספר הקצאה ניתן רק כשמספר הח.פ. של הלקוח מופיע בחשבונית. בהגדרות האינטגרציה בטופס, תחת ״השלמת פרטי לקוח (אופציונלי)״, ממפים לשדה ״ח.פ. / ע.מ.״ את השאלה שבה הלקוח כותב את המספר, ו-Formy שולחת אותו למורנינג עם פרטי הלקוח. בכרטיס לקוח שכבר קיים במורנינג, Formy לא דורסת ח.פ. שכבר רשום בו.
          </p>
          <p class="mt-4 leading-8 text-ink-700">
            פירוט המס, הסייגים והקישור למהלך הצעת מחיר עד חשבונית נמצאים במדריך <NuxtLink :to="quoteToInvoicePath" class="font-semibold text-brand-700 underline underline-offset-4">מהצעת מחיר לחשבונית</NuxtLink>.
          </p>
          <div class="mt-4 text-sm leading-7 text-ink-600">
            <p>מקורות, שנקראו ב-{{ taxRulesReadLabel }}:</p>
            <ul class="mt-1 list-disc space-y-1 ps-5">
              <li v-for="allocationSource in allocationSources" :key="allocationSource.href">
                <a :href="allocationSource.href" target="_blank" rel="noopener noreferrer" class="font-semibold text-brand-700 underline underline-offset-4">{{ allocationSource.label }}<span class="sr-only"> (נפתח בלשונית חדשה)</span></a>, {{ allocationSource.edition }}.
              </li>
            </ul>
          </div>
        </div>
        <ol class="grid gap-4 lg:col-span-7">
          <li v-for="(step, index) in allocationSteps" :key="step" class="grid gap-2 rounded-lg border border-ink-100 bg-white p-5 shadow-sm sm:grid-cols-[2.5rem_1fr]">
            <span class="flex h-10 w-10 items-center justify-center rounded-full bg-brand-50 font-bold text-brand-700 ring-1 ring-brand-100" aria-hidden="true">{{ index + 1 }}</span>
            <p class="leading-7 text-ink-700">{{ step }}</p>
          </li>
        </ol>
      </div>
    </section>

    <section id="limits" class="scroll-mt-24 bg-surface-sunken/50 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="morning-limits-heading">
      <div class="mx-auto max-w-7xl">
        <h2 id="morning-limits-heading" class="text-3xl font-bold text-ink-950">מה Formy לא עושה כאן</h2>
        <ul class="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <li v-for="item in notSupported" :key="item" class="rounded-lg border border-ink-100 bg-white p-5 leading-7 text-ink-700 shadow-sm">
            {{ item }}
          </li>
        </ul>
      </div>
    </section>

    <section id="faq" class="scroll-mt-24 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="morning-faq-heading">
      <div class="mx-auto max-w-3xl">
        <h2 id="morning-faq-heading" class="text-3xl font-bold text-ink-950">שאלות נפוצות על חיבור Formy למורנינג</h2>
        <div class="mt-8 divide-y divide-ink-200">
          <div v-for="item in faqItems" :key="item.question" class="py-5">
            <h3 class="text-lg font-bold text-ink-950">{{ item.question }}</h3>
            <p v-if="item.link" class="mt-2 leading-8 text-ink-700">
              {{ item.answerBeforeLink }}<NuxtLink :to="item.link.to" class="font-semibold text-brand-700 underline underline-offset-4">{{ item.link.label }}</NuxtLink>{{ item.answerAfterLink }}
            </p>
            <p v-else class="mt-2 leading-8 text-ink-700">{{ item.answer }}</p>
          </div>
        </div>
      </div>
    </section>

    <section id="about-page" class="scroll-mt-24 border-t border-ink-100 bg-white px-5 py-12 sm:px-6 lg:px-10" aria-labelledby="morning-about-heading">
      <div class="mx-auto max-w-4xl rounded-lg border border-ink-100 bg-surface-muted p-6">
        <h2 id="morning-about-heading" class="text-lg font-bold text-ink-950">מי כתב את העמוד ואיך הוא נבדק</h2>
        <p class="mt-3 text-sm leading-7 text-ink-700">
          נכתב על ידי
          <NuxtLink
            v-if="authorPath"
            :to="authorPath"
            rel="author"
            class="font-semibold text-brand-700 underline"
          >{{ author.name }}</NuxtLink>
          <span v-else class="font-semibold">{{ author.name }}</span>,
          {{ author.role }}. הטקסט נבדק מול המוצר עצמו: מסכי החיבור למורנינג ב-Formy והגדרות המסלולים. פרטי המסלולים והמכסות של מורנינג נלקחו ממחירון מורנינג, כפי שנקרא ב-{{ priceListReadLabel }}. הכללים על מספרי הקצאה נבדקו מול חוק מע״מ ומול דף העזרה של מורנינג, כפי שנקראו ב-{{ taxRulesReadLabel }}.
          מה זה חשבון עסקה, קודי סוגי המסמכים ותוקף קישור האישור נבדקו מול <a :href="morningDocumentTypesHelpUrl" target="_blank" rel="noopener noreferrer" class="font-semibold text-brand-700 underline">פירוט סוגי המסמכים במרכז העזרה של מורנינג<span class="sr-only"> (נפתח בלשונית חדשה)</span></a> ומול <a :href="morningApiDocsUrl" target="_blank" rel="noopener noreferrer" class="font-semibold text-brand-700 underline">התיעוד של מורנינג למפתחים<span class="sr-only"> (נפתח בלשונית חדשה)</span></a>, כפי שנקראו ב-{{ productDocsReadLabel }}.
        </p>
        <ContentProvenanceNote byline :last-verified="verifiedAt" class="mt-3 text-ink-700" />
        <p class="mt-3 text-sm leading-7 text-ink-700">
          מצאתם משהו שכבר לא נכון? כתבו ל-<a href="mailto:support@formy.co.il" class="font-semibold text-brand-700 underline" dir="ltr">support@formy.co.il</a>.
        </p>
      </div>
    </section>

    <section class="border-t border-ink-100 bg-white px-5 py-12 sm:px-6 lg:px-10" aria-labelledby="morning-related-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="morning-related-heading" class="text-2xl font-bold text-ink-950">קריאה משלימה</h2>
        <ul class="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <li v-for="related in relatedLinks" :key="related.label" class="rounded-lg border border-ink-100 bg-white p-4">
            <NuxtLink :to="related.to" class="inline-flex min-h-11 items-center font-semibold text-brand-700 underline underline-offset-4">
              {{ related.label }}
            </NuxtLink>
            <p class="mt-2 text-sm leading-6 text-ink-700">{{ related.detail }}</p>
          </li>
        </ul>
      </div>
    </section>

    <section class="bg-ink-950 px-5 py-14 text-white sm:px-6 lg:px-10" aria-labelledby="morning-final-heading">
      <div class="mx-auto flex max-w-5xl flex-col items-start gap-6">
        <h2 id="morning-final-heading" class="text-3xl font-bold text-white">טופס אחד, תגובה אחת, מסמך אחד במורנינג</h2>
        <p class="max-w-3xl leading-8 text-white/85">
          התחילו בטופס קיים או בתבנית, חברו את מורנינג באישור מייל, הריצו תצוגה מקדימה, ורק אז הפעילו הפקת מסמכים אמיתיים.
        </p>
        <div class="flex flex-wrap gap-3">
          <NuxtLink :to="finalCta.to" data-testid="morning-start-final" class="inline-flex min-h-12 items-center justify-center rounded-lg bg-white px-6 py-3 font-bold text-ink-950 hover:bg-brand-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-ink-950">
            {{ finalCta.label }}
          </NuxtLink>
          <NuxtLink :to="{ name: 'pricing', state: { ref: 'features_morning_integration_final' } }" class="inline-flex min-h-12 items-center justify-center rounded-lg border border-white/50 px-6 py-3 font-bold text-white hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-ink-950">
            מחירים ומה כלול בכל מסלול
          </NuxtLink>
        </div>
      </div>
    </section>
  </div>
</template>

<script setup>
import {
  ALLOCATION_RULE,
  ALLOCATION_SOURCES,
  ALLOCATION_STEPS,
  CONNECT_STEPS,
  DOCUMENT_TYPES,
  FAQ_ITEMS,
  FORMY_MORNING_PLAN_LABEL,
  FORMY_PLAN_ROWS,
  MORNING_INTEGRATION_PATH,
  MORNING_INTEGRATION_PUBLISHED_AT,
  MORNING_INTEGRATION_VERIFIED_AT,
  MORNING_INTEGRATION_VERIFIED_LABEL,
  MORNING_INTEGRATION_UPDATED_AT,
  MORNING_INTEGRATION_UPDATED_LABEL,
  MORNING_PRICE_LIST_READ_LABEL,
  MORNING_PRODUCT_DOCS_READ_LABEL,
  MORNING_TAX_RULES_READ_LABEL,
  MORNING_PLAN_ROWS,
  MORNING_API_DOCS_URL,
  MORNING_DOCUMENT_TYPES_HELP_URL,
  MORNING_PRICING_URL,
  NOT_SUPPORTED,
  PAGE,
  PLAN_NOTES,
  PREVIEW_POINTS,
  QUICK_FACTS,
  QUOTE_TO_INVOICE_PATH,
  RELATED_LINKS,
  SECTION_NAV,
  SETTINGS_GROUPS,
  SETTINGS_SCREENSHOT,
  ISSUANCE_STATES,
  VALUE_POINTS,
  VAT_OPTIONS,
  FORM_TARGETS,
} from '~/data/seo/morning-integration.js'
import { TOMER_GAL, authorPersonJsonLd } from '~/data/authors.js'
import { INDEXABLE_STATIC_MARKETING_PATHS } from '~/lib/seo/indexability-contract.js'
import ContentProvenanceNote from '~/components/global/ContentProvenanceNote.vue'
import CaptureSources from '~/components/pages/CaptureSources.vue'

const runtimeConfig = useRuntimeConfig()
const { isAuthenticated, isLocalActorMode } = useCurrentActor()
const shouldGoDashboard = useMarketingCtaAuth({ isAuthenticated, isLocalActorMode })
const appName = computed(() => runtimeConfig.public.appName || 'Formy')
const seoOrigin = computed(() => String(runtimeConfig.public.appUrl || '').replace(/\/$/, ''))
const canonicalUrl = computed(() => (seoOrigin.value ? `${seoOrigin.value}${MORNING_INTEGRATION_PATH}` : MORNING_INTEGRATION_PATH))
const publicAssetUrl = usePublicAssetUrl()
// The URL the page's figure loads (the asset CDN in production), made absolute,
// so an ImageObject names the image the reader sees (docs/seo/images/README.md).
const absoluteAsset = (assetPath) => {
  const url = publicAssetUrl(assetPath)
  return /^https?:\/\//.test(url) ? url : (seoOrigin.value ? `${seoOrigin.value}${url}` : url)
}

const author = TOMER_GAL
const authorPath = INDEXABLE_STATIC_MARKETING_PATHS.includes(author.path) ? author.path : null
const page = PAGE
const verifiedAt = MORNING_INTEGRATION_VERIFIED_AT
const verifiedLabel = MORNING_INTEGRATION_VERIFIED_LABEL
const updatedAt = MORNING_INTEGRATION_UPDATED_AT
const updatedLabel = MORNING_INTEGRATION_UPDATED_LABEL
const priceListReadLabel = MORNING_PRICE_LIST_READ_LABEL
const taxRulesReadLabel = MORNING_TAX_RULES_READ_LABEL
const productDocsReadLabel = MORNING_PRODUCT_DOCS_READ_LABEL
const morningDocumentTypesHelpUrl = MORNING_DOCUMENT_TYPES_HELP_URL
const morningApiDocsUrl = MORNING_API_DOCS_URL
const quickFacts = QUICK_FACTS
const sectionNav = SECTION_NAV
const valuePoints = VALUE_POINTS
const documentTypes = DOCUMENT_TYPES
const connectSteps = CONNECT_STEPS
const settingsGroups = SETTINGS_GROUPS
const settingsShot = SETTINGS_SCREENSHOT
const vatOptions = VAT_OPTIONS
const previewPoints = PREVIEW_POINTS
const issuanceStates = ISSUANCE_STATES
const planNotes = PLAN_NOTES
const formyPlanRows = FORMY_PLAN_ROWS
const morningPlanRows = MORNING_PLAN_ROWS
const morningPricingUrl = MORNING_PRICING_URL
const allocationRule = ALLOCATION_RULE
const allocationSteps = ALLOCATION_STEPS
const allocationSources = ALLOCATION_SOURCES
const notSupported = NOT_SUPPORTED
const faqItems = FAQ_ITEMS.map((item) => {
  const at = item.link ? item.answer.indexOf(item.link.label) : -1
  if (at < 0) return { ...item, link: null }
  return {
    ...item,
    answerBeforeLink: item.answer.slice(0, at),
    answerAfterLink: item.answer.slice(at + item.link.label.length),
  }
})
const relatedLinks = RELATED_LINKS
const quoteToInvoicePath = QUOTE_TO_INVOICE_PATH

const isSelfHosted = computed(() => !!useFeatureFlag('self_hosted', false) && !useFeatureFlag('allow_public_registration', false))
const ctaFor = (ref) => {
  if (shouldGoDashboard.value) {
    return { to: { name: 'forms-create', query: { ref } }, label: 'יצירת טופס וחיבור מורנינג' }
  }
  if (isSelfHosted.value) {
    return { to: { name: 'login', query: { ref } }, label: 'כניסה לחיבור מורנינג' }
  }
  return { to: { name: 'register', query: { ref } }, label: 'פתיחת חשבון ובניית טופס' }
}
const primaryCta = computed(() => ctaFor(FORM_TARGETS.primaryCtaRef))
const finalCta = computed(() => ctaFor(FORM_TARGETS.finalCtaRef))

const seoTitle = computed(() => `${PAGE.title} | ${appName.value}`)
const authorJsonLd = computed(() => (authorPath
  ? authorPersonJsonLd(author, seoOrigin.value, { image: 'avatar' })
  : { '@type': 'Person', name: author.name, alternateName: author.alternateName, jobTitle: author.jobTitle }))

useOpnSeoMeta({
  title: seoTitle,
  description: PAGE.description,
  canonical: canonicalUrl,
  ogLocale: 'he_IL',
  ogImage: '/img/social-preview.jpg',
  breadcrumbs: [
    { name: 'בית', url: '/' },
    { name: 'יכולות', url: '/features' },
    { name: PAGE.breadcrumb, url: MORNING_INTEGRATION_PATH },
  ],
  extraJsonLd: computed(() => [
    {
      '@context': 'https://schema.org',
      '@type': 'WebPage',
      '@id': `${canonicalUrl.value}#webpage`,
      url: canonicalUrl.value,
      name: seoTitle.value,
      headline: PAGE.heading,
      description: PAGE.description,
      inLanguage: 'he-IL',
      datePublished: MORNING_INTEGRATION_PUBLISHED_AT,
      dateModified: MORNING_INTEGRATION_UPDATED_AT,
      author: authorJsonLd.value,
      // The page's one product image: Formy's window for Morning, in #settings.
      primaryImageOfPage: {
        '@type': 'ImageObject',
        url: absoluteAsset(settingsShot.jpg),
        width: settingsShot.width,
        height: settingsShot.height,
        caption: settingsShot.caption,
      },
      about: [
        { '@type': 'Thing', name: 'מורנינג (חשבונית ירוקה)' },
        { '@type': 'Thing', name: 'הפקת חשבוניות מטופס' },
        { '@type': 'Thing', name: 'אינטגרציה למורנינג' },
      ],
      ...(seoOrigin.value
        ? {
            isPartOf: { '@id': `${seoOrigin.value}/#website` },
            publisher: { '@id': `${seoOrigin.value}/#organization` },
          }
        : {}),
    },
    {
      '@context': 'https://schema.org',
      '@type': 'HowTo',
      '@id': `${canonicalUrl.value}#howto`,
      name: 'איך מחברים טופס Formy למורנינג (חשבונית ירוקה)',
      description: `מחברים חשבון מורנינג קיים באישור מייל ממורנינג (ממסלול ${FORMY_MORNING_PLAN_LABEL} ומעלה ב-Formy), ובודקים במסמך לדוגמה שזה העסק הנכון לפני שהטופס מפיק מסמכים.`,
      inLanguage: 'he-IL',
      tool: [
        { '@type': 'HowToTool', name: appName.value },
        { '@type': 'HowToTool', name: 'מורנינג (חשבונית ירוקה)' },
      ],
      step: connectSteps.map((step, index) => ({
        '@type': 'HowToStep',
        position: index + 1,
        name: step.title,
        text: step.detail,
        url: `${canonicalUrl.value}#connect`,
      })),
    },
    {
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      '@id': `${canonicalUrl.value}#faq`,
      inLanguage: 'he-IL',
      mainEntity: FAQ_ITEMS.map((item) => ({
        '@type': 'Question',
        name: item.question,
        acceptedAnswer: { '@type': 'Answer', text: item.answer },
      })),
    },
  ]),
})

definePageMeta({
  middleware: ['root-redirect', 'self-hosted'],
})

defineRouteRules({
  swr: 3600,
})
</script>
