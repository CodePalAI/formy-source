<template>
  <div
    v-if="providers.length"
    class="social-auth"
    :class="{ 'is-compact': compact }"
  >
    <div class="social-auth-stack">
      <!--
        Every provider gets the same button: same height, width, stroke,
        radius and type. Only the mark changes. Google's guidelines are the
        strictest (white #FFFFFF surface, #747775 stroke, #1F1F1F label, the
        standard four-colour G), Apple's require a black logo and title on a
        white or black button no smaller than any other sign-in button, and
        Meta permits a light surface carrying the blue "f". One white button
        satisfies all three, so no provider ever reads as the lesser option.

        The marks are the vendors' own artwork: Google's G as served in its
        GSI button, Apple's medium logo file from appleid.auth.js (drawn at the
        button's full height, as Apple's custom-button rules ask), and the
        Facebook "f" in Facebook blue.
      -->
      <button
        v-for="provider in orderedProviders"
        :key="provider"
        type="button"
        class="social-auth-button"
        :data-provider="provider"
        :disabled="disabled || Boolean(loading)"
        :aria-busy="loading === provider ? 'true' : null"
        :aria-expanded="provider === 'google' && escapeOffered ? String(escapeOpen) : null"
        :aria-controls="provider === 'google' && escapeOffered ? escapeId : null"
        @click.prevent="choose(provider)"
      >
        <span class="social-auth-mark" aria-hidden="true">
          <span v-if="loading === provider" class="social-auth-spinner" />
          <UIcon
            v-else-if="provider === 'google'"
            name="i-opnform-google-g"
            class="social-auth-icon social-auth-icon--google"
          />
          <UIcon
            v-else-if="provider === 'apple'"
            name="i-opnform-apple-logo"
            class="social-auth-icon social-auth-icon--apple"
          />
          <UIcon
            v-else-if="provider === 'facebook'"
            name="i-opnform-simple-icons-facebook"
            class="social-auth-icon social-auth-icon--facebook"
          />
        </span>
        <span class="social-auth-label">{{ labelFor(provider) }}</span>
        <span class="social-auth-mark" aria-hidden="true" />
      </button>
    </div>

    <!--
      An invite only accepts the invited address, and Apple's "Hide My Email"
      relay never matches it, so an invited visitor is told before choosing.
    -->
    <p v-if="appleInviteHint" class="social-auth-note">
      {{ t('auth.register.apple_invite_hint') }}
    </p>

    <!--
      Google refuses OAuth inside an app's webview (403 disallowed_useragent),
      so in Facebook, Instagram and similar browsers the Google button opens
      this way out instead of a dead end. The other methods stay one tap away.
    -->
    <div
      v-if="escapeOpen"
      :id="escapeId"
      ref="escapePanel"
      class="social-auth-escape"
      role="region"
      :aria-labelledby="`${escapeId}-title`"
      tabindex="-1"
    >
      <p :id="`${escapeId}-title`" class="social-auth-escape-title">
        {{ t(mode === 'register' ? 'auth.iab.title_register' : 'auth.iab.title_login') }}
      </p>
      <p class="social-auth-escape-body">
        {{ t(mode === 'register' ? 'auth.iab.body_register' : 'auth.iab.body_login', { app: appName }) }}
      </p>
      <div class="social-auth-escape-actions">
        <a
          v-if="externalHref"
          :href="externalHref"
          class="social-auth-escape-action"
          @click="$emit('escape', { action: 'open', app: browser.app })"
        >
          <UIcon name="i-heroicons-arrow-top-right-on-square" class="size-[18px]" aria-hidden="true" />
          {{ t('auth.iab.open_browser') }}
        </a>
        <button
          v-else
          type="button"
          class="social-auth-escape-action"
          @click="copyLink"
        >
          <UIcon
            :name="copied ? 'i-heroicons-check' : 'i-heroicons-link'"
            class="size-[18px]"
            aria-hidden="true"
          />
          {{ copied ? t('auth.iab.copied') : t('auth.iab.copy_link') }}
        </button>
      </div>
      <p v-if="!externalHref" class="social-auth-escape-hint">
        {{ t('auth.iab.menu_hint_before') }}<UIcon
          name="i-heroicons-ellipsis-horizontal"
          class="mx-1 inline-block size-4 align-[-3px]"
          :aria-label="t('auth.iab.menu_icon_label')"
        />{{ t('auth.iab.menu_hint_after') }}
      </p>
      <p class="sr-only" aria-live="polite">{{ copied ? t('auth.iab.copied') : '' }}</p>
    </div>

    <div
      class="social-auth-divider"
      aria-hidden="true"
    >
      <span class="social-auth-rule" />
      <span>{{ t('auth.login.or') }}</span>
      <span class="social-auth-rule" />
    </div>
  </div>
</template>

<script setup>
/**
 * Every social sign-in entry point, shared by the login and register forms and
 * the quick modal (compact).
 *
 * It owns the whole group rather than one button per provider: the divider and
 * the in-app-browser escape belong to the group, and rendering one component
 * per provider would draw them once per provider. Consent is not drawn here;
 * the register form shows one line for every method, under its action.
 */
import { nextTick } from 'vue'
import { IN_APP_BROWSER_NAMES, externalBrowserHref, orderProvidersFor } from '~/lib/auth/in-app-browser'

const props = defineProps({
  mode: {
    type: String,
    default: 'login',
    validator: (value) => ['login', 'register'].includes(value),
  },
  // Register-only. An invite is its own permission to join, so it keeps the
  // buttons on an instance that has closed public registration, matching
  // RegistrationPolicy on the API.
  hasInvite: { type: Boolean, default: false },
  // An extra gate for surfaces that must never offer social sign-in at all
  // (the self-hosted first-run setup screen, which provisions the very first
  // admin and has no workspace to join yet).
  available: { type: Boolean, default: true },
  // The provider currently mid-flight, or null. A name rather than a boolean so
  // only the button that was pressed spins; all of them are locked meanwhile,
  // because two popups would race for one callback.
  loading: { type: String, default: null },
  disabled: { type: Boolean, default: false },
  compact: { type: Boolean, default: false },
})

const emit = defineEmits(['select', 'escape'])

const { t } = useI18n()
const { providersFor } = useSocialAuth()
const browser = useInAppBrowser()

// Both lists are built up front so `mode` stays reactive.
const loginProviders = providersFor('login')
const registerProviders = providersFor('register', computed(() => props.hasInvite))

const providers = computed(() => {
  if (!props.available) return []

  return props.mode === 'register' ? registerProviders.value : loginProviders.value
})

// Default order on the server and the first client render, so hydration
// matches; the webview order lands on mount. The pre-paint `data-iab`
// attribute (AuthEntryScaffold) has already drawn that order with CSS, so
// nothing moves when it does.
const orderedProviders = computed(() => orderProvidersFor(providers.value, browser.value))

// "Sign up with" vs "Sign in with": naming the action the visitor is taking is
// the clearest signal on the page about which one they are on.
const labelFor = (name) => t(
  props.mode === 'register'
    ? `auth.login_oauth.${name}_register`
    : `auth.login_oauth.${name}`,
)

const appleInviteHint = computed(() => (
  props.mode === 'register' && props.hasInvite && providers.value.includes('apple')
))

const escapeId = useId()
const escapePanel = ref(null)
const escapeOpen = ref(false)
const copied = ref(false)
const escapeOffered = computed(() => browser.value.embedded)
const externalHref = computed(() => (
  escapeOpen.value ? externalBrowserHref(window.location.href, browser.value.platform) : null
))
const appName = computed(() => IN_APP_BROWSER_NAMES[browser.value.app] || t('auth.iab.app_generic'))

const choose = (provider) => {
  if (provider === 'google' && browser.value.embedded) {
    escapeOpen.value = true
    emit('escape', { action: 'shown', app: browser.value.app })
    nextTick(() => escapePanel.value?.focus())
    return
  }

  // A webview either refuses popups or opens them without an opener, so OAuth
  // runs as a full-page redirect there and finishes on the callback page.
  emit('select', provider, { redirect: browser.value.embedded })
}

const copyLink = () => {
  const href = window.location.href
  const done = () => {
    copied.value = true
    emit('escape', { action: 'copy', app: browser.value.app })
  }
  const fallback = () => {
    const field = document.createElement('textarea')
    field.value = href
    field.setAttribute('readonly', '')
    field.style.position = 'fixed'
    field.style.opacity = '0'
    document.body.appendChild(field)
    field.select()
    try {
      document.execCommand('copy')
      done()
    } finally {
      field.remove()
    }
  }

  if (navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(href).then(done).catch(fallback)
  } else {
    fallback()
  }
}
</script>

<style scoped>
.social-auth-stack {
  display: flex;
  flex-direction: column;
  gap: 0.625rem;
}

.social-auth-button {
  display: grid;
  grid-template-columns: 2.25rem minmax(0, 1fr) 2.25rem;
  align-items: center;
  width: 100%;
  min-height: 3rem;
  padding-inline: 0.625rem;
  border: 1px solid #747775;
  border-radius: 0.75rem;
  background-color: #ffffff;
  color: #1f1f1f;
  font-size: var(--text-base);
  font-weight: 500;
  line-height: 1.25rem;
  cursor: pointer;
  transition: background-color 160ms ease,
    border-color 160ms ease,
    box-shadow 200ms cubic-bezier(0.22, 1, 0.36, 1),
    transform 200ms cubic-bezier(0.22, 1, 0.36, 1);
  -webkit-tap-highlight-color: transparent;
}

.social-auth-button[data-provider="apple"] {
  color: #000000;
}

.social-auth-label {
  min-width: 0;
  overflow: hidden;
  text-align: center;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.social-auth-mark {
  display: flex;
  align-items: center;
  justify-content: center;
  height: 100%;
}

.social-auth-icon {
  display: block;
}

.social-auth-icon--google {
  width: 1.25rem;
  height: 1.25rem;
}

/* Apple's logo file carries its own padding and is drawn at the button's
   full inner height, per Apple's custom-button rules. */
.social-auth-icon--apple {
  width: calc((3rem - 2px) * 31 / 44);
  height: calc(3rem - 2px);
  color: #000000;
}

.social-auth-icon--facebook {
  width: 1.25rem;
  height: 1.25rem;
  color: #0866ff;
}

.social-auth-spinner {
  width: 1.125rem;
  height: 1.125rem;
  border: 2px solid rgb(31 31 31 / 0.18);
  border-top-color: #1f1f1f;
  border-radius: 9999px;
  animation: social-auth-spin 700ms linear infinite;
}

@keyframes social-auth-spin {
  to { transform: rotate(360deg); }
}

@media (hover: hover) {
  .social-auth-button:hover:not(:disabled) {
    border-color: var(--color-ink-600);
    background-color: var(--color-ink-50);
    box-shadow: 0 8px 18px -12px rgb(21 21 28 / 0.42);
    transform: translateY(-1px);
  }
}

/* Tactile press: the lift resolves back down under the finger. */
.social-auth-button:active:not(:disabled) {
  background-color: var(--color-ink-100);
  box-shadow: none;
  transform: translateY(0) scale(0.99);
}

.social-auth-button:focus-visible {
  outline: 2px solid var(--color-brand-600);
  outline-offset: 2px;
}

.social-auth-button:disabled {
  cursor: not-allowed;
}

.social-auth-button:disabled:not([aria-busy="true"]) {
  opacity: 0.55;
}

.social-auth-note {
  margin-top: 0.625rem;
  font-size: var(--text-sm);
  line-height: 1.25rem;
  color: var(--color-ink-600);
  text-align: center;
  text-wrap: pretty;
}

/*
 * Webview order before hydration; after it the DOM carries the same order.
 * The ancestor is written plainly: a scoped rule only scopes its last
 * compound, so this compiles to `html[data-iab] .social-auth-button[data-v]`.
 */
html[data-iab="meta"] .social-auth-button[data-provider="facebook"] { order: 1; }
html[data-iab="meta"] .social-auth-button[data-provider="apple"] { order: 2; }
html[data-iab="other"] .social-auth-button[data-provider="apple"] { order: 1; }
html[data-iab="other"] .social-auth-button[data-provider="facebook"] { order: 2; }
html[data-iab] .social-auth-button[data-provider="google"] { order: 3; }

.social-auth-escape {
  margin-top: 0.75rem;
  padding: 0.875rem 1rem 1rem;
  border: 1px solid var(--color-brand-100);
  border-radius: 0.875rem;
  background-color: color-mix(in srgb, var(--color-brand-50) 70%, white);
  color: var(--color-ink-800);
  animation: social-auth-escape-in 260ms cubic-bezier(0.22, 1, 0.36, 1) both;
}

.social-auth-escape:focus {
  outline: none;
}

.social-auth-escape:focus-visible {
  outline: 2px solid var(--color-brand-600);
  outline-offset: 2px;
}

.social-auth-escape-title {
  font-size: var(--text-base);
  font-weight: 600;
  line-height: 1.375rem;
  color: var(--color-ink-950);
}

.social-auth-escape-body,
.social-auth-escape-hint {
  margin-top: 0.25rem;
  font-size: var(--text-sm);
  line-height: 1.25rem;
  color: var(--color-ink-600);
}

.social-auth-escape-actions {
  margin-top: 0.75rem;
}

.social-auth-escape-action {
  display: inline-flex;
  min-height: 2.75rem;
  align-items: center;
  gap: 0.5rem;
  padding-inline: 1rem;
  border-radius: 0.75rem;
  background-color: var(--color-ink-950);
  color: #ffffff;
  font-size: var(--text-sm);
  font-weight: 600;
  text-decoration: none;
  transition: background-color 160ms ease, transform 160ms ease;
}

.social-auth-escape-action:hover {
  background-color: var(--color-ink-800);
}

.social-auth-escape-action:active {
  transform: scale(0.98);
}

.social-auth-escape-action:focus-visible {
  outline: 2px solid var(--color-brand-600);
  outline-offset: 2px;
}

.social-auth-escape-hint {
  margin-top: 0.625rem;
}

@keyframes social-auth-escape-in {
  from { opacity: 0; transform: translateY(-4px); }
  to { opacity: 1; transform: none; }
}

.social-auth-divider {
  display: flex;
  align-items: center;
  gap: 0.875rem;
  margin-block: 1.375rem;
  font-size: var(--text-sm);
  font-weight: 500;
  color: var(--color-ink-500);
}

.social-auth-rule {
  height: 1px;
  flex: 1;
  background-color: var(--color-ink-200);
}

/* The quick modal: same group, a size down. Still 44px tall for touch. */
.is-compact .social-auth-stack {
  gap: 0.5rem;
}

.is-compact .social-auth-button {
  min-height: 2.75rem;
}

.is-compact .social-auth-icon--apple {
  width: calc((2.75rem - 2px) * 31 / 44);
  height: calc(2.75rem - 2px);
}

.is-compact .social-auth-divider {
  margin-block: 1rem;
}

/* Short phones: 44px buttons and a tighter rule keep the email path in view. */
@media (max-width: 639px) and (max-height: 720px) {
  .social-auth-stack {
    gap: 0.5rem;
  }

  .social-auth-button {
    min-height: 2.75rem;
  }

  .social-auth-icon--apple {
    width: calc((2.75rem - 2px) * 31 / 44);
    height: calc(2.75rem - 2px);
  }

  .social-auth-divider {
    margin-block: 1rem;
  }
}

@media (prefers-reduced-motion: reduce) {
  .social-auth-button,
  .social-auth-escape-action {
    transition-duration: 0.01ms;
  }

  .social-auth-button:hover:not(:disabled),
  .social-auth-button:active:not(:disabled) {
    transform: none;
  }

  .social-auth-escape {
    animation: none;
  }

  .social-auth-spinner {
    animation-duration: 1.6s;
  }
}
</style>
