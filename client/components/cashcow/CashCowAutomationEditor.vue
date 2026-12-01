<template>
  <form
    class="rounded-2xl border border-ink-200 bg-white"
    :aria-labelledby="titleId"
    novalidate
    @submit.prevent="submit(false)"
  >
    <header class="flex items-center justify-between gap-3 border-b border-ink-100 px-5 py-4 sm:px-6">
      <h2
        :id="titleId"
        ref="heading"
        class="text-[1.25rem] font-semibold text-ink-950"
        tabindex="-1"
      >
        {{ draft.id ? 'עריכת השליחה' : 'שליחה חדשה אחרי רכישה' }}
      </h2>
      <UButton
        color="neutral"
        variant="ghost"
        icon="i-heroicons-x-mark-20-solid"
        class="cc-press"
        aria-label="ביטול וסגירת העריכה"
        @click="$emit('close')"
      />
    </header>

    <div class="grid gap-x-10 gap-y-8 px-5 py-6 sm:px-6 lg:grid-cols-[minmax(0,1fr)_21rem]">
      <div class="grid min-w-0 content-start gap-9">
        <fieldset>
          <legend class="text-[0.9375rem] font-semibold text-ink-950">
            מה הלקוח יקבל?
          </legend>
          <div class="mt-3 grid gap-2 sm:grid-cols-2">
            <label
              v-for="(copy, mode) in MODE_COPY"
              :key="mode"
              class="cc-press flex cursor-pointer flex-col items-start gap-1.5 rounded-xl border p-3.5 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-brand-600"
              :class="draft.mode === mode ? 'border-brand-500 bg-brand-50/60 ring-1 ring-brand-500' : 'border-ink-200 hover:border-ink-300'"
            >
              <input
                type="radio"
                class="sr-only"
                :name="`${titleId}-mode`"
                :value="mode"
                :checked="draft.mode === mode"
                @change="setMode(mode)"
              >
              <UIcon
                :name="copy.icon"
                class="size-5"
                :class="draft.mode === mode ? 'text-brand-700' : 'text-ink-500'"
                aria-hidden="true"
              />
              <span class="text-[0.9375rem] font-semibold text-ink-900">{{ copy.title }}</span>
              <span class="text-[0.8125rem] leading-relaxed text-ink-600">{{ copy.body }}</span>
            </label>
          </div>
          <p
            v-if="draft.mode === 'sign'"
            class="mt-2 text-[0.8125rem] leading-relaxed text-ink-600"
          >
            כל מסמך שנחתם נספר במכסת המסמכים החתומים של החבילה ב-Formy.
          </p>
        </fieldset>

        <section :aria-labelledby="`${titleId}-form`">
          <h3
            :id="`${titleId}-form`"
            class="text-[0.9375rem] font-semibold text-ink-950"
          >
            {{ draft.mode === 'sign' ? 'איזה מסמך?' : 'איזה טופס?' }}
          </h3>
          <CashCowFormPicker
            v-model="draft.form_id"
            class="mt-3"
            :forms="forms"
            :create-url="createUrl"
            :require-public="draft.mode === 'fill'"
            :label="draft.mode === 'sign' ? 'המסמך שיישלח לחתימה' : 'הטופס שיישלח ללקוח'"
          />
        </section>

        <section :aria-labelledby="`${titleId}-when`">
          <h3
            :id="`${titleId}-when`"
            class="text-[0.9375rem] font-semibold text-ink-950"
          >
            מתי לשלוח?
          </h3>
          <fieldset class="mt-1">
            <legend class="text-[0.8125rem] text-ink-600">
              כשההזמנה מגיעה בקאשקאו לאחד המצבים האלה:
            </legend>
            <div class="mt-3 flex flex-wrap gap-2">
              <label
                v-for="status in statuses"
                :key="status.code"
                class="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-xl border px-3.5 text-[0.9375rem] t-fast"
                :class="draft.statuses.includes(status.code) ? 'border-brand-500 bg-brand-50/60 text-ink-950' : 'border-ink-200 text-ink-800 hover:border-ink-300'"
              >
                <input
                  type="checkbox"
                  class="size-4"
                  :checked="draft.statuses.includes(status.code)"
                  @change="toggleStatus(status.code)"
                >
                {{ status.label }}
              </label>
            </div>
          </fieldset>

          <fieldset class="mt-5">
            <legend class="text-[0.8125rem] font-medium text-ink-700">
              ומתי בדיוק?
            </legend>
            <div class="mt-1.5 flex flex-wrap gap-2">
              <label
                v-for="option in DELAY_OPTIONS"
                :key="option.value"
                class="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-xl border px-3.5 text-[0.9375rem] t-fast"
                :class="draft.delay_minutes === option.value ? 'border-brand-500 bg-brand-50/60 text-ink-950' : 'border-ink-200 text-ink-800 hover:border-ink-300'"
              >
                <input
                  v-model="draft.delay_minutes"
                  type="radio"
                  :value="option.value"
                  class="size-4"
                >
                {{ option.label }}
              </label>
            </div>
          </fieldset>
        </section>

        <section :aria-labelledby="`${titleId}-orders`">
          <h3
            :id="`${titleId}-orders`"
            class="text-[0.9375rem] font-semibold text-ink-950"
          >
            לאילו הזמנות?
          </h3>
          <div
            class="mt-3 flex flex-wrap gap-2"
            role="radiogroup"
            :aria-labelledby="`${titleId}-orders`"
          >
            <label
              v-for="option in productScopes"
              :key="option.value"
              class="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-xl border px-3.5 text-[0.9375rem] t-fast"
              :class="draft.products.scope === option.value ? 'border-brand-500 bg-brand-50/60 text-ink-950' : 'border-ink-200 text-ink-800 hover:border-ink-300'"
            >
              <input
                v-model="draft.products.scope"
                type="radio"
                :value="option.value"
                class="size-4"
              >
              {{ option.label }}
            </label>
          </div>
          <CashCowProductPicker
            v-if="draft.products.scope === 'some'"
            v-model="draft.products.selection"
            class="mt-3"
            :products="productOptions"
            :available="productOptions.length > 0"
            :loading="productsLoading"
            unavailable-text="לא הצלחנו לקרוא את רשימת המוצרים מקאשקאו כרגע. נסו שוב בעוד כמה דקות, או שלחו לכל ההזמנות."
            empty-label="עוד לא נבחרו מוצרים"
          />
        </section>

        <section
          v-if="draft.form_id"
          :aria-labelledby="`${titleId}-prefill`"
        >
          <h3
            :id="`${titleId}-prefill`"
            class="text-[0.9375rem] font-semibold text-ink-950"
          >
            מה ימולא מראש?
          </h3>
          <p class="mt-1 text-[0.8125rem] leading-relaxed text-ink-600">
            {{ draft.mode === 'sign'
              ? 'הפרטים מההזמנה ייכנסו למסמך לפני שהלקוח חותם עליו. בדקו שכל שדה מקבל את הפרט הנכון.'
              : 'הפרטים מההזמנה ייכנסו לטופס, והלקוח יוכל לתקן אותם אם צריך. בדקו שכל שדה מקבל את הפרט הנכון.' }}
          </p>

          <div
            v-if="fieldsState.loading"
            class="mt-3 grid gap-2"
            aria-hidden="true"
          >
            <USkeleton class="h-11 w-full rounded-lg" />
            <USkeleton class="h-11 w-full rounded-lg" />
            <USkeleton class="h-11 w-full rounded-lg" />
          </div>

          <p
            v-else-if="fieldsState.failed"
            class="mt-3 text-[0.9375rem] text-ink-700"
            role="alert"
          >
            לא הצלחנו לטעון את שדות הטופס.
            <button
              type="button"
              class="font-medium text-brand-700 underline underline-offset-4"
              @click="loadFieldsFor(draft.form_id)"
            >לנסות שוב</button>
          </p>

          <p
            v-else-if="!prefillFields.length"
            class="mt-3 rounded-xl border border-dashed border-ink-200 px-4 py-4 text-[0.9375rem] leading-relaxed text-ink-600"
          >
            אין בטופס הזה שדות שאפשר למלא מראש, ולכן הוא יישלח ריק.
          </p>

          <div
            v-else
            class="mt-3"
          >
            <div
              class="hidden gap-4 px-3 pb-2 text-[0.75rem] font-medium text-ink-500 sm:grid sm:grid-cols-[minmax(0,1fr)_minmax(0,13rem)_minmax(0,1fr)]"
              aria-hidden="true"
            >
              <span>שדה בטופס</span>
              <span>ימולא ב…</span>
              <span>{{ sampleOrder ? `לדוגמה, מהזמנה ${sampleOrder.id}` : 'לדוגמה' }}</span>
            </div>
            <ul class="grid gap-1">
              <li
                v-for="field in prefillFields"
                :key="field.id"
                class="grid gap-1.5 rounded-lg px-3 py-2.5 odd:bg-ink-50/70 sm:grid-cols-[minmax(0,1fr)_minmax(0,13rem)_minmax(0,1fr)] sm:items-center sm:gap-4"
              >
                <label
                  :for="`${titleId}-map-${field.id}`"
                  class="min-w-0 text-[0.9375rem] text-ink-900"
                >
                  <span class="block truncate">{{ field.name || 'שדה ללא שם' }}</span>
                  <span
                    v-if="field.hidden"
                    class="block text-[0.75rem] text-ink-500"
                  >שדה מוסתר בטופס</span>
                </label>
                <select
                  :id="`${titleId}-map-${field.id}`"
                  :value="mapping[field.id] || ''"
                  class="h-10 w-full min-w-0 rounded-lg border border-ink-200 bg-white px-2.5 text-[0.9375rem] text-ink-900"
                  @change="setMapping(field.id, $event.target.value)"
                >
                  <option value="">
                    לא למלא
                  </option>
                  <option
                    v-for="orderKey in orderKeys"
                    :key="orderKey.key"
                    :value="orderKey.key"
                    :disabled="takenBy(orderKey.key) !== null && takenBy(orderKey.key) !== field.id"
                  >
                    {{ orderKey.label }}
                  </option>
                </select>
                <bdi
                  dir="auto"
                  class="block min-w-0 truncate text-[0.8125rem] text-ink-500"
                >{{ sampleValue(mapping[field.id]) }}</bdi>
              </li>
            </ul>
            <p
              v-if="!recent.loading && !sampleOrder"
              class="mt-2 text-[0.8125rem] text-ink-500"
            >
              {{ recent.available ? 'כשתגיע ההזמנה הראשונה, נראה כאן דוגמה מתוכה.' : 'לא הצלחנו לקרוא הזמנות מקאשקאו כרגע, לכן אין דוגמה.' }}
            </p>
          </div>
        </section>

        <section :aria-labelledby="`${titleId}-channel`">
          <h3
            :id="`${titleId}-channel`"
            class="text-[0.9375rem] font-semibold text-ink-950"
          >
            איך זה יגיע ללקוח?
          </h3>
          <ul class="mt-3 grid gap-2">
            <li class="flex min-h-11 items-center gap-3 rounded-xl border border-ink-200 px-3.5 text-[0.9375rem] text-ink-800">
              <UIcon
                name="i-heroicons-envelope-20-solid"
                class="size-5 shrink-0 text-brand-700"
                aria-hidden="true"
              />
              <span class="flex-1">במייל, לכתובת שבהזמנה</span>
              <span class="text-[0.8125rem] text-ink-500">תמיד</span>
            </li>
            <li v-if="draft.mode === 'fill'">
              <label
                class="flex min-h-11 items-center gap-3 rounded-xl border px-3.5 text-[0.9375rem] t-fast"
                :class="!plan.phone_delivery
                  ? 'cursor-not-allowed border-ink-200 text-ink-500'
                  : draft.send_sms ? 'cursor-pointer border-brand-500 bg-brand-50/60 text-ink-950' : 'cursor-pointer border-ink-200 text-ink-800 hover:border-ink-300'"
              >
                <input
                  v-model="draft.send_sms"
                  type="checkbox"
                  class="size-4"
                  :disabled="!plan.phone_delivery"
                >
                <UIcon
                  name="i-heroicons-chat-bubble-bottom-center-text-20-solid"
                  class="size-5 shrink-0"
                  :class="plan.phone_delivery ? 'text-brand-700' : 'text-ink-400'"
                  aria-hidden="true"
                />
                <span class="flex-1">גם ב-SMS, למספר הטלפון שבהזמנה</span>
              </label>
            </li>
          </ul>

          <p
            v-if="draft.mode === 'sign'"
            class="mt-2 text-[0.8125rem] leading-relaxed text-ink-600"
          >
            מסמך לחתימה נשלח במייל, כך שגם ללקוח וגם לכם נשאר עותק מסודר.
          </p>
          <p
            v-else-if="!plan.phone_delivery"
            class="mt-2 text-[0.8125rem] leading-relaxed text-ink-600"
          >
            שליחה ב-SMS כלולה בחבילות בתשלום.
            <a
              :href="pricingUrl"
              target="_blank"
              rel="noopener"
              class="font-medium text-brand-700 underline underline-offset-4"
            >השוואת חבילות<span class="sr-only"> (בלשונית חדשה)</span></a>
          </p>

          <div
            v-if="draft.mode === 'fill' && draft.send_sms && !smsAttestation"
            class="mt-3 rounded-xl border border-amber-200 bg-amber-50/60 p-4"
          >
            <label class="flex items-start gap-3 text-[0.9375rem] leading-relaxed text-ink-900">
              <input
                v-model="attestChecked"
                type="checkbox"
                class="mt-1 size-4 shrink-0"
              >
              <span>הלקוחות שלנו הסכימו לקבל מאיתנו הודעות SMS על ההזמנות שלהם.</span>
            </label>
            <p class="mt-2 text-[0.8125rem] leading-relaxed text-ink-700">
              נשלח SMS רק למי שהסכים לקבל מכם הודעות. האישור שלכם נשמר יחד עם כל הודעה שתישלח.
            </p>
          </div>
          <p
            v-else-if="draft.mode === 'fill' && smsAttestation"
            class="mt-2 text-[0.8125rem] leading-relaxed text-ink-600"
          >
            <template v-if="attestedOn">
              ב-<bdi>{{ attestedOn }}</bdi> אישרתם שהלקוחות הסכימו לקבל מכם הודעות SMS.
            </template>
            <template v-else>
              אישרתם שהלקוחות הסכימו לקבל מכם הודעות SMS.
            </template>
            <button
              type="button"
              class="font-medium text-brand-700 underline underline-offset-4"
              :disabled="withdrawing"
              @click="withdraw"
            >ביטול האישור</button>
          </p>
        </section>
      </div>

      <aside
        class="min-w-0 lg:border-s lg:border-ink-100 lg:ps-8"
        :aria-labelledby="`${titleId}-preview`"
      >
        <p
          :id="`${titleId}-preview`"
          class="text-[0.9375rem] font-semibold text-ink-950"
        >
          כך זה ייראה ללקוח
        </p>
        <div class="mt-4 overflow-hidden rounded-xl border border-ink-200 bg-white">
          <dl class="grid gap-0.5 border-b border-ink-100 bg-ink-50/70 px-4 py-3 text-[0.8125rem]">
            <div class="flex gap-1.5">
              <dt class="text-ink-500">
                מאת:
              </dt>
              <dd class="min-w-0 truncate font-medium text-ink-900">
                {{ preview.sender }}
              </dd>
            </div>
            <div class="flex gap-1.5">
              <dt class="text-ink-500">
                נושא:
              </dt>
              <dd class="min-w-0 text-ink-900">
                <template v-if="draft.mode === 'sign'">
                  בקשה לחתימה: <bdi>{{ preview.form }}</bdi>
                </template>
                <template v-else>
                  <bdi>{{ preview.sender }}</bdi> — השלמת ההזמנה שלכם: <bdi>{{ preview.form }}</bdi>
                </template>
              </dd>
            </div>
          </dl>
          <div class="px-4 py-4 text-[0.8125rem] leading-relaxed text-ink-800">
            <p>שלום {{ preview.firstName }},</p>
            <p
              v-if="draft.mode === 'sign'"
              class="mt-2"
            >
              <bdi>{{ preview.sender }}</bdi> מבקש/ת את חתימתכם על המסמך <strong><bdi>{{ preview.form }}</bdi></strong>.
            </p>
            <p
              v-else
              class="mt-2"
            >
              תודה שקניתם אצל <bdi>{{ preview.sender }}</bdi> (הזמנה מספר <bdi dir="ltr">{{ preview.order }}</bdi>). כדי להשלים את ההזמנה, נשמח שתמלאו את <strong><bdi>{{ preview.form }}</bdi></strong>.
            </p>
            <span class="mt-4 inline-flex h-9 items-center rounded-lg bg-brand-600 px-4 font-medium text-white">
              {{ draft.mode === 'sign' ? 'צפייה וחתימה' : 'מילוי הטופס' }}
            </span>
            <p class="mt-4 text-[0.75rem] text-ink-500">
              הקישור אישי ומיועד לכם בלבד.
            </p>
          </div>
        </div>

        <div
          v-if="draft.mode === 'fill' && draft.send_sms"
          class="mt-4"
        >
          <p class="text-[0.8125rem] font-medium text-ink-700">
            וב-SMS:
          </p>
          <p class="mt-2 max-w-[17rem] rounded-2xl rounded-ss-md bg-ink-100 px-3.5 py-2.5 text-[0.8125rem] leading-relaxed text-ink-900">
            <bdi>{{ preview.sender }}</bdi>: תודה על ההזמנה <bdi dir="ltr">{{ preview.order }}</bdi>! כדי להשלים אותה, מלאו את "<bdi>{{ preview.form }}</bdi>": <bdi dir="ltr">formy.co.il/…</bdi>
          </p>
        </div>

        <p class="mt-3 text-[0.75rem] leading-relaxed text-ink-500">
          המחשה. כל לקוח יקבל את השם ואת מספר ההזמנה שלו.
        </p>
      </aside>
    </div>

    <footer class="border-t border-ink-100 px-5 py-4 sm:px-6">
      <div
        v-if="needsStep"
        ref="stepPanel"
        class="mb-4 max-w-[40rem] rounded-xl border border-brand-200 bg-brand-50/50 p-4"
        role="group"
        :aria-labelledby="`${titleId}-step`"
        tabindex="-1"
      >
        <p
          :id="`${titleId}-step`"
          class="text-[0.9375rem] font-semibold text-ink-950"
        >
          נוסיף למסמך שלב חתימה ללקוח
        </p>
        <p class="mt-1 text-[0.8125rem] leading-relaxed text-ink-700">
          כדי שהלקוח יוכל לחתום על "<bdi>{{ selectedForm?.title || 'המסמך' }}</bdi>", נגדיר בו שלב חתימה אחד: מי שמקבל את המסמך חותם עליו. שאר הטופס לא משתנה, ואפשר לערוך את השלב ב-Formy.
        </p>
        <div class="mt-3 flex flex-wrap gap-2">
          <UButton
            class="cc-press"
            :loading="saving"
            :disabled="saving"
            @click="submit(true)"
          >
            הוספת שלב חתימה ושמירה
          </UButton>
          <UButton
            color="neutral"
            variant="ghost"
            class="cc-press"
            :disabled="saving"
            @click="needsStep = false"
          >
            ביטול
          </UButton>
        </div>
      </div>

      <div class="flex flex-wrap items-center gap-2">
        <UButton
          type="submit"
          size="lg"
          class="cc-press"
          :loading="saving && !needsStep"
          :disabled="saving || needsStep"
        >
          {{ submitLabel }}
        </UButton>
        <UButton
          size="lg"
          color="neutral"
          variant="ghost"
          class="cc-press"
          :disabled="saving"
          @click="$emit('close')"
        >
          ביטול
        </UButton>
        <p
          v-if="error"
          class="flex basis-full items-start gap-2 text-[0.8125rem] text-red-700"
          role="alert"
        >
          <UIcon
            name="i-heroicons-exclamation-circle-20-solid"
            class="mt-0.5 size-4 shrink-0"
            aria-hidden="true"
          />
          {{ error }}
        </p>
      </div>
      <p
        v-if="startsNote"
        class="mt-3 text-[0.8125rem] leading-relaxed text-ink-600"
      >
        {{ startsNote }}
      </p>
    </footer>
  </form>
</template>

<script setup>
import CashCowFormPicker from './CashCowFormPicker.vue'
import CashCowProductPicker from './CashCowProductPicker.vue'
import { cashcowErrorCode } from '~/composables/cashcow/useCashCowApp'
import {
  DELAY_OPTIONS,
  MODE_COPY,
  automationError,
  blankRule,
  ruleBody,
  ruleDraftFrom,
  suggestFieldMap,
} from '~/composables/cashcow/useCashCowAutomations'

const props = defineProps({
  rule: { type: Object, default: null },
  forms: { type: Array, default: () => [] },
  createUrl: { type: String, default: null },
  statuses: { type: Array, default: () => [] },
  orderKeys: { type: Array, default: () => [] },
  plan: { type: Object, default: () => ({ after_purchase: true, phone_delivery: false }) },
  smsAttestation: { type: Object, default: null },
  recent: { type: Object, required: true },
  catalog: { type: Object, required: true },
  storeName: { type: String, default: '' },
  ownerName: { type: String, default: '' },
  pricingUrl: { type: String, required: true },
  loadFields: { type: Function, required: true },
  save: { type: Function, required: true },
  attest: { type: Function, required: true },
  withdrawAttestation: { type: Function, required: true },
})

const emit = defineEmits(['close', 'saved'])

const titleId = useId()
const heading = ref(null)
const stepPanel = ref(null)
const draft = reactive(props.rule ? ruleDraftFrom(props.rule) : blankRule())
const saving = ref(false)
const error = ref(null)
const needsStep = ref(false)
const attestChecked = ref(false)
const withdrawing = ref(false)
const fieldsState = reactive({ loading: false, failed: false, list: [], formId: null })
const mapping = reactive({})

const productScopes = [
  { value: 'all', label: 'כל ההזמנות' },
  { value: 'some', label: 'רק הזמנות עם מוצרים מסוימים' },
]

const selectedForm = computed(() => props.forms.find((form) => form.id === draft.form_id) || null)
const prefillFields = computed(() => fieldsState.list.filter((field) => field.prefillable))
const sampleOrder = computed(() => props.recent.orders?.[0] || null)

const recentProducts = computed(() => {
  const seen = new Map()
  for (const order of props.recent.orders || []) {
    for (const product of order.products || []) {
      const id = product.id !== null && product.id !== undefined ? String(product.id) : product.name
      if (id && !seen.has(id)) seen.set(id, { id, name: product.name, image: null })
    }
  }
  return [...seen.values()]
})

const productOptions = computed(() => {
  if (props.catalog.available && props.catalog.products?.length) {
    return props.catalog.products.map((product) => ({ id: String(product.id), name: product.name, image: product.image || null }))
  }
  return recentProducts.value
})

const productsLoading = computed(() => Boolean(props.catalog.loading || (props.recent.loading && !props.catalog.available)))

const attestedOn = computed(() => {
  const at = props.smsAttestation?.at
  if (!at) return ''
  try {
    return new Intl.DateTimeFormat('he-IL', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(at))
  } catch {
    return ''
  }
})

const preview = computed(() => {
  const store = props.storeName || 'החנות'
  const form = selectedForm.value?.title || (draft.mode === 'sign' ? 'המסמך' : 'הטופס')
  const sender = draft.mode === 'sign' ? (props.ownerName || store) : store
  return {
    sender,
    form,
    firstName: sampleOrder.value?.customer_first_name || 'ישראל',
    order: sampleOrder.value?.id ? String(sampleOrder.value.id) : '1001',
  }
})

const submitLabel = computed(() => {
  if (!draft.id) return 'שמירה והפעלה'
  return props.rule?.status === 'active' ? 'שמירה' : 'שמירה והפעלה מחדש'
})

const startsNote = computed(() => {
  if (!draft.id) return 'השליחה תתחיל מההזמנה הבאה שתגיע. הזמנות שכבר התקבלו לא יקבלו את הטופס.'
  if (props.rule?.status !== 'active') return 'השמירה תפעיל את השליחה מחדש, להזמנות חדשות בלבד.'
  return ''
})

function setMode(mode) {
  draft.mode = mode
  if (mode === 'sign') draft.send_sms = false
  needsStep.value = false
}

function toggleStatus(code) {
  draft.statuses = draft.statuses.includes(code)
    ? draft.statuses.filter((item) => item !== code)
    : [...draft.statuses, code]
}

function takenBy(key) {
  const entry = Object.entries(mapping).find(([, value]) => value === key)
  return entry ? entry[0] : null
}

function setMapping(fieldId, key) {
  if (key) mapping[fieldId] = key
  else delete mapping[fieldId]
}

function sampleValue(key) {
  if (!key) return ''
  const value = sampleOrder.value?.values?.[key]
  if (value === null || value === undefined || value === '') return '—'
  return String(value)
}

function applyMap(fieldMap) {
  for (const fieldId of Object.keys(mapping)) delete mapping[fieldId]
  for (const [key, fieldId] of Object.entries(fieldMap || {})) {
    if (fieldId) mapping[fieldId] = key
  }
}

function loadFieldsFor(formId) {
  if (!formId) return
  fieldsState.loading = true
  fieldsState.failed = false
  fieldsState.formId = formId
  props.loadFields(formId)
    .then((payload) => {
      if (fieldsState.formId !== formId) return
      fieldsState.list = payload?.fields || []
      const keepsRuleMapping = props.rule && (props.rule.form?.id ?? props.rule.form_id) === formId
      applyMap(keepsRuleMapping ? props.rule.field_map : suggestFieldMap(fieldsState.list))
    })
    .catch(() => {
      if (fieldsState.formId === formId) fieldsState.failed = true
    })
    .finally(() => {
      if (fieldsState.formId === formId) fieldsState.loading = false
    })
}

watch(() => draft.form_id, (formId) => {
  needsStep.value = false
  fieldsState.list = []
  applyMap({})
  loadFieldsFor(formId)
}, { immediate: true })

function validate() {
  if (!draft.form_id) return draft.mode === 'sign' ? 'בחרו מסמך.' : 'בחרו טופס.'
  const form = selectedForm.value
  if (draft.mode === 'fill' && form && (form.visibility !== 'public' || form.is_closed)) {
    return 'הטופס הזה לא פתוח למילוי. פרסמו אותו ב-Formy, או שלחו אותו לחתימה.'
  }
  if (!draft.statuses.length) return 'בחרו לפחות מצב הזמנה אחד.'
  if (draft.products.scope === 'some' && !draft.products.selection.length) {
    return 'בחרו לפחות מוצר אחד, או שלחו לכל ההזמנות.'
  }
  if (draft.mode === 'fill' && draft.send_sms && !props.smsAttestation && !attestChecked.value) {
    return 'כדי לשלוח SMS, אשרו שהלקוחות הסכימו לקבל מכם הודעות.'
  }
  if (fieldsState.loading) return 'רגע, עוד טוענים את שדות הטופס.'
  return null
}

function body(addRecipientStep) {
  const fieldMap = {}
  for (const [fieldId, key] of Object.entries(mapping)) fieldMap[key] = fieldId
  return ruleBody(
    { ...draft, field_map: fieldMap },
    productOptions.value,
    addRecipientStep ? { add_recipient_step: true } : {},
  )
}

function submit(addRecipientStep) {
  error.value = validate()
  if (error.value) return

  saving.value = true
  const attesting = draft.mode === 'fill' && draft.send_sms && !props.smsAttestation
  const ready = attesting ? props.attest() : Promise.resolve()

  ready
    .then(() => props.save(body(addRecipientStep), draft.id))
    .then((saved) => emit('saved', saved, { created: !draft.id }))
    .catch((failure) => {
      if (cashcowErrorCode(failure) === 'sign_needs_step') {
        needsStep.value = true
        nextTick(() => stepPanel.value?.focus())
        return
      }
      error.value = automationError(failure)
    })
    .finally(() => {
      saving.value = false
    })
}

function withdraw() {
  withdrawing.value = true
  props.withdrawAttestation()
    .then(() => {
      draft.send_sms = false
      attestChecked.value = false
    })
    .catch(() => {
      error.value = 'ביטול האישור לא הצליח. נסו שוב.'
    })
    .finally(() => {
      withdrawing.value = false
    })
}

onMounted(() => nextTick(() => heading.value?.focus()))
</script>
