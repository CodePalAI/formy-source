<template>
  <ErrorBoundary
    sentry-tag="form-editor"
    :sentry-context="editorErrorContext"
    @on-error="onFormEditorError"
  >
    <template #error="{ error, clearError, eventId }">
      <div class="flex-grow w-full flex items-center justify-center flex-col gap-4">
        <h1 class="text-blue-800 text-2xl font-medium">
          אופס! משהו השתבש.
        </h1>
        <p class="text-neutral-500 max-w-lg text-center">
          נראה שמשהו השתבש בעורך הטפסים. אפשר לחזור צעד אחד אחורה או לדווח לנו על התקלה.
        </p>
        <div class="flex gap-2 mt-4">
          <UButton
            icon="i-material-symbols-undo"
            @click="clearEditorError(error, clearError)"
          >
            חזרה צעד אחד
          </UButton>
          <UButton
            variant="outline"
            icon="i-heroicons-chat-bubble-left-right-16-solid"
            @click="onErrorContact(error, eventId)"
          >
            דיווח על התקלה
          </UButton>
        </div>
      </div>
    </template>
  
    <slot />
  </ErrorBoundary>
</template>
  
<script setup>
import { getClient, lastEventId } from '@sentry/core'
import { showReportDialog } from '@sentry/vue'
import ErrorBoundary from '~/components/app/ErrorBoundary.vue'

const SUPPORT_EMAIL = 'support@formy.co.il'

const crisp = useCrisp()
const support = useSupport()
const appStore = useAppStore()
const workingFormStore = useWorkingFormStore()
const form = storeToRefs(workingFormStore).content
const authStore = useAuthStore()

// Attached to the Sentry event so an issue points at the exact form/workspace.
const editorErrorContext = computed(() => ({
  form_slug: form.value?.slug ?? null,
  form_id: form.value?.id ?? null,
  workspace_id: form.value?.workspace_id ?? null
}))

// Clear error and go back 1 step in history
const clearEditorError = (error, clearError) => {
  crisp.enableChatbot()
  workingFormStore.undo()
  clearError()
}

const onFormEditorError = (error) => {
  // The boundary already reported this to Sentry (see sentry-tag above).
  console.error('שגיאת עורך הטפסים טופלה', error)
  crisp.pauseChatBot()
  const eventData = {
    message: error?.message ?? String(error),
    // take first 200 characters
    stack: (error?.stack ?? '').substring(0, 200)
  }
  try {
    crisp.pushEvent('form-editor-error', eventData)
  } catch (e) {
    console.error('שליחת אירוע ל-Crisp נכשלה', e, eventData)
  }
}

const buildErrorReport = (error, eventId) => {
  let errorReport = 'היי, נתקלתי בתקלה טכנית בעורך הטפסים.'
  if (form.value?.slug) {
    errorReport += ` הטופס שאני עורך כרגע הוא: \`${form.value.slug}\`.`
  }
  if (eventId) {
    errorReport += ` מזהה התקלה: \`${eventId}\`.`
  }
  errorReport += ` להלן הפרטים הטכניים של התקלה: \`\`\`${String(error?.stack ?? error?.message ?? '').slice(0, 2000)}\`\`\``
  return errorReport
}

/**
 * Sentry's crash-report dialog, tied to the event the boundary just captured,
 * so whatever the user writes lands on the exact issue. Returns false when
 * Sentry can't serve it (no DSN configured, or nothing was captured) so the
 * caller falls back instead of the button silently doing nothing.
 */
const openSentryReportDialog = (eventId) => {
  if (!import.meta.client) return false
  const reportedEventId = eventId || lastEventId()
  if (!reportedEventId || !getClient()?.getDsn()) return false

  showReportDialog({
    eventId: reportedEventId,
    user: {
      name: authStore.user?.name,
      email: authStore.user?.email
    },
    title: 'דיווח על התקלה',
    subtitle: 'הצוות שלנו כבר קיבל התראה על התקלה.',
    subtitle2: 'אם תספרו לנו מה עשיתם רגע לפני שהמסך הזה הופיע, נוכל לתקן מהר יותר.',
    labelName: 'שם',
    labelEmail: 'אימייל',
    labelComments: 'מה קרה?',
    labelClose: 'סגירה',
    labelSubmit: 'שליחת הדיווח',
    errorGeneric: `שליחת הדיווח נכשלה. אפשר לנסות שוב או לכתוב לנו ל-${SUPPORT_EMAIL}`,
    errorFormEntry: 'חלק מהשדות לא מולאו כראוי. אנא בדקו ונסו שוב.',
    successMessage: 'הדיווח נשלח, תודה רבה! נטפל בזה בהקדם.'
  })
  return true
}

const onErrorContact = (error, eventId) => {
  const errorReport = buildErrorReport(error, eventId)

  // A configured Crisp workspace is still the richest channel, so prefer it
  // where one exists. Formy runs without Crisp, which is why this button used
  // to do nothing at all.
  if (appStore.crispEnabled) {
    crisp.pauseChatBot()
    try {
      crisp.openAndShowChat(errorReport)
      crisp.showMessage(`מצטערים שנתקלתם בתקלה ב-Formy.
        נחזור אליכם בהקדם. בינתיים מומלץ לחזור צעד אחד אחורה ולשמור את השינויים.`, 2000)
      return
    } catch (e) {
      console.error('שגיאת Crisp', e)
    }
  }

  if (openSentryReportDialog(eventId)) return

  support.open({ message: errorReport })
}
</script>
