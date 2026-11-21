<template>
  <article
    dir="rtl"
    lang="he"
    class="integration-article mt-6 space-y-8 text-ink-700 leading-7"
  >
    <div class="space-y-4 text-base">
      <p>
        רוצים לקבל התראה מיידית ב-<span dir="ltr">Discord</span> בכל פעם שמישהו
        שולח את הטופס שלכם? עם Formy קל לחבר את הטופס לערוץ
        <span dir="ltr">Discord</span> ולקבל עדכונים בזמן אמת. זה פתרון מצוין
        לצוותים שעובדים מתוך <span dir="ltr">Discord</span> ורוצים להישאר מעודכנים
        בלי לרענן לוחות בקרה.
      </p>
      <p>
        היכולת זמינה בחבילות <span dir="ltr">Basic</span> ומעלה, וכוללת אפשרויות
        חכמות כמו תנאי שליחה ותוכן הודעה דינמי — כך שההתראות שמגיעות לערוץ יהיו
        מדויקות ורלוונטיות.
      </p>
    </div>

    <section aria-labelledby="discord-benefits-heading" class="space-y-4">
      <h2
        id="discord-benefits-heading"
        class="text-2xl font-semibold tracking-tight text-ink-900"
      >
        היתרונות של התראות <span dir="ltr">Discord</span>
      </h2>
      <ul class="grid gap-4 sm:grid-cols-2">
        <li class="flex items-start gap-3 rounded-xl border border-ink-100 bg-white p-4 shadow-sm">
          <LandingIcon
            name="bolt"
            class="h-6 w-6 shrink-0 text-brand-600"
          />
          <div>
            <p class="font-semibold text-ink-900">התראות מיידיות על תגובות</p>
            <p class="mt-1 text-sm text-ink-600">
              כל תגובה חדשה לטופס מגיעה ישירות לשרת ה-<span dir="ltr">Discord</span>
              שלכם, בלי בדיקות ידניות ובלי עיכובים.
            </p>
          </div>
        </li>
        <li class="flex items-start gap-3 rounded-xl border border-ink-100 bg-white p-4 shadow-sm">
          <LandingIcon
            name="select"
            class="h-6 w-6 shrink-0 text-brand-600"
          />
          <div>
            <p class="font-semibold text-ink-900">תנאים חכמים</p>
            <p class="mt-1 text-sm text-ink-600">
              שלחו התראות רק כאשר מתקבלות תשובות מסוימות, כדי לסנן רעש ולהבליט
              את מה שבאמת חשוב לצוות.
            </p>
          </div>
        </li>
        <li class="flex items-start gap-3 rounded-xl border border-ink-100 bg-white p-4 shadow-sm">
          <LandingIcon
            name="mail"
            class="h-6 w-6 shrink-0 text-brand-600"
          />
          <div>
            <p class="font-semibold text-ink-900">תוכן הודעה דינמי</p>
            <p class="mt-1 text-sm text-ink-600">
              שלבו אוטומטית את תשובות הטופס בתוך ההודעה בעזרת משתנים חכמים, כך
              שכל התראה תציג את ההקשר המלא.
            </p>
          </div>
        </li>
        <li class="flex items-start gap-3 rounded-xl border border-ink-100 bg-white p-4 shadow-sm">
          <LandingIcon
            name="people"
            class="h-6 w-6 shrink-0 text-brand-600"
          />
          <div>
            <p class="font-semibold text-ink-900">תיוג חברי צוות</p>
            <p class="mt-1 text-sm text-ink-600">
              השתמשו ב-<code dir="ltr" class="rounded bg-ink-50 px-1.5 py-0.5 font-mono text-[0.85em] text-ink-800">@mentions</code>
              כדי לעדכן משתמשים או תפקידים ספציפיים לפי נתוני התגובה.
            </p>
          </div>
        </li>
      </ul>
    </section>

    <section aria-labelledby="discord-steps-heading" class="space-y-4">
      <h2
        id="discord-steps-heading"
        class="text-2xl font-semibold tracking-tight text-ink-900"
      >
        איך מגדירים התראות <span dir="ltr">Discord</span> ב-Formy
      </h2>

      <ol class="space-y-5">
        <li class="rounded-xl border border-ink-100 bg-white p-5 shadow-sm">
          <p class="flex items-baseline gap-3">
            <span class="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-brand-50 text-sm font-semibold text-brand-700">1</span>
            <span class="font-semibold text-ink-900">התחברו ופתחו את הטופס</span>
          </p>
          <p class="mt-2 ms-10 text-ink-600">
            היכנסו ל<NuxtLink to="/home" class="font-medium text-brand-600 hover:text-brand-700">הטפסים שלי של Formy</NuxtLink>
            ובחרו את הטופס שתרצו לחבר לערוץ ה-<span dir="ltr">Discord</span>.
          </p>
        </li>

        <li class="rounded-xl border border-ink-100 bg-white p-5 shadow-sm">
          <p class="flex items-baseline gap-3">
            <span class="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-brand-50 text-sm font-semibold text-brand-700">2</span>
            <span class="font-semibold text-ink-900">עברו ללשונית "אינטגרציות"</span>
          </p>
          <p class="mt-2 ms-10 text-ink-600">
            מתוך הגדרות הטופס, פתחו את לשונית
            <span class="font-medium text-ink-900">אינטגרציות</span>
            ובחרו ב-<span class="font-medium text-ink-900">התראות Discord</span>.
          </p>
        </li>

        <li class="rounded-xl border border-ink-100 bg-white p-5 shadow-sm">
          <p class="flex items-baseline gap-3">
            <span class="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-brand-50 text-sm font-semibold text-brand-700">3</span>
            <span class="font-semibold text-ink-900">צרו <span dir="ltr">Webhook</span> ב-<span dir="ltr">Discord</span></span>
          </p>
          <p class="mt-2 ms-10 text-ink-600">
            עקבו אחר
            <a
              href="https://support.discord.com/hc/en-us/articles/228383668-Intro-to-Webhooks"
              target="_blank"
              rel="noopener"
              class="font-medium text-brand-600 hover:text-brand-700"
            >ההנחיות הרשמיות של Discord</a>
            כדי ליצור כתובת <span dir="ltr">Webhook</span> מתוך הגדרות השרת שלכם.
          </p>
        </li>

        <li class="rounded-xl border border-ink-100 bg-white p-5 shadow-sm">
          <p class="flex items-baseline gap-3">
            <span class="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-brand-50 text-sm font-semibold text-brand-700">4</span>
            <span class="font-semibold text-ink-900">הדביקו את הכתובת והפעילו</span>
          </p>
          <p class="mt-2 ms-10 text-ink-600">
            העתיקו את כתובת ה-<span dir="ltr">Webhook</span>, הדביקו אותה בשדה שנפתח
            ב-Formy, והפעילו את האינטגרציה.
          </p>
        </li>

        <li class="rounded-xl border border-ink-100 bg-white p-5 shadow-sm">
          <p class="flex items-baseline gap-3">
            <span class="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-brand-50 text-sm font-semibold text-brand-700">5</span>
            <span class="font-semibold text-ink-900">התאימו את הודעת ה-<span dir="ltr">Discord</span></span>
          </p>
          <p class="mt-2 ms-10 text-ink-600">
            כתבו את נוסח ההודעה, הוסיפו אימוג'ים ושלבו ערכים דינמיים כמו
            <code dir="ltr" class="rounded bg-ink-50 px-1.5 py-0.5 font-mono text-[0.85em] text-ink-800">@Name</code>
            כדי שכל התראה תהיה אישית ורלוונטית.
          </p>
        </li>

        <li class="rounded-xl border border-ink-100 bg-white p-5 shadow-sm">
          <p class="flex items-baseline gap-3">
            <span class="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-brand-50 text-sm font-semibold text-brand-700">6</span>
            <span class="font-semibold text-ink-900">הוסיפו תנאים (אופציונלי)</span>
          </p>
          <p class="mt-2 ms-10 text-ink-600">
            הגדירו כללים לשליחת התראות רק עבור תשובות מסוימות או ערכי שדות
            ספציפיים. כך ערוץ ה-<span dir="ltr">Discord</span> נשאר נקי וממוקד.
          </p>
        </li>

        <li class="rounded-xl border border-ink-100 bg-white p-5 shadow-sm">
          <p class="flex items-baseline gap-3">
            <span class="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-brand-50 text-sm font-semibold text-brand-700">7</span>
            <span class="font-semibold text-ink-900">שמרו ובדקו</span>
          </p>
          <p class="mt-2 ms-10 text-ink-600">
            שמרו את ההגדרות, שלחו תגובת ניסיון לטופס, וודאו שההתראה מגיעה לערוץ
            ה-<span dir="ltr">Discord</span> שבחרתם.
          </p>
        </li>
      </ol>

      <p class="rounded-lg bg-brand-50/60 p-4 text-sm text-ink-700 ring-1 ring-inset ring-brand-100">
        קבלו התראות מיידיות במקום שבו הצוות שלכם כבר מדבר. שדרגו ל-<span dir="ltr">Basic</span>
        והפעילו התראות <span dir="ltr">Discord</span> עוד היום.
      </p>
    </section>

    <section
      aria-labelledby="discord-cta-heading"
      class="rounded-lg relative bg-gradient-to-r from-accent-500 to-brand-600 shadow-ld p-8 z-10"
    >
      <div class="relative z-20 flex flex-col items-center gap-4 pb-1">
        <h2
          id="discord-cta-heading"
          class="text-xl md:text-2xl text-center font-medium text-white"
        >
          רוצים להישאר מעודכנים דרך <span dir="ltr">Discord</span>?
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

    <section aria-labelledby="discord-related-heading" class="space-y-4">
      <h2
        id="discord-related-heading"
        class="text-2xl font-semibold tracking-tight text-ink-900"
      >
        תכונות קשורות להמשך
      </h2>

      <div class="rounded-xl border border-ink-100 bg-white p-5 shadow-sm">
        <h3 class="text-lg font-semibold text-ink-900">
          הפעלת התראות <span dir="ltr">Slack</span> על תגובות
        </h3>
        <p class="mt-2 text-ink-600">
          מעדיפים <span dir="ltr">Slack</span>? אפשר לקבל גם שם התראות מיידיות
          על תגובות לטופס (בחבילות <span dir="ltr">Basic</span> ומעלה), עם תוכן
          הודעה מותאם וטריגרים מותנים.
        </p>
        <p class="mt-3">
          <NuxtLink
            to="/integrations/how-to-enable-slack-notifications-on-your-form"
            class="inline-flex items-center gap-1 font-medium text-brand-600 transition-colors hover:text-brand-700"
          >
            למדריך התראות <span dir="ltr">Slack</span>
            <UIcon name="i-heroicons-arrow-left" class="h-4 w-4" />
          </NuxtLink>
        </p>
      </div>
    </section>

    <section
      aria-labelledby="discord-faq-heading"
      class="rounded-lg bg-white z-10 pt-4"
    >
      <h2
        id="discord-faq-heading"
        class="text-2xl font-semibold tracking-tight text-ink-900"
      >
        שאלות נפוצות
      </h2>
      <dl class="pt-4 space-y-6">
        <div class="space-y-2">
          <dt class="font-semibold text-neutral-900 dark:text-neutral-100">
            האם אפשר לכלול את תשובות הטופס בהודעת <span dir="ltr">Discord</span>?
          </dt>
          <dd class="leading-6 text-neutral-600 dark:text-neutral-400">
            כן, בחבילות <span dir="ltr">Basic</span> ומעלה.
            אפשר להשתמש בשדות דינמיים כדי להציג בתוך ההודעה את התשובות
            שנשלחו בטופס.
          </dd>
        </div>
        <div class="space-y-2">
          <dt class="font-semibold text-neutral-900 dark:text-neutral-100">
            האם התראות <span dir="ltr">Discord</span> זמינות בחבילה החינמית?
          </dt>
          <dd class="leading-6 text-neutral-600 dark:text-neutral-400">
            לא. התראות <span dir="ltr">Discord</span> זמינות בחבילות
            <span dir="ltr">Basic</span> ומעלה.
          </dd>
        </div>
        <div class="space-y-2">
          <dt class="font-semibold text-neutral-900 dark:text-neutral-100">
            האם אפשר לקבוע מתי ההתראות יישלחו?
          </dt>
          <dd class="leading-6 text-neutral-600 dark:text-neutral-400">
            בהחלט, בחבילות <span dir="ltr">Basic</span> ומעלה.
            אפשר להגדיר לוגיקה מותנית כך שהודעות
            <span dir="ltr">Discord</span> יישלחו רק כאשר מתקיימים תנאים מסוימים.
          </dd>
        </div>
      </dl>
    </section>
  </article>
</template>

<script setup>
// Fully-localized Hebrew body for the Discord integration article.
</script>