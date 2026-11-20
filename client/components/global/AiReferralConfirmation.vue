<template>
  <Transition
    enter-active-class="motion-safe:transition motion-safe:duration-300 motion-safe:ease-out"
    enter-from-class="motion-safe:translate-y-3 opacity-0"
    leave-active-class="motion-safe:transition motion-safe:duration-150 motion-safe:ease-in"
    leave-to-class="opacity-0"
  >
    <section
      v-if="visible"
      ref="stripElement"
      class="fixed inset-x-0 z-[65] px-3 pb-3 sm:px-6 sm:pb-4"
      :style="{ bottom: `calc(${consentHeight}px + env(safe-area-inset-bottom, 0px))` }"
      aria-labelledby="ai-referral-title"
      dir="rtl"
      @keydown.esc.stop="dismiss"
    >
      <div class="mx-auto max-w-3xl rounded-2xl border border-ink-200 bg-white p-4 shadow-[0_8px_28px_-12px_rgba(15,23,42,0.35)] sm:p-5">
        <div class="flex items-start justify-between gap-3">
          <h2
            id="ai-referral-title"
            class="text-[15px] font-semibold leading-6 text-ink-950 sm:text-base"
          >
            {{ title }}
          </h2>
          <button
            type="button"
            class="-me-2 -mt-2 inline-flex size-11 shrink-0 items-center justify-center rounded-lg text-ink-500 hover:bg-ink-50 hover:text-ink-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600"
            aria-label="סגירת ההודעה"
            @click="dismiss"
          >
            <UIcon
              name="i-lucide-x"
              class="size-5"
              aria-hidden="true"
            />
          </button>
        </div>

        <ul class="mt-1 grid grid-cols-2 gap-x-3 gap-y-1.5 text-[13px] leading-5 text-ink-700 sm:text-sm">
          <li
            v-for="fact in facts"
            :key="fact"
            class="flex items-start gap-1.5"
          >
            <UIcon
              name="i-lucide-check"
              class="mt-0.5 size-4 shrink-0 text-brand-700"
              aria-hidden="true"
            />
            <span>{{ fact }}</span>
          </li>
        </ul>

        <div class="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
          <NuxtLink
            :to="signupRoute"
            class="inline-flex min-h-11 items-center justify-center rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600"
          >
            {{ ctaLabel }}
          </NuxtLink>
          <NuxtLink
            :to="{ path: '/features/digital-signature', hash: '#legal' }"
            class="inline-flex min-h-11 items-center text-sm font-medium text-brand-700 underline underline-offset-2 hover:text-brand-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600"
          >
            מה החתימה מכסה מבחינה משפטית
          </NuxtLink>
          <NuxtLink
            v-if="!onPricing"
            to="/pricing"
            class="inline-flex min-h-11 items-center text-sm font-medium text-brand-700 underline underline-offset-2 hover:text-brand-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600"
          >
            כל המחירים
          </NuxtLink>
        </div>
      </div>
    </section>
  </Transition>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useElementSize } from '@vueuse/core'
import { isStorageFlagEnabled, readStorageItem, writeStorageItem } from '~/lib/browser/safe-storage'
import { usePlanMatrix } from '~/composables/usePlanMatrix'
import { useCurrentActor } from '~/composables/useCurrentActor'
import {
  AI_REFERRAL_DISMISSED_KEY,
  AI_REFERRAL_SESSION_KEY,
  aiReferralPlanFacts,
  aiReferralSignupRoute,
  assistantName,
  detectAiAssistant,
  isAiReferralPath,
  normalizeAssistantKey,
  templateSlugFromPath,
} from '~/lib/marketing/ai-referral.js'

const route = useRoute()
const { isAuthenticated } = useCurrentActor()
const { free, lite, basic, pro, formatPlanPrice } = usePlanMatrix()
const consentHeight = useState('cookie-consent-height', () => 0)
const stripHeight = useState('ai-referral-height', () => 0)

const assistant = ref(null)
const dismissed = ref(false)

onMounted(() => {
  dismissed.value = isStorageFlagEnabled('local', AI_REFERRAL_DISMISSED_KEY)
  // The visit's entry decides, not a later page: an assistant link opens the
  // site once, and internal navigation carries no referrer of its own.
  const detected = detectAiAssistant({ search: window.location.search, referrer: document.referrer })
  if (detected) writeStorageItem('session', AI_REFERRAL_SESSION_KEY, detected)
  assistant.value = detected || normalizeAssistantKey(readStorageItem('session', AI_REFERRAL_SESSION_KEY))
})

const visible = computed(() =>
  Boolean(assistant.value)
  && !dismissed.value
  && !isAuthenticated.value
  && isAiReferralPath(route.path),
)

const title = computed(() => {
  const name = assistantName(assistant.value)
  return name ? `הגעתם דרך ${name}? הנה העיקר בקצרה` : 'הגעתם דרך עוזר AI? הנה העיקר בקצרה'
})

const planFacts = computed(() => aiReferralPlanFacts({
  free: free.value,
  paid: [lite.value, basic.value, pro.value],
}))

const facts = computed(() => {
  const { freeSigned, monthly, yearly } = planFacts.value
  return [
    'בעברית, מימין לשמאל',
    'חינם להתחלה, בלי כרטיס אשראי',
    freeSigned ? `חתימה דיגיטלית, ${freeSigned} מסמכים חתומים בחודש בחינם` : 'חתימה דיגיטלית בתוך הטופס',
    monthly
      ? `מסלול בתשלום מ־${formatPlanPrice(monthly)} לחודש${yearly ? ` (${formatPlanPrice(yearly)} בחיוב שנתי)` : ''}`
      : null,
  ].filter(Boolean)
})

const onPricing = computed(() => route.path.replace(/\/+$/, '') === '/pricing')
const signupRoute = computed(() => aiReferralSignupRoute(route.path))
const ctaLabel = computed(() => (templateSlugFromPath(route.path) ? 'להתחיל מהתבנית הזו בחינם' : 'פתיחת חשבון בחינם'))

const stripElement = ref(null)
const { height } = useElementSize(stripElement, undefined, { box: 'border-box' })
watch([height, visible], ([value, shown]) => {
  stripHeight.value = shown ? value : 0
}, { immediate: true, flush: 'post' })
onBeforeUnmount(() => { stripHeight.value = 0 })

function dismiss() {
  const hadFocus = stripElement.value?.contains(document.activeElement)
  dismissed.value = true
  writeStorageItem('local', AI_REFERRAL_DISMISSED_KEY, '1')
  if (hadFocus) document.getElementById('main')?.focus({ preventScroll: true })
}
</script>
