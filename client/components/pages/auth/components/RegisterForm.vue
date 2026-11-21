<template>
  <TwoFactorVerificationModal
    v-if="pendingAuthToken"
    :show="showTwoFactorModal"
    :pending-auth-token="pendingAuthToken"
    @verified="handleTwoFactorVerifiedAndRedirect"
    @cancel="handleTwoFactorCancel"
  />

  <VForm
    size="md"
    method="POST"
    novalidate
    form-class="auth-form flex min-w-0 flex-col"
    :class="{ 'is-compact': isQuick }"
    :form="form"
    :submit-on-enter="true"
    :aria-busy="!isReady"
    @submit.prevent="onSubmit"
  >
    <!-- SSR controls must not accept input or native submissions before Vue owns the form. -->
    <fieldset :disabled="!isReady" class="m-0 flex min-w-0 w-full flex-col border-0 p-0">
      <SocialAuthButtons
        mode="register"
        :has-invite="hasInvite"
        :available="!isSetup"
        :compact="isQuick"
        :loading="socialLoading"
        :disabled="form.busy || redirecting"
        @select="signUpWithProvider"
        @escape="logInAppEscape"
      />

      <!--
        The email path. Email comes first and the rest opens on "continue", so
        the first screen on a phone holds every way in and nothing to type but
        one field. An invite, AppSumo, setup and a form the browser already
        filled skip straight to the full form.
      -->
      <div ref="emailPath" class="flex min-w-0 flex-col" @focusin="requestCaptcha">
        <TextInput
          name="email"
          :label="$t('auth.register.email')"
          required
          :disabled="disableEmail"
          native-type="email"
          autocomplete="username"
          inputmode="email"
          autocapitalize="none"
          :spellcheck="false"
          dir="ltr"
          :ui="inputUi"
          wrapper-class="my-0 gap-1.5"
          :placeholder="$t('auth.register.email_placeholder')"
          @blur="validateField('email')"
        >
          <template v-if="emailSuggestion" #help>
            <p class="auth-field-note">
              {{ $t('auth.register.typo_prefix') }}<button
                type="button"
                class="auth-typo-fix"
                @click="applyEmailSuggestion"
              ><bdi dir="ltr">{{ emailSuggestion }}</bdi></button>{{ $t('auth.register.typo_suffix') }}
            </p>
          </template>
        </TextInput>

        <div
          class="auth-details"
          :data-open="detailsOpen ? 'true' : 'false'"
          :data-settled="detailsSettled ? 'true' : null"
          @transitionend.self="onDetailsSettled"
        >
          <div class="auth-details-clip" :inert="detailsOpen ? undefined : true">
            <div class="auth-details-body">
              <TextInput
                name="name"
                :label="$t('auth.register.name')"
                :placeholder="$t('auth.register.name_placeholder')"
                autocomplete="name"
                :ui="inputUi"
                wrapper-class="my-0 gap-1.5"
                required
                @blur="validateField('name')"
              />

              <!-- Lazy: the field and its phone metadata (~40KB) load only when the flag shows it. -->
              <LazyAuthPhoneField
                v-if="showPhone"
                ref="phoneField"
                v-model="phone"
                :form="form"
                :required="phoneRequired"
                :notice="phoneNotice"
                :compact="isQuick"
                enterkeyhint="next"
              />

              <div class="flex min-w-0 flex-col">
                <AuthPasswordInput
                  :placeholder="$t('auth.register.password_placeholder')"
                  name="password"
                  :label="$t('auth.register.password')"
                  autocomplete="new-password"
                  :ui="inputUi"
                  wrapper-class="my-0 gap-1.5"
                  required
                  @blur="validateField('password')"
                />
                <PasswordStrengthIndicator
                  v-if="form.password"
                  :password="form.password"
                />
                <p v-else class="auth-field-note">
                  {{ $t('auth.register.password_hint') }}
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!--
        Captcha. Drawn once the visitor starts the email path, not on arrival:
        social sign-up never needs it, and most people who leave /register do
        so in the first seconds. The API demands a token on every credentials
        sign-up regardless (RegisterController), so this changes when the
        widget appears, never whether it is required.
      -->
      <div
        v-if="reCaptchaSiteKey && captchaRequested"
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

      <p
        v-if="generalError"
        class="auth-general-error"
        role="alert"
      >
        <UIcon name="i-heroicons-exclamation-circle" class="mt-0.5 size-[18px] shrink-0" aria-hidden="true" />
        <span>{{ generalError }}</span>
      </p>

      <UButton
        class="auth-submit"
        :class="{ 'is-success': succeeded }"
        block
        size="lg"
        :loading="(form.busy || redirecting) && !succeeded"
        :disabled="form.busy || redirecting || Boolean(socialLoading)"
        :icon="succeeded ? 'i-heroicons-check-circle' : undefined"
        type="submit"
        :label="submitLabel"
      />

      <!--
        One consent line for every way in: it sits under the action group, so
        it covers the provider buttons above and the email path it closes. The
        credentials submit carries `agree_terms: true` as that act; a closed
        self-hosted instance provisioning its own staff asks for nothing.

        Composed from discrete keys rather than <i18n-t>, which rendered a
        fragment on the server against a <p> on the client and cost the page a
        hydration mismatch.
      -->
      <p v-if="showTermsAgreement" class="auth-consent">
        {{ $t('auth.register.consent_prefix') }}
        <NuxtLink
          :to="{ name: 'terms-conditions' }"
          :prefetch="false"
          target="_blank"
          rel="noopener noreferrer"
        >{{ $t('auth.register.terms_link') }}<span class="sr-only"> {{ $t('auth.register.opens_new_tab') }}</span></NuxtLink>
        {{ $t('auth.register.consent_connector') }}
        <NuxtLink
          :to="{ name: 'privacy-policy' }"
          :prefetch="false"
          target="_blank"
          rel="noopener noreferrer"
        >{{ $t('auth.register.privacy_link') }}<span class="sr-only"> {{ $t('auth.register.opens_new_tab') }}</span></NuxtLink>
      </p>
    </fieldset>

    <p v-if="!isSetup && isQuick" class="mt-4 text-center text-sm text-ink-600">
      {{ $t('auth.register.have_account') }}
      <a
        href="#"
        class="ms-1 font-semibold text-brand-700 underline-offset-4 hover:text-brand-800 hover:underline"
        @click.prevent="$emit('openLogin')"
      >{{ $t('auth.register.login_link') }}</a>
    </p>

    <p class="sr-only" role="status" aria-live="polite">{{ announcement }}</p>
  </VForm>

  <!-- Google One Tap -->
  <ClientOnly>
    <GoogleOneTap
      v-if="!isSetup"
      context="signup"
      :is-quick="isQuick"
      :prompt-parent-id="isQuick ? null : 'auth-one-tap'"
    />
  </ClientOnly>
</template>

<script setup>
import '~/css/auth-form.css'
import GoogleOneTap from "~/components/vendor/GoogleOneTap.vue"
import AuthPasswordInput from "./AuthPasswordInput.vue"
import { WindowMessageTypes } from "~/composables/useWindowMessage"
import { usePostAuthNavigation } from "~/composables/usePostAuthNavigation"
import { readableServerMessage } from '~/lib/server-message.js'
import { buildAuthIntention, parseAuthIntention } from '~/lib/auth/template-intent'
import { signupRefForRequest } from '~/lib/auth/credited-ref'
import { suggestEmailCorrection } from '~/lib/auth/email-typo'
import { AUTH_INPUT_COMPACT_UI, AUTH_INPUT_UI } from '~/lib/auth/field-ui'
import { noticeTextKey, welcomeNotice } from '~/lib/auth/welcome-notice'

// Props
const props = defineProps({
  isQuick: {
    type: Boolean,
    required: false,
    default: false,
  },
  isSetup: {
    type: Boolean,
    required: false,
    default: false,
  },
})

// Emits
const emit = defineEmits(['openLogin', 'registered'])

// Composables
const { t } = useI18n()
const oAuth = useOAuth()
const { logEvent } = useAmplitude()
const runtimeConfig = useRuntimeConfig()
const { register: registerMutationFactory } = useAuth()
const route = useRoute()
const { navigateAfterAuth } = usePostAuthNavigation()
const authFlow = useAuthFlow()
const { showTwoFactorModal, pendingAuthToken, handleTwoFactorVerified, handleTwoFactorCancel: cancelTwoFactor } = authFlow

const registerMutation = registerMutationFactory()

// Reactive data
const form = useForm({
  name: "",
  email: "",
  password: "",
  password_confirmation: "",
  agree_terms: false,
  appsumo_license: null,
  acquisition: null,
  'g-recaptcha-response': null
})

const emailPath = ref(null)
const phoneField = ref(null)
const disableEmail = ref(false)
const captcha = ref(null)
const captchaRequested = ref(false)
const requestCaptcha = () => {
  captchaRequested.value = true
}
// The provider whose popup is currently in flight, or null. Named rather than
// boolean so only the button that was clicked spins.
const socialLoading = ref(null)

// Keeps the submit button busy through the post-register navigation. `form.busy`
// flips back to false the moment the register promise settles, but the
// redirect is still in flight; without this the button would "unspin" and the
// page would look frozen. Never reset: the component unmounts on navigation.
const redirecting = ref(false)
const succeeded = ref(false)
const isReady = ref(false)
const announcement = ref('')
const generalError = ref('')
let pendingIntention

// Computed
const selfHosted = useFeatureFlagRef('self_hosted', false)
const publicRegistration = useFeatureFlagRef('allow_public_registration', false)
const inputUi = computed(() => (props.isQuick ? AUTH_INPUT_COMPACT_UI : AUTH_INPUT_UI))
// An invite is its own permission to join, so it keeps the social buttons even
// where open registration is closed - matching RegistrationPolicy on the API.
const hasInvite = computed(() => Boolean(form.invite_token))
// Mirrors RegistrationPolicy::requiresTermsConsent().
const showTermsAgreement = computed(() => !selfHosted.value || publicRegistration.value)
// The API serves the site key that pairs with the secret RegisterController
// verifies against; the client's own public env is only a fallback. Reading
// just the env var is what broke sign-up in production: the API had the key
// pair and demanded a token, while the client env was empty so no widget was
// ever rendered and nobody could produce one.
const apiCaptchaSiteKeys = useFeatureFlagRef('services.captcha_site_keys', null)
const reCaptchaSiteKey = computed(() => {
  return apiCaptchaSiteKeys.value?.recaptcha || runtimeConfig.public.reCaptchaSiteKey || null
})

// Phone (contract with the phone + WhatsApp welcome work). "off" hides the
// field; "optional" and "required" show it. The notice under it is the one
// the server records consent against, so it is sent with the number.
const phoneMode = useFeatureFlagRef('auth.registration_phone', 'off')
const whatsappWelcome = useFeatureFlagRef('auth.whatsapp_welcome', false)
const smsFallback = useFeatureFlagRef('auth.welcome_sms_fallback', false)
const showPhone = computed(() => !props.isSetup && ['optional', 'required'].includes(phoneMode.value))
const phoneRequired = computed(() => phoneMode.value === 'required')
const whatsappNotice = computed(() => welcomeNotice(whatsappWelcome.value === true, smsFallback.value))
const phoneNotice = computed(() => t(noticeTextKey(whatsappNotice.value)))
const phone = ref('')

// The rest of the form opens on "continue". These arrivals skip that step:
// the invite pre-fills the address, AppSumo and setup come to finish an
// account, not to choose how to make one.
const detailsOpen = ref(Boolean(
  props.isSetup
  || (route.query?.invite_token && route.query?.email)
  || route.query?.appsumo_license,
))
const detailsSettled = ref(detailsOpen.value)

const emailSuggestion = computed(() => suggestEmailCorrection(form.email))

const submitLabel = computed(() => {
  if (succeeded.value) return t('auth.register.success')
  if (form.busy || redirecting.value) return t('auth.register.submitting')
  return detailsOpen.value ? t('auth.register.submit') : t('auth.register.continue_email')
})

// Autofill and invite pre-fill can fill the fields without focusing them.
watch(() => Boolean(form.name || form.email || form.password), (filled) => {
  if (filled) requestCaptcha()
})
// A browser that filled the whole form has answered the "continue" step.
watch(() => Boolean(form.name && form.password), (filled) => {
  if (filled && !detailsOpen.value) openDetails({ focus: false })
})

// Validation. The server stays authoritative; this only spares a round trip
// for what can be known here, and says it where the field is.
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/
const FIELD_ORDER = ['email', 'name', 'phone', 'password']
const validators = {
  email: (value) => {
    const email = String(value ?? '').trim()
    if (!email) return t('auth.register.errors.email_required')
    return EMAIL_PATTERN.test(email) ? null : t('auth.register.errors.email_invalid')
  },
  name: (value) => (String(value ?? '').trim() ? null : t('auth.register.errors.name_required')),
  password: (value) => {
    const password = String(value ?? '')
    if (!password) return t('auth.register.errors.password_required')
    return password.length >= 8 && /\p{L}/u.test(password) && /\d/.test(password)
      ? null
      : t('auth.register.errors.password_rules')
  },
}

/**
 * @param {'email'|'name'|'password'} field
 * @param {{ submit?: boolean }} [options] on blur an untouched empty field is
 *   left alone; only a submit attempt calls it out
 * @returns {boolean} whether the field is valid
 */
const validateField = (field, { submit = false } = {}) => {
  const value = form[field]
  if (!submit && !String(value ?? '').trim()) return true
  const message = validators[field]?.(value)
  if (message) {
    form.errors.set(field, message)
    return false
  }
  form.errors.clear(field)
  return true
}

const fieldElement = (field) => emailPath.value?.querySelector?.(`[name="${field}"]`) ?? null

const firstInvalidField = () => FIELD_ORDER.find(field => form.errors.has(field))

// Moves focus to the first field that needs fixing and says what is wrong,
// once, politely: the field's own error is also tied to it by aria-describedby.
const reportInvalid = () => {
  const field = firstInvalidField()
  const count = FIELD_ORDER.filter(name => form.errors.has(name)).length
  if (!field) return
  nextTick(() => fieldElement(field)?.focus())
  announcement.value = ''
  nextTick(() => {
    announcement.value = t('auth.register.errors.summary', { count, first: form.errors.get(field) }, count)
  })
}

const openDetails = ({ focus = true } = {}) => {
  detailsOpen.value = true
  if (focus) nextTick(() => fieldElement('name')?.focus({ preventScroll: true }))
}

const onDetailsSettled = () => {
  if (detailsOpen.value) detailsSettled.value = true
}
// Reduced motion skips the transition, so `transitionend` never comes.
watch(detailsOpen, (open) => {
  if (!open) return
  setTimeout(() => { detailsSettled.value = true }, 450)
})

const applyEmailSuggestion = () => {
  const suggestion = emailSuggestion.value
  if (!suggestion) return
  form.email = suggestion
  form.errors.clear('email')
  announcement.value = t('auth.register.typo_applied', { email: suggestion })
  nextTick(() => fieldElement('email')?.focus())
}

const onSubmit = () => {
  if (form.busy || redirecting.value) return
  requestCaptcha()
  generalError.value = ''

  if (!detailsOpen.value) {
    if (!validateField('email', { submit: true })) {
      reportInvalid()
      return
    }
    // Everything already filled (the browser did it) needs no second step.
    if (!(form.name && form.password)) {
      openDetails()
      return
    }
    openDetails({ focus: false })
  }

  const results = [
    validateField('email', { submit: true }),
    validateField('name', { submit: true }),
    showPhone.value ? phoneField.value?.validate({ required: phoneRequired.value }) !== false : true,
    validateField('password', { submit: true }),
  ]
  if (showPhone.value && results[2] === false && !form.errors.has('phone')) {
    form.errors.set('phone', t(phone.value ? 'auth.phone.errors.invalid' : 'auth.phone.errors.required'))
  }
  if (results.includes(false)) {
    reportInvalid()
    return
  }

  register()
}

// Lifecycle
onMounted(() => {
  if (!props.isQuick && !props.isSetup) {
    logEvent('auth_entry_viewed', { mode: 'register', surface: 'page' })
  }

  // Use the window message composable
  const windowMessage = useWindowMessage(WindowMessageTypes.LOGIN_COMPLETE)

  // Listen for login complete messages
  windowMessage.listen((payload) => {
    redirect({
      isNewUser: payload?.isNewUser ?? true,
      isInvited: payload?.isInvited ?? Boolean(form.invite_token),
      authIntention: Object.hasOwn(payload || {}, 'authIntention')
        ? buildAuthIntention(payload.authIntention) ?? undefined : undefined,
    })
  })

  // Set appsumo license
  if (
    route.query.appsumo_license !== undefined &&
    route.query.appsumo_license
  ) {
    form.appsumo_license = route.query.appsumo_license
  }

  if (route.query?.invite_token) {
    if (route.query?.email) {
      form.email = route.query?.email
      disableEmail.value = true
    }
    form.invite_token = route.query?.invite_token
  } else {
    // A partner handing a visitor over (CashCow's connect popup) already knows
    // who they are: prefill both, and leave both editable.
    if (typeof route.query?.email === 'string' && route.query.email.length <= 254) {
      form.email = route.query.email
    }
    if (typeof route.query?.name === 'string' && route.query.name.length <= 120) {
      form.name = route.query.name
    }
  }
  isReady.value = true
})

const FIELD_ERROR_KEYS = new Set(['name', 'email', 'password', 'phone'])

// Methods
const register = () => {
  requestCaptcha()
  form.password_confirmation = form.password
  // The single consent line under the action is the sign-in-wrap act, so the
  // credentials submit states it wherever the API requires it.
  form.agree_terms = showTermsAgreement.value
  form.acquisition = useAttribution().getPayload()
  const authIntention = props.isQuick || props.isSetup ? null : buildAuthIntention(route.fullPath)
  pendingIntention = authIntention
  logEvent('auth_method_selected', {
    mode: 'register',
    method: 'credentials',
    surface: props.isQuick ? 'quick' : props.isSetup ? 'setup' : 'page',
  })

  form.mutate(registerMutation, {
    data: {
      template_intention: authIntention,
      signup_ref: signupRefForRequest(route.query?.ref),
      source: 'credentials',
      ...(showPhone.value
        // The field's model is already E.164, or the raw input when it does
        // not parse; the server decides either way.
        ? { phone: phone.value || null, whatsapp_notice: whatsappNotice.value }
        : {}),
    }
  }).then(() => {
    succeeded.value = true
    if (props.isSetup) {
      pendingIntention = undefined
      // In setup mode, emit registered event instead of showing alert/redirecting
      emit('registered')
    } else {
      // Only a quick (modal) registration says hello here: it stays on the
      // page it was opened from, so nothing else will. A full-page one lands
      // on the creation screen, which greets a new account itself. Invited
      // members are greeted by redirect() with the workspace they joined, and
      // are pre-verified server-side (the invite proves inbox control), so
      // the quick toast skips the verification note for them.
      const isInvited = !!form.invite_token
      if (props.isQuick) {
        useAlert().success({
          title: t('auth.register.quick_welcome_title'),
          ...(isInvited
            ? {}
            : {
                description: t('auth.register.quick_welcome_verify'),
              }),
        })
      }
      redirecting.value = true
      announcement.value = t('auth.register.success')
      redirect({ authIntention })
    }
  }).catch((err) => {
    pendingIntention = undefined
    const errors = form.errors.all()
    const fieldErrors = Object.keys(errors).filter(key => FIELD_ERROR_KEYS.has(key))
    if (fieldErrors.length) {
      openDetails({ focus: false })
      reportInvalid()
    }
    // Anything the form has no field for (the captcha, the terms flag, a
    // server failure) is said once, inline, next to the button.
    const otherKeys = Object.keys(errors).filter(key => !FIELD_ERROR_KEYS.has(key) && key !== 'error')
    if (otherKeys.length || !fieldErrors.length) {
      const message = otherKeys.map(key => form.errors.get(key)).find(Boolean)
        ?? readableServerMessage(err)
        ?? t('auth.register.failed')
      generalError.value = message
      announcement.value = message
    }
    if (!Object.keys(errors).length) console.error(err)
  }).finally(() => {
    // Reset captcha after submission
    // Optional-chained: a successful registration redirects, which can unmount
    // this component before `finally` runs, leaving the ref null.
    if (import.meta.client && reCaptchaSiteKey.value) {
      captcha.value?.reset()
    }
  })
}

const redirect = ({
  isNewUser = true,
  isInvited = Boolean(form.invite_token),
  authIntention = pendingIntention === undefined ? buildAuthIntention(route.fullPath) : pendingIntention,
} = {}) => {
  pendingIntention = undefined

  if (isInvited && !props.isQuick) {
    useAlert().success(t('auth.register.invite_joined'))
  }

  return navigateAfterAuth({
    isQuick: props.isQuick,
    isInvited,
    isNewUser,
    ...parseAuthIntention(authIntention),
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

const signUpWithProvider = (provider, { redirect: fullPage = false } = {}) => {
  if (socialLoading.value) return
  pendingIntention = buildAuthIntention(route.fullPath)
  logEvent('auth_method_selected', {
    mode: 'register',
    method: provider,
    surface: props.isQuick ? 'quick' : 'page',
  })
  socialLoading.value = provider
  const additionalData = {
    ...(form.invite_token ? { invite_token: form.invite_token } : {})
  }
  Promise.resolve(oAuth.guestConnect(provider, true, additionalData, { popup: !fullPage || props.isQuick }))
    .catch(showOAuthError)
    .finally(() => {
      socialLoading.value = null
    })
}

const logInAppEscape = ({ action, app } = {}) => {
  logEvent('auth_in_app_browser_escape', {
    mode: 'register',
    action,
    app: app || 'unknown',
    surface: props.isQuick ? 'quick' : 'page',
  })
}

const handleTwoFactorVerifiedAndRedirect = (tokenData) => {
  handleTwoFactorVerified(tokenData).then((authContext) => {
    redirect({
      isNewUser: Boolean(authContext?.isNewUser),
      isInvited: authContext?.isInvited ?? Boolean(form.invite_token),
      authIntention: authContext?.authIntention,
    })
  })
}

const handleTwoFactorCancel = () => {
  pendingIntention = undefined
  cancelTwoFactor()
}
</script>

<style scoped>
/*
 * The rest of the form opens with a height transition on the grid row, from
 * an already-laid-out state, so nothing below it jumps. Once open it stops
 * clipping, so the fields' focus rings are never cut.
 */
.auth-details {
  display: grid;
  grid-template-rows: 0fr;
  opacity: 0;
  transition: grid-template-rows 360ms cubic-bezier(0.22, 1, 0.36, 1),
    opacity 240ms ease;
}

.auth-details[data-open="true"] {
  grid-template-rows: 1fr;
  opacity: 1;
}

.auth-details-clip {
  min-height: 0;
  overflow: hidden;
}

.auth-details[data-settled="true"] .auth-details-clip {
  overflow: visible;
}

.auth-details-body {
  display: flex;
  flex-direction: column;
  gap: 1rem;
  padding-top: 1rem;
}

@media (prefers-reduced-motion: reduce) {
  .auth-details {
    transition: none;
  }
}
</style>
