<template>
  <article
    dir="rtl"
    class="integration-article text-ink-700 leading-7 space-y-8 mt-6"
  >
    <!-- Intro -->
    <div class="space-y-4 text-base">
      <p>
        מי שממלא טופס רוצה לדעת שהפרטים שלו הגיעו. ב-Formy אפשר לשלוח לכתובת
        שהמשיב הזין בטופס אימייל בנוסח שלכם, עם סיכום התשובות ועותק PDF של
        התגובה.
      </p>
      <p>
        שליחה לכתובת שמוזנת בטופס זמינה במסלול Lite ומעלה. במסלול Free התראות
        האימייל נשלחות רק לכתובת האימייל שלכם.
      </p>
    </div>

    <!-- What the respondent receives -->
    <section aria-labelledby="email-confirmation-contents-heading" class="space-y-4">
      <h2
        id="email-confirmation-contents-heading"
        class="text-xl font-semibold tracking-tight text-ink-900"
      >
        מה המשיב מקבל
      </h2>
      <ul class="grid gap-4 sm:grid-cols-2">
        <li class="flex items-start gap-3 rounded-xl border border-ink-100 bg-white p-4 shadow-sm">
          <LandingIcon
            name="receipt"
            class="h-6 w-6 shrink-0 text-brand-600"
          />
          <div>
            <p class="font-semibold text-ink-900">סיכום התשובות</p>
            <p class="mt-1 text-sm text-ink-600">
              אפשר לכלול במייל את פרטי התגובה, כך שלמשיב יישאר תיעוד של מה
              שמסר.
            </p>
          </div>
        </li>
        <li class="flex items-start gap-3 rounded-xl border border-ink-100 bg-white p-4 shadow-sm">
          <LandingIcon
            name="contract"
            class="h-6 w-6 shrink-0 text-brand-600"
          />
          <div>
            <p class="font-semibold text-ink-900">עותק PDF</p>
            <p class="mt-1 text-sm text-ink-600">
              כשמפעילים את השליחה מהגדרות שדה האימייל, מצורף למייל עותק PDF של
              התגובה, כולל חתימות אם יש כאלה בטופס.
            </p>
          </div>
        </li>
        <li class="flex items-start gap-3 rounded-xl border border-ink-100 bg-white p-4 shadow-sm">
          <LandingIcon
            name="pen"
            class="h-6 w-6 shrink-0 text-brand-600"
          />
          <div>
            <p class="font-semibold text-ink-900">נוסח משלכם</p>
            <p class="mt-1 text-sm text-ink-600">
              כתבו נושא ותוכן משלכם ושלבו בהם תשובות מהטופס, למשל את שם המשיב.
            </p>
          </div>
        </li>
        <li class="flex items-start gap-3 rounded-xl border border-ink-100 bg-white p-4 shadow-sm">
          <LandingIcon
            name="branch"
            class="h-6 w-6 shrink-0 text-brand-600"
          />
          <div>
            <p class="font-semibold text-ink-900">שליחה לפי תנאים</p>
            <p class="mt-1 text-sm text-ink-600">
              הגדירו לוגיקה, כך שהמייל יישלח רק כשהתשובות בטופס עומדות בתנאים
              שבחרתם.
            </p>
          </div>
        </li>
      </ul>
    </section>

    <!-- Step-by-step -->
    <section aria-labelledby="email-confirmation-steps-heading" class="space-y-4">
      <h2
        id="email-confirmation-steps-heading"
        class="text-2xl font-semibold tracking-tight text-ink-900"
      >
        איך מפעילים אישור באימייל למשיבים
      </h2>
      <p>
        הדרך המהירה מתחילה בשדה האימייל שבטופס:
      </p>

      <ol class="space-y-5">
        <li class="rounded-xl border border-ink-100 bg-white p-5 shadow-sm">
          <p class="flex items-baseline gap-3">
            <span class="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-brand-50 text-sm font-semibold text-brand-700">
              1
            </span>
            <span class="font-semibold text-ink-900">פתחו את הטופס בעורך</span>
          </p>
          <p class="mt-2 ms-10 text-ink-600">
            היכנסו ל<NuxtLink to="/home" class="font-medium text-brand-600 hover:text-brand-700">דשבורד של Formy</NuxtLink>
            ופתחו לעריכה את הטופס שאליו תרצו להוסיף אישור.
          </p>
        </li>

        <li class="rounded-xl border border-ink-100 bg-white p-5 shadow-sm">
          <p class="flex items-baseline gap-3">
            <span class="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-brand-50 text-sm font-semibold text-brand-700">
              2
            </span>
            <span class="font-semibold text-ink-900">בחרו את שדה האימייל</span>
          </p>
          <p class="mt-2 ms-10 text-ink-600">
            לחצו על השדה שבו המשיבים מזינים את כתובת האימייל שלהם. אם אין כזה
            בטופס, הוסיפו שדה מסוג אימייל.
          </p>
        </li>

        <li class="rounded-xl border border-ink-100 bg-white p-5 shadow-sm">
          <p class="flex items-baseline gap-3">
            <span class="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-brand-50 text-sm font-semibold text-brand-700">
              3
            </span>
            <span class="font-semibold text-ink-900">הפעילו שליחת עותק</span>
          </p>
          <p class="mt-2 ms-10 text-ink-600">
            בהגדרות השדה, באזור
            <span class="font-medium text-ink-900">שליחת עותק מהטופס</span>,
            לחצו על
            <span class="font-medium text-ink-900">הפעלת שליחת עותק</span>.
            מעכשיו, אחרי כל שליחה של הטופס יישלח לכתובת שבשדה מייל עם עותק PDF
            של התגובה.
          </p>
        </li>

        <li class="rounded-xl border border-ink-100 bg-white p-5 shadow-sm">
          <p class="flex items-baseline gap-3">
            <span class="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-brand-50 text-sm font-semibold text-brand-700">
              4
            </span>
            <span class="font-semibold text-ink-900">סמנו את השדה כשדה חובה</span>
          </p>
          <p class="mt-2 ms-10 text-ink-600">
            אם השדה יישאר ריק, לא יהיה לאן לשלוח את העותק.
          </p>
        </li>

        <li class="rounded-xl border border-ink-100 bg-white p-5 shadow-sm">
          <p class="flex items-baseline gap-3">
            <span class="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-brand-50 text-sm font-semibold text-brand-700">
              5
            </span>
            <span class="font-semibold text-ink-900">נסחו את הנושא והתוכן</span>
          </p>
          <p class="mt-2 ms-10 text-ink-600">
            לחצו על
            <span class="font-medium text-ink-900">עריכת נושא ותוכן</span>
            כדי לכתוב הודעה משלכם. העותק נשלח כהתראת אימייל נפרדת, כך שהנוסח שלו
            לא משנה את ההתראות שנשלחות אליכם.
          </p>
        </li>
      </ol>

      <h3 class="pt-2 text-lg font-semibold text-ink-900">
        דרך נוספת: הוספת המשיב להתראת אימייל
      </h3>
      <p>
        בלשונית
        <span class="font-medium text-ink-900">אינטגרציות</span>
        של הטופס בחרו
        <span class="font-medium text-ink-900">התראת אימייל</span>.
        בשדה
        <span class="font-medium text-ink-900">שליחה אל</span>
        לחצו על
        <span class="font-medium text-ink-900">הוספת שדה אימייל</span>
        ובחרו את השדה. באותו מסך מגדירים את שם השולח, הנושא, התוכן, כתובת
        למענה ואם לכלול את נתוני הטופס, ובהגדרת הלוגיקה קובעים מתי המייל
        יישלח.
      </p>
      <p>
        כל הנמענים של אותה התראה מקבלים את אותו מייל. אם ההתראה נשלחת גם אליכם,
        נסחו אותה כך שתתאים גם למשיב, או צרו התראה נפרדת למשיבים.
      </p>

      <p class="rounded-lg bg-brand-50/60 p-4 text-sm text-ink-700 ring-1 ring-inset ring-brand-100">
        לפני שמפרסמים, שלחו תגובת בדיקה עם כתובת שבשליטתכם ובדקו שהמייל הגיע.
        אם הוא לא מופיע בתיבה, חפשו גם בתיקיית הספאם.
      </p>
    </section>

    <!-- CTA card (same visual language as the other integration bodies) -->
    <section
      aria-labelledby="email-confirmation-cta-heading"
      class="rounded-lg relative bg-gradient-to-r from-accent-500 to-brand-600 shadow-ld p-8 z-10"
    >
      <div class="relative z-20 flex flex-col items-center gap-4 pb-1">
        <h2
          id="email-confirmation-cta-heading"
          class="text-xl md:text-2xl text-center font-medium text-white"
        >
          רוצים שכל משיב יקבל אישור על הפרטים ששלח?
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
    <section aria-labelledby="email-confirmation-related-heading" class="space-y-4">
      <h2
        id="email-confirmation-related-heading"
        class="text-2xl font-semibold tracking-tight text-ink-900"
      >
        להעמיק בעולם האינטגרציות
      </h2>

      <div class="rounded-xl border border-ink-100 bg-white p-5 shadow-sm">
        <h3 class="text-lg font-semibold text-ink-900">
          התראות לצוות ב-Slack
        </h3>
        <p class="mt-2 text-ink-600">
          לצד האישור שנשלח למשיב, אפשר לשלוח כל תגובה חדשה גם לערוץ ה-Slack של
          הצוות (במסלול Basic ומעלה).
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

    <!-- FAQ: mirrored verbatim in data/seo/integration-faqs.js for FAQPage JSON-LD -->
    <section
      aria-labelledby="email-confirmation-faq-heading"
      class="rounded-lg bg-white z-10 pt-4"
    >
      <h2
        id="email-confirmation-faq-heading"
        class="text-2xl font-semibold tracking-tight text-ink-900"
      >
        שאלות נפוצות
      </h2>
      <dl class="pt-4 space-y-6">
        <div class="space-y-2">
          <dt class="font-semibold text-neutral-900 dark:text-neutral-100">
            האם אפשר לשלוח אישור למשיבים במסלול Free?
          </dt>
          <dd class="leading-6 text-neutral-600 dark:text-neutral-400">
            לא. במסלול Free התראות האימייל נשלחות רק לכתובת האימייל שלכם. שליחה
            לכתובת שהמשיב הזין בטופס זמינה במסלול Lite ומעלה.
          </dd>
        </div>
        <div class="space-y-2">
          <dt class="font-semibold text-neutral-900 dark:text-neutral-100">
            מה המשיב יקבל במייל?
          </dt>
          <dd class="leading-6 text-neutral-600 dark:text-neutral-400">
            את הנושא והתוכן שהגדרתם (השליחה למשיב זמינה במסלול Lite ומעלה).
            כשמפעילים את השליחה מהגדרות שדה האימייל,
            המייל כולל כברירת מחדל גם את פרטי התגובה ועותק PDF שלה. בהתראת
            אימייל מלשונית האינטגרציות, פרטי התגובה נכללים כשהאפשרות "כלול נתוני
            טופס" פעילה.
          </dd>
        </div>
        <div class="space-y-2">
          <dt class="font-semibold text-neutral-900 dark:text-neutral-100">
            אפשר לשלוח את האישור רק בחלק מהמקרים?
          </dt>
          <dd class="leading-6 text-neutral-600 dark:text-neutral-400">
            כן. בהגדרת הלוגיקה של התראת האימייל אפשר לקבוע שהמייל יישלח רק
            כשהתשובות עומדות בתנאים שבחרתם. שליחת המייל למשיב זמינה במסלול Lite ומעלה.
          </dd>
        </div>
        <div class="space-y-2">
          <dt class="font-semibold text-neutral-900 dark:text-neutral-100">
            מאיזו כתובת נשלח המייל?
          </dt>
          <dd class="leading-6 text-neutral-600 dark:text-neutral-400">
            מכתובת המערכת של Formy, עם שם השולח שהגדרתם. תשובה של המשיב תגיע
            לכתובת שהגדרתם ב"מענה אל", ואם לא הגדרתם כתובת, לכתובת האימייל שלכם.
            כדי לשלוח מהדומיין שלכם צריך SMTP מותאם, שזמין במסלול Pro.
          </dd>
        </div>
      </dl>
    </section>
  </article>
</template>

<script setup>
// Hebrew body for `/integrations/how-to-send-an-email-submission-confirmation-
// to-form-respondents`. It describes the two ways the product actually sends a
// respondent a copy: the email field's "שליחת עותק מהטופס" panel
// (EmailFieldSubmissionCopyService) and an email notification with the field
// added as a recipient (EmailIntegration.vue). Both need the
// `email_advanced_recipients` entitlement, which starts at Lite. The page-level
// <h1>, breadcrumb, SEO and footer stay in `pages/integrations/[slug].vue`.
</script>
