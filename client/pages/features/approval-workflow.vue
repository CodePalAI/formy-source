<template>
 <div dir="rtl" class="min-h-full bg-surface text-ink-800">
  <section class="border-b border-ink-100 bg-gradient-to-b from-white to-surface-sunken/70 px-5 py-12 sm:px-6 sm:py-16 lg:px-10 lg:py-20" aria-labelledby="aw-hero-heading">
   <div class="mx-auto grid max-w-7xl items-center gap-10 lg:grid-cols-12 lg:gap-14">
    <div class="lg:col-span-7">
     <NuxtLink to="/features" class="inline-flex items-center gap-2 text-sm font-medium text-brand-600 hover:text-brand-700">
      <UIcon name="i-lucide-arrow-right" class="h-4 w-4" aria-hidden="true" />
      יכולות
     </NuxtLink>
     <p class="mt-8 text-sm font-semibold text-brand-600">תהליך אישור מסמכים</p>
     <h1 id="aw-hero-heading" class="mt-3 max-w-3xl text-3xl font-bold tracking-tight text-ink-950 sm:text-4xl lg:text-5xl">
      תהליך אישור מסמכים — מהבקשה להחלטה
     </h1>
     <p class="mt-5 max-w-2xl text-base leading-8 text-ink-600 sm:text-lg">
      בקשת רכש לא חייבת להתחיל בחתימה. העובד ממלא את הפרטים, המנהל מאשר וכספים מחליטים — וכל החלטה נשמרת בנפרד. תהליך ללא חתימה אינו צורך מכסת מסמכים חתומים. אם באמת נדרשת חתימה בסוף, אותו מסמך נספר פעם אחת, בלי קשר למספר החותמים.
     </p>
     <div class="mt-8 flex flex-wrap items-center gap-3">
      <NuxtLink
       :to="primaryCta.to"
       class="inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-brand-gradient-strong px-6 py-3 text-sm font-semibold text-white shadow-glow-brand t-fast hover:brightness-105"
      >
       {{ primaryCta.label }}
       <UIcon name="i-lucide-arrow-left" class="h-4 w-4" aria-hidden="true" />
      </NuxtLink>
      <NuxtLink
       to="/pricing"
       class="inline-flex min-h-11 items-center justify-center rounded-full border border-ink-200 bg-white px-6 py-3 text-sm font-semibold text-ink-800 t-fast hover:border-brand-200 hover:bg-brand-50/70"
      >
       מה כלול בכל מסלול
      </NuxtLink>
     </div>
      <p class="mt-4 text-sm leading-7 text-ink-600">
       התבנית היא נקודת פתיחה לאיסוף הבקשה, לא שרשרת אישורים מוכנה. אחרי ההעתקה מגדירים את הנמענים שלכם. במסלול החינמי מסירים את שדה הקבצים המצורפים (העלאת קבצים זמינה ממסלול לייט); אין צורך להוסיף חתימה.
       <NuxtLink :to="templatePreview" class="font-semibold text-brand-600 underline underline-offset-4">צפייה בתבנית לפני ההרשמה</NuxtLink>
      </p>
     <ul class="mt-8 flex flex-wrap gap-2">
      <li
       v-for="item in heroProof"
       :key="item"
       class="rounded-full border border-ink-100 bg-white px-3 py-1.5 text-xs font-medium text-ink-600"
      >
       {{ item }}
      </li>
     </ul>
     <OwnerReviewNote class="mt-6 max-w-2xl text-sm leading-6 text-ink-600" />
     <PageUpdatedNote :date="lastUpdatedIso" class="mt-4 text-sm leading-6 text-ink-500" />
    </div>
    <div class="rounded-lg border border-ink-100 bg-white p-6 shadow-sm sm:p-8 lg:col-span-5" aria-labelledby="aw-diagram-heading">
     <h2 id="aw-diagram-heading" class="text-lg font-bold text-ink-950">דוגמת רכש: שני אישורים, בלי חתימה</h2>
     <p class="mt-2 text-sm leading-7 text-ink-600">תרשים הסבר לסדר שמגדירים בטופס — לא תהליך פעיל ולא אישור שכבר התקבל.</p>
     <ol class="mt-6 space-y-5">
      <li v-for="(step, index) in approvalDiagram" :key="step.title" class="flex gap-3">
       <span class="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-50 text-sm font-bold text-brand-600">{{ index + 1 }}</span>
       <div>
        <h3 class="font-semibold text-ink-900">{{ step.title }}</h3>
        <p class="mt-1 text-sm leading-7 text-ink-600">{{ step.description }}</p>
       </div>
      </li>
     </ol>
     <p class="mt-6 border-t border-ink-100 pt-4 text-sm font-semibold text-brand-700">הגשת הבקשה אינה אישור. ממתינים להחלטה של כל מאשר.</p>
    </div>
   </div>
  </section>

  <section id="overview" class="px-5 py-14 sm:px-6 sm:py-18 lg:px-10 lg:py-24" aria-labelledby="aw-overview-heading">
   <div class="mx-auto max-w-3xl">
    <h2 id="aw-overview-heading" class="text-2xl font-bold tracking-tight text-ink-950 sm:text-3xl">
     קודם מגדירים מי צריך להחליט
    </h2>
    <p class="mt-5 text-base leading-8 text-ink-600 sm:text-lg">
     מנהל התפעול מגדיר מי בודק את הצורך ומי מאשר את התקציב. בדוגמה כאן העובד מגיש בקשת חומרה או תוכנה ללא חתימה, המנהל הישיר מקבל בקשת אישור, ורק אחרי שאישר הבקשה עוברת לכספים. אם אחד מהם דוחה, לא ממשיכים כאילו הבקשה אושרה.
    </p>
    <p class="mt-4 text-base leading-8 text-ink-600 sm:text-lg">
     אישור הוא החלטה על פרטי הבקשה, לא חתימה אלקטרונית ולא הזמנה שבוצעה אצל הספק. אם התהליך מחייב גם מורשה חתימה, מוסיפים אותו כמשתתף שלישי. חתימת מגיש הבקשה, הודעה שנשלחה או PDF שהופק אינם מחליפים את החלטת המאשר או את חתימת הצד הנדרש.
    </p>
   </div>
  </section>

  <section id="metered" class="border-y border-ink-100 bg-surface-muted px-5 py-14 sm:px-6 sm:py-18 lg:px-10 lg:py-24" aria-labelledby="aw-metered-heading">
   <div class="mx-auto max-w-7xl">
    <div class="max-w-2xl">
     <p class="text-sm font-semibold text-brand-600">בלי אותיות קטנות</p>
     <h2 id="aw-metered-heading" class="mt-3 text-2xl font-bold tracking-tight text-ink-950 sm:text-3xl">
      מי נספר במכסה ומי לא
     </h2>
     <p class="mt-4 text-base leading-8 text-ink-600">
      יש שתי מגבלות שונות: מכסת מסמכים חתומים ומספר המשתתפים המוגדרים בשרשרת. גם מאשר שלא צורך מסמך חתום תופס מקום ברשימת המשתתפים.
     </p>
    </div>
    <div class="mt-8 grid gap-6 lg:grid-cols-2 lg:gap-8">
     <article class="rounded-lg border border-brand-200 bg-white p-6 shadow-sm sm:p-8">
      <h3 class="flex items-center gap-2 text-xl font-bold tracking-tight text-ink-950">
       <UIcon name="i-lucide-infinity" class="h-5 w-5 shrink-0 text-brand-600" aria-hidden="true" />
       לא מוסיף למכסה
      </h3>
      <ul class="mt-4 space-y-3">
       <li v-for="item in notMetered" :key="item" class="flex gap-3 text-sm leading-7 text-ink-700">
        <UIcon name="i-lucide-check" class="mt-1.5 h-4 w-4 shrink-0 text-brand-600" aria-hidden="true" />
        <span>{{ item }}</span>
       </li>
      </ul>
     </article>
     <article class="rounded-lg border border-ink-200 bg-white p-6 shadow-sm sm:p-8">
      <h3 class="flex items-center gap-2 text-xl font-bold tracking-tight text-ink-950">
       <UIcon name="i-lucide-gauge" class="h-5 w-5 shrink-0 text-ink-500" aria-hidden="true" />
       מה כן מוגבל
      </h3>
      <ul class="mt-4 space-y-3">
       <li v-for="item in metered" :key="item" class="flex gap-3 text-sm leading-7 text-ink-700">
        <UIcon name="i-lucide-minus" class="mt-1.5 h-4 w-4 shrink-0 text-ink-400" aria-hidden="true" />
        <span>{{ item }}</span>
       </li>
      </ul>
     </article>
    </div>
   </div>
  </section>

  <section id="math" class="px-5 py-14 sm:px-6 sm:py-18 lg:px-10 lg:py-24" aria-labelledby="aw-math-heading">
   <div class="mx-auto max-w-7xl">
    <div class="max-w-2xl">
     <p class="text-sm font-semibold text-brand-600">החשבון המלא</p>
     <h2 id="aw-math-heading" class="mt-3 text-2xl font-bold tracking-tight text-ink-950 sm:text-3xl">
      שני מאשרים, וחותם רק אם צריך
     </h2>
     <p class="mt-4 text-base leading-8 text-ink-600">
      המבקש ממלא את הטופס ללא חתימה ואינו שורה ברשימת משתתפי השרשרת. אלה התפקידים שמגדירים אחרי ההגשה, לפי הסדר:
     </p>
    </div>
    <div class="mt-8 overflow-x-auto rounded-lg border border-ink-100 bg-white shadow-sm" tabindex="0">
     <table class="w-full min-w-[44rem] border-collapse text-start text-sm">
      <caption class="sr-only">פירוט מדידת מכסה לפי תפקיד בתהליך אישור רכש</caption>
      <thead>
       <tr class="border-b border-ink-100 bg-surface-sunken/50">
        <th scope="col" class="px-5 py-4 text-start font-semibold text-ink-700">משתתף בשרשרת</th>
        <th scope="col" class="px-5 py-4 text-start font-semibold text-ink-700">מי</th>
        <th scope="col" class="px-5 py-4 text-start font-semibold text-ink-700">תפקיד בתהליך</th>
        <th scope="col" class="px-5 py-4 text-start font-semibold text-brand-700">מכסת מסמכים חתומים</th>
       </tr>
      </thead>
      <tbody>
       <tr v-for="row in meterExample" :key="row.step" class="border-b border-ink-50 last:border-b-0">
        <th scope="row" class="px-5 py-4 text-start font-medium text-ink-900">{{ row.step }}</th>
        <td class="px-5 py-4 text-ink-700">{{ row.who }}</td>
        <td class="px-5 py-4 text-ink-600">{{ row.role }}</td>
        <td class="px-5 py-4 text-brand-700">{{ row.meter }}</td>
       </tr>
      </tbody>
     </table>
    </div>
    <div class="mt-6 rounded-lg border border-brand-200 bg-brand-50/50 p-6 sm:p-8">
     <h3 class="text-lg font-bold tracking-tight text-ink-950">השורה התחתונה של הדוגמה</h3>
     <p class="mt-3 text-sm leading-7 text-ink-700">
      שני מאשרים ללא חתימה: אפס מסמכים חתומים מהמכסה. שני מאשרים וחותם שלישי: מסמך אחד, שנשמר עבורו מקום במכסה כבר כשהתהליך נשלח לחתימה. בחינם יש {{ free.signedLimit }} מסמכים חתומים בחודש ועד {{ free.maxSigningSteps }} משתתפים מוגדרים בשרשרת. אין צורך לשדרג רק כדי שהמנהל וכספים יאשרו.
     </p>
     <p class="mt-3 text-sm leading-7 text-ink-700">
      עותק להנהלת חשבונות יהיה משתתף נוסף. הוא אינו מוסיף מסמך חתום, אבל יחד עם שני המאשרים והחותם כבר יהיו ארבעה משתתפים — מעל מגבלת החינם. אין לסמן אדם כעותק אם נדרשת ממנו החלטה.
     </p>
    </div>
   </div>
  </section>

  <section id="plans" class="border-y border-ink-100 bg-surface-muted px-5 py-14 sm:px-6 sm:py-18 lg:px-10 lg:py-24" aria-labelledby="aw-plans-heading">
   <div class="mx-auto max-w-7xl">
    <div class="max-w-2xl">
     <p class="text-sm font-semibold text-brand-600">לפי מסלול</p>
     <h2 id="aw-plans-heading" class="mt-3 text-2xl font-bold tracking-tight text-ink-950 sm:text-3xl">
      משתתפים, מסמכים ומושבי צוות — בנפרד
     </h2>
    </div>
    <div class="mt-8 overflow-x-auto rounded-lg border border-ink-100 bg-white shadow-sm" tabindex="0">
     <table class="w-full min-w-[40rem] border-collapse text-start text-sm">
      <caption class="sr-only">מגבלות מסמכים חתומים, משתתפים ומושבי צוות לפי מסלול</caption>
      <thead>
       <tr class="border-b border-ink-100 bg-surface-sunken/50">
        <th scope="col" class="px-5 py-4 text-start font-semibold text-ink-700">מסלול</th>
        <th scope="col" class="px-5 py-4 text-start font-semibold text-brand-700">משתתפים מוגדרים</th>
        <th scope="col" class="px-5 py-4 text-start font-semibold text-ink-700">מסמכים חתומים בחודש</th>
        <th scope="col" class="px-5 py-4 text-start font-semibold text-ink-700">מושבי צוות כלולים</th>
       </tr>
      </thead>
      <tbody>
       <tr v-for="row in planRows" :key="row.plan" class="border-b border-ink-50 last:border-b-0">
        <th scope="row" class="px-5 py-4 text-start font-medium text-ink-900">{{ row.plan }}</th>
        <td class="px-5 py-4 text-ink-700">{{ row.participants }}</td>
        <td class="px-5 py-4 text-ink-600">{{ row.documents }}</td>
        <td class="px-5 py-4 text-ink-600">{{ row.seats }}</td>
       </tr>
      </tbody>
     </table>
    </div>
    <p class="mt-4 text-xs text-ink-500">
     תהליכי אישור זמינים בכל המסלולים. בפרו וב-Unlimited אין מגבלת משתתפים מצד המסלול, אך שמירת ההגדרות מוגבלת כרגע ל-20 משתתפים בכל בקשה. המגבלה כוללת כל חותם, מאשר, מאשר קבלה ונמען עותק. מנוי שנתי מאגד את מכסת המסמכים לשנת החיוב; המספרים כאן הם המכסה החודשית. התנאים והמחירים העדכניים מופיעים <NuxtLink to="/pricing" class="underline">בעמוד המחירים</NuxtLink>.
    </p>
   </div>
  </section>

  <section id="limits" class="px-5 py-14 sm:px-6 sm:py-18 lg:px-10 lg:py-24" aria-labelledby="aw-limits-heading">
   <div class="mx-auto max-w-4xl rounded-lg border border-ink-200 bg-white p-6 shadow-sm sm:p-8">
    <p class="text-sm font-semibold text-ink-500">בלי לייפות</p>
    <h2 id="aw-limits-heading" class="mt-3 text-2xl font-bold tracking-tight text-ink-950 sm:text-3xl">
     מה כן מוגבל — ומה זה אומר בפועל
    </h2>
    <p class="mt-4 text-base leading-8 text-ink-600">
     מאשרים אינם מוסיפים מסמך חתום, אבל כן נכללים במגבלת המשתתפים. לפני שמעתיקים תהליך קיים, בודקים גם את הניתוב, ההרשאות ודרך התיקון.
    </p>
    <ul class="mt-5 space-y-3">
     <li v-for="item in honestLimits" :key="item" class="flex gap-3 text-sm leading-7 text-ink-700">
      <UIcon name="i-lucide-corner-down-left" class="mt-1.5 h-4 w-4 shrink-0 text-ink-400" aria-hidden="true" />
      <span>{{ item }}</span>
     </li>
    </ul>
   </div>
  </section>

  <section id="use-cases" class="border-y border-ink-100 bg-surface-muted px-5 py-14 sm:px-6 sm:py-18 lg:px-10 lg:py-24" aria-labelledby="aw-usecases-heading">
   <div class="mx-auto max-w-7xl">
    <div class="max-w-2xl">
     <p class="text-sm font-semibold text-brand-600">איפה זה מורגש</p>
     <h2 id="aw-usecases-heading" class="mt-3 text-2xl font-bold tracking-tight text-ink-950 sm:text-3xl">
      תהליכים שבהם רוב המשתתפים בכלל לא חותמים
     </h2>
    </div>
    <div class="mt-8 grid gap-6 lg:grid-cols-3 lg:gap-8">
     <article
      v-for="useCase in useCases"
      :key="useCase.title"
      class="rounded-lg border border-ink-100 bg-white p-6 shadow-sm sm:p-8"
     >
      <h3 class="text-xl font-bold tracking-tight text-ink-950">{{ useCase.title }}</h3>
      <p class="mt-3 text-sm leading-7 text-ink-600">{{ useCase.body }}</p>
      <p v-if="useCase.link" class="mt-3 text-sm leading-7 text-ink-600">
       {{ useCase.link.before }}<NuxtLink :to="useCase.link.to" class="font-semibold text-brand-600 underline underline-offset-4">{{ useCase.link.label }}</NuxtLink>.
      </p>
     </article>
    </div>
   </div>
  </section>

  <section id="howto" class="px-5 py-14 sm:px-6 sm:py-18 lg:px-10 lg:py-24" aria-labelledby="aw-howto-heading">
   <div class="mx-auto max-w-3xl">
    <p class="text-sm font-semibold text-brand-600">שלב אחר שלב</p>
    <h2 id="aw-howto-heading" class="mt-3 text-2xl font-bold tracking-tight text-ink-950 sm:text-3xl">
     איך בונים תהליך אישור מסמכים
    </h2>
    <p class="mt-4 text-base leading-7 text-ink-600">
     התהליך מוגדר בתוך הטופס עצמו, ולא במערכת נפרדת. אלה השלבים מהגדרת הטופס ועד להחלטות המאשרים:
    </p>
    <ol class="mt-8 space-y-6">
     <li
      v-for="(step, index) in workflowSteps"
      :id="`howto-step-${index + 1}`"
      :key="step.title"
      class="relative rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
     >
      <span class="inline-flex h-8 w-8 items-center justify-center rounded-full bg-brand-50 text-sm font-bold text-brand-600">
       {{ index + 1 }}
      </span>
      <h3 class="mt-3 text-lg font-bold tracking-tight text-ink-950">{{ step.title }}</h3>
      <p class="mt-2 text-sm leading-7 text-ink-600">{{ step.description }}</p>
     </li>
    </ol>
   </div>
  </section>

  <section id="templates" class="border-y border-ink-100 bg-surface-muted px-5 py-14 sm:px-6 sm:py-18 lg:px-10 lg:py-24" aria-labelledby="aw-templates-heading">
   <div class="mx-auto max-w-7xl">
    <div class="max-w-2xl">
     <p class="text-sm font-semibold text-brand-600">להתחיל מהר</p>
     <h2 id="aw-templates-heading" class="mt-3 text-2xl font-bold tracking-tight text-ink-950 sm:text-3xl">
      מתחילים מטופס בקשת רכש
     </h2>
    </div>
    <p class="mt-4 max-w-3xl text-sm leading-7 text-ink-600">העתקת התבנית אינה מוסיפה מאשרים. מסירים את שדה הקבצים במסלול החינמי, מתאימים את השאלות ומגדירים את שרשרת האישורים לפי המדריך. לתהליך שמחייב קבצים בוחרים מסלול לייט ומעלה.</p>
    <div class="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
     <NuxtLink
      v-for="template in templateLinks"
      :key="template.to"
      :to="template.to"
      class="rounded-lg border border-ink-100 bg-white p-5 text-sm font-semibold text-ink-800 t-fast hover:-translate-y-0.5 hover:border-brand-200 hover:text-brand-700 hover:shadow-sm"
     >
      {{ template.label }}
     </NuxtLink>
    </div>
   </div>
  </section>

  <section id="alternatives" class="px-5 py-14 sm:px-6 sm:py-18 lg:px-10 lg:py-24" aria-labelledby="aw-alternatives-heading">
   <div class="mx-auto max-w-3xl">
    <h2 id="aw-alternatives-heading" class="text-2xl font-bold tracking-tight text-ink-950 sm:text-3xl">מתי לא צריך להחליף מערכת</h2>
    <p class="mt-4 text-base leading-8 text-ink-600">אישורים אינם יכולת ייחודית ל-Formy. אם המערכת שלכם כבר נותנת את סדר ההחלטות, ההרשאות והתיעוד הנדרשים, אין סיבה לעבור רק כדי לקבל כפתור אישור.</p>
    <ul class="mt-6 space-y-5 text-sm leading-7 text-ink-700">
     <li><a href="https://www.iforms.co.il/Prices" class="font-semibold text-brand-600 underline">iForms Flow</a> מציעה תהליך תורי או מקבילי, סירוב והחזרה לאחור, עד 15 שלבים. המחיר המוצג לתבנית אחת הוא 150 ₪ בחודש, עם משתמשים, שליחות וחתימות ללא הגבלה; עד שלוש תבניות: 200 ₪ בחודש. טיפול במע״מ לא הובהר במקור שנבדק. עסק שמריץ נפח גדול על מעט תבניות עשוי להעדיף את המודל הזה — לא מדובר בתשלום על כל מאשר.</li>
     <li><a href="https://www.fillout.com/help/approval-workflows" class="font-semibold text-brand-600 underline">תהליכי אישור ב-Fillout</a> כוללים מאשרים מתוך סביבת העבודה, אישור או דחייה, הערות ובקשות באימייל או ב-Slack. <a href="https://www.fillout.com/pricing" class="text-brand-600 underline">המסלול החינמי</a> כולל Workflows, טפסים ומושבים ללא הגבלה ועד 1,000 תגובות בחודש. <a href="https://www.fillout.com/help/workflows" class="text-brand-600 underline">מגבלת ההגדרה</a> היא 5 תהליכים לטופס בארגון לא מאומת או 20 במאומת, כולל תזכורות. אלה אינם מספרי מאשרים או הבטחה להרצות ללא הגבלה. איסוף חתימות מופיע מ-Starter ומעלה; יש לבדוק בנפרד את מלוא מכסת ההרצות והשלבים לתהליך שלכם.</li>
     <li><a href="https://learn.microsoft.com/en-us/power-automate/get-started-approvals" class="font-semibold text-brand-600 underline">תהליכי אישור ב-Power Automate</a> מציעים אישור של כולם, תגובה ראשונה או סדרת אישורים. רישיון Microsoft מתאים עשוי כבר לכלול את מחבר האישורים הרגיל. נדרשים בדיקת רישוי, Dataverse והרשאות המשתתפים; גורם חיצוני הוא משתמש אורח של הארגון, לא כל כתובת אימייל. <a href="https://learn.microsoft.com/en-us/power-automate/limits-and-config" class="text-brand-600 underline">משך הרצה רגילה מוגבל ל-30 יום</a>, כולל זמן ההמתנה לאישור, וחלות גם מכסות פעולות.</li>
    </ul>
    <p class="mt-6 text-xs leading-6 text-ink-500">מקורות ציבוריים נבדקו ב-5.9.2026. לא בוצעה בדיקה בחשבונות המתחרים. זו השוואת התאמה לתהליך, לא הבטחת חיסכון או שקילות מלאה; בדקו את כל הנפח, התבניות, ההרשאות והחיבורים הדרושים לפני מעבר.</p>
   </div>
  </section>

  <section id="related" class="px-5 py-14 sm:px-6 sm:py-18 lg:px-10 lg:py-24" aria-labelledby="aw-related-heading">
   <div class="mx-auto max-w-7xl">
    <div class="max-w-2xl">
     <p class="text-sm font-semibold text-brand-600">להעמיק</p>
     <h2 id="aw-related-heading" class="mt-3 text-2xl font-bold tracking-tight text-ink-950 sm:text-3xl">
      קשור לתהליך האישור
     </h2>
    </div>
    <div class="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
     <NuxtLink
      v-for="link in relatedLinks"
      :key="link.to"
      :to="link.to"
      class="flex items-center gap-3 rounded-lg border border-ink-100 bg-white p-5 text-sm font-semibold text-ink-800 t-fast hover:-translate-y-0.5 hover:border-brand-200 hover:text-brand-700 hover:shadow-sm"
     >
      <UIcon name="i-lucide-book-open" class="h-4 w-4 shrink-0 text-brand-500" aria-hidden="true" />
      {{ link.label }}
     </NuxtLink>
    </div>
   </div>
  </section>

  <section id="faq" class="border-t border-ink-100 bg-surface-muted px-5 py-14 sm:px-6 sm:py-18 lg:px-10 lg:py-24" aria-labelledby="aw-faq-heading">
   <div class="mx-auto grid max-w-7xl gap-10 lg:grid-cols-12">
    <div class="lg:col-span-5">
     <p class="text-sm font-semibold text-brand-600">שאלות נפוצות</p>
     <h2 id="aw-faq-heading" class="mt-3 text-2xl font-bold tracking-tight text-ink-950 sm:text-3xl">
      מה שחשוב לדעת על תהליכי אישור
     </h2>
    </div>
    <div class="space-y-3 lg:col-span-7">
     <details
      v-for="faq in faqItems"
      :key="faq.question"
      class="group rounded-lg border border-ink-100 bg-white p-5"
     >
      <summary class="flex cursor-pointer list-none items-center justify-between gap-4 text-base font-semibold text-ink-950">
       {{ faq.question }}
       <UIcon name="i-lucide-chevron-down" class="h-4 w-4 shrink-0 text-ink-500 t-fast group-open:rotate-180" aria-hidden="true" />
      </summary>
      <p class="mt-3 text-sm leading-7 text-ink-600">{{ faq.answer }}</p>
     </details>
    </div>
   </div>
  </section>

  <section class="px-5 pb-16 pt-14 sm:px-6 sm:pb-20 sm:pt-18 lg:px-10 lg:pb-28 lg:pt-24">
   <div class="mx-auto max-w-5xl rounded-lg border border-ink-100 bg-white px-6 py-10 text-center shadow-sm sm:px-10">
    <h2 class="text-2xl font-bold tracking-tight text-ink-950 sm:text-3xl">
     התחילו מבקשה אחת ושני מאשרים
    </h2>
    <p class="mx-auto mt-4 max-w-2xl text-base leading-8 text-ink-600">
     הגדירו את המנהל וכספים, פרסמו את הטופס ובדקו שכל אחד קיבל בקשה נפרדת ופעל בעצמו. התחילו בפרטי ניסוי ולא במידע רגיש. רק אחרי החלטות המאשרים בדקו שהשרשרת הושלמה; אין צורך בחתימה אם התהליך שלכם אינו דורש אותה.
    </p>
    <div class="mt-8 flex flex-wrap justify-center gap-3">
     <NuxtLink
      :to="primaryCtaFinal.to"
      class="inline-flex min-h-11 items-center justify-center rounded-full bg-brand-gradient-strong px-6 py-3 text-sm font-semibold text-white shadow-glow-brand t-fast hover:brightness-105"
     >
      {{ primaryCtaFinal.label }}
     </NuxtLink>
     <NuxtLink
      to="/pricing"
      class="inline-flex min-h-11 items-center justify-center rounded-full border border-ink-200 bg-white px-6 py-3 text-sm font-semibold text-ink-800 t-fast hover:border-brand-200 hover:bg-brand-50/70"
     >
      השוואת מסלולים
     </NuxtLink>
    </div>
   </div>
  </section>
 </div>
</template>

<script setup>
import { usePlanMatrix } from '~/composables/usePlanMatrix'

definePageMeta({
 middleware: ['root-redirect', 'self-hosted'],
})

defineRouteRules({
 swr: 3600,
})

const runtimeConfig = useRuntimeConfig()
const { isAuthenticated, isLocalActorMode } = useCurrentActor()
const { free, lite, basic, tiers } = usePlanMatrix()
const approvalTemplate = 'hardware-or-software-purchase-request-form-template'
const templatePreview = `/templates/${approvalTemplate}`

const appName = computed(() => runtimeConfig.public.appName || 'Formy')
const seoOrigin = computed(() => String(runtimeConfig.public.appUrl || '').replace(/\/$/, ''))
const canonicalUrl = computed(() => (seoOrigin.value ? `${seoOrigin.value}/features/approval-workflow` : '/features/approval-workflow'))
const ogImage = computed(() => (seoOrigin.value ? `${seoOrigin.value}/img/social-preview.jpg` : '/img/social-preview.jpg'))

const isSelfHosted = computed(
 () => !!useFeatureFlag('self_hosted', false) && !useFeatureFlag('allow_public_registration', false)
)
const shouldGoDashboard = useMarketingCtaAuth({ isAuthenticated, isLocalActorMode })

const primaryCta = computed(() => {
 const query = { template: approvalTemplate, ref: 'features_approval_workflow' }
 if (shouldGoDashboard.value) {
  return { to: { name: 'forms-create', query }, label: 'פתיחת תבנית בקשת רכש' }
 }
 if (isSelfHosted.value) {
  return { to: { name: 'login', query }, label: 'כניסה לפתיחת תבנית בקשת רכש' }
 }
 return { to: { name: 'register', query }, label: 'התחלה מתבנית בקשת רכש' }
})

const primaryCtaFinal = computed(() => {
 const base = primaryCta.value
 if (typeof base.to === 'string') return { to: { path: base.to, query: { ref: 'features_approval_workflow_final' } }, label: base.label }
 return { to: { ...base.to, query: { ...(base.to.query || {}), ref: 'features_approval_workflow_final' } }, label: base.label }
})

const lastUpdatedIso = '2026-11-15'

const seoTitle = computed(() => `תהליך אישור מסמכים ובקשות רכש | ${appName.value}`)
const seoDescription = computed(() => 'הגדירו בקשת רכש שעוברת מנהל וכספים, ללא חתימה מיותרת. מדריך לסדר אישורים, דחייה ותיקון, מגבלות המשתתפים ומה כלול בחינם.')
const seoKeywords = 'תהליך אישור מסמכים, אישור מסמכים דיגיטלי, שרשרת אישורים, ווקפלו אישורים, תהליך אישור חשבוניות, מאשר מסמך, סבב אישורים, אישור הזמנת רכש, approval workflow, טופס עם אישור מנהל'

const heroProof = computed(() => [
 'אישורים ללא חתימה: ללא מכסת מסמכים חתומים',
 `מגבלת משתתפים נפרדת: עד ${free.value.maxSigningSteps} בחינם, יותר בכל מסלול בתשלום`,
])

const approvalDiagram = [
 { title: 'העובד מגיש בקשת רכש', description: 'שם, מחלקה, פריט ומפרט. ללא שדה חתימה וללא קבצים במסלול החינמי (העלאת קבצים זמינה ממסלול לייט).' },
 { title: 'המנהל הישיר מחליט', description: 'מאשר ראשון ברשימה. יכול לאשר, לדחות או לבקש תיקון אם אפשרות זו הופעלה.' },
 { title: 'כספים מחליטים אחרי המנהל', description: 'מאשר שני ברשימה. אישור המנהל לבדו אינו משלים את התהליך.' },
]

const notMetered = [
 'טפסים ותגובות ללא חתימה — ללא הגבלה גם בחינם.',
 'שרשרת שכולה אישורים, אישורי קבלה ועותקים, כשהמבקש אינו חותם — אפס מסמכים חתומים.',
 'כמה חתימות על אותו מסמך — עדיין מסמך אחד, לא חיוב נפרד לכל חותם.',
 'אימות אימייל ותיעוד החלטות אינם יכולות ששמורות רק למסלולים בתשלום.',
]

const metered = computed(() => [
 `חתימה של המבקש או ניתוב לחותם שומרים יחידה אחת למסמך; בחינם המכסה היא ${free.value.signedLimit} בחודש.`,
 `בחינם אפשר להגדיר עד ${free.value.maxSigningSteps} משתתפים בשרשרת. גם מאשר, מאשר קבלה ועותק נכללים במגבלה.`,
 'מושבי צוות הם למי שמנהלים ועורכים בסביבת העבודה. מקבל בקשת אישור בקישור אינו צריך מושב רק כדי לפעול.',
 'העלאות קבצים, שליחה מרוכזת והזמנות ב-SMS זמינות ממסלול לייט. נפח האחסון: 50MB בחינם, 500MB בלייט, 5GB בבייסיק, 20GB בפרו וללא תקרה ב-Unlimited. מגבלות הגנה על קצב הזמנות חלות בנפרד.',
])

const meterExample = [
 { step: '1', who: 'מנהל ישיר', role: 'מאשר', meter: 'אינו מוסיף מסמך חתום' },
 { step: '2', who: 'כספים', role: 'מאשר', meter: 'אינו מוסיף מסמך חתום' },
 { step: '3 — רק אם נדרש', who: 'מורשה חתימה', role: 'חותם', meter: 'יחידה אחת לכל המסמך, כבר בזמן הניתוב' },
]

const planNames = { free: 'חינם', lite: 'לייט', basic: 'בייסיק', pro: 'פרו', enterprise: 'Unlimited' }
const planRows = computed(() => tiers.value.map(tier => ({
 plan: planNames[tier.key] || tier.name,
 participants: `עד ${Math.min(tier.maxSigningSteps ?? 20, 20)}`,
 documents: tier.signedLimit === null ? 'ללא תקרה' : String(tier.signedLimit),
 seats: tier.includedSeats === null ? 'ללא תקרה' : String(tier.includedSeats),
})))

const honestLimits = [
 'עורך הסבב מציג רשימה סדרתית, והמשתתפים פועלים אחד אחרי השני לפי הסדר שבה. אין ב-Formy קבוצת משתתפים שפועלת במקביל: לא בעורך, לא בעוזר ה-AI ולא דרך מפתח API.',
 'אפשר לקבוע תנאי להתחלת השרשרת בטופס. אין כאן הבטחה למנוע אישורים ארגוני שמנתב למנהל אחר לפי סכום או מחליף מערכת רכש.',
 'הזמנה במייל וקוד חד-פעמי, אם הוגדר, אינם אימות תעודת זהות או הבטחה לחתימה מאושרת. כל נמען צריך לשמור את הקישור שלו ולא להעביר אותו לאחרים.',
 'דחייה עוצרת את השרשרת. בקשת תיקון משהה אותה; לאחר תיקון ושליחה מחדש נדרשות החלטות חדשות על הגרסה החדשה. ברירת המחדל היא עד שלושה סבבי תיקון.',
 'לקישורים יש תוקף. פקיעת תוקף אינה אישור; הטיפול בסטטוס ובתזכורות תלוי גם בהפעלת משימות הרקע. בדקו שהבקשה אכן הגיעה לנמען.',
 'מגבלות הגנה על קצב הזמנות משותפות לשליחה מרוכזת ולשרשראות חתימה, גם במסלול בתשלום. ברירת המחדל היא 200 הזמנות לסביבת עבודה בשעה. בקשה שנשמרה או הודעה שבתור אינן הוכחת מסירה או השלמת אישור.',
]

const useCases = [
 {
  title: 'הזמנות רכש והוצאות',
  body: 'עובד מגיש בקשה ומנהל וכספים מאשרים לפי הסדר. אם אין צורך בחתימה, נשארים בתהליך אישור ללא צריכת מסמכים חתומים.',
 },
 {
  title: 'קליטת עובד חדש',
  body: 'המנהל ומשאבי אנוש בודקים את פרטי הקליטה. חתימת עובד על הסכם היא פעולה נפרדת שמגדירים רק אם היא נדרשת, ולא מסיקים אותה מאישור פנימי.',
 },
 {
  title: 'אישור תוכן או הצעת מחיר',
  body: 'בדיקה פנימית אינה קבלת ההצעה בידי הלקוח. אם נדרשת הסכמתו, מגדירים אותו כנמען עצמאי וממתינים להחלטה שלו; חתימת הספק אינה מספיקה.',
  link: {
   before: 'כך נראה התהליך כשהלקוח עצמו מאשר וחותם: ',
   label: 'אישור הצעת מחיר בחתימת הלקוח, בקישור אישי',
   to: '/features/quote-acceptance',
  },
 },
]

const workflowSteps = [
 {
  title: 'מעתיקים את טופס בקשת הרכש ומתאימים אותו',
  description: 'פתחו את תבנית בקשת חומרה או תוכנה. במסלול החינמי הסירו את שדה הקבצים המצורפים (העלאת קבצים זמינה ממסלול לייט) ואל תוסיפו חתימה. השאירו שם מבקש, מחלקה, אימייל, סוג פריט, שם פריט ומפרט. הוסיפו תקציב משוער אם הוא נדרש להחלטה שלכם.',
 },
 {
  title: 'מגדירים שני מאשרים בשרשרת ושומרים',
  description: 'בהגדרות שרשרת האישורים הפעילו את התהליך. הוסיפו תחילה מנהל ישיר בתפקיד מאשר, ואחריו כספים בתפקיד מאשר, עם כתובות אימייל נפרדות. אפשרו בקשת תיקונים לפי הצורך והפעילו אימות אימייל אם נדרש. שמרו את הגדרות השרשרת — העתקת התבנית לבדה אינה עושה זאת.',
 },
 {
  title: 'מפרסמים ומגישים בקשת ניסוי בלי חתימה',
  description: 'שתפו את הטופס הציבורי והגישו פרטי ניסוי. המנהל צריך לקבל קישור אישי ולפעול בעצמו. רק אחרי אישורו אמורה להגיע בקשה לכספים. אל תאשרו את שתי הפעולות מחשבון השולח במקום הנמענים.',
 },
 {
  title: 'בודקים החלטות, לא רק הודעות',
  description: 'ברשימת התגובות פתחו את מצב השרשרת ובדקו את שתי ההחלטות והגרסה. בדקו גם דחייה ובקשת תיקון: תקנו את התגובה כשתהליך מושהה ושלחו מחדש, בלי להסתמך על אישורי הגרסה הקודמת. נסו בקשה נוספת ובדקו שלא עברו אליה פרטים או החלטות מהראשונה. אם נדרש חותם שלישי, הוסיפו אותו במפורש ובדקו גם את הסכמתו וחתימתו.',
 },
]

const templateLinks = [
 { label: 'בקשת רכש חומרה או תוכנה', to: templatePreview, description: 'טופס איסוף בקשה; את המאשרים מגדירים בנפרד' },
 { label: 'ספריית התבניות', to: '/templates', description: 'כל התבניות בעברית' },
]

const relatedLinks = [
 { label: 'שליחת מסמך לחתימה וסבב חתימות', to: '/features/send-for-signature' },
 { label: 'טפסים ללא הגבלת תגובות', to: '/features/unlimited-responses' },
 { label: 'זיהוי ראשוני של קובץ חתימה', to: '/tools/signature-verification' },
 { label: 'חלופה ל-PowerDoc', to: '/compare/powerdoc' },
 { label: 'חתימה מאושרת לעומת חתימה רגילה', to: '/blog/approved-vs-regular-digital-signature' },
]

const faqItems = computed(() => [
 {
  question: 'כמה מהמכסה נגרע בתהליך אישור?',
  answer: 'אם המבקש אינו חותם ובשרשרת יש רק אישורים, אישורי קבלה ועותקים — אפס מסמכים חתומים. חתימת המבקש או ניתוב לחותם שומרים יחידה אחת לכל המסמך. כל המשתתפים המוגדרים עדיין נכללים במגבלת אורך השרשרת, גם אם אינם חותמים.',
 },
 {
  question: 'מה ההבדל בין מאשר לחותם?',
  answer: 'מאשר רושם החלטה על הבקשה ללא חתימה. חותם נדרש גם לחתימה ולהסכמה שלו לפעולת החתימה. בשני המקרים ההחלטה מתועדת עבור המשתתף והגרסה. עותק הוא לידיעה בלבד: הוא אינו החלטת אישור, וגם סטטוס העותק אינו מוכיח שהנמען קרא אותו.',
 },
 {
  question: 'כמה שלבים אפשר להגדיר בתהליך אחד?',
  answer: `בחינם עד ${free.value.maxSigningSteps} משתתפים מוגדרים, בלייט עד ${lite.value.maxSigningSteps} ובבייסיק עד ${basic.value.maxSigningSteps}. בפרו וב-Unlimited אין מגבלת משתתפים מצד המסלול, אך שמירת ההגדרות מוגבלת כרגע ל-20 משתתפים בכל בקשה. כל חותם, מאשר, מאשר קבלה ועותק נספר בנפרד, והם פועלים אחד אחרי השני לפי הסדר שבעורך.`,
 },
 {
  question: 'מה נשמר כתיעוד בסוף התהליך?',
  answer: 'נשמרים פרטי ההחלטות, המשתתפים, הזמנים והגרסאות. כשנאספת חתימה נשמרת גם הסכמת החותם. ייצוא PDF ותעודת חתימה תלויים בהפעלת יכולת ה-PDF ובהגדרות המסמך; אל תניחו שקובץ הופק רק כי השרשרת הושלמה. הכלי הציבורי לזיהוי קובץ חתימה אינו אימות קריפטוגרפי של שרשרת האישורים.',
 },
 {
  question: 'אפשר להגדיר מאשרים שאינם משתמשים במערכת?',
  answer: 'נמען בשרשרת יכול לפעול בקישור ההזמנה בלי מושב ניהול בסביבת העבודה. אם הוגדר אימות אימייל, עליו להשלים גם את הקוד שנשלח לכתובת שלו. זה שונה מהוספת עובד שמנהל או עורך טפסים, שעבורו חלים תנאי מושבי הצוות (הזמנת חברי צוות זמינה ממסלול בייסיק). שמרו על קישורים אישיים; הם אינם מיועדים להעברה בין אנשים.',
 },
 {
  question: 'מה קורה אם מאשר דוחה את המסמך?',
  answer: 'דחייה עוצרת את התהליך והקישורים הממתינים נשללים. בקשת תיקון היא מצב אחר: התהליך מושהה, הבעלים מתקן ושולח סבב חדש; ההחלטות הקודמות נשמרות בהיסטוריה ואינן אישור לגרסה החדשה. גם פקיעת תוקף אינה אישור. בדקו את הסטטוס לפני שמבצעים את הרכש.',
 },
 {
  question: 'האם דחייה או פקיעת תוקף מחזירות את יחידת המסמך?',
  answer: 'בתהליך שנשלח לחתימה נשמרת יחידה גם בזמן ההמתנה. אם איש לא חתם וכל משתתפי החתימה שוחררו מהתהליך, היחידה משתחררת. מסמך שכבר נחתם, לרבות חתימת המבקש, יכול להישאר נספר גם אם מאשר אחר דחה. זו מדידת שימוש, לא הוכחה שהעסקה או האישורים הושלמו.',
 },
])

useOpnSeoMeta({
 title: seoTitle,
 description: seoDescription,
 keywords: seoKeywords,
 ogTitle: seoTitle,
 ogDescription: seoDescription,
 ogType: 'website',
 ogLocale: 'he_IL',
 ogSiteName: () => appName.value,
 ogUrl: canonicalUrl,
 ogImage,
 ogImageAlt: () => `${appName.value} — תהליך אישור מסמכים בעברית`,
 twitterCard: 'summary_large_image',
 twitterTitle: seoTitle,
 twitterDescription: seoDescription,
 twitterImage: ogImage,
 breadcrumbs: [
  { name: 'בית', url: '/' },
  { name: 'יכולות', url: '/features' },
  { name: 'תהליך אישור מסמכים', url: '/features/approval-workflow' },
 ],
})

useHead({
 script: [
  {
   type: 'application/ld+json',
   key: 'aw-webpage-jsonld',
   innerHTML: computed(() => JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'WebPage',
    '@id': `${canonicalUrl.value}#webpage`,
    url: canonicalUrl.value,
    name: seoTitle.value,
    description: seoDescription.value,
    headline: 'תהליך אישור מסמכים — מהבקשה להחלטה',
    inLanguage: 'he-IL',
    datePublished: '2026-08-14',
    dateModified: lastUpdatedIso,
    isPartOf: seoOrigin.value ? { '@id': `${seoOrigin.value}/#website` } : undefined,
    publisher: seoOrigin.value ? { '@id': `${seoOrigin.value}/#organization` } : undefined,
    about: [
     { '@type': 'Thing', name: 'תהליך אישור מסמכים' },
     { '@type': 'Thing', name: 'שרשרת אישורים בארגון' },
     { '@type': 'Thing', name: 'חתימה אלקטרונית על מסמך' },
    ],
    mainEntity: { '@id': `${canonicalUrl.value}#software` },
   })),
  },
  {
   type: 'application/ld+json',
   key: 'aw-software-jsonld',
   innerHTML: computed(() => JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    '@id': `${canonicalUrl.value}#software`,
    name: appName.value,
    applicationCategory: 'BusinessApplication',
    operatingSystem: 'Web',
    inLanguage: 'he-IL',
    url: canonicalUrl.value,
    description: seoDescription.value,
    featureList: notMetered,
    offers: {
     '@type': 'Offer',
     price: '0',
     priceCurrency: 'ILS',
     availability: 'https://schema.org/InStock',
     url: canonicalUrl.value,
    },
    provider: seoOrigin.value ? { '@id': `${seoOrigin.value}/#organization` } : undefined,
    isPartOf: seoOrigin.value ? { '@id': `${seoOrigin.value}/#software-application` } : undefined,
   })),
  },
  {
   type: 'application/ld+json',
   key: 'aw-template-itemlist-jsonld',
   innerHTML: computed(() => JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    '@id': `${canonicalUrl.value}#approval-templates`,
    name: 'נקודות פתיחה להגדרת תהליך אישור',
    itemListOrder: 'https://schema.org/ItemListUnordered',
    numberOfItems: templateLinks.length,
    itemListElement: templateLinks.map((template, index) => ({
     '@type': 'ListItem',
     position: index + 1,
     name: template.label,
     description: template.description,
     url: seoOrigin.value ? `${seoOrigin.value}${template.to}` : template.to,
    })),
   })),
  },
  {
   type: 'application/ld+json',
   key: 'aw-howto-jsonld',
   innerHTML: computed(() => JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'HowTo',
    '@id': `${canonicalUrl.value}#howto`,
    name: `איך בונים ב-${appName.value} תהליך אישור מסמכים`,
    description: 'העתקת בקשת רכש, הגדרת מאשרים, הגשת ניסוי ובדיקת החלטות. חתימה נוספת נדרשת רק כשהתהליך מחייב אותה.',
    inLanguage: 'he-IL',
    tool: [{ '@type': 'HowToTool', name: appName.value }],
    step: workflowSteps.map((step, index) => ({
     '@type': 'HowToStep',
     position: index + 1,
     name: step.title,
     text: step.description,
     url: `${canonicalUrl.value}#howto-step-${index + 1}`,
    })),
   })),
  },
  {
   type: 'application/ld+json',
   key: 'aw-faq-jsonld',
   innerHTML: computed(() => JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    '@id': `${canonicalUrl.value}#faq`,
    inLanguage: 'he-IL',
    isPartOf: seoOrigin.value ? { '@id': `${seoOrigin.value}/#website` } : undefined,
    mainEntity: faqItems.value.map((item) => ({
     '@type': 'Question',
     name: item.question,
     acceptedAnswer: { '@type': 'Answer', text: item.answer },
    })),
   })),
  },
 ],
})
</script>

<style scoped>
details > summary::-webkit-details-marker {
 display: none;
}
</style>
