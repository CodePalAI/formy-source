<template>
  <article
    dir="rtl"
    lang="he"
    class="integration-article mt-6 space-y-8 text-start leading-7 text-ink-700"
  >
    <div class="space-y-4 text-base">
      <p>
        רוצים לקבל התראה ב-Telegram בכל פעם שמישהו שולח את הטופס שלכם?
        עם Formy אפשר להגדיר את החיבור הזה במהירות, בלי לכתוב קוד ובלי להקים
        תהליך מורכב. ההתראות מגיעות ישירות ל-Telegram, כך שתוכלו להגיב בזמן
        גם כשאתם מחוץ למשרד וגם כשאתם עובדים מהמחשב.
      </p>
      <p>
        זה פתרון נוח במיוחד לטפסים שמייצרים לידים, פניות שירות, בקשות דחופות
        או עדכונים תפעוליים שצריך לראות מיד. האינטגרציה זמינה ממסלול Basic ומעלה.
      </p>
    </div>

    <section aria-labelledby="telegram-benefits-heading" class="space-y-4">
      <h2
        id="telegram-benefits-heading"
        class="text-xl font-semibold tracking-tight text-ink-900"
      >
        למה לחבר את Telegram ל-Formy?
      </h2>
      <ul class="grid gap-4 sm:grid-cols-2">
        <li class="flex items-start gap-3 rounded-xl border border-ink-100 bg-white p-4 shadow-sm">
          <UIcon name="i-heroicons-bolt" class="mt-1 h-5 w-5 flex-shrink-0 text-brand-600" />
          <div>
            <p class="font-semibold text-ink-900">התראות בזמן אמת</p>
            <p class="mt-1 text-sm text-ink-600">
              קבלו עדכון מיידי על כל שליחת טופס, בלי להמתין לאימייל ובלי
              לרענן את הדשבורד.
            </p>
          </div>
        </li>
        <li class="flex items-start gap-3 rounded-xl border border-ink-100 bg-white p-4 shadow-sm">
          <UIcon name="i-heroicons-device-phone-mobile" class="mt-1 h-5 w-5 flex-shrink-0 text-brand-600" />
          <div>
            <p class="font-semibold text-ink-900">זמינות מכל מכשיר</p>
            <p class="mt-1 text-sm text-ink-600">
              Telegram זמין בטלפון, במחשב ובדפדפן, כך שהעדכונים נשארים אתכם
              בכל סביבת עבודה.
            </p>
          </div>
        </li>
        <li class="flex items-start gap-3 rounded-xl border border-ink-100 bg-white p-4 shadow-sm">
          <UIcon name="i-heroicons-wrench-screwdriver" class="mt-1 h-5 w-5 flex-shrink-0 text-brand-600" />
          <div>
            <p class="font-semibold text-ink-900">הגדרה פשוטה</p>
            <p class="mt-1 text-sm text-ink-600">
              מחברים חשבון Telegram, בוחרים אותו באינטגרציות של הטופס ושומרים.
              אין צורך בידע טכני.
            </p>
          </div>
        </li>
        <li class="flex items-start gap-3 rounded-xl border border-ink-100 bg-white p-4 shadow-sm">
          <UIcon name="i-heroicons-chat-bubble-left-right" class="mt-1 h-5 w-5 flex-shrink-0 text-brand-600" />
          <div>
            <p class="font-semibold text-ink-900">תגובה מהירה יותר לפניות</p>
            <p class="mt-1 text-sm text-ink-600">
              כשההתראה מגיעה למקום שבו אתם כבר מתכתבים, קל יותר לטפל בפנייה
              בזמן ולסגור מעגל במהירות.
            </p>
          </div>
        </li>
      </ul>
    </section>

    <section aria-labelledby="telegram-steps-heading" class="space-y-4">
      <h2
        id="telegram-steps-heading"
        class="text-2xl font-semibold tracking-tight text-ink-900"
      >
        איך מגדירים התראות Telegram ב-Formy
      </h2>

      <ol class="space-y-5">
        <li class="rounded-xl border border-ink-100 bg-white p-5 shadow-sm">
          <p class="flex items-baseline gap-3">
            <span class="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-brand-50 text-sm font-semibold text-brand-700">
              1
            </span>
            <span class="font-semibold text-ink-900">פתחו את הטופס</span>
          </p>
          <p class="mt-2 ms-10 text-ink-600">
            היכנסו להטפסים שלי של Formy ובחרו את הטופס שתרצו לחבר ל-Telegram.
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
            בעורך הטופס, לחצו על הלשונית <span class="font-medium text-ink-900">אינטגרציות</span>.
          </p>
        </li>

        <li class="rounded-xl border border-ink-100 bg-white p-5 shadow-sm">
          <p class="flex items-baseline gap-3">
            <span class="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-brand-50 text-sm font-semibold text-brand-700">
              3
            </span>
            <span class="font-semibold text-ink-900">בחרו Telegram</span>
          </p>
          <p class="mt-2 ms-10 text-ink-600">
            מתוך רשימת האינטגרציות הזמינות, בחרו את
            <span class="font-medium text-ink-900">התראת Telegram</span>.
          </p>
        </li>

        <li class="rounded-xl border border-ink-100 bg-white p-5 shadow-sm">
          <p class="flex items-baseline gap-3">
            <span class="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-brand-50 text-sm font-semibold text-brand-700">
              4
            </span>
            <span class="font-semibold text-ink-900">חברו חשבון Telegram</span>
          </p>
          <p class="mt-2 ms-10 text-ink-600">
            לחצו על <span class="font-medium text-ink-900">חיבור חשבון</span> כדי להתחיל את תהליך ההתחברות.
          </p>
        </li>

        <li class="rounded-xl border border-ink-100 bg-white p-5 shadow-sm">
          <p class="flex items-baseline gap-3">
            <span class="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-brand-50 text-sm font-semibold text-brand-700">
              5
            </span>
            <span class="font-semibold text-ink-900">התחברו ל-Telegram</span>
          </p>
          <p class="mt-2 ms-10 text-ink-600">
            לחצו על סמל Telegram שמופיע במסך והתחברו באמצעות מספר הטלפון שלכם.
          </p>
        </li>

        <li class="rounded-xl border border-ink-100 bg-white p-5 shadow-sm">
          <p class="flex items-baseline gap-3">
            <span class="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-brand-50 text-sm font-semibold text-brand-700">
              6
            </span>
            <span class="font-semibold text-ink-900">אשרו את ההתחברות</span>
          </p>
          <p class="mt-2 ms-10 text-ink-600">
            אשרו את ההתחברות גם באפליקציית Telegram וגם בתוך Formy, כדי להשלים
            את הרשאת החשבון.
          </p>
        </li>

        <li class="rounded-xl border border-ink-100 bg-white p-5 shadow-sm">
          <p class="flex items-baseline gap-3">
            <span class="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-brand-50 text-sm font-semibold text-brand-700">
              7
            </span>
            <span class="font-semibold text-ink-900">בחרו את החשבון ושמרו</span>
          </p>
          <p class="mt-2 ms-10 text-ink-600">
            חזרו ללשונית <span class="font-medium text-ink-900">אינטגרציות</span>, בחרו את חשבון Telegram תחת
            <span class="font-medium text-ink-900">בחירת חשבון Telegram</span>
            ולחצו על <span class="font-medium text-ink-900">שמירה</span>.
          </p>
        </li>
      </ol>

      <p class="rounded-lg bg-brand-50/60 p-4 text-sm text-ink-700 ring-1 ring-inset ring-brand-100">
        זהו, הכל מוכן. מעכשיו, בכל פעם שמישהו ישלח את הטופס, תקבלו התראה
        ישירות ב-Telegram.
      </p>
    </section>

    <section aria-labelledby="telegram-troubleshooting-heading" class="space-y-4">
      <h2
        id="telegram-troubleshooting-heading"
        class="text-2xl font-semibold tracking-tight text-ink-900"
      >
        פתרון תקלות נפוצות
      </h2>

      <ul class="space-y-4">
        <li class="rounded-xl border border-ink-100 bg-white p-5 shadow-sm">
          <p class="flex items-center gap-2 font-semibold text-ink-900">
            <UIcon name="i-heroicons-check-circle" class="h-5 w-5 flex-shrink-0 text-emerald-500" />
            ודאו שאישרתם את ההתחברות
          </p>
          <p class="mt-2 text-ink-600">
            יש לאשר את ההתחברות גם באפליקציית Telegram וגם בתוך Formy. אם אחד
            מהאישורים חסר, החיבור לא יושלם.
          </p>
        </li>
        <li class="rounded-xl border border-ink-100 bg-white p-5 shadow-sm">
          <p class="flex items-center gap-2 font-semibold text-ink-900">
            <UIcon name="i-heroicons-check-circle" class="h-5 w-5 flex-shrink-0 text-emerald-500" />
            אל תשכחו לשמור
          </p>
          <p class="mt-2 text-ink-600">
            לאחר בחירת חשבון Telegram, לחצו על שמירה כדי להפעיל את האינטגרציה
            בפועל.
          </p>
        </li>
        <li class="rounded-xl border border-ink-100 bg-white p-5 shadow-sm">
          <p class="flex items-center gap-2 font-semibold text-ink-900">
            <UIcon name="i-heroicons-lifebuoy" class="h-5 w-5 flex-shrink-0 text-brand-600" />
            עדיין צריכים עזרה?
          </p>
          <p class="mt-2 text-ink-600">
            אם נתקעתם, פנו לתמיכה ונעזור לכם להשלים את החיבור במהירות.
          </p>
        </li>
      </ul>
    </section>

    <section
      aria-labelledby="telegram-cta-heading"
      class="rounded-lg relative bg-gradient-to-r from-accent-500 to-brand-600 p-8 shadow-ld z-10"
    >
      <div class="relative z-20 flex flex-col items-center gap-4 pb-1">
        <h2
          id="telegram-cta-heading"
          class="text-center text-xl font-medium text-white md:text-2xl"
        >
          רוצים לקבל התראות Telegram בזמן אמת?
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

    <section aria-labelledby="telegram-related-heading" class="space-y-4">
      <h2
        id="telegram-related-heading"
        class="text-2xl font-semibold tracking-tight text-ink-900"
      >
        יכולות קשורות להמשך הדרך
      </h2>

      <div class="rounded-xl border border-ink-100 bg-white p-5 shadow-sm">
        <h3 class="text-lg font-semibold text-ink-900">
          שליחת התראות מיידיות ל-Slack או Discord
        </h3>
        <p class="mt-2 text-ink-600">
          רוצים לעדכן את הצוות ברגע שמתקבלת תגובה חדשה? בנוסף ל-Telegram,
          Formy מאפשרת לשלוח התראות בזמן אמת גם לערוצי Slack ו-Discord
          (ממסלול Basic ומעלה), כדי לשפר שיתוף פעולה ולקצר זמני תגובה.
        </p>
        <div class="mt-3 flex flex-wrap gap-4">
          <NuxtLink
            to="/integrations/how-to-enable-slack-notifications-on-your-form"
            class="inline-flex items-center gap-1 font-medium text-brand-600 transition-colors hover:text-brand-700"
          >
            למדריך התראות Slack
            <UIcon name="i-heroicons-arrow-left" class="h-4 w-4" />
          </NuxtLink>
          <NuxtLink
            to="/integrations/how-to-enable-discord-notifications-for-your-form"
            class="inline-flex items-center gap-1 font-medium text-brand-600 transition-colors hover:text-brand-700"
          >
            למדריך התראות Discord
            <UIcon name="i-heroicons-arrow-left" class="h-4 w-4" />
          </NuxtLink>
        </div>
      </div>
    </section>

    <section
      aria-labelledby="telegram-faq-heading"
      class="rounded-lg bg-white pt-4 z-10"
    >
      <h2
        id="telegram-faq-heading"
        class="text-2xl font-semibold tracking-tight text-ink-900"
      >
        שאלות נפוצות
      </h2>
      <dl class="space-y-6 pt-4">
        <div class="space-y-2">
          <dt class="font-semibold text-neutral-900 dark:text-neutral-100">
            האם אפשר להתאים אישית את הודעת ההתראה ב-Telegram?
          </dt>
          <dd class="leading-6 text-neutral-600 dark:text-neutral-400">
            כן, ממסלול Basic ומעלה.
            אפשר להגדיר הודעה מותאמת אישית ולשלב בה פרטי תגובה, תשובות
            מהטופס או נתונים דינמיים אחרים.
          </dd>
        </div>
        <div class="space-y-2">
          <dt class="font-semibold text-neutral-900 dark:text-neutral-100">
            איך מנהלים כמה חשבונות Telegram לטפסים שונים?
          </dt>
          <dd class="leading-6 text-neutral-600 dark:text-neutral-400">
            ממסלול Basic ומעלה אפשר לחבר חשבונות Telegram שונים ולבחור לכל טופס את החשבון המתאים
            לו. פשוט חוזרים על שלבי החיבור עבור כל חשבון או טופס שצריך התראות
            נפרדות.
          </dd>
        </div>
      </dl>
    </section>
  </article>
</template>

<script setup>
// Hebrew body for the Telegram integration article. The integration page
// keeps owning the H1, metadata, breadcrumbs and footer; this component renders
// the article body only.
</script>