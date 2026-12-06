<template>
  <div dir="rtl" class="min-h-full bg-surface text-ink-800">
    <!-- Hero -->
    <section
      class="relative overflow-hidden border-b border-ink-100 bg-gradient-to-b from-white to-surface-sunken/70 px-5 py-14 sm:px-6 sm:py-18 lg:px-10"
      aria-labelledby="signature-maker-hero-heading"
    >
      <div class="mx-auto max-w-5xl">
        <nav aria-label="פירורי לחם" class="mb-6 text-sm text-ink-500">
          <ol class="flex flex-wrap items-center gap-2">
            <li><NuxtLink to="/" class="hover:text-brand-700">בית</NuxtLink></li>
            <li aria-hidden="true">/</li>
            <li><NuxtLink to="/tools" class="hover:text-brand-700">כלים ומחשבונים</NuxtLink></li>
            <li aria-hidden="true">/</li>
            <li aria-current="page" class="font-semibold text-ink-700">מחולל חתימה</li>
          </ol>
        </nav>

        <p class="text-sm font-semibold text-brand-700">מחולל חתימה גרפית · כלי חינמי של Formy</p>
        <h1
          id="signature-maker-hero-heading"
          class="mt-4 text-3xl font-bold text-ink-950 sm:text-5xl lg:leading-tight"
        >
          מחולל חתימה גרפית &mdash; יצירת חתימה דיגיטלית חינם בציור או בהקלדה
        </h1>
        <p class="mt-6 max-w-2xl text-lg leading-8 text-ink-700">
          חתימה גרפית היא תמונה של חתימת היד שלכם &mdash; וכאן יוצרים אחת בחינם, בעברית מלאה, בלי הרשמה ובלי תוכנה. ציירו את החתימה על המסך באצבע, בעט או בעכבר, או הקלידו את השם ובחרו מתוך דוגמאות סגנון כתב, ובלחיצה אחת הורידו קובץ <span class="font-semibold">PNG עם רקע שקוף</span> מוכן להדבקה ב-Word, ב-PDF, במייל או בכל מסמך. כל יצירת החתימה רצה בדפדפן שלכם; שום חתימה לא נשלחת לשרת.
        </p>
        <p class="mt-4 max-w-2xl text-base leading-7 text-ink-800">
          הקובץ הוא תמונה של החתימה. הוא לא מוכיח מי חתם ולא נועל את המסמך. כדי שמישהו יחתום על מסמך,
          <NuxtLink
            to="/features/digital-signature"
            class="font-semibold text-brand-700 underline decoration-brand-300 underline-offset-2 hover:text-brand-800"
          >שלחו אותו לחתימה ב-Formy</NuxtLink>.
        </p>

        <div class="mt-8 flex flex-wrap items-center gap-3">
          <a
            href="#signature-maker"
            class="inline-flex min-h-12 items-center justify-center gap-2 rounded-lg bg-brand-gradient-strong px-6 py-3 text-base font-bold text-white shadow-glow-brand t-fast hover:brightness-105"
          >
            יצירת החתימה עכשיו
            <UIcon name="i-lucide-arrow-down" class="h-4 w-4" aria-hidden="true" />
          </a>
          <NuxtLink
            ref="heroJourneyCta"
            to="/features/digital-signature"
            class="inline-flex min-h-12 items-center justify-center rounded-lg border border-ink-200 bg-white px-6 py-3 text-base font-semibold text-ink-800 t-fast hover:border-brand-300 hover:bg-brand-50/70 hover:no-underline"
          >
            איסוף חתימות מאחרים בטופס
          </NuxtLink>
        </div>

        <ul class="mt-8 flex flex-wrap gap-2" aria-label="יתרונות הכלי">
          <li
            v-for="proof in heroProof"
            :key="proof"
            class="rounded-full border border-ink-100 bg-white px-3 py-1.5 text-xs font-medium text-ink-600"
          >
            {{ proof }}
          </li>
        </ul>
      </div>
    </section>

    <!-- The tool -->
    <section class="px-5 py-10 sm:px-6 sm:py-12 lg:px-10" aria-labelledby="signature-maker-tool-heading">
      <h2 id="signature-maker-tool-heading" class="sr-only">מחולל החתימה</h2>
      <div class="mx-auto max-w-4xl">
        <ToolsSignatureMaker
          @export-requested="onExportRequested"
          @result-ready="journey.record('tool_result_ready', { placement: 'tool', output_format: 'png' })"
          @action-failed="reason => journey.record('tool_action_failed', { placement: 'tool', blocked_reason: reason })"
        >
          <template #next-step>
            <ToolsSuccessBridge
              :visible="hasRequestedExport"
              test-id="signature-maker-handoff"
              primary-test-id="signature-maker-business-start"
              heading-id="signature-maker-handoff-heading"
              status="הורדת קובץ החתימה התחילה."
              heading="רוצים שגם הלקוח יחתום?"
              body="במקום מסמך שמדפיסים, חותמים וסורקים, שולחים ללקוח קישור לטופס. הלקוח ממלא וחותם בעצמו מהנייד או מהמחשב, וההגשה החתומה נשמרת אצלכם עם אפשרות להפיק ממנה PDF."
              :steps="handoffSteps"
              steps-label="איך מחתימים לקוח בטופס"
              :primary="primaryCta"
              :secondary="{ to: '/features/send-for-signature', label: 'איך אוספים חתימה מלקוח' }"
              note="ההמשך לבחירתכם: הורדת החתימה נשארת חינם וללא הרשמה, והחתימה שיצרתם כאן לא מועברת לטופס."
              :journey="{ tool_id: 'signature_maker', workflow_id: 'work_confirmation', placement: 'post_export' }"
              :track-clicks="false"
              @select="onBusinessHandoff('post_export')"
            />
          </template>
        </ToolsSignatureMaker>
      </div>
    </section>

    <!-- What is a graphic signature + examples -->
    <section
      id="graphic-signature"
      class="scroll-mt-24 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
      aria-labelledby="signature-maker-graphic-heading"
    >
      <div class="mx-auto max-w-5xl">
        <p class="text-sm font-semibold text-brand-700">חתימה גרפית</p>
        <h2 id="signature-maker-graphic-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
          מה זה חתימה גרפית, ובמה היא שונה מחתימה דיגיטלית
        </h2>
        <div class="mt-5 max-w-3xl space-y-4 text-base leading-8 text-ink-700 sm:text-lg">
          <p>
            <strong>חתימה גרפית</strong> היא תמונה של חתימת היד שלכם &mdash; קו החתימה כקובץ דיגיטלי שאפשר להניח על כל מסמך. <strong>חתימה גרפית ממוחשבת</strong> היא בדיוק זה: חתימה שנוצרת ונשמרת במחשב או בטלפון, בציור על המסך או בהקלדת השם, במקום לחתום על דף ולסרוק. את שתיהן יוצרים כאן בחינם, בכמה שניות.
          </p>
          <p>
            המונח <em>חתימה דיגיטלית</em> מתאר לעיתים משהו אחר: חתימה מבוססת הצפנה לאימות מקור הנתונים ושלמותם. הקובץ כאן הוא תמונה בלבד ואינו מבצע אימות כזה. חתמתם על דף? <a href="#paper" class="font-semibold text-brand-700 underline decoration-brand-300 underline-offset-2 hover:text-brand-800">כך מכינים ממנו קובץ במכשיר שלכם</a>.
          </p>
        </div>

        <div id="signature-law" class="mt-10 max-w-3xl scroll-mt-24 rounded-lg border border-ink-100 bg-white p-6 shadow-sm sm:p-8">
          <h3 class="text-xl font-bold text-ink-950 sm:text-2xl">מה אומר חוק חתימה אלקטרונית על תמונת חתימה</h3>
          <div class="mt-4 space-y-4 text-base leading-8 text-ink-700">
            <p>
              חוק חתימה אלקטרונית, התשס"א-2001, מגדיר חתימה אלקטרונית כ"מידע אלקטרוני או סימן אלקטרוני, שהוצמד או שנקשר למסר אלקטרוני". תמונת חתימה שהדבקתם במסמך דיגיטלי יכולה להיחשב חתימה כזו, ולא יותר. היא לא <strong>חתימה אלקטרונית מאובטחת</strong>: לשם כך החוק דורש, בין השאר, שהחתימה תופק באמצעי שבשליטתו הבלעדית של החותם ושתאפשר לזהות שינוי שנעשה במסמך אחרי החתימה. תמונה לא עומדת בשני התנאים האלה: כל מי שיש לו עותק שלה יכול להדביק אותה, והיא לא מראה אם המסמך השתנה. היא גם לא <strong>חתימה אלקטרונית מאושרת</strong>, כלומר חתימה מאובטחת שגורם מאשר הנפיק לה תעודה.
            </p>
            <p>
              כשחיקוק דורש חתימה, אפשר לעמוד בדרישה במסמך אלקטרוני בחתימה מאושרת, או בחתימה אלקטרונית אחרת, "ובלבד שמתקיימות, ברמת ודאות מספקת בנסיבות העניין, התכליות לדרישת החתימה" (סעיף 2(א)). יש מסמכים שהחוק קובע להם אחרת: על צוואה בעדים או בפני רשות, ועל זיכרון דברים של צוואה בעל פה, אפשר לחתום רק בחתימה אלקטרונית מאושרת, ועל צוואה בכתב יד אי אפשר לחתום בחתימה אלקטרונית בכלל (סעיף 2(ב) והתוספת הראשונה). מצד שני, "לא תישלל קבילותה של חתימה רק בשל היותה חתימה אלקטרונית" (סעיף 3(א)), אבל זה לא אומר שבית משפט ישתכנע מי חתם או שהמסמך תקף. ובחוזה, צד שיש לו עדיפות בעיצוב אופן החתימה האלקטרונית, ורוצה להסתמך על החתימה של הצד השני, צריך להוכיח שהצד השני הוא שחתם (סעיף 3א). לפני שאתם מסתמכים על תמונת חתימה במסמך חשוב, בדקו מה נדרש בו. זה לא ייעוץ משפטי.
            </p>
            <p>
              <strong>מה Formy מוסיף כשמסמך צריך להיחתם ולהישמר.</strong> החותם חותם בעצמו, בטופס או על קובץ PDF שהעליתם, אחרי שאישר שהוא מסכים לחתום בחתימה אלקטרונית. כל תגובה חתומה נשמרת עם זמן השרת, כתובת ה-IP, פרטי הדפדפן וטביעת SHA-256 של התשובות, וה-PDF שלה כולל כברירת מחדל תעודת השלמה, שאפשר לכבות. גם זו חתימה אלקטרונית רגילה, לא מאושרת: התיעוד עוזר להראות מה נחתם, מתי ומאיזה דפדפן, אבל לא מאמת את זהות החותם. קוד חד-פעמי לחותם מראה רק שיש לו גישה לתיבת המייל או לטלפון שאליהם נשלח הקוד.
              <NuxtLink
                to="/features/digital-signature"
                class="font-semibold text-brand-700 underline decoration-brand-300 underline-offset-2 hover:text-brand-800"
              >איך החתימה עובדת ב-Formy</NuxtLink>.
            </p>
          </div>
          <p id="signature-law-sources" class="mt-6 text-sm font-semibold text-ink-900">המקורות</p>
          <ul class="mt-2 grid gap-2" aria-labelledby="signature-law-sources">
            <li v-for="source in lawSources" :key="source.url" class="text-sm leading-6 text-ink-700">
              <a
                :href="source.url"
                target="_blank"
                rel="noopener"
                class="font-semibold text-brand-700 underline decoration-brand-300 underline-offset-2 hover:text-brand-800"
              >{{ source.title }}</a>
              <span class="block text-ink-500">{{ source.note }}</span>
            </li>
          </ul>
        </div>

        <h3 class="mt-12 text-xl font-bold text-ink-950 sm:text-2xl">דוגמאות וסגנונות לחתימה גרפית</h3>
        <p class="mt-3 max-w-3xl text-base leading-7 text-ink-600">
          אין חתימה אחת מושלמת &mdash; חתימה גרפית טובה היא פשוט עקבית וברורה לכם. הנה כמה סגנונות נפוצים להשראה; בחרו כיוון, ואז ציירו את החתימה שלכם או הקלידו את השם ובחרו סגנון כתב במחולל שלמעלה.
        </p>
        <ul class="mt-8 grid gap-5 sm:grid-cols-3">
          <li
            v-for="example in signatureExamples"
            :key="example.label"
            class="rounded-xl border border-ink-100 bg-white p-5 shadow-sm"
          >
            <div class="flex h-24 items-center justify-center rounded-lg bg-surface-sunken/60 px-4">
              <svg viewBox="0 0 220 70" class="h-16 w-full text-ink-800" fill="none" role="img" :aria-label="`דוגמת חתימה גרפית בסגנון ${example.label}`">
                <path
                  v-for="(d, index) in example.paths"
                  :key="index"
                  :d="d"
                  stroke="currentColor"
                  stroke-width="2.5"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                />
              </svg>
            </div>
            <h4 class="mt-4 text-base font-bold text-ink-950">{{ example.label }}</h4>
            <p class="mt-1 text-sm leading-6 text-ink-600">{{ example.hint }}</p>
          </li>
        </ul>
        <div class="mt-8">
          <a
            href="#signature-maker"
            class="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-brand-200 bg-brand-50/70 px-5 py-2.5 text-sm font-bold text-brand-700 t-fast hover:bg-brand-100"
          >
            צרו את החתימה הגרפית שלכם
            <UIcon name="i-lucide-arrow-up" class="h-4 w-4" aria-hidden="true" />
          </a>
        </div>
      </div>
    </section>

    <!-- How it works -->
    <section
      id="how"
      class="scroll-mt-24 bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
      aria-labelledby="signature-maker-how-heading"
    >
      <div class="mx-auto max-w-5xl">
        <p class="text-sm font-semibold text-brand-700">איך זה עובד</p>
        <h2 id="signature-maker-how-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
          ארבעה שלבים מחתימה במסך לקובץ מוכן להדבקה
        </h2>
        <ol class="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          <li
            v-for="(step, index) in howToSteps"
            :key="step.title"
            class="rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
          >
            <span class="flex h-9 w-9 items-center justify-center rounded-full bg-brand-100 text-base font-bold text-brand-700">{{ index + 1 }}</span>
            <h3 class="mt-4 text-lg font-bold text-ink-950">{{ step.title }}</h3>
            <p class="mt-2 text-sm leading-6 text-ink-600">{{ step.text }}</p>
          </li>
        </ol>

        <div id="paper" class="mt-16 scroll-mt-24">
          <h3 class="text-2xl font-bold text-ink-950 sm:text-3xl">
            חתימה מדף: מצלמים ומנקים את הרקע במכשיר שלכם
          </h3>
          <p class="mt-4 max-w-3xl text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
            הדרך הקצרה היא לצייר את החתימה כאן. אם חשוב לכם שהקובץ ייראה בדיוק כמו החתימה שלכם על נייר, אפשר להכין אותו מדף. המחולל לא מקבל תמונה, ולכן את השלבים האלה עושים בטלפון או במחשב:
          </p>
          <ol class="mt-6 max-w-3xl space-y-3">
            <li
              v-for="(step, index) in paperSteps"
              :key="step.title"
              class="flex items-start gap-4 rounded-lg border border-ink-100 bg-white p-4 shadow-sm"
            >
              <span class="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-100 text-sm font-bold text-brand-700">{{ index + 1 }}</span>
              <p class="text-sm leading-6 text-ink-700 sm:text-base sm:leading-7">
                <strong class="font-bold text-ink-950">{{ step.title }}.</strong>
                {{ step.text }}
              </p>
            </li>
          </ol>
          <p class="mt-5 flex max-w-3xl items-start gap-3 rounded-lg border border-brand-100 bg-brand-50/40 p-4 text-sm leading-6 text-ink-700">
            <UIcon name="i-lucide-shield-check" class="mt-0.5 h-5 w-5 shrink-0 text-brand-700" aria-hidden="true" />
            <span>לא מעלים את תמונת החתימה לאתר להסרת רקע: כך עותק שלה עובר לשרת של מישהו אחר. גם המחולל כאן עובד בדפדפן שלכם, והחתימה לא נשלחת לשרת.</span>
          </p>
        </div>
      </div>
    </section>

    <!-- What you can do with the signature -->
    <section
      id="uses"
      class="scroll-mt-24 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
      aria-labelledby="signature-maker-uses-heading"
    >
      <div class="mx-auto max-w-5xl">
        <p class="text-sm font-semibold text-brand-700">מה עושים עם החתימה</p>
        <h2 id="signature-maker-uses-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
          חתימה אחת &mdash; מתאימה לכל מסמך
        </h2>
        <p class="mt-4 max-w-3xl text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
          קובץ PNG עם רקע שקוף נשתל מעל הטקסט בלי ריבוע לבן שמסתיר את המסמך. כך אפשר לחתום בקלות במגוון מקומות:
        </p>
        <ul class="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          <li
            v-for="useCase in useCases"
            :key="useCase.title"
            class="rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
          >
            <div class="inline-flex h-10 w-10 items-center justify-center rounded-md bg-brand-50 text-brand-700 ring-1 ring-brand-100" aria-hidden="true">
              <UIcon :name="useCase.icon" class="h-5 w-5" aria-hidden="true" />
            </div>
            <h3 class="mt-4 text-lg font-bold text-ink-950">{{ useCase.title }}</h3>
            <p class="mt-2 text-sm leading-6 text-ink-600">{{ useCase.text }}</p>
          </li>
        </ul>
      </div>
    </section>

    <!-- Privacy -->
    <section
      id="privacy"
      class="scroll-mt-24 bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
      aria-labelledby="signature-maker-privacy-heading"
    >
      <div class="mx-auto max-w-5xl grid gap-8 lg:grid-cols-2 lg:items-center">
        <div>
          <p class="text-sm font-semibold text-brand-700">פרטיות</p>
          <h2 id="signature-maker-privacy-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
            החתימה נוצרת אצלכם בדפדפן &mdash; לא עולה לשום שרת
          </h2>
          <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
            כל הציור, ההקלדה והייצוא ל-PNG מתבצעים מקומית במכשיר שלכם בעזרת קנבס בדפדפן. אנחנו לא שומרים את החתימה, לא מעלים אותה ולא דורשים הרשמה. סגרתם את הדף &mdash; לא נשאר ממנה זכר אצלנו.
          </p>
          <p class="mt-4 text-base leading-7 text-ink-600">
            אם אישרתם עוגיות מעבר להכרחיות, נשלחות הודעות על לחיצות ועל הורדות, בלי החתימה ובלי השם.
            <a href="#how-we-checked" class="font-semibold text-brand-700 underline decoration-brand-300 underline-offset-2 hover:text-brand-800">כך בדקנו את זה</a>.
          </p>
        </div>
        <ul class="grid gap-3">
          <li
            v-for="point in privacyPoints"
            :key="point"
            class="flex items-start gap-3 rounded-lg border border-ink-100 bg-white p-4 text-sm leading-6 text-ink-700"
          >
            <UIcon name="i-lucide-shield-check" class="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" aria-hidden="true" />
            <span>{{ point }}</span>
          </li>
        </ul>
      </div>
    </section>

    <!-- How we checked -->
    <section
      id="how-we-checked"
      class="scroll-mt-24 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
      aria-labelledby="signature-maker-checked-heading"
    >
      <div class="mx-auto max-w-5xl">
        <p class="text-sm font-semibold text-brand-700">איך בדקנו</p>
        <h2 id="signature-maker-checked-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
          איך בדקנו את המחולל
        </h2>
        <p class="mt-4 max-w-3xl text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
          ב-<time :datetime="verifiedAt">5 בנובמבר 2026</time> הפעלנו את המחולל בעמוד הזה, באתר עצמו, בדפדפן Chromium 145: במסך מחשב עם עכבר, ובמסך בגודל של טלפון במגע. עברנו על כל מסך פעמיים: פעם אחרי שאישרנו את כל העוגיות, כדי לראות גם מה כלי המדידה שולחים, ופעם בלי לאשר אותן. אלה המקרים שבדקנו:
        </p>
        <div class="mt-8 overflow-x-auto" tabindex="0" role="region" aria-labelledby="signature-maker-checked-heading">
          <table class="w-full min-w-[40rem] border-collapse text-start text-sm">
            <thead>
              <tr class="border-b border-ink-200 text-ink-500">
                <th scope="col" class="py-3 pe-4 text-start font-semibold">מה בדקנו</th>
                <th scope="col" class="py-3 pe-4 text-start font-semibold">מה ציפינו</th>
                <th scope="col" class="py-3 text-start font-semibold">מה יצא</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-ink-100 align-top text-ink-700">
              <tr v-for="row in checkedCases" :key="row.check">
                <th scope="row" class="py-3 pe-4 text-start font-medium text-ink-900">{{ row.check }}</th>
                <td class="py-3 pe-4">{{ row.expected }}</td>
                <td class="py-3 leading-6">{{ row.result }}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <div class="mt-10 grid gap-8 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] sm:items-start">
          <figure
            v-for="capture in checkCaptures"
            :key="capture.key"
            :class="capture.wide ? 'sm:col-span-2' : ''"
          >
            <picture>
              <CaptureSources
                :jpg="capture.jpg"
                :webp="capture.webp"
                :sizes="capture.sizes"
              />
              <img
                :src="publicAssetUrl(capture.jpg)"
                :alt="capture.alt"
                :width="capture.width"
                :height="capture.height"
                class="h-auto w-full rounded-lg border border-ink-200 bg-white shadow-sm"
                loading="lazy"
                decoding="async"
              >
            </picture>
            <figcaption class="mt-3 text-sm leading-6 text-ink-600">{{ capture.caption }}</figcaption>
          </figure>
        </div>

        <h3 class="mt-12 text-xl font-bold text-ink-950">מה עוד לא בדקנו, ומה המחולל לא עושה</h3>
        <p class="mt-3 max-w-3xl text-base leading-7 text-ink-600">
          עוד לא הדבקנו את הקובץ במסמך Word ובחתימה של Gmail, ולא בדקנו בטלפון אמיתי: המסך בגודל של טלפון היה דפדפן מחשב שמדמה מסך מגע. המחולל מייצר קובץ תמונה בלבד. שמירת החתימה, הצמדתה למסמך, הוכחה מי חתם ונעילת המסמך דורשות כלי אחר.
        </p>

        <h3 class="mt-10 text-xl font-bold text-ink-950">הבדיקות שרצות לפני כל עדכון של האתר</h3>
        <ul class="mt-3 max-w-3xl list-disc space-y-3 ps-5 text-base leading-7 text-ink-600">
          <li>
            <code dir="ltr" class="text-sm text-ink-800">test/browser/signature-maker-mobile.test.ts</code>
            מציירת במגע על המחולל בדפדפן אמיתי, במסך בגודל של טלפון, מסובבת את המסך ובודקת שהציור נשמר. היא בודקת גם שבקובץ השקוף יש פיקסלים שקופים ובקובץ הלבן אין, ושהמחולל לא שלח שום בקשה ולא שמר דבר בדפדפן.
          </li>
          <li>
            <code dir="ltr" class="text-sm text-ink-800">test/nuxt/signature-maker-handoff.spec.ts</code>
            בודקת שההצעה להחתים לקוח בטופס מופיעה רק אחרי שהורדה התחילה, שההודעות על ההורדה לא כוללות את החתימה או את השם, ושהטופס המוצע לא מקבל את קובץ החתימה שלכם.
          </li>
        </ul>
      </div>
    </section>

    <!-- Beyond an image: collect signatures in a form -->
    <section
      id="collect"
      class="scroll-mt-24 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
      aria-labelledby="signature-maker-collect-heading"
    >
      <div class="mx-auto max-w-5xl">
        <p class="text-sm font-semibold text-brand-700">צעד אחד קדימה</p>
        <h2 id="signature-maker-collect-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
          צריכים לאסוף חתימות מאחרים? עברו מתמונה לטופס חתום
        </h2>
        <div class="mt-4 grid gap-8 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start">
          <p class="max-w-3xl text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
            תמונת החתימה שלכם אינה מחליפה חתימת לקוח. לאיסוף אישור ביצוע עבודה מתחילים מתבנית עם <strong>חתימת הלקוח</strong> כשדה נדרש: בודקים, מפרסמים ומשתפים קישור. הלקוח ממלא את פרטי העבודה, מציין הערות וחותם בעצמו. כל מילוי נשמר כהגשה נפרדת, שממנה אפשר להפיק PDF. זהו טופס למילוי, לא חתימה על קובץ PDF קיים ולא מסמך נעול שבו קבעתם מראש את כל הפרטים.
          </p>
          <figure class="mx-auto w-full max-w-xs lg:mx-0">
            <img
              :src="publicAssetUrl('/img/tools/customer-signature-form.png')"
              alt="שדה החתימה בתבנית אישור ביצוע עבודה, כפי שהלקוח רואה אותו בנייד: הנחיה לחתום באצבע, מסגרת עם חתימה, כפתור ניקוי ואפשרות להעלות קובץ, וכפתור אישור וסיום."
              width="660"
              height="636"
              loading="lazy"
              decoding="async"
              class="h-auto w-full rounded-xl border border-ink-100 bg-white p-2 shadow-sm"
            >
            <figcaption class="mt-2 text-sm leading-6 text-ink-600">
              כך נראה שדה החתימה אצל הלקוח בתבנית אישור ביצוע עבודה.
            </figcaption>
          </figure>
        </div>
        <div class="mt-8 grid gap-5 sm:grid-cols-3">
          <div
            v-for="item in collectValue"
            :key="item.title"
            class="rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
          >
            <div class="inline-flex h-10 w-10 items-center justify-center rounded-md bg-brand-50 text-brand-700 ring-1 ring-brand-100" aria-hidden="true">
              <UIcon :name="item.icon" class="h-5 w-5" aria-hidden="true" />
            </div>
            <h3 class="mt-4 text-base font-bold text-ink-950">{{ item.title }}</h3>
            <p class="mt-2 text-sm leading-6 text-ink-600">{{ item.text }}</p>
          </div>
        </div>
        <div class="mt-8 flex flex-wrap items-center gap-3">
          <NuxtLink
            :to="primaryCta.to"
            class="inline-flex min-h-12 items-center justify-center gap-2 rounded-lg bg-brand-gradient-strong px-6 py-3 text-base font-bold text-white shadow-glow-brand t-fast hover:brightness-105"
            ref="collectJourneyCta"
            @click="onBusinessHandoff('collect_section')"
          >
            {{ primaryCta.label }}
            <UIcon name="i-lucide-arrow-left" class="h-4 w-4" aria-hidden="true" />
          </NuxtLink>
          <NuxtLink
            to="/features/digital-signature"
            class="inline-flex min-h-12 items-center justify-center rounded-lg border border-ink-200 bg-white px-6 py-3 text-base font-semibold text-ink-800 t-fast hover:border-brand-300 hover:bg-brand-50/70 hover:no-underline"
          >
            על שדה החתימה הדיגיטלית
          </NuxtLink>
        </div>
        <p class="mt-5 max-w-3xl text-xs leading-6 text-ink-500">
          הערה: הכלי יוצר תמונת חתימה בלבד. מה החוק אומר על תמונת חתימה, ומה התיעוד ב-Formy מוסיף, <a href="#signature-law" class="underline decoration-ink-300 underline-offset-2 hover:text-brand-700">בפסקה על חוק חתימה אלקטרונית</a>. העמוד הזה אינו ייעוץ משפטי.
        </p>
      </div>
    </section>

    <!-- Comparison -->
    <section
      id="comparison"
      class="scroll-mt-24 bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
      aria-labelledby="signature-maker-comparison-heading"
    >
      <div class="mx-auto max-w-5xl">
        <p class="text-sm font-semibold text-brand-700">מתי כל אחד מתאים</p>
        <h2 id="signature-maker-comparison-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
          תמונת חתימה מול שדה חתימה בטופס
        </h2>
        <div class="mt-8 overflow-x-auto" tabindex="0">
          <table class="w-full min-w-[34rem] border-collapse text-start text-sm">
            <thead>
              <tr class="border-b border-ink-200 text-ink-500">
                <th class="py-3 pe-4 text-start font-semibold">מה משווים</th>
                <th class="py-3 pe-4 text-start font-semibold">מחולל החתימה (תמונה)</th>
                <th class="py-3 text-start font-semibold">שדה חתימה בטופס Formy</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-ink-100 text-ink-700">
              <tr v-for="row in comparisonRows" :key="row.label">
                <td class="py-3 pe-4 font-medium text-ink-900">{{ row.label }}</td>
                <td class="py-3 pe-4">{{ row.maker }}</td>
                <td class="py-3">{{ row.form }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </section>

    <!-- Related guides -->
    <section
      id="guides"
      class="scroll-mt-24 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
      aria-labelledby="signature-maker-guides-heading"
    >
      <div class="mx-auto max-w-5xl">
        <p class="text-sm font-semibold text-brand-700">להעמקה</p>
        <h2 id="signature-maker-guides-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
          מדריכים קשורים על חתימה דיגיטלית
        </h2>
        <ul class="mt-8 grid gap-4 sm:grid-cols-2">
          <li v-for="guide in relatedGuides" :key="guide.to">
            <NuxtLink
              :to="guide.to"
              class="flex h-full items-start gap-3 rounded-lg border border-ink-100 bg-white p-5 shadow-sm t-fast hover:border-brand-300 hover:no-underline hover:shadow-pop"
            >
              <UIcon name="i-lucide-arrow-up-left" class="mt-0.5 h-5 w-5 shrink-0 text-brand-600" aria-hidden="true" />
              <span>
                <span class="block font-semibold text-ink-900">{{ guide.title }}</span>
                <span class="mt-1 block text-sm leading-6 text-ink-500">{{ guide.text }}</span>
              </span>
            </NuxtLink>
          </li>
        </ul>
      </div>
    </section>

    <!-- FAQ -->
    <section
      id="faq"
      class="scroll-mt-24 bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
      aria-labelledby="signature-maker-faq-heading"
    >
      <div class="mx-auto max-w-3xl">
        <p class="text-sm font-semibold text-brand-700">שאלות נפוצות</p>
        <h2 id="signature-maker-faq-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
          שאלות נפוצות על יצירת חתימה דיגיטלית
        </h2>
        <dl class="mt-8 divide-y divide-ink-100">
          <div v-for="item in faqItems" :key="item.question" class="py-5">
            <dt class="text-lg font-semibold text-ink-950">{{ item.question }}</dt>
            <dd class="mt-2 text-base leading-8 text-ink-600">{{ item.answer }}</dd>
          </div>
        </dl>
      </div>
    </section>

    <!-- Who wrote the page -->
    <section id="about-page" class="scroll-mt-24 border-t border-ink-100 bg-white px-5 py-12 sm:px-6 lg:px-10" aria-labelledby="signature-maker-about-heading">
      <div class="mx-auto max-w-4xl rounded-lg border border-ink-100 bg-surface-muted p-6">
        <h2 id="signature-maker-about-heading" class="text-lg font-bold text-ink-950">מי כתב את העמוד ואיך הוא נבדק</h2>
        <p class="mt-3 text-sm leading-7 text-ink-700">
          <picture class="me-2 inline-flex shrink-0 align-middle">
            <source :srcset="publicAssetUrl(author.photo.avatarWebp)" type="image/webp">
            <img
              :src="publicAssetUrl(author.photo.avatarJpg)"
              alt=""
              width="24"
              height="24"
              class="h-6 w-6 rounded-full object-cover"
              decoding="async"
              fetchpriority="low"
            >
          </picture>
          נכתב על ידי
          <NuxtLink
            v-if="authorPath"
            :to="authorPath"
            rel="author"
            class="font-semibold text-brand-700 underline"
          >{{ author.name }}</NuxtLink>
          <span v-else class="font-semibold">{{ author.name }}</span>,
          {{ author.role }}. את המחולל בדקנו באתר ב-5 בנובמבר 2026, כמו שמתואר בפרק "איך בדקנו", ואת מה שהעמוד אומר על החוק השווינו באותו יום לנוסח החוק שבמקורות. העמוד אינו ייעוץ משפטי.
        </p>
        <ContentProvenanceNote byline class="mt-3 text-ink-700" :last-verified="verifiedAt" />
        <p class="mt-3 text-sm leading-7 text-ink-700">
          מצאתם משהו שכבר לא נכון? כתבו ל-<a href="mailto:support@formy.co.il" class="font-semibold text-brand-700 underline" dir="ltr">support@formy.co.il</a>.
        </p>
      </div>
    </section>
  </div>
</template>

<script setup>
import CaptureSources from '~/components/pages/CaptureSources.vue'
import { ogCardPath } from '~/data/seo/og-cards.js'
import { captureProductEvent } from '~/composables/useProductAnalytics'
import { TOMER_GAL, authorPersonJsonLd } from '~/data/authors.js'
import { ELECTRONIC_SIGNATURE_LAW_SOURCES, SIGNATURE_MAKER_VERIFIED_AT } from '~/data/seo/signature-tools.js'
import { INDEXABLE_STATIC_MARKETING_PATHS } from '~/lib/seo/indexability-contract.js'

definePageMeta({
  middleware: ['root-redirect', 'self-hosted'],
})

defineRouteRules({
  swr: 3600,
})

const runtimeConfig = useRuntimeConfig()
const { isAuthenticated, isLocalActorMode } = useCurrentActor()

const appName = computed(() => runtimeConfig.public.appName || 'Formy')
const seoOrigin = computed(() => String(runtimeConfig.public.appUrl || '').replace(/\/$/, ''))
const canonicalUrl = computed(() => (seoOrigin.value ? `${seoOrigin.value}/tools/signature-maker` : '/tools/signature-maker'))
const ogImage = computed(() => {
  const cardPath = ogCardPath('signature-maker')
  return seoOrigin.value ? `${seoOrigin.value}${cardPath}` : cardPath
})

const isSelfHosted = computed(
  () => !!useFeatureFlag('self_hosted', false) && !useFeatureFlag('allow_public_registration', false)
)
const shouldGoDashboard = useMarketingCtaAuth({ isAuthenticated, isLocalActorMode })
const publicAssetUrl = usePublicAssetUrl()
// The URL the page's <img> loads (the asset CDN in production), made absolute,
// so an ImageObject names the image the reader sees (docs/seo/images/README.md).
const absoluteAsset = (assetPath) => {
  const url = publicAssetUrl(assetPath)
  return /^https?:\/\//.test(url) ? url : (seoOrigin.value ? `${seoOrigin.value}${url}` : url)
}
const hasRequestedExport = ref(false)
const signingTemplate = 'work-completion-confirmation-form-template'
const journey = useJourneyAnalytics('signature_maker')
const heroJourneyCta = ref(null)
const collectJourneyCta = ref(null)
const handoffSteps = ['פותחים תבנית אישור ביצוע עבודה ומפרסמים', 'שולחים ללקוח את הקישור', 'הלקוח ממלא וחותם']
useJourneyCta(heroJourneyCta, { tool_id: 'signature_maker', workflow_id: 'collect_signatures', placement: 'hero' })
useJourneyCta(collectJourneyCta, { tool_id: 'signature_maker', workflow_id: 'work_confirmation', placement: 'collect_section' }, { trackClicks: false })

function onExportRequested() {
  hasRequestedExport.value = true
  captureProductEvent('signature_maker_export_requested', { contract: 'signature-maker-handoff-v1' })
}

function onBusinessHandoff(placement) {
  captureProductEvent('signature_maker_business_handoff_selected', {
    contract: 'signature-maker-handoff-v1',
    placement,
  })
}

const primaryCta = computed(() => {
  const query = { template: signingTemplate, ref: 'tools_signature_maker' }
  if (shouldGoDashboard.value) {
    return { to: { name: 'forms-create', query }, label: 'פתיחת תבנית לאישור עבודה' }
  }
  if (isSelfHosted.value) {
    return { to: { name: 'login', query }, label: 'כניסה לתבנית אישור עבודה' }
  }
  return { to: { name: 'register', query }, label: 'התחלה מתבנית אישור עבודה' }
})

const lastUpdatedIso = '2026-11-05'
const verifiedAt = SIGNATURE_MAKER_VERIFIED_AT
const lawSources = ELECTRONIC_SIGNATURE_LAW_SOURCES

const author = TOMER_GAL
const authorPath = INDEXABLE_STATIC_MARKETING_PATHS.includes(author.path) ? author.path : null
const authorJsonLd = computed(() => (authorPath
  ? authorPersonJsonLd(author, seoOrigin.value, { image: 'avatar' })
  : { '@type': 'Person', name: author.name, alternateName: author.alternateName, jobTitle: author.jobTitle }))

const seoTitle = computed(() => `מחולל חתימה גרפית — יצירת חתימה דיגיטלית חינם | ${appName.value}`)
const seoDescription = 'מחולל חתימה גרפית חינם בעברית: ציירו על המסך או הקלידו שם, בחרו סגנון והורידו חתימה כ-PNG עם רקע שקוף ל-Word, ל-PDF ולמייל. בלי הרשמה, בדפדפן.'
const seoKeywords = 'חתימה גרפית, מחולל חתימה גרפית, יצירת חתימה גרפית, יצירת חתימה גרפית חינם, חתימה גרפית ממוחשבת, דוגמת חתימה, דוגמאות חתימות, סגנונות חתימה, יצירת חתימה דיגיטלית חינם, מחולל חתימה, חתימה על המסך, חתימה בכתב יד, סריקת חתימה, צילום חתימה מדף, חתימה שקופה PNG, חתימה לוורד, חתימה ל-PDF, signature maker, Formy'

const heroProof = [
  'חינם, בלי הרשמה',
  'ציור או הקלדה',
  'דוגמאות סגנון לבחירה',
  'PNG עם רקע שקוף',
  'רץ בדפדפן, בלי העלאה לשרת',
]

// Decorative example signatures (hand-authored SVG paths) for the
// "דוגמאות וסגנונות" gallery — serves the דוגמת חתימה / סגנונות חתימה intent.
const signatureExamples = [
  {
    label: 'חתימה רהוטה',
    hint: 'קו זורם ורציף. הסגנון הנפוץ ביותר.',
    paths: ['M10 46 C 26 14 42 14 50 42 C 56 60 74 60 82 42 C 90 18 108 18 116 42 C 122 60 140 60 150 42 C 160 20 178 20 188 42 C 192 52 202 50 212 38'],
  },
  {
    label: 'חתימה עם קו תחתון',
    hint: 'משיכה אחת מתחת לשם, שנראית רשמית.',
    paths: [
      'M22 40 C 36 16 54 20 60 38 C 66 54 84 54 92 38 C 102 18 122 20 130 40 C 135 52 150 52 160 38',
      'M18 58 C 78 70 150 66 200 50',
    ],
  },
  {
    label: 'חתימה משופעת',
    hint: 'נטייה קלה קדימה, דינמית ואישית.',
    paths: [
      'M14 58 L 36 22',
      'M24 44 C 40 32 56 46 66 35 C 80 20 96 41 108 32 C 124 21 138 43 152 32 C 168 21 186 38 206 24',
    ],
  },
]

const howToSteps = [
  { title: 'בחרו ציור או הקלדה', text: 'מצב "ציור" לחתימה בכתב יד באצבע, בעט או בעכבר; מצב "הקלדה" כדי להפוך את השם לחתימה בסגנון כתב.' },
  { title: 'צרו את החתימה', text: 'ציירו ישירות על אזור החתימה, או הקלידו את שמכם ובחרו אחד מסגנונות הכתב המוצעים.' },
  { title: 'בחרו צבע ועובי', text: 'בחרו שחור, כחול או אדום, וכשמציירים גם את עובי הקו, כדי שהחתימה תיראה טבעית.' },
  { title: 'הורידו PNG שקוף', text: 'לחיצה על "הורדה כ-PNG שקוף" שומרת קובץ חתוך, ללא רקע, מוכן להדבקה בכל מסמך.' },
]

// The paper route moved here from /blog/signature-maker-guide (now a 301 to this
// page). The background comes off on the reader's own device, never on an upload site.
const paperSteps = [
  { title: 'חותמים על דף לבן', text: 'דף חלק בלי שורות, ועט כהה: שחור או כחול כהה. ככל שהקו כהה יותר על הלבן, קל יותר לנקות את הרקע.' },
  { title: 'מצלמים מלמעלה', text: 'הטלפון מקביל לדף, באור אחיד ובלי צל של היד או של הטלפון. אפשר גם לסרוק את הדף.' },
  { title: 'חותכים סביב החתימה', text: 'משאירים שוליים קטנים, בלי קצה הדף ובלי טקסט אחר.' },
  { title: 'מנקים את הרקע במכשיר', text: 'בעורך תמונות שמותקן אצלכם משתמשים בפעולה שמסירה רקע, או בפעולה שהופכת צבע לשקוף ובוחרים בלבן. בצילום הדף לא יוצא לבן אחיד, אז כדאי קודם להגביר את הניגודיות עד שהדף לבן לגמרי והקו כהה.' },
  { title: 'שומרים כ-PNG ובודקים על רקע כהה', text: 'PNG שומר את הרקע השקוף, ו-JPG לא. על רקע כהה רואים אם נשארו שאריות לבנות סביב הקו.' },
]

const useCases = [
  { icon: 'i-lucide:file-text', title: 'חתימה ב-Word', text: 'הוסיפו את ה-PNG השקוף כתמונה מעל שורת החתימה במכתב, בחוזה או בהצעת מחיר.' },
  { icon: 'i-lucide:file-signature', title: 'חתימה על PDF', text: 'הדביקו את החתימה מעל המסמך ב-PDF בלי להסתיר אותו עם ריבוע לבן.' },
  { icon: 'i-lucide:mail', title: 'חתימה במייל', text: 'שלבו את החתימה הגרפית בחתימת המייל או בתחתית הודעה רשמית.' },
  { icon: 'i-lucide:stamp', title: 'מסמכים רשמיים', text: 'חתמו על טפסים, אישורים ומכתבים שאתם ממלאים במחשב לפני שליחה או הדפסה.' },
  { icon: 'i-lucide:image', title: 'תמונת רקע שקוף', text: 'הרקע השקוף מאפשר לשבץ את החתימה מעל כל צבע או תוכן בלי קצוות לבנים.' },
  { icon: 'i-lucide:printer', title: 'הדפסה', text: 'אפשר גם להוריד גרסה עם רקע לבן להדפסה נקייה על נייר.' },
]

const privacyPoints = [
  'הציור והייצוא מתבצעים בקנבס בדפדפן, בלי העלאה לשרת.',
  'אין הרשמה, אין מסירת אימייל ואין התקנת תוכנה.',
  'אנחנו לא שומרים את קובץ החתימה אצלנו.',
  'אפשר לנקות ולצייר מחדש בכל רגע, ללא הגבלה.',
]

// The production check of 2026-11-05 (data/seo/signature-tools.js; the method and
// the results are in docs/seo/decision-log/2026-11-05-helpful-content-signature-tools.md).
const checkedCases = [
  {
    check: 'ציור בעכבר במסך מחשב, והורדה כ-"PNG שקוף"',
    expected: 'רקע שקוף סביב הקו',
    result: 'קובץ PNG עם שכבת שקיפות: 94% מהפיקסלים שקופים לגמרי, וגם ארבע הפינות.',
  },
  {
    check: 'ציור במגע במסך בגודל של טלפון, והורדה כ-"PNG שקוף"',
    expected: 'אותה תוצאה',
    result: 'קובץ PNG עם שכבת שקיפות: 90% מהפיקסלים שקופים לגמרי, וגם ארבע הפינות.',
  },
  {
    check: 'הורדה כ-"PNG עם רקע לבן", בשני המסכים',
    expected: 'רקע לבן ואטום',
    result: 'כל הפיקסלים אטומים, והפינות לבנות.',
  },
  {
    check: 'הקלדת "ישראל ישראלי" בכל אחד משלושת הסגנונות',
    expected: 'השם בכתב שנראה כמו חתימה, על רקע שקוף',
    result: 'שלושה קבצים שקופים, אבל אף אחד לא נראה ככתב יד: "רהוט" ו"נמרץ" יצאו כמעט זהים, באותיות דפוס עבות, ו"קלאסי" יצא באותיות דפוס דקות. הגופנים הרהוטים שהסגנון "רהוט" מבקש מהמכשיר לא כוללים אותיות עבריות, ולכן הדפדפן מציג את השם בגופן רגיל. רוצים חתימה שנראית כתובה ביד? ציירו אותה.',
  },
  {
    check: 'שני הקבצים על שורת חתימה במסמך PDF',
    expected: 'הקובץ השקוף לא מסתיר את המסמך',
    result: 'הקובץ השקוף נשמר ב-PDF עם שכבת השקיפות שלו, והקו והרקע נראים מתחתיו. הקובץ הלבן הסתיר אותם במלבן לבן.',
  },
  {
    check: 'כל הבקשות שהדף שלח, מתחילת הציור ועד ההורדה האחרונה',
    expected: 'החתימה והשם לא יוצאים מהמכשיר',
    result: 'אף בקשה לא הכילה את התמונה או את השם. חיפשנו אותם כקובץ PNG, כטקסט ב-base64, כטקסט רגיל ובקידודי URL ו-JSON, גם בבקשות דחוסות. נשלחו רק הודעות על פעולות: לשרת של Formy, שנלחץ כפתור, בלי הטקסט שלו; ל-Google Analytics, שהחתימה מוכנה ושהתחילה הורדה; ובמסך הטלפון גם ל-Meta, עם הטקסט של הכפתור שנלחץ, למשל "הורדה כ-PNG שקוף". בלי אישור עוגיות לא יצאה מהדף אף הודעה.',
  },
]

// `sizes` is each capture's box in the "how we checked" grid: a max-w-5xl
// (1024px) column inside the section's px-5/sm:px-6/lg:px-10 padding, the
// desktop capture across it, and from sm the phone and the PDF in its 1fr and
// 2fr columns, 32px apart.
const checkCaptures = [
  {
    key: 'desktop',
    wide: true,
    webp: '/img/tools/signature-maker-desktop-mouse-he.webp',
    jpg: '/img/tools/signature-maker-desktop-mouse-he.jpg',
    width: 1200,
    height: 807,
    sizes: '(min-width: 1104px) 1024px, calc(100vw - 2.5rem)',
    alt: 'מחולל החתימה במסך מחשב, אחרי ציור בעכבר: הכותרת וההסבר, מתג "ציור" ו"הקלדה" במצב ציור, חתימה בקו כהה על משטח משובץ שמסמן רקע שקוף, בחירת צבע ועובי, והכפתורים "הורדה כ-PNG שקוף", "PNG עם רקע לבן" ו"ניקוי".',
    caption: 'במסך מחשב, אחרי ציור בעכבר. צולם מהמוצר ב-14 בנובמבר 2026, בנפרד מהבדיקה.',
  },
  {
    key: 'phone',
    wide: false,
    webp: '/img/tools/signature-maker-phone-touch-he.webp',
    jpg: '/img/tools/signature-maker-phone-touch-he.jpg',
    width: 780,
    height: 1462,
    sizes: '(min-width: 1104px) 331px, (min-width: 640px) calc(33.34vw - 26px), calc(100vw - 2.5rem)',
    alt: 'מחולל החתימה במסך בגודל של טלפון, אחרי ציור במגע: הכותרת וההסבר, מתג "ציור" ו"הקלדה", החתימה על משטח משובץ שמסמן רקע שקוף, בחירת צבע ועובי, והכפתורים "הורדה כ-PNG שקוף", "PNG עם רקע לבן" ו"ניקוי".',
    caption: 'במסך בגודל של טלפון, אחרי ציור במגע. צולם מהמוצר ב-14 בנובמבר 2026, בנפרד מהבדיקה.',
  },
  {
    key: 'pdf',
    wide: false,
    webp: '/img/tools/signature-png-on-pdf-he.webp',
    jpg: '/img/tools/signature-png-on-pdf-he.jpg',
    width: 1200,
    height: 933,
    sizes: '(min-width: 1104px) 662px, (min-width: 640px) calc(66.67vw - 53px), calc(100vw - 2.5rem)',
    alt: 'מסמך PDF לדוגמה, "אישור קבלת ציוד", עם שתי שורות חתימה בתוך מסגרות מוצללות. בעליונה החתימה מהקובץ השקוף, והקו והרקע המוצלל נראים מתחתיה. בתחתונה החתימה מהקובץ עם הרקע הלבן, ומלבן לבן מסתיר את הקו ואת הרקע.',
    caption: 'שני הקבצים על מסמך PDF לדוגמה: למעלה ה-PNG השקוף, למטה ה-PNG עם רקע לבן. מתוך הבדיקה ב-5 בנובמבר 2026.',
  },
]

const collectValue = [
  { icon: 'i-lucide:users', title: 'הלקוח חותם בעצמו', text: 'הלקוח ממלא את פרטי העבודה, מציין גם הסתייגויות אם יש, וחותם מהנייד או מהמחשב.' },
  { icon: 'i-lucide:file-check', title: 'PDF מההגשה', text: 'מורידים PDF של ההגשה. בטפסים חדשים תעודת ההשלמה נכללת בקובץ כברירת מחדל, ואפשר לכבות אותה בהגדרות ה-PDF.' },
  { icon: 'i-lucide:link', title: 'אישור נפרד לכל לקוח', text: 'בעבודה הבאה משתפים את קישור הטופס למילוי חדש, לא את ההגשה או את ה-PDF של הלקוח הקודם.' },
]

const comparisonRows = [
  { label: 'למה זה מתאים', maker: 'חתימה אישית על מסמך שאתם ממלאים', form: 'החתמת אנשים אחרים על טופס או מסמך' },
  { label: 'מי יוצר את החתימה', maker: 'אתם, ידנית', form: 'כל חותם בעצמו, ישירות בטופס' },
  { label: 'התוצר', maker: 'קובץ PNG שקוף להדבקה', form: 'הגשה עם חתימה ואפשרות להפקת PDF' },
  { label: 'תיעוד מי ומתי', maker: 'לא נשמר', form: 'נתוני ההגשה ותיעוד טכני; לא אימות זהות אזרחית' },
  { label: 'שליחה והחתמה מרחוק', maker: 'ידנית, מחוץ לכלי', form: 'שולחים קישור והחותם ממלא מכל מקום' },
]

const relatedGuides = [
  { to: '/blog/digital-stamp-guide#stamp-maker', title: 'מחולל חותמת דיגיטלית', text: 'עצבו חותמת חברה או עוסק מורשה והורידו PNG שקוף להטבעה על מסמך.' },
  { to: '/blog/free-digital-signature', title: 'חתימה דיגיטלית בחינם — כל הדרכים', text: 'סקירה של הדרכים החינמיות לחתום דיגיטלית, ומתי כל אחת מתאימה.' },
  { to: '/blog/how-to-sign-in-word', title: 'איך מוסיפים חתימה ב-Word', text: 'צעד אחר צעד להוספת חתימה גרפית למסמך וורד.' },
  { to: '/blog/how-to-sign-a-pdf', title: 'חתימה על קובץ PDF — כלי חינמי בדפדפן', text: 'בחרו PDF, חתמו עליו והורידו אותו חתום — הכול בדפדפן, בלי שהקובץ נשלח לשרת.' },
]

const faqItems = [
  {
    question: 'האם יצירת החתימה באמת חינם?',
    answer: 'כן. מחולל החתימה של Formy חינמי לחלוטין, בלי הרשמה ובלי כרטיס אשראי. אפשר ליצור ולהוריד כמה חתימות שרוצים.',
  },
  {
    question: 'איך מורידים חתימה עם רקע שקוף?',
    answer: 'אחרי שציירתם או הקלדתם את החתימה, לחצו על "הורדה כ-PNG שקוף". הקובץ נשמר חתוך לגבולות החתימה, בלי רקע, וכך אפשר לשבץ אותו מעל כל מסמך בלי ריבוע לבן.',
  },
  {
    question: 'למה לשמור את החתימה כ-PNG ולא כ-JPG?',
    answer: 'כי JPG לא שומר שקיפות. כששומרים חתימה שקופה כ-JPG, הרקע מתמלא בצבע, בדרך כלל לבן, ועל המסמך יופיע ריבוע סביב החתימה. PNG שומר את הרקע השקוף, ולכן המחולל מוריד PNG.',
  },
  {
    question: 'אפשר לחתום בכתב יד או רק להקליד שם?',
    answer: 'שניהם. במצב "ציור" חותמים בכתב יד באצבע (במובייל), בעט דיגיטלי או בעכבר. במצב "הקלדה" מקלידים את השם ובוחרים סגנון כתב. שם בעברית יוצא בכל הסגנונות באותיות דפוס ולא ככתב יד, אז אם חשוב לכם שהחתימה תיראה כתובה ביד, ציירו אותה.',
  },
  {
    question: 'אפשר להשתמש בחתימה שחתמתי על דף?',
    answer: 'כן, אבל לא דרך המחולל, שיוצר חתימה מציור או מהקלדה. חותמים על דף לבן בעט כהה, מצלמים מלמעלה באור אחיד, חותכים סביב החתימה, מנקים את הרקע בעורך תמונות במכשיר שלכם ושומרים כ-PNG. הפירוט בפסקה "חתימה מדף" בעמוד הזה. לא מעלים את החתימה לאתר להסרת רקע.',
  },
  {
    question: 'איפה אפשר להשתמש בחתימה שיצרתי?',
    answer: 'בכל מקום שמקבל תמונה: ב-Word, ב-PDF, בחתימת מייל, בטפסים ובמכתבים רשמיים. הרקע השקוף נשתל מעל הטקסט בלי להסתיר אותו.',
  },
  {
    question: 'האם החתימה נשלחת לשרת שלכם?',
    answer: 'לא. כל הציור, ההקלדה והייצוא מתבצעים מקומית בדפדפן שלכם. אנחנו לא מעלים ולא שומרים את החתימה. ב-5 בנובמבר 2026 בדקנו את כל הבקשות שהדף שולח, גם אחרי אישור כל העוגיות: אף אחת לא כללה את החתימה או את השם שהוקלד.',
  },
  {
    question: 'מה זה חתימה גרפית?',
    answer: 'חתימה גרפית היא תמונה של חתימת היד שלכם: קו החתימה כקובץ דיגיטלי שאפשר להניח על מסמכים. יוצרים אותה בציור על המסך, בהקלדת השם בסגנון כתב, או בסריקת חתימה מדף והפיכתה לרקע שקוף. התמונה לבדה אינה מאמתת מי חתם או על איזה מסמך.',
  },
  {
    question: 'מה ההבדל בין חתימה גרפית לחתימה דיגיטלית?',
    answer: 'חתימה גרפית היא התמונה של חתימת היד, וזה מה שיוצרים בכלי הזה. "חתימה דיגיטלית" משמשת גם לתיאור חתימה מבוססת הצפנה לאימות מקור הנתונים ושלמותם. המחולל אינו מבצע אימות כזה. ב-Formy אפשר לאסוף חתימה לצד נתוני טופס; זה אינו שירות חתימה מאושרת.',
  },
  {
    question: 'מה זו חתימה גרפית ממוחשבת?',
    answer: 'חתימה גרפית ממוחשבת היא חתימה שנוצרת ונשמרת במחשב או בטלפון, בציור על המסך או בהקלדה, במקום לחתום על דף ולסרוק. בדיוק את זה עושה המחולל כאן: התוצאה היא קובץ PNG עם רקע שקוף שאפשר להשתמש בו שוב ושוב על מסמכים דיגיטליים.',
  },
  {
    question: 'יש דוגמאות או סגנונות חתימה לבחירה?',
    answer: 'כן. במצב "הקלדה" יש שלושה סגנונות כתב: רהוט, קלאסי ונמרץ. בשם בעברית שלושתם נראים כמו אותיות דפוס. בעמוד יש גם דוגמאות לסגנונות חתימה גרפית נפוצים (רהוטה, עם קו תחתון ומשופעת) לקבלת השראה, ואפשר לצייר חתימה חופשית משלכם. אין סגנון אחד נכון; חתימה טובה היא כזו שעקבית וברורה לכם.',
  },
  {
    question: 'האם החתימה שנוצרת כאן קבילה משפטית?',
    answer: 'החוק קובע שחתימה לא תיפסל כראיה רק משום שהיא אלקטרונית (סעיף 3(א) לחוק חתימה אלקטרונית), אבל זה לא אומר שבית משפט ישתכנע מי חתם. תמונת חתימה היא לכל היותר חתימה אלקטרונית רגילה: לא מאובטחת ולא מאושרת. כשחיקוק דורש חתימה, היא מספיקה רק אם התכליות של דרישת החתימה מתקיימות ברמת ודאות מספקת בנסיבות העניין, ויש מסמכים, כמו צוואה, שאי אפשר לחתום עליהם כך. הפירוט והמקורות בפסקה "מה אומר חוק חתימה אלקטרונית על תמונת חתימה" בעמוד הזה. זה לא ייעוץ משפטי.',
  },
]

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
  ogImageWidth: 1200,
  ogImageHeight: 630,
  ogImageAlt: () => `${appName.value} — מחולל חתימה דיגיטלית חינם בעברית`,
  twitterCard: 'summary_large_image',
  twitterTitle: seoTitle,
  twitterDescription: seoDescription,
  twitterImage: ogImage,
  breadcrumbs: [
    { name: 'בית', url: '/' },
    { name: 'כלים ומחשבונים', url: '/tools' },
    { name: 'מחולל חתימה', url: '/tools/signature-maker' },
  ],
})

useHead({
  script: [
    {
      type: 'application/ld+json',
      key: 'signature-maker-webpage-jsonld',
      innerHTML: computed(() => JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'WebPage',
        '@id': `${canonicalUrl.value}#webpage`,
        url: canonicalUrl.value,
        name: seoTitle.value,
        description: seoDescription,
        headline: 'מחולל חתימה גרפית — יצירת חתימה דיגיטלית חינם בציור או בהקלדה',
        inLanguage: 'he-IL',
        datePublished: '2026-06-17',
        dateModified: lastUpdatedIso,
        author: authorJsonLd.value,
        citation: lawSources.map(source => source.url),
        isPartOf: seoOrigin.value ? { '@id': `${seoOrigin.value}/#website` } : undefined,
        publisher: seoOrigin.value ? { '@id': `${seoOrigin.value}/#organization` } : undefined,
        // The desktop capture from "how we checked": the first image the page
        // shows of the maker itself.
        primaryImageOfPage: {
          '@type': 'ImageObject',
          url: absoluteAsset(checkCaptures[0].jpg),
          width: checkCaptures[0].width,
          height: checkCaptures[0].height,
          caption: checkCaptures[0].caption,
        },
        about: [
          { '@type': 'Thing', name: 'חתימה גרפית' },
          { '@type': 'Thing', name: 'מחולל חתימה דיגיטלית' },
          { '@type': 'Thing', name: 'יצירת חתימה גרפית' },
          { '@type': 'Thing', name: 'חתימה גרפית ממוחשבת' },
          { '@type': 'Thing', name: 'דוגמאות חתימה' },
          { '@type': 'Thing', name: 'חתימה אלקטרונית' },
        ],
        mainEntity: { '@id': `${canonicalUrl.value}#app` },
      })),
    },
    {
      type: 'application/ld+json',
      key: 'signature-maker-app-jsonld',
      innerHTML: computed(() => JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'WebApplication',
        '@id': `${canonicalUrl.value}#app`,
        name: 'מחולל חתימה דיגיטלית של Formy',
        applicationCategory: 'BusinessApplication',
        applicationSubCategory: 'Signature Maker',
        operatingSystem: 'Web',
        browserRequirements: 'Requires JavaScript. Runs in any modern browser.',
        inLanguage: 'he-IL',
        url: canonicalUrl.value,
        description: seoDescription,
        featureList: [
          'ציור חתימה בכתב יד באצבע, בעט או בעכבר',
          'הקלדת שם והפיכתו לחתימה בסגנון כתב',
          'בחירת סגנון חתימה גרפית מתוך דוגמאות',
          'בחירת צבע ועובי קו',
          'הורדת PNG עם רקע שקוף',
          'הורדת PNG עם רקע לבן',
          'עיבוד מקומי בדפדפן ללא העלאה לשרת',
        ],
        offers: {
          '@type': 'Offer',
          price: '0',
          priceCurrency: 'ILS',
          availability: 'https://schema.org/InStock',
          url: canonicalUrl.value,
        },
        provider: seoOrigin.value ? { '@id': `${seoOrigin.value}/#organization` } : undefined,
      })),
    },
    {
      type: 'application/ld+json',
      key: 'signature-maker-howto-jsonld',
      innerHTML: computed(() => JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'HowTo',
        '@id': `${canonicalUrl.value}#howto`,
        name: 'איך יוצרים חתימה דיגיטלית חינם',
        description: 'יצירת חתימה דיגיטלית במחולל החינמי של Formy והורדתה כקובץ PNG עם רקע שקוף.',
        inLanguage: 'he-IL',
        totalTime: 'PT1M',
        tool: [{ '@type': 'HowToTool', name: 'מחולל החתימה של Formy' }],
        step: howToSteps.map((step, index) => ({
          '@type': 'HowToStep',
          position: index + 1,
          name: step.title,
          text: step.text,
          url: `${canonicalUrl.value}#how`,
        })),
      })),
    },
    {
      type: 'application/ld+json',
      key: 'signature-maker-faq-jsonld',
      innerHTML: computed(() => JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'FAQPage',
        '@id': `${canonicalUrl.value}#faq`,
        inLanguage: 'he-IL',
        isPartOf: seoOrigin.value ? { '@id': `${seoOrigin.value}/#website` } : undefined,
        mainEntity: faqItems.map((item) => ({
          '@type': 'Question',
          name: item.question,
          acceptedAnswer: { '@type': 'Answer', text: item.answer },
        })),
      })),
    },
  ],
})
</script>
