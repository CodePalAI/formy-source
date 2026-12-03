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
 האבטחה של המידע שלכם, ושל מי שממלאים את הטפסים שלכם, חשובה לנו. מצאתם חולשת אבטחה
 ב-Formy? נשמח שתדווחו לנו עליה באחריות. בעמוד הזה מוסבר מה המדיניות כוללת, איך
 מדווחים, מה אנחנו מתחייבים לעשות ומה אנחנו מבקשים מכם.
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

 <section id="scope" class="space-y-3">
 <h2 class="text-2xl font-semibold text-ink-900">על מה המדיניות חלה</h2>
 <p>המדיניות חלה על:</p>
 <ul class="list-disc ps-6 space-y-2 text-ink-700">
 <li>אפליקציית Formy בסביבת הייצור וממשקי ה-API הציבוריים שלה.</li>
 <li>טפסים שמתארחים ב-Formy.</li>
 <li>רכיבי החתימה והתיעוד הראייתי, וכלי האימות שאנחנו מפיצים.</li>
 <li>הדומיינים שבבעלות Formy.</li>
 </ul>
 <p>המדיניות לא חלה על:</p>
 <ul class="list-disc ps-6 space-y-2 text-ink-700">
 <li>שירותי צד שלישי, אלא אם הבעיה נובעת מהאופן שבו Formy משתלבת בהם.</li>
 <li>הנדסה חברתית, למשל פישינג נגד עובדים או משתמשים.</li>
 <li>תקיפות פיזיות, ספאם ומתקפות מניעת שירות (DoS).</li>
 <li>דיווחים שאין להם השפעה אבטחתית ממשית.</li>
 </ul>
 </section>

 <section id="data" class="mt-10 space-y-3">
 <h2 class="text-2xl font-semibold text-ink-900">איפה המידע נשמר</h2>
 <ul class="list-disc ps-6 space-y-2 text-ink-700">
 <li v-for="fact in dataFacts" :key="fact">{{ fact }}</li>
 </ul>
 <p>
 אותן עובדות מופיעות
 <NuxtLink to="/about#data" class="text-brand-600 hover:text-brand-800">בדף אודות</NuxtLink>
 וב<NuxtLink to="/privacy-policy" class="text-brand-600 hover:text-brand-800">מדיניות הפרטיות</NuxtLink>,
 שמפרטת גם לאילו שירותים נוספים המידע מועבר.
 </p>
 </section>

 <section id="report" class="mt-10 space-y-3">
 <h2 class="text-2xl font-semibold text-ink-900">איך מדווחים</h2>
 <p>
 שלחו דוא״ל אל
 <a href="mailto:security@formy.co.il" class="text-brand-600 hover:text-brand-800">security@formy.co.il</a>.
 כדי שנוכל לשחזר את הבעיה מהר, צרפו:
 </p>
 <ul class="list-disc ps-6 space-y-2 text-ink-700">
 <li>כתובת העמוד או גרסת הרכיב שנפגע.</li>
 <li>צעדים לשחזור הבעיה.</li>
 <li>ההשפעה האפשרית.</li>
 <li>ראיות, למשל צילומי מסך או בקשות ותגובות.</li>
 <li>האם ניגשתם למידע כלשהו.</li>
 </ul>
 <p>אל תכללו בדיווח מידע אישי מעבר למה שנדרש כדי להבין את הבעיה.</p>
 </section>

 <section id="safe-harbor" class="mt-10 space-y-3">
 <h2 class="text-2xl font-semibold text-ink-900">הגנה על מחקר בתום לב</h2>
 <p>
 אנחנו רואים במחקר בתום לב במסגרת המדיניות הזו מחקר מורשה. לא ננקוט נגדכם הליכים
 משפטיים ולא נבקש מרשויות אכיפת החוק לחקור, כל עוד אתם:
 </p>
 <ul class="list-disc ps-6 space-y-2 text-ink-700">
 <li>נמנעים מפגיעה בפרטיות, מהשמדת מידע, מהשארת גישה מתמשכת, מתנועה לרוחב המערכות ומשיבוש השירות.</li>
 <li>ניגשים רק למינימום המידע שנדרש כדי להדגים את הבעיה.</li>
 <li>עוצרים ומדווחים מיד אם נתקלתם במידע שאינו ציבורי.</li>
 <li>נותנים לנו זמן סביר לחקור ולתקן לפני פרסום פומבי.</li>
 </ul>
 </section>

 <section id="response" class="mt-10 space-y-3">
 <h2 class="text-2xl font-semibold text-ink-900">מה אנחנו מתחייבים לעשות</h2>
 <ul class="list-disc ps-6 space-y-2 text-ink-700">
 <li>אישור ראשוני מאדם, לא ממערכת אוטומטית: תוך 3 ימי עסקים.</li>
 <li>סיווג ראשוני של הדיווח: תוך 10 ימי עסקים.</li>
 <li>עדכוני סטטוס על בעיות שאימתנו: לפחות פעם ב-30 יום.</li>
 </ul>
 <p>משך התיקון תלוי בחומרת הבעיה ובמורכבותה.</p>
 </section>

 <section id="bounty" class="mt-10 space-y-3">
 <h2 class="text-2xl font-semibold text-ink-900">ללא תוכנית תגמולים</h2>
 <p>
 ל-Formy אין תוכנית תגמולים (bug bounty). איננו מתחייבים לתשלום, למתנות או לקרדיט
 פומבי. אם תבקשו, ואם הפרסום יתואם איתנו, נשמח לציין את שמכם.
 </p>
 </section>

 <section id="contact" class="mt-10 space-y-3">
 <h2 class="text-2xl font-semibold text-ink-900">פרטי קשר</h2>
 <ul class="list-disc ps-6 space-y-2 text-ink-700">
 <li>דיווח על חולשות:
 <a href="mailto:security@formy.co.il" class="text-brand-600 hover:text-brand-800">security@formy.co.il</a>
 </li>
 <li>פרטי הקשר בפורמט מכונה:
 <a href="/.well-known/security.txt" class="text-brand-600 hover:text-brand-800" dir="ltr">/.well-known/security.txt</a>
 </li>
 </ul>
 <p>
 המדיניות מתעדכנת מעת לעת. תאריך העדכון האחרון מופיע בראש העמוד.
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
const canonicalUrl = computed(() => (seoOrigin.value ? `${seoOrigin.value}/security-policy` : '/security-policy'))
const pageHeading = 'מדיניות אבטחה ודיווח על חולשות'
const seoTitle = 'מדיניות אבטחה ודיווח על חולשות'
const seoDescription = 'איך מדווחים ל-Formy על חולשת אבטחה, איפה המידע נשמר ואיך הוא מוצפן, הגנה על מחקר בתום לב, יעדי תגובה ופרטי קשר.'

const lastUpdatedIso = '2026-12-01'
const lastUpdatedDisplay = '1 בדצמבר 2026'

// The hosting facts /about ("מידע, אחסון ואבטחה") and /privacy-policy state, in
// the same words as /about, so this page supports what llms.txt cites it for.
const dataFacts = [
 'יישום Formy ומסד הנתונים שלו פועלים בענן Amazon Web Services, באזור us-east-1 בארצות הברית. אין כרגע אפשרות לבחור עבורם אחסון בישראל או באיחוד האירופי.',
 'התעבורה בין הדפדפן ל-Formy מוצפנת ב-TLS 1.2 ומעלה, הנתונים מוצפנים גם במאגרים, וגיבויים אוטומטיים מוצפנים נשמרים 7 ימים.',
 'בדיקות חדירה על ידי צד שלישי אינן מבוצעות כרגע.',
]

const tableOfContents = [
 { id: 'scope', label: 'על מה המדיניות חלה' },
 { id: 'data', label: 'איפה המידע נשמר' },
 { id: 'report', label: 'איך מדווחים' },
 { id: 'safe-harbor', label: 'הגנה על מחקר בתום לב' },
 { id: 'response', label: 'מה אנחנו מתחייבים לעשות' },
 { id: 'bounty', label: 'ללא תוכנית תגמולים' },
 { id: 'contact', label: 'פרטי קשר' },
]

useOpnSeoMeta({
 title: seoTitle,
 description: seoDescription,
 breadcrumbs: [
 { name: 'בית', url: '/' },
 { name: pageHeading, url: '/security-policy' },
 ],
})

useHead({
 script: [
 {
 type: 'application/ld+json',
 key: 'security-policy-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'WebPage',
 '@id': `${canonicalUrl.value}#webpage`,
 url: canonicalUrl.value,
 name: `${seoTitle} | ${appName.value}`,
 description: seoDescription,
 inLanguage: 'he-IL',
 dateModified: lastUpdatedIso,
 publisher: {
 '@type': 'Organization',
 name: appName.value,
 url: seoOrigin.value || undefined,
 email: 'security@formy.co.il',
 },
 isPartOf: seoOrigin.value ? { '@id': `${seoOrigin.value}/#website` } : undefined,
 })),
 },
 ],
})

defineRouteRules({
 swr: 3600
})
</script>
