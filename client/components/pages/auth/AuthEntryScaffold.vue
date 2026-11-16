<template>
  <div
    dir="rtl"
    class="auth-entry"
    :data-testid="`${mode}-page`"
  >
    <a href="#auth-main" class="auth-skip-link">
      {{ t('auth.scaffold.skip_to_form') }}
    </a>

    <div class="auth-layout">
      <div class="auth-pane">
        <header class="auth-topbar" style="padding-top: env(safe-area-inset-top);">
          <!-- The onboarding step is a gate with no way back in, so its brand is not a link. -->
          <component
            :is="isOnboarding ? 'span' : NuxtLink"
            v-bind="brandAttrs"
            class="auth-brand"
          >
            <span class="auth-brand-mark">
              <img
                src="/img/logo-96.png"
                alt=""
                aria-hidden="true"
                width="18"
                height="18"
                class="size-[18px] object-contain"
                decoding="async"
                loading="eager"
              >
            </span>
            <span class="truncate text-base font-semibold text-ink-950" translate="no">{{ appName }}</span>
            <span v-if="stepLabel" class="auth-step-label">{{ stepLabel }}</span>
          </component>

          <!-- Onboarding has one way out, signing out, where the switch would sit. -->
          <div v-if="isOnboarding" class="flex min-w-0 items-center gap-1 sm:gap-3">
            <span v-if="exitPrompt" class="hidden truncate text-sm text-ink-600 md:inline">{{ exitPrompt }}</span>
            <button
              v-if="exitLabel"
              type="button"
              class="auth-switch"
              :disabled="exitBusy"
              @click="emit('exit')"
            >
              {{ exitLabel }}
            </button>
          </div>
          <div v-else class="flex min-w-0 items-center gap-1 sm:gap-3">
            <NuxtLink
              :to="{ name: 'index' }"
              :prefetch="false"
              class="auth-topbar-link hidden xl:inline-flex"
            >
              <UIcon name="i-heroicons-arrow-right" class="size-4" aria-hidden="true" />
              {{ t('auth.scaffold.home') }}
            </NuxtLink>
            <span class="hidden truncate text-sm text-ink-600 md:inline">{{ switchPrompt }}</span>
            <NuxtLink :to="switchRoute" class="auth-switch">
              {{ switchLabel }}
            </NuxtLink>
          </div>
        </header>

        <div id="auth-main" tabindex="-1" class="auth-body">
          <div class="auth-column">
            <slot name="before-form" />

            <div class="auth-intro auth-rise">
              <h1 class="auth-title">
                {{ title }}
              </h1>
              <p v-if="subtitle" class="auth-subtitle">
                {{ subtitle }}
              </p>
            </div>

            <div class="auth-rise" style="--rise: 1">
              <slot />
            </div>

            <slot name="after-form" />

            <!--
              Concrete product proof on phones, where the desk's stage is not
              shown. What the product does, never generic reassurance: the
              "free to start / no credit card" strip was removed on purpose.
            -->
            <p v-if="!isOnboarding" class="auth-proof" data-auth-proof>
              <UIcon name="i-heroicons-check-badge" class="size-[18px] shrink-0 text-brand-600" aria-hidden="true" />
              <span>{{ t('auth.scaffold.proof_signature') }}</span>
            </p>
          </div>
        </div>

        <!--
          Links off the sign-in pages are not prefetched: a visitor here is
          signing up, and prefetching the homepage, privacy and terms chunks
          cost a phone ~120KB of script it almost never runs.
        -->
        <footer class="auth-footer">
          <p>{{ t('auth.scaffold.copyright', { year: currentYear }) }}</p>
          <nav :aria-label="t('auth.scaffold.legal_nav')">
            <ul class="flex flex-wrap items-center gap-x-4">
              <li>
                <button type="button" class="auth-footer-help" @click="openSupport()">
                  {{ t('support.launcher') }}
                </button>
              </li>
              <li><NuxtLink :to="{ name: 'privacy-policy' }" :prefetch="false">{{ t('auth.scaffold.privacy') }}</NuxtLink></li>
              <li><NuxtLink :to="{ name: 'terms-conditions' }" :prefetch="false">{{ t('auth.scaffold.terms') }}</NuxtLink></li>
              <li><NuxtLink to="/accessibility-statement" :prefetch="false">{{ t('auth.scaffold.accessibility') }}</NuxtLink></li>
            </ul>
          </nav>
        </footer>
      </div>

      <!--
        The desk: the page's one display moment, from lg up only. It is never
        shown on a phone, and because it hydrates only when visible its script
        never loads there either. The login page shows the same scene at rest.
      -->
      <aside v-if="isOnboarding" class="auth-desk auth-desk--onboarding">
        <div class="auth-desk-inner">
          <slot name="desk" />
        </div>
      </aside>
      <div v-else class="auth-desk" aria-hidden="true">
        <div class="auth-desk-inner">
          <LazyAuthStage
            v-if="mode === 'register'"
            hydrate-on-visible
            :scene="stage"
            :play="true"
          />
          <LazyAuthStage
            v-else
            hydrate-never
            :scene="stage"
            :play="false"
          />
        </div>
        <!-- Google One Tap docks here on desktop, clear of the header. -->
        <div id="auth-one-tap" class="auth-one-tap" />
      </div>
    </div>
  </div>
</template>

<script setup>
import { NuxtLink } from '#components'
import { buildAuthSwitchTarget } from '~/lib/auth/template-intent'
import { IN_APP_BROWSER_BOOT_SCRIPT } from '~/lib/auth/in-app-browser'

const props = defineProps({
  mode: {
    type: String,
    default: 'login',
    validator: (value) => ['login', 'register', 'onboarding'].includes(value),
  },
  title: { type: String, required: true },
  subtitle: { type: String, default: '' },
  // A quiet label beside the brand, such as "צעד אחרון" on the phone step.
  stepLabel: { type: String, default: '' },
  // Onboarding's exit (signing out), shown where the login/register switch is.
  exitLabel: { type: String, default: '' },
  exitPrompt: { type: String, default: '' },
  exitBusy: { type: Boolean, default: false },
  // What the desk's stage plays: the visitor's template when there is one.
  stage: { type: Object, default: null },
})

const emit = defineEmits(['exit'])

const { t } = useI18n()
const runtimeConfig = useRuntimeConfig()
const route = useRoute()

// Marks `<html data-iab>` before the first paint inside an app's webview, so
// the provider buttons are drawn in the order that works there from the
// start (SocialAuthButtons). The script is the same text for every visitor,
// which keeps the per-URL cached HTML shareable.
useHead({
  script: [{ key: 'formy-iab', innerHTML: IN_APP_BROWSER_BOOT_SCRIPT, tagPosition: 'head' }],
})

// Resolved on click: the support composable reaches for the auth store, which
// a sign-in page has no other reason to wake.
const nuxtApp = useNuxtApp()
const openSupport = () => nuxtApp.runWithContext(() => useSupport().open())

const appName = computed(() => runtimeConfig.public.appName || 'Formy')
const isOnboarding = computed(() => props.mode === 'onboarding')
const brandAttrs = computed(() => (isOnboarding.value
  ? {}
  : { 'to': { name: 'index' }, 'prefetch': false, 'aria-label': appName.value }))
const currentYear = new Date().getFullYear()
const switchRoute = computed(() => buildAuthSwitchTarget(props.mode, route.fullPath))
const switchPrompt = computed(() => props.mode === 'login'
  ? t('auth.login.no_account')
  : t('auth.register.have_account'))
const switchLabel = computed(() => props.mode === 'login'
  ? t('auth.login.register_link')
  : t('auth.register.login_link'))
</script>

<style scoped>
.auth-entry {
  display: flex;
  min-height: 100dvh;
  min-width: 0;
  flex-direction: column;
  overflow-x: clip;
  background: #ffffff;
  color: var(--color-ink-800);
  color-scheme: light;
  touch-action: manipulation;
}

.auth-entry :deep(a) {
  -webkit-tap-highlight-color: transparent;
}

.auth-skip-link {
  position: fixed;
  inset-inline-start: 1rem;
  top: 0.75rem;
  z-index: 50;
  padding: 0.5rem 1rem;
  border-radius: 0.5rem;
  background: var(--color-ink-950);
  color: #ffffff;
  font-size: var(--text-sm);
  font-weight: 600;
  transform: translateY(-5rem);
  transition: transform 160ms ease;
}

.auth-skip-link:focus {
  transform: none;
}

/* ── Layout ────────────────────────────────────────────────────────────── */
.auth-layout {
  display: grid;
  flex: 1;
  grid-template-columns: minmax(0, 1fr);
}

.auth-pane {
  display: flex;
  min-width: 0;
  min-height: 100dvh;
  flex-direction: column;
}

.auth-topbar {
  display: flex;
  min-height: 3.5rem;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  padding-inline: 1.25rem;
}

.auth-brand {
  display: inline-flex;
  min-width: 0;
  min-height: 2.75rem;
  align-items: center;
  gap: 0.5rem;
  border-radius: 0.5rem;
  text-decoration: none;
}

/* A quiet step marker beside the brand; not an eyebrow over the title. */
.auth-step-label {
  margin-inline-start: 0.25rem;
  padding-inline-start: 0.75rem;
  border-inline-start: 1px solid var(--color-ink-200);
  font-size: var(--text-sm);
  font-weight: 500;
  line-height: 1.25rem;
  color: var(--color-ink-500);
  white-space: nowrap;
}

.auth-brand-mark {
  display: flex;
  width: 2rem;
  height: 2rem;
  align-items: center;
  justify-content: center;
  border-radius: 0.5rem;
  background: #ffffff;
  box-shadow: 0 0 0 1px var(--color-ink-100) inset, 0 1px 2px rgb(15 23 42 / 0.05);
}

.auth-topbar-link {
  min-height: 2.75rem;
  align-items: center;
  gap: 0.375rem;
  padding-inline: 0.5rem;
  border-radius: 0.5rem;
  color: var(--color-ink-600);
  font-size: var(--text-sm);
  font-weight: 500;
  transition: background-color 120ms ease, color 120ms ease;
}

.auth-topbar-link:hover {
  background: var(--color-ink-50);
  color: var(--color-ink-950);
}

.auth-switch {
  display: inline-flex;
  min-height: 2.75rem;
  flex-shrink: 0;
  align-items: center;
  padding-inline: 1rem;
  border: 1px solid var(--color-ink-200);
  border-radius: 0.75rem;
  background: #ffffff;
  color: var(--color-ink-900);
  font-size: var(--text-sm);
  font-weight: 600;
  transition: border-color 120ms ease, background-color 120ms ease;
}

.auth-switch:hover:not(:disabled) {
  border-color: var(--color-ink-300);
  background: var(--color-ink-50);
}

button.auth-switch {
  cursor: pointer;
}

.auth-switch:disabled {
  cursor: default;
  opacity: 0.6;
}

.auth-body {
  display: flex;
  flex: 1;
  justify-content: center;
  padding: 0.5rem 1.25rem 2rem;
}

.auth-body:focus {
  outline: none;
}

.auth-column {
  display: flex;
  width: 100%;
  max-width: 26.5rem;
  flex-direction: column;
}

.auth-intro {
  margin-bottom: 1.5rem;
}

.auth-title {
  font-size: var(--text-2xl);
  font-weight: 700;
  line-height: var(--leading-tight);
  letter-spacing: 0;
  color: var(--color-ink-950);
  text-wrap: balance;
}

.auth-subtitle {
  margin-top: 0.5rem;
  font-size: var(--text-base);
  line-height: 1.5rem;
  color: var(--color-ink-600);
  text-wrap: pretty;
}

.auth-footer {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0 1rem;
  padding: 0.375rem 1.25rem calc(0.375rem + env(safe-area-inset-bottom));
  border-top: 1px solid var(--color-ink-100);
  font-size: var(--text-xs);
  color: var(--color-ink-500);
}

/* 44px tall targets; the footer's padding is trimmed to match. */
.auth-footer :deep(a),
.auth-footer-help {
  display: inline-flex;
  min-height: 2.75rem;
  align-items: center;
  color: var(--color-ink-600);
  text-underline-offset: 3px;
}

.auth-footer :deep(a:hover),
.auth-footer-help:hover {
  color: var(--color-ink-950);
  text-decoration: underline;
}

.auth-footer-help {
  font-weight: 600;
  color: var(--color-brand-700);
}

.auth-proof {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.375rem;
  margin-top: 1.25rem;
  padding-top: 1rem;
  border-top: 1px solid var(--color-ink-100);
  font-size: var(--text-sm);
  line-height: 1.25rem;
  color: var(--color-ink-600);
  text-align: center;
}

.auth-desk {
  display: none;
}

/* ── Entrance: one short rise for the form column, CSS only ────────────── */
@media (prefers-reduced-motion: no-preference) {
  .auth-rise {
    animation: auth-rise 560ms cubic-bezier(0.22, 1, 0.36, 1) both;
    animation-delay: calc(var(--rise, 0) * 80ms);
  }
}

@keyframes auth-rise {
  from {
    opacity: 0;
    transform: translateY(0.625rem);
  }
}

/* Short phones (an SE, or any phone with the cookie sheet up) keep the
   whole action group above the fold: a smaller title, tighter rhythm. */
@media (max-width: 639px) and (max-height: 720px) {
  .auth-title {
    font-size: var(--text-xl);
  }

  .auth-subtitle {
    margin-top: 0.25rem;
  }

  .auth-intro {
    margin-bottom: 1.125rem;
  }
}

/* ── Wider screens ─────────────────────────────────────────────────────── */
@media (min-width: 640px) {
  .auth-topbar {
    min-height: 4rem;
    padding-inline: 2rem;
  }

  .auth-body {
    align-items: center;
    padding: 2rem 2rem 3rem;
  }

  .auth-title {
    font-size: var(--text-3xl);
  }

  .auth-subtitle {
    font-size: var(--text-md);
    line-height: 1.625rem;
  }

  .auth-intro {
    margin-bottom: 2rem;
  }

  .auth-footer {
    padding: 0.375rem 2rem;
  }
}

@media (min-width: 1024px) {
  .auth-layout {
    grid-template-columns: minmax(30rem, 0.92fr) minmax(0, 1.08fr);
  }

  .auth-topbar {
    padding-inline: 2.5rem;
  }

  .auth-footer {
    padding-inline: 2.5rem;
    border-top: 0;
  }

  /* The desk's stage is the proof from here up. */
  .auth-proof {
    display: none;
  }

  .auth-desk {
    position: relative;
    display: block;
    border-inline-start: 1px solid var(--color-ink-100);
    background:
      radial-gradient(120% 80% at 100% 0%, color-mix(in srgb, var(--color-brand-50) 90%, white) 0%, transparent 60%),
      linear-gradient(180deg, var(--color-ink-50) 0%, color-mix(in srgb, var(--color-brand-50) 55%, var(--color-ink-50)) 100%);
  }

  .auth-desk-inner {
    position: sticky;
    top: 0;
    height: 100dvh;
    min-height: 38rem;
  }

  /* The onboarding desk holds real content (the message preview and why we
     ask), so it grows with it instead of pinning a viewport-tall scene. */
  /* Its glow stays on the desk instead of tinting the form column. */
  .auth-desk--onboarding {
    overflow: clip;
  }

  .auth-desk--onboarding .auth-desk-inner {
    display: flex;
    height: auto;
    min-height: 100dvh;
    align-items: center;
    justify-content: center;
    padding: 3rem 2.5rem;
  }

  .auth-one-tap {
    position: absolute;
    top: 1.25rem;
    inset-inline-end: 1.25rem;
    z-index: 30;
  }
}

@media (prefers-reduced-motion: reduce) {
  .auth-skip-link,
  .auth-topbar-link,
  .auth-switch {
    transition: none;
  }
}
</style>
