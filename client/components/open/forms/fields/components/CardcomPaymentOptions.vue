<template>
  <FieldSettingsGroup
    id="type-payment"
    icon="i-heroicons-credit-card"
    title="תשלום בקארדקום"
  >
    <p
      class="sr-only"
      role="status"
      aria-live="polite"
    >
      {{ announcement }}
    </p>

    <!-- What the respondent will be asked to pay, or what still stands in the way. -->
    <div
      class="mt-3 overflow-hidden rounded-xl border border-ink-200 bg-white"
      data-testid="cardcom-payment-status"
      :data-state="status.kind"
    >
      <div class="flex items-start gap-3 p-3">
        <span
          class="flex size-8 shrink-0 items-center justify-center rounded-lg"
          :class="status.tile"
        >
          <UIcon
            :name="status.icon"
            class="size-4"
            aria-hidden="true"
          />
        </span>
        <div class="min-w-0 flex-1">
          <p class="text-xs font-medium text-ink-500">
            {{ status.kicker }}
          </p>
          <p
            v-if="status.kind === 'ready'"
            class="mt-0.5 text-sm leading-6 text-ink-800"
          >
            <template v-if="source === SOURCE_FIXED">
              הלקוח ישלם <bdi
                dir="ltr"
                class="font-semibold tabular-nums"
              >{{ fixedAmountLabel }}</bdi> בדף המאובטח של קארדקום, אחרי השליחה.
            </template>
            <template v-else-if="source === SOURCE_OPTION_PRICES && amountField?.type === 'multi_select'">
              הלקוח ישלם את סכום המחירים של מה שיבחר ב״<bdi>{{ amountFieldName }}</bdi>״, בדף המאובטח של קארדקום, אחרי השליחה.
            </template>
            <template v-else-if="source === SOURCE_OPTION_PRICES">
              הלקוח ישלם לפי הבחירה ב״<bdi>{{ amountFieldName }}</bdi>״ (<bdi
                dir="ltr"
                class="font-semibold tabular-nums"
              >{{ priceRangeLabel }}</bdi>), בדף המאובטח של קארדקום, אחרי השליחה.
            </template>
            <template v-else>
              הלקוח ישלם את הסכום שמחושב ב״<bdi>{{ amountFieldName }}</bdi>״, בדף המאובטח של קארדקום, אחרי השליחה.
            </template>
          </p>
          <p
            v-else
            class="mt-0.5 text-sm leading-6 text-ink-800"
          >
            {{ status.text }}
          </p>
          <p
            v-if="status.kind === 'ready'"
            class="mt-0.5 text-xs leading-5 text-ink-600"
          >
            {{ readyDetails }}
          </p>
        </div>
      </div>
      <div
        v-if="paymentsState === PAYMENTS_PLAN_REQUIRED"
        class="space-y-3 border-t border-ink-100 p-3"
      >
        <UButton
          color="primary"
          size="sm"
          class="press-feedback min-h-11 sm:min-h-0"
          @click="requestUpgrade"
        >
          {{ t('plan_limits.scenarios.form_payments.cta') }}
        </UButton>
        <CardcomPartnerCta
          v-if="isAdmin && !connections.length"
          surface="form_editor"
          :heading-level="4"
        />
      </div>
    </div>

    <!-- Settings elsewhere in the form that a payment cannot live with. -->
    <UAlert
      v-for="conflict in conflicts"
      :key="conflict"
      class="mt-3"
      color="warning"
      variant="subtle"
      icon="i-heroicons-exclamation-triangle"
      :description="CONFLICT_MESSAGES[conflict]"
      :actions="conflictActions(conflict)"
      :data-testid="`cardcom-payment-conflict-${conflict}`"
    />

    <!-- ── Connection ─────────────────────────────────────────────── -->
    <section
      class="mt-5"
      aria-labelledby="cardcom-payment-connection"
    >
      <h4
        id="cardcom-payment-connection"
        class="mb-1.5 text-sm font-semibold text-neutral-700"
      >
        חיבור לקארדקום
      </h4>

      <USkeleton
        v-if="connectionsState === 'loading' && !connections.length"
        class="h-14 w-full rounded-lg"
      />

      <div
        v-else-if="connectionsState === 'failed'"
        class="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ink-700"
      >
        <span>טעינת החיבורים לקארדקום נכשלה.</span>
        <UButton
          color="neutral"
          variant="link"
          size="sm"
          class="press-feedback min-h-11 px-0 sm:min-h-0"
          @click="loadConnections"
        >
          לנסות שוב
        </UButton>
      </div>

      <!-- Nothing connected yet. -->
      <div
        v-else-if="!choosableConnections.length"
        class="space-y-3"
      >
        <template v-if="isAdmin">
          <p class="text-sm leading-6 text-ink-700">
            כדי לגבות תשלום, חברו את מסוף הסליקה של העסק בקארדקום. הלקוחות משלמים בדף המאובטח של קארדקום, ופרטי הכרטיס לא עוברים דרך Formy.
          </p>
          <UButton
            v-if="paymentsState === PAYMENTS_AVAILABLE"
            color="primary"
            size="sm"
            icon="i-heroicons-link"
            class="press-feedback min-h-11 sm:min-h-0"
            @click="openConnect"
          >
            חיבור קארדקום
          </UButton>
          <CardcomPartnerCta
            v-if="paymentsState === PAYMENTS_AVAILABLE"
            surface="form_editor"
            :heading-level="5"
            show-return-link
            @connect="openConnect"
          />
        </template>
        <p
          v-else
          class="text-sm leading-6 text-ink-700"
        >
          עוד לא חיברו את קארדקום בסביבת העבודה. בקשו ממנהל סביבת העבודה לחבר אותו, בהגדרות סביבת העבודה, בלשונית ״תשלומים״.
        </p>
      </div>

      <template v-else>
        <SelectInput
          v-if="choosableConnections.length > 1 || !selectedConnection"
          :form="field"
          name="connection_id"
          label="המסוף שגובה את התשלום"
          :options="connectionOptions"
          placeholder="בחרו חיבור קארדקום"
          :ui="TOUCH_SELECT"
          wrapper-class="mb-0"
        />

        <div
          v-if="selectedConnection"
          class="flex items-center gap-2 rounded-lg border border-ink-100 bg-ink-50/60 px-3 py-2"
          :class="choosableConnections.length > 1 ? 'mt-2' : ''"
          data-testid="cardcom-payment-connection"
        >
          <div class="min-w-0 flex-1">
            <p class="truncate text-sm font-medium text-ink-800">
              {{ selectedConnection.label }}
            </p>
            <p class="text-xs text-ink-500">
              מסוף <bdi
                dir="ltr"
                class="tabular-nums"
              >{{ selectedConnection.account_identifier }}</bdi>
            </p>
          </div>
          <UBadge
            v-if="selectedConnection.is_test"
            color="warning"
            variant="subtle"
            size="sm"
          >
            מסוף בדיקה · לא גובה כסף
          </UBadge>
          <UBadge
            :color="selectedStatus.color"
            variant="subtle"
            size="sm"
          >
            {{ selectedStatus.label }}
          </UBadge>
        </div>

        <!-- The chosen terminal stopped working: what broke, and its one fix. -->
        <UAlert
          v-if="selectedProblem"
          class="mt-2"
          color="error"
          variant="subtle"
          icon="i-heroicons-x-circle"
          :title="selectedProblem.title"
          :description="isAdmin ? selectedProblem.body : `${selectedProblem.body} בקשו ממנהל סביבת העבודה לטפל בזה.`"
          :actions="problemActions"
        />
        <p
          v-else-if="selectedConnection?.status === 'pending'"
          class="mt-2 text-xs leading-5 text-ink-600"
        >
          קארדקום עוד לא אישרו את פרטי החיבור, אבל הטופס כבר יכול לגבות דרכו.
        </p>
        <p
          v-else-if="field.connection_id && !selectedConnection"
          class="mt-2 flex items-start gap-1.5 text-xs leading-5 text-red-700"
        >
          <UIcon
            name="i-heroicons-x-circle-20-solid"
            class="mt-0.5 size-4 shrink-0"
            aria-hidden="true"
          />
          <span>החיבור שנבחר נותק. בחרו חיבור אחר כדי שהטופס יוכל לגבות תשלום.</span>
        </p>

        <UButton
          v-if="isAdmin && paymentsState === PAYMENTS_AVAILABLE"
          color="neutral"
          variant="link"
          size="sm"
          icon="i-heroicons-plus"
          class="press-feedback mt-1 min-h-11 px-0 sm:min-h-0"
          @click="openConnect"
        >
          חיבור מסוף נוסף
        </UButton>
      </template>
    </section>

    <!-- ── Amount ─────────────────────────────────────────────────── -->
    <OptionSelectorInput
      class="mt-5"
      :form="field"
      name="amount_source"
      label="איך נקבע הסכום"
      :options="sourceOptions"
      :columns="sourceOptions.length"
      wrapper-class="mb-0"
      seamless
    />

    <div class="mt-3 space-y-3">
      <!-- A fixed price. -->
      <template v-if="source === SOURCE_FIXED">
        <TextInput
          :id="`${field.id}-payment-amount`"
          :form="field"
          name="amount"
          label="סכום לתשלום"
          native-type="text"
          dir="ltr"
          inputmode="decimal"
          autocomplete="off"
          placeholder="180"
          :ui="AMOUNT_INPUT"
          wrapper-class="mb-0"
          @blur="normalizeFixedAmount"
        >
          <template #trailing>
            <span
              class="pointer-events-none px-2 text-sm text-ink-500"
              aria-hidden="true"
            >₪</span>
          </template>
        </TextInput>
        <p
          v-if="typedProblem('amount')"
          class="flex items-start gap-1.5 text-xs leading-5 text-red-700"
        >
          <UIcon
            name="i-heroicons-x-circle-20-solid"
            class="mt-0.5 size-4 shrink-0"
            aria-hidden="true"
          />
          <span>{{ problems.amount }}</span>
        </p>
      </template>

      <!-- A price per option of a choice question. -->
      <template v-else-if="source === SOURCE_OPTION_PRICES">
        <p
          v-if="!choiceQuestions.length"
          class="text-sm leading-6 text-ink-700"
        >
          אין בטופס שאלת בחירה. הוסיפו שאלה עם אפשרויות (למשל ״איזה מסלול?״), ותנו מחיר לכל אפשרות.
        </p>
        <template v-else>
          <SelectInput
            :form="field"
            name="amount_field_id"
            label="השאלה שקובעת את המחיר"
            :options="choiceQuestions"
            placeholder="בחרו שאלה"
            :ui="TOUCH_SELECT"
            wrapper-class="mb-0"
          />
          <fieldset
            v-if="priceRows.length"
            class="space-y-1.5"
          >
            <legend class="mb-1.5 text-sm font-semibold text-neutral-700">
              מחיר לכל אפשרות
            </legend>
            <div
              v-for="row in priceRows"
              :key="row.id"
              class="flex items-center gap-3"
            >
              <label
                :for="`${field.id}-price-${row.id}`"
                class="min-w-0 flex-1 truncate text-sm text-ink-700"
              >{{ row.name }}</label>
              <div
                class="relative w-28 shrink-0"
                dir="ltr"
              >
                <input
                  :id="`${field.id}-price-${row.id}`"
                  type="text"
                  dir="ltr"
                  inputmode="decimal"
                  autocomplete="off"
                  placeholder="—"
                  class="min-h-11 w-full appearance-none rounded-lg border border-neutral-300 bg-white py-1.5 ps-6 pe-2 text-sm tabular-nums text-neutral-700 shadow-xs transition hover:border-neutral-400 focus:border-transparent focus:outline-hidden focus:ring-2 focus:ring-form/100 sm:min-h-0"
                  :value="row.price"
                  :aria-invalid="priceRowInvalid(row) ? 'true' : null"
                  :aria-describedby="priceRowInvalid(row) ? `${field.id}-price-problem` : null"
                  @input="setOptionPrice(row.id, $event.target.value)"
                  @blur="normalizeOptionPrice(row.id)"
                >
                <span
                  class="pointer-events-none absolute inset-y-0 start-2 flex items-center text-sm text-ink-500"
                  aria-hidden="true"
                >₪</span>
              </div>
            </div>
            <p class="text-xs leading-5 text-ink-600">
              מחיר ריק = בלי תשלום על הבחירה הזו.<template v-if="amountField?.type === 'multi_select'">
                כשבוחרים כמה אפשרויות, המחירים מתחברים.
              </template>
            </p>
          </fieldset>
          <p
            v-if="typedProblem('option_prices') || typedProblem('amount_field_id')"
            :id="`${field.id}-price-problem`"
            class="flex items-start gap-1.5 text-xs leading-5 text-red-700"
          >
            <UIcon
              name="i-heroicons-x-circle-20-solid"
              class="mt-0.5 size-4 shrink-0"
              aria-hidden="true"
            />
            <span>{{ problems.option_prices || problems.amount_field_id }}</span>
          </p>
        </template>
      </template>

      <!-- An amount a calculated field works out. -->
      <template v-else-if="source === SOURCE_COMPUTED">
        <p
          v-if="!computedFields.length"
          class="text-sm leading-6 text-ink-700"
        >
          אין בטופס שדה מחושב. הוסיפו שדה מחושב שמחשב את הסכום (למשל כמות × מחיר), ובחרו אותו כאן.
        </p>
        <template v-else>
          <SelectInput
            :form="field"
            name="amount_field_id"
            label="השדה המחושב"
            :options="computedFields"
            placeholder="בחרו שדה מחושב"
            :ui="TOUCH_SELECT"
            wrapper-class="mb-0"
          />
          <div
            v-if="amountField?.type === 'computed'"
            class="rounded-lg border border-ink-100 bg-ink-50/60 px-3 py-2"
          >
            <!-- Read as the calculation is written, left to right, with each
                 field name isolated so a Hebrew name keeps its own order. -->
            <p
              v-if="formula.length"
              class="text-sm leading-6 text-ink-800"
            >
              <bdi dir="ltr"><template
                v-for="(token, index) in formula"
                :key="index"
              ><bdi
                v-if="token.kind === 'field'"
                class="font-medium"
              >{{ token.text }}</bdi><span
                v-else
                class="tabular-nums text-ink-600"
              >{{ token.text }}</span></template></bdi>
            </p>
            <p
              v-else-if="amountField.mode && amountField.mode !== 'number'"
              class="text-sm leading-6 text-ink-700"
            >
              השדה הזה מחשב זמן או תאריך, לא סכום כסף. ודאו שהתוצאה שלו היא סכום בשקלים.
            </p>
            <p class="text-xs leading-5 text-ink-600">
              הסכום יחושב מחדש בשרת לפי התשובות, ולא לפי מה שמוצג בדפדפן.
            </p>
          </div>
        </template>
        <p
          v-if="typedProblem('amount_field_id')"
          class="flex items-start gap-1.5 text-xs leading-5 text-red-700"
        >
          <UIcon
            name="i-heroicons-x-circle-20-solid"
            class="mt-0.5 size-4 shrink-0"
            aria-hidden="true"
          />
          <span>{{ problems.amount_field_id }}</span>
        </p>
      </template>

      <p
        v-if="source !== SOURCE_COMPUTED && computedFieldsEnabled"
        class="text-xs leading-5 text-ink-600"
      >
        לתמחור משולב (כמה שאלות, כמות × מחיר) השתמשו בשדה מחושב.
      </p>
    </div>

    <!-- ── Installments ───────────────────────────────────────────── -->
    <SelectInput
      class="mt-5"
      :form="field"
      name="max_installments"
      label="תשלומים"
      :options="INSTALLMENT_OPTIONS"
      :ui="TOUCH_SELECT"
      help="הלקוח בוחר בדף התשלום. בכרטיס מחו״ל – תשלום אחד."
      wrapper-class="mb-0"
    />

    <!-- ── Charge description ─────────────────────────────────────── -->
    <TextInput
      class="mt-5"
      :form="field"
      name="product_name"
      label="תיאור החיוב"
      :placeholder="productNamePlaceholder"
      :max-char-limit="PRODUCT_NAME_MAX"
      show-char-limit
      help="מופיע בדף התשלום ובפירוט החיוב. ריק = שם הטופס."
      :ui="TOUCH_INPUT"
      wrapper-class="mb-0"
    />

    <!-- ── Payment document ───────────────────────────────────────── -->
    <FlatSelectInput
      class="mt-5"
      :form="field"
      name="document.mode"
      label="מסמך לתשלום"
      :options="DOCUMENT_OPTIONS"
      :required="true"
      wrapper-class="mb-0"
    />
    <div
      v-if="field.document?.mode === DOCUMENT_CARDCOM"
      class="mt-3 space-y-3 border-s-2 border-ink-100 ps-3"
    >
      <SelectInput
        :form="field"
        name="document.name_field_id"
        label="שם הלקוח על המסמך"
        :options="nameChoices"
        placeholder="בחרו שדה"
        :required="true"
        :ui="TOUCH_SELECT"
        wrapper-class="mb-0"
      />
      <SelectInput
        :form="field"
        name="document.email_field_id"
        label="אימייל"
        :options="emailChoices"
        placeholder="לא חובה"
        help="המסמך יישלח למייל הזה."
        clearable
        :ui="TOUCH_SELECT"
        wrapper-class="mb-0"
      />
      <SelectInput
        :form="field"
        name="document.tax_id_field_id"
        label="ת״ז או ח״פ"
        :options="taxIdChoices"
        placeholder="לא חובה"
        help="חשבונית מס על יותר מ-₪5,000 לפני מע״מ לעסק צריכה מספר הקצאה, ובשבילו צריך את מספר העוסק של הלקוח."
        clearable
        :ui="TOUCH_SELECT"
        wrapper-class="mb-0"
      />
      <p
        v-for="key in documentFieldProblems"
        :key="key"
        class="flex items-start gap-1.5 text-xs leading-5 text-red-700"
      >
        <UIcon
          name="i-heroicons-x-circle-20-solid"
          class="mt-0.5 size-4 shrink-0"
          aria-hidden="true"
        />
        <span>{{ problems[key] }}</span>
      </p>
      <p
        v-if="selectedConnection?.is_test"
        class="text-xs leading-5 text-ink-600"
      >
        במסוף בדיקה Formy לא מעבירה לקארדקום את פרטי הממלא. אם קארדקום יפיקו מסמך, הוא יהיה על שם ״לקוח״ ולא יישלח במייל.
      </p>
    </div>

    <!-- ── Details passed to the payment page ─────────────────────── -->
    <div class="mt-5">
      <button
        type="button"
        class="press-feedback flex min-h-11 w-full items-center justify-between gap-2 text-start text-sm font-semibold text-neutral-700 sm:min-h-9"
        :aria-expanded="prefillOpen ? 'true' : 'false'"
        :aria-controls="`${field.id}-payment-prefill`"
        @click="prefillOpen = !prefillOpen"
      >
        <span>פרטים שיועברו לדף התשלום</span>
        <span class="flex items-center gap-2">
          <span
            v-if="prefillCount"
            class="rounded-full bg-ink-100 px-1.5 py-0.5 text-xs font-semibold leading-none tabular-nums text-ink-700"
          >{{ prefillCount }}</span>
          <UIcon
            name="i-heroicons-chevron-down-20-solid"
            class="prefill-chevron size-4 text-ink-500"
            :class="prefillOpen ? 'rotate-180' : ''"
            aria-hidden="true"
          />
        </span>
      </button>
      <div
        v-show="prefillOpen"
        :id="`${field.id}-payment-prefill`"
        class="mt-2 space-y-3"
      >
        <p class="text-xs leading-5 text-ink-600">
          השם, האימייל והטלפון יופיעו מראש בדף התשלום, כדי שהלקוח לא יקליד אותם שוב. במסוף בדיקה הם לא מועברים.
        </p>
        <SelectInput
          :form="field"
          name="prefill.name_field_id"
          label="שם"
          :options="prefillNameChoices"
          placeholder="לא להעביר"
          clearable
          :ui="TOUCH_SELECT"
          wrapper-class="mb-0"
        />
        <SelectInput
          :form="field"
          name="prefill.email_field_id"
          label="אימייל"
          :options="prefillEmailChoices"
          placeholder="לא להעביר"
          clearable
          :ui="TOUCH_SELECT"
          wrapper-class="mb-0"
        />
        <SelectInput
          :form="field"
          name="prefill.phone_field_id"
          label="טלפון"
          :options="prefillPhoneChoices"
          placeholder="לא להעביר"
          clearable
          :ui="TOUCH_SELECT"
          wrapper-class="mb-0"
        />
        <p
          v-for="key in prefillProblems"
          :key="key"
          class="flex items-start gap-1.5 text-xs leading-5 text-red-700"
        >
          <UIcon
            name="i-heroicons-x-circle-20-solid"
            class="mt-0.5 size-4 shrink-0"
            aria-hidden="true"
          />
          <span>{{ problems[key] }}</span>
        </p>
      </div>
    </div>

    <CardcomConnectDialog
      v-if="workspaceId"
      v-model:open="dialogOpen"
      :workspace-id="workspaceId"
      :connection="dialogConnection"
      :can-use-test-terminal="canUseTestTerminal"
      :show-partner-cta="!connections.length"
      surface="form_editor"
      @connected="onConnected"
      @updated="onUpdated"
      @show-existing="onShowExisting"
    />
  </FieldSettingsGroup>
</template>

<script setup>
import { computed, inject, ref, watch } from 'vue'
import FieldSettingsGroup from './FieldSettingsGroup.vue'
import CardcomConnectDialog from '~/components/payments/CardcomConnectDialog.vue'
import CardcomPartnerCta from '~/components/payments/CardcomPartnerCta.vue'
import { paymentsApi } from '~/api/payments'
import { connectionProblem, connectionStatus, describeConnectFailure } from '~/lib/payments/cardcom-connect.js'
import { formPlanWorkspace, planFeatureFor } from '~/lib/plan/feature-gates'
import { readableMessage } from '~/lib/server-message.js'
import { handlePlanLimitError } from '~/composables/usePlanLimitUpgrade'
import {
  SOURCE_COMPUTED,
  SOURCE_FIXED,
  SOURCE_OPTION_PRICES,
  configuredAmountMinor,
  formatShekels,
} from '~/lib/forms/payments/resolvePaymentAmount.js'
import {
  CONFLICT_DATABASE_FIELDS_UPDATE,
  CONFLICT_EDITABLE_SUBMISSIONS,
  CONFLICT_MESSAGES,
  CONFLICT_MORNING_TAX_INVOICE,
  CONFLICT_SIGNING_ROUND,
  DOCUMENT_CARDCOM,
  DOCUMENT_NONE,
  PAYMENTS_AVAILABLE,
  PAYMENTS_OFF,
  PAYMENTS_PLAN_REQUIRED,
  PRODUCT_NAME_MAX,
  amountWithinBounds,
  blockProblems,
  choiceQuestionChoices,
  computedFieldChoices,
  connectionIsUsable,
  fieldChoices,
  findField,
  formulaTokens,
  installmentOptions,
  installmentsLabel,
  missingParts,
  normalizeAmountInput,
  optionPriceRange,
  optionPriceRows,
  paymentConflicts,
} from '~/lib/forms/payments/cardcom-block.js'

/**
 * The Cardcom payment block's settings: the terminal it charges through,
 * how the amount is worked out, installments, the charge description, the
 * payment document, and what the payment page is prefilled with.
 *
 * The status card on top says what the respondent will be asked to pay, or
 * what is still missing, in the words the server refuses a save with
 * (`CardcomPaymentBlockValidator`, `PaymentFormConflicts`). The server checks
 * all of it again; nothing here is trusted.
 */
const props = defineProps({
  field: { type: Object, required: true },
  form: { type: Object, required: true },
})

const TOUCH_INPUT = { slots: { input: 'min-h-11 sm:min-h-0' } }
const TOUCH_SELECT = { slots: { button: 'min-h-11 sm:min-h-0' } }
// Room on the left for the shekel sign: the amount is typed left to right.
const AMOUNT_INPUT = { slots: { input: 'min-h-11 sm:min-h-0 tabular-nums ps-7' } }
const INSTALLMENT_OPTIONS = installmentOptions()
const DOCUMENT_OPTIONS = [
  { name: 'קארדקום יפיקו מסמך (קבלה או חשבונית, לפי הגדרות המסוף)', value: DOCUMENT_CARDCOM },
  { name: 'לא להפיק מסמך דרך קארדקום', value: DOCUMENT_NONE },
]

const { t } = useI18n()
const alert = useAlert()
const openSettings = inject('formy:editor:openSettings', null)
const { current: currentWorkspace } = useCurrentWorkspace()
const computedFieldsEnabled = useFeatureFlagRef('computed_fields', false)

const planWorkspace = computed(() => formPlanWorkspace(props.form, currentWorkspace.value))
const workspaceId = computed(() => {
  const id = Number(props.form?.workspace_id ?? planWorkspace.value?.id ?? currentWorkspace.value?.id)
  return Number.isInteger(id) && id > 0 ? id : null
})
const paymentsState = computed(() => planWorkspace.value?.payments_state ?? PAYMENTS_OFF)
const isAdmin = computed(() => planWorkspace.value?.is_admin === true)
const canUseTestTerminal = computed(() => planWorkspace.value?.can_use_payment_test_terminal === true)

const { requestUpgrade } = usePlanFeatureGate(planFeatureFor('form_payments'), {
  workspace: planWorkspace,
  scenario: 'form_payments',
})

// ── Connections ──────────────────────────────────────────────────────────

const connections = ref([])
// 'loading', 'loaded' or 'failed'.
const connectionsState = ref('loading')
let loadToken = 0

function loadConnections () {
  const id = workspaceId.value
  if (!id) {
    connections.value = []
    connectionsState.value = 'loaded'
    return Promise.resolve()
  }
  const token = ++loadToken
  connectionsState.value = 'loading'

  return paymentsApi.connections.list(id)
    .then((response) => {
      if (token !== loadToken) return
      connections.value = Array.isArray(response?.data) ? response.data : []
      connectionsState.value = 'loaded'
    })
    .catch((error) => {
      if (token !== loadToken) return
      const status = error?.statusCode ?? error?.status ?? error?.response?.status
      // Unavailable with nothing stored: the status card says the rest.
      if (status === 403 || status === 404) {
        connections.value = []
        connectionsState.value = 'loaded'
        return
      }
      connectionsState.value = 'failed'
    })
}

watch([workspaceId, paymentsState], loadConnections, { immediate: true })

const isUsable = connection => connectionIsUsable(connection, { canUseTestTerminal: canUseTestTerminal.value })

const selectedConnection = computed(() => connections.value.find(item => item.id === props.field.connection_id) ?? null)
const selectedStatus = computed(() => connectionStatus(selectedConnection.value))
const selectedProblem = computed(() => connectionProblem(selectedConnection.value))

// The terminals this block may use, and the one it already points at.
const choosableConnections = computed(() => connections.value.filter(item => isUsable(item) || item.id === props.field.connection_id))
const connectionOptions = computed(() => choosableConnections.value.map(item => ({
  name: `${item.label} · ${item.is_test ? 'מסוף בדיקה' : `מסוף ${item.account_identifier}`}`,
  value: item.id,
})))

const connectionMissing = computed(() => !props.field.connection_id
  || (connectionsState.value === 'loaded' && (!selectedConnection.value || !isUsable(selectedConnection.value))))

// A block with no terminal takes the only one there is: there is no choice
// to make, and it saves the owner a step on every new payment block.
watch([connectionsState, () => props.field.connection_id, paymentsState], () => {
  if (connectionsState.value !== 'loaded' || props.field.connection_id || paymentsState.value !== PAYMENTS_AVAILABLE) return
  const usable = connections.value.filter(isUsable)
  if (usable.length === 1) props.field.connection_id = usable[0].id
}, { immediate: true })

function replaceConnection (fresh) {
  if (!fresh?.id) return
  const index = connections.value.findIndex(item => item.id === fresh.id)
  connections.value = index === -1
    ? [...connections.value, fresh]
    : connections.value.map(item => (item.id === fresh.id ? fresh : item))
}

const dialogOpen = ref(false)
const dialogConnection = ref(null)

function openConnect () {
  dialogConnection.value = null
  dialogOpen.value = true
}

function onConnected (connection) {
  replaceConnection(connection)
  if (isUsable(connection)) props.field.connection_id = connection.id
}

function onUpdated (connection) {
  replaceConnection(connection)
}

function onShowExisting (id) {
  const existing = connections.value.find(item => item.id === id)
  if (existing && isUsable(existing)) props.field.connection_id = id
}

const checking = ref(false)

function recheck (connection) {
  if (checking.value || !connection?.id || !workspaceId.value) return
  checking.value = true

  return paymentsApi.connections.check(workspaceId.value, connection.id)
    .then((response) => {
      replaceConnection(response?.data)
      alert.success(readableMessage(response?.message) || 'החיבור לקארדקום תקין.')
    })
    .catch((error) => {
      if (handlePlanLimitError(error)) return
      const described = describeConnectFailure(error)
      if (described.connection) replaceConnection(described.connection)
      // A refusal is recorded on the connection, and the notice above says it.
      if (described.connection?.status === 'invalid' && described.tone === 'error') return
      alert.warning(described.message || 'לא הצלחנו לבדוק את החיבור מול קארדקום כרגע. נסו שוב בעוד דקה.')
    })
    .finally(() => {
      checking.value = false
    })
}

const problemActions = computed(() => {
  const connection = selectedConnection.value
  const problem = selectedProblem.value
  if (!isAdmin.value || !connection || !problem) return []
  if (problem.action === 'check') {
    return [{ label: 'בדיקה מחדש', color: 'neutral', variant: 'outline', loading: checking.value, onClick: () => recheck(connection) }]
  }
  return [{
    label: 'עדכון הפרטים',
    color: 'neutral',
    variant: 'outline',
    onClick: () => {
      dialogConnection.value = connection
      dialogOpen.value = true
    },
  }]
})

// ── Amount ───────────────────────────────────────────────────────────────

const properties = computed(() => (Array.isArray(props.form?.properties) ? props.form.properties : []))
const source = computed(() => props.field.amount_source)

const sourceOptions = computed(() => {
  const options = [
    { name: SOURCE_FIXED, label: 'סכום קבוע', icon: 'i-heroicons-banknotes' },
    { name: SOURCE_OPTION_PRICES, label: 'לפי בחירה בשאלה', icon: 'i-heroicons-list-bullet' },
  ]
  if (computedFieldsEnabled.value || source.value === SOURCE_COMPUTED) {
    options.push({ name: SOURCE_COMPUTED, label: 'משדה מחושב', icon: 'i-heroicons-calculator' })
  }
  return options
})

const choiceQuestions = computed(() => choiceQuestionChoices(properties.value))
const computedFields = computed(() => computedFieldChoices(properties.value))
const amountField = computed(() => findField(properties.value, props.field.amount_field_id))
const amountFieldName = computed(() => {
  const name = typeof amountField.value?.name === 'string' ? amountField.value.name.trim() : ''
  return name === '' ? 'שאלה ללא שם' : name
})
const priceRows = computed(() => optionPriceRows(amountField.value, props.field.option_prices))
const formula = computed(() => (amountField.value?.type === 'computed' && (!amountField.value.mode || amountField.value.mode === 'number')
  ? formulaTokens(amountField.value.formula, properties.value)
  : []))

// A question chosen for one source rarely fits another: a select is not a
// calculated field. Keep a choice only while it still fits, and take the
// only candidate when there is exactly one.
watch(source, (next, previous) => {
  if (previous === undefined || next === previous) return
  const fits = next === SOURCE_OPTION_PRICES
    ? choiceQuestions.value
    : (next === SOURCE_COMPUTED ? computedFields.value : [])
  if (!fits.some(choice => choice.value === props.field.amount_field_id)) {
    props.field.amount_field_id = fits.length === 1 ? fits[0].value : null
  }
})

const fixedAmountLabel = computed(() => formatShekels(configuredAmountMinor(props.field.amount)))
const priceRangeLabel = computed(() => {
  const range = optionPriceRange(priceRows.value)
  if (!range) return ''
  return range.min === range.max
    ? formatShekels(range.min)
    : `${formatShekels(range.min)}–${formatShekels(range.max)}`
})

function normalizeFixedAmount () {
  const normalized = normalizeAmountInput(props.field.amount)
  if (normalized !== props.field.amount) props.field.amount = normalized
}

function setOptionPrice (optionId, value) {
  const prices = props.field.option_prices && typeof props.field.option_prices === 'object' && !Array.isArray(props.field.option_prices)
    ? props.field.option_prices
    : {}
  props.field.option_prices = { ...prices, [optionId]: value }
}

function normalizeOptionPrice (optionId) {
  const prices = { ...(props.field.option_prices ?? {}) }
  const normalized = normalizeAmountInput(prices[optionId])
  if (normalized === null) delete prices[optionId]
  else prices[optionId] = normalized
  props.field.option_prices = prices
}

function priceRowInvalid (row) {
  return row.price.trim() !== '' && !amountWithinBounds(configuredAmountMinor(row.price))
}

// ── Description, document and prefill ────────────────────────────────────

const productNamePlaceholder = computed(() => {
  const title = typeof props.form?.title === 'string' ? props.form.title.trim() : ''
  return title === '' ? 'תשלום' : title.slice(0, PRODUCT_NAME_MAX)
})

const nameChoices = computed(() => fieldChoices(properties.value, 'name', props.field.document?.name_field_id))
const emailChoices = computed(() => fieldChoices(properties.value, 'email', props.field.document?.email_field_id))
const taxIdChoices = computed(() => fieldChoices(properties.value, 'tax_id', props.field.document?.tax_id_field_id))
const prefillNameChoices = computed(() => fieldChoices(properties.value, 'name', props.field.prefill?.name_field_id))
const prefillEmailChoices = computed(() => fieldChoices(properties.value, 'email', props.field.prefill?.email_field_id))
const prefillPhoneChoices = computed(() => fieldChoices(properties.value, 'phone', props.field.prefill?.phone_field_id))

const prefillCount = computed(() => ['name_field_id', 'email_field_id', 'phone_field_id']
  .filter(key => Boolean(props.field.prefill?.[key])).length)
const prefillOpen = ref(prefillCount.value > 0)

// ── Status ───────────────────────────────────────────────────────────────

const problems = computed(() => blockProblems(props.field, properties.value, {
  computedFieldsEnabled: computedFieldsEnabled.value,
}))

// Inline, a problem is said only about something the owner typed or chose;
// what is simply not filled in yet is the status card's to list.
function typedProblem (key) {
  if (!problems.value[key]) return false
  if (key === 'amount') return normalizeAmountInput(props.field.amount) !== null
  if (key === 'amount_field_id') return Boolean(props.field.amount_field_id)
  if (key === 'option_prices') return priceRows.value.some(row => row.price.trim() !== '')
  return true
}

const documentFieldProblems = computed(() => ['document.name_field_id', 'document.email_field_id', 'document.tax_id_field_id']
  .filter(key => problems.value[key] && (key !== 'document.name_field_id' || Boolean(props.field.document?.name_field_id))))
const prefillProblems = computed(() => Object.keys(problems.value).filter(key => key.startsWith('prefill.')))

const { list: listFormIntegrations } = useFormIntegrations()
const formId = computed(() => props.form?.id ?? null)
const { data: formIntegrations } = listFormIntegrations(formId)

const conflicts = computed(() => paymentConflicts(props.form, props.field, formIntegrations.value))

function conflictActions (conflict) {
  if (conflict === CONFLICT_MORNING_TAX_INVOICE) {
    if (!props.form?.slug) return []
    return [{
      label: 'להגדרות מורנינג',
      color: 'neutral',
      variant: 'outline',
      to: { name: 'forms-slug-show-integrations', params: { slug: props.form.slug } },
      target: '_blank',
      trailingIcon: 'i-heroicons-arrow-top-right-on-square-20-solid',
    }]
  }
  if (!openSettings) return []
  if ([CONFLICT_SIGNING_ROUND, CONFLICT_EDITABLE_SUBMISSIONS, CONFLICT_DATABASE_FIELDS_UPDATE].includes(conflict)) {
    return [{ label: 'להגדרות השליחה', color: 'neutral', variant: 'outline', onClick: () => openSettings('submission') }]
  }
  return []
}

const remaining = computed(() => missingParts(problems.value, { connection: connectionMissing.value }))

const status = computed(() => {
  if (paymentsState.value === PAYMENTS_OFF) {
    return {
      kind: 'off',
      kicker: 'תשלומים מושבתים',
      text: 'תשלומים בטפסים לא זמינים כרגע בסביבת העבודה הזו. הטופס לא יקבל תגובות חדשות עד שיחזרו, או עד שתסירו את שלב התשלום.',
      icon: 'i-heroicons-pause-circle',
      tile: 'bg-ink-50 text-ink-600',
    }
  }
  if (paymentsState.value === PAYMENTS_PLAN_REQUIRED) {
    return {
      kind: 'plan_required',
      kicker: t('plan_limits.scenarios.form_payments.title'),
      text: 'בלייט ומעלה מחברים מסוף קארדקום וגובים תשלום בטופס. עד אז, טופס עם תשלום לא מקבל תגובות חדשות.',
      icon: 'i-heroicons-lock-closed',
      tile: 'bg-ink-50 text-ink-600',
    }
  }
  if (selectedProblem.value) {
    return {
      kind: 'connection',
      kicker: 'החיבור לקארדקום צריך טיפול',
      text: 'עד שהחיבור יתוקן, הטופס לא מקבל תגובות חדשות.',
      icon: 'i-heroicons-x-circle',
      tile: 'bg-red-50 text-red-700',
    }
  }
  if (remaining.value.length || conflicts.value.length) {
    const parts = remaining.value.length ? `נשארו: ${remaining.value.join(', ')}.` : ''
    const clash = conflicts.value.length ? 'יש בטופס הגדרה שלא מסתדרת עם תשלום.' : ''
    return {
      kind: 'incomplete',
      kicker: 'התשלום עוד לא מוכן',
      text: [parts, clash].filter(Boolean).join(' '),
      icon: 'i-heroicons-exclamation-triangle',
      tile: 'bg-amber-50 text-amber-700',
    }
  }
  return {
    kind: 'ready',
    kicker: 'מוכן לגבייה',
    text: '',
    icon: 'i-heroicons-check-circle',
    tile: 'bg-green-50 text-green-700',
  }
})

const readyDetails = computed(() => [
  installmentsLabel(props.field.max_installments) || 'תשלום אחד',
  props.field.document?.mode === DOCUMENT_CARDCOM ? 'קארדקום יפיקו מסמך' : 'בלי מסמך מקארדקום',
  selectedConnection.value?.is_test ? 'מסוף בדיקה, בלי חיוב אמיתי' : null,
].filter(Boolean).join(' · '))

// Read out when the block becomes ready or stops being ready, not on every
// keystroke.
const announcement = ref('')
watch(() => status.value.kind, (kind, previous) => {
  if (previous === undefined || kind === previous) return
  announcement.value = kind === 'ready' ? 'התשלום מוכן לגבייה.' : status.value.kicker
})
</script>

<style scoped>
.press-feedback {
  transition: transform var(--dur-fast) var(--ease-out);
}

.press-feedback:active:not(:disabled) {
  transform: scale(0.97);
}

.prefill-chevron {
  transition: transform var(--dur) var(--ease-out);
}

@media (prefers-reduced-motion: reduce) {
  .press-feedback,
  .prefill-chevron {
    transition: none;
  }

  .press-feedback:active:not(:disabled) {
    transform: none;
  }
}
</style>
