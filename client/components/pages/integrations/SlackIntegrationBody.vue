<template>
  <article
    dir="rtl"
    class="integration-article text-ink-700 leading-7 space-y-8 mt-6"
  >
    <!-- Intro -->
    <div class="space-y-4 text-base">
      <p>
        רוצים לדעת מיד כשמישהו ממלא טופס? עם Formy תוכלו לקבל התראות בזמן אמת
        ישירות לערוץ ה-Slack של הצוות. בין אם מדובר במעקב אחר לידים, פניות
        תמיכה, משוב פנימי או בקשות מהארגון — התראות Slack שומרות אתכם מעודכנים
        בלי לבדוק כל הזמן את תיבת הדואר או את הדשבורד.
      </p>
      <p>
        היכולת זמינה במסלולי Basic ומעלה, וכוללת התאמה אישית מתקדמת ולוגיקה
        מותנית — כך שמגיעות אליכם רק ההתראות שבאמת חשובות לכם.
      </p>
    </div>

    <!-- Benefits -->
    <section aria-labelledby="slack-benefits-heading" class="space-y-4">
      <h2
        id="slack-benefits-heading"
        class="text-xl font-semibold tracking-tight text-ink-900"
      >
        היתרונות של התראות Slack
      </h2>
      <ul class="grid gap-4 sm:grid-cols-2">
        <li class="flex items-start gap-3 rounded-xl border border-ink-100 bg-white p-4 shadow-sm">
          <LandingIcon
            name="bolt"
            class="h-6 w-6 shrink-0 text-brand-600"
          />
          <div>
            <p class="font-semibold text-ink-900">התראות בזמן אמת</p>
            <p class="mt-1 text-sm text-ink-600">
              קבלו עדכון מיידי בערוץ ה-Slack שלכם בכל פעם שמוגש טופס חדש.
            </p>
          </div>
        </li>
        <li class="flex items-start gap-3 rounded-xl border border-ink-100 bg-white p-4 shadow-sm">
          <LandingIcon
            name="target"
            class="h-6 w-6 shrink-0 text-brand-600"
          />
          <div>
            <p class="font-semibold text-ink-900">הפעלה מותנית</p>
            <p class="mt-1 text-sm text-ink-600">
              שלחו התראה רק כאשר מתקיימים תנאים מסוימים — מצוין לסינון רעש
              ולהתמקדות בפניות הרלוונטיות באמת.
            </p>
          </div>
        </li>
        <li class="flex items-start gap-3 rounded-xl border border-ink-100 bg-white p-4 shadow-sm">
          <LandingIcon
            name="paperclip"
            class="h-6 w-6 shrink-0 text-brand-600"
          />
          <div>
            <p class="font-semibold text-ink-900">הכללת נתוני הטופס</p>
            <p class="mt-1 text-sm text-ink-600">
              השתמשו במשתנים חכמים כדי לשבץ דינמית את התשובות בהודעת ה-Slack
              (שם הפונה, בחירה מתוך רשימה, ציון וכו').
            </p>
          </div>
        </li>
        <li class="flex items-start gap-3 rounded-xl border border-ink-100 bg-white p-4 shadow-sm">
          <LandingIcon
            name="chat"
            class="h-6 w-6 shrink-0 text-brand-600"
          />
          <div>
            <p class="font-semibold text-ink-900">תיוג חברי צוות</p>
            <p class="mt-1 text-sm text-ink-600">
              תייגו חברי צוות ב-<code class="font-mono text-[0.9em]">@mentions</code>
              לפי התשובות בטופס — וצרפו את האנשים הנכונים לשיחה ברגע הנכון.
            </p>
          </div>
        </li>
      </ul>
    </section>

    <!-- Step-by-step -->
    <section aria-labelledby="slack-steps-heading" class="space-y-4">
      <h2
        id="slack-steps-heading"
        class="text-2xl font-semibold tracking-tight text-ink-900"
      >
        איך מגדירים התראות Slack ב-Formy
      </h2>

      <ol class="space-y-5">
        <li class="rounded-xl border border-ink-100 bg-white p-5 shadow-sm">
          <p class="flex items-baseline gap-3">
            <span class="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-brand-50 text-sm font-semibold text-brand-700">
              1
            </span>
            <span class="font-semibold text-ink-900">התחברו ופתחו את הטופס</span>
          </p>
          <p class="mt-2 ms-10 text-ink-600">
            היכנסו ל<NuxtLink to="/home" class="font-medium text-brand-600 hover:text-brand-700">דשבורד של Formy</NuxtLink>
            ופתחו את הטופס שאליו תרצו לחבר את ההתראות.
          </p>
        </li>

        <li class="rounded-xl border border-ink-100 bg-white p-5 shadow-sm">
          <p class="flex items-baseline gap-3">
            <span class="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-brand-50 text-sm font-semibold text-brand-700">
              2
            </span>
            <span class="font-semibold text-ink-900">עברו ללשונית "אינטגרציות"</span>
          </p>
          <p class="mt-2 ms-10 text-ink-600">
            בתפריט הטופס, לחצו על הלשונית
            <span class="font-medium text-ink-900">אינטגרציות</span>
            ובחרו ב-<span class="font-medium text-ink-900">התראות Slack</span>.
          </p>
        </li>

        <li class="rounded-xl border border-ink-100 bg-white p-5 shadow-sm">
          <p class="flex items-baseline gap-3">
            <span class="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-brand-50 text-sm font-semibold text-brand-700">
              3
            </span>
            <span class="font-semibold text-ink-900">הפעילו את אינטגרציית Slack</span>
          </p>
          <p class="mt-2 ms-10 text-ink-600">
            ייפתח חלון שידריך אתכם בהדבקת כתובת ה-Webhook של Slack —
            המפתח שמאפשר ל-Formy לשלוח הודעות לערוץ שלכם.
          </p>
        </li>

        <li class="rounded-xl border border-ink-100 bg-white p-5 shadow-sm">
          <p class="flex items-baseline gap-3">
            <span class="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-brand-50 text-sm font-semibold text-brand-700">
              4
            </span>
            <span class="font-semibold text-ink-900">יצרו Webhook ב-Slack</span>
          </p>
          <p class="mt-2 ms-10 text-ink-600">
            עקבו אחר
            <a
              href="https://api.slack.com/messaging/webhooks"
              target="_blank"
              rel="noopener"
              class="font-medium text-brand-600 hover:text-brand-700"
            >ההוראות הרשמיות של Slack</a>
            ליצירת Incoming Webhook. לאחר שתקבלו את הכתובת, הדביקו אותה ב-Formy
            ושמרו את ההגדרות.
          </p>
        </li>

        <li class="rounded-xl border border-ink-100 bg-white p-5 shadow-sm">
          <p class="flex items-baseline gap-3">
            <span class="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-brand-50 text-sm font-semibold text-brand-700">
              5
            </span>
            <span class="font-semibold text-ink-900">התאימו את הודעת Slack</span>
          </p>
          <p class="mt-2 ms-10 text-ink-600">
            ערכו את תוכן ההודעה, הוסיפו אימוג'י ושלבו משתנים חכמים כמו
            <code class="rounded bg-ink-50 px-1.5 py-0.5 font-mono text-[0.85em] text-ink-800">@Name</code>
            כדי להזין דינמית נתונים מהטופס לתוך ההודעה.
          </p>
        </li>

        <li class="rounded-xl border border-ink-100 bg-white p-5 shadow-sm">
          <p class="flex items-baseline gap-3">
            <span class="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-brand-50 text-sm font-semibold text-brand-700">
              6
            </span>
            <span class="font-semibold text-ink-900">הוסיפו תנאים (אופציונלי)</span>
          </p>
          <p class="mt-2 ms-10 text-ink-600">
            הגדירו כללי לוגיקה כך שהודעות Slack יישלחו רק כשנבחרות תשובות
            מסוימות — מושלם לטפסים שמשרתים יותר ממטרה אחת.
          </p>
        </li>

        <li class="rounded-xl border border-ink-100 bg-white p-5 shadow-sm">
          <p class="flex items-baseline gap-3">
            <span class="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-brand-50 text-sm font-semibold text-brand-700">
              7
            </span>
            <span class="font-semibold text-ink-900">שמרו ובדקו</span>
          </p>
          <p class="mt-2 ms-10 text-ink-600">
            שמרו את ההגדרות, שלחו תגובת בדיקה לטופס וודאו שההודעה מופיעה בערוץ
            ה-Slack שבחרתם.
          </p>
        </li>
      </ol>

      <p class="rounded-lg bg-brand-50/60 p-4 text-sm text-ink-700 ring-1 ring-inset ring-brand-100">
        קבלו יותר מהטפסים שלכם עם התראות חכמות ב-Slack. שדרגו ל-Basic כדי לא
        לפספס אף פנייה חשובה.
      </p>
    </section>

    <!-- Message options, channels and failures. Moved from
         the former slack-integration feature page when it merged here (the 4 Nov 2026
         verdict, executed 26 Nov 2026). -->
    <section aria-labelledby="slack-message-heading" class="space-y-4">
      <h2
        id="slack-message-heading"
        class="text-2xl font-semibold tracking-tight text-ink-900"
      >
        מה אפשר לכלול בהודעה
      </h2>
      <p>
        את טקסט ההודעה כותבים בעצמכם, ולוחצים @ כדי לשלב בו ערך של שדה מהטופס.
        מתחת לטקסט יש מתגים לכל תוספת:
      </p>
      <ul class="list-disc space-y-2 ps-6">
        <li
          v-for="option in messageOptions"
          :key="option.label"
        >
          <span class="font-semibold text-ink-900">{{ option.label }}:</span>
          {{ option.description }}
        </li>
      </ul>
      <p class="rounded-lg bg-brand-50/60 p-4 text-sm text-ink-700 ring-1 ring-inset ring-brand-100">
        יש בטופס מידע שלא צריך להגיע לערוץ? כבו את "כלול נתוני טופס", ושלבו
        בטקסט ההודעה רק את השדות שמותר לשלוח. התגובה המלאה נשארת ב-Formy.
      </p>
    </section>

    <section aria-labelledby="slack-channels-heading" class="space-y-4">
      <h2
        id="slack-channels-heading"
        class="text-2xl font-semibold tracking-tight text-ink-900"
      >
        כמה ערוצים, תנאים ותקלות
      </h2>
      <p>
        כל Incoming Webhook ב-Slack שולח לערוץ אחד, ו-Formy מקבלת רק כתובת
        שמתחילה ב-<code
          dir="ltr"
          class="rounded bg-ink-50 px-1.5 py-0.5 font-mono text-[0.85em] text-ink-800"
        >https://hooks.slack.com/</code>.
        כדי שאותו טופס ישלח לכמה ערוצים, מוסיפים לו כמה התראות Slack, כל אחת עם
        כתובת משלה ועם תנאי משלה. למשל, פניות דחופות לערוץ אחד וכל השאר לערוץ
        אחר. בדקו שהתנאים לא חופפים, כדי שאותה תגובה לא תגיע פעמיים.
      </p>
      <p>
        שמרו על כתובת ה-Webhook כמו על סיסמה: מי שמחזיק בה יכול לשלוח הודעות
        לערוץ. ב-Formy היא נשמרת בהגדרות הטופס.
      </p>
      <p>
        אם שליחה נכשלה, השגיאה מופיעה ב"אירועים קודמים" של ההתראה, בלשונית
        האינטגרציות של הטופס, והתגובה עצמה נשמרת ב-Formy. הצלחה שם אומרת
        ש-Slack קיבל את ההודעה, לא שמישהו בערוץ קרא אותה.
      </p>
    </section>

    <!-- CTA card (matches CustomBlock cta visual language) -->
    <section
      aria-labelledby="slack-cta-heading"
      class="rounded-lg relative bg-gradient-to-r from-accent-500 to-brand-600 shadow-ld p-8 z-10"
    >
      <div class="relative z-20 flex flex-col items-center gap-4 pb-1">
        <h2
          id="slack-cta-heading"
          class="text-xl md:text-2xl text-center font-medium text-white"
        >
          רוצים לקבל עדכוני טופס מיידיים ב-Slack?
        </h2>
        <UButton
          to="/pricing"
          color="neutral"
          variant="outline"
          class="hover:no-underline"
          icon="i-heroicons-arrow-left"
          trailing
        >
          צפו במסלולים
        </UButton>
      </div>
    </section>

    <!-- Going further -->
    <section aria-labelledby="slack-related-heading" class="space-y-4">
      <h2
        id="slack-related-heading"
        class="text-2xl font-semibold tracking-tight text-ink-900"
      >
        להעמיק בעולם האינטגרציות
      </h2>

      <div class="rounded-xl border border-ink-100 bg-white p-5 shadow-sm">
        <h3 class="text-lg font-semibold text-ink-900">
          שליחת אישור באימייל למשיבים
        </h3>
        <p class="mt-2 text-ink-600">
          שלחו אוטומטית, במסלולי Lite ומעלה, אישורי קבלה מותאמים אישית למי שמילא את הטופס — כולל
          סיכום התשובות ולוגיקה מותנית, לצד התראות ה-Slack שהגדרתם זה עתה.
        </p>
        <p class="mt-3">
          <NuxtLink
            to="/integrations/how-to-send-an-email-submission-confirmation-to-form-respondents"
            class="inline-flex items-center gap-1 font-medium text-brand-600 transition-colors hover:text-brand-700"
          >
            למדריך אישורי האימייל
            <UIcon name="i-heroicons-arrow-left" class="h-4 w-4" />
          </NuxtLink>
        </p>
      </div>
    </section>

    <!-- FAQ -->
    <section
      aria-labelledby="slack-faq-heading"
      class="rounded-lg bg-white z-10 pt-4"
    >
      <h2
        id="slack-faq-heading"
        class="text-2xl font-semibold tracking-tight text-ink-900"
      >
        שאלות נפוצות
      </h2>
      <dl class="pt-4 space-y-6">
        <div class="space-y-2">
          <dt class="font-semibold text-neutral-900 dark:text-neutral-100">
            האם אפשר להתאים אישית את תוכן הודעת ה-Slack?
          </dt>
          <dd class="leading-6 text-neutral-600 dark:text-neutral-400">
            בהחלט, במסלולי Basic ומעלה.
            אפשר לכתוב הודעה משלכם ולשבץ בתוכה תשובות מהטופס באמצעות
            <code class="rounded bg-ink-50 px-1.5 py-0.5 font-mono text-[0.85em] text-ink-800">@mentions</code>
            או משתנים חכמים שמשקפים את שדות הטופס.
          </dd>
        </div>
        <div class="space-y-2">
          <dt class="font-semibold text-neutral-900 dark:text-neutral-100">
            האם התראות Slack זמינות בכל המסלולים?
          </dt>
          <dd class="leading-6 text-neutral-600 dark:text-neutral-400">
            התראות Slack זמינות במסלולי Basic ומעלה.
          </dd>
        </div>
        <div class="space-y-2">
          <dt class="font-semibold text-neutral-900 dark:text-neutral-100">
            האם אפשר לקבוע מתי בדיוק תישלח הודעת Slack?
          </dt>
          <dd class="leading-6 text-neutral-600 dark:text-neutral-400">
            כן, במסלולי Basic ומעלה.
            אפשר להגדיר לוגיקה מותנית כך שההודעות יישלחו רק כשמופיעות
            תשובות או ערכים ספציפיים בטופס.
          </dd>
        </div>
      </dl>
    </section>
  </article>
</template>

<script setup>
// Hebrew body for the Slack integration article at `/integrations/how-to-
// enable-slack-notifications-on-your-form` (intro → benefits → steps →
// message options → channels → CTA → related → FAQ). The page-level <h1>,
// breadcrumb, SEO and footer remain owned by `pages/integrations/[slug].vue`;
// this component renders the article body only.

// The toggles of components/open/integrations/components/NotificationsMessageActions.vue.
const messageOptions = [
  { label: 'כלול נתוני טופס', description: 'מצרף להודעה את כל התשובות שנשלחו.' },
  { label: 'כלול שדות מוסתרים', description: 'מופיע רק כשנתוני הטופס כלולים, ומוסיף גם את השדות המוסתרים.' },
  { label: 'קישור "פתיחת טופס"', description: 'קישור לעמוד הציבורי של הטופס.' },
  { label: 'קישור "עריכת טופס"', description: 'קישור לעריכת הטופס בדשבורד.' },
  { label: 'נתוני טופס', description: 'מונה הצפיות והתגובות של הטופס.' },
  { label: 'קישור לעריכת התגובה', description: 'כשעריכת תגובות מופעלת בטופס.' },
]
</script>
