<template>
  <div dir="rtl" class="min-h-full bg-surface text-ink-800">
    <!-- Hero -->
    <section
      class="relative overflow-hidden border-b border-ink-100 bg-gradient-to-b from-white to-surface-sunken/70 px-5 py-14 sm:px-6 sm:py-20 lg:px-10"
      aria-labelledby="sfs-hero-heading"
    >
      <div class="mx-auto grid max-w-7xl items-center gap-10 lg:grid-cols-12 lg:gap-14">
        <div class="lg:col-span-7">
          <nav aria-label="פירורי לחם" class="mb-6 text-sm text-ink-500">
            <ol class="flex flex-wrap items-center gap-2">
              <li><NuxtLink to="/" class="hover:text-brand-700">בית</NuxtLink></li>
              <li aria-hidden="true">/</li>
              <li><NuxtLink :to="{ name: 'features' }" class="hover:text-brand-700">יכולות</NuxtLink></li>
              <li aria-hidden="true">/</li>
              <li aria-current="page" class="font-semibold text-ink-700">שליחת מסמך לחתימה מרחוק</li>
            </ol>
          </nav>
          <p class="text-sm font-semibold text-brand-700">
            יכולות Formy · שליחה לחתימה, סבב חתימות ושליחה מרוכזת
          </p>
          <h1
            id="sfs-hero-heading"
            class="mt-4 text-3xl font-bold text-ink-950 sm:text-5xl lg:text-6xl lg:leading-tight"
          >
            {{ pageHeading }}
          </h1>
          <p class="mt-6 max-w-2xl text-lg leading-8 text-ink-700 sm:text-xl sm:leading-9">
            ב-Formy שולחים מסמך לחתימה בשלוש דרכים: משתפים <span class="font-semibold">קישור לטופס</span> שהלקוח ממלא וחותם בעצמו; מגדירים <span class="font-semibold">סבב חתימות</span> שמעביר את המסמך, אחרי שמולא, לחותמים, למאשרים ולמקבלי עותק לפי הסדר שקבעתם, וכל אחד מקבל קישור אישי במייל; או שולחים לרשימה שלמה ב<span class="font-semibold">שליחה מרוכזת</span>, מ-Lite.
          </p>
          <p class="mt-4 max-w-2xl text-base leading-7 text-ink-600">
            מי שהסבב ממתין לו מקבל תזכורת אוטומטית כל 72 שעות, עד 3 פעמים, ומסמך אחד נספר פעם אחת במכסה, גם כשחותמים עליו כמה אנשים. הדוגמה בעמוד מתחילה מתבנית אישור ביצוע עבודה: הלקוח ממלא, מציין הערות וחותם, וכל אישור נשמר כהגשה נפרדת עם PDF.
          </p>
          <div class="mt-8 flex flex-wrap items-center gap-3">
            <NuxtLink
              :to="primaryCta.to"
              data-testid="send-signature-start"
              class="inline-flex min-h-12 items-center justify-center gap-2 rounded-lg bg-brand-gradient-strong px-6 py-3 text-base font-bold text-white shadow-glow-brand t-fast hover:brightness-105"
            >
              {{ primaryCta.label }}
              <UIcon name="i-lucide-arrow-left" class="h-4 w-4" aria-hidden="true" />
            </NuxtLink>
            <NuxtLink
              :to="templatePreview"
              class="inline-flex min-h-12 items-center justify-center rounded-lg border border-ink-200 bg-white px-6 py-3 text-base font-semibold text-ink-800 t-fast hover:border-brand-300 hover:bg-brand-50/70 hover:no-underline"
            >
              צפייה בתבנית לפני שמתחילים
            </NuxtLink>
          </div>
          <p class="mt-4 text-sm leading-6 text-ink-600">
            אפשר להתחיל ב-Free: ‏5 מסמכים חתומים בחודש קלנדרי. טפסים ותגובות רגילות ללא חתימה &mdash; ללא הגבלה.
          </p>
          <p class="mt-6 flex flex-wrap items-center gap-x-3 gap-y-2 text-sm leading-7 text-ink-600" data-testid="sfs-byline">
            <span class="inline-flex items-center gap-2">
              <picture class="flex shrink-0">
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
              <span>
                מאת
                <NuxtLink :to="author.path" rel="author" class="font-semibold text-brand-700 underline underline-offset-4">{{ author.name }}</NuxtLink>, {{ author.role }}
              </span>
            </span>
            <span aria-hidden="true">·</span>
            <span>עודכן לאחרונה: <time :datetime="lastUpdatedIso">{{ contentUpdatedLabel }}</time></span>
          </p>
          <OwnerReviewNote class="mt-2 text-sm leading-6 text-ink-600" />
          <ul class="mt-6 flex flex-wrap gap-2" aria-label="מה כלול בתהליך">
            <li
              v-for="proof in heroProof"
              :key="proof"
              class="rounded-full border border-ink-100 bg-white px-3 py-1.5 text-xs font-medium text-ink-600"
            >
              {{ proof }}
            </li>
          </ul>
        </div>
        <div class="lg:col-span-5">
          <figure>
            <picture>
              <CaptureSources
                :jpg="heroShot.jpg"
                :webp="heroShot.webp"
                sizes="(min-width: 1360px) 501px, (min-width: 1024px) calc(41.67vw - 66px), calc(100vw - 2.5rem)"
              />
              <img
                :src="publicAssetUrl(heroShot.jpg)"
                :alt="heroShot.alt"
                width="1200"
                height="631"
                class="h-auto w-full rounded-lg border border-ink-100 bg-white shadow-pop"
                loading="eager"
                decoding="async"
                fetchpriority="high"
              >
            </picture>
            <figcaption class="mt-3 text-sm leading-6 text-ink-600">{{ heroShot.caption }}</figcaption>
          </figure>
        </div>
      </div>
    </section>

    <!-- In-page nav -->
    <nav
      aria-label="ניווט פנים-עמוד"
      class="sticky top-[var(--site-navbar-height)] z-10 border-b border-ink-100 bg-white/85 backdrop-blur px-5 py-3 sm:px-6 lg:px-10"
    >
      <ol class="mx-auto flex max-w-7xl flex-wrap items-center gap-x-5 gap-y-2 text-sm font-medium text-ink-600">
        <li v-for="item in sectionNav" :key="item.id">
          <a :href="`#${item.id}`" class="hover:text-brand-700">{{ item.label }}</a>
        </li>
      </ol>
    </nav>

    <!-- Overview / value -->
    <section id="overview" class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10" aria-labelledby="sfs-overview-heading">
      <div class="mx-auto max-w-7xl">
        <div class="max-w-3xl">
          <p class="text-sm font-semibold text-brand-700">למה Formy</p>
          <h2 id="sfs-overview-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
            טופס אחד לעבודה חוזרת, אישור נפרד לכל לקוח
          </h2>
          <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
            כשאישור ביצוע, מסירה או הסכמה הם חלק מהעבודה השוטפת, לא צריך לבנות מחדש את אותו טופס בכל פעם. הלקוח ממלא וחותם, ואתם מנהלים את ההגשות במקום אחד. זהו איסוף אישור מהלקוח עצמו &mdash; חתימה של בעל העסק על מסמך אינה מחליפה אותו. אם מספיק לכם אישור ללא חתימה, אפשר לאסוף תגובות רגילות בלי מכסת חתימות.
          </p>
        </div>
        <ul class="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          <li
            v-for="value in valueProps"
            :key="value.title"
            class="rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
          >
            <div :class="['inline-flex h-10 w-10 items-center justify-center rounded-md', value.accentClass]" aria-hidden="true">
              <UIcon :name="value.icon" class="h-5 w-5" />
            </div>
            <h3 class="mt-4 text-lg font-bold text-ink-950">{{ value.title }}</h3>
            <p class="mt-2 text-sm leading-6 text-ink-600">{{ value.description }}</p>
          </li>
        </ul>
      </div>
    </section>

    <HowToVideoEmbed slug="send-form-for-signature-whatsapp" heading="צפו: שליחת טופס לחתימה בוואטסאפ" />

    <!-- How it works -->
    <section id="how" class="border-y border-ink-100 bg-surface-muted px-5 py-16 sm:px-6 sm:py-20 lg:px-10" aria-labelledby="sfs-how-heading">
      <div class="mx-auto max-w-7xl">
        <div class="max-w-3xl">
          <p class="text-sm font-semibold text-brand-700">איך שולחים</p>
          <h2 id="sfs-how-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
            מאישור העבודה הראשון לאישור הבא &mdash; ב-4 שלבים
          </h2>
          <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
            הדוגמה מתחילה מתבנית קיימת עם חתימת לקוח נדרשת. היא אינה חתימה על PDF שהעליתם (לזה יש מצב &quot;טופס על גבי PDF מקורי&quot;), ואינה מסמך נעול שבו בעל העסק קבע מראש את כל פרטי העסקה: הלקוח ממלא את פרטי העבודה בטופס.
          </p>
        </div>
        <ol class="mt-10 grid gap-5 md:grid-cols-2 lg:grid-cols-4">
          <li
            v-for="(step, index) in workflowSteps"
            :key="step.title"
            class="relative rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
          >
            <span class="inline-flex h-9 w-9 items-center justify-center rounded-full bg-brand-600 text-sm font-bold text-white" aria-hidden="true">
              {{ index + 1 }}
            </span>
            <h3 class="mt-4 text-lg font-bold text-ink-950">{{ step.title }}</h3>
            <p class="mt-2 text-sm leading-6 text-ink-600">{{ step.description }}</p>
          </li>
        </ol>
        <div class="mt-8 grid gap-6 rounded-lg border border-brand-200 bg-white p-6 sm:p-8 lg:grid-cols-2">
          <div>
            <h3 class="text-lg font-bold text-ink-950">מה כבר מוכן בתבנית</h3>
            <p class="mt-3 text-sm leading-7 text-ink-700">
              שם העסק והלקוח, תאריך ותיאור העבודה, שביעות רצון, מקום להערות וחתימת הלקוח לאישור ביצוע העבודה. אפשר לציין גם שנדרשת השלמה או שיש הסתייגויות &mdash; לא כל תגובה היא אישור ללא תנאי.
            </p>
            <NuxtLink :to="templatePreview" class="mt-4 inline-flex min-h-11 items-center font-semibold text-brand-700 underline underline-offset-4">
              לצפייה בשדות של תבנית אישור ביצוע עבודה
            </NuxtLink>
          </div>
          <div>
            <h3 class="text-lg font-bold text-ink-950">בודקים שני אישורים, לא רק תצוגה מקדימה</h3>
            <p class="mt-3 text-sm leading-7 text-ink-700">
              שולחים את קישור הטופס ללקוח הראשון ומוודאים שהגיש חתימה ושאפשר להוריד את ה-PDF של ההגשה. אחר כך פותחים את הקישור בחלון פרטי חדש, ללא פרטים או חתימה קודמים, ובודקים מילוי נפרד ללקוח שני. שני אישורים חתומים הם שתי יחידות במכסה &mdash; לא שתי חתימות על אותו מסמך.
            </p>
            <p class="mt-3 text-sm leading-7 text-ink-600">
              בטפסים חדשים אישור ההשלמה, עם התיעוד הטכני, נכלל ב-PDF כברירת מחדל, ואפשר לכבות אותו בהגדרות ה-PDF; זה מסמך ש-Formy מפיקה, ואינו תעודה דיגיטלית של גורם מאשר. שמירת ראיות בהגשה אינה אומרת שהן כולן נכללות בקובץ.
            </p>
          </div>
        </div>
        <div class="mt-8 grid gap-8 rounded-lg border border-ink-100 bg-white p-6 sm:p-8 lg:grid-cols-12 lg:items-start" data-testid="sfs-original-pdf">
          <div class="lg:col-span-7">
            <h3 class="text-lg font-bold text-ink-950">שולחים לחתימה PDF שכבר יש לכם</h3>
            <p class="mt-3 text-sm leading-7 text-ink-700">
              בעורך, ב&quot;הגדרות&quot;, בלשונית &quot;שליחה ותגובות&quot;, נמצא &quot;טופס על גבי PDF מקורי&quot;. שומרים קודם את הטופס עם השדות שצריך, למשל שם, תאריך וחתימה, מאשרים שהקובץ יהיה גלוי לכל מי שמורשה לפתוח את הטופס, מעלים אותו וממקמים כל שדה במקום שלו בעמוד. הקובץ צריך להיות PDF לא חתום, עד 10 MiB ועד 30 עמודים; קובץ מוצפן, קובץ שכבר נחתם דיגיטלית או PDF עם שדות טופס אינטראקטיביים נדחים.
            </p>
            <p class="mt-3 text-sm leading-7 text-ink-700">
              את הקישור שולחים כמו כל טופס, או מגדירים עליו סבב חתימות כמו בהמשך העמוד. החותם רואה את העמודים המקוריים, ממלא את השדות וחותם עליהם. החתימות על המסמך הן חתימות אלקטרוניות רגילות, כמו בכל טופס ב-Formy.
            </p>
            <NuxtLink to="/blog/how-to-sign-a-pdf" class="mt-4 inline-flex min-h-11 items-center font-semibold text-brand-700 underline underline-offset-4">
              מה החותם רואה בטלפון, ודרכים אחרות לחתום על PDF
            </NuxtLink>
          </div>
          <figure class="lg:col-span-5">
            <picture>
              <CaptureSources
                :jpg="pdfShot.jpg"
                :webp="pdfShot.webp"
                sizes="(min-width: 474px) 384px, calc(100vw - 90px)"
              />
              <img
                :src="publicAssetUrl(pdfShot.jpg)"
                :alt="pdfShot.alt"
                :width="pdfShot.width"
                :height="pdfShot.height"
                class="mx-auto h-auto w-full max-w-sm rounded-lg border border-ink-200 bg-white shadow-sm"
                loading="lazy"
                decoding="async"
              >
            </picture>
            <figcaption class="mt-3 text-sm leading-6 text-ink-600">{{ pdfShot.caption }}</figcaption>
          </figure>
        </div>
      </div>
    </section>

    <!-- Signing rounds: who signs, who approves, in which order -->
    <section id="rounds" class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10" aria-labelledby="sfs-rounds-heading">
      <div class="mx-auto max-w-7xl">
        <div class="max-w-3xl">
          <p class="text-sm font-semibold text-brand-700">סבב חתימות</p>
          <h2 id="sfs-rounds-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
            סבב חתימות: מי חותם, מי מאשר ובאיזה סדר
          </h2>
          <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
            סבב חתימות מתחיל כשמישהו שולח את הטופס: את המסמך שמילא הוא מעביר לגורמים שהגדרתם, אחד אחרי השני, וכל אחד מקבל קישור אישי במייל. כל שלב יכול לחתום, לאשר, לאשר שקרא או רק לקבל עותק. דחייה עוצרת את הסבב לכולם, והחזרה לתיקון מחזירה אותו אליכם. מי שממלא את הטופס יכול להיות הלקוח, או אתם, כשאתם מכינים את המסמך ושולחים אותו לחתימה.
          </p>
        </div>
        <div class="mt-10 grid gap-10 lg:grid-cols-12 lg:items-start">
          <div class="lg:col-span-5">
            <h3 class="text-lg font-bold text-ink-950">איך מגדירים סבב חתימות</h3>
            <ol class="mt-4 space-y-3">
              <li v-for="(step, index) in roundSetupSteps" :key="step" class="flex gap-3 text-sm leading-6 text-ink-700">
                <span class="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand-50 text-xs font-bold text-brand-700 ring-1 ring-brand-100" aria-hidden="true">{{ index + 1 }}</span>
                <span>{{ step }}</span>
              </li>
            </ol>
            <p class="mt-4 text-sm leading-6 text-ink-600">
              אפשר גם לתאר את הסבב במשפט לעוזר ה-AI שבעורך, למשל שאחרי שהלקוח חותם גם אתם חותמים. העוזר מכין את הסבב בכרטיס, ושום דבר לא נשמר עד שמאשרים:
              <NuxtLink to="/features/ai-form-assistant" class="font-semibold text-brand-700 underline underline-offset-4 hover:text-brand-800">סבב חתימות מעוזר ה-AI</NuxtLink>.
            </p>
            <HelpArticleCallout to="/help/signing-round-signer-order" class="text-sm leading-6" />
          </div>
          <div class="lg:col-span-7 overflow-x-auto rounded-lg border border-ink-100 bg-white" tabindex="0" role="region" aria-labelledby="sfs-controls-caption">
            <table class="w-full min-w-[34rem] divide-y divide-ink-100 text-start text-sm [&_th]:text-start">
              <caption id="sfs-controls-caption" class="px-4 pt-4 text-start text-base font-bold text-ink-950">ההגדרות של כל שלב בסבב</caption>
              <thead class="bg-ink-50/70">
                <tr>
                  <th scope="col" class="px-4 py-3 font-bold text-ink-950">הגדרה</th>
                  <th scope="col" class="px-4 py-3 font-bold text-ink-950">מה היא עושה</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-ink-100">
                <tr v-for="control in roundControls" :key="control.label">
                  <th scope="row" class="px-4 py-3 font-semibold text-ink-950">{{ control.label }}</th>
                  <td class="px-4 py-3 leading-6 text-ink-700">{{ control.description }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
        <div class="mt-10 grid gap-6 lg:grid-cols-3">
          <article
            v-for="block in roundsBlocks"
            :key="block.title"
            class="rounded-lg border border-ink-100 bg-white p-6 shadow-sm sm:p-8"
          >
            <UIcon :name="block.icon" class="h-6 w-6 text-brand-600" aria-hidden="true" />
            <h3 class="mt-4 text-xl font-bold text-ink-950">{{ block.title }}</h3>
            <p class="mt-3 text-sm leading-7 text-ink-600">{{ block.body }}</p>
            <ul class="mt-4 space-y-2">
              <li v-for="point in block.points" :key="point" class="flex gap-2 text-sm leading-6 text-ink-700">
                <span class="flex h-6 w-4 shrink-0 items-center justify-center" aria-hidden="true">
                  <span class="h-1.5 w-1.5 rounded-full bg-brand-500 forced-colors:bg-[CanvasText]" />
                </span>
                <span>{{ point }}</span>
              </li>
            </ul>
          </article>
        </div>
        <div class="mt-8 rounded-lg border border-brand-200 bg-brand-50/50 p-6 sm:p-8">
          <h3 class="text-lg font-bold text-ink-950">מה נספר במכסה</h3>
          <p class="mt-3 text-sm leading-7 text-ink-700">
            המסמך עצמו, פעם אחת, ללא תלות במספר החותמים. גם מסמך שממתין לחתימה בסבב יכול לשריין יחידה; זו אינה הוכחה שהלקוח כבר חתם. אם הסבב נסגר בלי שאיש חתם, היחידה יכולה להשתחרר, אך חתימה שכבר ניתנה אינה נמחקת מהספירה. תהליך שכולו אישורים ועותקים, בלי חתימה של ממלא הטופס או של משתתף נוסף, אינו צורך יחידת חתימה. הסבר נוסף נמצא בעמוד
            <NuxtLink to="/features/approval-workflow" class="font-semibold text-brand-700 underline underline-offset-4 hover:text-brand-800">
              תהליך אישור מסמכים
            </NuxtLink>.
          </p>
        </div>
      </div>
    </section>

    <!-- Reminders, link expiry and tracking -->
    <section id="reminders" class="border-y border-ink-100 bg-surface-muted px-5 py-16 sm:px-6 sm:py-20 lg:px-10" aria-labelledby="sfs-reminders-heading">
      <div class="mx-auto grid max-w-7xl gap-10 lg:grid-cols-12 lg:items-start">
        <div class="lg:col-span-6">
          <p class="text-sm font-semibold text-brand-700">תזכורות ומעקב</p>
          <h2 id="sfs-reminders-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
            מי עוד לא חתם? תזכורות, תוקף הקישור והחזרה לתיקון
          </h2>
          <ul class="mt-6 space-y-3">
            <li v-for="fact in reminderFacts" :key="fact" class="flex items-start gap-2 text-sm leading-6 text-ink-700">
              <!-- These facts state limits and schedules, not features, so a neutral dot rather than a check. -->
              <span class="flex h-6 w-4 shrink-0 items-center justify-center" aria-hidden="true">
                <span class="h-1.5 w-1.5 rounded-full bg-brand-500 forced-colors:bg-[CanvasText]" />
              </span>
              <span>{{ fact }}</span>
            </li>
          </ul>
          <p class="mt-6 text-sm leading-6 text-ink-600">
            את מצב הסבב רואים בתגובה עצמה, בקטע &quot;סבב החתימות&quot;. המצבים האפשריים: {{ roundStatuses.join(', ') }}.
          </p>
          <SigningReportMention
            class="mt-6"
            :prefer="['finding-time-to-sign', 'finding-typed']"
          />
        </div>
        <figure class="lg:col-span-6">
          <picture>
            <CaptureSources
              :jpg="timelineShot.jpg"
              :webp="timelineShot.webp"
              sizes="(min-width: 1360px) 620px, (min-width: 1024px) calc(50vw - 60px), calc(100vw - 2.5rem)"
            />
            <img
              :src="publicAssetUrl(timelineShot.jpg)"
              :alt="timelineShot.alt"
              :width="timelineShot.width"
              :height="timelineShot.height"
              class="h-auto w-full rounded-lg border border-ink-200 bg-white shadow-sm"
              loading="lazy"
              decoding="async"
            >
          </picture>
          <figcaption class="mt-3 text-sm leading-6 text-ink-600">{{ timelineShot.caption }}</figcaption>
        </figure>
      </div>
    </section>

    <!-- Signer assurance: one-time code, consent and evidence -->
    <section id="assurance" class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10" aria-labelledby="sfs-assurance-heading">
      <div class="mx-auto grid max-w-7xl gap-10 lg:grid-cols-12 lg:items-start">
        <div class="lg:col-span-7">
          <p class="text-sm font-semibold text-brand-700">קוד חד-פעמי, הסכמה ותיעוד</p>
          <h2 id="sfs-assurance-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
            מה החותם רואה, ומה נשמר כשהוא חותם
          </h2>
          <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
            כל חותם מאשר בעצמו נוסח הסכמה לחתימה אלקטרונית לפני שהחתימה נשמרת, ויכול לצייר חתימה באצבע או להקליד את שמו המלא. אפשר גם לדרוש קוד חד-פעמי לפני החתימה: הקוד מאמת גישה לכתובת האימייל או לטלפון שאליו נשלח, לא את הזהות האזרחית של האדם. ההסכמה והפעולות נשמרים כתיעוד טכני; הם אינם מבטיחים תוצאה משפטית.
          </p>
          <ul class="mt-8 grid gap-5 sm:grid-cols-2">
            <li
              v-for="point in signerAssurance"
              :key="point.title"
              class="rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
            >
              <div class="inline-flex h-10 w-10 items-center justify-center rounded-md bg-brand-50 text-brand-700 ring-1 ring-brand-100" aria-hidden="true">
                <UIcon :name="point.icon" class="h-5 w-5" />
              </div>
              <h3 class="mt-4 text-base font-bold text-ink-950">{{ point.title }}</h3>
              <p class="mt-2 text-sm leading-6 text-ink-600">{{ point.description }}</p>
            </li>
          </ul>
        </div>
        <figure class="mx-auto w-full max-w-sm lg:col-span-5">
          <picture>
            <CaptureSources
              :jpg="signerShot.jpg"
              :webp="signerShot.webp"
              sizes="(min-width: 424px) 384px, calc(100vw - 2.5rem)"
            />
            <img
              :src="publicAssetUrl(signerShot.jpg)"
              :alt="signerShot.alt"
              :width="signerShot.width"
              :height="signerShot.height"
              class="h-auto w-full rounded-2xl border border-ink-200 shadow-sm"
              loading="lazy"
              decoding="async"
            >
          </picture>
          <figcaption class="mt-3 text-sm leading-6 text-ink-600">{{ signerShot.caption }}</figcaption>
        </figure>
      </div>
    </section>

    <!-- Bulk send -->
    <section id="bulk" class="border-y border-ink-100 bg-surface-muted px-5 py-16 sm:px-6 sm:py-20 lg:px-10" aria-labelledby="sfs-bulk-heading">
      <div class="mx-auto max-w-7xl">
        <div class="max-w-3xl">
          <p class="text-sm font-semibold text-brand-700">שליחה מרוכזת</p>
          <h2 id="sfs-bulk-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
            אותו מסמך לעשרות נמענים, וכל אחד עם הפרטים שלו
          </h2>
          <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
            ב&quot;שליחה מרוכזת&quot; בוחרים טופס, בוחרים נמענים ושולחים בפעולה אחת. בלי קיבוץ, כל נמען מקבל מסמך, קישור ותיעוד משלו, והמסמכים החתומים חוזרים נפרדים. כשכמה אנשים חותמים על אותו מסמך, כמו בעלי דירה, שני הורים או שותפים בעסק, מקבצים את השורות שלהם לפי עמודה כמו &quot;דירה&quot; או &quot;תיק&quot;: הן הופכות למסמך אחד, וכל אחד חותם בקישור משלו, לפי סדר השורות. מסמך נספר פעם אחת במכסה, גם כשחותמים עליו כמה אנשים. זמין במסלולים בתשלום מ-Lite, לא בתקופת הניסיון.
          </p>
          <HelpArticleCallout to="/help/bulk-send-several-signers-per-document" lead="איך מגדירים טופס לכמה חותמים, מקבצים את השורות ובודקים לפני השליחה מה יישלח ומה לא, שלב אחר שלב במרכז העזרה:" class="text-sm leading-6" />
          <p class="mt-4 text-sm leading-6 text-ink-600">
            מערכת אחרת יוצרת את המסמכים? בטופס עם סבב חתימות יש גם &quot;שליחת מסמך ממולא לחתימה&quot; ב-API: קריאה אחת, עם טוקן API, שולחת מסמך ממולא לנמען אחד, והוא רק קורא, מאשר וחותם. הבקשה, התשובה והשגיאות מפורטות ב<NuxtLink to="/developers/signing-requests" class="font-semibold text-brand-700 underline underline-offset-4">תיעוד בקשות החתימה ב-API</NuxtLink> (באנגלית).
          </p>
          <p class="mt-4 text-sm leading-6 text-ink-600">
            עמודה בקובץ בשם של שדה ממלאת אותו בטופס של כל נמען. איך זה עובד בשליחה למילוי ובשליחה לחתימה, איך נועלים ערך, ומה לא כדאי לשים בקישור:
            <NuxtLink to="/features/prefilled-links" class="font-semibold text-brand-700 underline underline-offset-4">ערכים אישיים לכל נמען וקישורים ממולאים מראש</NuxtLink>.
          </p>
          <p class="mt-4 text-sm leading-6 text-ink-600">
            איך זה נראה בתהליך שלם, עם טופס פרטים, הסכם עבודה שהעובד חותם לפני המעסיק ומסמכים בתיקייה של כל עובד:
            <NuxtLink to="/guides/employee-onboarding" class="font-semibold text-brand-700 underline underline-offset-4">מדריך קליטת עובד חדש מרחוק</NuxtLink>.
          </p>
          <p class="mt-4 text-sm leading-6 text-ink-600">
            טופס 101 לא שולחים כך: Formy אינה ברשימת המערכות שרשות המסים אישרה לטופס 101 אלקטרוני לשנת 2026. איך מקבלים אותו מעובדים, ואילו מסמכים כן שולחים לכולם בבת אחת:
            <NuxtLink to="/templates/form-101#form-101-employer-routes" class="font-semibold text-brand-700 underline underline-offset-4">טופס 101 למעסיקים</NuxtLink>.
          </p>
        </div>
        <ol class="mt-10 grid gap-5 md:grid-cols-2 lg:grid-cols-4">
          <li
            v-for="(step, index) in bulkSteps"
            :key="step.title"
            class="rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
          >
            <span class="inline-flex h-9 w-9 items-center justify-center rounded-full bg-brand-600 text-sm font-bold text-white" aria-hidden="true">{{ index + 1 }}</span>
            <h3 class="mt-4 text-lg font-bold text-ink-950">{{ step.title }}</h3>
            <p class="mt-2 text-sm leading-6 text-ink-600">{{ step.description }}</p>
          </li>
        </ol>
        <figure class="mt-10 max-w-4xl">
          <picture>
            <CaptureSources
              :jpg="bulkShot.jpg"
              :webp="bulkShot.webp"
              sizes="(min-width: 944px) 896px, calc(100vw - 2.5rem)"
            />
            <img
              :src="publicAssetUrl(bulkShot.jpg)"
              :alt="bulkShot.alt"
              :width="bulkShot.width"
              :height="bulkShot.height"
              class="h-auto w-full rounded-lg border border-ink-200 bg-white shadow-sm"
              loading="lazy"
              decoding="async"
            >
          </picture>
          <figcaption class="mt-3 text-sm leading-6 text-ink-600">{{ bulkShot.caption }}</figcaption>
        </figure>
      </div>
    </section>

    <!-- Delivery channels -->
    <section id="delivery" class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10" aria-labelledby="sfs-delivery-heading">
      <div class="mx-auto max-w-7xl">
        <div class="max-w-3xl">
          <p class="text-sm font-semibold text-brand-700">ערוצי שליחה</p>
          <h2 id="sfs-delivery-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
            איך הבקשה מגיעה לחותם: מייל, SMS או קישור שאתם משתפים
          </h2>
          <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
            בקשת חתימה בסבב תמיד נשלחת במייל, כדי שיישאר עותק שאפשר למצוא. אפשר להוסיף SMS מ-Lite ומעלה, ואפשר גם להעתיק את קישור הטופס ולשלוח אותו בעצמכם בכל ערוץ.
          </p>
        </div>
        <ul class="mt-8 grid gap-3 md:grid-cols-2">
          <li
            v-for="channel in deliveryChannels"
            :key="channel.label"
            class="flex items-start gap-3 rounded-lg border border-ink-100 bg-white p-4 shadow-sm"
          >
            <span class="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-emerald-50 text-emerald-700 ring-1 ring-emerald-100" aria-hidden="true">
              <UIcon :name="channel.icon" class="h-5 w-5" />
            </span>
            <span>
              <span class="block text-sm font-bold text-ink-950">{{ channel.label }}</span>
              <span class="mt-1 block text-sm leading-6 text-ink-600">{{ channel.description }}</span>
            </span>
          </li>
        </ul>
      </div>
    </section>

    <!-- Legal & audit trail -->
    <section id="legal" class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10" aria-labelledby="sfs-legal-heading">
      <div class="mx-auto max-w-7xl">
        <div class="max-w-3xl">
          <p class="text-sm font-semibold text-brand-700">תיעוד והגבולות שלו</p>
          <h2 id="sfs-legal-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
            חתימה מרחוק שמתועדת &mdash; ולא רק חתימה שנראית טוב
          </h2>
          <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
            תמונת חתימה לבדה אינה תהליך החתמה. ב-Formy אפשר לשמור חתימה לצד נתוני ההגשה והסכמה לחתום. התאמת התהליך למסמך מסוים ותוקפו המשפטי תלויים בנסיבות ובדרישות החלות עליו; במידת הצורך פונים לייעוץ מקצועי.
          </p>
        </div>
        <ul class="mt-10 grid gap-5 sm:grid-cols-2">
          <li
            v-for="point in legalPoints"
            :key="point.title"
            class="rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
          >
            <h3 class="text-lg font-bold text-ink-950">{{ point.title }}</h3>
            <p class="mt-2 text-sm leading-6 text-ink-600">{{ point.description }}</p>
          </li>
        </ul>
      </div>
    </section>

    <!-- Use cases (link to templates) -->
    <section id="use-cases" class="border-y border-ink-100 bg-surface-muted px-5 py-16 sm:px-6 sm:py-20 lg:px-10" aria-labelledby="sfs-usecases-heading">
      <div class="mx-auto max-w-7xl">
        <div class="max-w-3xl">
          <p class="text-sm font-semibold text-brand-700">שימושים נפוצים</p>
          <h2 id="sfs-usecases-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
            מה שולחים לחתימה מרחוק
          </h2>
          <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
            התבניות הן נקודות פתיחה לבדיקה ולהתאמה, לא הבטחה שכל מסמך מוכן לשליחה כפי שהוא. בדקו מי ממלא, מי חותם והאם נדרשת חתימה בכלל. בתבנית הצעת המחיר העסק ממלא את ההצעה, והלקוח חותם או מאשר רק בשלב לקוח שמוסיפים לסבב החתימות:
            <NuxtLink to="/features/quote-acceptance" class="font-semibold text-brand-700 underline underline-offset-4">אישור הצעת מחיר בחתימה דיגיטלית</NuxtLink>.
          </p>
        </div>
        <ul class="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          <li
            v-for="useCase in useCases"
            :key="useCase.label"
            class="rounded-lg border border-ink-100 bg-white p-6 shadow-sm transition hover:-translate-y-0.5 hover:border-brand-200 hover:shadow-md"
          >
            <NuxtLink :to="useCase.to" class="block hover:no-underline">
              <h3 class="text-lg font-bold text-brand-700">{{ useCase.label }}</h3>
              <p class="mt-2 text-sm leading-6 text-ink-600">{{ useCase.description }}</p>
              <span class="mt-4 inline-flex items-center gap-1 text-sm font-semibold text-brand-700">
                לתבנית
                <UIcon name="i-lucide-arrow-left" class="h-4 w-4" aria-hidden="true" />
              </span>
            </NuxtLink>
          </li>
        </ul>
      </div>
    </section>

    <!-- Comparison -->
    <section id="comparison" class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10" aria-labelledby="sfs-comparison-heading">
      <div class="mx-auto max-w-7xl">
        <div class="max-w-3xl">
          <p class="text-sm font-semibold text-brand-700">השוואה</p>
          <h2 id="sfs-comparison-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
            שליחה לחתימה ב-Formy מול הדפסה, חתימה וסריקה
          </h2>
          <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
            אם אתם רק צריכים להוסיף חתימה למסמך שלכם, כלי לחתימה עצמית עשוי להספיק. כשהעבודה כוללת איסוף נתונים וחתימות מלקוחות חוזרים, טופס משותף מאפשר לרכז את ההגשות בנפרד.
          </p>
        </div>
        <div class="mt-10 overflow-x-auto rounded-lg border border-ink-100 bg-white shadow-sm" tabindex="0">
          <table class="w-full min-w-[40rem] border-collapse text-start text-sm">
            <thead>
              <tr class="border-b border-ink-100 bg-surface-sunken/60 [&_th]:text-start">
                <th scope="col" class="px-5 py-4 font-semibold text-ink-700">מה משווים</th>
                <th scope="col" class="px-5 py-4 font-semibold text-brand-700">Formy &mdash; שליחה לחתימה</th>
                <th scope="col" class="px-5 py-4 font-semibold text-ink-700">הדפסה, חתימה וסריקה</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in comparisonRows" :key="row.criterion" class="border-b border-ink-100 last:border-0 align-top">
                <th scope="row" class="px-5 py-4 text-start font-semibold text-ink-900">{{ row.criterion }}</th>
                <td class="px-5 py-4 leading-6 text-ink-700">{{ row.formy }}</td>
                <td class="px-5 py-4 leading-6 text-ink-500">{{ row.manual }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </section>

    <!-- Honest scope -->
    <section id="scope" class="border-y border-ink-100 bg-surface-muted px-5 py-16 sm:px-6 sm:py-20 lg:px-10" aria-labelledby="sfs-scope-heading">
      <div class="mx-auto max-w-7xl">
        <div class="max-w-3xl">
          <p class="text-sm font-semibold text-brand-700">חשוב לדעת</p>
          <h2 id="sfs-scope-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
            מתי החתמה מרחוק ב-Formy מתאימה &mdash; ומתי צריך משהו אחר
          </h2>
          <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
            אנחנו מעדיפים להגיד את זה מראש בכנות, כדי שתבחרו נכון את הכלי לכל מסמך.
          </p>
        </div>
        <ul class="mt-10 grid gap-5 lg:grid-cols-3">
          <li
            v-for="note in scopeNotes"
            :key="note.title"
            class="rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
          >
            <h3 class="text-base font-bold text-ink-950">{{ note.title }}</h3>
            <p class="mt-2 text-sm leading-6 text-ink-600">{{ note.description }}</p>
          </li>
        </ul>
      </div>
    </section>

    <!-- Related links -->
    <section id="related" class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10" aria-labelledby="sfs-related-heading">
      <div class="mx-auto max-w-7xl">
        <div class="max-w-3xl">
          <p class="text-sm font-semibold text-brand-700">להמשיך מכאן</p>
          <h2 id="sfs-related-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
            מדריכים, פתרונות ויכולות קשורות
          </h2>
        </div>
        <ul class="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          <li
            v-for="link in relatedLinks"
            :key="link.label"
            class="rounded-lg border border-ink-100 bg-white p-6 shadow-sm transition hover:-translate-y-0.5 hover:border-brand-200 hover:shadow-md"
          >
            <NuxtLink :to="link.to" class="block hover:no-underline">
              <h3 class="text-base font-bold text-brand-700">{{ link.label }}</h3>
              <p class="mt-2 text-sm leading-6 text-ink-600">{{ link.description }}</p>
            </NuxtLink>
          </li>
        </ul>
      </div>
    </section>

    <!-- FAQ -->
    <section id="faq" class="border-t border-ink-100 bg-surface-muted px-5 py-16 sm:px-6 sm:py-20 lg:px-10" aria-labelledby="sfs-faq-heading">
      <div class="mx-auto max-w-4xl">
        <p class="text-sm font-semibold text-brand-700">שאלות נפוצות</p>
        <h2 id="sfs-faq-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
          שאלות נפוצות על שליחת מסמך לחתימה מרחוק
        </h2>
        <dl class="mt-10 divide-y divide-ink-100 border-y border-ink-100">
          <div v-for="item in faqItems" :key="item.question" class="py-5">
            <dt class="text-lg font-bold text-ink-950">{{ item.question }}</dt>
            <dd class="mt-2 text-base leading-7 text-ink-600">
              {{ item.answer }}
              <ul v-if="item.links" class="mt-3 space-y-1 text-sm leading-6">
                <li v-for="link in item.links" :key="link.href || link.to">
                  <a v-if="link.href" :href="link.href" class="font-semibold text-brand-700 underline underline-offset-4 hover:text-brand-800">{{ link.label }}</a>
                  <NuxtLink v-else :to="link.to" class="font-semibold text-brand-700 underline underline-offset-4 hover:text-brand-800">{{ link.label }}</NuxtLink><span v-if="link.note">, {{ link.note }}</span>
                </li>
              </ul>
            </dd>
          </div>
        </dl>
      </div>
    </section>

    <!-- Final CTA -->
    <section class="bg-ink-950 px-5 py-16 sm:px-6 sm:py-20 lg:px-10" aria-labelledby="sfs-cta-heading">
      <div class="mx-auto max-w-4xl text-center">
        <h2 id="sfs-cta-heading" class="text-3xl font-bold text-white sm:text-4xl">
          מתחילים לשלוח מסמכים לחתימה מרחוק
        </h2>
        <p class="mx-auto mt-4 max-w-2xl text-lg leading-8 text-ink-200">
          מתחילים מתבנית אישור ביצוע עבודה עם שדה חתימת לקוח, בודקים ומפרסמים. Free מאפשר להתנסות בשני אישורים נפרדים מתוך מכסת 5 המסמכים בחודש, אם המכסה פנויה. שדרוג נחוץ רק כשהנפח או היכולות שאתם צריכים חורגים מהמסלול.
        </p>
        <div class="mt-8 flex flex-wrap items-center justify-center gap-3">
          <NuxtLink
            :to="primaryCtaFinal.to"
            data-testid="send-signature-start-final"
            class="inline-flex min-h-12 items-center justify-center gap-2 rounded-lg bg-brand-gradient-strong px-6 py-3 text-base font-bold text-white shadow-glow-brand t-fast hover:brightness-105"
          >
            {{ primaryCtaFinal.label }}
            <UIcon name="i-lucide-arrow-left" class="h-4 w-4" aria-hidden="true" />
          </NuxtLink>
          <NuxtLink
            :to="{ name: 'pricing', state: { ref: 'features_send_for_signature_final' } }"
            class="inline-flex min-h-12 items-center justify-center rounded-lg border border-white/25 px-6 py-3 text-base font-bold text-white t-fast hover:border-white/50 hover:bg-white/10 hover:no-underline"
          >
            צפייה במחירים
          </NuxtLink>
        </div>
      </div>
    </section>
  </div>
</template>

<script setup>
import HelpArticleCallout from '~/components/pages/help/HelpArticleCallout.vue'
import HowToVideoEmbed from '~/components/pages/videos/HowToVideoEmbed.vue'
import CaptureSources from '~/components/pages/CaptureSources.vue'
import SigningReportMention from '~/components/pages/reports/SigningReportMention.vue'
import { ogCardPath } from '~/data/seo/og-cards.js'
import { SIGNATURE_SCREENSHOTS } from '~/data/seo/signature-screenshots.js'
import { TOMER_GAL, authorPersonJsonLd } from '~/data/authors.js'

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
const canonicalUrl = computed(() => (seoOrigin.value ? `${seoOrigin.value}/features/send-for-signature` : '/features/send-for-signature'))
const ogImage = computed(() => {
  const cardPath = ogCardPath('send-for-signature')
  return seoOrigin.value ? `${seoOrigin.value}${cardPath}` : cardPath
})
const publicAssetUrl = usePublicAssetUrl()
// The URL the page's <img> loads (the asset CDN in production), made absolute,
// so an ImageObject names the image the reader sees (docs/seo/images/README.md).
const absoluteAsset = (assetPath) => {
  const url = publicAssetUrl(assetPath)
  return /^https?:\/\//.test(url) ? url : (seoOrigin.value ? `${seoOrigin.value}${url}` : url)
}
const heroShot = SIGNATURE_SCREENSHOTS.roundSettings
const timelineShot = SIGNATURE_SCREENSHOTS.roundTimeline
const signerShot = SIGNATURE_SCREENSHOTS.signerPhone
const pdfShot = SIGNATURE_SCREENSHOTS.pdfEditor
const bulkShot = SIGNATURE_SCREENSHOTS.bulkRecipients
const heroImage = heroShot.jpg
const signingTemplate = 'work-completion-confirmation-form-template'
const templatePreview = `/templates/${signingTemplate}`
const pageHeading = 'שליחת מסמך לחתימה מרחוק — לנמען אחד, לכמה חותמים לפי סדר או לרשימה שלמה'

const isSelfHosted = computed(
  () => !!useFeatureFlag('self_hosted', false) && !useFeatureFlag('allow_public_registration', false)
)
// Keep SWR HTML deterministic; select the personal destination after hydration.
const clientReady = ref(false)
onMounted(() => { clientReady.value = true })
const shouldGoDashboard = computed(() => isLocalActorMode.value || (clientReady.value && isAuthenticated.value))

const primaryCta = computed(() => {
  const query = { template: signingTemplate, ref: 'features_send_for_signature' }
  if (shouldGoDashboard.value) {
    return { to: { name: 'forms-create', query }, label: 'פתיחת תבנית לאישור ביצוע עבודה' }
  }
  if (isSelfHosted.value) {
    return { to: { name: 'login', query }, label: 'כניסה לפתיחת תבנית אישור עבודה' }
  }
  return { to: { name: 'register', query }, label: 'פתיחת תבנית אישור עבודה בחינם' }
})

const primaryCtaFinal = computed(() => {
  const base = primaryCta.value
  if (typeof base.to === 'string') return { to: { path: base.to, query: { ref: 'features_send_for_signature_final' } }, label: base.label }
  return { to: { ...base.to, query: { ...(base.to.query || {}), ref: 'features_send_for_signature_final' } }, label: base.label }
})

const lastUpdatedIso = '2026-12-02'
const contentUpdatedLabel = '2 בדצמבר 2026'
const author = TOMER_GAL

const seoTitle = computed(() => `שליחת מסמך לחתימה מרחוק: סבב חתימות ותזכורות | ${appName.value}`)
const seoDescription = 'שליחת מסמך לחתימה מרחוק: חותמים לפי סדר, תזכורת אוטומטית כל 72 שעות, החזרה לתיקון ושליחה מרוכזת מ-Lite. מסמך אחד נספר פעם אחת. Free: 5 מסמכים בחודש.'
const seoKeywords = 'שליחת מסמך לחתימה מרחוק, שליחת מסמכים לחתימה, החתמת לקוח מרחוק, קישור לחתימת לקוח, סבב חתימות, סבב חתימות דיגיטלי, שליחה מרוכזת לחתימה, תזכורת לחתימה, Formy'

const heroProof = [
  'קישור אישי לכל נמען',
  'חותמים לפי סדר',
  'תזכורת אוטומטית כל 72 שעות',
  'חתימה מהנייד בלי אפליקציה',
  'מסמך אחד נספר פעם אחת',
]

const sectionNav = [
  { id: 'overview', label: 'סקירה' },
  { id: 'video-send-form-for-signature-whatsapp', label: 'סרטון' },
  { id: 'how', label: 'איך שולחים' },
  { id: 'rounds', label: 'סבב חתימות' },
  { id: 'reminders', label: 'תזכורות ומעקב' },
  { id: 'assurance', label: 'קוד ותיעוד' },
  { id: 'bulk', label: 'שליחה מרוכזת' },
  { id: 'delivery', label: 'ערוצי שליחה' },
  { id: 'legal', label: 'גבולות התיעוד' },
  { id: 'use-cases', label: 'שימושים' },
  { id: 'comparison', label: 'השוואה' },
  { id: 'scope', label: 'חשוב לדעת' },
  { id: 'related', label: 'קישורים' },
  { id: 'faq', label: 'שאלות נפוצות' },
]

const valueProps = [
  {
    icon: 'i-lucide-send',
    accentClass: 'bg-brand-50 text-brand-700 ring-1 ring-brand-100',
    title: 'מתחילים מטופס עם חתימת לקוח',
    description: 'תבנית אישור ביצוע העבודה כוללת שדה חתימה נדרש. בודקים את הנוסח, מתאימים לעסק ומפרסמים לפני שמשתפים קישור.',
  },
  {
    icon: 'i-lucide-smartphone',
    accentClass: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-100',
    title: 'הלקוח חותם מהנייד בלי אפליקציה',
    description: 'הקישור נפתח בדפדפן והחותם חותם בעט על המסך — מהאייפון, מהאנדרואיד או מהמחשב — בלי התקנה ובלי לפתוח חשבון.',
  },
  {
    icon: 'i-lucide-shield-check',
    accentClass: 'bg-sky-50 text-sky-700 ring-1 ring-sky-100',
    title: 'קוד חד-פעמי לפי הצורך',
    description: 'אפשר לדרוש קוד חד-פעמי לפני החתימה; האפשרות כבויה כברירת מחדל. זו בדיקה של גישה לאימייל או לטלפון, לא תחליף לזיהוי אדם או לבדיקת סמכותו לחתום.',
  },
  {
    icon: 'i-lucide-history',
    accentClass: 'bg-amber-50 text-amber-700 ring-1 ring-amber-100',
    title: 'יומן פעולות משורשר',
    description: 'אירועי התהליך שנאספו נשמרים בשרשרת גיבובים לצד ההגשה. התיעוד הטכני מאפשר לבדוק את שלמות הנתונים שנשמרו.',
  },
  {
    icon: 'i-lucide-file-check-2',
    accentClass: 'bg-violet-50 text-violet-700 ring-1 ring-violet-100',
    title: 'PDF לכל הגשה חתומה',
    description: 'מורידים את ה-PDF של ההגשה מהטפסים שלי. בטפסים חדשים תעודת ההשלמה עם התיעוד הטכני נכללת בקובץ כברירת מחדל, ואפשר לכבות אותה בהגדרות ה-PDF.',
  },
  {
    icon: 'i-lucide-list-checks',
    accentClass: 'bg-rose-50 text-rose-700 ring-1 ring-rose-100',
    title: 'יותר מחתימה — טופס שלם',
    description: 'אותו קישור אוסף פרטים לצד החתימה. מ-Lite אפשר להוסיף גם שדה להעלאת קבצים, בכפוף לגודל הקובץ ולאחסון במסלול. במקום PDF שטוח, מקבלים הגשה מלאה ומסודרת.',
  },
]

const roundsBlocks = [
  {
    icon: 'i-lucide-list-ordered',
    title: 'סבב חתימות מרובה משתתפים',
    body: 'מגדירים מי חותם, מי מאשר ומי רק מקבל עותק, ובאיזה סדר. המסמך עובר בין המשתתפים לפי הסדר שקבעתם: כל אחד מקבל אותו רק אחרי שקודמו סיים.',
    points: [
      'עד 3 שלבים נוספים ב-Free, ‏5 ב-Lite, ‏10 ב-Basic ועד 20 ב-Pro וב-Unlimited לפי תקרת השמירה הנוכחית; בשני האחרונים אין תקרת משתתפים נוספת מצד המסלול',
      'כל משתתף מוגדר הוא שלב, גם בתפקידי אישור, אישור קריאה או עותק; ממלא הטופס אינו שלב נוסף',
      'מעקב סטטוס לכל משתתף: מי השלים, למי נשלחה בקשה, מי דחה ומי החזיר לתיקון',
    ],
  },
  {
    icon: 'i-lucide-users',
    title: 'שליחה מרוכזת לרשימה',
    body: 'שולחים את אותו מסמך לרשימת נמענים שלמה בפעולה אחת. כל נמען מקבל קישור אישי משלו וחותם בנפרד, כך שהמסמכים החתומים חוזרים מופרדים ומזוהים ולא כקובץ אחד משותף.',
    points: [
      'קישור אישי לכל נמען, עם תיעוד נפרד לכל חתימה',
      'ערכים אישיים לכל נמען מעמודות בקובץ CSV, לפי שמות השדות בטופס',
      'זמין מ-Lite, לא בתקופת הניסיון; כל מסמך נפרד לחתימה צורך יחידה במכסה, לא כל חותם באותו מסמך',
    ],
  },
  {
    icon: 'i-lucide-contact',
    title: 'ספר אנשי קשר לחתימה',
    body: 'שומרים נמענים חוזרים, מאגדים אותם בקבוצות ובוחרים אותם בשליחה הבאה במקום להקליד כתובות מחדש. לפני כל שליחה עדיין בודקים שהכתובת והנמען נכונים.',
    points: [
      'ללא הגבלת מספר אנשי קשר, בכל המסלולים',
      'קבוצות שמורות לשימוש חוזר בשליחה מרוכזת מ-Lite',
      'משמש גם לשליחה בודדת וגם לשליחה מרוכזת',
    ],
  },
]

const roundSetupSteps = [
  'שומרים את הטופס, ובעורך פותחים את "הגדרות": בלשונית "שליחה ותגובות" נמצא הקטע "סבב חתימות".',
  'מפעילים את "הפעלת סבב חתימות" ולוחצים "הוספת שלב" פעם אחת לכל משתתף.',
  'בכל שלב בוחרים "מה נדרש מהם" ו"מי הנמען": "כתובת קבועה", או "לפי תשובה בטופס" כשכתובת המייל של החותם היא אחת התשובות.',
  'קובעים את הסדר ב"סדר הסבב" עם "העברה למעלה" ו"העברה למטה".',
  'שומרים ב"שמירת הסבב". שמירת הטופס לבדה אינה שומרת את הסבב.',
]

const roundControls = [
  {
    label: 'מה נדרש מהם',
    description: '"חתימה", "אישור", "אישור קריאה" או "עותק בלבד". רק שלב חתימה הופך את המסמך למסמך חתום שנספר במכסה; אישור, אישור קריאה ועותק אינם נספרים.',
  },
  {
    label: 'מי הנמען',
    description: '"כתובת קבועה" שאתם מקלידים, או "לפי תשובה בטופס" מתוך שדה אימייל שהממלא מילא.',
  },
  {
    label: 'ערוץ שליחה',
    description: '"מייל בלבד", או "SMS (וגם מייל)" ממסלול Lite, עם מספר קבוע או מתוך שדה טלפון בטופס. המייל נשלח תמיד.',
  },
  {
    label: 'דרישת אימות בקוד חד־פעמי',
    description: 'כבויה כברירת מחדל. כשמפעילים אותה, המשתתף צריך להזין קוד לפני שהוא מאשר או חותם.',
  },
  {
    label: 'פקיעת תוקף אחרי (שעות)',
    description: 'בתוך "הגדרות מתקדמות": כמה זמן הקישור של השלב בתוקף, מ-1 עד 8,760 שעות. בלי ערך, הקישור תקף 14 יום, וכל תזכורת שולחת קישור חדש.',
  },
  {
    label: 'מותר להחזיר לתיקון',
    description: 'בתוך "הגדרות מתקדמות": אם המשתתף רשאי ללחוץ "החזרה לתיקון". אז הסבב נעצר וחוזר אליכם לתיקון ולשליחה מחדש, ולא עובר לשלב הבא.',
  },
  {
    label: 'הפעלת הסבב רק בתנאים מסוימים',
    description: 'מעבירה לסבב רק תגובות שעונות על תנאים שקבעתם, לפי התשובות בטופס.',
  },
  {
    label: 'יידוע משיב הטופס על סבב החתימות',
    description: 'מודיעה לממלא הטופס שהמסמך ממשיך לאישור או לחתימה של גורמים נוספים.',
  },
]

const reminderFacts = [
  'מי שהסבב ממתין לו מקבל תזכורת אוטומטית 72 שעות אחרי ההזמנה, ושוב כל 72 שעות, עד 3 תזכורות. לוח הזמנים הזה קבוע לכל השלבים.',
  'הכפתור "שליחת תזכורת" בתגובה שולח תזכורת ידנית, לכל היותר פעם ב-15 דקות.',
  'התזכורות יוצאות באותו ערוץ של ההזמנה: מייל, ו-SMS כשהשלב משתמש ב-SMS ולמספר יש הרשאה רשומה.',
  'קישור שפג תוקפו מסומן "פג תוקף". כל הזמנה או תזכורת שולחת קישור חדש לשלב.',
  '"דחייה" עוצרת את הסבב לכולם. "החזרה לתיקון" מחזירה אותו אליכם, ואחרי התיקון לוחצים "שליחה מחדש".',
  'נמען שעזב או שהכתובת שלו שגויה מחליפים ב"החלפת נמען": הקישור הקודם מבוטל מיד. אפשר גם לבטל את הסבב כולו ב"ביטול הסבב".',
  '"הורדת כל הגרסאות" מורידה את המסמך בכל הגרסאות שנוצרו בסבב.',
]

const roundStatuses = ['ממתין לחתימה', 'הושלם', 'נדחה', 'הוחזר לתיקון', 'בוטל', 'פג תוקף']

const bulkSteps = [
  {
    title: 'בוחרים סוג שליחה וטופס',
    description: 'בעמוד "שליחה מרוכזת" בוחרים "שליחה לחתימה", שבה כל נמען מקבל מסמך מוכן וחותם עליו, או "שליחה למילוי", שבה כל נמען ממלא את הפרטים שלו. לשליחה לחתימה הטופס צריך סבב חתימות, ואם אין לו, אפשר להוסיף מהעמוד עצמו שלב שבו הנמען חותם. כשכמה אנשים חותמים על כל מסמך, בסבב יש שלב לכל אחד מהם.',
  },
  {
    title: 'מוסיפים נמענים',
    description: 'מקבוצות שמורות, מאנשי הקשר, או מרשימה שמדביקים או מקובץ CSV, עד 5,000 נמענים ברשימה אחת. איש קשר שמופיע פעמיים מקבל מסמך אחד. ברשימה עם שורת כותרות אפשר לבחור "קיבוץ שורות לפי עמודה": שורות עם אותו ערך, למשל אותה דירה, הופכות למסמך אחד, וסדר השורות הוא סדר החתימה.',
  },
  {
    title: 'ממלאים לכל אחד את הפרטים שלו',
    description: 'עמודה בקובץ בשם של שדה בטופס, למשל המחיר או שם החבילה, ממלאת מראש את המסמך של כל נמען בערך שלו. קובץ הדוגמה כולל עמודה לכל שדה.',
  },
  {
    title: 'בודקים מה יישלח ושולחים',
    description: 'לפני השליחה "בדיקת שורות" מציגה כל מסמך שייווצר, ובשליחה לחתימה גם את החותמים שלו לפי הסדר, וכל שורה שלא תישלח ולמה, למשל כתובת לא תקינה או כתובת שחוזרת על עצמה. את השורות לתיקון אפשר להוריד כקובץ. מסמך שנפסל בגלל שורה ברשימה לא נשלח ולא נספר במכסה. רואים כמה מסמכים ינוצלו מהמכסה, ואם היתרה לא מספיקה לא נשלח דבר. אחרי 200 הזמנות בשעה המשלוח נעצר, ואחרי שעה ממשיכים ב"המשך שליחה" בלי שאיש יקבל פעמיים. את המעקב לכל נמען אפשר לייצא ל-CSV.',
  },
]

const workflowSteps = [
  {
    title: 'פותחים את התבנית ובודקים',
    description: 'נכנסים או נרשמים עם התבנית שנבחרה, ובמסך הפתיחה ממשיכים לתבנית אישור ביצוע העבודה. בודקים את הנוסח ואת שדה חתימת הלקוח הנדרש, שומרים ומפרסמים.',
  },
  {
    title: 'משתפים קישור לטופס',
    description: 'מעתיקים את קישור הטופס הציבורי ומשתפים אותו בעצמכם במייל או בהודעה. הלקוח פותח בדפדפן ללא חשבון, ממלא פרטי עבודה והערות וחותם בעצמו.',
  },
  {
    title: 'בודקים את ההגשה ומורידים PDF',
    description: 'לא מסתפקים בתצוגה מקדימה או בחתימת בעל העסק. פותחים את הגשת הלקוח בהטפסים שלי, בודקים את הפרטים, ההערות והחתימה ומורידים את ה-PDF שלה.',
  },
  {
    title: 'מתחילים אישור חדש ללקוח הבא',
    description: 'משתפים שוב את קישור הטופס, לא קישור להגשה או ל-PDF הקודמים. פותחים מילוי חדש וריק ללא פרטים או חתימה מהלקוח הראשון; ההגשה החדשה נשמרת בנפרד.',
  },
]

const signerAssurance = [
  {
    icon: 'i-lucide-mail-check',
    title: 'קוד חד-פעמי לפני חתימה',
    description: 'כבוי כברירת מחדל. כשמפעילים אותו, החותם מזין קוד בן 6 ספרות שתקף 10 דקות; אחרי 5 ניסיונות שגויים הקוד נפסל. הקוד נשלח במייל, או ב-SMS כשהשלב משתמש ב-SMS ולמספר יש הרשאה רשומה, ואחרת במייל. הוא מראה גישה לתיבה או לטלפון, ולא מהווה בדיקת זהות אזרחית.',
  },
  {
    icon: 'i-lucide-file-signature',
    title: 'הסכמה מפורשת של כל חותם',
    description: 'לפני החתימה מוצג לחותם נוסח הסכמה, והוא מאשר אותו בעצמו; הסכמה של ממלא הטופס לא עוברת לחותם הבא. האישור נשמר יחד עם גרסת הנוסח, טביעת SHA-256 שלו והזמן שבו אושר.',
  },
  {
    icon: 'i-lucide-link-2',
    title: 'יומן פעולות משורשר',
    description: 'פעולות החתימה וההחלטה של כל משתתף נקשרות זו לזו בגיבובים, כך ששינוי או מחיקה של פעולה מתגלים בבדיקה. בדיקת השלמות מתייחסת לנתונים שנשמרו, ואינה אישור משפטי או אימות זהות.',
  },
  {
    icon: 'i-lucide-search-check',
    title: 'אפשר לבדוק בדיעבד',
    description: 'בתגובה החתומה, "בדיקת חתימה" פותחת את בדיקת הרשומה, ובתעודת ההשלמה שב-PDF יש מזהה וקישור לאותה בדיקה. התוצאה תלויה בראיות הזמינות ואינה מבטיחה תוקף משפטי של המסמך.',
  },
]

const deliveryChannels = [
  {
    icon: 'i-lucide-mail',
    label: 'מייל',
    description: 'בסבב חתימות, ובשליחה מרוכזת (מ-Lite), Formy שולחת לכל נמען מייל עם קישור אישי. אפשר גם להעתיק את קישור הטופס ולשלוח אותו במייל שלכם.',
  },
  {
    icon: 'i-lucide-smartphone',
    label: 'SMS',
    description: 'בסבב חתימות אפשר להוסיף משלוח SMS מ-Lite ומעלה, מחוץ לניסיון, בכפוף לקרדיטים ולמספר טלפון תקין. ה-SMS יוצא רק למספר שיש לו הרשאת SMS רשומה בסביבת העבודה; בלי הרשאה כזו ההזמנה, התזכורות וקוד האימות נשלחים במייל בלבד. אפשר גם להעתיק קישור ולשלוח בעצמכם.',
  },
  {
    icon: 'i-lucide-message-circle',
    label: 'וואטסאפ',
    description: 'Formy אינה שולחת הודעות וואטסאפ. מעתיקים את קישור הטופס ומשתפים אותו בעצמכם בוואטסאפ; אין כאן הבטחה לשליחה אוטומטית או לזמן השלמה.',
  },
  {
    icon: 'i-lucide-link',
    label: 'קישור גלוי או הטמעה',
    description: 'מטמיעים את הטופס לחתימה באתר או שולחים קישור גלוי לכל מי שצריך לחתום. קישור ציבורי אינו רשימת נמענים עם מעקב אישי.',
  },
]

const legalPoints = [
  {
    title: 'לא שירות להנפקת חתימה מאושרת',
    description: 'Formy אוספת חתימה אלקטרונית בטופס. היא אינה גורם מאשר ואינה מנפיקה תעודה לחתימה אלקטרונית מאושרת; בדקו את הדרישות למסמך שלכם.',
  },
  {
    title: 'שובל ביקורת לכל חתימה',
    description: 'התיעוד כולל זמן שרת, כתובת IP, דפדפן והסכמה לחתום, ובסבב גם את ההחלטה של כל משתתף. אלה פרטים טכניים שנאספו, לא הוכחה עצמאית לזהות האדם.',
  },
  {
    title: 'הקובץ והראיות אינם אותו דבר',
    description: 'PDF של הגשה מציג את התוכן והחתימה. בטפסים חדשים מצורפת אליו כברירת מחדל תעודת השלמה שמסכמת את הראיות, ואפשר לכבות אותה בהגדרות ה-PDF; הראיות עצמן נשמרות ברשומה בכל מקרה.',
  },
  {
    title: 'אוספים רק פרטים שנחוצים לתהליך',
    description: 'שם או מספר זיהוי שהוקלדו הם הצהרה של הממלא, לא אימות בפני עצמם. הגדירו את הפרטים והבדיקות המתאימים לעבודה שלכם בלי לאסוף מידע עודף.',
  },
]

const useCases = [
  {
    label: 'אישור ביצוע עבודה מהלקוח',
    description: 'נקודת הפתיחה של הדוגמה: הלקוח מתאר את העבודה, מציין שביעות רצון או הערות וחותם בעצמו על אישור נפרד.',
    to: templatePreview,
  },
  {
    label: 'חוזי עבודה והעסקה',
    description: 'שולחים הסכם העסקה לעובד חדש, הוא חותם מהנייד עוד לפני היום הראשון, ואתם מקבלים PDF עם החתימה לתיק העובד.',
    to: '/templates/employment-agreement-form-template',
  },
  {
    label: 'הסכמי סודיות (NDA)',
    description: 'מתחילים מטופס לבקשת הסכם סודיות, שאוסף את פרטי המבקש, את מטרת ההסכם ואת התקופה המבוקשת. כדי לקבל חתימה על ההסכם מוסיפים לטופס את הנוסח שלכם ושדה חתימה; מילוי הבקשה אינו חתימה.',
    to: '/templates/non-disclosure-agreement-nda-request-template',
  },
  {
    label: 'חוזי שכירות',
    description: 'שולחים חוזה שכירות לדייר לחתימה מרחוק, ואם צריך מוסיפים קוד חד-פעמי לפני החתימה ושלב חתימה של המשכיר.',
    to: '/templates/rental-agreement-form-template',
  },
  {
    label: 'הצעות מחיר לאישור',
    description: 'מתחילים מתבנית הצעה שמחשבת את המע״מ ואת הסה״כ. כדי לקבל את אישור הלקוח מוסיפים לטופס שלב לקוח בסבב החתימות; שמירת ההצעה אינה אישורו.',
    to: '/templates/price-quote-form-template',
  },
  {
    label: 'אישור הורים והסכמות',
    description: 'אוספים אישור חתום מהורה, למשל הרשאה לאסוף את הילד מהמסגרת, בלי לאסוף דפים ביד.',
    to: '/templates/child-pickup-authorization-form-template',
  },
  {
    label: 'אישורים והצהרות',
    description: 'הצהרת בריאות, אישור מעסיק או כל טופס הסכמה שדורש חתימה — נשלח, נחתם ומתויק אוטומטית.',
    to: '/templates/types/consent_forms',
  },
]

const comparisonRows = [
  {
    criterion: 'שליחה לחתימה',
    formy: 'קישור לשיתוף במייל ובוואטסאפ על ידכם; SMS בסבב חתימות זמין מ-Lite ומעלה בכפוף לקרדיטים, רק למספרים עם הרשאת SMS רשומה בסביבת העבודה.',
    manual: 'מדפיסים, מחתימים ביד ושולחים בחזרה ידנית.',
  },
  {
    criterion: 'חתימה מהנייד',
    formy: 'חותמים מהדפדפן בלי אפליקציה ובלי הרשמה.',
    manual: 'צריך מדפסת, סורק או צילום של דף.',
  },
  {
    criterion: 'אימות ותיעוד',
    formy: 'אפשר להפעיל קוד חד-פעמי, במייל או ב-SMS מ-Lite ומעלה, ולשמור ראיות טכניות.',
    manual: 'אפשר לשמור תכתובת או תיעוד נוסף בנפרד מהסריקה.',
  },
  {
    criterion: 'תיעוד והוכחה',
    formy: 'נתוני ההגשה והתיעוד שנאסף נשמרים לצד החתימה.',
    manual: 'התיעוד תלוי בתהליך שבחרתם ובאופן שמירת הקבצים.',
  },
  {
    criterion: 'התוצאה',
    formy: 'PDF בעברית עם החתימה, ורשומה מסודרת בהטפסים שלי.',
    manual: 'קובץ סרוק שמתפזר במיילים ובתיקיות.',
  },
  {
    criterion: 'עלות התחלה',
    formy: 'Free: ‏5 מסמכים חתומים בחודש ועד 3 שלבי חתימה נוספים.',
    manual: 'דיו, נייר וזמן יקר על כל מסמך.',
  },
]

const scopeNotes = [
  {
    title: 'מתאים: מסמכים עסקיים יומיומיים',
    description: 'איסוף אישורי ביצוע, מסירה והסכמה מלקוחות, כשחתימה בטופס עונה על הדרישה שלכם. בדקו את הנוסח ואת הצורך בחתימה לפני הפרסום; תבנית אינה ייעוץ משפטי.',
  },
  {
    title: 'צריך חתימה מאושרת? זה גורם מאשר',
    description: 'למסמכים שדורשים חתימה אלקטרונית מאושרת בכרטיס חכם מגורם מאשר, Formy אינה גורם מאשר ואינה מנפיקה תעודות — לשם כך פונים לספק חתימה מאושרת.',
  },
  {
    title: 'אימות נוטריוני מרחוק זה הליך נפרד',
    description: 'כשנדרש אימות נוטריוני, Formy אינה מחליפה נוטריון. מבררים עם נוטריון מוסמך מה ההליך המתאים למסמך שלכם.',
  },
]

const relatedLinks = [
  {
    label: 'תהליך אישור מסמכים',
    description: 'מי מאשר לפני שחותמים, ולמה מסמך שלם נספר כיחידה אחת בלי קשר למספר המשתתפים.',
    to: '/features/approval-workflow',
  },
  {
    label: 'בקשת חתימה ב-SMS',
    description: 'מתי הבקשה, התזכורות וקוד האימות יוצאים גם ב-SMS: ממסלול Lite, מתוך מכסת ההודעות, ורק למספר שיש לו הרשאה לקבל SMS.',
    to: '/features/sms-notifications',
  },
  {
    label: 'חתימה דיגיטלית בתוך הטופס',
    description: 'מידע על שדה החתימה, איסוף הסכמה ותיעוד בתוך טופס.',
    to: '/features/digital-signature',
  },
  {
    label: 'חתימה דיגיטלית על מסמך: איך חותמים ומה קובע החוק',
    description: 'שלושת סוגי החתימה לפי סעיפי החוק, מה מוכיחה חותמת זמן ומה Formy שומרת עם כל חתימה.',
    to: '/blog/digital-signature-complete-guide',
  },
  {
    label: 'שימושי חתימה דיגיטלית בעסק',
    description: 'מיפוי מסמכים לפי מחלקה וענף — מה כדאי להחתים דיגיטלית קודם.',
    to: '/blog/digital-signature-business-use-cases',
  },
  {
    label: 'חתימה דיגיטלית מהנייד',
    description: 'איך חותמים מהטלפון ואיך אוספים חתימות שבאמת מסתיימות.',
    to: '/blog/mobile-digital-signature',
  },
  {
    label: 'ייצוא טפסים ל-PDF בעברית',
    description: 'הורדת PDF של ההגשה בעברית; בטפסים חדשים תעודת ההשלמה נכללת בו כברירת מחדל.',
    to: '/features/pdf-export',
  },
  {
    label: 'טפסים מרובי עמודים',
    description: 'מפצלים טופס ארוך לשלבים נוחים, ומסיימים בשדה חתימה.',
    to: '/features/multi-step-forms',
  },
  {
    label: 'אוטומציות ו-Webhooks',
    description: 'חיבור נתוני ההגשות למערכות נוספות; הכללת PDF תלויה בהגדרות החיבור והקובץ.',
    to: '/features/webhooks',
  },
  {
    label: 'טפסים חתומים בלוח monday.com',
    description: 'כל תגובה, גם טופס עם חתימה, יוצרת פריט בלוח דרך Make, עם קישור ל-PDF כשהטופס מגדיר זאת.',
    to: '/integrations/how-to-connect-your-form-with-monday',
  },
  {
    label: 'מחולל חתימה גרפית חינם',
    description: 'ציירו או הקלידו חתימה והורידו PNG שקוף, בדפדפן. זו תמונה של חתימה, בלי התיעוד שנשמר עם חתימה בטופס.',
    to: '/tools/signature-maker',
  },
]

const faqItems = [
  {
    question: 'איך שולחים מסמך לחתימה מרחוק?',
    answer: 'יש שלוש דרכים. משתפים קישור לטופס, והלקוח ממלא וחותם בעצמו; מגדירים סבב חתימות בהגדרות הטופס, בלשונית "שליחה ותגובות", וכל מי שבסבב מקבל קישור אישי במייל אחרי שהטופס נשלח; או שולחים לרשימה ב"שליחה מרוכזת", מ-Lite. בדוגמה בעמוד פותחים את תבנית אישור ביצוע העבודה, בודקים את השדות והנוסח, משתפים את הקישור ומורידים את ה-PDF של כל הגשה. לחתימה על PDF שכבר יש לכם, מעלים אותו במצב "טופס על גבי PDF מקורי".',
  },
  {
    question: 'איך משתמשים באותו טופס עבור לקוח נוסף?',
    answer: 'משתפים את קישור הטופס הציבורי ומתחילים מילוי חדש, לא את קישור ההגשה או ה-PDF של הלקוח הקודם. בדקו בחלון פרטי חדש שהשדות והחתימה ריקים. כל מילוי שהוגש נשמר בנפרד; שני אישורים חתומים של שני לקוחות צורכים שתי יחידות במכסה.',
  },
  {
    question: 'אפשר להעלות PDF קיים ולשלוח אותו כפי שהוא לחתימה?',
    answer: 'כן. במצב "טופס על גבי PDF מקורי" מעלים PDF לא חתום, עד 10 MiB ו-30 עמודים, וממקמים עליו שדות מהטופס; החותמים רואים את העמודים המקוריים וחותמים עליהם, גם בסבב חתימות. קובץ מוצפן, קובץ שכבר נחתם דיגיטלית או PDF עם שדות טופס אינטראקטיביים נדחים. קריאת מסמך באמצעות AI היא מסלול אחר: היא בונה מחדש שדות לבדיקה, והיא אינה הוכחה לשמירת העיצוב המקורי.',
  },
  {
    question: 'אפשר לשלוח מסמך לחתימה בחינם?',
    answer: 'כן. Free כולל 5 מסמכים חתומים בכל חודש קלנדרי ועד 3 שלבי חתימה נוספים אחרי ממלא הטופס, עם PDF, תעודת השלמה, קוד חד-פעמי לפי בחירה ותיעוד ראיות. מספר הטפסים והתגובות ללא חתימה אינו מוגבל. Lite מוסיף מכסת מסמכים גבוהה יותר, הסרת מיתוג, העלאת קבצים, שליחה מרוכזת ו-SMS; Basic מוסיף שיתוף צוות וניתוח תנועה והשלמה.',
  },
  {
    question: 'החותם צריך להירשם או להתקין אפליקציה?',
    answer: 'לא. החותם פותח את הקישור ששלחתם וחותם ישר בדפדפן — מהנייד, מהאייפד או מהמחשב — בלי הורדת תוכנה, בלי התקנה ובלי פתיחת חשבון.',
  },
  {
    question: 'אפשר להחתים כמה אנשים על אותו מסמך?',
    answer: 'כן. מגדירים סבב חתימות שעובר בין המשתתפים לפי הסדר שקבעתם, ומשלבים חתימה, אישור, אישור קבלה או עותק. כל חותם, מאשר, מאשר קבלה ונמען עותק מוגדר נספר כשלב נפרד: 3 ב-Free, ‏5 ב-Lite, ‏10 ב-Basic ועד 20 ב-Pro וב-Unlimited לפי תקרת השמירה הנוכחית. בשני האחרונים אין תקרת משתתפים נוספת מצד המסלול. משיב הטופס המקורי אינו נספר בין המשתתפים הנוספים. במכסת המסמכים, לעומת זאת, מסמך אחד נספר פעם אחת בלבד — לא פעם לכל חותם.',
  },
  {
    question: 'אפשר לשלוח את אותו מסמך לחתימה להרבה אנשים בבת אחת?',
    answer: 'כן, מ-Lite ומעלה, לא בתקופת הניסיון. ב"שליחה מרוכזת" בוחרים נמענים מקבוצות, מאנשי הקשר, או מרשימה שמדביקים או מקובץ CSV, וכל נמען מקבל מסמך, קישור ותיעוד נפרדים. עמודה בקובץ בשם של שדה בטופס ממלאת מראש את הערך של כל נמען. שני מסמכים לשני נמענים צורכים שתי יחידות במכסת החתימה; שני חותמים על אותו מסמך צורכים יחידה אחת. לפני השליחה נבדקת המכסה הזמינה, ואם היא לא מספיקה לא נשלח דבר.',
  },
  {
    question: 'אפשר לשמור רשימת אנשי קשר לחתימות חוזרות?',
    answer: 'כן. אנשי הקשר נשמרים בסביבת העבודה ואפשר לבחור אותם בשליחה הבאה במקום להקליד כתובות מחדש. מספר אנשי הקשר אינו מוגבל בכל המסלולים, כולל Free. לפני השליחה בדקו שהנמען ופרטי הקשר מתאימים למסמך; רשימה שמורה אינה מבטיחה שאין בה טעויות.',
  },
  {
    question: 'אפשר לשלוח קישור לחתימה בוואטסאפ?',
    answer: 'כן. אפשר להעתיק את קישור הטופס ולשתף אותו בעצמכם בוואטסאפ או במייל. SMS מתוך סבב חתימות זמין מ-Lite ומעלה, מחוץ לניסיון ובכפוף לקרדיטים ולמספר תקין, והוא יוצא רק למספר שיש לו הרשאת SMS רשומה בסביבת העבודה, למשל מספר קבוע שאישרתם בהתראת SMS או משיב שסימן את תיבת ההסכמה לקבלת SMS. בלי הרשאה כזו ההזמנה, התזכורות וקוד האימות נשלחים במייל בלבד. גם SMS שנשלח אינו מבטיח שהנמען יקבל את ההודעה או ישלים חתימה במועד מסוים.',
  },
  {
    question: 'איך יודעים מי חתם?',
    answer: 'בודקים את פרטי ההגשה, החתימה והראיות שנאספו, וב-PDF את תעודת ההשלמה. אפשר להפעיל קוד חד-פעמי; הוא אינו מאמת זהות אזרחית או סמכות לחתום. בסבב רואים בתגובה, בקטע "סבב החתימות", למי נשלחה בקשה ומי השלים, דחה או החזיר לתיקון. Formy שולחת תזכורת אוטומטית כל 72 שעות, עד 3 פעמים, ואפשר לשלוח גם תזכורת ידנית ב"שליחת תזכורת". קישור ציבורי רגיל אינו רשימת נמענים עם מעקב אישי אחרי מי שטרם מילא.',
  },
  {
    question: 'אפשר לקבוע מתי תצא תזכורת לחותם?',
    answer: 'לא. התזכורות האוטומטיות יוצאות לפי לוח קבוע: 72 שעות אחרי ההזמנה ושוב כל 72 שעות, עד 3 תזכורות, באותו ערוץ של ההזמנה. בנוסף אפשר ללחוץ "שליחת תזכורת" בתגובה, לכל היותר פעם ב-15 דקות. מה שקובעים לכל שלב הוא כמה זמן הקישור בתוקף, ב"פקיעת תוקף אחרי (שעות)"; בלי ערך הוא תקף 14 יום.',
  },
  {
    question: 'מה קורה כשחותם דוחה את המסמך או מבקש תיקון?',
    answer: 'אם השלב מאפשר זאת ("מותר להחזיר לתיקון"), החותם יכול ללחוץ "החזרה לתיקון": הסבב נעצר במצב "הוחזר לתיקון" וחוזר אליכם, ואחרי התיקון שולחים מחדש. "דחייה" עוצרת את הסבב לכולם, במצב "נדחה", והמסמך לא ממשיך לשלב הבא.',
  },
  {
    question: 'האם חתימה מרחוק קבילה מבחינה משפטית?',
    answer: 'לפי סעיף 3(א) לחוק חתימה אלקטרונית, "לא תישלל קבילותה של חתימה רק בשל היותה חתימה אלקטרונית". כשחוק או תקנה דורשים חתימה על מסמך, סעיף 2(א), בנוסח שקבע תיקון מס\' 3, מאפשר לקיים את הדרישה גם בחתימה אלקטרונית שאינה מאושרת, "ובלבד שמתקיימות, ברמת ודאות מספקת בנסיבות העניין, התכליות לדרישת החתימה"; על צוואות חלים כללים אחרים, בתוספת הראשונה לחוק. Formy שומרת תיעוד טכני ואינה מבטיחה קבילות או תוצאה במחלוקת. היא אינה גורם מאשר ואינה מנפיקה חתימה אלקטרונית מאושרת. כשיש דרישה משפטית מסוימת, בדקו אותה עם בעל מקצוע מתאים.',
    links: [
      { label: 'חוק חתימה אלקטרונית, התשס"א-2001, באתר נבו', note: 'בנוסח המעודכן ליום 30.09.2026; נקרא ב-5 בנובמבר 2026', href: 'https://www.nevo.co.il/law_html/law00/72042.htm' },
      { label: 'תיקון מס\' 3 לחוק (ספר החוקים 2696, 28.2.2018), באתר הכנסת', note: 'נקרא ב-5 בנובמבר 2026', href: 'https://fs.knesset.gov.il/20/law/20_lsr_491449.pdf' },
      { label: 'מה החוק אומר ומה Formy מספקת', note: 'בעמוד החתימה הדיגיטלית', to: '/features/digital-signature#legal' },
    ],
  },
  {
    question: 'מה ההבדל בין החתמה מרחוק ב-Formy לבין אימות חתימה של נוטריון?',
    answer: 'Formy אוספת חתימה אלקטרונית בטופס ושומרת את התיעוד שנאסף. כשנדרש אימות נוטריוני, מבררים עם נוטריון מוסמך מה ההליך המתאים למסמך. Formy אינה גורם מאשר ואינה מחליפה נוטריון.',
  },
  {
    question: 'אפשר לשלוח טופס שגם ממלאים וגם חותמים עליו?',
    answer: 'כן. אותו קישור יכול לכלול מילוי פרטים וחתימה. שדות להעלאת קבצים, למשל מסמך מצורף, זמינים מ-Lite וכפופים לגודל הקובץ ולאחסון במסלול. במקום קובץ PDF שטוח, החותם משלים תהליך אחד ואתם מקבלים מסמך חתום עם הנתונים מסודרים.',
  },
  {
    question: 'מה מקבלים בסוף התהליך?',
    answer: 'רשומת הגשה עם נתוני הלקוח והחתימה, שממנה אפשר להוריד PDF. בטפסים חדשים תעודת ההשלמה עם התיעוד הטכני נכללת בקובץ כברירת מחדל, ואפשר לכבות אותה בהגדרות ה-PDF. בסבב חתימות, כשכולם חתמו, Formy שולחת כברירת מחדל את ה-PDF החתום במייל לכל מי שהשתתף בסבב, לכם ולמי שמילא את הטופס כשיש לו כתובת מייל; קובץ גדול מדי מגיע כקישור להורדה. בלי סבב, הצגת הורדה לחותם או צירוף הקובץ להתראות דורשים הגדרות מתאימות. אפשר לחבר Google Sheets או Webhooks; חיבור Slack זמין מ-Basic.',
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
  ogImageAlt: () => `${appName.value} — איסוף חתימות לקוחות בטופס בעברית`,
  twitterCard: 'summary_large_image',
  twitterTitle: seoTitle,
  twitterDescription: seoDescription,
  twitterImage: ogImage,
  breadcrumbs: [
    { name: 'בית', url: '/' },
    { name: 'יכולות', url: '/features' },
    { name: 'שליחת מסמך לחתימה מרחוק', url: '/features/send-for-signature' },
  ],
})

useHead({
  script: [
    {
      type: 'application/ld+json',
      key: 'sfs-webpage-jsonld',
      innerHTML: computed(() => JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'WebPage',
        '@id': `${canonicalUrl.value}#webpage`,
        url: canonicalUrl.value,
        name: seoTitle.value,
        description: seoDescription,
        headline: pageHeading,
        inLanguage: 'he-IL',
        datePublished: '2026-06-28',
        dateModified: lastUpdatedIso,
        isPartOf: seoOrigin.value ? { '@id': `${seoOrigin.value}/#website` } : undefined,
        author: authorPersonJsonLd(TOMER_GAL, seoOrigin.value, { image: 'avatar' }),
        publisher: seoOrigin.value ? { '@id': `${seoOrigin.value}/#organization` } : undefined,
        primaryImageOfPage: {
          '@type': 'ImageObject',
          url: absoluteAsset(heroImage),
          width: heroShot.width,
          height: heroShot.height,
          caption: heroShot.caption,
        },
        about: [
          { '@type': 'Thing', name: 'שליחת מסמך לחתימה מרחוק' },
          { '@type': 'Thing', name: 'החתמה מרחוק' },
          { '@type': 'Thing', name: 'אימות כתובת אימייל' },
          { '@type': 'Thing', name: 'חתימה אלקטרונית רגילה' },
          { '@type': 'Thing', name: 'סבב חתימות' },
          { '@type': 'Thing', name: 'שליחה מרוכזת לחתימה' },
          { '@type': 'Thing', name: 'תזכורת לחתימה' },
          { '@type': 'Thing', name: 'שובל ביקורת' },
        ],
        mentions: useCases.map((useCase) => ({
          '@type': 'CreativeWork',
          name: useCase.label,
          url: seoOrigin.value ? `${seoOrigin.value}${useCase.to}` : useCase.to,
        })),
        mainEntity: { '@id': `${canonicalUrl.value}#service` },
      })),
    },
    {
      type: 'application/ld+json',
      key: 'sfs-software-jsonld',
      innerHTML: computed(() => JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'SoftwareApplication',
        '@id': `${canonicalUrl.value}#software`,
        name: appName.value,
        applicationCategory: 'BusinessApplication',
        operatingSystem: 'Web',
        inLanguage: 'he-IL',
        url: canonicalUrl.value,
        description: seoDescription,
        featureList: valueProps.map((value) => value.title),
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
      key: 'sfs-service-jsonld',
      innerHTML: computed(() => JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'Service',
        '@id': `${canonicalUrl.value}#service`,
        serviceType: 'שליחת מסמכים לחתימה דיגיטלית מרחוק',
        name: `${appName.value} — שליחת מסמך לחתימה מרחוק`,
        description: seoDescription,
        url: canonicalUrl.value,
        inLanguage: 'he-IL',
        availableLanguage: ['he-IL', 'en'],
        mainEntityOfPage: { '@id': `${canonicalUrl.value}#webpage` },
        areaServed: { '@type': 'Country', name: 'IL' },
        audience: { '@type': 'BusinessAudience', audienceType: 'עסקים, עמותות ומוסדות חינוך בישראל' },
        provider: seoOrigin.value ? { '@id': `${seoOrigin.value}/#organization` } : undefined,
        category: 'Electronic Signature',
        serviceOutput: [
          'PDF של כל הגשה חתומה, עם תעודת השלמה כברירת מחדל בטפסים חדשים',
          'סבב חתימות לפי סדר, עם תזכורות אוטומטיות ומעקב לכל משתתף',
          'תיעוד טכני לפי הנתונים שנאספו וההגדרות שנבחרו',
          'רשומת הגשה מלאה בטופס',
        ],
        offers: {
          '@type': 'Offer',
          price: '0',
          priceCurrency: 'ILS',
          availability: 'https://schema.org/InStock',
          url: canonicalUrl.value,
        },
        termsOfService: seoOrigin.value ? `${seoOrigin.value}/terms-conditions` : undefined,
      })),
    },
    {
      type: 'application/ld+json',
      key: 'sfs-howto-jsonld',
      innerHTML: computed(() => JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'HowTo',
        '@id': `${canonicalUrl.value}#howto`,
        name: `איך לשלוח מסמך לחתימה מרחוק עם ${appName.value}`,
        description: 'מתבנית אישור ביצוע עבודה לאיסוף חתימת לקוח, הורדת PDF ומילוי נפרד ללקוח הבא.',
        inLanguage: 'he-IL',
        step: workflowSteps.map((step, index) => ({
          '@type': 'HowToStep',
          position: index + 1,
          name: step.title,
          text: step.description,
          url: `${canonicalUrl.value}#how`,
        })),
      })),
    },
    {
      type: 'application/ld+json',
      key: 'sfs-itemlist-jsonld',
      innerHTML: computed(() => JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'ItemList',
        '@id': `${canonicalUrl.value}#use-cases`,
        name: 'מסמכים שאפשר לשלוח לחתימה מרחוק',
        itemListElement: useCases.map((useCase, index) => ({
          '@type': 'ListItem',
          position: index + 1,
          name: useCase.label,
          url: seoOrigin.value ? `${seoOrigin.value}${useCase.to}` : useCase.to,
        })),
      })),
    },
    {
      type: 'application/ld+json',
      key: 'sfs-faq-jsonld',
      innerHTML: computed(() => JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'FAQPage',
        '@id': `${canonicalUrl.value}#faq`,
        mainEntity: faqItems.map((item) => ({
          '@type': 'Question',
          name: item.question,
          acceptedAnswer: {
            '@type': 'Answer',
            text: item.answer,
          },
        })),
      })),
    },
  ],
})
</script>
