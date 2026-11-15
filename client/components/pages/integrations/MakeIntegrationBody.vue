<template>
  <article
    dir="rtl"
    class="integration-article mt-6 space-y-8 text-ink-700 leading-7"
  >
    <div class="space-y-4 text-base">
      <p>
        ל-Formy יש כרטיס Make מובנה בלשונית האינטגרציות, והוא זמין כבר במסלול
        Free. החיבור נעשה מול מודול
        <span dir="ltr" class="font-mono text-sm">Custom webhook</span>
        ב-Make: מעתיקים ממנו כתובת, מדביקים אותה ב-Formy, וכל תגובה חדשה נשלחת
        לתרחיש ברגע שהיא מתקבלת — בלי סקרים תקופתיים ובלי קוד.
      </p>
      <p>
        שליחה מוצלחת מ-Formy אינה הוכחה שהתהליך ב-Make הסתיים כשורה. Formy
        מדווחת שהפנייה נשלחה ומתעדת אותה, אבל מה שקרה אחרי זה — מיפוי, הרשאות
        בשירות היעד, שגיאה באמצע התרחיש — נבדק ב-Make ובמערכת היעד עצמה.
      </p>
      <p>
        מה Formy שולחת לכלי האוטומציה, ואיך בודקים שהפעולה הושלמה ביעד, מוסבר בעמוד
        <NuxtLink to="/features/zapier-make-integration" class="font-medium text-brand-700 underline">
          אוטומציה לטפסים עם Make, Zapier ו-n8n
        </NuxtLink>.
      </p>
    </div>

    <section aria-labelledby="make-benefits-heading" class="space-y-4">
      <h2
        id="make-benefits-heading"
        class="text-2xl font-semibold tracking-tight text-ink-900"
      >
        למה לחבר טופס ל-Make?
      </h2>
      <ul class="grid gap-4 sm:grid-cols-2">
        <li class="flex items-start gap-3 rounded-xl border border-ink-100 bg-white p-4 shadow-sm">
          <UIcon name="i-heroicons-bolt" class="mt-1 h-5 w-5 flex-shrink-0 text-brand-600" />
          <div>
            <p class="font-semibold text-ink-900">הפעלה מיידית</p>
            <p class="mt-1 text-sm text-ink-600">
              התרחיש מופעל כשהתגובה מתקבלת, לא בבדיקה תקופתית. אין השהיה של
              רבע שעה בין מילוי הטופס לפעולה הראשונה.
            </p>
          </div>
        </li>
        <li class="flex items-start gap-3 rounded-xl border border-ink-100 bg-white p-4 shadow-sm">
          <UIcon name="i-heroicons-squares-2x2" class="mt-1 h-5 w-5 flex-shrink-0 text-brand-600" />
          <div>
            <p class="font-semibold text-ink-900">מיפוי לפי שדה</p>
            <p class="mt-1 text-sm text-ink-600">
              כל תשובה מגיעה עם המזהה של השדה, השם שלו והסוג שלו, כך ששינוי
              כותרת בטופס אינו שובר מיפוי קיים בתרחיש.
            </p>
          </div>
        </li>
        <li class="flex items-start gap-3 rounded-xl border border-ink-100 bg-white p-4 shadow-sm">
          <UIcon name="i-heroicons-sparkles" class="mt-1 h-5 w-5 flex-shrink-0 text-brand-600" />
          <div>
            <p class="font-semibold text-ink-900">עיבוד בבינה מלאכותית</p>
            <p class="mt-1 text-sm text-ink-600">
              ב-Make יש מודולים ל-Anthropic Claude, ל-OpenAI ולשירותים נוספים,
              כך שאפשר לסכם פנייה, לסווג אותה או לנסח תשובה לפני ההמשך.
            </p>
          </div>
        </li>
        <li class="flex items-start gap-3 rounded-xl border border-ink-100 bg-white p-4 shadow-sm">
          <UIcon name="i-heroicons-adjustments-horizontal" class="mt-1 h-5 w-5 flex-shrink-0 text-brand-600" />
          <div>
            <p class="font-semibold text-ink-900">שליטה מתוך Formy</p>
            <p class="mt-1 text-sm text-ink-600">
              החיבור מופיע כשורת אינטגרציה רגילה: אפשר לכבות אותו, למחוק אותו
              ולראות את היסטוריית השליחות בלי להיכנס ל-Make.
            </p>
          </div>
        </li>
      </ul>
    </section>

    <section aria-labelledby="make-steps-heading" class="space-y-4">
      <h2
        id="make-steps-heading"
        class="text-2xl font-semibold tracking-tight text-ink-900"
      >
        איך מחברים טופס Formy ל-Make
      </h2>

      <ol class="space-y-5">
        <li class="rounded-xl border border-ink-100 bg-white p-5 shadow-sm">
          <p class="flex items-baseline gap-3">
            <span class="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-brand-50 text-sm font-semibold text-brand-700">
              1
            </span>
            <span class="font-semibold text-ink-900">צרו את ה-Webhook ב-Make</span>
          </p>
          <p class="mt-2 ms-10 text-ink-600">
            פתחו תרחיש חדש ב-Make והוסיפו את המודול
            <span dir="ltr" class="font-mono text-sm">Webhooks › Custom webhook</span>.
            לחצו על <span dir="ltr" class="font-mono text-sm">Add</span>, תנו
            ל-Webhook שם שתזהו אחר כך, ושמרו. Make תציג כתובת שמתחילה
            ב-<span dir="ltr" class="font-mono text-sm">https://hook</span>.
          </p>
        </li>

        <li class="rounded-xl border border-ink-100 bg-white p-5 shadow-sm">
          <p class="flex items-baseline gap-3">
            <span class="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-brand-50 text-sm font-semibold text-brand-700">
              2
            </span>
            <span class="font-semibold text-ink-900">הדביקו את הכתובת ב-Formy</span>
          </p>
          <p class="mt-2 ms-10 text-ink-600">
            היכנסו ל<NuxtLink to="/home" class="font-medium text-brand-600 hover:text-brand-700">הטפסים שלי של Formy</NuxtLink>,
            פתחו את הטופס, עברו ללשונית
            <span class="font-medium text-ink-900">אינטגרציות</span>
            ובחרו <span class="font-medium text-ink-900">Make</span> באזור
            האוטומציה. הדביקו את הכתובת בשדה
            <span class="font-medium text-ink-900">כתובת ה-Webhook מ-Make</span>
            ושמרו.
          </p>
        </li>

        <li class="rounded-xl border border-ink-100 bg-white p-5 shadow-sm">
          <p class="flex items-baseline gap-3">
            <span class="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-brand-50 text-sm font-semibold text-brand-700">
              3
            </span>
            <span class="font-semibold text-ink-900">שלחו תגובת בדיקה</span>
          </p>
          <p class="mt-2 ms-10 text-ink-600">
            ב-Make לחצו על
            <span dir="ltr" class="font-mono text-sm">Detect new values</span>
            ומלאו את הטופס פעם אחת עם נתונים סינתטיים. בלי הפנייה הזו Make
            אינה מכירה את מבנה הנתונים, ורשימת השדות למיפוי תישאר ריקה.
          </p>
        </li>

        <li class="rounded-xl border border-ink-100 bg-white p-5 shadow-sm">
          <p class="flex items-baseline gap-3">
            <span class="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-brand-50 text-sm font-semibold text-brand-700">
              4
            </span>
            <span class="font-semibold text-ink-900">מפו את השדות</span>
          </p>
          <p class="mt-2 ms-10 text-ink-600">
            התשובות יושבות תחת
            <span dir="ltr" class="font-mono text-sm">data</span>, לפי מזהה
            השדה, וכל אחת מחזיקה
            <span dir="ltr" class="font-mono text-sm">value</span> (הערך),
            <span dir="ltr" class="font-mono text-sm">name</span> (כותרת השדה)
            ו-<span dir="ltr" class="font-mono text-sm">type</span> (סוג השדה).
            מפו תמיד את <span dir="ltr" class="font-mono text-sm">value</span>,
            ולא את הכותרת המוצגת.
          </p>
        </li>

        <li class="rounded-xl border border-ink-100 bg-white p-5 shadow-sm">
          <p class="flex items-baseline gap-3">
            <span class="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-brand-50 text-sm font-semibold text-brand-700">
              5
            </span>
            <span class="font-semibold text-ink-900">הוסיפו את שירות היעד</span>
          </p>
          <p class="mt-2 ms-10 text-ink-600">
            חברו את המודול הבא בתרחיש — CRM, גיליון, שליחת הודעה או מודול
            בינה מלאכותית — והריצו את התרחיש פעם אחת מקצה לקצה. ודאו שהרשומה
            אכן נוצרה ביעד ושהערכים בה נכונים.
          </p>
        </li>

        <li class="rounded-xl border border-ink-100 bg-white p-5 shadow-sm">
          <p class="flex items-baseline gap-3">
            <span class="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-brand-50 text-sm font-semibold text-brand-700">
              6
            </span>
            <span class="font-semibold text-ink-900">הגדירו טיפול בתקלות</span>
          </p>
          <p class="mt-2 ms-10 text-ink-600">
            הפעילו את התרחיש והוסיפו לו
            <span dir="ltr" class="font-mono text-sm">Error handler</span>
            במודולים שעלולים להיכשל. מי שמנטר את התרחיש צריך לדעת שנכשל, אחרת
            פנייה שנעצרה באמצע תיראה בדיוק כמו פנייה שלא הגיעה מעולם.
          </p>
        </li>
      </ol>

      <p class="rounded-lg bg-brand-50/60 p-4 text-sm text-ink-700 ring-1 ring-inset ring-brand-100">
        אם התרחיש נעצר באמצע, ייתכן שחלק מהפעולות כבר בוצעו. בדקו מה נוצר ביעד
        לפני הרצה חוזרת, כדי לא ליצור רשומה כפולה.
      </p>
    </section>

    <section aria-labelledby="make-payload-heading" class="space-y-4">
      <h2
        id="make-payload-heading"
        class="text-2xl font-semibold tracking-tight text-ink-900"
      >
        מה נשלח ל-Make בכל תגובה
      </h2>
      <p>
        המטען קבוע, כך שאפשר לבנות עליו מיפוי יציב. מעבר ל-<span dir="ltr" class="font-mono text-sm">data</span>
        עם התשובות עצמן, כל פנייה כוללת:
      </p>
      <ul class="space-y-2">
        <li class="rounded-lg border border-ink-100 bg-white px-4 py-3 shadow-sm">
          <span dir="ltr" class="font-mono text-sm text-ink-900">form_id</span>,
          <span dir="ltr" class="font-mono text-sm text-ink-900">form_title</span>
          ו-<span dir="ltr" class="font-mono text-sm text-ink-900">form_slug</span>
          — מזהים איזה טופס שלח, כשכמה טפסים מוזנים לאותו תרחיש.
        </li>
        <li class="rounded-lg border border-ink-100 bg-white px-4 py-3 shadow-sm">
          <span dir="ltr" class="font-mono text-sm text-ink-900">submission_id</span>
          ו-<span dir="ltr" class="font-mono text-sm text-ink-900">edit_link</span>
          — כשעריכת תגובות מופעלת בטופס, לחזרה אל הפנייה עצמה.
        </li>
        <li class="rounded-lg border border-ink-100 bg-white px-4 py-3 shadow-sm">
          <span dir="ltr" class="font-mono text-sm text-ink-900">pdf_url</span>
          — כשהטופס מפיק מסמך PDF לתגובה.
        </li>
      </ul>
      <p class="text-sm text-ink-600">
        שדות תצוגה — כותרות, תמונות ומעברי עמוד — אינם נשלחים. הם אינם מחזיקים
        תשובה, ומיפוי שלהם היה מחזיר ערך ריק תמיד.
      </p>
    </section>

    <section aria-labelledby="make-advanced-heading" class="space-y-4">
      <h2
        id="make-advanced-heading"
        class="text-2xl font-semibold tracking-tight text-ink-900"
      >
        שליטה מלאה מתוך Make
      </h2>
      <p>
        למי שרוצה ש-Make תנהל את החיבור בעצמה — תציג רשימת טפסים, תרשום את
        ה-Webhook שלה ותסיר אותו כשהתרחיש נמחק — ל-Formy יש API ייעודי לאוטומציות
        ותקן מלא של אפליקציית Make, שנמצא בקוד הפתוח של המוצר תחת
        <span dir="ltr" class="font-mono text-sm">integrations/make</span>.
      </p>
      <p>
        האפליקציה הזו אינה מופיעה כרגע בספריית האפליקציות הציבורית של Make.
        אפשר להתקין אותה כאפליקציה פרטית בסביבת הארגון שלכם, וזה דורש חשבון
        מפתחים ב-Make וטוקן API מ-Formy עם ההרשאות המתאימות. לחיבור רגיל אין
        בזה צורך — מסלול ה-<span dir="ltr" class="font-mono text-sm">Custom webhook</span>
        שלמעלה עובד היום, בלי התקנה.
      </p>
    </section>

    <section
      aria-labelledby="make-cta-heading"
      class="rounded-lg relative bg-gradient-to-r from-accent-500 to-brand-600 p-8 shadow-ld z-10"
    >
      <div class="relative z-20 flex flex-col items-center gap-4 pb-1">
        <h2
          id="make-cta-heading"
          class="text-center text-xl font-medium text-white md:text-2xl"
        >
          רוצים שכל פנייה תתחיל תהליך אוטומטי?
        </h2>
        <UButton
          to="/register"
          color="neutral"
          variant="outline"
          class="hover:no-underline"
          icon="i-heroicons-arrow-left"
          trailing
        >
          נסו את Formy בחינם
        </UButton>
      </div>
    </section>

    <section aria-labelledby="make-related-heading" class="space-y-4">
      <h2
        id="make-related-heading"
        class="text-2xl font-semibold tracking-tight text-ink-900"
      >
        עוד יכולות שכדאי להכיר
      </h2>

      <div class="grid gap-4 sm:grid-cols-2">
        <div class="rounded-xl border border-ink-100 bg-white p-5 shadow-sm">
          <h3 class="text-lg font-semibold text-ink-900">
            Webhook ישיר למערכת שלכם
          </h3>
          <p class="mt-2 text-ink-600">
            אם היעד הוא שרת משלכם ולא כלי אוטומציה, אפשר לשלוח את אותו מטען
            ישירות לכתובת שתבחרו.
          </p>
          <p class="mt-3">
            <NuxtLink
              to="/integrations/how-to-trigger-a-webhook-on-a-new-form-submission"
              class="inline-flex items-center gap-1 font-medium text-brand-600 transition-colors hover:text-brand-700"
            >
              למדריך ה-Webhook
              <UIcon name="i-heroicons-arrow-left" class="h-4 w-4" />
            </NuxtLink>
          </p>
        </div>

        <div class="rounded-xl border border-ink-100 bg-white p-5 shadow-sm">
          <h3 class="text-lg font-semibold text-ink-900">
            התראות מיידיות ל-Slack
          </h3>
          <p class="mt-2 text-ink-600">
            אם כל מה שצריך הוא שהצוות יידע על פנייה חדשה, אפשר לוותר על
            המתווך ולחבר את Formy ישירות ל-Slack (במסלול Basic ומעלה).
          </p>
          <p class="mt-3">
            <NuxtLink
              to="/integrations/how-to-enable-slack-notifications-on-your-form"
              class="inline-flex items-center gap-1 font-medium text-brand-600 transition-colors hover:text-brand-700"
            >
              למדריך התראות Slack
              <UIcon name="i-heroicons-arrow-left" class="h-4 w-4" />
            </NuxtLink>
          </p>
        </div>

        <div class="rounded-xl border border-ink-100 bg-white p-5 shadow-sm sm:col-span-2">
          <h3 class="text-lg font-semibold text-ink-900">
            פריט חדש בלוח monday.com
          </h3>
          <p class="mt-2 text-ink-600">
            התרחיש ב-Make יכול להמשיך ללוח monday.com וליצור פריט בכל תגובה,
            עם קישור <span class="whitespace-nowrap">ל-PDF</span> החתום כשהטופס מגדיר זאת. במדריך יש תרחיש מוכן לייבוא.
          </p>
          <p class="mt-3">
            <NuxtLink
              to="/integrations/how-to-connect-your-form-with-monday"
              class="inline-flex items-center gap-1 font-medium text-brand-600 transition-colors hover:text-brand-700"
            >
              למדריך monday.com
              <UIcon name="i-heroicons-arrow-left" class="h-4 w-4" />
            </NuxtLink>
          </p>
        </div>
      </div>
    </section>

    <section
      aria-labelledby="make-faq-heading"
      class="rounded-lg bg-white pt-4 z-10"
    >
      <h2
        id="make-faq-heading"
        class="text-2xl font-semibold tracking-tight text-ink-900"
      >
        שאלות נפוצות
      </h2>
      <dl class="space-y-6 pt-4">
        <div class="space-y-2">
          <dt class="font-semibold text-neutral-900 dark:text-neutral-100">
            האם חיבור ל-Make זמין במסלול החינמי של Formy?
          </dt>
          <dd class="leading-6 text-neutral-600 dark:text-neutral-400">
            כן. כרטיס Make זמין כבר במסלול Free של Formy, והשליחה מהטופס אינה מוגבלת למסלול בתשלום. התמחור של Make עצמה נפרד ונקבע לפי מספר הפעולות בתרחיש, כך שגם תרחיש פשוט צורך פעולות בחשבון שלכם.
          </dd>
        </div>
        <div class="space-y-2">
          <dt class="font-semibold text-neutral-900 dark:text-neutral-100">
            האם צריך להתקין אפליקציית Formy ב-Make?
          </dt>
          <dd class="leading-6 text-neutral-600 dark:text-neutral-400">
            לא. החיבור הרגיל נעשה עם מודול Custom webhook שקיים בכל חשבון Make, בלי התקנה ובלי טוקן. אפליקציה ייעודית נחוצה רק אם רוצים ש-Make תנהל את החיבור בעצמה, והיא אינה מופיעה כרגע בספריית האפליקציות הציבורית.
          </dd>
        </div>
        <div class="space-y-2">
          <dt class="font-semibold text-neutral-900 dark:text-neutral-100">
            האם אפשר לחבר את Formy ל-Claude או למודל שפה אחר?
          </dt>
          <dd class="leading-6 text-neutral-600 dark:text-neutral-400">
            כן, בשתי דרכים. כדי שכל תגובה חדשה תעבור אוטומטית למודל שפה, בונים תרחיש ב-Make: הוא מקבל את התגובה מהטופס ומעביר אותה למודול Anthropic Claude, OpenAI או שירות אחר לסיכום, סיווג או ניסוח תשובה. כדי לשאול את Claude או את ChatGPT על הטפסים והתגובות כשצריך, מחברים אותם ישירות
            <NuxtLink to="/features/ai-assistants" class="font-semibold text-brand-700 underline underline-offset-4">לשרת ה-MCP של Formy</NuxtLink>,
            בלי Make. Formy לא שולחת תגובות למודל שפה מעצמה: ב-Make התרחיש שלכם שולח אותן, ובחיבור הישיר העוזר קורא רק את מה שאישרתם. הבחירה, ההרשאות והעלות של המודל הן בחשבון שלכם.
          </dd>
        </div>
        <div class="space-y-2">
          <dt class="font-semibold text-neutral-900 dark:text-neutral-100">
            מה קורה אם התרחיש ב-Make כבוי או נכשל?
          </dt>
          <dd class="leading-6 text-neutral-600 dark:text-neutral-400">
            התגובה נשמרת ב-Formy בכל מקרה, כך שאין אובדן של הפנייה עצמה. הפעולות בתרחיש לא יבוצעו, ושליחה מוצלחת מ-Formy אינה מעידה שהתהליך ב-Make הסתיים. בדקו את היסטוריית ההרצות ב-Make ואת הרשומה במערכת היעד.
          </dd>
        </div>
      </dl>
    </section>
  </article>
</template>
