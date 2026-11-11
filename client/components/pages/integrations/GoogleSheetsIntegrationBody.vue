<template>
  <article
    dir="rtl"
    lang="he"
    class="integration-article mt-6 space-y-8 text-ink-700 leading-7"
  >
    <div class="space-y-4 text-base">
      <p>
        Google Sheets כלול גם במסלול Free. אפשר לאסוף בקשת שירות ללא חתימה,
        לשלוח את תשובות הטופס לגיליון ולנהל בו ידנית את המשך הטיפול.
      </p>
      <p>
        החיבור מוסיף שורות; הוא אינו מאחד אנשי קשר לפי אימייל, מקצה עובדים או
        קובע סטטוס טיפול. גם ההגדרה וגם המסירה נעשות ברקע ועלולות להיכשל.
      </p>
      <p>
        התחילו מ-
        <NuxtLink to="/templates/client-inquiry-service-request-form-template" class="font-medium text-brand-700 underline">
          תבנית פנייה ובקשת שירות
        </NuxtLink>
        ושמרו רק שדות נחוצים כמו שם, אימייל, שירות מבוקש, תיאור ומועד מועדף.
        אין צורך בחתימה, בקובץ או בשדרוג בשביל פנייה רגילה.
      </p>
    </div>

    <section aria-labelledby="google-sheets-benefits-heading" class="space-y-4">
      <h2
        id="google-sheets-benefits-heading"
        class="text-2xl font-semibold tracking-tight text-ink-900"
      >
        למה לחבר את הטופס ל-Google Sheets?
      </h2>
      <ul class="grid gap-4 sm:grid-cols-2">
        <li class="flex items-start gap-3 rounded-xl border border-ink-100 bg-white p-4 shadow-sm">
          <LandingIcon
            name="table"
            class="h-6 w-6 shrink-0 text-brand-600"
          />
          <div>
            <p class="font-semibold text-ink-900">העברת תשובות לגיליון</p>
            <p class="mt-1 text-sm text-ink-600">
              חיבור שהוגדר והופעל שולח הגשות חדשות כשהתנאים שלו מתקיימים.
              בודקים שהשורה מופיעה בקובץ, ולא מסתפקים בשמירת החיבור.
            </p>
          </div>
        </li>
        <li class="flex items-start gap-3 rounded-xl border border-ink-100 bg-white p-4 shadow-sm">
          <LandingIcon
            name="chart"
            class="h-6 w-6 shrink-0 text-brand-600"
          />
          <div>
            <p class="font-semibold text-ink-900">ניתוח פשוט ונוח</p>
            <p class="mt-1 text-sm text-ink-600">
              אחרי שהנתונים בגיליון אפשר לסנן ולסכם. תאריכים נכתבים כטקסט;
              לחישובים ולמיון כתאריך ייתכן שתידרש המרה נפרדת.
            </p>
          </div>
        </li>
        <li class="flex items-start gap-3 rounded-xl border border-ink-100 bg-white p-4 shadow-sm">
          <LandingIcon
            name="infinity"
            class="h-6 w-6 shrink-0 text-brand-600"
          />
          <div>
            <p class="font-semibold text-ink-900">ללא מחבר חיצוני</p>
            <p class="mt-1 text-sm text-ink-600">
              אין צורך ב-Zapier או ב-Make בשביל חיבור Sheets עצמו. אין התחייבות
              לזמן מסירה קבוע או למניעת כפילויות.
            </p>
          </div>
        </li>
        <li class="flex items-start gap-3 rounded-xl border border-ink-100 bg-white p-4 shadow-sm">
          <LandingIcon
            name="webhook"
            class="h-6 w-6 shrink-0 text-brand-600"
          />
          <div>
            <p class="font-semibold text-ink-900">אחריות אנושית על הטיפול</p>
            <p class="mt-1 text-sm text-ink-600">
              מי שמנהל את התור קובע אחראי, סטטוס ומועד לחזרה. חיבור נוסף
              לאוטומציה מחייב אפיון ובדיקה משלו.
            </p>
          </div>
        </li>
      </ul>
    </section>

    <section aria-labelledby="google-sheets-steps-heading" class="space-y-4">
      <h2
        id="google-sheets-steps-heading"
        class="text-2xl font-semibold tracking-tight text-ink-900"
      >
        איך מחברים Google Sheets לטופס ב-Formy
      </h2>

      <ol class="space-y-5">
        <li class="rounded-xl border border-ink-100 bg-white p-5 shadow-sm">
          <p class="flex items-baseline gap-3">
            <span class="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-brand-50 text-sm font-semibold text-brand-700">
              1
            </span>
            <span class="font-semibold text-ink-900">התחברו לחשבון Formy</span>
          </p>
          <p class="mt-2 ms-10 text-ink-600">
            פתחו את הדשבורד והתחברו לחשבון עם הרשאת עריכה בסביבת העבודה.
            בניהול דרך API נדרשת גם הרשאת manage-integrations.
          </p>
        </li>

        <li class="rounded-xl border border-ink-100 bg-white p-5 shadow-sm">
          <p class="flex items-baseline gap-3">
            <span class="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-brand-50 text-sm font-semibold text-brand-700">
              2
            </span>
            <span class="font-semibold text-ink-900">פתחו את הטופס הרצוי</span>
          </p>
          <p class="mt-2 ms-10 text-ink-600">
            עברו לטופס הפנייה. אל תוסיפו אחראי טיפול או סטטוס פנימי כשדות
            לממלא, גם לא כשדות מוסתרים: שדה מוסתר אינו הרשאה.
          </p>
        </li>

        <li class="rounded-xl border border-ink-100 bg-white p-5 shadow-sm">
          <p class="flex items-baseline gap-3">
            <span class="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-brand-50 text-sm font-semibold text-brand-700">
              3
            </span>
            <span class="font-semibold text-ink-900">עברו ללשונית "אינטגרציות"</span>
          </p>
          <p class="mt-2 ms-10 text-ink-600">
            בעורך הטופס, לחצו על הלשונית
            <span class="font-medium text-ink-900">אינטגרציות</span>.
          </p>
        </li>

        <li class="rounded-xl border border-ink-100 bg-white p-5 shadow-sm">
          <p class="flex items-baseline gap-3">
            <span class="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-brand-50 text-sm font-semibold text-brand-700">
              4
            </span>
            <span class="font-semibold text-ink-900">בחרו Google Sheets</span>
          </p>
          <p class="mt-2 ms-10 text-ink-600">
            מתוך רשימת האינטגרציות, בחרו באפשרות Google Sheets.
          </p>
        </li>

        <li class="rounded-xl border border-ink-100 bg-white p-5 shadow-sm">
          <p class="flex items-baseline gap-3">
            <span class="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-brand-50 text-sm font-semibold text-brand-700">
              5
            </span>
            <span class="font-semibold text-ink-900">הפעילו את האינטגרציה</span>
          </p>
          <p class="mt-2 ms-10 text-ink-600">
            הפעילו את החיבור ובדקו את תנאי ההפעלה. מצב פעיל לבדו אינו אומר
            שהיעד הוגדר או שהגיעה אליו תגובה.
          </p>
        </li>

        <li class="rounded-xl border border-ink-100 bg-white p-5 shadow-sm">
          <p class="flex items-baseline gap-3">
            <span class="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-brand-50 text-sm font-semibold text-brand-700">
              6
            </span>
            <span class="font-semibold text-ink-900">חברו את חשבון Google</span>
          </p>
          <p class="mt-2 ms-10 text-ink-600">
            לחצו על
            <span class="font-medium text-ink-900">חיבור חשבון Google</span>
            כדי להתחיל את תהליך החיבור. חשבון Google המשויך צריך להשתייך
            לחבר בסביבת העבודה.
          </p>
        </li>

        <li class="rounded-xl border border-ink-100 bg-white p-5 shadow-sm">
          <p class="flex items-baseline gap-3">
            <span class="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-brand-50 text-sm font-semibold text-brand-700">
              7
            </span>
            <span class="font-semibold text-ink-900">אשרו את ההרשאות</span>
          </p>
          <p class="mt-2 ms-10 text-ink-600">
            אישור לחיבור Sheets נפרד מכניסה באמצעות Google. הרשאת drive.file
            מאפשרת קריאה, עריכה, יצירה ומחיקה בקבצים שבשימוש האפליקציה; היא
            אינה הרשאת כתיבה בלבד ואינה מוגבלת ללשונית.
          </p>
        </li>

        <li class="rounded-xl border border-ink-100 bg-white p-5 shadow-sm">
          <p class="flex items-baseline gap-3">
            <span class="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-brand-50 text-sm font-semibold text-brand-700">
              8
            </span>
            <span class="font-semibold text-ink-900">בחרו יעד וחכו להשלמת ההגדרה</span>
          </p>
          <p class="mt-2 ms-10 text-ink-600">
            אפשר ליצור קובץ חדש או לבחור גיליון קיים דרך בורר הקבצים של Google.
            Formy מחזיקה רק בהרשאת drive.file, ולכן היא רואה קבצים שיצרה או
            קבצים שבחרתם במפורש בבורר — לא את כל Drive שלכם. מומלצת לשונית
            תגובות חדשה לכל טופס. שמרו וחכו להגדרת היעד לפני בדיקת שליחה.
          </p>
        </li>
      </ol>

      <p class="rounded-lg bg-brand-50/60 p-4 text-sm text-ink-700 ring-1 ring-inset ring-brand-100">
        חשבון Google, הקובץ והלשונית נשארים קבועים בחיבור שנשמר. כדי לשנותם
        יש להסיר ולהגדיר מחדש. אם הסרתם את החיבור האחרון לקובץ, ייתכן שתצטרכו
        לבחור אותו שוב בבורר Google. אל תניחו שחיבור מחדש מחזיר לאותו יעד או
        משלים פערים.
      </p>
    </section>

    <section aria-labelledby="google-sheets-items-heading" class="space-y-4">
      <h2 id="google-sheets-items-heading" class="text-2xl font-semibold tracking-tight text-ink-900">
        טופס עם רשימת פריטים: שורה לכל פריט
      </h2>
      <p>
        אם בטופס יש רשימת פריטים, שבה המשיב מוסיף כמה פריטים, משתתפים או
        הוצאות, יצירת החיבור שואלת ״מה תהיה כל תגובה בגיליון?״. ״שורה אחת לכל
        תגובה״ כותבת את כל הפריטים בתא אחד. ״שורה לכל פריט ברשימה״ כותבת
        שורה לכל פריט, עם שאר פרטי התגובה ועם ״מזהה תגובה״ ו״מספר פריט״,
        בלשונית חדשה בשם הטופס.
      </p>
      <p>
        את המבנה בוחרים ביצירת החיבור ואי אפשר לשנות אותו אחר כך; למבנה אחר
        יוצרים חיבור נוסף. רשימת פריטים זמינה ממסלול Basic. איך בונים אותה,
        מה נכתב בכל שורה ומה המגבלות:
        <NuxtLink to="/features/repeatable-items" class="font-medium text-brand-700 underline">
          רשימת פריטים בטופס ושורה לכל פריט
        </NuxtLink>.
      </p>
    </section>

    <section aria-labelledby="google-sheets-check-heading" class="space-y-4">
      <h2 id="google-sheets-check-heading" class="text-2xl font-semibold tracking-tight text-ink-900">
        לפני שמפרסמים: שתי פניות בדיקה
      </h2>
      <ol class="list-decimal space-y-3 ps-6">
        <li>
          השתמשו בשמות ובפרטי קשר בדויים. שלחו פנייה א׳ מחלון אחד ופנייה ב׳
          מחלון נפרד עם ערכים שונים. בדקו בקובץ Google עצמו שתי שורות תואמות,
          בלי שפרטים מהפנייה הראשונה יופיעו בשנייה.
        </li>
        <li>
          בדקו כותרות בעברית, טלפון עם אפס מוביל ותיאור. כל שדות התשובה,
          כולל מוסתרים, משתתפים במיפוי; אין בחירה נפרדת של שדות לייצוא.
        </li>
        <li>
          הבחינו בין חותמת ההגשה לפי Asia/Jerusalem בפורמט YYYY-MM-DD HH:mm
          לבין המועד המבוקש, שנכתב כ-DD/MM/YYYY. תשובות לשדות מספר נכתבות
          כמספרים, ושאר הערכים נכתבים כטקסט;
          החיבור אינו מגדיר אוטומטית כיוון RTL, אזור או אזור זמן לקובץ.
        </li>
        <li>
          אם הוספתם שדה, שלחו פנייה נוספת ובדקו את העמודה ואת השורות הקודמות.
          שורות ישנות אינן מתמלאות בתשובה לשדה החדש. אל תשנו ידנית כותרות
          או סדר עמודות בלשונית התגובות.
        </li>
      </ol>
      <p>
        שמירת החיבור, משימה שנשלחה לתור או אירוע הצלחה אינם בדיקה עצמאית
        של הנתונים ב-Google. זהו מתכון לבדיקה בחשבונכם, לא אישור שבדיקה כזו
        כבר בוצעה עבורכם.
      </p>
    </section>

    <section aria-labelledby="google-sheets-queue-heading" class="space-y-4">
      <h2 id="google-sheets-queue-heading" class="text-2xl font-semibold tracking-tight text-ink-900">
        לשונית ניהול נפרדת למעקב ידני
      </h2>
      <p>
        השאירו את לשונית התגובות הגולמית כפי שהיא. ללשונית ניהול נפרדת
        מעתיקים ידנית רק את פרטי הקשר וחותמת ההגשה הנחוצים לזיהוי הפנייה.
        אפשר לתת מזהה ידני; בחיבור של שורה אחת לכל תגובה אין עמודת מזהה הגשה ייעודית.
      </p>
      <p>
        הוסיפו בלשונית הניהול אחראי טיפול, סטטוס טיפול, מועד לחזרה והערה קצרה.
        קבעו מי בודק פניות חדשות ומעדכן את התור. אין העתקה אוטומטית ללשונית
        הניהול, הקצאת עובד או תזכורת טיפול אוטומטית דרך חיבור Sheets.
      </p>
      <p>
        הרשאות Google הן ברמת הקובץ, לא גבול נפרד לכל לשונית. אל תשתפו את
        הקובץ עם ממלאי הטופס. אם נדרשת הפרדת קהלים, השתמשו בקובץ ניהול נפרד
        ובהרשאות נפרדות; הסתרת לשונית אינה הגנת גישה.
      </p>
    </section>

    <section aria-labelledby="google-sheets-failure-heading" class="space-y-4">
      <h2 id="google-sheets-failure-heading" class="text-2xl font-semibold tracking-tight text-ink-900">
        שורה חסרה, כפילות או הפסקת החיבור
      </h2>
      <p>
        בדקו אירועי אינטגרציה, תנאי הפעלה, השלמת הגדרה והרשאות לחשבון ולקובץ.
        אין הבטחה להשלמה אוטומטית של הגשות שהוחמצו לפני ההגדרה או בזמן תקלה.
        לפני ניסיון נוסף בדקו אם השורה כבר קיימת: פסק זמן אינו תמיד מעיד
        שלא הייתה כתיבה, ושליחה חוזרת עלולה ליצור שורה כפולה.
      </p>
      <p>
        שינוי בגיליון אינו מעדכן תגובות שמורות ב-Formy. ניתוק ב-Formy או
        ביטול הרשאה ב-Google אינם מוחקים עותקים שכבר נשמרו; ניהול שמירה,
        מחיקה ושיתוף הוא פעולה נפרדת.
      </p>
    </section>

    <section
      aria-labelledby="google-sheets-cta-heading"
      class="rounded-lg relative bg-gradient-to-r from-accent-500 to-brand-600 shadow-ld p-8 z-10"
    >
      <div class="absolute inset-px rounded-lg bg-white/10" aria-hidden="true" />
      <div class="relative z-20 flex flex-col items-center gap-4 pb-1">
        <h2
          id="google-sheets-cta-heading"
          class="text-xl md:text-2xl text-center font-medium text-white"
        >
          מתחילים בפנייה פשוטה ובבדיקת החיבור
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

    <section aria-labelledby="google-sheets-related-heading" class="space-y-4">
      <h2
        id="google-sheets-related-heading"
        class="text-2xl font-semibold tracking-tight text-ink-900"
      >
        להמשיך הלאה - יכולות קשורות
      </h2>

      <div class="rounded-xl border border-ink-100 bg-white p-5 shadow-sm">
        <h3 class="text-lg font-semibold text-ink-900">
          מתי צריך יכולת נוספת, ומתי לא
        </h3>
        <p class="mt-2 text-ink-600">
          פניות ללא חתימה, חיבור Sheets וסיכומי תגובות זמינים ב-Free.
          Lite רלוונטי לצורך אמיתי בקבצים או בהסרת מיתוג; Basic להזמנת צוות
          ל-Formy או לחיבורי הצ׳אט שבתשלום. שיתוף הקובץ ב-Google אינו הזמנת
          חבר צוות ל-Formy.
        </p>
        <p class="mt-2 text-ink-600">
          Google Forms עם Sheets יכול להספיק לפנייה רגילה ולמעקב ידני.
          אם דרוש עדכון CRM, איחוד לפי אימייל או הקצאה אוטומטית, בדקו תהליך
          ומחבר ייעודיים; הוספת שורה בלבד אינה משלימה את העבודה הזו.
        </p>
        <p class="mt-3">
          <a
            href="/features/google-sheets-integration#comparison"
            class="inline-flex items-center gap-1 font-medium text-brand-600 transition-colors hover:text-brand-700"
          >
            השוואת התהליכים והמקורות
            <UIcon name="i-heroicons-arrow-left" class="h-4 w-4" />
          </a>
        </p>
      </div>
    </section>

    <section
      aria-labelledby="google-sheets-faq-heading"
      class="rounded-lg bg-white z-10 pt-4"
    >
      <h2
        id="google-sheets-faq-heading"
        class="text-2xl font-semibold tracking-tight text-ink-900"
      >
        שאלות נפוצות
      </h2>
      <dl class="pt-4 space-y-6">
        <div class="space-y-2">
          <dt class="font-semibold text-neutral-900 dark:text-neutral-100">
            האם אפשר לחבר כמה טפסים לאותו גיליון Google Sheets?
          </dt>
          <dd class="leading-6 text-neutral-600 dark:text-neutral-400">
            כן. כשמחברים טופס נוסף ל-Google Sheets אפשר לבחור גיליון ש-Formy כבר יצרה או גיליון קיים שבחרתם במפורש בבורר Google תחת הרשאת drive.file. מומלצת לשונית נפרדת לכל טופס. בשיתוף לשונית, שדה יכול לאמץ עמודה בעלת אותו שם; שינוי שם השדה בהמשך עשוי לשנות את הכותרת המשותפת גם עבור הטופס האחר. אין הבטחה שכל שינוי רק מוסיף עמודה.
          </dd>
        </div>
        <div class="space-y-2">
          <dt class="font-semibold text-neutral-900 dark:text-neutral-100">
            מה קורה אם מעדכנים את הגיליון ב-Google Sheets?
          </dt>
          <dd class="leading-6 text-neutral-600 dark:text-neutral-400">
            שינויים שתבצעו בגיליון לא ישנו את התגובות שכבר נשמרו ב-Formy. עם
            זאת, מחיקה או שינוי של מבנה הגיליון עלולים להשפיע על המשך שליחת
            הנתונים מהטופס.
          </dd>
        </div>
        <div class="space-y-2">
          <dt class="font-semibold text-neutral-900 dark:text-neutral-100">
            האם אפשר לבחור גיליון ספציפי לתגובות מהטופס?
          </dt>
          <dd class="leading-6 text-neutral-600 dark:text-neutral-400">
            כן. במהלך ההגדרה בוחרים בין גיליון חדש ש-Formy תיצור עבור הטופס לבין גיליון קיים — ואז גם את הלשונית בתוכו. הרשימה כוללת גיליונות ש-Formy יצרה וגיליונות שבחרתם במפורש בבורר הקבצים של Google. Formy לא מבקשת גישה לשאר הקבצים ב-Google Drive שלכם, ולכן קובץ שלא נוצר על ידי Formy ולא נבחר בבורר אינו מוצע.
          </dd>
        </div>
      </dl>
    </section>
  </article>
</template>
