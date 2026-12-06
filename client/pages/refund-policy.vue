<template>
 <div>
 <article class="mt-6 flex flex-col">
 <div class="w-full md:max-w-3xl md:mx-auto px-4 md:pt-16 pb-16">
 <header class="mb-8">
 <p class="text-xs font-semibold uppercase tracking-[0.22em] text-ink-500">
 Formy · מסמך משפטי
 </p>
 <h1 class="mt-3 sm:text-5xl">
 {{ pageHeading }}
 </h1>
 <p class="mt-3 text-sm text-ink-500">
 עודכן לאחרונה: {{ lastUpdatedDisplay }}
 </p>
 <p class="mt-6 text-base leading-7 text-ink-700">
 ב-{{ appName }} אנחנו רוצים שתרגישו בנוח להתחיל. רוב היכולות זמינות כבר במסלול
 החינמי — בלי כרטיס אשראי ובלי הגבלת זמן — ולכן ניתן להתנסות לעומק עוד לפני
 ביצוע התשלום הראשון. מסמך זה מסכם בשפה ברורה מתי מגיע החזר כספי, איך לבטל מנוי,
 ומה קורה במקרים חריגים. הוא משלים את
 <NuxtLink :to="{ name: 'terms-conditions' }" class="text-brand-600 hover:text-brand-800">תנאי השימוש</NuxtLink>
 ואינו גורע מזכויות שמוקנות לכם בדין הישראלי.
 </p>
 </header>
 <nav
 aria-label="ניווט מהיר בעמוד"
 class="mb-10 rounded-xl border border-ink-100 bg-surface-sunken/60 p-5"
 >
 <p class="mb-3 text-sm font-semibold text-ink-700">ניווט מהיר</p>
 <ul class="grid gap-2 text-sm sm:grid-cols-2">
 <li v-for="item in tableOfContents" :key="item.id">
 <a
 :href="`#${item.id}`"
 class="inline-flex items-center gap-2 text-brand-600 hover:text-brand-800"
 >
 {{ item.label }}
 <UIcon name="i-lucide-chevron-left" class="h-4 w-4 shrink-0 ltr-only:rotate-180" aria-hidden="true" />
 </a>
 </li>
 </ul>
 </nav>
 <section id="summary" class="space-y-3">
 <h2 class="text-2xl font-semibold text-ink-900">תקציר מהיר</h2>
 <ul class="list-disc ps-6 space-y-2 text-ink-700">
 <li>המסלול החינמי מאפשר התנסות מלאה ברוב היכולות, לפני שתחויבו אי-פעם.</li>
 <li>תקופת התרשמות של 14 יום ממועד החיוב הראשון על מסלול בתשלום — החזר מלא בבקשה.</li>
 <li>בכל זמן ניתן לבטל את המנוי דרך הטפסים שלי; חידושים עתידיים נפסקים מיד.</li>
 <li>חודשים ושנים שכבר נצרכו אינם מוחזרים, אלא אם הדין מחייב או שיש תקלת שירות.</li>
 <li>חיוב כפול, גבייה לאחר ביטול או תקלה ממושכת — נתקן מלא ונחזיר את ההפרש.</li>
 </ul>
 </section>

 <section id="scope" class="mt-10 space-y-3">
 <h2 class="text-2xl font-semibold text-ink-900">למי ועל מה חלה המדיניות</h2>
 <p>
 המדיניות חלה על כל הלקוחות הרוכשים מנוי בתשלום ב-{{ appName }} — לייט, בייסיק או פרו בחיוב חודשי
 או שנתי, מסלול ללא הגבלה ותוספות לחשבון (חברים נוספים, דומיין מותאם
 וכד'). היא חלה על תשלומים שבוצעו ישירות באתר Formy או דרך ספק תשלומים שאיתו אנו
 עובדים. רכישות שבוצעו דרך מפיץ או שותף עסקי כפופות, בנוסף, לתנאי המכירה של
 אותו צד שלישי.
 </p>
 <p>
 מנויים שניתנו במסגרת הנחת עמותות וסטודנטים, קופוני שיווק או מבצעים מיוחדים
 כפופים לתנאי הקופון. אם תנאי הקופון מצמצמים את זכות ההחזר, התנאים ההגבלים
 יפורטו במפורש בעמוד הרכישה לפני האישור.
 </p>
 </section>

 <section id="trial" class="mt-10 space-y-3">
 <h2 class="text-2xl font-semibold text-ink-900">המסלול החינמי כתחליף לתקופת ניסיון</h2>
 <p>
 במקום תקופת ניסיון מוגבלת בזמן, {{ appName }} מציעה מסלול חינמי לתמיד עם
 רוב היכולות הליבה: יצירת טפסים, איסוף תגובות, חתימה דיגיטלית בסיסית, עברית מלאה
 ושיתוף בלינק או הטמעה. כך תוכלו לבחון את המוצר על נתונים אמיתיים, לא לחוץ
 בלוח זמנים, ולעבור למסלול בתשלום רק כאשר המכסות או היכולות המתקדמות של המסלול
 המתאים יביאו לכם ערך מוכח.
 </p>
 </section>

 <section id="14-day-guarantee" class="mt-10 space-y-3">
 <h2 class="text-2xl font-semibold text-ink-900">החזר התרשמות של 14 יום במסלול בתשלום</h2>
 <p>
 לקוחות שרוכשים לראשונה מסלול בתשלום זכאים לבקש החזר מלא של החיוב הראשון בתוך
 <strong>14 ימים קלנדריים</strong> מיום החיוב, מכל סיבה שהיא. אנו מבטלים את החיוב,
 מפסיקים את החידוש האוטומטי ומשיבים את הסכום לאמצעי התשלום שבו נעשה השימוש.
 ההחזר אינו מותנה בהסבר, אך נשמח לקבל משוב כדי להשתפר.
 </p>
 <p>
 ההטבה הזו היא בנוסף לזכויות הביטול הקבועות בחוק (ראו סעיף "ביטול עסקה לפי הדין
 הישראלי" בהמשך) — הזכות הרחבה מבין השתיים תחול תמיד.
 </p>
 <ul class="list-disc ps-6 space-y-2 text-ink-700">
 <li>זמינה רק על החיוב הראשון של החשבון במסלול בתשלום; מעבר נוסף בין מסלולים אינו מקנה החזר חדש.</li>
 <li>מנוי שנתי שבוטל בתוך 14 יום מקבל החזר מלא של הסכום השנתי.</li>
 <li>חיובים על חברים נוספים שנעשו באותה תקופה מוחזרים יחד עם המנוי.</li>
 <li>במקרה של ניצול מסיבי או חריג של השירות בתקופת ההתרשמות (כגון יותר מ-10,000 הגשות) אנו רשאים, לפי שיקול דעת, להציע החזר חלקי במקום מלא.</li>
 </ul>
 </section>

 <section id="refund-matrix" class="mt-10 space-y-4">
 <h2 class="text-2xl font-semibold text-ink-900">מתי מגיע החזר ומתי לא — במבט אחד</h2>
 <p class="text-ink-700">
 הטבלה מסכמת את המקרים הנפוצים. הפירוט המשפטי המלא מופיע בסעיפים שבהמשך,
 והדין הישראלי גובר תמיד כשהוא מיטיב עם הלקוח.
 </p>
 <div class="overflow-hidden rounded-xl border border-ink-100">
 <table class="w-full text-start text-sm">
 <thead>
 <tr class="bg-surface-sunken/70 text-ink-700">
 <th scope="col" class="p-3 text-start font-semibold">המקרה</th>
 <th scope="col" class="p-3 text-start font-semibold">החזר?</th>
 <th scope="col" class="hidden p-3 text-start font-semibold sm:table-cell">פירוט</th>
 </tr>
 </thead>
 <tbody>
 <tr
 v-for="row in refundMatrix"
 :key="row.scenario"
 class="border-t border-ink-100 align-top"
 >
 <td class="p-3 font-medium text-ink-900">
 {{ row.scenario }}
 <span class="mt-1 block text-xs font-normal text-ink-500 sm:hidden">{{ row.detail }}</span>
 </td>
 <td class="p-3 whitespace-nowrap">
 <span
 v-if="row.refundable"
 class="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700"
 >
 <UIcon name="i-lucide-check" class="h-3.5 w-3.5" aria-hidden="true" />
 כן
 </span>
 <span
 v-else
 class="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2.5 py-1 text-xs font-semibold text-rose-700"
 >
 <UIcon name="i-lucide-x" class="h-3.5 w-3.5" aria-hidden="true" />
 לא
 </span>
 </td>
 <td class="hidden p-3 text-ink-700 sm:table-cell">{{ row.detail }}</td>
 </tr>
 </tbody>
 </table>
 </div>
 </section>

 <section id="consumer-cancellation" class="mt-10 space-y-3">
 <h2 class="text-2xl font-semibold text-ink-900">ביטול עסקה לפי הדין הישראלי</h2>
 <p>
 צרכן ישראלי כהגדרתו בחוק הגנת הצרכן, התשמ"א-1981, רשאי לבטל את העסקה
 בתוך 14 ימים מיום ביצועה ולקבל החזר בהתאם לסעיפים 14ג ו-14ה לחוק.
 בעסקה מתמשכת (כגון מנוי בתשלום), הביטול מפסיק את החיוב מנקודת הביטול ואילך
 ומחזיר חיובים שטרם נצרכו, בכפוף לדמי ביטול של עד 5% מערך העסקה או 100 ש"ח —
 הנמוך מבין השניים — אם הדין מחייב גבייתם. בפועל, רוב הביטולים מתבצעים ללא
 דמי ביטול במסגרת התקופה.
 </p>
 <p>
 אדם עם מוגבלות, אזרח ותיק (בן 65 ומעלה) או עולה חדש (עד חמש שנים מהעלייה)
 זכאים לבטל עסקה בתוך 4 חודשים מיום ביצועה, ובלבד שההתקשרות כללה שיחה — לרבות
 שיחה אלקטרונית — עם נציג של {{ appName }}. אנו עשויים לבקש אסמכתה מתאימה.
 </p>
 <p>
 בקשת ביטול לפי הדין יש לשלוח לכתובת
 <a href="mailto:billing@formy.co.il" class="text-brand-600 hover:text-brand-800">billing@formy.co.il</a>
 או דרך ערוץ הביטול הזמין בהטפסים שלי. ההחזר יבוצע באותו אמצעי תשלום שבו בוצעה
 העסקה, ועד 14 ימים מיום קבלת הודעת הביטול.
 </p>
 </section>

 <section id="cancel-anytime" class="mt-10 space-y-3">
 <h2 class="text-2xl font-semibold text-ink-900">ביטול מנוי בכל זמן</h2>
 <p>
 ניתן לבטל את החידוש האוטומטי של מנוי בתשלום בכל רגע, ישירות מתוך הטפסים שלי
 (הגדרות > חיוב). לאחר הביטול:
 </p>
 <ul class="list-disc ps-6 space-y-2 text-ink-700">
 <li>הגישה ליכולות המסלול נשמרת עד תום מחזור החיוב הנוכחי שכבר שולם.</li>
 <li>החשבון עובר אוטומטית למסלול החינמי בתום המחזור — כל הנתונים, התבניות והטפסים נשמרים.</li>
 <li>חידושים עתידיים נפסקים, ולא יבוצע חיוב נוסף.</li>
 <li>אפשר להצטרף מחדש למסלול בתשלום בכל עת.</li>
 </ul>
 <p>
 מעבר ממסלול חודשי למסלול שנתי או להפך, או הפחתת מספר חברים, מתבצע גם הוא
 דרך הטפסים שלי: שדרוג חל מיידית עם חיוב פרופורציונלי; שנמוך נכנס לתוקף בתחילת
 מחזור החיוב הבא, בלי החזר על המחזור הנוכחי.
 </p>
 </section>

 <section id="annual-prorated" class="mt-10 space-y-3">
 <h2 class="text-2xl font-semibold text-ink-900">מנוי שנתי וביטול חלקי</h2>
 <p>
 אנו לא מספקים החזר חלקי על חודשים שכבר נצרכו במסלול שנתי, בכפוף לדין. אם
 ביטלתם מנוי שנתי לאחר תום תקופת 14 הימים, החיוב הנותר על החודשים שלא נוצלו
 לא יוחזר, אך החידוש לשנה הבאה ייפסק והגישה ליכולות המסלול תישמר עד תום השנה ששולמה.
 בנסיבות חריגות — סגירת עסק, אסון רפואי, שינוי מהותי בשירות שמוצהר על ידינו —
 ניתן לפנות ב-
 <a href="mailto:billing@formy.co.il" class="text-brand-600 hover:text-brand-800">billing@formy.co.il</a>
 ונבחן בקשת החזר חלקי לפי שיקול דעת ובתום לב.
 </p>
 </section>

 <section id="failures-double-charge" class="mt-10 space-y-3">
 <h2 class="text-2xl font-semibold text-ink-900">חיוב כפול, חיוב לאחר ביטול ותקלות שירות</h2>
 <p>
 במקרים הבאים אנו מחזירים את הסכום במלואו, ללא שיקול דעת וללא דרישת הסבר:
 </p>
 <ul class="list-disc ps-6 space-y-2 text-ink-700">
 <li><strong>חיוב כפול</strong> על אותו מחזור או על אותו רישום.</li>
 <li><strong>חיוב לאחר ביטול</strong> — חידוש אוטומטי שהתבצע למרות שהמנוי בוטל בהטפסים שלי לפני מועד החידוש.</li>
 <li><strong>חיוב על מסלול שגוי</strong> בעקבות תקלה טכנית בעת השדרוג.</li>
 <li><strong>הפסקת שירות מהותית וממושכת</strong> שלא נפתרה תוך 72 שעות מהדיווח, כאשר היא נובעת מצדנו ולא מצד שלישי שאינו בשליטתנו (ראו תנאי SLA למסלול עסקי).</li>
 </ul>
 <p>
 אם זיהיתם חיוב לא תקין, פנו אלינו עם תיאור קצר ומספר העסקה והחיוב יזוכה תוך
 עד 14 ימי עסקים. אנחנו לא דורשים מכם להתחיל בהליך חזרה (chargeback) מול הבנק
 לפני שניתן לנו הזדמנות לתקן.
 </p>
 </section>

 <section id="non-refundable" class="mt-10 space-y-3">
 <h2 class="text-2xl font-semibold text-ink-900">פריטים שאינם זכאים להחזר</h2>
 <p>
 המקרים הבאים אינם מזכים בהחזר, אלא אם הדין מחייב אחרת:
 </p>
 <ul class="list-disc ps-6 space-y-2 text-ink-700">
 <li>חודשים, שנים או חלקי תקופה <em>שכבר נצרכו</em> במנוי שלא בוטל בתוך תקופת ההתרשמות.</li>
 <li>שירותי הקמה, ייעוץ או עבודות מותאמות אישית שכבר בוצעו.</li>
 <li>חשבונות שהושעו או נסגרו עקב הפרת תנאי השימוש (לרבות שימוש לרעה, תוכן אסור או הונאה).</li>
 <li>תוספי צד שלישי שנרכשו דרך ספק חיצוני (Stripe, Paddle, חנויות אינטגרציה וכד') — מדיניות ההחזר שלהם חלה על אותם תשלומים.</li>
 <li>הנחות עבר, קופונים בלתי-חוזרים שצוין במפורש בעמוד הרכישה.</li>
 </ul>
 </section>

 <section id="how-to-request" class="mt-10 space-y-3">
 <h2 class="text-2xl font-semibold text-ink-900">איך מגישים בקשת החזר</h2>
 <p>הדרך המהירה ביותר היא דרך הטפסים שלי. אם אתם מעדיפים בכתב, פנו אלינו:</p>
 <ul class="list-disc ps-6 space-y-2 text-ink-700">
 <li>אימייל חיובים:
 <a href="mailto:billing@formy.co.il" class="text-brand-600 hover:text-brand-800">billing@formy.co.il</a>
 </li>
 <li>תמיכה כללית:
 <a href="mailto:support@formy.co.il" class="text-brand-600 hover:text-brand-800">support@formy.co.il</a>
 </li>
 <li>אתר: <a href="https://formy.co.il" class="text-brand-600 hover:text-brand-800">https://formy.co.il</a></li>
 </ul>
 <p>בבקשה כללו:</p>
 <ul class="list-disc ps-6 space-y-2 text-ink-700">
 <li>שם החשבון והמייל שאיתו נרשמתם.</li>
 <li>מספר חשבונית או מזהה עסקה.</li>
 <li>תאריך ביצוע החיוב והמסלול שעליו חויבתם.</li>
 <li>סיבת הביטול — לא חובה, אבל מאוד עוזר לנו להשתפר.</li>
 </ul>
 <p>
 אנו מאשרים קבלת הבקשה תוך יום עסקים אחד ומסיימים את הטיפול תוך עד 14 ימי עסקים
 (בדרך כלל הרבה לפני). זמן הזיכוי בפועל באמצעי התשלום עשוי להמשך מספר ימים נוספים,
 תלוי בחברת האשראי או בבנק.
 </p>
 <ol class="mt-4 grid gap-3 sm:grid-cols-4">
 <li
 v-for="(step, index) in refundTimeline"
 :key="step.title"
 class="rounded-xl border border-ink-100 bg-white p-4"
 >
 <span class="inline-flex h-7 w-7 items-center justify-center rounded-full bg-brand-50 text-sm font-semibold text-brand-700">
 {{ index + 1 }}
 </span>
 <p class="mt-2 font-semibold text-ink-900">{{ step.title }}</p>
 <p class="mt-1 text-xs leading-5 text-ink-600">{{ step.detail }}</p>
 </li>
 </ol>
 </section>

 <section id="taxes" class="mt-10 space-y-3">
 <h2 class="text-2xl font-semibold text-ink-900">מע"מ ומיסים</h2>
 <p>
 ההחזר המגיע לפי מדיניות זו מוחזר לאמצעי התשלום המקורי. התשלומים מעובדים על
 ידי Paddle, המשמשת כמשווקת של השירות (Merchant of Record), והיא שמפיקה את
 החשבונית ואת מסמך הזיכוי. לקוחות עסקיים אחראים לדיווח ההתאמה ברישומיהם.
 </p>
 </section>

 <section id="changes" class="mt-10 space-y-3">
 <h2 class="text-2xl font-semibold text-ink-900">עדכוני המדיניות</h2>
 <p>
 ייתכן שנעדכן את מדיניות ההחזרים מעת לעת — בדרך כלל כדי להבהיר נוסח, להחמיר
 את ההגנה על הלקוח או להתאים לדין משתנה. שינוי שמצמצם זכויות לקוח יוצג בעמוד
 המחירים ויישלח ללקוחות פעילים באימייל לפחות 30 ימים מראש, ולא יחול על עסקאות
 שכבר בוצעו לפני כניסתו לתוקף.
 </p>
 </section>

 <section id="faq" class="mt-10 space-y-4">
 <h2 class="text-2xl font-semibold text-ink-900">שאלות נפוצות על החזרים וביטול</h2>
 <div
 v-for="item in faqs"
 :key="item.question"
 class="rounded-xl border border-ink-100 bg-white p-5"
 >
 <h3 class="text-lg font-semibold text-ink-900">{{ item.question }}</h3>
 <p class="mt-2 text-ink-700">{{ item.answer }}</p>
 </div>
 </section>

 <section id="related" class="mt-10 space-y-3">
 <h2 class="text-2xl font-semibold text-ink-900">מסמכים קשורים</h2>
 <ul class="list-disc ps-6 space-y-2 text-ink-700">
 <li>
 <NuxtLink :to="{ name: 'pricing' }" class="text-brand-600 hover:text-brand-800">עמוד המחירים</NuxtLink>
 — מסלולים, יכולות ותמחור עדכני.
 </li>
 <li>
 <NuxtLink :to="{ name: 'terms-conditions' }" class="text-brand-600 hover:text-brand-800">תנאי השימוש</NuxtLink>
 — סעיף 8 (ביטול והחזר) משלים מסמך זה.
 </li>
 <li>
 <NuxtLink :to="{ name: 'privacy-policy' }" class="text-brand-600 hover:text-brand-800">מדיניות הפרטיות</NuxtLink>
 — איך מטופלים נתוני חשבון לאחר ביטול.
 </li>
 </ul>
 </section>
 </div>
 </article>
 </div>
</template>

<script setup>
const runtimeConfig = useRuntimeConfig()
const appName = computed(() => runtimeConfig.public.appName || 'Formy')
const seoOrigin = computed(() => String(runtimeConfig.public.appUrl || '').replace(/\/$/, ''))
const canonicalUrl = computed(() => (seoOrigin.value ? `${seoOrigin.value}/refund-policy` : '/refund-policy'))

// Clean H1 for users; keyword-rich <title> for search (brand suffix is appended
// by app.vue's titleTemplate, so we keep seoTitle comfortably under 60 chars).
const pageHeading = 'מדיניות החזר כספי'
const seoTitle = 'מדיניות החזר כספי וביטול מנוי | החזר 14 יום'
const seoDescription = 'מדיניות ההחזרים של Formy: מסלול חינמי ללא כרטיס אשראי, החזר התרשמות מלא בתוך 14 יום על חיוב ראשון במסלול בתשלום, ביטול מנוי בכל עת וטיפול בחיוב כפול.'

const lastUpdatedIso = '2026-09-29'
const lastUpdatedDisplay = '29 בספטמבר 2026'

// Quick-navigation anchors — improve scannability and give crawlers a clear
// on-page structure for the legal document.
const tableOfContents = [
 { id: 'summary', label: 'תקציר מהיר' },
 { id: '14-day-guarantee', label: 'החזר 14 יום במסלול בתשלום' },
 { id: 'refund-matrix', label: 'מתי מגיע החזר ומתי לא' },
 { id: 'consumer-cancellation', label: 'ביטול לפי חוק הגנת הצרכן' },
 { id: 'cancel-anytime', label: 'ביטול מנוי בכל זמן' },
 { id: 'how-to-request', label: 'איך מגישים בקשת החזר' },
 { id: 'faq', label: 'שאלות נפוצות' },
]

// Scannable "refundable vs non-refundable" matrix — a fast visual answer to the
// most common pre-purchase question, mirroring the prose sections below.
const refundMatrix = [
 {
 scenario: 'ביטול מסלול בתשלום בתוך 14 יום מהחיוב הראשון',
 refundable: true,
 detail: 'החזר מלא של החיוב הראשון, מכל סיבה, ללא צורך בהסבר.',
 },
 {
 scenario: 'חיוב כפול על אותו מחזור או רישום',
 refundable: true,
 detail: 'זיכוי מלא של החיוב העודף, ללא שיקול דעת.',
 },
 {
 scenario: 'חידוש אוטומטי לאחר שביטלתם בהטפסים שלי',
 refundable: true,
 detail: 'מבטלים את החיוב ומחזירים את הסכום במלואו.',
 },
 {
 scenario: 'הפסקת שירות מהותית שלא נפתרה תוך 72 שעות מצדנו',
 refundable: true,
 detail: 'החזר מלא בהתאם לתנאי ה-SLA למסלול עסקי.',
 },
 {
 scenario: 'חודשים שכבר נצרכו במנוי שלא בוטל בזמן',
 refundable: false,
 detail: 'תקופה שנוצלה אינה מוחזרת, אלא אם הדין מחייב.',
 },
 {
 scenario: 'שירותי הקמה, ייעוץ או עבודה מותאמת שכבר בוצעו',
 refundable: false,
 detail: 'תמורה עבור עבודה שכבר נמסרה אינה מוחזרת.',
 },
 {
 scenario: 'חשבון שהושעה עקב הפרת תנאי השימוש',
 refundable: false,
 detail: 'שימוש לרעה, תוכן אסור או הונאה אינם מזכים בהחזר.',
 },
]

// Visual step-by-step of what happens after a refund request — sets clear
// expectations and reduces support load.
const refundTimeline = [
 {
 title: 'שולחים בקשה',
 detail: 'דרך הטפסים שלי או במייל ל-billing@formy.co.il עם מזהה העסקה.',
 },
 {
 title: 'מאשרים קבלה',
 detail: 'אישור קבלת הבקשה תוך יום עסקים אחד.',
 },
 {
 title: 'מאשרים את ההחזר',
 detail: 'בדיקה וזיכוי תוך עד 14 ימי עסקים — בדרך כלל הרבה לפני.',
 },
 {
 title: 'הכסף חוזר אליכם',
 detail: 'הזיכוי מופיע באמצעי התשלום תוך מספר ימים נוספים, לפי חברת האשראי.',
 },
]

// Single source of truth for the visible FAQ section AND the FAQPage JSON-LD,
// so the rich result and the on-page copy can never drift apart. Targets the
// high-intent long-tail refund queries users actually search in Hebrew.
const faqs = [
 {
 question: 'כמה זמן לוקח לקבל החזר כספי ב-Formy?',
 answer: 'אנחנו מאשרים קבלת הבקשה תוך יום עסקים אחד ומסיימים את הטיפול תוך עד 14 ימי עסקים — בדרך כלל הרבה לפני. לאחר האישור, זמן הזיכוי בפועל באמצעי התשלום עשוי להימשך עוד מספר ימים, בהתאם לחברת האשראי או לבנק.',
 },
 {
 question: 'האם צריך כרטיס אשראי כדי לנסות את Formy?',
 answer: 'לא. המסלול החינמי זמין ללא כרטיס אשראי וללא הגבלת זמן, ומאפשר לבדוק את יכולות הליבה לפני תשלום ראשון. משדרגים למסלול המתאים רק כשהמכסות או היכולות הנוספות מביאות ערך.',
 },
 {
 question: 'מגיע לי החזר אם אבטל מסלול בתשלום בתוך 14 יום?',
 answer: 'כן. לקוחות שרוכשים לראשונה מסלול בתשלום זכאים להחזר מלא של החיוב הראשון בתוך 14 ימים קלנדריים מיום החיוב, מכל סיבה שהיא וללא צורך בהסבר. במנוי שנתי שבוטל בתוך 14 יום מוחזר הסכום השנתי המלא, כולל חיובים על חברים נוספים מאותה תקופה.',
 },
 {
 question: 'האם מגיע החזר על מנוי שנתי שביטלתי באמצע השנה?',
 answer: 'לאחר תום 14 הימים אנחנו לא מחזירים תשלום על חודשים שכבר נצרכו במנוי שנתי, בכפוף לדין. עם זאת החידוש לשנה הבאה נפסק, והגישה ליכולות המסלול נשמרת עד תום השנה ששולמה. בנסיבות חריגות אפשר לפנות ל-billing@formy.co.il ונבחן את הבקשה בתום לב.',
 },
 {
 question: 'איך מבטלים מנוי בתשלום?',
 answer: 'מבטלים את החידוש האוטומטי בכל רגע ישירות מהטפסים שלי (הגדרות > חיוב). הגישה ליכולות המסלול נשמרת עד תום מחזור החיוב ששולם, ובסיומו החשבון עובר למסלול החינמי — הנתונים, התבניות והטפסים נשמרים. לא יבוצע חיוב נוסף, ואפשר להצטרף מחדש בכל עת.',
 },
 {
 question: 'חויבתי פעמיים או חויבתי אחרי שביטלתי — מה עושים?',
 answer: 'במקרים של חיוב כפול, חידוש אוטומטי שהתבצע למרות ביטול, או חיוב על מסלול שגוי עקב תקלה — אנחנו מזכים את הסכום במלואו, ללא שיקול דעת וללא דרישת הסבר. שלחו לנו תיאור קצר ומספר העסקה, והחיוב יזוכה תוך עד 14 ימי עסקים. אין צורך לפתוח הליך chargeback מול הבנק לפני שניתנה לנו הזדמנות לתקן.',
 },
 {
 question: 'לאן מוחזר הכסף ומי מפיק את מסמך הזיכוי?',
 answer: 'ההחזר המגיע לפי המדיניות בעמוד זה מוחזר לאמצעי התשלום המקורי. Paddle, שמעבדת את התשלומים, מפיקה את מסמך הזיכוי. לקוחות עסקיים אחראים לדיווח ההתאמה ברישומיהם.',
 },
 {
 question: 'מהן זכויות הביטול שלי לפי חוק הגנת הצרכן?',
 answer: 'צרכן ישראלי רשאי לבטל עסקה מתמשכת בתוך 14 ימים מיום ביצועה ולקבל החזר לפי סעיפים 14ג ו-14ה לחוק הגנת הצרכן, התשמ"א-1981. אדם עם מוגבלות, אזרח ותיק או עולה חדש זכאים לבטל בתוך 4 חודשים, ובלבד שההתקשרות כללה שיחה עם נציג. הזכות הרחבה מבין זו לבין החזר ההתרשמות של 14 יום תחול תמיד.',
 },
]

useOpnSeoMeta({
 title: seoTitle,
 description: seoDescription,
 // Anchor the legal page in the site hierarchy so crawlers can surface a
 // breadcrumb chip in result snippets.
 breadcrumbs: [
 { name: pageHeading, url: '/refund-policy' },
 ],
 // FAQPage JSON-LD mirrors the visible "שאלות נפוצות" section for an eligible
 // FAQ rich result on the most-searched refund questions.
 extraJsonLd: computed(() => ({
 '@type': 'FAQPage',
 '@id': `${canonicalUrl.value}#faq`,
 inLanguage: 'he-IL',
 mainEntity: faqs.map((item) => ({
 '@type': 'Question',
 name: item.question,
 acceptedAnswer: { '@type': 'Answer', text: item.answer },
 })),
 })),
})

useHead({
 script: [
 {
 type: 'application/ld+json',
 key: 'refund-policy-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'WebPage',
 '@id': `${canonicalUrl.value}#webpage`,
 url: canonicalUrl.value,
 name: `${seoTitle} | ${appName.value}`,
 description: seoDescription,
 inLanguage: 'he-IL',
 dateModified: lastUpdatedIso,
 isPartOf: seoOrigin.value ? { '@id': `${seoOrigin.value}/#website` } : undefined,
 })),
 },
 ],
})

defineRouteRules({
 swr: 3600,
})
</script>
