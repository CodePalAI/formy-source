<template>
  <div
    dir="rtl"
    class="auth-stage relative isolate flex min-h-dvh flex-col overflow-x-clip bg-surface text-ink-800"
  >
    <!-- Atmosphere — soft brand/accent glows + hairline grid, echoing the homepage -->
    <div aria-hidden="true" class="pointer-events-none absolute inset-0 -z-10 overflow-hidden">
      <div class="auth-glow auth-glow-brand" />
      <div class="auth-glow auth-glow-accent" />
      <div class="auth-grid" />
    </div>

    <!-- Slim, frosted header — consistent with the landing header language -->
    <header class="sticky top-0 z-40 border-b border-ink-100/70 bg-white/70 backdrop-blur-xl">
      <div class="mx-auto flex h-14 w-full max-w-7xl items-center justify-between gap-3 px-4 sm:px-6 lg:px-10">
        <NuxtLink
          :to="{ name: 'index' }"
          class="group flex min-w-0 items-center gap-2 hover:no-underline"
          :aria-label="appName"
        >
          <span class="flex h-7 w-7 items-center justify-center rounded-lg bg-white ring-1 ring-ink-100 shadow-sm">
            <img
              src="/img/logo-96.png"
              alt=""
              aria-hidden="true"
              class="h-4 w-4 object-contain"
              decoding="async"
              loading="eager"
            >
          </span>
          <span class="truncate text-[15px] font-semibold tracking-tight text-ink-900">{{ appName }}</span>
        </NuxtLink>

        <div class="flex items-center gap-2 sm:gap-3">
          <NuxtLink
            :to="{ name: 'index' }"
            class="hidden items-center gap-1 text-[13px] font-medium text-ink-500 transition-colors hover:text-ink-800 sm:inline-flex"
          >
            <svg viewBox="0 0 24 24" class="h-4 w-4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M19 12H5" />
              <path d="m12 19 7-7-7-7" />
            </svg>
            לדף הבית
          </NuxtLink>
          <span class="hidden text-[13px] text-ink-500 sm:inline">{{ switchPrompt }}</span>
          <NuxtLink
            :to="{ name: switchRoute }"
            class="inline-flex h-9 items-center justify-center rounded-full border border-brand-200/80 bg-white px-3.5 text-[13px] font-semibold text-brand-700 transition-colors hover:border-brand-300 hover:bg-brand-50 hover:text-brand-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-brand-500"
          >
            {{ switchLabel }}
          </NuxtLink>
        </div>
      </div>
    </header>

    <div class="relative flex-1">
      <div class="mx-auto grid w-full max-w-7xl items-stretch gap-8 px-4 py-8 sm:px-6 lg:grid-cols-2 lg:gap-12 lg:px-10 lg:py-14">
        <!-- Form column -->
        <section class="order-2 flex w-full justify-center lg:order-1 lg:justify-start">
          <div class="w-full max-w-lg">
            <slot name="before-form" />

            <div class="auth-panel relative overflow-hidden rounded-3xl p-6 sm:p-8">
              <span class="auth-panel-accent" aria-hidden="true" />

              <div class="mb-5 flex items-center gap-2.5">
                <span class="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-50 ring-1 ring-brand-100">
                  <svg viewBox="0 0 24 24" class="h-5 w-5 text-brand-600" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <rect x="4" y="3" width="16" height="18" rx="2.5" />
                    <path d="M8 8h8M8 12h8M8 16h5" />
                  </svg>
                </span>
                <span class="text-[13px] font-medium text-ink-500">{{ appName }}</span>
              </div>

              <h1 class="text-2xl font-bold tracking-tight text-ink-900 sm:text-[26px]">
                {{ title }}
              </h1>
              <p v-if="subtitle" class="mt-1.5 text-sm leading-relaxed text-ink-500">
                {{ subtitle }}
              </p>

              <div class="mt-6">
                <slot />
              </div>
            </div>

            <!-- Compact trust row — visible on mobile where the showcase is hidden -->
            <ul class="mt-5 flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-xs text-ink-500 lg:hidden">
              <li v-for="badge in trustBadges" :key="badge" class="inline-flex items-center gap-1.5">
                <svg viewBox="0 0 24 24" class="h-3.5 w-3.5 text-brand-500" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M20 6 9 17l-5-5" />
                </svg>
                {{ badge }}
              </li>
            </ul>
          </div>
        </section>

        <!-- Showcase column -->
        <aside class="auth-aside relative order-1 hidden overflow-hidden rounded-3xl p-9 text-white lg:order-2 lg:flex xl:p-11">
          <span class="auth-aside-orb auth-aside-orb-1" aria-hidden="true" />
          <span class="auth-aside-orb auth-aside-orb-2" aria-hidden="true" />
          <svg class="auth-aside-mark" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <path d="M12 2v20M4.2 6.5l15.6 11M19.8 6.5 4.2 17.5" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" fill="none" />
          </svg>

          <div class="relative z-10 flex w-full flex-col">
            <h2 class="mt-6 max-w-md text-3xl font-bold leading-tight tracking-tight text-white xl:text-[34px]">
              {{ marketingTitle }}
            </h2>
            <p class="mt-3 max-w-md text-[15px] leading-relaxed text-white/85">
              {{ marketingSubtitle }}
            </p>

            <ul class="mt-7 space-y-3">
              <li
                v-for="feature in featureBullets"
                :key="feature"
                class="flex items-center gap-3 rounded-xl bg-white/10 px-3.5 py-2.5 text-[14px] font-medium ring-1 ring-white/15 backdrop-blur-sm"
              >
                <span class="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-white/90 text-brand-700">
                  <svg viewBox="0 0 24 24" class="h-3 w-3" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <path d="M20 6 9 17l-5-5" />
                  </svg>
                </span>
                {{ feature }}
              </li>
            </ul>

            <!-- Decorative mini form preview -->
            <div class="mt-auto pt-9" aria-hidden="true">
              <div class="rounded-2xl border border-white/20 bg-white/95 p-4 text-ink-800 shadow-2xl shadow-brand-950/30">
                <div class="flex items-center gap-2">
                  <span class="h-2.5 w-2.5 rounded-full bg-rose-300" />
                  <span class="h-2.5 w-2.5 rounded-full bg-amber-300" />
                  <span class="h-2.5 w-2.5 rounded-full bg-emerald-300" />
                  <span class="ms-auto h-2 w-16 rounded-full bg-ink-100" />
                </div>
                <div class="mt-4 space-y-3">
                  <div class="h-2.5 w-24 rounded-full bg-ink-200" />
                  <div class="h-9 rounded-lg border border-ink-100 bg-ink-50" />
                  <div class="h-2.5 w-20 rounded-full bg-ink-200" />
                  <div class="h-9 rounded-lg border border-ink-100 bg-ink-50" />
                  <div class="auth-preview-cta h-9 rounded-lg" />
                </div>
              </div>
            </div>

            <div class="mt-7 flex flex-wrap items-center gap-x-5 gap-y-2 text-[12.5px] text-white/80">
              <span v-for="badge in trustBadges" :key="badge" class="inline-flex items-center gap-1.5">
                <svg viewBox="0 0 24 24" class="h-3.5 w-3.5 text-white" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M20 6 9 17l-5-5" />
                </svg>
                {{ badge }}
              </span>
            </div>
          </div>
        </aside>
      </div>
    </div>

    <SiteFooter compact />
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { usePlanMatrix } from '~/composables/usePlanMatrix'

const props = defineProps({
  mode: {
    type: String,
    default: 'login',
    validator: (v) => ['login', 'register'].includes(v),
  },
  title: { type: String, required: true },
  subtitle: { type: String, default: '' },
})

const { t } = useI18n()
const runtimeConfig = useRuntimeConfig()
const { free } = usePlanMatrix()

const appName = computed(() => runtimeConfig.public.appName || 'Formy')

const marketingTitle = computed(() => t('auth.register.marketing_title'))
const marketingSubtitle = computed(() => t('auth.register.marketing_subtitle'))

const featureBullets = computed(() => [
  t('auth.register.feature_unlimited_forms'),
  t('auth.register.feature_unlimited_fields', { count: free.value.fieldsPerForm }),
  t('auth.register.feature_unlimited_submissions', { count: free.value.signedLimit }),
])

const trustBadges = ['ביטול בכל רגע', 'שירות לקוחות 24/7']

const switchRoute = computed(() => (props.mode === 'login' ? 'register' : 'login'))
const switchPrompt = computed(() =>
  props.mode === 'login' ? t('auth.login.no_account') : t('auth.register.have_account'),
)
const switchLabel = computed(() =>
  props.mode === 'login' ? t('auth.login.register_link') : t('auth.register.login_link'),
)
</script>

<style scoped>
/* Atmosphere — mirrors the landing page's soft brand/accent field */
.auth-glow {
  position: absolute;
  border-radius: 9999px;
  filter: blur(110px);
  opacity: 0.5;
  pointer-events: none;
}
.auth-glow-brand {
  top: -10rem;
  inset-inline-end: -8rem;
  width: 34rem;
  height: 34rem;
  background: radial-gradient(circle at center, rgba(30, 79, 208, 0.18), transparent 70%);
}
.auth-glow-accent {
  bottom: -12rem;
  inset-inline-start: -10rem;
  width: 32rem;
  height: 32rem;
  background: radial-gradient(circle at center, rgba(6, 182, 212, 0.16), transparent 70%);
}
.auth-grid {
  position: absolute;
  inset: 0;
  background-image:
    linear-gradient(to right, rgba(15, 15, 21, 0.035) 1px, transparent 1px),
    linear-gradient(to bottom, rgba(15, 15, 21, 0.035) 1px, transparent 1px);
  background-size: 56px 56px;
  mask-image: radial-gradient(ellipse 80% 55% at 50% 12%, black, transparent 78%);
  -webkit-mask-image: radial-gradient(ellipse 80% 55% at 50% 12%, black, transparent 78%);
}

/* Form panel — elevated glass card */
.auth-panel {
  border: 1px solid rgba(198, 212, 229, 0.86);
  background: linear-gradient(180deg, #ffffff 0%, #f8fbff 100%);
  box-shadow:
    0 1px 0 rgba(255, 255, 255, 0.9) inset,
    0 24px 60px -28px rgba(15, 23, 42, 0.28),
    0 8px 24px -16px rgba(15, 23, 42, 0.14);
}
.auth-panel-accent {
  position: absolute;
  inset-inline: 0;
  top: 0;
  height: 3px;
  background: linear-gradient(to left, var(--color-brand-500), var(--color-accent-500));
}

/* Showcase — saturated brand gradient with depth */
.auth-aside {
  background:
    linear-gradient(150deg, var(--color-brand-700) 0%, var(--color-brand-600) 42%, var(--color-accent-600) 100%);
  box-shadow: 0 30px 80px -40px rgba(30, 79, 208, 0.6);
}
.auth-aside-orb {
  position: absolute;
  border-radius: 9999px;
  filter: blur(40px);
  pointer-events: none;
}
.auth-aside-orb-1 {
  top: -6rem;
  inset-inline-start: -4rem;
  width: 22rem;
  height: 22rem;
  background: radial-gradient(circle at center, rgba(255, 255, 255, 0.28), transparent 70%);
}
.auth-aside-orb-2 {
  bottom: -8rem;
  inset-inline-end: -5rem;
  width: 24rem;
  height: 24rem;
  background: radial-gradient(circle at center, rgba(6, 182, 212, 0.45), transparent 70%);
}
.auth-aside-mark {
  position: absolute;
  top: -2.5rem;
  inset-inline-end: -2.5rem;
  width: 16rem;
  height: 16rem;
  color: rgba(255, 255, 255, 0.08);
  pointer-events: none;
}
.auth-preview-cta {
  background: linear-gradient(to left, var(--color-brand-600), var(--color-accent-500));
}

@media (max-width: 639px) {
  .auth-glow {
    filter: blur(70px);
    opacity: 0.32;
  }
  .auth-grid {
    background-size: 42px 42px;
  }
}
</style>
