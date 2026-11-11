<template>
  <div dir="rtl" class="min-h-full bg-surface text-ink-800">
    <!-- Hero -->
    <section
      class="relative overflow-hidden border-b border-ink-100 bg-gradient-to-b from-white to-surface-sunken/70 px-5 py-14 sm:px-6 sm:py-18 lg:px-10"
      aria-labelledby="price-quote-hero-heading"
    >
      <div class="mx-auto max-w-5xl">
        <nav aria-label="פירורי לחם" class="mb-6 text-sm text-ink-500">
          <ol class="flex flex-wrap items-center gap-2">
            <li><NuxtLink to="/" class="hover:text-brand-700">בית</NuxtLink></li>
            <li aria-hidden="true">/</li>
            <li><NuxtLink to="/tools" class="hover:text-brand-700">כלים ומחשבונים</NuxtLink></li>
            <li aria-hidden="true">/</li>
            <li aria-current="page" class="font-semibold text-ink-700">מחולל הצעת מחיר</li>
          </ol>
        </nav>

        <p class="text-sm font-semibold text-brand-700">כלי חינמי של Formy · מחולל הצעת מחיר</p>
        <h1
          id="price-quote-hero-heading"
          class="mt-4 text-3xl font-bold text-ink-950 sm:text-5xl lg:leading-tight"
        >
          מחולל הצעת מחיר חינם &mdash; בניית הצעת מחיר אונליין והורדה כ-PDF
        </h1>
        <p class="mt-6 max-w-2xl text-lg leading-8 text-ink-700">
          בנו הצעת מחיר מקצועית בעברית בלי Word, Excel או התקנה. מלאו פרטי עסק, לקוח ופריטים &mdash; <span class="font-semibold">המע״מ (18%), ההנחה והסכומים מחושבים אוטומטית</span> &mdash; וצפו בהצעה מתעצבת בזמן אמת. בלחיצה אחת מורידים <span class="font-semibold">PDF ממותג</span> מוכן לשליחה ללקוח. הכול רץ בדפדפן שלכם; שום פרט לא נשלח לשרת.
        </p>

        <!-- TLDR / answer-first (GEO / AI Overviews) -->
        <div
          id="tldr"
          class="mt-6 max-w-2xl rounded-lg border border-brand-100 bg-brand-50/40 p-4 text-sm leading-6 text-ink-800"
          aria-label="תקציר מהיר"
        >
          <p class="text-xs font-semibold uppercase tracking-wider text-brand-700">תקציר מהיר</p>
          <p class="mt-2">
            <strong class="font-semibold text-ink-900">מחולל הצעת מחיר</strong> הוא כלי חינמי בעברית ליצירת מסמך הצעת מחיר: ממלאים פרטי עסק, לקוח ופריטים, המערכת מחשבת סכום ביניים, הנחה, <strong class="font-semibold text-ink-900">מע״מ 18%</strong> (מוסיפה אותו למחירים, או מחלצת אותו ממחירים שכבר כוללים מע״מ) וסך הכול, ומורידים הצעת מחיר כ-PDF. הכלי רץ <strong class="font-semibold text-ink-900">בדפדפן בלבד</strong> &mdash; בלי הרשמה ובלי העלאה לשרת. לעבודה חוזרת עם לקוחות אפשר להגדיר בנפרד טופס וסבב חתימה. הפרטים וה-PDF מהמחולל אינם עוברים לתבנית.
          </p>
        </div>

        <div class="mt-8 flex flex-wrap items-center gap-3">
          <a
            href="#price-quote-generator"
            class="inline-flex min-h-12 items-center justify-center gap-2 rounded-lg bg-brand-gradient-strong px-6 py-3 text-base font-bold text-white shadow-glow-brand t-fast hover:brightness-105"
          >
            יצירת הצעת מחיר עכשיו
            <span class="iconify i-lucide:arrow-down h-4 w-4" aria-hidden="true" />
          </a>
          <NuxtLink
            ref="heroJourneyCta"
            to="/templates/price-quote-form-template"
            class="inline-flex min-h-12 items-center justify-center rounded-lg border border-ink-200 bg-white px-6 py-3 text-base font-semibold text-ink-800 t-fast hover:border-brand-300 hover:bg-brand-50/70 hover:no-underline"
          >
            תבנית להכנת הצעת מחיר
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
        <OwnerReviewNote class="mt-6 max-w-2xl text-sm leading-6 text-ink-600" />
      </div>
    </section>

    <!-- The tool -->
    <section class="px-5 py-10 sm:px-6 sm:py-12 lg:px-10" aria-labelledby="price-quote-tool-heading">
      <h2 id="price-quote-tool-heading" class="sr-only">מחולל הצעת המחיר</h2>
      <div class="mx-auto max-w-6xl">
        <ToolsPriceQuoteGenerator
          @result-ready="journey.record('tool_result_ready', { placement: 'tool', output_format: 'print' })"
          @print-requested="onQuotePrinted"
          @action-failed="onQuoteFailed"
        >
          <template #next-step>
            <ToolsSuccessBridge
              :visible="hasQuoteReady"
              test-id="price-quote-handoff"
              primary-test-id="price-quote-business-start"
              heading-id="price-quote-handoff-heading"
              status="ההצעה נפתחה להדפסה ולשמירה כקובץ PDF."
              heading="רוצים שהלקוח יאשר ויחתום אונליין?"
              body="ב-Formy הלקוח מקבל קישור אישי לאישור ההצעה או לחתימה עליה מהנייד, ואתם רואים מתי השלים. את טופס ההצעה ואת שלב הלקוח מגדירים פעם אחת בחשבון; הפרטים שמילאתם כאן לא מועברים."
              :steps="quoteHandoffSteps"
              steps-label="איך שולחים הצעה לאישור הלקוח"
              :primary="primaryCta"
              :secondary="{ to: '/features/quote-acceptance', label: 'איך הלקוח מאשר את ההצעה' }"
              note="ההמשך לבחירתכם: המחולל נשאר חינמי וללא הרשמה."
              :journey="{ tool_id: 'price_quote', workflow_id: 'prepare_quote', placement: 'post_export' }"
            />
          </template>
        </ToolsPriceQuoteGenerator>
      </div>
    </section>

    <!-- How it works -->
    <section
      id="how"
      class="scroll-mt-24 bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
      aria-labelledby="price-quote-how-heading"
    >
      <div class="mx-auto max-w-5xl">
        <p class="text-sm font-semibold text-brand-700">איך זה עובד</p>
        <h2 id="price-quote-how-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
          ארבעה שלבים מטופס ריק להצעת מחיר מוכנה
        </h2>
        <ol class="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          <li
            v-for="(step, index) in howToSteps"
            :key="step.title"
            class="rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
          >
            <span class="flex h-9 w-9 items-center justify-center rounded-full bg-brand-100 text-base font-bold text-brand-700">{{ index + 1 }}</span>
            <h3 class="mt-4 text-lg font-bold text-ink-950">{{ step.title }}</h3>
            <p class="mt-2 text-sm leading-6 text-ink-600">{{ step.text }}</p>
          </li>
        </ol>
      </div>
    </section>

    <!-- What a quote must include -->
    <section
      id="includes"
      class="scroll-mt-24 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
      aria-labelledby="price-quote-includes-heading"
    >
      <div class="mx-auto max-w-5xl">
        <p class="text-sm font-semibold text-brand-700">מה חייבת לכלול הצעת מחיר</p>
        <h2 id="price-quote-includes-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
          הפרטים שהופכים הצעת מחיר למקצועית
        </h2>
        <p class="mt-4 max-w-3xl text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
          המחולל ממלא את כל הפרטים האלה אוטומטית במבנה אחיד. כך נראית הצעת מחיר שלמה בישראל:
        </p>
        <div class="mt-10 grid gap-5 md:grid-cols-2">
          <div
            v-for="part in includeParts"
            :key="part.title"
            class="rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
          >
            <div class="flex items-center gap-3">
              <span class="inline-flex h-10 w-10 items-center justify-center rounded-md bg-brand-50 text-brand-700 ring-1 ring-brand-100" aria-hidden="true">
                <span :class="['iconify', part.icon, 'h-5 w-5']" />
              </span>
              <h3 class="text-lg font-bold text-ink-950">{{ part.title }}</h3>
            </div>
            <p class="mt-3 text-sm leading-7 text-ink-600">{{ part.text }}</p>
          </div>
        </div>
      </div>
    </section>

    <!-- VAT on a quote: add it, extract it, zero rate, exempt dealer -->
    <section
      id="vat"
      class="scroll-mt-24 border-t border-ink-100 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
      aria-labelledby="price-quote-vat-heading"
    >
      <div class="mx-auto max-w-5xl">
        <p class="text-sm font-semibold text-brand-700">מחשבון מע״מ בתוך המחולל</p>
        <h2 id="price-quote-vat-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
          מע״מ בהצעת מחיר: מוסיפים או מחלצים
        </h2>
        <p class="mt-4 max-w-3xl text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
          שיעור המע״מ הוא 18%, החל מ-1 בינואר 2025. לפי סעיף 2 לחוק מס ערך מוסף, השיעור נקבע בצו של שר האוצר. במחולל בוחרים אם המחירים שהזנתם הם לפני מע״מ או כוללים מע״מ, והוא מחשב את השאר.
        </p>
        <div class="mt-10 grid gap-5 md:grid-cols-2">
          <div
            v-for="vatCase in vatCases"
            :key="vatCase.title"
            class="rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
          >
            <h3 class="text-lg font-bold text-ink-950">{{ vatCase.title }}</h3>
            <p class="mt-3 text-sm leading-7 text-ink-600">{{ vatCase.text }}</p>
          </div>
        </div>
        <div class="mt-5 rounded-lg border border-brand-100 bg-brand-50/40 p-6">
          <h3 class="text-lg font-bold text-ink-950">אם השיעור עולה אחרי שהלקוח אישר</h3>
          <p class="mt-3 text-sm leading-7 text-ink-700">
            לפי סעיף 6 לחוק, אם שיעור המס הועלה אחרי שהוסכם על העסקה, העוסק רשאי לדרוש מהלקוח את המס הנוסף, אלא אם נקבע אחרת בהסכם. רוצים מחיר סופי שלא ישתנה? כתבו זאת בתנאי ההצעה.
          </p>
        </div>
        <h3 class="mt-10 text-lg font-bold text-ink-950">שיעור המע״מ לאורך השנים</h3>
        <ol class="mt-4 grid gap-3">
          <li
            v-for="period in vatRateHistory"
            :key="period.span"
            class="flex flex-col gap-1 rounded-lg border border-ink-100 bg-white p-4 sm:flex-row sm:items-baseline sm:gap-5"
          >
            <span class="text-2xl font-bold tabular-nums text-ink-950">{{ period.rate }}</span>
            <div>
              <p class="text-sm font-semibold text-ink-800">{{ period.span }}</p>
              <p class="mt-1 text-sm leading-6 text-ink-600">{{ period.order }}</p>
            </div>
          </li>
        </ol>
        <p class="mt-6 max-w-3xl text-sm leading-7 text-ink-500">
          מקורות: <a :href="VAT_LAW_URL" target="_blank" rel="noopener nofollow" class="font-medium text-brand-700 underline">חוק מס ערך מוסף, התשל״ו-1975</a>, סעיפים 2, 6, 30 ו-31 (נוסח משולב לא רשמי באתר נבו, עדכני ל-13.7.2026; נקרא ב-5.11.2026); רשות המסים, <a :href="VAT_HISTORY_URL" target="_blank" rel="noopener nofollow" class="font-medium text-brand-700 underline">היסטוריית שיעורי מס ערך מוסף</a> (עודכן 26.12.2024; נקרא ב-5.11.2026); ושני הצווים שלמעלה. נבדק לאחרונה ב-5 בנובמבר 2026. החישוב נועד להצעת מחיר ואינו ייעוץ מס.
        </p>
      </div>
    </section>

    <!-- Use cases -->
    <section
      id="uses"
      class="scroll-mt-24 bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
      aria-labelledby="price-quote-uses-heading"
    >
      <div class="mx-auto max-w-5xl">
        <p class="text-sm font-semibold text-brand-700">למי זה מתאים</p>
        <h2 id="price-quote-uses-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
          הצעת מחיר אחת &mdash; לכל סוג עסק
        </h2>
        <ul class="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          <li
            v-for="useCase in useCases"
            :key="useCase.title"
            class="rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
          >
            <div class="inline-flex h-10 w-10 items-center justify-center rounded-md bg-brand-50 text-brand-700 ring-1 ring-brand-100" aria-hidden="true">
              <span :class="['iconify', useCase.icon, 'h-5 w-5']" />
            </div>
            <h3 class="mt-4 text-lg font-bold text-ink-950">{{ useCase.title }}</h3>
            <p class="mt-2 text-sm leading-6 text-ink-600">{{ useCase.text }}</p>
          </li>
        </ul>
      </div>
    </section>

    <!-- Privacy -->
    <section
      id="privacy"
      class="scroll-mt-24 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
      aria-labelledby="price-quote-privacy-heading"
    >
      <div class="mx-auto max-w-5xl grid gap-8 lg:grid-cols-2 lg:items-center">
        <div>
          <p class="text-sm font-semibold text-brand-700">פרטיות</p>
          <h2 id="price-quote-privacy-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
            ההצעה נבנית אצלכם בדפדפן &mdash; לא עולה לשום שרת
          </h2>
          <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
            כל החישוב והפקת ה-PDF מתבצעים מקומית במכשיר שלכם. פרטי העסק שלכם נשמרים בדפדפן בלבד (אחסון מקומי) כדי שלא תצטרכו למלא אותם שוב &mdash; אנחנו לא שומרים, לא מעלים ולא דורשים הרשמה. סגרתם את הדף &mdash; לא נשאר אצלנו זכר להצעה.
          </p>
        </div>
        <ul class="grid gap-3">
          <li
            v-for="point in privacyPoints"
            :key="point"
            class="flex items-start gap-3 rounded-lg border border-ink-100 bg-white p-4 text-sm leading-6 text-ink-700"
          >
            <span class="iconify i-lucide:shield-check mt-0.5 h-5 w-5 shrink-0 text-emerald-600" aria-hidden="true" />
            <span>{{ point }}</span>
          </li>
        </ul>
      </div>
    </section>

    <!-- A separately configured form workflow, not a PDF import -->
    <section
      id="collect"
      class="scroll-mt-24 bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
      aria-labelledby="price-quote-collect-heading"
    >
      <div class="mx-auto max-w-5xl">
        <p class="text-sm font-semibold text-brand-700">צעד אחד קדימה</p>
        <h2 id="price-quote-collect-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
          שולחים הצעות שוב ושוב? הפרידו בין הכנת ההצעה לחתימת הלקוח
        </h2>
        <p class="mt-4 max-w-3xl text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
          הורדת הקובץ אינה אישור של הלקוח. בתהליך נפרד ב-Formy העסק ממלא את פרטי ההצעה, ואז <strong>סבב חתימה שהגדרתם</strong> מפנה את ההגשה ללקוח. הלקוח מקבל קישור אישי לצפייה בפרטים ולפעולה שבחרתם &mdash; לא את טופס הכנת ההצעה שבו אפשר לערוך מחירים. <strong>שמירת ההצעה בטופס אינה חתימת הלקוח: הלקוח חותם או מאשר רק בקישור האישי של סבב החתימות.</strong>
        </p>
        <p class="mt-3 max-w-3xl text-sm leading-7 text-ink-600">
          זו הגדרה נפרדת בחשבון, לא ייבוא של ה-PDF: יש להזין ולבדוק את המחיר, את מה שכלול ואת התנאים בטופס. התבנית הקיימת אינה כוללת סבב חתימת לקוח; את המע״מ ואת הסה״כ היא מחשבת לבד.
        </p>
        <p class="mt-3 max-w-3xl text-sm leading-7 text-ink-600">
          מה הלקוח רואה בקישור, מה נספר במכסה ומה קורה אחרי שהוא מאשר, חותם או מבקש שינוי:
          <NuxtLink to="/features/quote-acceptance" class="font-semibold text-brand-700 underline underline-offset-4">אישור הצעת מחיר בחתימה דיגיטלית</NuxtLink>.
        </p>
        <div class="mt-8 grid gap-5 sm:grid-cols-3">
          <div
            v-for="item in collectValue"
            :key="item.title"
            class="rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
          >
            <div class="inline-flex h-10 w-10 items-center justify-center rounded-md bg-brand-50 text-brand-700 ring-1 ring-brand-100" aria-hidden="true">
              <span :class="['iconify', item.icon, 'h-5 w-5']" />
            </div>
            <h3 class="mt-4 text-base font-bold text-ink-950">{{ item.title }}</h3>
            <p class="mt-2 text-sm leading-6 text-ink-600">{{ item.text }}</p>
          </div>
        </div>
        <h3 class="mt-8 text-xl font-bold text-ink-950">מה מגדירים לפני ששולחים ללקוח?</h3>
        <ol class="mt-4 max-w-3xl list-decimal space-y-3 ps-6 text-sm leading-7 text-ink-700">
          <li>פותחים עותק של התבנית, מעדכנים את פרטי העסק ושומרים את הטופס. שדה ״מייל״ של הלקוח כבר מוגדר כחובה; בשלב הבא בוחרים אותו כנמען, ואליו יישלח הקישור האישי.</li>
          <li>בהגדרות סבב החתימה מפעילים סבב, מוסיפים שלב לקוח ומגדירים נמען מתוך שדה ״מייל״. בוחרים חתימה רק אם היא נדרשת; אישור בלי חתימה הוא פעולה נפרדת. שומרים את הסבב בנפרד.</li>
          <li>העסק ממלא הגשה חדשה עם פרטי הלקוח, מספר ההצעה, התוקף והסכומים שנבדקו. ללקוח מיועד הקישור האישי של הסבב, לא קישור טופס ההכנה.</li>
          <li>משלימים ניסיון עם נמען נפרד מבעל החשבון ובודקים את פעולת הלקוח ואת מצב הסבב. לתיעוד הסבב ב-PDF משאירים מופעל את צירוף אישור ההשלמה בהגדרות ה-PDF (ברירת המחדל) ובודקים את הקובץ שהופק.</li>
        </ol>
        <p class="mt-4 max-w-3xl text-sm leading-7 text-ink-700">
          תיעוד: אחרי החלטת הלקוח ה-PDF של ההצעה מופק מחדש ובסופו תעודה עם פרטי ההחלטה, גם כשרק הלקוח חותם בסבב, כל עוד צירוף התעודה מופעל בהגדרות ה-PDF (ברירת המחדל). מסלול ההדפסה בדפדפן אינו כולל את תעודת הסבב. את החלטת הלקוח ואת מצב הסבב בודקים במערכת.
        </p>
        <p class="mt-4 max-w-3xl text-sm leading-7 text-ink-600">
          לכל הצעה נוספת יוצרים הגשה חדשה עם נמען ונתונים משלה &mdash; לא משנים רשומה שכבר אושרה. תאריך תוקף כתוב בהצעה אינו מגדיר אוטומטית מועד פקיעה לקישור החתימה.
        </p>
        <div class="mt-8 flex flex-wrap items-center gap-3">
          <NuxtLink
            ref="collectJourneyCta"
            :to="primaryCta.to"
            class="inline-flex min-h-12 items-center justify-center gap-2 rounded-lg bg-brand-gradient-strong px-6 py-3 text-base font-bold text-white shadow-glow-brand t-fast hover:brightness-105"
          >
            {{ primaryCta.label }}
            <span class="iconify i-lucide:arrow-left h-4 w-4" aria-hidden="true" />
          </NuxtLink>
          <NuxtLink
            to="/templates/price-quote-form-template"
            class="inline-flex min-h-12 items-center justify-center rounded-lg border border-ink-200 bg-white px-6 py-3 text-base font-semibold text-ink-800 t-fast hover:border-brand-300 hover:bg-brand-50/70 hover:no-underline"
          >
            צפייה בשדות התבנית לפני ההגדרה
          </NuxtLink>
        </div>
        <p class="mt-5 max-w-3xl text-xs leading-6 text-ink-500">
          המחולל נשאר חינמי וללא הרשמה. בחשבון Free יש טפסים ותגובות ללא חתימה ללא הגבלה, ו-5 מסמכים חתומים בחודש; סבב חתימה ממתין עשוי לשריין יחידה. מסמך נספר פעם אחת, לא לכל חותם. אישור הצעה אינו גבייה: התהליך המתואר אינו מפיק חשבונית, אינו מחייב מקדמה ואינו מעיד על תשלום או סליקה. אין באמור ייעוץ משפטי או חשבונאי.
        </p>
      </div>
    </section>

    <!-- Comparison -->
    <section
      id="comparison"
      class="scroll-mt-24 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
      aria-labelledby="price-quote-comparison-heading"
    >
      <div class="mx-auto max-w-5xl">
        <p class="text-sm font-semibold text-brand-700">מתי כל אחד מתאים</p>
        <h2 id="price-quote-comparison-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
          הורדת PDF מול הצעת מחיר כטופס Formy
        </h2>
        <div class="mt-8 overflow-x-auto" tabindex="0">
          <table class="w-full min-w-[34rem] border-collapse text-start text-sm">
            <thead>
              <tr class="border-b border-ink-200 text-ink-500">
                <th class="py-3 pe-4 text-start font-semibold">מה משווים</th>
                <th class="py-3 pe-4 text-start font-semibold">מחולל ה-PDF (כאן)</th>
                <th class="py-3 text-start font-semibold">הצעת מחיר כטופס Formy</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-ink-100 text-ink-700">
              <tr v-for="row in comparisonRows" :key="row.label">
                <td class="py-3 pe-4 font-medium text-ink-900">{{ row.label }}</td>
                <td class="py-3 pe-4">{{ row.maker }}</td>
                <td class="py-3">{{ row.form }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </section>

    <!-- Related guides & tools -->
    <section
      id="guides"
      class="scroll-mt-24 bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
      aria-labelledby="price-quote-guides-heading"
    >
      <div class="mx-auto max-w-5xl">
        <p class="text-sm font-semibold text-brand-700">להעמקה</p>
        <h2 id="price-quote-guides-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
          תבניות וכלים קשורים
        </h2>
        <ul class="mt-8 grid gap-4 sm:grid-cols-2">
          <li v-for="guide in relatedGuides" :key="guide.to">
            <NuxtLink
              :to="guide.to"
              class="flex h-full items-start gap-3 rounded-lg border border-ink-100 bg-white p-5 shadow-sm t-fast hover:border-brand-300 hover:no-underline hover:shadow-pop"
            >
              <span class="iconify i-lucide:arrow-up-left mt-0.5 h-5 w-5 shrink-0 text-brand-600" aria-hidden="true" />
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
      class="scroll-mt-24 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
      aria-labelledby="price-quote-faq-heading"
    >
      <div class="mx-auto max-w-3xl">
        <p class="text-sm font-semibold text-brand-700">שאלות נפוצות</p>
        <h2 id="price-quote-faq-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
          שאלות נפוצות על יצירת הצעת מחיר
        </h2>
        <dl class="mt-8 divide-y divide-ink-100">
          <div v-for="item in faqItems" :key="item.question" class="py-5">
            <dt class="text-lg font-semibold text-ink-950">{{ item.question }}</dt>
            <dd class="mt-2 text-base leading-8 text-ink-600">{{ item.answer }}</dd>
          </div>
        </dl>
      </div>
    </section>

    <ToolsBusinessNextStep slug="price-quote-generator" />
  </div>
</template>

<script setup>
const journey = useJourneyAnalytics('price_quote')
const heroJourneyCta = ref(null)
const collectJourneyCta = ref(null)
useJourneyCta(heroJourneyCta, { tool_id: 'price_quote', workflow_id: 'prepare_quote', placement: 'hero' })
useJourneyCta(collectJourneyCta, { tool_id: 'price_quote', workflow_id: 'prepare_quote', placement: 'collect_section' })

const hasQuoteReady = ref(false)
const quoteHandoffSteps = ['פותחים תבנית הצעת מחיר', 'מגדירים שלב לקוח בסבב', 'הלקוח מאשר או חותם']

// `print-requested` fires only once the browser accepted the print call; `result-ready`
// precedes it and can still be followed by a failure.
function onQuotePrinted() {
  hasQuoteReady.value = true
  journey.record('tool_print_requested', { placement: 'tool', output_format: 'print' })
}

function onQuoteFailed(reason) {
  hasQuoteReady.value = false
  journey.record('tool_action_failed', { placement: 'tool', blocked_reason: reason })
}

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
const canonicalUrl = computed(() => (seoOrigin.value ? `${seoOrigin.value}/tools/price-quote-generator` : '/tools/price-quote-generator'))
const ogImage = computed(() => (seoOrigin.value ? `${seoOrigin.value}/img/social-preview.jpg` : '/img/social-preview.jpg'))

const isSelfHosted = computed(
  () => !!useFeatureFlag('self_hosted', false) && !useFeatureFlag('allow_public_registration', false)
)
const shouldGoDashboard = useMarketingCtaAuth({ isAuthenticated, isLocalActorMode })
const quoteTemplateQuery = { template: 'price-quote-form-template', ref: 'tools_price_quote_generator' }

const primaryCta = computed(() => {
  if (shouldGoDashboard.value) {
    return { to: { name: 'forms-create', query: quoteTemplateQuery }, label: 'פתיחת תבנית להגדרת התהליך' }
  }
  if (isSelfHosted.value) {
    return { to: { name: 'login', query: quoteTemplateQuery }, label: 'כניסה עם תבנית הצעת מחיר' }
  }
  return { to: { name: 'register', query: quoteTemplateQuery }, label: 'התחלה מתבנית הצעת מחיר' }
})

const lastUpdatedIso = '2026-11-05'

const seoTitle = computed(() => `מחולל הצעת מחיר חינם — יצירה אונליין והורדה כ-PDF | ${appName.value}`)
const seoDescription = 'מחולל הצעת מחיר חינם בעברית: מלאו פרטי עסק, לקוח ופריטים. המע״מ (18%) מתווסף למחירים או מחולץ מהם, ההנחה מחושבת, ומורידים הצעת מחיר כ-PDF. בלי הרשמה.'
const seoKeywords = 'מחולל הצעת מחיר, מחולל הצעות מחיר, בניית הצעת מחיר, יצירת הצעת מחיר, הכנת הצעת מחיר, מסמך הצעת מחיר, הצעת מחיר אונליין, הצעת מחיר חינם, הצעת מחיר עם מע״מ, הצעת מחיר PDF, מחולל הצעת מחיר בעברית, מחשבון מע״מ, חישוב מע״מ, חילוץ מע״מ, Formy'

const heroProof = [
  'חינם, בלי הרשמה',
  'הוספה וחילוץ מע״מ',
  'תמיכה בעוסק פטור',
  'הורדה כ-PDF',
  'רץ בדפדפן — בלי העלאה לשרת',
]

const howToSteps = [
  { title: 'מלאו פרטי עסק ולקוח', text: 'שם העסק, מספר עוסק או ח.פ, לוגו ופרטי קשר — ולצד השני, שם הלקוח. פרטי העסק נשמרים בדפדפן לפעם הבאה.' },
  { title: 'הוסיפו את פריטי ההצעה', text: 'לכל שורה: תיאור, כמות ומחיר ליחידה. סכום הביניים, ההנחה והמע״מ מתעדכנים אוטומטית.' },
  { title: 'הגדירו הנחה ומע״מ', text: 'הוסיפו הנחה בשקלים או באחוזים, סמנו אם אתם חייבים במע״מ (18%) או עוסק פטור, ובחרו אם המחירים שהזנתם הם לפני מע״מ או כוללים מע״מ.' },
  { title: 'הורידו כ-PDF ושלחו', text: 'לחצו "הורדה / הדפסה כ-PDF", בחרו "שמירה כ-PDF" כיעד, ושלחו ללקוח במייל או בוואטסאפ.' },
]

const includeParts = [
  { icon: 'i-lucide:building-2', title: 'פרטי העסק והלקוח', text: 'שם העסק, מספר עוסק או ח.פ ופרטי קשר, לצד שם הלקוח — כדי שברור מי שלח את ההצעה ולמי.' },
  { icon: 'i-lucide:hash', title: 'מספר הצעה ותאריך', text: 'מספר רץ ותאריך הוצאה מסדרים את המעקב אחרי ההצעות ומקלים על המרה להזמנה ולחשבונית בהמשך.' },
  { icon: 'i-lucide:calendar-clock', title: 'תוקף ההצעה', text: 'מומלץ לציין עד מתי ההצעה בתוקף (לרוב 14 עד 30 יום) כדי להגן על התמחור וליצור דחיפות מנומסת.' },
  { icon: 'i-lucide:list', title: 'פירוט פריטים', text: 'תיאור, כמות ומחיר ליחידה לכל פריט — כך הלקוח רואה בדיוק על מה הוא משלם.' },
  { icon: 'i-lucide:calculator', title: 'סכום ביניים, מע״מ וסך הכול', text: 'סכום לפני מע״מ, הנחה אם יש, מע״מ 18% (לעוסק מורשה) וסך הכול לתשלום — מחושבים אוטומטית.' },
  { icon: 'i-lucide:pen-line', title: 'תנאי תשלום וחתימה', text: 'תנאי תשלום (לדוגמה שוטף + 30 או מקדמה), הערות, ומקום לחתימת הצדדים לאישור ההצעה.' },
]

// Checked 2026-11-05 against the VAT Law on Nevo (sections 2, 6, 30 and 31), the Tax
// Authority's rate history (updated 26.12.2024) and the two rate orders in Reshumot.
// docs/seo/decision-log/2026-11-05-helpful-content-vat-merge.md
const VAT_LAW_URL = 'https://www.nevo.co.il/law_html/law00/72813.htm'
const VAT_HISTORY_URL = 'https://www.gov.il/he/pages/vat-history'

const vatCases = [
  { title: 'המחירים לפני מע״מ', text: 'המחולל מוסיף 18% על הסכום אחרי ההנחה. על 1,000 ₪ נוסף מע״מ של 180 ₪, וסך הכול 1,180 ₪.' },
  { title: 'המחירים כוללים מע״מ', text: 'המחולל מחלץ את המע״מ שכבר בתוך המחיר: הוא מחלק את הסכום אחרי ההנחה ב-1.18. מתוך 1,180 ₪, המחיר לפני מע״מ הוא 1,000 ₪ והמע״מ 180 ₪.' },
  { title: 'שיעור אפס (0%)', text: 'רק לעסקאות שמנויות בסעיף 30 לחוק, למשל מכירת טובין שהוגשה עליהם הצהרת יצוא, או שירות לתושב חוץ (עם חריגים). בוחרים 0%, והסכום לא משתנה. לא בטוחים שהעסקה בשיעור אפס? בדקו עם רואה החשבון.' },
  { title: 'עוסק פטור', text: 'עסקאות של עוסק פטור פטורות ממע״מ (סעיף 31 לחוק, למעט חריגים כמו מכירת מקרקעין). מבטלים את הסימון "חייב במע״מ", וההצעה מוצגת בלי מע״מ.' },
]

const vatRateHistory = [
  {
    rate: '17%',
    span: 'מ-1 באוקטובר 2015 עד 31 בדצמבר 2024',
    order: 'צו מס ערך מוסף (שיעור המס על עסקה ועל יבוא טובין) (תיקון), התשע״ה-2015: קובץ התקנות 7553, 10.9.2015, עמ׳ 1906.',
  },
  {
    rate: '18%',
    span: 'מ-1 בינואר 2025',
    order: 'צו מס ערך מוסף (שיעור המס על עסקה ועל יבוא טובין) (תיקון), התשפ״ד-2024: קובץ התקנות 11179, 28.2.2024, עמ׳ 1840.',
  },
]

const useCases = [
  { icon: 'i-lucide:laptop', title: 'עצמאים ופרילנסרים', text: 'מעצבים, מפתחים, יועצים ואנשי שיווק ששולחים הצעת מחיר לפני תחילת פרויקט.' },
  { icon: 'i-lucide:hammer', title: 'קבלנים ובעלי מקצוע', text: 'שיפוצניקים, חשמלאים, אינסטלטורים ובעלי מלאכה שמתמחרים עבודה לפי פריטים.' },
  { icon: 'i-lucide:store', title: 'חנויות ועסקי מסחר', text: 'הצעת מחיר למכירת מוצרים בכמות, כולל הובלה והרכבה, לפני הזמנת רכש.' },
  { icon: 'i-lucide:briefcase', title: 'ספקי שירות', text: 'נותני שירות חודשי או חד-פעמי שצריכים הצעה ברורה עם פירוט וסכומים.' },
  { icon: 'i-lucide:users', title: 'סוכנויות וסטודיו', text: 'סוכנויות פרסום, סטודיו לעיצוב ומשרדים שמגישים הצעות מפורטות ללקוחות.' },
  { icon: 'i-lucide:heart-handshake', title: 'עמותות וועדי בית', text: 'גופים שצריכים להציג הצעת מחיר מסודרת לפני התקשרות עם ספק.' },
]

const privacyPoints = [
  'החישוב והפקת ה-PDF מתבצעים בדפדפן — בלי העלאה לשרת.',
  'פרטי העסק נשמרים באחסון המקומי של הדפדפן בלבד.',
  'אין הרשמה, אין מסירת אימייל ואין התקנת תוכנה.',
  'אנחנו לא שומרים את ההצעה, הפריטים או הסכומים אצלנו.',
]

const collectValue = [
  { icon: 'i-lucide:file-text', title: 'העסק מכין את ההצעה', text: 'מזינים את המחיר ואת התנאים ובודקים את המע״מ ואת הסה״כ שחושבו. שמירת ההצעה אינה אישור הלקוח.' },
  { icon: 'i-lucide:file-signature', title: 'הלקוח פועל בנפרד', text: 'בשלב הלקוח שהוגדר בסבב מוצגים פרטי ההגשה לצפייה. הלקוח מבצע את פעולת האישור או החתימה שנבחרה.' },
  { icon: 'i-lucide:eye', title: 'בודקים את מצב הסבב', text: 'מבחינים בין הזמנה שנשלחה, קישור שנפתח ופעולת לקוח שהושלמה. פתיחה או חתימת ספק אינן השלמת הלקוח.' },
]

const comparisonRows = [
  { label: 'מה מקבלים', maker: 'מסמך PDF מעוצב ומוכן לשליחה', form: 'טופס נפרד שמגדירים בחשבון; אין העברת פרטים או PDF מהמחולל' },
  { label: 'אישור הלקוח', maker: 'אינו נאסף במחולל', form: 'מחייב הוספת שלב לקוח בסבב החתימות; שמירת ההצעה אינה מספיקה' },
  { label: 'מעקב אחרי פתיחה ואישור', maker: 'אין', form: 'מצבי המשתתף והסבב, לאחר הגדרתם' },
  { label: 'חישוב סכומים ומע״מ', maker: 'מחושב כאן, מסמך סטטי', form: 'המע״מ והסה״כ מחושבים בטופס; בודקים את המחיר, את סוג הלקוח ואת שיעור המע״מ' },
  { label: 'שליחה ללקוח', maker: 'ידנית במייל או בוואטסאפ', form: 'הזמנה אישית מהסבב שהוגדר, לא טופס ההכנה' },
  { label: 'גביית תשלום וחשבוניות', maker: 'נפרד, מחוץ לכלי', form: 'אינן חלק מתהליך האישור המתואר' },
]

const relatedGuides = [
  { to: '/templates/price-quote-form-template', title: 'תבנית הצעת מחיר דיגיטלית', text: 'תבנית מוכנה בעברית: המע״מ והסה״כ מחושבים לבד, ייצוא PDF, ואחרי שמוסיפים סבב חתימות הלקוח חותם על ההצעה בקישור אישי.' },
  { to: '/features/calculated-fields', title: 'מע״מ שמחושב בתוך הטופס', text: 'שדה מחושב בטופס של Formy מוסיף מע״מ לסכום או מוציא אותו ממנו בזמן המילוי, ושומר את התוצאה עם כל תגובה. בכל המסלולים.' },
  { to: '/templates/product-inquiry-and-quote-request-form-template', title: 'טופס בקשת הצעת מחיר', text: 'בצד השני של העסקה — טופס לאיסוף בקשות להצעת מחיר מלקוחות.' },
  { to: '/blog/digital-stamp-guide#stamp-maker', title: 'מחולל חותמת דיגיטלית', text: 'עצבו חותמת חברה או עוסק מורשה והוסיפו אותה למסמך, לחשבונית או להצעה.' },
  { to: '/tools/signature-maker', title: 'מחולל חתימה גרפית', text: 'צרו חתימה בכתב יד או בהקלדה והורידו אותה כ-PNG שקוף להדבקה על מסמך.' },
]

const faqItems = [
  {
    question: 'איך יוצרים הצעת מחיר בחינם?',
    answer: 'במחולל למעלה: ממלאים את פרטי העסק והלקוח, מוסיפים פריטים עם כמות ומחיר, מגדירים הנחה ומע״מ אם צריך, ולוחצים "הורדה / הדפסה כ-PDF". מקבלים הצעת מחיר מקצועית בלי עלות, בלי הרשמה ובלי תוכנה.',
  },
  {
    question: 'מה צריך לכלול בהצעת מחיר?',
    answer: 'הצעת מחיר כוללת בדרך כלל את פרטי העסק והלקוח, מספר הצעה ותאריך, תוקף ההצעה, פירוט פריטים עם כמות ומחיר ליחידה, סכום ביניים, הנחה אם יש, מע״מ, סך הכול לתשלום, תנאי תשלום ומקום לחתימה. המחולל ממלא את כל אלה אוטומטית.',
  },
  {
    question: 'איך מחשבים מע״מ בהצעת מחיר?',
    answer: 'עוסק מורשה מוסיף מע״מ בשיעור 18% (החל מ-1 בינואר 2025) על הסכום אחרי ההנחה, ומציג אותו בנפרד: על 1,000 ₪ נוסף מע״מ של 180 ₪, וסך הכול 1,180 ₪. המחולל עושה זאת אוטומטית. עוסק פטור אינו גובה מע״מ, ואז מבטלים את הסימון "חייב במע״מ".',
  },
  {
    question: 'איך מחלצים מע״מ ממחיר שכבר כולל מע״מ?',
    answer: 'מחלקים את המחיר ב-1.18, כלומר 1 ועוד שיעור המע״מ: מתוך 1,180 ₪, המחיר לפני מע״מ הוא 1,000 ₪ והמע״מ 180 ₪. במחולל בוחרים "כוללים מע״מ" תחת "המחירים שהזנתם", והוא מחלץ את המע״מ מסכום ההצעה אחרי ההנחה.',
  },
  {
    question: 'כמה זמן הצעת מחיר בתוקף?',
    answer: 'אין חובה חוקית אחידה, אבל נהוג לציין תוקף מפורש — לרוב 14 עד 30 יום. ציון תוקף מגן עליכם מפני שינויי מחיר ויוצר דחיפות מנומסת אצל הלקוח. במחולל יש שדה "בתוקף עד" שמופיע על ההצעה.',
  },
  {
    question: 'האם הצעת מחיר היא חשבונית?',
    answer: 'לא. הכלי מפיק הצעת מחיר בלבד, לא חשבונית, קבלה או אישור תשלום. הפקת מסמכים חשבונאיים והטיפול בתשלום נעשים בנפרד במערכת המתאימה לעסק שלכם.',
  },
  {
    question: 'האם הפרטים שלי נשמרים אצלכם?',
    answer: 'לא. כל החישוב והפקת ה-PDF מתבצעים בדפדפן שלכם. פרטי העסק נשמרים באחסון המקומי של הדפדפן בלבד, כדי שלא תצטרכו למלא אותם שוב — אנחנו לא מעלים ולא שומרים את ההצעה אצלנו.',
  },
  {
    question: 'אפשר להוסיף לוגו וחותמת להצעה?',
    answer: 'אפשר להעלות לוגו והוא יופיע בראש ההצעה. מחולל החותמת הוא כלי נפרד ליצירת תמונה; התמונה אינה מוכנסת להצעה אוטומטית ואינה חתימה או אישור של הלקוח.',
  },
  {
    question: 'מה ההבדל בין הורדת PDF לשליחת הצעה כטופס?',
    answer: 'המחולל מפיק PDF בחינם, בלי חשבון ובלי לאסוף אישור. בחשבון אפשר להגדיר טופס נפרד וסבב חתימת לקוח: העסק מזין ובודק את ההצעה, והלקוח מקבל הזמנה אישית לצפייה ולפעולה. שמירת ההצעה בטופס אינה אישור הלקוח; הלקוח חותם או מאשר רק בסבב. הפרטים וה-PDF מהמחולל אינם עוברים לתבנית, ואישור אינו מפעיל גבייה או הפקת חשבונית.',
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
  ogImageAlt: () => `${appName.value} — מחולל הצעת מחיר חינם בעברית`,
  twitterCard: 'summary_large_image',
  twitterTitle: seoTitle,
  twitterDescription: seoDescription,
  twitterImage: ogImage,
  breadcrumbs: [
    { name: 'בית', url: '/' },
    { name: 'כלים ומחשבונים', url: '/tools' },
    { name: 'מחולל הצעת מחיר', url: '/tools/price-quote-generator' },
  ],
})

useHead({
  script: [
    {
      type: 'application/ld+json',
      key: 'price-quote-webpage-jsonld',
      innerHTML: computed(() => JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'WebPage',
        '@id': `${canonicalUrl.value}#webpage`,
        url: canonicalUrl.value,
        name: seoTitle.value,
        description: seoDescription,
        headline: 'מחולל הצעת מחיר חינם — בניית הצעת מחיר אונליין והורדה כ-PDF',
        inLanguage: 'he-IL',
        datePublished: '2026-06-28',
        dateModified: lastUpdatedIso,
        isPartOf: seoOrigin.value ? { '@id': `${seoOrigin.value}/#website` } : undefined,
        publisher: seoOrigin.value ? { '@id': `${seoOrigin.value}/#organization` } : undefined,
        primaryImageOfPage: {
          '@type': 'ImageObject',
          url: ogImage.value,
          width: 1200,
          height: 630,
        },
        about: [
          { '@type': 'Thing', name: 'מחולל הצעת מחיר' },
          { '@type': 'Thing', name: 'הצעת מחיר' },
          { '@type': 'Thing', name: 'מע״מ' },
        ],
        mainEntity: { '@id': `${canonicalUrl.value}#app` },
      })),
    },
    {
      type: 'application/ld+json',
      key: 'price-quote-app-jsonld',
      innerHTML: computed(() => JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'WebApplication',
        '@id': `${canonicalUrl.value}#app`,
        name: 'מחולל הצעת מחיר של Formy',
        applicationCategory: 'BusinessApplication',
        applicationSubCategory: 'Price Quote Generator',
        operatingSystem: 'Web',
        browserRequirements: 'Requires JavaScript. Runs in any modern browser.',
        inLanguage: 'he-IL',
        url: canonicalUrl.value,
        description: seoDescription,
        featureList: [
          'מילוי פרטי עסק, לקוח ופריטים',
          'חישוב אוטומטי של סכום ביניים, הנחה ומע״מ',
          'הוספת מע״מ למחירים או חילוץ מע״מ ממחירים שכוללים מע״מ',
          'תמיכה בעוסק מורשה (18% מע״מ), בשיעור אפס ובעוסק פטור (ללא מע״מ)',
          'הנחה בשקלים או באחוזים',
          'תצוגה מקדימה בזמן אמת',
          'העלאת לוגו ושמירת פרטי העסק בדפדפן',
          'הורדה והדפסה כ-PDF',
          'עיבוד מקומי בדפדפן ללא העלאה לשרת',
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
      key: 'price-quote-howto-jsonld',
      innerHTML: computed(() => JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'HowTo',
        '@id': `${canonicalUrl.value}#howto`,
        name: 'איך יוצרים הצעת מחיר חינם',
        description: 'בניית הצעת מחיר מקצועית במחולל החינמי של Formy והורדתה כקובץ PDF.',
        inLanguage: 'he-IL',
        totalTime: 'PT3M',
        tool: [{ '@type': 'HowToTool', name: 'מחולל הצעת המחיר של Formy' }],
        step: howToSteps.map((step, index) => ({
          '@type': 'HowToStep',
          position: index + 1,
          name: step.title,
          text: step.text,
          url: `${canonicalUrl.value}#how`,
        })),
      })),
    },
    {
      type: 'application/ld+json',
      key: 'price-quote-faq-jsonld',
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
