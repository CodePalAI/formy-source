<template>
  <section
    class="mx-auto flex max-w-[34rem] flex-col items-center py-14 text-center"
    role="alert"
  >
    <span
      class="grid size-12 place-items-center rounded-xl"
      :class="copy.tone === 'warning' ? 'bg-amber-50 text-amber-800' : 'bg-brand-50 text-brand-700'"
      aria-hidden="true"
    >
      <UIcon
        :name="copy.icon"
        class="size-6"
      />
    </span>
    <h1 class="mt-5 text-balance text-[1.25rem] font-semibold leading-snug text-ink-950">
      {{ copy.title }}
    </h1>
    <p class="mt-2 text-pretty text-[0.9375rem] leading-relaxed text-ink-600">
      {{ copy.body }}
    </p>
    <p
      v-if="copy.path"
      class="mt-4 inline-flex flex-wrap items-center justify-center gap-1.5 text-[0.8125rem] text-ink-700"
    >
      <span class="rounded-md bg-ink-50 px-2 py-1 font-medium">ניהול החנות</span>
      <UIcon
        name="i-heroicons-chevron-left-20-solid"
        class="size-4 text-ink-400"
        aria-hidden="true"
      />
      <span class="rounded-md bg-ink-50 px-2 py-1 font-medium">תוספות</span>
      <UIcon
        name="i-heroicons-chevron-left-20-solid"
        class="size-4 text-ink-400"
        aria-hidden="true"
      />
      <span class="rounded-md bg-ink-50 px-2 py-1 font-medium">Formy</span>
    </p>
    <div
      v-if="copy.action"
      class="mt-6"
    >
      <UButton
        size="lg"
        color="primary"
        class="cc-press"
        @click="act"
      >
        {{ copy.action }}
      </UButton>
    </div>
  </section>
</template>

<script setup>
const props = defineProps({
  code: { type: String, default: null },
})

const emit = defineEmits(['retry'])

const REOPEN = 'reopen'
const RETRY = 'retry'

const COPY = {
  launch_missing: {
    icon: 'i-heroicons-building-storefront',
    title: 'פתחו את Formy מתוך קאשקאו',
    body: 'הדף הזה עובד מתוך ניהול החנות שלכם בקאשקאו, שם מזהים את החנות בצורה מאובטחת.',
    path: true,
  },
  launch_invalid: {
    icon: 'i-heroicons-shield-exclamation',
    title: 'לא הצלחנו לזהות את החנות',
    body: 'סגרו את הדף ופתחו את Formy שוב מתוך ניהול החנות בקאשקאו.',
    path: true,
    tone: 'warning',
  },
  session_expired: {
    icon: 'i-heroicons-clock',
    title: 'עבר זמן מאז שפתחתם את הדף',
    body: 'כדי להמשיך, פתחו את Formy שוב מתוך ניהול החנות. ההגדרות שלכם שמורות.',
    action: 'פתיחה מחדש',
    kind: REOPEN,
  },
  access_refused: {
    icon: 'i-heroicons-key',
    title: 'קאשקאו לא אישרה גישה לחנות',
    body: 'פתחו את Formy שוב מתוך ניהול החנות. אם הסרתם את האפליקציה, התקינו אותה מחדש מאזור התוספות.',
    path: true,
    tone: 'warning',
  },
  unavailable: {
    icon: 'i-heroicons-wrench-screwdriver',
    title: 'החיבור ל-Formy לא זמין כרגע',
    body: 'אנחנו עובדים על זה. נסו שוב בעוד כמה דקות.',
    action: 'לנסות שוב',
    kind: REOPEN,
    tone: 'warning',
  },
  cashcow_unreachable: {
    icon: 'i-heroicons-signal-slash',
    title: 'קאשקאו לא ענתה לנו כרגע',
    body: 'זה קורה לפעמים לכמה רגעים. נסו לפתוח את Formy שוב בעוד כמה דקות.',
    action: 'פתיחה מחדש',
    kind: REOPEN,
    tone: 'warning',
  },
  busy: {
    icon: 'i-heroicons-hand-raised',
    title: 'רגע, יותר מדי בקשות בבת אחת',
    body: 'חכו כמה שניות ונסו שוב.',
    action: 'לנסות שוב',
    kind: RETRY,
  },
  network: {
    icon: 'i-heroicons-wifi',
    title: 'לא הצלחנו לטעון את הדף',
    body: 'בדקו את החיבור לאינטרנט ונסו שוב.',
    action: 'לנסות שוב',
    kind: RETRY,
    tone: 'warning',
  },
}

const copy = computed(() => COPY[props.code] || COPY.network)

/*
 * Reopening means asking CashCow for a fresh signed_request, which only the
 * store admin page around this frame can do. Navigating the top window back to
 * the page that framed us does exactly that; a browser that refuses (a sandbox
 * without top navigation) falls back to reloading the frame, which at worst
 * shows this same explanation again.
 */
function act() {
  if (copy.value.kind === RETRY) {
    emit('retry')
    return
  }

  const host = typeof document !== 'undefined' ? document.referrer : ''
  try {
    if (host && /^https:\/\/([a-z0-9-]+\.)*cashcow\.co\.il\//i.test(host)) {
      window.top.location.href = host
      return
    }
  } catch {
    // Top navigation refused.
  }
  emit('retry')
}
</script>
