<template>
  <article
    dir="rtl"
    lang="he"
    class="integration-article mt-6 space-y-8 text-start leading-7 text-ink-700"
  >
    <div class="space-y-4 text-base">
      <p>
        רוצים להעביר נתוני תגובות מהטופס לאפליקציה, למסד נתונים או למערכת פנימית?
        ב-Formy אפשר להפעיל Webhook אוטומטי בכל פעם שטופס נשלח, ולחבר את
        התגובה לכל שירות שיודע לקבל בקשות HTTP.
      </p>
      <p>
        החיבור מתאים במיוחד לאוטומציות מתקדמות, עדכון מערכות CRM, שליחת
        התראות, המשך תהליך דרך Zapier או Make, וגם לתהליכים שפיתחתם
        בעצמכם בצד השרת.
      </p>
      <p>
        מבנה ה-JSON, אימות החתימה והניסיונות החוזרים מפורטים בעמוד
        <NuxtLink to="/features/webhooks" class="font-medium text-brand-700 underline">
          Webhook לטפסים
        </NuxtLink>, והמפרט המלא למפתחים, עם כל הכותרות והשדות וערכי בדיקה לחתימה, ב<NuxtLink to="/developers/webhooks" class="font-medium text-brand-700 underline">תיעוד ה-Webhooks למפתחים</NuxtLink> (באנגלית).
      </p>
      <p class="rounded-lg bg-brand-50/70 p-4 text-sm text-ink-700 ring-1 ring-inset ring-brand-100">
        טיפ מקצועי: אפשר להשתמש ב-<a
          href="https://webhook.site/"
          target="_blank"
          rel="noopener"
          class="font-medium text-brand-600 hover:text-brand-700"
        >webhook.site</a>
        כדי לבדוק בזמן אמת שה-Webhook נשלח עם המבנה והנתונים שציפיתם לקבל.
      </p>
    </div>

    <section aria-labelledby="webhook-benefits-heading" class="space-y-4">
      <h2
        id="webhook-benefits-heading"
        class="text-2xl font-semibold tracking-tight text-ink-900"
      >
        למה להשתמש ב-Webhook ב-Formy?
      </h2>
      <ul class="grid gap-4 sm:grid-cols-2">
        <li class="flex items-start gap-3 rounded-lg border border-ink-100 bg-white p-4 shadow-sm">
          <UIcon name="i-heroicons-bolt" class="mt-1 h-5 w-5 flex-shrink-0 text-brand-600" />
          <div>
            <p class="font-semibold text-ink-900">אוטומציה בזמן אמת</p>
            <p class="mt-1 text-sm text-ink-600">
              הפעילו פעולה חיצונית מיד לאחר שליחת הטופס: עדכון רשומה, שליחת
              התראה, פתיחת משימה או התחלת תהליך עבודה.
            </p>
          </div>
        </li>
        <li class="flex items-start gap-3 rounded-lg border border-ink-100 bg-white p-4 shadow-sm">
          <UIcon name="i-heroicons-adjustments-horizontal" class="mt-1 h-5 w-5 flex-shrink-0 text-brand-600" />
          <div>
            <p class="font-semibold text-ink-900">תנאי הפעלה חכמים</p>
            <p class="mt-1 text-sm text-ink-600">
              שלחו Webhook רק כאשר מתקיימים תנאים מסוימים, למשל לפי בחירה
              בטופס, סכום תשלום, סטטוס ליד או תשובה של המשיב.
            </p>
          </div>
        </li>
        <li class="flex items-start gap-3 rounded-lg border border-ink-100 bg-white p-4 shadow-sm">
          <UIcon name="i-heroicons-code-bracket-square" class="mt-1 h-5 w-5 flex-shrink-0 text-brand-600" />
          <div>
            <p class="font-semibold text-ink-900">מטען נתונים מלא ומסודר</p>
            <p class="mt-1 text-sm text-ink-600">
              Formy שולחת את נתוני התגובה בבקשת POST אחת, בפורמט שקל לקלוט
              במערכת היעד ולהמשיך ממנו לתהליך הבא.
            </p>
          </div>
        </li>
        <li class="flex items-start gap-3 rounded-lg border border-ink-100 bg-white p-4 shadow-sm">
          <UIcon name="i-heroicons-arrow-path" class="mt-1 h-5 w-5 flex-shrink-0 text-brand-600" />
          <div>
            <p class="font-semibold text-ink-900">חיבור לכל מערכת גמישה</p>
            <p class="mt-1 text-sm text-ink-600">
              כל עוד המערכת שלכם יודעת לקבל Webhook, אפשר לחבר אותה ל-Formy
              בלי לפתח אינטגרציה ייעודית בתוך בונה הטפסים.
            </p>
          </div>
        </li>
      </ul>
    </section>

    <section aria-labelledby="webhook-steps-heading" class="space-y-4">
      <h2
        id="webhook-steps-heading"
        class="text-2xl font-semibold tracking-tight text-ink-900"
      >
        איך מגדירים Webhook לטופס ב-Formy
      </h2>

      <ol class="space-y-5">
        <li class="rounded-lg border border-ink-100 bg-white p-5 shadow-sm">
          <p class="flex items-baseline gap-3">
            <span class="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-brand-50 text-sm font-semibold text-brand-700">
              1
            </span>
            <span class="font-semibold text-ink-900">פתחו את הטופס</span>
          </p>
          <p class="mt-2 ms-10 text-ink-600">
            היכנסו ל<NuxtLink to="/home" class="font-medium text-brand-600 hover:text-brand-700">הטפסים שלי של Formy</NuxtLink>
            ובחרו את הטופס שתרצו לחבר ל-Webhook.
          </p>
        </li>

        <li class="rounded-lg border border-ink-100 bg-white p-5 shadow-sm">
          <p class="flex items-baseline gap-3">
            <span class="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-brand-50 text-sm font-semibold text-brand-700">
              2
            </span>
            <span class="font-semibold text-ink-900">עברו ללשונית "אינטגרציות"</span>
          </p>
          <p class="mt-2 ms-10 text-ink-600">
            בעורך הטופס, פתחו את לשונית
            <span class="font-medium text-ink-900">אינטגרציות</span>
            ובחרו באפשרות Webhook.
          </p>
        </li>

        <li class="rounded-lg border border-ink-100 bg-white p-5 shadow-sm">
          <p class="flex items-baseline gap-3">
            <span class="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-brand-50 text-sm font-semibold text-brand-700">
              3
            </span>
            <span class="font-semibold text-ink-900">הדביקו את כתובת היעד</span>
          </p>
          <p class="mt-2 ms-10 text-ink-600">
            בחלון ההגדרה, הדביקו את כתובת היעד שאליה תרצו לשלוח את נתוני
            התגובה. זו יכולה להיות נקודת קצה של מערכת פנימית, שירות אוטומציה
            או סביבת בדיקה.
          </p>
        </li>

        <li class="rounded-lg border border-ink-100 bg-white p-5 shadow-sm">
          <p class="flex items-baseline gap-3">
            <span class="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-brand-50 text-sm font-semibold text-brand-700">
              4
            </span>
            <span class="font-semibold text-ink-900">הפעילו את האינטגרציה</span>
          </p>
          <p class="mt-2 ms-10 text-ink-600">
            הפעילו את המתג של האינטגרציה כדי ש-Formy תשלח בקשת Webhook בכל
            תגובה חדשה שעומדת בתנאים שהגדרתם.
          </p>
        </li>

        <li class="rounded-lg border border-ink-100 bg-white p-5 shadow-sm">
          <p class="flex items-baseline gap-3">
            <span class="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-brand-50 text-sm font-semibold text-brand-700">
              5
            </span>
            <span class="font-semibold text-ink-900">הוסיפו תנאים, אם צריך</span>
          </p>
          <p class="mt-2 ms-10 text-ink-600">
            אפשר להגדיר שה-Webhook יישלח רק בתרחישים מסוימים. לדוגמה: רק כאשר
            השדה "סוג פנייה" שווה ל"ליד חדש", או רק אחרי בחירה מסוימת בטופס.
          </p>
        </li>

        <li class="rounded-lg border border-ink-100 bg-white p-5 shadow-sm">
          <p class="flex items-baseline gap-3">
            <span class="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-brand-50 text-sm font-semibold text-brand-700">
              6
            </span>
            <span class="font-semibold text-ink-900">שמרו ושלחו תגובה לבדיקה</span>
          </p>
          <p class="mt-2 ms-10 text-ink-600">
            שמרו את ההגדרות, שלחו תגובה לדוגמה מהטופס ובדקו במערכת היעד
            שהבקשה התקבלה עם הנתונים הנכונים.
          </p>
        </li>
      </ol>

      <p class="rounded-lg bg-brand-50/60 p-4 text-sm text-ink-700 ring-1 ring-inset ring-brand-100">
        Webhooks זמינים בכל המסלולים, כולל Free. אפשר להשוות יכולות ותמחור בעמוד
        <NuxtLink to="/pricing" class="font-medium text-brand-600 hover:text-brand-700">המחירים</NuxtLink>.
      </p>
    </section>

    <section
      aria-labelledby="webhook-cta-heading"
      class="relative z-10 overflow-hidden rounded-lg bg-gradient-to-r from-accent-500 to-brand-600 p-8 shadow-ld"
    >
      <div class="absolute inset-0 bg-white/10" aria-hidden="true" />
      <div class="relative z-20 flex flex-col items-center gap-4 pb-1">
        <h2
          id="webhook-cta-heading"
          class="text-center text-xl font-medium text-white md:text-2xl"
        >
          מוכנים לחבר את הטופס לתהליך הבא שלכם?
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

    <section aria-labelledby="webhook-related-heading" class="space-y-4">
      <h2
        id="webhook-related-heading"
        class="text-2xl font-semibold tracking-tight text-ink-900"
      >
        יכולות קשורות שכדאי להכיר
      </h2>

      <div class="grid gap-4 sm:grid-cols-2">
        <div class="rounded-lg border border-ink-100 bg-white p-5 shadow-sm">
          <h3 class="text-lg font-semibold text-ink-900">
            התראות באימייל, Slack או Discord
          </h3>
          <p class="mt-2 text-ink-600">
            אם המטרה היא לעדכן את הצוות במקום להפעיל תהליך חיצוני, אפשר לשלוח
            התראות על תגובות גם באימייל (לצוות, במסלול Lite ומעלה), ב-Slack או
            ב-Discord (במסלול Basic ומעלה), עם נוסח מותאם וכללי לוגיקה לכל תרחיש.
          </p>
          <p class="mt-3">
            <NuxtLink
              to="/integrations"
              class="inline-flex items-center gap-1 font-medium text-brand-600 transition-colors hover:text-brand-700"
            >
              לכל האינטגרציות
              <UIcon name="i-heroicons-arrow-left" class="h-4 w-4" />
            </NuxtLink>
          </p>
        </div>

        <div class="rounded-lg border border-ink-100 bg-white p-5 shadow-sm">
          <h3 class="text-lg font-semibold text-ink-900">
            פריט חדש בלוח monday.com
          </h3>
          <p class="mt-2 text-ink-600">
            לחיבור ללוח monday.com משתמשים בכרטיס Make של Formy. במדריך יש
            תרחיש מוכן לייבוא שיוצר פריט בכל תגובה, עם קישור
            <span class="whitespace-nowrap">ל-PDF</span> החתום כשהטופס מגדיר זאת.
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

    <section aria-labelledby="webhook-faq-heading" class="space-y-4">
      <h2
        id="webhook-faq-heading"
        class="text-2xl font-semibold tracking-tight text-ink-900"
      >
        שאלות נפוצות
      </h2>
      <dl class="space-y-4">
        <div class="rounded-lg border border-ink-100 bg-white p-5 shadow-sm">
          <dt class="font-semibold text-ink-900">איזה מידע נשלח דרך Webhook?</dt>
          <dd class="mt-2 text-ink-600">
            Formy שולחת מטען נתונים בפורמט JSON עם פרטי התגובה, כולל שדות הטופס
            והערכים שהמשיב מילא.
          </dd>
        </div>
        <div class="rounded-lg border border-ink-100 bg-white p-5 shadow-sm">
          <dt class="font-semibold text-ink-900">אפשר להגביל מתי ה-Webhook יופעל?</dt>
          <dd class="mt-2 text-ink-600">
            כן. אפשר להוסיף תנאים כך שה-Webhook יישלח רק לפי ערכים מסוימים
            בשדות הטופס או לפי תרחיש עסקי שהגדרתם.
          </dd>
        </div>
        <div class="rounded-lg border border-ink-100 bg-white p-5 shadow-sm">
          <dt class="font-semibold text-ink-900">אפשר להשתמש ב-Webhooks במסלול החינמי?</dt>
          <dd class="mt-2 text-ink-600">
            כן. אינטגרציית Webhook זמינה בכל המסלולים, כולל Free.
          </dd>
        </div>
      </dl>
    </section>
  </article>
</template>