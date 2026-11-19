<template>
  <div dir="rtl" class="min-h-full bg-surface text-ink-800">
    <!-- Hero -->
    <section
      class="relative overflow-hidden border-b border-ink-100 bg-gradient-to-b from-white to-surface-sunken/70 px-5 py-14 sm:px-6 sm:py-20 lg:px-10"
      aria-labelledby="sms-hero-heading"
    >
      <div class="mx-auto grid max-w-7xl items-start gap-10 lg:grid-cols-12 lg:gap-14">
        <div class="lg:col-span-7">
          <nav aria-label="פירורי לחם" class="mb-6 text-sm text-ink-500">
            <ol class="flex flex-wrap items-center gap-2">
              <li><NuxtLink to="/" class="hover:text-brand-700">בית</NuxtLink></li>
              <li aria-hidden="true">/</li>
              <li><NuxtLink :to="{ name: 'features' }" class="hover:text-brand-700">יכולות</NuxtLink></li>
              <li aria-hidden="true">/</li>
              <li aria-current="page" class="font-semibold text-ink-700">התראות SMS לטפסים</li>
            </ol>
          </nav>
          <p class="text-sm font-semibold text-brand-700">
            יכולות Formy · התראות לנייד
          </p>
          <h1
            id="sms-hero-heading"
            class="mt-4 text-3xl font-bold text-ink-950 sm:text-5xl lg:text-6xl lg:leading-tight"
          >
            {{ pageHeading }}
          </h1>
          <p class="mt-6 max-w-2xl text-lg leading-8 text-ink-700 sm:text-xl sm:leading-9">
            {{ answerFirst }}
          </p>
          <p class="mt-4 max-w-2xl text-base leading-7 text-ink-600">
            נכון ל-{{ lastUpdatedLabel }}. ב-Free ובתקופת הניסיון לא נשלחות הודעות SMS, ו-Formy לא שולחת הודעות וואטסאפ.
          </p>
          <div class="mt-8 flex flex-wrap items-center gap-3">
            <NuxtLink
              :to="primaryCta.to"
              data-testid="sms-notifications-start"
              class="inline-flex min-h-12 items-center justify-center gap-2 rounded-lg bg-brand-gradient-strong px-6 py-3 text-base font-bold text-white shadow-glow-brand t-fast hover:brightness-105"
            >
              {{ primaryCta.label }}
              <UIcon name="i-lucide-arrow-left" class="h-4 w-4" aria-hidden="true" />
            </NuxtLink>
            <NuxtLink
              to="/pricing"
              class="inline-flex min-h-12 items-center justify-center rounded-lg border border-ink-200 bg-white px-6 py-3 text-base font-semibold text-ink-800 t-fast hover:border-brand-300 hover:bg-brand-50/70 hover:no-underline"
            >
              מסלולים ומחירים
            </NuxtLink>
          </div>
          <p
            class="mt-8 flex flex-wrap items-center gap-2 text-sm text-ink-500"
            data-testid="sms-notifications-byline"
          >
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
                class="font-semibold text-ink-700 underline decoration-ink-300 underline-offset-4 hover:text-brand-700"
              >{{ author.name }}</NuxtLink>, {{ author.role }}
            </span>
            <span aria-hidden="true">·</span>
            <span>עודכן לאחרונה: <time :datetime="lastUpdatedIso">{{ lastUpdatedLabel }}</time></span>
          </p>
        </div>
        <div class="lg:col-span-5">
          <figure class="overflow-hidden rounded-lg border border-ink-100 bg-white shadow-pop">
            <picture>
              <CaptureSources
                :jpg="heroImage"
                :webp="heroImageWebp"
                sizes="(min-width: 1360px) 501px, (min-width: 1024px) calc(41.67vw - 66px), calc(100vw - 2.5rem)"
              />
              <img
                :src="publicAssetUrl(heroImage)"
                :alt="heroImageAlt"
                :width="heroImageWidth"
                :height="heroImageHeight"
                class="h-auto w-full"
                loading="eager"
                decoding="async"
                fetchpriority="high"
              >
            </picture>
            <figcaption class="border-t border-ink-100 px-5 py-4 text-sm leading-6 text-ink-600">
              חלון ההגדרות של התראת SMS, במצב "משיב הטופס, לפי שדה טלפון", בטופס הדגמה בעברית. נוסח ברירת המחדל הוא "פורמי: התקבלה תגובה חדשה לטופס.", ואפשר להחליף אותו בנוסח משלכם. צולם מהמוצר ב-{{ heroCapturedLabel }}.
            </figcaption>
          </figure>
        </div>
      </div>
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

    <!-- What it does -->
    <section id="overview" class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10" aria-labelledby="sms-overview-heading">
      <div class="mx-auto max-w-7xl">
        <div class="max-w-3xl">
          <p class="text-sm font-semibold text-brand-700">מה זה עושה</p>
          <h2 id="sms-overview-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
            מה התראת SMS שולחת, למי ומתי
          </h2>
          <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
            התראת SMS היא אינטגרציה של הטופס, לצד התראת המייל, Google Sheets ו-Webhook. היא רצה אחרי שמתקבלת תגובה מלאה שעומדת בתנאים שהגדרתם, ושולחת הודעת טקסט תפעולית לנייד. את הנוסח כותבים אתם, ואפשר לשלב בו ערכים מהתגובה. יש לה שני מצבים:
          </p>
        </div>
        <ul class="mt-10 grid gap-6 md:grid-cols-2">
          <li
            v-for="mode in recipientModes"
            :key="mode.title"
            class="rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
          >
            <div :class="['inline-flex h-10 w-10 items-center justify-center rounded-md', mode.accentClass]" aria-hidden="true">
              <UIcon :name="mode.icon" class="h-5 w-5" />
            </div>
            <h3 class="mt-4 text-lg font-bold text-ink-950">{{ mode.title }}</h3>
            <p class="mt-1 text-sm text-ink-500">בהגדרות: "{{ mode.uiLabel }}"</p>
            <p class="mt-3 text-sm leading-6 text-ink-700">{{ mode.description }}</p>
            <p class="mt-3 text-sm leading-6 text-ink-600"><span class="font-semibold text-ink-800">מתאים ל:</span> {{ mode.bestFor }}</p>
          </li>
        </ul>
        <dl class="mt-10 grid gap-x-10 gap-y-6 rounded-lg border border-ink-100 bg-white p-6 shadow-sm sm:p-8 md:grid-cols-2">
          <div v-for="fact in overviewFacts" :key="fact.term">
            <dt class="text-base font-bold text-ink-950">{{ fact.term }}</dt>
            <dd class="mt-1 text-sm leading-6 text-ink-600">{{ fact.detail }}</dd>
          </div>
        </dl>
      </div>
    </section>

    <!-- How to set it up: fixed numbers -->
    <section id="howto" class="border-y border-ink-100 bg-surface-muted px-5 py-16 sm:px-6 sm:py-20 lg:px-10" aria-labelledby="sms-howto-heading">
      <div class="mx-auto max-w-4xl">
        <p class="text-sm font-semibold text-brand-700">איך מגדירים</p>
        <h2 id="sms-howto-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
          איך מגדירים SMS לנייד שלכם על כל תגובה
        </h2>
        <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
          צריך מסלול Lite ומעלה. ההגדרה נעשית בכל טופס בנפרד, וכל שם בגרשיים הוא השם שמופיע במסך.
        </p>
        <ol class="mt-8 space-y-4">
          <li
            v-for="(step, index) in fixedSetupSteps"
            :id="`howto-step-${index + 1}`"
            :key="step.name"
            class="flex gap-4 rounded-lg border border-ink-100 bg-white p-5 shadow-sm"
          >
            <span class="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-50 text-sm font-bold text-brand-700 ring-1 ring-inset ring-brand-200" aria-hidden="true">{{ index + 1 }}</span>
            <div>
              <h3 class="text-base font-bold text-ink-950">{{ step.name }}</h3>
              <p class="mt-1 text-sm leading-6 text-ink-600">{{ step.text }}</p>
            </div>
          </li>
        </ol>
        <div class="mt-10 grid items-start gap-6 md:grid-cols-2">
          <figure class="overflow-hidden rounded-lg border border-ink-100 bg-white shadow-sm">
            <picture>
              <CaptureSources
                :jpg="figures.catalog.jpg"
                :webp="figures.catalog.webp"
                sizes="(min-width: 944px) 436px, (min-width: 768px) calc(50vw - 36px), calc(100vw - 2.5rem)"
              />
              <img
                :src="publicAssetUrl(figures.catalog.jpg)"
                :alt="figures.catalog.alt"
                :width="figures.catalog.width"
                :height="figures.catalog.height"
                class="h-auto w-full"
                loading="lazy"
                decoding="async"
              >
            </picture>
            <figcaption class="border-t border-ink-100 px-4 py-3 text-sm leading-6 text-ink-600">{{ figures.catalog.caption }}</figcaption>
          </figure>
          <figure class="overflow-hidden rounded-lg border border-ink-100 bg-white shadow-sm">
            <picture>
              <CaptureSources
                :jpg="figures.fixed.jpg"
                :webp="figures.fixed.webp"
                sizes="(min-width: 944px) 436px, (min-width: 768px) calc(50vw - 36px), calc(100vw - 2.5rem)"
              />
              <img
                :src="publicAssetUrl(figures.fixed.jpg)"
                :alt="figures.fixed.alt"
                :width="figures.fixed.width"
                :height="figures.fixed.height"
                class="h-auto w-full"
                loading="lazy"
                decoding="async"
              >
            </picture>
            <figcaption class="border-t border-ink-100 px-4 py-3 text-sm leading-6 text-ink-600">{{ figures.fixed.caption }}</figcaption>
          </figure>
        </div>
        <HelpArticleCallout to="/help/turn-on-sms-notifications" />
      </div>
    </section>

    <!-- Respondent mode -->
    <section id="respondent" class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10" aria-labelledby="sms-respondent-heading">
      <div class="mx-auto max-w-4xl">
        <p class="text-sm font-semibold text-brand-700">אישור למי שמילא</p>
        <h2 id="sms-respondent-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
          איך שולחים SMS למי שמילא את הטופס
        </h2>
        <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
          ההודעה יוצאת למספר שהמשיב הזין, ורק אם הוא סימן בתגובה הזו תיבת הסכמה בנוסח המאושר. זה הנוסח, להעתקה מדויקת:
        </p>
        <blockquote class="mt-5 rounded-lg border border-brand-100 bg-brand-50/60 p-5 text-base font-semibold leading-7 text-ink-900">
          {{ consentLabel }}
        </blockquote>
        <div class="mt-8 grid items-start gap-6 md:grid-cols-[minmax(0,1fr)_17rem]">
          <ol class="space-y-4">
            <li
              v-for="(step, index) in respondentSetupSteps"
              :key="step.name"
              class="flex gap-4 rounded-lg border border-ink-100 bg-white p-5 shadow-sm"
            >
              <span class="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-emerald-50 text-sm font-bold text-emerald-700 ring-1 ring-inset ring-emerald-200" aria-hidden="true">{{ index + 1 }}</span>
              <div>
                <h3 class="text-base font-bold text-ink-950">{{ step.name }}</h3>
                <p class="mt-1 text-sm leading-6 text-ink-600">{{ step.text }}</p>
              </div>
            </li>
          </ol>
          <figure class="overflow-hidden rounded-lg border border-ink-100 bg-white shadow-sm md:order-last">
            <picture>
              <CaptureSources
                :jpg="figures.publicConsent.jpg"
                :webp="figures.publicConsent.webp"
                sizes="(min-width: 768px) 272px, calc(100vw - 2.5rem)"
              />
              <img
                :src="publicAssetUrl(figures.publicConsent.jpg)"
                :alt="figures.publicConsent.alt"
                :width="figures.publicConsent.width"
                :height="figures.publicConsent.height"
                class="h-auto w-full"
                loading="lazy"
                decoding="async"
              >
            </picture>
            <figcaption class="border-t border-ink-100 px-4 py-3 text-sm leading-6 text-ink-600">{{ figures.publicConsent.caption }}</figcaption>
          </figure>
        </div>
        <div class="mt-8 rounded-lg border border-amber-200 bg-amber-50/70 p-5">
          <h3 class="text-base font-bold text-ink-950">מה לא יעבוד</h3>
          <p class="mt-2 text-sm leading-6 text-ink-700">
            תיבה מוסתרת, מושבתת או מסומנת מראש, תיבה שמוצגת רק ב-PDF או נוסח אחר לא נחשבים הסכמה. גם קישור עם מילוי מראש לא יכול לסמן את התיבה במקום המשיב. כדי לעדכן גם את הצוות וגם את המשיב, יוצרים באותו טופס שתי התראות SMS: אחת עם מספרים קבועים ואחת למשיב.
          </p>
        </div>
        <div class="mt-6">
          <figure class="overflow-hidden rounded-lg border border-ink-100 bg-white shadow-sm">
            <picture>
              <CaptureSources
                :jpg="figures.notSent.jpg"
                :webp="figures.notSent.webp"
                sizes="(min-width: 944px) 896px, calc(100vw - 2.5rem)"
              />
              <img
                :src="publicAssetUrl(figures.notSent.jpg)"
                :alt="figures.notSent.alt"
                :width="figures.notSent.width"
                :height="figures.notSent.height"
                class="h-auto w-full"
                loading="lazy"
                decoding="async"
              >
            </picture>
            <figcaption class="border-t border-ink-100 px-4 py-3 text-sm leading-6 text-ink-600">{{ figures.notSent.caption }}</figcaption>
          </figure>
        </div>
      </div>
    </section>

    <!-- Plans, credits and limits -->
    <section id="plans" class="border-y border-ink-100 bg-surface-muted px-5 py-16 sm:px-6 sm:py-20 lg:px-10" aria-labelledby="sms-plans-heading">
      <div class="mx-auto max-w-5xl">
        <p class="text-sm font-semibold text-brand-700">מגבלות ומסלולים</p>
        <h2 id="sms-plans-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
          מסלולים, מכסת הודעות ומגבלות
        </h2>
        <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
          אין תשלום נפרד על הודעה: ההודעות נספרות ממכסה חודשית שכלולה במסלול. הודעה לנמען אחד צורכת קרדיט אחד, בלי קשר לאורך שלה, ושלושה נמענים קבועים צורכים עד שלושה קרדיטים בכל תגובה. המכסה משותפת לכל הודעות ה-SMS של סביבת העבודה, כולל SMS בסבב חתימות, ומתחדשת בתחילת כל חודש.
        </p>
        <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
          למה זה משנה: SMS בעברית מקודד ב-UCS-2, ולכן הודעה אחת מכילה עד 70 תווים, והודעה ארוכה יותר נשלחת בחלקים של 67 תווים
          (<a href="https://www.twilio.com/docs/glossary/what-sms-character-limit" target="_blank" rel="noopener" class="underline decoration-ink-300 underline-offset-4 hover:text-brand-700">Twilio, מגבלת התווים ב-SMS</a>).
          ספקי SMS מחייבים בדרך כלל לפי חלק. במכסה של Formy הודעה בעברית של 300 תווים, למשל, היא עדיין קרדיט אחד.
        </p>
        <div class="mt-8 overflow-x-auto rounded-lg border border-ink-100 bg-white shadow-sm">
          <table class="w-full min-w-[32rem] text-start text-sm">
            <caption class="px-5 pt-4 text-start text-sm font-bold text-ink-950">
              התראות SMS לפי מסלול (נכון ל-{{ lastUpdatedLabel }})
            </caption>
            <thead>
              <tr class="border-b border-ink-100 text-ink-600">
                <th scope="col" class="px-5 py-3 text-start font-semibold">מסלול</th>
                <th scope="col" class="px-5 py-3 text-start font-semibold">שליחת SMS</th>
                <th scope="col" class="px-5 py-3 text-start font-semibold">הודעות בחודש</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in planRows" :key="row.key" class="border-b border-ink-100 last:border-b-0">
                <th scope="row" class="px-5 py-3 text-start font-semibold text-ink-900">{{ row.name }}</th>
                <td class="px-5 py-3 text-ink-700">{{ row.smsLabel }}</td>
                <td class="px-5 py-3 text-ink-700">{{ row.creditsLabel }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <div class="mt-8 overflow-x-auto rounded-lg border border-ink-100 bg-white shadow-sm">
          <table class="w-full min-w-[32rem] text-start text-sm">
            <caption class="px-5 pt-4 text-start text-sm font-bold text-ink-950">
              המגבלות של התראת SMS
            </caption>
            <thead>
              <tr class="border-b border-ink-100 text-ink-600">
                <th scope="col" class="px-5 py-3 text-start font-semibold">מה</th>
                <th scope="col" class="px-5 py-3 text-start font-semibold">המגבלה</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in limitRows" :key="row.label" class="border-b border-ink-100 last:border-b-0 align-top">
                <th scope="row" class="px-5 py-3 text-start font-semibold text-ink-900">{{ row.label }}</th>
                <td class="px-5 py-3 leading-6 text-ink-700">{{ row.value }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </section>

    <!-- Signing rounds -->
    <section id="signing" class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10" aria-labelledby="sms-signing-heading">
      <div class="mx-auto max-w-5xl">
        <p class="text-sm font-semibold text-brand-700">סבב חתימות</p>
        <h2 id="sms-signing-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
          SMS בסבב חתימות: בקשה, תזכורת וקוד אימות
        </h2>
        <p class="mt-4 max-w-3xl text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
          גם בקשה לחתום או לאשר מסמך יכולה להגיע ב-SMS, ממסלול Lite ומאותה מכסת הודעות. בשלב חתימה או אישור בסבב, תחת "ערוץ שליחה", בוחרים "SMS (וגם מייל)", ואז כותבים מספר קבוע ב"מספר טלפון" או בוחרים שדה טלפון מהטופס ב"או לפי שדה בטופס". המייל נשלח תמיד, כדי שיישאר עותק שאפשר למצוא, ומי שמקבל עותק בלבד מקבל מייל בלבד. איך בונים את הסבב עצמו מוסבר בעמוד
          <NuxtLink to="/features/send-for-signature" class="font-semibold text-brand-700 underline decoration-brand-200 underline-offset-4 hover:text-brand-800">שליחת מסמך לחתימה מרחוק</NuxtLink>.
        </p>
        <div class="mt-8 grid gap-6 lg:grid-cols-3">
          <figure
            v-for="message in signingMessages"
            :key="message.title"
            class="rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
          >
            <figcaption class="text-base font-bold text-ink-950">{{ message.title }}</figcaption>
            <blockquote class="mt-3 rounded-md bg-surface-sunken/70 p-4 text-sm leading-6 text-ink-800">
              {{ message.sample }}
            </blockquote>
            <p class="mt-3 text-sm leading-6 text-ink-600">{{ message.note }}</p>
          </figure>
        </div>
        <div class="mt-8 rounded-lg border border-amber-200 bg-amber-50/70 p-5 sm:p-6">
          <h3 class="text-base font-bold text-ink-950">SMS בסבב יוצא רק למספר שיש לו הרשאה</h3>
          <p class="mt-2 text-sm leading-6 text-ink-700">
            Formy שולחת SMS רק למספר שיש לו הרשאה רשומה לקבל SMS מסביבת העבודה שלכם. בחירת "SMS (וגם מייל)" בשלב, או שמירת המספר באנשי הקשר, לא רושמות הרשאה. כרגע ההרשאה נרשמת דרך התראת SMS: מספר קבוע שאישרתם בהגדרות, או משיב שסימן את תיבת ההסכמה. אם למספר אין הרשאה, אם נגמרו הקרדיטים או אם המספר אינו נייד, הבקשה, התזכורת או הקוד נשלחים במייל בלבד.
          </p>
        </div>
      </div>
    </section>

    <!-- What it does not do -->
    <section id="limits" class="border-y border-ink-100 bg-surface-muted px-5 py-16 sm:px-6 sm:py-20 lg:px-10" aria-labelledby="sms-limits-heading">
      <div class="mx-auto max-w-5xl">
        <p class="text-sm font-semibold text-brand-700">חשוב לדעת</p>
        <h2 id="sms-limits-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
          מה התראת SMS לא עושה
        </h2>
        <ul class="mt-8 grid gap-5 md:grid-cols-2">
          <li
            v-for="item in notDone"
            :key="item.title"
            class="rounded-lg border border-ink-100 bg-white p-5 shadow-sm"
          >
            <h3 class="text-base font-bold text-ink-950">{{ item.title }}</h3>
            <p class="mt-2 text-sm leading-6 text-ink-600">{{ item.text }}</p>
          </li>
        </ul>
        <p class="mt-6 text-sm leading-6 text-ink-600">
          צריכים תזכורת לפני תור או מועד? Formy שומרת את הבקשה ויכולה להעביר אותה דרך Webhook או Make לכלי תורים שיודע לתזמן. ההסבר המלא בעמוד
          <NuxtLink to="/features/appointment-booking" class="font-semibold text-brand-700 underline decoration-brand-200 underline-offset-4 hover:text-brand-800">טופס קביעת תור אונליין</NuxtLink>.
        </p>
        <div class="mt-8 rounded-lg border border-ink-100 bg-white p-5 shadow-sm sm:p-6">
          <h3 class="text-base font-bold text-ink-950">SMS תפעולי, לא פרסומת: מה אומר חוק התקשורת</h3>
          <p class="mt-2 text-sm leading-6 text-ink-700">
            סעיף 30א לחוק התקשורת (בזק ושידורים) אוסר, למעט חריגים מוגדרים, לשלוח "דבר פרסומת" ב-SMS בלי הסכמה מפורשת מראש של הנמען, בכתב. דבר פרסומת הוא מסר שמופץ באופן מסחרי כדי לעודד רכישה של מוצר או שירות או הוצאת כספים בדרך אחרת, ומאז התיקונים של 2016 ו-2018 גם בקשת תרומה, תעמולה, ומסר לציבור הרחב עם הצעה להתקשר למספר טלפון. התראת SMS ב-Formy נועדה להודעות תפעוליות על תגובה לטופס. הודעה שמוסיפים לה מבצע, הצעה או בקשה כזו עלולה להפוך לדבר פרסומת. זה מידע כללי ולא ייעוץ משפטי, וכשיש ספק כדאי לבדוק עם עורך דין.
          </p>
          <p class="mt-3 text-xs leading-5 text-ink-500">
            מקורות, ספר החוקים באתר הכנסת:
            <template v-for="(source, index) in spamLawSources" :key="source.url">
              <a :href="source.url" target="_blank" rel="noopener" class="underline decoration-ink-300 underline-offset-4 hover:text-brand-700">{{ source.label }}</a><span v-if="index < spamLawSources.length - 1">; </span>
            </template>.
          </p>
        </div>
      </div>
    </section>

    <!-- Examples -->
    <section id="examples" class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10" aria-labelledby="sms-examples-heading">
      <div class="mx-auto max-w-7xl">
        <div class="max-w-3xl">
          <p class="text-sm font-semibold text-brand-700">דוגמאות</p>
          <h2 id="sms-examples-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
            שלוש הגדרות SMS על תבניות קיימות
          </h2>
          <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
            כל תבנית כאן קיימת באתר ויש בה שדה טלפון. בסוגריים מרובעים: שדה שמוסיפים להודעה בכפתור "הוספת שדה".
          </p>
        </div>
        <div class="mt-10 grid gap-6 lg:grid-cols-3">
          <article
            v-for="example in examples"
            :key="example.template"
            class="flex flex-col rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
          >
            <h3 class="text-lg font-bold text-ink-950">{{ example.title }}</h3>
            <p class="mt-2 text-sm leading-6 text-ink-600">{{ example.setup }}</p>
            <p class="mt-4 text-xs font-semibold text-ink-500">תוכן ה-SMS</p>
            <blockquote class="mt-1 rounded-md bg-surface-sunken/70 p-4 text-sm leading-6 text-ink-800">
              {{ example.message }}
            </blockquote>
            <p class="mt-4 text-sm leading-6 text-ink-600">{{ example.note }}</p>
            <NuxtLink
              :to="`/templates/${example.template}`"
              class="mt-auto pt-5 text-sm font-semibold text-brand-700 hover:text-brand-800"
            >
              {{ example.linkLabel }}
            </NuxtLink>
          </article>
        </div>
      </div>
    </section>

    <!-- How other form builders handle SMS -->
    <section id="compare" class="border-t border-ink-100 px-5 py-16 sm:px-6 sm:py-20 lg:px-10" aria-labelledby="sms-compare-heading">
      <div class="mx-auto max-w-5xl">
        <p class="text-sm font-semibold text-brand-700">בכלים אחרים</p>
        <h2 id="sms-compare-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
          SMS על תגובה לטופס: איך זה עובד בבוני טפסים נפוצים
        </h2>
        <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
          לפי מרכזי העזרה של כל כלי, כפי שנקראו ב-{{ competitorsReadLabel }}. התנאים אצלם משתנים, ולכן כדאי לבדוק גם בעמוד שלהם.
        </p>
        <div class="mt-8 overflow-x-auto rounded-lg border border-ink-100 bg-white shadow-sm">
          <table class="w-full min-w-[40rem] text-start text-sm">
            <caption class="sr-only">SMS על תגובה לטופס ב-Formy ובבוני טפסים אחרים</caption>
            <thead>
              <tr class="border-b border-ink-100 text-ink-600">
                <th scope="col" class="px-5 py-3 text-start font-semibold">כלי</th>
                <th scope="col" class="px-5 py-3 text-start font-semibold">SMS על תגובה</th>
                <th scope="col" class="px-5 py-3 text-start font-semibold">מקור</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in comparisonRows" :key="row.tool" class="border-b border-ink-100 last:border-b-0 align-top">
                <th scope="row" class="px-5 py-3 text-start font-semibold text-ink-900">{{ row.tool }}</th>
                <td class="px-5 py-3 leading-6 text-ink-700">{{ row.sms }}</td>
                <td class="px-5 py-3 leading-6 text-ink-600">
                  <a
                    :href="row.source"
                    :target="row.external ? '_blank' : undefined"
                    :rel="row.external ? 'noopener' : undefined"
                    class="underline decoration-ink-300 underline-offset-4 hover:text-brand-700"
                  >{{ row.sourceLabel }}</a>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </section>

    <!-- FAQ -->
    <section id="faq" class="border-t border-ink-100 bg-surface-muted px-5 py-16 sm:px-6 sm:py-20 lg:px-10" aria-labelledby="sms-faq-heading">
      <div class="mx-auto max-w-4xl">
        <p class="text-sm font-semibold text-brand-700">שאלות נפוצות</p>
        <h2 id="sms-faq-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
          שאלות על SMS ב-Formy
        </h2>
        <div class="mt-8 space-y-4">
          <div
            v-for="item in faqItems"
            :key="item.question"
            class="rounded-lg border border-ink-100 bg-white p-5 shadow-sm"
          >
            <h3 class="text-base font-bold text-ink-950">{{ item.question }}</h3>
            <p class="mt-2 text-sm leading-7 text-ink-700">{{ item.answer }}</p>
          </div>
        </div>
      </div>
    </section>

    <!-- Related -->
    <section id="related" class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10" aria-labelledby="sms-related-heading">
      <div class="mx-auto max-w-7xl">
        <h2 id="sms-related-heading" class="text-2xl font-bold text-ink-950 sm:text-3xl">
          עוד ערוצים ותהליכים שמתחברים לטופס
        </h2>
        <ul class="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          <li v-for="link in relatedLinks" :key="link.label">
            <NuxtLink
              :to="link.to"
              class="block h-full rounded-lg border border-ink-100 bg-white p-5 shadow-sm t-fast hover:border-brand-300 hover:no-underline"
            >
              <h3 class="text-base font-bold text-brand-700">{{ link.label }}</h3>
              <p class="mt-2 text-sm leading-6 text-ink-600">{{ link.description }}</p>
            </NuxtLink>
          </li>
        </ul>
        <p class="mt-10 max-w-3xl text-sm leading-6 text-ink-500">
          את הדף כתב תומר גל, שותף מייסד ו-CTO ב-Formy, בסיוע כלי בינה מלאכותית. ההגדרות, המגבלות והמסלולים שבו נבדקו מול הקוד של Formy ומול השירות החי ב-{{ lastUpdatedLabel }}, גם הם בסיוע AI. איך אנחנו כותבים ומאשרים תוכן:
          <NuxtLink to="/editorial-policy" class="font-semibold text-ink-700 underline decoration-ink-300 underline-offset-4 hover:text-brand-700">מדיניות התוכן</NuxtLink>.
        </p>
        <OwnerReviewNote class="mt-2 max-w-3xl text-sm leading-6 text-ink-500" />
      </div>
    </section>

    <!-- Final CTA -->
    <section class="bg-ink-950 px-5 py-16 sm:px-6 sm:py-20 lg:px-10" aria-labelledby="sms-cta-heading">
      <div class="mx-auto max-w-4xl text-center">
        <h2 id="sms-cta-heading" class="text-3xl font-bold text-white sm:text-4xl">
          לקבל הודעה לנייד בפעם הבאה שמישהו ממלא את הטופס
        </h2>
        <p class="mx-auto mt-4 max-w-2xl text-base leading-7 text-ink-200 sm:text-lg">
          בונים את הטופס, ובמסלול Lite ומעלה מוסיפים לו התראת SMS בלשונית האינטגרציות.
        </p>
        <div class="mt-8 flex flex-wrap items-center justify-center gap-3">
          <NuxtLink
            :to="primaryCtaFinal.to"
            class="inline-flex min-h-12 items-center justify-center gap-2 rounded-lg bg-brand-gradient-strong px-6 py-3 text-base font-bold text-white shadow-glow-brand t-fast hover:brightness-105"
          >
            {{ primaryCtaFinal.label }}
            <UIcon name="i-lucide-arrow-left" class="h-4 w-4" aria-hidden="true" />
          </NuxtLink>
          <NuxtLink
            to="/pricing"
            class="inline-flex min-h-12 items-center justify-center rounded-lg border border-white/25 px-6 py-3 text-base font-bold text-white t-fast hover:border-white/50 hover:bg-white/10 hover:no-underline"
          >
            מסלולים ומחירים
          </NuxtLink>
        </div>
      </div>
    </section>
  </div>
</template>

<script setup>
import HelpArticleCallout from '~/components/pages/help/HelpArticleCallout.vue'
import CaptureSources from '~/components/pages/CaptureSources.vue'
import { TOMER_GAL, authorPersonJsonLd } from '~/data/authors.js'

definePageMeta({
  middleware: ['root-redirect', 'self-hosted'],
})

defineRouteRules({
  swr: 3600,
})

// Every fact on this page was checked against production (/content/feature-flags
// version 7bb635a5 on 2026-10-16, re-checked on 22b720cf on lastUpdatedIso), the code paths named in
// docs/seo/briefs/features/sms-notifications.md (the claims ledger), and
// docs/competitive/positioning-and-claims.md §3. Plan credits come from the
// live plan matrix; the constants below come from the code that enforces them.
// publishedIso is the day the page went live.
const publishedIso = '2026-10-17'
const lastUpdatedIso = '2026-10-17'
const lastUpdatedLabel = '17 באוקטובר 2026'
// The hero was captured a day before the other figures.
const heroCapturedLabel = '16 באוקטובר 2026'
// When the competitors' help pages in the comparison table were read.
const competitorsReadLabel = '16 באוקטובר 2026'
// MICROPAY_SMS_FROM in the production repository variables, shown to owners by
// components/open/integrations/SmsIntegration.vue.
const smsSender = '0533531067'
// MessageDispatcher::withinAbuseCap: messaging.abuse.max_messages_per_workspace_per_hour.
const hourlyCap = 100
// config/signing.php reminders (no production override).
const reminderAfterHours = 72
const reminderMax = 3
// SmsIntegrationSettings::MAX_RECIPIENTS and MAX_MESSAGE_LENGTH (mirrored in
// lib/integrations/sms.js, which this page does not import: it pulls in
// libphonenumber). test/unit/sms-notifications-page.test.ts keeps them equal.
const SMS_MAX_RECIPIENTS = 10
const SMS_MAX_MESSAGE_LENGTH = 1000
// The approved respondent consent label (api/resources/data/forms/sms-consent-labels.json).
const consentLabel = 'אני מסכים/ה לקבל הודעת SMS תפעולית בקשר לתגובה שלי לטופס הזה.'

// A real capture of the SMS settings dialog (respondent mode) on a Hebrew demo
// form, taken from a local run of the product on 2026-10-16 with production's
// SMS switches. The visible hero and the WebPage primaryImageOfPage.
const heroImage = '/img/product/sms-settings-respondent-he-900.jpg'
const heroImageWebp = '/img/product/sms-settings-respondent-he-900.webp'
const heroImageWidth = 900
const heroImageHeight = 1120
const heroImageAlt = 'חלון ההגדרות של התראת SMS ב-Formy: הנמענים הם "משיב הטופס, לפי שדה טלפון", שדה הטלפון הוא "טלפון", תיבת ההסכמה מכילה את הנוסח המאושר, ותוכן ה-SMS הוא "פורמי: התקבלה תגובה חדשה לטופס." עם כפתור "הוספת שדה"'
// Real captures from a local run of this branch on 2026-10-17, with production's
// SMS switches, a fake Micropay token and a Hebrew demo form. Nothing was sent:
// the only response submitted had the consent box unticked, so the integration
// stopped before any provider call. Below-the-fold, so lazy.
const capturedLabel = '17 באוקטובר 2026'
const figures = {
  catalog: {
    jpg: '/img/product/sms-catalog-card-he-900.jpg',
    webp: '/img/product/sms-catalog-card-he-900.webp',
    width: 900,
    height: 476,
    alt: 'חלון "הוספת אינטגרציה" ב-Formy אחרי חיפוש "SMS": הכרטיס "התראת SMS" בקבוצה "התראות"',
    caption: `שלב 2: הכרטיס "התראת SMS" בחלון "הוספת אינטגרציה". צולם מהמוצר ב-${capturedLabel}.`,
  },
  fixed: {
    jpg: '/img/product/sms-settings-fixed-he-900.jpg',
    webp: '/img/product/sms-settings-fixed-he-900.webp',
    width: 900,
    height: 1120,
    alt: 'חלון ההגדרות של התראת SMS במצב "מספרים קבועים של בעל הטופס או הצוות": השדה "מספרי טלפון ניידים" לעד 10 מספרים, מונה הקרדיטים, תיבת האישור שהנמענים הסכימו, ותוכן ה-SMS עם כפתור "הוספת שדה"',
    caption: `שלבים 3 עד 6: מספרים קבועים, אישור ההסכמה ותוכן ההודעה. המספר בשדה הוא דוגמה שמופיעה במוצר. צולם ב-${capturedLabel}.`,
  },
  publicConsent: {
    jpg: '/img/product/sms-consent-public-mobile-he-585.jpg',
    webp: '/img/product/sms-consent-public-mobile-he-585.webp',
    width: 585,
    height: 685,
    alt: 'טופס הדגמה בעברית בנייד: השדות "שם מלא", "טלפון" ו"סוג הטיפול הנדרש", ותיבת הסימון "אני מסכים/ה לקבל הודעת SMS תפעולית בקשר לתגובה שלי לטופס הזה." כשהיא לא מסומנת',
    caption: `כך המשיב רואה את תיבת ההסכמה בנייד, לא מסומנת מראש. צולם ב-${capturedLabel}.`,
  },
  notSent: {
    jpg: '/img/product/sms-events-not-sent-he-900.jpg',
    webp: '/img/product/sms-events-not-sent-he-900.webp',
    width: 900,
    height: 325,
    alt: 'רשימת "אירועים קודמים" של התראת SMS: אירוע "לא נשלח" עם הסיבה "אין הסכמה תקפה ל-SMS עבור הנמען או התגובה הזו. לא נשלחה הודעה."',
    caption: `תגובת הדגמה שנשלחה בלי לסמן את תיבת ההסכמה: ההתראה לא שלחה SMS, וב"אירועים קודמים" רשומה הסיבה. צולם ב-${capturedLabel}.`,
  },
}
const author = TOMER_GAL
const pageHeading = 'התראות SMS לטפסים: הודעה לנייד על כל תגובה חדשה'

const runtimeConfig = useRuntimeConfig()
const { isAuthenticated, isLocalActorMode } = useCurrentActor()
const publicAssetUrl = usePublicAssetUrl()

const appName = computed(() => runtimeConfig.public.appName || 'Formy')
const seoOrigin = computed(() => String(runtimeConfig.public.appUrl || '').replace(/\/$/, ''))
// The URL the page's <img> loads (the asset CDN in production), made absolute,
// so an ImageObject names the image the reader sees (docs/seo/images/README.md).
const absoluteAsset = (assetPath) => {
  const url = publicAssetUrl(assetPath)
  return /^https?:\/\//.test(url) ? url : (seoOrigin.value ? `${seoOrigin.value}${url}` : url)
}
const canonicalUrl = computed(() => (seoOrigin.value ? `${seoOrigin.value}/features/sms-notifications` : '/features/sms-notifications'))
const ogImage = computed(() => (seoOrigin.value ? `${seoOrigin.value}/img/social-preview.jpg` : '/img/social-preview.jpg'))

const isSelfHosted = computed(
  () => !!useFeatureFlag('self_hosted', false) && !useFeatureFlag('allow_public_registration', false)
)
const shouldGoDashboard = useMarketingCtaAuth({ isAuthenticated, isLocalActorMode })

const primaryCta = computed(() => {
  if (shouldGoDashboard.value) {
    return { to: { name: 'forms-create', query: { ref: 'features_sms_notifications' } }, label: 'יצירת טופס' }
  }
  if (isSelfHosted.value) {
    return { to: { name: 'login', query: { ref: 'features_sms_notifications' } }, label: 'כניסה ליצירת טופס' }
  }
  return { to: { name: 'register', query: { ref: 'features_sms_notifications' } }, label: 'פתיחת חשבון ב-Formy' }
})

const primaryCtaFinal = computed(() => {
  const base = primaryCta.value
  return { to: { ...base.to, query: { ...(base.to.query || {}), ref: 'features_sms_notifications_final' } }, label: base.label }
})

// Plans: phone_delivery and messaging_credits_per_month from the live plan
// matrix (FALLBACK_PLAN_MATRIX when the flags cannot be read).
const { matrix, tiers, lite, basic, pro } = usePlanMatrix()

const PLAN_LABELS = {
  free: 'Free (חינמי)',
  lite: 'Lite (לייט)',
  basic: 'Basic (בייסיק)',
  pro: 'Pro (פרו)',
  enterprise: 'ללא הגבלה',
}

const creditsText = (credits) => (credits === null ? 'ללא תקרה חודשית' : String(credits))

const planRows = computed(() => {
  const rows = tiers.value.map((tier) => {
    const sms = tier.features?.phone_delivery === true && tier.messagingCredits !== 0
    return {
      key: tier.key,
      name: PLAN_LABELS[tier.key] || tier.name,
      smsLabel: sms ? 'כן' : 'לא',
      creditsLabel: sms ? creditsText(tier.messagingCredits) : '0',
    }
  })
  const trial = matrix.value?.plan_trial
  if (trial?.days && Array.isArray(trial.withheld) && trial.withheld.includes('phone_delivery')) {
    rows.push({
      key: 'trial',
      name: `תקופת ניסיון (${trial.days} יום של ${PLAN_LABELS[trial.tier] || trial.tier})`,
      smsLabel: 'לא',
      creditsLabel: '0',
    })
  }
  return rows
})

const creditsSummary = computed(() => {
  const ladder = `${creditsText(lite.value.messagingCredits)} ב-Lite, ‏${creditsText(basic.value.messagingCredits)} ב-Basic ו-${creditsText(pro.value.messagingCredits)} ב-Pro`
  return `${ladder}, ובמסלול ללא הגבלה אין תקרה חודשית`
})

const answerFirst = computed(() => `ב-Formy אפשר לקבל הודעת SMS תפעולית בכל פעם שמגיעה תגובה מלאה לטופס: לעד ${SMS_MAX_RECIPIENTS} מספרי נייד שלכם ושל הצוות, או למי שמילא את הטופס, אם סימן שהוא מסכים לקבל SMS. ההתראה זמינה ממסלול Lite ומעלה, מתוך מכסת הודעות חודשית: ${creditsSummary.value}.`)

const sectionNav = [
  { id: 'overview', label: 'מה זה עושה' },
  { id: 'howto', label: 'הגדרה לנייד שלכם' },
  { id: 'respondent', label: 'SMS למשיב' },
  { id: 'plans', label: 'מסלולים ומגבלות' },
  { id: 'signing', label: 'סבב חתימות' },
  { id: 'limits', label: 'מה זה לא עושה' },
  { id: 'examples', label: 'דוגמאות' },
  { id: 'compare', label: 'בכלים אחרים' },
  { id: 'faq', label: 'שאלות נפוצות' },
]

const recipientModes = [
  {
    icon: 'i-lucide-smartphone',
    accentClass: 'bg-brand-50 text-brand-700 ring-1 ring-brand-100',
    title: 'התראה לכם ולצוות',
    uiLabel: 'מספרים קבועים של בעל הטופס או הצוות',
    description: `עד ${SMS_MAX_RECIPIENTS} מספרי נייד בהתראה אחת. בכל שמירה של ההגדרות מאשרים שבעלי המספרים הסכימו לקבל הודעות SMS תפעוליות על התגובות לטופס. מספר שמופיע פעמיים מקבל הודעה אחת.`,
    bestFor: 'ליד חדש, הזמנה, קריאת שירות או הרשמה שצריך לטפל בהן מהר, גם כשלא יושבים מול המייל.',
  },
  {
    icon: 'i-lucide-message-square-text',
    accentClass: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-100',
    title: 'אישור למי שמילא',
    uiLabel: 'משיב הטופס, לפי שדה טלפון',
    description: 'ההודעה נשלחת למספר שהמשיב הזין, ורק אם סימן בתגובה הזו את תיבת ההסכמה בנוסח המאושר. אם לא סימן, לא נשלחת הודעה, גם אם אותו מספר הסכים בעבר.',
    bestFor: 'אישור שהבקשה התקבלה, מספר פנייה, או מה קורה עכשיו ומי יחזור אליו.',
  },
]

const overviewFacts = [
  {
    term: 'מי השולח',
    detail: `כל ההודעות יוצאות מהמספר המשותף של Formy, ${smsSender}. אי אפשר להגדיר שם שולח או לחבר ספק SMS משלכם.`,
  },
  {
    term: 'מה אפשר לשלב בהודעה',
    detail: 'ערכים מהשדות הזנת טקסט, מספר, אימייל, טלפון, תאריך ושעה, בחירה, בחירה מרובה, תיבת סימון, כתובת אינטרנט, דירוג, סולם ומחוון. קבצים, חתימות, שדות מוסתרים ושדות סודיים לא משולבים בהודעה.',
  },
  {
    term: 'מתי ההתראה רצה',
    detail: 'על כל תגובה מלאה, או רק כשמתקיימים התנאים שהגדרתם ב"הגדרת לוגיקה". טיוטות ותגובות חלקיות לא מפעילות אותה.',
  },
  {
    term: 'מה קורה עם המייל',
    detail: 'התראות המייל נשארות נפרדות. אם ה-SMS לא נשלח, Formy לא שולחת מייל במקומו, ולכן כדאי להשאיר גם התראת מייל.',
  },
  {
    term: 'איך יודעים מה נשלח',
    detail: 'ב"אירועים קודמים" של האינטגרציה מופיע לכל תגובה "התקבל אצל הספק", "לא נשלח", "נכשל" או "תוצאה לא ידועה", עם פירוט לכל נמען ומספר מוסתר חלקית. "התקבל אצל הספק" אומר שספק ה-SMS קיבל את ההודעה לשליחה, לא שהיא הגיעה למכשיר.',
  },
  {
    term: 'כמה פעמים נשלח לכל תגובה',
    detail: 'פעם אחת לכל נמען. Formy רושמת כל שליחה לפני שהיא פונה לספק, ולכן אותה תגובה לא נשלחת פעמיים לאותו נמען, גם אם הריצה נקטעה. נמען שלא קיבל הודעה בגלל ריצה שנקטעה לא יקבל אותה אחר כך.',
  },
]

const fixedSetupSteps = [
  {
    name: 'פותחים את לשונית "אינטגרציות"',
    text: 'בטופס שרוצים לקבל עליו התראות עוברים ללשונית "אינטגרציות" ולוחצים "הוספת אינטגרציה".',
  },
  {
    name: 'בוחרים "התראת SMS"',
    text: 'הכרטיס נמצא בקבוצת "התראות". במסלול Free הוא מסומן "Lite ומעלה" ולא נשמר.',
  },
  {
    name: 'בוחרים נמענים',
    text: 'ב"נמענים" בוחרים "מספרים קבועים של בעל הטופס או הצוות".',
  },
  {
    name: 'מזינים את המספרים',
    text: `ב"מספרי טלפון ניידים" מזינים עד ${SMS_MAX_RECIPIENTS} מספרים, כל אחד בשורה נפרדת או מופרדים בפסיקים. מספר קווי לא יתקבל, ומתחת לשדה מופיע כמה קרדיטים תצרוך כל תגובה.`,
  },
  {
    name: 'מאשרים את הסכמת הנמענים',
    text: 'מסמנים "אני מאשר/ת שכל הנמענים שברשימה למעלה הסכימו לקבל הודעות SMS תפעוליות על תגובות לטופס הזה." את האישור מסמנים מחדש בכל שמירה, וגם אחרי שינוי ברשימה.',
  },
  {
    name: 'כותבים את ההודעה',
    text: `ב"תוכן ה-SMS" כותבים טקסט רגיל, עד ${SMS_MAX_MESSAGE_LENGTH.toLocaleString('en-US')} תווים אחרי שילוב הערכים. "הוספת שדה" מכניס ערך מהתגובה, למשל השם או סוג הפנייה.`,
  },
  {
    name: 'מגבילים לתנאים, אם צריך',
    text: 'ב"הגדרת לוגיקה" אפשר לקבוע שההתראה תרוץ רק כשתשובה מסוימת נבחרה, למשל רק בפנייה דחופה. בלי תנאים היא רצה על כל תגובה.',
  },
  {
    name: 'שומרים ובודקים',
    text: 'לוחצים "שמירה", שולחים תגובת בדיקה מהטופס ובודקים ב"אירועים קודמים" של האינטגרציה שמופיע "התקבל אצל הספק".',
  },
]

const respondentSetupSteps = [
  {
    name: 'מוסיפים שדה "טלפון"',
    text: 'בעורך הטופס מוסיפים שדה טלפון, שבו המשיב יזין את המספר שלו.',
  },
  {
    name: 'מוסיפים "תיבת סימון" עם הנוסח המאושר',
    text: 'מוסיפים תיבת סימון גלויה ופעילה, לא מסומנת מראש, ומדביקים בה את הנוסח שלמעלה. הבדל ברווחים או בנקודה בסוף מותר; משפט אחר או תוספת לנוסח לא.',
  },
  {
    name: 'שומרים את הטופס',
    text: 'השדות צריכים להיות שמורים בטופס לפני שבוחרים אותם בהגדרות ה-SMS.',
  },
  {
    name: 'מגדירים את ההתראה למשיב',
    text: 'ב"התראת SMS" בוחרים "משיב הטופס, לפי שדה טלפון", ואז את "שדה הטלפון של המשיב" ואת "תיבת הסכמה לקבלת SMS".',
  },
  {
    name: 'כותבים את ההודעה ושומרים',
    text: 'כותבים את "תוכן ה-SMS", למשל אישור שהבקשה התקבלה, ושומרים. ההודעה תצא רק בתגובות שבהן המשיב סימן את התיבה.',
  },
]

const signingMessages = [
  {
    title: 'בקשת החתימה',
    sample: 'שלום דנה, יוסי לוי מבקש/ת את חתימתך על "חוזה שכירות". לחתימה: [קישור אישי]',
    note: 'זה הנוסח הקבוע של בקשה לחתום. בבקשה לאשר כתוב "מבקש/ת את אישורך", והקישור תמיד בסוף כדי שלא ייחתך.',
  },
  {
    title: 'תזכורות',
    sample: 'אותו נוסח, עם קישור חדש',
    note: `מי שלא פעל מקבל תזכורת אוטומטית אחרי ${reminderAfterHours} שעות, ועד ${reminderMax} תזכורות בסך הכול. אפשר גם ללחוץ "שליחת תזכורת" במעקב. התזכורת יוצאת באותו ערוץ שבו נשלחה הבקשה, וכל SMS צורך קרדיט.`,
  },
  {
    title: 'קוד אימות לחותם',
    sample: '123456 הוא קוד האימות שלך. הקוד תקף ל-10 דקות.',
    note: 'כשמפעילים בשלב "דרישת אימות בקוד חד־פעמי" והשלב נשלח ב-SMS, הקוד מגיע ב-SMS. הוא מראה שלחותם יש גישה לטלפון הזה, לא מי הוא ולא שמותר לו לחתום.',
  },
]

const notDone = [
  {
    title: 'לא וואטסאפ',
    text: 'Formy לא שולחת הודעות וואטסאפ בשמכם: לא התראות, לא בקשות חתימה ולא קודים. כפתור הוואטסאפ בשיתוף הטופס פותח את האפליקציה שלכם עם הקישור, ואתם שולחים.',
  },
  {
    title: 'לא תזכורות מתוזמנות',
    text: 'אין SMS לפני תור, ביום מסוים או בשעה שבוחרים. ההתראה יוצאת רק אחרי שמתקבלת תגובה, והתזכורת האוטומטית היחידה היא לחותם בסבב חתימות.',
  },
  {
    title: 'לא דיוור ולא שיווק',
    text: 'ההתראה נועדה להודעות תפעוליות על תגובה לטופס. אין שליחה לרשימת תפוצה, אין קמפיינים, ובהגדרות כתוב במפורש שאין להשתמש בה למסרים שיווקיים.',
  },
  {
    title: 'לא אישור מסירה',
    text: '"התקבל אצל הספק" אומר שספק ה-SMS קיבל את ההודעה, לא שהיא הגיעה לטלפון. תוצאה לא ידועה לא נשלחת שוב אוטומטית, כדי שאף אחד לא יקבל הודעה כפולה.',
  },
  {
    title: 'לא שם שולח ולא ספק משלכם',
    text: `כל ההודעות יוצאות מ-${smsSender}. אי אפשר לשלוח בשם העסק או מחשבון SMS שכבר יש לכם.`,
  },
  {
    title: 'לא ערוץ תשובות',
    text: 'תשובה שנמען שולח להודעה לא מגיעה לחשבון שלכם ב-Formy. מי שצריך לחזור אליכם צריך לקבל בהודעה טלפון, מייל או קישור.',
  },
  {
    title: 'לא שליחה בדיעבד',
    text: 'תגובה שהגיעה כשההתראה הייתה מושהית, כשנגמרה המכסה או כשהשירות לא היה זמין, לא מקבלת SMS אחר כך.',
  },
  {
    title: 'לא Free ולא תקופת ניסיון',
    text: 'במסלול Free ובתקופת הניסיון לא נשלחות הודעות SMS. במייל אפשר להשתמש בכל המסלולים.',
  },
]

const limitRows = [
  { label: 'נמענים קבועים בהתראה אחת', value: `עד ${SMS_MAX_RECIPIENTS} מספרי נייד. מספר כפול נספר פעם אחת.` },
  { label: 'אורך ההודעה', value: `עד ${SMS_MAX_MESSAGE_LENGTH.toLocaleString('en-US')} תווים אחרי שילוב הערכים מהתגובה. הודעה ארוכה יותר נדחית ולא מקוצרת, כדי שקישור או מספר לא ייחתכו.` },
  { label: 'קרדיטים לכל תגובה', value: 'קרדיט אחד לכל נמען, בלי קשר לאורך ההודעה.' },
  { label: 'תקרה שעתית', value: `${hourlyCap} הודעות בשעה לכל סביבת עבודה, בכל המסלולים, גם במסלול ללא הגבלה.` },
  { label: 'סוג המספר', value: 'נייד בלבד: מספר קווי לא מתקבל ברשימת הנמענים, ומשיב שהזין מספר קווי לא מקבל SMS. מספר שנכתב בלי קידומת מדינה נקרא כמספר ישראלי.' },
  { label: 'טלפונים כשרים', value: 'מספרים כשרים חסומים בדרך כלל לקבלת SMS אצל המפעיל, ולכן הודעה אליהם לא תגיע.' },
  { label: 'כשהמכסה נגמרת', value: 'ה-SMS לא נשלח עד תחילת החודש הבא או עד שדרוג, והאירוע נרשם כנכשל. מיילים ממשיכים כרגיל ולא נספרים.' },
  { label: 'כמה התראות בטופס', value: 'אפשר כמה התראות SMS באותו טופס, למשל אחת לצוות ואחת למשיב. מספר שמופיע בשתיהן יקבל שתי הודעות.' },
  { label: 'שכפול טופס', value: 'התראת SMS בטופס משוכפל מתחילה מושהית. צריך לפתוח אותה, לאשר מחדש את הסכמת הנמענים, להפעיל ולשמור.' },
]

const examples = [
  {
    template: 'sales-lead-capture-form-template',
    title: 'ליד חדש לנייד של בעל העסק',
    setup: 'תבנית "טופס לידים למכירות". מצב: מספרים קבועים, עם הנייד שלכם ושל איש המכירות.',
    message: 'ליד חדש: [שם מלא] מ[שם החברה], [מספר טלפון]. מקור: [מקור הפנייה]',
    note: 'הליד מגיע לנייד עם השם, החברה והטלפון שלו, כדי שאפשר יהיה לחזור אליו מהר. התקציב ותיאור הצורך נשארים בתגובה עצמה.',
    linkLabel: 'לתבנית טופס הלידים',
  },
  {
    template: 'tenant-maintenance-request-form-template',
    title: 'תקלה שמונעת שימוש: SMS רק לאחראי האחזקה',
    setup: 'תבנית "בקשת תיקון בדירה". מצב: מספר קבוע של האחראי. ב"הגדרת לוגיקה": "רמת ההשפעה על השימוש בדירה" היא "מונע שימוש בשירות חיוני בדירה".',
    message: 'תקלה דחופה: [מה לא עובד], [כתובת הנכס] דירה [מספר היחידה או הדירה]. טלפון לתיאום: [טלפון לתיאום]',
    note: 'תקלות רגילות ממשיכות להגיע במייל, ורק תקלה שמונעת שימוש מגיעה גם לנייד. התבנית עצמה מזכירה לדייר שהטופס אינו ערוץ חירום.',
    linkLabel: 'לתבנית בקשת התיקון',
  },
  {
    template: 'vehicle-service-booking-form-template',
    title: 'אישור קבלה ללקוח של מוסך',
    setup: 'תבנית "טופס תיאום טיפול למוסך". מוסיפים את תיבת ההסכמה בנוסח המאושר. מצב: משיב הטופס, לפי השדה "טלפון".',
    message: 'קיבלנו את בקשתך ל[סוג הטיפול הנדרש]. נחזור אליך לתיאום המועד.',
    note: 'זו הודעה שהבקשה התקבלה, לא אישור תור ולא תזכורת. את המועד מתאמים אחר כך בטלפון או במייל.',
    linkLabel: 'לתבנית תיאום הטיפול',
  },
]

// Communications Law, section 30A: replaced by Amendment 40 and extended by
// Amendments 63 and 72, read on the Knesset file server on 2026-10-16.
const spamLawSources = [
  { label: 'תיקון 40 (ס״ח 2153, 1.6.2008)', url: 'https://fs.knesset.gov.il/17/law/17_lsr_299991.pdf' },
  { label: 'תיקון 63 (ס״ח 2578, 16.8.2016)', url: 'https://fs.knesset.gov.il/20/law/20_lsr_348674.pdf' },
  { label: 'תיקון 72 (ס״ח 2719, 23.5.2018)', url: 'https://fs.knesset.gov.il/20/law/20_lsr_501326.pdf' },
]

// Each competitor row cites that vendor's own help page, read on 2026-10-16
// (docs/seo/briefs/features/sms-notifications.md §5). Re-read before editing.
const comparisonRows = [
  {
    tool: 'Formy',
    sms: `ממסלול Lite, ממספר ישראלי ובלי חשבון SMS משלכם: לעד ${SMS_MAX_RECIPIENTS} מספרי נייד קבועים או למשיב שסימן הסכמה, מתוך מכסה חודשית.`,
    sourceLabel: 'מסלולים ומגבלות בעמוד הזה',
    source: '#plans',
    external: false,
  },
  {
    tool: 'Google Forms',
    sms: 'מדריך העזרה מתאר התראות על תגובות חדשות במייל, בלי SMS.',
    sourceLabel: 'Google Docs Editors Help',
    source: 'https://support.google.com/docs/answer/139706?hl=en',
    external: true,
  },
  {
    tool: 'Jotform',
    sms: 'התראת SMS לטלפון שלכם אחרי אימות המספר, בתבניות קבועות. שליחה לאחרים דרך חיבור ל-Twilio, ‏ClickSend ושירותים דומים.',
    sourceLabel: 'Jotform Help',
    source: 'https://www.jotform.com/help/how-to-set-up-text-message-sms-notifications-in-jotform/',
    external: true,
  },
  {
    tool: 'Typeform',
    sms: 'שליחת SMS דרך Automations לאנשי קשר שהסכימו, למספרי נייד בארצות הברית ובקנדה בלבד.',
    sourceLabel: 'Typeform Help Center',
    source: 'https://help.typeform.com/hc/en-us/articles/48985297633684',
    external: true,
  },
  {
    tool: 'Wix',
    sms: 'הודעות SMS מובנות של Wix Bookings ו-Wix Restaurants בלבד. אי אפשר ליצור אוטומציה משלכם שתשלח SMS.',
    sourceLabel: 'Wix Help Center',
    source: 'https://support.wix.com/en/article/wix-sms-request-creating-sms-automations',
    external: true,
  },
]

const faqItems = computed(() => [
  {
    question: 'האם Formy שולחת SMS?',
    answer: `כן, ממסלול Lite ומעלה. Formy שולחת SMS תפעולי על תגובה חדשה לטופס, לעד ${SMS_MAX_RECIPIENTS} מספרים קבועים או למשיב שסימן הסכמה, וגם בקשות חתימה, תזכורות וקודי אימות בסבב חתימות, למספר שיש לו הרשאה. ההודעות יוצאות מהמספר המשותף ${smsSender}.`,
  },
  {
    question: 'כמה הודעות SMS כלולות בכל מסלול?',
    answer: `${creditsSummary.value}. ב-Free ובתקופת הניסיון אין הודעות SMS. המכסה מתחדשת בתחילת כל חודש, והיא משותפת להתראות ולסבבי חתימות. נכון ל-${lastUpdatedLabel}.`,
  },
  {
    question: 'כמה עולה הודעת SMS?',
    answer: 'אין תשלום נפרד על הודעה. ממסלול Lite, ההודעות נספרות מהמכסה החודשית של המסלול, קרדיט אחד לכל נמען, גם כשההודעה ארוכה. כשהמכסה נגמרת, ה-SMS לא נשלח עד החודש הבא, ואפשר לשדרג למסלול עם מכסה גדולה יותר.',
  },
  {
    question: 'אפשר לשלוח SMS ללקוח שמילא את הטופס?',
    answer: 'כן, ממסלול Lite, אם הוסיפו לטופס שדה טלפון ותיבת הסכמה בנוסח המאושר, והלקוח סימן אותה בתגובה הזו. בלי הסימון לא נשלחת הודעה, גם אם המספר הסכים בעבר.',
  },
  {
    question: 'מאיזה מספר מגיעה ההודעה? אפשר שם שולח של העסק?',
    answer: `כל ההודעות יוצאות מהמספר המשותף של Formy, ${smsSender}. אי אפשר להגדיר שם שולח, מספר משלכם או ספק SMS אחר. כדאי לכתוב בתחילת ההודעה מי שולח אותה.`,
  },
  {
    question: 'אפשר לכלול בהודעה פרטים מהתגובה?',
    answer: `כן, ממסלול Lite. "הוספת שדה" מכניס ערך משדה טקסט, מספר, אימייל, טלפון, תאריך, בחירה, תיבת סימון, כתובת אינטרנט, דירוג, סולם או מחוון. קבצים, חתימות, שדות מוסתרים ושדות סודיים לא נכנסים להודעה, שאורכה עד ${SMS_MAX_MESSAGE_LENGTH.toLocaleString('en-US')} תווים.`,
  },
  {
    question: 'אפשר לשלוח SMS רק בתנאים מסוימים?',
    answer: 'כן, ממסלול Lite. ב"הגדרת לוגיקה" קובעים מתי ההתראה תרוץ, למשל רק כשבחרו "דחוף". תגובה שלא עומדת בתנאים לא מקבלת SMS ולא צורכת קרדיט.',
  },
  {
    question: 'Formy שולחת תזכורת SMS לפני תור?',
    answer: 'לא. Formy לא שולחת תזכורות מתוזמנות לפני תור, מועד או אירוע. ההתראה יוצאת רק אחרי שמתקבלת תגובה. לתזכורות לפני תור מעבירים את הבקשה דרך Webhook או Make לכלי תורים.',
  },
  {
    question: 'Formy שולחת הודעות וואטסאפ?',
    answer: 'לא בשמכם. אין התראות, בקשות חתימה או קודים בוואטסאפ. אם נרשמתם וקיבלתם מ-Formy הודעת וואטסאפ עם סרטון הדרכה, זו הודעה של Formy אליכם כבעלי החשבון, לא ערוץ שאפשר להפעיל ללקוחות.',
  },
  {
    question: 'אפשר לשלוח מסמך לחתימה ב-SMS?',
    answer: 'כן, ממסלול Lite. בשלב בסבב בוחרים "SMS (וגם מייל)", והמייל נשלח תמיד. ה-SMS יוצא רק למספר נייד שיש לו הרשאה לקבל SMS בסביבת העבודה, ואחרת הבקשה נשלחת במייל בלבד.',
  },
  {
    question: 'קוד האימות לחותם יכול להגיע ב-SMS?',
    answer: 'כן, ממסלול Lite, כשהשלב נשלח ב-SMS ולמספר יש הרשאה. הקוד בן 6 ספרות ותקף ל-10 דקות. הוא מראה שלחותם יש גישה לטלפון, לא מאמת את זהותו. בכל מקרה אחר הקוד נשלח במייל.',
  },
  {
    question: 'איך יודעים אם ההודעה נשלחה?',
    answer: 'ב"אירועים קודמים" של האינטגרציה מופיעה התוצאה לכל תגובה ולכל נמען. "התקבל אצל הספק" אומר שהספק קיבל את ההודעה. אין אישור שההודעה הגיעה למכשיר.',
  },
  {
    question: 'מותר לשלוח ללקוחות SMS מהטופס? מה עם חוק הספאם?',
    answer: 'התראת SMS נועדה להודעות תפעוליות על תגובה לטופס, ונשלחת רק למספרים שהסכימו לקבל SMS כזה. סעיף 30א לחוק התקשורת דורש, למעט חריגים, הסכמה מפורשת מראש ובכתב לפני שליחת דבר פרסומת ב-SMS, ולכן לא מוסיפים להודעה מבצעים או הצעות. זה מידע כללי ולא ייעוץ משפטי.',
  },
  {
    question: 'אפשר להשתמש בהתראה לשליחת מבצעים ללקוחות?',
    answer: 'לא. התראת SMS מיועדת להודעות תפעוליות על תגובה לטופס, וההגדרות אוסרות מסרים שיווקיים. אין בה רשימות תפוצה או קמפיינים.',
  },
])

const relatedLinks = [
  {
    label: 'התראות מייל לטפסים',
    description: 'מייל על כל תגובה בכל המסלולים, ומ-Lite גם לכמה נמענים ועותק למשיב. כדאי להשאיר אותו לצד ה-SMS.',
    to: '/features/email-notifications',
  },
  {
    label: 'שליחת מסמך לחתימה מרחוק',
    description: 'סבב חתימות עם מעקב לפי נמען, תזכורות וקוד אימות. כאן בוחרים לכל שלב אם הבקשה תצא גם ב-SMS.',
    to: '/features/send-for-signature',
  },
  {
    label: 'התראות ל-Slack',
    description: 'כשהצוות עובד ב-Slack, התראה לערוץ מ-Basic. מתאים למי שלא צריך הודעה אישית לנייד.',
    to: '/features/slack-integration',
  },
  {
    label: 'Webhooks לטפסים',
    description: 'כשצריך לשלוח את התגובה למערכת אחרת, למשל כלי תורים שיודע לתזמן תזכורות.',
    to: '/features/webhooks',
  },
  {
    label: 'כל היכולות של Formy',
    description: 'כל מה שהטופס יודע לעשות, עם המסלול שכולל כל יכולת.',
    to: '/features',
  },
  {
    label: 'כל האינטגרציות',
    description: 'מדריכי חיבור ל-Google Sheets, ‏Slack, ‏Telegram, ‏Make, ‏Webhook ועוד. Slack ו-Telegram זמינים ממסלול Basic.',
    to: '/integrations',
  },
]

const seoTitle = computed(() => `התראות SMS לטפסים (מ-Lite): הודעה לנייד על כל תגובה | ${appName.value}`)
const seoDescription = computed(() => `ב-Formy אפשר לקבל SMS על כל תגובה לטופס, לעד 10 מספרים או למשיב שאישר. מ-Lite, עם 25 עד 500 הודעות בחודש לפי מסלול. בלי וואטסאפ ובלי תזכורות מתוזמנות.`)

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
  ogImageAlt: () => `${appName.value} — התראות SMS לטפסים`,
  twitterCard: 'summary_large_image',
  twitterTitle: seoTitle,
  twitterDescription: seoDescription,
  twitterImage: ogImage,
  breadcrumbs: [
    { name: 'בית', url: '/' },
    { name: 'יכולות', url: '/features' },
    { name: 'התראות SMS לטפסים', url: '/features/sms-notifications' },
  ],
})

useHead({
  script: [
    {
      type: 'application/ld+json',
      key: 'sms-webpage-jsonld',
      innerHTML: computed(() => JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'WebPage',
        '@id': `${canonicalUrl.value}#webpage`,
        url: canonicalUrl.value,
        name: seoTitle.value,
        description: seoDescription.value,
        headline: pageHeading,
        inLanguage: 'he-IL',
        datePublished: publishedIso,
        dateModified: lastUpdatedIso,
        author: authorPersonJsonLd(author, seoOrigin.value, { image: 'avatar' }),
        isPartOf: seoOrigin.value ? { '@id': `${seoOrigin.value}/#website` } : undefined,
        publisher: seoOrigin.value ? { '@id': `${seoOrigin.value}/#organization` } : { '@type': 'Organization', name: appName.value },
        primaryImageOfPage: {
          '@type': 'ImageObject',
          url: absoluteAsset(heroImage),
          width: heroImageWidth,
          height: heroImageHeight,
          caption: heroImageAlt,
        },
        about: [
          { '@type': 'Thing', name: 'התראות SMS לטפסים' },
          { '@type': 'Thing', name: 'SMS בסבב חתימות' },
        ],
      })),
    },
    {
      type: 'application/ld+json',
      key: 'sms-howto-jsonld',
      innerHTML: computed(() => JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'HowTo',
        '@id': `${canonicalUrl.value}#howto`,
        name: 'איך מגדירים SMS לנייד שלכם על כל תגובה',
        inLanguage: 'he-IL',
        step: fixedSetupSteps.map((step, index) => ({
          '@type': 'HowToStep',
          position: index + 1,
          name: step.name,
          text: step.text,
          url: `${canonicalUrl.value}#howto-step-${index + 1}`,
        })),
      })),
    },
    {
      type: 'application/ld+json',
      key: 'sms-faq-jsonld',
      innerHTML: computed(() => JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'FAQPage',
        '@id': `${canonicalUrl.value}#faq`,
        inLanguage: 'he-IL',
        isPartOf: { '@id': `${canonicalUrl.value}#webpage` },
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
