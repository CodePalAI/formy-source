<template>
  <div>
    <forgot-password-modal
      :show="showForgotModal"
      :initial-email="form.email"
      @close="showForgotModal = false"
    />

    <two-factor-verification-modal
      v-if="pendingAuthToken"
      :show="showTwoFactorModal"
      :pending-auth-token="pendingAuthToken"
      @verified="handleTwoFactorVerifiedAndRedirect"
      @cancel="handleTwoFactorCancel"
    />

    <v-form
      method="POST"
      form-class="auth-form flex min-w-0 flex-col"
      :class="{ 'is-compact': isQuick }"
      :form="form"
      :aria-busy="!isReady"
      @submit.prevent="login"
    >
      <!-- SSR controls must not accept input or native submissions before Vue owns the form. -->
      <fieldset :disabled="!isReady" class="m-0 flex min-w-0 w-full flex-col border-0 p-0">
      <SocialAuthButtons
        mode="login"
        :compact="isQuick"
        :loading="socialLoading"
        :disabled="form.busy || redirecting"
        @select="signInWithProvider"
        @escape="logInAppEscape"
      />

      <!-- General authentication error. Rendered inline inside the form (and
           therefore inside the quick-login modal) so it is never shown only as
           a corner toast that a user focused on the modal can miss. Field-level
           errors (e.g. a malformed address) still render under their inputs. -->
      <div
        v-if="form.errors.has('error')"
        class="mb-4 rounded-xl border border-red-200 bg-red-50 p-3 dark:border-red-700 dark:bg-red-900/30"
        role="alert"
      >
        <p class="text-sm font-medium text-red-700 dark:text-red-200">
          {{ form.errors.get('error') }}
        </p>
      </div>

      <!--
        Rejected credentials get their own block instead of a red line under
        the email input. Blaming the address is wrong — nine times in ten the
        address was fine and the password was not — and it left the one person
        who can fix it staring at a dead end: a user who has forgotten her
        password reads "incorrect", retries the same password, and gives up.
        The way out is stated here, one tap away, with the address already
        carried across.
      -->
      <div
        v-if="credentialsRejected"
        class="mb-4 rounded-xl border border-red-200 bg-red-50 p-3 dark:border-red-700 dark:bg-red-900/30"
        role="alert"
      >
        <p class="text-sm font-medium text-red-800 dark:text-red-200">
          {{ credentialsRejected }}
        </p>
        <a
          v-if="isQuick"
          href="#"
          class="mt-1.5 inline-flex min-h-9 items-center text-sm font-semibold text-red-800 underline underline-offset-4 hover:text-red-900 dark:text-red-200"
          @click.prevent="showForgotModal = true"
        >{{ $t('auth.login.reset_password_cta') }}</a>
        <NuxtLink
          v-else
          :to="{ name: 'password-email', query: form.email ? { email: form.email } : {} }"
          class="mt-1.5 inline-flex min-h-9 items-center text-sm font-semibold text-red-800 underline underline-offset-4 hover:text-red-900 dark:text-red-200"
        >
          {{ $t('auth.login.reset_password_cta') }}
        </NuxtLink>
      </div>

      <!-- Email -->
      <text-input
        name="email"
        :label="$t('auth.login.email')"
        required
        native-type="email"
        autocomplete="username"
        inputmode="email"
        autocapitalize="none"
        :spellcheck="false"
        dir="ltr"
        :ui="authInputUi"
        :wrapper-class="isQuick ? 'mt-0 mb-3 gap-1.5' : 'mt-0 mb-4 gap-1.5'"
        :placeholder="$t('auth.login.email_placeholder')"
      />

      <!-- Password - hidden if OIDC available and not forced to show -->
      <VTransition name="fadeHeight">
      <AuthPasswordInput
        v-if="showPasswordField"
        ref="passwordInputRef"
        :placeholder="$t('auth.login.password_placeholder')"
        name="password"
        :label="$t('auth.login.password')"
        autocomplete="current-password"
        :ui="authInputUi"
        wrapper-class="my-0 gap-1.5"
        required
        @input-filled="login"
      />
      </VTransition>  

      <!-- Remember Me & Forgot Password - only show when password field is visible -->
      <div
        v-if="showPasswordField"
        class="flex flex-wrap items-center justify-between gap-x-4 gap-y-1"
        :class="isQuick ? 'mt-1' : 'mt-3'"
      >
        <CheckboxInput
          class="min-w-0"
          name="remember"
          size="small"
          :wrapper-class="isQuick ? 'my-0' : undefined"
          :label="$t('auth.login.remember_me')"
        >
          <!-- The label reaches back over the box so the whole row is one 44px target on a phone. -->
          <template #label>
            <label
              for="remember"
              class="relative -ms-7 inline-flex min-h-11 cursor-pointer select-none items-center ps-7 text-sm text-neutral-700 dark:text-neutral-200"
            >{{ $t('auth.login.remember_me') }}</label>
          </template>
        </CheckboxInput>

        <div class="flex-shrink-0 text-end">
          <a
            v-if="isQuick"
            href="#"
            class="inline-flex min-h-11 items-center text-sm font-medium text-brand-700 hover:text-brand-800 hover:underline dark:text-brand-300 dark:hover:text-brand-200"
            @click.prevent="showForgotModal = true"
          >
            {{ $t('auth.login.forgot_password') }}
          </a>
          <NuxtLink
            v-else
            :to="{ name: 'password-email', query: form.email ? { email: form.email } : {} }"
            class="inline-flex min-h-11 items-center text-sm font-medium text-brand-700 hover:text-brand-800 hover:underline"
          >
            {{ $t('auth.login.forgot_password') }}
          </NuxtLink>
        </div>
      </div>

      <!--
        Asked for only after the API refused an attempt without one: once an
        address has had too many wrong passwords from anywhere
        (LoginController::validateLogin). Nobody else ever sees it.
      -->
      <div
        v-if="captchaRequired && reCaptchaSiteKey"
        class="mx-auto mt-4 w-max max-w-full"
      >
        <CaptchaInput
          ref="captcha"
          provider="recaptcha"
          :form="form"
          :site-key="reCaptchaSiteKey"
          language="he"
        />
      </div>

      <!-- Submit Button -->
      <UButton
        class="auth-submit"
        block
        size="lg"
        :loading="form.busy || redirecting"
        :disabled="form.busy || redirecting || Boolean(socialLoading)"
        type="submit"
        :label="submitLabel"
      />
      </fieldset>

      <!--
        Sign-up prompt, sitting directly under the submit button.
        A visitor without an account reads down the form and hits "התחברות"
        with nowhere else to go — the only route to /register used to be a
        link in the page header, far outside the reading path and off-screen
        on mobile once the keyboard opens. Rendered in both surfaces: the
        quick-login modal swaps to the register modal in place (it has no
        header to fall back on), while the full page links to /register and
        carries the current `ref` query through so acquisition attribution
        survives the hop.
      -->
      <p
        v-if="registrationAvailable"
        class="text-center text-sm text-ink-600 dark:text-neutral-400"
        :class="isQuick ? 'mt-4' : 'mt-5'"
      >
        {{ $t('auth.login.no_account') }}
        <a
          v-if="isQuick"
          href="#"
          class="ms-1 font-semibold text-brand-700 underline-offset-4 hover:text-brand-800 hover:underline dark:text-brand-300 dark:hover:text-brand-200"
          @click.prevent="$emit('openRegister')"
        >{{ $t('auth.login.register_link') }}</a>
        <NuxtLink
          v-else
          :to="registerRoute"
          class="ms-1 font-semibold text-brand-700 underline-offset-4 hover:text-brand-800 hover:underline"
        >{{ $t('auth.login.register_link') }}</NuxtLink>
      </p>
    </v-form>

    <!-- Google One Tap -->
    <ClientOnly>
      <GoogleOneTap
        context="signin"
        :is-quick="isQuick"
        :prompt-parent-id="isQuick ? null : 'auth-one-tap'"
      />
    </ClientOnly>
  </div>
</template>

<script setup>
import ForgotPasswordModal from "../ForgotPasswordModal.vue"
import AuthPasswordInput from "./AuthPasswordInput.vue"
import GoogleOneTap from "~/components/vendor/GoogleOneTap.vue"
import { WindowMessageTypes } from "~/composables/useWindowMessage"
import { usePostAuthNavigation } from "~/composables/usePostAuthNavigation"
import '~/css/auth-form.css'
import { readableServerMessage } from '~/lib/server-message.js'
import { buildAuthIntention, buildAuthSwitchTarget, parseAuthIntention } from '~/lib/auth/template-intent'
import { AUTH_INPUT_COMPACT_UI, AUTH_INPUT_UI } from '~/lib/auth/field-ui'

// Props
const props = defineProps({
  isQuick: {
    type: Boolean,
    required: false,
    default: false,
  },
})

// Emits
defineEmits(['openRegister'])

// Composables
const oAuth = useOAuth()
const { t } = useI18n()
const route = useRoute()
const { logEvent } = useAmplitude()
const { login: loginMutationFactory } = useAuth()
const { navigateAfterAuth } = usePostAuthNavigation()
const authFlow = useAuthFlow()
const { showTwoFactorModal, pendingAuthToken, handleTwoFactorVerified, handleTwoFactorCancel: cancelTwoFactor, handleTwoFactorError } = authFlow
const { isAuthenticated } = useIsAuthenticated()
const { completeLinkIfNeeded } = useOidcLinking()

// Feature flags
const oidcAvailable = useFeatureFlagRef('oidc.available', false)
const oidcForced = useFeatureFlagRef('oidc.forced', false)
const { registrationOpen } = useSocialAuth()

// Reactive data
const form = useForm({
  email: typeof route.query.email === 'string' ? route.query.email : "",
  password: "",
  remember: false,
  'g-recaptcha-response': null,
})

const loginMutation = loginMutationFactory()
const showForgotModal = ref(false)
const showPasswordField = ref(!oidcAvailable.value || oidcForced.value)
const passwordInputRef = ref(null)
const redirecting = ref(false)
const isReady = ref(false)
// undefined means no local attempt; null means an attempt had no usable context.
let pendingIntention
// The provider whose popup is currently in flight, or null. Named rather than
// boolean so only the button that was clicked spins.
const socialLoading = ref(null)
// Holds the message when the API rejected the credentials specifically, so
// the form can offer a password reset. Any other 422 keeps its normal
// field-level rendering.
const credentialsRejected = ref('')
const captcha = ref(null)
const captchaRequired = ref(false)
// The key the API verifies against, as on the register form.
const apiCaptchaSiteKeys = useFeatureFlagRef('services.captcha_site_keys', null)
const runtimeConfig = useRuntimeConfig()
const reCaptchaSiteKey = computed(() => {
  return apiCaptchaSiteKeys.value?.recaptcha || runtimeConfig.public.reCaptchaSiteKey || null
})

// Typing again is the user saying "this attempt is different" — the previous
// verdict, and the reset offer attached to it, should not outlive it.
watch(() => [form.email, form.password], () => {
  credentialsRejected.value = ''
})

const authInputUi = computed(() => (props.isQuick ? AUTH_INPUT_COMPACT_UI : AUTH_INPUT_UI))
const registrationAvailable = registrationOpen
const registerRoute = computed(() => buildAuthSwitchTarget('login', route.fullPath))
const submitLabel = computed(() => {
  if (form.busy || redirecting.value) return t('auth.login.submitting')
  if (oidcAvailable.value && !showPasswordField.value) return t('auth.login.continue')
  return t('auth.login.submit')
})

// Watch for password field visibility to focus it
watch(showPasswordField, async (newValue) => {
  if (newValue) {
    await nextTick()
    // Find the password input element by name/id
    const passwordInput = document.querySelector('input[name="password"][type="password"]')
    if (passwordInput) {
      passwordInput.focus()
    }
  }
})

// Lifecycle
onMounted(() => {
  if (!props.isQuick) {
    logEvent('auth_entry_viewed', { mode: 'login', surface: 'page' })
  }

  // Use the window message composable
  const windowMessage = useWindowMessage(WindowMessageTypes.LOGIN_COMPLETE)
  
  // Listen for login complete messages
  windowMessage.listen((payload) => {
    redirect({
      isNewUser: Boolean(payload?.isNewUser),
      isInvited: Boolean(payload?.isInvited),
      authIntention: Object.hasOwn(payload || {}, 'authIntention')
        ? buildAuthIntention(payload.authIntention) ?? undefined : undefined,
    })
  })
  isReady.value = true
})

// Methods
const checkOidcOptions = async () => {
  if (!oidcAvailable.value || !form.email || form.busy) {
    return
  }

  form.post('/auth/oidc/options', { body: { email: form.email } })
    .then(async (response) => {
      if (response.action === 'redirect') {
        // Get the redirect URL from the backend
        try {
          const redirectResponse = await form.post(`/auth/${response.slug}/redirect`)
          
          if (redirectResponse.redirect_url) {
            // Redirect to OIDC provider
            window.location.href = redirectResponse.redirect_url
            return
          } else if (redirectResponse.error) {
            // Handle error from redirect endpoint
            useAlert().error(redirectResponse.error || 'התחלת האימות OIDC נכשלה.')
            showPasswordField.value = true
            return
          }
        } catch (error) {
          // Handle network or server errors
          const errorMessage = error.response?._data?.error || readableServerMessage(error) || 'התחלת האימות OIDC נכשלה.'
          useAlert().error(errorMessage)
          showPasswordField.value = true
          return
        }
      } else if (response.action === 'blocked') {
        // OIDC is forced but no connection found
        useAlert().error(t('auth.login.oidc_required'))
        return
      } else {
        // Fallback to password login
        showPasswordField.value = true
      }
    })
    .catch((error) => {
      // Form automatically handles 422 validation errors (invalid email, etc.)
      // Only show password field as fallback for non-validation errors
      if (error.response?.status !== 422) {
        showPasswordField.value = true
      }
    })
}

const login = () => {
  // Two things can fire this in a single gesture — Enter in the password field
  // and the submit button — and the button stays live for the whole redirect.
  // The second POST /login carries the token the first one just stored, and the
  // API's guest guard rejects it as "already authenticated": an error about
  // nothing, on a screen the user has already finished with.
  if (form.busy || redirecting.value) {
    return Promise.resolve()
  }

  // Already signed in and still here. That means an earlier attempt did
  // authenticate but its navigation never landed, so there is nothing to send —
  // only somewhere to go.
  if (isAuthenticated.value) {
    return redirect()
  }

  // If OIDC is available and password field is hidden, check OIDC options first
  if (oidcAvailable.value && !showPasswordField.value) {
    if (!form.email) {
      form.errors.set('email', t('auth.login.email_required'))
      return Promise.resolve()
    }
    logEvent('auth_method_selected', {
      mode: 'login',
      method: 'oidc_discovery',
      surface: props.isQuick ? 'quick' : 'page',
    })
    checkOidcOptions()
    return Promise.resolve()
  }

  // Normal password login
  if (!form.password && showPasswordField.value) {
    // Surface inline under the password field (inside the modal) rather than as
    // a corner toast that users focused on the modal tend to miss.
    form.errors.set('password', t('auth.login.password_required'))
    return Promise.resolve()
  }

  logEvent('auth_method_selected', {
    mode: 'login',
    method: 'credentials',
    surface: props.isQuick ? 'quick' : 'page',
  })

  credentialsRejected.value = ''
  const authIntention = buildAuthIntention(route.fullPath)
  pendingIntention = authIntention

  return form.mutate(loginMutation).then(() => {
    // If 2FA modal is shown, don't redirect yet (handled in handleTwoFactorVerified)
    if (!showTwoFactorModal.value) {
      // The login itself already succeeded and the token is stored, so a failed
      // SSO link is not a reason to stay on /login — that stranded the user in
      // an authenticated session on the sign-in page with no way forward.
      // completeLinkIfNeeded() surfaces its own error toast; we navigate either
      // way.
      const finish = () => redirect({ authIntention })
      return completeLinkIfNeeded().then(finish, finish)
    }
  }).catch((error) => {
    // Check if this is a 2FA requirement (422 with requires_2fa flag)
    const twoFactorData = handleTwoFactorError(error)
    if (twoFactorData) {
      // This is a 2FA requirement, already handled in onError, just return
      return
    }
    pendingIntention = undefined

    const data = error?.data ?? error?.response?._data

    if (data?.errors?.['g-recaptcha-response']) {
      captchaRequired.value = true
    }

    // The API's guest guard turning us away is not a failure the user can act
    // on — it says the session we were trying to create already exists. Finish
    // the job instead of reporting it.
    if (data?.error_code === 'already_authenticated') {
      form.errors.clear()
      return redirect({ authIntention })
    }

    // A rejected password is promoted out of the email field and into its own
    // block with a way forward. `error_code` comes from
    // App\Exceptions\InvalidCredentialsException, so a blocked account or an
    // unverified address — both also 422 keyed on `email` — keep their own
    // wording and are never told to reset a password that is not the problem.
    if (data?.error_code === 'invalid_credentials') {
      credentialsRejected.value = data.message || t('auth.login.invalid_credentials')
      form.errors.clear('email')
      form.errors.clear('password')
      return
    }

    if (error.response?._data?.message == "You must change your credentials when in self host mode") {
      return redirect({ authIntention })
    }
  }).finally(() => {
    // A reCAPTCHA token is good for one verification only.
    if (import.meta.client && captchaRequired.value) {
      form['g-recaptcha-response'] = null
      captcha.value?.reset()
    }
  })
}

const redirect = ({
  isNewUser = false,
  isInvited = false,
  authIntention = pendingIntention === undefined ? buildAuthIntention(route.fullPath) : pendingIntention,
} = {}) => {
  pendingIntention = undefined
  redirecting.value = true
  return navigateAfterAuth({
    isQuick: props.isQuick,
    isNewUser,
    isInvited,
    ...parseAuthIntention(authIntention),
  }).catch(() => {
    // navigateAfterAuth() reloads onto the destination rather than failing, so
    // getting here means even that was refused. Hand the form back so the user
    // is not left with a permanently disabled button.
    redirecting.value = false
  })
}

const showOAuthError = (error) => {
  pendingIntention = undefined
  if (error.response?.status === 422 && error.response?.data?.message) {
    useAlert().error(error.response.data.message)
  } else {
    useAlert().error(t('auth.login.oauth_failed'))
  }
}

const signInWithProvider = (provider, { redirect: fullPage = false } = {}) => {
  if (socialLoading.value) return
  pendingIntention = buildAuthIntention(route.fullPath)
  logEvent('auth_method_selected', {
    mode: 'login',
    method: provider,
    surface: props.isQuick ? 'quick' : 'page',
  })
  socialLoading.value = provider
  Promise.resolve(oAuth.guestConnect(provider, true, {}, { popup: !fullPage || props.isQuick }))
    .catch(showOAuthError)
    .finally(() => {
      socialLoading.value = null
    })
}

const logInAppEscape = ({ action, app } = {}) => {
  logEvent('auth_in_app_browser_escape', {
    mode: 'login',
    action,
    app: app || 'unknown',
    surface: props.isQuick ? 'quick' : 'page',
  })
}

const handleTwoFactorVerifiedAndRedirect = (tokenData) => {
  return handleTwoFactorVerified(tokenData).then((authContext) => {
    const finish = () => redirect({
      isNewUser: Boolean(authContext?.isNewUser),
      isInvited: Boolean(authContext?.isInvited),
      authIntention: authContext?.authIntention,
    })
    // Same reasoning as the password path: authentication is already complete,
    // so a failed SSO link must not leave the user parked on /login.
    return completeLinkIfNeeded().then(finish, finish)
  })
}

const handleTwoFactorCancel = () => {
  pendingIntention = undefined
  cancelTwoFactor()
}
</script>
