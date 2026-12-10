<template>
 <div>
 <article class="legal-document mt-6 flex flex-col">
 <div class="w-full md:max-w-3xl md:mx-auto px-4 md:pt-16 pb-16">
 <header class="mb-8">
 <p class="text-xs font-semibold uppercase tracking-[0.22em] text-ink-500">
 Formy · מסמך משפטי
 </p>
 <h1 class="mt-3 sm:text-5xl">
 {{ pageHeading }}
 </h1>
 <p class="mt-3 text-sm text-ink-500">
 עודכן לאחרונה: <time :datetime="lastUpdatedIso">{{ lastUpdatedDisplay }}</time>
 </p>
 <p class="mt-6 text-base leading-7 text-ink-700">
 ב-Formy אנחנו מאמינים שכלי דיגיטלי טוב הוא כלי שכל אחת ואחד יכולים להשתמש בו —
 ללא קשר למוגבלות, גיל או טכנולוגיה מסייעת. הצהרה זו מסכמת את הצעדים שאנחנו
 נוקטים כדי שהאתר ומערכת בניית הטפסים יהיו נגישים, מה שכבר זמין היום, ואיך אפשר
 לפנות אלינו אם נתקלתם בקושי. אנחנו רואים בנגישות מסע מתמשך, ולא תיבת סימון.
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
 class="inline-flex items-center gap-2 text-brand-600 underline underline-offset-4 hover:text-brand-800"
 >
 {{ item.label }}
 <UIcon name="i-lucide-chevron-left" class="h-4 w-4 shrink-0 ltr-only:rotate-180" aria-hidden="true" />
 </a>
 </li>
 </ul>
 </nav>

 <section id="commitment" class="space-y-3">
 <h2 class="text-2xl font-semibold text-ink-900">המחויבות שלנו</h2>
 <p>
 Formy פועלת לשפר את נגישות שירותיה בהתאם לחוק שוויון זכויות לאנשים עם מוגבלות,
 התשנ"ח-1998, ולתקנות שוויון זכויות לאנשים עם מוגבלות (התאמות נגישות לשירות),
 התשע"ג-2013. יעד הנגישות ההנדסי שלנו הוא <bdi dir="ltr">WCAG 2.1 Level AA</bdi>,
 לצד הדרישות הישראליות החלות ות"י 5568 ברמת AA, כולל ההתאמות הלאומיות.
 ת"י 5568 חלק 1 במהדורת ספטמבר 2023 מבוסס על WCAG 2.0 עם שינויים ותוספות;
 אין לזהות בינו לבין יעד WCAG 2.1. אנחנו מעדיפים HTML סמנטי ומשתמשים ב-ARIA
 כאשר נדרש, ולא רואים בסרגל נגישות חיצוני תחליף להנגשת השירות עצמו.
 </p>
 <p>
 <strong>מצב הבדיקה:</strong> טרם הושלמה בדיקת עמידה מקיפה לכל מסכי המערכת,
 הדפדפנים והטכנולוגיות המסייעות. לכן הצהרה זו מתארת את הפעולות והיכולות הקיימות,
 ואינה מהווה אישור עמידה מלא בת"י 5568 או ב-WCAG 2.1 AA.
 </p>
 </section>

 <section id="scope" class="mt-10 space-y-3">
 <h2 class="text-2xl font-semibold text-ink-900">היקף ההצהרה</h2>
 <p>
 ההצהרה חלה על האתר השיווקי
 <a href="https://formy.co.il" class="text-brand-600 underline underline-offset-4 hover:text-brand-800"><bdi>https://formy.co.il</bdi></a>,
 על תתי-הדומיינים שלו ועל אזורי הניהול והעריכה של מערכת בניית הטפסים. הטפסים
 הציבוריים שמשיבים ממלאים מתוכננים מתוך עקרונות נגישות, אך התוצאה הסופית
 תלויה גם בבעל הטופס — האחריות לתוכן, לסדר השדות ולנוסח השאלות מוטלת עליו.
 </p>
 </section>

 <section id="features" class="mt-10 space-y-3">
 <h2 class="text-2xl font-semibold text-ink-900">אמצעי נגישות באתר</h2>
 <ul class="list-disc ps-6 space-y-2 text-ink-700">
 <li>תכנון לשימוש בדפדפנים מובילים; היקף האימות בפועל מפורט בהמשך.</li>
 <li>שפה ברורה, פונטים קריאים, היררכיית כותרות עקבית וחלוקת תוכן לפסקאות ולרשימות.</li>
 <li>הגדרת עברית וכיוון RTL ברמת המסמך, לצד שימוש במאפייני CSS לוגיים.</li>
 <li>קישור דילוג לתוכן המרכזי, וקישור דילוג לניווט הראשי כאשר הוא מוצג.</li>
 <li>תמיכה בטקסט חלופי (alt) לתמונות ובשמות נגישים לכפתורי אייקון מרכזיים.</li>
 <li>קישורים מתוארים כך שהיעד שלהם ברור גם מחוץ להקשר חזותי.</li>
 <li>צבעי ברירת מחדל ומצבי מיקוד שנבחרו מתוך תשומת לב לניגודיות; התאמות מותג דורשות בדיקה נוספת.</li>
 <li>שימוש ב-HTML סמנטי וב-ARIA ברכיבים מותאמים אישית כגון תפריטים, חלונות קופצים וטאבים.</li>
 <li>הודעות שגיאה מוצגות גם כטקסט בעברית, ולא באמצעות צבע בלבד.</li>
 <li>ממשק רספונסיבי שמותאם למסכים קטנים וגדולים ומכבד חלק מהגדרות מערכת ההפעלה.</li>
 <li>כיבוד העדפת המשתמש להפחתת תנועה (<code>prefers-reduced-motion</code>): אנימציות מתעדנות או נכבות.</li>
 </ul>
 </section>

 <section id="navigation" class="mt-10 space-y-3">
 <h2 class="text-2xl font-semibold text-ink-900">ניווט במקלדת ובטכנולוגיות מסייעות</h2>
 <ul class="list-disc ps-6 space-y-2 text-ink-700">
 <li>רכיבים מרכזיים וטפסים ציבוריים תומכים בניווט באמצעות <kbd>Tab</kbd> להתקדמות,
 <kbd>Shift</kbd>+<kbd>Tab</kbd> לחזרה, <kbd>Enter</kbd> או <kbd>Space</kbd> להפעלה.</li>
 <li>סימון מיקוד משותף בעל מתאר של שני פיקסלים; בדיקת ניגודיות והסתרה בכל ערכת עיצוב עדיין נדרשת.</li>
 <li>רכיבי קלט מרכזיים משתמשים בתוויות <code>label</code> שמקושרות לשדה.</li>
 <li>חלונות מודאליים מרכזיים מנהלים את המיקוד וניתנים לסגירה במקש <kbd>Esc</kbd>.</li>
 <li>אין עדיין תיעוד בדיקה מלא עם קוראי המסך המפורטים במטריצה להלן.</li>
 </ul>
 </section>

 <section id="display" class="mt-10 space-y-3">
 <h2 class="text-2xl font-semibold text-ink-900">שינוי תצוגה והתאמות אישיות</h2>
 <ul class="list-disc ps-6 space-y-2 text-ink-700">
 <li>הגדלה והקטנה של התצוגה באמצעות <kbd>Ctrl</kbd>/<kbd>Cmd</kbd>+<kbd>+</kbd> או <kbd>-</kbd>,
 או באמצעות גלגלת העכבר עם <kbd>Ctrl</kbd>/<kbd>Cmd</kbd>.</li>
 <li>הפריסה מגיבה להגדלת תצוגה; בדיקת 200% מלאה לכל המסכים היא חלק מתוכנית הבדיקות.</li>
 <li>תמיכה במצב כהה ובמצב בהיר, בהתאם להגדרת מערכת ההפעלה או לבחירה ידנית.</li>
 </ul>
 </section>

 <section id="testing" class="mt-10 space-y-3">
 <h2 class="text-2xl font-semibold text-ink-900">סביבות בדיקה ומצב האימות</h2>
 <p>
 בדיקות קוד ובדיקות אוטומטיות מסייעות לאתר חלק מהליקויים, אך אינן בדיקת תאימות מלאה.
 הסביבות להלן הן תוכנית הבדיקה הידנית, ולא רשימת סביבות שקיבלו אישור עמידה.
 </p>
 <table class="w-full table-fixed border-collapse text-start text-sm">
 <caption class="pb-3 text-start font-medium">מטריצת בדיקה ידנית — ממתינה להשלמה</caption>
 <thead>
 <tr class="border-b border-ink-200">
 <th scope="col" class="p-2 text-start">דפדפן ומערכת</th>
 <th scope="col" class="p-2 text-start">קורא מסך</th>
 <th scope="col" class="p-2 text-start">מצב</th>
 </tr>
 </thead>
 <tbody>
 <tr v-for="environment in testEnvironments" :key="environment.browser" class="border-b border-ink-100">
 <th scope="row" class="break-words p-2 text-start font-normal"><bdi>{{ environment.browser }}</bdi></th>
 <td class="break-words p-2"><bdi>{{ environment.reader }}</bdi></td>
 <td class="p-2">טרם תועד אימות מלא</td>
 </tr>
 </tbody>
 </table>
 </section>

 <section id="documents" class="mt-10 space-y-3">
 <h2 class="text-2xl font-semibold text-ink-900">מסמכים להורדה ומדיה</h2>
 <p>
 מסמכים דיגיטליים להורדה, ובהם PDF, DOCX ו-XLSX, דורשים בדיקה נפרדת לפי ת"י 5568
 חלק 2 ככל שהוא חל. מסמכים וטפסים המיועדים למילוי אינטראקטיבי נבחנים לפי חלק 1.
 יצירת קובץ במערכת אינה אישור לנגישותו: סדר הקריאה, תגיות, כותרות, טבלאות ותיאורים
 חלופיים של קבצים שהועלו או הופקו טרם אומתו באופן מקיף.
 </p>
 <p>
 בבדיקת הקובץ "יומן עבודה יומי - דף ריק להדפסה" לא נמצאו הגדרת שפה ומבנה תגיות
 במסמך ה-PDF. נגישות הקובץ לקריאה דיגיטלית טעונה השלמה; אפשר לפנות אלינו לבקשת חלופה.
 גם קיום תגיות בקבצים אחרים אינו מחליף בדיקה של סדר הקריאה והתוכן.
 </p>
 <p>
 אם מסמך או תוכן מדיה אינם נגישים לכם, אפשר לבקש חלופה נגישה באמצעות
 <a href="#contact" class="text-brand-600 underline underline-offset-4">ערוצי הפנייה בנושא נגישות</a>.
 אין אנו מציגים עצם קיומו של עמוד HTML כהוכחה שהוא חלופה שוות ערך למסמך.
 </p>
 </section>

 <section id="limitations" class="mt-10 space-y-3">
 <h2 class="text-2xl font-semibold text-ink-900">סייגים ידועים</h2>
 <p>
 טרם הושלמו בדיקות ידניות לכל זרימות העריכה והמילוי, קוראי המסך, הגדלת טקסט ל-200%,
 ערכות הצבעים, רכיבי CAPTCHA, תוכן מדיה ומסמכים להורדה. גם שימוש ברכיבי הבסיס
 אינו מאמת את כל מצבי השגיאה, החלונות והניווט בכל מסך.
 ייתכנו פערים נוספים בתוכן צד שלישי, בגרסאות בטא ובטפסים שעוצבו על ידי לקוחות.
 נשמח לקבל דיווח כדי שנוכל לשחזר את הבעיה ולהעדיף את הטיפול בה.
 </p>
 <p>אין כאן טענה לפטור משפטי. כל פטור, אם חל, מחייב בירור, תיעוד ופרסום מתאימים.</p>
 </section>

 <section id="forms-by-customers" class="mt-10 space-y-3">
 <h2 class="text-2xl font-semibold text-ink-900">טפסים שיוצרים לקוחות שלנו</h2>
 <p>
 התשתית של Formy מספקת בסיס נגישות הכולל עברית ו-RTL, תוויות לרכיבי קלט מרכזיים,
 הודעות שגיאה בטקסט ודפוסי ניווט במקלדת. יחד עם זאת, האחריות לניסוח שאלות בשפה ברורה, לסדר
 לוגי, לשימוש בתמונות עם תיאור חלופי ולקיום הצהרת נגישות לטופס עצמו מוטלת על
 בעל הטופס. גם שימוש בברירות המחדל של Formy אינו מחליף בדיקה של הטופס הסופי
 בהקשר שבו הוא מפורסם. להרחבה על בסיס הנגישות של הטפסים ראו את עמוד
 <NuxtLink to="/features/accessibility" class="text-brand-600 underline underline-offset-4 hover:text-brand-800">טפסים נגישים בעברית לפי תקן ישראלי 5568</NuxtLink>.
 </p>
 </section>

 <section id="physical-access" class="mt-10 space-y-3">
 <h2 class="text-2xl font-semibold text-ink-900">הסדרי נגישות בשירות ובקבלת קהל</h2>
 <p>
 פרטים מאומתים על קבלת קהל, סניפים, חניה, כניסות נגישות, שירותים נגישים ומערכות
 עזר לשמיעה טרם פורסמו בדף זה. אין בכך הצהרה שאין קבלת קהל או שהמקומות נגישים.
 לבירור הסדרי שירות או לבקשת התאמה, פנו אלינו בערוצים המפורטים להלן וציינו את
 השירות או המקום הרלוונטי.
 </p>
 </section>

 <section id="faq" class="mt-10 space-y-4">
 <h2 class="text-2xl font-semibold text-ink-900">שאלות נפוצות על נגישות</h2>
 <div
 v-for="item in faqs"
 :key="item.question"
 class="rounded-xl border border-ink-100 bg-white p-5"
 >
 <h3 class="text-lg font-semibold text-ink-900">{{ item.question }}</h3>
 <p class="mt-2 text-ink-700">{{ item.answer }}</p>
 </div>
 </section>

 <section id="contact" class="mt-10 space-y-3">
 <h2 class="text-2xl font-semibold text-ink-900">נתקלתם בקושי? נשמח לשמוע</h2>
 <p>
 אם נתקלתם ברכיב שאינו נגיש, או שיש לכם הצעות לשיפור — אנא פנו אלינו ונחזור
 אליכם בהקדם. אפשר גם לבקש דרך חלופית לקבלת השירות או המסמך.
 </p>
 <UButton
 type="button"
 class="min-h-11 whitespace-normal"
 data-testid="accessibility-report"
 @click="reportAccessibilityIssue"
 >
 דיווח על בעיית נגישות
 </UButton>
 <p class="text-sm">
 הכפתור פותח את טופס התמיכה הקיים עם נוסח פנייה בנושא נגישות. הטופס מציג שגיאות
 ומספר אסמכתה לאחר קבלת הפנייה; פתיחת הטופס אינה שולחת מידע. אפשר לפנות גם
 בדוא"ל או בהודעת WhatsApp, ללא מילוי הטופס.
 </p>
 <ul class="list-disc ps-6 space-y-2 text-ink-700">
 <li>איש קשר לפניות נגישות באתר — צוות התמיכה של Formy:
 <a :href="supportEmailHref" class="text-brand-600 underline underline-offset-4"><bdi>{{ supportEmail }}</bdi></a>
 </li>
 <li>
 <a :href="whatsappHref" class="text-brand-600 underline underline-offset-4">פנייה בכתב באמצעות <bdi>WhatsApp</bdi></a>
 </li>
 </ul>
 <p>
 פרטי מינוי של רכז/ת נגישות, ככל שנדרש לפי דין, טרם אומתו לפרסום כאן.
 פרטי צוות התמיכה הם ערוץ פנייה פעיל באתר ואינם מציגים מינוי כזה.
 </p>
 <p>
 כדי לסייע בשחזור אפשר לציין את העמוד או המסמך, תיאור הקושי, סוג המכשיר והדפדפן
 והטכנולוגיה המסייעת. אל תשלחו סיסמאות, קישורי חתימה פרטיים או מידע רפואי.
 ניתן לבקש חלופה נגישה גם בלי למסור פרטים טכניים. הפנייה אינה גורעת מזכויותיכם.
 </p>
 </section>

 <section id="updates" class="mt-10 space-y-3">
 <h2 class="text-2xl font-semibold text-ink-900">עדכון ההצהרה</h2>
 <p>
 הצהרה זו מתעדכנת מעת לעת, בדרך כלל לאחר שינויים מהותיים במערכת או בעקבות
 בדיקות נגישות תקופתיות. תאריך העדכון האחרון מופיע בראש העמוד.
 </p>
 </section>
 </div>
 </article>
 </div>
</template>

<script setup>
import opnformConfig from '~/opnform.config.js'

const runtimeConfig = useRuntimeConfig()
const support = useSupport()
const supportEmailHref = opnformConfig.links.support_email
const supportEmail = supportEmailHref.replace(/^mailto:/, '')
const whatsappHref = opnformConfig.links.whatsapp

function reportAccessibilityIssue() {
 support.open({
 topic: 'support',
 message: 'פנייה בנושא נגישות\nהעמוד או המסמך (ללא מידע פרטי):\nתיאור הקושי או ההתאמה המבוקשת:\nדרך מועדפת לחזרה אליי:',
 })
}

const appName = computed(() => runtimeConfig.public.appName || 'Formy')
const seoOrigin = computed(() => String(runtimeConfig.public.appUrl || '').replace(/\/$/, ''))
const canonicalUrl = computed(() => (seoOrigin.value ? `${seoOrigin.value}/accessibility-statement` : '/accessibility-statement'))
// Clean H1 for users; keyword-rich <title> for search (brand suffix is
// appended by app.vue's titleTemplate, so we keep this under 60 chars).
const pageHeading = 'הצהרת נגישות'
const seoTitle = 'הצהרת נגישות | פעולות, סייגים ויצירת קשר'
const seoDescription = 'הצהרת הנגישות של Formy: יעד הנגישות, היכולות הקיימות, מגבלות ובדיקות שטרם הושלמו, מסמכים וערוצי דיווח על קשיי נגישות.'

// ISO date for JSON-LD; display string is localized for users.
const lastUpdatedIso = '2026-09-23'
const lastUpdatedDisplay = '23 בספטמבר 2026'
const testEnvironments = [
 { browser: 'Chrome / Windows', reader: 'NVDA' },
 { browser: 'Firefox / Windows', reader: 'NVDA' },
 { browser: 'Edge / Windows', reader: 'JAWS' },
 { browser: 'Safari / macOS, iOS', reader: 'VoiceOver' },
]

// Quick-navigation anchors — also improve UX for keyboard + screen-reader users.
const tableOfContents = [
 { id: 'commitment', label: 'המחויבות שלנו' },
 { id: 'features', label: 'אמצעי נגישות באתר' },
 { id: 'navigation', label: 'ניווט במקלדת ובטכנולוגיות מסייעות' },
 { id: 'display', label: 'שינוי תצוגה והתאמות' },
 { id: 'testing', label: 'סביבות בדיקה ומצב האימות' },
 { id: 'documents', label: 'מסמכים ומדיה' },
 { id: 'limitations', label: 'סייגים ידועים' },
 { id: 'physical-access', label: 'נגישות בשירות ובקבלת קהל' },
 { id: 'faq', label: 'שאלות נפוצות' },
 { id: 'contact', label: 'דיווח ובקשת התאמות' },
]

// Single source of truth for the visible FAQ section AND the FAQPage JSON-LD,
// so the rich result and the on-page copy can never drift apart.
const faqs = [
 {
 question: 'לאיזה תקן Formy מכוונת?',
 answer: 'יעד ההנדסה הוא WCAG 2.1 AA לצד הדרישות הישראליות והתוספות הלאומיות של ת״י 5568. חלק 1 של התקן הישראלי מבוסס על WCAG 2.0; חלק 2 עוסק במסמכים להורדה שאינם אינטראקטיביים. טרם הושלמה בדיקת עמידה מקיפה, ולכן אין לראות בהצהרה זו אישור עמידה מלא.',
 },
 {
 question: 'האם אפשר להשתמש ב-Formy עם מקלדת בלבד?',
 answer: 'טפסים ציבוריים ורכיבים מרכזיים תומכים ב-Tab, Shift+Tab, Enter ורווח. אנחנו משלימים כעת בדיקה שיטתית של כל מסכי העריכה ומתקנים פערים בסימון מיקוד ובסדר הניווט.',
 },
 {
 question: 'האם קיימת תמיכה בקוראי מסך?',
 answer: 'Formy משתמשת ב-HTML סמנטי וב-ARIA כדי לתמוך בטכנולוגיות מסייעות. מטריצת הבדיקות הידניות עם NVDA, JAWS ו-VoiceOver עדיין ממתינה להשלמה ואינה אישור תמיכה בכל שילוב.',
 },
 {
 question: 'האם הטפסים שאני בונה ב-Formy יוצאים נגישים?',
 answer: 'Formy מספקת בסיס נגישות, אך אינה יכולה להבטיח אוטומטית שהטופס הסופי עומד בתקן. התוכן, סדר השדות, תיאורי התמונות, צבעי המותג ואופן ההטמעה משפיעים על התוצאה ודורשים בדיקה לפני הפרסום.',
 },
 {
 question: 'מצאתי רכיב שאינו נגיש — איך מדווחים?',
 answer: `אפשר לפתוח את טופס הדיווח בנושא נגישות, לכתוב לצוות התמיכה בכתובת ${supportEmail}, או לפנות ב-WhatsApp. אפשר לציין את העמוד ותיאור הקושי, ללא סיסמאות או מידע פרטי, ולבקש דרך חלופית לקבלת השירות.`,
 },
 {
 question: 'באיזו תדירות ההצהרה מתעדכנת?',
 answer: 'ההצהרה מתעדכנת לאחר שינויים מהותיים במערכת ובעקבות בדיקות נגישות תקופתיות. תאריך העדכון האחרון מופיע בראש העמוד.',
 },
]

useOpnSeoMeta({
 title: seoTitle,
 description: seoDescription,
 // Anchor the legal page in the site hierarchy so crawlers surface a
 // breadcrumb chip in result snippets.
 breadcrumbs: [
 { name: 'בית', url: '/' },
 { name: pageHeading, url: '/accessibility-statement' },
 ],
 // Keep machine-readable questions synchronized with the visible FAQ section.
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
 key: 'accessibility-statement-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'WebPage',
 '@id': `${canonicalUrl.value}#webpage`,
 url: canonicalUrl.value,
 name: `${seoTitle} | ${appName.value}`,
 description: seoDescription,
 inLanguage: 'he-IL',
 dateModified: lastUpdatedIso,
 accessibilitySummary: 'Formy מתוכננת לתמוך בעקרונות WCAG 2.1 AA ות״י 5568. קיימים עברית ו-RTL ברמת המסמך, מבנה סמנטי, דפוסי מקלדת והפחתת תנועה; בדיקת עמידה מקיפה ומטריצת קוראי מסך עדיין בתהליך.',
 accessibilityFeature: [
 'structuralNavigation',
 'tableOfContents',
 'readingOrder',
 'ARIA',
 ],
 accessibilityAPI: 'ARIA',
 about: {
 '@type': 'Thing',
 name: 'נגישות אתרי אינטרנט לפי תקן ישראלי 5568',
 },
 publisher: {
 '@type': 'Organization',
 name: appName.value,
 url: seoOrigin.value || undefined,
 email: supportEmail,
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
