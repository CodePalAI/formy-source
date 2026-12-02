<template>
  <div class="grid gap-5">
    <header class="grid gap-1">
      <h3 class="font-semibold">
        קאשקאו
      </h3>
      <p class="max-w-prose text-[0.9375rem] leading-relaxed text-ink-600">
        חנויות קאשקאו שמחוברות לסביבת העבודה הזו. את הטפסים בחנות ואת השליחה אחרי רכישה מנהלים מתוך ניהול החנות בקאשקאו: תוספות ← פורמי.
      </p>
    </header>

    <div
      v-if="!loaded"
      class="grid gap-2"
      aria-hidden="true"
    >
      <USkeleton class="h-20 w-full rounded-xl" />
    </div>

    <p
      v-else-if="loadFailed"
      class="flex items-start gap-2 text-[0.9375rem] text-ink-700"
      role="alert"
    >
      <UIcon
        name="i-heroicons-exclamation-triangle"
        class="mt-0.5 size-5 shrink-0 text-amber-700"
        aria-hidden="true"
      />
      לא הצלחנו לטעון את החנויות. רעננו את העמוד ונסו שוב.
    </p>

    <div
      v-else-if="!stores.length"
      class="rounded-xl border border-dashed border-ink-200 px-5 py-6 text-[0.9375rem] leading-relaxed text-ink-600"
    >
      <p class="font-medium text-ink-800">
        עוד לא חוברו חנויות.
      </p>
      <p class="mt-1">
        כדי לחבר חנות, פתחו את ניהול החנות בקאשקאו, היכנסו ל"תוספות", התקינו את Formy ולחצו על "חיבור ל-Formy".
      </p>
    </div>

    <ul
      v-else
      class="grid gap-2"
      aria-label="חנויות מחוברות"
    >
      <li
        v-for="store in stores"
        :key="store.id"
        class="rounded-xl border border-ink-200 bg-white p-4"
      >
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div class="min-w-0">
            <p class="truncate font-semibold text-ink-900">
              {{ store.name || 'חנות ללא שם' }}
            </p>
            <p class="mt-0.5 flex flex-wrap gap-x-2 text-[0.8125rem] text-ink-600">
              <bdi
                v-if="store.url"
                dir="ltr"
              >{{ hostOf(store.url) }}</bdi>
              <span v-if="store.linked_at">חוברה {{ formatDate(store.linked_at) }}<template v-if="store.linked_by"> · {{ store.linked_by }}</template></span>
            </p>
            <p
              v-if="store.status === 'access_lost'"
              class="mt-2 text-[0.8125rem] text-amber-800"
            >
              קאשקאו הפסיקה לאשר גישה לחנות. פתחו את Formy מתוך ניהול החנות כדי לחדש אותה.
            </p>
          </div>
          <UButton
            v-if="confirmingId !== store.id"
            size="sm"
            color="error"
            class="text-red-700 hover:text-red-800"
            variant="ghost"
            @click="confirmingId = store.id"
          >
            ניתוק
          </UButton>
        </div>

        <div
          v-if="confirmingId === store.id"
          class="mt-3 rounded-lg border border-red-200 bg-red-50/50 p-3.5"
        >
          <p class="text-[0.9375rem] font-medium text-ink-900">
            לנתק את {{ store.name || 'החנות' }}?
          </p>
          <p class="mt-1 text-[0.8125rem] leading-relaxed text-ink-700">
            הטפסים יוסרו מהחנות והשליחה אחרי רכישה תיעצר. הטפסים והתשובות נשארים כאן.
          </p>
          <div class="mt-3 flex gap-2">
            <UButton
              size="sm"
              color="error"
              class="bg-red-700 hover:bg-red-800"
              :loading="busyId === store.id"
              :disabled="busyId === store.id"
              @click="disconnect(store)"
            >
              ניתוק
            </UButton>
            <UButton
              size="sm"
              color="neutral"
              variant="ghost"
              :disabled="busyId === store.id"
              @click="confirmingId = null"
            >
              ביטול
            </UButton>
          </div>
        </div>
      </li>
    </ul>
  </div>
</template>

<script setup>
import { cashcowWorkspaceApi } from '~/api/cashcow'

const { current: workspace } = useCurrentWorkspace()
const alert = useAlert()

const stores = ref([])
const loaded = ref(false)
const loadFailed = ref(false)
const confirmingId = ref(null)
const busyId = ref(null)

function load() {
  const id = workspace.value?.id
  if (!id) return
  cashcowWorkspaceApi.list(id)
    .then((payload) => {
      stores.value = payload?.stores || []
      loadFailed.value = false
    })
    .catch(() => {
      loadFailed.value = true
    })
    .finally(() => {
      loaded.value = true
    })
}

function disconnect(store) {
  busyId.value = store.id
  cashcowWorkspaceApi.disconnect(workspace.value.id, store.id)
    .then(() => {
      stores.value = stores.value.filter((item) => item.id !== store.id)
      confirmingId.value = null
      alert.success('החנות נותקה.')
    })
    .catch(() => {
      alert.error('הניתוק לא הצליח. נסו שוב.')
    })
    .finally(() => {
      busyId.value = null
    })
}

function hostOf(url) {
  try {
    return new URL(url).host
  } catch {
    return url
  }
}

function formatDate(value) {
  try {
    return new Intl.DateTimeFormat('he-IL', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(value))
  } catch {
    return ''
  }
}

watch(() => workspace.value?.id, load, { immediate: true })
</script>
