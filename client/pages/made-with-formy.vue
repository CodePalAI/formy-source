<template>
  <div
    dir="rtl"
    class="mwf min-h-full bg-surface text-ink-800"
  >
    <!--
      Respondent landing page for the "נוצר עם Formy" credit on free-plan
      forms (lib/forms/made-with-formy.js). The visitor has just met Formy as
      someone else's form, usually on a phone, so the page says that plainly
      and keeps one action in reach. It is noindex: it exists for that visitor,
      not for search, and must not compete with the home and solution pages.
    -->
    <section
      class="relative isolate overflow-hidden border-b border-ink-100 bg-gradient-to-b from-white to-surface-sunken/70 px-5 pb-12 pt-12 sm:px-6 sm:pb-16 sm:pt-16 lg:px-10 lg:pb-20 lg:pt-20"
      aria-labelledby="mwf-heading"
    >
      <div
        aria-hidden="true"
        class="mwf-glow pointer-events-none absolute -top-32 inset-x-0 mx-auto -z-10 h-72 w-[36rem] rounded-full bg-brand-gradient opacity-[0.08] blur-3xl"
      />
      <div class="mx-auto max-w-3xl text-center">
        <h1
          id="mwf-heading"
          class="text-balance text-3xl font-bold leading-tight tracking-tight text-ink-950 sm:text-4xl lg:text-5xl"
        >
          מילאתם טופס? צרו אחד משלכם
        </h1>
        <p class="mx-auto mt-5 max-w-2xl text-pretty text-base leading-8 text-ink-600 sm:text-lg">
          הטופס שפתחתם נבנה ב-Formy. ככה גם אתם יכולים לאסוף פרטים, אישורים וחתימות מלקוחות, מהורים או מעובדים: בונים טופס, משתפים קישור, והתשובות מגיעות אליכם.
        </p>
        <div class="mt-8 flex flex-col items-center gap-2 sm:flex-row sm:justify-center sm:gap-5">
          <LandingSceneCta
            :to="primaryCta.to"
            :label="primaryCta.label"
            data-testid="made-with-primary-cta"
          />
          <NuxtLink
            to="/templates"
            class="inline-flex min-h-11 items-center rounded-md px-1 text-base font-semibold text-brand-700 underline decoration-brand-200 underline-offset-4 t-fast hover:text-brand-800 hover:decoration-brand-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2"
          >
            או התחילו מתבנית מוכנה
          </NuxtLink>
        </div>
      </div>
    </section>

    <section
      class="px-5 py-12 sm:px-6 sm:py-16 lg:px-10 lg:py-20"
      aria-labelledby="mwf-uses-heading"
    >
      <div class="mx-auto max-w-5xl">
        <h2
          id="mwf-uses-heading"
          class="text-balance text-2xl font-bold tracking-tight text-ink-950 sm:text-3xl"
        >
          מה עסקים בונים ב-Formy
        </h2>
        <p class="mt-3 max-w-2xl text-pretty text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
          כמה מהטפסים שעסקים שולחים ב-Formy. לכל אחד יש עמוד עם דוגמאות ותבניות להתחלה.
        </p>
        <ul class="mt-8 grid gap-3 sm:grid-cols-2">
          <li
            v-for="use in uses"
            :key="use.to"
          >
            <NuxtLink
              :to="use.to"
              class="mwf-tile group"
            >
              <span
                class="mwf-tile-icon"
                aria-hidden="true"
              >
                <LandingIcon
                  :name="use.icon"
                  class="h-5 w-5"
                />
              </span>
              <span class="min-w-0 flex-1">
                <span class="block text-[0.9375rem] font-semibold leading-6 text-ink-900">{{ use.label }}</span>
                <span class="mt-0.5 block text-sm leading-6 text-ink-600">{{ use.desc }}</span>
              </span>
              <LandingIcon
                name="arrowLeft"
                class="mwf-tile-arrow h-4 w-4 shrink-0 text-ink-400"
              />
            </NuxtLink>
          </li>
        </ul>
      </div>
    </section>

    <section
      class="border-t border-ink-100 bg-surface-sunken/40 px-5 py-12 sm:px-6 sm:py-16 lg:px-10 lg:py-20"
      aria-labelledby="mwf-how-heading"
    >
      <div class="mx-auto max-w-5xl">
        <h2
          id="mwf-how-heading"
          class="text-balance text-2xl font-bold tracking-tight text-ink-950 sm:text-3xl"
        >
          איך זה עובד
        </h2>
        <ol class="mt-8 grid gap-6 sm:grid-cols-3 sm:gap-8">
          <li
            v-for="(step, index) in steps"
            :key="step.title"
            class="flex gap-3"
          >
            <span
              class="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white text-sm font-semibold tabular-nums text-brand-700 ring-1 ring-inset ring-brand-200"
              aria-hidden="true"
            >{{ index + 1 }}</span>
            <span class="min-w-0">
              <span class="block text-base font-semibold leading-7 text-ink-900">{{ step.title }}</span>
              <span class="mt-1 block text-sm leading-6 text-ink-600">{{ step.desc }}</span>
            </span>
          </li>
        </ol>
        <div class="mt-10 flex flex-col items-start gap-2 border-t border-ink-200/70 pt-8 sm:flex-row sm:items-center sm:gap-5">
          <LandingSceneCta
            :to="primaryCta.to"
            :label="primaryCta.label"
          />
          <NuxtLink
            to="/pricing"
            class="inline-flex min-h-11 items-center rounded-md px-1 text-base font-semibold text-brand-700 underline decoration-brand-200 underline-offset-4 t-fast hover:text-brand-800 hover:decoration-brand-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2"
          >
            מה כלול בכל מסלול
          </NuxtLink>
        </div>
      </div>
    </section>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import LandingIcon from '~/components/landing/LandingIcon.vue'
import LandingSceneCta from '~/components/landing/LandingSceneCta.vue'
import { badgeSignupRef } from '~/lib/forms/made-with-formy.js'

definePageMeta({
  middleware: ['self-hosted'],
})

const route = useRoute()
const runtimeConfig = useRuntimeConfig()
const { isAuthenticated, isLocalActorMode } = useCurrentActor()
const signedIn = useMarketingCtaAuth({ isAuthenticated, isLocalActorMode })

const isSelfHosted = computed(
  () => !!useFeatureFlag('self_hosted', false) && !useFeatureFlag('allow_public_registration', false),
)

// The placement that sent the visitor (`badge_footer`, `badge_thank_you`, …)
// travels on to /register, where it is recorded as the account's signup_ref.
const signupRef = computed(() => badgeSignupRef(route.query.ref))

const primaryCta = computed(() => {
  if (signedIn.value) {
    return { to: { name: 'forms-create', query: { ref: signupRef.value } }, label: 'יצירת טופס חדש' }
  }
  if (isSelfHosted.value) {
    return { to: { name: 'login', query: { ref: signupRef.value } }, label: 'כניסה ליצירת טופס' }
  }
  return { to: { name: 'register', query: { ref: signupRef.value } }, label: 'צרו טופס משלכם' }
})

// The jobs where Formy forms actually collect responses and signatures, each
// linked to its solution page (examples and starting templates live there);
// signing links the feature page's recurring processes, which took over
// /solutions/digital-signature on 2026-11-05.
const uses = [
  {
    icon: 'pen',
    label: 'הצהרות ואישורים עם חתימה',
    desc: 'הצהרת בריאות, אישור הורים או הסכם: ממלאים וחותמים מהנייד, ואתם מקבלים את הטופס החתום.',
    to: '/features/digital-signature#use-cases',
  },
  {
    icon: 'medical',
    label: 'קליניקות ומטפלים',
    desc: 'טופס קליטה לפני פגישה ראשונה ואישור תנאי הטיפול, בלי ניירת בחדר ההמתנה.',
    to: '/solutions/forms-for-clinics',
  },
  {
    icon: 'graduation',
    label: 'בתי ספר וחוגים',
    desc: 'הרשמה לשנה, אישורי הורים ותקנון לחתימה, במקום דפים בתיק.',
    to: '/solutions/forms-for-schools',
  },
  {
    icon: 'calendar',
    label: 'אירועים וסדנאות',
    desc: 'הרשמה, אישורי הגעה ורשימת משתתפים מסודרת במקום אחד.',
    to: '/solutions/event-registration',
  },
]

const steps = [
  {
    title: 'מתחילים מתבנית או ממשפט',
    desc: 'בוחרים תבנית מוכנה, או כותבים במשפט מה צריך לאסוף ומקבלים טיוטה מוכנה.',
  },
  {
    title: 'מתאימים לעסק',
    desc: 'מוסיפים שדות, לוגו ושדה חתימה, ורואים בדיוק מה הממלאים יראו.',
  },
  {
    title: 'משתפים קישור',
    desc: 'שולחים את הקישור בוואטסאפ או במייל, והתשובות מחכות לכם בחשבון.',
  },
]

const appName = computed(() => runtimeConfig.public.appName || 'Formy')

useOpnSeoMeta({
  title: () => `מילאתם טופס? צרו אחד משלכם | ${appName.value}`,
  description: 'הטופס שפתחתם נבנה ב-Formy. בונים טופס עם חתימה דיגיטלית, משתפים קישור, והתשובות מגיעות אליכם.',
  // For the visitor who followed a form's credit, not for search: the home,
  // feature and solution pages own these queries.
  robots: 'noindex, follow',
})
</script>

<style scoped>
/* Same paper-tile silhouette as the homepage starters (LandingFormStarter):
 * a hairline sheet with a top rule that takes the brand colour on hover or
 * keyboard focus. */
.mwf-tile {
  position: relative;
  display: flex;
  align-items: flex-start;
  gap: 0.85rem;
  min-height: 4.5rem;
  padding: 0.9rem 1rem 0.85rem;
  overflow: hidden;
  border-radius: 0.875rem;
  border: 1px solid var(--color-ink-100);
  background: white;
  color: inherit;
  text-decoration: none;
  transition:
    border-color var(--dur-fast) var(--ease-out),
    box-shadow var(--dur-fast) var(--ease-out);
}

.mwf-tile::before {
  content: '';
  position: absolute;
  inset-inline: 0;
  top: 0;
  height: 3px;
  background: var(--color-ink-100);
  transition: background-color var(--dur-fast) var(--ease-out);
}

.mwf-tile:hover {
  border-color: var(--color-brand-200);
  box-shadow: var(--shadow-sm);
}

.mwf-tile:hover::before,
.mwf-tile:focus-visible::before {
  background: var(--color-brand-500);
}

.mwf-tile:focus-visible {
  outline: 2px solid var(--color-brand-500);
  outline-offset: 2px;
}

.mwf-tile-icon {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 2.5rem;
  height: 2.5rem;
  border-radius: 0.75rem;
  background: var(--color-brand-50);
  color: var(--color-brand-600);
  box-shadow: inset 0 0 0 1px var(--color-brand-100);
}

.mwf-tile-arrow {
  align-self: center;
  transition:
    color var(--dur-fast) var(--ease-out),
    transform var(--dur-fast) var(--ease-out);
}

.mwf-tile:hover .mwf-tile-arrow {
  color: var(--color-brand-600);
  transform: translateX(-2px);
}

@media (prefers-reduced-motion: reduce) {
  .mwf-tile,
  .mwf-tile::before,
  .mwf-tile-arrow {
    transition: none;
  }

  .mwf-tile:hover .mwf-tile-arrow {
    transform: none;
  }
}
</style>
