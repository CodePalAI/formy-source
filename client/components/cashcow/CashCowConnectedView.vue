<template>
  <div>
    <div class="flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 class="text-[1.5rem] font-semibold leading-tight text-ink-950">
          {{ greeting }}
        </h1>
        <p class="mt-1.5 text-[0.9375rem] text-ink-600">
          כאן בוחרים אילו טפסים יופיעו בחנות, ומה הלקוחות יקבלו אחרי רכישה.
        </p>
      </div>
    </div>

    <UTabs
      v-model="tab"
      :items="tabs"
      variant="link"
      :unmount-on-hide="false"
      class="mt-6"
      :ui="TAB_UI"
    >
      <template #content="{ item }">
        <CashCowFormsTab
          v-if="item.value === 'forms'"
          :app="app"
        />
        <CashCowAfterPurchaseTab
          v-else-if="item.value === 'after-purchase'"
          :app="app"
          :active="tab === 'after-purchase'"
          @navigate="navigate"
        />
        <CashCowActivityTab
          v-else-if="item.value === 'activity'"
          :app="app"
          :active="tab === 'activity'"
          :request="activityRequest"
          @navigate="navigate"
          @attention="attention = $event"
        />
      </template>
    </UTabs>

    <CashCowConnectionPanel
      :app="app"
      :connection="connection"
    />
  </div>
</template>

<script setup>
import CashCowConnectionPanel from './CashCowConnectionPanel.vue'
import CashCowFormsTab from './CashCowFormsTab.vue'
import CashCowAfterPurchaseTab from './CashCowAfterPurchaseTab.vue'
import CashCowActivityTab from './CashCowActivityTab.vue'

const props = defineProps({
  app: { type: Object, required: true },
  connection: { type: Object, required: true },
})

const tab = ref('forms')
const activityRequest = ref(null)
const attention = ref(props.connection.attention || 0)

// Formy's underline tab strip (as in the backoffice), not the app's default
// segmented control: these are the page's sections, not a toggle.
// Labels never truncate: at 320px or with enlarged text the strip scrolls
// sideways instead, and the icons step aside on small screens to make room.
const TAB_UI = {
  list: 'h-auto gap-5 overflow-x-auto rounded-none border-0 border-b border-ink-100 bg-transparent p-0 shadow-none scrollbar-slim',
  indicator: 'rounded-none bg-brand-600 ring-0 shadow-none',
  trigger: 'cc-press h-auto shrink-0 rounded-none px-0.5 pb-3 pt-1 text-[0.9375rem] text-ink-600 data-[state=active]:text-brand-700',
  leadingIcon: 'hidden sm:inline-flex',
  label: 'whitespace-nowrap',
  content: 'pt-7',
}

const tabs = computed(() => [
  { value: 'forms', label: 'טפסים בחנות', icon: 'i-heroicons-squares-plus' },
  { value: 'after-purchase', label: 'אחרי רכישה', icon: 'i-heroicons-envelope' },
  {
    value: 'activity',
    label: 'פעילות',
    icon: 'i-heroicons-clock',
    ...(attention.value
      ? { badge: { label: String(attention.value), color: 'warning', variant: 'solid', size: 'sm', 'aria-label': attention.value === 1 ? 'הזמנה אחת דורשת טיפול' : `${attention.value} הזמנות דורשות טיפול` } }
      : {}),
  },
])

function navigate({ tab: next, filter = null }) {
  if (next === 'activity' && filter) activityRequest.value = { filter, at: Date.now() }
  tab.value = next
}

const greeting = computed(() => {
  const name = props.app.store.value?.owner_name?.split(' ')[0]
  return name ? `שלום ${name}, החנות מחוברת` : 'החנות מחוברת ל-Formy'
})
</script>
