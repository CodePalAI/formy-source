<template>
  <div dir="rtl" class="min-h-full bg-surface text-ink-800">
    <section class="border-b border-ink-100 bg-white px-5 py-14 sm:px-6 sm:py-20 lg:px-10" aria-labelledby="afa-hero-heading">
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
          <h1 id="afa-hero-heading" class="mt-4 text-3xl font-bold leading-tight text-ink-950 sm:text-5xl">
            {{ page.heading }}
          </h1>
          <p class="mt-6 max-w-2xl text-lg leading-8 text-ink-700" data-testid="ai-form-assistant-answer">
            {{ page.answer }}
          </p>
          <p class="mt-4 max-w-2xl text-base leading-7 text-ink-800" data-testid="ai-form-assistant-statement">
            {{ page.statement }}
          </p>
          <div class="mt-8 flex flex-wrap gap-3">
            <NuxtLink
              :to="primaryCta.to"
              data-testid="ai-form-assistant-start"
              class="inline-flex min-h-12 items-center justify-center rounded-lg bg-brand-gradient-strong px-6 py-3 font-bold text-white hover:brightness-105"
            >
              {{ primaryCta.label }}
            </NuxtLink>
            <NuxtLink
              :to="{ name: 'pricing', state: { ref: 'features_ai_form_assistant_pricing' } }"
              class="inline-flex min-h-12 items-center justify-center rounded-lg border border-ink-200 px-6 py-3 font-semibold text-ink-800 hover:bg-brand-50"
            >
              מחירים ומכסות AI בכל מסלול
            </NuxtLink>
          </div>
          <p class="mt-6 flex flex-wrap items-center gap-x-3 gap-y-2 text-sm leading-7 text-ink-600" data-testid="ai-form-assistant-byline">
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
            <span>עודכן לאחרונה: <time :datetime="verifiedAt">{{ verifiedLabel }}</time></span>
          </p>
        </div>

        <aside class="rounded-lg border border-ink-200 bg-surface-sunken/50 p-6 lg:col-span-5" aria-labelledby="afa-facts-heading">
          <h2 id="afa-facts-heading" class="text-xl font-bold text-ink-950">בקצרה</h2>
          <dl class="mt-4 divide-y divide-ink-200">
            <div v-for="fact in quickFacts" :key="fact.term" class="grid gap-1 py-3 sm:grid-cols-3 sm:gap-4">
              <dt class="text-sm font-semibold text-ink-700">{{ fact.term }}</dt>
              <dd class="text-sm leading-6 text-ink-900 sm:col-span-2">{{ fact.detail }}</dd>
            </div>
          </dl>
          <p class="mt-4 text-xs leading-6 text-ink-600">
            נכון ל-<time :datetime="verifiedAt">{{ verifiedLabel }}</time>, לפי הגדרות המסלולים והקוד של Formy.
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

    <section id="what" class="scroll-mt-24 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="afa-what-heading">
      <div class="mx-auto max-w-7xl">
        <h2 id="afa-what-heading" class="text-3xl font-bold text-ink-950">מה העוזר עושה, ומתי כל שינוי חל</h2>
        <p class="mt-4 max-w-3xl leading-8 text-ink-700">{{ whatIntro }}</p>
        <div class="mt-8 overflow-x-auto rounded-lg border border-ink-200 bg-white" tabindex="0" role="region" aria-label="מה העוזר עושה בכל סוג של בקשה">
          <table class="w-full min-w-[64rem] text-sm">
            <caption class="sr-only">הבקשות שעוזר ה-AI בעורך של Formy מבצע: מה הוא עושה, מתי השינוי חל ואיך מבטלים אותו</caption>
            <thead>
              <tr class="border-b border-ink-200 bg-surface-sunken/60">
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">מה מבקשים</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">מה העוזר עושה</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">מתי זה חל</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">איך מבטלים</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in actionRows" :key="row.ask" class="border-b border-ink-100 last:border-0">
                <th scope="row" class="p-4 text-start align-top font-semibold text-ink-900">{{ row.ask }}</th>
                <td class="p-4 align-top leading-6 text-ink-700">{{ row.does }}</td>
                <td class="p-4 align-top leading-6 text-ink-700">{{ row.when }}</td>
                <td class="p-4 align-top leading-6 text-ink-700">{{ row.undo }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p class="mt-8 max-w-4xl leading-8 text-ink-700">
          {{ boundaryNote }}
          טופס חדש מתיאור:
          <NuxtLink to="/features/ai-form-builder" class="font-semibold text-brand-700 underline underline-offset-4">יצירת טופס עם AI</NuxtLink>.
          טופס נייר שהופך לטופס חדש:
          <NuxtLink to="/features/paper-form-to-digital" class="font-semibold text-brand-700 underline underline-offset-4">מטופס נייר לטופס דיגיטלי</NuxtLink>.
          ChatGPT או Claude שקוראים את הטפסים שלכם:
          <NuxtLink to="/features/ai-assistants" class="font-semibold text-brand-700 underline underline-offset-4">חיבור עוזרי AI לטפסים (MCP)</NuxtLink>.
        </p>
      </div>
    </section>

    <section id="howto" class="scroll-mt-24 border-y border-ink-100 bg-surface-sunken/50 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="afa-howto-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="afa-howto-heading" class="text-3xl font-bold text-ink-950">איך עובדים עם העוזר, שלב אחר שלב</h2>
        <p class="mt-4 leading-8 text-ink-700">
          השלבים בעורך הטופס, עם השמות שמופיעים במסך. העוזר זמין בכל המסלולים, כולל Free, אחרי כניסה לחשבון.
        </p>
        <ol class="mt-8 space-y-6">
          <li v-for="(step, index) in setupSteps" :id="`howto-step-${index + 1}`" :key="step.name" class="scroll-mt-24 rounded-lg border border-ink-200 bg-white p-5">
            <h3 class="text-lg font-bold text-ink-950">{{ index + 1 }}. {{ step.name }}</h3>
            <p class="mt-2 leading-7 text-ink-700">{{ step.text }}</p>
          </li>
        </ol>
        <h3 class="mt-10 text-xl font-bold text-ink-950">בקשות לדוגמה</h3>
        <ul class="mt-4 grid gap-3 md:grid-cols-2">
          <li v-for="example in examplePrompts" :key="example.key" class="rounded-lg border border-ink-200 bg-white p-4">
            <q class="font-semibold text-ink-900">{{ example.text }}</q>
            <p class="mt-1 text-sm text-ink-600">{{ example.label }}</p>
          </li>
        </ul>
        <ul class="mt-8 list-disc space-y-3 ps-6 marker:text-ink-400">
          <li v-for="note in setupNotes" :key="note" class="leading-7 text-ink-700">{{ note }}</li>
        </ul>
        <HelpArticleCallout to="/help/ai-assistant-edit-form" />
      </div>
    </section>

    <HowToVideoEmbed slug="create-form-with-ai" heading="צפו: שינוי בשיחה עם עוזר ה-AI, ופרסום באישור שלכם" />

    <section id="confirm" class="scroll-mt-24 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="afa-confirm-heading">
      <div class="mx-auto max-w-7xl">
        <h2 id="afa-confirm-heading" class="text-3xl font-bold text-ink-950">מה העוזר לא עושה בלי אישור שלכם</h2>
        <p class="mt-4 max-w-3xl leading-8 text-ink-700">{{ confirmIntro }}</p>
        <div class="mt-8 overflow-x-auto rounded-lg border border-ink-200 bg-white" tabindex="0" role="region" aria-label="הכרטיסים שמחכים לאישור">
          <table class="w-full min-w-[60rem] text-sm">
            <caption class="sr-only">הבקשות שעוזר ה-AI של Formy מכין לאישור: כותרת הכרטיס, הכפתור שמאשר, ומה קורה אחרי האישור</caption>
            <thead>
              <tr class="border-b border-ink-200 bg-surface-sunken/60">
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">מה ביקשתם</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">הכרטיס</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">הכפתור שמאשר</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">אחרי האישור</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in confirmRows" :key="row.request" class="border-b border-ink-100 last:border-0">
                <th scope="row" class="p-4 text-start align-top font-semibold text-ink-900">{{ row.request }}</th>
                <td class="p-4 align-top leading-6 text-ink-700">{{ row.card }}</td>
                <td class="p-4 align-top leading-6 text-ink-700">{{ row.button }}</td>
                <td class="p-4 align-top leading-6 text-ink-700">{{ row.after }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <ul class="mt-8 max-w-4xl list-disc space-y-3 ps-6 marker:text-ink-400">
          <li v-for="note in confirmNotes" :key="note" class="leading-7 text-ink-700">{{ note }}</li>
        </ul>
      </div>
    </section>

    <section id="documents" class="scroll-mt-24 border-y border-ink-100 bg-surface-sunken/50 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="afa-documents-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="afa-documents-heading" class="text-3xl font-bold text-ink-950">מסמכים וצילומים: מה העוזר קורא, ועד כמה</h2>
        <p class="mt-4 leading-8 text-ink-700">{{ documentIntro }}</p>
        <ul class="mt-6 list-disc space-y-3 ps-6 marker:text-ink-400">
          <li v-for="point in documentPoints" :key="point" class="leading-7 text-ink-700">{{ point }}</li>
        </ul>
        <div class="mt-10 rounded-lg border border-ink-200 bg-white p-5 sm:p-6">
          <h3 class="text-xl font-bold text-ink-950">מה בודקים אחרי שהשאלות נכנסו</h3>
          <ul class="mt-4 list-disc space-y-3 ps-6 marker:text-ink-400">
            <li v-for="caveat in documentCaveats" :key="caveat" class="leading-7 text-ink-800">{{ caveat }}</li>
          </ul>
        </div>
        <p class="mt-6 leading-8 text-ink-700">
          להפוך טופס נייר שלם לטופס חדש, עם כל העמודים שלו:
          <NuxtLink to="/features/paper-form-to-digital" class="font-semibold text-brand-700 underline underline-offset-4">המרת טופס נייר לטופס דיגיטלי</NuxtLink>.
          לחתום על ה-PDF המקורי עצמו, בעמודים שלו:
          <NuxtLink to="/features/digital-signature" class="font-semibold text-brand-700 underline underline-offset-4">חתימה דיגיטלית בטופס או על PDF</NuxtLink>.
        </p>
      </div>
    </section>

    <section id="protect" class="scroll-mt-24 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="afa-protect-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="afa-protect-heading" class="text-3xl font-bold text-ink-950">לנעול בלוק מפני העוזר, ולהצביע על השדה הנכון</h2>
        <ul class="mt-6 list-disc space-y-3 ps-6 marker:text-ink-400">
          <li v-for="point in protectPoints" :key="point" class="leading-7 text-ink-700">{{ point }}</li>
        </ul>
      </div>
    </section>

    <section id="operations" class="scroll-mt-24 border-y border-ink-100 bg-surface-sunken/50 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="afa-operations-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="afa-operations-heading" class="text-3xl font-bold text-ink-950">קישורים אישיים, סבב חתימות, חיבורים, פרסום ומיילים</h2>

        <h3 id="links" class="mt-10 scroll-mt-24 text-2xl font-bold text-ink-950">קישור אישי ללקוח, עם הפרטים שלו כבר בטופס</h3>
        <ul class="mt-4 list-disc space-y-3 ps-6 marker:text-ink-400">
          <li v-for="point in linkPoints" :key="point" class="leading-7 text-ink-700">{{ point }}</li>
        </ul>
        <p class="mt-4 leading-8 text-ink-700">
          כל הדרכים למלא טופס מראש, כולל שליחה מרוכזת לרשימה (מ-Lite), ומה לא כדאי לשים בקישור:
          <NuxtLink to="/features/prefilled-links" class="font-semibold text-brand-700 underline underline-offset-4">קישור אישי עם מילוי מראש</NuxtLink>.
        </p>

        <h3 id="signing" class="mt-12 scroll-mt-24 text-2xl font-bold text-ink-950">סבב חתימות מתיאור במשפט</h3>
        <ul class="mt-4 list-disc space-y-3 ps-6 marker:text-ink-400">
          <li v-for="point in signingPoints" :key="point" class="leading-7 text-ink-700">{{ point }}</li>
        </ul>
        <p class="mt-4 leading-8 text-ink-700">
          תזכורות, תוקף הקישור, קוד אימות ושליחה מרוכזת לחתימה (מ-Lite):
          <NuxtLink to="/features/send-for-signature" class="font-semibold text-brand-700 underline underline-offset-4">שליחת מסמך לחתימה וסבב חתימות</NuxtLink>.
        </p>

        <h3 id="connect" class="mt-12 scroll-mt-24 text-2xl font-bold text-ink-950">חיבור לכתובת Webhook שמדביקים</h3>
        <ul class="mt-4 list-disc space-y-3 ps-6 marker:text-ink-400">
          <li v-for="point in connectPoints" :key="point" class="leading-7 text-ink-700">{{ point }}</li>
        </ul>
        <p class="mt-4 leading-8 text-ink-700">
          מאיפה מעתיקים את הכתובת בכל כלי, ומה מגיע אליו מכל תגובה:
          <NuxtLink to="/features/zapier-make-integration" class="font-semibold text-brand-700 underline underline-offset-4">חיבור טפסים ל-Make, ‏Zapier ו-n8n</NuxtLink>.
        </p>

        <h3 id="lifecycle" class="mt-12 scroll-mt-24 text-2xl font-bold text-ink-950">פרסום, סגירה וסיסמה</h3>
        <ul class="mt-4 list-disc space-y-3 ps-6 marker:text-ink-400">
          <li v-for="point in lifecyclePoints" :key="point" class="leading-7 text-ink-700">{{ point }}</li>
        </ul>
        <p class="mt-4 leading-8 text-ink-700">
          מה הממלא רואה כשהטופס סגור, מוגן בסיסמה או מלא:
          <NuxtLink to="/features/form-access-controls" class="font-semibold text-brand-700 underline underline-offset-4">סיסמה, סגירה בתאריך ומגבלת נרשמים</NuxtLink>.
        </p>

        <h3 id="emails" class="mt-12 scroll-mt-24 text-2xl font-bold text-ink-950">המיילים שהטופס שולח</h3>
        <ul class="mt-4 list-disc space-y-3 ps-6 marker:text-ink-400">
          <li v-for="point in emailPoints" :key="point" class="leading-7 text-ink-700">{{ point }}</li>
        </ul>
        <p class="mt-4 leading-8 text-ink-700">
          מה נכנס למייל, ומ-Lite גם איך מעצבים אותו:
          <NuxtLink to="/features/email-notifications" class="font-semibold text-brand-700 underline underline-offset-4">התראות מייל על כל תגובה</NuxtLink>.
        </p>
      </div>
    </section>

    <section id="settings" class="scroll-mt-24 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="afa-settings-heading">
      <div class="mx-auto max-w-6xl">
        <h2 id="afa-settings-heading" class="text-3xl font-bold text-ink-950">עיצוב, התנהגות הטופס והגדרות של שדה</h2>
        <p class="mt-4 max-w-3xl leading-8 text-ink-700">
          {{ settingsIntro }}
        </p>
        <div class="mt-8 overflow-x-auto rounded-lg border border-ink-200 bg-white" tabindex="0" role="region" aria-label="הגדרות הטופס שהעוזר משנה">
          <table class="w-full min-w-[40rem] text-sm">
            <caption class="sr-only">הגדרות הטופס שעוזר ה-AI של Formy משנה, לפי קבוצה, והמסלול של כל הגדרה שתלויה במסלול</caption>
            <thead>
              <tr class="border-b border-ink-200 bg-surface-sunken/60">
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">קבוצה</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">מה העוזר משנה בה</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in settingsRows" :key="row.group" class="border-b border-ink-100 last:border-0">
                <th scope="row" class="p-4 text-start align-top font-semibold text-ink-900">{{ row.group }}</th>
                <td class="p-4 align-top leading-6 text-ink-700">{{ row.sets }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <h3 class="mt-10 text-xl font-bold text-ink-950">ארבע הגדרות של שדה, במילים שלכם</h3>
        <div class="mt-4 overflow-x-auto rounded-lg border border-ink-200 bg-white" tabindex="0" role="region" aria-label="הגדרות שדה שהעוזר משנה">
          <table class="w-full min-w-[40rem] text-sm">
            <caption class="sr-only">ארבע הגדרות שדה שעוזר ה-AI של Formy משנה כשמבקשים אותן במילים</caption>
            <thead>
              <tr class="border-b border-ink-200 bg-surface-sunken/60">
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">מבקשים, למשל</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">מה הוא מגדיר</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in fieldSettingRows" :key="row.ask" class="border-b border-ink-100 last:border-0">
                <th scope="row" class="p-4 text-start align-top font-semibold text-ink-900">{{ row.ask }}</th>
                <td class="p-4 align-top leading-6 text-ink-700">{{ row.sets }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <ul class="mt-8 list-disc space-y-3 ps-6 marker:text-ink-400">
          <li v-for="point in settingsPoints" :key="point" class="leading-7 text-ink-700">{{ point }}</li>
        </ul>
      </div>
    </section>

    <section id="receipts" class="scroll-mt-24 border-y border-ink-100 bg-surface-sunken/50 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="afa-receipts-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="afa-receipts-heading" class="text-3xl font-bold text-ink-950">מה השתנה בפועל, ואיך מבטלים</h2>
        <ul class="mt-6 list-disc space-y-3 ps-6 marker:text-ink-400">
          <li v-for="point in receiptPoints" :key="point" class="leading-7 text-ink-700">{{ point }}</li>
        </ul>
      </div>
    </section>

    <section id="knowledge" class="scroll-mt-24 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="afa-knowledge-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="afa-knowledge-heading" class="text-3xl font-bold text-ink-950">שאלות על Formy: מאיפה העוזר עונה</h2>
        <ul class="mt-6 list-disc space-y-3 ps-6 marker:text-ink-400">
          <li v-for="point in knowledgePoints" :key="point" class="leading-7 text-ink-700">{{ point }}</li>
        </ul>
        <p class="mt-6 leading-8 text-ink-700">
          את אותה רשימת יכולות, עם המסלול של כל יכולת, אפשר לקרוא גם כאן:
          <NuxtLink to="/features" class="font-semibold text-brand-700 underline underline-offset-4">כל היכולות של Formy</NuxtLink>.
        </p>
      </div>
    </section>

    <section id="uses" class="scroll-mt-24 border-y border-ink-100 bg-surface-sunken/50 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="afa-uses-heading">
      <div class="mx-auto max-w-6xl">
        <h2 id="afa-uses-heading" class="text-3xl font-bold text-ink-950">ארבע דוגמאות על תבניות אמיתיות, ואיפה כל אחת נעצרת</h2>
        <div class="mt-8 grid gap-6 md:grid-cols-2">
          <article v-for="useCase in useCases" :id="`use-${useCase.id}`" :key="useCase.id" class="scroll-mt-24 rounded-lg border border-ink-200 bg-white p-5">
            <h3 class="text-lg font-bold text-ink-950">{{ useCase.title }}</h3>
            <p class="mt-2 text-sm leading-6 text-ink-700">
              תבנית:
              <NuxtLink :to="`/templates/${useCase.template}`" class="font-semibold text-brand-700 underline underline-offset-4">{{ useCase.templateLabel }}</NuxtLink>
            </p>
            <dl class="mt-3 space-y-3 text-sm leading-7">
              <div>
                <dt class="font-semibold text-ink-800">מה כותבים לעוזר</dt>
                <dd class="text-ink-700"><q>{{ useCase.prompt }}</q></dd>
              </div>
              <div>
                <dt class="font-semibold text-ink-800">מה קורה</dt>
                <dd class="text-ink-700">{{ useCase.happens }}</dd>
              </div>
              <div>
                <dt class="font-semibold text-ink-800">איפה זה נעצר</dt>
                <dd class="text-ink-700">{{ useCase.stops }}</dd>
              </div>
            </dl>
          </article>
        </div>
      </div>
    </section>

    <section id="limits" class="scroll-mt-24 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="afa-limits-heading">
      <div class="mx-auto max-w-6xl">
        <h2 id="afa-limits-heading" class="text-3xl font-bold text-ink-950">מגבלות ומסלולים</h2>
        <p class="mt-4 leading-8 text-ink-700">
          נכון ל-<time :datetime="verifiedAt">{{ verifiedLabel }}</time>, לפי הגדרות המסלולים בשירות.
        </p>
        <div class="mt-8 overflow-x-auto rounded-lg border border-ink-200 bg-white" tabindex="0" role="region" aria-label="עוזר ה-AI לפי מסלול">
          <table class="w-full min-w-[56rem] text-sm">
            <caption class="sr-only">עוזר ה-AI בכל מסלול של Formy: בקשות AI בחודש, קבצים בהודעה, משתתפים בסבב חתימות, Slack ו-Discord מהצ׳אט ומייל אישור לממלא</caption>
            <thead>
              <tr class="border-b border-ink-200 bg-surface-sunken/60">
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">מסלול</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">עוזר ה-AI</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">בקשות AI בחודש</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">קבצים בהודעה</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">משתתפים בסבב חתימות</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">חיבור Slack ו-Discord מהצ׳אט</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">מייל אישור לממלא</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in planRows" :key="row.tier" class="border-b border-ink-100 last:border-0">
                <th scope="row" class="p-4 text-start font-semibold text-ink-900">{{ row.name }}</th>
                <td class="p-4 leading-6 text-ink-700">{{ row.assistant }}</td>
                <td class="p-4 leading-6 text-ink-700">{{ row.requests }}</td>
                <td class="p-4 leading-6 text-ink-700">{{ row.files }}</td>
                <td class="p-4 leading-6 text-ink-700">{{ row.signing }}</td>
                <td class="p-4 leading-6 text-ink-700">{{ row.chatChannels }}</td>
                <td class="p-4 leading-6 text-ink-700">{{ row.respondentEmail }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <ul class="mt-8 list-disc space-y-3 ps-6 marker:text-ink-400">
          <li v-for="point in costPoints" :key="point" class="leading-7 text-ink-700">{{ point }}</li>
        </ul>
        <div class="mt-8 overflow-x-auto rounded-lg border border-ink-200 bg-white" tabindex="0" role="region" aria-label="המגבלות של עוזר ה-AI">
          <table class="w-full min-w-[32rem] text-sm">
            <caption class="sr-only">המגבלות של עוזר ה-AI בעורך של Formy: אורך הודעה, קבצים, עמודים, קצב, גודל הטופס, קישורים, חיבורים, משתתפים וסיסמה</caption>
            <thead>
              <tr class="border-b border-ink-200 bg-surface-sunken/60">
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">מגבלה</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">ערך</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in limitRows" :key="row.limit" class="border-b border-ink-100 last:border-0">
                <th scope="row" class="p-4 text-start align-top font-semibold text-ink-900">{{ row.limit }}</th>
                <td class="p-4 align-top leading-6 text-ink-700">{{ row.value }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p class="mt-6 leading-8 text-ink-700">
          כל מה שכלול בכל מסלול:
          <NuxtLink to="/pricing" class="font-semibold text-brand-700 underline underline-offset-4">מחירים ומכסות</NuxtLink>.
        </p>
      </div>
    </section>

    <section id="privacy" class="scroll-mt-24 border-y border-ink-100 bg-surface-sunken/50 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="afa-privacy-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="afa-privacy-heading" class="text-3xl font-bold text-ink-950">מה נשלח לספק ה-AI, ומה נשמר</h2>
        <ul class="mt-6 list-disc space-y-3 ps-6 marker:text-ink-400">
          <li v-for="point in privacyPoints" :key="point" class="leading-7 text-ink-700">{{ point }}</li>
        </ul>
        <p class="mt-6 leading-8 text-ink-700">
          הנוסח המחייב, כולל תקופות השמירה, נמצא במדיניות הפרטיות:
          <NuxtLink to="/privacy-policy#ai" class="font-semibold text-brand-700 underline underline-offset-4">מדיניות הפרטיות של Formy, סעיף בינה מלאכותית</NuxtLink>.
          מדיניות הספק:
          <a :href="openAiDataPolicyUrl" rel="noopener" class="font-semibold text-brand-700 underline underline-offset-4" dir="ltr">OpenAI: Data controls in the OpenAI platform</a>.
          כך Formy מטפלת במידע בטפסים עצמם:
          <NuxtLink to="/features/privacy-compliance" class="font-semibold text-brand-700 underline underline-offset-4">פרטיות בטפסים</NuxtLink>.
        </p>
      </div>
    </section>

    <section id="not" class="scroll-mt-24 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="afa-not-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="afa-not-heading" class="text-3xl font-bold text-ink-950">מה העוזר לא עושה</h2>
        <ul class="mt-6 list-disc space-y-3 ps-6 marker:text-ink-400">
          <li v-for="item in notSupported" :key="item" class="leading-7 text-ink-700">{{ item }}</li>
        </ul>
      </div>
    </section>

    <section id="compare" class="scroll-mt-24 border-y border-ink-100 bg-surface-sunken/50 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="afa-compare-heading">
      <div class="mx-auto max-w-7xl">
        <h2 id="afa-compare-heading" class="text-3xl font-bold text-ink-950">עריכת טופס קיים עם AI ב-Jotform, ‏Typeform, ‏Fillout, ‏Tally ו-Google Forms</h2>
        <p class="mt-4 max-w-3xl leading-8 text-ink-700">{{ comparisonNote }}</p>
        <div class="mt-8 overflow-x-auto rounded-lg border border-ink-200 bg-white" tabindex="0" role="region" aria-label="השוואה בין כלים">
          <table class="w-full min-w-[96rem] text-sm">
            <caption class="sr-only">עריכת טופס קיים עם AI: מה ה-AI עורך, מסמכים, הגדרות ואישור, נעילה, מסלולים, עברית ואימון מודלים, ב-Formy ובכלים אחרים לפי התיעוד שלהם</caption>
            <thead>
              <tr class="border-b border-ink-200 bg-surface-sunken/60">
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">כלי</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">עריכת טופס קיים בצ׳אט</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">מסמכים</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">הגדרות ופעולות, ואישור לפני שינוי</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">נעילת חלק מהטופס מפני ה-AI</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">מסלולים ומכסה</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">עברית</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">אימון מודלים על המידע</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">מקור, נקרא ב-<time :datetime="comparisonReadAt">{{ comparisonReadLabel }}</time></th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in comparisonRows" :key="row.tool" class="border-b border-ink-100 last:border-0">
                <th scope="row" class="p-4 text-start align-top font-semibold text-ink-900"><bdi>{{ row.tool }}</bdi></th>
                <td class="p-4 align-top leading-6 text-ink-700">{{ row.edits }}</td>
                <td class="p-4 align-top leading-6 text-ink-700">{{ row.documents }}</td>
                <td class="p-4 align-top leading-6 text-ink-700">{{ row.operations }}</td>
                <td class="p-4 align-top leading-6 text-ink-700">{{ row.protect }}</td>
                <td class="p-4 align-top leading-6 text-ink-700">{{ row.plans }}</td>
                <td class="p-4 align-top leading-6 text-ink-700">{{ row.hebrew }}</td>
                <td class="p-4 align-top leading-6 text-ink-700">{{ row.training }}</td>
                <td class="p-4 align-top leading-6 text-ink-700">
                  <ul v-if="row.sources.length" class="space-y-1">
                    <li v-for="source in row.sources" :key="source.url">
                      <a :href="source.url" rel="noopener" class="text-brand-700 underline underline-offset-4" dir="ltr">{{ source.label }}</a>
                    </li>
                  </ul>
                  <span v-else>העמוד הזה</span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </section>

    <section id="faq" class="scroll-mt-24 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="afa-faq-heading">
      <div class="mx-auto max-w-3xl">
        <h2 id="afa-faq-heading" class="text-3xl font-bold text-ink-950">שאלות נפוצות על עוזר ה-AI בעורך</h2>
        <div class="mt-8 divide-y divide-ink-200">
          <div v-for="item in faqItems" :key="item.question" class="py-5">
            <h3 class="text-lg font-bold text-ink-950">{{ item.question }}</h3>
            <p class="mt-2 leading-8 text-ink-700">{{ item.answer }}</p>
          </div>
        </div>
      </div>
    </section>

    <section id="about-page" class="scroll-mt-24 border-t border-ink-100 bg-white px-5 py-12 sm:px-6 lg:px-10" aria-labelledby="afa-about-heading">
      <div class="mx-auto max-w-4xl rounded-lg border border-ink-100 bg-surface-muted p-6">
        <h2 id="afa-about-heading" class="text-lg font-bold text-ink-950">מי כתב את העמוד ואיך הוא נבדק</h2>
        <p class="mt-3 text-sm leading-7 text-ink-700">
          נכתב על ידי
          <NuxtLink
            v-if="authorPath"
            :to="authorPath"
            rel="author"
            class="font-semibold text-brand-700 underline"
          >{{ author.name }}</NuxtLink>
          <span v-else class="font-semibold">{{ author.name }}</span>,
          {{ author.role }}. שמות הכפתורים והכרטיסים, המגבלות והמסלולים בעמוד נלקחו מהקוד של Formy ומהגדרות המסלולים ב-formy.co.il, כפי שנבדקו ב-{{ verifiedLabel }}, והמידע על כלים אחרים מהתיעוד שלהם, כפי שנקרא ב-{{ comparisonReadLabel }}.
        </p>
        <ContentProvenanceNote :last-verified="verifiedAt" class="mt-3 text-ink-700" />
        <p class="mt-3 text-sm leading-7 text-ink-700">
          מצאתם משהו שכבר לא נכון? כתבו ל-<a href="mailto:support@formy.co.il" class="font-semibold text-brand-700 underline" dir="ltr">support@formy.co.il</a>.
        </p>
      </div>
    </section>

    <section class="border-t border-ink-100 bg-white px-5 py-12 sm:px-6 lg:px-10" aria-labelledby="afa-related-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="afa-related-heading" class="text-2xl font-bold text-ink-950">להמשך העבודה על הטופס</h2>
        <ul class="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <li v-for="related in relatedLinks" :key="related.to">
            <NuxtLink :to="related.to" class="inline-flex min-h-11 items-center font-semibold text-brand-700 underline underline-offset-4">
              {{ related.label }}
            </NuxtLink>
          </li>
        </ul>
      </div>
    </section>

    <section class="bg-ink-950 px-5 py-14 text-white sm:px-6 lg:px-10" aria-labelledby="afa-final-heading">
      <div class="mx-auto flex max-w-5xl flex-col items-start gap-6">
        <h2 id="afa-final-heading" class="text-3xl font-bold text-white">טופס שמשתנה במשפט, ושאתם מאשרים את מה שחשוב</h2>
        <p class="max-w-3xl leading-8 text-white/85">
          פותחים טופס בעורך, לוחצים ״עוזר AI״ וכותבים מה לשנות. העוזר כלול בכל המסלולים, כולל Free, במסגרת מכסת בקשות ה-AI החודשית.
        </p>
        <div class="flex flex-wrap gap-3">
          <NuxtLink :to="finalCta.to" data-testid="ai-form-assistant-start-final" class="inline-flex min-h-12 items-center justify-center rounded-lg bg-white px-6 py-3 font-bold text-ink-950 hover:bg-brand-50">
            {{ finalCta.label }}
          </NuxtLink>
          <NuxtLink :to="{ name: 'pricing', state: { ref: 'features_ai_form_assistant_final' } }" class="inline-flex min-h-12 items-center justify-center rounded-lg border border-white/50 px-6 py-3 font-bold text-white hover:bg-white/10">
            מחירים ומכסות AI בכל מסלול
          </NuxtLink>
        </div>
      </div>
    </section>
  </div>
</template>

<script setup>
import {
  ACTION_ROWS,
  AI_FORM_ASSISTANT_PATH,
  AI_FORM_ASSISTANT_PUBLISHED_AT,
  AI_FORM_ASSISTANT_VERIFIED_AT,
  AI_FORM_ASSISTANT_VERIFIED_LABEL,
  BOUNDARY_NOTE,
  COMPARISON_NOTE,
  COMPARISON_READ_AT,
  COMPARISON_READ_LABEL,
  COMPARISON_ROWS,
  CONFIRM_INTRO,
  CONFIRM_NOTES,
  CONFIRM_ROWS,
  CONNECT_POINTS,
  COST_POINTS,
  DOCUMENT_CAVEATS,
  DOCUMENT_INTRO,
  DOCUMENT_POINTS,
  EMAIL_POINTS,
  EXAMPLE_LIST,
  FAQ_ITEMS,
  FIELD_SETTING_ROWS,
  KNOWLEDGE_POINTS,
  LIFECYCLE_POINTS,
  LIMIT_ROWS,
  LINK_POINTS,
  NOT_SUPPORTED,
  OPENAI_DATA_POLICY_URL,
  PAGE,
  PLAN_ROWS,
  PRIVACY_POINTS,
  PROTECT_POINTS,
  QUICK_FACTS,
  RECEIPT_POINTS,
  RELATED_LINKS,
  SECTION_NAV,
  SETTINGS_INTRO,
  SETTINGS_POINTS,
  SETTINGS_ROWS,
  SETUP_NOTES,
  SETUP_STEPS,
  SIGNING_POINTS,
  USE_CASES,
  WHAT_INTRO,
} from '~/data/seo/ai-form-assistant.js'
import HelpArticleCallout from '~/components/pages/help/HelpArticleCallout.vue'
import HowToVideoEmbed from '~/components/pages/videos/HowToVideoEmbed.vue'
import { TOMER_GAL, authorPersonJsonLd } from '~/data/authors.js'
import { INDEXABLE_STATIC_MARKETING_PATHS } from '~/lib/seo/indexability-contract.js'
import ContentProvenanceNote from '~/components/global/ContentProvenanceNote.vue'

definePageMeta({
  middleware: ['root-redirect', 'self-hosted'],
})

defineRouteRules({
  swr: 3600,
})

const runtimeConfig = useRuntimeConfig()
const { isAuthenticated, isLocalActorMode } = useCurrentActor()
const shouldGoDashboard = useMarketingCtaAuth({ isAuthenticated, isLocalActorMode })
const appName = computed(() => runtimeConfig.public.appName || 'Formy')
const seoOrigin = computed(() => String(runtimeConfig.public.appUrl || '').replace(/\/$/, ''))
const canonicalUrl = computed(() => (seoOrigin.value ? `${seoOrigin.value}${AI_FORM_ASSISTANT_PATH}` : AI_FORM_ASSISTANT_PATH))
const publicAssetUrl = usePublicAssetUrl()

// The byline's person is the site's one author record (data/authors.js). The
// author page is linked, here and in the Person node, only while it is live.
const author = TOMER_GAL
const authorPath = INDEXABLE_STATIC_MARKETING_PATHS.includes(author.path) ? author.path : null

const page = PAGE
const verifiedAt = AI_FORM_ASSISTANT_VERIFIED_AT
const verifiedLabel = AI_FORM_ASSISTANT_VERIFIED_LABEL
const comparisonReadAt = COMPARISON_READ_AT
const comparisonReadLabel = COMPARISON_READ_LABEL
const quickFacts = QUICK_FACTS
const sectionNav = SECTION_NAV
const whatIntro = WHAT_INTRO
const actionRows = ACTION_ROWS
const boundaryNote = BOUNDARY_NOTE
const setupSteps = SETUP_STEPS
const setupNotes = SETUP_NOTES
const examplePrompts = EXAMPLE_LIST
const confirmIntro = CONFIRM_INTRO
const confirmRows = CONFIRM_ROWS
const confirmNotes = CONFIRM_NOTES
const documentIntro = DOCUMENT_INTRO
const documentPoints = DOCUMENT_POINTS
const documentCaveats = DOCUMENT_CAVEATS
const protectPoints = PROTECT_POINTS
const linkPoints = LINK_POINTS
const signingPoints = SIGNING_POINTS
const connectPoints = CONNECT_POINTS
const lifecyclePoints = LIFECYCLE_POINTS
const emailPoints = EMAIL_POINTS
const settingsIntro = SETTINGS_INTRO
const settingsRows = SETTINGS_ROWS
const fieldSettingRows = FIELD_SETTING_ROWS
const settingsPoints = SETTINGS_POINTS
const receiptPoints = RECEIPT_POINTS
const knowledgePoints = KNOWLEDGE_POINTS
const useCases = USE_CASES
const planRows = PLAN_ROWS
const costPoints = COST_POINTS
const limitRows = LIMIT_ROWS
const privacyPoints = PRIVACY_POINTS
const openAiDataPolicyUrl = OPENAI_DATA_POLICY_URL
const notSupported = NOT_SUPPORTED
const comparisonNote = COMPARISON_NOTE
const comparisonRows = COMPARISON_ROWS
const faqItems = FAQ_ITEMS
const relatedLinks = RELATED_LINKS

const isSelfHosted = computed(() => !!useFeatureFlag('self_hosted', false) && !useFeatureFlag('allow_public_registration', false))
const ctaFor = (ref) => {
  if (shouldGoDashboard.value) {
    return { to: { name: 'forms-create', query: { ref } }, label: 'יצירת טופס חדש' }
  }
  if (isSelfHosted.value) {
    return { to: { name: 'login', query: { ref } }, label: 'כניסה לעורך הטפסים' }
  }
  return { to: { name: 'register', query: { ref } }, label: 'פתיחת חשבון ובניית טופס' }
}
const primaryCta = computed(() => ctaFor('features_ai_form_assistant'))
const finalCta = computed(() => ctaFor('features_ai_form_assistant_final'))

const seoTitle = computed(() => `${PAGE.title} | ${appName.value}`)

// The same Person node every guide's byline emits, so this page joins the
// site's graph for its author instead of describing him again.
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
    { name: PAGE.breadcrumb, url: AI_FORM_ASSISTANT_PATH },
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
      datePublished: AI_FORM_ASSISTANT_PUBLISHED_AT,
      dateModified: AI_FORM_ASSISTANT_VERIFIED_AT,
      author: authorJsonLd.value,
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
      name: 'איך משנים טופס קיים עם עוזר ה-AI בעורך של Formy',
      inLanguage: 'he-IL',
      step: SETUP_STEPS.map((step, index) => ({
        '@type': 'HowToStep',
        position: index + 1,
        name: step.name,
        text: step.text,
        url: `${canonicalUrl.value}#howto-step-${index + 1}`,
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
</script>
