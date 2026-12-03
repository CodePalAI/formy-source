<template>
  <div>
    <UModal
      v-model:open="isLoginModalOpen"
      :ui="authModalUi"
      :content="{ 'data-testid': 'quick-login-modal' }"
      :title="loginTitle"
      :description="loginDescription"
      :dismissible="!appStore.isUnauthorizedError"
      @pointer-down-outside="handlePointerDownOutside"
    >
      <template #title>
        <span class="flex size-9 shrink-0 items-center justify-center rounded-lg bg-brand-50 dark:bg-brand-950">
          <UIcon
            v-if="appStore.isUnauthorizedError"
            name="i-heroicons-lock-closed"
            class="size-5 text-brand-600 dark:text-brand-300"
            aria-hidden="true"
          />
          <img
            v-else
            src="/img/logo-96.png"
            alt=""
            width="20"
            height="20"
            class="size-5 object-contain"
          >
        </span>
        <span>{{ loginTitle }}</span>
      </template>

      <template #body>
        <LoginForm
          :is-quick="true"
          @open-register="openRegister"
        />
      </template>

      <template v-if="appStore.isUnauthorizedError" #footer>
        <!-- A changed browser view: back in the view the session began in, the token is tried once more, nothing lost -->
        <UButton
          v-if="browserChanged"
          class="min-h-11 gap-2 text-sm text-ink-700 hover:text-ink-900 dark:text-neutral-200 dark:hover:text-neutral-100"
          icon="i-heroicons-arrow-path"
          type="button"
          color="neutral"
          variant="link"
          :label="$t('auth.quick.try_again')"
          :loading="retrying"
          data-testid="quick-login-try-again"
          @click="tryAgain"
        />
        <UButton
          class="min-h-11 gap-2 text-sm text-ink-600 hover:text-ink-900 dark:text-neutral-300 dark:hover:text-neutral-100"
          icon="i-heroicons-arrow-right-on-rectangle"
          type="button"
          color="neutral"
          variant="link"
          :label="$t('auth.quick.logout')"
          :aria-describedby="logoutWarningId"
          @click="logout"
        />
        <p :id="logoutWarningId" class="text-center text-xs leading-5 text-ink-500 dark:text-neutral-400">
          {{ $t('auth.quick.logout_warning') }}
        </p>
      </template>
    </UModal>

    <UModal
      v-model:open="isRegisterModalOpen"
      :ui="authModalUi"
      :title="registerTitle"
      :description="registerDescription"
      :dismissible="!appStore.isUnauthorizedError"
      @pointer-down-outside="handlePointerDownOutside"
    >
      <template #title>
        <span class="flex size-9 shrink-0 items-center justify-center rounded-lg bg-brand-50 dark:bg-brand-950">
          <img
            src="/img/logo-96.png"
            alt=""
            width="20"
            height="20"
            class="size-5 object-contain"
          >
        </span>
        <span>{{ registerTitle }}</span>
      </template>

      <template #body>
        <!-- The form a guest built, named, so signing up reads as saving it. -->
        <p
          v-if="guestForm"
          class="mb-4 flex items-center gap-2.5 rounded-xl border border-brand-200/70 bg-brand-50/60 px-3.5 py-2.5 text-sm text-ink-800"
          data-testid="quick-register-guest-form"
        >
          <UIcon name="i-heroicons-document-check" class="size-5 shrink-0 text-brand-600" aria-hidden="true" />
          <span class="min-w-0 flex-1 truncate font-semibold">{{ guestForm.title }}</span>
          <span class="shrink-0 text-ink-600">{{ $t('auth.quick.guest_form_fields', { count: guestForm.fields }, guestForm.fields) }}</span>
        </p>
        <RegisterForm
          :is-quick="true"
          @open-login="openLogin"
        />
      </template>
    </UModal>

    <!--
      A social sign-up that still owes its mobile number finishes here, in the
      modal, before anything navigates. It cannot be dismissed: the way out is
      saving the number or signing out, and either keeps the visitor on this
      page.
    -->
    <UModal
      v-model:open="phoneStepOpen"
      :ui="authModalUi"
      :title="phoneStepTitle"
      :description="phoneStepSubtitle"
      :dismissible="false"
      :close="false"
    >
      <template #title>
        <span class="flex size-9 shrink-0 items-center justify-center rounded-lg bg-brand-50 dark:bg-brand-950">
          <img
            src="/img/logo-96.png"
            alt=""
            width="20"
            height="20"
            class="size-5 object-contain"
          >
        </span>
        <span>{{ phoneStepTitle }}</span>
      </template>

      <template #body>
        <AuthPhoneStep
          surface="quick"
          :user="phoneStepUser"
          @saved="onPhoneSaved"
          @sign-out="onPhoneSignOut"
        />
      </template>
    </UModal>
  </div>
</template>

<script setup>
import { useQueryClient } from "@tanstack/vue-query"
import LoginForm from "./LoginForm.vue"
import RegisterForm from "./RegisterForm.vue"
import { authApi } from "~/api/auth"
import { WindowMessageTypes } from "~/composables/useWindowMessage"
import { needsPhoneGate } from "~/lib/auth/phone-step"

// Loaded only when a sign-up owes its number: it brings the phone metadata.
const AuthPhoneStep = defineAsyncComponent(() => import("./AuthPhoneStep.vue"))

const AUTH_COOKIE_NAME = "opnform_token"
const LEGACY_AUTH_COOKIE_NAME = "token"
const ADMIN_AUTH_COOKIE_NAME = "opnform_admin_token"
const LEGACY_ADMIN_AUTH_COOKIE_NAME = "admin_token"

const appStore = useAppStore()
const sessionStore = useAuthStore()
const { handleManualLogout } = useAuthFlow()
const { isAuthenticated } = useIsAuthenticated()
const unauthorizedReason = useUnauthorizedReason()
const { t, locale } = useI18n()
const queryClient = useQueryClient()

const route = useRoute()
// Signing up from the guest editor is how a guest publishes, so the modal
// speaks about the form they built: it is kept, exactly as it is. The store is
// read only there; everywhere else this modal never touches it.
const guestForm = computed(() => {
  if (route?.name !== 'forms-create-guest') return null
  const content = useWorkingFormStore().content
  if (!content) return null
  const fields = (content.properties ?? []).filter(field => field && !String(field.type ?? '').startsWith('nf-')).length
  return {
    title: String(content.title ?? '').trim() || t('auth.quick.guest_untitled_form'),
    fields,
  }
})
const registerTitle = computed(() => t(guestForm.value ? 'auth.quick.guest_register_title' : 'auth.quick.register_title'))
const registerDescription = computed(() => t(guestForm.value ? 'auth.quick.guest_register_subtitle' : 'auth.register.subtitle'))

const phoneStepOpen = ref(false)
const phoneStepUser = ref(null)
const phoneStepWelcome = computed(() => Boolean(phoneStepUser.value?.whatsapp_welcome_preview))
const phoneStepTitle = computed(() => t(phoneStepWelcome.value
  ? 'auth.phone_step.title_welcome'
  : 'auth.phone_step.title_contact'))
// The topic is written in Hebrew on the server, so only Hebrew copy quotes it.
const phoneStepSubtitle = computed(() => {
  if (!phoneStepWelcome.value) return t('auth.phone_step.subtitle_contact')
  return (locale?.value ?? 'he') === 'he'
    ? t('auth.phone_step.subtitle_welcome', { topic: phoneStepUser.value.whatsapp_welcome_preview.topic })
    : t('auth.phone_step.subtitle_welcome_generic')
})
// Set while a popup sign-in is being finished here, so the watcher below
// does not close the modal and greet the visitor before the phone check.
let completingSocial = false

const logoutWarningId = useId()
// Refused in this tab only because its browser view changed: the session is kept (lib/auth/browser-changed.js)
const browserChanged = computed(() => appStore.isUnauthorizedError && unauthorizedReason.value === 'browser_changed')
const loginTitle = computed(() => t(browserChanged.value
  ? 'auth.quick.browser_changed_title'
  : (appStore.isUnauthorizedError ? 'auth.quick.expired_title' : 'auth.quick.login_title')))
const loginDescription = computed(() => t(browserChanged.value
  ? 'auth.quick.browser_changed_body'
  : (appStore.isUnauthorizedError ? 'auth.quick.expired_body' : 'auth.login.subtitle')))
const refusedToken = useRefusedToken()
const retrying = ref(false)
// Back in the view the session began in? The token, which this tab no longer sends, is tried once more:
// working here again, the notice closes and the page's requests carry it again, nothing on it lost.
const tryAgain = () => {
  const token = sessionStore.token
  if (retrying.value || !token) return
  retrying.value = true
  authApi.user.get({ headers: { Authorization: `Bearer ${token}` } })
    .then(() => {
      if (sessionStore.token !== token) return
      refusedToken.lift()
      appStore.isUnauthorizedError = false
      appStore.quickLoginModal = false
      queryClient.invalidateQueries()
    })
    .catch(() => { /* still refused in this view: the notice stays */ })
    .finally(() => { retrying.value = false })
}
const authModalUi = {
  content: 'max-w-[29rem] divide-y-0 rounded-2xl ring-0',
  header: 'shrink-0 px-6 pt-6 pb-4 sm:px-7 sm:pt-7 sm:pb-4',
  wrapper: 'min-w-0 w-full',
  title: 'flex items-center gap-2.5 pe-8 text-[22px] font-semibold leading-8 tracking-tight text-ink-900 dark:text-neutral-100',
  description: 'mt-2 text-sm leading-6 text-ink-600 dark:text-neutral-300',
  close: 'top-4 end-4 size-9 justify-center rounded-lg text-ink-500 dark:text-neutral-400',
  body: 'min-h-0 overscroll-contain px-6 pt-0 pb-6 sm:px-7 sm:pt-0 sm:pb-6',
  footer: 'shrink-0 flex-col gap-0 border-t border-ink-100 bg-ink-50/70 px-6 pt-1 pb-4 sm:px-7 dark:border-neutral-700 dark:bg-neutral-950/40',
}

// Define emits for component interactions
const emit = defineEmits(['close', 'reopen'])

// Modal state
const isLoginModalOpen = computed({
  get() {
    return appStore.quickLoginModal
  },
  set(value) {
    appStore.quickLoginModal = value
  }
})

const isRegisterModalOpen = computed({
  get() {
    return appStore.quickRegisterModal
  },
  set(value) {
    appStore.quickRegisterModal = value
  }
})

// Close the quick-auth modal the moment authentication actually succeeds.
//
// The email/password login path only broadcasts an AFTER_LOGIN window message
// (see LoginForm.redirect) which nothing in this component listened for, so a
// successful re-login left the session-expired modal stuck open until a manual
// page refresh — even though the auth token had already been set. Watching the
// authenticated state closes the modal reliably for every entry point
// (password, social, OIDC, 2FA), since they all finish by setting the token.
// Signed in again: after a session that ended (signed out, then in), or with a new token over a kept one
// (a changed browser view, where the session never ended and so "signed in" never changes).
watch(() => [isAuthenticated.value, sessionStore.token ?? null], ([authed, token], [wasAuthed, previousToken]) => {
  if (!authed || completingSocial) return
  if (wasAuthed && token === previousToken) return

  const wasRegister = appStore.quickRegisterModal
  const wasOpen = appStore.quickLoginModal || wasRegister || appStore.isUnauthorizedError
  // Ignore token changes that happen while no quick-auth modal is open (e.g.
  // normal cookie hydration on navigation). The social path already resets
  // these flags synchronously in afterQuickLogin(), so this watcher is a
  // no-op there and never double-fires the success toast.
  if (!wasOpen) return

  appStore.isUnauthorizedError = false
  appStore.quickLoginModal = false
  appStore.quickRegisterModal = false

  // RegisterForm surfaces its own welcome alert; only show the login-success
  // toast for the login / session-expired path to avoid a duplicate.
  if (!wasRegister) {
    useAlert().success(t('auth.quick.success'))
  }
})

const windowMessage = useWindowMessage(WindowMessageTypes.LOGIN_COMPLETE)

// Set up a listener for after-login messages
const afterLoginMessage = useWindowMessage(WindowMessageTypes.AFTER_LOGIN)

onMounted(() => {
  // Listen for login-complete messages from popup window
  windowMessage.listen(() => {
    // Handle social login completion
    handleSocialLogin()
  })
})

// Reset the unauthorized error flag when component is unmounted
onUnmounted(() => {
  appStore.isUnauthorizedError = false
})

// Handle social login completion
const handleSocialLogin = () => {
  // This function is only called for social logins, so we refresh tokens
  const authStore = useAuthStore()
  const tokenValue = useCookie(AUTH_COOKIE_NAME).value ?? useCookie(LEGACY_AUTH_COOKIE_NAME).value
  const adminTokenValue = useCookie(ADMIN_AUTH_COOKIE_NAME).value ?? useCookie(LEGACY_ADMIN_AUTH_COOKIE_NAME).value
  
  completingSocial = true

  // Re-initialize the store with the latest tokens from cookies
  authStore.initStore(tokenValue, adminTokenValue)

  // A sign-up made while a mobile number is required gives it here, before
  // AFTER_LOGIN lets the page save a guest's work and move on.
  queryClient.fetchQuery({ queryKey: ['user'], queryFn: () => authApi.user.get(), staleTime: 0 })
    .then((user) => {
      if (needsPhoneGate(user)) {
        openPhoneStep(user)
        return
      }
      afterQuickLogin()
    })
    .catch(() => afterQuickLogin())
    .finally(() => {
      completingSocial = false
    })
}

const openPhoneStep = (user) => {
  phoneStepUser.value = user
  appStore.isUnauthorizedError = false
  appStore.quickLoginModal = false
  appStore.quickRegisterModal = false
  phoneStepOpen.value = true
}

const onPhoneSaved = () => {
  phoneStepOpen.value = false
  afterQuickLogin()
}

// Signing out here keeps the visitor on the page as a guest: a quick flow
// never navigates.
const onPhoneSignOut = () => {
  phoneStepOpen.value = false
  phoneStepUser.value = null
  useAuthStore().logout()
  queryClient.removeQueries({ queryKey: ['user'] })
  queryClient.removeQueries({ queryKey: ['workspaces'] })
  useCookie('intended_url').value = null
}

const openLogin = () => {
  appStore.quickLoginModal = true
  appStore.quickRegisterModal = false
  emit('close')
}

const openRegister = () => {
  appStore.quickLoginModal = false
  appStore.quickRegisterModal = true
  emit('reopen')
}

const afterQuickLogin = () => {
  appStore.isUnauthorizedError = false
  appStore.quickLoginModal = false
  appStore.quickRegisterModal = false
  
  // Show success alert
  useAlert().success(t('auth.quick.success'))
  
  // Use the window message for after-login instead of emitting the event
  afterLoginMessage.send(window, { useMessageChannel: false })
}

const logout = async () => {
  const keptSession = browserChanged.value
  appStore.isUnauthorizedError = false
  appStore.quickLoginModal = false
  appStore.quickRegisterModal = false
  if (keptSession) {
    // A changed browser view kept the session, so /login would send a still signed-in visitor back:
    // it is ended here. Not through the API, which refuses this view and would only bring this back.
    queryClient.clear()
    await handleManualLogout()
    return
  }
  useRouter().push('/login')
}

// Handle pointer down outside modal to allow Google One Tap interaction
const handlePointerDownOutside = (event) => {
  const target = event.target
  // Allow interaction with Google One Tap picker
  if (target?.closest('#credential_picker_container') || 
      target?.closest('iframe[src*="accounts.google.com"]') ||
      target?.id === 'credential_picker_iframe') {
    event.preventDefault()
  }
}
</script>
