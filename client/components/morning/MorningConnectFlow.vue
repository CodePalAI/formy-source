<template>
  <section
    :aria-labelledby="titleId"
    class="text-ink-800"
  >
    <h4
      :id="titleId"
      class="sr-only"
    >
      חיבור למורנינג
    </h4>

    <!-- Every transition is read out once, politely. Focus moves only when the
         owner caused the change, never because an approval landed. -->
    <p
      class="sr-only"
      role="status"
      aria-live="polite"
    >
      {{ announcement }}
    </p>

    <div
      v-if="phase === 'loading'"
      class="grid gap-3"
      aria-hidden="true"
    >
      <USkeleton class="h-5 w-48" />
      <USkeleton class="h-11 w-full max-w-md" />
      <USkeleton class="h-11 w-44" />
    </div>

    <MorningRequestHelp
      v-else-if="mode === 'help'"
      :workspace-id="workspaceId"
      :form-id="formId"
    />

    <MorningRequestHelp
      v-else-if="mode === 'unavailable'"
      variant="unavailable"
      :workspace-id="workspaceId"
      :form-id="formId"
    />

    <p
      v-else-if="mode === 'admin_required'"
      class="flex items-start gap-2 text-[0.9375rem] leading-relaxed text-ink-700"
    >
      <UIcon
        name="i-heroicons-user-circle"
        class="mt-0.5 size-5 shrink-0 text-ink-500"
        aria-hidden="true"
      />
      רק מנהל של סביבת העבודה יכול לחבר את מורנינג. בקשו ממנו לחבר את החשבון בהגדרות סביבת העבודה ← מורנינג.
    </p>

    <p
      v-else-if="mode === 'error'"
      class="flex items-start gap-2 text-[0.9375rem] leading-relaxed text-ink-700"
      role="alert"
    >
      <UIcon
        name="i-heroicons-exclamation-triangle"
        class="mt-0.5 size-5 shrink-0 text-amber-700"
        aria-hidden="true"
      />
      לא הצלחנו לטעון את החיבור למורנינג. רעננו את העמוד ונסו שוב.
    </p>

    <ol
      v-else-if="mode === 'approval'"
      class="grid"
    >
      <!-- 1. The Morning email ------------------------------------------- -->
      <li
        class="relative ps-10"
        :class="compact ? 'pb-4' : 'pb-6'"
        :data-state="stepState('email')"
      >
        <span
          class="absolute start-[0.8125rem] top-8 bottom-1 w-px"
          :class="stepState('email') === 'done' ? 'bg-green-300' : 'bg-ink-200'"
          aria-hidden="true"
        />
        <span
          :class="markerClass('email')"
          aria-hidden="true"
        >
          <UIcon
            v-if="stepState('email') === 'done'"
            name="i-heroicons-check-20-solid"
            class="size-4"
          />
          <template v-else>1</template>
        </span>
        <h5
          ref="emailHeading"
          :class="titleClass('email')"
          tabindex="-1"
        >
          {{ CONNECT_STEPS[0].title }}<span class="sr-only">{{ stepStateLabel('email') }}</span>
        </h5>

        <p
          v-if="stepState('email') === 'done'"
          class="mt-0.5 text-[0.8125rem] text-ink-600"
        >
          <bdi dir="ltr">{{ attempt?.email }}</bdi>
        </p>

        <div
          v-else-if="phase === 'verify_email'"
          class="mt-2 grid gap-3"
        >
          <p class="max-w-prose text-[0.9375rem] leading-relaxed text-ink-700">
            כדי לוודא שזה המייל שלכם, שלחנו קוד בן 6 ספרות אל <bdi dir="ltr">{{ codeStep.email }}</bdi>. רק אחרי שתזינו אותו נבקש ממורנינג לשלוח את מייל האישור.
          </p>

          <p
            v-if="notice === 'code_resent'"
            class="text-[0.8125rem] font-medium text-ink-700"
          >
            שלחנו קוד חדש. השתמשו בקוד מהמייל האחרון.
          </p>

          <MorningOutcomeNote
            v-if="failure"
            :title="failureCopy.title"
            :body="failureBody"
            :actions="failureActions"
            :workspace-id="workspaceId"
            :form-id="formId"
            :reason="failure.outcome"
          />

          <form
            class="grid max-w-md gap-3"
            novalidate
            @submit.prevent="send"
          >
            <TextInput
              ref="codeInput"
              v-model="code"
              name="morning_connect_code"
              label="הקוד מהמייל"
              native-type="text"
              dir="ltr"
              inputmode="numeric"
              autocomplete="one-time-code"
              autocapitalize="off"
              :spellcheck="false"
              :disabled="sending"
              wrapper-class="mb-0"
              :ui="{ slots: { input: 'max-sm:min-h-11 tracking-[0.3em] tabular-nums' } }"
              required
              @input-filled="send"
            />
            <div class="flex flex-wrap items-center gap-2">
              <UButton
                type="submit"
                size="lg"
                :loading="sending"
                class="max-sm:min-h-11 max-sm:w-full max-sm:justify-center"
              >
                אישור והמשך
              </UButton>
            </div>
          </form>

          <div class="grid max-w-xl gap-1 text-[0.8125rem] leading-relaxed text-ink-600">
            <p>הקוד תקף 10 דקות. לא הגיע? חפשו גם בתיקיות קידומי מכירות וספאם.</p>
            <div class="flex flex-wrap items-center gap-x-1">
              <UButton
                color="neutral"
                variant="link"
                size="sm"
                class="min-h-11 px-1.5 sm:min-h-8"
                :disabled="sending"
                @click="sendNewCode"
              >
                שליחת קוד חדש
              </UButton>
              <span
                class="text-ink-300"
                aria-hidden="true"
              >·</span>
              <UButton
                color="neutral"
                variant="link"
                size="sm"
                class="min-h-11 px-1.5 sm:min-h-8"
                @click="backToEmail"
              >
                שינוי מייל
              </UButton>
            </div>
          </div>
        </div>

        <div
          v-else
          class="mt-2 grid gap-3"
        >
          <p
            v-if="reconnectConnection"
            class="max-w-prose text-[0.9375rem] leading-relaxed text-ink-700"
          >
            מחברים מחדש את "<bdi>{{ reconnectConnection.name }}</bdi>". אחרי האישור נציע להעביר לחיבור החדש את הטפסים שהשתמשו בו.
          </p>
          <template v-else>
            <p class="max-w-prose text-[0.9375rem] leading-relaxed text-ink-700">
              מורנינג תשלח לכתובת הזו מייל עם בקשה לאשר את החיבור ל-Formy. מאשרים בלחיצה, אנחנו בודקים את החיבור, והחשבון מחובר.
            </p>
            <p class="max-w-prose text-[0.8125rem] leading-relaxed text-ink-600">
              צריך חשבון פעיל במורנינג, במסלול בתשלום: <bdi>Basic</bdi> ומעלה.
              <a
                :href="MORNING_PRICING_URL"
                target="_blank"
                rel="noopener noreferrer"
                class="inline-flex min-h-11 items-center font-medium text-brand-700 underline underline-offset-4 hover:text-brand-800 sm:min-h-0"
              >אין לכם עדיין מורנינג? להרשמה באתר של מורנינג<span class="sr-only"> (נפתח בלשונית חדשה)</span></a>
            </p>
          </template>

          <p
            v-if="notice === 'cancelled_elsewhere'"
            class="max-w-prose text-[0.8125rem] leading-relaxed text-ink-600"
          >
            בקשת האישור בוטלה. אפשר לשלוח בקשה חדשה.
          </p>

          <MorningOutcomeNote
            v-if="failure"
            :title="failureCopy.title"
            :body="failureBody"
            :actions="failureActions"
            :workspace-id="workspaceId"
            :form-id="formId"
            :reason="failure.outcome"
          />

          <form
            class="grid max-w-md gap-3"
            novalidate
            @submit.prevent="send"
          >
            <TextInput
              ref="emailInput"
              v-model="email"
              name="morning_connect_email"
              label="המייל שאיתו אתם נכנסים למורנינג"
              native-type="email"
              dir="ltr"
              autocomplete="email"
              inputmode="email"
              autocapitalize="off"
              :spellcheck="false"
              :disabled="phase === 'sending'"
              wrapper-class="mb-0"
              :ui="{ slots: { input: 'max-sm:min-h-11' } }"
              required
              @input-filled="send"
            />

            <fieldset
              v-if="isStaff && (environments.length > 1 || environment === 'sandbox')"
              class="grid gap-1 rounded-lg border border-dashed border-ink-300 px-3 pb-2 text-[0.8125rem] text-ink-700"
            >
              <legend class="px-1 text-ink-500">
                לצוות Formy בלבד
              </legend>
              <p
                v-if="environments.length === 1"
                class="flex min-h-9 items-center"
              >
                {{ environment === 'sandbox' ? 'מתחבר לסביבת הבדיקות של מורנינג (sandbox)' : 'מתחבר לחשבון מורנינג אמיתי' }}
              </p>
              <label
                v-for="option in (environments.length > 1 ? environments : [])"
                :key="option"
                class="flex min-h-9 items-center gap-2"
              >
                <input
                  v-model="environment"
                  type="radio"
                  name="morning_connect_environment"
                  :value="option"
                >
                {{ option === 'sandbox' ? 'סביבת הבדיקות של מורנינג (sandbox)' : 'חשבון מורנינג אמיתי' }}
              </label>
            </fieldset>

            <div class="flex flex-wrap items-center gap-2">
              <UButton
                type="submit"
                size="lg"
                :loading="phase === 'sending'"
                class="max-sm:min-h-11 max-sm:w-full max-sm:justify-center"
              >
                {{ phase === 'sending' ? 'שולחים…' : 'שליחת בקשת אישור' }}
              </UButton>
              <UButton
                v-if="editing"
                color="neutral"
                variant="ghost"
                size="lg"
                class="max-sm:min-h-11 max-sm:w-full max-sm:justify-center"
                @click="stopEditing"
              >
                חזרה לבקשה ששלחנו
              </UButton>
            </div>
          </form>
        </div>
      </li>

      <!-- 2. Approve in the inbox ----------------------------------------- -->
      <li
        class="relative ps-10"
        :class="compact ? 'pb-4' : 'pb-6'"
        :data-state="stepState('approve')"
      >
        <span
          class="absolute start-[0.8125rem] top-8 bottom-1 w-px"
          :class="stepState('approve') === 'done' ? 'bg-green-300' : 'bg-ink-200'"
          aria-hidden="true"
        />
        <span
          :class="markerClass('approve')"
          aria-hidden="true"
        >
          <UIcon
            v-if="stepState('approve') === 'done'"
            name="i-heroicons-check-20-solid"
            class="size-4"
          />
          <template v-else>2</template>
        </span>
        <h5
          ref="approveHeading"
          :class="titleClass('approve')"
          tabindex="-1"
        >
          {{ CONNECT_STEPS[1].title }}<span class="sr-only">{{ stepStateLabel('approve') }}</span>
        </h5>

        <div
          v-if="phase === 'pending'"
          class="mt-2 grid gap-3"
        >
          <div class="grid max-w-xl gap-1.5 rounded-xl border border-brand-100 bg-brand-50 px-3 py-3 sm:p-4">
            <p class="text-[0.8125rem] text-ink-600">
              {{ pendingLead }}
            </p>
            <p class="text-base font-semibold leading-snug text-ink-900 [overflow-wrap:anywhere] sm:text-xl">
              <bdi dir="ltr">{{ attempt.email }}</bdi>
            </p>
            <p class="mt-1 max-w-prose text-[0.9375rem] leading-relaxed text-ink-700">
              פתחו את המייל ממורנינג ולחצו על הכפתור שמאשר את החיבור ל-Formy.
            </p>
            <p class="max-w-prose text-[0.8125rem] leading-relaxed text-ink-600">
              המייל מגיע מ-morning ‏(<bdi dir="ltr">notify@morning.co</bdi>) בנושא ״בקשה לחיבור בין morning ל-Formy״, והכפתור בו הוא ״לאישור החיבור״.
            </p>
            <div
              v-if="attempt.callback_overdue"
              class="grid max-w-prose gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[0.8125rem] leading-relaxed text-amber-950"
              role="status"
            >
              <p>
                אישרתם במייל ממורנינג והחיבור עדיין לא הופיע כאן? כתבו לנו, ונבדוק את זה מול מורנינג.
              </p>
              <MorningRequestHelp
                bare
                :workspace-id="workspaceId"
                :form-id="formId"
                reason="callback_overdue"
              />
            </div>
            <p
              v-else-if="showSlowApprovalCopy"
              class="max-w-prose text-[0.8125rem] leading-relaxed text-ink-700"
            >
              אישרתם במייל? בדרך כלל זה מתעדכן תוך שניות, אבל לפעמים לוקח עד חצי שעה. המסך מתעדכן לבד — אין צורך לשלוח שוב.
            </p>
            <p
              v-if="attempt.delivery_uncertain"
              class="max-w-prose text-[0.8125rem] leading-relaxed text-ink-700"
            >
              מורנינג לא ענתה לנו בזמן, ולכן ייתכן שהמייל לא נשלח. אם לא יגיע בתוך כמה דקות, לחצו "שליחה מחדש".
            </p>
            <p
              v-if="expiryLabel"
              class="max-w-prose text-[0.8125rem] leading-relaxed text-ink-600"
            >
              הקישור במייל בתוקף עד {{ expiryLabel }}.
            </p>
            <p
              v-if="notice === 'resent'"
              class="text-[0.8125rem] font-medium text-ink-700"
            >
              שלחנו שוב. פתחו את המייל האחרון שהגיע ממורנינג.
            </p>
            <!-- The server returns the request it already sent when asked
                 again within ten minutes (morning.partner.reask_after_minutes):
                 every request spends one of the day's partner requests at
                 Morning, shared by all customers. -->
            <p
              v-else-if="notice === 'not_resent'"
              class="text-[0.8125rem] font-medium text-ink-700"
            >
              לא שלחנו מייל נוסף, כי הבקשה נשלחה לפני פחות מעשר דקות. אפשר לבקש מייל חדש אחרי עשר דקות.
            </p>
            <div class="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2">
              <UButton
                color="neutral"
                variant="outline"
                class="max-sm:min-h-11"
                :loading="checking"
                @click="checkNowFromButton"
              >
                אישרתי, לבדוק עכשיו
              </UButton>
              <span class="inline-flex items-center gap-2 text-[0.8125rem] text-ink-600">
                <span
                  class="relative flex size-2"
                  aria-hidden="true"
                >
                  <span class="absolute inline-flex size-full animate-ping rounded-full bg-brand-400 opacity-60 motion-reduce:hidden" />
                  <span class="relative inline-flex size-2 rounded-full bg-brand-500" />
                </span>
                המסך מתעדכן לבד
              </span>
            </div>
          </div>

          <MorningOutcomeNote
            v-if="failure"
            :title="failureCopy.title"
            :body="failure.message || failureCopy.body"
            :actions="failureActions"
            :workspace-id="workspaceId"
            :form-id="formId"
            :reason="failure.outcome"
          />

          <div class="grid max-w-xl gap-1 text-[0.8125rem] leading-relaxed text-ink-600">
            <p>לא מוצאים את המייל? חפשו גם בתיקיות קידומי מכירות וספאם.</p>
            <div class="flex flex-wrap items-center gap-x-1">
              <UButton
                color="neutral"
                variant="link"
                size="sm"
                class="min-h-11 px-1.5 sm:min-h-8"
                :loading="resending"
                @click="resend"
              >
                שליחה מחדש
              </UButton>
              <span
                class="text-ink-300"
                aria-hidden="true"
              >·</span>
              <UButton
                color="neutral"
                variant="link"
                size="sm"
                class="min-h-11 px-1.5 sm:min-h-8"
                @click="changeEmail"
              >
                שינוי מייל
              </UButton>
              <span
                class="text-ink-300"
                aria-hidden="true"
              >·</span>
              <UButton
                color="neutral"
                variant="link"
                size="sm"
                class="min-h-11 px-1.5 sm:min-h-8"
                @click="cancelRequest"
              >
                ביטול הבקשה
              </UButton>
            </div>
          </div>
        </div>

        <div
          v-else-if="phase === 'expired'"
          class="mt-2 grid gap-3"
        >
          <div
            class="grid max-w-xl gap-1 rounded-xl border border-amber-200 bg-amber-50 px-3 py-3 text-[0.8125rem] leading-relaxed text-amber-900 sm:px-4"
            role="alert"
          >
            <p class="text-[0.9375rem] font-semibold">
              פג התוקף של הקישור במייל
            </p>
            <p>
              קישור האישור שנשלח אל <bdi dir="ltr">{{ attempt.email }}</bdi> היה בתוקף 3 ימים, ולא אושר בזמן. אפשר לשלוח בקשה חדשה.
            </p>
          </div>
          <MorningOutcomeNote
            v-if="failure"
            :title="failureCopy.title"
            :body="failure.message || failureCopy.body"
            :actions="failureActions"
            :workspace-id="workspaceId"
            :form-id="formId"
            :reason="failure.outcome"
          />
          <div class="flex flex-wrap items-center gap-2">
            <UButton
              class="max-sm:min-h-11"
              :loading="resending"
              @click="resend"
            >
              שליחת בקשה חדשה
            </UButton>
            <UButton
              color="neutral"
              variant="ghost"
              class="max-sm:min-h-11"
              @click="changeEmail"
            >
              שינוי מייל
            </UButton>
          </div>
        </div>

        <div
          v-else-if="phase === 'refused'"
          class="mt-2 grid gap-3"
        >
          <MorningOutcomeNote
            :title="refusal.title"
            :body="refusal.body"
            :actions="['help']"
            :workspace-id="workspaceId"
            :form-id="formId"
            :reason="attempt?.outcome || 'refused'"
          />
          <MorningOutcomeNote
            v-if="failure"
            :title="failureCopy.title"
            :body="failure.message || failureCopy.body"
            :actions="failureActions"
            :workspace-id="workspaceId"
            :form-id="formId"
            :reason="failure.outcome"
          />
          <div class="flex flex-wrap items-center gap-2">
            <UButton
              class="max-sm:min-h-11"
              :loading="resending"
              @click="resend"
            >
              שליחת בקשה חדשה
            </UButton>
            <UButton
              color="neutral"
              variant="ghost"
              class="max-sm:min-h-11"
              @click="changeEmail"
            >
              שינוי מייל
            </UButton>
          </div>
        </div>
      </li>

      <!-- 3. Connected ------------------------------------------------------ -->
      <li
        class="relative ps-10"
        :data-state="stepState('connected')"
      >
        <span
          :class="markerClass('connected')"
          aria-hidden="true"
        >
          <UIcon
            v-if="stepState('connected') === 'done'"
            name="i-heroicons-check-20-solid"
            class="size-4"
          />
          <template v-else>3</template>
        </span>
        <h5
          :class="titleClass('connected')"
          tabindex="-1"
        >
          {{ CONNECT_STEPS[2].title }}<span class="sr-only">{{ stepStateLabel('connected') }}</span>
        </h5>

        <p
          v-if="phase === 'verifying'"
          class="mt-2 flex items-center gap-2 text-[0.8125rem] text-ink-600"
        >
          <UIcon
            name="i-heroicons-arrow-path"
            class="size-4 animate-spin text-brand-600 motion-reduce:animate-none"
            aria-hidden="true"
          />
          האישור התקבל. בודקים את החיבור מול מורנינג…
        </p>

        <div
          v-else-if="phase === 'connected'"
          class="mt-2 grid gap-3"
        >
          <div class="grid max-w-xl gap-1 rounded-xl border border-green-200 bg-green-50 px-3 py-3 sm:px-4">
            <p class="text-[0.9375rem] font-semibold text-green-950">
              מחוברים למורנינג
            </p>
            <p class="text-[0.8125rem] leading-relaxed text-green-900">
              החשבון <bdi dir="ltr">{{ connection?.morning_email }}</bdi> מחובר.
              <template v-if="compact">
                בחרנו בו עבור הטופס הזה.
              </template>
              <template v-else>
                הוא מופיע ברשימה למעלה, ואפשר לבחור בו בהגדרות מורנינג של כל טופס.
              </template>
            </p>
          </div>
          <div
            v-if="!compact"
            class="flex flex-wrap gap-2"
          >
            <UButton
              color="neutral"
              variant="outline"
              icon="i-heroicons-plus"
              class="max-sm:min-h-11"
              @click="startOver"
            >
              חיבור חשבון נוסף
            </UButton>
          </div>
        </div>

        <div
          v-else-if="phase === 'check_failed'"
          class="mt-2 grid gap-3"
        >
          <MorningOutcomeNote
            :title="checkProblem.title"
            :body="checkProblem.body"
            :workspace-id="workspaceId"
            :form-id="formId"
          />
          <div class="flex flex-wrap gap-2">
            <UButton
              v-if="checkProblem.action === 'recheck'"
              class="max-sm:min-h-11"
              :loading="rechecking"
              @click="recheck"
            >
              בדיקה מחדש
            </UButton>
            <UButton
              v-else
              class="max-sm:min-h-11"
              @click="reconnect"
            >
              חיבור מחדש
            </UButton>
          </div>
        </div>
      </li>
    </ol>
  </section>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue'
import TextInput from '~/components/forms/core/TextInput.vue'
import MorningOutcomeNote from './MorningOutcomeNote.vue'
import MorningRequestHelp from './MorningRequestHelp.vue'
import { useMorningConnect } from '~/composables/morning/useMorningConnect.js'
import {
  CONNECT_STEPS,
  MORNING_PRICING_URL,
  connectionProblem,
  outcomeCopy,
  refusalCopy,
} from '~/lib/morning/connect-copy.js'

/**
 * Connecting Morning by approval, as one track of three steps: the owner's
 * Morning email, approving the email Morning sends, connected.
 *
 * Full-size in workspace settings and compact inside a form's Morning step,
 * so nobody is ever sent somewhere else to connect. What it offers is the
 * server's own answer (`mode`): the steps for an admin who may connect, a
 * request-help state while connecting is not open to them yet, and a pointer
 * to the workspace admin for everyone else.
 */
const props = defineProps({
  workspaceId: { type: Number, required: true },
  formId: { type: Number, default: null },
  compact: { type: Boolean, default: false },
  reconnectConnection: { type: Object, default: null },
})

const emit = defineEmits(['connected', 'settled'])

const titleId = useId()
const emailInput = ref(null)
const codeInput = ref(null)
const emailHeading = ref(null)
const approveHeading = ref(null)

const {
  mode,
  environments,
  isStaff,
  attempt,
  email,
  environment,
  resending,
  rechecking,
  editing,
  failure,
  notice,
  announcement,
  codeStep,
  code,
  sending,
  phase,
  load,
  request,
  resend,
  cancel,
  editEmail,
  leaveCodeStep,
  resendCode,
  stopEditing,
  checkNow,
  recheck,
  startOver,
} = useMorningConnect(computed(() => props.workspaceId), {
  // The request travels with the connection: whether it was a reconnect is
  // on the request, and the screen may have been reopened since it was sent.
  onConnected: (connection, request) => emit('connected', connection, request),
  onSettled: () => emit('settled'),
  initialEmail: computed(() => props.reconnectConnection?.morning_email || ''),
  reconnectConnection: computed(() => props.reconnectConnection),
})

onMounted(load)

defineExpose({ phase, startOver, load })

const connection = computed(() => attempt.value?.connection ?? null)
const failureCopy = computed(() => outcomeCopy(failure.value?.outcome))
const failureActions = computed(() => failureCopy.value.actions ?? [])
const failureBody = computed(() => {
  const current = failure.value
  if (!current) return ''
  if (current.message) return current.message
  if (current.outcome === 'email_code_invalid' && typeof current.attemptsLeft === 'number') {
    return current.attemptsLeft > 0
      ? `${failureCopy.value.body} ${current.attemptsLeft === 1 ? 'נשאר עוד ניסיון אחד.' : `נשארו עוד ${current.attemptsLeft} ניסיונות.`}`
      : 'לא נשארו ניסיונות. בקשו קוד חדש.'
  }

  return failureCopy.value.body
})
const refusal = computed(() => refusalCopy(attempt.value?.outcome))
const pendingLead = computed(() => {
  if (attempt.value?.delivery_uncertain) return 'ייתכן ששלחנו בקשת אישור אל'
  if (notice.value === 'already_pending' || notice.value === 'not_resent') return 'בקשת האישור כבר מחכה בתיבת המייל של'

  return 'שלחנו בקשת אישור אל'
})
const checking = ref(false)
const slowApprovalVisible = ref(false)
let slowApprovalTimer = null
const showSlowApprovalCopy = computed(() => slowApprovalVisible.value)
const checkProblem = computed(() => connectionProblem(connection.value) ?? {
  title: 'החיבור לא עבר את הבדיקה',
  body: 'נסו "בדיקה מחדש". אם זה חוזר, חברו מחדש.',
  action: 'recheck',
})

function clearSlowApprovalTimer () {
  if (slowApprovalTimer) clearTimeout(slowApprovalTimer)
  slowApprovalTimer = null
}

function armSlowApprovalTimer () {
  clearSlowApprovalTimer()
  slowApprovalVisible.value = false
  if (phase.value !== 'pending' || !attempt.value) return

  const requestedAt = new Date(attempt.value.requested_at || Date.now()).getTime()
  const remaining = requestedAt + (3 * 60 * 1000) - Date.now()
  if (!Number.isFinite(remaining) || remaining <= 0) {
    slowApprovalVisible.value = true
    return
  }

  slowApprovalTimer = setTimeout(() => {
    slowApprovalVisible.value = true
    slowApprovalTimer = null
  }, remaining)
}

watch(() => [phase.value, attempt.value?.id, attempt.value?.requested_at], armSlowApprovalTimer, { immediate: true })
onBeforeUnmount(clearSlowApprovalTimer)

const STEP_INDEX = { email: 0, approve: 1, connected: 2 }
const PHASE_STEP = {
  email: 0,
  verify_email: 0,
  sending: 0,
  pending: 1,
  expired: 1,
  refused: 1,
  verifying: 2,
  connected: 2,
  check_failed: 2,
}

function stepState (step) {
  if (phase.value === 'connected' && step === 'connected') return 'done'
  const current = PHASE_STEP[phase.value] ?? 0
  const index = STEP_INDEX[step]
  if (index < current) return 'done'

  return index === current ? 'current' : 'upcoming'
}

function stepStateLabel (step) {
  return { done: ' — הושלם', current: ' — השלב הנוכחי', upcoming: '' }[stepState(step)]
}

function markerClass (step) {
  const base = 'absolute start-0 top-0 inline-flex size-7 items-center justify-center rounded-full text-[0.8125rem] font-semibold tabular-nums'
  const state = stepState(step)
  if (state === 'done') return `${base} bg-green-600 text-white`
  if (state === 'current') return `${base} bg-brand-500 text-white`

  return `${base} border border-ink-300 bg-white text-ink-600`
}

function titleClass (step) {
  const base = 'flex min-h-7 items-center rounded-md text-[0.9375rem] outline-none focus-visible:ring-2 focus-visible:ring-brand-500'

  return stepState(step) === 'upcoming'
    ? `${base} font-medium text-ink-500`
    : `${base} font-semibold text-ink-800`
}

const expiryLabel = computed(() => {
  const value = attempt.value?.expires_at
  if (!value) return null
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return null

  const day = new Intl.DateTimeFormat('he-IL', { weekday: 'long', day: 'numeric', month: 'long' }).format(date)
  const time = new Intl.DateTimeFormat('he-IL', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(date)

  return `${day} בשעה ${time}`
})

function focusHeading (heading) {
  nextTick(() => heading?.focus?.())
}

function focusEmail () {
  nextTick(() => {
    const root = emailInput.value?.$el ?? emailInput.value
    root?.querySelector?.('input')?.focus()
  })
}

async function send () {
  await request()
  // The owner caused this change, so their focus follows it.
  if (phase.value === 'pending') focusHeading(approveHeading.value)
  else if (phase.value === 'verify_email' && !failure.value) focusCode()
  else if (failure.value) focusHeading(emailHeading.value)
}

function focusCode () {
  nextTick(() => {
    const root = codeInput.value?.$el ?? codeInput.value
    root?.querySelector?.('input')?.focus()
  })
}

async function sendNewCode () {
  await resendCode()
  if (!failure.value) focusCode()
}

function backToEmail () {
  leaveCodeStep()
  focusEmail()
}

async function checkNowFromButton () {
  if (checking.value) return
  slowApprovalVisible.value = true
  checking.value = true
  try {
    await checkNow()
  } finally {
    checking.value = false
  }
}

function changeEmail () {
  editEmail()
  focusEmail()
}

async function cancelRequest () {
  if (await cancel()) focusEmail()
}

function reconnect () {
  const address = connection.value?.morning_email || attempt.value?.email || ''
  startOver()
  email.value = address
  focusEmail()
}
</script>
