<template>
  <article
    dir="rtl"
    lang="he"
    class="integration-article mt-6 space-y-8 text-start text-ink-700 leading-7"
  >
    <section aria-labelledby="stripe-eligibility-heading" class="rounded-lg border border-brand-200 bg-brand-50/60 p-5">
      <h2 id="stripe-eligibility-heading" class="text-xl font-semibold text-ink-900">
        לפני החיבור: זמינות וזכאות העסק
      </h2>
      <p v-if="paymentsEnabled !== true" class="mt-3 font-semibold">
        גבייה בתוך הטופס אינה זמינה כעת באתר. פתיחת חשבון או שדרוג מנוי אינם מפעילים סליקה.
      </p>
      <p class="mt-3">
        המדריך מתאר תשלום חד-פעמי בכרטיס, רק כאשר חיבור Stripe זמין וחשבון העסק זכאי לחיוב ולזיכוי.
        ILS ולקוח ישראלי אינם אישור לסליקה עבור ישות ישראלית או לזיכוי בבנק בישראל.
        <NuxtLink to="/features/payment-forms#eligibility" class="font-semibold text-brand-700 underline">
          בדקו את תנאי הזמינות והזכאות לפני פתיחת חשבון לצורך גבייה.
        </NuxtLink>
      </p>
    </section>
    <figure class="overflow-hidden rounded-lg border border-ink-100 bg-white shadow-sm">
      <img
        src="/img/auth/formy-product-proof-540.webp"
        alt="המחשה של שדות בטופס Formy בעברית"
        width="540"
        height="790"
        class="block max-h-96 w-full object-contain"
        loading="lazy"
        decoding="async"
      >
      <figcaption class="border-t border-ink-100 p-3 text-sm text-ink-600">
        המחשה של שדות הטופס, לא מסך סליקה פעיל. זמינות התשלום וזכאות העסק נבדקות בנפרד.
      </figcaption>
    </figure>

    <div class="space-y-4 text-base">
      <p>
        החיבור המתואר משתמש ב-OAuth ובחיוב ישיר בחשבון <span dir="ltr">Stripe</span>
        המחובר. חשבון קיים או השלמת OAuth אינם מבטיחים שהחשבון מורשה לגבות או לקבל זיכויים.
      </p>
      <p>
        Stripe מתעדת גם הסדרי Express ו-Custom הכוללים את ישראל בתנאים מסוימים.
        אין להסיק מכך שהם נתמכים בחיבור זה. אפשר להשתמש בטפסי הרשמה לאיסוף פרטים גם ללא גבייה.
      </p>
    </div>

    <section aria-labelledby="stripe-benefits-heading" class="space-y-4">
      <h2
        id="stripe-benefits-heading"
        class="text-2xl font-semibold tracking-tight text-ink-900"
      >
        למה להוסיף שדה תשלום לטופס?
      </h2>
      <ul class="grid gap-4 sm:grid-cols-3">
        <li class="rounded-lg border border-ink-100 bg-white p-4 shadow-sm">
          <UIcon
            name="i-heroicons-credit-card"
            class="mb-3 h-6 w-6 text-brand-600"
          />
          <p class="font-semibold text-ink-900">
            פרטים ותשלום חד-פעמי
          </p>
          <p class="mt-1 text-sm leading-6 text-ink-600">
            בחיבור זמין לחשבון זכאי אפשר להוסיף שלב תשלום בכרטיס. בדקו את התהליך לפני שמבטיחים גבייה למשיבים.
          </p>
        </li>
        <li class="rounded-lg border border-ink-100 bg-white p-4 shadow-sm">
          <UIcon
            name="i-heroicons-shield-check"
            class="mb-3 h-6 w-6 text-brand-600"
          />
          <p class="font-semibold text-ink-900">
            הזנת כרטיס ב-Stripe Elements
          </p>
          <p class="mt-1 text-sm leading-6 text-ink-600">
            פרטי כרטיס מזינים רק ברכיב התשלום, לא בשדה טקסט. השימוש ברכיב אינו פטור מחובות PCI של העסק.
          </p>
        </li>
        <li class="rounded-lg border border-ink-100 bg-white p-4 shadow-sm">
          <UIcon
            name="i-heroicons-globe-alt"
            class="mb-3 h-6 w-6 text-brand-600"
          />
          <p class="font-semibold text-ink-900">
            תמיכה בכמה מטבעות
          </p>
          <p class="mt-1 text-sm leading-6 text-ink-600">
            בוחרים מטבע נתמך בחשבון. מטבע החיוב שונה ממטבע הזיכוי ואינו קובע את זכאות העסק.
          </p>
        </li>
      </ul>
    </section>

    <section aria-labelledby="stripe-steps-heading" class="space-y-4">
      <h2
        id="stripe-steps-heading"
        class="text-2xl font-semibold tracking-tight text-ink-900"
      >
        הגדרה רק לאחר אימות זמינות וזכאות
      </h2>

      <ol class="space-y-5">
        <li class="rounded-lg border border-ink-100 bg-white p-5 shadow-sm">
          <p class="flex items-baseline gap-3">
            <span class="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand-50 text-sm font-semibold text-brand-700 ring-1 ring-inset ring-brand-200">
              1
            </span>
            <span class="font-semibold text-ink-900">פתחו את הטופס בעורך</span>
          </p>
          <p class="mt-2 ms-10 text-ink-600">
            לאחר בדיקת הזמינות וזכאות החשבון, פתחו את הטופס בעורך. אם הגבייה אינה זמינה, אפשר להכין טופס הרשמה ללא תשלום.
          </p>
        </li>

        <li class="rounded-lg border border-ink-100 bg-white p-5 shadow-sm">
          <p class="flex items-baseline gap-3">
            <span class="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand-50 text-sm font-semibold text-brand-700 ring-1 ring-inset ring-brand-200">
              2
            </span>
            <span class="font-semibold text-ink-900">לחצו על "הוספת בלוק"</span>
          </p>
          <p class="mt-2 ms-10 text-ink-600">
            פתחו את תפריט הבלוקים מתוך העורך כדי לבחור איזה רכיב להוסיף לטופס.
          </p>
        </li>

        <li class="rounded-lg border border-ink-100 bg-white p-5 shadow-sm">
          <p class="flex items-baseline gap-3">
            <span class="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand-50 text-sm font-semibold text-brand-700 ring-1 ring-inset ring-brand-200">
              3
            </span>
            <span class="font-semibold text-ink-900">בחרו את בלוק "תשלום"</span>
          </p>
          <p class="mt-2 ms-10 text-ink-600">
            בחיבור זמין בחרו <span class="font-medium text-ink-900">תשלום</span>.
            אם הבלוק אינו זמין, אין להחליף אותו בשדה טקסט לאיסוף פרטי כרטיס.
          </p>
        </li>

        <li class="rounded-lg border border-ink-100 bg-white p-5 shadow-sm">
          <p class="flex items-baseline gap-3">
            <span class="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand-50 text-sm font-semibold text-brand-700 ring-1 ring-inset ring-brand-200">
              4
            </span>
            <span class="font-semibold text-ink-900">חברו חשבון Stripe</span>
          </p>
          <p class="mt-2 ms-10 text-ink-600">
            אם כבר חיברתם חשבון עסק זכאי ב-<span dir="ltr">Stripe</span>, בחרו אותו מהרשימה.
            אם לא, לחצו על <span class="font-medium text-ink-900">חיבור חשבון Stripe</span>
            כדי להתחיל את החיבור. הרשאת OAuth אינה אישור לזכאות לחיוב ולזיכוי.
          </p>
        </li>

        <li class="rounded-lg border border-ink-100 bg-white p-5 shadow-sm">
          <p class="flex items-baseline gap-3">
            <span class="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand-50 text-sm font-semibold text-brand-700 ring-1 ring-inset ring-brand-200">
              5
            </span>
            <span class="font-semibold text-ink-900">אמתו את החיבור מול Stripe</span>
          </p>
          <p class="mt-2 ms-10 text-ink-600">
            השלימו את ההתחברות וההרשאה באתר Stripe. בדקו בחשבון את דרישות האימות הפתוחות,
            אפשרות החיוב והגדרות הזיכוי; חזרה לעורך אינה הוכחה שכל הדרישות הושלמו.
          </p>
        </li>

        <li class="rounded-lg border border-ink-100 bg-white p-5 shadow-sm">
          <p class="flex items-baseline gap-3">
            <span class="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand-50 text-sm font-semibold text-brand-700 ring-1 ring-inset ring-brand-200">
              6
            </span>
            <span class="font-semibold text-ink-900">הגדירו מטבע, סכום ותיאור</span>
          </p>
          <p class="mt-2 ms-10 text-ink-600">
            לאחר החיבור תחזרו לעורך הטפסים. הגדירו את המטבע, למשל
            <span dir="ltr">USD</span> או <span dir="ltr">EUR</span>, את הסכום לחיוב,
            ואת שם השדה או התיאור שמסבירים ללקוחות על מה הם משלמים.
          </p>
        </li>

        <li class="rounded-lg border border-ink-100 bg-white p-5 shadow-sm">
          <p class="flex items-baseline gap-3">
            <span class="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand-50 text-sm font-semibold text-brand-700 ring-1 ring-inset ring-brand-200">
              7
            </span>
            <span class="font-semibold text-ink-900">בדקו ופרסמו את הטופס</span>
          </p>
          <p class="mt-2 ms-10 text-ink-600">
            בדקו תצוגה, ולאחר מכן הצלחה, כישלון, ניסיון חוזר, החזר ואישור תשלום
            בסביבת בדיקה מאושרת ובמצב בדיקה בלבד. תצוגה מקדימה אינה מצב בדיקה של Stripe.
            אל תפרסמו גבייה לפני שאומתו החשבון והמסלול בפועל.
          </p>
        </li>
      </ol>

      <p class="rounded-lg bg-brand-50/60 p-4 text-sm text-ink-700 ring-1 ring-inset ring-brand-100">
        הגשה ב-Formy אינה הוכחה לזיכוי בנקאי. תשלום נדרש שנכשל עוצר את השליחה הסופית,
        בלי הבטחה להגשה שמורה בהמתנה לתשלום. את מצב העסקה וההחזר בודקים ב-Stripe.
      </p>
    </section>

    <section aria-labelledby="stripe-safety-heading" class="space-y-3">
      <h2
        id="stripe-safety-heading"
        class="text-2xl font-semibold tracking-tight text-ink-900"
      >
        האם זה בטוח?
      </h2>
      <p>
        Stripe Elements מצמצם טיפול ישיר בפרטי כרטיס. לפי
        <a href="https://docs.stripe.com/security/guide" class="text-brand-700 underline">הנחיות Stripe</a>,
        PCI הוא אחריות משותפת והעסק צריך לבדוק את חובותיו וההצהרה השנתית.
        אין כאן אישור לעמידה בדין או הבטחה למניעת הכחשות עסקה.
      </p>
    </section>

    <section aria-labelledby="stripe-help-heading" class="space-y-3">
      <h2
        id="stripe-help-heading"
        class="text-2xl font-semibold tracking-tight text-ink-900"
      >
        צריכים עזרה? אנחנו כאן
      </h2>
      <p>
        אם נתקלתם בקושי או שיש לכם שאלה במהלך ההגדרה, פנו לצוות התמיכה שלנו.
        התמיכה יכולה להסביר את זמינות החיבור; זכאות הישות העסקית והסדרי הזיכוי דורשים אישור מול Stripe.
      </p>
    </section>

    <section
      aria-labelledby="stripe-cta-heading"
      class="relative z-10 overflow-hidden rounded-lg bg-gradient-to-r from-accent-500 to-brand-600 p-8 shadow-ld"
    >
      <div class="pointer-events-none absolute inset-x-0 top-0 h-24 bg-white/15 blur-2xl" aria-hidden="true" />
      <div class="relative z-20 flex flex-col items-center gap-4 pb-1">
        <h2
          id="stripe-cta-heading"
          class="text-center text-xl font-medium text-white md:text-2xl"
        >
          בדקו התאמה לפני פתיחת חשבון לצורך גבייה
        </h2>
        <UButton
          to="/features/payment-forms#eligibility"
          color="neutral"
          variant="outline"
          class="hover:no-underline"
          icon="i-heroicons-arrow-left"
          trailing
        >
          זמינות, זכאות ומגבלות התשלום
        </UButton>
      </div>
    </section>

    <section aria-labelledby="stripe-related-heading" class="space-y-4">
      <h2
        id="stripe-related-heading"
        class="text-2xl font-semibold tracking-tight text-ink-900"
      >
        מה החיבור אינו כולל
      </h2>
      <div class="rounded-lg border border-ink-100 bg-white p-5 shadow-sm">
        <h3 class="text-lg font-semibold text-ink-900">
          תשלום חד-פעמי אינו מנוי
        </h3>
        <p class="mt-2 text-ink-600">
          החיבור יוצר PaymentIntent לתשלום חד-פעמי, לא מנוי או חיוב חוזר.
          Bit ו-PayPal אינם מובנים בשדה זה. רכישת מנוי Formy דרך Paddle
          נפרדת מגביית כסף ממשיבים עבור העסק שלכם.
        </p>
        <p class="mt-3">
          <a
            href="https://docs.stripe.com/connect/direct-charges"
            target="_blank"
            rel="noopener"
            class="inline-flex items-center gap-1 font-medium text-brand-600 transition-colors hover:text-brand-700"
          >
            תיעוד Stripe על חיובים ישירים
            <UIcon name="i-heroicons-arrow-left" class="h-4 w-4" />
          </a>
        </p>
      </div>
    </section>

    <section
      aria-labelledby="stripe-faq-heading"
      class="rounded-lg bg-white pt-4"
    >
      <h2
        id="stripe-faq-heading"
        class="text-2xl font-semibold tracking-tight text-ink-900"
      >
        שאלות נפוצות
      </h2>
      <dl class="pt-4 space-y-6">
        <div class="space-y-2">
          <dt class="font-semibold text-neutral-900 dark:text-neutral-100">
            האם אפשר לקבל תשלומים בכמה מטבעות?
          </dt>
          <dd class="leading-6 text-neutral-600 dark:text-neutral-400">
            כרגע אין גבייה בתוך הטופס, ולכן אין בו גם בחירת מטבע. את הלקוח שולחים לעמוד התשלום של העסק, בקישור בהודעת התודה בכל המסלולים או בהפניה אוטומטית מ-Lite, והמטבע נקבע שם.
          </dd>
        </div>
        <div class="space-y-2">
          <dt class="font-semibold text-neutral-900 dark:text-neutral-100">
            איך אדע שהתשלומים מאובטחים?
          </dt>
          <dd class="leading-6 text-neutral-600 dark:text-neutral-400">
            כרגע אין גבייה בתוך הטופס: את התשלום מבצעים בעמוד התשלום של העסק. אין לבקש פרטי כרטיס בשדות הטופס, ו-Formy דוחה תשובה בשדה טקסט שיש בה מספר כרטיס אשראי. אם תופעל גבייה בתוך הטופס, הכרטיס יוזן ב-Stripe Elements, וגם אז העסק לא פטור מחובות PCI.
          </dd>
        </div>
        <div class="space-y-2">
          <dt class="font-semibold text-neutral-900 dark:text-neutral-100">
            האם אפשר להציע תשלומים מבוססי מנוי?
          </dt>
          <dd class="leading-6 text-neutral-600 dark:text-neutral-400">
            לא בחיבור המתואר כאן. גבייה בתוך הטופס אינה זמינה כרגע, וגם אם תופעל, שדה התשלום מיועד לתשלום חד-פעמי ולא למנוי Stripe. מנוי Formy הוא חיוב נפרד עבור השימוש במערכת.
          </dd>
        </div>
        <div class="space-y-2">
          <dt class="font-semibold text-neutral-900 dark:text-neutral-100">
            האם אישור Stripe הוא מסמך מס ישראלי?
          </dt>
          <dd class="leading-6 text-neutral-600 dark:text-neutral-400">
            לא בהכרח, ו-Formy עצמה לא מפיקה קבלות. מ-Basic יש ב-Formy חיבור לחשבונית ירוקה (Morning) שמפיק חשבונית מס, אחרי שמחברים חשבון Morning. אישור הגשה ומסמך מס הם נפרדים ודורשים הגדרה ובדיקה משלהם.
          </dd>
        </div>
      </dl>
    </section>
  </article>
</template>

<script setup>
const paymentsEnabled = useFeatureFlagRef('payments.enabled', false)
</script>