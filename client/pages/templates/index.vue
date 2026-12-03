<template>
 <div dir="rtl" class="tpl-index flex flex-1 flex-col bg-surface">
 <main
 id="main"
 tabindex="-1"
 class="flex-1"
 >
 <FormUnavailable
   v-if="catalogUnavailable"
   title="התבניות לא נטענו"
   description="מאגר התבניות אינו זמין כרגע. אפשר לנסות שוב בעוד רגע."
   :retrying="fetching"
   @retry="refetch"
 />
 <template v-else>
 <!--
 Hero — Hebrew-first H1 targeting "תבניות טפסים" / "טפסים מוכנים בעברית"
 with a quantified value prop ({{ count }}+ templates, עברית מלאה, free) so
 crawlers and users see immediate relevance above the fold. The
 atmosphere block matches the home landing page so the surface feels
 consistent across the marketing tree.
 -->
 <section class="tpl-hero relative overflow-hidden border-b border-ink-100/80 bg-gradient-to-b from-white/96 to-surface-sunken/70 py-14 sm:py-20">
 <div aria-hidden="true" class="pointer-events-none absolute inset-x-0 -top-24 h-64 bg-brand-gradient opacity-[0.06] blur-3xl" />
 <div class="relative mx-auto max-w-4xl px-4 text-center sm:px-6 lg:px-8">
 <h1 class="text-balance text-3xl font-bold leading-tight tracking-tight text-ink-900 sm:text-4xl lg:text-5xl">
 מאגר תבניות טפסים בעברית
 </h1>
 <p class="mx-auto mt-4 max-w-2xl text-pretty text-base leading-relaxed text-ink-600 sm:text-lg">
 {{ totalCount > 0 ? `${totalCount} תבניות מוכנות לשימוש` : 'מאגר תבניות מוכנות לשימוש' }} —
 טפסי הרשמה, יצירת קשר, הזמנות, משוב, מועמדות לעבודה, חוזים ועוד.
 כל תבנית נפתחת במחולל הגרירה של מערכת הטפסים של Formy — מתאימים שדות, מוסיפים לוגיקה
 וחתימה דיגיטלית, מחברים אוטומציות, ומעלים לאוויר תוך דקות.
 </p>
 <div class="mt-7 flex flex-wrap items-center justify-center gap-3">
 <a
 href="#all-templates"
 class="inline-flex min-h-11 items-center justify-center rounded-full bg-brand-gradient-strong px-6 py-2.5 text-sm font-semibold text-white shadow-glow-brand t-default hover:shadow-lg hover:brightness-105"
 >
 דפדפו בתבניות
 </a>
 <NuxtLink
 :to="{ name: 'forms-create-guest' }"
 class="inline-flex min-h-11 items-center justify-center rounded-full border border-ink-200 bg-white px-6 py-2.5 text-sm font-semibold text-ink-800 t-default hover:border-ink-300 hover:bg-ink-50"
 >
 התחילו טופס מאפס
 </NuxtLink>
 </div>
 <ContentProvenanceNote class="mx-auto mt-6 max-w-2xl text-sm leading-6 text-ink-600" :last-verified="null" />
 </div>
 </section>

 <!--
 Full searchable templates list. Anchored as #all-templates so the
 hero CTA can jump straight here. TemplatesList ships its own
 Type/Industry filter and search input, so we hand it the full
 collection and let it filter.
 -->
 <section id="all-templates" class="scroll-mt-20 px-4 py-12 sm:px-6 sm:py-16 lg:px-8">
 <div class="mx-auto max-w-7xl">
 <div class="mx-auto max-w-2xl text-center">
 <h2 class="text-2xl font-bold tracking-tight text-ink-900 sm:text-3xl">כל התבניות</h2>
 <p class="mt-3 text-base text-ink-600">חיפוש חופשי, סינון לפי סוג ותחום, ותצוגה מקדימה בלחיצה.</p>
 </div>
 <div class="mt-8 surface-glass rounded-2xl p-4 sm:p-6">
 <TemplatesList :templates="templates" :loading="loading" />
 </div>
 </div>
 </section>

 <!--
 What a template gives you. Moved from the former form-templates feature page when it
 merged here (the 4 Nov 2026 verdict, executed 26 Nov 2026), with its two
 real captures.
 -->
 <section id="how-templates-work" class="border-y border-ink-100 bg-white px-4 py-12 sm:px-6 sm:py-16 lg:px-8" aria-labelledby="tpl-how-heading">
 <div class="mx-auto max-w-4xl">
 <h2 id="tpl-how-heading" class="text-2xl font-bold tracking-tight text-ink-900 sm:text-3xl">מה מקבלים כשבוחרים תבנית</h2>
 <p class="mt-4 text-base leading-7 text-ink-600">
 תבנית היא נקודת התחלה לטפסים דיגיטליים: לחיצה על "שימוש בתבנית" יוצרת ממנה טופס חדש בסביבת העבודה שלכם, כטיוטה. השדות, מעברי העמוד וההסברים כבר בנויים, ואפשר לשנות בעורך כל אחד מהם, להוסיף שדות, לשנות עיצוב ולקבוע הגדרות. התבנית המקורית לא משתנה, ואוטומציות כמו Webhook או Google Sheets מחברים לטופס בנפרד.
 </p>
 <figure class="mt-8">
 <picture>
 <CaptureSources
 :jpg="createdEditorShot.jpg"
 :webp="createdEditorShot.webp"
 sizes="(min-width: 944px) 896px, calc(100vw - 2rem)"
 />
 <img
 :src="publicAssetUrl(createdEditorShot.jpg)"
 :alt="createdEditorShot.alt"
 :width="createdEditorShot.width"
 :height="createdEditorShot.height"
 class="h-auto w-full rounded-lg border border-ink-200 bg-white shadow-sm"
 loading="lazy"
 decoding="async"
 >
 </picture>
 <figcaption class="mt-3 text-sm leading-6 text-ink-600">{{ createdEditorShot.caption }}</figcaption>
 </figure>
 <p class="mt-8 text-base leading-7 text-ink-600">
 לפני שבוחרים, עמוד התבנית מראה מה כבר בנוי בטופס שלה, וליד כל יכולת את המסלול שהיא דורשת כשהיא לא בחינמי.
 </p>
 <figure class="mt-6" data-testid="tpl-built-with-figure">
 <picture>
 <source
 media="(max-width: 639px)"
 :srcset="publicAssetUrl(builtWithShots.phone.webp)"
 type="image/webp"
 :width="builtWithShots.phone.width"
 :height="builtWithShots.phone.height"
 >
 <source
 media="(max-width: 639px)"
 :srcset="publicAssetUrl(builtWithShots.phone.jpg)"
 type="image/jpeg"
 :width="builtWithShots.phone.width"
 :height="builtWithShots.phone.height"
 >
 <CaptureSources
 :jpg="builtWithShots.desktop.jpg"
 :webp="builtWithShots.desktop.webp"
 sizes="(min-width: 944px) 896px, calc(100vw - 2rem)"
 />
 <img
 :src="publicAssetUrl(builtWithShots.desktop.jpg)"
 :alt="builtWithShots.alt"
 :width="builtWithShots.desktop.width"
 :height="builtWithShots.desktop.height"
 class="h-auto w-full rounded-lg border border-ink-200 bg-white shadow-sm"
 loading="lazy"
 decoding="async"
 >
 </picture>
 <figcaption class="mt-3 text-sm leading-6 text-ink-600">{{ builtWithShots.caption }}</figcaption>
 </figure>
 </div>
 </section>

 <!--
 Quick category nav — type cards. Hand-curated set of 8 high-intent
 types (contact, registration, order, feedback, etc.); each card is
 an internal link to /templates/types/{slug}, which is both the UX
 shortcut and a dense internal-linking signal that helps the type
 hub pages rank for "<type> בעברית" long-tail queries.
 -->
 <section class="tpl-types border-b border-ink-100 bg-surface px-4 py-12 sm:px-6 sm:py-16 lg:px-8">
 <div class="mx-auto max-w-7xl">
 <div class="mx-auto max-w-2xl text-center">
 <h2 class="text-2xl font-bold tracking-tight text-ink-900 sm:text-3xl">תבניות לפי סוג</h2>
 <p class="mt-3 text-base text-ink-600">בחרו את סוג הטופס שאתם צריכים — מאיסוף פרטים פשוט ועד הסכמים משפטיים.</p>
 </div>
 <ul class="mt-8 grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4">
 <li v-for="type in featuredTypes" :key="type.slug">
 <NuxtLink
 :to="{ name: 'templates-types-slug', params: { slug: type.slug } }"
 class="tpl-cat-card group flex h-full flex-col items-start rounded-2xl border border-ink-100 bg-white p-4 t-default hover:-translate-y-0.5 hover:border-brand-200 hover:shadow-md sm:p-5"
 >
 <span class="flex h-10 w-10 items-center justify-center rounded-lg bg-brand-50 text-brand-600 text-lg font-semibold">
 <LandingIcon
  v-if="type.icon"
  :name="type.icon"
  class="h-5 w-5"
 />
 <template v-else>{{ type.glyph }}</template>
 </span>
 <h3 class="mt-3 text-sm font-semibold tracking-tight text-ink-900 sm:text-base">
 {{ type.name }}
 </h3>
 <span class="mt-2 inline-flex items-center gap-1 text-xs text-brand-600 opacity-0 t-default group-hover:opacity-100">
 לצפייה בתבניות
 <LandingIcon name="arrowLeft" class="h-3 w-3" />
 </span>
 </NuxtLink>
 </li>
 </ul>
 </div>
 </section>

 <!--
 Industry quick-nav. Same internal-linking play but funnels the
 crawler toward /templates/industries/{slug} hub pages.
 -->
 <section class="tpl-industries bg-surface-muted px-4 py-12 sm:px-6 sm:py-16 lg:px-8">
 <div class="mx-auto max-w-7xl">
 <div class="mx-auto max-w-2xl text-center">
 <h2 class="text-2xl font-bold tracking-tight text-ink-900 sm:text-3xl">תבניות לפי תחום</h2>
 <p class="mt-3 text-base text-ink-600">תבניות לפי תחום הפעילות: נדל"ן ומשאבי אנוש, בנייה ורכב, חנויות ומפעלים, גנים וקייטנות.</p>
 </div>
 <ul class="mt-8 grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4">
 <li v-for="industry in featuredIndustries" :key="industry.slug">
 <NuxtLink
 :to="{ name: 'templates-industries-slug', params: { slug: industry.slug } }"
 class="tpl-cat-card group flex h-full flex-col items-start rounded-2xl border border-ink-100 bg-white p-4 t-default hover:-translate-y-0.5 hover:border-brand-200 hover:shadow-md sm:p-5"
 >
 <span class="flex h-10 w-10 items-center justify-center rounded-lg bg-brand-50 text-brand-600 text-lg font-semibold">
 <LandingIcon
  v-if="industry.icon"
  :name="industry.icon"
  class="h-5 w-5"
 />
 <template v-else>{{ industry.glyph }}</template>
 </span>
 <h3 class="mt-3 text-sm font-semibold tracking-tight text-ink-900 sm:text-base">
 {{ industry.name }}
 </h3>
 <span class="mt-2 inline-flex items-center gap-1 text-xs text-brand-600 opacity-0 t-default group-hover:opacity-100">
 לצפייה בתבניות
 <LandingIcon name="arrowLeft" class="h-3 w-3" />
 </span>
 </NuxtLink>
 </li>
 </ul>
 <div class="mt-8 text-center">
 <NuxtLink
 :to="{ name: 'sitemap' }"
 class="inline-flex items-center gap-1 text-sm font-medium text-brand-600 hover:text-brand-700 hover:underline"
 >
 כל הסוגים והתחומים במאגר
 <LandingIcon name="arrowLeft" class="h-3.5 w-3.5" />
 </NuxtLink>
 </div>
 </div>
 </section>

 <section class="tpl-popular border-b border-ink-100 bg-surface px-4 py-12 sm:px-6 sm:py-16 lg:px-8">
 <div class="mx-auto max-w-7xl">
 <div class="mx-auto max-w-2xl text-center">
 <h2 class="text-2xl font-bold tracking-tight text-ink-900 sm:text-3xl">תבניות מבוקשות בישראל</h2>
 <p class="mt-3 text-base text-ink-600">קישורים מהירים לטפסים ולתבניות נפוצים.</p>
 </div>
 <ul class="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
 <li v-for="link in popularTemplateLinks" :key="link.label">
 <NuxtLink
 :to="link.to"
 class="group flex h-full flex-col rounded-2xl border border-ink-100 bg-white p-4 text-end t-default hover:-translate-y-0.5 hover:border-brand-200 hover:shadow-md sm:p-5"
 >
 <h3 class="text-sm font-semibold tracking-tight text-ink-900 sm:text-base">
 {{ link.label }}
 </h3>
 <p class="mt-2 text-xs leading-relaxed text-ink-500 sm:text-sm">
 {{ link.description }}
 </p>
 <span class="mt-4 inline-flex items-center gap-1 text-xs font-medium text-brand-600 opacity-0 t-default group-hover:opacity-100">
 פתיחת התבנית
 <LandingIcon name="arrowLeft" class="h-3 w-3" />
 </span>
 </NuxtLink>
 </li>
 </ul>
 <SigningReportMention
 class="mx-auto mt-10 max-w-3xl"
 :prefer="['finding-templates']"
 />
 </div>
 </section>

 <!--
 Product-bridge — captures the "I want a forms tool" searcher who lands on
 the templates hub but is really after the SYSTEM. Keyword-rich category
 links pass internal-link equity DOWN to the canonical owners of the product
 head terms (מערכת טפסים => /solutions/digital-forms;
 טופס חכם => /features/ai-form-builder) and reinforce the hub's topical
 association with them. Each anchor's text IS the head term it targets.
 -->
 <section class="tpl-product border-b border-ink-100 bg-surface-muted px-4 py-12 sm:px-6 sm:py-16 lg:px-8">
 <div class="mx-auto max-w-7xl">
 <div class="mx-auto max-w-2xl text-center">
 <h2 class="text-2xl font-bold tracking-tight text-ink-900 sm:text-3xl">מחפשים מערכת טפסים, לא רק תבנית?</h2>
 <p class="mt-3 text-base text-ink-600">
 התבניות הן ההתחלה — מאחוריהן עומדת מערכת טפסים מלאה בעברית: מחולל גרירה, בניית טופס
 חכם ב-AI, לוגיקה מותנית וחתימה דיגיטלית. בחרו את היכולת שאתם צריכים:
 </p>
 </div>
 <ul class="mt-8 grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 lg:grid-cols-3">
 <li v-for="item in productBridgeLinks" :key="item.to">
 <NuxtLink
 :to="item.to"
 class="tpl-cat-card group flex h-full flex-col items-start rounded-2xl border border-ink-100 bg-white p-5 t-default hover:-translate-y-0.5 hover:border-brand-200 hover:shadow-md"
 >
 <span class="flex h-10 w-10 items-center justify-center rounded-lg bg-brand-50 text-brand-600 text-lg font-semibold">
 <LandingIcon
  v-if="item.icon"
  :name="item.icon"
  class="h-5 w-5"
 />
 <template v-else>{{ item.glyph }}</template>
 </span>
 <h3 class="mt-3 text-base font-semibold tracking-tight text-ink-900">
 {{ item.title }}
 </h3>
 <p class="mt-1.5 text-sm leading-relaxed text-ink-500">
 {{ item.description }}
 </p>
 <span class="mt-4 inline-flex items-center gap-1 text-xs font-medium text-brand-600 opacity-0 t-default group-hover:opacity-100">
 {{ item.cta }}
 <LandingIcon name="arrowLeft" class="h-3 w-3" />
 </span>
 </NuxtLink>
 </li>
 </ul>
 <div class="mt-8 text-center">
 <NuxtLink
 to="/features"
 class="inline-flex items-center gap-1 text-sm font-medium text-brand-600 hover:text-brand-700 hover:underline"
 >
 לכל יכולות מערכת הטפסים
 <LandingIcon name="arrowLeft" class="h-3.5 w-3.5" />
 </NuxtLink>
 </div>
 </div>
 </section>

 <!--
 CAT-TEMPLATES: template-access roundup. The competitive angle for a
 templates hub in this market is not "we have more" — it is that most
 Israeli signing vendors meter the template COUNT itself, and several
 publish no pricing at all. Every figure is read off the vendor's own
 public pricing page and carries a visible verification date, and
 vendors that do NOT cap templates are reported as such. Also the only
 place on the hub that targets the "לחתימה" modifier explicitly.
 -->
 <section id="template-limits" class="tpl-limits scroll-mt-20 border-b border-ink-100 px-4 py-12 sm:px-6 sm:py-16 lg:px-8">
 <div class="mx-auto max-w-5xl">
 <div class="mx-auto max-w-3xl text-center">
 <h2 class="text-2xl font-bold tracking-tight text-ink-900 sm:text-3xl">
 תבניות טפסים לחתימה — מה באמת פתוח לכם, ומה נמדד
 </h2>
 <p class="mt-3 text-base leading-relaxed text-ink-600">
 כשמחפשים תבניות טפסים לחתימה, השאלה המעניינת היא לא כמה תבניות יש בקטלוג אלא בכמה מהן
 מותר לכם להשתמש. חלק מהספקים בישראל מודדים את מספר התבניות עצמו, ואחרים מודדים את מספר
 המסמכים. ריכזנו כמה דוגמאות — כולל ספק שדווקא לא מגביל את מספר התבניות.
 </p>
 </div>

 <div class="mt-8 overflow-x-auto rounded-2xl border border-ink-100 bg-white">
 <table class="w-full min-w-[46rem] border-collapse text-end text-sm">
 <caption class="sr-only">השוואת מכסות תבניות בין ספקי חתימה וטפסים בישראל</caption>
 <thead>
 <tr class="border-b border-ink-100 bg-surface-muted">
 <th scope="col" class="px-4 py-3 font-semibold text-ink-900">ספק</th>
 <th scope="col" class="px-4 py-3 font-semibold text-ink-900">מכסת תבניות</th>
 <th scope="col" class="px-4 py-3 font-semibold text-ink-900">מה נמדד בפועל</th>
 <th scope="col" class="px-4 py-3 font-semibold text-ink-900">מקור</th>
 </tr>
 </thead>
 <tbody>
 <tr
 v-for="row in templateAccessRows"
 :key="row.vendor"
 class="border-b border-ink-50 last:border-0"
 :class="row.isUs ? 'bg-brand-50/40' : ''"
 >
 <th scope="row" class="px-4 py-3 text-end font-semibold text-ink-900">{{ row.vendor }}</th>
 <td class="px-4 py-3 text-ink-700">{{ row.templates }}</td>
 <td class="px-4 py-3 text-ink-600">{{ row.capped }}</td>
 <td class="px-4 py-3 text-ink-500">
 <NuxtLink v-if="row.sourceTo" :to="row.sourceTo" class="text-brand-600 hover:underline">
 {{ row.source }}
 </NuxtLink>
 <a
 v-else-if="row.sourceHref"
 :href="row.sourceHref"
 target="_blank"
 rel="nofollow noopener"
 class="text-brand-600 hover:underline"
 >{{ row.source }}</a>
 <span v-else>{{ row.source }}</span>
 </td>
 </tr>
 </tbody>
 </table>
 </div>

 <p class="mt-4 text-xs leading-relaxed text-ink-500">
 כל הנתונים בטבלה נקראו מעמודי המחירון הפומביים של הספקים בתאריך <time :datetime="TEMPLATE_DATA_VERIFIED_ISO">{{ TEMPLATE_DATA_VERIFIED_ON }}</time>,
 והמחירים בה הם מחירי מחירון ללא מע"מ. מחירונים משתנים — כדאי לאמת מול הספק לפני החלטה.
 מספרי Formy מתייחסים למסלולים המפורסמים בעמוד המסלולים.
 </p>

 <div class="mt-8 grid gap-4 sm:grid-cols-2">
 <div class="rounded-2xl border border-ink-100 bg-surface-muted p-5">
 <h3 class="text-base font-semibold tracking-tight text-ink-900">לפי מה השווינו</h3>
 <ul class="mt-3 space-y-2 text-sm leading-relaxed text-ink-600">
 <li>נספרה רק מכסת התבניות כפי שהיא מופיעה במחירון הפומבי של הספק — לא בהצעות מחיר אישיות.</li>
 <li>ספק שאין לו מחירון פומבי לא נכלל בטבלה, ולא הוערך בניחוש.</li>
 <li>ספק שאינו מגביל תבניות מדווח ככזה, גם כשזה לא מחמיא לנו.</li>
 <li>מחירים מוצגים כפי שהספק מציג אותם — ללא מע"מ, ובציון אם התשלום שנתי או חודשי.</li>
 </ul>
 </div>
 <div class="rounded-2xl border border-ink-100 bg-surface-muted p-5">
 <h3 class="text-base font-semibold tracking-tight text-ink-900">מה זה אומר בפועל</h3>
 <p class="mt-3 text-sm leading-relaxed text-ink-600">
 אם אתם מחתימים על אותם שלושה-ארבעה מסמכים קבועים, מכסת תבניות נמוכה כמעט לא תורגש.
 אם אתם מנהלים ספרייה של הסכמים, טפסי קליטה, הצהרות ואישורים לפי מחלקה או לקוח —
 מכסה כזאת היא בדיוק מה שיעצור אתכם, ולעיתים היא זו שמכתיבה שדרוג מסלול.
 ב-Formy כל המאגר פתוח בכל מסלול, ומספר הטפסים אינו מוגבל; מה שנמדד הוא מסמכים שנחתמים.
 </p>
 <NuxtLink
 to="/pricing"
 class="mt-4 inline-flex items-center gap-1 text-sm font-semibold text-brand-600 hover:text-brand-700 hover:underline"
 >
 לבדוק את המסלולים
 <LandingIcon name="arrowLeft" class="h-3.5 w-3.5" />
 </NuxtLink>
 </div>
 </div>
 </div>
 </section>

 <!--
 Long-form SEO content. Two H2-led blocks targeting the informational
 queries that bring users to a templates index ("מה זו תבנית טופס",
 "איך לבחור"). Crawler-visible, useful for users who want context
 before diving in. Kept short and grounded in real Formy capabilities
 to avoid filler.
 -->
 <section class="tpl-seo border-y border-ink-100 bg-surface-muted px-4 py-12 sm:px-6 sm:py-16 lg:px-8">
 <div class="mx-auto max-w-3xl space-y-10 text-ink-700">
 <div>
 <h2 class="text-2xl font-bold tracking-tight text-ink-900 sm:text-3xl">מה זו תבנית טופס?</h2>
 <p class="mt-4 text-base leading-relaxed sm:text-lg">
 תבנית טופס היא טופס דיגיטלי מוכן מראש — שדות, ולידציה, עיצוב וטקסטים — שמכיל את המבנה
 הטיפוסי לסוג מסוים של איסוף מידע. במקום לבנות טופס מאפס בכל פעם, בוחרים תבנית
 קרובה למה שצריכים, מתאימים שדות וכותרות, ומפרסמים. כל תבנית ב-Formy כתובה בעברית ומוצגת
 מימין לשמאל, ואפשר להוסיף לה חתימה דיגיטלית, ייצוא PDF ואינטגרציות לאימייל, Google Sheets,
 Slack (ב-Basic ומעלה), Webhooks ועוד.
 </p>
 </div>
 <div>
 <h2 class="text-2xl font-bold tracking-tight text-ink-900 sm:text-3xl">איך לבחור תבנית מתאימה?</h2>
 <ol class="mt-4 list-inside list-decimal space-y-3 text-base leading-relaxed sm:text-lg">
 <li>
 <strong class="font-semibold text-ink-900">התחילו מהסוג</strong> —
 האם אתם אוספים פרטי קשר, רושמים לאירוע, מקבלים הזמנה או חותמים על חוזה?
 סוג הטופס קובע את השדות הבסיסיים והוולידציה.
 </li>
 <li>
 <strong class="font-semibold text-ink-900">סננו לפי תחום</strong> —
 תבנית להרשמה לחוג ילדים שונה מתבנית הרשמה לכנס מקצועי. בחירה לפי תחום
 פותחת תבניות עם שדות וטקסטים שמכוונים לקהל היעד שלכם.
 </li>
 <li>
 <strong class="font-semibold text-ink-900">התאימו</strong> —
 לכל תבנית אפשר להוסיף ולהסיר שדות, לשנות תוויות לעברית מותאמת לעסק, להגדיר
 לוגיקת תנאים (הצגה/הסתרה לפי תשובה), ולחבר אוטומציות. אין מנעולים — התבנית
 היא נקודת התחלה, לא סוף.
 </li>
 <li>
 <strong class="font-semibold text-ink-900">פרסמו</strong> —
 קישור ציבורי, embed לאתר Wix/WordPress/Shopify, או QR לדפוס. כל הגשה מתועדת,
 נשלחת אוטומטית לאן שצריך, וזמינה גם כ-PDF.
 </li>
 </ol>
 </div>
 <div>
 <h2 class="text-2xl font-bold tracking-tight text-ink-900 sm:text-3xl">מתבנית בודדת למערכת טפסים שלמה</h2>
 <p class="mt-4 text-base leading-relaxed sm:text-lg">
 התבניות הן נקודת ההתחלה — מאחוריהן עומדת <NuxtLink to="/solutions/digital-forms" class="font-medium text-brand-600 hover:underline">מערכת טפסים בעברית מלאה</NuxtLink> עם מחולל גרירה, לוגיקת תנאים, ולידציות וניקוד אוטומטי. כל תבנית שבוחרים נפתחת ישירות בעורך לעריכה חופשית, וכל הטפסים, התגובות והקבצים מנוהלים בדשבורד אחד.
 </p>
 <p class="mt-4 text-base leading-relaxed sm:text-lg">
 רוצים <NuxtLink to="/features/ai-form-builder" class="font-medium text-brand-600 hover:underline">לבנות טופס חכם</NuxtLink> כמעט לבד? מתארים אותו במשפט אחד וה-AI מקים אותו, או מתחילים מתבנית קרובה ומתאימים. צריך טופס ארוך? <NuxtLink to="/features/multi-step-forms" class="font-medium text-brand-600 hover:underline">טפסים מרובי שלבים</NuxtLink> מפצלים אותו לשלבים נוחים — והכול נשאר בעברית מלאה ובתצוגת RTL.
 </p>
 </div>
 </div>
 </section>

 <!--
 FAQ accordion + FAQPage JSON-LD (emitted from the setup script below;
 a literal script tag in this comment would stop Nuxt reading definePageMeta).
 Per Google's policy the answers must be visible on-page, which is
 what these <details>/<summary> elements provide. Same pattern as
 LandingFaq.vue on the home page.
 -->
 <section class="tpl-faq px-4 py-12 sm:px-6 sm:py-16 lg:px-8">
 <div class="mx-auto max-w-3xl">
 <div class="mx-auto max-w-2xl text-center">
 <h2 class="text-2xl font-bold tracking-tight text-ink-900 sm:text-3xl">שאלות נפוצות על תבניות טפסים</h2>
 </div>
 <ul class="mt-10 space-y-3 sm:space-y-4">
 <li
 v-for="item in faq"
 :key="item.key"
 class="rounded-2xl border border-ink-100 bg-white t-default hover:border-brand-200 hover:shadow-sm"
 >
 <details class="group">
 <summary class="flex cursor-pointer list-none items-center justify-between gap-4 px-5 py-4 sm:px-6 sm:py-5">
 <h3 class="text-base font-semibold tracking-tight text-ink-900 sm:text-lg">
 {{ item.question }}
 </h3>
 <span aria-hidden="true" class="ms-2 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand-50 text-brand-600 t-default group-open:rotate-45 group-open:bg-brand-600 group-open:text-white">
 <svg viewBox="0 0 20 20" class="h-4 w-4" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M10 4v12M4 10h12" /></svg>
 </span>
 </summary>
 <div class="px-5 pb-5 sm:px-6 sm:pb-6 -mt-1 text-sm leading-relaxed text-ink-700 sm:text-base">
 <p>{{ item.answer }}</p>
 <NuxtLink
 v-if="item.link"
 :to="item.link.to"
 class="mt-3 inline-block font-semibold text-brand-700 underline underline-offset-2 hover:text-brand-800"
 >
 {{ item.link.label }}
 </NuxtLink>
 </div>
 </details>
 </li>
 </ul>
 </div>
 </section>

 <!-- Final CTA — close the loop for visitors who scrolled past everything. -->
 <section class="tpl-cta border-t border-ink-100 bg-surface px-4 py-14 sm:px-6 sm:py-20 lg:px-8">
 <div class="mx-auto max-w-3xl text-center">
 <h2 class="text-2xl font-bold tracking-tight text-ink-950 sm:text-4xl">
 מצאתם את התבנית? <span class="text-brand-gradient">בואו נבנה.</span>
 </h2>
 <p class="mx-auto mt-4 max-w-xl text-base leading-relaxed text-ink-600 sm:text-lg">
 חינם, בעברית, בלי כרטיס אשראי. התבנית שלכם תהיה באוויר תוך דקות.
 </p>
 <div class="mt-7">
 <NuxtLink
 :to="{ name: 'forms-create-guest' }"
 class="inline-flex min-h-11 items-center justify-center rounded-full bg-brand-gradient-strong px-7 py-3 text-base font-semibold text-white shadow-glow-brand t-default hover:shadow-lg hover:brightness-105"
 >
 התחילו טופס חדש
 </NuxtLink>
 </div>
 </div>
 </section>
 </template>
 </main>

 <!-- After </main>: the custom-build form and the site footer are the same
 on every template page, so they are not this page's main content. -->
 <TemplatePageFooter class="mt-4" />
 </div>
</template>

<script setup>
import ContentProvenanceNote from '~/components/global/ContentProvenanceNote.vue'
import TemplatePageFooter from "~/components/pages/templates/TemplatePageFooter.vue"
import TemplatesList from "~/components/pages/templates/TemplatesList.vue"
import SigningReportMention from "~/components/pages/reports/SigningReportMention.vue"
import { useTemplateMeta } from "~/composables/data/useTemplateMeta"
import { useTemplateRequestState } from "~/composables/data/useTemplateRequestState"
import { FALLBACK_PLAN_MATRIX } from '~/lib/billing/plan-matrix.js'
import CaptureSources from '~/components/pages/CaptureSources.vue'
import { TEMPLATE_CREATED_EDITOR_SCREENSHOT } from '~/data/seo/feature-hero-screenshots.js'
import { TEMPLATE_BUILT_WITH_SCREENSHOTS } from '~/data/seo/template-built-with-screenshots.js'

definePageMeta({
 layout: 'templates',
})

const { t } = useI18n()
const route = useRoute()
const hasSearch = computed(() => Boolean(route.query.search))
const { types: typesMap, industries: industriesMap } = useTemplateMeta()
const runtimeConfig = useRuntimeConfig()
const appName = computed(() => runtimeConfig.public.appName || 'Formy')
const seoOrigin = computed(() => String(runtimeConfig.public.appUrl || '').replace(/\/$/, ''))
const canonicalUrl = computed(() => (seoOrigin.value ? `${seoOrigin.value}/templates` : '/templates'))
const publicAssetUrl = usePublicAssetUrl()
const createdEditorShot = TEMPLATE_CREATED_EDITOR_SCREENSHOT
const builtWithShots = TEMPLATE_BUILT_WITH_SCREENSHOTS

const catalogQuery = useTemplates().list({
  params: { summary: true, public_only: true },
  localize: 'card',
})
const { data: templates, isLoading: loading, isFetching: fetching, refetch, suspense } = catalogQuery

if (import.meta.server) {
 await suspense()
}
const { unavailable: catalogUnavailable } = useTemplateRequestState(catalogQuery, 'public-catalog', { catalog: true })
const localizedTemplates = computed(() => (Array.isArray(templates.value) ? templates.value : []))
const totalCount = computed(() => localizedTemplates.value?.length || 0)

// Curated featured categories. Each entry must exist in
// data/forms/templates/types.json or industries.json. Glyphs are simple
// inline <LandingIcon> SVG paths. Emoji/dingbats lived here once, but every
// one of them falls outside the preloaded Rubik subset's unicode-range and
// pulled the full 110 KB variable face onto the LCP path (see
// test/unit/seo-font-subset-guard.test.ts). Slugs that are missing from
// the maps at runtime (because the upstream JSON dropped them) are
// silently filtered out so the page stays dense.
const FEATURED_TYPE_SLUGS = [
 { slug: 'contact_forms', icon: 'mail' },
 { slug: 'registration_forms', icon: 'check' },
 { slug: 'application_forms', icon: 'note' },
 { slug: 'order_forms', icon: 'cart' },
 { slug: 'feedback_forms', icon: 'star' },
 { slug: 'quote_forms', glyph: '₪' },
 { slug: 'non-disclosure_forms', icon: 'lock' },
]

// The industry hubs that stay in the index (helpful content audit, 2026-11-05).
const FEATURED_INDUSTRY_SLUGS = [
 { slug: 'real_estate_forms', icon: 'home' },
 { slug: 'human_resources_forms', icon: 'people' },
 { slug: 'construction_forms', icon: 'building' },
 { slug: 'automotive_forms', icon: 'wrench' },
 { slug: 'retail_forms', icon: 'cart' },
 { slug: 'manufacturing_forms', icon: 'clipboard' },
 { slug: 'childcare_forms', icon: 'heart' },
 { slug: 'summer_camps_forms', icon: 'calendar' },
]

const featuredTypes = computed(() =>
 FEATURED_TYPE_SLUGS
 .map(({ slug, glyph, icon }) => {
 const meta = typesMap.get(slug)
 if (!meta?.name) return null
 return { slug, name: meta.name, glyph, icon }
 })
 .filter(Boolean)
)

const featuredIndustries = computed(() =>
 FEATURED_INDUSTRY_SLUGS
 .map(({ slug, glyph, icon }) => {
 const meta = industriesMap.get(slug)
 if (!meta?.name) return null
 return { slug, name: meta.name, glyph, icon }
 })
 .filter(Boolean)
)

const popularTemplateLinks = [
 {
 label: 'טופס 101 להורדה PDF',
 description: 'קישור ל-PDF הרשמי של רשות המסים להדפסה, בחינם וללא הרשמה, והסבר על חלקי הטופס.',
 to: { name: 'templates-slug', params: { slug: 'form-101' } },
 },
 {
 label: 'טופס 119 להורדה PDF',
 description: 'בקשה לנקודות זיכוי במס על תואר אקדמי או על תעודת מקצוע: ה-PDF של רשות המסים להדפסה, ותבנית Formy שאוספת את פרטי הלימודים.',
 to: { name: 'templates-slug', params: { slug: 'form-119' } },
 },
 {
 label: 'טופס הערכת עובדים',
 description: 'טופס שהמנהל ממלא בשיחת ההערכה: קריטריונים בסולם אחד, חוזקות, נקודות לשיפור ויעדים לתקופה הבאה.',
 to: { name: 'templates-slug', params: { slug: 'employee-performance-appraisal-form-template' } },
 },
 {
 label: 'שאלון הערכה עצמית לעובד',
 description: 'שאלון שהעובד ממלא לפני שיחת ההערכה, באותם קריטריונים ובאותו סולם.',
 to: { name: 'templates-slug', params: { slug: 'performance-evaluation-form-template' } },
 },
 {
 label: 'טופס תלונות לקוחות',
 description: 'ערוץ מסודר לאיסוף תלונות, מספרי הזמנה וקבצים מצורפים (ב-Lite ומעלה) לצוותי שירות.',
 to: { name: 'templates-slug', params: { slug: 'customer-complaint-form-template' } },
 },
 {
 label: 'טופס בקשת חופשה',
 description: 'תבנית לעובדים ומנהלים לאישור חופשה, מחלה או היעדרות עם תיעוד מסודר.',
 to: { name: 'templates-slug', params: { slug: 'leave-request-form-template' } },
 },
 {
 label: 'סקר שביעות רצון עובדים',
 description: 'איסוף משוב עובדים על חוויית עבודה, תקשורת ניהולית וצמיחה מקצועית.',
 to: { name: 'templates-slug', params: { slug: 'employee-feedback-and-satisfaction-survey-template' } },
 },
 {
 label: 'טפסי מוזיקה והופעות',
 description: 'תבניות להזמנת אמנים, פניות הפקה, פרטי הופעה וניהול אירועים.',
 to: { name: 'templates-industries-slug', params: { slug: 'music_forms' } },
 },
 {
 label: 'טופס לידים למכירות',
 description: 'תבנית לכידת לידים בעברית לצוותי מכירות, שירות ושיווק.',
 to: { name: 'templates-slug', params: { slug: 'sales-lead-capture-form-template' } },
 },
 {
 label: 'טופס הרשמה לניוזלטר',
 description: 'איסוף הרשמות ועדכוני העדפות דיוור עם חוויית מילוי בעברית.',
 to: { name: 'templates-slug', params: { slug: 'newsletter-subscription-and-updates-preferences-template' } },
 },
]

// Product-bridge category links — the "I want a forms tool" searcher lands on
// the templates hub but is really after the SYSTEM. Each anchor text IS the
// head term it targets; the destination is that term's canonical owner in
// keyword-map.json (no cannibalization — the hub links DOWN to the owner).
const productBridgeLinks = [
 {
 icon: 'sparkles',
 title: 'בניית טופס חכם עם AI',
 description: 'מתארים את הטופס במשפט אחד והבינה המלאכותית מקימה אותו — מחולל טפסים חכם בעברית.',
 cta: 'לבניית טופס חכם',
 to: '/features/ai-form-builder',
 },
 {
 icon: 'branch',
 title: 'לוגיקה מותנית וטפסים דינמיים',
 description: 'כללי הצגה, הסתרה ודילוג בין שדות — הטופס משתנה לפי התשובות וקצר יותר לכל ממלא.',
 cta: 'ללוגיקה המותנית',
 to: '/features/conditional-logic',
 },
 {
 icon: 'steps',
 title: 'טפסים מרובי שלבים',
 description: 'מפצלים טופס ארוך לשלבים נוחים, עם סרגל התקדמות ושמירה אוטומטית של התשובות.',
 cta: 'לטפסים מרובי שלבים',
 to: '/features/multi-step-forms',
 },
 {
 icon: 'pen',
 title: 'חתימה דיגיטלית בתוך הטופס',
 description: 'שדה חתימה אלקטרונית עם תיעוד של תהליך החתימה ושל תאריך ושעת השליחה, וצירוף אוטומטי ל-PDF הסופי.',
 cta: 'לחתימה הדיגיטלית',
 to: '/features/digital-signature',
 },
 {
 icon: 'contract',
 title: 'טפסים דיגיטליים בעברית',
 description: 'הופכים כל תהליך נייר לטופס דיגיטלי — מילוי מהנייד, PDF מסודר ואיסוף תגובות בדשבורד אחד.',
 cta: 'לטפסים הדיגיטליים',
 to: '/solutions/digital-forms',
 },
]

useOpnSeoMeta({
 // Hebrew-first SEO title that targets "תבניות טפסים בעברית" — the
 // single highest-volume Hebrew query in this category. The title carries
 // its own "| Formy", so app.vue's title template adds no second brand.
 title: () => catalogUnavailable.value ? 'התבניות לא נטענו' : 'מאגר תבניות טפסים בעברית, מוכנות למילוי ולחתימה | Formy',
 description: () => catalogUnavailable.value ? 'מאגר התבניות אינו זמין כרגע. אפשר לנסות שוב בעוד רגע.' : 'תבניות טפסים בעברית — כולל תבניות טפסים לחתימה דיגיטלית: הרשמה, יצירת קשר, חוזים, קליטת עובד ומשוב. כל המאגר פתוח בכל מסלול, בלי מכסת תבניות ובלי כרטיס אשראי.',
 robots: () => hasSearch.value ? 'noindex, follow' : null,
 // BreadcrumbList JSON-LD: home -> templates. Lets Google render the
 // crumb trail in SERPs in place of the bare URL, which lifts CTR for
 // category pages.
 breadcrumbs: [
 { name: 'בית', url: '/' },
 { name: t('templates_page.breadcrumb_templates'), url: '/templates' },
 ],
})

// Competitor template-access comparison. Every number here was read off the
// vendor's own public pricing page on TEMPLATE_DATA_VERIFIED_ON — nothing is
// carried over from secondary sources. Vendors that publish no public pricing
// are listed as such rather than guessed at, and vendors that do NOT cap
// templates are reported accurately; the roundup is only useful if it is
// neutral. Prices are the vendor's own list prices excluding VAT.
// Lane H, H1c (20 Nov 2026): a vendor appears only if docs/competitive/hosts.md
// lets the site use its facts, and each cell says only what the dated record of
// the 17 October read states (docs/seo/briefs/compare/_batch-2026-10-17-refresh.md:
// PowerDoc :120, Tofsy :129-131, easy2sign :132). PowerDoc is linked at its home
// page, never an inner page.
const TEMPLATE_DATA_VERIFIED_ON = '17 באוקטובר 2026'
// The same read as an ISO date: its 90 days end on 15 January 2027 (lane H's H2 hides the rows then).
const TEMPLATE_DATA_VERIFIED_ISO = '2026-10-17'

// Formy's own row reads its quota from the plan matrix (pinned to
// api/config/plans.php), never a typed number (docs/seo/entity-facts.md).
const freeSignedLimit = FALLBACK_PLAN_MATRIX.tiers.free.limits.signed_submissions_limit

const templateAccessRows = [
 {
  vendor: 'Formy',
  templates: 'ללא הגבלה — כל המאגר פתוח בכל מסלול, כולל החינמי',
  capped: `מסמכים חתומים או ממתינים לחתימה (${freeSignedLimit} בחודש ב-Free); מספר הטפסים אינו מוגבל באף מסלול`,
  source: 'מסלולי Formy',
  sourceTo: '/pricing',
  isUs: true,
 },
 {
  vendor: 'PowerDoc',
  templates: '10 תבניות כלולות; 5 נוספות ב-60 ₪ לשנה או ב-7 ₪ לחודש',
  capped: 'תבניות, שליחות בשנה או בחודש ומספר משתמשים',
  source: 'האתר של PowerDoc',
  sourceHref: 'https://powerdoc.co.il/',
 },
 {
  vendor: 'easy2sign',
  templates: 'ללא הגבלה — התבניות אינן מוגבלות במחירון',
  capped: 'מסמכים בחודש (25/100/250)',
  source: 'מחירון easy2sign',
  sourceHref: 'https://easy2sign.co.il/מחירון/',
 },
 {
  vendor: 'Tofsy',
  templates: '3 בחינמי, 5 ב-Lite, ‏25 ב-Basic, ‏50 ב-Pro',
  capped: 'טפסים חתומים בחודש (15/100/250 במסלולים בתשלום) ונפח אחסון',
  source: 'חבילות MyTofsy',
  sourceHref: 'https://my.tofsy.co.il/',
 },
]

// FAQ — Hebrew Q&As specific to *templates* (distinct from the home FAQ
// which is product-level). Same data drives the visible accordion above
// and the FAQPage JSON-LD below, so they cannot drift apart.
const faq = [
 {
 key: 'free',
 question: 'האם השימוש בתבניות עולה כסף?',
 answer: 'לא. כל התבניות במאגר פתוחות גם במסלול החינמי, ואפשר לפרסם אותן, לאסוף תגובות ולייצא ל-PDF בכפוף למכסות המסלול. המסלולים בתשלום מוסיפים יכולות כמו הסרת הקרדיט של Formy מהטופס והעלאת קבצים. מה כלול בכל מסלול מפורט בעמוד המחירים.',
 link: { to: '/pricing', label: 'למסלולים ולמחירים' },
 },
 {
 key: 'signing',
 question: 'יש תבניות טפסים לחתימה דיגיטלית?',
 answer: 'כן. לכל תבנית במאגר אפשר להוסיף שדה חתימה, וכל תבנית יכולה להפוך לטופס חתימה: חוזי שכירות, הסכמי סודיות, טפסי קליטת עובד והצעות מחיר. הממלא חותם במגע בנייד או בעכבר במחשב, והחתימה נשמרת עם ראיות החתימה (זמן שרת, כתובת IP ודפדפן) ומצורפת ל-PDF של ההגשה. זו חתימה אלקטרונית רגילה לפי חוק חתימה אלקטרונית, התשס״א-2001. Formy אינה גורם מאשר ואינה מנפיקה חתימה אלקטרונית מאובטחת או מאושרת.',
 link: { to: '/features/digital-signature', label: 'לחתימה הדיגיטלית ב-Formy' },
 },
 {
 key: 'template-limit',
 question: 'כמה תבניות אפשר להשתמש בהן, ויש הגבלה?',
 answer: 'ב-Formy כל מאגר התבניות פתוח בכל המסלולים, כולל החינמי, ואין מכסה על מספר התבניות שתשתמשו בהן. גם מספר הטפסים בחשבון אינו מוגבל באף מסלול. מה שנמדד הוא מסמכים שנחתמים או ממתינים לחתימה, והמכסה של כל מסלול מפורטת בעמוד המחירים. זה שונה מחלק מהספקים בישראל שמודדים דווקא את מספר התבניות עצמו.',
 link: { to: '/pricing', label: 'למכסות של כל מסלול' },
 },
 {
 key: 'edit',
 question: 'אפשר לשנות שדות בתבנית?',
 answer: 'כן. התבנית היא נקודת התחלה — אפשר להוסיף, למחוק ולשנות סדר של שדות, לשנות תוויות וטקסטים לעברית מותאמת לעסק, להגדיר שדות חובה, לבחור פורמט מקלדת למובייל ולהגדיר לוגיקת תנאים בין שדות.',
 },
 {
 key: 'language',
 question: 'התבניות באמת בעברית מלאה?',
 answer: 'כן. כל תבנית מותאמת לעברית מלאה: כיוון, סדר שדות, סדר כפתורים, יישור טקסט, פורמט תאריכים בעברית. גם הודעות שגיאה, ולידציה ותקשורת אימייל אוטומטית מוגשות בעברית.',
 },
 {
 key: 'embed',
 question: 'איך משלבים את הטופס באתר Wix, WordPress או Shopify?',
 answer: 'כל תבנית שמפרסמים מקבלת קישור ציבורי, קוד embed (iframe או סקריפט) וקוד QR. ההטמעה באתרי Wix, WordPress, Shopify, Webflow או כל אתר HTML היא העתקה והדבקה. הטופס רץ בתוך iframe נפרד ומתאים את עצמו לרוחב העמוד, ובהטמעה עם הסקריפט גם הגובה שלו מתעדכן לבד.',
 link: { to: '/features/embed-forms', label: 'להטמעת טופס באתר' },
 },
 {
 key: 'pdf',
 question: 'אפשר לייצא את הטופס ל-PDF?',
 answer: 'כן. כל הגשה זמינה אוטומטית כ-PDF להורדה ולשליחה באימייל. גם את הטופס הריק אפשר להוריד כ-PDF להדפסה ולמילוי ידני, מה שמאפשר תהליכים היברידיים (דיגיטלי + נייר) באותה תבנית.',
 },
 {
 key: 'custom',
 question: 'מה קורה אם אין תבנית שמתאימה לי?',
 answer: 'אפשר תמיד להתחיל טופס חדש מאפס בלחיצה על "התחילו טופס חדש" — בנאי הגרירה ויזואלי וכל סוגי השדות זמינים. אפשר גם לבחור תבנית קרובה ולשנות אותה לכיוון שצריך, מה שלרוב מהיר יותר.',
 },
 {
 key: 'system',
 question: 'מה ההבדל בין מאגר התבניות לבין מערכת הטפסים של Formy?',
 answer: 'מאגר התבניות הוא נקודת ההתחלה: מאות תבניות מוכנות בעברית. מאחוריו עומדת מערכת טפסים מלאה: מחולל גרירה לבניית טופס מאפס, לוגיקת תנאים, חתימה דיגיטלית, הפקת PDF, ניהול כל התגובות בדשבורד אחד וחיבור לאוטומציות. כל תבנית שבוחרים נפתחת ישירות במחולל הזה לעריכה חופשית.',
 },
 {
 key: 'builder',
 question: 'אפשר לבנות טופס חכם מאפס, לא רק להשתמש בתבנית?',
 answer: 'בהחלט. מעבר למאגר התבניות, Formy היא מחולל טפסים מלא: בונים טופס מאפס בעורך גרירה ויזואלי, או מתארים אותו במשפט אחד ובניית הטופס החכם נעשית אוטומטית עם AI. אפשר להוסיף לוגיקה מותנית, ולידציות, שלבים וחתימה דיגיטלית — הכול בעברית מלאה, בתצוגת RTL ובלי שורת קוד.',
 },
]

useHead({
 script: computed(() => catalogUnavailable.value ? [] : [
 {
 type: 'application/ld+json',
 key: 'templates-collection-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'CollectionPage',
 '@id': `${canonicalUrl.value}#webpage`,
 url: canonicalUrl.value,
 name: 'מאגר תבניות טפסים בעברית, מוכנות למילוי ולחתימה',
 description: 'מאגר תבניות טפסים בעברית: טפסי הרשמה, יצירת קשר, הזמנות, משוב, מועמדות, חוזים ועוד.',
 inLanguage: 'he-IL',
 isPartOf: seoOrigin.value ? { '@id': `${seoOrigin.value}/#website` } : undefined,
 mainEntity: {
 '@type': 'ItemList',
 itemListOrder: 'https://schema.org/ItemListUnordered',
 numberOfItems: totalCount.value,
 // Cap at 30 items: Google ignores anything beyond ~30 in an
 // ItemList for SERP rendering and the JSON payload stays small.
 // Each item now carries `description` so the rich result text
 // is meaningful even before the user clicks through.
 itemListElement: (localizedTemplates.value || []).slice(0, 30).map((template, index) => ({
 '@type': 'ListItem',
 position: index + 1,
 name: template.name,
 ...(template.short_description ? { description: template.short_description } : {}),
 url: seoOrigin.value ? `${seoOrigin.value}/templates/${template.slug}` : `/templates/${template.slug}`,
 })),
 },
 publisher: seoOrigin.value ? { '@id': `${seoOrigin.value}/#organization` } : { '@type': 'Organization', name: appName.value },
 })),
 },
 {
 type: 'application/ld+json',
 key: 'templates-faq-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'FAQPage',
 '@id': `${canonicalUrl.value}#faq`,
 inLanguage: 'he-IL',
 ...(seoOrigin.value ? { isPartOf: { '@id': `${seoOrigin.value}/#website` } } : {}),
 mainEntity: faq.map((item) => ({
 '@type': 'Question',
 name: item.question,
 acceptedAnswer: { '@type': 'Answer', text: item.answer },
 })),
 })),
 },
 ].filter(script => !hasSearch.value || script.key !== 'templates-collection-jsonld')),
})
</script>

<style scoped>
@reference '~/css/app.css';

/* Match the home landing's category-card hover so cards feel cohesive
 across the marketing surface. */
.tpl-cat-card {
 min-height: 7rem;
}

/* Native <details> animation on browsers that support details::details-content
 (Safari 17+, Chromium 131+). Mirrors LandingFaq.vue. */
.tpl-faq details::details-content {
 transition: block-size 220ms ease, content-visibility 220ms allow-discrete;
 block-size: 0;
 overflow: hidden;
}
.tpl-faq details[open]::details-content { block-size: auto; }
.tpl-faq summary::-webkit-details-marker { display: none; }
</style>
