<template>
  <section class="grid items-center gap-x-12 gap-y-10 py-4 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)]">
    <div class="max-w-[34rem]">
      <h1 class="text-balance text-[1.875rem] font-semibold leading-tight text-ink-950">
        טפסים וחתימה דיגיטלית, ישר מהחנות שלכם
      </h1>
      <p class="mt-3 text-pretty text-[0.9375rem] leading-relaxed text-ink-600">
        חברו את החנות ל-Formy, והלקוחות שלכם ימלאו טפסים באתר ויחתמו על מסמכים אחרי רכישה. בלי קוד ובלי העתקות: הכול קורה מכאן.
      </p>

      <ul class="mt-7 grid gap-5">
        <li
          v-for="item in outcomes"
          :key="item.title"
          class="flex items-start gap-3.5"
        >
          <span
            class="grid size-9 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-700 ring-1 ring-inset ring-brand-100"
            aria-hidden="true"
          >
            <UIcon
              :name="item.icon"
              class="size-5"
            />
          </span>
          <span>
            <span class="block text-[0.9375rem] font-semibold text-ink-900">{{ item.title }}</span>
            <span class="mt-0.5 block text-[0.8125rem] leading-relaxed text-ink-600">
              <template
                v-for="(part, index) in item.parts"
                :key="index"
              >
                <span
                  v-if="part.keep"
                  class="whitespace-nowrap"
                >{{ part.text }}</span>
                <template v-else>{{ part.text }}</template>
              </template>
            </span>
          </span>
        </li>
      </ul>

      <div
        class="mt-8 border-t border-ink-100 pt-6"
        aria-live="polite"
      >
        <template v-if="link.status.value === 'idle' || link.status.value === 'failed' || link.status.value === 'opening'">
          <UButton
            size="xl"
            color="primary"
            class="cc-press min-h-12 px-6"
            :loading="link.status.value === 'opening'"
            :disabled="link.status.value === 'opening'"
            @click="link.start()"
          >
            חיבור ל-Formy
          </UButton>
          <p class="mt-3 max-w-[32rem] text-[0.8125rem] leading-relaxed text-ink-600">
            יש לכם חשבון ב-Formy? תתחברו אליו. אין? ניצור אחד עם הפרטים של החנות. החיבור נעשה בחלון קטן שייפתח, ואפשר לנתק בכל רגע.
          </p>
          <p
            v-if="link.status.value === 'failed'"
            class="mt-3 flex items-start gap-2 text-[0.8125rem] text-red-700"
            role="alert"
          >
            <UIcon
              name="i-heroicons-exclamation-circle-20-solid"
              class="mt-0.5 size-4 shrink-0"
              aria-hidden="true"
            />
            {{ failureText }}
          </p>
        </template>

        <div
          v-else
          class="rounded-xl border border-brand-100 bg-brand-50/60 p-5"
          role="status"
        >
          <p class="flex items-center gap-2.5 text-[0.9375rem] font-semibold text-ink-900">
            <span
              v-if="link.status.value === 'waiting'"
              class="cc-waiting"
              aria-hidden="true"
            ><i /><i /><i /></span>
            <UIcon
              v-else
              :name="link.status.value === 'expired' ? 'i-heroicons-clock' : 'i-heroicons-arrow-top-right-on-square'"
              class="size-5 text-brand-700"
              aria-hidden="true"
            />
            {{ waitingTitle }}
          </p>

          <ol
            v-if="link.status.value === 'waiting'"
            class="mt-3 grid gap-1.5 ps-1 text-[0.8125rem] text-ink-700"
          >
            <li>1. מתחברים ל-Formy, או יוצרים חשבון חדש.</li>
            <li>2. בוחרים את סביבת העבודה שאליה החנות תתחבר.</li>
          </ol>
          <p
            v-else
            class="mt-2 text-[0.8125rem] leading-relaxed text-ink-700"
          >
            {{ waitingBody }}
          </p>

          <div
            v-if="link.status.value === 'blocked' && link.connectUrl.value"
            class="mt-3"
          >
            <label
              for="cc-connect-url"
              class="block text-[0.8125rem] text-ink-600"
            >אם גם זה לא עובד, העתיקו את הכתובת לדפדפן:</label>
            <div class="mt-1.5 flex items-stretch gap-2">
              <input
                id="cc-connect-url"
                :value="link.connectUrl.value"
                readonly
                dir="ltr"
                class="min-w-0 flex-1 rounded-lg border border-ink-200 bg-white px-3 py-2 font-mono text-[0.75rem] text-ink-700"
                @focus="$event.target.select()"
              >
              <UButton
                color="neutral"
                variant="outline"
                class="cc-press"
                :icon="copied ? 'i-heroicons-check-20-solid' : 'i-heroicons-clipboard-document'"
                @click="copyUrl"
              >
                {{ copied ? 'הועתק' : 'העתקה' }}
              </UButton>
            </div>
          </div>

          <div class="mt-4 flex flex-wrap items-center gap-2">
            <UButton
              v-if="link.status.value === 'expired'"
              color="primary"
              class="cc-press"
              @click="restart"
            >
              להתחיל שוב
            </UButton>
            <template v-else>
              <UButton
                v-if="link.connectUrl.value"
                :color="link.status.value === 'waiting' ? 'neutral' : 'primary'"
                :variant="link.status.value === 'waiting' ? 'outline' : 'solid'"
                class="cc-press"
                @click="link.reopen()"
              >
                {{ link.status.value === 'waiting' ? 'לא רואים את החלון? פתיחה שוב' : 'פתיחת החיבור בחלון חדש' }}
              </UButton>
              <UButton
                color="neutral"
                variant="ghost"
                class="cc-press"
                @click="link.cancel()"
              >
                ביטול
              </UButton>
            </template>
          </div>
        </div>
      </div>

      <p
        v-if="store"
        class="mt-8 text-[0.8125rem] text-ink-500"
      >
        החנות: <span class="font-medium text-ink-700">{{ store.name || 'ללא שם' }}</span>
        <template v-if="store.url">
          · <bdi dir="ltr">{{ hostOf(store.url) }}</bdi>
        </template>
      </p>
    </div>

    <CashCowStoreSketch
      class="mx-auto w-full max-w-[30rem]"
      mode="button"
      open
      :store-name="store?.name || ''"
      :store-url="store?.url || ''"
      form-title="הסכם שירות"
      caption="המחשה: כפתור צף בחנות שפותח טופס עם חתימה"
    />
  </section>
</template>

<script setup>
import { splitHebrewPrefixedLatin } from '~/lib/bidi'
import CashCowStoreSketch from './CashCowStoreSketch.vue'

const props = defineProps({
  store: { type: Object, default: null },
  link: { type: Object, required: true },
})

const keepParts = (text) => splitHebrewPrefixedLatin(text)

const outcomes = [
  {
    icon: 'i-heroicons-cursor-arrow-rays',
    title: 'טפסים באתר',
    parts: keepParts('כפתור צף, חלון קופץ או טופס בתוך העמוד — רק בעמודים שתבחרו.'),
  },
  {
    icon: 'i-heroicons-pencil-square',
    title: 'מסמך לחתימה אחרי רכישה',
    parts: keepParts('כשהזמנה מסומנת "שולם", הלקוח מקבל טופס עם פרטי ההזמנה, ממלא וחותם.'),
  },
  {
    icon: 'i-heroicons-document-check',
    title: 'הכול נשמר ב-Formy',
    parts: keepParts('תשובות, חתימות ו-PDF חתום, עם מעקב: נשלח, נפתח, נחתם.'),
  },
]

const failureText = computed(() => {
  const code = props.link.errorCode.value
  if (code === 'unavailable') return 'החיבור ל-Formy לא זמין כרגע. נסו שוב בעוד כמה דקות.'
  if (code === 'busy') return 'יותר מדי ניסיונות בבת אחת. חכו כמה שניות ונסו שוב.'
  return 'לא הצלחנו להתחיל את החיבור. בדקו את החיבור לאינטרנט ונסו שוב.'
})

const waitingTitle = computed(() => ({
  waiting: 'ממשיכים בחלון שנפתח',
  blocked: 'הדפדפן לא פתח את החלון',
  closed: 'החלון נסגר לפני שסיימתם',
  expired: 'עבר יותר מדי זמן',
}[props.link.status.value] || 'ממשיכים בחלון שנפתח'))

const waitingBody = computed(() => ({
  blocked: 'זה קורה כשהדפדפן חוסם חלונות קופצים. פתחו את החיבור בחלון חדש, ונחכה לכם כאן.',
  closed: 'אפשר לפתוח אותו שוב ולהמשיך מאיפה שעצרתם.',
  expired: 'מטעמי אבטחה, בקשת החיבור תקפה לרבע שעה. התחילו שוב.',
}[props.link.status.value] || ''))

const copied = ref(false)

function copyUrl() {
  const url = props.link.connectUrl.value
  if (!url) return
  navigator.clipboard?.writeText(url)
    .then(() => {
      copied.value = true
      setTimeout(() => { copied.value = false }, 2000)
    })
    .catch(() => {
      copied.value = false
    })
}

function restart() {
  props.link.cancel().then(() => props.link.start())
}

function hostOf(url) {
  try {
    return new URL(url).host
  } catch {
    return url
  }
}
</script>

<style scoped>
.cc-waiting {
  display: inline-flex;
  gap: 3px;
}

.cc-waiting i {
  width: 6px;
  height: 6px;
  border-radius: 999px;
  background: var(--color-brand-600);
  animation: cc-waiting 1.2s var(--ease-in-out) infinite;
}

.cc-waiting i:nth-child(2) {
  animation-delay: 0.15s;
}

.cc-waiting i:nth-child(3) {
  animation-delay: 0.3s;
}

@keyframes cc-waiting {
  0%, 80%, 100% {
    opacity: 0.25;
  }
  40% {
    opacity: 1;
  }
}

@media (prefers-reduced-motion: reduce) {
  .cc-waiting i {
    animation: none;
    opacity: 0.7;
  }
}
</style>
