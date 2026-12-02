<template>
  <section aria-labelledby="changelog-method-heading" class="rounded-2xl border border-ink-100 bg-surface-muted p-6 sm:p-8">
    <h2 id="changelog-method-heading" class="text-lg font-bold text-ink-950">
      איך נכתב יומן השינויים
    </h2>
    <ul class="mt-3 list-disc space-y-2 ps-5 text-sm leading-7 text-ink-700">
      <li>כל עדכון כאן הוא שינוי שעלה לאוויר ב-formy.co.il, ושלקוחות רואים או משתמשים בו. שינויים פנימיים, עבודת תשתית, תיקוני אבטחה ויכולות שעדיין לא זמינות ללקוחות לא מופיעים כאן.</li>
      <li>התאריך ליד כל עדכון הוא היום שבו השינוי עלה לאוויר, לפי שעון ישראל, ולא היום שבו נכתב עליו.</li>
      <li>השורה ״{{ availabilityPrefix }}״ נקראת מהגדרות המסלולים שהמערכת עובדת לפיהן, ולכן היא אומרת איפה היכולת זמינה עכשיו, גם אם זה השתנה מאז שעלתה. צילומי המסך הם מהמוצר עצמו, עם נתונים בדויים.</li>
      <li>
        העדכונים זמינים גם בפיד RSS:
        <a :href="feedPath" class="font-semibold text-brand-700 underline decoration-brand-200 underline-offset-4 hover:text-brand-800" dir="ltr">formy.co.il{{ feedPath }}</a>
      </li>
    </ul>
    <ContentProvenanceNote byline :last-verified="lastVerified" class="mt-4 text-ink-700" />
  </section>
</template>

<script setup>
// "How this changelog is written" (plan item #33), on /changelog and every
// monthly digest: what qualifies as an entry, what its date and plan line mean,
// the RSS feed, and the shared provenance note (plan item #6).
import ContentProvenanceNote from '~/components/global/ContentProvenanceNote.vue'
import { AVAILABILITY_PREFIX, CHANGELOG_FEED_PATH } from '~/lib/changelog.js'

defineProps({
  // The page's provenance record date (client/data/seo/changelog-provenance.js).
  lastVerified: { type: String, default: null },
})

const availabilityPrefix = AVAILABILITY_PREFIX.replace(/:$/, '')
const feedPath = CHANGELOG_FEED_PATH
</script>
