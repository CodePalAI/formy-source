<template>
  <!-- Comes right after the generator: the reader now has the file, and the honest next
       question is how to get it signed without printing. Every sentence here describes
       what the shipped signing round actually does; see docs/rental-signing-workflow.md. -->
  <div
    id="rental-extension-sign"
    class="scroll-mt-24 rounded-2xl border border-ink-200 bg-surface-muted p-5 sm:p-8"
    data-testid="rental-extension-sign-bridge"
  >
    <h2 class="text-xl font-bold tracking-tight text-ink-950 sm:text-2xl">
      חותמים על הנספח בלי להדפיס ולסרוק
    </h2>
    <p class="mt-3 max-w-2xl text-base leading-8 text-ink-700">
      אותו נספח קיים גם כטופס דיגיטלי ב-Formy. כך המשכיר והשוכר חותמים, כל אחד מהטלפון שלו:
    </p>
    <ol class="mt-5 space-y-4">
      <li v-for="(step, index) in steps" :key="step.title" class="flex gap-3 text-base leading-8 text-ink-700">
        <span class="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand-100 text-sm font-bold text-brand-700" aria-hidden="true">{{ index + 1 }}</span>
        <span><strong class="font-semibold text-ink-900">{{ step.title }}.</strong> {{ step.text }}</span>
      </li>
    </ol>
    <h3 class="mt-6 text-base font-bold text-ink-950">מה יש בידיים בסוף</h3>
    <p class="mt-2 max-w-2xl text-base leading-8 text-ink-700">
      קובץ PDF של הנספח עם הפרטים שמולאו ושתי החתימות, שמורידים ממסך התגובות ושולחים לשוכר. לכל חתימה נשמר תיעוד של המשתתף שקיבל את הקישור, זמן החתימה ואישור הכוונה לחתום, ובעל הטופס והשוכר מקבלים הודעה במייל כשהחתימות הושלמו.
    </p>
    <div class="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center">
      <NuxtLink
        ref="signCta"
        :to="rentalExtensionSignLink(RENTAL_EXTENSION_SIGN_REFS.afterTool)"
        class="inline-flex min-h-12 items-center justify-center gap-2 rounded-full bg-brand-gradient-strong px-6 py-3 text-base font-semibold text-white shadow-glow-brand t-fast hover:brightness-105"
        data-testid="rental-sign-bridge-cta"
      >
        לנספח לחתימה דיגיטלית
        <UIcon name="i-lucide-arrow-left" class="h-4 w-4" aria-hidden="true" />
      </NuxtLink>
      <p class="text-sm leading-6 text-ink-600">
        דורש הרשמה ל-Formy. כל נספח נספר כמסמך חתום אחד, גם כששני הצדדים חותמים. ההורדות בעמוד הזה נשארות בלי הרשמה.
      </p>
    </div>
  </div>
</template>

<script setup>
import { RENTAL_EXTENSION_SIGN_REFS, rentalExtensionSignLink } from '~/data/seo/rental-extension-appendix.js'

const steps = [
  {
    title: 'מגדירים פעם אחת',
    text: 'מעתיקים את תבנית הנספח לחשבון, ובעורך מוסיפים לסבב החתימות שלב של השוכר בפעולת חתימה, עם הנמען משדה האימייל שלו.',
  },
  {
    title: 'המשכיר ממלא וחותם',
    text: 'ממלאים את מה שסוכם — תקופת ההארכה, דמי השכירות והבטוחות — וחותמים מהנייד או מהמחשב.',
  },
  {
    title: 'השוכר חותם מהטלפון',
    text: 'השוכר מקבל במייל קישור אישי, רואה את פרטי הנספח שמולאו וחותם בעצמו, בלי להירשם ובלי להתקין דבר.',
  },
]

const signCta = ref(null)
useJourneyCta(signCta, { tool_id: 'rental_extension', workflow_id: 'rental_paperwork', placement: 'tool_next_step' })
</script>
