<template>
  <IntegrationWrapper
    v-model="props.integrationData"
    :integration="props.integration"
    :form="form"
  >
    <template #status>
      <PlanFeatureGate
        feature="morning_integration"
        :allowed="canConfigure || unavailableWithoutUpgrade"
        :workspace="planWorkspace"
        :label="integration.name"
      >
      <div
        class="w-full"
        :inert="unavailableWithoutUpgrade || undefined"
      >
        <div class="flex items-start justify-between gap-4">
          <toggle-switch-input
            :model-value="isActive"
            name="status"
            label="מופעל"
            wrapper-class="mb-0"
            @update:model-value="setActive"
          />
          <UBadge
            v-if="connectionStatusBadge"
            :color="connectionStatusBadge.color"
            variant="subtle"
            size="sm"
          >
            {{ connectionStatusBadge.label }}
          </UBadge>
        </div>
        <UAlert
          v-if="showActivationConfirmation"
          class="mt-3"
          color="warning"
          variant="subtle"
          icon="i-heroicons-exclamation-triangle"
          title="הפעלה מפיקה מסמכים אמיתיים"
          description="אחרי הפעלה, כל שליחה שעומדת בתנאים תפיק מסמך במורנינג. מסמך שהופק אי אפשר לערוך או למחוק — אפשר רק להוציא מסמך מבטל. ודאו שרואה החשבון אישר את ההגדרות ושהתצוגה המקדימה נבדקה."
        >
          <template #actions>
            <UButton
              color="warning"
              size="xs"
              @click.prevent="confirmActivation"
            >
              הבנתי, הפעילו
            </UButton>
            <UButton
              color="neutral"
              variant="ghost"
              size="xs"
              @click.prevent="showActivationConfirmation = false"
            >
              ביטול
            </UButton>
          </template>
        </UAlert>
      </div>
      </PlanFeatureGate>
    </template>

    <p class="text-neutral-500 mb-4">
      מפיק מסמך במורנינג (חשבונית ירוקה) בכל שליחה שעומדת בתנאים שהגדרתם.
      <ProTag
        v-if="!unavailableWithoutUpgrade"
        feature="morning_integration"
        :allowed="canConfigure"
        :workspace="planWorkspace"
        :interactive="false"
      />
    </p>
    <UAlert
      v-if="unavailableWithoutUpgrade"
      class="mb-4"
      color="warning"
      variant="subtle"
      icon="i-heroicons-information-circle"
      :title="t('plan_limits.unavailable.title')"
      :description="t('plan_limits.unavailable.description')"
    />

    <!-- 1. Connection -->
    <MorningSection
      title="חיבור למורנינג"
      subtitle="באיזה חשבון מורנינג יופקו המסמכים"
    >
      <PlanFeatureGate
        v-if="usableConnections.length || !canConfigure"
        feature="morning_integration"
        :allowed="canConfigure || unavailableWithoutUpgrade"
        :workspace="planWorkspace"
        :label="integration.name"
        :inert="unavailableWithoutUpgrade || undefined"
      >
      <SelectInput
        :form="integrationData"
        name="data.connection_id"
        :options="connectionOptions"
        option-key="id"
        display-key="name"
        emit-key="id"
        label="חשבון מורנינג"
        placeholder="בחרו חיבור"
        required
      >
        <template #help>
          <InputHelp>
            החיבורים מנוהלים בהגדרות סביבת העבודה, בלשונית מורנינג.
          </InputHelp>
        </template>
      </SelectInput>
      </PlanFeatureGate>

      <div
        v-if="selectedProblem"
        class="mt-3 grid max-w-xl gap-1 rounded-xl border border-red-200 bg-red-50 px-3 py-3 text-[0.8125rem] leading-relaxed text-red-700 sm:px-4"
      >
        <p class="text-[0.9375rem] font-semibold text-red-800">
          {{ selectedProblem.title }}
        </p>
        <p>{{ selectedProblem.body }}</p>
        <p v-if="usableConnections.length">
          אפשר לבחור למעלה חיבור אחר שעובד.
        </p>
        <div
          v-if="canConfigure && !showInlineFlow"
          class="mt-1 flex flex-wrap items-center gap-2"
        >
          <UButton
            v-if="selectedProblem.action === 'recheck'"
            size="sm"
            class="max-sm:min-h-11"
            :loading="recheckingSelected"
            @click="recheckSelected"
          >
            בדיקה מחדש
          </UButton>
          <UButton
            size="sm"
            :color="selectedProblem.action === 'recheck' ? 'neutral' : 'primary'"
            :variant="selectedProblem.action === 'recheck' ? 'ghost' : 'solid'"
            class="max-sm:min-h-11"
            @click="reconnectRequested = true"
          >
            חיבור מחדש
          </UButton>
        </div>
      </div>

      <p
        v-if="newConnectionHint"
        class="mt-3 max-w-prose text-[0.8125rem] leading-relaxed text-ink-700"
        role="status"
      >
        {{ newConnectionHint === 'several'
          ? 'באותו אישור התקבל יותר מחיבור אחד, וייתכן שכל אחד שייך לעסק אחר. בחרו ברשימה למעלה את החיבור של העסק שהטופס הזה צריך. בהגדרות סביבת העבודה אפשר לפתוח מסמך לדוגמה מכל חיבור ולבדוק את פרטי העסק.'
          : 'החיבור החדש מוכן. כדי שהטופס הזה יפיק דרכו, בחרו אותו ברשימה למעלה.' }}
      </p>

      <UAlert
        v-if="connectionsFailed"
        color="error"
        variant="subtle"
        icon="i-heroicons-exclamation-triangle"
        title="לא הצלחנו לטעון את רשימת החיבורים"
        description="זו תקלה זמנית בטעינה, לא סימן שאין חיבור. רעננו את העמוד ונסו שוב."
      />

      <!-- Connecting happens right here, so nobody configuring a form is sent
           off to workspace settings to do it. The flow asks the server what
           to offer: the approval steps, a request-help state while
           connecting is not open yet, or a pointer to the workspace admin.
           When this form's own connection broke, it reconnects that one. -->
      <div
        v-else-if="showInlineFlow"
        class="mt-3 grid gap-3"
      >
        <MorningConnectFlow
          compact
          :workspace-id="form.workspace_id"
          :form-id="form.id ?? null"
          :reconnect-connection="reconnectFrom"
          @connected="onConnectedInline"
          @settled="loadConnections"
        />
        <p class="max-w-prose text-[0.8125rem] leading-relaxed text-ink-600">
          בזמן שמחכים לאישור, אפשר כבר להגדיר למטה את המסמך. שום מסמך לא יופק לפני שהחיבור מאושר והטופס מופעל.
        </p>
      </div>

      <!-- Morning is not available to this workspace at all. Asking for it
           stays open to everyone, outside the plan lock. -->
      <MorningRequestHelp
        v-else-if="!usableConnections.length && !canConfigure && !settings.connection_id"
        class="mt-1"
        variant="unavailable"
        :workspace-id="form.workspace_id"
        :form-id="form.id ?? null"
      />

      <MorningMoveFormsDialog
        v-if="pendingMove"
        v-model:open="moveDialogOpen"
        :workspace-id="form.workspace_id"
        :from="pendingMove.from"
        :to="pendingMove.to"
        @moved="onMovedInline"
        @update:open="onMoveDialogToggle"
      />
    </MorningSection>

    <!-- 2. Document type and tax settings. The divider sits on the gate:
         inside it this is the first section, which draws none of its own. -->
    <PlanFeatureGate
      feature="morning_integration"
      :allowed="canConfigure || unavailableWithoutUpgrade"
      :workspace="planWorkspace"
      :label="integration.name"
      :inert="unavailableWithoutUpgrade || undefined"
      class="mt-4 border-t border-neutral-200 pt-4"
    >
    <MorningSection
      title="סוג המסמך והגדרות מס"
      subtitle="ההחלטות האלה הן של רואה החשבון שלכם. Formy לא בוחר טיפול מיסויי."
    >
      <SelectInput
        :form="integrationData"
        name="data.document_type"
        :options="documentTypes"
        option-key="value"
        display-key="label"
        emit-key="value"
        label="סוג מסמך"
        placeholder="בחרו סוג מסמך"
        required
      />
      <SelectInput
        :form="integrationData"
        name="data.vat_type"
        :options="vatTypes"
        option-key="value"
        display-key="label"
        emit-key="value"
        label="הגדרת מע״מ במסמך"
        placeholder="בחרו הגדרת מע״מ"
        required
      >
        <template #help>
          <InputHelp>
            ברוב העסקים משאירים "כרגיל" — מורנינג תחיל את המע״מ לפי סוג העסק שרשום אצלה. בחרו "פטור" רק אם רואה החשבון אמר שהמסמכים האלה פטורים ממע״מ.
          </InputHelp>
        </template>
      </SelectInput>
      <toggle-switch-input
        :form="integrationData"
        name="data.price_includes_vat"
        label="המחיר בטופס כולל מע״מ"
        help="אם המחיר שנשלח בטופס הוא ברוטו, סמנו. אחרת מורנינג יוסיף מע״מ מעל הסכום."
      />
      <SelectInput
        :form="integrationData"
        name="data.language"
        :options="languages"
        option-key="value"
        display-key="label"
        emit-key="value"
        label="שפת המסמך"
      />
    </MorningSection>

    <!-- 3. Client identity -->
    <MorningSection
      title="פרטי הלקוח"
      subtitle="הזיהוי היחיד שנתמך כרגע הוא כתובת אימייל, בהתאמה מדויקת."
    >
      <MorningMappingInput
        v-model="client.email"
        name="client_email"
        dir="ltr"
        label="אימייל הלקוח"
        :field-options="fieldOptions"
        required
        help="נחפש לקוח קיים במורנינג לפי האימייל הזה. אם אין — ייווצר לקוח חדש."
      />
      <MorningMappingInput
        v-model="client.name"
        name="client_name"
        label="שם הלקוח"
        :field-options="fieldOptions"
        required
      />

      <Collapse
        v-model="showEnrichment"
        class="w-full mt-2"
      >
        <template #title>
          <h4 class="font-medium text-sm">
            השלמת פרטי לקוח (אופציונלי)
          </h4>
        </template>
        <p class="text-xs text-neutral-500 mb-3">
          פרטים שיישלחו רק אם השדה במורנינג ריק. Formy לעולם לא ידרוס פרט קיים בכרטיס לקוח.
        </p>
        <MorningMappingInput
          v-for="field in enrichmentFields"
          :key="field.key"
          v-model="enrichment[field.key]"
          :name="`enrichment_${field.key}`"
          :dir="field.dir"
          :label="field.label"
          :field-options="fieldOptions"
        />
      </Collapse>
    </MorningSection>

    <!-- 4. Income line -->
    <MorningSection
      title="שורת ההכנסה"
      subtitle="גרסה ראשונה תומכת בשורה אחת."
    >
      <MorningMappingInput
        v-model="income.description"
        name="income_description"
        label="תיאור"
        :field-options="fieldOptions"
        required
      />
      <MorningMappingInput
        v-model="income.quantity"
        name="income_quantity"
        dir="ltr"
        label="כמות"
        :field-options="fieldOptions"
        placeholder="1"
        required
      />
      <MorningMappingInput
        v-model="income.unit_price"
        name="income_unit_price"
        dir="ltr"
        label="מחיר ליחידה"
        :field-options="fieldOptions"
        required
        help="חייב להיות מספר חיובי. ערך עם פסיקים או סימן מטבע יידחה לפני ההפקה."
      />
    </MorningSection>

    <!-- 5. Currency -->
    <MorningSection
      title="מטבע ושער חליפין"
      subtitle="מסמך אחד — מטבע אחד."
    >
      <SelectInput
        :form="integrationData"
        name="data.currency_source"
        :options="currencySources"
        option-key="value"
        display-key="label"
        emit-key="value"
        label="מקור המטבע"
        required
      />
      <SelectInput
        v-if="settings.currency_source !== 'field'"
        :form="integrationData"
        name="data.currency"
        :options="currencyOptions"
        option-key="value"
        display-key="label"
        emit-key="value"
        label="מטבע"
        placeholder="בחרו מטבע"
        required
      />
      <SelectInput
        v-else
        :form="integrationData"
        name="data.currency_field_id"
        :options="fieldOptions"
        option-key="id"
        display-key="name"
        emit-key="id"
        label="שדה המטבע"
        placeholder="בחרו שדה"
        required
      >
        <template #help>
          <InputHelp>
            התשובות בשדה הזה חייבות להיות קודי מטבע באותיות לועזיות — ILS, USD, EUR וכן הלאה. תשובה כמו "שקלים" תיפסל ולא יופק מסמך.
          </InputHelp>
        </template>
      </SelectInput>

      <template v-if="mayNeedRate">
        <SelectInput
          :form="integrationData"
          name="data.rate_strategy"
          :options="rateStrategies"
          option-key="value"
          display-key="label"
          emit-key="value"
          label="שער חליפין"
          required
        />
        <TextInput
          v-if="settings.rate_strategy === 'fixed'"
          :form="integrationData"
          name="data.rate_value"
          dir="ltr"
          label="שער קבוע"
          placeholder="3.65"
          required
        />
        <SelectInput
          v-else-if="settings.rate_strategy === 'field'"
          :form="integrationData"
          name="data.rate_field_id"
          :options="fieldOptions"
          option-key="id"
          display-key="name"
          emit-key="id"
          label="שדה השער"
          placeholder="בחרו שדה"
          required
        />
        <UAlert
          v-if="settings.currency_source === 'field'"
          class="mt-2"
          color="info"
          variant="subtle"
          icon="i-heroicons-information-circle"
          description="המטבע נקבע לפי התשובה בטופס, ולכן חובה להגדיר אסטרטגיית שער גם אם רוב השליחות בשקלים."
        />
      </template>
    </MorningSection>

    <!-- 6. Delivery and remarks -->
    <MorningSection
      title="שליחה והערות"
      subtitle=""
    >
      <toggle-switch-input
        :form="integrationData"
        name="data.send_email"
        label="מורנינג תשלח את המסמך ללקוח באימייל"
        help="כבוי כברירת מחדל. כשמופעל, המסמך נשלח לכתובת שמופתה למעלה. שימו לב: אם ללקוח כבר קיים כרטיס במורנינג שמוגדר לקבל מסמכים באימייל, מורנינג עשויה לשלוח לו גם כשהמתג כאן כבוי — ההגדרה הזו נשלטת בכרטיס הלקוח במורנינג."
      />
      <TextAreaInput
        :form="integrationData"
        name="data.remarks"
        label="הערות על המסמך"
        :max-char-limit="1000"
      />
      <p class="text-xs text-neutral-500">
        Formy מוסיף מזהה פנימי להערות המסמך כדי לאפשר התאמה מול מורנינג במקרה של תקלת תקשורת.
      </p>
    </MorningSection>

    <!-- 7. Preview -->
    <MorningSection
      title="תצוגה מקדימה"
      subtitle="בדיקה מול מורנינג בלי ליצור, לעדכן או לשלוח שום דבר."
    >
      <SelectInput
        v-if="sampleSubmissions.length"
        v-model="previewSubmissionId"
        name="preview_submission_id"
        :options="sampleSubmissions"
        option-key="id"
        display-key="label"
        emit-key="id"
        label="שליחה לדוגמה"
        placeholder="בחרו שליחה קיימת"
      />
      <p
        v-else
        class="text-xs text-neutral-500 mb-3"
      >
        אין עדיין שליחות שהושלמו בטופס. שלחו את הטופס פעם אחת כדי לבדוק את ההגדרות על נתונים אמיתיים.
      </p>

      <UButton
        color="neutral"
        variant="outline"
        icon="i-heroicons-eye"
        :loading="previewLoading"
        :disabled="!settings.connection_id"
        @click.prevent="runPreview"
      >
        הרצת תצוגה מקדימה
      </UButton>

      <UAlert
        v-if="previewError"
        class="mt-3"
        color="error"
        variant="subtle"
        icon="i-heroicons-x-circle"
        title="התצוגה המקדימה נכשלה"
        :description="previewError"
      />

      <div
        v-if="previewProblems.length"
        class="mt-3 space-y-2"
      >
        <UAlert
          v-for="(problem, index) in previewProblems"
          :key="index"
          :color="problem.severity === 'warning' ? 'warning' : 'error'"
          variant="subtle"
          :icon="problem.severity === 'warning' ? 'i-heroicons-exclamation-triangle' : 'i-heroicons-x-circle'"
          :description="problem.text"
        />
      </div>

      <div
        v-if="previewRequest"
        class="mt-3 rounded-lg border border-neutral-200 bg-neutral-50 p-3 text-sm"
      >
        <p class="font-medium mb-2">
          כך המסמך יישלח למורנינג
        </p>
        <dl class="grid grid-cols-2 gap-x-4 gap-y-1">
          <template
            v-for="row in previewRows"
            :key="row.label"
          >
            <dt class="text-neutral-500">
              {{ row.label }}
            </dt>
            <dd class="font-medium">
              {{ row.value }}
            </dd>
          </template>
        </dl>

        <a
          v-if="previewFileUrl"
          :href="previewFileUrl"
          target="_blank"
          rel="noopener"
          class="inline-flex items-center gap-1 mt-3 text-blue-600 hover:underline"
        >
          <Icon
            name="i-heroicons-document-text"
            class="w-4 h-4"
          />
          פתחו את המסמך לדוגמה (PDF)
        </a>
        <p
          v-else-if="previewFileUnavailable"
          class="text-xs text-neutral-500 mt-3"
        >
          מורנינג לא החזיר קובץ לדוגמה, אבל הנתונים שלמעלה הם מה שיישלח.
        </p>

        <p class="text-xs text-neutral-500 mt-2">
          שום דבר לא נוצר, עודכן או נשלח במורנינג בעקבות התצוגה הזו.
        </p>
      </div>
    </MorningSection>

    </PlanFeatureGate>

    <!--
      8. Audit trail is rendered by IntegrationModal, outside the plan gate, so
      it survives a downgrade. Do not add it back here.
    -->
  </IntegrationWrapper>
</template>

<script setup>
import { formatDateTime } from '~/lib/utils.js'
import { computed, ref, watch } from 'vue'
import IntegrationWrapper from './components/IntegrationWrapper.vue'
import MorningMappingInput from './components/MorningMappingInput.vue'
import MorningSection from './components/MorningSection.vue'
import MorningConnectFlow from '~/components/morning/MorningConnectFlow.vue'
import MorningMoveFormsDialog from '~/components/morning/MorningMoveFormsDialog.vue'
import MorningRequestHelp from '~/components/morning/MorningRequestHelp.vue'
import { connectionProblem, connectionStatus } from '~/lib/morning/connect-copy.js'
import Collapse from '~/components/app/Collapse.vue'
import { morningApi } from '~/api/morning'
import { ltr } from '~/lib/bidi.js'
import { MORNING_CURRENCY_OPTIONS, morningCurrencyLabel } from '~/lib/morning/currencies.js'
import { formsApi } from '~/api/forms'
import { formPlanWorkspace } from '~/lib/plan/feature-gates'
import PlanFeatureGate from '~/components/app/PlanFeatureGate.vue'
import ProTag from '~/components/app/ProTag.vue'
import { integrationHasPlanFeature, integrationUnavailableWithoutUpgrade } from './components/useIntegrationCatalog'

/**
 * The Morning (חשבונית ירוקה) configuration editor.
 *
 * Everything here is deliberately explicit rather than inferred. A Morning
 * document cannot be edited or deleted after it is issued, so the cost of a
 * wrong default is a permanent fiscal error in someone's books — which is why
 * the tax settings have no default, the email delivery starts off, and
 * activation asks for an acknowledgement.
 */
const props = defineProps({
  integration: { type: Object, required: true },
  form: { type: Object, required: true },
  integrationData: { type: Object, required: true },
  formIntegrationId: { type: Number, required: false, default: null },
})

const { t } = useI18n()
const { current: workspace, workspaces } = useCurrentWorkspace()
const planWorkspace = computed(() => formPlanWorkspace(props.form, workspace.value, workspaces?.value))
const { isAllowed: fallbackAllowed, requestUpgrade } = usePlanFeatureGate('morning_integration', {
  workspace: planWorkspace,
})
const hasMorningFeature = computed(() => integrationHasPlanFeature(
  'morning_integration', planWorkspace.value, fallbackAllowed.value,
))
const unavailableWithoutUpgrade = computed(() => integrationUnavailableWithoutUpgrade(props.integration, planWorkspace.value))
const canConfigure = computed(() => hasMorningFeature.value && !unavailableWithoutUpgrade.value)

function guard() {
  if (unavailableWithoutUpgrade.value) {
    alert.warning(t('plan_limits.unavailable.description'))
    return false
  }
  if (!hasMorningFeature.value) {
    requestUpgrade()
    return false
  }
  return true
}

defineExpose({ guardSave: guard })

const DEFAULTS = {
  connection_id: null,
  document_type: null,
  language: 'he',
  currency: 'ILS',
  currency_source: 'fixed',
  currency_field_id: null,
  rate_strategy: 'provider',
  rate_value: null,
  rate_field_id: null,
  // Not null: `vat_type` is required, and forcing a business owner to pick a
  // VAT treatment before they can save is how they pick the wrong one. `0`
  // means "whatever Morning already knows about this business", which is the
  // right answer for almost everyone and changes nothing about the document.
  vat_type: 0,
  price_includes_vat: false,
  remarks: null,
  send_email: false,
}

// Inputs bind to the vForm itself with `data.*` names, so a server-side
// validation error (which is keyed `data.document_type`) lands on the field
// that caused it instead of disappearing.
const settings = computed(() => props.integrationData.data)

const enrichmentFields = [
  { key: 'phone', label: 'טלפון', dir: 'ltr' },
  { key: 'address', label: 'כתובת' },
  { key: 'city', label: 'עיר' },
  { key: 'zip', label: 'מיקוד', dir: 'ltr' },
  { key: 'country', label: 'מדינה' },
  { key: 'tax_id', label: 'ח.פ. / ע.מ.', dir: 'ltr' },
]

function seedDefaults () {
  const data = props.integrationData.data || {}

  for (const [key, value] of Object.entries(DEFAULTS)) {
    if (data[key] === undefined) data[key] = value
  }

  data.client = data.client || {}
  data.client.enrichment = data.client.enrichment || {}
  data.income = data.income || {}

  props.integrationData.data = data

  // A brand-new Morning integration must never open pre-activated: the modal
  // defaults every integration to `active`, and for a fiscal writer that is
  // the wrong side of the safe/unsafe default.
  if (!props.formIntegrationId) {
    props.integrationData.status = 'inactive'
  }
}
seedDefaults()

const client = computed(() => settings.value.client)
const enrichment = computed(() => settings.value.client.enrichment)
const income = computed(() => settings.value.income)

const fieldOptions = computed(() => (props.form.properties || [])
  .filter(property => property.id && !String(property.type || '').startsWith('nf-'))
  .map(property => ({ id: property.id, name: property.name })))

const documentTypes = [
  { value: 10, label: 'הצעת מחיר (10)' },
  { value: 300, label: 'חשבון עסקה / פרופורמה (300)' },
  { value: 305, label: 'חשבונית מס (305)' },
]

// Morning's DocumentVatType, in Morning's own meanings. These are not the
// labels you would guess from the numbers: 1 is *exempt*, not "liable", and 2
// is a mixed document rather than a zero-rated one. Labelling them by
// intuition instead of by the published enum is how a VAT-registered business
// ends up issuing every invoice VAT-exempt.
const vatTypes = [
  { value: 0, label: 'כרגיל — לפי הגדרות העסק במורנינג' },
  { value: 1, label: 'המסמך כולו פטור ממע״מ' },
  { value: 2, label: 'מעורב — חלק מהשורות חייבות וחלק פטורות' },
]

const languages = [
  { value: 'he', label: 'עברית' },
  { value: 'en', label: 'אנגלית' },
]

const currencySources = [
  { value: 'fixed', label: 'מטבע קבוע' },
  { value: 'field', label: 'לפי שדה בטופס' },
]

const currencyOptions = MORNING_CURRENCY_OPTIONS

const rateStrategies = [
  { value: 'provider', label: 'שער היציג של מורנינג ליום ההפקה' },
  { value: 'fixed', label: 'שער קבוע שאני מזין' },
  { value: 'field', label: 'שער שמגיע משדה בטופס' },
]

// A field-sourced currency can turn out to be anything at submission time, so
// the rate question must be answered up front rather than at issuance.
const mayNeedRate = computed(() => settings.value.currency_source === 'field'
  || (settings.value.currency || '').toUpperCase() !== 'ILS')

const connections = ref([])
const connectionsFailed = ref(false)
const connectionsLoaded = ref(false)

/**
 * Distinguish "this workspace genuinely has no connection it may use" from
 * "the list call broke".
 *
 * `index` refuses a non-admin outright (403), and refuses a workspace with no
 * stored connection when the kill switch, the allowlist or the plan says no
 * (404 `integration_unavailable` / 403 `plan_limit`). All three mean the same
 * thing to the person in front of the editor: there is nothing to select and
 * they cannot create one themselves — which is exactly the state the support
 * request exists for. Reporting those as a load failure would hide the button
 * from everyone who needs it.
 */
function meansNoUsableConnection (error) {
  const status = error?.statusCode ?? error?.status ?? error?.response?.status

  return status === 403 || status === 404 || status === 402
}

async function loadConnections () {
  if (!canConfigure.value || !props.form.workspace_id) return
  try {
    const response = await morningApi.connections.list(props.form.workspace_id)
    connections.value = response?.data ?? response ?? []
    connectionsFailed.value = false
  } catch (error) {
    // A failed list must not break the editor, but it must not be reported as
    // "you have no connection" either: that sends an admin who already
    // connected an account off to connect it again.
    connections.value = []
    connectionsFailed.value = !meansNoUsableConnection(error)
  } finally {
    connectionsLoaded.value = true
  }
}
onMounted(loadConnections)
const usableConnections = computed(() => connections.value.filter(connection => connection.is_usable))
const alert = useAlert()

/**
 * An account connected from inside this form's Morning step.
 *
 * With nothing chosen yet, it is the account this form is about to use, so
 * it is selected. When it replaces this form's broken connection, the forms
 * on the old one are offered the same confirmed move as in workspace
 * settings — both businesses side by side — because Morning sends no
 * business id and a different business must never be swapped in silently.
 */
const pendingMove = ref(null)
const moveDialogOpen = ref(false)
// null, 'pick' (choose the new connection by hand) or 'several' (one
// approval delivered more than one connection).
const newConnectionHint = ref(null)

async function onConnectedInline (connection, attempt) {
  await loadConnections()
  if (!connection?.id) return

  if (!settings.value.connection_id) {
    // Only when this approval delivered a single connection: if Morning sent
    // one per business, which one this form should use is the owner's call.
    const sameApproval = usableConnections.value.filter(item => item.morning_email && item.morning_email === connection.morning_email)
    if (sameApproval.length <= 1) settings.value.connection_id = connection.id
    else newConnectionHint.value = 'several'

    return
  }

  const previousId = attempt?.reconnect_connection_id ?? settings.value.connection_id
  const old = connections.value.find(item => item.id === previousId)
  const fresh = connections.value.find(item => item.id === connection.id) || connection

  if (old && old.id !== fresh.id && (old.forms_count || 0) + (old.trashed_forms_count || 0) > 0 && old.environment === fresh.environment) {
    pendingMove.value = { from: old, to: fresh }
    moveDialogOpen.value = true

    return
  }

  newConnectionHint.value = settings.value.connection_id !== connection.id ? 'pick' : null
}

function onMovedInline ({ from, to }) {
  // The move rewrote this form's saved settings too; keep the open editor in
  // step so saving it does not point the form back at the old connection.
  if (settings.value.connection_id === from.id) settings.value.connection_id = to.id
  pendingMove.value = null
  newConnectionHint.value = null
  loadConnections()
}

function onMoveDialogToggle (isOpen) {
  if (isOpen || !pendingMove.value) return
  // Closed without moving: the new connection is there to pick by hand.
  pendingMove.value = null
  newConnectionHint.value = 'pick'
}

watch(() => settings.value.connection_id, () => {
  newConnectionHint.value = null
  reconnectRequested.value = false
})

// The name the owner gave the connection and the Morning email that approved
// it are what tell two connections apart. Only staff ever hold a sandbox
// connection, so only theirs carry the word.
const connectionOptions = computed(() => usableConnections.value.map((connection) => {
  const parts = [connection.name]
  if (connection.morning_email && connection.morning_email !== connection.name) parts.push(ltr(connection.morning_email))
  if (connection.environment === 'sandbox') parts.push('סביבת בדיקות')

  return { id: connection.id, name: parts.join(' · ') }
}))

const selectedConnection = computed(
  () => connections.value.find(connection => connection.id === settings.value.connection_id) || null,
)

const connectionStatusBadge = computed(() => {
  if (!connectionsLoaded.value) return null
  if (!settings.value.connection_id) return null
  const connection = selectedConnection.value
  if (!connection) return { color: 'error', label: 'החיבור לא נמצא' }
  if (connection.status === 'plan_paused') return { color: 'warning', label: 'מושהה — המסלול שונה' }
  if (connection.status === 'pending') return { color: 'neutral', label: 'החיבור בבדיקה' }
  if (!connection.is_usable) return connectionStatus(connection)
  return { color: 'success', label: connection.environment === 'sandbox' ? 'מחובר · סביבת בדיקות' : 'מחובר' }
})

// Why this form's chosen connection stopped issuing, in the same words as
// workspace settings, and — when nothing else works — the connection the
// inline flow below reconnects.
const selectedProblem = computed(() => connectionProblem(selectedConnection.value))
const reconnectRequested = ref(false)
const recheckingSelected = ref(false)
const reconnectFrom = computed(() => {
  if (!selectedProblem.value) return null

  return reconnectRequested.value || selectedProblem.value.action === 'reconnect' ? selectedConnection.value : null
})
// A connection that only needs re-checking gets its button first; connecting
// anew stays one tap away.
const showInlineFlow = computed(() => canConfigure.value && connectionsLoaded.value && !connectionsFailed.value
  && (reconnectRequested.value
    || (!usableConnections.value.length && selectedProblem.value?.action !== 'recheck')))

watch([connectionsLoaded, usableConnections], ([loaded, usable]) => {
  if (loaded && !settings.value.connection_id && usable.length === 1) {
    settings.value.connection_id = usable[0].id
  }
}, { immediate: true })

async function recheckSelected () {
  const connection = selectedConnection.value
  if (!connection || recheckingSelected.value) return
  recheckingSelected.value = true
  try {
    await morningApi.connections.test(props.form.workspace_id, connection.id)
  } catch {
    // The connection's own status says what Morning answered; reread it.
  } finally {
    await loadConnections()
    recheckingSelected.value = false
  }
}

const isActive = computed(() => props.integrationData.status === 'active')
const showActivationConfirmation = ref(false)
const showEnrichment = ref(false)

function setActive (value) {
  if (!value) {
    showActivationConfirmation.value = false
    props.integrationData.status = 'inactive'
    return
  }
  if (!guard()) return
  showActivationConfirmation.value = true
}

function confirmActivation () {
  if (!guard()) return
  showActivationConfirmation.value = false
  props.integrationData.status = 'active'
}

const previewSubmissionId = ref(null)
const sampleSubmissions = ref([])

async function loadSampleSubmissions () {
  if (!canConfigure.value) return
  try {
    const response = await formsApi.submissions.list(props.form.id, { query: { per_page: 10 } })
    const rows = response?.data ?? response ?? []
    sampleSubmissions.value = rows.slice(0, 10).map((submission) => {
      const createdAt = formatDateTime(submission.created_at, 'he-IL')

      return {
        id: submission.id,
        // `6.8.2026, 3:05:00` is two numeric runs joined by a neutral, so it
        // reverses in this RTL panel. The label is a plain string handed to
        // SelectInput with no element to hang `dir` on, and only `id` is ever
        // emitted, so isolating the string itself is safe here.
        label: [`#${submission.id}`, createdAt ? ltr(createdAt) : '']
          .filter(Boolean)
          .join(' · '),
      }
    })
    previewSubmissionId.value = previewSubmissionId.value ?? sampleSubmissions.value[0]?.id ?? null
  } catch {
    // Previewing against typed values is still possible without this list.
    sampleSubmissions.value = []
  }
}
onMounted(loadSampleSubmissions)

const previewLoading = ref(false)
const previewError = ref(null)
const previewProblems = ref([])
const previewDocument = ref(null)
const previewRequest = ref(null)

// Stable server codes, translated here. Anything unmapped falls back to the
// server's own message rather than being swallowed.
const PROBLEM_COPY = {
  connection_missing: 'לא נבחר חיבור למורנינג.',
  connection_foreign: 'החיבור שנבחר שייך לסביבת עבודה אחרת.',
  connection_pending: 'החיבור עדיין בבדיקה מול מורנינג. נסו שוב בעוד רגע.',
  connection_invalid: 'החיבור למורנינג הפסיק לעבוד. בהגדרות סביבת העבודה, בלשונית מורנינג, מוסבר מה קרה ואיך מחברים מחדש.',
  connection_revoked: 'החיבור נותק.',
  connection_plan_paused: 'החיבור מושהה בעקבות שינוי במסלול.',
  document_type_unsupported: 'סוג המסמך שנבחר אינו נתמך.',
  payment_document_conflict: 'קארדקום כבר מפיקים מסמך על התשלום בטופס הזה, ולכן מורנינג לא יכולה להפיק כאן חשבונית מס. בחרו סוג מסמך אחר, או כבו את המסמך של קארדקום בבלוק התשלום.',
  vat_type_unsupported: 'הגדרת המע״מ שנבחרה אינה נתמכת.',
  client_email_missing: 'חובה למפות אימייל לקוח — זה הזיהוי היחיד שנתמך.',
  description_missing: 'חסר תיאור לשורת ההכנסה.',
  unit_price_missing: 'חסר מחיר ליחידה.',
  currency_missing: 'לא נבחר מטבע.',
  currency_field_missing: 'לא נבחר שדה שממנו יילקח המטבע.',
  rate_invalid: 'שער החליפין שהוזן אינו מספר תקין.',
  rate_out_of_range: 'שער החליפין שהוזן חורג מהטווח הסביר וכנראה מדובר בטעות הקלדה.',
  rate_field_missing: 'לא נבחר שדה שממנו יילקח שער החליפין.',
  rate_strategy_provider_with_mapped_currency: 'המטבע נקבע לפי שדה בטופס, ולכן שער אוטומטי עלול להיות שגוי עבור חלק מהשליחות.',
  fixed_rate_drifts: 'השער הקבוע שהוזן רחוק מהשער הנוכחי. ודאו שזו אכן הכוונה.',
  field_missing: 'שדה שמופה כבר לא קיים בטופס.',
  field_multi_value: 'השדה שנבחר יכול להחזיר כמה ערכים ולכן אינו מתאים למסמך.',
  field_not_numeric: 'השדה שנבחר אינו מספרי.',
  email_delivery_enabled: 'מורנינג תשלח את המסמך ללקוח באימייל.',
  production_connection: 'זהו חשבון מורנינג אמיתי: כל תגובה שעומדת בתנאים תפיק מסמך אמיתי.',
  sample_required: 'צריך ערכי דוגמה כדי להריץ תצוגה מקדימה. שלחו את הטופס פעם אחת או מלאו ערכים לבדיקה.',
  provider_error: 'מורנינג דחתה את הבקשה.',
}

// Morning's preview answers with the rendered PDF and nothing else — no
// totals, no VAT breakdown. The numbers shown here therefore come from the
// request Formy built, which is the honest source: it is exactly what will be
// sent. The PDF is offered alongside it as the provider's own rendering.
const previewRows = computed(() => {
  const request = previewRequest.value
  if (!request) return []

  const rows = [
    { label: 'סוג מסמך', value: documentTypeLabel(request.type) },
    { label: 'מטבע', value: morningCurrencyLabel(request.currency) },
    { label: 'שער חליפין', value: request.rate },
    { label: 'כמות', value: request.quantity },
    { label: 'מחיר ליחידה', value: request.unit_price },
    { label: 'הגדרת מע״מ במסמך', value: documentVatLabel(request.vat_type) },
    { label: 'מע״מ בשורה', value: rowVatLabel(request.row_vat_type) },
    { label: 'שליחה במייל ללקוח', value: request.email_document ? 'כן' : 'לא' },
    { label: 'מזהה מסמך', value: request.reference },
  ]
  return rows.filter(row => row.value !== null && row.value !== undefined && row.value !== '')
})

const previewFileUrl = computed(() => {
  const document = previewDocument.value
  if (!document?.available || !document.file) return null
  return `data:${document.mime || 'application/pdf'};base64,${document.file}`
})

const previewFileUnavailable = computed(() => previewDocument.value?.available === false)

const ROW_VAT_LABELS = {
  0: 'מתווסף למחיר',
  1: 'כלול במחיר',
  2: 'פטור ממע״מ',
}

function rowVatLabel (value) {
  if (value === null || value === undefined) return null
  return ROW_VAT_LABELS[Number(value)] ?? value
}

// The preview echoes the document-level VAT setting back in words, because it
// is the single most consequential and least reversible choice on this screen
// and the number alone means nothing to the person approving it.
function documentVatLabel (value) {
  if (value === null || value === undefined) return null
  return vatTypes.find(option => option.value === Number(value))?.label ?? value
}

function documentTypeLabel (type) {
  if (type === null || type === undefined) return null
  return documentTypes.find(option => option.value === Number(type))?.label ?? type
}

function describeProblems (problems) {
  if (!Array.isArray(problems)) return []
  return problems.map(problem => ({
    severity: problem.severity === 'warning' ? 'warning' : 'error',
    text: PROBLEM_COPY[problem.code] || problem.message || problem.code,
  }))
}

async function runPreview () {
  if (previewLoading.value) return
  if (!guard()) return

  previewLoading.value = true
  previewError.value = null
  previewProblems.value = []
  previewDocument.value = null
  previewRequest.value = null

  try {
    const response = await morningApi.preview(props.form.id, {
      integration_id: props.integrationData.integration_id,
      // Preview a draft as a draft: sending `active` would trip the activation
      // guard and report that instead of what is actually wrong.
      status: 'inactive',
      data: settings.value,
      logic: props.integrationData.logic ?? null,
      preview_submission_id: previewSubmissionId.value || undefined,
    })

    previewProblems.value = describeProblems(response?.problems)

    if (response?.ok) {
      previewDocument.value = response.document ?? null
      previewRequest.value = response.request ?? null
    } else {
      previewError.value = 'ההגדרות עדיין לא מוכנות להפקה.'
    }
  } catch (error) {
    const data = error?.data ?? error?.response?._data ?? {}
    previewProblems.value = describeProblems(data.problems)
    previewError.value = data.message
      || Object.values(data.errors ?? {}).flat()[0]
      || (previewProblems.value.length ? 'ההגדרות עדיין לא מוכנות להפקה.' : 'התצוגה המקדימה נכשלה.')
  } finally {
    previewLoading.value = false
  }
}

// A configuration change invalidates an approval the admin already saw.
watch(settings, () => {
  previewDocument.value = null
  previewRequest.value = null
}, { deep: true })

watch(canConfigure, (allowed) => {
  if (allowed) {
    loadConnections()
    loadSampleSubmissions()
  }
})
</script>
