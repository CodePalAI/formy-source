<template>
 <div dir="rtl" class="min-h-full bg-surface text-ink-800">
 <!-- Hero -->
 <section
 class="relative overflow-hidden border-b border-ink-100 bg-gradient-to-b from-white to-surface-sunken/70 px-5 py-14 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="wh-hero-heading"
 >
 <div class="mx-auto grid max-w-7xl items-center gap-10 lg:grid-cols-12 lg:gap-14">
 <div class="lg:col-span-7 min-w-0">
 <nav aria-label="פירורי לחם" class="mb-6 text-sm text-ink-500">
 <ol class="flex flex-wrap items-center gap-2">
 <li><NuxtLink to="/" class="hover:text-brand-700">בית</NuxtLink></li>
 <li aria-hidden="true">/</li>
 <li><NuxtLink :to="{ name: 'features' }" class="hover:text-brand-700">יכולות</NuxtLink></li>
 <li aria-hidden="true">/</li>
 <li aria-current="page" class="font-semibold text-ink-700">Webhooks לטפסים</li>
 </ol>
 </nav>
 <p class="text-sm font-semibold text-brand-700">
 יכולות Formy · Webhooks לטפסים
 </p>
 <h1
 id="wh-hero-heading"
 class="mt-4 text-3xl font-bold text-ink-950 sm:text-5xl lg:text-6xl lg:leading-tight"
 >
 Webhook לטופס: שליחת תוצאות בזמן אמת ל-CRM, ל-ERP ולשרת הפנימי &mdash; בעברית, עם חתימה מאומתת
 </h1>
 <p class="mt-6 max-w-2xl text-lg leading-8 text-ink-700 sm:text-xl sm:leading-9">
 לכל טופס Formy יש <strong>Webhook מובנה</strong> שמעביר כל הגשה ב-HTTP POST עם <span class="font-semibold">JSON מסודר</span> לכתובת שלכם. חתימת HMAC SHA-256 לאימות מקור, עד 8 ניסיונות מסירה אוטומטיים לאורך 24 שעות, מייל כשמשלוח נכשל והיסטוריית משלוחים לכל Webhook &mdash; הכל בעברית, בלי כתיבת שורת קוד בצד Formy.
 </p>
 <div class="mt-8 flex flex-wrap items-center gap-3">
 <NuxtLink
 :to="primaryCta.to"
 class="inline-flex min-h-12 items-center justify-center gap-2 rounded-lg bg-brand-gradient-strong px-6 py-3 text-base font-bold text-white shadow-glow-brand t-fast hover:brightness-105"
 >
 {{ primaryCta.label }}
 <UIcon name="i-lucide-arrow-left" class="h-4 w-4" aria-hidden="true" />
 </NuxtLink>
 <NuxtLink
 :to="{ name: 'integrations', state: { ref: 'features_webhooks' } }"
 class="inline-flex min-h-12 items-center justify-center rounded-lg border border-ink-200 bg-white px-6 py-3 text-base font-semibold text-ink-800 t-fast hover:border-brand-300 hover:bg-brand-50/70 hover:no-underline"
 >
 כל האינטגרציות
 </NuxtLink>
 </div>
 <ul class="mt-8 flex flex-wrap gap-2" aria-label="הוכחות אמינות">
 <li
 v-for="proof in heroProof"
 :key="proof"
 class="rounded-full border border-ink-100 bg-white px-3 py-1.5 text-xs font-medium text-ink-600"
 >
 {{ proof }}
 </li>
 </ul>
 <OwnerReviewNote class="mt-6 max-w-2xl text-sm leading-6 text-ink-600" />
 <PageUpdatedNote :date="lastUpdatedIso" class="mt-4 text-sm leading-6 text-ink-500" />
 </div>
 <div class="lg:col-span-5 min-w-0">
 <figure class="overflow-hidden rounded-lg border border-ink-100 bg-ink-950 shadow-pop">
 <figcaption class="flex items-center justify-between border-b border-white/10 px-4 py-2 text-xs font-mono text-white/70">
 <span>POST · application/json</span>
 <span class="rounded-full bg-emerald-500/20 px-2 py-0.5 text-emerald-300">200 OK</span>
 </figcaption>
 <pre tabindex="0" role="group" aria-label="קטע קוד, ניתן לגלילה" class="overflow-x-auto px-4 py-4 text-[12px] leading-6 text-white" dir="ltr"><code>POST /hooks/formy HTTP/1.1
Host: api.your-crm.co.il
Content-Type: application/json
User-Agent: Formy-Webhooks/1.0
X-Formy-Event: form.submission.created
X-Formy-Delivery: 9b2f6c1e-…-4d7a
X-Formy-Signature: t=1716552000,v1=2a7e…d41

{
  "form_id": 1842,
  "form_title": "טופס יצירת קשר",
  "form_slug": "contact-he",
  "submission_id": 50213,
  "data": {
    "5b1e2c4a-…": {
      "value": "ישראל ישראלי",
      "name": "שם מלא",
      "type": "text"
    },
    "8d03f7a2-…": {
      "value": "israel@example.co.il",
      "name": "אימייל",
      "type": "email"
    },
    "c47a91be-…": {
      "value": "+972501234567",
      "name": "טלפון",
      "type": "phone_number"
    }
  },
  "attribution": {
    "utm_source": "google",
    "utm_medium": "cpc",
    "utm_campaign": "leads-il"
  }
}</code></pre>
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

 <!-- Overview -->
 <section
 id="overview"
 class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="wh-overview-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">למה Webhook ב-Formy</p>
 <h2 id="wh-overview-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 שילוב טופס במערכת שלכם, בלי "מעבירים את הליד למייל ומקלידים מחדש"
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 רוב הטפסים בישראל שולחים תוצאה למייל ומשם מישהו מעתיק ידנית ל-CRM. זה איטי, יקר ושובר את ה-SLA לליד חם. <strong>Webhook</strong> הוא צינור בזמן אמת: ברגע שלקוח לוחץ "שליחה", Formy שולחת בקשת HTTP POST עם JSON מובנה לשרת שלכם, ל-CRM, ל-ERP או לכל אוטומציה ב-Make / Zapier / n8n &mdash; בדרך כלל תוך שניות, ובלי תלות באדם.
 </p>
 </div>
 <ul class="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
 <li
 v-for="value in valueProps"
 :key="value.title"
 class="min-w-0 rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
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

 <!-- Payload spec -->
 <section
 id="payload"
 class="bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="wh-payload-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">מבנה ה-Payload</p>
 <h2 id="wh-payload-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 JSON מסודר, יציב לאורך זמן ועם מזהי שדות קבועים
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 כל אירוע Webhook נשלח עם <code class="rounded bg-white px-1.5 py-0.5 text-sm font-mono text-brand-700" dir="ltr">Content-Type: application/json</code> בקידוד UTF-8, ועברית נשלחת כמו שהיא ולא כרצף של תווי escape. שדה חדש שנוסיף בעתיד יתווסף בלי לשנות את הקיימים, כך שהקוד שלכם לא נשבר. כל תשובה ממופה לפי המזהה הקבוע של השאלה, לצד נוסח השאלה וסוג השדה.
 </p>
 </div>
 <div class="mt-10 grid gap-6 lg:grid-cols-12 lg:gap-10">
 <div class="lg:col-span-7 min-w-0">
 <div class="overflow-hidden rounded-lg border border-ink-100 bg-white">
				<table class="min-w-full divide-y divide-ink-100 text-start [&_th]:text-start text-sm">
 <thead class="bg-ink-50/70">
 <tr>
 <th scope="col" class="px-4 py-3 font-bold text-ink-950">שדה</th>
 <th scope="col" class="px-4 py-3 font-bold text-ink-950">סוג</th>
 <th scope="col" class="px-4 py-3 font-bold text-ink-950">תיאור</th>
 </tr>
 </thead>
 <tbody class="divide-y divide-ink-100">
 <tr v-for="field in payloadFields" :key="field.name">
 <th scope="row" class="px-4 py-3 font-mono text-xs font-semibold text-brand-700" dir="ltr">{{ field.name }}</th>
 <td class="px-4 py-3 font-mono text-xs text-ink-600" dir="ltr">{{ field.type }}</td>
 <td class="px-4 py-3 text-ink-700">{{ field.description }}</td>
 </tr>
 </tbody>
 </table>
 </div>
 </div>
 <div class="lg:col-span-5 min-w-0">
 <div class="space-y-4">
 <article
 v-for="header in payloadHeaders"
 :key="header.name"
 class="rounded-lg border border-ink-100 bg-white p-5 shadow-sm"
 >
 <h3 class="font-mono text-sm font-bold text-brand-700" dir="ltr">{{ header.name }}</h3>
 <p class="mt-2 text-sm leading-6 text-ink-600">{{ header.description }}</p>
 </article>
 </div>
 </div>
 </div>
 </div>
 </section>

 <!-- Events -->
 <section
 id="events"
 class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="wh-events-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">סוגי אירועים</p>
 <h2 id="wh-events-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 תגובה חדשה ותגובה שנערכה &mdash; באותו מבנה JSON
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 ה-Webhook נשלח כשממלא שולח את הטופס, ושוב כשתגובה שכבר נשלחה משתנה. שני האירועים מגיעים לאותה כתובת ובאותו מבנה, והכותרת <code class="rounded bg-ink-50 px-1.5 py-0.5 text-sm font-mono text-brand-700" dir="ltr">X-Formy-Event</code> אומרת איזה מהם הגיע. תגובות חלקיות שעוד לא נשלחו לא מפעילות את ה-Webhook.
 </p>
 </div>
 <ul class="mt-10 grid gap-5 sm:grid-cols-2">
 <li
 v-for="event in webhookEvents"
 :key="event.name"
 class="min-w-0 rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
 >
 <h3 class="font-mono text-sm font-bold text-brand-700" dir="ltr">{{ event.name }}</h3>
 <p class="mt-3 text-base font-bold text-ink-950">{{ event.title }}</p>
 <p class="mt-2 text-sm leading-6 text-ink-600">{{ event.description }}</p>
 </li>
 </ul>
 </div>
 </section>

 <!-- Security -->
 <section
 id="security"
 class="bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="wh-security-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="grid gap-10 lg:grid-cols-12 lg:gap-14">
 <div class="lg:col-span-5 min-w-0">
 <p class="text-sm font-semibold text-brand-700">אבטחה ואימות מקור</p>
 <h2 id="wh-security-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 חתימת HMAC SHA-256 לכל בקשה &mdash; כדי שלא יזייפו לכם לידים
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 כשקובעים סוד בהגדרות המתקדמות של ה-Webhook, כל בקשה נחתמת ב-HMAC SHA-256 על גוף הבקשה יחד עם חותמת זמן. הסוד עצמו אף פעם לא נשלח בבקשה. ה-Endpoint שלכם מחשב חתימה זהה ומשווה לפני שהוא מקבל את הליד. אם החותמת ישנה (יותר מ-5 דקות) או החתימה לא תואמת &mdash; דוחים את הבקשה. כך שום צד שלישי לא יכול לזייף הגשת טופס ולהזרים אליכם לידים מזויפים.
 </p>
 <p class="mt-4 text-base leading-7 text-ink-600">
 לצוות הפיתוח: כל הכותרות, השדות שבגוף הבקשה, לוח הזמנים של הניסיונות החוזרים וערכי בדיקה לאימות החתימה מפורטים ב<NuxtLink to="/developers/webhooks" class="font-semibold text-brand-700 underline underline-offset-4">תיעוד ה-Webhooks למפתחים</NuxtLink> (באנגלית).
 </p>
 <figure class="mt-8">
 <picture>
 <CaptureSources
 :jpg="settingsShot.jpg"
 :webp="settingsShot.webp"
 sizes="(min-width: 1360px) 501px, (min-width: 1024px) calc(41.67vw - 66px), calc(100vw - 2.5rem)"
 />
 <img
 :src="publicAssetUrl(settingsShot.jpg)"
 :alt="settingsShot.alt"
 width="1200"
 height="894"
 class="h-auto w-full rounded-lg border border-ink-100 bg-white shadow-sm"
 loading="lazy"
 decoding="async"
 >
 </picture>
 <figcaption class="mt-3 text-sm leading-6 text-ink-600">{{ settingsShot.caption }}</figcaption>
 </figure>
 </div>
 <div class="lg:col-span-7 min-w-0">
 <div class="overflow-hidden rounded-lg border border-ink-100 bg-ink-950 shadow-sm">
 <div class="flex items-center justify-between border-b border-white/10 px-4 py-2 text-xs font-mono text-white/70">
 <span>verify.ts · Node.js</span>
 <span class="rounded-full bg-brand-500/20 px-2 py-0.5 text-brand-200">חתימת HMAC SHA-256</span>
 </div>
 <pre tabindex="0" role="group" aria-label="קטע קוד, ניתן לגלילה" class="overflow-x-auto px-4 py-4 text-[12px] leading-6 text-white" dir="ltr"><code>import crypto from 'node:crypto'

export function verifyFormyWebhook(req, secret) {
  // "t=1716552000,v1=2a7e…d41"
  const header = req.headers['x-formy-signature'] ?? ''
  const parts = Object.fromEntries(header.split(',').map((p) => p.split('=', 2)))

  // 1. Reject a missing timestamp, or one older than 5 minutes (replay)
  const age = Math.abs(Date.now() / 1000 - Number(parts.t))
  if (!Number.isFinite(age) || age > 300) return false

  // 2. HMAC over "t." + the raw body, exactly as received
  const expected = crypto
    .createHmac('sha256', secret)
    .update(`${parts.t}.`)
    .update(req.rawBody)
    .digest()

  // 3. Constant-time compare (timingSafeEqual throws on unequal lengths)
  const sent = Buffer.from(parts.v1 ?? '', 'hex')
  if (sent.length !== expected.length) return false
  return crypto.timingSafeEqual(sent, expected)
}</code></pre>
 </div>
 </div>
 </div>
 <ul class="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
 <li
 v-for="security in securityPoints"
 :key="security.title"
 class="min-w-0 rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
 >
 <div :class="['inline-flex h-10 w-10 items-center justify-center rounded-md', security.accentClass]" aria-hidden="true">
 <UIcon :name="security.icon" class="h-5 w-5" />
 </div>
 <h3 class="mt-4 text-lg font-bold text-ink-950">{{ security.title }}</h3>
 <p class="mt-2 text-sm leading-6 text-ink-600">{{ security.description }}</p>
 </li>
 </ul>
 </div>
 </section>

 <!-- Reliability -->
 <section
 id="reliability"
 class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="wh-reliability-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">אמינות וניסיונות חוזרים</p>
 <h2 id="wh-reliability-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 לא מאבדים ליד גם אם השרת שלכם נפל באמצע
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 אם ה-Endpoint שלכם לא זמין, לא ענה תוך 10 שניות, או החזיר <code class="rounded bg-ink-50 px-1.5 py-0.5 text-sm font-mono text-brand-700" dir="ltr">5xx</code>, 408, 425 או 429 &mdash; Formy מנסה שוב, ברווחים הולכים וגדלים. תשובת 4xx אחרת, כמו 404 או 401, מעידה על כתובת או הרשאה שגויה, ולכן המשלוח נעצר מיד ויוצר הטופס מקבל מייל. בכל מקרה התגובה נשארת שמורה ב-Formy, וב"אירועים קודמים" של ה-Webhook רואים מה קרה לכל משלוח.
 </p>
 </div>
 <div class="mt-10 grid gap-6 lg:grid-cols-12 lg:gap-10">
 <div class="lg:col-span-5 min-w-0">
 <article class="min-w-0 rounded-lg border border-ink-100 bg-white p-6 shadow-sm">
 <h3 class="text-lg font-bold text-ink-950">לוח זמני ניסיונות חוזרים</h3>
 <p class="mt-2 text-sm leading-6 text-ink-600">
 עד שמונה ניסיונות לאורך כ-24 שעות, בזמנים שנמדדים מהניסיון הראשון. כל המתנה מתארכת באקראי בעד 10%, כדי שניסיונות רבים לא יגיעו לשרת שלכם בבת אחת.
 </p>
 <ol class="mt-4 divide-y divide-ink-100 text-sm">
 <li v-for="retry in retrySchedule" :key="retry.attempt" class="flex items-center justify-between py-2">
 <span class="font-semibold text-ink-950">ניסיון {{ retry.attempt }}</span>
 <span class="text-ink-600">{{ retry.delay }}</span>
 </li>
 </ol>
 </article>
 </div>
 <div class="lg:col-span-7 min-w-0">
 <ul class="grid gap-4 sm:grid-cols-2">
 <li
 v-for="point in reliabilityPoints"
 :key="point.title"
 class="min-w-0 rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
 >
 <h3 class="text-base font-bold text-ink-950">{{ point.title }}</h3>
 <p class="mt-2 text-sm leading-6 text-ink-600">{{ point.description }}</p>
 </li>
 </ul>
 </div>
 </div>
 </div>
 </section>

 <!-- Endpoints / Code samples -->
 <section
 id="receivers"
 class="bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="wh-receivers-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">דוגמאות קוד לקבלת ה-Webhook</p>
 <h2 id="wh-receivers-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 קוד מוכן להעתקה בשפות הנפוצות בישראל
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 לפניכם דוגמאות מינימליות שמראות איך לקלוט את ה-Webhook, לאמת את החתימה ולכתוב את הליד למסד נתונים. אפשר להתחיל מאחת מהן ולהרחיב לפי הצורך.
 </p>
 </div>
 <div class="mt-10 grid gap-6 md:grid-cols-2">
 <article
 v-for="sample in codeSamples"
 :key="sample.title"
 class="min-w-0 rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
 >
 <div class="flex items-start gap-3">
 <span :class="['inline-flex h-10 w-10 items-center justify-center rounded-md', sample.accentClass]" aria-hidden="true">
 <UIcon :name="sample.icon" class="h-5 w-5" />
 </span>
 <div>
 <h3 class="text-lg font-bold text-ink-950">{{ sample.title }}</h3>
 <p class="mt-1 text-sm leading-6 text-ink-600">{{ sample.description }}</p>
 </div>
 </div>
 <figure class="mt-5 overflow-hidden rounded-md border border-ink-100 bg-ink-950">
 <figcaption class="border-b border-white/10 px-4 py-2 text-xs font-mono text-white/70">{{ sample.label }}</figcaption>
 <pre tabindex="0" role="group" aria-label="קטע קוד, ניתן לגלילה" class="overflow-x-auto px-4 py-3 text-[12px] leading-6 text-white" dir="ltr"><code>{{ sample.code }}</code></pre>
 </figure>
 </article>
 </div>
 </div>
 </section>

 <!-- Workflow -->
 <section
 id="workflow"
 class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="wh-workflow-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">איך מחברים Webhook</p>
 <h2 id="wh-workflow-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 ארבעה שלבים מהוספת ה-Endpoint ועד הליד הראשון בזמן אמת
 </h2>
 </div>
 <ol class="mt-10 grid gap-6 md:grid-cols-2 lg:grid-cols-4">
 <li
 v-for="(step, index) in workflowSteps"
 :key="step.title"
 class="relative rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
 >
 <span class="inline-flex h-9 w-9 items-center justify-center rounded-full bg-brand-50 text-base font-bold text-brand-700 ring-1 ring-brand-100" aria-hidden="true">
 {{ index + 1 }}
 </span>
 <h3 class="mt-4 text-lg font-bold text-ink-950">{{ step.title }}</h3>
 <p class="mt-2 text-sm leading-6 text-ink-600">{{ step.description }}</p>
 </li>
 </ol>
 <p class="mt-6 text-sm leading-6 text-ink-600">
 ההגדרה המלאה, שלב אחר שלב, נמצאת
 <NuxtLink to="/integrations/how-to-trigger-a-webhook-on-a-new-form-submission" class="font-semibold text-brand-700 hover:text-brand-800">במדריך הפעלת Webhook לטופס</NuxtLink>.
 </p>
 </div>
 </section>

 <!-- Use cases -->
 <section
 id="use-cases"
 class="bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="wh-usecases-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">למי זה מתאים</p>
 <h2 id="wh-usecases-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 תרחישי שימוש נפוצים של Webhook לטופס בעסקים ישראליים
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 ה-Webhook שולח את התשובות כ-JSON לכתובת שאתם בוחרים. את הפעולה במערכת היעד מבצע ה-Endpoint שלכם או כלי אוטומציה כמו Make.
 </p>
 </div>
 <ul class="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
 <li
 v-for="useCase in useCases"
 :key="useCase.label"
 class="min-w-0 rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
 >
 <h3 class="text-base font-bold text-ink-950">{{ useCase.label }}</h3>
 <p class="mt-2 text-sm leading-6 text-ink-600">{{ useCase.description }}</p>
 </li>
 </ul>
 </div>
 </section>

 <!-- Observability / Dashboard -->
 <section
 id="observability"
 class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="wh-obs-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">היסטוריה והתראות</p>
 <h2 id="wh-obs-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 רואים מה קרה לכל משלוח &mdash; בעברית
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 בלשונית האינטגרציות של הטופס, הכרטיס של כל Webhook מראה מה קרה במשלוח האחרון ומתי. לחיצה עליו פותחת את "אירועים קודמים": המשלוחים האחרונים, כל אחד עם הסבר בעברית ופרטים טכניים להעתקה. וכשמשלוח נכשל סופית, יוצר הטופס מקבל על כך מייל.
 </p>
 </div>
 <ul class="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
 <li
 v-for="capability in observabilityCapabilities"
 :key="capability.title"
 class="min-w-0 rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
 >
 <h3 class="text-lg font-bold text-ink-950">{{ capability.title }}</h3>
 <p class="mt-2 text-sm leading-6 text-ink-600">{{ capability.description }}</p>
 <ul class="mt-4 space-y-2 text-sm text-ink-700">
 <li
 v-for="bullet in capability.bullets"
 :key="bullet"
 class="flex items-start gap-2"
 >
 <span class="flex h-5 w-4 shrink-0 items-center justify-center" aria-hidden="true">
   <span class="h-1.5 w-1.5 rounded-full bg-brand-500 forced-colors:bg-[CanvasText]" />
 </span>
 <span>{{ bullet }}</span>
 </li>
 </ul>
 </li>
 </ul>
 </div>
 </section>

 <!-- Comparison -->
 <section
 id="comparison"
 class="bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="wh-comparison-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">השוואה</p>
 <h2 id="wh-comparison-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 מה בודקים לפני שמחברים Webhook למערכת קריטית
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 אם אתם שוקלים גם סקריפט משלכם או כלי אוטומציה מתווך, השוו לפי הנקודות האלה. כך הן עובדות ב-Webhooks של Formy.
 </p>
 </div>
 <div class="mt-10 overflow-hidden rounded-lg border border-ink-100 bg-white">
				<table class="min-w-full divide-y divide-ink-100 text-start [&_th]:text-start text-sm">
 <thead class="bg-ink-50/70">
 <tr>
 <th scope="col" class="px-4 py-3 font-bold text-ink-950">נקודה לבדיקה</th>
 <th scope="col" class="px-4 py-3 font-bold text-brand-700">Webhooks של Formy</th>
 </tr>
 </thead>
 <tbody class="divide-y divide-ink-100">
 <tr v-for="row in comparisonRows" :key="row.criterion">
 <th scope="row" class="px-4 py-3 align-top font-semibold text-ink-950">{{ row.criterion }}</th>
 <td class="px-4 py-3 align-top leading-6 text-ink-700">{{ row.formy }}</td>
 </tr>
 </tbody>
 </table>
 </div>
 </div>
 </section>

 <!-- Related links -->
 <section
 class="bg-ink-50/60 px-5 py-14 sm:px-6 lg:px-10"
 aria-labelledby="wh-related-heading"
 >
 <div class="mx-auto max-w-7xl">
 <h2 id="wh-related-heading" class="text-2xl font-bold text-ink-950 sm:text-3xl">
 קריאה משלימה ביכולות Formy
 </h2>
 <ul class="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
 <li
 v-for="related in relatedLinks"
 :key="related.label"
 class="rounded-lg border border-ink-100 bg-white p-5 shadow-sm"
 >
 <NuxtLink :to="related.to" class="text-base font-bold text-brand-700 hover:text-brand-800">
 {{ related.label }}
 </NuxtLink>
 <p class="mt-1 text-sm leading-6 text-ink-600">{{ related.description }}</p>
 </li>
 </ul>
 </div>
 </section>

 <!-- FAQ -->
 <section
 id="faq"
 class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="wh-faq-heading"
 >
 <div class="mx-auto max-w-3xl">
 <div class="text-center">
 <p class="text-sm font-semibold text-brand-700">שאלות נפוצות</p>
 <h2 id="wh-faq-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 שאלות נפוצות על Webhooks לטפסים ב-Formy
 </h2>
 </div>
 <div class="mt-8 space-y-3">
 <details
 v-for="(item, index) in faqItems"
 :key="item.question"
 class="group rounded-lg border border-ink-100 bg-white p-5 shadow-sm"
 :open="index === 0"
 >
 <summary class="flex cursor-pointer list-none items-start justify-between gap-4 text-base font-bold text-ink-950">
 <span>{{ item.question }}</span>
 <UIcon name="i-lucide-chevron-down" class="mt-1 h-5 w-5 shrink-0 text-ink-500 transition-transform group-open:rotate-180" aria-hidden="true" />
 </summary>
 <p class="mt-3 text-sm leading-7 text-ink-700">{{ item.answer }}</p>
 </details>
 </div>
 </div>
 </section>

 <!-- Final CTA -->
 <section class="bg-ink-950 px-5 py-14 text-white sm:px-6 lg:px-10" aria-labelledby="wh-final-heading">
 <div class="mx-auto flex max-w-7xl flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
 <div class="max-w-2xl">
 <h2 id="wh-final-heading" class="text-3xl font-bold text-white sm:text-4xl">
 לחבר את הטופס למערכת שלכם &mdash; ולקבל לידים בזמן אמת, בלי הקלדה כפולה
 </h2>
 <p class="mt-3 text-base leading-7 text-white/75">
 פותחים חשבון Formy בחינם, בונים טופס בעברית, מדביקים URL של Endpoint וזהו &mdash; כל הגשה תזרים אליכם תוך שניות, חתומה בסוד שלכם.
 </p>
 </div>
 <div class="flex flex-wrap items-center gap-3">
 <NuxtLink
 :to="primaryCtaFinal.to"
 class="inline-flex min-h-12 items-center justify-center gap-2 rounded-lg bg-white px-6 py-3 text-base font-bold text-ink-950 t-fast hover:bg-brand-50"
 >
 {{ primaryCtaFinal.label }}
 <UIcon name="i-lucide-arrow-left" class="h-4 w-4" aria-hidden="true" />
 </NuxtLink>
 <NuxtLink
 :to="{ name: 'pricing', state: { ref: 'features_webhooks_final' } }"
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
import { WEBHOOKS_SETTINGS_SCREENSHOT } from '~/data/seo/feature-hero-screenshots.js'
import CaptureSources from '~/components/pages/CaptureSources.vue'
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
const canonicalUrl = computed(() => (seoOrigin.value ? `${seoOrigin.value}/features/webhooks` : '/features/webhooks'))
const ogImage = computed(() => (seoOrigin.value ? `${seoOrigin.value}/img/social-preview.jpg` : '/img/social-preview.jpg'))
const publicAssetUrl = usePublicAssetUrl()
const settingsShot = WEBHOOKS_SETTINGS_SCREENSHOT
// The URL the page's <img> loads (the asset CDN in production), made absolute,
// so an ImageObject names the image the reader sees (docs/seo/images/README.md).
const absoluteAsset = (assetPath) => {
 const url = publicAssetUrl(assetPath)
 return /^https?:\/\//.test(url) ? url : (seoOrigin.value ? `${seoOrigin.value}${url}` : url)
}

const isSelfHosted = computed(
 () => !!useFeatureFlag('self_hosted', false) && !useFeatureFlag('allow_public_registration', false)
)
const shouldGoDashboard = useMarketingCtaAuth({ isAuthenticated, isLocalActorMode })

const primaryCta = computed(() => {
 if (shouldGoDashboard.value) {
 return { to: { name: 'forms-create', query: { ref: 'features_webhooks' } }, label: 'יצירת טופס עם Webhook' }
 }
 if (isSelfHosted.value) {
 return { to: { name: 'login', query: { ref: 'features_webhooks' } }, label: 'כניסה ליצירת טופס' }
 }
 return { to: { name: 'register', query: { ref: 'features_webhooks' } }, label: 'התחלה בחינם' }
})

const primaryCtaFinal = computed(() => {
 const base = primaryCta.value
 if (typeof base.to === 'string') return { to: { path: base.to, query: { ref: 'features_webhooks_final' } }, label: base.label }
 return { to: { ...base.to, query: { ...(base.to.query || {}), ref: 'features_webhooks_final' } }, label: base.label }
})

const lastUpdatedIso = '2026-11-15'

const seoTitle = computed(() => `Webhook לטפסים בעברית — JSON ל-CRM בזמן אמת, ללא קוד | ${appName.value}`)
const seoDescription = computed(() => `חברו כל טופס ל-CRM, ERP ו-BI בזמן אמת: Webhook עם JSON מסודר, חתימת HMAC ו-8 ניסיונות מסירה ב-24 שעות. משתלב עם Make, Zapier ו-n8n. ללא קוד, חינם.`)
const seoKeywords = 'Webhook לטופס, webhook טופס, Formy webhook, שליחת טופס ל-CRM, חיבור CRM ל-BI, מעקב המרות לידים, ייחוס המרות, אינטגרציית webhook, HMAC חתימה, JSON payload טופס, form webhook, real-time form submission, Make אינטגרציה טפסים, Zapier טפסים, n8n טפסים, חיבור טופס ל-Salesforce, חיבור טופס ל-HubSpot, חיבור טופס למונדיי, webhook ל-GA4, webhook Meta Pixel, חלופה ל-Google Forms Apps Script, retry policy webhook, webhook idempotency, exponential backoff, webhook security ישראל'

const heroProof = [
 'JSON עם מזהי שדות קבועים',
 'חתימת HMAC SHA-256',
 '8 ניסיונות לאורך 24 שעות',
 'מזהה משלוח נגד כפילויות',
 'מייל כשמשלוח נכשל',
 'היסטוריית משלוחים לכל Webhook',
]

const sectionNav = [
 { id: 'overview', label: 'סקירה' },
 { id: 'payload', label: 'מבנה Payload' },
 { id: 'events', label: 'אירועים' },
 { id: 'security', label: 'אבטחה' },
 { id: 'reliability', label: 'אמינות' },
 { id: 'receivers', label: 'דוגמאות קוד' },
 { id: 'workflow', label: 'איך מחברים' },
 { id: 'use-cases', label: 'שימושים' },
 { id: 'observability', label: 'היסטוריה' },
 { id: 'comparison', label: 'השוואה' },
 { id: 'faq', label: 'שאלות נפוצות' },
]

const valueProps = [
 {
 icon: 'i-lucide-zap',
 accentClass: 'bg-amber-50 text-amber-700 ring-1 ring-amber-100',
 title: 'בזמן אמת, תוך שניות',
 description: 'ברגע שלקוח לוחץ "שליחה", Formy שולחת בקשת HTTPS לשרת שלכם, בדרך כלל תוך שניות. הצוות שלכם יכול להתקשר ללקוח כשהוא עוד באתר.',
 },
 {
 icon: 'i-lucide-braces',
 accentClass: 'bg-brand-50 text-brand-700 ring-1 ring-brand-100',
 title: 'JSON מסודר ויציב',
 description: 'כל תשובה מגיעה עם המזהה הקבוע של השאלה, לצד נוסח השאלה וסוג השדה. שינוי ניסוח בעורך לא משנה את המזהה, כך שהקוד שלכם לא נשבר.',
 },
 {
 icon: 'i-lucide-shield-check',
 accentClass: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-100',
 title: 'חתימה ואימות מקור',
 description: 'HMAC SHA-256 על כל בקשה, עם חותמת זמן שמאפשרת לדחות הקלטות ישנות. שליחה רק ל-HTTPS עם תעודה תקפה.',
 },
 {
 icon: 'i-lucide-repeat',
 accentClass: 'bg-violet-50 text-violet-700 ring-1 ring-violet-100',
 title: 'ניסיונות חוזרים אוטומטיים',
 description: 'עד 8 ניסיונות לאורך 24 שעות, ברווחים הולכים וגדלים. אם השרת שלכם נפל ל-20 דקות, התגובות יגיעו אליו כשיחזור, בלי שתעשו דבר.',
 },
 {
 icon: 'i-lucide-list-checks',
 accentClass: 'bg-rose-50 text-rose-700 ring-1 ring-rose-100',
 title: 'היסטוריה והתראה על כשל',
 description: 'לכל Webhook יש "אירועים קודמים" עם התוצאה של כל משלוח והסבר בעברית. כשמשלוח נכשל סופית, יוצר הטופס מקבל מייל.',
 },
 {
 icon: 'i-lucide-workflow',
 accentClass: 'bg-cyan-50 text-cyan-700 ring-1 ring-cyan-100',
 title: 'משלים את Make, Zapier ו-n8n',
 description: 'מצוין כשרוצים שליטה מלאה בקוד — אבל גם משתלב חלק עם Make, Zapier ו-n8n כשמעדיפים אוטומציה visual.',
 },
]

const payloadFields = [
 { name: 'form_id', type: 'number', description: 'מזהה הטופס ב-Formy.' },
 { name: 'form_title', type: 'string', description: 'שם הטופס, כפי שמוצג לממלאים.' },
 { name: 'form_slug', type: 'string', description: 'המזהה של הטופס בכתובת שלו, לזיהוי מהיר בלוגים שלכם.' },
 { name: 'submission_id', type: 'number', description: 'מזהה התגובה. זהה ביצירה ובכל עריכה, ולכן מפתח טוב לעדכון הרשומה אצלכם.' },
 { name: 'data', type: 'object', description: 'התשובות, לפי המזהה הקבוע של כל שאלה. המזהה לא משתנה כשמשנים את נוסח השאלה.' },
 { name: 'data.<id>.value', type: 'string | number | array | object', description: 'התשובה עצמה. תיבת סימון נשלחת כטקסט "כן" או "לא"; בשדות קובץ: רשימה של file_url ו-file_name, עם קישור חתום להורדה.' },
 { name: 'data.<id>.name', type: 'string', description: 'נוסח השאלה, כפי שמופיע בטופס.' },
 { name: 'data.<id>.type', type: 'string', description: 'סוג השדה, למשל text, email, phone_number או files.' },
 { name: 'attribution', type: 'object', description: 'כשיש: פרמטרי UTM ומזהי קליק (gclid, fbclid, ttclid ועוד) מהכתובת שממנה נפתח הטופס.' },
 { name: 'edit_link', type: 'string', description: 'כשעריכת תגובות מופעלת בטופס: הקישור שבו הממלא יכול לערוך את התגובה.' },
 { name: 'pdf_url / pdf_base64', type: 'string', description: 'כשהפעלתם PDF ל-Webhooks: קישור ל-PDF של התגובה, או הקובץ עצמו.' },
 { name: 'submission', type: 'object', description: 'הפורמט הקודם: התשובות לפי נוסח השאלה. נשאר לתאימות לאחור; בקוד חדש השתמשו ב-data.' },
]

const payloadHeaders = [
 {
 name: 'X-Formy-Signature',
 description: 'נשלחת כשהגדרתם סוד: HMAC SHA-256 על חותמת הזמן וגוף הבקשה, בפורמט t=…,v1=…. לצידה נשלחת גם X-Webhook-Signature, החתימה המקורית על הגוף בלבד, למקלטים שכבר בנויים עליה.',
 },
 {
 name: 'X-Formy-Event',
 description: 'שם האירוע: form.submission.created או form.submission.updated. מאפשר לטפל בשניהם באותו Endpoint.',
 },
 {
 name: 'X-Formy-Delivery',
 description: 'מזהה המשלוח. זהה בכל הניסיונות החוזרים של אותו משלוח, כדי שתוכלו לזהות כפילות ולא לטפל בה פעמיים.',
 },
 {
 name: 'User-Agent',
 description: '"Formy-Webhooks/1.0" — מאפשר לזהות את הבקשות שלנו בלוגים שלכם.',
 },
]

const webhookEvents = [
 {
 name: 'form.submission.created',
 title: 'תגובה חדשה',
 description: 'נשלח כשממלא שולח את הטופס. האירוע הנפוץ ביותר, ומתאים לרוב תרחישי ה-CRM וה-ERP.',
 },
 {
 name: 'form.submission.updated',
 title: 'עריכה של תגובה שכבר נשלחה',
 description: 'נשלח כשתגובה שהושלמה משתנה: הממלא ערך אותה דרך קישור העריכה, הגשה חדשה עדכנה תגובה קיימת לפי שדה ייחודי, או שעדכנתם אותה בעצמכם.',
 },
]

const securityPoints = [
 {
 icon: 'i-lucide-key-round',
 accentClass: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-100',
 title: 'סוד שאתם קובעים',
 description: 'קובעים סוד של 12 תווים לפחות בהגדרות המתקדמות של ה-Webhook. החלפתם אותו? כל בקשה מאותו רגע, כולל ניסיונות חוזרים שעוד ממתינים, נחתמת בסוד החדש.',
 },
 {
 icon: 'i-lucide-clock-4',
 accentClass: 'bg-violet-50 text-violet-700 ring-1 ring-violet-100',
 title: 'הגנת Replay עם חותמת זמן',
 description: 'זמן השליחה הוא חלק מהחתימה. דחו בקשה ישנה מ-5 דקות, וגם מי שהקליט קריאה לא יוכל לשלוח אותה שוב מאוחר יותר כדי להזריק ליד.',
 },
 {
 icon: 'i-lucide-lock',
 accentClass: 'bg-brand-50 text-brand-700 ring-1 ring-brand-100',
 title: 'רק HTTPS, עם תעודה תקפה',
 description: 'Formy שולחת רק לכתובות https:// ובודקת את תעודת השרת בכל משלוח. אין אפשרות לשלוח ב-HTTP פתוח.',
 },
 {
 icon: 'i-lucide-globe-lock',
 accentClass: 'bg-cyan-50 text-cyan-700 ring-1 ring-cyan-100',
 title: 'רק כתובות ציבוריות',
 description: 'כתובות של רשת פרטית, localhost או שירותי מטא-דאטה בענן נחסמות, גם אם ה-DNS משתנה אחרי השמירה. Formy גם לא עוקבת אחרי הפניות (redirects).',
 },
 {
 icon: 'i-lucide-list-plus',
 accentClass: 'bg-rose-50 text-rose-700 ring-1 ring-rose-100',
 title: 'כותרות משלכם',
 description: 'אפשר להוסיף עד 10 כותרות HTTP, למשל X-Api-Key עם מפתח שהשרת שלכם מצפה לו. הכותרות ש-Formy קובעת בעצמה, כמו החתימות, שמורות ואי אפשר לדרוס אותן.',
 },
 {
 icon: 'i-lucide-trash-2',
 accentClass: 'bg-amber-50 text-amber-700 ring-1 ring-amber-100',
 title: 'מחיקה והשהיה חלות מיד',
 description: 'תגובה שנמחקה ב-Formy לא תישלח, גם אם עוד ממתין לה ניסיון חוזר. Webhook שהושהה או נמחק מפסיק לשלוח מאותו רגע.',
 },
]

const retrySchedule = [
 { attempt: 1, delay: 'מיד' },
 { attempt: 2, delay: 'אחרי 30 שניות' },
 { attempt: 3, delay: 'אחרי 2 דקות' },
 { attempt: 4, delay: 'אחרי 10 דקות' },
 { attempt: 5, delay: 'אחרי שעה' },
 { attempt: 6, delay: 'אחרי 4 שעות' },
 { attempt: 7, delay: 'אחרי 12 שעות' },
 { attempt: 8, delay: 'אחרי 24 שעות' },
]

const reliabilityPoints = [
 {
 title: 'רווחים גדלים עם jitter',
 description: 'הניסיונות מתרחקים זה מזה, וכל המתנה מתארכת באקראי, כדי לא להעמיס על השרת שלכם בדיוק כשהוא מתאושש.',
 },
 {
 title: 'מייל כשמשלוח נכשל, בלי הצפה',
 description: 'לא שולחים מייל על כל ניסיון. יוצר הטופס מקבל מייל כשמשלוח נכשל סופית, עם מספר הניסיונות והסיבה, ולכל היותר מייל אחד ביום לכל Webhook ולכל סיבה.',
 },
 {
 title: 'Timeout של 10 שניות',
 description: 'ממתינים עד 10 שניות לתשובה. שרת שלא ענה בזמן מקבל ניסיון חוזר, כמו שרת שנפל. כדאי להחזיר 200 מהר ולעבד את התגובה ברקע.',
 },
 {
 title: 'מזהה משלוח ל-Idempotency',
 description: 'כל הניסיונות של אותו משלוח נושאים את אותו X-Formy-Delivery, כדי שתוכלו לזהות "כבר טיפלנו בזה" ולא לכפול לידים.',
 },
 {
 title: 'כל Webhook במשלוח נפרד',
 description: 'שרת איטי או שנפל לא מעכב את מייל ההתראה, את Google Sheets או Webhook אחר של אותו טופס.',
 },
 {
 title: 'תיקון שחל גם על מה שממתין',
 description: 'תיקנתם את הכתובת, הסוד או הכותרות? ניסיונות חוזרים שעוד ממתינים יישלחו לפי ההגדרות החדשות, עם קישורי קבצים חתומים מחדש.',
 },
]

const codeSamples = [
 {
 icon: 'i-lucide-server',
 accentClass: 'bg-brand-50 text-brand-700 ring-1 ring-brand-100',
 title: 'Node.js · Express',
 description: 'דוגמה מינימלית: אימות חתימה, בדיקת חותמת זמן וקריאת ה-JSON.',
 label: 'webhook.ts',
 code: [
 "import express from 'express'",
 "import crypto from 'node:crypto'",
 '',
 'const app = express()',
 "app.use('/hooks/formy', express.raw({ type: 'application/json' }))",
 '',
 "app.post('/hooks/formy', (req, res) => {",
 "  const header = req.get('X-Formy-Signature') ?? ''",
 "  const parts = Object.fromEntries(header.split(',').map((p) => p.split('=', 2)))",
 '  const age = Math.abs(Date.now() / 1000 - Number(parts.t))',
 '  if (!Number.isFinite(age) || age > 300) return res.sendStatus(401)',
 '',
 '  const expected = crypto',
 "    .createHmac('sha256', process.env.FORMY_SECRET!)",
 '    .update(`${parts.t}.`)',
 '    .update(req.body)',
 '    .digest()',
 "  const sent = Buffer.from(parts.v1 ?? '', 'hex')",
 '  if (sent.length !== expected.length || !crypto.timingSafeEqual(sent, expected)) {',
 '    return res.sendStatus(401)',
 '  }',
 '',
 '  // Retries reuse X-Formy-Delivery: skip an id you already handled.',
 "  const payload = JSON.parse(req.body.toString('utf8'))",
 '  // TODO: save payload.data to your CRM / DB',
 '  res.sendStatus(200)',
 '})',
 ].join('\n'),
 },
 {
 icon: 'i-lucide-flame',
 accentClass: 'bg-rose-50 text-rose-700 ring-1 ring-rose-100',
 title: 'PHP · Laravel',
 description: 'Controller ל-Laravel עם אימות HMAC ובדיקת חותמת זמן.',
 label: 'FormyWebhookController.php',
 code: [
 '<?php',
 'namespace App\\Http\\Controllers;',
 '',
 'use Illuminate\\Http\\Request;',
 '',
 'class FormyWebhookController extends Controller',
 '{',
 '    public function handle(Request $request)',
 '    {',
 "        parse_str(str_replace(',', '&', (string) $request->header('X-Formy-Signature')), $sig);",
 "        $t = (int) ($sig['t'] ?? 0);",
 '        abort_if(abs(time() - $t) > 300, 401);',
 '',
 '        $payload = $request->getContent();',
 "        $expected = hash_hmac('sha256', $t.'.'.$payload, config('services.formy.secret'));",
 "        abort_unless(hash_equals($expected, (string) ($sig['v1'] ?? '')), 401);",
 '',
 '        // Retries reuse X-Formy-Delivery: skip an id you already handled.',
 '        $data = json_decode($payload, true);',
 '        // TODO: dispatch a job to push $data to your CRM',
 '        return response()->noContent();',
 '    }',
 '}',
 ].join('\n'),
 },
 {
 icon: 'i-lucide-cloud',
 accentClass: 'bg-violet-50 text-violet-700 ring-1 ring-violet-100',
 title: 'Python · FastAPI',
 description: 'Endpoint ל-FastAPI שמאמת חתימה ומחזיר 200.',
 label: 'main.py',
 code: [
 'import hmac, hashlib, time',
 'from fastapi import FastAPI, Header, HTTPException, Request',
 '',
 'app = FastAPI()',
 'SECRET = b"your-formy-secret"',
 '',
 '@app.post("/hooks/formy")',
 'async def handle(req: Request, x_formy_signature: str = Header("")):',
 '    parts = dict(p.split("=", 1) for p in x_formy_signature.split(",") if "=" in p)',
 '    t, v1 = parts.get("t", ""), parts.get("v1", "")',
 '    if not t.isdigit() or abs(time.time() - int(t)) > 300:',
 '        raise HTTPException(401, "stale or missing timestamp")',
 '',
 '    body = await req.body()  # the exact bytes Formy signed',
 '    expected = hmac.new(SECRET, f"{t}.".encode() + body, hashlib.sha256).hexdigest()',
 '    if not hmac.compare_digest(expected, v1):',
 '        raise HTTPException(401, "bad signature")',
 '',
 '    # Retries reuse X-Formy-Delivery: skip an id you already handled.',
 '    # TODO: handle the payload (json.loads(body))',
 '    return {"ok": True}',
 ].join('\n'),
 },
 {
 icon: 'i-lucide-workflow',
 accentClass: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-100',
 title: 'Make · Zapier · n8n',
 description: 'בלי קוד — משתמשים בטריגר "Webhook" בכלי שאתם מכירים.',
 label: 'no-code',
 code: [
 '1. Make / Zapier / n8n > New scenario > Trigger: Webhook',
 '2. Copy the unique URL the tool gave you',
 '3. Formy > Form > Integrations > Webhook > Paste URL',
 '4. Submit the form once, so the tool learns the payload',
 '5. Map each answer from data > <question id> > value',
 '6. Add HubSpot / Salesforce / monday / Sheets / Slack, then turn it on',
 ].join('\n'),
 },
]

const workflowSteps = [
 {
 title: 'מוסיפים Webhook לטופס',
 description: 'בעמוד הטופס פותחים "אינטגרציות" ואז "Webhook", מדביקים את כתובת ה-Endpoint שלכם, ובהגדרות המתקדמות קובעים סוד לחתימה.',
 },
 {
 title: 'מאמתים את החתימה בצד שלכם',
 description: 'מטמיעים פונקציית verify קצרה (Node, PHP או Python) שבודקת את חתימת ה-HMAC SHA-256 ודוחה בקשות בלי חתימה תקפה.',
 },
 {
 title: 'שולחים תגובת בדיקה',
 description: 'ממלאים את הטופס פעם אחת בעצמכם ובודקים ב"אירועים קודמים" של ה-Webhook שהמשלוח הצליח. רוצים לראות בדיוק מה נשלח? הפנו קודם לכתובת בדיקה כמו webhook.site.',
 },
 {
 title: 'מפרסמים את הטופס',
 description: 'משתפים את הטופס. כל תגובה תזרום ל-CRM או ל-ERP, ושרת שלא זמין יקבל ניסיונות חוזרים אוטומטיים בלי שתעשו דבר.',
 },
]

const useCases = [
 {
 label: 'יצירת ליד אוטומטית ב-CRM',
 description: 'דחיפת לידים בזמן אמת ל-Salesforce, HubSpot, Pipedrive, Zoho ו-monday CRM — עם UTM, מקור ושיוך לאיש מכירות.',
 },
 {
 label: 'פתיחת קריאת שירות',
 description: 'טופס "פנייה לתמיכה" פותח אוטומטית טיקט ב-Zendesk, Freshdesk או Jira Service Management עם הקטגוריה והעדיפות הנכונה.',
 },
 {
 label: 'הזרמה ל-ERP ולהנהלת חשבונות',
 description: 'הזמנת מוצר מטופס נשלחת ל-Endpoint שלכם, שפותח מסמך במערכת כמו Hashavshevet, Priority, SAP Business One, Rivhit או iCount.',
 },
 {
 label: 'התראות צוות ב-Slack ובטלגרם',
 description: 'בנוסף ל-Webhook ל-CRM אפשר לשלוח התראה ב-Slack, ב-Discord או בטלגרם לערוץ הצוות הרלוונטי, מ-Basic.',
 },
 {
 label: 'אוטומציה במחסן ובלוגיסטיקה',
 description: 'טופס "החזרת מוצר" מפעיל פיק-אפ בחברת שליחויות, מעדכן מלאי ושולח אישור ללקוח — הכל מ-Webhook יחיד.',
 },
 {
 label: 'גיוס עובדים ו-ATS',
 description: 'מועמדים שממלאים טופס משרה זורמים ישירות ל-Greenhouse, Lever, ל-HiBob או ל-Comeet עם קורות החיים והשדות שמיפיתם.',
 },
 {
 label: 'תיוג ופילוח אוטומטי',
 description: 'התשובות בטופס קובעות תיוג ב-Mailchimp, ActiveCampaign או Klaviyo כדי לפלח קמפיינים בעברית לפי תחום עניין.',
 },
 {
 label: 'הרשמה + מסירת תוכן דיגיטלי',
 description: 'אחרי הרשמה בטופס, ה-Webhook מפעיל אצלכם שליחת קוד גישה, פתיחת גישה לקורס או קישור להורדת PDF.',
 },
 {
 label: 'מעקב המרות וייחוס לידים',
 description: 'כל תגובה מגיעה בזמן אמת עם פרטי ה-UTM ומזהי הקליק שבאו איתה, כך שאפשר לדחוף אותה כהמרה ל-GA4, ל-Meta Pixel (Conversions API) ול-data warehouse (BigQuery, Snowflake) דרך Segment, RudderStack או webhook ישיר — לייחוס כל ליד לקמפיין שהביא אותו ולחיבור ה-CRM ל-BI.',
 },
]

const observabilityCapabilities = [
 {
 title: 'מצב במבט אחד',
 description: 'בכרטיס של כל Webhook רואים מה קרה במשלוח האחרון ומתי, בלי לפתוח שום דבר.',
 bullets: [
 'הצליח, נכשל, לא נשלח או מושהה',
 'צבע ואייקון לכל מצב, לא רק טקסט',
 'לחיצה פותחת את "אירועים קודמים"',
 ],
 },
 {
 title: '"אירועים קודמים" לכל Webhook',
 description: 'רשימת המשלוחים האחרונים, כל אחד עם הסבר בעברית במקום קוד שגיאה בלבד.',
 bullets: [
 '"נמסר בניסיון 3" כשניסיון חוזר הצליח',
 '"המסירה נכשלה אחרי 8 ניסיונות" כשלא',
 'פרטים טכניים להעתקה: קוד תשובה, מזהה משלוח ומספר ניסיונות',
 ],
 },
 {
 title: 'מייל כשמשהו נכשל',
 description: 'יוצר הטופס מקבל מייל כשמשלוח נכשל סופית, עם מה שצריך כדי לתקן.',
 bullets: [
 'הסיבה בעברית, לצד הפירוט הטכני',
 'כמה ניסיונות נעשו לפני שהמערכת הפסיקה לנסות',
 'לכל היותר מייל אחד ביום לכל Webhook ולכל סיבה',
 ],
 },
]

const comparisonRows = [
 {
 criterion: 'התקנה',
 formy: 'מדביקים כתובת Endpoint בהגדרות החיבור של הטופס',
 },
 {
 criterion: 'מבנה ה-JSON',
 formy: 'מבנה קבוע, עם מזהי שדות שלא משתנים כשמשנים את נוסח השאלה',
 },
 {
 criterion: 'אבטחת חתימה',
 formy: 'HMAC SHA-256 עם חותמת זמן נגד Replay',
 },
 {
 criterion: 'ניסיונות חוזרים',
 formy: 'עד 8 ניסיונות לאורך 24 שעות, ומייל כשמשלוח נכשל',
 },
 {
 criterion: 'מעקב משלוחים',
 formy: '"אירועים קודמים" לכל Webhook: תוצאה, שעה ומספר ניסיונות, עם הסבר בעברית',
 },
 {
 criterion: 'עברית',
 formy: 'הגדרות והודעות בעברית, מימין לשמאל',
 },
 {
 criterion: 'מגבלות חודשיות',
 formy: 'כלול גם ב-Free; תגובות ללא חתימה ללא הגבלה, בכפוף למגבלות תפעול',
 },
 {
 criterion: 'מיקום המידע',
 formy: 'המידע מאוחסן בשרתים בארה"ב',
 },
]

const relatedLinks = [
 {
 label: 'יכולות Formy — סקירה מלאה',
 description: 'כל היכולות של מערכת הטפסים בעברית במקום אחד.',
 to: { name: 'features' },
 },
 {
 label: 'הטמעת טופס באתר',
 description: 'iframe עם התאמת גובה אוטומטית, iframe בלי סקריפט או כפתור צף, בלי תוסף.',
 to: '/features/embed-forms',
 },
 {
 label: 'בנייה של טפסים עם AI',
 description: 'מחולל הטפסים האוטומטי של Formy בעברית — בונה טופס מוכן לשליחה ב-Webhook מתיאור פשוט.',
 to: '/features/ai-form-builder',
 },
 {
 label: 'אינטגרציות ואוטומציות',
 description: 'מייל, Slack (מ-Basic), Google Sheets, CRM, Make, Zapier ו-n8n — משלים את ה-Webhook הישיר.',
 to: { name: 'integrations' },
 },
 {
 label: 'חיבור טפסים ל-CRM',
 description: 'דף ה-CRM של Formy: דחיפת לידים ל-Salesforce, HubSpot, Pipedrive ו-monday — ה-Webhook הוא המנוע הטכני שמאחוריו.',
 to: '/features/crm-integration',
 },
 {
 label: 'אנליטיקה לטפסים',
 description: 'צפיות, תגובות, אחוז השלמה ומקורות תנועה לכל טופס, מ-Basic.',
 to: '/features/form-analytics',
 },
 {
 label: 'חיבור ל-Make ו-Zapier',
 description: 'אין מערכת עם Webhook? מחברים את הטופס לאלפי אפליקציות דרך Make או Zapier בלי קוד.',
 to: '/features/zapier-make-integration',
 },
 {
 label: 'אינטגרציית טפסים ל-CRM',
 description: 'טפסים דיגיטליים עם אינטגרציה למערכות CRM — כל ליד זורם ל-HubSpot, Salesforce או Pipedrive עם מיפוי שדות, UTM וחיבור ל-BI.',
 to: '/features/crm-integration',
 },
 {
 label: 'התראות Slack על כל הגשה',
 description: 'שולחים כל תגובת טופס לערוץ Slack של הצוות (מ-Basic) — חלופה מהירה ל-Webhook ידני.',
 to: '/features/slack-integration',
 },
 {
 label: 'תבניות טפסים בעברית',
 description: 'יצירת קשר, לידים, רישום, הזמנת תור — תבניות מוכנות שמתאימות לחיבור ל-CRM.',
 to: { name: 'templates', state: { ref: 'features_webhooks_related' } },
 },
 {
 label: 'מחירים ומסלולים',
 description: 'Webhook כלול גם ב-Free. הסרת מיתוג ונמעני מייל מתקדמים מתחילים ב-Lite; אין צורך בשדרוג עבור יותר תגובות ללא חתימה.',
 to: { name: 'pricing', state: { ref: 'features_webhooks_related' } },
 },
]

const faqItems = [
 {
 question: 'מה זה Webhook ומה הוא נותן לי בטופס?',
 answer: 'Webhook הוא בקשת HTTP POST עם JSON שמערכת Formy שולחת אוטומטית לשרת שלכם בכל פעם שמישהו ממלא את הטופס. במקום שמייל ייפול בתיבה ומישהו יקליד ידנית ל-CRM, ה-Webhook מעביר את הנתונים בזמן אמת (בדרך כלל תוך שניות) ישירות למערכת שלכם — CRM, ERP, מערכת תפעול פנימית, או אוטומציה ב-Make, Zapier או n8n. זה הופך את הטופס לחלק מהזרימה התפעולית של העסק במקום אי בודד.',
 },
 {
 question: 'איך מאמתים שהבקשה באמת הגיעה מ-Formy ולא מתוקפן?',
 answer: 'בהגדרות המתקדמות של ה-Webhook קובעים סוד של 12 תווים לפחות. עם הסוד הזה Formy חותמת כל בקשה ב-HMAC SHA-256 על חותמת הזמן וגוף הבקשה, ושולחת את החתימה בכותרת X-Formy-Signature בפורמט "t=…,v1=…". ה-Endpoint שלכם מחשב חתימה זהה על הגוף כפי שהתקבל ומשווה. אם החתימה לא תואמת או שחותמת הזמן ישנה מ-5 דקות — דחו את הבקשה עם 401. כך אף אחד לא יכול לזייף לידים גם אם הוא יודע את ה-URL.',
 },
 {
 question: 'מה קורה אם השרת שלי לא עונה או מחזיר שגיאה?',
 answer: 'אם השרת שלכם לא זמין, לא ענה תוך 10 שניות, או החזיר 5xx, 408, 425 או 429, Formy מנסה שוב אוטומטית: עד 8 ניסיונות לאורך כ-24 שעות (אחרי 30 שניות, 2 דקות, 10 דקות, שעה, 4 שעות, 12 שעות ו-24 שעות), עם jitter רנדומי כדי לא להעמיס על השרת כשהוא מתאושש. תשובת 4xx אחרת, כמו 404 או 401, מעידה על כתובת או הרשאה שגויה ולא תסתדר מעצמה, ולכן המשלוח נעצר מיד. כשמשלוח נכשל סופית, יוצר הטופס מקבל מייל עם הסיבה, התגובה עצמה נשארת שמורה ב-Formy, וב"אירועים קודמים" של ה-Webhook רואים מה קרה. אין כרגע כפתור לשליחה חוזרת ידנית, ולכן תגובה שלא נמסרה מעבירים בעצמכם מעמוד התשובות.',
 },
 {
 question: 'איך נראה ה-Payload? מה השדות שמקבלים?',
 answer: 'JSON עם form_id, form_title ו-form_slug של הטופס, submission_id של התגובה, ו-data: התשובות לפי המזהה הקבוע של כל שאלה, כל אחת עם value (התשובה), name (נוסח השאלה) ו-type (סוג השדה). המזהה לא משתנה כשעורכים את נוסח השאלה, כך שהקוד שלכם לא נשבר. כשיש, מתווספים גם attribution (פרמטרי UTM ומזהי קליק), edit_link (קישור לעריכת התגובה) וה-PDF של התגובה. בנוסף נשלח submission, הפורמט הקודם לפי נוסח השאלה, לתאימות לאחור.',
 },
 {
 question: 'אילו אירועים Formy שולחת?',
 answer: 'שניים: form.submission.created כשממלא שולח את הטופס, ו-form.submission.updated כשתגובה שכבר נשלחה משתנה, למשל כשהממלא ערך אותה דרך קישור העריכה או כשעדכנתם אותה בעצמכם. שניהם מגיעים לאותה כתובת ובאותו מבנה, והכותרת X-Formy-Event אומרת איזה מהם הגיע. אין כרגע אירוע למחיקת תגובה, ותגובות חלקיות שעוד לא נשלחו לא מפעילות את ה-Webhook.',
 },
 {
 question: 'איך זה משתלב עם Make, Zapier ו-n8n?',
 answer: 'מצוין. בכל אחד מהכלים האלה יש טריגר "Webhook" שמייצר URL ייחודי. מדביקים את ה-URL הזה בהגדרות ה-Webhook ב-Formy וזהו — כל הגשה תזרים אוטומטית. משם בונים תרחישי אוטומציה ויזואליים בלי קוד: לדחוף ל-Salesforce, ליצור משימה ב-monday, לשלוח הודעה לערוץ צוות, ליצור מסמך במערכת חיצונית ועוד. ה-Webhook הישיר ב-Formy עדיף כשרוצים שליטה מלאה בקוד או חוסכים עלות tasks.',
 },
 {
 question: 'יש מגבלת נפח על מספר ה-Webhooks או ההגשות?',
 answer: 'Webhook זמין בכל המסלולים, כולל Free. טפסים ותגובות ללא חתימה וללא המשך לתהליך חתימה הם ללא הגבלה בכל מסלול; שדרוג ל-Pro אינו נדרש לנפח התגובות הזה. מסמכים חתומים כפופים למכסת המסלול (5 בחודש ב-Free, ‏25 ב-Lite, ‏150 ב-Basic ו-500 ב-Pro), ומגבלות קצב ותפעול של Formy ושל היעד עדיין חלות על מסירת Webhooks.',
 },
 {
 question: 'איך אני בודק שה-Webhook עובד לפני שאני מפעיל את הטופס?',
 answer: 'הדרך הפשוטה: מפנים את ה-Webhook זמנית לכתובת בדיקה כמו webhook.site, ממלאים את הטופס פעם אחת ורואים בדיוק אילו כותרות ואיזה JSON נשלחו. אחר כך מחליפים לכתובת האמיתית, שולחים תגובה נוספת ובודקים ב"אירועים קודמים" של ה-Webhook שהמשלוח הצליח. אין כרגע כפתור לשליחת אירוע בדיקה מתוך Formy. מומלץ לבדוק קודם מול סביבת staging, ורק אחרי שהכל תקין להפנות ל-Endpoint של פרודקשן.',
 },
 {
 question: 'מה לגבי שדות רגישים כמו תעודת זהות?',
 answer: 'ה-Webhook שולח את כל התשובות של התגובה, כולל שדות מוסתרים, כי זה בדיוק מה שהשרת שלכם צריך. לכן שלחו רק ל-Endpoint שבשליטתכם, הגדירו סוד ואמתו את החתימה, ואל תרשמו את גוף הבקשה בלוגים אצלכם. אל תאספו פרטי כרטיס אשראי בשדות טקסט של הטופס.',
 },
 {
 question: 'איך מטפלים בשדות קבצים?',
 answer: 'שדה קובץ מגיע ב-data כרשימה, וכל קובץ בה עם file_url ו-file_name. ה-file_url הוא קישור חתום, בתוקף ל-24 שעות כברירת מחדל; אפשר להאריך אותו עד 30 ימים בהגדרות סביבת העבודה, תחת "תוקף קישורים לקבצים". השרת שלכם מוריד את הקובץ מהקישור ושומר אותו היכן שמתאים לכם (S3, Google Cloud Storage או אחסון פנימי). ניסיון חוזר נשלח עם קישורים חתומים מחדש, כך שגם משלוח שהתעכב מקבל קישור תקף.',
 },
 {
 question: 'איך מתמודדים עם כפילויות (idempotency)?',
 answer: 'כל הניסיונות של אותו משלוח נושאים את אותו X-Formy-Delivery בכותרת. שמרו את ה-ID הזה בצד שלכם וסרבו לעבד פעמיים אותו ID — כך גם אם השרת שלכם שמר את הליד אבל ענה אחרי יותר מ-10 שניות, הניסיון החוזר לא ייצור ליד כפול ב-CRM. כלי שלא קורא כותרות, כמו Google Apps Script, יכול לזהות כפילות לפי submission_id.',
 },
 {
 question: 'אפשר להגביל את ה-Endpoint לכתובות IP של Formy?',
 answer: 'אנחנו לא מפרסמים רשימה קבועה של כתובות IP שמהן Formy שולחת, ולכן אל תבנו על IP allowlisting. ההגנה הנכונה היא אימות החתימה: היא מוכיחה שהבקשה הגיעה מ-Formy ושלא שונתה בדרך, גם בענן שבו כתובות ה-IP משתנות. אם השרת שלכם מאחורי WAF, אפשר להוסיף כותרת מותאמת עם מפתח משלכם ולסנן לפיה.',
 },
 {
 question: 'מה ההבדל בין Webhook ל-API של Formy?',
 answer: 'Webhook הוא Push — אנחנו שולחים אליכם הודעה ברגע שיש הגשה חדשה, בלי שתצטרכו לשאול. API הוא Pull — אתם פונים אלינו ושואלים "מה ההגשות שיש לי?". לרוב התרחישים Webhook עדיף כי הוא בזמן אמת וחוסך polling, אבל ה-API שימושי כשרוצים לעבור על נתונים היסטוריים, לבצע חיפוש מורכב או לשלב ב-ETL מתוזמן.',
 },
 {
 question: 'איך Formy עוזרת לתאימות לחוק הגנת הפרטיות הישראלי?',
 answer: 'אפשר להגדיר לכל טופס תקופת שמירה עם מחיקה אוטומטית, ולייצא את התגובות. תגובה שנמחקה לא תישלח ב-Webhook, גם אם עוד ממתין לה ניסיון חוזר. מטא-נתונים כמו כתובת IP נשמרים רק אם הפעלתם את זה בהגדרות הטופס (זמין ממסלול Basic ומעלה). הנתונים מאוחסנים בענן AWS באזור us-east-1 בארצות הברית — Formy פועלת מאזור אחד בלבד ואינה מציעה בחירת אזור אחסון. העברת המידע לארצות הברית נעשית בכפוף לתקנות הגנת הפרטיות (העברת מידע למאגרים שמחוץ לגבולות המדינה), התשס"א-2001.',
 },
 {
 question: 'אפשר לחבר את הטופס למעקב המרות (GA4, Meta) ול-BI?',
 answer: 'כן, וזה אחד התרחישים הנפוצים. כל תגובה מגיעה ב-Webhook בזמן אמת, ואם הטופס נפתח מקישור של קמפיין, גם עם פרטי ה-UTM ומזהי הקליק (gclid, fbclid ועוד) בשדה attribution. כך אפשר להעביר כל הגשה ל-GA4, ל-Meta Pixel (Conversions API) או ל-data warehouse כמו BigQuery ו-Snowflake — ישירות או דרך Segment, Make ו-Zapier — לספור אותה כהמרה ולשייך אותה לקמפיין שהביא אותה. כך אפשר לחבר את ה-CRM ל-BI, למדוד עלות לליד (CPL) ו-ROI אמיתי לכל ערוץ. למדידת המעורבות בתוך הטופס עצמו (צפיות, התחלות, נטישות) משלימים עם אנליטיקת הטפסים של Formy, מ-Basic.',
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
 ogImageAlt: () => `${appName.value} — Webhook לטופס בעברית עם JSON, HMAC ו-Retries`,
 twitterCard: 'summary_large_image',
 twitterTitle: seoTitle,
 twitterDescription: seoDescription,
 twitterImage: ogImage,
 breadcrumbs: [
 { name: 'בית', url: '/' },
 { name: 'יכולות', url: '/features' },
 { name: 'Webhooks לטפסים', url: '/features/webhooks' },
 ],
})

useHead({
 script: [
 {
 type: 'application/ld+json',
 key: 'wh-webpage-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'WebPage',
 '@id': `${canonicalUrl.value}#webpage`,
 url: canonicalUrl.value,
 name: seoTitle.value,
 description: seoDescription.value,
 headline: 'Webhook לטופס: שליחת תוצאות בזמן אמת ל-CRM, ל-ERP ולשרת הפנימי',
 inLanguage: 'he-IL',
 datePublished: '2026-05-24',
 dateModified: lastUpdatedIso,
 isPartOf: seoOrigin.value ? { '@id': `${seoOrigin.value}/#website` } : undefined,
 publisher: seoOrigin.value ? { '@id': `${seoOrigin.value}/#organization` } : undefined,
 primaryImageOfPage: {
 '@type': 'ImageObject',
 url: absoluteAsset(settingsShot.jpg),
 width: settingsShot.width,
 height: settingsShot.height,
 caption: settingsShot.caption,
 },
 about: [
 { '@type': 'Thing', name: 'Webhook לטופס' },
 { '@type': 'Thing', name: 'form webhook integration' },
 { '@type': 'Thing', name: 'HMAC SHA-256 signing' },
 { '@type': 'Thing', name: 'CRM integration' },
 { '@type': 'Thing', name: 'conversion tracking' },
 ],
 mainEntity: { '@id': `${canonicalUrl.value}#software` },
 })),
 },
 {
 type: 'application/ld+json',
 key: 'wh-software-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'SoftwareApplication',
 '@id': `${canonicalUrl.value}#software`,
 name: appName.value,
 applicationCategory: 'BusinessApplication',
 applicationSubCategory: 'Online Form Builder with Webhooks',
 operatingSystem: 'Web',
 inLanguage: 'he-IL',
 url: canonicalUrl.value,
 description: seoDescription.value,
 featureList: valueProps
 .map((v) => v.title)
 .concat(securityPoints.map((s) => s.title))
 .concat(reliabilityPoints.map((r) => r.title)),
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
 key: 'wh-howto-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'HowTo',
 '@id': `${canonicalUrl.value}#howto`,
 name: `איך מחברים Webhook לטופס ב-${appName.value}`,
 description: 'תהליך 4 שלבים להוספת Webhook לטופס Formy: הגדרת Endpoint וסוד, אימות חתימה, תגובת בדיקה ופרסום.',
 inLanguage: 'he-IL',
 totalTime: 'PT10M',
 tool: [{ '@type': 'HowToTool', name: appName.value }],
 step: workflowSteps.map((step, index) => ({
 '@type': 'HowToStep',
 position: index + 1,
 name: step.title,
 text: step.description,
 url: `${canonicalUrl.value}#workflow`,
 })),
 })),
 },
 {
 type: 'application/ld+json',
 key: 'wh-events-itemlist-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'ItemList',
 '@id': `${canonicalUrl.value}#events`,
 name: 'אירועי Webhook הנתמכים ב-Formy',
 itemListOrder: 'https://schema.org/ItemListUnordered',
 numberOfItems: webhookEvents.length,
 itemListElement: webhookEvents.map((event, index) => ({
 '@type': 'ListItem',
 position: index + 1,
 name: event.name,
 description: `${event.title} — ${event.description}`,
 })),
 })),
 },
 {
 type: 'application/ld+json',
 key: 'wh-usecases-itemlist-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'ItemList',
 '@id': `${canonicalUrl.value}#use-cases`,
 name: 'תרחישי שימוש של Webhook לטופס Formy',
 itemListOrder: 'https://schema.org/ItemListUnordered',
 numberOfItems: useCases.length,
 itemListElement: useCases.map((useCase, index) => ({
 '@type': 'ListItem',
 position: index + 1,
 name: useCase.label,
 description: useCase.description,
 })),
 })),
 },
 {
 type: 'application/ld+json',
 key: 'wh-faq-jsonld',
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

<style scoped>
details > summary::-webkit-details-marker {
 display: none;
}
</style>
