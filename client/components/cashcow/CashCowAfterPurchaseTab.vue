<template>
  <div>
    <div
      v-if="state.loading.value"
      class="grid gap-3"
      aria-hidden="true"
    >
      <USkeleton class="h-24 w-full rounded-xl" />
      <USkeleton class="h-24 w-full rounded-xl" />
    </div>

    <p
      v-else-if="state.failed.value"
      class="flex items-start gap-2 text-[0.9375rem] text-ink-700"
      role="alert"
    >
      <UIcon
        name="i-heroicons-exclamation-triangle"
        class="mt-0.5 size-5 shrink-0 text-amber-700"
        aria-hidden="true"
      />
      <span>
        לא הצלחנו לטעון את השליחות אחרי רכישה.
        <button
          type="button"
          class="font-medium text-brand-700 underline underline-offset-4"
          @click="state.load()"
        >לנסות שוב</button>
      </span>
    </p>

    <template v-else>
      <CashCowAutomationEditor
        v-if="editing"
        :key="editing.key"
        :rule="editing.rule"
        :forms="state.forms.value"
        :create-url="state.createUrl.value"
        :statuses="state.statuses.value"
        :order-keys="state.orderKeys.value"
        :plan="state.plan.value"
        :sms-attestation="state.smsAttestation.value"
        :recent="state.recent"
        :catalog="catalog"
        :store-name="app.store.value?.name || ''"
        :owner-name="app.connection.value?.linked_by || ''"
        :pricing-url="pricingUrl"
        :load-fields="state.fields"
        :save="state.save"
        :attest="state.attest"
        :withdraw-attestation="state.withdrawAttestation"
        @close="closeEditor"
        @saved="onSaved"
      />

      <template v-else>
        <div
          v-if="locked && !state.automations.value.length"
          class="grid items-center gap-8 rounded-2xl border border-ink-200 bg-white px-6 py-8 sm:px-8 lg:grid-cols-[minmax(0,1fr)_22rem]"
        >
          <div>
            <p class="inline-flex items-center gap-1.5 rounded-full bg-brand-50 px-3 py-1 text-[0.8125rem] font-medium text-brand-800 ring-1 ring-inset ring-brand-100">
              <UIcon
                name="i-heroicons-sparkles-20-solid"
                class="size-4"
                aria-hidden="true"
              />
              בחבילת לייט ומעלה
            </p>
            <h2 class="mt-3 text-[1.25rem] font-semibold text-ink-950">
              כל לקוח שמשלם מקבל לבד את הטופס שלו
            </h2>
            <p class="mt-2 max-w-[38rem] text-[0.9375rem] leading-relaxed text-ink-600">
              בוחרים טופס או הסכם פעם אחת. מאותו רגע, אחרי כל רכישה Formy שולח אותו ללקוח עם הפרטים מההזמנה כבר ממולאים, ומראה לכם כאן מי מילא ומי חתם.
            </p>
            <UButton
              size="lg"
              :to="pricingUrl"
              target="_blank"
              rel="noopener"
              trailing-icon="i-heroicons-arrow-top-right-on-square-20-solid"
              class="cc-press mt-6"
            >
              לשדרוג החבילה
              <span class="sr-only">(בלשונית חדשה)</span>
            </UButton>
            <p class="mt-3 text-[0.8125rem] text-ink-600">
              אחרי השדרוג חזרו לכאן, והאפשרות תיפתח מיד.
            </p>
          </div>
          <CashCowAfterPurchaseExample class="hidden lg:block" />
        </div>

        <div
          v-else-if="!state.automations.value.length"
          class="grid items-center gap-8 rounded-2xl border border-dashed border-ink-200 bg-white px-6 py-8 sm:px-8 lg:grid-cols-[minmax(0,1fr)_22rem]"
        >
          <div>
            <h2 class="text-[1.25rem] font-semibold text-ink-950">
              עוד לא נשלח שום דבר אחרי רכישה
            </h2>
            <p class="mt-2 max-w-[38rem] text-[0.9375rem] leading-relaxed text-ink-600">
              בחרו טופס או הסכם, ו-Formy ישלח אותו לכל לקוח שמשלם, עם הפרטים מההזמנה כבר ממולאים. כאן תראו מי פתח, מי מילא ומי חתם.
            </p>
            <ul class="mt-4 flex flex-wrap gap-2 text-[0.8125rem] text-ink-700">
              <li
                v-for="idea in ideas"
                :key="idea"
                class="rounded-full bg-ink-50 px-3 py-1.5"
              >
                {{ idea }}
              </li>
            </ul>
            <UButton
              size="lg"
              icon="i-heroicons-plus-20-solid"
              class="cc-press mt-6"
              @click="openEditor(null)"
            >
              הגדרת שליחה ראשונה
            </UButton>
          </div>
          <CashCowAfterPurchaseExample class="hidden lg:block" />
        </div>

        <div v-else>
          <div
            v-if="locked"
            class="mb-4 flex flex-wrap items-start gap-x-3 gap-y-2 rounded-xl bg-amber-50 px-4 py-3 text-[0.9375rem] text-amber-950"
          >
            <UIcon
              name="i-heroicons-pause-circle-20-solid"
              class="mt-0.5 size-5 shrink-0"
              aria-hidden="true"
            />
            <p class="min-w-0 flex-1 basis-72 leading-relaxed">
              החבילה כבר לא כוללת שליחה אחרי רכישה, ולכן לא יישלחו טפסים ללקוחות חדשים. אפשר לראות ולהסיר את השליחות, ולשדרג כדי להפעיל אותן שוב.
            </p>
            <UButton
              size="sm"
              :to="pricingUrl"
              target="_blank"
              rel="noopener"
              class="cc-press"
            >
              לשדרוג החבילה
              <span class="sr-only">(בלשונית חדשה)</span>
            </UButton>
          </div>

          <div class="flex flex-wrap items-center justify-between gap-3">
            <p class="text-[0.9375rem] text-ink-700">
              {{ summary }}
            </p>
            <UButton
              v-if="!locked"
              icon="i-heroicons-plus-20-solid"
              class="cc-press"
              :disabled="state.automations.value.length >= MAX_RULES"
              @click="openEditor(null)"
            >
              שליחה נוספת
            </UButton>
          </div>

          <ul
            class="mt-4 grid gap-2"
            aria-label="השליחות אחרי רכישה"
          >
            <li
              v-for="rule in state.automations.value"
              :key="rule.id"
              class="min-w-0 rounded-xl border border-ink-200 bg-white p-4"
            >
              <div class="flex flex-wrap items-start gap-x-4 gap-y-3">
                <span
                  class="grid size-10 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-700 ring-1 ring-inset ring-brand-100"
                  aria-hidden="true"
                >
                  <UIcon
                    :name="MODE_COPY[rule.mode]?.icon || 'i-heroicons-envelope'"
                    class="size-5"
                  />
                </span>
                <div class="min-w-0 flex-1 basis-64">
                  <p class="truncate text-[0.9375rem] font-semibold text-ink-900">
                    {{ rule.form?.title || 'טופס שנמחק' }}
                  </p>
                  <p class="mt-0.5 text-[0.8125rem] leading-relaxed text-ink-600">
                    {{ sentence(rule) }}
                  </p>
                  <p class="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[0.8125rem] text-ink-500">
                    <span>{{ stats(rule) }}</span>
                    <button
                      v-if="rule.last_30_days?.attention"
                      type="button"
                      class="inline-flex items-center gap-1 font-medium text-amber-800 underline underline-offset-4"
                      @click="$emit('navigate', { tab: 'activity', filter: 'attention' })"
                    >
                      <UIcon
                        name="i-heroicons-exclamation-triangle-16-solid"
                        class="size-4"
                        aria-hidden="true"
                      />
                      {{ rule.last_30_days.attention === 1 ? 'הזמנה אחת דורשת טיפול' : `${rule.last_30_days.attention} הזמנות דורשות טיפול` }}
                    </button>
                  </p>
                </div>
                <USwitch
                  :model-value="rule.status === 'active'"
                  :label="rule.status === 'active' ? 'פעילה' : 'מושהית'"
                  :loading="busyId === rule.id"
                  :disabled="busyId === rule.id || (rule.status !== 'active' && (locked || needsReview(rule)))"
                  @update:model-value="toggle(rule, $event)"
                />
                <div class="flex flex-wrap items-center gap-1">
                  <UButton
                    v-if="!locked"
                    color="neutral"
                    variant="ghost"
                    size="sm"
                    class="cc-press"
                    @click="openEditor(rule)"
                  >
                    עריכה
                  </UButton>
                  <UButton
                    v-if="!locked"
                    color="neutral"
                    variant="ghost"
                    size="sm"
                    class="cc-press"
                    :loading="sampleId === rule.id"
                    :disabled="Boolean(sampleId)"
                    @click="sendSample(rule)"
                  >
                    שליחת דוגמה אליי
                  </UButton>
                  <UButton
                    color="error"
                    variant="ghost"
                    size="sm"
                    class="cc-press text-red-700 hover:text-red-800"
                    @click="confirmingId = rule.id"
                  >
                    הסרה
                  </UButton>
                </div>
              </div>

              <div
                v-if="rule.status === 'paused' && rule.pause_message && !locked"
                class="mt-3 flex flex-wrap items-start gap-x-3 gap-y-2 rounded-lg bg-amber-50 px-3 py-2.5 text-[0.8125rem] text-amber-900"
              >
                <UIcon
                  name="i-heroicons-pause-circle-20-solid"
                  class="mt-0.5 size-4 shrink-0"
                  aria-hidden="true"
                />
                <p class="min-w-0 flex-1 basis-64 leading-relaxed">
                  {{ rule.pause_message }}
                </p>
                <UButton
                  size="xs"
                  color="neutral"
                  variant="outline"
                  class="cc-press"
                  :loading="busyId === rule.id"
                  @click="needsReview(rule) ? openEditor(rule) : toggle(rule, true)"
                >
                  {{ needsReview(rule) ? 'בדיקה והפעלה' : 'הפעלה מחדש' }}
                </UButton>
              </div>

              <p
                v-if="notes[rule.id]"
                class="mt-3 flex items-start gap-2 rounded-lg px-3 py-2 text-[0.8125rem]"
                :class="notes[rule.id].tone === 'error' ? 'bg-red-50 text-red-800' : 'bg-green-50 text-green-900'"
              >
                <UIcon
                  :name="notes[rule.id].tone === 'error' ? 'i-heroicons-exclamation-circle-20-solid' : 'i-heroicons-check-circle-20-solid'"
                  class="mt-0.5 size-4 shrink-0"
                  aria-hidden="true"
                />
                <span>
                  {{ notes[rule.id].text }}<bdi
                    v-if="notes[rule.id].email"
                    dir="ltr"
                  >{{ notes[rule.id].email }}</bdi>{{ notes[rule.id].after || '' }}
                </span>
              </p>

              <div
                v-if="confirmingId === rule.id"
                class="mt-3 flex flex-wrap items-center gap-3 rounded-lg border border-red-200 bg-red-50/50 px-3.5 py-3"
              >
                <p class="text-[0.9375rem] text-ink-900">
                  להסיר את השליחה? לקוחות חדשים לא יקבלו את הטופס. מה שכבר נשלח, והתשובות, נשארים ב-Formy.
                </p>
                <div class="flex gap-2">
                  <UButton
                    color="error"
                    size="sm"
                    class="cc-press bg-red-700 hover:bg-red-800"
                    :loading="busyId === rule.id"
                    @click="remove(rule)"
                  >
                    הסרה
                  </UButton>
                  <UButton
                    color="neutral"
                    variant="ghost"
                    size="sm"
                    class="cc-press"
                    @click="confirmingId = null"
                  >
                    ביטול
                  </UButton>
                </div>
              </div>
            </li>
          </ul>

          <p
            v-if="state.automations.value.length >= MAX_RULES"
            class="mt-3 text-[0.8125rem] text-ink-600"
          >
            אפשר להגדיר עד {{ MAX_RULES }} שליחות. כדי להוסיף חדשה, הסירו אחת שכבר לא צריך.
          </p>
        </div>
      </template>
    </template>

    <p
      class="sr-only"
      role="status"
      aria-live="polite"
    >
      {{ announcement }}
    </p>
  </div>
</template>

<script setup>
import CashCowAutomationEditor from './CashCowAutomationEditor.vue'
import CashCowAfterPurchaseExample from './CashCowAfterPurchaseExample.vue'
import { cashcowErrorCode } from '~/composables/cashcow/useCashCowApp'
import {
  DELAY_OPTIONS,
  MODE_COPY,
  automationError,
  describeProducts,
  describeStatuses,
  useCashCowAutomations,
} from '~/composables/cashcow/useCashCowAutomations'

const props = defineProps({
  app: { type: Object, required: true },
  active: { type: Boolean, default: true },
})

defineEmits(['navigate'])

const MAX_RULES = 10

const state = useCashCowAutomations(props.app)
const config = useRuntimeConfig()
const editing = ref(null)
const started = ref(false)
const busyId = ref(null)
const sampleId = ref(null)
const confirmingId = ref(null)
const announcement = ref('')
const notes = reactive({})
const catalog = reactive({ products: [], available: false, loading: false, loaded: false })

const ideas = ['הסכם שירות לחתימה', 'הצהרת בריאות לפני סדנה', 'פרטים להזמנה בהתאמה אישית', 'טופס החזרה או החלפה']

const pricingUrl = computed(() => `${(config.public.appUrl || '').replace(/\/$/, '')}/pricing?utm_source=cashcow&utm_medium=app_market`)

const locked = computed(() => !state.plan.value.after_purchase)

const summary = computed(() => {
  const active = state.automations.value.filter((rule) => rule.status === 'active').length
  if (!active) return 'אף שליחה לא פעילה כרגע.'
  return active === 1 ? 'שליחה אחת פעילה.' : `${active} שליחות פעילות.`
})

function sentence(rule) {
  const what = rule.mode === 'sign' ? 'לחתימה' : 'למילוי'
  const delay = DELAY_OPTIONS.find((option) => option.value === Number(rule.delay_minutes))?.sentence || 'מיד'
  const channel = rule.send_sms ? 'במייל וב-SMS' : 'במייל'
  const statuses = describeStatuses(rule.statuses, state.statuses.value)
  return `נשלח ללקוח ${what}, ${delay}, ${channel} · ${describeProducts(rule.product_filter)} במצב ${statuses}`
}

function stats(rule) {
  const sent = rule.last_30_days?.sent || 0
  if (!sent) return 'עוד לא נשלח ב-30 הימים האחרונים'
  return sent === 1 ? 'נשלח ללקוח אחד ב-30 הימים האחרונים' : `נשלח ל-${sent} לקוחות ב-30 הימים האחרונים`
}

/** Paused because the form itself moved on: the merchant looks before it sends again. */
function needsReview(rule) {
  return ['form_changed', 'mapping_broken'].includes(rule.pause_reason)
}

function loadCatalog() {
  if (catalog.loaded || catalog.loading) return
  catalog.loading = true
  state.products()
    .then((payload) => {
      catalog.products = payload?.products || []
      catalog.available = Boolean(payload?.available)
      catalog.loaded = true
    })
    .finally(() => {
      catalog.loading = false
    })
}

function openEditor(rule) {
  confirmingId.value = null
  editing.value = { key: `${rule?.id || 'new'}-${Date.now()}`, rule }
  loadCatalog()
  state.loadRecent()
}

function closeEditor() {
  editing.value = null
}

function onSaved(saved, { created }) {
  editing.value = null
  notes[saved.id] = created
    ? { tone: 'ok', text: 'השליחה פעילה ותתחיל מההזמנה הבאה. כדאי לשלוח לעצמכם דוגמה ולראות מה הלקוח יקבל.' }
    : { tone: 'ok', text: 'השינויים נשמרו.' }
  announcement.value = created ? 'השליחה נשמרה והופעלה.' : 'השינויים נשמרו.'
}

function toggle(rule, on) {
  busyId.value = rule.id
  delete notes[rule.id]
  const request = on ? state.resume(rule) : state.pause(rule)
  request
    .then((saved) => {
      announcement.value = saved.status === 'active' ? 'השליחה הופעלה, להזמנות חדשות.' : 'השליחה הושהתה.'
    })
    .catch((error) => {
      notes[rule.id] = { tone: 'error', text: automationError(error) }
      announcement.value = 'השינוי לא נשמר.'
    })
    .finally(() => {
      busyId.value = null
    })
}

function remove(rule) {
  busyId.value = rule.id
  state.remove(rule)
    .then(() => {
      confirmingId.value = null
      announcement.value = 'השליחה הוסרה.'
    })
    .catch(() => {
      notes[rule.id] = { tone: 'error', text: 'ההסרה לא הצליחה. נסו שוב.' }
      announcement.value = 'ההסרה לא הצליחה.'
    })
    .finally(() => {
      busyId.value = null
    })
}

function sendSample(rule) {
  sampleId.value = rule.id
  delete notes[rule.id]
  state.sendSample(rule)
    .then((payload) => {
      notes[rule.id] = payload?.sent_to
        ? { tone: 'ok', text: 'שלחנו דוגמה אל ', email: payload.sent_to, after: '. היא אמורה להגיע תוך דקה.' }
        : { tone: 'ok', text: 'שלחנו דוגמה. היא אמורה להגיע תוך דקה.' }
      announcement.value = 'הדוגמה נשלחה.'
    })
    .catch((error) => {
      notes[rule.id] = {
        tone: 'error',
        text: cashcowErrorCode(error) === 'busy'
          ? 'שלחתם כמה דוגמאות ברצף. נסו שוב בעוד שעה.'
          : automationError(error),
      }
      announcement.value = 'הדוגמה לא נשלחה.'
    })
    .finally(() => {
      sampleId.value = null
    })
}

function start() {
  started.value = true
  state.load()
}

function onFocus() {
  if (!started.value) return
  if (editing.value) state.refreshForms()
  else if (props.active && !state.loading.value) state.refresh()
}

watch(() => props.active, (active) => {
  if (!active) return
  if (!started.value) start()
  else if (!state.loading.value && !editing.value) state.refresh()
})

onMounted(() => {
  // Loaded when first shown: most visits never open this tab.
  if (props.active) start()
  window.addEventListener('focus', onFocus)
})

onBeforeUnmount(() => window.removeEventListener('focus', onFocus))
</script>
