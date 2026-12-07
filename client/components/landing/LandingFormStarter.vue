<template>
  <!--
    LandingFormStarter — "which form do you need?". Twelve forms an Israeli
    small business already fills on paper, grouped the way an owner thinks
    about them. Every tile opens a real public template: a guest signs up
    carrying `ref=home_start_<slug>` and `template=<slug>`, and the existing
    template intent lands them in the editor with that form built; a
    signed-in visitor goes straight to the editor.
  -->
  <section
    id="start"
    aria-labelledby="home-start-heading"
    class="lfs scroll-mt-24 border-y border-ink-100 bg-surface-muted px-5 py-12 sm:px-6 sm:py-16 lg:px-10 lg:py-20"
  >
    <div class="mx-auto max-w-7xl">
      <div class="max-w-2xl">
        <h2
          id="home-start-heading"
          class="text-balance text-2xl font-bold text-ink-950 sm:text-3xl lg:text-4xl"
        >
          הטופס שאתם צריכים כבר מוכן
        </h2>
        <p class="mt-3 text-pretty text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
          בוחרים טופס והוא נפתח אצלכם בעורך, עם כל השדות במקום. משנים מה שרוצים ושולחים ללקוח.
        </p>
      </div>

      <div class="mt-8 grid grid-cols-1 gap-8 sm:mt-10 lg:grid-cols-3 lg:gap-6">
        <div
          v-for="cluster in clusters"
          :id="cluster.anchor"
          :key="cluster.key"
          class="min-w-0 scroll-mt-24"
        >
          <h3
            :id="`${cluster.anchor}-heading`"
            class="flex items-center gap-2 text-base font-semibold text-ink-900"
          >
            <LandingIcon :name="cluster.icon" class="h-[18px] w-[18px] shrink-0 text-brand-600" />
            {{ cluster.title }}
          </h3>

          <ul
            class="mt-3 grid gap-2.5 md:grid-cols-2 lg:grid-cols-1"
            :aria-labelledby="`${cluster.anchor}-heading`"
          >
            <li
              v-for="form in cluster.forms"
              :key="form.slug"
            >
              <!-- No prefetch: each tile's ref makes its own sign-up payload
                   URL, and the hero CTA already warms the sign-up chunk. -->
              <NuxtLink
                :to="form.to"
                no-prefetch
                :data-ref="form.to.query.ref"
                :data-testid="`home-start-${form.slug}`"
                class="lfs-tile group"
              >
                <span class="lfs-tile-icon" aria-hidden="true">
                  <LandingIcon :name="form.icon" class="h-5 w-5" />
                </span>
                <span class="min-w-0 flex-1">
                  <span class="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span class="text-[0.9375rem] font-semibold leading-6 text-ink-900">{{ form.label }}</span>
                    <span
                      v-if="form.signature"
                      class="rounded-full bg-brand-50 px-2 py-px text-xs font-medium leading-5 text-brand-700 ring-1 ring-inset ring-brand-100"
                    >עם חתימה</span>
                  </span>
                  <span class="mt-0.5 block text-sm leading-6 text-ink-600">{{ form.desc }}</span>
                </span>
                <LandingIcon
                  name="arrowLeft"
                  class="lfs-tile-arrow h-4 w-4 shrink-0 text-ink-400"
                />
              </NuxtLink>
            </li>
          </ul>
        </div>
      </div>

      <div class="mt-8 flex flex-col gap-3 border-t border-ink-200/70 pt-5 text-sm leading-7 text-ink-600 lg:flex-row lg:items-start lg:justify-between lg:gap-10">
        <p class="max-w-3xl">
          טפסים ותגובות רגילות ללא חתימה, ללא הגבלה במסלול החינמי.
          <template v-if="free.signedLimit !== null && free.signedWindow === 'month'">
            מכסת המסמכים החתומים במסלול החינמי היא {{ free.signedLimit }} בחודש קלנדרי.
          </template>
          <template v-else>מכסת החתימות נקבעת לפי המסלול.</template>
          אם צריך יותר חתימות או יכולות נוספות,
          <a
            href="#pricing"
            class="rounded-sm font-semibold text-brand-700 underline underline-offset-4 hover:text-brand-800"
          >משווים מסלולים</a>.
        </p>
        <a
          href="#templates"
          class="inline-flex min-h-11 shrink-0 items-center gap-1.5 self-start rounded-md px-1 font-semibold text-brand-700 underline underline-offset-4 hover:text-brand-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2"
        >
          לא מצאתם? יש עוד תבניות בגלריה
        </a>
      </div>
    </div>
  </section>
</template>

<script setup>
import { computed } from 'vue'
import { usePlanMatrix } from '~/composables/usePlanMatrix'
import { HOME_FORM_STARTERS } from '~/lib/landing/home-starters.js'
import { templateStartTarget } from '~/lib/landing/template-start.js'

const props = defineProps({
  /** A closed self-hosted instance: guests log in instead of signing up. */
  selfHosted: { type: Boolean, default: false },
})

const { free } = usePlanMatrix()

// False until mounted, so the server-cached guest HTML and the first client
// render agree; a signed-in visitor's links switch to the editor after that.
const { isAuthenticated, isLocalActorMode } = useCurrentActor()
const signedIn = useMarketingCtaAuth({ isAuthenticated, isLocalActorMode })

const clusters = computed(() => HOME_FORM_STARTERS.map(cluster => ({
  ...cluster,
  forms: cluster.forms
    .map(form => ({
      ...form,
      to: templateStartTarget(form.slug, { surface: 'start', signedIn: signedIn.value, selfHosted: props.selfHosted }),
    }))
    .filter(form => form.to),
})))
</script>

<style scoped>
/* A tile reads as a small sheet of paper: a hairline card with a top rule
 * that takes the brand colour when the tile is hovered or focused. */
.lfs-tile {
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

.lfs-tile::before {
  content: '';
  position: absolute;
  inset-inline: 0;
  top: 0;
  height: 3px;
  background: var(--color-ink-100);
  transition: background-color var(--dur-fast) var(--ease-out);
}

.lfs-tile:hover {
  border-color: var(--color-brand-200);
  box-shadow: var(--shadow-sm);
}

.lfs-tile:hover::before,
.lfs-tile:focus-visible::before {
  background: var(--color-brand-500);
}

.lfs-tile:focus-visible {
  outline: 2px solid var(--color-brand-500);
  outline-offset: 2px;
}

.lfs-tile-icon {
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

.lfs-tile-arrow {
  align-self: center;
  transition:
    color var(--dur-fast) var(--ease-out),
    transform var(--dur-fast) var(--ease-out);
}

.lfs-tile:hover .lfs-tile-arrow {
  color: var(--color-brand-600);
  transform: translateX(-2px);
}

[dir='ltr'] .lfs-tile:hover .lfs-tile-arrow {
  transform: translateX(2px);
}

@media (prefers-reduced-motion: reduce) {
  .lfs-tile,
  .lfs-tile::before,
  .lfs-tile-arrow {
    transition: none;
  }

  .lfs-tile:hover .lfs-tile-arrow {
    transform: none;
  }
}
</style>
