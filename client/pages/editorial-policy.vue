<template>
 <div>
 <article class="mt-6 flex flex-col">
 <div class="w-full md:max-w-3xl md:mx-auto px-4 md:pt-16 pb-16">
 <header class="mb-8">
 <p class="text-xs font-semibold uppercase tracking-[0.22em] text-ink-500">
 Formy · מדיניות תוכן
 </p>
 <h1 class="mt-3 sm:text-5xl">
 {{ pageHeading }}
 </h1>
 <p class="mt-3 text-sm text-ink-500">
 עודכן לאחרונה: {{ lastUpdatedDisplay }}
 </p>
 <p class="mt-6 text-base leading-7 text-ink-700">
 באתר של Formy (פורמי) יש מדריכים, תבניות, עמודי השוואה ומחשבונים. בעמוד הזה מוסבר מי כותב אותם ומי אחראי להם,
 מתי כתוב בעמוד שהוא אושר, איך כלי AI עוזרים בכתיבה, למה הם קיימים ומה עושים כשמוצאים בהם טעות.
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

 <section id="who" class="space-y-3">
 <h2 class="text-2xl font-semibold text-ink-900">מי כותב</h2>
 <p>
 <NuxtLink to="/authors/tomer-gal" rel="author" class="font-semibold text-brand-600 hover:text-brand-800">תומר גל</NuxtLink>,
 שותף מייסד ו-CTO של {{ appName }}, אחראי לעמודים שחתומים בשמו, וכלי AI עוזרים לו בטיוטות ובמחקר. בעמודים האלה השם
 שלו מקושר לעמוד הכותב שלו. עמודי התוכן שלנו שאינם חתומים בשם של אדם נכתבים בסיוע כלי AI, וכשבדקנו אותם מול המוצר, כתוב בהם מתי. {{ appName }} מופעלת על ידי CodePal, עוסק מורשה בישראל.
 </p>
 <p>
 אנחנו מציגים בעמוד שם של אדם רק אם הוא באמת אחראי לתוכן. לא נמציא כותבים, תארים, בודקים מקצועיים
 או המלצות, וכלי בינה מלאכותית לא מופיע אצלנו ככותב.
 </p>
 </section>

 <section id="how" class="mt-10 space-y-3">
 <h2 class="text-2xl font-semibold text-ink-900">איך התוכן נוצר</h2>
 <p>
 המדריכים, עמודי ההשוואה, התשובות לשאלות נפוצות ותיאורי התבניות של {{ appName }} נכתבים בסיוע כלי AI.
 תבניות שמשתמשים יצרו ופרסמו נכתבו בידי המשתמשים עצמם, ואין בהן שורה שמסבירה איך העמוד נכתב. העובדות נלקחות מהמקורות שמצוטטים בעמוד ומהמוצר עצמו. אנחנו משתמשים בכלים האלה כדי להסביר טוב יותר איך ממלאים, בונים ושולחים טפסים, לא כדי לייצר כמה שיותר עמודים.
 כך אנחנו עובדים בכל עמוד שנכתב או מתעדכן:
 </p>
 <ul class="list-disc ps-6 space-y-2 text-ink-700">
 <li>טענות על {{ appName }}, כמו שמות של הגדרות, מגבלות, מסלולים ומה זמין במוצר, נבדקות לפני הפרסום מול הקוד של המוצר ומול השירות החי, גם הן בסיוע כלי AI. תכונה שלא קיימת, או שכבויה, לא אמורה להופיע כזמינה. מצאתם כזו? כתבו לנו (ראו למטה).</li>
 <li>בעמודים על טפסים ממשלתיים, מסים, זכויות וחתימה דיגיטלית אנחנו מקשרים למקור הרשמי. אם יש פער בין העמוד שלנו לבין המקור הרשמי, המקור הרשמי קובע.</li>
 <li>אנחנו לא מפרסמים דירוגים, ביקורות, ציטוטים או מספרי לקוחות שלא קיבלנו או שאי אפשר לבדוק.</li>
 <li>עמודי השוואה מתארים מוצרים אחרים לפי המידע שהם מפרסמים. מחירים ותכונות משתנים, ולכן כדאי לבדוק גם באתר שלהם.</li>
 <li>התבניות הן טפסים שעובדים: אפשר להעתיק אותן, לערוך ולשלוח. הן נקודת פתיחה, ולא מסמך משפטי שנבדק עבורכם.</li>
 </ul>
 </section>

 <section id="media" class="mt-10 space-y-3">
 <h2 class="text-2xl font-semibold text-ink-900">תמונות וסרטונים</h2>
 <p>
 מסכי המוצר מוצגים באתר רק בצילומי מסך ובהקלטות של {{ appName }} עצמה, עם נתונים בדויים. אנחנו לא מציגים
 הדמיות של המוצר שנוצרו בבינה מלאכותית.
 </p>
 <ul class="list-disc ps-6 space-y-2 text-ink-700">
 <li>תמונות השער של התבניות נוצרות בכלי בינה מלאכותית, וכך גם הסצנות בפתיחה ובסיום של סרטוני התבניות שיש בהם סצנות כאלה. האנשים שמופיעים בהן נוצרו ב-AI: הם לא לקוחות ולא אנשים אמיתיים. בסרטוני ההדרכה אין סצנות כאלה: יש בהם רק כרטיסי כותרת והקלטת המסך.</li>
 <li>הקריינות בסרטונים היא קול סינתטי שנוצר ב-AI. החלק שמראה את {{ appName }} הוא הקלטת מסך אמיתית של המוצר. זה כתוב גם ליד כל סרטון ובתיאור שלו.</li>
 <li>קבצי תמונות השער של התבניות מסומנים כתוצר של בינה מלאכותית גם במטא-דאטה שלהם, בשדה IPTC Digital Source Type, כך שגם מנועי חיפוש וכלים אחרים יכולים לזהות אותם. בתמונות התצוגה של סרטוני ההדרכה אין סימון כזה, כי אין בהן שום דבר שנוצר ב-AI: הן צילום של המוצר או כרטיס כותרת.</li>
 <li>בעמודי התוכן של {{ appName }}, כמו מדריכים, השוואות ותיאורי תבניות, יש שורה קצרה שאומרת איך העמוד נכתב. בעמוד שחתום בשם של תומר גל, היא אומרת שהוא אחראי לעמוד ושכלי AI עזרו בטיוטה ובמחקר. בשאר העמודים, היא אומרת שהעמוד נכתב בסיוע כלי AI. אם העובדות על {{ appName }} נבדקו מול המוצר, או אם תומר אישר את פרסום העמוד, כתוב בה גם מתי.</li>
 </ul>
 </section>

 <section id="approval" class="mt-10 space-y-3">
 <h2 class="text-2xl font-semibold text-ink-900">אחריות ואישורים</h2>
 <p>
 תומר גל אחראי לעמודים שחתומים בשמו, וכלי AI עוזרים לו בטיוטות ובמחקר. כשתומר מאשר עמוד, כתוב בעמוד שהוא אישר אותו ומתי. בלי תיעוד של אישור, לא כתוב בעמוד שהוא אושר.
 </p>
 <p>
 חשוב לדעת מה האחריות והאישור של תומר לא אומרים: הם לא בדיקה של עורך דין, רואה חשבון או איש מקצוע מוסמך אחר. תומר בנה את
 המוצר, ובנושאי מס, זכויות וחוזים המקור הרשמי שמקושר בעמוד קובע. אם עמוד מסוים ייבדק בידי איש מקצוע, נכתוב את
 זה בעמוד עצמו, עם שמו.
 </p>
 <p>
 עד שאיש מקצוע מוסמך יבדוק את מדריכי הבלוג לטפסי מס ולטפסי ביטוח לאומי, הם מסומנים כך שמנועי חיפוש לא יציגו אותם.
 </p>
 <p data-testid="owner-review-step">
 כשתומר עובר על עמוד בעצמו, כתוב בעמוד מתי. גם הבדיקה שלו היא בדיקה של מי שבנה את המוצר, לא
 ייעוץ משפטי או ייעוץ מס.
 </p>
 </section>

 <section id="why" class="mt-10 space-y-3">
 <h2 class="text-2xl font-semibold text-ink-900">למה התוכן קיים</h2>
 <p>
 כל עמוד צריך לעזור למישהו לעשות משהו: למלא טופס, לבנות טופס, לאסוף חתימה או להבין מה נדרש לפני שליחה.
 עמוד שלא עושה את זה, למשל קטגוריה עם תבנית אחת או שתי תבניות כמעט זהות, אנחנו מאחדים עם עמוד אחר או מוציאים
 ממנועי החיפוש.
 </p>
 </section>

 <section id="dates" class="mt-10 space-y-3">
 <h2 class="text-2xl font-semibold text-ink-900">תאריכים ועדכונים</h2>
 <p>
 תאריך הפרסום הוא היום שבו העמוד עלה. את תאריך העדכון משנים רק כשהתוכן עצמו משתנה, ולא כדי שהעמוד ייראה עדכני.
 </p>
 </section>

 <section id="not-advice" class="mt-10 space-y-3">
 <h2 class="text-2xl font-semibold text-ink-900">מה התוכן לא מחליף</h2>
 <p>
 התוכן באתר הוא מידע כללי. הוא לא ייעוץ משפטי, ייעוץ מס או ייעוץ רפואי, ולא מחליף פנייה לרשות המוסמכת או לאיש מקצוע.
 </p>
 </section>

 <section id="corrections" class="mt-10 space-y-3">
 <h2 class="text-2xl font-semibold text-ink-900">מצאתם טעות?</h2>
 <p>
 כתבו לנו לכתובת
 <a href="mailto:support@formy.co.il" class="text-brand-600 hover:text-brand-800">support@formy.co.il</a>
 וציינו את כתובת העמוד ומה לא מדויק. אם יש מקור רשמי שמראה את הנוסח הנכון, צרפו קישור אליו.
 </p>
 <p>
 לעובדות על השירות עצמו, כמו מחירים, מגבלות ואחסון מידע, ראו את
 <NuxtLink to="/about" class="text-brand-600 hover:text-brand-800">עמוד העובדות</NuxtLink>.
 </p>
 </section>
 </div>
 </article>
 </div>
</template>

<script setup>
const runtimeConfig = useRuntimeConfig()
const appName = computed(() => runtimeConfig.public.appName || 'Formy')
const seoOrigin = computed(() => String(runtimeConfig.public.appUrl || '').replace(/\/$/, ''))
const canonicalUrl = computed(() => (seoOrigin.value ? `${seoOrigin.value}/editorial-policy` : '/editorial-policy'))
const pageHeading = 'איך אנחנו כותבים את התוכן באתר'
const seoTitle = 'מדיניות תוכן: מי כותב, איך ולמה'
const seoDescription = 'מי כותב את התוכן ב-Formy ומי אחראי לו, איך משתמשים בבינה מלאכותית, איך מקשרים למקורות רשמיים ומה עושים כשמוצאים טעות.'

const lastUpdatedIso = '2026-12-02'
const lastUpdatedDisplay = '2 בדצמבר 2026'

const tableOfContents = [
 { id: 'who', label: 'מי כותב' },
 { id: 'how', label: 'איך התוכן נוצר' },
 { id: 'media', label: 'תמונות וסרטונים' },
 { id: 'approval', label: 'אחריות ואישורים' },
 { id: 'why', label: 'למה התוכן קיים' },
 { id: 'dates', label: 'תאריכים ועדכונים' },
 { id: 'not-advice', label: 'מה התוכן לא מחליף' },
 { id: 'corrections', label: 'מצאתם טעות?' },
]

useOpnSeoMeta({
 title: seoTitle,
 description: seoDescription,
 breadcrumbs: [
 { name: 'בית', url: '/' },
 { name: pageHeading, url: '/editorial-policy' },
 ],
})

useHead({
 script: [
 {
 type: 'application/ld+json',
 key: 'editorial-policy-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'WebPage',
 '@id': `${canonicalUrl.value}#webpage`,
 url: canonicalUrl.value,
 name: `${seoTitle} | ${appName.value}`,
 description: seoDescription,
 inLanguage: 'he-IL',
 dateModified: lastUpdatedIso,
 publisher: seoOrigin.value
 ? { '@id': `${seoOrigin.value}/#organization` }
 : { '@type': 'Organization', name: appName.value },
 isPartOf: seoOrigin.value ? { '@id': `${seoOrigin.value}/#website` } : undefined,
 })),
 },
 ],
})

defineRouteRules({
 swr: 3600
})
</script>
