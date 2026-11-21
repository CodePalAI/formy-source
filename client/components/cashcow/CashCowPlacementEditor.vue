<template>
  <form
    class="rounded-2xl border border-ink-200 bg-white"
    :aria-labelledby="titleId"
    novalidate
    @submit.prevent="submit('active')"
  >
    <header class="flex items-center justify-between gap-3 border-b border-ink-100 px-5 py-4 sm:px-6">
      <h2
        :id="titleId"
        ref="heading"
        class="text-[1.25rem] font-semibold text-ink-950"
        tabindex="-1"
      >
        {{ draft.id ? 'עריכת טופס בחנות' : 'טופס חדש בחנות' }}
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
      <div class="grid content-start gap-9">
        <section :aria-labelledby="`${titleId}-form`">
          <h3
            :id="`${titleId}-form`"
            class="text-[0.9375rem] font-semibold text-ink-950"
          >
            איזה טופס?
          </h3>
          <CashCowFormPicker
            v-model="draft.form_id"
            class="mt-3"
            :forms="forms"
            :create-url="createUrl"
          />
        </section>

        <fieldset>
          <legend class="text-[0.9375rem] font-semibold text-ink-950">
            איך הוא יופיע?
          </legend>
          <div class="mt-3 grid gap-2 sm:grid-cols-3">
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
        </fieldset>

        <section :aria-labelledby="`${titleId}-where`">
          <h3
            :id="`${titleId}-where`"
            class="text-[0.9375rem] font-semibold text-ink-950"
          >
            באילו עמודים?
          </h3>

          <div
            v-if="draft.mode !== 'inline'"
            class="mt-3 flex flex-wrap gap-2"
            role="radiogroup"
            :aria-labelledby="`${titleId}-where`"
          >
            <label
              v-for="option in scopeOptions"
              :key="option.value"
              class="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-xl border px-3.5 text-[0.9375rem] t-fast"
              :class="draft.pages.scope === option.value ? 'border-brand-500 bg-brand-50/60 text-ink-950' : 'border-ink-200 text-ink-800 hover:border-ink-300'"
            >
              <input
                v-model="draft.pages.scope"
                type="radio"
                :value="option.value"
                class="size-4"
              >
              {{ option.label }}
            </label>
          </div>
          <p
            v-else
            class="mt-1 text-[0.8125rem] text-ink-600"
          >
            טופס בתוך העמוד יושב במקום קבוע: מתחת לתיאור המוצר, בסוף דף התוכן, או בעמוד התודה.
          </p>

          <fieldset
            v-if="draft.pages.scope === 'some' || draft.mode === 'inline'"
            class="mt-4 grid gap-3"
          >
            <legend class="sr-only">
              סוגי העמודים
            </legend>

            <label
              v-if="draft.mode !== 'inline'"
              class="flex min-h-11 items-center gap-3 text-[0.9375rem] text-ink-800"
            >
              <input
                v-model="draft.pages.home"
                type="checkbox"
                class="size-4"
              >
              דף הבית
            </label>

            <div>
              <label class="flex min-h-11 items-center gap-3 text-[0.9375rem] text-ink-800">
                <input
                  v-model="draft.pages.products.enabled"
                  type="checkbox"
                  class="size-4"
                >
                עמודי מוצר
              </label>
              <div
                v-if="draft.pages.products.enabled"
                class="ms-7 mt-1"
              >
                <CashCowProductPicker
                  v-model="draft.pages.products.ids"
                  :products="catalog.products"
                  :available="catalog.available"
                  :loading="catalog.loading"
                />
                <p class="mt-1.5 text-[0.8125rem] text-ink-600">
                  בלי בחירה, הטופס יופיע בכל עמודי המוצר.
                </p>
              </div>
            </div>

            <label
              v-if="draft.mode !== 'inline'"
              class="flex min-h-11 items-center gap-3 text-[0.9375rem] text-ink-800"
            >
              <input
                v-model="draft.pages.categories.enabled"
                type="checkbox"
                class="size-4"
              >
              עמודי קטגוריה
            </label>

            <div>
              <label class="flex min-h-11 items-center gap-3 text-[0.9375rem] text-ink-800">
                <input
                  v-model="draft.pages.content.enabled"
                  type="checkbox"
                  class="size-4"
                >
                דפי תוכן
              </label>
              <div
                v-if="draft.pages.content.enabled"
                class="ms-7 mt-1"
              >
                <label
                  :for="`${titleId}-paths`"
                  class="block text-[0.8125rem] text-ink-700"
                >
                  רק בדפים מסוימים? הדביקו את הכתובות שלהם, אחת בכל שורה. בלי כתובות, הטופס יופיע בכל דפי התוכן.
                </label>
                <textarea
                  :id="`${titleId}-paths`"
                  v-model="pathsText"
                  rows="3"
                  dir="ltr"
                  placeholder="https://www.your-store.co.il/page/about"
                  class="mt-1.5 w-full rounded-lg border border-ink-200 px-3 py-2 text-[0.8125rem] text-ink-800 placeholder:text-ink-400 focus:border-brand-500"
                />
              </div>
            </div>

            <label class="flex min-h-11 items-center gap-3 text-[0.9375rem] text-ink-800">
              <input
                v-model="draft.pages.thank_you"
                type="checkbox"
                class="size-4"
              >
              עמוד התודה אחרי הזמנה
            </label>
          </fieldset>
          <p class="mt-3 text-[0.8125rem] text-ink-600">
            בעמוד התשלום עצמו הטופס לא יופיע אף פעם, כדי לא להפריע לקנייה.
          </p>

          <div
            v-if="draft.pages.thank_you && prefillFields.length"
            class="mt-5 rounded-xl bg-surface-muted p-4"
          >
            <p class="text-[0.9375rem] font-medium text-ink-900">
              פרטי ההזמנה בטופס <span class="font-normal text-ink-600">(לא חובה)</span>
            </p>
            <p class="mt-1 text-[0.8125rem] text-ink-600">
              בעמוד התודה, נמלא את השדות האלה מההזמנה שהלקוח בדיוק סיים.
            </p>
            <div class="mt-3 grid gap-3 sm:grid-cols-3">
              <label
                v-for="item in prefillTargets"
                :key="item.key"
                class="grid gap-1 text-[0.8125rem] text-ink-700"
              >
                {{ item.label }}
                <select
                  v-model="draft.prefill[item.key]"
                  class="min-h-10 rounded-lg border border-ink-200 bg-white px-2.5 text-[0.9375rem] text-ink-900"
                >
                  <option :value="undefined">
                    בלי
                  </option>
                  <option
                    v-for="field in prefillFields"
                    :key="field.id"
                    :value="field.id"
                  >
                    {{ field.name || 'שדה ללא שם' }}
                  </option>
                </select>
              </label>
            </div>
          </div>
        </section>

        <section
          v-if="draft.mode === 'button'"
          :aria-labelledby="`${titleId}-look`"
        >
          <h3
            :id="`${titleId}-look`"
            class="text-[0.9375rem] font-semibold text-ink-950"
          >
            איך הכפתור ייראה?
          </h3>
          <div class="mt-3 grid gap-4 sm:grid-cols-2">
            <label class="grid gap-1.5 text-[0.8125rem] text-ink-700">
              הטקסט על הכפתור
              <UInput
                v-model="draft.appearance.label"
                :dir="fieldDir(draft.appearance.label)"
                :maxlength="30"
                size="lg"
              />
              <span class="text-ink-500">{{ draft.appearance.label.length }}/30</span>
            </label>
            <fieldset class="grid gap-1.5">
              <legend class="text-[0.8125rem] text-ink-700">
                בצד של המסך
              </legend>
              <SegmentedControl
                v-model="draft.appearance.side"
                :options="sideOptions"
                aria-label="צד המסך"
                full-width
              />
              <span class="text-[0.8125rem] text-ink-500">אם יש בחנות כפתור וואטסאפ באותו צד, נציב את הכפתור מעליו.</span>
            </fieldset>
          </div>
          <fieldset class="mt-4">
            <legend class="text-[0.8125rem] text-ink-700">
              צבע
            </legend>
            <div class="mt-1.5 flex flex-wrap items-center gap-2">
              <label
                class="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-xl border px-3.5 text-[0.9375rem] t-fast"
                :class="draft.appearance.color === 'store' ? 'border-brand-500 bg-brand-50/60' : 'border-ink-200 hover:border-ink-300'"
              >
                <input
                  type="radio"
                  :checked="draft.appearance.color === 'store'"
                  class="size-4"
                  @change="draft.appearance.color = 'store'"
                >
                הצבע של החנות
              </label>
              <label
                class="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-xl border px-3.5 text-[0.9375rem] t-fast"
                :class="draft.appearance.color !== 'store' ? 'border-brand-500 bg-brand-50/60' : 'border-ink-200 hover:border-ink-300'"
              >
                <input
                  type="radio"
                  :checked="draft.appearance.color !== 'store'"
                  class="size-4"
                  @change="draft.appearance.color = customColor"
                >
                צבע אחר
                <input
                  v-model="customColor"
                  type="color"
                  aria-label="בחירת צבע"
                  class="size-7 cursor-pointer rounded-md border border-ink-200 bg-white p-0.5"
                  @input="draft.appearance.color = customColor"
                >
              </label>
            </div>
          </fieldset>
        </section>

        <section
          v-if="draft.mode === 'popup'"
          :aria-labelledby="`${titleId}-when`"
        >
          <h3
            :id="`${titleId}-when`"
            class="text-[0.9375rem] font-semibold text-ink-950"
          >
            מתי החלון ייפתח?
          </h3>
          <div class="mt-3 grid gap-2">
            <label class="flex min-h-11 flex-wrap items-center gap-2.5 text-[0.9375rem] text-ink-800">
              <input
                v-model="draft.trigger.kind"
                type="radio"
                value="delay"
                class="size-4"
              >
              אחרי
              <input
                v-model.number="draft.trigger.seconds"
                type="number"
                dir="ltr"
                min="0"
                max="120"
                aria-label="מספר שניות"
                class="h-9 w-16 rounded-lg border border-ink-200 px-2 text-center"
                @focus="draft.trigger.kind = 'delay'"
              >
              שניות בעמוד
            </label>
            <label class="flex min-h-11 flex-wrap items-center gap-2.5 text-[0.9375rem] text-ink-800">
              <input
                v-model="draft.trigger.kind"
                type="radio"
                value="scroll"
                class="size-4"
              >
              אחרי גלילה של
              <input
                v-model.number="draft.trigger.percent"
                type="number"
                dir="ltr"
                min="10"
                max="100"
                step="10"
                aria-label="אחוז גלילה"
                class="h-9 w-16 rounded-lg border border-ink-200 px-2 text-center"
                @focus="draft.trigger.kind = 'scroll'"
              >
              אחוז מהעמוד
            </label>
            <label class="flex min-h-11 items-center gap-2.5 text-[0.9375rem] text-ink-800">
              <input
                v-model="draft.trigger.kind"
                type="radio"
                value="exit"
                class="size-4"
              >
              כשהגולש עומד לצאת מהאתר (במחשב בלבד)
            </label>
          </div>

          <h4 class="mt-5 text-[0.8125rem] font-medium text-ink-700">
            כמה פעמים?
          </h4>
          <div class="mt-1.5 grid gap-2">
            <label class="flex min-h-11 items-center gap-2.5 text-[0.9375rem] text-ink-800">
              <input
                v-model="draft.frequency.kind"
                type="radio"
                value="session"
                class="size-4"
              >
              פעם אחת בכל ביקור
            </label>
            <label class="flex min-h-11 flex-wrap items-center gap-2.5 text-[0.9375rem] text-ink-800">
              <input
                v-model="draft.frequency.kind"
                type="radio"
                value="days"
                class="size-4"
              >
              לכל היותר פעם ב-
              <input
                v-model.number="draft.frequency.days"
                type="number"
                dir="ltr"
                min="1"
                max="90"
                aria-label="מספר ימים"
                class="h-9 w-16 rounded-lg border border-ink-200 px-2 text-center"
                @focus="draft.frequency.kind = 'days'"
              >
              ימים
            </label>
          </div>
          <p class="mt-2 text-[0.8125rem] text-ink-600">
            מי שכבר מילא את הטופס לא יראה את החלון שוב.
          </p>
        </section>
      </div>

      <aside
        class="lg:border-s lg:border-ink-100 lg:ps-8"
        aria-label="תצוגה מקדימה"
      >
        <div class="flex items-center justify-between gap-3">
          <p class="text-[0.9375rem] font-semibold text-ink-950">
            תצוגה מקדימה
          </p>
          <SegmentedControl
            v-model="device"
            :options="deviceOptions"
            aria-label="מסך התצוגה המקדימה"
            size="sm"
          />
        </div>
        <CashCowStoreSketch
          class="mt-4"
          :device="device"
          :mode="sketchMode"
          :side="draft.appearance.side"
          :label="draft.appearance.label"
          :color="draft.appearance.color === 'store' ? '' : draft.appearance.color"
          :open="draft.mode !== 'inline'"
          :store-name="storeName"
          :store-url="storeUrl"
          :form-title="selectedForm?.title || ''"
          caption="המחשה. אחרי השמירה אפשר לראות את הטופס בחנות עצמה."
        />
      </aside>
    </div>

    <footer class="flex flex-wrap items-center gap-2 border-t border-ink-100 px-5 py-4 sm:px-6">
      <UButton
        type="submit"
        size="lg"
        class="cc-press"
        :loading="saving === 'active'"
        :disabled="Boolean(saving)"
      >
        {{ draft.id ? 'שמירה' : 'הוספה לחנות' }}
      </UButton>
      <UButton
        size="lg"
        color="neutral"
        variant="outline"
        class="cc-press"
        :loading="saving === 'paused'"
        :disabled="Boolean(saving)"
        @click="submit('paused')"
      >
        {{ draft.status === 'paused' && draft.id ? 'שמירה בלי להציג' : 'שמירה בלי להציג עדיין' }}
      </UButton>
      <UButton
        size="lg"
        color="neutral"
        variant="ghost"
        class="cc-press"
        :disabled="Boolean(saving)"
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
    </footer>
  </form>
</template>

<script setup>
import CashCowFormPicker from './CashCowFormPicker.vue'
import CashCowProductPicker from './CashCowProductPicker.vue'
import CashCowStoreSketch from './CashCowStoreSketch.vue'
import { MODE_COPY, blankDraft, draftFrom, placementError } from '~/composables/cashcow/useCashCowPlacements'
import { fieldDir } from '~/lib/bidi.js'

const props = defineProps({
  placement: { type: Object, default: null },
  forms: { type: Array, default: () => [] },
  createUrl: { type: String, default: null },
  storeName: { type: String, default: '' },
  storeUrl: { type: String, default: '' },
  catalog: { type: Object, required: true },
  loadFields: { type: Function, required: true },
  save: { type: Function, required: true },
})

const emit = defineEmits(['close', 'saved'])

const titleId = useId()
const heading = ref(null)
const draft = reactive(props.placement ? draftFrom(props.placement) : blankDraft())
const device = ref('desktop')
const saving = ref(null)
const error = ref(null)
const fields = ref([])
const customColor = ref(/^#[0-9a-f]{6}$/i.test(draft.appearance.color) ? draft.appearance.color : '#1e4fd0')
const pathsText = ref((draft.pages.content.paths || []).join('\n'))

const scopeOptions = [
  { value: 'all', label: 'בכל האתר' },
  { value: 'some', label: 'רק בעמודים שאבחר' },
]
const sideOptions = [
  { value: 'end', label: 'שמאל' },
  { value: 'start', label: 'ימין' },
]
const deviceOptions = [
  { value: 'desktop', label: 'מחשב', icon: 'i-heroicons-computer-desktop-20-solid' },
  { value: 'mobile', label: 'נייד', icon: 'i-heroicons-device-phone-mobile-20-solid' },
]
const prefillTargets = [
  { key: 'order_id', label: 'מספר ההזמנה' },
  { key: 'total', label: 'הסכום' },
  { key: 'products', label: 'המוצרים' },
]

const selectedForm = computed(() => props.forms.find((form) => form.id === draft.form_id) || null)
const prefillFields = computed(() => fields.value.filter((field) => field.prefillable))
const sketchMode = computed(() => (draft.mode === 'inline' && draft.pages.thank_you ? 'thank_you' : draft.mode))

watch(() => [draft.form_id, draft.pages.thank_you], ([formId, thankYou]) => {
  if (!formId || !thankYou) return
  props.loadFields(formId)
    .then((payload) => {
      fields.value = payload?.fields || []
    })
    .catch(() => {
      fields.value = []
    })
}, { immediate: true })

function setMode(mode) {
  draft.mode = mode
  if (mode === 'inline') draft.pages.scope = 'some'
}

function validate() {
  if (!draft.form_id) return 'בחרו טופס.'
  const pages = draft.pages
  if (draft.mode === 'inline' && !pages.products.enabled && !pages.content.enabled && !pages.thank_you) {
    return 'בחרו איפה הטופס יופיע: עמודי מוצר, דפי תוכן או עמוד התודה.'
  }
  if (draft.mode !== 'inline' && pages.scope === 'some'
    && !pages.home && !pages.products.enabled && !pages.categories.enabled && !pages.content.enabled && !pages.thank_you) {
    return 'בחרו לפחות סוג עמוד אחד.'
  }
  return null
}

function submit(status) {
  error.value = validate()
  if (error.value) return

  draft.pages.content.paths = pathsText.value.split(/\n+/).map((line) => line.trim()).filter(Boolean)
  saving.value = status
  props.save({ ...draft, status })
    .then((saved) => emit('saved', saved))
    .catch((failure) => {
      error.value = placementError(failure)
    })
    .finally(() => {
      saving.value = null
    })
}

onMounted(() => nextTick(() => heading.value?.focus()))
</script>
