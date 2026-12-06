<template>
  <section
    aria-labelledby="cc-connection-title"
    class="mt-14 border-t border-ink-100 pt-7"
  >
    <h2
      id="cc-connection-title"
      class="text-[1.25rem] font-semibold text-ink-950"
    >
      החיבור ל-Formy
    </h2>

    <dl class="mt-4 grid gap-x-10 gap-y-4 text-[0.9375rem] sm:grid-cols-3">
      <div>
        <dt class="text-[0.8125rem] text-ink-500">
          סביבת העבודה ב-Formy
        </dt>
        <dd class="mt-0.5 font-medium text-ink-900">
          {{ connection.workspace.name }}
        </dd>
      </div>
      <div>
        <dt class="text-[0.8125rem] text-ink-500">
          חוברה
        </dt>
        <dd class="mt-0.5 text-ink-800">
          {{ linkedOn }}<template v-if="connection.linked_by">
            · {{ connection.linked_by }}
          </template>
        </dd>
      </div>
      <div>
        <dt class="text-[0.8125rem] text-ink-500">
          חבילת Formy
        </dt>
        <dd class="mt-0.5 flex flex-wrap items-baseline gap-x-2 text-ink-800">
          {{ planLabel }}
          <a
            v-if="connection.plan?.tier === 'free'"
            :href="pricingUrl"
            target="_blank"
            rel="noopener"
            class="text-[0.8125rem] font-medium text-brand-700 underline underline-offset-4 hover:text-brand-800"
          >השוואת חבילות<span class="sr-only"> (בלשונית חדשה)</span></a>
        </dd>
      </div>
    </dl>

    <div class="mt-6">
      <UButton
        v-if="!confirming"
        color="error"
        variant="ghost"
        icon="i-heroicons-link-slash-20-solid"
        class="cc-press -ms-2.5 text-red-700 hover:text-red-800"
        @click="openConfirm"
      >
        ניתוק החנות מ-Formy
      </UButton>

      <div
        v-else
        ref="confirmPanel"
        class="max-w-[38rem] rounded-xl border border-red-200 bg-red-50/50 p-5"
        role="group"
        aria-labelledby="cc-disconnect-title"
        tabindex="-1"
      >
        <p
          id="cc-disconnect-title"
          class="text-[0.9375rem] font-semibold text-ink-950"
        >
          לנתק את החנות מ-Formy?
        </p>
        <ul class="mt-2.5 grid gap-1.5 text-[0.8125rem] leading-relaxed text-ink-700">
          <li class="flex gap-2">
            <UIcon
              name="i-heroicons-minus-circle-20-solid"
              class="mt-0.5 size-4 shrink-0 text-red-600"
              aria-hidden="true"
            />
            הטפסים יוסרו מהחנות תוך דקה.
          </li>
          <li class="flex gap-2">
            <UIcon
              name="i-heroicons-minus-circle-20-solid"
              class="mt-0.5 size-4 shrink-0 text-red-600"
              aria-hidden="true"
            />
            שליחת הטפסים ללקוחות אחרי רכישה תיעצר.
          </li>
          <li class="flex gap-2">
            <UIcon
              name="i-heroicons-check-circle-20-solid"
              class="mt-0.5 size-4 shrink-0 text-green-700"
              aria-hidden="true"
            />
            הטפסים, התשובות וההיסטוריה נשארים ב-Formy, ואפשר לחבר שוב בכל רגע.
          </li>
        </ul>
        <p
          v-if="failed"
          class="mt-3 text-[0.8125rem] text-red-700"
          role="alert"
        >
          הניתוק לא הצליח. נסו שוב.
        </p>
        <div class="mt-4 flex flex-wrap gap-2">
          <UButton
            color="error"
            class="cc-press bg-red-700 hover:bg-red-800"
            :loading="busy"
            :disabled="busy"
            @click="disconnect"
          >
            ניתוק
          </UButton>
          <UButton
            color="neutral"
            variant="ghost"
            class="cc-press"
            :disabled="busy"
            @click="confirming = false"
          >
            ביטול
          </UButton>
        </div>
      </div>
    </div>
  </section>
</template>

<script setup>
import { PLAN_TIER_LABELS } from '~/lib/billing/plan-presentation.js'
import { cashcowErrorCode } from '~/composables/cashcow/useCashCowApp'

const props = defineProps({
  app: { type: Object, required: true },
  connection: { type: Object, required: true },
})

const config = useRuntimeConfig()
const confirming = ref(false)
const busy = ref(false)
const failed = ref(false)
const confirmPanel = ref(null)

const planLabel = computed(() => PLAN_TIER_LABELS[props.connection.plan?.tier] || 'חינמי')

const pricingUrl = computed(() => `${(config.public.appUrl || '').replace(/\/$/, '')}/pricing?utm_source=cashcow&utm_medium=app_market`)

const linkedOn = computed(() => {
  const value = props.connection.linked_at
  if (!value) return '—'
  try {
    return new Intl.DateTimeFormat('he-IL', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(value))
  } catch {
    return '—'
  }
})

function openConfirm() {
  failed.value = false
  confirming.value = true
  nextTick(() => confirmPanel.value?.focus())
}

function disconnect() {
  busy.value = true
  failed.value = false
  props.app.api.disconnect()
    .then((payload) => {
      confirming.value = false
      props.app.adopt(payload)
    })
    .catch((error) => {
      if (cashcowErrorCode(error) === 'session_expired') {
        props.app.fail('session_expired')
        return
      }
      failed.value = true
    })
    .finally(() => {
      busy.value = false
    })
}
</script>
