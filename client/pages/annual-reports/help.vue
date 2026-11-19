<template>
  <div class="mx-auto w-full max-w-3xl p-4 sm:p-6">
    <AppBreadcrumbs :items="breadcrumbs" />
    <article class="rounded-xl border border-neutral-200 bg-white p-6">
      <h1 class="text-2xl font-semibold text-ink-900">איך שולחים דוח שנתי לחתימה מרחוק</h1>
      <p class="mt-3 text-sm leading-7 text-ink-700">
        מעלים את הדוח השנתי של הלקוח כקובץ PDF ושולחים אותו לחתימה בפעולה אחת. הלקוח מזדהה לפני שהדוח מוצג לו,
        קורא אותו כשהוא נעול לשינויים, מאשר שקרא וחותם בציור חתימה. כל פעולה נרשמת ביומן אירועים, ובסוף שניכם
        מקבלים עותק חתום עם דף "נתיב החתימה".
      </p>

      <div class="mt-6 space-y-6 text-sm leading-7 text-ink-700">
        <section aria-labelledby="help-send">
          <h2 id="help-send" class="text-base font-semibold text-ink-900">שליחה</h2>
          <ol class="mt-2 list-decimal space-y-1 ps-5">
            <li>בעמוד "דוחות שנתיים" בוחרים "שליחת דוח לחתימה".</li>
            <li>ממלאים את שם הלקוח ואת כתובת הדוא"ל שלו. טלפון נייד אינו חובה.</li>
            <li>מעלים את קובץ הדוח, בוחרים את עמוד החתימה ולוחצים על העמוד במקום שבו הלקוח צריך לחתום.</li>
            <li>
              בוחרים איך הלקוח יזדהה לפני שהדוח ייפתח: קוד חד-פעמי שיישלח אליו, פרט מזהה שסיכמתם מראש
              (למשל תאריך הנפקת תעודת הזהות), או שניהם. מהפרט המזהה נשמרת רק טביעה מוצפנת.
            </li>
            <li>
              מאשרים את ההצהרה: איך זיהיתם את הלקוח (זיהוי פיזי אצלכם או היכרות מוקדמת) ושכתובת הדוא"ל והטלפון
              שייכים לו. ההצהרה נרשמת עם השעה וכתובת ה-IP שלכם.
            </li>
            <li>לוחצים "שליחה ללקוח". הלקוח מקבל הודעה עם קישור אישי, בלי הדוח ובלי קוד.</li>
          </ol>
        </section>

        <section aria-labelledby="help-client">
          <h2 id="help-client" class="text-base font-semibold text-ink-900">מה הלקוח עושה</h2>
          <ol class="mt-2 list-decimal space-y-1 ps-5">
            <li>פותח את הקישור ורואה מי שלח את הבקשה. הדוח עצמו עוד לא מוצג.</li>
            <li>מבקש קוד חד-פעמי, שמגיע אליו בהודעה נפרדת, ו/או מזין את הפרט המזהה.</li>
            <li>קורא את הדוח, שמוצג לקריאה בלבד.</li>
            <li>מסמן "קראתי את המסמך שהוצג לי לפני החתימה עליו".</li>
            <li>מצייר חתימה, מאשר את ההסכמה לחתימה אלקטרונית וחותם.</li>
            <li>מוריד את העותק החתום. עותק נשלח גם לדוא"ל שלו.</li>
          </ol>
        </section>

        <section aria-labelledby="help-limits">
          <h2 id="help-limits" class="text-base font-semibold text-ink-900">מגבלות</h2>
          <ul class="mt-2 list-disc space-y-1 ps-5">
            <li>קובץ PDF עד 25 MB ועד 100 עמודים, בלי הצפנה ובלי חתימות דיגיטליות קיימות.</li>
            <li>הקישור בתוקף 30 יום. "שליחה מחדש" שולחת קישור חדש, והקישור הקודם מפסיק לעבוד.</li>
            <li>כל דוח נחתם פעם אחת. כל דוח שנחתם נספר כמסמך חתום אחד במסלול.</li>
            <li>
              החתימה היא ציור חתימה בלבד. לקוח שאינו יכול לצייר חתימה יכול לחתום אצלכם במשרד.
            </li>
            <li>SMS זמין רק כשהוא פעיל בסביבת העבודה ורק אם הלקוח הסכים לקבל מכם הודעות. אחרת הכול נשלח בדוא"ל.</li>
          </ul>
        </section>

        <section aria-labelledby="help-recorded">
          <h2 id="help-recorded" class="text-base font-semibold text-ink-900">מה נשמר</h2>
          <ul class="mt-2 list-disc space-y-1 ps-5">
            <li>מי יצר את המסמך ומתי, מי שלח אותו ומאיזו כתובת IP, מי חתם, מתי ומאיזו כתובת IP.</li>
            <li>ההצהרה שלכם על הזיהוי הראשוני, אמצעי ההזדהות של הלקוח ואישור הקריאה, עם טביעת SHA-256 של הנוסח.</li>
            <li>טביעת SHA-256 של הקובץ שנשלח. אם הקובץ בטופס יוחלף, הלקוח לא יוכל לחתום והשינוי יירשם.</li>
            <li>
              יומן אירועים של כל פעולה של כל גורם, עם מועד השרת. כל רשומה קשורה בטביעה לרשומה שלפניה, כך שעריכה,
              מחיקה או שינוי סדר מתגלים. את היומן רואים ב"פרטים ויומן".
            </li>
          </ul>
        </section>

        <section aria-labelledby="help-after">
          <h2 id="help-after" class="text-base font-semibold text-ink-900">אחרי החתימה</h2>
          <p class="mt-2">
            עותק PDF חתום, ובסופו דף "נתיב החתימה", נשלח אליכם ואל הלקוח. אפשר להוריד אותו גם מכאן. את הדוח החתום
            משדרים ברשות המסים במערכת לשידור דוחות מקוונים, כרגיל. הדוח החתום נעול לשינויים: גם אתם ועמיתיכם לא
            יכולים לערוך אותו, וכל ניסיון כזה נדחה ונרשם ביומן. כדי לתקן דוח, שולחים ללקוח דוח מתוקן לחתימה חדשה.
            כל שינוי בקובץ החתום יגרום לכך שלא יתאים עוד לרשומה שנשמרה ב-Formy.
          </p>
        </section>

        <section aria-labelledby="help-scope">
          <h2 id="help-scope" class="text-base font-semibold text-ink-900">חשוב לדעת</h2>
          <p class="mt-2">
            זו חתימה אלקטרונית רגילה. קוד חד-פעמי מראה שהלקוח קיבל גישה לתיבת הדוא"ל או לטלפון, ולא מעבר לכך.
            האחריות לזיהוי הראשוני של הלקוח ולשידור הדוח נשארת שלכם.
          </p>
        </section>
      </div>

      <NuxtLink :to="{ name: 'annual-reports' }" class="mt-6 inline-flex min-h-11 items-center text-sm font-medium text-brand-700 underline-offset-2 hover:underline">
        חזרה לדוחות השנתיים
      </NuxtLink>
    </article>
  </div>
</template>

<script setup>
import AppBreadcrumbs from '~/components/dashboard/AppBreadcrumbs.vue'

definePageMeta({ middleware: ['auth'], layout: 'dashboard' })

useOpnSeoMeta({ title: 'עזרה: דוחות שנתיים לחתימה', robots: 'noindex, nofollow' })

const breadcrumbs = [
  { label: 'דוחות שנתיים', to: { name: 'annual-reports' } },
  { label: 'עזרה' },
]
</script>
