<template>
  <div>
    <div class="flex flex-wrap items-center justify-between gap-3">
      <fieldset class="flex min-w-0 flex-wrap gap-2">
        <legend class="sr-only">
          אילו הזמנות להציג
        </legend>
        <label
          v-for="option in filterOptions"
          :key="option.value"
          class="flex min-h-10 cursor-pointer items-center gap-2 rounded-full border px-3.5 text-[0.8125rem] font-medium t-fast"
          :class="state.filter.value === option.value ? 'border-brand-500 bg-brand-50/60 text-ink-950' : 'border-ink-200 text-ink-700 hover:border-ink-300'"
        >
          <input
            type="radio"
            :name="filterName"
            :value="option.value"
            :checked="state.filter.value === option.value"
            class="size-4"
            @change="setFilter(option.value)"
          >
          {{ option.label }}
        </label>
      </fieldset>
      <UButton
        color="neutral"
        variant="ghost"
        size="sm"
        icon="i-heroicons-arrow-path-20-solid"
        class="cc-press"
        :disabled="state.loading.value"
        @click="state.load()"
      >
        רענון
      </UButton>
    </div>

    <div
      v-if="state.loading.value"
      class="mt-4 grid gap-2"
      aria-hidden="true"
    >
      <USkeleton class="h-32 w-full rounded-xl" />
      <USkeleton class="h-32 w-full rounded-xl" />
      <USkeleton class="h-32 w-full rounded-xl" />
    </div>

    <p
      v-else-if="state.failed.value"
      class="mt-4 flex items-start gap-2 text-[0.9375rem] text-ink-700"
      role="alert"
    >
      <UIcon
        name="i-heroicons-exclamation-triangle"
        class="mt-0.5 size-5 shrink-0 text-amber-700"
        aria-hidden="true"
      />
      <span>
        לא הצלחנו לטעון את הפעילות.
        <button
          type="button"
          class="font-medium text-brand-700 underline underline-offset-4"
          @click="state.load()"
        >לנסות שוב</button>
      </span>
    </p>

    <div
      v-else-if="!state.items.value.length"
      class="mt-4 rounded-2xl border border-dashed border-ink-200 bg-white px-6 py-8 text-center"
    >
      <UIcon
        :name="empty.icon"
        class="mx-auto size-8 text-ink-300"
        aria-hidden="true"
      />
      <p class="mt-3 text-[0.9375rem] font-semibold text-ink-900">
        {{ empty.title }}
      </p>
      <p class="mx-auto mt-1 max-w-[30rem] text-[0.9375rem] leading-relaxed text-ink-600">
        {{ empty.body }}
      </p>
      <UButton
        v-if="state.filter.value === 'all'"
        color="neutral"
        variant="outline"
        class="cc-press mt-5"
        @click="$emit('navigate', { tab: 'after-purchase' })"
      >
        לשליחות אחרי רכישה
      </UButton>
    </div>

    <template v-else>
      <ol
        class="mt-4 grid gap-2"
        aria-label="הזמנות ומה נשלח בעקבותיהן"
      >
        <li
          v-for="item in state.items.value"
          :key="item.id"
          class="min-w-0 rounded-xl border bg-white p-4"
          :class="item.status === 'failed' ? 'border-amber-300' : 'border-ink-200'"
        >
          <div class="flex flex-wrap items-start gap-x-4 gap-y-2">
            <div class="min-w-0 flex-1 basis-64">
              <p class="text-[0.9375rem] font-semibold text-ink-900">
                {{ item.order?.customer_name || 'לקוח ללא שם' }}
                <span class="font-normal text-ink-600">
                  <template v-if="item.order?.number">· הזמנה <bdi dir="ltr">#{{ item.order.number }}</bdi></template>
                  <template v-if="money(item)"> · <bdi dir="ltr">{{ money(item) }}</bdi></template>
                </span>
              </p>
              <p class="mt-0.5 break-words text-[0.8125rem] text-ink-600">
                {{ item.form?.title || 'טופס שנמחק' }} · {{ item.mode === 'sign' ? 'לחתימה' : 'למילוי' }}<template v-if="item.order?.ordered_at">
                  · הוזמן {{ agoOrWhen(item.order.ordered_at) }}
                </template>
              </p>
            </div>
            <span
              class="inline-flex shrink-0 items-center rounded-md px-2 py-1 text-[0.75rem] font-semibold ring-1 ring-inset"
              :class="BADGE_CLASSES[activityBadge(item).tone]"
            >
              {{ activityBadge(item).label }}
            </span>
          </div>

          <CashCowOrderTrail
            class="mt-4"
            :steps="item.steps || {}"
            :mode="item.mode || 'fill'"
            :status="item.status"
            :scheduled-for="item.scheduled_for"
            :label="`מה קרה עם הזמנה ${item.order?.number || ''}`"
          />

          <div
            v-if="item.reason_message"
            class="mt-4 flex flex-wrap items-start gap-x-3 gap-y-2 rounded-lg px-3 py-2.5 text-[0.8125rem]"
            :class="item.status === 'failed' ? 'bg-amber-50 text-amber-950' : 'bg-ink-50 text-ink-800'"
          >
            <UIcon
              :name="item.status === 'failed' ? 'i-heroicons-exclamation-triangle-20-solid' : 'i-heroicons-information-circle-20-solid'"
              class="mt-0.5 size-4 shrink-0"
              aria-hidden="true"
            />
            <p class="min-w-0 flex-1 basis-64 leading-relaxed">
              {{ item.reason_message }}
            </p>
            <UButton
              v-if="item.can_retry"
              size="xs"
              color="neutral"
              variant="outline"
              icon="i-heroicons-arrow-path-20-solid"
              class="cc-press"
              :loading="retryingId === item.id"
              :disabled="Boolean(retryingId)"
              @click="retry(item)"
            >
              לשלוח שוב
            </UButton>
          </div>

          <p
            v-if="errors[item.id]"
            class="mt-2 text-[0.8125rem] text-red-700"
            role="alert"
          >
            {{ errors[item.id] }}
          </p>

          <a
            v-if="(item.steps?.completed_at || item.steps?.completed_on_store) && item.responses_url"
            :href="item.responses_url"
            target="_blank"
            rel="noopener"
            class="mt-3 inline-flex items-center gap-1 text-[0.8125rem] font-medium text-brand-700 underline underline-offset-4"
          >
            {{ item.mode === 'sign' ? 'למסמך החתום ב-Formy' : 'לתשובה ב-Formy' }}<span class="sr-only"> (בלשונית חדשה)</span>
          </a>
        </li>
      </ol>

      <div
        v-if="state.hasMore.value"
        class="mt-4 flex justify-center"
      >
        <UButton
          color="neutral"
          variant="outline"
          class="cc-press"
          :loading="state.loadingMore.value"
          @click="state.loadMore()"
        >
          להציג עוד הזמנות
        </UButton>
      </div>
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
import CashCowOrderTrail from './CashCowOrderTrail.vue'
import { activityBadge, activityError, useCashCowActivity } from '~/composables/cashcow/useCashCowActivity'
import { formatMoney } from '~/composables/cashcow/useCashCowAutomations'
import { agoOrWhen } from '~/lib/cashcow/when'

const props = defineProps({
  app: { type: Object, required: true },
  active: { type: Boolean, default: true },
  // `{ filter, at }` from another tab's link; `at` makes a repeat request count.
  request: { type: Object, default: null },
})

const emit = defineEmits(['navigate', 'attention'])

const state = useCashCowActivity(props.app)
const filterName = useId()
const retryingId = ref(null)
const started = ref(false)
const errors = reactive({})
const announcement = ref('')

// Painted from the app's scales: the library's subtle primary badge sits just
// under 4.5:1 on its own tint.
const BADGE_CLASSES = {
  success: 'bg-green-50 text-green-800 ring-green-200',
  warning: 'bg-amber-50 text-amber-900 ring-amber-200',
  info: 'bg-brand-50 text-brand-800 ring-brand-200',
  neutral: 'bg-ink-100 text-ink-700 ring-ink-200',
}

const filterOptions = computed(() => [
  { value: 'all', label: 'הכול' },
  { value: 'waiting', label: 'ממתינים' },
  { value: 'done', label: 'הושלמו' },
  {
    value: 'attention',
    label: state.attention.value ? `דורשים טיפול (${state.attention.value})` : 'דורשים טיפול',
  },
])

const empty = computed(() => ({
  all: {
    icon: 'i-heroicons-inbox',
    title: 'עוד אין פעילות',
    body: 'כשתגיע הזמנה שמתאימה לאחת השליחות אחרי רכישה, תראו כאן מה נשלח ללקוח ומה הוא עשה עם זה.',
  },
  waiting: {
    icon: 'i-heroicons-clock',
    title: 'אין הזמנות שממתינות',
    body: 'כל מה שנשלח כבר מולא או נחתם, או שעוד לא נשלח שום דבר.',
  },
  done: {
    icon: 'i-heroicons-check-circle',
    title: 'עוד אף לקוח לא סיים',
    body: 'כשלקוח ימלא או יחתום, ההזמנה שלו תופיע כאן.',
  },
  attention: {
    icon: 'i-heroicons-face-smile',
    title: 'הכול תקין',
    body: 'אין הזמנות שדורשות טיפול.',
  },
}[state.filter.value] || {}))

function money(item) {
  return formatMoney(item.order?.total)
}

function setFilter(value) {
  if (value === state.filter.value) return
  state.load(value)
}

function retry(item) {
  retryingId.value = item.id
  delete errors[item.id]
  state.retry(item)
    .then(() => {
      announcement.value = `הזמנה ${item.order?.number || ''} נשלחת שוב.`
    })
    .catch((error) => {
      errors[item.id] = activityError(error)
      announcement.value = 'השליחה מחדש לא הצליחה.'
    })
    .finally(() => {
      retryingId.value = null
    })
}

function start() {
  started.value = true
  state.load(props.request?.filter || 'all')
}

watch(() => state.attention.value, (count) => emit('attention', count))

watch(() => props.request, (request) => {
  if (!request?.filter) return
  if (!started.value) start()
  else state.load(request.filter)
})

watch(() => props.active, (active) => {
  if (!active) return
  if (!started.value) start()
  else state.refresh()
})

function onFocus() {
  if (props.active && started.value) state.refresh()
}

onMounted(() => {
  // Loaded when first shown: most visits never open this tab.
  if (props.active) start()
  window.addEventListener('focus', onFocus)
})

onBeforeUnmount(() => window.removeEventListener('focus', onFocus))
</script>
