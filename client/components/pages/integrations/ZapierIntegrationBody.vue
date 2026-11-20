<template>
  <article
    dir="rtl"
    class="integration-article mt-6 space-y-8 text-ink-700 leading-7"
  >
    <div class="space-y-4 text-base">
      <p>
        ל-Formy אין אפליקציה בקטלוג של Zapier, ואין חשבון Formy שמתחברים
        אליו מתוך Zapier. החיבור עובר דרך אינטגרציית ה-Webhook של Formy:
        ב-Zapier יוצרים Zap שהטריגר שלו הוא Catch Hook של Webhooks by Zapier,
        וב-Formy מדביקים את הכתובת שהוא נותן. מאותו רגע Formy שולחת לכתובת
        הזאת, כבקשת POST עם JSON, כל תגובה לטופס שעומדת בתנאי האינטגרציה.
      </p>
      <p>
        אינטגרציית Webhook זמינה בכל המסלולים של Formy, כולל Free. Zapier
        מחייב בנפרד: לפי מרכז העזרה של Zapier, Webhooks by Zapier אינו כלול
        במסלול Free של Zapier, ונדרש מסלול Zapier בתשלום. המדריך מבוסס על
        התיעוד של Zapier ועל אופן השליחה של Formy, ולא על בדיקה בחשבון Zapier.
        עוד לא בחרתם פלטפורמה?
        <NuxtLink to="/blog/make-vs-zapier-vs-n8n" class="font-medium text-brand-700 underline">המדריך לבחירת פלטפורמת אוטומציה לטופס</NuxtLink>
        מסביר מה Formy שולחת לכל פלטפורמה ומתי מספיק Webhook ישיר, ול-Make יש ב-Formy כרטיס משלו.
      </p>
      <p>
        מה Formy שולחת ב-Webhook, ואיך בודקים שהפעולה הושלמה ביעד, מוסבר בעמוד
        <NuxtLink to="/features/zapier-make-integration" class="font-medium text-brand-700 underline">
          אוטומציה לטפסים עם Make, Zapier ו-n8n
        </NuxtLink>.
      </p>
    </div>

    <section aria-labelledby="zapier-benefits-heading" class="space-y-4">
      <h2
        id="zapier-benefits-heading"
        class="text-2xl font-semibold tracking-tight text-ink-900"
      >
        מה כדאי לבדוק לפני חיבור טופס ל-Zapier?
      </h2>
      <ul class="grid gap-4 sm:grid-cols-2">
        <li class="flex items-start gap-3 rounded-xl border border-ink-100 bg-white p-4 shadow-sm">
          <UIcon name="i-heroicons-bolt" class="mt-1 h-5 w-5 flex-shrink-0 text-brand-600" />
          <div>
            <p class="font-semibold text-ink-900">מגדירים תוצאה נדרשת</p>
            <p class="mt-1 text-sm text-ink-600">
              בחרו פעולה מוגדרת, כמו שמירת פנייה ב-CRM, ובדקו אם נדרשת
              אוטומציה או שצפייה בתגובות ב-Formy מספיקה.
            </p>
          </div>
        </li>
        <li class="flex items-start gap-3 rounded-xl border border-ink-100 bg-white p-4 shadow-sm">
          <UIcon name="i-heroicons-arrow-path" class="mt-1 h-5 w-5 flex-shrink-0 text-brand-600" />
          <div>
            <p class="font-semibold text-ink-900">בודקים כל שלב בנפרד</p>
            <p class="mt-1 text-sm text-ink-600">
              שליחה מהטופס, הרצת ה-Zap ושמירה נכונה ביעד הן תוצאות שונות.
              הצלחה בשלב הראשון אינה מוכיחה שהשלבים הבאים הושלמו.
            </p>
          </div>
        </li>
        <li class="flex items-start gap-3 rounded-xl border border-ink-100 bg-white p-4 shadow-sm">
          <UIcon name="i-heroicons-link" class="mt-1 h-5 w-5 flex-shrink-0 text-brand-600" />
          <div>
            <p class="font-semibold text-ink-900">מאשרים התאמה ליעד</p>
            <p class="mt-1 text-sm text-ink-600">
              בדקו ב-Zapier שהפעולה הרצויה קיימת באפליקציית היעד, ושהחשבון
              שחיברתם שם מורשה לבצע אותה.
            </p>
          </div>
        </li>
        <li class="flex items-start gap-3 rounded-xl border border-ink-100 bg-white p-4 shadow-sm">
          <UIcon name="i-heroicons-wrench-screwdriver" class="mt-1 h-5 w-5 flex-shrink-0 text-brand-600" />
          <div>
            <p class="font-semibold text-ink-900">מתכננים טיפול בכישלון</p>
            <p class="mt-1 text-sm text-ink-600">
              הגדירו מי בודק שגיאה, תוצאה חלקית או ניסיון חוזר. Zap עם כמה
              פעולות דורש בקרה על כל פעולה, ולא רק אישור קבלה מ-Zapier.
            </p>
          </div>
        </li>
      </ul>
    </section>

    <section aria-labelledby="zapier-steps-heading" class="space-y-4">
      <h2
        id="zapier-steps-heading"
        class="text-2xl font-semibold tracking-tight text-ink-900"
      >
        שמונה שלבים לחיבור טופס ל-Zapier
      </h2>

      <ol class="space-y-5">
        <li class="rounded-xl border border-ink-100 bg-white p-5 shadow-sm">
          <p class="flex items-baseline gap-3">
            <span class="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-brand-50 text-sm font-semibold text-brand-700">
              1
            </span>
            <span class="font-semibold text-ink-900">בחרו את הטופס והנתונים</span>
          </p>
          <p class="mt-2 ms-10 text-ink-600">
            היכנסו ל<NuxtLink to="/home" class="font-medium text-brand-600 hover:text-brand-700">הטפסים שלי של Formy</NuxtLink>
            ובחרו את הטופס. החליטו אילו נתונים צריכים להגיע ליעד. אין צורך
            להוסיף חתימה לפנייה רגילה: שדה חתימה אינו תנאי לחיבור.
          </p>
        </li>

        <li class="rounded-xl border border-ink-100 bg-white p-5 shadow-sm">
          <p class="flex items-baseline gap-3">
            <span class="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-brand-50 text-sm font-semibold text-brand-700">
              2
            </span>
            <span class="font-semibold text-ink-900">צרו ב-Zapier טריגר Catch Hook</span>
          </p>
          <p class="mt-2 ms-10 text-ink-600">
            ב-Zapier צרו Zap חדש. בשלב הטריגר בחרו Webhooks by Zapier, ובאירוע
            בחרו Catch Hook. את Pick Off A Child Key השאירו ריק, כדי שכל המטען
            יגיע ל-Zap. בלשונית Test מופיעה כתובת ה-Webhook של ה-Zap: העתיקו
            אותה. אם ה-Zap עובר לבעלים אחר, הכתובת משתנה וצריך לעדכן אותה ב-Formy.
          </p>
        </li>

        <li class="rounded-xl border border-ink-100 bg-white p-5 shadow-sm">
          <p class="flex items-baseline gap-3">
            <span class="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-brand-50 text-sm font-semibold text-brand-700">
              3
            </span>
            <span class="font-semibold text-ink-900">הדביקו את הכתובת ב-Formy</span>
          </p>
          <p class="mt-2 ms-10 text-ink-600">
            בטופס ב-Formy עברו ללשונית
            <span class="font-medium text-ink-900">אינטגרציות</span>, הוסיפו
            <span class="font-medium text-ink-900">התראת Webhook</span>
            והדביקו את הכתובת בשדה
            <span class="font-medium text-ink-900">כתובת ה-Webhook</span>.
            ודאו שהאינטגרציה מופעלת ושמרו. את
            <span class="font-medium text-ink-900">סוד ה-Webhook</span>
            אפשר להשאיר ריק: Catch Hook אינו מכיר אותו, ולכן אינו מאמת את
            החתימה.
          </p>
        </li>

        <li class="rounded-xl border border-ink-100 bg-white p-5 shadow-sm">
          <p class="flex items-baseline gap-3">
            <span class="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-brand-50 text-sm font-semibold text-brand-700">
              4
            </span>
            <span class="font-semibold text-ink-900">שלחו תגובת בדיקה</span>
          </p>
          <p class="mt-2 ms-10 text-ink-600">
            פתחו את הטופס ושלחו תגובה עם נתוני בדיקה, לא פרטים של אדם אמיתי.
            מלאו בה כל שדה שתרצו למפות: שדה בלי ערך אינו נשלח, ולכן לא יופיע
            ב-Zapier. אם הגדרתם תנאים לאינטגרציה, התגובה צריכה לעמוד בהם. חזרו
            ל-Zapier ולחצו Test trigger: Zapier מפרק את ה-JSON לשדות. אם לא
            הגיעו נתונים, בדקו שהכתובת הודבקה במלואה ושלחו תגובה נוספת.
          </p>
        </li>

        <li class="rounded-xl border border-ink-100 bg-white p-5 shadow-sm">
          <p class="flex items-baseline gap-3">
            <span class="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-brand-50 text-sm font-semibold text-brand-700">
              5
            </span>
            <span class="font-semibold text-ink-900">מפו את השדות לפעולה</span>
          </p>
          <p class="mt-2 ms-10 text-ink-600">
            הוסיפו פעולה ובחרו את האפליקציה והאירוע ביעד. ממפים ערכים מתוך
            data[field-id].value: כל שדה שיש לו ערך בתגובה מופיע ב-data תחת
            מזהה השדה, עם value, name ו-type. אל תמפו מתוך submission: Formy
            מסמנת את המבנה הישן הזה כמיושן, והמפתחות שלו משתנים כשמשנים שם
            של שדה.
          </p>
        </li>

        <li class="rounded-xl border border-ink-100 bg-white p-5 shadow-sm">
          <p class="flex items-baseline gap-3">
            <span class="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-brand-50 text-sm font-semibold text-brand-700">
              6
            </span>
            <span class="font-semibold text-ink-900">בדקו את הפעולה ביעד</span>
          </p>
          <p class="mt-2 ms-10 text-ink-600">
            הריצו את הבדיקה של שלב הפעולה ב-Zapier, ואז פתחו את מערכת היעד
            ובדקו שהרשומה נוצרה עם הערכים הנכונים: עברית, תאריכים, טלפונים
            ובחירה מרובה. נתונים שמוצגים ב-Zapier אינם הוכחה שהפעולה ביעד
            הושלמה.
          </p>
        </li>

        <li class="rounded-xl border border-ink-100 bg-white p-5 shadow-sm">
          <p class="flex items-baseline gap-3">
            <span class="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-brand-50 text-sm font-semibold text-brand-700">
              7
            </span>
            <span class="font-semibold text-ink-900">פרסמו ובדקו שתי תגובות</span>
          </p>
          <p class="mt-2 ms-10 text-ink-600">
            פרסמו את ה-Zap בלחיצה על Publish. לפי Zapier, Zap מעבד רק נתונים
            שנוצרו אחרי הפרסום, ולכן שלחו אחר כך שתי הגשות סינתטיות נפרדות
            ובצעו קריאה חוזרת של הרשומה והערכים ביעד לכל אחת. ב-Formy, בחלון
            <span class="font-medium text-ink-900">אירועים קודמים</span>
            של האינטגרציה, הסטטוס
            <span class="font-medium text-ink-900">הצליח</span>
            אומר ש-Zapier קיבל את הבקשה; HTTP 200 אינו הוכחה שהפעולה ביעד
            הושלמה.
          </p>
        </li>

        <li class="rounded-xl border border-ink-100 bg-white p-5 shadow-sm">
          <p class="flex items-baseline gap-3">
            <span class="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-brand-50 text-sm font-semibold text-brand-700">
              8
            </span>
            <span class="font-semibold text-ink-900">תכננו ניסיונות חוזרים וכפילויות</span>
          </p>
          <p class="mt-2 ms-10 text-ink-600">
            Formy ממתינה לתשובה מ-Zapier עד עשר שניות. אם Zapier לא זמין, לא
            ענה בזמן, החזיר שגיאת שרת או ביקש להאט, Formy שולחת שוב: עד שמונה
            ניסיונות, האחרון כיממה אחרי הראשון. לכן אותה תגובה יכולה להגיע
            ל-Zap יותר מפעם אחת, וכך גם תגובה שנערכה בטופס שמאפשר עריכת
            תגובות. השתמשו ב-submission_id כדי לזהות תגובה שכבר טופלה.
          </p>
        </li>
      </ol>

      <p class="rounded-lg bg-brand-50/60 p-4 text-sm text-ink-700 ring-1 ring-inset ring-brand-100">
        אם Zapier אישר קבלה אבל התוצאה ביעד אינה ברורה, זו תוצאה לא ידועה.
        בדקו ביעד אם הפעולה כבר בוצעה לפני שאתם מריצים אותה שוב, כדי למנוע
        כפילויות. לפי Zapier, כתובת של Zap כבוי או מחוק עשויה להמשיך להחזיר
        200 עד כמה שעות, ולכן גם אישור קבלה אינו מוכיח שה-Zap רץ.
      </p>
    </section>

    <section
      aria-labelledby="zapier-cta-heading"
      class="rounded-lg relative bg-gradient-to-r from-accent-500 to-brand-600 p-8 shadow-ld z-10"
    >
      <div class="relative z-20 flex flex-col items-center gap-4 pb-1">
        <h2
          id="zapier-cta-heading"
          class="text-center text-xl font-medium text-white md:text-2xl"
        >
          רוצים להפוך תגובות בטופס לתהליכים אוטומטיים?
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

    <section aria-labelledby="zapier-related-heading" class="space-y-4">
      <h2
        id="zapier-related-heading"
        class="text-2xl font-semibold tracking-tight text-ink-900"
      >
        עוד יכולות שכדאי להכיר
      </h2>

      <div class="rounded-xl border border-ink-100 bg-white p-5 shadow-sm">
        <h3 class="text-lg font-semibold text-ink-900">
          שליחת התראות בזמן אמת ל-Slack או Discord
        </h3>
        <p class="mt-2 text-ink-600">
          אם אתם צריכים רק התראת צוות מיידית, אפשר לחבר את Formy ישירות ל-Slack
          או ל-Discord (במסלול Basic ומעלה) ולקבל הודעה בכל שליחה חדשה.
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
    </section>

    <section
      aria-labelledby="zapier-faq-heading"
      class="rounded-lg bg-white pt-4 z-10"
    >
      <h2
        id="zapier-faq-heading"
        class="text-2xl font-semibold tracking-tight text-ink-900"
      >
        שאלות נפוצות
      </h2>
      <dl class="space-y-6 pt-4">
        <div class="space-y-2">
          <dt class="font-semibold text-neutral-900 dark:text-neutral-100">
            האם אפשר לשלוח תגובות מ-Formy ל-Google Sheets דרך Zapier?
          </dt>
          <dd class="leading-6 text-neutral-600 dark:text-neutral-400">
            כן: מוסיפים ל-Zap, אחרי Catch Hook, פעולה של Google Sheets וממפים
            כל עמודה לערך מתוך data. נדרשות הרשאות לגיליון ובדיקה שהערכים
            נשמרו בשורה הנכונה; קבלת נתונים ב-Zapier אינה הוכחה שנוספה שורה
            תקינה. ל-Formy יש גם חיבור ישיר ל-Google Sheets, בלי Zapier.
          </dd>
        </div>
        <div class="space-y-2">
          <dt class="font-semibold text-neutral-900 dark:text-neutral-100">
            איך מחברים את Formy לחשבון Zapier?
          </dt>
          <dd class="leading-6 text-neutral-600 dark:text-neutral-400">
            אין חשבון Formy שמחברים ל-Zapier, כי ל-Formy אין אפליקציה בקטלוג
            של Zapier. ה-Zap מקבל את התגובות בכתובת Catch Hook של Webhooks by
            Zapier, ואותה מדביקים באינטגרציית Webhook של הטופס ב-Formy.
            אינטגרציית Webhook זמינה בכל המסלולים של Formy, כולל Free;
            Webhooks by Zapier דורש מסלול Zapier בתשלום.
          </dd>
        </div>
        <div class="space-y-2">
          <dt class="font-semibold text-neutral-900 dark:text-neutral-100">
            האם אפשר להפעיל כמה פעולות מאותה תגובה לטופס?
          </dt>
          <dd class="leading-6 text-neutral-600 dark:text-neutral-400">
            כן, אפשר להוסיף ל-Zap כמה פעולות אחרי הטריגר. בדקו כל פעולה
            והרשאותיה בנפרד: HTTP 200 מ-Zapier אומר שהבקשה התקבלה, לא שכל
            הפעולות הושלמו, וחלקן עשויות להצליח ואחרות להיכשל. בדקו תוצאה
            חלקית לפני חזרה על התהליך.
          </dd>
        </div>
      </dl>
    </section>
  </article>
</template>