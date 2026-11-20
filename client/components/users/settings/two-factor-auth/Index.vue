<template>
  <section
    aria-labelledby="two-factor-title"
    data-testid="two-factor-section"
  >
    <div class="flex flex-wrap items-center gap-x-3 gap-y-2">
      <h3
        id="two-factor-title"
        class="text-lg font-medium text-ink-900"
      >
        אימות דו-שלבי
      </h3>
      <UBadge
        :color="twoFactorEnabled ? 'success' : 'neutral'"
        variant="subtle"
        :icon="twoFactorEnabled ? 'i-heroicons-check-circle-20-solid' : undefined"
        :label="twoFactorEnabled ? 'פעיל' : 'כבוי'"
        class="rounded-full"
        data-testid="two-factor-status"
      />
    </div>
    <p class="mt-1 max-w-prose text-sm leading-6 text-ink-500">
      <template v-if="twoFactorEnabled">
        בכל כניסה לחשבון תתבקשו גם לקוד מאפליקציית האימות. אם הטלפון לא זמין, אפשר להיכנס עם קוד שחזור.
      </template>
      <template v-else>
        בכל כניסה לחשבון תתבקשו גם לקוד מאפליקציית אימות בטלפון, כך שסיסמה לבדה לא תספיק כדי להיכנס.
      </template>
    </p>

    <div class="mt-5 border-t border-ink-100 pt-5">
      <div v-if="twoFactorEnabled">
        <p class="max-w-prose text-sm leading-6 text-ink-600">
          כל קוד שחזור עובד פעם אחת. אם השתמשתם בחלק מהם או שאינכם יודעים איפה שמרתם אותם, צרו קודים חדשים והישנים יפסיקו לעבוד.
        </p>
        <div class="mt-4 flex flex-col gap-2 sm:flex-row sm:flex-wrap">
          <UButton
            color="neutral"
            variant="outline"
            icon="i-heroicons-arrow-path"
            class="min-h-11 justify-center"
            data-testid="two-factor-regenerate"
            @click="openRegenerateModal"
          >
            יצירת קודי שחזור חדשים
          </UButton>
          <UButton
            color="error"
            variant="ghost"
            class="min-h-11 justify-center"
            data-testid="two-factor-disable"
            @click="openDisableModal"
          >
            כיבוי אימות דו-שלבי
          </UButton>
        </div>
      </div>

      <TwoFactorEnableFlow
        v-else-if="setup"
        :secret="setup.secret"
        :qr-code="setup.qrCode"
        :uri="setup.uri"
        :confirming="confirming2FA"
        :error="confirmError"
        @confirm="confirmTwoFactor"
        @cancel="cancelSetup"
        @edit="confirmError = null"
      />

      <div v-else>
        <UButton
          ref="enableButtonRef"
          color="primary"
          icon="i-heroicons-shield-check"
          :loading="enabling2FA"
          class="min-h-11 w-full justify-center sm:w-auto"
          data-testid="two-factor-enable"
          @click="enableTwoFactor"
        >
          הפעלת אימות דו-שלבי
        </UButton>
        <p
          v-if="enableError"
          role="alert"
          class="mt-3 flex max-w-md items-start gap-1.5 text-sm leading-6 text-red-700 admin-dark:text-red-300"
        >
          <UIcon
            name="i-heroicons-exclamation-circle"
            class="mt-1 size-4 shrink-0"
            aria-hidden="true"
          />
          <span>{{ enableError }}</span>
        </p>
      </div>
    </div>

    <RecoveryCodesModal
      :show="showRecoveryCodesModal"
      :codes="recoveryCodesList"
      :just-regenerated="justRegenerated"
      @close="closeRecoveryCodesModal"
      @copy="copyRecoveryCodes"
    />

    <RegenerateRecoveryCodesModal
      :show="showRegenerateModal"
      :loading="regeneratingCodes"
      :error="regenerateError"
      @close="closeRegenerateModal"
      @edit="regenerateError = null"
      @regenerate="handleRegenerateRecoveryCodes"
    />

    <DisableTwoFactorModal
      :show="showDisableModal"
      :loading="disabling2FA"
      :error="disableError"
      @close="closeDisableModal"
      @edit="disableError = null"
      @disable="disableTwoFactor"
    />
  </section>
</template>

<script setup>
import { useClipboard } from '@vueuse/core'
import { authApi } from '~/api/auth'
import TwoFactorEnableFlow from './TwoFactorEnableFlow.vue'
import RecoveryCodesModal from './RecoveryCodesModal.vue'
import DisableTwoFactorModal from './DisableTwoFactorModal.vue'
import RegenerateRecoveryCodesModal from './RegenerateRecoveryCodesModal.vue'
import { isConnectionFailure, readableServerMessage } from '~/lib/server-message.js'

const alert = useAlert()
const auth = useAuth()
const { data: user } = auth.user()

const twoFactorEnabled = computed(() => user.value?.two_factor_enabled ?? false)
const setup = ref(null)
const recoveryCodesList = ref([])
const showRecoveryCodesModal = ref(false)
const showDisableModal = ref(false)
const showRegenerateModal = ref(false)
const enableButtonRef = ref(null)

const enabling2FA = ref(false)
const confirming2FA = ref(false)
const disabling2FA = ref(false)
const regeneratingCodes = ref(false)
const justRegenerated = ref(false)
const announceEnabledOnClose = ref(false)

const enableError = ref(null)
const confirmError = ref(null)
const disableError = ref(null)
const regenerateError = ref(null)

const CONNECTION_MESSAGE = 'אין חיבור לשרת. בדקו את החיבור לאינטרנט ונסו שוב.'

const statusOf = (error) => error?.response?.status ?? error?.status ?? error?.statusCode

// The server answers 422 only when the code itself did not match.
const codeErrorMessage = (error, wrongCodeMessage, fallback) => {
  if (isConnectionFailure(error)) return CONNECTION_MESSAGE
  if (statusOf(error) === 422) return wrongCodeMessage
  return readableServerMessage(error) || fallback
}

const enableTwoFactor = async () => {
  if (enabling2FA.value) return
  enabling2FA.value = true
  enableError.value = null
  try {
    const response = await authApi.twoFactor.enable()
    confirmError.value = null
    setup.value = {
      secret: response.secret,
      qrCode: response.qr_code,
      uri: response.uri || null,
    }
  } catch (error) {
    enableError.value = isConnectionFailure(error)
      ? CONNECTION_MESSAGE
      : readableServerMessage(error) || 'לא הצלחנו להתחיל את ההגדרה. נסו שוב בעוד רגע.'
    if (statusOf(error) === 400) await auth.invalidateUser()
  } finally {
    enabling2FA.value = false
  }
}

const confirmTwoFactor = async (code) => {
  if (confirming2FA.value) return
  confirming2FA.value = true
  confirmError.value = null
  try {
    const response = await authApi.twoFactor.confirm({ code })

    recoveryCodesList.value = response.recovery_codes || []
    setup.value = null

    await auth.invalidateUser()

    justRegenerated.value = false
    announceEnabledOnClose.value = true
    showRecoveryCodesModal.value = true
  } catch (error) {
    confirmError.value = codeErrorMessage(
      error,
      'הקוד לא התאים. הזינו את הקוד שמופיע עכשיו ברשומת Formy שהוספתם זה עתה. אם הוא עומד להתחלף, חכו לקוד הבא.',
      'לא הצלחנו לאשר את הקוד. נסו שוב.'
    )
    if (statusOf(error) === 400) {
      await auth.invalidateUser()
      if (twoFactorEnabled.value) setup.value = null
    }
  } finally {
    confirming2FA.value = false
  }
}

const cancelSetup = () => {
  setup.value = null
  confirmError.value = null
  nextTick(() => enableButtonRef.value?.$el?.focus?.())
}

const disableTwoFactor = async (code) => {
  if (disabling2FA.value) return
  disabling2FA.value = true
  disableError.value = null
  try {
    await authApi.twoFactor.disable({ code })

    showDisableModal.value = false

    await auth.invalidateUser()

    alert.success('אימות דו-שלבי כובה.')
  } catch (error) {
    disableError.value = codeErrorMessage(
      error,
      'הקוד לא התאים. הזינו את הקוד שמופיע עכשיו באפליקציה, או קוד שחזור שעוד לא השתמשתם בו.',
      'לא הצלחנו לכבות את האימות הדו-שלבי. נסו שוב.'
    )
  } finally {
    disabling2FA.value = false
  }
}

const openDisableModal = () => {
  disableError.value = null
  showDisableModal.value = true
}

const openRegenerateModal = () => {
  regenerateError.value = null
  showRegenerateModal.value = true
}

const closeRecoveryCodesModal = () => {
  recoveryCodesList.value = []
  justRegenerated.value = false
  showRecoveryCodesModal.value = false
  // Announced only now: on a phone the toast would cover the copy and
  // download buttons of the codes dialog.
  if (announceEnabledOnClose.value) {
    announceEnabledOnClose.value = false
    alert.success('אימות דו-שלבי הופעל.')
  }
}

const closeRegenerateModal = () => {
  showRegenerateModal.value = false
  regenerateError.value = null
}

const closeDisableModal = () => {
  showDisableModal.value = false
  disableError.value = null
}

const handleRegenerateRecoveryCodes = async (data) => {
  if (regeneratingCodes.value) return
  regeneratingCodes.value = true
  regenerateError.value = null
  try {
    const response = await authApi.twoFactor.regenerateRecoveryCodes(data)
    recoveryCodesList.value = response.recovery_codes || []
    justRegenerated.value = true
    showRegenerateModal.value = false
    showRecoveryCodesModal.value = true
  } catch (error) {
    regenerateError.value = codeErrorMessage(
      error,
      'הקוד לא התאים. הזינו את הקוד שמופיע עכשיו באפליקציה, או קוד שחזור שעוד לא השתמשתם בו.',
      'לא הצלחנו ליצור קודים חדשים. נסו שוב.'
    )
  } finally {
    regeneratingCodes.value = false
  }
}

const { copy: copyToClipboard } = useClipboard({ legacy: true })

const copyRecoveryCodes = () => {
  const codes = recoveryCodesList.value.map(item =>
    typeof item === 'string' ? item : item.code
  )
  copyToClipboard(codes.join('\n'))
}
</script>
